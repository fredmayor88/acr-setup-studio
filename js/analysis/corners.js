// The corners of a run: where its driven path bends, numbered from 1 in driving order inside the stage (run.from..run.to),
// with their speeds and phases. A corner is a piece of the path the car drove, not of the way the car pointed: this is
// rally, and a car that slides points elsewhere. Pure: no browser and no Node; worked out once per run (run.memo).
//
// The path (pathOf): the places of the stage's records (place.js placeOf: the middle of the four contact points from
// above), one point every PATH_STEP_M (1 m) of their length, within each piece of path (a reset of the car starts another).
// Its direction at a point is that of the line from the point before to the point after; its curvature over a span is
// the direction's change from the span's first point to its last, over the span's length: the radius of the circle that
// turns as much over as much path. Over BEND_SPAN_M (20 m) that is smooth enough that a steering correction or a bump
// makes no corner (checked on the 26 recorded runs: the same corners at the same places for 20 cars on one stage).
//
// The rule, in order:
// 1. A bend: the points whose curvature over 20 m bends one way by at least BEND_MIN (a radius of 400 m or less), in a row.
// 2. Two bends of the same side join when the path between them is at most JOIN_M (30 m) long and never gets near
//    straight on: it keeps bending their way by at least STRAIGHT_MAX (a radius of 1000 m or less) all the way. Otherwise
//    they are two corners. Bends of two sides (an S-bend) are always two.
// 3. Its ends are taken in to where the curvature over EDGE_SPAN_M (10 m) bends its way by at least BEND_MIN: the 20 m
//    span widens a bend by about 10 m at each end, the 10 m span by 5.
// 4. It is a corner when its path turns by at least CORNER_MIN_DEG (30 degrees) (the 20 m curvature over the bend's
//    points: all of its turn, the ends where it starts and stops bending included), the car moves at
//    TRAVEL_KMH (5 km/h) or more all through it, and the car does not spin in it (events.js spins): a car that stands or
//    spins draws a path that is no road's.
//
// corners(run) -> [{ n, side: 'left' | 'right', x, y (m: its tightest point), from, to (records: all of its phases),
//   bendFrom (the record where it starts to bend), time, distance (s and m of along.js timeOf and distanceOf where it
//   starts to bend), length (m from there to its end), brakingFrom ({ distance, time } where its braking starts, or null),
//   brakingInCorner (the number of the corner before, when its braking begins in that one's exit), radius (m: the
//   tightest 20 m of its path), degrees (how far its path turns), entryKmh (where it starts to bend), lowestKmh and
//   lowestAt ({ distance, phase }: where its lowest speed is), exitKmh (at its end), hits (the body's touches and the
//   landings in it, a touch counted when any of its hits lies in it, a touch and a landing within 0.3 s of each other
//   counted once: events.js hitsAndLandings; its speeds are
//   then not a clean corner's), phases: { braking, entry, middle, exit }, whyNot ({ phase: why it is empty }), cut? }].
//   Each phase is { from, to } (records, both in) or null when it is empty; they follow each other without a gap and
//   without overlap, from `from` to `to`:
//   - braking: from the first record with the brake at BRAKE_ON (5 %) or more in the slowing that leads into the bend,
//     up to where it starts to bend. That slowing holds the last press within APPROACH_M (50 m) before the bend (a car
//     may speed up again after it, into the bend), and begins at the fastest record (the earliest of equal ones) going
//     back from that press before the speed is SPED_UP_KMH (3 km/h) below it (the car sped up from there) or below
//     TRAVEL_KMH (never back through a stop), not before the end of the corner before's middle (or the stage's start). It may so begin in the corner before's exit: that
//     corner's exit, and the corner, end where it begins (brakingInCorner). null without a press in those 50 m (then
//     whyNot says whether the car braked only once the bend began, in its entry), and null when the car stood (below
//     TRAVEL_KMH) between the last press and the bend (whyNot says so);
//   - entry: from where it starts to bend up to the middle;
//   - middle: the tightest part of the bend: around its tightest point, the points in a row whose curvature over 20 m is
//     at least MIDDLE_CURVE (80 %) of the tightest;
//   - exit: from the middle to its end.
//   cut: 'end' when the bend runs into the end of the stage's path (the curvature over 20 m is not known in its last
//   10 m, nor before a reset of the car), 'start' when into its start. What would need the missing part is null:
//   length and degrees, and for 'end' the exit and exitKmh (the corner ends with its middle), for 'start' the braking,
//   the entry and entryKmh (it begins with its middle). Its radius is the tightest seen, and its lowest speed and where it
//   is are those of the part seen.
// cornersAnswer(run, { corner? }) -> the corners tool's answer: the list, or one corner with its phases.
// bendsLeftOut(run) -> the sentence naming the bends left out because the car stood or spun in them, or null.
// cornerRange(run, n, phase?) -> { a, b }: the records of a corner (all its phases) or of one phase, for query.js.
// cornerKeys(run) -> { corner: Int32Array (n, 0 outside), phase: Int8Array (index in CORNER_PHASES, -1 outside) }.

