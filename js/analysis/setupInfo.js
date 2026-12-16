// A setup of a car, for an AI program (Task 11, the spec's "Setup" group): its values with their range and default, and
// what the site's model of the car works out from them at rest, as the Setups page shows it; how the wheel rate and the
// motion ratio change along the wheel's travel (the page's suspension bars); the gearing as the Gearing page gives it;
// the tyres' grip data as raw game values; with some values changed, or against a second setup, the differences.
// Pure: no browser and no Node. It repeats no calculation: the numbers come from given.js (measuresOf, rakeOf, the
// page's own), derived.js (rideFrequency, stiffnessProfile, travelEnds, stopOn), model.js (check, options, settle),
// gearSync.js and gearing.js (the Gearing page's speeds).
//
// setupInfo({ car, setup, changes, against, travel }) -> answer
//   car: run.js carOf's (or a run's car with its slug): { slug, data, game, axles, gearing };
//   setup: { name, surface, values, compound };
//   changes: { <setting id>: value } (optional): the setup with these values changed; each must be one the car takes on
//     the setup's surface (in range, on a step, an option of the setting), else bad-request naming what it takes;
//   against: a second setup of the car (optional), compared with the first;
//   travel: true for alongTravel too (slow: about 0.3 to 0.6 s in Node, so 25 times that in the app).
//
// Given: what the page shows (a model value that is the page's own number) and what the checked model gives. Not given,
// with the reason (notKnown): the roll centre, the front and rear roll stiffness, the damping ratio, and camber and toe
// along the travel (the page gives them at rest only).

import { AnalysisError } from './errors.js';
import { round } from './measurements.js';
import { axleValues, compoundOf, measuresOf, rakeOf, rodOf } from '../setups/given.js';
import { rideFrequency, stiffnessAt, stiffnessProfile, stopOn, travelEnds } from '../setups/derived.js';
import { paramsForSurface } from '../setups/runsetup.js';
import { allOptions, check, isNumeric, options, settle } from '../setups/model.js';
import { applyToGearing, recordFromSetups } from '../gearSync.js';
import { defaultState } from '../state.js';
import { circumference, gearTops } from '../gearing.js';
import { fdValue } from '../charts/ladder.js';

const AXLES = ['front', 'rear'];
export const TRAVEL_STEP_MM = 10; // alongTravel: a point every this far from rest, both ways (mm)
const OPTIONS_MOST = 12; // the options a value lists at most (the rest are counted)

const bad = text => new AnalysisError('bad-request', text);
const quote = s => `"${s}"`;
const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);
/** A number to d decimals, as the Setups page rounds it (it shows fewer); null for none; never -0. */
const fixed = (v, d) => { if (!Number.isFinite(v)) return null; const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };
/** Every number in a plain object or list (the game's float32 values) to 4 significant digits, as measurements.js rounds. */
const tidy = x => (typeof x === 'number' ? round(x, 6) : Array.isArray(x) ? x.map(tidy)
  : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidy(v)])) : x);

export const NOT_KNOWN = Object.freeze({
  rollCentre: 'The roll centre is not worked out: neither the Setups page nor the checked part of the model gives it.',
  rollStiffness: 'The front and rear roll stiffness are not given: they need the anti-roll bars\' force while driving, whose scale in the '
    + 'forces at each wheel is 0.47 to 1.62 on the recorded runs, so it could not be checked. The wheel rates (springs and stops) are given.',
  dampingRatio: 'The damping ratio is not given: the dampers were never checked in the running game, and the model\'s damper force is '
    + '8 to 18 % lower than the forces at each wheel need on the recorded runs.',
  camberAndToeAlongTravel: 'Camber and toe along the travel are not given: the Setups page gives them at rest only.',
});

