// Questions about the measurements of a run: measure (statistics, shares of time and links, filtered and grouped) and
// series (values over time or distance, thinned). What the tools measure and series answer. Pure: no browser and no Node;
// it runs in the companion app's JavaScript engine too, about 25 times slower than Node, so no step sorts the records:
// medians and percentiles come from histograms that narrow down on the value (quantile).
//
// Every level of a request takes only its own keys, and a key it does not know, or two keys that do not go together, is
// a bad-request that names what it takes: nothing is left out silently. A request is checked whole before the run is
// read, so a wrong one is bad-request even where the run lacks a value (not-known). No answer holds more than
// MOST_CHARACTERS characters: a series gives fewer points and says so, a measure that would be longer is refused.
//
// measure(run, { values, where, groupBy, range, stats, road, tyre }) -> {
//   run, range: { fromS, toS, fromM, toM, records, seconds }, records, seconds, rows, outside?, noValue?, missing?,
//   linkNote?, note? }
// - values: 1 to MOST_VALUES measurement ids. A value the run lacks is in `missing` ({ value, why }); the others answer.
// - where: [{ value, wheel? | axle?, is: '<' | '<=' | '>' | '>=' | 'between', to: number | [low, high], unit? }], joined
//   with and; a record without a number for a condition's value fails it. A wheel's value names its wheel (fl, fr, rl, rr),
//   an axle's its axle (front, rear), never both. `unit`, when given, must be the measurement's.
// - groupBy: { value, wheel? | axle?, steps: width | [edges], unit? } or { by: 'gear' | 'corner' | 'phase' }. The groups
//   come from every record of the range, before the filter, so a group the filter empties still answers (0 records).
//   Steps of a width: groups [k w, (k + 1) w) that hold records of the range; a width so small that a group is not a
//   finite number or its two edges are one number is refused. Edges: every group [e_i, e_i+1), the last one with its top
//   edge, and the time outside them in `outside`. Records without a number in the grouping value are in `noValue`. At
//   most MOST_GROUPS groups. By corner: a row per corner of the range (corners.js, numbered for this run), the records
//   outside every corner in `outside`; by phase: a row per phase (corners.js CORNER_PHASES, in that order) of all the
//   range's corners together, the records outside them in `outside`.
// - range: one of { time: [a, b] } seconds or { distance: [a, b] } metres from the stage's start (both ends in), or
//   { corner: n, phase? } (corners.js cornerRange: all the corner's phases, or one; a phase this corner lacks is not known). None: the stage, from run.from to run.to. Without a stage start (see
//   run.why('stage')) the run's first record is 0, and the answer's note says so, with a range of its own too. A run with
//   more than one attempt at the stage has run.stageNote in the note as well (series too).
// - road, tyre (Task 10): the arguments the grip values take (measurement.args), handed on to them; road one of grip.js
//   ROADS, tyre a text. A value that needs them answers not-known without them, in `missing` or as the filter's error.
// - stats: of mean, median, spread (the standard deviation), min, max, p10, p90 (each value, each part), share and link
//   (the correlation of the first two values, with its record count). Default: mean, min and max. share gives
//   share_of_range_pct, the row's seconds in percent of the range's seconds before the filter, and with a grouping
//   share_of_group_pct, the row's seconds in percent of its group's seconds in the range before the filter ("of the time
//   in third gear, how much at full throttle").
// Every statistic but min and max weighs each record by its seconds (along.js weightsOf). A row: { group?, records,
// seconds, share_of_range_pct?, share_of_group_pct?, link?, <key>: statistics | { fl, fr, rl, rr } | { front, rear } }; a
// part without a number in the row's records is the text NO_VALUE, and a value with numbers in only some of the records
// has its own `seconds`. A value that goes round (measurement.wraps, a turn in its unit) has its mean by direction, and
// its other statistics as that mean plus each record's difference from it, or `notKnown` with the reason when its records
// lie half a turn or more apart (statisticsOf).
//
// Task 11: compare.js asks for its values the same way, through keysFit, valuesAsked, argsAsked, argNotes, read and partsOf.
//
// series(run, { values, range, points = 200, by = 'time', road, tyre }) -> { run, range, by, step_s | step_m, points, columns, rows,
//   missing?, note? }: the range cut in equal steps of time or distance, `points` of them (at most MOST_POINTS, and fewer
//   when that many would not fit in MOST_CHARACTERS: then the note says how many were asked for and given); each row a
//   step with records: where it starts (s, m), then per value and part its time-weighted mean, lowest and highest. A part
//   without a number in a step is null there, and a step without records (a gap in the recording) is left out; the note
//   says either.

import { AnalysisError } from './errors.js';
import { AXLES, PER_VALUES, WHEELS, keyOf, measurement, round, rounded, valuesOf } from './measurements.js';
import { distanceOf, holesWhy, rises, timeOf, weightsOf } from './along.js';
import { CORNER_PHASES, CORNERS_NOTE, bendsLeftOut, checkPhase, cornerKeys, cornerRange } from './corners.js';
import { ROADS, TYRE_CONFIRMED_BAD, tyreConfirmedFits } from './grip.js';

