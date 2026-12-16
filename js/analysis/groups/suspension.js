// Each wheel's suspension (Task 9): the spring's compression as the game recorded it, and, worked out from it with the
// car's model for the setup driven (the replay's, replay.js), how far the wheel has moved, where its stops are, the
// spring's own force and the damper's speed. Pure.
//
// How each was confirmed or checked on the 26 recorded runs (Task 9 report; research/game-assumptions.md):
// - suspensionTravel: the spring's compression in metres (free length + adjuster ring - its length now), the same x as
//   derived.js Axle.forces; the replay derives the wheel's travel from it (replay.js), and its setup check fits the
//   setups that were driven at a standstill (Task 4).
// - suspension.wheelTravel: the replay's travel (replay.js buildReplay: the wheel's height against the body, up
//   positive) less the travel at rest for this setup (Axle.staticTravel, the page's travel bar's mark at rest). Check
//   C5 (Task 8) holds it against the body's roll and pitch on every run with a model.
// - suspension.onBumpStop, bumpStopFull, onDroopStop, toBumpStop, toDroopStop: the page's own rules on the same travel
//   (derived.js stopOn and bumpFullOn, the stops' travels from Axle.stopTravels). The bump stop is held, as on the run's
//   timeline (telemetry.js runMarks), against replay.js bumpStopTravel: on a live axle the axle's height where the stop
//   sits; the droop stop against the wheel's own travel, as the page's travel bar.
// - suspension.springForce: derived.js springForce, the page's spring force without levers (page.js springOwnShown), at
//   the recorded compression with the setup's spring rate. Arithmetic on a recorded value and the setup.
// - suspension.damperSpeed: the wheel's travel speed over DAMPER_SPAN records each way, times the damper's motion ratio at
//   that travel (Axle.ratio along the damper's line); on a live axle the axle's height where the damper sits. Check: the
//   damper's force at that speed (dynamics.js damperForce) closes the balance of forces at each wheel in bumps on all 25
//   runs with a model (check C22). The game records 333 times a second and its physics runs faster, so a movement shorter
//   than DAMPER_SPAN records each way is smoothed away.
// - suspension.fastDamping: the damper's speed at or past the car's own knee (the car data's FastThresholdBump while
//   compressing, FastThresholdRebound while extending), where the game's damper changes from its slow to its fast rate.
// Not given (measurements.js lists them as absent; the Task 9 report has the numbers): the damper's force (its scale in the
// balance at each wheel is 1.08 to 1.18 on the recorded runs, outside 1 +- 0.15 on 7 of 25, and the balance holds in
// corners on only 15 of 24); the stops' and the anti-roll bar's forces (their scales in the balance 0.47 to 1.62); the floor's
// clearance (the page's numbers live in the 3D view only).
import { stopOn, bumpFullOn, springForce } from '../../setups/derived.js';
import { WHEELS, bumpStopTravel, staticTravel } from '../../setups/replay.js';

export const DAMPER_SPAN = 2; // suspension.damperSpeed: the travel's change over this many records each way

const calc = { group: 'suspension', source: 'calculated', per: 'wheel', needs: ['model'] };
const AXLE = WHEELS.map(([w]) => w);

