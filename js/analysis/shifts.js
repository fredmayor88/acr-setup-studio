// The gear changes of a run, judged where the records allow it: each upshift's push just after against just before,
// each downshift's revs against the limit, and, for naturally aspirated cars with their own torque curve, the stretches at
// full throttle in a gear above the one that pushes clearly harder. The stage only (run.js), every time the stage time
// (along.js timeOf), every place as events gives it (place.js placeOf, along.js distanceOf) with its corner (corners.js
// cornerKeys). The gear changes are events.js's. Pure: no browser and no Node; worked out once per run (run.memo).
//
// What the records show (research/game-assumptions.md, measured on the 26 recorded runs):
//   - In drive (clutch closed, no gear change within 1 s) the revs stop at the car data's red line: the highest value
//     per run is 0.03 to 0.93 % over it. Only after a downshift, with the clutch closing, do they pass it, by up to a third.
//   - At the limiter the revs bounce: between two touches of the red line they fall to 0.90 to 0.98 of it (median 0.96),
//     so the revs at the lift alone do not say whether the limiter cut the push. In drive, a peak at AT_LIMIT of the
//     limit or more is followed within 0.3 s by a fall of 0.75 % or less (153 peaks), or of 1 % or more (336); none fall
//     in between, so a fall of more than LIMITER_FALL is the limiter's cut. Revs that climb to the limit without falling
//     leave the push before clean.
//   - A turbo car (induction other than Natural) gives 80 % of its push in the first 0.3 s of full throttle, 96 % from
//     0.3 to 0.6 s and all of it after 0.6 s; after an upshift it is at 97 % for 0.25 to 0.45 s. A naturally aspirated
//     car gives 99 % from the start.
//   - The pedals run 0 to 1 (full throttle: FULL_THROTTLE or more, as the game rarely sends exactly 1); the slip ratio is
//     telemetry.js wheelSlipRatio's (the wheel's speed at its tread less the ground's, over the ground's).
//
// shifts(run, { road? }) -> { upshifts, downshifts, tooHighGear: { stretches } | { why }, car, ground, road } (records and
//   plain numbers). road: one of grip.js ROADS, as the player gives it (the game sends neither the road's surface nor the
//   weather), or null; downshifts are measured the same way on every road.
//   - every gear change of events.js between two forward gears.
//   - an upshift: from, to (gears as the dashboard shows them), at (its first record out of the old gear), lift (the
//     last record of full throttle in the LIFT_LOOK_S before it, else where the throttle starts to fall), liftRpm,
//     limiterCut (in drive the revs reached AT_LIMIT of the limit within AT_LIMIT_S before the lift and then fell by more
//     than LIMITER_FALL by the lift), pushAfter_pct (the driven wheels' summed force along the wheel, fx, from AFTER_S
//     (turbo: AFTER_TURBO_S) after the drive is back, in % of that from BEFORE_S before the lift; medians), noDrive_s (from
//     the push under NO_DRIVE_DROP of before to back at NO_DRIVE_BACK of after), judgement or notJudged (a REASONS key):
//       - a cut: 'right at the limiter' on a pair of car.atLimiter, else notJudged 'limiter' (the push before is the
//         limiter's, so no share); checked before the rest below.
//       - else by the share: 'early' EARLY_PCT or less, 'late' LATE_PCT or more, 'no clear difference' in between. It
//         must stay on the same side of the band's edges with the times measured moved by MOVE_S either way (the time
//         before never closer to the lift), else 'unsteady' (no share). An early one also needs room: the revs at the
//         lift, carried on at their rise over the RISE_S before it for the time from the lift to the new gear, stay
//         under AT_LIMIT of the limit, else 'nearLimiter' (the share stands).
//     before, after: the records [first, last] the push was measured over (with pushAfter_pct; the checks read them).
//     The drive is back at the first record at or after the new gear with the clutch closed and full throttle, within
//     BACK_MOST_S. On both sides, over the times measured widened by MOVE_S: full throttle (a turbo car since
//     AFTER_TURBO_S[0] before the time looked at before), clutch closed, driven slip under DRIVEN_SLIP, no brake
//     (events.js BRAKE_ON), no hole (along.js GAP_S), and no lift, brake or gear change within CALM_AFTER_S after the
//     drive is back (or until the time looked at ends). Judged only on a dry road (the player's word: road) on ground
//     known to be tarmac (surfaceOf); on loose ground ('loose'), on a road not given as dry or on ground not known
//     ('surface') the numbers stand without a judgement. The limiter's cut the same.
//   - a downshift: from, to, at, rpmBefore (the last record in the old gear), peakRpm (the most within PEAK_AFTER_S after
//     the clutch closes in the new gear, closing within BACK_MOST_S), overLimit_pct (when the peak passes OVER_LIMIT of
//     the limit), or notJudged.
//   - tooHighGear (naturally aspirated cars with their own curve, no engine map, the setup's gears matching the run's
//     revs and wheel speeds, on a dry road and ground known to be tarmac; else { why }): stretches of STRETCH_S or more at full throttle, clutch closed, no brake, driven slip
//     under DRIVEN_SLIP, faster than STRETCH_KMH, in gear 2 or higher, where the next lower gear would push LOW_GEAR_MORE
//     times as hard or more by the curve and the gears (the curve's torque at its revs times its ratio, over the same
//     for the gear in), would turn at least LOW_GEAR_ROOM_RPM under the limit, and would need no more grip than the run
//     used at full throttle (GRIP_PERCENTILE of the driven wheels' fx over their load). { from, to (records), gear,
//     rpmFrom, rpmTo, harder_pct }.
//   - car: { limit_rpm (the red line), turbo, own (the curve is the car's own and no engine map), gears (the setup's
//     ratios, gear 1 first, or null), gearsWhy, atLimiter: the pairs [from, to] whose next gear the curve puts
//     AT_LIMITER_WEAKER or weaker at the limit }.
// shiftsAnswer(run, { road?, most? }) -> the shifts tool's answer: without road it opens with what to ask the player
//   (ask); the summary per pair of gears (first how many of its upshifts are judged, of how many), then the upshifts, the
//   downshifts and the stretches in too high a gear, the clearest first, at most `most` (MOST_SHIFTS) in all: a longer
//   list is thinned kind by kind in turn, as events.js does.

