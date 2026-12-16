// A saved run opened for the analysis: the run file's columns, its car, the setup the model works with, the setup check,
// the stage's start and finish, and why something is not known. What every question about a run reads first.
// Pure: no browser and no Node; it runs in Node (the tests) and in the companion app's JavaScript engine. It reads nothing
// itself: the caller hands over the bytes and the data. It repeats no calculation of the page: the run file
// (runfile.js), the car (given.js prepareCar, as the page's useGame), the setup of a run file and an own setup
// (runsetup.js, as the page), the check and the replay (replay.js), the stage clock (telemetry.js).
//
// openRun({ name, bytes, carData, setups, setupName, carSlug, setupOwn }) -> Run
//   name: the run file's name (said in sentences; never a path). bytes: the file's bytes (Uint8Array or ArrayBuffer;
//   null or undefined: no run of that name). carData: { <slug>: { data: setups-data/<slug>.json, game:
//   setups-data/<slug>.game.json, gearing: data/<slug>.json (may be left out: null) } }, every car the caller
//   knows; it is not changed. setups: { <slug>: [the player's own
//   setups of that car, as savefile.js carSetups gives them] } (a car missing: none). setupName: a setup to use in place
//   of the file's: one of the car's default setups or of the player's own, by name. carSlug: the car, for a run whose
//   car name fits more than one car (both Delta S4s send "Lancia Delta S4"). setupOwn: true to take the
//   player's own setup of setupName when the car also has a default setup of that name.
//
// Run = {
//   name, cols (runfile.js decodeRun's columns, cut to the stage's records: only the stage counts, so nothing the car did
//     before the start or after the finish reaches an answer; views of the file's columns, which nothing may write into),
//   carModel, track, started (Date),
//   slug: the car's slug | null (not known, or not decided: why('car')),
//   carDecided: the sentence saying the car was told from the setup's values in the file, when its car name fits more
//     than one car (both Delta S4s); null otherwise,
//   car: { data, game (the car as the page prepares it: given.js prepareCar), axles, stages, gearing (carData's, or null) } | null,
//   from, to: the stage's first and last record in cols, so 0 and cols.n - 1; fileFrom, fileTo: the same records in the
//     run file. stageMs and the stage: from the game's stage clock (stageMs). The clock's records are cut into attempts at
//     each drop (a time smaller than the one before, or -1 after a time, unless that -1 stands at most CLOCK_BLANK_S
//     (0.1 s) and the time after it is not smaller than the one before it); a record of -1 belongs to none, and an attempt
//     whose clock does not rise is none (a time left standing from the run before). An attempt starts at its last record
//     of 0, or, when it begins above 0, at its first record (its start is not in the run), and ends at the first record
//     of its last time; it is finished when that time stands at least STAGE_DONE_S (1 s), and, when the clock drops after
//     it (a time that stands inside the run), the car drives on while it stands: at least FINISH_ROLL_M (5 m) from above
//     FINISH_KMH (20 km/h) at its first record, both by the recorded speed (telemetry.js runDistances) and by where the
//     car is (place.js placeAt, guarded against a contact point at 0, 0, 0: from the first record to the last of that
//     time that have a place; none: not moved): nobody knows whether the game
//     goes on sending the last speed in a pause. Nobody stops on a stage's finish line, and in a pause the car does not
//     move: a pause before a restart is no finish. The stage is the last finished
//     attempt, else the attempt whose clock rose most: fileFrom and fileTo (both included) are its start and end, stageMs its
//     final time in whole ms when it is finished, else null. For a run that ends with its finish stageMs is telemetry.js
//     stageResult's. Without a stage clock, or one that never rises, the stage is the whole run (why('stage')),
//   startSeen: true when the run holds the stage's start (its attempt starts at a record of 0), false when it does not,
//     null without a stage clock that rises,
//   stageNote: null, or a sentence when the run holds more than one attempt: how many, and which one counts (also for a
//     finished stage, where why('stage') is null: it is no reason a value is not known),
//   setup: { name, surface, values, compound } | null: the setup the model works with,
//   setupSource: 'named' (setupName) | 'file' (the run file's, not refused) | null (none: why('model')). The file's setup
//     is refused when the car does not take it as it is (a value out of range or between two steps, an option or tyres
//     the car does not have, a setting the car lacks, or one of the car's settings missing, as in a file of an older
//     page: never filled in from a default), and when the check refuses it,
//   check: replay.js checkSetup's result for the named setup, else for the file's (also when it refused it), else null
//     (no setup, or a file setup the car does not take). It reads the whole run file: the standstill it holds the springs
//     against is mostly the wait before the start; the share of records held at an end of the travel counts the stage's,
//   given: given.js replayGiven's for `setup` | null, replay: replay.js buildReplay's for `setup` over the stage | null,
//   why(need) -> null, or one or two plain sentences on why values that need it are not known in this run;
//     need: 'tyres' (the tyres' forces and slip in the file) | 'car' (the car's data) | 'model' (a car and a setup) |
//     'stage' (the stage's start and finish),
//   need(need): throws why(need) as an AnalysisError (unknown-car or ambiguous-car for the car, else not-known),
//   memo(key, fn) -> fn(run) worked out on the first call for `key` and kept with the run (a value that throws is not),
// }
// check, setup, setupSource, given and replay are worked out on first use and kept, apart from memo (whose keys are the
// other modules' own): the file's setup is used only once the check has not refused it. Nothing is worked out per record
// while opening but the file's columns and the stage clock.
// The car is prepared once per car data object (a WeakMap on carData[slug].game): the caller hands over the same objects
// on every call; car data built again is prepared again (right, only slower).

