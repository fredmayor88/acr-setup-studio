// The order of "Your setups" on the Setups page (js/setups/page.js, its "order of Your setups" section): the list shows
// the order of the game's save file (task 49), and a move (a mouse drags a tile, touch and pen drag its grip, the arrow
// keys from the grip) writes it into the file through the app, as a rename does. Read as text like companionPage.test.js
// does, and the section run in a harness with stand-ins for the list's tiles and the app, as replayPage.test.js runs the
// page's functions: the page needs a browser and the app, these rules do not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as i18n from '../js/i18n.js';
import { moved } from '../js/setups/setupOrder.js';
import { carSetups, dateToTicks, listSetups, moveSetup, parseSave, serializeSave } from '../js/setups/savefile.js';

const src = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
const HEAD = '// ------------------------------------------------------------------ ';

/** A top-level function's source, from `function name(` to its closing brace at column 0. */
function body(name) {
  const m = new RegExp(`\\n(?:async )?function ${name}\\(`).exec(src);
  assert.ok(m, `function ${name} exists`);
  return src.slice(m.index, src.indexOf('\n}\n', m.index) + 2);
}
/** The page's section on the order of Your setups: from its heading to the next one. */
function section() {
  const start = src.indexOf(`${HEAD}the order of Your setups`);
  assert.ok(start > 0, 'the section exists');
  return src.slice(start, src.indexOf(HEAD, start + 10));
}

const CAR = 'LanciaStratosHF';
const T = Date.UTC(2026, 11, 1);
/** A save file of the Stratos (and another car) with these setups in this order: [name, minutes after T]. */
function saveOf(setups, other = [['Other', 7]]) {
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  const mk = car => ([name, k], i) => ({ flags: 2, marker: 255, one: 1, name, author: 'a', ticks: dateToTicks(new Date(T + k * 60000)),
    version: '0.7.0.1', car, track: 'Hafren', surfaces: ['Gravel'], weathers: [], extra: [], params: [['Wheels.FrontLeft.Toe', `0.00${i}000`]] });
  return serializeSave({ head, version: 3, cars: [{ id: CAR, setups: setups.map(mk(CAR)) }, { id: 'OtherCar', setups: other.map(mk('OtherCar')) }] });
}
// the file's order C, B, A; newest first (S.mine) is B, A, C: the list must show the file's
const FILE = [['C', 1], ['B', 3], ['A', 2]];
const keyOf = s => s.time.getTime() + s.name;
const inFile = bytes => listSetups(parseSave(bytes)).filter(s => s.car === CAR).map(s => s.name);
const TILE = 40; // each tile's height in the stand-in list, from y 100
const settle = () => new Promise(r => setImmediate(r));

/**
 * The section in a harness: the list (#list) with one tile per own setup in the order shown, 40 px each from y 100 and x 0
 * to 300; the game's file (`file`, bytes) the app writes through saveThrough; localStorage, the window's and the document's
 * listeners, animation frames and timers held here. renderList draws the tiles again in the order shown (new objects, as
 * the page's list is new each time) and goes on with a drag as the page's does. `S.mine` newest first, from the file.
 */
