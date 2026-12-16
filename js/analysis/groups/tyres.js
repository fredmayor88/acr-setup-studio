// Each tyre as the game recorded it: load, pressure, wheel speed, slip, forces, aligning torque, temperature; and, worked
// out, whether the wheel is off the road and the size of its force over its load; and the share of the
// limit slip per tyre and axle (js/analysis/slide.js) and grip used per axle (js/analysis/grip.js), which take the
// arguments "road" and "tyre" (measurements.js valuesOf). Pure.
//
// How each sign and unit was confirmed on the 26 recorded runs, above 30 km/h (game-assumptions.md):
// - slipAngle: in radians, minus the angle from where the tyre points (tyreContactHeading, backwards) to where its contact
//   point moves: r -0.99 to -0.999, slope -0.99 to -1.03 on 24 runs (on the other two, a Fulvia's and a Delta S4's, the same within
//   20 degrees). So it is positive when the tyre moves to the right of where it points. fy has its sign: r 0.47 to 0.92.
// - fx: positive on the driven wheels under full throttle (rear on the rear-driven cars, front on the front-driven, all four on
//   the four-wheel-driven) and negative on all four braking, on every run; newtons (the summed forces give the car's mass
//   per g).
// - fy: positive to the car's left (game-assumptions.md).
// - mz: its sign is opposite to fy's (mz / fy: median -0.019 to -0.044 m on every run, a few centimetres, as a tyre's
//   trail): newton metres.
// - slipRatio: share of the road's speed, positive spin (game-assumptions.md) while the wheel moves forwards; the game turns
//   its sign round while the wheel moves backwards over the ground, so tyre.slipRatio is telemetry.js wheelSlipRatio's,
//   with the sign turned back there.
// - wheelLoad newtons with the hub's weight, 0 or less in the air; wheelsPressure psi, the setup's at the start;
//   wheelAngularSpeed rad/s positive forwards (game-assumptions.md).
// - In the air (wheelLoad 0 or less, 56,790 wheel-records of the 26 runs) fx, fy, mz, slipRatio and slipAngle are all
//   exactly 0. A force of 0 is true there; a slip of 0 is not (the wheel slips over nothing), so the slips have no value
//   where the wheel has no load, by the page's own rule (telemetry.js wheelHasLoad, as the slip a moment shows).
// - slipAngle stays within 87 degrees on every run (a Fulvia's and a Delta S4's come closest), so it never goes round.
// - tyreCoreTemperature kelvin. tyreTemp holds the same numbers (in 23 runs in every record, in three others all but 2 to 4
//   records, at most 0.0004 K apart), so it is not given twice.
//
// Worked out (tools/check_analysis.mjs):
// - tyre.inAir: 100 where the wheel's load is 0 or less (the page's rule, wheelHasLoad). Check C7 on the 26 runs: there the
//   game's fx and fy are exactly 0 on all 56,790 wheel-records. The four stretches of 0.1 s or more with all four wheels
//   off the road are all in crashes: three fall (mean vertical g -0.96 to -1.02), one is the body against something (-0.12),
//   so the text says off the road, not in the air.
// - tyre.forceOverLoad: hypot(fx, fy) / load, the game's own values and nothing more (a value that is
//   only arithmetic on recorded values says that arithmetic and claims nothing more). None under FORCE_LOAD_MIN, where the
//   ratio is only noise. Known not to follow from it (check C8, kept as a finding): record by record the four tyres' summed
//   loads do not follow the car's vertical acceleration (slope 0.43 to 0.91), so it is not the grip the car moves by. Their
//   summed forces do add up: along the car over 0.1 s, and across it once gravity's pull across the road is taken off
//   (research/game-assumptions.md, accG).
// Not given (measurements.js lists them as absent), as their checks failed:
// - the slip angle from the tyres' movement (for runs without the game's): it matches the game's on 24 runs, but in the
//   spins of two the game's stays within 90 degrees and lags it (e.g. 9 against 25 degrees);
// - the tyre's squash: the game's wheel speed and slip ratio go with the unloaded radius, so nothing in the data shows it.
import { recorded } from './recorded.js';
import { wheelHasLoad, wheelSlipRatio } from '../../setups/telemetry.js';
import { gripNote, gripValues } from '../grip.js';

