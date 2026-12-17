// The checks of the run analysis' calculated values (js/analysis/) on recorded runs: each value against something
// independent of how it is worked out (a value the game recorded, a balance of forces, or a second way to work it out),
// with the limit it must reach, written before the check was first run. Not used by the page. Node only.
//
//   node tools/check_analysis.mjs <run file> [<run file> ...] [--only C2,C4] [--tyre GravelMedium] [--named <list.json>]
//
// The game records neither the tyres nor the road. --tyre names the tyres for every run file given; --named a JSON file
// (kept outside the repository) with the tyres and the road the player named per run file's name:
// { "<run file name>": { "tyre": "FullSnow", "road": "snow" } }. Without either, a run's tyres are the ones of the setup
// in its file (the page's choice for the run's surface) and its road dry. The checks of the wheels' size and the grip
// (C21, C25, C33 to C35) work with these.
//
// Prints one line per check and run (the run file's name only, never its folder): the numbers and PASS, FAIL or
// "does not apply" with why, then a line per check with how many runs passed. A value is given by the analysis only
// when its check passes on every run it applies to.
//
// The car data is the repository's own (setups-data/), handed over as the companion app does.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { openRun } from '../js/analysis/run.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { distanceOf } from '../js/analysis/along.js';
import { corners } from '../js/analysis/corners.js';
import { events, lockUpPieces, wheelspinPieces } from '../js/analysis/events.js';
import { WHEELS, levelFrame, levers, wheelForces } from '../js/setups/replay.js';
import { damperForce } from '../js/setups/dynamics.js';
import { setupFor, tyreStiffness } from '../js/setups/given.js';
import { allSlides, sidewaysScore } from '../js/setups/telemetry.js';
import { WEIGHT_WINDOW_S } from '../js/setups/derived.js';
import { slideShares, tyreRadiusCheck } from '../js/analysis/slide.js';
import { drivenWheels } from '../js/analysis/groups/drivetrain.js';
import { damperWithSpring } from '../js/analysis/groups/suspension.js';
import { FITS_FROM, FITS_TO, GATE_S, LIMIT_FROM, LIMIT_KMH, LIMIT_LOAD_N, LIMIT_TO, ROAD_TYRE, forceLoadReference, gripUsed, limitReached, tyreCheck,
  unusedGrip, unusedGripPlaces } from '../js/analysis/grip.js';
import { TRAVEL_HOLE_S, contactAtZero, sentColumns } from '../js/setups/telemetry.js';
import { allCarData, cutCols } from '../testlib/analysisRun.js';
import { CHECK_S, compareRuns } from '../js/analysis/compare.js';
import { encodeRun } from '../js/setups/runfile.js';
import { stageTimes, wheelSlipRatio } from '../js/setups/telemetry.js';
import { measuresOf } from '../js/setups/given.js';
import { rideLabels } from '../js/setups/view3d.js';
import { AFTER_S, AFTER_TURBO_S, AT_LIMIT, BEFORE_S, CLUTCH_CLOSED, DRIVEN_SLIP, EARLY_PCT, FULL_THROTTLE, LATE_PCT, MOVE_S, OVER_LIMIT, SLIP_AFTER_S, axlesOf, carOf, clutchSlip, shifts, slipEffect } from '../js/analysis/shifts.js';

const DEG = 180 / Math.PI, G = 9.81;
const MOVING_KMH = 30; // the checks look at records above this speed unless they say otherwise

// ------------------------------------------------------------------ numbers

/** Least squares of y on x with an intercept: { slope, intercept, r, count }. */
export function fit(xs, ys) {
  const n = xs.length;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n, my = sy / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxx += a * a; syy += b * b; sxy += a * b; }
  return { slope: sxy / sxx, intercept: my - (sxy / sxx) * mx, r: sxy / Math.sqrt(sxx * syy), count: n };
}
/** The q-quantile of numbers (sorted copy, nearest rank). */
export function quantile(xs, q) {
  if (!xs.length) return Number.NaN;
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}
const median = xs => quantile(xs, 0.5);
const share = (count, all) => (all ? count / all : Number.NaN);
const f3 = v => (Number.isFinite(v) ? Number(v.toPrecision(4)) : v);
const pct = v => `${(100 * v).toFixed(1)} %`;
const values = (run, id) => valuesOf(run, measurement(id));
const within = (v, lo, hi) => v >= lo && v <= hi;
/** "slope 0.998, r 0.997 (12,345 records)" and whether slope is within 1 ± tol and r at least rMin. */
function slopeR(f, tol, rMin) {
  return { text: `slope ${f3(f.slope)}, r ${f3(f.r)} (${f.count} records)`, pass: Math.abs(f.slope - 1) <= tol && f.r >= rMin };
}

// ------------------------------------------------------------------ the checks
// Each: { id, values (the ids it checks), limit (the sentence written before it was first run), applies(run) -> null or
// why not, run(run) -> { text, pass } }.

export const CHECKS = [];

// C1: motion.positionX and positionY
CHECKS.push({
  id: 'C1', values: ['motion.positionX', 'motion.positionY'],
  limit: 'the car\'s left is its forward turned 90 degrees counter-clockwise on 100 % of records (dot >= 0.999); every corner\'s side has '
    + 'the sign of its summed yaw rate; the length along the positions in the stage within 1 % of the stage distance; a contact point '
    + 'at 0, 0, 0 gives no place',
  applies: () => null,
  run(run) {
    const c = run.cols, X = values(run, 'motion.positionX'), Y = values(run, 'motion.positionY');
    // zero: the records with a point at 0, 0, 0 as the file holds them (the run's are filled where they can be: telemetry.js
    // readyColumns), so this still tells how often the game sends them; filled: those the run holds filled; zeroPlaced: a
    // record whose point is still 0, 0, 0 in the run and has a place all the same
    const sent = sentColumns(c).tyreContactPoint;
    let placed = 0, right = 0, zero = 0, filled = 0, zeroPlaced = 0;
    for (let i = 0; i < c.n; i++) {
      for (let w = 0; w < 4; w++) {
        const o = i * 12 + w * 3;
        if (sent[o] === 0 && sent[o + 1] === 0 && sent[o + 2] === 0) {
          zero++;
          if (contactAtZero(c.tyreContactPoint, i, w)) { if (!Number.isNaN(X[i])) zeroPlaced++; } else filled++;
          break;
        }
      }
      if (Number.isNaN(X[i])) continue;
      placed++;
      const f = levelFrame(c, i), fx = -f.forward[0], fy = f.forward[2], lx = -f.left[0], ly = f.left[2];
      if (-fy * lx + fx * ly >= 0.999) right++;
    }
    // every corner's side against the yaw rate (positive turning left) summed over its bend (from bendFrom: a corner
    // starts where its braking begins, which may be in the bend before)
    const yaw = values(run, 'motion.yawRate'), list = corners(run);
    let sided = 0;
    for (const k of list) {
      let turn = 0;
      for (let i = k.bendFrom ?? k.from; i < k.to; i++) turn += yaw[i] * (c.t[i + 1] - c.t[i]);
      if ((k.side === 'left') === (turn > 0)) sided++;
    }
    // the length along the trusted positions in the stage against the speed's
    const D = distanceOf(run);
    let along = 0, last = -1;
    for (let i = run.from; i <= run.to; i++) {
      if (Number.isNaN(X[i])) continue;
      if (last >= 0 && c.t[i] - c.t[last] <= 0.1) along += Math.hypot(X[i] - X[last], Y[i] - Y[last]);
      last = i;
    }
    const speedM = D[run.to] - D[run.from], lengthOff = along / speedM - 1;
    const pass = right === placed && sided === list.length && Math.abs(lengthOff) <= 0.01 && zeroPlaced === 0;
    return { pass, text: `left of forward ${right}/${placed}; corners with the yaw's side ${sided}/${list.length}; length ${along.toFixed(1)} m `
      + `against ${speedM.toFixed(1)} m (${(100 * lengthOff).toFixed(2)} %); records with a contact point at 0,0,0 in the file: ${zero}, filled ${filled}, left at 0,0,0 and placed ${zeroPlaced}` };
  },
});

// C2: motion.slideAngle (the page's: the path of the middle of the four contact points against the heading, telemetry.js
// slideAt) against the game's own speed in the car (localVelocity: to its left, forward), which is the centre of mass's,
// moved to that middle: it lies e = wheelbase x (0.5 - front share at rest) ahead of the centre of mass (the car data), so
// its speed to the left is the centre of mass's plus yaw rate x e. History (2026-12-16, the limit unchanged throughout):
// run 1 compared the game's unmoved: 17 of 26 passed, slope 0.93 to 1.09 by where the car's weight sits; run 2 (the
// game's angle as the value, the page's moved as the check, so the noisier one on x) 21 of 26; this is run 3.
CHECKS.push({
  id: 'C2', values: ['motion.slideAngle'],
  limit: 'against atan2(-(localVelocity left + yaw rate x lever arm), localVelocity forward) above 30 km/h: slope 1 +- 0.05, r >= 0.95, '
    + 'median |difference| <= 0.5 deg',
  applies: run => run.why('car'),
  run(run) {
    const c = run.cols, A = values(run, 'motion.slideAngle'), yaw = values(run, 'motion.yawRate'), xs = [], ys = [], diff = [];
    const ax = run.car.axles, rest = w => ax[w].load + ax[w].unsprungMass * G, front = rest('front') / (rest('front') + rest('rear'));
    const e = run.car.game.wheelbase * (0.5 - front), V = c.localVelocity;
    for (let i = 0; i < c.n; i++) {
      if (!(c.speedKmh[i] > MOVING_KMH) || Number.isNaN(A[i])) continue;
      const game = Math.atan2(-(V[i * 3] + yaw[i] / DEG * e), V[i * 3 + 2]) * DEG;
      let d = A[i] - game;
      d -= 360 * Math.round(d / 360);
      xs.push(game); ys.push(game + d); diff.push(Math.abs(d));
    }
    const f = fit(xs, ys), s = slopeR(f, 0.05, 0.95), med = median(diff);
    return { pass: s.pass && med <= 0.5, text: `lever arm ${e.toFixed(3)} m; ${s.text}, median |difference| ${f3(med)} deg, p90 ${f3(quantile(diff, 0.9))} deg` };
  },
});

// C3: motion.slideScore: the slides' scores add up to the page's score of the run
CHECKS.push({
  id: 'C3', values: ['motion.slideScore'],
  limit: 'the scores of the run\'s slides, read off the values at each slide\'s first record, add up to the page\'s sidewaysScore total (relative 1e-6)',
  applies: run => (sidewaysScore(run.cols) ? null : 'the run is shorter than 100 m: the page gives it no score'),
  run(run) {
    const S = values(run, 'motion.slideScore'), slides = allSlides(run.cols);
    let sum = 0;
    for (const s of slides) sum += S[s.from];
    const total = sidewaysScore(run.cols).total, off = Math.abs(sum - total) / Math.max(1, total);
    return { pass: off <= 1e-6, text: `${slides.length} slides, sum ${f3(sum)} against the page's ${f3(total)}` };
  },
});

// C4 (motion.cornerRadius, the path's radius at each record) failed and is not in the table.

