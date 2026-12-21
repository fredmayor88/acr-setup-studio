// The list of setups on a car's Gearing calculator tab (js/setups/gearList.js): which setup is the current one, when a pick
// asks first, what a pick writes and shares, the player's own setups from the save file the browser keeps, and the page
// it is on (every car's gears page, app.js, app.css). Invented setup names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { NARROW_PX, currentSource, keptEntry, ownFromSave, pickedSetup, setupFrom, startGearList, startsCollapsed,
  unsavedChanges } from '../js/setups/gearList.js';
import { dateToTicks, serializeSave } from '../js/setups/savefile.js';
import { paramsForSurface, runSetupOwn, setupCar, startCompound } from '../js/setups/runsetup.js';
import { readRunSetup } from '../js/setups/runfile.js';
import { PICKED_FROM, keptValues, ownKey } from '../js/setups/setupList.js';
import { currentKey, gearingKey, recordFromSetups } from '../js/gearSync.js';
import { _queue, resetTracking } from '../js/tracking.js';

const ROOT = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, ROOT), 'utf8');
const data = JSON.parse(read('setups-data/lancia-stratos.json'));
const game = JSON.parse(read('setups-data/lancia-stratos.game.json'));
const paramsFor = surface => paramsForSurface(data.params, surface);
const GS = 'Gearbox.GearboxMain.GearsSet';
const RING = 'Suspensions.Front.AdjusterRing';
const [tarmac, gravel] = data.setups;

/** A save file of this car with these own setups, in this order: [name, day, gear set]. */
function saveBytes(setups) {
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  return serializeSave({ head, version: 3, cars: [{ id: data.saveId, setups: setups.map(([name, day, set]) => ({ flags: 2, marker: 255, one: 1, name,
    author: 'a', ticks: dateToTicks(new Date(Date.UTC(2026, 11, day))), version: '0.7.0.1', car: data.saveId, track: 'Hafren', surfaces: ['Gravel'],
    weathers: [], extra: [], params: [['Gearbox.GearboxMain.GearsSet', `(GearsSets:${set})`]] })) }] });
}

test('the current setup: the kept one, else the first game default; a kept setup of no known kind is not kept', () => {
  assert.deepEqual(currentSource(data, { kind: 'save', key: '1Alpha', values: {} }), { kind: 'save', key: '1Alpha' });
  assert.deepEqual(currentSource(data, { kind: 'link', key: 'k' }), { kind: 'link', key: 'k' });
  const first = { kind: 'default', key: tarmac.name };
  assert.deepEqual(currentSource(data, null), first);
  assert.deepEqual(currentSource(data, { kind: 'other', key: 'x' }), first);
  assert.deepEqual(currentSource(data, { kind: 'save', key: 7 }), first);
  // a default the car no longer has (a game update renamed it): the first default, as the Setups tab opens on
  assert.deepEqual(currentSource(data, { kind: 'default', key: 'Not a setup', values: {} }), first);
  assert.deepEqual(currentSource(data, { kind: 'default', key: gravel.name }), { kind: 'default', key: gravel.name });
});

test('a list setup: a default always, an own one only while own setups are listed, a run file\'s or link\'s only as listed', () => {
  const mine = ownFromSave(saveBytes([['Alpha', 1, 'LanciaStratosSet2']]), data, game.stages);
  const alpha = mine[0];
  const at = (src, more = {}) => setupFrom(src, { data, paramsFor, mine, extra: null, ...more });
  assert.equal(at({ kind: 'default', key: gravel.name }).surface, 'Gravel');
  assert.equal(at({ kind: 'default', key: 'Not a setup' }), null);
  assert.equal(at({ kind: 'save', key: ownKey(alpha) }).values[GS], 'LanciaStratosSet2');
  assert.equal(at({ kind: 'save', key: ownKey(alpha) }, { mine: null }), null, 'own setups not listed: not in the list');
  const car = setupCar(data, game.stages, paramsFor);
  const entry = runSetupOwn(readRunSetup({ name: 'Bravo', surface: 'Gravel', compound: 'GravelHard', values: { [GS]: 'LanciaStratosSet1' } }), car);
  const extra = { kind: 'link', entry };
  assert.equal(at({ kind: 'link', key: entry.key }, { extra }).entry, entry);
  assert.equal(at({ kind: 'run', key: entry.key }, { extra }), null, 'a link\'s setup is not a run file\'s');
  assert.equal(at({ kind: 'link', key: 'other' }, { extra }), null);
});

