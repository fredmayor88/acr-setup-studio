// The drivetrain (Task 9): the engine's revs as the game recorded them, and, worked out from them and the wheels' speeds,
// the revs over the driven wheels' speed, each axle's left wheel's speed less its right one's, and on a car that drives all
// four wheels the front axle's speed less the rear's. The force each tyre drives with is the game's fx (tyre.forceAlong,
// groups/tyres.js). Pure.
//
// How each was confirmed or checked on the 26 recorded runs (Task 9 report; research/game-assumptions.md):
// - rpms: the engine's speed in revolutions a minute (game-assumptions.md: the dashboard's number).
// - The driven wheels: the axles with a differential setting in the car's setups data (Differentials.Front, .Rear). On
//   every run under full throttle (gas and clutch 0.99 or more, a forward gear, 30 km/h or more; check C24) the median fx
//   of exactly those wheels is positive (841 to 2,736 N) and of the others negative (-32 to -81 N). The car data's own
//   `axle` field is not used: it says 'Rear' for four-wheel-driven cars too.
// - wheelAngularSpeed: rad/s, positive forwards (game-assumptions.md).
// A value that is only arithmetic on values the game recorded, each with a confirmed sign and unit, is given when its text
// says that arithmetic and claims nothing more (Task 8, second part). Its check is a hand-worked test.
// - drivetrain.engineOverWheels: rpms over the driven wheels' mean speed in rpm; none under WHEELS_TURN_RPM. Known not to
//   follow from it (check D2 in the Task 9 report): record by record it is not the gear's ratio. In each gear with the
//   clutch engaged and the driven wheels within 3 % slip, its median is within 1 % of the gearing file's ratio in 92 of
//   94 gears, but its spread (p90 over p10) is above 1.02 in most gears with 300 such records or more (up to 1.25).
// - drivetrain.wheelSpeedDifference: each axle's left wheel's speed less its right one's, in rpm.
// - drivetrain.axleSpeedDifference (Task 9 fix 1): on a car with both axles driven, the front wheels' mean speed less the
//   rear wheels' mean speed, in rpm; not known on a car that drives one axle.
// Not given (measurements.js lists them as absent; the Task 9 report has the numbers): the gear's ratio worked out from the
// run (its spread above), the power the tyres put on the road and the power lost in wheelspin, and the drivetrain's loss:
// the driven tyres' fx times their rim speed against the engine curve's power at the recorded revs, under full throttle,
// is 0.61 to 0.88 of it (median per run), with r 0.03 to 0.76 between the two, so neither where the power goes nor the
// loss could be checked.
import { AnalysisError } from '../errors.js';

export const WHEELS_TURN_RPM = 10; // drivetrain.engineOverWheels: no value while the driven wheels turn slower (rpm)
const RPM = 60 / (2 * Math.PI);

/** The wheels (0 fl, 1 fr, 2 rl, 3 rr) of the axles with a differential setting in a car's setups data; [] for none. */
export function drivenWheels(data) {
  const axles = new Set((data?.params ?? []).filter(p => p.id.startsWith('Differentials.')).map(p => p.id.split('.')[1]));
  return [...(axles.has('Front') ? [0, 1] : []), ...(axles.has('Rear') ? [2, 3] : [])];
}

function engineOverWheels(run) {
  const wheels = drivenWheels(run.car.data);
  if (!wheels.length) throw new AnalysisError('not-known', `The ${run.slug}'s data has no differential, so its driven wheels are not known.`);
  const { n, rpms, wheelAngularSpeed: W } = run.cols, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const k of wheels) sum += W[i * 4 + k];
    const wheel = sum / wheels.length * RPM;
    out[i] = wheel >= WHEELS_TURN_RPM ? rpms[i] / wheel : Number.NaN;
  }
  return out;
}

function axleSpeedDifference(run) {
  const wheels = drivenWheels(run.car.data);
  if (!wheels.length) throw new AnalysisError('not-known', `The ${run.slug}'s data has no differential, so its driven wheels are not known.`);
  if (wheels.length < 4) throw new AnalysisError('not-known', `The ${run.slug} drives only its ${wheels[0] === 0 ? 'front' : 'rear'} wheels, so there are not two driven axles to compare.`);
  const { n, wheelAngularSpeed: W } = run.cols, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = ((W[i * 4] + W[i * 4 + 1]) / 2 - (W[i * 4 + 2] + W[i * 4 + 3]) / 2) * RPM;
  return out;
}

function wheelSpeedDifference(run) {
  const { n, wheelAngularSpeed: W } = run.cols, out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    out[i * 2] = (W[i * 4] - W[i * 4 + 1]) * RPM;
    out[i * 2 + 1] = (W[i * 4 + 2] - W[i * 4 + 3]) * RPM;
  }
  return out;
}

export const MEASUREMENTS = [
  { group: 'drivetrain', source: 'game', per: 'car', needs: [], id: 'drivetrain.engineSpeed', unit: 'rpm', sign: '',
    text: 'The engine\'s speed in revolutions per minute, as the game sends it (the dashboard\'s number).',
    get: run => Float32Array.from(run.cols.rpms) },
  { group: 'drivetrain', source: 'calculated', per: 'car', needs: ['car'], id: 'drivetrain.engineOverWheels', unit: '', sign: '', decimals: 3,
    text: 'The engine\'s speed divided by the driven wheels\' mean speed (the axles with a differential), both as the game sends them; it is given in neutral and with the clutch open too, and there is no value while those wheels turn slower than 10 rpm. Record by record it is not the gear\'s ratio: within one gear it spreads by more than 2 % on most recorded runs.',
    get: engineOverWheels },
  { group: 'drivetrain', source: 'calculated', per: 'axle', needs: [], id: 'drivetrain.wheelSpeedDifference', unit: 'rpm', sign: 'positive with the left wheel faster',
    text: 'Each axle\'s left wheel\'s speed less its right wheel\'s, in revolutions per minute, as the game sends them; positive with the left wheel turning faster forwards.',
    get: wheelSpeedDifference },
  { group: 'drivetrain', source: 'calculated', per: 'car', needs: ['car'], id: 'drivetrain.axleSpeedDifference', unit: 'rpm', sign: 'positive with the front wheels faster',
    text: 'The front wheels\' mean speed less the rear wheels\' mean speed, in revolutions per minute, as the game sends them, on a car that drives all four wheels (both axles have a differential); positive with the front wheels turning faster forwards.',
    get: axleSpeedDifference },
];
