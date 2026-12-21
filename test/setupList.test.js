// The list of setups both of a car's tabs show (js/setups/setupList.js): how a default and an own setup are read, the lines
// under a tile's name, the toggle and the tile itself. The Setups page (js/setups/page.js) and the Gearing calculator page
// (js/setups/gearList.js) draw with these, so the two lists are the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIST_KEY, defaultLine, defaultSetup, defaultTitle, fileOrder, listToggle, ownKey, ownLines, ownSetup, tile } from '../js/setups/setupList.js';
import { carSetups, dateToTicks, parseSave, serializeSave } from '../js/setups/savefile.js';
import { paramsForSurface, saveSetupValues } from '../js/setups/runsetup.js';

const data = JSON.parse(readFileSync(new URL('../setups-data/lancia-stratos.json', import.meta.url), 'utf8'));
const paramsFor = surface => paramsForSurface(data.params, surface);
const h = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat().filter(k => k !== null && k !== undefined && k !== false) });

/** A save file of this car with these own setups, in this order: [name, day]. */
function mine(setups) {
  const mark = 'CarSetupsSaveGameData';
  const head = new Uint8Array(4 + mark.length + 1);
  new DataView(head.buffer).setInt32(0, mark.length + 1, true);
  head.set(new TextEncoder().encode(mark), 4);
  const bytes = serializeSave({ head, version: 3, cars: [{ id: data.saveId, setups: setups.map(([name, day]) => ({ flags: 2, marker: 255, one: 1, name,
    author: 'a', ticks: dateToTicks(new Date(Date.UTC(2026, 11, day))), version: '0.7.0.1', car: data.saveId, track: 'Hafren', surfaces: ['Gravel'],
    weathers: [], extra: [], params: [['Wheels.FrontLeft.Toe', '0.000300']] })) }] });
  return carSetups(parseSave(bytes), data.saveId, []);
}

test('a game default: by its name, its own copy of the values; none of another name', () => {
  const d = data.setups[0];
  const got = defaultSetup(data, d.name);
  assert.deepEqual(got, { name: `${d.surface} · ${d.preset}`, values: d.values, surface: d.surface, track: null, version: null, index: null });
  assert.notEqual(got.values, d.values);
  assert.equal(defaultSetup(data, 'Not a setup'), null);
});

test('an own setup: by its time and name, its values over the default of its surface; the file order is the game\'s', () => {
  const list = mine([['Bravo', 3], ['Alpha', 1], ['Charlie', 2]]);
  assert.deepEqual(list.map(s => s.name), ['Bravo', 'Charlie', 'Alpha'], 'carSetups: newest first');
  assert.deepEqual(fileOrder(list).map(s => s.name), ['Bravo', 'Alpha', 'Charlie'], 'the order of the file');
  assert.deepEqual(list.map(s => s.name), ['Bravo', 'Charlie', 'Alpha'], 'a new list: the one given is left as it was');
  const alpha = list.find(s => s.name === 'Alpha');
  assert.equal(ownKey(alpha), alpha.time.getTime() + 'Alpha');
  const got = ownSetup(data, paramsFor, list, ownKey(alpha));
  assert.deepEqual(got, { name: 'Alpha', values: saveSetupValues(data, paramsFor, alpha), surface: 'Gravel', track: 'Hafren',
    version: '0.7.0.1', index: 1 });
  assert.equal(ownSetup(data, paramsFor, list, 'gone'), null);
});

test('the lines under a name: a default\'s; an own setup\'s stage, surface and date, and its warning in every form', () => {
  assert.equal(defaultLine({ gameVersion: '0.7' }), 'Game default · ACR 0.7');
  assert.equal(defaultTitle({ surface: 'Tarmac', preset: 'Balanced' }), 'Tarmac · Balanced');
  const time = new Date(2026, 11, 7);
  const s = (version, surface = 'Gravel') => ({ name: 'Alpha', version, surface, time });
  const lines = (x, bad) => ownLines(x, { stage: 'Hafren', gameVersion: '0.7', bad });
  assert.deepEqual(lines(s('0.7.1.0'), 0), { sub: `Hafren · Gravel · ${time.toLocaleDateString('en')}`, warn: '' });
  assert.equal(lines(s('0.7.1.0', null), 0).sub, `Hafren · ${time.toLocaleDateString('en')}`, 'no surface: none named');
  assert.equal(lines(s('0.7.1.0'), 1).warn, '1 value not legal');
  assert.equal(lines(s('0.7.1.0'), 3).warn, '3 values not legal');
  assert.equal(lines(s('0.6.3.0'), 0).warn, 'Made in ACR 0.6');
  assert.equal(lines(s('0.6.3.0'), 1).warn, 'Made in ACR 0.6: 1 value no longer legal');
  assert.equal(lines(s('0.6.3.0'), 2).warn, 'Made in ACR 0.6: 2 values no longer legal');
});

test('the toggle and a tile: the button that picks, its three lines, then the small buttons beside it', () => {
  assert.equal(LIST_KEY, 'acr-setup-studio-setlist');
  const open = listToggle(h, false, () => {});
  assert.deepEqual([open.tag, open.attrs.class, open.attrs['aria-expanded'], open.kids[0]], ['button', 'listtoggle', 'true', '‹ Hide']);
  const closed = listToggle(h, true, () => {});
  assert.deepEqual([closed.attrs['aria-expanded'], closed.kids[0]], ['false', 'Setups ›']);
  let picked = 0;
  const act = h('button', { class: 'rowact' });
  const li = tile(h, { title: 'Alpha', sub: 'Line', warn: 'Warning', on: true, onpick: () => picked++, actions: [act], cls: ['a', false, 'b'] });
  assert.equal(li.tag, 'li');
  assert.deepEqual([li.attrs.class, li.attrs['data-key'], li.attrs.onpointerdown], ['a b', null, null]);
  const [button, ...rest] = li.kids;
  assert.deepEqual(rest, [act], 'the small buttons are siblings of the button, never inside it');
  assert.deepEqual([button.tag, button.attrs.type, button.attrs.class, button.attrs['aria-current']], ['button', 'button', 'on', 'true']);
  assert.deepEqual(button.kids.map(k => [k.attrs.class, k.kids[0]]), [['t', 'Alpha'], ['s', 'Line'], ['w', 'Warning']]);
  button.attrs.onclick();
  assert.equal(picked, 1);
  const plain = tile(h, { title: 'Bravo', onpick: () => {} });
  assert.deepEqual([plain.attrs.class, plain.kids.length, plain.kids[0].attrs.class, plain.kids[0].attrs['aria-current']], [null, 1, '', null]);
  assert.deepEqual(plain.kids[0].kids.map(k => (typeof k === 'object' ? k.attrs.class : k)), ['t', '', ''], 'no line, no warning: empty');
});

test('the Setups page reads its setups and draws its tiles through this module', () => {
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  assert.match(page, /return src\.kind === 'default' \? defaultSetup\(S\.data, src\.key\) : ownSetup\(S\.data, paramsFor, S\.mine, src\.key\);/);
  assert.match(page, /return d \? defaultTitle\(d\) : setup\.name;/);
  assert.match(page, /const toggle = listToggle\(h, /);
  assert.match(page, /return tile\(h, \{ title, sub, warn, on, actions, cls, key, /);
  assert.match(page, /const \{ sub, warn \} = ownLines\(s, \{ stage: stageName\(s\.track\), gameVersion: S\.data\.gameVersion, bad \}\);/);
});
