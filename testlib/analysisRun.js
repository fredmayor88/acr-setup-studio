// A made-up run with known answers, for the tests of the run analysis (js/analysis/): madeRun. And the car data as the
// caller of js/analysis/run.js hands it over (allCarData). Lives outside test/: node --test runs every .js file under a
// test/ folder as a test file of its own.
//
// The made-up run, by default (every time in s of t, from the first record; 333 records a second, as the game sends them):
//   0     -  2      standing before the start: engine idling, in neutral; the stage clock shows 0
//   2     -  7      the start: full throttle, 0 to 72 km/h at 4 m/s² in a straight line
//   7     -  8.5    straight at 72 km/h
//   8.5   - 12.427  a right-hand corner of 50 m radius at 72 km/h: 90 degrees, 78.54 m, 8 m/s² (0.815 g) sideways
//   12.427- 14.427  straight at 72 km/h
//   14.427- 14.927  a jump: the road drops away (1.226 m), the car flies 0.5 s, no load on any wheel, vertical g -1
//   14.927- 15.027  the landing: the tyres stop the fall (4.9 m/s down) at a steady LANDING_G (about 5.5 g) of vertical g, every
//                   wheel's load 1 + LANDING_G times its load at rest, until the car moves level again (about 0.09 s), then at rest
//   15.027- 16.427  straight at 72 km/h
//   16.427- 17.677  braking in a straight line, 72 to 36 km/h at 8 m/s² (0.815 g), 18.75 m
//   17.677- 18.677  straight at 36 km/h; the finish 0.5 s in (16.177 s of stage time)
//   18.677- 20.677  braking to a stop after the finish at 5 m/s²
//   20.677- 22.677  standing after the finish, the clock holding the final time
//
// How the values are made (the game's conventions, as research/game-assumptions.md and a recording of the game give
// them; wheel order front left, front right, rear left, rear right):
// - heading: atan2(-forward.x, forward.z), growing in a right-hand turn; the car's left in the world is
//   (forward.z, 0, -forward.x). pitch and roll stay 0. steerAngle positive to the right, 33 degrees at the road wheels per
//   unit; the front wheels at the angle a corner of that radius needs (Ackermann, atan(wheelbase / R)). 33 degrees per
//   unit is the Stratos's only: other cars turn their wheels from 21 to 35 degrees per unit (the recorded runs), so a
//   made-up run of another car has the right path but not that car's steering.
// - accG in g: [sideways, positive when the path bends to the left; vertical, 0 at rest; lengthways, positive when
//   speeding up]. localVelocity in m/s: [to the left, the vertical speed, forward]; localAngularVel [0, yaw rate positive turning
//   left, 0]. The game's localVelocity[1] is the speed along the car's own up axis (research/game-assumptions.md); with
//   pitch and roll 0 it is the vertical speed here.
// - wheelLoad: the load at rest of the car's model (each wheel: its axle's sprung load and the hub's weight), moved
//   lengthways by mass x acceleration x cgHeight / wheelbase and sideways per axle by its share of mass x acceleration x
//   cgHeight / its track, then times (1 + vertical g); 0 in the air.
// - fy (positive to the car's left) per axle as its share of mass x sideways acceleration, split by load; fx: speeding up
//   all on the rear wheels (the Stratos's; a front-drive car drives its front wheels, a 4WD car all four: a made-up run of
//   another car keeps the rear), braking split by the setup's front brake bias, each axle's split by load. slipAngle = fy / (12
//   load) rad, slipRatio = fx / (15 load), mz = -0.02 fy; all 0 without load.
// - suspensionTravel (the spring's compression): the compression the car's model gives at rest for the setup driven, plus
//   its change per newton around rest times the load's change; at the droop stop (3 mm short of it) without load; never
//   past where the bump stop is fully pressed. So the setup check of the setup driven fits.
// - wheelAngularSpeed: the wheel's speed over the ground (outer wheels faster in a corner) / its unloaded radius x (1 +
//   slip ratio), as the game's. tyreContactPoint: each wheel's ground
//   point; the ground drops by the jump's height where the jump starts.
//   tyreContactHeading: backwards along the tyre, the front ones turned by the steering. tyreContactNormal: straight up.
// - gear (the game's: 1 neutral, 2 first): 1 standing, then 2 under 8 m/s, 3 under 14 m/s, else 4; rpms from it.
// - stageMs: 0 before the start, then the stage time in steps of 10 ms (the game rewrites its clock about 100 times a
//   second), the final time from the finish on.
// Answers that are the model's own (known.model: mass, frontShare, staticLoad) come from the code under test (given.js,
// replay.js, derived.js), and so do wheelLoad and suspensionTravel, and with them the check's "fits" for the setup driven:
// they prove nothing about the model, only that run.js hands the model what it needs. A test of the model's numbers
// works them out from the car's data by hand (test/analysis-run.test.js does mass and front share).
// What a recording of the game has that this run does not: noise; wheels that lose their load for a moment on a rough
// road; records that are not evenly spaced (a saved run keeps the packets the app got); pitch and roll; a body that slides.
// The tests of run.js also use recordings of the game (test/fixtures) for that.
import { readFileSync, readdirSync } from 'node:fs';
import { FIELDS } from '../js/setups/telemetry.js';
import { encodeRun, runFileName } from '../js/setups/runfile.js';
import { prepareCar, replayGiven, tyreStiffness } from '../js/setups/given.js';
import { startCompound } from '../js/setups/runsetup.js';

