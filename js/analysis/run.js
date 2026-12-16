// A saved run opened for the analysis: the run file's columns, its car, the setup the model works with, the setup check,
// the stage's start and finish, and why something is not known. What every question about a run reads first.
// Pure: no browser and no Node; it runs in Node (the tests) and in the companion app's JavaScript engine. It reads nothing
// itself: the caller hands over the bytes and the data. It repeats no calculation of the page: the run file
// (runfile.js), the car (given.js prepareCar, as the page's useGame), the setup of a run file and an own setup
// (runsetup.js, as the page), the check and the replay (replay.js), the stage clock (telemetry.js).
//
// openRun({ name, bytes, carData, setups, setupName, carSlug }) -> Run
//   name: the run file's name (said in sentences; never a path). bytes: the file's bytes (Uint8Array or ArrayBuffer;
//   null or undefined: no run of that name). carData: { <slug>: { data: setups-data/<slug>.json, game:
//   setups-data/<slug>.game.json } }, every car the caller knows; it is not changed. setups: { <slug>: [the player's own
//   setups of that car, as savefile.js carSetups gives them] } (a car missing: none). setupName: a setup to use in place
//   of the file's: one of the car's default setups or of the player's own, by name. carSlug: the car, for a run whose
//   car name fits more than one car (both Delta S4s send "Lancia Delta S4").
//
// Run = {
//   name, cols (runfile.js decodeRun's columns), carModel, track, started (Date),
//   slug: the car's slug | null (not known, or not decided: why('car')),
//   car: { data, game (the car as the page prepares it: given.js prepareCar), axles, stages } | null,
//   stageMs: the final stage time (whole ms) when the run holds the finish, else null,
//   from, to: the first and the last record of the stage (both included): from the record before the stage clock's first
//     step to the first record that shows the final time; without the start, from its first record; without the finish,
//     to its last record; without a stage clock, the whole run (why('stage')),
//   setup: { name, surface, values, compound } | null: the setup the model works with,
//   setupSource: 'named' (setupName) | 'file' (the run file's, not refused by the check) | null (none: why('model')),
//   check: replay.js checkSetup's result for the named setup, else for the file's (also when it refused it), else null,
//   given: given.js replayGiven's for `setup` | null, replay: replay.js buildReplay's for `setup` | null,
//   why(need) -> null, or one or two plain sentences on why values that need it are not known in this run;
//     need: 'tyres' (the tyres' forces and slip in the file) | 'car' (the car's data) | 'model' (a car and a setup) |
//     'stage' (the stage's start and finish),
//   need(need): throws why(need) as an AnalysisError (unknown-car or ambiguous-car for the car, else not-known),
//   memo(key, fn) -> fn(run) worked out on the first call for `key` and kept with the run (a value that throws is not),
// }
// check, setup, setupSource, given and replay are worked out on first use, through memo (keys 'check', 'replay'): the
// file's setup is used only once the check has not refused it. Nothing is worked out per record while opening but the
// file's columns and the stage clock.

import { AnalysisError } from './errors.js';
import { RunFileError, decodeRun } from '../setups/runfile.js';
import { acceptedValues, paramsForSurface, runSetupOwn, runSetupSurface, saveSetupValues, setupCar, startCompound } from '../setups/runsetup.js';
import { prepareCar, replayGiven } from '../setups/given.js';
import { HELD_SHARE, buildReplay, checkSetup } from '../setups/replay.js';
import { stageResult, stageTimes } from '../setups/telemetry.js';

export const NEEDS = Object.freeze(['tyres', 'model', 'car', 'stage']);

// the tyres' values the game sends that a run saved before the file kept them does not have
const TYRE_COLUMNS = { fx: 'force along the wheel', fy: 'force across it', slipRatio: 'slip ratio', slipAngle: 'slip angle' };
// how many of the player's own setups a sentence names
const OWN_NAMED_MAX = 20;
// a setting's value and the value the car accepts for it, as one (the page's steps are 0.0001 and more)
const SAME = 1e-6;

