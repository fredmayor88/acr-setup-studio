// The reference setup of the Setups page: the rules in js/setups/reference.js, and the page's own functions that use it
// (js/setups/page.js refSetup, setRef, renderList, renderEditor, measureRows, renderMeasures, compute), each taken from
// the source and run with the browser's parts stood in for, as setupsPageText.test.js does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as i18n from '../js/i18n.js';
import * as setupList from '../js/setups/setupList.js';
import { check, decimals, format, isNumeric, problems } from '../js/setups/model.js';
import { rideFrequency } from '../js/setups/derived.js';
import * as givenJs from '../js/setups/given.js';
import { refChosen, refMeasuresKey, refRenamed, refStanding, refValueText, sameSetup, sameValue, shortMeasures, usableMeasures } from '../js/setups/reference.js';

const src = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');

/** A top-level function's source, from `function name(` to its closing brace at column 0. */
function body(name) {
  const m = new RegExp(`\\n(?:async )?function ${name}\\(`).exec(src);
  assert.ok(m, `function ${name} exists`);
  return src.slice(m.index, src.indexOf('\n}\n', m.index) + 2);
}
function constant(name) {
  const m = new RegExp(`\\nconst ${name} = `).exec(src);
  assert.ok(m, `const ${name} exists`);
  const line = src.indexOf('\n', m.index + 1);
  const first = src.slice(m.index, line);
  if (/;$/.test(first)) return `${first}\n`;
  const close = src.slice(line).search(/\n[}\]]\)?;\n/);
  return `${src.slice(m.index, line + close + 4)}\n`;
}
const I18N = ['tr', 'sentences', 'withNodes', 'dateLocale', 'isWide', 'gameText', 'wideFonts'];
// and what it takes from js/setups/setupList.js to read a default or own setup and draw the list's tiles (as the Gearing calculator tab does)
const LIST = ['defaultSetup', 'ownSetup', 'defaultTitle', 'defaultLine', 'ownLines', 'listToggle', 'tile'];
function run(names, values, code) {
  return new Function(...names, ...I18N, ...LIST, code)(...values, ...I18N.map(n => i18n[n]), ...LIST.map(n => setupList[n]));
}
/** A CSS rule's body, by its exact selector at the start of a line. */
const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };

// the page's elements as plain objects: { tag, attrs, kids }
const h = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat().filter(k => k !== null && k !== undefined && k !== false) });
const text = n => (n === null || n === undefined || n === false ? '' : typeof n === 'object' ? (n.kids ?? []).map(text).join('') : String(n));
const ser = n => (typeof n !== 'object' || n === null ? String(n ?? '')
  : `<${n.tag}${n.attrs?.class ? `.${n.attrs.class.replace(/ /g, '.')}` : ''}>${(n.kids ?? []).map(ser).join('')}</${n.tag}>`);
const find = (n, ok) => (typeof n !== 'object' || n === null ? [] : [...(ok(n) ? [n] : []), ...(n.kids ?? []).flatMap(k => find(k, ok))]);

// ------------------------------------------------------------------ the rules (reference.js)

test('what the reference is after each event: set, moved, removed, the setup on screen, deleted, renamed', () => {
  const alpha = { kind: 'save', key: '1Alpha' }, bravo = { kind: 'save', key: '2Bravo' }, def = { kind: 'default', key: 'Gravel · Balanced' };
  // set, moved to another tile, unticked on its own tile; unticking another tile changes nothing
  assert.equal(refChosen(null, alpha, false), null);
  assert.deepEqual(refChosen(null, alpha, true), alpha);
  assert.deepEqual(refChosen(alpha, bravo, true), bravo, 'ticking another tile moves it there');
  assert.equal(refChosen(alpha, alpha, false), null, 'unticked: removed');
  assert.deepEqual(refChosen(alpha, def, false), alpha);
  assert.notEqual(refChosen(null, alpha, true), alpha, 'a new object, never the tile\'s own');
  // it stands while the list has it and it is not on screen
  const all = () => true;
  assert.deepEqual(refStanding(alpha, def, all), alpha);
  assert.equal(refStanding(alpha, { ...alpha, values: {} }, all), null, 'opened: the setup on screen is never its own reference');
  assert.equal(refStanding(alpha, null, () => false), null, 'deleted, its run closed, its file closed');
  assert.equal(refStanding(null, null, all), null);
  assert.deepEqual(refStanding(alpha, { kind: 'link', key: '1Alpha' }, all), alpha, 'the same key of another kind is another setup');
  // renamed: it follows the new key; another setup renamed leaves it alone
  assert.deepEqual(refRenamed(alpha, '1Alpha', '1Alpha two'), { kind: 'save', key: '1Alpha two' });
  assert.equal(refRenamed(bravo, '1Alpha', '1Alpha two'), bravo);
  assert.equal(refRenamed(null, '1Alpha', '1Alpha two'), null);
  assert.equal(refRenamed(def, 'Gravel · Balanced', 'x'), def, 'only an own setup is renamed');
  assert.ok(sameSetup(alpha, { ...alpha }) && !sameSetup(alpha, bravo) && !sameSetup(null, null));
});

const spring = { id: 'k', label: 'Spring Stiffness Front', kind: 'float', min: 35000, max: 80000, step: 2500, unit: 'N/m' };
const ring = { id: 'r', label: 'Adjuster Ring Front', kind: 'float', min: 0, max: 0.25, step: 0.001, unit: 'm' };
const free = { id: 'f', label: 'Toe Front', kind: 'float', min: -1, max: 1, step: 0, unit: '°' };
const pads = { id: 'pads', label: 'Pads Front', kind: 'option', dependsOn: 'disc',
  optionsBy: { small: [{ id: 'a', label: 'Soft' }], big: [{ id: 'b', label: 'Hard' }] } };

test('the reference\'s value as the control shows it: a number with the step\'s decimals, an option\'s name (also one not legal now), "—" without one', () => {
  assert.equal(refValueText(spring, 57700), '57700');
  assert.equal(refValueText(ring, 0.1150000001), '0.115');
  assert.equal(refValueText(ring, 0.1), '0.100');
  assert.equal(refValueText(free, 0.25), '0.250', 'no step: three decimals, as the control');
  assert.equal(refValueText(pads, 'b'), 'Hard', 'an option of another disc than the one on screen');
  assert.equal(refValueText(spring, undefined), '—');
  assert.equal(refValueText(pads, undefined), '—');
});

test('equal as the control compares: numbers by value at the step\'s decimals, options by id, a missing value only with another', () => {
  assert.ok(sameValue(spring, 35000, 35000));
  assert.ok(!sameValue(spring, 35000, 37500));
  assert.ok(sameValue(ring, 0.115, 0.1150000001), 'the same number as the field shows it');
  assert.ok(!sameValue(ring, 0.115, 0.116));
  assert.ok(sameValue(pads, 'a', 'a'));
  assert.ok(!sameValue(pads, 'a', 'b'));
  assert.ok(!sameValue(spring, 35000, undefined));
  assert.ok(!sameValue(pads, undefined, 'a'));
  assert.ok(sameValue(spring, undefined, undefined));
});

