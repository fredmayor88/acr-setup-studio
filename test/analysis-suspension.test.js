// Task 9: each wheel's suspension (js/analysis/groups/suspension.js). On made-up runs (testlib/analysisRun.js), never on
// the player's runs. The known answers are worked out by hand from how the made-up run makes its spring compression (its
// top comment: the model's compression at rest, changed with the load; 3 mm short of the droop stop in the air), or set
// by hand in an edited copy, and checked against the page's own functions (derived.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { encodeRun } from '../js/setups/runfile.js';
import { springForce } from '../js/setups/derived.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
const made = madeRun();

/** A copy of the made-up run with its columns changed by `edit(cols)`. */
function edited(edit) {
  const cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols);
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
/** The spring compression (m) of an axle at a wheel travel t (m, from the design position), as the model gives it. */
const compressionAt = (run, w, t) => { const a = run.given.axles[w], s = run.given.setup[w]; return a.forces(t, s.rod, s.ring, s.k).x; };

test('task 9: suspension.springCompression is the game\'s spring compression in millimetres', () => {
  const run = open(made), X = values(run, 'suspension.springCompression'), i = at(run, 10);
  for (let k = 0; k < 4; k++) near(X[i * 4 + k], made.cols.suspensionTravel[i * 4 + k] * 1000, 1e-3, `wheel ${k}`);
  assert.deepEqual(measurement('suspension.springCompression').needs, []);
});

test('task 9: suspension.wheelTravel is 0 at rest and the droop stop less the rest travel, plus 3 mm, in the air', () => {
  const run = open(made), W = values(run, 'suspension.wheelTravel');
  // standing before the start: every wheel on its load at rest, so at the travel at rest
  for (let k = 0; k < 4; k++) near(W[at(run, 1) * 4 + k], 0, 0.3, `standing, wheel ${k}`);
  // in the air the made-up run puts each spring 3 mm short of the droop stop
  const i = at(run, 14.7);
  for (const [w, k] of [['front', 0], ['rear', 2]]) {
    const a = run.given.axles[w], s = run.given.setup[w];
    near(W[i * 4 + k], (a.stopTravels().droop + 0.003 - a.staticTravel(s.ring, s.k, s.rod)) * 1000, 0.3, `in the air, ${w}`);
  }
  // the landing compresses: the wheels move up
  assert.ok(W[at(run, 14.98) * 4] > 1);
});

test('task 9: toDroopStop is 3 mm in the air, and the wheel is on no stop there', () => {
  const run = open(made), i = at(run, 14.7), D = values(run, 'suspension.toDroopStop'), on = values(run, 'suspension.onDroopStop');
  for (let k = 0; k < 4; k++) { near(D[i * 4 + k], 3, 0.3, `wheel ${k}`); assert.equal(on[i * 4 + k], 0); }
});

test('task 9: the stops by the page\'s rules: a wheel pressed onto its bump stop, then fully, then onto its droop stop', () => {
  // the front left spring held at chosen travels: 2 mm into the bump stop, 1 mm past fully pressed, 2 mm past the droop stop
  const base = open(made), stops = base.given.axles.front.stopTravels();
  const spans = [[9, 9.3, stops.bump + 0.002], [10, 10.3, stops.bumpFull + 0.001], [11, 11.3, stops.droop - 0.002]];
  const run = edited(cols => {
    for (const [a, b, t] of spans) for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a && cols.t[i] < b) cols.suspensionTravel[i * 4] = compressionAt(base, 'front', t);
  });
  const v = (id, t) => values(run, id)[at(run, t) * 4];
  assert.deepEqual([v('suspension.onBumpStop', 9.1), v('suspension.bumpStopFull', 9.1), v('suspension.onDroopStop', 9.1)], [100, 0, 0]);
  near(v('suspension.toBumpStop', 9.1), -2, 0.3, 'into the bump stop');
  assert.deepEqual([v('suspension.onBumpStop', 10.1), v('suspension.bumpStopFull', 10.1)], [100, 100]);
  assert.deepEqual([v('suspension.onBumpStop', 11.1), v('suspension.onDroopStop', 11.1)], [0, 100]);
  near(v('suspension.toDroopStop', 11.1), -2, 0.3, 'past the droop stop');
  assert.deepEqual([v('suspension.onBumpStop', 13), v('suspension.onDroopStop', 13)], [0, 0], 'on a straight on neither');
});

test('task 9: suspension.springForce is the game\'s spring formula at the recorded compression', () => {
  const run = open(made), F = values(run, 'suspension.springForce'), i = at(run, 10), hub = run.given.axles.front.hub;
  const x = made.cols.suspensionTravel[i * 4], k = run.given.setup.front.k;
  near(F[i * 4], k * x + 0.5 * (hub.ProgressiveK || 0) * x * x, 0.5, 'by hand');
  near(F[i * 4], springForce(hub, k, x), 1e-3, 'derived.js');
});

test('task 9: suspension.damperSpeed is the compression\'s speed on the Stratos, whose dampers sit on the springs\' line', () => {
  // the front left spring compressed at 0.05 m/s from 9 to 9.3 s, then extended at 0.3 m/s to 9.35 s
  const run = edited(cols => {
    const x0 = cols.suspensionTravel[Math.round(9 / 0.003) * 4];
    for (let i = 0; i < cols.n; i++) {
      const t = cols.t[i];
      if (t >= 9 && t < 9.3) cols.suspensionTravel[i * 4] = x0 + 0.05 * (t - 9);
      else if (t >= 9.3 && t < 9.35) cols.suspensionTravel[i * 4] = x0 + 0.015 - 0.3 * (t - 9.3);
    }
  });
  const V = values(run, 'suspension.damperSpeed'), fast = values(run, 'suspension.fastDamping');
  near(V[at(run, 9.15) * 4], 0.05, 0.002, 'compressing');
  near(V[at(run, 9.325) * 4], -0.3, 0.01, 'extending');
  near(V[at(run, 10) * 4], 0, 1e-6, 'steady');
  // the Stratos's front knee is 0.1 m/s both ways: 0.05 is slow, 0.3 fast
  assert.equal(fast[at(run, 9.15) * 4], 0);
  assert.equal(fast[at(run, 9.325) * 4], 100);
  assert.equal(fast[at(run, 10) * 4], 0);
});

test('task 9: the suspension\'s worked-out values need the car\'s model', () => {
  const run = open(madeRun({ driven: 'Tarmac · Balanced', setup: null }));
  assert.throws(() => values(run, 'suspension.wheelTravel'), e => e.code === 'not-known');
  assert.equal(values(run, 'suspension.springCompression').length, run.cols.n * 4);
});
