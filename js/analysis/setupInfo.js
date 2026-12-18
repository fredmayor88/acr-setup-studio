// A setup of a car, for an AI program: its values with their range and default, and
// what the site's model of the car works out from them at rest, as the Setups page shows it; how the wheel rate and the
// motion ratio change along the wheel's travel (the page's suspension bars); the gearing as the Gearing page gives it;
// the tyres' grip data as raw game values; with some values changed, or against a second setup, the differences.
// Pure: no browser and no Node. It repeats no calculation: the numbers come from given.js (measuresOf, rakeOf, the
// page's own), derived.js (rideFrequency, stiffnessProfile, travelEnds, stopOn), model.js (check, options, fitting: settle's
// choice for a part that no longer fits), gearSync.js and gearing.js (the Gearing page's speeds).
//
// setupInfo({ car, setup, changes, against, travel }) -> answer
//   car: run.js carOf's (or a run's car with its slug): { slug, data, game, axles, gearing };
//   setup: { name, surface, values, compound };
//   changes: { <setting id>: value } (optional): the setup with these values changed: a number for a setting of a range
//     (one outside the range or between two steps is taken as it is and marked legal: false), one of its options for a
//     setting of options (else bad-request naming them);
//   against: a second setup of the car (optional), compared with the first;
//   travel: true for alongTravel too: per axle, every TRAVEL_STEP_MM inside the travel where no stop touches (the setup
//     with its changes, when there are some); slow (about 0.3 to 0.6 s in Node, so 25 times that in the app).
// A value the page's own check (model.js problems) finds outside what the car takes is marked legal:
// false with its problem, and the answer's note says what is worked out from it is given all the same. With changes or
// against, values lists only the settings that differ. units holds only the fields the answer holds. The numbers are
// rounded as the Setups page shows them.
//
// save_setup (saveSetup.js) takes a setup with changes and the values not legal on a surface from here too
// (setupWithChanges, notLegalOn), so it resolves them exactly as this tool does.
//
// Given: what the page shows (a model value that is the page's own number) and what the checked model gives. Not given,
// with the reason (notKnown): the roll centre, the front and rear roll stiffness, the damping ratio, and camber and toe
// along the travel (the page gives them at rest only).

import { AnalysisError, pastTheLinks } from './errors.js';
import { round } from './measurements.js';
import { axleValues, compoundOf, measuresOf, rakeOf, rodOf } from '../setups/given.js';
import { rideFrequency, stiffnessAt, stiffnessProfile, stopOn, travelEnds } from '../setups/derived.js';
import { paramsForSurface } from '../setups/runsetup.js';
import { allOptions, check, fitting, isNumeric, options, problems } from '../setups/model.js';
import { applyToGearing, recordFromSetups } from '../gearSync.js';
import { defaultState } from '../state.js';
import { circumference, gearTops } from '../gearing.js';
import { fdValue } from '../charts/ladder.js';
import { fixed, list, quote } from './format.js';

const AXLES = ['front', 'rear'];
export const TRAVEL_STEP_MM = 10; // alongTravel: a point every this far from rest, both ways (mm)

const bad = text => new AnalysisError('bad-request', text);
/** A number to d decimals, as the Setups page rounds it (it shows fewer); null for none; never -0. */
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

