// Task 7: the corners of a run (js/analysis/corners.js), from the driven path (js/analysis/place.js placeOf): found on the
// path's curvature over distance, numbered in driving order inside the stage, with their speeds and phases; and the
// ranges and groupings by corner and phase of query.js. On made-up runs (testlib/analysisRun.js: bends of a known radius
// and side at 72 km/h), never on the player's runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { CORNER_PHASES, CORNERS_NOTE, corners, cornersAnswer } from '../js/analysis/corners.js';
import { distanceOf, timeOf } from '../js/analysis/along.js';
import { placeOf } from '../js/analysis/place.js';
import { measure, series } from '../js/analysis/query.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const throwsCode = (fn, code, what, says = []) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, `${what}: ${e.message}`);
  assert.match(e.message, /^[A-Z"].*\.$/s, `${what}: a sentence`);
  for (const s of [says].flat()) assert.ok(e.message.includes(s), `${what}: "${e.message}" names ${s}`);
  return true;
});
/** The record at time t (s of the run's t). */
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
/** A made-up run with some columns changed: edit(cols) changes a copy. */
function edited(opts, edit) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}

test('task 7: the made-up run\'s one corner of 50 m radius is found once: right, its radius within 3 %, its place, length and speeds', () => {
  const made = madeRun(), run = open(made), K = made.known, B = K.bends[0];
  const list = corners(run);
  assert.equal(list.length, 1, JSON.stringify(list.map(c => [c.side, c.radius, c.degrees])));
  const c = list[0];
  assert.equal(c.n, 1);
  assert.equal(c.side, 'right');
  near(c.radius, 50, 50 * 0.03, 'radius');
  near(c.degrees, 90, 3, 'degrees');
  // where the bend starts and ends: within 5 m of the made-up arc; no braking before it, so the corner starts there
  const D = distanceOf(run);
  near(D[c.from], B.startM, 5, 'start');
  near(D[c.to], B.startM + B.length, 5, 'end');
  near(c.distance, D[c.from], 1e-9, 'distance is the start\'s');
  near(c.length, D[c.to] - D[c.from], 1e-9, 'length');
  assert.equal(c.phases.braking, null, 'no braking before it');
  // its tightest point: on the arc, 50 m from the arc's centre
  const T = run.cols.t, mid = at(run, (K.corner.from + K.corner.to) / 2), P = placeOf(run);
  assert.ok(Math.hypot(c.x - P.x[mid], c.y - P.y[mid]) < 40, 'the tightest point lies on the arc');
  // 72 km/h throughout
  for (const k of ['entryKmh', 'lowestKmh', 'exitKmh']) near(c[k], 72, 0.5, k);
  assert.ok(T[c.from] >= K.corner.from - 0.3 && T[c.to] <= K.corner.to + 0.3, 'inside the arc\'s time, give or take 5 m');
});

test('task 7: a straight has no corner; a hairpin is one corner; an S-bend is two; the side of each from the path seen from above', () => {
  assert.deepEqual(corners(open(madeRun({ bends: [] }))), []);
  const hair = corners(open(madeRun({ bends: [{ radius: 15, degrees: 180, side: 'left' }] })));
  assert.equal(hair.length, 1, JSON.stringify(hair.map(c => [c.side, c.radius, c.degrees])));
  assert.equal(hair[0].side, 'left');
  near(hair[0].radius, 15, 15 * 0.03, 'hairpin radius');
  near(hair[0].degrees, 180, 4, 'hairpin degrees');
  const s = corners(open(madeRun({ bends: [{ radius: 40, degrees: 60, side: 'left' }, { radius: 40, degrees: 60, side: 'right' }] })));
  assert.deepEqual(s.map(c => [c.n, c.side]), [[1, 'left'], [2, 'right']]);
  for (const c of s) near(c.radius, 40, 40 * 0.03, `S-bend ${c.n} radius`);
  // a bend too small to count: 20 degrees
  assert.deepEqual(corners(open(madeRun({ bends: [{ radius: 100, degrees: 20, side: 'left' }] }))), []);
});

test('task 7: two bends of one side with a short straight between: one corner when the path never gets near straight, else two', () => {
  const close = corners(open(madeRun({ bends: [{ radius: 50, degrees: 45, side: 'right', then: 10 }, { radius: 50, degrees: 45, side: 'right' }] })));
  assert.equal(close.length, 1, '10 m between them');
  near(close[0].degrees, 90, 4, 'one corner of both');
  const apart = corners(open(madeRun({ bends: [{ radius: 50, degrees: 45, side: 'right', then: 60 }, { radius: 50, degrees: 45, side: 'right' }] })));
  assert.equal(apart.length, 2, '60 m between them');
  assert.deepEqual(apart.map(c => c.n), [1, 2]);
});

