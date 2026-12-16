// Task 8: the car's movement worked out from the recorded values (js/analysis/groups/motion.js): where the car is on the
// ground, its slide angle and slide score, and its roll and pitch against the road. On made-up runs
// (testlib/analysisRun.js), some with columns changed, never on the player's runs. Known answers are worked out by hand
// from how the made-up run is made (its top comment), not by the code under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';
import { levelFrame } from '../js/setups/replay.js';
import { sidewaysScore } from '../js/setups/telemetry.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
/** The record at time t (s of the run's t). */
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
/** A made-up run with some columns changed: edit(cols, known) changes a copy. */
function edited(opts, edit) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}
/** The records whose time is in [a, b) (s of t). */
function each(cols, a, b, fn) { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i); }
const DEG = 180 / Math.PI;

test('task 8: motion.positionX and positionY are metres on the ground seen from above, the right way round', () => {
  const run = open(madeRun()), X = values(run, 'motion.positionX'), Y = values(run, 'motion.positionY');
  // the made-up run starts heading along the game's +z: up on the map. 72 km/h = 20 m/s on the straight from 7 to 8.5 s
  const a = at(run, 7.1), b = at(run, 8.4);
  near(Y[b] - Y[a], 20 * (run.cols.t[b] - run.cols.t[a]), 0.01, 'metres along the first straight');
  near(X[b] - X[a], 0, 1e-3, 'no sideways movement on the first straight');
  // after the right-hand corner (8.5 to 12.427 s) the car goes to the right on the map: +x, y standing still
  const c = at(run, 12.6), d = at(run, 14.3);
  near(X[d] - X[c], 20 * (run.cols.t[d] - run.cols.t[c]), 0.01, 'metres to the right after a right-hand corner');
  near(Y[d] - Y[c], 0, 1e-3, 'y after the corner');
  // the page's map draws the car's left on its left: the car's left is its forward turned a quarter to the left
  for (const i of [a, at(run, 10), c]) {
    const f = levelFrame(run.cols, i), fx = -f.forward[0], fy = f.forward[2], lx = -f.left[0], ly = f.left[2];
    near(-fy * lx + fx * ly, 1, 1e-6, `left is forward turned left at record ${i}`);
  }
  assert.deepEqual(listMeasurements({ group: 'motion' }).filter(m => m.id.startsWith('motion.position')).map(m => [m.unit, m.source]), [['m', 'calculated'], ['m', 'calculated']]);
});

test('task 8: one record put far away has no place, and the records around it keep theirs', () => {
  const made = edited({}, (cols, K) => {
    const i = Math.round(7.5 / K.step);
    for (let w = 0; w < 4; w++) cols.tyreContactPoint[i * 12 + w * 3] += 477;
  });
  const run = open(made), X = values(run, 'motion.positionX'), Y = values(run, 'motion.positionY'), i = Math.round(7.5 / made.known.step);
  assert.ok(Number.isNaN(X[i]) && Number.isNaN(Y[i]), 'the stray record has no place');
  assert.ok(Number.isFinite(X[i - 1]) && Number.isFinite(X[i + 1]), 'its neighbours have one');
});

/** The car turned by `deg` to the right of its path from a to b s, as the game would send it: the heading grows and the
 *  speed in the car (localVelocity [left, up, forward]) turns the other way. */
const turned = (deg, a, b) => edited({}, cols => each(cols, a, b, i => {
  cols.heading[i] += deg / DEG;
  const V = cols.localVelocity, l = V[i * 3], f = V[i * 3 + 2], c = Math.cos(deg / DEG), s = Math.sin(deg / DEG);
  V[i * 3] = l * c + f * s; V[i * 3 + 2] = f * c - l * s;
}));

