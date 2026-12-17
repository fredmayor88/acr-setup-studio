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
//     the limit), or notJudged. Then, measured the same way on every road: clutchStart (the last record under
//     CLUTCH_START before the clutch is closed, in the new gear or the neutral before it, as the gear can register late;
//     none there: effectNotJudged 'clutch'), revsAtClutch_rpm (there), revsNeeded_rpm (the new gear's ratio and the
//     driven wheels' rolling radius as the run shows them, axlesOf, at the speed there; none under NEED_KMH there, and
//     effectNotJudged 'slow'), revsMatch_pct, neededOverLimit
//     (over NEED_OVER of the limit: no throttle could match), throttlePeak_pct (the most from the old gear left to the
//     clutch closed), throttleLead_s (from the throttle at BLIP to the clutch's start), and the driven wheels' slip as the
//     clutch closes (clutchSlip): brake, drivenSlipBefore_pct, slipFromShift_pct, slipStart_s, slipLength_s, and effect
//     (slipEffect: 'drivenWheelsSlipped', 'none' or 'unclear') or effectNotJudged (a REASONS key; front-wheel drive:
//     'frontDrive', the limits were checked on too few of its downshifts; 'brakeRising', the pedal rose by BRAKE_RISE or
//     more from the clutch's start to the worst slip, so the brake may have slowed the wheels). The limits (tools/check_analysis.mjs C32):
//     on moments without a gear change, braking or lifting, the same test gives 'drivenWheelsSlipped' rarely, and
//     the driven wheels' force along over their load falls more after one than after 'none'. braking (begun with the
//     brake at BRAKING or more, brakingOf): the pedal from the clutch opening to it closed again, and how the braking
//     ended (brakeEndOf: held, released or unclear), else null. Nothing on
//     the driver's timing, and nothing on whether the shift started a slide.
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
//   (ask); the summary per pair of gears (first how many of its upshifts are judged, or of its downshifts have an effect,
//   of how many) and the brake pedal through the downshifts begun under braking, then the upshifts, the downshifts and the
//   stretches in too high a gear, the clearest first (downshifts: the largest slip), at most `most` (MOST_SHIFTS) in all:
//   a longer list is thinned kind by kind in turn, as events.js does.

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
import { ASK_ROAD, ROADS } from './grip.js';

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
// a downshift's slip (the driven wheels against the others as the clutch closes)
export const CLUTCH_START = 0.02; // the clutch begins to close: the last record under this before it is closed (0 to 1)
export const SLIP_AFTER_S = 0.4; // the shift's slip: from the clutch's start to this long after it is closed (s)
export const NO_EFFECT = 0.05; // no slip from the shift: the slip changed by less than this (5 points)
export const SLIPPED = 0.15, SLIPPED_BRAKE = 0.3; // the driven wheels slipped: by this or more (with the brake on: SLIPPED_BRAKE) ...
export const ONSET_S = 0.1; // ... starting (at NO_EFFECT) within this after the clutch's start (s) ...
export const LEAST_S = 0.05; // ... and at NO_EFFECT or more for this long or longer (s)
export const SLIPPING_BEFORE = 0.15; // not known: the driven wheels slipped this much or more before the shift (either way)
export const AHEAD_AT_CLUTCH = 0.1; // not known: the driven wheels this far beyond the others, the shift's way, at the clutch's start
export const UNLOADED = 0.15; // not known: a driven wheel under this share of its normal load (the median above UNLOADED_KMH) ...
export const UNLOADED_NEAR_S = 0.05; // ... within this of the worst slip, or all driven wheels so at once in the time looked at (s)
export const UNLOADED_KMH = 20; // the normal load: each wheel's median above this (km/h)
export const BRAKE_RISE = 0.1; // not known: the brake pedal rose by this or more from the clutch's start to the worst slip
export const NEED_KMH = 20; // no revs needed nor effect under this speed at the clutch's start (km/h)
export const BRAKE_END_S = 0.5, BRAKE_LET_GO_S = 0.3; // brakeEnd: the pedal looked at to this long after the clutch closed; released from a record at or before BRAKE_LET_GO_S after it (s)
export const RATIO_LEAST = 100; // a gear's ratio from the run: at least this many records of it, clutch closed, slip under RATIO_SLIP
export const RATIO_SLIP = 0.05; // ... every driven wheel's slip ratio under this either way ...
export const RATIO_WHEEL_RAD_S = 15; // ... the driven wheels turning faster than this (rad/s)
export const RADIUS_KMH = 36; // the driven wheels' rolling radius from the run: records as for the ratios, faster than this (km/h)
export const NEED_OVER = 1.02; // the new gear needs more revs than the limit: over this share of it (the speed and radius are 1 to 2 % off)
export const BLIP = 0.6; // the throttle's lead: from the throttle at this or more (0 to 1) to the clutch's start
export const BRAKING = 0.1; // a downshift begun under braking: the brake pedal's median over BRAKING_S before the clutch opens at this or more
export const BRAKING_S = 0.1; // (s)
export const OPEN_LOOK_S = 0.6; // the clutch opens: the last record closed, looked for this far back from the gear change (s)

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
  clutch: 'The clutch was not fully closed in the time measured, did not close within '
    + `${BACK_MOST_S} s after the new gear went in, or was not seen to open before it.`,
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
  // a downshift's effect not judged (effectNotJudged)
  unloaded: `A driven wheel was in the air or nearly unloaded (under ${UNLOADED * 100} % of its normal load) near the shift's slip, so `
    + 'whether the shift made the wheels slip is not known.',
  slipping: `The driven wheels were already slipping (${SLIPPING_BEFORE * 100} % or more) before the shift, so its own slip is not known.`,
  slippingAtClutch: `The driven wheels were already ${AHEAD_AT_CLUTCH * 100} points or more beyond the other wheels as the clutch began to `
    + 'close, so the shift\'s own slip is not known.',
  gearRatio: `The new gear was not driven long enough in this run (${RATIO_LEAST} records with the clutch closed and no slip) to know `
    + 'its ratio, so the revs it needed and the shift\'s effect are not known.',
  brakeRising: `The brake pedal rose by ${BRAKE_RISE * 100} points or more while the clutch closed, so whether the clutch or the harder `
    + 'braking slowed the driven wheels is not known.',
  slow: `The car was under ${NEED_KMH} km/h as the clutch began to close, so the revs the new gear needed and the shift's effect are not known.`,
  frontDrive: 'Front-wheel drive: too few downshifts of front-wheel-drive cars could be checked (11) to know whether the limits hold '
    + 'there, so the numbers are given without an effect.',
});

