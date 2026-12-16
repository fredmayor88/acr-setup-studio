// The model's input from a car, its axles, a setup's values and the tyres (js/setups/given.js): the page and code without
// a browser use the same. The numbers below are what page.js's own functions gave before they moved to the module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from '../testlib/setupsAllCars.js';
import { axleValues, measuresOf, replayGiven, rodOf, setupFor, tyreStiffness } from '../js/setups/given.js';

const close = (actual, want, what) => {
  if (typeof want !== 'number') return assert.deepEqual(actual, want, what);
  assert.ok(Math.abs(actual - want) <= 1e-9 * Math.max(1, Math.abs(want)), `${what}: ${actual}, want ${want}`);
};
const closeAll = (actual, want, what) => {
  for (const k of Object.keys(want)) {
    if (want[k] !== null && typeof want[k] === 'object') closeAll(actual[k], want[k], `${what}.${k}`);
    else close(actual[k], want[k], `${what}.${k}`);
  }
};

/** A car's default setup of that name on a compound, as the page holds it. */
function caseOf(slug, name, compound) {
  const { data, game, axles } = load(slug);
  const setup = data.setups.find(s => s.name === name);
  assert.ok(setup, `${slug}: ${name}`);
  return { car: game, axles, values: { ...setup.values }, compound };
}

// per axle: the measures (the axle's own measure() and what the tyre and the disc add); the replay's setup and pressures; the rods
const PINNED = [
  ['lancia-stratos', 'Tarmac · Balanced', 'TarmacSoft', {
    front: { stiffness: 221250, squash: 0.009920414503889136, loadedRadius: 0.2860795893108081, ring: 0.05, disc: 'APLockheed_CP4448-81_267x28_Baffled_5x108_APLockheedDisc00', travel: -0.00042849224522285563, rideHeight: 0.07378568046030688, wheelRate: 22287.202049240022, camber: -2.0851307090387907, toeOut: -0.009498770114063932 },
    rear: { stiffness: 276470, squash: 0.011343213988004312, loadedRadius: 0.28465678982669296, ring: 0.065, disc: 'APLockheed_CP4448-81_267x28_Baffled_5x108_APLockheedDisc00_LanciaStratosHF_Rear', travel: 0.0002370792559901247, rideHeight: 0.08231971092833071, wheelRate: 41479.04033991153, camber: -1.9030570482374194, toeOut: 0.00013145199401042203 },
    setup: { front: { ring: 0.05, k: 65000, rod: 0, arb: 3250 }, rear: { ring: 0.065, k: 42500, rod: 0, arb: 2500 } },
    pressure: { front: 25, rear: 26 }, rod: [0, 0] }],
  // a live rear axle; no anti-roll bar setting: the car's own bar; a front toe of the setup: a rod
  ['alfa-romeo-gta-1300-junior-1972', 'Tarmac · Balanced', 'TarmacSoft', {
    front: { stiffness: 225650, squash: 0.009640449844823559, loadedRadius: 0.25585955921508247, ring: 0.02329999953508377, disc: 'AlfaRomeo_250mm_Type1_250x22_Planar_4x108_AlfaRomeoDisc00', travel: 0.00733879584407475, rideHeight: 0.08032075717212468, wheelRate: 24525.521908300332, camber: -0.4792760333239911, toeOut: -0.1653682375733238 },
    rear: { stiffness: 225650, squash: 0.010742526002727959, loadedRadius: 0.25475748305717805, ring: 0.07109999656677246, disc: 'ATE_24.0109-0101.1_267x9.5_Planar_4x108_ATEDisc00', travel: 0.0012256315157486595, rideHeight: 0.1723318453425463, wheelRate: 23858.723882736966, camber: 4.515341643619897e-17, toeOut: -6.347346740681141e-15 },
    setup: { front: { ring: 0.02329999953508377, k: 200000, rod: 0.0005, arb: 4500 }, rear: { ring: 0.07109999656677246, k: 26000, rod: 0, arb: 0 } },
    pressure: { front: 27, rear: 27 }, rod: [0.0005, 0] }],
  // toe on both axles, the front rod of the opposite sign
  ['subaru-impreza-555-s3-1993', 'Tarmac · Balanced', 'TarmacSoft', {
    front: { stiffness: 244350, squash: 0.016192688361861426, loadedRadius: 0.3078073125918129, ring: 0.062, disc: 'Brembo_09.5759_380/290-32_380x32_Baffled_5x100_BremboDisc08', travel: 0.0002625349670694277, rideHeight: 0.10845477696193981, wheelRate: 57273.594939822484, camber: -3.2115232743064723, toeOut: -0.13080890764154562 },
    rear: { stiffness: 251825, squash: 0.011704931437614249, loadedRadius: 0.31229506951606006, ring: 0.051, disc: 'Brembo_313mm_Type3_313x25.4_Baffled_5x100_BremboDisc09_SubaruImprezaS3555_Rear', travel: 0.000745871887849603, rideHeight: 0.12927719161434023, wheelRate: 48121.87131597966, camber: -2.726756930156998, toeOut: -0.14933814302752701 },
    setup: { front: { ring: 0.062, k: 60000, rod: -0.0003, arb: 12500 }, rear: { ring: 0.051, k: 50000, rod: 0.0005, arb: 13500 } },
    pressure: { front: 26, rear: 27 }, rod: [-0.0003, 0.0005] }],
  // a compound the car does not have: its first
  ['lancia-stratos', 'Gravel · Balanced', 'NoSuchCompound', {
    front: { stiffness: 242220, squash: 0.009061562666111267, loadedRadius: 0.286938441148586, ring: 0.115, disc: 'Girling_271mm_Type1_271x22_Planar_5x108_GirlingDisc00', travel: -0.037628178996564544, rideHeight: 0.11184421904942646, wheelRate: 11771.114458974807, camber: -1.4189288293492874, toeOut: -1.3066954990869628 },
    rear: { stiffness: 293410, squash: 0.010688314547096392, loadedRadius: 0.28531168926760087, ring: 0.118, disc: 'Girling_271mm_Type2_271x20_Planar_5x108_GirlingDisc01', travel: -0.03841722271048129, rideHeight: 0.12162891233571002, wheelRate: 32220.14898334919, camber: -2.351660777733895, toeOut: -0.05924755762253741 },
    setup: { front: { ring: 0.115, k: 35000, rod: 0, arb: 1250 }, rear: { ring: 0.118, k: 35000, rod: 0, arb: 0 } },
    pressure: { front: 28, rear: 28 }, rod: [0, 0] }],
];

