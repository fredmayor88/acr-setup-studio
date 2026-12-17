// Two runs of the same stage, side by side: where along the stage the second run gained or lost time on the first,
// at the same place on the ground, and any measurements of both at those places. Pure: no browser and no Node.
//
// compareRuns(a, b, { values, points, range, road, tyre }) -> answer
//   a, b: run.js Runs of the same stage (their track names equal; else bad-request). Different cars may be compared: the
//   answer says so. Each needs the game's stage clock (else not-known).
//
// How it compares: by place, never by distance driven (two drivers drive different lines and lengths). The first run's
// line is its places (place.js placeOf) from its stage's start to its end, thinned to one point every LINE_STEP_M; where the
// car stood (moved less than STAND_M), a point takes the time it left (but the line's last point, its arrival). Each
// record of the second run is matched to the nearest point of that line, moving forward only: from where its last record
// matched, at most as far ahead as the second run moved since then plus LOOK_AHEAD_M. A record further than OFF_LINE_M
// from the line has no match (off the line), and so has one past either end of the line or on a piece of the line across a
// gap in the first run's recording (where nothing is known of the first run). A record of the second run that moved less than
// STAND_M from its last match is passed over, so a place counts when the second run leaves it too. The first match is the point within
// OFF_LINE_M whose stage time is nearest the second run's, so a stage that passes a place twice is matched right.
// Two times. The rows' s and other_s are each run's time from its own stage's start (along.js timeOf), the
// time corners, events and series give, so a place in this answer can be found in theirs. otherBehind_s is the difference
// on the game's stage clock: for a run that holds the stage's start that same time (along.js timeOf, the clock), so it is
// other_s less s; for a run that does not, the clock as the game shows it (telemetry.js stageTimes, the page's: the clock's
// steps of 10 ms filled in by the recorded time), where its s counts from its first record. A
// match's times on the first run are the line's, interpolated between its two points; otherBehind_s is the second run's
// clock less that: positive, the second run is slower there (it reached the place later). At a finish both runs hold, it
// equals the difference of the two stage times (the check C26 checks it within CHECK_S).
// Once a record of the second run has passed the end of the first run's line, the rest of the second run counts as past
// that end (beyond), not as off the line; so do its records with no match before its first match, when that lies within
// OFF_LINE_M of the line's start (the first run does not hold the stage's start, the second does). Cars: "different cars" only when both are known and differ, or their car names
// differ; one car name with a car not known says which run's car is not known.
// Positions are the first run's metres from its stage's start (along.js distanceOf). Rows: equal steps of them over the
// stretch both runs cover; each row gives the place at its step's end and, per value, the time-weighted mean of each
// run's records in the step (the second run's: its records matched in the step). Per corner of the first run
// (corners.js): the time the second run lost in it (otherLost_s, its otherBehind_s at the corner's end less at its start,
// from the start of its braking).

import { AnalysisError } from './errors.js';
import { keyOf, rounded } from './measurements.js';
import { DEFAULT_POINTS, MOST_CHARACTERS, MOST_POINTS, argNotes, argsAsked, keysFit, partsOf, read, valuesAsked } from './query.js';
import { PER_VALUES } from './measurements.js';
import { distanceOf, holesWhy, timeOf, weightsOf } from './along.js';
import { placeOf } from './place.js';
import { bendsLeftOut, corners } from './corners.js';
import { SLIDE_POINTS_TEXT, slidePointsOf } from './events.js';
import { stageTimes } from '../setups/telemetry.js';
import { list, roundTo } from './format.js';

export const LINE_STEP_M = 0.5; // the first run's line: a point every this far (m)
export const OFF_LINE_M = 15; // a record of the second run further than this from the line has no match (m)
export const LOOK_AHEAD_M = 30; // a match lies at most this far ahead along the line, beyond how far the second run moved (m)
export const STAND_M = 0.01; // a car that moved less than this stood (m): a point of the line takes the time it left; a record of the second run that moved less from its last match adds nothing
export const MATCH_GAP_M = 5; // two matches further apart along the line than this: nothing is known between them (m)
export const CHECK_S = 0.05; // the difference at a finish both runs hold equals the stage times' within this (s)
const CELL_M = 16; // the grid that finds the line's points near a place: a cell (m), wider than OFF_LINE_M
const KEYS = ['values', 'points', 'range', 'road', 'tyre'];

