// The setup a run file holds, on the Setups page (js/setups/runsetup.js): made into a setup of the page, and
// which setup opening the file puts on screen. With real car data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSetupChoice, runSetupKey, runSetupOwn, runSetupSurface } from '../js/setups/runsetup.js';
import { settle } from '../js/setups/model.js';

const load = slug => JSON.parse(readFileSync(new URL(`../setups-data/${slug}.json`, import.meta.url), 'utf8'));

/** What the page hands over (page.js paramsFor, compoundFor, the surfaces of the defaults and of the stages). */
function carOf(data, stageSurfaces = ['Tarmac', 'Gravel', 'Snow']) {
  const paramsFor = surface => data.params.map(p => (p.bySurface?.[surface ?? ''] ? { ...p, ...p.bySurface[surface ?? ''] } : p));
  return {
    params: data.params, setups: data.setups, compounds: data.compounds,
    surfaces: [...new Set([...data.setups.map(d => d.surface), ...stageSurfaces])],
    paramsFor, compoundFor: surface => data.defaultCompound[surface] ?? (surface === 'Snow' ? 'FullSnow' : data.compounds[0].id),
  };
}

const stratos = load('lancia-stratos');
const car = carOf(stratos);
const gravel = stratos.setups.find(d => d.surface === 'Gravel');
const tarmac = stratos.setups.find(d => d.surface === 'Tarmac');
// the page's list: the defaults as setupOf gives them, then an own setup
const mineValues = settle(car.paramsFor('Gravel'), { ...gravel.values, 'Suspensions.Front.SpringStiffness': 50000 });
const list = [
  ...stratos.setups.map(d => ({ src: { kind: 'default', key: d.name }, name: d.name, surface: d.surface, values: { ...d.values } })),
  { src: { kind: 'save', key: '1765000000000Loose' }, name: 'Loose', surface: 'Gravel', values: mineValues },
];
const file = (over = {}) => ({ name: gravel.name, surface: 'Gravel', values: { ...gravel.values }, compound: 'GravelHard', ...over });

test('the same name, surface and values as a game default: that default, with the file\'s tyres', () => {
  assert.deepEqual(runSetupChoice(file(), car, list), { src: { kind: 'default', key: gravel.name }, compound: 'GravelHard' });
  assert.deepEqual(runSetupChoice(file({ name: tarmac.name, surface: 'Tarmac', values: { ...tarmac.values }, compound: 'TarmacSoft' }), car, list),
    { src: { kind: 'default', key: tarmac.name }, compound: 'TarmacSoft' });
});

test('the same as an own setup of the list: that setup', () => {
  assert.deepEqual(runSetupChoice(file({ name: 'Loose', values: { ...mineValues } }), car, list),
    { src: { kind: 'save', key: '1765000000000Loose' }, compound: 'GravelHard' });
});

test('a difference in one value: the file\'s own setup, of kind run, with base values the page can show', () => {
  const values = { ...gravel.values, 'Suspensions.Front.SpringStiffness': 57500 };
  const c = runSetupChoice(file({ values }), car, list);
  assert.equal(c.src.kind, 'run');
  assert.equal(c.src.key, c.entry.key);
  assert.equal(c.compound, 'GravelHard');
  assert.deepEqual(c.entry, { key: c.entry.key, name: gravel.name, surface: 'Gravel', values: settle(car.paramsFor('Gravel'), values), compound: 'GravelHard' });
  // the name alone or the surface alone is not enough either
  assert.equal(runSetupChoice(file({ name: 'Gravel · Balanced (2)' }), car, list).src.kind, 'run');
  assert.equal(runSetupChoice(file({ name: 'Loose', values: { ...mineValues, 'Dampers.Front.SlowBump': 3000 } }), car, list).src.kind, 'run');
});

