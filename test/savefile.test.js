// The save file reader and writer. The round-trip checks run on the local save when there is
// one (read only: nothing is written to it). The rest needs no game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { addSetup, dateToTicks, fromSave, listSetups, moveSetup, parseSave, removeSetup, renameSetup, sameNamed, serializeSave, setupSurface,
  ticksToDate, toSave, valuesFromSave } from '../js/setups/savefile.js';
import { problems } from '../js/setups/model.js';

const DIR = join(process.env.LOCALAPPDATA || '', 'acr/Saved/SaveGames');
const SAVE = join(DIR, 'CarSetupsDataSaveSlot.sav');
const have = existsSync(SAVE);
const data = JSON.parse(readFileSync('setups-data/lancia-stratos.json', 'utf8'));
const P = id => data.params.find(p => p.id === id);
const saves = () => [SAVE, ...(existsSync(join(DIR, 'Backups'))
  ? readdirSync(join(DIR, 'Backups')).map(f => join(DIR, 'Backups', f)) : [])];

test('every local save reads and writes back byte for byte', { skip: !have && 'no local save' }, () => {
  for (const f of saves()) {
    const u8 = new Uint8Array(readFileSync(f));
    assert.deepEqual(serializeSave(parseSave(u8)), u8, f);
  }
});

test('the Stratos setups in the local save are legal for the Stratos', { skip: !have && 'no local save' }, () => {
  const all = listSetups(parseSave(new Uint8Array(readFileSync(SAVE))));
  const mine = all.filter(s => s.car === 'LanciaStratosHF' && s.version.startsWith('0.7'));
  assert.ok(mine.length > 0);
  for (const s of mine) {
    const v = valuesFromSave(data.params, s.raw);
    assert.deepEqual(problems(data.params, v), [], s.name);
  }
});

test('adding a setup changes nothing else in the file', { skip: !have && 'no local save' }, () => {
  const u8 = new Uint8Array(readFileSync(SAVE));
  const save = parseSave(u8);
  const before = listSetups(save);
  const tarmac = data.setups.find(s => s.surface === 'Tarmac').values;
  const next = addSetup(save, data.params, { ...tarmac, 'Wheels.Front.Toe': 0.0003 },
    { name: 'car lab test', track: 'Saverne', surface: 'Tarmac', carId: 'LanciaStratosHF', version: '0.7.0.109370' },
    new Date('2026-11-28T12:00:00Z'));
  const bytes = serializeSave(next);
  const after = listSetups(parseSave(bytes));
  assert.equal(after.length, before.length + 1);
  // every setup that was there is still there, unchanged
  const key = s => JSON.stringify([s.car, s.name, s.time.getTime(), s.raw]);
  assert.deepEqual(after.filter(s => s.name !== 'car lab test').map(key), before.map(key));
  const added = after.find(s => s.name === 'car lab test');
  assert.equal(added.raw['Wheels.FrontLeft.Toe'], '0.000300');
  assert.equal(added.raw['Wheels.FrontRight.Toe'], '0.000300');
  assert.equal(added.raw['Brakes.FrontLeft.Disc'], `(Discs:${tarmac['Brakes.Front.Disc']})`);
  assert.equal(added.time.toISOString(), '2026-11-28T12:00:00.000Z');
  assert.ok('Wheels.Steering.FFBPlayerMultiplier' in added.raw);
  // the original bytes are a prefix-preserving edit: the header is untouched
  assert.deepEqual(bytes.slice(0, save.head.length), save.head);
});

test('values convert to the game\'s strings and back', () => {
  assert.equal(toSave(P('Suspensions.Front.AdjusterRing'), 0.057), '0.057000');
  assert.equal(toSave(P('Differentials.Rear.LSDFrictionPlates'), 3), '3');
  assert.equal(toSave(P('Differentials.Rear.LSDRamps'), '50_65'), '(LSDRampAngles:50_65)');
  assert.equal(fromSave(P('Differentials.Rear.LSDRamps'), '(LSDRampAngles:50_65)'), '50_65');
  assert.equal(fromSave(P('Suspensions.Front.AdjusterRing'), '0.057000'), 0.057);
});

test('FDateTime ticks round-trip', () => {
  const d = new Date('2026-11-24T21:22:00Z');
  assert.equal(ticksToDate(dateToTicks(d)).getTime(), d.getTime());
});

