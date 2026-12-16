// Task 8: where the tyres' recorded loads sit (js/analysis/groups/weight.js): the front and the left share and each axle's
// left less right, over the page's weight bar's window (0.5 s). On made-up runs (testlib/analysisRun.js), never on the
// player's runs. Known answers are worked out by hand from how the made-up run makes its loads (its top comment: the load
// at rest of each wheel, moved lengthways by mass x acceleration x cgHeight / wheelbase and sideways per axle by its share
// of mass x acceleration x cgHeight / its track), and checked against the page's own functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { WEIGHT_WINDOW_S, frontShareAround, leftShareAround, weightShares } from '../js/setups/derived.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';
import { readFileSync } from 'node:fs';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
const MIDDLE = 8.5 + 3.927 / 2; // the middle of the 50 m right-hand corner, 8 m/s² to the right (s); 0.25 s each way is in it
const BRAKING = 17.05; // braking at 8 m/s² in a straight line, 16.427 to 17.677 s; 0.25 s each way is in it

const made = madeRun(), K = made.known, rest = K.model.staticLoad, all = rest.reduce((a, b) => a + b, 0);
const m = K.model.mass, h = K.cgHeight, sf = K.model.frontShare;

test('task 8, second part: weight.frontShare is the front tyres\' share of the recorded loads over 0.5 s, in percent', () => {
  const run = open(made), F = values(run, 'weight.frontShare');
  // the corner moves load across, not along: the front's share at rest
  near(F[at(run, MIDDLE)], 100 * (rest[0] + rest[1]) / all, 1e-3, 'in the corner');
  // braking at 8 m/s²: the front gains m x 8 x h / wheelbase
  near(F[at(run, BRAKING)], 100 * (rest[0] + rest[1] + m * 8 * h / K.wheelbase) / all, 1e-3, 'braking');
});

test('task 8, second part: weight.leftShare is the left tyres\' share of the recorded loads over 0.5 s, in percent', () => {
  const run = open(made), S = values(run, 'weight.leftShare');
  // the right-hand corner moves each axle's share of m x 8 x h over its track onto the left (outer) tyre
  const moved = m * 8 * h * (sf / K.track.front + (1 - sf) / K.track.rear);
  near(S[at(run, MIDDLE)], 100 * (all / 2 + moved) / all, 1e-3, 'in the corner');
  near(S[at(run, BRAKING)], 50, 1e-3, 'braking straight');
});

test('task 8, second part: weight.leftMinusRight is each axle\'s left tyre\'s recorded load less its right one\'s over 0.5 s', () => {
  const run = open(made), D = values(run, 'weight.leftMinusRight'), i = at(run, MIDDLE);
  // in the right-hand corner the left tyre of each axle has its share of m x 8 x h over the track more, the right one less
  near(D[i * 2], 2 * sf * m * 8 * h / K.track.front, 0.1, 'front');
  near(D[i * 2 + 1], 2 * (1 - sf) * m * 8 * h / K.track.rear, 0.1, 'rear');
  near(D[at(run, BRAKING) * 2], 0, 1e-3, 'braking straight');
  assert.equal(measurement('weight.leftMinusRight').per, 'axle');
});

test('task 8, second part: the shares are the page\'s weight bar\'s, record for record', () => {
  // a run with holes in its loads: one wheel lifted for a moment and a stretch of wheels with no load
  const cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  for (let i = 0; i < cols.n; i++) if (cols.t[i] >= 7.2 && cols.t[i] < 7.3) cols.wheelLoad[i * 4 + 1] = -5;
  for (let i = 0; i < cols.n * 4; i++) if (cols.t[i >> 2] >= 7.6 && cols.t[i >> 2] < 8.4) cols.wheelLoad[i] = 0;
  const run = open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  const F = values(run, 'weight.frontShare'), S = values(run, 'weight.leftShare'), { t, wheelLoad } = run.cols;
  for (let i = 0; i < run.cols.n; i += 97) {
    for (const [V, page, what] of [[F, frontShareAround, 'front'], [S, leftShareAround, 'left']]) {
      const p = page(t, wheelLoad, i, WEIGHT_WINDOW_S);
      if (p === null) assert.ok(Number.isNaN(V[i]), `${what} at ${i}: none`);
      else near(V[i], 100 * p, 1e-3, `${what} at ${i}`);
    }
  }
  // 0.8 s without load on any wheel: in its middle the 0.5 s holds no load, so none of the three has a value
  const D = values(run, 'weight.leftMinusRight'), mid = at(run, 8);
  assert.ok(Number.isNaN(F[mid]) && Number.isNaN(S[mid]) && Number.isNaN(D[mid * 2]) && Number.isNaN(D[mid * 2 + 1]), 'no load');
  for (const id of ['weight.frontShare', 'weight.leftShare', 'weight.leftMinusRight']) {
    assert.deepEqual([...measurement(id).needs], [], id);
    assert.match(measurement(id).text, /0\.5 s/, id);
  }
});