const bad = text => new AnalysisError('bad-request', text);
const secs = v => roundTo(v, 3);
const metres = v => roundTo(v, 1);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
// with a grip value: one road and one tyre stand for both runs
const BOTH_RUNS = 'The road and the tyres given count for both runs: if the two had different ones, leave the grip values out here and '
  + 'ask measure or series of each run.';
/** A note about the second run, each of its sentences beginning "The second run: " (a sentence ends with a full stop
 *  and a space before a capital letter, a digit or a quote). */
const secondRun = text => text.split(/(?<=\.) (?=[A-Z0-9"])/).map(s => `The second run: ${s}`).join(' ');

export const UNITS = Object.freeze({
  m: 'metres along the first run from its stage\'s start, at the end of the row\'s step',
  s: 'the first run\'s time there (s) from its stage\'s start, the time corners, events and series give',
  other_s: 'the second run\'s time at the same place (s) from its own stage\'s start, the time corners, events and series give for it',
  otherBehind_s: 'the second run\'s time less the first\'s at the same place (s) by the game\'s stage clock: positive, the second run is '
    + 'behind (slower so far); its change from one row to the next is the time lost (+) or gained (-) in between. It is other_s less s '
    + 'when both runs hold the stage\'s start; for a run that does not hold the stage\'s start, its time counts from its first record on the '
    + 'stage and its clock from the game\'s start',
  slidePoints: `each run's slide points, the page's sideways score of its stage (null: under 100 m of the stage driven). ${SLIDE_POINTS_TEXT}`,
  otherLost_s: 'per corner of the first run: the time the second run lost in it (s), from the start of its braking to its end; negative: gained',
  values: 'per value and part: the time-weighted mean of the first run\'s records in the step, and with " other" the second run\'s records '
    + 'matched to the step, both without the records where the car stood; null: no number there',
});

// ------------------------------------------------------------------ the first run's line

/** The first run's line (see the top of this file), kept with the run. */
function lineOf(run) {
  return run.memo('compare:line', () => {
    const { x: X, y: Y, piece: P } = placeOf(run), w = weightsOf(run);
    const idx = [];
    let near = -1; // the last record within STAND_M of the last point kept
    for (let i = run.from; i <= run.to; i++) {
      if (!Number.isFinite(X[i])) continue;
      const k = idx[idx.length - 1];
      if (k === undefined) { idx.push(i); near = i; continue; }
      const apart = Math.hypot(X[i] - X[k], Y[i] - Y[k]);
      if (P[i] === P[k] && apart < STAND_M) { near = i; continue; }
      if (apart >= LINE_STEP_M || P[i] !== P[k]) {
        // where the car stood, a place's time is when it left it: the last record there (the line's end keeps its arrival)
        idx[idx.length - 1] = near;
        idx.push(i);
        near = i;
      }
    }
    const n = idx.length, cum = new Float64Array(n), broken = new Uint8Array(Math.max(0, n - 1));
    for (let k = 1; k < n; k++) {
      const i = idx[k - 1], j = idx[k];
      cum[k] = cum[k - 1] + Math.hypot(X[j] - X[i], Y[j] - Y[i]);
      // a gap in the recording (a record that stands for no time) or a new piece of path (the car was put elsewhere)
      if (P[i] !== P[j]) broken[k - 1] = 1;
      else for (let r = i; r < j; r++) if (w[r] === 0) { broken[k - 1] = 1; break; }
    }
    // the grid: each segment in the cells of both its ends
    const grid = new Map(), cell = (x, y) => `${Math.floor(x / CELL_M)},${Math.floor(y / CELL_M)}`;
    const put = (key, k) => { let l = grid.get(key); if (!l) grid.set(key, l = []); if (l[l.length - 1] !== k) l.push(k); };
    for (let k = 0; k + 1 < n; k++) { put(cell(X[idx[k]], Y[idx[k]]), k); put(cell(X[idx[k + 1]], Y[idx[k + 1]]), k); }
    return { idx: Int32Array.from(idx), cum, broken, grid, X, Y };
  });
}

/** The line's segments near (x, y): every segment with an end in the 3 x 3 cells around it. */
function near(line, x, y) {
  const cx = Math.floor(x / CELL_M), cy = Math.floor(y / CELL_M), out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const l = line.grid.get(`${cx + dx},${cy + dy}`); if (l) for (const k of l) out.push(k); }
  return out;
}

/** Where (x, y) lies on segment k: { u (0 to 1 along it), d (m from it) }. */
function onSegment(line, k, x, y) {
  const i = line.idx[k], j = line.idx[k + 1], x0 = line.X[i], y0 = line.Y[i], ex = line.X[j] - x0, ey = line.Y[j] - y0;
  const len2 = ex * ex + ey * ey;
  const u = len2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * ex + (y - y0) * ey) / len2)) : 0;
  return { u, d: Math.hypot(x - x0 - u * ex, y - y0 - u * ey) };
}

