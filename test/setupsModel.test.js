import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changed, check, decimals, format, options, parse, problems, rangeTip, settle, step }
  from '../js/setups/model.js';

const data = JSON.parse(readFileSync('setups-data/lancia-stratos.json', 'utf8'));
const P = id => data.params.find(p => p.id === id);
const ring = P('Suspensions.Front.AdjusterRing');
const toe = P('Wheels.Front.Toe');
const spring = P('Suspensions.Front.SpringStiffness');
const tarmac = data.setups.find(s => s.surface === 'Tarmac').values;

test('decimals show every step', () => {
  assert.equal(decimals(0.001), 3);
  assert.equal(decimals(0.0001), 4);
  assert.equal(decimals(7500), 0);
  assert.equal(decimals(0.1), 1);
});

test('typed values: a decimal comma works, out of range is refused, off-grid snaps with a note', () => {
  assert.deepEqual(parse(ring, '0,057'), { ok: true, value: 0.057 });
  assert.equal(parse(ring, '0.3').ok, false);
  assert.match(parse(ring, '0.3').error, /0\.000 to 0\.250/);
  assert.equal(parse(ring, 'abc').ok, false);
  const r = parse(spring, '60000');
  assert.equal(r.value, 57500);
  assert.match(r.note, /steps of 7500/);
  assert.deepEqual(parse(toe, '-0.0003'), { ok: true, value: -0.0003 });
});

test('a step stays on the grid and inside the range', () => {
  assert.equal(step(ring, 0.05, 1), 0.051);
  assert.equal(step(ring, 0.05, -1, 10), 0.04);
  assert.equal(step(ring, 0.25, 1), 0.25);
  assert.equal(step(toe, 0, 1), 0.0001);
  assert.equal(step(spring, 35000, -1), 35000);
});

test('the game defaults are all legal', () => {
  for (const s of data.setups) assert.deepEqual(problems(data.params, s.values), [], s.name);
});

test('a new disc brings a caliper that fits it, and pads of the same grade', () => {
  const v = settle(data.params, { ...tarmac, 'Brakes.Front.Disc': 'Girling_271mm_Type1_271x22_Planar_5x108_GirlingDisc00' });
  const cal = options(P('Brakes.Front.Caliper'), v).map(o => o.id);
  assert.ok(cal.includes(v['Brakes.Front.Caliper']));
  assert.equal(format(P('Brakes.Front.PadCompound'), v['Brakes.Front.PadCompound']), 'Medium');
  assert.match(v['Brakes.Front.PadCompound'], /^Type07_/);
  assert.deepEqual(problems(data.params, v), []);
});

test('settle leaves a missing caliper or pads missing when nothing fits, and changes no other key', () => {
  const v = { ...tarmac, 'Brakes.Front.Disc': 'Nope' };
  delete v['Brakes.Front.Caliper'];
  delete v['Brakes.Front.PadCompound'];
  const out = settle(data.params, v);
  assert.ok(!Object.hasOwn(out, 'Brakes.Front.Caliper'), 'no caliper key');
  assert.ok(!Object.hasOwn(out, 'Brakes.Front.PadCompound'), 'no pads key');
  assert.deepEqual(Object.keys(out).sort(), Object.keys(v).sort());
  assert.deepEqual(out, v);
});

test('an option from another car is caught', () => {
  const v = { ...tarmac, 'Brakes.Front.Disc': 'Nope' };
  assert.deepEqual(problems(data.params, v).map(x => x.id), ['Brakes.Front.Disc', 'Brakes.Front.Caliper']);
});

test('changed lists the values that differ from the base', () => {
  assert.deepEqual([...changed(data.params, { ...tarmac, 'Wheels.Front.Toe': 0.0002 }, tarmac)], ['Wheels.Front.Toe']);
});

test('check refuses fractions on a whole-number setting', () => {
  assert.equal(check(P('Differentials.Rear.LSDFrictionPlates'), 3.5).ok, false);
});

