// The hits on the body (js/setups/hits.js): on made-up runs whose tyres' forces hold the car exactly (no push), with a
// push from outside added where a test asks for one. A record every 3 ms, the car at about 70 km/h, swaying a little
// in every direction so the fit has something to fit; its axes from heading, pitch and roll, the contact normals along
// its up axis and the contact headings against its forward axis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowHitAt, ARROW_MIN_S, bodyHits, carAxes, forcePush, fullStep, hitsFromForces, BEFORE_KMH, FULL_STEP_S, JOIN_GAP_S,
  LEAST_CHANGE, PEAK_SHARE, STEADY } from '../js/setups/hits.js';
import { bodyPush, hitMarks, HIT_PAD_S, leastSquares, median, PUSH_FIT_MISS, PUSH_FIT_ROUNDS, snapToMark, runDistances } from '../js/setups/telemetry.js';

const G = 9.81, MASS = 1100, STEP = 0.003;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} not within ${tol} of ${b}`);

/**
 * A made-up run of n records. opts: heading(t), pitch(t), roll(t) (rad); push(t) -> [left, up, forwards] (N, in the car's
 * axes) from outside; air(t): no wheel loaded (the car falls, the tyres hold nothing); placed: [t, metres] the car put
 * that far away from that time on; step (s); tyres false: no fx, fy; bump(t): an extra force up through the tyres (N),
 * with the car moving up with it (a landing, a bump stop).
 */
function run(opts = {}) {
  const { n = 6000, step = STEP, heading = t => 0.2 * Math.sin(0.3 * t), pitch = t => 0.02 * Math.sin(1.1 * t),
    roll = t => 0.03 * Math.sin(0.8 * t), push = () => [0, 0, 0], air = () => false, placed = null, tyres = true, bump = () => 0 } = opts;
  const cols = { n, t: new Float64Array(n), speedKmh: new Float32Array(n), velocity: new Float32Array(n * 3), accG: new Float32Array(n * 3),
    wheelLoad: new Float32Array(n * 4), tyreContactNormal: new Float32Array(n * 12), tyreContactHeading: new Float32Array(n * 12),
    tyreContactPoint: new Float32Array(n * 12), suspensionTravel: new Float32Array(n * 4), heading: new Float32Array(n),
    pitch: new Float32Array(n), roll: new Float32Array(n) };
  if (tyres) { cols.fx = new Float32Array(n * 4); cols.fy = new Float32Array(n * 4); }
  let v = [0, 0, 19.5], pos = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = i * step;
    cols.t[i] = t;
    cols.heading[i] = heading(t); cols.pitch[i] = pitch(t); cols.roll[i] = roll(t);
    const A = carAxes(cols, i);
    // the tyres' force: the car's mass times a swaying acceleration in its axes, plus its weight
    const want = [1.5 * Math.sin(0.9 * t), 0.8 * Math.sin(2.3 * t), 1.2 * Math.sin(0.5 * t) + 0.4 * Math.sin(1.7 * t)];
    const inAir = air(t);
    const tyreW = inAir ? [0, 0, 0] : [0, 1, 2].map(k => MASS * (want[0] * A.L[k] + want[1] * A.U[k] + want[2] * A.F[k]) + (k === 1 ? MASS * G : 0)
      + bump(t) * A.U[k]);
    const p = push(t), pushW = [0, 1, 2].map(k => p[0] * A.L[k] + p[1] * A.U[k] + p[2] * A.F[k]);
    if (i > 0) {
      const a = [0, 1, 2].map(k => (tyreW[k] + pushW[k]) / MASS - (k === 1 ? G : 0));
      v = v.map((x, k) => x + a[k] * step);
      pos = pos.map((x, k) => x + v[k] * step);
    }
    cols.velocity.set(v, i * 3);
    cols.speedKmh[i] = Math.hypot(...v) * 3.6;
    const inCar = f => [A.L, A.U, A.F].map(e => f[0] * e[0] + f[1] * e[1] + f[2] * e[2]), local = inCar(tyreW);
    // accG: the car's whole acceleration less gravity, in g, in its axes (the push's part too)
    const all = inCar(tyreW.map((x, k) => x + pushW[k]));
    cols.accG.set([all[0] / MASS / G, all[1] / MASS / G - 1, all[2] / MASS / G], i * 3);
    const shift = placed && t >= placed[0] ? placed[1] : 0;
    for (let w = 0; w < 4; w++) {
      const j = i * 4 + w;
      cols.wheelLoad[j] = inAir ? 0 : local[1] / 4;
      if (tyres) { cols.fx[j] = inAir ? 0 : local[2] / 4; cols.fy[j] = inAir ? 0 : local[0] / 4; }
      cols.tyreContactNormal.set(A.U, j * 3);
      cols.tyreContactHeading.set(A.F.map(x => -x), j * 3);
      const side = w % 2 ? -0.75 : 0.75, along = w < 2 ? 1.2 : -1.2;
      cols.tyreContactPoint.set([pos[0] + side * A.L[0] + along * A.F[0] + shift, 0, pos[2] + side * A.L[2] + along * A.F[2]], j * 3);
      // the springs move on their own, so the fit's spring parts are not the same as its other parts
      cols.suspensionTravel[j] = 0.05 + 0.01 * Math.sin((w < 2 ? 3.1 : 4.3) * t + w);
    }
  }
  return cols;
}

/** A push of `size` N from `from` ([left, up, forwards], the side it came from) between t0 and t0 + s. */
const pushFrom = (from, size, t0 = 9, s = 0.03) => t => (t > t0 - 1e-9 && t < t0 + s - 1e-9 ? from.map(x => -x * size) : [0, 0, 0]);
const CLEAR = 3 * MASS * G; // three times the weight: a clear hit

test('a run with the tyres\' forces, recorded with the full step, takes the rule with direction; others the push up alone', () => {
  assert.equal(fullStep(run({ n: 400 })), true);
  assert.equal(fullStep(run({ n: 400, tyres: false })), false, 'no fx, fy');
  assert.equal(fullStep(run({ n: 400, step: 2 * STEP })), false, 'every second record');
  assert.equal(fullStep(run({ n: 400, step: FULL_STEP_S })), true, 'a median step of 4.5 ms still counts');
  assert.equal(fullStep({ n: 0 }), false);
});

test('no push: the fit finds the mass, no hit', () => {
  const c = run(), P = forcePush(c);
  near(P.mass, MASS, 1, 'mass');
  for (let i = 1; i < c.n - 1; i++) assert.ok(Math.hypot(P.push[i * 3], P.push[i * 3 + 1], P.push[i * 3 + 2]) < 1, `no push at ${i}`);
  assert.deepEqual(bodyHits(c), []);
});

test('a push from each side, the front, the rear and from below: its direction, size and times', () => {
  const size = CLEAR, cases = [
    [[1, 0, 0], 90, 0], [[-1, 0, 0], -90, 0], [[0, 0, 1], 0, 0], [[0, 0, -1], 180, 0], [[0, -1, 0], null, 90],
    [[Math.SQRT1_2, 0, Math.SQRT1_2], 45, 0],
  ];
  for (const [from, angle, up] of cases) {
    const c = run({ push: pushFrom(from, size) }), hits = bodyHits(c);
    assert.equal(hits.length, 1, `one hit from ${from}`);
    const h = hits[0], T = c.t;
    assert.equal(h.kind, 'hit');
    assert.equal(h.wheel, -1);
    near(h.start, 9, 1e-6, 'start');
    near(T[h.first], 9, 1e-6, 'first record');
    near(T[h.last], 9.027, 1e-6, 'last record');
    near(h.from, T[h.first] - HIT_PAD_S, 1e-9, 'from, padded as today');
    near(h.to, T[h.last] + HIT_PAD_S, 1e-9, 'to, padded as today');
    near(h.duration, 0.03, 1e-6, 'from the record before the first to the last');
    near(h.impulse, size * 0.03, size * 0.03 * 0.01, 'impulse');
    near(h.speedChange, size * 0.03 / MASS, 0.01, 'speed change');
    near(h.meanForce, size, size * 0.01, 'mean force');
    near(h.peakForce, size, size * 0.01, 'peak force');
    assert.equal(h.peak, h.peakForce, 'peak: the largest push in any direction');
    near(h.speedBefore, c.speedKmh[h.first - 1], 1e-9, 'speed before');
    near(h.steady, 1, 1e-3, 'steady');
    near(Math.hypot(...h.direction.unit), 1, 1e-9, 'a unit vector');
    from.forEach((x, k) => near(h.direction.unit[k], x, 0.01, `towards the side it came from, ${k}`));
    if (angle !== null) near(Math.abs(((h.direction.angle - angle + 540) % 360) - 180), 0, 0.5, 'angle from above');
    near(h.direction.up, up, 0.5, 'up');
  }
});

test('a push in a slide: the direction is in the car\'s axes, not along its path; also with the car pitched and rolled', () => {
  const c = run({ heading: t => 0.6 + 0.3 * Math.sin(0.4 * t), pitch: t => 0.05, roll: t => -0.08, push: pushFrom([1, 0, 0], CLEAR) });
  const [h] = bodyHits(c);
  near(h.direction.angle, 90, 0.5, 'from the left of the car');
  near(h.direction.up, 0, 0.5, 'level in the car\'s axes');
});

test('in the air: no hit from the fall; a push from the side in the air is a hit', () => {
  const air = t => t > 8.5 && t < 9.2;
  assert.deepEqual(bodyHits(run({ air })), [], 'falling with no wheel loaded is no hit');
  const [h, more] = bodyHits(run({ air, push: pushFrom([-1, 0, 0], CLEAR) }));
  assert.equal(more, undefined);
  near(h.direction.angle, -90, 0.5, 'from the right, in the air');
});

test('a landing and a bump stop are in the tyres\' loads: no hit', () => {
  // the loads jump by 4 times the weight for 60 ms, and the car moves up with them
  assert.deepEqual(bodyHits(run({ bump: t => (t > 9 && t < 9.06 ? 4 * MASS * G : 0) })), [], 'landing');
  // a short hard knock of the bump stop: 10 times the weight for 9 ms
  assert.deepEqual(bodyHits(run({ bump: t => (t > 9 && t < 9.009 ? 10 * MASS * G : 0) })), [], 'bump stop');
});

test('a car put somewhere else by the game in the hit is no hit; at a standstill before it neither', () => {
  assert.equal(bodyHits(run({ push: pushFrom([1, 0, 0], CLEAR) })).length, 1);
  assert.deepEqual(bodyHits(run({ push: pushFrom([1, 0, 0], CLEAR), placed: [9.012, 25] })), [], 'placed 25 m away');
  // a hit starts only where the car did more than BEFORE_KMH in the record before: the made-up car never stands, so
  // hitsFromForces is handed a run whose speed is that before the push
  const c = run({ push: pushFrom([1, 0, 0], CLEAR) }), slow = { ...c, speedKmh: c.speedKmh.map(v => Math.min(v, BEFORE_KMH)) };
  assert.deepEqual(hitsFromForces(slow, forcePush(c)), []);
});

test('the limits: the largest push under half the weight, or a speed change under 0.05 m/s, is no hit', () => {
  const W = MASS * G;
  assert.equal(bodyHits(run({ push: pushFrom([1, 0, 0], 0.55 * W, 9, 0.12) })).length, 1, '0.55 of the weight for 120 ms');
  assert.deepEqual(bodyHits(run({ push: pushFrom([1, 0, 0], 0.45 * W, 9, 0.12) })), [], 'under PEAK_SHARE');
  assert.equal(PEAK_SHARE, 0.5);
  // 2 weights for 6 ms: 0.12 m/s; 1.4 weights for 3 ms: 0.04 m/s
  assert.equal(bodyHits(run({ push: pushFrom([1, 0, 0], 2 * W, 9, 0.006) })).length, 1, '0.12 m/s');
  assert.deepEqual(bodyHits(run({ push: pushFrom([1, 0, 0], 1.4 * W, 9, 0.003) })), [], '0.04 m/s: under LEAST_CHANGE');
  assert.equal(LEAST_CHANGE, 0.05);
});

test('two pushes from different sides joined into one hit: its size, but no direction', () => {
  const W = MASS * G, two = t => (t > 9 - 1e-9 && t < 9.03 - 1e-9 ? [-3 * W, 0, 0] : t > 9.045 - 1e-9 && t < 9.075 - 1e-9 ? [0, 0, -3 * W] : [0, 0, 0]);
  const hits = bodyHits(run({ push: two }));
  assert.equal(hits.length, 1, 'joined: 15 ms apart, at most JOIN_GAP_S');
  assert.ok(JOIN_GAP_S >= 0.015);
  const [h] = hits;
  near(h.steady, Math.SQRT1_2, 0.01, 'the impulse is the sum of two at right angles');
  assert.ok(h.steady < STEADY);
  assert.equal(h.direction, null);
  near(h.impulse, Math.SQRT2 * 3 * W * 0.03, 30, 'the impulse of both');
  // further apart: two hits, each with its direction
  const apart = t => (t > 9 - 1e-9 && t < 9.03 - 1e-9 ? [-3 * W, 0, 0] : t > 9.2 - 1e-9 && t < 9.23 - 1e-9 ? [0, 0, -3 * W] : [0, 0, 0]);
  assert.deepEqual(bodyHits(run({ push: apart })).map(x => Math.round(x.direction.angle)), [90, 0]);
});

test('a run without fx, fy, or every second record: the push up alone (bodyPush, hitMarks), with no direction', () => {
  for (const c of [run({ tyres: false, push: pushFrom([0, -1, 0], CLEAR) }), run({ step: 2 * STEP, n: 3000, push: pushFrom([0, -1, 0], CLEAR, 9, 0.06) })]) {
    const hits = bodyHits(c);
    assert.deepEqual(hits, hitMarks(c, bodyPush(c)));
    assert.equal(hits.length, 1, 'the push up is seen');
    assert.deepEqual(Object.keys(hits[0]), ['kind', 'wheel', 'from', 'to', 'peak']);
  }
});

test('worked out once per columns object', () => {
  const c = run({ push: pushFrom([1, 0, 0], CLEAR) });
  assert.equal(bodyHits(c), bodyHits(c));
  assert.notEqual(bodyHits({ ...c }), bodyHits(c), 'other columns: worked out for them');
});

test('arrowHitAt: the newest hit with a direction, from its mark\'s start for ARROW_MIN_S or the mark\'s length, by the time alone', () => {
  const dir = { unit: [1, 0, 0], angle: 90, up: 0 };
  const a = { from: 10, to: 10.05, direction: dir }, b = { from: 10.2, to: 10.7, direction: dir }, c = { from: 12, to: 12.02, direction: null };
  const hits = [a, b, c, { kind: 'hit', from: 11, to: 11.1, peak: 5000 }];
  assert.equal(ARROW_MIN_S, 0.3);
  assert.equal(arrowHitAt(hits, 9.99), null, 'before the first');
  assert.equal(arrowHitAt(hits, 10), a, 'at its mark\'s start');
  assert.equal(arrowHitAt(hits, 10.19), a, 'shorter than 0.3 s: shown 0.3 s');
  assert.equal(arrowHitAt(hits, 10.2), b, 'a newer hit takes its place at once');
  assert.equal(arrowHitAt(hits, 10.69), b, 'longer than 0.3 s: its mark\'s length');
  assert.equal(arrowHitAt(hits, 10.7), null, 'over');
  assert.equal(arrowHitAt(hits, 11.05), null, 'a hit of the push up alone has no arrow');
  assert.equal(arrowHitAt(hits, 12.1), null, 'the newest hit has no direction: none, not the one before');
  assert.equal(arrowHitAt([], 10), null);
  assert.equal(arrowHitAt(null, 10), null);
  // the same backwards as forwards: it depends on the time alone
  const times = [10.6, 10.3, 10.1, 9.9];
  assert.deepEqual(times.map(t => arrowHitAt(hits, t)), [b, b, a, null]);
});

test('a press or a drag on a hit\'s mark lands 3 m before it (task 48), before its arrow; the arrow shows from the mark\'s start; on a mark without a direction, none (not the hit before\'s)', () => {
  // three hits 0.2 s apart, the middle one of several pushes
  const W = MASS * G, three = t => (t > 9 - 1e-9 && t < 9.03 - 1e-9 ? [-3 * W, 0, 0]
    : t > 9.2 - 1e-9 && t < 9.215 - 1e-9 ? [-3 * W, 0, 0] : t > 9.23 - 1e-9 && t < 9.245 - 1e-9 ? [0, 0, -3 * W]
      : t > 9.4 - 1e-9 && t < 9.43 - 1e-9 ? [0, 0, 3 * W] : [0, 0, 0]);
  const cols = run({ push: three }), hits = bodyHits(cols), D = runDistances(cols);
  assert.deepEqual(hits.map(h => h.direction === null), [false, true, false]);
  const perPx = 0.01; // the timeline's seconds per pixel
  const at = x => { let i = 0; while (cols.t[i + 1] <= x) i++; return D[i] + (D[i + 1] - D[i]) * (x - cols.t[i]) / (cols.t[i + 1] - cols.t[i]); };
  for (const h of hits) {
    for (const x of [h.from + 0.001, h.start, (h.from + h.to) / 2]) {
      const time = snapToMark(x, hits, ['hit'], perPx, cols, D);
      assert.ok(Math.abs(at(h.from) - at(time) - 3) < 1e-6, `the press lands 3 m before the mark's start: ${at(h.from) - at(time)} m`);
      assert.notEqual(arrowHitAt(hits, time), h, 'its arrow is not shown yet');
    }
    // played on to the mark's start: its arrow, at once
    assert.equal(arrowHitAt(hits, h.from), h.direction ? h : null);
  }
});

