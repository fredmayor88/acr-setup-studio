// Task 8: the driver's values worked out from the recorded inputs (js/analysis/groups/driver.js): how fast the pedals and
// the steering move, both pedals at once, neither pedal, and countersteer. On made-up runs
// (testlib/analysisRun.js) with the inputs changed by hand, never on the player's runs. Known answers are worked out by
// hand from the inputs written here, not by the code under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
function edited(edit) {
  const made = madeRun({ tyres: false }), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols);
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
function each(cols, a, b, fn) { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i, cols.t[i]); }

test('task 8: driver.throttleSpeed, brakeSpeed and steeringSpeed are how fast each moves, in percent per second', () => {
  // by hand: the throttle from 0 to 100 % in 1 s (7 to 8 s) is 100 %/s; the brake from 0 to 50 % in 0.5 s (7 to 7.5 s)
  // also 100 %/s, then back to 0 in 0.25 s (7.5 to 7.75 s): -200 %/s; the steering from 0 to 20 % right in 0.4 s: 50 %/s
  const run = edited(cols => each(cols, 7, 8.5, (i, t) => {
    cols.gas[i] = Math.min(1, t - 7);
    cols.brake[i] = t < 7.5 ? t - 7 : Math.max(0, 0.5 - 2 * (t - 7.5));
    cols.steerAngle[i] = Math.min(0.2, 0.5 * (t - 7));
  }));
  near(values(run, 'driver.throttleSpeed')[at(run, 7.5)], 100, 0.5, 'throttle');
  near(values(run, 'driver.brakeSpeed')[at(run, 7.25)], 100, 0.5, 'brake pressed');
  near(values(run, 'driver.brakeSpeed')[at(run, 7.6)], -200, 1, 'brake released');
  near(values(run, 'driver.steeringSpeed')[at(run, 7.2)], 50, 0.5, 'steering to the right');
  near(values(run, 'driver.throttleSpeed')[at(run, 8.3)], 0, 1e-6, 'throttle held');
  // the made-up straight before: nothing moves
  near(values(run, 'driver.steeringSpeed')[at(run, 5)], 0, 1e-6, 'steering held');
  for (const id of ['driver.throttleSpeed', 'driver.brakeSpeed', 'driver.steeringSpeed']) {
    assert.equal(measurement(id).unit, '%/s', id);
    assert.deepEqual([...measurement(id).needs], [], id);
  }
});

test('task 8, second part: driver.pedalOverlap is 100 with both pedals at 5 % or more, driver.coasting 100 with both under 5 % on the move', () => {
  const run = edited(cols => {
    each(cols, 7, 7.5, i => { cols.gas[i] = 0.3; cols.brake[i] = 0.1; });
    each(cols, 7.5, 8, i => { cols.gas[i] = 0.04; cols.brake[i] = 0.04; });
    each(cols, 8, 8.5, i => { cols.gas[i] = 0.05; cols.brake[i] = 0; });
  });
  const O = values(run, 'driver.pedalOverlap'), C = values(run, 'driver.coasting');
  assert.deepEqual([O[at(run, 7.2)], C[at(run, 7.2)]], [100, 0], 'both pedals');
  assert.deepEqual([O[at(run, 7.7)], C[at(run, 7.7)]], [0, 100], 'both under 5 %');
  assert.deepEqual([O[at(run, 8.2)], C[at(run, 8.2)]], [0, 0], 'throttle at 5 %');
  // the made-up braking (brake 80 %, no throttle) and the made-up straights (throttle 30 %)
  assert.deepEqual([O[at(run, 17)], C[at(run, 17)]], [0, 0], 'braking');
  assert.equal(O[at(run, 1)], 0, 'standing: no overlap');
  assert.ok(Number.isNaN(C[at(run, 1)]), 'standing: not coasting, no value');
});

/** The car's nose turned by `deg` to the right of its path from a to b s, as the game would send it: the heading grows and
 *  the speed in the car (localVelocity [left, up, forward]) turns the other way; the steering set to `steer`. */
const sliding = (deg, steer, a = 7.1, b = 8.4) => edited(cols => each(cols, a, b, i => {
  cols.heading[i] += deg * Math.PI / 180;
  const V = cols.localVelocity, l = V[i * 3], f = V[i * 3 + 2], c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  V[i * 3] = l * c + f * s; V[i * 3 + 2] = f * c - l * s;
  cols.steerAngle[i] = steer;
}));