test('a file\'s setup with a surface the car does not have: none', () => {
  for (const surface of ['Moon', 'gravel']) assert.equal(runSetupChoice(file({ surface }), car, list), null, surface);
  assert.equal(runSetupChoice(null, car, list), null);
  assert.equal(runSetupOwn(file({ surface: 'Moon' }), car), null);
  // a surface of the stages with no default of its own: over the first default, as an own setup from the save file is
  const snow = runSetupOwn(file({ surface: 'Snow', compound: 'Nope' }), car);
  assert.equal(snow.surface, 'Snow');
  assert.equal(snow.compound, 'FullSnow', 'no such tyres: the surface\'s own');
  const onlyDefaults = carOf(stratos, []);
  assert.equal(runSetupOwn(file({ surface: 'Snow' }), onlyDefaults), null);
});

test('settled as an own setup: unknown ids dropped, missing ones and wrong types take the default\'s, options made legal', () => {
  const values = { ...gravel.values, 'Not.A.Setting': 5, 'Suspensions.Front.SpringStiffness': 'soft', 'Gearbox.GearboxMain.GearsSet': 3 };
  delete values['Dampers.Front.SlowBump'];
  // a disc whose calipers do not include the one in the file: the caliper becomes a legal one
  values['Brakes.Front.Disc'] = 'APLockheed_CP4448-81_267x28_Baffled_5x108_APLockheedDisc00';
  const own = runSetupOwn(file({ values }), car);
  assert.ok(!('Not.A.Setting' in own.values));
  assert.equal(own.values['Dampers.Front.SlowBump'], gravel.values['Dampers.Front.SlowBump']);
  assert.equal(own.values['Suspensions.Front.SpringStiffness'], gravel.values['Suspensions.Front.SpringStiffness']);
  assert.equal(own.values['Gearbox.GearboxMain.GearsSet'], gravel.values['Gearbox.GearboxMain.GearsSet']);
  assert.equal(own.values['Brakes.Front.Caliper'], 'APLockheed_CP2279_4x44.5_APLockheedCaliper02');
  assert.equal(own.compound, 'GravelHard');
  // the same values once settled: the list setup (the file held an illegal caliper, settled the same way)
  const legal = { ...gravel.values, 'Brakes.Front.Disc': values['Brakes.Front.Disc'] };
  const mine = { src: { kind: 'save', key: 'k' }, name: 'Disc', surface: 'Gravel', values: settle(car.paramsFor('Gravel'), legal) };
  assert.deepEqual(runSetupChoice(file({ name: 'Disc', values: legal }), car, [mine]).src, { kind: 'save', key: 'k' });
});

test('a surface\'s own ranges are the ones used (a car with gravel springs of their own)', () => {
  const i20 = load('hyundai-i20-rally2-2021'), c = carOf(i20);
  const g = i20.setups.find(d => d.surface === 'Gravel');
  const own = runSetupOwn({ name: 'x', surface: 'Gravel', values: { ...g.values }, compound: 'GravelSoft' }, c);
  assert.deepEqual(own.values, settle(c.paramsFor('Gravel'), { ...g.values }));
});

test('the key: the same for the same setup, another for any difference, whatever the order of the values', () => {
  const a = { name: 'n', surface: 'Gravel', compound: 'GravelSoft', values: { x: 1, y: 'b' } };
  assert.equal(runSetupKey(a), runSetupKey({ ...a, values: { y: 'b', x: 1 } }));
  for (const b of [{ ...a, name: 'm' }, { ...a, surface: 'Tarmac' }, { ...a, compound: 'GravelHard' }, { ...a, values: { x: 2, y: 'b' } }, { ...a, values: { x: 1 } }]) {
    assert.notEqual(runSetupKey(a), runSetupKey(b));
  }
  assert.equal(runSetupOwn(file(), car).key, runSetupOwn(file(), car).key);
});

// ------------------------------------------------------------------ fix 1: a file's values held to the car's ranges

const valuesOf = over => runSetupOwn(file({ values: { ...gravel.values, ...over } }), car).values;