// the free travel to the stops as atRest gives it: the page's own number
const FREE_ALONG = 'It is worked out along the linkage\'s geometry with the setup\'s toe, as the Setups page shows it.';
const UNITS = Object.freeze({
  values: 'each setting: its value, every value the game takes for it on this setup\'s surface, and the default setup\'s value '
    + '(defaultsFrom). A number: min, max and step, every step between them legal. Options: options, every one legal with the other values as '
    + 'they are; optionLabels, their names on the game\'s setup screen in the same order, when one differs from its id. A setting whose '
    + 'options depend on another (calipers on the disc, pads on the caliper): dependsOn, that setting\'s id; optionsBy, { <its option>: '
    + '[the options legal with it] } for each of its options; optionLabels then { <id>: <name> } for every id in options and optionsBy\'s '
    + 'lists (the keys are named in dependsOn\'s own entry). ids are Section.Axle.Name; legal: false, with its problem, for a value outside '
    + 'what the car\'s data takes (the Setups page\'s own check); with changes or against, only the settings that differ',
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
    + 'bumpStopTouching when it touches at rest: the share of the corner\'s weight it carries, its force and how far it is pressed. '
    + `${FREE_ALONG}`,
  droopStopFree_mm: 'wheel travel left from rest before the droop stop (or strap) holds the wheel; droopStopToppedOut when it holds it at '
    + `rest: the force with which it pulls the body down. ${FREE_ALONG}`,
  tyreStiffness_kNpm: 'the tyre\'s vertical stiffness at this pressure (the game\'s carcass rate plus a gain per psi); tyreSquash_mm how far '
    + 'it is squashed at rest',
  wheelTravelAtRest_mm: 'where the wheel rests in its travel, from the design position of the game\'s geometry; positive: compressed',
  alongTravel: `for the setup named in its "setup": per axle, columns of equal length, one entry every ${TRAVEL_STEP_MM} mm of wheel travel `
    + 'from rest (fromRest_mm, positive: compressed further), only inside the travel where no stop touches the wheel, which ends at '
    + 'atRest\'s droopStopFree_mm and bumpStopFree_mm, the free travel the Setups page shows; endsAt: what ends it on the droop side and '
    + 'on the bump side (a stop, or the end of the travel) and how far from rest that is. wheelRate_kNpm: the change of the spring\'s force at the wheel per metre of travel, which also holds how the motion '
    + 'ratio changes, so at 0 it can differ by a few percent from atRest\'s wheelRate_kNpm (the spring times the motion ratio squared); '
    + 'it is 0 where the spring is not compressed (far down the droop side it hangs loose), with a number in between where it starts to press; '
    + 'motionRatio: null where the links do not reach. The stops are left out: the force of their rubber was not confirmed against the game',
  gearing: 'the Gearing page\'s numbers: each gear\'s overall ratio from the engine to the wheels, and the speed at the rev limit in it, with '
    + 'the tyres\' free radius times the loaded radius factor; on the recorded runs the engine\'s speed over the driven wheels\' speed matched '
    + 'these ratios within 1 % in 92 of 94 gears',
  tyres: 'the tyres\' data from the game\'s files: size, and grip as raw game values with the game\'s names (topic grip of the guide); how the '
    + 'game turns them into a force is not known',
  changed: 'the setup with the values asked for changed: each setting whose value differs from the setup\'s, from and to (legal: false where the new value is outside what '
    + 'the car\'s data takes), and each number at rest that differs, as [before, after]; everyValueLegal: whether every value of the setup '
    + 'with the changes is one the car\'s data takes, and notLegal the ids of those that are not (the setup\'s own values included); alsoChanged: '
    + 'the settings the tool changed by itself because their option does not fit the part it goes on with the changes (a caliper on the disc, pads on the caliper), each from and to',
  against: 'the second setup: the values that differ, each as { id, this (this setup\'s value), other (the second setup\'s) }, and each number '
    + 'at rest that differs, as [this, the second]. The ranges and options in the answer\'s values are this setup\'s (for its surface); '
    + 'the second setup\'s value is legal for its own surface unless otherLegal is false (otherProblem says why)',
});
// a unit's text also stands for these fields
const UNIT_ALSO = { bumpStopFree_mm: ['bumpStopTouching'], droopStopFree_mm: ['droopStopToppedOut'] };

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

/** Why a value the page's check (model.js problems) finds wrong is wrong, in plain words. */
function problemOf(p, v) {
  if (v === undefined || v === null) return 'missing';
  if (isNumeric(p)) {
    if (typeof v !== 'number') return 'not a number';
    if (v < p.min - 1e-9 || v > p.max + 1e-9) return `outside its range, ${p.min} to ${p.max}${p.unit ? ` ${p.unit}` : ''}`;
    const c = check(p, v);
    if (!c.ok) return 'not a whole number';
    return `between two steps of ${p.step}${p.unit ? ` ${p.unit}` : ''}; the nearest is ${shown(p, c.value)}`;
  }
  return 'not one of its options';
}

/** The values the car's data does not take, by the Setups page's own check: Map(id -> problem). */
function notLegalOf(params, values) {
  const byId = new Map(params.map(p => [p.id, p]));
  return new Map(problems(params, values).map(x => [x.id, problemOf(byId.get(x.id), values[x.id])]));
}