import { AnalysisError } from './errors.js';
import { distanceOf, timeOf, weightsOf } from './along.js';
import { placeOf } from './place.js';
import { BRAKE_ON, hitsAndLandings, spins } from './events.js';
import { TRAVEL_KMH } from '../setups/telemetry.js';
import { roundTo } from './format.js';

export const CORNER_PHASES = Object.freeze(['braking', 'entry', 'middle', 'exit']);
export const PATH_STEP_M = 1; // the path: one point per metre of its length
export const BEND_SPAN_M = 20; // the curvature that finds a bend and gives its radius: the direction's change over this much path (m)
export const EDGE_SPAN_M = 10; // the curvature that places a corner's ends (m)
export const BEND_MIN = 1 / 400; // a bend: the path bends at least this much (1/m: a radius of 400 m or less)
export const STRAIGHT_MAX = 1 / 1000; // near straight on: the path between two bends of one side bends its way less than this (1/m) somewhere
export const JOIN_M = 30; // two bends of one side are one corner only with at most this much path between them (m)
export const CORNER_MIN_DEG = 30; // a corner turns the path by at least this (degrees): in the recorded runs the bends of 25 to 30 degrees are few (10 of 330), those of 20 to 25 many (45)
export { BRAKE_ON }; // the brake pedal at this or more is braking (events.js: a lock-up's too)
export const APPROACH_M = 50; // braking: a corner's braking has a press within this far before the bend starts (m); a car may speed up again after it
export const SPED_UP_KMH = 3; // braking: going back from a bend, a speed this far below the fastest so far is where the car sped up (km/h); more than the speed's wobble on a rough road
export const MIDDLE_CURVE = 0.8; // the middle phase: the bend's tightest part, its curvature (over 20 m) at least this share of the tightest
const CORNERS_PLACES = 'A corner\'s time and distance are where it starts to bend; brakingFrom is where its braking starts; lowestAt '
  + 'is where its lowest speed is, and in which phase.';
const HITS_NOTE = 'A corner with hits (a touch of the body, the hits less than 1 s apart counted once, or a landing inside it) was not driven cleanly: its speeds are not those of a clean corner.';
const BRAKING_BEFORE_NOTE = 'brakingInCorner names the corner before in which this corner\'s braking begins: that corner\'s exit ends there.';
export const CORNERS_NOTE = 'The corners are found on this run\'s own path, so their numbers belong to this run alone: two runs of the same '
  + 'stage are compared by place (x and y, or the distance from the start), not by number.';

const bad = text => new AnalysisError('bad-request', text);
const DEG = 180 / Math.PI;

/** The stage's path, one point per PATH_STEP_M: { x, y: Float64Array, rec: Int32Array (the record at or just after the
 *  point), piece: Int32Array, m }. */
