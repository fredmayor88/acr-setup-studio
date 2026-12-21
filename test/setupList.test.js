// The list of setups both of a car's tabs show (js/setups/setupList.js): how a default and an own setup are read, the lines
// under a tile's name, the toggle and the tile itself. The Setups page (js/setups/page.js) and the Gearing calculator page
// (js/setups/gearList.js) draw with these, so the two lists are the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIST_KEY, defaultLine, defaultSetup, defaultTitle, fileOrder, keptValues, listToggle, ownKey, ownLines, ownSetup, tile } from '../js/setups/setupList.js';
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
  // the kept setup's values: one rule for the Setups page's restoreCurrent and the Gearing calculator tab's question
  const restore = page.slice(page.indexOf('\nfunction restoreCurrent(kept) {'), page.indexOf('\n}\n', page.indexOf('\nfunction restoreCurrent(kept) {')));
  assert.match(restore, /values: keptValues\(S\.data, paramsFor\(own\.surface\), own, kept\) \};/);
  assert.doesNotMatch(restore, /acceptedValues|settle\(/);
  const list = readFileSync(new URL('../js/setups/gearList.js', import.meta.url), 'utf8');
  assert.match(list, /keptValues\(data, params, own, kept\)/);
  assert.doesNotMatch(list, /function keptValues|acceptedValues|'acr-setup-studio-companion'/);
});

test('the kept values: the setup\'s own with the kept ones over them, settled; a run file\'s held to its own rule', () => {
  const tarmac = data.setups.find(d => d.surface === 'Tarmac');
  const own = defaultSetup(data, tarmac.name), params = paramsFor('Tarmac');
  const BIAS = 'Brakes.BrakesMain.FrontBias';
  const plain = keptValues(data, params, own, null);
  // nothing kept, values not an object, or an array: its own values
  for (const values of [undefined, null, 'x', 3, [1, 2]]) {
    assert.deepEqual(keptValues(data, params, own, { kind: 'default', key: tarmac.name, values }), plain, JSON.stringify(values));
  }
  const kept = { kind: 'default', key: tarmac.name, values: { [BIAS]: 0.6, 'Not.A.Setting': 3 } };
  const v = keptValues(data, params, own, kept);
  assert.equal(v[BIAS], 0.6);
  assert.ok(!('Not.A.Setting' in v));
  // a run file's or a link's: a value its own rule refuses keeps the setup's own
  for (const kind of ['run', 'link']) {
    assert.equal(keptValues(data, params, own, { ...kept, kind, values: { [BIAS]: 'nonsense' } })[BIAS], plain[BIAS], kind);
    assert.equal(keptValues(data, params, own, { ...kept, kind })[BIAS], 0.6, kind);
  }
});

