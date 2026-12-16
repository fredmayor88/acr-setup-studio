// The drivetrain (js/analysis/groups/drivetrain.js), and the car's gearing handed over with its data. On made-up
// runs (testlib/analysisRun.js), never on the player's runs. The known answers are worked out by hand from the made-up
// run's columns (its top comment: the wheels' speed over the ground over their unloaded radius, the revs from the gear).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { drivenWheels } from '../js/analysis/groups/drivetrain.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
const RPM = 60 / (2 * Math.PI);

test('the car data handed over holds the gearing (data/<slug>.json), and the run keeps it', () => {
  assert.ok(Array.isArray(carData['lancia-stratos'].gearing.engine.curve));
  const run = open(madeRun());
  assert.equal(run.car.gearing, carData['lancia-stratos'].gearing);
  // a caller without it: the run opens, without the gearing
  const bare = Object.fromEntries(Object.entries(carData).map(([s, e]) => [s, { data: e.data, game: e.game }]));
  const made = madeRun();
  assert.equal(openRun({ name: made.name, bytes: made.bytes, carData: bare }).car.gearing, null);
});

test('the driven wheels are the axles with a differential setting: rear, front, or all four', () => {
  assert.deepEqual(drivenWheels(carData['lancia-stratos'].data), [2, 3]);
  assert.deepEqual(drivenWheels(carData['mini-cooper-s-1964'].data), [0, 1]);
  assert.deepEqual(drivenWheels(carData['audi-quattro-gr4-1981'].data), [0, 1, 2, 3]);
});

test('drivetrain.engineSpeed is the game\'s revs', () => {
  const made = madeRun(), run = open(made), E = values(run, 'drivetrain.engineSpeed');
  assert.equal(E[at(run, 10)], run.cols.rpms[at(run, 10)]);
  assert.deepEqual(measurement('drivetrain.engineSpeed').needs, []);
});

test('drivetrain.engineOverWheels is the revs over the driven wheels\' mean speed in rpm', () => {
  const made = madeRun(), run = open(made), R = values(run, 'drivetrain.engineOverWheels'), w = run.cols.wheelAngularSpeed;
  // the Stratos drives its rear wheels: in the corner at 10 s, by hand from the columns
  const i = at(run, 10), rear = (w[i * 4 + 2] + w[i * 4 + 3]) / 2 * RPM;
  near(R[i], run.cols.rpms[i] / rear, 1e-4, 'Stratos in the corner');
  // standing before the start (a run without the stage clock holds it): the wheels do not turn, no value
  const whole = open(madeRun({ stage: false }));
  assert.ok(Number.isNaN(values(whole, 'drivetrain.engineOverWheels')[at(whole, 1)]));
  // the Mini drives its front wheels
  const mini = madeRun({ slug: 'mini-cooper-s-1964' }), m = open(mini), M = values(m, 'drivetrain.engineOverWheels'), v = m.cols.wheelAngularSpeed;
  const j = at(m, 10);
  near(M[j], m.cols.rpms[j] / ((v[j * 4] + v[j * 4 + 1]) / 2 * RPM), 1e-4, 'Mini in the corner');
});

test('drivetrain.wheelSpeedDifference is each axle\'s left wheel\'s speed less its right one\'s, in rpm', () => {
  const made = madeRun(), run = open(made), D = values(run, 'drivetrain.wheelSpeedDifference'), w = run.cols.wheelAngularSpeed, i = at(run, 10);
  // a right-hand corner: the left wheels run on the outside, faster
  near(D[i * 2], (w[i * 4] - w[i * 4 + 1]) * RPM, 1e-3, 'front');
  near(D[i * 2 + 1], (w[i * 4 + 2] - w[i * 4 + 3]) * RPM, 1e-3, 'rear');
  assert.ok(D[i * 2] > 0 && D[i * 2 + 1] > 0);
  near(D[at(run, 13) * 2], 0, 1e-3, 'straight');
});

test('drivetrain.engineOverWheels says it is given in neutral and with the clutch open too', () => {
  assert.match(measurement('drivetrain.engineOverWheels').text, /given in neutral and with the clutch open too/);
});

test('drivetrain.axleSpeedDifference is the front driven axle\'s mean wheel speed less the rear\'s, on a car that drives both', () => {
  const made = madeRun({ slug: 'audi-quattro-gr4-1981' }), run = open(made), D = values(run, 'drivetrain.axleSpeedDifference'), w = run.cols.wheelAngularSpeed;
  assert.equal(D.length, run.cols.n);
  for (const t of [2, 10, 13]) { // 2 s: the start
    const i = at(run, t);
    near(D[i], ((w[i * 4] + w[i * 4 + 1]) / 2 - (w[i * 4 + 2] + w[i * 4 + 3]) / 2) * RPM, 1e-3, `at ${t} s`);
  }
  assert.equal(measurement('drivetrain.axleSpeedDifference').per, 'car');
  // the Stratos drives its rear wheels only, the Mini its front wheels only: not known
  assert.throws(() => values(open(madeRun()), 'drivetrain.axleSpeedDifference'), e => e.code === 'not-known' && /drives only its rear wheels/.test(e.message));
  assert.throws(() => values(open(madeRun({ slug: 'mini-cooper-s-1964' })), 'drivetrain.axleSpeedDifference'), e => e.code === 'not-known' && /drives only its front wheels/.test(e.message));
});

test('the absent gear\'s ratio says what was found', () => {
  const text = measurement('drivetrain.gearRatio').text;
  assert.match(text, /single records of .+ spread too far/);
  assert.match(text, /median fits the data's ratio within 1 % in 92 of 94 gears/);
});