test('a rubber bump stop: nothing before contact, then progressively stiffer', async () => {
  const { rubberForce } = await import('../js/setups/derived.js');
  // DA_Bumpstop_17, the Stratos front stop
  const stop = { Length: 0.03, BaseArea: 0.002, AreaReduction: 0.35, C1Coeff: 0.75, C2Coeff: 0.16 };
  assert.equal(rubberForce(stop, 0), 0);
  assert.equal(rubberForce(stop, -0.01), 0);
  const f = [0.002, 0.005, 0.01, 0.02].map(d => rubberForce(stop, d));
  for (let i = 1; i < f.length; i++) assert.ok(f[i] > f[i - 1]);
  // stiffer per millimetre the further in: progressive
  assert.ok((f[3] - f[2]) / 10 > (f[1] - f[0]) / 3);
  // the game's own formula (acr.exe 0x144ee67f0): at 10 mm in, s = 1.5
  const s = 1.5, at10 = 2 * (0.75 + 0.16 * s) * (s - 1 / (s * s)) * 0.002 * (1 - 0.35 / s) * 1e6;
  assert.ok(Math.abs(f[2] - at10) < 1e-6);
  // past 70 % of its length the rubber adds nothing more; past 85 % a rigid contact takes over
  assert.equal(rubberForce(stop, 0.022), rubberForce(stop, 0.025));
  assert.ok(rubberForce(stop, 0.03) > 5 * rubberForce(stop, 0.025));
  // a straight block of the same rubber is stiffer than the tapered one
  assert.ok(rubberForce({ ...stop, AreaReduction: 0 }, 0.005) > f[1]);
});

test('the damper: slow below the knee speed, fast above it, in both directions', async () => {
  const { damperForce } = await import('../js/setups/dynamics.js');
  const d = { slowBump: 4000, fastBump: 2000, slowRebound: 6000, fastRebound: 3000, kneeBump: 0.1, kneeRebound: 0.1 };
  assert.equal(damperForce(0, d), 0);
  assert.equal(damperForce(0.05, d), 200);
  assert.equal(damperForce(0.2, d), 4000 * 0.1 + 2000 * 0.1);
  assert.equal(damperForce(-0.05, d), -300);
  assert.equal(damperForce(-0.3, d), -(6000 * 0.1 + 3000 * 0.2));
});

test('the 3D view: +x is the car\'s left, and the Front view looks at the front of the car', async () => {
  globalThis.window ??= {};
  const { View3D } = await import('../js/setups/view3d.js');
  const v = Object.create(View3D.prototype);
  v.pan = [0, 0, 0]; v.target = [0, 0.3, 0];
  const P = p => v.project(p, 1000, 600);
  // from behind (the Rear view), looking forward: the car's left is on the left of the screen
  v.cam = { yaw: Math.PI, pitch: 0.06, dist: 4.3 };
  assert.ok(P([0, 0.3, -0.9])[2] < P([0, 0.3, 1.3])[2], 'rear view: the rear is nearer');
  assert.ok(P([0.7, 0.3, 0])[0] < 500, 'rear view: +x (left) on the left of the screen');
  // the Front view: the front is nearer, and the car's left is on the right of the screen
  v.cam = { yaw: 0, pitch: 0.06, dist: 4.3 };
  assert.ok(P([0, 0.3, 1.3])[2] < P([0, 0.3, -0.9])[2], 'front view: the front is nearer');
  assert.ok(P([0.7, 0.3, 0])[0] > 500, 'front view: +x (left) on the right of the screen');
});

test('drive round 65: the tooltip of the range bar: the range, and how to set it only while the value can be changed', () => {
  assert.equal(rangeTip(spring), '35000 to 80000 N/m. Click or drag to set.');
  assert.equal(rangeTip(spring, false), '35000 to 80000 N/m. Click or drag to set.');
  assert.equal(rangeTip(spring, true), '35000 to 80000 N/m.');
  const plates = P('Differentials.Rear.LSDFrictionPlates');
  assert.equal(plates.unit, '');
  assert.equal(rangeTip(plates, true), `${plates.min} to ${plates.max}.`);
  assert.equal(rangeTip(plates), `${plates.min} to ${plates.max}. Click or drag to set.`);
});

// ---- drive round 145: the brake bias moves in the game's own step