export { ASK_ROAD };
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

/** The median of the finite values f(k) for the records a..b (both included); NaN for none. */
function finiteMedian(a, b, f) {
  const v = [];
  for (let k = a; k <= b; k++) { const x = f(k); if (Number.isFinite(x)) v.push(x); }
  if (!v.length) return Number.NaN;
  v.sort((x, y) => x - y);
  return v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}

/** The run's per-record helpers for a downshift's slip, worked out once: the driven and the other wheels (none with
 *  four-wheel drive), the driven wheels' mean slip ratio (sd) and the others' (su, null with four-wheel drive), the
 *  driven wheels' force along the wheel over their load (mu), each wheel's normal load (the median above UNLOADED_KMH,
 *  N), each forward gear's ratio as the run shows it (the engine's turning over the driven wheels' mean, clutch closed,
 *  every driven slip under RATIO_SLIP, the driven wheels faster than RATIO_WHEEL_RAD_S; RATIO_LEAST records or more; by
 *  the gear as the dashboard shows it) and the driven wheels' rolling radius (the speed times one plus their slip over
 *  their turning, the same records faster than RADIUS_KMH; m). */
export function axlesOf(run) {
  return run.memo('shifts:axles', () => {
    const { n, fx, wheelLoad: L, wheelAngularSpeed: W, clutch, gear: G, rpms, speedKmh: V } = run.cols, wheels = drivenWheels(run.car?.data);
    const others = [0, 1, 2, 3].filter(w => !wheels.includes(w)), S = wheelSlipRatio(run.cols);
    const out = { wheels, others, front: wheels.length === 2 && wheels.every(w => w < 2), known: false };
    if (!fx || !S || !W || !L || !wheels.length) return out;
    const sd = new Float64Array(n), su = others.length ? new Float64Array(n) : null, mu = new Float64Array(n), wd = new Float64Array(n);
    const ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, f = 0, z = 0, w = 0, slipOk = true;
      for (const k of wheels) { s += S[i * 4 + k]; f += fx[i * 4 + k]; z += L[i * 4 + k]; w += W[i * 4 + k]; if (!(Math.abs(S[i * 4 + k]) < RATIO_SLIP)) slipOk = false; }
      sd[i] = s / wheels.length; mu[i] = f / Math.max(z, 1); wd[i] = w / wheels.length;
      if (su) { let o = 0; for (const k of others) o += S[i * 4 + k]; su[i] = o / others.length; }
      ok[i] = clutch[i] >= CLUTCH_CLOSED && slipOk && wd[i] > RATIO_WHEEL_RAD_S && G[i] >= 2 ? 1 : 0;
    }
    const normal = [0, 1, 2, 3].map(k => finiteMedian(0, n - 1, i => (V[i] > UNLOADED_KMH ? L[i * 4 + k] : Number.NaN)));
    const byGear = new Map();
    for (let i = 0; i < n; i++) {
      if (!ok[i]) continue;
      const g = G[i] - NEUTRAL;
      if (!byGear.has(g)) byGear.set(g, []);
      byGear.get(g).push(rpms[i] / RPM / wd[i]);
    }
    const ratio = new Map();
    for (const [g, v] of byGear) if (v.length > RATIO_LEAST) ratio.set(g, finiteMedian(0, v.length - 1, k => v[k]));
    const radius = finiteMedian(0, n - 1, i => (ok[i] && V[i] > RADIUS_KMH ? V[i] / 3.6 * (1 + sd[i]) / wd[i] : Number.NaN));
    return { ...out, known: true, sd, su, mu, normal, ratio, radius };
  });
}

