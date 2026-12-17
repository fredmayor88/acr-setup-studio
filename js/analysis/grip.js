// Grip used and unused grip (spec, "Grip used and unused"): how much of the most its tyres gave each axle used, and the
// places where the driver left grip unused. Pure: no browser and no Node; each value worked out once per run, tyre and road
// (run.memo).
//
// The arguments: the game sends neither the road's surface nor which tyres were fitted, so every question here names both.
// - road: one of ROADS. The slide share, grip used and the places by the slide share are known on 'dry' only: they were
//   tested on dry tarmac and gravel, and on a wet road or snow the tyres' limit slip is not known (on the snow runs tested
//   it came earlier than the data's, and on a wet road whether more water moves it is not known). On 'wet' with the
//   TarmacWet tyres and on 'snow' with the FullSnow tyres unusedGrip finds its places by the run's own force (below); with
//   any other tyres there it is not known, as no run was tested. 'unknown': not known, asking for the road. Missing or not
//   one of ROADS: bad-request.
// - tyre: one of the car's tyre ids (slide.js: the limit slip angle and ratio come from them), or 'unknown': not known, ask
//   the player. Missing, or an id the car does not have: bad-request naming the car's tyres, before any rule of the road.
//   On 'dry' only DRY_TYRES were tested (the dry tarmac and gravel tyres): any other is not known. A tyre whose radius the
//   run's wheels contradict (slide.js tyreRadiusCheck): not known.
// Every answer names the tyre and the road it was worked out for, and says that the game records neither.
//
// The slide share (slide.js slideShares): per tyre hypot(tan(slip angle) / tan(limit angle), slip ratio / limit ratio), 1 at
// the limit; per axle the two tyres' shares weighted by load over 0.1 s.
//
// The limit (limitReached): an axle reached its limit when its tyres spent at least LIMIT_S (2 s) at a slide share over
// LIMIT_FROM (0.8) and under LIMIT_TO (1.5), each with over LIMIT_LOAD_N (1200 N) on it, above LIMIT_KMH (30 km/h): the two
// tyres' time added and halved, inside the stage (run.from..run.to), leaving out a tyre while its wheel moves backwards
// over the ground (telemetry.js wheelAlong, WHEEL_SURE_MS or more: the game's slip angle does not describe the tyre
// there). The most the tyres give: the least-squares line of
// force / load (the recorded fx and fy, hypot, over the recorded load) on load through those tyre-records (the moments at
// the limit), each weighted by its seconds; one line per axle, braking and cornering together.
// How much that most varied: the moments at the limit in the stage's first half (by time, up to the middle
// between its first and last record) and in its second half each give a line; halvesApartPct is their difference at the
// middle load of all the moments (the load with half of their seconds under it), in percent of the one line there. The
// spread: force / load of each moment against the one line at its load, in percent; spreadPct is the width of the middle
// 80 % of the moments (by seconds), from the 10th to the 90th percentile. Halves more than HALVES_APART_PCT (10 %) apart, a
// half with under HALF_LEAST_S (0.5 s) at the limit, a half whose loads do not vary, or a spread of
// SPREAD_MOST_PCT (30 %) or more as the answer rounds it: grip used is not given for that axle, with the reason.
//
// Grip used (gripUsed): per axle and record, its two tyres' force (hypot of fx and fy) over the line at each tyre's load
// times that load, both summed over the records within 0.1 s (as the slide share); the load the line is read at is kept
// within the loads it was drawn through, so it is never stretched past them. In percent. The answers give it per axle
// only where the axle's line holds (above), rounded to USED_STEP (5 %), and a value over 100 as "at the limit"; for an
// axle without it they give the axle's force over its load (the size of its two tyres' forces over their loads, both
// summed over 0.1 s), as tyre.forceOverLoad gives it per tyre.
//
// A place with unused grip (unusedGrip), one rule: at least PLACE_S (0.5 s) of records in a row inside the stage, each
// above PLACE_KMH (30 km/h), with the throttle under PLACE_THROTTLE (95 %), both axles' slide share under PLACE_SLIDE
// (0.30; with gravel tyres PLACE_SLIDE_GRAVEL, 0.25: their force is at its most at about 0.75 to 0.83 of the data's limit
// slip, so 0.30 x 0.78 is as near the limit; set before it was run, on the five gravel runs C25 holds with it, and failed
// on one with 0.30) and each axle with a loaded tyre (a jump or rough ground ends a place). A step of more than
// TRAVEL_HOLE_S (0.05 s) between two records ends a place (a hole in the recording), and the record before it stands for no time. Each
// record stands for the time up to the next one. Places are ordered by the sum over their records of (1 - the larger
// axle's slide share) x its seconds, the most first. A place is on a straight (kind 'straight') when none
// of its records lies in a corner and the path is near straight on all through it: its curvature over 20 m under the one
// corners.js takes for near straight on (a radius of over 1000 m; corners.js straightThrough). Every other place is in a
// corner (kind 'corner'): corner is the corner holding most of its time, or null when it is in no listed corner and the
// path is not straight all through it: a gentle bend (a radius over 400 m or under 30 degrees of turn), or a straight
// with a slight curve or a corner's edge in it. The two kinds are listed apart, as on a straight what is left is
// throttle, not grip.
//
// On a wet road and snow (rule 'share-of-highest-force'), the same but by force: both axles' force over load (over 0.1 s,
// forceLoadReference) under OWN_UNDER (60 %) of that axle's highest in this run (its 99th percentile) in place of the
// slide share, ordered by the sum of (1 - the larger axle's share of its highest) x seconds. A low highest can only take
// places away, so a run that never reached a limit would look better used than it was: the places are given only when an
// axle had GATE_S (3 s) or more at its limit (limitOf's seconds, by the named tyres' limit slip); an axle under it is
// named, as places are missing then. On the runs tested a careful run against itself found 70 to 84 % of the seconds a
// hard run's highest found.
//
// The tyre check by forces (tyreCheck), made on every road after the wheels' size (slide.js tyreRadiusCheck): at small
// slip angles a tyre's force grows in a straight line with the angle, and how steeply depends on the tyre. Per axle, the
// tyre-records inside the stage above CHECK_KMH (30 km/h) with over CHECK_LOAD_N (1200 N) on the tyre, a slip angle of
// CHECK_FROM_DEG to CHECK_TO_DEG (1 to 2 degrees, both ends in) either way, a slip ratio within CHECK_RATIO (0.01) either way
// and the wheel not moving backwards over the ground (telemetry.js wheelAlong, WHEEL_SURE_MS or more); its slope is the
// median (the lower middle value) of force / load / tan(|slip angle|) over them, the same for every tyre named, and its
// seconds the records' seconds, the two tyres' added and halved. Against the named tyre: ratio = slope x tan(limitAngle) /
// (muY0 x gammaY) from the tyre's grip data (muX0 where it lacks muY0, GAMMA_LEAST (2.25, the lowest any tyre has) where
// it lacks gammaY). An axle counts with CHECK_LEAST_S (1 s) or more. No axle that counts: 'not-checked' (the answer is
// given and says so); every axle that counts under FITS_FROM (0.5), or every one over FITS_TO (1.2): 'does-not-fit', and
// grip used and unused grip are not known; anything else: 'fits'. The answer also names the car's other tyres whose
// size does not contradict the run and that fit by the forces (alsoFit), as the check cannot tell them apart. On the 35
// runs it was tested on it refused the right tyre on none.
//
// unusedGrip(run, { road, tyre, most = MOST_PLACES }) -> { run, known: true, road, tyre, rule: 'slide-share', inCorners:
//   [place], onStraights: [place], total: { inCorners, onStraights: { places, seconds } }, limit: { front, rear: { reached,
//   seconds, halvesApartPct?, spreadPct?, noGripUsed? } }, tyreCheck: { forces: 'fits' | 'not-checked', ratio: { front?,
//   rear? } (2 decimals, the axles that count), alsoFit?: [tyre ids] (not with 'not-checked') }, units, note, stage? } |
//   { run, known: false, road, tyre, why }. On a wet road or snow: { run, known: true, road, tyre, rule:
//   'share-of-highest-force', inCorners, onStraights, total, highestForce: { front, rear: { forceOverLoad (2 decimals),
//   limitSeconds (1 decimal; under GATE_S never GATE_S), reachedLimit (GATE_S or more) } }, tyreCheck, units, note, stage? }, a place
//   with forceOfHighestPct: { front, rear } (the mean by time, in steps of USED_STEP) in place of slideShare, gripUsed and
//   forceOverLoad. The note is at most NOTE_MOST (1200) characters, NOTE_BY_FORCE_MOST (1500) by force; units holds how each field is worked out, stage what
//   the run holds of the stage when that is not all of it. Each list at most `most`
//   places. A place: { n, kind, x, y, distance, time, seconds, slideShare, gripUsed?: { front?, rear? }, forceOverLoad?:
//   { front?, rear? }, kmh, throttle, brake, pedals, steering, sidewaysG, corner }: where it starts (x, y: place.js placeOf; distance
//   and time from the stage's start), its seconds, and over its records, each weighted by its seconds: the larger axle's
//   slide share, each axle's grip used or force over load, the speed, the pedals (%), the steering (% of the game's scale,
//   positive to the right), the median size of the sideways acceleration (g); pedals: 'brake', 'throttle', 'both' or 'none', by which pedal is at PEDAL_ON (5 %) or more for
//   more than half of the place's time; corner: the corner holding most of its time, null when most of it lies in none.
// tyreCheck(run, tyre) -> { state: 'fits' | 'does-not-fit' | 'not-checked', ratio, alsoFit?, text }: the check by forces
//   and its sentence (for tools/check_analysis.mjs too).
// limitReached(run, { road, tyre }) -> { front, rear: { reached, seconds, halvesApartPct?, spreadPct? } }; this, gripUsed and
//   unusedGripPlaces answer on a dry road only.
// gripUsed(run, { road, tyre }) -> Float32Array(n * 2): grip used in percent per record and axle (front, rear) from the
//   axle's line wherever it has one, NaN elsewhere; neither rounded nor capped, and also where the halves differ (for the
//   checks: tools/check_analysis.mjs).
// gripValues(run, args, which) -> Float32Array: the measurement table's tyre.slideShare ('wheel'), axle.slideShare ('axle')
//   and axle.gripUsed ('used': capped at 100, in steps of 5, NaN for an axle whose line does not hold; not known when
//   neither holds); not known for all three when the forces do not fit the tyre (tyreCheck). Without "road" and "tyre": not known,
//   with the sentence that names them.
// gripNote(run, args, which): the sentence a question with these values adds to its note: the road and the tyres given,
//   whether they could be checked by the forces, and for 'used' why an axle has no value; null when the values do not answer.
// forceLoadReference(run) -> { forceOverLoad: [front, rear] (Float64Array(n), NaN where the axle carries nothing),
//   highest: [front, rear] (NaN when not known) }: each axle's force over its load over 0.1 s and its 99th percentile over
//   the stage's records above LIMIT_KMH with both tyres of the axle over LIMIT_LOAD_N (the sorted value at 0.99 x
//   (count - 1), rounded down), for tools/check_analysis.mjs too.

