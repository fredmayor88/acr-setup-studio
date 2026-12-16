// The table of measurements: every value an AI program can ask about a run, with its unit, its meaning and sign, where it
// comes from and what it needs. list_measurements, measure, series, the guide and the tests all read this one table.
// Pure: no browser and no Node.
//
// A measurement: { id, group, unit, per: 'car' | 'axle' | 'wheel', source: 'game' | 'calculated', sign, text, needs,
//   get(run) -> Float32Array, decimals?, wraps? }
// - id: words with a dot ('tyre.load'); group: one of GROUP_ORDER; unit: as an answer writes it ('' for a count);
// - per: one value per record for the car, two for the axles (front, rear), four for the wheels (fl, fr, rl, rr), in
//   that order;
// - sign: a few words on which way is positive ('' when the value has no sign); text: one or two plain sentences, what it
//   is and its sign, never what to do;
// - needs: what the run must hold (run.js NEEDS: 'tyres', 'model', 'car', 'stage'); get may also throw not-known for a
//   column the file lacks;
// - get(run): one value per record and part, NaN where there is none; through valuesOf it is worked out once per run;
// - decimals: the most decimals an answer gives (by unit when absent); every number also keeps at most 4 significant
//   digits;
// - wraps: for a value that goes round, a whole turn in its unit (360 for degrees): its statistics are taken by direction
//   (query.js statisticsOf). Only motion.slideAngle goes round (a car moving backwards is at 180 degrees); the slip angle
//   stays within 87 degrees on every recorded run, and the heading is not in the table.
// The values the game never sends, and those not in the data at all, are in the table too, with `absent` and the reason,
// so a question about them gets that answer instead of a search.

import { AnalysisError } from './errors.js';
import { MEASUREMENTS as DRIVER } from './groups/driver.js';
import { MEASUREMENTS as MOTION } from './groups/motion.js';
import { MEASUREMENTS as TYRES } from './groups/tyres.js';
import { MEASUREMENTS as ROAD } from './groups/road.js';
import { MEASUREMENTS as STAGE } from './groups/stage.js';

export const WHEELS = Object.freeze(['fl', 'fr', 'rl', 'rr']);
export const AXLES = Object.freeze(['front', 'rear']);
export const PER_VALUES = Object.freeze({ car: 1, axle: 2, wheel: 4 });
const GROUP_ORDER = ['driver', 'motion', 'tyres', 'balance', 'weight', 'suspension', 'drivetrain', 'brakes', 'road', 'stage'];