function harness(setups = FILE, { tall = false } = {}) {
  const stored = new Map(), win = new Map(), doc = new Map(), frames = [], timers = [], calls = [], writes = [];
  const t = { file: saveOf(setups), canEdit: true, refuse: null, hold: null, fresh: null };
  const S = { mine: [], data: { saveId: CAR }, saveFile: { fromGame: true }, saved: '', savedKind: '', comp: { gameRunning: false }, current: { kind: 'save', key: 'x', values: {} } };
  const read = () => { S.mine = carSetups(parseSave(t.file), CAR, []); };
  read();
  const listeners = map => ({
    add: (type, fn, capture) => { const k = `${type}${capture === true || capture?.capture ? ':capture' : ''}`; map.set(k, [...(map.get(k) ?? []), fn]); },
    remove: (type, fn, capture) => { const k = `${type}${capture === true || capture?.capture ? ':capture' : ''}`; map.set(k, (map.get(k) ?? []).filter(f => f !== fn)); },
  });
  const classList = () => { const set = new Set(); return { add: c => set.add(c), remove: c => set.delete(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)), contains: c => set.has(c) }; };
  const rect = (top, bottom) => ({ top, bottom, left: 0, right: 300, height: bottom - top, width: 300 });
  let tiles = [], focused = null, active = null; // the focused grip's key, and the element that has the focus (null: none)
  const page = { body: {}, elsewhere: { name: 'a box outside the list' } };
  const ul = { getBoundingClientRect: () => rect(100, 100 + TILE * tiles.length), append(x) { x.parentElement?.drop(x); x.parentElement = ul; ul.kids.add(x); }, kids: new Set(),
    drop(x) { ul.kids.delete(x); } };
  const list = { classList: classList(), scrollHeight: tall ? 2000 : 300, clientHeight: 300, scrollTop: 0,
    getBoundingClientRect: () => rect(0, 600), querySelectorAll: sel => (sel === 'li[data-key]' ? tiles : []) };
  const draw = () => {
    ul.kids = new Set();
    if (active !== page.elsewhere) { focused = null; active = null; } // the list is new: a focus in it goes with it
    const shown = api.ownInOrder();
    tiles = shown.map((s, i) => {
      const grip = { focus: () => { focused = keyOf(s); active = grip; } };
      return { dataset: { key: keyOf(s) }, classList: classList(), parentElement: ul, getBoundingClientRect: () => rect(100 + TILE * i, 100 + TILE * (i + 1)),
        querySelector: sel => (sel === '.grip' ? grip : null) };
    });
  };
  const h = (tag, attrs = {}) => ({ tag, className: attrs.class, style: {}, parentElement: null, remove() { this.parentElement?.drop(this); this.parentElement = null; } });
  const w = listeners(win), d = listeners(doc);
  const env = {
    S, h, $: sel => (sel === '#list' ? list : null), tr: i18n.tr, sentences: i18n.sentences,
    localStorage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: k => stored.delete(k) },
    renderList: () => { calls.push('renderList'); draw(); if (api.state()?.on) api.placeOrderDrag(); },
    renderAll: () => { calls.push('renderAll'); draw(); }, renderStatus: () => calls.push('renderStatus'),
    addEventListener: w.add, removeEventListener: w.remove,
    document: { addEventListener: d.add, removeEventListener: d.remove, visibilityState: 'visible', body: page.body,
      get activeElement() { return active ?? page.body; } },
    requestAnimationFrame: fn => { frames.push(fn); return frames.length; }, cancelAnimationFrame: id => { frames[id - 1] = null; },
    setTimeout: fn => { timers.push(fn); return timers.length; }, innerHeight: 600, scrollBy: (x, y) => calls.push(`scrollBy ${y}`),
    getSelection: () => ({ removeAllRanges() {} }), ICON: s => s, moved,
    // the app and the page's helpers around a write, as deleteClicked and renameInGame use them
    canEditList: () => t.canEdit, companion: { app: true }, parseSave, serializeSave, moveSetup, listSetups,
    saveThrough: async (comp, make) => {
      assert.equal(comp, env.companion);
      if (t.hold) await t.hold;
      if (t.refuse) throw t.refuse;
      const bytes = make(t.fresh ?? t.file); // throws to write nothing
      writes.push(bytes);
      t.file = bytes;
      return { bytes, etag: 'e' };
    },
    useWritten: ({ bytes }) => { calls.push('useWritten'); t.file = bytes; read(); },
    readListAgain: async () => { calls.push('readListAgain'); if (t.fresh) t.file = t.fresh; read(); draw(); },
    editFailed: async e => { if (e.code === 'game-running') S.comp.gameRunning = true; return false; },
  };
  const names = Object.keys(env);
  const api = new Function(...names, `let listEditing = false;\n${body('savedSetupIn')}\n${body('moveInGame')}\n${section()}\n` +
    'return { ownInOrder, orderPress, placeOrderDrag, gripKey, moveInGame, state: () => orderDrag, editing: () => listEditing };')(...names.map(n => env[n]));
  draw();
  const ev = (over = {}) => { const e = { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 150, clientY: 0, stopped: false, prevented: false,
    preventDefault() { e.prevented = true; }, stopPropagation() { e.stopped = true; }, ...over };
  return e; };
  // `action`: the press is on rename or delete; `ref`: on the reference checkbox; each found only by a selector that names it
  const target = ({ grip = false, action = null, ref = false } = {}) => ({ closest: sel => (sel === '.grip' ? (grip ? {} : null)
    : (action && sel.includes('.rename')) || (ref && sel.split(', ').includes('.refbox')) ? {} : null) });
  const fire = (type, e, capture = false) => { for (const fn of win.get(`${type}${capture ? ':capture' : ''}`) ?? []) fn(e); };
  return Object.assign(t, {
    S, api, stored, win, doc, calls, writes, ev, fire, list, ul, env,
    tiles: () => tiles, focused: () => focused,
    /** the player puts the focus outside the list */
    focusElsewhere: () => { focused = 'elsewhere'; active = page.elsewhere; },
    key: name => keyOf(S.mine.find(s => s.name === name)),
    /** a press on the tile at index i (its middle), by a mouse unless said */
    press: (i, over = {}, at = {}) => api.orderPress(ev({ clientY: 100 + TILE * i + TILE / 2, target: target(at), ...over }), tiles[i].dataset.key),
    move: (y, x = 150, over = {}) => fire('pointermove', ev({ clientX: x, clientY: y, ...over })),
    up: (y, x = 150) => fire('pointerup', ev({ clientX: x, clientY: y })),
    /** the list as shown, and the file's order */
    shown: () => api.ownInOrder().map(s => s.name),
    inFile: () => inFile(t.file),
    /** the list drawn again (the companion app's poll) */
    redraw: () => env.renderList(),
    /** the listeners still on the window and the document (not the click catcher, which goes at the next turn) */
    left: () => [...win.values()].flat().length + [...doc].filter(([k]) => k !== 'click:capture').flatMap(([, v]) => v).length,
    clicks: () => doc.get('click:capture') ?? [],
    fireDoc: type => { for (const fn of doc.get(type) ?? []) fn({}); },
    tick: () => { for (const fn of timers.splice(0)) fn(); },
    frame: () => { const fns = frames.splice(0).filter(Boolean); for (const fn of fns) fn(); },
    /** a drag of the tile at `from` released over the gap before tile `gap` (a gap of the number of tiles: the end) */
    drag(from, gap) {
      const y = gap === 0 ? 100 + TILE * 0.2 : 100 + TILE * (gap - 0.3);
      t.press(from);
      t.move(100 + TILE * from + TILE / 2 + 6 * (y > 100 + TILE * from ? 1 : -1));
      t.move(y);
      t.up(y);
      t.tick();
    },
  });
}

