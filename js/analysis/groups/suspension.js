// Each wheel's suspension: the spring's compression as the game recorded it, and, worked out from it with the
// car's model for the setup driven (the replay's, replay.js), how far the wheel has moved, where its stops are, the
// spring's own force, the spring's compression speed and, as an approximation, the floor's height over the ground. Pure.
//
// How each was confirmed or checked on the 26 recorded runs (research/game-assumptions.md):
// - suspensionTravel: the spring's compression in metres (free length + adjuster ring - its length now), the same x as
//   derived.js Axle.forces; the replay derives the wheel's travel from it (replay.js), and its setup check fits the
//   setups that were driven at a standstill.
// - suspension.wheelTravel: the replay's travel (replay.js buildReplay: the wheel's height against the body, up
//   positive) less the travel at rest for this setup (Axle.staticTravel, the page's travel bar's mark at rest). Check
//   C5 holds it against the body's roll and pitch on every run with a model.
// - suspension.onBumpStop, bumpStopFull, onDroopStop, toBumpStop, toDroopStop: arithmetic on that travel against where
//   the car's data puts each stop's first touch (Axle.stopTravels; bumpFull at 70 % of the bump stop's length), with the
//   page's own rules (derived.js stopOn and bumpFullOn). Nobody confirmed where the game's stops really touch, and the
//   balance of forces on the stops does not close on every car (tools/check_analysis.mjs, B1 and B3). The bump stop is held, as on the
//   run's timeline (telemetry.js runMarks), against replay.js bumpStopTravel: on a live axle the axle's height where the
//   stop sits (the replay's travel bar reads the wheel's own travel there, and can differ); the droop stop against the
//   wheel's own travel.
// - suspension.springForce: derived.js springForce, the page's spring force without levers (page.js springOwnShown), at
//   the recorded compression with the setup's spring rate. Arithmetic on a recorded value and the setup.
// - suspension.wheelRate: the page's wheel rate during a run (page.js details' Stiffness cell): derived.js stiffnessAt on
//   the axle's stiffnessProfile for this setup (kept per axle and setup), at the wheel's travel; no value while a stop
//   touches (the rules of suspension.onBumpStop and onDroopStop, derived.js stopOn), as the stops' rubber, up to
//   541 kN/m on one recorded run, was not confirmed against the game.
// - suspension.compressionSpeed: the recorded compression's change over DAMPER_SPAN records each way, over
//   the time between them. Plain arithmetic. No value where those records hold a step longer than TRAVEL_HOLE_S or a reset
//   of the car (place.js: two pieces of path). The game records 333 times a second and its physics runs faster, so a
//   movement shorter than that is smoothed away.
// - suspension.fastDamping: the compression speed at or past the knee speed (while compressing the setup's Bump
//   Transition where the car has that setting, else the car data's FastThresholdBump; while extending Rebound Transition,
//   else FastThresholdRebound), only on an axle whose model's damper moves with its spring: the
//   damper's motion ratio over the spring's is 1 within DAMPER_WITH_SPRING over the whole travel (travelEnds), and on a
//   live axle the damper sits where the spring sits along the axle (within DAMPER_WITH_SPRING of its width). One rule on
//   the geometry. On the 20 cars of game 0.7 every axle whose damper is on the spring's line passes; the Alpine A110
//   (both: 0.965 to 1.034), the Alfa GTA's front (1.97 to 2.28), the Fulvia (both) and the Mini (both) do not.
// - suspension.floorClearance: the replay's Ride height labels (view3d.js rideLabels), from ride.js posedRide, the same
//   code the view draws with, on the scene the page's drawMoment builds for the record: the car's model at rest for this
//   setup (given.js measuresOf), placed by the replay's pose, over a flat plane through the ground points under the
//   wheels. Per wheel: the label of that axle's side; no value while fewer than two tyres carry load (telemetry.js
//   wheelHasLoad). An approximation, not a value the game sends: below 0 in hard braking and heavy landings while the game
//   records nothing touching (check C29 reports the lowest value on each run). It stays, whatever its values.
// Not given (measurements.js lists them as absent; tools/check_analysis.mjs says how they were checked): the damper's speed through the
// model's motion ratio, and its force (the balance in bumps would have closed as badly with a speed too low); the stops' and
// the anti-roll bar's forces (their scales in the balance 0.47 to 1.62); camber and toe while driving, and the settling
// time (not worked out).
import { stopOn, bumpFullOn, springForce, stiffnessAt, stiffnessProfile, travelEnds } from '../../setups/derived.js';
import { WHEELS, bumpStopTravel, levers, staticTravel } from '../../setups/replay.js';
import { measuresOf, setupKnees } from '../../setups/given.js';
import { posedRide } from '../../setups/ride.js';
import { TRAVEL_HOLE_S, wheelHasLoad } from '../../setups/telemetry.js';
import { AnalysisError, pastTheLinks } from '../errors.js';
import { placeOf } from '../place.js';