test('task 8: motion.slideAngle is 0 without a slide, minus the nose\'s turn to the right of the path, 180 going backwards, none standing', () => {
  const run = open(madeRun()), A = values(run, 'motion.slideAngle');
  near(A[at(run, 7.5)], 0, 1e-6, 'straight');
  // by hand: the Stratos carries 41.2 % of its weight on the front axle (its data's frontWeight), so the middle of its four
  // contact points lies 2.18 x (0.5 - 0.412) = 0.19 m ahead of the centre of mass, whose path the made-up run follows. On the
  // 50 m circle that point moves atan(0.19 / 50) = 0.22 degrees to the right of where the car points (a right-hand bend)
  near(A[at(run, 10.4)], 0.22, 0.03, 'in the corner: the middle of the tyres, ahead of the centre of mass');
  assert.ok(Number.isNaN(A[at(run, 1)]), 'standing: no direction of travel, no value');
  // the nose turned 10 degrees to the right of the path: the car moves to the left of where it points, so the angle is
  // -10; by hand: the speed in the car is 20 m/s at 10 degrees to its left, atan2(-20 sin 10, 20 cos 10) = -10
  const slid = open(turned(10, 7.1, 8.4));
  near(values(slid, 'motion.slideAngle')[at(slid, 7.75)], -10, 1e-4, 'nose 10 degrees right of the path');
  const back = open(turned(180, 7.1, 8.4));
  near(Math.abs(values(back, 'motion.slideAngle')[at(back, 7.75)]), 180, 1e-4, 'going backwards');
  const m = measurement('motion.slideAngle');
  assert.equal(m.wraps, 360);
  assert.equal(m.unit, '°');
});

test('task 8: motion.slideScore is the score of the slide a record is in, 0 outside: a 20 degree slide at 72 km/h for 1.2 s', () => {
  assert.ok(values(open(madeRun()), 'motion.slideScore').every(v => v === 0), 'no slide, no score');
  const run = open(turned(20, 7.1, 8.3));
  const S = values(run, 'motion.slideScore');
  // by hand: the sideways speed 72 sin 20 = 24.6 km/h, 6.84 m/s; the page counts a sideways metre at 20 degrees twice:
  // 13.7 a second, 16.4 for 1.2 s (the pieces at its two ends are partly slid: within 15 %)
  near(S[at(run, 7.7)], 16.4, 16.4 * 0.15, 'the slide\'s score');
  near(S[at(run, 7.7)], sidewaysScore(run.cols).total, 1e-4, 'the one slide is the run\'s whole score, as the page shows it');
  assert.equal(S[at(run, 9)], 0, 'after the slide');
  assert.equal(S[at(run, 6.5)], 0, 'before the slide');
});

test('task 8: the radius of the path at each record is absent: it failed its check; the corners list keeps each corner\'s', () => {
  const m = measurement('motion.cornerRadius');
  assert.equal(m.absent, 'could not be checked');
  assert.match(m.text, /corners/);
});

test('task 8: motion.rollToRoad and pitchToRoad are the body\'s roll and pitch less the road\'s slopes', () => {
  // roll 2 degrees left side down on a road falling 3 % to the car's left; pitch 1 degree nose up on a road rising 2 %.
  // The first straight runs along the game's +z with the car's left at +x.
  const run = open(edited({}, cols => {
    for (let i = 0; i < cols.n; i++) { cols.roll[i] = 2 / DEG; cols.pitch[i] = 1 / DEG; }
    const P = cols.tyreContactPoint;
    for (let o = 0; o < P.length; o += 3) P[o + 1] += -0.03 * P[o] + 0.02 * P[o + 2];
  }));
  const i = at(run, 7.5);
  // by hand: 2 - atan(0.03) = 2 - 1.71836 = 0.28164; 1 - atan(0.02) = 1 - 1.14576 = -0.14576
  near(values(run, 'motion.rollToRoad')[i], 0.28164, 1e-3, 'roll against the road');
  near(values(run, 'motion.pitchToRoad')[i], -0.14576, 1e-3, 'pitch against the road');
  const flat = open(madeRun());
  near(values(flat, 'motion.rollToRoad')[i], 0, 1e-6, 'level on a level road');
});

test('task 8: the movement values need neither the tyres\' values nor the model', () => {
  const run = open(madeRun({ tyres: false, setup: null }));
  for (const id of ['motion.positionX', 'motion.positionY', 'motion.slideAngle', 'motion.slideScore', 'motion.rollToRoad', 'motion.pitchToRoad']) {
    assert.deepEqual([...measurement(id).needs], [], id);
    assert.equal(values(run, id).length, run.cols.n, id);
  }
});

test('task 8 fix 1: the slide angle\'s text says that in a tight turn it is not 0 without a slide', () => {
  const text = measurement('motion.slideAngle').text;
  assert.match(text, /tight turn/);
  assert.match(text, /not 0 even without any slide/);
  assert.match(text, /half the wheelbase/);
  assert.match(text, /10 to 15 degrees in a hairpin at walking pace/);
});