test('the list shows the order of the game\'s file, first on top, not newest first; S.mine keeps its own', () => {
  const t = harness();
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  assert.deepEqual(t.S.mine.map(s => s.name), ['B', 'A', 'C'], 'S.mine newest first');
  assert.deepEqual(t.tiles().map(x => x.dataset.key), ['C', 'B', 'A'].map(t.key));
  // renderList draws ownInOrder() in every case: app or not, a file opened by hand, one setup
  const list = body('renderList');
  assert.match(list, /const mine = ownInOrder\(\)\.map\(s => \{/);
  assert.equal(harness([['Only', 1]]).shown().join(), 'Only');
});

test('a press without movement is a click: it selects as before, nothing is moved or written and nothing is left listening', async () => {
  const t = harness();
  t.press(1);
  t.move(100 + TILE * 1.5 + 3); // under 4 px
  t.up(100 + TILE * 1.5 + 3);
  await settle();
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  assert.equal(t.writes.length, 0);
  assert.deepEqual(t.clicks(), [], 'the click goes through to the tile');
  assert.equal(t.left(), 0);
  assert.equal(t.api.state(), null);
});

test('a drop shows the new order at once and writes it into the game\'s file once, through the app; the click after it never selects', async () => {
  const t = harness();
  const before = t.file, current = t.S.current;
  t.press(0); // C
  t.move(100 + TILE * 0.5 + 6);
  assert.equal(t.api.state().on, true);
  assert.ok(t.tiles()[0].classList.contains('dragged'), 'the dragged tile dimmed');
  assert.ok(t.list.classList.contains('reordering'));
  t.move(100 + TILE * 2.7); // below A's middle: the gap after the last tile
  const line = t.api.state().line;
  assert.equal(line.parentElement, t.ul, 'a thin line in the list');
  assert.equal(line.style.top, `${TILE * 3 - 1}px`);
  t.up(100 + TILE * 2.7);
  assert.deepEqual(t.shown(), ['B', 'A', 'C'], 'on the screen at once');
  assert.equal(t.api.editing(), true, 'while it is written: listEditing');
  // the click this release makes is stopped before it reaches the tile, for this one turn only
  const [stop] = t.clicks();
  assert.ok(stop, 'a click catcher');
  const click = t.ev();
  stop(click);
  assert.ok(click.stopped && click.prevented);
  t.tick();
  assert.deepEqual(t.clicks(), []);
  await settle();
  assert.equal(t.writes.length, 1, 'one write');
  assert.deepEqual(t.inFile(), ['B', 'A', 'C'], 'the file in the new order');
  assert.equal(t.file.length, before.length, 'only the order changed');
  assert.deepEqual(listSetups(parseSave(t.file)).filter(s => s.car !== CAR).map(s => s.name), ['Other'], 'the other car untouched');
  assert.deepEqual(t.shown(), ['B', 'A', 'C'], 'the file\'s order, read back');
  assert.ok(t.calls.includes('useWritten') && t.calls.includes('renderAll'));
  assert.equal(t.api.editing(), false);
  assert.equal(t.S.saved, '', 'no message when it worked');
  assert.equal(t.S.current, current, 'the setup on screen and its unsaved changes stay');
  assert.equal(t.left(), 0);
  assert.equal(line.parentElement, null, 'the line gone');
  assert.ok(!t.list.classList.contains('reordering'));
  assert.deepEqual(t.S.mine.map(s => s.name), ['B', 'A', 'C'], 'S.mine still newest first (times 3, 2, 1)');
  // to the top, between tiles: next to the same neighbour
  t.drag(2, 0); // C, now last, to the top
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  await settle();
  assert.deepEqual(t.inFile(), ['C', 'B', 'A']);
  assert.deepEqual(t.file, before, 'moved and moved back: the file as it was');
  // a drop on its own place writes nothing
  t.drag(1, 1);
  t.drag(1, 2);
  await settle();
  assert.equal(t.writes.length, 2);
  // nothing is kept in the browser
  assert.equal(t.stored.size, 0);
});

test('the game running: the message where a delete\'s goes, the file\'s order back, nothing written', async () => {
  const t = harness();
  t.refuse = Object.assign(new Error('refused'), { code: 'game-running' });
  t.drag(0, 3);
  assert.deepEqual(t.shown(), ['B', 'A', 'C'], 'shown at once');
  await settle();
  assert.deepEqual(t.shown(), ['C', 'B', 'A'], 'back to the file\'s order');
  assert.deepEqual(t.tiles().map(x => x.dataset.key), ['C', 'B', 'A'].map(t.key), 'and drawn so');
  assert.equal(t.writes.length, 0);
  assert.equal(t.S.saved, 'Not moved: the game is running. Close the game, then move it again.');
  assert.equal(t.S.savedKind, 'bad');
  assert.ok(t.S.comp.gameRunning);
  assert.ok(t.calls.includes('renderStatus'));
  assert.equal(t.api.editing(), false);
  // another refusal: its reason
  t.refuse = Object.assign(new Error('x'), { code: 'denied', reason: 'the file is read-only' });
  t.drag(0, 3);
  await settle();
  assert.equal(t.S.saved, 'Not moved: the file is read-only');
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  // the two messages in the six languages, as the "Not renamed" texts
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'zh']) {
    const L = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8'));
    for (const k of ['Not moved: the game is running.', 'Close the game, then move it again.', 'Not moved: {0}']) assert.ok(L[k], `${lang}: ${k}`);
    assert.ok(L['Not moved: {0}'].includes('{0}'));
  }
});

