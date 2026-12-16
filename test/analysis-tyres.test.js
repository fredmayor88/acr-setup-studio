// Task 8: the tyres' values worked out from the recorded ones (js/analysis/groups/tyres.js): the wheel off the road, the
// share of the limit slip (js/analysis/slide.js, which Task 10's grip values use), and the ones left out as their checks
// failed. On made-up runs (testlib/analysisRun.js), never
// on the player's runs. Known answers are worked out by hand from how the made-up run is made and from the car's data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { RADIUS_FIT_M, RADIUS_LEAST, SLIDE_SMOOTH_S, slideShares, tyreRadiusCheck } from '../js/analysis/slide.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
const notKnown = fn => assert.throws(fn, e => e instanceof AnalysisError && e.code === 'not-known');
function edited(opts, edit) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}
const DEG = 180 / Math.PI;
const MIDDLE = 8.5 + 3.927 / 2; // the middle of the made-up run's 50 m corner (s)

test('task 8: tyre.inAir is 100 while a wheel has no load and 0 on the road, so its mean is the share of time off the road', () => {
  const run = open(madeRun()), A = values(run, 'tyre.inAir');
  for (let k = 0; k < 4; k++) {
    assert.equal(A[at(run, 14.6) * 4 + k], 100, `wheel ${k} in the jump`);
    assert.equal(A[at(run, 13) * 4 + k], 0, `wheel ${k} on the road`);
  }
  // one wheel lifted for 0.3 s on the straight
  const lifted = open(edited({}, cols => { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= 7.2 && cols.t[i] < 7.5) cols.wheelLoad[i * 4 + 1] = 0; }));
  const L = values(lifted, 'tyre.inAir');
  assert.equal(L[at(lifted, 7.3) * 4 + 1], 100);
  assert.equal(L[at(lifted, 7.3) * 4], 0);
  assert.deepEqual([...measurement('tyre.inAir').needs], []);
  assert.equal(values(open(madeRun({ tyres: false })), 'tyre.inAir').length, run.cols.n * 4, 'needs no tyre forces');
});