/** The driven wheels' slip as a clutch closes (see the top of this file): the gear left at record i, the clutch's start
 *  k0 and its closing k, the way the revs pull the wheels (way: -1 slower, the revs under what the gear needs, +1
 *  faster). -> { before (the driven wheels' median slip from BEFORE_S[0] to BEFORE_S[1] before i), ahead (at k0, the
 *  driven wheels beyond the others the shift's way), caused (the largest change, the shift's way, of the driven wheels'
 *  slip less the others' change that same way only, from k0 to SLIP_AFTER_S after k: the others coming back from a lock
 *  while the clutch closes do not count), start (s from k0 to caused first at NO_EFFECT, or null),
 *  length (s at NO_EFFECT or more), worst (its record), braked (the brake at BRAKE_ON or more at k0 or at worst),
 *  unloaded, rise (how far the brake pedal rose from k0 to worst), muBefore, muLowest (the driven wheels' force
 *  along over load: the median before, the least after) } or
 *  { why: 'end' | 'hole' }. Shared with the check of the limits (tools/check_analysis.mjs). */
export function clutchSlip(run, i, k0, k, way) {
  const { n, t: T, brake, wheelLoad: L } = run.cols, ax = axlesOf(run), { sd, su, mu, wheels, normal } = ax;
  const preFrom = recordAt(T, T[i] - BEFORE_S[0]), preTo = recordAt(T, T[i] - BEFORE_S[1] + 1e-9) - 1;
  const postTo = recordAt(T, T[k] + SLIP_AFTER_S + 1e-9, k) - 1;
  if (T[i] - BEFORE_S[0] < T[0] - 1e-9 || preTo < preFrom || T[n - 1] < T[k] + SLIP_AFTER_S - 1e-9) return { why: 'end' };
  if (holeIn(T, preFrom, postTo)) return { why: 'hole' };
  const before = finiteMedian(preFrom, preTo, q => sd[q]);
  const less = q => (su ? su[q] : 0);
  const ahead = way * (sd[k0] - less(k0));
  let worst = k0, caused = -Infinity, start = null, length = 0;
  for (let q = k0; q <= postTo; q++) {
    if (Number.isFinite(sd[q]) && !(way * sd[worst] >= way * sd[q])) worst = q;
    const rel = way * (sd[q] - sd[k0]) - Math.max(0, way * (less(q) - less(k0)));
    if (rel > caused) caused = rel;
    if (rel >= NO_EFFECT) {
      if (start === null) start = T[q] - T[k0];
      length += q + 1 < n && T[q + 1] - T[q] <= GAP_S + 1e-9 ? T[q + 1] - T[q] : 0;
    }
  }
  // in the air or unloaded: a driven wheel near the worst slip, every driven wheel at once, or all four nearly
  const share = (q, w) => L[q * 4 + w] / Math.max(normal[w], 1);
  let unloaded = false;
  for (let q = i; q <= postTo && !unloaded; q++) {
    if (wheels.every(w => share(q, w) < UNLOADED) || [0, 1, 2, 3].every(w => share(q, w) < 0.05)) unloaded = true;
  }
  for (let q = recordAt(T, T[worst] - UNLOADED_NEAR_S - 1e-9); q < n && T[q] <= T[worst] + UNLOADED_NEAR_S + 1e-9 && !unloaded; q++) {
    if (wheels.some(w => share(q, w) < UNLOADED)) unloaded = true;
  }
  let muLowest = Infinity, rise = 0;
  for (let q = k0; q <= postTo; q++) if (mu[q] < muLowest) muLowest = mu[q];
  for (let q = k0; q <= worst; q++) rise = Math.max(rise, brake[q] - brake[k0]);
  return { before, ahead, caused, start, length, worst, braked: brake[k0] >= BRAKE_ON || brake[worst] >= BRAKE_ON, unloaded, rise,
    muBefore: finiteMedian(preFrom, preTo, q => mu[q]), muLowest };
}