export const STATS = Object.freeze(['mean', 'median', 'spread', 'min', 'max', 'p10', 'p90', 'share', 'link']);
const DEFAULT_STATS = ['mean', 'min', 'max'];
const VALUE_STATS = ['mean', 'median', 'spread', 'min', 'max', 'p10', 'p90'];
const QUANTILE = { p10: 0.1, median: 0.5, p90: 0.9 };
export const MOST_VALUES = 10;
export const MOST_GROUPS = 50;
export const MOST_POINTS = 500;
export const DEFAULT_POINTS = 200;
export const MOST_CHARACTERS = 24000; // the longest answer, as JSON text (the tool's own limit is 30,000)
const COMPARE = ['<', '<=', '>', '>=', 'between'];
const GROUP_BY = ['gear', 'corner', 'phase'];
const REQUEST_KEYS = ['values', 'where', 'groupBy', 'range', 'stats', 'road', 'tyre', 'tyreConfirmed'];
const SERIES_KEYS = ['values', 'range', 'points', 'by', 'road', 'tyre', 'tyreConfirmed'];
const CONDITION_KEYS = ['value', 'wheel', 'axle', 'is', 'to', 'unit'];
const GROUP_VALUE_KEYS = ['value', 'wheel', 'axle', 'steps', 'unit'];
const RANGE_KINDS = ['time', 'distance', 'corner'];
const OUTSIDE = Number.POSITIVE_INFINITY; // a grouping's key for a record outside its edges
export const NO_VALUE = 'no value in these records';
export const LINK_NOTE = 'A link is the correlation of two values over the records, from -1 to 1: near 1 they rise and fall together, near -1 '
  + 'one falls as the other rises, near 0 neither follows the other. Two values can move together without one causing the other.';
const NO_LINK = 'one of the two values has no number, or does not change, in these records';
const NO_LINK_ROUND = 'one of the two values goes round (an angle of a whole turn), which has no correlation';
const NO_DIRECTION = 'the value points every way evenly in these records, so it has no mean direction';
const ROUND_APART = 'the value\'s records lie half a turn or more apart, so only its mean direction is known';

const bad = text => new AnalysisError('bad-request', text);
const quote = s => `"${s}"`;
const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);
// seconds to the millisecond and metres to the decimetre, whatever their size
const fixed = (v, d) => { const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };
const secs = v => fixed(v, 3);
/** A series' step, rounded by `round`, never 0 for a step above 0: then to two significant digits. */
const stepOf = (width, round) => { const r = round(width); return r === 0 && width > 0 ? Number(width.toPrecision(2)) : r; };
const metres = v => fixed(v, 1);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const unitText = m => (m.absent ? 'in its unit' : m.unit ? `in ${m.unit}` : 'without a unit');
const given = v => v !== undefined && v !== null;

// ------------------------------------------------------------------ the parts of a request, checked before the run is read

/** A level of a request takes only its own keys: `what` takes `allowed`, and a key it does not know is named. */
export function keysFit(obj, allowed, what) {
  const extra = Object.keys(obj).filter(k => !allowed.includes(k));
  if (extra.length) throw bad(`${what} takes ${list(allowed.map(quote))} only, not ${list(extra.map(quote))}.`);
}

/** The arguments some measurements take beside the run (measurement.args: Task 10's grip values): { road, tyre,
 *  tyreConfirmed }, each null when not given. road is one of ROADS, tyre a text and tyreConfirmed a text, or true or false
 *  (Task 10 rounds 3 and 4: the player's word on the tyres, the value a refusal named); whether the car has that tyre and
 *  whether that value is the one named is the value's own answer. */
export function argsAsked(request) {
  const { road, tyre, tyreConfirmed } = request;
  if (!tyreConfirmedFits(tyreConfirmed)) throw bad(TYRE_CONFIRMED_BAD);
  if (given(road) && !ROADS.includes(road)) {
    throw bad(`"road" is ${list(ROADS.map(quote), 'or')}: whether the road was dry, which the game does not send.`);
  }
  if (given(tyre) && (typeof tyre !== 'string' || !tyre)) throw bad('"tyre" is the id of one of the car\'s tyres, a text such as "TarmacMedium", or "unknown".');
  return { road: road ?? null, tyre: tyre ?? null, tyreConfirmed: tyreConfirmed ?? null };
}

/** The sentences the values that take arguments add to the note (measurement.note: Task 10 fix 1, the road and the tyres
 *  given, which the game records neither), each once, for the measurements `ms` a question used. */