import { AnalysisError } from './errors.js';
import { GAP_S, distanceOf, holesWhy, timeOf } from './along.js';
import { placeOf } from './place.js';
import { cornerKeys } from './corners.js';
import { BRAKE_ON, events } from './events.js';
import { drivenWheels } from './groups/drivetrain.js';
import { wheelSlipRatio } from '../setups/telemetry.js';
import { applyToGearing, recordFromSetups } from '../gearSync.js';
import { defaultState } from '../state.js';
import { fdValue } from '../charts/ladder.js';
import { fixed, list, quoted } from './format.js';
import { ROADS } from './grip.js';

export const FULL_THROTTLE = 0.99; // full throttle: the pedal at this or more (0 to 1)
export const CLUTCH_CLOSED = 0.999; // the clutch closed: at this or more (1 closed)
export const DRIVEN_SLIP = 0.1; // the driven wheels grip: every one's slip ratio under this either way
export const LIFT_LOOK_S = 0.5; // the lift: looked for this far back from the gear change (s)
export const BEFORE_S = Object.freeze([0.25, 0.03]); // the push before: from this long to this long before the lift (s)
export const AFTER_S = Object.freeze([0.25, 0.55]); // the push after: this long after the drive is back (s)
export const AFTER_TURBO_S = Object.freeze([0.65, 1.0]); // ... in a turbo car, whose push takes 0.6 s to come back in full (s)
export const BACK_MOST_S = 1.5; // the drive is back, or the clutch closes after a downshift, within this after the new gear (s)
export const CALM_AFTER_S = 1; // no lift, brake or gear change within this after the drive is back (s)
export const EARLY_PCT = 95; // early: the push after at this % of before or less
export const LATE_PCT = 105; // late: at this % or more
export const AT_LIMIT = 0.99; // the limiter cut the push: the revs reached this share of the limit ...
export const LIMITER_FALL = 0.01; // ... and then fell by more than this share of their peak before the lift, in drive ...
export const AT_LIMIT_S = 0.3; // ... from a peak within this before the lift (s)
export const MOVE_S = 0.05; // a judgement holds with the times measured before and after moved by this either way (s)
export const RISE_S = 0.1; // early needs room: the revs' rise over this before the lift, carried on for the time the shift took (s)
export const OVER_LIMIT = 1.01; // a downshift's revs pass the limit: over this share of it (in drive they stop within 1 % over)
export const PEAK_AFTER_S = 0.5; // a downshift's peak revs: within this after the clutch closes (s)
export const NO_DRIVE_DROP = 0.5, NO_DRIVE_BACK = 0.7; // the time without drive: from the push under this share of before to back at this share of after
export const NO_DRIVE_DROP_S = 0.3, NO_DRIVE_BACK_S = 0.6; // ... the drop looked for within this after the lift, the push back within this after the drive (s)
export const STRETCH_S = 0.5; // too high a gear: stretches this long or longer (s)
export const STRETCH_KMH = 20; // ... faster than this (km/h)
export const LOW_GEAR_MORE = 1.15; // ... where the lower gear would push this many times as hard or more
export const LOW_GEAR_ROOM_RPM = 300; // ... and turn this far under the limit or more (rpm)
export const GRIP_PERCENTILE = 0.99; // ... and need no more than this percentile of the run's driven fx over load at full throttle
export const AT_LIMITER_WEAKER = 0.91; // the next gear pushes this share or less of the lower one at the limit: shift at the limiter
export const RATIO_MATCH = 0.01; // the setup's gears fit the run: each driven gear's measured ratio within this share of it
export const RATIO_LEAST_S = 0.5; // ... measured over this many seconds of a gear or more (s)
export const MOST_SHIFTS = 60; // shiftsAnswer: at most this many items in its lists unless asked otherwise

const RPM = 60 / (2 * Math.PI);
const NEUTRAL = 1; // the game's gear 1 is neutral, 0 reverse, 2 first
const ENGINE_MAP = 'Other.Electronic.EngineMap';
const bad = text => new AnalysisError('bad-request', text);

// why an upshift or a downshift is not judged: one word each, explained once in the answer
export const REASONS = Object.freeze({
  tyres: 'The run\'s file does not hold the tyres\' forces and slip, so the push is not known.',
  hole: `A hole in the recording (a step of more than ${GAP_S} s) lies in the time looked at.`,
  throttle: `The throttle was not fully down (${FULL_THROTTLE * 100} % or more) for the ${BEFORE_S[0]} s before the lift (turbo cars: `
    + `${AFTER_TURBO_S[0] + BEFORE_S[0]} s), or not fully down again within ${BACK_MOST_S} s after the new gear went in.`,
  clutch: 'The clutch was not fully closed in the time measured, or did not close within '
    + `${BACK_MOST_S} s after the new gear went in.`,
  brake: 'The brake was on before the lift.',
  wheelspin: `A driven wheel slipped ${DRIVEN_SLIP * 100} % or more in the time measured before or after the shift.`,
  soon: `The throttle came up, the brake went on or the gear changed again within ${CALM_AFTER_S} s after the drive came back `
    + '(turbo cars: before the time measured ended).',
  end: 'The stage ends before the time measured after the shift is over.',
  loose: 'Loose ground: the numbers are given without a judgement, as an earlier shift can be right where the tyres have little grip.',
  surface: 'The road\'s surface is not known (the game does not send it, the run\'s track matches no single stage of the car, and '
    + 'no setup is known), so the numbers are given without a judgement.',
  // with a road other than dry, or none, surface says that instead (roadWhy)
  limiter: `The revs were at the limiter (${AT_LIMIT * 100} % of it, then falling by more than ${LIMITER_FALL * 100} % before the lift), `
    + 'which cuts the push before the lift, so whether the shift was late is not known.',
  nearLimiter: `The revs were still rising at the lift and would have reached ${AT_LIMIT * 100} % of the limit within the time the shift `
    + 'took, so whether the shift was early is not known.',
  unsteady: `The push was not steady: with the times measured moved by ${MOVE_S} s, the push after falls on the other side of `
    + `${EARLY_PCT} or ${LATE_PCT} % of before.`,
});