test('fix 1: a value the page would not accept is dropped and takes the default\'s: far out of range, an unknown option', () => {
  const v = valuesOf({ 'Wheels.Front.TyrePressure': -1e6, 'Suspensions.Front.SpringStiffness': 1e308, 'Gearbox.GearboxMain.GearsSet': 'NoSuchSet',
    'Brakes.Front.Caliper': 'NoSuchCaliper' });
  for (const id of ['Wheels.Front.TyrePressure', 'Suspensions.Front.SpringStiffness', 'Gearbox.GearboxMain.GearsSet', 'Brakes.Front.Caliper']) {
    assert.equal(v[id], gravel.values[id], id);
  }
});

test('fix 1: just outside either end of a range is dropped, on the end is kept', () => {
  const S = 'Suspensions.Front.SpringStiffness', P = 'Wheels.Front.TyrePressure';
  assert.equal(valuesOf({ [S]: 35000 - 1 })[S], gravel.values[S]);
  assert.equal(valuesOf({ [S]: 80000 + 1 })[S], gravel.values[S]);
  assert.equal(valuesOf({ [S]: 35000 })[S], 35000);
  assert.equal(valuesOf({ [S]: 80000 })[S], 80000);
  assert.equal(valuesOf({ [P]: 9.999 })[P], gravel.values[P]);
  assert.equal(valuesOf({ [P]: 40.001 })[P], gravel.values[P]);
  assert.equal(valuesOf({ [P]: 10 })[P], 10);
  assert.equal(valuesOf({ [P]: 40 })[P], 40);
  // a whole-number setting with a fraction: refused, as typed
  const L = 'Differentials.Rear.LSDFrictionPlates';
  assert.equal(valuesOf({ [L]: 2.5 })[L], gravel.values[L]);
  assert.equal(valuesOf({ [L]: 4 })[L], 4);
});

test('fix 1: a value between two steps goes to the nearest step, as a typed one does (model.js check)', () => {
  const S = 'Suspensions.Front.SpringStiffness';
  assert.equal(valuesOf({ [S]: 36000 })[S], 35000);
  assert.equal(valuesOf({ [S]: 40000 })[S], 42500);
  assert.equal(valuesOf({ 'Wheels.Front.TyrePressure': 24.4 })['Wheels.Front.TyrePressure'], 24);
});

test('fix 1: the ranges are the surface\'s own', () => {
  const i20 = load('hyundai-i20-rally2-2021'), c = carOf(i20);
  const g = i20.setups.find(d => d.surface === 'Gravel'), t = i20.setups.find(d => d.surface === 'Tarmac');
  const S = 'Suspensions.Front.SpringStiffness';
  const tarmacOnly = i20.params.find(p => p.id === S).max; // legal on tarmac, above the gravel range
  assert.ok(tarmacOnly > i20.params.find(p => p.id === S).bySurface.Gravel.max);
  assert.equal(runSetupOwn({ name: 'x', surface: 'Gravel', values: { ...g.values, [S]: tarmacOnly }, compound: 'GravelSoft' }, c).values[S], g.values[S]);
  assert.equal(runSetupOwn({ name: 'x', surface: 'Tarmac', values: { ...t.values, [S]: tarmacOnly }, compound: 'TarmacSoft' }, c).values[S], tarmacOnly);
});

test('fix 1: every default setup of two cars, written to a run file and read back, comes back unchanged', async () => {
  const { columns } = await import('../js/setups/telemetry.js');
  const { decodeRun, encodeRun } = await import('../js/setups/runfile.js');
  const cols = columns(readFileSync(new URL('./fixtures/replay-run.bin', import.meta.url)));
  for (const slug of ['lancia-stratos', 'hyundai-i20-rally2-2021']) {
    const data = load(slug), c = carOf(data);
    for (const d of data.setups) {
      const saved = { name: d.name, surface: d.surface, values: { ...d.values }, compound: c.compoundFor(d.surface) };
      const back = decodeRun(encodeRun({ cols, carModel: 'm', track: 't', started: new Date(0), setup: saved })).setup;
      const own = runSetupOwn(back, c);
      assert.deepEqual(own.values, d.values, `${slug} ${d.name}`);
      assert.equal(own.compound, saved.compound);
      // and the list setup is found again
      const listed = data.setups.map(x => ({ src: { kind: 'default', key: x.name }, name: x.name, surface: x.surface, values: { ...x.values } }));
      assert.deepEqual(runSetupChoice(back, c, listed).src, { kind: 'default', key: d.name }, `${slug} ${d.name}`);
    }
  }
});

