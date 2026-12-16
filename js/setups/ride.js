// The ride heights of the 3D view (view3d.js), moved here unchanged (Task 9 fix 1) so that the analysis gives the same
// numbers as the replay's Ride height box: the car's layout at rest, the pose's map to the level frame, a floor point's
// height over the ground under the car, and the ride heights of a moment of a recorded run. Pure: no browser.
//
// World: metres, ground at y = 0, x to the car's left, y up, z forward; origin under the centre of gravity.

import { add, scale, sub } from './kinematics.js';

export const RH_OUT = 0.1; // the ride-height marker's distance outboard of the tyre

/** World layout: axle z positions and the body height at each axle. */
export function layout(scene) {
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

/** The pose's map from the car's frame to the level frame: p -> R·p + t, as a new point. */
export function placer(pose) {
  const [[r00, r01, r02], [r10, r11, r12], [r20, r21, r22]] = pose.R, [tx, ty, tz] = pose.t;
  return p => [r00 * p[0] + r01 * p[1] + r02 * p[2] + tx, r10 * p[0] + r11 * p[1] + r12 * p[2] + ty,
    r20 * p[0] + r21 * p[1] + r22 * p[2] + tz];
}

/**
 * Drive round 151: a floor point's ride height over the ground under the car, measured square to that ground, not straight
 * down. P: the floor point in the level frame; ground: scene.rideGround ({ front: { 1: [x, y, z], [-1]: [x, y, z] }, rear:
 * { ... } }, the ground point under each wheel, side 1 the left); which: the axle P belongs to. The ground there: GL and GR,
 * that axle's left and right ground points, a the unit vector from GR to GL; l from the middle of the rear axle's two
 * ground points to the middle of the front axle's; n the unit vector at right angles to both that points up (n[1] > 0):
 * the ground's normal under the car. Q, the point of the line through GR and GL at P's place across: GR + a ((P - GR) . a).
 * -> { height: (P - Q) . n (negative under the ground), n }
 */
export function rideOverGround(P, ground, which) {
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

/**
 * Drive round 151: the ride heights of a moment of a recorded run (scene.pose and scene.rideGround). For each axle and each
 * side, as at rest (rideLabels): the floor points are that side's lanes and the middle lane (car.rideLanes[axle]), each at
 * [l.x, l.y + bodyAt(l.x), z0] in the car's frame at rest (bodyAt from axles[w].heights, as at rest), placed by the pose;
 * without rideLanes the wheel's own point, car.rideRef over its height. The side's height is the least of its points' over
 * the ground (rideOverGround). Its marker, in the level frame: from `top`, outboard of the tyre at that floor point's height
 * in the car's frame ([side (half + tyre width / 2 + RH_OUT), yFloor, z0], placed), along -n by the height to `bottom`; the
 * tick from `top` in towards the body to `tick`; the label `at` the line's middle.
 * -> [{ axle, side, height, top, bottom, tick, at }]
 */
export function posedRide(scene) {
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