export const ASK_ROAD = 'Ask the player whether the road was dry, wet or snowy, then call again with road.';
const ROAD_WORD = { wet: 'wet', snow: 'snowy' };

/** Why upshifts are not judged on a road other than dry (wet, snow, unknown or not given): reason surface's sentence. */
export function roadWhy(road) {
  if (ROAD_WORD[road]) {
    return `The road was ${ROAD_WORD[road]}, as the player said: an earlier shift can be right where the tyres have less grip, so the numbers `
      + 'are given without a judgement.';
  }
  return 'Whether the road was dry, wet or snowy is not known (the game does not send it), so the numbers are given without a judgement: '
    + 'ask the player.';
}

/** Why too high a gear is not known on a road other than dry. */
function roadTooHigh(road) {
  if (ROAD_WORD[road]) {
    return `The road was ${ROAD_WORD[road]}, as the player said: a lower gear's extra push can turn into wheelspin where the tyres have less `
      + 'grip, so too high a gear is not known.';
  }
  return 'Whether the road was dry is not known (the game does not send it), so too high a gear is not known: ask the player.';
}

/** Why the upshifts of a run on this road and ground stand without a judgement: 'surface', 'loose', or null (judged). */
function heldBack(road, ground) {
  if (road !== 'dry' || ground.loose === null) return 'surface';
  return ground.loose ? 'loose' : null;
}

/** The first record at or after recorded time s from record `from` on (n when none). */
function recordAt(T, s, from = 0) {
  let lo = from, hi = T.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] < s - 1e-9) lo = m + 1; else hi = m; }
  return lo;
}

/** The median of the values f(i) for the records a..b (both included); NaN for none. */
function median(a, b, f) {
  const v = [];
  for (let i = a; i <= b; i++) v.push(f(i));
  if (!v.length) return Number.NaN;
  v.sort((x, y) => x - y);
  return v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}