const game = { group: 'tyres', source: 'game', per: 'wheel', needs: [] };
const tyres = { ...game, needs: ['tyres'] };
const onTheGround = { column: 'wheelLoad', label: 'wheel loads', rule: wheelHasLoad };
// the grip values (js/analysis/grip.js): they need the road and the tyres, which the game does not send
const grip = { group: 'tyres', source: 'calculated', needs: ['tyres', 'car'], args: ['road', 'tyre', 'tyreConfirmed'] };
const ARGS = 'It needs the arguments "road" (only "dry" is known so far) and "tyre" (the tyres fitted), as the game records neither, and '
  + 'it is not known when the run\'s forces do not fit those tyres, unless "tyreConfirmed" is the value the refusal named, sent once the player confirmed them.';

export const FORCE_LOAD_MIN = 1200; // tyre.forceOverLoad: no value on a smaller load (N), the spec's grip part's number

/** The size of a tyre's recorded force (along and across the wheel) over its recorded load; none under FORCE_LOAD_MIN. */
function forceOverLoad(run) {
  const { fx, fy, wheelLoad: W } = run.cols, out = new Float32Array(W.length);
  for (let j = 0; j < W.length; j++) out[j] = W[j] >= FORCE_LOAD_MIN ? Math.hypot(fx[j], fy[j]) / W[j] : NaN;
  return out;
}

/** 100 where a wheel has no load (off the road), 0 where it has. */
function inAir(run) {
  const W = run.cols.wheelLoad, out = new Float32Array(W.length);
  for (let j = 0; j < W.length; j++) out[j] = Number.isNaN(W[j]) ? NaN : wheelHasLoad(W[j]) ? 0 : 100;
  return out;
}

