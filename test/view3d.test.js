// The Setups tab's 3D view (js/setups/view3d.js) drawing a moment of a recorded run: a rigid pose
// for the whole car, steered front hubs and the ground under the wheels. buildScene is pure; the
// scene here is the Stratos at rest on its default tarmac setup, built the way the page builds it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Axle, bodyFloor, floorLanes, rideLanes, rideRefOfLanes } from '../js/setups/derived.js';
import { Corner, rotation } from '../js/setups/kinematics.js';
import * as view3d from '../js/setups/view3d.js';
import { View3D, buildScene, crewSegs, layout, rideLabels, travelLabel, accelLabel,
  ORBIT_KEYS, KEY_TURN, KEY_ZOOM, KEY_TAP_TURN, KEY_TAP_ZOOM, orbitKeys, PART_ICONS, partIcons, backdropColour } from '../js/setups/view3d.js';

const json = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

/** The Stratos as the page shows it at rest (useGame and compute in page.js). */
function stratosScene() { return carScene('lancia-stratos'); }
/**
 * A car as the page shows it at rest on its default tarmac setup, the setup's values changed by `values` (drive round
 * 149: the Stratos's own scene, for any car of the site).
 */
function carScene(slug, values = {}) {
  const data = json(`setups-data/${slug}.json`);
  const game = json(`setups-data/${slug}.game.json`).car;
  const body = data.body;
  game.floor = bodyFloor(body, game);
  game.floorSlope = game.floor.slope;
  // drive round 129: its five lanes, drawn, and (fix 1) ride height per lane and the least of them, as on every car
  game.floorLanes = floorLanes(body);
  game.rideLanes = rideLanes(body, game);
  game.rideRef = rideRefOfLanes(game.rideLanes);
  game.boxes = body.boxes;
  game.crew = { driverEye: body.driverEye, coDriverEye: body.coDriverEye, fuelTank: body.fuelTank, engine: body.engine, gearbox: body.gearbox,
    floorY: game.floor.y0 };
  const v = { ...data.setups.find(s => s.surface === 'Tarmac').values, ...values };
  const comp = game.compounds[data.defaultCompound.Tarmac];
  const axles = {};
  for (const w of ['front', 'rear']) {
    const W = w[0].toUpperCase() + w.slice(1);
    const axle = new Axle(game, w);
    const given = { ring: v[`Suspensions.${W}.AdjusterRing`], k: v[`Suspensions.${W}.SpringStiffness`], camber: v[`Wheels.${W}.Camber`], toe: v[`Wheels.${W}.Toe`] };
    const tyre = comp[w].tyre;
    const stiffness = tyre.stiffnessDeflated + (tyre.stiffnessPerPsi || 0) * (v[`Wheels.${W}.TyrePressure`] ?? tyre.pressureIdeal ?? 25);
    const loadedRadius = tyre.radius - (axle.load + axle.unsprungMass * 9.81) / stiffness;
    axles[w] = { axle, m: axle.measure(given, loadedRadius), tyre, disc: game.discs[v[`Brakes.${W}.Disc`]] ?? null, loadedRadius };
  }
  return { car: game, axles };
}
const scene = stratosScene();

/**
 * A body-frame point (x, y up from the centre of gravity, z forward) in the view's frame for a scene without a pose
 * or with the identity pose and no press-and-lift angles: x and z as given, y up from the body's own height there.
 */
function bodyAt(sc) {
  const L = layout(sc), b = sc.car.baseY;
  return (x, y, z) => [x, L.bodyY(z) - (b.rear + (b.front - b.rear) * (z - L.zr) / (L.zf - L.zr)) + y, z];
}

