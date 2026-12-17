// The table of measurements (js/analysis/measurements.js, its groups in js/analysis/groups/) and the questions an AI
// program asks about them (js/analysis/query.js: measure, series), with the run's time, distance and record weights
// (js/analysis/along.js). On the made-up run of testlib/analysisRun.js, against answers worked out by hand from how it is
// made (its corner, its braking, its jump, its speeds and pedals), never against the car's model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { AXLES, GROUPS, MEASUREMENTS, WHEELS, keyOf, listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { MOST_CHARACTERS, MOST_POINTS, NO_VALUE, STATS, measure, series, statisticsOf } from '../js/analysis/query.js';
import { TRAVEL_HOLE_S, runDistances, runLengthM, stageTimes, wheelHasLoad } from '../js/setups/telemetry.js';
import { readFileSync } from 'node:fs';
import { GAP_S, distanceOf, timeOf, weightsOf } from '../js/analysis/along.js';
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
const K = made.known;
const T0 = K.stage.start; // the stage clock's 0, in t of the made-up run
const at = t => +(t - T0).toFixed(6); // a time of the made-up run (t from its first record) as the questions count it: stage time
const STEP = K.step;
// the run holds the stage's records alone: the record of the made-up run at t
const rec = t => Math.round(t / STEP) - run.fileFrom;
// the stage's seconds as the records weigh them: each record up to the next one on the stage clock, from the start to the finish
const STAGE_S = K.stage.ms / 1000;

// ------------------------------------------------------------------ the table

