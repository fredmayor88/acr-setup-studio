// The hits on the body of a recorded run: a push on the car from outside, that does not come through the tyres. The
// page's yellow marks, the replay's hit arrow and the analysis' `hit` events all take them from bodyHits here.
//
// Two rules, by what the run holds:
// - A run with the tyres' forces (`fx`, `fy`: the newer app records them) recorded with the full step (the median step
//   of `t` at most FULL_STEP_S): the push in all three directions, from the car's movement less the tyres' forces
//   (forcePush), and its size and direction (hitsFromForces).
// - Every other run: the push up alone, from the tyre loads against the vertical g (telemetry.js bodyPush, hitMarks).
//   No direction and no speed change.
//
// The car's axes: L to its left, U up, F forwards (the 3D view's body frame: x, y, z). From the recorded angles
// (replay.js says how they were found): `heading` = atan2(-forward.x, forward.z), `pitch` nose up positive, `roll` left
// side down positive; the axes in the world are the yaw by -heading about the world's up, then the pitch by -pitch about
// the car's left, then the roll by -roll about its forward axis.
//
// The push of a record (forcePush): the car's mass times its acceleration (the change of `velocity` from the record before,
// over the time between, plus g up; not `accG`, which is the same value one record late and loses the change across a
// hole), less the four tyres' forces (each wheel with load: `wheelLoad` along its contact normal, `fx` along the wheel,
// `fy` across it), in the car's axes. The mass is not typed in per car: it comes from a fit over the run itself, records
// above FIT_KMH with all four wheels loaded, one per axis: left = m a; up = m a + front and rear springs' acceleration
// (the unsprung parts) + speed squared; forwards = m a + speed times forward speed. Robust: FIT_ROUNDS fits, each over the
// records the one before missed by at most FIT_MISS times its median miss. The push = the fit less the tyres' forces.
// A hole of up to HOLE_S between two records is bridged by the speed change (the spring part left out there).
//
// Checked on recorded runs of every car: the mass comes out the same on every run of a car in each direction; 29 of 30
// hits inside a stage push the car towards the middle of the road; at 34 of 35 the body moved against the push before
// it. The direction is the push's, friction and all: a wall straight at the car's left reads as a push from the left
// front. What was hit is not known, nor the place on the body (worked out, it was off by 0.4 to 2.9 m on weak hits).
// The rule needs the full step: with every second record, gravel landings come in as hits.

import { bodyPush, hitMarks, HIT_PAD_S, leastSquaresOf, median } from './telemetry.js';

const G = 9.81;
export const FULL_STEP_S = 0.0045; // a run whose median step is longer: the push up alone (the rule needs the full 3 ms)
const STEP_SLACK = 1.05; // a step up to this times the median counts as one step (the tyres' and springs' parts)
const HOLE_S = 0.02; // a longer step between two records: no push at the second
const FIT_KMH = 10; // the fit's records are faster than this (km/h), with all four wheels loaded
const FIT_ROUNDS = 5, FIT_MISS = 6; // as bodyPush's robust fit
const FIT_LEAST = 100; // fewer records to fit: the push up alone
export const JOIN_SHARE = 0.1; // a record whose push is over this share of the weight is part of a hit
export const JOIN_GAP_S = 0.03; // such records at most this far apart are one hit
export const BEFORE_KMH = 5; // a hit starts only where the car did more than this in the record before (km/h)
export const PEAK_SHARE = 0.5; // a hit's largest push is at least this share of the weight
export const LEAST_CHANGE = 0.05; // a hit changes the car's speed by at least this much (m/s)
// The push must be steady for its direction to be given: its impulse at least this share of the sum of its pushes'
// sizes. It is a choice made on the recorded runs, not a tested limit: at 0.90 the pushes are on average about 26 degrees
// off their mean. Under it a hit is several pushes, and no one direction is right for it.
export const STEADY = 0.9;
export const ARROW_MIN_S = 0.3; // the replay's hit arrow shows for this long from the start of the hit's mark, or the mark's length

const CACHE = new WeakMap(); // cols -> bodyHits' list

