// Grip used and unused grip (spec, "Grip used and unused"): how much of the most its tyres gave each axle used, and the
// places where the driver left grip unused. Pure: no browser and no Node; each value worked out once per run, tyre and road
// (run.memo).
//
// The arguments: the game sends neither the road's surface nor which tyres were fitted, so every question here names both.
// - road: one of ROADS. Only 'dry' is known: the rule was tested on dry tarmac and gravel only, and the game moves a tyre's
//   limit slip angle on wet roads and snow by a rule that is not known (a lower limit would show unused grip that is not
//   there). Any other road: not known. Missing or not one of ROADS: bad-request.
// - tyre: one of the car's tyre ids (slide.js: the limit slip angle and ratio come from them), or 'unknown': not known, ask
//   the player. Missing: bad-request naming the car's tyres. A tyre whose radius the run's wheels contradict
//   (slide.js tyreRadiusCheck): not known.
// Every answer names the tyre and the road it was worked out for, and says that the game records neither.
//
// The slide share (slide.js slideShares): per tyre hypot(tan(slip angle) / tan(limit angle), slip ratio / limit ratio), 1 at
// the limit; per axle the two tyres' shares weighted by load over 0.1 s.
//
// The limit (limitReached): an axle reached its limit when its tyres spent at least LIMIT_S (2 s) at a slide share over
// LIMIT_FROM (0.8) and under LIMIT_TO (1.5), each with over LIMIT_LOAD_N (1200 N) on it, above LIMIT_KMH (30 km/h): the two
// tyres' time added and halved, inside the stage (run.from..run.to). The most the tyres give: the least-squares line of
// force / load (the recorded fx and fy, hypot, over the recorded load) on load through those tyre-records (the moments at
// the limit), each weighted by its seconds; one line per axle, braking and cornering together.
// How much that most varied (Task 10 fix 1): the moments at the limit in the stage's first half (by time, up to the middle
// between its first and last record) and in its second half each give a line; halvesApartPct is their difference at the
// middle load of all the moments (the load with half of their seconds under it), in percent of the one line there. The
// spread: force / load of each moment against the one line at its load, in percent; spreadPct is the width of the middle
// 80 % of the moments (by seconds), from the 10th to the 90th percentile. Halves more than HALVES_APART_PCT (10 %) apart, a
// half with under HALF_LEAST_S (0.5 s) at the limit, or a half whose loads do not vary: grip used is not given for that
// axle, with the reason.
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
// (0.30) and each axle with a loaded tyre (fix 1: a jump or rough ground ends a place). A step of more than TRAVEL_HOLE_S
// (0.05 s) between two records ends a place (a hole in the recording), and the record before it stands for no time. Each
// record stands for the time up to the next one. Places are ordered by the sum over their records of (1 - the larger
// axle's slide share) x its seconds, the most first. A place is on a straight (kind 'straight') when most of its time lies
// in no corner (corners.js) and its median steering (by seconds) is under STRAIGHT_STEER (5 %) of the game's scale either
// way; every other place is in a corner (kind 'corner', its corner's number where it has one). The two kinds are listed
// apart, as on a straight what is left is throttle, not grip.
//
// The check without the tyres' limits (fix 1): per axle and record, its force over its load (as above, over 0.1 s); the
// run's own highest is its 99th percentile over the stage's records above LIMIT_KMH with both tyres of the axle over
// LIMIT_LOAD_N (the sorted value at 0.99 x (count - 1), rounded down). With at least SELF_LEAST_S (2 s) of places, at
// least SELF_STANDS (95 %) of their time must have both axles under SELF_UNDER (70 %) of their highest; otherwise the
// forces do not fit the named tyre and the answer is not known. With less, the check is not made and the note says so.
// On the 26 recorded runs (Task 10 fix 1 report) it does not catch every wrong tyre: of the 7 tarmac runs whose wheels' size
// cannot tell the gravel tyres from the tarmac ones, a gravel tyre named gets through on 1 (the Xsara's); a tarmac tyre
// named for the Skoda's gravel run gets through (with narrower limits the places are fewer, and their forces low), and so
// does another tarmac tyre for a tarmac run. The answer's note says so.
//
// unusedGrip(run, { road, tyre, most = MOST_PLACES }) -> { run, known: true, road, tyre, inCorners: [place], onStraights:
//   [place], total: { inCorners, onStraights: { places, seconds } }, limit: { front, rear: { reached, seconds,
//   halvesApartPct?, spreadPct? } }, units, note } | { run, known: false, road, tyre, why }. Each list at most `most`
//   places. A place: { n, kind, x, y, distance, time, seconds, slideShare, gripUsed?: { front?, rear? }, forceOverLoad?:
//   { front?, rear? }, kmh, throttle, brake, pedals, steering, corner }: where it starts (x, y: place.js placeOf; distance
//   and time from the stage's start), its seconds, and over its records, each weighted by its seconds: the larger axle's
//   slide share, each axle's grip used or force over load, the speed, the pedals (%), the steering (% of the game's scale,
//   positive to the right); pedals: 'brake', 'throttle', 'both' or 'none', by which pedal is at PEDAL_ON (5 %) or more for
//   more than half of the place's time; corner: the corner holding most of its time, null when most of it lies in none.
// limitReached(run, { road, tyre }) -> { front, rear: { reached, seconds, halvesApartPct?, spreadPct? } }.
// gripUsed(run, { road, tyre }) -> Float32Array(n * 2): grip used in percent per record and axle (front, rear) from the
//   axle's line wherever it has one, NaN elsewhere; neither rounded nor capped, and also where the halves differ (for the
//   checks: tools/check_analysis.mjs).
// gripValues(run, args, which) -> Float32Array: the measurement table's tyre.slideShare ('wheel'), axle.slideShare ('axle')
//   and axle.gripUsed ('used': capped at 100, in steps of 5, NaN for an axle whose line does not hold; not known when
//   neither holds). Without "road" and "tyre": not known, with the sentence that names them.
// gripNote(run, args, which): the sentence a question with these values adds to its note: the road and the tyres given,
//   and for 'used' why an axle has no value; null when the arguments do not answer.
// forceLoadReference(run) -> { forceOverLoad: [front, rear] (Float64Array(n), NaN where the axle carries nothing),
//   highest: [front, rear] (NaN when not known) }: the check's numbers, for tools/check_analysis.mjs too.