// ------------------------------------------------------------------ the stage times

/** A run's stage time per record on the game's stage clock: along.js timeOf for a run that holds the stage's start, else
 *  telemetry.js stageTimes (NaN where the clock shows none); kept with the run. */
function stageClockOf(run) {
  return run.memo('compare:clock', () => {
    const S = stageTimes(run.cols);
    if (S && run.startSeen) return timeOf(run);
    if (!S) {
      throw new AnalysisError('not-known', `${run.name} was saved without the game's stage clock, so its stage time at each place is not `
        + 'known and it cannot be compared with another run.');
    }
    return S;
  });
}

// ------------------------------------------------------------------ matching

/** Each record of b matched to a's line: { j, d (a's m), at (a's s), bt (b's s) } in order, and the counts of the others. */
function match(a, b) {
  const line = lineOf(a), { idx, cum, broken } = line, nSeg = idx.length - 1;
  if (nSeg < 1) throw new AnalysisError('not-known', `${a.name} has no line to compare with: its stage has fewer than two records with a place on the ground.`);
  const A = stageClockOf(a), B = stageClockOf(b), Da = distanceOf(a), Ta = timeOf(a), Tb = timeOf(b);
  const { x: XB, y: YB } = placeOf(b);
  const lerp = (arr, k, u) => arr[idx[k]] + u * (arr[idx[k + 1]] - arr[idx[k]]);
  const aTime = (k, u) => lerp(A, k, u);
  const out = { j: [], d: [], at: [], bt: [], ta: [], tb: [] };
  let k0 = -1, u0 = 0, lx = 0, ly = 0, ended = false;
  // records with no match before the first one: before the line's start when the first match lies near it, else off the line
  let before = 0, beforeS = 0;
  const lineEnd = cum[nSeg];
  const segLength = k => cum[k + 1] - cum[k];
  const left = { offLine: 0, offLineS: 0, back: 0, inHole: 0, noPlace: 0, beyond: 0, noClock: 0 };
  const wb = weightsOf(b);
  for (let j = b.from; j <= b.to; j++) {
    const x = XB[j], y = YB[j];
    if (!Number.isFinite(x)) { left.noPlace++; continue; }
    const bt = B[j];
    if (!Number.isFinite(bt)) { left.noClock++; continue; }
    // past the end of the first run's line: the rest of the second run is beyond it too
    if (ended) { left.beyond++; continue; }
    // standing since its last match: nothing new; the place counts when the car leaves it, as on the first run's line
    if (k0 >= 0 && Math.hypot(x - lx, y - ly) < STAND_M) continue;
    const reach = k0 < 0 ? Infinity : cum[k0] + Math.hypot(x - lx, y - ly) + LOOK_AHEAD_M;
    let best = -1, bestU = 0, bestKey = Infinity, behind = false;
    for (const k of near(line, x, y)) {
      if (cum[k] > reach) continue;
      const { u, d } = onSegment(line, k, x, y);
      if (d > OFF_LINE_M) continue;
      if (k < k0 || (k === k0 && u < u0)) { behind = true; continue; } // forward only
      // the first match: the stage time nearest the second run's; later ones: the nearest place
      const key = k0 < 0 ? Math.abs(aTime(k, u) - bt) || 0 : d;
      if (key < bestKey) { best = k; bestU = u; bestKey = key; }
    }
    // nothing found near the line's end, after a match close to it: the second run has gone on past the end
    if (best < 0 && k0 >= 0 && lineEnd - (cum[k0] + u0 * segLength(k0)) <= OFF_LINE_M) { ended = true; left.beyond++; continue; }
    if (best < 0 && behind) { left.back++; continue; }
    if (best < 0 && k0 < 0) { before++; beforeS += wb[j]; continue; }
    if (best < 0) { left.offLine++; left.offLineS += wb[j]; continue; }
    // before the line's start or past its end: not on the line
    if (best === nSeg - 1 && bestU === 1 && k0 >= 0) { ended = true; left.beyond++; continue; }
    if ((best === 0 && bestU === 0) || (best === nSeg - 1 && bestU === 1)) { left.beyond++; continue; }
    if (k0 < 0 && before) {
      if (cum[best] + bestU * segLength(best) <= OFF_LINE_M) left.beyond += before;
      else { left.offLine += before; left.offLineS += beforeS; }
      before = 0;
    }
    k0 = best; u0 = bestU; lx = x; ly = y;
    if (broken[best]) { left.inHole++; continue; }
    const at = aTime(best, bestU);
    if (!Number.isFinite(at)) { left.noClock++; continue; }
    out.j.push(j); out.d.push(lerp(Da, best, bestU)); out.at.push(at); out.bt.push(bt); out.ta.push(lerp(Ta, best, bestU)); out.tb.push(Tb[j]);
  }
  if (before) { left.offLine += before; left.offLineS += beforeS; }
  return { ...out, left };
}

