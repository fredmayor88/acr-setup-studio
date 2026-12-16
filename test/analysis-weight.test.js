// Task 8: the weight group (js/analysis/measurements.js): every value of it failed its check on the recorded runs (Task 8
// report), so each is in the table as absent, with the reason, and a question about it gets that answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const run = openRun({ name: 'made.acrdrive', bytes: madeRun().bytes, carData: allCarData(), setups: {} });

test('task 8: the weight values are absent: their checks failed', () => {
  const ids = ['weight.frontShare', 'weight.leftShare', 'weight.loadTransfer'];
  assert.deepEqual(listMeasurements({ group: 'weight' }).map(m => m.id), ids);
  for (const id of ids) {
    assert.equal(measurement(id).absent, 'could not be checked', id);
    assert.throws(() => valuesOf(run, measurement(id)), e => e instanceof AnalysisError && e.code === 'not-known' && e.message === measurement(id).text);
    assert.match(measurement(id).text, /tyre\.load is the game's own/);
  }
});
