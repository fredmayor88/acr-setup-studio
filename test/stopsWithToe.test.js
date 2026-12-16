// The stops' places follow the setup's toe (the steering rod moves them: Axle.stopTravels(rod)), on the page's side
// (replay.js's travel table, telemetry.js runMarks) and on the analysis's (events.js stopContact and bottomingOut,
// suspension.js's stop measurements and damperWithSpring). On a made-up run of the Delta S4 with the toe at the end of its
// range on both axles, where the stops sit 1.3 mm (front) and 4.9 mm (rear) lower than at toe 0, each wheel on the left is
// pressed past its bump stop's end in turn on the straight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { events } from '../js/analysis/events.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { damperWithSpring } from '../js/analysis/groups/suspension.js';
import { buildReplay } from '../js/setups/replay.js';
import { runMarks } from '../js/setups/telemetry.js';
import { prepareCar, replayGiven } from '../js/setups/given.js';
import { encodeRun } from '../js/setups/runfile.js';
import { startCompound } from '../js/setups/runsetup.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

const SLUG = 'lancia-delta-s4-1986', TOE = -0.01;
const carData = allCarData();
const { data, game } = carData[SLUG];
const setup = { name: 'Toe at its end', surface: 'Tarmac', values: { ...data.setups[0].values, 'Wheels.Front.Toe': TOE, 'Wheels.Rear.Toe': TOE } };
// [wheel, start (s), m]: the spring compressed this much more over 0.3 s, and back over 0.3 s: just past the end of the
// bump stop, and held there for few enough records (0.8 % of the run) that the setup still fits the run
const RAMPS = [[0, 7.0, 0.1], [2, 7.75, 0.14]];

/** The made-up run with the two left wheels pressed in turn past their bump stops' ends. */
function scene() {
  const made = madeRun({ slug: SLUG, setup });
  const cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  for (let i = 0; i < cols.n; i++) {
    for (const [w, a, m] of RAMPS) {
      const u = (cols.t[i] - a) / 0.3;
      if (u > 0 && u < 2) cols.suspensionTravel[i * 4 + w] += m * (u < 1 ? u : 2 - u);
    }
  }
  return { cols, bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) };
}
const SCENE = scene();
const axleOf = w => (w < 2 ? 'front' : 'rear');
/** The records of a ramp: [first, last]. */
const rampOf = (T, a) => { let i = 0; while (T[i] < a) i++; let j = i; while (j + 1 < T.length && T[j + 1] < a + 0.6) j++; return [i, j]; };
/** The first record of the ramp with the travel at or past `at`, and the most travel in it. */
function reach(T, travel, w, a, at) {
  const [i, j] = rampOf(T, a);
  let first = -1, most = -Infinity;
  for (let k = i; k <= j; k++) { if (first < 0 && travel[k * 4 + w] >= at) first = k; most = Math.max(most, travel[k * 4 + w]); }
  return { first, most };
}

test('the page: the replay\'s travel table ends at the setup\'s rod\'s stops, and the bump marks start where the travel reaches them', () => {
  const { car, axles } = prepareCar(JSON.parse(JSON.stringify(game.car)), data.body);
  const given = replayGiven({ car, axles, values: setup.values, compound: startCompound(data, setup.surface) });
  const rods = { front: given.setup.front.rod, rear: given.setup.rear.rod };
  const cols = SCENE.cols, T = cols.t, replay = buildReplay(cols, given), marks = runMarks(cols, replay.travel, axles, [], rods);
  for (const [w, a] of RAMPS) {
    const ax = axleOf(w), stops = axles[ax].stopTravels(rods[ax]), zero = axles[ax].stopTravels(0);
    assert.ok(zero.bump - stops.bump > 0.001, `${ax}: the toe moves the stop (${zero.bump} against ${stops.bump})`);
    const { first, most } = reach(T, replay.travel, w, a, stops.bump);
    // the table ends at the rod's bump end: the wheel is held there
    assert.ok(Math.abs(most - stops.bumpEnd) < 1e-6, `${ax}: held at ${most}, the rod's bump end ${stops.bumpEnd}`);
    // the bump and fully pressed marks start at the first record at or past the rod's stops
    const bump = marks.find(m => m.kind === 'bump' && m.wheel === w && m.from >= a - 1e-9 && m.from < a + 0.6);
    assert.equal(bump?.from, T[first], `${ax}: the bump mark`);
    const full = marks.find(m => m.kind === 'end' && m.wheel === w && m.from >= a - 1e-9 && m.from < a + 0.6);
    assert.equal(full?.from, T[reach(T, replay.travel, w, a, stops.bumpFull).first], `${ax}: the fully pressed mark`);
  }
});

test('the analysis: stop contact, bottoming out and the stop measurements take the setup\'s rod\'s stops', () => {
  const run = openRun({ name: 'toe.acrdrive', bytes: SCENE.bytes, carData, setups: {} });
  const T = run.cols.t, travel = run.replay.travel, ax = run.car.axles;
  const rods = { front: run.given.setup.front.rod, rear: run.given.setup.rear.rod };
  const ev = events(run, { kinds: ['stopContact', 'bottomingOut'] }).events;
  const on = valuesOf(run, measurement('suspension.onBumpStop')), left = valuesOf(run, measurement('suspension.toBumpStop'));
  for (const [w, a] of RAMPS) {
    const axle = axleOf(w), stops = ax[axle].stopTravels(rods[axle]);
    assert.ok(Math.abs(rods[axle]) > 0.005, `${axle}: the toe at the end of its range gives a rod (${rods[axle]})`);
    for (const [kind, stop] of [['stopContact', 'bump'], ['bottomingOut', 'bumpFull']]) {
      const { first, most } = reach(T, travel, w, a, stops[stop]);
      const e = ev.find(x => x.kind === kind && x.from >= first - 1 && x.from <= first + 1 && x.wheels.includes(['fl', 'fr', 'rl', 'rr'][w]));
      assert.ok(e, `${axle} ${kind}: an event where the travel reaches the rod's stop`);
      assert.equal(e.from, first, `${axle} ${kind}: from`);
      assert.ok(Math.abs(e.strength - (most - stops[stop]) * 1000) < 1e-6, `${axle} ${kind}: ${e.strength} mm past the stop, against ${(most - stops[stop]) * 1000}`);
    }
    // the measurements: on the bump stop from the same record on, and the room to it against the rod's stop
    const [i, j] = rampOf(T, a), { first } = reach(T, travel, w, a, stops.bump);
    for (let k = i; k <= j; k++) assert.equal(on[k * 4 + w], k >= first && travel[k * 4 + w] >= stops.bump ? 100 : 0, `${axle} on the bump stop at ${T[k]}`);
    assert.ok(Math.abs(left[i * 4 + w] - (stops.bump - travel[i * 4 + w]) * 1000) < 1e-3, `${axle}: the room to the stop`);
  }
});

test('damperWithSpring looks over the travel between the stops of the setup\'s rod', () => {
  const run = openRun({ name: 'toe.acrdrive', bytes: SCENE.bytes, carData, setups: {} });
  for (const w of ['front', 'rear']) {
    const axle = run.given.axles[w], s = run.given.setup[w], asked = [];
    // the same axle, its stops' rods noted (a new object: damperWithSpring keeps its answers per axle)
    const spy = Object.create(axle);
    spy.stopTravels = rod => { asked.push(rod); return axle.stopTravels(rod); };
    damperWithSpring(spy, s);
    assert.deepEqual(asked, [s.rod], w);
    assert.notEqual(s.rod, 0, w);
  }
});