/** The effect a clutchSlip gives: { effect, effectNotJudged } (see the top of this file). */
export function slipEffect(m) {
  if (m.why) return { effect: null, effectNotJudged: m.why };
  if (m.unloaded) return { effect: null, effectNotJudged: 'unloaded' };
  if (!(Math.abs(m.before) < SLIPPING_BEFORE)) return { effect: null, effectNotJudged: 'slipping' };
  if (!(m.ahead < AHEAD_AT_CLUTCH)) return { effect: null, effectNotJudged: 'slippingAtClutch' };
  if (m.caused < NO_EFFECT) return { effect: 'none', effectNotJudged: null };
  if (m.rise >= BRAKE_RISE - 1e-9) return { effect: null, effectNotJudged: 'brakeRising' };
  const least = m.braked ? SLIPPED_BRAKE : SLIPPED;
  if (m.caused >= least && m.start !== null && m.start <= ONSET_S + 1e-9 && m.length >= LEAST_S - 1e-9) return { effect: 'drivenWheelsSlipped', effectNotJudged: null };
  return { effect: 'unclear', effectNotJudged: null };
}

/** The brake pedal through a downshift begun under braking (see the top of this file), or null: from a, the last record
 *  with the clutch closed before the gear change at i, to k, the clutch closed again in the new gear. */
function brakingOf(run, i, k) {
  const { t: T, clutch, brake } = run.cols;
  let a = Math.max(0, i - 1);
  while (a > 0 && !(clutch[a] >= CLUTCH_CLOSED) && T[i] - T[a] < OPEN_LOOK_S) a--;
  const before = finiteMedian(recordAt(T, T[a] - BRAKING_S + 1e-9), a, q => brake[q]);
  if (!(before >= BRAKING)) return null;
  let low = a;
  for (let q = a; q <= k; q++) if (brake[q] < brake[low]) low = q;
  let high = low, under = 0;
  for (let q = low; q <= k; q++) if (brake[q] > brake[high]) high = q;
  for (let q = a; q < k; q++) if (brake[q] < before / 2) under += T[q + 1] - T[q] <= GAP_S + 1e-9 ? T[q + 1] - T[q] : 0;
  return { brakeBefore_pct: 100 * before, brakeLowest_pct: 100 * brake[low], brakeHighest_pct: 100 * brake[high], brakeAfter_pct: 100 * brake[k],
    brakeUnderHalf_s: under, brakeEnd: brakeEndOf(run, a, k) };
}

/** How the braking ended after a downshift (see brakingOf): 'held' (the pedal at BRAKE_ON or more from k, the clutch
 *  closed, to BRAKE_END_S after it), 'released' (under BRAKE_ON from a record at or before BRAKE_LET_GO_S after k, and
 *  from there to BRAKE_END_S after it) or 'unclear' (anything else, and where the stage ends or the next shift begins,
 *  the clutch open again under CLUTCH_START or the gear changed, before BRAKE_END_S after k). */
function brakeEndOf(run, a, k) {
  const { n, t: T, brake, clutch, gear: G } = run.cols, end = T[k] + BRAKE_END_S + 1e-9;
  if (T[n - 1] < T[k] + BRAKE_END_S - 1e-9) return 'unclear';
  let held = true, lastOn = -1;
  for (let q = k; q < n && T[q] <= end; q++) {
    if (clutch[q] < CLUTCH_START || G[q] !== G[k]) return 'unclear';
    if (!(brake[q] >= BRAKE_ON)) held = false; else lastOn = q;
  }
  if (held) return 'held';
  if (lastOn < 0) for (let q = k - 1; q >= a && lastOn < 0; q--) if (brake[q] >= BRAKE_ON) lastOn = q;
  return lastOn + 1 < n && T[lastOn + 1] <= T[k] + BRAKE_LET_GO_S + 1e-9 ? 'released' : 'unclear';
}