/** Per axle: { axle, s (ring, k, rod), stops, rest (travel at rest, m), damperAlong (live axle: the damper's place) }. */
function axlesOf(run) {
  return run.memo('suspension:axles', () => {
    const given = run.given, out = {};
    for (const w of ['front', 'rear']) {
      const axle = given.axles[w], s = given.setup[w], live = axle.corner.axle, d = axle.damper;
      out[w] = { axle, s, stops: axle.stopTravels(), rest: staticTravel(axle, s),
        damperAlong: live && d.hubBody === live.name ? Math.max(0, Math.min(1, d.hubPoint[0] / live.width)) : 0 };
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

const RATIOS = new WeakMap(); // Axle -> Map('rod mm' -> the damper's motion ratio), shared by the runs of a car

/** The damper's motion ratio at a travel (m), worked out per millimetre and kept per axle and steering rod. */
function damperRatio(a, t) {
  let m = RATIOS.get(a.axle);
  if (!m) RATIOS.set(a.axle, (m = new Map()));
  const mm = Math.round(t * 1000), key = `${a.s.rod} ${mm}`;
  if (!m.has(key)) {
    let r = Number.NaN;
    try { r = a.axle.ratio(mm / 1000, a.s.rod, a.axle.damper); } catch { /* past what the links reach */ }
    m.set(key, r);
  }
  return m.get(key);
}

/** The damper's speed (m/s, compressing positive), every record and wheel. */
function damperSpeed(run) {
  return run.memo('suspension:damperSpeed', () => {
    const { n, t: T } = run.cols, travel = run.replay.travel, A = axlesOf(run), out = new Float32Array(n * 4).fill(Number.NaN);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - DAMPER_SPAN), b = Math.min(n - 1, i + DAMPER_SPAN), dt = T[b] - T[a];
      if (!(dt > 0)) continue;
      for (let k = 0; k < 4; k++) {
        const P = A[AXLE[k]], x = P.damperAlong, o = k ^ 1;
        const v = (1 - x) * (travel[b * 4 + k] - travel[a * 4 + k]) / dt + x * (travel[b * 4 + o] - travel[a * 4 + o]) / dt;
        out[i * 4 + k] = v * damperRatio(P, (1 - x) * travel[i * 4 + k] + x * travel[i * 4 + o]);
      }
    }
    return out;
  });
}

function fastDamping(run) {
  const V = damperSpeed(run), A = axlesOf(run), out = new Float32Array(V.length);
  for (let j = 0; j < V.length; j++) {
    const d = A[AXLE[j & 3]].axle.hub.Damper, v = V[j];
    out[j] = Number.isNaN(v) ? Number.NaN : (v >= 0 ? v >= d.FastThresholdBump : -v >= d.FastThresholdRebound) ? 100 : 0;
  }
  return out;
}

function springForceOf(run) {
  const X = run.cols.suspensionTravel, A = axlesOf(run), out = new Float32Array(X.length);
  for (let j = 0; j < X.length; j++) { const a = A[AXLE[j & 3]]; out[j] = springForce(a.axle.hub, a.s.k, X[j]); }
  return out;
}

const mm = v => (v == null ? Number.NaN : v * 1000);

export const MEASUREMENTS = [
  { group: 'suspension', source: 'game', per: 'wheel', needs: [], id: 'suspension.springCompression', unit: 'mm', sign: 'positive compressed', decimals: 1,
    text: 'How far the spring is compressed from its free length, in millimetres, as the game sends it (the adjuster ring\'s setting included).',
    get: run => Float32Array.from(run.cols.suspensionTravel, v => v * 1000) },
  { ...calc, id: 'suspension.wheelTravel', unit: 'mm', sign: 'positive up (compressing)', decimals: 1,
    text: 'How far the wheel has moved up against the body from where it sits at rest with this setup, in millimetres; negative is down. Worked out from the recorded spring compression through the car\'s suspension geometry.',
    get: perWheel((t, b, a) => (t - a.rest) * 1000) },
  { ...calc, id: 'suspension.toBumpStop', unit: 'mm', sign: 'negative past where the bump stop touches', decimals: 1,
    text: 'How far the wheel can still move up before its bump stop touches, in millimetres; negative while it is pressed into the stop (on a live axle, the axle\'s height where the stop sits). No value on an axle without a bump stop.',
    get: perWheel((t, b, a) => (a.stops.bump == null ? Number.NaN : mm(a.stops.bump - b))) },
  { ...calc, id: 'suspension.toDroopStop', unit: 'mm', sign: 'negative past where the droop stop touches', decimals: 1,
    text: 'How far the wheel can still move down before its droop stop touches, in millimetres; negative past it. No value on an axle without a droop stop.',
    get: perWheel((t, b, a) => (a.stops.droop == null ? Number.NaN : mm(t - a.stops.droop))) },
  { ...calc, id: 'suspension.onBumpStop', unit: '%', sign: '', decimals: 0,
    text: 'Whether the wheel is on its bump stop: 100 from where the stop first touches, else 0, as the replay\'s travel bar and the run\'s timeline mark it. Its mean over a part of the run is the share of that time on the stop.',
    get: perWheel((t, b, a) => (stopOn({ bump: a.stops.bump }, b) === 'bump' ? 100 : 0)) },
  { ...calc, id: 'suspension.bumpStopFull', unit: '%', sign: '', decimals: 0,
    text: 'Whether the wheel\'s bump stop is fully pressed in (70 % of its length, past which its rubber pushes back no harder): 100 or 0, as the run\'s timeline marks it.',
    get: perWheel((t, b, a) => (bumpFullOn(a.stops, b) ? 100 : 0)) },
  { ...calc, id: 'suspension.onDroopStop', unit: '%', sign: '', decimals: 0,
    text: 'Whether the wheel hangs on its droop stop: 100 from where the stop first touches, else 0, as the replay\'s travel bar marks it.',
    get: perWheel((t, b, a) => (stopOn({ droop: a.stops.droop }, t) === 'droop' ? 100 : 0)) },
  { ...calc, id: 'suspension.springForce', unit: 'N', sign: '',
    text: 'The force in the spring itself, in newtons: the game\'s spring formula at the recorded compression with the setup\'s spring rate, as the replay\'s details show it. It is the force along the spring, not at the wheel.',
    get: springForceOf },
  { ...calc, id: 'suspension.damperSpeed', unit: 'm/s', sign: 'positive compressing', decimals: 3,
    text: 'How fast the damper is compressed (positive) or extended (negative), in metres per second: the wheel travel\'s change over 2 records each way (0.012 s; the game records 333 times a second and its physics runs faster, so a shorter movement does not show) times the damper\'s motion ratio.',
    get: damperSpeed },
  { ...calc, id: 'suspension.fastDamping', unit: '%', sign: '', decimals: 0,
    text: 'Whether the damper is in its fast range: 100 while suspension.damperSpeed is at or past the car\'s own knee speed (compressing or extending), where the game\'s damper changes from its slow to its fast rate, else 0. Its mean over a part of the run is the share of that time.',
    get: fastDamping },
];