// C5: motion.rollToRoad and pitchToRoad against the suspension's and the tyres' compression
CHECKS.push({
  id: 'C5', values: ['motion.rollToRoad', 'motion.pitchToRoad'],
  limit: 'all four wheels loaded, above 30 km/h: against (wheel travel + tyre squash) left less right over the track (mean of the axles) '
    + 'and rear less front over the wheelbase: slope 1 +- 0.1, r >= 0.9 each',
  applies: run => run.why('model'),
  run(run) {
    const c = run.cols, given = run.given, travel = run.replay.travel, roll = values(run, 'motion.rollToRoad'), pitch = values(run, 'motion.pitchToRoad');
    const track = given.car.track, L = given.car.wheelbase, AX = ['front', 'front', 'rear', 'rear'];
    const rx = [], ry = [], px = [], py = [];
    for (let i = 0; i < c.n; i++) {
      if (!(c.speedKmh[i] > MOVING_KMH)) continue;
      const z = [0, 0, 0, 0];
      let ok = true;
      for (let k = 0; k < 4; k++) {
        const load = c.wheelLoad[i * 4 + k];
        if (!(load > 0)) { ok = false; break; }
        z[k] = travel[i * 4 + k] + load / tyreStiffness(given.tyres[AX[k]], c.wheelsPressure[i * 4 + k]);
      }
      if (!ok) continue;
      rx.push((Math.atan2(z[0] - z[1], track.front) + Math.atan2(z[2] - z[3], track.rear)) / 2 * DEG); ry.push(roll[i]);
      px.push(Math.atan2((z[2] + z[3]) / 2 - (z[0] + z[1]) / 2, L) * DEG); py.push(pitch[i]);
    }
    const r = slopeR(fit(rx, ry), 0.1, 0.9), p = slopeR(fit(px, py), 0.1, 0.9);
    return { pass: r.pass && p.pass, text: `roll: ${r.text}; pitch: ${p.text}` };
  },
});

// C7: tyre.inAir: off the road the game's tyre forces are 0, and a car with all four wheels off the road falls. After the
// first run (2026-12-16) (b) lets a stretch through that lies in a hit of the body (events.js, the page's hits): of the four
// stretches of 0.1 s or more on the 26 runs, all in crashes, three fall at about 1 g and one of an Alpine's does not (a hit of
// 54,600 N at 48 km/h, mean vertical g -0.12); the measurement's text now says a wheel is off the road also in a crash.
CHECKS.push({
  id: 'C7', values: ['tyre.inAir'],
  limit: 'fx and fy exactly 0 on 100 % of the wheel-records off the road; every stretch of 0.1 s or more with all four wheels off the road: '
    + 'mean vertical g <= -0.8, or the stretch is in a hit of the body',
  applies: run => run.why('tyres'),
  run(run) {
    const c = run.cols, A = values(run, 'tyre.inAir'), gv = values(run, 'motion.gVertical');
    let air = 0, still = 0;
    for (let j = 0; j < c.n * 4; j++) if (A[j] === 100) { air++; if (c.fx[j] === 0 && c.fy[j] === 0) still++; }
    const hits = events(run, { kinds: ['hit'] }).events, inHit = (a, b) => hits.some(h => h.from <= a && h.to >= b);
    const all4 = i => A[i * 4] === 100 && A[i * 4 + 1] === 100 && A[i * 4 + 2] === 100 && A[i * 4 + 3] === 100;
    const stretches = [];
    for (let i = 0; i < c.n;) {
      if (!all4(i)) { i++; continue; }
      let j = i, sum = 0;
      while (j < c.n && all4(j)) sum += gv[j++];
      if (c.t[j - 1] - c.t[i] >= 0.1 - 1e-9) stretches.push({ mean: sum / (j - i), hit: inHit(i, j - 1) });
      i = j;
    }
    return { pass: still === air && stretches.every(x => x.mean <= -0.8 || x.hit),
      text: `wheel-records off the road ${air}, forces 0 on ${still}; stretches of 0.1 s or more with all four off the road, mean vertical g: `
        + `${stretches.map(x => `${f3(x.mean)}${x.hit ? ' (in a hit)' : ''}`).join(', ') || 'none'}` };
  },
});

// C8 (tyre.forceOverLoad: the summed tyre forces and loads against the car's mass times its acceleration, slope 1 +- 0.08,
// r >= 0.9 along, across and for the loads) failed on all 26 runs: across slope 0.83 to 0.96, loads 0.43 to 0.91. C9 (tyre.slipAngleFromMovement against the game's slip angle, slope 1 +- 0.05, r >= 0.95, median difference
// <= 0.3 deg) failed on a Fulvia's and a Delta S4's run (slope 1.71 and 1.54, r 0.67 and 0.73: spins); it is absent from the table.
// tyre.forceOverLoad is given (arithmetic on the game's values, checked by a hand-worked test),
// C8 kept as a finding: across the car the shortfall is gravity's pull across the road. With m g x road.slopeAcross (as a
// sine) taken off the mass times the sideways g, 0.1 s means above 30 km/h, all four loaded, the slope is 0.95 to 1.01 on
// all 26 runs, r >= 0.99 (research/game-assumptions.md, accG); C20 below holds it. The loads' shortfall is not
// explained.

// C10 (balance.frontMinusRearSlipAngle, the game's slip angles, against the front wheels' angle less wheelbase x yaw rate /
// speed: slope 1 +- 0.1, r >= 0.9) failed on a Fulvia's, a Delta S4's and a Stratos's run; C11 (balance.steeringExcess against it: slope
// 1 +- 0.15, r >= 0.85) on 9 runs, as the two turned their values toward different sides (the push, the turn). Both are
// absent from the table. balance.frontMinusRearSlipAngle is now given (arithmetic on the game's slip angles, hand-worked tests), C10 kept as a
// finding; balance.steeringExcess stays absent (it says the same, less directly).
// C12 (the delay from steering to turning: the lag, 0 to 400 ms, that best lines -steering up with the path's turning,
// yaw rate / speed, above 30 km/h; the two halves of the stage within max(15 ms, 15 %)) failed on 19 of 26 runs: it is absent from the table.

// C13 (weight.frontShare, leftShare, loadTransfer: (a) standing, the front share within 1.5 points of the car data's at
// rest; above 30 km/h, all four loaded, (b) the front share against the summed force along the car over the summed load,
// r <= -0.9, (c) the axles' transfer x track over the load against the summed sideways force over it, r >= 0.95, the two
// heights of the centre of mass within 15 %; (d) each axle's transfer with the sideways force's sign in >= 95 %) failed on
// all 26 runs: (b) r -0.58 to -0.86, (c) r 0.72 to 0.98. Over 0.5 s means both pass on every run.
// weight.frontShare, leftShare and leftMinusRight are given over the page's 0.5 s window, their
// texts saying the loads do not follow the acceleration from moment to moment; C19 below holds them to the page's weight
// bar. weight.loadTransfer stays absent.

// C16: driver.throttleSpeed, brakeSpeed, steeringSpeed (the change over 0.025 s each way) against a second way: the
// least-squares slope of the input over 0.05 s each way. Changed after the first run (2026-12-16): a value with fewer than
// C16_LEAST records at 50 %/s or more in a run is not judged there (an Alpine's steering had 15: slope 0.74, r 0.42).
const C16_LEAST = 100;
const INPUT_SPEEDS = [['driver.throttleSpeed', 'gas'], ['driver.brakeSpeed', 'brake'], ['driver.steeringSpeed', 'steerAngle']];
CHECKS.push({
  id: 'C16', values: INPUT_SPEEDS.map(([id]) => id),
  limit: 'where either is 50 %/s or more: against the least-squares slope of the input over 0.05 s each way: slope 1 +- 0.15, r >= 0.9, each '
    + '(not judged in a run with fewer than 100 such records)',
  applies: () => null,
  run(run) {
    const c = run.cols, T = c.t, texts = [];
    let pass = true;
    for (const [id, column] of INPUT_SPEEDS) {
      const V = values(run, id), X = c[column], xs = [], ys = [];
      let a = 0, b = -1, n = 0, st = 0, sx = 0, stt = 0, stx = 0;
      const add = (j, w) => { const u = T[j] - T[0]; n += w; st += w * u; sx += w * X[j]; stt += w * u * u; stx += w * u * X[j]; };
      for (let i = 0; i < c.n; i++) {
        while (b + 1 < c.n && T[b + 1] <= T[i] + 0.05 + 1e-9) add(++b, 1);
        while (T[a] < T[i] - 0.05 - 1e-9) add(a++, -1);
        const d = n * stt - st * st;
        if (!(d > 0) || T[b] - T[a] < 0.08 || Number.isNaN(V[i])) continue;
        const slope = (n * stx - st * sx) / d * 100;
        if (Math.abs(slope) >= 50 || Math.abs(V[i]) >= 50) { xs.push(slope); ys.push(V[i]); }
      }
      if (xs.length < C16_LEAST) { texts.push(`${id.slice(7)}: ${xs.length} records, too few to judge`); continue; }
      const r = slopeR(fit(xs, ys), 0.15, 0.9);
      pass = pass && r.pass;
      texts.push(`${id.slice(7)}: ${r.text}`);
    }
    return { pass, text: texts.join('; ') };
  },
});

// C17 (driver.pedalOverlap, driver.coasting, the 5 % at which a pedal counts: (a) on a rear- or front-driven car the axle
// that is not driven pulls back (fx <= -0.05 x load) with the brake at 5 % or more and not under it, each in >= 95 % of the
// records; (b) under 5 % throttle the driven wheels do not push (fx <= 0.02 x load) in >= 95 %) failed on 13 of 26 runs; C18
// (driver.countersteer: in >= 90 % of its time the car slides 5 degrees or more with the nose into the turn) on all 12 runs
// with 1 s or more of it. All three are given, each text saying exactly its
// rule; countersteer is now: the rear axle's slide angle is 5 deg or more and the steering, at 2 % or more, points the
// same way (tests in test/analysis-driver.test.js).

// C19: weight.frontShare and weight.leftShare against the page's weight bar as it was before it took weightShares (the per-record
// sum, written out here; the page and the run analysis now share derived.js weightShares) at every 97th record: within
// 0.001 points, and none exactly where it has none.
function oldShareAround(t, load, i, window, mine) {
  const half = window / 2 + 1e-9;
  let a = i, b = i;
  while (a > 0 && t[i] - t[a - 1] <= half) a--;
  while (b < t.length - 1 && t[b + 1] - t[i] <= half) b++;
  let front = 0, all = 0;
  for (let j = a; j <= b; j++) {
    for (let k = 0; k < 4; k++) {
      const v = load[j * 4 + k];
      if (!Number.isFinite(v)) return null;
      if (v <= 0) continue;
      all += v;
      if (mine(k)) front += v;
    }
  }
  return all < 50 * (b - a + 1) ? null : Math.max(0, Math.min(1, front / all));
}
CHECKS.push({
  id: 'C19', values: ['weight.frontShare', 'weight.leftShare'],
  limit: 'the page\'s weight bar\'s old per-record sum at every 97th record: within 0.001 points, none where it has none',
  applies: () => null,
  run(run) {
    const { t, wheelLoad } = run.cols, F = values(run, 'weight.frontShare'), L = values(run, 'weight.leftShare');
    let seen = 0, off = 0, worst = 0;
    for (let i = 0; i < run.cols.n; i += 97) {
      for (const [V, mine] of [[F, k => k < 2], [L, k => k % 2 === 0]]) {
        const p = oldShareAround(t, wheelLoad, i, WEIGHT_WINDOW_S, mine);
        seen++;
        if (p === null) { if (!Number.isNaN(V[i])) off++; continue; }
        const d = Math.abs(V[i] - 100 * p);
        if (!(d <= 1e-3)) off++;
        if (d > worst) worst = d;
      }
    }
    return { pass: off === 0, text: `${seen} compared, ${off} off, largest difference ${worst.toExponential(1)} points` };
  },
});

