// Each wheel's suspension (js/analysis/groups/suspension.js). On made-up runs (testlib/analysisRun.js), never on
// the player's runs. The known answers are worked out by hand from how the made-up run makes its spring compression (its
// top comment: the model's compression at rest, changed with the load; 3 mm short of the droop stop in the air), or set
// by hand in an edited copy, and checked against the page's own functions (derived.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { measurement, valuesOf } from '../js/analysis/measurements.js';
import { encodeRun } from '../js/setups/runfile.js';
import { springForce, stiffnessAt, stiffnessProfile, travelEnds } from '../js/setups/derived.js';
import { staticTravel } from '../js/setups/replay.js';
import { measuresOf } from '../js/setups/given.js';
import { damperWithSpring } from '../js/analysis/groups/suspension.js';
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

test('suspension.springCompression is the game\'s spring compression in millimetres', () => {
  const run = open(made), X = values(run, 'suspension.springCompression'), i = at(run, 10);
  for (let k = 0; k < 4; k++) near(X[i * 4 + k], run.cols.suspensionTravel[i * 4 + k] * 1000, 1e-3, `wheel ${k}`);
  assert.deepEqual(measurement('suspension.springCompression').needs, []);
});

test('suspension.wheelTravel is 0 at rest and the droop stop less the rest travel, plus 3 mm, in the air', () => {
  const run = open(made), W = values(run, 'suspension.wheelTravel');
  // standing before the start (a run without the stage clock holds it): every wheel on its load at rest, so at the travel at rest
  const whole = open(madeRun({ stage: false })), Ww = values(whole, 'suspension.wheelTravel');
  for (let k = 0; k < 4; k++) near(Ww[at(whole, 1) * 4 + k], 0, 0.3, `standing, wheel ${k}`);
  // in the air the made-up run puts each spring 3 mm short of the droop stop
  const i = at(run, 14.7);
  for (const [w, k] of [['front', 0], ['rear', 2]]) {
    const a = run.given.axles[w], s = run.given.setup[w];
    near(W[i * 4 + k], (a.stopTravels().droop + 0.003 - a.staticTravel(s.ring, s.k, s.rod)) * 1000, 0.3, `in the air, ${w}`);
  }
  // the landing compresses: the wheels move up
  assert.ok(W[at(run, 14.98) * 4] > 1);
});

test('toDroopStop is 3 mm in the air, and the wheel is on no stop there', () => {
  const run = open(made), i = at(run, 14.7), D = values(run, 'suspension.toDroopStop'), on = values(run, 'suspension.onDroopStop');
  for (let k = 0; k < 4; k++) { near(D[i * 4 + k], 3, 0.3, `wheel ${k}`); assert.equal(on[i * 4 + k], 0); }
});