const IDENTITY = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };
const apply = (pose, p) => [0, 1, 2].map(r => pose.R[r][0] * p[0] + pose.R[r][1] * p[1] + pose.R[r][2] * p[2] + pose.t[r]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const unit = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
const mul = (R, p) => [0, 1, 2].map(r => R[r][0] * p[0] + R[r][1] * p[1] + R[r][2] * p[2]);
function near(a, b, tol, what) {
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) <= tol, `${what}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}
const samePoints = (got, want, tol, what) => {
  assert.equal(got.length, want.length, `${what}: count`);
  got.forEach((s, i) => { near(s.a, want[i].a, tol, `${what} ${i} a`); near(s.b, want[i].b, tol, `${what} ${i} b`); });
};

/**
 * Each wheel's frame from its outer tyre ring (28 segments from its foremost point, then the inner
 * ring): FL, FR, RL, RR. Its centre, its forward and its up direction.
 */
function wheels(segs) {
  const rings = segs.filter(s => s.kind === 'tyre' && s.width === 1.4);
  assert.equal(rings.length, 8 * 28);
  return [0, 1, 2, 3].map(w => {
    const outer = rings.slice(56 * w, 56 * w + 28), inner = rings.slice(56 * w + 28, 56 * w + 56);
    const co = mid(outer[0].a, outer[14].a), ci = mid(inner[0].a, inner[14].a);
    return { centre: mid(co, ci), fwd: unit(sub(outer[0].a, outer[14].a)), up: unit(sub(outer[7].a, co)), segs: [...outer, ...inner] };
  });
}

/** The steering axis of a front corner in the view's frame at rest: from SteerRefBottom to SteerRefUpper on the hub. */
function steeringAxis(sc, side) {
  const L = layout(sc), ax = sc.axles.front, susp = sc.car.suspension.front;
  const half = sc.car.track.front / 2, yc = L.bodyY(L.zf);
  const W = p => [side * (half - p[0]), yc + p[1], L.zf + p[2]];
  const st = ax.m.state;
  const from = W(Corner.at(st, 'hub', susp.SteerRefBottom)), to = W(Corner.at(st, 'hub', susp.SteerRefUpper));
  return { from, n: unit(sub(to, from)) };
}
/** A point turned by `angle` about the axis (right-handed in the view's frame: x left, y up, z forward). */
const turnAbout = (axis, angle, p) => {
  const R = rotation(axis.n.map(x => x * angle));
  const d = mul(R, sub(p, axis.from));
  return [axis.from[0] + d[0], axis.from[1] + d[1], axis.from[2] + d[2]];
};

// Sampled from the code at commit 4f07302, before the pose, the steering and the ground: the
// Stratos at rest, k = 1; 20 segments at index round(i * (count - 1) / 19): [index, kind, width, a, b]. Drive round 149:
// the five spring segments (150, 450, 525, 825, 1200) are the coil's from its seat at the adjuster ring, at its real
// length (the old helix went from the car end to the hub end), and 750, a ring the bump stop closes on, is in the stops'
// colour, 2.2 wide (was chassis, 1.4), at the same points; the indices are asBefore's (the added segments taken out).
// Drive round 150 changes none of the samples. Drive round 151 changes none of them either, but takes two segments out of
// the list before them: the line of each rear strut joint (the Stratos's rear is a strut), which lay on the damper's
// line and is now drawn as the damper's body and rod (BEFORE's 698 and 1045: the samples after each sit one index lower,
// STRUT_LINKS); the four damper bodies (BEFORE's 60, 409, 756 and 1103, none of them a sample) are now 5 wide (were 2.4).
const BEFORE = {
  count: 1426,
  samples: [[0,"link",1.4,[0.39149998903274535,0.2975080815558775,1.3743400382137299],[0.5915254077384755,0.3111064081237205,1.396860415345377]],[75,"stop",1.3,[0.4483646037467086,0.31382386161987597,1.2640071160842659],[0.4419979810506171,0.308679448590301,1.2585371321719914]],[150,"spring",1.2,[0.43105656367535006,0.33032511818220767,1.3124798857527704],[0.4390462749694555,0.33926135716576084,1.3030462500137536]],[225,"tyre",1.4,[0.8404483483908016,0.00200354738605657,1.347766938688224],[0.839641454313016,0.02388092950242615,1.4103301969112172]],[300,"disc",1.6,[0.6381340410788567,0.37786893125529375,1.3762659528042063],[0.6373667074423615,0.3990705190453168,1.348617070985209]],[375,"stop",1.3,[-0.37152762417008106,0.34816441365157574,1.2818420822777397],[-0.37273270116987073,0.34913756828264264,1.2740575786873198]],[450,"spring",1.2,[-0.4675452017309063,0.23821833658341207,1.3124828658630139],[-0.4571309926438213,0.23228472542695558,1.303047727033869]],[525,"spring",1.2,[-0.3765737492317264,0.35081688009953693,1.251209552795428],[-0.38683566148264653,0.3615893939305489,1.2478433324066451]],[600,"tyre",1.4,[-0.603627112271085,0,1.2159952809132994],[-0.603886213316289,0,1.2818615220733907]],[675,"disc",1.6,[-0.6089053369394467,0.4113796320876536,1.3164146958371798],[-0.6087455562898222,0.4159255221381404,1.2818623276786656]],[750,"stop",2.2,[0.5519007374728954,0.6607766502954442,-0.8749665787575798],[0.5589557430656752,0.6616617073763598,-0.8856078984062451]],[825,"spring",1.2,[0.52845865670826,0.5427928294533215,-0.9287932588542264],[0.5163007955856653,0.5446653835958543,-0.9193589686323311]],[900,"tyre",1.4,[0.8787265657366801,0.3557169977587999,-0.6095826192753926],[0.876648878850767,0.4182458817732807,-0.6314744918975104]],[975,"chassis",1,[0.8745870014534405,0.480282058124912,-0.8981612755037481],[0.8748024490576741,0.47379450824495206,-0.9474663040902032]],[1050,"stop",1.3,[-0.5229371111916358,0.7828938031906701,-0.9214707694313964],[-0.5310590819807063,0.7839126933551701,-0.9160013044385509]],[1125,"stop",1.3,[-0.5620031209633927,0.5811877750035115,-0.8885046664535214],[-0.5565761935843312,0.5805069618643457,-0.8803190359545481]],[1200,"spring",1.2,[-0.5459833016322697,0.6401285604418868,-0.9287931561203168],[-0.5573018775260524,0.6449462182937784,-0.919358862789984]],[1275,"tyre",1.4,[-0.5639003077859521,0.34525631890018654,-0.6095818969789211],[-0.5618226209000391,0.40778520291466736,-0.6314737696010388]],[1350,"disc",1.6,[-0.651321768567149,0.34904537568312854,-1.0137751502392802],[-0.6523909739834335,0.3168654782026016,-1.02711185858464]],[1425,"grid",0.6,[-1.5,0,2.4],[1.5,0,2.4]]],
  // the crew, sampled the same way, 5 (drive round 82: the crew's list
  // ends with the engine's and the gearbox's boxes, 12 edges each, after the samples: 102 + 24). Drive round 111:
  // the figures sit on the floor from the body mesh (bodyFloor), 28.4 mm lower than the collision boxes' bottom
  // was: sample 80 ends at a hip, 0.21529 before
  crew: { count: 126, samples: [[0,[0.34903,0.914781843290403,-0.09269],[0.34141795325112867,0.953050186526912,-0.09269]],[27,[0.24903,0.822374784500008,-0.13095834323650904],[0.24903,0.814781843290403,-0.09269000000000001]],[48,[-0.210761656763491,1.0071697965415316,-0.09269],[-0.24903,1.014781843290403,-0.09269]],[80,[-0.05903,0.6747468956643616,-0.16269],[-0.12903,0.18691200789431422,-0.31269]],[101,[0.3,0.7300026666217672,-0.732],[0.3,0.7302273299320332,-0.28200000000000003]]] },
};

const STRUT_LINKS = [698, 1045]; // drive round 151: BEFORE's indices of the rear strut joints' lines, no longer drawn

/**
 * Drive round 149: the scene's segments with what rounds 149 and 150 added taken out, so that the list lines up with
 * BEFORE's again: per corner, after the spring's coil: the piece of the line that carries the collar (when the ring is
 * over 0), the upper seat (16, grey, chassis 1.6), then 56 more that start with the only segments of kind spring 2 wide
 * that follow something else: the coil's end ring (16), the collar's two rings (16 + 16) and its 8 lines. Round 150:
 * the upper seat is now taken out as the 16 before that mark, not the 16 after the old seat mark, and the mark is spring
 * 2 wide (was spring 1.6 wide), 56 long (was 32). After each stop plate's ring (kind stop, 2.2 wide), its two diameters.
 * Drive round 151: after each damper body (kind chassis, 5 wide), the rod's part above its cap (link, 2 wide).
 */
function asBefore(segs) {
  const out = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.kind === 'link' && s.width === 2 && segs[i - 1]?.kind === 'chassis' && segs[i - 1].width === 5) continue;
    if (s.kind === 'spring' && s.width === 2) {
      out.length -= 16;
      if (out.at(-1).kind === 'chassis' && out.at(-1).width === 1.2) out.pop();
      i += 16 + 16 + 16 + 8 - 1;
      continue;
    }
    out.push(s);
    if (s.kind === 'stop' && s.width === 2.2 && !(segs[i + 1]?.kind === 'stop' && segs[i + 1].width === 2.2)) i += 2;
  }
  return out;
}

test('without the new fields the segments are exactly as before', () => {
  // drive round 149: with the collars, the upper seats and the stop plates' diameters taken out (asBefore); the springs'
  // coils are drawn from their seats at their real length, and the plates in the stops' colour, 2.2 wide
  const segs = asBefore(buildScene(scene));
  // drive round 124: the floor's rectangle (its four edges, indices 1402 to 1405, just before the grid) is now the
  // Stratos's real profile, drawn in the same place in the list; every other segment as before
  // drive round 151: the two rear strut joints' lines (BEFORE's 698 and 1045) are gone, every segment after each one index lower
  const floor = floorOf(scene).length, gone = i => STRUT_LINKS.filter(k => i > k).length;
  const at = i => (i < 1402 ? i : i - 4 + floor) - gone(i);
  assert.equal(segs.length, BEFORE.count - 4 + floor - STRUT_LINKS.length);
  assert.deepEqual(segs.slice(1402 - STRUT_LINKS.length, 1402 - STRUT_LINKS.length + floor), floorOf(scene));
  // drive round 151: the four damper bodies in their places, 5 wide with a core
  for (const s of [60, 409, 756, 1103]) assert.deepEqual([segs[at(s)].kind, segs[at(s)].width, Array.isArray(segs[at(s)].core)], ['chassis', 5, true], `body ${s}`);
  for (const [s, kind, width, a, b] of BEFORE.samples) {
    const i = at(s);
    assert.equal(segs[i].kind, kind, `segment ${s}`);
    assert.equal(segs[i].width, width, `segment ${s}`);
    near(segs[i].a, a, 1e-9, `segment ${s} a`);
    near(segs[i].b, b, 1e-9, `segment ${s} b`);
  }
  for (const [list, want] of [[crewSegs(scene), BEFORE.crew]]) {
    assert.equal(list.length, want.count);
    for (const [i, a, b] of want.samples) { near(list[i].a, a, 1e-9, `${i} a`); near(list[i].b, b, 1e-9, `${i} b`); }
  }
});

test('pose identity moves nothing but drops the grid and ride-height markers', () => {
  const plain = buildScene(scene);
  const posed = buildScene({ ...scene, pose: IDENTITY });
  assert.ok(plain.some(s => s.kind === 'grid') && plain.some(s => s.kind === 'mark'));
  assert.ok(!posed.some(s => s.kind === 'grid' || s.kind === 'mark'));
  const kept = plain.filter(s => s.kind !== 'grid' && s.kind !== 'mark');
  assert.equal(posed.length, kept.length);
  posed.forEach((s, i) => {
    assert.equal(s.kind, kept[i].kind); assert.equal(s.width, kept[i].width);
    // the tyres are no longer flattened at y = 0: the same points, above the ground
    const flat = p => (s.kind === 'tyre' ? [p[0], Math.max(0, p[1]), p[2]] : p);
    near(flat(s.a), kept[i].a, 1e-12, `${i} a`); near(flat(s.b), kept[i].b, 1e-12, `${i} b`);
  });
  samePoints(crewSegs({ ...scene, pose: IDENTITY }), crewSegs(scene), 1e-12, 'crew');
});

test('pose with t = [0, 0.1, 0] lifts every car segment by 0.1', () => {
  const lift = { R: IDENTITY.R, t: [0, 0.1, 0] };
  const up = p => [p[0], p[1] + 0.1, p[2]];
  // with a pose the body's own small press-and-lift angles are not used
  const body = { y: 0.03, p: 0.02, r: -0.01 };
  const at = sc => ({ ...scene, ...sc });
  const want = buildScene(at({ pose: IDENTITY })).map(s => ({ a: up(s.a), b: up(s.b) }));
  samePoints(buildScene(at({ pose: lift, body })), want, 1e-12, 'scene');
  samePoints(crewSegs(at({ pose: lift, body })), crewSegs(at({ pose: IDENTITY })).map(s => ({ a: up(s.a), b: up(s.b) })), 1e-12, 'crew');
});

test('pose rolled 0.2 rad: the left wheel centre is lower than the right by about track × sin 0.2', () => {
  // roll left side down positive: a rotation about z by -0.2
  const c = Math.cos(0.2), s = Math.sin(0.2);
  const roll = { R: [[c, s, 0], [-s, c, 0], [0, 0, 1]], t: [0, 0, 0] };
  const segs = buildScene({ ...scene, pose: roll });
  const [fl, fr, rl, rr] = wheels(segs);
  for (const [left, right, which] of [[fl, fr, 'front'], [rl, rr, 'rear']]) {
    const drop = right.centre[1] - left.centre[1];
    assert.ok(Math.abs(drop - scene.car.track[which] * Math.sin(0.2)) < 0.01, `${which}: ${drop}`);
  }
  // and every car point is the rest point rotated
  samePoints(segs, buildScene({ ...scene, pose: IDENTITY }).map(q => ({ a: apply(roll, q.a), b: apply(roll, q.b) })), 1e-12, 'rolled');
});

test('with a pose a tyre below y = 0 is not flattened', () => {
  // at rest the tyre is squashed: its unloaded radius reaches below the ground
  const low = list => Math.min(...list.filter(s => s.kind === 'tyre').flatMap(s => [s.a[1], s.b[1]]));
  assert.equal(low(buildScene(scene)), 0);
  const squash = scene.axles.front.tyre.radius - scene.axles.front.loadedRadius;
  assert.ok(squash > 0.002);
  assert.ok(low(buildScene({ ...scene, pose: IDENTITY })) < -squash / 2);
});

/** The tyre segments by wheel (FL, FR, RL, RR): each wheel draws 28 + 28 ring segments and 14 across. */
function tyresByWheel(segs) {
  const tyres = segs.filter(s => s.kind === 'tyre');
  assert.equal(tyres.length, 4 * 70);
  return [0, 1, 2, 3].map(w => tyres.slice(70 * w, 70 * w + 70));
}

test('with a pose and a ground height for a wheel, that wheel\'s tyre is flattened at it after the pose has placed it', () => {
  // the pose lifts the car by 0.1; the rear left's ground is 12 mm above the lifted, round tyre's
  // lowest point, so the round tyre reaches below it
  const lift = { R: IDENTITY.R, t: [0, 0.1, 0] };
  const round = buildScene({ ...scene, pose: lift });
  const lowRL = Math.min(...tyresByWheel(round)[2].flatMap(s => [s.a[1], s.b[1]]));
  const h = lowRL + 0.012;
  const flat = buildScene({ ...scene, pose: lift, under: { rear: { 1: h } } });
  assert.equal(flat.length, round.length);
  const [before, after] = [tyresByWheel(round), tyresByWheel(flat)];
  // the rear left: every point raised to h where it was below, and nothing else moved
  const clamp = p => [p[0], Math.max(h, p[1]), p[2]];
  after[2].forEach((s, i) => { near(s.a, clamp(before[2][i].a), 1e-12, `RL ${i} a`); near(s.b, clamp(before[2][i].b), 1e-12, `RL ${i} b`); });
  const ys = after[2].flatMap(s => [s.a[1], s.b[1]]);
  assert.ok(ys.every(y => y >= h - 1e-12), 'no point below the ground');
  assert.ok(new Set(after[2].flatMap(s => [s.a, s.b].filter(p => p[1] === h).map(p => p.join()))).size >= 2, 'flattened: at least two points at the ground');
  // the wheels without a height keep their round tyres
  for (const w of [0, 1, 3]) samePoints(after[w], before[w], 0, `wheel ${w}`);
  // and nothing but the tyre changes
  samePoints(flat.filter(s => s.kind !== 'tyre'), round.filter(s => s.kind !== 'tyre'), 0, 'the rest');
});

test('a wheel in the air (no height, or null) keeps its round tyre with a pose', () => {
  const round = buildScene({ ...scene, pose: IDENTITY });
  const under = { front: { 1: null, [-1]: undefined }, rear: {} };
  samePoints(buildScene({ ...scene, pose: IDENTITY, under }), round, 0, 'no heights');
});

test('without a pose the ground heights change nothing', () => {
  const under = { front: { 1: 0.05, [-1]: 0.05 }, rear: { 1: 0.05, [-1]: 0.05 } };
  samePoints(buildScene({ ...scene, under }), buildScene(scene), 0, 'no pose');
});

test('the ground height under each wheel is documented next to the pose', () => {
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.under/);
});

test('the page hands over the ground height of a loaded wheel and none for a wheel in the air', () => {
  const src = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  const draw = src.slice(src.indexOf('function drawMoment('), src.indexOf('\n}\n', src.indexOf('function drawMoment(')));
  assert.match(draw, /wh\.airborne \? null : wh\.ground\[1\]/);
  assert.match(draw, /view\.set\(\{[^}]*\bunder\b/);
});

test('steer 0.3 rad on the front left turns that wheel\'s forward by 0.3 about the steering axis and leaves the other three alone; the steering rod ends on the turned hub point', () => {
  const before = buildScene({ ...scene, pose: IDENTITY });
  const after = buildScene({ ...scene, pose: IDENTITY, steer: { front: { 1: 0.3, [-1]: 0 } } });
  const w0 = wheels(before), w1 = wheels(after);
  const axis = steeringAxis(scene, 1);
  const R = rotation(axis.n.map(x => x * 0.3));
  near(w1[0].fwd, mul(R, w0[0].fwd), 1e-9, 'forward');
  near(w1[0].up, mul(R, w0[0].up), 1e-9, 'up');
  near(w1[0].centre, turnAbout(axis, 0.3, w0[0].centre), 1e-9, 'centre');
  // positive turns the front of the wheel to the car's left (+x)
  assert.ok(w1[0].fwd[0] - w0[0].fwd[0] > 0.25, 'to the left');
  for (const w of [1, 2, 3]) samePoints(w1[w].segs, w0[w].segs, 0, `wheel ${w}`);
  // the steering rod: its body end stays, its hub end is turned with the hub. The rods in order:
  // front left, front right, and the rear's toe rods
  const rod = list => list.filter(s => s.kind === 'link' && s.width === 1.4);
  const [r0, r1] = [rod(before), rod(after)];
  assert.equal(r1.length, 4);
  near(r1[0].a, r0[0].a, 0, 'rod body end');
  near(r1[0].b, turnAbout(axis, 0.3, r0[0].b), 1e-9, 'rod hub end');
  assert.ok(Math.hypot(...sub(r1[0].b, r0[0].b)) > 0.01);
  samePoints(r1.slice(1), r0.slice(1), 0, 'the other rods');
});

test('steer on the front right also turns its front to the car\'s left', () => {
  const before = wheels(buildScene(scene)), after = wheels(buildScene({ ...scene, steer: { front: { [-1]: 0.3 } } }));
  const axis = steeringAxis(scene, -1);
  assert.ok(axis.n[1] > 0.9);
  near(after[1].fwd, mul(rotation(axis.n.map(x => x * 0.3)), before[1].fwd), 1e-9, 'forward');
  assert.ok(after[1].fwd[0] - before[1].fwd[0] > 0.25);
  samePoints(after[0].segs, before[0].segs, 0, 'the left wheel');
});

test('ground lines, one per side, come out as given, not moved by the pose', () => {
  const line = (x, y0) => Array.from({ length: 9 }, (_, i) => [x, y0 + 0.01 * i, -4 + i]);
  const lines = [line(0.7, 0.01), line(-0.7, -0.02)];
  const cross = [[[0.7, 0.01, 0], [-0.7, -0.02, 0]], [[0.7, 0.015, 0.5], [-0.7, -0.015, 0.5]]];
  const copy = JSON.parse(JSON.stringify({ lines, cross }));
  const c = Math.cos(0.2), s = Math.sin(0.2);
  const pose = { R: [[c, s, 0], [-s, c, 0], [0, 0, 1]], t: [0.1, 0.2, 0.3] };
  const segs = buildScene({ ...scene, pose, ground: { lines, cross } });
  const ground = segs.filter(s => s.kind === 'ground');
  assert.equal(ground.length, 16, 'both lines drawn');
  assert.deepEqual(ground, lines.flatMap(pts => pts.slice(1).map((b, i) => ({ a: pts[i], b, kind: 'ground', width: 1.4 }))));
  assert.deepEqual(segs.filter(s => s.kind === 'grid'), cross.map(([a, b]) => ({ a, b, kind: 'grid', width: 0.6 })));
  assert.deepEqual({ lines, cross }, copy, 'the given lines are not changed');
  // the scene's doc comment says what it takes
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.ground \{ lines: \[left, right\]/);
});

test('the view keeps where it looks while a pose is drawn', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const canvas = { getContext: () => ({}), addEventListener() {}, clientWidth: 0, clientHeight: 0 };
  const view = new View3D(canvas);
  view.set(scene);
  const L = layout(scene);
  assert.deepEqual(view.target, [0, 0.3, (L.zf + L.zr) / 2]);
  view.target = [1, 2, 3];
  view.set({ ...scene, pose: IDENTITY });
  assert.deepEqual(view.target, [1, 2, 3]);
  view.set(scene);
  assert.deepEqual(view.target, [0, 0.3, (L.zf + L.zr) / 2]);
});

test('the wireframe opens at distance 5.6, and 3D, Front and Side return to it (Top 12)', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const canvas = { getContext: () => ({}), addEventListener() {}, clientWidth: 0, clientHeight: 0 };
  const view = new View3D(canvas);
  view.draw = () => {};
  assert.equal(view.cam.dist, 5.6);
  for (const [name, dist] of [['three', 5.6], ['front', 5.6], ['side', 5.6], ['top', 12], ['three', 5.6]]) {
    view.zoom(2);
    view.setView(name);
    assert.equal(view.cam.dist, dist, name);
  }
});

test('the direction of travel: an arrow on the ground from the middle of the car, with a pose only', () => {
  const dir = [Math.sin(0.4), 0, Math.cos(0.4)];
  const c = Math.cos(0.2), s = Math.sin(0.2);
  const pose = { R: [[c, s, 0], [-s, c, 0], [0, 0, 1]], t: [0.1, 0.2, 0.3] };
  const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
  const arrow = buildScene({ ...scene, arrows: true, pose, travel: { dir } }).filter(x => x.kind === 'travel');
  assert.equal(arrow.length, 3, 'a shaft and two strokes');
  for (const x of arrow) { assert.equal(x.width, 2); assert.equal(x.a[1], 0); assert.equal(x.b[1], 0); }
  const tip = dir.map(v => 1.5 * v);
  near(arrow[0].a, [0, 0, 0], 1e-12, 'shaft from the origin, not moved by the pose');
  near(arrow[0].b, tip, 1e-12, 'shaft 1.5 m along dir');
  const side = [];
  for (const head of arrow.slice(1)) {
    near(head.a, tip, 1e-12, 'stroke from the tip');
    const d = [0, 1, 2].map(q => head.b[q] - head.a[q]);
    close(Math.hypot(...d), 0.25, 1e-12, 'stroke 0.25 m');
    close(Math.acos(-(d[0] * dir[0] + d[2] * dir[2]) / 0.25) * 180 / Math.PI, 25, 1e-9, 'stroke 25 degrees off the shaft');
    side.push(Math.sign(d[0] * dir[2] - d[2] * dir[0]));
  }
  assert.deepEqual(side.sort(), [-1, 1], 'one stroke each side');
  // none without it, with null, or without a pose
  assert.equal(buildScene({ ...scene, arrows: true, pose }).filter(x => x.kind === 'travel').length, 0);
  assert.equal(buildScene({ ...scene, arrows: true, pose, travel: null }).filter(x => x.kind === 'travel').length, 0);
  assert.equal(buildScene({ ...scene, arrows: true, travel: { dir } }).filter(x => x.kind === 'travel').length, 0);
  // documented next to scene.ground, drawn in the accent colour
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.travel \{ dir: \[x, 0, z\], angle \} \| null/);
  assert.match(src, /travel: col\('--accent'\)/);
});

test('the slide angle: a label with the whole number of degrees, a little beyond the arrow tip, with a pose and an arrow only', () => {
  const dir = [Math.sin(0.4), 0, Math.cos(0.4)];
  const pose = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0.1, 0.2, 0.3] };
  const lab = travelLabel({ ...scene, arrows: true, pose, travel: { dir, angle: 12.4 } });
  assert.equal(lab.text, '12°');
  near(lab.at, dir.map(v => 1.65 * v), 1e-12, '0.15 m beyond the 1.5 m tip, on the ground');
  assert.equal(travelLabel({ ...scene, arrows: true, pose, travel: { dir, angle: 12.6 } }).text, '13°');
  assert.equal(travelLabel({ ...scene, arrows: true, pose }), null);
  assert.equal(travelLabel({ ...scene, arrows: true, pose, travel: null }), null);
  assert.equal(travelLabel({ ...scene, arrows: true, travel: { dir, angle: 12.4 } }), null, 'no pose');
  // drawn in the arrow's colour, from the scene's label, with no segment of its own
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const draw = src.slice(src.indexOf('travelLabel(this.scene)'), src.indexOf("if (this.mode === 'push') this.drawHandles"));
  assert.match(draw, /fillStyle = colours\.travel;/);
  assert.match(draw, /fillText\(slide\.text/);
  assert.equal(buildScene({ ...scene, arrows: true, pose, travel: { dir, angle: 12.4 } }).filter(x => x.kind === 'travel').length, 3);
});

test('ground lines coloured by kind: 0 as before, 1 in the air, 2 on the bump stop, 2 wide; cross lines as they were', () => {
  const line = (x, y0) => Array.from({ length: 5 }, (_, i) => [x, y0 + 0.01 * i, -2 + i]);
  const lines = [line(0.7, 0.01), line(-0.7, -0.02)];
  const cross = [[[0.7, 0.01, 0], [-0.7, -0.02, 0]]];
  const kinds = [Uint8Array.from([1, 0, 1, 2, 0]), Uint8Array.from([0, 0, 0, 0, 2])];
  const segs = buildScene({ ...scene, pose: IDENTITY, ground: { lines, cross, kinds } });
  const style = { 0: ['ground', 1.4], 1: ['air', 2], 2: ['bump', 2] };
  const want = lines.flatMap((pts, side) => pts.slice(1).map((b, i) => {
    const [kind, width] = style[kinds[side][i + 1]]; // a segment takes the kind of its second point
    return { a: pts[i], b, kind, width };
  }));
  assert.deepEqual(segs.filter(s => ['ground', 'air', 'bump'].includes(s.kind)), want);
  assert.deepEqual(segs.filter(s => s.kind === 'grid'), cross.map(([a, b]) => ({ a, b, kind: 'grid', width: 0.6 })));
  // without kinds (or null): every segment plain
  for (const g of [{ lines, cross }, { lines, cross, kinds: null }]) {
    const plain = buildScene({ ...scene, pose: IDENTITY, ground: g });
    assert.ok(!plain.some(s => s.kind === 'air' || s.kind === 'bump'));
    assert.equal(plain.filter(s => s.kind === 'ground').length, 8);
  }
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.match(src, /air: col\('--accent'\)/);
  assert.match(src, /bump: col\('--warn'\)/);
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /kinds/);
});

test('drive round 154 (A4): ground lines of kind 3 (the bump stop fully pressed in) are travelend, 2 wide; of kind 4 (a hit on the body) bodyhit, 3 wide; the colours table has both', () => {
  const line = (x, y0) => Array.from({ length: 6 }, (_, i) => [x, y0 + 0.01 * i, -2 + i]);
  const lines = [line(0.7, 0.01), line(-0.7, -0.02)];
  const cross = [[[0.7, 0.01, 0], [-0.7, -0.02, 0]]];
  const kinds = [Uint8Array.from([0, 3, 4, 1, 2, 0]), Uint8Array.from([4, 4, 0, 3, 3, 2])];
  const segs = buildScene({ ...scene, pose: IDENTITY, ground: { lines, cross, kinds } });
  const style = { 0: ['ground', 1.4], 1: ['air', 2], 2: ['bump', 2], 3: ['travelend', 2], 4: ['bodyhit', 3] };
  const want = lines.flatMap((pts, side) => pts.slice(1).map((b, i) => {
    const [kind, width] = style[kinds[side][i + 1]]; // a segment takes the kind of its second point
    return { a: pts[i], b, kind, width };
  }));
  assert.deepEqual(segs.filter(s => ['ground', 'air', 'bump', 'travelend', 'bodyhit'].includes(s.kind)), want);
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.match(src, /travelend: col\('--travelend'\)/);
  assert.match(src, /bodyhit: col\('--gforce'\)/);
  // the scene's description says the two new values
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc.replace(/\s*\*\s+/g, ' '), /3 the bump stop fully pressed in \(travelend\), 4 a hit on the body \(bodyhit, 3 wide/);
});

test('the g arrow: flat on the ground from the middle of the car, 1.5 m per g, with a pose and a usable value only', () => {
  const pose = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0.1, 0.2, 0.3] };
  const arrow = (accel, sc = { ...scene, arrows: true, pose }) => buildScene({ ...sc, accel, arrows: true }).filter(x => x.kind === 'accel');
  const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
  // braking at 0.6 g: the shaft runs back, 0.9 m
  let a = arrow({ lat: 0, long: -0.6 });
  assert.equal(a.length, 3, 'a shaft and two strokes');
  for (const x of a) { assert.equal(x.width, 2); assert.equal(x.a[1], 0); assert.equal(x.b[1], 0); }
  near(a[0].a, [0, 0, 0], 1e-12, 'from the origin, not moved by the pose');
  near(a[0].b, [0, 0, -0.9], 1e-12, 'shaft');
  const tip = a[0].b, sides = [];
  for (const head of a.slice(1)) {
    near(head.a, tip, 1e-12, 'stroke from the tip');
    const d = [0, 1, 2].map(q => head.b[q] - head.a[q]);
    close(Math.hypot(...d), 0.2, 1e-12, 'stroke 0.2 m');
    close(Math.acos((d[0] * 0 + d[2] * 1) / 0.2) * 180 / Math.PI, 25, 1e-9, '25 degrees off the shaft, back along it');
    sides.push(Math.sign(d[0]));
  }
  assert.deepEqual(sides.sort(), [-1, 1]);
  // a left turn at 0.4 g: to the left (x), 0.6 m
  near(arrow({ lat: 0.4, long: 0 })[0].b, [0.6, 0, 0], 1e-12, 'lateral');
  // a short arrow (0.21 m): strokes half its length
  a = arrow({ lat: 0.1, long: 0.1 });
  close(Math.hypot(a[1].b[0] - a[1].a[0], a[1].b[2] - a[1].a[2]), Math.hypot(0.15, 0.15) / 2, 1e-12, 'half the arrow');
  // nothing: under 0.05 g, null, not a number, no pose
  assert.equal(arrow({ lat: 0.03, long: 0.03 }).length, 0);
  assert.equal(arrow(null).length, 0);
  assert.equal(arrow({ lat: NaN, long: 0.5 }).length, 0);
  assert.equal(arrow({ lat: 0, long: Infinity }).length, 0);
  assert.equal(arrow({ lat: 0, long: -0.6 }, scene).length, 0, 'no pose');
  // drawn in --fg-strong, documented with the travel arrow
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  // its own colour (the owner's wish of 17 December: the hit arrow and marks keep the yellow), the label's too
  assert.match(src, /accel: col\('--garrow'\)/);
  assert.match(src, /ctx\.fillStyle = colours\.accel;\n\s*ctx\.fillText\(pull\.text/);
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.accel \{ lat, long \} \| null/);
});

test('brake lights, a car without a floor: two bars on the rear face of the rearmost box, thicker the harder the brake, with a pose only', () => {
  const boxes = [{ centre: [0, 0.1, -0.2], half: [0.8, 0.3, 1.5] }, { centre: [0.05, 0.2, -0.9], half: [0.7, 0.25, 1.0] }]; // the second reaches further back
  const car = { ...scene.car, floor: undefined, boxes };
  const lit = (brake, extra = {}) => buildScene({ ...scene, car, pose: IDENTITY, brake, ...extra }).filter(x => x.kind === 'brake');
  const bars = lit(1);
  assert.equal(bars.length, 2);
  const P = bodyAt({ ...scene, car });
  const [cx, cy, cz] = boxes[1].centre, [hx, hy, hz] = boxes[1].half;
  const y = cy + 0.2 * hy;
  const want = [[cx - 0.45 * hx, cx - 0.85 * hx], [cx + 0.45 * hx, cx + 0.85 * hx]];
  for (const [i, [x0, x1]] of want.entries()) {
    near(bars[i].a, P(x0, y, cz - hz), 1e-9, `bar ${i} start`);
    near(bars[i].b, P(x1, y, cz - hz), 1e-9, `bar ${i} end`);
    assert.equal(bars[i].width, 5);
  }
  assert.equal(lit(0.5)[0].width, 3.5);
  assert.equal(lit(0.02).length, 2);
  assert.equal(lit(0.01).length, 0);
  assert.equal(lit(undefined).length, 0);
  assert.equal(lit(NaN).length, 0);
  assert.equal(buildScene({ ...scene, car, brake: 1 }).filter(x => x.kind === 'brake').length, 0, 'no pose');
  assert.equal(lit(1, { car: { ...scene.car, boxes: [] } }).length, 0, 'no boxes');
  assert.equal(lit(1, { car: { ...scene.car, boxes: undefined } }).length, 0);
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.match(src, /brake: col\('--brake'\)/);
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.brake/);
});

test('drive round 123: brake lights on a car with a floor: z at the floor\'s rear end, x from 0.45 to 0.85 of its half width each side, the height as before; the Stratos\'s box is 26 cm behind the body', () => {
  const { floor, boxes } = scene.car;
  const bars = buildScene({ ...scene, pose: IDENTITY, brake: 1 }).filter(x => x.kind === 'brake');
  assert.equal(bars.length, 2);
  // the Stratos's real data: the floor from the body mesh ends 26 cm in front of its rearmost box's rear face
  const box = boxes.reduce((r, b) => (b.centre[2] - b.half[2] < r.centre[2] - r.half[2] ? b : r));
  assert.ok(Math.abs((box.centre[2] - box.half[2]) - floor.zRear + 0.26) < 0.005, 'the box is 26 cm behind');
  const P = bodyAt(scene), y = box.centre[1] + 0.2 * box.half[1];
  const hw = floor.halfWidth;
  assert.ok(hw > box.half[0], 'the body is wider than its box');
  for (const [i, s] of [-1, 1].entries()) {
    near(bars[i].a, P(s * 0.45 * hw, y, floor.zRear), 1e-9, `bar ${i} start`);
    near(bars[i].b, P(s * 0.85 * hw, y, floor.zRear), 1e-9, `bar ${i} end`);
    assert.equal(bars[i].a[2], floor.zRear);
    assert.equal(bars[i].width, 5);
  }
  assert.equal(buildScene({ ...scene, pose: IDENTITY, brake: 0.5 }).find(x => x.kind === 'brake').width, 3.5);
  // a floor but no boxes: no lights, as before (the height comes from the box)
  assert.equal(buildScene({ ...scene, car: { ...scene.car, boxes: [] }, pose: IDENTITY, brake: 1 }).filter(x => x.kind === 'brake').length, 0);
  // the floor does not move the box's centre line: x is from the car's centre line (x = 0), not the box's centre
  const off = { ...scene.car, boxes: boxes.map(b => ({ ...b, centre: [b.centre[0] + 0.1, b.centre[1], b.centre[2]] })) };
  const moved = buildScene({ ...scene, car: off, pose: IDENTITY, brake: 1 }).filter(x => x.kind === 'brake');
  near(moved[0].a, bars[0].a, 1e-12, 'left bar start');
  near(moved[1].b, bars[1].b, 1e-12, 'right bar end');
});

test('the g label: the size of the g with two decimals and the unit, 0.15 m beyond the arrow\'s tip, with a pose and an arrow only', () => {
  const pose = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0.1, 0.2, 0.3] };
  const lab = accel => accelLabel({ ...scene, arrows: true, pose, accel });
  let l = lab({ lat: 0, long: -0.6 });
  assert.equal(l.text, '0.60 g');
  near(l.at, [0, 0, -1.05], 1e-12, 'beyond the 0.9 m tip');
  l = lab({ lat: 0.3, long: 0.4 });
  assert.equal(l.text, '0.50 g');
  near(l.at, [0.54, 0, 0.72], 1e-12, '0.9 m along [0.6, 0, 0.8]: the 0.75 m arrow and 0.15');
  assert.equal(lab({ lat: 0.004, long: 0.999 }).text, '1.00 g');
  assert.equal(lab({ lat: 0.03, long: 0.03 }), null);
  assert.equal(lab(null), null);
  assert.equal(lab({ lat: NaN, long: 0.5 }), null);
  assert.equal(accelLabel({ ...scene, arrows: true, accel: { lat: 0, long: -0.6 } }), null, 'no pose');
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const draw = src.slice(src.indexOf('accelLabel(this.scene)'), src.indexOf("if (this.mode === 'push') this.drawHandles"));
  assert.match(draw, /fillStyle = colours\.accel;/);
  assert.ok(src.indexOf('travelLabel(this.scene)') < src.indexOf('accelLabel(this.scene)'), 'after the travel label');
});

test('the wheels turn: five spokes per wheel from the rim circle\'s centre, pointing up at spin 0 and forward at a quarter turn; the tread lines turn too', () => {
  const flat = { 1: { toeOut: 0, camber: 0 }, [-1]: { toeOut: 0, camber: 0 } };
  const level = { ...scene, pose: IDENTITY, axles: { front: { ...scene.axles.front, angles: flat }, rear: { ...scene.axles.rear, angles: flat } } };
  const withSpin = a => ({ ...level, spin: { front: { 1: a, [-1]: a }, rear: { 1: a, [-1]: a } } });
  const spokes = sc => buildScene(sc).filter(s => s.kind === 'spoke');
  const groups = list => { const m = new Map(); for (const s of list) { const k = JSON.stringify(s.a); m.set(k, [...(m.get(k) ?? []), s]); } return [...m.values()]; };
  const rim = scene.axles.front.tyre.rimDiameter / 2;
  const all = spokes(withSpin(0));
  assert.equal(all.length, 20);
  const g = groups(all);
  assert.equal(g.length, 4, 'five from each wheel\'s one point');
  for (const wheel of g) {
    assert.equal(wheel.length, 5);
    for (const s of wheel) assert.ok(Math.abs(Math.hypot(...sub(s.b, s.a)) - rim) < 1e-6, 'rim radius');
    assert.equal(wheel[0].width, 1);
  }
  // spin 0: the first spoke of each wheel straight up; a quarter turn: forward (+z), left and right
  for (const wheel of g) near(unit(sub(wheel[0].b, wheel[0].a)), [0, 1, 0], 1e-6, 'up at 0');
  for (const wheel of groups(spokes(withSpin(Math.PI / 2)))) near(unit(sub(wheel[0].b, wheel[0].a)), [0, 0, 1], 1e-6, 'forward at a quarter turn');
  // the other four are 72 degrees apart
  const first = g[0];
  for (let i = 1; i < 5; i++) {
    const a = unit(sub(first[0].b, first[0].a)), b = unit(sub(first[i].b, first[i].a));
    assert.ok(Math.abs(Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) - Math.min(i, 5 - i) * 2 * Math.PI / 5) < 1e-6, `spoke ${i}`);
  }
  // the tread lines turn about the axle: moved at 0.1, back where they were after one line's spacing
  const treads = sc => buildScene(sc).filter(s => s.kind === 'tyre' && s.width === 0.6);
  const t0 = treads(withSpin(0)), t1 = treads(withSpin(0.1)), t14 = treads(withSpin(2 * Math.PI / 14));
  assert.equal(t0.length, t1.length);
  assert.ok(t0.some((s, i) => Math.hypot(...sub(s.a, t1[i].a)) > 1e-3), 'moved at 0.1');
  const key = s => JSON.stringify([s.a, s.b].map(p => p.map(x => Math.round(x * 1e5) / 1e5)));
  const sorted = list => list.map(key).sort();
  assert.deepEqual(sorted(t14), sorted(t0), 'the same lines after 2 pi / 14');
  // without scene.spin: no spoke, and the same lines as with an undefined spin
  assert.equal(spokes(level).length, 0);
  samePoints(buildScene({ ...level, spin: undefined }), buildScene(level), 0, 'no spin');
  // a spin value that is not a number: that wheel has none, the others keep theirs
  const bad = withSpin(0);
  bad.spin.front[1] = NaN;
  assert.equal(spokes(bad).length, 15);
  assert.equal(groups(spokes(bad)).length, 3);
  // the page's wheels are drawn with the colour of the rim circle
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.match(src, /colours\.spoke = colours\.chassis;/);
});

test('drive round 102: the 3D view draws no pedal bars (the graphical panel has them on every car); its brake lights stay', () => {
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  for (const gone of ['pedalCorners', 'pedalBars']) assert.equal(view3d[gone], undefined, gone);
  assert.doesNotMatch(src, /pedalCorners|pedalBars|PEDAL_|scene\.pedals|this\.scene\.pedals/);
  assert.doesNotMatch(src, /throttle: col\('--throttle'\)/, "the throttle colour was the bars' only");
  const draw = src.slice(src.indexOf('  draw() {'), src.indexOf('\n  }\n', src.indexOf('  draw() {')));
  assert.ok(draw.length > 0);
  assert.doesNotMatch(draw, /pedal/i);
  // the brake lights are not the pedal bars: they stay, in --brake
  assert.match(src, /brake: col\('--brake'\)/);
  assert.match(src, /\nconst BRAKE_MIN = 0\.02;/);
  assert.match(src, / \*   scene\.brake {2}0 to 1, the brake pedal:/);
  // a scene that still carries pedals draws the same segments as one without
  const pose = { R: IDENTITY.R, t: [0.4, 0.2, -0.3] };
  assert.equal(buildScene({ ...scene, pose, pedals: { gas: 1, brake: 1 } }).length, buildScene({ ...scene, pose }).length);
});

// ------------------------------------------------------------------ drive round 62: the camera keys

/** A view on a stand-in canvas, as the tests above build one; its draws are counted. */
function keyView() {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const canvas = { getContext: () => ({}), addEventListener() {}, setPointerCapture() {}, clientWidth: 0, clientHeight: 0 };
  const view = new View3D(canvas);
  view.draws = 0;
  view.draw = () => { view.draws++; };
  return view;
}
const held = (...codes) => new Map(codes.map(c => [c, { moved: 0, down: true }]));
const CAM0 = { yaw: -0.75, pitch: 0.32, dist: 5.6 };
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

test('drive round 62: the camera keys are the six physical keys, at 1.6 rad and a factor of 2 per second, a tap at least 2° and 4 %', () => {
  assert.deepEqual(Object.keys(ORBIT_KEYS).sort(), ['KeyA', 'KeyD', 'KeyE', 'KeyQ', 'KeyS', 'KeyW']);
  assert.equal(KEY_TURN, 1.6);
  assert.equal(KEY_ZOOM, 2);
  close(KEY_TAP_TURN, 2 * Math.PI / 180, 'tap turn');
  assert.equal(KEY_TAP_ZOOM, 0.04);
});

test('drive round 62: each key moves the camera the way a drag does (A left, D right, W up, S down), Q out, E in', () => {
  // the drag itself, on a view: 10 px to the left, then 10 px up
  const v = keyView();
  v.down({ pointerId: 1, button: 0, clientX: 100, clientY: 100 });
  const { yaw: y0, pitch: p0 } = v.cam;
  v.move({ pointerId: 1, clientX: 90, clientY: 100 });
  const left = Math.sign(v.cam.yaw - y0);
  v.move({ pointerId: 1, clientX: 90, clientY: 90 });
  const up = Math.sign(v.cam.pitch - p0);
  assert.ok(left !== 0 && up !== 0);
  const dt = 0.1, turn = KEY_TURN * dt;
  const after = code => orbitKeys(CAM0, held(code), dt);
  close(after('KeyA').yaw - CAM0.yaw, left * turn, 'A as a drag to the left');
  close(after('KeyD').yaw - CAM0.yaw, -left * turn, 'D as a drag to the right');
  close(after('KeyW').pitch - CAM0.pitch, up * turn, 'W as a drag up');
  close(after('KeyS').pitch - CAM0.pitch, -up * turn, 'S as a drag down');
  for (const c of ['KeyA', 'KeyD']) { assert.equal(after(c).pitch, CAM0.pitch, c); assert.equal(after(c).dist, CAM0.dist, c); }
  for (const c of ['KeyW', 'KeyS']) { assert.equal(after(c).yaw, CAM0.yaw, c); assert.equal(after(c).dist, CAM0.dist, c); }
  close(after('KeyQ').dist, CAM0.dist * 2 ** dt, 'Q zooms out: further');
  close(after('KeyE').dist, CAM0.dist / 2 ** dt, 'E zooms in: nearer');
  for (const c of ['KeyQ', 'KeyE']) { assert.equal(after(c).yaw, CAM0.yaw, c); assert.equal(after(c).pitch, CAM0.pitch, c); }
  // a second held 1.6 rad, and twice the distance
  close(orbitKeys(CAM0, held('KeyA'), 1).yaw - CAM0.yaw, 1.6, 'one second of A');
  close(orbitKeys(CAM0, held('KeyQ'), 1).dist, CAM0.dist * 2, 'one second of Q');
});

test('drive round 62: opposite keys cancel, A with W turns both ways, a zoom key works with the turning keys', () => {
  const dt = 0.05;
  assert.equal(orbitKeys(CAM0, held('KeyA', 'KeyD'), dt).yaw, CAM0.yaw);
  assert.equal(orbitKeys(CAM0, held('KeyW', 'KeyS'), dt).pitch, CAM0.pitch);
  close(orbitKeys(CAM0, held('KeyQ', 'KeyE'), dt).dist, CAM0.dist, 'Q and E');
  const aw = orbitKeys(CAM0, held('KeyA', 'KeyW'), dt), a = orbitKeys(CAM0, held('KeyA'), dt), w = orbitKeys(CAM0, held('KeyW'), dt);
  assert.equal(aw.yaw, a.yaw);
  assert.equal(aw.pitch, w.pitch);
  const all = orbitKeys(CAM0, held('KeyD', 'KeyS', 'KeyE'), dt);
  assert.equal(all.yaw, orbitKeys(CAM0, held('KeyD'), dt).yaw);
  assert.equal(all.pitch, orbitKeys(CAM0, held('KeyS'), dt).pitch);
  assert.equal(all.dist, orbitKeys(CAM0, held('KeyE'), dt).dist);
  // another code does nothing; the camera given is not changed
  assert.deepEqual(orbitKeys(CAM0, held('KeyX', 'Space', 'KeyF'), dt), CAM0);
  const cam = { ...CAM0 };
  orbitKeys(cam, held('KeyA', 'KeyW', 'KeyQ'), dt);
  assert.deepEqual(cam, CAM0);
});

test('drive round 62: the motion goes with the time, not with the number of steps', () => {
  const keys = held('KeyA', 'KeyS', 'KeyQ');
  const one = orbitKeys(CAM0, keys, 0.2);
  const half = orbitKeys(CAM0, keys, 0.1);
  close(one.yaw - CAM0.yaw, 2 * (half.yaw - CAM0.yaw), 'twice the time, twice the turn');
  close(one.dist / CAM0.dist, (half.dist / CAM0.dist) ** 2, 'twice the time, the zoom squared');
  // ten steps of 20 ms as far as five of 40 ms: twice the frame rate is not twice as fast
  let fast = CAM0, slow = CAM0;
  for (let i = 0; i < 10; i++) fast = orbitKeys(fast, keys, 0.02);
  for (let i = 0; i < 5; i++) slow = orbitKeys(slow, keys, 0.04);
  for (const k of ['yaw', 'pitch', 'dist']) close(fast[k], slow[k], k);
  close(fast.yaw, one.yaw, 'as one step of 0.2 s');
  assert.deepEqual(orbitKeys(CAM0, keys, 0), CAM0, 'no time: no motion');
});

test('drive round 62: a short tap moves at least 2° or 4 %, on its release; a longer press nothing more', () => {
  const let_ = (code, moved) => new Map([[code, { moved, down: false }]]);
  close(orbitKeys(CAM0, let_('KeyA', 0), 0.016).yaw - CAM0.yaw, KEY_TAP_TURN, 'A tapped between two frames: 2°');
  close(orbitKeys(CAM0, let_('KeyD', 0), 0.016).yaw - CAM0.yaw, -KEY_TAP_TURN, 'D');
  close(Math.abs(orbitKeys(CAM0, let_('KeyW', 0), 0.016).pitch - CAM0.pitch), KEY_TAP_TURN, 'W');
  close(orbitKeys(CAM0, let_('KeyQ', 0), 0.016).dist, CAM0.dist * 1.04, 'Q tapped: 4 % further');
  close(orbitKeys(CAM0, let_('KeyE', 0), 0.016).dist, CAM0.dist / 1.04, 'E tapped: 4 % nearer');
  // what it already moved counts: a key held 10 ms gets the rest of the 2°, one held long enough nothing
  const tenMs = KEY_TURN * 0.01;
  close(orbitKeys(CAM0, let_('KeyA', 0.01), 0.016).yaw - CAM0.yaw, KEY_TAP_TURN - tenMs, 'the rest of the 2°');
  assert.deepEqual(orbitKeys(CAM0, let_('KeyA', 0.5), 0.016), CAM0, 'held half a second: no more on release');
  assert.deepEqual(orbitKeys(CAM0, let_('KeyQ', 0.5), 0.016), CAM0);
  // a press and its tap in steps: as far as the tap and no further
  let cam = orbitKeys(CAM0, new Map([['KeyA', { moved: 0, down: true }]]), 0.005);
  cam = orbitKeys(cam, let_('KeyA', 0.005), 0.016);
  close(cam.yaw - CAM0.yaw, KEY_TAP_TURN, 'held 5 ms and let go: 2° in all');
});

test('drive round 62: the keys keep the pitch and the distance within the drag\'s and the wheel\'s limits', () => {
  const far = orbitKeys(CAM0, held('KeyQ'), 10), near = orbitKeys(CAM0, held('KeyE'), 10);
  assert.equal(far.dist, 14);
  assert.equal(near.dist, 1.4);
  const low = orbitKeys(CAM0, held(Math.sign(orbitKeys(CAM0, held('KeyW'), 1).pitch - CAM0.pitch) < 0 ? 'KeyW' : 'KeyS'), 10);
  const high = orbitKeys(CAM0, held(Math.sign(orbitKeys(CAM0, held('KeyW'), 1).pitch - CAM0.pitch) < 0 ? 'KeyS' : 'KeyW'), 10);
  assert.equal(low.pitch, -0.2);
  assert.equal(high.pitch, Math.PI / 2 - 0.001);
  // the drag holds the same two limits
  const v = keyView();
  v.down({ pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  v.move({ pointerId: 1, clientX: 0, clientY: 5000 });
  const dragOne = v.cam.pitch;
  v.move({ pointerId: 1, clientX: 0, clientY: -5000 });
  assert.deepEqual([dragOne, v.cam.pitch].sort((a, b) => a - b), [low.pitch, high.pitch]);
  v.zoom(100);
  assert.equal(v.cam.dist, far.dist);
  v.zoom(0.001);
  assert.equal(v.cam.dist, near.dist);
});

test('drive round 62: the view\'s turnByKeys moves its camera by such a step, within the limits, and does not draw', () => {
  const v = keyView();
  const before = { ...v.cam };
  v.turnByKeys(held('KeyA', 'KeyQ'), 0.1);
  const want = orbitKeys(before, held('KeyA', 'KeyQ'), 0.1);
  assert.deepEqual({ ...v.cam }, want);
  assert.equal(v.draws, 0, 'the page draws it, once a frame');
  v.turnByKeys(held('KeyS'), 10);
  const sDir = Math.sign(orbitKeys(CAM0, held('KeyS'), 1).pitch - CAM0.pitch);
  assert.equal(v.cam.pitch, sDir > 0 ? Math.PI / 2 - 0.001 : -0.2);
  v.turnByKeys(held('KeyW'), 10);
  assert.equal(v.cam.pitch, sDir > 0 ? -0.2 : Math.PI / 2 - 0.001);
  v.turnByKeys(held('KeyQ'), 10);
  assert.equal(v.cam.dist, 14);
  v.turnByKeys(held('KeyE'), 10);
  assert.equal(v.cam.dist, 1.4);
  // a reset of the view, then the keys go on from it
  v.setView('front');
  const reset = { ...v.cam };
  v.turnByKeys(held('KeyD'), 0.1);
  close(v.cam.yaw, reset.yaw - KEY_TURN * 0.1, 'from the reset view');
  assert.equal(v.cam.pitch, reset.pitch);
  assert.equal(v.cam.dist, 5.6);
});

// Drive round 82: the engine and the gearbox, boxes at the places the game plays their sounds from,
// after the fuel tank's 12 edges: the engine's 12, then the gearbox's 12, solid, width 1.2.
test('drive round 82: the engine (0.5 m) and the gearbox (0.3 m) are solid boxes after the dashed fuel tank, only the parts the car has', () => {
  const crew = scene.car.crew;
  const withCrew = c => crewSegs({ ...scene, car: { ...scene.car, crew: c } });
  const { engine, gearbox, ...rest } = crew;
  assert.ok(engine && gearbox, 'the Stratos has both');
  const before = withCrew(rest);
  const both = withCrew(crew);
  assert.equal(both.length, before.length + 24);
  samePoints(both.slice(0, before.length), before, 0, 'what was there keeps its place');
  // the tank's 12, the last before: still dashed, 1.2
  assert.ok(before.slice(-12).every(s => s.dash && s.width === 1.2), 'the tank stays dashed');
  for (const [segs, at, half] of [[both.slice(-24, -12), engine, 0.25], [both.slice(-12), gearbox, 0.15]]) {
    assert.equal(segs.length, 12);
    assert.ok(segs.every(s => !s.dash && s.width === 1.2), 'solid, 1.2');
    // the box centred on the part's point, half sizes `half` in the body's frame, placed on the body
    // the 12 edges of a box of half sizes `half` about the point, corners indexed by bits (x, y, z), an edge joining two that differ in one bit
    const P = bodyAt(scene), c = [], want = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) c.push(P(at[0] + sx * half, at[1] + sy * half, at[2] + sz * half));
    for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) want.push({ a: c[i], b: c[i | bit] });
    samePoints(segs, want, 1e-12, `the box at ${JSON.stringify(at)}`);
    // across and along the car the view keeps the body's axes: there each corner is `half` from the point
    for (const k of [0, 2]) {
      const dev = segs.flatMap(s => [s.a, s.b]).map(q => Math.abs(q[k] - at[k]));
      assert.ok(Math.max(...dev) <= half + 1e-9 && Math.min(...dev) >= half - 1e-9, `axis ${k}: ${Math.min(...dev)}..${Math.max(...dev)} against ${half}`);
    }
  }
  // only one of the two: only its 12; neither: as before
  samePoints(withCrew({ ...rest, engine }), both.slice(0, -12), 0, 'engine only');
  samePoints(withCrew({ ...rest, gearbox }), [...before, ...both.slice(-12)], 0, 'gearbox only');
  assert.ok(withCrew({ ...rest, gearbox }).slice(-12).every(s => !s.dash));
  assert.equal(before.length, 102, 'neither: the two figures and the tank, as before the round');
});

test('drive round 82: the page hands the engine and the gearbox of the car\'s data to the crew the view draws', () => {
  // task 5: the car is prepared in given.js (prepareCar), which page.js useGame calls
  const src = readFileSync(new URL('../js/setups/given.js', import.meta.url), 'utf8');
  const crew = src.slice(src.indexOf('car.crew = {'), src.indexOf('};', src.indexOf('car.crew = {')));
  assert.match(crew, /engine: body\.engine, gearbox: body\.gearbox/);
});

// Drive round 82, follow-up 1: a pictogram on each part, flat on the screen at its box's centre:
// a drop on the fuel tank, the dashboard's engine symbol on the engine, a cog on the gearbox.
test('drive round 82 follow-up 1: PART_ICONS, a drop, the engine symbol and a cog with its hole, closed polylines within -1..1', () => {
  assert.deepEqual(Object.keys(PART_ICONS), ['fuel', 'engine', 'gearbox']);
  assert.ok(Object.isFrozen(PART_ICONS));
  for (const lines of Object.values(PART_ICONS)) for (const line of lines) for (const [x, y] of line) {
    assert.ok(Math.abs(x) <= 1 + 1e-12 && Math.abs(y) <= 1 + 1e-12, `${x}, ${y}`);
  }
  assert.deepEqual(PART_ICONS.fuel.map(l => l.length), [11]);
  assert.deepEqual(PART_ICONS.engine.map(l => l.length), [29]);
  assert.deepEqual(PART_ICONS.gearbox.map(l => l.length), [32, 12]);
  assert.deepEqual(PART_ICONS.fuel[0][0], [0, 1], 'the drop\'s tip at the top');
  // the engine symbol: the 19 x 14 grid centred and divided by 9.5; its first point (3, 2)
  near([...PART_ICONS.engine[0][0], 0], [(3 - 9.5) / 9.5, (2 - 7) / 9.5, 0], 1e-12, 'engine first point');
  const [cog, hole] = PART_ICONS.gearbox;
  cog.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - [0.72, 1, 1, 0.72][i % 4]) < 1e-12, `cog ${i}`));
  hole.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - 0.3) < 1e-12, `hole ${i}`));
});

test('drive round 82 follow-up 1: partIcons, the parts the car has, at their boxes\' centres, sized by their boxes\' smallest half size, moved by the pose', () => {
  const centres = sc => {
    const segs = crewSegs(sc);
    return [segs.slice(-36, -24), segs.slice(-24, -12), segs.slice(-12)].map(box => {
      const pts = box.flatMap(s => [s.a, s.b]);
      return [0, 1, 2].map(k => pts.reduce((t, q) => t + q[k], 0) / pts.length);
    });
  };
  const rolled = { R: [[Math.cos(0.2), -Math.sin(0.2), 0], [Math.sin(0.2), Math.cos(0.2), 0], [0, 0, 1]], t: [0.1, 0.2, -0.3] };
  for (const sc of [scene, { ...scene, pose: IDENTITY }, { ...scene, pose: { R: IDENTITY.R, t: [0, 0.1, 0] } }, { ...scene, pose: rolled }]) {
    const icons = partIcons(sc);
    assert.deepEqual(icons.map(i => i.kind), ['fuel', 'engine', 'gearbox']);
    assert.deepEqual(icons.map(i => i.size), [0.15, 0.25, 0.15]);
    const want = centres(sc);
    icons.forEach((icon, i) => near(icon.at, want[i], 1e-12, icon.kind));
  }
  // lifted by the pose: the same points 0.1 higher
  partIcons({ ...scene, pose: { R: IDENTITY.R, t: [0, 0.1, 0] } }).forEach((icon, i) => {
    const at = partIcons({ ...scene, pose: IDENTITY })[i].at;
    near(icon.at, [at[0], at[1] + 0.1, at[2]], 1e-12, `${icon.kind} lifted`);
  });
  const { engine, gearbox, ...rest } = scene.car.crew;
  const withCrew = c => partIcons({ ...scene, car: { ...scene.car, crew: c } });
  assert.deepEqual(withCrew(rest).map(i => i.kind), ['fuel']);
  assert.deepEqual(withCrew({ ...rest, gearbox }).map(i => i.kind), ['fuel', 'gearbox']);
  assert.deepEqual(partIcons({ ...scene, car: { ...scene.car, crew: undefined } }), []);
  assert.deepEqual(partIcons(null), []);
});

test('drive round 82 follow-ups 1 and 2: the view strokes each pictogram over the scene\'s lines and under the texts, on a disc of its background, in the crew\'s colour at 1.2, its unit 8 to 16 px, no words', () => {
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const draw = src.slice(src.indexOf('  draw() {'), src.indexOf('\n  }\n', src.indexOf('  draw() {')));
  // round 84b: both called with the view's showParts (the Heavy parts checkbox)
  const at = draw.indexOf('partIcons(this.scene, this.showParts)');
  // follow-up 2: after every line of the scene (the one loop that strokes them, after the crew's are
  // added) and before the first text the view draws
  const strokeLines = draw.indexOf('for (const l of lines)');
  // drive round 129 fix 1: crewSegs also with showCrew (the Crew checkbox)
  assert.ok(strokeLines > draw.indexOf('buildScene(this.scene)') && strokeLines > draw.indexOf('crewSegs(this.scene, this.showParts, this.showCrew)'), 'every line in the one list');
  assert.ok(at > 0 && draw.indexOf('crewSegs(this.scene, this.showParts, this.showCrew)') > 0, 'both calls found');
  assert.ok(at > strokeLines, 'after the lines');
  assert.ok(at < draw.indexOf('fillText') && at < draw.indexOf('strokeText'), 'before the texts');
  const block = draw.slice(draw.lastIndexOf('ctx.save();', at), draw.indexOf('ctx.restore();', at) + 'ctx.restore();'.length);
  assert.ok(block.startsWith('ctx.save();'), 'the canvas state (the global alpha too) saved and restored');
  assert.match(block, /ctx\.strokeStyle = colours\.crew;/);
  assert.match(block, /ctx\.lineWidth = 1\.2;/);
  assert.match(block, /ctx\.lineJoin = 'round';/);
  assert.match(block, /ctx\.setLineDash\(\[\]\);/);
  // half the part's size at the view's scale there (pixels per metre: scaleRef / depth), 8 to 16 px
  assert.match(block, /const u = Math\.min\(16, Math\.max\(8, icon\.size \* scaleRef\(W, H\) \/ p\[2\] \/ 2\)\);/);
  // first a disc of the view's background, 1.35 units, at 0.85, no outline; then the strokes, opaque
  const disc = block.indexOf('ctx.arc(p[0], p[1], 1.35 * u, 0, TAU);');
  assert.ok(disc > block.indexOf('const u ='), 'the disc');
  assert.match(block, /ctx\.globalAlpha = 0\.85; ctx\.fillStyle = colours\.backdrop;\s*ctx\.beginPath\(\); ctx\.arc\(p\[0\], p\[1\], 1\.35 \* u, 0, TAU\); ctx\.fill\(\);\s*ctx\.globalAlpha = 1; ctx\.strokeStyle = colours\.crew;/);
  assert.ok(disc < block.indexOf('PART_ICONS[icon.kind]'), 'the disc before the strokes');
  assert.equal(block.split('fill(').length, 2, 'one fill, the disc\'s');
  assert.equal(block.split('stroke()').length, 2, 'one stroke, the polylines\'; none round the disc');
  // a unit point (x, y) at (px + x * u, py - y * u), for the first point and the others alike
  assert.equal(block.split('(p[0] + x * u, p[1] - y * u)').length, 3);
  assert.doesNotMatch(block, /[+-] x \* u, p\[1\] \+ y/);
  assert.match(block, /ctx\.closePath\(\); ctx\.stroke\(\);/);
  assert.doesNotMatch(block, /Text/);
  // the pixels per metre the projection uses at a depth
  assert.match(src, /const f = scaleRef\(W, H\) \/ depth;/);
  // the background read with the view's other colours: the panel's surface over the page's
  assert.match(draw, /backdrop: backdropColour\(col\('--surface'\), col\('--bg'\)\)/);
});

test('drive round 82 follow-up 2: the background behind the view, its panel\'s surface over the page\'s, as the page composes them', () => {
  // the light theme: a see-through white over the page's paper
  assert.equal(backdropColour('rgba(255,255,255,.62)', '#F5F2EB'), 'rgb(251, 250, 247)');
  assert.equal(backdropColour('rgba(0, 0, 0, 0.5)', '#fff'), 'rgb(128, 128, 128)');
  // an opaque surface (the dark theme) is the colour itself; one it cannot read is passed through
  assert.equal(backdropColour('#30353A', '#212529'), '#30353A');
  assert.equal(backdropColour('rgb(48, 53, 58)', '#212529'), 'rgb(48, 53, 58)');
  assert.equal(backdropColour('', ''), '');
  // the themes' own values. Drive round 98 fix 1: the light surface is opaque, the very colour its old see-through white
  // made over the paper, so the view's background is the same and the boxes over the view hide what is under them
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  // (fix 2: the page's own values, read from the light :root, the sheet's first)
  const light = name => css.match(new RegExp(`--${name}:([^;]+);`))[1];
  const surface = light('surface'), bg = light('bg');
  assert.equal(bg, '#F5F2EB');
  assert.match(surface, /^#[0-9A-F]{6}$/i, 'opaque: no alpha');
  const rgb = hex => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  assert.equal(rgb(surface), backdropColour('rgba(255,255,255,.62)', bg), 'what the old white made over the page\'s paper');
  assert.equal(backdropColour(surface, bg), surface, 'the view\'s background: the surface itself');
  // every --surface of the sheet is opaque now: the light one and the two dark ones (unchanged)
  assert.deepEqual([...css.matchAll(/--surface:([^;]+);/g)].map(m => m[1]), ['#FBFAF7', '#30353A', '#30353A']);
});

// ------------------------------------------------------------------ drive round 84b: the Heavy parts checkbox

test('drive round 84b: with the parts off, the crew\'s lines are the figures only (3 boxes of 12 edges fewer) and no pictogram; on, as before', () => {
  const rolled = { R: [[Math.cos(0.2), -Math.sin(0.2), 0], [Math.sin(0.2), Math.cos(0.2), 0], [0, 0, 1]], t: [0.1, 0.2, -0.3] };
  for (const sc of [scene, { ...scene, pose: IDENTITY }, { ...scene, pose: rolled }]) {
    const on = crewSegs(sc), off = crewSegs(sc, false);
    assert.equal(on.length, 126, 'the Stratos has all three parts');
    assert.equal(off.length, on.length - 3 * 12, 'the tank\'s, the engine\'s and the gearbox\'s 12 edges each fewer');
    // the figures' lines are the same in both states; what is left out is the last 36 (the three boxes)
    assert.deepEqual(off, on.slice(0, -36));
    assert.ok(off.every(s => !s.dash), 'no dashed edge of the tank left');
    // on, given or not, exactly what was drawn before the checkbox
    assert.deepEqual(crewSegs(sc, true), on);
    assert.deepEqual(partIcons(sc, true), partIcons(sc));
    assert.equal(partIcons(sc).length, 3);
    assert.deepEqual(partIcons(sc, false), [], 'no pictogram');
  }
  // a car with the tank only: 12 fewer; no crew: nothing either way
  const { engine, gearbox, ...rest } = scene.car.crew;
  const tankOnly = { ...scene, car: { ...scene.car, crew: rest } };
  assert.equal(crewSegs(tankOnly).length - crewSegs(tankOnly, false).length, 12);
  assert.deepEqual(crewSegs(tankOnly, false), crewSegs(scene, false), 'the figures alike');
  assert.deepEqual(crewSegs(null, false), []);
  assert.deepEqual(partIcons(null, false), []);
});

/** A drawing context that records every call it gets, with the stroke colour at that moment. */
function recordingContext() {
  const calls = [];
  const state = {};
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 30 });
      return (...args) => { calls.push({ fn: k, args, strokeStyle: t.strokeStyle, fillStyle: t.fillStyle, globalAlpha: t.globalAlpha, lineWidth: t.lineWidth }); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { ctx, calls };
}

test('drive round 84b: the view\'s draw with showParts false fills no pictogram disc and strokes no pictogram line, nor the parts\' boxes', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    const canvas = { getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 };
    const view = new View3D(canvas);
    assert.equal(view.showParts, true, 'on at first');
    view.set(scene);
    const drawn = parts => {
      view.showParts = parts;
      calls.length = 0;
      view.draw();
      const crewStrokes = calls.filter(c => c.fn === 'stroke' && c.strokeStyle === 'colour--muted-text').length;
      return { discs: calls.filter(c => c.fn === 'arc').length, closed: calls.filter(c => c.fn === 'closePath').length, crewStrokes, all: calls.length };
    };
    const on = drawn(true), off = drawn(false);
    // on: the three discs, the four closed polylines (drop, engine, cog and its hole)
    assert.equal(on.discs, 3);
    assert.equal(on.closed, 4);
    // off: none of either
    assert.equal(off.discs, 0, 'no pictogram disc filled');
    assert.equal(off.closed, 0, 'no pictogram line stroked');
    // the crew's colour: the 36 box edges and the 4 pictogram lines fewer; the figures stay
    assert.equal(on.crewStrokes - off.crewStrokes, 36 + 4);
    assert.equal(off.crewStrokes, 90, 'the two figures');
    // on again: as at first
    assert.deepEqual(drawn(true), on);
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
});

// ------------------------------------------------------------------ drive round 94: the ground beside the tracks

/** A ground as ground() gives it with `beside`: two straight lines 1.4 m apart, cross lines every 0.5 m between them,
 *  the outer lines and cross line ends 0.75 m outside, the left side 5 cm lower. */
function besideGround() {
  const line = x => Array.from({ length: 9 }, (_, i) => [x, 0.01 * i, -2 + 0.5 * i]);
  const lines = [line(0.7), line(-0.7)];
  const out = (p, sign) => [p[0] + sign * 0.75, p[1] + (sign > 0 ? -0.05 : 0.02), p[2]];
  const cross = [0, 2, 4, 6, 8].map(k => [lines[0][k], lines[1][k]]);
  return { lines, cross, kinds: null, outer: lines.map((pts, side) => pts.map(p => out(p, side ? -1 : 1))), crossOuter: cross.map(([a, b]) => [out(a, 1), out(b, -1)]) };
}

test('drive round 94: with outer and crossOuter, the outer lines of their own kind, each cross line carried out to both, and the middle line; without, as before', () => {
  const g = besideGround();
  const copy = JSON.parse(JSON.stringify(g));
  const plain = buildScene({ ...scene, pose: IDENTITY, ground: { lines: g.lines, cross: g.cross, kinds: null } });
  const segs = buildScene({ ...scene, pose: IDENTITY, ground: g });
  // the outer lines: one polyline per side, in the new kind, thinner than a track (0.8 against 1.4)
  assert.deepEqual(segs.filter(s => s.kind === 'groundside'), g.outer.flatMap(pts => pts.slice(1).map((b, i) => ({ a: pts[i], b, kind: 'groundside', width: 0.8 }))));
  // the cross lines as before, then (after the tracks) the middle line and the two pieces of each cross line out to the outer lines
  const grid = segs.filter(s => s.kind === 'grid');
  const mid = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  assert.deepEqual(grid, [
    ...g.cross.map(([a, b]) => ({ a, b, kind: 'grid', width: 0.6 })),
    ...g.cross.slice(1).map((c, i) => ({ a: mid(g.cross[i]), b: mid(c), kind: 'grid', width: 0.6 })),
    ...g.cross.flatMap((c, i) => [0, 1].map(side => ({ a: c[side], b: g.crossOuter[i][side], kind: 'grid', width: 0.6 }))),
  ]);
  assert.equal(grid.length, 5 + 4 + 2 * 5, 'the cross lines, the middle line, two pieces per cross line');
  // the tracks and everything else exactly as without them
  const added = new Set(['groundside']);
  const rest = segs.filter(s => !added.has(s.kind) && !(s.kind === 'grid'));
  assert.deepEqual(rest, plain.filter(s => s.kind !== 'grid'));
  assert.deepEqual(g, copy, 'the given ground is not changed');
  // without outer and crossOuter (undefined or null): no new segment, the same segments as before
  for (const without of [{ lines: g.lines, cross: g.cross }, { lines: g.lines, cross: g.cross, kinds: null, outer: null, crossOuter: null }]) {
    const s = buildScene({ ...scene, pose: IDENTITY, ground: without });
    assert.deepEqual(s, plain);
    assert.ok(!s.some(x => x.kind === 'groundside'));
    assert.equal(s.filter(x => x.kind === 'grid').length, g.cross.length);
  }
  // the doc comment says what scene.ground takes
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /outer: \[left, right\]/);
  assert.match(doc, /crossOuter: \[\[left, right\]/);
  assert.match(doc, /middle line/);
});

test('drive round 94: the view strokes the outer lines in the ground\'s colour at half strength; every other line stays opaque', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    const canvas = { getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 };
    const view = new View3D(canvas);
    const g = besideGround();
    const strokes = ground => {
      view.set({ ...scene, pose: IDENTITY, ground });
      calls.length = 0;
      view.draw();
      return calls.filter(c => c.fn === 'stroke');
    };
    const all = strokes(g);
    const faint = all.filter(c => c.globalAlpha !== 1);
    assert.equal(faint.length, 2 * 8, 'the two outer lines, 8 segments each');
    for (const c of faint) {
      assert.equal(c.globalAlpha, 0.5);
      assert.equal(c.strokeStyle, 'colour--fg', 'the ground\'s colour');
      assert.equal(c.lineWidth, 0.8);
    }
    assert.equal(ctx.globalAlpha, 1, 'opaque again after the lines');
    // the tracks themselves: the same colour, opaque and 1.4 wide (the tyres share the colour: counted against no ground lines)
    const tracks = list => list.filter(c => c.strokeStyle === 'colour--fg' && c.globalAlpha === 1 && c.lineWidth === 1.4).length;
    assert.equal(tracks(all) - tracks(strokes({ lines: [[], []], cross: [] })), 2 * 8);
    // without outer: no faint stroke at all
    assert.equal(strokes({ lines: g.lines, cross: g.cross }).filter(c => c.globalAlpha !== 1).length, 0);
    const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
    assert.match(src, /colours\.groundside = colours\.ground;/);
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
});

test('drive round 125: with crossShape each cross line is eight grid segments through its nine points and the middle line goes through the fifth points; without, as before', () => {
  const g = besideGround();
  // each cross line bent: a crown, its middle up 3 cm, the other points on a parabola between, the ends the cross line's own
  g.crossShape = g.cross.map(([a, b]) => Array.from({ length: 9 }, (_, j) => {
    const t = j / 8;
    return j === 0 ? a : j === 8 ? b : [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]) + 0.12 * t * (1 - t), a[2] + t * (b[2] - a[2])];
  }));
  const copy = JSON.parse(JSON.stringify(g));
  const plain = buildScene({ ...scene, pose: IDENTITY, ground: { lines: g.lines, cross: g.cross, kinds: null } });
  const segs = buildScene({ ...scene, pose: IDENTITY, ground: g });
  const grid = segs.filter(s => s.kind === 'grid');
  assert.deepEqual(grid, [
    // each cross line through its nine points, in place of its one straight segment
    ...g.crossShape.flatMap(pts => pts.slice(1).map((b, i) => ({ a: pts[i], b, kind: 'grid', width: 0.6 }))),
    // the middle line through the fifth points
    ...g.crossShape.slice(1).map((pts, i) => ({ a: g.crossShape[i][4], b: pts[4], kind: 'grid', width: 0.6 })),
    // the pieces out to the outer strip from the cross line's own ends
    ...g.cross.flatMap((c, i) => [0, 1].map(side => ({ a: c[side], b: g.crossOuter[i][side], kind: 'grid', width: 0.6 }))),
  ]);
  assert.equal(grid.length, 5 * 8 + 4 + 2 * 5, 'eight segments per cross line, the middle line, two pieces per cross line');
  // the tracks, the outer strips and everything else exactly as without crossShape
  const { crossShape, ...without } = g;
  const before = buildScene({ ...scene, pose: IDENTITY, ground: without });
  assert.deepEqual(segs.filter(s => s.kind !== 'grid'), before.filter(s => s.kind !== 'grid'));
  assert.deepEqual(segs.filter(s => s.kind !== 'grid' && s.kind !== 'groundside'), plain.filter(s => s.kind !== 'grid'));
  // without crossShape (undefined or null): one straight segment per cross line and the midpoints, as before
  const mid = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (const w of [without, { ...without, crossShape: null }]) {
    assert.deepEqual(buildScene({ ...scene, pose: IDENTITY, ground: w }).filter(s => s.kind === 'grid'), [
      ...g.cross.map(([a, b]) => ({ a, b, kind: 'grid', width: 0.6 })),
      ...g.cross.slice(1).map((c, i) => ({ a: mid(g.cross[i]), b: mid(c), kind: 'grid', width: 0.6 })),
      ...g.cross.flatMap((c, i) => [0, 1].map(side => ({ a: c[side], b: g.crossOuter[i][side], kind: 'grid', width: 0.6 }))),
    ]);
  }
  assert.deepEqual(g, copy, 'the given ground is not changed');
  // the doc comment says what scene.ground takes
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /crossShape: \[\[nine points\]/);
});

test('drive round 97: Angles ×10 is gone: toe and camber are drawn at their real size, and buildScene takes the scene only', () => {
  const angles = (toeOut, camber) => ({ 1: { toeOut, camber }, [-1]: { toeOut, camber } });
  const at = a => ({ ...scene, pose: IDENTITY, axles: { ...scene.axles, front: { ...scene.axles.front, angles: a } } });
  const deg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;
  const [w0] = wheels(buildScene(at(angles(0, 0))));
  const [wc] = wheels(buildScene(at(angles(0, 2))));
  const [wt] = wheels(buildScene(at(angles(1, 0))));
  assert.ok(Math.abs(deg(wc.up, w0.up) - 2) < 1e-6, `camber 2 degrees: ${deg(wc.up, w0.up)}`);
  assert.ok(Math.abs(deg(wt.fwd, w0.fwd) - 1) < 1e-6, `toe 1 degree: ${deg(wt.fwd, w0.fwd)}`);
  assert.equal(buildScene.length, 1, 'one parameter');
  for (const f of ['js/setups/view3d.js', 'js/setups/page.js']) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/exaggerat|id: 'exag'|Angles ×10/.test(src), f);
  }
});

// drive round 109: the centre-of-mass point of a dashed line holds the hand it has
function handView() {
  const v = Object.create(View3D.prototype);
  // the front axle line seen from the front: 400 px wide across the screen, the point in the middle at x = 500
  const canvas = { clientWidth: 1000, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {} };
  Object.assign(v, { canvas, mode: 'push', pointers: new Map(), grab: null, slid: [] });
  v.project = p => [500 - p[0] * 250, 300 - p[1] * 100];
  v.liftPoint = (x, z) => [x, 0, z];
  v.handles = () => {
    const line = { kind: 'front', from: [0.8, 1], to: [-0.8, 1] };
    line.ends = [v.liftPoint(...line.from), v.liftPoint(...line.to)];
    return { wheels: [], lines: [line], cg: [{ x: 0, z: 1, at: v.liftPoint(0, 1), line: 'front', cg: true }] };
  };
  v.onSlide = (x, z) => v.slid.push([x, z]);
  v.draw = () => {};
  v.grabAt = px => v.down({ button: 0, pointerId: 1, clientX: px, clientY: 300 });
  v.release = () => v.up({ pointerId: 1 });
  return v;
}
const onPoint = v => Math.abs(v.grab.x) < 1e-9;
const alongLine = (px) => 0.8 - 1.6 * (px - 300) / 400; // the line's x under the pointer at px

test('round 109: grabbed on the centre-of-mass point, the hand stays on it to 30 px and leaves it beyond', () => {
  const v = handView();
  v.grabAt(502);
  assert.ok(v.grab.held && onPoint(v), 'the grab took the point');
  v.slideAlongLine(525);
  assert.ok(onPoint(v), '25 px to the side: still on the point');
  v.slideAlongLine(530);
  assert.ok(onPoint(v), '30 px: still on the point');
  v.slideAlongLine(531);
  assert.ok(!onPoint(v) && Math.abs(v.grab.x - alongLine(531)) < 1e-9, '31 px: it follows the pointer along the line');
});

test('round 109: a hand that left the point takes it again only within 9 px, then holds to 30 px again', () => {
  const v = handView();
  v.grabAt(500);
  v.slideAlongLine(540);
  assert.ok(!onPoint(v));
  v.slideAlongLine(520);
  assert.ok(!onPoint(v) && Math.abs(v.grab.x - alongLine(520)) < 1e-9, 'back at 20 px: not on the point');
  v.slideAlongLine(509);
  assert.ok(onPoint(v), 'back within 9 px: on the point again');
  v.slideAlongLine(525);
  assert.ok(onPoint(v), 'out to 25 px: still on it');
});

test('round 109: a grab elsewhere on the line takes the point within 9 px and holds it to 30 px on the far side', () => {
  const v = handView();
  v.grabAt(350);
  assert.ok(!v.grab.held);
  v.slideAlongLine(480);
  assert.ok(!onPoint(v), '20 px before the point: not on it');
  v.slideAlongLine(492);
  assert.ok(onPoint(v), 'within 9 px: taken');
  v.slideAlongLine(525);
  assert.ok(onPoint(v), '25 px past it: held');
  v.slideAlongLine(531);
  assert.ok(!onPoint(v), '31 px past it: left');
});

test('round 109: a new grab away from the point does not start held, after one that was on it', () => {
  const v = handView();
  v.grabAt(500);
  assert.ok(v.grab.held);
  v.release();
  assert.equal(v.grab, null);
  v.grabAt(350);
  assert.ok(v.grab && !v.grab.held, 'the new grab starts off the point');
  v.slideAlongLine(520);
  assert.ok(!onPoint(v), '20 px away: not held by the earlier grab');
});

// ------------------------------------------------------------------ drive round 111: the floor and the ride heights from the body mesh

/** What a scene draws that it does not draw without a floor: the floor's segments. */
function floorOf(sc) {
  const key = s => JSON.stringify([s.kind, s.width, s.a, s.b]);
  const without = buildScene({ ...sc, car: { ...sc.car, floor: null } }).map(key);
  return buildScene(sc).filter(s => { const i = without.indexOf(key(s)); if (i < 0) return true; without.splice(i, 1); return false; });
}
/** A body-frame point as the view puts it at rest: up from the wheel-centre line to the origin (-BaseY), then y. */
const viewPoint = (sc, x, y, z) => {
  const L = layout(sc), { baseY } = sc.car;
  return [x, L.bodyY(z) - (baseY.rear + (baseY.front - baseY.rear) * (z - L.zr) / (L.zf - L.zr)) + y, z];
};

test('drive round 111 (round 124, round 129): the Stratos\' floor is its five lanes, a line along each and the lines across, and its labels are its ride heights there', () => {
  const { floor, floorLanes: lanes } = scene.car, u = json('setups-data/lancia-stratos.json').body.underside;
  assert.deepEqual([floor.zRear, floor.zFront, floor.halfWidth, floor.slope], [u.zRear, u.zFront, u.halfWidth, 0]);
  // the plane still touches the lowest centre value of the mesh between the axles (the figures stand on it)
  const zf = layout(scene).zf, zr = layout(scene).zr;
  assert.equal(floor.y0, Math.min(...u.profile.filter(r => r[2] !== null && r[0] >= zr && r[0] <= zf).map(r => r[2])));
  const segs = floorOf(scene);
  assert.ok(segs.every(s => s.kind === 'chassis' && s.width === 0.8 && s.floor === true));
  // a line along the car per lane (its points less one), and the lines across, a piece between each two lanes with a point
  const along = lanes.reduce((n, l) => n + Math.max(0, l.profile.length - 1), 0);
  assert.equal(segs.filter(s => s.a[0] === s.b[0]).length, along);
  assert.ok(segs.length - along >= 4 * 8, `${segs.length - along} pieces across`);
  // the labels: the board's profile above the ground at each axle, both sides, 74 mm front and 82 mm rear (as on the centre
  // strip in round 124; 68 and 67 mm on the plane before)
  const labels = rideLabels(scene);
  assert.deepEqual(labels.map(l => [l.axle, l.side, l.text]),
    [['front', 1, '74 mm'], ['front', -1, '74 mm'], ['rear', 1, '82 mm'], ['rear', -1, '82 mm']]);
  for (const l of labels) {
    const h = scene.axles[l.axle].m.rideHeight;
    assert.ok(Math.abs(l.at[1] - h / 2) < 1e-12, 'half way up the marker');
    // the marker: from the ground to the floor's height there, outboard of the tyre
    const mark = buildScene(scene).filter(s => s.kind === 'mark' && s.a[2] === l.at[2] && s.a[0] === l.at[0] && s.a[1] === 0);
    assert.equal(mark.length, 1);
    assert.ok(Math.abs(mark[0].b[1] - h) < 1e-12);
  }
  // with a pose: no markers, no labels drawn (the View draws none), but the floor, placed with the car
  assert.equal(floorOf({ ...scene, pose: IDENTITY }).length, segs.length);
});

test('drive round 111: a scene whose car has no floor draws none and does not throw', () => {
  const bare = { ...scene, car: { ...scene.car, floor: undefined } }, n = floorOf(scene).length;
  const segs = buildScene(bare);
  assert.ok(n > 4);
  assert.equal(segs.length, buildScene(scene).length - n);
  assert.equal(buildScene({ ...bare, pose: IDENTITY }).length, buildScene({ ...scene, pose: IDENTITY }).length - n);
  // no rideRef either: no markers and no labels
  const none = { ...scene, car: { ...scene.car, floor: undefined, rideRef: undefined } };
  assert.equal(buildScene(none).filter(s => s.kind === 'mark').length, 0);
  assert.deepEqual(rideLabels(none), []);
});

test('drive round 112 fix 1, since drive round 121: a ride-height label reads the plane\'s height, negative under the ground with the page\'s minus sign: 3 mm under reads "−3 mm", 12.4 mm above reads "12 mm"', () => {
  // the body's height at each wheel (what the page hands over while the body is pressed) put so the floor sits 3 mm
  // under the ground at the front axle and 12.4 mm above it at the rear
  const at = { front: -0.003, rear: 0.0124 };
  const heights = w => ({ 1: at[w] - scene.car.rideRef[w], [-1]: at[w] - scene.car.rideRef[w] });
  const pressed = { ...scene, axles: Object.fromEntries(['front', 'rear'].map(w => [w, { ...scene.axles[w], heights: heights(w) }])) };
  const labels = rideLabels(pressed);
  assert.deepEqual(labels.map(l => [l.axle, l.side, l.text]),
    [['front', 1, '−3 mm'], ['front', -1, '−3 mm'], ['rear', 1, '12 mm'], ['rear', -1, '12 mm']]);
  // the label stays half way up the real height, and the marker goes down to it
  for (const l of labels) assert.ok(Math.abs(l.at[1] - at[l.axle] / 2) < 1e-12, `${l.axle} ${l.side}: ${l.at[1]}`);
  const marks = buildScene(pressed).filter(s => s.kind === 'mark' && s.a[1] === 0 && s.a[2] === layout(scene).zf);
  assert.equal(marks.length, 2);
  for (const m of marks) assert.ok(Math.abs(m.b[1] - at.front) < 1e-12, `${m.b[1]}`);
  // a hair under the ground, and exactly on it: "0 mm", never "-0 mm" nor "−0 mm"
  for (const h of [-0.0004, -0.0005 + 1e-9, 0, -0]) {
    const flat = { ...scene, axles: { ...pressed.axles, front: { ...scene.axles.front, heights: { 1: h - scene.car.rideRef.front, [-1]: h - scene.car.rideRef.front } } } };
    assert.deepEqual(rideLabels(flat).filter(l => l.axle === 'front').map(l => l.text), ['0 mm', '0 mm'], `${h}`);
  }
});

test('drive round 121: the labels: the minus sign is page.js signed\'s; the ground\'s give (axles[w].give[side], since round 121 fix 1 per label) is raised away from its label, the marker and `at` keep the real height', () => {
  // the page's signed writes U+2212
  const src = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  const signed = new Function(`${src.match(/\nconst signed = [\s\S]*?\n};\n/)[0]}\nreturn signed;`)();
  assert.equal(signed(-78), '−78');
  // one give for every label here (the page works out one per label: floorContact)
  const with_ = (at, d) => ({ ...scene, axles: Object.fromEntries(['front', 'rear'].map(w =>
    [w, { ...scene.axles[w], heights: { 1: at[w] - scene.car.rideRef[w], [-1]: at[w] - scene.car.rideRef[w] }, ...(d === undefined ? {} : { give: { 1: d, [-1]: d } }) }])) });
  // pressed flat onto its lowest point, 2 mm into the ground there: "0 mm", not "−2 mm"; the other axle 2 mm higher too
  const flat = rideLabels(with_({ front: -0.002, rear: 0.03 }, 0.002));
  assert.deepEqual(flat.map(l => l.text), ['0 mm', '0 mm', '32 mm', '32 mm']);
  for (const l of flat) assert.ok(Math.abs(l.at[1] - (l.axle === 'front' ? -0.002 : 0.03) / 2) < 1e-12, 'at: the real height');
  const marks = buildScene(with_({ front: -0.002, rear: 0.03 }, 0.002)).filter(s => s.kind === 'mark' && s.a[1] === 0 && s.a[2] === layout(scene).zf);
  for (const m of marks) assert.ok(Math.abs(m.b[1] + 0.002) < 1e-12, 'the marker: the real height');
  // a 306 pressed down at the rear: the plane 85 mm under the ground there, the give 7 mm: "−78 mm"; the signs are the page's
  const rear = rideLabels(with_({ front: 0.05, rear: -0.085 }, 0.007)).filter(l => l.axle === 'rear');
  assert.deepEqual(rear.map(l => l.text), [`${signed(-78)} mm`, `${signed(-78)} mm`]);
  // a depth that takes the height to a hair under 0: "0 mm", never "−0 mm"
  assert.deepEqual(rideLabels(with_({ front: -0.0024, rear: 0.03 }, 0.002)).filter(l => l.axle === 'front').map(l => l.text), ['0 mm', '0 mm']);
  // no depth given: 0
  assert.deepEqual(rideLabels(with_({ front: -0.002, rear: 0.03 }, undefined)).map(l => l.text), ['−2 mm', '−2 mm', '30 mm', '30 mm']);
});

test('drive round 121 fix 1: each label is raised by its own give (axles[w].give[side]), not by one depth for all; none given: 0; the old scene.floorDepth is not read', () => {
  const at = { front: -0.0012, rear: -0.0008 };
  const sc = { ...scene, floorDepth: 0.5, axles: Object.fromEntries(['front', 'rear'].map(w => [w, { ...scene.axles[w],
    heights: { 1: at[w] - scene.car.rideRef[w], [-1]: at[w] - scene.car.rideRef[w] },
    give: w === 'front' ? { 1: 0.0012, [-1]: 0.0012 } : { 1: 0.0008 } }])) };
  // front and rear left each raised by their own depth: 0 mm; the rear right has none: its real height
  assert.deepEqual(rideLabels(sc).map(l => [l.axle, l.side, l.text]), [['front', 1, '0 mm'], ['front', -1, '0 mm'], ['rear', 1, '0 mm'], ['rear', -1, '−1 mm']]);
});

/**
 * Drive round 129: hand-made lanes (b = 0.6) over twelve rows: lane 0 without the first and the last row, lanes 1 and 2 on
 * every row, lane 3 without the sixth (z 0.2), lane 4 empty. -> [{ x, profile }]
 */
const ROWS = [-1.9, -1.4, -1, -0.6, -0.2, 0.2, 0.6, 1, 1.4, 1.8, 2.1, 2.3];
function handLanes() {
  const has = [i => i > 0 && i < 11, () => true, () => true, i => i !== 5, () => false];
  return has.map((on, k) => ({ x: (k - 2) * 0.4 * 0.6, profile: ROWS.flatMap((z, i) => (on(i) ? [{ z, y: -0.3 + 0.01 * ((i + k) % 3) }] : [])) }));
}

test('drive round 129: a car with lanes (car.floorLanes) draws a line along the car per lane through its points at its x, and lines across at the first row, the last and every fifth between, each through the lanes with a point at that row in lane order; an empty lane is not drawn; placed with the body', () => {
  const lanes = handLanes(), car = { ...scene.car, floorLanes: lanes }, sc = { ...scene, car };
  const segs = floorOf(sc);
  assert.ok(segs.every(s => s.kind === 'chassis' && s.width === 0.8 && s.floor === true));
  const P = (x, q) => viewPoint(sc, x, q.y, q.z);
  const lines = lanes.flatMap(l => l.profile.slice(1).map((q, i) => ({ a: P(l.x, l.profile[i]), b: P(l.x, q) })));
  assert.equal(lines.length, 9 + 11 + 11 + 10);
  // rows 0, 5, 10 and 11: lanes 1 to 3 (lane 0 has no first row); lanes 0 to 2 (lane 3 has no sixth); lanes 0 to 3; 1 to 3
  const at = (k, i) => lanes[k].profile.find(q => q.z === ROWS[i]);
  const cross = [[0, [1, 2, 3]], [5, [0, 1, 2]], [10, [0, 1, 2, 3]], [11, [1, 2, 3]]]
    .flatMap(([i, ks]) => ks.slice(1).map((k, j) => ({ a: P(lanes[ks[j]].x, at(ks[j], i)), b: P(lanes[k].x, at(k, i)) })));
  samePoints(segs, [...lines, ...cross], 1e-12, 'lanes');
  // the body's own pose in press and lift moves it as the rest of the body
  const b = { y: -0.02, p: 0.01, r: -0.005 };
  samePoints(floorOf({ ...sc, body: b }), [...lines, ...cross].map(({ a, b: e }) => ({ a: [a[0], a[1] + b.y + b.p * a[2] + b.r * a[0], a[2]], b: [e[0], e[1] + b.y + b.p * e[2] + b.r * e[0], e[2]] })), 1e-12, 'moved');
  // a replay pose places it with the car
  const pose = { R: rotation([0.12, 0.4, 0.08]), t: [0.5, 0.1, -2] };
  samePoints(floorOf({ ...sc, pose }), [...lines, ...cross].map(({ a, b: e }) => ({ a: apply(pose, a), b: apply(pose, e) })), 1e-12, 'posed');
  // a car without a floor draws none, nor one without lanes or with every lane empty; the marker is the car's rideRef
  assert.equal(floorOf({ ...sc, car: { ...car, floor: null } }).length, 0);
  assert.equal(floorOf({ ...sc, car: { ...car, floorLanes: null } }).length, 0);
  assert.equal(floorOf({ ...sc, car: { ...car, floorLanes: undefined } }).length, 0);
  assert.equal(floorOf({ ...sc, car: { ...car, floorLanes: lanes.map(l => ({ ...l, profile: [] })) } }).length, 0);
  assert.deepEqual(buildScene(sc).filter(s => s.kind === 'mark'), buildScene(scene).filter(s => s.kind === 'mark'));
  // one lane alone: its line, no line across (fewer than two lanes at every row)
  const one = floorOf({ ...sc, car: { ...car, floorLanes: lanes.map((l, k) => (k === 2 ? l : { ...l, profile: [] })) } });
  assert.equal(one.length, 11);
  assert.ok(one.every(s => s.a[0] === 0 && s.b[0] === 0));
});

// ------------------------------------------------------------------ drive round 122: the part of the floor on the ground in red

/** A lane's height at z, on the straight line between its points (what the test expects the red stretch to follow). */
const profileY = (profile, z) => {
  const i = profile.findIndex(q => q.z >= z), a = profile[Math.max(0, i - 1)], b = profile[Math.max(1, i)];
  return a.y + (b.y - a.y) * (z - a.z) / (b.z - a.z);
};

test('drive round 122 (round 129: per lane): a touching point (scene.touching) draws its own lane\'s line red within 0.1 m each way along that lane\'s points, cut at the lane\'s end; a line across red between two neighbouring lanes where both are red at its row', () => {
  // the middle lane's points 0.05 m apart between -1 and 1, then two 0.4 m apart; lane 1 the same rows, lane 3 0.1 m apart
  const mid = [...Array.from({ length: 41 }, (_, i) => ({ z: -1 + i * 0.05, y: -0.3 + 0.004 * (i % 4) })), { z: 1.4, y: -0.28 }, { z: 1.8, y: -0.25 }];
  const lanes = [{ x: -0.48, profile: [] }, { x: -0.24, profile: mid.map(q => ({ ...q, y: q.y + 0.01 })) }, { x: 0, profile: mid },
    { x: 0.24, profile: Array.from({ length: 21 }, (_, i) => ({ z: -1 + i * 0.1, y: -0.29 })) }, { x: 0.48, profile: [] }];
  const sc = { ...scene, car: { ...scene.car, floorLanes: lanes } };
  const P = (k, z) => viewPoint(sc, lanes[k].x, profileY(lanes[k].profile, z), z);
  const touchOf = s => buildScene(s).filter(q => q.kind === 'touch');
  assert.ok(touchOf(sc).length === 0);
  // one point of the middle lane at z = 0 (index 20): that lane from -0.1 to 0.1 through its points -0.05, 0, 0.05
  const one = touchOf({ ...sc, touching: [{ x: 0, z: mid[20].z, side: 0, lane: 2 }] });
  const zs = [-0.1, -0.05, 0, 0.05, 0.1].map(d => mid[20].z + d);
  samePoints(one, zs.slice(1).map((z, i) => ({ a: P(2, zs[i]), b: P(2, z) })), 1e-9, 'the middle lane, at z 0');
  assert.ok(one.every(s => s.width === 2.4 && s.floor === true), 'width 2.4, the floor\'s');
  // between two points 0.4 m apart (z = 1.4): the lane's line from 1.3 to 1.5, through the point at 1.4
  const wide = touchOf({ ...sc, touching: [{ x: 0, z: 1.4, side: 0, lane: 2 }] });
  samePoints(wide, [{ a: P(2, 1.3), b: P(2, 1.4) }, { a: P(2, 1.4), b: P(2, 1.5) }], 1e-9, 'at z 1.4');
  // at the lane's end (the nose, z = 1.8): cut there; lane 3 ends at z 1: cut at its own end, not the others'
  samePoints(touchOf({ ...sc, touching: [{ x: 0, z: 1.8, side: 0, lane: 2 }] }), [{ a: P(2, 1.7), b: P(2, 1.8) }], 1e-9, 'the nose');
  samePoints(touchOf({ ...sc, touching: [{ x: 0.24, z: 1, side: 1, lane: 3 }] }), [{ a: P(3, 0.9), b: P(3, 1) }], 1e-9, 'lane 3\'s end');
  // two neighbouring lanes red at a row with a line across (row 0 of 41 + 2 + ... : z -1, the first): its piece between them
  // red, the other pieces grey; one lane red alone: no red across
  const cross = (k0, k1, z) => s => s.a[0] === lanes[k0].x && s.b[0] === lanes[k1].x && s.a[2] === z && s.b[2] === z;
  const both = buildScene({ ...sc, touching: [{ x: 0, z: -1, side: 0, lane: 2 }, { x: 0.24, z: -1, side: 1, lane: 3 }] });
  assert.deepEqual(both.filter(cross(2, 3, -1)).map(s => [s.kind, s.width]), [['touch', 2.4]]);
  assert.deepEqual(both.filter(cross(1, 2, -1)).map(s => s.kind), ['chassis']);
  const alone = buildScene({ ...sc, touching: [{ x: 0, z: -1, side: 0, lane: 2 }] });
  assert.deepEqual([cross(1, 2, -1), cross(2, 3, -1)].map(f => alone.filter(f).map(s => s.kind)), [['chassis'], ['chassis']]);
  // red at the row from a point 0.1 m away (the stretch reaches it, ends included); 0.15 m away: not
  const near_ = buildScene({ ...sc, touching: [{ x: 0, z: -0.9, side: 0, lane: 2 }, { x: 0.24, z: -0.9, side: 1, lane: 3 }] });
  assert.deepEqual(near_.filter(cross(2, 3, -1)).map(s => s.kind), ['touch']);
  const far = buildScene({ ...sc, touching: [{ x: 0, z: -0.85, side: 0, lane: 2 }, { x: 0.24, z: -0.8, side: 1, lane: 3 }] });
  assert.deepEqual(far.filter(cross(2, 3, -1)).map(s => s.kind), ['chassis']);
  // placed with the body exactly as the floor is
  const b = { y: -0.02, p: 0.01, r: -0.005 };
  const lift = p => [p[0], p[1] + b.y + b.p * p[2] + b.r * p[0], p[2]];
  samePoints(touchOf({ ...sc, body: b, touching: [{ x: 0, z: 1.4, side: 0, lane: 2 }] }), wide.map(s => ({ a: lift(s.a), b: lift(s.b) })), 1e-12, 'moved');
  // every line that is not the floor's as without any touch
  const t = { ...sc, touching: [{ x: 0, z: 1.4, side: 0, lane: 2 }] }, key = s => JSON.stringify([s.kind, s.width, s.a, s.b]);
  const others = x => { const f = floorOf(x).map(key); return buildScene(x).map(key).filter(k => { const i = f.indexOf(k); if (i < 0) return true; f.splice(i, 1); return false; }); };
  assert.deepEqual(others(t), others(sc));
});

/**
 * Drive round 122 fix 1: the floor's pieces along the line at x (rear to front): each { z0, z1, kind, a, b }, the line's
 * grey segments and the red ones on it (both ends at x; not the lines across, which go from one lane to another).
 */
const railPieces = (segs, x) => segs.filter(s => s.a[0] === x && s.b[0] === x && (s.kind === 'chassis' || s.kind === 'touch'))
  .map(s => ({ z0: Math.min(s.a[2], s.b[2]), z1: Math.max(s.a[2], s.b[2]), kind: s.kind, a: s.a[2] < s.b[2] ? s.a : s.b, b: s.a[2] < s.b[2] ? s.b : s.a }))
  .sort((p, q) => p.z0 - q.z0);

/** Whether the pieces cover the line from z0 to z1 once: each starts exactly where the one before ends (the same point). */
function coversOnce(pieces, z0, z1, what) {
  assert.equal(pieces[0].z0, z0, `${what}: from the line's first point`);
  assert.equal(pieces.at(-1).z1, z1, `${what}: to its last`);
  pieces.forEach((p, i) => {
    assert.ok(p.z1 > p.z0, `${what} ${i}: not empty`);
    if (i) assert.deepEqual(p.a, pieces[i - 1].b, `${what} ${i}: starts where the one before ends`);
  });
}

