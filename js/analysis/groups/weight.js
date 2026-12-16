// Where the tyres' recorded loads sit (Task 8, second part): the front and the left share and each axle's left less right,
// over the page's weight bar's window. Pure.
//
// A value that is only arithmetic on values the game recorded, each with a confirmed sign and unit, is given when its text
// says that arithmetic and claims nothing more (Task 8, second part). Its check is a hand-worked test and agreement with
// the page, which shows the same shares.
// - weight.frontShare, weight.leftShare, weight.leftMinusRight: derived.js weightShares over WEIGHT_WINDOW_S (0.5 s), the
//   page's weight bar's own calculation (Task 8 fix 1: one calculation for both): the front (left) tyres' loads summed over
//   the records within 0.25 s each way, over all four tyres' loads summed over the same records, and each axle's left
//   tyre's load less its right one's, the mean over them; a load of 0 or less counts 0; no value where the loads add up
//   to less than 50 N a record, or one is not a number.
// The texts say only that, and what task-8-round2 names as known not to follow: from moment to moment the recorded loads
// do not follow the car's acceleration (check C13, kept as a finding in tools/check_analysis.mjs). weight.loadTransfer
// stays absent (measurements.js).
import { WEIGHT_WINDOW_S, weightShares } from '../../setups/derived.js';

/** The three over the window, every record: { front, left (percent or NaN), diff: Float32Array(n * 2) (N or NaN) }. */
function windowed(run) {
  return run.memo('weight:shares', () => {
    const w = weightShares(run.cols.t, run.cols.wheelLoad, WEIGHT_WINDOW_S);
    return { front: Float32Array.from(w.front, v => 100 * v), left: Float32Array.from(w.left, v => 100 * v), diff: Float32Array.from(w.leftMinusRight) };
  });
}

const calc = { group: 'weight', source: 'calculated', needs: [] };
const KNOWN = 'From moment to moment the recorded loads do not follow the car\'s acceleration.';

export const MEASUREMENTS = [
  { ...calc, per: 'car', id: 'weight.frontShare', unit: '%', sign: '',
    text: `The front tyres' share of the four tyres' recorded loads over 0.5 s (0.25 s each way), in percent; a wheel in the air counts 0. ${KNOWN}`,
    get: run => windowed(run).front },
  { ...calc, per: 'car', id: 'weight.leftShare', unit: '%', sign: '',
    text: `The left tyres' share of the four tyres' recorded loads over 0.5 s (0.25 s each way), in percent; a wheel in the air counts 0. ${KNOWN}`,
    get: run => windowed(run).left },
  { ...calc, per: 'axle', id: 'weight.leftMinusRight', unit: 'N', sign: 'positive with more load on the left tyre',
    text: `Each axle's left tyre's recorded load less its right tyre's, in newtons, the mean over 0.5 s (0.25 s each way); positive with more load on the left, and a wheel in the air counts 0. ${KNOWN}`,
    get: run => windowed(run).diff },
];