export const UNITS = Object.freeze({
  values: 'each setting: its value, its range (min, max) and step on this setup\'s surface, or its options, and the value of the default setup '
    + 'named in defaultsFrom; ids are Section.Axle.Name',
  weight_kg: 'the weight on the axle at rest with fuel and crew, as the model runs the car; weightShare_pct its share of the whole',
  rideHeight_mm: 'how far the body can drop at the axle before its floor touches the ground, the tyres\' squash under the car included',
  rake_mm: 'the body\'s tilt between the axles: positive with the rear higher; rakePitch_deg the same as an angle',
  wheelRate_kNpm: 'the stiffness at the wheel at rest (the spring through its motion ratio, as the Setups page shows it); with the bump stop '
    + 'touching at rest, the spring and the stop together (the stop\'s part is the model\'s rubber, not confirmed against the game), and '
    + 'springAloneWheelRate_kNpm the spring alone',
  motionRatio: 'how far the spring moves per unit of wheel movement, at rest',
  rideFrequency_Hz: 'how many times a second the body would bounce on the axle\'s springs without the dampers, at rest (with the bump stop '
    + 'when it touches at rest; springAloneRideFrequency_Hz the spring alone)',
  camber_deg: 'the wheel\'s camber at rest: the setting plus the geometry\'s change at that height; negative: the top of the wheel leans towards the car',
  toeIn_deg: 'each wheel\'s toe at rest; positive: toe-in, negative: toe-out',
  bumpStopFree_mm: 'wheel travel left from rest before the bump stop touches, with its share of the travel between the two stops; '
    + 'bumpStopTouching when it touches at rest: the share of the corner\'s weight it carries, its force and how far it is pressed',
  droopStopFree_mm: 'wheel travel left from rest before the droop stop (or strap) holds the wheel; droopStopToppedOut when it holds it at '
    + 'rest: the force with which it pulls the body down',
  tyreStiffness_kNpm: 'the tyre\'s vertical stiffness at this pressure (the game\'s carcass rate plus a gain per psi); tyreSquash_mm how far '
    + 'it is squashed at rest',
  wheelTravelAtRest_mm: 'where the wheel rests in its travel, from the design position of the game\'s geometry; positive: compressed',
  alongTravel: `per axle, columns of equal length, one entry every ${TRAVEL_STEP_MM} mm of wheel travel from rest (fromRest_mm, positive: `
    + 'compressed further) between the ends of the travel: the stiffness at the wheel with the stops (wheelRate_kNpm), the spring alone '
    + '(springAlone_kNpm), the motion ratio (null where the links do not reach), and which stop touches there (stop: "bump", "droop" or null); '
    + 'the Setups page draws these as its suspension bars. The stiffness is the change of the force at the wheel per metre, which also holds '
    + 'how the motion ratio changes, so at 0 it can differ by a few percent from atRest\'s wheelRate_kNpm (the spring times the motion ratio '
    + 'squared, as the page\'s table gives it). Where a stop touches it holds the model\'s rubber, whose force was not confirmed against the '
    + 'game (list_measurements: suspension.bumpStopForce); at the ends of the travel the rubber\'s force levels off or rises steeply, so a '
    + 'number there can be negative or very large',
  gearing: 'the Gearing page\'s numbers: each gear\'s overall ratio from the engine to the wheels, and the speed at the rev limit in it, with '
    + 'the tyres\' free radius times the loaded radius factor; on the recorded runs the engine\'s speed over the driven wheels\' speed matched '
    + 'these ratios within 1 % in 92 of 94 gears',
  tyres: 'the tyres\' data from the game\'s files: size, and grip as raw game values with the game\'s names (topic grip of the guide); how the '
    + 'game turns them into a force is not known',
  changed: 'the setup with the values asked for changed: what changed, and each number at rest that differs, as [before, after]',
  against: 'the second setup: the values that differ, as [this setup, the second], and each number at rest that differs, as [this, the second]',
});

// ------------------------------------------------------------------ the values

/** The default setup whose values stand as the defaults: the car's default setup of this surface, else its first. */
const defaultOf = (data, surface) => data.setups.find(d => d.surface === surface) ?? data.setups[0];

/** The setting's value as an answer gives it: a number to its step's decimals, an option's id. */
function shown(p, v) {
  if (v === undefined) return null;
  if (!isNumeric(p) || typeof v !== 'number') return v;
  return fixed(v, Math.min(6, decimalsOf(p.step)));
}
function decimalsOf(step) {
  if (!step) return 3;
  let d = 0;
  while (d < 6 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-9) d++;
  return d;
}

