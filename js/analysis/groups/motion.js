// The car's movement as the game recorded it: speed, accelerations, turning speeds, pitch and roll. Position, slide angle,
// slide score, corner radius and the body against the road come with Task 8. Pure.
//
// How each sign and unit was confirmed on the 26 recorded runs, above 30 km/h (Task 6 report):
// (Two runs hold a crash of up to 460 g, which spoils their correlations; they are left out of the ranges below.)
// - accG[2] (along): against the speed's change, slope 0.99 to 1.01 on 20 runs and 0.81 to 1.04 on four more, r 0.85 to
//   0.996: g, positive speeding up.
// - accG[0] (sideways): positive with the line's bend to the left on every run (r 0.47 to 0.96 from the contact points'
//   second difference); in g, as the tyres' summed forces give the same newtons per g sideways and along (within 4 to
//   8 %).
// - accG[1] (vertical): against the change of the vertical speed (velocity's y), slope 1.00 to 1.09, and 0 at a standstill
//   on every run: g without gravity, -1 in free fall.
// - localAngularVel[1]: -(change of heading) on every run (r -0.97 to -1.00, slope -1.00); the heading grows turning
//   right, so this is positive turning left. In rad/s.
// - localAngularVel[0]: -(change of pitch), r -0.90 to -0.996; localAngularVel[2]: -(change of roll), r -0.96 to -0.994.
//   Their sign is turned here, so the pitch rate has the pitch's sign and the roll rate the roll's.
// - pitch positive nose up, roll positive left side down, in radians (research/game-assumptions.md).
// - speedKmh: its sum over time gives the line's length within 0.2 % on 25 runs: km/h.
// Not given: localVelocity's second value, which does not follow the vertical speed (r -0.08 to -0.23): its meaning is not
// known. Its first and third (sideways and forward speed) are left to Task 8's slide angle.
import { DEG, recorded, recordedOf3 } from './recorded.js';

const game = { group: 'motion', source: 'game', per: 'car', needs: [] };

export const MEASUREMENTS = [
  { ...game, id: 'motion.speed', unit: 'km/h', sign: '',
    text: 'The car\'s speed in km/h, as the game sends it.',
    get: recorded({ column: 'speedKmh', label: 'speed' }) },
  { ...game, id: 'motion.gAlong', unit: 'g', sign: 'positive speeding up, negative slowing down',
    text: 'The car\'s acceleration along its length in g, positive when it speeds up and negative when it slows down.',
    get: recordedOf3({ column: 'accG', index: 2, label: 'acceleration' }) },
  { ...game, id: 'motion.gSideways', unit: 'g', sign: 'positive when the path bends to the left',
    text: 'The car\'s sideways acceleration in g, positive when its path bends to the left and negative when it bends to the right.',
    get: recordedOf3({ column: 'accG', index: 0, label: 'acceleration' }) },
  { ...game, id: 'motion.gVertical', unit: 'g', sign: 'positive pushed upwards, -1 in free fall',
    text: 'The car\'s vertical acceleration in g with gravity left out: 0 at rest and -1 in free fall. It is positive when the car is pushed upwards, as at a landing or in a dip.',
    get: recordedOf3({ column: 'accG', index: 1, label: 'acceleration' }) },
  { ...game, id: 'motion.yawRate', unit: '°/s', sign: 'positive turning left',
    text: 'How fast the car turns about its vertical axis, in degrees per second, positive turning to the left and negative to the right.',
    get: recordedOf3({ column: 'localAngularVel', index: 1, label: 'turning speeds', scale: DEG }) },
  { ...game, id: 'motion.pitchRate', unit: '°/s', sign: 'positive while the nose rises',
    text: 'How fast the car pitches, in degrees per second, positive while its nose rises and negative while it drops.',
    get: recordedOf3({ column: 'localAngularVel', index: 0, label: 'turning speeds', scale: -DEG }) },
  { ...game, id: 'motion.rollRate', unit: '°/s', sign: 'positive while the left side drops',
    text: 'How fast the car rolls, in degrees per second, positive while its left side drops and negative while its right side drops.',
    get: recordedOf3({ column: 'localAngularVel', index: 2, label: 'turning speeds', scale: -DEG }) },
  { ...game, id: 'motion.pitch', unit: '°', sign: 'positive nose up',
    text: 'The car\'s pitch in degrees against the level, positive nose up, so a slope along the road counts too.',
    get: recorded({ column: 'pitch', label: 'pitch', scale: DEG }) },
  { ...game, id: 'motion.roll', unit: '°', sign: 'positive left side down',
    text: 'The car\'s roll in degrees against the level, positive with its left side down, so a road sloping across counts too.',
    get: recorded({ column: 'roll', label: 'roll', scale: DEG }) },
];