test('every measurement has its id, group, unit, values per record, source, sign, text and needs, and gives one value per record and part', () => {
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
    // suspension.floorClearance's text is given word for word: five sentences, and "lower than that line" is a
    // comparison, not a tip
    const own = m.id === 'suspension.floorClearance';
    assert.ok(m.text.split(/(?<=\.)\s+(?=[A-Z])/).length <= (own ? 5 : 2), `${m.id}: one or two sentences: ${m.text}`);
    assert.doesNotMatch(own ? m.text.replace('is lower than that line', '') : m.text, /\b(soften|stiffen|raise|lower|increase|reduce|improve)\b/i, `${m.id}: no tip`);
    // the grip values take the road and the tyres; grip used needs an axle at its limit, which the made-up run
    // never reaches (test/analysis-grip.test.js has its values)
    const args = m.args ? { road: 'dry', tyre: made.setup.compound } : undefined;
    // the Stratos drives one axle: no axle speed difference (test/analysis-drivetrain.test.js has its values)
    if (m.id === 'axle.gripUsed' || m.id === 'drivetrain.axleSpeedDifference') {
      assert.throws(() => valuesOf(run, m, args), e => e instanceof AnalysisError && e.code === 'not-known', m.id);
      continue;
    }
    const v = valuesOf(run, m, args);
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

test('the recorded values in the units a player uses: percent, degrees, °C, the gear as the dashboard shows it', () => {
  const c = run.cols, i = rec(10); // in the corner, t = 10 s
  const v = (id, k = 0) => valuesOf(run, measurement(id))[i * { car: 1, axle: 2, wheel: 4 }[measurement(id).per] + k];
  near(v('motion.speed'), 72, 1e-3, 'km/h');
  near(v('driver.throttle'), 45, 1e-4, 'throttle in percent');
  near(v('driver.brake'), 0, 0, 'brake');
  near(v('driver.clutch'), 100, 1e-4, 'clutch engaged: 100 %');
  assert.equal(v('driver.gear'), 3, 'the game\'s 4 is third gear');
  const whole = open(madeRun({ stage: false })); // no stage clock: the whole run, standing in neutral before the start
  assert.equal(valuesOf(whole, measurement('driver.gear'))[0], 0, 'standing in neutral: the game\'s 1 is 0');
  // the steering: the game's value in percent, positive to the right; the corner turns right
  const wheelbase = carData['lancia-stratos'].game.car.wheelbase;
  near(v('driver.steering'), Math.atan(wheelbase / 50) / (33 * Math.PI / 180) * 100, 1e-3, 'steering percent');
  assert.ok(v('driver.steering') > 0);
  // a right-hand corner of 50 m at 20 m/s: 0.8155 g to the right (negative), turning right at 22.92 °/s (negative)
  near(v('motion.gSideways'), -K.corner.latG, 1e-4, 'sideways g');
  near(v('motion.yawRate'), -20 / 50 * 180 / Math.PI, 1e-3, 'yaw rate in °/s');
  near(v('motion.gAlong'), 0, 1e-6, 'steady speed');
  near(valuesOf(run, measurement('motion.gAlong'))[rec(17)], -8 / 9.81, 1e-4, 'braking: negative');
  near(valuesOf(run, measurement('motion.gVertical'))[rec(14.6)], -1, 1e-6, 'in the air: -1 g');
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

test('listMeasurements by group and by a search word; a measurement by its id; an unknown id names the closest ones', () => {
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

test('time and distance count from the stage\'s start; each record weighs the time up to the next one, a gap of more than 0.1 s nothing', () => {
  const time = timeOf(run), dist = distanceOf(run), w = weightsOf(run);
  assert.equal(time, timeOf(run), 'kept with the run');
  assert.equal(dist, distanceOf(run), 'kept with the run');
  assert.equal(time[run.from], 0);
  assert.equal(dist[run.from], 0);
  near(time[run.to], K.stage.ms / 1000, 0.011, 'the finish');
  // the distance driven from the start to the finish, worked out from the speeds when the run was made
  near(dist[run.to], K.stage.distance, K.stage.distance * 0.002, 'the stage\'s distance');
  assert.ok(dist[0] === 0 && time[0] === 0, 'the run holds the stage alone: its first record is the start');
  for (let i = 1; i < run.cols.n; i++) assert.ok(dist[i] >= dist[i - 1], 'never backwards');
  // the corner: 90 degrees of a 50 m radius, 78.54 m
  near(dist[rec(K.corner.to)] - dist[rec(K.corner.from)], K.corner.length, 0.2, 'the corner\'s length');
  for (const i of [5, 1000, 3000]) assert.equal(w[i], time[i + 1] - time[i], 'a record weighs up to the next, on the stage clock');
  near(w.reduce((a, b) => a + b, 0), STAGE_S, 1e-9, 'the records weigh the stage time');
  assert.equal(w[run.cols.n - 1], 0, 'the last record weighs nothing');
  // a gap in the records: a record before a gap of more than 0.1 s weighs nothing, and no distance is counted across it
  const cols = { ...made.cols, t: made.cols.t.slice() };
  for (let i = 3000; i < cols.n; i++) cols.t[i] += 0.5;
  const gapped = openRun({ name: 'gap.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started,
    setup: made.setup }), carData });
  const wg = weightsOf(gapped), g = i => i - gapped.fileFrom, tg = timeOf(gapped);
  assert.equal(wg[g(2999)], 0);
  assert.equal(wg[g(2998)], tg[g(2999)] - tg[g(2998)], 'before the gap: up to the next record');
  assert.equal(distanceOf(gapped)[g(3000)], distanceOf(gapped)[g(2999)], 'nothing across the gap, as the page');
  near(distanceOf(gapped)[g(3001)] - distanceOf(gapped)[g(3000)], 20 * STEP, 1e-3, 'after the gap: the speed again');
});

test('the time is the game\'s stage clock: never falling, no NaN, a short -1 filled in by the recorded time; without the start or the clock, the recorded time from the first record', () => {
  const ok = (r, what) => {
    const T = timeOf(r);
    assert.equal(T.length, r.cols.n, what);
    for (let i = 0; i < T.length; i++) assert.ok(Number.isFinite(T[i]) && (i === 0 || T[i] >= T[i - 1]), `${what}: record ${i}`);
    return T;
  };
  // the clock as the page fills it in, on every record of the stage; at the finish the final time, which the overview gives too
  const T = ok(run, 'the made-up run'), S = stageTimes(run.cols);
  for (let i = 0; i < T.length; i++) assert.equal(T[i], S[i], `record ${i}`);
  assert.equal(T[0], 0);
  assert.equal(T[run.to], K.stage.ms / 1000);
  // a clock that shows -1 for 0.05 s inside the stage (not cut there): the time before it plus the recorded time
  const hole = (i, was) => (Math.abs(made.cols.t[i] - 10) < 0.025 ? -1 : was);
  const holed = remade({ ...made.cols, stageMs: Int32Array.from(made.cols.stageMs, (was, i) => hole(i, was)) }, 'hole.acrdrive');
  const H = ok(holed, 'a short -1'), Sh = stageTimes(holed.cols), t = holed.cols.t;
  assert.equal(holed.stageMs, K.stage.ms, 'one attempt');
  let filled = 0;
  for (let i = 1; i < H.length; i++) {
    if (Number.isNaN(Sh[i])) { filled++; assert.equal(H[i], H[i - 1] + (t[i] - t[i - 1])); } else assert.equal(H[i], Math.max(Sh[i], H[i - 1]));
  }
  assert.ok(filled > 10, `${filled} records without a time`);
  // no start in the run (the clock shows no time before 3 s of t): the recorded time from its first record
  const late = remade({ ...made.cols, stageMs: Int32Array.from(made.cols.stageMs, (was, i) => (made.cols.t[i] < 3 ? -1 : was)) }, 'late.acrdrive');
  assert.equal(late.startSeen, false);
  const L = ok(late, 'no start');
  for (let i = 0; i < L.length; i += 50) assert.equal(L[i], late.cols.t[i] - late.cols.t[0]);
  // no stage clock: the same, over the whole run
  const none = open(madeRun({ stage: false })), N = ok(none, 'no clock');
  for (let i = 0; i < N.length; i += 50) assert.equal(N[i], none.cols.t[i] - none.cols.t[0]);
});

test('the distance is the page\'s, record by record, and the gap is the analysis\' one hole', () => {
  assert.equal(GAP_S, TRAVEL_HOLE_S, 'one hole in the analysis');
  const D = runDistances(run.cols), dist = distanceOf(run);
  for (let i = 0; i < run.cols.n; i += 97) assert.equal(dist[i], D[i] - D[run.from]);
  assert.equal(dist[run.cols.n - 1] - dist[0], runLengthM(run.cols), 'the length the page shows');
  const src = readFileSync(new URL('../js/analysis/along.js', import.meta.url), 'utf8');
  assert.match(src, /import \{[^}]*\bTRAVEL_HOLE_S\b[^}]*\brunDistances\b[^}]*\} from '\.\.\/setups\/telemetry\.js'/);
  assert.doesNotMatch(src, /tyreContactPoint|JUMP_M|= 0\.1\b/, 'no line of its own, no gap of its own');
});

test('the distance follows the speed, so a record placed far away changes nothing', () => {
  const P = made.cols.tyreContactPoint.slice();
  for (let k = 0; k < 4; k++) P[(3000 * 4 + k) * 3] += 400;
  const cols = { ...made.cols, tyreContactPoint: P };
  const odd = openRun({ name: 'odd.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started,
    setup: made.setup }), carData });
  near(distanceOf(odd)[odd.to], K.stage.distance, K.stage.distance * 0.002, 'the stage\'s distance as without the jump');
});

