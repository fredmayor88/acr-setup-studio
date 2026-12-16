// The driver's inputs as the game recorded them: pedals, steering and gear; and, worked out from them (Task 8), how fast
// the pedals and the steering move. Pure.
//
// How each sign and unit was confirmed on the recorded runs (Task 6 report; research/game-assumptions.md):
// - gas, brake: 0 to 1 on every run (0 released, 1 pressed fully).
// - clutch: 1 while driving in gear and 0 at the lowest point of every gear change (all 26 runs): 1 is engaged.
// - steerAngle: positive to the right (game-assumptions.md: r = -0.999 against the wheels' own direction); its scale is
//   the game's own: 21 to 35 degrees at the front wheels per unit, by car; it reached -1 and never passed it.
// - gear: 0 reverse, 1 neutral, 2 first (game-assumptions.md, gearText).
//
// Worked out (Task 8; tools/check_analysis.mjs, Task 8 report):
// - driver.throttleSpeed, brakeSpeed, steeringSpeed: the change over the records within SPEED_HALF_S each way, over the
//   time between the first and the last of them (the pedals and the steering are sent about 100 times a second, every
//   third record or so). Check C16: against the least-squares slope over twice as long.
// Not given (measurements.js lists them as absent), as their checks failed: both pedals at once and neither pedal (5 % on
// a pedal is not where the tyres feel it on every run, C17), and countersteer (steering away from the way the car turns is
// mostly not a slide with the nose in, C18).
// Not built here: the steering's reversals and the gear changes' revs and time are counts and one value per change, not a
// value per record (Task 8 report).
import { recorded } from './recorded.js';

const game = { group: 'driver', source: 'game', per: 'car', needs: [] };
const calc = { group: 'driver', source: 'calculated', per: 'car', needs: [] };
export const SPEED_HALF_S = 0.025; // the input speeds: the change over this long each way (s)

/** How fast a column of one value per record changes, per second, times scale; NaN where the records within SPEED_HALF_S
 *  each way span less than 1.2 x SPEED_HALF_S (a hole in the run, or its ends). */
const speedOf = (column, scale) => run => {
  const { n, t: T } = run.cols, X = run.cols[column], out = new Float32Array(n).fill(NaN);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    while (T[a] < T[i] - SPEED_HALF_S - 1e-9) a++;
    if (b < i) b = i;
    while (b + 1 < n && T[b + 1] <= T[i] + SPEED_HALF_S + 1e-9) b++;
    const dt = T[b] - T[a];
    if (dt >= 1.2 * SPEED_HALF_S) out[i] = (X[b] - X[a]) / dt * scale;
  }
  return out;
};

export const MEASUREMENTS = [
  { ...game, id: 'driver.throttle', unit: '%', sign: '0 released, 100 pressed fully',
    text: 'The throttle pedal in percent, 0 released and 100 pressed fully.',
    get: recorded({ column: 'gas', label: 'throttle', scale: 100 }) },
  { ...game, id: 'driver.brake', unit: '%', sign: '0 released, 100 pressed fully',
    text: 'The brake pedal in percent, 0 released and 100 pressed fully.',
    get: recorded({ column: 'brake', label: 'brake', scale: 100 }) },
  { ...game, id: 'driver.clutch', unit: '%', sign: '100 engaged, 0 open',
    text: 'The clutch as the game sends it, in percent: 100 engaged, 0 open. In the recorded runs it is 100 while driving in gear and falls to 0 in every gear change.',
    get: recorded({ column: 'clutch', label: 'clutch', scale: 100 }) },
  { ...game, id: 'driver.steering', unit: '%', sign: 'positive to the right', decimals: 1,
    text: 'The steering as the game sends it, in percent of the game\'s own scale, positive to the right and negative to the left. 100 % turns the front wheels by about 21 to 35 degrees, depending on the car.',
    get: recorded({ column: 'steerAngle', label: 'steering', scale: 100 }) },
  { ...game, id: 'driver.gear', unit: '', sign: '-1 reverse, 0 neutral, 1 first gear', decimals: 2,
    text: 'The gear as the dashboard shows it: 1 is first gear, 0 neutral and -1 reverse.',
    get: recorded({ column: 'gear', label: 'gear', add: -1 }) },
  { ...calc, id: 'driver.throttleSpeed', unit: '%/s', sign: 'positive pressing, negative releasing',
    text: 'How fast the throttle pedal moves, in percent of its travel per second: positive while it is pressed further, negative while it is released.',
    get: speedOf('gas', 100) },
  { ...calc, id: 'driver.brakeSpeed', unit: '%/s', sign: 'positive pressing, negative releasing',
    text: 'How fast the brake pedal moves, in percent of its travel per second: positive while it is pressed further, negative while it is released.',
    get: speedOf('brake', 100) },
  { ...calc, id: 'driver.steeringSpeed', unit: '%/s', sign: 'positive turning to the right',
    text: 'How fast the steering turns, in percent of the game\'s steering scale (driver.steering) per second: positive turning to the right, negative to the left.',
    get: speedOf('steerAngle', 100) },
];