export const DAMPER_SPAN = 2; // suspension.compressionSpeed: the change over this many records each way
export const DAMPER_WITH_SPRING = 0.03; // suspension.fastDamping: the damper moves with the spring within this share

const calc = { group: 'suspension', source: 'calculated', per: 'wheel', needs: ['model'] };
const AXLE = WHEELS.map(([w]) => w);

/** Per axle: { axle, s (ring, k, rod), stops, rest (travel at rest, m) }. */
function axlesOf(run) {
  return run.memo('suspension:axles', () => {
    const given = run.given, out = {};
    for (const w of ['front', 'rear']) {
      const axle = given.axles[w], s = given.setup[w];
      out[w] = { axle, s, stops: axle.stopTravels(s.rod), rest: staticTravel(axle, s),
      };
    }
    return out;
  });
}

/** Per record and wheel: fn(travel (m, from the design position), bump stop travel, axle part, j) -> a number. */
const perWheel = fn => run => {
  const travel = run.replay.travel, A = axlesOf(run), out = new Float32Array(travel.length);
  const bump = run.memo('suspension:bumpTravel', () => bumpStopTravel(travel, { front: A.front.axle, rear: A.rear.axle }));
  for (let j = 0; j < travel.length; j++) out[j] = fn(travel[j], bump[j], A[AXLE[j & 3]], j);
  return out;
};

/** For each record, whether the records DAMPER_SPAN each way hold a step longer than TRAVEL_HOLE_S or a reset of the car
 *  (two pieces of path, place.js). */
function nearBreak(run) {
  return run.memo('suspension:nearBreak', () => {
    const { n, t: T } = run.cols, piece = placeOf(run).piece, out = new Uint8Array(n);
    let last = -1; // the last record with a piece
    for (let j = 0; j + 1 < n; j++) {
      if (piece[j] >= 0) last = j;
      const reset = piece[j + 1] >= 0 && last >= 0 && piece[j + 1] !== piece[last];
      if (!(T[j + 1] - T[j] > TRAVEL_HOLE_S + 1e-9) && !reset) continue;
      // the step from j to j + 1 lies in the span of records j + 1 - DAMPER_SPAN to j + DAMPER_SPAN
      out.fill(1, Math.max(0, j + 1 - DAMPER_SPAN), Math.min(n, j + DAMPER_SPAN + 1));
    }
    return out;
  });
}

/** The spring's compression speed (m/s, compressing positive), every record and wheel; NaN near a break (nearBreak). */
function compressionSpeed(run) {
  return run.memo('suspension:compressionSpeed', () => {
    const { n, t: T, suspensionTravel: X } = run.cols, out = new Float32Array(n * 4).fill(Number.NaN), broken = nearBreak(run);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - DAMPER_SPAN), b = Math.min(n - 1, i + DAMPER_SPAN), dt = T[b] - T[a];
      if (broken[i] || !(dt > 0)) continue;
      for (let k = 0; k < 4; k++) out[i * 4 + k] = (X[b * 4 + k] - X[a * 4 + k]) / dt;
    }
    return out;
  });
}

const WITH_SPRING = new WeakMap(); // Axle -> Map('ring k rod' -> whether its damper moves with its spring)