import { AnalysisError } from './errors.js';
import { SLIDE_SMOOTH_S, compoundFor, slideShares, tyreNamed, tyreRadiusCheck } from './slide.js';
import { GAP_S, distanceOf, holesWhy, timeOf, weightsOf } from './along.js';
import { placeOf } from './place.js';
import { cornerHolding, straightThrough } from './corners.js';
import { WHEEL_SURE_MS, wheelAlong } from '../setups/telemetry.js';
import { fixed, list, quoted } from './format.js';
import { PEDAL_ON } from './groups/driver.js';

// the road as the player gives it, which the game does not send (neither the surface nor the weather): the argument
// "road" of every tool that takes it (unused_grip, the grip values, shifts), each value with what it stands for
export const ROAD_MEANS = Object.freeze({ dry: 'for dry tarmac and dry gravel', wet: 'for a wet road', snow: 'for a snowy road',
  unknown: 'when the player does not know' });
export const ROADS = Object.freeze(Object.keys(ROAD_MEANS));
export const PLACE_S = 0.5; // a place: at least this long (s)
export const PLACE_KMH = 30; // ... above this speed (km/h)
export const PLACE_THROTTLE = 0.95; // ... with the throttle under this (0 to 1)
export const PLACE_SLIDE = 0.3; // ... and both axles' slide share under this
export const PLACE_SLIDE_GRAVEL = 0.25; // ... with gravel tyres: under this
/** The slide share a place stays under, for the tyres named. */
export function placeSlide(tyre) {
  return tyre.startsWith('Gravel') ? PLACE_SLIDE_GRAVEL : PLACE_SLIDE;
}
export const LIMIT_FROM = 0.8; // at the limit: a tyre's slide share over this
export const LIMIT_TO = 1.5; // ... and under this
export const LIMIT_LOAD_N = 1200; // ... with over this load on it (N)
export const LIMIT_KMH = 30; // ... above this speed (km/h)
export const LIMIT_S = 2; // an axle reached its limit with at least this long there (s: its two tyres' time added and halved)
export const HALVES_APART_PCT = 10; // the stage's two halves' lines further apart than this (%): no grip used for the axle
export const HALF_LEAST_S = 0.5; // ... and none with a half shorter than this at the limit (s)
export const SPREAD_MOST_PCT = 30; // ... and none where force over load at the limit spreads this much or more (%, the middle 80 %)
export const USED_STEP = 5; // grip used is given in steps of this (%)
export const SELF_PERCENTILE = 0.99; // the run's highest force over load: this percentile
export const CHECK_FROM_DEG = 1; // the tyre check by forces: tyre-records with a slip angle from this ...
export const CHECK_TO_DEG = 2; // ... to this either way (degrees, both ends in),
export const CHECK_RATIO = 0.01; // ... a slip ratio within this either way,
export const CHECK_LOAD_N = 1200; // ... over this load (N),
export const CHECK_KMH = 30; // ... above this speed (km/h)
export const CHECK_LEAST_S = 1; // an axle counts with at least this long of them (s: its two tyres' time added and halved)
export const FITS_FROM = 0.5; // the ratio fits from this ...
export const FITS_TO = 1.2; // ... to this
export const GAMMA_LEAST = 2.25; // the tyre's gammaY where its data lacks it: the lowest any tyre has
export const OWN_UNDER = 0.6; // on a wet road and snow, a place: both axles' force over load under this share of their highest
export const GATE_S = 3; // ... given only when an axle had at least this long at its limit (s)
// the tyres unused grip on a wet road and snow was tested with
export const ROAD_TYRE = Object.freeze({ wet: 'TarmacWet', snow: 'FullSnow' });
// ... and on a dry road: the dry tarmac and the gravel tyres
export const DRY_TYRES = Object.freeze(['TarmacSoft', 'TarmacMedium', 'TarmacHard', 'GravelSoft', 'GravelMedium', 'GravelHard']);
export const MOST_PLACES = 10; // unusedGrip lists at most this many places of each kind unless asked otherwise
// the recordings the rule was tested on (tools/check_analysis.mjs C25): those with 2 s of places or more
export const TESTED_TARMAC = 20, TESTED_GRAVEL = 4, TESTED_NAMED = 3;
const AXLES = ['front', 'rear'];
const KEYS = ['road', 'tyre', 'most'];