// ---- drive round 130: a saved setup that names no surface takes its stage's surface (read only)

/** A hand-made save: one car, setups [{ name, track, surfaces }] with one value each. */
function handSave(setups) {
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  return serializeSave({ head, version: 3, cars: [{ id: 'LanciaStratosHF', setups: setups.map((s, i) => ({
    flags: 2, marker: 255, one: 1, name: s.name, author: 'a', ticks: dateToTicks(new Date(Date.UTC(2026, 11, 1 + i))),
    version: '0.7.0.1', car: 'LanciaStratosHF', track: s.track, surfaces: s.surfaces, weathers: [], extra: [],
    params: [['Wheels.Front.Toe', '0.000000']] })) }] });
}

test('setupSurface: the save\'s own surface, else the first of its stage\'s, else none', () => {
  const stages = [{ id: 'Hafren', surfaces: ['Gravel'] }, { id: 'Ice', surfaces: ['Gravel', 'Snow'] }, { id: 'Bare', surfaces: [] }];
  assert.equal(setupSurface({ surface: null, track: 'Hafren' }, stages), 'Gravel');
  assert.equal(setupSurface({ surface: 'Tarmac', track: 'Hafren' }, stages), 'Tarmac');
  assert.equal(setupSurface({ surface: null, track: 'Ice' }, stages), 'Gravel');
  assert.equal(setupSurface({ surface: null, track: 'Nowhere' }, stages), null);
  assert.equal(setupSurface({ surface: null, track: 'Bare' }, stages), null);
  assert.equal(setupSurface({ surface: null, track: 'Hafren' }, undefined), null);
  // from a hand-made save, as the page reads it
  const list = listSetups(parseSave(handSave([{ name: 'a', track: 'Hafren', surfaces: [] }, { name: 'b', track: 'Hafren', surfaces: ['Tarmac'] }])));
  assert.deepEqual(list.map(s => setupSurface(s, stages)), ['Gravel', 'Tarmac']);
});

test('a save with setups without a surface reads and writes back byte for byte', () => {
  const bytes = handSave([{ name: 'a', track: 'Hafren', surfaces: [] }, { name: 'b', track: 'Ice', surfaces: ['Snow'] }]);
  const save = parseSave(bytes);
  assert.deepEqual(serializeSave(save), bytes);
  // reading the surface the page's way changes nothing in what is written
  listSetups(save).forEach(s => setupSurface(s, [{ id: 'Hafren', surfaces: ['Gravel'] }]));
  assert.deepEqual(serializeSave(save), bytes);
  assert.deepEqual(save.cars[0].setups[0].surfaces, []);
});

// ---- drive round 140: saving under the name of a setup replaces it (made-up saves only)

/** A hand-made save of two cars: [{ id, setups: [{ name, day }] }], each setup with its own one value. */
function twoCarSave(cars) {
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  return parseSave(serializeSave({ head, version: 3, cars: cars.map(c => ({ id: c.id, setups: c.setups.map((s, i) => ({
    flags: 2, marker: 255, one: 1, name: s.name, author: 'a', ticks: dateToTicks(new Date(Date.UTC(2026, 11, s.day ?? 1 + i))),
    version: '0.7.0.1', car: c.id, track: 'Hafren', surfaces: ['Gravel'], weathers: [], extra: [],
    params: [['Wheels.FrontLeft.Toe', `0.00${i}000`]] })) })) }));
}
const ROUND140 = () => twoCarSave([
  { id: 'LanciaStratosHF', setups: [{ name: 'Alpha', day: 3 }, { name: 'Beta', day: 2 }, { name: 'Alpha', day: 9 }, { name: 'Base', day: 4 }] },
  { id: 'OtherCar', setups: [{ name: 'Beta', day: 20 }, { name: 'Alpha', day: 21 }] },
]);

test('sameNamed: the setup of that car with exactly that name, the latest one, or the one preferred', () => {
  const save = ROUND140();
  const [a1, b1, a2, base] = save.cars[0].setups;
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'Gamma'), null);
  assert.equal(sameNamed(save, 'NoSuchCar', 'Alpha'), null);
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'Beta'), b1);
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'Alpha'), a2, 'two of that name: the later ticks');
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'Alpha', a1), a1, 'the preferred one, when it is one of them');
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'Alpha', b1), a2, 'a preferred setup of another name is not returned');
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'base'), null, 'upper and lower case are different characters');
  assert.equal(sameNamed(save, 'LanciaStratosHF', 'Base'), base);
  assert.equal(sameNamed(save, 'OtherCar', 'Beta'), save.cars[1].setups[0], 'the car\'s own setup, not another car\'s');
  assert.equal(sameNamed(save, 'OtherCar', 'Base'), null);
});

