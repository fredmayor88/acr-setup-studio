// The stage and road groups of the measurement table (js/analysis/groups/stage.js and road.js): the time and
// distance from the stage's start, and the road's height, slopes, crests and dips and temperatures. On made-up runs
// (testlib/analysisRun.js), some with the ground changed, never on the player's runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { distanceOf, timeOf } from '../js/analysis/along.js';
import { measure } from '../js/analysis/query.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const values = (run, id) => valuesOf(run, measurement(id));
function edited(opts, edit) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}
/** The ground's height changed: every contact point's y plus fn(x, z) of the point. */
const ground = fn => edited({}, cols => {
  const P = cols.tyreContactPoint;
  for (let o = 0; o < P.length; o += 3) P[o + 1] += fn(P[o], P[o + 2]);
});
/** A record on the first straight at full speed (7 to 8.5 s) and its direction of travel in the world (x, z). */
function onStraight(run) {
  const i = Math.round(7.75 / 0.003) - run.fileFrom, v = run.cols.velocity, s = Math.hypot(v[i * 3], v[i * 3 + 2]);
  return { i, fx: v[i * 3] / s, fz: v[i * 3 + 2] / s };
}

test('stage.time and stage.distance are the seconds and metres from the stage\'s start, record by record', () => {
  const run = open(madeRun()), T = values(run, 'stage.time'), D = values(run, 'stage.distance');
  const t = timeOf(run), d = distanceOf(run);
  for (let i = 0; i < run.cols.n; i += 101) { near(T[i], t[i], 1e-3, 'time'); near(D[i], d[i], 1e-2, 'distance'); }
  assert.equal(T[run.from], 0);
  const a = measure(run, { values: ['stage.time', 'stage.distance'], stats: ['max'] });
  near(a.rows[0]['stage.time_s'].max, t[run.to], 0.005, 'the stage\'s time, to 4 significant digits');
  const ms = listMeasurements({ group: 'stage' }).map(m => m.id);
  assert.deepEqual(ms, ['stage.time', 'stage.distance']);
});

test('road.airTemp and road.roadTemp in °C from the game\'s kelvin', () => {
  const run = open(madeRun());
  near(values(run, 'road.airTemp')[100], 20, 1e-3, 'air');
  near(values(run, 'road.roadTemp')[100], 25, 1e-3, 'road');
  assert.throws(() => values(open(madeRun({ tyres: false })), 'road.airTemp'), e => e instanceof AnalysisError && e.code === 'not-known');
});

test('road.height is the height of the middle of the contact points: the made-up road drops 1.226 m at the jump', () => {
  const made = madeRun(), run = open(made), H = values(run, 'road.height'), K = made.known;
  const before = Math.round((K.jump.from - 0.2) / 0.003) - run.fileFrom, after = Math.round((K.landing.to + 0.2) / 0.003) - run.fileFrom;
  near(H[before] - H[after], K.jump.drop, 1e-3, 'the drop');
  const P = run.cols.tyreContactPoint;
  near(H[1000], (P[12000 + 1] + P[12000 + 4] + P[12000 + 7] + P[12000 + 10]) / 4, 1e-5, 'the middle');
});

test('road.slopeAlong and road.slopeAcross in percent from the four contact points; flat ground gives 0', () => {
  const flat = open(madeRun()), { i } = onStraight(flat);
  near(values(flat, 'road.slopeAlong')[i], 0, 1e-6, 'flat along');
  near(values(flat, 'road.slopeAcross')[i], 0, 1e-6, 'flat across');
  // a plane rising 5 % towards the world's +z
  const run = open(ground((x, z) => 0.05 * z)), s = onStraight(run);
  near(values(run, 'road.slopeAlong')[s.i], 5 * s.fz, 0.01, 'uphill along where the car goes');
  // the car's left in the world is (forward.z, -forward.x): its left side lies 0.05 * (-fx) higher per metre; positive
  // slope across is the left side lower (as the roll's sign)
  near(values(run, 'road.slopeAcross')[s.i], 5 * s.fx, 0.01, 'across');
});

test('road.crest: how far the road at a place stands above the straight line from 10 m behind to 10 m ahead; negative in a dip', () => {
  const flat = open(madeRun()), { i, fz } = onStraight(flat), P = flat.cols.tyreContactPoint;
  const z0 = (P[i * 12 + 2] + P[i * 12 + 5] + P[i * 12 + 8] + P[i * 12 + 11]) / 4;
  near(values(flat, 'road.crest')[i], 0, 1e-6, 'flat');
  assert.ok(Math.abs(fz) > 0.99, 'the first straight runs along z');
  // a hump: y = -c u² within 15 m of z0 (u = z - z0), which stands 100 c above the 20 m chord at its top
  const hump = c => (x, z) => -c * Math.min((z - z0) ** 2, 225);
  near(values(open(ground(hump(0.001))), 'road.crest')[i], 0.1, 0.003, 'a crest');
  near(values(open(ground(hump(-0.001))), 'road.crest')[i], -0.1, 0.003, 'a dip');
  // within 10 m of the run's first or last record: not known
  assert.ok(Number.isNaN(values(flat, 'road.crest')[0]));
});

test('roughness and the bumps under each wheel are absent with the reason: they could not be checked', () => {
  const all = listMeasurements({ group: 'road' });
  for (const id of ['road.roughness', 'road.bumps']) {
    const m = all.find(x => x.id === id);
    assert.ok(m && m.absent, id);
    assert.throws(() => values(open(madeRun()), id), e => e.code === 'not-known' && /check/.test(e.message));
  }
  for (const id of ['road.surface', 'road.weather']) assert.ok(all.find(x => x.id === id).absent, id);
});
