// Task 8: the driver's values worked out from the recorded inputs (js/analysis/groups/driver.js): how fast the pedals and
// the steering move; and the ones left out as their checks failed. On made-up runs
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

test('task 8: both pedals at once, neither pedal and countersteer are absent: their checks failed', () => {
  const run = open(madeRun());
  for (const id of ['driver.pedalOverlap', 'driver.coasting', 'driver.countersteer']) {
    assert.equal(measurement(id).absent, 'could not be checked', id);
    assert.throws(() => values(run, id), e => e.code === 'not-known' && e.message === measurement(id).text, id);
  }
});