test('addSetup with replace: one setup of the car goes, the new one takes its place (task 49), everything else is as it was', () => {
  const save = ROUND140();
  const before = serializeSave(save);
  const gravel = data.setups.find(s => s.surface === 'Gravel').values;
  const meta = { name: 'Alpha', track: 'Hafren', surface: 'Gravel', carId: 'LanciaStratosHF', version: '0.7.0.1' };
  const old = save.cars[0].setups[2];
  const next = addSetup(save, data.params, gravel, { ...meta, replace: old }, new Date('2026-12-10T12:00:00Z'));
  assert.equal(next.cars[0].setups.length, save.cars[0].setups.length, 'the same number of setups');
  assert.ok(!next.cars[0].setups.includes(old));
  const put = next.cars[0].setups[2]; // task 49: in the place of the one it replaces, as the game does when it saves over one
  assert.equal(put.name, 'Alpha');
  assert.equal(ticksToDate(put.ticks).toISOString(), '2026-12-10T12:00:00.000Z');
  const ser = s => JSON.stringify(s, (k, v) => (typeof v === 'bigint' ? String(v) : v));
  assert.deepEqual(next.cars[0].setups.filter((_, i) => i !== 2).map(ser), [0, 1, 3].map(i => ser(save.cars[0].setups[i])), 'the others, in order');
  assert.equal(ser(next.cars[1]), ser(save.cars[1]), 'the other car is untouched');
  assert.deepEqual(serializeSave(save), before, 'the input save still holds the old setup');
  assert.ok(save.cars[0].setups.includes(old));
  const back = listSetups(parseSave(serializeSave(next)));
  assert.equal(back.filter(s => s.car === 'LanciaStratosHF' && s.name === 'Alpha').length, 2);
  assert.equal(back.filter(s => s.name === 'Alpha' && s.time.toISOString() === '2026-12-10T12:00:00.000Z').length, 1);
  // a setup that is not in the car's list (here another car's) is not removed: the new setup is only added
  const only = addSetup(save, data.params, gravel, { ...meta, replace: save.cars[1].setups[0] });
  assert.equal(only.cars[0].setups.length, save.cars[0].setups.length + 1);
  assert.equal(only.cars[0].setups.at(-1).name, 'Alpha', 'a new setup is added last');
  assert.equal(only.cars[1].setups.length, save.cars[1].setups.length);
  assert.equal(addSetup(save, data.params, gravel, { ...meta, replace: { ...old } }).cars[0].setups.length, save.cars[0].setups.length + 1);
});

// ---- drive round 143: a setup is removed, or renamed, from the list (made-up saves only)

/** Each setup of a save as bytes, per car: what "the same, in the same order" is compared on. */
const setupBytes = save => save.cars.map(c => c.setups.map(s => serializeSave({ ...save, cars: [{ id: c.id, setups: [s] }] })));

test('removeSetup: that one setup goes, every other one of every car stays as it is, in its order', () => {
  const save = ROUND140();
  const before = serializeSave(save);
  const [a1, b1, a2, base] = save.cars[0].setups;
  const next = removeSetup(save, b1);
  assert.equal(next.cars[0].setups.length, 3);
  assert.ok(!next.cars[0].setups.includes(b1));
  assert.deepEqual(setupBytes(next)[0], setupBytes(save)[0].filter((_, i) => i !== 1), 'the others of that car, same bytes, same order');
  assert.deepEqual(setupBytes(next)[1], setupBytes(save)[1], 'the other car is the same');
  assert.deepEqual(next.cars.map(c => c.id), save.cars.map(c => c.id));
  assert.deepEqual(next.head, save.head);
  assert.equal(next.version, save.version);
  assert.deepEqual(next.cars[0].setups, [a1, a2, base]);
  // the bytes read back
  const back = parseSave(serializeSave(next));
  assert.deepEqual(listSetups(back).map(s => `${s.car}:${s.name}`), ['LanciaStratosHF:Alpha', 'LanciaStratosHF:Alpha', 'LanciaStratosHF:Base', 'OtherCar:Beta', 'OtherCar:Alpha']);
  // the input still holds it
  assert.deepEqual(serializeSave(save), before);
  assert.equal(save.cars[0].setups.length, 4);
  assert.ok(save.cars[0].setups.includes(b1));
});