export const OTHER_REASONS = 'Unused grip is grip the tyres had left: a crest, a jump or rough ground, a narrow road, the next corner or waiting '
  + 'for the car to turn are also reasons for it, so look at the pedals, the steering and the corner of each place first.';
export const NOTE_MOST = 1200; // unusedGrip's note: at most this many characters ...
export const NOTE_BY_FORCE_MOST = 1500; // ... and on a wet road or snow
const NAMED = (road, tyre) => `Worked out for a ${road} road and the ${tyre} tyres the player named: the game records neither the `
  + 'road\'s surface nor which tyres were fitted.';
const PLACE_RULE = tyre => `A place is ${PLACE_S} s or more above ${PLACE_KMH} km/h with the throttle under ${PLACE_THROTTLE * 100} %, both axles `
  + `under ${placeSlide(tyre).toFixed(2)} of their limit slip${tyre.startsWith('Gravel') ? ` (${PLACE_SLIDE.toFixed(2)} with tarmac tyres: gravel tyres give `
    + 'their most force at about 0.8 of their limit slip)' : ''} and each axle on the road, up to the stage's finish.`;
const STRAIGHTS = 'On a straight with the brake off, the tyres stay far from their limit even at full throttle, so what is left there is '
  + 'throttle, not grip.';
const TESTED_ON = `The rule was tested on ${TESTED_TARMAC} dry tarmac recordings at ${PLACE_SLIDE.toFixed(2)} and ${TESTED_GRAVEL} gravel recordings at `
  + `${PLACE_SLIDE_GRAVEL.toFixed(2)}; the player named the tyres of ${TESTED_NAMED} of them, the others' tyres were assumed.`;
/** The answer to "road": "unknown", in every tool that takes the road (shifts too). */
export const ASK_ROAD = 'Ask the player whether the road was dry, wet or snowy, then call again with road.';
const ROAD_WORD = { dry: 'dry', wet: 'wet', snow: 'snowy' };
const ROAD_UNKNOWN = `Grip used and unused grip need the road, which the game does not send. ${ASK_ROAD}`;
const CLOSED = road => `The slide share and grip used are not known for a ${ROAD_WORD[road]} road: the game does not send the road's surface or `
  + `the weather, and the tyres' limit slip there is not known. tyre.forceOverLoad, and unused_grip with the ${tyreNamed(ROAD_TYRE[road])} tyres, answer `
  + 'on this road.';
const OTHER_TYRE = (road, tyre) => `Unused grip on ${road === 'wet' ? 'a wet road' : 'snow'} was tested with the ${tyreNamed(ROAD_TYRE[road])} tyres only, `
  + `so it is not known for ${tyre}.`;
const OTHER_DRY_TYRE = tyre => `Grip used and unused grip on a dry road were tested with the ${list(DRY_TYRES.map(tyreNamed))} tyres only, so `
  + `they are not known for ${tyreNamed(tyre)}.`;
const BY_FORCE = (road, tyre, highest) => `Worked out for a ${ROAD_WORD[road]} road and the ${tyre} tyres the player named; the game records `
  + `neither. These are the places where both axles' force `
  + `over load was under ${OWN_UNDER * 100} % of the highest this run reached (front ${highest[0].toFixed(2)}, rear ${highest[1].toFixed(2)}). Whether `
  + 'the road had as much grip at that very place is not known.';
const MISSING = (ax, seconds) => `The ${ax} axle was at its limit for only ${tenths(seconds).toFixed(1)} s, so its highest is lower than its tyres could `
  + 'give and places are missing from this list: in tests on careful runs about a sixth to a third of the time.';
const FEW = 'So few places mean the run stayed close to its own highest force, not that it could not be faster.';
const FEW_S = 2; // ... said with under this many seconds of places
const TESTED_BY_FORCE = road => `Tested on one car and one stage, ${road === 'wet' ? 2 : 3} runs.`;
const GATE = lim => `Where the tyres had grip left is not known for this run: no axle was at its limit for ${GATE_S} s (front `
  + `${tenths(lim[0].seconds).toFixed(1)} s, rear ${tenths(lim[1].seconds).toFixed(1)} s). The highest force it reached is then lower than the tyres could give, `
  + 'and a careful run measured against itself would look better used than it was. With a faster run of the same stage, on the same tyres '
  + 'and in the same weather, compare_runs with tyre.forceOverLoad shows where the other run had more force.';
/** Seconds at the limit in tenths; a time under GATE_S never reads as GATE_S. */
const tenths = x => { const r = Math.round(x * 10) / 10; return x < GATE_S - 1e-9 && r >= GATE_S ? GATE_S - 0.1 : r; };

const bad = text => new AnalysisError('bad-request', text);
const notKnown = text => new AnalysisError('not-known', text);
const capital = s => `${s[0].toUpperCase()}${s.slice(1)}`;

// ------------------------------------------------------------------ the arguments

/** The car's tyre ids. */
const tyreIds = run => Object.keys(run.car.game.compounds);

/** What to say when the player names snow tyres: two tyres fit the words. */
export const SNOW_TYRES = 'FullSnow is "Snow" in the game ("Snow (Studs)" on this site) and TarmacSnow is "Tarmac Snow"; both have studs by the '
  + 'game\'s descriptions, so when the player says snow tyres or studs, ask which of the two.';

/** road and tyre checked (see the top of this file): { road, tyre }, or throws bad-request or not-known. */

function checked(run, args) {
  const { road, tyre } = args ?? {};
  if (road === undefined || road === null || !ROADS.includes(road)) {
    throw bad(`Grip used and unused grip need "road"${road === undefined || road === null ? '' : `, and "${road}" is not one`}: `
      + `${list(quoted(ROADS), 'or')}, whether the road was dry, wet or snowy. The game does not send it, so ask the player.`);
  }
  if (typeof tyre !== 'string' || !tyre) {
    run.need('car');
    throw bad(`Grip used and unused grip need "tyre": the tyres fitted, one of this car's ${list(tyreIds(run).map(tyreNamed))}, or "unknown". `
      + 'The game does not record which tyres were fitted, so ask the player.');
  }
  // an id the car does not have is a wrong question, whatever the road
  if (tyre !== 'unknown') {
    run.need('car');
    compoundFor(run, tyre);
  }
  if (road === 'unknown') throw notKnown(ROAD_UNKNOWN);
  if (tyre === 'unknown') {
    run.need('car');
    throw notKnown('Which tyres were fitted is not known, and grip used and unused grip need them: the game does not record which tyres '
      + `were fitted, so ask the player (this car's tyres are ${list(tyreIds(run).map(tyreNamed))}) and give that as "tyre".`);
  }
  if (road === 'dry' && !DRY_TYRES.includes(tyre)) throw notKnown(OTHER_DRY_TYRE(tyre));
  return { road, tyre };
}

/** checked, and not-known on a road other than dry: for the slide share, grip used and the places by the slide share. */
function dryOnly(run, args) {
  const asked = checked(run, args);
  if (asked.road !== 'dry') throw notKnown(CLOSED(asked.road));
  return asked;
}

// ------------------------------------------------------------------ the limit

/** The seconds each record stands for (along.js weightsOf). */
const stepWeights = run => weightsOf(run);

/** The weighted least-squares line y = a + b x over points from p0 to p1 (not included): { a, b } or null when x does not
 *  vary (or no point weighs anything). */
function line(xs, ys, ws, p0, p1) {
  let sw = 0, sx = 0, sy = 0;
  for (let p = p0; p < p1; p++) { sw += ws[p]; sx += ws[p] * xs[p]; sy += ws[p] * ys[p]; }
  if (!(sw > 0)) return null;
  const mx = sx / sw, my = sy / sw;
  let sxx = 0, sxy = 0;
  for (let p = p0; p < p1; p++) { const dx = xs[p] - mx; sxx += ws[p] * dx * dx; sxy += ws[p] * dx * (ys[p] - my); }
  if (!(sxx > 1e-9 * sw * Math.max(1, mx * mx))) return null;
  const b = sxy / sxx;
  return { a: my - b * mx, b };
}

/** The value with share q of the weights under it (values and weights in step), or NaN without any weight. */
function weightedAt(values, weights, q) {
  const order = values.map((_, p) => p).filter(p => weights[p] > 0 && Number.isFinite(values[p])).sort((p, r) => values[p] - values[r]);
  let total = 0;
  for (const p of order) total += weights[p];
  if (!(total > 0)) return Number.NaN;
  let sum = 0;
  for (const p of order) { sum += weights[p]; if (sum >= q * total - 1e-12) return values[p]; }
  return values[order[order.length - 1]];
}

/** Why an axle has no grip used, in a sentence's words, or null when it has (see the top of this file). */
function whyNone(ax, l) {
  if (!l.reached) {
    return `the ${ax} axle never reached its limit in this run (${l.seconds.toFixed(1)} s at a slide share of ${LIMIT_FROM} to ${LIMIT_TO} `
      + `with over ${LIMIT_LOAD_N} N on a tyre above ${LIMIT_KMH} km/h; ${LIMIT_S} s are needed)`;
  }
  if (!l.line) return `the ${ax} axle's loads at its limit do not vary, so no line of the most its tyres give can be drawn through them`;
  const short = l.halves.findIndex(h => h < HALF_LEAST_S - 1e-9);
  if (short >= 0) {
    return `the ${ax} axle was at its limit for only ${l.halves[short].toFixed(1)} s in the ${short ? 'second' : 'first'} half of the stage, `
      + `and ${HALF_LEAST_S} s are needed in each half to see whether the most its tyres gave varied`;
  }
  if (!Number.isFinite(l.apartPct)) return `the ${ax} axle's loads at its limit do not vary within one half of the stage, so whether the most its tyres gave varied is not known`;
  if (l.apartPct > HALVES_APART_PCT) {
    return `the most the ${ax} axle's tyres gave differs by ${Math.round(l.apartPct)} % between the stage's two halves, more than `
      + `${HALVES_APART_PCT} %, so it varied too much to give grip used in percent`;
  }
  // the number as the answer gives it decides, so the reason never says 30 % for a spread let through
  if (Math.round(l.spreadPct) >= SPREAD_MOST_PCT) {
    return `the force over the load of the ${ax} axle's tyres at its limit spreads over ${Math.round(l.spreadPct)} % around the most they gave (the `
      + `middle 80 % of the moments), ${SPREAD_MOST_PCT} % or more, so it varied too much to give grip used in percent`;
  }
  return null;
}

/** Per axle: { reached, seconds, line: { a, b, lo, hi } | null, halves: [s, s], apartPct, spreadPct (NaN when not
 *  known), why (null when grip used is given) } (see the top of this file), inside the stage. */
function limitOf(run, tyre) {
  // most of the run in holes: whether an axle reached its limit is not known, which is not "never reached"
  if (holesWhy(run)) throw new AnalysisError('not-known', holesWhy(run));
  return run.memo(`grip:limit:${tyre}`, () => {
    const S = slideShares(run, tyre).wheel, { t: T, speedKmh: V, wheelLoad: W, fx, fy } = run.cols, w = stepWeights(run);
    // a wheel that moves backwards over the ground: the game's slip angle does not describe the tyre there
    const along = wheelAlong(run.cols), back = j => along !== null && along[j] <= -WHEEL_SURE_MS;
    const mid = (T[run.from] + T[run.to]) / 2;
    return AXLES.map((ax, a) => {
      const xs = [], ys = [], ws = [];
      let seconds = 0, lo = Infinity, hi = -Infinity, cut = -1;
      for (let i = run.from; i <= run.to; i++) {
        if (!(V[i] > LIMIT_KMH)) continue;
        for (const k of [a * 2, a * 2 + 1]) {
          const j = i * 4 + k, s = S[j], load = W[j];
          if (!(load > LIMIT_LOAD_N) || !(s > LIMIT_FROM && s < LIMIT_TO) || back(j)) continue;
          if (cut < 0 && T[i] >= mid) cut = xs.length;
          xs.push(load); ys.push(Math.hypot(fx[j], fy[j]) / load); ws.push(w[i]);
          seconds += w[i] / 2;
          if (load < lo) lo = load;
          if (load > hi) hi = load;
        }
      }
      if (cut < 0) cut = xs.length;
      const out = { reached: seconds >= LIMIT_S - 1e-9, seconds, line: null, halves: [0, 0], apartPct: Number.NaN, spreadPct: Number.NaN, why: null };
      if (out.reached) {
        const all = line(xs, ys, ws, 0, xs.length);
        for (let p = 0; p < xs.length; p++) out.halves[p < cut ? 0 : 1] += ws[p] / 2;
        if (all) {
          out.line = { ...all, lo, hi };
          const at = (l, x) => l.a + l.b * x;
          // the spread: each moment against the one line at its load, the middle 80 % by seconds
          const off = xs.map((x, p) => 100 * (ys[p] / at(all, x) - 1));
          out.spreadPct = weightedAt(off, ws, 0.9) - weightedAt(off, ws, 0.1);
          const first = line(xs, ys, ws, 0, cut), second = line(xs, ys, ws, cut, xs.length), middle = weightedAt(xs, ws, 0.5);
          if (first && second) out.apartPct = 100 * Math.abs(at(first, middle) - at(second, middle)) / at(all, middle);
        }
      }
      out.why = whyNone(ax, out);
      return out;
    });
  });
}

/** limitReached's answer from limitOf. */
const limitAnswer = lim => Object.fromEntries(AXLES.map((ax, a) => {
  const l = lim[a], both = l.halves.every(h => h >= HALF_LEAST_S - 1e-9);
  return [ax, { reached: l.reached, seconds: l.seconds,
    ...(l.line && both && Number.isFinite(l.apartPct) ? { halvesApartPct: Math.round(l.apartPct), spreadPct: Math.round(l.spreadPct) } : {}) }];
}));

/** Whether each axle reached its limit in the run's stage: { front, rear: { reached, seconds, halvesApartPct?, spreadPct? } }. */
export function limitReached(run, args) {
  const { tyre } = dryOnly(run, args);
  return limitAnswer(limitOf(run, tyre));
}

// ------------------------------------------------------------------ grip used, and force over load

/** Per axle and record: the sums over the records within half the box each way of fn(record, axle) for each of the axle's
 *  loaded tyres, and of their loads: { sum: [Float64Array(n) x 2], load: [...] }. */
function boxed(run, fn) {
  const { n, t: T, wheelLoad: W } = run.cols, half = SLIDE_SMOOTH_S / 2 + 1e-9;
  const sum = [new Float64Array(n), new Float64Array(n)], load = [new Float64Array(n), new Float64Array(n)];
  for (let a = 0; a < 2; a++) {
    const one = new Float64Array(n), ld = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (const k of [a * 2, a * 2 + 1]) {
        const j = i * 4 + k;
        if (!(W[j] > 0)) continue;
        one[i] += fn(j, a); ld[i] += W[j];
      }
    }
    let lo = 0, hi = 0, s = 0, l = 0;
    for (let i = 0; i < n; i++) {
      while (hi < n && T[hi] <= T[i] + half) { s += one[hi]; l += ld[hi]; hi++; }
      while (T[lo] < T[i] - half) { s -= one[lo]; l -= ld[lo]; lo++; }
      sum[a][i] = s; load[a][i] = l;
    }
  }
  return { sum, load };
}