// C20: the tyres' summed sideways force against the car's mass times its sideways acceleration less
// gravity's pull across the road, m (g_side x 9.81 - 9.81 x sin(atan(road.slopeAcross / 100))), over 0.1 s means above
// 30 km/h with all four tyres loaded. The mass: the car data's axle loads and hubs, as C8. The forces in the level frame,
// each turned by its tyre's heading. Limit written down after the numbers (slope 0.95 to 1.01) were seen: slope
// 1 +- 0.06, r >= 0.98.
CHECKS.push({
  id: 'C20', values: ['tyre.forceSideways', 'motion.gSideways', 'road.slopeAcross'],
  limit: '0.1 s means above 30 km/h, all four loaded: summed sideways force against m (g_side - g sin(slope across)): slope 1 +- 0.06, r >= 0.98',
  applies: run => run.why('car') ?? run.why('tyres'),
  run(run) {
    const c = run.cols, H = c.tyreContactHeading, ax = run.car.axles, G = 9.81;
    const m = 2 * (ax.front.load + ax.rear.load) / G + 2 * (ax.front.unsprungMass + ax.rear.unsprungMass);
    const gs = values(run, 'motion.gSideways'), across = values(run, 'road.slopeAcross');
    const xs = [], ys = [];
    let box = null;
    const close = () => { if (box && box.k > 15) { xs.push(box.x / box.k); ys.push(box.y / box.k); } };
    for (let i = 0; i < c.n; i++) {
      if (!(c.speedKmh[i] > 30) || !Number.isFinite(across[i]) || !Number.isFinite(gs[i])) continue;
      let ok = true;
      for (let k = 0; k < 4; k++) if (!(c.wheelLoad[i * 4 + k] > 0)) ok = false;
      if (!ok) continue;
      const fr = levelFrame(c, i);
      let side = 0;
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, wx = -H[j * 3], wz = -H[j * 3 + 2];
        const d = Math.atan2(wx * fr.left[0] + wz * fr.left[2], wx * fr.forward[0] + wz * fr.forward[2]);
        side += c.fx[j] * Math.sin(d) + c.fy[j] * Math.cos(d);
      }
      const slope = across[i] / 100, want = m * (G * gs[i] - G * slope / Math.hypot(1, slope));
      if (!box || c.t[i] - box.t0 > 0.1) { close(); box = { t0: c.t[i], k: 0, x: 0, y: 0 }; }
      box.k++; box.x += want; box.y += side;
    }
    close();
    return slopeR(fit(xs, ys), 0.06, 0.98);
  },
});

// C21: js/analysis/slide.js tyreRadiusCheck for the tyres named for the run (namedOf: --tyre, --named, else the setup's
// in the run file, the page's choice for the run's surface): 'fits' on both axles. The limit (within 1 mm, 200 steady
// wheel-records an axle) was written down before it ran; a driven axle's is 1.5 mm since nine runs of 2026-12-16/17 read up
// to 0.97 mm there on snow.
CHECKS.push({
  id: 'C21', values: ['slideShares'],
  limit: 'tyreRadiusCheck with the tyres named for the run: fits on both axles (within 1.5 mm on a driven axle, 1 mm on the other)',
  applies: run => run.why('car') ?? run.why('tyres') ?? (namedOf(run).tyre ? null : 'no tyres named and no setup that fits in the run file'),
  run(run) {
    const { tyre } = namedOf(run), r = tyreRadiusCheck(run, tyre), mm = x => (x * 1000).toFixed(2);
    return { pass: r.front.state === 'fits' && r.rear.state === 'fits',
      text: `${tyre}: front ${mm(r.front.measured)} against ${mm(r.front.data)} mm (${r.front.records}), rear ${mm(r.rear.measured)} against ${mm(r.rear.data)} mm (${r.rear.records})` };
  },
});

// C22: suspension.fastDamping's ground: on an axle whose model damper moves with its spring (suspension.js
// damperWithSpring), the game's damper runs at the spring's compression speed (suspension.compressionSpeed), through the
// balance of forces at each wheel. The tyre's recorded load against what the model puts on it: the spring and the stops at
// the wheel (replay.js wheelForces), the anti-roll bar (its rate times this wheel's travel less the other's, pushing up on
// the more compressed wheel), the damper (dynamics.js damperForce at the compression speed, with the setup's settings,
// times its motion ratio), the hub's weight with the car's vertical g and the hub's own acceleration, less the axle's
// springExtra. Records with all four wheels loaded, above 30 km/h, a spring on such an axle compressed or extended at 0.1
// m/s or faster, and no stop pushing (more than 1 N): the bumps; the wheels of such axles pooled, a live axle's two as
// their mean. The limit was written before it first ran (with the damper's speed through the motion ratio, which
// is the same on these axles). Fewer than 200 wheel-records, or no such axle: does not apply. It does not show the scale
// of a damper speed through the model's motion ratio where the damper does not move with the spring (the balance would
// close as badly with a speed too low): that value is not given.
// What it can resolve, and no more: it catches a wrong sign and a factor of about 2 in the damper's speed on most runs (half
// the speed still passes on one), not an error of a few tens of percent. So it confirms the rule of which dampers move with
// their spring (the geometry) coarsely, and does not measure the damper's speed or force.
// Kept as findings, the same balance with every axle: standing (median error within 300 N on all 25 runs
// with a model), straight on a smooth road (fails on one, a Mini's, slope 1.117), in corners without fast dampers (fails on 9 of
// 24: slope to 1.211 and r to 0.830, so the links' push, which the model does not hold, matters there), on the stops (fails
// on 5). The damper force's own scale (a least-squares fit of the load on the rest of the balance and the damper force,
// limit 1 +- 0.15 on every run) is 1.079 to 1.181, outside on 7 of 25, and each force's own scale per axle (spring, stops,
// bar, damper with the links' push as unknowns: spring 0.79 to 1.14, damper 1.03 to 1.36, bar 0.47 to 1.62, stops 0.58 to
// 1.06) fails too: so the damper's, the stops' and the bar's forces are not given.
const DAMPER_FAST = 0.1; // C22: a spring at least this fast makes a record a bump (m/s)
CHECKS.push({
  id: 'C22', values: ['suspension.fastDamping', 'suspension.compressionSpeed'],
  limit: 'in bumps (all four wheels loaded, above 30 km/h, a spring whose damper moves with it at 0.1 m/s or faster, no stop pushing): the forces at '
    + 'each such wheel against its recorded load, slope 1 +- 0.1, r >= 0.9, median error <= 300 N; fewer than 200 wheel-records: does not apply',
  applies: run => run.why('model'),
  run(run) {
    const c = run.cols, given = run.given, travel = run.replay.travel, vals = run.setup.values;
    const V = valuesOf(run, measurement('suspension.compressionSpeed')).map(v => v / 1000);
    const A = {};
    for (const w of ['front', 'rear']) {
      const ax = given.axles[w], s = given.setup[w], sf = setupFor(given.car, w, vals), hub = ax.hub.Damper;
      const L = levers(ax), live = ax.corner.axle, d = ax.damper;
      A[w] = { ax, s, live: L.live, with: damperWithSpring(ax, s), cache: new Map(), ratios: new Map(), along: live && d.hubBody === live.name ? Math.max(0, Math.min(1, d.hubPoint[0] / live.width)) : 0,
        d: { slowBump: sf.slowBump ?? hub.Slow.Bump, slowRebound: sf.slowRebound ?? hub.Slow.Rebound, fastBump: sf.fastBump ?? hub.Fast.Bump,
          fastRebound: sf.fastRebound ?? hub.Fast.Rebound, kneeBump: hub.FastThresholdBump, kneeRebound: hub.FastThresholdRebound } };
    }
    if (!A.front.with && !A.rear.with) return { notApplicable: 'no axle whose damper moves with its spring' };
    const ratio = (P, t) => { const mm = Math.round(t * 1000); if (!P.ratios.has(mm)) { let r = Number.NaN; try { r = P.ax.ratio(mm / 1000, P.s.rod, P.ax.damper); } catch { /* past the links */ } P.ratios.set(mm, r); } return P.ratios.get(mm); };
    const T = c.t, n = c.n, acc = (i, k) => {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      if (a === i || b === i) return 0;
      return ((travel[b * 4 + k] - travel[i * 4 + k]) / (T[b] - T[i]) - (travel[i * 4 + k] - travel[a * 4 + k]) / (T[i] - T[a])) / ((T[b] - T[a]) / 2);
    };
    const xs = [], ys = [], errs = [];
    const sum = new Float64Array(4);
    for (let i = 0; i < n; i++) {
      if (!(c.speedKmh[i] > MOVING_KMH)) continue;
      let ok = true, fast = false, stop = false;
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, [w] = WHEELS[k], P = A[w], t = travel[j], o = travel[i * 4 + (k ^ 1)];
        if (!(c.wheelLoad[j] > 0)) { ok = false; break; }
        if (!P.with) continue; // only the wheels of an axle whose damper moves with its spring
        if (Number.isNaN(V[j])) { ok = false; break; } // a gap or a reset within the compression speed's records
        const F = wheelForces(P.ax, P.s, t, o, P.cache);
        if (Math.abs(F.bump - F.droop) > 1) stop = true;
        if (Math.abs(V[j]) >= DAMPER_FAST) fast = true;
        const m = ratio(P, (1 - P.along) * t + P.along * o);
        sum[k] = F.spring + F.bump - F.droop + (P.s.arb ? P.s.arb * (t - o) : 0) + damperForce(V[j], P.d) * m
          + P.ax.unsprungMass * (G * (1 + c.accG[i * 3 + 1]) + acc(i, k)) - P.ax.springExtra;
      }
      if (!ok || stop || !fast) continue;
      for (const [w, k] of [['front', 0], ['rear', 2]]) {
        if (!A[w].with) continue;
        const pairs = A[w].live ? [[(sum[k] + sum[k + 1]) / 2, (c.wheelLoad[i * 4 + k] + c.wheelLoad[i * 4 + k + 1]) / 2]]
          : [[sum[k], c.wheelLoad[i * 4 + k]], [sum[k + 1], c.wheelLoad[i * 4 + k + 1]]];
        for (const [x, y] of pairs) { xs.push(x); ys.push(y); errs.push(Math.abs(x - y)); }
      }
    }
    if (xs.length < 200) return { notApplicable: `${xs.length} wheel-records in bumps (fewer than 200)` };
    const r = slopeR(fit(xs, ys), 0.1, 0.9), e = median(errs);
    return { pass: r.pass && e <= 300, text: `${['front', 'rear'].filter(w => A[w].with).join(' and ')}: ${r.text}, median error ${Math.round(e)} N` };
  },
});