test('removeSetup: a car left with no setup stays in the file with an empty list', () => {
  const save = ROUND140();
  const only = removeSetup(removeSetup(save, save.cars[1].setups[0]), save.cars[1].setups[1]);
  assert.deepEqual(only.cars.map(c => [c.id.s ?? c.id, c.setups.length]), [['LanciaStratosHF', 4], ['OtherCar', 0]]);
  const back = parseSave(serializeSave(only));
  assert.deepEqual(back.cars.map(c => [c.id.s ?? c.id, c.setups.length]), [['LanciaStratosHF', 4], ['OtherCar', 0]]);
});

test('removeSetup: a setup that is in no list changes nothing; of two with one name, only the one given goes', () => {
  const save = ROUND140();
  const bytes = serializeSave(save);
  assert.deepEqual(serializeSave(removeSetup(save, { ...save.cars[0].setups[0] })), bytes, 'a copy is not in the list');
  assert.deepEqual(serializeSave(removeSetup(save, null)), bytes);
  const [a1, , a2] = save.cars[0].setups;
  const next = removeSetup(save, a1);
  assert.ok(next.cars[0].setups.includes(a2) && !next.cars[0].setups.includes(a1));
  assert.deepEqual(listSetups({ cars: [next.cars[0]] }).map(s => s.name), ['Beta', 'Alpha', 'Base']);
  const left = listSetups(next).filter(s => s.car === 'LanciaStratosHF' && s.name === 'Alpha');
  assert.deepEqual(left.map(s => s.time.getUTCDate()), [9], 'the later one stays');
});

test('renameSetup: the name changes and nothing else of that setup, which keeps its place; the others are the same', () => {
  const save = ROUND140();
  const before = serializeSave(save);
  const [a1, b1, a2, base] = save.cars[0].setups;
  const next = renameSetup(save, a2, 'Gamma');
  const renamed = next.cars[0].setups[2];
  assert.equal(renamed.name, 'Gamma');
  assert.deepEqual({ ...renamed, name: a2.name }, a2, 'time, surfaces, track, values: everything but the name');
  assert.equal(renamed.ticks, a2.ticks);
  assert.deepEqual(listSetups({ cars: [next.cars[0]] }).map(s => s.name), ['Alpha', 'Beta', 'Gamma', 'Base'], 'in the same place');
  assert.deepEqual(setupBytes(next)[0].filter((_, i) => i !== 2), setupBytes(save)[0].filter((_, i) => i !== 2));
  assert.deepEqual(setupBytes(next)[1], setupBytes(save)[1]);
  assert.deepEqual(next.cars[0].setups.filter((_, i) => i !== 2), [a1, b1, base], 'the others are the very objects');
  const back = listSetups(parseSave(serializeSave(next)));
  assert.deepEqual(back.map(s => s.name), ['Alpha', 'Beta', 'Gamma', 'Base', 'Beta', 'Alpha']);
  assert.equal(back[2].time.getTime(), ticksToDate(a2.ticks).getTime());
  assert.equal(back[2].raw['Wheels.FrontLeft.Toe'], '0.002000');
  // the input keeps the old name
  assert.equal(a2.name.s, 'Alpha');
  assert.equal(save.cars[0].setups[2], a2);
  assert.deepEqual(serializeSave(save), before);
});

test('renameSetup: a setup that is in no list changes nothing; a name outside ASCII round-trips', () => {
  const save = ROUND140();
  const bytes = serializeSave(save);
  assert.deepEqual(serializeSave(renameSetup(save, { ...save.cars[0].setups[0] }, 'Zed')), bytes);
  assert.deepEqual(serializeSave(renameSetup(save, null, 'Zed')), bytes);
  const next = renameSetup(save, save.cars[1].setups[0], 'Rápido ラリー');
  const back = listSetups(parseSave(serializeSave(next)));
  assert.deepEqual(back.filter(s => s.car === 'OtherCar').map(s => s.name), ['Rápido ラリー', 'Alpha']);
  // an ASCII name over a wide one is written narrow again, as the writer writes any text
  const again = renameSetup(next, next.cars[1].setups[0], 'Plain');
  assert.deepEqual(serializeSave(again), serializeSave(renameSetup(save, save.cars[1].setups[0], 'Plain')));
});

