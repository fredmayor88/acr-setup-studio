// Questions about the measurements of a run: measure (statistics, shares of time and links, filtered and grouped) and
// series (values over time or distance, thinned). What the tools measure and series answer. Pure: no browser and no Node;
// it runs in the companion app's JavaScript engine too, about 25 times slower than Node, so no step sorts the records:
// medians and percentiles come from histograms that narrow down on the value (quantile).
//
// measure(run, { values, where, groupBy, range, stats }) -> {
//   run, range: { fromS, toS, fromM, toM, records, seconds }, records, seconds, rows, outside?, missing?, linkNote?, note? }
// - values: 1 to MOST_VALUES measurement ids. A value the run lacks is in `missing` ({ value, why }); the others answer.
// - where: [{ value, wheel? | axle?, is: '<' | '<=' | '>' | '>=' | 'between', to: number | [low, high], unit? }], joined
//   with and; a record without a number for a condition's value fails it. A wheel's value names its wheel (fl, fr, rl, rr),
//   an axle's its axle (front, rear). `unit`, when given, must be the measurement's.
// - groupBy: { value, wheel? | axle?, steps: width | [edges], unit? } or { by: 'gear' | 'corner' | 'phase' }. Steps of a
//   width: groups [k w, (k + 1) w) that hold records; edges: every group [e_i, e_i+1), the last one with its top edge,
//   and the time outside them in `outside`. At most MOST_GROUPS groups. Corners and their phases: not known until Task 7.
// - range: { time: [a, b] } seconds or { distance: [a, b] } metres from the stage's start (both ends in), or
//   { corner, phase? } (not known until Task 7). None: the stage, from run.from to run.to.
// - stats: of mean, median, spread (the standard deviation), min, max, p10, p90 (each value, each part), share (the row's
//   seconds in percent of the range's) and link (the correlation of the first two values, with its record count).
//   Default: mean, min and max.
// Every statistic but min and max weighs each record by its seconds (along.js weightsOf). A row: { group?, records,
// seconds, share_pct?, link?, <key>: statistics | { fl, fr, rl, rr } | { front, rear } }; a part without a number in the
// row's records is the text NO_VALUE, and a value with numbers in only some of the records has its own `seconds`.
//
// series(run, { values, range, points = 200, by = 'time' }) -> { run, range, by, step_s | step_m, points, columns, rows,
//   missing?, note? }: the range cut in `points` (at most MOST_POINTS) equal steps of time or distance; each row a step with
//   records: where it starts (s, m), then per value and part its time-weighted mean, lowest and highest. A part without a
//   number in a step is null there, and the note says so.

import { AnalysisError } from './errors.js';
import { AXLES, PER_VALUES, WHEELS, keyOf, measurement, round, rounded, valuesOf } from './measurements.js';
import { distanceOf, timeOf, weightsOf } from './along.js';

export const STATS = Object.freeze(['mean', 'median', 'spread', 'min', 'max', 'p10', 'p90', 'share', 'link']);
const DEFAULT_STATS = ['mean', 'min', 'max'];
const VALUE_STATS = ['mean', 'median', 'spread', 'min', 'max', 'p10', 'p90'];
const QUANTILE = { p10: 0.1, median: 0.5, p90: 0.9 };
export const MOST_VALUES = 10;
export const MOST_GROUPS = 50;
export const MOST_POINTS = 500;
export const DEFAULT_POINTS = 200;
const COMPARE = ['<', '<=', '>', '>=', 'between'];
const GROUP_BY = ['gear', 'corner', 'phase'];
export const NO_VALUE = 'no value in these records';
export const LINK_NOTE = 'A link is the correlation of two values over the records, from -1 to 1: near 1 they rise and fall together, near -1 '
  + 'one falls as the other rises, near 0 neither follows the other. Two values can move together without one causing the other.';
const NO_LINK = 'one of the two values has no number, or does not change, in these records';
const CORNERS_NOT_KNOWN = 'Corners are not found in this version of the app yet, so a range or a grouping by corner or by a corner\'s phase '
  + 'is not known. A range of time or distance works.';