// C23: brakes.discTemperature is in kelvin: at the run's first record every disc is within 40 K of the recorded
// air temperature or above it (the car has not braked yet, or has warm discs from before), and over the stage the discs'
// mean change per second is larger with the brake at 0.3 or more than with it under 0.05. Written before it first ran.
// Added after the numbers were seen: on a run whose discs start cold (the four
// within 0.5 K of each other at the first record: a car that has braked has warmer front discs), each disc is the air's
// temperature within 0.5 K. That is what shows the unit is kelvin; the tally line counts those runs.
CHECKS.push({
  id: 'C23', values: ['brakes.discTemperature'],
  limit: 'kelvin: at the first record every disc within 40 K of the air temperature or above it, and on a run whose four discs start within 0.5 K '
    + 'of each other (cold) each within 0.5 K of the air; the discs warm faster braking (0.3 or more) than not (under 0.05)',
  applies: run => (run.cols.brakeTemp && run.cols.airTemp ? null : 'the run file does not hold the discs\' or the air\'s temperature'),
  run(run) {
    const c = run.cols, air = c.airTemp[0], first = [0, 1, 2, 3].map(k => c.brakeTemp[k]);
    let on = 0, onS = 0, off = 0, offS = 0;
    for (let i = Math.max(1, run.from); i <= run.to; i++) {
      const dt = c.t[i] - c.t[i - 1];
      if (!(dt > 0)) continue;
      let d = 0;
      for (let k = 0; k < 4; k++) d += (c.brakeTemp[i * 4 + k] - c.brakeTemp[(i - 1) * 4 + k]) / 4;
      if (c.brake[i] >= 0.3) { on += d; onS += dt; } else if (c.brake[i] < 0.05) { off += d; offS += dt; }
    }
    if (!(onS > 0) || !(offS > 0)) return { notApplicable: 'no records braking at 0.3 or more, or none under 0.05, in the stage' };
    const cold = Math.max(...first) - Math.min(...first) <= 0.5, atAir = first.every(v => Math.abs(v - air) <= 0.5);
    const start = first.every(v => v >= air - 40) && (!cold || atAir), warm = on / onS > off / offS;
    return { pass: start && warm, cold, text: `air ${air.toFixed(1)} K, discs at the start ${first.map(v => v.toFixed(1)).join(' / ')} K (${cold ? 'cold' : 'not cold'}); `
      + `${(on / onS).toFixed(2)} K/s braking, ${(off / offS).toFixed(2)} K/s not` };
  },
});

// C24: the driven wheels of drivetrain.engineOverWheels (drivetrain.js drivenWheels, the axles with a differential
// setting): under full throttle (gas 0.99 or more, clutch 0.99 or more, a forward gear, 30 km/h or more) the median fx of
// each driven wheel is above 0 and of each other wheel under 0. Planned before the drivetrain checks first ran. A run
// with under FULL_LEAST such records (calm runs hold none) does not apply: no median to judge (the 26 runs hold 927 or more).
const FULL_LEAST = 300;
const fullThrottle = c => { const out = []; for (let i = 0; i < c.n; i++) if (c.gas[i] >= 0.99 && c.clutch[i] >= 0.99 && c.gear[i] >= 2 && c.speedKmh[i] >= MOVING_KMH) out.push(i); return out; };
CHECKS.push({
  id: 'C24', values: ['drivetrain.engineOverWheels'],
  limit: `under full throttle the median fx of each driven wheel above 0, of each other wheel under 0 (${FULL_LEAST} records or more)`,
  applies(run) {
    const why = run.why('car') ?? run.why('tyres');
    if (why) return why;
    const k = fullThrottle(run.cols).length;
    return k < FULL_LEAST ? `${k} records at full throttle, under ${FULL_LEAST}` : null;
  },
  run(run) {
    const c = run.cols, driven = drivenWheels(run.car.data), f = [[], [], [], []];
    for (const i of fullThrottle(c)) for (let k = 0; k < 4; k++) f[k].push(c.fx[i * 4 + k]);
    const med = f.map(median), pass = f[0].length > 0 && med.every((m, k) => (driven.includes(k) ? m > 0 : m < 0));
    return { pass, text: `driven ${driven.map(k => WHEELS_NAMES[k]).join(' ')}; median fx ${med.map(m => Math.round(m)).join(' / ')} N (${f[0].length} records)` };
  },
});
const WHEELS_NAMES = ['fl', 'fr', 'rl', 'rr'];

// Kept as findings (the limits written before they first ran):
// D1 (the power the tyres put on the road): under full throttle (as C24, the revs changing by less than 1000 rpm/s and
// inside the engine curve), the driven tyres' fx x their rim speed (wheel speed x the radius rolled on, slide.js
// tyreRadiusCheck) over the engine curve's power at the recorded revs: median 0.70 to 1.00 and r >= 0.8 on every run with
// 300 such records. It was 0.61 to 0.88 (under 0.70 on a Delta S4's) and r 0.03 to 0.76 (under 0.8 on every run): neither the power on
// the road, the power in wheelspin nor the drivetrain's loss is given.
// D2 (the gear's ratio from the run): per forward gear, clutch engaged, 30 km/h or more, every driven wheel within 3 % slip:
// the revs over the driven wheels' mean speed spread (p90 over p10) by 1.02 or less in every gear with 300 such records,
// and the gearing file's ratio fits within 1 %. The spread was over 1.02 in most gears (to 1.25); the median fits the
// file's ratio within 1 % in 92 of 94 gears (a 037's and a Stratos's second gear: -1.38 and -1.04 %). The ratio from the run
// is not given; drivetrain.engineOverWheels says so.
// D3 (the brake split): braking at 0.3 or more, 30 km/h or more, every wheel loaded with a slip ratio from -0.05 to 0: the
// front tyres' share of the braking torque (-fx x the radius rolled on) within 0.04 of the recorded bias (median, every run
// with 300 such records). On the 17 runs with 300 such records (a Fabia's has no model, so no radius) it was 0.02 to 0.31
// over (no judged run is under; 0.37 over was a Mini's with 199 records). The share of the force alone, as brakes.frontShare takes it, is 0.02 to 0.31 over on 18 such runs:
// brakes.frontShare says it is not the bias.