test('the moved setup or its neighbour gone from the file meanwhile: nothing written, the list read again', async () => {
  // the moved one gone (deleted in the game)
  const t = harness();
  t.fresh = saveOf([['B', 3], ['A', 2]]);
  t.drag(0, 3); // C to the bottom
  await settle();
  assert.equal(t.writes.length, 0);
  assert.ok(t.calls.includes('readListAgain'));
  assert.deepEqual(t.shown(), ['B', 'A']);
  // the neighbour gone: C was to go after A, and A is gone
  const u = harness();
  u.fresh = saveOf([['C', 1], ['B', 3]]);
  u.drag(0, 3);
  await settle();
  assert.equal(u.writes.length, 0);
  assert.ok(u.calls.includes('readListAgain'));
  assert.deepEqual(u.shown(), ['C', 'B']);
  assert.equal(u.api.editing(), false);
});

test('task 49: the file already in the wanted order, or the neighbour the setup itself: nothing written, the list read again', async () => {
  // the game wrote C to the bottom meanwhile, and the player moves C to the bottom
  const t = harness();
  t.fresh = saveOf([['B', 3], ['A', 2], ['C', 1]]);
  t.drag(0, 3);
  await settle();
  assert.equal(t.writes.length, 0, 'no write, so no backup of an unchanged file');
  assert.ok(t.calls.includes('readListAgain'));
  assert.deepEqual(t.shown(), ['B', 'A', 'C']);
  assert.equal(t.api.editing(), false);
  // two setups of the same time and name next to each other: the neighbour found is the setup itself
  const u = harness([['A', 2], ['A', 2], ['B', 3]]);
  u.drag(1, 0);
  await settle();
  assert.equal(u.writes.length, 0);
  assert.deepEqual(u.inFile(), ['A', 'A', 'B']);
});

