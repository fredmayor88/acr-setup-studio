// The stage's records (telemetry.js stageSpan): the one choice of the stage's start and finish for the page's slides and
// the analysis (js/analysis/run.js), and the slides counted on the stage alone. Made-up runs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allSlides, mapLine, mapSlides, runLengthM, sidewaysScore, slides, stageSpan } from '../js/setups/telemetry.js';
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

test('slides count the stage only: one going on over the finish up to the finish, one begun before the start from the start; none after', () => {
  // 120 pieces (6 s): slides at pieces 10 to 30 (over the start at piece 20), 70 to 90 (over the finish at piece 80)
  // and 100 to 110 (after it); the clock runs from record 400 to 1599 and stands 2 s on its final time
  const base = slideRun(angles(120, [10, 30, 30], [70, 90, 30], [100, 110, 30]));
  const S = new Int32Array(base.n);
  clockRun(S, 0, 400, 1599);
  for (let i = 1600; i < base.n; i++) S[i] = S[1599];
  const c = { ...base, stageMs: S }, sp = stageSpan(c);
  assert.equal(sp.from, 399);
  const all = allSlides(c);
  assert.equal(all.length, 2);
  assert.equal(all[0].from, sp.from, 'from the start');
  assert.equal(all[1].to, sp.to, 'up to the finish');
  // the whole run (no clock) has the three slides, each longer
  const whole = allSlides(base);
  assert.equal(whole.length, 3);
  assert.ok(whole[0].score > all[0].score && whole[1].score > all[1].score);
  const score = sidewaysScore(c);
  assert.equal(score.total, all[0].score + all[1].score);
  assert.equal(score.distance, runLengthM({ ...c, n: sp.to - sp.from + 1, t: c.t.subarray(sp.from, sp.to + 1), speedKmh: c.speedKmh.subarray(sp.from, sp.to + 1) }),
    'the distance of the stage');
  // the list and the map's band read the same slides
  assert.deepEqual(slides(c, Infinity).map(s => s.from).sort((a, b) => a - b), all.map(s => s.from));
  const rec = mapLine(c).record, band = mapSlides(c);
  for (let j = 0; j < rec.length; j++) if (rec[j] < sp.from || rec[j] > sp.to) assert.equal(band[j], 0, `record ${rec[j]}`);
});

test('slides: the car standing after the finish does not make the slide over the finish failed; under 100 m of stage: no score', () => {
  const base = slideRun(angles(160, [70, 90, 30]));
  // standing (2 km/h) from piece 92 for 0.25 s, after the finish at piece 80
  for (let i = 92 * 20; i < 97 * 20; i++) base.speedKmh[i] = 2;
  assert.ok(allSlides(base)[0].failed, 'the whole run: failed');
  const S = new Int32Array(base.n);
  clockRun(S, 0, 400, 1599);
  for (let i = 1600; i < base.n; i++) S[i] = S[1599];
  const c = { ...base, stageMs: S }, [s] = allSlides(c);
  assert.equal(s.failed, false);
  assert.ok(s.score > 0);
  // the stage is 3 s and the whole run 8 s: at 130 km/h the stage is 108 m, at 100 km/h 83 m (no score), while the whole
  // run is 222 m
  const slow = { ...slideRun(angles(160, [70, 90, 30]), 130), stageMs: S };
  assert.ok(sidewaysScore(slow).distance < 120 && sidewaysScore(slow).distance >= 100, `${sidewaysScore(slow).distance} m`);
  const slower = { ...slideRun(angles(160, [70, 90, 30]), 100), stageMs: S };
  assert.equal(sidewaysScore(slower), null, 'under 100 m of stage');
  assert.ok(runLengthM(slower) >= 100, 'the whole run is longer');
});

test('slides: of two attempts, the one that counts; the analysis\'s run reads the same stage and the same slides', () => {
  const base = slideRun(angles(120, [10, 25, 30], [60, 75, 30]));
  // a first attempt from 100 to 599 with the first slide, a restart, and a second from 800 to the end that rises more
  const S = new Int32Array(base.n);
  clockRun(S, 0, 100, 599);
  clockRun(S, 600, 800, base.n - 1);
  const c = { ...base, stageMs: S }, sp = stageSpan(c);
  assert.deepEqual([sp.k, sp.from, sp.to], [1, 799, base.n - 1]);
  const all = allSlides(c);
  assert.equal(all.length, 1);
  assert.ok(all[0].from >= 1190 && all[0].to <= 1540, `the second slide only: ${all[0].from} to ${all[0].to}`);
  // a made-up run through the analysis: the same records, the same total
  const made = madeRun(), cols = decodeRun(made.bytes).cols;
  const run = openRun({ name: made.name, bytes: made.bytes, carData: allCarData(), setups: {} });
  const span = stageSpan(cols);
  assert.deepEqual([span.from, span.to], [run.fileFrom, run.fileTo]);
  const total = allSlides(run.cols).reduce((a, s) => a + s.score, 0);
  assert.equal(total, sidewaysScore(cols)?.total ?? total);
  assert.deepEqual(allSlides(run.cols).map(s => [s.from + run.fileFrom, s.to + run.fileFrom, s.score]), allSlides(cols).map(s => [s.from, s.to, s.score]));
});