export function argNotes(run, ms, args) {
  const out = [];
  for (const m of ms) {
    if (!m?.args || !m.note) continue;
    const text = m.note(run, args);
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** The measurements asked for: 1 to MOST_VALUES ids, each once. */
export function valuesAsked(values) {
  if (!given(values) || (Array.isArray(values) && !values.length)) {
    throw bad(`A question names its values: "values", a list of 1 to ${MOST_VALUES} measurement ids such as ["motion.speed"].`);
  }
  if (!Array.isArray(values)) throw bad(`"values" is a list of 1 to ${MOST_VALUES} measurement ids, such as ["motion.speed"].`);
  if (values.length > MOST_VALUES) throw bad(`At most ${MOST_VALUES} values can be asked for at once; ${values.length} were asked for.`);
  return [...new Set(values)].map(measurement);
}

/** Which part of a measurement a condition or a grouping means: -1 for a car's value (and for a value the game does not
 *  send, whose parts are not known), else the wheel's or axle's index. */
function partOf(m, spec, what) {
  const wheel = spec.wheel, axle = spec.axle;
  if (given(wheel) && given(axle)) throw bad(`A value is of a wheel or of an axle, so ${what} names "wheel" or "axle", not both.`);
  if (m.absent) return -1;
  if (m.per === 'car') {
    if (given(wheel) || given(axle)) throw bad(`The measurement ${m.id} has one value for the car, so ${what} takes no wheel or axle.`);
    return -1;
  }
  const [names, key] = m.per === 'wheel' ? [WHEELS, 'wheel'] : [AXLES, 'axle'];
  const k = names.indexOf(spec[key]);
  if (k < 0) throw bad(`The measurement ${m.id} has a value per ${key}: name one in ${what} with "${key}": ${list(names.map(quote), 'or')}.`);
  return k;
}

function unitFits(m, unit, what) {
  if (!m.absent && given(unit) && unit !== m.unit) {
    throw bad(`The measurement ${m.id} is ${unitText(m)}, not ${typeof unit === 'string' ? unit : 'that'}: ${what} counts ${unitText(m)}.`);
  }
}

const RANGE_FORMS = 'A range is { "time": [from, to] } in seconds or { "distance": [from, to] } in metres from the stage\'s start, '
  + 'or { "corner": n, "phase": name } for a corner.';

/** The range asked for: null (the stage), { kind: 'time' | 'distance', ab }, or { kind: 'corner', corner, phase }. */
function checkRange(range) {
  if (!given(range)) return null;
  if (typeof range !== 'object' || Array.isArray(range)) throw bad(RANGE_FORMS);
  const kinds = RANGE_KINDS.filter(k => k in range);
  if (kinds.length !== 1) {
    throw bad(`A range names one of ${list(RANGE_KINDS.map(quote), 'or')}${kinds.length ? `, not ${list(kinds.map(quote))} together` : ''}. ${RANGE_FORMS}`);
  }
  const kind = kinds[0];
  keysFit(range, kind === 'corner' ? ['corner', 'phase'] : [kind], `A ${kind} range`);
  if (kind === 'corner') {
    if (!Number.isInteger(range.corner) || range.corner < 1) throw bad('A corner range names the corner by its number, a whole number from 1 (the corners list gives them).');
    return { kind, corner: range.corner, phase: given(range.phase) ? checkPhase(range.phase) : null };
  }
  const ab = range[kind], unit = kind === 'time' ? 'seconds' : 'metres';
  if (!Array.isArray(ab) || ab.length !== 2 || !isNum(ab[0]) || !isNum(ab[1]) || !(ab[0] < ab[1])) {
    throw bad(`A ${kind} range is two numbers in ${unit} from the stage's start, the first smaller: { "${kind}": [from, to] }.`);
  }
  return { kind, ab };
}

const CONDITION_FORM = 'A condition is { "value": id, "is": "<", "<=", ">", ">=" or "between", "to": a number }.';

/** One condition of `where`: { m, k, is, to }. */
function checkCondition(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw bad(CONDITION_FORM);
  keysFit(c, CONDITION_KEYS, 'A condition');
  const m = measurement(c.value);
  const k = partOf(m, c, 'a filter');
  unitFits(m, c.unit, 'the filter');
  if (!COMPARE.includes(c.is)) throw bad(`A condition compares with "is": ${list(COMPARE.map(quote), 'or')}.`);
  if (c.is === 'between') {
    const [lo, hi] = Array.isArray(c.to) ? c.to : [];
    if (!Array.isArray(c.to) || c.to.length !== 2 || !isNum(lo) || !isNum(hi) || lo > hi) {
      throw bad(`"between" takes two numbers ${unitText(m)}, the lower first: "to": [low, high].`);
    }
  } else if (!isNum(c.to)) {
    throw bad(`The filter on ${m.id} compares with a number ${unitText(m)}: "to": 50, not ${JSON.stringify(c.to) ?? 'nothing'}.`);
  }
  return { m, k, is: c.is, to: c.to };
}

function checkConditions(where) {
  if (!given(where)) return [];
  if (!Array.isArray(where)) throw bad('"where" is a list of conditions such as { "value": "motion.speed", "is": ">", "to": 50 }, joined with and.');
  return where.map(checkCondition);
}

const GROUP_FORMS = 'A grouping is { "value": id, "steps": a width or a list of edges } or { "by": "gear" }.';

/** The grouping asked for: null, { by }, { m, k, width } or { m, k, edges }. */
function checkGrouping(groupBy) {
  if (!given(groupBy)) return null;
  if (typeof groupBy !== 'object' || Array.isArray(groupBy)) throw bad(GROUP_FORMS);
  if ('by' in groupBy) {
    keysFit(groupBy, ['by'], 'A grouping "by"');
    if (!GROUP_BY.includes(groupBy.by)) throw bad(`A grouping "by" is ${list(GROUP_BY.map(quote), 'or')}. ${GROUP_FORMS}`);
    return { by: groupBy.by };
  }
  keysFit(groupBy, GROUP_VALUE_KEYS, 'A grouping by a value');
  const m = measurement(groupBy.value);
  const k = partOf(m, groupBy, 'a grouping');
  unitFits(m, groupBy.unit, 'the grouping');
  const steps = groupBy.steps;
  if (isNum(steps) && steps > 0) return { m, k, width: steps };
  if (Array.isArray(steps) && steps.length >= 2 && steps.every(isNum) && steps.every((e, j) => j === 0 || e > steps[j - 1])) {
    if (steps.length - 1 > MOST_GROUPS) throw bad(`At most ${MOST_GROUPS} groups can be asked for; ${steps.length - 1} were.`);
    return { m, k, edges: steps };
  }
  throw bad(`A grouping by ${m.id} takes "steps": a width ${unitText(m)} (more than 0), or a list of rising edges such as [0, 50, 100].`);
}

// ------------------------------------------------------------------ the parts of a request, on the run

/** One part of a measurement for a condition or a grouping: (i) -> number. Throws when the run lacks the value. */
function reader(run, m, k, what, args) {
  let v;
  try {
    v = valuesOf(run, m, args);
  } catch (e) {
    if (e instanceof AnalysisError) throw new AnalysisError(e.code, `${what[0].toUpperCase()}${what.slice(1)} on ${m.id} cannot be answered for this run. ${e.message}`, e.fields);
    throw e;
  }
  const per = PER_VALUES[m.per];
  return k < 0 ? i => v[i] : i => v[i * per + k];
}

/** The run's time or distance, for a range or a series: refused (not-known) when it falls somewhere, as halving it then
 *  finds the wrong records. A run file's time never steps back (runfile.js refuses it); the distance falls only where a
 *  speed is below 0, which no recording holds. */
function axisOf(run, kind) {
  if (!rises(run, kind)) {
    throw new AnalysisError('not-known', kind === 'time'
      ? 'The time of this run steps back somewhere, so a range or a series of time is not known for it.'
      : 'The distance of this run falls somewhere (a speed below 0), so a range or a series by distance is not known for it. A range of time works.');
  }
  return kind === 'time' ? timeOf(run) : distanceOf(run);
}

/** The records of a range: { a, b }, both in. */
function span(run, range) {
  if (!range) return { a: run.from, b: run.to };
  if (range.kind === 'corner') return cornerRange(run, range.corner, range.phase);
  const { kind, ab } = range, axis = axisOf(run, kind), n = run.cols.n;
  const a = firstAtLeast(axis, ab[0]), b = firstAtLeast(axis, ab[1] + 1e-9 * Math.max(1, Math.abs(ab[1]))) - 1;
  if (a >= n || b < a) {
    const time = timeOf(run), dist = distanceOf(run);
    throw bad(`No record of this run lies from ${ab[0]} to ${ab[1]} ${kind === 'time' ? 's' : 'm'}: its records go from ${secs(time[0])} s to `
      + `${secs(time[n - 1])} s, which is ${metres(dist[0])} m to ${metres(dist[n - 1])} m, counted from the stage's start.`);
  }
  return { a, b };
}

/** The first index of a rising array whose value is at least v (its length when none is). */
function firstAtLeast(A, v) {
  let lo = 0, hi = A.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (A[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

/** A condition on the run: (i) -> boolean. */
function passes(run, { m, k, is, to }, args) {
  const at = reader(run, m, k, 'a filter', args);
  if (is === 'between') { const [lo, hi] = to; return i => { const v = at(i); return v >= lo && v <= hi; }; }
  return { '<': i => at(i) < to, '<=': i => at(i) <= to, '>': i => at(i) > to, '>=': i => at(i) >= to }[is];
}

/** A grouping on the run: { key(i) -> number (NaN: no number, OUTSIDE: outside the edges), keys: fixed keys | null,
 *  label(key) -> group, value: true for a value's, check(key) for a width's }. */
function grouping(run, spec, args) {
  if (spec.by) {
    if (spec.by === 'corner') {
      const { corner } = cornerKeys(run);
      return { key: i => (corner[i] ? corner[i] : OUTSIDE), keys: null, label: n => ({ corner: n }), value: false };
    }
    if (spec.by === 'phase') {
      const { phase } = cornerKeys(run);
      return { key: i => (phase[i] >= 0 ? phase[i] : OUTSIDE), keys: CORNER_PHASES.map((_, k) => k), label: k => ({ phase: CORNER_PHASES[k] }), value: false };
    }
    const m = measurement('driver.gear'), v = valuesOf(run, m);
    return { key: i => v[i], keys: null, label: g => ({ [keyOf(m)]: g }), value: false };
  }
  const { m, k } = spec, at = reader(run, m, k, 'a grouping', args);
  const name = keyOf(m) + (k < 0 ? '' : ` ${(m.per === 'wheel' ? WHEELS : AXLES)[k]}`);
  if (spec.width) {
    const width = spec.width, edge = v => Number(v.toPrecision(10));
    const tooSmall = () => bad(`Grouping by ${m.id} in steps of ${width} ${m.unit} gives groups that are not a number, or whose two edges are `
      + 'the same number: the width is too small next to the values, so a larger width is needed.');
    return {
      key: i => {
        const v = at(i);
        if (!Number.isFinite(v)) return Number.NaN;
        const g = Math.floor(v / width);
        if (!Number.isFinite(g)) throw tooSmall();
        return g;
      },
      keys: null, label: g => ({ [name]: [edge(g * width), edge((g + 1) * width)] }), value: true,
      check: g => { if (!(edge(g * width) < edge((g + 1) * width))) throw tooSmall(); },
      tooMany: count => bad(`Grouping by ${m.id} in steps of ${width} ${m.unit} makes ${count} groups; at most ${MOST_GROUPS} can be `
        + 'asked for, so a larger step is needed.'),
    };
  }
  const steps = spec.edges, last = steps.length - 1;
  return {
    key: i => {
      const v = at(i);
      if (!Number.isFinite(v)) return Number.NaN;
      if (!(v >= steps[0] && v <= steps[last])) return OUTSIDE;
      const j = firstAtLeast(steps, v);
      return steps[j] === v && j < last ? j : j - 1; // on an edge: the group it starts
    },
    keys: Array.from({ length: last }, (_, j) => j), label: j => ({ [name]: [steps[j], steps[j + 1]] }), value: true,
  };
}

// ------------------------------------------------------------------ statistics

/**
 * The weighted quantiles q of the first `m` numbers of vals with weights wts (summing to total): for each, the least
 * value whose weight with everything below it reaches q x total. No sort of the records: a histogram of 256 bins finds
 * the bin that holds it, then the records of that bin alone, until a few are left (sorted then) or all are equal.
 */
function quantiles(vals, wts, m, total, qs, lo0, hi0, buf) {
  const out = {};
  const B = 256, hist = new Float64Array(B), cnt = new Int32Array(B);
  for (const [name, q] of qs) {
    const target = q * total - 1e-9 * total;
    let idx = buf.a, len = m, lo = lo0, hi = hi0, below = 0;
    for (let i = 0; i < m; i++) idx[i] = i;
    let other = buf.b;
    for (;;) {
      if (lo === hi) { out[name] = lo; break; }
      if (len <= 32) {
        const pick = Array.from(idx.subarray(0, len)).sort((x, y) => vals[x] - vals[y]);
        let acc = below, v = vals[pick[len - 1]];
        for (const j of pick) { acc += wts[j]; if (acc >= target) { v = vals[j]; break; } }
        out[name] = v;
        break;
      }
      hist.fill(0); cnt.fill(0);
      const scale = B / (hi - lo);
      for (let p = 0; p < len; p++) {
        const j = idx[p];
        let k = Math.floor((vals[j] - lo) * scale);
        if (k >= B) k = B - 1;
        hist[k] += wts[j]; cnt[k]++;
      }
      let k = 0, acc = below, lastFull = 0;
      for (; k < B; k++) {
        if (!cnt[k]) continue;
        lastFull = k;
        if (acc + hist[k] >= target) break;
        acc += hist[k];
      }
      if (k === B) { k = lastFull; acc -= hist[k]; }
      below = acc;
      let n2 = 0, nlo = Infinity, nhi = -Infinity;
      for (let p = 0; p < len; p++) {
        const j = idx[p];
        let kk = Math.floor((vals[j] - lo) * scale);
        if (kk >= B) kk = B - 1;
        if (kk !== k) continue;
        other[n2++] = j;
        if (vals[j] < nlo) nlo = vals[j];
        if (vals[j] > nhi) nhi = vals[j];
      }
      [idx, other] = [other, idx];
      len = n2; lo = nlo; hi = nhi;
    }
  }
  return out;
}

/** x brought within half a turn of 0: (-turn / 2, turn / 2]. */
const halfTurn = (x, turn) => x - turn * Math.ceil(x / turn - 0.5);

/** Buffers for describe, for rows of up to `most` records. */
const buffers = most => ({ vals: new Float64Array(most), wts: new Float64Array(most), a: new Int32Array(most), b: new Int32Array(most) });

/** The statistics of one part over a row's records: an object, or NO_VALUE when no record has a number. A value that goes
 *  round (m.wraps): its mean by direction; the rest as that mean plus each record's difference from it (within half a
 *  turn), unless the records lie half a turn or more apart (then `notKnown` says so, the mean alone is given), and only
 *  `notKnown` when the directions cancel out. */
function describe(v, per, k, idx, w, stats, rowSeconds, m, buf) {
  const { vals, wts } = buf;
  let count = 0, total = 0, lo = Infinity, hi = -Infinity;
  for (let p = 0; p < idx.length; p++) {
    const i = idx[p], x = v[i * per + k];
    if (!Number.isFinite(x)) continue;
    vals[count] = x; wts[count] = w[i]; count++;
    total += w[i];
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  if (!count) return NO_VALUE;
  const seconds = total;
  // records that stand for no time (a lone record): each counts the same
  if (!(total > 0)) { wts.fill(1, 0, count); total = count; }
  const out = {};
  const partly = () => { if (count < idx.length && seconds < rowSeconds - 5e-4) out.seconds = secs(seconds); return out; };
  let mean = 0;
  let asked = stats;
  if (m.wraps) {
    const turn = m.wraps, f = 2 * Math.PI / turn;
    let c = 0, s = 0;
    for (let p = 0; p < count; p++) { c += wts[p] * Math.cos(f * vals[p]); s += wts[p] * Math.sin(f * vals[p]); }
    if (!(Math.hypot(c, s) > 1e-6 * total)) { out.notKnown = NO_DIRECTION; return partly(); }
    mean = halfTurn(Math.atan2(s, c) / f, turn);
    lo = Infinity; hi = -Infinity;
    for (let p = 0; p < count; p++) {
      const x = mean + halfTurn(vals[p] - mean, turn);
      vals[p] = x;
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
    if (hi - lo >= turn / 2 && stats.some(st => st !== 'mean')) { asked = stats.filter(st => st === 'mean'); out.notKnown = ROUND_APART; }
  } else {
    for (let p = 0; p < count; p++) mean += wts[p] * vals[p];
    mean /= total;
  }
  const q = asked.filter(st => st in QUANTILE).map(st => [st, QUANTILE[st]]);
  const qv = q.length ? quantiles(vals, wts, count, total, q, lo, hi, buf) : {};
  for (const st of asked) {
    if (st === 'mean') out.mean = rounded(m, mean);
    else if (st === 'min') out.min = rounded(m, lo);
    else if (st === 'max') out.max = rounded(m, hi);
    else if (st === 'spread') {
      let ss = 0;
      for (let p = 0; p < count; p++) ss += wts[p] * (vals[p] - mean) ** 2;
      out.spread = rounded(m, Math.sqrt(ss / total));
    } else if (st in QUANTILE) out[st] = rounded(m, qv[st]);
  }
  return partly();
}

/**
 * The statistics `stats` (of mean, median, spread, min, max, p10, p90) of one value over records, as a row of measure
 * gives them: values and their weights (seconds), m: { unit, decimals?, wraps? } for the rounding and for a value that
 * goes round. An object, or NO_VALUE when no value is a number.
 */
export function statisticsOf(values, weights, m, stats = DEFAULT_STATS) {
  const n = values.length, idx = Int32Array.from({ length: n }, (_, i) => i);
  let total = 0;
  for (let i = 0; i < n; i++) if (Number.isFinite(values[i])) total += weights[i];
  return describe(values, 1, 0, idx, weights, stats.filter(st => VALUE_STATS.includes(st)), total, m, buffers(Math.max(1, n)));
}

/** The weighted correlation of two parts over the records: { r, records } or { records, notKnown }. */
function correlate(va, pa, ka, vb, pb, kb, idx, w) {
  let n = 0, sw = 0, sa = 0, sb = 0;
  for (const i of idx) {
    const x = va[i * pa + ka], y = vb[i * pb + kb];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    n++; sw += w[i]; sa += w[i] * x; sb += w[i] * y;
  }
  const even = !(sw > 0);
  if (even) { sw = 0; sa = 0; sb = 0; for (const i of idx) { const x = va[i * pa + ka], y = vb[i * pb + kb]; if (Number.isFinite(x) && Number.isFinite(y)) { sw++; sa += x; sb += y; } } }
  if (n < 3) return { records: n, notKnown: NO_LINK };
  const ma = sa / sw, mb = sb / sw;
  let cab = 0, caa = 0, cbb = 0;
  for (const i of idx) {
    const x = va[i * pa + ka], y = vb[i * pb + kb];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const wi = even ? 1 : w[i], dx = x - ma, dy = y - mb;
    cab += wi * dx * dy; caa += wi * dx * dx; cbb += wi * dy * dy;
  }
  const r = cab / Math.sqrt(caa * cbb);
  if (!Number.isFinite(r) || caa <= 1e-12 * sw * Math.max(1, ma * ma) || cbb <= 1e-12 * sw * Math.max(1, mb * mb)) return { records: n, notKnown: NO_LINK };
  return { r: round(Math.max(-1, Math.min(1, r)), 3), records: n };
}

/** The parts of a measurement: [name, index] pairs, one [null, 0] for a car's value. */
export const partsOf = m => (m.per === 'wheel' ? WHEELS.map((w, k) => [w, k]) : m.per === 'axle' ? AXLES.map((a, k) => [a, k]) : [[null, 0]]);

/** The link of two available values over a row's records. */
function link(A, B, idx, w) {
  const values = [keyOf(A.m), keyOf(B.m)];
  if (A.m.wraps || B.m.wraps) return { values, notKnown: NO_LINK_ROUND };
  const pa = PER_VALUES[A.m.per], pb = PER_VALUES[B.m.per];
  if (pa === 1 && pb === 1) return { values, ...correlate(A.v, 1, 0, B.v, 1, 0, idx, w) };
  // per part: the part of the value with more parts, against the same part of the other (a wheel's axle; the car's one)
  const [many, few] = pa >= pb ? [A, B] : [B, A];
  const out = { values };
  for (const [name, k] of partsOf(many.m)) {
    const kf = PER_VALUES[few.m.per] === 1 ? 0 : PER_VALUES[few.m.per] === PER_VALUES[many.m.per] ? k : k >> 1;
    const [x, y] = many === A ? [[A.v, pa, k], [B.v, pb, kf]] : [[A.v, pa, kf], [B.v, pb, k]];
    out[name] = correlate(...x, ...y, idx, w);
  }
  return out;
}


// ------------------------------------------------------------------ measure

/** The measurements asked for, read: { got: [{ m, v }], missing: [{ value, why }] }. */
export function read(run, ms, args) {
  const got = [], missing = [];
  for (const m of ms) {
    try {
      got.push({ m, v: valuesOf(run, m, args) });
    } catch (e) {
      if (!(e instanceof AnalysisError)) throw e;
      missing.push({ value: m.id, why: e.message, ...e.fields });
    }
  }
  return { got, missing };
}

/** The seconds the records a to b stand for. */
function secondsOf(w, a, b) {
  let seconds = 0;
  for (let i = a; i <= b; i++) seconds += w[i];
  return seconds;
}

/** The range as an answer says it: where it starts and ends in seconds and metres, its records and seconds. */
function rangeOf(run, a, b) {
  const time = timeOf(run), dist = distanceOf(run);
  return { fromS: secs(time[a]), toS: secs(time[b]), fromM: metres(dist[a]), toM: metres(dist[b]), records: b - a + 1,
    seconds: secs(secondsOf(weightsOf(run), a, b)) };
}

/** Answer a question about a run's measurements (see the top of this file). Throws AnalysisError. */
export function measure(run, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw bad(`A question names its values: { "values": a list of 1 to ${MOST_VALUES} measurement ids }, and may add "where", "groupBy", "range", "stats", and "road" and "tyre" for the grip values.`);
  }
  keysFit(request, REQUEST_KEYS, 'A question');
  const ms = valuesAsked(request.values);
  const stats = request.stats ?? DEFAULT_STATS;
  if (!Array.isArray(stats) || !stats.length || stats.some(s => !STATS.includes(s))) {
    throw bad(`"stats" is a list of ${list(STATS.map(quote))}.`);
  }
  if (stats.includes('link') && ms.length < 2) throw bad('A link needs two values: the first two of "values" are linked.');
  const asked = { range: checkRange(request.range), where: checkConditions(request.where), groupBy: checkGrouping(request.groupBy) };
  const args = argsAsked(request);

  // the request is right: now the run
  if (holesWhy(run)) throw new AnalysisError('not-known', holesWhy(run));
  const { a, b } = span(run, asked.range);
  const tests = asked.where.map(c => passes(run, c, args));
  const group = asked.groupBy && grouping(run, asked.groupBy, args);
  const { got, missing } = read(run, ms, args);
  const w = weightsOf(run), range = rangeOf(run, a, b), rangeSeconds = secondsOf(w, a, b);

  // the records each row holds: kept by every condition, put in their group; each group's seconds before the filter
  const kept = new Int32Array(b - a + 1), keys = new Float64Array(b - a + 1), groupSeconds = new Map();
  let nk = 0, outRecords = 0, outSeconds = 0, noRecords = 0, noSeconds = 0;
  for (let i = a; i <= b; i++) {
    const key = group ? group.key(i) : 0;
    if (group && Number.isFinite(key)) groupSeconds.set(key, (groupSeconds.get(key) ?? 0) + w[i]);
    let ok = true;
    for (const t of tests) if (!t(i)) { ok = false; break; }
    if (!ok) continue;
    if (Number.isNaN(key)) { noRecords++; noSeconds += w[i]; continue; }
    if (key === OUTSIDE) { outRecords++; outSeconds += w[i]; continue; }
    kept[nk] = i; keys[nk] = key; nk++;
  }
  const rowKeys = !group ? [0] : group.keys ?? [...groupSeconds.keys()].sort((x, y) => x - y);
  if (group?.tooMany && rowKeys.length > MOST_GROUPS) throw group.tooMany(rowKeys.length);
  if (group?.check) rowKeys.forEach(group.check);
  const rowOf = new Map(rowKeys.map((k, r) => [k, r]));
  const sizes = new Int32Array(rowKeys.length);
  for (let p = 0; p < nk; p++) sizes[rowOf.get(keys[p])]++;
  const members = Array.from(sizes, s => new Int32Array(s)), fill = new Int32Array(rowKeys.length);
  for (let p = 0; p < nk; p++) { const r = rowOf.get(keys[p]); members[r][fill[r]++] = kept[p]; }

  const buf = buffers(Math.max(1, ...members.map(x => x.length)));
  const valueStats = stats.filter(s => VALUE_STATS.includes(s));
  let records = 0, seconds = 0;
  const rows = members.map((idx, r) => {
    let rs = 0;
    for (const i of idx) rs += w[i];
    records += idx.length; seconds += rs;
    const row = group ? { group: group.label(rowKeys[r]) } : {};
    row.records = idx.length;
    row.seconds = secs(rs);
    if (stats.includes('share')) {
      if (rangeSeconds > 0) row.share_of_range_pct = round(100 * rs / rangeSeconds, 1);
      const gs = group ? groupSeconds.get(rowKeys[r]) ?? 0 : 0;
      if (gs > 0) row.share_of_group_pct = round(100 * rs / gs, 1);
    }
    if (!idx.length) return row;
    if (stats.includes('link')) {
      const [A, B] = ms.slice(0, 2).map(m => got.find(g => g.m === m));
      row.link = A && B ? link(A, B, idx, w) : { values: ms.slice(0, 2).map(keyOf), notKnown: 'one of the two values is not in this run (see missing)' };
    }
    if (valueStats.length) {
      for (const { m, v } of got) {
        const per = PER_VALUES[m.per];
        if (per === 1) row[keyOf(m)] = describe(v, 1, 0, idx, w, valueStats, rs, m, buf);
        else row[keyOf(m)] = Object.fromEntries(partsOf(m).map(([name, k]) => [name, describe(v, per, k, idx, w, valueStats, rs, m, buf)]));
      }
    }
    return row;
  });

  const answer = { run: run.name, range, records, seconds: secs(seconds), rows };
  if (outRecords) answer.outside = { records: outRecords, seconds: secs(outSeconds) };
  if (noRecords) answer.noValue = { records: noRecords, seconds: secs(noSeconds) };
  if (missing.length) answer.missing = missing;
  if (stats.includes('link')) answer.linkNote = LINK_NOTE;
  const byCorner = asked.range?.kind === 'corner' || asked.groupBy?.by === 'corner' || asked.groupBy?.by === 'phase';
  const used = [...got.map(g => g.m), ...asked.where.map(c => c.m), asked.groupBy?.m];
  const stageNote = [...argNotes(run, used, args), byCorner && CORNERS_NOTE, byCorner && bendsLeftOut(run), run.why('stage'), run.stageNote].filter(Boolean).join(' ');
  if (stageNote) answer.note = stageNote;
  const size = JSON.stringify(answer).length;
  if (size > MOST_CHARACTERS) {
    const parts = got.reduce((n, { m }) => n + PER_VALUES[m.per], 0);
    throw bad(`This answer would hold ${size} characters, more than the ${MOST_CHARACTERS} one answer can: ${rows.length} `
      + `${rows.length === 1 ? 'row' : 'rows'} of ${parts} ${parts === 1 ? 'value' : 'values'} (a value per wheel counts four times) with `
      + `${valueStats.length} statistics each. Ask for fewer values, fewer statistics or fewer groups (a larger step or fewer edges).`);
  }
  return answer;
}

// ------------------------------------------------------------------ series

/** Values over time or distance, thinned to equal steps (see the top of this file). Throws AnalysisError. */
export function series(run, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw bad(`A series names its values: { "values": a list of 1 to ${MOST_VALUES} measurement ids }, and may add "range", "points", "by", and "road" and "tyre" for the grip values.`);
  }
  keysFit(request, SERIES_KEYS, 'A series');
  const ms = valuesAsked(request.values);
  const by = request.by ?? 'time';
  if (by !== 'time' && by !== 'distance') throw bad('A series runs "by" "time" or "distance".');
  const asked = request.points ?? DEFAULT_POINTS;
  if (!Number.isInteger(asked) || asked < 1) throw bad(`"points" is a whole number from 1 to ${MOST_POINTS}.`);
  const rangeAsked = checkRange(request.range);
  const args = argsAsked(request);

  // the request is right: now the run
  if (holesWhy(run)) throw new AnalysisError('not-known', holesWhy(run));
  const { a, b } = span(run, rangeAsked);
  const axis = axisOf(run, by);
  const { got, missing } = read(run, ms, args);
  const time = timeOf(run), dist = distanceOf(run), w = weightsOf(run);
  const lo = axis[a], whole = axis[b] - lo;
  if (!(whole > 0)) throw bad(`This range covers no ${by === 'time' ? 'time' : 'distance'}, so it has no steps.`);
  const cols = got.flatMap(({ m, v }) => partsOf(m).map(([name, k]) => ({ m, v, per: PER_VALUES[m.per], k, name })));
  const columns = ['s', 'm', ...cols.flatMap(({ m, name }) => {
    const key = keyOf(m) + (name ? ` ${name}` : '');
    return [key, `${key} lo`, `${key} hi`];
  })];
  const { fromS, toS, fromM, toM } = rangeOf(run, a, b);
  const round_ = cols.some(c => c.m.wraps);
  const idxAll = round_ ? Int32Array.from({ length: b - a + 1 }, (_, p) => a + p) : null;
  const buf = round_ ? buffers(b - a + 1) : null;

  /** The answer in `points` steps. */
  const build = points => {
    const width = whole / points;
    // per step: its first and last record, and per value and part the weighted sum, the plain sum and count, the lowest and
    // highest (the time or distance never falls, so a step's records follow each other)
    const first = new Int32Array(points).fill(-1), last = new Int32Array(points);
    const acc = cols.map(() => ({ sw: new Float64Array(points), swv: new Float64Array(points), sv: new Float64Array(points), n: new Int32Array(points),
      lo: new Float64Array(points).fill(Infinity), hi: new Float64Array(points).fill(-Infinity) }));
    for (let i = a; i <= b; i++) {
      let s = Math.floor((axis[i] - lo) / width);
      if (s >= points) s = points - 1;
      if (s < 0) s = 0;
      if (first[s] < 0) first[s] = i;
      last[s] = i;
      for (let c = 0; c < cols.length; c++) {
        if (cols[c].m.wraps) continue;
        const x = cols[c].v[i * cols[c].per + cols[c].k];
        if (!Number.isFinite(x)) continue;
        const q = acc[c];
        q.sw[s] += w[i]; q.swv[s] += w[i] * x; q.sv[s] += x; q.n[s]++;
        if (x < q.lo[s]) q.lo[s] = x;
        if (x > q.hi[s]) q.hi[s] = x;
      }
    }
    let empty = false, apart = false, gaps = 0;
    const rows = [];
    for (let s = 0; s < points; s++) {
      if (first[s] < 0) { gaps++; continue; }
      const row = [secs(time[first[s]]), metres(dist[first[s]])];
      cols.forEach(({ m, v, per, k }, c) => {
        if (m.wraps) {
          const step = idxAll.subarray(first[s] - a, last[s] - a + 1);
          const d = describe(v, per, k, step, w, ['mean', 'min', 'max'], secondsOf(w, first[s], last[s]), m, buf);
          if (d === NO_VALUE || !('mean' in d)) { row.push(null, null, null); empty = true; return; }
          if (!('min' in d)) { row.push(d.mean, null, null); apart = true; return; }
          row.push(d.mean, d.min, d.max);
          return;
        }
        const q = acc[c];
        if (!q.n[s]) { row.push(null, null, null); empty = true; return; }
        const mean = q.sw[s] > 0 ? q.swv[s] / q.sw[s] : q.sv[s] / q.n[s];
        row.push(rounded(m, mean), rounded(m, q.lo[s]), rounded(m, q.hi[s]));
      });
      rows.push(row);
    }
    const answer = { run: run.name, range: { fromS, toS, fromM, toM }, by, [by === 'time' ? 'step_s' : 'step_m']: stepOf(width, by === 'time' ? secs : metres),
      points: rows.length, columns, rows };
    if (missing.length) answer.missing = missing;
    const notes = [
      points < asked && `${asked} points were asked for; ${points} are given, ${points === MOST_POINTS && asked > MOST_POINTS
        ? `the most one series gives` : `the most of these values that fit in one answer of at most ${MOST_CHARACTERS} characters`}.`,
      gaps && `${gaps} of the steps hold no record (a gap in the recording) and are left out.`,
      empty && 'A null is a step in which that value has no number.',
      apart && 'A null lowest and highest is a step in which that value goes round half a turn or more.',
      ...argNotes(run, got.map(g => g.m), args),
      rangeAsked?.kind === 'corner' && CORNERS_NOTE,
      rangeAsked?.kind === 'corner' && bendsLeftOut(run),
      run.why('stage'),
      run.stageNote,
    ].filter(Boolean);
    if (notes.length) answer.note = notes.join(' ');
    return answer;
  };

  let points = Math.min(asked, MOST_POINTS), answer = build(points), size = JSON.stringify(answer).length;
  while (size > MOST_CHARACTERS && points > 1) {
    points = Math.max(1, Math.min(points - 1, Math.floor(points * MOST_CHARACTERS / size * 0.98)));
    answer = build(points);
    size = JSON.stringify(answer).length;
  }
  if (size > MOST_CHARACTERS) throw bad(`Even one step of these values would hold ${size} characters, more than the ${MOST_CHARACTERS} one answer can. Ask for fewer values.`);
  return answer;
}
