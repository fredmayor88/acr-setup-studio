// What the tests of every car on the Setups tab share (test/setupsAllCars.test.js and the files of test/setupsAllCars/):
// the cars, the loaders and the page's own pieces run from its source, and carTests, the checks that take seconds on
// each car, run car by car so that node --test runs them side by side, one file per car. It lives outside test/: node
// --test runs every .js file under a test/ folder as a test file of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Axle, axleZ, bodyFloor, floorAt, floorHull, floorLanes, rideLanes, rideRefOfLanes } from '../js/setups/derived.js';
import { AxleSim, BodySim, HAND_FORCE_DOWN, HAND_REACH_DOWN, floorRates } from '../js/setups/dynamics.js';
import { buildScene, layout, rideLabels } from '../js/setups/view3d.js';
import { check } from '../js/setups/model.js';
import { axleValues, cap, rakeOf } from '../js/setups/given.js';

export const json = p => JSON.parse(readFileSync(p, 'utf8'));
export const pageSource = readFileSync('js/setups/page.js', 'utf8');
export const cars = json('data/index.json').cars.map(c => c.slug);
export const P306 = 'peugeot-306-ii-maxi-1997'; // drive round 121: the first car whose floor was its real profile; since round 124 every car's
/**
 * Drive round 124: where ride height was measured from before this round, on every car but the 306: the floor's plane
 * (bodyFloor) at each axle over the wheel centre at the design position (derived.js rideRefOf, gone with the rectangle).
 * The tests work out the numbers of before from it. -> { front, rear } (m, up +)
 */
export function planeRef(floor, car) {
  const z = axleZ(car);
  return { front: floorAt(floor, z.front) - car.baseY.front, rear: floorAt(floor, z.rear) - car.baseY.rear };
}
export const load = slug => {
  const data = json(`setups-data/${slug}.json`), game = json(`setups-data/${slug}.game.json`).car;
  // as useGame measures it on every car (drive round 129 fix 1: per lane, and the least of the lanes) at each axle
  game.floor = bodyFloor(data.body, game);
  game.rideLanes = rideLanes(data.body, game);
  game.rideRef = rideRefOfLanes(game.rideLanes);
  return { data, game, axles: { front: new Axle(game, 'front'), rear: new Axle(game, 'rear') } };
};
export { cap };
/** What Axle.measure and Axle.values take of setup values `v` for axle `w`: given.js axleValues (its arguments the other way round). */
export const given = (v, w) => axleValues(w, v);

/** A body simulation of a car on its first setup, as the page builds it (positions from the data's front weight); `opts`
 *  BodySim's (a floor, welded). */
export function bodyOf(slug, opts = {}) {
  const { data, game, axles } = load(slug);
  const v = data.setups[0].values, sims = {};
  for (const w of ['front', 'rear']) {
    const A = cap(w), g = given(v, w);
    sims[w] = new AxleSim(axles[w], { ...g, slowBump: v[`Dampers.${A}.SlowBump`], slowRebound: v[`Dampers.${A}.SlowRebound`],
      fastBump: v[`Dampers.${A}.FastBump`], fastRebound: v[`Dampers.${A}.FastRebound`], arb: v[`Axles.${A}.ARBStiffness`] }, axles[w].measure(g, 0.3).travel);
  }
  const wb = game.wheelbase;
  return new BodySim(game, sims, { zf: wb * (1 - game.frontWeight), zr: -wb * game.frontWeight }, opts);
}

/**
 * A car's scene as the page builds it at rest (useGame, compute), on its default setup for `surface`; with `atMax`
 * (drive round 114), that setup with every AdjusterRing and every SpringStiffness at its largest legal value on that
 * surface (the range the page gives it there, page.js paramsFor), each value checked as the page checks it; with
 * `ringsAtMin` (drive round 121), every AdjusterRing at its smallest; with `name` (drive round 124), the shipped setup of
 * that name in place of the surface's first.
 */
export function sceneAtRest(slug, surface = 'Tarmac', atMax = false, ringsAtMin = false, name = null) {
  const data = json(`setups-data/${slug}.json`), game = json(`setups-data/${slug}.game.json`).car;
  game.floor = bodyFloor(data.body, game);
  game.floorSlope = game.floor.slope;
  // drive round 129: as useGame sets it: the floor's five lanes (drawn, stopped on, red), and (fix 1) ride height per lane
  // at each axle and the least of them
  game.floorLanes = floorLanes(data.body);
  game.rideLanes = rideLanes(data.body, game);
  game.rideRef = rideRefOfLanes(game.rideLanes);
  game.boxes = data.body.boxes;
  const setup = name ? data.setups.find(s => s.name === name) : data.setups.find(s => s.surface === surface);
  assert.ok(setup && setup.surface === surface, `${slug}: ${name ?? surface} on ${surface}`);
  const v = { ...setup.values };
  if (atMax) {
    for (const p of data.params.map(q => (q.bySurface?.[surface] ? { ...q, ...q.bySurface[surface] } : q))) {
      if (!/^Suspensions\.\w+\.(AdjusterRing|SpringStiffness)$/.test(p.id)) continue;
      const ok = check(p, p.max);
      assert.ok(ok.ok && ok.value === p.max, `${slug} ${surface} ${p.id}: ${p.max} is legal`);
      v[p.id] = p.max;
    }
  }
  if (ringsAtMin) {
    // drive round 121: every AdjusterRing at its smallest legal value on that surface
    for (const p of data.params.map(q => (q.bySurface?.[surface] ? { ...q, ...q.bySurface[surface] } : q))) {
      if (!/^Suspensions\.\w+\.AdjusterRing$/.test(p.id)) continue;
      const ok = check(p, p.min);
      assert.ok(ok.ok && ok.value === p.min, `${slug} ${surface} ${p.id}: ${p.min} is legal`);
      v[p.id] = p.min;
    }
  }
  const comp = game.compounds[data.defaultCompound[surface]] ?? Object.values(game.compounds)[0];
  const axles = {};
  for (const w of ['front', 'rear']) {
    const axle = new Axle(game, w), tyre = comp[w].tyre;
    const stiffness = tyre.stiffnessDeflated + (tyre.stiffnessPerPsi || 0) * (v[`Wheels.${cap(w)}.TyrePressure`] ?? tyre.pressureIdeal ?? 25);
    const loadedRadius = tyre.radius - (axle.load + axle.unsprungMass * 9.81) / stiffness;
    axles[w] = { axle, m: axle.measure(given(v, w), loadedRadius), tyre, disc: null, loadedRadius, stiffness };
  }
  return { car: game, axles, data, values: v };
}

/** The floor's segments: what the scene draws that it does not draw without a floor. */
export function floorSegs(scene) {
  const key = s => JSON.stringify([s.kind, s.width, s.a, s.b]);
  const without = new Map();
  for (const s of buildScene({ ...scene, car: { ...scene.car, floor: null } })) without.set(key(s), (without.get(key(s)) ?? 0) + 1);
  return buildScene(scene).filter(s => {
    const n = without.get(key(s));
    if (n) { without.set(key(s), n - 1); return false; }
    return true;
  });
}

/** page.js measureRows' own rake (the Measurements table), run from its source on a scene at rest. */
export function pageRake(scene) {
  // Task 11: the page's rake is given.js rakeOf, shared with the run analysis' setup tool
  assert.match(readFileSync('js/setups/page.js', 'utf8'), /\n {2}const \{ rake, pitchDeg \} = rakeOf\(S\.game, M\);\n/, 'page.js measureRows has its rake');
  return rakeOf(scene.car, scene.axles).rake;
}

// Drive round 112: in press and lift the body stops on the drawn floor, so neither the floor nor the ride heights go
// through the ground. Drive round 113: only on its plane at the two axles, not on the drawn rectangle's ends. Drive round
// 121 (the 306), round 124 (every car): on its real profile's hull at both sides, over the whole body (page.js floorPoints).
// Drive round 129: on each of its five lanes' hulls, at that lane's x.