test('drive round 122 fix 1 (round 129: per lane): on the 306\'s lanes the red stretch replaces a lane\'s grey line over it: no grey piece inside a red one, together they cover the lane once; its ends on the lane\'s rows exactly; two stretches that overlap drawn once; the other lanes as without', () => {
  // the 306's real lanes, rows 0.1 m apart: z ± 0.1 from -1.45 drifts a floating step off the rows -1.55 and -1.35
  const lanes = floorLanes(json('setups-data/peugeot-306-ii-maxi-1997.json').body), k = 4, lane = lanes[k], x = lane.x, profile = lane.profile;
  const sc = { ...scene, car: { ...scene.car, floorLanes: lanes } };
  const [z0, z1] = [profile[0].z, profile.at(-1).z], row = z => profile.find(q => Math.abs(q.z - z) < 1e-6);
  assert.notEqual(-1.45 + 0.1, row(-1.35).z, 'the drift the test is about');
  const pieces = touching => railPieces(buildScene({ ...sc, touching }), x);
  // one point at z = -1.45 on lane 4: red from the row -1.55 to the row -1.35, grey before and after, once
  const one = pieces([{ x, z: -1.45, side: 1, lane: k }]);
  coversOnce(one, z0, z1, 'one');
  const red = one.filter(p => p.kind === 'touch');
  assert.deepEqual([red[0].z0, red.at(-1).z1], [row(-1.55).z, row(-1.35).z]);
  assert.equal(red[0].a[2], row(-1.55).z);
  assert.ok(red.every(p => p.z0 >= row(-1.55).z && p.z1 <= row(-1.35).z) && red.length === 2);
  assert.ok(one.filter(p => p.kind === 'chassis').every(p => p.z1 <= row(-1.55).z || p.z0 >= row(-1.35).z), 'no grey inside the red');
  // its ends sit on the lane's rows: the same points the grey pieces next to them end at (their own y)
  const P = q => viewPoint(sc, x, q.y, q.z);
  near(red[0].a, P(row(-1.55)), 0, 'the rear end'); near(red.at(-1).b, P(row(-1.35)), 0, 'the front end');
  // the other lanes all grey, as without any touch
  for (const other of lanes.filter((l, j) => j !== k && l.profile.length)) {
    assert.deepEqual(railPieces(buildScene({ ...sc, touching: [{ x, z: -1.45, side: 1, lane: k }] }), other.x), railPieces(buildScene(sc), other.x));
  }
  coversOnce(railPieces(buildScene(sc), x), z0, z1, 'no touch');
  // two points 0.1 m apart on one lane: one red stretch from -1.55 to -1.25, each place drawn once
  const two = pieces([{ x, z: -1.45, side: 1, lane: k }, { x, z: -1.35, side: 1, lane: k }]);
  coversOnce(two, z0, z1, 'two');
  const red2 = two.filter(p => p.kind === 'touch');
  assert.deepEqual([red2[0].z0, red2.at(-1).z1, red2.length], [row(-1.55).z, row(-1.25).z, 3]);
});