test('task 8, second part: driver.countersteer is 100 while the rear slides 5 degrees or more and the steering points the way it moves', () => {
  // the nose 10 degrees right of the path: the car, its rear axle too, moves to the left of where it points (motion.slideAngle
  // -10); the steering 5 % to the left points the way it moves: countersteer. 5 % to the right: none
  const left = sliding(10, -0.05), right = sliding(10, 0.05);
  assert.equal(values(left, 'driver.countersteer')[at(left, 7.7)], 100, 'nose right, steering left');
  assert.equal(values(right, 'driver.countersteer')[at(right, 7.7)], 0, 'nose right, steering right');
  // the other side: the nose 10 degrees left, the car moving to the right of it, the steering 5 % right
  const other = sliding(-10, 0.05);
  assert.equal(values(other, 'driver.countersteer')[at(other, 7.7)], 100, 'nose left, steering right');
  // under the limits: 1 % of steering, or a slide of 4 degrees
  const small = sliding(10, -0.01), slight = sliding(4, -0.05);
  assert.equal(values(small, 'driver.countersteer')[at(small, 7.7)], 0, 'steering 1 %');
  assert.equal(values(slight, 'driver.countersteer')[at(slight, 7.7)], 0, 'slide 4 degrees');
  // no slide, standing, backwards
  const run = edited(() => {});
  assert.equal(values(run, 'driver.countersteer')[at(run, 7.7)], 0, 'no slide');
  assert.ok(Number.isNaN(values(run, 'driver.countersteer')[at(run, 1)]), 'standing');
  const back = sliding(170, -0.05);
  assert.equal(values(back, 'driver.countersteer')[at(back, 7.7)], 0, 'moving backwards: no countersteer');
  // the front tyres alone moving to the left (5 m/s across at 20 m/s, as in a tight turn at full lock), the rear straight
  // along the car, the steering 50 % to the left: the middle of the four moves 7.1 degrees to the left of the car's axis
  // (motion.slideAngle), but the rear does not slide, so it is no countersteer
  const front = edited(cols => each(cols, 7.1, 8.4, (i, t) => {
    for (const k of [0, 1]) cols.tyreContactPoint[(i * 4 + k) * 3] += 5 * (t - 7.1);
    cols.steerAngle[i] = -0.5;
  }));
  near(values(front, 'motion.slideAngle')[at(front, 7.7)], -Math.atan(2.5 / 20) * 180 / Math.PI, 0.05, 'the middle\'s slide');
  assert.equal(values(front, 'driver.countersteer')[at(front, 7.7)], 0, 'the rear does not slide');
  assert.deepEqual([...measurement('driver.countersteer').needs], []);
});

test('task 8 fix 1: the countersteer text says it is measured at the rear axle and names no turning side', () => {
  const text = measurement('driver.countersteer').text;
  assert.match(text, /rear axle/);
  assert.doesNotMatch(text, /side the car turns to/);
});

test('task 8 fix 1: countersteer has no value where the records it looks over hold a hole of more than 0.05 s', () => {
  // the slide of the test above (nose 10 degrees right, steering 5 % left), with the records after 7.70 s and before
  // 7.76 s taken out: within 5 records of the hole there is no value, further away it is 100 as before
  const made = madeRun({ tyres: false });
  const cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  each(cols, 7.1, 8.4, i => {
    const deg = 10, c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), V = cols.localVelocity, l = V[i * 3], f = V[i * 3 + 2];
    cols.heading[i] += deg * Math.PI / 180;
    V[i * 3] = l * c + f * s; V[i * 3 + 2] = f * c - l * s;
    cols.steerAngle[i] = -0.05;
  });
  const keep = [];
  for (let i = 0; i < cols.n; i++) if (!(cols.t[i] > 7.70 + 1e-9 && cols.t[i] < 7.76 - 1e-9)) keep.push(i);
  const out = { ...cols, n: keep.length };
  for (const k of Object.keys(cols)) {
    if (!ArrayBuffer.isView(cols[k]) || cols[k].length % cols.n) continue;
    const per = cols[k].length / cols.n, v = new cols[k].constructor(keep.length * per);
    keep.forEach((i, j) => { for (let q = 0; q < per; q++) v[j * per + q] = cols[k][i * per + q]; });
    out[k] = v;
  }
  const run = open({ name: 'edited.acrdrive', bytes: encodeRun({ cols: out, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  const K = values(run, 'driver.countersteer'), after = at(run, 7.75);
  assert.ok(run.cols.t[after] - run.cols.t[after - 1] > 0.05, 'the hole');
  assert.ok(Number.isNaN(K[after]) && Number.isNaN(K[after - 1]) && Number.isNaN(K[after + 4]), 'next to the hole: none');
  assert.equal(K[at(run, 7.9)], 100, 'away from it');
});
