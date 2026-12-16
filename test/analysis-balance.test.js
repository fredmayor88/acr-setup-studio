// Task 8: the balance group (js/analysis/groups/balance.js): the size of the front axle's slip angle less the rear's, from
// the game's recorded slip angles; and the values left out as their checks failed. On made-up runs
// (testlib/analysisRun.js), some with the slip angles changed by hand, never on the player's runs. Known answers are worked
// out by hand from the slip angles written here, not by the code under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
const notKnown = fn => assert.throws(fn, e => e instanceof AnalysisError && e.code === 'not-known');
function edited(edit) {
  const made = madeRun(), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols);
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
function each(cols, a, b, fn) { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i); }
const DEG = 180 / Math.PI;
const MIDDLE = 8.5 + 3.927 / 2; // the middle of the made-up run's 50 m right-hand corner (s)
const ID = 'balance.frontMinusRearSlipAngle';

test('task 8, second part: balance.frontMinusRearSlipAngle is the size of the front axle\'s slip angle less the rear\'s', () => {
  // by hand: every made-up tyre's slip angle is fy / (12 load), the same for all four in the corner: 0
  const run = open(madeRun());
  near(values(run, ID)[at(run, MIDDLE)], 0, 1e-4, 'the made-up corner');
  near(values(run, ID)[at(run, 7.5)], 0, 1e-6, 'straight: no slip on either axle');
  // the front tyres 0.01 rad further to the right (the made-up corner's slip angles are negative): the front's is 0.573
  // degrees larger
  const front = edited(cols => each(cols, 9, 12, i => { cols.slipAngle[i * 4] -= 0.01; cols.slipAngle[i * 4 + 1] -= 0.01; }));
  near(values(front, ID)[at(front, MIDDLE)], 0.01 * DEG, 1e-3, 'front larger');
  const rear = edited(cols => each(cols, 9, 12, i => { cols.slipAngle[i * 4 + 2] -= 0.01; cols.slipAngle[i * 4 + 3] -= 0.01; }));
  near(values(rear, ID)[at(rear, MIDDLE)], -0.01 * DEG, 1e-3, 'rear larger');
  // each axle's slip angle is its tyres' weighted by load: the front left alone 0.01 rad more counts by its share of the
  // front's load
  const one = edited(cols => each(cols, 9, 12, i => { cols.slipAngle[i * 4] -= 0.01; }));
  const i = at(one, MIDDLE), L = one.cols.wheelLoad;
  near(values(one, ID)[i], 0.01 * DEG * L[i * 4] / (L[i * 4] + L[i * 4 + 1]), 1e-3, 'by load');
  // the two axles slipping to different sides: the front 0.05 rad one way, the rear 0.03 rad the other: the sizes,
  // 2.865 - 1.719 = 1.146 degrees, whatever the sides
  const sides = edited(cols => each(cols, 7.2, 7.6, i => {
    cols.slipAngle[i * 4] = 0.05; cols.slipAngle[i * 4 + 1] = 0.05; cols.slipAngle[i * 4 + 2] = -0.03; cols.slipAngle[i * 4 + 3] = -0.03;
  }));
  near(values(sides, ID)[at(sides, 7.4)], (0.05 - 0.03) * DEG, 1e-3, 'different sides');
  // no value with both tyres of an axle in the air
  assert.ok(Number.isNaN(values(run, ID)[at(run, 14.6)]), 'in the air');
  const lifted = edited(cols => each(cols, 7.2, 7.6, i => { cols.wheelLoad[i * 4 + 2] = 0; }));
  near(values(lifted, ID)[at(lifted, 7.4)], 0, 1e-6, 'one rear wheel lifted: the other one is the rear\'s');
  const m = measurement(ID);
  assert.deepEqual([...m.needs], ['tyres']);
  assert.match(m.text, /spin/);
  notKnown(() => values(open(madeRun({ tyres: false })), ID));
});

test('task 8: the steering beyond what the turning needs and the delay from steering to turning are absent', () => {
  const run = open(madeRun());
  assert.deepEqual(listMeasurements({ group: 'balance' }).map(m => m.id), [ID, 'balance.steeringExcess', 'balance.steeringDelay']);
  for (const id of ['balance.steeringExcess', 'balance.steeringDelay']) {
    assert.equal(measurement(id).absent, 'could not be checked', id);
    assert.throws(() => values(run, id), e => e instanceof AnalysisError && e.code === 'not-known' && e.message === measurement(id).text);
  }
  assert.match(measurement('balance.steeringDelay').text, /halves/);
});

test('task 8 fix 1: balance.frontMinusRearSlipAngle has no value below 5 km/h (TRAVEL_KMH)', () => {
  // the front axle slips at 0.01 rad more than the rear from 7.0 to 7.1 s; there the speed is set by hand to 4.9 km/h for
  // the first half and to 5 km/h for the second
  const run = edited(cols => each(cols, 7.0, 7.1, i => {
    cols.slipAngle[i * 4] = cols.slipAngle[i * 4 + 1] = -0.01;
    cols.speedKmh[i] = cols.t[i] < 7.05 ? 4.9 : 5;
  }));
  const V = values(run, ID);
  assert.ok(Number.isNaN(V[at(run, 7.02)]), '4.9 km/h: none');
  near(V[at(run, 7.07)], 0.01 * DEG, 1e-3, '5 km/h: 0.573 degrees');
  assert.ok(Number.isNaN(V[at(run, 1.0)]), 'standing before the start: none');
  assert.match(measurement(ID).text, /5 km\/h/);
});
