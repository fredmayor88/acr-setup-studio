// Where the tyres' recorded loads sit (Task 8, second part): the front and the left share and each axle's left less right,
// over the page's weight bar's window. Pure.
//
// A value that is only arithmetic on values the game recorded, each with a confirmed sign and unit, is given when its text
// says that arithmetic and claims nothing more (Task 8, second part). Its check is a hand-worked test and agreement with
// the page, which shows the same shares.
// - weight.frontShare, weight.leftShare: the page's weight bar (derived.js frontShareAround, leftShareAround over
//   WEIGHT_WINDOW_S, 0.5 s) for every record in one pass: the front (left) tyres' loads summed over the records within
//   0.25 s each way, over all four tyres' loads summed over the same records; a load of 0 or less counts 0; no value where
//   the loads add up to less than 50 N a record, or one is not a number.
// - weight.leftMinusRight: per axle, its left tyre's load less its right one's, the mean over the same records (a load of 0
//   or less counts 0), with the same rule for no value.
// Known not to follow from them (check C13, kept as a finding in tools/check_analysis.mjs): from one record to the next the
// loads do not follow the car's acceleration; over 0.5 s they do (Task 8 report). weight.loadTransfer stays absent: its
// split into springs, bars, stops, dampers and links waits for Task 9 (the replay gives no damper forces).
import { WEIGHT_WINDOW_S } from '../../setups/derived.js';

const LEAST_N = 50; // derived.js frontShareAround: less load than this per record (the mean) is no share

/** The three over the window, every record: { front, left (shares 0..1 or NaN), diff: Float32Array(n * 2) (N or NaN) }. */
function windowed(run) {
  return run.memo('weight:shares', () => {
    const { n, t: T, wheelLoad: W } = run.cols, half = WEIGHT_WINDOW_S / 2 + 1e-9; // 1e-9: the rounding of t
    const front = new Float32Array(n), left = new Float32Array(n), diff = new Float32Array(n * 2);
    // running sums over the records a..b: all, front, left, front left less right, rear left less right; and the loads
    // that are not numbers
    const sum = new Float64Array(5);
    let odd = 0, a = 0, b = -1;
    const add = (j, s) => {
      for (let k = 0; k < 4; k++) {
        const v = W[j * 4 + k];
        if (!Number.isFinite(v)) { odd += s; continue; }
        if (v <= 0) continue;
        sum[0] += s * v;
        if (k < 2) sum[1] += s * v;
        if (k % 2 === 0) sum[2] += s * v;
        sum[3 + (k >> 1)] += (k % 2 === 0 ? s : -s) * v;
      }
    };
    for (let i = 0; i < n; i++) {
      while (b + 1 < n && T[b + 1] - T[i] <= half) add(++b, 1);
      while (T[i] - T[a] > half) add(a++, -1);
      const count = b - a + 1;
      if (odd > 0 || sum[0] < LEAST_N * count) { front[i] = left[i] = diff[i * 2] = diff[i * 2 + 1] = NaN; continue; }
      front[i] = 100 * Math.max(0, Math.min(1, sum[1] / sum[0]));
      left[i] = 100 * Math.max(0, Math.min(1, sum[2] / sum[0]));
      diff[i * 2] = sum[3] / count;
      diff[i * 2 + 1] = sum[4] / count;
    }
    return { front, left, diff };
  });
}

const calc = { group: 'weight', source: 'calculated', needs: [] };
const KNOWN = 'From one moment to the next the recorded loads do not follow the car\'s acceleration, so over less than 0.5 s it is not where the car\'s weight goes.';

export const MEASUREMENTS = [
  { ...calc, per: 'car', id: 'weight.frontShare', unit: '%', sign: '',
    text: `The front tyres' share of the four tyres' recorded loads over 0.5 s (0.25 s each way, as the page's weight bar), in percent; a wheel in the air counts 0. ${KNOWN}`,
    get: run => windowed(run).front },
  { ...calc, per: 'car', id: 'weight.leftShare', unit: '%', sign: '',
    text: `The left tyres' share of the four tyres' recorded loads over 0.5 s (0.25 s each way, as the page's weight bar), in percent; a wheel in the air counts 0. ${KNOWN}`,
    get: run => windowed(run).left },
  { ...calc, per: 'axle', id: 'weight.leftMinusRight', unit: 'N', sign: 'positive with more load on the left tyre',
    text: `Each axle's left tyre's recorded load less its right tyre's, in newtons, the mean over 0.5 s (0.25 s each way); positive with more load on the left, and a wheel in the air counts 0. ${KNOWN}`,
    get: run => windowed(run).diff },
];