/** At a's metres d, from the matches: { gap: otherBehind_s on the clock, ta, tb: each run's time from its stage's start }
 *  (null where no two close matches hold d). */
function gapAt(M, d) {
  const D = M.d, n = D.length;
  if (!n || d < D[0] || d > D[n - 1]) return null;
  let lo = 0, hi = n - 1; // D never falls: the last match at or before d
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (D[m] <= d) lo = m; else hi = m; }
  if (D[lo] > d) return null;
  if (D[lo] === d || lo === n - 1) return pointAt(M, lo);
  if (D[hi] - D[lo] > MATCH_GAP_M) return null;
  const f = D[hi] > D[lo] ? (d - D[lo]) / (D[hi] - D[lo]) : 0, p = pointAt(M, lo), q = pointAt(M, hi);
  return { gap: p.gap + f * (q.gap - p.gap), ta: p.ta + f * (q.ta - p.ta), tb: p.tb + f * (q.tb - p.tb) };
}
/** The times of match r. */
const pointAt = (M, r) => ({ gap: M.bt[r] - M.at[r], ta: M.ta[r], tb: M.tb[r] });

/** The cars of an answer: { car } for one car, { car, otherCar } for two different cars; each the run's own, a car not known
 *  by its car name. */
function carsOf(a, b) {
  const differ = (a.slug && b.slug && a.slug !== b.slug) || a.carModel !== b.carModel;
  return differ ? { car: a.slug ?? a.carModel, otherCar: b.slug ?? b.carModel } : { car: a.slug ?? a.carModel };
}

/** One car name and a car not known on one side or both: which, and why (run.js why('car')). */
function carNoteOf(a, b) {
  if (a.carModel !== b.carModel || (a.slug && b.slug)) return null;
  const which = !a.slug && !b.slug ? 'The car of neither run is known' : !a.slug ? 'The first run\'s car is not known' : 'The second run\'s car is not known';
  return `Both runs were recorded with the car name "${a.carModel}". ${which}: ${(a.slug ? b : a).why('car')}`;
}