/** Whether an axle's model damper moves with its spring (see the top of this file), for this setup's travel at rest and rod. */
export function damperWithSpring(axle, s) {
  let m = WITH_SPRING.get(axle);
  if (!m) WITH_SPRING.set(axle, (m = new Map()));
  const key = `${s.ring} ${s.k} ${s.rod}`;
  if (!m.has(key)) {
    const ends = travelEnds(axle.stopTravels(s.rod), staticTravel(axle, s)), live = axle.corner.axle, d = axle.damper;
    let ok = true;
    if (live) {
      const along = d.hubBody === live.name ? Math.max(0, Math.min(1, d.hubPoint[0] / live.width)) : 0;
      ok = Math.abs(along - levers(axle).spring) <= DAMPER_WITH_SPRING;
    }
    for (let t = ends.lo; ok && t <= ends.hi + 1e-9; t += 0.001) {
      let q;
      try { q = axle.ratio(t, s.rod, axle.damper) / axle.ratio(t, s.rod, axle.spring); } catch (e) { if (!pastTheLinks(e)) throw e; continue; /* past what the links reach */ }
      if (!(Math.abs(q - 1) <= DAMPER_WITH_SPRING)) ok = false;
    }
    m.set(key, ok);
  }
  return m.get(key);
}

function fastDamping(run) {
  const A = axlesOf(run), ok = { front: damperWithSpring(A.front.axle, A.front.s), rear: damperWithSpring(A.rear.axle, A.rear.s) };
  if (!ok.front && !ok.rear) {
    throw new AnalysisError('not-known', `The ${run.slug}'s dampers do not move with its springs, so the damper's speed is not the springs' `
      + 'compression speed and whether a damper is in its fast range is not known.');
  }
  // the knee: the setup's own setting where the car has one (Bump Transition, Rebound Transition), else the car's data's,
  // as press and lift takes it (given.js setupKnees)
  const values = run.setup?.values ?? {}, knee = {};
  for (const w of ['front', 'rear']) {
    const d = A[w].axle.hub.Damper, own = setupKnees(values, w);
    knee[w] = { bump: own.bump ?? d.FastThresholdBump, rebound: own.rebound ?? d.FastThresholdRebound };
  }
  const V = compressionSpeed(run), out = new Float32Array(V.length);
  for (let j = 0; j < V.length; j++) {
    const w = AXLE[j & 3], v = V[j];
    out[j] = !ok[w] || Number.isNaN(v) ? Number.NaN : (v >= 0 ? v >= knee[w].bump : -v >= knee[w].rebound) ? 100 : 0;
  }
  return out;
}

const PROFILES = new WeakMap(); // Axle -> Map('ring k rod' -> stiffnessProfile), as the page keeps one per axle and setup

function wheelRate(run) {
  const A = axlesOf(run), prof = {};
  for (const w of ['front', 'rear']) {
    const { axle, s, stops, rest } = A[w];
    let m = PROFILES.get(axle);
    if (!m) PROFILES.set(axle, (m = new Map()));
    const key = `${s.ring} ${s.k} ${s.rod}`;
    if (!m.has(key)) m.set(key, stiffnessProfile(axle, { ring: s.ring, k: s.k, rod: s.rod }, travelEnds(stops, rest)));
    prof[w] = m.get(key);
  }
  // no value while a stop touches (the rules of suspension.onBumpStop and onDroopStop): the stops' rubber is not confirmed
  const touching = perWheel((t, b, a) => stopOn({ bump: a.stops.bump }, b) === 'bump' || stopOn({ droop: a.stops.droop }, t) === 'droop' ? 1 : 0)(run);
  const travel = run.replay.travel, out = new Float32Array(travel.length);
  for (let j = 0; j < travel.length; j++) {
    const k = touching[j] ? null : stiffnessAt(prof[AXLE[j & 3]], travel[j]);
    out[j] = k === null ? Number.NaN : k / 1000;
  }
  return out;
}

function springForceOf(run) {
  const X = run.cols.suspensionTravel, A = axlesOf(run), out = new Float32Array(X.length);
  for (let j = 0; j < X.length; j++) { const a = A[AXLE[j & 3]]; out[j] = springForce(a.axle.hub, a.s.k, X[j]); }
  return out;
}