const bad = text => new AnalysisError('bad-request', text);
const quote = s => `"${s}"`;
const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);
// seconds to the millisecond and metres to the decimetre, whatever their size
const fixed = (v, d) => { const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };
const secs = v => fixed(v, 3);
const metres = v => fixed(v, 1);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const unitText = m => (m.unit ? `in ${m.unit}` : 'without a unit');

// ------------------------------------------------------------------ the parts of a request

/** The measurements asked for: 1 to MOST_VALUES ids, each once. */
function valuesAsked(values) {
  if (values === undefined || values === null || (Array.isArray(values) && !values.length)) {
    throw bad(`A question names its values: "values", a list of 1 to ${MOST_VALUES} measurement ids such as ["motion.speed"].`);
  }
  if (!Array.isArray(values)) throw bad(`"values" is a list of 1 to ${MOST_VALUES} measurement ids, such as ["motion.speed"].`);
  if (values.length > MOST_VALUES) throw bad(`At most ${MOST_VALUES} values can be asked for at once; ${values.length} were asked for.`);
  return [...new Set(values)].map(measurement);
}

/** Which part of a measurement a condition or a grouping means: -1 for a car's value, else the wheel's or axle's index. */
function partOf(m, spec, what) {
  const wheel = spec.wheel, axle = spec.axle;
  if (m.per === 'car') {
    if (wheel !== undefined || axle !== undefined) throw bad(`The measurement ${m.id} has one value for the car, so ${what} takes no wheel or axle.`);
    return -1;
  }
  if (m.per === 'wheel') {
    const k = WHEELS.indexOf(wheel);
    if (k < 0) throw bad(`The measurement ${m.id} has a value per wheel: name one in ${what} with "wheel": ${list(WHEELS.map(quote), 'or')}.`);
    return k;
  }
  const k = AXLES.indexOf(axle ?? wheel);
  if (k < 0) throw bad(`The measurement ${m.id} has a value per axle: name one in ${what} with "axle": ${list(AXLES.map(quote), 'or')}.`);
  return k;
}

function unitFits(m, unit, what) {
  if (unit !== undefined && unit !== null && unit !== m.unit) {
    throw bad(`The measurement ${m.id} is ${unitText(m)}, not ${typeof unit === 'string' ? unit : 'that'}: ${what} counts ${unitText(m)}.`);
  }
}

/** One part of a measurement for a condition or a grouping (spec: its wheel or axle): (i) -> number. Throws when the run
 *  lacks the value, then when the part is not named right. */
function reader(run, m, spec, what) {
  let v;
  try {
    v = valuesOf(run, m);
  } catch (e) {
    if (e instanceof AnalysisError) throw new AnalysisError(e.code, `${what[0].toUpperCase()}${what.slice(1)} on ${m.id} cannot be answered for this run. ${e.message}`);
    throw e;
  }
  const k = partOf(m, spec, what), per = PER_VALUES[m.per];
  return { k, at: k < 0 ? i => v[i] : i => v[i * per + k] };
}