// ------------------------------------------------------------------ the answer

/** On the start: what atStart holds when both runs hold the stage's start and the comparison begins there; when a run does
 *  not hold it, that the rows' other_s less s is off by about the difference of the clocks at their first records. */
function startNote(a, b, head, fromStart) {
  const late = [a, b].filter(r => r.startSeen !== true);
  if (!late.length) {
    return fromStart && 'atStart is otherBehind_s at the first place compared: it holds any time either run stood at the start with the '
      + 'stage clock running, and the small difference of where each car\'s place (the middle of its four tyres) sat on the start line.';
  }
  const who = late.length === 2 ? 'Neither run holds' : `${late[0] === a ? 'The first' : 'The second'} run does not hold`;
  const { s, other_s: o, otherBehind_s: g } = head.atStart;
  return `${who} the stage's start, so in the rows other_s less s is not the time difference at a place (it is about `
    + `${roundTo(Math.abs(o - s - g), 1)} s off); otherBehind_s is.`;
}

function checkRange(range) {
  if (range === undefined || range === null) return null;
  const form = 'A range of a comparison is { "distance": [from, to] } in metres along the first run from its stage\'s start, the first number smaller.';
  if (typeof range !== 'object' || Array.isArray(range)) throw bad(form);
  keysFit(range, ['distance'], 'A range of a comparison');
  const ab = range.distance;
  if (!Array.isArray(ab) || ab.length !== 2 || !isNum(ab[0]) || !isNum(ab[1]) || !(ab[0] < ab[1])) throw bad(form);
  return ab;
}