/**
 * The hits on the body of a run (cols: telemetry.js columns, readyColumns' as the page has them), worked out once per
 * columns object. A run with `fx`, `fy` recorded with the full step: hitsFromForces(cols, forcePush(cols)); otherwise, or
 * when forcePush cannot fit, hitMarks(cols, bodyPush(cols)) (the push up alone). Each hit: { kind: 'hit', wheel: -1, from,
 * to (s: its first and last record's times, less and plus telemetry.js HIT_PAD_S, held within the run), peak (N) }, and
 * from the forces also the fields hitsFromForces gives. In time order.
 */
export function bodyHits(cols) {
  if (CACHE.has(cols)) return CACHE.get(cols);
  const step = medianStep(cols), P = fullStep(cols, step) ? forcePush(cols, step) : null;
  const out = P ? hitsFromForces(cols, P) : hitMarks(cols, bodyPush(cols));
  CACHE.set(cols, out);
  return out;
}

/** The median step of a run's `t` (s); NaN with fewer than two records. */
export function medianStep(cols) {
  const T = cols?.t, n = cols?.n ?? 0;
  if (!T || n < 2) return NaN;
  const steps = new Float64Array(n - 1);
  for (let i = 1; i < n; i++) steps[i - 1] = T[i] - T[i - 1];
  return median(steps);
}

/** Whether a run holds what forcePush needs, recorded with the full step (the median step of `t`, `step`, at most
 *  FULL_STEP_S). */
export function fullStep(cols, step = medianStep(cols)) {
  const need = ['t', 'speedKmh', 'velocity', 'fx', 'fy', 'wheelLoad', 'tyreContactNormal', 'tyreContactHeading', 'tyreContactPoint',
    'heading', 'pitch', 'roll', 'suspensionTravel'];
  if (!(cols?.n > 2) || need.some(k => !cols[k])) return false;
  return step <= FULL_STEP_S;
}

/** The car's axes in the world at record i, written into out from out[o] on: L, U, F, each x, y, z (see the top of this
 *  file): the yaw by -heading, then the pitch by -pitch, then the roll by -roll, multiplied out. */
function axesInto(cols, i, out, o) {
  const ca = Math.cos(cols.heading[i]), sa = -Math.sin(cols.heading[i]), cb = Math.cos(cols.pitch[i]), sb = -Math.sin(cols.pitch[i]);
  const cg = Math.cos(cols.roll[i]), sg = -Math.sin(cols.roll[i]);
  out[o] = ca * cg + sa * sb * sg; out[o + 1] = cb * sg; out[o + 2] = -sa * cg + ca * sb * sg;
  out[o + 3] = -ca * sg + sa * sb * cg; out[o + 4] = cb * cg; out[o + 5] = sa * sg + ca * sb * cg;
  out[o + 6] = sa * cb; out[o + 7] = -sb; out[o + 8] = ca * cb;
}

/** The car's axes in the world at record i: { L, U, F } unit vectors (see the top of this file). */
export function carAxes(cols, i) {
  const A = new Array(9);
  axesInto(cols, i, A, 0);
  return { L: A.slice(0, 3), U: A.slice(3, 6), F: A.slice(6, 9) };
}

/**
 * The push on the car from outside, per record, in the car's axes (see the top of this file).
 *  -> { push: Float64Array(n * 3) (N: left, up, forwards; NaN where there is none), mass (kg), placed: Uint8Array(n) (1:
 *     the car was put somewhere else between the record before and this one: the front left contact point moved more than
 *     3 times the speed times the time, plus 0.1 m) } | null: fewer than FIT_LEAST records to fit, a fit that fails, or a
 *     mass not over 0.
 */