test('folded, on a wide window, the list takes no width on either tab: one column, the toggle a slim upright tab in the page\'s left padding', async () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  const { NARROW_PX } = await import('../js/setups/gearList.js');
  const pad = Number(css.match(/\n\.wrap\{max-width:1180px;margin:0 auto;padding:0 (\d+)px 80px\}/)[1]);
  // the Setups tab folds this way over 900 px, the Gearing calculator tab over NARROW_PX (its list's own number)
  for (const [px, scope] of [[900, '.wrap:not(.gears) '], [NARROW_PX, '.wrap.gears ']]) {
    const at = css.indexOf(`\n@media (width > ${px}px){\n  ${scope}.setgrid.collapsed{`);
    assert.ok(at >= 0, `the folded rules, for windows wider than ${px} px only`);
    const block = css.slice(at, css.indexOf('\n}', at + 1));
    const rule = sel => { const i = block.indexOf(`\n  ${scope}${sel}{`); assert.ok(i >= 0, sel); return block.slice(i + scope.length + sel.length + 4, block.indexOf('}', i)); };
    assert.equal(rule('.setgrid.collapsed'), 'grid-template-columns:minmax(0,1fr)', 'one column: the content as wide as the page');
    assert.equal(rule('.setgrid.collapsed > *'), 'grid-area:1 / 1', 'the list shares the content\'s cell: no column, no row of its own');
    assert.equal(rule('.setgrid.collapsed > .setlist'), 'width:0;max-height:none;overflow:visible;z-index:1');
    const toggle = rule('.setgrid.collapsed .listtoggle');
    assert.match(toggle, /^position:absolute;top:0;right:2px;width:22px;margin:0;padding:10px 0;\s*line-height:20px;writing-mode:vertical-rl;white-space:nowrap$/);
    const size = name => Number(toggle.match(new RegExp(`(?:^|;)${name}:(\\d+)px`))[1]);
    assert.ok(size('width') <= 24 && size('right') + size('width') <= pad, 'at most 24 px wide, inside the 28 px padding: it covers no content');
    assert.equal(block.split('{').length - 1, 5, 'the four rules and nothing else');
  }
  // the narrow rules: the exact opposite of each folded rule (max-width, the same number), so one of the two applies at
  // every width, also between 900 and 901 px
  assert.match(css, /\n@media \(max-width:900px\)\{\n {2}\.setgrid,\.setgrid\.collapsed\{grid-template-columns:minmax\(0,1fr\)\}\n {2}\.setlist\{position:static;max-height:none\}/);
  assert.ok(css.includes(`\n@media (max-width:${NARROW_PX}px){\n  .wrap.gears .setgrid,.wrap.gears .setgrid.collapsed{grid-template-columns:minmax(0,1fr)}\n  .wrap.gears .setlist{position:static;max-height:none}\n}`));
  assert.doesNotMatch(css, /min-width:901px\)\{\n {2}[^\n]*\.setgrid/);
  // still the list's sticky box (it stays in view), and the open list as it was
  assert.match(css, /\n\.setlist\{position:sticky;top:14px;/);
  assert.match(css, /\n\.setgrid\{display:grid;grid-template-columns:250px minmax\(0,1fr\);gap:26px;align-items:start\}/);
  assert.doesNotMatch(css, /grid-template-columns:96px/);
  // the class names are the ones on the page: the grid and the list (Setups: layout; Gearing calculator: the generated
  // page), the toggle and the list's body (both tabs draw them), the folded class (both tabs set it on #grid)
  const page = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
  const gear = readFileSync(new URL('../js/setups/gearList.js', import.meta.url), 'utf8');
  assert.match(page, /h\('div', \{ class: 'setgrid', id: 'grid' \},\n\s*h\('aside', \{ class: 'setlist', id: 'list' \}\),/);
  assert.match(readFileSync(new URL('../lancia-stratos/gears/index.html', import.meta.url), 'utf8'),
    /<div class="setgrid" id="grid">\n {4}<aside class="setlist" id="list"><\/aside>/);
  for (const src of [page, gear]) {
    assert.match(src, /listToggle\(h, /);
    assert.match(src, /h\('div', \{ class: 'listbody' \},/);
  }
  assert.match(page, /\$\('#grid'\)\.classList\.toggle\('collapsed', !listOpen\);/);
  assert.match(page, /const g = \$\('#grid'\); g\.classList\.toggle\('collapsed'\);/);
  assert.match(gear, /grid\.classList\.toggle\('collapsed', startsCollapsed\(/);
  assert.match(gear, /function toggled\(\) \{\n {4}grid\.classList\.toggle\('collapsed'\);/);
  // the toggle stays a button with aria-expanded (listToggle, above)
});

test('the toggle\'s two texts are in every language: upright Chinese and Japanese read as they are', () => {
  for (const l of ['de', 'es', 'fr', 'it', 'ja', 'zh']) {
    const t = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    assert.match(t['Setups ›'], /›$/, l);
    assert.match(t['‹ Hide'], /^‹/, l);
  }
});