for (const [slug, name, compound, want] of PINNED) {
  test(`${slug}, ${name}, ${compound}: the measures, the replay's input and the rods as the page worked them out`, () => {
    const c = caseOf(slug, name, compound);
    const tyres = c.car.compounds[compound] ?? Object.values(c.car.compounds)[0];
    const M = measuresOf(c);
    assert.deepEqual(Object.keys(M), ['front', 'rear']);
    for (const w of ['front', 'rear']) {
      const { disc, travel, rideHeight, wheelRate, camber, toeOut, ...own } = want[w];
      assert.deepEqual(Object.keys(M[w]), ['m', 'tyre', 'disc', 'stiffness', 'squash', 'loadedRadius', 'ring'], w);
      closeAll(M[w], own, w);
      closeAll(M[w].m, { travel, rideHeight, wheelRate, camber, toeOut }, `${w}.m`);
      assert.equal(M[w].tyre, tyres[w].tyre, `${w}: the car's own tyre object`);
      assert.equal(M[w].disc, c.car.discs[disc], `${w}: the car's own disc object`);
    }
    const g = replayGiven(c);
    assert.equal(g.car, c.car);
    assert.equal(g.axles, c.axles);
    closeAll(g.setup, want.setup, 'setup');
    assert.deepEqual(g.pressure, want.pressure);
    for (const w of ['front', 'rear']) assert.equal(g.tyres[w], tyres[w].tyre);
    ['front', 'rear'].forEach((w, i) => close(rodOf(c.axles[w], w, c.values), want.rod[i], `rod ${w}`));
    ['front', 'rear'].forEach(w => assert.equal(setupFor(c.car, w, c.values).arb, want.setup[w].arb, `arb ${w}`));
  });
}

test('setupFor: the dampers, their knees, ring, spring and toe of the setup; the anti-roll bar the setup\'s, else the car\'s own, else 0', () => {
  const v = { 'Suspensions.Front.AdjusterRing': 0.05, 'Suspensions.Front.SpringStiffness': 65000, 'Wheels.Front.Toe': 0.001,
    'Dampers.Front.SlowBump': 1, 'Dampers.Front.SlowRebound': 2, 'Dampers.Front.FastBump': 3, 'Dampers.Front.FastRebound': 4,
    'Dampers.Front.BumpTransition': 0.125, 'Dampers.Front.ReboundTransition': 0.2, 'Axles.Front.ARBStiffness': 3250 };
  assert.deepEqual(setupFor({ arb: { front: 100 } }, 'front', v),
    { ring: 0.05, k: 65000, toe: 0.001, slowBump: 1, slowRebound: 2, fastBump: 3, fastRebound: 4, kneeBump: 0.125, kneeRebound: 0.2, arb: 3250 });
  // no knee setting: none, so the simulation takes the car's data's
  assert.deepEqual([setupFor({}, 'rear', v).kneeBump, setupFor({}, 'rear', v).kneeRebound], [undefined, undefined]);
  assert.equal(setupFor({ arb: { rear: 900 } }, 'rear', v).arb, 900);
  assert.equal(setupFor({}, 'rear', v).arb, 0);
  assert.equal(setupFor({}, 'rear', v).toe, 0, 'no toe setting: 0');
});

test('replayGiven gives the setup\'s front brake bias for the setup check; a car without the setting: undefined', () => {
  assert.equal(replayGiven(caseOf('lancia-stratos', 'Tarmac · Balanced', 'TarmacSoft')).frontBias, 0.53);
  assert.equal(replayGiven(caseOf('skoda-fabia-rs-rally2-2022', 'Gravel · Balanced', 'GravelSoft')).frontBias, 0.5);
  const mini = replayGiven(caseOf('mini-cooper-s-1964', 'Tarmac · Balanced', 'TarmacSoft'));
  assert.ok('frontBias' in mini && mini.frontBias === undefined);
});