function pathOf(run) {
  return run.memo('corners:path', () => {
    const P = placeOf(run), xs = [], ys = [], recs = [], pieces = [];
    let px = Number.NaN, py = Number.NaN, piece = -1, s = 0, next = 0;
    for (let i = run.from; i <= run.to; i++) {
      const x = P.x[i], y = P.y[i];
      if (Number.isNaN(x)) continue;
      if (P.piece[i] !== piece) { piece = P.piece[i]; px = x; py = y; s = 0; next = PATH_STEP_M; xs.push(x); ys.push(y); recs.push(i); pieces.push(piece); continue; }
      const d = Math.hypot(x - px, y - py);
      // every point of the path between the last record and this one
      for (; s + d >= next; next += PATH_STEP_M) {
        const f = (next - s) / d;
        xs.push(px + f * (x - px)); ys.push(py + f * (y - py)); recs.push(i); pieces.push(piece);
      }
      s += d; px = x; py = y;
    }
    return { x: Float64Array.from(xs), y: Float64Array.from(ys), rec: Int32Array.from(recs), piece: Int32Array.from(pieces), m: xs.length };
  });
}

/** The path's direction at each point (radians, unwrapped within a piece; NaN at a piece's ends). */
function directions(path) {
  const { x, y, piece, m } = path, th = new Float64Array(m).fill(Number.NaN);
  for (let j = 1; j + 1 < m; j++) {
    if (piece[j - 1] !== piece[j + 1]) continue;
    th[j] = Math.atan2(y[j + 1] - y[j - 1], x[j + 1] - x[j - 1]);
    if (!Number.isNaN(th[j - 1])) th[j] = th[j - 1] + remainder(th[j] - th[j - 1]);
  }
  return th;
}
const remainder = d => d - 2 * Math.PI * Math.round(d / (2 * Math.PI));

/** The curvature over `span` metres centred on each point (1/m, positive bending left); NaN where the span leaves the piece. */
function curvature(path, th, span) {
  const h = Math.round(span / 2 / PATH_STEP_M), out = new Float64Array(path.m).fill(Number.NaN);
  for (let j = h; j + h < path.m; j++) {
    if (path.piece[j - h] !== path.piece[j + h]) continue;
    out[j] = (th[j + h] - th[j - h]) / (2 * h * PATH_STEP_M);
  }
  return out;
}

/** The bends of the path (rules 1 to 4 at the top of this file), as { path, list: [{ a, b (path points), sign, tight,
 *  m0, m1 (the middle's path points), radius, degrees, from, to (records), cut? }], left: { stood, spun } (the bends of
 *  30 degrees or more left out, each { side, distance (m from the stage's start, where it starts to bend) }). */
function bendsOf(run) {
  const path = pathOf(run), th = directions(path), k = curvature(path, th, BEND_SPAN_M), edge = curvature(path, th, EDGE_SPAN_M);
  const m = path.m, S = run.cols.speedKmh;
  // 1. one side, at least BEND_MIN, in a row
  const raw = [];
  for (let a = 0; a < m;) {
    if (!(Math.abs(k[a]) >= BEND_MIN)) { a++; continue; }
    const sign = Math.sign(k[a]);
    let b = a;
    while (b + 1 < m && sign * k[b + 1] >= BEND_MIN && path.piece[b + 1] === path.piece[a]) b++;
    raw.push({ a, b, sign });
    a = b + 1;
  }
  // 2. joined when the path between is short and keeps bending their way
  const joined = [];
  for (const q of raw) {
    const p = joined[joined.length - 1];
    if (p && p.sign === q.sign && path.piece[p.b] === path.piece[q.a] && (q.a - p.b) * PATH_STEP_M <= JOIN_M) {
      let near = false;
      for (let j = p.b + 1; j < q.a; j++) if (!(q.sign * k[j] >= STRAIGHT_MAX)) { near = true; break; }
      if (!near) { p.b = q.b; continue; }
    }
    joined.push({ ...q });
  }
  // 3. the ends taken in; 4. what counts
  const spun = spins(run), left = { stood: [], spun: [] }, D = distanceOf(run);
  const out = [];
  for (const { a: a0, b: b0, sign } of joined) {
    let a = a0, b = b0;
    while (a < b && !(sign * edge[a] >= BEND_MIN)) a++;
    while (b > a && !(sign * edge[b] >= BEND_MIN)) b--;
    let turn = 0;
    for (let j = a0; j <= b0; j++) turn += k[j] * PATH_STEP_M;
    const degrees = Math.abs(turn) * DEG;
    if (degrees < CORNER_MIN_DEG) continue;
    const from = path.rec[a], to = path.rec[b];
    let moving = true;
    for (let i = from; i <= to; i++) if (!(S[i] >= TRAVEL_KMH)) { moving = false; break; }
    const place = { side: sign > 0 ? 'left' : 'right', distance: D[from] };
    if (!moving) { left.stood.push(place); continue; }
    if (spun.some(s => s.from <= to && s.to >= from)) { left.spun.push(place); continue; }
    let tight = a0;
    for (let j = a0; j <= b0; j++) if (sign * k[j] > sign * k[tight]) tight = j;
    // the middle: around the tightest point, the curvature at least MIDDLE_CURVE of the tightest, within the bend
    let m0 = tight, m1 = tight;
    const least = MIDDLE_CURVE * sign * k[tight];
    while (m0 > a && sign * k[m0 - 1] >= least) m0--;
    while (m1 < b && sign * k[m1 + 1] >= least) m1++;
    m0 = Math.max(m0, a); m1 = Math.min(m1, b);
    // cut: the bend runs into a place where the path's curvature is not known (the stage's first or last BEND_SPAN_M / 2,
    // or a piece of path's)
    const cutStart = a0 === 0 || Number.isNaN(k[a0 - 1]), cutEnd = b0 === m - 1 || Number.isNaN(k[b0 + 1]);
    out.push({ a, b, sign, tight, m0, m1, radius: 1 / Math.abs(k[tight]), degrees, from, to,
      ...(cutEnd ? { cut: 'end' } : cutStart ? { cut: 'start' } : {}) });
  }
  return { path, list: out, left };
}