const NOT_SENT = 'not sent by the game', NOT_IN_DATA = 'not in the data', NOT_CHECKED = 'could not be checked';
// the game sends 0 for these in every recording so far (research/game-assumptions.md, and every one of the 26 runs
// checked for Task 6), or does not send them at all
const ABSENT = [
  ['driver.handbrake', 'driver', NOT_IN_DATA, 'The handbrake is not in the data: the game does not send it.'],
  ['motion.bodyDamage', 'motion', NOT_SENT, 'Damage to the body is not sent by the game: it is 0 in every recording so far.'],
  ['tyre.wear', 'tyres', NOT_SENT, 'Tyre wear is not sent by the game: it is 0 in every recording so far.'],
  ['tyre.dirt', 'tyres', NOT_SENT, 'Dirt on the tyres is not sent by the game: it is 0 in every recording so far.'],
  ['tyre.tempInner', 'tyres', NOT_SENT, 'The temperature of the tread\'s inner part is not sent by the game: it is 0 in every recording so far. tyre.temperature is the one tyre temperature the game sends.'],
  ['tyre.tempMiddle', 'tyres', NOT_SENT, 'The temperature of the tread\'s middle is not sent by the game: it is 0 in every recording so far. tyre.temperature is the one tyre temperature the game sends.'],
  ['tyre.tempOuter', 'tyres', NOT_SENT, 'The temperature of the tread\'s outer part is not sent by the game: it is 0 in every recording so far. tyre.temperature is the one tyre temperature the game sends.'],
  ['suspension.damage', 'suspension', NOT_SENT, 'Damage to the suspension is not sent by the game: it is 0 in every recording so far.'],
  ['drivetrain.turboBoost', 'drivetrain', NOT_SENT, 'The turbo\'s boost is not sent by the game: it is 0 in every recording so far.'],
  ['drivetrain.tcActive', 'drivetrain', NOT_SENT, 'Whether traction control acts is not sent by the game: it is 0 in every recording so far.'],
  ['brakes.pressure', 'brakes', NOT_SENT, 'The brakes\' pressure is not sent by the game: it is 0 in every recording so far.'],
  ['brakes.absActive', 'brakes', NOT_SENT, 'Whether the ABS acts is not sent by the game: it is 0 in every recording so far.'],
  ['road.surface', 'road', NOT_IN_DATA, 'The road\'s surface (tarmac, gravel, snow, wet) is not in the data: the game does not send it.'],
  ['road.weather', 'road', NOT_IN_DATA, 'The weather is not in the data: the game does not send it.'],
  // Task 7: worked out from the contact points, they do not follow the wheels' movement on every recorded run (groups/road.js)
  ['road.roughness', 'road', NOT_CHECKED, 'The road\'s roughness is not given: worked out from where the tyres touch the road, it does not '
    + 'follow how fast the wheels move up and down on every recorded run, so it could not be checked.'],
  ['road.bumps', 'road', NOT_CHECKED, 'The bumps under each wheel are not given: worked out from where each tyre touches the road, they do '
    + 'not follow how fast the wheels move up and down on every recorded run, so they could not be checked.'],
  // Task 8: their checks failed (groups/motion.js, groups/tyres.js and tools/check_analysis.mjs say how)
  ['motion.cornerRadius', 'motion', NOT_CHECKED, 'The radius of the car\'s path at each moment is not given: worked out from the path, it does not match '
    + 'the speed and turning rate in gentle bends on every recorded run, so it could not be checked. The list of corners gives each corner\'s radius.'],
  ['tyre.squash', 'tyres', NOT_CHECKED, 'How far each tyre is squashed is not given: the game\'s wheel speed and slip ratio go with the tyre\'s '
    + 'unloaded radius, so nothing in the data shows the squash and it could not be checked.'],
  ['tyre.forceOverLoad', 'tyres', NOT_CHECKED, 'The tyre\'s force over its load is not given: the four tyres\' forces and loads do not add up to the car\'s '
    + 'mass times its acceleration on any recorded run, so it could not be checked. tyre.forceAlong, tyre.forceSideways and tyre.load are the game\'s own.'],
  ['tyre.slipAngleFromMovement', 'tyres', NOT_CHECKED, 'The slip angle worked out from the tyres\' movement is not given: it differs from the game\'s '
    + 'slip angle in spins on two of the recorded runs, so it could not be checked. tyre.slipAngle is the game\'s own.'],
  ['balance.frontMinusRearSlipAngle', 'balance', NOT_CHECKED, 'The front tyres\' slip angle less the rear tyres\' is not given: on three of the recorded '
    + 'runs the game\'s slip angles do not match the steering and the turning (in spins above all), so it could not be checked.'],
  ['balance.steeringExcess', 'balance', NOT_CHECKED, 'How far the front wheels are turned beyond what the car\'s turning needs is not given: it does '
    + 'not match the tyres\' slip angles on every recorded run, so it could not be checked.'],
  ['balance.steeringDelay', 'balance', NOT_CHECKED, 'The delay from steering to turning is not given: worked out from how the car\'s turning follows '
    + 'the steering, the two halves of a recorded run give different delays on 19 of 26 runs, so it could not be checked.'],
  ['driver.pedalOverlap', 'driver', NOT_CHECKED, 'Whether both pedals are pressed at once is not given: a pedal at 5 % is not where the tyres '
    + 'feel it on every recorded run, so it could not be checked. driver.throttle and driver.brake are the game\'s own.'],
  ['driver.coasting', 'driver', NOT_CHECKED, 'Whether the car rolls with neither pedal pressed is not given: a pedal at 5 % is not where the tyres '
    + 'feel it on every recorded run, so it could not be checked. driver.throttle and driver.brake are the game\'s own.'],
  ['driver.countersteer', 'driver', NOT_CHECKED, 'Countersteer is not given: steering away from the way the car turns is a slide with the nose into '
    + 'the turn for only 19 to 76 % of that time on the recorded runs, so it could not be checked. motion.slideAngle is the slide.'],
  ['weight.frontShare', 'weight', NOT_CHECKED, 'The share of the load on the front tyres at each moment is not given: the tyres\' loads, record by '
    + 'record, do not move with the forces on the car closely enough on any recorded run, so it could not be checked. tyre.load is the game\'s own.'],
  ['weight.leftShare', 'weight', NOT_CHECKED, 'The share of the load on the left tyres at each moment is not given: the tyres\' loads, record by '
    + 'record, do not move with the forces on the car closely enough on any recorded run, so it could not be checked. tyre.load is the game\'s own.'],
  ['weight.loadTransfer', 'weight', NOT_CHECKED, 'The load moved across each axle is not given: the tyres\' loads, record by record, do not move with '
    + 'the sideways force closely enough on any recorded run, so it could not be checked. tyre.load is the game\'s own.'],
].map(([id, group, absent, text]) => Object.freeze({ id, group, absent, text }));