/** One downshift (see the top of this file). */
function downshiftOf(run, e, car) {
  const { n, t: T, clutch, rpms, gas, speedKmh: V } = run.cols, i = e.from, j = e.to, ax = axlesOf(run);
  const out = { kind: 'downshift', from: e.fromGear, to: e.toGear, at: i, rpmBefore: rpms[Math.max(0, i - 1)], peakRpm: null, overLimit_pct: null, notJudged: null,
    clutchStart: null, revsAtClutch_rpm: null, revsNeeded_rpm: null, revsMatch_pct: null, neededOverLimit: null, throttlePeak_pct: null, throttleLead_s: null,
    brake: null, drivenSlipBefore_pct: null, slipFromShift_pct: null, slipStart_s: null, slipLength_s: null, effect: null, effectNotJudged: null, braking: null };
  let c = j;
  while (c < n && !(clutch[c] >= CLUTCH_CLOSED) && T[c] - T[j] <= BACK_MOST_S + 1e-9) c++;
  if (c >= n) return { ...out, notJudged: 'end', effectNotJudged: 'end' };
  if (!(clutch[c] >= CLUTCH_CLOSED) || T[c] - T[j] > BACK_MOST_S + 1e-9) {
    const why = T[n - 1] < T[j] + BACK_MOST_S ? 'end' : 'clutch';
    return { ...out, notJudged: why, effectNotJudged: why };
  }
  // the peak revs after the clutch closes, against the limit
  const last = recordAt(T, T[c] + PEAK_AFTER_S + 1e-9, c) - 1, L = car.limit_rpm;
  const peaked = T[n - 1] < T[c] + PEAK_AFTER_S - 1e-9 ? { notJudged: 'end' } : holeIn(T, j, last) ? { notJudged: 'hole' } : (() => {
    let peak = 0;
    for (let q = j; q <= last; q++) peak = Math.max(peak, rpms[q]);
    return { peakRpm: peak, overLimit_pct: L && peak > OVER_LIMIT * L ? 100 * (peak / L - 1) : null };
  })();
  // the revs as the clutch began to close, against what the new gear needed at that speed
  // back through the neutral before the new gear, as the gear can register late
  let k0 = c;
  while (k0 > i && clutch[k0] >= CLUTCH_START) k0--;
  if (clutch[k0] >= CLUTCH_START) return { ...out, ...peaked, braking: brakingOf(run, i, c), effectNotJudged: 'clutch' };
  let top = 0, lead = i;
  for (let q = i; q <= c; q++) top = Math.max(top, gas[q]);
  while (lead < c && !(gas[lead] >= BLIP)) lead++;
  const ratio = ax.known ? ax.ratio.get(e.toGear) : undefined;
  const slow = !(V[k0] >= NEED_KMH);
  const need = !slow && ratio !== undefined && ax.radius > 0 ? V[k0] / 3.6 / ax.radius * ratio * RPM : null;
  const revs = { clutchStart: k0, revsAtClutch_rpm: rpms[k0], revsNeeded_rpm: need, revsMatch_pct: need ? 100 * rpms[k0] / need : null,
    neededOverLimit: need && L ? need > NEED_OVER * L : null, throttlePeak_pct: 100 * top, throttleLead_s: gas[lead] >= BLIP ? T[k0] - T[lead] : null,
    braking: brakingOf(run, i, c) };
  const done = { ...out, ...peaked, ...revs };
  if (!ax.known) return { ...done, effectNotJudged: 'tyres' };
  if (slow) return { ...done, effectNotJudged: 'slow' };
  if (need === null) return { ...done, effectNotJudged: 'gearRatio' };
  const m = clutchSlip(run, i, k0, c, need > rpms[k0] ? -1 : 1);
  if (m.why) return { ...done, effectNotJudged: m.why };
  const judged = slipEffect(m);
  return { ...done, brake: m.braked, drivenSlipBefore_pct: 100 * m.before, slipFromShift_pct: 100 * m.caused, slipStart_s: m.start, slipLength_s: m.length,
    ...(judged.effect && ax.front ? { effect: null, effectNotJudged: 'frontDrive' } : judged) };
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
export const HEEL_AND_TOE = 'On heel and toe: revsMatch_pct (the revs as the clutch began to close against what the new gear needed), '
  + 'throttlePeak_pct and throttleLead_s (the throttle before the clutch closed), slipFromShift_pct with effect, and the brake fields bear on '
  + 'it. They cannot tell whether a shift started a slide, nor the brake pressure, which the game does not send.';
export const BRAKE_TEXT = 'The brake fields are the pedal, the driver\'s; the brake pressure is not recorded. A pedal held steady through the '
  + 'shift keeps the same braking. ABS and traction control are sent as 0 by this game version, so whether they acted is not recorded.';
const JUDGEMENTS = ['early', 'late', 'right at the limiter', 'no clear difference'];

/** How clear an item is, for the order of the lists: larger first. */
function clearness(x) {
  if (x.kind === 'upshift') {
    if (x.judgement === 'early' || x.judgement === 'late') return 1000 + Math.abs(x.pushAfter_pct - 100);
    if (x.judgement === 'right at the limiter') return 500;
    if (x.judgement) return 200 + Math.abs(x.pushAfter_pct - 100);
    return x.pushAfter_pct !== null ? 100 + Math.abs(x.pushAfter_pct - 100) : 0;
  }
  // the largest slip first
  if (x.kind === 'downshift') return x.slipFromShift_pct !== null ? 2000 + x.slipFromShift_pct : x.overLimit_pct !== null ? 1000 + x.overLimit_pct : x.peakRpm !== null ? x.peakRpm / 1e5 : 0;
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
    if (!downPairs.has(k)) downPairs.set(k, { gears: k, list: [] });
    downPairs.get(k).list.push(d);
  }
  const downSummary = [...downPairs.values()].sort((a, b) => b.gears.localeCompare(a.gears)).map(({ gears, list }) => {
    const notKnown = {};
    for (const d of list) if (!d.effect) notKnown[d.effectNotJudged] = (notKnown[d.effectNotJudged] ?? 0) + 1;
    const match = list.filter(d => d.revsMatch_pct !== null).map(d => d.revsMatch_pct).sort((a, b) => a - b);
    return { gears, judged: `${list.filter(d => d.effect).length} of ${list.length}`, count: list.length,
      slipped: list.filter(d => d.effect === 'drivenWheelsSlipped').length, noSlip: list.filter(d => d.effect === 'none').length,
      unclear: list.filter(d => d.effect === 'unclear').length, notKnown,
      medianRevsMatch_pct: match.length ? fixed(match.length % 2 ? match[match.length >> 1] : (match[match.length / 2 - 1] + match[match.length / 2]) / 2, 0) : null,
      neededOverLimit: list.filter(d => d.neededOverLimit).length, overLimit: list.filter(d => d.overLimit_pct !== null).length };
  });
  // the brake pedal through the downshifts begun under braking; the medians over those whose pedal was held
  const braked = s.downshifts.filter(d => d.braking), ended = k => braked.filter(d => d.braking.brakeEnd === k), held = ended('held');
  const mid = v => { v.sort((a, b) => a - b); return v.length ? fixed(v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2, 0) : null; };
  const brakePart = { underBraking: `${braked.length} of ${s.downshifts.length}`, held: held.length, released: ended('released').length,
    unclear: ended('unclear').length,
    medianFall_pct: mid(held.map(d => d.braking.brakeBefore_pct - d.braking.brakeLowest_pct)),
    medianLowestToHighest_pct: mid(held.map(d => d.braking.brakeHighest_pct - d.braking.brakeLowest_pct)) };

  // the lists, the clearest first, thinned kind by kind in turn
  const stretches = s.tooHighGear.stretches ?? [];
  for (const x of stretches) x.seconds = Tm[x.to] - Tm[x.from];
  const lists = [s.upshifts, s.downshifts, stretches].map(l => [...l].sort((a, b) => clearness(b) - clearness(a) || a.at - b.at || a.from - b.from));
  const total = lists.reduce((sum, l) => sum + l.length, 0), keep = lists.map(() => 0);
  for (let r = 0, kept = 0; kept < Math.min(most, total); r++) lists.forEach((l, k) => { if (r < l.length && kept < most) { keep[k]++; kept++; } });
  const [ups, downs, highs] = lists.map((l, k) => l.slice(0, keep[k]));

  const used = new Set([...s.upshifts, ...s.downshifts].map(x => x.notJudged).concat(s.downshifts.map(d => d.effectNotJudged)).filter(Boolean));
  const notes = ['A single early or late shift costs a few hundredths of a second. The judgement looks only at the push just before and '
    + 'just after the shift, and a driver can have reasons for a shift (a corner right ahead, one gear change less).',
  'An early or late shift can be the driver\'s choice, for example an early one on a slippery road for less push: ask the player before '
    + 'calling it a mistake.',
  `${s.upshifts.filter(u => u.judgement).length} of the ${s.upshifts.length} upshifts are judged. A shift that is not judged may have been early, `
    + 'late or right: the records do not tell which.',
  `${s.downshifts.filter(d => d.effect).length} of the ${s.downshifts.length} downshifts have an effect. One without may have made the driven `
    + 'wheels slip or not: the records do not tell which.',
  HEEL_AND_TOE];
  if (total > most) {
    notes.push(`This run has ${s.upshifts.length} upshifts, ${s.downshifts.length} downshifts and ${stretches.length} stretches in too high a gear; `
      + `the ${most} clearest are listed, kind by kind in turn.`);
  }
  if (road !== null && road !== 'unknown') notes.push(`The road was ${ROAD_WORD[road] ?? road}, as the player said: the game does not record it.`);
  if (s.ground.loose !== null) {
    const kind = s.ground.loose ? 'loose' : 'tarmac';
    notes.push(s.ground.from === 'stage' ? `The ground is taken as ${kind} from the stage ${s.ground.name}: the game does not send it.`
      : s.ground.loose ? `The ground is taken as loose from the setup: the setup is for ${s.ground.name}; the road itself is not recorded.`
        : `The ground is taken as tarmac from the setup, which is for ${s.ground.name}: if the stage was gravel, the judgements do not count.`);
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
    overLimit_pct: fixed(d.overLimit_pct, 1), ...(d.notJudged ? { notJudged: d.notJudged } : {}),
    revsAtClutch_rpm: fixed(d.revsAtClutch_rpm, 0), revsNeeded_rpm: fixed(d.revsNeeded_rpm, 0), revsMatch_pct: fixed(d.revsMatch_pct, 0),
    ...(d.neededOverLimit ? { neededOverLimit: true } : {}), throttlePeak_pct: fixed(d.throttlePeak_pct, 0), throttleLead_s: fixed(d.throttleLead_s, 3),
    brake: d.brake, drivenSlipBefore_pct: fixed(d.drivenSlipBefore_pct, 0), slipFromShift_pct: fixed(d.slipFromShift_pct, 0),
    slipStart_s: fixed(d.slipStart_s, 3), slipLength_s: fixed(d.slipLength_s, 2), effect: d.effect, ...(d.effectNotJudged ? { effectNotJudged: d.effectNotJudged } : {}),
    ...(d.braking ? { brakeBefore_pct: fixed(d.braking.brakeBefore_pct, 0), brakeLowest_pct: fixed(d.braking.brakeLowest_pct, 0),
      brakeHighest_pct: fixed(d.braking.brakeHighest_pct, 0), brakeAfter_pct: fixed(d.braking.brakeAfter_pct, 0),
      brakeUnderHalf_s: fixed(d.braking.brakeUnderHalf_s, 2), brakeEnd: d.braking.brakeEnd } : {}) });
  const high = x => ({ gear: x.gear, lowerGear: x.gear - 1, ...placed(x.from), timeTo: fixed(Tm[x.to], 3), seconds: fixed(x.seconds, 2),
    rpmFrom: fixed(x.rpmFrom, 0), rpmTo: fixed(x.rpmTo, 0), harder_pct: Math.round(x.harder_pct / 5) * 5 });

  return {
    ...(road === null ? { ask: ASK_ROAD } : {}), run: run.name, road, car: carPart,
    summary: { upshifts: summary, downshifts: downSummary, brakeInDownshifts: { ...brakePart, text: BRAKE_TEXT },
      tooHighGear: s.tooHighGear.why ? null : stretches.length },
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
      downshift: `overLimit_pct: the most revs within ${PEAK_AFTER_S} s after the clutch closes, over the limit, when they pass it by more than ${Math.round((OVER_LIMIT - 1) * 100)} %. `
        + `revsAtClutch_rpm: the revs at the last record before the clutch begins to close (under ${CLUTCH_START}); revsNeeded_rpm: the revs the `
        + 'new gear turns the engine at that speed, by its ratio and the driven wheels\' rolling radius as this run shows them; revsMatch_pct: '
        + `the first in % of the second. neededOverLimit: the new gear needs more than ${Math.round((NEED_OVER - 1) * 100)} % over the limit at `
        + 'that speed, so no throttle could have matched the revs.',
      downshiftEffect: `slipFromShift_pct: from the clutch's start to ${SLIP_AFTER_S} s after it is closed, the largest change of the driven `
        + 'wheels\' slip the way the revs pull them (slower when revsMatch_pct is under 100, faster over it), '
        + `${axlesOf(run).others.length ? 'less the other wheels\' change that same way only' : 'four-wheel drive: the wheels\' slip alone'}. effect: drivenWheelsSlipped at ${SLIPPED * 100} points or more `
        + `(${SLIPPED_BRAKE * 100} with brake true, as the brake alone moves the slip that much), starting within ${ONSET_S} s of the clutch's start `
        + `and lasting ${LEAST_S} s or more: the driven wheels slowed or sped up sharply as the clutch closed; none: the driven wheels' slip `
        + `changed by under ${NO_EFFECT * 100} points from the shift (the engine can still have pulled hard on the tyres); unclear: in between. `
        + 'Whether the shift started a slide is not known: the car\'s angle grows after such a shift no more often than at other moments.',
      brakeInDownshift: `For a downshift begun with the brake pedal at ${BRAKING * 100} % or more (its median over the ${BRAKING_S} s before the `
        + 'clutch opens), from the clutch opening to it closed again in the new gear: brakeBefore_pct, brakeLowest_pct, brakeHighest_pct after '
        + `the lowest, brakeAfter_pct with the clutch closed again, brakeUnderHalf_s under half of before; brakeEnd: held (the pedal at `
        + `${BRAKE_ON * 100} % or more from the clutch closed to ${BRAKE_END_S} s after it), released (under ${BRAKE_ON * 100} % from at most `
        + `${BRAKE_LET_GO_S} s after the clutch closed to ${BRAKE_END_S} s after it) or unclear (anything else, also where the stage ends or the `
        + `next shift begins within the ${BRAKE_END_S} s). The summary counts all three; its medians are over the held ones only. No grade: how `
        + 'steady is steady enough is not in the data.',
      tooHighGear: `At full throttle for ${STRETCH_S} s or more without wheelspin, where the next lower gear would push ${Math.round((LOW_GEAR_MORE - 1) * 100)} % `
        + `harder or more by the torque curve and the setup's gears, stay ${LOW_GEAR_ROOM_RPM} rpm or more under the limit, and need no more grip `
        + 'than the run used at full throttle.',
    },
    units: { time: 's from the stage\'s start', timeTo: 's from the stage\'s start', distance: 'm from the stage\'s start', x: 'm', y: 'm', seconds: 's',
      liftRpm: 'rpm', rpmBefore: 'rpm', peakRpm: 'rpm', rpmFrom: 'rpm', rpmTo: 'rpm', limit_rpm: 'rpm', noDrive_s: 's',
      pushAfter_pct: '%: after over before', overLimit_pct: '% over the limit', harder_pct: '%, rounded to 5', gears: 'from>to, as the dashboard shows them',
      revsAtClutch_rpm: 'rpm', revsNeeded_rpm: 'rpm', revsMatch_pct: '%: revsAtClutch_rpm in % of revsNeeded_rpm', throttlePeak_pct: '%, the most '
        + 'from the old gear left to the clutch closed', throttleLead_s: `s from the throttle at ${BLIP * 100} % to the clutch's start (negative: `
        + 'after it; null: never)', brake: `true: the brake at ${BRAKE_ON * 100} % or more at the clutch's start or at the worst slip`,
      drivenSlipBefore_pct: `%, the driven wheels' median slip from ${BEFORE_S[0]} to ${BEFORE_S[1]} s before the gear change`,
      slipFromShift_pct: 'points of slip ratio, the way the revs pull the wheels', slipStart_s: 's after the clutch\'s start',
      slipLength_s: `s at ${NO_EFFECT * 100} points or more`, brakeBefore_pct: '% of the pedal', brakeLowest_pct: '% of the pedal',
      brakeHighest_pct: '% of the pedal', brakeAfter_pct: '% of the pedal', brakeUnderHalf_s: 's',
      medianFall_pct: 'points of the pedal, before less lowest, over the downshifts under braking with brakeEnd held',
      medianLowestToHighest_pct: 'points of the pedal, highest after the lowest less lowest, the same downshifts' },
    note: notes.join(' '),
  };
}
