// Task 10: grip used and unused grip (js/analysis/grip.js; spec, "Grip used and unused"): the axles' limit, the grip used in
// percent of the most the tyres gave, and the places where the driver left grip unused. On made-up runs
// (testlib/analysisRun.js) with some columns changed, never on the player's runs. Known answers are worked out by hand from
// how the made-up run is made and from the numbers written into it here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { measure } from '../js/analysis/query.js';
import { slideShares } from '../js/analysis/slide.js';
import { LIMIT_S, PLACE_S, ROADS, gripUsed, limitReached, unusedGrip } from '../js/analysis/grip.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const DEG = 180 / Math.PI;
const TYRE = 'TarmacMedium'; // the made-up run's tyres: the Tarmac setup's (its wheels roll on their radius, 0.296 m)
const DRY = { road: 'dry', tyre: TYRE };
const LIM = carData['lancia-stratos'].game.car.compounds[TYRE];
/** A sentence for an AI program: plain, ends with a full stop, no path, never "drive" for the run, no advice. */
function plain(s, what) {
  assert.equal(typeof s, 'string', what);
  assert.match(s, /^[A-Z"].*\.$/s, `${what}: a sentence: ${s}`);
  assert.doesNotMatch(s, /\\|[A-Za-z]:\/|\/(Users|home)\/|average|\bdrive\b|undefined|null|NaN|\[object|\bshould\b|\btry\b|time lost|lost time/i, `${what}: ${s}`);
}
const throwsCode = (fn, code, what, says = []) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, `${what}: ${e.message}`);
  plain(e.message, what);
  for (const s of says) assert.ok(e.message.includes(s), `${what}: "${e.message}" names ${s}`);
  return true;
});
/** A made-up run with some columns changed: edit(cols, known) changes a copy; `hole`: [a, b] s of t whose records inside are
 *  taken out (a hole in the recording). */
function edited(opts, edit, hole) {
  const made = madeRun(opts);
  let cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  if (hole) {
    const keep = [];
    for (let i = 0; i < cols.n; i++) if (!(cols.t[i] > hole[0] + 1e-9 && cols.t[i] < hole[1] - 1e-9)) keep.push(i);
    const out = { ...cols, n: keep.length };
    for (const k of Object.keys(cols)) {
      if (!ArrayBuffer.isView(cols[k]) || cols[k].length % cols.n) continue;
      const per = cols[k].length / cols.n, v = new cols[k].constructor(keep.length * per);
      keep.forEach((i, j) => { for (let q = 0; q < per; q++) v[j * per + q] = cols[k][i * per + q]; });
      out[k] = v;
    }
    cols = out;
  }
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
/** The records whose time is in [a, b) (s of t). */
function each(cols, a, b, fn) { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i, cols.t[i]); }
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
/** Full throttle on every record, then fn on the columns: so only the records fn gives under 95 % can be a place. */
const flatOut = fn => (cols, known) => { cols.gas.fill(1); fn(cols, known); };

// The "limit" run: through the made-up corner (8.6 to 12.3 s, 72 km/h) every tyre slips at its limit angle (slide share
// 1) on a load that swings from 1500 to 3500 N, with a force across of mu(load) x load, mu = 1.3 - 0.0001 x load: the
// most these tyres give is that line, and they use all of it. From 6.9 s up to the corner's changed part (8.6 s) every tyre
// carries 2000 N and half of what it could: 0.5 x mu(2000) x 2000 = 1100 N, no slip; from 7.0 s at 30 % throttle, the
// steering straight.
const mu = load => 1.3 - 0.0001 * load;
const swing = t => 2500 + 1000 * Math.sin(2 * Math.PI * (t - 8.6) / 0.7);
function limitRun({ second = mu, step } = {}) {
  return edited(step ? { step } : {}, cols => {
    each(cols, 8.6, 12.3, (i, t) => {
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, lim = (k < 2 ? LIM.front : LIM.rear).tyre.grip.limitAngle / DEG, load = swing(t);
        cols.wheelLoad[j] = load; cols.slipAngle[j] = -lim; cols.slipRatio[j] = 0; cols.fx[j] = 0;
        // the second half of the corner may hold another line (second): the most the tyres give then varies
        cols.fy[j] = -(t < 10.45 ? mu(load) : second(load)) * load;
      }
    });
    each(cols, 6.9, 8.6, (i, t) => {
      if (t >= 7.0 - 1e-9) { cols.gas[i] = 0.3; cols.steerAngle[i] = 0; }
      for (let k = 0; k < 4; k++) { const j = i * 4 + k; cols.wheelLoad[j] = 2000; cols.fy[j] = 0.5 * mu(2000) * 2000; cols.fx[j] = 0; cols.slipAngle[j] = 0; cols.slipRatio[j] = 0; }
    });
  });
}

