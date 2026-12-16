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
//   distance, length (m of along.js distanceOf: where it starts, and up to its end), radius (m: the tightest 20 m of its
//   path), degrees (how far its path turns), entryKmh (where it starts to bend), lowestKmh, exitKmh (at its end),
//   phases: { braking, entry, middle, exit } }]. Each phase is { from, to } (records, both in) or null when it is empty;
//   they follow each other without a gap and without overlap, from `from` to `to`:
//   - braking: from the first record with the brake at BRAKE_ON (5 %) or more after the fastest point of the slowing
//     that leads into the bend, up to where it starts to bend; null without braking there. That fastest point: going
//     back from where it bends, the fastest record before the speed is SPED_UP_KMH (3 km/h) below it (the car sped up
//     from there), and not before the corner before (or the stage's start). A press before the car last sped up
//     belongs to something else;
//   - entry: from where it starts to bend up to the middle;
//   - middle: around its lowest speed, the records in a row at most MIDDLE_SHARE (5 %) above it: the slowest part;
//   - exit: from the middle to its end.
// cornersAnswer(run, { corner? }) -> the corners tool's answer: the list, or one corner with its phases.
// cornerRange(run, n, phase?) -> { a, b }: the records of a corner (all its phases) or of one phase, for query.js.
// cornerKeys(run) -> { corner: Int32Array (n, 0 outside), phase: Int8Array (index in CORNER_PHASES, -1 outside) }.

import { AnalysisError } from './errors.js';
import { distanceOf, timeOf } from './along.js';
import { placeOf } from './place.js';
import { spins } from './events.js';
import { TRAVEL_KMH } from '../setups/telemetry.js';

export const CORNER_PHASES = Object.freeze(['braking', 'entry', 'middle', 'exit']);
export const PATH_STEP_M = 1; // the path: one point per metre of its length
export const BEND_SPAN_M = 20; // the curvature that finds a bend and gives its radius: the direction's change over this much path (m)
export const EDGE_SPAN_M = 10; // the curvature that places a corner's ends (m)
export const BEND_MIN = 1 / 400; // a bend: the path bends at least this much (1/m: a radius of 400 m or less)
export const STRAIGHT_MAX = 1 / 1000; // near straight on: the path between two bends of one side bends its way less than this (1/m) somewhere
export const JOIN_M = 30; // two bends of one side are one corner only with at most this much path between them (m)
export const CORNER_MIN_DEG = 30; // a corner turns the path by at least this (degrees): in the recorded runs the bends of 25 to 30 degrees are few (10 of 330), those of 20 to 25 many (45)
export const BRAKE_ON = 0.05; // the brake pedal at this or more is braking (0 to 1)
export const SPED_UP_KMH = 3; // braking: going back from a bend, a speed this far below the fastest so far is where the car sped up (km/h); more than the speed's wobble on a rough road
export const MIDDLE_SHARE = 0.05; // the middle phase: the speed at most this share above the corner's lowest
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

/** The bends of the path (rules 1 to 4 at the top of this file), as [{ a, b, sign, tight (the point of the tightest 20 m),
 *  radius, degrees }] of path points. */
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
  const spun = spins(run);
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
    if (!moving || spun.some(s => s.from <= to && s.to >= from)) continue;
    let tight = a0;
    for (let j = a0; j <= b0; j++) if (sign * k[j] > sign * k[tight]) tight = j;
    out.push({ a, b, sign, tight, radius: 1 / Math.abs(k[tight]), degrees, from, to });
  }
  return { path, list: out };
}

