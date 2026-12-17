// Only the stage counts: what the car did before the start line and after the finish changes no answer. A finished
// made-up run (testlib/analysisRun.js) gets wild values on every record before its start and after its finish (speed,
// pedals, steering, gears, slip, forces, loads, suspension, places, everything but the recorded time and the stage
// clock), and every tool answers the same, byte for byte. What must look outside the stage is kept as it was and named
// here: the standstill the setup check reads (replay.js standstill: the longest stretch the car stands, here before the
// start), and the records after the finish that decide it is one (run.js: the car drives on at least 5 m from over
// 20 km/h while the clock stands), which wild values that keep the car moving fast do not change. The first run's clock
// starts with the car already moving, so the records between the standstill and the start are wild too, and it holds an
// event of every kind the data can show, unused grip and corners: no tool is proved with an empty answer. And nothing
// writes into a run's columns, which are views of the file's (run.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer } from '../js/analysis/tools.js';
import { listMeasurements } from '../js/analysis/measurements.js';
import { MOST_VALUES } from '../js/analysis/query.js';
import { openRun } from '../js/analysis/run.js';
import { corners, cornersAnswer } from '../js/analysis/corners.js';
import { EVENT_KINDS, events, eventsAnswer } from '../js/analysis/events.js';
import { measure, series } from '../js/analysis/query.js';
import { unusedGrip } from '../js/analysis/grip.js';
import { compareRuns } from '../js/analysis/compare.js';
import { shifts, shiftsAnswer } from '../js/analysis/shifts.js';
import { timeOf } from '../js/analysis/along.js';
import { standstill } from '../js/setups/replay.js';
import { encodeRun } from '../js/setups/runfile.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const cars = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData: cars });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);

/** The run as a new run file of the same name, from changed columns. */
const remade = (made, cols) => ({ ...made, cols, bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });

/** The run with every record outside the stage (and outside the standstill the setup check reads) made wild. */
function wildRun(made) {
  const run = open(made), cols = { ...made.cols }, n = cols.n, still = standstill(made.cols);
  const keep = i => (i >= run.fileFrom && i <= run.fileTo) || (still && i >= still[0] && i <= still[1]);
  for (const k of Object.keys(cols)) {
    if (!ArrayBuffer.isView(cols[k]) || k === 't' || k === 'stageMs') continue;
    const A = cols[k] = cols[k].slice(), w = A.length / n;
    if (!Number.isInteger(w)) continue;
    const int = !(A instanceof Float32Array || A instanceof Float64Array);
    for (let i = 0; i < n; i++) {
      if (keep(i)) continue;
      for (let c = 0; c < w; c++) {
        const j = i * w + c, s = Math.sin(i * 0.37 + c * 1.3);
        if (k === 'speedKmh') A[j] = 150 + 100 * s; // fast all the time: the finish stays a finish (the car drives on)
        else if (int) A[j] = Math.min(A[j] + 1 + (i % 3), 5);
        else A[j] = A[j] * (1 + 2 * s) + 40 * s;
      }
    }
  }
  return remade(made, cols);
}

const hostOf = made => ({
  runs: () => [{ name: made.name, size: made.bytes.length, modified: Date.UTC(2026, 11, 16, 10) }],
  runBytes: name => (name === made.name ? made.bytes : null),
  cars: () => Object.keys(cars), carData: slug => cars[slug] ?? null, setups: slug => cars[slug]?.data.setups ?? null,
  saveBytes: () => null, log: () => {},
});

/** Every question of every tool about the run: each measurement (MOST_VALUES at a time), series, corners, events,
 *  places, the comparison with itself, the setup, the overview. */
function questions(run) {
  const ids = listMeasurements().filter(m => !m.absent).map(m => m.id), out = [['run_overview', { run }], ['list_runs', {}]];
  const DRY = { road: 'dry', tyre: 'TarmacMedium' };
  for (let k = 0; k < ids.length; k += MOST_VALUES) {
    const values = ids.slice(k, k + MOST_VALUES);
    out.push(['measure', { run, values, ...DRY }]);
    out.push(['series', { run, values, points: 40, ...DRY }]);
    out.push(['series', { run, values, by: 'distance', points: 40, ...DRY }]);
  }
  out.push(['measure', { run, values: ['motion.speed', 'driver.throttle'], range: { time: [0, 5] } }]);
  out.push(['measure', { run, values: ['motion.speed'], groupBy: { value: 'driver.gear', steps: 1 } }]);
  out.push(['corners', { run }], ['corners', { run, corner: 1 }]);
  out.push(['events', { run }], ['events', { run, most: 400, kinds: ['jump', 'landing', 'stopContact', 'bottomingOut', 'hit', 'slide', 'lockUp',
    'wheelspin', 'spin', 'stall', 'limiter', 'steeringReversal', 'gearChange'] }]);
  out.push(['unused_grip', { run, ...DRY }]);
  out.push(['shifts', { run }]);
  out.push(['compare_runs', { run, other: run, values: ['motion.speed', 'driver.throttle'] }]);
  out.push(['setup', { run }]);
  return out;
}