/** For run_overview: the values of a setup of the car that its data does not take: [{ id, problem }]. */
export function notLegal(car, setup) {
  const params = paramsForSurface(car.data.params, setup.surface || undefined);
  return [...notLegalOf(params, setup.values)].map(([id, problem]) => ({ id, problem }));
}

/** For save_setup: each value the car's data does not take on `surface` (the Setups page's check before a save), with
 *  what it takes there: [{ id, value, problem, legal }], legal in words: the range and step, or every option. */
export function notLegalOn(car, surface, values) {
  const params = paramsForSurface(car.data.params, surface || undefined), byId = new Map(params.map(p => [p.id, p]));
  return [...notLegalOf(params, values)].map(([id, problem]) => {
    const p = byId.get(id);
    return { id, value: shown(p, values[id]), problem, legal: legalText(p, values) };
  });
}

/** What the setting `p` (with a surface's range) takes, in words, with the other values as they are: its range and step,
 *  or its options. */
export function legalText(p, values) {
  if (isNumeric(p)) return `${p.min} to ${p.max}${p.unit ? ` ${p.unit}` : ''} in steps of ${p.step}`;
  const legal = options(p, values);
  return legal.length ? list(legal.map(o => quote(o.id)), 'or') : 'no option with the other values as they are';
}

/** For save_setup: the setup with `changes` taken as the setup tool takes them (withChanges, with the ranges of the
 *  setup's own surface): { values, changed: [{ id, from, to }] (the settings sent whose value differs, as changed.values
 *  gives them), also: the parts the tool changed by itself because they no longer fit ([{ id, from, to }], withChanges'
 *  alsoChanged; save_setup refuses those, so they are not in changed) }. Without changes: the setup's values. Throws
 *  bad-request with the setup tool's sentences. */
export function setupWithChanges(car, setup, changes) {
  const c = withChanges(paramsForSurface(car.data.params, setup.surface || undefined), setup, changes);
  if (!c) return { values: { ...setup.values }, changed: [], also: [] };
  return { values: c.values, changed: c.changedIds.map(id => ({ id, from: setup.values[id] ?? null, to: c.values[id] })), also: c.alsoChanged };
}

/** The sentence on the settings the tool changed by itself (withChanges' alsoChanged). */
function alsoChangedText(also) {
  return `${list(also.map(x => `${x.id} from "${x.from}" to "${x.to}"`))} ${also.length > 1 ? 'were' : 'was'} changed by the tool: the game's options `
    + 'of a part depend on the part it fits, and the option before does not fit the part it goes on; the tool took the option of the same name '
    + 'for it, else its first, as the Setups page does.';
}

/** The values of a setup with every legal value (the range and step, or every option) and default; `only`: the ids to give
 *  (null: all). A setting whose options depend on another (dependsOn) gives them for every option of that setting too
 *  (optionsBy), so a change of both can be planned in one call. */
function valuesOf(params, values, def, only, wrong) {
  return params.filter(p => !only || only.has(p.id)).map(p => {
    const out = { id: p.id, label: p.label, value: shown(p, values[p.id]) };
    if (wrong.has(p.id)) Object.assign(out, { legal: false, problem: wrong.get(p.id) });
    if (p.unit) out.unit = p.unit;
    if (isNumeric(p)) Object.assign(out, { min: p.min, max: p.max, step: p.step });
    else {
      const legal = options(p, values);
      const label = legal.find(o => o.id === values[p.id])?.label ?? allOptions(p).find(o => o.id === values[p.id])?.label;
      if (label !== undefined && label !== values[p.id]) out.valueLabel = label;
      out.options = legal.map(o => o.id);
      if (p.dependsOn && p.optionsBy) {
        out.dependsOn = p.dependsOn;
        out.optionsBy = Object.fromEntries(Object.entries(p.optionsBy).map(([k, l]) => [k, l.map(o => o.id)]));
        // one name per id of the setting, whatever the other's value (a list per key would repeat them); the keys are the
        // other setting's options, named in its own entry: repeating its long ids here would cost about 2,000 characters
        const named = allOptions(p);
        if (named.some(o => o.label !== o.id)) out.optionLabels = Object.fromEntries(named.map(o => [o.id, o.label]));
      } else if (legal.some(o => o.label !== o.id)) out.optionLabels = legal.map(o => o.label);
    }
    out.default = shown(p, def.values[p.id]);
    return out;
  });
}