test('the stops by the page\'s rules: a wheel pressed onto its bump stop, then fully, then onto its droop stop', () => {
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

test('suspension.springForce is the game\'s spring formula at the recorded compression', () => {
  const run = open(made), F = values(run, 'suspension.springForce'), i = at(run, 10), hub = run.given.axles.front.hub;
  const x = run.cols.suspensionTravel[i * 4], k = run.given.setup.front.k;
  near(F[i * 4], k * x + 0.5 * (hub.ProgressiveK || 0) * x * x, 0.5, 'by hand');
  near(F[i * 4], springForce(hub, k, x), 1e-3, 'derived.js');
});

/** The front left spring compressed at 0.05 m/s from 9 to 9.3 s, then extended at 0.3 m/s to 9.35 s. */
const ramp = cols => {
  const x0 = cols.suspensionTravel[Math.round(9 / 0.003) * 4];
  for (let i = 0; i < cols.n; i++) {
    const t = cols.t[i];
    if (t >= 9 && t < 9.3) cols.suspensionTravel[i * 4] = x0 + 0.05 * (t - 9);
    else if (t >= 9.3 && t < 9.35) cols.suspensionTravel[i * 4] = x0 + 0.015 - 0.3 * (t - 9.3);
  }
};

test('suspension.compressionSpeed is the recorded compression\'s change over 2 records each way, in mm/s', () => {
  const run = edited(ramp), V = values(run, 'suspension.compressionSpeed');
  near(V[at(run, 9.15) * 4], 50, 0.5, 'compressing');
  near(V[at(run, 9.325) * 4], -300, 1, 'extending');
  near(V[at(run, 10) * 4], 0, 1e-3, 'steady');
  assert.deepEqual(measurement('suspension.compressionSpeed').needs, []);
});

test('no compression speed where the records it looks over hold a gap or a reset of the car', () => {
  // a gap of 0.2 s after 11 s; from 12.5 s on the car put 10 m to the side (every contact point), as a reset puts it
  const run = edited(cols => {
    for (let i = 0; i < cols.n; i++) {
      if (cols.t[i] >= 11) cols.t[i] += 0.2;
      if (cols.t[i] >= 12.7) for (let k = 0; k < 4; k++) cols.tyreContactPoint[(i * 4 + k) * 3] += 10;
    }
  });
  const V = values(run, 'suspension.compressionSpeed'), T = run.cols.t;
  const gap = T.findIndex(x => x >= 11.2), reset = T.findIndex(x => x >= 12.7);
  for (const j of [gap - 2, gap - 1, gap, gap + 1]) assert.ok(Number.isNaN(V[j * 4]), `record ${j - gap} from the gap`);
  for (const j of [reset - 2, reset + 1]) assert.ok(Number.isNaN(V[j * 4]), `record ${j - reset} from the reset`);
  for (const j of [gap - 3, gap + 2, reset - 3, reset + 2]) assert.ok(!Number.isNaN(V[j * 4]), `record ${j} has a value`);
});

test('suspension.fastDamping is the compression speed against the knee, where the damper moves with the spring', () => {
  const run = edited(ramp), fast = values(run, 'suspension.fastDamping');
  // the Stratos's front knee is 0.1 m/s both ways: 0.05 is slow, 0.3 fast
  assert.equal(fast[at(run, 9.15) * 4], 0);
  assert.equal(fast[at(run, 9.325) * 4], 100);
  assert.equal(fast[at(run, 10) * 4], 0);
  // the Mini's dampers do not move with its springs: not known; the Alfa GTA's front does not, its rear does
  assert.throws(() => values(open(madeRun({ slug: 'mini-cooper-s-1964' })), 'suspension.fastDamping'), e => e.code === 'not-known' && /dampers do not move/.test(e.message));
  const alfa = open(madeRun({ slug: 'alfa-romeo-gta-1300-junior-1972' })), A = values(alfa, 'suspension.fastDamping'), i = at(alfa, 10);
  assert.ok(Number.isNaN(A[i * 4]) && Number.isNaN(A[i * 4 + 1]), 'front: no value');
  assert.equal(A[i * 4 + 2], 0, 'rear');
});

test('suspension.fastDamping: on a car with Bump Transition and Rebound Transition the knee is the setup\'s setting, not the car data\'s', () => {
  const slug = 'lancia-delta-integrale-evoluzione-1992', base = carData[slug].data.setups[0];
  /** The Delta on a setup whose four knees are `knee` (m/s), its front left compressing at 0.15 m/s, then extending at 0.15 m/s. */
  const on = knee => {
    const values = { ...base.values };
    for (const a of ['Front', 'Rear']) for (const k of ['BumpTransition', 'ReboundTransition']) values[`Dampers.${a}.${k}`] = knee;
    const m = madeRun({ slug, setup: { name: `knee ${knee}`, surface: base.surface, values } }), cols = { ...m.cols };
    for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
    const x0 = cols.suspensionTravel[Math.round(9 / 0.003) * 4];
    for (let i = 0; i < cols.n; i++) {
      const t = cols.t[i];
      if (t >= 9 && t < 9.2) cols.suspensionTravel[i * 4] = x0 + 0.15 * (t - 9);
      else if (t >= 9.2 && t < 9.4) cols.suspensionTravel[i * 4] = x0 + 0.03 - 0.15 * (t - 9.2);
    }
    return open({ name: 'knee.acrdrive', bytes: encodeRun({ cols, carModel: m.carModel, track: m.track, started: m.started, setup: m.setup }) });
  };
  const soft = on(0.05), hard = on(0.25);
  for (const [run, want, what] of [[soft, 100, 'a knee of 0.05 m/s: fast'], [hard, 0, 'a knee of 0.25 m/s: slow']]) {
    const F = values(run, 'suspension.fastDamping');
    assert.equal(F[at(run, 9.1) * 4], want, `compressing, ${what}`);
    assert.equal(F[at(run, 9.3) * 4], want, `extending, ${what}`);
  }
  assert.match(measurement('suspension.fastDamping').text, /Bump Transition or Rebound Transition where the car has that setting, else the car's data's/);
});

test('the dampers that move with their springs, by the one rule on the geometry', () => {
  const pass = [];
  for (const [slug, e] of Object.entries(carData)) {
    const run = open(madeRun({ slug })), { front, rear } = run.given.setup;
    const ax = run.given.axles;
    pass.push(`${slug} ${damperWithSpring(ax.front, front) ? 'F' : '-'}${damperWithSpring(ax.rear, rear) ? 'R' : '-'}`);
  }
  const not = pass.filter(p => !p.endsWith('FR'));
  assert.deepEqual(not, ['alfa-romeo-gta-1300-junior-1972 -R', 'alpine-a110-1-8-1973 --', 'lancia-fulvia-coupe-hf-1970 --', 'mini-cooper-s-1964 --']);
});

test('suspension.wheelRate is the page\'s wheel rate at the wheel\'s travel, in kN/m', () => {
  const run = open(made), W = values(run, 'suspension.wheelRate'), a = run.given.axles.front, s = run.given.setup.front;
  // a moment from 10 s on where the front left wheel touches no stop
  const on = values(run, 'suspension.onBumpStop'), droop = values(run, 'suspension.onDroopStop');
  let i = at(run, 10);
  while (on[i * 4] === 100 || droop[i * 4] === 100) i++;
  const travel = run.replay.travel;
  const profile = stiffnessProfile(a, s, travelEnds(a.stopTravels(), staticTravel(a, s)));
  near(W[i * 4], stiffnessAt(profile, travel[i * 4]) / 1000, 1e-3, 'the page\'s functions');
  // standing: the wheel rate at rest of the page's measures (Axle.measure)
  const M = measuresOf({ car: run.car.game, axles: run.car.axles, values: run.setup.values, compound: run.setup.compound });
  const whole = open(madeRun({ stage: false })); // standing before the start (a run without the stage clock holds it)
  near(values(whole, 'suspension.wheelRate')[at(whole, 1) * 4], M.front.m.wheelRate / 1000, 0.02 * M.front.m.wheelRate / 1000, 'at rest');
});

test('suspension.wheelRate has no value while a bump stop or a droop stop touches: the stops\' rubber is not confirmed', () => {
  const base = open(made), stops = base.given.axles.front.stopTravels();
  const spans = [[9, 9.3, stops.bump + 0.002], [11, 11.3, stops.droop - 0.002]];
  const run = edited(cols => {
    for (const [a, b, t] of spans) for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a && cols.t[i] < b) cols.suspensionTravel[i * 4] = compressionAt(base, 'front', t);
  });
  const W = values(run, 'suspension.wheelRate'), on = values(run, 'suspension.onBumpStop'), droop = values(run, 'suspension.onDroopStop');
  assert.ok(Number.isNaN(W[at(run, 9.1) * 4]), 'on the bump stop');
  assert.ok(Number.isNaN(W[at(run, 11.1) * 4]), 'on the droop stop');
  assert.ok(Number.isFinite(W[at(run, 13) * 4]), 'on neither');
  // one rule: no value exactly where suspension.onBumpStop or onDroopStop is 100
  for (let j = 0; j < W.length; j++) assert.equal(Number.isNaN(W[j]), on[j] === 100 || droop[j] === 100, `wheel-record ${j}`);
  assert.match(measurement('suspension.wheelRate').text, /no value while .*stop touches/);
});

test('the stops\' texts say they compare the travel with where the car\'s data puts the stops', () => {
  for (const id of ['suspension.onBumpStop', 'suspension.bumpStopFull', 'suspension.onDroopStop', 'suspension.toBumpStop', 'suspension.toDroopStop']) {
    const { text } = measurement(id);
    assert.match(text, /car's data/, id);
    assert.match(text, /not confirmed/, id);
    assert.doesNotMatch(text, /no harder/, id);
  }
  assert.match(measurement('suspension.onBumpStop').text, /travel bar reads the wheel's own travel/);
  assert.equal(measurement('suspension.damperSpeed').absent, 'could not be checked');
});

test('the suspension\'s worked-out values need the car\'s model', () => {
  const run = open(madeRun({ driven: 'Tarmac · Balanced', setup: null }));
  assert.throws(() => values(run, 'suspension.wheelTravel'), e => e.code === 'not-known');
  assert.equal(values(run, 'suspension.springCompression').length, run.cols.n * 4);
});

test('suspension.floorClearance is the replay\'s Ride height box, per wheel, with the page\'s numbers, and says it is an approximation', async () => {
  const { rideLabels } = await import('../js/setups/view3d.js');
  for (const slug of ['lancia-stratos', 'mini-cooper-s-1964', 'audi-quattro-gr4-1981', 'peugeot-206-wrc-1999']) {
    const mr = madeRun({ slug }), run = open(mr), F = values(run, 'suspension.floorClearance');
    assert.equal(F.length, run.cols.n * 4);
    const M = measuresOf({ car: run.car.game, axles: run.car.axles, values: run.setup.values, compound: run.setup.compound });
    for (const t of [1, 5, 10, 13, 17.05]) {
      const i = at(run, t), mo = run.replay.at(run.cols.t[i]);
      // the scene as the page's drawMoment builds it with Ride height ticked
      const axles = {}, rideGround = { front: {}, rear: {} };
      for (const w of ['front', 'rear']) {
        const h = M[w].loadedRadius - M[w].m.travel;
        axles[w] = { axle: run.car.axles[w], m: M[w].m, tyre: M[w].tyre, disc: M[w].disc, loadedRadius: M[w].loadedRadius, heights: { 1: h, [-1]: h }, ring: M[w].ring };
      }
      for (const wh of mo.wheels) rideGround[wh.w][wh.side] = wh.ground;
      const labels = rideLabels({ car: run.car.game, axles, pose: mo.pose, rideGround });
      const page = ['front', 'rear'].flatMap(w => [1, -1].map(side => labels.find(l => l.axle === w && l.side === side).text));
      const ours = [0, 1, 2, 3].map(k => { const v = Math.round(F[i * 4 + k]); return `${v < 0 ? '−' : ''}${Math.abs(v)} mm`; });
      assert.deepEqual(ours, page, `${slug} at ${t} s`);
    }
  }
  const m = measurement('suspension.floorClearance');
  assert.deepEqual([m.per, m.unit, m.decimals, m.needs], ['wheel', 'mm', 0, ['model']]);
  assert.equal(m.absent, undefined);
  assert.match(m.text, /^An approximation of the floor's height/);
  assert.match(m.text, /measured over the straight line between the points where that axle's two tyres touch the ground/);
  assert.match(m.text, /a value below 0 does not prove that the floor touched it/);
  assert.match(m.text, /No value while fewer than two tyres carry load\.$/);
  // in the jump no tyre carries load: no value
  const air = open(madeRun()), A = values(air, 'suspension.floorClearance'), j = at(air, 14.7);
  assert.ok([0, 1, 2, 3].every(k => Number.isNaN(A[j * 4 + k])), 'no value in the air');
  assert.equal(m.sign, 'negative with the floor under the ground');
});
