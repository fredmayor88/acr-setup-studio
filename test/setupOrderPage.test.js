// The order of "Your setups" on the Setups page (js/setups/page.js, its "order of Your setups" section, with
// js/setups/setupOrder.js): a mouse drags a tile, touch and pen drag its grip, the arrow keys move it from the grip. Read
// as text like companionPage.test.js does, and the section run in a harness with stand-ins for the list's tiles, as
// replayPage.test.js runs the page's functions: the page needs a browser, these rules do not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as order from '../js/setups/setupOrder.js';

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

const T = Date.UTC(2026, 11, 1);
const own = (name, k) => ({ name, time: new Date(T + k * 60000), surface: 'Tarmac', track: '', version: '0.7.0' });
const keyOf = s => s.time.getTime() + s.name;
const TILE = 40; // each tile's height in the stand-in list, from y 100

/**
 * The section in a harness: the list (#list) with one tile per own setup in the order shown, 40 px each from y 100 and x 0
 * to 300; localStorage, the window's and the document's listeners, animation frames and timers held here. renderList draws
 * the tiles again in the kept order (new objects, as the page's list is new each time) and goes on with a drag as the
 * page's does. `S.mine` newest first.
 */
function harness(mine = [own('C', 3), own('B', 2), own('A', 1)], { tall = false } = {}) {
  const stored = new Map(), win = new Map(), doc = new Map(), frames = [], timers = [], calls = [];
  const S = { mine, saveFile: { bytes: new Uint8Array([1, 2, 3, 4]), fromGame: true } };
  const listeners = map => ({
    add: (type, fn, capture) => { const k = `${type}${capture === true || capture?.capture ? ':capture' : ''}`; map.set(k, [...(map.get(k) ?? []), fn]); },
    remove: (type, fn, capture) => { const k = `${type}${capture === true || capture?.capture ? ':capture' : ''}`; map.set(k, (map.get(k) ?? []).filter(f => f !== fn)); },
  });
  const classList = () => { const set = new Set(); return { add: c => set.add(c), remove: c => set.delete(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)), contains: c => set.has(c) }; };
  const rect = (top, bottom) => ({ top, bottom, left: 0, right: 300, height: bottom - top, width: 300 });
  let tiles = [], focused = null;
  const ul = { getBoundingClientRect: () => rect(100, 100 + TILE * tiles.length), append(x) { x.parentElement?.drop(x); x.parentElement = ul; ul.kids.add(x); }, kids: new Set(),
    drop(x) { ul.kids.delete(x); } };
  const list = { classList: classList(), scrollHeight: tall ? 2000 : 300, clientHeight: 300, scrollTop: 0,
    getBoundingClientRect: () => rect(0, 600), querySelectorAll: sel => (sel === 'li[data-key]' ? tiles : []) };
  const draw = () => {
    ul.kids = new Set();
    const shown = api.ownInOrder();
    tiles = shown.map((s, i) => {
      const grip = { focus: () => { focused = keyOf(s); } };
      return { dataset: { key: keyOf(s) }, classList: classList(), parentElement: ul, getBoundingClientRect: () => rect(100 + TILE * i, 100 + TILE * (i + 1)),
        querySelector: sel => (sel === '.grip' ? grip : null) };
    });
  };
  const h = (tag, attrs = {}) => ({ tag, className: attrs.class, style: {}, parentElement: null, remove() { this.parentElement?.drop(this); this.parentElement = null; } });
  const w = listeners(win), d = listeners(doc);
  const env = {
    S, h, $: sel => (sel === '#list' ? list : null), slug: 'lancia-stratos',
    localStorage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: k => stored.delete(k) },
    renderList: () => { calls.push('renderList'); draw(); if (api.state()?.on) api.placeOrderDrag(); },
    addEventListener: w.add, removeEventListener: w.remove,
    document: { addEventListener: d.add, removeEventListener: d.remove, visibilityState: 'visible' },
    requestAnimationFrame: fn => { frames.push(fn); return frames.length; }, cancelAnimationFrame: id => { frames[id - 1] = null; },
    setTimeout: fn => { timers.push(fn); return timers.length; }, innerHeight: 600, scrollBy: (x, y) => calls.push(`scrollBy ${y}`),
    getSelection: () => ({ removeAllRanges() {} }),
    ICON: s => s, ORDER_KEY: order.ORDER_KEY, inOrder: order.inOrder, moved: order.moved, readOrder: order.readOrder, writeOrder: order.writeOrder,
  };
  const names = Object.keys(env);
  const api = new Function(...names, `${section()}\nreturn { ownInOrder, keepOrder, orderPress, placeOrderDrag, gripKey, state: () => orderDrag, ORDER_STORE };`)(...names.map(n => env[n]));
  draw();
  const ev = (over = {}) => { const e = { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 150, clientY: 0, stopped: false, prevented: false,
    preventDefault() { e.prevented = true; }, stopPropagation() { e.stopPropagation = true; e.stopped = true; }, ...over };
  return e; };
  const target = ({ grip = false, action = null } = {}) => ({ closest: sel => (sel === '.grip' ? (grip ? {} : null) : sel.includes('.rename') ? (action ? {} : null) : null) });
  const fire = (type, e, capture = false) => { for (const fn of win.get(`${type}${capture ? ':capture' : ''}`) ?? []) fn(e); };
  return {
    S, api, stored, win, doc, calls, ev, fire, list, ul,
    tiles: () => tiles, focused: () => focused,
    /** a press on the tile at index i (its middle), by a mouse unless said */
    press: (i, over = {}, at = {}) => api.orderPress(ev({ clientY: 100 + TILE * i + TILE / 2, target: target(at), ...over }), tiles[i].dataset.key),
    move: (y, x = 150, over = {}) => fire('pointermove', ev({ clientX: x, clientY: y, ...over })),
    up: (y, x = 150) => fire('pointerup', ev({ clientX: x, clientY: y })),
    shown: () => api.ownInOrder().map(s => s.name),
    /** the listeners still on the window, and the document's click listeners */
    left: () => [...win.values()].flat().length + [...doc].filter(([k]) => k !== 'click:capture').flatMap(([, v]) => v).length,
    /** the document's listeners of a type, called */
    fireDoc: type => { for (const fn of doc.get(type) ?? []) fn({}); },
    env,
    clicks: () => doc.get('click:capture') ?? [],
    tick: () => { for (const fn of timers.splice(0)) fn(); },
    frame: () => { const fns = frames.splice(0).filter(Boolean); for (const fn of fns) fn(); },
  };
}