test('task 10: the arguments: "road" and "tyre" are required, only a dry road is known, and an unknown tyre is not known', () => {
  const run = open(madeRun());
  assert.deepEqual([...ROADS], ['dry', 'wet', 'snow', 'unknown']);
  throwsCode(() => unusedGrip(run, { tyre: TYRE }), 'bad-request', 'road missing', ['"road"', 'dry', 'wet', 'snow', 'unknown']);
  throwsCode(() => unusedGrip(run, { road: 'damp', tyre: TYRE }), 'bad-request', 'a road that is none', ['"road"']);
  throwsCode(() => unusedGrip(run, { road: 'dry' }), 'bad-request', 'tyre missing', ['"tyre"', 'TarmacMedium', 'GravelHard', 'FullSnow']);
  throwsCode(() => unusedGrip(run, { road: 'dry', tyre: 'Slicks' }), 'bad-request', 'a tyre the car does not have', ['TarmacMedium']);
  throwsCode(() => unusedGrip(run, { road: 'dry', tyre: TYRE, most: 0 }), 'bad-request', 'most 0', ['"most"']);
  throwsCode(() => unusedGrip(run, { road: 'dry', tyre: TYRE, corner: 1 }), 'bad-request', 'a key it does not take', ['"corner"']);
  for (const road of ['wet', 'snow', 'unknown']) {
    const a = unusedGrip(run, { road, tyre: TYRE });
    assert.equal(a.known, false, road);
    plain(a.why, road);
    assert.match(a.why, road === 'unknown' ? /ask the player/i : /not known for a .* road yet/, road);
    assert.ok(!('places' in a), `${road}: no places`);
  }
  const unknown = unusedGrip(run, { road: 'dry', tyre: 'unknown' });
  assert.equal(unknown.known, false);
  assert.match(unknown.why, /does not record/);
  assert.match(unknown.why, /[Aa]sk the player/);
  assert.match(unknown.why, /TarmacMedium/);
  // the wheels' size in the run does not fit the gravel tyres (1.5 and 3 mm larger): not known, with the reason
  const gravel = unusedGrip(run, { road: 'dry', tyre: 'GravelMedium' });
  assert.equal(gravel.known, false);
  assert.match(gravel.why, /does not fit the GravelMedium tyres/);
  // the same rules for the limit and the grip used
  throwsCode(() => limitReached(run, { tyre: TYRE }), 'bad-request', 'limit: road missing', ['"road"']);
  throwsCode(() => limitReached(run, { road: 'wet', tyre: TYRE }), 'not-known', 'limit: wet road');
  throwsCode(() => gripUsed(run, { road: 'dry', tyre: 'unknown' }), 'not-known', 'grip used: tyre unknown', ['ask the player']);
  throwsCode(() => gripUsed(run, { road: 'dry' }), 'bad-request', 'grip used: tyre missing', ['TarmacMedium']);
  // a run without the tyres' values: not known
  const old = unusedGrip(open(madeRun({ tyres: false })), DRY);
  assert.equal(old.known, false);
  plain(old.why, 'no tyre values');
});

test('task 10: an axle reached its limit with 2 s at a slide share of 0.8 to 1.5, over 1200 N, above 30 km/h; the made-up corner does not', () => {
  assert.equal(LIMIT_S, 2);
  // the made-up corner holds every tyre at a slide share of 0.37 (task 8's test): no axle reaches its limit
  const plainRun = open(madeRun()), none = limitReached(plainRun, DRY);
  for (const a of ['front', 'rear']) {
    assert.equal(none[a].reached, false, a);
    assert.equal(none[a].seconds, 0, a);
  }
  // the limit run: every tyre at a share of 1 from 8.6 to 12.3 s; by hand, each axle's two tyres' time added and halved is
  // the window's records times 0.003 s
  const run = limitRun(), lim = limitReached(run, DRY);
  let records = 0;
  each(run.cols, 8.6, 12.3, () => records++);
  for (const a of ['front', 'rear']) {
    assert.equal(lim[a].reached, true, a);
    near(lim[a].seconds, records * 0.003, 1e-6, `${a}: seconds at the limit`);
  }
  // under 1200 N it does not count: the same run with every load in the corner at 1100 N
  const light = edited({}, cols => each(cols, 8.6, 12.3, i => {
    for (let k = 0; k < 4; k++) { cols.wheelLoad[i * 4 + k] = 1100; cols.slipAngle[i * 4 + k] = -(k < 2 ? LIM.front : LIM.rear).tyre.grip.limitAngle / DEG; }
  }));
  assert.equal(limitReached(light, DRY).front.reached, false, 'at 1100 N');
  // a share over 1.5 does not count: the slip angle at twice the limit angle's tangent
  const over = edited({}, cols => each(cols, 8.6, 12.3, i => {
    for (let k = 0; k < 4; k++) cols.slipAngle[i * 4 + k] = -Math.atan(1.6 * Math.tan((k < 2 ? LIM.front : LIM.rear).tyre.grip.limitAngle / DEG));
  }));
  assert.equal(limitReached(over, DRY).rear.seconds, 0, 'a share of 1.6');
});

