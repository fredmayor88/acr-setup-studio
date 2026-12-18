// Opening a saved run for the analysis (js/analysis/run.js): the run file's bytes and the car data in, the run
// with its car, its setup, the setup check, the stage's start and finish and the reasons why something is not known out.
// On the made-up run of testlib/analysisRun.js and on recordings of the game (test/fixtures), saved as run files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { carOf, openRun } from '../js/analysis/run.js';
import { rodOf } from '../js/setups/given.js';
import { answer } from '../js/analysis/tools.js';
import { AnalysisError, ERROR_CODES, pastTheLinks } from '../js/analysis/errors.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { decodeRun, encodeRun } from '../js/setups/runfile.js';
import { columns, FIELDS, stageResult } from '../js/setups/telemetry.js';

const carData = allCarData();
// the run, and the run file's whole columns as `file` (the run holds the stage's records alone)
const open = (made, more = {}) => Object.assign(openRun({ name: made.name, bytes: made.bytes, carData, setups: {}, ...more }), { file: decodeRun(made.bytes).cols });
const throwsCode = (fn, code, what) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, what);
  assert.ok(typeof e.message === 'string' && e.message.length > 20, `${what}: a sentence`);
  return true;
});
/** A sentence for an AI program: plain, ends with a full stop, no path, no "average", never "drive" for the run. */
function plain(s, what) {
  assert.equal(typeof s, 'string', what);
  assert.match(s, /^[A-Z"].*\.$/s, `${what}: a sentence: ${s}`);
  assert.doesNotMatch(s, /[\\/][A-Za-z]|:\\|average|\bdrive\b|undefined|null|NaN|\[object/i, `${what}: ${s}`);
}
const STRATOS = 'lancia-stratos';
const stratos = carData[STRATOS].data;
const def = (data, name) => data.setups.find(s => s.name === name);
const tarmac = def(stratos, 'Tarmac · Balanced'), gravel = def(stratos, 'Gravel · Balanced');

test('the error codes, and an AnalysisError carries its code and its sentence', () => {
  assert.deepEqual([...ERROR_CODES], ['not-a-run', 'unknown-run', 'unknown-car', 'ambiguous-car', 'unknown-setup', 'bad-request', 'not-known',
    // save_setup's
    'not-legal', 'name-taken', 'no-save', 'cannot-save', 'game-running', 'changed', 'not-a-setups-save', 'save-failed', 'call-ended']);
  const e = new AnalysisError('not-known', 'Not known.');
  assert.ok(e instanceof Error);
  assert.equal(e.name, 'AnalysisError');
  assert.equal(e.code, 'not-known');
  assert.equal(e.message, 'Not known.');
  assert.throws(() => new AnalysisError('nope', 'x'), TypeError);
});

test('a run with everything: its car, the setup of its file checked and used, the stage from its start to its finish, nothing missing', () => {
  const made = madeRun();
  const run = open(made);
  assert.equal(run.name, made.name);
  assert.equal(run.carModel, 'Lancia Stratos HF');
  assert.equal(run.slug, STRATOS);
  assert.equal(run.track, made.track);
  assert.equal(run.started.getTime(), made.started.getTime());
  // the stage: from the record before the clock's first step to the first record of the final time
  assert.equal(run.stageMs, made.known.stage.ms);
  assert.equal(run.fileFrom, made.known.stage.from);
  assert.equal(run.fileTo, made.known.stage.to);
  // the run holds the stage's records alone, as the file holds them
  const K = made.known.stage;
  assert.deepEqual([run.from, run.to, run.cols.n], [0, K.to - K.from, K.to - K.from + 1]);
  assert.deepEqual([...run.cols.speedKmh.slice(0, 50)], [...made.cols.speedKmh.slice(K.from, K.from + 50)]);
  assert.deepEqual([...run.cols.wheelLoad.slice(-8)], [...made.cols.wheelLoad.slice(K.to * 4 - 4, K.to * 4 + 4)]);
  assert.equal(run.cols.t[0], made.cols.t[K.from]);
  const late = run.cols.t[run.from] - made.known.stage.start;
  assert.ok(late >= 0 && late < 0.01, `the start within one step of the clock (10 ms): ${late}`);
  assert.ok(made.cols.speedKmh[K.from - 5] === 0 && run.cols.speedKmh[run.from] < 1, 'from standing');
  assert.ok(Math.abs(run.cols.t[run.to] - run.cols.t[run.from] - made.known.stage.ms / 1000) < 0.02);
  // the file's setup, made a setup of the car as the page makes it, checked against the run and used
  assert.equal(run.setupSource, 'file');
  assert.equal(run.setup.name, tarmac.name);
  assert.equal(run.setup.surface, 'Tarmac');
  assert.equal(run.setup.compound, 'TarmacSoft');
  assert.deepEqual(run.setup.values, tarmac.values);
  assert.equal(run.check.state, 'fits');
  assert.equal(run.check.bias, 'fits');
  assert.equal(run.check.held, 0);
  // the model's input and the replay, from the car the page works with (ride height per lane included)
  assert.equal(run.given.car, run.car.game);
  assert.equal(run.given.axles, run.car.axles);
  assert.ok(run.car.game.rideRef && run.car.game.rideLanes, 'the car as the page prepares it');
  assert.equal(run.car.data, stratos);
  assert.equal(run.given.frontBias, 0.53);
  assert.equal(run.replay.n, run.cols.n);
  for (const need of ['tyres', 'model', 'car', 'stage']) {
    assert.equal(run.why(need), null, need);
    run.need(need); // does not throw
  }
  throwsCode(() => run.why('weather'), 'bad-request', 'an unknown need');
});

test('the car data handed in is not changed; the car is prepared once for all runs of it', () => {
  const fresh = { [STRATOS]: JSON.parse(JSON.stringify(carData[STRATOS])) };
  const before = JSON.stringify(fresh);
  const a = openRun({ name: 'a', bytes: madeRun().bytes, carData: fresh, setups: {} });
  const b = openRun({ name: 'b', bytes: madeRun({ setup: gravel.name, driven: gravel.name }).bytes, carData: fresh, setups: {} });
  assert.equal(JSON.stringify(fresh), before);
  assert.equal(a.car.game, b.car.game);
  assert.equal(a.car.axles, b.car.axles);
  assert.equal(b.check.state, 'fits');
});

test('the check and the replay are worked out on first use, once, and kept apart from memo; memo keeps any value of another module', () => {
  const run = open(madeRun());
  // Memo's keys are the other modules' own; no key of memo reaches the check or the replay
  assert.equal(run.memo('check', () => 'first'), 'first');
  assert.equal(run.memo('replay', () => 'second'), 'second');
  assert.equal(run.check.state, 'fits');
  assert.equal(run.replay.n, run.cols.n);
  const other = open(madeRun());
  const replay = other.replay, check = other.check;
  assert.equal(other.replay, replay, 'the same object, not worked out again');
  assert.equal(other.check, check, 'the same object, not worked out again');
  let calls = 0;
  const f = r => { calls++; assert.equal(r, other, 'the run is handed in'); return 7; };
  assert.equal(other.memo('corners', f), 7);
  assert.equal(other.memo('corners', f), 7);
  assert.equal(calls, 1);
  // a value that fails is not kept: the next call tries again
  assert.throws(() => other.memo('bad', () => { throw new Error('x'); }));
  assert.equal(other.memo('bad', () => 3), 3);
});

test('an old run saved before the tyre values were kept: why(\'tyres\') says so; the rest works', () => {
  const run = open(madeRun({ tyres: false }));
  for (const c of ['fx', 'fy', 'slipRatio', 'slipAngle', 'brakeBias']) assert.equal(run.cols[c], undefined, c);
  const why = run.why('tyres');
  plain(why, 'tyres');
  assert.match(why, /force along the wheel/);
  assert.match(why, /not known/);
  throwsCode(() => run.need('tyres'), 'not-known', 'need tyres');
  assert.equal(run.why('model'), null);
  assert.equal(run.setupSource, 'file');
  assert.equal(run.check.state, 'fits');
  assert.equal(run.check.bias, null, 'no recorded bias: no bias check');
});

test('no setup in the file: the recorded values are there, why(\'model\') says how to name one, no setup is chosen', () => {
  const made = madeRun({ setup: null });
  const run = open(made);
  assert.equal(run.setup, null);
  assert.equal(run.setupSource, null);
  assert.equal(run.given, null);
  assert.equal(run.check, null);
  assert.equal(run.replay, null);
  assert.equal(run.slug, STRATOS);
  assert.equal(run.why('car'), null);
  assert.deepEqual([...run.file.speedKmh], [...made.cols.speedKmh]);
  const why = run.why('model');
  plain(why, 'model');
  assert.match(why, /holds no setup/);
  assert.match(why, /setup argument/);
  assert.ok(why.includes('Tarmac · Balanced') && why.includes('Gravel · Balanced'), 'names the default setups');
  throwsCode(() => run.need('model'), 'not-known', 'need model');
  assert.equal(run.why('tyres'), null);
});

test('a file setup that fails the suspension check counts as no setup; the check says why', () => {
  // driven on the tarmac default, saved with the gravel default
  const run = open(madeRun({ setup: gravel.name, driven: tarmac.name }));
  assert.equal(run.check.state, 'off');
  assert.equal(run.setup, null);
  assert.equal(run.setupSource, null);
  assert.equal(run.given, null);
  assert.equal(run.replay, null);
  const why = run.why('model');
  plain(why, 'model');
  assert.match(why, /"Gravel · Balanced"/);
  assert.match(why, /most likely not the setup that was driven/);
  assert.match(why, /% of the records a wheel is past the travel/, 'refused for the travel');
  throwsCode(() => run.need('model'), 'not-known', 'need model');
  // a softer front spring in the file than the one driven: refused at the standstill
  const soft = open(madeRun({ setup: { ...tarmac, values: { ...tarmac.values, 'Suspensions.Front.SpringStiffness': 50000 } }, driven: tarmac.name }));
  assert.equal(soft.check.state, 'off');
  assert.equal(soft.check.held, 0);
  assert.equal(soft.setup, null);
  assert.match(soft.why('model'), new RegExp(`at a standstill \\(${soft.check.mm} mm apart\\)`));
  // only the brake bias off: the springs fit, the setup is used, the check says it
  const bias = open(madeRun({ setup: { ...tarmac, values: { ...tarmac.values, 'Brakes.BrakesMain.FrontBias': 0.6 } }, driven: tarmac.name }));
  assert.equal(bias.check.state, 'fits');
  assert.equal(bias.check.bias, 'off');
  assert.equal(bias.setupSource, 'file');
  assert.equal(bias.why('model'), null);
});

// ------------------------------------------------------------------ a file setup the car does not take as it is

test('a file setup with values the car does not accept as they are is refused, never filled in: why(\'model\') names the settings', () => {
  const S = 'Suspensions.Front.SpringStiffness', B = 'Brakes.BrakesMain.FrontBias';
  const refused = (setup, what) => {
    const run = open(madeRun({ setup, driven: tarmac.name }));
    assert.equal(run.slug, STRATOS, what);
    assert.deepEqual([run.setup, run.setupSource, run.given, run.check, run.replay], [null, null, null, null, null], what);
    const why = run.why('model');
    plain(why, what);
    assert.match(why, /"Tarmac · Balanced"/, what);
    assert.match(why, /setup argument/, what);
    throwsCode(() => run.need('model'), 'not-known', what);
    return why;
  };
  // outside the range (35000 to 80000 N/m), and a brake bias of 9
  const out = refused({ ...tarmac, values: { ...tarmac.values, [S]: 400000, [B]: 9 } }, 'out of range');
  assert.ok(out.includes(`${S} 400000`) && out.includes(`${B} 9`), out);
  // a setting the car has that the file lacks (an older page), and one the car does not have
  const { [S]: _, ...lacking } = tarmac.values;
  // A setting the file lacks is said apart from the values the car does not take
  const older = refused({ ...tarmac, values: lacking }, 'missing');
  assert.match(older, new RegExp(`^This run was saved without the setting ${S}, which the lancia-stratos has now, so`));
  assert.doesNotMatch(older, /does not take|\(missing\)/);
  const both = refused({ ...tarmac, values: { ...lacking, [B]: 9 } }, 'missing and out of range');
  assert.ok(both.includes(`does not take as they are: ${B} 9.`) && both.includes(`saved without the setting ${S}, which`), both);
  assert.match(refused({ ...tarmac, values: { ...tarmac.values, 'Wings.Rear.Angle': 3 } }, 'unknown'), /Wings\.Rear\.Angle \(not a setting of this car\)/);
  // tyres the car does not have
  assert.match(refused({ ...tarmac, values: { ...tarmac.values }, compound: 'NoSuchTyre' }, 'tyres'), /tyres NoSuchTyre/);
  // at most five named, then how many more
  const many = Object.fromEntries(Object.entries(tarmac.values).slice(8));
  const n = Object.keys(tarmac.values).length - Object.keys(many).length;
  assert.match(refused({ ...tarmac, values: many }, 'many'), new RegExp(`saved without the settings .* and ${n - 5} more, which`));
  // a value between two steps is changed by the page's check: refused too
  const step = refused({ ...tarmac, values: { ...tarmac.values, [B]: 0.5312 } }, 'between steps');
  assert.ok(step.includes(`${B} 0.5312`), step);
});

test('a car named whose own setups do not fit the file\'s, while the other car of that name does: bad-request naming that car', () => {
  const S4 = 'lancia-delta-s4-1986', EVO2 = 'lancia-delta-s4-evo2-italtecnica-2021';
  const made = madeRun({ slug: EVO2 });
  throwsCode(() => open(made, { carSlug: S4 }), 'bad-request', 'the other Delta S4');
  try { open(made, { carSlug: S4 }); } catch (e) { plain(e.message, 'other car'); assert.ok(e.message.includes(EVO2), e.message); }
  assert.equal(open(made, { carSlug: EVO2 }).setupSource, 'file');
  // a setup named with the car: the file's setup does not matter
  assert.equal(open(made, { carSlug: S4, setupName: 'Tarmac · Balanced' }).setupSource, 'named');
});

test('a named setup is used and checked: a default setup, one of the player\'s own; a name the car does not have', () => {
  const made = madeRun({ setup: gravel.name, driven: tarmac.name });
  const named = open(made, { setupName: tarmac.name });
  assert.equal(named.setupSource, 'named');
  assert.equal(named.setup.name, tarmac.name);
  assert.equal(named.setup.compound, 'TarmacSoft');
  assert.deepEqual(named.setup.values, tarmac.values);
  assert.equal(named.check.state, 'fits');
  assert.equal(named.why('model'), null);
  // a named setup that does not fit is still the one used (it was asked for); its check says so
  const wrong = open(madeRun(), { setupName: gravel.name });
  assert.equal(wrong.setupSource, 'named');
  assert.equal(wrong.setup.name, gravel.name);
  assert.equal(wrong.check.state, 'off');
  assert.equal(wrong.why('model'), null);
  assert.ok(wrong.replay, 'the model works on it');
  // one of the player's own setups (savefile.js carSetups' entries): its values over the default of its surface
  const own = { name: 'My tarmac', surface: 'Tarmac', track: 'x', version: '0.7.0.1', time: new Date(Date.UTC(2026, 11, 1)), index: 0,
    raw: Object.fromEntries(stratos.params.flatMap(p => p.corners.map(c => [c, p.kind === 'option' ? `(${p.wrap}:${tarmac.values[p.id]})` : String(tarmac.values[p.id])]))) };
  const older = { ...own, time: new Date(Date.UTC(2026, 10, 1)), raw: {} };
  const mine = open(made, { setupName: 'My tarmac', setups: { [STRATOS]: [older, own] } });
  assert.equal(mine.setupSource, 'named');
  assert.equal(mine.setup.name, 'My tarmac');
  assert.equal(mine.setup.surface, 'Tarmac');
  assert.equal(mine.setup.compound, 'TarmacSoft');
  assert.deepEqual(mine.setup.values, tarmac.values, 'the newest of that name');
  assert.equal(mine.check.state, 'fits');
  // a name the car does not have: the default setups and the player's own are named
  throwsCode(() => open(made, { setupName: 'Nope', setups: { [STRATOS]: [own] } }), 'unknown-setup', 'unknown setup');
  try { open(made, { setupName: 'Nope', setups: { [STRATOS]: [own] } }); } catch (e) {
    plain(e.message, 'unknown setup');
    assert.ok(e.message.includes('"Nope"') && e.message.includes('Tarmac · Balanced') && e.message.includes('My tarmac'), e.message);
  }
  throwsCode(() => open(made, { setupName: 7 }), 'bad-request', 'a setup name that is not a text');
});

test('an unknown car: the recorded values are there, the car and the model are not known, and a car or a setup asked for says so', () => {
  const made = madeRun({ carModel: 'Lancia Rally 999' });
  const run = open(made);
  assert.equal(run.slug, null);
  assert.equal(run.car, null);
  assert.equal(run.setup, null);
  assert.equal(run.setupSource, null);
  assert.equal(run.given, null);
  assert.equal(run.check, null);
  assert.equal(run.replay, null);
  assert.deepEqual([...run.file.speedKmh], [...made.cols.speedKmh]);
  const why = run.why('car');
  plain(why, 'car');
  assert.match(why, /"Lancia Rally 999"/);
  assert.match(why, /does not know/);
  assert.equal(run.why('model'), why);
  assert.equal(run.why('tyres'), null);
  assert.equal(run.why('stage'), null);
  throwsCode(() => run.need('car'), 'unknown-car', 'need car');
  throwsCode(() => run.need('model'), 'unknown-car', 'need model');
  throwsCode(() => open(made, { setupName: tarmac.name }), 'unknown-car', 'a setup of an unknown car');
  // a car named that the app does not have, or one of another name than the run's
  throwsCode(() => open(madeRun(), { carSlug: 'no-such-car' }), 'unknown-car', 'an unknown slug');
  throwsCode(() => open(madeRun(), { carSlug: 'mini-cooper-s-1964' }), 'bad-request', 'another car than the run\'s');
});

test('both Delta S4s send the same car name: the setup\'s values tell them apart; when they do not, ambiguous-car until the car is named', () => {
  const S4 = 'lancia-delta-s4-1986', EVO2 = 'lancia-delta-s4-evo2-italtecnica-2021';
  assert.equal(carData[S4].game.car.replay.carModel, carData[EVO2].game.car.replay.carModel);
  for (const slug of [S4, EVO2]) {
    const run = open(madeRun({ slug }));
    assert.equal(run.carModel, 'Lancia Delta S4');
    assert.equal(run.slug, slug, 'the default setup\'s gear set and discs are this car\'s own');
    assert.equal(run.why('car'), null);
    assert.equal(run.setupSource, 'file');
    assert.equal(run.check.state, 'fits', slug);
  }
  // a setup whose values both cars accept, and no setup: not decided
  const tarmacS4 = def(carData[S4].data, 'Tarmac · Balanced');
  const shared = { name: 'Springs only', surface: 'Tarmac', compound: 'TarmacSoft',
    values: { 'Suspensions.Front.SpringStiffness': tarmacS4.values['Suspensions.Front.SpringStiffness'] } };
  for (const made of [madeRun({ slug: S4, setup: shared, driven: tarmacS4.name }), madeRun({ slug: S4, setup: null })]) {
    const run = open(made);
    assert.equal(run.slug, null);
    assert.equal(run.car, null);
    assert.equal(run.setup, null);
    const why = run.why('car');
    plain(why, 'car');
    assert.ok(why.includes(S4) && why.includes(EVO2) && /car argument/.test(why), why);
    assert.equal(run.why('model'), why);
    throwsCode(() => run.need('model'), 'ambiguous-car', 'need model');
    throwsCode(() => open(made, { setupName: tarmacS4.name }), 'ambiguous-car', 'a setup before the car is named');
    // the car named: that car
    const named = open(made, { carSlug: S4, setupName: tarmacS4.name });
    assert.equal(named.slug, S4);
    assert.equal(named.check.state, 'fits');
    assert.equal(open(made, { carSlug: EVO2 }).slug, EVO2);
  }
});

test('only a run file\'s own error means a damaged file: another error while reading it (out of memory) goes on unchanged', () => {
  const good = madeRun().bytes;
  class Starved extends Uint8Array { subarray() { throw new RangeError('Array buffer allocation failed'); } }
  const bytes = new Starved(good.length);
  bytes.set(good);
  assert.throws(() => openRun({ name: 'big.acrdrive', bytes, carData, setups: {} }),
    e => e instanceof RangeError && !(e instanceof AnalysisError) && e.message === 'Array buffer allocation failed');
  // through the tools: the app's internal error, with the real reason in its log, never "damaged"
  const logs = [];
  const host = { runs: () => [{ name: 'big.acrdrive', size: bytes.length, modified: 0 }], runBytes: () => bytes, cars: () => Object.keys(carData),
    carData: slug => carData[slug] ?? null, setups: () => null, saveBytes: () => null, log: text => logs.push(text) };
  const a = JSON.parse(answer('run_overview', JSON.stringify({ run: 'big.acrdrive' }), host));
  assert.equal(a.error, 'internal', JSON.stringify(a));
  assert.ok(logs.some(l => l.includes('Array buffer allocation failed')), logs.join('\n'));
});

test('a damaged file, a file of a newer version, no bytes: a plain sentence and its code, never a crash', () => {
  const good = madeRun().bytes;
  const cases = [
    ['too short', good.slice(0, 10), 'not-a-run'],
    ['cut in the middle', good.slice(0, good.length >> 1), 'not-a-run'],
    ['not a run file', new TextEncoder().encode('PK\u0003\u0004 some zip file that is long enough'), 'not-a-run'],
    ['empty', new Uint8Array(0), 'not-a-run'],
    ['header too long', (() => { const b = good.slice(); new DataView(b.buffer).setUint32(8, 0xfffffff0, true); return b; })(), 'not-a-run'],
    ['an ArrayBuffer', good.slice().buffer, null],
  ];
  for (const [what, bytes, code] of cases) {
    if (!code) { assert.equal(openRun({ name: 'x.acrdrive', bytes, carData, setups: {} }).slug, STRATOS, what); continue; }
    throwsCode(() => openRun({ name: 'x.acrdrive', bytes, carData, setups: {} }), code, what);
  }
  try { openRun({ name: 'broken.acrdrive', bytes: good.slice(0, 100), carData, setups: {} }); } catch (e) {
    plain(e.message, 'damaged');
    assert.match(e.message, /"broken\.acrdrive"/);
  }
  // saved by a newer version of the page
  const newer = good.slice(), H = new DataView(newer.buffer).getUint32(8, true);
  const head = new TextDecoder().decode(newer.subarray(12, 12 + H)).replace('"version":1', '"version":9');
  newer.set(new TextEncoder().encode(head), 12);
  throwsCode(() => openRun({ name: 'n.acrdrive', bytes: newer, carData, setups: {} }), 'not-a-run', 'newer');
  try { openRun({ name: 'n.acrdrive', bytes: newer, carData, setups: {} }); } catch (e) { assert.match(e.message, /newer version/); }
  for (const bytes of [null, undefined]) throwsCode(() => openRun({ name: 'gone.acrdrive', bytes, carData, setups: {} }), 'unknown-run', 'no bytes');
  throwsCode(() => openRun({ name: 'x', bytes: 'text', carData, setups: {} }), 'bad-request', 'not bytes');
});

test('without the stage clock, or without its finish, from..to is the whole run (from its first record to its last) and why(\'stage\') says so', () => {
  const none = open(madeRun({ stage: false }));
  assert.equal(none.file.stageMs, undefined);
  assert.equal(none.fileFrom, 0);
  assert.equal(none.fileTo, none.file.n - 1);
  assert.equal(none.stageMs, null);
  plain(none.why('stage'), 'stage');
  assert.match(none.why('stage'), /stage clock/);
  assert.match(none.why('stage'), /whole run/);
  throwsCode(() => none.need('stage'), 'not-known', 'need stage');
  const made = madeRun({ finish: false });
  const open1 = open(made);
  assert.equal(open1.fileFrom, made.known.stage.from, 'the start is known');
  // To the first record of the clock's last time (the run's last records may share it)
  assert.equal(open1.fileTo, lastTime(open1.file));
  assert.ok(open1.file.n - 1 - open1.fileTo < 0.01 / made.known.step + 1);
  assert.equal(open1.stageMs, null);
  plain(open1.why('stage'), 'no finish');
  assert.match(open1.why('stage'), /finish/);
  assert.doesNotMatch(open1.why('stage'), /start/);
});

// ------------------------------------------------------------------ the stage's attempts

/** The made-up run with another stage clock: clock(i, t, was) gives each record's stageMs (was: the made-up one). */
function withClock(clock, opts = {}) {
  const made = madeRun(opts);
  const cols = { ...made.cols, stageMs: Int32Array.from(made.cols.stageMs, (was, i) => clock(i, made.cols.t[i], was)) };
  return { name: 'clock.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}
/** The first record of the clock's last time. */
function lastTime(cols) {
  const S = cols.stageMs;
  let i = cols.n - 1;
  while (i > 0 && S[i - 1] === S[cols.n - 1]) i--;
  return i;
}
const ms10 = t => Math.floor(t * 100 + 1e-9) * 10;
const END = madeRun().cols.t[madeRun().cols.n - 1];

test('the clock cut into attempts at each drop; the stage is the last finished attempt, from its last 0 to the first record of its final time', () => {
  const K = madeRun().known.stage;
  // one aborted attempt (0.2 to 1.2 s), then the wait at the start
  const one = open(withClock((i, t, was) => (t >= 0.2 && t < 1.2 ? ms10(t - 0.2) : was)));
  assert.deepEqual([one.fileFrom, one.fileTo, one.stageMs, one.why('stage')], [K.from, K.to, K.ms, null]);
  plain(one.stageNote, 'two attempts');
  assert.match(one.stageNote, /2 attempts/);
  assert.match(one.stageNote, /attempt 2 counts/);
  // two of them
  const two = open(withClock((i, t, was) => (t >= 0.2 && t < 0.8 ? ms10(t - 0.2) : t >= 1 && t < 1.6 ? ms10(t - 1) : was)));
  assert.deepEqual([two.fileFrom, two.fileTo, two.stageMs, two.why('stage')], [K.from, K.to, K.ms, null]);
  assert.match(two.stageNote, /3 attempts/);
  assert.match(two.stageNote, /attempt 3 counts/);
  // the stage driven to its finish, then an attempt and the clock at 0: the stage, its time, and a note
  const after = open(withClock((i, t, was) => (t >= 20.6 && t < 21.6 ? ms10(t - 20.6) : t >= 21.6 ? 0 : was)));
  assert.deepEqual([after.fileFrom, after.fileTo, after.stageMs, after.why('stage')], [K.from, K.to, K.ms, null]);
  assert.match(after.stageNote, /2 attempts/);
  assert.match(after.stageNote, /attempt 1 counts/);
  plain(after.stageNote, 'after');
  // a pause of 5 s inside the stage: the clock stands, then goes on; one attempt
  const pause = open(withClock((i, t, was) => (t >= 8 && t < 13 ? ms10(6) : t >= 13 ? was - 5000 : was)));
  assert.deepEqual([pause.fileFrom, pause.fileTo, pause.stageMs, pause.why('stage'), pause.stageNote], [K.from, K.to, K.ms - 5000, null, null]);
  // the made-up run itself: one attempt, nothing said
  assert.equal(open(madeRun()).stageNote, null);
});

test('a time that stands still is no attempt: a time left from the run before, alone or before an attempt; a clock that never rises', () => {
  const K = madeRun().known.stage;
  // 48367 ms from the run before, held 6 s, then 0, then an attempt of 3 s up to the run's end: that attempt
  const stale = withClock((i, t) => (t < 6 ? 48367 : t < END - 3 ? 0 : ms10(t - (END - 3))));
  const s = open(stale);
  const S = s.file.stageMs, start = S.findIndex(v => v > 0 && v < 48367) - 1;
  assert.equal(S[start], 0);
  assert.deepEqual([s.fileFrom, s.fileTo, s.stageMs], [start, lastTime(s.file), null]);
  assert.match(s.why('stage'), /finish/);
  assert.doesNotMatch(s.why('stage'), /start/);
  assert.equal(s.stageNote, null, 'one attempt');
  // the same left-over time on the first 17 records before the stage without a finish
  const first = open(withClock((i, t, was) => (i < 17 ? 48367 : was), { finish: false }));
  assert.deepEqual([first.fileFrom, first.fileTo, first.stageMs, first.stageNote], [K.from, lastTime(first.file), null, null]);
  assert.doesNotMatch(first.why('stage'), /start/);
  // a left-over time alone, and a clock at 0 throughout: the clock never runs, the whole run counts
  for (const [what, clock] of [['left-over time alone', (i, t) => (t < 6 ? 48367 : 0)], ['0 throughout', () => 0], ['one time throughout', () => 5000]]) {
    const r = open(withClock(clock));
    assert.deepEqual([r.fileFrom, r.fileTo, r.stageMs, r.stageNote], [0, r.file.n - 1, null, null], what);
    plain(r.why('stage'), what);
    assert.match(r.why('stage'), /never r/, what);
  }
});

test('an attempt starts at its last 0; one that begins above 0 (the clock already running, back from a higher time, after -1) has no start in the run', () => {
  const K = madeRun().known.stage;
  // a higher time running into the stage, back to 10 ms without a 0: two attempts, the stage's start not in the run
  const drop = open(withClock((i, t, was) => (t < K.start + 0.01 ? 30000 + ms10(t) : was)));
  const first = drop.file.stageMs.findIndex(v => v < 30000);
  assert.deepEqual([drop.fileFrom, drop.fileTo, drop.stageMs], [first, K.to, K.ms]);
  assert.match(drop.why('stage'), /start/);
  assert.doesNotMatch(drop.why('stage'), /finish/);
  assert.match(drop.stageNote, /2 attempts/);
  // the clock already running at the first record
  const running = open(withClock((i, t, was) => (t < K.start + 0.01 ? 5000 + ms10(t) : was + 7010)));
  assert.deepEqual([running.fileFrom, running.fileTo, running.stageMs, running.stageNote], [0, K.to, K.ms + 7010, null]);
  plain(running.why('stage'), 'no start');
  assert.match(running.why('stage'), /start/);
  // -1 (no time shown) before the 0 at the start: as before
  const unknown = open(withClock((i, t, was) => (t < 1 ? -1 : was)));
  assert.deepEqual([unknown.fileFrom, unknown.fileTo, unknown.stageMs, unknown.why('stage')], [K.from, K.to, K.ms, null]);
  // -1 right up to the clock's first step
  const late = open(withClock((i, t, was) => (was === 0 && t < K.start + 0.01 ? -1 : was)));
  assert.equal(late.fileFrom, K.from + 1);
  assert.match(late.why('stage'), /start/);
});

test('a short piece of -1 (up to 0.1 s) inside the stage, the clock going on from where it was or higher, does not cut it; a longer one, or one the clock drops after, does', () => {
  const K = madeRun().known.stage;
  const hole = (at, long) => (i, t, was) => (t >= at && t < at + long - 1e-9 ? -1 : was);
  // one record of -1, and 0.1 s of it, in the middle of the stage: one attempt, as without them
  for (const [what, clock] of [['one record', (i, t, was) => (i === Math.round(10 / 0.003) ? -1 : was)], ['0.05 s', hole(10, 0.05)], ['0.1 s', hole(10, 0.1)],
    ['0.1 s while the clock stands at the finish', hole(K.finish + 0.5, 0.1)]]) {
    const r = open(withClock(clock));
    assert.deepEqual([r.fileFrom, r.fileTo, r.stageMs, r.why('stage'), r.stageNote], [K.from, K.to, K.ms, null, null], what);
  }
  // -1 at the clock's 0 before the start (no time shown, then 0 again): as before
  const before = open(withClock(hole(1, 0.05)));
  assert.deepEqual([before.fileFrom, before.fileTo, before.stageMs, before.stageNote], [K.from, K.to, K.ms, null]);
  // 0.2 s of -1: two attempts, the stage's first part lost
  const long = open(withClock(hole(10, 0.2)));
  assert.equal(long.fileTo, K.to);
  assert.ok(long.fileFrom > Math.round(10 / 0.003), 'the second attempt counts');
  assert.match(long.stageNote, /2 attempts/);
  // a short -1, then a smaller time than before it: cut there
  const back = open(withClock((i, t, was) => (t >= 10 && t < 10.05 ? -1 : t >= 10.05 ? was - 3000 : was)));
  assert.match(back.stageNote, /2 attempts/);
});

test('a clock that stands inside a run is a finish only when the car drives on through it: a pause before a restart is none', () => {
  const K = madeRun().known.stage;
  // an attempt from 17 s; its clock stands 1.2 s from 20.8 s, the car standing still since 20.677 s (a pause); then 0
  // and a restart up to the run's end
  const pause = open(withClock((i, t) => (t < 17 ? 0 : t < 20.8 ? ms10(t - 17) : t < 22 ? ms10(3.8) : t < 22.2 ? 0 : ms10(t - 22.2))));
  const S = pause.file.stageMs, start = S.findIndex(v => v > 0) - 1, stood = S.indexOf(ms10(3.8));
  assert.equal(pause.file.speedKmh[stood], 0, 'the car stands');
  assert.deepEqual([pause.fileFrom, pause.fileTo, pause.stageMs], [start, stood, null], 'not a finish: no stage time');
  const why = pause.why('stage');
  plain(why, 'pause');
  assert.match(why, /finish/);
  assert.match(why, /pause/);
  assert.match(pause.stageNote, /2 attempts/);
  assert.match(pause.stageNote, /attempt 1 counts, the one on which the clock got furthest/);
  assert.doesNotMatch(pause.stageNote, /reaches the finish \(/);
  // the finish driven through (36 km/h, the car rolls on 15 m while the clock stands 2.4 s), then a restart: finished
  const after = open(withClock((i, t, was) => (t >= 20.6 && t < 21.6 ? ms10(t - 20.6) : t >= 21.6 ? 0 : was)));
  assert.ok(after.file.speedKmh[K.to] > 20);
  assert.deepEqual([after.fileFrom, after.fileTo, after.stageMs, after.why('stage')], [K.from, K.to, K.ms, null]);
  assert.match(after.stageNote, /attempt 1 counts, the last one that reaches the finish \(the one after it does not\)/);
  // two finished attempts: one stood 1.5 s at 43 km/h and up (5 to 6.5 s), then 0 and the second to the made-up finish
  const two = open(withClock((i, t, was) => (t < 2 ? 0 : t < 5 ? ms10(t - 2) : t < 6.5 ? 3000 : t < 7 ? 0 : t < K.finish ? ms10(t - 7) : ms10(K.finish - 7))));
  const T = two.file.stageMs, second = T.findIndex((v, i) => i > 0 && v > 0 && T[i - 1] === 0 && two.file.t[i] > 6.5) - 1;
  assert.deepEqual([two.fileFrom, two.fileTo, two.stageMs, two.why('stage')], [second, T.indexOf(ms10(K.finish - 7)), ms10(K.finish - 7), null]);
  assert.match(two.stageNote, /2 attempts/);
  assert.match(two.stageNote, /attempt 2 counts, the last one, which reaches the finish/);
  // the first alone (the second cut off at its start): it is the stage, finished, though the run goes on after it
  const first = open(withClock((i, t) => (t < 2 ? 0 : t < 5 ? ms10(t - 2) : t < 6.5 ? 3000 : t < 7 ? 0 : t < 7.5 ? ms10(t - 7) : 0)));
  assert.deepEqual([first.fileFrom, first.stageMs, first.why('stage')], [K.from, 3000, null]);
});

test('a clock that stands while the speed shows 72 km/h but the car does not move is a pause, not a finish', () => {
  const K = madeRun().known.stage;
  // as "the first alone" above (the clock stands 1.5 s from 5 s, then a restart cut off), with the speed frozen at 72 km/h
  // and the contact points standing still while the clock stands
  const made = madeRun(), cols = { ...made.cols };
  for (const k of ['stageMs', 'speedKmh', 'tyreContactPoint']) cols[k] = cols[k].slice();
  const i5 = made.cols.t.findIndex(t => t >= 5 - 1e-9);
  for (let i = 0; i < cols.n; i++) {
    const t = cols.t[i];
    cols.stageMs[i] = t < 2 ? 0 : t < 5 ? ms10(t - 2) : t < 6.5 ? 3000 : t < 7 ? 0 : t < 7.5 ? ms10(t - 7) : 0;
    if (t >= 5 && t < 6.5) { cols.speedKmh[i] = 72; cols.tyreContactPoint.copyWithin(i * 12, i5 * 12, i5 * 12 + 12); }
  }
  const frozen = open({ name: 'frozen.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  assert.equal(frozen.fileFrom, K.from);
  assert.equal(frozen.stageMs, null, 'not a finish');
  assert.match(frozen.why('stage'), /pause/);
});

test('the finish check reads the place guarded against a contact point at 0, 0, 0', () => {
  // as the frozen case above (the clock stands 1.5 s from 5 s while the car does not move), with one wheel's contact point
  // at 0, 0, 0 on the last record of the time that stands: that point is no place, so the car did not move 5 m
  const K = madeRun().known.stage;
  const made = madeRun(), cols = { ...made.cols };
  for (const k of ['stageMs', 'speedKmh', 'tyreContactPoint']) cols[k] = cols[k].slice();
  const i5 = made.cols.t.findIndex(t => t >= 5 - 1e-9);
  let last = -1;
  for (let i = 0; i < cols.n; i++) {
    const t = cols.t[i];
    cols.stageMs[i] = t < 2 ? 0 : t < 5 ? ms10(t - 2) : t < 6.5 ? 3000 : t < 7 ? 0 : t < 7.5 ? ms10(t - 7) : 0;
    if (t >= 5 && t < 6.5) { cols.speedKmh[i] = 72; cols.tyreContactPoint.copyWithin(i * 12, i5 * 12, i5 * 12 + 12); last = i; }
  }
  // the stage 100 m from the world's 0 to one side, so the point at 0, 0, 0 moves the middle of the four by 25 m
  for (let j = 0; j < cols.n * 4; j++) cols.tyreContactPoint[j * 3] += 100;
  cols.tyreContactPoint.fill(0, last * 12 + 3, last * 12 + 6);
  const run = open({ name: 'zero.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  assert.equal(run.fileFrom, K.from);
  assert.equal(run.stageMs, null, 'not a finish');
  assert.match(run.why('stage'), /pause/);
});

test('a run that ends 0.5 s after the clock stopped: not sure the finish is in it, no stage time', () => {
  const K = madeRun().known.stage;
  const stop = END - 0.5;
  const r = open(withClock((i, t) => (t < K.start ? 0 : ms10(Math.min(t, stop) - K.start))));
  assert.deepEqual([r.fileFrom, r.fileTo, r.stageMs, r.stageNote], [K.from, lastTime(r.file), null, null]);
  assert.ok(Math.abs(r.file.t[r.fileTo] - stop) < 0.011);
  const why = r.why('stage');
  plain(why, 'stopped');
  assert.match(why, /ends 0\.5 s after the game's stage clock stopped/);
  assert.match(why, /not known/);
  // a clock that runs to the run's last records: the usual sentence
  assert.doesNotMatch(open(madeRun({ finish: false })).why('stage'), /stopped/);
});

test('for a run that ends with its finish, stageMs is telemetry.js stageResult\'s: the made-up runs, its clocks and the recordings', () => {
  const run = Array.from({ length: 500 }, (_, i) => Math.floor(i * 3 / 10) * 10 + 100), hold = k => new Array(k).fill(160127);
  const n = madeRun().cols.n;
  // telemetry.test.js's stageResult cases, at the end of the made-up run (-1 before them)
  const shapes = [[...run, ...hold(3000)], [...run, ...hold(Math.round(0.5 / 0.003))], [...run, 160127], [...run, ...new Array(3000).fill(0)],
    hold(3000), [-1, ...hold(3000)], [...run, 200000, ...hold(3000)], [0, ...hold(3000)]];
  const clocks = shapes.map(sh => (i => (i < n - sh.length ? -1 : sh[i - (n - sh.length)])));
  clocks.push((i, t, was) => was, (i, t, was) => (t >= 0.2 && t < 1.2 ? ms10(t - 0.2) : was), (i, t, was) => (t < 1 ? -1 : was));
  let held = 0;
  for (const clock of clocks) {
    const r = open(withClock(clock)), want = stageResult(r.file);
    if (want !== null) held++;
    assert.equal(r.stageMs, want, `${[...r.file.stageMs.slice(-3)]}`);
  }
  assert.equal(held, 5);
  for (const made of [madeRun({ finish: false }), madeRun({ stage: false }), madeRun({ tyres: false })]) assert.equal(open(made).stageMs, stageResult(made.cols));
  for (const f of readdirSync(new URL('./fixtures/', import.meta.url)).filter(f => f.endsWith('.bin'))) {
    const rec = recorded(f, 'Lancia Stratos HF', null);
    assert.equal(open(rec).stageMs, stageResult(rec.cols), f);
  }
});

// ------------------------------------------------------------------ recordings of the game, saved as run files

/** A recording of the game (test/fixtures) as the page saves it: its columns, the car's name and a setup. */
function recorded(file, carModel, setup, track = 'Greece Loutraki - Aghii Theodori') {
  const cols = columns(readFileSync(new URL(`./fixtures/${file}`, import.meta.url)));
  return { cols, name: `${file}.acrdrive`, bytes: encodeRun({ cols, carModel, track, started: new Date(Date.UTC(2026, 11, 8, 10)), setup }) };
}
const asFile = (d, compound) => ({ name: d.name, surface: d.surface, values: { ...d.values }, compound });

test('recordings of the game: no stage clock, not every packet kept, the setup that was driven used, the other one refused', () => {
  // the Stratos at speed on gravel: 1000 records over 60 s, not every packet; no standstill to check the springs on
  const run = recorded('replay-run.bin', 'Lancia Stratos HF', asFile(gravel, 'GravelSoft'));
  assert.ok(run.cols.t[1] - run.cols.t[0] > 10 * run.cols.step, 'not every packet of the game is a record');
  const a = open(run);
  assert.equal(a.slug, STRATOS);
  assert.equal(a.fileFrom, 0);
  assert.equal(a.fileTo, a.file.n - 1);
  assert.match(a.why('stage'), /stage clock/);
  assert.equal(a.why('tyres'), null, 'the game sent the tyres\' values');
  assert.equal(a.check.state, 'unchecked', 'no standstill');
  assert.equal(a.setupSource, 'file', 'a setup that cannot be checked is not refused');
  assert.equal(a.replay.n, a.cols.n);
  // the tarmac default on the same run: its springs are past their travel on half the records
  const b = open(recorded('replay-run.bin', 'Lancia Stratos HF', asFile(tarmac, 'TarmacSoft')));
  assert.equal(b.check.state, 'off');
  assert.equal(b.setup, null);
  assert.match(b.why('model'), /records/);
  // the Skoda standing on gravel: its gravel default fits, its tarmac default does not
  const skoda = carData['skoda-fabia-rs-rally2-2022'].data;
  const s = open(recorded('replay-skoda-still.bin', 'Skoda Fabia RS Rally2', asFile(def(skoda, 'Gravel · Balanced'), 'GravelSoft')));
  assert.equal(s.slug, 'skoda-fabia-rs-rally2-2022');
  assert.deepEqual([s.check.state, s.check.bias, s.setupSource], ['fits', 'fits', 'file']);
  const t = open(recorded('replay-skoda-still.bin', 'Skoda Fabia RS Rally2', asFile(def(skoda, 'Tarmac · Balanced'), 'TarmacSoft')));
  assert.deepEqual([t.check.state, t.setupSource], ['off', null]);
  plain(t.why('model'), 'skoda tarmac');
  // the Alfa GTA has no brake bias setting: the springs alone
  const alfa = carData['alfa-romeo-gta-1300-junior-1972'].data;
  const g = open(recorded('replay-alfa-still.bin', 'Alfa_Romeo_GTA', asFile(def(alfa, 'Tarmac · Balanced'), 'TarmacSoft')));
  assert.deepEqual([g.slug, g.check.state, g.check.bias, g.setupSource], ['alfa-romeo-gta-1300-junior-1972', 'fits', null, 'file']);
});

test('a run file saved before the page knew the setup\'s surface (empty surface): the surface found as the page finds it, with that surface\'s tyres', () => {
  const still = recorded('replay-still.bin', 'Lancia Stratos HF', { name: gravel.name, surface: '', values: { ...gravel.values }, compound: 'TarmacSoft' });
  const run = open(still);
  assert.equal(run.setup.surface, 'Gravel', 'the same-named default setup\'s surface');
  assert.equal(run.setup.compound, 'GravelSoft');
  assert.equal(run.check.state, 'fits');
});

test('madeRun\'s mass and front share are the car data\'s own numbers, worked out by hand', () => {
  const car = carData[STRATOS].game.car, K = madeRun().known.model;
  // the data's mass, its fuel (litres x density) and the crew (derived.js CREW_KG, 230.7 kg)
  const mass = car.mass + car.fuel.litres * car.fuel.density + 230.7;
  assert.ok(Math.abs(K.mass - mass) < 1e-6 * mass, `${K.mass} against ${mass}`);
  // the sprung part splits by frontWeight; each hub (no live axle on the Stratos) sits on its own axle
  const hubs = 2 * (car.hub.front.Mass + car.hub.rear.Mass), front = (mass - hubs) * car.frontWeight + 2 * car.hub.front.Mass;
  assert.ok(Math.abs(K.frontShare - front / mass) < 1e-9, `${K.frontShare} against ${front / mass}`);
  assert.equal(madeRun().known.mass, undefined, 'only under known.model');
});

test('every made-up run file reads back as it was made; the columns of the made-up run are all the run file holds', () => {
  const made = madeRun();
  for (const name of Object.keys(FIELDS)) assert.ok(made.cols[name], name);
  const run = open(made);
  for (const [name, col] of Object.entries(made.cols)) {
    if (typeof col === 'number') continue;
    assert.deepEqual([...run.file[name]], [...col], name);
  }
});

test('js/analysis has no browser and no Node API, and the site modules it imports none of Node\'s', () => {
  const seen = new Set();
  const visit = url => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const src = readFileSync(url, 'utf8');
    const code = src.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /from 'node:|require\(|\bBuffer\b|\bprocess\./, url.pathname);
    if (url.pathname.includes('/js/analysis/')) assert.doesNotMatch(code, /\b(fetch|document|window|localStorage|XMLHttpRequest)\b/, url.pathname);
    for (const m of code.matchAll(/^import [^;]*? from '(\.[^']+)';/gm)) visit(new URL(m[1], url));
  };
  for (const f of readdirSync(new URL('../js/analysis/', import.meta.url))) if (f.endsWith('.js')) visit(new URL(`../js/analysis/${f}`, import.meta.url));
  assert.ok(seen.size > 5);
});

test('pastTheLinks is true for the linkage solver\'s error past what the links reach, and for no other error', () => {
  const car = carOf('lancia-stratos', carData['lancia-stratos']), axle = car.axles.front;
  const rod = rodOf(axle, 'front', carData['lancia-stratos'].data.setups[0].values);
  let solver = null;
  try { axle.motionRatio(0.5, rod); } catch (e) { solver = e; }
  assert.ok(solver && pastTheLinks(solver), `500 mm of bump is past what the links reach: ${solver?.message}`);
  assert.equal(pastTheLinks(new RangeError('Array buffer allocation failed')), false);
  assert.equal(pastTheLinks(new TypeError('x is undefined')), false);
});

test('run_overview says when the car was told from the setup\'s values in the file (both Delta S4s), and only then', () => {
  const S4 = 'lancia-delta-s4-1986', EVO2 = 'lancia-delta-s4-evo2-italtecnica-2021';
  const overviewOf = made => {
    const host = { runs: () => [{ name: made.name, size: made.bytes.length, modified: 0 }], runBytes: () => made.bytes, cars: () => Object.keys(carData),
      carData: s => carData[s] ?? null, setups: s => carData[s]?.data.setups ?? null, saveBytes: () => null, log: () => {} };
    return JSON.parse(answer('run_overview', JSON.stringify({ run: made.name }), host));
  };
  for (const slug of [S4, EVO2]) {
    const o = overviewOf(madeRun({ slug }));
    assert.equal(o.car, slug);
    assert.equal(o.carNote, `The game sends the car name "Lancia Delta S4" for 2 cars (${[S4, EVO2].sort().join(' and ')}); `
      + `the car is ${slug}, as only its settings take every value of the setup saved with this run.`);
  }
  assert.equal(overviewOf(madeRun()).carNote, undefined, 'a car name of one car');
  assert.equal(open(madeRun()).carDecided, null);
});

test('a contact point at 0, 0, 0 in the file: the analysis reads it filled from the records around it; the file\'s bytes are left as they are', async () => {
  const { contactAtZero } = await import('../js/setups/telemetry.js');
  const made = madeRun();
  const c = decodeRun(made.bytes).cols;
  const K = made.known.stage, at = K.from + 2000; // inside the stage
  c.tyreContactPoint.fill(0, at * 12 + 6, at * 12 + 9); // the rear left point of one record
  const bytes = encodeRun({ cols: c, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup });
  const kept = bytes.slice();
  const run = openRun({ name: made.name, bytes, carData: allCarData(), setups: {} });
  const P = run.cols.tyreContactPoint, i = at - run.fileFrom;
  assert.equal(contactAtZero(P, i, 2), false);
  // halfway between its neighbours (the records are evenly spaced)
  for (let q = 0; q < 3; q++) {
    const want = (P[(i - 1) * 12 + 6 + q] + P[(i + 1) * 12 + 6 + q]) / 2;
    assert.ok(Math.abs(P[i * 12 + 6 + q] - want) < 1e-3, `axis ${q}`);
  }
  assert.deepEqual(bytes, kept, 'nothing written into the file\'s bytes');
});