test('task 49: after the write the grip gets the focus back only from nowhere, not from where the player put it meanwhile', async () => {
  const t = harness();
  let go;
  t.hold = new Promise(r => { go = r; });
  t.api.gripKey(t.ev({ key: 'ArrowUp' }), t.key('B'));
  assert.equal(t.focused(), t.key('B'));
  t.focusElsewhere(); // the player clicks elsewhere during the write
  t.hold = null;
  go();
  await settle();
  assert.deepEqual(t.inFile(), ['B', 'C', 'A'], 'written');
  assert.equal(t.focused(), 'elsewhere', 'the focus stays where the player put it');
  // left alone, the redraw takes it away and it comes back to the grip (also when the write fails)
  t.api.gripKey(t.ev({ key: 'ArrowDown' }), t.key('B'));
  await settle();
  assert.equal(t.focused(), t.key('B'));
  t.refuse = Object.assign(new Error('refused'), { code: 'game-running' });
  t.api.gripKey(t.ev({ key: 'ArrowDown' }), t.key('B'));
  await settle();
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  assert.equal(t.focused(), t.key('B'));
});

test('a setup added to the file meanwhile: the moved one goes next to the same neighbour as on the screen', async () => {
  const t = harness();
  t.fresh = saveOf([['C', 1], ['B', 3], ['A', 2], ['D', 9]]);
  t.drag(0, 3); // C below A, as the player saw it
  await settle();
  assert.equal(t.writes.length, 1);
  assert.deepEqual(t.inFile(), ['B', 'A', 'C', 'D']);
  const u = harness();
  u.fresh = saveOf([['D', 9], ['C', 1], ['B', 3], ['A', 2]]);
  u.drag(2, 0); // A to the top: just above C
  await settle();
  assert.deepEqual(u.inFile(), ['D', 'A', 'C', 'B']);
});