// ------------------------------------------------------------------ round 131: a setup saved with an empty surface

const stages = [{ id: 'g1', name: 'Loutraki', location: 'Greece', surfaces: ['Gravel'] }, { id: 'g2', name: 'Mellon', location: 'Greece', surfaces: ['Gravel', 'Snow'] },
  { id: 'm1', name: 'Moon Base', location: 'Space', surfaces: ['Regolith'] }, { id: 't1', name: 'Tarmac Pass', location: 'Greece', surfaces: ['Tarmac'] }];
const carS = { ...car, stages };
const track = 'Greece Loutraki - Aghii Theodori';
const empty = (over = {}) => file({ surface: '', compound: 'TarmacSoft', ...over });
const gravelValues = settle(car.paramsFor('Gravel'), { ...gravel.values });

test('round 131: an empty surface, a same-named list setup with a surface and the same values: that list setup, the gravel tyres', () => {
  const c = runSetupChoice(empty(), carS, list, 'Greece Elsewhere');
  assert.deepEqual(c, { src: { kind: 'default', key: gravel.name }, compound: 'GravelSoft' });
  assert.equal(runSetupSurface(empty(), carS, list, track), 'Gravel');
});

test('round 131: an empty surface, a same-named list setup with other values: the file\'s own entry on that surface, gravel tyres', () => {
  const values = { ...gravel.values, 'Suspensions.Front.SpringStiffness': 57500 };
  const c = runSetupChoice(empty({ values }), carS, list, track);
  assert.equal(c.src.kind, 'run');
  assert.equal(c.compound, 'GravelSoft');
  assert.deepEqual(c.entry, { key: c.entry.key, name: gravel.name, surface: 'Gravel', values: settle(car.paramsFor('Gravel'), values), compound: 'GravelSoft' });
  assert.equal(c.entry.key, runSetupKey(c.entry));
  // the first same-named setup that has a surface decides, in the list's order
  const twice = [{ src: { kind: 'save', key: 'a' }, name: 'Twin', surface: null, values: {} }, { src: { kind: 'save', key: 'b' }, name: 'Twin', surface: 'Tarmac', values: {} },
    { src: { kind: 'save', key: 'c' }, name: 'Twin', surface: 'Gravel', values: {} }];
  assert.equal(runSetupSurface(empty({ name: 'Twin' }), carS, twice, track), 'Tarmac');
});

test('round 131: no same-named list setup: the one stage the track names, else the first default setup\'s surface', () => {
  const other = empty({ name: 'Nobody', values: { ...gravel.values } });
  assert.equal(runSetupSurface(other, carS, list, track), 'Gravel');
  assert.equal(runSetupSurface(other, carS, list, 'greece MELLON - x'), 'Gravel', 'letters compared without regard to case');
  assert.equal(runSetupChoice(other, carS, list, track).entry.surface, 'Gravel');
  assert.equal(runSetupChoice(other, carS, list, track).compound, 'GravelSoft');
  const first = tarmac.surface;
  assert.equal(stratos.setups[0].surface, first);
  assert.equal(runSetupSurface(other, carS, list, 'Greece Loutraki Mellon'), first, 'two stages named');
  assert.equal(runSetupSurface(other, carS, list, 'Finland Somewhere'), first, 'none named');
  assert.equal(runSetupSurface(other, carS, list, 'Moon Base'), first, 'a stage whose surface the car has not');
  assert.equal(runSetupSurface(other, carS, list, undefined), first, 'no track');
  assert.equal(runSetupSurface(other, car, list, track), first, 'no stages');
  const c = runSetupChoice(other, carS, list, 'Finland Somewhere');
  assert.equal(c.entry.surface, first);
  assert.equal(c.compound, 'TarmacSoft');
});