const carData = slug => JSON.parse(readFileSync(`setups-data/${slug}.json`, 'utf8'));
const bias = P('Brakes.BrakesMain.FrontBias'); // the Stratos: 0.005, from its car data
const bias037 = carData('lancia-037-evoluzione-2-1984').params.find(p => p.id === 'Brakes.BrakesMain.FrontBias');

test('drive round 145: the bias step in every car\'s data: the car\'s own (0.005 on all 14, the 037 too), the range as it was', () => {
  const withBias = ['audi-quattro-gr4-1981', 'citroen-xsara-wrc-2003', 'fiat-131-abarth-1976', 'hyundai-i20-rally2-2021',
    'lancia-037-evoluzione-2-1984', 'lancia-delta-integrale-evoluzione-1992', 'lancia-delta-s4-1986',
    'lancia-delta-s4-evo2-italtecnica-2021', 'lancia-stratos', 'peugeot-206-wrc-1999', 'peugeot-306-ii-maxi-1997',
    'skoda-fabia-rs-rally2-2022', 'subaru-impreza-555-s3-1993', 'volkswagen-polo-gti-r5-2018'];
  for (const slug of withBias) {
    const p = carData(slug).params.find(x => x.id === 'Brakes.BrakesMain.FrontBias');
    assert.deepEqual([p.kind, p.min, p.max, p.step], ['float', 0.25, 0.75, 0.005], slug);
  }
  // the other setting without bounds of its own keeps its fixed step
  for (const slug of ['alfa-romeo-gta-1300-junior-1972', 'alpine-a110-1-8-1973', 'fiat-124-abarth-rally-16v-1974',
    'lancia-fulvia-coupe-hf-1970', 'mini-cooper-s-1964']) {
    const p = carData(slug).params.find(x => x.id === 'Brakes.BrakesMain.ProportioningRatio');
    assert.deepEqual([p.min, p.max, p.step], [0, 1, 0.01], slug);
  }
});

test('drive round 145: a bias of 0.515 shows three decimals; - and + move by 0.005, with Shift by ten steps', () => {
  assert.equal(decimals(bias.step), 3);
  assert.equal(format(bias, 0.515), '0.515');
  assert.equal(format(bias, 0.53), '0.530');
  assert.equal(step(bias, 0.515, 1), 0.52);
  assert.equal(step(bias, 0.515, -1), 0.51);
  assert.equal(step(bias, 0.515, 1, 10), 0.565);
  assert.equal(step(bias, 0.515, -1, 10), 0.465);
  assert.equal(step(bias, 0.75, 1), 0.75, 'kept inside the range');
  assert.equal(step(bias, 0.26, -1, 10), 0.25);
  // the Lancia 037 as every car: its setup asset's 0.001 is not what the game's screen does
  assert.equal(step(bias037, 0.515, 1), 0.52);
  assert.equal(parse(bias037, '0.513').value, 0.515);
});

test('drive round 145: a typed 0.513 rounds to 0.515 with the usual note; 0.585 is on the grid', () => {
  const r = parse(bias, '0.513');
  assert.equal(r.ok, true);
  assert.equal(r.value, 0.515);
  assert.equal(r.note, 'Rounded to 0.515: the game moves in steps of 0.005');
  assert.deepEqual(parse(bias, '0,585'), { ok: true, value: 0.585 });
  assert.deepEqual(check(bias, 0.53), { ok: true, value: 0.53 }, 'a value on a whole hundredth, as before');
  assert.match(parse(bias, '0.8').error, /0\.250 to 0\.750/);
});

test('drive round 145: the range bar under the bias box: the range as before', () => {
  assert.equal(rangeTip(bias), '0.25 to 0.75. Click or drag to set.');
  assert.equal(rangeTip(bias037, true), '0.25 to 0.75.');
});

test('drive round 145: a setup with a bias of 0.585 has no problem; nor one on a whole hundredth', () => {
  for (const v of [0.585, 0.515, 0.53]) {
    assert.deepEqual(problems(data.params, { ...tarmac, 'Brakes.BrakesMain.FrontBias': v }), [], String(v));
  }
});
