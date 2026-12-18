// The tools an AI program uses to ask about the player's saved runs, through the companion app's MCP server, and the one
// that saves a setup into the game: TOOLS, each { name, description, input (a JSON Schema) }, with writes: true on a tool
// that writes (only save_setup; the app then does not list it as read-only), and answer(tool, argsJson, host), which gives
// the answer as JSON text. Pure: no browser and no Node; the app runs it in its JavaScript engine, about 25 times slower
// than Node. It reads and writes nothing itself: everything goes through the host.
//
// The host, as the app gives it (all synchronous):
//   host.runs() -> [{ name, size, modified (ms since 1970) }], newest first;
//   host.runBytes(name) -> Uint8Array, or null for a run that is missing or a name that is not one;
//   host.cars() -> the cars' slugs; host.carData(slug) -> { data, game, gearing } or null;
//   (host.setups is not used: carData's data.setups hold the cars' default setups, so the app need not give it);
//   host.saveBytes() -> the game's setups save file, Uint8Array or null; host.log(text);
//   host.writeSave(next, was) -> { backup }: the new save file written over the one it was built from (both base64 text;
//   was: exactly what saveBytes gave), with a backup first (its file name), never while the game runs. It throws an
//   Error whose code is 'game-running', 'changed' (the file is not `was` any more), 'no-save', 'not-a-setups-save',
//   'call-ended' (the call was no longer waited for, or the MCP was switched off) or 'save-failed'; after save-failed it
//   is not known whether the file was written, after the others it was not. An app without it cannot save.
//   A host function may throw an Error whose code is 'runs-folder', 'unreadable', 'too-large' or 'car-data': each has
//   its own sentence here (HOST_TEXT); the host's own message is never shown.
//
// answer never throws. A refused question is { error, message }: error an AnalysisError's code (errors.js), a host error's
// code, or 'internal' for anything unexpected (a fixed sentence; the details go to host.log). No answer is longer than
// MOST_CHARACTERS: a long list is cut and says how many were left out. Every answer about a run names it (run: its file
// name, never a path). The last MOST_KEPT runs opened are kept, with the car data and the save file's setups: a question
// on the same run (same name, size, time, car and setup arguments) reads nothing again; a changed save file opens it again
// only when the player's own setups count for it (run.js usesOwn).
// Every answer about a run whose numbers came from the physics model says which setup they are of
// (setupTag) when that is worth saying: the setup was named, its check is not 'fits', or its brake bias is off.
// Nothing is worked out over all saved runs. Only save_setup writes, and only through host.writeSave (saveSetup.js): when
// the player asked for a setup to be saved.

import { AnalysisError } from './errors.js';
import { carOf, namedSetup, openRun } from './run.js';
import { GROUPS, MEASUREMENTS, listMeasurements, measurement, valuesOf } from './measurements.js';
import { DEFAULT_POINTS, MOST_CHARACTERS, MOST_POINTS, MOST_VALUES, STATS, measure, series } from './query.js';
import { CORNER_PHASES, bendsLeftOut, cornerHolding, corners, cornersAnswer } from './corners.js';
import { EVENT_KINDS, MANY_KINDS, MOST_EVENTS, NOT_LISTED_TEXT, SLIDE_COUNT_TEXT, SLIDE_POINTS_TEXT, eventsAnswer, slidePointsOf, touchesWords } from './events.js';
import { MOST_SHIFTS, shifts, shiftsAnswer } from './shifts.js';
import { MOST_PLACES, ROADS, ROAD_MEANS, SNOW_TYRES, unusedGrip } from './grip.js';
import { tyreGameNames } from './slide.js';
import { OFF_LINE_M, compareRuns } from './compare.js';
import { notLegal, setupInfo } from './setupInfo.js';
import { SAVE_NAME_MAX, SAVE_TEXT, saveBuilt, saveRequest, savedAnswer, savedAt } from './saveSetup.js';
import { distanceOf, timeOf } from './along.js';
import { RUN_FILE_EXT } from '../setups/runfile.js';
import { carSetups, parseSave } from '../setups/savefile.js';
import { startCompound } from '../setups/runsetup.js';
import { BIAS_FIT, FIT_MM } from '../setups/replay.js';
import { fixed, list, quote } from './format.js';

export const MOST_KEPT = 2; // runs kept open
export const MOST_RUNS = 100; // list_runs lists at most this many at once
const DEFAULT_RUNS = 30;

// ------------------------------------------------------------------ the tools

// one description per argument, shared by every tool that takes it
const RUN = { type: 'string', description: 'The run\'s file name exactly as list_runs gives it, with ".acrdrive" and without a folder, such as '
  + '"Lancia Stratos HF - Made-up stage - Tarmac · Balanced 2026-12-16 10-30 0m14.177s.acrdrive".' };
const CAR = { type: 'string', description: 'Only when an answer asks for it: the car\'s id, such as "lancia-delta-s4-1986". The game sends one car name '
  + 'for some cars (both Lancia Delta S4s), and the answer then lists the ids to choose from.' };
const SETUP = { type: 'string', description: 'A setup to use in place of the one saved with the run, by its name: one of the car\'s default setups, such '
  + 'as "Tarmac · Balanced", or one of the player\'s own setups from the game\'s save file. Name one when run_overview says the saved '
  + 'setup is missing or does not fit, after asking the player which setup was driven. It is used even when the check says it does not fit.' };
const ROAD = { type: 'string', enum: [...ROADS], description: `Whether the road was dry, wet or snowy: ${ROADS.map(r => `"${r}" ${ROAD_MEANS[r]}`).join(', ')}. `
  + 'The game does not record it: ask the player, never guess.' };
const TYRE = { type: 'string', description: 'The id of the tyres that were fitted, such as "TarmacSoft" (run_overview lists the car\'s tyre ids with '
  + `their names in the game), or "unknown". The game does not record it: ask the player, never guess. ${SNOW_TYRES}` };
// "own" and its kin belong to the argument that names the setup (OWN_OF): without it they are a bad request
const OWN_OF = { own: 'setup', otherOwn: 'otherSetup', againstOwn: 'against', fromOwn: 'from' };
const OWN = key => ({ type: 'boolean', description: `true to take the player's own setup named in "${OWN_OF[key]}" when the car also has a default `
  + `setup of that name (the answer says when both exist); without it, false: the default setup. Send true only together with "${OWN_OF[key]}".` });
const VALUES = { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MOST_VALUES, description: `1 to ${MOST_VALUES} measurement ids from `
  + 'list_measurements, such as ["motion.speed", "tyre.load"]. A value of each wheel comes in four parts (fl, fr, rl, rr), of each axle in two.' };
const RANGE = { type: 'object', description: 'Part of the stage, one of: { "time": [from, to] } seconds from the stage\'s start, { "distance": [from, to] } '
  + 'metres from the stage\'s start, { "corner": n } or { "corner": n, "phase": one of ' + CORNER_PHASES.map(p => `"${p}"`).join(', ')
  + ' } (corners gives the numbers). Without it: the whole stage.' };
const POINTS = n => ({ type: 'integer', minimum: 1, maximum: MOST_POINTS, description: `How many equal steps to give, 1 to ${MOST_POINTS} (default ${n}). `
  + `Fewer are given when the answer would pass ${MOST_CHARACTERS} characters, and the note says so.` });

const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const RUN_ARGS = { run: RUN, car: CAR, setup: SETUP, own: OWN('own') };
// corners and unused_grip: no setup of the player's own counts for them
const PLAIN_RUN_ARGS = { run: RUN, car: CAR, setup: SETUP };