import { AnalysisError } from './errors.js';
import { SLIDE_SMOOTH_S, slideShares, tyreRadiusCheck } from './slide.js';
import { distanceOf, timeOf } from './along.js';
import { placeOf } from './place.js';
import { cornerKeys } from './corners.js';
import { TRAVEL_HOLE_S } from '../setups/telemetry.js';

export const ROADS = Object.freeze(['dry', 'wet', 'snow', 'unknown']);
export const PLACE_S = 0.5; // a place: at least this long (s)
export const PLACE_KMH = 30; // ... above this speed (km/h)
export const PLACE_THROTTLE = 0.95; // ... with the throttle under this (0 to 1)
export const PLACE_SLIDE = 0.3; // ... and both axles' slide share under this
export const LIMIT_FROM = 0.8; // at the limit: a tyre's slide share over this
export const LIMIT_TO = 1.5; // ... and under this
export const LIMIT_LOAD_N = 1200; // ... with over this load on it (N)
export const LIMIT_KMH = 30; // ... above this speed (km/h)
export const LIMIT_S = 2; // an axle reached its limit with at least this long there (s: its two tyres' time added and halved)
export const HALVES_APART_PCT = 10; // the stage's two halves' lines further apart than this (%): no grip used for the axle
export const HALF_LEAST_S = 0.5; // ... and none with a half shorter than this at the limit (s)
export const USED_STEP = 5; // grip used is given in steps of this (%)
export const STRAIGHT_STEER = 0.05; // a place outside every corner with its median steering under this (of the scale) is on a straight
export const SELF_UNDER = 0.7; // the check: at the places, both axles' force over load under this share of the run's highest ...
export const SELF_STANDS = 0.95; // ... for at least this share of their time
export const SELF_LEAST_S = 2; // ... checked with at least this many seconds of places
export const SELF_PERCENTILE = 0.99; // the run's highest force over load: this percentile
export const MOST_PLACES = 10; // unusedGrip lists at most this many places of each kind unless asked otherwise
// the recordings the rule was tested on (Task 10 fix 1, tools/check_analysis.mjs C25): those with 2 s of places or more
export const TESTED_TARMAC = 19, TESTED_GRAVEL = 2;
const PEDAL_ON = 0.05; // a pedal at this or more is pressed (as driver.js's)
const AXLES = ['front', 'rear'];
const KEYS = ['road', 'tyre', 'most'];