test('drive round 122 (round 129: per lane): nothing touching, nothing handed over or no floor: no red line, the scene as without', () => {
  const sc = scene, L = layout(sc), x = sc.car.floorLanes[4].x;
  const touchOf = s => buildScene(s).filter(q => q.kind === 'touch');
  assert.deepEqual(touchOf({ ...sc, touching: [] }), []);
  assert.deepEqual(touchOf(sc), []);
  assert.deepEqual(touchOf({ ...sc, car: { ...sc.car, floor: null }, touching: [{ x, z: L.zr, side: 1, lane: 4 }] }), []);
  assert.deepEqual(buildScene({ ...sc, touching: [] }), buildScene(sc));
  // and a touching point does draw red on the Stratos's lanes
  assert.ok(touchOf({ ...sc, touching: [{ x, z: L.zr, side: 1, lane: 4 }] }).length > 0);
});

/** The view's strokes after a draw: each [colour, alpha, width, x0, y0, x1, y1], in the order drawn. */
function strokesOf(view, calls) {
  calls.length = 0; view.draw();
  const out = [];
  calls.forEach((c, i) => {
    if (c.fn !== 'stroke') return;
    const m = calls.slice(0, i).findLast(q => q.fn === 'moveTo'), l = calls.slice(0, i).findLast(q => q.fn === 'lineTo');
    out.push([c.strokeStyle, c.globalAlpha, c.lineWidth, ...m.args, ...l.args]);
  });
  return out;
}

