// The stage's records (telemetry.js stageSpan): the one choice of the stage's start and finish for the page's slides and
// the analysis (js/analysis/run.js), and the slides counted on the stage alone. Made-up runs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stageSpan } from '../js/setups/telemetry.js';
import { openRun } from '../js/analysis/run.js';
import { decodeRun } from '../js/setups/runfile.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const DEG = Math.PI / 180;
/** A run of `kmh`, 20 records per piece of 0.05 s (dt 0.0025), one slide angle in degrees per piece: the path turns
 *  with the angle, the nose does not (as test/telemetry.test.js slideRun). */
function slideRun(angles, kmh = 360) {
  const n = angles.length * 20, cols = { n, heading: new Float32Array(n), speedKmh: new Float32Array(n).fill(kmh),
    tyreContactPoint: new Float32Array(n * 12), accG: new Float32Array(n * 3), t: Float64Array.from({ length: n }, (_, i) => i * 0.0025) };
  let x = 0, z = 0;
  for (let r = 0; r < n; r++) {
    const a = angles[Math.floor(r / 20)] * DEG;
    for (const [w, along, across] of [[0, 1.1, 0.7], [1, 1.1, -0.7], [2, -1.1, 0.7], [3, -1.1, -0.7]]) {
      cols.tyreContactPoint[r * 12 + w * 3] = x + across;
      cols.tyreContactPoint[r * 12 + w * 3 + 2] = z + along;
    }
    x += Math.sin(a) * 0.025; z += Math.cos(a) * 0.025;
  }
  return cols;
}
/** Pieces from..to (both included) at `deg`, the rest straight, `count` pieces in all. */
const angles = (count, ...parts) => Array.from({ length: count }, (_, p) => parts.find(([a, b]) => p >= a && p <= b)?.[2] ?? 0);
/** A clock that runs from record `from` (0 before it, back to `zero`) to record `to`, in steps of 10 ms every 4 records
 *  (0.01 s), then stands on its last time. */
function clockRun(S, zero, from, to) {
  for (let i = zero; i < from; i++) S[i] = 0;
  for (let i = from; i <= to; i++) S[i] = Math.floor((i - from + 1) / 4) * 10 + 10;
  return S;
}

test('stageSpan: no clock, or one that never rises: null; an earlier stage\'s time standing at the start is no attempt', () => {
  const c = slideRun(angles(40));
  assert.equal(stageSpan(c), null);
  assert.equal(stageSpan({ ...c, stageMs: new Int32Array(c.n).fill(-1) }), null);
  assert.equal(stageSpan({ ...c, stageMs: new Int32Array(c.n) }), null, 'a clock at 0 throughout');
  const S = new Int32Array(c.n).fill(48367);
  clockRun(S, 100, 300, c.n - 1);
  const sp = stageSpan({ ...c, stageMs: S });
  assert.deepEqual([sp.from, sp.to, sp.k, sp.attempts.length], [299, c.n - 1, 0, 1]);
});

test('stageSpan: of two attempts the last finished one, else the one whose clock rose most', () => {
  const c = slideRun(angles(120));
  // the first attempt runs 0.5 s and drops to 0 (a restart); the second runs 2.5 s, then stands 2 s to the end (finished)
  const S = new Int32Array(c.n);
  clockRun(S, 0, 100, 299);
  clockRun(S, 300, 400, 1399);
  for (let i = 1400; i < c.n; i++) S[i] = S[1399];
  let sp = stageSpan({ ...c, stageMs: S });
  assert.equal(sp.attempts.length, 2);
  assert.equal(sp.k, 1);
  assert.equal(sp.from, 399);
  assert.equal(S[sp.to], S[c.n - 1]);
  assert.ok(S[sp.to - 1] < S[sp.to], 'to: the first record of the final time');
  assert.ok(sp.attempts[1].finished);
  // the second ends without a finish and rose less than the first: the first counts
  const T = new Int32Array(c.n);
  clockRun(T, 0, 100, 1399);
  clockRun(T, 1400, 1500, 1700);
  sp = stageSpan({ ...c, stageMs: T });
  assert.deepEqual([sp.k, sp.from, sp.attempts.some(a => a.finished)], [0, 99, false]);
});

test('stageSpan: the analysis\'s run reads the same stage', () => {
  const made = madeRun(), cols = decodeRun(made.bytes).cols;
  const run = openRun({ name: made.name, bytes: made.bytes, carData: allCarData(), setups: {} });
  const span = stageSpan(cols);
  assert.deepEqual([span.from, span.to], [run.fileFrom, run.fileTo]);
});