/** The torque of a curve [[rpm, Nm, ...]] at x rpm, straight between its points; 0 past its end. */
function torqueAt(curve, x) {
  if (!(x >= curve[0][0])) return curve[0][1];
  for (let k = 1; k < curve.length; k++) {
    if (x <= curve[k][0]) { const [x0, y0] = curve[k - 1], [x1, y1] = curve[k]; return x1 === x0 ? y1 : y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  }
  return 0;
}

/** The run's per-record helpers: driven push (N), driven load (N), driven slip (largest of either sign), all NaN-safe. */
function driveOf(run) {
  return run.memo('shifts:drive', () => {
    const { n, fx, wheelLoad: L } = run.cols, wheels = drivenWheels(run.car?.data), S = wheelSlipRatio(run.cols);
    const push = new Float64Array(n).fill(Number.NaN), load = new Float64Array(n).fill(Number.NaN), slip = new Float64Array(n).fill(Number.NaN);
    if (!fx || !S || !wheels.length) return { wheels, push, load, slip, known: false };
    for (let i = 0; i < n; i++) {
      let f = 0, z = 0, s = 0;
      for (const w of wheels) { f += fx[i * 4 + w]; z += L[i * 4 + w]; const r = Math.abs(S[i * 4 + w]); s = r > s || Number.isNaN(r) ? r : s; }
      push[i] = f; load[i] = z; slip[i] = s;
    }
    return { wheels, push, load, slip, known: true };
  });
}

/** Whether the run's ground is loose: true, false, or null when not known. The stage of the car whose name is in the
 *  run's track (exactly one), else the setup's surface. */
export function surfaceOf(run) {
  return run.memo('shifts:surface', () => {
    const text = typeof run.track === 'string' ? run.track.toLowerCase() : '';
    const named = (run.car?.stages ?? []).filter(st => typeof st.name === 'string' && st.name !== '' && text.includes(st.name.toLowerCase()));
    if (named.length === 1 && Array.isArray(named[0].surfaces) && named[0].surfaces.length) {
      return { loose: named[0].surfaces.some(s => s !== 'Tarmac'), from: 'stage', name: named[0].name };
    }
    const s = run.car ? run.setup?.surface : null;
    if (typeof s === 'string' && s !== '') return { loose: s !== 'Tarmac', from: 'setup', name: s };
    return { loose: null, from: null, name: null };
  });
}

/** The car's part: the limit, turbo or not, its gears from the setup, and the pairs to shift at the limiter. */
export function carOf(run) {
  return run.memo('shifts:car', () => {
    const g = run.car?.gearing;
    if (!g) return { limit_rpm: null, why: run.car ? `The site has no gearing data for the ${run.slug}, so its limit is not known.` : run.why('car') };
    const induction = g.engine.layout?.induction ?? null, turbo = induction !== 'Natural';
    const mapped = (run.car.data.setups ?? []).some(s => s.unedited && Object.hasOwn(s.unedited, ENGINE_MAP))
      || (run.car.data.params ?? []).some(p => p.id === ENGINE_MAP);
    const own = !g.engine.curve_from && !mapped;
    const out = { limit_rpm: g.engine.redline, turbo, own, induction, borrowed: g.engine.curve_from?.name ?? null, mapped, gears: null, gearsWhy: null, atLimiter: [] };
    if (turbo || !own) return out;
    const setup = run.setup;
    if (!setup) { out.gearsWhy = run.why('model'); return out; }
    const state = applyToGearing(g, defaultState(g), recordFromSetups(run.car.data.params, setup.values, setup.compound));
    const set = g.gear_sets[state.set], overall = fdValue(g, state);
    const gears = set.gears.map(x => x.value * overall);
    const off = ratioMismatch(run, gears);
    if (off) { out.gearsWhy = off; return out; }
    out.gears = gears;
    const L = out.limit_rpm, curve = g.engine.curve;
    // from 2nd gear up: the curve leaves out the engine's inertia, which takes most from the push in 1st gear (after a 1>2
    // shift the recorded push was a median 9 % above the curve's on the recorded runs), so 1>2 is not told
    for (let k = 1; k + 1 < gears.length; k++) {
      const next = torqueAt(curve, L * gears[k + 1] / gears[k]) * gears[k + 1], here = torqueAt(curve, L) * gears[k];
      if (here > 0 && next / here <= AT_LIMITER_WEAKER) out.atLimiter.push([k + 1, k + 2]);
    }
    return out;
  });
}

/** null when every gear the run drove in long enough turns the engine at the setup's ratio to the driven wheels (within
 *  RATIO_MATCH), else the sentence saying it does not. */
function ratioMismatch(run, gears) {
  const { n, t: T, gear: G, rpms, clutch, wheelAngularSpeed: W } = run.cols, { wheels, slip } = driveOf(run);
  if (!W || !wheels.length) return 'The run\'s file does not hold the wheels\' speeds, so whether the setup\'s gears are the ones driven is not known.';
  const by = gears.map(() => []), secs = gears.map(() => 0);
  for (let i = 0; i + 1 < n; i++) {
    const k = G[i] - 2;
    if (k < 0 || k >= gears.length || !(clutch[i] >= CLUTCH_CLOSED) || !(slip[i] < DRIVEN_SLIP)) continue;
    let w = 0;
    for (const x of wheels) w += W[i * 4 + x];
    w = w / wheels.length * RPM;
    if (!(w > 100)) continue;
    by[k].push(rpms[i] / w);
    const dt = T[i + 1] - T[i];
    if (dt <= GAP_S) secs[k] += dt;
  }
  const off = [];
  gears.forEach((r, k) => {
    if (secs[k] < RATIO_LEAST_S) return;
    const v = by[k].sort((a, b) => a - b), m = v[v.length >> 1];
    if (Math.abs(m / r - 1) > RATIO_MATCH) off.push(k + 1);
  });
  return off.length ? `The setup's ${off.length === 1 ? 'gear' : 'gears'} ${off.join(', ')} ${off.length === 1 ? 'does' : 'do'} not turn the engine `
    + 'as the run\'s revs and wheel speeds show, so the gears driven are not known.' : null;
}

/** Whether the records a..b (both included) hold a step of more than GAP_S. */
function holeIn(T, a, b) {
  for (let i = Math.max(a, 0); i < b && i + 1 < T.length; i++) if (T[i + 1] - T[i] > GAP_S + 1e-9) return true;
  return false;
}

/** One upshift (see the top of this file). */
function upshiftOf(run, e, car, drive, held) {
  const { n, t: T, gas, clutch, brake, gear: G, rpms } = run.cols, i = e.from, j = e.to;
  // the lift: the last record of full throttle, else where the throttle starts to fall
  let lift = i - 1;
  while (lift > 0 && !(gas[lift] >= FULL_THROTTLE) && T[i] - T[lift - 1] <= LIFT_LOOK_S + 1e-9) lift--;
  if (!(gas[lift] >= FULL_THROTTLE)) {
    lift = i - 1;
    while (lift > 0 && gas[lift - 1] > gas[lift] + 1e-6 && T[i] - T[lift - 1] <= LIFT_LOOK_S + 1e-9) lift--;
  }
  const L = car.limit_rpm;
  const out = { kind: 'upshift', from: e.fromGear, to: e.toGear, at: i, lift, liftRpm: rpms[lift], limiterCut: L ? limiterCut(run, lift, L) : null,
    pushAfter_pct: null, noDrive_s: null, judgement: null, notJudged: null };
  const not = reason => ({ ...out, notJudged: reason });
  if (!drive.known) return not('tyres');
  // the time before: BEFORE_S before the lift (looked at MOVE_S further back); a turbo car needs full throttle from
  // AFTER_TURBO_S[0] before that
  const preFrom = recordAt(T, T[lift] - BEFORE_S[0]), preTo = recordAt(T, T[lift] - BEFORE_S[1] + 1e-9) - 1;
  const lookFrom = recordAt(T, T[lift] - BEFORE_S[0] - MOVE_S);
  const fullFrom = car.turbo ? recordAt(T, T[lift] - BEFORE_S[0] - MOVE_S - AFTER_TURBO_S[0]) : lookFrom;
  if (T[lift] - BEFORE_S[0] - MOVE_S - (car.turbo ? AFTER_TURBO_S[0] : 0) < T[0] - 1e-9 || preTo < preFrom) return not('end');
  // the drive back: clutch closed and full throttle, within BACK_MOST_S of the new gear
  let back = j;
  while (back < n && !(clutch[back] >= CLUTCH_CLOSED && gas[back] >= FULL_THROTTLE) && T[back] - T[j] <= BACK_MOST_S + 1e-9) back++;
  const backOk = back < n && T[back] - T[j] <= BACK_MOST_S + 1e-9;
  const win = car.turbo ? AFTER_TURBO_S : AFTER_S;
  const calmTo = backOk ? T[back] + Math.max(CALM_AFTER_S, win[1] + MOVE_S) : Number.NaN;
  if (holeIn(T, fullFrom, backOk ? Math.min(n - 1, recordAt(T, calmTo)) : Math.min(n - 1, recordAt(T, T[j] + BACK_MOST_S)))) return not('hole');
  if (backOk && T[n - 1] < calmTo - 1e-9) return not('end');
  if (!backOk && T[n - 1] < T[j] + BACK_MOST_S - 1e-9) return not('end');
  // the limiter cut the push before the lift: right on a pair to shift at the limiter, else not known; the push before is
  // not the engine's, so neither the share nor the time without drive is given
  if (out.limiterCut) {
    const cut = { ...out, before: [preFrom, preTo] };
    if (held) return { ...cut, notJudged: held };
    return car.atLimiter.some(([a, b]) => a === out.from && b === out.to) ? { ...cut, judgement: 'right at the limiter' } : { ...cut, notJudged: 'limiter' };
  }
  for (let k = fullFrom; k <= preTo; k++) if (!(gas[k] >= FULL_THROTTLE)) return not('throttle');
  if (!backOk) {
    // the clutch closed but the throttle did not come fully down again: the throttle; else the clutch
    let closed = false;
    for (let k = j; k < n && T[k] - T[j] <= BACK_MOST_S + 1e-9; k++) if (clutch[k] >= CLUTCH_CLOSED) { closed = true; break; }
    return not(closed ? 'throttle' : 'clutch');
  }
  const postFrom = recordAt(T, T[back] + win[0], back), postTo = recordAt(T, T[back] + win[1] + 1e-9, back) - 1;
  if (postTo < postFrom) return not('end');
  // the records looked at: the times measured, MOVE_S wider either way
  const lookTo = recordAt(T, T[back] + win[1] + MOVE_S + 1e-9, back) - 1, postLook = recordAt(T, T[back] + win[0] - MOVE_S, back);
  for (let k = lookFrom; k <= preTo; k++) if (!(clutch[k] >= CLUTCH_CLOSED)) return not('clutch');
  for (let k = postLook; k <= lookTo; k++) if (!(clutch[k] >= CLUTCH_CLOSED)) return not('clutch');
  for (let k = lookFrom; k <= preTo; k++) if (brake[k] >= BRAKE_ON) return not('brake');
  for (let k = lookFrom; k <= preTo; k++) if (!(drive.slip[k] < DRIVEN_SLIP)) return not('wheelspin');
  for (let k = postLook; k <= lookTo; k++) if (!(drive.slip[k] < DRIVEN_SLIP)) return not('wheelspin');
  const calmEnd = recordAt(T, calmTo + 1e-9, back) - 1;
  for (let k = back; k <= calmEnd; k++) if (!(gas[k] >= FULL_THROTTLE) || brake[k] >= BRAKE_ON || G[k] !== G[j]) return not('soon');
  const before = median(preFrom, preTo, k => drive.push[k]), after = median(postFrom, postTo, k => drive.push[k]);
  if (!(before > 0) || !Number.isFinite(after)) return not('throttle');
  const pct = 100 * after / before;
  // the time without drive: the push under NO_DRIVE_DROP of before (within NO_DRIVE_DROP_S of the lift), until back at
  // NO_DRIVE_BACK of after (within NO_DRIVE_BACK_S of the drive's return)
  let drop = lift;
  while (drop < n - 1 && drive.push[drop] >= NO_DRIVE_DROP * before && T[drop] - T[lift] < NO_DRIVE_DROP_S) drop++;
  let up = Math.max(back, drop);
  while (up < n - 1 && drive.push[up] < NO_DRIVE_BACK * after && T[up] - T[back] < NO_DRIVE_BACK_S) up++;
  const noDrive = drive.push[drop] < NO_DRIVE_DROP * before && drive.push[up] >= NO_DRIVE_BACK * after ? timeOf(run)[up] - timeOf(run)[drop] : null;
  const measured = { ...out, pushAfter_pct: pct, noDrive_s: noDrive, before: [preFrom, preTo], after: [postFrom, postTo] };
  if (held) return { ...measured, notJudged: held };
  const judgement = sideOf(pct);
  // early needs room under the limit: the revs, carried on at their rise just before the lift for the time the shift
  // took (the lift to the new gear), stay under AT_LIMIT of it
  if (judgement === 'early' && L) {
    const a = recordAt(T, T[lift] - RISE_S);
    const rise = lift > a ? slope(T, rpms, a, lift) : 0;
    if (rpms[lift] + Math.max(0, rise) * (T[i] - T[lift]) >= AT_LIMIT * L) return { ...measured, notJudged: 'nearLimiter' };
  }
  // the judgement holds with the times measured moved by MOVE_S either way (the time before never closer to the lift)
  for (const dPre of [-MOVE_S, 0, MOVE_S]) {
    const a = recordAt(T, T[lift] - BEFORE_S[0] + dPre), b = recordAt(T, T[lift] - BEFORE_S[1] + Math.min(dPre, 0) + 1e-9) - 1;
    const pre = median(a, b, k => drive.push[k]);
    for (const dPost of [-MOVE_S, 0, MOVE_S]) {
      const c = recordAt(T, T[back] + win[0] + dPost, back), d = recordAt(T, T[back] + win[1] + dPost + 1e-9, back) - 1;
      if (!(pre > 0) || sideOf(100 * median(c, d, k => drive.push[k]) / pre) !== judgement) return { ...measured, pushAfter_pct: null, noDrive_s: null, notJudged: 'unsteady' };
    }
  }
  return { ...measured, judgement };
}

/** The judgement a push after in % of before gives. */
const sideOf = pct => (pct <= EARLY_PCT ? 'early' : pct >= LATE_PCT ? 'late' : 'no clear difference');

/** The straight line's slope through (T[k], Y[k]) for the records a..b. */
function slope(T, Y, a, b) {
  let m = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let k = a; k <= b; k++) { m++; sx += T[k]; sy += Y[k]; sxx += T[k] * T[k]; sxy += T[k] * Y[k]; }
  const den = m * sxx - sx * sx;
  return den > 0 ? (m * sxy - sx * sy) / den : 0;
}