function withCanvas(fn) {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    fn(new View3D({ getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 }), calls);
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
}

test('drive round 122 (round 129: per lane): the touch lines are drawn in the alert colour (the grounded labels\' red), opaque, 2.4 wide; no other line changes colour', () => {
  withCanvas((view, calls) => {
    const L = layout(scene), lanes = scene.car.floorLanes;
    const strokes = touching => { view.set({ ...scene, touching }); return strokesOf(view, calls).map(q => q.slice(0, 3)); };
    const touching = [3, 4].map(k => ({ x: lanes[k].x, z: L.zr, side: 1, lane: k }));
    const plain = strokes(undefined), red = strokes(touching);
    const touch = red.filter(([c, , w]) => c === 'colour--brake' && w === 2.4);
    // two stretches, and a red piece across between lanes 3 and 4 where a line across is in reach: as many red strokes as
    // the scene has touch segments
    const segs = buildScene({ ...scene, touching }).filter(q => q.kind === 'touch');
    assert.ok(segs.length >= 3, 'two stretches');
    assert.equal(touch.length, segs.length);
    assert.ok(touch.every(([, a]) => a === 1), 'opaque');
    assert.equal(plain.filter(([c, , w]) => c === 'colour--brake' && w === 2.4).length, 0);
    // no other line changes colour (the red takes the place of the grey pieces under it, so there are fewer of those)
    const kinds = new Set(plain.map(q => q.join(' ')));
    const rest = [...red]; for (const t of touch) rest.splice(rest.findIndex(q => q.join(' ') === t.join(' ')), 1);
    assert.ok(rest.every(q => kinds.has(q.join(' '))), 'no other colour');
    assert.ok(rest.length < plain.length);
  });
});

test('drive round 129: with showFloor false (the Floor checkbox unticked) the view draws no floor segment and no touch segment; every other stroke is the one the ticked view draws, in the same order; on at first, and on again as at first', () => {
  withCanvas((view, calls) => {
    assert.equal(view.showFloor, true, 'on at first');
    const L = layout(scene), lanes = scene.car.floorLanes, W = 800, H = 500;
    for (const touching of [undefined, [3, 4].map(k => ({ x: lanes[k].x, z: L.zr, side: 1, lane: k }))]) {
      view.set({ ...scene, touching });
      const on = strokesOf(view, calls);
      view.showFloor = false;
      const off = strokesOf(view, calls);
      view.showFloor = true;
      assert.deepEqual(strokesOf(view, calls), on, 'on again');
      // the floor's segments, as the view projects them: the strokes left out
      const floor = buildScene({ ...scene, touching }).filter(s => s.floor);
      assert.ok(floor.length > 50 && floor.every(s => s.kind === 'chassis' || s.kind === 'touch'));
      const ends = floor.map(s => [...view.project(s.a, W, H).slice(0, 2), ...view.project(s.b, W, H).slice(0, 2)].join(' '));
      const kept = on.filter(q => { const i = ends.indexOf(q.slice(3).join(' ')); if (i < 0) return true; ends.splice(i, 1); return false; });
      assert.equal(ends.length, 0, 'every floor segment was stroked when ticked');
      assert.deepEqual(off, kept, 'every other stroke the same, in the same order');
      assert.equal(off.filter(([c, , w]) => c === 'colour--brake' && w === 2.4).length, 0, 'no red');
      // buildScene itself does not read it: the scene's segments are the same either way
      view.showFloor = false;
      assert.deepEqual(buildScene({ ...scene, touching }), buildScene({ ...scene, touching }));
      view.showFloor = true;
    }
  });
});

test('drive round 117: the two arrows and their labels only with scene.arrows (the Arrows checkbox): off or missing, no travel arrow, no g arrow, neither label; on, all four', () => {
  const dir = [Math.sin(0.4), 0, Math.cos(0.4)];
  const pose = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0.1, 0.2, 0.3] };
  const moment = { ...scene, pose, travel: { dir, angle: 12.4 }, accel: { lat: 0.3, long: 0.4 }, brake: 1, car: { ...scene.car, boxes: [{ centre: [0, 0.1, -0.2], half: [0.8, 0.3, 1.5] }] } };
  const kinds = sc => buildScene(sc).reduce((n, x) => ({ ...n, [x.kind]: (n[x.kind] ?? 0) + 1 }), {});
  const on = { ...moment, arrows: true };
  assert.equal(kinds(on).travel, 3, 'the travel arrow');
  assert.equal(kinds(on).accel, 3, 'the g arrow');
  assert.equal(travelLabel(on).text, '12°');
  assert.equal(accelLabel(on).text, '0.50 g');
  for (const off of [{ ...moment, arrows: false }, moment, { ...moment, arrows: undefined }]) {
    assert.equal(kinds(off).travel, undefined, 'no travel arrow');
    assert.equal(kinds(off).accel, undefined, 'no g arrow');
    assert.equal(travelLabel(off), null, 'no slide angle label');
    assert.equal(accelLabel(off), null, 'no g label');
    // everything else as with the arrows: the same segments, the arrows' only left out
    assert.deepEqual(buildScene(off), buildScene(on).filter(x => x.kind !== 'travel' && x.kind !== 'accel'));
  }
  // documented with the arrows
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.arrows/);
});

// ------------------------------------------------------------------ drive round 120: the force label's pill, a grounded ride height in red

test('drive round 120, since drive round 121: rideLabels marks grounded from the scene only (axles[w].grounded[side], from the page\'s floor contact), never from the number', () => {
  const rest = rideLabels(scene);
  assert.ok(rest.length === 4 && rest.every(l => l.grounded === false), 'false at rest on a default setup');
  const at = (h, grounded) => rideLabels({ ...scene, axles: { ...scene.axles,
    front: { ...scene.axles.front, grounded, heights: { 1: h - scene.car.rideRef.front, [-1]: h - scene.car.rideRef.front } } } }).filter(l => l.axle === 'front');
  // reading 0 mm or under it is not grounded by itself, and a label grounded by the scene can read anything
  for (const [h, grounded, text, want] of [[0, undefined, '0 mm', [false, false]], [-0.003, undefined, '−3 mm', [false, false]],
    [-0.078, { 1: true, [-1]: false }, '−78 mm', [true, false]], [0.0124, { 1: false, [-1]: true }, '12 mm', [false, true]], [0, { 1: true, [-1]: true }, '0 mm', [true, true]]]) {
    assert.deepEqual(at(h, grounded).map(l => [l.text, l.grounded]), [[text, want[0]], [text, want[1]]], `${h}`);
  }
});

test('drive round 120: pillPlace keeps the whole pill 4 px inside the canvas and the text follows it', () => {
  const { pillPlace } = view3d;
  // free room: the text 12 px right of the dot, its baseline 10 px above it, the pill 5 px wider on the left and 14 px above the baseline
  assert.deepEqual(pillPlace([200, 150], 100, 800, 500), { x: 207, y: 126, tx: 212, ty: 140 });
  // near the right edge: the pill ends 4 px inside
  assert.deepEqual(pillPlace([780, 150], 100, 800, 500), { x: 696, y: 126, tx: 701, ty: 140 });
  // near the top edge
  assert.deepEqual(pillPlace([200, 20], 100, 800, 500), { x: 207, y: 4, tx: 212, ty: 18 });
  // near the left edge
  assert.deepEqual(pillPlace([-30, 150], 100, 800, 500), { x: 4, y: 126, tx: 9, ty: 140 });
  // near the bottom edge (the pill is 19 px high)
  assert.deepEqual(pillPlace([200, 520], 100, 800, 500), { x: 207, y: 477, tx: 212, ty: 491 });
});

test('drive round 120: a grounded ride-height label is drawn in the alert colour, the others in the mark colour', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    const view = new View3D({ getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 });
    // drive round 121: the front grounded by the scene, its 3 mm into the ground raised away (round 121 fix 1: each label's give)
    const at = { front: -0.003, rear: 0.0094 }, grounded = { front: { 1: true, [-1]: true }, rear: { 1: false, [-1]: false } };
    const heights = w => ({ 1: at[w] - scene.car.rideRef[w], [-1]: at[w] - scene.car.rideRef[w] });
    view.set({ ...scene, axles: Object.fromEntries(['front', 'rear'].map(w => [w, { ...scene.axles[w], heights: heights(w), grounded: grounded[w], give: { 1: 0.003, [-1]: 0.003 } }])) });
    calls.length = 0; view.draw();
    // each pill: a roundRect, then its stroke; the text right after
    const texts = calls.filter(c => c.fn === 'fillText' && / mm$/.test(c.args[0]));
    assert.deepEqual(texts.map(c => [c.args[0], c.fillStyle]), [['0 mm', 'colour--brake'], ['12 mm', 'colour--accent-text']]);
    for (const t of texts) {
      const rect = calls.slice(0, calls.indexOf(t)).filter(c => c.fn === 'roundRect').pop();
      const stroke = calls.slice(calls.indexOf(rect), calls.indexOf(t)).find(c => c.fn === 'stroke');
      assert.equal(stroke.strokeStyle, t.fillStyle, `${t.args[0]} border and text alike`);
      assert.equal(calls.slice(calls.indexOf(rect), calls.indexOf(t)).find(c => c.fn === 'fill').fillStyle, 'colour--bg', 'the fill stays the pill colour');
    }
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
});

test('drive round 120: the press force label is on a pill drawn last, after the ride-height labels', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    const view = new View3D({ getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 });
    view.set(scene);
    view.mode = 'push'; view.grab = { x: 0, z: 0 }; view.handForce = -800;
    calls.length = 0; view.draw();
    const words = calls.findIndex(c => c.fn === 'fillText' && /^press 800 N/.test(c.args[0]));
    assert.ok(words > 0, 'the words are drawn');
    assert.equal(words, calls.length - 1, 'the last call of the frame');
    assert.equal(calls[words].fillStyle, 'colour--accent-text');
    const rect = calls.map((c, i) => (c.fn === 'roundRect' ? i : -1)).filter(i => i >= 0).pop();
    assert.ok(rect < words && calls.slice(rect, words).some(c => c.fn === 'fill'), 'the pill is filled before its text');
    const lastRide = calls.map((c, i) => (c.fn === 'fillText' && / mm$/.test(c.args[0]) ? i : -1)).filter(i => i >= 0).pop();
    assert.ok(lastRide < rect, 'after the last ride-height label');
    assert.equal(calls.slice(rect, words).find(c => c.fn === 'fill').fillStyle, 'colour--bg');
    assert.equal(calls.slice(rect, words).find(c => c.fn === 'stroke').strokeStyle, 'colour--accent-text');
    // a force under 5 N: no label
    calls.length = 0; view.handForce = 3; view.draw();
    assert.ok(!calls.some(c => c.fn === 'fillText' && /press|lift/.test(c.args[0])));
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
});

// ------------------------------------------------------------------ drive round 121: the hand's force arrow to a real scale

test('drive round 134: forceArrowLength is 0 at 0, odd, 0.49 m at 10 kN, grows with the square root of the force', () => {
  const f = view3d.forceArrowLength;
  assert.equal(view3d.FORCE_ARROW_M, 0.49);
  assert.equal(view3d.FORCE_ARROW_REF_N, 10000);
  // the two old scales are gone
  assert.equal(view3d.FORCE_ARROW_PRESS_M_PER_KN, undefined);
  assert.equal(view3d.FORCE_ARROW_LIFT_M_PER_KN, undefined);
  assert.equal(view3d.FORCE_ARROW_M_PER_KN, undefined);
  assert.equal(f(0), 0);
  for (const kg of [50, 100, 500, 1000, 7600]) assert.equal(f(-kg * 9.81), -f(kg * 9.81), `${kg} kg odd`);
  for (const [kg, m] of [[50, 0.109], [100, 0.153], [500, 0.343], [1000, 0.485], [7600, 1.338]]) {
    assert.ok(Math.abs(f(kg * 9.81) - m) < 0.001, `${kg} kg: ${f(kg * 9.81)} m, not ${m}`);
  }
  let last = 0;
  for (let F = 1; F <= 80000; F *= 1.5) { assert.ok(f(F) > last, `${F} N rises`); last = f(F); }
  for (const F of [5, 300, 4000, 20000]) assert.ok(Math.abs(f(4 * F) / f(F) - 2) < 1e-12, `${F} N: four times the force, twice the arrow`);
});

test('drive round 134: the drawn arrow is forceArrowLength long, a press down and a lift up, the same way both ways', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    const view = new View3D({ getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 });
    view.set(scene);
    view.mode = 'push'; view.grab = { x: 0, z: 0 };
    // the arrow's shaft: the stroke 2.5 wide in the mark colour, from the dot to the tip
    const arrow = F => {
      view.handForce = F; calls.length = 0; view.draw();
      const i = calls.findIndex((c, k) => c.fn === 'lineTo' && calls[k - 1]?.fn === 'moveTo' && calls[k + 1]?.fn === 'stroke'
        && calls[k + 1].lineWidth === 2.5 && calls[k + 1].strokeStyle === 'colour--accent-text');
      assert.ok(i > 0, `${F} N: the arrow`);
      return { dot: calls[i - 1].args, tip: calls[i].args };
    };
    const at = view.liftPoint(0, 0), from = view.project(at, 800, 500);
    const lenOf = F => { const a = arrow(F); return Math.hypot(a.tip[0] - a.dot[0], a.tip[1] - a.dot[1]); };
    for (const F of [-981, -10000, -75000, 981, 5000, 30000]) {
      const { dot, tip } = arrow(F), want = view.project([at[0], at[1] + view3d.forceArrowLength(F), at[2]], 800, 500);
      assert.ok(Math.hypot(dot[0] - from[0], dot[1] - from[1]) < 1e-9, `${F} N: from the dot`);
      assert.ok(Math.hypot(tip[0] - want[0], tip[1] - want[1]) < 1e-9, `${F} N: tip at ${tip}, not ${want}`);
    }
    // 100 kg: a press and a lift of the same force are the same length, one down, one up (seen from the side)
    view.cam.yaw = Math.PI / 2; view.cam.pitch = 0;
    const down = arrow(-981), up = arrow(981);
    assert.ok(Math.abs(lenOf(-981) - lenOf(981)) < 1e-9, 'the same length both ways');
    assert.ok(down.tip[1] > down.dot[1] && up.tip[1] < up.dot[1], 'a press down, a lift up');
    // visible at low force: 100 kg is far longer than the old 2.6 px at 135 px per metre
    assert.ok(lenOf(981) > 3 * 0.02 * 0.981 * 135, 'a 100 kg arrow is well over the old one');
    // four times the force, twice the length
    assert.ok(Math.abs(lenOf(4 * 3000) / lenOf(3000) - 2) < 1e-9, 'four times, twice');
    // under 5 N: no arrow
    view.handForce = 4; calls.length = 0; view.draw();
    assert.ok(!calls.some(c => c.fn === 'stroke' && c.lineWidth === 2.5));
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
});

// ------------------------------------------------------------------ drive round 129 fix 1: a label reads its own side's lanes

test('drive round 129 fix 1: a ride-height label reads the lowest of its own side\'s lanes and the middle lane, each its ride value plus the body\'s height at that lane\'s x (between the axle\'s two wheels\' heights): a low lane on the left lowers the left label only, a low middle lane both, a rolled body each lane at its own height; without per-lane values, as before', () => {
  const L = layout(scene), half = scene.car.track.rear / 2, b = 0.6, x = k => (k - 2) * 0.4 * b;
  const lanes = ys => ys.map((y, k) => ({ x: x(k), lane: k, y }));
  const at = (rear, heights) => rideLabels({ ...scene, car: { ...scene.car, rideLanes: { front: scene.car.rideLanes.front, rear } },
    axles: { ...scene.axles, rear: { ...scene.axles.rear, ...(heights ? { heights } : {}) } } }).filter(l => l.axle === 'rear').map(l => [l.side, l.text]);
  const mm = y => { const n = Math.round(y * 1000); return `${n < 0 ? '−' : ''}${Math.abs(n)} mm`; }, body = L.bodyY(L.zr);
  // level lanes: both the same
  assert.deepEqual(at(lanes([-0.2, -0.2, -0.2, -0.2, -0.2])), [[1, mm(body - 0.2)], [-1, mm(body - 0.2)]]);
  // lane 4 (the left) 30 mm lower: the left label only
  assert.deepEqual(at(lanes([-0.2, -0.2, -0.2, -0.2, -0.23])), [[1, mm(body - 0.23)], [-1, mm(body - 0.2)]]);
  // lane 0 (the right) lower: the right label only
  assert.deepEqual(at(lanes([-0.25, -0.2, -0.2, -0.2, -0.2])), [[1, mm(body - 0.2)], [-1, mm(body - 0.25)]]);
  // the middle lane lower: both
  assert.deepEqual(at(lanes([-0.2, -0.2, -0.24, -0.2, -0.2])), [[1, mm(body - 0.24)], [-1, mm(body - 0.24)]]);
  // a lane without a value at the axle is left out
  assert.deepEqual(at(lanes([-0.2, -0.2, -0.24, -0.2, -0.2]).filter(l => l.lane !== 2)), [[1, mm(body - 0.2)], [-1, mm(body - 0.2)]]);
  // rolled: the wheels' heights 0.15 m (left) and 0.09 m (right); each lane at its own height on the line between them
  const heights = { 1: 0.15, [-1]: 0.09 }, h = xx => 0.09 + 0.06 * (xx + half) / (2 * half);
  const ys = [-0.2, -0.21, -0.2, -0.23, -0.2], low = side => Math.min(...lanes(ys).filter(l => l.x === 0 || Math.sign(l.x) === side).map(l => l.y + h(l.x)));
  assert.deepEqual(at(lanes(ys), heights), [[1, mm(low(1))], [-1, mm(low(-1))]]);
  assert.equal(mm(low(1)), mm(Math.min(-0.2 + h(0), -0.23 + h(x(3)), -0.2 + h(x(4)))));
  // the body's height at a wheel is its own: a lane at a wheel's x reads that wheel's height
  const atWheel = [{ x: half, lane: 4, y: -0.2 }, { x: -half, lane: 0, y: -0.2 }];
  assert.deepEqual(at(atWheel, heights), [[1, mm(0.15 - 0.2)], [-1, mm(0.09 - 0.2)]]);
  // without rideLanes (a hand-made scene): rideRef at each wheel's own height, as before
  const plain = rideLabels({ ...scene, car: { ...scene.car, rideLanes: undefined }, axles: { ...scene.axles, rear: { ...scene.axles.rear, heights } } });
  assert.deepEqual(plain.filter(l => l.axle === 'rear').map(l => [l.side, l.text]), [[1, mm(0.15 + scene.car.rideRef.rear)], [-1, mm(0.09 + scene.car.rideRef.rear)]]);
});

// ------------------------------------------------------------------ drive round 129 fix 1: the Crew checkbox

test('drive round 129 fix 1: crewSegs with people false leaves out the driver and the co-driver, the boxes as parts says; the view with showCrew false draws no stroke of the two people and every other stroke and pictogram as ticked, with Heavy parts on and off; on at first', () => {
  for (const parts of [true, false]) {
    const all = crewSegs(scene, parts), none = crewSegs(scene, parts, false), figures = all.length - none.length;
    assert.equal(figures, 90, 'the two figures');
    assert.deepEqual(none, all.slice(figures), 'the boxes as they are');
    assert.equal(none.length, parts ? 36 : 0);
    assert.deepEqual(crewSegs(scene, parts, true), all);
  }
  withCanvas((view, calls) => {
    assert.equal(view.showCrew, true, 'on at first');
    const W = 800, H = 500;
    view.set(scene);
    for (const parts of [true, false]) {
      view.showParts = parts;
      const on = strokesOf(view, calls);
      view.showCrew = false;
      const off = strokesOf(view, calls);
      view.showCrew = true;
      assert.deepEqual(strokesOf(view, calls), on, 'on again');
      // the two people's lines, as the view projects them: the strokes left out
      const people = crewSegs(scene, parts).slice(0, 90);
      const ends = people.map(s => [...view.project(s.a, W, H).slice(0, 2), ...view.project(s.b, W, H).slice(0, 2)].join(' '));
      const kept = on.filter(q => { const i = ends.indexOf(q.slice(3).join(' ')); if (i < 0) return true; ends.splice(i, 1); return false; });
      assert.equal(ends.length, 0, 'every line of the two people was stroked when ticked');
      assert.equal(on.length - kept.length, 90);
      assert.deepEqual(off, kept, 'every other stroke (the pictograms too) the same, in the same order');
    }
    view.showParts = true;
  });
});

// drive round 135: the hand's lift follows the mouse's travel on a curve, fine at the start, 1.4 times the travel
test('round 135: handLift is 0 at 0, 0.25 / 1.4 as steep at the start, odd, and rises with a slope between 0.25 / 1.4 and 1 / 1.4', () => {
  const { handLift, HAND_FINE_START, HAND_FINE_SPAN, HAND_TRAVEL } = view3d;
  assert.equal(HAND_TRAVEL, 1.4);
  assert.equal(HAND_FINE_START, 0.25);
  assert.equal(HAND_FINE_SPAN, 0.3);
  assert.equal(handLift(0), 0);
  const e = 1e-6;
  assert.ok(Math.abs(handLift(e) / e - 0.25 / 1.4) < 1e-4, `slope at 0: ${handLift(e) / e}`);
  for (const m of [0.01, 0.1, 0.5, 1.12, 2]) assert.equal(handLift(-m), -handLift(m));
  const h = 0.001;
  for (let m = 0; m < 3; m += h) {
    const slope = (handLift(m + h) - handLift(m)) / h;
    assert.ok(slope > 0.25 / 1.4 - 1e-3 && slope < 1 / 1.4 + 1e-3, `slope at ${m}: ${slope}`);
    assert.ok(handLift(m + h) > handLift(m), `rising at ${m}`);
  }
});

test('round 135: handLift values from the formula with the travel divided by 1.4, and far out the hand moves 1 / 1.4 as far', () => {
  const { handLift } = view3d;
  const f = a => a - 0.75 * 0.3 * (1 - Math.exp(-a / 0.3));
  for (const m of [0.1, 0.215, 0.5, 1.12]) assert.ok(Math.abs(handLift(m) - f(m / 1.4)) < 1e-12, `at ${m}`);
  assert.ok(Math.abs(handLift(1.4 * 0.215) - 0.10) < 0.003, `0.301 m: ${handLift(1.4 * 0.215)}`);
  assert.ok(Math.abs(handLift(1.4 * 1.12) - 0.9) < 0.01, `1.568 m reaches about 0.9 m: ${handLift(1.4 * 1.12)}`);
  assert.ok(Math.abs(handLift(1.4 * 0.72) - 0.5) < 0.02, `1.008 m reaches about 0.5 m: ${handLift(1.4 * 0.72)}`);
  const h = 1e-4, slope = (handLift(4 + h) - handLift(4)) / h;
  assert.ok(Math.abs(slope - 1 / 1.4) < 0.001, `slope at 4 m: ${slope}`);
});

test('round 135: handLift of 1.4 times the travel is what the curve gave for the travel before', () => {
  for (const x of [0.01, 0.1, 0.3, 0.8, 1.5]) {
    const before = x - 0.75 * 0.3 * (1 - Math.exp(-x / 0.3));
    assert.ok(Math.abs(view3d.handLift(1.4 * x) - before) < 1e-12, `at ${x}`);
  }
});

test('round 132: move hands handLift of the travel to onPull, down and up', () => {
  const v = handView();
  const got = [];
  v.onPull = lift => got.push(lift);
  v.grabAt(500);
  const { ppm } = v.grab;
  v.move({ pointerId: 1, clientX: 500, clientY: 300 + 20 });
  v.move({ pointerId: 1, clientX: 500, clientY: 300 - 35 });
  assert.equal(got.length, 2);
  assert.equal(got[0], view3d.handLift(-20 / ppm));
  assert.equal(got[1], view3d.handLift(35 / ppm));
  assert.ok(got[0] < 0 && got[1] > 0 && Math.abs(got[0]) < 20 / ppm);
});