/** One axle's measures, as given.js measuresOf gives them; `over` replaces parts of m and of the axle. */
const axleM = (over = {}) => ({
  m: { toeOut: 0, toeSetting: 0, bump: null, droop: null, rideHeight: 0.123, travel: 0.01, wheelRate: 60000,
    springRate: 50000, motionRatio: 0.58, frequency: 1.7, camber: -2.5, ...over.m },
  loadedRadius: 0.3, tyre: { code: '205/65 R15', width: 0.205, radius: 0.325 }, stiffness: 250000, squash: 0.0094,
  disc: { diameter: 0.3, thickness: 0.028 }, ...over.top,
});
const AXLES = { front: { cornerMass: 300, sprungMass: 280 }, rear: { cornerMass: 250, sprungMass: 230 } };
const CAR = { baseY: { front: 0, rear: 0 }, floorSlope: 0, wheelbase: 2.5 };

test('the short forms of the Measurements cells: the numbers without the grey note, from the numbers', () => {
  const touching = { m: { bump: { compression: 0.002, share: 0.3, force: 1234, freeAtWheel: 0 }, droop: { compression: 0, freeAtWheel: 0.04 },
    toeOut: 0.1 } };
  const topped = { m: { bump: { compression: 0, freeAtWheel: 0.063 }, droop: { compression: 0.001, force: 500, freeAtWheel: 0 }, toeOut: -0.2, travel: -0.002 },
    top: { disc: null } };
  const S = shortMeasures({ front: axleM(touching), rear: axleM(topped) }, AXLES, CAR);
  assert.deepEqual(S, {
    weight: { front: '600 kg (55 %)', rear: '500 kg (45 %)' },
    rideHeight: { front: '123 mm', rear: '123 mm' },
    rake: '+12 mm',
    bump: { front: 'touching, 30%', rear: '63 mm (100%)' },
    droop: { front: '40 mm (100%)', rear: 'topped out, 500 N' },
    wheelRate: { front: '60.0 kN/m', rear: '50.0 kN/m' },
    motionRatio: { front: '0.58', rear: '0.58' },
    frequency: { front: '1.70 Hz', rear: `${rideFrequency(50000, 230).toFixed(2)} Hz` },
    camber: { front: '-2.50°', rear: '-2.50°' },
    toe: { front: '0.10° out', rear: '0.20° in' },
    tyre: { front: '205/65 R15', rear: '205/65 R15' },
    tyreStiffness: { front: '250 kN/m', rear: '250 kN/m' },
    disc: { front: '300 × 28 mm', rear: '—' },
  });
  // free travel with both stops: its share of the travel between them; no stops: a dash; level: ±0
  const both = { m: { bump: { compression: 0, freeAtWheel: 0.063 }, droop: { compression: 0, freeAtWheel: 0.056 } } };
  const level = shortMeasures({ front: axleM(both), rear: axleM({}) }, AXLES, CAR);
  assert.deepEqual([level.bump.front, level.droop.front, level.bump.rear, level.droop.rear], ['63 mm (53%)', '56 mm (47%)', '—', '—']);
  assert.equal(level.rake, '±0 mm');
  assert.equal(level.toe.front, '0.00°');
  assert.equal(shortMeasures({ front: axleM({ m: { travel: 0.03 } }), rear: axleM({}) }, AXLES, CAR).rake, '+20 mm');
  assert.equal(shortMeasures({ front: axleM({}), rear: axleM({ m: { travel: 0.03 } }) }, AXLES, CAR).rake, '−20 mm');
  // the rake as the cell rounds it (page.js signed): never "-0"
  assert.equal(shortMeasures({ front: axleM({ m: { travel: 0.0104 } }), rear: axleM({}) }, AXLES, CAR).rake, '±0 mm');
});

test('in another language: the two short forms that have words are their own keys, the number where the translation puts it', async () => {
  i18n._useTable('ja', { 'touching, {0}%': '接触 {0}%', 'topped out, {0} N': '伸び切り {0} N' });
  try {
    const S = shortMeasures({ front: axleM({ m: { bump: { compression: 1, share: 0.12, freeAtWheel: 0 } } }),
      rear: axleM({ m: { droop: { compression: 1, force: 321, freeAtWheel: 0 } } }) }, AXLES, CAR);
    assert.deepEqual([S.bump.front, S.droop.rear], ['接触 12%', '伸び切り 321 N']);
  } finally {
    i18n._useTable(null);
  }
});

test('usable measures: both axles with every number the table shows; anything else is left out', () => {
  const M = { front: axleM({}), rear: axleM({}) };
  assert.ok(usableMeasures(M));
  assert.ok(!usableMeasures(null));
  assert.ok(!usableMeasures({ front: axleM({}) }));
  assert.ok(!usableMeasures({ front: axleM({ m: { rideHeight: NaN } }), rear: axleM({}) }));
  assert.ok(!usableMeasures({ front: axleM({}), rear: axleM({ top: { stiffness: Infinity } }) }));
  assert.ok(!usableMeasures({ front: axleM({}), rear: { ...axleM({}), m: null } }));
});

// ------------------------------------------------------------------ the page: which setup is the reference

/** refSetup with the list given: `mine` own setups by name (key: '1' + name), the defaults of the data, a run's entries. */
function refPage({ ref, current = null, mine = ['Alpha', 'Bravo'], runs = [], saveStatus = 'ready' } = {}) {
  const S = { ref, current, saveStatus, mine: mine.map(name => ({ name, time: new Date(1), values: { k: 37500 } })),
    data: { setups: [{ name: 'Gravel · Balanced', surface: 'Gravel', preset: 'Balanced', values: { k: 35000 } }] }, links: [] };
  const setupOf = src => (src.kind === 'run' ? (runs.find(e => e.key === src.key) ?? null)
    : src.kind === 'default' ? { name: src.key, values: { k: 35000 }, surface: 'Gravel' }
      : { name: S.mine.find(s => `1${s.name}` === src.key).name, values: { k: 37500 }, surface: 'Gravel' });
  const fn = run(['S', 'setupOf', 'refStanding', 'ownKey'], [S, setupOf, refStanding, s => `1${s.name}`],
    `${body('shownName')}\n${body('refSetup')}\nreturn refSetup;`);
  return { S, refSetup: fn };
}