/** The values of a setup with their range, step or options, and default. */
function valuesOf(params, setup, def) {
  return params.map(p => {
    const out = { id: p.id, label: p.label, value: shown(p, setup.values[p.id]) };
    if (p.unit) out.unit = p.unit;
    if (isNumeric(p)) Object.assign(out, { min: p.min, max: p.max, step: p.step });
    else {
      const legal = options(p, setup.values);
      const label = legal.find(o => o.id === setup.values[p.id])?.label ?? allOptions(p).find(o => o.id === setup.values[p.id])?.label;
      if (label !== undefined && label !== setup.values[p.id]) out.valueLabel = label;
      out.options = legal.slice(0, OPTIONS_MOST).map(o => o.id);
      if (legal.length > OPTIONS_MOST) out.moreOptions = legal.length - OPTIONS_MOST;
    }
    out.default = shown(p, def.values[p.id]);
    return out;
  });
}

/** The setup with `changes` applied, checked: { values, changedIds, alsoChanged }. */
function withChanges(params, setup, changes) {
  if (changes === undefined || changes === null) return null;
  if (typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) {
    throw bad('"changes" is an object of setting ids and their new values, such as { "Suspensions.Front.SpringStiffness": 50000 }.');
  }
  const byId = new Map(params.map(p => [p.id, p]));
  const values = { ...setup.values };
  for (const [id, v] of Object.entries(changes)) {
    const p = byId.get(id);
    if (!p) {
      const near = params.map(q => q.id).filter(q => q.toLowerCase().includes(id.split('.').pop().toLowerCase())).slice(0, 4);
      throw bad(`The car has no setting "${id}".${near.length ? ` Settings with a similar name: ${list(near.map(quote))}.` : ''} The setup's values list every setting id.`);
    }
    if (isNumeric(p)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${id} takes a number${p.unit ? ` in ${p.unit}` : ''}, from ${p.min} to ${p.max} in steps of ${p.step}.`);
      const c = check(p, v);
      if (!c.ok) throw bad(`${id} takes ${p.min} to ${p.max}${p.unit ? ` ${p.unit}` : ''} on a ${setup.surface} setup, not ${v}.`);
      if (Math.abs(c.value - v) > 1e-9 * Math.max(1, Math.abs(v))) {
        throw bad(`${id} moves in steps of ${p.step}${p.unit ? ` ${p.unit}` : ''} from ${p.min}: ${v} is between two steps; the nearest is ${c.value}.`);
      }
      values[id] = c.value;
    } else {
      const legal = options(p, values);
      if (typeof v !== 'string' || !legal.some(o => o.id === v)) {
        throw bad(`${id} takes one of its options${p.dependsOn ? ` (with ${p.dependsOn} as it is)` : ''}: ${list(legal.slice(0, OPTIONS_MOST).map(o => quote(o.id)), 'or')}`
          + `${legal.length > OPTIONS_MOST ? ` and ${legal.length - OPTIONS_MOST} more` : ''}.`);
      }
      values[id] = v;
    }
  }
  // a choice that depends on another (calipers on discs, pads on calipers) follows it as in the game
  const settled = settle(params, values);
  const changedIds = Object.keys(changes);
  const alsoChanged = params.filter(p => !changedIds.includes(p.id) && settled[p.id] !== values[p.id]).map(p => p.id);
  return { values: settled, changedIds, alsoChanged };
}

// ------------------------------------------------------------------ the model at rest

/** The model's numbers at rest for these values: { car, front, rear } of flat numbers (and two small objects). */
function atRest(car, values, compound) {
  const M = measuresOf({ car: car.game, axles: car.axles, values, compound });
  const all = 2 * (car.axles.front.cornerMass + car.axles.rear.cornerMass);
  const out = {};
  for (const w of AXLES) {
    const { m } = M[w], axle = car.axles[w], kg = 2 * axle.cornerMass;
    const touching = !!(m.bump && m.bump.compression > 0);
    const total = m.bump && m.droop ? m.bump.freeAtWheel + m.droop.freeAtWheel : null;
    const share = free => (total > 0 ? Math.min(100, Math.round(100 * free / total)) : undefined);
    const a = { weight_kg: fixed(kg, 0), weightShare_pct: fixed(100 * kg / all, 1) };
    if (m.rideHeight !== null) a.rideHeight_mm = fixed(m.rideHeight * 1000, 1);
    // the page's wheel rate and ride frequency: the spring alone, with the bump stop when it touches at rest
    a.wheelRate_kNpm = fixed((touching ? m.wheelRate : m.springRate) / 1000, 1);
    if (touching) a.springAloneWheelRate_kNpm = fixed(m.springRate / 1000, 1);
    a.motionRatio = fixed(m.motionRatio, 3);
    a.rideFrequency_Hz = fixed(touching ? m.frequency : rideFrequency(m.springRate, axle.sprungMass), 2);
    if (touching) a.springAloneRideFrequency_Hz = fixed(rideFrequency(m.springRate, axle.sprungMass), 2);
    a.camber_deg = fixed(m.camber, 2);
    a.toeIn_deg = fixed(-m.toeOut, 2);
    if (m.bump) {
      if (touching) {
        a.bumpStopTouching = { carries_pct: Math.round(m.bump.share * 100), force_N: Math.round(m.bump.force), into_mm: fixed(m.bump.compression * 1000, 1) };
      } else {
        a.bumpStopFree_mm = fixed(m.bump.freeAtWheel * 1000, 0);
        const s = share(m.bump.freeAtWheel);
        if (s !== undefined) a.bumpStopFree_pct = s;
      }
    }
    if (m.droop) {
      if (m.droop.compression > 0) a.droopStopToppedOut = { pullsDown_N: Math.round(m.droop.force) };
      else {
        a.droopStopFree_mm = fixed(m.droop.freeAtWheel * 1000, 0);
        const s = share(m.droop.freeAtWheel);
        if (s !== undefined) a.droopStopFree_pct = s;
      }
    }
    a.tyreStiffness_kNpm = fixed(M[w].stiffness / 1000, 0);
    a.tyreSquash_mm = fixed(M[w].squash * 1000, 1);
    if (M[w].disc) Object.assign(a, { brakeDiscDiameter_mm: Math.round(M[w].disc.diameter * 1000), brakeDiscThickness_mm: Math.round(M[w].disc.thickness * 1000) });
    a.wheelTravelAtRest_mm = fixed(m.travel * 1000, 1);
    out[w] = a;
  }
  const { rake, pitchDeg } = rakeOf(car.game, M);
  out.car = { weight_kg: fixed(all, 0), rake_mm: fixed(rake * 1000, 0), rakePitch_deg: fixed(pitchDeg, 2) };
  return { numbers: out, M };
}

/** The stiffness and the motion ratio along each wheel's travel (the page's suspension bars), per axle as columns. */
function alongTravel(car, values, M) {
  const out = {};
  for (const w of AXLES) {
    const axle = car.axles[w], a = axle.values(axleValues(w, values)), rod = rodOf(axle, w, values);
    const rest = M[w].m.travel, stops = axle.stopTravels(), ends = travelEnds(stops, rest);
    const profile = stiffnessProfile(axle, { ring: a.ring, k: a.k, rod }, ends);
    const spring = { ...profile, rate: profile.spring };
    const step = TRAVEL_STEP_MM / 1000;
    const col = { fromRest_mm: [], wheelRate_kNpm: [], springAlone_kNpm: [], motionRatio: [], stop: [] };
    const from = Math.ceil((ends.lo - rest) / step - 1e-9), to = Math.floor((ends.hi - rest) / step + 1e-9);
    for (let k = from; k <= to; k++) {
      const t = rest + k * step;
      let ratio = null;
      try { ratio = axle.motionRatio(t, rod); } catch { /* past what the links reach: not known there */ }
      col.fromRest_mm.push(k * TRAVEL_STEP_MM);
      col.wheelRate_kNpm.push(fixed(stiffnessAt(profile, t) / 1000, 1));
      col.springAlone_kNpm.push(fixed(stiffnessAt(spring, t) / 1000, 1));
      col.motionRatio.push(ratio === null ? null : fixed(ratio, 3));
      col.stop.push(stopOn(stops, t));
    }
    out[w] = col;
  }
  return out;
}

/** The gearing of these values as the Gearing page gives it, or { notKnown }. */
function gearingOf(car, values, compound) {
  const g = car.gearing;
  if (!g) return { notKnown: `The site has no gearing data for the ${car.slug}, so its gearing is not known.` };
  const state = applyToGearing(g, defaultState(g), recordFromSetups(car.data.params, values, compound));
  const set = g.gear_sets[state.set], overall = fdValue(g, state);
  const radius = g.tyres[state.surface].free_radius;
  const tops = gearTops(set.gears, overall, circumference(radius, state.k), g.engine.redline);
  return {
    gearSet: set.label, revLimit_rpm: g.engine.redline, tyresOf: state.surface, rollingRadius_mm: fixed(radius * state.k * 1000, 1),
    gears: set.gears.map((gear, i) => ({ gear: i + 1, ratio: fixed(gear.value * overall, 3), topSpeed_kmh: fixed(tops[i], 1) })),
  };
}

/** The tyres of a compound: their size and grip data as the game's files hold them. */
function tyresOf(car, compound) {
  const c = compoundOf(car.game, compound);
  const one = ({ tyre }) => ({ code: tyre.code, model: tyre.model, width_mm: Math.round(tyre.width * 1000), diameter_mm: Math.round(tyre.radius * 2000),
    pressureIdeal_psi: tyre.pressureIdeal, grip: tidy(tyre.grip ?? null) });
  const id = car.game.compounds[compound] ? compound : Object.keys(car.game.compounds)[0];
  return { id, ofCar: car.data.compounds.map(x => x.id), front: one(c.front), rear: one(c.rear) };
}

/** Each number of `a` that differs from `b`'s (both atRest numbers): { <axle or car>: { key: [a, b] } }. */
function differences(a, b) {
  const out = {};
  for (const part of [...AXLES, 'car']) {
    const d = {};
    const keys = new Set([...Object.keys(a[part]), ...Object.keys(b[part])]);
    for (const k of keys) {
      const x = a[part][k] ?? null, y = b[part][k] ?? null;
      if (JSON.stringify(x) !== JSON.stringify(y)) d[k] = [x, y];
    }
    if (Object.keys(d).length) out[part] = d;
  }
  return out;
}

// ------------------------------------------------------------------ the answer

/** A setup's values and what the model works out from them (see the top of this file). Throws AnalysisError. */
export function setupInfo({ car, setup, changes, against, travel = false }) {
  const params = paramsForSurface(car.data.params, setup.surface || undefined);
  const def = defaultOf(car.data, setup.surface);
  const changed = withChanges(params, setup, changes);
  const rest = atRest(car, setup.values, setup.compound);
  const out = {
    car: car.slug,
    setup: { name: setup.name, surface: setup.surface, tyres: setup.compound },
    defaultsFrom: def.name,
    values: valuesOf(params, setup, def),
    atRest: rest.numbers,
    // slow (a few hundred of the model's force calculations per axle): only when asked for
    ...(travel ? { alongTravel: alongTravel(car, setup.values, rest.M) } : {}),
    gearing: gearingOf(car, setup.values, setup.compound),
    tyres: tyresOf(car, setup.compound),
    notKnown: { ...NOT_KNOWN },
  };
  if (changed) {
    const after = atRest(car, changed.values, setup.compound).numbers;
    out.changed = {
      values: [...changed.changedIds, ...changed.alsoChanged].map(id => ({ id, from: setup.values[id] ?? null, to: changed.values[id] })),
      ...(changed.alsoChanged.length ? { alsoChanged: `${list(changed.alsoChanged)} changed with it: the game's options of a part depend on the part it fits.` } : {}),
      atRest: differences(rest.numbers, after),
    };
    const gearsAfter = gearingOf(car, changed.values, setup.compound);
    if (JSON.stringify(gearsAfter) !== JSON.stringify(out.gearing)) out.changed.gearing = gearsAfter;
  }
  if (against) {
    const other = atRest(car, against.values, against.compound).numbers;
    const ids = params.map(p => p.id).filter(id => JSON.stringify(setup.values[id]) !== JSON.stringify(against.values[id]));
    out.against = {
      setup: { name: against.name, surface: against.surface, tyres: against.compound },
      values: ids.map(id => ({ id, this: setup.values[id] ?? null, other: against.values[id] ?? null })),
      atRest: differences(rest.numbers, other),
    };
    const gearsOther = gearingOf(car, against.values, against.compound);
    if (JSON.stringify(gearsOther) !== JSON.stringify(out.gearing)) out.against.gearing = gearsOther;
    if (against.compound !== setup.compound) out.against.tyres = against.compound;
  }
  out.units = travel ? UNITS : Object.fromEntries(Object.entries(UNITS).filter(([k]) => k !== 'alongTravel'));
  return out;
}