test('axleValues: a setting the car does not have stays undefined; tyreStiffness: the pressure given, else the tyre\'s ideal, else 25 psi', () => {
  assert.deepEqual(axleValues('rear', { 'Suspensions.Rear.SpringStiffness': 1 }), { ring: undefined, k: 1, camber: undefined, toe: undefined });
  const tyre = { stiffnessDeflated: 1000, stiffnessPerPsi: 10, pressureIdeal: 30 };
  assert.equal(tyreStiffness(tyre, 20), 1200);
  assert.equal(tyreStiffness(tyre, undefined), 1300);
  assert.equal(tyreStiffness({ stiffnessDeflated: 1000, stiffnessPerPsi: 10 }, null), 1250);
  assert.equal(tyreStiffness({ stiffnessDeflated: 1000 }, 20), 1000);
});

test('the module has no browser and no page state; page.js takes it from there and keeps no copy', () => {
  const mod = readFileSync(new URL('../js/setups/given.js', import.meta.url), 'utf8');
  assert.ok(!/\b(document|window|localStorage|S\.)/.test(mod.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), 'no DOM, no page state');
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  assert.match(page, /\nimport \{ axleValues, cap, compoundOf, measuresOf, prepareCar, rakeOf, replayGiven, rodOf, setupFor \} from '\.\/given\.js';\n/);
  for (const f of ['axleValues', 'tyreStiffness', 'setupFor', 'rodOf', 'replayGiven', 'measuresOf']) {
    assert.ok(!new RegExp(`\\nfunction ${f}\\(`).test(page), `no ${f} of its own`);
  }
  // nor its own axle name or compound lookup
  assert.ok(!/\nconst cap = /.test(page), 'no cap of its own');
  assert.ok(!/compounds\[S\.compound\]/.test(page), 'no compound lookup of its own');
  // the tyre's stiffness is worked out in the module only: the page's measures and the replay's squash
  for (const f of readdirSync(new URL('../js/setups/', import.meta.url)).filter(f => f.endsWith('.js') && f !== 'given.js')) {
    assert.ok(!readFileSync(new URL(`../js/setups/${f}`, import.meta.url), 'utf8').includes('stiffnessDeflated'), f);
  }
});

test('prepareCar gives the car what the page measures on its body (floor, lanes, ride height per lane and the least of them, boxes, crew) and its two axles; page.js useGame calls it and keeps no copy', async () => {
  const { prepareCar } = await import('../js/setups/given.js');
  const { Axle, bodyFloor, floorLanes, rideLanes, rideRefOfLanes } = await import('../js/setups/derived.js');
  for (const slug of ['lancia-stratos', 'peugeot-306-ii-maxi-1997', 'lancia-delta-s4-1986']) {
    const data = JSON.parse(readFileSync(`setups-data/${slug}.json`, 'utf8')), car = JSON.parse(readFileSync(`setups-data/${slug}.game.json`, 'utf8')).car;
    const out = prepareCar(car, data.body);
    assert.equal(out.car, car, `${slug}: the same car object, prepared in place`);
    assert.deepEqual(car.floor, bodyFloor(data.body, car), slug);
    assert.equal(car.floorSlope, car.floor.slope, slug);
    assert.deepEqual(car.floorLanes, floorLanes(data.body), slug);
    assert.deepEqual(car.rideLanes, rideLanes(data.body, car), slug);
    assert.deepEqual(car.rideRef, rideRefOfLanes(car.rideLanes), slug);
    assert.equal(car.boxes, data.body.boxes, slug);
    const b = data.body;
    assert.deepEqual(car.crew, { driverEye: b.driverEye, coDriverEye: b.coDriverEye, fuelTank: b.fuelTank, engine: b.engine, gearbox: b.gearbox, floorY: car.floor.y0 }, slug);
    for (const w of ['front', 'rear']) {
      assert.ok(out.axles[w] instanceof Axle, `${slug} ${w}`);
      assert.equal(out.axles[w].which, w);
      assert.equal(out.axles[w].rideRef, car.rideRef[w], `${slug} ${w}: the axle reads the ride height`);
    }
    // the tests' own loader measures the same car
    assert.deepEqual(load(slug).game.rideRef, car.rideRef, slug);
  }
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  const at = page.indexOf('\nfunction useGame(');
  const useGame = page.slice(at, page.indexOf('\n}\n', at) + 2);
  assert.match(useGame, /\n {2}S\.axles = prepareCar\(game, S\.data\.body\)\.axles;\n/);
  assert.ok(!/rideLanes|rideRefOfLanes|bodyFloor|floorLanes|new Axle/.test(useGame), 'useGame keeps no copy');
  assert.match(page, /\nimport \{ [^}]*\bprepareCar\b[^}]*\} from '\.\/given\.js';\n/);
});