test('round 131: a setup that names a surface is as before, its tyres included; a surface the car has not: none', () => {
  const t = file({ name: tarmac.name, surface: 'Tarmac', values: { ...tarmac.values }, compound: 'GravelHard' });
  assert.deepEqual(runSetupChoice(t, carS, list, track), { src: { kind: 'default', key: tarmac.name }, compound: 'GravelHard' });
  assert.equal(runSetupSurface(t, carS, list, track), 'Tarmac');
  assert.equal(runSetupChoice(file({ surface: 'Moon' }), carS, list, track), null);
  assert.equal(runSetupChoice(null, carS, list, track), null);
  // the file's own surface wins over the stage's, the list's and the tyres
  assert.equal(runSetupOwn(empty(), car), null, 'runSetupOwn alone (a link) gives none for the empty text, as before');
  assert.equal(runSetupOwn(file({ surface: 'Snow', compound: 'GravelHard' }), car).compound, 'GravelHard');
  assert.equal(gravelValues['Suspensions.Front.SpringStiffness'] !== undefined, true);
});

// ------------------------------------------------------------------ round 145: the brake bias in the game's own step

test('round 145: a setup kept from before (the current setup, a kept run, a run file) opens with the same bias', async () => {
  const { acceptedValues } = await import('../js/setups/runsetup.js');
  const { columns } = await import('../js/setups/telemetry.js');
  const { decodeRun, encodeRun, readRunSetup } = await import('../js/setups/runfile.js');
  const cols = columns(readFileSync(new URL('./fixtures/replay-run.bin', import.meta.url)));
  const BIAS = 'Brakes.BrakesMain.FrontBias';
  for (const slug of ['lancia-stratos', 'lancia-037-evoluzione-2-1984']) {
    const data = load(slug), c = carOf(data);
    const d = data.setups.find(x => x.surface === 'Tarmac');
    for (const v of [0.25, 0.53, 0.57, 0.75, 0.515]) {
      const where = `${slug} ${v}`;
      const setup = { name: 'kept', surface: 'Tarmac', values: { ...d.values, [BIAS]: v }, compound: c.compoundFor('Tarmac') };
      // a run file, and a kept run (its file's bytes in the browser): read back through the same checks
      const back = decodeRun(encodeRun({ cols, carModel: 'm', track: 't', started: new Date(0), setup })).setup;
      assert.equal(runSetupOwn(back, c).values[BIAS], v, where);
      // the kept current setup of a run or a link (page.js restoreCurrent): its setup, then its edits, both checked
      const own = runSetupOwn(readRunSetup({ ...setup, values: { ...d.values } }), c);
      const edits = acceptedValues(c.paramsFor('Tarmac'), { [BIAS]: v });
      assert.equal(settle(c.paramsFor('Tarmac'), { ...own.values, ...edits })[BIAS], v, where);
    }
  }
});

// ------------------------------------------------------------------ task 5: the setup pieces the page and the analysis share