/** The run's corners (see the top of this file). */
export function corners(run) {
  return run.memo('corners:list', () => {
    const { path, list } = run.memo('corners:bends', () => bendsOf(run)), S = run.cols.speedKmh, B = run.cols.brake, D = distanceOf(run), T = timeOf(run);
    const knocks = hitsAndLandings(run);
    // first each bend with its middle
    const cs = list.map(c => {
      const m0 = Math.max(c.from, path.rec[c.m0]), m1 = Math.min(c.to, Math.max(m0, path.rec[c.m1]));
      return { c, bendFrom: c.cut === 'start' ? m0 : c.from, to: c.cut === 'end' ? m1 : c.to, m0, m1 };
    });
    // then the braking of each, which may begin in the corner before, after its middle: that corner's exit ends there
    const out = [];
    cs.forEach((x, k) => {
      const prev = k ? cs[k - 1] : null, limit = prev ? prev.m1 : run.from - 1;
      let press = -1, late = false, stood = false;
      if (x.c.cut !== 'start') {
        // the last press within APPROACH_M before the bend (a car may speed up again after it, into the bend); back from
        // it, the fastest point of the slowing it belongs to; the braking from the first press after that.
        // The search for the last press ends at a stop (below TRAVEL_KMH): a press before it is no braking for this bend
        let last = -1;
        for (let i = x.bendFrom - 1; i > limit && D[x.bendFrom] - D[i] <= APPROACH_M; i--) {
          if (S[i] < TRAVEL_KMH) {
            // said only when a press lies before the stop, within those metres
            for (let j = i - 1; j > limit && D[x.bendFrom] - D[j] <= APPROACH_M; j--) if (B && B[j] >= BRAKE_ON) { stood = true; break; }
            break;
          }
          if (B && B[i] >= BRAKE_ON) { last = i; break; }
        }
        if (last >= 0) {
          let fast = last;
          // never back through a stop: the search ends where the speed is below TRAVEL_KMH
          for (let i = last - 1; i > limit && S[i] >= TRAVEL_KMH && S[i] > S[fast] - SPED_UP_KMH; i--) if (S[i] >= S[fast]) fast = i;
          for (let i = fast; i <= last; i++) if (B[i] >= BRAKE_ON) { press = i; break; }
        } else if (B) for (let i = x.bendFrom; i < x.m0; i++) if (B[i] >= BRAKE_ON) { late = true; break; } // it brakes only once it bends
      }
      x.press = press;
      x.late = late;
      x.stood = stood;
      x.limit = limit;
      if (prev && press >= 0 && press <= prev.to) { prev.to = press - 1; prev.nextBraking = k + 1; x.inCorner = k; }
    });
    for (const [k, x] of cs.entries()) {
      const { c, bendFrom, m0, m1, press, to } = x, from = press >= 0 ? press : bendFrom;
      const span = (a, b) => (a <= b ? { from: a, to: b } : null);
      let low = bendFrom;
      for (let i = bendFrom; i <= to; i++) if (S[i] < S[low]) low = i;
      const phases = { braking: press >= 0 ? span(press, bendFrom - 1) : null, entry: span(bendFrom, m0 - 1), middle: { from: m0, to: m1 }, exit: span(m1 + 1, to) };
      // why a phase is empty, in words that are true for this corner
      const whyNot = {};
      if (c.cut === 'start') {
        whyNot.braking = whyNot.entry = 'the stage\'s records (or the path after a reset of the car) begin inside it, so what came before its tightest part is not known';
      } else {
        if (!phases.braking && x.stood) whyNot.braking = 'the car stood still between its last braking and the bend';
        else if (!phases.braking && x.late) whyNot.braking = 'its braking begins only after it starts to bend, so it lies in its entry';
        else if (!phases.braking) {
          whyNot.braking = `the brake was not pressed (${Math.round(BRAKE_ON * 100)} % or more) in the last ${APPROACH_M} m before it starts to bend`
            + `${D[x.bendFrom] - D[Math.max(x.limit, run.from)] < APPROACH_M ? ` (counted from ${x.limit < run.from ? 'the stage\'s start' : `the end of the tightest part of corner ${k}`})` : ''}`;
        }
        if (!phases.entry) whyNot.entry = 'its tightest part begins where it starts to bend';
      }
      if (c.cut === 'end') whyNot.exit = 'the stage\'s records (or the path before a reset of the car) end inside it, so what comes after its tightest part is not known';
      else if (!phases.exit) whyNot.exit = x.nextBraking ? `the braking for corner ${x.nextBraking} begins right after its tightest part` : 'its tightest part reaches its end';
      let hits = 0;
      for (const spans of knocks) if (spans.some(([a, b]) => a <= to && b >= from)) hits++;
      const cutEnd = c.cut === 'end', cutStart = c.cut === 'start';
      out.push({
        n: k + 1, side: c.sign > 0 ? 'left' : 'right', x: path.x[c.tight], y: path.y[c.tight], from, to, bendFrom,
        time: T[bendFrom], distance: D[bendFrom], length: cutEnd || cutStart ? null : D[to] - D[bendFrom],
        brakingFrom: press >= 0 ? { distance: D[press], time: T[press] } : null,
        ...(x.inCorner ? { brakingInCorner: x.inCorner } : {}),
        radius: c.radius, degrees: cutEnd || cutStart ? null : c.degrees,
        entryKmh: cutStart ? null : S[bendFrom], lowestKmh: S[low], exitKmh: cutEnd ? null : S[to],
        lowestAt: { distance: D[low], phase: CORNER_PHASES.find(p => phases[p] && low >= phases[p].from && low <= phases[p].to) },
        hits, phases, whyNot, ...(c.cut ? { cut: c.cut } : {}),
      });
    }
    return out;
  });
}