test('task 10: grip used is the axle\'s forces over the least-squares line of force / load through the moments at the limit, times the load', () => {
  const run = limitRun(), G = gripUsed(run, DRY);
  assert.ok(G instanceof Float32Array && G.length === run.cols.n * 2);
  // in the corner the tyres give exactly the line: 100 %; on the straight half of it: 50 % (by hand: 1100 / (1.1 x 2000))
  for (const a of [0, 1]) {
    near(G[at(run, 10) * 2 + a], 100, 1e-3, `axle ${a} in the corner`);
    near(G[at(run, 7.7) * 2 + a], 50, 1e-3, `axle ${a} on the straight`);
  }
  // the measurement: the same numbers per axle, never over 100
  const m = measurement('axle.gripUsed'), V = valuesOf(run, m, DRY);
  near(V[at(run, 7.7) * 2], 50, 1e-3, 'axle.gripUsed');
  assert.ok(V.every(v => Number.isNaN(v) || v <= 100), 'never over 100');
  // its maximum explained all of the second half: the line from the first half's moments at the limit fits it exactly
  const lim = limitReached(run, DRY);
  assert.equal(lim.front.explainedPct, 100);
  // not reached: no grip used, and the measurement says why
  throwsCode(() => valuesOf(open(madeRun()), m, DRY), 'not-known', 'not reached', ['never reached its limit', 'axle.slideShare']);
});

test('task 10: a place is 0.5 s or more above 30 km/h, throttle under 95 %, both axles\' slide share under 0.30; 0.49 s is none', () => {
  assert.equal(PLACE_S, 0.5);
  // one record every 0.01 s: 49 records of 0.01 s are 0.49 s, 50 are 0.5 s
  const window = (a, b, gas = 0.3) => edited({ step: 0.01 }, flatOut(cols => each(cols, a, b, i => { cols.gas[i] = gas; })));
  assert.equal(unusedGrip(window(7.0, 7.49), DRY).places.length, 0, '0.49 s');
  const half = unusedGrip(window(7.0, 7.5), DRY);
  assert.equal(half.places.length, 1, '0.5 s');
  near(half.places[0].seconds, 0.5, 1e-9, 'its seconds');
  // the throttle at 95 % is none; just under it, one place
  assert.equal(unusedGrip(window(7.0, 8.0, 0.95), DRY).places.length, 0, 'throttle at 95 %');
  assert.equal(unusedGrip(window(7.0, 8.0, 0.9499), DRY).places.length, 1, 'throttle at 94.99 %');
  // the made-up corner (slide share 0.37 on both axles) is none
  assert.equal(unusedGrip(window(8.6, 12.3), DRY).places.length, 0, 'the corner at a slide share of 0.37');
  // the same corner at half the slip angle (0.19): a place, in corner 1
  const gentle = unusedGrip(edited({ step: 0.01 }, flatOut(cols => each(cols, 8.5, 12.4, i => {
    cols.gas[i] = 0.45;
    for (let k = 0; k < 4; k++) cols.slipAngle[i * 4 + k] /= 2;
  }))), DRY);
  assert.equal(gentle.places.length, 1);
  assert.equal(gentle.places[0].corner, 1);
});

