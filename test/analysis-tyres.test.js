// Task 8: the tyres' values worked out from the recorded ones (js/analysis/groups/tyres.js): the wheel off the road, the
// share of the limit slip (js/analysis/slide.js, which Task 10's grip values use), and the ones left out as their checks
// failed. On made-up runs (testlib/analysisRun.js), never
// on the player's runs. Known answers are worked out by hand from how the made-up run is made and from the car's data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { SLIDE_SMOOTH_S, slideShares } from '../js/analysis/slide.js';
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
  const made = madeRun(), run = open(made), S = slideShares(run), i = at(run, MIDDLE);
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
  assert.equal(slideShares(run), S, 'worked out once per run');
});

test('task 8: slideShares smooths an axle over 0.1 s, its tyres weighted by load', () => {
  // the front left tyre alone slips at its limit angle for one record on the straight: the axle's share is that tyre's
  // share x its load over the records' loads within 0.05 s each way
  const made = edited({}, cols => {
    const i = Math.round(7.5 / 0.003), lim = carData['lancia-stratos'].game.car.compounds[madeRun().setup.compound].front.tyre.grip.limitAngle;
    cols.slipAngle[i * 4] = lim / DEG;
  });
  const run = open(made), S = slideShares(run), i = Math.round(7.5 / 0.003);
  near(S.wheel[i * 4], 1, 1e-6, 'at the limit angle the tyre\'s share is 1');
  // by hand: 0.1 s at one record every 0.003 s is the records within 0.05 s each way: 33 of them (16 or 17 each way, by
  // rounding); both front tyres carry the same load on the straight, so the axle's share is 1 / (2 x the records)
  const T = run.cols.t, count = [...T].filter(t => Math.abs(t - T[i]) <= 0.05 + 1e-9).length;
  near(S.axle[i * 2], 1 / (2 * count), 1e-6, 'smoothed');
  near(S.axle[(i + 30) * 2], 0, 1e-9, '0.09 s later the record is out of the window');
});

test('task 8: slideShares needs the setup\'s tyres and the tyres\' slip', () => {
  notKnown(() => slideShares(open(madeRun({ tyres: false }))));
  assert.throws(() => slideShares(open(madeRun({ setup: null }))), e => e instanceof AnalysisError);
});

test('task 8: the tyre\'s squash is absent: the game\'s wheel speed and slip ratio go with the unloaded radius, so it could not be checked', () => {
  const m = measurement('tyre.squash');
  assert.equal(m.absent, 'could not be checked');
  assert.match(m.text, /unloaded radius/);
  notKnown(() => values(open(madeRun()), 'tyre.squash'));
});
