// The driver's inputs as the game recorded them: pedals, steering and gear; and, worked out from them (Task 8), how fast
// the pedals and the steering move, both pedals at once, neither pedal, and countersteer. Steering reversals and gear
// changes are kinds of event (events.js). Pure.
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
// A value that is only arithmetic on values the game recorded, each with a confirmed sign and unit, is given when its text
// says that arithmetic and claims nothing more (Task 8, second part). Its check is a hand-worked test.
// - driver.pedalOverlap, driver.coasting: both pedals at PEDAL_ON or more; both under it while the car moves at TRAVEL_KMH
//   or more. Known not to follow from them (check C17, kept as a finding): a pedal at 5 % is not where the tyres feel it on
//   every run.
// - driver.countersteer: the rear axle slides by COUNTER_SLIDE_DEG or more (the angle between where the car points and
//   where the middle of its two rear contact points moves, telemetry.js travel for those two; up to 90 degrees: not moving
//   backwards) and the steering, COUNTER_MIN or more, points to the side the rear moves towards (both angles positive to
//   the right). By the two signs alone. None within TRAVEL_SPAN records of a hole of more than TRAVEL_HOLE_S (Task 8 fix 1). The rear axle, not the four contact
//   points' middle (motion.slideAngle): in a hairpin at walking pace the middle of a car that does not slide at all moves
//   10 to 15 degrees off its axis, and on the recorded runs that showed up as countersteer at full lock into the turn (Task
//   8 report: places looked at on the runs). Rear wheels that do not steer move along the car's axis unless it slides.
import { recorded } from './recorded.js';
import { TRAVEL_HOLE_S, TRAVEL_KMH, travel } from '../../setups/telemetry.js';
import { levelFrame } from '../../setups/replay.js';

const game = { group: 'driver', source: 'game', per: 'car', needs: [] };
const calc = { group: 'driver', source: 'calculated', per: 'car', needs: [] };
export const SPEED_HALF_S = 0.025; // the input speeds: the change over this long each way (s)
export const PEDAL_ON = 0.05; // a pedal at this or more is pressed (0 to 1)
export const COUNTER_MIN = 0.02; // countersteer: the steering at least this far the way the car moves (the game's scale)
export const COUNTER_SLIDE_DEG = 5; // countersteer: the rear axle's slide angle at least this (degrees)
const REAR = [2, 3];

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

function pedalOverlap(run) {
  const { n, gas, brake } = run.cols, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = gas[i] >= PEDAL_ON && brake[i] >= PEDAL_ON ? 100 : 0;
  return out;
}

function coasting(run) {
  const { n, gas, brake, speedKmh: V } = run.cols, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = !(V[i] >= TRAVEL_KMH) ? NaN : gas[i] < PEDAL_ON && brake[i] < PEDAL_ON ? 100 : 0;
  return out;
}

function countersteer(run) {
  const c = run.cols, S = c.steerAngle, out = new Float32Array(c.n);
  for (let i = 0; i < c.n; i++) {
    const move = travel(c, i, levelFrame(c, i), REAR, TRAVEL_HOLE_S);
    if (!move) { out[i] = NaN; continue; }
    const a = Math.atan2(-move.dir[0], move.dir[2]) * 180 / Math.PI; // positive moving to the right of where the car points
    out[i] = Math.abs(a) >= COUNTER_SLIDE_DEG && Math.abs(a) <= 90 && Math.abs(S[i]) >= COUNTER_MIN && Math.sign(S[i]) === Math.sign(a) ? 100 : 0;
  }
  return out;
}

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
  { ...calc, id: 'driver.pedalOverlap', unit: '%', sign: '', decimals: 1,
    text: 'Whether both pedals are pressed at once: 100 while the throttle and the brake are both at 5 % or more, else 0. Its mean over a part of the run is the share of that time with both at 5 % or more.',
    get: pedalOverlap },
  { ...calc, id: 'driver.coasting', unit: '%', sign: '', decimals: 1,
    text: 'Whether neither pedal is pressed while the car moves: 100 while the throttle and the brake are both under 5 % and the car moves at 5 km/h or more, else 0; no value slower. Its mean over a part of the run is the share of that time with both under 5 %.',
    get: coasting },
  { ...calc, id: 'driver.countersteer', unit: '%', sign: '', decimals: 1,
    text: 'Whether the driver countersteers: 100 while the rear axle slides by 5 to 90 degrees (the angle between where the car points and where the middle of its rear tyres moves) and the steering, at 2 % or more, points to the side the rear moves towards; else 0, and no value below 5 km/h or within 5 records of a hole of more than 0.05 s in the recording. Its mean over a part of the run is the share of that time.',
    get: countersteer },
];