export const TOOLS = [
  {
    name: 'list_runs',
    description: 'The player\'s saved runs, newest first: file name, car, stage, start (local time, as the file name holds it), stage time '
      + `(null without a finish), setup name, size. At most ${MOST_RUNS} at once (default ${DEFAULT_RUNS}); the answer says how many were left `
      + 'out. Use a file name as it is in the other tools.',
    input: object({
      most: { type: 'integer', minimum: 1, maximum: MOST_RUNS, description: `How many runs to list, 1 to ${MOST_RUNS} (default ${DEFAULT_RUNS}).` },
      skip: { type: 'integer', minimum: 0, description: 'How many of the newest runs to skip first (default 0), to list older ones.' },
      search: { type: 'string', description: 'Words that must all be in the file name, in any case, such as "stratos obersteigen".' },
    }),
  },
  {
    name: 'run_overview',
    description: 'One run: car, stage, stage time and length, the setup the physics model works with and how it was found, the setup check, '
      + 'the tyres, the number of corners and of each kind of event, and what this run cannot tell, in groups with one reason each. '
      + 'Start here for a run. The first question about a run reads its file. In every tool only the driving between the start line and '
      + 'the finish counts, and every time is the stage time the player sees.',
    input: object(RUN_ARGS, ['run']),
  },
  {
    name: 'list_measurements',
    description: 'The table of measurements. Without arguments: the ids by group only. With a group or a search word: each value\'s id, unit, '
      + 'sign, whether it is per car, axle or wheel, where it comes from (the game, calculated, or the physics model), what it needs, and '
      + 'its meaning. Read the meaning before using a value.',
    input: object({
      group: { type: 'string', enum: [...GROUPS], description: 'One group of measurements.' },
      search: { type: 'string', description: 'A word in the id or the text, in any case, such as "camber".' },
    }),
  },
  {
    name: 'measure',
    description: 'Statistics of any values of a run over the stage or a part of it: mean, median, spread, min, max, p10, p90, share of time, '
      + 'and the link (correlation) of two values; filtered by conditions, grouped by a value, a gear, a corner or a corner phase. Every '
      + 'statistic but min and max weighs each record by its seconds. A first question about a value of the physics model can take a '
      + 'while (up to 20 seconds); later ones on the same run are quick.',
    input: object({
      ...RUN_ARGS,
      values: VALUES,
      where: { type: 'array', items: { type: 'object' }, description: 'Conditions, all of which a record must meet: { "value": id, "is": "<", "<=", ">", '
        + '">=" or "between", "to": a number or [low, high] }, with "wheel" (fl, fr, rl, rr) or "axle" (front, rear) for a value of each, '
        + 'such as [{ "value": "driver.brake", "is": ">", "to": 0.05 }].' },
      groupBy: { type: 'object', description: 'Rows per group: { "value": id, "steps": a width or a list of edges } (with "wheel" or "axle" for a '
        + 'value of each), or { "by": "gear" }, { "by": "corner" } or { "by": "phase" }.' },
      range: RANGE,
      stats: { type: 'array', items: { type: 'string', enum: [...STATS] }, description: 'Which statistics (default mean, min and max).' },
      road: ROAD,
      tyre: TYRE,
    }, ['run', 'values']),
  },
  {
    name: 'series',
    description: 'Values of a run over time or distance in equal steps: per step its start (s, m) and each value\'s time-weighted mean, '
      + 'lowest and highest. "motion.positionX" and "motion.positionY" give the car\'s place on the ground seen from above, in metres.',
    input: object({
      ...RUN_ARGS,
      values: VALUES,
      range: RANGE,
      points: POINTS(DEFAULT_POINTS),
      by: { type: 'string', enum: ['time', 'distance'], description: 'Steps of time (default) or of distance.' },
      road: ROAD,
      tyre: TYRE,
    }, ['run', 'values']),
  },
  {
    name: 'corners',
    description: 'The corners of a run, found on its own path: where each starts (time, distance, place), its side, radius, angle, length, '
      + 'entry, lowest and exit speed. With a corner number: that corner with its phases (braking, entry, middle, exit). Numbers belong to '
      + 'this run alone: compare two runs by place with compare_runs.',
    input: object({ ...PLAIN_RUN_ARGS, corner: { type: 'integer', minimum: 1, description: 'One corner, by its number in this run, from 1.' } }, ['run']),
  },
  {
    name: 'events',
    description: 'The events of a run, each with its time, distance, place, length, strength and wheels: jumps, landings, stop contact, '
      + `bottoming out, hits, slides (with the page's points for each, and the run's total), lock-ups, wheelspin, spins, stalls, the limiter. `
      + `${MANY_KINDS.join(' and ')} are counted, and listed `
      + `only when asked for by kind. At most ${MOST_EVENTS} unless asked otherwise: the strongest of each kind in turn (slides: the most points). `
      + 'A hit gives the speed change it gave the car and the side the push came from; hits close together are one touch.',
    input: object({
      ...RUN_ARGS,
      kinds: { type: 'array', items: { type: 'string', enum: [...EVENT_KINDS] }, description: 'Only these kinds of event.' },
      most: { type: 'integer', minimum: 1, description: `How many events to list at most (default ${MOST_EVENTS}).` },
    }, ['run']),
  },
  {
    name: 'shifts',
    description: 'The gear changes of a run, judged where the records allow it. Each upshift: the revs at the lift and the push just after '
      + 'against just before (early, late, no clear difference or right at the limiter, else why it is not judged; a shift not judged may '
      + 'have been any of them). Each downshift: the '
      + 'highest revs after it against the limit, the revs as the clutch began to close against what the new gear needed, the throttle '
      + 'before, whether the driven wheels slipped as the clutch closed, and the brake pedal through it. Naturally aspirated cars: stretches at full throttle in too high a gear. Upshifts are '
      + 'judged and too high a gear is given only on a dry road, which the game does not record: ask the player first. A summary per '
      + `pair of gears first, then at most ${MOST_SHIFTS} items, the clearest first.`,
    input: object({
      ...RUN_ARGS,
      road: ROAD,
      most: { type: 'integer', minimum: 1, description: `How many shifts and stretches to list at most (default ${MOST_SHIFTS}).` },
    }, ['run']),
  },
  {
    name: 'unused_grip',
    description: 'The places of a run where the tyres had grip left: in corners and on straights, the ones furthest under their limit (on '
      + 'a wet road or snow: under the run\'s highest force) for longest first, with speed, pedals and steering. The game records neither the road nor the tyres: ask the player for both first. '
      + 'The run\'s forces are checked against the tyres named first. On a dry road the places are where the tyres were far from their limit '
      + 'slip; on a wet road (TarmacWet tyres only) and on snow (FullSnow only) they are where both axles\' force was well under the highest '
      + 'the run reached, and only when an axle was at its limit for 3 s. Unused grip has other reasons too (a crest, a narrow road, the next '
      + 'corner): the answer says what it cannot tell.',
    input: object({
      ...PLAIN_RUN_ARGS,
      road: ROAD,
      tyre: TYRE,
      most: { type: 'integer', minimum: 1, description: `How many places of each kind to list (default ${MOST_PLACES}).` },
    }, ['run', 'road', 'tyre']),
  },
  {
    name: 'compare_runs',
    description: 'Two runs of the same stage, matched place by place on the ground: in equal steps of the first run\'s distance, both stage '
      + 'times and otherBehind_s, the second run\'s time less the first\'s at the same place (positive: the second run is slower so far); '
      + 'per corner of the first run, the time the second run lost in it (negative: gained); and any values of both side by side. Different '
      + `cars may be compared. A record further than ${OFF_LINE_M} m from the first run's line is not compared. road and tyre count for both runs: `
      + 'ask the player whether both had the same road and tyres; if not, leave the grip values out here and ask measure or series of each run. '
      + 'The tool setup with againstRun gives the differences of the two runs\' setups.',
    input: object({
      ...RUN_ARGS,
      other: { ...RUN, description: `The second run, the one set against the first. ${RUN.description}` },
      otherCar: { ...CAR, description: `For the second run: ${CAR.description}` },
      otherSetup: { ...SETUP, description: `For the second run: ${SETUP.description}` },
      otherOwn: { ...OWN('otherOwn'), description: `For the second run: ${OWN('otherOwn').description}` },
      values: { ...VALUES, description: `${VALUES.description} Left out: no values, only the times.` },
      points: POINTS(DEFAULT_POINTS),
      range: { type: 'object', description: 'Only part of the stage: { "distance": [from, to] } in metres along the first run from its stage\'s start.' },
      road: ROAD,
      tyre: TYRE,
    }, ['run', 'other']),
  },
  {
    name: 'setup',
    description: 'A setup of a car: each value with its default and every legal value: the range and step, or every option, the game takes '
      + 'on the setup\'s surface (for brake calipers and pads also the options for every disc or caliper). And what the physics model works out from '
      + 'it at rest, as the site\'s Setups page shows it (weight on each axle, ride height, rake, wheel rate, motion ratio, ride frequency, '
      + 'camber, toe, free travel to each stop, tyre stiffness), the gearing (top speed per gear), the tyres\' grip data as raw game values, '
      + 'and what is not known. Give a run (its setup) or a car and a setup name. With a car alone (no run is needed): the names of its default '
      + 'setups and of the player\'s own, its stages with their surfaces, and its tyres, to choose from. Optionally with some values changed, '
      + 'or against a second '
      + 'setup, by name (against) or the setup of a second run (againstRun): then the differences. To check a setup made elsewhere, send all its '
      + 'values as changes in one call: the answer says whether every value is legal and names each one that is not. It gives the model at '
      + 'rest, not how the car would behave on the road.',
    input: object({
      run: { ...RUN, description: `The run whose setup to give (the one run_overview names). Or give car and setup without a run. ${RUN.description}` },
      car: { ...CAR, description: 'The car\'s id, such as "lancia-stratos", when no run is given: alone, the car\'s setups and tyres are listed; with setup, that setup '
        + 'is given. With a run only when its answer asks for it.' },
      setup: { ...SETUP, description: 'A setup\'s name: one of the car\'s default setups, such as "Tarmac · Balanced", or one of the player\'s own from the '
        + 'game\'s save file. With a run: in place of the run\'s setup. Without a run: with car (car alone lists the names).' },
      own: OWN('own'),
      tyre: { type: 'string', description: 'The tyres to work out with, by id, such as "TarmacSoft" (default: the setup\'s, as the Setups page '
        + 'picks them for its surface). Their stiffness changes the ride height. The game does not record which tyres were fitted; the player knows.' },
      changes: { type: 'object', description: 'Setting ids and new values, such as { "Suspensions.Front.SpringStiffness": 50000 }: a number for a '
        + 'setting of a range (one outside the range or between two steps is taken as it is and marked legal: false), one of its options for a '
        + 'setting of options (the answer\'s values list them). Any number of settings in any order, a whole setup included; a value refused is '
        + 'named with every other one refused. A caliper is judged with the disc it will have, and pads with that caliper; a caliper or pads not '
        + 'given that do not fit it are changed by the tool and named in changed.alsoChanged.' },
      against: { type: 'string', description: 'The name of a second setup of the same car to set against this one: a default setup or one of the player\'s own.' },
      againstOwn: OWN('againstOwn'),
      againstRun: { ...RUN, description: 'A second run of the same car, whose setup (the one run_overview names for it) to set against this one, '
        + `in place of "against". ${RUN.description}` },
      alongTravel: { type: 'boolean', description: 'true to add how the spring\'s rate at the wheel and the motion ratio change along each wheel\'s '
        + 'travel where no stop touches, every 10 mm, up to the free travel to each stop the answer gives at rest (default false; it takes a '
        + 'few seconds more).' },
    }),
  },
  {
    name: 'save_setup',
    description: 'Saves a setup of a car into the game\'s save file of setups, as the site\'s Setups page saves one: this tool writes into the '
      + 'game\'s save file; every other tool only reads. Call it only when the player asked for a setup to be saved, and tell the player the '
      + 'name, the stage and the values first. The setup is one of the car\'s setups by name ("from") with any values changed ("changes"); '
      + 'the few settings the Setups page does not edit (such as the engine map) are taken as the page takes them: from the player\'s own setup '
      + 'in "from", or from the player\'s newest setup of the car when "from" is a default setup, and from the car\'s default setup where that '
      + 'setup has none; the answer names each one that is not the value of "from". Every value must be legal on the surface it is saved for, '
      + 'else nothing is saved and each value that is not is named. The game must be closed. The companion app keeps a backup of the file '
      + 'before it writes. A name the car already has in the file is refused unless "replace" is true: the new setup then takes that one\'s place in the game\'s list. The game lists '
      + 'the new setup after its next start. The tool setup with a car alone gives the stages, their surfaces and the setups to choose from.',
    writes: true,
    input: object({
      car: { ...CAR, description: 'The car\'s id, such as "lancia-stratos".' },
      name: { type: 'string', description: `The new setup's name as the game will list it: 1 to ${SAVE_NAME_MAX} characters once the spaces at its `
        + 'ends are left out, as the game\'s own name box takes. A longer name is refused, never cut.' },
      stage: { type: 'string', description: 'The stage the setup is saved for, by id, such as "Saverne": one of the car\'s stages, which the tool '
        + 'setup with the car alone lists (stages).' },
      surface: { type: 'string', description: 'The surface the setup is saved for, such as "Tarmac": one of the surfaces the car\'s stages are '
        + 'listed with. Every value must be legal on it. A surface the stage is not listed with is taken all the same, as the game allows it, '
        + 'and the answer says so.' },
      from: { ...SETUP, description: 'The setup to start from, by name: one of the car\'s default setups, such as "Tarmac · Balanced", or one of '
        + 'the player\'s own from the game\'s save file.' },
      fromOwn: OWN('fromOwn'),
      changes: { type: 'object', description: 'Setting ids and new values, such as { "Suspensions.Front.SpringStiffness": 50000 }: a number for a '
        + 'setting of a range, one of its options for a setting of options; any number of settings in any order, a whole setup included. They '
        + 'are taken as the tool setup takes them, except that this tool changes no value by itself: a caliper or pads not sent that do not fit '
        + 'the disc or caliper sent refuse the save, and the answer names the options that fit, to send with it. So does a value of the '
        + 'player\'s own setup in "from" that the Setups page repairs when it reads the setup (a part that does not fit, an option the car '
        + 'does not have, a setting it lacks), unless it is sent here. Without it: the values of "from" as they are.' },
      replace: { type: 'boolean', description: 'true to save over the car\'s setup of this name in the save file: the new setup takes its place '
        + 'in the game\'s list. Without it (false), a name the car already has is refused and nothing is saved.' },
    }, ['car', 'name', 'stage', 'surface', 'from']),
  },
];
const BY_NAME = new Map(TOOLS.map(t => [t.name, t]));

