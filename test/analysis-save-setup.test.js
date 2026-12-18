// The tool save_setup (js/analysis/tools.js, its work in js/analysis/saveSetup.js): a setup saved into the game's save
// file through the host's writeSave, built as the Setups page builds its save (savefile.js saveWithSetup, which page.js
// withSetup calls). Every host here is a stand-in that keeps the file in memory: the player's real save is only read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOLS, answer } from '../js/analysis/tools.js';
import { MOST_CHARACTERS } from '../js/analysis/query.js';
import { SAVE_NAME_MAX } from '../js/analysis/saveSetup.js';
import { allCarData } from '../testlib/analysisRun.js';
import { UNEDITED, addSetup, carSetups, listSetups, parseSave, saveWithSetup, serializeSave, ticksToDate, toSave, valuesFromSave } from '../js/setups/savefile.js';
import { paramsForSurface, saveSetupValues } from '../js/setups/runsetup.js';
import { problems } from '../js/setups/model.js';

const cars = allCarData();
const STRATOS = 'lancia-stratos', I20 = 'hyundai-i20-rally2-2021';
const B64 = u8 => Buffer.from(u8).toString('base64');
const UN64 = s => new Uint8Array(Buffer.from(s, 'base64'));
const hostError = code => Object.assign(new Error(`stand-in: ${code}`), { name: 'HostError', code });

/** A host as the app gives it, with the save file in memory: writeSave keeps what it was given, refuses a `was` that is
 *  not the file (changed), and `fail` may throw a code first (a list: one per call). */
