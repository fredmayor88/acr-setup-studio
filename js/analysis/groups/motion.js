// The car's movement: as the game recorded it (speed, accelerations, turning speeds, pitch and roll), and worked out from it
// (where the car is on the ground, its slide angle and slide score, its roll and pitch against the road). Pure.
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
// known. Its first and third (sideways and forward speed) check the slide angle (tools/check_analysis.mjs).
//
// Worked out (Task 8), each checked on the recorded runs with tools/check_analysis.mjs (its numbers: the Task 8 report):
// - motion.positionX, positionY: place.js placeOf, the page's map line (the middle of the four contact points) seen from
//   above the right way round, a record far from the path left out. Checked: the car's left is its forward turned left
//   (as the page's map draws it), every corner's side has the yaw rate's sign, the length along them is the speed's.
// - motion.slideAngle: the page's direction of travel (telemetry.js slideAt: the path of the middle of the four contact
//   points) against the car's long axis, the angle of its slide chart and slide score, with a sign. Checked against the
//   game's own speed in the car (localVelocity: to its left, forward), which is the centre of mass's: moved to the middle
//   of the contact points by the car data's front share (that middle lies 0.04 to 0.29 m ahead of or behind it, by car).
// - motion.slideScore: the page's slide score (telemetry.js allSlides) of the slide a record is in.
// - Both have no value where the records the direction of travel looks over (5 each way) hold a step of more than
//   TRAVEL_HOLE_S (Task 8 minor A): the page reads such a hole as a straight line, and keeps doing so (a run recorded at a
//   low rate would otherwise show no direction at all on the page).
// - motion.rollToRoad, pitchToRoad: the recorded roll and pitch less the road's slopes (groups/road.js). Checked against
//   the suspension's and the tyres' compression left against right and front against rear.
// Not given (measurements.js lists it as absent): the radius of the path at each record (corners.js's 20 m curvature):
// against the speed over the yaw rate over the same 20 m it is within 15 % on only 53 to 92 % of the records of a run (the
// corners list keeps each corner's radius).
import { DEG, recorded, recordedOf3 } from './recorded.js';
import { placeOf } from '../place.js';
import { slopesOf } from './road.js';
import { TRAVEL_HOLE_S, allSlides, slideAt } from '../../setups/telemetry.js';

const game = { group: 'motion', source: 'game', per: 'car', needs: [] };
const calc = { group: 'motion', source: 'calculated', per: 'car', needs: [] };

/** One of placeOf's two coordinates as a measurement's values. */
const placeAxis = axis => run => Float32Array.from(placeOf(run)[axis]);

// The page's direction of travel (telemetry.js travel) looks over this many records each way; the page reads it across a
// hole in the recording as a straight line, so the analysis gives no value where those records hold a hole (Task 8 minor A)
const TRAVEL_RECORDS = 5;

/** For each record, whether the records the direction of travel looks over (TRAVEL_RECORDS each way, within the run) hold
 *  a step of more than TRAVEL_HOLE_S. */
function nearHole(run) {
  return run.memo('motion:nearHole', () => {
    const { n, t: T } = run.cols, out = new Uint8Array(n);
    for (let j = 0; j + 1 < n; j++) {
      if (!(T[j + 1] - T[j] > TRAVEL_HOLE_S + 1e-9)) continue;
      // the step from j to j + 1 lies in the span of records j + 1 - TRAVEL_RECORDS to j + TRAVEL_RECORDS
      out.fill(1, Math.max(0, j + 1 - TRAVEL_RECORDS), Math.min(n, j + TRAVEL_RECORDS + 1));
    }
    return out;
  });
}

/** motion.slideAngle: atan2 of the page's sideways and forward speed (slideAt), the sideways turned so that moving to the
 *  car's right is positive; NaN where the page has no direction of travel (below 5 km/h: slideAt gives 0 and 0 there) and
 *  where the records it looks over hold a hole (nearHole). */