test('a kept run file\'s or link\'s setup comes back as the Setups tab restores it; anything else is no entry', () => {
  const car = setupCar(data, game.stages, paramsFor);
  const setup = { name: 'Charlie', surface: 'Tarmac', compound: 'TarmacMedium', values: { [GS]: 'LanciaStratosSet2', [RING]: 0.1 } };
  const got = keptEntry({ kind: 'run', key: 'x', setup }, car, readRunSetup);
  assert.equal(got.kind, 'run');
  assert.deepEqual(got.entry, runSetupOwn(readRunSetup(setup), car));
  assert.equal(keptEntry({ kind: 'link', key: 'x' }, car, readRunSetup), null, 'no setup kept with it');
  assert.equal(keptEntry({ kind: 'link', key: 'x', setup: { ...setup, surface: 'Moon' } }, car, readRunSetup), null);
  assert.equal(keptEntry({ kind: 'save', key: 'x', setup }, car, readRunSetup), null);
  assert.equal(keptEntry({ kind: 'run', key: 'x', setup }, car, () => { throw new Error('bad'); }), null);
});

test('the kept values: the setup\'s own with what is kept over them, settled; nothing kept is its own', () => {
  const own = setupFrom({ kind: 'default', key: tarmac.name }, { data, paramsFor, mine: null, extra: null });
  const params = paramsFor('Tarmac');
  assert.deepEqual(keptValues(data, params, own, null), keptValues(data, params, own, { kind: 'default', key: tarmac.name }));
  const kept = { kind: 'default', key: tarmac.name, values: { ...own.values, [RING]: 0.2, 'Not.A.Setting': 3 } };
  const v = keptValues(data, params, own, kept);
  assert.equal(v[RING], 0.2);
  assert.ok(!('Not.A.Setting' in v));
});

test('unsaved changes, counted as the Setups tab counts them; the tyres never count', () => {
  const src = { kind: 'default', key: tarmac.name };
  const own = setupFrom(src, { data, paramsFor, mine: null, extra: null });
  const ask = (kept, shared, o = own) => unsavedChanges({ data, paramsFor, own: o, kept, shared });
  const itsGearing = recordFromSetups(paramsFor('Tarmac'), own.values, 'TarmacSoft');
  // nothing kept and nothing shared: a first visit has nothing to lose
  assert.equal(ask(null, null), false);
  // the gearing shared is the setup's own (the Setups tab picked it, or this tab did), with other tyres
  assert.equal(ask({ ...src, values: own.values }, { ...itsGearing, tyre: 'Gravel' }), false);
  // another gear set chosen here (shared by commit), with or without a kept setup
  const set2 = { ...itsGearing, set: 2 };
  assert.equal(ask({ ...src, values: own.values }, set2), true);
  assert.equal(ask(null, set2), true);
  // a value changed on the Setups tab and kept, not saved
  assert.equal(ask({ ...src, values: { ...own.values, [RING]: 0.2 } }, itsGearing), true);
  // the setup's own values not known here (an own setup while the save file is not listed): the gearing alone
  const keptOwn = { kind: 'save', key: '1Alpha', values: { ...own.values, [GS]: 'LanciaStratosSet1' } };
  assert.equal(ask(keptOwn, { ...itsGearing, set: 1 }, null), false, 'the gearing shared is the kept setup\'s');
  assert.equal(ask(keptOwn, { ...itsGearing, set: 2 }, null), true);
  assert.equal(ask({ ...keptOwn, values: { ...keptOwn.values, [RING]: 0.2 } }, { ...itsGearing, set: 1 }, null), false, 'other values: not known');
  assert.equal(ask(keptOwn, null, null), false);
  assert.equal(ask({ kind: 'save', key: '1Alpha' }, set2, null), false, 'no values kept');
});

test('a pick writes the setup as the Setups tab keeps it, with its own values and tyres, and shares its gearing', () => {
  const src = { kind: 'default', key: gravel.name };
  const own = setupFrom(src, { data, paramsFor, mine: null, extra: null });
  const { current, record } = pickedSetup(data, paramsFor, src, own);
  // marked as a pick here: an open Setups tab follows only such a kept setup (page.js followKept)
  assert.deepEqual(current, { kind: 'default', key: gravel.name, values: own.values, compound: startCompound(data, 'Gravel'), from: PICKED_FROM });
  assert.deepEqual(record, recordFromSetups(paramsFor('Gravel'), own.values, 'GravelSoft'));
  assert.equal(record.tyre, 'Gravel');
  // a link's setup: its own tyres, and the setup itself kept with it
  const car = setupCar(data, game.stages, paramsFor);
  const entry = runSetupOwn(readRunSetup({ name: 'Bravo', surface: 'Gravel', compound: 'GravelHard', values: { [GS]: 'LanciaStratosSet1' } }), car);
  const link = { kind: 'link', key: entry.key };
  const got = pickedSetup(data, paramsFor, link, setupFrom(link, { data, paramsFor, mine: null, extra: { kind: 'link', entry } }));
  assert.deepEqual(got.current, { kind: 'link', key: entry.key, values: entry.values, compound: 'GravelHard',
    setup: { name: 'Bravo', surface: 'Gravel', values: entry.values, compound: 'GravelHard' }, from: PICKED_FROM });
  assert.equal(got.record.set, 1);
});