// ------------------------------------------------------------------ texts

const HOST_TEXT = Object.freeze({
  'runs-folder': 'The companion app could not read the folder of saved runs, so no run can be listed or opened. Ask the player to check the '
    + 'runs folder in the companion app.',
  unreadable: 'The companion app could not read this run\'s file from the disk. Ask again later, or ask the player whether the file is still there.',
  'too-large': 'This run\'s file is larger than the companion app reads, so it cannot be analysed. Other runs can be.',
  'car-data': 'The companion app could not read the site\'s data of a car, so this question cannot be answered. Ask the player to install '
    + 'the companion app again.',
});
const INTERNAL = 'The calculation failed inside the analysis: a fault of the companion app, not of the question. Other questions may still work.';

const bad = text => new AnalysisError('bad-request', text);
const given = v => v !== undefined && v !== null;
const size = x => JSON.stringify(x).length;

// ------------------------------------------------------------------ the arguments

const TYPES = {
  string: v => typeof v === 'string',
  integer: v => Number.isInteger(v),
  boolean: v => typeof v === 'boolean',
  array: v => Array.isArray(v),
  object: v => v !== null && typeof v === 'object' && !Array.isArray(v),
};
const TYPE_TEXT = { string: 'a text', integer: 'a whole number', boolean: 'true or false', array: 'a list', object: 'an object' };

/** The arguments as JSON text, checked against the tool's input at the top level: { args, empty (the names of the
 *  optional text arguments that came as "", left out) }. Throws bad-request. */