/** Grip used in percent per record and axle, for tyre (see the top of this file). */
function usedOf(run, tyre) {
  return run.memo(`grip:used:${tyre}`, () => {
    const lim = limitOf(run, tyre), { n, wheelLoad: W } = run.cols, out = new Float32Array(n * 2).fill(Number.NaN);
    const force = forceLoadReference(run).force;
    const can = boxed(run, (j, a) => { const l = lim[a].line; return l ? (l.a + l.b * Math.min(l.hi, Math.max(l.lo, W[j]))) * W[j] : 0; }).sum;
    lim.forEach((l, a) => {
      if (!l.line) return;
      for (let i = 0; i < n; i++) if (can[a][i] > 1e-6) out[i * 2 + a] = 100 * Math.max(0, force[a][i]) / can[a][i];
    });
    return out;
  });
}

/** Grip used in percent per record and axle (front, rear), NaN where there is none; neither rounded nor capped. */
export function gripUsed(run, args) {
  const { tyre } = dryOnly(run, args);
  return usedOf(run, tyre);
}

/** Each axle's force over its load over 0.1 s, and the run's highest of it (see the top of this file). */
export function forceLoadReference(run) {
  return run.memo('grip:forceLoad', () => {
    const { n, speedKmh: V, wheelLoad: W, fx, fy } = run.cols;
    const { sum: force, load } = boxed(run, j => Math.hypot(fx[j], fy[j]));
    const forceOverLoad = [0, 1].map(a => Float64Array.from({ length: n }, (_, i) => (load[a][i] > 1 ? Math.max(0, force[a][i]) / load[a][i] : Number.NaN)));
    const highest = [0, 1].map(a => {
      const xs = [];
      for (let i = run.from; i <= run.to; i++) {
        if (V[i] > LIMIT_KMH && W[i * 4 + a * 2] > LIMIT_LOAD_N && W[i * 4 + a * 2 + 1] > LIMIT_LOAD_N && Number.isFinite(forceOverLoad[a][i])) xs.push(forceOverLoad[a][i]);
      }
      if (!xs.length) return Number.NaN;
      xs.sort((p, q) => p - q);
      return xs[Math.floor(SELF_PERCENTILE * (xs.length - 1))];
    });
    return { forceOverLoad, highest, force }; // force: the axle's summed forces over 0.1 s, for usedOf
  });
}