test('the own setups from the save file the browser keeps; a file that does not read lists none', () => {
  const mine = ownFromSave(saveBytes([['Alpha', 1, 'LanciaStratosSet0'], ['Bravo', 2, 'LanciaStratosSet1']]), data, game.stages);
  assert.deepEqual(mine.map(s => s.name).sort(), ['Alpha', 'Bravo']);
  assert.equal(ownFromSave(new Uint8Array([1, 2, 3]), data, game.stages), null);
  assert.deepEqual(ownFromSave(saveBytes([]), data, game.stages), []);
});

test('the list starts folded on a narrow window unless it was opened, on a wide one only when it was folded', () => {
  assert.deepEqual([null, 'open', 'closed'].map(v => startsCollapsed(v, true)), [true, false, true]);
  assert.deepEqual([null, 'open', 'closed'].map(v => startsCollapsed(v, false)), [false, false, true]);
});

// ------------------------------------------------------------------ on a page

/** Just enough of an element for the list: attributes, children, listeners, classes. */
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.kids = []; this.on = {}; this.className = ''; this.focused = false;
    const set = new Set();
    this.classList = { toggle: (c, f = !set.has(c)) => { if (f) set.add(c); else set.delete(c); return f; }, contains: c => set.has(c), add: c => set.add(c) }; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(t, f) { (this.on[t] ??= []).push(f); }
  append(...k) { this.kids.push(...k); }
  replaceChildren(...k) { this.kids = k; }
  all() { return [this, ...this.kids.flatMap(k => (k instanceof El ? k.all() : []))]; }
  querySelector(sel) { return this.all().find(e => (sel === '[aria-current]' ? 'aria-current' in e.attrs : e.className === sel.slice(1))) ?? null; }
  focus() { this.focused = true; }
  get text() { return this.kids.map(k => (k instanceof El ? k.text : String(k))).join(''); }
}

async function onPage({ store = {}, confirmAnswer = true, during = () => {} } = {}) {
  const mem = new Map(Object.entries(store));
  const asked = [], shown = [], first = [], queries = [];
  globalThis.document = { createElement: tag => new El(tag) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true,
    value: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } });
  globalThis.location = { hostname: 'example.org', search: '' };
  globalThis.matchMedia = q => { queries.push(q); return { matches: false }; };
  globalThis.confirm = text => { asked.push(text); return confirmAnswer; };
  globalThis.indexedDB = { open: () => { const r = {}; setTimeout(() => r.onerror?.()); return r; } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async u => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(String(u)), 'utf8')) });
  const grid = new El('div'), list = new El('aside');
  try {
    startGearList({ slug: 'lancia-stratos', grid, list, show: rec => shown.push(rec), first: rec => first.push(rec) });
    during(mem); // while the data loads
    for (let i = 0; i < 50 && !list.kids.length; i++) await new Promise(r => setTimeout(r, 10));
    await new Promise(r => setTimeout(r, 30));
  } finally {
    globalThis.fetch = realFetch;
  }
  const tiles = () => list.all().filter(e => e.tag === 'button' && e.className !== 'listtoggle');
  const click = name => tiles().find(b => b.kids[0].text === name).on.click[0]();
  return { mem, asked, shown, first, queries, grid, list, tiles, click };
}