function slideAngle(run) {
  const n = run.cols.n, out = new Float32Array(n), hole = nearHole(run);
  for (let i = 0; i < n; i++) {
    if (hole[i]) { out[i] = Number.NaN; continue; }
    const { side, ahead } = slideAt(run.cols, i);
    out[i] = side === 0 && ahead === 0 ? Number.NaN : Math.atan2(-side, ahead) * DEG;
  }
  return out;
}

/** motion.slideScore: each record of a slide (allSlides, from..to) its slide's score, 0 elsewhere; NaN for every record of
 *  a slide in which some record is near a hole (nearHole), and for a record near a hole outside a slide. */
function slideScore(run) {
  const out = new Float32Array(run.cols.n), hole = nearHole(run);
  for (let i = 0; i < out.length; i++) if (hole[i]) out[i] = Number.NaN;
  for (const s of allSlides(run.cols)) {
    let holed = false;
    for (let i = s.from; i <= s.to && !holed; i++) holed = hole[i] === 1;
    out.fill(holed ? Number.NaN : s.score, s.from, s.to + 1);
  }
  return out;
}

/** The body's angle (column `column`, rad) less the road's slope (%, `which` of slopesOf) as an angle, in degrees. */
const toRoad = (column, which) => run => {
  const A = run.cols[column], S = slopesOf(run)[which], out = new Float32Array(run.cols.n);
  for (let i = 0; i < out.length; i++) out[i] = (A[i] - Math.atan(S[i] / 100)) * DEG;
  return out;
};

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
  { ...calc, id: 'motion.positionX', unit: 'm', sign: 'positive to the right on the map',
    text: 'Where the car is on the ground seen from above, in metres across the map from the game\'s own zero: the middle of where its '
      + 'four tyres touch the road, as the page\'s map. With motion.positionY it draws the path the right way round (a right-hand bend '
      + 'turns right); a record far from the path (one wrong record) has no value.',
    get: placeAxis('x') },
  { ...calc, id: 'motion.positionY', unit: 'm', sign: 'positive up the map',
    text: 'Where the car is on the ground seen from above, in metres up the map from the game\'s own zero. With motion.positionX '
      + 'it draws the path the right way round (a right-hand bend turns right); a record far from the path (one wrong record) has no value.',
    get: placeAxis('y') },
  { ...calc, id: 'motion.slideAngle', unit: '°', wraps: 360, sign: 'positive when the car moves to the right of where it points',
    text: 'The angle between where the car points and where the middle of its four tyres moves, in degrees, as the page\'s slide chart, '
      + 'positive when the car moves to the right of where it points (its nose to the left of its path, as in a slide through a left-hand '
      + 'bend), negative the other way, beyond 90 when it moves backwards, and no value below 5 km/h. In a tight turn it is not 0 even '
      + 'without any slide, as the middle of the car moves at an angle to the car there of about half the wheelbase over the turn\'s radius '
      + '(10 to 15 degrees in a hairpin at walking pace), and no value next to a hole in the recording.',
    get: slideAngle },
  { ...calc, id: 'motion.slideScore', unit: '', decimals: 1, sign: '',
    text: 'The page\'s score of the slide the car is in at that moment (at least 0.3 s with the slide angle over 5 degrees), 0 outside '
      + 'a slide. Each sideways metre of the slide counts once at a slide angle of 10 degrees and twice at 20, less when the angle goes '
      + 'up and down more than once, a slide that ends with the car standing scores 0, and a slide with a hole in the recording has no value.',
    get: slideScore },
  { ...calc, id: 'motion.rollToRoad', unit: '°', sign: 'positive left side down',
    text: 'The body\'s roll against the road under it, in degrees, positive with its left side nearer the road: the roll (motion.roll) '
      + 'less the road\'s slope across the car (road.slopeAcross).',
    get: toRoad('roll', 'across') },
  { ...calc, id: 'motion.pitchToRoad', unit: '°', sign: 'positive nose up',
    text: 'The body\'s pitch against the road under it, in degrees, positive with its nose further from the road: the pitch '
      + '(motion.pitch) less the road\'s slope along the car (road.slopeAlong).',
    get: toRoad('pitch', 'along') },
];