import { AnalysisError } from './errors.js';
import { RunFileError, decodeRun } from '../setups/runfile.js';
import { acceptedValues, paramsForSurface, runSetupOwn, runSetupSurface, saveSetupValues, setupCar, startCompound } from '../setups/runsetup.js';
import { prepareCar, replayGiven } from '../setups/given.js';
import { HELD_SHARE, buildReplay, checkSetup } from '../setups/replay.js';
import { RECORD_GAP_S, STAGE_DONE_S, STAGE_HOLD_S, runDistances } from '../setups/telemetry.js';
import { placeAt } from './place.js';
import { list, quoted } from './format.js';

export const NEEDS = Object.freeze(['tyres', 'model', 'car', 'stage']);

// the tyres' values the game sends that a run saved before the file kept them does not have
const TYRE_COLUMNS = { fx: 'force along the wheel', fy: 'force across it', slipRatio: 'slip ratio', slipAngle: 'slip angle' };
// how many of the player's own setups a sentence names
const OWN_NAMED_MAX = 20;
// how many settings a sentence on a file setup the car does not take names
const ODD_NAMED_MAX = 5;
// a setting's value and the value the car accepts for it, as one (the page's steps are 0.0001 and more)
const SAME = 1e-6;
// the stage clock: -1 standing this long or shorter between a time and one not smaller is no drop (s): the record gap
const CLOCK_BLANK_S = RECORD_GAP_S;
// a time that stands inside a run is a finish only when the car drives on through it: this far (m), from above this speed
// (km/h) at its first record
const FINISH_ROLL_M = 5, FINISH_KMH = 20;

// the car as the page prepares it, once per car data object: { game, axles }
const prepared = new WeakMap();
/** The car of carData's entry `entry` (one of carData's values) as the page prepares it: { slug, data, game,
 *  axles, stages, gearing }; prepared once per entry.game object, as openRun does (the setup tool of a car without a run). */
export function carOf(slug, entry) {
  if (!prepared.has(entry.game)) {
    // a copy of the car: the caller's data is not changed (prepareCar adds the floor, the lanes and ride height to it)
    const { car, axles } = prepareCar({ ...entry.game.car }, entry.data.body);
    prepared.set(entry.game, { game: car, axles });
  }
  return { slug, data: entry.data, ...prepared.get(entry.game), stages: entry.game.stages ?? [], gearing: entry.gearing ?? null };
}

/** Every value of the file's setup is one the car has and accepts as it is, on the setup's surface. */
function acceptsAll(data, setup) {
  const params = paramsForSurface(data.params, setup.surface || undefined);
  const ok = acceptedValues(params, setup.values);
  return Object.entries(setup.values).every(([id, v]) => Object.hasOwn(ok, id)
    && (typeof v === 'number' ? Math.abs(ok[id] - v) <= SAME : ok[id] === v));
}