test('refSetup: the one function that says what the reference is; none (and S.ref null) once on screen or gone', () => {
  const a = refPage({ ref: { kind: 'save', key: '1Alpha' }, current: { kind: 'default', key: 'Gravel · Balanced' } });
  assert.deepEqual(a.refSetup(), { name: 'Alpha', values: { k: 37500 }, surface: 'Gravel', kind: 'save', key: '1Alpha' });
  // a game default: the name the page shows it with (in the game's words, as the list does)
  const d = refPage({ ref: { kind: 'default', key: 'Gravel · Balanced' }, current: { kind: 'save', key: '1Alpha' } });
  assert.equal(d.refSetup().name, 'Gravel · Balanced');
  assert.deepEqual(d.S.ref, { kind: 'default', key: 'Gravel · Balanced' });
  // the player opened it
  const open = refPage({ ref: { kind: 'save', key: '1Alpha' }, current: { kind: 'save', key: '1Alpha' } });
  assert.equal(open.refSetup(), null);
  assert.equal(open.S.ref, null, 'and it stays gone when another setup is opened again');
  open.S.current = { kind: 'save', key: '2Bravo' };
  assert.equal(open.refSetup(), null);
  // deleted (or its file closed), its run closed
  assert.equal(refPage({ ref: { kind: 'save', key: '1Charlie' } }).refSetup(), null);
  const run1 = refPage({ ref: { kind: 'run', key: 'r1' } });
  assert.equal(run1.refSetup(), null);
  assert.equal(run1.S.ref, null);
  assert.equal(refPage({ ref: { kind: 'run', key: 'r1' }, runs: [{ key: 'r1', name: 'Run', values: {} }] }).refSetup().name, 'Run');
  assert.equal(refPage({ ref: null }).refSetup(), null);
});