/** The records of a range: { a, b } (both in), and whether the question named a range. */
function span(run, range) {
  if (range === undefined || range === null) return { a: run.from, b: run.to, own: false };
  if (typeof range !== 'object' || Array.isArray(range)) throw bad(RANGE_FORMS);
  if ('corner' in range) throw new AnalysisError('not-known', CORNERS_NOT_KNOWN);
  const kind = 'time' in range ? 'time' : 'distance' in range ? 'distance' : null;
  if (!kind) throw bad(RANGE_FORMS);
  const ab = range[kind], unit = kind === 'time' ? 'seconds' : 'metres';
  if (!Array.isArray(ab) || ab.length !== 2 || !isNum(ab[0]) || !isNum(ab[1]) || !(ab[0] < ab[1])) {
    throw bad(`A ${kind} range is two numbers in ${unit} from the stage's start, the first smaller: { "${kind}": [from, to] }.`);
  }
  const axis = kind === 'time' ? timeOf(run) : distanceOf(run), n = run.cols.n;
  const a = firstAtLeast(axis, ab[0]), b = firstAtLeast(axis, ab[1] + 1e-9 * Math.max(1, Math.abs(ab[1]))) - 1;
  if (a >= n || b < a) {
    const time = timeOf(run), dist = distanceOf(run);
    throw bad(`No record of this run lies from ${ab[0]} to ${ab[1]} ${kind === 'time' ? 's' : 'm'}: its records go from ${secs(time[0])} s to `
      + `${secs(time[n - 1])} s, which is ${metres(dist[0])} m to ${metres(dist[n - 1])} m, counted from the stage's start.`);
  }
  return { a, b, own: true };
}
const RANGE_FORMS = 'A range is { "time": [from, to] } in seconds or { "distance": [from, to] } in metres from the stage\'s start, '
  + 'or { "corner": n, "phase": name } for a corner.';