export function forcePush(cols, medianStepS = medianStep(cols)) {
  const { n, t: T, speedKmh: V, velocity: Vel, wheelLoad: W, fx: FX, fy: FY, tyreContactNormal: N, tyreContactHeading: H,
    tyreContactPoint: P, suspensionTravel: X } = cols;
  const step = medianStepS * STEP_SLACK;
  // every record's axes (AX: L, U, F, each x y z) and the tyres' forces in them; flat arrays, as the app runs this too
  const AX = new Float64Array(n * 9), tyres = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    axesInto(cols, i, AX, o);
    let s0 = 0, s1 = 0, s2 = 0;
    for (let w = 0; w < 4; w++) {
      const j = i * 4 + w, q = j * 3;
      if (!(W[j] > 0)) continue;
      const nl = Math.hypot(N[q], N[q + 1], N[q + 2]);
      if (!(nl > 0)) continue;
      const n0 = N[q] / nl, n1 = N[q + 1] / nl, n2 = N[q + 2] / nl;
      // the wheel's forward direction on the ground: against the contact heading (it points backwards), square to the normal
      const d = -(H[q] * n0 + H[q + 1] * n1 + H[q + 2] * n2);
      let f0 = -H[q] - d * n0, f1 = -H[q + 1] - d * n1, f2 = -H[q + 2] - d * n2;
      const fl = Math.hypot(f0, f1, f2);
      if (!(fl > 0)) continue;
      f0 /= fl; f1 /= fl; f2 /= fl;
      // to the wheel's left: the normal × forward
      const l0 = n1 * f2 - n2 * f1, l1 = n2 * f0 - n0 * f2, l2 = n0 * f1 - n1 * f0;
      const load = W[j], along = FX[j] || 0, across = FY[j] || 0;
      s0 += load * n0 + along * f0 + across * l0;
      s1 += load * n1 + along * f1 + across * l1;
      s2 += load * n2 + along * f2 + across * l2;
    }
    for (let k = 0; k < 3; k++) tyres[i * 3 + k] = s0 * AX[o + k * 3] + s1 * AX[o + k * 3 + 1] + s2 * AX[o + k * 3 + 2];
  }
  // per record, the three fits' rows (left: a; up: a, the front and rear springs' accelerations, speed squared; forwards:
  // a, speed times forward speed) and the tyres' forces they are set against
  const RL = new Float64Array(n), RU = new Float64Array(n * 4), RF = new Float64Array(n * 2), force = new Float64Array(n * 3);
  const ok = new Uint8Array(n), placed = new Uint8Array(n), fitted = [];
  for (let i = 1; i < n - 1; i++) {
    const dt = T[i] - T[i - 1];
    if (!(dt > 0 && dt <= HOLE_S)) continue;
    const o = i * 9, one = dt < step, v3 = i * 3;
    const a0 = (Vel[v3] - Vel[v3 - 3]) / dt, a1 = (Vel[v3 + 1] - Vel[v3 - 2]) / dt + G, a2 = (Vel[v3 + 2] - Vel[v3 - 1]) / dt;
    // across a hole the tyres' forces of its two ends, halved
    for (let k = 0; k < 3; k++) force[v3 + k] = one ? tyres[v3 + k] : (tyres[v3 + k] + tyres[v3 - 3 + k]) / 2;
    let zf = 0, zr = 0;
    const dn = T[i + 1] - T[i];
    if (one && dn > 0 && dn < step) {
      const x = i * 4, d2 = dt * dn;
      zf = (X[x + 4] - 2 * X[x] + X[x - 4] + X[x + 5] - 2 * X[x + 1] + X[x - 3]) / d2;
      zr = (X[x + 6] - 2 * X[x + 2] + X[x - 2] + X[x + 7] - 2 * X[x + 3] + X[x - 1]) / d2;
    }
    const v = V[i] / 3.6;
    RL[i] = a0 * AX[o] + a1 * AX[o + 1] + a2 * AX[o + 2];
    RU[i * 4] = a0 * AX[o + 3] + a1 * AX[o + 4] + a2 * AX[o + 5]; RU[i * 4 + 1] = zf; RU[i * 4 + 2] = zr; RU[i * 4 + 3] = v * v;
    RF[i * 2] = a0 * AX[o + 6] + a1 * AX[o + 7] + a2 * AX[o + 8];
    RF[i * 2 + 1] = v * (Vel[v3] * AX[o + 6] + Vel[v3 + 1] * AX[o + 7] + Vel[v3 + 2] * AX[o + 8]);
    ok[i] = Number.isFinite(RL[i]) && Number.isFinite(RU[i * 4]) && Number.isFinite(zf) && Number.isFinite(zr) && Number.isFinite(RU[i * 4 + 3])
      && Number.isFinite(RF[i * 2]) && Number.isFinite(RF[i * 2 + 1]) && Number.isFinite(force[v3]) && Number.isFinite(force[v3 + 1])
      && Number.isFinite(force[v3 + 2]) ? 1 : 0;
    if (ok[i] && V[i] > FIT_KMH && W[i * 4] > 0 && W[i * 4 + 1] > 0 && W[i * 4 + 2] > 0 && W[i * 4 + 3] > 0) fitted.push(i);
    // put somewhere else: the front left contact point moved too far (not where a point is exactly 0, 0, 0)
    const p0 = (i - 1) * 12, p1 = i * 12;
    if ((P[p0] !== 0 || P[p0 + 1] !== 0 || P[p0 + 2] !== 0) && (P[p1] !== 0 || P[p1 + 1] !== 0 || P[p1 + 2] !== 0)
      && Math.hypot(P[p1] - P[p0], P[p1 + 2] - P[p0 + 2]) > 3 * dt * Math.max(V[i], V[i - 1]) / 3.6 + 0.1) placed[i] = 1;
  }
  if (fitted.length < FIT_LEAST) return null;
  const rows = [[RL, 1], [RU, 4], [RF, 2]], fits = [];
  for (let k = 0; k < 3; k++) {
    const [R, p] = rows[k], y = new Float64Array(n);
    for (const i of fitted) y[i] = force[i * 3 + k];
    const missOf = (b, i) => { let s = -y[i]; for (let e = 0; e < p; e++) s += R[i * p + e] * b[e]; return Math.abs(s); };
    let b = leastSquaresOf(R, p, y, fitted);
    if (!b) return null;
    const miss = new Float64Array(fitted.length);
    for (let round = 1; round < FIT_ROUNDS; round++) {
      fitted.forEach((i, j) => { miss[j] = missOf(b, i); });
      const cut = FIT_MISS * median(miss), kept = fitted.filter((_, j) => miss[j] <= cut);
      const next = kept.length >= FIT_LEAST ? leastSquaresOf(R, p, y, kept) : null;
      if (!next) break;
      b = next;
    }
    fits.push(b);
  }
  const mass = fits[1][0];
  if (!(mass > 0)) return null;
  const push = new Float64Array(n * 3).fill(NaN);
  for (let i = 1; i < n - 1; i++) {
    if (!ok[i]) continue;
    for (let k = 0; k < 3; k++) {
      const [R, p] = rows[k];
      let s = -force[i * 3 + k];
      for (let e = 0; e < p; e++) s += R[i * p + e] * fits[k][e];
      push[i * 3 + k] = s;
    }
  }
  return { push, mass, placed };
}

