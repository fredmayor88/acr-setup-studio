import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { END, GET_APP, NEWS, SEEN_KEY, buildBar, gearingHref, isShownOn, markSeen, pageKind, shouldShow, showNews } from '../js/news.js';
import { _queue, resetTracking } from '../js/tracking.js';

const store = (items = {}) => ({
  getItem: k => (k in items ? items[k] : null),
  setItem: (k, v) => { items[k] = v; },
  items,
});
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
const NOW = Date.UTC(2026, 11, 21);

test('the bar shows when nothing is stored, and never once seen', () => {
  assert.equal(shouldShow(store(), NOW), true);
  assert.equal(shouldShow(store({ [SEEN_KEY]: 'seen' }), NOW), false);
  assert.equal(shouldShow(null, NOW), true, 'no storage at all');
});

test('the old bar\'s key and the Setups page\'s keys play no part any more', () => {
  assert.equal(SEEN_KEY, 'acr-setup-studio-news-gearing');
  for (const k of ['acr-setup-studio-news-setups', 'acr-setup-studio-companion', 'acr-setup-studio-pushhelp', 'acr-setup-studio-setlist']) {
    assert.equal(shouldShow(store({ [k]: k.endsWith('setups') ? 'seen' : '1' }), NOW), true, k);
  }
  const src = readFileSync(new URL('../js/news.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /news-setups|SETUPS_KEYS/);
});

test('from 1 March 2027 UTC the bar shows nowhere; the moment before, it still does', () => {
  assert.equal(END, Date.UTC(2027, 2, 1));
  assert.equal(new Date(END).toISOString(), '2027-03-01T00:00:00.000Z');
  assert.equal(shouldShow(store(), END - 1), true);
  assert.equal(shouldShow(store(), END), false);
  assert.equal(shouldShow(blocked, END), false);
  assert.equal(shouldShow(store(), NaN), false, 'a time that is no time: not shown');
  const header = { before() { throw new Error('inserted'); } };
  const doc = fakeDoc(header);
  assert.equal(showNews(doc, { pathname: '/lancia-stratos/setups/' }, store(), '/', () => {}, END), null);
});

test('blocked storage shows the bar and throws nothing', () => {
  assert.equal(shouldShow(blocked, NOW), true);
  assert.doesNotThrow(() => markSeen(blocked));
  assert.doesNotThrow(() => markSeen(null));
});

test('markSeen sets the one key', () => {
  const s = store();
  markSeen(s);
  assert.deepEqual(s.items, { 'acr-setup-studio-news-gearing': 'seen' });
});

// [kind, the link's target, shown]
const PATHS = {
  '/': ['home', null, true],
  '/index.html': ['home', null, true],
  '/changelog/': ['site', null, true],
  '/lancia-stratos/setups/': ['car', '../gears/', true],
  '/lancia-stratos/changelog/': ['car', '../gears/', true],
  '/lancia-stratos/drivetrain/': ['car', '../gears/', true],
  '/lancia-stratos/gears/': ['gears', null, false],
  '/lancia-stratos/gears/index.html': ['gears', null, false],
};

test('the link target and the page kind follow the address, at the root', () => {
  for (const [p, [kind, href, shown]] of Object.entries(PATHS)) {
    assert.equal(pageKind(p), kind, p);
    assert.equal(gearingHref(p), href, p);
    assert.equal(isShownOn(p), shown, p);
  }
});

test('the same under a first folder, counted from the site root', () => {
  const root = '/some-folder/';
  for (const [p, [kind, href, shown]] of Object.entries(PATHS)) {
    const q = root + p.slice(1);
    assert.equal(pageKind(q, root), kind, q);
    assert.equal(gearingHref(q, root), href, q);
    assert.equal(isShownOn(q, root), shown, q);
  }
  assert.equal(pageKind('/some-folder/', root), 'home');
});

// a small fake document: just what buildBar uses
function fakeDoc(header = null) {
  const doc = { inserted: [], activeElement: null, querySelector: sel => (sel === '.wrap > header' ? header : null) };
  const make = tag => {
    const e = { tag, children: [], attrs: {}, handlers: {}, removed: false };
    e.setAttribute = (k, v) => { e.attrs[k] = v; };
    e.append = (...c) => { e.children.push(...c); };
    e.addEventListener = (t, fn) => { e.handlers[t] = fn; };
    e.remove = () => { e.removed = true; };
    e.contains = o => flat(e).includes(o);
    e.focus = () => { e.doc.activeElement = e; };
    e.before = o => { e.doc.inserted.push([o, e]); };
    e.querySelector = sel => (sel === 'a[href], button' ? e.firstControl ?? null : null);
    e.doc = doc;
    return e;
  };
  doc.createElement = make;
  return doc;
}
const flat = e => [e, ...(e.children ?? []).flatMap(c => (typeof c === 'string' ? [] : flat(c)))];
const textOf = e => (typeof e === 'string' ? e : e.textContent ?? (e.children ?? []).map(textOf).join(''));
const SENTENCES = 'The gearing calculator you used before is still here. It is now the second tab of every car and shows the same '
  + 'setup as the Setups tab. Get the companion app for the full experience.';

test('the bar on a car page: three sentences with the companion app\'s link, then the link, then the close button', () => {
  const bar = buildBar(fakeDoc(), '../gears/', store(), () => {});
  assert.equal(bar.tag, 'aside');
  assert.equal(bar.attrs['aria-label'], 'News');
  const els = flat(bar);
  const text = els.find(e => e.className === 'newstext');
  assert.equal(textOf(text), SENTENCES);
  const app = els.find(e => e.className === 'newsapp');
  assert.deepEqual([app.tag, app.href, app.target, app.rel, app.textContent],
    ['a', 'https://github.com/fredmayor88/acr-setup-studio-companion/releases/latest', '_blank', 'noopener', 'companion app']);
  assert.equal(app.href, GET_APP);
  assert.ok(text.children.includes(app), 'inside the text, as its third sentence\'s link');
  const a = els.find(e => e.tag === 'a' && e !== app);
  const x = els.find(e => e.tag === 'button');
  assert.equal(a.textContent, 'Open the gearing calculator');
  assert.equal(a.href, '../gears/');
  assert.equal(x.type, 'button');
  assert.equal(x.attrs['aria-label'], 'Close');
  assert.equal(x.textContent, '✕');
  assert.ok(els.indexOf(text) < els.indexOf(a) && els.indexOf(a) < els.indexOf(x));
});

test('the bar on the home page has no link to the gearing calculator, only the text with its link and the button', () => {
  const els = flat(buildBar(fakeDoc(), null, store(), () => {}));
  assert.deepEqual(els.filter(e => e.tag === 'a').map(e => e.className), ['newsapp']);
  assert.equal(els.filter(e => e.tag === 'button').length, 1);
});

test('the close button removes the bar, marks it seen and counts news-gearing-close', () => {
  const s = store(), counted = [];
  const bar = buildBar(fakeDoc(), '../gears/', s, n => counted.push(n));
  flat(bar).find(e => e.tag === 'button').handlers.click();
  assert.equal(bar.removed, true);
  assert.equal(s.items[SEEN_KEY], 'seen');
  assert.deepEqual(counted, ['news-gearing-close']);
});

test('the link marks it seen, counts news-gearing-open and does not prevent the click', () => {
  const s = store(), counted = [];
  const bar = buildBar(fakeDoc(), '../gears/', s, n => counted.push(n));
  let prevented = false;
  flat(bar).find(e => e.tag === 'a' && e.className !== 'newsapp').handlers.click({ preventDefault: () => { prevented = true; } });
  assert.equal(s.items[SEEN_KEY], 'seen');
  assert.deepEqual(counted, ['news-gearing-open']);
  assert.equal(prevented, false);
});

test('the companion app\'s link counts news-gearing-companion, and the bar stays, not marked seen', () => {
  const s = store(), counted = [];
  const bar = buildBar(fakeDoc(), '../gears/', s, n => counted.push(n));
  flat(bar).find(e => e.className === 'newsapp').handlers.click({});
  assert.deepEqual(counted, ['news-gearing-companion']);
  assert.equal(bar.removed, false);
  assert.equal(s.items[SEEN_KEY], undefined);
});

test('with blocked storage the close still removes the bar and nothing throws', () => {
  const bar = buildBar(fakeDoc(), null, blocked, () => {});
  assert.doesNotThrow(() => flat(bar).find(e => e.tag === 'button').handlers.click());
  assert.equal(bar.removed, true);
});

test('the default counter is the tracking module, once per page, for each of the three events', () => {
  resetTracking();
  const bar = buildBar(fakeDoc(), '../gears/', store());
  const els = flat(bar);
  els.find(e => e.className === 'newsapp').handlers.click({});
  els.find(e => e.className === 'newsapp').handlers.click({});
  els.find(e => e.tag === 'a' && e.className !== 'newsapp').handlers.click({});
  els.find(e => e.tag === 'button').handlers.click();
  assert.deepEqual(_queue().map(e => e.path), ['news-gearing-companion', 'news-gearing-open', 'news-gearing-close']);
  resetTracking();
});

test('the copy is the approved wording', () => {
  assert.equal(NEWS.before, 'The gearing calculator you used before is still here. It is now the second tab of every car and shows the same setup as the Setups tab.');
  assert.equal(NEWS.get, 'Get the {0} for the full experience.');
  assert.equal(NEWS.app, 'companion app');
  assert.equal(NEWS.text, SENTENCES);
  assert.equal(NEWS.link, 'Open the gearing calculator');
  assert.equal(NEWS.close, 'Close');
});

test('the bar\'s sentences and its links\' texts are in every language, {0} kept, and the old bar\'s texts are gone', () => {
  for (const l of ['de', 'es', 'fr', 'it', 'ja', 'zh']) {
    const t = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    for (const k of ['The gearing calculator you used before is still here.',
      'It is now the second tab of every car and shows the same setup as the Setups tab.',
      'Get the {0} for the full experience.', 'companion app', 'Open the gearing calculator', 'Close', 'News']) {
      assert.ok(typeof t[k] === 'string' && t[k] !== '' && t[k] !== k, `${l}: ${k}`);
    }
    assert.equal(t['Get the {0} for the full experience.'].split('{0}').length, 2, l);
    assert.ok(!('Open Setups' in t) && !Object.keys(t).some(k => k.startsWith('New: every car now has a Setups tab.')), l);
  }
});

test('wiring: every page\'s module imports it; the Setups page takes the app\'s address from it and marks nothing', () => {
  const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
  assert.match(read('app.js'), /import '\.\/news\.js';/);
  assert.match(read('drivetrain.js'), /import '\.\/news\.js';/);
  const page = read('setups/page.js');
  assert.match(page, /import \{ GET_APP \} from '\.\.\/news\.js';/);
  assert.doesNotMatch(page, /markNewsSeen|markSeen|const GET_APP/);
  // drive round 114: the home page through its one entry module, js/home.js
  assert.match(read('home.js'), /import '\.\/news\.js';/);
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(home, /<script type="module" src="js\/home\.js"><\/script>/);
});

test('markSeen() with no argument does not throw where reading localStorage throws', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  try {
    assert.doesNotThrow(() => markSeen());
    assert.doesNotThrow(() => showNews(fakeDoc(null), { pathname: '/x/gears/' }, undefined, '/', () => {}, NOW));
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  }
});

test('closing the bar moves focus to the header first control when the bar held it, else leaves it', () => {
  for (const held of [true, false]) {
    const first = { focus() { doc.activeElement = first; } };
    const header = { firstControl: first, querySelector: () => first };
    const doc = fakeDoc(header);
    const bar = buildBar(doc, '../gears/', store(), () => {});
    const x = flat(bar).find(e => e.tag === 'button');
    const other = {};
    doc.activeElement = held ? x : other;
    x.handlers.click();
    assert.equal(doc.activeElement, held ? first : other, `held ${held}`);
  }
});

const ROOTED = '/some-folder/';
const place = (pathname, { storage = store(), now = NOW } = {}) => {
  const header = { before: o => doc.inserted.push([o, header]) };
  const doc = fakeDoc(header);
  const bar = showNews(doc, { pathname }, storage, ROOTED, () => {}, now);
  return { doc, bar, header, storage };
};
const linkOf = bar => flat(bar).find(e => e.tag === 'a' && e.className !== 'newsapp');

test('showNews: without a header there is no bar and nothing is inserted', () => {
  const doc = fakeDoc(null);
  assert.equal(showNews(doc, { pathname: ROOTED + 'x/setups/' }, store(), ROOTED, () => {}, NOW), null);
  assert.equal(doc.inserted.length, 0);
});

test('showNews: the bar goes in before the header, on a Setups page too', () => {
  const { doc, bar, header } = place(ROOTED + 'lancia-stratos/setups/');
  assert.deepEqual(doc.inserted, [[bar, header]]);
});

test('showNews: a storage that cannot be read still shows the bar', () => {
  assert.ok(place(ROOTED + 'lancia-stratos/setups/', { storage: blocked }).bar);
});

test('showNews: a gears page shows nothing and marks it seen, so no other page shows it after', () => {
  const s = store();
  const { doc, bar } = place(ROOTED + 'lancia-stratos/gears/', { storage: s });
  assert.equal(bar, null);
  assert.equal(doc.inserted.length, 0);
  assert.equal(s.items[SEEN_KEY], 'seen');
  assert.equal(place(ROOTED, { storage: s }).bar, null);
  assert.doesNotThrow(() => place(ROOTED + 'lancia-stratos/gears/', { storage: blocked }));
});

test('showNews: under a first folder a car page links to ../gears/, the home page and the site changelog have no link', () => {
  assert.equal(linkOf(place(ROOTED + 'lancia-stratos/changelog/').bar).href, '../gears/');
  assert.equal(linkOf(place(ROOTED + 'lancia-stratos/setups/').bar).href, '../gears/');
  assert.equal(linkOf(place(ROOTED + 'changelog/').bar), undefined);
  assert.equal(linkOf(place(ROOTED).bar), undefined);
});

test('showNews: a browser that has seen it gets nothing', () => {
  const { doc, bar } = place(ROOTED + 'lancia-stratos/setups/', { storage: store({ [SEEN_KEY]: 'seen' }) });
  assert.equal(bar, null);
  assert.equal(doc.inserted.length, 0);
});

test('the bar\'s look: the companion app\'s link is a plain link in the text, the text wraps in its own box', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  assert.match(rule('.news .newstext a'), /^font:inherit;white-space:normal;color:var\(--accent-text\);background:none;padding:0;/);
  assert.equal(rule('.news .newstext'), 'flex:1 1 360px;min-width:0');
  assert.match(rule('.news'), /flex-wrap:wrap/);
});