const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const quoted = names => names.map(n => `"${n}"`);

// the car as the page prepares it, once per car data object: { game, axles }
const prepared = new WeakMap();
function carOf(slug, entry) {
  if (!prepared.has(entry.game)) {
    // a copy of the car: the caller's data is not changed (prepareCar adds the floor, the lanes and ride height to it)
    const { car, axles } = prepareCar({ ...entry.game.car }, entry.data.body);
    prepared.set(entry.game, { game: car, axles });
  }
  return { slug, data: entry.data, ...prepared.get(entry.game), stages: entry.game.stages ?? [] };
}

/** Every value of the file's setup is one the car has and accepts as it is, on the setup's surface. */
function acceptsAll(data, setup) {
  const params = paramsForSurface(data.params, setup.surface || undefined);
  const ok = acceptedValues(params, setup.values);
  return Object.entries(setup.values).every(([id, v]) => Object.hasOwn(ok, id)
    && (typeof v === 'number' ? Math.abs(ok[id] - v) <= SAME : ok[id] === v));
}

/** The run's car: { car } | { problem: { code, text } }. */
function findCar({ carModel, fileSetup, carData, carSlug }) {
  const slugs = Object.keys(carData).filter(s => carData[s]?.game?.car?.replay?.carModel === carModel);
  if (carSlug !== undefined && carSlug !== null) {
    if (typeof carSlug !== 'string' || !Object.hasOwn(carData, carSlug)) {
      throw new AnalysisError('unknown-car', `There is no car "${carSlug}" in this version of the app.${slugs.length
        ? ` The cars this run's car name fits: ${list(slugs)}.` : ''}`);
    }
    if (!slugs.includes(carSlug)) {
      throw new AnalysisError('bad-request', `This run was recorded with "${carModel}", and the car ${carSlug} is another car.${slugs.length
        ? ` The cars this run's car name fits: ${list(slugs)}.` : ''}`);
    }
    return { car: carOf(carSlug, carData[carSlug]) };
  }
  if (!slugs.length) {
    return { problem: { code: 'unknown-car', text: `This run was recorded with "${carModel}", a car this version of the app does not know, `
      + 'so the values that need the car\'s data are not known; the recorded values are there. A newer version of the companion app may know it.' } };
  }
  if (slugs.length === 1) return { car: carOf(slugs[0], carData[slugs[0]]) };
  // one car name, several cars: the one whose settings accept every value of the run's setup
  const fit = fileSetup ? slugs.filter(s => acceptsAll(carData[s].data, fileSetup)) : [];
  if (fit.length === 1) return { car: carOf(fit[0], carData[fit[0]]) };
  const setupSays = fileSetup ? 'the setup saved with this run does not tell which' : 'this run\'s file holds no setup that tells which';
  return { problem: { code: 'ambiguous-car', text: `The game sends the car name "${carModel}" for ${slugs.length} cars (${list(slugs)}), and `
    + `${setupSays}, so the values that need the car's data are not known; the recorded values are there. Name the car (the car argument: `
    + `${slugs.length === 2 ? 'either' : 'one'} of ${list(slugs)}) to get them.` } };
}

/** How to name a setup, for a sentence: the setup argument, with the car's default setups and how many own ones. */
function nameHint(car, own) {
  const mine = own.length ? `, or one of the player's own (${own.length} of this car in the game's save file)` : ', or one of the player\'s own';
  return `the setup argument: one of the car's default setups, ${list(quoted(car.data.setups.map(d => d.name)))}${mine}`;
}

/** A setup named by the caller: { setup } of the car; throws unknown-setup when the car has none of that name. */
function namedSetup(car, own, name) {
  const d = car.data.setups.find(x => x.name === name);
  if (d) return { name: d.name, surface: d.surface, values: { ...d.values }, compound: startCompound(car.data, d.surface) };
  // the newest of the player's own setups of that name
  const mine = own.filter(s => s.name === name).sort((a, b) => b.time - a.time)[0];
  if (mine) {
    return { name: mine.name, surface: mine.surface, values: saveSetupValues(car.data, s => paramsForSurface(car.data.params, s), mine),
      compound: startCompound(car.data, mine.surface) };
  }
  const names = [...new Set(own.map(s => s.name))];
  const ownText = names.length ? `; the player's own: ${list(quoted(names.slice(0, OWN_NAMED_MAX)))}${names.length > OWN_NAMED_MAX
    ? ` and ${names.length - OWN_NAMED_MAX} more` : ''}` : '';
  throw new AnalysisError('unknown-setup', `The ${car.slug} has no setup named "${name}". Its default setups are `
    + `${list(quoted(car.data.setups.map(x => x.name)))}${ownText}.`);
}

/** The run file's setup as a setup of the car, as the page makes it: { setup } | { problem } (none, or not for this car). */
function fileSetupOf(car, own, file, track) {
  const hint = nameHint(car, own);
  if (!file) return { problem: `The file of this run holds no setup, so the values from the physics model are not known. Name a setup (${hint}) to get them.` };
  const rc = setupCar(car.data, car.stages);
  // the page's list (its default setups, then the player's own) for a file saved before the page knew the setup's surface
  const listed = [...car.data.setups, ...own].map(s => ({ name: s.name, surface: s.surface }));
  const setup = runSetupOwn(file, rc, file.surface === '' ? runSetupSurface(file, rc, listed, track) : null);
  if (!setup) {
    return { problem: `The setup saved with this run ("${file.name}") is for a road surface the ${car.slug} has no setups for, so the values `
      + `from the physics model are not known. Name a setup (${hint}) to get them.` };
  }
  return { setup: { name: setup.name, surface: setup.surface, values: setup.values, compound: setup.compound } };
}

/** The stage's records: { from, to, ms, problem }. */
function stageOf(cols) {
  const n = cols.n, whole = { from: 0, to: n - 1, ms: null };
  const times = stageTimes(cols);
  if (!times) {
    return { ...whole, problem: 'This run was saved without the game\'s stage clock, so its start and finish are not known: the whole run counts, '
      + 'with any time standing before the start and after the finish.' };
  }
  let first = 0;
  while (first < n && !(times[first] > 0)) first++;
  if (first === n) {
    return { ...whole, problem: 'The game\'s stage clock never ran in this run, so its start and finish are not known: the whole run counts.' };
  }
  const startSeen = first > 0 && times[first - 1] === 0;
  const ms = stageResult(cols);
  let to = n - 1;
  if (ms !== null) while (to > 0 && cols.stageMs[to - 1] === ms) to--;
  const from = startSeen ? first - 1 : 0;
  const missing = [!startSeen && 'start', ms === null && 'finish'].filter(Boolean);
  const problem = !missing.length ? null
    : missing.length === 2 ? 'This run holds neither the stage\'s start nor its finish, so the whole run counts, from its first record to its last.'
      : missing[0] === 'start' ? 'This run begins after the stage\'s start, so the stage counts from the run\'s first record.'
        : 'This run ends before the stage\'s finish, so the stage counts up to the run\'s last record.';
  return { from, to, ms, problem };
}

/** Open a saved run (see the top of this file). Throws AnalysisError. */
export function openRun({ name, bytes, carData = {}, setups = {}, setupName, carSlug } = {}) {
  if (bytes === null || bytes === undefined) {
    throw new AnalysisError('unknown-run', `There is no saved run named "${name}". The list of saved runs gives their names.`);
  }
  if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
    throw new AnalysisError('bad-request', 'The run\'s bytes were not handed over as bytes.');
  }
  if (setupName !== undefined && setupName !== null && (typeof setupName !== 'string' || setupName === '')) {
    throw new AnalysisError('bad-request', 'A setup is named by its name, a text.');
  }
  let decoded;
  try {
    decoded = decodeRun(bytes);
  } catch (e) {
    if (e instanceof RunFileError && e.code === 'newer') {
      throw new AnalysisError('not-a-run', `"${name}" was saved by a newer version of ACR Setup Studio than this one. `
        + 'A newer version of the companion app can open it.');
    }
    throw new AnalysisError('not-a-run', `"${name}" is not a saved run, or the file is damaged.`);
  }
  const { cols, carModel, track, started } = decoded;
  const found = findCar({ carModel, fileSetup: decoded.setup, carData, carSlug });
  const car = found.car ?? null, carProblem = found.problem ?? null;
  const own = car && Array.isArray(setups?.[car.slug]) ? setups[car.slug] : [];

  // the setup the model works with: the one named, else the file's (once the check has not refused it)
  if (setupName !== undefined && setupName !== null && carProblem) throw new AnalysisError(carProblem.code, carProblem.text);
  const named = car && setupName ? namedSetup(car, own, setupName) : null;
  const file = car && !named ? fileSetupOf(car, own, decoded.setup, track) : null;
  const tried = named ?? file?.setup ?? null;
  const givenOf = s => replayGiven({ car: car.game, axles: car.axles, values: s.values, compound: s.compound });
  const triedGiven = tried ? givenOf(tried) : null;
  const stage = stageOf(cols);
  const cache = new Map();

  const run = {
    name, cols, carModel, track, started,
    slug: car?.slug ?? null,
    car: car ? { data: car.data, game: car.game, axles: car.axles, stages: car.stages } : null,
    stageMs: stage.ms, from: stage.from, to: stage.to,
    memo(key, fn) {
      if (cache.has(key)) return cache.get(key);
      const value = fn(run);
      cache.set(key, value);
      return value;
    },
    get check() { return run.memo('check', () => (triedGiven ? checkSetup(cols, triedGiven) : null)); },
    get setupSource() { return named ? 'named' : tried && run.check?.state !== 'off' ? 'file' : null; },
    get setup() { return run.setupSource ? tried : null; },
    get given() { return run.setupSource ? triedGiven : null; },
    get replay() { return run.memo('replay', () => (run.given ? buildReplay(cols, run.given) : null)); },
    why(need) {
      if (need === 'tyres') {
        const missing = Object.keys(TYRE_COLUMNS).filter(c => !cols[c]);
        return missing.length ? `This run's file does not hold the tyres' ${list(missing.map(c => TYRE_COLUMNS[c]))} (runs saved before the `
          + 'run file kept them do not), so the values that need them are not known for this run.' : null;
      }
      if (need === 'car') return carProblem?.text ?? null;
      if (need === 'stage') return stage.problem;
      if (need === 'model') {
        if (carProblem) return carProblem.text;
        if (run.setupSource) return null;
        if (file?.problem) return file.problem;
        // refused for the records held at an end of the travel, else for the springs at a standstill (replay.js checkSetup)
        const c = run.check, detail = c.held > HELD_SHARE ? ` (on ${Math.round(c.held * 100)} % of the records a wheel is past the travel this `
          + 'setup allows)' : ` at a standstill (${c.mm} mm apart)`;
        return `The setup saved with this run ("${tried.name}") does not fit the springs' compression the run recorded${detail}, so it is `
          + 'most likely not the setup that was driven, and the values from the physics model are not known. Name the setup that was driven '
          + `(${nameHint(car, own)}) to get them.`;
      }
      throw new AnalysisError('bad-request', `"${need}" is not something a run can lack; it is one of ${list(quoted(NEEDS))}.`);
    },
    need(need) {
      const text = run.why(need);
      if (text === null) return;
      throw new AnalysisError((need === 'car' || need === 'model') && carProblem ? carProblem.code : 'not-known', text);
    },
  };
  return run;
}