/**
 * The hits of a run from forcePush's pushes P. Records whose push is over JOIN_SHARE of the weight (mass × g), joined over
 * gaps up to JOIN_GAP_S; a hit starts only where the car did more than BEFORE_KMH in the record before. Kept when its
 * largest push is PEAK_SHARE of the weight or more, it changes the speed by LEAST_CHANGE or more, and the car was not put
 * somewhere else in it. Over its records (first to last, those with a push): the impulse J = the sum of push × the time
 * since the record before (N s, a vector in the car's axes).
 *  -> [{ kind: 'hit', wheel: -1, from, to (s, as hitMarks': first and last record's times, less and plus HIT_PAD_S, within
 *        the run), peak (N: the largest push's size, in any direction; telemetry.js hitMarks' is the largest push up),
 *        first, last (records), start (s: the first record's time), duration (s: from the record before the first to the
 *        last), impulse (N s: J's size), speedChange (m/s: the impulse over the mass), meanForce (N: impulse / duration),
 *        peakForce (N: as peak), speedBefore (km/h: the record before the first), steady (J's size over the sum of the
 *        pushes' sizes × time, 0 to 1), direction: null under STEADY, else { unit: [left, up, forwards] (the way to the side
 *        the push came from: J reversed, length 1), angle (degrees, seen from above: 0 from the front, 90 from the left, 180
 *        from the rear, -90 from the right), up (degrees the push points up; negative: down) } }], in time order.
 */
