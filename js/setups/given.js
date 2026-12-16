// The model's input from a car, its axles, a setup's values and the tyres: what the Setups page measures and what its
// replay is built from. No browser and no page state: the page (page.js) and code without a browser use the same.
//
// car: a car's game data (setups-data/<slug>.game.json's car, as the page holds it); axles: { front, rear } of Axle
// (derived.js) for that car; values: a setup's values by setting id; compound: a compound id of the car (one it does not
// have: its first).

import { Axle, bodyFloor, floorLanes, rideLanes, rideRefOfLanes } from './derived.js';

/** 'front' -> 'Front': an axle's name as the setting ids spell it. */
export const cap = w => w[0].toUpperCase() + w.slice(1);

/**
 * The car as the page and the analysis work with it: `car` (setups-data/<slug>.game.json's car) gets what is measured
 * on its `body` (setups-data/<slug>.json's body), in place, and its two axles are built on it. -> { car, axles }
 * - floor (bodyFloor), floorSlope: the floor's plane, fixed to the body (tilted on the cars whose body the game draws at
 *   a pitch), touching the lowest point of the game's body mesh in the middle strip between the axles. It gives the rake
 *   its level, the brake lights their place and the figures their floor; a body without a middle-strip value between the
 *   axles stops here.
 * - floorLanes (drive round 129): the floor as five lanes between the wheels, kept here alone: drawn, stopped on in press
 *   and lift and turned red per lane, all from this one list.
 * - rideLanes, rideRef (drive round 129 fix 1): ride height per lane and axle, the lane's lowest within one station of
 *   the axle, from the wheel centre (the hubs sit at BaseY in the body's frame): each label reads its own side's and the
 *   middle one, and the body stops on them too; the table's ride height is the lowest lane's, rideRef. An Axle reads
 *   rideRef, so measuresOf gives another ride height on a car without it.
 * - boxes: the collision boxes, not drawn; the replay's brake lights take their height from them. crew: where the
 *   people, the tank, the engine and the gearbox sit, and the floor's height.
 */
export function prepareCar(car, body) {
  car.floor = bodyFloor(body, car);
  car.floorSlope = car.floor.slope;
  car.floorLanes = floorLanes(body);
  car.rideLanes = rideLanes(body, car);
  car.rideRef = rideRefOfLanes(car.rideLanes);
  car.boxes = body.boxes;
  car.crew = { driverEye: body.driverEye, coDriverEye: body.coDriverEye, fuelTank: body.fuelTank, engine: body.engine, gearbox: body.gearbox,
    floorY: car.floor.y0 };
  return { car, axles: { front: new Axle(car, 'front'), rear: new Axle(car, 'rear') } };
}

/** The compound's tyres of the car: { front: { tyre }, rear: { tyre } }; a compound the car does not have: its first. */
export function compoundOf(car, compound) {
  return car.compounds[compound] ?? Object.values(car.compounds)[0];
}

/** What Axle.measure and Axle.values take of a setup for axle `which` ('front' | 'rear'). */
export function axleValues(which, values) {
  const A = cap(which);
  return {
    // a setting the car does not have stays undefined: the axle then uses the car's own value
    ring: values[`Suspensions.${A}.AdjusterRing`], k: values[`Suspensions.${A}.SpringStiffness`],
    camber: values[`Wheels.${A}.Camber`], toe: values[`Wheels.${A}.Toe`],
  };
}

/** The tyre's vertical stiffness (N/m): its deflated carcass plus a gain per psi of pressure. */
export function tyreStiffness(tyre, psi) {
  return tyre.stiffnessDeflated + (tyre.stiffnessPerPsi || 0) * (psi ?? tyre.pressureIdeal ?? 25);
}

/** The steering rod's length change the setup's toe gives this axle (an Axle), as Axle.measure works it out. */
export function rodOf(axle, which, values) {
  return axle.hasToe ? axle.rodSign * (axle.values(axleValues(which, values)).toe || 0) : 0;
}

/** The damper's knee speeds (m/s, at the damper) the setup sets for axle `which`: its Bump Transition and Rebound
 *  Transition, each undefined where the car has no such setting (the car's data's knee then: FastThresholdBump,
 *  FastThresholdRebound). -> { bump, rebound } */