const ARGS_NEEDED = 'This value needs two arguments beside the run: "road", whether the road was dry, wet, snow or unknown, and "tyre", '
  + 'which of the car\'s tyres were fitted (or "unknown"). The game records neither, so ask the player.';

/** The tyres allowed by the wheels' size (slideShares throws when it contradicts them) and by the check by forces: its
 *  answer, or throws not-known with the reason. */
function allowed(run, tyre) {
  slideShares(run, tyre);
  const check = tyreCheck(run, tyre);
  if (check.state === 'does-not-fit') throw notKnown(check.text);
  return check;
}

/** The measurement table's grip values (see the top of this file). */
export function gripValues(run, args, which) {
  if (args?.road === undefined || args?.road === null || args?.tyre === undefined || args?.tyre === null) throw notKnown(ARGS_NEEDED);
  const { tyre } = dryOnly(run, args);
  allowed(run, tyre);
  if (which === 'wheel') return slideShares(run, tyre).wheel;
  if (which === 'axle') return slideShares(run, tyre).axle;
  const lim = limitOf(run, tyre);
  if (lim.every(l => l.why)) {
    throw notKnown(`Grip used is not known for this run: ${lim.map(l => l.why).join(', and ')}. axle.slideShare is given, and `
      + 'tyre.forceOverLoad gives each tyre\'s force over its load.');
  }
  const used = usedOf(run, tyre), out = new Float32Array(used.length);
  for (let i = 0; i < used.length; i++) out[i] = lim[i % 2].why ? Number.NaN : Math.round(Math.min(100, used[i]) / USED_STEP) * USED_STEP;
  return out;
}

/** The sentences a question with grip value `which` adds to its note (see the top of this file), or null. */
export function gripNote(run, args, which) {
  let tyre, road, lim, check;
  try {
    ({ road, tyre } = dryOnly(run, args ?? {}));
    // values the checks refuse are missing with their reason, so no sentence for them
    check = allowed(run, tyre);
    if (which === 'used') lim = limitOf(run, tyre);
  } catch (e) {
    if (e instanceof AnalysisError) return null;
    throw e;
  }
  const out = [`The grip values are worked out for a ${road} road and the ${tyre} tyres, as given: the game records neither the road's surface `
    + 'nor which tyres were fitted.', check.text];
  if (lim && !lim.every(l => l.why)) {
    AXLES.forEach((ax, a) => { if (lim[a].why) out.push(`There is no axle.gripUsed at the ${ax}: ${lim[a].why}; tyre.forceOverLoad gives its tyres' force over their load.`); });
  }
  return out.join(' ');
}

// ------------------------------------------------------------------ the places

/** A grip used as an answer gives it: 'at the limit' over 100, else in steps of USED_STEP. */
const usedText = v => (v > 100 ? 'at the limit' : Math.round(v / USED_STEP) * USED_STEP);

// ------------------------------------------------------------------ the tyre check by forces

/** Per axle: { slope: the median of force / load / tan(|slip angle|) over the check's tyre-records (NaN without any),
 *  seconds } (see the top of this file). The same for every tyre named. */
