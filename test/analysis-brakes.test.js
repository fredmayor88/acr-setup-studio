// The brakes (js/analysis/groups/brakes.js). On made-up runs (testlib/analysisRun.js), never on the player's runs.
// The known answers are worked out by hand from how the made-up run makes its values (its top comment: braking split
// by the setup's front brake bias, discs at 400 K), or set by hand in an edited copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { events } from '../js/analysis/events.js';
import { encodeRun } from '../js/setups/runfile.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
const BRAKING = 17.05; // braking at 8 m/s² in a straight line, 16.427 to 17.677 s
const made = madeRun();
const setupBias = made.setup.values['Brakes.BrakesMain.FrontBias'];

test('brakes.discTemperature is the game\'s disc temperature in °C', () => {
  const run = open(made), D = values(run, 'brakes.discTemperature');
  for (let k = 0; k < 4; k++) near(D[at(run, 10) * 4 + k], 400 - 273.15, 1e-3, `wheel ${k}`);
  assert.match(measurement('brakes.discTemperature').text, /the air's temperature when the discs start cold\./);
});

test('brakes.bias is the game\'s front brake bias in percent, and brakes.setupBias the setup\'s', () => {
  assert.equal(typeof setupBias, 'number');
  const run = open(made);
  near(values(run, 'brakes.bias')[at(run, 10)], 100 * made.cols.brakeBias[0], 1e-4, 'recorded');
  near(values(run, 'brakes.setupBias')[at(run, 10)], 100 * setupBias, 1e-4, 'setup');
  // the Mini has no front bias setting: the setup's is not known
  const mini = open(madeRun({ slug: 'mini-cooper-s-1964' }));
  assert.throws(() => values(mini, 'brakes.setupBias'), e => e.code === 'not-known' && /bias/.test(e.message));
});

test('brakes.bias follows the bias moved during the stage, and its text says the player can move it', () => {
  // the bias moved by 0.02 from 12 s on (the player's keys)
  const cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  const before = cols.brakeBias[0];
  for (let i = 0; i < cols.n; i++) if (cols.t[i] >= 12) cols.brakeBias[i] = before - 0.02;
  const run = open({ name: 'moved.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  const B = values(run, 'brakes.bias');
  near(B[at(run, 11.9)], 100 * before, 1e-4, 'before');
  near(B[at(run, 12.1)], 100 * Math.fround(before - 0.02), 1e-4, 'after');
  assert.match(measurement('brakes.bias').text, /as the game sends it at each moment: the setup's Front Bias, which the player can move during a stage with keys/);
});

test('brakes.frontShare is the front tyres\' share of the force holding the car back, while braking', () => {
  const run = open(made), S = values(run, 'brakes.frontShare');
  // the made-up run splits its braking force by the setup's front bias
  near(S[at(run, BRAKING)], 100 * setupBias, 1e-3, 'braking');
  assert.ok(Number.isNaN(S[at(run, 10)]), 'no brake: no value');
  // The text says force, that it can leave 0..100, and gives the judged runs' numbers only
  const text = measurement('brakes.frontShare').text;
  assert.match(text, /share of the force/);
  assert.match(text, /over 100 or under 0 when one axle's tyres push forwards/);
  assert.match(text, /2 to 31 points over brakes\.bias on the 18 recorded runs/);
  assert.doesNotMatch(text, /torque|37 points/);
});

test('brakes.wheelLocked is the run\'s lock-ups, wheel by wheel', () => {
  // the front left wheel locked (slip ratio -1) from 17.0 to 17.2 s, while braking
  const cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  for (let i = 0; i < cols.n; i++) if (cols.t[i] >= 17 && cols.t[i] < 17.2) cols.slipRatio[i * 4] = -1;
  const run = open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
  const L = values(run, 'brakes.wheelLocked');
  assert.deepEqual([0, 1, 2, 3].map(k => L[at(run, 17.1) * 4 + k]), [100, 0, 0, 0]);
  assert.equal(L[at(run, 16.9) * 4], 0);
  assert.equal(L[at(run, 17.25) * 4], 0);
  const lock = events(run, { kinds: ['lockUp'] }).events.filter(e => e.kind === 'lockUp');
  assert.equal(lock.length, 1);
  assert.deepEqual(lock[0].wheels, ['fl']);
  near(lock[0].seconds, 0.2, 0.004, 'the same lock-up: 0.2 s');
  assert.equal(L.reduce((sum, v, j) => sum + (j % 4 === 0 && v === 100 ? 1 : 0), 0), Math.round(lock[0].seconds / 0.003), 'as long as the event');
});