// ------------------------------------------------------------------ drive round 136: one left click of the mouse on the view

function clickView() {
  const v = keyView();
  v.clicks = 0;
  v.onClick = (...a) => { assert.equal(a.length, 1, 'the release event'); assert.equal(a[0].type, 'pointerup'); v.clicks++; };
  return v;
}
const mouse = (x, y, extra = {}) => ({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, ...extra });
const release = (extra = {}) => ({ pointerId: 1, pointerType: 'mouse', type: 'pointerup', ...extra });

test('round 136: CLICK_SLOP_PX is 4', () => {
  assert.equal(view3d.CLICK_SLOP_PX, 4);
});

test('round 136: a press and release in one place is one click', () => {
  const v = clickView();
  v.down(mouse(100, 100));
  v.up(release());
  assert.equal(v.clicks, 1);
});

test('round 136: a move of 3 px is still a click and does not turn the view', () => {
  const v = clickView();
  v.down(mouse(100, 100));
  const { yaw, pitch } = v.cam;
  v.move(mouse(103, 100));
  v.move(mouse(100, 103));
  v.up(release());
  assert.equal(v.clicks, 1);
  assert.equal(v.cam.yaw, yaw);
  assert.equal(v.cam.pitch, pitch);
});

test('round 136: a move of 10 px is no click, and the view turns by 10 px as today', () => {
  const v = clickView();
  v.down(mouse(100, 100));
  const { yaw } = v.cam;
  v.move(mouse(110, 100));
  close(v.cam.yaw, yaw - 10 * 0.008, 'yaw');
  v.up(release());
  assert.equal(v.clicks, 0);
});

test('round 136: after a move of 3 px inside the circle, the turning counts from there', () => {
  const v = clickView();
  v.down(mouse(100, 100));
  const { yaw } = v.cam;
  v.move(mouse(103, 100));
  v.move(mouse(110, 100));
  close(v.cam.yaw, yaw - (10 - 3) * 0.008, 'yaw');
  v.up(release());
  assert.equal(v.clicks, 0);
});

test('round 136: a pointer that goes out and comes back is not a click', () => {
  const v = clickView();
  v.down(mouse(100, 100));
  v.move(mouse(110, 100));
  v.move(mouse(100, 100));
  v.up(release());
  assert.equal(v.clicks, 0);
});

test('round 136: pointercancel and pointerleave end a press without a click', () => {
  for (const type of ['pointercancel', 'pointerleave']) {
    const v = clickView();
    v.down(mouse(100, 100));
    v.up(release({ type }));
    assert.equal(v.clicks, 0, type);
    v.down(mouse(100, 100));
    v.up(release());
    assert.equal(v.clicks, 1, `${type}: the next press is clean`);
  }
});

test('round 136: the right button, touch and pen are never a click; an event without a pointerType is not a mouse', () => {
  let v = clickView();
  v.down(mouse(100, 100, { button: 2 }));
  v.up(release());
  assert.equal(v.clicks, 0, 'right button');
  for (const pointerType of ['touch', 'pen', undefined]) {
    v = clickView();
    v.down(mouse(100, 100, { pointerType }));
    const { yaw } = v.cam;
    v.move(mouse(103, 100, { pointerType }));
    close(v.cam.yaw, yaw - 3 * 0.008, `${pointerType}: turns from the first pixel`);
    v.up(release({ pointerType }));
    assert.equal(v.clicks, 0, String(pointerType));
    v.down(mouse(100, 100, { pointerType }));
    v.up(release({ pointerType }));
    assert.equal(v.clicks, 0, `${pointerType} without a move`);
  }
});

test('round 136: a second pointer down during the press: no click', () => {
  const v = clickView();
  v.down(mouse(100, 100));
  v.down(mouse(200, 100, { pointerId: 2, pointerType: 'touch' }));
  v.up(release());
  v.up(release({ pointerId: 2, pointerType: 'touch' }));
  assert.equal(v.clicks, 0);
  // a second pointer down first, the mouse pressed after it: no click either
  v.down(mouse(200, 100, { pointerId: 2, pointerType: 'touch' }));
  v.down(mouse(100, 100));
  v.up(release());
  assert.equal(v.clicks, 0);
});

test('round 136: two clicks one after the other are two calls', () => {
  const v = clickView();
  for (let i = 0; i < 2; i++) { v.down(mouse(100, 100)); v.up(release()); }
  assert.equal(v.clicks, 2);
});

test('round 136: press and lift: a press that takes a handle is no click and pulls as before; one that takes none is a click', () => {
  let v = handView();
  v.clicks = 0; v.onClick = () => v.clicks++;
  const got = [];
  v.onPull = lift => got.push(lift);
  v.down(mouse(500, 300));
  assert.ok(v.grab, 'took the handle');
  v.move(mouse(500, 320));
  assert.equal(got.length, 1);
  assert.equal(got[0], view3d.handLift(-20 / v.grab.ppm));
  v.up(release());
  assert.equal(v.clicks, 0);
  v = handView();
  v.clicks = 0; v.onClick = () => v.clicks++;
  v.down(mouse(50, 50));
  assert.equal(v.grab, null, 'no handle there');
  v.up(release());
  assert.equal(v.clicks, 1);
});

test('round 136: onClick gets the release event, and the dblclick listener only resets the view', () => {
  const listeners = {};
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const canvas = { getContext: () => ({}), addEventListener: (t, f) => { listeners[t] = f; }, setPointerCapture() {}, clientWidth: 0, clientHeight: 0 };
  const v = new View3D(canvas);
  v.draw = () => {};
  const got = [];
  v.onClick = (...a) => got.push(a);
  v.down(mouse(100, 100));
  const up = release();
  v.up(up);
  assert.equal(got.length, 1);
  assert.equal(got[0].length, 1);
  assert.equal(got[0][0], up, 'the release event itself');
  assert.equal('onDoubleClick' in v, false, 'no double-click callback');
  v.cam.yaw = 2;
  listeners.dblclick();
  assert.notEqual(v.cam.yaw, 2, 'the view is reset');
});

// ------------------------------------------------------------------ drive round 149: the spring from its seat, the stop plate

test('drive round 149: springShape: the seat at the ring up the line from the hub end, the coil as long as the room between the seats but never longer than the free length, the gap of a slack spring at the car end', () => {
  const { springShape } = view3d;
  const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-12, `${what}: ${a} vs ${b}`);
  const check = (got, want, what) => {
    for (const k of ['seatAt', 'coilFrom', 'coilTo', 'gap']) close(got[k], want[k], `${what} ${k}`);
    assert.equal(got.slack, want.slack, `${what} slack`);
    assert.deepEqual(Object.keys(got).sort(), ['coilFrom', 'coilTo', 'gap', 'seatAt', 'slack']);
  };
  check(springShape({ line: 0.30, ring: 0.05, freeLength: 0.32 }), { seatAt: 0.05, coilFrom: 0.05, coilTo: 0.30, slack: false, gap: 0 }, 'compressed');
  check(springShape({ line: 0.37, ring: 0.05, freeLength: 0.32 }), { seatAt: 0.05, coilFrom: 0.05, coilTo: 0.37, slack: false, gap: 0 }, 'at its free length');
  check(springShape({ line: 0.40, ring: 0, freeLength: 0.32 }), { seatAt: 0, coilFrom: 0, coilTo: 0.32, slack: true, gap: 0.08 }, 'slack');
  check(springShape({ line: 0.30, ring: 0, freeLength: 0.32 }), { seatAt: 0, coilFrom: 0, coilTo: 0.30, slack: false, gap: 0 }, 'ring 0: the seat on the hub end');
  check(springShape({ line: 0.20, ring: 0.20, freeLength: 0.32 }), { seatAt: 0.20, coilFrom: 0.20, coilTo: 0.21, slack: false, gap: 0 }, 'a ring at the line');
  check(springShape({ line: 0.20, ring: 0.25, freeLength: 0.32 }), { seatAt: 0.25, coilFrom: 0.25, coilTo: 0.26, slack: false, gap: 0 }, 'a ring beyond the line');
  for (const ring of [undefined, NaN, null, Infinity]) {
    check(springShape({ line: 0.40, ring, freeLength: 0.32 }), { seatAt: 0, coilFrom: 0, coilTo: 0.32, slack: true, gap: 0.08 }, `ring ${ring}`);
  }
});

/**
 * Drive round 149: each corner's spring in a scene, FL, FR, RL, RR: its coil (the helix, from its first point to its
 * last), the piece of the line that carries the collar (null at ring 0), the upper seat (`top`, 16), the coil's end ring
 * (`endRing`, 16), the collar's top ring (`seat`, 16), its bottom ring (`bottom`, 16) and its 8 joining lines (`posts`);
 * and its line, from the hub end H to the car end C, worked out as buildScene places the corner's points.
 * Drive round 150: found by the coil's end ring (the first of the 48 consecutive segments of kind spring 2 wide); the
 * order in the list is coil, carrier, upper seat, end ring, collar's top ring, bottom ring, lines (was: coil, carrier,
 * seat, upper seat).
 */
function springsOf(sc) {
  const segs = buildScene(sc), L = layout(sc), out = [];
  for (const [w, z0] of [['front', L.zf], ['rear', L.zr]]) {
    const ax = sc.axles[w], half = sc.car.track[w] / 2, spring = ax.axle.spring;
    for (const side of [1, -1]) {
      const st = ax.states?.[side] ?? ax.m.state, yc = ax.heights?.[side] ?? L.bodyY(z0);
      const W = p => [side * (half - p[0]), yc + p[1], z0 + p[2]];
      const C = W(Corner.at(st, spring.carBody, spring.carPoint)), H = W(Corner.at(st, spring.hubBody, spring.hubPoint));
      out.push({ C, H, line: Math.hypot(...sub(C, H)), n: unit(sub(C, H)) });
    }
  }
  const starts = segs.flatMap((s, i) => (s.kind === 'spring' && s.width === 2 && !(segs[i - 1].kind === 'spring' && segs[i - 1].width === 2) ? [i] : []));
  assert.equal(starts.length, 4, 'one end ring per corner');
  return starts.map((i, c) => {
    const carrier = segs[i - 17].kind === 'chassis' && segs[i - 17].width === 1.2 ? segs[i - 17] : null;
    const end = carrier ? i - 17 : i - 16;
    return { ...out[c], carrier, coil: segs.slice(end - 100, end), top: segs.slice(i - 16, i), endRing: segs.slice(i, i + 16),
      seat: segs.slice(i + 16, i + 32), bottom: segs.slice(i + 32, i + 48), posts: segs.slice(i + 48, i + 56) };
  });
}
const along = (sp, p) => sub(p, sp.H).reduce((a, x, k) => a + x * sp.n[k], 0); // how far up the line from the hub end
const offLine = (sp, p) => Math.hypot(...sub(sub(p, sp.H), sp.n.map(x => x * along(sp, p))));
const centreOf = ring => [0, 1, 2].map(k => ring.reduce((a, s) => a + s.a[k], 0) / ring.length);

test('drive round 149: buildScene draws each spring from its seat at the ring: the collar and the upper seat, the coil between, the piece of line under the collar', () => {
  const sc = carScene('lancia-stratos');
  sc.axles.front.ring = 0.05; sc.axles.rear.ring = 0.065;
  for (const [c, sp] of springsOf(sc).entries()) {
    const ring = c < 2 ? 0.05 : 0.065, ax = sc.axles[c < 2 ? 'front' : 'rear'];
    const shape = view3d.springShape({ line: sp.line, ring, freeLength: ax.axle.freeLength });
    assert.ok(sp.coil.every(s => s.kind === 'spring' && s.width === 1.2) && sp.coil.length === 100, `${c}: the same helix`);
    assert.ok(Math.abs(along(sp, sp.coil[0].a) - shape.coilFrom) < 1e-9 && offLine(sp, sp.coil[0].a) < 1e-9, `${c}: the coil starts at its seat`);
    assert.ok(Math.abs(along(sp, sp.coil.at(-1).b) - shape.coilTo) < 1e-9 && offLine(sp, sp.coil.at(-1).b) < 1e-9, `${c}: and ends at its top`);
    // 7 turns at every length: the helix's points go round 7 times (14 points a turn) between its straight ends
    assert.equal(sp.coil.length - 2, 7 * 14);
    // the collar's top ring (drive round 150: spring 2, was the seat ring, spring 1.6): across the line, `ring` up from the hub end, 0.044 m round
    assert.ok(sp.seat.every(s => s.kind === 'spring' && s.width === 2));
    near(centreOf(sp.seat), sp.H.map((x, k) => x + sp.n[k] * ring), 1e-9, `${c}: the seat's centre`);
    for (const s of sp.seat) assert.ok(Math.abs(offLine(sp, s.a) - 0.044) < 1e-9 && Math.abs(along(sp, s.a) - ring) < 1e-9, `${c}: across the line`);
    // the upper seat: at the car end, the same size (drive round 150: chassis 1.6, was spring 1.2)
    assert.ok(sp.top.every(s => s.kind === 'chassis' && s.width === 1.6));
    near(centreOf(sp.top), sp.C, 1e-9, `${c}: the upper seat's centre`);
    for (const s of sp.top) assert.ok(Math.abs(offLine(sp, s.a) - 0.044) < 1e-9, `${c}: the upper seat across the line`);
    // what carries the seat: the line from the hub end up to it
    assert.deepEqual([sp.carrier.kind, sp.carrier.width], ['chassis', 1.2]);
    near(sp.carrier.a, sp.H, 1e-12, `${c}: from the hub end`);
    near(sp.carrier.b, sp.H.map((x, k) => x + sp.n[k] * ring), 1e-9, `${c}: to the seat`);
  }
  // no new colour: the spring's parts are of the kinds the view already has
  assert.deepEqual([...new Set(buildScene(sc).map(s => s.kind))].filter(k => !['link', 'chassis', 'stop', 'disc', 'spring', 'tyre', 'arb', 'mark', 'grid'].includes(k)), []);
});

test('drive round 149: at rest the coil is as long for two rings of an axle (the car sits higher with the higher ring, the spring carries the same load)', () => {
  const coils = [0.065, 0.1].map(ring => {
    const sc = carScene('lancia-stratos', { 'Suspensions.Front.AdjusterRing': ring });
    sc.axles.front.ring = ring;
    const m = sc.axles.front.m;
    assert.ok(!(m.bump?.compression > 0) && !(m.droop?.compression > 0), `ring ${ring}: on neither stop`);
    const sp = springsOf(sc)[0];
    assert.ok(sc.axles.front.axle.freeLength + ring - sp.line > 0, `ring ${ring}: the spring is compressed`);
    return { travel: m.travel, line: sp.line, coil: Math.hypot(...sub(sp.coil.at(-1).b, sp.coil[0].a)) };
  });
  assert.ok(coils[1].travel < coils[0].travel - 0.05, 'the higher ring: the wheel further down, the car higher');
  assert.ok(coils[1].line > coils[0].line + 0.03, 'and the spring line longer');
  assert.ok(Math.abs(coils[1].coil - coils[0].coil) < 0.001, `the coil: ${coils[0].coil} vs ${coils[1].coil}`);
});

test('drive round 149: far in droop with the ring at 0 the spring is slack: the coil rests on the hub end and stops short of the car end by springShape\'s gap, nothing drawn in the gap', () => {
  const sc = carScene('lancia-stratos');
  for (const w of ['front', 'rear']) {
    const susp = sc.axles[w].axle.susp;
    sc.axles[w].ring = 0;
    sc.axles[w].states = { 1: new Corner(susp).solve(-0.08, 0), [-1]: new Corner(susp).solve(-0.08, 0) };
  }
  for (const [c, sp] of springsOf(sc).entries()) {
    const shape = view3d.springShape({ line: sp.line, ring: 0, freeLength: sc.axles[c < 2 ? 'front' : 'rear'].axle.freeLength });
    assert.ok(shape.slack && shape.gap > 0.02, `${c}: slack, gap ${shape.gap}`);
    assert.equal(sp.carrier, null, `${c}: ring 0: no piece under the seat`);
    near(sp.coil[0].a, sp.H, 1e-12, `${c}: the coil on the hub end`);
    const top = sp.coil.at(-1).b;
    assert.ok(Math.abs(Math.hypot(...sub(sp.C, top)) - shape.gap) < 1e-9, `${c}: short of the car end by the gap`);
    // nothing in the gap, nothing of the spring's kind at the car end (drive round 150: the upper seat is grey): every
    // point of the spring's parts at the coil's top or below it; the upper seat, of kind chassis, at the car end
    for (const s of [...sp.coil, ...sp.endRing, ...sp.seat, ...sp.bottom, ...sp.posts]) for (const p of [s.a, s.b]) {
      assert.equal(s.kind, 'spring');
      const t = along(sp, p);
      assert.ok(t <= shape.coilTo + 1e-9, `${c}: a point in the gap at ${t}`);
    }
    for (const s of sp.top) for (const p of [s.a, s.b]) assert.ok(Math.abs(along(sp, p) - sp.line) < 1e-9, `${c}: the upper seat at the car end`);
    // the coil's end ring: gap short of the car end, centred on the coil's top
    near(centreOf(sp.endRing), sp.H.map((x, k) => x + sp.n[k] * shape.coilTo), 1e-9, `${c}: the end ring's centre`);
    assert.ok(Math.abs(Math.hypot(...sub(sp.C, centreOf(sp.endRing))) - shape.gap) < 1e-9, `${c}: the end ring gap short of the car end`);
  }
});

test('drive round 149: a scene without the ring draws the axle\'s own (ring0); a ring that is not a number as 0', () => {
  const plain = carScene('lancia-stratos'), own = carScene('lancia-stratos');
  for (const w of ['front', 'rear']) own.axles[w].ring = own.axles[w].axle.ring0;
  samePoints(buildScene(plain), buildScene(own), 0, 'ring0');
  const nan = carScene('lancia-stratos'), zero = carScene('lancia-stratos');
  for (const w of ['front', 'rear']) { nan.axles[w].ring = NaN; zero.axles[w].ring = 0; }
  samePoints(buildScene(nan), buildScene(zero), 0, 'NaN as 0');
});

test('drive round 149: stopPlate: the ring the stop closes on in the stops\' colour, 2.2 wide, and two diameters at right angles, 1 wide', () => {
  const stop = { BaseArea: 0.0012 }, r = Math.sqrt(0.0012 / Math.PI) * 1.3;
  const centre = [0.3, 0.4, -1.1], n = unit([0.2, 1, 0.1]);
  const u = unit([n[1], -n[0], 0]), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const segs = view3d.stopPlate(centre, u, v, stop);
  assert.equal(segs.length, 18);
  const ring = segs.slice(0, 16), dia = segs.slice(16);
  assert.ok(ring.every(s => s.kind === 'stop' && s.width === 2.2));
  for (const s of ring) for (const p of [s.a, s.b]) assert.ok(Math.abs(Math.hypot(...sub(p, centre)) - r) < 1e-12, 'on the radius');
  near(ring[0].a, ring.at(-1).b, 1e-12, 'closed');
  assert.ok(dia.every(s => s.kind === 'stop' && s.width === 1));
  for (const s of dia) {
    near(mid(s.a, s.b), centre, 1e-12, 'through the centre');
    assert.ok(Math.abs(Math.hypot(...sub(s.b, s.a)) - 2 * r) < 1e-12, 'as long as the diameter');
  }
  const d0 = sub(dia[0].b, dia[0].a), d1 = sub(dia[1].b, dia[1].a);
  assert.ok(Math.abs(d0.reduce((a, x, k) => a + x * d1[k], 0)) < 1e-12, 'at right angles');
  near(unit(d0), u, 1e-12, 'along u'); near(unit(d1), v, 1e-12, 'along v');
});

test('drive round 149: every stop plate drawn as stopPlate: none of the old grey rings left, on the damper (bump and droop) and on stops of their own', () => {
  // the Stratos: a bump stop on the damper at each corner (its droop stop on the same line draws no plate); the Fiat 124:
  // a droop stop on the front damper with the bump stop on points of its own; the Alpine: the front stops on points of their
  // own, and at the rear a bump stop on the damper and a droop strap (a strap has no plate)
  for (const [slug, plates] of [['lancia-stratos', 4], ['fiat-124-abarth-rally-16v-1974', 6], ['alpine-a110-1-8-1973', 6]]) {
    const segs = buildScene(carScene(slug));
    assert.ok(!segs.some(s => s.kind === 'chassis' && s.width === 1.4), `${slug}: no grey plate left`);
    const starts = segs.flatMap((s, i) => (s.kind === 'stop' && s.width === 2.2 && !(segs[i - 1].kind === 'stop' && segs[i - 1].width === 2.2) ? [i] : []));
    assert.equal(starts.length, plates, `${slug}: plates`);
    for (const i of starts) {
      const ring = segs.slice(i, i + 16), centre = centreOf(ring);
      const r = Math.hypot(...sub(ring[0].a, centre));
      assert.deepEqual(segs.slice(i + 16, i + 18).map(s => [s.kind, s.width]), [['stop', 1], ['stop', 1]], `${slug}: its diameters`);
      for (const s of segs.slice(i + 16, i + 18)) near(mid(s.a, s.b), centre, 1e-9, `${slug}: through its centre`);
      assert.ok(r > 0.01, `${slug}: round`);
    }
  }
});

// ------------------------------------------------------------------ drive round 150: the collar, the end of the spring

test('drive round 150: ringCollar: two rings of 16 on radius 0.044, spring 2, the top at the point and the bottom 0.016 under it along the line, and 8 lines of spring 1.2 at every second corner', () => {
  const n = unit([0.2, 1, 0.1]), u = unit([n[1], -n[0], 0]);
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const top = [0.3, 0.4, -1.1], bottom = top.map((x, k) => x - 0.016 * n[k]);
  assert.equal(view3d.COLLAR_HEIGHT, 0.016);
  const segs = view3d.ringCollar(top, n, u, v);
  assert.equal(segs.length, 16 + 16 + 8);
  const [rt, rb, posts] = [segs.slice(0, 16), segs.slice(16, 32), segs.slice(32)];
  for (const [ring, centre] of [[rt, top], [rb, bottom]]) {
    assert.ok(ring.every(s => s.kind === 'spring' && s.width === 2));
    near(centreOf(ring), centre, 1e-9, 'ring centre');
    for (const s of ring) {
      const d = sub(s.a, centre);
      assert.ok(Math.abs(Math.hypot(...d) - 0.044) < 1e-9 && Math.abs(d.reduce((a, x, k) => a + x * n[k], 0)) < 1e-9, 'on radius 0.044, across the line');
    }
  }
  assert.ok(posts.every(s => s.kind === 'spring' && s.width === 1.2));
  posts.forEach((s, i) => {
    near(s.a, rt[2 * i].a, 1e-9, `post ${i} from a corner of the top ring`);
    near(s.b, rb[2 * i].a, 1e-9, `post ${i} to the same corner of the bottom ring`);
    assert.ok(Math.abs(Math.hypot(...sub(s.a, s.b)) - 0.016) < 1e-9, `post ${i} 0.016 long`);
  });
});

test('drive round 150: buildScene: the upper seat is a grey ring at the car end, the coil ends in a ring of its own of radius 0.034, slack or not', () => {
  const sc = carScene('lancia-stratos');
  sc.axles.front.ring = 0.05; sc.axles.rear.ring = 0.065;
  const check = (sps, rings, what) => {
    for (const [c, sp] of sps.entries()) {
      const shape = view3d.springShape({ line: sp.line, ring: rings[c < 2 ? 'front' : 'rear'], freeLength: sc.axles[c < 2 ? 'front' : 'rear'].axle.freeLength });
      assert.ok(sp.top.every(s => s.kind === 'chassis' && s.width === 1.6), `${what} ${c}: grey, 1.6`);
      near(centreOf(sp.top), sp.C, 1e-9, `${what} ${c}: upper seat on the car end`);
      for (const s of sp.top) assert.ok(Math.abs(offLine(sp, s.a) - 0.044) < 1e-9, `${what} ${c}: radius 0.044`);
      assert.ok(sp.endRing.every(s => s.kind === 'spring' && s.width === 2), `${what} ${c}: end ring spring 2`);
      near(centreOf(sp.endRing), sp.H.map((x, k) => x + sp.n[k] * shape.coilTo), 1e-9, `${what} ${c}: end ring at coilTo`);
      for (const s of sp.endRing) {
        assert.ok(Math.abs(offLine(sp, s.a) - 0.034) < 1e-9 && Math.abs(along(sp, s.a) - shape.coilTo) < 1e-9, `${what} ${c}: radius 0.034 across the line`);
      }
    }
  };
  check(springsOf(sc), { front: 0.05, rear: 0.065 }, 'rest');
  const slack = carScene('lancia-stratos');
  for (const w of ['front', 'rear']) {
    const susp = slack.axles[w].axle.susp;
    slack.axles[w].ring = 0;
    slack.axles[w].states = { 1: new Corner(susp).solve(-0.08, 0), [-1]: new Corner(susp).solve(-0.08, 0) };
  }
  check(springsOf(slack), { front: 0, rear: 0 }, 'slack');
});

test('drive round 150: buildScene: the collar\'s top ring is centred `ring` from the hub end along the spring line, where the coil starts; the bottom ring 0.016 under it', () => {
  for (const [f, r] of [[0, 0], [0.05, 0.065]]) {
    const sc = carScene('lancia-stratos');
    sc.axles.front.ring = f; sc.axles.rear.ring = r;
    for (const [c, sp] of springsOf(sc).entries()) {
      const ring = c < 2 ? f : r, at = sp.H.map((x, k) => x + sp.n[k] * ring);
      near(centreOf(sp.seat), at, 1e-9, `${c}: collar top at ring ${ring}`);
      near(sp.coil[0].a, at, 1e-9, `${c}: the coil's first point there too`);
      near(centreOf(sp.bottom), at.map((x, k) => x - 0.016 * sp.n[k]), 1e-9, `${c}: collar bottom`);
    }
  }
});

// ------------------------------------------------------------------ drive round 151 (A): the damper's rod drawn whole

test('drive round 151 (A): damperRodEnd: with a droop stop the rod ends at the droop rubber\'s base at every length of the line; without one halfway down the body at the design length, moving one for one with the line; never under 0, above the cap when the line is long enough', () => {
  const { damperRodEnd } = view3d;
  const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-12, `${what}: ${a} vs ${b}`);
  const length0 = 0.40, capAt = 0.22, droop = { gap: 0.02, Length: 0.03 };
  // the droop rubber's base as droopStop places it: its tip at the cap less the room left before it touches, the rubber
  // under the tip, squashed by however much the line is past the touch
  const base = line => {
    const free = length0 + droop.gap - line, squash = Math.max(0, -free);
    return capAt - Math.max(0, free) - Math.max(0.002, droop.Length - squash);
  };
  for (const line of [length0, length0 + 0.03, length0 - 0.03]) close(damperRodEnd({ line, length0, capAt, droop }), base(line), `droop, line ${line}`);
  // the rod with a droop stop: length0 + gap + Length - capAt (0.23 m) long, whatever the line
  close(0.43 - damperRodEnd({ line: 0.43, length0, capAt, droop }), 0.23, 'its length');
  // without one: halfway down the body at the design length, then one for one with the line
  close(damperRodEnd({ line: length0, length0, capAt, droop: null }), capAt / 2, 'no droop stop, at the design length');
  for (const d of [-0.05, 0.02, 0.07]) close(damperRodEnd({ line: length0 + d, length0, capAt, droop: null }), capAt / 2 + d, `no droop stop, ${d}`);
  // bottomed at the hub end: never under 0
  assert.equal(damperRodEnd({ line: 0.1, length0, capAt, droop: null }), 0);
  assert.equal(damperRodEnd({ line: 0.1, length0, capAt, droop }), 0);
  // pulled further than the body is long: above the cap, at its real end
  close(damperRodEnd({ line: 0.6, length0, capAt, droop: null }), 0.6 - (length0 - capAt / 2), 'above the cap');
  assert.ok(damperRodEnd({ line: 0.6, length0, capAt, droop: null }) > capAt);
});