test('a press without movement is a click: it selects as before, nothing is moved and nothing is left listening', () => {
  const t = harness();
  t.press(1);
  t.move(100 + TILE * 1.5 + 3); // under 4 px
  t.up(100 + TILE * 1.5 + 3);
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  assert.equal(t.stored.size, 0, 'no order kept');
  assert.deepEqual(t.clicks(), [], 'the click goes through to the tile');
  assert.equal(t.left(), 0);
  assert.equal(t.api.state(), null);
});

test('a drag moves the setup where the line shows, keeps the order, and the click after it never selects', () => {
  const t = harness();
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
  assert.deepEqual(t.shown(), ['B', 'A', 'C']);
  assert.deepEqual(order.readOrder(t.stored.get(t.api.ORDER_STORE)).map(e => e.name), ['B', 'A', 'C']);
  assert.equal(t.api.ORDER_STORE, 'acr-setup-studio-setorder:lancia-stratos');
  // the click this release makes is stopped before it reaches the tile, for this one turn only
  const [stop] = t.clicks();
  assert.ok(stop, 'a click catcher');
  const click = t.ev();
  stop(click);
  assert.ok(click.stopped && click.prevented);
  t.tick();
  assert.deepEqual(t.clicks(), []);
  assert.equal(t.left(), 0);
  assert.equal(line.parentElement, null, 'the line gone');
  assert.ok(!t.list.classList.contains('reordering'));
  // S.mine keeps its own order, newest first
  assert.deepEqual(t.S.mine.map(s => s.name), ['C', 'B', 'A']);
  // to the top, between tiles
  t.press(2); // C, now last
  t.move(100 + TILE * 2.5 - 10);
  t.move(100 + TILE * 0.2);
  assert.equal(t.api.state().line.style.top, `${-1}px`);
  t.up(100 + TILE * 0.2);
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  t.tick();
});

