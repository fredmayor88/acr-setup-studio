// The road under the car: its height, its slope along and across the car, crests and dips, and the air's and the road's
// temperature. Worked out from the four tyres' contact points (where each tyre touches the road), or recorded. Pure.
//
// How each was checked on the 26 recorded runs (Task 7 report), in the stage:
// - road.height, the middle of the four contact points' heights: its change over each second against the car's vertical
//   speed (velocity's y) summed over that second: r 0.996 to 1.000, slope 0.98 to 1.00.
// - road.slopeAlong, from the front pair's middle against the rear pair's: against the height's change over the 10 m of
//   path around the record, above 20 km/h: r 0.91 to 0.997 (0.81 on a run with a spin), slope 0.95 to 1.11, a typical
//   difference within 0.14 %. The car's length and its path part where it slides.
// - road.slopeAcross, from the left pair's middle against the right pair's: against the slope the tyres' contact normals
//   give across the car: r 0.87 to 0.98, slope 0.78 to 1.01 (the normals are each tyre's own patch, the points the whole
//   width of the car).
// - road.crest, how far the road at a place stands above the straight line from CREST_M behind to CREST_M ahead: its
//   curvature times the speed squared against the vertical g over the same 20 m, above 40 km/h: r 0.74 to 0.83 (0.24 on
//   a run with crashes), slope 0.74 to 0.90; the springs move the body too.
// - road.airTemp and road.roadTemp: the game sends kelvin, 283 to 306 K on the recorded runs (10 to 33 °C); the two are
//   the same within 0.1 K on every one of them.
// Not given (measurements.js lists them as absent): roughness and the bumps under each wheel. The contact points'
// heights about their mean over 1 to 5 m of path do not follow how fast the wheels move up and down on every recorded run
// (r from -0.08 to 0.82, about 0 on one), so they could not be checked.
import { distanceOf } from '../along.js';
import { placeOf } from '../place.js';
import { recorded } from './recorded.js';

export const CREST_M = 10; // road.crest: the straight line from this far behind to this far ahead (m)
const KELVIN = 273.15;

const calc = { group: 'road', source: 'calculated', per: 'car', needs: [] };
const game = { group: 'road', source: 'game', per: 'car', needs: [] };

/** For each record with a place (place.js placeOf), fn(P, o) of its contact points (o = record * 12); NaN without one. */
const fromPoints = fn => run => {
  const { n, tyreContactPoint: P } = run.cols, X = placeOf(run).x, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Number.isNaN(X[i]) ? Number.NaN : fn(P, i * 12);
  return out;
};
const middle = (P, a, b, k) => (P[a + k] + P[b + k]) / 2;
/** The rise from point pair (a1, b1) to (a2, b2) over the horizontal distance between their middles, in percent. */
function rise(P, a1, b1, a2, b2) {
  const run = Math.hypot(middle(P, a2, b2, 0) - middle(P, a1, b1, 0), middle(P, a2, b2, 2) - middle(P, a1, b1, 2));
  return 100 * (middle(P, a2, b2, 1) - middle(P, a1, b1, 1)) / run;
}
const height = (P, o) => (P[o + 1] + P[o + 4] + P[o + 7] + P[o + 10]) / 4;

/** road.crest: the height above the chord from CREST_M behind to CREST_M ahead (m); NaN where the path does not reach. */
function crest(run) {
  const n = run.cols.n, H = run.memo('value:road.height', () => fromPoints(height)(run)), D = distanceOf(run), out = new Float32Array(n).fill(Number.NaN);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && D[a + 1] <= D[i] - CREST_M) a++;
    if (b < i) b = i;
    while (b < n - 1 && D[b] < D[i] + CREST_M) b++;
    if (!(D[i] - D[a] >= CREST_M - 0.5) || !(D[b] - D[i] >= CREST_M - 0.5)) continue; // the path does not reach (0.5 m: a record's step at speed)
    const f = (D[i] - D[a]) / (D[b] - D[a]);
    out[i] = H[i] - (H[a] + f * (H[b] - H[a]));
  }
  return out;
}

const slopeAlong = fromPoints((P, o) => rise(P, o + 6, o + 9, o, o + 3));
const slopeAcross = fromPoints((P, o) => rise(P, o, o + 6, o + 3, o + 9));
/** road.slopeAlong's and road.slopeAcross's values (%), worked out once per run under the table's own keys: the body's
 *  pitch and roll against the road (groups/motion.js) read them. -> { along, across } */
export function slopesOf(run) {
  return { along: run.memo('value:road.slopeAlong', slopeAlong), across: run.memo('value:road.slopeAcross', slopeAcross) };
}

export const MEASUREMENTS = [
  { ...calc, id: 'road.height', unit: 'm', sign: 'positive higher',
    text: 'The road\'s height under the car in metres, the middle of where its four tyres touch the road. Only its changes mean '
      + 'something: the height is the game\'s, from its own zero.',
    get: fromPoints(height) },
  { ...calc, id: 'road.slopeAlong', unit: '%', sign: 'positive uphill',
    text: 'The road\'s slope along the car in percent (metres up per 100 m), from where its front and its rear tyres touch the road: '
      + 'positive uphill and negative downhill.',
    get: slopeAlong },
  { ...calc, id: 'road.slopeAcross', unit: '%', sign: 'positive when the road falls to the car\'s left',
    text: 'The road\'s slope across the car in percent, from where its left and its right tyres touch the road: positive when the '
      + 'road falls to the car\'s left, negative when it falls to its right (as the roll\'s sign).',
    get: slopeAcross },
  { ...calc, id: 'road.crest', unit: 'm', decimals: 3, sign: 'positive on a crest, negative in a dip',
    text: `How far the road under the car stands above the straight line from ${CREST_M} m behind to ${CREST_M} m ahead along the path, `
      + 'in metres: positive on a crest and negative in a dip.',
    get: crest },
  { ...game, id: 'road.airTemp', unit: '°C', sign: '',
    text: 'The air\'s temperature in °C, as the game sends it.',
    get: recorded({ column: 'airTemp', label: 'air temperature', add: -KELVIN }) },
  { ...game, id: 'road.roadTemp', unit: '°C', sign: '',
    text: 'The road\'s temperature in °C, as the game sends it.',
    get: recorded({ column: 'roadTemp', label: 'road temperature', add: -KELVIN }) },
];