/** page.js's own floorPoints, run from its source with the car as useGame leaves it (S.game.floorLanes, S.game.baseY). */
export function pageFloorPoints(S, L) {
  const at = pageSource.indexOf('\nfunction floorPoints(');
  assert.ok(at > 0, 'page.js has floorPoints');
  const fn = pageSource.slice(at, pageSource.indexOf('\n}\n', at) + 2);
  return new Function('S', 'floorHull', `${fn}\nreturn floorPoints;`)(S, floorHull)(L);
}

/** page.js's own floorContact (drive round 121), run from its source. */
export function pageFloorContact(touch, z) {
  const at = pageSource.indexOf('\nfunction floorContact(');
  assert.ok(at > 0, 'page.js has floorContact');
  const fn = pageSource.slice(at, pageSource.indexOf('\n}\n', at) + 2);
  return new Function(`${fn}\nreturn floorContact;`)()(touch, z);
}

/**
 * The body simulation of a car as page.js buildSim builds it (not welded, its tyres, its floor), on sceneAtRest's setup.
 * Drive round 129 fix 1: `floor` false, as buildSim with the Floor checkbox unticked: no floor points.
 */
export function pageSim(slug, surface = 'Tarmac', atMax = false, ringsAtMin = false, floor = true) {
  const scene = sceneAtRest(slug, surface, atMax, ringsAtMin), { car, axles, data, values: v } = scene, sims = {}, tyres = {};
  for (const w of ['front', 'rear']) {
    const A = cap(w);
    sims[w] = new AxleSim(axles[w].axle, { ring: v[`Suspensions.${A}.AdjusterRing`], k: v[`Suspensions.${A}.SpringStiffness`], toe: v[`Wheels.${A}.Toe`] ?? 0,
      slowBump: v[`Dampers.${A}.SlowBump`], slowRebound: v[`Dampers.${A}.SlowRebound`], fastBump: v[`Dampers.${A}.FastBump`], fastRebound: v[`Dampers.${A}.FastRebound`],
      arb: v[`Axles.${A}.ARBStiffness`] ?? car.arb?.[w] ?? 0 }, axles[w].m.travel);
    tyres[w] = { stiffness: axles[w].stiffness, damping: axles[w].tyre.damping || 450 };
  }
  const L = layout(scene);
  const points = floor ? pageFloorPoints({ game: car, data }, L) : [];
  return { scene, L, sim: new BodySim(car, sims, { zf: L.zf, zr: L.zr }, { welded: false, tyres, floor: points }) };
}

/**
 * A car pressed down on its centre line at z with the hand at its lowest (drive round 114: pull of minus
 * HAND_REACH_DOWN, the page's deepest; before, a pull of −1 m with the hand at its old cap), held in the page's small
 * steps: drive round 124, 4 s (2 s before), then half a second more, `drift` how far the body moved at either axle over
 * that half second (m). Then: `hand`, the hand's force over the whole weight (negative: down); `labels`, the ride-height
 * labels the view draws (rideLabels, with each wheel's body height as page.js simFrame hands it over from the snapshot);
 * `touch` (BodySim.floorTouch), `snap` (snapshot), `scene`, `L` and (drive round 129) `sim`. Drive round 129 fix 1: `floor`
 * false, the Floor checkbox unticked (pageSim).
 */
export function pressedFloor(slug, where, surface = 'Tarmac', atMax = false, floor = true) {
  const { scene, L, sim } = pageSim(slug, surface, atMax, false, floor);
  const z = { rear: L.zr, front: L.zf, middle: (L.zr + L.zf) / 2, cg: 0 }[where];
  sim.grab(0, z);
  sim.pull(-HAND_REACH_DOWN);
  for (let i = 0; i < 80; i++) sim.advance(0.05);
  const before = [L.zr, L.zf].map(zz => sim.bodyAt(0, zz));
  for (let i = 0; i < 10; i++) sim.advance(0.05);
  const drift = Math.max(...[L.zr, L.zf].map((zz, i) => Math.abs(sim.bodyAt(0, zz) - before[i])));
  return { scene, L, sim, drift, hand: sim.grabForce() / (sim.grabMax / 3), labels: pageLabels(scene, L, sim), touch: sim.floorTouch(), snap: sim.snapshot() };
}

/**
 * The ride-height labels the view draws for the simulation's moment, as page.js simFrame hands it over: each wheel's body
 * height from the snapshot (the static height moved by what the simulation did since its rest) and, since drive round
 * 121, the floor's contact (floorContact): which labels are grounded and the deepest floor point's depth under the ground.
 */
export function pageLabels(scene, L, sim) {
  const snap = sim.snapshot(), axles = {}, contact = pageFloorContact(sim.floorTouch(), { front: L.zf, rear: L.zr });
  for (const w of ['front', 'rear']) {
    const M = scene.axles[w], heights = {};
    // round 121 fix 1: the body's rise from where it rests on its suspension alone, as the floor's points are measured
    for (const c of snap.filter(q => q.w === w)) heights[c.side] = M.loadedRadius - M.m.travel + c.rise;
    axles[w] = { ...M, heights, grounded: contact.grounded[w] };
  }
  // round 121 fix 1: the scene a per-label give (contact.give), next to grounded
  return rideLabels({ car: scene.car, axles: Object.fromEntries(['front', 'rear'].map(w => [w, { ...axles[w], give: contact.give[w] }])) });
}

// drive round 121 fix 1: and at the centre of gravity (the body frame's origin), off the middle on every car
export const PRESSES = ['rear', 'front', 'middle', 'cg'];

/** The steering rod's length change a setup's toe gives on this axle, as Axle.measure works it out. */
export const rodOf = (axle, g) => (axle.hasToe ? axle.rodSign * (axle.values(g).toe || 0) : 0);

/**
 * Drive round 116: whether `travel` is a rest of this axle on setup `g` (given(): ring, k, toe): the spring and stops hold
 * the load there (|wheel force − load| at most 0.1 % of the load), or it is a real end of travel (the links reach no
 * further, so forces() throws just past it). -> true / false
 */
export function restHolds(axle, travel, g, load = axle.load + axle.springExtra) {
  const v = axle.values(g), rod = rodOf(axle, g);
  const off = axle.forces(travel, rod, v.ring, v.k).wheel - load;
  if (Math.abs(off) <= 1e-3 * Math.abs(load)) return true;
  for (const d of [-1e-4, 1e-4]) {
    try { axle.forces(travel + d, rod, v.ring, v.k); } catch { return true; }
  }
  return false;
}

/**
 * Drive round 114: the setups the press test runs, per car: the Tarmac and Gravel defaults, and each with every ring and
 * spring at its max. A setup whose rest the model does not find is left out and listed (`skipped`): one where the
 * spring and stops at the rest travel do not hold the corner's load (restHolds). Round 114 left out three (the i20's
 * front on Tarmac, the Fabia's front and rear on both surfaces, ring at its max: Axle.staticTravel searched only
 * ±150 mm and their rest is deeper in droop); since drive round 116 the search finds them, and none is left out.
 * `list`: the cars (all of them by default; carTests one).
 */
export function pressSetups(list = cars) {
  const run = [], skipped = [];
  for (const slug of list) {
    for (const surface of ['Tarmac', 'Gravel']) {
      for (const atMax of [false, true]) {
        const { axles, values } = sceneAtRest(slug, surface, atMax), name = `${slug} ${surface} ${atMax ? 'rings and springs at max' : 'default'}`;
        const lost = ['front', 'rear'].filter(w => !restHolds(axles[w].axle, axles[w].m.travel, given(values, w)));
        if (lost.length) skipped.push(`${name}: no rest found at the ${lost.join(' and ')} axle`);
        else run.push({ slug, surface, atMax, name });
      }
    }
  }
  return { run, skipped };
}