test('without the app, or with a file opened by hand, no grip and no move; nothing written', async () => {
  const list = body('renderList');
  assert.match(list, /const ordered = editable && S\.mine\.length > 1;/);
  assert.match(list, /const editable = canEditList\(\);/);
  // the grip first, then rename and delete, all three only while the page can write the game's file
  assert.match(list, /\[ordered && gripButton\(s\.name, key\), \.\.\.\(editable \? \[rowAction\('rename'[\s\S]*rowAction\('delete'[\s\S]*\] : \[\]\)\]/);
  assert.match(list, /key, onpointerdown: key === null \? null : e => orderPress\(e, key\)/);
  // the tile (setupList.js) puts both on its <li>
  assert.match(readFileSync(new URL('../js/setups/setupList.js', import.meta.url), 'utf8'), /h\('li', \{ class: [^\n]*, 'data-key': key, onpointerdown \}/);
  assert.match(list, /key: ordered \? key : null/);
  assert.match(src, /const canEditList = \(\) => COMPANION && S\.comp\.state === 'connected' && Boolean\(S\.saveFile\?\.fromGame\);/);
  // the app gone between the press and the release, or the keys: nothing written
  const t = harness();
  t.press(0);
  t.move(100 + TILE * 2.7);
  t.canEdit = false;
  t.up(100 + TILE * 2.7);
  t.api.gripKey(t.ev({ key: 'ArrowDown' }), t.key('C'));
  await settle();
  assert.equal(t.writes.length, 0);
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
});

test('the arrow keys on a grip: one write for each move, the focus kept on its grip; a key during a write is not taken', async () => {
  const t = harness();
  const key = k => { const e = t.ev({ key: k }); t.api.gripKey(e, t.key('B')); return e; };
  const up = key('ArrowUp');
  assert.ok(up.prevented && up.stopped, 'not the replay\'s or the 3D view\'s');
  assert.deepEqual(t.shown(), ['B', 'C', 'A']);
  assert.equal(t.focused(), t.key('B'), 'the focus on its grip at once');
  await settle();
  assert.deepEqual(t.inFile(), ['B', 'C', 'A']);
  assert.equal(t.writes.length, 1);
  assert.equal(t.focused(), t.key('B'), 'and after the list read back');
  assert.ok(key('ArrowUp').stopped, 'at the top: nothing moves, the key still stops');
  await settle();
  assert.equal(t.writes.length, 1);
  // during a write: not taken
  let go;
  t.hold = new Promise(r => { go = r; });
  key('ArrowDown');
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  const busy = key('ArrowDown');
  assert.ok(busy.stopped, 'still stopped');
  assert.deepEqual(t.shown(), ['C', 'B', 'A'], 'not moved again');
  t.press(0);
  assert.equal(t.api.state(), null, 'no drag either');
  t.hold = null;
  go();
  await settle();
  assert.equal(t.writes.length, 2);
  assert.deepEqual(t.inFile(), ['C', 'B', 'A']);
  key('ArrowDown');
  await settle();
  assert.deepEqual(t.inFile(), ['C', 'A', 'B']);
  assert.equal(t.writes.length, 3);
  const left = key('ArrowLeft');
  assert.ok(!left.stopped && !left.prevented);
  const shifted = t.ev({ key: 'ArrowUp', shiftKey: true });
  t.api.gripKey(shifted, t.key('B'));
  assert.ok(!shifted.stopped);
  await settle();
  assert.equal(t.writes.length, 3);
});

test('Escape, a cancelled pointer or a release outside the list\'s column: the order as it was, nothing written', async () => {
  const t = harness();
  t.press(0);
  t.move(100 + TILE * 2.7);
  const esc = t.ev({ key: 'Escape' });
  t.fire('keydown', esc, true);
  assert.ok(esc.stopped && esc.prevented, 'the page\'s own keys do not get it');
  assert.equal(t.api.state().line.parentElement, null);
  assert.ok(!t.tiles()[0].classList.contains('dragged'));
  t.move(100 + TILE * 1.7);
  assert.equal(t.api.state().on, false, 'no new drag after Escape');
  t.up(100 + TILE * 2.7);
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  assert.equal(t.clicks().length, 1, 'the release after Escape selects nothing either');
  t.tick();
  assert.equal(t.left(), 0);
  // another key during a drag is not ours
  t.press(0);
  t.move(100 + TILE * 2.7);
  const other = t.ev({ key: 'ArrowLeft' });
  t.fire('keydown', other, true);
  assert.ok(!other.stopped);
  t.fire('pointercancel', t.ev());
  assert.equal(t.left(), 0);
  assert.equal(t.api.state(), null);
  // released beside the list
  t.press(0);
  t.move(100 + TILE * 2.7);
  t.up(100 + TILE * 2.7, 320);
  t.tick();
  assert.equal(t.left(), 0);
  await settle();
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  assert.equal(t.writes.length, 0);
});

test('touch and pen drag by the grip only, so a finger still scrolls the list; rename and delete are never a handle', async () => {
  const t = harness();
  t.press(0, { pointerType: 'touch' });
  assert.equal(t.api.state(), null, 'a finger on the tile scrolls');
  t.press(0, { pointerType: 'pen' });
  assert.equal(t.api.state(), null);
  t.press(0, {}, { action: 'rename' });
  assert.equal(t.api.state(), null, 'the mouse on rename or delete');
  t.press(0, {}, { ref: true });
  assert.equal(t.api.state(), null, 'the mouse on the reference checkbox');
  t.press(0, {}, {});
  assert.ok(t.api.state(), 'the mouse elsewhere on the tile');
  t.up(100 + TILE / 2);
  t.tick();
  t.press(0, { button: 2 });
  assert.equal(t.api.state(), null, 'the right button');
  t.press(0, { pointerType: 'touch' }, { grip: true });
  assert.ok(t.api.state());
  t.move(100 + TILE * 1.7);
  t.up(100 + TILE * 1.7);
  t.tick();
  assert.equal(t.left(), 0);
  await settle();
  assert.deepEqual(t.inFile(), ['B', 'C', 'A']);
});

test('a list drawn again during a drag: the drag goes on with the new tiles, or ends with no change when its setup is gone', async () => {
  const t = harness();
  t.press(0);
  t.move(100 + TILE * 1.2);
  t.redraw(); // the companion app's poll: the list drawn again, the same setups
  assert.ok(t.tiles()[0].classList.contains('dragged'), 'the new tile of the dragged setup dimmed');
  assert.equal(t.api.state().line.parentElement, t.ul);
  t.up(100 + TILE * 1.7);
  t.tick();
  assert.equal(t.left(), 0);
  await settle();
  assert.deepEqual(t.inFile(), ['B', 'C', 'A']);
  // the dragged setup deleted meanwhile
  t.press(0); // B
  t.move(100 + TILE * 2.7);
  t.S.mine = t.S.mine.filter(s => s.name !== 'B');
  t.redraw();
  assert.equal(t.api.state().on, false);
  assert.equal(t.api.state().line?.parentElement ?? null, null);
  t.up(100 + TILE * 2.7);
  t.tick();
  assert.equal(t.left(), 0);
  assert.equal(t.api.state(), null);
  await settle();
  assert.equal(t.writes.length, 1);
});

test('near the bottom of what scrolls the drag scrolls it: the page, or the list\'s own box when it scrolls', () => {
  const page = harness();
  page.press(0);
  page.move(595);
  page.frame();
  assert.ok(page.calls.some(c => /^scrollBy [1-9]/.test(c)), page.calls.join());
  page.fire('pointercancel', page.ev());
  page.frame();
  assert.equal(page.left(), 0);
  const box = harness(undefined, { tall: true });
  box.press(0);
  box.move(5);
  box.frame();
  assert.ok(box.list.scrollTop < 0, 'the list box scrolls up');
  assert.ok(!box.calls.some(c => c.startsWith('scrollBy')), 'not the page');
  box.fire('pointercancel', box.ev());
});

test('a move writes the game\'s file the way a rename does; nothing in localStorage; only the list uses the shown order', () => {
  const sec = section();
  const move = body('moveInGame');
  assert.match(move, /listEditing = true;/);
  assert.match(move, /await saveThrough\(companion, fresh => \{\s*const base = parseSave\(fresh\);\s*const setup = savedSetupIn\(base, key\), near = savedSetupIn\(base, place\.after \?\? place\.before\);/);
  assert.match(move, /const next = moveSetup\(base, setup, place\.after \? \{ after: near \} : \{ before: near \}\);[^\n]*\n[^\n]*throw same;[^\n]*\n\s*const bytes = serializeSave\(next\);/);
  assert.match(move, /parseSave\(bytes\); \/\/ never hand over/);
  assert.match(move, /useWritten\(written\);/);
  assert.match(move, /finally \{\s*listEditing = false;/);
  assert.doesNotMatch(sec, /localStorage|addSetup|removeSetup|renameSetup|S\.mine\s*=|S\.mine\.(sort|reverse|splice|push)/);
  // the code that relies on S.mine's own order keeps it
  for (const name of ['listForRun', 'showSaved']) assert.doesNotMatch(body(name), /ownInOrder/, name);
  assert.doesNotMatch(src.replace(sec, '').replace(body('renderList'), '').replace(move, ''), /ownInOrder|movedOrder/);
  // a move sits with delete and rename in the companion section, where the companion's own code is
  assert.ok(src.indexOf('async function moveInGame(') > src.indexOf('async function renameInGame('));
});

test('the grip: its title and label, six dots; among the tile\'s small buttons left of the pencil; the name keeps clear', () => {
  const grip = body('gripButton');
  assert.match(grip, /class: 'rowact grip', title: tr\('Drag to change the order'\), 'aria-label': tr\('Change the order of \{0\}: up and down arrow keys', name\)/);
  assert.match(grip, /html: GRIP_ICON, onkeydown: e => gripKey\(e, key\)/);
  assert.match(src, /\nconst GRIP_ICON = ICON\('<path [^']*d="M6 3\.5h0M10 3\.5h0M6 8h0M10 8h0M6 12\.5h0M10 12\.5h0"\/>'\);/);
  assert.match(body('renderList'), /if \(orderDrag\?\.on\) placeOrderDrag\(\);/);
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  const px = sel => Number(/right:(\d+)px/.exec(rule(sel))[1]);
  assert.equal(px('.setlist li .rowact.grip'), px('.setlist li .rowact.rename') + 22, '2 px left of the pencil');
  assert.match(rule('.setlist li .rowact.grip'), /touch-action:none/);
  assert.match(rule('.setlist li .rowact.grip'), /cursor:grab/);
  const pad = sel => Number(/^padding-right:(\d+)px$/.exec(rule(sel))[1]);
  assert.equal(pad('.setlist li.editable .t'), 72);
  assert.ok(pad('.setlist li.ordered .t') >= px('.setlist li .rowact.grip') + 20 + 2);
  assert.ok(!css.includes('.setlist li.editable .rowact.grip'), 'one place: the grip is always beside rename and delete');
  assert.match(rule('.setlist li .rowact.grip:hover,.setlist li .rowact.grip:focus-visible'), /^color:var\(--accent-text\);border-color:transparent;opacity:1$/);
  assert.match(rule('.setlist li.dragged'), /opacity:/);
  assert.match(rule('.setlist .dropline'), /background:var\(--accent\)/);
  assert.match(rule('.setlist.reordering,.setlist.reordering *'), /user-select:none/);
});

// ---- task 45 fix round 1: a drag whose release never reaches the page ends with no change

/** A drag of C (the top tile) to below A, not released: the line shown, the tile dimmed. */
function dragging(t) {
  t.press(0);
  t.move(100 + TILE * 2.7);
  assert.equal(t.api.state().on, true);
}
/** Nothing of a drag left, the order as it was, nothing written, and a drag after it works as before. */
async function endedWithNoChange(t, what) {
  assert.equal(t.api.state(), null, `${what}: no drag`);
  assert.equal(t.left(), 0, `${what}: no listener left`);
  assert.ok(!t.list.classList.contains('reordering'), what);
  assert.ok(t.tiles().every(x => !x.classList.contains('dragged')), what);
  await settle();
  assert.deepEqual(t.shown(), ['C', 'B', 'A'], what);
  assert.equal(t.writes.length, 0, what);
  t.drag(2, 0); // A to the top
  await settle();
  assert.deepEqual(t.inFile(), ['A', 'C', 'B'], `${what}: the next drag works`);
  assert.equal(t.left(), 0);
}

test('fix round 1: the window losing the focus (Alt+Tab) during a drag ends it with no change', async () => {
  const t = harness();
  dragging(t);
  t.fire('blur', t.ev());
  await endedWithNoChange(t, 'blur');
  // the move after it, with no button held, drags nothing
  const u = harness();
  dragging(u);
  u.fire('blur', u.ev());
  u.move(100 + TILE * 1.2, 150, { buttons: 0 });
  assert.equal(u.api.state(), null);
});

test('fix round 1: the page hidden during a drag ends it with no change; shown again, nothing', async () => {
  const t = harness();
  dragging(t);
  t.fireDoc('visibilitychange'); // still visible: goes on
  assert.equal(t.api.state().on, true);
  t.env.document.visibilityState = 'hidden';
  t.fireDoc('visibilitychange');
  t.env.document.visibilityState = 'visible';
  await endedWithNoChange(t, 'hidden');
});

test('fix round 1: a move of the drag\'s pointer with no button held ends the drag with no change, also after Escape', async () => {
  const t = harness();
  dragging(t);
  t.move(100 + TILE * 1.2, 150, { buttons: 1 }); // held: goes on
  assert.equal(t.api.state().on, true);
  t.move(100 + TILE * 1.2, 150, { buttons: 0 });
  await endedWithNoChange(t, 'released elsewhere');
  // after Escape the drag waited for a release that may never come
  const u = harness();
  dragging(u);
  u.fire('keydown', u.ev({ key: 'Escape' }), true);
  u.move(100 + TILE * 1.2, 150, { buttons: 0 });
  await endedWithNoChange(u, 'Escape, then released elsewhere');
  // another pointer's move does not end it
  const v = harness();
  dragging(v);
  v.fire('pointermove', v.ev({ pointerId: 7, buttons: 0, clientY: 100 }));
  assert.equal(v.api.state().on, true);
  // a press that has not become a drag yet ends the same way (the release went elsewhere): no click catcher
  const w = harness();
  w.press(1);
  w.move(100 + TILE * 1.5, 150, { buttons: 0 });
  assert.equal(w.api.state(), null);
  assert.equal(w.left(), 0);
  assert.deepEqual(w.clicks(), []);
});

test('fix round 1: a new press while a drag is left over ends that one with no change, then starts its own', async () => {
  const t = harness();
  dragging(t);
  const old = t.api.state();
  t.press(1); // B, by a mouse whose release never came
  assert.notEqual(t.api.state(), old);
  assert.equal(t.api.state().key, t.tiles()[1].dataset.key);
  assert.equal(old.line.parentElement, null, 'the old drag\'s line gone');
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  t.up(100 + TILE * 1.5); // the new press without movement: a click, as always
  assert.equal(t.api.state(), null);
  assert.deepEqual(t.clicks(), [], 'its click goes through to the tile');
  await endedWithNoChange(t, 'a new press');
  // after Escape too
  const u = harness();
  dragging(u);
  u.fire('keydown', u.ev({ key: 'Escape' }), true);
  u.drag(2, 0);
  await settle();
  assert.deepEqual(u.inFile(), ['A', 'C', 'B']);
  assert.equal(u.left(), 0);
});