const mm = v => (v == null ? Number.NaN : v * 1000);

/** suspension.floorClearance: per record and wheel, the replay's Ride height label of that wheel's axle and side (mm). */
function floorClearance(run) {
  const car = run.car.game;
  if (!car.rideRef) throw new AnalysisError('not-known', `The ${run.slug} has no floor points to measure from, so its floor's height is not known.`);
  const M = measuresOf({ car, axles: run.car.axles, values: run.setup.values, compound: run.setup.compound });
  // the scene the page's drawMoment builds, with what posedRide reads: the body at rest for this setup
  const axles = {};
  for (const w of ['front', 'rear']) {
    const h = M[w].loadedRadius - M[w].m.travel;
    axles[w] = { m: M[w].m, tyre: M[w].tyre, loadedRadius: M[w].loadedRadius, heights: { 1: h, [-1]: h } };
  }
  const slot = { front: { 1: 0, [-1]: 1 }, rear: { 1: 2, [-1]: 3 } };
  const { n, t: T, wheelLoad: L } = run.cols, replay = run.replay, out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    // no value while fewer than two tyres carry load: the ground under the car is not known then
    let loaded = 0;
    for (let w = 0; w < 4; w++) if (wheelHasLoad(L[i * 4 + w])) loaded++;
    if (loaded < 2) { out.fill(Number.NaN, i * 4, i * 4 + 4); continue; }
    const mo = replay.at(T[i]), rideGround = { front: {}, rear: {} };
    for (const wh of mo.wheels) rideGround[wh.w][wh.side] = wh.ground;
    for (const r of posedRide({ car, axles, pose: mo.pose, rideGround })) out[i * 4 + slot[r.axle][r.side]] = r.height * 1000;
  }
  return out;
}