// ------------------------------------------------------------------ measure

test('measure without a range covers the stage from its start to its finish and says which seconds and metres', () => {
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
  near(s.min, 4 * (run.cols.t[0] - 2) * 3.6, 0.01, 'the lowest: at the start');
  assert.deepEqual(Object.keys(s).sort(), ['max', 'mean', 'min'], 'mean, min and max unless asked');
  assert.ok(!('missing' in a) && !('note' in a), 'nothing missing, the stage known');
  clean(a, 'stage');
});

test('each statistic against a hand-worked number: speeding up from 14.4 to 43.2 km/h evenly over 2 s', () => {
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

test('share is the share of the range\'s time a filter keeps; link is the correlation of two values with its record count', () => {
  // full throttle from the start to 7 s, of the stage's time
  const full = measure(run, { values: ['driver.throttle'], where: [{ value: 'driver.throttle', is: '>=', to: 99 }], stats: ['share', 'mean'] });
  near(full.rows[0].share_of_range_pct, 100 * (7 - T0) / STAGE_S, 0.1, 'share of full throttle');
  assert.ok(!('share_of_group_pct' in full.rows[0]) && !('share_pct' in full.rows[0]), 'no grouping: the range\'s share only');
  near(full.seconds, 7 - T0, 0.004, 'its seconds');
  assert.equal(full.rows[0]['driver.throttle_pct'].mean, 100);
  // braking at 80 % from 16.427 s to 17.677 s
  const brake = measure(run, { values: ['driver.brake'], where: [{ value: 'driver.brake', is: 'between', to: [50, 90] }], stats: ['share'] });
  near(brake.rows[0].share_of_range_pct, 100 * 1.25 / STAGE_S, 0.1, 'share braking');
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

test('a filter on one wheel; per-wheel values answer per wheel', () => {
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

test('a filter that keeps nothing gives 0 records and no numbers', () => {
  const a = measure(run, { values: ['motion.speed', 'tyre.load'], where: [{ value: 'driver.brake', is: '>', to: 100 }],
    stats: ['mean', 'median', 'share', 'p90'] });
  assert.equal(a.records, 0);
  assert.equal(a.seconds, 0);
  assert.deepEqual(a.rows, [{ records: 0, seconds: 0, share_of_range_pct: 0 }]);
  clean(a, 'nothing kept');
});

test('grouping by gear, and by a value in steps of a width or between edges', () => {
  // gears as the dashboard shows them: first under 8 m/s (to 4 s), second under 14 m/s (to 5.5 s, and again from 17.177 s
  // braking), third above
  const g = measure(run, { values: ['motion.speed'], groupBy: { by: 'gear' }, stats: ['share', 'max'] });
  assert.deepEqual(g.rows.map(r => r.group['driver.gear']), [1, 2, 3]);
  const sec = Object.fromEntries(g.rows.map(r => [r.group['driver.gear'], r.seconds]));
  near(sec[1], 4 - T0, 0.006, 'first gear');
  near(sec[2], 1.5 + (K.stage.finish + STEP - 17.177), 0.006, 'second gear');
  near(sec[3], 17.177 - 5.5, 0.006, 'third gear');
  near(g.rows.reduce((s, r) => s + r.share_of_range_pct, 0), 100, 0.2, 'the shares add up');
  for (const r of g.rows) assert.equal(r.share_of_group_pct, 100, 'no filter: all of each group');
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
  near(e.outside.seconds, want[0] + want[1] + K.jump.seconds + K.landing.stops, 0.01, 'under 36, and above 72 in the air and until the landing stops the fall');
  // the last edge is in: 72 km/h counts in [60, 72]
  const top = measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: [60, 72] } });
  assert.ok(top.rows[0].seconds > 9, 'the steady 72 km/h');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: 0.01 } }), 'bad-request', 'too many groups');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: [5, 3] } }), 'bad-request', 'edges not rising');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { by: 'colour' } }), 'bad-request', 'unknown grouping', ['gear', 'corner']);
});