/** Whether the limiter cut the push before the lift: in drive (full throttle, clutch closed, one gear) the revs reached
 *  AT_LIMIT of the limit within AT_LIMIT_S before the lift and then fell by more than LIMITER_FALL of that peak by the
 *  lift. On the recorded runs a peak at AT_LIMIT or more falls by 0.75 % or less, or by 1 % or more; none in between. */
function limiterCut(run, lift, L) {
  const { t: T, gas, clutch, gear: G, rpms } = run.cols, drive = k => gas[k] >= FULL_THROTTLE && clutch[k] >= CLUTCH_CLOSED;
  for (let k = lift; k >= 0 && T[lift] - T[k] <= AT_LIMIT_S + 1e-9; k--) {
    if (!drive(k) || !(rpms[k] >= AT_LIMIT * L)) continue;
    for (let m = k + 1; m <= lift && drive(m) && G[m] === G[k]; m++) if (rpms[m] < (1 - LIMITER_FALL) * rpms[k]) return true;
  }
  return false;
}

/** One downshift (see the top of this file). */
function downshiftOf(run, e, car) {
  const { n, t: T, clutch, rpms } = run.cols, i = e.from, j = e.to;
  const out = { kind: 'downshift', from: e.fromGear, to: e.toGear, at: i, rpmBefore: rpms[Math.max(0, i - 1)], peakRpm: null, overLimit_pct: null, notJudged: null };
  let c = j;
  while (c < n && !(clutch[c] >= CLUTCH_CLOSED) && T[c] - T[j] <= BACK_MOST_S + 1e-9) c++;
  if (c >= n) return { ...out, notJudged: 'end' };
  if (!(clutch[c] >= CLUTCH_CLOSED) || T[c] - T[j] > BACK_MOST_S + 1e-9) return { ...out, notJudged: T[n - 1] < T[j] + BACK_MOST_S ? 'end' : 'clutch' };
  const last = recordAt(T, T[c] + PEAK_AFTER_S + 1e-9, c) - 1;
  if (T[n - 1] < T[c] + PEAK_AFTER_S - 1e-9) return { ...out, notJudged: 'end' };
  if (holeIn(T, j, last)) return { ...out, notJudged: 'hole' };
  let peak = 0;
  for (let k = j; k <= last; k++) peak = Math.max(peak, rpms[k]);
  const L = car.limit_rpm;
  return { ...out, peakRpm: peak, overLimit_pct: L && peak > OVER_LIMIT * L ? 100 * (peak / L - 1) : null };
}

