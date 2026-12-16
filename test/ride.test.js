// Task 9 fix 1: the 3D view's ride heights moved, unchanged, from view3d.js to ride.js, so that the analysis gives the
// numbers of the replay's Ride height box (suspension.floorClearance). Below is a frozen copy of the code as it was in
// view3d.js before the move; on several cars and moments of made-up runs the moved code gives exactly what it gave, and
// the view's labels and markers are the moved code's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { measuresOf } from '../js/setups/given.js';
import { add, scale, sub } from '../js/setups/kinematics.js';
import * as ride from '../js/setups/ride.js';
import { buildScene, rideLabels, layout as viewLayout, rideOverGround as viewRideOverGround } from '../js/setups/view3d.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';

// ---- the code as it was in view3d.js before the move (frozen; do not edit)
const RH_OUT = 0.1;
function layout(scene) {
  const { car, axles } = scene;
  const wb = car.wheelbase;
  const zf = wb * (1 - car.frontWeight), zr = -wb * car.frontWeight;
  // the wheel centre sits at the tyre's loaded radius: its radius less its squash
  const yf = (axles.front.loadedRadius ?? axles.front.tyre.radius) - axles.front.m.travel;
  const yr = (axles.rear.loadedRadius ?? axles.rear.tyre.radius) - axles.rear.m.travel;
  // the body is rigid: its frame height varies linearly from the rear axle to the front
  const bodyY = z => yr + (yf - yr) * (z - zr) / (zf - zr);
  return { zf, zr, bodyY };
}

function placer(pose) {
  const [[r00, r01, r02], [r10, r11, r12], [r20, r21, r22]] = pose.R, [tx, ty, tz] = pose.t;
  return p => [r00 * p[0] + r01 * p[1] + r02 * p[2] + tx, r10 * p[0] + r11 * p[1] + r12 * p[2] + ty,
    r20 * p[0] + r21 * p[1] + r22 * p[2] + tz];
}

function rideOverGround(P, ground, which) {
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const unitOf = p => { const m = Math.hypot(...p); return p.map(x => x / m); };
  const middle = w => [0, 1, 2].map(k => (ground[w][1][k] + ground[w][-1][k]) / 2);
  const GL = ground[which][1], GR = ground[which][-1];
  const a = unitOf(sub(GL, GR)), l = sub(middle('front'), middle('rear'));
  let n = unitOf([a[1] * l[2] - a[2] * l[1], a[2] * l[0] - a[0] * l[2], a[0] * l[1] - a[1] * l[0]]);
  if (n[1] < 0) n = n.map(x => -x);
  const Q = add(GR, scale(a, dot(sub(P, GR), a)));
  return { height: dot(sub(P, Q), n), n };
}

function posedRide(scene) {
  const L = layout(scene), place = placer(scene.pose), out = [];
  for (const which of ['front', 'rear']) {
    const z0 = which === 'front' ? L.zf : L.zr;
    const half = scene.car.track[which] / 2;
    const ax = scene.axles[which];
    const bodyAt = x => (ax.heights ? ax.heights[-1] + (ax.heights[1] - ax.heights[-1]) * (x + half) / (2 * half) : L.bodyY(z0));
    const lanes = scene.car.rideLanes?.[which];
    for (const side of [1, -1]) {
      const own = lanes?.filter(l => l.x === 0 || Math.sign(l.x) === side);
      const pts = own?.length ? own.map(l => [l.x, l.y + bodyAt(l.x), z0])
        : [[side * half, (ax.heights?.[side] ?? L.bodyY(z0)) + scene.car.rideRef[which], z0]];
      let low = null;
      for (const p of pts) {
        const r = rideOverGround(place(p), scene.rideGround, which);
        if (!low || r.height < low.height) low = { ...r, y: p[1] };
      }
      const xo = side * (half + ax.tyre.width / 2 + RH_OUT);
      const top = place([xo, low.y, z0]), bottom = sub(top, scale(low.n, low.height));
      out.push({ axle: which, side, height: low.height, top, bottom, tick: place([xo - side * 0.06, low.y, z0]),
        at: [0, 1, 2].map(k => (top[k] + bottom[k]) / 2) });
    }
  }
  return out;
}
// ---- end of the frozen copy

const carData = allCarData();
const CARS = ['lancia-stratos', 'mini-cooper-s-1964', 'audi-quattro-gr4-1981', 'alfa-romeo-gta-1300-junior-1972', 'peugeot-206-wrc-1999',
  'lancia-fulvia-coupe-hf-1970'];
const TIMES = [1, 5, 10, 13, 17.05, 20];

/** The scene of the moment `t` of a made-up run of `slug`, as the page's drawMoment builds it with Ride height ticked. */
function sceneAt(slug, t) {
  const made = madeRun({ slug }), run = openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
  const M = measuresOf({ car: run.car.game, axles: run.car.axles, values: run.setup.values, compound: run.setup.compound });
  const mo = run.replay.at(t), axles = {}, rideGround = { front: {}, rear: {} };
  for (const w of ['front', 'rear']) {
    const h = M[w].loadedRadius - M[w].m.travel;
    axles[w] = { axle: run.car.axles[w], m: M[w].m, tyre: M[w].tyre, disc: M[w].disc, loadedRadius: M[w].loadedRadius, heights: { 1: h, [-1]: h }, ring: M[w].ring };
  }
  for (const wh of mo.wheels) rideGround[wh.w][wh.side] = wh.ground;
  return { car: run.car.game, axles, pose: mo.pose, rideGround };
}

test('task 9 fix 1: ride.js gives what view3d.js gave before the move, on six cars and six moments each', () => {
  for (const slug of CARS) for (const t of TIMES) {
    const scene = sceneAt(slug, t);
    assert.deepEqual(ride.posedRide(scene), posedRide(scene), `${slug} at ${t} s`);
    assert.deepEqual(ride.layout(scene).bodyY(0.3), layout(scene).bodyY(0.3), `${slug}: layout`);
    assert.deepEqual(ride.placer(scene.pose)([0.1, 0.2, 0.3]), placer(scene.pose)([0.1, 0.2, 0.3]), `${slug}: placer`);
  }
  assert.equal(ride.RH_OUT, RH_OUT);
  // the view still offers the two it exported, and they are the moved ones
  assert.equal(viewLayout, ride.layout);
  assert.equal(viewRideOverGround, ride.rideOverGround);
});

test('task 9 fix 1: the view\'s ride-height labels and markers are the moved code\'s', () => {
  for (const slug of CARS) for (const t of TIMES) {
    const scene = sceneAt(slug, t), old = posedRide(scene);
    const mm = y => { const v = Math.round(y * 1000); return `${v < 0 ? '−' : ''}${Math.abs(v)} mm`; };
    assert.deepEqual(rideLabels(scene), old.map(r => ({ axle: r.axle, side: r.side, at: r.at, text: mm(r.height), grounded: false })), `${slug} at ${t} s`);
    const marks = buildScene(scene).filter(s => s.kind === 'mark').map(s => [s.a, s.b]);
    assert.deepEqual(marks, old.flatMap(r => [[r.top, r.bottom], [r.top, r.tick]]), `${slug} at ${t} s: markers`);
  }
});