/** The sentence that names the bends of CORNER_MIN_DEG or more left out because the car stood or spun in them, each
 *  with its side and its place (m from the stage's start, where it starts to bend); null when there is none. */
export function bendsLeftOut(run) {
  const { left } = run.memo('corners:bends', () => bendsOf(run));
  const places = list => {
    const each = list.map(p => (Number.isFinite(p.distance) ? `a ${p.side} bend at ${Math.round(p.distance)} m` : `a ${p.side} bend whose place is not known`));
    const known = list.some(p => Number.isFinite(p.distance));
    return `${each.length > 1 ? `${each.slice(0, -1).join(', ')} and ${each[each.length - 1]}` : each[0]}${known ? ' from the stage\'s start' : ''}`;
  };
  const out = [];
  if (left.stood.length) out.push(`${left.stood.length} ${left.stood.length === 1 ? 'bend' : 'bends'} of ${CORNER_MIN_DEG} degrees or more ${left.stood.length === 1 ? 'was' : 'were'} left out because the car stood (under ${TRAVEL_KMH} km/h) in ${left.stood.length === 1 ? 'it' : 'them'}: ${places(left.stood)}`);
  if (left.spun.length) out.push(`${left.spun.length} ${left.spun.length === 1 ? 'bend' : 'bends'} of ${CORNER_MIN_DEG} degrees or more ${left.spun.length === 1 ? 'was' : 'were'} left out because the car spun in ${left.spun.length === 1 ? 'it' : 'them'}: ${places(left.spun)}`);
  return out.length ? `${out.join('; ')}.` : null;
}