/** The setup with `changes` applied: { values, changedIds (those whose value differs from the setup's, in the settings' order: a whole
 *  setup sent as changes lists its differences), alsoChanged (the settings the tool changed by itself: [{ id, from, to }]) }. A
 *  number is taken as it is (legal: false when the car's data does not take it), unless it cannot be a real value (under half
 *  of the lowest or over twice the highest of a range that starts above 0: refused). The options are judged in the order of
 *  the car's settings, where a setting comes after the one its options depend on (as settle goes), so the order of the keys
 *  does not matter: an option asked for must be one of the setting's with the part it depends on as it will be (changed, as
 *  it is, or as the tool changes it); one not asked for that no longer fits is changed as settle changes it (model.js fitting) and
 *  named. A setting whose part was refused is not judged: the refusal says so. Every id and value refused is named in one
 *  refusal, so a whole setup built elsewhere is checked in one call. */
function withChanges(params, setup, changes) {
  if (changes === undefined || changes === null) return null;
  if (typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) {
    throw bad('"changes" is an object of setting ids and their new values, such as { "Suspensions.Front.SpringStiffness": 50000 }.');
  }
  const byId = new Map(params.map(p => [p.id, p]));
  const values = { ...setup.values }, refused = [];
  for (const [id, v] of Object.entries(changes)) {
    const p = byId.get(id);
    if (!p) {
      const near = params.map(q => q.id).filter(q => q.toLowerCase().includes(id.split('.').pop().toLowerCase())).slice(0, 4);
      refused.push(`The car has no setting "${id}".${near.length ? ` Settings with a similar name: ${list(near.map(quote))}.` : ''}`);
    } else if (isNumeric(p) && (typeof v !== 'number' || !Number.isFinite(v))) {
      refused.push(`${id} takes a number${p.unit ? ` in ${p.unit}` : ''}, from ${p.min} to ${p.max} in steps of ${p.step}.`);
    } else if (isNumeric(p) && p.min > 0 && (v < p.min / 2 || v > p.max * 2)) {
      // a number no setting could have: under half of the lowest or over twice the highest, where the range starts above 0
      refused.push(`${id} = ${v} cannot be a real value: its range is ${p.min} to ${p.max}${p.unit ? ` ${p.unit}` : ''}, and a number under half of the lowest or over twice the highest is refused.`);
    } else values[id] = v;
  }
  // the options, a part before the part on it: a caliper is judged with the disc it will have, pads with that caliper
  const unjudged = new Set(), alsoChanged = [];
  for (const p of params) {
    if (isNumeric(p) || p.kind === 'bool') continue;
    const asked = Object.hasOwn(changes, p.id), on = p.dependsOn && byId.get(p.dependsOn);
    if (on && unjudged.has(on.id)) {
      unjudged.add(p.id);
      if (asked) refused.push(`${p.id} is not checked: its options depend on ${on.id}, which ${Object.hasOwn(changes, on.id) && !unjudged.has(on.dependsOn) ? 'is refused' : 'is not checked either'}.`);
      continue;
    }
    const legal = options(p, values);
    if (asked) {
      const v = changes[p.id];
      if (typeof v === 'string' && legal.some(o => o.id === v)) continue;
      unjudged.add(p.id);
      const now = alsoChanged.find(x => x.id === on?.id);
      const dep = !on ? '' : ` (with ${on.id} ${Object.hasOwn(changes, on.id) ? 'as changed' : now ? `as it becomes, "${now.to}", with the new ${on.dependsOn}` : 'as it is'})`;
      refused.push(legal.length ? `${p.id} takes one of its options${dep}: ${list(legal.map(o => quote(o.id)), 'or')}.` : `${p.id} has no option${dep}.`);
    } else if (p.optionsBy && legal.length && !legal.some(o => o.id === values[p.id])) {
      // not asked for, and no longer fits its part: the one settle keeps (fitting), named in the answer
      const to = fitting(p, values);
      alsoChanged.push({ id: p.id, from: values[p.id], to });
      values[p.id] = to;
    }
  }
  if (refused.length) {
    throw bad(`${refused.join(' ')}${refused.some(x => x.startsWith('The car has no setting')) ? ' The setup\'s values list every setting id.' : ''}`);
  }
  const changedIds = params.map(p => p.id).filter(id => Object.hasOwn(changes, id) && JSON.stringify(values[id]) !== JSON.stringify(setup.values[id]));
  return { values, changedIds, alsoChanged };
}