/** The stretches in too high a gear (see the top of this file), or { why }. */
function tooHighGearOf(run, car, drive, ground, road) {
  if (!car.limit_rpm) return { why: car.why };
  if (car.turbo) return { why: `The ${run.slug} has a turbo: its push after a downshift depends on the turbo's pressure, which the game does not send, so too high a gear is not known.` };
  if (car.borrowed) return { why: `The ${run.slug}'s torque curve is borrowed from the ${car.borrowed}, so too high a gear is not known.` };
  if (car.mapped) return { why: `The ${run.slug} has an engine map that its torque curve leaves out, so too high a gear is not known.` };
  if (!drive.known) return { why: run.why('tyres') ?? REASONS.tyres };
  if (!car.gears) return { why: car.gearsWhy };
  if (road !== 'dry') return { why: roadTooHigh(road) };
  if (ground.loose === null) return { why: 'The road\'s surface is not known, so too high a gear is not known.' };
  if (ground.loose) return { why: 'Loose ground: a lower gear\'s extra push can turn into wheelspin where the tyres have little grip, so too high a gear is not known.' };
  const { n, t: T, gas, clutch, brake, gear: G, rpms, speedKmh: V } = run.cols, curve = run.car.gearing.engine.curve, L = car.limit_rpm;
  const steady = i => gas[i] >= FULL_THROTTLE && clutch[i] >= CLUTCH_CLOSED && !(brake[i] >= BRAKE_ON) && drive.slip[i] < DRIVEN_SLIP && V[i] > STRETCH_KMH
    && drive.load[i] > 0;
  // the grip the run used at full throttle: GRIP_PERCENTILE of the driven fx over load
  const used = [];
  for (let i = 0; i < n; i++) if (steady(i)) used.push(drive.push[i] / drive.load[i]);
  if (!used.length) return { stretches: [] };
  used.sort((a, b) => a - b);
  const cap = used[Math.min(used.length - 1, Math.floor(GRIP_PERCENTILE * used.length))];
  const harderAt = new Float64Array(n).fill(Number.NaN);
  for (let i = 0; i < n; i++) {
    const k = G[i] - 2; // 0 for first gear
    if (k < 1 || k >= car.gears.length || !steady(i)) continue;
    const here = torqueAt(curve, rpms[i]) * car.gears[k], low = rpms[i] * car.gears[k - 1] / car.gears[k];
    const more = torqueAt(curve, low) * car.gears[k - 1] / here;
    if (here > 0 && more >= LOW_GEAR_MORE && low <= L - LOW_GEAR_ROOM_RPM && drive.push[i] / drive.load[i] * more <= cap) harderAt[i] = more;
  }
  const stretches = [];
  for (let i = 0; i < n;) {
    if (Number.isNaN(harderAt[i])) { i++; continue; }
    let b = i;
    while (b + 1 < n && !Number.isNaN(harderAt[b + 1]) && G[b + 1] === G[i] && T[b + 1] - T[b] <= GAP_S + 1e-9) b++;
    if (T[b] - T[i] >= STRETCH_S - 1e-9) {
      stretches.push({ kind: 'tooHighGear', from: i, to: b, gear: G[i] - 1, rpmFrom: rpms[i], rpmTo: rpms[b], harder_pct: 100 * (median(i, b, k => harderAt[k]) - 1) });
    }
    i = b + 1;
  }
  return { stretches };
}