/** The corner numbered n, or bad-request naming how many there are. */
function cornerNumbered(run, n) {
  if (!Number.isInteger(n) || n < 1) throw bad('A corner is named by its number, a whole number from 1 (the corners list gives them).');
  const list = corners(run);
  if (n > list.length) {
    const left = bendsLeftOut(run), why = left ? ` ${left}` : '';
    throw bad(list.length ? `This run has ${list.length} ${list.length === 1 ? 'corner' : 'corners'}, numbered 1 to ${list.length}; there is no corner ${n}.${why}`
      : `This run has no corner: its path never turns by ${CORNER_MIN_DEG} degrees or more in one bend where the car moves and does not spin.${why}`);
  }
  return list[n - 1];
}

/** A phase's name: one of CORNER_PHASES, else bad-request. */
export function checkPhase(phase) {
  if (!CORNER_PHASES.includes(phase)) throw bad(`A corner's phase is one of ${CORNER_PHASES.map(p => `"${p}"`).join(', ')}.`);
  return phase;
}

/** The records of corner n (all its phases), or of one of its phases: { a, b }. */
export function cornerRange(run, n, phase) {
  const c = cornerNumbered(run, n);
  if (phase === undefined || phase === null) return { a: c.from, b: c.to };
  const p = c.phases[checkPhase(phase)];
  if (!p) throw new AnalysisError('not-known', `Corner ${n} has no ${phase} phase in this run: ${c.whyNot[phase]}.`);
  return { a: p.from, b: p.to };
}

/** The corner holding most of the time of records a..b (both included; by along.js weightsOf, the equal earlier number
 *  on a tie): { corner: its number, or null when most of the time lies in none; inNone: true when no record lies in a
 *  corner }. The one rule of grip.js unusedGrip's places and of the events' slides (tools.js gives it to eventsAnswer). */
export function cornerHolding(run, a, b) {
  const { corner } = cornerKeys(run), w = weightsOf(run), inCorner = new Map();
  for (let j = a; j <= b; j++) inCorner.set(corner[j], (inCorner.get(corner[j]) ?? 0) + w[j]);
  let best = 0, bestW = -1;
  for (const [c, cw] of inCorner) if (cw > bestW || (cw === bestW && c < best)) { best = c; bestW = cw; }
  return { corner: best > 0 ? best : null, inNone: inCorner.size === 1 && inCorner.has(0) };
}

/** For each record, its corner's number (0 outside every corner) and its phase (-1 outside). */
export function cornerKeys(run) {
  return run.memo('corners:keys', () => {
    const n = run.cols.n, corner = new Int32Array(n), phase = new Int8Array(n).fill(-1);
    for (const c of corners(run)) {
      for (let i = c.from; i <= c.to; i++) corner[i] = c.n;
      CORNER_PHASES.forEach((name, k) => { const p = c.phases[name]; if (p) for (let i = p.from; i <= p.to; i++) phase[i] = k; });
    }
    return { corner, phase };
  });
}

/** For grip.js (a place on a straight): whether the path is near straight on, its curvature over BEND_SPAN_M
 *  under STRAIGHT_MAX either way (a radius of over 1000 m), at every path point between records a and b (the points whose
 *  record, the one at or just after them, is after a and at most b). False where such a point's curvature is not known
 *  (the stage's first and last 10 m, a piece's ends) and where no point lies there. */