test('task 5: paramsForSurface, startCompound and setupCar give what the page hands runsetup.js (its paramsFor, compoundFor, runCar)', async () => {
  const { paramsForSurface, setupCar, startCompound } = await import('../js/setups/runsetup.js');
  for (const slug of ['lancia-stratos', 'skoda-fabia-rs-rally2-2022', 'mini-cooper-s-1964']) {
    const data = load(slug), want = carOf(data, []);
    for (const s of ['Tarmac', 'Gravel', 'Snow', undefined, null]) {
      assert.deepEqual(paramsForSurface(data.params, s), want.paramsFor(s), `${slug} ${s}`);
      assert.equal(startCompound(data, s), want.compoundFor(s), `${slug} ${s}`);
    }
    const stages = [{ id: 'a', surfaces: ['Gravel', 'Snow'] }, { id: 'b', surfaces: ['Tarmac'] }];
    const c = setupCar(data, stages);
    assert.equal(c.params, data.params);
    assert.equal(c.setups, data.setups);
    assert.equal(c.compounds, data.compounds);
    assert.equal(c.stages, stages);
    assert.deepEqual(c.surfaces, [...new Set([...data.setups.map(d => d.surface), 'Gravel', 'Snow', 'Tarmac'])]);
    assert.deepEqual(c.paramsFor('Gravel'), want.paramsFor('Gravel'));
    assert.equal(c.compoundFor('Snow'), want.compoundFor('Snow'));
    const pf = s => paramsForSurface(data.params, s);
    assert.equal(setupCar(data, stages, pf).paramsFor, pf, 'the page hands its own (kept per surface)');
    assert.deepEqual(setupCar(data).surfaces, [...new Set(data.setups.map(d => d.surface))], 'no stages: the defaults\' surfaces');
  }
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  assert.match(page, /\n {4}paramsBySurface\.set\(key, paramsForSurface\(S\.data\.params, surface\)\);\n/);
  assert.match(page, /\nconst compoundFor = surface => startCompound\(S\.data, surface\);\n/);
  // the page's own runCar, run from its source with the page's allSurfaces, gives the same as setupCar
  const at = page.indexOf('\nfunction runCar('), runCar = page.slice(at, page.indexOf('\n}\n', at) + 2);
  const allSurfaces = page.match(/\nconst allSurfaces = [^\n]*\n/)[0];
  for (const slug of ['lancia-stratos', 'skoda-fabia-rs-rally2-2022']) {
    const data = load(slug), stages = JSON.parse(readFileSync(new URL(`../setups-data/${slug}.game.json`, import.meta.url), 'utf8')).stages;
    const pf = s => paramsForSurface(data.params, s), cf = s => startCompound(data, s);
    const mine = new Function('S', 'paramsFor', 'compoundFor', `${allSurfaces}${runCar}\nreturn runCar();`)({ data, stages }, pf, cf);
    const shared = setupCar(data, stages, pf);
    assert.deepEqual(Object.keys(shared), Object.keys(mine), slug);
    for (const k of ['params', 'setups', 'compounds', 'stages', 'paramsFor']) assert.equal(shared[k], mine[k], `${slug} ${k}`);
    assert.deepEqual(shared.surfaces, mine.surfaces, slug);
    for (const s of mine.surfaces) assert.equal(shared.compoundFor(s), mine.compoundFor(s), `${slug} ${s}`);
  }
});

test('task 5: saveSetupValues: an own setup\'s values over the default setup of its surface (the first default without one), settled, as setupOf gives them', async () => {
  const { saveSetupValues, paramsForSurface } = await import('../js/setups/runsetup.js');
  const pf = s => paramsForSurface(stratos.params, s);
  const s = { name: 'Mine', surface: 'Gravel', raw: { 'Suspensions.FrontLeft.SpringStiffness': '50000.000000', 'Suspensions.FrontRight.SpringStiffness': '50000.000000' } };
  const v = saveSetupValues(stratos, pf, s);
  assert.deepEqual(v, settle(pf('Gravel'), { ...gravel.values, 'Suspensions.Front.SpringStiffness': 50000 }));
  const none = saveSetupValues(stratos, pf, { ...s, surface: null });
  assert.equal(none['Suspensions.Front.SpringStiffness'], 50000);
  assert.equal(none['Suspensions.Rear.SpringStiffness'], stratos.setups[0].values['Suspensions.Rear.SpringStiffness'], 'the first default under it');
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  // the Setups page reads an own setup through setupList.js, which the Gearing calculator tab shares
  assert.match(page, /ownSetup\(S\.data, paramsFor, S\.mine, src\.key\)/);
  const list = readFileSync(new URL('../js/setups/setupList.js', import.meta.url), 'utf8');
  assert.match(list, /values: saveSetupValues\(data, paramsFor, s\)/);
});