/** A made-up run whose columns `edit` changed, without the records after `a` and before `b` (s of t): a hole. */
function holed(edit, a, b) {
  const made = madeRun(), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols);
  const keep = [];
  for (let i = 0; i < cols.n; i++) if (!(cols.t[i] > a + 1e-9 && cols.t[i] < b - 1e-9)) keep.push(i);
  const out = { ...cols, n: keep.length };
  for (const k of Object.keys(cols)) {
    if (!ArrayBuffer.isView(cols[k]) || cols[k].length % cols.n) continue;
    const per = cols[k].length / cols.n, v = new cols[k].constructor(keep.length * per);
    keep.forEach((i, j) => { for (let q = 0; q < per; q++) v[j * per + q] = cols[k][i * per + q]; });
    out[k] = v;
  }
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols: out, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
/** The nose turned `deg` to the right of the path in [a, b) (s of t), on columns. */
function turnIn(cols, deg, a, b) {
  each(cols, a, b, i => {
    cols.heading[i] += deg / DEG;
    const V = cols.localVelocity, l = V[i * 3], f = V[i * 3 + 2], c = Math.cos(deg / DEG), s = Math.sin(deg / DEG);
    V[i * 3] = l * c + f * s; V[i * 3 + 2] = f * c - l * s;
  });
}

test('task 10 (task 8 minor A): motion.slideAngle has no value where the records it looks over hold a hole of more than 0.05 s', () => {
  // the slide of the test above (nose 10 degrees right of the path), with the records after 7.70 s and before 7.76 s taken
  // out: within 5 records of the hole there is no value, further away it is -10 as before
  const run = holed(cols => turnIn(cols, 10, 7.1, 8.4), 7.70, 7.76), A = values(run, 'motion.slideAngle'), after = at(run, 7.75);
  assert.ok(run.cols.t[after] - run.cols.t[after - 1] > 0.05, 'the hole');
  for (const i of [after - 5, after - 1, after, after + 4]) assert.ok(Number.isNaN(A[i]), `record ${i - after} from the hole: none`);
  near(A[after + 6], -10, 1e-4, 'six records after the hole');
  near(A[at(run, 7.5)], -10, 1e-4, 'away from it');
  // a hole of 0.03 s is no hole
  const small = holed(cols => turnIn(cols, 10, 7.1, 8.4), 7.70, 7.73);
  near(values(small, 'motion.slideAngle')[at(small, 7.73)], -10, 1e-4, 'across a step of 0.03 s');
  // the hole has a sentence of its own (Task 10 fix 1)
  const sentences = measurement('motion.slideAngle').text.split(/(?<=\.)\s+(?=[A-Z])/);
  assert.ok(sentences.some(x => /hole in the recording/.test(x) && !/tight turn|hairpin/.test(x)), `a sentence of its own: ${sentences.join(' | ')}`);
});

test('task 10 (task 8 minor A): motion.slideScore has no value in a slide whose records, or the records it looks over, hold a hole', () => {
  // the 20 degree slide of the test above with a hole of 0.06 s inside it: the whole slide has no score; before it, away
  // from the hole, the score is 0 as before
  const run = holed(cols => turnIn(cols, 20, 7.1, 8.3), 7.70, 7.76), S = values(run, 'motion.slideScore');
  for (const t of [7.3, 7.69, 7.76, 8.2]) assert.ok(Number.isNaN(S[at(run, t)]), `in the slide at ${t} s: none`);
  assert.equal(S[at(run, 6.5)], 0, 'before the slide');
  assert.equal(S[at(run, 9)], 0, 'after the slide');
  // no slide, a hole on the straight: no value next to the hole, 0 away from it
  const plainRun = holed(() => {}, 7.70, 7.76), P = values(plainRun, 'motion.slideScore'), after = at(plainRun, 7.75);
  assert.ok(Number.isNaN(P[after]) && Number.isNaN(P[after - 1]), 'next to the hole: none');
  assert.equal(P[at(plainRun, 7.5)], 0, 'away from it');
  assert.match(measurement('motion.slideScore').text, /hole in the recording/);
});