export const OTHER_REASONS = 'Unused grip is grip the tyres had left: a crest, a jump or rough ground, a narrow road, the next corner or waiting '
  + 'for the car to turn are also reasons for it, so look at the pedals, the steering and the corner of each place first.';
const PLACE_RULE = `A place is ${PLACE_S} s or more above ${PLACE_KMH} km/h with the throttle under ${PLACE_THROTTLE * 100} %, both axles under `
  + `${PLACE_SLIDE.toFixed(2)} of their limit slip (slideShare, 1 at the limit) and each axle with a tyre on the road, up to the stage's finish. `
  + `A place outside every corner with its median steering under ${STRAIGHT_STEER * 100} % of the scale is on a straight (onStraights), `
  + 'every other one in a corner (inCorners); each list is ordered by how far under the limit its places stay times how long, the most '
  + 'unused grip first.';
const TESTED_ON = `The rule was tested on ${TESTED_TARMAC} dry tarmac and ${TESTED_GRAVEL} gravel recordings.`;
const ROAD_DRY = 'Worked out for a dry road, as named: the game does not send the road\'s surface or the weather.';
const ROAD_NOT_KNOWN = road => `Grip used and unused grip are not known for a ${road} road yet: the game does not send the road's surface or `
  + 'the weather, and it moves the tyres\' limit slip angle there by a rule that is not known, so they are worked out for a dry road only.';
const ROAD_UNKNOWN = 'Grip used and unused grip are worked out for a dry road only, and the game does not send the road\'s surface or the '
  + 'weather, so ask the player whether the road was dry and give "road": "dry" if it was.';
const AT_LIMIT = 'A grip used over 100 % is given as "at the limit".';
const BRAKING = 'A place with pedals "brake" had the brake pressed for most of it and not the throttle: the grip left there is unused braking grip.';
const STRAIGHTS = 'On a straight the tyres stay far from their limit even at full throttle, so what is left there is throttle, not grip.';

const bad = text => new AnalysisError('bad-request', text);
const notKnown = text => new AnalysisError('not-known', text);
const quoted = names => names.map(n => `"${n}"`);
const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);
const fixed = (v, d) => { if (!Number.isFinite(v)) return null; const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };
const capital = s => `${s[0].toUpperCase()}${s.slice(1)}`;

// ------------------------------------------------------------------ the arguments

/** The car's tyre ids. */
const tyreIds = run => Object.keys(run.car.game.compounds);

/** road and tyre checked (see the top of this file): { road, tyre }, or throws bad-request or not-known. */
function checked(run, args) {
  const { road, tyre } = args ?? {};
  if (road === undefined || road === null || !ROADS.includes(road)) {
    throw bad(`Grip used and unused grip need "road"${road === undefined || road === null ? '' : `, and "${road}" is not one`}: `
      + `${list(quoted(ROADS), 'or')}, whether the road was dry. The game does not send it, so ask the player.`);
  }
  if (typeof tyre !== 'string' || !tyre) {
    run.need('car');
    throw bad(`Grip used and unused grip need "tyre": the tyres fitted, one of this car's ${list(tyreIds(run))}, or "unknown". `
      + 'The game does not record which tyres were fitted, so ask the player.');
  }
  if (road !== 'dry') throw notKnown(road === 'unknown' ? ROAD_UNKNOWN : ROAD_NOT_KNOWN(road));
  if (tyre === 'unknown') {
    run.need('car');
    throw notKnown('Which tyres were fitted is not known, and grip used and unused grip need them: the game does not record which tyres '
      + `were fitted, so ask the player (this car's tyres are ${list(tyreIds(run))}) and give that as "tyre".`);
  }
  return { road, tyre };
}

