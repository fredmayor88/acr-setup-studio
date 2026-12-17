// The order of the player's own setups in the Setups page's list (js/setups/setupOrder.js): a kept list of { time, name }
// finds its setups by time and name, else by time (renamed), else by name (saved again); a setup with no entry is new and
// goes on top; an entry with no setup is passed over; damaged text counts as none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORDER_KEY, inOrder, moved, readOrder, writeOrder } from '../js/setups/setupOrder.js';

const T = Date.UTC(2026, 11, 1);
/** An own setup as S.mine holds it (savefile.js carSetups): its name and save time, k minutes after T. */
const own = (name, k) => ({ name, time: new Date(T + k * 60000), surface: 'Tarmac' });
const names = list => list.map(s => s.name);
// S.mine: newest first
const mine = [own('C', 3), own('B', 2), own('A', 1)];
const kept = list => readOrder(writeOrder(list));

test('without a kept order: newest first, as S.mine; the list given is never changed', () => {
  const before = names(mine);
  assert.deepEqual(names(inOrder(mine, [])), ['C', 'B', 'A']);
  assert.deepEqual(names(inOrder(mine, kept([mine[2], mine[0], mine[1]]))), ['A', 'C', 'B']);
  assert.deepEqual(names(mine), before);
  assert.equal(ORDER_KEY('lancia-stratos'), 'acr-setup-studio-setorder:lancia-stratos');
});

test('a kept entry finds its setup by time and name, else by time (renamed), else by name (saved again)', () => {
  const order = kept([own('A', 1), own('C', 3), own('B', 2)]);
  // B renamed to Bee: same time
  assert.deepEqual(names(inOrder([own('C', 3), own('Bee', 2), own('A', 1)], order)), ['A', 'C', 'Bee']);
  // A saved again: a new time, same name; the newest of that name
  assert.deepEqual(names(inOrder([own('A', 9), own('C', 3), own('B', 2)], order)), ['A', 'C', 'B']);
  // an exact match is never taken by a looser one: C renamed to A at C's time, and A still there
  const tricky = inOrder([own('A', 3), own('B', 2), own('A', 1)], kept([own('A', 1), own('C', 3), own('B', 2)]));
  assert.deepEqual(tricky.map(s => [s.name, s.time.getTime()]), [['A', T + 60000], ['A', T + 180000], ['B', T + 120000]]);
});

test('a new setup goes on top, newest first; an entry with no setup is passed over and dropped at the next write', () => {
  const order = kept([own('A', 1), own('C', 3), own('B', 2)]);
  const now = [own('E', 5), own('D', 4), own('C', 3), own('A', 1)];
  const list = inOrder(now, order);
  assert.deepEqual(names(list), ['E', 'D', 'A', 'C']);
  assert.deepEqual(readOrder(writeOrder(list)).map(e => e.name), ['E', 'D', 'A', 'C'], 'B is gone from what is written');
});

test('two setups with the same time and name: both kept, each entry used once', () => {
  const twins = [own('C', 3), own('A', 1), own('A', 1)];
  assert.deepEqual(names(inOrder(twins, [])), ['C', 'A', 'A']);
  assert.deepEqual(names(inOrder(twins, kept([own('A', 1), own('C', 3), own('A', 1)]))), ['A', 'C', 'A']);
  assert.deepEqual(names(inOrder(twins, kept([own('A', 1)]))), ['C', 'A', 'A']);
  assert.equal(inOrder(twins, kept([own('A', 1), own('A', 1), own('A', 1)])).length, 3);
});

test('moved: one setup taken out and put at another place; out of range kept at the ends; a new list', () => {
  const list = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moved(list, 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moved(list, 3, 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moved(list, 1, 1), list);
  assert.deepEqual(moved(list, 1, 9), ['a', 'c', 'd', 'b']);
  assert.deepEqual(moved(list, 2, -1), ['c', 'a', 'b', 'd']);
  assert.notEqual(moved(list, 1, 1), list);
  assert.deepEqual(list, ['a', 'b', 'c', 'd']);
});

test('damaged text counts as none', () => {
  for (const text of [null, undefined, '', 'x', '{', '{}', '[1]', '[null]', '[{"time":"1","name":"a"}]', '[{"time":1}]', '[{"name":"a"}]',
    'null', '"[]"', `[{"time":1e999,"name":"a"}]`, '[{"time":1,"name":"a"},{"time":2}]']) {
    assert.deepEqual(readOrder(text), [], String(text));
    assert.deepEqual(names(inOrder(mine, readOrder(text))), ['C', 'B', 'A'], String(text));
  }
  assert.deepEqual(readOrder('[{"time":1,"name":"a","extra":true}]'), [{ time: 1, name: 'a' }]);
  assert.deepEqual(readOrder(writeOrder(mine)), mine.map(s => ({ time: s.time.getTime(), name: s.name })));
});