/** The run's shifts on the road given (see the top of this file). */
export function shifts(run, { road = null } = {}) {
  road = road ?? null;
  return run.memo(`shifts:${road}`, () => {
    const car = carOf(run), drive = driveOf(run), ground = surfaceOf(run);
    const changes = events(run, { kinds: ['gearChange'] }).events.filter(e => e.fromGear >= 1 && e.toGear >= 1);
    const upshifts = changes.filter(e => e.toGear > e.fromGear).map(e => upshiftOf(run, e, car, drive, heldBack(road, ground)));
    // the downshifts need no road
    const downshifts = run.memo('shifts:down', () => changes.filter(e => e.toGear < e.fromGear).map(e => downshiftOf(run, e, car)));
    return { upshifts, downshifts, tooHighGear: tooHighGearOf(run, car, drive, ground, road), car, ground, road };
  });
}

// ------------------------------------------------------------------ the answer

const pair = (a, b) => `${a}>${b}`;
const JUDGEMENTS = ['early', 'late', 'right at the limiter', 'no clear difference'];

/** How clear an item is, for the order of the lists: larger first. */
function clearness(x) {
  if (x.kind === 'upshift') {
    if (x.judgement === 'early' || x.judgement === 'late') return 1000 + Math.abs(x.pushAfter_pct - 100);
    if (x.judgement === 'right at the limiter') return 500;
    if (x.judgement) return 200 + Math.abs(x.pushAfter_pct - 100);
    return x.pushAfter_pct !== null ? 100 + Math.abs(x.pushAfter_pct - 100) : 0;
  }
  if (x.kind === 'downshift') return x.overLimit_pct !== null ? 1000 + x.overLimit_pct : x.peakRpm !== null ? x.peakRpm / 1e5 : 0;
  return 1000 + x.harder_pct + (x.seconds ?? 0);
}