const ROOT = new URL('../', import.meta.url);
const G = 9.81;
export const STEER_UNIT_DEG = 33;

let cars = null;
/** Every car's data as the caller of openRun hands it over: { <slug>: { data: setups-data/<slug>.json,
 *  game: setups-data/<slug>.game.json, gearing: data/<slug>.json } }. Read once; a test must not change it (copy it first). */
export function allCarData() {
  if (cars) return cars;
  cars = {};
  for (const f of readdirSync(new URL('setups-data/', ROOT))) {
    const m = /^([a-z0-9-]+)\.json$/.exec(f);
    if (!m || f === 'replay-cars.json') continue;
    const read = name => JSON.parse(readFileSync(new URL(`setups-data/${name}`, ROOT), 'utf8'));
    const gearing = JSON.parse(readFileSync(new URL(`data/${m[1]}.json`, ROOT), 'utf8'));
    cars[m[1]] = { data: read(f), game: read(`${m[1]}.game.json`), gearing };
  }
  return cars;
}

/** A default setup of the car by name as a run file holds it ({ name, surface, values, compound }); an object: as it is,
 *  with the surface's first tyres when it names none. */
function fileSetup(data, s) {
  if (s === null) return null;
  if (typeof s === 'object') return { compound: startCompound(data, s.surface), ...s, values: { ...s.values } };
  const d = data.setups.find(x => x.name === s);
  if (!d) throw new Error(`no default setup ${s}`);
  return { name: d.name, surface: d.surface, values: { ...d.values }, compound: startCompound(data, d.surface) };
}

const made = new Map();

/**
 * A made-up run (see the top of this file) as a run file and as columns, with its known answers.
 * opts: slug (the car, default the Stratos); carModel (the name in the file, default the car's own: another makes a car
 * the app does not know); setup: the setup in the file, a default setup's name (default 'Tarmac · Balanced'), a setup
 * object ({ name, surface, values, compound? }) or null for none; driven: the setup the car was driven on, a name or an
 * object (its values over the car's first default setup's), default the file's (the first default setup without one);
 * tyres: false for a run saved before the run file kept the game's other values (no tyre forces, slip, brake bias, ...);
 * stage: false for no stage clock; finish: false for a clock that never stops (no finish); step: s per record (0.003);
 * cgHeight: the centre of mass's height the loads are moved with (0.45 m); bends: in place of the corner, a list of bends
 * [{ radius (m), degrees, side: 'left' | 'right', then: metres straight after it (0) }], each at 72 km/h ([] for none: a
 * straight); engineOff: [[from, to], ...] in s of t where the engine is off (the game's isEngineRunning 0, the revs 0).
 * -> { name, bytes (the run file), cols, carModel, track, started, setup (the file's), known }. The same options give the
 * same object (made once): copy what you change.
 */