test('task 7: the radius is the tightest 20 m of path, and agrees with the speed over the yaw rate where the car does not slide', () => {
  const run = open(madeRun()), c = corners(run)[0], K = madeRun().known;
  const i = at(run, (K.corner.from + K.corner.to) / 2), v = run.cols.speedKmh[i] / 3.6, yaw = Math.abs(run.cols.localAngularVel[i * 3 + 1]);
  near(c.radius, v / yaw, 0.03 * v / yaw, 'speed / yaw rate');
});

test('task 7: phases: braking from the first braking after the fastest point before the bend, entry to the slowest part, middle within 5 % of the lowest speed, exit to the end; no overlap, no gap', () => {
  // the made-up corner with braking 1 s before it, and the speed falling to 50 km/h in its middle and rising again
  const made = edited({}, (cols, K) => {
    const { from, to } = K.corner, mid = (from + to) / 2;
    for (let i = 0; i < cols.n; i++) {
      const t = cols.t[i];
      if (t >= from - 1 && t < from + 0.5) cols.brake[i] = 0.6;
      if (t >= from - 1 && t <= to + 1) cols.speedKmh[i] = 72 - 22 * Math.max(0, 1 - Math.abs(t - mid) / (mid - from + 1));
    }
  });
  const run = open(made), [c] = corners(run), T = run.cols.t, K = made.known, S = run.cols.speedKmh;
  const { braking, entry, middle, exit } = c.phases;
  assert.ok(braking && entry && middle && exit, JSON.stringify(c.phases));
  near(T[braking.from], K.corner.from - 1, 0.01, 'braking starts with the brake');
  assert.equal(c.from, braking.from, 'the corner starts with its braking');
  assert.equal(entry.from, braking.to + 1);
  assert.equal(middle.from, entry.to + 1);
  assert.equal(exit.from, middle.to + 1);
  assert.equal(c.to, exit.to);
  near(c.lowestKmh, 50, 0.5, 'lowest');
  for (let i = middle.from; i <= middle.to; i++) assert.ok(S[i] <= 50 * 1.05 + 1e-3, 'middle: within 5 % of the lowest');
  assert.ok(S[middle.from - 1] > 50 * 1.05 && S[middle.to + 1] > 50 * 1.05, 'middle: all of that part');
  near(c.entryKmh, S[entry.from], 1e-6, 'entry speed: where it starts to bend');
  near(c.exitKmh, S[c.to], 1e-6, 'exit speed: at its end');
  assert.deepEqual(CORNER_PHASES, ['braking', 'entry', 'middle', 'exit']);
});

test('task 7: nothing before the start or after the finish; numbers from 1 in driving order inside the stage; without a stage clock the whole run', () => {
  const run = open(madeRun({ bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] }));
  const list = corners(run);
  assert.deepEqual(list.map(c => c.n), [1, 2]);
  for (const c of list) assert.ok(c.from >= run.from && c.to <= run.to);
  assert.ok(list[0].to < list[1].from);
  const none = open(madeRun({ stage: false }));
  assert.equal(corners(none).length, 1);
});

test('task 7: a stretch in which the car stands, or spins, is no corner', () => {
  // the speed under 5 km/h in the middle of the bend
  const stood = edited({}, (cols, K) => { for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (K.corner.from + K.corner.to) / 2) < 0.2) cols.speedKmh[i] = 3; });
  assert.deepEqual(corners(open(stood)), []);
  // the car turned round against its path for 0.4 s in the bend
  const spun = edited({}, (cols, K) => { for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (K.corner.from + K.corner.to) / 2) < 0.2) cols.heading[i] += Math.PI; });
  assert.deepEqual(corners(open(spun)), []);
});

test('task 7: one record far off (a wheel\'s contact point at 0, 0, 0) makes no corner and moves no place', () => {
  const made = edited({ bends: [] }, cols => { const i = Math.round(10 / 0.003); cols.tyreContactPoint.fill(0, i * 12 + 3, i * 12 + 6); });
  const run = open(made);
  assert.deepEqual(corners(run), []);
  const P = placeOf(run), i = Math.round(10 / 0.003);
  assert.ok(Number.isNaN(P.x[i]) && Number.isNaN(P.y[i]), 'that record has no place');
  assert.ok(Number.isFinite(P.x[i - 1]) && Number.isFinite(P.x[i + 1]));
  // a record pushed 300 m away and back: no corner either, and no place
  const far = open(edited({ bends: [] }, cols => { const i = Math.round(11 / 0.003); for (let w = 0; w < 4; w++) cols.tyreContactPoint[i * 12 + w * 3] += 300; }));
  assert.deepEqual(corners(far), []);
  assert.ok(Number.isNaN(placeOf(far).x[Math.round(11 / 0.003)]));
});