/** The first index of a rising array whose value is at least v (its length when none is). */
function firstAtLeast(A, v) {
  let lo = 0, hi = A.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (A[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The conditions of `where`: a list of (i) -> boolean, all of which a record must pass. */
function conditions(run, where) {
  if (where === undefined || where === null) return [];
  if (!Array.isArray(where)) throw bad('"where" is a list of conditions such as { "value": "motion.speed", "is": ">", "to": 50 }, joined with and.');
  return where.map(c => {
    if (!c || typeof c !== 'object') throw bad('A condition is { "value": id, "is": "<", "<=", ">", ">=" or "between", "to": a number }.');
    const m = measurement(c.value);
    const { at } = reader(run, m, c, 'a filter');
    unitFits(m, c.unit, 'the filter');
    if (!COMPARE.includes(c.is)) throw bad(`A condition compares with "is": ${list(COMPARE.map(quote), 'or')}.`);
    if (c.is === 'between') {
      const [lo, hi] = Array.isArray(c.to) ? c.to : [];
      if (!Array.isArray(c.to) || c.to.length !== 2 || !isNum(lo) || !isNum(hi) || lo > hi) {
        throw bad(`"between" takes two numbers ${unitText(m)}, the lower first: "to": [low, high].`);
      }
      return i => { const v = at(i); return v >= lo && v <= hi; };
    }
    if (!isNum(c.to)) throw bad(`The filter on ${m.id} compares with a number ${unitText(m)}: "to": 50, not ${JSON.stringify(c.to) ?? 'nothing'}.`);
    const to = c.to;
    return { '<': i => at(i) < to, '<=': i => at(i) <= to, '>': i => at(i) > to, '>=': i => at(i) >= to }[c.is];
  });
}

/** groupBy: { label(key) -> group, key(i) -> number | NaN (outside), keys: fixed keys | null, value: true for a value's }. */
function grouping(run, groupBy) {
  if (groupBy === undefined || groupBy === null) return null;
  if (typeof groupBy !== 'object' || Array.isArray(groupBy)) throw bad(GROUP_FORMS);
  if ('by' in groupBy) {
    if (!GROUP_BY.includes(groupBy.by)) throw bad(`A grouping "by" is ${list(GROUP_BY.map(quote), 'or')}. ${GROUP_FORMS}`);
    if (groupBy.by !== 'gear') throw new AnalysisError('not-known', CORNERS_NOT_KNOWN);
    const m = measurement('driver.gear'), v = valuesOf(run, m);
    return { key: i => v[i], keys: null, label: g => ({ [keyOf(m)]: g }), value: false };
  }
  const m = measurement(groupBy.value);
  const { at, k } = reader(run, m, groupBy, 'a grouping');
  unitFits(m, groupBy.unit, 'the grouping');
  const name = keyOf(m) + (k < 0 ? '' : ` ${(m.per === 'wheel' ? WHEELS : AXLES)[k]}`);
  const edge = v => Number(v.toPrecision(10));
  const steps = groupBy.steps;
  if (isNum(steps) && steps > 0) {
    return { key: i => Math.floor(at(i) / steps), keys: null, label: g => ({ [name]: [edge(g * steps), edge((g + 1) * steps)] }), value: true, m, steps };
  }
  if (Array.isArray(steps) && steps.length >= 2 && steps.every(isNum) && steps.every((e, j) => j === 0 || e > steps[j - 1])) {
    if (steps.length - 1 > MOST_GROUPS) throw bad(`At most ${MOST_GROUPS} groups can be asked for; ${steps.length - 1} were.`);
    const last = steps.length - 1;
    return {
      key: i => {
        const v = at(i);
        if (!(v >= steps[0] && v <= steps[last])) return Number.NaN;
        let j = firstAtLeast(steps, v);
        if (steps[j] === v && j < last) return j; // on an edge: the group it starts
        return j - 1;
      },
      keys: Array.from({ length: last }, (_, j) => j), label: j => ({ [name]: [steps[j], steps[j + 1]] }), value: true,
    };
  }
  throw bad(`A grouping by ${m.id} takes "steps": a width ${unitText(m)} (more than 0), or a list of rising edges such as [0, 50, 100].`);
}
const GROUP_FORMS = 'A grouping is { "value": id, "steps": a width or a list of edges } or { "by": "gear" }.';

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

/** The statistics of one part over a row's records: an object, or NO_VALUE when no record has a number. */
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
  let mean = 0;
  for (let p = 0; p < count; p++) mean += wts[p] * vals[p];
  mean /= total;
  const q = stats.filter(s => s in QUANTILE).map(s => [s, QUANTILE[s]]);
  const qv = q.length ? quantiles(vals, wts, count, total, q, lo, hi, buf) : {};
  for (const s of stats) {
    if (s === 'mean') out.mean = rounded(m, mean);
    else if (s === 'min') out.min = rounded(m, lo);
    else if (s === 'max') out.max = rounded(m, hi);
    else if (s === 'spread') {
      let ss = 0;
      for (let p = 0; p < count; p++) ss += wts[p] * (vals[p] - mean) ** 2;
      out.spread = rounded(m, Math.sqrt(ss / total));
    } else if (s in QUANTILE) out[s] = rounded(m, qv[s]);
  }
  if (count < idx.length && seconds < rowSeconds - 5e-4) out.seconds = secs(seconds);
  return out;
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
const partsOf = m => (m.per === 'wheel' ? WHEELS.map((w, k) => [w, k]) : m.per === 'axle' ? AXLES.map((a, k) => [a, k]) : [[null, 0]]);

/** The link of two available values over a row's records. */
function link(A, B, idx, w) {
  const values = [keyOf(A.m), keyOf(B.m)];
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
function read(run, ms) {
  const got = [], missing = [];
  for (const m of ms) {
    try {
      got.push({ m, v: valuesOf(run, m) });
    } catch (e) {
      if (!(e instanceof AnalysisError)) throw e;
      missing.push({ value: m.id, why: e.message });
    }
  }
  return { got, missing };
}

/** The range as an answer says it: where it starts and ends in seconds and metres, its records and seconds. */
function rangeOf(run, a, b) {
  const time = timeOf(run), dist = distanceOf(run), w = weightsOf(run);
  let seconds = 0;
  for (let i = a; i <= b; i++) seconds += w[i];
  return { fromS: secs(time[a]), toS: secs(time[b]), fromM: metres(dist[a]), toM: metres(dist[b]), records: b - a + 1, seconds: secs(seconds) };
}

/** Answer a question about a run's measurements (see the top of this file). Throws AnalysisError. */
export function measure(run, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw bad(`A question names its values: { "values": a list of 1 to ${MOST_VALUES} measurement ids }, and may add "where", "groupBy", "range" and "stats".`);
  }
  const ms = valuesAsked(request.values);
  const stats = request.stats ?? DEFAULT_STATS;
  if (!Array.isArray(stats) || !stats.length || stats.some(s => !STATS.includes(s))) {
    throw bad(`"stats" is a list of ${list(STATS.map(quote))}.`);
  }
  if (stats.includes('link') && ms.length < 2) throw bad('A link needs two values: the first two of "values" are linked.');
  const { a, b, own } = span(run, request.range);
  const tests = conditions(run, request.where);
  const group = grouping(run, request.groupBy);
  const { got, missing } = read(run, ms);
  const w = weightsOf(run), range = rangeOf(run, a, b);

  // the records each row holds: kept by every condition, put in their group
  const kept = new Int32Array(b - a + 1), keys = new Float64Array(b - a + 1);
  let nk = 0, outRecords = 0, outSeconds = 0;
  for (let i = a; i <= b; i++) {
    let ok = true;
    for (const t of tests) if (!t(i)) { ok = false; break; }
    if (!ok) continue;
    const key = group ? group.key(i) : 0;
    if (!Number.isFinite(key)) { outRecords++; outSeconds += w[i]; continue; }
    kept[nk] = i; keys[nk] = key; nk++;
  }
  const rowKeys = group?.keys ?? [...new Set(keys.subarray(0, nk))].sort((x, y) => x - y);
  if (rowKeys.length > MOST_GROUPS) {
    throw bad(`Grouping by ${group.m.id} in steps of ${group.steps} ${group.m.unit} makes ${rowKeys.length} groups; at most ${MOST_GROUPS} can be `
      + 'asked for, so a larger step is needed.');
  }
  const rowOf = new Map(rowKeys.map((k, r) => [k, r]));
  const sizes = new Int32Array(rowKeys.length);
  for (let p = 0; p < nk; p++) sizes[rowOf.get(keys[p])]++;
  const members = Array.from(sizes, s => new Int32Array(s)), fill = new Int32Array(rowKeys.length);
  for (let p = 0; p < nk; p++) { const r = rowOf.get(keys[p]); members[r][fill[r]++] = kept[p]; }
  if (!group && !members.length) members.push(new Int32Array(0));

  const most = Math.max(1, ...members.map(x => x.length));
  const buf = { vals: new Float64Array(most), wts: new Float64Array(most), a: new Int32Array(most), b: new Int32Array(most) };
  const valueStats = stats.filter(s => VALUE_STATS.includes(s));
  let records = 0, seconds = 0;
  const rows = members.map((idx, r) => {
    let rs = 0;
    for (const i of idx) rs += w[i];
    records += idx.length; seconds += rs;
    const row = group ? { group: group.label(rowKeys[r]) } : {};
    row.records = idx.length;
    row.seconds = secs(rs);
    if (!idx.length) return row;
    if (stats.includes('share') && range.seconds > 0) row.share_pct = round(100 * rs / range.seconds, 1);
    if (stats.includes('link')) {
      const [A, B] = ms.slice(0, 2).map(m => got.find(g => g.m === m));
      row.link = A && B ? link(A, B, idx, w) : { values: ms.slice(0, 2).map(keyOf), notKnown: 'one of the two values is not in this run (see missing)' };
    }
    if (valueStats.length) {
      for (const { m, v } of got) {
        const per = PER_VALUES[m.per], parts = partsOf(m);
        if (per === 1) row[keyOf(m)] = describe(v, 1, 0, idx, w, valueStats, rs, m, buf);
        else row[keyOf(m)] = Object.fromEntries(parts.map(([name, k]) => [name, describe(v, per, k, idx, w, valueStats, rs, m, buf)]));
      }
    }
    return row;
  });

  const answer = { run: run.name, range, records, seconds: secs(seconds), rows };
  if (group?.value && outRecords) answer.outside = { records: outRecords, seconds: secs(outSeconds) };
  if (missing.length) answer.missing = missing;
  if (stats.includes('link')) answer.linkNote = LINK_NOTE;
  const stageNote = own ? null : run.why('stage');
  if (stageNote) answer.note = stageNote;
  return answer;
}

// ------------------------------------------------------------------ series

/** Values over time or distance, thinned to equal steps (see the top of this file). Throws AnalysisError. */
export function series(run, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw bad(`A series names its values: { "values": a list of 1 to ${MOST_VALUES} measurement ids }, and may add "range", "points" and "by".`);
  }
  const ms = valuesAsked(request.values);
  const by = request.by ?? 'time';
  if (by !== 'time' && by !== 'distance') throw bad('A series runs "by" "time" or "distance".');
  const asked = request.points ?? DEFAULT_POINTS;
  if (!Number.isInteger(asked) || asked < 1) throw bad(`"points" is a whole number from 1 to ${MOST_POINTS}.`);
  const points = Math.min(asked, MOST_POINTS);
  const { a, b, own } = span(run, request.range);
  const { got, missing } = read(run, ms);
  const axis = by === 'time' ? timeOf(run) : distanceOf(run), time = timeOf(run), dist = distanceOf(run), w = weightsOf(run);
  const lo = axis[a], width = (axis[b] - lo) / points;
  if (!(width > 0)) throw bad(`This range covers no ${by === 'time' ? 'time' : 'distance'}, so it has no steps.`);

  // per step: its first record, and per value and part the weighted sum, the plain sum and count, the lowest and highest
  const cols = got.flatMap(({ m, v }) => partsOf(m).map(([name, k]) => ({ m, v, per: PER_VALUES[m.per], k, name })));
  const first = new Int32Array(points).fill(-1);
  const acc = cols.map(() => ({ sw: new Float64Array(points), swv: new Float64Array(points), sv: new Float64Array(points), n: new Int32Array(points),
    lo: new Float64Array(points).fill(Infinity), hi: new Float64Array(points).fill(-Infinity) }));
  for (let i = a; i <= b; i++) {
    let s = Math.floor((axis[i] - lo) / width);
    if (s >= points) s = points - 1;
    if (s < 0) s = 0;
    if (first[s] < 0) first[s] = i;
    for (let c = 0; c < cols.length; c++) {
      const x = cols[c].v[i * cols[c].per + cols[c].k];
      if (!Number.isFinite(x)) continue;
      const q = acc[c];
      q.sw[s] += w[i]; q.swv[s] += w[i] * x; q.sv[s] += x; q.n[s]++;
      if (x < q.lo[s]) q.lo[s] = x;
      if (x > q.hi[s]) q.hi[s] = x;
    }
  }
  let empty = false;
  const rows = [];
  for (let s = 0; s < points; s++) {
    if (first[s] < 0) continue;
    const row = [secs(time[first[s]]), metres(dist[first[s]])];
    cols.forEach(({ m }, c) => {
      const q = acc[c];
      if (!q.n[s]) { row.push(null, null, null); empty = true; return; }
      const mean = q.sw[s] > 0 ? q.swv[s] / q.sw[s] : q.sv[s] / q.n[s];
      row.push(rounded(m, mean), rounded(m, q.lo[s]), rounded(m, q.hi[s]));
    });
    rows.push(row);
  }
  const columns = ['s', 'm', ...cols.flatMap(({ m, name }) => {
    const key = keyOf(m) + (name ? ` ${name}` : '');
    return [key, `${key} lo`, `${key} hi`];
  })];
  const { fromS, toS, fromM, toM } = rangeOf(run, a, b);
  const answer = { run: run.name, range: { fromS, toS, fromM, toM }, by, [by === 'time' ? 'step_s' : 'step_m']: by === 'time' ? secs(width) : metres(width),
    points: rows.length, columns, rows };
  if (missing.length) answer.missing = missing;
  const notes = [
    asked > MOST_POINTS && `At most ${MOST_POINTS} points are given; ${asked} were asked for.`,
    empty && 'A null is a step in which that value has no number.',
    !own && run.why('stage'),
  ].filter(Boolean);
  if (notes.length) answer.note = notes.join(' ');
  return answer;
}