test('task 8, second part: tyre.forceOverLoad is the size of the tyre\'s recorded force over its recorded load, none under 1200 N', () => {
  const run = open(madeRun()), F = values(run, 'tyre.forceOverLoad');
  // by hand: the made-up corner holds 8 m/s² sideways and every tyre takes its share of m x 8 by its load, of loads that
  // add up to m g, along the wheel nothing: 8 / 9.81 = 0.8155; the inner front tyre of the light-nosed Stratos carries
  // under 1200 N there, so it has none
  const W = run.cols.wheelLoad, c = at(run, MIDDLE);
  assert.ok(W[c * 4 + 1] < 1200 && W[c * 4] >= 1200 && W[c * 4 + 2] >= 1200 && W[c * 4 + 3] >= 1200, 'the made-up loads in the corner');
  for (const k of [0, 2, 3]) near(F[c * 4 + k], 8 / 9.81, 1e-4, `tyre ${k} in the corner`);
  assert.ok(Number.isNaN(F[c * 4 + 1]), 'the inner front tyre, under 1200 N');
  for (let k = 0; k < 4; k++) near(F[at(run, 7.5) * 4 + k], 0, 1e-6, `tyre ${k} at a steady speed`);
  assert.ok(Number.isNaN(F[at(run, 14.6) * 4]), 'in the air');
  // fx 600 N and fy 800 N on a load of 2000 N: 1000 / 2000 = 0.5; the same forces on 1100 N: under 1200 N, none
  const set = load => open(edited({}, cols => { const i = Math.round(7.5 / 0.003); cols.fx[i * 4] = 600; cols.fy[i * 4] = 800; cols.wheelLoad[i * 4] = load; }));
  const i = Math.round(7.5 / 0.003);
  near(values(set(2000), 'tyre.forceOverLoad')[i * 4], 0.5, 1e-6, 'hypot(600, 800) / 2000');
  assert.ok(Number.isNaN(values(set(1100), 'tyre.forceOverLoad')[i * 4]), 'under 1200 N');
  const m = measurement('tyre.forceOverLoad');
  assert.deepEqual([...m.needs], ['tyres']);
  assert.match(m.text, /game's own/);
  notKnown(() => values(open(madeRun({ tyres: false })), 'tyre.forceOverLoad'));
});

test('task 8: the slip angle from the movement is absent: it differs from the game\'s in spins', () => {
  const m = measurement('tyre.slipAngleFromMovement');
  assert.equal(m.absent, 'could not be checked');
  assert.match(m.text, /spins/);
  notKnown(() => values(open(madeRun()), 'tyre.slipAngleFromMovement'));
});

test('task 8: slideShares: each tyre\'s share of its limit slip, and each axle\'s by load, smoothed over 0.1 s (Task 10 uses them)', () => {
  const made = madeRun(), run = open(made), S = slideShares(run, made.setup.compound), i = at(run, MIDDLE);
  // by hand from the car data: the run's tyres are the Tarmac setup's; the made-up slip angle is fy / (12 load) rad. The
  // made-up corner holds 8 m/s² sideways and every tyre takes its share of m x 8 by its load, of loads that add up to m g,
  // so fy / load = 8 / 9.81 = 0.8155 and the slip angle 0.8155 / 12 = 0.06796 rad; the slip ratio is 0. A tyre's share is hypot(tan(slip angle) / tan(limit angle),
  // slip ratio / limit ratio)
  const tyres = carData['lancia-stratos'].game.car.compounds[made.setup.compound];
  const share = w => Math.tan(0.8155 / 12) / Math.tan(tyres[w].tyre.grip.limitAngle / DEG);
  for (let k = 0; k < 4; k++) near(S.wheel[i * 4 + k], share(k < 2 ? 'front' : 'rear'), 1e-3, `tyre ${k}`);
  near(S.axle[i * 2], share('front'), 1e-3, 'front axle');
  near(S.axle[i * 2 + 1], share('rear'), 1e-3, 'rear axle');
  assert.equal(SLIDE_SMOOTH_S, 0.1);
  // in the air: no share for a tyre; an axle with both tyres in the air has none
  assert.ok(Number.isNaN(S.wheel[at(run, 14.6) * 4]));
  assert.ok(Number.isNaN(S.axle[at(run, 14.7) * 2]));
  assert.equal(slideShares(run, made.setup.compound), S, 'worked out once per run and tyre');
});

test('task 8: slideShares smooths an axle over 0.1 s, its tyres weighted by load', () => {
  // the front left tyre alone slips at its limit angle for one record on the straight: the axle's share is that tyre's
  // share x its load over the records' loads within 0.05 s each way
  const made = edited({}, cols => {
    const i = Math.round(7.5 / 0.003), lim = carData['lancia-stratos'].game.car.compounds[madeRun().setup.compound].front.tyre.grip.limitAngle;
    cols.slipAngle[i * 4] = lim / DEG;
  });
  const run = open(made), S = slideShares(run, madeRun().setup.compound), i = Math.round(7.5 / 0.003);
  near(S.wheel[i * 4], 1, 1e-6, 'at the limit angle the tyre\'s share is 1');
  // by hand: 0.1 s at one record every 0.003 s is the records within 0.05 s each way: 33 of them (16 or 17 each way, by
  // rounding); both front tyres carry the same load on the straight, so the axle's share is 1 / (2 x the records)
  const T = run.cols.t, count = [...T].filter(t => Math.abs(t - T[i]) <= 0.05 + 1e-9).length;
  near(S.axle[i * 2], 1 / (2 * count), 1e-6, 'smoothed');
  near(S.axle[(i + 30) * 2], 0, 1e-9, '0.09 s later the record is out of the window');
});

test('task 8 fix 1: slideShares takes the tyre from its caller: no default, an id the car does not have names the ones it has', () => {
  const made = madeRun(), tyre = made.setup.compound;
  notKnown(() => slideShares(open(madeRun({ tyres: false })), tyre));
  // without a setup the run still has its car: the tyre given is enough
  const bare = madeRun({ setup: null });
  assert.ok(slideShares(open(bare), tyre).wheel.length > 0);
  const bad = fn => assert.throws(fn, e => e instanceof AnalysisError && e.code === 'bad-request' && /TarmacMedium/.test(e.message) && /GravelHard/.test(e.message));
  bad(() => slideShares(open(made)));
  bad(() => slideShares(open(made), 'Slicks'));
  // the memo is per tyre
  const run = open(made);
  assert.notEqual(slideShares(run, 'TarmacSoft'), slideShares(run, 'TarmacHard'));
  assert.equal(slideShares(run, 'TarmacSoft'), slideShares(run, 'TarmacSoft'));
});

test('task 8 fix 1: tyreRadiusCheck: the wheels\' unloaded radius from the game\'s wheel speed, slip ratio and speed, against the tyre\'s', () => {
  // by hand: the made-up run turns each wheel on its tyre's unloaded radius (testlib/analysisRun.js), the Stratos's
  // tarmac tyres' 0.296 m front and rear (setups-data); its gravel tyres are 0.2975 m front and 0.299 m rear, 1.5 and
  // 3 mm more than the wheels roll on, both over the 1 mm limit
  assert.equal(RADIUS_FIT_M, 0.001);
  assert.equal(RADIUS_LEAST, 200);
  const made = madeRun(), run = open(made), tarmac = tyreRadiusCheck(run, made.setup.compound);
  assert.match(made.setup.compound, /^Tarmac/);
  for (const a of ['front', 'rear']) {
    near(tarmac[a].data, 0.296, 1e-6, `${a}: the data's radius`);
    near(tarmac[a].measured, 0.296, 1e-4, `${a}: rolled on`);
    assert.equal(tarmac[a].state, 'fits', a);
  }
  const gravel = tyreRadiusCheck(run, 'GravelMedium');
  near(gravel.front.data, 0.2975, 1e-6, 'gravel front');
  near(gravel.rear.data, 0.299, 1e-6, 'gravel rear');
  assert.deepEqual([gravel.front.state, gravel.rear.state], ['contradicts', 'contradicts']);
  // a contradicted tyre: no shares, and the reason in plain words
  assert.throws(() => slideShares(run, 'GravelMedium'), e => e instanceof AnalysisError && e.code === 'not-known'
    && /wheels' size in this run does not fit/.test(e.message) && /GravelMedium/.test(e.message));
  // the tarmac tyres share their radius: the check cannot tell them apart, each fits
  for (const t of ['TarmacSoft', 'TarmacHard']) assert.equal(tyreRadiusCheck(run, t).rear.state, 'fits', t);
  // no wheel rolling steadily (every slip ratio 0.05, over the 0.02 a steady wheel has): not known, and the shares are given
  const slipping = open(edited({}, cols => { for (let j = 0; j < cols.n * 4; j++) if (cols.wheelLoad[j] > 0) cols.slipRatio[j] = 0.05; }));
  const none = tyreRadiusCheck(slipping, 'GravelMedium');
  assert.deepEqual([none.front.state, none.rear.state], ['not-known', 'not-known']);
  assert.ok(Number.isNaN(none.front.measured));
  assert.ok(slideShares(slipping, 'GravelMedium').wheel.length > 0);
  // an id the car does not have
  assert.throws(() => tyreRadiusCheck(run, 'Slicks'), e => e instanceof AnalysisError && e.code === 'bad-request');
});

test('task 10 fix 1: tyreRadiusCheck takes the contact point\'s movement in all three directions, so a road sloping along the car does not shorten it', () => {
  // the made-up run on a road that climbs 10 % along the car: each contact point moves the same distance as before, but up
  // the slope, so over the ground it moves the cosine of the slope as far (0.995) and rises 0.1 m per metre of that; the
  // tyre's heading points up the road as well. The wheels still roll on 0.296 m; taken from the level movement alone the
  // radius would be short by that cosine (0.5 %, 1.5 mm: over the 1 mm limit)
  const sloped = open(edited({}, cols => {
    const P = cols.tyreContactPoint, H = cols.tyreContactHeading, cos = 1 / Math.hypot(1, 0.1);
    for (let k = 0; k < 4; k++) {
      const was = Float64Array.from({ length: cols.n * 3 }, (_, q) => P[Math.floor(q / 3) * 12 + k * 3 + (q % 3)]);
      for (let i = 1; i < cols.n; i++) {
        const dx = was[i * 3] - was[(i - 1) * 3], dz = was[i * 3 + 2] - was[(i - 1) * 3 + 2], q = i * 12 + k * 3, p = (i - 1) * 12 + k * 3;
        P[q] = P[p] + cos * dx; P[q + 2] = P[p + 2] + cos * dz;
        P[q + 1] = P[p + 1] + (was[i * 3 + 1] - was[(i - 1) * 3 + 1]) + 0.1 * cos * Math.hypot(dx, dz);
      }
      for (let i = 0; i < cols.n; i++) {
        const j = (i * 4 + k) * 3, level = Math.hypot(H[j], H[j + 2]), size = Math.hypot(level, 0.1 * level);
        // the heading points backwards along the tyre, so down the road
        H[j] /= size; H[j + 2] /= size; H[j + 1] = -0.1 * level / size;
      }
    }
  }));
  const check = tyreRadiusCheck(sloped, 'TarmacMedium');
  for (const a of ['front', 'rear']) {
    near(check[a].measured, 0.296, 1e-4, `${a}: rolled on, up the slope`);
    assert.equal(check[a].state, 'fits', a);
  }
});

test('task 8 fix 1: the reason when the tyres\' limits are missing says only that', () => {
  const tyre = madeRun().setup.compound, data = structuredClone(carData);
  for (const w of ['front', 'rear']) delete data['lancia-stratos'].game.car.compounds[tyre][w].tyre.grip.limitAngle;
  const made = madeRun(), run = openRun({ name: made.name, bytes: made.bytes, carData: data, setups: {} });
  assert.throws(() => slideShares(run, tyre), e => e instanceof AnalysisError && e.code === 'not-known'
    && e.message === 'The limit slip angle and slip ratio of these tyres are not in the car\'s data.');
});

test('task 8: the tyre\'s squash is absent: the game\'s wheel speed and slip ratio go with the unloaded radius, so it could not be checked', () => {
  const m = measurement('tyre.squash');
  assert.equal(m.absent, 'could not be checked');
  assert.match(m.text, /unloaded radius/);
  notKnown(() => values(open(madeRun()), 'tyre.squash'));
});

test('task 10 (task 8 minor C): a tyre without a radius in the car\'s data is not known to the radius check, with that reason, never "contradicts"', () => {
  const tyre = madeRun().setup.compound, data = structuredClone(carData);
  delete data['lancia-stratos'].game.car.compounds[tyre].rear.tyre.radius;
  const made = madeRun(), run = openRun({ name: made.name, bytes: made.bytes, carData: data, setups: {} });
  const check = tyreRadiusCheck(run, tyre);
  assert.equal(check.rear.state, 'not-known');
  assert.equal(check.rear.why, `The radius of the ${tyre} tyres at the rear is not in the car's data, so the wheels' size in this run cannot be set against it.`);
  assert.equal(check.front.state, 'fits', 'the front still has its radius');
  assert.ok(!('why' in check.front), 'a check that fits needs no reason');
  // nothing contradicts the tyre: the shares are given, as for a check that is not known for too few steady records
  assert.ok(slideShares(run, tyre).wheel.length > 0);
  // too few steady records: not known, with its own reason
  const slipping = open(edited({}, cols => { for (let j = 0; j < cols.n * 4; j++) if (cols.wheelLoad[j] > 0) cols.slipRatio[j] = 0.05; }));
  assert.match(tyreRadiusCheck(slipping, tyre).front.why, /^Fewer than 200 records of the front wheels roll steadily/);
});