/** Every answer about the run and about its wild copy, byte for byte. */
function sameAnswers(made) {
  const wild = wildRun(made);
  // the wild run is still the same stage: the same records from the start to the finish, finished, the same check
  const a = open(made), b = open(wild);
  assert.deepEqual([b.fileFrom, b.fileTo, b.stageMs, b.check?.state], [a.fileFrom, a.fileTo, a.stageMs, a.check?.state]);
  assert.ok(a.stageMs !== null, 'a finished stage');
  assert.ok(a.fileFrom > 100 && made.cols.n - 1 - a.fileTo > 100, `records before the start (${a.fileFrom}) and after the finish (${made.cols.n - 1 - a.fileTo})`);
  const still = standstill(made.cols);
  assert.ok(still && still[0] < a.fileFrom, `the setup check's standstill begins before the start: ${still}`);
  const ha = hostOf(made), hb = hostOf(wild);
  let asked = 0;
  for (const [tool, args] of questions(made.name)) {
    const x = answer(tool, JSON.stringify(args), ha), y = answer(tool, JSON.stringify(args), hb);
    assert.ok(!JSON.parse(x).error, `${tool} ${JSON.stringify(args)}: ${x.slice(0, 300)}`);
    if (x !== y) {
      let k = 0;
      while (x[k] === y[k]) k++;
      assert.fail(`${tool} ${JSON.stringify(args).slice(0, 200)}: differs at ${k}:\n${x.slice(Math.max(0, k - 200), k + 200)}\n${y.slice(Math.max(0, k - 200), k + 200)}`);
    }
    asked++;
  }
  assert.ok(asked > 20, `${asked} questions`);
  return a;
}

/** The made-up run with an event of every kind the game's data can show inside the stage, and the stage clock starting
 *  at tS, with the car already moving: the records between the standstill and the start are wild too. */
function eventfulRun(tS) {
  const base = madeRun({ engineOff: [[13.9, 14.1]] }), K = base.known, cols = { ...base.cols }, T = cols.t;
  for (const k of ['stageMs', 'slipRatio', 'steerAngle', 'heading', 'wheelLoad', 'suspensionTravel', 'velocity']) cols[k] = cols[k].slice();
  const during = (a, b, fn) => { for (let i = 0; i < cols.n; i++) if (T[i] >= a - 1e-9 && T[i] < b - 1e-9) fn(i, T[i]); };
  during(0, 99, i => { if (cols.stageMs[i] !== K.stage.ms) cols.stageMs[i] = T[i] < tS ? 0 : Math.floor((T[i] - tS) * 100 + 1e-9) * 10; });
  during(K.stage.finish, 99, i => { cols.stageMs[i] = Math.round((K.stage.finish - tS) * 1000); });
  during(7.2, 7.5, i => { cols.slipRatio[i * 4 + 2] = 0.8; cols.slipRatio[i * 4 + 3] = 0.8; }); // wheelspin
  during(7.6, 8.4, (i, t) => { cols.steerAngle[i] = 0.3 * Math.sin(2 * Math.PI * (t - 7.6) / 0.4); }); // steering reversals
  during(K.corner.to + 0.3, K.corner.to + 1.3, i => { cols.heading[i] -= 25 * Math.PI / 180; }); // a slide
  during(K.landing.from, K.landing.to, i => { for (let w = 0; w < 4; w++) { cols.wheelLoad[i * 4 + w] *= 4; cols.suspensionTravel[i * 4 + w] += 0.08; } });
  // two hits (hits.js): the body pushed to the right by 1 m/s in 30 ms and back 70 ms later, the tyres' forces unchanged
  const shove = t => Math.min(1, Math.max(0, (t - 12.6) / 0.03)) - Math.min(1, Math.max(0, (t - 12.7) / 0.03));
  during(12.6, 12.75, (i, t) => { const h = base.cols.heading[i]; cols.velocity[i * 3] -= shove(t) * Math.cos(h); cols.velocity[i * 3 + 2] -= shove(t) * Math.sin(h); });
  during(15.2, 15.6, i => { cols.heading[i] += Math.PI; }); // a spin
  during(K.braking.from + 0.2, K.braking.from + 0.5, i => { cols.slipRatio[i * 4] = -1; cols.slipRatio[i * 4 + 1] = -1; }); // a lock-up
  return remade(base, cols);
}