export function madeRun(opts = {}) {
  // the same options give the same run: made once (about 0.4 s each), shared; a test must not change it
  const key = JSON.stringify(opts);
  if (!made.has(key)) made.set(key, make(opts));
  return made.get(key);
}

function make(opts) {
  const { slug = 'lancia-stratos', setup = 'Tarmac · Balanced', tyres = true, stage = true, finish = true, step = 0.003, cgHeight = 0.45,
    bends = null, engineOff = [] } = opts;
  const { data, game } = allCarData()[slug];
  const carModel = opts.carModel ?? game.car.replay.carModel;
  const file = fileSetup(data, setup);
  const drivenOpt = opts.driven ?? (file ?? data.setups[0].name);
  const driven = typeof drivenOpt === 'string' ? fileSetup(data, drivenOpt)
    : { ...fileSetup(data, drivenOpt), values: { ...data.setups[0].values, ...drivenOpt.values } };
  const { car, axles } = prepareCar(JSON.parse(JSON.stringify(game.car)), data.body);
  const given = replayGiven({ car, axles, values: driven.values, compound: driven.compound });
  const bias = given.frontBias ?? 0.5;

  // the car at rest, and the spring's compression against the load (the model's)
  const AX = ['front', 'rear'];
  const model = {};
  for (const w of AX) {
    const a = axles[w], s = given.setup[w];
    const xAt = carried => a.forces(a.staticTravel(s.ring, s.k, s.rod, carried), s.rod, s.ring, s.k).x;
    const carried = a.load + a.springExtra, stops = a.stopTravels();
    const tyre = given.tyres[w];
    model[w] = {
      load0: a.load + a.unsprungMass * G, x0: xAt(carried), dx: (xAt(carried + 500) - xAt(carried - 500)) / 1000,
      xLo: a.forces(stops.droop + 0.003, s.rod, s.ring, s.k).x, xHi: a.forces(stops.bumpFull, s.rod, s.ring, s.k).x,
      track: car.track[w], radius: tyre.radius, stiffness: tyreStiffness(tyre, given.pressure[w]), pressure: given.pressure[w] ?? tyre.pressureIdeal ?? 25,
    };
  }
  const mass = 2 * (model.front.load0 + model.rear.load0) / G;
  const share = { front: 2 * model.front.load0 / (mass * G), rear: 2 * model.rear.load0 / (mass * G) };
  const L = car.wheelbase, zAxle = { front: share.rear * L, rear: -share.front * L };

  // the run's pieces: duration, lengthways acceleration (m/s²), curvature (1/m, + to the right), what the driver does
  const V = 20, R = 50, DROP = G * 0.5 * 0.5 / 2;
  // the corner, or the bends asked for: each an arc at 72 km/h, then `then` metres straight
  const turns = bends === null ? [{ kind: 'corner', dur: (Math.PI / 2 * R) / V, curv: 1 / R, gas: 0.45 }]
    : bends.flatMap(({ radius, degrees, side, then = 0 }) => [{ kind: 'corner', dur: (degrees * Math.PI / 180 * radius) / V,
      curv: (side === 'right' ? 1 : -1) / radius, gas: 0.45 }, ...(then > 0 ? [{ kind: 'straight', dur: then / V, gas: 0.3 }] : [])]);
  const segs = [
    { kind: 'stand', dur: 2 }, { kind: 'go', dur: 5, a: 4, gas: 1 }, { kind: 'straight', dur: 1.5, gas: 0.3 },
    ...turns, { kind: 'straight', dur: 2, gas: 0.3 },
    { kind: 'air', dur: 0.5, gas: 0.3 }, { kind: 'landing', dur: 0.1, gas: 0.3 }, { kind: 'straight', dur: 1.4, gas: 0.3 },
    { kind: 'brake', dur: 1.25, a: -8, brake: 0.8 }, { kind: 'finish', dur: 1, gas: 0.2 }, { kind: 'stop', dur: 2, a: -5, brake: 0.5 },
    { kind: 'stand', dur: 2 },
  ];
  // each piece's start: time, speed, distance, heading, position
  let t0 = 0, v0 = 0, s0 = 0, h0 = 0, x0 = 0, z0 = 0, edge = null;
  for (const g of segs) {
    Object.assign(g, { t0, v0, s0, h0, x0, z0, a: g.a ?? 0, curv: g.curv ?? 0 });
    if (g.kind === 'air') edge = s0;
    const ds = v0 * g.dur + g.a * g.dur * g.dur / 2, h1 = h0 + g.curv * ds;
    if (g.curv) { x0 += (Math.cos(h1) - Math.cos(h0)) / g.curv; z0 += (Math.sin(h1) - Math.sin(h0)) / g.curv; } else { x0 -= Math.sin(h0) * ds; z0 += Math.cos(h0) * ds; }
    t0 += g.dur; v0 += g.a * g.dur; s0 += ds; h0 = h1;
  }
  const end = t0, at = kind => segs.find(g => g.kind === kind);
  const tStart = at('go').t0, tFinish = at('finish').t0 + 0.5;
  const resultMs = Math.round((tFinish - tStart) * 1000);

  const n = Math.floor(end / step + 1e-9) + 1;
  const cols = { n, step, clock: new Float64Array(n), t: new Float64Array(n) };
  for (const [name, { type, n: per }] of Object.entries(FIELDS)) cols[name] = new (type === 'i32' ? Int32Array : Float32Array)(n * per);
  const more = tyres ? { fx: 4, fy: 4, slipRatio: 4, slipAngle: 4, mz: 4, brakeBias: 1, tyreCoreTemperature: 4, tyreTemp: 4, brakeTemp: 4,
    airTemp: 1, roadTemp: 1, fuel: 1, currentMaxRpm: 1, ignitionOn: 1, isEngineRunning: 1 } : {};
  const INT = new Set(['currentMaxRpm', 'ignitionOn', 'isEngineRunning']);
  for (const [name, per] of Object.entries(more)) cols[name] = new (INT.has(name) ? Int32Array : Float32Array)(n * per);
  if (stage) cols.stageMs = new Int32Array(n);
  const RPM = [0, 0, 500, 330, 260];

  let distance = 0, sPrev = 0;
  const known = { stage: {}, corner: {}, braking: {}, jump: {}, landing: {} };
  // the landing: the vertical speed the record before had, and the steady vertical g that stops it 3 records before the
  // landing ends (so it is stopped inside it, by the tyres' loads: no push on the body from outside)
  let vyLast = 0;
  const LANDING_G = at('air').dur / (at('landing').dur - 3 * step); // g: the fall's speed, G × the air's time, over that time
  for (let i = 0; i < n; i++) {
    const t = i * step;
    let g = segs[segs.length - 1];
    for (const q of segs) if (t < q.t0 + q.dur - 1e-9) { g = q; break; }
    const tau = t - g.t0, v = Math.max(0, g.v0 + g.a * tau), ds = g.v0 * tau + g.a * tau * tau / 2, s = g.s0 + ds;
    const h = g.h0 + g.curv * ds;
    const x = g.curv ? g.x0 + (Math.cos(h) - Math.cos(g.h0)) / g.curv : g.x0 - Math.sin(g.h0) * ds;
    const z = g.curv ? g.z0 + (Math.sin(h) - Math.sin(g.h0)) / g.curv : g.z0 + Math.cos(g.h0) * ds;
    const air = g.kind === 'air';
    const landing = g.kind === 'landing', vy = air ? -G * tau : landing ? Math.min(0, vyLast + LANDING_G * G * step) : 0;
    const up = air ? -1 : landing ? (vy - vyLast) / step / G : 0;
    vyLast = vy;
    const lat = -v * v * g.curv; // m/s², + to the left
    const fwd = [-Math.sin(h), Math.cos(h)], left = [Math.cos(h), Math.sin(h)];

    cols.t[i] = t; cols.clock[i] = 100 + t; cols.packetId[i] = 1000 + i;
    cols.gas[i] = g.gas ?? 0; cols.brake[i] = g.brake ?? 0; cols.clutch[i] = 1;
    const gear = g.kind === 'stand' ? 1 : v < 8 ? 2 : v < 14 ? 3 : 4;
    cols.gear[i] = gear; cols.rpms[i] = Math.round(900 + v * RPM[gear]);
    const delta = Math.atan(L * g.curv);
    cols.steerAngle[i] = delta / (STEER_UNIT_DEG * Math.PI / 180);
    cols.speedKmh[i] = Math.hypot(v, vy) * 3.6;
    cols.velocity.set([fwd[0] * v, vy, fwd[1] * v], i * 3);
    cols.accG.set([lat / G, up, g.a / G], i * 3);
    cols.heading[i] = h; cols.pitch[i] = 0; cols.roll[i] = 0;
    cols.localAngularVel.set([0, -v * g.curv, 0], i * 3);
    cols.localVelocity.set([0, vy, v], i * 3);

    // the loads and the forces
    const load = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = AX[k >> 1], side = k % 2 === 0 ? 1 : -1, m = model[w];
      const long = (w === 'front' ? -1 : 1) * mass * g.a * cgHeight / L / 2;
      const across = -side * share[w] * mass * lat * cgHeight / m.track;
      load[k] = air ? 0 : Math.max(0, (m.load0 + long + across) * (1 + up));
    }
    const fx = [0, 0, 0, 0], fy = [0, 0, 0, 0];
    for (const [w, k] of [['front', 0], ['rear', 2]]) {
      const sum = load[k] + load[k + 1];
      if (!sum) continue;
      const side = share[w] * mass * lat;
      const along = g.a > 0 ? (w === 'rear' ? mass * g.a : 0) : g.a < 0 && v > 0 ? mass * g.a * (w === 'front' ? bias : 1 - bias) : 0;
      for (const q of [k, k + 1]) { fy[q] = side * load[q] / sum; fx[q] = along * load[q] / sum; }
    }
    for (let k = 0; k < 4; k++) {
      const w = AX[k >> 1], side = k % 2 === 0 ? 1 : -1, m = model[w], zw = zAxle[w];
      const slipRatio = load[k] ? fx[k] / (15 * load[k]) : 0, slipAngle = load[k] ? fy[k] / (12 * load[k]) : 0;
      cols.wheelLoad[i * 4 + k] = load[k];
      cols.wheelsPressure[i * 4 + k] = m.pressure;
      // the game turns the wheel on the tyre's unloaded radius (the rolling radius from its wheel speed and slip
      // ratio is the unloaded one), so the made-up run does too
      cols.wheelAngularSpeed[i * 4 + k] = v * (1 + g.curv * side * m.track / 2) / m.radius * (1 + slipRatio);
      cols.suspensionTravel[i * 4 + k] = load[k] ? Math.min(m.xHi, Math.max(m.xLo, m.x0 + (load[k] - m.load0) * m.dx)) : m.xLo;
      const px = x + left[0] * side * m.track / 2 + fwd[0] * zw, pz = z + left[1] * side * m.track / 2 + fwd[1] * zw;
      const ground = edge !== null && s + zw >= edge && t >= at('air').t0 ? -DROP : 0;
      cols.tyreContactPoint.set([px, ground, pz], (i * 4 + k) * 3);
      cols.tyreContactNormal.set([0, 1, 0], (i * 4 + k) * 3);
      const hk = h + (w === 'front' ? delta : 0);
      cols.tyreContactHeading.set([Math.sin(hk), 0, -Math.cos(hk)], (i * 4 + k) * 3);
      if (tyres) {
        cols.fx[i * 4 + k] = fx[k]; cols.fy[i * 4 + k] = fy[k]; cols.slipRatio[i * 4 + k] = slipRatio; cols.slipAngle[i * 4 + k] = slipAngle;
        cols.mz[i * 4 + k] = -0.02 * fy[k];
        cols.tyreCoreTemperature[i * 4 + k] = 330; cols.tyreTemp[i * 4 + k] = 330; cols.brakeTemp[i * 4 + k] = 400;
      }
    }
    if (tyres) {
      cols.brakeBias[i] = bias; cols.airTemp[i] = 293.15; cols.roadTemp[i] = 298.15; cols.fuel[i] = 30;
      cols.currentMaxRpm[i] = 8000; cols.ignitionOn[i] = 1; cols.isEngineRunning[i] = 1;
      // the engine off (the game's flag 0, the revs 0) in the times asked for
      if (engineOff.some(([a, b]) => t >= a - 1e-9 && t < b - 1e-9)) { cols.isEngineRunning[i] = 0; cols.rpms[i] = 0; }
    }
    if (stage) cols.stageMs[i] = t < tStart ? 0 : finish && t >= tFinish - 1e-9 ? resultMs : Math.floor((t - tStart) * 100 + 1e-9) * 10;
    if (t >= tStart && t < tFinish - 1e-9 && i > 0) distance += s - sPrev;
    sPrev = s;
  }

  const ix = time => Math.ceil(time / step - 1e-9);
  const brake = at('brake'), air = at('air'), land = at('landing');
  const corner = at('corner') ?? { t0: NaN, dur: NaN };
  Object.assign(known, {
    step, n, cgHeight, wheelbase: L, track: { front: car.track.front, rear: car.track.rear }, frontBias: bias, steerUnitDeg: STEER_UNIT_DEG,
    // the model's own (see the top of this file): no proof of it
    model: { mass, frontShare: share.front, staticLoad: [model.front.load0, model.front.load0, model.rear.load0, model.rear.load0] },
    // from: the last record before the clock's first step of 10 ms (stageMs above), from the start time itself
    stage: { start: tStart, finish: tFinish, ms: resultMs, from: stage ? Math.ceil((tStart + 0.01) / step - 1e-9) - 1 : null, to: ix(tFinish), distance },
    corner: { from: corner.t0, to: corner.t0 + corner.dur, radius: R, side: 'right', kmh: V * 3.6, latG: V * V / R / G,
      yawRate: -V / R, length: Math.PI / 2 * R, degrees: 90 },
    // every bend: its start and end in s of t, where it starts in m from the stage's start (the stage's distance), its radius and side
    bends: segs.filter(g => g.kind === 'corner').map(g => ({ from: g.t0, to: g.t0 + g.dur, startM: g.s0 - at('go').s0, length: V * g.dur,
      radius: 1 / Math.abs(g.curv), side: g.curv > 0 ? 'right' : 'left', degrees: Math.abs(g.curv) * V * g.dur * 180 / Math.PI })),
    speed: V,
    braking: { from: brake.t0, to: brake.t0 + brake.dur, fromKmh: 72, toKmh: 36, g: 8 / G, distance: (V * V - 100) / 16 },
    jump: { from: air.t0, to: air.t0 + air.dur, seconds: air.dur, drop: DROP },
    landing: { from: land.t0, to: land.t0 + land.dur, g: LANDING_G, stops: land.dur - 3 * step },
  });
  const started = new Date(Date.UTC(2026, 11, 16, 9, 30));
  const track = opts.track ?? 'Made-up stage';
  const bytes = encodeRun({ cols, carModel, track, started, setup: file });
  const name = runFileName({ carModel, track, started, setupName: file?.name, stageMs: stage && finish ? resultMs : null });
  return { name, bytes, cols, carModel, track, started, setup: file, known };
}

