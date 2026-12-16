// Task 8: the balance group (js/analysis/measurements.js): every value of it failed its check on the recorded runs (Task
// 8 report), so each is in the table as absent, with the reason, and a question about it gets that answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const run = openRun({ name: 'made.acrdrive', bytes: madeRun().bytes, carData: allCarData(), setups: {} });

test('task 8: the balance values are absent: their checks failed', () => {
  const ids = ['balance.frontMinusRearSlipAngle', 'balance.steeringExcess', 'balance.steeringDelay'];
  assert.deepEqual(listMeasurements({ group: 'balance' }).map(m => m.id), ids);
  for (const id of ids) {
    assert.equal(measurement(id).absent, 'could not be checked', id);
    assert.throws(() => valuesOf(run, measurement(id)), e => e instanceof AnalysisError && e.code === 'not-known' && e.message === measurement(id).text);
  }
  assert.match(measurement('balance.steeringDelay').text, /halves/);
});