export const MEASUREMENTS = [
  { ...game, id: 'tyre.load', unit: 'N', sign: '',
    text: 'The force between the tyre and the road in newtons, the wheel\'s own weight included; 0 or less when the wheel is in the air. '
      + 'Its spread in measure shows how steadily the tyre is pressed to the road.',
    get: recorded({ column: 'wheelLoad', label: 'wheel loads' }) },
  { ...game, id: 'tyre.pressure', unit: 'psi', sign: '',
    text: 'The tyre\'s pressure in psi as the game sends it; at the start it is the setup\'s pressure.',
    get: recorded({ column: 'wheelsPressure', label: 'tyre pressures' }) },
  { ...game, id: 'tyre.wheelSpeed', unit: 'rpm', sign: 'positive rolling forwards',
    text: 'How fast the wheel turns in revolutions per minute, positive rolling forwards.',
    get: recorded({ column: 'wheelAngularSpeed', label: 'wheel speeds', scale: 60 / (2 * Math.PI) }) },
  { ...tyres, id: 'tyre.slipRatio', unit: '%', sign: 'positive spin, negative lock', decimals: 2,
    text: 'How much faster (positive, wheelspin) or slower (negative, locking) the wheel turns than the road under it moves, in percent of the road\'s speed, forwards and backwards alike: 0 rolling freely, -100 locked and never past it (the game\'s value lags a wheel whose turning changes quickly: under -102 it is -100 on a wheel that does not turn and has no value on one that turns), and no value while the wheel is in the air (no load on it). The game records it with the opposite sign while the wheel moves backwards over the road (0.5 m/s or faster), so there its sign is turned round, except for a wheel that turns forwards while it slides backwards, which has no value (the recorded value cannot tell spin from lock there); a wheel turning slower than 1 rad/s is never counted as spinning.',
    get: recorded({ column: 'slipRatio', label: 'slip ratio', scale: 100, when: onTheGround, source: wheelSlipRatio }) },
  { ...tyres, id: 'tyre.slipAngle', unit: '°', sign: 'positive when the tyre moves to the right of where it points',
    text: 'The angle between where the tyre points and where it moves over the road, in degrees, with no value while the wheel is in the air (no load on it). It is positive when the tyre moves to the right of where it points, which pushes the car to the left.',
    get: recorded({ column: 'slipAngle', label: 'slip angle', scale: 180 / Math.PI, when: onTheGround }) },
  { ...tyres, id: 'tyre.forceAlong', unit: 'N', sign: 'positive pushing the car forwards',
    text: 'The road\'s force on the tyre along the wheel in newtons, positive pushing the car forwards (driving) and negative holding it back (braking); 0 while the wheel is in the air.',
    get: recorded({ column: 'fx', label: 'tyre forces' }) },
  { ...tyres, id: 'tyre.forceSideways', unit: 'N', sign: 'positive pushing the car to the left',
    text: 'The road\'s force on the tyre across the wheel in newtons, positive pushing the car to the left and negative to the right; 0 while the wheel is in the air.',
    get: recorded({ column: 'fy', label: 'tyre forces' }) },
  { ...tyres, id: 'tyre.aligningTorque', unit: 'N·m', sign: 'the opposite of tyre.forceSideways', decimals: 1,
    text: 'The tyre\'s self-aligning torque in newton metres as the game sends it, 0 while the wheel is in the air. Its sign is the opposite of the force across the wheel (tyre.forceSideways).',
    get: recorded({ column: 'mz', label: 'tyres\' aligning torque' }) },
  { ...game, id: 'tyre.temperature', unit: '°C', sign: '',
    text: 'The tyre\'s temperature in °C, one value per tyre, as the game sends it.',
    get: recorded({ column: 'tyreCoreTemperature', label: 'tyres\' temperature', add: -273.15 }) },
  { ...game, source: 'calculated', id: 'tyre.inAir', unit: '%', sign: '', decimals: 1,
    text: 'Whether the wheel is off the road: 100 while its tyre has no load (in the air, or in a crash with the body against something) and 0 on the road. Its mean over a part of the run is the share of that time the wheel was off the road.',
    get: inAir },
  { ...tyres, source: 'calculated', id: 'tyre.forceOverLoad', unit: '', sign: '', decimals: 3,
    text: 'The size of the tyre\'s force along and across the wheel together (tyre.forceAlong, tyre.forceSideways) divided by its load (tyre.load), all three the game\'s own values; no value under a load of 1200 N, where it is only noise. Record by record the four tyres\' loads do not follow the car\'s vertical acceleration, so it is not the grip the car moves by.',
    get: forceOverLoad },
  { ...grip, per: 'wheel', id: 'tyre.slideShare', unit: '', sign: '', decimals: 3,
    text: 'How near the tyre is to its limit slip: hypot(tan(slip angle) / tan(limit angle), slip ratio / limit ratio) with the named tyres\' '
      + `limits from the game's files, 1 at the limit and 0 rolling freely, no value while the wheel is in the air. ${ARGS}`,
    get: (run, args) => gripValues(run, args, 'wheel'), note: (run, args) => gripNote(run, args, 'wheel') },
  { ...grip, per: 'axle', id: 'axle.slideShare', unit: '', sign: '', decimals: 3,
    text: 'How near the axle is to its limit slip: its two tyres\' slide shares (tyre.slideShare) weighted by their loads over 0.1 s, 1 at the '
      + `limit. ${ARGS}`,
    get: (run, args) => gripValues(run, args, 'axle'), note: (run, args) => gripNote(run, args, 'axle') },
  { ...grip, per: 'axle', id: 'axle.gripUsed', unit: '%', sign: '', decimals: 0,
    text: 'The axle\'s tyre forces in percent of the most its tyres gave at that load in this run (a least-squares line of force over load through '
      + 'the moments at its limit, 2 s or more), both over 0.1 s, at most 100 (at the limit) and in steps of 5; none for an axle that never reached '
      + 'its limit, whose most differs by more than 10 % between the stage\'s two halves, or whose force over load there spreads by 30 % or more. '
      + ARGS,
    get: (run, args) => gripValues(run, args, 'used'), note: (run, args) => gripNote(run, args, 'used') },
];