// ---- drive round 145: the brake bias in half percents (made-up saves only)

test('drive round 145: a save setup with a bias of 0.585 is legal, opens with 0.585, and is written again as 0.585000', () => {
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  const tarmac = data.setups.find(s => s.surface === 'Tarmac').values;
  // every value of the Tarmac default as the game writes it, with the bias the game moved to in half percents
  const params = data.params.flatMap(p => p.corners.map(k => [k, toSave(p, tarmac[p.id])]))
    .map(([k, v]) => [k, k === 'Brakes.BrakesMain.FrontBias' ? '0.585000' : v]);
  const save = parseSave(serializeSave({ head, version: 3, cars: [{ id: 'LanciaStratosHF', setups: [{
    flags: 2, marker: 255, one: 1, name: 'half', author: 'a', ticks: dateToTicks(new Date(Date.UTC(2026, 11, 1))),
    version: '0.7.0.1', car: 'LanciaStratosHF', track: 'Hafren', surfaces: ['Tarmac'], weathers: [], extra: [], params }] }] }));
  const [read] = listSetups(save);
  assert.equal(read.raw['Brakes.BrakesMain.FrontBias'], '0.585000');
  const values = valuesFromSave(data.params, read.raw);
  assert.equal(values['Brakes.BrakesMain.FrontBias'], 0.585);
  assert.deepEqual(problems(data.params, values), []);
  const next = addSetup(save, data.params, values,
    { name: 'half again', track: 'Hafren', surface: 'Tarmac', carId: 'LanciaStratosHF', version: '0.7.0.1' }, new Date('2026-12-12T12:00:00Z'));
  const again = listSetups(parseSave(serializeSave(next))).find(s => s.name === 'half again');
  assert.equal(again.raw['Brakes.BrakesMain.FrontBias'], '0.585000');
  assert.equal(toSave(P('Brakes.BrakesMain.FrontBias'), 0.515), '0.515000');
});

test('task 5: carSetups: a car\'s setups of the save as the page lists them (useSave): that car\'s only, each with its surface (setupSurface), newest first', async () => {
  const { carSetups } = await import('../js/setups/savefile.js');
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  const mk = (car, name, track, surfaces, day) => ({ flags: 2, marker: 255, one: 1, name, author: 'a', ticks: dateToTicks(new Date(Date.UTC(2026, 11, day))),
    version: '0.7.0.1', car, track, surfaces, weathers: [], extra: [], params: [['Wheels.FrontLeft.Toe', '0.000300']] });
  const save = parseSave(serializeSave({ head, version: 3, cars: [
    { id: 'LanciaStratosHF', setups: [mk('LanciaStratosHF', 'old', 'Hafren', [], 1), mk('LanciaStratosHF', 'new', 'X', ['Tarmac'], 3)] },
    { id: 'Other', setups: [mk('Other', 'other', 'Hafren', [], 2)] }] }));
  const stages = [{ id: 'Hafren', surfaces: ['Gravel'] }];
  const got = carSetups(save, 'LanciaStratosHF', stages);
  assert.deepEqual(got.map(s => [s.name, s.surface]), [['new', 'Tarmac'], ['old', 'Gravel']]);
  assert.deepEqual(got[1].raw, { 'Wheels.FrontLeft.Toe': '0.000300' });
  assert.deepEqual(carSetups(save, 'Nobody', stages), []);
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  assert.match(page, /\n {2}S\.mine = carSetups\(S\.save, S\.data\.saveId, S\.stages\);\n/);
});

// ---- task 49: the order of a car's setups is the order the game lists them in

const LANCIA = save => listSetups({ cars: [save.cars[0]] }).map(x => `${x.name}${x.time.getUTCDate()}`);