/** The run's corners (see the top of this file). */
export function corners(run) {
  return run.memo('corners:list', () => {
    const { path, list } = bendsOf(run), S = run.cols.speedKmh, B = run.cols.brake, D = distanceOf(run);
    let before = run.from - 1;
    return list.map((c, k) => {
      const { from: bendFrom, to } = c;
      // the slowest part: around the first record of the lowest speed, at most MIDDLE_SHARE above it
      let low = bendFrom;
      for (let i = bendFrom; i <= to; i++) if (S[i] < S[low]) low = i;
      const band = S[low] * (1 + MIDDLE_SHARE);
      let m0 = low, m1 = low;
      while (m0 > bendFrom && S[m0 - 1] <= band) m0--;
      while (m1 < to && S[m1 + 1] <= band) m1++;
      // the braking: from the first press after the fastest point of the slowing that leads into the bend: back from
      // where it bends, the fastest record until the car was SPED_UP_KMH slower (it sped up from there), or the corner before
      let fast = bendFrom;
      for (let i = bendFrom - 1; i > before && S[i] > S[fast] - SPED_UP_KMH; i--) if (S[i] > S[fast]) fast = i;
      let press = -1;
      for (let i = fast; i < bendFrom; i++) if (B && B[i] >= BRAKE_ON) { press = i; break; }
      before = to;
      const span = (a, b) => (a <= b ? { from: a, to: b } : null);
      const from = press >= 0 ? press : bendFrom;
      return {
        n: k + 1, side: c.sign > 0 ? 'left' : 'right', x: path.x[c.tight], y: path.y[c.tight], from, to,
        distance: D[from], length: D[to] - D[from], radius: c.radius, degrees: c.degrees,
        entryKmh: S[bendFrom], lowestKmh: S[low], exitKmh: S[to],
        phases: { braking: press >= 0 ? span(press, bendFrom - 1) : null, entry: span(bendFrom, m0 - 1), middle: { from: m0, to: m1 }, exit: span(m1 + 1, to) },
      };
    });
  });
}

/** The corner numbered n, or bad-request naming how many there are. */
function cornerNumbered(run, n) {
  if (!Number.isInteger(n) || n < 1) throw bad('A corner is named by its number, a whole number from 1 (the corners list gives them).');
  const list = corners(run);
  if (n > list.length) {
    throw bad(list.length ? `This run has ${list.length} ${list.length === 1 ? 'corner' : 'corners'}, numbered 1 to ${list.length}; there is no corner ${n}.`
      : 'This run has no corner: its path never turns by 30 degrees or more in one bend.');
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
  if (!p) {
    throw new AnalysisError('not-known', `Corner ${n} has no ${phase} phase in this run: ${phase === 'braking' ? 'the brake was not pressed between the fastest '
      + 'point of the slowing that leads into it and where it starts to bend' : phase === 'entry' ? 'its lowest speed is where it starts to bend' : 'its lowest speed is at its end'}.`);
  }
  return { a: p.from, b: p.to };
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

const fixed = (v, d) => { const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };
const sig = v => Number(v.toPrecision(3));

/** The corners tool's answer: every corner, or one (request.corner) with its phases. */
export function cornersAnswer(run, request = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw bad('A question about corners is { "corner": n } or {} for all of them.');
  const extra = Object.keys(request).filter(k => k !== 'corner');
  if (extra.length) throw bad(`A question about corners takes "corner" only, not ${extra.map(k => `"${k}"`).join(', ')}.`);
  const T = timeOf(run), D = distanceOf(run), list = corners(run);
  const range = ({ from, to }) => ({ time: fixed(T[from], 3), distance: fixed(D[from], 1), seconds: fixed(T[to] - T[from], 3), length: fixed(D[to] - D[from], 1) });
  const one = (c, phases) => ({
    n: c.n, side: c.side, x: fixed(c.x, 1), y: fixed(c.y, 1), ...range(c), radius: sig(c.radius), degrees: Math.round(c.degrees),
    entryKmh: fixed(c.entryKmh, 1), lowestKmh: fixed(c.lowestKmh, 1), exitKmh: fixed(c.exitKmh, 1),
    ...(phases ? { phases: Object.fromEntries(CORNER_PHASES.map(p => [p, c.phases[p] ? range(c.phases[p]) : null])) } : {}),
  });
  const asked = request.corner !== undefined && request.corner !== null;
  const shown = asked ? [one(cornerNumbered(run, request.corner), true)] : list.map(c => one(c, false));
  const note = [CORNERS_NOTE, run.why('stage'), run.stageNote].filter(Boolean).join(' ');
  return {
    run: run.name, count: list.length, corners: shown,
    units: { x: 'm', y: 'm', time: 's from the stage\'s start', distance: 'm from the stage\'s start', seconds: 's', length: 'm', radius: 'm', degrees: '°',
      entryKmh: 'km/h', lowestKmh: 'km/h', exitKmh: 'km/h' },
    note,
  };
}