/** Every measurement with a value, in the order of the groups. */
export const MEASUREMENTS = Object.freeze([...DRIVER, ...MOTION, ...TYRES, ...ROAD, ...STAGE].map(m => Object.freeze({ ...m, needs: Object.freeze([...m.needs]) })));
const ALL = [...MEASUREMENTS, ...ABSENT];
const BY_ID = new Map(ALL.map(m => [m.id, m]));
/** The groups that hold something, in their order. */
export const GROUPS = Object.freeze(GROUP_ORDER.filter(g => ALL.some(m => m.group === g)));

// an answer's key: the id and its unit ('motion.speed_kmh'); the unit's decimals unless a measurement sets its own
const UNIT_KEY = { '%': 'pct', '%/s': 'pctps', 'km/h': 'kmh', g: 'g', '°/s': 'degps', '°': 'deg', N: 'N', 'N·m': 'Nm', psi: 'psi', '°C': 'C', rpm: 'rpm', m: 'm', s: 's' };
const UNIT_DECIMALS = { '%': 1, '%/s': 0, 'km/h': 1, g: 3, '°/s': 2, '°': 2, N: 0, 'N·m': 1, psi: 2, '°C': 1, rpm: 0, m: 2, s: 3, '': 2 };

const quote = s => `"${s}"`;
const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);

/** How many single-letter edits apart two words are (Levenshtein). */
function apart(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** The ids nearest to a word that is not one: its part after the dot first, then the ids holding it, then by spelling (the
 *  whole id or its part after the dot), case ignored. */
export function closestIds(word, most = 3) {
  const w = String(word).toLowerCase();
  const score = id => {
    const l = id.toLowerCase(), tail = l.slice(l.indexOf('.') + 1);
    if (l === w || tail === w) return -2; // the word is the id's part after the dot: 'speed' is motion.speed before driver.throttleSpeed
    if (l.includes(w) || (w.length > 2 && w.includes(tail))) return -1;
    return Math.min(apart(w, l), apart(w, tail));
  };
  return ALL.map(m => [m.id, score(m.id)]).sort((a, b) => a[1] - b[1]).slice(0, most).map(([id]) => id);
}

/** A measurement (or an absent value) by its id; an id that is none: bad-request naming the closest. */
export function measurement(id) {
  if (typeof id !== 'string' || !id) {
    throw new AnalysisError('bad-request', 'A measurement is named by its id, a text such as "motion.speed". The list of measurements gives every id.');
  }
  const m = BY_ID.get(id);
  if (m) return m;
  throw new AnalysisError('bad-request', `There is no measurement "${id}". The closest ids are ${list(closestIds(id).map(quote), 'and')}; `
    + 'the list of measurements gives every id.');
}

/** The table without its functions, for an AI program: by group, and by a search word in the id or the text (any case). */
export function listMeasurements({ group, search } = {}) {
  if (group !== undefined && group !== null && !GROUPS.includes(group)) {
    throw new AnalysisError('bad-request', `There is no group "${group}". The groups are ${list(GROUPS.map(quote))}.`);
  }
  const word = typeof search === 'string' && search.trim() ? search.trim().toLowerCase() : null;
  return ALL.filter(m => (!group || m.group === group) && (!word || `${m.id} ${m.text}`.toLowerCase().includes(word)))
    .map(m => (m.absent ? { id: m.id, group: m.group, absent: m.absent, text: m.text }
      : { id: m.id, group: m.group, unit: m.unit, per: m.per, source: m.source, sign: m.sign, text: m.text, needs: [...m.needs],
        ...(m.wraps ? { wraps: m.wraps } : {}) }));
}

/**
 * The values of a measurement in a run: one per record and part (Float32Array of n * PER_VALUES[per]), worked out once
 * and kept with the run. Throws an AnalysisError with the sentence the run gives when it lacks what the value needs
 * (not-known; unknown-car or ambiguous-car for the car), and not-known with the reason for an absent value.
 */
export function valuesOf(run, m) {
  if (m.absent) throw new AnalysisError('not-known', m.text);
  for (const need of m.needs) run.need(need);
  return run.memo(`value:${m.id}`, () => m.get(run));
}

/** An answer's key for a measurement: its id and unit, 'motion.speed_kmh'; the id alone for a value without a unit. */
export function keyOf(m) {
  return m.unit ? `${m.id}_${UNIT_KEY[m.unit] ?? m.unit}` : m.id;
}

/** A number as an answer gives it: 4 significant digits at most, and at most `decimals` decimals; never -0. */
export function round(v, decimals) {
  const r = Math.round(Number(v.toPrecision(4)) * 10 ** decimals) / 10 ** decimals;
  return r === 0 ? 0 : r;
}

/** A value of measurement m as an answer gives it. */
export function rounded(m, v) {
  return round(v, m.decimals ?? UNIT_DECIMALS[m.unit] ?? 2);
}