// ------------------------------------------------------------------ the model at rest

/** The model's numbers at rest for these values, rounded as the Setups page shows them: { car, front, rear }. */
function atRest(car, values, compound) {
  const M = measuresOf({ car: car.game, axles: car.axles, values, compound });
  const all = 2 * (car.axles.front.cornerMass + car.axles.rear.cornerMass);
  const out = {};
  for (const w of AXLES) {
    const { m } = M[w], axle = car.axles[w], kg = 2 * axle.cornerMass;
    const touching = !!(m.bump && m.bump.compression > 0);
    const total = m.bump && m.droop ? m.bump.freeAtWheel + m.droop.freeAtWheel : null;
    const share = free => (total > 0 ? Math.min(100, Math.round(100 * free / total)) : undefined);
    const a = { weight_kg: fixed(kg, 0), weightShare_pct: fixed(100 * kg / all, 0) };
    if (m.rideHeight !== null) a.rideHeight_mm = fixed(m.rideHeight * 1000, 0);
    // the page's wheel rate and ride frequency: the spring alone, with the bump stop when it touches at rest
    a.wheelRate_kNpm = fixed((touching ? m.wheelRate : m.springRate) / 1000, 1);
    if (touching) a.springAloneWheelRate_kNpm = fixed(m.springRate / 1000, 1);
    a.motionRatio = fixed(m.motionRatio, 2);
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

/** What ends the free travel on one side, for endsAt: the stop as atRest gives it (its free travel, or that it touches at
 *  rest), or how far the end of the travel is. changed: with changes, the axle's part of changed.atRest; a number the
 *  change moved is named there, as the value after the change. */
function endOf(side, r, stop, end, changed) {
  const moved = key => changed && Object.hasOwn(changed, key);
  const where = key => (moved(key) ? 'changed.atRest, the value after the change' : 'atRest');
  if (side === 'bump' && r.bumpStopTouching) return `the bump stop: it touches at rest (bumpStopTouching in ${where('bumpStopTouching')})`;
  if (side === 'droop' && r.droopStopToppedOut) return `the droop stop: it holds the wheel at rest (droopStopToppedOut in ${where('droopStopToppedOut')})`;
  const key = `${side}StopFree_mm`;
  if (r[key] !== undefined) {
    return moved(key) ? `the ${side} stop: ${key} in changed.atRest (the value after the change, ${r[key]} mm) is how far from rest`
      : `the ${side} stop: ${key} in atRest (${r[key]} mm) is how far from rest`;
  }
  return `${stop != null ? `the ${side} stop` : 'the end of the travel'}, ${fixed(Math.abs(end) * 1000, 0)} mm from rest`;
}

/** The spring's stiffness at the wheel and the motion ratio along each wheel's travel where no stop touches it, per axle
 *  as columns, with what ends that travel on each side. The columns end inside the stops (Axle.stopTravels with the
 *  setup's steering rod), the ends of atRest's free travel. */
function alongTravel(car, values, { numbers, M }, changed = null) {
  const out = {};
  for (const w of AXLES) {
    const axle = car.axles[w], a = axle.values(axleValues(w, values)), rod = rodOf(axle, w, values), r = numbers[w];
    const rest = M[w].m.travel, stops = axle.stopTravels(rod), ends = travelEnds(stops, rest);
    const profile = stiffnessProfile(axle, { ring: a.ring, k: a.k, rod }, ends);
    // the spring alone: inside the free travel no stop adds to it
    const spring = { ...profile, rate: profile.spring };
    // where the free travel ends: the stop, where atRest's free travel ends (past it, where the stop touches at rest), else
    // the end of the travel
    const droopEnd = (stops.droop ?? stops.droopEnd ?? ends.lo) - rest, bumpEnd = (stops.bump ?? stops.bumpEnd ?? ends.hi) - rest;
    const lo = rest + droopEnd, hi = rest + bumpEnd;
    const step = TRAVEL_STEP_MM / 1000;
    const col = {
      endsAt: { droopSide: endOf('droop', r, stops.droop, droopEnd, changed && (changed[w] ?? {})),
        bumpSide: endOf('bump', r, stops.bump, bumpEnd, changed && (changed[w] ?? {})) },
      fromRest_mm: [], wheelRate_kNpm: [], motionRatio: [],
    };
    const from = Math.floor((lo - rest) / step + 1e-9) + 1, to = Math.ceil((hi - rest) / step - 1e-9) - 1;
    for (let k = from; k <= to; k++) {
      const t = rest + k * step;
      if (stopOn(stops, t)) continue;
      let ratio = null;
      try { ratio = axle.motionRatio(t, rod); } catch (e) { if (!pastTheLinks(e)) throw e; /* past what the links reach: not known there */ }
      col.fromRest_mm.push(k * TRAVEL_STEP_MM);
      col.wheelRate_kNpm.push(fixed(stiffnessAt(spring, t) / 1000, 1));
      col.motionRatio.push(ratio === null ? null : fixed(ratio, 2));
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
    gearSet: set.label, revLimit_rpm: g.engine.redline, radiusFromTyresFor: state.surface, rollingRadius_mm: fixed(radius * state.k * 1000, 1),
    gears: set.gears.map((gear, i) => ({ gear: i + 1, ratio: fixed(gear.value * overall, 3), topSpeed_kmh: fixed(tops[i], 1) })),
  };
}

/** The tyres of a compound: their size and grip data as the game's files hold them. The surface entries are left out:
 *  which surface each stands for is not known (research/game-assumptions.md). */
function tyresOf(car, compound) {
  const c = compoundOf(car.game, compound);
  const gripOf = g => { if (!g) return null; const { surfaceEfficiency, ...rest } = g; return tidy(rest); };
  const one = ({ tyre }) => ({ code: tyre.code, model: tyre.model, width_mm: Math.round(tyre.width * 1000), diameter_mm: Math.round(tyre.radius * 2000),
    pressureIdeal_psi: tyre.pressureIdeal, grip: gripOf(tyre.grip) });
  const id = car.game.compounds[compound] ? compound : Object.keys(car.game.compounds)[0];
  return { modelUses: id, ofCar: car.data.compounds.map(x => x.id), front: one(c.front), rear: one(c.rear) };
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

/** Every key of the objects in x, however deep. */
function keysIn(x, into = new Set()) {
  if (Array.isArray(x)) for (const v of x) keysIn(v, into);
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { into.add(k); keysIn(v, into); }
  return into;
}

/** The sentence on values the car's data does not take. */
function notLegalText(ids, whose) {
  return `${whose} ${ids.length === 1 ? 'value' : 'values'} ${list(ids)} ${ids.length === 1 ? 'is' : 'are'} outside what the car's data takes `
    + `(legal: false, with the problem). What the model works out from ${ids.length === 1 ? 'it' : 'them'} is given all the same, with the `
    + `${ids.length === 1 ? 'value as it is' : 'values as they are'}; the game was never checked with such values.`;
}

// ------------------------------------------------------------------ the answer

/** A setup's values and what the model works out from them (see the top of this file). Throws AnalysisError. */
export function setupInfo({ car, setup, changes, against, travel = false }) {
  const params = paramsForSurface(car.data.params, setup.surface || undefined);
  const def = defaultOf(car.data, setup.surface);
  const changed = withChanges(params, setup, changes);
  const rest = atRest(car, setup.values, setup.compound);
  const wrong = notLegalOf(params, setup.values);
  const againstIds = against ? params.map(p => p.id).filter(id => JSON.stringify(setup.values[id]) !== JSON.stringify(against.values[id])) : [];
  const only = changed || against ? new Set([...(changed ? [...changed.changedIds, ...changed.alsoChanged.map(x => x.id)] : []), ...againstIds]) : null;
  const notes = [];
  if (wrong.size) notes.push(notLegalText([...wrong.keys()], 'This setup\'s'));
  const out = {
    car: car.slug,
    setup: { name: setup.name, surface: setup.surface, tyresForSurface: setup.compound },
    defaultsFrom: def.name,
    values: valuesOf(params, setup.values, def, only, wrong),
    atRest: rest.numbers,
    gearing: gearingOf(car, setup.values, setup.compound),
    tyres: tyresOf(car, setup.compound),
    notKnown: { ...NOT_KNOWN },
  };
  if (changed) {
    const after = atRest(car, changed.values, setup.compound);
    const wrongAfter = notLegalOf(params, changed.values);
    const ids = [...changed.changedIds, ...changed.alsoChanged.map(x => x.id)];
    // a whole setup built elsewhere is checked in one call: whether every value of the setup with the changes is legal, first
    out.changed = {
      everyValueLegal: !wrongAfter.size,
      ...(wrongAfter.size ? { notLegal: params.map(p => p.id).filter(id => wrongAfter.has(id)) } : {}),
      values: ids.map(id => ({ id, from: setup.values[id] ?? null, to: changed.values[id],
        ...(wrongAfter.has(id) ? { legal: false, problem: wrongAfter.get(id) } : {}) })),
      ...(ids.length ? {} : { same: 'Every value asked for is the setup\'s own: nothing changed.' }),
      ...(changed.alsoChanged.length ? { alsoChanged: alsoChangedText(changed.alsoChanged) } : {}),
      atRest: differences(rest.numbers, after.numbers),
    };
    const gearsAfter = gearingOf(car, changed.values, setup.compound);
    if (JSON.stringify(gearsAfter) !== JSON.stringify(out.gearing)) out.changed.gearing = gearsAfter;
    const newWrong = ids.filter(id => wrongAfter.has(id));
    if (newWrong.length) notes.push(notLegalText(newWrong, 'The changed'));
    // slow (a few hundred of the model's force calculations per axle): only when asked for
    if (travel) out.alongTravel = { setup: `${setup.name}, with the changes`, ...alongTravel(car, changed.values, after, out.changed.atRest) };
  } else if (travel) out.alongTravel = { setup: setup.name, ...alongTravel(car, setup.values, rest) };
  if (against) {
    const other = atRest(car, against.values, against.compound).numbers;
    const wrongOther = notLegalOf(paramsForSurface(car.data.params, against.surface || undefined), against.values);
    out.against = {
      setup: { name: against.name, surface: against.surface, tyresForSurface: against.compound },
      values: againstIds.map(id => ({ id, this: setup.values[id] ?? null, other: against.values[id] ?? null,
        ...(wrongOther.has(id) ? { otherLegal: false, otherProblem: wrongOther.get(id) } : {}) })),
      atRest: differences(rest.numbers, other),
    };
    const gearsOther = gearingOf(car, against.values, against.compound);
    if (JSON.stringify(gearsOther) !== JSON.stringify(out.gearing)) out.against.gearing = gearsOther;
    const tyres = against.compound !== setup.compound;
    if (tyres) out.against.tyresForSurface = against.compound;
    if (wrongOther.size) notes.push(notLegalText([...wrongOther.keys()], 'The second setup\'s'));
    if (!againstIds.length) {
      // the same values: whatever differs at rest comes from the tyres alone
      out.against.same = !tyres ? 'No value of the two setups differs: they are the same setup.'
        : `No value of the two setups differs; the tyres they are worked out on do (${setup.compound} and ${against.compound}).${
          Object.keys(out.against.atRest).length ? ' The numbers at rest that differ come from the tyres.' : ''}`;
    } else if (tyres && Object.keys(differences(atRest(car, against.values, setup.compound).numbers, other)).length) {
      // the second setup on the first one's tyres gives other numbers at rest: the tyres account for part of the differences
      out.against.tyresNote = `The two setups are worked out on different tyres, ${setup.compound} and ${against.compound}, so the numbers at rest `
        + 'that differ can come from the tyres as well as from the settings.';
    }
  }
  if (notes.length) out.legalNote = notes.join(' ');
  const keys = keysIn(out);
  out.units = Object.fromEntries(Object.entries(UNITS).filter(([k]) => keys.has(k) || (UNIT_ALSO[k] ?? []).some(x => keys.has(x))));
  return out;
}
