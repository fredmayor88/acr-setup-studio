// Task 5: opening a saved run for the analysis (js/analysis/run.js): the run file's bytes and the car data in, the run
// with its car, its setup, the setup check, the stage's start and finish and the reasons why something is not known out.
// On the made-up run of testlib/analysisRun.js and on recordings of the game (test/fixtures), saved as run files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError, ERROR_CODES } from '../js/analysis/errors.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';
import { columns, FIELDS } from '../js/setups/telemetry.js';

const carData = allCarData();
const open = (made, more = {}) => openRun({ name: made.name, bytes: made.bytes, carData, setups: {}, ...more });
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

test('task 5: the error codes, and an AnalysisError carries its code and its sentence', () => {
  assert.deepEqual([...ERROR_CODES], ['not-a-run', 'unknown-run', 'unknown-car', 'ambiguous-car', 'unknown-setup', 'bad-request', 'not-known']);
  const e = new AnalysisError('not-known', 'Not known.');
  assert.ok(e instanceof Error);
  assert.equal(e.name, 'AnalysisError');
  assert.equal(e.code, 'not-known');
  assert.equal(e.message, 'Not known.');
  assert.throws(() => new AnalysisError('nope', 'x'), TypeError);
});

test('task 5: a run with everything: its car, the setup of its file checked and used, the stage from its start to its finish, nothing missing', () => {
  const made = madeRun();
  const run = open(made);
  assert.equal(run.name, made.name);
  assert.equal(run.carModel, 'Lancia Stratos HF');
  assert.equal(run.slug, STRATOS);
  assert.equal(run.track, made.track);
  assert.equal(run.started.getTime(), made.started.getTime());
  assert.equal(run.cols.n, made.cols.n);
  assert.deepEqual([...run.cols.speedKmh.slice(0, 50)], [...made.cols.speedKmh.slice(0, 50)]);
  // the stage: from the record before the clock's first step to the first record of the final time
  assert.equal(run.stageMs, made.known.stage.ms);
  assert.equal(run.from, made.known.stage.from);
  assert.equal(run.to, made.known.stage.to);
  const late = run.cols.t[run.from] - made.known.stage.start;
  assert.ok(late >= 0 && late < 0.01, `the start within one step of the clock (10 ms): ${late}`);
  assert.ok(run.cols.speedKmh[run.from - 5] === 0 && run.cols.speedKmh[run.from] < 1, 'from standing');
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

test('task 5: the car data handed in is not changed; the car is prepared once for all runs of it', () => {
  const fresh = { [STRATOS]: JSON.parse(JSON.stringify(carData[STRATOS])) };
  const before = JSON.stringify(fresh);
  const a = openRun({ name: 'a', bytes: madeRun().bytes, carData: fresh, setups: {} });
  const b = openRun({ name: 'b', bytes: madeRun({ setup: gravel.name, driven: gravel.name }).bytes, carData: fresh, setups: {} });
  assert.equal(JSON.stringify(fresh), before);
  assert.equal(a.car.game, b.car.game);
  assert.equal(a.car.axles, b.car.axles);
  assert.equal(b.check.state, 'fits');
});

test('task 5: the check and the replay are worked out on first use, once, through memo; memo keeps any value of a later task', () => {
  const run = open(madeRun());
  // nothing asked yet: the first value memo is given for the key is the one kept
  assert.equal(run.memo('check', () => 'first'), 'first');
  assert.equal(run.check, 'first');
  const other = open(madeRun());
  const replay = other.replay;
  assert.equal(other.replay, replay, 'the same object, not worked out again');
  assert.equal(other.memo('replay', () => assert.fail('worked out again')), replay);
  let calls = 0;
  const f = r => { calls++; assert.equal(r, other, 'the run is handed in'); return 7; };
  assert.equal(other.memo('corners', f), 7);
  assert.equal(other.memo('corners', f), 7);
  assert.equal(calls, 1);
  // a value that fails is not kept: the next call tries again
  assert.throws(() => other.memo('bad', () => { throw new Error('x'); }));
  assert.equal(other.memo('bad', () => 3), 3);
});

test('task 5: an old run saved before the tyre values were kept: why(\'tyres\') says so; the rest works', () => {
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

test('task 5: no setup in the file: the recorded values are there, why(\'model\') says how to name one, no setup is chosen', () => {
  const made = madeRun({ setup: null });
  const run = open(made);
  assert.equal(run.setup, null);
  assert.equal(run.setupSource, null);
  assert.equal(run.given, null);
  assert.equal(run.check, null);
  assert.equal(run.replay, null);
  assert.equal(run.slug, STRATOS);
  assert.equal(run.why('car'), null);
  assert.deepEqual([...run.cols.speedKmh], [...made.cols.speedKmh]);
  const why = run.why('model');
  plain(why, 'model');
  assert.match(why, /holds no setup/);
  assert.match(why, /setup argument/);
  assert.ok(why.includes('Tarmac · Balanced') && why.includes('Gravel · Balanced'), 'names the default setups');
  throwsCode(() => run.need('model'), 'not-known', 'need model');
  assert.equal(run.why('tyres'), null);
});

test('task 5: a file setup that fails the suspension check counts as no setup; the check says why', () => {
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

test('task 5: a named setup is used and checked: a default setup, one of the player\'s own; a name the car does not have', () => {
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

test('task 5: an unknown car: the recorded values are there, the car and the model are not known, and a car or a setup asked for says so', () => {
  const made = madeRun({ carModel: 'Lancia Rally 999' });
  const run = open(made);
  assert.equal(run.slug, null);
  assert.equal(run.car, null);
  assert.equal(run.setup, null);
  assert.equal(run.setupSource, null);
  assert.equal(run.given, null);
  assert.equal(run.check, null);
  assert.equal(run.replay, null);
  assert.deepEqual([...run.cols.speedKmh], [...made.cols.speedKmh]);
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

test('task 5: both Delta S4s send the same car name: the setup\'s values tell them apart; when they do not, ambiguous-car until the car is named', () => {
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

test('task 5: a damaged file, a file of a newer version, no bytes: a plain sentence and its code, never a crash', () => {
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

test('task 5: without the stage clock, or without its finish, from..to is the whole run (from its first record to its last) and why(\'stage\') says so', () => {
  const none = open(madeRun({ stage: false }));
  assert.equal(none.cols.stageMs, undefined);
  assert.equal(none.from, 0);
  assert.equal(none.to, none.cols.n - 1);
  assert.equal(none.stageMs, null);
  plain(none.why('stage'), 'stage');
  assert.match(none.why('stage'), /stage clock/);
  assert.match(none.why('stage'), /whole run/);
  throwsCode(() => none.need('stage'), 'not-known', 'need stage');
  const made = madeRun({ finish: false });
  const open1 = open(made);
  assert.equal(open1.from, made.known.stage.from, 'the start is known');
  assert.equal(open1.to, open1.cols.n - 1);
  assert.equal(open1.stageMs, null);
  plain(open1.why('stage'), 'no finish');
  assert.match(open1.why('stage'), /finish/);
  assert.doesNotMatch(open1.why('stage'), /start/);
});

// ------------------------------------------------------------------ recordings of the game, saved as run files

/** A recording of the game (test/fixtures) as the page saves it: its columns, the car's name and a setup. */
function recorded(file, carModel, setup, track = 'Greece Loutraki - Aghii Theodori') {
  const cols = columns(readFileSync(new URL(`./fixtures/${file}`, import.meta.url)));
  return { cols, name: `${file}.acrdrive`, bytes: encodeRun({ cols, carModel, track, started: new Date(Date.UTC(2026, 11, 8, 10)), setup }) };
}
const asFile = (d, compound) => ({ name: d.name, surface: d.surface, values: { ...d.values }, compound });

test('task 5: recordings of the game: no stage clock, not every packet kept, the setup that was driven used, the other one refused', () => {
  // the Stratos at speed on gravel: 1000 records over 60 s, not every packet; no standstill to check the springs on
  const run = recorded('replay-run.bin', 'Lancia Stratos HF', asFile(gravel, 'GravelSoft'));
  assert.ok(run.cols.t[1] - run.cols.t[0] > 10 * run.cols.step, 'not every packet of the game is a record');
  const a = open(run);
  assert.equal(a.slug, STRATOS);
  assert.equal(a.from, 0);
  assert.equal(a.to, a.cols.n - 1);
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

test('task 5: a run file saved before the page knew the setup\'s surface (empty surface): the surface found as the page finds it, with that surface\'s tyres', () => {
  const still = recorded('replay-still.bin', 'Lancia Stratos HF', { name: gravel.name, surface: '', values: { ...gravel.values }, compound: 'TarmacSoft' });
  const run = open(still);
  assert.equal(run.setup.surface, 'Gravel', 'the same-named default setup\'s surface');
  assert.equal(run.setup.compound, 'GravelSoft');
  assert.equal(run.check.state, 'fits');
});

test('task 5: every made-up run file reads back as it was made; the columns of the made-up run are all the run file holds', () => {
  const made = madeRun();
  for (const name of Object.keys(FIELDS)) assert.ok(made.cols[name], name);
  const run = open(made);
  for (const [name, col] of Object.entries(made.cols)) {
    if (typeof col === 'number') continue;
    assert.deepEqual([...run.cols[name]], [...col], name);
  }
});

test('task 5: js/analysis has no browser and no Node API, and the site modules it imports none of Node\'s', () => {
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