/**
 * Drive round 151 (A): each corner's damper in a scene, FL, FR, RL, RR: its body (the segments of kind chassis 5 wide, one
 * per corner, in the order of the corners), its core, the rod's part above the cap (the segment right after the body),
 * and the damper's line from the hub end H to the car end C, worked out as buildScene places the corner's points (on every
 * car the body is on the damper's line); with what the rod's end should be (damperRodEnd from the corner's stops: the
 * design length of the stop's line, or of the damper's where no stop is on it, and the droop stop when it is on the damper).
 */
function dampersOf(sc, segs = buildScene(sc)) {
  const L = layout(sc), out = [];
  for (const [w, z0] of [['front', L.zf], ['rear', L.zr]]) {
    const ax = sc.axles[w], half = sc.car.track[w] / 2, d = ax.axle.damper;
    for (const side of [1, -1]) {
      const st = ax.states?.[side] ?? ax.m.state, yc = ax.heights?.[side] ?? L.bodyY(z0);
      const W = p => [side * (half - p[0]), yc + p[1], z0 + p[2]];
      const C = W(Corner.at(st, d.carBody, d.carPoint)), H = W(Corner.at(st, d.hubBody, d.hubPoint));
      out.push({ w, side, C, H, line: Math.hypot(...sub(C, H)), n: unit(sub(C, H)) });
    }
  }
  const bodies = segs.flatMap((s, i) => (s.kind === 'chassis' && s.width === 5 ? [i] : []));
  assert.equal(bodies.length, 4, 'one body per corner');
  return bodies.map((i, c) => {
    const d = out[c], { up, down } = sc.axles[d.w].axle.stops ?? {}, damper = sc.axles[d.w].axle.damper;
    const on = [up, down].find(s => s && s.mount !== 'own');
    const length0 = on ? on.length0 : Math.hypot(...sub(damper.hubPoint, damper.carPoint));
    const capAt = along(d, segs[i].b);
    const end = view3d.damperRodEnd({ line: d.line, length0, capAt, droop: down && down.mount === 'damper' ? down : null });
    return { ...d, body: segs[i], core: segs[i].core, upper: segs[i + 1], index: i, length0, capAt, end };
  });
}
const segLength = s => Math.hypot(...sub(s.b, s.a));
/** The rod's whole drawn length: its part above the cap and its core. */
const rodDrawn = d => segLength(d.upper) + d.core.reduce((a, s) => a + segLength(s), 0);

/** Drive round 151 (A): one corner's damper as the brief draws it: the body, the rod above the cap, the rod inside it with its piston. */
function checkDamper(d, what) {
  assert.deepEqual([d.body.kind, d.body.width], ['chassis', 5], `${what}: the body, a sleeve 5 wide`);
  near(d.body.a, d.H, 1e-9, `${what}: the body from the hub end`);
  assert.ok(offLine(d, d.body.b) < 1e-9 && d.capAt > 0.05, `${what}: to its cap on the line`);
  assert.deepEqual([d.upper.kind, d.upper.width], ['link', 2], `${what}: the rod above the cap`);
  near(d.upper.b, d.C, 1e-9, `${what}: up to the car end`);
  assert.ok(Math.abs(along(d, d.upper.a) - Math.max(d.capAt, d.end)) < 1e-9 && offLine(d, d.upper.a) < 1e-9, `${what}: from the cap, or from the rod's end above it`);
  assert.ok(Array.isArray(d.core), `${what}: a core`);
  if (d.end < d.capAt) {
    const piston = d.core.at(-1);
    assert.deepEqual([piston.kind, piston.width], ['link', 4], `${what}: the piston`);
    assert.ok(Math.abs(along(d, piston.b) - d.end) < 1e-9 && offLine(d, piston.b) < 1e-9, `${what}: at the rod's end`);
    assert.ok(Math.abs(segLength(piston) - Math.min(0.012, d.capAt - d.end)) < 1e-9, `${what}: its last 0.012 m`);
    near(d.core[0].a, d.body.b, 1e-9, `${what}: the rod inside from the cap`);
    if (d.capAt - d.end > 0.012) {
      assert.equal(d.core.length, 2, `${what}: the rod and its piston`);
      assert.deepEqual([d.core[0].kind, d.core[0].width], ['link', 2]);
      near(d.core[0].b, piston.a, 1e-12, `${what}: joined`);
    }
  } else {
    assert.deepEqual(d.core, [], `${what}: nothing inside when the rod ends above the cap`);
  }
  assert.ok(Math.abs(rodDrawn(d) - (d.line - d.end)) < 1e-9, `${what}: the rod drawn whole`);
}

test('drive round 151 (A): a strut car: no line from the strut joint, one body per corner 5 wide with a core, the rod up to the car end, its drawn length the same at rest and with the wheel moved', () => {
  const sc = carScene('skoda-fabia-rs-rally2-2022');
  for (const w of ['front', 'rear']) assert.ok(sc.axles[w].axle.susp.Joints.some(j => j.Type === 4), `${w}: a strut`);
  const segs = buildScene(sc);
  assert.equal(segs.filter(s => s.kind === 'link' && s.width === 2.2).length, 0, 'no line from the strut joint');
  const rest = dampersOf(sc, segs);
  rest.forEach((d, c) => checkDamper(d, `rest ${c}`));
  // with a droop stop on the damper the rod is length0 + gap + Length - capAt long
  for (const d of rest) {
    const { down } = sc.axles[d.w].axle.stops;
    assert.ok(Math.abs(rodDrawn(d) - (d.length0 + down.gap + down.Length - d.capAt)) < 1e-9, `${d.w} ${d.side}: the rod's length`);
  }
  for (const travel of [0.03, -0.03]) {
    const moved = carScene('skoda-fabia-rs-rally2-2022');
    for (const w of ['front', 'rear']) {
      const susp = moved.axles[w].axle.susp;
      moved.axles[w].states = { 1: new Corner(susp).solve(moved.axles[w].m.travel + travel, 0), [-1]: new Corner(susp).solve(moved.axles[w].m.travel + travel, 0) };
    }
    dampersOf(moved).forEach((d, c) => {
      checkDamper(d, `${travel} ${c}`);
      assert.ok(d.end > 0, 'not bottomed');
      assert.ok(Math.abs(d.line - rest[c].line) > 0.01, `${travel} ${c}: the line moved`);
      assert.ok(Math.abs(rodDrawn(d) - rodDrawn(rest[c])) < 1e-9, `${travel} ${c}: the same length: ${rodDrawn(d)} vs ${rodDrawn(rest[c])}`);
    });
  }
});

test('drive round 151 (A): a car with a double wishbone front (the Stratos): its front corners have a rod too', () => {
  const sc = carScene('lancia-stratos');
  assert.ok(!sc.axles.front.axle.susp.Joints.some(j => j.Type === 4), 'no strut joint at the front');
  const [fl, fr] = dampersOf(sc);
  for (const d of [fl, fr]) checkDamper(d, `front ${d.side}`);
});

test('drive round 151 (A): every car: one body per corner with its rod, no old grey damper line, no strut joint drawn; a damper with no stop on its line gets a body to 0.55 of its design length, a cap ring and a rod', () => {
  const slugs = readdirSync(new URL('../setups-data/', import.meta.url)).filter(f => f.endsWith('.game.json')).map(f => f.slice(0, -'.game.json'.length));
  assert.ok(slugs.length >= 20);
  let bare = 0;
  for (const slug of slugs) {
    const sc = carScene(slug), segs = buildScene(sc);
    assert.equal(segs.filter(s => s.kind === 'chassis' && s.width === 2.4).length, 0, `${slug}: no old damper line`);
    assert.equal(segs.filter(s => s.kind === 'link' && s.width === 2.2).length, 0, `${slug}: every strut joint is on its damper line`);
    for (const d of dampersOf(sc, segs)) {
      checkDamper(d, `${slug} ${d.w} ${d.side}`);
      const { up, down } = sc.axles[d.w].axle.stops ?? {};
      if ([up, down].some(s => s && s.mount !== 'own')) continue;
      // no stop on the damper's line: the body to 0.55 of its design length (the line's two points as the data gives
      // them), a cap ring (16, radius 0.02, chassis 1.6) right after the rod, and the rod as without a droop stop
      bare++;
      const damper = sc.axles[d.w].axle.damper, length0 = Math.hypot(...sub(damper.hubPoint, damper.carPoint));
      assert.ok(Math.abs(d.capAt - 0.55 * length0) < 1e-9, `${slug} ${d.w}: the body's length`);
      assert.ok(Math.abs(d.end - (d.line - (length0 - d.capAt / 2))) < 1e-9 || d.end === 0, `${slug} ${d.w}: the rod`);
      const ring = segs.slice(d.index + 2, d.index + 18);
      assert.ok(ring.every(s => s.kind === 'chassis' && s.width === 1.6), `${slug} ${d.w}: the cap ring`);
      near(centreOf(ring), d.body.b, 1e-9, `${slug} ${d.w}: round the cap`);
      for (const s of ring) assert.ok(Math.abs(Math.hypot(...sub(s.a, d.body.b)) - 0.02) < 1e-9 && Math.abs(along(d, s.a) - d.capAt) < 1e-9, `${slug} ${d.w}: radius 0.02, across the line`);
      near(ring[0].a, ring.at(-1).b, 1e-12, `${slug} ${d.w}: closed`);
    }
  }
  assert.ok(bare >= 6, `dampers with no stop on them: ${bare}`);
});

test('drive round 151 (A): a coilover (the bump stop on the spring line, the damper on it): one body and one rod, nothing more for the damper', () => {
  const sc = carScene('lancia-stratos'), ax = sc.axles.front.axle;
  assert.deepEqual([ax.spring.carPoint, ax.spring.hubPoint], [ax.damper.carPoint, ax.damper.hubPoint], 'the damper on the spring\'s line');
  ax.stops = { up: { ...ax.stops.up, mount: 'spring', line: ax.spring }, down: null };
  const segs = buildScene(sc);
  assert.equal(segs.filter(s => s.kind === 'chassis' && s.width === 5).length, 4, 'one body per corner');
  const [fl, fr] = dampersOf(sc, segs);
  for (const d of [fl, fr]) {
    checkDamper(d, `front ${d.side}`);
    assert.ok(Math.abs(rodDrawn(d) - (d.length0 - d.capAt / 2)) < 1e-9, 'the rod as without a droop stop');
  }
});

test('drive round 151 (A): a strut joint that is not on a line with a body and a rod is drawn as before', () => {
  const sc = carScene('skoda-fabia-rs-rally2-2022'), d = sc.axles.rear.axle.damper;
  d.carPoint = d.carPoint.map((x, k) => (k === 0 ? x + 0.01 : x));
  const links = buildScene(sc).filter(s => s.kind === 'link' && s.width === 2.2);
  assert.equal(links.length, 2, 'the two rear strut joints');
  const L = layout(sc), ax = sc.axles.rear, half = sc.car.track.rear / 2, j = ax.axle.susp.Joints.find(q => q.Type === 4);
  [1, -1].forEach((side, k) => {
    const W = p => [side * (half - p[0]), L.bodyY(L.zr) + p[1], L.zr + p[2]];
    near(links[k].a, W(Corner.at(ax.m.state, j.Body_1, j.Attachment_Inside)), 1e-12, `${side}: from its car-side point`);
    near(links[k].b, W(Corner.at(ax.m.state, 'hub', j.Attachment_Outside)), 1e-12, `${side}: to its hub-side point`);
  });
});

test('drive round 151 (A): the painter strokes a body\'s core right after the body, in order, each in its own colour and width, whatever the camera', () => {
  withCanvas((view, calls) => {
    const sc = carScene('skoda-fabia-rs-rally2-2022'), W = 800, H = 500;
    view.set(sc);
    const bodies = buildScene(sc).filter(s => s.core);
    assert.equal(bodies.length, 4);
    for (const yaw of [-0.75, 0.6, 2.4, Math.PI, -2]) {
      view.cam.yaw = yaw;
      const strokes = strokesOf(view, calls), p = q => view.project(q, W, H).slice(0, 2);
      for (const b of bodies) {
        const i = strokes.findIndex(q => q[0] === 'colour--muted' && q[2] === 5 && q.slice(3).join() === [...p(b.a), ...p(b.b)].join());
        assert.ok(i >= 0, `${yaw}: the body stroked`);
        assert.ok(b.core.length >= 1);
        b.core.forEach((c, k) => assert.deepEqual(strokes[i + 1 + k], ['colour--data', 1, c.width, ...p(c.a), ...p(c.b)], `${yaw}: core ${k} right after the body`));
      }
    }
  });
});

test('drive round 151 (A): `core` is documented with the scene\'s segments, and placed by the pose with the rest of the car', () => {
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /\bcore\b/);
  const roll = { R: [[Math.cos(0.2), Math.sin(0.2), 0], [-Math.sin(0.2), Math.cos(0.2), 0], [0, 0, 1]], t: [0.1, 0.2, -0.3] };
  const plain = buildScene({ ...scene, pose: IDENTITY }).filter(s => s.core), posed = buildScene({ ...scene, pose: roll }).filter(s => s.core);
  assert.equal(posed.length, 4);
  posed.forEach((s, i) => samePoints(s.core, plain[i].core.map(c => ({ a: apply(roll, c.a), b: apply(roll, c.b) })), 1e-12, `core ${i}`));
});

// ------------------------------------------------------------------ drive round 151 (B): ride height in a replay

/** Drive round 151 (B): the ground under each wheel, the shape of scene.rideGround (side 1 the left). */
const groundOf = (fl, fr, rl, rr) => ({ front: { 1: fl, [-1]: fr }, rear: { 1: rl, [-1]: rr } });
/** A rotation of `a` rad about the axis x (k = 0) or z (k = 2) of the view's frame, and a pose of it. */
const turnAxis = (k, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return k === 0 ? [[1, 0, 0], [0, c, -s], [0, s, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]];
};

test('drive round 151 (B): rideOverGround: the floor point\'s height over the ground measured square to the ground under the car, not straight down', () => {
  const { rideOverGround } = view3d;
  const close = (a, b, what, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
  const half = 0.75, zf = 1.2, zr = -1.3;
  const flat = groundOf([half, 0, zf], [-half, 0, zf], [half, 0, zr], [-half, 0, zr]);
  // flat level ground: the floor point's height
  for (const [P, w] of [[[0.3, 0.12, zf], 'front'], [[-0.5, 0.08, zf + 0.1], 'front'], [[0, 0.1, zr], 'rear']]) {
    close(rideOverGround(P, flat, w).height, P[1], `flat ${w}`);
  }
  near(rideOverGround([0, 0.1, zf], flat, 'front').n, [0, 1, 0], 1e-12, 'the normal: up');
  // the ground and the car turned together by 10 degrees about the car's long axis, and about its cross axis: as on the flat
  for (const k of [2, 0]) {
    const R = turnAxis(k, 10 * Math.PI / 180), t = p => mul(R, p);
    const turned = groundOf(t(flat.front[1]), t(flat.front[-1]), t(flat.rear[1]), t(flat.rear[-1]));
    for (const [P, w] of [[[0.3, 0.12, zf], 'front'], [[-0.6, 0.05, zf], 'front'], [[0.2, 0.09, zr], 'rear']]) {
      close(rideOverGround(t(P), turned, w).height, P[1], `turned about ${k ? 'z' : 'x'}, ${w}`, 1e-9);
    }
    near(rideOverGround(t([0, 0.1, zf]), turned, 'front').n, t([0, 1, 0]), 1e-12, 'the normal turned with the ground');
  }
  // the ground 50 mm lower under the left wheels, the car level: a floor point at the middle of the car, 0.12 m over the
  // level line between the right wheels' ground, is 0.025 m further from the ground's line under it there (half of the
  // 50 mm), and measured square to that slope: times its cosine
  const low = groundOf([half, -0.05, zf], [-half, 0, zf], [half, -0.05, zr], [-half, 0, zr]);
  const cos = Math.cos(Math.atan2(0.05, 2 * half));
  close(rideOverGround([0, 0.12, zf], low, 'front').height, (0.12 + 0.025) * cos, 'the ground lower on the left', 1e-12);
  // a floor point under the ground: negative
  assert.ok(rideOverGround([0.2, -0.01, zf], flat, 'front').height < 0);
  close(rideOverGround([0.2, -0.01, zf], flat, 'front').height, -0.01, 'under the ground');
});

/** The Stratos's ground under each wheel at rest, flat at y = 0, at the wheels' places. */
function flatGround(sc) {
  const L = layout(sc), f = sc.car.track.front / 2, r = sc.car.track.rear / 2;
  return groundOf([f, 0, L.zf], [-f, 0, L.zf], [r, 0, L.zr], [-r, 0, L.zr]);
}

test('drive round 151 (B): rideLabels with a pose and the ground under the wheels: four labels, never grounded; on flat ground with the identity pose the same as without a pose; turned with its ground, the same; without the ground, none', () => {
  const rest = rideLabels(scene), ground = flatGround(scene);
  const posed = rideLabels({ ...scene, pose: IDENTITY, rideGround: ground });
  assert.equal(posed.length, 4);
  assert.deepEqual(posed.map(l => [l.axle, l.side, l.text]), rest.map(l => [l.axle, l.side, l.text]));
  posed.forEach((l, i) => { near(l.at, rest[i].at, 1e-12, `${l.axle} ${l.side}: at`); assert.equal(l.grounded, false); });
  assert.deepEqual(Object.keys(posed[0]).sort(), ['at', 'axle', 'grounded', 'side', 'text']);
  // grounded and the give of the scene are press and lift's: never with a pose
  const marked = { ...scene, pose: IDENTITY, rideGround: ground, axles: Object.fromEntries(['front', 'rear'].map(w =>
    [w, { ...scene.axles[w], grounded: { 1: true, [-1]: true }, give: { 1: 0.01, [-1]: 0.01 } }])) };
  assert.deepEqual(rideLabels(marked).map(l => [l.text, l.grounded]), rest.map(l => [l.text, false]));
  // the car and its ground turned together (a car standing on a slope): what it reads on the flat
  for (const R of [turnAxis(2, 0.15), turnAxis(0, -0.12), mul3(turnAxis(2, 0.1), turnAxis(0, 0.08))]) {
    const pose = { R, t: [0.3, -0.2, 0.5] }, g = p => apply(pose, p);
    const sloped = groundOf(g(ground.front[1]), g(ground.front[-1]), g(ground.rear[1]), g(ground.rear[-1]));
    const labels = rideLabels({ ...scene, pose, rideGround: sloped });
    assert.deepEqual(labels.map(l => l.text), rest.map(l => l.text));
    labels.forEach((l, i) => near(l.at, g(rest[i].at), 1e-9, `${l.axle} ${l.side}: at, placed`));
  }
  // a pose without the ground: none
  assert.deepEqual(rideLabels({ ...scene, pose: IDENTITY }), []);
});
const mul3 = (A, B) => A.map(row => [0, 1, 2].map(c => row[0] * B[0][c] + row[1] * B[1][c] + row[2] * B[2][c]));

test('drive round 151 (B): rideLabels with a pose: a side reads the least of its floor points (its lanes and the middle lane), measured square to the ground; a wheel lower than the others moves its axle\'s labels', () => {
  const ground = flatGround(scene), L = layout(scene);
  // the ground 40 mm lower under the front left wheel: the front labels read more, the left more than the right
  const low = { ...ground, front: { 1: [ground.front[1][0], -0.04, ground.front[1][2]], [-1]: ground.front[-1] } };
  const at = labels => Object.fromEntries(labels.map(l => [`${l.axle} ${l.side}`, Number(l.text.replace('−', '-').replace(' mm', ''))]));
  const flatMm = at(rideLabels({ ...scene, pose: IDENTITY, rideGround: ground })), lowMm = at(rideLabels({ ...scene, pose: IDENTITY, rideGround: low }));
  assert.ok(lowMm['front 1'] > flatMm['front 1'] && lowMm['front -1'] > flatMm['front -1'], 'the front reads more');
  assert.ok(lowMm['front 1'] > lowMm['front -1'], 'the left more than the right');
  // worked out from the rule: each floor point of the side, its height over the line between the two ground points, square
  // to it (the ground's normal across the car, tilted a little along it by the front's lower middle)
  const half = scene.car.track.front / 2, ax = scene.axles.front;
  const bodyAt = x => (ax.heights ? ax.heights[-1] + (ax.heights[1] - ax.heights[-1]) * (x + half) / (2 * half) : L.bodyY(L.zf));
  for (const side of [1, -1]) {
    const lanes = scene.car.rideLanes.front.filter(l => l.x === 0 || Math.sign(l.x) === side);
    const want = Math.min(...lanes.map(l => view3d.rideOverGround([l.x, l.y + bodyAt(l.x), L.zf], low, 'front').height));
    assert.equal(lowMm[`front ${side}`], Math.round(want * 1000), `front ${side}`);
  }
  // the rear alike on flat ground: unchanged
  assert.equal(lowMm['rear 1'], flatMm['rear 1']);
  // a floor under the ground reads negative, with the page's minus sign, never -0
  const sunk = { R: IDENTITY.R, t: [0, -0.2, 0] };
  assert.ok(rideLabels({ ...scene, pose: sunk, rideGround: ground }).every(l => /^−\d+ mm$/.test(l.text)));
  const hair = { R: IDENTITY.R, t: [0, -scene.car.rideRef.front - L.bodyY(L.zf) - 0.0004, 0] };
  assert.ok(rideLabels({ ...scene, pose: hair, rideGround: ground }).filter(l => l.axle === 'front').every(l => l.text === '0 mm'));
});

test('drive round 151 (B): buildScene with a pose draws the ride-height markers only with the ground under the wheels: from the floor\'s height outboard of the tyre down along the ground\'s normal by the label\'s value, a tick in at the top', () => {
  const ground = flatGround(scene);
  assert.equal(buildScene({ ...scene, pose: IDENTITY }).filter(s => s.kind === 'mark').length, 0, 'none without the ground');
  // with the identity pose on flat ground: the markers at rest, the dashed line drawn from its top down
  const restMarks = buildScene(scene).filter(s => s.kind === 'mark');
  const posed = buildScene({ ...scene, pose: IDENTITY, rideGround: ground });
  const marks = posed.filter(s => s.kind === 'mark');
  assert.equal(marks.length, 8);
  for (let k = 0; k < 4; k++) {
    const [line, tick] = [marks[2 * k], marks[2 * k + 1]], [rl, rt] = [restMarks[2 * k], restMarks[2 * k + 1]];
    assert.deepEqual([line.width, line.dash, tick.width, tick.dash], [1.2, [3, 3], 1.2, undefined]);
    near(line.a, rl.b, 1e-12, `${k}: the top`); near(line.b, rl.a, 1e-12, `${k}: the ground`);
    near(tick.a, rt.a, 1e-12, `${k}: the tick's top`); near(tick.b, rt.b, 1e-12, `${k}: the tick in`);
  }
  // everything else as without the ground
  assert.deepEqual(posed.filter(s => s.kind !== 'mark'), buildScene({ ...scene, pose: IDENTITY }));
  // the car and its ground turned and moved together: the markers turned and moved with them, each from its top along -n
  // by its label's value, the label at its middle
  const R = mul3(turnAxis(2, 0.15), turnAxis(0, -0.1)), pose = { R, t: [0.3, -0.2, 0.5] }, g = p => apply(pose, p);
  const sloped = groundOf(g(ground.front[1]), g(ground.front[-1]), g(ground.rear[1]), g(ground.rear[-1]));
  const moved = buildScene({ ...scene, pose, rideGround: sloped }).filter(s => s.kind === 'mark');
  samePoints(moved, marks.map(s => ({ a: g(s.a), b: g(s.b) })), 1e-9, 'moved with the car');
  const labels = rideLabels({ ...scene, pose, rideGround: sloped }), up = mul(R, [0, 1, 0]);
  labels.forEach((l, k) => {
    const line = moved[2 * k], d = sub(line.b, line.a), value = Math.hypot(...d);
    near(unit(d), up.map(x => -x), 1e-9, `${k}: along -n`);
    assert.ok(Math.abs(value * 1000 - Number(l.text.replace(' mm', ''))) <= 0.5 + 1e-9, `${k}: by the label's value`);
    near(l.at, mid(line.a, line.b), 1e-12, `${k}: the label at its middle`);
  });
});

/** Where the view's camera is in the world, worked out from its yaw, pitch and distance and the point it looks at (the inverse of View3D.project: the point at depth 0 on the centre line). */
function eyeOf(view) {
  const { yaw, pitch, dist } = view.cam, base = view.target || [0, 0.3, 0];
  return [base[0] + view.pan[0] + Math.sin(yaw) * Math.cos(pitch) * dist, base[1] + view.pan[1] + Math.sin(pitch) * dist,
    base[2] + view.pan[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
}
const eyeDist = (view, at) => Math.hypot(...eyeOf(view).map((v, i) => v - at[i]));

test('drive round 153: the view draws the ride-height pills with a pose (all four) only when the scene has the ground under the wheels; at rest two, one per axle, on the side nearer the camera', () => {
  withCanvas((view, calls) => {
    const pills = sc => { view.set(sc); calls.length = 0; view.draw(); return calls.filter(c => c.fn === 'fillText' && / mm$/.test(c.args[0])).map(c => [c.args[0], c.fillStyle]); };
    const sorted = list => list.map(([t, c]) => `${t}|${c}`).sort();
    assert.deepEqual(pills({ ...scene, pose: IDENTITY }), []);
    const posedScene = { ...scene, pose: IDENTITY, rideGround: flatGround(scene) };
    const shown = pills(posedScene);
    assert.equal(shown.length, 4);
    assert.deepEqual(sorted(shown), rideLabels(posedScene).map(l => `${l.text}|colour--accent-text`).sort());
    // at rest: one pill per axle, the label of the side nearer the camera (its distance from the camera's place in the world)
    // (the two sides read alike on this scene, so give each wheel its own give: four different texts)
    const apart = { ...scene, axles: { ...scene.axles, front: { ...scene.axles.front, give: { 1: 0.01, [-1]: 0.02 } }, rear: { ...scene.axles.rear, give: { 1: 0.03, [-1]: 0.04 } } } };
    assert.equal(new Set(rideLabels(apart).map(l => l.text)).size, 4, 'four different texts');
    const rest = pills(apart);
    assert.equal(rest.length, 2);
    const nearer = ax => rideLabels(apart).filter(l => l.axle === ax).reduce((a, b) => (eyeDist(view, b.at) < eyeDist(view, a.at) ? b : a));
    assert.deepEqual(rest.map(([t]) => t), ['front', 'rear'].map(ax => nearer(ax).text));
    assert.ok(rest.every(([, c]) => c === 'colour--accent-text'));
  });
});

test('drive round 153: at rest the pills are the labels of the side nearer the camera: the left ones with the camera on the left, the right ones with it on the right', () => {
  withCanvas((view, calls) => {
    const sc = { ...scene, axles: { ...scene.axles, front: { ...scene.axles.front, give: { 1: 0.01, [-1]: 0.02 } }, rear: { ...scene.axles.rear, give: { 1: 0.03, [-1]: 0.04 } } } };
    const labels = rideLabels(sc);
    assert.equal(new Set(labels.map(l => l.text)).size, 4, 'four different texts');
    const textOf = (axle, side) => labels.find(l => l.axle === axle && l.side === side).text;
    const drawn = yaw => { view.set(sc); view.cam.yaw = yaw; view.cam.pitch = 0.04; calls.length = 0; view.draw(); return calls.filter(c => c.fn === 'fillText' && / mm$/.test(c.args[0])).map(c => c.args[0]); };
    // the convention: yaw +PI/2 puts the camera on the car's left (x > 0, side 1), yaw -PI/2 on its right (x < 0, side -1)
    drawn(Math.PI / 2); assert.ok(eyeOf(view)[0] > 1, 'yaw +PI/2: the camera at x > 0');
    drawn(-Math.PI / 2); assert.ok(eyeOf(view)[0] < -1, 'yaw -PI/2: the camera at x < 0');
    for (const [yaw, side] of [[Math.PI / 2, 1], [-Math.PI / 2, -1]]) {
      const shown = drawn(yaw);
      // the nearer side by the distance from the camera's place to each label, per axle
      const want = ['front', 'rear'].map(ax => labels.filter(l => l.axle === ax).reduce((x, y) => (eyeDist(view, y.at) < eyeDist(view, x.at) ? y : x)));
      assert.ok(want.every(l => l.side === side), `the nearer labels are side ${side}`);
      assert.deepEqual(shown, ['front', 'rear'].map(ax => textOf(ax, side)), `camera on side ${side}`);
    }
  });
});

test('drive round 153: at rest, with a side of the front axle grounded and the camera on that side, the front pill is red and the rear one in the mark colour; with the camera on the other side both are in the mark colour', () => {
  withCanvas((view, calls) => {
    const sc = { ...scene, axles: { ...scene.axles, front: { ...scene.axles.front, grounded: { 1: true, [-1]: false } } } };
    const colours = yaw => { view.set(sc); view.cam.yaw = yaw; view.cam.pitch = 0.04; calls.length = 0; view.draw(); return calls.filter(c => c.fn === 'fillText' && / mm$/.test(c.args[0])).map(c => c.fillStyle); };
    // the grounded side is side 1 (x > 0): red with the camera at x > 0 (yaw +PI/2), the mark colour with it at x < 0 (yaw -PI/2)
    assert.deepEqual(colours(Math.PI / 2), ['colour--brake', 'colour--accent-text']);
    assert.ok(eyeOf(view)[0] > 1, 'the camera on the grounded side');
    assert.deepEqual(colours(-Math.PI / 2), ['colour--accent-text', 'colour--accent-text']);
    assert.ok(eyeOf(view)[0] < -1, 'the camera on the other side');
  });
});

test('drive round 152: ridePillSpots: far apart pills stay; the nearer of two at one place keeps it, the farther goes up above it; stacks by depth; a gap under 2 px counts as meeting; a moved pill moves again; equal depths keep the given order', () => {
  const H = view3d.RIDE_PILL_H, G = view3d.RIDE_PILL_GAP, spots = view3d.ridePillSpots;
  assert.equal(H, 19); assert.equal(G, 2);
  // (a) four far apart
  const far = [{ x: 0, y: 0, w: 40, depth: 4 }, { x: 100, y: 0, w: 40, depth: 3 }, { x: 0, y: 100, w: 40, depth: 2 }, { x: 100, y: 100, w: 40, depth: 1 }];
  assert.deepEqual(spots(far), far.map(({ x, y }) => ({ x, y })));
  assert.deepEqual(spots([]), []);
  // (b) two at one place, input order kept
  assert.deepEqual(spots([{ x: 50, y: 60, w: 40, depth: 5 }, { x: 50, y: 60, w: 40, depth: 3 }]),
    [{ x: 50, y: 60 - H - G }, { x: 50, y: 60 }]);
  // (c) three: stacked by depth
  assert.deepEqual(spots([{ x: 50, y: 60, w: 40, depth: 9 }, { x: 50, y: 60, w: 40, depth: 1 }, { x: 50, y: 60, w: 40, depth: 5 }]),
    [{ x: 50, y: 60 - 42 }, { x: 50, y: 60 }, { x: 50, y: 60 - 21 }]);
  // (d) side by side, 1 px apart (the first ends at x 40): the farther moves up; 3 px apart: both stay
  assert.deepEqual(spots([{ x: 0, y: 30, w: 40, depth: 1 }, { x: 41, y: 30, w: 40, depth: 2 }]), [{ x: 0, y: 30 }, { x: 41, y: 30 - 21 }]);
  assert.deepEqual(spots([{ x: 0, y: 30, w: 40, depth: 1 }, { x: 43, y: 30, w: 40, depth: 2 }]), [{ x: 0, y: 30 }, { x: 43, y: 30 }]);
  // exactly the gap apart, across and up: both stay
  assert.deepEqual(spots([{ x: 0, y: 30, w: 40, depth: 1 }, { x: 42, y: 30, w: 40, depth: 2 }]), [{ x: 0, y: 30 }, { x: 42, y: 30 }]);
  assert.deepEqual(spots([{ x: 0, y: 30, w: 40, depth: 1 }, { x: 0, y: 30 - H - G, w: 40, depth: 2 }]), [{ x: 0, y: 30 }, { x: 0, y: 30 - H - G }]);
  // (e) the third, moved up out of the lower one, meets the one above it and moves again
  assert.deepEqual(spots([{ x: 0, y: 100, w: 40, depth: 1 }, { x: 0, y: 79, w: 40, depth: 2 }, { x: 0, y: 100, w: 40, depth: 3 }]),
    [{ x: 0, y: 100 }, { x: 0, y: 79 }, { x: 0, y: 100 - 42 }]);
  // (f) equal depths: the first given keeps its place
  assert.deepEqual(spots([{ x: 5, y: 5, w: 40, depth: 2 }, { x: 5, y: 5, w: 40, depth: 2 }]), [{ x: 5, y: 5 }, { x: 5, y: 5 - 21 }]);
});

test('drive round 152: with a pose, in the Side view, where the left and right labels of an axle land on the same place, the four pills do not cover each other and the nearest is drawn last', () => {
  withCanvas((view, calls) => {
    // a replay moment (a pose) with a ground of a different height under each wheel: four pills, four different texts
    const f = scene.car.track.front / 2, r = scene.car.track.rear / 2, L = layout(scene);
    const sc = { ...scene, pose: IDENTITY, rideGround: groundOf([f, -0.01, L.zf], [-f, -0.02, L.zf], [r, -0.03, L.zr], [-r, -0.045, L.zr]) };
    view.set(sc);
    view.cam.yaw = -Math.PI / 2; view.cam.pitch = 0.04; view.cam.dist = 60; // far away, so the perspective hardly moves the left and right labels apart
    const labels = rideLabels(sc), W = 800, H = 500;
    assert.equal(labels.length, 4);
    assert.equal(new Set(labels.map(l => l.text)).size, 4, 'four different texts');
    const depth = Object.fromEntries(labels.map(l => [l.text, view.project(l.at, W, H)[2]]));
    const natural = labels.map(l => { const p = view.project(l.at, W, H); return { x: p[0] + 5, y: p[1] - 10, w: view.ctx.measureText(l.text).width + 10 }; });
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + 19 && b.y < a.y + 19;
    let covers = 0;
    natural.forEach((a, i) => natural.slice(i + 1).forEach(b => { if (hit(a, b)) covers++; }));
    assert.ok(covers >= 2, 'the left and right labels of an axle would cover each other without the move');
    calls.length = 0; view.draw();
    const rects = [], texts = [];
    calls.forEach((c, i) => {
      if (c.fn === 'roundRect' && c.args[3] === 19 && calls[i + 3]?.fn === 'fillText' && / mm$/.test(calls[i + 3].args[0])) {
        rects.push({ x: c.args[0], y: c.args[1], w: c.args[2] }); texts.push(calls[i + 3].args[0]);
      }
    });
    assert.equal(rects.length, 4);
    rects.forEach((a, i) => rects.slice(i + 1).forEach(b => assert.ok(!hit(a, b), 'no two pills overlap')));
    const want = [...labels].sort((a, b) => depth[b.text] - depth[a.text]).map(l => l.text);
    assert.deepEqual(texts, want, 'farthest first, nearest last');
  });
});

test('drive round 151 (B): scene.rideGround is documented with the scene\'s other fields', () => {
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.rideGround/);
});

// ------------------------------------------------------------------ drive round 157: the tracks' points on the screen

/** A View3D on a recording context, 800 x 500, with getComputedStyle stood in; fn(view, calls), then the globals back. */
function onRecordingView(fn) {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const hadStyle = 'getComputedStyle' in globalThis, style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: name => `colour${name}` });
  try {
    const { ctx, calls } = recordingContext();
    fn(new View3D({ getContext: () => ctx, addEventListener() {}, clientWidth: 800, clientHeight: 500 }), calls);
  } finally {
    if (hadStyle) globalThis.getComputedStyle = style; else delete globalThis.getComputedStyle;
  }
}

