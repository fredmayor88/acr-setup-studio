// The car's balance, from the game's recorded slip angles (Task 8, second part): the size of the front axle's slip angle
// less the rear's. Pure.
//
// A value that is only arithmetic on values the game recorded, each with a confirmed sign and unit, is given when its text
// says that arithmetic and claims nothing more (Task 8, second part). Its check is a hand-worked test.
// - balance.frontMinusRearSlipAngle: each axle's slip angle is its tyres' recorded ones weighted by their loads (the tyres
//   with load only); the value is the front's size less the rear's (degrees), the sides not looked at; none below
//   TRAVEL_KMH (Task 8 fix 1), where the slip angles of a standing or creeping car say nothing. Known not to follow
//   from it: in a spin the game's slip angle stays within 90 degrees and lags the tyres' movement (checks C9 and C10, kept
//   as findings in tools/check_analysis.mjs), so there it says nothing about the car.
// Not given (measurements.js lists them as absent): the steering beyond what the turning needs (it says the same as this
// one, less directly, and its check failed: C11), the delay from steering to turning (two halves of a run differ: C12).
import { TRAVEL_KMH, wheelHasLoad } from '../../setups/telemetry.js';

const DEG = 180 / Math.PI;

function frontMinusRearSlipAngle(run) {
  const { n, slipAngle: A, wheelLoad: W, speedKmh: V } = run.cols, out = new Float32Array(n);
  const axle = (i, a) => {
    let sum = 0, load = 0;
    for (const k of [a * 2, a * 2 + 1]) if (wheelHasLoad(W[i * 4 + k])) { sum += A[i * 4 + k] * W[i * 4 + k]; load += W[i * 4 + k]; }
    return load > 0 ? Math.abs(sum / load) : NaN;
  };
  for (let i = 0; i < n; i++) out[i] = V[i] >= TRAVEL_KMH ? (axle(i, 0) - axle(i, 1)) * DEG : NaN;
  return out;
}

export const MEASUREMENTS = [
  { group: 'balance', source: 'calculated', per: 'car', needs: ['tyres'], id: 'balance.frontMinusRearSlipAngle', unit: '°',
    sign: 'positive when the front axle slips at the larger angle',
    text: 'The size of the front axle\'s slip angle less the size of the rear\'s, in degrees, each axle\'s the game\'s slip angles of its tyres weighted by their loads: positive when the front slips at the larger angle, negative when the rear does, whichever side each slips to; no value below 5 km/h or with both tyres of an axle in the air. In a spin the game\'s slip angle stays within 90 degrees, so there it says nothing about the car.',
    get: frontMinusRearSlipAngle },
];
