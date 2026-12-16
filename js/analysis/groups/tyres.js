// Each tyre as the game recorded it: load, pressure, wheel speed, slip, forces, aligning torque, temperature. Squash, force
// over load, share of the limit slip, grip used and slip angle from the movement come with Tasks 8 and 10. Pure.
//
// How each sign and unit was confirmed on the 26 recorded runs, above 30 km/h (Task 6 report; game-assumptions.md):
// - slipAngle: in radians, minus the angle from where the tyre points (tyreContactHeading, backwards) to where its contact
//   point moves: r -0.99 to -0.999, slope -0.99 to -1.03 on 24 runs (on the other two, b-5 and c-6, the same within
//   20 degrees). So it is positive when the tyre moves to the right of where it points. fy has its sign: r 0.47 to 0.92.
// - fx: positive on the driven wheels under full throttle (rear on the rear-driven cars, front on the front-driven, all four on
//   the four-wheel-driven) and negative on all four braking, on every run; newtons (the summed forces give the car's mass
//   per g).
// - fy: positive to the car's left (game-assumptions.md).
// - mz: its sign is opposite to fy's (mz / fy: median -0.019 to -0.044 m on every run, a few centimetres, as a tyre's
//   trail): newton metres.
// - slipRatio: share of the road's speed, positive spin (game-assumptions.md).
// - wheelLoad newtons with the hub's weight, 0 or less in the air; wheelsPressure psi, the setup's at the start;
//   wheelAngularSpeed rad/s positive forwards (game-assumptions.md).
// - In the air (wheelLoad 0 or less, 56,790 wheel-records of the 26 runs) fx, fy, mz, slipRatio and slipAngle are all
//   exactly 0. A force of 0 is true there; a slip of 0 is not (the wheel slips over nothing), so the slips have no value
//   where the wheel has no load, by the page's own rule (telemetry.js wheelHasLoad, as the slip a moment shows).
// - slipAngle stays within 87 degrees on every run (b-5 and c-6 come closest), so it never goes round.
// - tyreCoreTemperature kelvin. tyreTemp holds the same numbers (in 23 runs in every record, in three others all but 2 to 4
//   records, at most 0.0004 K apart), so it is not given twice.
import { recorded } from './recorded.js';
import { wheelHasLoad } from '../../setups/telemetry.js';

const game = { group: 'tyres', source: 'game', per: 'wheel', needs: [] };
const tyres = { ...game, needs: ['tyres'] };
const onTheGround = { column: 'wheelLoad', label: 'wheel loads', rule: wheelHasLoad };

export const MEASUREMENTS = [
  { ...game, id: 'tyre.load', unit: 'N', sign: '',
    text: 'The force between the tyre and the road in newtons, the wheel\'s own weight included; 0 or less when the wheel is in the air.',
    get: recorded({ column: 'wheelLoad', label: 'wheel loads' }) },
  { ...game, id: 'tyre.pressure', unit: 'psi', sign: '',
    text: 'The tyre\'s pressure in psi as the game sends it; at the start it is the setup\'s pressure.',
    get: recorded({ column: 'wheelsPressure', label: 'tyre pressures' }) },
  { ...game, id: 'tyre.wheelSpeed', unit: 'rpm', sign: 'positive rolling forwards',
    text: 'How fast the wheel turns in revolutions per minute, positive rolling forwards.',
    get: recorded({ column: 'wheelAngularSpeed', label: 'wheel speeds', scale: 60 / (2 * Math.PI) }) },
  { ...tyres, id: 'tyre.slipRatio', unit: '%', sign: 'positive spin, negative lock', decimals: 2,
    text: 'How much faster (positive, wheelspin) or slower (negative, locking) the wheel turns than the road under it moves, in percent of the road\'s speed: 0 rolling freely and -100 locked. It has no value while the wheel is in the air (no load on it).',
    get: recorded({ column: 'slipRatio', label: 'slip ratio', scale: 100, when: onTheGround }) },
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
];