function argsOf(tool, argsJson) {
  let args;
  if (argsJson === undefined || argsJson === null || (typeof argsJson === 'string' && !argsJson.trim())) args = {};
  else {
    try { args = JSON.parse(argsJson); } catch { throw bad(`The arguments of ${tool.name} are not JSON text; they are an object such as {}.`); }
  }
  if (!TYPES.object(args)) throw bad(`The arguments of ${tool.name} are one object, such as {}.`);
  const props = tool.input.properties, names = Object.keys(props);
  // false for "own" and its kin, and "" for an optional text, count as left out: AI programs often send them by default
  const empty = Object.keys(args).filter(k => args[k] === '' && props[k]?.type === 'string' && !tool.input.required.includes(k));
  args = Object.fromEntries(Object.entries(args).filter(([k, v]) => !((Object.hasOwn(OWN_OF, k) && v === false) || empty.includes(k))));
  const extra = Object.keys(args).filter(k => !Object.hasOwn(props, k));
  if (extra.length) {
    throw bad(`The tool ${tool.name} takes ${names.length ? list(names.map(quote)) : 'no arguments'}${names.length ? ' only' : ''}, not ${list(extra.map(quote))}.`);
  }
  for (const k of tool.input.required) if (!given(args[k])) throw bad(`The tool ${tool.name} needs "${k}": ${props[k].description}`);
  for (const [k, v] of Object.entries(args)) {
    if (!given(v)) continue;
    const p = props[k];
    if (!TYPES[p.type](v)) throw bad(`"${k}" is ${TYPE_TEXT[p.type]}: ${p.description}`);
    if (p.enum && !p.enum.includes(v)) throw bad(`"${k}" is one of ${list(p.enum.map(quote), 'or')}, not ${quote(v)}.`);
    if (p.type === 'integer' && ((given(p.minimum) && v < p.minimum) || (given(p.maximum) && v > p.maximum))) {
      throw bad(`"${k}" is a whole number from ${p.minimum}${given(p.maximum) ? ` to ${p.maximum}` : ''}, not ${v}.`);
    }
    if (p.type === 'array' && ((given(p.minItems) && v.length < p.minItems) || (given(p.maxItems) && v.length > p.maxItems))) {
      throw bad(`"${k}" is a list of ${p.minItems ?? 0} to ${p.maxItems ?? 'any number of'} items, not ${v.length}: ${p.description}`);
    }
    if (p.type === 'array' && p.items?.enum) {
      const wrong = v.filter(x => !p.items.enum.includes(x));
      if (wrong.length) throw bad(`"${k}" takes ${list(p.items.enum.map(quote), 'or')}, not ${list(wrong.map(x => quote(String(x))))}.`);
    }
  }
  // true for "own" and its kin needs the argument it belongs to
  for (const [k, of] of Object.entries(OWN_OF)) {
    if (args[k] === true && !given(args[of])) {
      throw bad(`"${k}" belongs to "${of}": it says which setup of that name to take, so without "${of}" it says nothing. Send "${of}" with it, or leave "${k}" out.`);
    }
  }
  return { args, empty };
}

/** A run's name as an argument: a file name alone. */
function runName(name, key = 'run') {
  if (/[\\/]/.test(name) || !name.trim()) {
    throw bad(`"${key}" is the run's file name alone, exactly as list_runs gives it, without a folder.`);
  }
  return name;
}

// ------------------------------------------------------------------ what is kept per host

const states = new WeakMap();
function stateOf(host) {
  let s = states.get(host);
  if (!s) states.set(host, s = { cars: null, save: null, kept: [] });
  return s;
}

/** Every car's data: { <slug>: { data, game, gearing } }, read once per host. */
function carsOf(host) {
  const s = stateOf(host);
  if (!s.cars) {
    const out = {};
    for (const slug of host.cars()) {
      const entry = host.carData(slug);
      if (entry) out[slug] = entry;
    }
    s.cars = out;
  }
  return s.cars;
}

/** The player's own setups from the save file: { bySlug: { <slug>: [...] }, version, note }; read again only when its bytes
 *  change. `bytes`: the save file as just read, when the caller read it (save_setup reads it once for both). */
function ownOf(host, cars, bytes = host.saveBytes()) {
  const s = stateOf(host);
  const same = (a, b) => a === b || (a && b && a.length === b.length && a.every((x, i) => x === b[i]));
  if (s.save && same(s.save.bytes, bytes)) return s.save;
  let bySlug = {}, note = null;
  if (!bytes) note = 'The game\'s save file was not found, so the player\'s own setups are not known: only the cars\' default setups can be named.';
  else {
    try {
      const save = parseSave(bytes);
      for (const [slug, c] of Object.entries(cars)) {
        const own = carSetups(save, c.data.saveId, c.game.stages ?? []);
        if (own.length) bySlug[slug] = own;
      }
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      bySlug = {};
      note = 'The game\'s save file could not be read, so the player\'s own setups are not known: only the cars\' default setups can be named.';
    }
  }
  s.save = { bytes, bySlug, note, version: (s.save?.version ?? 0) + 1 };
  return s.save;
}

/** The run of that name, opened with the car and setup asked for, or kept from before. Throws AnalysisError. */
function runOf(host, name, { car, setup, own: preferOwn } = {}, key = 'run') {
  runName(name, key);
  const entry = host.runs().find(r => r.name === name);
  if (!entry) throw new AnalysisError('unknown-run', `There is no saved run named "${name}". list_runs gives the names of the saved runs.`);
  const cars = carsOf(host), own = ownOf(host, cars), s = stateOf(host);
  const id = JSON.stringify([name, entry.size, entry.modified, car ?? null, setup ?? null, preferOwn === true]);
  // a changed save file counts only for a run whose setup comes from the player's own setups
  const k = s.kept.findIndex(x => x.id === id && (!x.run.usesOwn || x.version === own.version));
  if (k >= 0) {
    const [x] = s.kept.splice(k, 1);
    s.kept.unshift(x);
    return x.run;
  }
  const bytes = host.runBytes(name);
  if (bytes === null || bytes === undefined) {
    throw new AnalysisError('unknown-run', `There is no saved run named "${name}". list_runs gives the names of the saved runs.`);
  }
  const run = openRun({ name, bytes, carData: cars, setups: own.bySlug, setupName: setup ?? undefined, carSlug: car ?? undefined, setupOwn: preferOwn === true });
  s.kept = s.kept.filter(x => x.id !== id);
  s.kept.unshift({ id, version: own.version, run });
  s.kept.length = Math.min(s.kept.length, MOST_KEPT);
  return run;
}

// ------------------------------------------------------------------ cutting lists to fit

/** The answer with its list `key` cut to fit in MOST_CHARACTERS, saying how many were left out and how to get them. */
function fitList(answer, key, what, how) {
  if (size(answer) <= MOST_CHARACTERS) return answer;
  const all = answer[key];
  let lo = 0, hi = all.length;
  const with_ = k => {
    const left = all.length - k;
    return { ...answer, [key]: all.slice(0, k), leftOut: left,
      note: [`${left} of the ${all.length} ${what} are left out: the answer holds at most ${MOST_CHARACTERS} characters. ${how}`, answer.note].filter(Boolean).join(' ') };
  };
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (size(with_(m)) <= MOST_CHARACTERS) lo = m; else hi = m; }
  return with_(lo);
}

// ------------------------------------------------------------------ list_runs

/** What a run's file name tells (runfile.js runFileName): car, stage, setup, start, stage time. */
function nameParts(name, cars, own) {
  const m = /^(.*) (\d{4}-\d{2}-\d{2}) (\d{2})-(\d{2})(?: (\d+)m(\d{2})\.(\d{3})s)?\.acrdrive$/.exec(name);
  if (!m) return { nameNotRead: true };
  const [, head, day, hh, mm, min, sec, ms] = m;
  // the car: the longest car name the head starts with
  const models = [...new Set(Object.values(cars).map(c => c.game.car.replay?.carModel).filter(Boolean))].sort((a, b) => b.length - a.length);
  const carModel = models.find(c => head === c || head.startsWith(`${c} - `)) ?? null;
  const slugs = carModel ? Object.keys(cars).filter(s => cars[s].game.car.replay?.carModel === carModel) : [];
  let rest = carModel ? head.slice(carModel.length + 3) : head, setup = null;
  // the setup: a name the car knows at the end (its default setups and the player's own), else not known
  const names = [...new Set(slugs.flatMap(s => [...cars[s].data.setups.map(x => x.name), ...(own[s] ?? []).map(x => x.name)]))]
    .sort((a, b) => b.length - a.length);
  const hit = names.find(n => rest.endsWith(` - ${n}`));
  if (hit) { setup = hit; rest = rest.slice(0, -(hit.length + 3)); }
  return {
    carModel, cars: slugs, track: hit ? rest : null, ...(hit ? {} : { trackAndSetup: rest }), setup,
    started: `${day} ${hh}:${mm}`, stageTime_s: min === undefined ? null : Number(min) * 60 + Number(sec) + Number(ms) / 1000,
  };
}

/** A name or a search word as the search compares them: lower case, without accents, an underscore as a space. */
const searchable = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/_/g, ' ');