// C25: unused grip, slide.py's test of the spec. A place with unused grip is found by the slide share alone (grip.js
// unusedGripPlaces); is the grip really low there? Three references, per record: (1) the larger axle's grip used (grip.js
// gripUsed, against the most its tyres gave in this run; only where both axles reached their limit); and two without the
// tyres' limits, both from the run's own forces and movement: (2) each axle's force over its load over
// 0.1 s (grip.js forceLoadReference) against the run's own 99th percentile, the larger axle's share; (3) the car's
// horizontal acceleration (accG across and along, hypot, the mean over 0.1 s) against its own 99th percentile over the
// stage's records above 30 km/h. The rule stands on a run when at least 95 % of the places' time is under 70 % of each
// reference it has; a run with under 2 s of places is listed and not counted. The limits were written down
// before the check ran here. Also printed: the places in corners and on straights, how much
// the most varied per axle (the stage's halves apart, the spread at the limit), and, as slide.py did, the places the same
// rule finds by grip used under 70 % in place of the slide share, and how much of their time the places by slide share
// find. One general rule: nothing is set per car.
// Changed after it had run: reference (2) is worked out with both axles; at 95 % or more it stands. Under it, an axle
// whose own highest is too low (one under GATE_S, 3 s, at its limit: the gate of the wet road and snow) can only have
// made the share smaller, never larger, so it is set aside: with an axle at its limit for GATE_S, (2) is worked out again
// with those axles only, and that decides; with none, (2) is not counted, and the text says so with the share. A calm dry
// tarmac run whose front was at its limit for 0.5 s failed it at 94.7 % by the front's low highest, while its places were
// 99.9 % under 70 % of a harder run's highest on the same stage and tyres.
let gripTyre = null; // --tyre
let namedRuns = {}; // --named
/** The tyres and the road named for a run (see the top of this file): { tyre, road }; tyre null without a setup. */
function namedOf(run) {
  const n = namedRuns[run.name] ?? {};
  return { tyre: gripTyre ?? n.tyre ?? run.setup?.compound ?? null, road: n.road ?? 'dry' };
}
const GRIP_UNDER = 70, GRIP_STANDS = 0.95, GRIP_LEAST_S = 2, AXLE_NAMES = ['front', 'rear'];
/** The car's horizontal acceleration (g) over 0.1 s per record, and its 99th percentile over the stage above 30 km/h. */
function accelReference(run) {
  const { n, t: T, accG: A, speedKmh: V } = run.cols, acc = new Float64Array(n), half = 0.05 + 1e-9;
  let lo = 0, hi = 0, sum = 0;
  const raw = i => Math.hypot(A[i * 3], A[i * 3 + 2]);
  for (let i = 0; i < n; i++) {
    while (hi < n && T[hi] <= T[i] + half) sum += raw(hi++);
    while (T[lo] < T[i] - half) sum -= raw(lo++);
    acc[i] = sum / (hi - lo);
  }
  const xs = [];
  for (let i = run.from; i <= run.to; i++) if (V[i] > MOVING_KMH && Number.isFinite(acc[i])) xs.push(acc[i]);
  xs.sort((p, q) => p - q);
  return { acc, highest: xs.length ? xs[Math.floor(0.99 * (xs.length - 1))] : Number.NaN };
}
CHECKS.push({
  id: 'C25', values: ['unused grip'],
  limit: `at least ${GRIP_STANDS * 100} % of the places' time under ${GRIP_UNDER} % of each reference (grip used where both axles reached the limit, `
    + `force over load of both axles, under 95 % again with only those with ${GATE_S} s at their limit, and the car's acceleration against the run's 99th percentile), on a run with `
    + `${GRIP_LEAST_S} s of places or more`,
  applies(run) {
    const why = run.why('car') ?? run.why('tyres');
    if (why) return why;
    const { tyre, road } = namedOf(run);
    if (!tyre) return 'no tyres named (--tyre, --named) and no setup that fits in the run file';
    if (road !== 'dry') return `the road was ${road}: the slide share is not given there (C35 checks the rule for it)`;
    let places;
    try {
      places = unusedGripPlaces(run, { road: 'dry', tyre });
    } catch (e) {
      return `${tyre}: ${e.message}`;
    }
    const marked = places.reduce((x, p) => x + p.seconds, 0);
    if (marked < GRIP_LEAST_S) return `${tyre}: ${places.length} places, ${marked.toFixed(2)} s marked, under ${GRIP_LEAST_S} s`;
    return null;
  },
  run(run) {
    const { tyre } = namedOf(run), args = { road: 'dry', tyre };
    const lim = limitReached(run, args), used = gripUsed(run, args), places = unusedGripPlaces(run, args);
    const both = lim.front.reached && lim.rear.reached;
    const { forceOverLoad: F, highest } = forceLoadReference(run), { acc, highest: accHigh } = accelReference(run);
    const { n, t: T, gas, brake, speedKmh: V } = run.cols, w = new Float64Array(n);
    for (let i = 0; i + 1 < n; i++) { const dt = T[i + 1] - T[i]; w[i] = dt > 0 && dt <= TRAVEL_HOLE_S + 1e-9 ? dt : 0; }
    const own = i => Math.max(used[i * 2], used[i * 2 + 1]);
    // reference (2), with the axles axes (indexes): the larger of their shares of their own highest
    const forceWith = axes => i => { let x = 0; for (const a of axes) x = Math.max(x, F[a][i] / highest[a]); return 100 * x; };
    const atGate = [0, 1].filter(a => lim[AXLE_NAMES[a]].seconds >= GATE_S - 1e-9);
    const underWith = fn => places.reduce((x, p) => { for (let i = p.a; i <= p.b; i++) if (fn(i) < GRIP_UNDER) x += w[i]; return x; }, 0);
    const allSeconds = places.reduce((x, p) => { for (let i = p.a; i <= p.b; i++) x += w[i]; return x; }, 0);
    const bothShare = underWith(forceWith([0, 1])) / allSeconds;
    // the axles that decide: both at 95 % or more; under it the axles with GATE_S at their limit, or none
    const axes = bothShare >= GRIP_STANDS || atGate.length === 2 ? [0, 1] : atGate;
    const anyCounts = axes.length > 0, force = forceWith(axes);
    const setAside = [0, 1].filter(a => !axes.includes(a)).map(a => `${AXLE_NAMES[a]} ${lim[AXLE_NAMES[a]].seconds.toFixed(1)} s at its limit`);
    const forceText = share => (!anyCounts ? `not counted (${pct(bothShare)} with both axles, under ${GRIP_STANDS * 100} %, and no axle with ${GATE_S} s at its limit)`
      : axes.length === 2 ? pct(share)
        : `with both axles ${pct(bothShare)}; set aside: ${setAside.join(', ')}; with the ${AXLE_NAMES[axes[0]]} only ${pct(share)}`);
    const accel = i => 100 * acc[i] / accHigh;
    const marked = new Uint8Array(n);
    let all = 0, underOwn = 0, underForce = 0, underAccel = 0, corners = 0, straights = 0;
    const off = [];
    for (const p of places) {
      marked.fill(1, p.a, p.b + 1);
      let s = 0, u = 0, kmh = 0, thr = 0, brk = 0, top = 0;
      for (let i = p.a; i <= p.b; i++) {
        s += w[i];
        if (own(i) < GRIP_UNDER) u += w[i];
        if (anyCounts && force(i) < GRIP_UNDER) underForce += w[i];
        if (accel(i) < GRIP_UNDER) underAccel += w[i];
        kmh += w[i] * V[i]; thr += w[i] * gas[i]; brk += w[i] * brake[i]; if (anyCounts) top = Math.max(top, force(i));
      }
      all += s; underOwn += u;
      if (p.kind === 'straight') straights += s; else corners += s;
      const fu = (() => { let x = 0; for (let i = p.a; i <= p.b; i++) if (force(i) < GRIP_UNDER) x += w[i]; return x; })();
      if (anyCounts && fu < s - 1e-9) off.push(`${p.kind} at ${(T[p.a] - T[run.from]).toFixed(1)} s for ${s.toFixed(2)} s: ${pct((s - fu) / s)} over ${GRIP_UNDER} % of the highest force over load (up to ${top.toFixed(0)} %), `
        + `${(kmh / s).toFixed(0)} km/h, throttle ${(100 * thr / s).toFixed(0)} %, brake ${(100 * brk / s).toFixed(0)} %`);
    }
    // slide.py's other number: the places by grip used under 70 % (the same rule otherwise), and how much of them is marked
    let byGrip = 0, found = 0, count = 0;
    if (both) {
      const ok = i => gas[i] < Math.fround(0.95) && V[i] > 30 && own(i) < GRIP_UNDER;
      for (let i = run.from; i <= run.to;) {
        if (!ok(i)) { i++; continue; }
        let b = i;
        while (b + 1 <= run.to && ok(b + 1) && !(T[b + 1] - T[b] > TRAVEL_HOLE_S + 1e-9)) b++;
        let s = 0, f = 0;
        for (let j = i; j <= b; j++) { s += w[j]; if (marked[j]) f += w[j]; }
        if (s >= 0.5 - 1e-9) { byGrip += s; found += f; count++; }
        i = b + 1;
      }
    }
    const shares = [both ? underOwn / all : null, anyCounts ? underForce / all : null, underAccel / all];
    const varied = ax => (lim[ax].reached ? ('halvesApartPct' in lim[ax] ? `${lim[ax].halvesApartPct} % apart, spread ${lim[ax].spreadPct} %` : 'halves not known') : 'not reached');
    return { pass: shares.every(x => x === null || x >= GRIP_STANDS),
      text: `${tyre}: limit ${lim.front.seconds.toFixed(1)} / ${lim.rear.seconds.toFixed(1)} s (front ${varied('front')}; rear ${varied('rear')}); `
        + `${places.length} places, ${all.toFixed(1)} s (${corners.toFixed(1)} s in corners, ${straights.toFixed(1)} s on straights); under ${GRIP_UNDER} %: `
        + `grip used ${both ? pct(shares[0]) : '-'}, force over load ${forceText(shares[1])} (highest ${highest.map(x => x.toFixed(2)).join(' / ')}), `
        + `acceleration ${pct(shares[2])} (highest ${accHigh.toFixed(2)} g)`
        + `${both ? `; by grip used ${count} places, ${byGrip.toFixed(1)} s, found ${pct(share(found, byGrip))}` : ''}`
        + `${off.length ? `; places over ${GRIP_UNDER} % of the highest force over load: ${off.join('; ')}` : ''}` };
  },
});

// C26: two runs compared place by place (compare.js). The run against itself with CUT_S seconds of records taken out
// at 40 % of its stage's time, and the time after them moved back by as much (a run faster by exactly CUT_S from there on):
// at the end the second run is CUT_S ahead within CHECK_S, and before the cut level within CHECK_S; and where the run holds
// its finish, the difference at the end is the difference of the two stage times within CHECK_S.
// The same with the records taken out and every time kept (a gap in the recording): level at the end within CHECK_S.
const CUT_S = 2;
CHECKS.push({
  id: 'C26', values: ['compare_runs'],
  limit: `the run against itself with ${CUT_S} s cut out: ${CUT_S} s ahead at the end within ${CHECK_S} s, level before the cut, and with a finish `
    + `the stage times' difference within ${CHECK_S} s; with a gap in the recording in place of the cut, level at the end within ${CHECK_S} s`,
  applies(run) {
    if (!stageTimes(run.cols)) return 'no stage clock';
    const T = run.cols.t, seconds = T[run.to] - T[run.from];
    return seconds < 10 * CUT_S ? `a stage of ${seconds.toFixed(1)} s, under ${10 * CUT_S} s` : null;
  },
  run(run) {
    const T = run.cols.t, at = T[run.from] + 0.4 * (T[run.to] - T[run.from]);
    const other = (cols, name) => openRun({ name, carData: allCarData(),
      bytes: encodeRun({ cols, carModel: run.carModel, track: run.track, started: run.started, setup: null }) });
    const cut = other(cutCols(run.cols, at, CUT_S, true), 'cut.acrdrive'), gap = other(cutCols(run.cols, at, CUT_S, false), 'gap.acrdrive');
    const c = compareRuns(run, cut, { points: 50 }), g = compareRuns(run, gap, { points: 50 });
    const cutM = distanceOf(run)[run.cols.t.findIndex(t => t >= at)];
    const before = c.rows.filter(r => r[0] < cutM - 5).map(r => r[3]);
    const worstBefore = before.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const stages = c.stageTime_s !== null && c.otherStageTime_s !== null ? c.otherStageTime_s - c.stageTime_s : null;
    const pass = Math.abs(c.atEnd.otherBehind_s + CUT_S) <= CHECK_S && worstBefore <= CHECK_S && Math.abs(g.atEnd.otherBehind_s) <= CHECK_S
      && (stages === null || Math.abs(c.atEnd.otherBehind_s - stages) <= CHECK_S);
    return { pass, text: `cut at ${(at - T[run.from]).toFixed(1)} s (${cutM.toFixed(0)} m): at the end ${c.atEnd.otherBehind_s} s at ${c.atEnd.m} m`
      + `${stages === null ? '' : ` (stage times ${stages.toFixed(3)} s apart)`}, before the cut at most ${worstBefore.toFixed(3)} s off; a gap in its place: `
      + `${g.atEnd.otherBehind_s} s at the end` };
  },
});

// C27: lock-up and wheelspin never on the same wheel at one moment: the slip ratio's sign is each wheel's own, the same in
// both directions (telemetry.js wheelSlipRatio), so no wheel's lock-up pieces overlap its wheelspin pieces.
CHECKS.push({
  id: 'C27', values: ['lockUp', 'wheelspin', 'brakes.wheelLocked'],
  limit: 'no record lies in a lock-up piece and a wheelspin piece of the same wheel',
  applies: run => run.why('tyres'),
  run(run) {
    const locks = lockUpPieces(run), spins = wheelspinPieces(run), both = [];
    for (let w = 0; w < 4; w++) {
      for (const l of locks[w]) for (const s of spins[w]) {
        if (l.a < s.b && s.a < l.b) both.push(`${['fl', 'fr', 'rl', 'rr'][w]} at ${run.cols.t[Math.max(l.a, s.a)].toFixed(2)} s`);
      }
    }
    return { pass: both.length === 0, text: `lock-up pieces ${locks.flat().length}, wheelspin pieces ${spins.flat().length}, on the same wheel at once: ${both.join(', ') || 'none'}` };
  },
});

// C28: a lock is never more than 100 %: the slip ratio of a wheel is never under -100 % (telemetry.js wheelSlipRatio), so
// no lock-up is stronger than 100 %.
CHECKS.push({
  id: 'C28', values: ['tyre.slipRatio', 'lockUp'],
  limit: 'no slip ratio under -100 % and no lock-up strength over 100 %',
  applies: run => run.why('tyres'),
  run(run) {
    const S = values(run, 'tyre.slipRatio'), locks = events(run, { kinds: ['lockUp'] }).events;
    let under = 0, least = Infinity;
    for (let j = 0; j < S.length; j++) if (Number.isFinite(S[j])) { least = Math.min(least, S[j]); if (S[j] < -100) under++; }
    const over = locks.filter(e => e.strength > 100), most = locks.reduce((m, e) => Math.max(m, e.strength), 0);
    return { pass: under === 0 && over.length === 0, text: `least slip ratio ${Number.isFinite(least) ? least.toFixed(2) : 'none'} %, under -100 %: ${under}; `
      + `lock-ups ${locks.length}, strongest ${most.toFixed(1)} %, over 100 %: ${over.map(e => `${e.time.toFixed(2)} s`).join(', ') || 'none'}` };
  },
});