/** The run's car: { car } | { problem: { code, text } }. */
function findCar({ carModel, fileSetup, carData, carSlug, named }) {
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
    // one car name, several cars: the setup saved with the run says it was the other one
    const fit = slugs.length > 1 && fileSetup ? slugs.filter(s => acceptsAll(carData[s].data, fileSetup)) : [];
    if (fit.length === 1 && fit[0] !== carSlug && !named) {
      throw new AnalysisError('bad-request', `The setup saved with this run ("${fileSetup.name}") is one of the ${fit[0]}, not of the ${carSlug}: `
        + `the game sends the car name "${carModel}" for both. Name the car ${fit[0]}, or name a setup of the ${carSlug} (the setup argument) `
        + 'to use that one.');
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
  if (fit.length === 1) {
    return { car: carOf(fit[0], carData[fit[0]]), decided: `The game sends the car name "${carModel}" for ${slugs.length} cars (${list(slugs)}); `
      + `the car is ${fit[0]}, as only its settings take every value of the setup saved with this run.` };
  }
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

/** A setup named by the caller: { name, surface, values, compound, from: 'default' | 'own', both } of the car (carOf's):
 *  one of its default setups, else the newest of the player's own (`own`: savefile.js carSetups' entries of the car) of
 *  that name; with preferOwn the player's own first. both: the car has a default setup and the player an
 *  own one of that name. Throws unknown-setup when the car has none of that name. The setup tool names setups
 *  the same way. */
export function namedSetup(car, own, name, preferOwn = false) {
  const d = car.data.setups.find(x => x.name === name);
  // the newest of the player's own setups of that name
  const mine = own.filter(s => s.name === name).sort((a, b) => b.time - a.time)[0];
  const both = !!(d && mine);
  if (d && !(preferOwn && mine)) return { name: d.name, surface: d.surface, values: { ...d.values }, compound: startCompound(car.data, d.surface), from: 'default', both };
  if (mine) {
    return { name: mine.name, surface: mine.surface, values: saveSetupValues(car.data, s => paramsForSurface(car.data.params, s), mine),
      compound: startCompound(car.data, mine.surface), from: 'own', both };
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
  const { odd, lacking } = notTaken(car.data, file, setup);
  if (odd.length || lacking.length) {
    const named = items => {
      const shown = items.slice(0, ODD_NAMED_MAX), more = items.length - shown.length;
      return more ? `${shown.join(', ')} and ${more} more` : list(shown);
    };
    const settings = `${lacking.length === 1 ? 'setting' : 'settings'} ${named(lacking)}, which the ${car.slug} has now`;
    const end = `the values from the physics model are not known. Name the setup that was driven (${hint}) to get them.`;
    if (!odd.length) {
      return { problem: `This run was saved without the ${settings}, so the setup saved with it ("${file.name}") is not used and ${end}` };
    }
    return { problem: `The setup saved with this run ("${file.name}") holds values the ${car.slug} does not take as they are: ${named(odd)}.`
      + `${lacking.length ? ` The run was also saved without the ${settings}.` : ''} So the setup is not used, and ${end}` };
  }
  return { setup: { name: setup.name, surface: setup.surface, values: setup.values, compound: setup.compound } };
}

/** What of the file's setup the page changed in making it a setup of the car (`made`: runSetupOwn's): { odd: the values
 *  the car does not take, one text each, "<setting id> <the file's value>", "<id> (not a setting of this car)", "tyres
 *  <id>"; lacking: the ids of the car's settings the file does not have (a file of an older page) }. */
function notTaken(data, file, made) {
  const ids = new Set(data.params.map(p => p.id));
  const shown = v => (v === '' ? '(empty)' : String(v));
  const odd = [];
  for (const [id, v] of Object.entries(file.values)) {
    if (!ids.has(id)) odd.push(`${id} (not a setting of this car)`);
    else if (!sameValue(made.values[id], v)) odd.push(`${id} ${shown(v)}`);
  }
  // a file saved before the page knew the surface holds the tyres the page picked without one: the surface's own are used
  if (file.surface !== '' && file.compound !== made.compound) odd.push(`tyres ${shown(file.compound)}`);
  return { odd, lacking: Object.keys(made.values).filter(id => !Object.hasOwn(file.values, id)) };
}
const sameValue = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= SAME : a === b);

/** The stage clock's attempts (see the top of this file): [{ from, to, end (its last record), startSeen, rose, ms, held
 *  (s its last time stands, to its last record), finished, paused (stood long enough, but the car did not drive on) }]. */
function attemptsOf(cols) {
  const S = cols.stageMs, T = cols.t, n = cols.n, out = [];
  let D = null; // runDistances, worked out only for a time that stands inside the run
  for (let a = 0; a < n;) {
    if (S[a] < 0) { a++; continue; }
    let b = a;
    for (;;) {
      if (b + 1 < n && S[b + 1] >= S[b]) { b++; continue; }
      // a short piece of -1 (the game showed no time for a moment) between a time and one not smaller: no drop
      let c = b + 1;
      while (c < n && S[c] < 0) c++;
      if (c > b + 1 && c < n && S[c] >= S[b] && T[c] - T[b + 1] <= CLOCK_BLANK_S + 1e-9) { b = c; continue; }
      break;
    }
    if (S[b] > S[a]) {
      // the first record of its last time (a short -1 inside that time does not end it)
      let to = b;
      for (let k = b - 1; k >= a && (S[k] === S[b] || S[k] < 0); k--) if (S[k] === S[b]) to = k;
      // its last record of 0 (a short -1 between two of them does not end them), else its first
      let from = a;
      for (let k = a; k <= b && S[k] <= 0; k++) if (S[k] === 0) from = k;
      const held = T[b] - T[to], long = held >= STAGE_DONE_S - 1e-9;
      // inside the run: the car drives on through the finish
      let rolled = true;
      if (long && b < n - 1) {
        if (!D) D = runDistances(cols);
        // where the car is, guarded against a contact point at 0, 0, 0 (place.js placeAt): the first and the last record
        // of that time with a place; none: not known to have moved
        const P = cols.tyreContactPoint;
        let p = null, q = null;
        for (let k = to; k <= b && !p; k++) p = placeAt(P, k);
        for (let k = b; k >= to && !q; k--) q = placeAt(P, k);
        rolled = cols.speedKmh[to] > FINISH_KMH && D[b] - D[to] >= FINISH_ROLL_M && !!p && !!q && Math.hypot(q.x - p.x, q.y - p.y) >= FINISH_ROLL_M;
      }
      out.push({ from, to, end: b, startSeen: S[a] === 0, rose: S[b] - S[a], ms: S[b], held, finished: long && rolled, paused: long && !rolled });
    }
    a = b + 1;
  }
  return out;
}

const ATTEMPT = k => (k === 1 ? 'attempt' : 'attempts');

/** The stage's records: { from, to, ms, problem, note }. */
function stageOf(cols) {
  const n = cols.n, S = cols.stageMs, whole = { from: 0, to: n - 1, ms: null, startSeen: null, note: null };
  if (!S || !S.length || !S.some(v => v >= 0)) {
    return { ...whole, problem: 'This run was saved without the game\'s stage clock, so its start and finish are not known: the whole run counts, '
      + 'with any time standing before the start and after the finish.' };
  }
  const tries = attemptsOf(cols);
  if (!tries.length) {
    return { ...whole, problem: 'The game\'s stage clock never runs in this run (it shows no time, or one time that stands still), so the '
      + 'stage\'s start and finish are not known: the whole run counts.' };
  }
  // the last finished attempt, else the one whose clock rose most (the later of two that rose as much)
  let k = -1;
  for (let i = 0; i < tries.length; i++) if (tries[i].finished) k = i;
  if (k < 0) for (let i = 0; i < tries.length; i++) if (k < 0 || tries[i].rose >= tries[k].rose) k = i;
  const st = tries[k];
  const sentences = [];
  if (!st.startSeen) {
    sentences.push('This run does not show the stage\'s start (the game\'s stage clock does not show 0 right before it runs: it is already '
      + 'running at the first record, or comes from no time or a higher one), so the stage counts from the first record on which the clock ran.');
  }
  if (st.paused) {
    sentences.push(`The game's stage clock stands ${st.held.toFixed(1)} s in this run while the car stands or barely moves (a pause, not `
      + 'the finish: a car goes on through a finish), and then starts again, so the stage\'s finish is not in this run and the stage time is not '
      + 'known: the stage counts up to the record where the clock stopped.');
  } else if (!st.finished) {
    sentences.push(st.end === n - 1 && st.held > STAGE_HOLD_S
      ? `This run ends ${st.held.toFixed(1)} s after the game's stage clock stopped, too soon to be sure that it stopped at the finish (the `
        + `finish stands at least ${STAGE_DONE_S} s), so the stage time is not known: the stage counts up to the record where the clock stopped.`
      : 'This run does not hold the stage\'s finish (the game\'s stage clock does not stand on a final time for at least '
        + `${STAGE_DONE_S} s), so the stage time is not known: the stage counts up to the clock's last time.`);
  }
  const m = tries.length;
  const which = st.finished
    ? (k === m - 1 ? 'the last one, which reaches the finish' : `the last one that reaches the finish (the ${m - 1 - k === 1 ? 'one' : `${m - 1 - k}`} `
      + `after it ${m - 1 - k === 1 ? 'does' : 'do'} not)`)
    : 'the one on which the clock got furthest, as none reaches the finish';
  const note = m > 1 ? `This run holds ${m} ${ATTEMPT(m)} at the stage (the game's stage clock started again ${m - 1} `
    + `${m - 1 === 1 ? 'time' : 'times'}); attempt ${k + 1} counts, ${which}.` : null;
  return { from: st.from, to: st.to, ms: st.finished ? st.ms : null, startSeen: st.startSeen, problem: sentences.length ? sentences.join(' ') : null, note };
}

/** The records from..to (both included) of a run's columns: every column with one or more values per record cut to them,
 *  the recorded time as it is. Views of the file's columns (subarray), not copies: the file's columns stay held for the
 *  setup check, and nothing writes into a run's columns (test/analysis-stage-only.test.js holds that). */
function stagePart(cols, from, to) {
  const n = Math.max(0, to - from + 1), out = { ...cols, n };
  if (!cols.n) return out;
  for (const [k, v] of Object.entries(cols)) {
    if (!ArrayBuffer.isView(v) || v.length % cols.n) continue;
    const w = v.length / cols.n;
    out[k] = v.subarray(from * w, (from + n) * w);
  }
  return out;
}

/** Open a saved run (see the top of this file). Throws AnalysisError. */
export function openRun({ name, bytes, carData = {}, setups = {}, setupName, carSlug, setupOwn = false } = {}) {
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
    // only the run file's own error means a damaged file; any other (out of memory) goes on, so the app gives the real reason
    if (!(e instanceof RunFileError)) throw e;
    if (e.code === 'newer') {
      throw new AnalysisError('not-a-run', `"${name}" was saved by a newer version of ACR Setup Studio than this one. `
        + 'A newer version of the companion app can open it.');
    }
    throw new AnalysisError('not-a-run', `"${name}" is not a saved run, or the file is damaged.`);
  }
  const { carModel, track, started } = decoded, all = decoded.cols;
  const found = findCar({ carModel, fileSetup: decoded.setup, carData, carSlug, named: setupName !== undefined && setupName !== null });
  const car = found.car ?? null, carProblem = found.problem ?? null;
  const own = car && Array.isArray(setups?.[car.slug]) ? setups[car.slug] : [];

  // the setup the model works with: the one named, else the file's (once the check has not refused it)
  if (setupName !== undefined && setupName !== null && carProblem) throw new AnalysisError(carProblem.code, carProblem.text);
  const named = car && setupName ? namedSetup(car, own, setupName, setupOwn) : null;
  const file = car && !named ? fileSetupOf(car, own, decoded.setup, track) : null;
  const tried = named ?? file?.setup ?? null;
  const givenOf = s => replayGiven({ car: car.game, axles: car.axles, values: s.values, compound: s.compound });
  const triedGiven = tried ? givenOf(tried) : null;
  const stage = stageOf(all);
  // only the stage counts: everything after this reads the stage's records alone (the check reads the whole run, above)
  const cols = stagePart(all, stage.from, stage.to);
  const cache = new Map();
  // the check and the replay, worked out on first use (apart from memo)
  let check, checked = false, replay, built = false;

  const run = {
    name, cols, carModel, track, started,
    slug: car?.slug ?? null,
    carDecided: found.decided ?? null,
    car: car ? { data: car.data, game: car.game, axles: car.axles, stages: car.stages, gearing: car.gearing } : null,
    stageMs: stage.ms, from: 0, to: cols.n - 1, fileFrom: stage.from, fileTo: stage.to, startSeen: stage.startSeen, stageNote: stage.note,
    // Where a named setup came from ('default' or 'own', null when none was named), whether the car has a
    // default setup and the player an own one of its name, and whether the player's own setups (the save file) count for
    // this run: a named setup of theirs or of that name, or a file saved before the page knew the setup's surface
    namedFrom: named?.from ?? null, namedBoth: !!named?.both,
    usesOwn: !!named && (named.from === 'own' || named.both) || (!named && decoded.setup?.surface === '' && own.length > 0),
    memo(key, fn) {
      if (cache.has(key)) return cache.get(key);
      const value = fn(run);
      cache.set(key, value);
      return value;
    },
    get check() {
      if (!checked) { check = triedGiven ? checkSetup(all, triedGiven, { from: stage.from, to: stage.to }) : null; checked = true; }
      return check;
    },
    get setupSource() { return named ? 'named' : tried && run.check?.state !== 'off' ? 'file' : null; },
    get setup() { return run.setupSource ? tried : null; },
    get given() { return run.setupSource ? triedGiven : null; },
    get replay() {
      if (!built) { replay = run.given ? buildReplay(cols, run.given) : null; built = true; }
      return replay;
    },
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