/**
 * A car lifted on its centre line at one axle by the page's largest lift (0.5 m; drive round 121: or `by`) and left to
 * settle, from a fresh simulation built as the page builds it: { sim, rest, now, lifted, L }, rest and now each wheel's tyre
 * load (N) by `${w} ${side}`, lifted how far the grabbed point of the body is above its rest after the settle (m), L its layout.
 */
export function liftedAt(slug, end, by = 0.5) {
  const { L, sim } = pageSim(slug);
  const load = () => Object.fromEntries(sim.snapshot().map(c => [`${c.w} ${c.side}`, c.tyre]));
  const rest = load();
  const z = end === 'rear' ? L.zr : L.zf, r = sim.restPose;
  sim.grab(0, z);
  sim.pull(by);
  for (let i = 0; i < 80; i++) sim.advance(0.05); // 4 s in the page's small steps
  return { sim, rest, now: load(), lifted: sim.bodyAt(0, z) - (r.y + r.p * z), L };
}

/** Axle.staticTravel as it stood before drive round 116: one bisection between −0.15 and +0.15 m. */
export function staticTravelBefore116(axle, ring, k, rod, load = axle.load + axle.springExtra) {
  const f = t => {
    try { return axle.forces(t, rod, ring, k).wheel - load; } catch { return t > 0 ? 1e12 : -1e12; }
  };
  let lo = -0.15, hi = 0.15, flo = f(lo);
  for (let i = 0; i < 44; i++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Every axle of every car on both surfaces: the default setup, and the default with its AdjusterRing at its min and max
 * and its SpringStiffness at its min and max (the four pairs), on the range the page gives each on that surface (as
 * page.js paramsFor merges it). -> [{ name, axle, g, fresh, toe }], `fresh()` a new Axle of the same car and side: the
 * kinematics solver starts from its last solution, so a travel worked out on an axle that solved other travels before
 * can differ in its last bits (1e-14 m) from one worked out on a new one, and the comparison below uses new ones.
 * `toe`: the axle's Toe setting on that surface ({ min, max }), or undefined where the car has none (fix 1).
 * `list`: the cars (all of them by default; carTests one).
 */
export function restSweep(list = cars) {
  const out = [];
  for (const slug of list) {
    const data = json(`setups-data/${slug}.json`), game = json(`setups-data/${slug}.game.json`).car;
    game.rideRef = rideRefOfLanes(rideLanes(data.body, game)); // drive round 124: as the page measures it (round 129 fix 1: the least lane)
    for (const surface of ['Tarmac', 'Gravel']) {
      const params = data.params.map(q => (q.bySurface?.[surface] ? { ...q, ...q.bySurface[surface] } : q));
      const v = data.setups.find(x => x.surface === surface).values;
      for (const w of ['front', 'rear']) {
        const axle = new Axle(game, w), A = cap(w), fresh = () => new Axle(game, w);
        const ring = params.find(q => q.id === `Suspensions.${A}.AdjusterRing`), k = params.find(q => q.id === `Suspensions.${A}.SpringStiffness`);
        const toe = params.find(q => q.id === `Wheels.${A}.Toe`);
        out.push({ name: `${slug} ${surface} ${w} default`, axle, g: given(v, w), fresh, toe });
        for (const [rn, rv] of ring ? [['min', ring.min], ['max', ring.max]] : [['car', undefined]]) {
          for (const [kn, kv] of k ? [['min', k.min], ['max', k.max]] : [['car', undefined]]) {
            out.push({ name: `${slug} ${surface} ${w} ring ${rn} spring ${kn}`, axle, g: { ...given(v, w), ring: rv, k: kv }, fresh, toe });
          }
        }
      }
    }
  }
  return out;
}

const sweepDone = new Map();
/**
 * Drive round 116 fix 1: restSweep() worked out once, for the tests below to share (each case as before, none left
 * out). Per case, in this order, as the tests did it one by one: `shared` and `again`, two calls in a row on the axle
 * the case shares with the others of its car, surface and side (as the page asks); `alone`, the same on a new axle;
 * `before`, staticTravelBefore116 on another new axle. -> [{ name, axle, g, fresh, toe, shared, again, alone, before }]
 * Car by car (the tests run on one car each): the cases of the car `slug`.
 */
export function sweepResults(slug) {
  if (sweepDone.has(slug)) return sweepDone.get(slug);
  sweepDone.set(slug, restSweep([slug]).map(c => {
    const v = c.axle.values(c.g), rod = rodOf(c.axle, c.g);
    const shared = c.axle.staticTravel(v.ring, v.k, rod), again = c.axle.staticTravel(v.ring, v.k, rod);
    const alone = c.fresh().staticTravel(v.ring, v.k, rod), before = staticTravelBefore116(c.fresh(), v.ring, v.k, rod);
    return { ...c, shared, again, alone, before };
  }));
  return sweepDone.get(slug);
}

/** The number of shipped setups over every car. */
export const setupCount = () => cars.reduce((n, slug) => n + json(`setups-data/${slug}.json`).setups.length, 0);

/** The lines of a list of cases that are the car `slug`'s (each line starts with its car's slug). */
export const ofCar = (lines, slug) => lines.filter(line => line.startsWith(`${slug} `));

// The cars whose bodies press and lift checks settling where the static measurement puts them.
export const PRESS_AND_LIFT_CARS = ['alfa-romeo-gta-1300-junior-1972', 'mini-cooper-s-1964', 'subaru-impreza-555-s3-1993', 'alpine-a110-1-8-1973',
  'skoda-fabia-rs-rally2-2022', 'fiat-131-abarth-1976', 'peugeot-306-ii-maxi-1997', 'peugeot-208-rally4',
  'lancia-037-evoluzione-2-1984', 'fiat-124-abarth-rally-16v-1974', 'lancia-delta-s4-1986', 'audi-quattro-gr4-1981',
  'lancia-delta-integrale-evoluzione-1992', 'citroen-xsara-wrc-2003', 'lancia-delta-s4-evo2-italtecnica-2021',
  'hyundai-i20-rally2-2021', 'peugeot-206-wrc-1999', 'volkswagen-polo-gti-r5-2018'];

// Drive round 124 (round 129 fix 1), the setups whose two ride-height labels at an axle differ. The Fiat 124's front: its
// lane 1 (right) 3.5 mm under lanes 2 and 3; the Fulvia's rear: lane 3 (left) 14.5 mm under lane 0 (right), its middle
// lane high; the 306's rear: lane 3 (left) 16.3 mm under the middle lane
export const RIDE_DIFFER = [
  'fiat-124-abarth-rally-16v-1974 Tarmac · Balanced front: left 81.5, right 78.0',
  'fiat-124-abarth-rally-16v-1974 Gravel · Balanced front: left 151.7, right 148.2',
  'lancia-fulvia-coupe-hf-1970 Tarmac · Balanced rear: left 219.4, right 233.9',
  'lancia-fulvia-coupe-hf-1970 Gravel · Balanced rear: left 281.8, right 296.3',
  'peugeot-306-ii-maxi-1997 Tarmac · Balanced rear: left 139.7, right 156.0',
  'peugeot-306-ii-maxi-1997 Gravel · Balanced rear: left 184.8, right 201.0'];

// Drive round 112, 114, 124 and 129 (fix 1), the presses. Reported, not tuned (fix 1): the Subaru pressed at its rear
// axle rests on its middle lane alone there, the lowest across its rear by 21 mm, so one lane carries what the two rails
// shared (round 129: 21.2 mm; rounds 124 to 128: 7.8 mm on the Stratos)
export const PRESS_DEEP = ['Tarmac default 11.8', 'Tarmac rings and springs at max 13.8', 'Gravel default 12.7', 'Gravel rings and springs at max 14.3']
  .map(c => `subaru-impreza-555-s3-1993 ${c.replace(/ [\d.]+$/, '')} pressed at the rear axle: lane 2 at z -1.65 ${c.match(/[\d.]+$/)[0]} mm into the ground`);
// drive round 129: the cases that do not reach the ground at a whole axle. The Alfa pressed between the axles rolls onto
// its front left and rear right (its lanes are not the same left and right) and reads red there alone; the 306 with
// rings and springs at max pressed at the rear axle rolls onto its rear left, its rear right not on the ground. Fix 1:
// the same cases, the readings now its own side's lanes (round 129: the Alfa's '32 mm red, −17 mm, 55 mm, 6 mm red' on
// Tarmac and '29 mm red, −17 mm, 58 mm, 8 mm red' on Gravel; the 306's '186 mm, 141 mm, 38 mm red, −7 mm')
export const PRESS_NOT_DOWN = [...['Tarmac', 'Gravel'].flatMap(surface => ['default', 'rings and springs at max'].flatMap(setup => ['middle', 'centre of gravity'].map(place =>
  `alfa-romeo-gta-1300-junior-1972 ${surface} ${setup} pressed at the ${place}: ${surface === 'Tarmac' ? '8 mm red, 5 mm, 30 mm, 30 mm red' : '7 mm red, 4 mm, 33 mm, 30 mm red'}`))),
'peugeot-306-ii-maxi-1997 Tarmac rings and springs at max pressed at the rear axle: 169 mm, 154 mm, 23 mm red, 31 mm'];
// the car with the deepest point of all the presses, and the car with the largest red reading
export const PRESS_DEEPEST_CAR = 'subaru-impreza-555-s3-1993';
export const PRESS_TOP_RED_CAR = 'lancia-fulvia-coupe-hf-1970';

// Drive round 113, 124 and 129, the lifts: on its Tarmac default, nine noses reach the ground lifted at the rear, one tail
// lifted at the front. Drive round 129: the Alfa's and the Mini's noses and the Fiat 124's tail no longer do (rounds 124
// to 128: eleven noses and two tails): what reached the ground there was outside the room between the wheels, which the
// lanes leave out
export const LIFT_ENDS = ['alpine-a110-1-8-1973 nose', 'alpine-a110-1-8-1973 tail', 'citroen-xsara-wrc-2003 nose',
  'hyundai-i20-rally2-2021 nose', 'lancia-037-evoluzione-2-1984 nose', 'lancia-stratos nose',
  'peugeot-206-wrc-1999 nose', 'peugeot-306-ii-maxi-1997 nose', 'skoda-fabia-rs-rally2-2022 nose', 'volkswagen-polo-gti-r5-2018 nose'];

// Drive round 116 fix 1: the cases of restSweep whose rest lies outside the old ±150 mm window (the three setups' five
// axles with rings and springs at max, and the Fabia's Tarmac front and rear with its ring at max and its spring at min)
export const OUTSIDE_OLD_WINDOW = ['hyundai-i20-rally2-2021 Tarmac front ring max spring max',
  'skoda-fabia-rs-rally2-2022 Tarmac front ring max spring min', 'skoda-fabia-rs-rally2-2022 Tarmac front ring max spring max',
  'skoda-fabia-rs-rally2-2022 Tarmac rear ring max spring min', 'skoda-fabia-rs-rally2-2022 Tarmac rear ring max spring max',
  'skoda-fabia-rs-rally2-2022 Gravel front ring max spring max', 'skoda-fabia-rs-rally2-2022 Gravel rear ring max spring max'];

/** The car a file of test/setupsAllCars/ is named after (`<slug>.test.js`), from its import.meta.url. */
export const carOfFile = url => basename(fileURLToPath(url), '.test.js');

/**
 * The checks that take seconds on each car, on the car the calling file is named after (carOfFile): the tests of
 * test/setupsAllCars.test.js that went over every car in one loop, each now on one car, its name led by the car's slug.
 * What they held for the cars together (counts, lists, the largest readings) is each car's own share here, and the rest
 * is checked in test/setupsAllCars.test.js, under the same test names.
 */
export function carTests(url) {
  const slug = carOfFile(url);
  if (!cars.includes(slug)) {
    test(`${slug}: a car of the site`, () => assert.fail(`test/setupsAllCars/${slug}.test.js names no car of data/index.json`));
    return;
  }
  const carTest = (name, fn) => test(`${slug}: ${name}`, fn);

  carTest('the free travel to each stop is the wheel travel from rest to where the stop starts to touch, along the geometry with the setup\'s steering rod', () => {
    const { data, axles } = load(slug);
    let checked = 0;
    data.setups.forEach((d, n) => {
      for (const w of ['front', 'rear']) {
        const ax = axles[w], g = given(d.values, w), rod = rodOf(ax, g), m = ax.measure(g, 0.3), st = ax.stopTravels(rod), label = `${slug} ${d.name} ${w}`;
        for (const [key, which, sign] of [['bump', 'up', 1], ['droop', 'down', -1]]) {
          const s = m[key];
          if (!s) continue;
          assert.notEqual(st[key], null, label);
          assert.ok(Math.abs(s.freeAtWheel - sign * (st[key] - m.travel)) < 1e-12, `${label} ${key}`);
          // on its own: the corner solved at rest plus the free travel has the stop just at its first touch
          const c = ax.compressionOf(ax.stops[which], ax.corner.solve(m.travel + sign * s.freeAtWheel, rod));
          assert.ok(Math.abs(c) < 1e-5, `${label} ${key}: ${c}`);
          // a stop pressed in at rest has a negative free travel, and only then
          assert.equal(s.compression > 0, s.freeAtWheel < 0, `${label} ${key}`);
          checked++;
        }
        ax.corner.solve(0, 0);
        if (n || !m.bump || !m.droop) continue;
        // the travel between the two stops is the same for every ring and spring (with the same toe)
        const A = cap(w), range = id => data.params.find(p => p.id === id);
        const ring = range(`Suspensions.${A}.AdjusterRing`), k = range(`Suspensions.${A}.SpringStiffness`);
        const total = m.bump.freeAtWheel + m.droop.freeAtWheel;
        for (const r of ring ? [ring.min, ring.max] : [undefined]) {
          for (const kk of k ? [k.min, k.max] : [undefined]) {
            const o = ax.measure({ ...g, ring: r ?? g.ring, k: kk ?? g.k }, 0.3);
            assert.ok(Math.abs(o.bump.freeAtWheel + o.droop.freeAtWheel - total) < 1e-9, `${label}: ring ${r}, spring ${kk}`);
          }
        }
      }
    });
    assert.ok(checked >= 2 * data.setups.length, `${checked} stops`);
  });

  carTest('every car: both axles solve, every default setup rests between its stops with sane numbers', () => {
    const { data, game, axles } = load(slug);
    for (const s of data.setups) {
      for (const w of ['front', 'rear']) {
        const m = axles[w].measure(given(s.values, w), 0.3);
        for (const k of ['travel', 'wheelRate', 'springRate', 'frequency', 'camber', 'toeOut', 'motionRatio']) {
          assert.ok(Number.isFinite(m[k]), `${slug} ${s.name} ${w}: ${k}`);
        }
        assert.ok(Math.abs(m.travel) < 0.11, `${slug} ${s.name} ${w}: travel ${m.travel}`);
        // one exception, pinned: the Alpine's front on its gravel and snow defaults (the same front
        // spring) is 0.999 Hz at its measured weight. At its data's weight that front rested 0.9 mm
        // into its droop stop (wheel rate 39,560 N/m, 2.74 Hz); at the measured weight, heavier in
        // front, it rests about 16 mm of wheel travel clear of the stop, on the soft spring alone
        // (5,804 N/m)
        if (slug === 'alpine-a110-1-8-1973' && ['Gravel · Balanced', 'Snow · Balanced'].includes(s.name) && w === 'front') {
          assert.ok(m.frequency > 0.999 && m.frequency < 1, `${slug} ${s.name} ${w}: ${m.frequency} Hz`);
        } else {
          assert.ok(m.frequency > 1 && m.frequency < 3.5, `${slug} ${s.name} ${w}: ${m.frequency} Hz`);
        }
        assert.ok(m.motionRatio > 0.15 && m.motionRatio < 1.05, `${slug} ${w}: motion ratio ${m.motionRatio}`);
        assert.ok(m.bump && m.droop, `${slug} ${w}: both stops`);
      }
    }
    assert.ok(game.mass > 500 && game.fuel.density === 0.74, slug);
  });

  // the live axle's roll and heave: test/setupsAllCars.test.js
  if (PRESS_AND_LIFT_CARS.includes(slug)) {
    carTest('press and lift: every car settles where the static measurement puts it, and a live axle rolls softer than it heaves', () => {
      const { data, game, axles } = load(slug);
      const v = data.setups[0].values, sims = {}, rest = {};
      for (const w of ['front', 'rear']) {
        const A = cap(w), g = given(v, w);
        rest[w] = axles[w].measure(g, 0.3).travel;
        sims[w] = new AxleSim(axles[w], { ...g, slowBump: v[`Dampers.${A}.SlowBump`], slowRebound: v[`Dampers.${A}.SlowRebound`],
          fastBump: v[`Dampers.${A}.FastBump`], fastRebound: v[`Dampers.${A}.FastRebound`], arb: v[`Axles.${A}.ARBStiffness`] }, rest[w]);
        assert.ok(Math.abs(sims[w].force(rest[w], 0) - axles[w].load) < 0.02 * axles[w].load, `${slug} ${w}: the table at rest`);
      }
      const wb = game.wheelbase;
      const sim = new BodySim(game, sims, { zf: wb * (1 - game.frontWeight), zr: -wb * game.frontWeight });
      for (const c of sim.snapshot()) assert.ok(Math.abs(c.travel - rest[c.w]) < 0.002, `${slug} ${c.w}: ${c.travel} against ${rest[c.w]}`);
    });
  }

  carTest("the body simulation balances about where the sprung loads balance: the centre of the data for a car without a measured split, wheelbase × (measured share − data's share) from it for one with", () => {
    // sprungLoads splits by running.frontShare and the positions are zf = wb (1 - frontWeight), zr = -wb frontWeight,
    // so the balance point is exactly wb (frontShare - frontWeight). (The cars whose balance point is in front of the
    // data's centre: test/setupsAllCars.test.js.)
    const { game } = load(slug);
    const z0 = bodyOf(slug).z0;
    if (game.running) assert.ok(Math.abs(z0 - game.wheelbase * (game.running.frontShare - game.frontWeight)) < 1e-9, `${slug}: ${z0}`);
    else assert.ok(Math.abs(z0) < 1e-9, `${slug}: ${z0}`);
  });

  carTest('drive round 129 fix 1: a floor of lanes shares the ground\'s stiffness over twice its largest lane\'s point count (ride points included), as the two rails of rounds 124 to 128; a floor without lanes over its point count, as before', () => {
    // every shipped car's page floor: twice its largest lane, ride points included (fewer than all its points)
    const { sim: car } = pageSim(slug), per = Object.values(Object.groupBy(car.floor, q => q.lane)).map(l => l.length);
    assert.equal(per.length, 5, slug);
    assert.deepEqual({ k: car.floorK, c: car.floorC }, floorRates(2 * Math.max(...per)), slug);
  });

  carTest('drive round 124 (round 129 fix 1: the least of the lanes): on every car and every shipped setup the ride height at rest is the lowest lane\'s height over the ground at each axle (the wheel centre\'s height plus the lane\'s ride value, rideLanes), the lower label of each axle reads it, and the two labels differ only where the lanes of the two sides do: the Fiat 124\'s front, the Fulvia\'s and the 306\'s rear', () => {
    let n = 0;
    const differ = [];
    const data = json(`setups-data/${slug}.json`);
    for (const setup of data.setups) {
      const scene = sceneAtRest(slug, setup.surface, false, false, setup.name), { car, axles } = scene;
      const labels = rideLabels(scene);
      for (const w of ['front', 'rear']) {
        // the body frame's origin sits -BaseY over the wheel centre, which is (loaded radius less travel) over the ground
        const centre = axles[w].loadedRadius - axles[w].m.travel, least = Math.min(...car.rideLanes[w].map(l => l.y));
        assert.ok(Math.abs(axles[w].m.rideHeight - (centre + least)) < 1e-12, `${slug} ${setup.name} ${w}: ${axles[w].m.rideHeight}, not ${centre + least}`);
        // each label the lowest of its side's lanes and the middle one, at rest the body level across the axle
        const side = sd => centre + Math.min(...car.rideLanes[w].filter(l => l.x === 0 || Math.sign(l.x) === sd).map(l => l.y));
        const two = labels.filter(l => l.axle === w);
        two.forEach(l => assert.equal(l.text, `${Math.round(side(l.side) * 1000)} mm`, `${slug} ${setup.name} ${w} ${l.side}`));
        // the lower of the two is the table's ride height
        assert.equal(`${Math.min(...two.map(l => Number(l.text.replace(' mm', ''))))} mm`, `${Math.round(axles[w].m.rideHeight * 1000)} mm`, `${slug} ${setup.name} ${w}`);
        if (two[0].text !== two[1].text) differ.push(`${slug} ${setup.name} ${w}: left ${(side(1) * 1000).toFixed(1)}, right ${(side(-1) * 1000).toFixed(1)}`);
      }
      n++;
    }
    // every shipped setup (44 over the cars: test/setupsAllCars.test.js)
    assert.equal(n, data.setups.length, 'every shipped setup');
    // this car's lines of RIDE_DIFFER, the Fiat 124's front, the Fulvia's and the 306's rear
    assert.deepEqual(differ, ofCar(RIDE_DIFFER, slug));
  });

  carTest('drive round 129 (fix 1): page.js useGame gives every car its lanes (floorLanes) in one place, game.floorLanes, its ride values per lane, game.rideLanes (rideLanes), and ride height the least of them (rideRefOfLanes); floorProfileFor, floorProfile and rideRefOfProfile are gone; the tests\' cars as the page\'s', () => {
    // (page.js's own source: test/setupsAllCars.test.js)
    const data = json(`setups-data/${slug}.json`), game = json(`setups-data/${slug}.game.json`).car;
    const lanes = rideLanes(data.body, game), want = rideRefOfLanes(lanes);
    assert.deepEqual(sceneAtRest(slug).car.floorLanes, floorLanes(data.body), slug);
    assert.deepEqual(sceneAtRest(slug).car.rideLanes, lanes, slug);
    assert.deepEqual(sceneAtRest(slug).car.rideRef, want, slug);
    assert.deepEqual(load(slug).game.rideRef, want, slug);
    assert.deepEqual(load(slug).axles.rear.rideRef, want.rear, slug);
  });

  carTest('drive round 124: rake does not change on any car: on every shipped setup of every car the page\'s rake is what it was at 44c6fcd, the plane\'s height at the rear axle less at the front (the body\'s tilt between the axles, 0 = level)', () => {
    let n = 0;
    const data = json(`setups-data/${slug}.json`);
    for (const setup of data.setups) {
      const scene = sceneAtRest(slug, setup.surface, false, false, setup.name), { car, axles } = scene;
      // before: the ride heights measured on the plane (planeRef), the rear's less the front's (on the 306 since round
      // 122 the same plane's tilt)
      const plane = planeRef(bodyFloor(data.body, car), car), before = w => axles[w].loadedRadius - axles[w].m.travel + plane[w];
      const rake = pageRake(scene);
      assert.ok(Math.abs(rake - (before('rear') - before('front'))) < 1e-12, `${slug} ${setup.name}: rake ${(rake * 1000).toFixed(3)} mm`);
      n++;
    }
    // every shipped setup (44 over the cars: test/setupsAllCars.test.js)
    assert.equal(n, data.setups.length, 'every shipped setup');
  });

  carTest('drive round 112, 114, 124 and 129 (fix 1): on every car, both surfaces, the default setups and every ring and spring at its max, pressed with the hand at its lowest at the rear axle, the front axle, between them or (round 121 fix 1) at the centre of gravity: it settles, no NaN, the body reaches the ground (the pressed axle\'s labels red; between the axles one axle\'s) on its lanes\' hull points and ride points only, no point more than 10 mm into it but the Subaru\'s middle lane pressed at the rear axle (to 14.3 mm); a label is red exactly when one of its own points is on the ground, no label reads under 0 mm, a red label reads its side\'s lowest ride point\'s simulated height plus its give, and the largest red reading is the Fulvia\'s 91 mm', () => {
    const { run, skipped } = pressSetups([slug]);
    // drive round 116: none left out (round 114 left out three, whose rest the search did not reach)
    assert.deepEqual(skipped, []);
    assert.equal(run.length, 4);
    const wrong = { weak: [], unsettled: [], nan: [], notDown: [], offHull: [], deep: [], redRule: [], negative: [], redReading: [] }, red = [];
    const mmOf = text => Number(text.replace('−', '-').replace(' mm', '')); // the page's minus sign is U+2212
    let deepest = { depth: 0 };
    // drive round 129 fix 1: 10 mm again (round 129: 22 mm), the ground's stiffness per point shared as over two rails
    // (floorShareCount)
    const DEEP_MM = 10;
    // this car's lines of the cases reported, not tuned (PRESS_DEEP), and of those that do not reach the ground at a whole
    // axle (PRESS_NOT_DOWN)
    const DEEP = ofCar(PRESS_DEEP, slug), NOT_DOWN = ofCar(PRESS_NOT_DOWN, slug);
    for (const { surface, atMax, name } of run) {
      const data = json(`setups-data/${slug}.json`), lanes = floorLanes(data.body), hulls = lanes.map(l => new Set(floorHull(l.profile).map(q => q.z)));
      for (const where of PRESSES) {
        const h = pressedFloor(slug, where, surface, atMax), place = { middle: 'middle', cg: 'centre of gravity' }[where] ?? `${where} axle`;
        const at = `${name} pressed at the ${place}`, z = { front: h.L.zf, rear: h.L.zr }, car = h.scene.car;
        // round 114 fix 1: the hand at its lowest pushes with its whole force, so a shorter reach fails here
        if (!(Math.abs(h.hand + HAND_FORCE_DOWN) < 1e-6 * HAND_FORCE_DOWN)) wrong.weak.push(`${at}: the hand ${h.hand.toFixed(4)} × the weight, not −${HAND_FORCE_DOWN}`);
        // drive round 124: it settles. Pressed on a few hull points a long way from the axles, the slowest takes a few seconds:
        // the Stratos with its rings and springs at their largest, pressed at an axle, moves 6.7 mm over the half second after
        // 2 s held, 2.2 mm after 3 s, 0.9 mm after 4 s (and as slowly on the plane's four stops before)
        if (!(h.drift < 0.0015)) wrong.unsettled.push(`${at}: still moving ${(h.drift * 1000).toFixed(2)} mm in half a second`);
        if (!h.snap.every(c => Object.values(c).every(v => typeof v !== 'number' || Number.isFinite(v))) || !h.touch.every(q => Number.isFinite(q.depth))) wrong.nan.push(at);
        assert.equal(h.labels.length, 4, at);
        const on = h.touch.filter(q => q.depth > 0);
        // drive round 129: the body rests on its lanes' hulls (the points the page stops it on), each at its lane's x, and
        // (fix 1) on its ride points, one per lane and axle at the axle (rideLanes); no point is pushed more than 10 mm into
        // the ground
        const ridePoint = q => ['front', 'rear'].some(w => q.z === z[w] && car.rideLanes[w].some(l => l.lane === q.lane));
        for (const q of on) {
          if (!(hulls[q.lane]?.has(q.z) || ridePoint(q)) || q.x !== lanes[q.lane].x) wrong.offHull.push(`${at}: a point at z ${q.z}, x ${q.x}, lane ${q.lane} on the ground`);
          if (!(q.depth <= DEEP_MM / 1000)) wrong.deep.push(`${at}: lane ${q.lane} at z ${q.z} ${(q.depth * 1000).toFixed(1)} mm into the ground`);
          if (q.depth > deepest.depth) deepest = { depth: q.depth, at: `${at}: lane ${q.lane} at z ${q.z}` };
        }
        const grounded = w => h.labels.filter(l => l.axle === w).every(l => l.grounded);
        if (where === 'front' || where === 'rear' ? !grounded(where) : !grounded('front') && !grounded('rear')) wrong.notDown.push(`${at}: ${h.labels.map(l => `${l.text}${l.grounded ? ' red' : ''}`).join(', ')}`);
        const contact = pageFloorContact(h.touch, z);
        for (const l of h.labels) {
          const other = l.axle === 'front' ? 'rear' : 'front', side = l.side > 0 ? 'left' : 'right';
          // round 121: a label's own points, on its side (round 129: or in the middle lane, x = 0) and nearer its axle than the other
          const own = on.filter(q => (q.x === 0 || Math.sign(q.x) === l.side) && Math.abs(q.z - z[l.axle]) < Math.abs(q.z - z[other]));
          if (!/^(\d+|−\d+) mm$/.test(l.text)) wrong.nan.push(`${at}: the ${l.axle} label ${side} reads ${l.text}`);
          if (l.grounded !== own.length > 0) wrong.redRule.push(`${at}: the ${l.axle} label ${side} ${l.grounded ? 'red' : 'not red'}, ${own.length} of its points on the ground`);
          // drive round 129 fix 1: no label reads under 0 mm, red or not (round 129: 52 red ones did, to −32 mm): it reads a
          // point the body stops on, and its give covers that point's depth
          if (/^−/.test(l.text)) wrong.negative.push(`${at}: the ${l.axle} label ${side} reads ${l.text}${l.grounded ? ' red' : ''}`);
          if (l.grounded) {
            red.push({ mm: mmOf(l.text), at: `${at}: the ${l.axle} label ${side}` });
            // round 129 fix 1 (C3): a red label reads its side's lowest ride point (its own side's lanes and the middle one,
            // floorPoints' h0 there, moved as the simulation moves a floor point) over the ground plus its give (the deepest of
            // its own points), within 1 mm
            const zz = z[l.axle], mine = car.rideLanes[l.axle].filter(e => e.x === 0 || Math.sign(e.x) === l.side);
            const lowest = Math.min(...mine.map(e => h.sim.floorHeight({ x: e.x, z: zz, h0: h.L.bodyY(zz) + e.y })));
            const want = (lowest + contact.give[l.axle][l.side]) * 1000;
            if (!(Math.abs(mmOf(l.text) - want) <= 1)) wrong.redReading.push(`${at}: the ${l.axle} label ${side} reads ${l.text}, its lowest ride point ${want.toFixed(2)} mm`);
          }
        }
      }
    }
    assert.deepEqual(wrong.notDown.filter(n => NOT_DOWN.includes(n)), NOT_DOWN);
    wrong.notDown = wrong.notDown.filter(n => !NOT_DOWN.includes(n));
    assert.deepEqual(wrong.deep, DEEP);
    wrong.deep = [];
    assert.deepEqual(wrong, { weak: [], unsettled: [], nan: [], notDown: [], offHull: [], deep: [], redRule: [], negative: [], redReading: [] });
    // the deepest point of all the presses: the Subaru on Gravel with rings and springs at max pressed at the rear axle, its
    // middle lane at z -1.65, 14.3 mm (round 129: 21.2 mm, the same point; rounds 124 to 128: 7.8 mm, the Stratos). Every
    // other car has no point deeper than DEEP_MM (wrong.deep above, none of its lines in PRESS_DEEP), so less deep
    if (slug === PRESS_DEEPEST_CAR) {
      assert.equal((deepest.depth * 1000).toFixed(1), '14.3');
      assert.equal(deepest.at, 'subaru-impreza-555-s3-1993 Gravel rings and springs at max pressed at the rear axle: lane 2 at z -1.65');
    } else assert.ok(deepest.depth <= DEEP_MM / 1000, `${(deepest.depth * 1000).toFixed(1)} mm`);
    // a red label does not read exactly 0 mm (round 121 fix 1 on the four stops at the axles): the body rests on points near
    // an axle, not at it, and the label reads its lowest ride point at the axle. Largest: the Fulvia on its Gravel default
    // (and with rings and springs at max) pressed in the middle, its rear right label 91 mm (round 129: 93 mm, its rear left
    // on Tarmac; rounds 124 to 128: 171 mm on the centre strip). Every other car reads less in red
    if (slug === PRESS_TOP_RED_CAR) {
      const top = Math.max(...red.map(r => r.mm));
      assert.equal(top, 91);
      assert.deepEqual(red.filter(r => r.mm === top).map(r => r.at), [
        'lancia-fulvia-coupe-hf-1970 Gravel default pressed at the middle: the rear label right',
        'lancia-fulvia-coupe-hf-1970 Gravel rings and springs at max pressed at the middle: the rear label right']);
    } else assert.deepEqual(red.filter(r => !(r.mm < 91)).map(r => `${r.at}: ${r.mm} mm`), []);
  });

  carTest('drive round 129 fix 1: with the floor out of press and lift, every car on both surfaces\' default setups pressed at the middle with the hand at its lowest goes lower than on its floor (which stopped it on every one), sits on its bump stop at every corner, and no label is red; each reads its floor\'s height, under the ground and so under 0 mm at least once on every car', () => {
    const wrong = [];
    let n = 0;
    for (const surface of ['Tarmac', 'Gravel']) {
      const on = pressedFloor(slug, 'middle', surface, false, true), off = pressedFloor(slug, 'middle', surface, false, false), at = `${slug} ${surface}`;
      const zm = (on.L.zr + on.L.zf) / 2, drop = on.sim.bodyAt(0, zm) - off.sim.bodyAt(0, zm);
      if (!(on.sim.floorForce > 0)) wrong.push(`${at}: not on its floor with it ticked`);
      if (!(drop > 0.02)) wrong.push(`${at}: only ${(drop * 1000).toFixed(1)} mm lower`);
      if (off.touch.length || off.sim.floorForce !== 0) wrong.push(`${at}: the floor in the contact`);
      if (off.labels.some(l => l.grounded)) wrong.push(`${at}: a red label`);
      if (!(Math.abs(off.hand + HAND_FORCE_DOWN) < 1e-6 * HAND_FORCE_DOWN)) wrong.push(`${at}: the hand ${off.hand}`);
      // the floor's points (as the page has them) under the ground: a label reading under 0 mm
      const under = pageFloorPoints({ game: off.scene.car, data: off.scene.data }, off.L).filter(q => off.sim.floorHeight(q) < 0);
      if (under.length && !off.labels.some(l => /^−\d+ mm$/.test(l.text))) wrong.push(`${at}: ${under.length} floor points under the ground, no label under 0 mm`);
      if (!under.length) wrong.push(`${at}: its floor not under the ground`);
      // on the bump stop at every corner (the rubber pushing: snapshot stops.bump)
      for (const c of off.snap) {
        if (!(c.stops.bump > 0)) {
          const st = off.scene.axles[c.w].axle.stopTravels();
          wrong.push(`${at} ${c.w} ${c.side > 0 ? 'left' : 'right'}: not on its bump stop, ${((st.bump - c.travel) * 1000).toFixed(1)} mm of travel left to it, ${(c.force / 1000).toFixed(2)} kN at the wheel`);
        }
      }
      n++;
    }
    // both surfaces (40 over the 20 cars)
    assert.equal(n, 2);
    assert.deepEqual(wrong, []);
  });

  carTest('drive round 113, 124 and 129: every car lifted 0.5 m at the rear axle or at the front axle leaves the ground there and pivots on its other axle\'s tyres, and where its far end reaches the ground on that end too: one station beyond the other axle, each point on its lane\'s hull (its nose lifted at the rear, its tail at the front); with nothing on the floor those tyres carry within 1 % of their load at rest, with the end on it less', () => {
    // drive round 124: every car stops on its real profile, nose and tail included (round 121: the 306 alone), so a car
    // whose nose or tail is low enough, or reaches far enough beyond the axle, puts it on the ground before the hand's 0.5 m
    const wrong = [], ends = [];
    // drive round 129: each lane's hull, at that lane's x
    const lanes = floorLanes(json(`setups-data/${slug}.json`).body), hulls = lanes.map(l => new Set(floorHull(l.profile).map(q => q.z)));
    for (const [end, other] of [['rear', 'front'], ['front', 'rear']]) {
      const { sim, rest, now, lifted, L } = liftedAt(slug, end), at = `${slug} lifted at the ${end}`;
      // fix 1: the lift really happened (the hand's spring sags under the load: 0.45 m at the least)
      if (!(lifted > 0.3)) wrong.push(`${at}: the body only ${(lifted * 1000).toFixed(0)} mm above its rest there`);
      const on = sim.floorTouch().filter(q => q.depth > 0), stations = [...new Set(on.map(q => q.z))];
      const beyond = z => (end === 'rear' ? z > L.zf : z < L.zr);
      if (!stations.length) {
        if (sim.floorForce !== 0) wrong.push(`${at}: ${(sim.floorForce / 9.81).toFixed(1)} kg on the floor, no point touching`);
      } else {
        ends.push(`${slug} ${end === 'rear' ? 'nose' : 'tail'}`);
        // drive round 129: one station, each point on its own lane's hull at that lane's x (rounds 124 to 128: both sides)
        if (stations.length !== 1 || !on.every(q => hulls[q.lane].has(q.z) && q.x === lanes[q.lane].x) || !beyond(stations[0]) || !(sim.floorForce > 0)) {
          wrong.push(`${at}: ${(sim.floorForce / 9.81).toFixed(1)} kg on the floor at z ${stations.join(', ')} (${on.length} points)`);
        }
      }
      for (const side of [1, -1]) {
        const k = `${other} ${side}`, r = rest[k], n = now[k];
        if (stations.length ? !(n < r) : !(Math.abs(n / r - 1) <= 0.01)) {
          wrong.push(`${at}: the ${other} ${side > 0 ? 'left' : 'right'} tyre ${(n / 9.81).toFixed(1)} kg, at rest ${(r / 9.81).toFixed(1)} kg`);
        }
      }
    }
    assert.deepEqual(wrong, []);
    // this car's lines of LIFT_ENDS: the ends that reach the ground
    assert.deepEqual(ends, ofCar(LIFT_ENDS, slug));
  });

  carTest('drive round 129 (fix 1): on every car the floor points (page.js floorPoints) are each on one lane\'s x at a point of that lane\'s hull (floorHull), lane 0 first, each with its lane and its height over the ground as before, then (fix 1) its ride points, one per lane and axle with a ride value, at the axle, as high as the label reads; every lane with a point has at least one, nose and tail included; the lines drawn along the car are at the lanes\' x', () => {
    const scene = sceneAtRest(slug), { car, data } = scene, L = layout(scene), lanes = floorLanes(data.body);
    const all = pageFloorPoints({ game: car, data }, L), pts = all.filter(p => !p.ride);
    const baseY = z => car.baseY.rear + (car.baseY.front - car.baseY.rear) * (z - L.zr) / (L.zf - L.zr);
    const want = lanes.flatMap((l, lane) => floorHull(l.profile).map(({ z, y }) => ({ x: l.x, y, z, lane })));
    assert.equal(pts.length, want.length, slug);
    assert.deepEqual(all.slice(0, pts.length), pts, `${slug}: the hull's points first`);
    pts.forEach((p, i) => {
      assert.deepEqual([p.x, p.z, p.lane], [want[i].x, want[i].z, want[i].lane], `${slug} ${i}`);
      assert.ok(Math.abs(p.h0 - (L.bodyY(p.z) - baseY(p.z) + want[i].y)) < 1e-12, `${slug} ${i}: h0 ${p.h0}`);
    });
    // fix 1: the ride points, the front axle's lanes then the rear's, each at its lane's x and the axle's z, h0 the body's
    // static height there plus the lane's ride value (from the wheel centre): what the label of its side reads at rest
    const rides = all.slice(pts.length), wantRides = ['front', 'rear'].flatMap(w => car.rideLanes[w].map(l => ({ ...l, w, z: w === 'front' ? L.zf : L.zr })));
    assert.ok(wantRides.length >= 8, `${slug}: ${wantRides.length} ride points`);
    assert.equal(rides.length, wantRides.length, slug);
    rides.forEach((p, i) => {
      const r = wantRides[i];
      assert.deepEqual([p.x, p.z, p.lane, p.ride], [lanes[r.lane].x, r.z, r.lane, r.w], `${slug} ride ${i}`);
      assert.ok(Math.abs(p.h0 - (L.bodyY(r.z) + r.y)) < 1e-12, `${slug} ride ${i}: h0 ${p.h0}`);
    });
    lanes.forEach((l, k) => {
      const own = pts.filter(p => p.lane === k);
      if (!l.profile.length) { assert.equal(own.length, 0, `${slug} lane ${k}`); return; }
      assert.ok(own.length >= 1 && own.every(p => p.x === l.x), `${slug} lane ${k}`);
      // its first and last point: the nose and the tail of that lane
      assert.deepEqual([own[0].z, own.at(-1).z], [l.profile[0].z, l.profile.at(-1).z], `${slug} lane ${k}`);
    });
    // drawn: every piece along the car at one lane's x, as many at each as that lane has points less one
    const along = floorSegs(scene).filter(s => s.a[0] === s.b[0]);
    for (const l of lanes.filter(q => q.profile.length)) assert.equal(along.filter(s => s.a[0] === l.x).length, l.profile.length - 1, `${slug} ${l.x}`);
    assert.equal(along.length, lanes.reduce((n, l) => n + Math.max(0, l.profile.length - 1), 0), slug);
  });

  carTest('drive round 116: every car, both surfaces, every axle with its ring and spring at their min and max and on the default: the rest found holds the load or is a real end of travel', () => {
    // this car's cases (372 over the cars, each case once: test/setupsAllCars.test.js)
    const sweep = sweepResults(slug);
    const wrong = [];
    for (const { name, axle, g, shared: t } of sweep) {
      const v = axle.values(g);
      if (!restHolds(axle, t, g)) {
        const off = axle.forces(t, rodOf(axle, g), v.ring, v.k).wheel - (axle.load + axle.springExtra);
        wrong.push(`${name}: travel ${(t * 1000).toFixed(1)} mm, ${off.toFixed(0)} N off the load`);
      }
    }
    assert.deepEqual(wrong, []);
  });

  carTest('drive round 116: wherever the old ±150 mm search found the rest (every default among them), the new one gives exactly the same travel', () => {
    let same = 0;
    const changed = [], defaults = [], sweep = sweepResults(slug);
    for (const { name, axle, g, before, alone: now } of sweep) {
      // both on new axles (sweepResults)
      if (!restHolds(axle, before, g)) continue;
      if (name.endsWith(' default')) defaults.push(name);
      if (now === before) same++;
      else changed.push(`${name}: ${before} m before, ${now} m now`);
    }
    assert.deepEqual(changed, []);
    // its two surfaces' two axles (20 × 2 × 2 over the cars)
    assert.equal(defaults.length, 2 * 2, 'every default had its rest found before');
    // at least every case but those outside the old window (OUTSIDE_OLD_WINDOW): more than 300 over the cars
    // (test/setupsAllCars.test.js)
    assert.ok(same >= sweep.length - ofCar(OUTSIDE_OLD_WINDOW, slug).length, `${same} cases the same`);
  });

  carTest('drive round 116: the rest found does not depend on what the axle solved before (the Alpine\'s front, ring and spring at max, found its rest only every other time)', () => {
    // on one axle, one case after another as the page asks: each the same, to the last bit, as on a new axle
    const differ = [];
    for (const { name, shared, again, alone } of sweepResults(slug)) {
      if (shared !== alone || again !== alone) differ.push(`${name}: ${shared}, then ${again}, on a new axle ${alone}`);
    }
    assert.deepEqual(differ, []);
    // (the Alpine's front, the case that showed it: test/setupsAllCars.test.js)
  });

  carTest('drive round 116 fix 1: every rest outside the old ±150 mm window balances the load with the toe at either end of its range, on the axle as the page uses it and on a new one, and the walk past the window gives the same travel wherever the solver was left', () => {
    // this car's lines of OUTSIDE_OLD_WINDOW, no more, no fewer (7 over the cars, the three setups' five axles among them,
    // at least 10 toes tried: test/setupsAllCars.test.js)
    const out = sweepResults(slug).filter(c => Math.abs(c.alone) > 0.15);
    assert.deepEqual(out.map(c => c.name), ofCar(OUTSIDE_OLD_WINDOW, slug));
    const wrong = [];
    for (const { name, axle, g, fresh, toe } of out) {
      if (!toe || !axle.hasToe) continue;
      for (const [tn, tv] of [['min', toe.min], ['max', toe.max]]) {
        const gt = { ...g, toe: tv }, v = axle.values(gt), rod = rodOf(axle, gt), at = `${name} toe ${tn} (${tv})`;
        // on the shared axle, right after the default toe's search (so the solver starts wherever that one left it)
        axle.staticTravel(v.ring, v.k, rodOf(axle, g));
        const alone = fresh();
        for (const [where, ax] of [['shared', axle], ['new', alone]]) {
          // the force checked on the axle that found the rest, right after (its solver at that travel), and here the
          // load itself: these rests all lie where the force crosses it, not at an end of travel
          const t = ax.staticTravel(v.ring, v.k, rod), load = ax.load + ax.springExtra;
          let off;
          try { off = ax.forces(t, rod, v.ring, v.k).wheel - load; } catch { off = NaN; }
          if (!(Math.abs(off) <= 1e-3 * load)) wrong.push(`${at}, ${where} axle: travel ${(t * 1000).toFixed(1)} mm, ${off.toFixed(0)} N off the load`);
        }
      }
    }
    assert.deepEqual(wrong, []);
    // the walk past the window starts the geometry from the design position as the window's search does, whatever the
    // axle solved last (the window's search leaves it 300 mm away): the same travel, to the last bit, from each
    const moved = [];
    for (const { name, g, fresh, alone } of out) {
      for (const pre of [0.149, 0, -0.149, -0.2]) {
        const ax = fresh(), v = ax.values(g), rod = rodOf(ax, g);
        try { ax.forces(pre, rod, v.ring, v.k); } catch { continue; }
        const t = ax.restBeyond(alone < 0 ? -0.15 : 0.15, alone < 0 ? -1 : 1, rod, v.ring, v.k, ax.load + ax.springExtra);
        if (t !== alone) moved.push(`${name}, the solver last at ${pre * 1000} mm: ${t}, not ${alone}`);
      }
    }
    assert.deepEqual(moved, []);
  });
}