export const MEASUREMENTS = [
  { group: 'suspension', source: 'game', per: 'wheel', needs: [], id: 'suspension.springCompression', unit: 'mm', sign: 'positive compressed', decimals: 1,
    text: 'How far the spring is compressed from its free length, in millimetres, as the game sends it (the adjuster ring\'s setting included).',
    get: run => Float32Array.from(run.cols.suspensionTravel, v => v * 1000) },
  { ...calc, id: 'suspension.wheelTravel', unit: 'mm', sign: 'positive up (compressing)', decimals: 1,
    text: 'How far the wheel has moved up against the body from where it sits at rest with this setup, in millimetres; negative is down. Worked out from the recorded spring compression through the car\'s suspension geometry.',
    get: perWheel((t, b, a) => (t - a.rest) * 1000) },
  { ...calc, id: 'suspension.toBumpStop', unit: 'mm', sign: 'negative past where the bump stop first touches', decimals: 1,
    text: 'How far the wheel can still move up before the point where the car\'s data puts its bump stop\'s first touch, in millimetres, negative past it (on a live axle, the axle\'s height where the stop sits); no value on an axle without a bump stop. Where the game\'s stop really touches was not confirmed, and the forces on the stops do not add up on every car.',
    get: perWheel((t, b, a) => (a.stops.bump == null ? Number.NaN : mm(a.stops.bump - b))) },
  { ...calc, id: 'suspension.toDroopStop', unit: 'mm', sign: 'negative past where the droop stop first touches', decimals: 1,
    text: 'How far the wheel can still move down before the point where the car\'s data puts its droop stop\'s first touch, in millimetres, negative past it; no value on an axle without a droop stop. Where the game\'s stop really touches was not confirmed, and the forces on the stops do not add up on every car.',
    get: perWheel((t, b, a) => (a.stops.droop == null ? Number.NaN : mm(t - a.stops.droop))) },
  { ...calc, id: 'suspension.onBumpStop', unit: '%', sign: '', decimals: 1,
    text: 'Whether the wheel is on its bump stop: 100 while the travel is at or past the point where the car\'s data puts the stop\'s first touch, as the run\'s timeline marks it, else 0 (on a live axle the axle\'s height where the stop sits, where the replay\'s travel bar reads the wheel\'s own travel and can differ); its mean over a part of the run is the share of that time. Where the game\'s stop really touches was not confirmed, and the forces on the stops do not add up on every car.',
    get: perWheel((t, b, a) => (stopOn({ bump: a.stops.bump }, b) === 'bump' ? 100 : 0)) },
  { ...calc, id: 'suspension.bumpStopFull', unit: '%', sign: '', decimals: 1,
    text: 'Whether the bump stop is fully pressed in: 100 while the travel is at or past the point where the car\'s data has it pressed in by 70 % of its length, past which the game\'s rigid contact takes over, as the run\'s timeline marks it, else 0. Where the game\'s stop really touches was not confirmed, and the forces on the stops do not add up on every car.',
    get: perWheel((t, b, a) => (bumpFullOn(a.stops, b) ? 100 : 0)) },
  { ...calc, id: 'suspension.onDroopStop', unit: '%', sign: '', decimals: 1,
    text: 'Whether the wheel hangs on its droop stop: 100 while its travel is at or past the point where the car\'s data puts the stop\'s first touch, else 0; its mean over a part of the run is the share of that time. Where the game\'s stop really touches was not confirmed, and the forces on the stops do not add up on every car.',
    get: perWheel((t, b, a) => (stopOn({ droop: a.stops.droop }, t) === 'droop' ? 100 : 0)) },
  { ...calc, id: 'suspension.springForce', unit: 'N', sign: '',
    text: 'The force in the spring itself, in newtons: the game\'s spring formula at the recorded compression with the setup\'s spring rate, as the replay\'s details show it. It is the force along the spring, not at the wheel.',
    get: springForceOf },
  { ...calc, id: 'suspension.wheelRate', unit: 'kN/m', sign: '', decimals: 1,
    text: 'How stiff the suspension is at the wheel at its travel, in kilonewtons per metre: the replay\'s Wheel rate from the car\'s model for this setup (the spring and its levers), not a value the game sends. It has no value while a bump stop or a droop stop touches (suspension.onBumpStop or onDroopStop at 100), as the stops\' rubber was not confirmed against the game.',
    get: wheelRate },
  { ...calc, id: 'suspension.floorClearance', unit: 'mm', sign: 'negative with the floor under the ground', decimals: 0,
    text: 'An approximation of the floor\'s height at the wheel\'s axle on the wheel\'s side, in millimetres, as the replay\'s Ride height box shows it. It is not recorded by the game: it is worked out from the spring compression the game records, the car\'s suspension geometry, the tyre\'s squash under its recorded load and the shape of the car\'s body, measured over the straight line between the points where that axle\'s two tyres touch the ground. The game records only those points, not the ground between them: where the ground under the car is lower than that line (a hole or a ditch between the wheels) the floor has more room than this value says, and where it is higher (a ridge or a rock) it has less. The game records no contact of the floor with the ground, so a value below 0 does not prove that the floor touched it: in hard braking it can come out a few centimetres below 0, and more in heavy landings, with nothing recorded touching (events of kind hit are pushes on the body that do not come through the tyres). No value while fewer than two tyres carry load.',
    get: floorClearance },
  { group: 'suspension', source: 'calculated', per: 'wheel', needs: [], id: 'suspension.compressionSpeed', unit: 'mm/s', sign: 'positive compressing', decimals: 0,
    text: 'How fast the spring is compressed (positive) or extended (negative), in millimetres per second: the recorded compression\'s change over 2 records each way (0.012 s; a shorter movement does not show), with no value where those records hold a gap in the recording or a reset of the car.',
    get: run => Float32Array.from(compressionSpeed(run), v => v * 1000) },
  { ...calc, id: 'suspension.fastDamping', unit: '%', sign: '', decimals: 1,
    text: 'Whether the damper is in its fast range: 100 while suspension.compressionSpeed is at or past the knee speed, where the game\'s damper changes from its slow to its fast rate (compressing or extending), else 0, so its mean over a part of the run is the share of that time; the knee is the setup\'s Bump Transition or Rebound Transition where the car has that setting, else the car\'s data\'s. Only on an axle whose damper moves with its spring in the car\'s model (no value on the other axle; not known where neither does).',
    get: fastDamping },
];
