// The order of the player's own setups in the Setups page's list (js/setups/setupOrder.js): what is left of it since the
// list shows the order of the game's save file (task 49) is `moved`, the new order a move shows while it is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as order from '../js/setups/setupOrder.js';

const { moved } = order;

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

test('task 49: no order kept in the browser any more: no key, no reading or writing of one', () => {
  assert.deepEqual(Object.keys(order), ['moved']);
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /setorder|ORDER_KEY|ORDER_STORE|readOrder|writeOrder|inOrder\(/);
});