function slopesOf(run) {
  return run.memo('grip:slopes', () => {
    const { speedKmh: V, wheelLoad: W, slipAngle: SA, slipRatio: SR, fx, fy } = run.cols, w = stepWeights(run);
    const along = wheelAlong(run.cols), lo = CHECK_FROM_DEG * Math.PI / 180, hi = CHECK_TO_DEG * Math.PI / 180;
    return AXLES.map((_, a) => {
      const xs = [];
      let seconds = 0;
      for (let i = run.from; i <= run.to; i++) {
        if (!(V[i] > CHECK_KMH)) continue;
        for (const k of [a * 2, a * 2 + 1]) {
          const j = i * 4 + k, load = W[j], angle = Math.abs(SA[j]);
          if (!(load > CHECK_LOAD_N) || !(angle >= lo && angle <= hi) || !(Math.abs(SR[j]) <= CHECK_RATIO)) continue;
          if (along !== null && along[j] <= -WHEEL_SURE_MS) continue;
          xs.push(Math.hypot(fx[j], fy[j]) / load / Math.tan(angle));
          seconds += w[i] / 2;
        }
      }
      xs.sort((p, q) => p - q);
      return { slope: xs.length ? xs[Math.floor(0.5 * (xs.length - 1))] : Number.NaN, seconds };
    });
  });
}

/** The check by forces for tyre alone: { state, ratio: [front, rear] (NaN for an axle that does not count), data:
 *  whether the tyre's grip data has what the ratio needs }. */
function forcesOf(run, tyre) {
  const comp = run.car.game.compounds[tyre], slopes = slopesOf(run);
  const grips = AXLES.map(ax => comp?.[ax]?.tyre?.grip ?? {});
  const data = grips.every(g => g.limitAngle > 0 && (g.muY0 ?? g.muX0) > 0);
  const ratio = slopes.map(({ slope, seconds }, a) => {
    const g = grips[a];
    if (!data || !(seconds >= CHECK_LEAST_S - 1e-9) || !Number.isFinite(slope)) return Number.NaN;
    return slope * Math.tan(g.limitAngle * Math.PI / 180) / ((g.muY0 ?? g.muX0) * (g.gammaY ?? GAMMA_LEAST));
  });
  // the limits are decided on the ratio as the answer shows it, in 2 decimals
  const counted = ratio.filter(Number.isFinite).map(h => Math.round(h * 100) / 100);
  const state = !counted.length ? 'not-checked'
    : counted.every(h => h < FITS_FROM) || counted.every(h => h > FITS_TO) ? 'does-not-fit' : 'fits';
  return { state, ratio, data };
}

/** Whether the wheels' size in the run does not contradict tyre on either axle (slide.js tyreRadiusCheck). */
const sizeAllows = (run, tyre) => !AXLES.some(ax => tyreRadiusCheck(run, tyre)[ax].state === 'contradicts');

/** The check by forces (see the top of this file): { state: 'fits' | 'does-not-fit' | 'not-checked', ratio: { front?,
 *  rear? } (2 decimals, the axles that count), alsoFit?: [the car's other tyres that fit by size and forces], text: the
 *  sentence an answer gives, or the refusal }. Made only after the wheels' size allowed tyre. */