test('on a page: the current tile marked, a pick writes, shares and shows, and asks first when there are changes', async () => {
  resetTracking();
  const p = await onPage();
  assert.deepEqual(p.tiles().map(b => [b.kids[0].text, b.attrs['aria-current'] ?? null]),
    [['Tarmac · Balanced', 'true'], ['Gravel · Balanced', null]], 'nothing kept: the first default');
  assert.equal(p.list.querySelector('.hint').text, 'Open the Setups tab to list them.', 'no save file kept in the browser');
  assert.deepEqual(p.queries, ['(max-width:1052px)'], 'narrow: the CSS\'s number (setupList.test.js)');
  p.click('Gravel · Balanced');
  assert.deepEqual(p.asked, [], 'nothing changed: nothing asked');
  const kept = JSON.parse(p.mem.get(currentKey('lancia-stratos')));
  assert.deepEqual([kept.kind, kept.key, kept.compound, kept.from], ['default', gravel.name, 'GravelSoft', PICKED_FROM]);
  assert.deepEqual(kept.values, gravel.values);
  const rec = recordFromSetups(paramsFor('Gravel'), gravel.values, 'GravelSoft');
  assert.deepEqual(p.shown, [rec]);
  assert.deepEqual(JSON.parse(p.mem.get(gearingKey('lancia-stratos'))).set, rec.set);
  assert.deepEqual(p.tiles().map(b => b.attrs['aria-current'] ?? null), [null, 'true'], 'the picked tile marked');
  assert.deepEqual(_queue().map(e => e.path), ['gearing-pick-default']);

  // a gear set changed here since (commit shared it): the next pick asks; No changes nothing
  const other = rec.set === 2 ? 1 : 2;
  const q = await onPage({ confirmAnswer: false, store: { [currentKey('lancia-stratos')]: p.mem.get(currentKey('lancia-stratos')),
    [gearingKey('lancia-stratos')]: JSON.stringify({ ...rec, set: other }) } });
  q.click('Tarmac · Balanced');
  assert.deepEqual(q.asked, ['Your changes to this setup are not saved. Switch anyway?']);
  assert.equal(JSON.parse(q.mem.get(currentKey('lancia-stratos'))).key, gravel.name, 'kept as it was');
  assert.deepEqual(q.shown, []);
});

test('on a page: a first visit hands over the marked tile\'s gearing to show, and writes and counts nothing; else nothing', async () => {
  resetTracking();
  const p = await onPage();
  assert.deepEqual(p.first, [pickedSetup(data, paramsFor, { kind: 'default', key: tarmac.name }, setupFrom({ kind: 'default', key: tarmac.name },
    { data, paramsFor, mine: null, extra: null })).record]);
  assert.deepEqual([...p.mem.keys()], [], 'nothing kept, nothing shared');
  assert.deepEqual(_queue(), []);
  const kept = JSON.stringify({ kind: 'default', key: gravel.name, values: gravel.values });
  assert.deepEqual((await onPage({ store: { [currentKey('lancia-stratos')]: kept } })).first, [], 'a setup kept');
  assert.deepEqual((await onPage({ store: { [gearingKey('lancia-stratos')]: JSON.stringify({ set: 2 }) } })).first, [], 'gearing shared');
  // a setup kept while the page loaded: marked, and no first visit
  const q = await onPage({ during: mem => mem.set(currentKey('lancia-stratos'), kept) });
  assert.deepEqual(q.tiles().map(b => b.attrs['aria-current'] ?? null), [null, 'true']);
  assert.deepEqual(q.first, []);
});

test('on a page: a kept setup the list does not have marks no tile; the kept save setups are listed in the file\'s order', async () => {
  const p = await onPage({ store: { [currentKey('lancia-stratos')]: JSON.stringify({ kind: 'save', key: '1Gone', values: {} }) } });
  assert.deepEqual(p.tiles().map(b => b.attrs['aria-current'] ?? null), [null, null]);
  // a kept default the car no longer has: the first default marked, and none of the gone one's values count as changes
  const q = await onPage({ confirmAnswer: false,
    store: { [currentKey('lancia-stratos')]: JSON.stringify({ kind: 'default', key: 'Gone', values: gravel.values }) } });
  assert.deepEqual(q.tiles().map(b => b.attrs['aria-current'] ?? null), ['true', null]);
  q.click('Gravel · Balanced');
  assert.deepEqual(q.asked, []);
  assert.equal(JSON.parse(q.mem.get(currentKey('lancia-stratos'))).key, gravel.name);
});