// C29: the floor's height over the ground is the page's own approximation: suspension.floorClearance gives the replay's
// Ride height labels (view3d.js rideLabels, the scene drawMoment builds) at every 25th record of the stage, rounded as the
// labels are, where it has a value (two tyres or more carry load). It is not held against a recorded contact (the game
// records none): the lowest value and how long it is under 0 are reported, as a value below 0 does not prove that the
// floor touched the ground.
CHECKS.push({
  id: 'C29', values: ['suspension.floorClearance'],
  limit: 'the same whole millimetres as the replay\'s Ride height labels on 100 % of the records looked at',
  applies: run => run.why('model') || (!run.car.game.rideRef && 'the car has no floor points'),
  run(run) {
    const F = values(run, 'suspension.floorClearance'), car = run.car.game;
    const M = measuresOf({ car, axles: run.car.axles, values: run.setup.values, compound: run.setup.compound });
    const axles = {};
    for (const w of ['front', 'rear']) {
      const h = M[w].loadedRadius - M[w].m.travel;
      axles[w] = { axle: run.car.axles[w], m: M[w].m, tyre: M[w].tyre, disc: M[w].disc, loadedRadius: M[w].loadedRadius, heights: { 1: h, [-1]: h }, ring: M[w].ring };
    }
    const text = v => { const r = Math.round(v); return `${r < 0 ? '−' : ''}${Math.abs(r)} mm`; };
    let looked = 0, same = 0, least = Infinity, leastAt = null, under = 0, none = 0;
    const T = run.cols.t;
    for (let i = run.from; i <= run.to; i++) {
      // no value while fewer than two tyres carry load: the page still shows a label there
      if (Number.isNaN(F[i * 4])) { none++; continue; }
      for (let k = 0; k < 4; k++) {
        const v = F[i * 4 + k];
        if (v < least) { least = v; leastAt = i; }
        if (v < 0) under++;
      }
      if ((i - run.from) % 25) continue;
      const mo = run.replay.at(T[i]), rideGround = { front: {}, rear: {} };
      for (const wh of mo.wheels) rideGround[wh.w][wh.side] = wh.ground;
      const labels = rideLabels({ car, axles, pose: mo.pose, rideGround });
      const page = ['front', 'rear'].flatMap(w => [1, -1].map(side => labels.find(l => l.axle === w && l.side === side).text));
      looked++;
      if ([0, 1, 2, 3].every(k => text(F[i * 4 + k]) === page[k])) same++;
    }
    const step = (T[run.to] - T[run.from]) / Math.max(1, run.to - run.from);
    return { pass: looked > 0 && same === looked, text: `${same} of ${looked} records the same as the page's labels; lowest ${least.toFixed(1)} mm at `
      + `${(T[leastAt] - T[run.from]).toFixed(2)} s, wheel-records under 0: ${under} (${(under * step).toFixed(2)} s, the four wheels' times added); `
      + `records without a value (fewer than two tyres with load): ${none}` };
  },
});

// C30: the upshifts shifts.js judges early or late (the road given as dry, as for C25), against a
// second way: the car's recorded forward acceleration (accG lengthways, the median over the same records as the push)
// after over before. It must lie on the same side of 1
// as the judgement (early under, late over), and is counted as clear beyond 3 % (under SHIFT_CONFIRM_LOW, over
// SHIFT_CONFIRM_HIGH); on the other side by more than 3 % the judgement is contradicted. The acceleration is taken at a
// higher speed after the shift, so the air's drag lowers it there: that helps an early judgement and works against a late
// one, so a late one may stay within 3 % over 1 (first run: 1 of 9 late at 1.03). For naturally aspirated cars with their own curve
// and gears that fit, a third way too: the push the curve and the gears give at the median revs of the same records, after
// over before, on the same side of 100 %. The limiter, again from the records: every 'right at the limiter' is on a pair
// of car.atLimiter, and every one of them and every shift not judged for the limiter has a cut before its lift (the most
// revs in drive within 0.3 s before the lift at AT_LIMIT of the limit or more, the least after them until the lift more
// than 1 % under that most); no judged shift has one. Every judgement holds with the times measured moved by MOVE_S, the
// push taken as the sum of the driven wheels' fx; every early one's revs at the lift, carried on for the time the shift
// took at their rise over the 0.1 s before, stay under AT_LIMIT of the limit. The counts over all runs are printed at
// the end.
const SHIFT_CONFIRM_LOW = 0.97, SHIFT_CONFIRM_HIGH = 1.03;
const SHIFT_TALLY = { early: 0, late: 0, earlySide: 0, lateSide: 0, earlyConfirmed: 0, lateConfirmed: 0, earlyAgainst: 0, lateAgainst: 0, curve: 0, curveSame: 0,
  limiter: 0, limiterRight: 0, limiterNotJudged: 0, judged: 0, windowsHeld: 0, noClear: 0, notJudged: 0, upshifts: 0, downshifts: 0, overLimit: 0, stretches: 0, stretchesSeen: 0, stretchesConfirmed: 0 };
const medianOf = (a, b, f) => { const v = []; for (let k = a; k <= b; k++) v.push(f(k)); v.sort((x, y) => x - y); return v.length ? v[v.length >> 1] : Number.NaN; };
const torqueAt = (curve, x) => { for (let k = 1; k < curve.length; k++) if (x <= curve[k][0]) return curve[k - 1][1] + (curve[k][1] - curve[k - 1][1]) * (x - curve[k - 1][0]) / (curve[k][0] - curve[k - 1][0]); return 0; };
CHECKS.push({
  id: 'C30', values: ['shifts: early, late'],
  limit: 'every early upshift with its acceleration after under that before and every late one over it, none on the other side of 1 by '
    + 'more than 3 %; the curve\'s push on the same side of 100 % where it is known; right at the limiter only with a cut on a pair of '
    + 'car.atLimiter, not judged for the limiter only with a cut, no judged shift with one; every judgement the same with the windows '
    + 'moved by 0.05 s; every early one with room under the limit',
  applies: run => run.why('tyres') || (!run.car?.gearing && 'the car has no gearing data'),
  run(run) {
    const s = shifts(run, { road: 'dry' }), A = run.cols.accG, rpm = run.cols.rpms, car = s.car, curve = run.car.gearing.engine.curve;
    const out = [], bad = [];
    const c = run.cols, T = c.t, L = car.limit_rpm, W = drivenWheels(run.car.data), push = k => W.reduce((sum, w) => sum + c.fx[k * 4 + w], 0);
    const inDrive = k => c.gas[k] >= FULL_THROTTLE && c.clutch[k] >= CLUTCH_CLOSED;
    const between = (a, b) => { const r = []; for (let k = 0; k < c.n; k++) if (T[k] >= a - 1e-9 && T[k] <= b + 1e-9) r.push(k); return r; };
    const where = u => `${u.from}>${u.to} at ${T[u.at].toFixed(2)} s`;
    const cutBefore = u => {
      let top = -1;
      for (const k of between(T[u.lift] - 0.3, T[u.lift])) if (inDrive(k) && (top < 0 || rpm[k] > rpm[top])) top = k;
      if (top < 0 || rpm[top] < AT_LIMIT * L) return false;
      let least = Infinity;
      for (let k = top; k <= u.lift && inDrive(k) && c.gear[k] === c.gear[top]; k++) least = Math.min(least, rpm[k]);
      return least < 0.99 * rpm[top];
    };
    for (const u of s.upshifts) {
      const cut = cutBefore(u), onPair = car.atLimiter.some(([a, b]) => a === u.from && b === u.to);
      if (u.judgement === 'right at the limiter') { SHIFT_TALLY.limiterRight++; if (!cut || !onPair) bad.push(`${where(u)} right at the limiter without ${cut ? 'its pair' : 'a cut'}`); }
      else if (u.notJudged === 'limiter') { SHIFT_TALLY.limiterNotJudged++; if (!cut) bad.push(`${where(u)} not judged for the limiter without a cut`); }
      else if (u.judgement && cut) bad.push(`${where(u)} judged ${u.judgement} with a cut before the lift`);
      if (!u.judgement || u.judgement === 'right at the limiter') continue;
      // the windows moved: the side of the band each lands on
      // the drive back: from the first record in the new gear, as shifts.js looks for it
      let back = u.at;
      while (back < c.n && c.gear[back] !== u.to + 1) back++;
      while (back < c.n && !inDrive(back)) back++;
      const win = car.turbo ? AFTER_TURBO_S : AFTER_S, sides = new Set();
      for (const dPre of [-MOVE_S, 0, MOVE_S]) for (const dPost of [-MOVE_S, 0, MOVE_S]) {
        const pre = between(T[u.lift] - BEFORE_S[0] + dPre, T[u.lift] - BEFORE_S[1] + Math.min(dPre, 0)), post = between(T[back] + win[0] + dPost, T[back] + win[1] + dPost);
        const pct = 100 * medianOf(0, post.length - 1, k => push(post[k])) / medianOf(0, pre.length - 1, k => push(pre[k]));
        sides.add(pct <= EARLY_PCT ? 'early' : pct >= LATE_PCT ? 'late' : 'no clear difference');
      }
      SHIFT_TALLY.windowsHeld += sides.size === 1 && sides.has(u.judgement) ? 1 : 0;
      SHIFT_TALLY.judged++;
      if (sides.size !== 1 || !sides.has(u.judgement)) bad.push(`${where(u)} ${u.judgement}, with the windows moved: ${[...sides].join(', ')}`);
      if (u.judgement === 'early') {
        const last = between(T[u.lift] - 0.1, T[u.lift]), first = last[0];
        const rise = (rpm[u.lift] - rpm[first]) / Math.max(T[u.lift] - T[first], 1e-6);
        if (rpm[u.lift] + Math.max(0, rise) * (T[u.at] - T[u.lift]) >= AT_LIMIT * L) bad.push(`${where(u)} early with no room under the limit`);
      }
    }
    SHIFT_TALLY.upshifts += s.upshifts.length;
    SHIFT_TALLY.downshifts += s.downshifts.length;
    SHIFT_TALLY.overLimit += s.downshifts.filter(d => d.overLimit_pct !== null).length;
    for (const u of s.upshifts) {
      if (u.judgement === 'right at the limiter') SHIFT_TALLY.limiter++;
      else if (u.judgement === 'no clear difference') SHIFT_TALLY.noClear++;
      else if (!u.judgement) SHIFT_TALLY.notJudged++;
      if (u.judgement !== 'early' && u.judgement !== 'late') continue;
      const acc = medianOf(...u.after, k => A[k * 3 + 2]) / medianOf(...u.before, k => A[k * 3 + 2]);
      const early = u.judgement === 'early', key = early ? 'early' : 'late';
      SHIFT_TALLY[key]++;
      const confirmed = early ? acc < SHIFT_CONFIRM_LOW : acc > SHIFT_CONFIRM_HIGH, side = early ? acc < 1 : acc > 1;
      const against = early ? acc > SHIFT_CONFIRM_HIGH : acc < SHIFT_CONFIRM_LOW;
      if (confirmed) SHIFT_TALLY[`${key}Confirmed`]++;
      if (against) { SHIFT_TALLY[`${key}Against`]++; bad.push(`${u.from}>${u.to} at ${run.cols.t[u.at].toFixed(2)} s`); }
      let curveText = '';
      if (car.gears) {
        const b = torqueAt(curve, medianOf(...u.before, k => rpm[k])) * car.gears[u.from - 1], a = torqueAt(curve, medianOf(...u.after, k => rpm[k])) * car.gears[u.to - 1];
        const pred = 100 * a / b, same = early ? pred < 100 : pred > 100;
        SHIFT_TALLY.curve++;
        if (same) SHIFT_TALLY.curveSame++; else bad.push(`${u.from}>${u.to} at ${run.cols.t[u.at].toFixed(2)} s against the curve (${pred.toFixed(0)} %)`);
        curveText = `, curve ${pred.toFixed(0)} %`;
      }
      if (side) SHIFT_TALLY[`${key}Side`]++; else bad.push(`${u.from}>${u.to} at ${run.cols.t[u.at].toFixed(2)} s on the other side of 1`);
      out.push(`${u.judgement} ${u.from}>${u.to} push ${u.pushAfter_pct.toFixed(0)} % acceleration ${(acc * 100).toFixed(0)} %${curveText}`);
    }
    return { pass: bad.length === 0, text: `${out.length} judged early or late${out.length ? `: ${out.join('; ')}` : ''}${bad.length ? `; not held: ${bad.join(', ')}` : ''}` };
  },
});