export function straightThrough(run, a, b) {
  const { rec, k, m } = run.memo('corners:straightCurve', () => {
    const path = pathOf(run);
    return { rec: path.rec, k: curvature(path, directions(path), BEND_SPAN_M), m: path.m };
  });
  // the first point whose record is after a
  let lo = 0, hi = m;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rec[mid] > a) hi = mid; else lo = mid + 1; }
  let any = false;
  for (let j = lo; j < m && rec[j] <= b; j++) {
    any = true;
    if (!(Math.abs(k[j]) < STRAIGHT_MAX)) return false;
  }
  return any;
}

const sig = v => Number(v.toPrecision(3));

/** The corners tool's answer: every corner, or one (request.corner) with its phases. */
export function cornersAnswer(run, request = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw bad('A question about corners is { "corner": n } or {} for all of them.');
  const extra = Object.keys(request).filter(k => k !== 'corner');
  if (extra.length) throw bad(`A question about corners takes "corner" only, not ${extra.map(k => `"${k}"`).join(', ')}.`);
  const T = timeOf(run), D = distanceOf(run), list = corners(run);
  const or = (v, f) => (v === null || v === undefined ? null : f(v));
  const range = ({ from, to }) => ({ time: roundTo(T[from], 3), distance: roundTo(D[from], 1), seconds: roundTo(T[to] - T[from], 3), length: roundTo(D[to] - D[from], 1) });
  const one = (c, phases) => ({
    n: c.n, side: c.side, x: roundTo(c.x, 1), y: roundTo(c.y, 1), time: roundTo(c.time, 3), distance: roundTo(c.distance, 1),
    seconds: roundTo(T[c.to] - T[c.bendFrom], 3), length: or(c.length, v => roundTo(v, 1)),
    brakingFrom: c.brakingFrom ? { time: roundTo(c.brakingFrom.time, 3), distance: roundTo(c.brakingFrom.distance, 1) } : null,
    ...(c.brakingInCorner ? { brakingInCorner: c.brakingInCorner } : {}),
    radius: sig(c.radius), degrees: or(c.degrees, Math.round),
    entryKmh: or(c.entryKmh, v => roundTo(v, 1)), lowestKmh: roundTo(c.lowestKmh, 1), lowestAt: { distance: roundTo(c.lowestAt.distance, 1), phase: c.lowestAt.phase },
    exitKmh: or(c.exitKmh, v => roundTo(v, 1)), hits: c.hits,
    ...(c.cut ? { cut: c.cut, notKnown: c.cut === 'end'
      ? 'The stage\'s records end inside this corner: its exit, exit speed, whole angle and length are not known; its radius is the tightest seen, and its lowest speed and where it is are those of the part seen.'
      : 'The stage\'s records begin inside this corner: its braking, entry, entry speed, whole angle and length are not known; its radius is the tightest seen, and its lowest speed and where it is are those of the part seen.' } : {}),
    ...(phases ? { phases: Object.fromEntries(CORNER_PHASES.map(p => [p, c.phases[p] ? range(c.phases[p]) : null])),
      ...(Object.keys(c.whyNot).length ? { emptyPhases: Object.fromEntries(CORNER_PHASES.filter(p => c.whyNot[p]).map(p => [p, `${c.whyNot[p][0].toUpperCase()}${c.whyNot[p].slice(1)}.`])) } : {}) } : {}),
  });
  const asked = request.corner !== undefined && request.corner !== null;
  const shown = asked ? [one(cornerNumbered(run, request.corner), true)] : list.map(c => one(c, false));
  const notes = [CORNERS_NOTE, CORNERS_PLACES];
  if (shown.some(c => c.hits)) notes.push(HITS_NOTE);
  if (shown.some(c => c.brakingInCorner)) notes.push(BRAKING_BEFORE_NOTE);
  notes.push(bendsLeftOut(run), run.why('stage'), run.stageNote);
  return {
    run: run.name, count: list.length, corners: shown,
    units: { x: 'm', y: 'm', time: 's from the stage\'s start, where it starts to bend', distance: 'm from the stage\'s start, where it starts to bend', seconds: 's', length: 'm', radius: 'm', degrees: '°',
      entryKmh: 'km/h', lowestKmh: 'km/h', exitKmh: 'km/h' },
    note: notes.filter(Boolean).join(' '),
  };
}