test('Escape, a cancelled pointer or a release outside the list\'s column leave the order as it was', () => {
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
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  // released beside the list
  t.press(0);
  t.move(100 + TILE * 2.7);
  t.up(100 + TILE * 2.7, 320);
  assert.deepEqual(t.shown(), ['C', 'B', 'A']);
  t.tick();
  assert.equal(t.left(), 0);
  assert.equal(t.stored.size, 0);
});

test('touch and pen drag by the grip only, so a finger still scrolls the list; rename and delete are never a handle', () => {
  const t = harness();
  t.press(0, { pointerType: 'touch' });
  assert.equal(t.api.state(), null, 'a finger on the tile scrolls');
  t.press(0, { pointerType: 'pen' });
  assert.equal(t.api.state(), null);
  t.press(0, {}, { action: 'rename' });
  assert.equal(t.api.state(), null, 'the mouse on rename or delete');
  t.press(0, { button: 2 });
  assert.equal(t.api.state(), null, 'the right button');
  t.press(0, { pointerType: 'touch' }, { grip: true });
  assert.ok(t.api.state());
  t.move(100 + TILE * 1.7);
  t.up(100 + TILE * 1.7);
  assert.deepEqual(t.shown(), ['B', 'C', 'A']);
  t.tick();
  assert.equal(t.left(), 0);
});

test('a list drawn again during a drag: the drag goes on with the new tiles, or ends with no change when its setup is gone', () => {
  const t = harness();
  t.press(0);
  t.move(100 + TILE * 1.2);
  t.api.keepOrder(t.api.ownInOrder()); // the companion app's poll: the list drawn again, the same setups
  assert.ok(t.tiles()[0].classList.contains('dragged'), 'the new tile of the dragged setup dimmed');
  assert.equal(t.api.state().line.parentElement, t.ul);
  t.up(100 + TILE * 1.7);
  assert.deepEqual(t.shown(), ['B', 'C', 'A']);
  t.tick();
  assert.equal(t.left(), 0);
  // the dragged setup deleted meanwhile
  t.press(0); // B
  t.move(100 + TILE * 2.7);
  t.S.mine = t.S.mine.filter(s => s.name !== 'B');
  t.api.keepOrder(t.api.ownInOrder());
  assert.equal(t.api.state().on, false);
  assert.equal(t.api.state().line?.parentElement ?? null, null);
  t.up(100 + TILE * 2.7);
  assert.deepEqual(t.shown(), ['C', 'A']);
  t.tick();
  assert.equal(t.left(), 0);
  assert.equal(t.api.state(), null);
});