function listRuns(host, args) {
  const most = args.most ?? DEFAULT_RUNS, skip = args.skip ?? 0;
  const words = searchable(args.search ?? '').split(/\s+/).filter(Boolean);
  const saved = host.runs().filter(r => r.name.endsWith(RUN_FILE_EXT));
  const all = saved.filter(r => words.every(w => searchable(r.name).includes(w)));
  const cars = carsOf(host), own = ownOf(host, cars).bySlug;
  const asked = all.slice(skip, skip + most).map(r => ({ name: r.name, ...nameParts(r.name, cars, own), size_MB: fixed(r.size / 1e6, 1) }));
  const make = k => {
    const runs = asked.slice(0, k), leftOut = all.length - runs.length, cut = asked.length - k;
    const skipped = Math.min(skip, all.length), past = all.length - skipped - asked.length;
    const why = [skipped && `${skipped} newer skipped ("skip")`, past && `${past} older past "most" (${most})`,
      cut && `${cut} left out for the answer's size (at most ${MOST_CHARACTERS} characters)`].filter(Boolean);
    const notes = [
      !saved.length && 'No runs are saved.',
      saved.length && !all.length && words.length && `No saved run's name holds every search word (${words.map(quote).join(', ')}); the search `
        + 'ignores case and accents and takes an underscore as a space. list_runs without "search" lists every run.',
      leftOut && all.length && `${leftOut} of the ${all.length} runs${words.length ? ' that hold every search word' : ''} are not listed (${list(why)}): `
        + 'use "skip" and "most" to list others.',
      runs.some(r => r.trackAndSetup) && 'trackAndSetup: the stage and the setup\'s name as the file name holds them, where the setup is none the car knows now; run_overview gives each.',
      runs.some(r => r.stageTime_s === null) && 'stageTime_s null: the file name holds no stage time, so the run holds no finish (run_overview says why).',
      runs.some(r => r.nameNotRead) && 'nameNotRead: the file was renamed, so its name does not tell its car, stage and start; run_overview does.',
    ].filter(Boolean);
    return { count: all.length, runs, leftOut, ...(notes.length ? { note: notes.join(' ') } : {}) };
  };
  let lo = 0, hi = asked.length;
  if (size(make(hi)) <= MOST_CHARACTERS) return make(hi);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (size(make(m)) <= MOST_CHARACTERS) lo = m; else hi = m; }
  return make(lo);
}

// ------------------------------------------------------------------ run_overview

const CHECK_TEXT = {
  fits: `At the run's standstill the springs' compression the model gives for this setup is within ${FIT_MM} mm of the recorded one, so it fits.`,
  off: 'The springs\' compression the model gives for this setup does not fit the run\'s records, so it is most likely not the setup that was driven.',
  unchecked: 'The setup could not be checked: the run has no standstill long enough for the car to settle, so its springs\' compression cannot '
    + 'be set against the model\'s.',
};

/** The brake bias in the stage: its value at the stage's first record, then each value it changed to, with the stage
 *  time of the change ([{ time, bias }], bias in percent as brakes.bias gives it), or null without the column. The player can move the bias
 *  during a stage with keys the game lets them assign. */
function biasInStage(run) {
  const B = run.cols.brakeBias, Tm = timeOf(run), out = [];
  if (!B || !run.cols.n) return null;
  for (let i = 0; i < run.cols.n; i++) {
    if (!Number.isFinite(B[i]) || (out.length && B[i] === B[i - 1])) continue;
    out.push({ time: fixed(Tm[i], 2), bias: fixed(100 * B[i], 2) });
  }
  return out.length ? out : null;
}

/** The run's check as an answer gives it. */
function checkOf(run) {
  const c = run.check;
  if (!c) return null;
  const texts = [CHECK_TEXT[c.state]];
  if (c.bias === 'off') {
    texts.push(`The brake bias recorded at the stage's start differs from this setup's by more than ${BIAS_FIT}, so it is most likely not the `
      + `setup that was driven${c.state === 'off' ? '' : ', although its springs fit'}.`);
  }
  const bias = biasInStage(run);
  if (bias && bias.length > 1) {
    texts.push(`The brake bias was moved during the stage (the game lets the player move it with keys): brakeBiasInStage gives each value from `
      + 'the stage time it was set; the setup is checked against the value at the start.');
  }
  if (run.setupSource === 'named' && c.state === 'off') {
    texts.push('It is used all the same, as it was named: the values from the physics model are then those of another setup than the one driven.');
  } else if (run.setupSource === 'named' && c.bias === 'off') texts.push('It is used all the same, as it was named.');
  else if (run.setupSource === 'file' && c.state === 'unchecked') texts.push('It is used all the same.');
  else if (run.setupSource === 'file' && c.bias === 'off') texts.push('It is used all the same: the brake bias does not change the model.');
  return { state: c.state, largestDifference_mm: c.mm, brakeBias: c.bias, ...(bias ? { brakeBiasInStage: bias } : {}), text: texts.join(' ') };
}

/** Where a named setup came from, in words; and when the car and the player both have a setup of its name, which was taken. */
const SOURCE = { file: 'saved with the run', default: 'named: a default setup of the car', own: 'named: one of the player\'s own' };
function bothText(name, from, ownArg) {
  return `The car has a default setup and the player an own setup, both named "${name}": the ${from === 'own' ? 'player\'s own' : 'default'} `
    + `was taken (${ownArg} true takes the player's own, false the default).`;
}

/** Which setup the model's numbers of a run are of: { name, source, check, brakeBias?, note?, alsoNamed? }, or null (none). */
function setupTag(run, ownArg = '"own"') {
  if (!run.setup) return null;
  const c = run.check;
  const tag = { name: run.setup.name, source: run.setupSource === 'named' ? SOURCE[run.namedFrom] : SOURCE.file,
    check: !c ? 'not checked' : c.state === 'fits' ? 'fits' : c.state === 'off' ? 'does not fit' : 'could not be checked' };
  if (c?.bias) tag.brakeBias = c.bias === 'fits' ? 'fits' : 'does not fit';
  if (c?.state === 'off') tag.note = 'This setup does not fit the run\'s records: the values from the physics model are those of another setup than the one driven.';
  else if (c?.state === 'unchecked') tag.note = 'The run has no standstill long enough to check this setup against it.';
  if (run.namedBoth) tag.alsoNamed = bothText(run.setup.name, run.namedFrom, ownArg);
  return tag;
}
/** Whether the setup is worth naming in an answer that used the model: named, not checked as fitting, or its bias off. */
const worthSaying = run => !!run.setup && (run.setupSource === 'named' || run.check?.state !== 'fits' || run.check?.bias === 'off');

// the events the physics model finds (events.js: the wheels' travel)
const MODEL_EVENTS = ['landing', 'stopContact', 'bottomingOut'];
/** Whether any of these measurement ids needs the physics model: an unknown id (refused later) and one not given (no
 *  needs) do not. */
function needsModel(ids) {
  return ids.some(id => { try { return !!measurement(id).needs?.includes('model'); } catch (e) { if (!(e instanceof AnalysisError)) throw e; return false; } });
}
/** The measurement ids a question names: its values, its conditions' and its grouping's. */
const idsOf = args => [...(Array.isArray(args.values) ? args.values : []), ...(Array.isArray(args.where) ? args.where.map(w => w?.value) : []),
  args.groupBy?.value].filter(x => typeof x === 'string');

/** obj with key: value put right after the key `after`. */
function put(obj, after, key, value) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) { out[k] = v; if (k === after) out[key] = value; }
  if (!(key in out)) out[key] = value;
  return out;
}
/** The answer with the run's setup named after `after` (as `key`), when the model was used and it is worth saying. */
function tagged(answer, run, used, key = 'setup', after = 'run', ownArg = '"own"') {
  if (!used || answer.error || !worthSaying(run)) return answer;
  return put(answer, after, key, setupTag(run, ownArg));
}

/** What the run cannot tell, in groups with one reason each: [{ reason, values }]. */
function notKnownOf(run) {
  const groups = new Map(), seen = new Set();
  // the values an older run file lacks: one group, whatever each lacks
  const OLDER = 'This run\'s file was saved before the run file kept what these need (the tyres\' forces and slip, temperatures, the brake '
    + 'bias, ...), so they are not known for this run; a newer run of the same car and stage holds them.';
  const add = (reason, id) => {
    if (/runs saved before the run file kept/.test(reason)) reason = OLDER;
    if (seen.has(id)) return;
    seen.add(id);
    if (!groups.has(reason)) groups.set(reason, []);
    groups.get(reason).push(id);
  };
  const NOT_SENT = 'The game does not send these (or sends 0 in every recording so far): list_measurements gives each one\'s text.';
  const NOT_CHECKED = 'These are not given: worked out from the recorded runs, they could not be checked against something independent; '
    + 'list_measurements gives each one\'s reason, and most name a value that is given in their place.';
  const NOT_WORKED_OUT = 'These are not worked out from a run (the setup tool gives the wheel rate at rest); list_measurements gives each one\'s text.';
  for (const m of MEASUREMENTS) {
    const why = m.needs.map(n => run.why(n)).find(Boolean);
    if (why) { add(why, m.id); continue; }
    if (m.args) { add('These need the road and the tyres, which the game does not record: give "road" and "tyre" (ask the player).', m.id); continue; }
    // a value the game sends that this file lacks (a run saved before the file kept it): the value says why
    if (m.source === 'game') {
      try { valuesOf(run, m); } catch (e) { if (!(e instanceof AnalysisError)) throw e; add(e.message, m.id); }
    }
  }
  for (const m of listMeasurements().filter(x => x.absent)) {
    add(/not worked out/.test(m.text) ? NOT_WORKED_OUT : /not (sent by|in the data)/.test(m.text) ? NOT_SENT : NOT_CHECKED, m.id);
  }
  return [...groups].map(([reason, values]) => ({ reason, values }));
}

