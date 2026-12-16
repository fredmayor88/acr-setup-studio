// The share of the limit slip (spec, "Grip used and unused"): how near each tyre is to its limit slip, from the game's own
// slip angle and slip ratio and the limit angle and limit ratio of the run's tyres (the car's game data, the compound of
// the setup the model works with). 1 is the limit. Task 10's grip values are built on it; Task 8 gives no measurement of
// its own from it. Pure: no browser and no Node.
//
// A tyre's share: hypot(tan(slip angle) / tan(limit angle), slip ratio / limit ratio), no value where the wheel has no load
// (in the air the game's slips are 0, which is not true). An axle's: its two tyres' shares weighted by their loads, over the
// records within SLIDE_SMOOTH_S / 2 each way (a box of 0.1 s, as the spec's slide.py), no value where no tyre of the axle
// has a load in that window.
//
// The limit angle is the file's base value: the game moves it between limitAngle x limitAngleMin and x limitAngleMax by a
// rule that is not known (task 1), which is why the spec gives these for dry roads only.
import { AnalysisError } from './errors.js';
import { compoundOf } from '../setups/given.js';

export const SLIDE_SMOOTH_S = 0.1; // the box an axle's share is smoothed over (s)
const DEG = Math.PI / 180;

/** The run's tyres' limits: { angle: [front, rear] (rad), ratio: [front, rear] }; not-known when the data lacks them. */
function limitsOf(run) {
  const comp = compoundOf(run.car.game, run.setup.compound);
  const grip = ['front', 'rear'].map(w => comp?.[w]?.tyre?.grip ?? {});
  if (!grip.every(g => g.limitAngle > 0 && g.limitRatio > 0)) {
    throw new AnalysisError('not-known', 'The limit slip angle and slip ratio of this car\'s tyres are not in its data, so how near a tyre is to its limit slip is not known.');
  }
  return { angle: grip.map(g => g.limitAngle * DEG), ratio: grip.map(g => g.limitRatio) };
}

/**
 * Each tyre's and each axle's share of the limit slip in a run: { wheel: Float32Array(n * 4), axle: Float32Array(n * 2) },
 * NaN where there is none. Needs the tyres' slip ('tyres') and the setup's tyres ('model'); worked out once per run.
 */
export function slideShares(run) {
  run.need('model');
  run.need('tyres');
  return run.memo('slide:share', () => {
    const { n, t: T, slipAngle: SA, slipRatio: SR, wheelLoad: W } = run.cols;
    const lim = limitsOf(run), tanLim = lim.angle.map(Math.tan);
    const wheel = new Float32Array(n * 4), axle = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, a = k >> 1;
        wheel[j] = W[j] > 0 ? Math.hypot(Math.tan(SA[j]) / tanLim[a], SR[j] / lim.ratio[a]) : NaN;
      }
    }
    // the box: a running sum of share x load and of load per axle over the records within half the box each way
    const half = SLIDE_SMOOTH_S / 2 + 1e-9, sum = new Float64Array(4); // front share x load, front load, rear ..., rear ...
    const count = [0, 0]; // tyres with a load in the window, per axle (a running sum of loads never gets back to exactly 0); a share that is not a number never enters
    const add = (i, s) => {
      for (let a = 0; a < 2; a++) {
        for (const k of [a * 2, a * 2 + 1]) {
          const l = W[i * 4 + k];
          if (l > 0 && Number.isFinite(wheel[i * 4 + k])) { sum[a * 2] += s * wheel[i * 4 + k] * l; sum[a * 2 + 1] += s * l; count[a] += s; }
        }
      }
    };
    let lo = 0, hi = 0; // the window is lo..hi-1
    for (let i = 0; i < n; i++) {
      while (hi < n && T[hi] <= T[i] + half) add(hi++, 1);
      while (T[lo] < T[i] - half) add(lo++, -1);
      for (let a = 0; a < 2; a++) {
        axle[i * 2 + a] = count[a] > 0 ? Math.max(0, sum[a * 2]) / sum[a * 2 + 1] : NaN;
      }
    }
    return { wheel, axle };
  });
}