// ------------------------------------------------------------------ the limit

/** The seconds each record stands for here: the time up to the next record, none before a step of more than TRAVEL_HOLE_S
 *  (a hole in the recording) and for the last record. */
function stepWeights(run) {
  return run.memo('grip:weights', () => {
    const { n, t: T } = run.cols, out = new Float64Array(n);
    for (let i = 0; i + 1 < n; i++) { const dt = T[i + 1] - T[i]; out[i] = dt > 0 && dt <= TRAVEL_HOLE_S + 1e-9 ? dt : 0; }
    return out;
  });
}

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
  return null;
}

/** Per axle: { reached, seconds, line: { a, b, lo, hi } | null, halves: [s, s], apartPct, spreadPct (NaN when not
 *  known), why (null when grip used is given) } (see the top of this file), inside the stage. */
function limitOf(run, tyre) {
  return run.memo(`grip:limit:${tyre}`, () => {
    const S = slideShares(run, tyre).wheel, { t: T, speedKmh: V, wheelLoad: W, fx, fy } = run.cols, w = stepWeights(run);
    const mid = (T[run.from] + T[run.to]) / 2;
    return AXLES.map((ax, a) => {
      const xs = [], ys = [], ws = [];
      let seconds = 0, lo = Infinity, hi = -Infinity, cut = -1;
      for (let i = run.from; i <= run.to; i++) {
        if (!(V[i] > LIMIT_KMH)) continue;
        for (const k of [a * 2, a * 2 + 1]) {
          const j = i * 4 + k, s = S[j], load = W[j];
          if (!(load > LIMIT_LOAD_N) || !(s > LIMIT_FROM && s < LIMIT_TO)) continue;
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
  const { tyre } = checked(run, args);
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
  const { tyre } = checked(run, args);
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

/** The measurement table's grip values (see the top of this file). */
export function gripValues(run, args, which) {
  if (args?.road === undefined || args?.road === null || args?.tyre === undefined || args?.tyre === null) throw notKnown(ARGS_NEEDED);
  const { tyre } = checked(run, args);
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
  let tyre, road, lim;
  try {
    ({ road, tyre } = checked(run, args ?? {}));
    if (which === 'used') lim = limitOf(run, tyre);
  } catch (e) {
    if (e instanceof AnalysisError) return null;
    throw e;
  }
  const out = [`The grip values are worked out for a ${road} road and the ${tyre} tyres, as given: the game records neither the road's surface `
    + 'nor which tyres were fitted.'];
  if (lim && !lim.every(l => l.why)) {
    AXLES.forEach((ax, a) => { if (lim[a].why) out.push(`axle.gripUsed has no value at the ${ax}: ${lim[a].why}; tyre.forceOverLoad gives its tyres' force over their load.`); });
  }
  return out.join(' ');
}

// ------------------------------------------------------------------ the places

/** A grip used as an answer gives it: 'at the limit' over 100, else in steps of USED_STEP. */
const usedText = v => (v > 100 ? 'at the limit' : Math.round(v / USED_STEP) * USED_STEP);

/** The sentence on the tyre: named, not recorded, and what the wheels' size in the run says. */
function tyreSentence(run, tyre) {
  const check = tyreRadiusCheck(run, tyre), mm = x => (x * 1000).toFixed(1);
  const named = `Worked out for the ${tyre} tyres, as named: the game does not record which tyres were fitted.`;
  if (AXLES.every(ax => check[ax].state === 'fits')) {
    return `${named} The wheels' size in this run fits them (they roll on ${mm(check.front.measured)} mm at the front and `
      + `${mm(check.rear.measured)} mm at the rear, the car's data gives ${mm(check.front.data)} and ${mm(check.rear.data)} mm), which only rules `
      + 'out tyres of a clearly other size.';
  }
  return `${named} ${AXLES.filter(ax => check[ax].state === 'not-known').map(ax => check[ax].why).join(' ')}`;
}

/** The sentences on the limit of each axle, what grip used is measured against, and how much that varied. */
function limitSentence(lim) {
  const ok = AXLES.filter((_, a) => !lim[a].why), out = [];
  if (ok.length) {
    const secs = ax => lim[AXLES.indexOf(ax)].seconds.toFixed(1);
    out.push(`The ${ok[0]} axle reached its limit for ${secs(ok[0])} s${ok[1] ? ` and the ${ok[1]} axle for ${secs(ok[1])} s` : ''}; grip used is in `
      + `percent of the most the tyres gave at each load in this run (a least-squares line of force over load through the moments at the limit), in steps of ${USED_STEP} %.`);
    const how = ok.map(ax => {
      const l = lim[AXLES.indexOf(ax)];
      return `at the ${ax} the stage's two halves give lines ${Math.round(l.apartPct)} % apart at the middle load, and the middle 80 % of the moments `
        + `lie within a band ${Math.round(l.spreadPct)} % wide around the line`;
    });
    out.push(`How much that most varied: ${how.join('; ')}.`);
  }
  AXLES.forEach((ax, a) => {
    if (!lim[a].why) return;
    out.push(`${capital(lim[a].why)}, so the places give no grip used for it but its force over its load (forceOverLoad: the size of its tyres' `
      + 'forces over their loads over 0.1 s, as tyre.forceOverLoad gives it per tyre).');
  });
  return out.join(' ');
}

/** The check without the tyres' limits for tyre: { marked (s), under (share of it), made }. */
function selfCheckOf(run, tyre) {
  return run.memo(`grip:self:${tyre}`, () => {
    const { forceOverLoad: F, highest } = forceLoadReference(run), w = stepWeights(run);
    let marked = 0, under = 0;
    for (const p of placesOf(run, tyre)) {
      for (let j = p.a; j <= p.b; j++) {
        marked += w[j];
        if (F[0][j] < SELF_UNDER * highest[0] && F[1][j] < SELF_UNDER * highest[1]) under += w[j];
      }
    }
    return { marked, under: marked > 0 ? under / marked : Number.NaN, made: marked >= SELF_LEAST_S - 1e-9 && highest.every(Number.isFinite), highest };
  });
}

/** The sentence on the check without the tyres' limits. */
function selfSentence(c) {
  if (!c.made) {
    return c.marked < SELF_LEAST_S - 1e-9
      ? `With under ${SELF_LEAST_S} s of places the forces were not checked against the run's own highest force over load.`
      : 'The run\'s own highest force over load is not known, so the forces were not checked against it.';
  }
  return `Checked without the tyres' limits: for ${Math.round(100 * c.under)} % of the places' time both axles' force over their load is under `
    + `${SELF_UNDER * 100} % of the run's own highest (its 99th percentile: ${c.highest[0].toFixed(2)} at the front, ${c.highest[1].toFixed(2)} at the rear), `
    + `and ${SELF_STANDS * 100} % is needed. This check does not catch every wrong tyre: on the recorded runs it caught a gravel tyre named for 6 `
    + 'of 7 tarmac runs whose wheels\' size could not tell them apart, and it did not catch a tarmac tyre named for a gravel run or another '
    + 'tarmac tyre named for a tarmac run.';
}

/** Every place with unused grip in the run's stage, for tyre, the most unused grip first: [{ a, b (records, both in),
 *  seconds, score, kind, corner }] (see the top of this file). */
function placesOf(run, tyre) {
  return run.memo(`grip:places:${tyre}`, () => {
    const shares = slideShares(run, tyre).axle, { t: T, gas, speedKmh: V, wheelLoad: W, steerAngle } = run.cols, w = stepWeights(run);
    const { corner } = cornerKeys(run);
    const larger = i => Math.max(shares[i * 2], shares[i * 2 + 1]);
    const onRoad = i => (W[i * 4] > 0 || W[i * 4 + 1] > 0) && (W[i * 4 + 2] > 0 || W[i * 4 + 3] > 0);
    // the throttle as the game records it, in 32-bit numbers: 95 % recorded is 0.94999999 there, and is no place
    const ok = i => gas[i] < Math.fround(PLACE_THROTTLE) && V[i] > PLACE_KMH && shares[i * 2] < PLACE_SLIDE && shares[i * 2 + 1] < PLACE_SLIDE && onRoad(i);
    // records in a row that pass, ended by a hole
    const found = [];
    for (let i = run.from; i <= run.to;) {
      if (!ok(i)) { i++; continue; }
      let b = i;
      while (b + 1 <= run.to && ok(b + 1) && !(T[b + 1] - T[b] > TRAVEL_HOLE_S + 1e-9)) b++;
      let seconds = 0, score = 0;
      const inCorner = new Map(), steer = [], ws = [];
      for (let j = i; j <= b; j++) {
        seconds += w[j]; score += (1 - larger(j)) * w[j];
        inCorner.set(corner[j], (inCorner.get(corner[j]) ?? 0) + w[j]);
        steer.push(steerAngle[j]); ws.push(w[j]);
      }
      if (seconds >= PLACE_S - 1e-9) {
        let best = 0, bestW = -1;
        for (const [c, cw] of inCorner) if (cw > bestW || (cw === bestW && c < best)) { best = c; bestW = cw; }
        const straight = best === 0 && Math.abs(weightedAt(steer, ws, 0.5)) < STRAIGHT_STEER;
        found.push({ a: i, b, seconds, score, kind: straight ? 'straight' : 'corner', corner: best > 0 ? best : null });
      }
      i = b + 1;
    }
    return found.sort((p, q) => q.score - p.score || p.a - q.a);
  });
}

/** Every place with unused grip in the run's stage, the most unused grip first: [{ a, b (records, both in), seconds,
 *  score, kind, corner }]; for the checks (tools/check_analysis.mjs). Throws as gripUsed. */
export function unusedGripPlaces(run, args) {
  const { tyre } = checked(run, args);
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
  let shares, lim, tyreText, self;
  try {
    checked(run, request);
    shares = slideShares(run, tyre).axle;
    lim = limitOf(run, tyre);
    tyreText = tyreSentence(run, tyre);
    self = selfCheckOf(run, tyre);
    if (self.made && self.under < SELF_STANDS - 1e-9) {
      throw notKnown(`The forces in this run do not fit the ${tyre} tyres: at the places these tyres' limits give, both axles' force over their `
        + `load is under ${SELF_UNDER * 100} % of the run's own highest (its 99th percentile) for only ${Math.floor(100 * self.under)} % of the time, and `
        + `${SELF_STANDS * 100} % is needed. So unused grip is not known for them: the game does not record which tyres were fitted, so ask the player.`);
    }
  } catch (e) {
    if (e instanceof AnalysisError && e.code === 'not-known') return { run: run.name, known: false, road, tyre, why: e.message };
    throw e;
  }
  const { gas, brake, speedKmh: V, steerAngle } = run.cols, w = stepWeights(run);
  const usable = lim.map(l => !l.why), used = usable.some(Boolean) ? usedOf(run, tyre) : null, { forceOverLoad: F } = forceLoadReference(run);
  const larger = i => Math.max(shares[i * 2], shares[i * 2 + 1]);
  const found = placesOf(run, tyre);

  const P = placeOf(run), D = distanceOf(run), time = timeOf(run);
  const describe = (p, k) => {
    let sw = 0, share = 0, kmh = 0, thr = 0, brk = 0, steer = 0, onGas = 0, onBrake = 0;
    const g = [0, 0], gw = [0, 0], f = [0, 0], fw = [0, 0];
    for (let j = p.a; j <= p.b; j++) {
      const wj = w[j];
      sw += wj; share += wj * larger(j); kmh += wj * V[j]; thr += wj * gas[j]; brk += wj * brake[j]; steer += wj * steerAngle[j];
      if (gas[j] >= PEDAL_ON) onGas += wj;
      if (brake[j] >= PEDAL_ON) onBrake += wj;
      for (let a = 0; a < 2; a++) {
        if (usable[a]) { const u = used[j * 2 + a]; if (Number.isFinite(u)) { gw[a] += wj; g[a] += wj * u; } } else if (Number.isFinite(F[a][j])) { fw[a] += wj; f[a] += wj * F[a][j]; }
      }
    }
    const perAxle = (sum, ws, fn) => { const o = {}; AXLES.forEach((ax, a) => { if (ws[a] > 0) o[ax] = fn(sum[a] / ws[a]); }); return Object.keys(o).length ? o : null; };
    const gripUsed_ = perAxle(g, gw, usedText), force = perAxle(f, fw, v => fixed(v, 2));
    const gasMost = onGas > sw / 2, brakeMost = onBrake > sw / 2;
    return {
      n: k + 1, kind: p.kind, x: fixed(P.x[p.a], 1), y: fixed(P.y[p.a], 1), distance: fixed(D[p.a], 1), time: fixed(time[p.a], 3), seconds: fixed(p.seconds, 3),
      slideShare: fixed(share / sw, 2), ...(gripUsed_ ? { gripUsed: gripUsed_ } : {}), ...(force ? { forceOverLoad: force } : {}),
      kmh: fixed(kmh / sw, 1), throttle: fixed(100 * thr / sw, 0), brake: fixed(100 * brk / sw, 0),
      pedals: gasMost && brakeMost ? 'both' : brakeMost ? 'brake' : gasMost ? 'throttle' : 'none',
      steering: fixed(100 * steer / sw, 1), corner: p.corner,
    };
  };
  const corners = found.filter(p => p.kind === 'corner'), straights = found.filter(p => p.kind === 'straight');
  const inCorners = corners.slice(0, most).map(describe), onStraights = straights.slice(0, most).map(describe), shown = [...inCorners, ...onStraights];
  const totalOf = ps => ({ places: ps.length, seconds: fixed(ps.reduce((s, p) => s + p.seconds, 0), 3) });

  const notes = [OTHER_REASONS, PLACE_RULE, TESTED_ON, ROAD_DRY, tyreText, selfSentence(self), limitSentence(lim)];
  if (shown.some(p => p.gripUsed && Object.values(p.gripUsed).includes('at the limit'))) notes.push(AT_LIMIT);
  if (shown.some(p => p.pedals === 'brake')) notes.push(BRAKING);
  if (straights.length) notes.push(STRAIGHTS);
  if (!found.length) notes.push('This run has no place with unused grip by this rule.');
  else if (shown.length < found.length) {
    notes.push(`This run has ${corners.length} places in corners and ${straights.length} on straights; the ${most} with the most unused grip of each are listed.`);
  }
  notes.push(run.why('stage'), run.stageNote);
  return {
    run: run.name, known: true, road, tyre, inCorners, onStraights,
    total: { inCorners: totalOf(corners), onStraights: totalOf(straights) },
    limit: Object.fromEntries(Object.entries(limitAnswer(lim)).map(([ax, l]) => [ax, { ...l, seconds: fixed(l.seconds, 2) }])),
    units: { x: 'm', y: 'm', distance: 'm from the stage\'s start, where the place starts', time: 's from the stage\'s start, where the place starts',
      seconds: 's', slideShare: 'the larger axle\'s share of its limit slip, 1 at the limit',
      gripUsed: `% of the most these tyres gave at that load in this run, per axle, in steps of ${USED_STEP}`,
      forceOverLoad: 'the size of the axle\'s tyres\' forces over their loads, per axle', kmh: 'km/h', throttle: '%', brake: '%',
      pedals: `the pedal at ${PEDAL_ON * 100} % or more for most of the place: brake, throttle, both or none`,
      steering: '% of the game\'s steering scale, positive to the right', halvesApartPct: '%', spreadPct: '%' },
    note: notes.filter(Boolean).join(' '),
  };
}