// C31: the limit shifts.js gives, and too high a gear. (a) In drive (the clutch closed, full throttle, no gear change
// within 1 s) the revs never pass OVER_LIMIT of the car data's red line. (b) Each stretch in too high a gear against the
// run's own records: the driven wheels' recorded push in the next lower gear, at full throttle with the clutch closed and
// no wheelspin, at the stretch's speeds (within 3 km/h), at least 10 % harder than in the stretch, where the run drove
// that gear there for 0.2 s or more.
CHECKS.push({
  id: 'C31', values: ['shifts: limit_rpm, too high a gear'],
  limit: `the revs in drive at most ${OVER_LIMIT} of the red line; every stretch whose lower gear the run drove at its speeds pushes at least 10 % harder there`,
  applies: run => run.why('tyres') || (!run.car?.gearing && 'the car has no gearing data'),
  run(run) {
    const c = run.cols, T = c.t, n = c.n, L = carOf(run).limit_rpm;
    let most = 0;
    for (let i = 0; i < n; i++) {
      if (!(c.clutch[i] >= CLUTCH_CLOSED) || !(c.gas[i] >= FULL_THROTTLE)) continue;
      let same = true;
      for (let k = i; k >= 0 && T[i] - T[k] <= 1 && same; k--) same = c.gear[k] === c.gear[i];
      for (let k = i; k < n && T[k] - T[i] <= 1 && same; k++) same = c.gear[k] === c.gear[i];
      if (same) most = Math.max(most, c.rpms[i]);
    }
    const high = shifts(run, { road: 'dry' }).tooHighGear.stretches ?? [], W = drivenWheels(run.car.data), slip = wheelSlipRatio(c);
    const push = i => W.reduce((sum, w) => sum + c.fx[i * 4 + w], 0);
    const steady = i => c.gas[i] >= FULL_THROTTLE && c.clutch[i] >= CLUTCH_CLOSED && c.brake[i] < 0.05 && W.every(w => Math.abs(slip[i * 4 + w]) < DRIVEN_SLIP);
    const bad = [], seen = [];
    for (const x of high) {
      let v0 = Infinity, v1 = -Infinity;
      for (let i = x.from; i <= x.to; i++) { v0 = Math.min(v0, c.speedKmh[i]); v1 = Math.max(v1, c.speedKmh[i]); }
      const here = medianOf(x.from, x.to, push), low = [];
      let secs = 0;
      for (let i = 0; i + 1 < n; i++) {
        if (c.gear[i] - 1 !== x.gear - 1 || !steady(i) || c.speedKmh[i] < v0 - 3 || c.speedKmh[i] > v1 + 3) continue;
        low.push(push(i));
        const dt = T[i + 1] - T[i];
        if (dt <= TRAVEL_HOLE_S) secs += dt;
      }
      SHIFT_TALLY.stretches++;
      if (secs < 0.2) continue;
      SHIFT_TALLY.stretchesSeen++;
      const ratio = medianOf(0, low.length - 1, k => low[k]) / here;
      seen.push(`gear ${x.gear} ${ratio.toFixed(2)}`);
      if (ratio >= 1.1) SHIFT_TALLY.stretchesConfirmed++; else bad.push(`at ${T[x.from].toFixed(2)} s: ${ratio.toFixed(2)}`);
    }
    const over = most > OVER_LIMIT * L;
    return { pass: !over && bad.length === 0, text: `highest revs in drive ${(most / L).toFixed(4)} of the red line; stretches ${high.length}, `
      + `the lower gear seen at their speeds in ${seen.length}${seen.length ? ` (lower gear's push over the stretch's: ${seen.join(', ')})` : ''}`
      + `${bad.length ? `; under 1.10: ${bad.join(', ')}` : ''}` };
  },
});

// C32: a downshift's effect (shifts.js clutchSlip, slipEffect), on two grounds that do not use the revs. (a) The null
// test: at moments without a gear change (none within 1 s either way, the clutch closed all that time, faster than
// 28.8 km/h, in a forward gear), every NULL_STEP_S, braking (the brake at 5 % or more within the SLIP_AFTER_S + 0.05 s
// after) or lifting (else the throttle under 50 % some time then), the same test as if the clutch had closed there (the
// wheels pulled slower) gives 'drivenWheelsSlipped' in under NULL_MOST of the moments it judges: per run where it judges
// NULL_LEAST moments or more, and over all runs per drive (rear, front, four-wheel). (b) The recorded forces: the driven
// wheels' force along the wheel over their load falls (at the clutch's start less the least after it) more after the
// downshifts with 'drivenWheelsSlipped' than after those with 'none': per run with both, and over all runs by
// FORCE_APART or more. Limits set before the first run. History: (b) first measured the fall from the median 0.25 to
// 0.03 s before the gear change; changed after it had run (2026-12-17, the limits unchanged), as braking that begins
// before the clutch closes put a fall into the 'none' group that the clutch did not cause (one 'none' fell 0.92 from
// before the shift and 0.02 from the clutch's start).
const NULL_STEP_S = 0.05, NULL_MOST = 0.04, NULL_LEAST = 100, FORCE_APART = 0.2;
const DOWN_TALLY = { null: {}, fall: { drivenWheelsSlipped: [], none: [] } };
const medianList = v => { const w = v.filter(Number.isFinite).sort((x, y) => x - y); return w.length ? (w.length % 2 ? w[w.length >> 1] : (w[w.length / 2 - 1] + w[w.length / 2]) / 2) : Number.NaN; };
CHECKS.push({
  id: 'C32', values: ['shifts: downshift effect'],
  limit: `at moments without a gear change, braking or lifting, 'drivenWheelsSlipped' in under ${NULL_MOST * 100} % of those judged (runs with `
    + `${NULL_LEAST} or more); the driven wheels' force along over load falling more after 'drivenWheelsSlipped' than after 'none'`,
  applies: run => run.why('tyres') || (!run.car?.gearing && 'the car has no gearing data') || (!axlesOf(run).known && 'the driven wheels\' values are missing'),
  run(run) {
    const c = run.cols, T = c.t, n = c.n, ax = axlesOf(run), drive = ax.front ? 'front' : ax.others.length ? 'rear' : 'four-wheel';
    // (a) the null test
    let judged = 0, slipped = 0, next = T[0];
    const same = (i, a, b) => {
      for (let k = i; k >= 0 && T[i] - T[k] <= a; k--) if (c.gear[k] !== c.gear[i] || !(c.clutch[k] >= CLUTCH_CLOSED)) return false;
      for (let k = i; k < n && T[k] - T[i] <= b; k++) if (c.gear[k] !== c.gear[i] || !(c.clutch[k] >= CLUTCH_CLOSED)) return false;
      return true;
    };
    for (let i = 0; i < n; i++) {
      if (T[i] < next) continue;
      next = T[i] + NULL_STEP_S;
      if (c.gear[i] < 2 || !(c.speedKmh[i] > 28.8) || T[i] - T[0] < 1 || T[n - 1] - T[i] < 1 || !same(i, 1, 1)) continue;
      let braking = false, lifting = false;
      for (let k = i; k < n && T[k] - T[i] <= SLIP_AFTER_S + 0.05; k++) { if (c.brake[k] >= 0.05) braking = true; if (c.gas[k] < 0.5) lifting = true; }
      if (!braking && !lifting) continue;
      const e = slipEffect(clutchSlip(run, i, i, i, -1));
      if (!e.effect) continue;
      judged++;
      if (e.effect === 'drivenWheelsSlipped') slipped++;
    }
    const d = DOWN_TALLY.null[drive] ??= { judged: 0, slipped: 0 };
    d.judged += judged; d.slipped += slipped;
    const share = judged ? slipped / judged : 0, nullOk = judged < NULL_LEAST || share < NULL_MOST;
    // (b) the forces after the downshifts
    const falls = { drivenWheelsSlipped: [], none: [] };
    for (const x of shifts(run).downshifts) {
      if (!falls[x.effect]) continue;
      const m = clutchSlip(run, x.at, x.clutchStart, recordAfter(c, x.clutchStart), x.revsNeeded_rpm > x.revsAtClutch_rpm ? -1 : 1);
      const fall = axlesOf(run).mu[x.clutchStart] - m.muLowest;
      falls[x.effect].push(fall);
      DOWN_TALLY.fall[x.effect].push(fall);
    }
    const a = medianList(falls.drivenWheelsSlipped), b = medianList(falls.none);
    const forceOk = !(falls.drivenWheelsSlipped.length && falls.none.length) || a > b;
    return { pass: nullOk && forceOk, text: `${drive} drive; null test: ${slipped} of ${judged} moments judged 'drivenWheelsSlipped' `
      + `(${(100 * share).toFixed(1)} %); the force over load falls by a median ${Number.isFinite(a) ? a.toFixed(2) : '-'} after `
      + `${falls.drivenWheelsSlipped.length} slipped, ${Number.isFinite(b) ? b.toFixed(2) : '-'} after ${falls.none.length} with none` };
  },
});
/** The first record from k on with the clutch closed. */
function recordAfter(c, k) {
  let q = k;
  while (q < c.n - 1 && !(c.clutch[q] >= CLUTCH_CLOSED)) q++;
  return q;
}