test('task 7: placeOf: the middle of the four contact points from above, x = -(the game\'s x), y = the game\'s z, so a left bend turns left', () => {
  const run = open(madeRun()), P = placeOf(run), C = run.cols.tyreContactPoint, i = 1000;
  let x = 0, z = 0;
  for (let w = 0; w < 4; w++) { x += C[i * 12 + w * 3] / 4; z += C[i * 12 + w * 3 + 2] / 4; }
  near(P.x[i], -x, 1e-9, 'x');
  near(P.y[i], z, 1e-9, 'y');
});

test('task 7: the corners answer: the list, or one corner with its phases, times and metres from the stage\'s start, and the note that the numbers belong to this run', () => {
  const run = open(madeRun({ bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] }));
  const all = cornersAnswer(run, {});
  assert.equal(all.run, run.name);
  assert.equal(all.count, 2);
  assert.equal(all.corners.length, 2);
  assert.ok(all.note.includes(CORNERS_NOTE));
  const T = timeOf(run), D = distanceOf(run), [c1] = corners(run);
  const a = all.corners[0];
  for (const k of ['n', 'side', 'x', 'y', 'time', 'distance', 'seconds', 'length', 'radius', 'degrees', 'entryKmh', 'lowestKmh', 'exitKmh']) assert.ok(k in a, k);
  near(a.time, T[c1.from], 0.001, 'time');
  near(a.distance, D[c1.from], 0.1, 'distance');
  assert.ok(!('phases' in a), 'the list has no phases');
  const one = cornersAnswer(run, { corner: 2 });
  assert.equal(one.corners.length, 1);
  assert.equal(one.corners[0].n, 2);
  assert.deepEqual(Object.keys(one.corners[0].phases), CORNER_PHASES);
  assert.doesNotMatch(JSON.stringify(all), /NaN|Infinity|undefined/);
  throwsCode(() => cornersAnswer(run, { corner: 3 }), 'bad-request', 'no corner 3', ['2 corners']);
  throwsCode(() => cornersAnswer(run, { corner: 'first' }), 'bad-request', 'not a number');
  throwsCode(() => cornersAnswer(run, { bend: 1 }), 'bad-request', 'unknown key', ['"corner"']);
});

test('task 7: query.js: a range of a corner (all its phases) or of one phase; grouping by corner and by phase; the time outside them', () => {
  const run = open(madeRun({ bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] }));
  const [c1, c2] = corners(run), T = timeOf(run);
  const one = measure(run, { values: ['motion.speed'], range: { corner: 2 } });
  assert.equal(one.range.records, c2.to - c2.from + 1);
  near(one.range.fromS, T[c2.from], 0.001, 'from');
  const mid = measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'middle' } });
  assert.equal(mid.range.records, c1.phases.middle.to - c1.phases.middle.from + 1);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'braking' } }), 'not-known', 'no braking', ['braking']);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 3 } }), 'bad-request', 'no corner 3', ['2 corners']);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'apex' } }), 'bad-request', 'unknown phase', ['"middle"']);
  const s = series(run, { values: ['motion.speed'], range: { corner: 1 }, points: 10 });
  near(s.range.fromS, T[c1.from], 0.001, 'series from');
  const by = measure(run, { values: ['motion.speed'], groupBy: { by: 'corner' } });
  assert.deepEqual(by.rows.map(r => r.group), [{ corner: 1 }, { corner: 2 }]);
  assert.deepEqual(by.rows.map(r => r.records), [c1.to - c1.from + 1, c2.to - c2.from + 1]);
  assert.ok(by.outside.records > 0, 'the stage outside the corners');
  assert.equal(by.rows[0].records + by.rows[1].records + by.outside.records, by.range.records);
  const ph = measure(run, { values: ['motion.speed'], groupBy: { by: 'phase' } });
  assert.deepEqual(ph.rows.map(r => r.group.phase), CORNER_PHASES);
  const inPhases = ph.rows.reduce((n, r) => n + r.records, 0);
  assert.equal(inPhases, by.rows[0].records + by.rows[1].records, 'the phases are the corners\' records');
  // a straight: a grouping by corner keeps no row, and a corner range is refused
  const straight = open(madeRun({ bends: [] }));
  assert.deepEqual(measure(straight, { values: ['motion.speed'], groupBy: { by: 'corner' } }).rows, []);
  throwsCode(() => measure(straight, { values: ['motion.speed'], range: { corner: 1 } }), 'bad-request', 'no corner', ['no corner']);
});