export function hitsFromForces(cols, P) {
  const { n, t: T, speedKmh: V } = cols, { push, mass, placed } = P, weight = mass * G, out = [];
  const size = i => Math.hypot(push[i * 3], push[i * 3 + 1], push[i * 3 + 2]);
  const groups = [];
  let g = null;
  for (let i = 1; i < n - 1; i++) {
    if (!(size(i) > JOIN_SHARE * weight)) continue;
    if (g && T[i] - T[g.b] <= JOIN_GAP_S + 1e-9) g.b = i; // 1e-9: rounding of t
    else if (V[i - 1] > BEFORE_KMH) groups.push((g = { a: i, b: i }));
    else g = null;
  }
  for (const { a, b } of groups) {
    const J = [0, 0, 0];
    let peak = 0, sum = 0, moved = false;
    for (let i = a; i <= b; i++) {
      if (placed[i]) moved = true;
      const s = size(i);
      if (!Number.isFinite(s)) continue;
      const dt = T[i] - T[i - 1];
      peak = Math.max(peak, s);
      sum += s * dt;
      for (let k = 0; k < 3; k++) J[k] += push[i * 3 + k] * dt;
    }
    const impulse = Math.hypot(J[0], J[1], J[2]), speedChange = impulse / mass, duration = T[b] - T[a - 1];
    if (moved || !(peak >= PEAK_SHARE * weight) || !(speedChange >= LEAST_CHANGE)) continue;
    const steady = impulse / sum;
    const direction = steady >= STEADY ? {
      unit: [-J[0] / impulse, -J[1] / impulse, -J[2] / impulse],
      angle: Math.atan2(-J[0], -J[2]) * 180 / Math.PI,
      up: Math.atan2(J[1], Math.hypot(J[0], J[2])) * 180 / Math.PI,
    } : null;
    out.push({ kind: 'hit', wheel: -1, from: Math.max(T[0], T[a] - HIT_PAD_S), to: Math.min(T[n - 1], T[b] + HIT_PAD_S), peak,
      first: a, last: b, start: T[a], duration, impulse, speedChange, meanForce: impulse / duration, peakForce: peak,
      speedBefore: V[a - 1], steady, direction });
  }
  return out;
}

/**
 * A hit's force as the replay's arrow writes it, as the panel's loads: `inKN` (the kN checkbox) in kN with at most two
 * decimals, else as the mass that weighs as much, in whole kg; either way no more than 3 significant digits ("5860 kg",
 * "57.5 kN"). N: the force (the hit's meanForce).
 */
export function hitForceText(N, inKN) {
  const v = inKN ? N / 1000 : N / G, three = Number(v.toPrecision(3));
  return inKN ? `${Number(three.toFixed(2))} kN` : `${Math.round(three)} kg`;
}

/**
 * The hit whose arrow the replay shows at `time` (s, the recording's time shown): the newest hit whose mark has begun
 * (its `from`; a press or a drag on the mark lands 3 m before it, telemetry.js snapToMark, so the arrow shows when the
 * replay reaches the mark), while `time` is within ARROW_MIN_S or the mark's length (to - from), whichever is longer,
 * of its `from`, and only when it has a direction (hits from the push up alone have none). A newer hit takes the place of an older one at once, also one without a
 * direction (then none shows). It depends on `time` alone: the same playing, paused, after a press, a drag or a step,
 * forwards or backwards. -> the hit | null
 */
export function arrowHitAt(hits, time) {
  let last = null;
  for (const h of hits || []) if (h.from <= time + 1e-9 && (!last || h.from >= last.from)) last = h;
  if (!last?.direction) return null;
  return time - last.from < Math.max(ARROW_MIN_S, last.to - last.from) ? last : null;
}
