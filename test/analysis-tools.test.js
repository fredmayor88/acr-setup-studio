// The tools an AI program uses through the companion app (js/analysis/tools.js: TOOLS and answer), with the
// setup tool (js/analysis/setupInfo.js) and the comparison of two runs (js/analysis/compare.js). Every question goes
// through answer, with a host made here the way the app makes its own (the app's internal/analysis/host.go): the runs
// and the car data in memory, nothing read from the player's files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, answer, MOST_RUNS } from '../js/analysis/tools.js';
import { MOST_CHARACTERS } from '../js/analysis/query.js';
import { GROUPS, listMeasurements } from '../js/analysis/measurements.js';
import { ROADS } from '../js/analysis/grip.js';
import { OFF_LINE_M } from '../js/analysis/compare.js';
import { allCarData, cutCols, madeRun } from '../testlib/analysisRun.js';
import { decodeRun, encodeRun, runFileName } from '../js/setups/runfile.js';
import { addSetup, parseSave, serializeSave } from '../js/setups/savefile.js';
import { measuresOf, rakeOf } from '../js/setups/given.js';
import { carOf } from '../js/analysis/run.js';
import { rideFrequency } from '../js/setups/derived.js';

const cars = allCarData();
const STRATOS = 'lancia-stratos';

/** A host as the app gives it: runs (newest first), their bytes, the cars' data, no save file unless given, a log. */
function hostOf(runs = [madeRun()], { save = null, ...over } = {}) {
  const files = new Map(runs.map((r, k) => [r.name, { bytes: r.bytes, modified: Date.UTC(2026, 11, 16, 10, k) }]));
  const host = {
    reads: 0,
    logs: [],
    runs: () => [...files].map(([name, f]) => ({ name, size: f.bytes.length, modified: f.modified })).sort((a, b) => b.modified - a.modified),
    runBytes: name => { host.reads++; return files.get(name)?.bytes ?? null; },
    cars: () => Object.keys(cars),
    carData: slug => cars[slug] ?? null,
    setups: slug => cars[slug]?.data.setups ?? null,
    saveBytes: () => save,
    log: text => host.logs.push(text),
    ...over,
  };
  return host;
}
/** The answer as text and as an object; it is always JSON text, never longer than the limit, and holds no path. */
function ask(host, tool, args = {}) {
  const text = answer(tool, typeof args === 'string' ? args : JSON.stringify(args), host);
  assert.equal(typeof text, 'string', `${tool}: text`);
  assert.ok(text.length <= MOST_CHARACTERS, `${tool}: ${text.length} characters`);
  assert.doesNotMatch(text, /[A-Za-z]:\\\\|[A-Za-z]:\/|\/(Users|home)\/|\baverage\b|NaN|Infinity|undefined|\[object/i, `${tool}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}
const refused = (a, code, what, says = []) => {
  assert.equal(a.error, code, `${what}: ${JSON.stringify(a)}`);
  assert.match(a.message, /^[A-Z"].*\.$/s, `${what}: a sentence: ${a.message}`);
  for (const s of [says].flat()) assert.ok(a.message.includes(s), `${what}: "${a.message}" names ${s}`);
};
/** A save file of the game holding these own setups: [{ slug, name, from (a default setup's name), values, surface, track }]. */
function saveOf(entries) {
  const MARK = 'CarSetupsSaveGameData';
  const enc = new TextEncoder().encode(`${MARK}\0`);
  const head = new Uint8Array(4 + enc.length);
  new DataView(head.buffer).setInt32(0, enc.length, true);
  head.set(enc, 4);
  let save = parseSave(serializeSave({ head, version: 1, cars: [] }));
  let t = Date.UTC(2026, 11, 1);
  for (const e of entries) {
    const d = cars[e.slug].data, base = d.setups.find(x => x.name === e.from);
    save = addSetup(save, d.params, { ...base.values, ...e.values }, { name: e.name, track: e.track ?? '', surface: e.surface ?? base.surface, carId: d.saveId, version: '0.7' },
      new Date(t += 60000));
  }
  return serializeSave(save);
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
/** A copy of a made-up run with other columns, another name and track. */
function remade(made, cols, { track = made.track, setup = made.setup, minutes = 1, stageMs = null } = {}) {
  const started = new Date(made.started.getTime() + minutes * 60000);
  const bytes = encodeRun({ cols, carModel: made.carModel, track, started, setup });
  return { name: runFileName({ carModel: made.carModel, track, started, setupName: setup?.name, stageMs }), bytes, track, started };
}

test('the tools, their descriptions and inputs', () => {
  assert.deepEqual(TOOLS.map(t => t.name), ['list_runs', 'run_overview', 'list_measurements', 'measure', 'series', 'corners', 'events',
    'shifts', 'unused_grip', 'compare_runs', 'setup', 'save_setup']);
  const shared = {};
  for (const t of TOOLS) {
    // only the tool that writes says so (writes: true; test/analysis-save-setup.test.js)
    assert.deepEqual(Object.keys(t), t.name === 'save_setup' ? ['name', 'description', 'writes', 'input'] : ['name', 'description', 'input'], t.name);
    assert.match(t.description, /^[A-Z].*\.$/s, t.name);
    assert.doesNotMatch(t.description, /\baverage\b|\bdrive\b|\bshould\b|\btry\b|\bbetter\b|\bimprove/i, t.name);
    assert.equal(t.input.type, 'object', t.name);
    assert.equal(t.input.additionalProperties, false, t.name);
    for (const [k, p] of Object.entries(t.input.properties)) {
      assert.ok(typeof p.description === 'string' && p.description.length > 20, `${t.name}.${k}`);
      assert.doesNotMatch(p.description, /\baverage\b|\bshould\b|\btry\b/i, `${t.name}.${k}`);
      // one description per argument, the same in every tool that takes it
      // the setup tool's run, car and setup say what they mean there, as save_setup's car does
      if (['run', 'car', 'setup', 'road', 'tyre'].includes(k) && t.name !== 'setup' && t.name !== 'save_setup') {
        if (shared[k]) assert.deepEqual(p, shared[k], `${t.name}.${k} is the same as elsewhere`);
        else shared[k] = p;
      }
    }
    for (const r of t.input.required ?? []) assert.ok(r in t.input.properties, `${t.name} requires ${r}`);
  }
  assert.deepEqual(shared.road.enum, [...ROADS]);
  for (const k of ['road', 'tyre']) assert.match(shared[k].description, /ask the player/i, k);
  // the tyres by their names in the game: two tyres are snow tyres
  assert.match(shared.tyre.description, /FullSnow is "Snow" in the game \("Snow \(Studs\)" on this site\) and TarmacSnow is "Tarmac Snow"; both have studs by the game's descriptions, so when the player says snow tyres or studs, ask which of the two\.$/);
  assert.match(TOOLS.find(t => t.name === 'unused_grip').description, /on a wet road \(TarmacWet tyres only\) and on snow \(FullSnow only\)/);
  assert.match(TOOLS.find(t => t.name === 'unused_grip').description, /furthest under their limit \(on a wet road or snow: under the run's highest force\) for longest first/);
  assert.ok(TOOLS.find(t => t.name === 'compare_runs').description.endsWith('road and tyre count for both runs: ask the player whether both had the '
    + 'same road and tyres; if not, leave the grip values out here and ask measure or series of each run. The tool setup with againstRun gives the '
    + 'differences of the two runs\' setups.'));
  assert.deepEqual(TOOLS.find(t => t.name === 'unused_grip').input.required, ['run', 'road', 'tyre']);
  assert.ok(TOOLS.find(t => t.name === 'measure').description.includes('a while'), 'a first question can take a while');
  // said once, in the tool to start with: only the stage counts, and every time is stage time
  const once = 'only the driving between the start line and the finish counts, and every time is the stage time the player sees';
  assert.deepEqual(TOOLS.filter(t => t.description.includes(once)).map(t => t.name), ['run_overview']);
  // every value id a description quotes is one the tools know
  const ids = new Set(listMeasurements().map(x => x.id));
  const texts = TOOLS.flatMap(t => [t.description, ...Object.values(t.input.properties).map(p => JSON.stringify(p))]).join(' ');
  const quoted = [...texts.matchAll(/\\?"([a-z]+\.[A-Za-z]+)\\?"/g)].map(m => m[1]);
  assert.ok(quoted.length > 0);
  for (const id of quoted) assert.ok(ids.has(id), `${id} is a value id`);
});

test('answer never throws: a wrong call is a bad-request that says what to do', () => {
  const host = hostOf();
  refused(ask(host, 'nope'), 'bad-request', 'an unknown tool', ['list_runs']);
  refused(ask(host, 'list_runs', '{not json'), 'bad-request', 'not JSON');
  refused(ask(host, 'list_runs', '[1]'), 'bad-request', 'not an object');
  refused(ask(host, 'list_runs', { mostt: 3 }), 'bad-request', 'an unknown key', ['"mostt"', '"most"']);
  refused(ask(host, 'list_runs', { most: 'x' }), 'bad-request', 'a wrong type', ['"most"']);
  refused(ask(host, 'run_overview'), 'bad-request', 'a missing argument', ['"run"']);
  refused(ask(host, 'run_overview', { run: 'C:\\runs\\x.acrdrive' }), 'bad-request', 'a path', ['file name']);
  refused(ask(host, 'run_overview', { run: 'nothing.acrdrive' }), 'unknown-run', 'no such run', ['list_runs']);
  refused(ask(host, 'corners', { run: madeRun().name, corner: 0 }), 'bad-request', 'corner 0');
  refused(ask(host, 'unused_grip', { run: madeRun().name, road: 'damp', tyre: 'TarmacSoft' }), 'bad-request', 'a road', ['"dry"']);
  // the empty arguments text is no arguments
  assert.ok(Array.isArray(JSON.parse(answer('list_runs', '', host)).runs));
});

test('an unexpected error is internal, with a fixed sentence; its details go to the log only', () => {
  const host = hostOf([madeRun()], { carData: () => { throw new Error('broken at C:\\Users\\Somebody\\site\\x.json'); } });
  const a = ask(host, 'run_overview', { run: madeRun().name });
  refused(a, 'internal', 'internal');
  assert.doesNotMatch(a.message, /Somebody|broken/);
  assert.ok(host.logs.some(l => l.includes('run_overview') && l.includes('broken')), host.logs.join('\n'));
  // no log function: still an answer
  const quiet = hostOf([madeRun()], { carData: () => { throw new TypeError('x'); }, log: undefined });
  refused(ask(quiet, 'run_overview', { run: madeRun().name }), 'internal', 'without a log');
});

test('the host\'s own errors, each with its sentence; never the host\'s message', () => {
  const fail = code => () => { const e = new Error(`secret ${code} C:\\Users\\Somebody`); e.name = 'HostError'; e.code = code; throw e; };
  const name = madeRun().name;
  for (const code of ['unreadable', 'too-large']) {
    const a = ask(hostOf([madeRun()], { runBytes: fail(code) }), 'run_overview', { run: name });
    refused(a, code, code);
    assert.doesNotMatch(a.message, /secret|Somebody/);
  }
  const folder = ask(hostOf([madeRun()], { runs: fail('runs-folder') }), 'list_runs');
  refused(folder, 'runs-folder', 'runs folder');
  refused(ask(hostOf([madeRun()], { carData: fail('car-data') }), 'run_overview', { run: name }), 'car-data', 'car data');
});

test('list_runs: newest first, with a limit and how many were left out, the car and stage time from each name', () => {
  const made = madeRun();
  const runs = [made, ...[1, 2, 3, 4].map(k => remade(made, made.cols, { minutes: k, stageMs: made.known.stage.ms }))];
  const host = hostOf(runs);
  const all = ask(host, 'list_runs');
  assert.equal(all.count, 5);
  assert.equal(all.runs.length, 5);
  assert.deepEqual(all.runs.map(r => r.name), host.runs().map(r => r.name), 'newest first');
  const r = all.runs.find(x => x.name === made.name);
  assert.equal(r.carModel, made.carModel);
  assert.deepEqual(r.cars, [STRATOS]);
  assert.equal(r.track, made.track);
  assert.equal(r.setup, made.setup.name);
  assert.equal(r.started, '2026-12-16 09:30'.replace('09', String(made.started.getHours()).padStart(2, '0')));
  assert.equal(r.stageTime_s, made.known.stage.ms / 1000);
  assert.ok(r.size_MB > 0);
  const page = ask(host, 'list_runs', { most: 2, skip: 1 });
  assert.deepEqual(page.runs.map(x => x.name), all.runs.slice(1, 3).map(x => x.name));
  assert.equal(page.leftOut, 3);
  // one note, counted against every run: one skipped, two past "most"
  assert.match(page.note, /^3 of the 5 runs are not listed \(1 newer skipped \("skip"\) and 2 older past "most" \(2\)\)/);
  const none = ask(host, 'list_runs', { search: 'nothing like it' });
  assert.equal(none.runs.length, 0);
  assert.match(none.note, /No saved run's name holds every search word/);
  // an underscore as a space, accents and case ignored
  const foret = remade(made, made.cols, { track: 'Alsace Forêt', minutes: 9 });
  const h2 = hostOf([made, foret]);
  assert.deepEqual(ask(h2, 'list_runs', { search: 'FORET' }).runs.map(x => x.name), [foret.name]);
  assert.equal(ask(h2, 'list_runs', { search: 'stratos_hf' }).count, 2);
  assert.equal(ask(host, 'list_runs', { search: 'stratos MADE-UP' }).count, 5, 'every word, any case');
  refused(ask(host, 'list_runs', { most: MOST_RUNS + 1 }), 'bad-request', 'too many');
});

test('every tool once on the made-up run', () => {
  const made = madeRun();
  const host = hostOf();
  const run = made.name;
  const calls = {
    run_overview: { run },
    list_measurements: {},
    measure: { run, values: ['motion.speed'] },
    series: { run, values: ['motion.speed'], points: 20 },
    corners: { run },
    events: { run },
    unused_grip: { run, road: 'dry', tyre: 'TarmacSoft' },
    compare_runs: { run, other: run },
    setup: { run },
  };
  for (const [tool, args] of Object.entries(calls)) {
    const a = ask(host, tool, args);
    assert.equal(a.error, undefined, `${tool}: ${JSON.stringify(a).slice(0, 400)}`);
    if (tool !== 'list_measurements') assert.equal(a.run, run, `${tool} names the run`);
  }
  // one read of the run's file for all of them: the run is kept
  assert.equal(host.reads, 1);
});

test('the last two runs are kept, and a changed file is read again', () => {
  const made = madeRun();
  const b = remade(made, made.cols, { minutes: 1 }), c = remade(made, made.cols, { minutes: 2 });
  const host = hostOf([made, b, c]);
  for (const r of [made, b, made, b]) ask(host, 'corners', { run: r.name });
  assert.equal(host.reads, 2);
  ask(host, 'corners', { run: c.name });
  ask(host, 'corners', { run: made.name });
  assert.equal(host.reads, 4, 'the third pushed the first out');
  // another setup named: another run
  ask(host, 'corners', { run: made.name, setup: 'Gravel · Balanced' });
  assert.equal(host.reads, 5);
});

test('run_overview: the setup and how it was found, the check, the tyres, and what the run cannot tell in groups', () => {
  const made = madeRun();
  const host = hostOf();
  const a = ask(host, 'run_overview', { run: made.name });
  assert.equal(a.car, STRATOS);
  assert.equal(a.track, made.track);
  near(a.stage.time_s, made.known.stage.ms / 1000, 0.001, 'stage time');
  assert.equal(a.stage.seconds, a.stage.time_s, 'one number for the stage\'s time: the seconds on the stage clock are the stage time');
  assert.equal(a.stage.records, made.known.stage.to - made.known.stage.from + 1);
  near(a.stage.length_m, made.known.stage.distance, 1, 'length');
  assert.equal(a.setup.name, made.setup.name);
  assert.equal(a.setup.source, 'file');
  assert.match(a.setup.foundBy, /saved with the run/);
  assert.equal(a.check.state, 'fits');
  assert.equal(a.check.brakeBias, 'fits');
  assert.ok(a.tyres.ofCar.includes('TarmacSoft'));
  assert.equal(a.tyres.forcesRecorded, true);
  assert.equal('recorded' in a.tyres, false);
  // the tyres' names in the game: FullSnow is "Snow" there, "(Studs)" is this site's
  assert.equal(a.tyres.namesInGame.TarmacSoft, 'Tarmac Soft');
  if (a.tyres.ofCar.includes('FullSnow')) assert.equal(a.tyres.namesInGame.FullSnow, 'Snow');
  assert.match(a.tyres.text, /forcesRecorded says only whether the run's file holds the tyres' forces and slip\..*both have studs by the game's descriptions, so when the player says snow tyres or studs, ask which of the two\.$/s);
  assert.equal(a.corners, 1);
  assert.equal(typeof a.events.jump, 'number');
  // what it cannot tell: groups, each with one reason and its values
  assert.ok(Array.isArray(a.notKnown) && a.notKnown.length >= 2);
  for (const g of a.notKnown) {
    assert.match(g.reason, /^[A-Z].*\.$/s);
    assert.ok(g.values.length >= 1 && g.values.every(v => typeof v === 'string'));
  }
  const all = a.notKnown.flatMap(g => g.values);
  assert.equal(new Set(all).size, all.length, 'each value in one group');
  assert.ok(all.includes('driver.handbrake') && all.includes('suspension.damperForce'));
  assert.ok(a.notKnown.some(g => g.values.includes('axle.gripUsed') && /road/.test(g.reason)), 'the grip values need the road and tyres');

  // an older file: no tyre forces; a group says so
  const old = madeRun({ tyres: false });
  const o = ask(hostOf([old]), 'run_overview', { run: old.name });
  assert.equal(o.tyres.forcesRecorded, false);
  assert.ok(o.notKnown.some(g => g.values.includes('tyre.forceAlong') && g.values.includes('brakes.bias') && /saved before/.test(g.reason)),
    JSON.stringify(o.notKnown));
  // a named setup the check refuses is used, and the overview says so
  const n = ask(host, 'run_overview', { run: made.name, setup: 'Gravel · Balanced' });
  assert.equal(n.setup.source, 'named');
  assert.equal(n.check.state, 'off');
  assert.match(n.check.text, /not the setup/);
  refused(ask(host, 'run_overview', { run: made.name, setup: 'No such setup' }), 'unknown-setup', 'an unknown setup', ['Tarmac · Balanced']);
});

test('run_overview: the brake bias moved before the start and during the stage: checked at the start, each value with its stage time', () => {
  const made = madeRun();
  const cols = decodeRun(made.bytes).cols, start = cols.brakeBias[0];
  // before the start (stage clock at 0): another value; from 12 s (10 s of stage time): 0.02 less
  for (let i = 0; i < cols.n; i++) {
    if (cols.t[i] < 1) cols.brakeBias[i] = start + 0.05;
    else if (cols.t[i] >= 12) cols.brakeBias[i] = start - 0.02;
  }
  const moved = remade(made, cols);
  const a = ask(hostOf([moved]), 'run_overview', { run: moved.name });
  assert.equal(a.check.state, 'fits');
  assert.equal(a.check.brakeBias, 'fits', 'the value at the start is the setup\'s');
  assert.equal(a.check.brakeBiasInStage.length, 2, 'the value before the start is not in the stage');
  assert.equal(a.check.brakeBiasInStage[0].bias, Number((100 * start).toFixed(2)), 'in percent, as brakes.bias');
  assert.ok(Math.abs(a.check.brakeBiasInStage[0].time) < 0.02, 'the first at the stage\'s start');
  assert.deepEqual(a.check.brakeBiasInStage[1], { time: 10, bias: Number((100 * Math.fround(start - 0.02)).toFixed(2)) });
  assert.match(a.check.text, /moved during the stage/);
  assert.match(a.units['check.brakeBiasInStage'], /^time: s from the stage's start; bias: the front brake bias in percent, as brakes\.bias$/);
  // not moved: one value, no sentence about it
  const still = ask(hostOf([made]), 'run_overview', { run: made.name });
  assert.equal(still.check.brakeBiasInStage.length, 1);
  assert.doesNotMatch(still.check.text, /moved during the stage/);
});

test('run_overview: the brake bias alone off; a setup the check could not judge is used', () => {
  const made = madeRun();
  const tarmac = cars[STRATOS].data.setups.find(s => s.name === 'Tarmac · Balanced');
  // the same springs, another brake bias: the springs fit, the bias does not
  const values = { ...tarmac.values, 'Brakes.BrakesMain.FrontBias': Number((tarmac.values['Brakes.BrakesMain.FrontBias'] + 0.05).toFixed(3)) };
  const biased = madeRun({ setup: { name: 'Biased', surface: 'Tarmac', values }, driven: 'Tarmac · Balanced' });
  const a = ask(hostOf([biased]), 'run_overview', { run: biased.name });
  assert.equal(a.check.state, 'fits');
  assert.equal(a.check.brakeBias, 'off');
  assert.equal(a.setup.source, 'file');
  assert.match(a.check.text, /brake bias/);
  // a run without a standstill long enough to settle (0.3 s before the start, none after it): the check cannot judge it
  const cols = decodeRun(made.bytes).cols;
  const s = remade(made, cutCols(cutCols(cols, 17, 100, false), 0, 1.7, false));
  const u = ask(hostOf([s]), 'run_overview', { run: s.name });
  assert.equal(u.check.state, 'unchecked');
  assert.equal(u.setup.source, 'file');
  assert.match(u.check.text, /could not be checked.*used all the same/);
});

test('list_measurements: short without a group or a word, whole with one', () => {
  const host = hostOf();
  const all = ask(host, 'list_measurements');
  assert.deepEqual(all.groups.map(g => g.group), [...GROUPS]);
  assert.ok(all.groups.every(g => g.ids.length > 0));
  assert.match(all.note, /group/);
  const one = ask(host, 'list_measurements', { group: 'motion' });
  assert.ok(one.measurements.some(m => m.id === 'motion.speed' && m.unit && m.text));
  const word = ask(host, 'list_measurements', { search: 'camber' });
  assert.ok(word.measurements.length >= 1);
  refused(ask(host, 'list_measurements', { group: 'nope' }), 'bad-request', 'a group', ['"motion"']);
});

test('a cut list says how many were left out', () => {
  // a stage of many bends: more corners than one answer holds
  const bends = Array.from({ length: 120 }, (_, k) => ({ radius: 30, degrees: 60, side: k % 2 ? 'left' : 'right', then: 25 }));
  const made = madeRun({ bends });
  const a = ask(hostOf([made]), 'corners', { run: made.name });
  assert.equal(a.count, 120);
  assert.ok(a.corners.length < 120, `${a.corners.length} corners`);
  assert.equal(a.leftOut, 120 - a.corners.length);
  assert.match(a.note, new RegExp(`${a.leftOut} of the ${a.count} corners are left out`));
  const one = ask(hostOf([made]), 'corners', { run: made.name, corner: 119 });
  assert.equal(one.corners[0].n, 119);
});

test('slide points: events at the top with the slides, run_overview the total, compare_runs both runs\' totals', () => {
  const made = madeRun(), cols = decodeRun(made.bytes).cols;
  // the nose turned 25 degrees off the path for 1 s after the corner: a slide
  const from = made.known.corner.to + 0.3;
  for (let i = 0; i < cols.n; i++) if (cols.t[i] >= from && cols.t[i] < from + 1) cols.heading[i] -= 25 * Math.PI / 180;
  const slid = remade(made, cols, { minutes: 2 }), host = hostOf([made, slid]);
  const ev = ask(host, 'events', { run: slid.name, kinds: ['slide'] });
  assert.ok(ev.slidePoints.total > 1);
  assert.equal(ev.slidePoints.total, Number(ev.events.reduce((a, e) => a + e.points, 0).toFixed(1)), 'one slide: its points');
  assert.equal(typeof ev.events[0].corner === 'number' || ev.events[0].corner === null, true, 'a corner number or null');
  const o = ask(host, 'run_overview', { run: slid.name });
  assert.equal(o.slidePoints, ev.slidePoints.total);
  assert.match(o.units.slidePoints, /only the stage counts\.$/);
  assert.equal(ask(host, 'run_overview', { run: made.name }).slidePoints, 0);
  const c = ask(host, 'compare_runs', { run: made.name, other: slid.name, points: 10 });
  assert.deepEqual(c.slidePoints, { run: 0, other: ev.slidePoints.total });
  assert.match(c.units.slidePoints, /sideways score of its stage/);
  assert.equal(ev.slidePoints.notListed, 0);
  assert.match(ev.units.slidePoints, /Slides under 1 point are not listed \(the page's list leaves them out\) but count in the total\./);
  assert.match(o.units.slidePoints, /Slides under 1 point are not listed/);
  assert.match(o.units['events.slide'], /stopped, 0 points\) included/);
  // and a small slide as well, under 1 point: counted in the total, not listed
  const cols2 = decodeRun(made.bytes).cols;
  for (let i = 0; i < cols2.n; i++) {
    if (cols2.t[i] >= from && cols2.t[i] < from + 1) cols2.heading[i] -= 25 * Math.PI / 180;
    if (cols2.t[i] >= from + 3 && cols2.t[i] < from + 3.4) cols2.heading[i] -= 7 * Math.PI / 180;
  }
  const small = remade(made, cols2, { minutes: 3 });
  const ev2 = ask(hostOf([made, small]), 'events', { run: small.name, kinds: ['slide'] });
  const listed = Number(ev2.events.reduce((a, e) => a + e.points, 0).toFixed(1));
  assert.equal(ev2.slidePoints.notListed, 1);
  assert.equal(ev2.events.length, 1);
  assert.ok(ev2.slidePoints.total > listed, `${ev2.slidePoints.total} against ${listed}`);
});

test('compare_runs: the run against itself, a piece cut out, a gap in the recording', () => {
  const made = madeRun();
  const cols = decodeRun(made.bytes).cols;
  const host0 = hostOf();
  const self = ask(host0, 'compare_runs', { run: made.name, other: made.name, points: 20 });
  assert.equal(self.other, made.name);
  for (const r of self.rows) near(r[3], 0, 0.005, `itself at ${r[0]} m`);
  near(self.atEnd.otherBehind_s, 0, 0.005, 'itself at the end');

  // 1 s cut out at 10 s (in the corner): the second run is 1 s faster from there on, and at the finish
  const cut = remade(made, cutCols(cols, 10, 1, true), { stageMs: made.known.stage.ms - 1000 });
  const host = hostOf([made, cut]);
  const c = ask(host, 'compare_runs', { run: made.name, other: cut.name, points: 50 });
  assert.equal(c.stageTime_s, made.known.stage.ms / 1000);
  assert.equal(c.otherStageTime_s, made.known.stage.ms / 1000 - 1);
  near(c.atEnd.otherBehind_s, c.otherStageTime_s - c.stageTime_s, 0.05, 'at the finish: the stage times\' difference');
  const at = m => c.rows.find(r => r[0] >= m);
  near(at(20)[3], 0, 0.01, 'before the cut');
  near(at(c.compared.toM - 5)[3], -1, 0.05, 'after the cut');
  // the corner holds the cut: the second run lost -1 s in it
  assert.deepEqual(c.corners.columns, ['n', 'side', 'fromM', 'toM', 'otherLost_s']);
  near(c.corners.rows[0][4], -1, 0.05, 'gained in the corner');

  // a gap in the recording: no time lost, and the records in the first run's gap are not compared
  const gap = remade(made, cutCols(cols, 10, 1, false));
  const g = ask(hostOf([made, gap]), 'compare_runs', { run: made.name, other: gap.name, points: 50 });
  for (const r of g.rows) near(r[3], 0, 0.01, `a gap, at ${r[0]} m`);
  const back = ask(hostOf([made, gap]), 'compare_runs', { run: gap.name, other: made.name, points: 50 });
  assert.match(back.note, /gap/);
  near(back.atEnd.otherBehind_s, 0, 0.01, 'the gap in the first run');
});

test('compare_runs: values side by side, the same stage only, another car said, a run off the line', () => {
  const made = madeRun();
  const host = hostOf();
  const v = ask(host, 'compare_runs', { run: made.name, other: made.name, values: ['motion.speed', 'tyre.load'], points: 10 });
  assert.deepEqual(v.columns.slice(0, 6), ['m', 's', 'other_s', 'otherBehind_s', 'motion.speed_kmh', 'motion.speed_kmh other']);
  assert.ok(v.columns.includes('tyre.load_N fl other'));
  for (const r of v.rows) near(r[4], r[5], 0.2, 'the same speed');
  const cols = decodeRun(made.bytes).cols;
  const elsewhere = remade(made, cols, { track: 'Another stage' });
  refused(ask(hostOf([made, elsewhere]), 'compare_runs', { run: made.name, other: elsewhere.name }), 'bad-request', 'another stage', ['same stage']);
  // another car on the same stage: compared, and said
  const mini = madeRun({ slug: 'mini-cooper-s-1964', setup: cars['mini-cooper-s-1964'].data.setups[0].name });
  const m = ask(hostOf([made, mini]), 'compare_runs', { run: made.name, other: mini.name, points: 10 });
  assert.equal(m.car, STRATOS);
  assert.equal(m.otherCar, 'mini-cooper-s-1964');
  assert.match(m.note, /different cars/);
  // far to the side of the first run's line: nothing matches
  const side = cutCols(cols, 0, 0, false);
  for (let i = 0; i < side.n * 4; i++) side.tyreContactPoint[i * 3] += 1000;
  const off = remade(made, side, { minutes: 3 });
  refused(ask(hostOf([made, off]), 'compare_runs', { run: made.name, other: off.name }), 'not-known', 'off the line', [`${OFF_LINE_M} m`]);
  // no stage clock: not known
  const clockless = madeRun({ stage: false });
  refused(ask(hostOf([made, clockless]), 'compare_runs', { run: made.name, other: clockless.name }), 'not-known', 'no clock', ['stage clock']);
});

test('compare_runs: the rows\' times are each run\'s own, the difference is the clock\'s; past the line\'s end is beyond; one car name', () => {
  const made = madeRun();
  const cols = decodeRun(made.bytes).cols;
  // the second run without its first 2.5 s: its stage clock already shows 0.5 s at its first record
  const late = remade(made, cutCols(cols, 0, 2.5, false), { minutes: 1 });
  const c = ask(hostOf([made, late]), 'compare_runs', { run: made.name, other: late.name, points: 20 });
  for (const r of c.rows) {
    near(r[3], 0, 0.01, `the same clock at ${r[0]} m`);
    near(r[2], r[1] - 0.5, 0.01, `the second run's own time counts from its first record, at ${r[0]} m`);
  }
  // values: 1 or more, or left out for none
  assert.equal(TOOLS.find(t => t.name === 'compare_runs').input.properties.values.minItems, 1);
  assert.match(TOOLS.find(t => t.name === 'compare_runs').input.properties.values.description, /Left out: no values/);
  refused(ask(hostOf([made, late]), 'compare_runs', { run: made.name, other: late.name, values: [] }), 'bad-request', 'no values', ['1 to 10']);
  assert.match(c.units.s, /corners, events and series/);
  assert.match(c.units.otherBehind_s, /stage clock/);
  assert.match(c.units.otherBehind_s, /does not hold the stage's start/);
  // the first run cut short at 15 s: the second run goes on past the end of its line, which is beyond it, not off it
  const short = remade(made, cutCols(cols, 15, 100, false), { minutes: 2 });
  const s = ask(hostOf([short, made]), 'compare_runs', { run: short.name, other: made.name, points: 20 });
  assert.doesNotMatch(s.note, /further than/);
  assert.match(s.note, /past the end of that line/);
  // one car name: different cars only when both are known and differ; a car not known is said
  const s4 = madeRun({ slug: 'lancia-delta-s4-1986', setup: null });
  const s4b = remade(s4, decodeRun(s4.bytes).cols, { setup: null, minutes: 1 });
  const host = hostOf([s4, s4b]);
  const one = ask(host, 'compare_runs', { run: s4.name, car: 'lancia-delta-s4-1986', other: s4b.name, points: 5 });
  assert.equal(one.car, 'lancia-delta-s4-1986');
  assert.equal(one.otherCar, undefined);
  assert.doesNotMatch(one.note, /different cars/);
  assert.match(one.note, /Both runs were recorded with the car name "Lancia Delta S4"\. The second run's car is not known: /);
  const both = ask(host, 'compare_runs', { run: s4.name, car: 'lancia-delta-s4-1986', other: s4b.name, otherCar: 'lancia-delta-s4-1986', points: 5 });
  assert.doesNotMatch(both.note, /not known|different cars/);
  const two = ask(host, 'compare_runs', { run: s4.name, car: 'lancia-delta-s4-1986', other: s4b.name, otherCar: 'lancia-delta-s4-evo2-italtecnica-2021', points: 5 });
  assert.equal(two.otherCar, 'lancia-delta-s4-evo2-italtecnica-2021');
  assert.match(two.note, /different cars/);
  const none = ask(host, 'compare_runs', { run: s4.name, other: s4b.name, points: 5 });
  assert.match(none.note, /The car of neither run is known/);
});

test('compare_runs: a run without the stage\'s start is said with how far other_s less s is off; before the line\'s start is beyond; the first run\'s car', () => {
  const made = madeRun();
  const cols = decodeRun(made.bytes).cols;
  const OFF = /does not hold the stage's start, so in the rows other_s less s is not the time difference at a place \(it is about ([\d.]+) s off\); otherBehind_s is\./;
  const AT_START = /atStart is otherBehind_s at the first place compared/;
  // both hold the start: the atStart note, and no sentence on the offset
  const self = ask(hostOf(), 'compare_runs', { run: made.name, other: made.name, points: 5 });
  assert.match(self.note, AT_START);
  assert.doesNotMatch(self.note, OFF);
  // a range that does not begin at the start: atStart is not at the start, its note is left out
  const part = ask(hostOf(), 'compare_runs', { run: made.name, other: made.name, points: 5, range: { distance: [50, 150] } });
  assert.doesNotMatch(part.note, AT_START);
  // the second run without its first 2.5 s (its clock shows 0.5 s at its first record): about 0.5 s off
  const late = remade(made, cutCols(cols, 0, 2.5, false), { minutes: 1 });
  const c = ask(hostOf([made, late]), 'compare_runs', { run: made.name, other: late.name, points: 5 });
  assert.match(c.note, new RegExp(`The second run ${OFF.source}`));
  assert.equal(Number(c.note.match(OFF)[1]), 0.5);
  assert.doesNotMatch(c.note, AT_START);
  // the first run without its first 6 s: the second run's records before that run's line starts are beyond it, not off it
  const later = remade(made, cutCols(cols, 0, 6, false), { minutes: 2 });
  const b = ask(hostOf([later, made]), 'compare_runs', { run: later.name, other: made.name, points: 5 });
  assert.match(b.note, new RegExp(`The first run ${OFF.source}`));
  assert.equal(Number(b.note.match(OFF)[1]), 4);
  assert.doesNotMatch(b.note, /further than/);
  assert.match(b.note, /before the start or past the end of that line/);
  // the head's car is the first run's; when it is not known, its car name
  const s4 = madeRun({ slug: 'lancia-delta-s4-1986', setup: null });
  const s4b = remade(s4, decodeRun(s4.bytes).cols, { setup: null, minutes: 1 });
  const host = hostOf([s4, s4b]);
  const known = ask(host, 'compare_runs', { run: s4b.name, car: 'lancia-delta-s4-1986', other: s4.name, points: 5 });
  assert.equal(known.car, 'lancia-delta-s4-1986');
  const first = ask(host, 'compare_runs', { run: s4b.name, other: s4.name, otherCar: 'lancia-delta-s4-1986', points: 5 });
  assert.equal(first.car, 'Lancia Delta S4');
  assert.equal(first.otherCar, undefined);
  assert.match(first.note, /The first run's car is not known/);
});

test('"own" only where a setup counts and only with the argument it belongs to', () => {
  const input = name => TOOLS.find(t => t.name === name).input.properties;
  for (const name of ['corners', 'unused_grip']) assert.equal(input(name).own, undefined, name);
  for (const name of ['run_overview', 'measure', 'series', 'events', 'compare_runs', 'setup']) assert.ok(input(name).own, name);
  for (const [name, k, of] of [['measure', 'own', 'setup'], ['compare_runs', 'otherOwn', 'otherSetup'], ['setup', 'againstOwn', 'against']]) {
    assert.match(input(name)[k].description, new RegExp(`named in "${of}".*Send true only together with "${of}"\\.$`), `${name}.${k}`);
  }
  const made = madeRun();
  const host = hostOf();
  refused(ask(host, 'corners', { run: made.name, own: true }), 'bad-request', 'corners: own', ['"own"']);
  refused(ask(host, 'measure', { run: made.name, values: ['motion.speed'], own: true }), 'bad-request', 'own without setup', ['"own"', '"setup"']);
  refused(ask(host, 'compare_runs', { run: made.name, other: made.name, otherOwn: true }), 'bad-request', 'otherOwn without otherSetup',
    ['"otherOwn"', '"otherSetup"']);
  refused(ask(host, 'setup', { run: made.name, againstOwn: true }), 'bad-request', 'againstOwn without against', ['"againstOwn"', '"against"']);
  refused(ask(host, 'measure', { run: made.name, values: ['motion.speed'], setup: '', own: true }), 'bad-request', 'own with an empty setup', ['"setup"']);
  // with its argument: taken
  assert.equal(ask(host, 'measure', { run: made.name, values: ['motion.speed'], setup: made.setup.name, own: false }).error, undefined);
  // false counts as left out, with or without its argument and where the tool has no such argument: AI programs often send it by default
  const speed = ask(host, 'measure', { run: made.name, values: ['motion.speed'] });
  assert.deepEqual(ask(host, 'measure', { run: made.name, values: ['motion.speed'], own: false }), speed);
  assert.equal(ask(host, 'run_overview', { run: made.name, own: false }).error, undefined);
  assert.equal(ask(host, 'corners', { run: made.name, own: false }).error, undefined);
  assert.equal(ask(host, 'unused_grip', { run: made.name, road: 'dry', tyre: 'unknown', own: false }).error, undefined);
  assert.equal(ask(host, 'compare_runs', { run: made.name, other: made.name, otherOwn: false, points: 5 }).error, undefined);
  assert.equal(ask(host, 'setup', { run: made.name, againstOwn: false }).error, undefined);
});

test('an empty text in an optional text argument counts as left out, and the answer says so naming it; in a required one it is refused', () => {
  const made = madeRun();
  const host = hostOf();
  /** The answer without emptyLeftOut, after checking that it names exactly these arguments. */
  const said = (a, names) => {
    const { emptyLeftOut, ...rest } = a;
    const quoted = names.map(n => `"${n}"`);
    const listed = quoted.length < 2 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
    assert.equal(emptyLeftOut, `${listed} came as ${names.length === 1 ? 'an empty text and counts' : 'empty texts and count'} as left out.`);
    return rest;
  };
  const speed = ask(host, 'measure', { run: made.name, values: ['motion.speed'] });
  assert.equal(speed.emptyLeftOut, undefined, 'only when one came empty');
  assert.deepEqual(said(ask(host, 'measure', { run: made.name, values: ['motion.speed'], car: '', setup: '', tyre: '', road: '' }),
    ['car', 'setup', 'tyre', 'road']), speed);
  assert.deepEqual(said(ask(host, 'list_runs', { search: '' }), ['search']), ask(host, 'list_runs', {}));
  assert.deepEqual(said(ask(host, 'list_measurements', { group: '', search: '' }), ['group', 'search']), ask(host, 'list_measurements', {}));
  const c = ask(host, 'compare_runs', { run: made.name, other: made.name, otherCar: '', otherSetup: '', points: 5 });
  assert.deepEqual(said(c, ['otherCar', 'otherSetup']), ask(host, 'compare_runs', { run: made.name, other: made.name, points: 5 }));
  assert.deepEqual(said(ask(host, 'setup', { run: made.name, setup: '', against: '', tyre: '' }), ['setup', 'against', 'tyre']), ask(host, 'setup', { run: made.name }));
  refused(ask(host, 'measure', { run: '', values: ['motion.speed'] }), 'bad-request', 'an empty run', ['"run"']);
  refused(ask(host, 'compare_runs', { run: made.name, other: '' }), 'bad-request', 'an empty other', ['"other"']);
  refused(ask(host, 'unused_grip', { run: made.name, road: 'dry', tyre: '' }), 'bad-request', 'an empty tyre where it is required', ['"tyre"']);
});

test('setup: the page\'s numbers at rest, the values with range and default, what is not known', () => {
  const made = madeRun();
  const host = hostOf();
  const a = ask(host, 'setup', { run: made.name });
  assert.equal(a.run, made.name);
  assert.equal(a.car, STRATOS);
  assert.equal(a.setup.name, made.setup.name);
  // the page's numbers: the same functions with the same setup
  const car = carOf(STRATOS, cars[STRATOS]);
  const M = measuresOf({ car: car.game, axles: car.axles, values: made.setup.values, compound: made.setup.compound });
  // rounded as the page shows them: whole mm, whole %, the motion ratio to 2 decimals
  near(a.atRest.front.rideHeight_mm, M.front.m.rideHeight * 1000, 0.5, 'ride height');
  assert.ok(Number.isInteger(a.atRest.front.rideHeight_mm) && Number.isInteger(a.atRest.front.weightShare_pct));
  assert.equal(a.atRest.front.motionRatio, Number(M.front.m.motionRatio.toFixed(2)));
  near(a.atRest.rear.wheelRate_kNpm, M.rear.m.springRate / 1000, 0.05, 'wheel rate');
  near(a.atRest.rear.rideFrequency_Hz, rideFrequency(M.rear.m.springRate, car.axles.rear.sprungMass), 0.005, 'ride frequency');
  near(a.atRest.car.rake_mm, rakeOf(car.game, M).rake * 1000, 0.5, 'rake');
  near(a.atRest.front.weight_kg + a.atRest.rear.weight_kg, a.atRest.car.weight_kg, 1, 'weight');
  const spring = a.values.find(v => v.id === 'Suspensions.Front.SpringStiffness');
  assert.ok(spring.min < spring.max && spring.step > 0 && spring.unit && spring.default !== undefined);
  const set = a.values.find(v => v.id === 'Gearbox.GearboxMain.GearsSet');
  assert.ok(Array.isArray(set.options));
  assert.ok(a.gearing.gears.length >= 4 && a.gearing.gears.every(g => g.topSpeed_kmh > 0 && g.ratio > 0));
  assert.ok(a.tyres.front.grip && a.tyres.ofCar.includes('TarmacSoft'));
  // the surface entries are left out: which surface each stands for is not known
  assert.equal(a.tyres.front.grip.surfaceEfficiency, undefined);
  // units only for what the answer holds
  for (const k of ['alongTravel', 'changed', 'against']) assert.equal(a.units[k], undefined, k);
  assert.ok(a.units.rideHeight_mm && a.units.values);
  assert.deepEqual(Object.keys(a.notKnown).sort(), ['camberAndToeAlongTravel', 'dampingRatio', 'rollCentre', 'rollStiffness']);
  assert.equal(a.alongTravel, undefined, 'only when asked');
  const t = ask(host, 'setup', { run: made.name, alongTravel: true });
  assert.equal(t.alongTravel.setup, made.setup.name);
  assert.ok(t.units.alongTravel);
  for (const w of ['front', 'rear']) {
    const f = t.alongTravel[w];
    assert.equal(f.fromRest_mm.length, f.wheelRate_kNpm.length);
    assert.equal(f.fromRest_mm.length, f.motionRatio.length);
    assert.ok(f.fromRest_mm.includes(0));
    // dF/dt holds the motion ratio's change too: a few percent from the spring times the motion ratio squared
    near(f.wheelRate_kNpm[f.fromRest_mm.indexOf(0)], a.atRest[w].wheelRate_kNpm, 0.08 * a.atRest[w].wheelRate_kNpm, 'at rest: the wheel rate');
    // only inside the page's free travel (atRest's droopStopFree_mm and bumpStopFree_mm, rounded to the mm), and what ends it
    // on both sides
    assert.equal(f.freeFrom_mm, undefined);
    assert.equal(f.freeTo_mm, undefined);
    assert.ok(f.fromRest_mm.every(x => -x < a.atRest[w].droopStopFree_mm + 0.5 && x < a.atRest[w].bumpStopFree_mm + 0.5), JSON.stringify(f));
    assert.ok(f.fromRest_mm.some(x => x <= 10 - a.atRest[w].droopStopFree_mm), 'up to the last step before the droop stop');
    assert.ok(f.fromRest_mm.some(x => x >= a.atRest[w].bumpStopFree_mm - 10), 'up to the last step before the bump stop');
    assert.match(f.endsAt.droopSide, /^the droop stop: droopStopFree_mm in atRest \(\d+ mm\) is how far from rest$/);
    assert.match(f.endsAt.bumpSide, /^the bump stop: bumpStopFree_mm in atRest \(\d+ mm\) is how far from rest$/);
    // no stop rubber in it; 0 where the spring hangs loose, far down the droop side
    assert.ok(f.wheelRate_kNpm.every(x => x >= 0 && x < 200), `no stop rubber in it: ${f.wheelRate_kNpm}`);
    assert.equal(f.stop, undefined);
  }
  // with changes: for the changed setup, and said
  const soft = ask(host, 'setup', { run: made.name, alongTravel: true, changes: { 'Suspensions.Front.SpringStiffness': 80000 } });
  assert.match(soft.alongTravel.setup, /with the changes/);
  assert.ok(soft.alongTravel.front.wheelRate_kNpm[soft.alongTravel.front.fromRest_mm.indexOf(0)]
    > t.alongTravel.front.wheelRate_kNpm[t.alongTravel.front.fromRest_mm.indexOf(0)], 'a stiffer spring');
  // endsAt names the place that holds its number: changed.atRest's value after the change where the change moved it
  const moved = soft.changed.atRest.front?.bumpStopFree_mm;
  assert.ok(moved && moved[0] !== moved[1], `the stiffer spring moves the free travel: ${JSON.stringify(soft.changed.atRest)}`);
  assert.equal(soft.alongTravel.front.endsAt.bumpSide,
    `the bump stop: bumpStopFree_mm in changed.atRest (the value after the change, ${moved[1]} mm) is how far from rest`);
  assert.ok(!soft.changed.atRest.rear?.bumpStopFree_mm, 'the rear is not changed');
  assert.match(soft.alongTravel.rear.endsAt.bumpSide, /^the bump stop: bumpStopFree_mm in atRest \(\d+ mm\) is how far from rest$/);
});

test('setup: a change that cannot be a real value is refused with the setting and its range; a little outside stays, not legal', () => {
  const made = madeRun();
  const host = hostOf();
  const p = cars[STRATOS].data.params.find(x => x.id === 'Suspensions.Front.SpringStiffness');
  assert.ok(p.min > 0);
  for (const v of [1, p.min / 2 - 1, p.max * 2 + 1]) {
    refused(ask(host, 'setup', { run: made.name, changes: { [p.id]: v } }), 'bad-request', `${v}`,
      [p.id, `${p.min} to ${p.max}`, 'under half of the lowest or over twice the highest']);
  }
  for (const v of [p.min / 2, p.max * 2, p.min * 0.9]) {
    const a = ask(host, 'setup', { run: made.name, changes: { [p.id]: v } });
    assert.equal(a.changed.values[0].to, v);
    assert.equal(a.changed.values[0].legal, false, `${v}`);
  }
  // a range from 0 or below has no such bound: only the car's legal range, as before
  const camber = cars[STRATOS].data.params.find(x => x.id.startsWith('Wheels.') && x.id.endsWith('Camber'));
  assert.ok(camber.min <= 0);
  assert.equal(ask(host, 'setup', { run: made.name, changes: { [camber.id]: camber.min * 3 } }).changed.values[0].legal, false);
});

test('setup: changed values, another setup, a setup by name without a run, and refusals', () => {
  const made = madeRun();
  const host = hostOf();
  const params = cars[STRATOS].data.params;
  const p = params.find(x => x.id === 'Suspensions.Front.SpringStiffness');
  const a = ask(host, 'setup', { run: made.name, changes: { [p.id]: p.min } });
  assert.deepEqual(a.changed.values.map(v => v.id), [p.id]);
  assert.equal(a.changed.values[0].to, p.min);
  // softer: the spring alone is softer at the wheel (here the car then rests on its bump stop, and the wheel rate with it is given too)
  const soft = a.changed.atRest.front;
  assert.ok((soft.springAloneWheelRate_kNpm?.[1] ?? soft.wheelRate_kNpm[1]) < soft.wheelRate_kNpm[0], JSON.stringify(soft));
  assert.ok(soft.rideHeight_mm[1] < soft.rideHeight_mm[0]);
  // with changes, values lists only the settings that changed
  assert.deepEqual(a.values.map(v => v.id), [p.id]);
  // out of range or between two steps: taken as it is and marked, with what is worked out from it
  const out = ask(host, 'setup', { run: made.name, changes: { [p.id]: p.max + p.step } });
  assert.equal(out.changed.values[0].to, p.max + p.step);
  assert.equal(out.changed.values[0].legal, false);
  assert.match(out.changed.values[0].problem, new RegExp(`outside its range, ${p.min} to ${p.max}`));
  assert.ok(out.changed.atRest.front.rideHeight_mm, 'worked out all the same');
  assert.match(out.legalNote, /is given all the same/);
  const between = ask(host, 'setup', { run: made.name, changes: { [p.id]: p.min + p.step / 3 } });
  assert.equal(between.changed.values[0].legal, false);
  assert.match(between.changed.values[0].problem, /between two steps.*nearest is/);
  refused(ask(host, 'setup', { run: made.name, changes: { [p.id]: 'soft' } }), 'bad-request', 'not a number', ['takes a number']);
  refused(ask(host, 'setup', { run: made.name, changes: { 'Suspensions.Front.Spring': 1 } }), 'bad-request', 'no setting', ['SpringStiffness']);
  const g = ask(host, 'setup', { run: made.name, against: 'Gravel · Balanced' });
  assert.equal(g.against.setup.name, 'Gravel · Balanced');
  assert.ok(g.against.values.some(v => v.id === p.id));
  assert.ok(g.against.atRest.front);
  // against: values lists only the settings that differ
  assert.deepEqual(g.values.map(v => v.id), g.against.values.map(v => v.id));
  assert.ok(g.values.length < params.length);
  // by car and name, without a run
  const n = ask(host, 'setup', { car: STRATOS, setup: 'Gravel · Balanced' });
  assert.equal(n.run, undefined);
  assert.equal(n.setup.name, 'Gravel · Balanced');
  refused(ask(host, 'setup', {}), 'bad-request', 'nothing', ['run', 'car', STRATOS, 'mini-cooper-s-1964']);
  refused(ask(host, 'setup', { car: 'no-car', setup: 'x' }), 'unknown-car', 'a car', ['lancia-stratos']);
  refused(ask(host, 'setup', { run: made.name, tyre: 'Slicks' }), 'bad-request', 'a tyre', ['TarmacSoft']);
});

test('which setup the model\'s numbers are of: in the setup answer always, elsewhere when it was named, does not fit or its bias is off', () => {
  const made = madeRun();
  const host = hostOf();
  const run = made.name;
  // the setup saved with the run, fitting: said in setup only
  const s = ask(host, 'setup', { run });
  assert.deepEqual(s.setup, { name: made.setup.name, surface: 'Tarmac', tyresForSurface: 'TarmacSoft', source: 'saved with the run', check: 'fits', brakeBias: 'fits' });
  assert.equal(s.setupSource, undefined);
  assert.equal(ask(host, 'measure', { run, values: ['suspension.wheelTravel'] }).setup, undefined, 'fits: nothing to say');
  // named, and it does not fit: said where the model was used, with what that means
  const named = { run, setup: 'Gravel · Balanced' };
  const m = ask(host, 'measure', { ...named, values: ['suspension.wheelTravel'] });
  assert.deepEqual(Object.keys(m).slice(0, 2), ['run', 'setup']);
  assert.equal(m.setup.name, 'Gravel · Balanced');
  assert.equal(m.setup.source, 'named: a default setup of the car');
  assert.equal(m.setup.check, 'does not fit');
  assert.match(m.setup.note, /another setup than the one driven/);
  assert.equal(ask(host, 'measure', { ...named, values: ['motion.speed'] }).setup, undefined, 'the model not used');
  assert.equal(ask(host, 'measure', { ...named, values: ['motion.speed'], where: [{ value: 'suspension.wheelTravel', wheel: 'fl', is: '>', to: 0 }] }).setup.name,
    'Gravel · Balanced', 'a condition on a value of the model');
  assert.equal(ask(host, 'series', { ...named, values: ['suspension.wheelTravel'], points: 5 }).setup.check, 'does not fit');
  assert.equal(ask(host, 'events', named).setup.check, 'does not fit');
  assert.equal(ask(host, 'events', { ...named, kinds: ['jump'] }).setup, undefined);
  assert.equal(ask(host, 'corners', named).setup, undefined, 'corners do not use the model');
  const o = ask(host, 'run_overview', named);
  assert.match(o.check.text, /another setup than the one driven/);
  // compare_runs: per run
  const c = ask(host, 'compare_runs', { run, other: run, otherSetup: 'Gravel · Balanced', values: ['suspension.wheelTravel'], points: 5 });
  assert.equal(c.setup, undefined);
  assert.equal(c.otherSetup.name, 'Gravel · Balanced');
  assert.deepEqual(Object.keys(c).slice(0, 3), ['run', 'other', 'otherSetup']);
  // an events answer without a note leaves the field out
  assert.ok(!('note' in ask(host, 'events', { run, kinds: ['jump'] })));
});

test('own setups: one named like a default is said, and "own" takes it; values the car does not take are marked and worked out', () => {
  const made = madeRun();
  const spring = 'Suspensions.Front.SpringStiffness';
  const p = cars[STRATOS].data.params.find(x => x.id === spring);
  const save = saveOf([
    { slug: STRATOS, name: 'Tarmac · Balanced', from: 'Tarmac · Balanced', values: { [spring]: p.min } },
    { slug: STRATOS, name: 'Too stiff', from: 'Tarmac · Balanced', values: { [spring]: p.max + 2 * p.step } },
  ]);
  const host = hostOf([made], { save });
  const d = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced' });
  assert.equal(d.setup.source, 'named: a default setup of the car');
  assert.match(d.setup.alsoNamed, /both named "Tarmac · Balanced": the default was taken \("own" true takes the player's own/);
  const mine = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', own: true });
  assert.equal(mine.setup.source, 'named: one of the player\'s own');
  assert.match(mine.setup.alsoNamed, /the player's own was taken/);
  assert.equal(mine.values.find(v => v.id === spring).value, p.min);
  const o = ask(host, 'run_overview', { run: made.name, setup: 'Tarmac · Balanced', own: true });
  assert.match(o.setup.foundBy, /player's own/);
  assert.ok(o.setup.alsoNamed);
  // a value outside the range: marked, said, and what is worked out from it given all the same
  const wild = ask(host, 'setup', { car: STRATOS, setup: 'Too stiff' });
  const v = wild.values.find(x => x.id === spring);
  assert.equal(v.value, p.max + 2 * p.step);
  assert.equal(v.legal, false);
  assert.match(v.problem, /outside its range/);
  assert.match(wild.legalNote, /is given all the same/);
  assert.ok(wild.atRest.front.wheelRate_kNpm > 0);
  const ow = ask(host, 'run_overview', { run: made.name, setup: 'Too stiff' });
  assert.deepEqual(ow.setup.notLegal.map(x => x.id), [spring]);
  assert.ok(ow.notes.some(n => /outside what the car's data takes/.test(n)), JSON.stringify(ow.notes));
});

test('a changed save file opens a kept run again only when its setup comes from the player\'s own', () => {
  const made = madeRun();
  const spring = 'Suspensions.Front.SpringStiffness';
  const p = cars[STRATOS].data.params.find(x => x.id === spring);
  let save = saveOf([{ slug: STRATOS, name: 'Mine', from: 'Tarmac · Balanced', values: { [spring]: p.min } }]);
  const host = hostOf([made], { saveBytes: () => save });
  ask(host, 'corners', { run: made.name });
  ask(host, 'corners', { run: made.name, setup: 'Mine' });
  assert.equal(host.reads, 2);
  save = saveOf([{ slug: STRATOS, name: 'Mine', from: 'Tarmac · Balanced', values: { [spring]: p.min + p.step } }]);
  ask(host, 'corners', { run: made.name });
  assert.equal(host.reads, 2, 'the setup saved with the run: kept');
  const a = ask(host, 'setup', { run: made.name, setup: 'Mine' });
  assert.equal(host.reads, 3, 'an own setup: opened again');
  assert.equal(a.values.find(x => x.id === spring).value, p.min + p.step);
});

test('the player\'s own setups come from the save file, by name; the file\'s path never', () => {
  const host = hostOf([madeRun()], { save: new Uint8Array([1, 2, 3]) });
  const a = ask(host, 'run_overview', { run: madeRun().name });
  assert.ok(a.notes.some(s => /save file/.test(s)), JSON.stringify(a.notes));
});

test('setup: the refusal of a too long answer names the arguments that make it long', () => {
  const slug = 'lancia-delta-integrale-evoluzione-1992', long = 'L'.repeat(1500);
  const data = { ...cars[slug].data, setups: cars[slug].data.setups.map((s, k) => (k ? s : { ...s, name: `${s.name} ${long}` })) };
  const host = hostOf([], { carData: s => (s === slug ? { ...cars[slug], data } : cars[s] ?? null), setups: s => (s === slug ? data.setups : cars[s]?.data.setups ?? null) });
  const name = data.setups[0].name, other = data.setups[data.setups.length - 1].name;
  const changes = Object.fromEntries(data.params.filter(p => typeof p.min === 'number' && p.max > p.min).map(p => [p.id, p.max]));
  const both = ask(host, 'setup', { car: slug, setup: name, against: other, alongTravel: true, changes });
  refused(both, 'bad-request', 'both', ['Ask for less: "alongTravel" or "against" make it long, so leave one out or ask for each in a call of its own']);
  const one = ask(host, 'setup', { car: slug, setup: name, alongTravel: true, changes, against: '' });
  if (one.error) refused(one, 'bad-request', 'alongTravel alone', ['Ask for less: "alongTravel" makes it long, so leave it out or ask for it in a call of its own']);
});

test('setup: the free travel to each stop is said to be worked out along the geometry with the setup\'s toe, as the page shows it', () => {
  const a = ask(hostOf(), 'setup', { run: madeRun().name });
  for (const k of ['bumpStopFree_mm', 'droopStopFree_mm']) {
    assert.match(a.units[k], /It is worked out along the linkage's geometry with the setup's toe, as the Setups page shows it\.$/, k);
    assert.doesNotMatch(a.units[k], /estimate|13 mm|motion ratio/, k);
  }
});

test('measure with a value that is not given answers it as missing with its reason, never as an internal error', () => {
  const made = madeRun();
  const a = ask(hostOf(), 'measure', { run: made.name, values: ['motion.speed', 'tyre.wear', 'suspension.antiRollBarForce'] });
  assert.equal(a.error, undefined, JSON.stringify(a));
  assert.deepEqual(a.missing.map(m => m.value), ['tyre.wear', 'suspension.antiRollBarForce']);
});

// ---- setup with againstRun: the setups of two runs

test('setup with againstRun: the second run\'s setup set against the first, as against gives it, with the second run named and checked', () => {
  const tarmac = madeRun(), gravel = madeRun({ setup: 'Gravel · Balanced', driven: 'Gravel · Balanced' });
  const host = hostOf([tarmac, gravel]);
  const a = ask(host, 'setup', { run: tarmac.name, againstRun: gravel.name });
  const named = ask(host, 'setup', { run: tarmac.name, against: 'Gravel · Balanced' });
  // the same comparison as against gives, the values that differ as this / other, the numbers at rest, gearing and tyres
  assert.deepEqual(a.values, named.values);
  assert.deepEqual(a.against.values, named.against.values);
  assert.deepEqual(a.against.atRest, named.against.atRest);
  assert.deepEqual(a.against.gearing, named.against.gearing);
  assert.equal(a.against.tyresForSurface, named.against.tyresForSurface);
  assert.ok(a.against.values.length > 0);
  // other tyres for the other surface, which give other numbers at rest: said, as the differences can come from them too
  assert.equal(a.against.tyresNote, 'The two setups are worked out on different tyres, TarmacSoft and GravelSoft, so the numbers at rest that differ '
    + 'can come from the tyres as well as from the settings.');
  // units.against says what values holds, and whose ranges the answer shows
  assert.match(a.units.against, /each as \{ id, this \(this setup's value\), other \(the second setup's\) \}/);
  assert.match(a.units.against, /The ranges and options in the answer's values are this setup's \(for its surface\); the second setup's value is legal for its own surface unless otherLegal is false/);
  assert.equal(named.against.tyresNote, a.against.tyresNote);
  // and what setup of a run says of the second: its run, the setup's source, the check
  assert.equal(a.against.run, gravel.name);
  assert.deepEqual(Object.keys(a.against).slice(0, 2), ['run', 'setup']);
  assert.equal(a.against.setup.name, 'Gravel · Balanced');
  assert.equal(a.against.setup.source, 'saved with the run');
  assert.equal(a.against.setup.check, 'fits');
  assert.equal(a.setup.check, 'fits');
  assert.doesNotMatch(a.note, /check|brake bias/, 'both fit, no bias moved: only the save file\'s note');
  // a car and a setup name against a run: the same
  const byName = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', againstRun: gravel.name });
  assert.deepEqual(byName.against, a.against);
  // the description says it, and compare_runs points to it
  const input = TOOLS.find(t => t.name === 'setup').input.properties;
  assert.match(input.againstRun.description, /^A second run of the same car, whose setup \(the one run_overview names for it\)/);
  assert.match(TOOLS.find(t => t.name === 'setup').description, /\(againstRun\)/);
  assert.match(TOOLS.find(t => t.name === 'compare_runs').description, /setup with againstRun gives the differences of the two runs' setups\.$/);
});

test('setup with againstRun: not with against; the same setups give an empty list and one sentence; another car is refused naming both', () => {
  const tarmac = madeRun(), gravel = madeRun({ setup: 'Gravel · Balanced', driven: 'Gravel · Balanced' });
  const mini = madeRun({ slug: 'mini-cooper-s-1964', setup: cars['mini-cooper-s-1964'].data.setups[0].name });
  const host = hostOf([tarmac, gravel, mini]);
  refused(ask(host, 'setup', { run: tarmac.name, againstRun: gravel.name, against: 'Gravel · Balanced' }), 'bad-request', 'both',
    ['"against"', '"againstRun"', 'give one of them']);
  refused(ask(host, 'setup', { run: tarmac.name, againstRun: 'C:\\runs\\x.acrdrive' }), 'bad-request', 'a path', ['"againstRun" is the run\'s file name']);
  refused(ask(host, 'setup', { run: tarmac.name, againstRun: 'none.acrdrive' }), 'unknown-run', 'no such run', ['list_runs']);
  // the same run twice: a plain answer, nothing differs
  const same = ask(host, 'setup', { run: tarmac.name, againstRun: tarmac.name });
  assert.deepEqual([same.values, same.against.values, same.against.atRest], [[], [], {}]);
  assert.equal(same.against.same, 'No value of the two setups differs: they are the same setup.');
  // the same with against, by name
  assert.equal(ask(host, 'setup', { run: tarmac.name, against: 'Tarmac · Balanced' }).against.same, same.against.same);
  assert.equal(ask(host, 'setup', { run: tarmac.name, againstRun: gravel.name }).against.same, undefined);
  // another car
  refused(ask(host, 'setup', { run: tarmac.name, againstRun: mini.name }), 'bad-request', 'another car', ['mini-cooper-s-1964', STRATOS, 'one car']);
});

test('setup with againstRun: a second run without a setup says why, as run_overview does; a car name of two cars takes the first setup\'s car', () => {
  const tarmac = madeRun(), none = madeRun({ setup: null, track: 'No setup stage' });
  const host = hostOf([tarmac, none]);
  const why = ask(host, 'run_overview', { run: none.name }).setup.why;
  const a = ask(host, 'setup', { run: tarmac.name, againstRun: none.name });
  refused(a, 'not-known', 'no setup', [`The second run ("${none.name}") has no setup to set against this one: ${why} The "setup" argument is the first `
    + 'one\'s: to set a setup you know against this one, name it with "against" instead of "againstRun".']);
  // a second car sending the same car name, with the same settings: the run's car is not told by its setup, so the first one's is taken
  const twin = { ...cars, 'stratos-twin': cars[STRATOS] };
  const twins = hostOf([tarmac, madeRun({ setup: 'Gravel · Balanced', driven: 'Gravel · Balanced' })], { cars: () => Object.keys(twin), carData: s => twin[s] ?? null });
  const gravelName = madeRun({ setup: 'Gravel · Balanced', driven: 'Gravel · Balanced' }).name;
  const t = ask(twins, 'setup', { run: tarmac.name, car: STRATOS, againstRun: gravelName });
  assert.equal(t.against.setup.name, 'Gravel · Balanced');
  assert.equal(t.car, STRATOS);
  const u = ask(twins, 'setup', { car: 'stratos-twin', setup: 'Tarmac · Balanced', againstRun: gravelName });
  assert.equal(u.car, 'stratos-twin');
  assert.equal(u.against.setup.name, 'Gravel · Balanced');
  // the first setup's car none of the cars the second run's car name fits: another car, both named
  const mini = madeRun({ slug: 'mini-cooper-s-1964', setup: cars['mini-cooper-s-1964'].data.setups[0].name });
  const withMini = hostOf([mini, madeRun({ setup: 'Gravel · Balanced', driven: 'Gravel · Balanced' })], { cars: () => Object.keys(twin), carData: s => twin[s] ?? null });
  refused(ask(withMini, 'setup', { run: mini.name, againstRun: gravelName }), 'bad-request', 'another car',
    [`The second run ("${gravelName}") was driven with the ${STRATOS} or the stratos-twin`, 'this setup is of the mini-cooper-s-1964', 'one car']);
});

test('setup against a second setup with the tyres named (tyre): the tyres are said only where they change a number at rest', () => {
  const tarmac = madeRun(), gravel = madeRun({ setup: 'Gravel · Balanced', driven: 'Gravel · Balanced' });
  const host = hostOf([tarmac, gravel]);
  // the same setup on tyres with the same numbers at rest (the Stratos's TarmacSoft and TarmacWet)
  const wet = ask(host, 'setup', { run: tarmac.name, tyre: 'TarmacWet', againstRun: tarmac.name });
  assert.deepEqual([wet.against.values, wet.against.atRest], [[], {}]);
  assert.equal(wet.against.same, 'No value of the two setups differs; the tyres they are worked out on do (TarmacWet and TarmacSoft).');
  assert.equal(wet.against.tyresNote, undefined);
  const byName = ask(host, 'setup', { run: tarmac.name, tyre: 'TarmacWet', against: 'Tarmac · Balanced' }).against;
  assert.deepEqual([byName.same, byName.tyresNote], [wet.against.same, undefined], 'against by name the same');
  // the same setup on tyres that change the numbers at rest: said that they come from the tyres
  const soft = ask(host, 'setup', { run: tarmac.name, tyre: 'GravelSoft', againstRun: tarmac.name });
  assert.deepEqual(soft.against.values, []);
  assert.ok(Object.keys(soft.against.atRest).length > 0);
  assert.equal(soft.against.same, 'No value of the two setups differs; the tyres they are worked out on do (GravelSoft and TarmacSoft). '
    + 'The numbers at rest that differ come from the tyres.');
  assert.equal(soft.against.tyresNote, undefined);
  // other settings on the same tyres: no word on tyres
  const same = ask(host, 'setup', { run: tarmac.name, tyre: 'GravelSoft', againstRun: gravel.name });
  assert.ok(same.against.values.length > 0);
  assert.equal(same.against.tyresNote, undefined);
  assert.equal(same.against.tyresForSurface, undefined);
  // other settings on other tyres that change the numbers at rest: said that part can come from the tyres
  const other = ask(host, 'setup', { run: gravel.name, tyre: 'GravelSoft', againstRun: tarmac.name });
  assert.ok(other.against.values.length > 0);
  assert.equal(other.against.tyresNote, 'The two setups are worked out on different tyres, GravelSoft and TarmacSoft, so the numbers at rest that '
    + 'differ can come from the tyres as well as from the settings.');
});

test('setup with againstRun: a setup most likely not driven, or a brake bias moved in the stage, is said plainly in the note', () => {
  const tarmac = madeRun();
  const wrongMade = madeRun({ setup: 'Tarmac · Balanced', driven: 'Gravel · Balanced' }); // its file says tarmac, the springs say gravel
  const wrong = remade(wrongMade, decodeRun(wrongMade.bytes).cols, { minutes: 3 }); // a name of its own
  const K = tarmac.known.stage;
  // the brake bias moved half way through the stage; and one off from the start (the springs fit)
  const movedCols = decodeRun(tarmac.bytes).cols, offCols = decodeRun(tarmac.bytes).cols;
  for (let i = K.from + Math.floor((K.to - K.from) / 2); i < movedCols.n; i++) movedCols.brakeBias[i] += 0.03;
  for (let i = 0; i < offCols.n; i++) offCols.brakeBias[i] += 0.1;
  const moved = remade(tarmac, movedCols, { minutes: 5 }), off = remade(tarmac, offCols, { minutes: 9 });
  const host = hostOf([tarmac, wrong, moved, off]);
  // a file's setup the check refuses is no setup of the run: the same reason as run_overview
  const refusedWhy = ask(host, 'run_overview', { run: wrong.name }).setup.why;
  refused(ask(host, 'setup', { run: tarmac.name, againstRun: wrong.name }), 'not-known', 'refused', [refusedWhy]);
  // its brake bias off: used all the same, and said
  const a = ask(host, 'setup', { run: tarmac.name, againstRun: off.name });
  assert.equal(a.against.setup.brakeBias, 'does not fit');
  assert.match(a.note, /^The check of the second run says its setup is most likely not the one driven, so this may not be a comparison of the setups that were driven\./);
  // the first run with a setup named that does not fit
  const b = ask(host, 'setup', { run: wrong.name, setup: 'Tarmac · Balanced', againstRun: off.name });
  assert.equal(b.setup.check, 'does not fit');
  assert.match(b.note, /^The check of both runs says their setups are most likely not the one driven/);
  // the first run's own refusal says which run it is about, with a second run in the question; alone, as before
  refused(ask(host, 'setup', { run: wrong.name, againstRun: tarmac.name }), 'not-known', 'the first run refused',
    [`The first run ("${wrong.name}") has no setup to set against the second: ${refusedWhy}`]);
  const alone = ask(host, 'setup', { run: wrong.name });
  refused(alone, 'not-known', 'alone', [refusedWhy]);
  assert.equal(alone.message, refusedWhy);
  // the bias moved in the first run's stage: the setup's value stays, and run_overview is named for the values in the stage
  const c = ask(host, 'setup', { run: moved.name, againstRun: tarmac.name });
  assert.match(c.note, /^The brake bias was moved during the stage in the first run: the value compared here is the setup's own, not the ones used during the stage; run_overview of that run gives brakeBiasInStage\./);
  // also with the first run's setup named: no word of a saved setup
  assert.match(ask(host, 'setup', { run: moved.name, setup: 'Tarmac · Balanced', againstRun: tarmac.name }).note, /the value compared here is the setup's own/);
  assert.ok(ask(host, 'run_overview', { run: moved.name }).check.brakeBiasInStage.length > 1);
  assert.deepEqual(c.against.values, []);
  assert.doesNotMatch(ask(host, 'setup', { run: tarmac.name, againstRun: off.name }).note, /moved/);
});

test('setup with againstRun: the size limit names it as one of the arguments that make the answer long', () => {
  const slug = 'lancia-delta-integrale-evoluzione-1992', long = 'L'.repeat(1500);
  const data = { ...cars[slug].data, setups: cars[slug].data.setups.map((s, k) => (k ? s : { ...s, name: `${s.name} ${long}` })) };
  const mine = { ...cars, [slug]: { ...cars[slug], data } };
  const other = madeRun({ slug, setup: cars[slug].data.setups.at(-1).name });
  const host = hostOf([other], { carData: s => mine[s] ?? null, setups: s => mine[s]?.data.setups ?? null });
  const changes = Object.fromEntries(data.params.filter(p => typeof p.min === 'number' && p.max > p.min).map(p => [p.id, p.max]));
  const both = ask(host, 'setup', { car: slug, setup: data.setups[0].name, againstRun: other.name, alongTravel: true, changes });
  refused(both, 'bad-request', 'both', ['"alongTravel" or "againstRun" make it long']);
});

test('setup with a car alone: its default setups, the player\'s own newest first and its tyres, no values', () => {
  const d = cars[STRATOS].data;
  const stage = cars[STRATOS].game.stages.find(s => s.surfaces.includes('Gravel'));
  const save = saveOf([
    { slug: STRATOS, name: 'Older', from: 'Tarmac · Balanced' },
    { slug: STRATOS, name: 'Newer', from: 'Gravel · Balanced', track: stage.id },
    { slug: 'mini-cooper-s-1964', name: 'Not this car', from: cars['mini-cooper-s-1964'].data.setups[0].name },
  ]);
  const a = ask(hostOf([], { save }), 'setup', { car: STRATOS });
  assert.equal(a.car, STRATOS);
  assert.equal(a.name, cars[STRATOS].game.car.name);
  assert.deepEqual(a.defaultSetups, d.setups.map(s => ({ name: s.name, surface: s.surface })));
  assert.deepEqual(a.ownSetups.map(s => s.name), ['Newer', 'Older']);
  assert.deepEqual(Object.keys(a.ownSetups[0]), ['name', 'surface', 'track', 'saved']);
  assert.equal(a.ownSetups[0].track, `${stage.location} ${stage.name}`);
  assert.equal(a.ownSetups[1].track, null, 'saved for no stage');
  assert.equal(a.ownSetups[0].surface, 'Gravel');
  // fix round 1: what a surface of null means
  assert.equal(a.units['ownSetups.surface'], 'the surface the setup is for: the one the save file names, else the first surface of the stage it was saved for; null: neither names one, and the tool setup then takes the car\'s ranges that hold on no particular surface (no surface\'s own range) and the car\'s first tyres');
  assert.match(a.ownSetups[0].saved, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.ok(a.ownSetups[0].saved > a.ownSetups[1].saved);
  assert.deepEqual(a.tyres.ofCar, d.compounds.map(c => c.id));
  assert.equal(a.tyres.namesInGame.TarmacSoft, ask(hostOf(), 'run_overview', { run: madeRun().name }).tyres.namesInGame.TarmacSoft);
  assert.match(a.next, /"setup".*every setting.*legal values/);
  for (const k of ['values', 'atRest', 'gearing']) assert.equal(a[k], undefined, k);
  // no save file, or one that cannot be read: the reason in the field, not an error
  assert.match(ask(hostOf([]), 'setup', { car: STRATOS }).ownSetups.notKnown, /save file was not found/);
  assert.match(ask(hostOf([], { save: new Uint8Array([1, 2, 3]) }), 'setup', { car: STRATOS }).ownSetups.notKnown, /could not be read/);
  // what needs a setup still says so
  refused(ask(hostOf([]), 'setup', { car: STRATOS, changes: { 'Suspensions.Front.SpringStiffness': 50000 } }), 'bad-request', 'changes without a setup',
    ['"changes"', '"setup"', 'Tarmac · Balanced']);
  assert.match(TOOLS.find(t => t.name === 'setup').description, /With a car alone/);
});

test('setup: changes with a whole setup checks every value at once, in any order', () => {
  const host = hostOf([]);
  const d = cars[STRATOS].data, gravel = d.setups.find(s => s.name === 'Gravel · Balanced');
  const whole = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', changes: gravel.values });
  assert.equal(whole.changed.everyValueLegal, true);
  assert.equal(whole.changed.notLegal, undefined);
  const tarmac = d.setups.find(s => s.name === 'Tarmac · Balanced').values;
  assert.deepEqual(whole.changed.values.map(v => v.id), d.params.map(p => p.id).filter(id => gravel.values[id] !== tarmac[id]), 'the differences, in the settings\' order');
  assert.ok(whole.changed.values.length < d.params.length);
  // two values the car does not take: both named, and said in one field
  const spring = d.params.find(p => p.id === 'Suspensions.Front.SpringStiffness'), camber = d.params.find(p => p.id.endsWith('Camber') && p.step);
  const wrong = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced',
    changes: { ...gravel.values, [spring.id]: spring.max + spring.step, [camber.id]: camber.min + camber.step / 3 } });
  assert.equal(wrong.changed.everyValueLegal, false);
  assert.deepEqual(wrong.changed.notLegal, [spring.id, camber.id].sort((a, b) => d.params.findIndex(p => p.id === a) - d.params.findIndex(p => p.id === b)));
  assert.deepEqual(wrong.changed.values.filter(v => v.legal === false).map(v => v.id).sort(), [spring.id, camber.id].sort());
  assert.ok(wrong.units.changed.includes('everyValueLegal'));
  // options not taken and unknown ids: every one named in one refusal
  const a = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced',
    changes: { ...gravel.values, 'Gearbox.GearboxMain.GearsSet': 'none', 'Brakes.Rear.Disc': 'none', 'Suspensions.Front.Nothing': 1 } });
  refused(a, 'bad-request', 'every wrong one', ['Gearbox.GearboxMain.GearsSet takes one of its options', 'Brakes.Rear.Disc takes one of its options',
    '"Suspensions.Front.Nothing"']);
  // a disc and the caliper that fits only that disc, in either order
  const disc = d.params.find(p => p.id === 'Brakes.Front.Disc'), caliper = d.params.find(p => p.id === 'Brakes.Front.Caliper');
  const base = d.setups.find(s => s.name === 'Tarmac · Balanced').values;
  const newDisc = disc.options.map(o => o.id).find(id => caliper.optionsBy[id].every(c => !caliper.optionsBy[base[disc.id]].some(x => x.id === c.id)));
  assert.ok(newDisc, 'a disc whose calipers all differ from the setup\'s disc\'s');
  const newCaliper = caliper.optionsBy[newDisc].at(-1).id;
  const one = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', changes: { [disc.id]: newDisc, [caliper.id]: newCaliper } });
  const other = ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', changes: { [caliper.id]: newCaliper, [disc.id]: newDisc } });
  assert.equal(one.error, undefined, JSON.stringify(one));
  assert.deepEqual(other, one);
  assert.equal(one.changed.values.find(v => v.id === caliper.id).to, newCaliper);
  // the caliper alone, with the disc as it is: still refused, saying so
  refused(ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', changes: { [caliper.id]: newCaliper } }), 'bad-request', 'caliper alone',
    [`(with ${disc.id} as it is)`]);
});

test('setup: a whole other setup as changes fits in one answer for every car', () => {
  const host = hostOf([]);
  for (const [slug, entry] of Object.entries(cars)) {
    const [first, ...rest] = entry.data.setups;
    for (const other of rest) {
      const a = ask(host, 'setup', { car: slug, setup: first.name, changes: other.values });
      assert.equal(a.error, undefined, `${slug} ${other.name}: ${a.message}`);
    }
  }
});

test('setup: every value of a car with many brake parts changed at once: answered, its values without their lists of options, said', () => {
  const host = hostOf([]), slug = 'lancia-delta-integrale-evoluzione-1992', s = cars[slug].data.setups[0];
  const plain = ask(host, 'setup', { car: slug, setup: s.name });
  assert.equal(plain.valuesCut, undefined);
  // every setting to another legal value, the brakes' parts planned with optionsBy
  const changes = {};
  for (const v of plain.values) {
    if (v.min !== undefined) changes[v.id] = v.value === v.max ? v.min : v.max;
    else {
      const legal = v.optionsBy ? v.optionsBy[changes[v.dependsOn] ?? s.values[v.dependsOn]] : v.options;
      changes[v.id] = legal.find(x => x !== v.value) ?? legal[0];
    }
  }
  const a = ask(host, 'setup', { car: slug, setup: s.name, changes });
  assert.equal(a.error, undefined, a.message);
  assert.equal(a.changed.everyValueLegal, true);
  assert.match(a.valuesCut, /without their options, optionsBy and optionLabels: the tool setup with the same setup and no changes gives them\.$/);
  for (const v of a.values) {
    for (const k of ['options', 'optionsBy', 'optionLabels']) assert.equal(v[k], undefined, `${v.id} ${k}`);
    if (v.min !== undefined) assert.ok(v.max !== undefined && v.step !== undefined, v.id);
  }
});

test('fix round 1: an own setup with no surface: null in the car\'s list, and the setup tool then works as its units say', () => {
  // the i20 Rally2: its springs have a range of their own on gravel
  const slug = 'hyundai-i20-rally2-2021', d = cars[slug].data, gravel = d.setups.find(x => x.surface === 'Gravel');
  const save = saveOf([{ slug, name: 'Bare', from: gravel.name, surface: '' }]);
  const host = hostOf([], { save });
  const list = ask(host, 'setup', { car: slug });
  assert.equal(list.ownSetups[0].surface, null);
  assert.match(list.units['ownSetups.surface'], /null: neither names one/);
  const a = ask(host, 'setup', { car: slug, setup: 'Bare' });
  assert.equal(a.setup.surface, null);
  assert.equal(a.setup.tyresForSurface, d.compounds[0].id, 'the car\'s first tyres');
  // the ranges of no particular surface: the springs' base range, not gravel's
  const p = d.params.find(x => x.id === 'Suspensions.Front.SpringStiffness');
  assert.ok(p.bySurface.Gravel.min !== p.min);
  const v = a.values.find(x => x.id === p.id);
  assert.deepEqual([v.min, v.max], [p.min, p.max]);
});