function overview(run, own) {
  const T = timeOf(run), D = distanceOf(run);
  const out = { run: run.name, carModel: run.carModel, car: run.slug, track: run.track };
  if (!run.slug) out.carNote = run.why('car');
  else if (run.carDecided) out.carNote = run.carDecided;
  out.stage = {
    time_s: given(run.stageMs) ? run.stageMs / 1000 : null, length_m: fixed(D[run.to] - D[run.from], 1), seconds: fixed(T[run.to] - T[run.from], 3),
    records: run.to - run.from + 1,
    ...(run.why('stage') ? { note: run.why('stage') } : {}), ...(run.stageNote ? { attempts: run.stageNote } : {}),
  };
  const notes = [];
  if (run.setup) {
    out.setup = {
      name: run.setup.name, surface: run.setup.surface, tyresForSurface: run.setup.compound, source: run.setupSource,
      foundBy: run.setupSource === 'named' ? `Named with the setup argument: ${run.namedFrom === 'own' ? 'one of the player\'s own setups' : 'a default setup of the car'}.`
        : 'It is the setup saved with the run (the one selected on the site\'s Setups page when the run was saved), and the check did not refuse it.',
    };
    if (run.namedBoth) out.setup.alsoNamed = bothText(run.setup.name, run.namedFrom, '"own"');
    // values the car's data does not take (the Setups page's own check): said, and the model's numbers given all the same
    const wrong = notLegal(run.car, run.setup);
    if (wrong.length) {
      out.setup.notLegal = wrong;
      notes.push(`${wrong.length === 1 ? 'One value' : `${wrong.length} values`} of this setup ${wrong.length === 1 ? 'is' : 'are'} outside what the car's data `
        + 'takes (setup.notLegal). The values from the physics model are worked out with them as they are, all the same; the game was never '
        + 'checked with such values.');
    }
  } else out.setup = { name: null, why: run.why('model') };
  const check = checkOf(run);
  if (check) out.check = check;
  if (run.car) {
    out.tyres = {
      forcesRecorded: !run.why('tyres'), ofCar: run.car.data.compounds.map(c => c.id),
      namesInGame: tyreGameNames(run.car.data.compounds.map(c => c.id)),
      modelUses: run.setup?.compound ?? null,
      text: 'The game does not record which tyres were fitted; forcesRecorded says only whether the run\'s file holds the tyres\' forces and slip. '
        + 'The physics model works with the setup\'s tyres, as the Setups page picks them for its surface; unused_grip and the grip values take the '
        + `tyres the player names. ${SNOW_TYRES}`,
    };
  } else out.tyres = { forcesRecorded: !run.why('tyres') };
  if (out.tyres.forcesRecorded === false) out.tyres.why = run.why('tyres');
  out.corners = corners(run).length;
  const leftOut = bendsLeftOut(run);
  if (leftOut) out.cornersLeftOut = leftOut;
  const ev = eventsAnswer(run, { most: 1 });
  out.events = ev.counts;
  const touched = ev.touches ? touchesWords(run, ev.touches) : null;
  if (touched) { out.hitTouches = ev.touches; notes.push(touched.note); }
  if (ev.slidePoints) out.slidePoints = ev.slidePoints.total;
  if (ev.missing.length) {
    const byWhy = new Map();
    for (const { kind, why } of ev.missing) byWhy.set(why, [...(byWhy.get(why) ?? []), kind]);
    out.eventsNotKnown = [...byWhy].map(([why, kinds]) => ({ kinds, why }));
  }
  out.notKnown = notKnownOf(run);
  if (own.note) notes.push(own.note);
  if (notes.length) out.notes = notes;
  out.units = { 'stage.time_s': 's, the game\'s stage clock at the finish (null: no finish in this run)', 'stage.length_m': 'm driven from the stage\'s start',
    'stage.seconds': 's of stage time from the stage\'s start to its end in this run (time_s when the run holds its start and finish)', 'check.largestDifference_mm': 'mm, the largest of the four springs\' difference',
    ...('slidePoints' in out ? { slidePoints: `the sum of every slide's points, the page's sideways score (null: under 100 m of the stage driven); events lists the slides with theirs. ${NOT_LISTED_TEXT} ${SLIDE_POINTS_TEXT}` } : {}),
    ...('slide' in (out.events ?? {}) ? { 'events.slide': SLIDE_COUNT_TEXT } : {}),
    ...(touched ? { hitTouches: touched.text, ...(touched.pushedFrom ? { 'hitTouches.pushedFrom': touched.pushedFrom } : {}) } : {}),
    ...(out.check?.brakeBiasInStage ? { 'check.brakeBiasInStage': 'time: s from the stage\'s start; bias: the front brake bias in percent, as brakes.bias' } : {}) };
  return out;
}

// ------------------------------------------------------------------ setup

function setupAnswer(host, args) {
  const cars = carsOf(host), own = ownOf(host, cars);
  let car, setup, tag, first = null;
  if (given(args.run)) {
    const run = first = runOf(host, args.run, { car: args.car, setup: args.setup, own: args.own });
    // with a second run in the question, the refusal says which run it is about
    const two = given(args.againstRun), named = `The first run ("${args.run}")`;
    try { run.need('car'); } catch (e) { throw two && e instanceof AnalysisError ? new AnalysisError(e.code, `${named}: ${e.message}`, e.fields) : e; }
    if (!run.setup) throw new AnalysisError('not-known', two ? `${named} has no setup to set against the second: ${run.why('model')}` : run.why('model'));
    car = { slug: run.slug, ...run.car };
    setup = run.setup;
    tag = setupTag(run);
  } else {
    if (!given(args.car)) {
      throw bad(`The tool setup needs a run ("run") or a car ("car"): with a car alone it lists the car's setups, with a setup's name too ("setup") `
        + `it gives that setup. The cars are ${list(Object.keys(cars).map(quote))}.`);
    }
    if (!Object.hasOwn(cars, args.car)) {
      throw new AnalysisError('unknown-car', `There is no car "${args.car}". The cars are ${list(Object.keys(cars).map(quote))}.`);
    }
    car = carOf(args.car, cars[args.car]);
    if (!given(args.setup)) {
      // what works on a setup needs one: said, with the names to choose from
      const needs = SETUP_KEYS.filter(k => given(args[k]) && args[k] !== false);
      if (needs.length) {
        throw bad(`Without a run, ${list(needs.map(quote))} ${needs.length === 1 ? 'needs' : 'need'} "setup": the name of one of the ${args.car}'s default `
          + `setups (${list(car.data.setups.map(s => quote(s.name)))}) or of the player's own.`);
      }
      return carSetupsAnswer(car, own);
    }
    const named = namedSetup(car, own.bySlug[args.car] ?? [], args.setup, args.own === true);
    setup = named;
    tag = { name: named.name, source: SOURCE[named.from], ...(named.both ? { alsoNamed: bothText(named.name, named.from, '"own"') } : {}) };
  }
  if (given(args.tyre)) {
    const ids = car.data.compounds.map(c => c.id);
    if (!ids.includes(args.tyre)) throw bad(`The ${car.slug} has no tyres "${args.tyre}"; its tyres are ${list(ids.map(quote))}.`);
    setup = { ...setup, compound: args.tyre };
  }
  if (given(args.againstRun) && given(args.against)) {
    throw bad('"against" names a second setup and "againstRun" a second run whose setup to take: give one of them.');
  }
  const other = given(args.againstRun) ? otherRun(host, args.againstRun, car) : null;
  const against = given(args.against) ? namedSetup(car, own.bySlug[car.slug] ?? [], args.against, args.againstOwn === true)
    : other ? { ...other.setup } : null;
  const info = setupInfo({ car, setup, changes: args.changes, against, travel: args.alongTravel === true });
  info.setup = { ...info.setup, ...without(tag, ['name']) };
  if (against?.both) info.against.setup.alsoNamed = bothText(against.name, against.from, '"againstOwn"');
  if (other) info.against = { run: args.againstRun, ...info.against, setup: { ...info.against.setup, ...without(setupTag(other), ['name']) } };
  const out = given(args.run) ? { run: args.run, ...info } : info;
  if (!given(args.tyre) && setup.compound === startCompound(car.data, setup.surface)) out.tyresNote = 'The tyres are the ones the Setups page picks for the setup\'s surface; the game does not record which were fitted.';
  const notes = [];
  if (other) {
    const offFirst = notDriven(first), offOther = notDriven(other);
    if (offFirst || offOther) {
      notes.push(`The check of ${offFirst && offOther ? 'both runs says their setups are' : offFirst ? 'the first run says its setup is' : 'the second run says its setup is'} `
        + 'most likely not the one driven, so this may not be a comparison of the setups that were driven.');
    }
    const moved = [first, other].map(r => (r && (biasInStage(r)?.length ?? 0) > 1));
    if (moved[0] || moved[1]) {
      notes.push(`The brake bias was moved during the stage in ${moved[0] && moved[1] ? 'both runs' : moved[0] ? 'the first run' : 'the second run'}: `
        + 'the value compared here is the setup\'s own, not the ones used during the stage; run_overview of that run gives brakeBiasInStage.');
    }
  }
  if (own.note) notes.push(own.note);
  if (notes.length) out.note = notes.join(' ');
  return out;
}

