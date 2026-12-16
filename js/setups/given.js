// The model's input from a car, its axles, a setup's values and the tyres: what the Setups page measures and what its
// replay is built from. No browser and no page state: the page (page.js) and code without a browser use the same.
//
// car: a car's game data (setups-data/<slug>.game.json's car, as the page holds it); axles: { front, rear } of Axle
// (derived.js) for that car; values: a setup's values by setting id; compound: a compound id of the car (one it does not
// have: its first).

const cap = w => w[0].toUpperCase() + w.slice(1);

/** The compound's tyres of the car: { front: { tyre }, rear: { tyre } }; a compound the car does not have: its first. */
function compoundOf(car, compound) {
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

/** What the simulation (AxleSim) takes of a setup for axle `which`: ring, spring, toe, the four dampers and the
 *  anti-roll bar's rate, the setup's, else the car's own, else 0. */
export function setupFor(car, which, values) {
  const A = cap(which), v = values;
  return {
    ring: v[`Suspensions.${A}.AdjusterRing`], k: v[`Suspensions.${A}.SpringStiffness`], toe: v[`Wheels.${A}.Toe`] ?? 0,
    slowBump: v[`Dampers.${A}.SlowBump`], slowRebound: v[`Dampers.${A}.SlowRebound`],
    fastBump: v[`Dampers.${A}.FastBump`], fastRebound: v[`Dampers.${A}.FastRebound`],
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