test('near the bottom of what scrolls the drag scrolls it: the page, or the list\'s own box when it scrolls', () => {
  const page = harness();
  page.press(0);
  page.move(595);
  page.frame();
  assert.ok(page.calls.some(c => /^scrollBy [1-9]/.test(c)), page.calls.join());
  page.up(595);
  page.tick();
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

test('the arrow keys on a grip move the setup one place, keep the focus on its grip, and stop there', () => {
  const t = harness();
  const key = k => { const e = t.ev({ key: k }); t.api.gripKey(e, keyOf(t.S.mine[1])); return e; }; // B
  const up = key('ArrowUp');
  assert.ok(up.prevented && up.stopped, 'not the replay\'s or the 3D view\'s');
  assert.deepEqual(t.shown(), ['B', 'C', 'A']);
  assert.equal(t.focused(), keyOf(t.S.mine[1]));
  assert.ok(key('ArrowUp').stopped, 'at the top: nothing moves, the key still stops');
  assert.deepEqual(t.shown(), ['B', 'C', 'A']);
  key('ArrowDown');
  key('ArrowDown');
  assert.deepEqual(t.shown(), ['C', 'A', 'B']);
  const left = key('ArrowLeft');
  assert.ok(!left.stopped && !left.prevented);
  const shifted = t.ev({ key: 'ArrowUp', shiftKey: true });
  t.api.gripKey(shifted, keyOf(t.S.mine[1]));
  assert.ok(!shifted.stopped);
  assert.deepEqual(t.shown(), ['C', 'A', 'B']);
});

test('the order never touches the game\'s file or the app: the save file\'s bytes stay, S.mine keeps its order, and only the list uses it', () => {
  const t = harness();
  const bytes = [...t.S.saveFile.bytes];
  t.press(0);
  t.move(100 + TILE * 2.7);
  t.up(100 + TILE * 2.7);
  t.api.gripKey(t.ev({ key: 'ArrowDown' }), keyOf(t.S.mine[1]));
  assert.deepEqual([...t.S.saveFile.bytes], bytes);
  const sec = section();
  assert.doesNotMatch(sec, /companion\b|saveThrough|serializeSave|writeSave|addSetup|removeSetup|renameSetup|S\.saveFile|S\.mine\s*=|S\.mine\.(sort|reverse|splice|push)/);
  // only renderList shows the kept order; the code that relies on S.mine's own order keeps it
  assert.deepEqual([...src.matchAll(/ownInOrder\(\)/g)].length >= 1, true);
  for (const name of ['listForRun', 'showSaved']) assert.doesNotMatch(body(name), /ownInOrder|inOrder\(/, name);
  assert.doesNotMatch(src.replace(sec, '').replace(body('renderList'), ''), /ownInOrder|inOrder\(/);
});

test('renderList: the grip with two or more own setups (with or without the app), left of rename and delete; the drag on the tile', () => {
  const list = body('renderList');
  assert.match(list, /const ordered = S\.mine\.length > 1;/);
  assert.match(list, /\(ordered \? ownInOrder\(\) : S\.mine\)\.map\(s => \{/);
  // the grip first, then rename and delete while the page can write the game's file
  assert.match(list, /\[ordered && gripButton\(s\.name, key\), \.\.\.\(editable \? \[rowAction\('rename'[\s\S]*rowAction\('delete'[\s\S]*\] : \[\]\)\]/);
  assert.match(list, /h\('ul', \{ class: 'mine' \}, \.\.\.mine\)/);
  assert.match(list, /'data-key': key, onpointerdown: key === null \? null : e => orderPress\(e, key\)/);
  assert.match(list, /if \(orderDrag\?\.on\) placeOrderDrag\(\);/);
  const grip = body('gripButton');
  assert.match(grip, /class: 'rowact grip', title: tr\('Drag to change the order'\), 'aria-label': tr\('Change the order of \{0\}: up and down arrow keys', name\)/);
  assert.match(grip, /html: GRIP_ICON, onkeydown: e => gripKey\(e, key\)/);
  // six dots, drawn like the pencil
  assert.match(src, /\nconst GRIP_ICON = ICON\('<path [^']*d="M6 3\.5h0M10 3\.5h0M6 8h0M10 8h0M6 12\.5h0M10 12\.5h0"\/>'\);/);
});

test('the grip\'s look: among the tile\'s small buttons, at the right edge without rename and delete; the name keeps clear of every icon', () => {
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  const px = sel => Number(/right:(\d+)px/.exec(rule(sel))[1]);
  assert.equal(px('.setlist li .rowact.grip'), 5, 'at the right edge alone');
  assert.equal(px('.setlist li.editable .rowact.grip'), px('.setlist li .rowact.rename') + 22, '2 px left of the pencil');
  assert.match(rule('.setlist li .rowact.grip'), /touch-action:none/);
  assert.match(rule('.setlist li .rowact.grip'), /cursor:grab/);
  // the name line: as clear of the icons as today (2 px from the leftmost one)
  const pad = sel => Number(/^padding-right:(\d+)px$/.exec(rule(sel))[1]);
  assert.equal(pad('.setlist li.editable .t'), 50);
  assert.ok(pad('.setlist li.ordered .t') >= px('.setlist li .rowact.grip') + 20 + 2);
  assert.ok(pad('.setlist li.ordered.editable .t') >= px('.setlist li.editable .rowact.grip') + 20 + 2);
  assert.match(css, /\n\.setlist li\.ordered\{position:relative\}/);
  // shown as the other two: dim at rest, stronger over the tile, full on its own hover and focus
  assert.match(rule('.setlist li .rowact.grip:hover,.setlist li .rowact.grip:focus-visible'), /^color:var\(--accent-text\);border-color:transparent;opacity:1$/);
  // the drag: the tile dimmed, an accent line, no text selected
  assert.match(rule('.setlist li.dragged'), /opacity:/);
  assert.match(rule('.setlist .dropline'), /background:var\(--accent\)/);
  assert.match(rule('.setlist.reordering,.setlist.reordering *'), /user-select:none/);
});

// ---- fix round 1: a drag whose release never reaches the page ends with no change

/** A drag of C (the top tile) to below A, not released: the line shown, the tile dimmed. */
function dragging(t) {
  t.press(0);
  t.move(100 + TILE * 2.7);
  assert.equal(t.api.state().on, true);
}
/** Nothing of a drag left, the order as it was, and a drag after it works as before. */
function endedWithNoChange(t, what) {
  assert.equal(t.api.state(), null, `${what}: no drag`);
  assert.equal(t.left(), 0, `${what}: no listener left`);
  assert.ok(!t.list.classList.contains('reordering'), what);
  assert.ok(t.tiles().every(x => !x.classList.contains('dragged')), what);
  assert.deepEqual(t.shown(), ['C', 'B', 'A'], what);
  assert.equal(t.stored.size, 0, what);
  t.press(2); // A to the top
  t.move(100 + TILE * 2.5 - 10);
  t.move(100 + TILE * 0.2);
  t.up(100 + TILE * 0.2);
  assert.deepEqual(t.shown(), ['A', 'C', 'B'], `${what}: the next drag works`);
  t.tick();
  assert.equal(t.left(), 0);
}

test('fix round 1: the window losing the focus (Alt+Tab) during a drag ends it with no change', () => {
  const t = harness();
  dragging(t);
  t.fire('blur', t.ev());
  endedWithNoChange(t, 'blur');
  // the move after it, with no button held, drags nothing
  const u = harness();
  dragging(u);
  u.fire('blur', u.ev());
  u.move(100 + TILE * 1.2, 150, { buttons: 0 });
  assert.equal(u.api.state(), null);
});

test('fix round 1: the page hidden during a drag ends it with no change; shown again, nothing', () => {
  const t = harness();
  dragging(t);
  t.fireDoc('visibilitychange'); // still visible: goes on
  assert.equal(t.api.state().on, true);
  t.env.document.visibilityState = 'hidden';
  t.fireDoc('visibilitychange');
  t.env.document.visibilityState = 'visible';
  endedWithNoChange(t, 'hidden');
});

test('fix round 1: a move of the drag\'s pointer with no button held ends the drag with no change, also after Escape', () => {
  const t = harness();
  dragging(t);
  t.move(100 + TILE * 1.2, 150, { buttons: 1 }); // held: goes on
  assert.equal(t.api.state().on, true);
  t.move(100 + TILE * 1.2, 150, { buttons: 0 });
  endedWithNoChange(t, 'released elsewhere');
  // after Escape the drag waited for a release that may never come
  const u = harness();
  dragging(u);
  u.fire('keydown', u.ev({ key: 'Escape' }), true);
  u.move(100 + TILE * 1.2, 150, { buttons: 0 });
  endedWithNoChange(u, 'Escape, then released elsewhere');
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

test('fix round 1: a new press while a drag is left over ends that one with no change, then starts its own', () => {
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
  endedWithNoChange(t, 'a new press');
  // after Escape too
  const u = harness();
  dragging(u);
  u.fire('keydown', u.ev({ key: 'Escape' }), true);
  u.press(2);
  u.move(100 + TILE * 2.5 - 10);
  u.move(100 + TILE * 0.2);
  u.up(100 + TILE * 0.2);
  assert.deepEqual(u.shown(), ['A', 'C', 'B']);
  u.tick();
  assert.equal(u.left(), 0);
});