// the arguments that work on a setup: without a run they need "setup"
const SETUP_KEYS = ['own', 'tyre', 'changes', 'against', 'againstOwn', 'againstRun', 'alongTravel'];

/** The setup tool with a car alone: what there is to name for that car (no values): its default setups, the player's own
 *  (newest first; the reason when the save file is missing or cannot be read), its stages (what save_setup saves a setup
 *  for) and its tyres, as run_overview names them. */
function carSetupsAnswer(car, own) {
  const stage = id => car.stages.find(s => s.id === id);
  const mine = own.note ? { notKnown: own.note } : (own.bySlug[car.slug] ?? []).map(s => ({
    name: s.name, surface: s.surface,
    // as a run's track names it: the place and the stage ("Wales Hafren South"); the save's own id for a stage the car's data lacks
    track: !s.track ? null : stage(s.track) ? `${stage(s.track).location} ${stage(s.track).name}` : s.track,
    saved: savedAt(s.time),
  }));
  const ids = car.data.compounds.map(c => c.id);
  const out = {
    car: car.slug, name: car.game.name,
    defaultSetups: car.data.setups.map(s => ({ name: s.name, surface: s.surface })),
    ownSetups: mine,
    stages: car.stages.map(s => ({ id: s.id, name: s.name, location: s.location, surfaces: s.surfaces })),
    tyres: { ofCar: ids, namesInGame: tyreGameNames(ids) },
    next: 'The tool setup with "car" and "setup" (one of these names) gives every setting of that setup with its legal values: the range and '
      + 'step, or every option, the game takes on its surface. "own": true takes the player\'s own setup where a default one has the same '
      + 'name. With "changes" too (any setting ids, a whole setup included) it checks the values against them.',
    units: { 'ownSetups.surface': 'the surface the setup is for: the one the save file names, else the first surface of the stage it was saved for; null: neither '
      + 'names one, and the tool setup then takes the car\'s ranges that hold on no particular surface (no surface\'s own range) and the car\'s first tyres',
      'ownSetups.track': 'the stage the setup was saved for, as a run\'s track names it; null: none', 'ownSetups.saved': 'the date and time the '
      + 'save file holds for it (the game\'s clock as it wrote it)', stages: 'the stages a setup can be saved for (save_setup\'s "stage" takes the id), '
      + 'each with the surfaces the game lists it with', 'tyres.ofCar': 'the ids the arguments "tyre" take' },
  };
  return Array.isArray(mine) ? fitList(out, 'ownSetups', 'own setups', 'Name one with "setup" all the same: the tool setup finds every own setup by name.') : out;
}

/** Whether a run's check says its setup is most likely not the one driven (by the springs or the brake bias). */
const notDriven = run => !!run?.check && (run.check.state === 'off' || run.check.bias === 'off');

/** The second run of the setup tool (againstRun), opened as run_overview opens it: its setup is the one set against the first
 *  (of the car `car`). A car name that fits several cars takes `car` when it is one of them. Throws AnalysisError. */
function otherRun(host, name, car) {
  let run = runOf(host, name, {}, 'againstRun');
  if (!run.slug) {
    const slugs = Object.entries(carsOf(host)).filter(([, c]) => c?.game?.car?.replay?.carModel === run.carModel).map(([s]) => s);
    if (slugs.includes(car.slug)) run = runOf(host, name, { car: car.slug }, 'againstRun');
    else if (slugs.length) {
      throw bad(`The second run ("${name}") was driven with the ${slugs.slice(0, -1).join(', ')} or the ${slugs.at(-1)} (the game sends one car name `
        + `for them), and this setup is of the ${car.slug}: only setups of one car can be set against each other.`);
    }
  }
  if (!run.slug) throw new AnalysisError('not-known', `The second run ("${name}") has no setup to set against this one: ${run.why('car')}`);
  if (run.slug !== car.slug) {
    throw bad(`The second run ("${name}") was driven with the ${run.slug}, and this setup is of the ${car.slug}: only setups of one car can be set `
      + 'against each other.');
  }
  if (!run.setup) {
    throw new AnalysisError('not-known', `The second run ("${name}") has no setup to set against this one: ${run.why('model')} The "setup" argument `
      + 'is the first one\'s: to set a setup you know against this one, name it with "against" instead of "againstRun".');
  }
  return run;
}

// ------------------------------------------------------------------ save_setup

// host.writeSave's refusals, each with its own sentence (SAVE_TEXT); anything else it throws is save-failed
const WRITE_CODES = ['game-running', 'changed', 'no-save', 'not-a-setups-save', 'call-ended', 'save-failed'];

/** The save file as the host gives it, or null; a read that fails is refused (nothing can be built on it). */
function saveRead(host) {
  try { return host.saveBytes() ?? null; } catch (e) {
    try { host.log?.(`save_setup: the save file could not be read: ${e?.message ?? e}`); } catch { /* the log is no part of the answer */ }
    throw new AnalysisError('no-save', SAVE_TEXT.unreadable);
  }
}

/** Forget the player's own setups kept from the save file, so the next question reads the file as it is now. The count
 *  of reads stays: a kept run that used the old ones is opened again (runOf compares it). */
function forgetSave(host) {
  const s = stateOf(host);
  if (s.save) s.save = { ...s.save, bytes: undefined };
}

/** save_setup (saveSetup.js does the work): the values checked, then the file built and written; on 'changed' read and
 *  built once more with the same values, as the page's save does (companion.js saveThrough). Nothing is written when a step
 *  refuses. */
function saveSetupAnswer(host, args) {
  if (typeof host.writeSave !== 'function') throw new AnalysisError('cannot-save', SAVE_TEXT['cannot-save']);
  const cars = carsOf(host);
  if (!Object.hasOwn(cars, args.car)) {
    throw new AnalysisError('unknown-car', `There is no car "${args.car}". The cars are ${list(Object.keys(cars).map(quote))}.`);
  }
  const car = carOf(args.car, cars[args.car]);
  let bytes = saveRead(host);
  // no file, or one that cannot be read: said before anything about the setups, as the player's own are not known
  const own = ownOf(host, cars, bytes);
  if (!bytes) throw new AnalysisError('no-save', SAVE_TEXT['no-save']);
  if (own.note) throw new AnalysisError('no-save', SAVE_TEXT.unreadable);
  const request = saveRequest(car, own.bySlug[car.slug] ?? [], args);
  const { from } = request;
  const fromTag = { name: from.name, source: from.from === 'own' ? 'one of the player\'s own' : 'a default setup of the car',
    surface: from.surface,
    ...(from.both ? { alsoNamed: bothText(from.name, from.from, '"fromOwn"') } : {}) };
  for (let attempt = 1; ; attempt++) {
    const built = saveBuilt(car, bytes, request, new Date());
    let wrote;
    try {
      wrote = host.writeSave(built.next.toBase64(), bytes.toBase64());
    } catch (e) {
      forgetSave(host); // after save-failed the file may have changed
      const code = WRITE_CODES.includes(e?.code) ? e.code : 'save-failed';
      if (code === 'changed' && attempt < 2) { bytes = saveRead(host); continue; }
      if (!WRITE_CODES.includes(e?.code)) {
        try { host.log?.(`save_setup: writeSave failed: ${e?.code ?? ''} ${e?.message ?? e}`); } catch { /* the log is no part of the answer */ }
      }
      throw new AnalysisError(code, SAVE_TEXT[code]);
    }
    forgetSave(host);
    return savedAnswer(car, request, built, typeof wrote?.backup === 'string' ? wrote.backup : null, fromTag);
  }
}