test('bodyPush\'s fit is robust: a crash\'s records do not bend it', () => {
  assert.equal(PUSH_FIT_ROUNDS, 5);
  assert.equal(PUSH_FIT_MISS, 6);
  // the loads follow the vertical g, but over 20 records the loads say nothing of a great push up (a crash): a single fit
  // would take less weight for them; the robust one keeps the weight of the other records
  const n = 20000, W = 11000, cols = { n, t: new Float64Array(n), suspensionTravel: new Float32Array(n * 4), wheelLoad: new Float32Array(n * 4),
    accG: new Float32Array(n * 3), speedKmh: new Float32Array(n).fill(60) };
  for (let i = 0; i < n; i++) {
    cols.t[i] = i * STEP;
    const g = 0.3 * Math.sin(i / 50), crash = i >= 10000 && i < 10020 ? 3 : 0;
    cols.accG[i * 3 + 1] = g + crash;
    for (let w = 0; w < 4; w++) { cols.wheelLoad[i * 4 + w] = W / 4 * (1 + g); cols.suspensionTravel[i * 4 + w] = 0.05 + 0.002 * Math.sin(i / (7 + w)); }
  }
  const fit = bodyPush(cols);
  near(fit.weight, W, W * 0.001, 'the weight');
  near(fit.push[10010], 3 * W, W * 0.01, 'the crash\'s push');
  near(fit.push[5000], 0, 1, 'none elsewhere');
});