/**
 * A run's columns with the records from `fromS` (s of t) to `fromS + seconds` taken out. shift true: the time after
 * them (t, clock and the stage clock above 0) moves back by `seconds`, as if the car had covered that stretch in no time (a
 * run faster by exactly `seconds` from there on); false: a gap in the recording, every time kept. -> columns, as decodeRun's
 */
export function cutCols(cols, fromS, seconds, shift = true) {
  const n = cols.n, at = s => { const i = cols.t.findIndex(t => t >= s); return i < 0 ? n : i; };
  const a = at(fromS), b = at(fromS + seconds);
  const keep = n - (b - a), out = { n: keep, step: cols.step };
  const ms = Math.round(seconds * 1000);
  for (const [name, v] of Object.entries(cols)) {
    if (!ArrayBuffer.isView(v)) continue;
    const per = v.length / n, part = new v.constructor(keep * per);
    part.set(v.subarray(0, a * per), 0);
    part.set(v.subarray(b * per), a * per);
    out[name] = part;
  }
  if (shift) {
    for (let i = a; i < keep; i++) {
      out.t[i] -= seconds;
      out.clock[i] -= seconds;
      if (out.stageMs && out.stageMs[i] > 0) out.stageMs[i] = Math.max(0, out.stageMs[i] - ms);
    }
  }
  return out;
}