// ------------------------------------------------------------------ the answer

const without = (obj, keys) => Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));
const runArgs = args => ({ car: args.car, setup: args.setup, own: args.own });
const RUN_KEYS = ['run', 'car', 'setup', 'own'];

function ask(tool, args, host) {
  switch (tool) {
    case 'list_runs': return listRuns(host, args);
    case 'run_overview': {
      const run = runOf(host, args.run, runArgs(args));
      return overview(run, ownOf(host, carsOf(host)));
    }
    case 'list_measurements': {
      if (!given(args.group) && !given(args.search)) {
        return {
          groups: GROUPS.map(g => {
            const all = listMeasurements({ group: g });
            const absent = all.filter(m => m.absent).map(m => m.id);
            return { group: g, ids: all.filter(m => !m.absent).map(m => m.id), ...(absent.length ? { notGiven: absent } : {}) };
          }),
          note: 'Only the ids: ask with "group" or "search" for each value\'s unit, sign and meaning. notGiven: values that are not in the data '
            + 'or not worked out; their text says why.',
        };
      }
      return fitList({ measurements: listMeasurements({ group: args.group, search: args.search }) }, 'measurements', 'measurements',
        'Ask with a narrower group or search word for the rest.');
    }
    case 'measure': {
      const run = runOf(host, args.run, runArgs(args));
      return tagged(measure(run, without(args, RUN_KEYS)), run, needsModel(idsOf(args)));
    }
    case 'series': {
      const run = runOf(host, args.run, runArgs(args));
      return tagged(series(run, without(args, RUN_KEYS)), run, needsModel(idsOf(args)));
    }
    case 'corners': {
      // corners are found on the path and the recorded forces alone: the physics model is not used
      const run = runOf(host, args.run, runArgs(args));
      return fitList(cornersAnswer(run, given(args.corner) ? { corner: args.corner } : {}), 'corners', 'corners',
        'Ask for one corner by its number for the rest.');
    }
    case 'events': {
      const run = runOf(host, args.run, runArgs(args));
      const request = without(args, RUN_KEYS);
      const cornerOf = (r, from, to) => cornerHolding(r, from, to).corner; // a slide's corner, as unused_grip gives a place's
      let most = request.most ?? MOST_EVENTS, a = eventsAnswer(run, { ...request, most }, { cornerOf });
      // fewer, until it fits: the strongest of each kind stay
      while (size(a) > MOST_CHARACTERS && most > 1) {
        most = Math.max(1, Math.floor(most * MOST_CHARACTERS / size(a) * 0.95));
        a = eventsAnswer(run, { ...request, most }, { cornerOf });
        a.note = [`${most} events are listed, the most that fit in one answer of at most ${MOST_CHARACTERS} characters.`, a.note].filter(Boolean).join(' ');
      }
      const kinds = Array.isArray(request.kinds) && request.kinds.length ? request.kinds : EVENT_KINDS;
      return tagged(a, run, !!run.replay && kinds.some(k => MODEL_EVENTS.includes(k)));
    }
    case 'shifts': {
      // the setup's gears are used for too high a gear and the shift at the limiter only
      const run = runOf(host, args.run, runArgs(args));
      const request = without(args, RUN_KEYS);
      let most = request.most ?? MOST_SHIFTS, a = shiftsAnswer(run, { ...request, most });
      while (size(a) > MOST_CHARACTERS && most > 1) {
        most = Math.max(1, Math.floor(most * MOST_CHARACTERS / size(a) * 0.95));
        a = shiftsAnswer(run, { ...request, most });
        a.note = `${most} items are listed, the most that fit in one answer of at most ${MOST_CHARACTERS} characters. ${a.note}`;
      }
      return tagged(a, run, !!shifts(run).car.gears);
    }
    case 'unused_grip': {
      // the grip values come from the recorded forces and the tyres' data: the physics model is not used
      const run = runOf(host, args.run, runArgs(args));
      const request = without(args, RUN_KEYS);
      let most = request.most ?? MOST_PLACES, a = unusedGrip(run, { ...request, most });
      while (size(a) > MOST_CHARACTERS && most > 1) {
        most = Math.max(1, Math.floor(most * MOST_CHARACTERS / size(a) * 0.95));
        a = unusedGrip(run, { ...request, most });
        a.note = `${most} places of each kind are listed, the most that fit in one answer of at most ${MOST_CHARACTERS} characters. ${a.note}`;
      }
      return a;
    }
    case 'compare_runs': {
      const a = runOf(host, args.run, runArgs(args));
      const b = runOf(host, args.other, { car: args.otherCar, setup: args.otherSetup, own: args.otherOwn }, 'other');
      const used = needsModel(idsOf({ values: args.values }));
      const out = compareRuns(a, b, without(args, [...RUN_KEYS, 'other', 'otherCar', 'otherSetup', 'otherOwn']));
      const withA = tagged(out, a, used, 'setup', 'other');
      return tagged(withA, b, used, 'otherSetup', 'setup' in withA ? 'setup' : 'other', '"otherOwn"');
    }
    case 'setup': return setupAnswer(host, args);
    case 'save_setup': return saveSetupAnswer(host, args);
    default: throw new Error(`no tool ${tool}`);
  }
}

/** The answer to a tool's call as JSON text (see the top of this file). Never throws. */
export function answer(tool, argsJson, host = globalThis.host) {
  try {
    const t = BY_NAME.get(tool);
    if (!t) throw bad(`There is no tool "${tool}". The tools are ${list(TOOLS.map(x => quote(x.name)))}.`);
    const { args, empty } = argsOf(t, argsJson);
    let out = ask(tool, args, host);
    if (empty.length) {
      out = { ...out, emptyLeftOut: `${list(empty.map(quote))} came as ${empty.length === 1 ? 'an empty text and counts' : 'empty texts and count'} as left out.` };
    }
    let text = JSON.stringify(out);
    // setup with changes (a whole setup to check, of a car with many brake parts): its values without their lists of options,
    // which the same setup without changes gives, before it is refused
    if (text.length > MOST_CHARACTERS && tool === 'setup' && out.changed) {
      const LISTS = ['options', 'optionsBy', 'optionLabels'];
      out = { ...out, values: out.values.map(v => without(v, LISTS)), valuesCut: 'To fit in one answer, the settings in values are given without '
        + `their ${list(LISTS)}: the tool setup with the same setup and no changes gives them.` };
      text = JSON.stringify(out);
    }
    if (text.length > MOST_CHARACTERS) {
      // setup: the arguments that make its answer long, when they were sent
      const long = tool === 'setup' ? ['alongTravel', 'against', 'againstRun'].filter(k => given(args[k]) && args[k] !== false) : [];
      throw bad(`The answer would hold ${text.length} characters, more than the ${MOST_CHARACTERS} one answer can. Ask for less`
        + `${long.length ? `: ${list(long.map(quote), 'or')} ${long.length === 1 ? 'makes' : 'make'} it long, so leave ${long.length === 1 ? 'it' : 'one'} out or ask for ${long.length === 1 ? 'it' : 'each'} in a call of its own` : ''}.`);
    }
    return text;
  } catch (e) {
    if (e instanceof AnalysisError) return JSON.stringify({ error: e.code, message: e.message, ...e.fields });
    const code = e?.name === 'HostError' || Object.hasOwn(HOST_TEXT, e?.code ?? '') ? e.code : null;
    if (code && Object.hasOwn(HOST_TEXT, code)) return JSON.stringify({ error: code, message: HOST_TEXT[code] });
    try { host?.log?.(`${tool} failed: ${e?.message ?? e}\n${e?.stack ?? ''}`); } catch { /* the log is no part of the answer */ }
    return JSON.stringify({ error: 'internal', message: INTERNAL });
  }
}