/** The shifts tool's answer (see the top of this file). */
export function shiftsAnswer(run, request = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw bad('A question about shifts is { "road": "dry", "most": n }, both optional.');
  const extra = Object.keys(request).filter(k => k !== 'most' && k !== 'road');
  if (extra.length) throw bad(`A question about shifts takes "road" and "most" only, not ${extra.map(k => `"${k}"`).join(', ')}.`);
  const road = request.road ?? null;
  if (road !== null && !ROADS.includes(road)) {
    throw bad(`"road" is ${list(quoted(ROADS), 'or')}: whether the road was dry, which the game does not send, so ask the player.`);
  }
  const most = request.most ?? MOST_SHIFTS;
  if (!Number.isInteger(most) || most < 1) throw bad('"most" is how many shifts and stretches to list at most, a whole number from 1.');
  const holes = holesWhy(run);
  if (holes) throw new AnalysisError('not-known', holes);
  if (!run.car?.gearing) run.need('car');
  const s = shifts(run, { road }), car = s.car, Tm = timeOf(run), D = distanceOf(run), P = placeOf(run), { corner } = cornerKeys(run);
  const placed = a => ({ time: fixed(Tm[a], 3), distance: fixed(D[a], 1), x: fixed(P.x[a], 1), y: fixed(P.y[a], 1), corner: corner[a] > 0 ? corner[a] : null });

  // the summary: per pair of gears
  const pairs = new Map();
  for (const u of s.upshifts) {
    const k = pair(u.from, u.to);
    if (!pairs.has(k)) pairs.set(k, { gears: k, up: true, list: [] });
    pairs.get(k).list.push(u);
  }
  const summary = [...pairs.values()].sort((a, b) => a.list[0].from - b.list[0].from).map(({ gears, list }) => {
    const notJudged = {};
    for (const u of list) if (u.notJudged) notJudged[u.notJudged] = (notJudged[u.notJudged] ?? 0) + 1;
    const r = list.map(u => u.liftRpm).sort((a, b) => a - b), m = r.length % 2 ? r[r.length >> 1] : (r[r.length / 2 - 1] + r[r.length / 2]) / 2;
    return { gears, judged: `${list.filter(u => u.judgement).length} of ${list.length}`, count: list.length, medianLiftRpm: fixed(m, 0), early: list.filter(u => u.judgement === 'early').length,
      late: list.filter(u => u.judgement === 'late').length, rightAtLimiter: list.filter(u => u.judgement === 'right at the limiter').length,
      noClearDifference: list.filter(u => u.judgement === 'no clear difference').length, notJudged };
  });
  const downPairs = new Map();
  for (const d of s.downshifts) {
    const k = pair(d.from, d.to);
    if (!downPairs.has(k)) downPairs.set(k, { gears: k, count: 0, overLimit: 0, notJudged: {} });
    const p = downPairs.get(k);
    p.count++;
    if (d.overLimit_pct !== null) p.overLimit++;
    if (d.notJudged) p.notJudged[d.notJudged] = (p.notJudged[d.notJudged] ?? 0) + 1;
  }
  const downSummary = [...downPairs.values()].sort((a, b) => b.gears.localeCompare(a.gears));

  // the lists, the clearest first, thinned kind by kind in turn
  const stretches = s.tooHighGear.stretches ?? [];
  for (const x of stretches) x.seconds = Tm[x.to] - Tm[x.from];
  const lists = [s.upshifts, s.downshifts, stretches].map(l => [...l].sort((a, b) => clearness(b) - clearness(a) || a.at - b.at || a.from - b.from));
  const total = lists.reduce((sum, l) => sum + l.length, 0), keep = lists.map(() => 0);
  for (let r = 0, kept = 0; kept < Math.min(most, total); r++) lists.forEach((l, k) => { if (r < l.length && kept < most) { keep[k]++; kept++; } });
  const [ups, downs, highs] = lists.map((l, k) => l.slice(0, keep[k]));

  const used = new Set([...s.upshifts, ...s.downshifts].map(x => x.notJudged).filter(Boolean));
  const notes = ['A single early or late shift costs a few hundredths of a second. The judgement looks only at the push just before and '
    + 'just after the shift, and a driver can have reasons for a shift (a corner right ahead, one gear change less).',
  `${s.upshifts.filter(u => u.judgement).length} of the ${s.upshifts.length} upshifts are judged. A shift that is not judged may have been early, `
    + 'late or right: the records do not tell which.'];
  if (total > most) {
    notes.push(`This run has ${s.upshifts.length} upshifts, ${s.downshifts.length} downshifts and ${stretches.length} stretches in too high a gear; `
      + `the ${most} clearest are listed, kind by kind in turn.`);
  }
  if (road !== null && road !== 'unknown') notes.push(`The road was ${ROAD_WORD[road] ?? road}, as the player said: the game does not record it.`);
  if (s.ground.loose !== null) {
    const kind = s.ground.loose ? 'loose' : 'tarmac';
    notes.push(s.ground.from === 'stage' ? `The ground is taken as ${kind} from the stage ${s.ground.name}: the game does not send it.`
      : `The ground is taken as ${kind} from the setup: the setup is for ${s.ground.name}; the road itself is not recorded.`);
  }
  if (run.why('stage')) notes.push(run.why('stage'));
  if (run.stageNote) notes.push(run.stageNote);

  const carPart = { limit_rpm: car.limit_rpm, turbo: car.turbo };
  if (car.limit_rpm) {
    carPart.limitNote = 'The car data\'s red line: in drive the recorded revs stop within 1 % over it; only after a downshift, with the clutch closing, do they pass it.';
    if (car.atLimiter.length) {
      carPart.shiftAtLimiter = car.atLimiter.map(([a, b]) => pair(a, b));
      carPart.shiftPoint = `In ${carPart.shiftAtLimiter.join(', ')} the lower gear pulls harder right up to the limiter, so shift at the limiter: `
        + `by the car's torque curve and the setup's gears the next gear pushes at least ${Math.round((1 - AT_LIMITER_WEAKER) * 100)} % less there. `
        + 'For the other gears an ideal shift point is not known.';
    } else {
      carPart.shiftPoint = 'An ideal shift point is not known: an error of 5 % in the push the car\'s torque curve gives moves it by 100 to 700 rpm.';
      if (!car.turbo && car.own && !car.gears && car.gearsWhy) carPart.shiftPoint += ` ${car.gearsWhy}`;
    }
  }

  const up = u => ({ gears: pair(u.from, u.to), ...placed(u.at), liftRpm: fixed(u.liftRpm, 0), pushAfter_pct: fixed(u.pushAfter_pct, 1),
    noDrive_s: fixed(u.noDrive_s, 2), judgement: u.judgement, ...(u.notJudged ? { notJudged: u.notJudged } : {}) });
  const down = d => ({ gears: pair(d.from, d.to), ...placed(d.at), rpmBefore: fixed(d.rpmBefore, 0), peakRpm: fixed(d.peakRpm, 0),
    overLimit_pct: fixed(d.overLimit_pct, 1), ...(d.notJudged ? { notJudged: d.notJudged } : {}) });
  const high = x => ({ gear: x.gear, lowerGear: x.gear - 1, ...placed(x.from), timeTo: fixed(Tm[x.to], 3), seconds: fixed(x.seconds, 2),
    rpmFrom: fixed(x.rpmFrom, 0), rpmTo: fixed(x.rpmTo, 0), harder_pct: Math.round(x.harder_pct / 5) * 5 });

  return {
    ...(road === null ? { ask: ASK_ROAD } : {}), run: run.name, road, car: carPart,
    summary: { upshifts: summary, downshifts: downSummary, tooHighGear: s.tooHighGear.why ? null : stretches.length },
    upshifts: ups.map(up), downshifts: downs.map(down),
    tooHighGear: s.tooHighGear.why ? { notKnown: s.tooHighGear.why } : highs.map(high),
    ...(used.size ? { reasons: Object.fromEntries([...used].map(k => [k, k === 'surface' && road !== 'dry' ? roadWhy(road) : REASONS[k]])) } : {}),
    rules: {
      upshift: `pushAfter_pct: the driven wheels' push along the wheel from ${AFTER_S[0]} to ${AFTER_S[1]} s after the drive is back `
        + `(turbo cars ${AFTER_TURBO_S[0]} to ${AFTER_TURBO_S[1]} s), in % of the push from ${BEFORE_S[0]} to ${BEFORE_S[1]} s before the lift. `
        + `early: ${EARLY_PCT} % or less, and the revs, carried on at their rise for the time the shift took, stay under ${AT_LIMIT * 100} % of the limit; `
        + `late: ${LATE_PCT} % or more; no clear difference: in between. Each holds with the times measured moved by ${MOVE_S} s. `
        + `right at the limiter: the revs reached ${AT_LIMIT * 100} % of the limit within ${AT_LIMIT_S} s before the lift and then fell by more than `
        + `${LIMITER_FALL * 100} % (the limiter cut the push), on a pair in car.shiftAtLimiter; the limiter's cut spoils the push before, so `
        + 'pushAfter_pct is null.',
      downshift: `overLimit_pct: the most revs within ${PEAK_AFTER_S} s after the clutch closes, over the limit, when they pass it by more than ${Math.round((OVER_LIMIT - 1) * 100)} %.`,
      tooHighGear: `At full throttle for ${STRETCH_S} s or more without wheelspin, where the next lower gear would push ${Math.round((LOW_GEAR_MORE - 1) * 100)} % `
        + `harder or more by the torque curve and the setup's gears, stay ${LOW_GEAR_ROOM_RPM} rpm or more under the limit, and need no more grip `
        + 'than the run used at full throttle.',
    },
    units: { time: 's from the stage\'s start', timeTo: 's from the stage\'s start', distance: 'm from the stage\'s start', x: 'm', y: 'm', seconds: 's',
      liftRpm: 'rpm', rpmBefore: 'rpm', peakRpm: 'rpm', rpmFrom: 'rpm', rpmTo: 'rpm', limit_rpm: 'rpm', noDrive_s: 's',
      pushAfter_pct: '%: after over before', overLimit_pct: '% over the limit', harder_pct: '%, rounded to 5', gears: 'from>to, as the dashboard shows them' },
    note: notes.join(' '),
  };
}