function hostOf(save, { fail = [], writes = true, ...over } = {}) {
  const host = {
    save, written: [], logs: [], fails: [...fail],
    runs: () => [], runBytes: () => null,
    cars: () => Object.keys(cars), carData: slug => cars[slug] ?? null,
    saveBytes: () => host.save,
    log: text => host.logs.push(text),
    ...over,
  };
  if (writes) {
    host.writeSave = (next, was) => {
      assert.equal(typeof next, 'string');
      assert.equal(typeof was, 'string');
      host.written.push({ next, was });
      const f = host.fails.shift();
      if (typeof f === 'function') f(host);
      else if (f) throw hostError(f);
      if (!host.save || B64(host.save) !== was) throw hostError('changed');
      host.save = UN64(next);
      return { backup: 'CarSetupsDataSaveSlot 2026-12-17 10-30-00.sav' };
    };
  }
  return host;
}
function ask(host, tool, args = {}) {
  const text = answer(tool, JSON.stringify(args), host);
  assert.equal(typeof text, 'string');
  assert.ok(text.length <= MOST_CHARACTERS, `${tool}: ${text.length} characters`);
  assert.doesNotMatch(text, /[A-Za-z]:\\\\|\/(Users|home)\/|NaN|Infinity|undefined|\[object/i, text.slice(0, 300));
  return JSON.parse(text);
}
const refused = (a, code, what, says = []) => {
  assert.equal(a.error, code, `${what}: ${JSON.stringify(a)}`);
  assert.match(a.message, /^[A-Z"].*\.$/s, `${what}: a sentence: ${a.message}`);
  for (const s of [says].flat()) assert.ok(a.message.includes(s), `${what}: "${a.message}" names ${s}`);
};

/** A save file holding these setups: [{ slug, name, from (a default's name), values, surface, track, at (ms) }]. */
function saveOf(entries) {
  const MARK = 'CarSetupsSaveGameData';
  const enc = new TextEncoder().encode(`${MARK}\0`);
  const head = new Uint8Array(4 + enc.length);
  new DataView(head.buffer).setInt32(0, enc.length, true);
  head.set(enc, 4);
  let save = parseSave(serializeSave({ head, version: 1, cars: [] }));
  let t = Date.UTC(2026, 11, 1, 9);
  for (const e of entries) {
    const d = cars[e.slug].data, base = d.setups.find(x => x.name === e.from);
    save = addSetup(save, d.params, { ...base.values, ...e.values }, { name: e.name, track: e.track ?? 'Munster', surface: e.surface ?? base.surface,
      carId: d.saveId, version: e.version ?? '0.7.0.1', author: 'someone' }, new Date(e.at ?? (t += 60000)));
  }
  return serializeSave(save);
}
const THREE = () => saveOf([
  { slug: STRATOS, name: 'First', from: 'Tarmac · Balanced' },
  { slug: 'mini-cooper-s-1964', name: 'Other car', from: cars['mini-cooper-s-1964'].data.setups[0].name },
  { slug: STRATOS, name: 'Middle', from: 'Gravel · Balanced', track: 'WalesS4HafrenSouth', values: { 'Wheels.Front.Toe': 0.0004 } },
  { slug: STRATOS, name: 'Last', from: 'Tarmac · Balanced', track: 'Saverne' },
]);
const carList = (bytes, slug = STRATOS) => parseSave(bytes).cars.find(c => (c.id.s ?? c.id) === cars[slug].data.saveId)?.setups ?? [];
const valuesOf = (s, slug = STRATOS) => valuesFromSave(cars[slug].data.params, Object.fromEntries(s.params.map(([k, v]) => [k.s ?? k, v.s ?? v])));
const name = s => s.name.s ?? s.name;

/** `after` is `before` with one setup of the car added last, or put in place of the one at `replaced`: the head, every
 *  other car and every other setup as they were, field for field (the parsed fields hold every byte), in their order. */
function othersKept(before, after, slug = STRATOS, replaced = -1) {
  const a = parseSave(before), b = parseSave(after), id = cars[slug].data.saveId, idOf = c => c.id.s ?? c.id;
  assert.deepEqual(b.head, a.head);
  assert.equal(b.version, a.version);
  assert.deepEqual(b.cars.map(idOf), a.cars.map(idOf));
  for (const [k, car] of a.cars.entries()) {
    const now = b.cars[k].setups;
    if (idOf(car) !== id) { assert.deepEqual(now, car.setups, idOf(car)); continue; }
    const at = replaced >= 0 ? replaced : now.length - 1;
    assert.equal(now.length, car.setups.length + (replaced >= 0 ? 0 : 1));
    assert.deepEqual(now.filter((_, i) => i !== at), car.setups.filter((_, i) => i !== replaced), 'every other setup of the car as it was');
  }
}

// ------------------------------------------------------------------ the tool

test('save_setup: listed as the one tool that writes, with its arguments', () => {
  const t = TOOLS.find(x => x.name === 'save_setup');
  assert.ok(t);
  assert.equal(t.writes, true);
  assert.deepEqual(TOOLS.filter(x => x.writes).map(x => x.name), ['save_setup']);
  assert.deepEqual(Object.keys(t.input.properties), ['car', 'name', 'stage', 'surface', 'from', 'fromOwn', 'changes', 'replace']);
  assert.deepEqual(t.input.required, ['car', 'name', 'stage', 'surface', 'from']);
  for (const s of ['writes into the game\'s save file', 'game must be closed', 'backup', 'replace', 'only when the player asked',
    'the name, the stage and the values']) assert.ok(t.description.includes(s), s);
  assert.doesNotMatch(t.description, /\bgood\b|\bbest\b|\bbetter\b|\bshould\b|\brecommend/i);
  assert.equal(SAVE_NAME_MAX, 15);
  // the head of tools.js no longer says that nothing is written
  assert.doesNotMatch(readFileSync(new URL('../js/analysis/tools.js', import.meta.url), 'utf8').slice(0, 3000), /nothing is written/);
});

test('save_setup: a default setup saved as it is, added last, every other setup as it was', () => {
  const host = hostOf(THREE()), before = host.save;
  const a = ask(host, 'save_setup', { car: STRATOS, name: '  Fresh one ', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  assert.equal(a.error, undefined, a.message);
  assert.equal(host.written.length, 1);
  assert.equal(host.written[0].was, B64(before), 'was: the bytes saveBytes gave');
  const list = carList(host.save);
  assert.deepEqual(list.map(name), ['First', 'Middle', 'Last', 'Fresh one'], 'trimmed, last in the car\'s list');
  othersKept(before, host.save);
  const d = cars[STRATOS].data, tarmac = d.setups.find(s => s.name === 'Tarmac · Balanced');
  const back = valuesOf(list[3]);
  for (const p of d.params) assert.ok(Math.abs(back[p.id] - tarmac.values[p.id]) < 1e-9 || back[p.id] === tarmac.values[p.id], p.id);
  const fresh = listSetups(parseSave(host.save)).find(s => s.name === 'Fresh one');
  assert.equal(fresh.track, 'Saverne');
  assert.equal(fresh.surface, 'Tarmac');
  assert.deepEqual(Object.keys(a), ['saved', 'from', 'changed', 'note', 'units']);
  assert.deepEqual(a.saved, { car: STRATOS, name: 'Fresh one', stage: { id: 'Saverne', name: 'Saverne', location: 'Alsace' }, surface: 'Tarmac',
    replaced: false, place: { n: 4, of: 4 }, backup: 'CarSetupsDataSaveSlot 2026-12-17 10-30-00.sav' });
  assert.deepEqual(a.from, { name: 'Tarmac · Balanced', source: 'a default setup of the car', surface: 'Tarmac' });
  assert.deepEqual(a.changed, []);
  assert.match(a.note, /after its next start/);
  assert.doesNotMatch(a.note, /not listed/);
});

test('save_setup: from an own setup with changes: its values with the changes, its keys and author kept, the changes listed', () => {
  const host = hostOf(THREE()), before = host.save;
  const d = cars[STRATOS].data, spring = d.params.find(p => p.id === 'Suspensions.Front.SpringStiffness');
  const own = carSetups(parseSave(before), d.saveId, cars[STRATOS].game.stages).find(s => s.name === 'Middle');
  const base = saveSetupValues(d, s => paramsForSurface(d.params, s), own);
  const to = base[spring.id] === spring.max ? spring.min : spring.max;
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'From middle', stage: 'WalesS4HafrenSouth', surface: 'Gravel', from: 'Middle',
    changes: { [spring.id]: to } });
  assert.equal(a.error, undefined, a.message);
  assert.deepEqual(a.from, { name: 'Middle', source: 'one of the player\'s own', surface: 'Gravel' });
  assert.deepEqual(a.changed, [{ id: spring.id, from: base[spring.id], to }]);
  const list = carList(host.save), made = list.at(-1), middle = list[1];
  assert.equal(name(made), 'From middle');
  assert.deepEqual(made.params.map(([k]) => k.s ?? k), middle.params.map(([k]) => k.s ?? k), 'the key order of the setup it started from');
  assert.equal(made.author.s ?? made.author, 'someone');
  const v = valuesOf(made);
  for (const p of d.params) assert.equal(v[p.id], p.id === spring.id ? to : base[p.id], p.id);
  othersKept(before, host.save);
  // without changes: the own setup's values as they are
  const plain = ask(host, 'save_setup', { car: STRATOS, name: 'Copy', stage: 'WalesS4HafrenSouth', surface: 'Gravel', from: 'Middle' });
  assert.equal(plain.error, undefined, plain.message);
  assert.deepEqual(valuesOf(carList(host.save).at(-1)), valuesOf(middle));
});

test('save_setup: a taken name is refused without replace and saved over with it, in the same place', () => {
  const host = hostOf(THREE()), before = host.save;
  const taken = ask(host, 'save_setup', { car: STRATOS, name: 'Middle', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  refused(taken, 'name-taken', 'taken', ['"Middle"', 'Wales Hafren South', 'Gravel', '2026-12-01', 'replace: true']);
  assert.equal(host.written.length, 0, 'nothing written');
  assert.equal(host.save, before);
  const over = ask(host, 'save_setup', { car: STRATOS, name: 'Middle', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced', replace: true });
  assert.equal(over.error, undefined, over.message);
  assert.equal(over.saved.replaced, true);
  assert.deepEqual(over.saved.place, { n: 2, of: 3 });
  const list = carList(host.save);
  assert.deepEqual(list.map(name), ['First', 'Middle', 'Last']);
  assert.equal(listSetups(parseSave(host.save)).find(s => s.name === 'Middle' && s.car === cars[STRATOS].data.saveId).track, 'Saverne');
  othersKept(before, host.save, STRATOS, 1);
  // replace with no setup of that name: added, and said
  const none = ask(host, 'save_setup', { car: STRATOS, name: 'Nobody', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced', replace: true });
  assert.equal(none.saved.replaced, false);
  assert.match(none.note, /nothing was replaced/i);
  assert.deepEqual(carList(host.save).map(name), ['First', 'Middle', 'Last', 'Nobody']);
  // two of that name: the one the page takes (the newest), and only that one
  const two = hostOf(saveOf([{ slug: STRATOS, name: 'Twin', from: 'Tarmac · Balanced', track: 'Saverne' },
    { slug: STRATOS, name: 'Twin', from: 'Gravel · Balanced', track: 'WalesS3HafrenNorth' }]));
  const t = ask(two, 'save_setup', { car: STRATOS, name: 'Twin', stage: 'Munster', surface: 'Tarmac', from: 'Tarmac · Balanced', replace: true });
  assert.deepEqual(t.saved.place, { n: 2, of: 2 });
  assert.deepEqual(listSetups(parseSave(two.save)).map(s => s.track), ['Saverne', 'Munster']);
});

test('save_setup: the name: 1 to 15 characters after trimming, never cut', () => {
  const host = hostOf(THREE());
  const args = { car: STRATOS, stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  refused(ask(host, 'save_setup', { ...args, name: 'x'.repeat(16) }), 'bad-request', '16 characters', ['15', '16']);
  refused(ask(host, 'save_setup', { ...args, name: '   ' }), 'bad-request', 'spaces only', ['"name"']);
  refused(ask(host, 'save_setup', { ...args, name: '' }), 'bad-request', 'empty', ['"name"']);
  refused(ask(host, 'save_setup', { ...args, name: 'two\nlines' }), 'bad-request', 'a line break', ['"name"']);
  assert.equal(host.written.length, 0);
  const ok = ask(host, 'save_setup', { ...args, name: ` ${'y'.repeat(15)} ` });
  assert.equal(ok.saved.name, 'y'.repeat(15));
});

test('save_setup: an unknown car, stage, surface or setup is refused, and nothing is written', () => {
  const host = hostOf(THREE());
  const args = { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  refused(ask(host, 'save_setup', { ...args, car: 'nope' }), 'unknown-car', 'car', ['"nope"', STRATOS]);
  refused(ask(host, 'save_setup', { ...args, stage: 'Nowhere' }), 'bad-request', 'stage', ['"Nowhere"', '"Saverne"', '"WalesS4HafrenSouth"']);
  refused(ask(host, 'save_setup', { ...args, surface: 'Mud' }), 'bad-request', 'surface', ['"Mud"', '"Tarmac"', '"Gravel"', '"Snow"']);
  refused(ask(host, 'save_setup', { ...args, from: 'Nothing' }), 'unknown-setup', 'from', ['"Nothing"', 'Tarmac · Balanced']);
  refused(ask(host, 'save_setup', { ...args, changes: { 'Suspensions.Front.Nothing': 1 } }), 'bad-request', 'a setting', ['"Suspensions.Front.Nothing"']);
  refused(ask(host, 'save_setup', { ...args, fromOwn: true }), 'unknown-setup', 'fromOwn with a default\'s name only', ['"Tarmac · Balanced"']);
  refused(ask(host, 'save_setup', { ...args, extra: 1 }), 'bad-request', 'another argument', ['"extra"']);
  assert.equal(host.written.length, 0);
});

test('save_setup: a value that is not legal on the surface refuses the whole save, naming each one with its legal values', () => {
  const host = hostOf(THREE());
  const d = cars[STRATOS].data, spring = d.params.find(p => p.id === 'Suspensions.Front.SpringStiffness');
  const camber = d.params.find(p => p.id.endsWith('Camber') && p.step);
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced',
    changes: { [spring.id]: spring.max + spring.step, [camber.id]: camber.min + camber.step / 3 } });
  refused(a, 'not-legal', 'two values', [spring.id, camber.id, `${spring.min} to ${spring.max}`, `steps of ${camber.step}`, 'Tarmac', 'Nothing was saved']);
  // legal on gravel, not on tarmac: the i20's springs have a range of their own on gravel
  const i20 = cars[I20].data, gravel = i20.setups.find(s => s.surface === 'Gravel');
  const b = ask(host, 'save_setup', { car: I20, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: gravel.name });
  refused(b, 'not-legal', 'gravel springs on tarmac', ['Suspensions.Front.SpringStiffness', 'Suspensions.Rear.SpringStiffness', 'Tarmac']);
  const p = i20.params.find(x => x.id === 'Suspensions.Front.SpringStiffness');
  assert.ok(b.message.includes(`${p.min} to ${p.max}`), b.message);
  // the same on gravel: saved
  assert.equal(ask(host, 'save_setup', { car: I20, name: 'N', stage: 'WalesS4HafrenSouth', surface: 'Gravel', from: gravel.name }).error, undefined);
  assert.equal(host.written.length, 1);
});

test('save_setup: an own setup with a value no longer legal is refused as it is, and saved once a change makes it legal', () => {
  const d = cars[STRATOS].data, spring = d.params.find(p => p.id === 'Suspensions.Front.SpringStiffness');
  const host = hostOf(saveOf([{ slug: STRATOS, name: 'Old', from: 'Tarmac · Balanced', values: { [spring.id]: spring.max + 3 * spring.step } }]));
  refused(ask(host, 'save_setup', { car: STRATOS, name: 'New', stage: 'Saverne', surface: 'Tarmac', from: 'Old' }), 'not-legal', 'as it is', [spring.id]);
  assert.equal(host.written.length, 0);
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'New', stage: 'Saverne', surface: 'Tarmac', from: 'Old', changes: { [spring.id]: spring.max } });
  assert.equal(a.error, undefined, a.message);
  assert.deepEqual(a.changed, [{ id: spring.id, from: spring.max + 3 * spring.step, to: spring.max }]);
});

test('save_setup: a stage not listed with the surface is saved all the same, and the answer says so', () => {
  const host = hostOf(THREE());
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'Gravel here', stage: 'Saverne', surface: 'Gravel', from: 'Gravel · Balanced' });
  assert.equal(a.error, undefined, a.message);
  assert.match(a.note, /Saverne is listed with Tarmac only.*saved for Gravel all the same/);
  assert.equal(listSetups(parseSave(host.save)).find(s => s.name === 'Gravel here').surface, 'Gravel');
});

test('save_setup: fromOwn takes the player\'s own setup where a default has the same name', () => {
  const d = cars[STRATOS].data, toe = 'Wheels.Front.Toe';
  const host = hostOf(saveOf([{ slug: STRATOS, name: 'Tarmac · Balanced', from: 'Tarmac · Balanced', values: { [toe]: 0.0009 } }]));
  const args = { car: STRATOS, stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  const def = ask(host, 'save_setup', { ...args, name: 'Def' });
  assert.equal(def.from.source, 'a default setup of the car');
  assert.match(def.from.alsoNamed, /"fromOwn" true takes the player's own/);
  assert.equal(valuesOf(carList(host.save).at(-1))[toe], d.setups.find(s => s.name === 'Tarmac · Balanced').values[toe]);
  const mine = ask(host, 'save_setup', { ...args, name: 'Mine', fromOwn: true });
  assert.equal(mine.from.source, 'one of the player\'s own');
  assert.equal(valuesOf(carList(host.save).at(-1))[toe], 0.0009);
});

test('save_setup: no save file, one that cannot be read, and an app that cannot write: refused, nothing written', () => {
  const args = { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  refused(ask(hostOf(null), 'save_setup', args), 'no-save', 'no file', ['Save one setup in the game first']);
  refused(ask(hostOf(new Uint8Array([1, 2, 3])), 'save_setup', args), 'no-save', 'unreadable', ['could not be read', 'Save one setup in the game first']);
  const throwing = hostOf(THREE(), { saveBytes: () => { throw hostError('unreadable'); } });
  refused(ask(throwing, 'save_setup', args), 'no-save', 'a read that fails', ['could not be read']);
  assert.equal(throwing.written.length, 0);
  const old = hostOf(THREE(), { writes: false });
  refused(ask(old, 'save_setup', args), 'cannot-save', 'no writeSave', ['cannot save']);
});

test('save_setup: each refusal of writeSave has its own code and sentence; nothing is said to be saved', () => {
  const args = { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  const said = {};
  for (const [code, says] of [['game-running', 'Close the game, then save again'], ['no-save', 'Save one setup in the game first'],
    ['not-a-setups-save', 'did not accept'], ['save-failed', 'not known whether']]) {
    const host = hostOf(THREE(), { fail: [code] }), before = host.save;
    const a = ask(host, 'save_setup', args);
    refused(a, code, code, [says]);
    assert.equal(host.written.length, 1, `${code}: no second try`);
    assert.equal(host.save, before);
    said[code] = a.message;
  }
  // an error of no code of the contract: save-failed, its own words go to the log only
  const odd = hostOf(THREE(), { fail: ['weird'] });
  refused(ask(odd, 'save_setup', args), 'save-failed', 'an unknown code');
  assert.ok(odd.logs.some(l => l.includes('weird')));
  const thrown = hostOf(THREE(), { fail: [() => { throw new TypeError('boom'); }] });
  refused(ask(thrown, 'save_setup', args), 'save-failed', 'not a host error');
  assert.equal(new Set(Object.values(said)).size, 4, 'four sentences');
});

test('save_setup: a file changed during the save is read again and the setup built again on it, once', () => {
  const args = { car: STRATOS, name: 'After', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  // the game saves another setup between the read and the write
  const meanwhile = saveOf([
    { slug: STRATOS, name: 'First', from: 'Tarmac · Balanced' },
    { slug: 'mini-cooper-s-1964', name: 'Other car', from: cars['mini-cooper-s-1964'].data.setups[0].name },
    { slug: STRATOS, name: 'Middle', from: 'Gravel · Balanced', track: 'WalesS4HafrenSouth', values: { 'Wheels.Front.Toe': 0.0004 } },
    { slug: STRATOS, name: 'Last', from: 'Tarmac · Balanced', track: 'Saverne' },
    { slug: STRATOS, name: 'Meanwhile', from: 'Tarmac · Balanced', at: Date.UTC(2026, 11, 16) },
  ]);
  const host = hostOf(THREE(), { fail: [h => { h.save = meanwhile; }] });
  const a = ask(host, 'save_setup', args);
  assert.equal(a.error, undefined, a.message);
  assert.equal(host.written.length, 2);
  assert.equal(host.written[1].was, B64(meanwhile), 'built again on the new file');
  assert.deepEqual(carList(host.save).map(name), ['First', 'Middle', 'Last', 'Meanwhile', 'After']);
  othersKept(meanwhile, host.save);
  assert.deepEqual(a.saved.place, { n: 5, of: 5 });
  // a name taken meanwhile is refused on the second build
  const taken = hostOf(THREE(), { fail: [h => { h.save = meanwhile; }] });
  refused(ask(taken, 'save_setup', { ...args, name: 'Meanwhile' }), 'name-taken', 'taken meanwhile');
  assert.equal(taken.save, meanwhile);
  // twice: given up
  const twice = hostOf(THREE(), { fail: ['changed', 'changed'] });
  refused(ask(twice, 'save_setup', args), 'changed', 'twice', ['Save again']);
  assert.equal(twice.written.length, 2);
});

test('save_setup: the kept own setups are read again after a save', () => {
  const host = hostOf(THREE());
  const before = ask(host, 'setup', { car: STRATOS });
  assert.deepEqual(before.ownSetups.map(s => s.name).sort(), ['First', 'Last', 'Middle']);
  assert.equal(ask(host, 'save_setup', { car: STRATOS, name: 'Brand new', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' }).error, undefined);
  const after = ask(host, 'setup', { car: STRATOS });
  assert.ok(after.ownSetups.some(s => s.name === 'Brand new'));
  assert.equal(ask(host, 'setup', { car: STRATOS, setup: 'Brand new' }).setup.name, 'Brand new');
});

// ------------------------------------------------------------------ the stages to choose from

test('setup with a car alone lists the car\'s stages, and fits in one answer for every car', () => {
  for (const [slug, entry] of Object.entries(cars)) {
    const a = ask(hostOf(THREE()), 'setup', { car: slug });
    assert.deepEqual(a.stages, entry.game.stages.map(s => ({ id: s.id, name: s.name, location: s.location, surfaces: s.surfaces })), slug);
    assert.ok(JSON.stringify(a).length < MOST_CHARACTERS / 2, `${slug}: ${JSON.stringify(a).length}`);
  }
});

// ------------------------------------------------------------------ the same bytes as the page

const pageSrc = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
function pageBody(fn) {
  const m = new RegExp(`\\n(?:async )?function ${fn}\\(`).exec(pageSrc);
  assert.ok(m, fn);
  return pageSrc.slice(m.index, pageSrc.indexOf('\n}\n', m.index) + 2);
}

test('save_setup: the bytes written are the ones the page\'s save builds from the same file, setup and time', () => {
  const d = cars[STRATOS].data, toe = 'Wheels.Front.Toe';
  for (const [from, replace, name] of [['Tarmac · Balanced', false, 'Fresh'], ['Middle', false, 'Fresh'], ['Middle', true, 'Last'], ['First', true, 'Middle']]) {
    const host = hostOf(THREE()), base = parseSave(host.save);
    const a = ask(host, 'save_setup', { car: STRATOS, name, stage: 'Saverne', surface: 'Tarmac', from, changes: { [toe]: 0.0006 }, replace });
    assert.equal(a.error, undefined, a.message);
    const next = UN64(host.written[0].next);
    const made = carList(next)[a.saved.place.n - 1];
    assert.equal(name, made.name.s ?? made.name);
    const now = ticksToDate(made.ticks);
    // the page: its template is the own setup it started from, and with replace the setup of that name (sameNamed)
    const own = listSetups(base).find(s => s.name === from && s.car === d.saveId);
    const car = base.cars.find(c => (c.id.s ?? c.id) === d.saveId);
    const template = own ? car.setups[own.index] : undefined;
    const old = replace ? car.setups.find(s => (s.name.s ?? s.name) === name) : undefined;
    const fromValues = own ? saveSetupValues(d, s => paramsForSurface(d.params, s), carSetups(base, d.saveId, cars[STRATOS].game.stages).find(s => s.name === from))
      : { ...d.setups.find(s => s.name === from).values };
    const values = { ...fromValues, [toe]: 0.0006 };
    const S = { data: d, current: { values } };
    const withSetup = new Function('S', 'saveWithSetup', `${pageBody('withSetup')}\nreturn withSetup;`)(S, saveWithSetup);
    const bytes = withSetup(base, template, { name, track: 'Saverne', surface: 'Tarmac', params: paramsForSurface(d.params, 'Tarmac'), replace: old }, now);
    assert.deepEqual(next, bytes, `${from} ${replace}`);
  }
  // the page has one copy: its withSetup calls the shared function
  assert.match(pageBody('withSetup'), /saveWithSetup\(/);
  assert.doesNotMatch(pageBody('withSetup'), /addSetup\(|serializeSave\(/);
});

test('save_setup: every default setup of every car, saved as it is, reads back with the default\'s values', () => {
  const host = hostOf(THREE());
  const refusedOnes = [];
  for (const [slug, entry] of Object.entries(cars)) {
    const d = entry.data;
    for (const s of d.setups) {
      const stage = entry.game.stages.find(st => st.surfaces.includes(s.surface)) ?? entry.game.stages[0];
      const name = `D${host.written.length}`;
      const a = ask(host, 'save_setup', { car: slug, name, stage: stage.id, surface: s.surface, from: s.name });
      // a default the page's own check refuses on its surface is refused here too, as the page's save refuses it
      const wrong = problems(paramsForSurface(d.params, s.surface), s.values).map(x => x.id);
      if (wrong.length) {
        refused(a, 'not-legal', `${slug} ${s.name}`, wrong);
        refusedOnes.push(`${slug} ${s.name}`);
        continue;
      }
      assert.equal(a.error, undefined, `${slug} ${s.name}: ${a.message}`);
      const back = carList(host.save, slug).at(-1);
      assert.equal(back.name.s ?? back.name, name);
      const v = valuesOf(back, slug);
      for (const p of d.params) {
        const want = s.values[p.id];
        assert.ok(typeof want === 'number' ? Math.abs(v[p.id] - want) < 1e-6 : v[p.id] === want, `${slug} ${s.name} ${p.id}: ${v[p.id]} against ${want}`);
      }
    }
  }
  // today one: the game's own default has a front anti-roll bar above the range the car's data gives
  assert.deepEqual(refusedOnes, ['volkswagen-polo-gti-r5-2018 Tarmac · Balanced']);
});

// ------------------------------------------------------------------ the player's real save, read only

const SAVE = join(process.env.LOCALAPPDATA || '', 'acr/Saved/SaveGames/CarSetupsDataSaveSlot.sav');
test('save_setup on the local save, in memory only: one setup more, every other as it was', { skip: !existsSync(SAVE) && 'no local save' }, () => {
  const real = new Uint8Array(readFileSync(SAVE));
  const host = hostOf(real.slice());
  const taken = new Set(listSetups(parseSave(real)).map(s => s.name));
  let n = 0, name;
  do name = `Test save ${n++}`; while (taken.has(name));
  const a = ask(host, 'save_setup', { car: STRATOS, name, stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  assert.equal(a.error, undefined, a.message);
  assert.equal(listSetups(parseSave(host.save)).length, listSetups(parseSave(real)).length + 1);
  othersKept(real, host.save);
  assert.deepEqual(new Uint8Array(readFileSync(SAVE)), real, 'the file on the disk is untouched');
});

// ------------------------------------------------------------------ what the answer names, and what is refused instead

/** The save with the setup named `name` of the car changed by `edit(setup)` (the parsed setup, its fields as the file holds them). */
function edited(bytes, name, edit) {
  const save = parseSave(bytes);
  for (const c of save.cars) for (const s of c.setups) if ((s.name.s ?? s.name) === name) edit(s);
  return serializeSave(save);
}
const setPair = (s, key, value) => { const pair = s.params.find(([k]) => (k.s ?? k) === key); if (pair) pair[1] = value; else s.params.push([key, value]); };

test('save_setup: an own setup with different values on its two wheels is saved with one, and the answer names each such setting', () => {
  const d = cars[STRATOS].data, spring = d.params.find(p => p.id === 'Suspensions.Front.SpringStiffness');
  const own = carSetups(parseSave(THREE()), d.saveId, []).find(s => s.name === 'Middle');
  const left = Number(own.raw['Suspensions.FrontLeft.SpringStiffness']), right = left === spring.max ? spring.min : spring.max;
  const host = hostOf(edited(THREE(), 'Middle', s => setPair(s, 'Suspensions.FrontRight.SpringStiffness', right.toFixed(6))));
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'Even', stage: 'WalesS4HafrenSouth', surface: 'Gravel', from: 'Middle' });
  assert.equal(a.error, undefined, a.message);
  assert.deepEqual(a.wheelsDiffered, [{ id: spring.id, left, right, saved: left }]);
  assert.deepEqual(a.changed, [], 'changed stays what it is');
  assert.match(a.note, new RegExp(`different value on its left and its right wheel for ${spring.id}; the saved setup has one value on both wheels`));
  assert.ok(a.units.wheelsDiffered);
  const made = carList(host.save).at(-1);
  assert.equal(Number(made.params.find(([k]) => (k.s ?? k) === 'Suspensions.FrontRight.SpringStiffness')[1].s ?? made.params.find(([k]) => (k.s ?? k) === 'Suspensions.FrontRight.SpringStiffness')[1]), left);
  // with a change of that setting: the value saved is the one sent
  const b = ask(host, 'save_setup', { car: STRATOS, name: 'Even 2', stage: 'WalesS4HafrenSouth', surface: 'Gravel', from: 'Middle', changes: { [spring.id]: right } });
  assert.deepEqual(b.wheelsDiffered, [{ id: spring.id, left, right, saved: right }]);
  // the same wheels: no field
  assert.equal(ask(hostOf(THREE()), 'save_setup', { car: STRATOS, name: 'Even', stage: 'WalesS4HafrenSouth', surface: 'Gravel', from: 'Middle' }).wheelsDiffered, undefined);
});

test('save_setup: a setting the page does not edit, taken from the player\'s newest setup, is named when it differs from "from"', () => {
  const key = 'Other.Lights.AdditionalLights';
  // the newest own setup of the car has the lights on; the defaults have them off
  const lit = edited(THREE(), 'Last', s => setPair(s, key, '1'));
  const host = hostOf(lit);
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'Lit', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  assert.equal(a.error, undefined, a.message);
  assert.deepEqual(a.notFromTheSetup, [{ key, saved: '1', inFrom: '0' }]);
  assert.match(a.note, new RegExp(`${key} is a setting the Setups page does not edit and this tool cannot change\\. As the page does, it was taken from the setup the save starts from in the file \\(the setup in "from" when it is one of the player's own and still in the file, else the player's newest setup of this car\\), or from the car's default setup for the surface where that setup has none; so it is not the value of the setup in "from"`));
  assert.ok(a.units.notFromTheSetup);
  assert.equal(carList(host.save).at(-1).params.find(([k]) => (k.s ?? k) === key)[1].s ?? carList(host.save).at(-1).params.find(([k]) => (k.s ?? k) === key)[1], '1', 'the page\'s rule: the bytes stay');
  // an own "from" still in the file: its own values, nothing to name
  const own = ask(host, 'save_setup', { car: STRATOS, name: 'Own', stage: 'Saverne', surface: 'Tarmac', from: 'First' });
  assert.equal(own.error, undefined, own.message);
  assert.equal(own.notFromTheSetup, undefined);
  // an own "from" gone from the file during the save: the newest is the template, and its lights are named
  const gone = saveOf([
    { slug: STRATOS, name: 'Other', from: 'Tarmac · Balanced', at: Date.UTC(2026, 11, 16) },
  ]);
  const goneLit = edited(gone, 'Other', s => setPair(s, key, '1'));
  const h = hostOf(THREE(), { fail: [x => { x.save = goneLit; }] });
  const b = ask(h, 'save_setup', { car: STRATOS, name: 'From first', stage: 'Saverne', surface: 'Tarmac', from: 'First' });
  assert.equal(b.error, undefined, b.message);
  assert.deepEqual(b.notFromTheSetup, [{ key, saved: '1', inFrom: '0' }]);
  // no own setup of the car at all: the default's own values, nothing to name
  assert.equal(ask(hostOf(saveOf([{ slug: 'mini-cooper-s-1964', name: 'M', from: cars['mini-cooper-s-1964'].data.setups[0].name }])), 'save_setup',
    { car: STRATOS, name: 'Plain', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' }).notFromTheSetup, undefined);
});

test('save_setup: a caliper or pads not sent that no longer fit the disc sent refuse the save; sent, it is saved', () => {
  const d = cars[STRATOS].data, base = d.setups.find(s => s.name === 'Tarmac · Balanced').values;
  const disc = d.params.find(p => p.id === 'Brakes.Front.Disc'), caliper = d.params.find(p => p.id === 'Brakes.Front.Caliper');
  const newDisc = disc.options.map(o => o.id).find(id => caliper.optionsBy[id].every(c => !caliper.optionsBy[base[disc.id]].some(x => x.id === c.id)));
  assert.ok(newDisc);
  const host = hostOf(THREE());
  const args = { car: STRATOS, name: 'Discs', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  const a = ask(host, 'save_setup', { ...args, changes: { [disc.id]: newDisc } });
  const fits = caliper.optionsBy[newDisc].map(o => `"${o.id}"`);
  refused(a, 'not-legal', 'the caliper not sent', [`${disc.id} was sent as "${newDisc}".`, `${caliper.id} was not sent, and its option "${base[caliper.id]}" does not fit it.`,
    `The options of ${caliper.id} that fit it are ${fits[0]}`, 'changes no value by itself', 'Send each part named in "changes" too.']);
  // the pads that go with each caliper that fits
  const padsOf = d.params.find(p => p.dependsOn === caliper.id);
  if (padsOf) for (const c of caliper.optionsBy[newDisc]) assert.ok(a.message.includes(`"${c.id}" (with ${padsOf.id} ${padsOf.optionsBy[c.id].map(o => `"${o.id}"`).join(', ').replace(/, ([^,]*)$/, ' or $1')})`), c.id);
  assert.equal(host.written.length, 0, 'nothing written');
  // the pads, when they depend on the caliper: named too, with the caliper to send
  const pads = d.params.find(p => p.dependsOn === caliper.id);
  const sent = { [disc.id]: newDisc, [caliper.id]: caliper.optionsBy[newDisc][0].id };
  const padsFit = pads?.optionsBy[sent[caliper.id]] ?? [];
  if (pads && !padsFit.some(o => o.id === base[pads.id])) {
    refused(ask(host, 'save_setup', { ...args, changes: sent }), 'not-legal', 'pads not sent', [pads.id]);
    sent[pads.id] = padsFit[0].id;
  }
  const ok = ask(host, 'save_setup', { ...args, changes: sent });
  assert.equal(ok.error, undefined, ok.message);
  assert.equal(ok.alsoChanged, undefined);
  assert.equal(host.written.length, 1);
  assert.equal(valuesOf(carList(host.save).at(-1))[caliper.id], sent[caliper.id]);
  // the setup tool keeps changing them by itself
  assert.match(ask(host, 'setup', { car: STRATOS, setup: 'Tarmac · Balanced', changes: { [disc.id]: newDisc } }).changed.alsoChanged, /changed by the tool/);
});

test('save_setup: with no save file, or one that cannot be read, nothing is said about the player\'s own setups', () => {
  const args = { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Middle' };
  const none = ask(hostOf(null), 'save_setup', args);
  refused(none, 'no-save', 'no file', ['Save one setup in the game first']);
  assert.doesNotMatch(none.message, /has no setup named/);
  const broken = ask(hostOf(new Uint8Array([1, 2, 3])), 'save_setup', { ...args, fromOwn: true });
  refused(broken, 'no-save', 'unreadable', ['could not be read']);
  assert.doesNotMatch(broken.message, /no own setup/);
});

test('save_setup: name-taken on a setup whose own car field is another car, and with several of the name, how many and which', () => {
  const odd = edited(THREE(), 'Middle', s => { s.car = 'SomeOtherCar'; });
  const a = ask(hostOf(odd), 'save_setup', { car: STRATOS, name: 'Middle', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  refused(a, 'name-taken', 'another car field', ['"Middle"', 'Wales Hafren South', 'replace: true']);
  const twins = hostOf(saveOf([{ slug: STRATOS, name: 'Twin', from: 'Tarmac · Balanced', track: 'Saverne' },
    { slug: STRATOS, name: 'Twin', from: 'Gravel · Balanced', track: 'WalesS3HafrenNorth' },
    { slug: STRATOS, name: 'Twin', from: 'Tarmac · Balanced', track: 'Munster' }]));
  const b = ask(twins, 'save_setup', { car: STRATOS, name: 'Twin', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  refused(b, 'name-taken', 'three of the name', ['3 setups named "Twin"', 'Alsace Vallée de Munster', '(the newest of them)', 'the other 2 stay']);
  assert.equal(twins.written.length, 0);
  // from one of them: that one is the one replace takes
  const c = ask(twins, 'save_setup', { car: STRATOS, name: 'Twin', stage: 'Saverne', surface: 'Tarmac', from: 'Twin' });
  refused(c, 'name-taken', 'from one of them', ['(the setup in "from")']);
});

test('save_setup: a name with an invisible or separator character is refused', () => {
  const host = hostOf(THREE());
  const args = { car: STRATOS, stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' };
  for (const ch of ['\u200b', '\u2028', '\u2029', '\ufeff', '\u00ad', '\t', '\u0085']) {
    refused(ask(host, 'save_setup', { ...args, name: `a${ch}b` }), 'bad-request', JSON.stringify(ch), ['"name"', 'zero-width space']);
  }
  assert.equal(host.written.length, 0);
  assert.equal(ask(host, 'save_setup', { ...args, name: 'Café · 2' }).error, undefined, 'letters and a middle dot are names');
});

test('save_setup: writeSave\'s call-ended is answered with its own code and sentence, without a second try', () => {
  const host = hostOf(THREE(), { fail: ['call-ended'] }), before = host.save;
  const a = ask(host, 'save_setup', { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  assert.deepEqual(a, { error: 'call-ended', message: 'Nothing was saved: the call ended before the save file was written. Call save_setup again to save the setup.' });
  assert.equal(host.written.length, 1, 'no second try');
  assert.equal(host.save, before);
  // a code outside the contract still ends as save-failed
  refused(ask(hostOf(THREE(), { fail: ['call-over'] }), 'save_setup', { car: STRATOS, name: 'N', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' }),
    'save-failed', 'an unknown code');
});

test('save_setup: a setting saved that the setup in "from" has no value for is named, with inFrom null', () => {
  const key = 'Other.Lights.AdditionalLights', extra = 'Other.Made.Up';
  // an own setup without the key: the save gives it the car's default, and names it
  const bare = edited(THREE(), 'First', s => { s.params = s.params.filter(([k]) => (k.s ?? k) !== key); });
  const a = ask(hostOf(bare), 'save_setup', { car: STRATOS, name: 'Bare', stage: 'Saverne', surface: 'Tarmac', from: 'First' });
  assert.equal(a.error, undefined, a.message);
  assert.deepEqual(a.notFromTheSetup, [{ key, saved: '0', inFrom: null }]);
  assert.match(a.note, /so it is not the value of the setup in "from" \(notFromTheSetup: inFrom is that setup's value, null where it has none\)/);
  assert.match(JSON.stringify(a), /"inFrom":null/, 'null, never left out');
  // a default "from", the player's newest setup with a key no default has: named too
  const more = edited(THREE(), 'Last', s => setPair(s, extra, '3'));
  const b = ask(hostOf(more), 'save_setup', { car: STRATOS, name: 'More', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' });
  assert.deepEqual(b.notFromTheSetup, [{ key: extra, saved: '3', inFrom: null }]);
  // nothing taken from elsewhere: no field
  assert.equal(ask(hostOf(THREE()), 'save_setup', { car: STRATOS, name: 'Same', stage: 'Saverne', surface: 'Tarmac', from: 'First' }).notFromTheSetup, undefined);
});

// ------------------------------------------------------------------ values the page's reading repairs, and every difference named

/** The Stratos' own setup "Broken" (from the Tarmac default): its front caliper of another disc, its front springs
 *  missing, its rear pads an option the car does not have. */
function brokenSave() {
  const d = cars[STRATOS].data, base = d.setups.find(s => s.name === 'Tarmac · Balanced').values;
  const P = id => d.params.find(p => p.id === id);
  const disc = P('Brakes.Front.Disc'), caliper = P('Brakes.Front.Caliper'), pads = P('Brakes.Rear.PadCompound'), spring = P('Suspensions.Front.SpringStiffness');
  const wrongCaliper = Object.entries(caliper.optionsBy).find(([k]) => k !== base[disc.id])[1].find(o => !caliper.optionsBy[base[disc.id]].some(x => x.id === o.id)).id;
  const bytes = edited(saveOf([...THREE_ENTRIES, { slug: STRATOS, name: 'Broken', from: 'Tarmac · Balanced', track: 'Saverne' }]), 'Broken', s => {
    for (const k of caliper.corners) setPair(s, k, toSave(caliper, wrongCaliper));
    for (const k of pads.corners) setPair(s, k, toSave(pads, 'NoSuchPads'));
    s.params = s.params.filter(([k]) => !spring.corners.includes(k.s ?? k));
  });
  return { bytes, d, base, caliper, pads, spring, wrongCaliper };
}
const THREE_ENTRIES = [
  { slug: STRATOS, name: 'First', from: 'Tarmac · Balanced' },
  { slug: 'mini-cooper-s-1964', name: 'Other car', from: cars['mini-cooper-s-1964'].data.setups[0].name },
  { slug: STRATOS, name: 'Middle', from: 'Gravel · Balanced', track: 'WalesS4HafrenSouth', values: { 'Wheels.Front.Toe': 0.0004 } },
  { slug: STRATOS, name: 'Last', from: 'Tarmac · Balanced', track: 'Saverne' },
];

test('save_setup: a value of an own "from" that the page\'s reading repairs refuses the save unless it is sent', () => {
  const { bytes, base, caliper, pads, spring, wrongCaliper } = brokenSave();
  const host = hostOf(bytes);
  const args = { car: STRATOS, name: 'Fixed', stage: 'Saverne', surface: 'Tarmac', from: 'Broken' };
  const a = ask(host, 'save_setup', args);
  refused(a, 'not-legal', 'three repaired', ['The setup in "from" holds 3 values that the Setups page repairs when it reads the setup',
    `${caliper.id} = "${wrongCaliper}" (it takes `, `${spring.id} = null (the setup lacks it; it takes ${spring.min} to ${spring.max}`,
    `${pads.id} = "NoSuchPads" (it takes `, 'Send each in "changes" to save them.']);
  assert.equal(host.written.length, 0, 'nothing written');
  // one sent: the other two still refused
  refused(ask(host, 'save_setup', { ...args, changes: { [spring.id]: spring.max } }), 'not-legal', 'two left', ['2 values', caliper.id, pads.id]);
  assert.equal(host.written.length, 0);
  // all three sent, the caliper as the page would repair it: saved, and each is in changed from the value the file holds
  const padOk = pads.optionsBy[base['Brakes.Rear.Caliper']][0].id;
  const fixedValues = { [caliper.id]: caliper.optionsBy[base['Brakes.Front.Disc']][0].id, [spring.id]: spring.max, [pads.id]: padOk };
  const b = ask(host, 'save_setup', { ...args, changes: fixedValues });
  assert.equal(b.error, undefined, b.message);
  assert.deepEqual(b.changed.map(c => c.id).sort(), [caliper.id, pads.id, spring.id].sort());
  assert.deepEqual(b.changed.find(c => c.id === caliper.id), { id: caliper.id, from: wrongCaliper, to: fixedValues[caliper.id] });
  assert.deepEqual(b.changed.find(c => c.id === spring.id), { id: spring.id, from: null, to: spring.max });
  assert.deepEqual(b.changed.find(c => c.id === pads.id), { id: pads.id, from: 'NoSuchPads', to: padOk });
  assert.equal(host.written.length, 1);
  // the setup tool still reads the setup in the file
  assert.equal(ask(host, 'setup', { car: STRATOS, setup: 'Broken' }).error, undefined);
});

/** Every key of the setup a save wrote that differs from the setup in "from" as the file (or the default) holds it is
 *  named in the answer: a setting's corner in changed or wheelsDiffered, any other key in notFromTheSetup. */
function everyDifferenceNamed(before, after, a, slug = STRATOS) {
  const d = cars[slug].data, list = carList(after, slug), made = list[a.saved.place.n - 1];
  let raw;
  if (a.from.source === 'a default setup of the car') {
    const def = d.setups.find(s => s.name === a.from.name);
    raw = { ...UNEDITED, ...def.unedited };
    for (const p of d.params) for (const k of p.corners) if (def.values[p.id] !== undefined) raw[k] = toSave(p, def.values[p.id]);
  } else {
    const own = listSetups(parseSave(before)).filter(s => s.car === d.saveId && s.name === a.from.name).sort((x, y) => y.time - x.time)[0];
    raw = own.raw;
  }
  const byCorner = new Map(d.params.flatMap(p => p.corners.map(k => [k, p.id])));
  const named = new Set([...a.changed.map(c => c.id), ...(a.wheelsDiffered ?? []).map(w => w.id)]);
  const keys = new Set((a.notFromTheSetup ?? []).map(x => x.key));
  const same = (x, y) => x === y || (x !== undefined && y !== undefined && x.trim() !== '' && Number(x) === Number(y));
  let differ = 0;
  for (const [k0, v0] of made.params) {
    const k = k0.s ?? k0, v = v0.s ?? v0;
    if (same(v, raw[k])) continue;
    differ++;
    if (byCorner.has(k)) assert.ok(named.has(byCorner.get(k)), `${a.saved.name}: ${k} = ${v} (from: ${raw[k]}) is named in changed or wheelsDiffered`);
    else assert.ok(keys.has(k), `${a.saved.name}: ${k} = ${v} (from: ${raw[k]}) is named in notFromTheSetup`);
  }
  for (const k of Object.keys(raw)) assert.ok(made.params.some(([x]) => (x.s ?? x) === k), `${a.saved.name}: ${k} of "from" is written`);
  return differ;
}

test('save_setup: every key the save writes that differs from the setup in "from" is named in the answer', () => {
  const key = 'Other.Lights.AdditionalLights';
  const { bytes, caliper, pads, spring, base } = brokenSave();
  // a made save with every kind: wheels that differ, the lights on in the newest setup, a key the setup lacks, repaired values
  let save = edited(bytes, 'Middle', s => {
    const [, v] = s.params.find(([k]) => (k.s ?? k) === 'Suspensions.FrontLeft.SpringStiffness');
    setPair(s, 'Suspensions.FrontRight.SpringStiffness', (Number(v.s ?? v) === spring.max ? spring.min : spring.max).toFixed(6));
  });
  save = edited(save, 'Broken', s => setPair(s, key, '1'));
  save = edited(save, 'First', s => { s.params = s.params.filter(([k]) => (k.s ?? k) !== key); });
  const fix = { [caliper.id]: caliper.optionsBy[base['Brakes.Front.Disc']][0].id, [spring.id]: spring.min, [pads.id]: pads.optionsBy[base['Brakes.Rear.Caliper']][0].id };
  const calls = [
    ['Tarmac · Balanced', {}], ['Gravel · Balanced', {}], ['First', {}], ['Middle', {}], ['Middle', { 'Wheels.Front.Toe': 0.0002 }],
    ['Broken', fix], ['Last', { [spring.id]: spring.max }],
  ];
  let total = 0;
  for (const [from, changes] of calls) {
    const host = hostOf(save);
    const surface = from.startsWith('Gravel') || from === 'Middle' ? 'Gravel' : 'Tarmac';
    const a = ask(host, 'save_setup', { car: STRATOS, name: `S ${from}`.slice(0, 15), stage: 'Saverne', surface, from, ...(Object.keys(changes).length ? { changes } : {}) });
    assert.equal(a.error, undefined, `${from}: ${a.message}`);
    total += everyDifferenceNamed(save, host.save, a);
  }
  assert.ok(total > 5, `differences seen: ${total}`);
});

test('save_setup: a name with a lone surrogate is refused as a bad name, not as a fault', () => {
  const host = hostOf(THREE());
  for (const name of ['a\ud800b', 'x\udfff', '\ud83d']) {
    refused(ask(host, 'save_setup', { car: STRATOS, name, stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' }), 'bad-request', JSON.stringify(name),
      ['lone surrogate']);
  }
  assert.equal(host.written.length, 0);
  assert.equal(ask(host, 'save_setup', { car: STRATOS, name: 'Ok \ud83d\ude00', stage: 'Saverne', surface: 'Tarmac', from: 'Tarmac · Balanced' }).error, undefined,
    'a whole pair is a character');
});