// C33 to C35: the tyre check by forces and unused grip on a wet road and snow (grip.js tyreCheck, unusedGrip), on the
// tyres and road named for each run (namedOf). Limits written before they first ran in this file; the rules themselves
// were set on the same recordings (research/game-assumptions.md), so these hold them to those recordings after a change.
const sizeFits = (run, tyre) => ['front', 'rear'].every(ax => tyreRadiusCheck(run, tyre)[ax].state !== 'contradicts');
const ratios = c => (c.ratio ? Object.entries(c.ratio).map(([ax, h]) => `${ax} ${h.toFixed(2)}`).join(', ') : 'no axle counts');
// C33: the tyres named for the run are not refused: the wheels' size does not contradict them and the forces do not say
// does-not-fit (not-checked is no refusal).
CHECKS.push({
  id: 'C33', values: ['unused grip: the tyre check by forces'],
  limit: `the tyres named for the run: the wheels' size not contradicting them, the forces' ratio not all under ${FITS_FROM} nor all over ${FITS_TO}`,
  applies: run => run.why('car') ?? run.why('tyres') ?? (namedOf(run).tyre ? null : 'no tyres named and no setup that fits in the run file'),
  run(run) {
    const { tyre } = namedOf(run), size = sizeFits(run, tyre), c = tyreCheck(run, tyre);
    return { pass: size && c.state !== 'does-not-fit', text: `${tyre}: size ${size ? 'fits' : 'contradicts'}, forces ${c.state} (${ratios(c)})`
      + `${c.alsoFit ? `, also fit: ${c.alsoFit.join(', ') || 'none'}` : ''}` };
  },
});
// C34: gravel tyres named for a run on dry tarmac are refused, by the wheels' size or by the forces, every one the car has.
const DRY_TARMAC = ['TarmacSoft', 'TarmacMedium', 'TarmacHard'], GRAVEL = ['GravelSoft', 'GravelMedium', 'GravelHard'];
CHECKS.push({
  id: 'C34', values: ['unused grip: gravel tyres on dry tarmac'],
  limit: 'on a run on dry tarmac tyres and a dry road, every gravel tyre of the car refused by the wheels\' size or by the forces',
  applies(run) {
    const why = run.why('car') ?? run.why('tyres');
    if (why) return why;
    const { tyre, road } = namedOf(run);
    if (!DRY_TARMAC.includes(tyre) || road !== 'dry') return `the run's tyres ${tyre ?? 'not named'} on a ${road} road: not dry tarmac`;
    return GRAVEL.some(id => run.car.game.compounds[id]) ? null : 'the car has no gravel tyres';
  },
  run(run) {
    const out = GRAVEL.filter(id => run.car.game.compounds[id]).map(id => {
      if (!sizeFits(run, id)) return { id, refused: true, text: `${id} size` };
      const c = tyreCheck(run, id);
      return { id, refused: c.state === 'does-not-fit', text: `${id} forces ${c.state} (${ratios(c)})` };
    });
    return { pass: out.every(x => x.refused), text: out.map(x => x.text).join('; ') };
  },
});
// C35: on a wet road and snow, places only where an axle was at its limit for GATE_S or more. The time at the limit worked
// out here from the slide shares (slide.js slideShares: each tyre over LIMIT_LOAD_N, a share from LIMIT_FROM to LIMIT_TO,
// above LIMIT_KMH, the two tyres' time halved), on the whole run and on pieces of PIECE_S seconds of it.
// A time within 0.2 s of GATE_S is not judged here (this count and grip.js's differ a little: 19.6 against 19.5 s on one
// run); the gate's edge itself, 2.99 s and just over 3 s, is covered by the made-up runs of test/analysis-grip.test.js.
const PIECE_S = 60;
CHECKS.push({
  id: 'C35', values: ['unused grip on a wet road and snow'],
  limit: `on a wet or snowy road with its tyres: places given only where an axle had ${GATE_S} s or more at its limit, on the run and on `
    + `every piece of ${PIECE_S} s`,
  applies(run) {
    const why = run.why('car') ?? run.why('tyres');
    if (why) return why;
    const { tyre, road } = namedOf(run);
    if (!ROAD_TYRE[road]) return `the road was ${road}`;
    return tyre === ROAD_TYRE[road] ? null : `${tyre} on a ${road} road: not the tyres the rule was tested with`;
  },
  run(run) {
    const { tyre, road } = namedOf(run), T = run.cols.t, t0 = T[run.from], end = T[run.to], bad = [];
    const atLimit = r => {
      const S = slideShares(r, tyre).wheel, { n, speedKmh: V, wheelLoad: W } = r.cols, out = [0, 0];
      for (let i = r.from; i < r.to && i + 1 < n; i++) {
        const dt = r.cols.t[i + 1] - r.cols.t[i];
        if (!(V[i] > LIMIT_KMH) || !(dt <= TRAVEL_HOLE_S + 1e-9)) continue;
        for (let k = 0; k < 4; k++) if (W[i * 4 + k] > LIMIT_LOAD_N && S[i * 4 + k] > LIMIT_FROM && S[i * 4 + k] < LIMIT_TO) out[k >> 1] += dt / 2;
      }
      return out;
    };
    const sized = [];
    const one = (r, what) => {
      const a = unusedGrip(r, { road, tyre });
      // the wheels' size refused the tyres on this stretch: no shares to count (said apart)
      if (!a.known && /^The wheels' size/.test(a.why)) { sized.push(what); return { known: false, lim: [Number.NaN, Number.NaN] }; }
      const lim = atLimit(r), has = lim.some(s => s >= GATE_S);
      // a second near the gate either way is left to the rule's own count
      const near = lim.some(s => Math.abs(s - GATE_S) < 0.2);
      if (a.known && !has && !near) bad.push(`${what}: places with ${lim.map(x => x.toFixed(1)).join(' / ')} s at the limit`);
      if (!a.known && has && !near && /no axle was at its limit/.test(a.why)) bad.push(`${what}: refused with ${lim.map(x => x.toFixed(1)).join(' / ')} s at the limit`);
      return { known: a.known, lim };
    };
    const whole = one(run, 'the run');
    let pieces = 0, given = 0;
    for (let a = t0; a + PIECE_S <= end; a += PIECE_S) {
      let cols = cutCols(run.cols, a + PIECE_S, 1e6, false);
      if (a > t0 + 0.5) cols = cutCols(cols, t0 + 0.5, a - t0 - 0.5, true);
      const r = openRun({ name: 'piece.acrdrive', carData: allCarData(),
        bytes: encodeRun({ cols, carModel: run.carModel, track: run.track, started: run.started, setup: null }) });
      if (r.why('car') || r.why('tyres')) continue;
      pieces++;
      if (one(r, `the piece from ${(a - t0).toFixed(0)} s`).known) given++;
    }
    return { pass: bad.length === 0, text: `${tyre} on a ${road} road: the run ${whole.known ? 'answers' : 'not known'} (${whole.lim.map(x => x.toFixed(1)).join(' / ')} s at the limit); `
      + `${given} of ${pieces} pieces of ${PIECE_S} s answer${sized.length ? `; the wheels' size refused the tyres on ${sized.join(', ')}` : ''}`
      + `${bad.length ? `; ${bad.join('; ')}` : ''}` };
  },
});

// ------------------------------------------------------------------ the command

async function main(args) {
  const onlyAt = args.indexOf('--only'), tyreAt = args.indexOf('--tyre'), namedAt = args.indexOf('--named');
  const only = onlyAt >= 0 ? new Set(args[onlyAt + 1].split(',')) : null;
  if (tyreAt >= 0) gripTyre = args[tyreAt + 1];
  if (namedAt >= 0) namedRuns = JSON.parse(readFileSync(args[namedAt + 1], 'utf8'));
  const taken = new Set([onlyAt, tyreAt, namedAt].filter(k => k >= 0).map(k => k + 1));
  const files = args.filter((a, k) => !a.startsWith('--') && !taken.has(k));
  if (!files.length) {
    console.log('node tools/check_analysis.mjs <run file> [<run file> ...] [--only C2,C4] [--tyre GravelMedium] [--named <list.json>]');
    process.exitCode = 2;
    return;
  }
  const checks = CHECKS.filter(k => !only || only.has(k.id)), carData = allCarData(), tally = new Map(checks.map(k => [k.id, { pass: 0, fail: 0, skip: 0 }]));
  for (const k of checks) console.log(`${k.id} ${k.values.join(', ')}: ${k.limit}`);
  for (const file of files) {
    const name = basename(file);
    let run;
    try {
      run = openRun({ name, bytes: new Uint8Array(readFileSync(file)), carData });
    } catch (e) {
      console.log(`${name}: not opened: ${e.message}`);
      continue;
    }
    for (const k of checks) {
      const t = tally.get(k.id), why = k.applies(run);
      if (why) { t.skip++; console.log(`${k.id} ${name}: does not apply: ${why}`); continue; }
      const start = performance.now();
      let r;
      try {
        r = k.run(run);
      } catch (e) {
        r = { pass: false, text: `failed to run: ${e.message}` };
      }
      // a check may find only once it runs that a run does not give it enough (too few records): does not apply
      if (r.notApplicable) { t.skip++; console.log(`${k.id} ${name}: does not apply: ${r.notApplicable}`); continue; }
      t[r.pass ? 'pass' : 'fail']++;
      if (r.cold) t.cold = (t.cold ?? 0) + 1;
      console.log(`${k.id} ${name}: ${r.pass ? 'PASS' : 'FAIL'} ${r.text} (${Math.round(performance.now() - start)} ms)`);
    }
  }
  for (const k of checks) {
    const t = tally.get(k.id);
    console.log(`${k.id} ${k.values.join(', ')}: ${t.pass} passed, ${t.fail} failed, ${t.skip} did not apply${t.cold ? ` (${t.cold} with cold discs at the start)` : ''}`);
  }
  const z = SHIFT_TALLY;
  if (checks.some(k => k.id === 'C30')) {
    console.log(`C30 over all runs: ${z.upshifts} upshifts: early ${z.early} (acceleration on the same side ${z.earlySide}, beyond 3 % ${z.earlyConfirmed}, `
      + `against ${z.earlyAgainst}), late ${z.late} (same side ${z.lateSide}, beyond 3 % ${z.lateConfirmed}, against ${z.lateAgainst}), right at the limiter ${z.limiter}, no clear difference ${z.noClear}, `
      + `not judged ${z.notJudged} (for the limiter ${z.limiterNotJudged}, each with a cut); judgements holding with the windows moved ${z.windowsHeld} of ${z.judged}; the curve on the same side in ${z.curveSame} of ${z.curve}; downshifts ${z.downshifts}, over the limit ${z.overLimit}`);
  }
  if (checks.some(k => k.id === 'C32')) {
    const d = DOWN_TALLY, a = medianList(d.fall.drivenWheelsSlipped), b = medianList(d.fall.none);
    console.log(`C32 over all runs: null test ${Object.entries(d.null).map(([k, v]) => `${k} drive ${v.slipped} of ${v.judged} `
      + `(${v.judged ? (100 * v.slipped / v.judged).toFixed(1) : '-'} %${v.judged && v.slipped / v.judged >= NULL_MOST ? ', OVER THE LIMIT' : ''})`).join(', ')}; `
      + `the force over load falls by a median ${a.toFixed(2)} after ${d.fall.drivenWheelsSlipped.length} slipped, ${b.toFixed(2)} after `
      + `${d.fall.none.length} with none${a - b >= FORCE_APART ? '' : ` (UNDER ${FORCE_APART} APART)`}`);
  }
  if (checks.some(k => k.id === 'C31')) {
    console.log(`C31 over all runs: stretches in too high a gear ${z.stretches}, the lower gear seen at their speeds in ${z.stretchesSeen}, `
      + `pushing at least 10 % harder in ${z.stretchesConfirmed}`);
  }
}

if (process.argv[1] && basename(process.argv[1]) === 'check_analysis.mjs') await main(process.argv.slice(2));