test('a corner range names a corner by a whole number from 1, and a phase by its name; the made-up run has one corner', () => {
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 0 } }), 'bad-request', 'corner 0', ['whole number']);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1.5 } }), 'bad-request', 'corner 1.5', ['whole number']);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'apex' } }), 'bad-request', 'a phase', ['"braking"', '"exit"']);
  throwsCode(() => series(run, { values: ['motion.speed'], range: { corner: 2 } }), 'bad-request', 'series of corner 2', ['1 corner']);
  assert.ok(measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'middle' } }).range.records > 0, 'a steady speed: all of it the middle');
  assert.equal(measure(run, { values: ['motion.speed'], groupBy: { by: 'corner' } }).rows.length, 1);
});

test('what the run does not have is missing with its sentence, and the other values still answer', () => {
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

test('a run without the stage clock counts the whole run and says so', () => {
  const r = open(madeRun({ stage: false }));
  const a = measure(r, { values: ['motion.speed'] });
  assert.equal(a.range.records, r.cols.n);
  assert.equal(a.note, r.why('stage'));
  // a range of its own counts from the first record, not from a start: the note stays
  assert.equal(measure(r, { values: ['motion.speed'], range: { time: [0, 5] } }).note, r.why('stage'));
  assert.match(series(r, { values: ['motion.speed'], range: { time: [0, 5] }, points: 5 }).note, /stage clock/);
});

test('a run with more than one attempt at the stage: the answers\' note says how many and which counts (run.stageNote)', () => {
  // an aborted attempt (0.2 to 1.2 s) before the stage
  const cols = { ...made.cols, stageMs: Int32Array.from(made.cols.stageMs, (was, i) => {
    const t = made.cols.t[i];
    return t >= 0.2 && t < 1.2 ? Math.floor((t - 0.2) * 100 + 1e-9) * 10 : was;
  }) };
  const r = open({ name: 'two.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  assert.equal(r.why('stage'), null);
  plain(r.stageNote, 'stage note');
  const a = measure(r, { values: ['motion.speed'] });
  assert.equal(a.note, r.stageNote);
  assert.equal(a.range.records, run.to + 1 - run.from, 'the stage as in the run with one attempt');
  assert.ok(series(r, { values: ['motion.speed'], points: 5 }).note.includes(r.stageNote));
  // both: the stage clock's reason and the note
  const stale = { ...made.cols, stageMs: Int32Array.from(made.cols.stageMs, (was, i) => (made.cols.t[i] < K.stage.start + 0.01 ? 30000 + Math.floor(made.cols.t[i] * 100) * 10 : was)) };
  const r2 = open({ name: 'drop.acrdrive', bytes: encodeRun({ cols: stale, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  assert.equal(measure(r2, { values: ['motion.speed'] }).note, `${r2.why('stage')} ${r2.stageNote}`);
});

test('NaN never reaches the answer: a value without a number in some records answers from the others, and says it', () => {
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

test('requests that are wrong name what is allowed', () => {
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
    ['from 0 s to ', ' m to ']);
});

// ------------------------------------------------------------------ series

test('series: at most 500 steps over the range, each with its step\'s lowest and highest', () => {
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
  assert.ok(j.rows.some(r => Math.abs(r[4] - made.known.landing.g) < 0.01), 'the landing\'s highest');
  // by distance; more than 500 points give 500, and the answer says so
  const d = series(run, { values: ['motion.speed'], by: 'distance', points: 1000 });
  assert.equal(d.by, 'distance');
  assert.ok(d.rows.length <= MOST_POINTS && d.rows.length > 400);
  assert.match(d.note, /500/);
  for (let k = 1; k < d.rows.length; k++) assert.ok(d.rows[k][1] >= d.rows[k - 1][1], 'metres rise');
  clean(a, 'series');
  assert.ok(JSON.stringify(a).length <= MOST_CHARACTERS, `${JSON.stringify(a).length} characters`);
  throwsCode(() => series(run, { values: ['motion.speed'], by: 'gear' }), 'bad-request', 'by what', ['time', 'distance']);
  throwsCode(() => series(run, { values: ['motion.speed'], points: 0 }), 'bad-request', 'no points');
  const miss = series(open(madeRun({ tyres: false })), { values: ['tyre.slipRatio', 'motion.speed'], points: 10 });
  assert.equal(miss.missing[0].value, 'tyre.slipRatio');
  assert.equal(miss.columns.length, 5);
});

// ------------------------------------------------------------------ the request's checks

const remade = (cols, name) => openRun({ name, bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started,
  setup: made.setup }), carData });
const TEN = ['tyre.load', 'tyre.pressure', 'tyre.wheelSpeed', 'tyre.slipRatio', 'tyre.slipAngle', 'tyre.forceAlong', 'tyre.forceSideways',
  'tyre.aligningTorque', 'tyre.temperature', 'motion.speed'];

test('slip ratio and slip angle have no value while the wheel has no load, by the page\'s one rule; the texts say so', () => {
  const sr = valuesOf(run, measurement('tyre.slipRatio')), sa = valuesOf(run, measurement('tyre.slipAngle')), L = run.cols.wheelLoad;
  let air = 0;
  for (let j = 0; j < L.length; j++) {
    if (wheelHasLoad(L[j])) assert.ok(Number.isFinite(sr[j]) && Number.isFinite(sa[j]), `record ${j >> 2} on the ground`);
    else { air++; assert.ok(Number.isNaN(sr[j]) && Number.isNaN(sa[j]), `record ${j >> 2} in the air`); }
  }
  assert.ok(air >= 4 * K.jump.seconds / STEP - 8, `${air} wheel-records in the air`);
  const a = measure(run, { values: ['tyre.slipRatio', 'tyre.slipAngle', 'tyre.forceAlong'], where: [{ value: 'tyre.load', wheel: 'fl', is: '<=', to: 0 }] });
  for (const w of WHEELS) {
    assert.equal(a.rows[0]['tyre.slipRatio_pct'][w], NO_VALUE);
    assert.equal(a.rows[0]['tyre.slipAngle_deg'][w], NO_VALUE);
  }
  assert.equal(typeof a.rows[0]['tyre.forceAlong_N'].fl, 'object', 'a force in the air is a number');
  for (const id of ['tyre.slipRatio', 'tyre.slipAngle']) assert.match(measurement(id).text, /no value while the wheel is in the air/, id);
  for (const id of ['tyre.forceAlong', 'tyre.forceSideways', 'tyre.aligningTorque']) assert.match(measurement(id).text, /0 while the wheel is in the air/, id);
});

test('every level refuses a key it does not know, and combinations that make no sense, naming what it takes', () => {
  const bad = (req, says, what, fn = measure) => throwsCode(() => fn(run, req), 'bad-request', what, says);
  const v = ['motion.speed'];
  bad({ values: v, filter: [] }, ['"filter"', '"where"', '"groupBy"', '"range"', '"stats"'], 'filter');
  bad({ values: v, group_by: { by: 'gear' } }, ['"group_by"', '"groupBy"'], 'group_by');
  bad({ values: v, stat: ['mean'] }, ['"stat"', '"stats"'], 'stat');
  bad({ values: v, range: { time: [0, 5], distance: [0, 50] } }, ['"time"', '"distance"', '"corner"'], 'time and distance');
  bad({ values: v, range: { phase: 'entry' } }, ['"corner"', '"phase"'], 'phase without a corner');
  bad({ values: v, range: { corner: 1, time: [0, 5] } }, ['"corner"', '"time"'], 'a corner and a time');
  bad({ values: v, range: { time: [0, 5], unit: 's' } }, ['"unit"', '"time"'], 'a key in a range');
  bad({ values: v, where: [{ value: 'motion.speed', is: '>', to: 50, units: 'km/h' }] }, ['"units"', '"unit"'], 'a key in a condition');
  bad({ values: v, where: [{ value: 'tyre.load', wheel: 'fl', axle: 'front', is: '>', to: 0 }] }, ['wheel', 'axle'], 'a wheel and an axle');
  bad({ values: v, groupBy: { by: 'gear', steps: 2 } }, ['"steps"', '"by"'], 'by with steps');
  bad({ values: v, groupBy: { value: 'motion.speed', width: 10 } }, ['"width"', '"steps"'], 'a width key');
  bad({ values: v, groupBy: { value: 'motion.speed', steps: 10, edges: [0, 10] } }, ['"edges"', '"steps"'], 'edges and steps');
  bad({ values: v, step: 5 }, ['"step"', '"points"', '"by"'], 'a key in a series', series);
  bad({ values: v, range: { time: [0, 5], distance: [0, 50] } }, ['"time"', '"distance"'], 'two ranges in a series', series);
  // a phase the corner lacks is not known (the made-up corner has no braking); a wrong request is wrong before anything is looked up
  throwsCode(() => measure(run, { values: v, range: { corner: 1, phase: 'braking' } }), 'not-known', 'a corner and its phase');
  throwsCode(() => measure(run, { values: v, range: { corner: 1 }, where: [{ value: 'motion.speed', is: '=', to: 1 }] }), 'bad-request',
    'wrong before not known');
});

test('with a grouping, the share of each group\'s own time too; a group the filter empties still answers', () => {
  // full throttle (to 7 s) in each gear: all of first gear (to 4 s), 1.5 s of second (to 5.5 s), 1.5 s of third (5.5 to 7 s)
  const g = measure(run, { values: ['driver.throttle'], where: [{ value: 'driver.throttle', is: '>=', to: 99 }], groupBy: { by: 'gear' },
    stats: ['share'] });
  const row = Object.fromEntries(g.rows.map(r => [r.group['driver.gear'], r]));
  near(row[1].share_of_group_pct, 100, 0.1, 'first gear');
  near(row[2].share_of_group_pct, 100 * 1.5 / (1.5 + K.stage.finish + STEP - 17.177), 0.2, 'second gear');
  near(row[3].share_of_group_pct, 100 * 1.5 / (17.177 - 5.5), 0.1, 'third gear');
  near(row[3].share_of_range_pct, 100 * 1.5 / STAGE_S, 0.1, 'third gear, of the range');
  // braking hard (16.427 to 17.677 s): none in first gear, which still answers, with 0
  const b = measure(run, { values: ['driver.brake'], where: [{ value: 'driver.brake', is: '>', to: 50 }], groupBy: { by: 'gear' },
    stats: ['share', 'mean'] });
  assert.deepEqual(b.rows.map(r => r.group['driver.gear']), [1, 2, 3]);
  assert.deepEqual(b.rows[0], { group: { 'driver.gear': 1 }, records: 0, seconds: 0, share_of_range_pct: 0, share_of_group_pct: 0 });
  near(b.rows[2].seconds, 17.177 - 16.427, 0.006, 'third gear braking');
  clean(b, 'braking by gear');
});

test('no answer passes MOST_CHARACTERS: a series gives fewer points evenly and says so, a measure too large is refused', () => {
  assert.equal(MOST_CHARACTERS, 24000);
  const s = series(run, { values: TEN, points: MOST_POINTS });
  const size = JSON.stringify(s).length;
  assert.ok(size <= MOST_CHARACTERS, `${size} characters`);
  assert.ok(s.points < MOST_POINTS && s.points >= 10, `${s.points} points`);
  assert.equal(s.columns.length, 2 + 3 * (9 * 4 + 1));
  assert.match(s.note, new RegExp(`${MOST_POINTS} points were asked for; ${s.points} are given`));
  near(s.step_s, (s.range.toS - s.range.fromS) / s.points, 0.002, 'even steps over the whole range');
  near(s.rows[s.rows.length - 1][0], s.range.toS - s.step_s, s.step_s, 'up to the range\'s end');
  clean(s, 'the largest series');
  // by distance too
  const d = series(run, { values: TEN, points: MOST_POINTS, by: 'distance' });
  assert.ok(JSON.stringify(d).length <= MOST_CHARACTERS);
  // measure: every statistic of ten values in about 40 groups is refused, naming what to ask less of
  const every = STATS.slice();
  throwsCode(() => measure(run, { values: TEN, stats: every, groupBy: { value: 'motion.speed', steps: 2 } }), 'bad-request', 'too large',
    [String(MOST_CHARACTERS), 'fewer values', 'statistics', 'groups']);
  // the same of the whole stage fits
  const one = measure(run, { values: TEN, stats: every });
  assert.ok(JSON.stringify(one).length <= MOST_CHARACTERS);
  clean(one, 'every statistic of ten values');
});

test('records without a number in the grouping value are noValue, not outside; a width without finite or distinct groups is refused', () => {
  const speed = made.cols.speedKmh.slice();
  for (let i = Math.round(10 / STEP); i < Math.round(11 / STEP); i++) speed[i] = Number.NaN;
  const r = remade({ ...made.cols, speedKmh: speed }, 'nan.acrdrive');
  const s = measure(r, { values: ['driver.throttle'], groupBy: { value: 'motion.speed', steps: 18 } });
  near(s.noValue.seconds, 1, 0.01, 'a second without a speed');
  assert.ok(!('outside' in s));
  const e = measure(r, { values: ['driver.throttle'], groupBy: { value: 'motion.speed', steps: [0, 200] } });
  near(e.noValue.seconds, 1, 0.01, 'between edges too');
  assert.ok(!('outside' in e));
  clean(s, 'noValue');
  throwsCode(() => measure(run, { values: ['motion.speed'], groupBy: { value: 'motion.speed', steps: 1e-320 } }), 'bad-request',
    'a width too small for a number', 'width');
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { time: [at(10), at(10.05)] },
    groupBy: { value: 'tyre.temperature', wheel: 'fl', steps: 1e-12 } }), 'bad-request', 'a width whose edges are one number', 'width');
});

test('a value that goes round: its mean by direction, the rest around that mean, or refused with the reason', () => {
  const m = { id: 'test.heading', unit: '°', wraps: 360 };
  assert.deepEqual(statisticsOf([350, 10, 0], [1, 1, 1], m, ['mean', 'min', 'max', 'spread', 'median']),
    { mean: 0, min: -10, max: 10, spread: Math.round(Math.sqrt(200 / 3) * 100) / 100, median: 0 }); // degrees to 0.01
  assert.deepEqual(statisticsOf([160, -170], [1, 1], m, ['mean', 'min', 'max']), { mean: 175, min: 160, max: 190 });
  // half a turn or more apart: the mean only, and why
  const c = statisticsOf([0, 100, 200], [1, 1, 1], m, ['mean', 'min', 'spread']);
  assert.equal(c.mean, 100);
  assert.ok(!('min' in c) && !('spread' in c));
  assert.match(c.notKnown, /half a turn/);
  // pointing every way evenly: no mean
  const d = statisticsOf([0, 90, 180, 270], [1, 1, 1, 1], m, ['mean']);
  assert.ok(!('mean' in d));
  assert.match(d.notKnown, /every way/);
  // the same numbers of a value that does not go round
  assert.deepEqual(statisticsOf([350, 10, 0], [1, 1, 1], { id: 'test.x', unit: '°' }, ['mean', 'min', 'max']), { mean: 120, min: 0, max: 350 });
  // the slide angle goes round (it passes 90 degrees moving backwards); nothing else in the table does: the slip
  // angle stays under 90 degrees on every recorded run, and the heading is not in it
  assert.deepEqual(MEASUREMENTS.filter(x => 'wraps' in x).map(x => [x.id, x.wraps]), [['motion.slideAngle', 360]]);
  assert.deepEqual(listMeasurements().filter(x => 'wraps' in x).map(x => x.id), ['motion.slideAngle']);
});

test('the tyre texts claim only what was confirmed', () => {
  assert.doesNotMatch(measurement('tyre.temperature').text, /slow|over a stage|degrees/);
  assert.doesNotMatch(measurement('tyre.pressure').text, /rising|about 1 psi/);
  assert.match(measurement('tyre.pressure').text, /as the game sends it/);
});

test('a wrong filter or grouping on a value the run lacks is a wrong request first', () => {
  const r = open(madeRun({ tyres: false }));
  const q = where => () => measure(r, { values: ['motion.speed'], where: [where] });
  throwsCode(q({ value: 'tyre.slipAngle', wheel: 'fl', is: '=', to: 1 }), 'bad-request', 'a wrong comparison', '<');
  throwsCode(q({ value: 'tyre.slipAngle', is: '>', to: 1 }), 'bad-request', 'no wheel', 'fl');
  throwsCode(q({ value: 'tyre.slipAngle', wheel: 'fl', is: '>', to: 1, unit: 'rad' }), 'bad-request', 'a wrong unit', '°');
  throwsCode(q({ value: 'tyre.slipAngle', wheel: 'fl', is: 'between', to: 1 }), 'bad-request', 'between one number', 'two');
  throwsCode(() => measure(r, { values: ['motion.speed'], groupBy: { value: 'tyre.wear', wheel: 'fl', steps: -1 } }), 'bad-request',
    'a wrong width on a value the game does not send', 'steps');
  throwsCode(q({ value: 'tyre.slipAngle', wheel: 'fl', is: '>', to: 1 }), 'not-known', 'asked right', 'slip angle');
  assert.doesNotMatch(readFileSync(new URL('../js/analysis/groups/recorded.js', import.meta.url), 'utf8'), /\bmap\b/);
});

test('the time never steps back in a run the analysis opens; records that share a time are found by a range', () => {
  const back = made.cols.t.slice();
  back[3000] = back[2998];
  throwsCode(() => remade({ ...made.cols, t: back }, 'back.acrdrive'), 'not-a-run', 'the time stepping back');
  const same = made.cols.t.slice();
  same[3000] = same[2999];
  const r = remade({ ...made.cols, t: same }, 'same.acrdrive');
  const time = timeOf(r), f = i => i - r.fileFrom;
  assert.equal(measure(r, { values: ['motion.speed'], range: { time: [time[f(2999)], time[f(3001)]] } }).range.records,
    time.filter(v => v >= time[f(2999)] && v <= time[f(3001)]).length);
  // records that share a stage time (the clock filled in up to its next step of 10 ms stands until that step)
  const k = time.findIndex((v, i) => i > 0 && v === time[i - 1]), shared = time.filter(v => Math.abs(v - time[k]) <= 1e-6).length;
  assert.ok(k > 0 && shared >= 2, `records that share a stage time: ${shared}`);
  assert.equal(measure(r, { values: ['motion.speed'], range: { time: [time[k] - 1e-6, time[k] + 1e-6] } }).range.records, shared);
  // a distance that falls (a speed below 0, never seen in a recording) is not searched: not known, and said why
  const speed = made.cols.speedKmh.slice();
  speed[3000] = -50;
  const neg = remade({ ...made.cols, speedKmh: speed }, 'neg.acrdrive');
  throwsCode(() => measure(neg, { values: ['motion.speed'], range: { distance: [10, 50] } }), 'not-known', 'a falling distance', 'distance');
  throwsCode(() => series(neg, { values: ['motion.speed'], by: 'distance' }), 'not-known', 'a series by a falling distance', 'distance');
  assert.ok(measure(neg, { values: ['motion.speed'], range: { time: [1, 5] } }).records > 0, 'by time it answers');
});

test('a flag given as a share of time (0 or 100 per record) has one decimal, so a short share is not rounded away', () => {
  const flags = ['brakes.wheelLocked', 'driver.pedalOverlap', 'driver.coasting', 'driver.countersteer', 'suspension.onBumpStop',
    'suspension.bumpStopFull', 'suspension.onDroopStop', 'suspension.fastDamping', 'tyre.inAir'];
  for (const id of flags) assert.equal(measurement(id).decimals, 1, id);
  const a = measure(run, { values: ['tyre.inAir'], stats: ['mean'] }), mean = a.rows[0]['tyre.inAir_pct'].fl.mean;
  assert.ok(mean > 0 && mean < 10 && !Number.isInteger(mean), `${mean}`);
});

test('series: a step above 0 never shows as 0', () => {
  const a = series(run, { values: ['motion.speed'], range: { time: [5, 5.1] }, points: 500 });
  assert.ok(a.step_s > 0 && a.step_s < 0.001, `${a.step_s}`);
});