test('task 10: only up to the stage\'s finish; a run without a finish up to its last record, and the answer says so', () => {
  // the stop after the finish (18.177 s) at 36 km/h: under 95 % throttle from 18.2 to 18.9 s, no slip, still above 30 km/h
  const after = opts => edited(opts, flatOut(cols => each(cols, 18.2, 18.9, i => {
    cols.gas[i] = 0.3;
    for (let k = 0; k < 4; k++) cols.slipRatio[i * 4 + k] = 0;
  })));
  const finished = unusedGrip(after({}), DRY);
  assert.equal(finished.places.length, 0, 'after the finish');
  assert.doesNotMatch(finished.note, /does not hold the stage's finish/);
  const open_ = unusedGrip(after({ finish: false }), DRY);
  assert.equal(open_.places.length, 1, 'no finish: the stage goes on to the clock\'s last time');
  assert.match(open_.note, /does not hold the stage's finish/);
});

test('task 10: a hole of more than 0.05 s ends a place', () => {
  // under 95 % throttle from 7.0 to 8.2 s, one record every 0.01 s; the records after 7.50 and before 7.56 s taken out: a
  // place of 0.5 s before the hole (the record before it stands for no time) and one of 0.64 s after it
  const run = edited({ step: 0.01 }, flatOut(cols => each(cols, 7.0, 8.2, i => { cols.gas[i] = 0.3; })), [7.5, 7.56]);
  const a = unusedGrip(run, DRY);
  assert.equal(a.places.length, 2);
  near(a.places[0].seconds, 0.64, 1e-9, 'after the hole, the longer, first');
  near(a.places[1].seconds, 0.5, 1e-9, 'before the hole');
  // 0.03 s is no hole
  assert.equal(unusedGrip(edited({ step: 0.01 }, flatOut(cols => each(cols, 7.0, 8.2, i => { cols.gas[i] = 0.3; })), [7.5, 7.53]), DRY).places.length, 1);
});

test('task 10: each place says where, how long, how near the limit, the speed, the pedals, the steering and the corner', () => {
  const run = limitRun(), a = unusedGrip(run, DRY);
  assert.equal(a.known, true);
  assert.equal(a.run, run.name);
  assert.equal(a.road, 'dry');
  assert.equal(a.tyre, TYRE);
  // the straights after the corner (12.427 to 14.427 s) and before the braking (15.027 to 16.427 s) at 30 % throttle, and
  // the first straight (from 7.0 s up to where the corner's slide share reaches 0.3) are places; the longest first
  const first = a.places.find(p => Math.abs(p.time - (7.0 - run.cols.t[run.from])) < 0.01);
  assert.ok(first, 'the first straight is a place, from 7.0 s');
  for (const p of a.places) {
    assert.deepEqual(Object.keys(p).filter(k => !['gripUsed', 'pedals'].includes(k)),
      ['n', 'x', 'y', 'distance', 'time', 'seconds', 'slideShare', 'kmh', 'throttle', 'brake', 'steering', 'corner']);
    assert.ok(p.seconds >= 0.5);
  }
  assert.deepEqual(a.places.map(p => p.n), a.places.map((_, k) => k + 1));
  // by hand: on the first straight the tyres use half of the line (50 %), at 72 km/h, 30 % throttle, no brake, straight on,
  // in no corner
  assert.equal(first.gripUsed, 50);
  near(first.kmh, 72, 0.1, 'speed');
  assert.equal(first.throttle, 30);
  assert.equal(first.brake, 0);
  near(first.steering, 0, 0.5, 'straight on (the place ends a few hundredths of a second into the corner)');
  assert.equal(first.corner, null);
  near(first.slideShare, 0, 0.01, 'no slip');
  // the order: (1 - the larger slide share) x time, the most unused grip first; total counts them all
  assert.equal(a.total.places, a.places.length);
  near(a.total.seconds, a.places.reduce((s, p) => s + p.seconds, 0), 0.01, 'total seconds');
  for (let k = 1; k < a.places.length; k++) assert.ok((1 - a.places[k - 1].slideShare) * a.places[k - 1].seconds >= (1 - a.places[k].slideShare) * a.places[k].seconds - 0.01);
  // the limit, per axle, and the words
  assert.equal(a.limit.front.reached, true);
  assert.equal(a.limit.rear.explainedPct, 100);
  plain(a.note, 'note');
  for (const words of [/unused grip/, /crest/, /narrow road/, /next corner/, /waiting for the car to turn/, /TarmacMedium/, /does not record which tyres/, /dry road/]) {
    assert.match(a.note, words);
  }
  assert.doesNotMatch(JSON.stringify(a), /time lost|lost time|NaN|undefined/);
  // most: the first n only, and the note says how many there are
  const one = unusedGrip(run, { ...DRY, most: 1 });
  assert.equal(one.places.length, 1);
  assert.deepEqual(one.places[0], a.places[0]);
  assert.equal(one.total.places, a.places.length);
  assert.match(one.note, new RegExp(`${a.places.length} places`));
});

test('task 10: where the brake is the only pedal the place says so; a run that never reached its limit gives no grip used', () => {
  // on the first straight from 7.0 to 7.8 s: the brake at 20 %, no throttle, the slip ratio left at 0
  const run = edited({}, flatOut(cols => each(cols, 7.0, 7.8, i => {
    cols.gas[i] = 0; cols.brake[i] = 0.2;
    for (let k = 0; k < 4; k++) { cols.slipRatio[i * 4 + k] = 0; cols.fx[i * 4 + k] = 0; }
  })));
  const a = unusedGrip(run, DRY);
  assert.equal(a.places.length, 1);
  assert.equal(a.places[0].pedals, 'brake');
  assert.equal(a.places[0].brake, 20);
  assert.equal(a.places[0].throttle, 0);
  assert.ok(!('gripUsed' in a.places[0]), 'not reached: no grip used');
  assert.match(a.note, /unused braking grip/);
  assert.match(a.note, /never reached its limit/);
  assert.equal(a.limit.front.reached, false);
  // throttle and brake together: no pedals entry
  const both = unusedGrip(edited({}, flatOut(cols => each(cols, 7.0, 7.8, i => {
    cols.gas[i] = 0.3; cols.brake[i] = 0.2;
    for (let k = 0; k < 4; k++) cols.slipRatio[i * 4 + k] = 0;
  }))), DRY);
  assert.ok(!('pedals' in both.places[0]));
});

test('task 10: where the most the tyres give varies (the first half explains under 80 % of the second), grip used is rounded to 10', () => {
  // the corner's second half holds another line: 1.0 - 0.0001 x load, 0.3 under the first half's
  const run = limitRun({ second: load => 1.0 - 0.0001 * load }), a = unusedGrip(run, DRY);
  assert.ok(a.limit.front.explainedPct < 80, `explained ${a.limit.front.explainedPct} %`);
  const graded = a.places.filter(p => 'gripUsed' in p);
  assert.ok(graded.length > 0);
  for (const p of graded) assert.ok(p.gripUsed === 'at the limit' || p.gripUsed % 10 === 0, `${p.gripUsed} rounded to 10`);
  assert.match(a.note, /varied/);
  const V = valuesOf(run, measurement('axle.gripUsed'), DRY);
  assert.ok(V.every(v => Number.isNaN(v) || v % 10 === 0), 'the measurement rounded to 10 too');
});

test('task 10: the measurement table: tyre.slideShare, axle.slideShare and axle.gripUsed need "road" and "tyre", and say so without them', () => {
  const run = limitRun();
  for (const id of ['tyre.slideShare', 'axle.slideShare', 'axle.gripUsed']) {
    const m = measurement(id);
    assert.deepEqual([...m.args], ['road', 'tyre'], id);
    throwsCode(() => valuesOf(run, m), 'not-known', `${id} without arguments`, ['"road"', '"tyre"']);
    throwsCode(() => valuesOf(run, m, { road: 'wet', tyre: TYRE }), 'not-known', `${id} on a wet road`);
    assert.deepEqual(listMeasurements({ search: id }).find(x => x.id === id).args, ['road', 'tyre'], `${id} listed with its arguments`);
  }
  const S = slideShares(run, TYRE);
  assert.deepEqual(valuesOf(run, measurement('tyre.slideShare'), DRY), S.wheel);
  assert.deepEqual(valuesOf(run, measurement('axle.slideShare'), DRY), S.axle);
  // measure takes the two arguments and hands them on; without them the values are missing with the sentence
  const asked = measure(run, { values: ['axle.gripUsed', 'axle.slideShare'], range: { time: [7.2 - run.cols.t[run.from], 8.2 - run.cols.t[run.from]] }, road: 'dry', tyre: TYRE });
  near(asked.rows[0]['axle.gripUsed_pct'].front.mean, 50, 0.01, 'grip used through measure');
  const without = measure(run, { values: ['axle.gripUsed', 'motion.speed'] });
  assert.equal(without.missing[0].value, 'axle.gripUsed');
  assert.match(without.missing[0].why, /"road"/);
  throwsCode(() => measure(run, { values: ['motion.speed'], road: 'damp' }), 'bad-request', 'a road that is none', ['"road"']);
  // a filter on the slide share takes them too
  const filtered = measure(run, { values: ['motion.speed'], where: [{ value: 'axle.slideShare', axle: 'front', is: '>', to: 0.8 }], ...DRY });
  assert.ok(filtered.records > 0);
});