export function setupKnees(values, which) {
  const A = cap(which), own = id => (Number.isFinite(values?.[id]) ? values[id] : undefined);
  return { bump: own(`Dampers.${A}.BumpTransition`), rebound: own(`Dampers.${A}.ReboundTransition`) };
}

/** What the simulation (AxleSim) takes of a setup for axle `which`: ring, spring, toe, the four dampers, their knee
 *  speeds (setupKnees) and the anti-roll bar's rate, the setup's, else the car's own, else 0. */
export function setupFor(car, which, values) {
  const A = cap(which), v = values, knees = setupKnees(v, which);
  return {
    ring: v[`Suspensions.${A}.AdjusterRing`], k: v[`Suspensions.${A}.SpringStiffness`], toe: v[`Wheels.${A}.Toe`] ?? 0,
    slowBump: v[`Dampers.${A}.SlowBump`], slowRebound: v[`Dampers.${A}.SlowRebound`],
    fastBump: v[`Dampers.${A}.FastBump`], fastRebound: v[`Dampers.${A}.FastRebound`],
    kneeBump: knees.bump, kneeRebound: knees.rebound,
    arb: v[`Axles.${A}.ARBStiffness`] ?? car.arb?.[which] ?? 0,
  };
}

/**
 * Each axle at rest on the setup: { front, rear }, each { m: Axle.measure's result, tyre, disc (the car's, null when it has
 * not the setup's), stiffness (the tyre's, N/m), squash (m), loadedRadius (m), ring (the adjuster ring measure() worked
 * with: the axle's own where the setup has none) }.
 */
export function measuresOf({ car, axles, values, compound }) {
  const comp = compoundOf(car, compound);
  const out = {};
  for (const w of ['front', 'rear']) {
    const tyre = comp[w].tyre;
    // the tyre squashes under the corner's weight: the wheel centre sits lower by that much
    const stiffness = tyreStiffness(tyre, values[`Wheels.${cap(w)}.TyrePressure`]);
    const squash = (axles[w].load + axles[w].unsprungMass * 9.81) / stiffness;
    const loadedRadius = tyre.radius - squash;
    const given = axleValues(w, values);
    const m = axles[w].measure(given, loadedRadius);
    const discId = values[`Brakes.${cap(w)}.Disc`];
    // drive round 149: the adjuster ring measure() worked with (the axle's own where the setup has none), for the 3D
    // view's springs: each scene's axles carry it (renderView, simFrame, drawMoment)
    out[w] = { m, tyre, disc: car.discs[discId] ?? null, stiffness, squash, loadedRadius, ring: axles[w].values(given).ring };
  }
  return out;
}

/** What replay.js needs: the car, its axles, per axle the setup (ring, spring, rod, anti-roll bar) and the tyres and
 *  their pressure; and the setup's front brake bias, which only the setup check reads (undefined for a car without the
 *  setting). */
export function replayGiven({ car, axles, values, compound }) {
  const comp = compoundOf(car, compound);
  const setup = {}, tyres = {}, pressure = {};
  for (const w of ['front', 'rear']) {
    const a = axles[w].values(axleValues(w, values));
    // the anti-roll bar's rate as the simulation takes it: the setup's, else the car's own
    setup[w] = { ring: a.ring, k: a.k, rod: rodOf(axles[w], w, values), arb: setupFor(car, w, values).arb };
    tyres[w] = comp[w].tyre;
    pressure[w] = values[`Wheels.${cap(w)}.TyrePressure`];
  }
  return { car, axles, setup, tyres, pressure, frontBias: values['Brakes.BrakesMain.FrontBias'] };
}

/**
 * The body's tilt between the axles at rest (the Setups page's Rake, and the run analysis' setup tool): the floor's plane
 * (bodyFloor, through the middle strip between the axles) at the rear axle less at the front, 0 = level. Since drive
 * round 124 ride height is not measured on that plane (round 129 fix 1: the least of the lanes' ride values at each
 * axle, rideLanes), so rake is not the rear ride height less the front's. car: as prepareCar leaves it; M: measuresOf's.
 * -> { rake (m, + the rear higher), pitchDeg (degrees, the same sign) }
 */
export function rakeOf(car, M) {
  const bodyAt = w => M[w].loadedRadius - M[w].m.travel - car.baseY[w];
  const rake = bodyAt('rear') - bodyAt('front') - car.floorSlope * car.wheelbase;
  return { rake, pitchDeg: Math.atan2(rake, car.wheelbase) * 180 / Math.PI };
}
