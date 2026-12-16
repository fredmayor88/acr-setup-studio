// Task 6: the table of measurements (js/analysis/measurements.js, its groups in js/analysis/groups/) and the questions an AI
// program asks about them (js/analysis/query.js: measure, series), with the run's time, distance and record weights
// (js/analysis/along.js). On the made-up run of testlib/analysisRun.js, against answers worked out by hand from how it is
// made (its corner, its braking, its jump, its speeds and pedals), never against the car's model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { AXLES, GROUPS, MEASUREMENTS, WHEELS, keyOf, listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { MOST_POINTS, STATS, measure, series } from '../js/analysis/query.js';
import { distanceOf, timeOf, weightsOf } from '../js/analysis/along.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = (made, more = {}) => openRun({ name: made.name, bytes: made.bytes, carData, setups: {}, ...more });
const throwsCode = (fn, code, what, says) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, `${what}: ${e.message}`);
  plain(e.message, what);
  for (const s of [says ?? []].flat()) assert.ok(e.message.includes(s), `${what}: "${e.message}" names ${s}`);
  return true;
});
/** A sentence for an AI program: plain, ends with a full stop, no path, no "average", never "drive" for the run, no advice. */
function plain(s, what) {
  assert.equal(typeof s, 'string', what);
  assert.match(s, /^[A-Z"].*\.$/s, `${what}: a sentence: ${s}`);
  assert.doesNotMatch(s, /\\|[A-Za-z]:\/|\/(Users|home)\/|average|\bdrive\b|undefined|null|NaN|\[object|\bshould\b|\btry\b/i, `${what}: ${s}`);
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
/** Every number in an answer is finite, and no NaN or null is in it (series' rows may hold null where its note says so). */
function clean(answer, what, { nullsAllowed = false } = {}) {
  const json = JSON.stringify(answer);
  assert.doesNotMatch(json, /NaN|Infinity/, what);
  if (!nullsAllowed) assert.doesNotMatch(json, /null/, `${what}: no null`);
  (function walk(v, at) {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${what}: ${at} is ${v}`);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
  })(answer, 'answer');
}

const made = madeRun();
const run = open(made);
const T0 = run.cols.t[run.from];
const at = t => +(t - T0).toFixed(6); // a time of the made-up run (t from its first record) as the questions count it
const K = made.known;
const STEP = K.step;
// the stage's seconds as the records weigh them: each record up to the next one, from `from` to `to`
const STAGE_S = (run.to + 1 - run.from) * STEP;

// ------------------------------------------------------------------ the table

test('task 6: every measurement has its id, group, unit, values per record, source, sign, text and needs, and gives one value per record and part', () => {
  assert.ok(MEASUREMENTS.length >= 20, `${MEASUREMENTS.length} measurements`);
  const ids = new Set();
  for (const m of MEASUREMENTS) {
    assert.match(m.id, /^[a-z]+\.[a-z][A-Za-z]*$/, `${m.id}: words with a dot`);
    assert.ok(!ids.has(m.id), `${m.id} once`);
    ids.add(m.id);
    assert.ok(GROUPS.includes(m.group), `${m.id}: group ${m.group}`);
    assert.ok(['car', 'axle', 'wheel'].includes(m.per), `${m.id}: per`);
    assert.ok(['game', 'calculated'].includes(m.source), `${m.id}: source`);
    assert.equal(typeof m.unit, 'string', `${m.id}: unit`);
    assert.equal(typeof m.sign, 'string', `${m.id}: sign`);
    assert.ok(Array.isArray(m.needs), `${m.id}: needs`);
    plain(m.text, m.id);
    assert.ok(m.text.split(/(?<=\.)\s+(?=[A-Z])/).length <= 2, `${m.id}: one or two sentences: ${m.text}`);
    assert.doesNotMatch(m.text, /\b(soften|stiffen|raise|lower|increase|reduce|improve)\b/i, `${m.id}: no tip`);
    const v = valuesOf(run, m);
    assert.ok(v instanceof Float32Array, m.id);
    assert.equal(v.length, run.cols.n * { car: 1, axle: 2, wheel: 4 }[m.per], `${m.id}: values per record`);
  }
  for (const g of ['driver', 'motion', 'tyres']) assert.ok(MEASUREMENTS.some(m => m.group === g), g);
  assert.deepEqual([...WHEELS], ['fl', 'fr', 'rl', 'rr']);
  assert.deepEqual([...AXLES], ['front', 'rear']);
  // worked out once per run, then kept with it
  const m = measurement('motion.speed');
  assert.equal(valuesOf(run, m), valuesOf(run, m));
});

test('task 6: the recorded values in the units a player uses: percent, degrees, °C, the gear as the dashboard shows it', () => {
  const c = run.cols, i = Math.round(10 / STEP); // in the corner, t = 10 s
  const v = (id, k = 0) => valuesOf(run, measurement(id))[i * { car: 1, axle: 2, wheel: 4 }[measurement(id).per] + k];
  near(v('motion.speed'), 72, 1e-3, 'km/h');
  near(v('driver.throttle'), 45, 1e-4, 'throttle in percent');
  near(v('driver.brake'), 0, 0, 'brake');
  near(v('driver.clutch'), 100, 1e-4, 'clutch engaged: 100 %');
  assert.equal(v('driver.gear'), 3, 'the game\'s 4 is third gear');
  assert.equal(valuesOf(run, measurement('driver.gear'))[0], 0, 'standing in neutral: the game\'s 1 is 0');
  // the steering: the game's value in percent, positive to the right; the corner turns right
  const wheelbase = carData['lancia-stratos'].game.car.wheelbase;
  near(v('driver.steering'), Math.atan(wheelbase / 50) / (33 * Math.PI / 180) * 100, 1e-3, 'steering percent');
  assert.ok(v('driver.steering') > 0);
  // a right-hand corner of 50 m at 20 m/s: 0.8155 g to the right (negative), turning right at 22.92 °/s (negative)
  near(v('motion.gSideways'), -K.corner.latG, 1e-4, 'sideways g');
  near(v('motion.yawRate'), -20 / 50 * 180 / Math.PI, 1e-3, 'yaw rate in °/s');
  near(v('motion.gAlong'), 0, 1e-6, 'steady speed');
  near(valuesOf(run, measurement('motion.gAlong'))[Math.round(17 / STEP)], -8 / 9.81, 1e-4, 'braking: negative');
  near(valuesOf(run, measurement('motion.gVertical'))[Math.round(14.6 / STEP)], -1, 1e-6, 'in the air: -1 g');
  near(v('motion.pitch'), 0, 0, 'level');
  // the tyres: their own columns, converted
  for (let k = 0; k < 4; k++) {
    near(v('tyre.slipAngle', k), c.slipAngle[i * 4 + k] * 180 / Math.PI, 1e-4, 'slip angle in degrees');
    near(v('tyre.slipRatio', k), c.slipRatio[i * 4 + k] * 100, 1e-4, 'slip ratio in percent');
    near(v('tyre.forceSideways', k), c.fy[i * 4 + k], 1e-2, 'force across in N');
    near(v('tyre.forceAlong', k), c.fx[i * 4 + k], 1e-2, 'force along in N');
    near(v('tyre.aligningTorque', k), c.mz[i * 4 + k], 1e-3, 'N·m');
    near(v('tyre.load', k), c.wheelLoad[i * 4 + k], 1e-2, 'N');
    near(v('tyre.pressure', k), c.wheelsPressure[i * 4 + k], 1e-4, 'psi');
    near(v('tyre.temperature', k), 330 - 273.15, 1e-3, 'kelvin to °C');
    near(v('tyre.wheelSpeed', k), c.wheelAngularSpeed[i * 4 + k] * 60 / (2 * Math.PI), 1e-2, 'rad/s to rpm');
  }
  // the corner turns right: the tyres push the car to the right (negative)
  assert.ok(v('tyre.forceSideways', 0) < 0 && v('tyre.slipAngle', 0) < 0);
});

test('task 6: listMeasurements by group and by a search word; a measurement by its id; an unknown id names the closest ones', () => {
  const driver = listMeasurements({ group: 'driver' });
  assert.ok(driver.length >= 5 && driver.every(m => m.group === 'driver'));
  assert.ok(driver.every(m => !('get' in m)), 'no functions in the list');
  const all = listMeasurements();
  assert.ok(all.length > driver.length);
  const slip = listMeasurements({ search: 'SLIP' });
  assert.ok(slip.some(m => m.id === 'tyre.slipAngle') && slip.some(m => m.id === 'tyre.slipRatio'), 'a search word, any case');
  assert.ok(slip.every(m => `${m.id} ${m.text}`.toLowerCase().includes('slip')));
  // the values the game does not send are listed with the reason
  const wear = all.find(m => m.id === 'tyre.wear');
  assert.equal(wear.absent, 'not sent by the game');
  assert.equal(all.find(m => m.id === 'road.surface').absent, 'not in the data');
  throwsCode(() => listMeasurements({ group: 'nope' }), 'bad-request', 'unknown group', ['driver', 'motion', 'tyres']);
  assert.equal(measurement('tyre.load').id, 'tyre.load');
  throwsCode(() => measurement('motion.sped'), 'bad-request', 'a typing error', 'motion.speed');
  throwsCode(() => measurement('speed'), 'bad-request', 'a bare word', 'motion.speed');
  throwsCode(() => measurement('tyre.slipangle'), 'bad-request', 'the wrong case', 'tyre.slipAngle');
  throwsCode(() => measurement(42), 'bad-request', 'not a text');
  assert.equal(keyOf(measurement('motion.speed')), 'motion.speed_kmh');
  assert.equal(keyOf(measurement('driver.gear')), 'driver.gear');
});

// ------------------------------------------------------------------ time, distance, weights

test('task 6: time and distance count from the stage\'s start; each record weighs the time up to the next one, a gap of more than 0.1 s nothing', () => {
  const time = timeOf(run), dist = distanceOf(run), w = weightsOf(run);
  assert.equal(time, timeOf(run), 'kept with the run');
  assert.equal(dist, distanceOf(run), 'kept with the run');
  assert.equal(time[run.from], 0);
  assert.equal(dist[run.from], 0);
  near(time[run.to], K.stage.ms / 1000, 0.011, 'the finish');
  // the distance driven from the start to the finish, worked out from the speeds when the run was made
  near(dist[run.to], K.stage.distance, K.stage.distance * 0.002, 'the stage\'s distance');
  assert.ok(dist[0] <= 0 && time[0] < 0, 'before the start: negative');
  for (let i = 1; i < run.cols.n; i++) assert.ok(dist[i] >= dist[i - 1], 'never backwards');
  // the corner: 90 degrees of a 50 m radius, 78.54 m
  const ci = t => Math.round(t / STEP);
  near(dist[ci(K.corner.to)] - dist[ci(K.corner.from)], K.corner.length, 0.2, 'the corner\'s length');
  near(w[5], STEP, 1e-9, 'a record weighs up to the next');
  assert.equal(w[run.cols.n - 1], 0, 'the last record weighs nothing');
  // a gap in the records: a record before a gap of more than 0.1 s weighs nothing, and the distance goes on by the line
  const cols = { ...made.cols, t: made.cols.t.slice() };
  for (let i = 3000; i < cols.n; i++) cols.t[i] += 0.5;
  const gapped = openRun({ name: 'gap.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started,
    setup: made.setup }), carData });
  const wg = weightsOf(gapped);
  assert.equal(wg[2999], 0);
  near(wg[2998], STEP, 1e-9, 'before the gap');
  near(distanceOf(gapped)[3000] - distanceOf(gapped)[2999], 20 * STEP, 1e-3, 'the line across the gap');
});

test('task 6: a record whose position jumps far beyond what its speed allows counts the speed\'s length (one record placed far away)', () => {
  const P = made.cols.tyreContactPoint.slice();
  for (let k = 0; k < 4; k++) P[(3000 * 4 + k) * 3] += 400;
  const cols = { ...made.cols, tyreContactPoint: P };
  const odd = openRun({ name: 'odd.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started,
    setup: made.setup }), carData });
  near(distanceOf(odd)[odd.to], K.stage.distance, K.stage.distance * 0.002, 'the stage\'s distance as without the jump');
});

// ------------------------------------------------------------------ measure

test('task 6: measure without a range covers the stage from its start to its finish and says which seconds and metres', () => {
  const a = measure(run, { values: ['motion.speed'] });
  assert.equal(a.run, run.name);
  assert.equal(a.range.fromS, 0);
  near(a.range.toS, K.stage.ms / 1000, 0.011, 'to the finish');
  assert.equal(a.range.fromM, 0);
  near(a.range.toM, K.stage.distance, 1, 'metres');
  assert.equal(a.range.records, run.to - run.from + 1);
  near(a.range.seconds, STAGE_S, 1e-6, 'seconds weighed');
  assert.equal(a.records, a.range.records, 'no filter: every record');
  assert.equal(a.rows.length, 1);
  const s = a.rows[0]['motion.speed_kmh'];
  near(s.max, 72 * Math.hypot(20, 9.81 * 0.5) / 20, 0.1, 'the highest: in the air, falling');
  near(s.min, 4 * (T0 - 2) * 3.6, 0.01, 'the lowest: at the start');
  assert.deepEqual(Object.keys(s).sort(), ['max', 'mean', 'min'], 'mean, min and max unless asked');
  assert.ok(!('missing' in a) && !('note' in a), 'nothing missing, the stage known');
  clean(a, 'stage');
});

test('task 6: each statistic against a hand-worked number: speeding up from 14.4 to 43.2 km/h evenly over 2 s', () => {
  const a = measure(run, { values: ['motion.speed'], range: { time: [at(3), at(5)] }, stats: ['mean', 'median', 'spread', 'min', 'max', 'p10', 'p90'] });
  const s = a.rows[0]['motion.speed_kmh'];
  near(a.seconds, 2, 0.004, 'two seconds');
  near(s.mean, 28.8, 0.05, 'mean');
  near(s.median, 28.8, 0.05, 'median');
  near(s.p10, 14.4 + 0.1 * 28.8, 0.05, 'p10');
  near(s.p90, 14.4 + 0.9 * 28.8, 0.05, 'p90');
  near(s.min, 14.4, 0.05, 'min');
  near(s.max, 43.2, 0.05, 'max');
  near(s.spread, 28.8 / Math.sqrt(12), 0.02, 'spread: the standard deviation of an even spread');
  // rounded to what the value carries: km/h to 0.1
  for (const v of Object.values(s)) assert.equal(v, Math.round(v * 10) / 10);
  // time-weighted: half of the records at 72 km/h but over a quarter of the time... the same speeds, twice as many records
  const b = measure(run, { values: ['motion.speed'], range: { distance: [a.range.fromM, a.range.toM] }, stats: ['mean'] });
  near(b.rows[0]['motion.speed_kmh'].mean, 28.8, 0.1, 'the same stretch by its metres');
});

test('task 6: share is the share of the range\'s time a filter keeps; link is the correlation of two values with its record count', () => {
  // full throttle from the start to 7 s, of the stage's time
  const full = measure(run, { values: ['driver.throttle'], where: [{ value: 'driver.throttle', is: '>=', to: 99 }], stats: ['share', 'mean'] });
  near(full.rows[0].share_pct, 100 * (7 - T0) / STAGE_S, 0.1, 'share of full throttle');
  near(full.seconds, 7 - T0, 0.004, 'its seconds');
  assert.equal(full.rows[0]['driver.throttle_pct'].mean, 100);
  // braking at 80 % from 16.427 s to 17.677 s
  const brake = measure(run, { values: ['driver.brake'], where: [{ value: 'driver.brake', is: 'between', to: [50, 90] }], stats: ['share'] });
  near(brake.rows[0].share_pct, 100 * 1.25 / STAGE_S, 0.1, 'share braking');
  // the yaw rate (turning in the corner, 8.5 to 12.427 s) and the brake (16.427 to 17.677 s) never together, from 7.5 to
  // 18 s: two values that are each one number or 0 give -sqrt(pA pB / ((1 - pA)(1 - pB))); the yaw rate is negative
  const pA = (12.427 - 8.5) / 10.5, pB = 1.25 / 10.5;
  const l = measure(run, { values: ['motion.yawRate', 'driver.brake'], range: { time: [at(7.5), at(18)] }, stats: ['link'] });
  near(l.rows[0].link.r, Math.sqrt(pA * pB / ((1 - pA) * (1 - pB))), 0.004, 'link by hand');
  assert.deepEqual(l.rows[0].link.values, ['motion.yawRate_degps', 'driver.brake_pct']);
  assert.equal(l.rows[0].link.records, l.records);
  assert.match(l.linkNote, /without one causing the other/);
  plain(l.linkNote, 'link note');
  // turning and the sideways g move exactly together in the corner at a steady speed
  const one = measure(run, { values: ['motion.yawRate', 'motion.gSideways'], range: { time: [at(7.5), at(12)] }, stats: ['link'] });
  near(one.rows[0].link.r, 1, 1e-3, 'yaw rate and sideways g');
  // a wheel value with a car value: per wheel
  const lw = measure(run, { values: ['tyre.forceSideways', 'motion.gSideways'], range: { time: [at(7.5), at(12)] }, stats: ['link'] });
  for (const w of WHEELS) near(lw.rows[0].link[w].r, 1, 0.01, `force across ${w} with the sideways g`);
  throwsCode(() => measure(run, { values: ['motion.speed'], stats: ['link'] }), 'bad-request', 'link needs two values', 'two');
});

test('task 6: a filter on one wheel; per-wheel values answer per wheel', () => {
  // the front left tyre has no load only in the air: 0.5 s
  const a = measure(run, { values: ['tyre.load', 'motion.gVertical'], where: [{ value: 'tyre.load', wheel: 'fl', is: '<=', to: 0 }],
    stats: ['mean', 'max'] });
  near(a.seconds, K.jump.seconds, 0.004, 'in the air');
  const row = a.rows[0];
  assert.deepEqual(Object.keys(row['tyre.load_N']), ['fl', 'fr', 'rl', 'rr']);
  for (const w of WHEELS) assert.equal(row['tyre.load_N'][w].max, 0);
  assert.equal(row['motion.gVertical_g'].mean, -1);
  // two conditions are joined with and: in the air and above 73 km/h (falling fast enough: after 0.3415 s of the 0.5 s)
  const b = measure(run, { values: ['motion.speed'], where: [{ value: 'tyre.load', wheel: 'fl', is: '<=', to: 0 },
    { value: 'motion.speed', is: '>', to: 73 }] });
  near(b.seconds, 0.5 - Math.sqrt((73 / 3.6) ** 2 - 400) / 9.81, 0.004, 'in the air and above 73 km/h');
  throwsCode(() => measure(run, { values: ['motion.speed'], where: [{ value: 'tyre.load', is: '<=', to: 0 }] }), 'bad-request',
    'a wheel value without its wheel', ['fl', 'fr', 'rl', 'rr']);
  throwsCode(() => measure(run, { values: ['motion.speed'], where: [{ value: 'motion.speed', wheel: 'fl', is: '>', to: 0 }] }), 'bad-request',
    'a wheel for a car value');
});

test('task 6: a filter that keeps nothing gives 0 records and no numbers', () => {
  const a = measure(run, { values: ['motion.speed', 'tyre.load'], where: [{ value: 'driver.brake', is: '>', to: 100 }],
    stats: ['mean', 'median', 'share', 'p90'] });
  assert.equal(a.records, 0);
  assert.equal(a.seconds, 0);
  assert.deepEqual(a.rows, [{ records: 0, seconds: 0 }]);
  clean(a, 'nothing kept');
});

test('task 6: grouping by gear, and by a value in steps of a width or between edges', () => {
  // gears as the dashboard shows them: first under 8 m/s (to 4 s), second under 14 m/s (to 5.5 s, and again from 17.177 s
  // braking), third above
  const g = measure(run, { values: ['motion.speed'], groupBy: { by: 'gear' }, stats: ['share', 'max'] });
  assert.deepEqual(g.rows.map(r => r.group['driver.gear']), [1, 2, 3]);
  const sec = Object.fromEntries(g.rows.map(r => [r.group['driver.gear'], r.seconds]));
  near(sec[1], 4 - T0, 0.006, 'first gear');
  near(sec[2], 1.5 + (K.stage.finish + STEP - 17.177), 0.006, 'second gear');
  near(sec[3], 17.177 - 5.5, 0.006, 'third gear');
  near(g.rows.reduce((s, r) => s + r.share_pct, 0), 100, 0.2, 'the shares add up');
  near(g.rows[0]['motion.speed_kmh'].max, 28.8, 0.05, 'first gear up to 8 m/s');
  // steps of 18 km/h
  const s = measure(run, { values: ['driver.throttle'], groupBy: { value: 'motion.speed', steps: 18 }, stats: ['mean'] });
  assert.deepEqual(s.rows.map(r => r.group['motion.speed_kmh']), [[0, 18], [18, 36], [36, 54], [54, 72], [72, 90]]);
  const want = [1.25 - (T0 - 2), 1.25, 1.25 + 0.625 + (K.stage.finish + STEP - 17.677), 1.25 + 0.625, 16.427 - 7];
  s.rows.forEach((r, k) => near(r.seconds, want[k], 0.006, `${r.group['motion.speed_kmh']}`));
  assert.equal(s.rows[0]['driver.throttle_pct'].mean, 100, 'speeding up from the start');
  // edges given: every group answers, also an empty one, and what lies outside is said
  const e = measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: [36, 54, 60, 72] } });
  assert.deepEqual(e.rows.map(r => r.group['motion.speed_kmh']), [[36, 54], [54, 60], [60, 72]]);
  near(e.rows[0].seconds, want[2], 0.006, 'from 36 to under 54');
  near(e.outside.seconds, want[0] + want[1] + K.jump.seconds, 0.01, 'under 36, and above 72 in the air');
  // the last edge is in: 72 km/h counts in [60, 72]
  const top = measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: [60, 72] } });
  assert.ok(top.rows[0].seconds > 9, 'the steady 72 km/h');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: 0.01 } }), 'bad-request', 'too many groups');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: [5, 3] } }), 'bad-request', 'edges not rising');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { by: 'colour' } }), 'bad-request', 'unknown grouping', ['gear', 'corner']);
});

test('task 6: grouping and ranges by corner are not known until the corners are found (Task 7)', () => {
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { by: 'corner' } }), 'not-known', 'by corner');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { by: 'phase' } }), 'not-known', 'by phase');
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1 } }), 'not-known', 'one corner');
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'entry' } }), 'not-known', 'a phase');
  throwsCode(() => series(run, { values: ['motion.speed'], range: { corner: 1 } }), 'not-known', 'series of a corner');
});

test('task 6: what the run does not have is missing with its sentence, and the other values still answer', () => {
  const old = madeRun({ tyres: false });
  const r = open(old);
  const a = measure(r, { values: ['tyre.slipAngle', 'motion.speed', 'tyre.temperature', 'tyre.wear', 'road.surface', 'tyre.load'] });
  assert.ok(a.rows[0]['motion.speed_kmh'].mean > 0, 'speed answers');
  assert.ok(a.rows[0]['tyre.load_N'].fl.mean > 0, 'load answers');
  assert.ok(!('tyre.slipAngle_deg' in a.rows[0]));
  const why = Object.fromEntries(a.missing.map(m => [m.value, m.why]));
  assert.deepEqual(Object.keys(why), ['tyre.slipAngle', 'tyre.temperature', 'tyre.wear', 'road.surface']);
  assert.equal(why['tyre.slipAngle'], r.why('tyres'));
  for (const s of Object.values(why)) plain(s, 'why');
  assert.match(why['tyre.temperature'], /temperature/);
  assert.match(why['tyre.wear'], /not sent by the game/i);
  assert.match(why['road.surface'], /not in the data/i);
  clean(a, 'old run');
  // a filter or a grouping on a value the run lacks cannot answer
  throwsCode(() => measure(r, { values: ['motion.speed'], where: [{ value: 'tyre.slipAngle', wheel: 'fl', is: '>', to: 1 }] }), 'not-known',
    'filter on a missing value', 'slip angle');
  throwsCode(() => measure(r, { values: ['motion.speed'], groupBy: { value: 'tyre.wear', wheel: 'fl', steps: 10 } }), 'not-known',
    'group by a value the game does not send', 'not sent by the game');
  // nothing at all left to answer: still an answer, all missing
  const none = measure(r, { values: ['tyre.slipAngle'] });
  assert.equal(none.missing.length, 1);
  assert.deepEqual(Object.keys(none.rows[0]).sort(), ['records', 'seconds']);
});

test('task 6: a run without the stage clock counts the whole run and says so', () => {
  const r = open(madeRun({ stage: false }));
  const a = measure(r, { values: ['motion.speed'] });
  assert.equal(a.range.records, r.cols.n);
  assert.equal(a.note, r.why('stage'));
  assert.ok(!('note' in measure(r, { values: ['motion.speed'], range: { time: [0, 5] } })), 'a range of its own: no note');
});

test('task 6: NaN never reaches the answer: a value without a number in some records answers from the others, and says it', () => {
  const speed = made.cols.speedKmh.slice();
  const a0 = Math.round(10 / STEP), b0 = Math.round(11 / STEP);
  for (let i = a0; i < b0; i++) speed[i] = Number.NaN;
  const cols = { ...made.cols, speedKmh: speed };
  const r = openRun({ name: 'nan.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started,
    setup: made.setup }), carData });
  const all = measure(r, { values: ['motion.speed', 'driver.throttle'], stats: STATS.filter(s => s !== 'link').concat(), groupBy: { by: 'gear' } });
  clean(all, 'with NaN');
  const third = all.rows.find(x => x.group['driver.gear'] === 3);
  near(third['motion.speed_kmh'].seconds, third.seconds - 1, 0.01, 'the value\'s own seconds, one less');
  assert.ok(!('seconds' in third['driver.throttle_pct']), 'a value with a number in every record: no seconds of its own');
  const inside = measure(r, { values: ['motion.speed', 'driver.throttle'], range: { time: [at(10.2), at(10.8)] }, stats: ['mean', 'link', 'p90'] });
  assert.equal(inside.rows[0]['motion.speed_kmh'], 'no value in these records');
  assert.equal(inside.rows[0]['driver.throttle_pct'].mean, 45);
  assert.ok(!('r' in inside.rows[0].link));
  assert.match(inside.rows[0].link.notKnown, /no number/);
  clean(inside, 'all NaN');
  const filtered = measure(r, { values: ['driver.throttle'], where: [{ value: 'motion.speed', is: '>', to: 0 }] });
  near(filtered.seconds, STAGE_S - 1, 0.01, 'a record without the value fails the filter');
  const sr = series(r, { values: ['motion.speed'], range: { time: [at(9), at(12)] }, points: 30 });
  clean(sr, 'series with NaN', { nullsAllowed: true });
  assert.ok(sr.rows.some(row => row.includes(null)) && /null/.test(sr.note), 'a step without a value: null, said in the note');
});

test('task 6: requests that are wrong name what is allowed', () => {
  const bad = (req, says, what) => throwsCode(() => measure(run, req), 'bad-request', what, says);
  bad({}, 'values', 'no values');
  bad({ values: [] }, 'values', 'empty values');
  bad({ values: 'motion.speed' }, 'list', 'values not a list');
  bad({ values: ['motion.speed'], stats: ['avg'] }, ['mean', 'median', 'p90', 'link'], 'unknown statistic');
  bad({ values: ['motion.speed'], where: [{ value: 'motion.speed', is: '>', to: '50 km/h' }] }, 'km/h', 'a number as text');
  bad({ values: ['motion.speed'], where: [{ value: 'motion.speed', is: '>', to: 50, unit: 'mph' }] }, 'km/h', 'a wrong unit');
  bad({ values: ['motion.speed'], where: [{ value: 'motion.speed', is: '=', to: 50 }] }, ['<', 'between'], 'unknown comparison');
  bad({ values: ['motion.speed'], where: [{ value: 'motion.speed', is: 'between', to: 50 }] }, 'two', 'between one number');
  bad({ values: ['motion.speed'], range: { time: [5, 3] } }, 'second', 'reversed range');
  bad({ values: ['motion.speed'], range: { time: [500, 600] } }, ['s', 'm'], 'a range outside the run');
  bad({ values: ['motion.speed'], range: { laps: [1, 2] } }, ['time', 'distance', 'corner'], 'unknown range');
  bad({ values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: 18, unit: 'm/s' } }, 'km/h', 'a wrong unit in a grouping');
  bad({ values: ['motion.sped'] }, 'motion.speed', 'an unknown value');
  bad(null, 'values', 'no request');
  // an empty range names the run's own time and distance
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { distance: [5000, 6000] } }), 'bad-request', 'an empty distance range',
    [`${-T0} s to `, ' m to ']);
});

// ------------------------------------------------------------------ series

test('task 6: series: at most 500 steps over the range, each with its step\'s lowest and highest', () => {
  const a = series(run, { values: ['motion.speed', 'tyre.load'] });
  assert.equal(a.run, run.name);
  assert.equal(a.by, 'time');
  assert.equal(a.rows.length, 200, 'every step has records');
  near(a.step_s, STAGE_S / 200, 0.01, 'the step');
  assert.deepEqual(a.columns.slice(0, 5), ['s', 'm', 'motion.speed_kmh', 'motion.speed_kmh lo', 'motion.speed_kmh hi']);
  assert.deepEqual(a.columns.slice(5, 8), ['tyre.load_N fl', 'tyre.load_N fl lo', 'tyre.load_N fl hi']);
  assert.equal(a.columns.length, 2 + 3 + 12);
  for (const row of a.rows) {
    assert.equal(row.length, a.columns.length);
    for (let c = 2; c < row.length; c += 3) assert.ok(row[c + 1] <= row[c] && row[c] <= row[c + 2], `lo <= value <= hi: ${row}`);
  }
  for (let k = 1; k < a.rows.length; k++) assert.ok(a.rows[k][0] > a.rows[k - 1][0], 'time rises');
  // the jump lies in one or two steps: there the lowest vertical g is -1
  const j = series(run, { values: ['motion.gVertical'], range: { time: [at(14), at(15.5)] }, points: 15 });
  const lows = j.rows.map(r => r[3]);
  assert.equal(Math.min(...lows), -1);
  assert.ok(j.rows.some(r => r[4] === 0.5), 'the landing\'s highest');
  // by distance; more than 500 points give 500, and the answer says so
  const d = series(run, { values: ['motion.speed'], by: 'distance', points: 1000 });
  assert.equal(d.by, 'distance');
  assert.ok(d.rows.length <= MOST_POINTS && d.rows.length > 400);
  assert.match(d.note, /500/);
  for (let k = 1; k < d.rows.length; k++) assert.ok(d.rows[k][1] >= d.rows[k - 1][1], 'metres rise');
  clean(a, 'series');
  assert.ok(JSON.stringify(a).length < 30000, `${JSON.stringify(a).length} characters`);
  throwsCode(() => series(run, { values: ['motion.speed'], by: 'gear' }), 'bad-request', 'by what', ['time', 'distance']);
  throwsCode(() => series(run, { values: ['motion.speed'], points: 0 }), 'bad-request', 'no points');
  const miss = series(open(madeRun({ tyres: false })), { values: ['tyre.slipRatio', 'motion.speed'], points: 10 });
  assert.equal(miss.missing[0].value, 'tyre.slipRatio');
  assert.equal(miss.columns.length, 5);
});