test('task 49: addSetup with replace keeps the place, also for the first and the last; a new setup goes last', () => {
  const gravel = data.setups.find(x => x.surface === 'Gravel').values;
  const meta = { name: 'New', track: 'Hafren', surface: 'Gravel', carId: 'LanciaStratosHF', version: '0.7.0.1' };
  const when = new Date('2026-12-10T12:00:00Z');
  for (const [i, want] of [[0, ['New10', 'Beta2', 'Alpha9', 'Base4']], [3, ['Alpha3', 'Beta2', 'Alpha9', 'New10']], [1, ['Alpha3', 'New10', 'Alpha9', 'Base4']]]) {
    const save = ROUND140();
    const next = addSetup(save, data.params, gravel, { ...meta, replace: save.cars[0].setups[i] }, when);
    assert.deepEqual(LANCIA(parseSave(serializeSave(next))), want, `replacing the setup at ${i}`);
  }
  const save = ROUND140();
  assert.deepEqual(LANCIA(addSetup(save, data.params, gravel, meta, when)), ['Alpha3', 'Beta2', 'Alpha9', 'Base4', 'New10']);
});

test('task 49: moveSetup puts one setup before or after another of its car; only the order changes, byte for byte', () => {
  const save = ROUND140();
  const before = serializeSave(save);
  const [a1, b1, a2, base] = save.cars[0].setups;
  const sorted = list => list.map(b => b.join()).sort();
  const cases = [
    [base, { before: a1 }, ['Base4', 'Alpha3', 'Beta2', 'Alpha9'], 'to the top'],
    [a1, { after: base }, ['Beta2', 'Alpha9', 'Base4', 'Alpha3'], 'to the bottom'],
    [a1, { after: a2 }, ['Beta2', 'Alpha9', 'Alpha3', 'Base4'], 'down, in the middle'],
    [base, { after: b1 }, ['Alpha3', 'Beta2', 'Base4', 'Alpha9'], 'up, in the middle'],
    [a2, { before: base }, ['Alpha3', 'Beta2', 'Alpha9', 'Base4'], 'its own place'],
    [a2, { after: b1 }, ['Alpha3', 'Beta2', 'Alpha9', 'Base4'], 'its own place, from above'],
  ];
  for (const [setup, place, want, what] of cases) {
    const next = moveSetup(save, setup, place);
    const bytes = serializeSave(next);
    assert.deepEqual(LANCIA(parseSave(bytes)), want, what);
    assert.equal(bytes.length, before.length, what);
    assert.deepEqual(sorted(setupBytes(next)[0]), sorted(setupBytes(save)[0]), `${what}: every setup's bytes the same`);
    assert.deepEqual(setupBytes(next)[1], setupBytes(save)[1], `${what}: the other car untouched`);
    assert.deepEqual(next.head, save.head);
    if (want.join() === LANCIA(save).join()) assert.deepEqual(bytes, before, `${what}: the same file`);
  }
  // moved and moved back: the file as it was
  assert.deepEqual(serializeSave(moveSetup(moveSetup(save, base, { before: a1 }), base, { after: a2 })), before);
  assert.deepEqual(serializeSave(moveSetup(moveSetup(save, a1, { after: base }), a1, { before: b1 })), before);
  // the input is not modified
  assert.deepEqual(serializeSave(save), before);
  assert.deepEqual(save.cars[0].setups, [a1, b1, a2, base]);
  // nothing changes: a setup or a neighbour in no list, a neighbour of another car, the setup itself
  for (const [setup, place] of [[{ ...a1 }, { after: base }], [a1, { after: { ...base } }], [a1, { before: save.cars[1].setups[0] }], [a1, { after: a1 }], [a1, {}]]) {
    assert.deepEqual(serializeSave(moveSetup(save, setup, place)), before);
  }
});

test('task 49: moveSetup on the local save: every car\'s first setup to the bottom and back, byte for byte', { skip: !have && 'no local save' }, () => {
  const u8 = new Uint8Array(readFileSync(SAVE));
  const save = parseSave(u8);
  for (const car of save.cars.filter(c => c.setups.length > 1)) {
    const [first] = car.setups, last = car.setups.at(-1);
    const there = moveSetup(save, first, { after: last });
    const bytes = serializeSave(there);
    assert.equal(bytes.length, u8.length);
    assert.notDeepEqual(bytes, u8);
    const back = parseSave(bytes), c = back.cars[save.cars.indexOf(car)];
    assert.deepEqual(serializeSave(moveSetup(back, c.setups.at(-1), { before: c.setups[0] })), u8);
  }
});