/** Compare run b with run a (see the top of this file). Throws AnalysisError. */
export function compareRuns(a, b, request = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw bad(`A comparison takes ${list(KEYS.map(k => `"${k}"`))}, each optional.`);
  keysFit(request, KEYS, 'A comparison');
  const ms = request.values === undefined || request.values === null ? [] : valuesAsked(request.values);
  const asked = request.points ?? DEFAULT_POINTS;
  if (!Number.isInteger(asked) || asked < 1) throw bad(`"points" is a whole number from 1 to ${MOST_POINTS}.`);
  const ab = checkRange(request.range);
  const args = argsAsked(request);
  if (a.track !== b.track) {
    throw bad(`The two runs are of different stages: "${a.track}" (run) and "${b.track}" (other). Runs are compared place by place, so both must be `
      + 'of the same stage; list_runs gives each run\'s stage.');
  }

  if (holesWhy(a)) throw new AnalysisError('not-known', `The first run: ${holesWhy(a)}`);
  if (holesWhy(b)) throw new AnalysisError('not-known', `The second run: ${holesWhy(b)}`);
  const M = match(a, b), n = M.d.length;
  if (!n) {
    throw new AnalysisError('not-known', `No record of ${b.name} lies within ${OFF_LINE_M} m of the line of ${a.name} on the stage, so they `
      + 'cannot be compared (one of them may hold only the time before the start, or another part of the stage).');
  }
  // the values of both runs; a value that goes round is not compared
  const ga = read(a, ms, args), gb = read(b, ms, args);
  const missing = [...ga.missing.map(x => ({ ...x, run: a.name })), ...gb.missing.map(x => ({ ...x, run: b.name }))];
  const both = ga.got.filter(g => gb.got.some(h => h.m === g.m)).filter(g => {
    if (!g.m.wraps) return true;
    missing.push({ value: g.m.id, why: 'It goes round (an angle of a whole turn), so a mean of it is not compared here; ask a series of it for each run.' });
    return false;
  }).map(g => ({ m: g.m, va: g.v, vb: gb.got.find(h => h.m === g.m).v }));
  const cols = both.flatMap(({ m, va, vb }) => partsOf(m).map(([name, k]) => ({ m, va, vb, per: PER_VALUES[m.per], k, key: keyOf(m) + (name ? ` ${name}` : '') })));

  const Da = distanceOf(a), wa = weightsOf(a), wb = weightsOf(b);
  // the first run's records that count for the values: as the second run's matches, none that stood since the last one counted
  const movedA = new Uint8Array(a.cols.n);
  if (cols.length) {
    const { x: XA, y: YA } = placeOf(a);
    let px = Number.NaN, py = Number.NaN;
    for (let i = a.from; i <= a.to; i++) {
      if (!Number.isFinite(XA[i]) || Math.hypot(XA[i] - px, YA[i] - py) < STAND_M) continue;
      movedA[i] = 1; px = XA[i]; py = YA[i];
    }
  }
  let lo = M.d[0], hi = M.d[n - 1];
  if (ab) {
    if (ab[1] <= lo || ab[0] >= hi) {
      throw bad(`The two runs are compared from ${metres(lo)} m to ${metres(hi)} m along ${a.name}; the range asked for lies outside that.`);
    }
    lo = Math.max(lo, ab[0]); hi = Math.min(hi, ab[1]);
  }

  // per corner of the first run, inside the stretch compared
  const cornerRows = [];
  let cornersOut = 0;
  for (const c of corners(a)) {
    const d0 = Da[c.from], d1 = Da[c.to];
    if (d0 < lo || d1 > hi) { cornersOut++; continue; }
    const g0 = gapAt(M, d0), g1 = gapAt(M, d1);
    cornerRows.push([c.n, c.side, metres(d0), metres(d1), g0 && g1 ? secs(g1.gap - g0.gap) : null]);
  }

  const build = points => {
    const width = (hi - lo) / points;
    const acc = cols.map(() => ({ a: { sw: new Float64Array(points), sv: new Float64Array(points) }, b: { sw: new Float64Array(points), sv: new Float64Array(points) } }));
    const stepOf = d => Math.min(points - 1, Math.floor((d - lo) / width));
    if (cols.length) {
      for (let i = a.from; i <= a.to; i++) {
        if (!movedA[i] || Da[i] < lo || Da[i] > hi || !(wa[i] > 0)) continue;
        const s = stepOf(Da[i]);
        cols.forEach((c, q) => { const x = c.va[i * c.per + c.k]; if (Number.isFinite(x)) { acc[q].a.sw[s] += wa[i]; acc[q].a.sv[s] += wa[i] * x; } });
      }
      for (let r = 0; r < n; r++) {
        const d = M.d[r], j = M.j[r];
        if (d < lo || d > hi || !(wb[j] > 0)) continue;
        const s = stepOf(d);
        cols.forEach((c, q) => { const x = c.vb[j * c.per + c.k]; if (Number.isFinite(x)) { acc[q].b.sw[s] += wb[j]; acc[q].b.sv[s] += wb[j] * x; } });
      }
    }
    const rows = [];
    let unknown = 0;
    for (let s = 0; s < points; s++) {
      const d = lo + (s + 1) * width, g = gapAt(M, d);
      if (!g) { unknown++; continue; }
      const row = [metres(d), secs(g.ta), secs(g.tb), secs(g.gap)];
      cols.forEach(({ m }, q) => {
        const mean = side => (acc[q][side].sw[s] > 0 ? rounded(m, acc[q][side].sv[s] / acc[q][side].sw[s]) : null);
        row.push(mean('a'), mean('b'));
      });
      rows.push(row);
    }
    return { rows, unknown, width };
  };

  const end = gapAt(M, hi) ?? pointAt(M, n - 1);
  const start = gapAt(M, lo) ?? pointAt(M, 0);
  const stageS = r => (r.stageMs === null || r.stageMs === undefined ? null : secs(r.stageMs / 1000));
  const head = {
    run: a.name, other: b.name, track: a.track,
    ...carsOf(a, b),
    stageTime_s: stageS(a), otherStageTime_s: stageS(b),
    slidePoints: { run: slidePointsOf(a).total, other: slidePointsOf(b).total },
    compared: { fromM: metres(lo), toM: metres(hi), lineLength_m: metres(Da[a.to] - Da[a.from]) },
    atStart: { m: metres(lo), s: secs(start.ta), other_s: secs(start.tb), otherBehind_s: secs(start.gap) },
    atEnd: { m: metres(hi), s: secs(end.ta), other_s: secs(end.tb), otherBehind_s: secs(end.gap) },
  };
  const L = M.left;
  const gripA = argNotes(a, both.map(x => x.m), args), gripB = argNotes(b, both.map(x => x.m), args);
  const notes = [
    'Positions are metres along the first run; the second run is matched to it by its place on the ground, not by the distance it drove.',
    head.otherCar && `The two runs are of different cars (${head.car} and ${head.otherCar}).`,
    carNoteOf(a, b),
    (L.offLine || L.beyond) && `${L.offLine + L.beyond} records of the second run have no match: ${L.offLine ? `${L.offLine} (${secs(L.offLineS)} s) further than ${OFF_LINE_M} m from the first run's line` : ''}`
      + `${L.offLine && L.beyond ? ', and ' : ''}${L.beyond ? `${L.beyond} before the start or past the end of that line` : ''}.`,
    L.back && `${L.back} records of the second run lie behind the place its record before matched (the car went back along the stage) and are left out.`,
    L.inHole && `${L.inHole} records of the second run lie where the first run's recording has a gap, so nothing is compared there.`,
    L.noPlace && `${L.noPlace} records of the second run have no place on the ground and are left out.`,
    L.noClock && `${L.noClock} records of the second run, or the places of the first run they match, show no stage clock and are left out.`,
    startNote(a, b, head, lo === M.d[0]),
    a.why('stage') && `The first run: ${a.why('stage')}`,
    b.why('stage') && secondRun(b.why('stage')),
    a.stageNote && `The first run: ${a.stageNote}`,
    b.stageNote && secondRun(b.stageNote),
    ...gripA,
    ...gripB.map(secondRun),
    (gripA.length || gripB.length) && BOTH_RUNS,
  ].filter(Boolean);

  let points = Math.min(asked, MOST_POINTS), answer, size;
  const make = p => {
    const { rows, unknown, width } = build(p);
    const out = {
      ...head,
      corners: { columns: ['n', 'side', 'fromM', 'toM', 'otherLost_s'], rows: cornerRows,
        ...(cornersOut ? { leftOut: `${cornersOut} of the first run's corners lie outside the stretch compared.` } : {}),
        ...(bendsLeftOut(a) ? { bendsLeftOut: `The first run: ${bendsLeftOut(a)}` } : {}) },
      step_m: metres(width), points: rows.length,
      columns: ['m', 's', 'other_s', 'otherBehind_s', ...cols.flatMap(c => [c.key, `${c.key} other`])], rows,
    };
    if (missing.length) out.missing = missing;
    out.units = UNITS;
    const more = [
      p < asked && `${asked} points were asked for; ${p} are given, ${p === MOST_POINTS && asked > MOST_POINTS ? 'the most one comparison gives'
        : `the most that fit in one answer of at most ${MOST_CHARACTERS} characters`}.`,
      unknown && `${unknown} of the steps are left out: no two matched records of the second run lie within ${MATCH_GAP_M} m of their end.`,
    ].filter(Boolean);
    out.note = [...notes, ...more].join(' ');
    return out;
  };
  answer = make(points);
  size = JSON.stringify(answer).length;
  while (size > MOST_CHARACTERS && points > 1) {
    points = Math.max(1, Math.min(points - 1, Math.floor(points * MOST_CHARACTERS / size * 0.95)));
    answer = make(points);
    size = JSON.stringify(answer).length;
  }
  if (size > MOST_CHARACTERS) throw bad(`Even one step of these values would make an answer of ${size} characters, more than the ${MOST_CHARACTERS} one answer can hold. Ask for fewer values.`);
  return answer;
}

/** For the tests and the check on real runs: the matches (b's record, a's m, a's s, b's s) and what was left out. */
export function matchesOf(a, b) {
  return match(a, b);
}