test('drive round 157: screenPoints gives each point where draw() puts it, and null where draw() drops it', () => {
  onRecordingView((view, calls) => {
    // a track from far behind the car to far ahead of it, past the camera (which looks along -z from +z here)
    const track = Array.from({ length: 14 }, (_, k) => [0.7, 0.01 * k, -12 + 2 * k]);
    const ground = { lines: [track, []], cross: [] };
    view.set({ ...scene, pose: IDENTITY, ground });
    for (const cam of [{ yaw: 0, pitch: 0, dist: 5.6, pan: [0, 0, 0] }, { yaw: 0.2, pitch: 0.1, dist: 4, pan: [0.3, -0.1, 0.5] }]) {
      Object.assign(view.cam, { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist });
      view.pan = cam.pan;
      const pts = view.screenPoints(track);
      assert.equal(pts.length, track.length);
      // the view's own projection, without the depth
      track.forEach((p, k) => { const q = view.project(p, 800, 500); assert.deepEqual(pts[k], q ? [q[0], q[1]] : null, `point ${k}`); });
      assert.ok(pts.filter(p => p === null).length >= 2 && pts.filter(Boolean).length >= 6, 'some points behind the camera, most drawn');
      // draw() strokes each segment between two drawn points from the one to the other, and none with a dropped end
      calls.length = 0;
      view.draw();
      const strokes = [];
      calls.forEach((c, i) => { if (c.fn === 'moveTo' && calls[i + 1]?.fn === 'lineTo') strokes.push([c.args, calls[i + 1].args]); });
      let drawn = 0;
      for (let k = 1; k < track.length; k++) {
        if (!pts[k - 1] || !pts[k]) continue;
        drawn++;
        assert.ok(strokes.some(([a, b]) => a[0] === pts[k - 1][0] && a[1] === pts[k - 1][1] && b[0] === pts[k][0] && b[1] === pts[k][1]), `segment ${k}`);
      }
      const width = list => list.filter(c => c.fn === 'stroke' && c.strokeStyle === 'colour--fg' && c.lineWidth === 1.4).length;
      const all = width(calls);
      view.set({ ...scene, pose: IDENTITY, ground: { lines: [[], []], cross: [] } });
      calls.length = 0;
      view.draw();
      assert.equal(all - width(calls), drawn, 'no other segment of the track is drawn');
      view.set({ ...scene, pose: IDENTITY, ground });
    }
  });
});

test('drive round 157: screenPoints with no size: every point null; with none: none', () => {
  globalThis.window ??= {};
  globalThis.ResizeObserver ??= class { observe() {} };
  const view = new View3D({ getContext: () => ({}), addEventListener() {}, clientWidth: 0, clientHeight: 0 });
  assert.deepEqual(view.screenPoints([[0, 0, 0], [1, 0, 1]]), [null, null]);
  assert.deepEqual(view.screenPoints([]), []);
});

test('drive round 157: the view\'s overlay is called at the end of each draw, over the scene, with the context and the size in css px', () => {
  onRecordingView((view, calls) => {
    assert.equal(view.overlay, null, 'none at first');
    const seen = [];
    view.overlay = (ctx, W, H) => { seen.push([W, H, calls.length]); ctx.overlayMark(); };
    view.set({ ...scene, pose: IDENTITY });
    calls.length = 0;
    seen.length = 0;
    view.draw();
    assert.equal(seen.length, 1, 'once a draw');
    assert.deepEqual(seen[0].slice(0, 2), [800, 500]);
    const mark = calls.findIndex(c => c.fn === 'overlayMark');
    assert.ok(mark > 0 && calls.slice(mark + 1).every(c => c.fn === 'restore'), 'last, over everything');
    assert.ok(calls.slice(0, mark).some(c => c.fn === 'stroke'), 'after the scene');
    // without a scene nothing is drawn, the overlay neither
    view.scene = null;
    seen.length = 0;
    view.draw();
    assert.equal(seen.length, 0);
  });
});

// ------------------------------------------------------------------ the hit arrow (scene.hit, hits.js)

const within = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('the hit arrow: into the car, its tip where the line from the middle of the box round the collision boxes leaves it, placed with the body', () => {
  const { hitArrowSegs, hitArrowLength } = view3d;
  const boxes = scene.car.boxes, P = bodyAt(scene);
  const lo = [0, 1, 2].map(k => Math.min(...boxes.map(b => b.centre[k] - b.half[k])));
  const hi = [0, 1, 2].map(k => Math.max(...boxes.map(b => b.centre[k] + b.half[k])));
  const middle = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2);
  const arrow = (from, kmh, pose = IDENTITY) => hitArrowSegs({ ...scene, pose, hit: { from, kmh } });
  for (const [from, tipAt] of [
    [[1, 0, 0], [hi[0], middle[1], middle[2]]], // from the left: on the left side
    [[-1, 0, 0], [lo[0], middle[1], middle[2]]],
    [[0, 0, 1], [middle[0], middle[1], hi[2]]], // from the front: on the nose
    [[0, 0, -1], [middle[0], middle[1], lo[2]]],
    [[0, -1, 0], [middle[0], lo[1], middle[2]]], // a push up, from below: under the car
  ]) {
    const segs = arrow(from, 23);
    assert.equal(segs.length, 1, 'one piece');
    const [s] = segs, len = hitArrowLength(23);
    near(s.b, P(...tipAt), 1e-9, `tip from ${from}`);
    near(s.a, P(...tipAt.map((x, k) => x + len * from[k])), 1e-9, `tail from ${from}`);
    assert.equal(s.kind, 'backdrop');
    // the core: four strokes' edges, then the shaft and the four strokes in the hit marks' yellow
    assert.deepEqual(s.core.map(c => c.kind), ['backdrop', 'backdrop', 'backdrop', 'backdrop', 'bodyhit', 'bodyhit', 'bodyhit', 'bodyhit', 'bodyhit']);
    near(s.core[4].a, s.a, 1e-12, 'the shaft');
    near(s.core[4].b, s.b, 1e-12, 'the shaft');
    for (const c of s.core.slice(5)) {
      near(c.a, s.b, 1e-12, 'a stroke starts at the tip');
      const back = sub(c.b, c.a), d = sub(s.a, s.b), cos = (back[0] * d[0] + back[1] * d[1] + back[2] * d[2]) / Math.hypot(...back) / Math.hypot(...d);
      // within the body's small rest tilt (bodyPoint), as every other piece of the car
      within(Math.acos(cos) * 180 / Math.PI, 25, 0.05, 'back towards the tail at 25 degrees');
      within(Math.hypot(...back), 0.2, 0.002, 'stroke length');
    }
  }
  // a slanted push: the tip on the box, along the line from its middle
  const u = [0.6, -0.48, 0.64], [s] = arrow(u, 5);
  const reach = Math.min(...[0, 1, 2].map(k => (hi[k] - lo[k]) / 2 / Math.abs(u[k])));
  near(s.b, P(...middle.map((m, k) => m + reach * u[k])), 1e-9, 'slanted tip');
  // placed with the body: a pose turns and moves it as the rest of the car
  const turn = { R: [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], t: [1, 2, 3] };
  const [moved] = arrow([1, 0, 0], 23, turn), [still] = arrow([1, 0, 0], 23);
  near(moved.a, apply(turn, still.a), 1e-9, 'tail placed');
  near(moved.b, apply(turn, still.b), 1e-9, 'tip placed');
});

test('the hit arrow\'s length: the square root of the speed change, the weakest still seen, the largest held', () => {
  const { hitArrowLength, HIT_ARROW_MIN_M, HIT_ARROW_MAX_M } = view3d;
  within(hitArrowLength(23), 1.5, 0.02, '23 km/h about 1.5 m');
  assert.equal(hitArrowLength(0.2), HIT_ARROW_MIN_M, '0.2 km/h: the least length');
  assert.ok(HIT_ARROW_MIN_M >= 0.3);
  assert.equal(hitArrowLength(119), HIT_ARROW_MAX_M, '119 km/h: held');
  assert.ok(HIT_ARROW_MAX_M <= 1.6);
  within(hitArrowLength(9) / hitArrowLength(4), 1.5, 1e-9, 'by the square root');
  assert.equal(hitArrowLength(0), HIT_ARROW_MIN_M);
});

test('the hit arrow only with a pose, a hit, collision boxes and usable values; drawn in the hit marks\' yellow, apart from the Arrows checkbox', () => {
  const { hitArrowSegs } = view3d;
  const hit = { from: [1, 0, 0], kmh: 3 };
  assert.equal(hitArrowSegs({ ...scene, pose: IDENTITY, hit }).length, 1);
  for (const sc of [{ ...scene, hit }, { ...scene, pose: IDENTITY, hit: null }, { ...scene, pose: IDENTITY },
    { ...scene, pose: IDENTITY, hit, car: { ...scene.car, boxes: [] } }, { ...scene, pose: IDENTITY, hit: { from: [0, 0, 0], kmh: 3 } },
    { ...scene, pose: IDENTITY, hit: { from: [1, 0, 0], kmh: NaN } }]) assert.deepEqual(hitArrowSegs(sc), []);
  // in the scene: the same pieces, with or without the Arrows checkbox; none without a hit
  const all = sc => buildScene(sc).filter(s => s.core?.some(c => c.kind === 'bodyhit'));
  assert.deepEqual(all({ ...scene, pose: IDENTITY, hit, arrows: false }), hitArrowSegs({ ...scene, pose: IDENTITY, hit }));
  assert.deepEqual(all({ ...scene, pose: IDENTITY, hit, arrows: true }), hitArrowSegs({ ...scene, pose: IDENTITY, hit }));
  assert.deepEqual(all({ ...scene, pose: IDENTITY }), []);
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.match(src, /bodyhit: col\('--gforce'\)/, 'the yellow of the hit marks (page.js fills them with --gforce)');
  const doc = src.slice(src.indexOf('The scene as line segments'), src.indexOf('export function buildScene'));
  assert.match(doc, /scene\.hit {4}\{ from: \[x, y, z\], kmh, text \} \| null/);
});

test('the hit arrow\'s number: near the head, on the shaft a little behind it, placed with the body; none without a text', () => {
  const { hitLabel, hitArrowSegs, hitArrowLength, HIT_LABEL_BACK } = view3d;
  const hit = { from: [1, 0, 0], kmh: 23, text: '5860 kg' };
  const sc = { ...scene, pose: IDENTITY, hit };
  const lab = hitLabel(sc), [arrow] = hitArrowSegs(sc);
  assert.equal(lab.text, '5860 kg');
  near(lab.tip, arrow.b, 1e-12, 'the tip');
  // 0.2 m of head and HIT_LABEL_BACK behind the tip, along the shaft, so near the head and not at the far tail
  const back = 0.2 + HIT_LABEL_BACK;
  near(sub(lab.at, lab.tip), [back, 0, 0], 1e-9, 'behind the head');
  assert.ok(back < hitArrowLength(23));
  // a short arrow (its head half of it): behind its head all the same, never past its tail
  const short = hitLabel({ ...sc, hit: { ...hit, kmh: 0.2 } }), len = hitArrowLength(0.2);
  near(sub(short.at, short.tip), [Math.min(len, len / 2 + HIT_LABEL_BACK), 0, 0], 1e-9, 'a short arrow');
  for (const none of [{ ...sc, hit: { ...hit, text: '' } }, { ...sc, hit: { from: [1, 0, 0], kmh: 23 } }, { ...scene, hit }, { ...sc, hit: null }]) {
    assert.equal(hitLabel(none), null);
  }
});

test('hitLabelSpot: beside the shaft on the side facing up, on the right of an upright shaft, clear of the arrow, inside the view', () => {
  const { hitLabelSpot, HIT_LABEL_GAP, HIT_LABEL_H, HIT_LABEL_UPRIGHT } = view3d;
  const W = 800, H = 450, w = 50;
  // a level shaft going right from the tip at 400, 200: the text above the shaft, either way the shaft runs
  let s = hitLabelSpot([440, 200], [400, 200], w, W, H);
  within(s.x, 440, 1e-9, 'beside the point behind the head');
  within(s.y - 4, 200 - HIT_LABEL_GAP - HIT_LABEL_H / 2, 1e-9, 'above the shaft, clear of it');
  s = hitLabelSpot([360, 200], [400, 200], w, W, H);
  within(s.y - 4, 200 - HIT_LABEL_GAP - HIT_LABEL_H / 2, 1e-9, 'the shaft running left: above all the same');
  // a slanting shaft: on its upper side
  s = hitLabelSpot([440, 240], [400, 200], w, W, H);
  assert.ok(s.x > 440 && s.y - 4 < 240, 'up and right of a shaft running down to the right');
  s = hitLabelSpot([360, 240], [400, 200], w, W, H);
  assert.ok(s.x < 360 && s.y - 4 < 240, 'up and left of a shaft running down to the left');
  // an upright shaft, pointing up or down, and one just inside the band: the text to the right, its whole width clear
  for (const at of [[400, 160], [400, 240], [400 + 0.9 * HIT_LABEL_UPRIGHT * 40, 240]]) {
    s = hitLabelSpot(at, [400, 200], w, W, H);
    assert.ok(s.x - w / 2 >= at[0] + HIT_LABEL_GAP - 1e-6, `right of the shaft at ${at}: ${s.x}`);
  }
  // just outside the band: the side facing up again
  s = hitLabelSpot([400 + 1.1 * HIT_LABEL_UPRIGHT * 40, 240], [400, 200], w, W, H);
  assert.ok(s.y - 4 < 240, 'outside the band: above');
  // the arrow pointing at the camera: above the point
  s = hitLabelSpot([400, 200], [400.5, 200], w, W, H);
  within(s.x, 400, 1e-9, 'over the point');
  assert.ok(s.y - 4 < 200 - HIT_LABEL_GAP, 'above');
  // the head near or past the view's edge: the text held inside the view
  for (const [at, tip] of [[[795, 5], [790, 10]], [[-30, 500], [-20, 490]], [[2, 448], [0, 440]]]) {
    s = hitLabelSpot(at, tip, w, W, H);
    assert.ok(s.x - w / 2 >= 4 - 1e-9 && s.x + w / 2 <= W - 4 + 1e-9, `inside left and right: ${s.x}`);
    assert.ok(s.y - 4 - HIT_LABEL_H / 2 >= 4 - 1e-9 && s.y - 4 + HIT_LABEL_H / 2 <= H - 4 + 1e-9, `inside top and bottom: ${s.y}`);
  }
});

test('the hit arrow\'s number keeps its side of the shaft while the car turns a little (the real scene, every view)', () => {
  const { hitLabel, hitLabelSpot } = view3d;
  const W = 800, H = 500, w = 50;
  // the car turned about its up axis and rolled by a, as a pose of a run playing
  const turned = a => {
    const c = Math.cos(a), s = Math.sin(a), cr = Math.cos(a / 2), sr = Math.sin(a / 2);
    const yaw = [[c, 0, s], [0, 1, 0], [-s, 0, c]], roll = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
    const R = yaw.map(r => [0, 1, 2].map(k => r[0] * roll[0][k] + r[1] * roll[1][k] + r[2] * roll[2][k]));
    return { R, t: [0, 0, 0] };
  };
  const froms = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0.7, -0.3, 0.65]];
  let cases = 0;
  withCanvas(view => {
    for (const name of ['three', 'front', 'side', 'top', 'rear']) {
      view.setView(name);
      for (const from of froms) {
        const ways = [];
        for (const a of [0, 0.001, 0.002, 0.005, 0.01, 0.015, 0.02, -0.001, -0.01, -0.02]) {
          view.set({ ...scene, pose: turned(a), hit: { from, kmh: 23, text: '5860 kg' } });
          const lab = hitLabel(view.scene), at = view.project(lab.at, W, H), tip = view.project(lab.tip, W, H);
          const spot = hitLabelSpot(at, tip, w, W, H);
          // the way from the point on the shaft to the text's middle (the text is never held at the view's edge here)
          const dx = spot.x - at[0], dy = spot.y - 4 - at[1], d = Math.hypot(dx, dy);
          ways.push([dx / d, dy / d]);
        }
        // no jump to the other side of the shaft: every two ways less than 90 degrees apart
        let least = 1;
        for (const p of ways) for (const q of ways) least = Math.min(least, p[0] * q[0] + p[1] * q[1]);
        assert.ok(least > 0, `${name}, from ${from}: ${ways.map(p => p.map(x => x.toFixed(2)).join(',')).join(' ')}`);
        cases++;
      }
    }
  });
  assert.equal(cases, 30);
});

test('the hit arrow\'s number is drawn like the g arrow\'s: the same font and backdrop, in the hit\'s yellow', () => {
  const src = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const part = src.slice(src.indexOf('const knock = hitLabel(this.scene);'), src.indexOf("if (this.mode === 'push') this.drawHandles"));
  assert.match(part, /ctx\.strokeStyle = colours\.pill;\s*ctx\.strokeText\(knock\.text, spot\.x, spot\.y\);\s*ctx\.fillStyle = colours\.bodyhit;\s*ctx\.fillText\(knock\.text, spot\.x, spot\.y\);/);
  assert.match(part, /ctx\.lineWidth = 3;/);
  assert.ok(src.indexOf('const pull = accelLabel(this.scene);') < src.indexOf('const knock = hitLabel(this.scene);'), 'after the g label, in its font');
});