test('an own setup is the reference only while the list shows the own tiles: a save file that could not be opened, or none, takes it away', () => {
  const alpha = { kind: 'save', key: '1Alpha' }, current = { kind: 'default', key: 'Gravel · Balanced' };
  assert.equal(refPage({ ref: alpha, current }).refSetup().name, 'Alpha');
  for (const saveStatus of ['error', 'idle']) {
    const p = refPage({ ref: alpha, current, saveStatus });
    assert.equal(p.refSetup(), null, saveStatus);
    assert.equal(p.S.ref, null, `${saveStatus}: gone, and not back when the file is read again`);
  }
  // a game default is listed whatever the file
  assert.equal(refPage({ ref: current, current: alpha, saveStatus: 'error' }).refSetup().name, 'Gravel · Balanced');
  // the same condition as the list's own tiles
  assert.match(body('renderList'), /S\.saveStatus === 'ready' \? \(mine\.length/);
  assert.match(body('refSetup'), /src\.kind === 'save' \? S\.saveStatus === 'ready' && S\.mine\.some\(/);
});

test('setRef: no question, no value changed; counted when one is set, not when it is removed or ticked again; the list, the measurements and the editor drawn again', () => {
  const S = { ref: null };
  const events = [], drawn = [];
  const setRef = run(['S', 'trackEvent', 'sameSetup', 'compute', 'renderList', 'renderMeasures', 'renderEditor', 'keepRows', '$'],
    [S, e => events.push(e), sameSetup, () => drawn.push('compute'), () => drawn.push('list'), () => drawn.push('measures'), () => drawn.push('editor'),
      fn => { drawn.push('keep'); fn(); drawn.push('kept'); }, () => null],
    `${body('setRef')}\nreturn setRef;`);
  setRef({ kind: 'save', key: '1Alpha' });
  assert.deepEqual(events, ['setups-set-reference']);
  assert.deepEqual(drawn, ['keep', 'compute', 'list', 'measures', 'editor', 'kept'], 'drawn again inside keepRows');
  setRef({ kind: 'save', key: '1Alpha' });
  assert.equal(events.length, 1, 'the same one again');
  setRef({ kind: 'default', key: 'Gravel · Balanced' });
  assert.equal(events.length, 2, 'moved: a new one is set');
  setRef(null);
  assert.equal(events.length, 2, 'removed: not counted');
  assert.equal(S.ref, null);
  for (const fn of ['setRef', 'refSetup']) {
    assert.doesNotMatch(body(fn), /confirm\(|setValue|rememberCurrent|shareGearing|writeCurrent|localStorage|setupLocked|history\./, fn);
  }
  // never kept: no other place writes it than these, and nothing stores it
  assert.deepEqual([...src.matchAll(/\n(?:async )?function (\w+)\([^]*?\n\}\n/g)].filter(m => /S\.ref = /.test(m[0])).map(m => m[1]).sort(),
    ['refSetup', 'renameInGame', 'setRef']);
  assert.doesNotMatch(body('rememberCurrent'), /ref/);
});

test('keepRows: the first row of setup values in the window stays where it is on screen; none in the window: just drawn', () => {
  /** keepRows over rows at these tops (40 px each), in a window 800 px high; -> [the id anchored on, or none; drawn]. */
  const go = tops => {
    const rows = tops.map((top, i) => ({ getBoundingClientRect: () => ({ top, bottom: top + 40 }),
      querySelector: sel => (sel === '.plabel' ? { htmlFor: `in-p${i}` } : null) }));
    const got = [];
    const keepRows = run(['$', 'window', 'anchored'],
      [sel => (sel === '#editor' ? { querySelectorAll: q => (q === '.prow' ? rows : []) } : null), { innerHeight: 800 },
        (id, fn) => { got.push(id); fn(); }],
      `${body('keepRows')}\nreturn keepRows;`);
    keepRows(() => got.push('drawn'));
    return got;
  };
  assert.deepEqual(go([-500, -45, -20, 30, 900]), ['p2', 'drawn'], 'the first one with a part in the window, also one cut at the top');
  assert.deepEqual(go([-500, -100]), ['drawn'], 'all above the window');
  assert.deepEqual(go([820, 900]), ['drawn'], 'all below it');
  assert.deepEqual(go([]), ['drawn']);
  // the same keeping as a value's field (anchored), pinned or not: no scroll when the rows did not move
  assert.match(body('anchored'), /Math\.abs\(after - before\) > 0\.5\) window\.scrollBy\(0, after - before\)/);
});

test('the × gives the focus to the checkbox of the setup that was the reference, without scrolling; a tile\'s checkbox keeps its own', () => {
  const S = { ref: { kind: 'save', key: '1Alpha' } };
  const focused = [];
  const box = ref => ({ dataset: { ref }, focus: o => focused.push([ref, o]) });
  const list = { querySelectorAll: q => (q === 'input[data-ref]' ? [box('default:Gravel · Balanced'), box('save:1Alpha')] : []) };
  const setRef = run(['S', 'trackEvent', 'sameSetup', 'compute', 'renderList', 'renderMeasures', 'renderEditor', 'keepRows', '$'],
    [S, () => {}, sameSetup, () => {}, () => {}, () => {}, () => {}, fn => fn(), sel => (sel === '#list' ? list : null)],
    `${body('setRef')}\nreturn setRef;`);
  setRef(null, { focus: { kind: 'save', key: '1Alpha' } });
  assert.deepEqual(focused, [['save:1Alpha', { preventScroll: true }]]);
  assert.equal(S.ref, null);
  setRef({ kind: 'save', key: '1Alpha' });
  setRef(null, { focus: { kind: 'save', key: '1Gone' } });
  assert.equal(focused.length, 1, 'not in the list: nothing to focus');
});

test('a rename of the reference keeps it the reference; a press on the checkbox never starts a drag of the tile', () => {
  assert.match(body('renameInGame'), /useWritten\(written\);\s*S\.ref = refRenamed\(S\.ref, key, key\.slice\(0, -old\.length\) \+ name\);/);
  assert.match(body('orderPress'), /e\.target\.closest\?\.\('\.rename, \.delete, \.refbox'\)/);
});

test('compute: the reference\'s measures with the tyres on screen and the same car; none when they throw or are not usable', () => {
  const calls = [];
  const go = (measuresOf, ref = { values: { r: 2 } }) => {
    const S = { game: CAR, axles: AXLES, current: { values: { r: 1 } }, compound: 'TS', ref: ref && { kind: 'save', key: 'x' } };
    run(['S', 'measuresOf', 'refSetup', 'usableMeasures', 'shortMeasures', 'console', 'refMeasuresKey'],
      [S, measuresOf, () => ref && { kind: 'save', key: 'x', ...ref }, usableMeasures, shortMeasures, { warn: () => calls.push('warn') }, refMeasuresKey],
      `let refCache = null;\n${body('compute')}\n${body('refMeasures')}\ncompute();`);
    return S;
  };
  const good = { front: axleM({}), rear: axleM({}) };
  const seen = [];
  const S = go(a => { seen.push(a); return a.values.r === 1 ? { own: 1 } : { ...good, car: a.car }; });
  assert.deepEqual(S.measures, { own: 1 });
  assert.equal(S.refMeasures.car, CAR);
  assert.deepEqual(seen.map(a => [a.values.r, a.compound, a.axles === AXLES]), [[1, 'TS', true], [2, 'TS', true]]);
  assert.equal(go(a => (a.values.r === 1 ? { own: 1 } : { front: axleM({ m: { camber: NaN } }), rear: axleM({}) })).refMeasures, null);
  const thrown = go(a => { if (a.values.r === 2) throw new Error('no'); return { own: 1 }; });
  assert.equal(thrown.refMeasures, null);
  assert.deepEqual(thrown.measures, { own: 1 }, 'nothing else breaks');
  assert.deepEqual(calls, ['warn']);
  assert.equal(go(() => ({ own: 1 }), null).refMeasures, null, 'no reference');
});

test('the reference\'s measures are worked out again only when the reference, its values, the tyres or the car change, not on each frame of a drag', () => {
  // the key: another setup, a rename, other values, other tyres each give another; the same ones the same
  const alpha = { kind: 'save', key: '1Alpha', name: 'Alpha', values: { k: 37500, r: 0.115 } };
  const key = refMeasuresKey(alpha, 'TS');
  assert.equal(refMeasuresKey({ ...alpha, values: { k: 37500, r: 0.115 }, name: 'other text' }, 'TS'), key, 'the same values in a new object');
  for (const [why, other] of [['another setup', refMeasuresKey({ ...alpha, kind: 'default' }, 'TS')],
    ['renamed', refMeasuresKey({ ...alpha, key: '1Alpha two' }, 'TS')],
    ['saved over, or the file read again with other values', refMeasuresKey({ ...alpha, values: { k: 40000, r: 0.115 } }, 'TS')],
    ['a value it did not have', refMeasuresKey({ ...alpha, values: { ...alpha.values, t: 0 } }, 'TS')],
    ['other tyres', refMeasuresKey(alpha, 'GS')]]) assert.notEqual(other, key, why);
  // compute, as setLive's frame and every redraw run it
  const S = { game: CAR, axles: AXLES, current: { values: { r: 1 } }, compound: 'TS', ref: { kind: 'save', key: '1Alpha' } };
  let ref = alpha;
  const worked = [];
  const compute = run(['S', 'measuresOf', 'refSetup', 'usableMeasures', 'shortMeasures', 'console', 'refMeasuresKey'],
    [S, a => { if (a.values !== S.current.values) worked.push(a.compound); return { front: axleM({}), rear: axleM({}) }; }, () => ref,
      usableMeasures, shortMeasures, console, refMeasuresKey],
    `let refCache = null;\n${body('compute')}\n${body('refMeasures')}\nreturn compute;`);
  compute();
  const first = S.refMeasures;
  for (let i = 0; i < 5; i++) { S.current.values = { r: i }; compute(); } // a drag of a value on screen
  assert.deepEqual(worked, ['TS'], 'once for all the frames');
  assert.equal(S.refMeasures, first);
  ref = { ...alpha, values: { ...alpha.values } }; compute(); // drawn again, the same setup read anew
  assert.deepEqual(worked, ['TS']);
  S.compound = 'GS'; compute();
  ref = { ...alpha, values: { k: 40000, r: 0.115 } }; compute();
  ref = { ...ref, key: '1Alpha two' }; compute();
  assert.deepEqual(worked, ['TS', 'GS', 'GS', 'GS']);
  S.game = { ...CAR }; compute();
  assert.equal(worked.length, 5, 'another car object');
  // one that cannot be worked out: said once, not on every frame
  const warned = [];
  const S2 = { game: CAR, axles: AXLES, current: { values: { r: 1 } }, compound: 'TS', ref: { kind: 'save', key: '1Alpha' } };
  const bad = run(['S', 'measuresOf', 'refSetup', 'usableMeasures', 'shortMeasures', 'console', 'refMeasuresKey'],
    [S2, a => { if (a.values !== S2.current.values) throw new Error('no'); return {}; }, () => alpha, usableMeasures, shortMeasures,
      { warn: () => warned.push(1) }, refMeasuresKey],
    `let refCache = null;\n${body('compute')}\n${body('refMeasures')}\nreturn compute;`);
  bad(); bad(); bad();
  assert.equal(S2.refMeasures, null);
  assert.equal(warned.length, 1);
  assert.match(src, /\nlet refCache = null;\n/);
});

// ------------------------------------------------------------------ the page: the tiles

/** renderList with own setups by name; `S0` over the state; -> the list's <li>s. */
function tilesOf(mine, S0 = {}, { refNow = null, setRef = () => {} } = {}) {
  let out = null;
  const time = new Date(2026, 11, 7, 14, 5);
  const S = { data: { gameVersion: '0.7', setups: [{ name: 'Tarmac · Balanced', surface: 'Tarmac', preset: 'Balanced', values: {} }], params: [] },
    current: null, links: [], saveStatus: 'ready', comp: { state: 'connected' }, saveFile: { fromGame: true }, ref: null,
    mine: mine.map(name => ({ name, version: '0.7.1.0', track: 'st', surface: 'Gravel', time })), ...S0 };
  const $ = sel => (sel === '#grid' ? { classList: { contains: () => false } } : { replaceChildren: (...k) => { out = k; } });
  run(['$', 'h', 'S', 'runEntries', 'pick', 'trackEvent', 'saveSetupValues', 'paramsFor', 'problems', 'stageName',
    'COMPANION', 'localStorage', 'canEditList', 'openRenameDialog', 'deleteClicked', 'PENCIL_ICON', 'TRASH_ICON',
    'ownInOrder', 'orderPress', 'orderDrag', 'placeOrderDrag', 'GRIP_ICON', 'gripKey', 'refSetup', 'setRef', 'refChosen'],
  [$, h, S, () => [], () => {}, () => {}, () => ({}), () => [], () => [], id => id, true, null, () => true, () => {}, () => {},
    'PENCIL', 'TRASH', () => S.mine, () => {}, null, () => {}, 'GRIP', () => {}, () => refNow, setRef, refChosen],
  `${body('shownName')}\n${body('gripButton')}\n${body('renderList')}\nreturn renderList;`)();
  return { lis: find(out[1], n => n.tag === 'li'), time, S };
}

test('the tiles: a reference checkbox on every tile, last of the small buttons; ticked on the reference with its coloured edge; disabled on the setup on screen', () => {
  const t = tilesOf(['Alpha', 'Bravo']);
  const boxes = t.lis.map(li => li.kids.at(-1));
  assert.deepEqual(boxes.map(b => [b.tag, b.attrs.class, b.attrs.title]), Array(3).fill(['label', 'rowact refbox', 'Set as reference setup']));
  const input = boxes[1].kids[0];
  assert.deepEqual([input.tag, input.attrs.type, input.attrs.title, input.attrs['aria-label'], input.attrs['data-ref'], input.attrs.checked, input.attrs.disabled],
    ['input', 'checkbox', 'Set as reference setup', 'Set as reference setup', `save:${t.time.getTime()}Alpha`, false, null]);
  assert.deepEqual(t.lis[1].kids.map(k => k.attrs.class), ['', 'rowact grip', 'rowact rename', 'rowact delete', 'rowact refbox'],
    'the tile\'s button, the grip, rename, delete, then the checkbox at the far right');
  assert.equal(boxes[0].kids[0].attrs['data-ref'], 'default:Tarmac · Balanced');
  // a reference and a setup on screen
  const key = `${t.time.getTime()}Bravo`;
  const set = [];
  const r = tilesOf(['Alpha', 'Bravo'], { ref: { kind: 'save', key }, current: { kind: 'default', key: 'Tarmac · Balanced' } },
    { refNow: { kind: 'save', key, name: 'Bravo' }, setRef: x => set.push(x) });
  const [onScreen, alpha, bravo] = r.lis;
  assert.equal(bravo.attrs.class, 'ordered editable isref');
  assert.equal(alpha.attrs.class, 'ordered editable');
  assert.equal(bravo.kids.at(-1).attrs.class, 'rowact refbox on');
  assert.equal(bravo.kids.at(-1).kids[0].attrs.checked, true);
  assert.equal(onScreen.kids.at(-1).attrs.class, 'rowact refbox self');
  assert.equal(onScreen.kids.at(-1).kids[0].attrs.disabled, true);
  assert.equal(onScreen.attrs.class, null);
  // ticking another tile moves it there; unticking its own removes it
  alpha.kids.at(-1).kids[0].attrs.onchange({ target: { checked: true } });
  bravo.kids.at(-1).kids[0].attrs.onchange({ target: { checked: false } });
  assert.deepEqual(set, [{ kind: 'save', key: `${t.time.getTime()}Alpha` }, null]);
  // the checkbox is the tile's sibling, never inside the button that picks the setup
  for (const li of r.lis) assert.equal(find(li.kids[0], n => n.tag === 'input').length, 0);
});

test('the tiles\' look: the checkbox 5 px from the right, the other buttons one place to the left, the name line clear of them', () => {
  const px = sel => Number(/right:(\d+)px/.exec(rule(sel))[1]);
  assert.deepEqual(['refbox', 'delete', 'rename', 'grip'].map(k => px(`.setlist li .rowact.${k}`)), [5, 27, 49, 71]);
  assert.equal(rule('.setlist li .t'), 'padding-right:26px');
  assert.equal(rule('.setlist li.editable .t'), 'padding-right:72px');
  assert.equal(rule('.setlist li.ordered .t'), 'padding-right:94px');
  assert.equal(rule('.setlist li'), 'position:relative');
  const input = rule('.setlist li .refbox input');
  for (const part of ['width:12px', 'height:12px', 'accent-color:var(--accent)']) assert.ok(input.split(';').includes(part), part);
  assert.equal(rule('.setlist li .rowact.refbox.on'), 'opacity:1');
  assert.match(rule('.setlist li .rowact.refbox.self'), /^opacity:\.18;/);
  assert.equal(rule('.setlist li.isref > button:first-child'), 'box-shadow:inset 3px 0 0 var(--accent-edge)');
});

test('the list drawn again (the companion app\'s poll) gives the focus back to the checkbox that had it', () => {
  const list = body('renderList');
  const before = list.indexOf("const focusedRef = active?.closest?.('.refbox') ? active.dataset.ref : null;"), drawn = list.indexOf('el.replaceChildren(toggle,');
  const after = list.indexOf("if (focusedRef !== null) [...el.querySelectorAll('input[data-ref]')].find(i => i.dataset.ref === focusedRef)?.focus({ preventScroll: true });");
  assert.ok(before > 0 && drawn > before && after > drawn);
  assert.match(list, /const active = el\.ownerDocument\?\.activeElement;/);
});

// ------------------------------------------------------------------ the page: the rows of setup values

/** renderEditor with a reference (`ref`, refSetup's answer) or none; -> its elements. */
function editorOf(params, values, { ref = null, errors = {}, notes = {}, problemsOf = () => [] } = {}) {
  let out = null;
  const S = { current: { kind: 'default', name: 'N', base: values, values }, data: { gameVersion: '0.7', compounds: [{ id: 'TS', label: 'Tarmac Soft' }], setups: [] },
    compound: 'TS', errors, notes, ref: ref && { kind: ref.kind, key: ref.key } };
  const asked = [], classes = {};
  run(['S', 'h', '$', 'P', 'changed', 'problems', 'document', 'setupLocked', 'isNumeric', 'check', 'decimals', 'format', 'control',
    'setValue', 'rememberCurrent', 'shareGearing', 'renderAll', 'pinSoon', 'refSetup', 'refValueText', 'sameValue', 'setRef'],
  [S, h, () => ({ replaceChildren: (...k) => { out = k; }, classList: { toggle: (c, on) => { classes[c] = on; } } }), () => params, () => new Set(), problemsOf,
    { activeElement: null, getElementById: () => null }, () => false, isNumeric, check, decimals, format,
    (p, opts) => { asked.push([p.id, opts]); return h('ctl'); }, () => {}, () => {}, () => {}, () => {}, () => {}, () => ref,
    refValueText, sameValue, (...x) => asked.push(['setRef', ...x])],
  `${body('shownName')}\n${body('tyrePicker')}\n${body('renderEditor')}\nreturn renderEditor;`)();
  const rows = find({ kids: out }, n => n.attrs?.class?.split(' ')[0] === 'prow');
  return { out, rows, asked, classes, head: find({ kids: out }, n => n.attrs?.class === 'refhead')[0] };
}

const gear = { id: 'g', label: 'Gear Set', section: 'Gearbox', kind: 'option', options: [{ id: 'G1', label: '1' }, { id: 'G2', label: '2' }] };
const k = { ...spring, section: 'Suspensions' }, r = { ...ring, section: 'Suspensions' }, toe = { ...free, id: 't', section: 'Wheels' };

test('the rows: name, control, the reference\'s value, reset; the reference\'s value grey and dimmer when the same, "—" without one', () => {
  const values = { g: 'G1', k: 57700, r: 0.115, t: 0.1 };
  // no reference: the third cell is empty, and the line above the sections is there, empty
  const none = editorOf([gear, k, r, toe], values);
  assert.deepEqual(none.rows.map(row => row.kids.map(c => c.attrs.class ?? c.tag)), Array(4).fill(['pname', 'pctl', 'pref', 'span']));
  assert.deepEqual(none.rows.map(row => row.kids[2].kids), [[], [], [], []]);
  assert.equal(ser(none.head), '<div.refhead><span.refgap></span><span.refname></span></div>');
  assert.equal(none.out.indexOf(none.head), 2, 'after the tyres, before the first section');
  assert.deepEqual(none.classes, { locked: false, hasref: false });
  // a reference
  const ref = { kind: 'save', key: '1Bravo', name: 'Bravo', values: { g: 'G2', k: 57700, r: 0.1150000001 } };
  const on = editorOf([gear, k, r, toe], values, { ref });
  const cells = on.rows.map(row => row.kids[2].kids[0]);
  assert.deepEqual(cells.map(c => [c.attrs.class, text(c), c.attrs.title, c.attrs['data-v'] ?? null]), [
    ['refv', '2', 'Bravo: 2', null],
    ['refv same', '57700', 'Bravo: 57700', '57700'],
    ['refv same', '0.115', 'Bravo: 0.115', '0.1150000001'],
    ['refv', '—', 'Bravo: —', null],
  ]);
  // its name and the × that removes it, at the reference's column
  assert.equal(ser(on.head), '<div.refhead><span.refgap></span><span.refname>Reference: <b>Bravo</b><button.refx>×</button></span></div>');
  assert.deepEqual(on.classes, { locked: false, hasref: true }, 'the editor says a reference stands (its column, app.css)');
  const x = find(on.head, n => n.tag === 'button')[0];
  assert.deepEqual([x.attrs.type, x.attrs.title, x.attrs['aria-label']], ['button', 'Remove the reference', 'Remove the reference']);
  assert.equal(find(on.head, n => n.tag === 'b')[0].attrs.title, 'Bravo');
  x.attrs.onclick();
  assert.deepEqual(on.asked.at(-1), ['setRef', null, { focus: { kind: 'save', key: '1Bravo' } }], 'removed; the focus to its tile\'s checkbox');
  // the measurements beside the value are gone in both
  assert.ok(!src.includes('hintFor('));
});

test('an error or a note: one line under the setting\'s name, its whole text in its title, the field red and tied to it; nothing in the other cells', () => {
  const values = { k: 57700, r: 0.115, t: 0.1 };
  const e = editorOf([k, r, toe], values, { errors: { k: 'Not a number' }, notes: { r: 'Rounded to 0.115', k: 'hidden by the error' },
    problemsOf: () => [{ id: 't', error: 'Not on the step grid' }, { id: 'k', error: 'second' }] });
  const names = e.rows.map(row => row.kids[0].kids.map(ser));
  assert.deepEqual(names, [
    ['<label.plabel>Spring Stiffness Front</label>', '<span.perr>Not a number</span>'],
    ['<label.plabel>Adjuster Ring Front</label>', '<span.pnote>Rounded to 0.115</span>'],
    ['<label.plabel>Toe Front</label>', '<span.perr>Not on the step grid</span>'],
  ]);
  const lines = e.rows.map(row => row.kids[0].kids[1].attrs);
  assert.deepEqual(lines.map(a => [a.id, a.title]), [['pline-k', 'Not a number'], ['pline-r', 'Rounded to 0.115'], ['pline-t', 'Not on the step grid']]);
  // the control knows: red and invalid for an error (typed or not legal), described by the line either way
  assert.deepEqual(e.asked, [['k', { bad: true, line: 'pline-k' }], ['r', { bad: false, line: 'pline-r' }], ['t', { bad: true, line: 'pline-t' }]]);
  assert.deepEqual(e.rows.map(row => row.kids[2].kids), [[], [], []], 'the reference\'s cell stays the reference\'s');
  const plain = editorOf([k], values);
  assert.deepEqual(plain.rows[0].kids[0].kids.map(ser), ['<label.plabel>Spring Stiffness Front</label>']);
  assert.deepEqual(plain.asked, [['k', { bad: false, line: null }]]);
});

test('control: the red border and aria-invalid for an error the row says, aria-describedby the line under the name', () => {
  const S = { current: { values: { k: 40000, pads: 'a' }, base: { k: 40000 } }, errors: {}, notes: {} };
  const control = run(['S', 'h', 'setupLocked', 'options', 'decimals', 'step', 'parse', 'setValue', 'renderEditor', 'rangeTip', 'scrubbable',
    'isNumeric', 'requestAnimationFrame', 'document'],
  [S, h, () => false, () => [{ id: 'a', label: 'Soft' }], decimals, () => 0, () => ({}), () => {}, () => {}, () => '', () => {}, isNumeric, () => {}, {}],
  `${body('control')}\nreturn control;`);
  const field = c => c.kids[1].kids[0].attrs;
  const bad = field(control(spring, { bad: true, line: 'pline-k' }));
  assert.deepEqual([bad.class, bad['aria-invalid'], bad['aria-describedby']], ['num bad', 'true', 'pline-k']);
  const good = field(control(spring, { bad: false, line: 'pline-k' }));
  assert.deepEqual([good.class, good['aria-invalid'], good['aria-describedby']], ['num', null, 'pline-k']);
  S.errors.k = 'Not a number';
  assert.equal(field(control(spring)).class, 'num bad', 'called alone: a typed error, as before');
  const sel = control({ ...pads, options: [{ id: 'a', label: 'Soft' }] }, { bad: true, line: 'pline-pads' }).attrs;
  assert.deepEqual([sel.class, sel['aria-invalid'], sel['aria-describedby']], ['bad', 'true', 'pline-pads'], 'a select with an error: the red border too');
  const fine = control({ ...pads, options: [{ id: 'a', label: 'Soft' }] }, { bad: false, line: null }).attrs;
  assert.deepEqual([fine.class, fine['aria-invalid'], fine['aria-describedby']], [null, null, null]);
  assert.equal(rule('.pctl select.bad'), 'border-color:var(--warn);color:var(--warn-text)');
});

test('setLive: the reference\'s value follows a drag at once, dimmer while the two are the same', () => {
  const live = body('setLive');
  assert.match(live, /const ref = row\.querySelector\('\.refv'\);\s*if \(ref\) ref\.classList\.toggle\('same', sameValue\(p, v, ref\.dataset\.v === undefined \? undefined : Number\(ref\.dataset\.v\)\)\);\s*if \(liveFrame\) return;/);
  assert.doesNotMatch(live, /hint/);
});

test('the rows\' look: fixed columns and height; the line under the name one line of 11 px; the reference\'s value small, grey, cut', () => {
  const prow = rule('.prow');
  assert.match(prow, /grid-template-columns:minmax\(140px,190px\) 192px minmax\(0,1fr\) 44px;/);
  assert.match(prow, /min-height:41px;box-sizing:border-box/);
  assert.equal(rule('.refhead'), 'display:flex;container:refline / inline-size;height:16px;margin:10px 0 -10px');
  // the gap before the name is the name and control columns with a reference (the name's 140 to 190 px, 192 px, two gaps);
  // it gives up its width first, then the name is cut
  assert.equal(rule('.refgap'), 'flex:0 1 calc(clamp(140px, 100cqw - 350px, 190px) + 220px);min-width:0');
  assert.match(rule('.refname'), /^flex:none;max-width:100%;display:flex;/);
  assert.match(rule('.refname b'), /^min-width:0;overflow:hidden;text-overflow:ellipsis;/);
  const line = rule('.perr,.pnote');
  for (const part of ['display:block', 'font-size:11px', 'white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis']) assert.ok(line.split(';').includes(part), part);
  assert.equal(rule('.perr'), 'color:var(--warn-text)');
  assert.equal(rule('.pnote'), 'color:var(--muted-text);font-style:italic');
  const refv = rule('.refv');
  for (const part of ['font:12px "SF Mono",Menlo,Consolas,monospace', 'color:var(--muted-text)', 'white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis']) {
    assert.ok(refv.split(';').includes(part), part);
  }
  assert.equal(rule('.refv.same'), 'opacity:.42');
  assert.equal(rule('.pname'), 'display:flex;flex-direction:column;justify-content:center;min-width:0');
  // narrow screens: the reference's value on the row's second line
  const narrow = css.slice(css.indexOf('@media (max-width:900px){\n  .setgrid'));
  const small = narrow.slice(0, narrow.indexOf('\n}\n'));
  assert.match(small, /\.prow \.pref\{grid-column:1 \/ -1\}/);
  assert.match(small, /\.refgap\{display:none\}/, 'the name at the left, over the reference\'s value');
});

test('with a reference: its column at least 72 px, the name\'s gives up room first; under 490 px of editor its value goes under the control in every row; without one, nothing changes', () => {
  const at = css.indexOf('\n@media (min-width:901px){\n  .editor.hasref');
  assert.ok(at > 0);
  const block = css.slice(at, css.indexOf('\n}\n', at) + 3);
  assert.equal(block, `
@media (min-width:901px){
  .editor.hasref .prow{grid-template-columns:minmax(140px,190px) 192px minmax(72px,1fr) 44px}
  .editor.hasref .psection{container:setrows / inline-size}
  @container setrows (max-width:489.98px){
    .editor.hasref .prow{grid-template-columns:minmax(0,1fr) 192px 44px;min-height:62px}
    .editor.hasref .prow > .pref{grid-column:2 / -1;grid-row:2}
    .editor.hasref .prow > :last-child{grid-column:3;grid-row:1}
  }
  @container refline (max-width:489.98px){
    .editor.hasref .refgap{flex-basis:calc(100cqw - 250px)}
  }
}
`);
  // 490 px: the four columns at their least and the three gaps
  assert.equal(140 + 192 + 72 + 44 + 3 * 14, 490);
  // the gap before "Reference:" is what the columns before the reference's take: 140 to 190 px + 14 + 192 + 14 at 490 px and
  // over (the name gets 100cqw - 350 px of it, 192 + 72 + 44 + 42 = 350), the name column + 14 under it (100cqw - 264 + 14)
  assert.equal(192 + 72 + 44 + 42, 350);
  assert.equal(14 + 192 + 14, 220);
  assert.equal(192 + 44 + 2 * 14 - 14, 250);
  // without a reference the rows are as they were: the rule of every row, and no other rule names .prow outside these
  assert.match(rule('.prow'), /^display:grid;grid-template-columns:minmax\(140px,190px\) 192px minmax\(0,1fr\) 44px;gap:6px 14px;/);
  const other = [...css.matchAll(/[^{}\n]*\.prow[^{}]*\{/g)].map(m => m[0].trim()).filter(sel => !sel.startsWith('.editor.hasref'));
  assert.deepEqual(other, ['.prow{', '.prow.changed .plabel::after{', '.prow{', '.prow .pref{', '.prow .reset{']);
  assert.equal(css.split('container-type').length - 1, 1, 'the 3D view\'s, as before; the two new containers are named');
});

// ------------------------------------------------------------------ the page: the measurements

/** measureRows with the setup's measures and the reference's (none: null); -> each row as its cells' strings. */
function measureRowsOf(M, R) {
  const S = { measures: M, refMeasures: R, axles: AXLES, game: CAR };
  const TIPS = run(['h'], [h], `${constant('lead')}${constant('TIPS')}return TIPS;`);
  const rows = run(['S', 'h', 'tip', 'TIPS', 'signed', 'mm', 'rakeOf', 'rideFrequency', 'shortMeasures'],
    [S, h, () => h('tip'), TIPS, run([], [], `${constant('signed')}return signed;`), run([], [], `${constant('mm')}return mm;`), givenJs.rakeOf, rideFrequency, shortMeasures],
    `${body('measureRows')}\nreturn measureRows;`)();
  return rows.map(row => row.kids.slice(1).map(ser));
}

test('measureRows with a reference: every value cell has the reference\'s short form under it, dimmer when the same; without one, as before', () => {
  const M = { front: axleM({ m: { bump: { compression: 0, freeAtWheel: 0.063 }, droop: { compression: 0, freeAtWheel: 0.056 } } }), rear: axleM({}) };
  const R = { front: axleM({ m: { bump: { compression: 0.002, share: 0.12, force: 900, freeAtWheel: 0 }, droop: { compression: 0, freeAtWheel: 0.05 },
    rideHeight: 0.11, wheelRate: 70000 } }), rear: axleM({ m: { travel: 0.011 } }) };
  const without = measureRowsOf(M, null);
  assert.ok(without.every(cells => cells.every(c => !c.includes('mref'))));
  const rows = measureRowsOf(M, R);
  const under = cell => /<span\.mref(\.same)?>([^<]*)<\/span><\/td>$/.exec(cell).slice(1);
  assert.deepEqual(rows.map(cells => cells.map(under)), [
    [['.same', '600 kg (55 %)'], ['.same', '500 kg (45 %)']],
    [[undefined, '110 mm'], ['.same', '123 mm']],
    [[undefined, '−1 mm']],
    [[undefined, 'touching, 12%'], ['.same', '—']],
    [[undefined, '50 mm (100%)'], ['.same', '—']],
    [[undefined, '70.0 kN/m'], ['.same', '50.0 kN/m']],
    [['.same', '0.58'], ['.same', '0.58']],
    [[undefined, '1.70 Hz'], ['.same', `${rideFrequency(50000, 230).toFixed(2)} Hz`]],
    [['.same', '-2.50°'], ['.same', '-2.50°']],
    [['.same', '0.00°'], ['.same', '0.00°']],
    [['.same', '205/65 R15'], ['.same', '205/65 R15']],
    [['.same', '250 kN/m'], ['.same', '250 kN/m']],
    [['.same', '300 × 28 mm'], ['.same', '300 × 28 mm']],
  ]);
  // the cell above keeps what it had; the rake's second line in its wide cell
  assert.equal(rows[3][0], '<td>63 mm (53%) of wheel travel free<span.mref>touching, 12%</span></td>');
  assert.equal(rows[2][0], '<td>±0 mm<span.dim> (level)</span><span.mref>−1 mm</span></td>');
});

test('renderMeasures with a reference: a grey square and its name under the heading; the warnings stay the setup\'s own', () => {
  const panel = S0 => {
    let out = null;
    run(['S', 'h', '$', 'measureRows', 'stopWarnings', 'APPROX', 'setPinMeasures', 'cap', 'pinSoon', 'refSetup'],
      [S0, h, () => ({ replaceChildren: (...k) => { out = k; } }), () => [], () => [], 'A', () => {}, givenJs.cap, () => {}, () => ({ name: 'Bravo' })],
      `${body('renderMeasures')}\nreturn renderMeasures;`)();
    return out.map(ser);
  };
  const M = { front: axleM({}), rear: axleM({}) };
  assert.deepEqual(panel({ measures: M, refMeasures: M }).slice(0, 3), ['<div.mhead><h2>Measurements</h2><label.exag.pinbox><input></input>Pin</label></div>',
    '<p.mlegend><i></i>Bravo (reference)</p>', '<p.cap>Worked out from the car\'s geometry in the game files.</p>']);
  assert.equal(panel({ measures: M, refMeasures: null })[1], '<p.cap>Worked out from the car\'s geometry in the game files.</p>', 'without one: as before');
  assert.match(rule('.mref'), /^display:block;font-size:11px;color:var\(--muted-text\);opacity:\.85;/);
  assert.equal(rule('.mref.same'), 'opacity:.4');
  assert.match(rule('.mlegend i'), /width:9px;height:9px;background:var\(--muted-text\)/);
});

test('the Weight on the axle row has its "?": four sentences, in every language', () => {
  const TIPS = run(['h'], [h], `${constant('lead')}${constant('TIPS')}return TIPS;`);
  assert.deepEqual(TIPS.weight, ['The weight on each axle with fuel and crew. It is the same for every setup of this car. '
    + 'Raising or lowering one end tilts the body and moves a very small part of the weight to the other axle. The page leaves that out to keep the model simple.']);
  assert.match(body('measureRows'), /tr\('\{0\} kg in all with fuel and crew', all\), TIPS\.weight, 'weight'\)/);
});

test('the Toe row\'s "?" no longer speaks of degrees beside the Toe setting: the setting is a length, this the angle it gives', () => {
  const TIPS = run(['h'], [h], `${constant('lead')}${constant('TIPS')}return TIPS;`);
  assert.deepEqual(TIPS.toe, ['The toe each wheel really has where the car rests with this setup. '
    + 'The Toe setting is a length in metres; this is the angle it gives. The angle also changes a little with the height the car sits at.']);
  // in another language: each sentence its own key
  i18n._useTable('de', { 'The Toe setting is a length in metres; this is the angle it gives.': 'Länge.', 'The angle also changes a little with the height the car sits at.': 'Höhe.' });
  try {
    const de = run(['h'], [h], `${constant('lead')}${constant('TIPS')}return TIPS;`);
    assert.match(de.toe[0], /Länge\. Höhe\.$/);
  } finally {
    i18n._useTable(null);
  }
});

test('the new texts are in all six languages, the ones that went are gone from them', () => {
  const added = ['Set as reference setup', 'Reference: {0}', 'Remove the reference', '{0} (reference)', 'touching, {0}%', 'topped out, {0} N',
    'The weight on each axle with fuel and crew.', 'It is the same for every setup of this car.',
    'Raising or lowering one end tilts the body and moves a very small part of the weight to the other axle.',
    'The page leaves that out to keep the model simple.',
    'The Toe setting is a length in metres; this is the angle it gives.', 'The angle also changes a little with the height the car sits at.'];
  const gone = ['{0} ride height', '{0} ride height, {1}', 'on the bump stop', '{0} kN/m at the wheel', '{0}° at ride height', 'no toe',
    '{0}° out per wheel, {1}° total', '{0}° in per wheel, {1}° total',
    'The degrees shown next to the Toe setting are for the height the car was designed to sit at.',
    'Higher or lower than that, the suspension turns the wheel in or out a little, so the two numbers can differ slightly.'];
  for (const key of gone) assert.ok(!src.includes(`'${key}'`), `nothing uses ${key}`);
  for (const l of ['de', 'es', 'fr', 'it', 'ja', 'zh']) {
    const t = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    for (const key of added) {
      assert.ok(t[key], `${l}: ${key}`);
      assert.equal((t[key].match(/\{0\}/g) ?? []).length, (key.match(/\{0\}/g) ?? []).length, `${l}: ${key}`);
    }
    for (const key of gone) assert.ok(!(key in t), `${l}: ${key}`);
    assert.doesNotMatch(Object.entries(t).filter(([key]) => added.includes(key)).map(([, v]) => v).join('\n'), /average|moyenne|Durchschnitt|promedio|media\b|平均/i);
  }
});

test('nothing is kept: S.ref is never written to the address, the browser or the shared record', () => {
  assert.match(src, /\n {2}ref: null, refMeasures: null,\n/);
  for (const fn of ['rememberCurrent', 'restoreCurrent', 'shareHash', 'shareGearing', 'keepSave']) assert.doesNotMatch(body(fn), /S\.ref\b/, fn);
  assert.ok(!/localStorage\.[a-zA-Z]+\([^)]*ref/i.test(src.replace(/REF/g, '')), 'no stored key about it');
});