test('leastSquares and median', () => {
  assert.deepEqual(leastSquares([[1, 0], [0, 1], [1, 1]], [1, 2, 3]).map(x => Math.round(x * 1e9) / 1e9), [1, 2]);
  assert.equal(leastSquares([], []), null);
  assert.equal(leastSquares([[1, 1], [2, 2]], [1, 2]), null, 'no single answer');
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2, 'the lower middle one');
  assert.ok(Number.isNaN(median([])));
});

test('hits.js says what 0.90 steady is: a choice, about 26 degrees between the pushes and their mean', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../js/setups/hits.js', import.meta.url), 'utf8');
  assert.equal(STEADY, 0.9);
  assert.match(src, /It is a choice made on the recorded runs, not a tested limit: at 0\.90 the pushes are on average about 26 degrees\n\/\/ off their mean\./);
});

test('hitForceText: the hit\'s force as the panel\'s loads write it, kg or kN, no more than 3 significant digits', async () => {
  const { hitForceText } = await import('../js/setups/hits.js');
  assert.equal(hitForceText(57500, false), '5860 kg', '57500 N weighs 5861 kg');
  assert.equal(hitForceText(57500, true), '57.5 kN');
  assert.equal(hitForceText(157300, true), '157 kN');
  assert.equal(hitForceText(5863, true), '5.86 kN');
  assert.equal(hitForceText(4840, true), '4.84 kN');
  assert.equal(hitForceText(483, true), '0.48 kN', 'at most two decimals, as the panel');
  assert.equal(hitForceText(483, false), '49 kg', 'whole kg, as the panel');
  assert.equal(hitForceText(1234567, false), '126000 kg');
});
