// The save file reader and writer. The round-trip checks run on the local save when there is
// one (read only: nothing is written to it). The rest needs no game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { addSetup, dateToTicks, fromSave, listSetups, parseSave, sameNamed, serializeSave, setupSurface, ticksToDate,
  toSave, valuesFromSave } from '../js/setups/savefile.js';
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

test('addSetup with replace: one setup of the car goes, the new one is last, everything else is as it was', () => {
  const save = ROUND140();
  const before = serializeSave(save);
  const gravel = data.setups.find(s => s.surface === 'Gravel').values;
  const meta = { name: 'Alpha', track: 'Hafren', surface: 'Gravel', carId: 'LanciaStratosHF', version: '0.7.0.1' };
  const old = save.cars[0].setups[2];
  const next = addSetup(save, data.params, gravel, { ...meta, replace: old }, new Date('2026-12-10T12:00:00Z'));
  assert.equal(next.cars[0].setups.length, save.cars[0].setups.length, 'the same number of setups');
  assert.ok(!next.cars[0].setups.includes(old));
  const last = next.cars[0].setups.at(-1);
  assert.equal(last.name, 'Alpha');
  assert.equal(ticksToDate(last.ticks).toISOString(), '2026-12-10T12:00:00.000Z');
  const ser = s => JSON.stringify(s, (k, v) => (typeof v === 'bigint' ? String(v) : v));
  assert.deepEqual(next.cars[0].setups.slice(0, -1).map(ser), [0, 1, 3].map(i => ser(save.cars[0].setups[i])), 'the others, in order');
  assert.equal(ser(next.cars[1]), ser(save.cars[1]), 'the other car is untouched');
  assert.deepEqual(serializeSave(save), before, 'the input save still holds the old setup');
  assert.ok(save.cars[0].setups.includes(old));
  const back = listSetups(parseSave(serializeSave(next)));
  assert.equal(back.filter(s => s.car === 'LanciaStratosHF' && s.name === 'Alpha').length, 2);
  assert.equal(back.filter(s => s.name === 'Alpha' && s.time.toISOString() === '2026-12-10T12:00:00.000Z').length, 1);
  // a setup that is not in the car's list (here another car's) is not removed: the new setup is only added
  const only = addSetup(save, data.params, gravel, { ...meta, replace: save.cars[1].setups[0] });
  assert.equal(only.cars[0].setups.length, save.cars[0].setups.length + 1);
  assert.equal(only.cars[1].setups.length, save.cars[1].setups.length);
  assert.equal(addSetup(save, data.params, gravel, { ...meta, replace: { ...old } }).cars[0].setups.length, save.cars[0].setups.length + 1);
});