test('a first visit\'s gearing on the cars whose first default is not the stock gearing: the Setups tab\'s gearing comes back the same', async () => {
  const { parseHash, toHash } = await import('../js/state.js');
  const { applyToGearing, recordFromGearing } = await import('../js/gearSync.js');
  let differ = 0;
  for (const slug of readdirSync(new URL('setups-data/', ROOT)).filter(n => /^[a-z0-9-]+\.json$/.test(n) && n !== 'replay-cars.json').map(n => n.slice(0, -5))) {
    const d = JSON.parse(read(`setups-data/${slug}.json`)), car = JSON.parse(read(`data/${slug}.json`));
    const pf = surface => paramsForSurface(d.params, surface);
    const src = { kind: 'default', key: d.setups[0].name };
    const { current, record } = pickedSetup(d, pf, src, setupFrom(src, { data: d, paramsFor: pf, mine: null, extra: null }));
    const stock = parseHash('', car), shown = applyToGearing(car, stock, record);
    if (JSON.stringify(recordFromGearing(car, shown)) !== JSON.stringify(recordFromGearing(car, stock))) differ++;
    // the Setups tab opens on that default unchanged (nothing shared) and shares its gearing; back here, from the
    // page's own hash, that gearing gives the same charts
    const back = applyToGearing(car, parseHash(toHash(shown, car), car), recordFromSetups(pf(d.setups[0].surface), current.values, current.compound));
    assert.deepEqual(back, shown, slug);
  }
  assert.ok(differ >= 10, `${differ} cars whose first default is not the stock gearing`);
});

// ------------------------------------------------------------------ the page around it

const CARS = readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(new URL(`${d.name}/setups/index.html`, ROOT)))
  .map(d => d.name);

test('every car\'s Gearing calculator page holds the list beside the charts, in a page wide enough for both', () => {
  assert.equal(CARS.length, 20);
  for (const slug of CARS) {
    const html = read(`${slug}/gears/index.html`);
    assert.ok(html.includes(`<div class="wrap gears" id="app" data-car="${slug}">`), slug);
    assert.ok(html.includes(`  <div class="setgrid" id="grid">
    <aside class="setlist" id="list"></aside>
    <div class="gearmain" id="gearmain"><p class="loading">Loading…</p></div>
  </div>
</div>`), slug);
  }
  const css = read('app.css');
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  // 1180 + 250 + 26 (the page's width before, the list's column and the gap): the charts as wide as before at 1600 px
  assert.equal(rule('.wrap.gears'), 'max-width:1456px', '1456 = 1180 + 250 + 26');
  // beside the open list the charts' column is never under 720 px: up to NARROW_PX the list has a row of its own
  const pad = 2 * 28, list = 250 + 26;
  assert.ok(NARROW_PX + 1 - pad - list >= 720, String(NARROW_PX));
  assert.equal(rule('.gearmain'), 'container:gearmain / inline-size;min-width:0');
  assert.match(css, /@media \(min-width:721px\)\{\n {2}@container gearmain \(max-width:1123\.98px\)\{\n {4}\.bar\{gap:14px\}/);
});

test('app.js builds into the list\'s neighbour column and starts the list; gearList.js loads the app and run file readers only when needed', () => {
  const app = read('js/app.js');
  assert.match(app, /const column = document\.getElementById\('gearmain'\);\nconst root = column \?\? app;/);
  assert.match(app, /startGearList\(\{ slug, grid: document\.getElementById\('grid'\), list: document\.getElementById\('list'\),\n {4}show: rec => \{ if \(controls\) takeShared\(rec\); \}, first: rec => \{ firstGearing = rec; showFirst\(\); \} \}\);/);
  // a first visit's gearing: shown once the page is built (whichever of the two loads ends last), only with no gearing in
  // the address as it opened and nothing shared, the way gearing from the Setups tab is shown: shared and counted nowhere
  assert.match(app, /\nconst openedWith = location\.hash;\n/);
  assert.ok(app.indexOf('const openedWith = location.hash;') < app.indexOf('main().then(showFirst);'), 'read before main writes the hash');
  const first = app.slice(app.indexOf('\nfunction showFirst() {'), app.indexOf('\n}\n', app.indexOf('\nfunction showFirst() {')));
  assert.match(first, /if \(!firstGearing \|\| !controls\) return;/);
  assert.match(first, /if \(!openedWith && !readSharedGearing\(slug\)\) takeShared\(rec\);/);
  assert.doesNotMatch(first, /publishGearing|commit\(|track\(/);
  const list = read('js/setups/gearList.js');
  const imports = [...list.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]);
  assert.ok(!imports.some(m => /companion|runfile|telemetry/.test(m)), imports.join());
  assert.match(list, /await import\('\.\/runfile\.js'\)/);
  assert.match(list, /await import\('\.\/companion\.js'\)/);
  // nothing that connects from a click, writes the game's file or the browser's copy of it
  assert.doesNotMatch(list, /writeSave|store\.put|store\.remove|track\('setups-/);
});