export function tyreCheck(run, tyre) {
  run.need('car');
  run.need('tyres');
  return run.memo(`grip:check:${tyre}`, () => {
    const own = forcesOf(run, tyre), ratio = {};
    AXLES.forEach((ax, a) => { if (Number.isFinite(own.ratio[a])) ratio[ax] = fixed(own.ratio[a], 2); });
    const out = { state: own.state, ratio };
    if (own.state !== 'not-checked') {
      out.alsoFit = tyreIds(run).filter(id => id !== tyre && sizeAllows(run, id) && forcesOf(run, id).state === 'fits');
    }
    const sizeFits = AXLES.every(ax => tyreRadiusCheck(run, tyre)[ax].state === 'fits');
    const fit = sizeFits ? 'The wheels\' size and the forces fit' : 'The forces fit';
    if (own.state === 'not-checked') {
      out.text = own.data ? `The ${tyre} tyres could not be checked by the run's forces: under ${CHECK_LEAST_S} s at slip angles of `
        + `${CHECK_FROM_DEG} to ${CHECK_TO_DEG} degrees.`
        : `The ${tyre} tyres could not be checked by the run's forces: the car's data lacks their grip.`;
    } else if (own.state === 'fits') {
      out.text = out.alsoFit.length ? `${fit} the ${tyre} tyres, and also ${list(out.alsoFit)}: which of them was fitted rests on the player's word.`
        : `${fit} the ${tyre} tyres, and no other tyres of this car.`;
    } else {
      const grew = AXLES.filter((_, a) => Number.isFinite(own.ratio[a])).map(ax => `${own.ratio[AXLES.indexOf(ax)].toFixed(2)} (${ax})`);
      out.text = `The forces in this run do not fit the ${tyre} tyres: at slip angles of ${CHECK_FROM_DEG} to ${CHECK_TO_DEG} degrees the tyres' `
        + `force grew ${list(grew)} times as fast as expected of these tyres; ${FITS_FROM} to ${FITS_TO} fits. `
        + `${out.alsoFit.length ? `By the wheels' size and the forces, ${list(out.alsoFit.map(tyreNamed))} would fit.` : 'None of this car\'s other tyres fits either.'} `
        + 'Ask the player again which tyres were fitted. If these were, on a road they are not made for, this check was not tested for that. '
        + 'Until then grip used and unused grip are not known for this run.';
    }
    return out;
  });
}

/** tyreCheck as an answer gives it: { forces: 'fits' | 'not-checked', ratio, alsoFit? }. */
const checkAnswer = c => ({ forces: c.state, ratio: c.ratio, ...(c.alsoFit ? { alsoFit: c.alsoFit } : {}) });

/** The places of a rule: records in a row from the stage's start to its end that pass ok(i), ended by a hole, PLACE_S or
 *  longer, ordered by the sum of (1 - larger(i)) x seconds, the most first: [{ a, b (records, both in), seconds, score,
 *  kind, corner }] (see the top of this file). */
function placesBy(run, ok, larger) {
  const { t: T } = run.cols, w = stepWeights(run), found = [];
  for (let i = run.from; i <= run.to;) {
    if (!ok(i)) { i++; continue; }
    let b = i;
    while (b + 1 <= run.to && ok(b + 1) && !(T[b + 1] - T[b] > GAP_S + 1e-9)) b++;
    let seconds = 0, score = 0;
    for (let j = i; j <= b; j++) { seconds += w[j]; score += (1 - larger(j)) * w[j]; }
    if (seconds >= PLACE_S - 1e-9) {
      const held = cornerHolding(run, i, b);
      const straight = held.inNone && straightThrough(run, i, b);
      found.push({ a: i, b, seconds, score, kind: straight ? 'straight' : 'corner', corner: held.corner });
    }
    i = b + 1;
  }
  return found.sort((p, q) => q.score - p.score || p.a - q.a);
}

/** Whether each axle of record i has a loaded tyre, and the throttle and speed a place takes. */
function placeBase(run) {
  const { gas, speedKmh: V, wheelLoad: W } = run.cols;
  const onRoad = i => (W[i * 4] > 0 || W[i * 4 + 1] > 0) && (W[i * 4 + 2] > 0 || W[i * 4 + 3] > 0);
  // the throttle as the game records it, in 32-bit numbers: 95 % recorded is 0.94999999 there, and is no place
  return i => gas[i] < Math.fround(PLACE_THROTTLE) && V[i] > PLACE_KMH && onRoad(i);
}

/** Every place with unused grip in the run's stage by the slide share, for tyre (the dry road's rule). */
function placesOf(run, tyre) {
  return run.memo(`grip:places:${tyre}`, () => {
    const shares = slideShares(run, tyre).axle, base = placeBase(run);
    const under = placeSlide(tyre);
    return placesBy(run, i => shares[i * 2] < under && shares[i * 2 + 1] < under && base(i),
      i => Math.max(shares[i * 2], shares[i * 2 + 1]));
  });
}

/** Each axle's force over load as a share of its highest in this run, per record: [front, rear] (see the top of this file). */
function ofHighest(run) {
  return run.memo('grip:ofHighest', () => {
    const { forceOverLoad: F, highest } = forceLoadReference(run);
    return F.map((f, a) => f.map(v => v / highest[a]));
  });
}

/** Every place with unused grip in the run's stage by the run's own force (the rule on a wet road and snow). */
function forcePlacesOf(run) {
  return run.memo('grip:forcePlaces', () => {
    const S = ofHighest(run), base = placeBase(run);
    return placesBy(run, i => S[0][i] < OWN_UNDER && S[1][i] < OWN_UNDER && base(i), i => Math.max(S[0][i], S[1][i]));
  });
}

/** Every place with unused grip in the run's stage, the most unused grip first: [{ a, b (records, both in), seconds,
 *  score, kind, corner }]; for the checks (tools/check_analysis.mjs). Throws as gripUsed. */
export function unusedGripPlaces(run, args) {
  const { tyre } = dryOnly(run, args);
  return placesOf(run, tyre);
}

/** The places with the most unused grip (see the top of this file). Throws bad-request for a wrong question; a question
 *  this run cannot answer is { known: false, why }. */
export function unusedGrip(run, request = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw bad('A question about unused grip is { "road": "dry", "tyre": one of the car\'s tyres, "most": n }, "most" optional.');
  }
  const extra = Object.keys(request).filter(k => !KEYS.includes(k));
  if (extra.length) throw bad(`A question about unused grip takes ${list(quoted(KEYS))} only, not ${list(quoted(extra))}.`);
  const most = request.most ?? MOST_PLACES;
  if (!Number.isInteger(most) || most < 1) throw bad('"most" is how many places of each kind to list at most, a whole number from 1.');
  const { road, tyre } = request;
  const byForce = road === 'wet' || road === 'snow';
  let shares, lim, check;
  try {
    // the order: the tyres allowed for the road, the wheels' size, the check by forces, then on a wet road and snow the gate
    checked(run, request);
    if (byForce && tyre !== ROAD_TYRE[road]) throw notKnown(OTHER_TYRE(road, tyre));
    check = allowed(run, tyre);
    shares = slideShares(run, tyre).axle;
    lim = limitOf(run, tyre);
    if (byForce && !lim.some(l => l.seconds >= GATE_S - 1e-9)) throw notKnown(GATE(lim));
  } catch (e) {
    if (e instanceof AnalysisError && e.code === 'not-known') return { run: run.name, known: false, road, tyre, why: e.message };
    throw e;
  }
  const { gas, brake, speedKmh: V, steerAngle, accG } = run.cols, w = stepWeights(run);
  const usable = lim.map(l => !byForce && !l.why), used = usable.some(Boolean) ? usedOf(run, tyre) : null;
  const { forceOverLoad: F, highest } = forceLoadReference(run), S = byForce ? ofHighest(run) : null;
  const larger = i => Math.max(shares[i * 2], shares[i * 2 + 1]);
  const found = byForce ? forcePlacesOf(run) : placesOf(run, tyre);

  const P = placeOf(run), D = distanceOf(run), time = timeOf(run);
  const describe = (p, k) => {
    let sw = 0, share = 0, kmh = 0, thr = 0, brk = 0, steer = 0, onGas = 0, onBrake = 0;
    const g = [0, 0], gw = [0, 0], f = [0, 0], fw = [0, 0], h = [0, 0], hw = [0, 0];
    for (let j = p.a; j <= p.b; j++) {
      const wj = w[j];
      sw += wj; kmh += wj * V[j]; thr += wj * gas[j]; brk += wj * brake[j]; steer += wj * steerAngle[j];
      if (!byForce) share += wj * larger(j);
      if (gas[j] >= PEDAL_ON) onGas += wj;
      if (brake[j] >= PEDAL_ON) onBrake += wj;
      for (let a = 0; a < 2; a++) {
        if (byForce) { if (Number.isFinite(S[a][j])) { hw[a] += wj; h[a] += wj * S[a][j]; } } else if (usable[a]) { const u = used[j * 2 + a]; if (Number.isFinite(u)) { gw[a] += wj; g[a] += wj * u; } } else if (Number.isFinite(F[a][j])) { fw[a] += wj; f[a] += wj * F[a][j]; }
      }
    }
    const perAxle = (sum, ws, fn) => { const o = {}; AXLES.forEach((ax, a) => { if (ws[a] > 0) o[ax] = fn(sum[a] / ws[a]); }); return Object.keys(o).length ? o : null; };
    const gripUsed_ = perAxle(g, gw, usedText), force = perAxle(f, fw, v => fixed(v, 2));
    const ofHighestPct = perAxle(h, hw, v => Math.round(100 * v / USED_STEP) * USED_STEP);
    const gasMost = onGas > sw / 2, brakeMost = onBrake > sw / 2;
    const sideways = accG ? medianSize(accG, 3, 0, w, p.a, p.b) : null;
    return {
      n: k + 1, kind: p.kind, x: fixed(P.x[p.a], 1), y: fixed(P.y[p.a], 1), distance: fixed(D[p.a], 1), time: fixed(time[p.a], 3), seconds: fixed(p.seconds, 3),
      ...(byForce ? { forceOfHighestPct: ofHighestPct ?? {} } : { slideShare: fixed(share / sw, 2) }),
      ...(gripUsed_ ? { gripUsed: gripUsed_ } : {}), ...(force ? { forceOverLoad: force } : {}),
      kmh: fixed(kmh / sw, 1), throttle: fixed(100 * thr / sw, 0), brake: fixed(100 * brk / sw, 0),
      pedals: gasMost && brakeMost ? 'both' : brakeMost ? 'brake' : gasMost ? 'throttle' : 'none',
      steering: fixed(100 * steer / sw, 1), ...(sideways === null ? {} : { sidewaysG: fixed(sideways, 2) }), corner: p.corner,
    };
  };
  const corners = found.filter(p => p.kind === 'corner'), straights = found.filter(p => p.kind === 'straight');
  const inCorners = corners.slice(0, most).map(describe), onStraights = straights.slice(0, most).map(describe);
  const totalOf = ps => ({ places: ps.length, seconds: fixed(ps.reduce((s, p) => s + p.seconds, 0), 3) });
  const total = { inCorners: totalOf(corners), onStraights: totalOf(straights) };
  const stage = [run.why('stage'), run.stageNote].filter(Boolean).join(' ');

  // the note: only what a reader of the lists needs (at most NOTE_MOST characters); how each field is
  // worked out is in units, and what the stage holds in stage
  if (byForce) {
    const reached = lim.map(l => l.seconds >= GATE_S - 1e-9), seconds = found.reduce((x, p) => x + p.seconds, 0);
    const note = [BY_FORCE(road, tyre, highest), OTHER_REASONS, straights.length ? STRAIGHTS : null, check.text,
      ...AXLES.map((ax, a) => (reached[a] ? null : MISSING(ax, lim[a].seconds))), seconds < FEW_S - 1e-9 ? FEW : null, TESTED_BY_FORCE(road)]
      .filter(Boolean).join(' ');
    const highestForce = Object.fromEntries(AXLES.map((ax, a) => [ax, { forceOverLoad: fixed(highest[a], 2),
      limitSeconds: tenths(lim[a].seconds), reachedLimit: reached[a] }]));
    return {
      run: run.name, known: true, road, tyre, rule: 'share-of-highest-force', inCorners, onStraights, total, highestForce,
      tyreCheck: checkAnswer(check), units: UNITS_BY_FORCE, note, ...(stage ? { stage } : {}),
    };
  }
  const note = [NAMED(road, tyre), PLACE_RULE(tyre), OTHER_REASONS, straights.length ? STRAIGHTS : null, check.text, TESTED_ON]
    .filter(Boolean).join(' ');
  const limit = Object.fromEntries(Object.entries(limitAnswer(lim)).map(([ax, l], a) => [ax, { ...l, seconds: fixed(l.seconds, 2),
    ...(lim[a].why ? { noGripUsed: `${capital(lim[a].why)}.` } : {}) }]));
  return {
    run: run.name, known: true, road, tyre, rule: 'slide-share', inCorners, onStraights, total,
    limit, tyreCheck: checkAnswer(check), units: UNITS, note, ...(stage ? { stage } : {}),
  };
}

/** The median of |col[j * per + k]| over records a..b, each weighted by w[j] (its seconds); null when none has a number. */
function medianSize(col, per, k, w, a, b) {
  const pairs = [];
  let all = 0;
  for (let j = a; j <= b; j++) {
    const v = Math.abs(col[j * per + k]);
    if (Number.isFinite(v) && w[j] > 0) { pairs.push([v, w[j]]); all += w[j]; }
  }
  if (!pairs.length) return null;
  pairs.sort((x, y) => x[0] - y[0]);
  let sum = 0;
  for (const [v, wj] of pairs) { sum += wj; if (sum >= all / 2 - 1e-12) return v; }
  return pairs[pairs.length - 1][0];
}

/** A place in inCorners with corner null. */
const NO_CORNER = 'in no listed corner, and the path is not straight all through it: a gentle bend, or a straight with a slight curve or a '
  + 'corner\'s edge in it; see sidewaysG';
/** The texts of unusedGrip's fields: how each is worked out, which the note does not say. */
const UNITS = Object.freeze({
  x: 'm', y: 'm', distance: 'm from the stage\'s start, where the place starts', time: 's from the stage\'s start, where the place starts',
  seconds: 's', slideShare: 'the larger axle\'s share of its limit slip, 1 at the limit; each list puts first the places that stay furthest under it for longest',
  gripUsed: `% of the most these tyres gave at that load in this run (a least-squares line of force over load through the moments at the limit), `
    + `per axle, in steps of ${USED_STEP}; over 100 is "at the limit"; none for an axle with limit.noGripUsed`,
  forceOverLoad: 'for an axle without grip used: the size of its tyres\' forces over their loads over 0.1 s, as tyre.forceOverLoad gives it per tyre',
  kmh: 'km/h', throttle: '%', brake: '%',
  pedals: `the pedal at ${PEDAL_ON * 100} % or more for most of the place: brake, throttle, both or none; with "brake" the grip left is unused braking grip`,
  steering: '% of the game\'s steering scale, positive to the right',
  sidewaysG: 'the median size of the recorded sideways acceleration in g over the place (left and right alike), by time; most places in '
    + 'inCorners without a corner\'s number lie in gentle bends: where it is small, the tyres do little sideways work, and what is left is '
    + 'mostly throttle, as on a straight',
  kind: 'straight: outside every corner, the path straight (a radius over 1000 m) all through it; corner: every other place, in a '
    + `listed corner or, with corner null: ${NO_CORNER}`,
  corner: `the corner holding most of the place's time, by its number in corners; null in inCorners: ${NO_CORNER}`,
  limit: `per axle, seconds: the time each of its two tyres spent with a slide share over ${LIMIT_FROM} and under ${LIMIT_TO}, with over ${LIMIT_LOAD_N} N on that `
    + `tyre, while the car went over ${LIMIT_KMH} km/h, inside the stage and not while the wheel moved backwards; the two tyres' times added and halved, so it `
    + `differs from a share of time measure gives for tyre.slideShare or axle.slideShare; ${LIMIT_S} s are needed for grip used`,
  halvesApartPct: `% between the most the tyres gave in the stage's first and second half, at the middle load at the limit; over ${HALVES_APART_PCT} %, `
    + `or a half with under ${HALF_LEAST_S} s at the limit, gives no grip used`,
  spreadPct: `% width of force over load around the most the tyres gave, over the middle 80 % of the moments at the limit; ${SPREAD_MOST_PCT} % or more `
    + 'gives no grip used',
  noGripUsed: 'why the axle has no grip used',
  rule: `how the places were found: "slide-share" on a dry road, both axles under ${PLACE_SLIDE.toFixed(2)} of their limit slip (${PLACE_SLIDE_GRAVEL.toFixed(2)} `
    + 'with gravel tyres); "share-of-highest-force" on a wet or '
    + 'snowy road, by the share of the highest force over load this run reached',
  tyreCheck: `the named tyres checked by the run's forces: forces "fits", or "not-checked" when no axle had ${CHECK_LEAST_S} s at slip angles of `
    + `${CHECK_FROM_DEG} to ${CHECK_TO_DEG} degrees; ratio per axle with ${CHECK_LEAST_S} s or more: how fast the tyres' force grew with the slip angle there, `
    + `against what these tyres give, ${FITS_FROM} to ${FITS_TO} fits; alsoFit: the car's other tyres that the wheels' size and the forces fit too`,
  stage: 'what the run holds of the stage, when that is not all of it',
});
/** The texts of unusedGrip's fields on a wet road and snow. */
const UNITS_BY_FORCE = Object.freeze({
  ...Object.fromEntries(['x', 'y', 'distance', 'time', 'seconds'].map(k => [k, UNITS[k]])),
  forceOfHighestPct: `per axle, % of the highest force over load this run reached (highestForce): the axle's force over its load over 0.1 s, `
    + `the mean over the place by time, in steps of ${USED_STEP}; each list puts first the places whose larger axle stays furthest under its highest for longest`,
  ...Object.fromEntries(['kmh', 'throttle', 'brake', 'pedals', 'steering', 'sidewaysG', 'kind', 'corner'].map(k => [k, UNITS[k]])),
  highestForce: `per axle: forceOverLoad, the highest force over load this run reached (the 99th percentile of the axle's force over its load over `
    + `0.1 s, above ${LIMIT_KMH} km/h with both its tyres over ${LIMIT_LOAD_N} N); limitSeconds, the time its tyres spent at their limit slip `
    + `(a slide share over ${LIMIT_FROM} and under ${LIMIT_TO}, over ${LIMIT_LOAD_N} N, above ${LIMIT_KMH} km/h, the two tyres' times added and halved), `
    + `in tenths; reachedLimit, true with ${GATE_S} s or more`,
  rule: UNITS.rule, tyreCheck: UNITS.tyreCheck, stage: UNITS.stage,
});