test('task 8, second part: weight.loadTransfer is absent and names the three that are given', () => {
  const m = measurement('weight.loadTransfer');
  assert.equal(m.absent, 'could not be checked');
  assert.match(m.text, /weight\.leftMinusRight/);
  assert.throws(() => values(open(made), 'weight.loadTransfer'), e => e instanceof AnalysisError && e.code === 'not-known');
});

// The page's weight bar before Task 8 fix 1, as it was (derived.js frontShareAround, round 98), kept here only to compare
// the one whole-run calculation with it: the page's numbers must not change.
function oldShareAround(t, load, i, window, mine = k => k < 2) {
  const half = window / 2 + 1e-9;
  let a = i, b = i;
  while (a > 0 && t[i] - t[a - 1] <= half) a--;
  while (b < t.length - 1 && t[b + 1] - t[i] <= half) b++;
  let front = 0, all = 0;
  for (let j = a; j <= b; j++) {
    for (let k = 0; k < 4; k++) {
      const v = load[j * 4 + k];
      if (!Number.isFinite(v)) return null;
      if (v <= 0) continue;
      all += v;
      if (mine(k)) front += v;
    }
  }
  return all < 50 * (b - a + 1) ? null : Math.max(0, Math.min(1, front / all));
}

test('task 8 fix 1: one calculation of the weight shares, the page\'s numbers the same as before, with wheels in the air and a hole', () => {
  // made data: the made-up run's loads, one wheel in the air for a moment, all four for a jump, a load that is not a
  // number, and a hole of 0.4 s in the recording (the records from 6.0 to 6.4 s taken out)
  const made = madeRun(), src = made.cols, keep = [];
  for (let i = 0; i < src.n; i++) if (!(src.t[i] > 6.0 && src.t[i] < 6.4)) keep.push(i);
  const t = Float64Array.from(keep, i => src.t[i]), load = new Float32Array(keep.length * 4);
  keep.forEach((i, j) => { for (let k = 0; k < 4; k++) load[j * 4 + k] = src.wheelLoad[i * 4 + k]; });
  for (let j = 0; j < t.length; j++) {
    if (t[j] >= 7.2 && t[j] < 7.3) load[j * 4 + 1] = -5;
    if (t[j] >= 9.0 && t[j] < 9.01) load[j * 4 + 2] = Number.NaN;
  }
  assert.ok(t.some((x, j) => j > 0 && x - t[j - 1] > 0.3), 'a hole');
  const W = weightShares(t, load, WEIGHT_WINDOW_S);
  let none = 0;
  for (let i = 0; i < t.length; i += 7) {
    for (const [mine, mineNew, page, what] of [[k => k < 2, W.front, frontShareAround, 'front'], [k => k % 2 === 0, W.left, leftShareAround, 'left']]) {
      const old = oldShareAround(t, load, i, WEIGHT_WINDOW_S, mine), now = page(t, load, i, WEIGHT_WINDOW_S);
      if (old === null) { assert.equal(now, null, `${what} at ${i}`); assert.ok(Number.isNaN(mineNew[i])); none++; continue; }
      near(now, old, 1e-9, `${what} at ${i}`);
      assert.equal(Math.round(100 * now), Math.round(100 * old), `${what} at ${i}: the page's whole percent`);
      assert.equal(mineNew[i], now, `${what} at ${i}: the page reads the whole-run calculation`);
    }
  }
  assert.ok(none > 0, 'records with no share (the jump, the load that is not a number)');
  // the run analysis reads the same calculation
  assert.match(readFileSync(new URL('../js/analysis/groups/weight.js', import.meta.url), 'utf8'), /weightShares\(/);
});

test('task 8 fix 1: the weight texts say the recorded loads over 0.5 s and that from moment to moment they do not follow the acceleration, nothing more', () => {
  for (const id of ['weight.frontShare', 'weight.leftShare', 'weight.leftMinusRight']) {
    const text = measurement(id).text;
    assert.match(text, /recorded loads? .*over 0\.5 s/, id);
    assert.match(text, /From moment to moment the recorded loads do not follow the car's acceleration\.$/, id);
    assert.doesNotMatch(text, /weight goes|page|less than 0\.5 s/, id);
  }
});