test('only the stage counts: wild values before the start and after the finish change no answer of any tool', () => {
  const tS = 3, made = eventfulRun(tS), run = sameAnswers(made), K = made.known.stage;
  near(made.cols.t[run.fileFrom], tS, 0.011, 'the start, with the car moving');
  assert.ok(made.cols.speedKmh[run.fileFrom] > 10, 'moving at the start: the wild records before it move too');
  assert.equal(run.fileTo, K.to);
  // no tool is proved with an empty answer: an event of every kind the data can show, unused grip, corners
  const { events: list, missing } = events(run);
  assert.deepEqual(missing.map(m => m.kind), ['limiter']);
  for (const kind of EVENT_KINDS.filter(k => k !== 'limiter')) assert.ok(list.some(e => e.kind === kind), `an event of kind ${kind}`);
  const grip = unusedGrip(run, { road: 'dry', tyre: 'TarmacMedium' });
  assert.ok(grip.inCorners.length + grip.onStraights.length > 0, 'unused grip reached');
  assert.ok(corners(run).length > 0, 'corners');
  assert.ok(shifts(run).upshifts.length > 0, 'upshifts');
});

test('nothing writes into a run\'s columns: the file\'s columns are the same after every question as before', () => {
  const made = eventfulRun(3), run = open(made), DRY = { road: 'dry', tyre: 'TarmacMedium' };
  // the stage's columns are views of the file's: their buffers hold the whole file's columns
  const before = Object.fromEntries(Object.entries(run.cols).filter(([, v]) => ArrayBuffer.isView(v)).map(([k, v]) => [k, new Uint8Array(v.buffer).slice()]));
  assert.ok(run.cols.t.buffer.byteLength > run.cols.t.byteLength, 'a view of the file\'s column');
  const ids = listMeasurements().filter(m => !m.absent).map(m => m.id);
  for (let k = 0; k < ids.length; k += MOST_VALUES) {
    const values = ids.slice(k, k + MOST_VALUES);
    measure(run, { values, ...DRY });
    series(run, { values, points: 40, ...DRY });
  }
  cornersAnswer(run, {});
  eventsAnswer(run, { kinds: [...EVENT_KINDS], most: 400 });
  unusedGrip(run, DRY);
  shiftsAnswer(run);
  compareRuns(run, open(made), { values: ['motion.speed', 'driver.throttle'] });
  assert.ok(run.check && run.replay, 'the check and the replay worked out');
  for (const [k, v] of Object.entries(run.cols)) {
    if (!ArrayBuffer.isView(v)) continue;
    assert.ok(Buffer.compare(Buffer.from(new Uint8Array(v.buffer)), Buffer.from(before[k])) === 0, `the column ${k} is unchanged`);
  }
  // and through the tools: the same answers when asked again of the run kept open
  const host = hostOf(made);
  const first = questions(made.name).map(([tool, args]) => answer(tool, JSON.stringify(args), host));
  const again = questions(made.name).map(([tool, args]) => answer(tool, JSON.stringify(args), host));
  assert.deepEqual(again, first);
});

test('only the stage counts: a start and a finish inside corners, a wheelspin that began before the start, a lock-up that goes on past the finish', () => {
  // two corners: the stage clock starts in the middle of the first and stops (standing, the car driving on) in the middle of the second
  const base = madeRun({ bends: [{ radius: 50, degrees: 90, side: 'right', then: 60 }, { radius: 50, degrees: 90, side: 'left' }] });
  const tS = 10.5, tF = 17.4, T = base.cols.t, cols = { ...base.cols };
  for (const k of ['stageMs', 'slipRatio', 'brake']) cols[k] = cols[k].slice();
  for (let i = 0; i < cols.n; i++) {
    const t = T[i];
    cols.stageMs[i] = t < tS ? 0 : t < tF ? Math.floor((t - tS) * 100 + 1e-9) * 10 : Math.round((tF - tS) * 1000);
    // the rear wheels spin from 0.3 s before the start to 0.3 s after it, and lock with the brake pressed from 0.3 s before the
    // finish to 0.3 s after it
    if (Math.abs(t - tS) < 0.3) for (const k of [2, 3]) cols.slipRatio[i * 4 + k] = 0.8;
    if (Math.abs(t - tF) < 0.3) { cols.brake[i] = 0.6; for (const k of [2, 3]) cols.slipRatio[i * 4 + k] = -1; }
  }
  const made = remade(base, cols), run = sameAnswers(made), time = timeOf(run);
  assert.equal(run.stageMs, Math.round((tF - tS) * 1000));
  // the corners cut by the start and by the finish
  const cs = corners(run);
  assert.equal(cs[0].cut, 'start');
  assert.equal(cs[cs.length - 1].cut, 'end');
  // the wheelspin begins at the start, the lock-up ends at the finish
  const { events: ev } = events(run, { kinds: ['wheelspin', 'lockUp'] });
  const spin = ev.find(e => e.kind === 'wheelspin'), lock = ev.find(e => e.kind === 'lockUp');
  assert.ok(spin && spin.from === 0 && spin.time === 0, 'the wheelspin from the start');
  assert.ok(lock && lock.to === run.to, 'the lock-up to the finish');
  assert.equal(lock.time + lock.seconds, time[run.to]);
  assert.equal(time[run.to], run.stageMs / 1000);
});
