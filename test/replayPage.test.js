// The Setups page's replay of a recorded run (js/setups/page.js), read as text like
// companionPage.test.js does: the page needs a browser to work, these rules do not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as i18n from '../js/i18n.js';
import * as setupList from '../js/setups/setupList.js';
import { charUnits } from '../js/svg.js';
import { playKey, clickUndo, fastDoubleClick } from '../js/setups/telemetry.js';
import * as T from '../js/setups/telemetry.js';
import { arrowHitAt, hitForceText } from '../js/setups/hits.js';

const src = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');
const tele = readFileSync(new URL('../js/setups/telemetry.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');

// page.js's functions call tr and the other helpers they take from js/i18n.js: a harness made with
// pageFunction (as new Function: the names, then the code) gets the real ones
const I18N = ['tr', 'sentences', 'withNodes', 'dateLocale', 'isWide', 'gameText', 'wideFonts'];
// and what it takes from js/setups/setupList.js to read a default or own setup and draw the list's tiles (as the Gearing calculator tab does)
const LIST = ['defaultSetup', 'ownSetup', 'defaultTitle', 'defaultLine', 'ownLines', 'listToggle', 'tile'];
const pageFunction = (...args) => new Function(...I18N, ...LIST,
  `return function (${args.slice(0, -1).join(', ')}) {\n${args.at(-1)}\n};`)(...I18N.map(n => i18n[n]), ...LIST.map(n => setupList[n]));

/** A top-level function's source, from `function name(` to its closing brace at column 0. */
function body(name) {
  const m = new RegExp(`\\n(?:async )?function ${name}\\(`).exec(src);
  assert.ok(m, `function ${name} exists`);
  return src.slice(m.index, src.indexOf('\n}\n', m.index) + 2);
}

// drive round 160 fix 1: what a harness of a function that ends a demo's fetch needs: the page's own abortDemo and the variable it reads
const DEMO_PRELUDE = () => `let demoAbort = null;\n${body('abortDemo')}\n`;

/**
 * Round 88: page.js's code as it reads in English, for the rules below that look for an approved text in the code. A
 * `tr` of one literal (no value) is that literal, and `sentences` of such `tr`s the one text they make, written as a
 * literal in single quotes. Each replacement is checked against what the real tr and sentences give in English, so it
 * is the text the page shows. Every other piece of code is left as it is.
 */
const TR_LITERAL = String.raw`tr\((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\)`;
function shown(code) {
  const literal = text => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const english = call => {
    const text = new Function('tr', 'sentences', `return ${call};`)(i18n.tr, i18n.sentences);
    assert.equal(typeof text, 'string', call);
    return literal(text);
  };
  return code.replace(new RegExp(String.raw`\bsentences\(\s*${TR_LITERAL}(?:,\s*${TR_LITERAL})*\s*\)`, 'g'), english)
    .replace(new RegExp(String.raw`\b${TR_LITERAL}`, 'g'), english)
    // a space and a label joined (' ' + tr('G chart') after a span): the one literal they make
    .replace(/' ' \+ ('(?:[^'\\]|\\.)*')/g, (_, text) => literal(` ${new Function(`return ${text};`)()}`));
}
/** The whole page as it reads in English (shown). */
const srcShown = shown(src);
/** Round 88: the lines of the table's help panel, a run loaded ('run') or not ('rest'), as the page makes them. */
const readoutHelp = mode => pageFunction(`${body('readoutHelpLines')}\n${body('readoutTexts')}\nreturn readoutHelpLines;`)()(mode);
/** The same, as round 87's constants held them: the first lines of each mode, and the lines both modes share. */
// fix 1 of round 98: a line can be a list of texts and { strong } parts: here as the text it shows
const helpText = item => [item].flat().map(k => (typeof k === 'string' ? k : k.strong)).join('');
// (round 102: the lines after the first are the panel's, its headings { head } left out here)
const READOUT_HELP = () => ({ rest: readoutHelp('rest').slice(0, 1).map(helpText), run: readoutHelp('run').slice(0, 2).map(helpText),
  common: readoutHelp('rest').slice(1).filter(k => !k.head).map(helpText) });

// round 102: the panel of values takes its words and its details' widths from panelWords (the old table's readoutWords is
// gone); these are its declarations, and what it gives, run as the page runs it
const PANEL_WORDS = () => `${['SQUASH_CH', 'STIFFNESS_WIDEST', 'SLIP_MOST'].map(n => src.match(new RegExp(`\\nconst ${n} = [^\\n]*\\n`))[0]).join('')}`
  + `let panelLook = null;\n${body('headBreaks')}\n${body('bestBreak')}\n${body('headUnits')}\n${body('panelWords')}\n`;
const panelLook = () => pageFunction('charUnits', `${PANEL_WORDS()}return panelWords();`)(charUnits);

test('every text of the replay is the approved wording, exactly', () => {
  for (const text of [
    'Open a run file, or connect the companion app to replay your latest runs.',
    'This companion app is too old for replays. Get the current one.',
    'Replay is not available for this car yet.',
    'This is the recorded motion drawn with your edited setup, not a prediction of how the car would drive.',
    'The companion app could not hand over the runs. Try again, or restart the app.',
    'Close this run',
    'Replay a run',
    'Close',
  ]) assert.ok(shown(src).includes(`'${text}'`), text);
  // round 96: the check's warning, three keys joined by sentences (task 4: its first key kept in a const, so the text is
  // the function's)
  assert.equal(pageFunction(`${body('checkText')}; return checkText;`)()({ state: 'off' }),
    'This is most likely not the setup you drove. The replay may not be exact. Select the setup you drove in the list on the left.');
  // the ones with a value in them
  // the line of another car's run: its fallback sentence lives with the function that builds the line
  assert.ok(tele.includes("tr('{0}: replay is not available for this car yet.', carModel)"));
  // round 88: two keys, the first with the setup's name and the tyres; round 96: the second only without the warning
  // round 92: the setup's name as shown (a default setup's in the game's words)
  assert.match(src, /const drawnWith = tr\('Drawn with the setup and tyres selected here: "\{0\}", \{1\}\.', shownName\(S\.current\), tyres\);/);
  assert.match(src, /const drawn = setupOff\(R\.check\) \? drawnWith : sentences\(drawnWith, tr\('Select what you drove in this run\.'\)\);/);
  // the wording the owner replaced does not come back
  for (const gone of ['It fits this recording', 'the springs sit', 'no standstill to check', 'It does not fit this recording']) {
    assert.ok(!src.includes(gone), gone);
  }
  assert.doesNotMatch(src, /title: '[^']*press and lift/);
});

test('the README says the red box warns, not whether the setup fits', () => {
  // as one line of text: the paragraph is wrapped in the file
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('and a red box over the picture warns when that is most likely not the setup that was driven (the check sees the adjuster ring, the spring rate, the anti-roll bars and the brake bias only)'));
  // task 4: the brake bias alone
  assert.ok(readme.includes('When only the brake bias differs, the warning is its first sentence alone and nothing is greyed: the bias does not change the replay.'));
  assert.ok(readme.includes('the file holds no setup, unless only the brake bias differs.'));
  assert.ok(!readme.includes('says whether that setup fits'));
  // round 96: what the warning also says, and that it is shown whole
  assert.ok(readme.includes('Otherwise the warning also says that the replay may not be exact and to select the setup that was driven in the list on the left, and it is always shown whole: where it does not fit on one line it wraps onto more.'));
});

test('a list or a load that fails shows one fixed line; the detail goes to the console', () => {
  assert.doesNotMatch(src, /RL\.error/);
  const list = shown(body('replayList'));
  assert.match(list, /RL\.state === 'failed'\) \{\s*return h\('p', \{ class: 'replayline bad' \},\s*'The companion app could not hand over the runs\. Try again, or restart the app\.'\)/);
  for (const name of ['openReplayList', 'loadRun']) {
    const b = body(name);
    const failed = b.indexOf("'failed'");
    assert.ok(failed > 0, name);
    assert.match(b.slice(failed - 200, failed + 200), /console\.warn\([^)]*\be\)/, `${name} warns with the error`);
  }
});

test('the check\'s warning is not repeated under the timeline: its box over the replay\'s picture holds it', () => {
  assert.doesNotMatch(body('replayLines'), /checkText/);
  // the box: right over the view's stage in the view's panel, an alert for screen readers, hidden at first
  assert.match(src, /h\('div', \{ class: 'panel viewpanel' \},\s*(?:\/\/[^\n]*\n\s*)*h\('div', \{ class: 'setupalert', id: 'setupalert', role: 'alert', hidden: true \}\),\s*(?:\/\/[^\n]*\n\s*)*h\('div', \{ class: 'viewstage' \}/);
  // set again with the replay's row and after each rebuild of the replay (a setup chosen), not in the frame's other steps
  assert.match(body('renderReplayBar'), /^\s*function renderReplayBar\(\) \{\s*showSetupAlert\(\);/);
  assert.match(body('replayFrame'), /rebuildReplay\(\);\s*showSetupAlert\(\);/);
  assert.equal((body('replayFrame').match(/showSetupAlert\(/g) ?? []).length, 1);
});

test('the alert box shows the check\'s words, set only when they change, and hides without them', () => {
  const box = { hidden: true, textContent: '', sets: 0, order: [] };
  const el = new Proxy(box, { set(o, k, v) { if (k === 'textContent') { o.sets++; o.order.push(`text:${v ? 'words' : ''}`); } if (k === 'hidden') o.order.push(`hidden:${v}`); o[k] = v; return true; } });
  const show = check => pageFunction('S', 'document', 'tr', 'sentences', 'RP', 'window',
    `${body('checkText')}\n${body('showSetupAlert')}\n${body('alertOutOfSight')}\nreturn showSetupAlert();`)(
    { replay: check === undefined ? null : { check } }, { getElementById: id => (id === 'setupalert' ? el : null) }, t => t, (...a) => a.join(' '),
    { reveal: false }, {});
  show({ state: 'off', bias: 'fits' });
  assert.equal(box.hidden, false);
  assert.equal(box.textContent, 'This is most likely not the setup you drove. The replay may not be exact. Select the setup you drove in the list on the left.');
  // shown before its words go in, so a screen reader reads them
  assert.deepEqual(box.order, ['hidden:false', 'text:words']);
  // the same words again (every render): not set again, so not read again
  show({ state: 'off', bias: 'fits' });
  assert.equal(box.sets, 1);
  // the brake bias alone: the first sentence
  show({ state: 'fits', bias: 'off' });
  assert.equal(box.textContent, 'This is most likely not the setup you drove.');
  assert.equal(box.hidden, false);
  // a setup that fits, or no run: emptied, then hidden
  box.order.length = 0;
  show({ state: 'fits', bias: 'fits' });
  assert.deepEqual([box.hidden, box.textContent, box.order], [true, '', ['text:', 'hidden:true']]);
  show(undefined);
  assert.deepEqual([box.hidden, box.textContent], [true, '']);
});

test('the alert box is scrolled to once, when a run just opened warns and the box is not all inside the window', () => {
  // the rule, with a made-up window 720 px high
  const out = pageFunction('rect', 'height', `${body('alertOutOfSight')}\nreturn alertOutOfSight(rect, height);`);
  assert.equal(out({ top: 0, bottom: 60 }, 720), false, 'at the top');
  assert.equal(out({ top: 600, bottom: 720 }, 720), false, 'just inside');
  assert.equal(out({ top: 680, bottom: 740 }, 720), true, 'its foot below the window');
  assert.equal(out({ top: -10, bottom: 50 }, 720), true, 'its head above it');
  assert.equal(out({ top: -600, bottom: -540 }, 720), true, 'scrolled past');
  // showSetupAlert with the box at `top`, 60 px high, in a window 720 px high
  const run = ({ top = -600, reveal = true, check = { state: 'off' }, playing = false, reduce = false } = {}) => {
    const box = { hidden: true, textContent: '', scrolled: [], getBoundingClientRect: () => ({ top, bottom: top + 60 }) };
    box.scrollIntoView = o => box.scrolled.push(o);
    const RP = { reveal };
    const f = pageFunction('S', 'document', 'tr', 'sentences', 'RP', 'window',
      `${body('checkText')}\n${body('showSetupAlert')}\n${body('alertOutOfSight')}\nshowSetupAlert();\nshowSetupAlert();`);
    f({ replay: { check, playing } }, { getElementById: () => box }, t => t, (...a) => a.join(' '), RP,
      { innerHeight: 720, matchMedia: q => ({ matches: reduce && q === '(prefers-reduced-motion: reduce)' }) });
    return { scrolled: box.scrolled, reveal: RP.reveal };
  };
  assert.deepEqual(run(), { scrolled: [{ block: 'start', behavior: 'smooth' }], reveal: false }, 'once, though shown twice');
  assert.deepEqual(run({ reduce: true }).scrolled, [{ block: 'start', behavior: 'instant' }], 'no animation for reduced motion');
  assert.deepEqual(run({ top: 100 }), { scrolled: [], reveal: false }, 'already in sight');
  assert.deepEqual(run({ reveal: false }).scrolled, [], 'not a run just opened: a setup chosen, a reload');
  assert.deepEqual(run({ playing: true }), { scrolled: [], reveal: false }, 'not while playing');
  assert.deepEqual(run({ check: { state: 'fits', bias: 'fits' } }), { scrolled: [], reveal: false }, 'no warning: nothing, and the run\'s chance is used');
  assert.deepEqual(run({ check: null }), { scrolled: [], reveal: true }, 'the check not made yet: waits for it');
  // set when a run is shown, except the one kept and restored after a reload; a run that cannot be drawn ends it
  assert.match(body('useReplay'), /\{ choose = false, kept = false, file = null \} = \{\}/);
  assert.match(body('useReplay'), /RP\.reveal = !kept;/);
  assert.match(body('restoreReplay'), /useReplay\([^\n]*\{ kept: true, file: kept\.file \}\);/);
  assert.equal((src.match(/\{ kept: true\b/g) ?? []).length, 1, 'only the restore');
  assert.match(body('replayFrame'), /RP\.failed = key;\s*RP\.reveal = false;/);
});

test('the G chart, the sideways chart and the weight trail mark and draw the stage\'s pieces only; the dots for now go on', () => {
  const d = body('drawMoment');
  assert.match(d, /for \(let p = first; p <= last; p\+\+\) if \(!gg\.seen\[p\] && Number\.isFinite\(gg\.pts\.lat\[p\]\)\) markGG\(gg, p\);/);
  assert.match(d, /for \(let p = sFirst; p <= sLast; p\+\+\) if \(!sl\.seen\[p\] && Number\.isFinite\(sl\.pts\.side\[p\]\)\) markSlide\(sl, p\);/);
  assert.match(body('ggState'), /const pts = ggStagePoints\(cols\);/);
  // both layers of both charts leave out a piece without a point (outside the stage), the faint one too
  assert.match(body('drawGG'), /if \(!each\(p\) \|\| !Number\.isFinite\(pts\.lat\[p\]\)\) continue;/);
  assert.match(body('drawSlide'), /if \(!each\(p\) \|\| !Number\.isFinite\(pts\.side\[p\]\)\) continue;/);
  // the moment now from its record, not from the pieces
  assert.match(body('drawGG'), /const now = gAt\(R\.cols, gg\.index\)/);
  assert.match(body('drawSlide'), /const now = slideAt\(R\.cols, sl\.index\)/);
});

test('the replay row puts the focus back without scrolling, so the setup check\'s box scrolled into view stays', () => {
  assert.match(body('renderReplayBar'), /if \(focused\) document\.getElementById\(focused\)\?\.focus\(\{ preventScroll: true \}\);/);
});

test('a setup that failed is tried again once another one was drawn', () => {
  const f = body('replayFrame');
  const clear = f.indexOf('if (RP.failed !== null && RP.failed !== key) RP.failed = null;');
  const guard = f.indexOf('if (RP.failed === key) return;');
  assert.ok(clear > 0 && guard > clear, 'cleared for another setup, before the guard');
});

test('a rebuild sets the replay, its marks and its check together, or none of them', () => {
  const b = body('rebuildReplay');
  const build = b.indexOf('buildReplay('), check = b.indexOf('checkSetup('), assign = b.indexOf('R.replay =');
  assert.ok(build > 0 && check > build && assign > check, 'all three built before any is set');
  assert.match(b, /R\.replay = replay;\s*R\.marks = mk;\s*R\.check = check;/);
});

test('the speeds, and the one a run starts at', () => {
  assert.match(src, /const REPLAY_SPEEDS = \[0\.005, 0\.01, 0\.02, 0\.05, 0\.1, 0\.25, 0\.5, 1\];/);
  assert.match(src, /const REPLAY_FIRST_SPEED = 0\.1;/);
  // remembered once chosen; the first speed while nothing is
  const speed = body('replaySpeed');
  assert.match(speed, /REPLAY_SPEEDS\.includes\(/);
  assert.match(speed, /REPLAY_FIRST_SPEED/);
  // the select offers exactly these
  assert.match(body('renderReplayBar'), /REPLAY_SPEEDS\.map\(/);
});

test('nothing asks the app for recordings but opening the list and loading a run', () => {
  const asks = [...src.matchAll(/\btelemetryIndex\(/g)];
  assert.ok(asks.length >= 1);
  const list = body('openReplayList');
  const load = body('loadRun');
  const listAt = src.indexOf(list), loadAt = src.indexOf(load);
  for (const m of asks) {
    const inList = m.index > listAt && m.index < listAt + list.length;
    const inLoad = m.index > loadAt && m.index < loadAt + load.length;
    assert.ok(inList || inLoad, `telemetryIndex( at ${m.index} is in openReplayList or loadRun`);
  }
  for (const m of src.matchAll(/\btelemetryRecords\(/g)) {
    const inList = m.index > listAt && m.index < listAt + list.length;
    const inLoad = m.index > loadAt && m.index < loadAt + load.length;
    assert.ok(inList || inLoad, `telemetryRecords( at ${m.index} is in openReplayList or loadRun`);
  }
  // the overviews, then the runs
  assert.match(list, /every: 100/);
  assert.match(list, /runs\(/);
  // loading: every record, a part at a time, columns per part, then one join
  assert.match(load, /every: 1\b/);
  assert.match(load, /columns\(/);
  assert.match(load, /join\(/);
  assert.match(load, /trackEvent\('setups-replay-load'\)/);
});

test('the car\'s replay switch is checked before any replay control, and the not-available line is built', () => {
  const b = shown(body('renderReplayBar'));
  const sw = b.indexOf('S.game?.replay');
  const line = b.indexOf("'Replay is not available for this car yet.'");
  const button = b.indexOf("'Replay a run'");
  assert.ok(sw > 0 && line > sw && button > line, 'switch, then the line, then the controls');
  assert.match(b.slice(sw, button), /return;/);
  // the list and the load, and the kept run, ask for it too
  for (const name of ['openReplayList', 'loadRun', 'restoreReplay']) assert.match(body(name), /S\.game\?\.replay/, name);
});

test('with a run loaded press and lift is off: the two loops never both request frames', () => {
  // press and lift does not start while a run is loaded
  assert.match(body('startSim'), /if \(SIM\.on \|\| !S\.measures \|\| S\.replay\) return;/);
  // the replay loop stops it first
  const start = body('startReplay');
  const stop = start.indexOf('stopSim();'), frame = start.indexOf('requestAnimationFrame(replayFrame)');
  assert.ok(stop > 0 && frame > stop, 'startReplay stops press and lift before it asks for a frame');
  const s = body('stopSim');
  assert.match(s, /SIM\.on = false;/);
  assert.match(s, /cancelAnimationFrame\(SIM\.frame\);/);
  assert.match(s, /view\.mode = 'orbit';/);
  // each loop asks for its own frames only while it is on
  assert.match(body('simFrame'), /if \(!SIM\.on\) return;/);
  assert.match(body('replayFrame'), /if \(!RP\.on\) return;/);
  assert.equal([...src.matchAll(/requestAnimationFrame\(simFrame\)/g)].length, 2);
  assert.equal([...src.matchAll(/requestAnimationFrame\(replayFrame\)/g)].length, 2);
  // renderAll starts one or the other
  assert.match(body('renderAll'), /if \(S\.replay\) startReplay\(\);\s*else startSim\(\);/);
  // Close: the replay loop stops and the run is forgotten
  const close = body('closeReplay');
  assert.match(close, /RP\.on = false;/);
  assert.match(close, /forgetKeptReplay\(\);/); // drive round 146: the tab's own kept run
});

test('the kept run comes back only on the page of the car it was driven with', () => {
  const b = body('restoreReplay');
  const get = b.indexOf('store.get(key)'); // drive round 146: the tab's own key
  const same = b.indexOf('kept?.carModel !== S.game.replay.carModel');
  const use = b.indexOf('useReplay(');
  assert.ok(get > 0 && same > get && use > same, 'read, compare the car, then use');
  // kept: the columns and the run, never the raw records
  const keep = body('keepReplay');
  assert.match(keep, /const value = \{ version: REPLAY_KEPT_VERSION, carModel: S\.game\.replay\.carModel, track: [^}]+, started: [^}]+, cols: [^}]+\};/);
  assert.match(keep, /tabRunKey\.then\(key => store\.put\(key, value\)\)/);
});

test('a kept run of another format, or with no records, is dropped and never shown', () => {
  assert.match(src, /\nconst REPLAY_KEPT_VERSION = \d+;/);
  const b = body('restoreReplay');
  const version = b.indexOf('kept?.version !== REPLAY_KEPT_VERSION'), use = b.indexOf('useReplay(');
  assert.ok(version > 0 && use > version, 'the version is checked before the run is used');
  assert.match(b.slice(version, use), /store\.remove\(key\)/);
  assert.match(b, /!kept\?\.cols\?\.n/);
});

test('a held step button stops repeating when the bar is rebuilt or the run is closed', () => {
  // one repeat timer for the page, not one per button: a rebuilt bar can still stop it
  assert.match(src, /\nlet stepTimer = 0;/);
  const step = body('stepButton');
  assert.doesNotMatch(step, /let timer/);
  assert.match(step, /isConnected/);
  assert.match(body('renderReplayBar'), /stopStepRepeat\(\);/);
  assert.match(body('closeReplay'), /stopStepRepeat\(\);/);
});

test('a moment that cannot be built or drawn pauses the replay once, until the setup changes', () => {
  const f = body('replayFrame');
  assert.match(f, /if \(RP\.failed === key\) return;/);
  assert.match(f, /try \{[\s\S]*rebuildReplay\(\);[\s\S]*drawMoment\(\);[\s\S]*\} catch \(e\) \{[\s\S]*RP\.failed = key;[\s\S]*playing = false;[\s\S]*console\.warn\(/);
  // a transient failure never forgets the kept run
  assert.doesNotMatch(f, /closeReplay\(/);
  // a new run, or Close, starts again
  assert.match(body('useReplay'), /RP\.failed = null;/);
  assert.match(body('closeReplay'), /RP\.failed = null;/);
});

test('the setup check line: the three sentences when it does not fit, nothing otherwise', () => {
  const checkText = pageFunction(`${body('checkText')}; return checkText;`)();
  const off = 'This is most likely not the setup you drove. The replay may not be exact. Select the setup you drove in the list on the left.';
  for (const mm of [null, 0.5, 3, 3.4, 20.2]) assert.equal(checkText({ state: 'off', mm }), off, `off, mm ${mm}`);
  assert.equal(checkText({ state: 'fits', mm: 0.5 }), '');
  assert.equal(checkText({ state: 'unchecked', mm: null }), '');
  assert.equal(checkText(null), '');
});

test('the brake bias alone off: the first sentence alone; the springs off: the three sentences, whatever the bias; nothing greyed for the bias', () => {
  const { checkText, setupOff } = pageFunction(`${body('checkText')}\n${body('setupOff')}\nreturn { checkText, setupOff };`)();
  const off = 'This is most likely not the setup you drove. The replay may not be exact. Select the setup you drove in the list on the left.';
  for (const state of ['fits', 'unchecked']) {
    assert.equal(checkText({ state, mm: 0.5, held: 0, bias: 'off' }), 'This is most likely not the setup you drove.', state);
    assert.equal(checkText({ state, mm: 0.5, held: 0, bias: 'fits' }), '', state);
    assert.equal(checkText({ state, mm: 0.5, held: 0, bias: null }), '', state);
    assert.equal(setupOff({ state, bias: 'off' }), false, `${state}: not greyed`);
  }
  for (const bias of ['off', 'fits', null]) {
    assert.equal(checkText({ state: 'off', mm: 20, held: 0, bias }), off, `springs off, bias ${bias}`);
    assert.equal(setupOff({ state: 'off', bias }), true);
  }
  assert.equal(setupOff(null), false);
  // the greying follows setupOff (drawReadout); the suspension chart's greying too
  const r = body('drawReadout');
  assert.ok(r.includes("box.classList.toggle('offsetup', setupOff(S.replay?.check));"));
  assert.ok(!r.includes('warned'));
  assert.ok(body('drawSusp').includes('const off = setupOff(R.check), box = c.parentElement;'));
  // the run's file keeps the setup unless the springs say another setup was driven: the bias does not count there
  assert.ok(body('saveRun').includes("const setup = R.check?.state === 'off' ? null"));
  assert.ok(!/bias/i.test(body('saveRun')));
  // a setup that differs only in its bias is checked again: the bias is in what the replay is built for
  assert.ok(body('replayKey').includes('Brakes.BrakesMain.FrontBias'));
});

test('the line under the timeline with the bias alone off: what it is drawn with and the instruction to select, the warning in its box', () => {
  const line = check => pageFunction('S', 'DF', 'h', 'P', 'changed', 'replayRun', 'GET_APP', 'trackEvent',
    `${body('checkText')}\n${body('setupOff')}\n${body('shownName')}\n${body('getAppLink')}\n${body('replayLines')}\nreturn replayLines();`)(
    { replay: { check }, data: { compounds: [] }, compound: 'G', current: { name: 'N', values: {}, base: {} } },
    { loading: 0, error: '', saveError: '', saveNeedsApp: false, saved: '', progress: null },
    (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat().filter(k => k != null && k !== false) }), () => [], () => new Set(), 0, '', () => {})
    .filter(Boolean)[0];
  const text = p => p.kids.map(k => (typeof k === 'string' ? k : k.kids.join(''))).join('');
  // the warning itself is in the box over the replay's picture, not here
  assert.equal(text(line({ state: 'fits', bias: 'off' })), 'Drawn with the setup and tyres selected here: "N", G. Select what you drove in this run.');
  assert.equal(text(line({ state: 'fits', bias: 'fits' })), 'Drawn with the setup and tyres selected here: "N", G. Select what you drove in this run.');
  // with the springs off the warning (in its box) says what to select: the instruction is not said twice
  assert.equal(text(line({ state: 'off', bias: 'off' })), 'Drawn with the setup and tyres selected here: "N", G.');
});

test('a run with no records is not loaded: the list is made again', () => {
  assert.match(body('loadRun'), /const cols = join\(pieces\);\s*if \(!cols\.n\) \{[^}]*openReplayList\(\);[^}]*return;\s*\}[\s\S]*?useReplay\(\{ cols,/);
});

test('an app whose records are of another size is treated as too old', () => {
  const list = body('openReplayList');
  const size = list.indexOf('index.recordBytes !== undefined && index.recordBytes !== RECORD_BYTES');
  assert.ok(size > 0 && size < list.indexOf('every: 100'), 'checked before any records are asked for');
  assert.match(list.slice(size, list.indexOf('every: 100')), /RL\.state = 'old';/);
});

test('floating, the view leaves room for the replay row and its list on a short window', () => {
  const s = body('sizeView');
  assert.match(s, /\$\('#replaybar'\)\?\.getBoundingClientRect\(\)\.height/);
  assert.match(s, /\* 0\.75 - bar/);
  // and the row asks for it whenever its height changes
  assert.match(body('renderReplayBar'), /sizeView\(\);/);
});

/**
 * Round 89: the view's height as the page sizes it, run with stand-ins: sizeView, the least height and the bar under
 * the view (resizeBar) with its real drag, on a window of `width` × `height`. `drag(to)` drags the bar from the view's
 * present height to `to`; `load()` and `close()` load and close a run (S.replay); `float(on, visible, bar)` pins the
 * view, with the visible part of the window that high and the replay row under the canvas that high. Round 119 fix 1:
 * `defaultHeight`, when given, stands in for the page's default (px), for a default under the least height, which no
 * window width gives any more.
 */
function viewSizing({ width = 1280, height = 900, defaultHeight } = {}) {
  const fromPage = name => src.match(new RegExp(`\\n((?:let|const) ${name} = [^\\n]*)\\n`))[1];
  const decl = name => (name === 'defaultViewHeight' && defaultHeight !== undefined ? `const defaultViewHeight = () => ${defaultHeight};` : fromPage(name));
  // round 142: and the edges dragged with the side handles (round 148: viewEdges; nothing dragged here, and no panel: its place is not
  // worked out), the pinned measurements' room asked for
  const make = pageFunction('$', 'h', 'document', 'window', 'innerWidth', 'innerHeight', 'S', 'pinSoon',
    `${['viewHeight', 'viewEdges', 'PHONE_MAX_WIDTH', 'PHONE_DEFAULT_FLOOR', 'defaultViewHeight', 'VIEW_MIN_HEIGHT', 'VIEW_MIN_HEIGHT_REPLAY'].map(decl).join('\n')}
${body('viewMinHeight')}${body('draggedViewHeight')}${body('sizeView')}${body('resizeBar')}
return { sizeView, resizeBar };`);
  const canvas = { style: {}, getBoundingClientRect: () => ({ height: parseFloat(canvas.style.height) }) };
  let floating = false, replaybar = 0;
  const viewer = { style: {}, classList: { contains: c => c === 'floating' && floating }, getBoundingClientRect: () => ({ height: 0 }) };
  const els = { '.viewer': viewer, '#view': canvas, '#replaybar': { getBoundingClientRect: () => ({ height: replaybar }) } };
  const listeners = {};
  const el = () => ({ addEventListener: (type, f) => { listeners[type] = f; }, removeEventListener: () => {}, setPointerCapture: () => {} });
  const win = { visualViewport: { offsetTop: 0, height } };
  const S = { replay: null };
  const page = make(sel => els[sel] ?? null, el, { body: { classList: { add: () => {}, remove: () => {} } } }, win, width, height, S, () => {});
  page.resizeBar();
  const shown = () => { page.sizeView(); return parseFloat(canvas.style.height); };
  shown();
  return {
    shown,
    drag(to) {
      const from = parseFloat(canvas.style.height);
      listeners.pointerdown({ button: 0, clientY: 1000, pointerId: 1, preventDefault: () => {} });
      listeners.pointermove({ clientY: 1000 + to - from });
      listeners.pointerup();
      return shown();
    },
    reset() { listeners.dblclick(); return shown(); },
    load() { S.replay = {}; return shown(); },
    close() { S.replay = null; return shown(); },
    float(on, visible = height, bar = 0) { floating = on; win.visualViewport.height = visible; replaybar = bar; return shown(); },
  };
}

test('drive round 89: with nothing dragged, and after a double-click on the bar, the view has its default height, run or no run', () => {
  const v = viewSizing({ width: 1280 }); // default: 540
  assert.equal(v.shown(), 540);
  assert.equal(v.load(), 540);
  assert.equal(v.close(), 540);
  const narrow = viewSizing({ width: 800 }); // default: 496 (round 119: 700 px is a phone's width now, see below)
  assert.equal(narrow.shown(), 496);
  assert.equal(narrow.load(), 496);
  // dragged, then double-clicked: the default again
  assert.equal(v.drag(320), 320);
  assert.equal(v.reset(), 540);
  v.load();
  assert.equal(v.drag(800), 800);
  assert.equal(v.reset(), 540);
});

test('drive round 89: the bar drags the view down to 300 px, 380 px while a run is loaded; the dragged height comes back when the run is closed', () => {
  // dragged to 100 px: 300 with no run, 380 with one
  const v = viewSizing();
  assert.equal(v.drag(100), 300);
  assert.equal(v.load(), 380);
  const d = viewSizing();
  d.load();
  assert.equal(d.drag(100), 380);
  // dragged to 320 px: 320 with no run; 380 while a run is loaded; 320 again once it is closed
  const w = viewSizing();
  assert.equal(w.drag(320), 320);
  assert.equal(w.load(), 380);
  assert.equal(w.close(), 320);
  // dragged to 900 px: 900, run or no run (not floating); the upper limit, twice the window's height, stays
  const t = viewSizing({ height: 900 });
  assert.equal(t.drag(900), 900);
  assert.equal(t.load(), 900);
  assert.equal(t.drag(5000), 1800);
});

test('drive round 89: on a narrow window, where the default is lower than the least height, the view is never above the default (round 119 fix 1: no width gives such a default now, so a stand-in default of 248 px, round 89\'s at 400 px)', () => {
  const v = viewSizing({ width: 400, defaultHeight: 248 });
  assert.equal(v.shown(), 248);
  assert.equal(v.load(), 248);
  assert.equal(v.drag(100), 248);
  assert.equal(v.close(), 248);
  assert.equal(v.drag(100), 248);
  assert.equal(v.load(), 248);
});

test('drive round 119 fix 1: no window width gives a default under the least heights now (a phone 430 px at the least, wider 447 px), so the least heights are 300 px and 380 px at every width', () => {
  const decl = name => src.match(new RegExp(`\\n((?:let|const) ${name} = [^\\n]*)\\n`))[1];
  const least = pageFunction('innerWidth', 'S', `${['PHONE_MAX_WIDTH', 'PHONE_DEFAULT_FLOOR', 'defaultViewHeight', 'VIEW_MIN_HEIGHT', 'VIEW_MIN_HEIGHT_REPLAY'].map(decl).join('\n')}
${body('viewMinHeight')}return [defaultViewHeight(), viewMinHeight(), (S.replay = {}, viewMinHeight())];`);
  for (let w = 1; w <= 2000; w++) {
    const [def, none, run] = least(w, { replay: null });
    assert.ok(def >= 380, `${w} px: the default ${def}`);
    assert.deepEqual([none, run], [300, 380], `${w} px`);
  }
});

test('drive round 119: the default height is 1.1 times the window\'s width on a phone (at most 720 px wide; fix 1: at least 430 px; at most 540 px), 0.62 times it above, as before', () => {
  const decl = name => src.match(new RegExp(`\\n((?:let|const) ${name} = [^\\n]*)\\n`))[1];
  const at = w => pageFunction('innerWidth', `${decl('PHONE_MAX_WIDTH')}\n${decl('PHONE_DEFAULT_FLOOR')}\n${decl('defaultViewHeight')}\nreturn defaultViewHeight();`)(w);
  // a phone: the new rule (393 px: the owner's phone); fix 1: never under 430 px, where the whole car is clear
  for (const [w, want] of [[320, 430], [360, 430], [390, 430], [393, 432.3], [500, 540], [720, 540]]) {
    assert.ok(Math.abs(at(w) - want) < 1e-9, `${w} px: ${at(w)}, not ${want}`);
    assert.equal(at(w), Math.min(Math.max(w * 1.1, 430), 540), `${w} px`);
  }
  assert.match(decl('PHONE_DEFAULT_FLOOR'), /^const PHONE_DEFAULT_FLOOR = 430;/);
  // wider: the old rule, to the pixel
  for (const [w, want] of [[721, 447.02], [800, 496], [1400, 540]]) {
    assert.equal(at(w), Math.min(w * 0.62, 540), `${w} px`);
    assert.ok(Math.abs(at(w) - want) < 1e-9, `${w} px: ${at(w)}`);
  }
  // as the page sizes it (rounded to the pixel)
  for (const [w, want] of [[320, 430], [360, 430], [393, 432], [500, 540], [720, 540], [721, 447], [800, 496], [1400, 540]]) {
    assert.equal(viewSizing({ width: w }).shown(), want, `${w} px`);
  }
  // the breakpoint is the site's phone breakpoint
  assert.equal(decl('PHONE_MAX_WIDTH'), 'const PHONE_MAX_WIDTH = 720;');
  assert.ok(css.includes('@media (max-width:720px)'));
  // the least heights at 320 px: 300 and 380, both under the default (430)
  const least = replay => pageFunction('innerWidth', 'S', `${['PHONE_MAX_WIDTH', 'PHONE_DEFAULT_FLOOR', 'defaultViewHeight', 'VIEW_MIN_HEIGHT', 'VIEW_MIN_HEIGHT_REPLAY'].map(decl).join('\n')}
${body('viewMinHeight')}return viewMinHeight();`)(320, { replay });
  assert.equal(least(null), 300);
  assert.equal(least({}), 380);
});

test('drive round 119: a phone turned or a window resized across 720 px: the default follows the width at once; the dragged height and the double-click as before', () => {
  // the page's sizing with a window whose width changes (innerWidth read at each sizing)
  const decl = name => src.match(new RegExp(`\\n((?:let|const) ${name} = [^\\n]*)\\n`))[1];
  const win = { innerWidth: 393, innerHeight: 800, S: { replay: null }, pinSoon: () => {} };
  const canvas = { style: {}, getBoundingClientRect: () => ({ height: parseFloat(canvas.style.height) }) };
  const viewer = { style: {}, classList: { contains: () => false }, getBoundingClientRect: () => ({ height: 0 }) };
  const listeners = {};
  const page = pageFunction('live', '$', 'h', 'document', 'window', `with (live) {
${['viewHeight', 'viewEdges', 'PHONE_MAX_WIDTH', 'PHONE_DEFAULT_FLOOR', 'defaultViewHeight', 'VIEW_MIN_HEIGHT', 'VIEW_MIN_HEIGHT_REPLAY'].map(decl).join('\n')}
${body('viewMinHeight')}${body('draggedViewHeight')}${body('sizeView')}${body('resizeBar')}
return { sizeView, resizeBar };
}`)(win, sel => ({ '.viewer': viewer, '#view': canvas }[sel] ?? null),
    () => ({ addEventListener: (type, f) => { listeners[type] = f; }, removeEventListener: () => {}, setPointerCapture: () => {} }),
    { body: { classList: { add: () => {}, remove: () => {} } } }, { visualViewport: { offsetTop: 0, height: 800 } });
  page.resizeBar();
  const shown = () => { page.sizeView(); return parseFloat(canvas.style.height); };
  assert.equal(shown(), 432, 'a 393 px phone, upright');
  win.innerWidth = 852; // turned: wider than 720 px
  assert.equal(shown(), 528, 'the old rule at once: 852 x 0.62');
  win.innerWidth = 393;
  assert.equal(shown(), 432, 'upright again');
  win.innerWidth = 320;
  assert.equal(shown(), 430, 'a 320 px phone: 430 (fix 1), not 352');
  win.innerWidth = 393;
  assert.equal(shown(), 432);
  // dragged on the phone: kept across the turn; a double-click: the phone's default again
  listeners.pointerdown({ button: 0, clientY: 1000, pointerId: 1, preventDefault: () => {} });
  listeners.pointermove({ clientY: 1000 + 500 - 432 });
  listeners.pointerup();
  assert.equal(shown(), 500, 'dragged to 500');
  win.innerWidth = 852;
  assert.equal(shown(), 500, 'kept when turned');
  win.innerWidth = 393;
  listeners.dblclick();
  assert.equal(shown(), 432, 'double-click: the phone\'s default');
});

test('drive round 89: floating on a short window, the cap of the visible part still wins over the least height', () => {
  // visible part 400 px high, replay row 60 px: the cap is 400 * 0.75 - 60 = 240
  const v = viewSizing({ width: 1280, height: 900 });
  assert.equal(v.float(true, 400, 60), 240);
  assert.equal(v.load(), 240);
  assert.equal(v.drag(900), 240);
  assert.equal(v.float(false), 900);
  // not under 120 however short the window
  assert.equal(v.float(true, 100, 60), 120);
  // and with room enough, the least height as without floating
  const w = viewSizing();
  w.drag(100);
  assert.equal(w.float(true, 900, 60), 300);
  assert.equal(w.load(), 380);
});

test('drive round 89: the view is sized again when a run is loaded and when it is closed (through renderAll and the replay row)', () => {
  // the least height reads whether a run is loaded from S.replay, as renderAll and renderReplayBar do
  assert.match(body('viewMinHeight'), /S\.replay \? VIEW_MIN_HEIGHT_REPLAY : VIEW_MIN_HEIGHT/);
  for (const f of ['useReplay', 'closeReplay']) assert.match(body(f), /\n {2}renderAll\(\);\n\}$/, `${f} ends with renderAll`);
  assert.match(body('renderAll'), /renderReplayBar\(\);/);
  // the replay row sizes the view at its end, a run loaded or not
  assert.match(body('renderReplayBar'), /\n {2}sizeView\(\); \/\/ the panel's height changed with the row\n\}$/);
});

test('Close lets go of the run, its trace included', () => {
  assert.match(body('closeReplay'), /RP\.trace = null;/);
});

test('the replay is rebuilt for a changed setup only once the value stops changing', () => {
  const f = body('replayFrame');
  assert.match(f, /now - RP\.changedAt < 300/);
  assert.match(f, /rebuildReplay\(\);/);
  const key = body('replayKey');
  for (const k of ['AdjusterRing', 'SpringStiffness', 'Toe', 'TyrePressure', 'ARBStiffness', 'S.compound']) assert.ok(key.includes(k), k);
});

test('drive round 68: the setup check gets each axle\'s anti-roll bar rate, from the same source as the simulation', () => {
  // task 3: both in js/setups/given.js, which the page takes them from (test/given.test.js)
  const given = readFileSync(new URL('../js/setups/given.js', import.meta.url), 'utf8');
  assert.match(given, /setup\[w\] = \{ ring: a\.ring, k: a\.k, rod: rodOf\(axles\[w\], w, values\), arb: setupFor\(car, w, values\)\.arb \};/);
  assert.match(given, /arb: v\[`Axles\.\$\{A\}\.ARBStiffness`\] \?\? car\.arb\?\.\[which\] \?\? 0,/);
  assert.ok(body('rebuildReplay').includes('replayGiven({ car: S.game, axles: S.axles, values: S.current.values, compound: S.compound })'));
  assert.ok(body('buildSim').includes('new AxleSim(S.axles[w], setupFor(S.game, w, S.current.values), S.measures[w].m.travel)'));
});

test('drive round 2: the controls row is back, reverse, play, forward; the three titles exactly', () => {
  const b = shown(body('renderReplayBar'));
  const at = id => b.indexOf(`'${id}'`);
  assert.ok(at('replay-back') > 0 && at('replay-rev') > at('replay-back') && at('replay-play') > at('replay-rev') && at('replay-fwd') > at('replay-play'),
    'back, reverse, play, forward');
  assert.ok(src.includes("'Play backwards (Shift+Space)'"));
  assert.ok(src.includes("'Play (Space)'"));
  assert.ok(src.includes("'Pause (Space)'"));
  // the button of the direction being played shows the pause, the other its arrow
  assert.match(body('updateReplayControls'), /R\.dir/);
});

test('drive round 2: the loop moves the time with playStep, and the direction starts forward', () => {
  assert.match(body('replayFrame'), /playStep\(/);
  assert.match(src, /import \{[^}]*playStep[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(body('useReplay'), /dir: 1/);
  assert.doesNotMatch(body('keepReplay'), /dir/);
});

test('drive round 2: Space and Shift+Space act through playKey with the set direction, and the one tracked call', () => {
  const k = body('replayKeys');
  assert.match(k, /const key = playKey\(R\.playing, e\.shiftKey, R\.dir\);/);
  // the same path the buttons use, with the direction playKey says
  assert.match(k, /togglePlay\(key\.dir\)/);
  assert.match(src, /import \{[^}]*playKey[^}]*\} from '\.\/telemetry\.js'/);
  assert.equal([...src.matchAll(/trackEvent\('setups-replay-play'\)/g)].length, 1);
  assert.equal([...src.matchAll(/trackEvent\(/g)].length, 27, "round 99: and the suspension chart's tab; and the reference setup's; and the Gearbox heading's link");
});

test('drive round 7: the five titles of the two play buttons, and the direction set is pressed', () => {
  for (const t of ['Play (Space)', 'Play backwards (Space)', 'Pause (Space)', 'Play backwards (Shift+Space)', 'Play (Shift+Space)']) {
    assert.ok(src.includes(`'${t}'`), t);
  }
  const u = body('updateReplayControls');
  // the button of the set direction: Space; the other: Shift+Space (round 88: the labels are looked up once, in playLabels)
  const labels = shown(body('playLabels'));
  assert.match(labels, /\['replay-rev', -1, '◀', 'Play backwards \(Space\)', 'Play backwards \(Shift\+Space\)'\]/);
  assert.match(labels, /\['replay-play', 1, '▶', 'Play \(Space\)', 'Play \(Shift\+Space\)'\]/);
  assert.match(u, /for \(const \[id, dir, arrow, play, other\] of words\.buttons\)/);
  // aria-pressed follows R.dir, set only when it changed
  assert.match(u, /const set = R\.dir === dir;/);
  assert.match(u, /String\(set\)/);
  assert.match(u, /getAttribute\('aria-pressed'\) !== /);
  assert.match(u, /setAttribute\('aria-pressed'/);
  // the pressed look of the page's other push buttons, in the bar too
  assert.match(css, /\.replaybar \.pushbtn\[aria-pressed="true"\][^{]*\{[^}]*color:var\(--accent-text\);[^}]*border-color:var\(--accent\);[^}]*background:var\(--accent-wash\)/);
});

test('drive round 2: the help of the timeline, its four lines and its label exactly', () => {
  for (const text of [
    'The timeline is the whole run, from start to end. The vertical line is the time shown now.',
    'Grey shape: how far the suspension is pressed in, for the wheel that is pressed in the most. Higher means further in.',
    'Along the top: a wheel is in the air.',
    'Along the bottom: a wheel is on its bump stop, with the setup selected here.',
    'What the timeline shows',
  ]) assert.ok(shown(src).includes(`'${text}'`), text);
  const b = shown(body('renderReplayBar'));
  assert.match(b, /id: 'replay-helpbtn'/);
  assert.match(b, /'aria-controls': 'replay-help'/);
  assert.match(b, /id: 'replay-help'/);
  assert.match(b, /RP\.help/);
  // closed by default, closed with the run
  assert.match(src, /help: false/);
  assert.match(body('closeReplay'), /RP\.help = false;/);
  assert.match(body('useReplay'), /RP\.help = false;/);
  // the swatches take the marks' own colours, as the timeline does
  assert.match(src, /class: 'swatch air'/);
  assert.match(src, /class: 'swatch bump'/);
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  assert.match(css, /\.swatch\.air\{[^}]*var\(--accent\)/);
  assert.match(css, /\.swatch\.bump\{[^}]*var\(--warn\)/);
});

test('drive round 2: gear, speed and revs in the view', () => {
  const l = shown(body('layout'));
  assert.match(l, /id: 'replaydash'/);
  assert.match(l, /id: 'replaydash'[^)]*hidden: true|hidden: true[^)]*id: 'replaydash'/);
  const f = body('renderAll');
  assert.match(f, /\$\('#replaydash'\)\.hidden = !S\.replay;/); // hidden without a run
  const d = body('drawMoment');
  assert.match(d, /gearText\(/);
  assert.match(d, /speedKmh/);
  assert.match(d, /rpms/);
  assert.match(d, /moment\.index|mo\.index/);
  assert.match(src, /import \{[^}]*gearText[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(d, /\.textContent !== /);
});

// ------------------------------------------------------------------ drive round 3

test('drive round 3: the map of the driven line, top right under the view buttons, drawn with the moment', () => {
  const l = shown(body('layout'));
  assert.ok(shown(src).includes("'aria-label': 'Map of the driven line around the car'"));
  assert.match(l, /h\('canvas', \{ class: 'replaymap', id: 'replaymap', role: 'img', 'aria-label': 'Map of the driven line around the car' \}\)/);
  // in the first .viewctl, after its row of buttons
  const top = l.slice(l.indexOf("h('div', { class: 'viewctl' }"), l.indexOf("class: 'viewctl viewopts'"));
  assert.ok(top.indexOf("id: 'replaymap'") > top.indexOf("class: 'viewrow'"), 'under the buttons');
  assert.doesNotMatch(top, /replaydash/);
  // drawn from mapAround, at the record of the moment, with the scale of the brief
  assert.match(src, /\nconst MAP_RADIUS_M = 80;/);
  const d = body('drawMoment');
  assert.match(d, /mapAround\(R\.cols, mo\.index, frame, \{ radius: RP\.mapRadius, box: mapBoxPx\(\) \}\)/); // round 141: told the box's real size
  assert.match(d, /drawMap\(\)/);
  const m = body('drawMap');
  assert.match(m, /devicePixelRatio/);
  assert.match(m, /RP\.mapRadius/);
  for (const v of ['--fg-strong', '--muted-text', '--accent']) assert.ok(m.includes(`'${v}'`), v);
  assert.ok(m.indexOf('behind') < m.indexOf('ahead'), 'the driven part first');
  // shown only with a run, redrawn with the theme, no pointer events
  assert.match(body('renderAll'), /\$\('#replaymapbox'\)\.hidden = !S\.replay;/);
  assert.match(l, /onThemeChange\(\(\) => \{[^}]*drawMap\(\);[^}]*\}\)/);
  assert.match(css, /\.replaymap\{[^}]*pointer-events:none/);
  assert.match(css, /\.replaymapbox\{[^}]*width:150px;height:150px/);
  // on a narrow view, where the readout would reach under it: the bottom left corner
  assert.ok(css.includes('.viewstage{container-type:inline-size}'));
  assert.ok(css.includes('.replaymapbox{position:absolute;bottom:0;right:calc(100cqw - 172px)}'));
  assert.match(src, /import \{[^}]*mapAround[^}]*\} from '\.\/telemetry\.js'/);
});

test('drive round 3: gear, speed and revs bottom right above the options, the warnings above them', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  const warn = opts.indexOf("id: 'warnbox'"), dash = opts.indexOf("id: 'replaydash'"), row = opts.indexOf("class: 'viewrow'");
  assert.ok(warn > 0 && dash > warn && row > dash, 'warnings, then the dash, then the row of options, in one column');
  // the warning box is in the column's flow, not placed by a guess of the row's height
  assert.match(css, /\.viewopts \.warnbox\{position:relative;right:auto;bottom:auto\}/); // round 141: positioned for the × in its corner, offsets off
  // the column itself takes no pointer events (the view stays draggable beside the boxes), its rows do
  assert.match(css, /\.viewctl\{[^}]*pointer-events:none/);
  assert.match(css, /\.viewctl \.viewrow\{pointer-events:auto\}/);
});

test('drive round 3: the wheel zooms the timeline; the page does not scroll', () => {
  const b = shown(body('renderReplayBar'));
  assert.match(b, /timeline\.addEventListener\('wheel', timelineWheel, \{ passive: false \}\);/);
  const w = body('timelineWheel');
  const prevent = w.indexOf('e.preventDefault();');
  assert.ok(prevent > 0, 'preventDefault');
  assert.ok(!/return/.test(w.slice(0, prevent)), 'before any return');
  assert.match(w, /zoomSpan\(/);
  assert.match(w, /1\.25 \*\*/);
  assert.match(w, /panSpan\(/);
  assert.match(w, /e\.shiftKey/);
  assert.match(w, /deltaX/);
  // the visible span is used to seek and to draw, and follows the time
  for (const name of ['seekTo', 'drawTimeline']) assert.match(body(name), /RP\.zoom/, name);
  assert.match(body('updateReplayControls'), /RP\.zoom = followSpan\(RP\.zoom, R\.time\)/);
  // the trace is kept per visible span and width; its height scale is the whole run's
  const draw = body('drawTimeline');
  assert.match(draw, /RP\.trace\.from !== from \|\| RP\.trace\.to !== to/);
  assert.match(draw, /\{ lo, hi \} = RP\.peaks/);
  // zoomed in: the strip along the bottom, and the bottom row of marks just above it
  assert.match(draw, /const strip = RP\.zoom \? 2 : 0;/);
  assert.match(draw, /H - 5 - strip/);
  assert.match(draw, /col\('--fg'\)/);
  // a new run, a restored one and Close start at the whole run
  assert.match(src, /zoom: null/);
  for (const name of ['useReplay', 'closeReplay']) assert.match(body(name), /RP\.zoom = null;/, name);
  assert.match(src, /import \{[^}]*zoomSpan[^}]*\} from '\.\/telemetry\.js'/);
});

test('drive round 3: the timeline\'s title, label and the help\'s fifth line exactly', () => {
  // round 88: each sentence its own key; the label's line break is the code's only
  assert.ok(shown(src).includes("title: 'Click or drag to set the time. Scroll to zoom.'"));
  assert.ok(shown(src).replace(/tabindex: 0,\s*/, 'tabindex: 0, ').includes("'aria-label': 'Timeline. Click or drag to set the time. Scroll to zoom.'"));
  const b = shown(body('renderReplayBar'));
  const help = b.slice(b.indexOf("id: 'replay-help'"));
  assert.ok(help.includes("h('p', {}, 'Scroll over the timeline to zoom in and out. Shift and scroll moves it, and so does a drag with the right mouse button.')"));
  assert.ok(help.indexOf('Along the bottom') >= 0 && help.indexOf('Scroll over the timeline') > help.indexOf('Along the bottom'), 'the fifth line');
});

test('drive round 3: the trace of a span, per pixel column, is the largest compression of its records', () => {
  const fns = ['atOrBefore', 'countBelow', 'tracePeaks', 'traceColumns'].map(body).join('\n');
  const { tracePeaks, traceColumns } = new Function(`const TRACE_BLOCK = 32;\n${fns}\nreturn { tracePeaks, traceColumns };`)();
  // 5000 records 3 ms apart, travel that wanders
  const n = 5000, t = Float64Array.from({ length: n }, (_, i) => i * 0.003);
  const cols = { n, t, suspensionTravel: Float32Array.from({ length: n * 4 }, (_, k) => Math.sin(k * 0.37) * 0.03 + Math.sin(k * 0.011) * 0.05) };
  const peaks = tracePeaks(cols);
  const each = i => Math.max(...[0, 1, 2, 3].map(w => cols.suspensionTravel[i * 4 + w]));
  for (const [from, to, w] of [[0, t[n - 1], 300], [2.5, 4.1, 300], [7, 8, 777], [10, 10.2, 300]]) {
    const peak = traceColumns(peaks, t, from, to, w);
    // column p: the records from from + p x (to - from) / w on, up to the next column's (the last: up to to)
    const want = new Float32Array(w).fill(-Infinity), at = p => from + p * (to - from) / w;
    for (let i = 0; i < n; i++) {
      for (let p = 0; p < w; p++) if (t[i] >= at(p) && (p === w - 1 ? t[i] <= to : t[i] < at(p + 1))) want[p] = Math.max(want[p], each(i));
    }
    for (let p = 0; p < w; p++) {
      if (want[p] === -Infinity) want[p] = p ? want[p - 1] : each(Math.max(0, Math.ceil(from / 0.003) - 1));
      assert.ok(Math.abs(peak[p] - want[p]) < 1e-6, `${from}-${to}, column ${p}: ${peak[p]} is not ${want[p]}`);
    }
  }
  // the height scale: the whole run's
  let lo = Infinity, hi = -Infinity;
  for (const v of cols.suspensionTravel) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  assert.ok(Math.abs(peaks.lo - lo) < 1e-9 && Math.abs(peaks.hi - hi) < 1e-9);
});

test('drive round 5: the direction of travel to the view; the slide angle is at the arrow, not in the box', () => {
  const d = body('drawMoment');
  assert.match(d, /const frame = levelFrame\(R\.cols, mo\.index\), motion = travel\(R\.cols, mo\.index, frame\);/);
  assert.match(d, /view\.set\(\{[^;]*travel: motion[,} ][^;]*\}\);/); // [^;]: the call has { states } inside since round 6
  assert.match(src, /import \{[^}]*\btravel\b[^}]*\} from '\.\/telemetry\.js'/);
  // motion is { dir, angle }: the view gets both, and draws the angle
  const tel = readFileSync(new URL('../js/setups/telemetry.js', import.meta.url), 'utf8');
  assert.match(tel, /return \{ dir: \[x \/ l, 0, z \/ l\], angle: /);
  // no Slide row in the box any more
  const l = shown(body('layout'));
  const dash = l.slice(l.indexOf("id: 'replaydash'"), l.indexOf("class: 'viewrow'", l.indexOf("id: 'replaydash'")));
  assert.doesNotMatch(dash, /Slide|slide/);
  assert.doesNotMatch(d, /'slide'/);
  assert.match(d, /\.textContent !== /);
});

test('drive round 6: the ground lines take the marks\' states, built and set with the replay', () => {
  const b = body('rebuildReplay');
  const states = b.indexOf('wheelStates('), assign = b.indexOf('R.replay =');
  assert.ok(states > 0 && assign > states, 'built before any is set');
  // drive round 154: only the kinds the checkboxes under the timeline show
  assert.match(b, /const states = wheelStates\(R\.cols, mk, shownMarkKinds\(\)\);/);
  assert.match(b, /R\.replay = replay;\s*R\.marks = mk;\s*R\.check = check;\s*R\.states = states;/);
  assert.match(src, /import \{[^}]*wheelStates[^}]*\} from '\.\/telemetry\.js'/);
  // round 94: with the ground beside the tracks too
  // (round 94: while Road is ticked)
  // (drive round 157: 8 m behind and ahead, GROUND_BEHIND_M and GROUND_AHEAD_M)
  assert.match(body('drawMoment'), /const road = document\.getElementById\('roadbox'\)\?\.checked\s*\? ground\(R\.cols, mo\.index, \{ behind: GROUND_BEHIND_M, ahead: GROUND_AHEAD_M, states: R\.states, beside: GROUND_BESIDE_M \}\) : null;/);
  assert.match(body('drawMoment'), /view\.set\(\{[^;]*ground: road, /);
  // the help line: round 84c moved it from the timeline's help to the 3D view's, as its own sentence, directly after the
  // tracks line it colours
  const r = shown(body('renderReplayBar'));
  assert.ok(!src.includes('The ground lines under the car have the same colours at those places.'), 'the old line is gone');
  const sh = shown(body('showHelp'));
  const tracks = "h('p', {}, 'The lines in front of the car are the tracks of the front wheels. The lines behind the car are the tracks of the rear wheels.'),";
  // drive round 154: with the two new colours and the checkboxes that show or hide them
  const line = "h('p', {}, 'A track is blue where its wheel is in the air, and red where the wheel is on its bump stop. A track is pink where the bump stop of its wheel is fully pressed in. Both tracks are yellow where the body of the car hits something. The timeline marks the same places. The checkboxes under the timeline show or hide these colours.'),";
  // round 94: the line of the ground beside the tracks comes between them
  const beside = "h('p', {}, 'The fainter lines beside the tracks continue the ground 0.75 m to each side, with the slope under each wheel.'),";
  assert.ok(sh.includes(tracks + '\n      ' + beside + '\n      ' + line), 'after the tracks line and the line of the ground beside them');
  assert.equal(srcShown.split(line).length, 2, 'once');
  assert.ok(!r.includes('A track is blue'), 'not in the timeline\'s help');
  // its two colours are the timeline's marks' and the view's: --accent in the air, --warn on the bump stop
  assert.match(body('drawTimeline'), /col\(m\.kind === 'air' \? '--accent' : '--warn'\)/);
  const v3 = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.match(v3, /air: col\('--accent'\), bump: col\('--warn'\)/);
});

// ------------------------------------------------------------------ drive round 7: g values and the g-g chart

test('drive round 7: the g of the moment, from gAt at the moment\'s record (round 104: on the G chart, not in the gear box)', () => {
  const l = shown(body('layout'));
  // round 104: the gear box ends with Revs
  assert.match(l, /\[\['gear', 'Gear'\], \['speed', 'Speed'\], \['revs', 'Revs'\]\]\.map/);
  const d = body('drawMoment');
  assert.match(d, /gAt\(R\.cols, mo\.index\)/);
  assert.match(d, /const latNow = latText\(g\.lat\), longNow = longText\(g\.long\);/);
  // lateral: two decimals and the side, a plain 0.00 under 0.005; longitudinal: signed, no sign for zero
  // round 88: latText looks its words up only when its value changed, in latLast (pageFunction)
  const text = pageFunction('signed', `${body('longText')}
${src.match(/\nconst latLast = [^\n]*\n/)[0]}${body('latText')}
return { longText, latText };`)(
    (x, d = 0) => { const r = Number(x.toFixed(d)); return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r).toFixed(d)}`; });
  assert.equal(text.longText(0.35), '+0.35');
  assert.equal(text.longText(-0.9), '−0.90');
  assert.equal(text.longText(0.0004), '0.00');
  assert.equal(text.longText(-0.0004), '0.00');
  assert.equal(text.latText(0.64), '0.64 L');
  assert.equal(text.latText(-0.64), '0.64 R');
  assert.equal(text.latText(0.004), '0.00');
  assert.equal(text.latText(-0.004), '0.00');
  assert.match(src, /import \{[^}]*\bgAt\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(d, /\.textContent !== /);
});

test('drive round 7: the chart box is built in layout with its exact titles and labels, hidden at first', () => {
  const l = shown(body('layout'));
  assert.ok(srcShown.includes("'G-G chart of the stage played so far'"));
  assert.ok(srcShown.includes("'Make the chart bigger'"));
  assert.ok(srcShown.includes("'Make the chart smaller'"));
  assert.match(l, /h\('div', \{ class: 'replayggbox', id: 'replayggbox', hidden: true \}/);
  assert.match(l, /id: 'ggwhole'[^]*'Whole stage'/);
  assert.match(l, /id: 'ggsize'/);
  // round 101: no title (the tooltip shows the value under the mouse), its label stays
  assert.match(l, /h\('canvas', \{ class: 'replaygg', id: 'replaygg', role: 'img',\s*'aria-label': 'G-G chart of the stage played so far' \}\)/);
  // header first (checkbox left, button right), the canvas under it; the box is in the stage, not in the column that lets the pointer through
  assert.ok(l.indexOf("id: 'ggwhole'") < l.indexOf("id: 'ggsize'") && l.indexOf("id: 'ggsize'") < l.indexOf("id: 'replaygg'"));
  assert.ok(l.indexOf("id: 'replayggbox'") < l.indexOf("class: 'viewctl viewopts'"));
  assert.match(l, /\$\('#replaygg'\)\.addEventListener\('dblclick', clearGG\);/);
  assert.match(l, /onThemeChange\(\(\) => \{[^}]*drawGG\(\);[^}]*\}\)/);
  const size = shown(body('setGGSize'));
  assert.match(size, /'Make the chart bigger'/);

  assert.match(size, /'Make the chart smaller'/);
  assert.match(size, /'−'/);
  assert.match(size, /GG_SIZE_KEY/);
  // 150 and 300 px, the big one held to the view's width, above the options row, beside the map when narrow
  assert.match(css, /\.replaygg\{[^}]*width:150px;aspect-ratio:1/);
  assert.match(css, /\.replayggbox\.big \.replaygg\{width:min\(300px, max\(150px, calc\(100cqw - 180px\)\)\)\}/);
  // round 42: both chart boxes stand together; round 60: in one column, its bottom where the view's ? was (10 px up)
  assert.match(css, /\.replayboxes\{[^}]*left:10px;bottom:10px/);
  assert.match(css, /\.replayggbox\[hidden\]\{display:none\}/);
  assert.match(css, /@container \(max-width:800px\)\{[^@]*\.replayboxes\{left:170px\}/);
});

test('drive round 7, round 60: the G chart opens from its tab (no checkbox now), shown with a run, remembered', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  assert.ok(!opts.includes("'G chart'") && !src.includes("id: 'ggwrap'") && !src.includes("id: 'ggbox'"), 'round 60: the checkbox is gone');
  assert.match(l, /id: 'ggtab'[^]*h\('span', \{ class: 'sign' \}, '▸'\), ' G chart'/);
  for (const k of ['GG_KEY = \'acr-setup-studio-ggchart\'', 'GG_WHOLE_KEY = \'acr-setup-studio-ggwhole\'', 'GG_SIZE_KEY = \'acr-setup-studio-ggsize\'']) {
    assert.ok(src.includes(`const ${k};`), k);
  }
  assert.match(body('setChartOpen'), /localStorage\.setItem\(key, open \? 'shown' : 'hidden'\);/);
  assert.match(l, /localStorage\.setItem\(GG_WHOLE_KEY/);
  // round 99: open when kept 'shown', for every chart of CHARTS, the G chart's under GG_KEY
  assert.match(src, /gg: \['ggtab', 'ggstrip', GG_KEY, \(\) => drawGG\(\)\]/);
  assert.match(src, /const CHART_OPEN = Object\.fromEntries\(Object\.entries\(CHARTS\)\.map\(\(\[name, \[, , key\]\]\) => \[name, localStorage\.getItem\(key\) === 'shown'\]\)\);/);
  assert.match(l, /checked: localStorage\.getItem\(GG_WHOLE_KEY\) !== 'hidden'/);
  const r = body('renderAll');
  assert.match(r, /showCharts\(\);/);
  assert.match(body('showCharts'), /\$\('#replayggbox'\)\.hidden = !\(on && CHART_OPEN\.gg\);/);
  assert.doesNotMatch(css, /#ggwrap/);
});

test('drive round 7: drawMoment marks the pieces shown with ggSpan, drawn or not; a double-click, Close and a new run clear', () => {
  const d = body('drawMoment');
  assert.match(d, /ggSpan\(/);
  assert.ok(d.indexOf('ggSpan(') < d.indexOf('drawGG()'), 'marked, then drawn');
  for (const f of ['ggSpan', 'ggStagePoints', 'ggScale']) assert.ok(new RegExp(String.raw`import \{[^}]*\b${f}\b[^}]*\} from '\./telemetry\.js'`).test(src), f);
  assert.match(body('clearGG'), /\.seen\.fill\(0\)/);
  assert.match(body('useReplay'), /RP\.gg = null;/);
  assert.match(body('closeReplay'), /RP\.gg = null;/);
  assert.match(src, /\bgg: null\b/);
  // the scale follows the run, worked out once with the run's state
  assert.match(body('ggState'), /ggScale\(/);
  // the dots live on offscreen canvases; the frame draws them and the dot for now, never every piece
  const g = body('drawGG');
  assert.equal([...g.matchAll(/drawImage\(/g)].length, 2, 'cloud and gathered dots');
  assert.match(g, /gAt\(/);
  for (const v of ['--accent', '--muted-text', '--line', '--fg-strong']) assert.ok(g.includes(`'${v}'`), v);
  assert.match(g, /devicePixelRatio/);
  assert.match(g, /stale/);
  assert.match(g, /\.checked/); // the cloud only when Whole run is ticked
  assert.doesNotMatch(src.slice(src.indexOf('function drawGG'), src.indexOf('function drawGG') + 4000), /for \(let p = 0; p < [^)]*\.n\b[^)]*\) \{\s*if \(g\.seen/);
});

test('review: no line of the replay\'s own help is muted, and the README words are plain', () => {
  assert.match(css, /#replay-help p:last-child\{color:var\(--fg\)\}/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('around the car top right (bottom left on a narrow view;'));
  assert.ok(readme.includes('with Shift to move it left and right, or drag it with the right mouse button;'));
  assert.ok(!readme.includes('move along'));
});

test('drive round 8: ggXY goes through ggClamp; the help ends with the line about clearing the chart', () => {
  assert.match(src, /const ggXY = [^]*?ggClamp\(lat, long, edge\)/);
  assert.match(src, /import \{[^}]*\bggClamp\b[^}]*\} from '\.\/telemetry\.js'/);
  const b = shown(body('renderReplayBar'));
  const help = b.slice(b.indexOf("id: 'replay-help'"));
  const scroll = help.indexOf("'Scroll over the timeline to zoom in and out. Shift and scroll moves it, and so does a drag with the right mouse button.'");
  // round 26: the G chart and map lines moved to their own panels; the scrolling line is the last again, seven lines in all
  assert.ok(scroll > 0);
  for (const gone of ['Double-click the G chart', 'Map colours:', 'Click the line on the map']) assert.ok(!help.includes(gone), gone);
  assert.ok(!help.slice(scroll + 10).includes("h('p'"), 'the last line');
  assert.equal([...help.matchAll(/h\('p', \{\}/g)].length, 10, 'ten lines in all (round 27 added the tracks line, round 51 the slides line, round 52 the pedals line; round 84c moved the ground lines, pedals and tracks lines to the 3D view\'s help; drive round 154 added four: the two new marks and the two checkbox lines)');
  // only the last line has a colour rule, and it is the normal one, so the scrolling line is normal too
  assert.match(css, /#replay-help p:last-child\{color:var\(--fg\)\}/);
  assert.doesNotMatch(css, /#replay-help p:(?!last-child)[^{]*\{[^}]*muted/);
});

test('drive round 8: the README says how to clear the chart', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('(open **G chart** at the left for a chart of the g over the stage played so far; double-click it to clear)'));
  assert.ok(!readme.includes('tick **G chart**') && !readme.includes('tick **Sideways chart**'), 'round 60: no checkbox to tick');
});

test('drive round 9: the replay\'s keys hang on the document, ask keyForReplay, and touch only their own keys', () => {
  assert.match(src, /document\.addEventListener\('keydown', replayKeys\);/);
  assert.match(src, /document\.addEventListener\('keyup', replayKeyUp\);/);
  assert.doesNotMatch(src, /onkeydown: replayKeys|onkeyup: replayKeyUp/);
  assert.match(src, /import \{[^}]*\bkeyForReplay\b[^}]*\} from '\.\/telemetry\.js'/);
  const k = body('replayKeys');
  assert.match(k, /keyForReplay\(\{/);
  assert.match(k, /closest\?\.\('\.replayctl'\)/);
  assert.match(k, /e\.defaultPrevented/);
  // no run, or a key that is not its own: returns before anything is prevented or asked
  const guard = k.indexOf('if (!R'), first = k.indexOf('preventDefault()');
  assert.ok(guard > 0 && first > guard, 'returns without a run first');
  assert.ok(k.indexOf("e.key === ' '") > 0 && k.indexOf("e.key === 'ArrowLeft'") > 0);
  assert.ok(k.indexOf('keyForReplay(') < first, 'the rule is asked before anything is prevented');
  // Space taken on press: its release is the replay's too, and only then
  assert.match(k, /spaceTaken = true/);
  const up = body('replayKeyUp');
  assert.match(up, /if \(e\.key !== ' ' \|\| !spaceTaken\) return;/);
  assert.match(up, /spaceTaken = false;\s*e\.preventDefault\(\);/);
});

test('drive round 9: the README does not say the keys need the focus on the controls', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(!readme.includes('while the controls have focus'));
  assert.ok(readme.includes('Keys anywhere on the page, except in a field or on a control reached with Tab: Space pauses'));
});

test('drive round 9 fix: the page tracks whether the focus was last moved with Tab, and passes it as byKeyboard', () => {
  assert.doesNotMatch(src, /focus-visible/);
  assert.match(src, /\nlet focusByKeyboard = false;/);
  assert.match(src, /document\.addEventListener\('pointerdown', \(\) => \{ focusByKeyboard = false; \}, true\);/);
  assert.match(src, /document\.addEventListener\('keydown', e => \{ if \(e\.key === 'Tab'\) focusByKeyboard = true; \}, true\);/);
  assert.match(body('replayKeys'), /byKeyboard: focusByKeyboard/);
  assert.doesNotMatch(body('replayKeys'), /focusVisible/);
});

test('drive round 10: the g the rows show is handed to the view as accel, from the one gAt call', () => {
  const d = body('drawMoment');
  assert.equal([...d.matchAll(/gAt\(/g)].length, 1);
  assert.match(d, /view\.set\(\{[^;]*accel: g[ ,}]/);
});

test('drive round 10: the recorded brake goes to the view, and --brake is in every theme block that has --warn', () => {
  assert.match(body('drawMoment'), /view\.set\(\{[^;]*brake: R\.cols\.brake\[mo\.index\]/);
  const warn = [...css.matchAll(/--warn:#[0-9A-Fa-f]{6};/g)].length;
  const brake = [...css.matchAll(/--brake:#[0-9A-Fa-f]{6};/g)].length;
  assert.ok(warn >= 3 && brake === warn, `${brake} --brake for ${warn} --warn`);
  assert.ok(css.includes('--brake:#D0321F;') && css.includes('--brake:#FF4A36;'));
  // each --brake sits in the same block as a --warn
  for (const block of css.split('}')) if (block.includes('--warn:#')) assert.ok(block.includes('--brake:#'), block.slice(0, 60));
});

test('drive round 10: the map is in a box with a Colours checkbox; red where the car slows down, green where it speeds up', () => {
  const l = shown(body('layout'));
  assert.match(l, /h\('div', \{ class: 'replaymapbox', id: 'replaymapbox', hidden: true \},\s*h\('canvas', \{ class: 'replaymap', id: 'replaymap'/);
  assert.match(l, /h\('label', \{ class: 'mapcolwrap', id: 'mapcolwrap', title: 'Red: the car slows down\. Green: it speeds up\.' \},\s*h\('input', \{ type: 'checkbox', id: 'mapcol'[^]*'Colours'\)/);
  assert.ok(src.includes("const MAPCOL_KEY = 'acr-setup-studio-mapcolours';"));
  assert.match(l, /checked: localStorage\.getItem\(MAPCOL_KEY\) !== '0'/);
  assert.match(l, /localStorage\.setItem\(MAPCOL_KEY, e\.target\.checked \? '1' : '0'\)/);
  const m = body('drawMap');
  assert.ok(m.includes("'--brake'") && m.includes("'--ok'"));
  assert.match(m, /getElementById\('mapcol'\)\?\.checked/);
  assert.match(m, /RP\.map\[`\$\{part\}Kinds`\]/); // behindKinds, aheadKinds
  assert.match(m, /globalAlpha = [^;]*0\.55/);
  assert.doesNotMatch(m, /forEach\([^\n]*stroke\(\)/);
  assert.doesNotMatch(m, /for \([^\n]*\) [^\n]*stroke\(\)/);
  assert.match(css, /\.replaymapbox\[hidden\]\{display:none\}/);
  assert.match(css, /\.mapcolwrap\{[^}]*font-size:11px[^}]*background:var\(--surface\)/);
});

test('drive round 10: the README names the g arrow, the brake lights and the map colours', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const phrase of ['a second arrow for the g on the car', 'red brake lights on the rear of the body', 'red where the car slows down and green where it speeds up, and unticking **Colours** on the map turns that off']) {
    assert.ok(readme.includes(phrase), phrase);
  }
});

test('drive round 11: the details\' spring column is named Spring (round 64; was Spring force), and Spring holds is nowhere', () => {
  // round 102: the heads are panelWords', and the details' head row is built from them after the names column's empty head
  assert.ok(body('detailCells').includes("const heads = look.heads.map((t, i) => { const th = h('th', {}); setHead(th, t, i < 2 ? look.units[i] : Infinity); return th; });") && body('detailCells').includes("h('thead', {}, h('tr', {}, h('th', {}, ''), ...heads))")) // drive round 163: the heads kept, for the help box;
  assert.deepEqual(panelLook().heads, ['Spring at wheel', 'Wheel rate', 'Tyre: load, squash', 'Stops', 'Slip']);
  assert.equal(panelLook().folded, 'Suspension', 'the collapsed bar\'s word');
  assert.ok(!src.includes("tr('Spring')"), 'the plain Spring head is gone: the head is Spring at wheel, or Spring force with Spring only ticked');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(!src.includes('Spring holds') && !readme.includes('Spring holds'));
  for (const f of ['js/setups/view3d.js', 'js/setups/telemetry.js', 'js/setups/replay.js']) {
    assert.ok(!readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').includes('Spring holds'), f);
  }
});

test('drive round 12: --gforce is in every theme block that has --brake; the README names the g number and the Colours wording is plain', () => {
  const brake = [...css.matchAll(/--brake:#[0-9A-Fa-f]{6};/g)].length;
  assert.ok(brake >= 3 && [...css.matchAll(/--gforce:#[0-9A-Fa-f]{6};/g)].length === brake);
  assert.ok(css.includes('--gforce:#9A7400;') && css.includes('--gforce:#F2C230;'));
  for (const block of css.split('}')) if (block.includes('--brake:#')) assert.ok(block.includes('--gforce:#'), block.slice(0, 60));
  // the g arrow's own colour (the owner's wish of 17 December), light and dark, in the same blocks
  assert.equal([...css.matchAll(/--garrow:#[0-9A-Fa-f]{6};/g)].length, brake);
  // violet, darker on the light theme (the owner's choice of 17 December, after near-white was lost among the wireframe's lines)
  assert.ok(css.includes('--garrow:#6B46C1;') && css.includes('--garrow:#B79CFF;'));
  assert.ok(!css.includes('--garrow:#212529;') && !css.includes('--garrow:#F5F2EB;'));
  for (const block of css.split('}')) if (block.includes('--brake:#')) assert.ok(block.includes('--garrow:#'), block.slice(0, 60));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('and unticking **Colours** on the map turns that off'));
  assert.ok(!readme.includes('box on the map'));
  assert.ok(readme.includes('a second arrow for the g on the car, with its size at the tip'));
});

test('drive round 14: the scroll wheel zooms the map, caught on the stage before the 3D view sees it', () => {
  assert.ok(src.includes("const MAPRADIUS_KEY = 'acr-setup-studio-mapradius';"));
  assert.match(src, /mapRadius: storedMapRadius\(\)/);
  assert.match(body('storedMapRadius'), /MAPRADIUS_KEY/);
  assert.match(body('storedMapRadius'), /mapZoom\(/);
  assert.match(body('layout'), /\$\('\.viewstage'\)\.addEventListener\('wheel', mapWheel, \{ passive: false, capture: true \}\);/);
  const w = body('mapWheel');
  const guardRun = w.indexOf('!S.replay'), rect = w.indexOf('getBoundingClientRect()'), prevent = w.indexOf('e.preventDefault()'), stop = w.indexOf('e.stopPropagation()');
  assert.ok(guardRun > 0 && rect > guardRun && prevent > rect && stop > rect, 'run and rectangle are checked before anything is prevented');
  assert.match(w, /replaymapbox/);
  assert.match(w, /mapZoom\(RP\.mapRadius, e\.deltaY, e\.deltaMode, mapReach\(S\.replay\.cols\)\)/);
  // stored and redrawn only when the radius changed
  const changed = w.indexOf('!== RP.mapRadius') > 0 ? w.indexOf('!== RP.mapRadius') : w.indexOf('=== RP.mapRadius');
  assert.ok(changed > w.indexOf('e.stopPropagation()'), 'checked after the event is taken');
  assert.ok(w.indexOf('localStorage.setItem(MAPRADIUS_KEY') > changed && w.indexOf('RP.dirty = true') > changed, 'stored and redrawn after the check');
  // the canvas keeps letting the pointer through
  assert.match(css, /\.replaymap\{[^}]*pointer-events:none/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('scroll over it to zoom it, drag with the right mouse button to move it, double-click an empty place to put the car back in the middle; its line is red where'));
});

test('drive round 21: drawMoment hands each wheel\'s turn to the view; the view draws spokes in the rim circle\'s colour', () => {
  const d = body('drawMoment');
  assert.match(d, /wheelTurns\(R\.cols\)/);
  assert.match(d, /view\.set\(\{[^;]*spin[,: }]/);
  assert.match(src, /import \{[^}]*\bwheelTurns\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(src, /import \{[^}]*\bWHEELS\b[^}]*\} from '\.\/replay\.js'/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes("The wheels turn with each wheel's own recorded speed, so a spinning or a locked wheel shows."));
});

test('drive round 22: the - and + keys step the speed through one function the select shares', () => {
  const k = body('replayKeys');
  for (const key of ["'-'", "'_'", "'+'", "'='"]) assert.ok(k.includes(key), key);
  assert.match(k, /speedStep\(REPLAY_SPEEDS, R\.speed, /);
  assert.ok(k.indexOf('keyForReplay(') < k.indexOf('speedStep('), 'the check comes before the step');
  assert.ok(k.indexOf('keyForReplay(') < k.indexOf('e.preventDefault()'));
  const set = body('setReplaySpeed');
  assert.match(set, /R\.speed = /);
  assert.match(set, /localStorage\.setItem\(SPEED_KEY/);
  assert.match(set, /getElementById\('replay-speed'\)/);
  assert.match(body('renderReplayBar'), /onchange: e => setReplaySpeed\(Number\(e\.target\.value\)\)/);
  assert.match(k, /setReplaySpeed\(/);
  assert.ok(srcShown.includes("title: 'Speed (- slower, + faster)'"));
  assert.ok(srcShown.includes("'aria-label': 'Speed'"));
  assert.match(src, /import \{[^}]*\bspeedStep\b[^}]*\} from '\.\/telemetry\.js'/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('Left and Right step, with Shift 0.1 s, - and + make it slower and faster.'));
});

test('drive round 23: a click on the map\'s line jumps there, with a snap point', () => {
  assert.match(src, /const MAP_SNAP_PX = 12;/);
  assert.match(src, /import \{[^}]*\bmapPick\b[^}]*\} from '\.\/telemetry\.js'/);
  const stage = src.slice(src.indexOf("$('.viewstage').addEventListener('wheel'"));
  assert.match(stage, /\$\('\.viewstage'\)\.addEventListener\('pointermove', mapPointerMove, \{ capture: true \}\)/);
  assert.match(stage, /\$\('\.viewstage'\)\.addEventListener\('pointerdown', mapPointerDown, \{ capture: true \}\)/);
  assert.match(stage, /\$\('\.viewstage'\)\.addEventListener\('pointerleave', mapPointerLeave\)/);
  const down = body('mapPointerDown');
  const checks = Math.max(down.indexOf('e.button'), down.indexOf('RP.mapSnap'), down.indexOf('pointInMap(e)'));
  assert.ok(down.indexOf('e.button') >= 0 && down.indexOf('S.replay') >= 0 && down.indexOf('RP.mapSnap') >= 0 && down.indexOf('pointInMap(e)') >= 0);
  assert.ok(down.indexOf('e.preventDefault()') > checks, 'prevent only after the checks');
  assert.ok(down.indexOf('e.stopPropagation()') > checks, 'stop only after the checks');
  assert.match(down, /RP\.mapSnap\.time/);
  assert.match(down, /R\.cols\.t\[0\]/);
  assert.match(down, /R\.cols\.t\[R\.cols\.n - 1\]/);
  assert.match(down, /RP\.dirty = true/);
  assert.match(down, /updateReplayControls\(\)/);
  assert.doesNotMatch(down, /R\.playing\s*=|togglePlay|pause/, 'playing is not touched');
  const move = body('mapPointerMove');
  assert.doesNotMatch(move, /stopPropagation|preventDefault/);
  assert.match(move, /e\.buttons === 0/);
  assert.match(move, /pointInMap\(e\)/);
  const inside = body('pointInMap');
  assert.match(inside, /replaymapbox/);
  assert.match(inside, /mapcolwrap/);
  assert.match(body('mapPointerLeave'), /RP\.mapPointer = null/);
  const draw = body('drawMap');
  assert.match(draw, /mapPick\(R\.cols, RP\.map, [^)]*MAP_SNAP_PX \/ scale\)/);
  assert.match(draw, /RP\.mapSnap = null/);
  const snapAt = draw.indexOf('if (RP.mapSnap) {'), carAt = draw.indexOf('ctx.moveTo(cx, cy - 11)');
  assert.ok(snapAt > 0 && carAt > snapAt);
  assert.match(draw.slice(snapAt, carAt), /ctx\.arc\([^\n]*\);[^]*fillStyle = col\('--accent'\)/, 'the snap point is the accent');
  assert.match(draw.slice(carAt - 80, carAt), /fillStyle = col\('--accent'\)/, 'and so is the triangle of the car');
  assert.match(draw, /style\.cursor = /);
  assert.ok(draw.indexOf('mapPick(') < draw.indexOf('ctx.moveTo(cx, cy - 11)'), 'the car triangle is drawn after the snap');
  assert.match(body('closeReplay'), /RP\.mapSnap = null/);
  assert.match(body('closeReplay'), /RP\.mapPointer = null/);
  assert.match(css, /\.replaymap\{[^}]*pointer-events:none/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('A click on the line jumps there'));
});

test('drive round 24: buttons that jump 1 second back and forward, without touching the playing', () => {
  assert.match(src, /const REPLAY_SKIP_S = 1;/);
  const bar = shown(body('renderReplayBar'));
  const row = bar.slice(bar.indexOf("h('div', { class: 'replayctl' }"));
  const at = id => row.indexOf(`'${id}'`);
  assert.ok(at('replay-skipback') > 0 && at('replay-skipback') < at('replay-back'), 'first in the row');
  assert.ok(at('replay-skipfwd') > at('replay-fwd') && at('replay-skipfwd') < row.indexOf('speed,'), 'after the forward step, before the speed');
  assert.ok(row.includes('`−${REPLAY_SKIP_S} s`') && row.includes('`+${REPLAY_SKIP_S} s`'));
  assert.ok(row.includes("'Back 1 second (Ctrl+Left arrow)'") && row.includes("'Forward 1 second (Ctrl+Right arrow)'"));
  assert.match(row, /skipButton\(-REPLAY_SKIP_S, `−\$\{REPLAY_SKIP_S\} s`, 'replay-skipback', 'Back 1 second \(Ctrl\+Left arrow\)'\)/);
  assert.match(row, /skipButton\(REPLAY_SKIP_S, `\+\$\{REPLAY_SKIP_S\} s`, 'replay-skipfwd', 'Forward 1 second \(Ctrl\+Right arrow\)'\)/);
  const skip = body('skipBy');
  assert.doesNotMatch(skip, /playing/);
  assert.match(skip, /R\.time = Math\.max\(R\.cols\.t\[0\], Math\.min\(R\.cols\.t\[R\.cols\.n - 1\], R\.time \+ dt\)\);/);
  assert.match(skip, /RP\.dirty = true/);
  assert.match(skip, /updateReplayControls\(\)/);
  assert.match(body('skipButton'), /skipBy\(dt\)/);
  assert.match(body('jumpBy'), /R\.playing = false/, 'the arrow keys still pause');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('-1 s and +1 s buttons jump 1 second'));
});

test('drive round 63: Ctrl+Left and Ctrl+Right skip 1 second, through the same skipBy as the buttons', () => {
  const k = body('replayKeys');
  assert.match(k, /const skip = arrow && e\.ctrlKey && !e\.shiftKey;/, 'Shift excluded');
  assert.match(k, /keyForReplay\(\{[^}]*\bskip\b[^}]*\}\)/, 'the fact is handed to the rule');
  assert.ok(k.indexOf('keyForReplay(') < k.indexOf('skipBy('), 'the rule is asked before the skip');
  assert.ok(k.indexOf('keyForReplay(') < k.indexOf('e.preventDefault()'), 'and before preventDefault');
  assert.match(k, /if \(skip\) skipBy\(dir \* REPLAY_SKIP_S\);/);
  assert.ok(k.indexOf('skipBy(') < k.indexOf('jumpBy('), 'the skip comes before the Shift step');
  assert.doesNotMatch(k, /e\.repeat[^;]*skip|skip[^;]*e\.repeat/, 'held, the key repeats');
  const doc = src.slice(src.indexOf('The replay\'s keys, from anywhere'), src.indexOf('function replayKeys('));
  assert.ok(doc.includes('Ctrl+Left and Ctrl+Right'), 'the comment names the pair');
  assert.ok(src.includes("'Back 1 second (Ctrl+Left arrow)'") && src.includes("'Forward 1 second (Ctrl+Right arrow)'"));
  assert.match(srcShown, /skipButton\(-REPLAY_SKIP_S, `−\$\{REPLAY_SKIP_S\} s`, 'replay-skipback', 'Back 1 second \(Ctrl\+Left arrow\)'\)/);
  assert.match(srcShown, /skipButton\(REPLAY_SKIP_S, `\+\$\{REPLAY_SKIP_S\} s`, 'replay-skipfwd', 'Forward 1 second \(Ctrl\+Right arrow\)'\)/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('The -1 s and +1 s buttons jump 1 second back and forward, and so do Ctrl+Left and Ctrl+Right.'));
});

test('drive round 95: the skip buttons\' labels, titles, Japanese and README all name REPLAY_SKIP_S', () => {
  // the labels are made from the constant; the titles are whole keys (a sentence is never built from parts), so this
  // holds them to it: a change of the constant alone fails here until every text that names it follows
  const n = Number(src.match(/^const REPLAY_SKIP_S = (\d+(?:\.\d+)?);/m)[1]);
  const seconds = `${n} second${n === 1 ? '' : 's'}`;
  const row = shown(body('renderReplayBar'));
  const back = `Back ${seconds} (Ctrl+Left arrow)`, fwd = `Forward ${seconds} (Ctrl+Right arrow)`;
  assert.ok(row.includes(`skipButton(-REPLAY_SKIP_S, \`−\${REPLAY_SKIP_S} s\`, 'replay-skipback', '${back}')`), back);
  assert.ok(row.includes(`skipButton(REPLAY_SKIP_S, \`+\${REPLAY_SKIP_S} s\`, 'replay-skipfwd', '${fwd}')`), fwd);
  const ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  assert.deepEqual([ja[back], ja[fwd]], [`${n}秒戻る（Ctrl+←）`, `${n}秒進む（Ctrl+→）`]);
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8'));
  const segundos = `${n} segundo${n === 1 ? '' : 's'}`;
  assert.deepEqual([es[back], es[fwd]], [`Atrás ${segundos} (Ctrl+flecha izquierda)`, `Adelante ${segundos} (Ctrl+flecha derecha)`]);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes(`The -${n} s and +${n} s buttons jump ${seconds} back and forward, and so do Ctrl+Left and Ctrl+Right.`));
  assert.match(body('replayKeys'), /if \(skip\) skipBy\(dir \* REPLAY_SKIP_S\);/, 'the keys follow the constant');
});

test('drive round 25: a drag with the right button moves the zoomed timeline', () => {
  assert.match(src, /import \{[^}]*\bdragSpan\b[^}]*\} from '\.\/telemetry\.js'/);
  const bar = shown(body('renderReplayBar'));
  const from = bar.indexOf("const timeline = h('canvas'");
  const tl = bar.slice(from, bar.indexOf('bar.replaceChildren(', from));
  const down = tl.slice(tl.indexOf("addEventListener('pointerdown'"), tl.indexOf("addEventListener('pointermove'"));
  assert.match(down, /e\.button === 2/);
  assert.match(down, /RP\.tlDrag = \{[^}]*x: e\.clientX[^}]*span: RP\.zoom/);
  assert.match(down, /setPointerCapture/);
  assert.match(down, /e\.button !== 0/);
  const right = down.slice(down.indexOf('e.button === 2'), down.indexOf('e.button !== 0'));
  assert.doesNotMatch(right, /seekTo/, 'the right button sets no time');
  assert.match(down, /seekTo\(e\)/, 'the left button still seeks');
  const move = tl.slice(tl.indexOf("addEventListener('pointermove'"), tl.indexOf("addEventListener('wheel'"));
  const drag = move.indexOf('dragSpan(RP.tlDrag.span, e.clientX - RP.tlDrag.x');
  assert.ok(drag > 0 && move.indexOf('seekTo(e)') > drag, 'dragSpan during the right drag, seekTo only otherwise');
  assert.match(move, /RP\.tlDrag[^]*?else[^]*?seekTo\(e\)/);
  assert.match(move, /drawTimeline\(\)/);
  assert.match(tl, /for \(const ev of \['pointerup', 'pointercancel', 'lostpointercapture'\]\) timeline\.addEventListener\(ev, endTimelineDrag\)/);
  assert.match(body('endTimelineDrag'), /RP\.tlDrag = null/);
  assert.match(tl, /addEventListener\('contextmenu', e => e\.preventDefault\(\)\)/);
  assert.match(src, /style\.cursor = 'grabbing'/);
  const upd = body('updateReplayControls');
  assert.match(upd, /if \(!RP\.tlDrag\) RP\.zoom = followSpan\(/);
  assert.match(upd, /RP\.followed = R\.time/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('with Shift to move it left and right, or drag it with the right mouse button;'));
});

test('drive round 26: the map and the G chart have their own help panels', () => {
  const layoutSrc = shown(body('layout'));
  // the timeline's help lost the three lines (see the round-8 rule, adapted)
  const gg = layoutSrc.slice(layoutSrc.indexOf("id: 'replayggbox'"), layoutSrc.indexOf("id: 'replayslidebox'"));
  const bar = gg.slice(gg.indexOf("class: 'ggbar'"), gg.indexOf("h('canvas', { class: 'replaygg'"));
  assert.ok(bar.indexOf("id: 'gg-helpbtn'") > 0 && bar.indexOf("id: 'gg-helpbtn'") < bar.indexOf("id: 'ggsize'"), 'before the size button, in the bar');
  assert.ok(bar.includes("'aria-controls': 'gg-help'") && bar.includes("'aria-label': 'What the G chart shows'") && bar.includes("'aria-expanded': 'false'"));
  const ggPanel = gg.slice(gg.indexOf("id: 'gg-help'"));
  assert.match(ggPanel, /^id: 'gg-help', hidden: true/);
  assert.equal([...ggPanel.matchAll(/h\('p', \{\}/g)].length, 3); // round 84c follow-up 1: the axes' line first; drive round 147: the wheel's
  assert.ok(ggPanel.includes("h('p', {}, 'Double-click the G chart to clear the part you have played.')"));
  // round 99: up to the suspension chart's tab, which stands under the map in its column
  const mapSrc = layoutSrc.slice(layoutSrc.indexOf("id: 'replaymapbox'"), layoutSrc.indexOf("id: 'susptab'"));
  assert.ok(mapSrc.includes("id: 'map-helpbtn'") && mapSrc.includes("id: 'map-help'"));
  assert.ok(mapSrc.includes("'aria-controls': 'map-help'") && mapSrc.includes("'aria-label': 'What the map shows'") && mapSrc.includes("'aria-expanded': 'false'"));
  const mapPanel = mapSrc.slice(mapSrc.indexOf("id: 'map-help'"));
  assert.equal([...mapPanel.matchAll(/h\('p', \{\}/g)].length, 7); // round 31: a fifth line, round 43: a sixth, round 84c follow-up 1: the Slides line
  const m1 = mapPanel.indexOf("'Map colours: red where the car slows down, green where it speeds up.'");
  const m1b = mapPanel.indexOf("'Orange edge on the line: the best slides of the stage, 7 at most. The stronger the colour, the higher that slide\\'s score.'");
  assert.ok(m1b > m1 && m1b < mapPanel.indexOf("'Click the line"), 'round 43: the slides line straight after the colours line');
  const m2 = mapPanel.indexOf("'Click the line on the map to jump to that place.'");
  const m3 = mapPanel.indexOf("'Scroll over the map to zoom in and out.'");
  const m4 = mapPanel.indexOf("'Drag with the right mouse button to move the map.'");
  const m5 = mapPanel.indexOf("'Double-click an empty place on the map to put the car back in the middle.'");
  assert.ok(m1 > 0 && m2 > m1 && m3 > m2 && m4 > m3 && m5 > m4, 'five lines in order, the double-click line last');
  // the map's pointer rules leave out the button as they do the Colours label
  const pm = body('pointInMap');
  assert.match(pm, /map-helpbtn/);
  assert.match(pm, /mapcolwrap/);
  // toggles, and closing or loading a run closes both
  assert.match(body('toggleBoxHelp'), /aria-expanded/);
  const shut = body('closeBoxHelps');
  for (const id of ['gg-help', 'map-help', 'gg-helpbtn', 'map-helpbtn', 'slide-help', 'slide-helpbtn', 'susp-help', 'susp-helpbtn']) assert.ok(shut.includes(id), id);
  assert.match(shut, /hidden = true/);
  assert.match(shut, /'aria-expanded', 'false'/);
  assert.match(body('closeReplay'), /closeBoxHelps\(\)/);
  assert.match(body('useReplay'), /closeBoxHelps\(\)/);
  // css
  assert.match(css, /#map-helpbtn\{[^}]*pointer-events:auto/);
  assert.match(css, /\.replaymap\{[^}]*pointer-events:none/);
  assert.match(css, /\.boxhelp\{[^}]*position:absolute/);
  assert.match(css, /\.boxhelp p:last-child\{[^}]*margin:0/);
  assert.doesNotMatch(css, /\.boxhelp p[^{]*\{[^}]*muted/);
  assert.ok(!layoutSrc.includes("class: 'simhelp', id: 'gg-help'") && !layoutSrc.includes("class: 'simhelp', id: 'map-help'"), 'not .simhelp, whose last line is muted');
  assert.match(css, /\.minihelp\{[^}]*width:18px/);
  assert.match(css, /\.minihelp\[aria-expanded="true"\]/);
  assert.match(css, /\.minihelp:focus-visible/);
});

test('drive round 25 fix: the drag guard, the cursor reset, the clean-ups and the seek branch are pinned', () => {
  const bar = shown(body('renderReplayBar'));
  const from = bar.indexOf("const timeline = h('canvas'");
  const tl = bar.slice(from, bar.indexOf('bar.replaceChildren(', from));
  const down = tl.slice(tl.indexOf("addEventListener('pointerdown'"), tl.indexOf("addEventListener('pointermove'"));
  const stale = down.indexOf('if (RP.tlDrag && !RP.tlDrag.el.isConnected) RP.tlDrag = null;');
  const guard = down.indexOf('if (RP.tlDrag) return;');
  assert.ok(stale > 0 && guard > stale, 'a drag left on a canvas that is gone is dropped before the guard');
  assert.ok(down.indexOf('e.button === 2') > guard, 'the guard comes first');
  const move = tl.slice(tl.indexOf("addEventListener('pointermove'"), tl.indexOf("addEventListener('wheel'"));
  const other = move.indexOf('} else if (timeline.hasPointerCapture(e.pointerId)) seekTo(e);');
  assert.ok(other > move.indexOf('dragSpan('), 'seekTo only in the else branch');
  assert.equal(move.split('seekTo(').length, 2, 'seekTo once');
  assert.match(body('endTimelineDrag'), /RP\.tlDrag\.el\.style\.cursor = '';\s*RP\.tlDrag = null;/);
  assert.match(body('closeReplay'), /RP\.tlDrag = null;/);
  assert.match(body('updateReplayControls'), /if \(RP\.tlDrag && !RP\.tlDrag\.el\.isConnected\) RP\.tlDrag = null;/);
});

test('drive round 26 fix: the map\'s help button gets the .minihelp look past `.viewctl button`', () => {
  // `.viewctl button` (specificity 0,1,1) sets the map button's font, padding and radius; `.minihelp` alone (0,1,0) loses to it
  assert.match(css, /\.viewctl button\{[^}]*padding:4px 8px/);
  const look = css.match(/\.minihelp,\.viewctl \.minihelp\{([^}]*)\}/);
  assert.ok(look, 'a rule at least as specific as .viewctl button');
  assert.match(look[1], /width:18px/);
  assert.match(look[1], /height:18px/);
  assert.match(look[1], /border-radius:50%/);
  assert.match(look[1], /padding:0/);
  assert.match(look[1], /font:600 11px/);
  assert.match(look[1], /color:var\(--accent-text\)/);
  assert.match(look[1], /border:1px solid var\(--accent-edge\)/);
  const open = css.match(/\.minihelp\[aria-expanded="true"\],\.viewctl \.minihelp\[aria-expanded="true"\]\{([^}]*)\}/);
  assert.ok(open, 'open look as specific');
  assert.match(open[1], /background:var\(--accent-wash\)/);
  assert.ok(css.indexOf('.viewctl .minihelp[aria-expanded') > css.indexOf('.minihelp,.viewctl .minihelp{'), 'open after closed');
});

test('drive round 27: the help says whose tracks the ground lines are', () => {
  const b = shown(body('renderReplayBar'));
  const help = b.slice(b.indexOf("id: 'replay-help'"));
  const tracks = "h('p', {}, 'The lines in front of the car are the tracks of the front wheels. The lines behind the car are the tracks of the rear wheels.'),";
  const scroll = "h('p', {}, 'Scroll over the timeline";
  // round 84c: the tracks line is the 3D view's, the first of its replay lines; follow-up 1: those come before the
  // anti-roll bar's line, directly after the line of the dot to grab (left out in a replay)
  const sh = shown(body('showHelp'));
  const grab = "...(S.replay ? [] : [h('p', {}, 'Grab a dot over a wheel, or anywhere on the dashed centre line, and drag to move the suspension.')]),";
  assert.ok(sh.includes(grab + '\n    // a run loaded: what the view draws of it (ground lines, the two arrows), before the anti-roll bar\'s\n'
    + '    // line, which stays last in both modes (the panel\'s last line is the muted one)\n    ...(S.replay ? [\n      ' + tracks), 'the first line of a replay, after the grab line');
  assert.equal(srcShown.split(tracks).length, 2, 'once');
  assert.ok(!help.includes(tracks), 'not in the timeline\'s help');
  assert.equal([...help.matchAll(/h\('p', \{\}/g)].length, 10); // drive round 154: four lines more
  assert.ok(!help.slice(help.indexOf(scroll) + 10).includes("h('p'"), 'the scrolling line is still the last');
});

test('drive round 30: a drag with the right button moves the map', () => {
  assert.match(src, /import \{[^}]*\bmapPan\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(src, /mapPan: \{ x: 0, y: 0 \}, mapDrag: null/);
  const draw = body('drawMap');
  const sc = draw.indexOf('const scale = Math.min(W, H) / 2 / RP.mapRadius;');
  const cc = draw.indexOf('const cx = W / 2 - RP.mapPan.x * scale, cy = H / 2 + RP.mapPan.y * scale;');
  assert.ok(sc > 0 && cc > sc, 'cx, cy from the pan, after the scale');
  // drive round 157: through viewCursor, which a snap point on a track also makes a pointer
  assert.ok(draw.includes('view.style.cursor = viewCursor();'), 'the draw does not undo the grabbing cursor');
  assert.match(body('viewCursor'), /return RP\.mapDrag \? 'grabbing' : RP\.mapSnap \|\| RP\.trackSnap \? 'pointer' : '';/);
  // the press
  const down = body('mapDragDown');
  const branch = down.match(/if \(e\.button === 2 && R\?\.replay && pointInMap\(e\)\) \{([^]*?)\n  \}/);
  assert.ok(branch, 'right button, a run, over the map');
  assert.match(branch[1], /e\.preventDefault\(\)/);
  assert.match(branch[1], /e\.stopPropagation\(\)/);
  assert.match(branch[1], /e\.currentTarget\.setPointerCapture\(e\.pointerId\)/);
  assert.match(branch[1], /RP\.mapDrag = \{ id: e\.pointerId, x: e\.clientX, y: e\.clientY, pan: RP\.mapPan \}/);
  assert.match(branch[1], /setMapDragCursor\(true\)/);
  assert.ok(!/preventDefault|stopPropagation/.test(down.replace(branch[0], '')), 'nothing is stopped outside that branch');
  assert.doesNotMatch(down, /if \(RP\.mapDrag\)[^\n]*return/, 'a stale drag blocks nothing');
  assert.match(src, /\$\('\.viewstage'\)\.addEventListener\('pointerdown', mapDragDown, \{ capture: true \}\)/);
  // the move
  const move = body('mapPointerMove');
  const held = move.match(/if \(RP\.mapDrag && e\.pointerId === RP\.mapDrag\.id\) \{([^]*?)\n  \}/);
  assert.ok(held, 'only while a drag is held, and for its pointer');
  assert.match(held[1], /RP\.mapPan = mapPan\(RP\.mapDrag\.pan, e\.clientX - RP\.mapDrag\.x, e\.clientY - RP\.mapDrag\.y, Math\.min\(c\.clientWidth, c\.clientHeight\) \/ 2 \/ RP\.mapRadius, RP\.mapRadius\)/);
  assert.match(held[1], /RP\.dirty = true/);
  assert.match(held[1], /e\.buttons === 0/, 'a drag whose release was missed ends at the next move');
  assert.equal(move.split('mapPan(').length, 2, 'mapPan once');
  // the end
  assert.match(src, /for \(const ev of \['pointerup', 'pointercancel', 'lostpointercapture'\]\) \$\('\.viewstage'\)\.addEventListener\(ev, endMapDrag\)/);
  const end = body('endMapDrag');
  assert.match(end, /e\.pointerId !== RP\.mapDrag\.id/);
  assert.match(end, /RP\.mapDrag = null/);
  assert.match(end, /setMapDragCursor\(false\)/);
  assert.ok(end.indexOf('RP.mapDrag = null') < end.indexOf('setMapDragCursor(false)'));
  // zoom keeps the pan inside, close and load reset
  assert.match(body('mapWheel'), /RP\.mapRadius = radius;\s*RP\.mapPan = mapPan\(RP\.mapPan, 0, 0, 1, radius\)/);
  for (const name of ['closeReplay', 'useReplay']) {
    assert.match(body(name), /RP\.mapPan = \{ x: 0, y: 0 \};/, name);
    assert.match(body(name), /RP\.mapDrag = null;/, name);
    assert.match(body(name), /setMapDragCursor\(false\);/, `${name} resets the drag cursor`);
  }
  assert.match(css, /\.replaymap\{[^}]*pointer-events:none/);
});

test('drive round 30 fix: the grabbing cursor is set on the element that holds the pointer, and on the view', () => {
  const set = body('setMapDragCursor');
  assert.match(set, /document\.querySelector\('\.viewstage'\)/, 'the stage holds the capture');
  assert.match(set, /document\.getElementById\('view'\)/, 'and the view under it keeps it too');
  assert.match(set, /style\.cursor = on \? 'grabbing' : ''/);
  assert.doesNotMatch(body('drawMap'), /viewstage/, 'drawMap leaves the stage alone');
});

test('drive round 31: a double-click on an empty place of the map centres the car again', () => {
  assert.match(src, /\$\('\.viewstage'\)\.addEventListener\('dblclick', mapDoubleClick, \{ capture: true \}\)/);
  const dbl = body('mapDoubleClick');
  const branch = dbl.match(/if \(R\?\.replay && pointInMap\(e\) && !RP\.mapSnap\) \{([^]*?)\n  \}/);
  assert.ok(branch, 'a run, over the map, off the line');
  assert.match(branch[1], /RP\.mapPan = \{ x: 0, y: 0 \};/);
  assert.match(branch[1], /RP\.dirty = true;/);
  assert.match(branch[1], /e\.preventDefault\(\);/);
  assert.match(branch[1], /e\.stopPropagation\(\);/);
  assert.ok(!/preventDefault|stopPropagation|RP\.mapPan|RP\.dirty/.test(dbl.replace(branch[0], '')), 'nothing outside that branch');
});

test('drive round 32: the panel of values greys what depends on the setup when it is not the one driven; the warning is only in the red box', () => {
  // round 96: the warning's three sentences, each written once (in checkText), so every place shows the same three
  for (const s of ['This is most likely not the setup you drove.', 'The replay may not be exact.', 'Select the setup you drove in the list on the left.']) {
    assert.equal(src.split(s).length, 2, `written once: ${s}`);
    assert.ok(body('checkText').includes(`tr('${s}')`), `in checkText: ${s}`);
  }
  // round 102: drawReadout, on every car
  const b = body('drawReadout');
  // task 4: greyed when the springs say so (setupOff)
  assert.match(b, /box\.classList\.toggle\('offsetup', setupOff\(S\.replay\?\.check\)\);/);
  // the warning is shown once, in the red box over the replay's picture (showSetupAlert); the panel has no line for it
  assert.ok(!/checkText|warn/.test(b));
  assert.equal(src.split('checkText(').length - 1, 2, 'its definition and showSetupAlert');
  assert.ok(body('showSetupAlert').includes('checkText('));
  for (const gone of ['readwarn', 'alertmark', "'warned'"]) assert.ok(!src.includes(gone) && !css.includes(gone.replace(/'/g, '')), gone);
  assert.ok(!css.includes('.warned'));
  // css
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]).filter(([sel]) => sel.includes('.offsetup'));
  const grey = rules.filter(([, body]) => body.includes('var(--muted-text)') && body.includes('opacity:.55'));
  const names = grey.flatMap(([sel]) => sel.split(',').map(s => s.trim()));
  // the details' value cells: Spring, Stiffness, Tyre, Stops, Spin / lock (round 105 fix 4)
  for (const n of [2, 3, 4, 5, 6]) assert.ok(names.includes(`.readout.offsetup .simtable td:nth-child(${n})`), `cell ${n}`);
  assert.ok(names.includes('.readout.offsetup .arbline'));
  assert.ok(!rules.some(([sel]) => /nth-child\(1\)|thead|\bth\b/.test(sel)), 'the names and the head stay');
  // round 66: the tyre column is greyed through the same rule (one rule with these declarations), and `in the air` loses its accent
  assert.equal(grey.length, 1, 'one grey rule, no second rule with the same declarations');
  const air = rules.find(([sel]) => /\.air\b/.test(sel));
  assert.ok(air, 'a rule under .offsetup for .air');
  assert.match(air[0], /^\.readout\.offsetup \.simtable \.air$/); // 0,4,0 against .simtable .air 0,2,0
  assert.match(air[1], /color:var\(--muted-text\)/);
  assert.doesNotMatch(air[1], /opacity/, 'the cell is greyed already');
  const stop = rules.find(([sel]) => sel.includes('td.onstop'));
  assert.ok(stop, 'a stop cell rule under .offsetup');
  assert.match(stop[0], /^\.readout\.offsetup \.simtable td\.onstop$/); // 0,4,1 against .simtable td.onstop 0,2,1
  assert.match(stop[1], /font-weight:400/);
  assert.match(stop[1], /color:var\(--muted-text\)/);
  // round 98: the main panel's drawing greyed as well
  assert.match(css, /\.readout\.offsetup \.readsvg\{opacity:\.55;filter:grayscale\(1\)\}/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('the panel of values greys the values worked out from the setup.'));
  assert.ok(!readme.includes('says it too'));
  assert.ok(!readme.includes('table of values'), 'round 102: no table of values in the README');
});

test('drive round 33: the panel of values has its own help, kept apart from the redrawn numbers', () => {
  const lay = shown(body('layout'));
  // the wrapper holds the box and, beside it (not in it), the button and the panel
  const wrap = lay.slice(lay.indexOf("class: 'readoutwrap', id: 'readoutwrap'"));
  const box = wrap.indexOf("class: 'readout', id: 'readout', hidden: true }),");
  const btn = wrap.indexOf("id: 'readout-helpbtn'");
  const panel = wrap.indexOf("id: 'readout-help'");
  assert.ok(box > 0 && btn > box && panel > btn, 'readout, then the button, then the panel, as siblings');
  assert.match(wrap, /class: 'minihelp', id: 'readout-helpbtn', 'aria-expanded': 'false',\s*'aria-controls': 'readout-help', 'aria-label': 'What the table shows', onclick: \(\) => toggleBoxHelp\('readout-helpbtn', 'readout-help'\) \}, '\?'\)/);
  assert.match(wrap, /h\('div', \{ class: 'boxhelp', id: 'readout-help', hidden: true \}\)/);
  assert.ok(!/class: '[^']*simhelp[^']*', id: 'readout-help'/.test(wrap), 'not .simhelp');
  // the redraw works on #readout only, and builds neither (round 102: drawReadout, on every car)
  const r = body('drawReadout');
  assert.match(r, /const box = \$\('#readout'\);/);
  assert.ok(!r.includes('readout-helpbtn') && !r.includes("class: 'minihelp'") && !r.includes("class: 'boxhelp'"), 'the redraw builds neither');
  assert.match(r, /syncReadoutHelp\(\);/);
  assert.ok(r.indexOf('syncReadoutHelp();') < r.indexOf('box.replaceChildren('));
  // the panel's first lines, as readoutHelpLines makes them (round 88), each sentence its own key
  const { rest, run, common } = READOUT_HELP();
  assert.deepEqual(rest, ["These values are worked out from the car's data and the setup selected here, for the car at rest or as you drag its suspension."]);
  assert.deepEqual(run, ['In a replay the game recorded two of these values: how far each spring is compressed, and the load on each tyre.',
    'The rest is worked out from them with the setup selected here: the travel from rest, the spring force, the stops and the anti-roll bars. They are right only with the setup you drove. That is why it is very important to select the correct setup.']);
  // fix 1 of round 98: the last sentence of the run's second line in bold, after a space
  assert.deepEqual(readoutHelp('run')[1].slice(1), [{ strong: 'That is why it is very important to select the correct setup.' }]);
  assert.ok(readoutHelp('run')[1][0].endsWith('you drove. '));
  // round 102: after them only the panel's lines, under its two headings (all of them: setupsPageText.test.js, round 98
  // fix 1); none of the old table's
  assert.deepEqual(readoutHelp('rest').filter(k => k.head), [{ head: 'Main panel' }, { head: 'Details panel' }]);
  assert.deepEqual(readoutHelp('rest')[1], { head: 'Main panel' });
  for (const gone of ['droop stop on the left, bump stop on the right', "Weight: the share of the car's weight that is on the front tyres."]) {
    assert.ok(!common.some(s => s.includes(gone)), gone);
  }
  // (shown writes a ' in a text as \'; the page's own literals of these lines had none escaped)
  const parts = ['The rest is worked out from them with the setup selected here: the travel from rest, the spring force, the stops and the anti-roll bars. They are right only with the setup you drove.',
    'That is why it is very important to select the correct setup.'];
  for (const s of [...rest, run[0], ...parts]) assert.equal(srcShown.replace(/\\'/g, "'").split(s).length, 2, `once: ${s}`);
  const sync = body('syncReadoutHelp');
  assert.match(sync, /const mode = S\.replay \? 'run' : 'rest';/);
  assert.match(sync, /readoutHelpLines\(mode\)\.map\(helpNode\)/); // fix 1 of round 98: a heading, or a line with its bold parts
  assert.match(body('helpNode'), /h\('strong', \{\}, k\.strong\)/);
  assert.match(sync, /readoutHelpMode === mode/);
  assert.match(sync, /\$\('#readout-help'\)\.replaceChildren\(/);
  assert.ok(!body('closeBoxHelps').includes('readout-help'), 'a run loaded or closed leaves it as it is');
  // css: round 103 (A9) the ? in the box's bottom left corner, with or without the warning, so nothing hands the
  // warning's height over any more (round 102: --readwarn-h gone with the table)
  assert.match(css, /#readout-helpbtn\{position:absolute;left:5px;bottom:5px;pointer-events:auto\}/);
  assert.ok(!css.includes('--readwarn-h') && !src.includes('--readwarn-h'));
  assert.ok(!/#readout-helpbtn\{[^}]*top:/.test(css) && !css.includes('.readout.offsetup ~ #readout-helpbtn'));
  assert.match(css, /#readout-help\{[^}]*pointer-events:auto/);
  assert.match(css, /#readout-help\{[^}]*width:360px/);
  assert.match(css, /#readout-help\{[^}]*top:100%/);
  assert.match(css, /#readout-help\{[^}]*left:0/);
  assert.match(css, /\.readout\[hidden\] ~ \.minihelp,\.readout\[hidden\] ~ \.boxhelp\{display:none\}/);
  assert.match(css, /\.readout\{position:static;/, 'the wrapper is the positioned one');
  assert.match(css, /\.readoutwrap\{position:absolute;left:10px;top:10px;pointer-events:none\}/);
  // #simhelp's lines are as they were
  assert.equal(src.split("h('div', { class: 'simhelp', id: 'simhelp', hidden: true })").length, 2);
});

test('drive round 34: the details\' table is right-aligned in its value columns', () => {
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const rule = sel => rules.find(([s]) => s.split(',').map(x => x.trim()).includes(sel));
  // value cells and heads from column 2: right; the first column: left
  const right = rule('.simtable td:nth-child(n+2)');
  assert.ok(right, 'a rule for the value cells');
  assert.ok(right[0].split(',').map(x => x.trim()).includes('.simtable thead th:nth-child(n+2)'), 'and for the heads, in the same rule');
  assert.match(right[1], /text-align:right/);
  assert.match(right[1], /padding-right:0/);
  const left = rule('.simtable th:first-child');
  assert.ok(left && /text-align:left/.test(left[1]), 'the names column stays left');
  // it wins over `.simtable th,.simtable td{text-align:left}` (0,1,1): `.simtable td:nth-child(n+2)` is (0,2,1), `.simtable thead th:nth-child(n+2)` (0,2,2)
  assert.match(css, /\.simtable th,\.simtable td\{[^}]*text-align:left/);
  // round 102: no rule sets the head of column 2 apart any more (the old table's Suspension head, over its bar)
  assert.ok(!rules.some(([s]) => /thead th:nth-child\(2\)/.test(s)));
  // the widths: panelWords' (their values: setupsPageText.test.js, round 106), one per column; the table has no width of its own
  assert.ok(body('detailCells').includes("h('colgroup', {}, ...look.widths.map(w => h('col', { style: `width:${w}` }))),"));
  const widths = panelLook().widths;
  assert.equal(widths.length, 1 + panelLook().heads.length, 'the names and the five value columns');
  for (const w of widths) assert.match(w, /^\d+(\.5)?ch$/);
  assert.doesNotMatch(css, /\.simtable\{[^}]*width:/, 'the table is as wide as its columns');
});

test('drive round 60: a wheel\'s travel is a signed number of whole millimetres', () => {
  const t = body('travelText');
  const travelText = new Function('signed', `${t}\nreturn travelText;`)(
    new Function(`${src.slice(src.indexOf('const signed = '), src.indexOf('\n};\n', src.indexOf('const signed = ')) + 3)}\nreturn signed;`)());
  // compressed is +, extended is − (U+2212, as in the page's −2 s), whole millimetres as before
  assert.equal(travelText(48), '+48 mm');
  assert.equal(travelText(-15), '−15 mm');
  assert.equal(travelText(47.6), '+48 mm');
  assert.equal(travelText(-15.4), '−15 mm');
  assert.equal(travelText(100), '+100 mm');
  // within 0.5 mm of rest: 0 mm, never +0 or −0
  assert.equal(travelText(0), '0 mm');
  assert.equal(travelText(0.4), '0 mm');
  assert.equal(travelText(-0.4), '0 mm');
  assert.equal(travelText(-0), '0 mm');
  assert.equal(travelText(0.5), '+1 mm');
  assert.equal(travelText(-0.5), '−1 mm');
  for (let d = -3; d <= 3; d += 0.01) assert.doesNotMatch(travelText(d), /^[+−±]0 /, `${d}`);
  // round 102: the main panel writes it beside each wheel's bar, from the travel in metres (and the suspension chart's
  // tooltip uses it); the old words are gone
  assert.ok(body('updatePanel').includes('putText(bar.num, travelText(c.fromRest * 1000));'));
  for (const gone of ["'at rest'", 'mm compressed', "'compressed' : 'extended'"]) assert.ok(!src.includes(gone), gone);
});

test('drive round 60: the panel collapses to a short bar with its button, which the redraw never builds', () => {
  const lay = shown(body('layout'));
  const wrap = lay.slice(lay.indexOf("class: 'readoutwrap', id: 'readoutwrap'"));
  // the button is beside the box, before the ?, like the ? outside the part drawReadout rebuilds
  const box = wrap.indexOf("class: 'readout', id: 'readout', hidden: true }),");
  const fold = wrap.indexOf("id: 'readout-fold'");
  assert.ok(box > 0 && fold > box && fold < wrap.indexOf("id: 'readout-helpbtn'"), 'box, then the button, then the ?');
  assert.match(wrap, /h\('button', \{ type: 'button', class: 'readfold', id: 'readout-fold', 'aria-controls': 'readout', onclick: \(\) => setReadoutOpen\(!readoutOpen\) \}\)/);
  const r = body('drawReadout');
  assert.ok(!r.includes('readout-fold') && !r.includes('readfold') && !r.includes('setReadoutOpen'), 'the redraw neither builds nor touches it');
  // the choice: kept under its key, 'closed' or 'open'; anything else is open; read once when the page is laid out
  assert.ok(src.includes("const READOUT_KEY = 'acr-setup-studio-readout';"));
  assert.match(lay, /setReadoutOpen\(localStorage\.getItem\(READOUT_KEY\) !== 'closed', false\);/);
  assert.equal([...src.matchAll(/localStorage\.setItem\(READOUT_KEY/g)].length, 1, 'stored in setReadoutOpen only');
  // setReadoutOpen run on stand-ins: the two states of the button, the wrapper's class, the help closed, the choice, a redraw
  const fn = pageFunction('document', 'localStorage', 'READOUT_KEY', 'drawReadout', 'lastReadout', 'hideChartTip', // round 98: the redraw asks drawReadout
    `let readoutOpen = true;\n${body('setReadoutOpen')}\nreturn { set: setReadoutOpen, open: () => readoutOpen };`);
  const attrs = {}, btn = { textContent: '', title: '', setAttribute: (k, v) => { attrs[k] = v; } };
  const helpAttrs = {}, help = { hidden: false }, helpBtn = { setAttribute: (k, v) => { helpAttrs[k] = v; } };
  const classes = new Set(), wrapEl = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } };
  const doc = { getElementById: id => ({ 'readout-fold': btn, readoutwrap: wrapEl, 'readout-help': help, 'readout-helpbtn': helpBtn })[id] ?? null };
  const kept = {}, store = { setItem: (k, v) => { kept[k] = v; } };
  let redraws = 0;
  const last = ['snap', 'arb'];
  const hidden = []; // round 101: the car's tooltip hidden when the table folds
  const f = fn(doc, store, 'acr-setup-studio-readout', (...a) => { redraws++; assert.deepEqual(a, last); }, last, o => hidden.push(o));
  f.set(false);
  assert.equal(f.open(), false);
  assert.deepEqual([btn.textContent, btn.title, attrs['aria-label'], attrs['aria-expanded']], ['▾', 'Show the table', 'Show the table', 'false']);
  assert.ok(classes.has('folded'));
  assert.equal(help.hidden, true, 'an open help panel closes');
  assert.equal(helpAttrs['aria-expanded'], 'false');
  assert.equal(kept['acr-setup-studio-readout'], 'closed');
  assert.equal(redraws, 1, 'drawn again as the bar, with the numbers drawn last');
  assert.deepEqual(hidden, ['car'], "round 101: folded, the car's tooltip goes");
  f.set(true);
  assert.deepEqual(hidden, ['car'], 'opened: nothing hidden');
  assert.deepEqual([btn.textContent, btn.title, attrs['aria-label'], attrs['aria-expanded']], ['▴', 'Hide the table', 'Hide the table', 'true']);
  assert.ok(!classes.has('folded'));
  assert.equal(kept['acr-setup-studio-readout'], 'open');
  assert.equal(redraws, 2);
  help.hidden = false;
  delete kept['acr-setup-studio-readout'];
  f.set(true, false);
  assert.equal(help.hidden, false, 'opening leaves the help as it is');
  assert.ok(!('acr-setup-studio-readout' in kept), 'keep = false stores nothing');
  // collapsed: one line, the button's room and the word; nothing else
  const bar = r.slice(r.indexOf('if (!readoutOpen)'), r.indexOf('return;', r.indexOf('if (!readoutOpen)')));
  assert.ok(bar.length > 0, 'a branch for the collapsed bar');
  assert.ok(bar.includes("box.replaceChildren(h('div', { class: 'readbar' }, h('span', {}, look.folded)));"));
  assert.equal(panelLook().folded, 'Suspension', 'the word (round 102: panelWords\')');
  assert.ok(r.indexOf('if (!readoutOpen)') < r.indexOf('drawPanel('), 'before the panel is drawn');
  // css: the button at the box's top left corner, the same place open or collapsed
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const decl = (sel, prop) => {
    const m = rules.filter(([s]) => s.split(',').map(x => x.trim()).includes(sel)).map(([, b]) => b.match(new RegExp(`(?:^|;)${prop}:([^;]+)`))).find(Boolean);
    return m && m[1].trim();
  };
  assert.equal(decl('#readout-fold', 'position'), 'absolute');
  assert.equal(decl('#readout-fold', 'left'), '10px');
  assert.equal(decl('#readout-fold', 'top'), '7px'); // fix 1: centred on the first 18 px text line, 7..25 px
  assert.equal(decl('#readout-fold', 'pointer-events'), 'auto');
  const fw = Number.parseFloat(decl('#readout-fold', 'width'));
  assert.equal(Number.parseFloat(decl('#readout-fold', 'height')), 18);
  // round 103 (A10): only the open graphical panel moves it, into the box's top left corner
  const PANEL_OPEN = '.readout:has(> .readpanel) ~ #readout-fold'; // round 102: every car's
  assert.ok(!rules.some(([s, b]) => s.includes('#readout-fold') && s !== '#readout-fold' && s !== PANEL_OPEN && /(^|;)(top|left|position|margin)/.test(b)), 'no other rule moves it');
  assert.deepEqual([decl(PANEL_OPEN, 'left'), decl(PANEL_OPEN, 'top')], ['1px', '1px']);
  // round 103 (A9): the ? in the box's bottom left corner, never beside the fold button
  assert.deepEqual([decl('#readout-helpbtn', 'left'), decl('#readout-helpbtn', 'bottom'), decl('#readout-helpbtn', 'top')], ['5px', '5px', undefined]);
  // fix 1: the bar's line is the button's height, so the box is 1 + 6 + 18 + 6 + 1 = 32 px tall (was 44 measured)
  assert.equal(Number.parseFloat(decl('.readbar', 'line-height')), 18);
  assert.ok(1 + 6 + Number.parseFloat(decl('.readbar', 'line-height')) + 6 + 1 <= 32, 'the collapsed bar at most 32 px');
  assert.ok(Number.parseFloat(decl('.readbar', 'padding-left')) >= fw + 4, 'the word after the button');
  // collapsed: the ? and its panel are not shown; with no table at all, neither is the button
  assert.match(css, /\.readoutwrap\.folded #readout-helpbtn,\.readoutwrap\.folded #readout-help\{display:none\}/);
  assert.match(css, /\.readout\[hidden\] ~ #readout-fold\{display:none\}/);
  // the wrapper and the box still let the pointer through
  assert.match(css, /\.readoutwrap\{position:absolute;left:10px;top:10px;pointer-events:none\}/);
  assert.match(css, /\.readout\{[^}]*pointer-events:none/);
});

test('drive round 35 (round 102: the details\' head row, the ? in its corner)', () => {
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const decl = (sel, prop) => {
    const r = rules.filter(([s]) => s.split(',').map(x => x.trim()).includes(sel)).map(([, b]) => b.match(new RegExp(`(?:^|;)${prop}:([^;]+)`))).find(Boolean);
    return r && r[1].trim();
  };
  // round 60 fix 1: the head row is 24 px: 18 px of text and 6 px under it before the first row of values. Drive round 164
  // (amendment 6): the heads stand on the bottom of the row and may wrap onto two lines of 14 px (the cells stay on one line)
  assert.equal(Number.parseFloat(decl('.simtable thead th', 'height')) + Number.parseFloat(decl('.simtable thead th', 'padding-bottom')), 24);
  assert.equal(decl('.simtable thead th', 'padding-top'), '0');
  assert.equal(decl('.simtable thead th', 'vertical-align'), 'bottom');
  assert.equal(Number.parseFloat(decl('.simtable thead th', 'line-height')), 14);
  // fix round 1 of round 164: the page breaks the heads itself (a <br>); the browser never does
  assert.equal(decl('.simtable thead th', 'white-space'), undefined, 'the head rule no longer says normal');
  assert.equal(decl('.simtable th', 'white-space'), 'nowrap', 'the heads, the cells and the row names stay on one line');
  assert.equal(decl('.simtable td', 'white-space'), 'nowrap');
  // the fold button as high as the ?, 18 px; folded, on the bar's first text line, 7..25 px
  const button = Number.parseFloat(decl('.minihelp', 'height'));
  assert.equal(button, 18);
  assert.equal(Number.parseFloat(decl('#readout-fold', 'height')), button);
  assert.equal(Number.parseFloat(decl('#readout-fold', 'top')), 7);
  // round 103 (A9): the ? stands on the box's bottom edge
  assert.equal(decl('#readout-helpbtn', 'bottom'), '5px');
  assert.equal(decl('#readout-helpbtn', 'top'), undefined);
});

test('drive round 96: the ? stands under the warning however many lines it takes (round 102: in the box\'s bottom left corner); the replay row sizes the view again', () => {
  let sized = 0, fitted = 0, susp = 0, charts = 0, maps = 0;
  // (round 142: widthChanged, a width change of the stage or the replay row, stood in for: none here)
  // (round 148: placeMap, part E's map under the panel of values, stood in for)
  const f = pageFunction('sizeView', 'placeMap', 'fitHelps', 'fitSusp', 'fitCharts', 'fitMap', 'RP', 'widthChanged', `${body('readoutResized')}\nreturn readoutResized;`)(
    () => { sized++; }, () => {}, () => { fitted++; }, () => { susp++; }, () => { charts++; }, () => { maps++; }, { dirty: false }, () => false);
  f([{ target: { id: 'readout' } }]);
  assert.equal(sized, 0, 'the panel alone does not size the view');
  f([{ target: { id: 'replaybar' } }]);
  assert.equal(sized, 1, 'the replay row does');
  // and the setup check's box over the replay's picture (floating, the view leaves room for it too)
  f([{ target: { id: 'setupalert' } }]);
  assert.equal(sized, 2, 'the alert box does');
  // round 96 fix 1: whatever changed size, the open help panels are fitted again, and the big suspension chart
  assert.equal(fitted, 3, 'at every call');
  assert.equal(susp, 3);
  assert.equal(charts, 3, 'round 141: and the two charts');
  assert.equal(maps, 3, 'round 141: and the big map\'s room');
  // the ? is placed from the box's bottom (round 103, A9), so it stands under the warning whatever its height; nothing is
  // handed over for it
  assert.match(css, /#readout-helpbtn\{position:absolute;left:5px;bottom:5px;pointer-events:auto\}/);
  assert.ok(!body('readoutResized').includes('setProperty') && !src.includes('--readwarn-h'));
  // the one observer, made when the page is laid out, watches both, and (fix 1) the stage and the chart boxes (round 99: three)
  assert.match(body('layout'), /const resized = new ResizeObserver\(readoutResized\);\s*resized\.observe\(\$\('#readout'\)\);\s*resized\.observe\(\$\('#replaybar'\)\);\s*resized\.observe\(\$\('#setupalert'\)\);\s*(?:\/\/[^\n]*\n\s*)?for \(const box of \['\.viewstage', '#replayggbox', '#replayslidebox', '#replaysuspbox', '#replaymapbox'\]\) resized\.observe\(\$\(box\)\);/);
});

// ---- round 96 fix 1: the table over the charts while the warning shows; the help panels never cut, scrolled when long

const cssRules = () => [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
const cssDecl = (sel, prop) => {
  const m = cssRules().filter(([s]) => s.split(',').map(x => x.trim()).includes(sel)).map(([, b]) => b.match(new RegExp(`(?:^|;)${prop}:([^;]+)`))).find(Boolean);
  return m && m[1].trim();
};

test('drive round 96 fix 1 (now): the panel of values never lies over the chart column; the setup warning is in the red box', () => {
  // the chart column over the view at z-index 1 (round 60); no rule lifts the panel's wrapper over it
  assert.equal(Number(cssDecl('.replayboxes', 'z-index')), 1);
  assert.deepEqual(cssRules().filter(([s, b]) => /\.readoutwrap/.test(s) && /(^|;)z-index:/.test(b)), []);
  // the wrapper and the box still let the pointer through to the charts under them; the buttons and the panel take it
  assert.equal(cssDecl('.readoutwrap', 'pointer-events'), 'none');
  assert.equal(cssDecl('.readout', 'pointer-events'), 'none');
  for (const sel of ['#readout-fold', '#readout-helpbtn', '#readout-help']) assert.equal(cssDecl(sel, 'pointer-events'), 'auto', sel);
});

test('drive round 96 fix 1: every help panel over the view is listed, and each scrolls its text rather than run out', () => {
  // the panels the page lays out over the 3D view: each .boxhelp, and the view's own .simhelp; the timeline's is under it
  const lay = body('layout');
  const panels = [...lay.matchAll(/h\('div', \{ class: '(?:boxhelp|simhelp)', id: '([\w-]+)'/g)].map(m => m[1]);
  assert.deepEqual(panels.sort(), ['gg-help', 'map-help', 'readout-help', 'simhelp', 'slide-help', 'susp-help'], "round 99: and the suspension chart's");
  const list = pageFunction(`${src.match(/\nconst VIEW_HELPS = [^;]*;/)[0]}\nreturn VIEW_HELPS;`)();
  assert.deepEqual(list.map(([id]) => id).sort(), panels.sort());
  // the way each opens and the side it is fixed by are the ones app.css places it by
  for (const [id, way, side] of list) {
    assert.equal(cssDecl(`#${id}`, way === 'down' ? 'top' : 'bottom'), '100%', `${id} opens ${way}`);
    assert.ok(cssDecl(`#${id}`, side) !== undefined && cssDecl(`#${id}`, side === 'left' ? 'right' : 'left') === undefined, `${id} fixed by its ${side}`);
  }
  assert.match(body('renderReplayBar'), /h\('div', \{ class: 'simhelp', id: 'replay-help'/);
  // every one: its text scrolls in it, the wheel stays in it, and it takes the pointer (so the wheel reaches it)
  for (const sel of ['.boxhelp', '.simhelp']) {
    assert.equal(cssDecl(sel, 'overflow-y'), 'auto', sel);
    assert.equal(cssDecl(sel, 'overscroll-behavior'), 'contain', sel);
    assert.equal(cssDecl(sel, 'pointer-events'), 'auto', sel);
  }
  // the timeline's, in the flow: at most half the window's height
  assert.equal(cssDecl('#replay-help', 'max-height'), '50vh');
  // nothing cuts them or fixes their height
  assert.ok(!cssRules().some(([s, b]) => /boxhelp|simhelp|-help\b/.test(s) && /(^|;)(overflow:hidden|overflow-y:hidden|height:|max-height:(?!50vh))/.test(b)), 'no fixed height, nothing hidden');
  // fitted when one opens, when its lines change, and when what holds it moves (readoutResized)
  assert.match(body('toggleBoxHelp'), /fitHelps\(\);/);
  assert.match(body('showHelp'), /fitHelps\(\);/);
  assert.match(body('syncReadoutHelp'), /fitHelps\(\);/);
  assert.match(body('readoutResized'), /fitHelps\(\);/);
});

/**
 * fitHelps run on stand-ins: a stage 600 x 380 at (100, 50). Each panel: its fixed edge's x (`at`, by its `side`), its
 * natural width (with `fit`, no wider than its text on one line), `chars` of text (6 px each, 18 px a line) wrapped at
 * its width less 2 x (8 + 1) px of padding and border, which its height counts too; border-box unless `content`. Its holder's padding box from `holder.top` to `holder.bottom`
 * (a 1 px border round it); app.css's 6 px gap on the side it opens to; placed by style.top (from the holder's padding box,
 * plus its top margin) when that is set. Every style write is counted. -> { els, run, writes(), looked() }
 */
function fitPage(panels, { stage = { left: 100, top: 50, right: 700, bottom: 430 } } = {}) {
  let writes = 0, looked = 0;
  const els = {};
  const px = v => Number.parseFloat(v) || 0;
  for (const [id, p] of Object.entries(panels)) {
    const style = new Proxy({ maxWidth: '', maxHeight: '', top: '', bottom: '', ...p.style }, {
      set(t, k, v) { writes++; t[k] = v; return true; },
    });
    const margin = { top: p.way === 'down' ? 6 : 0, bottom: p.way === 'up' ? 6 : 0 };
    const el = els[id] = { hidden: !!p.hidden, style, textContent: p.text ?? 'x'.repeat(p.chars) };
    const pad = 18, extra = p.content ? pad : 0;
    el.box = () => {
      if (p.none) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      const chars = el.textContent.length;
      const natural = p.fit ? Math.min(p.width, chars * 6 + pad) : p.width; // fit: as wide as its text, up to its width
      const width = Math.min(natural, style.maxWidth ? px(style.maxWidth) + extra : Infinity);
      const full = Math.ceil(chars * 6 / (width - pad)) * 18 + pad;
      const height = Math.min(full, style.maxHeight ? px(style.maxHeight) + extra : Infinity);
      const top = style.top ? p.holder.top + px(style.top) + margin.top
        : p.way === 'down' ? p.holder.bottom + margin.top : p.holder.top - margin.bottom - height;
      const left = p.side === 'left' ? p.at : p.at - width;
      return { left, top, right: left + width, bottom: top + height, width, height, full };
    };
    el.getBoundingClientRect = () => { looked++; return el.box(); };
    Object.defineProperty(el, 'scrollHeight', { get: () => el.box().full - 2 });
    el.offsetParent = { clientTop: 1, clientHeight: p.holder.bottom - p.holder.top,
      getBoundingClientRect: () => ({ left: 0, right: 0, top: p.holder.top - 1, bottom: p.holder.bottom + 1 }) };
    el.cs = { get boxSizing() { return p.content ? 'content-box' : 'border-box'; },
      get width() { return `${el.box().width - pad}px`; }, get height() { return `${el.box().height - pad}px`; },
      paddingTop: '8px', paddingBottom: '8px', borderTopWidth: '1px', borderBottomWidth: '1px',
      marginTop: `${margin.top}px`, marginBottom: `${margin.bottom}px` };
  }
  const stageEl = { getBoundingClientRect: () => { looked++; return stage; } };
  const run = pageFunction('document', 'getComputedStyle',
    `${src.match(/\nconst VIEW_HELPS = [^;]*;/)[0]}\n${src.match(/\nconst HELP_MARGIN = [^;]*;/)[0]}\n${src.match(/\nconst HELP_FLOOR = [^;]*;/)[0]}\n`
    + `${src.match(/\nconst helpWidths = [^;]*;/)[0]}\n${body('fitHelps')}\n${body('fitHelp')}\nreturn fitHelps;`)(
    { querySelector: sel => { looked++; return sel === '.viewstage' ? stageEl : null; }, getElementById: id => els[id] ?? null }, el => el.cs);
  return { els, run, writes: () => writes, looked: () => looked, rect: id => els[id].box() };
}
const styleOf = el => ({ maxWidth: el.style.maxWidth, maxHeight: el.style.maxHeight, top: el.style.top, bottom: el.style.bottom });
const AS_IS = { maxWidth: '', maxHeight: '', top: '', bottom: '' };

test('drive round 96 fix 1 and fix 2: a panel that fits where it opens is left as it is; one with at least 160 px of room there is held to it, as before', () => {
  // the table's help: opens down under a table that ends at y 294 (its top at 300), 360 wide; 60 chars fit (3 lines)
  const short = fitPage({ 'readout-help': { width: 360, chars: 60, at: 110, holder: { top: 20, bottom: 294 }, way: 'down', side: 'left' } });
  short.run();
  assert.deepEqual(styleOf(short.els['readout-help']), AS_IS, 'it fits: no limit, as before');
  assert.equal(short.writes(), 0, 'nothing written');
  // 1200 chars under a table ending at 194: 422 - 200 = 222 px down there, at least the 160 px of text it must show
  const long = fitPage({ 'readout-help': { width: 360, chars: 1200, at: 110, holder: { top: 20, bottom: 194 }, way: 'down', side: 'left' } });
  long.run();
  assert.deepEqual(styleOf(long.els['readout-help']), { ...AS_IS, maxHeight: `${430 - 8 - 200}px` });
  // the view's help: opens up from the options row at y 386 at the right; its padding left out of the limits (content-box)
  const up = fitPage({ simhelp: { width: 360, chars: 1200, at: 690, holder: { top: 386, bottom: 412 }, way: 'up', side: 'right', content: true } });
  up.run();
  assert.deepEqual(styleOf(up.els.simhelp), { ...AS_IS, maxHeight: `${380 - (50 + 8) - 18}px` });
  // a chart's help at x 600, 240 wide on a stage that ends at 700: narrowed to 92 px, then as tall as its room
  const narrow = fitPage({ 'gg-help': { width: 240, chars: 300, at: 600, holder: { top: 406, bottom: 420 }, way: 'up', side: 'left' } });
  narrow.run();
  assert.equal(narrow.els['gg-help'].style.maxWidth, `${700 - 8 - 600}px`);
  assert.equal(narrow.els['gg-help'].style.maxHeight, `${400 - 58}px`, 'its many lines at that width do not fit either');
  assert.equal(narrow.els['gg-help'].style.top, '');
});

test('drive round 96 fix 2: with less than 160 px of room on its side a panel opens to the other side of what holds it', () => {
  // the map's help, down from a map box at the bottom (y 270 to 420): 2 px of room under it, 200 over it
  const map = fitPage({ 'map-help': { width: 240, chars: 296, at: 690, holder: { top: 270, bottom: 420 }, way: 'down', side: 'right' } });
  map.run();
  const r = map.rect('map-help');
  assert.equal(r.full, 162, 'all its text: 8 lines');
  assert.deepEqual(styleOf(map.els['map-help']), { ...AS_IS, top: `${270 - 6 - 162 - 270 - 6}px`, bottom: 'auto' }, 'above, its top margin counted');
  assert.deepEqual([r.top, r.bottom], [270 - 6 - 162, 270 - 6], 'its bottom 6 px over the map box, as it would be 6 px under it');
  // a chart's help, up from a chart box whose top is at y 90 (32 px over it): 274 px under its bottom (140)
  const gg = fitPage({ 'gg-help': { width: 240, chars: 600, at: 110, holder: { top: 90, bottom: 140 }, way: 'up', side: 'left' } });
  gg.run();
  assert.deepEqual(styleOf(gg.els['gg-help']), { ...AS_IS, maxHeight: `${430 - 8 - 146}px`, top: `${146 - 90}px`, bottom: 'auto' });
  assert.equal(gg.rect('gg-help').top, 146, '6 px under the box');
  // just 160 px of text on its own side is enough: it stays (178 px with padding and border, the room 178)
  const edge = fitPage({ 'map-help': { width: 240, chars: 2000, at: 690, holder: { top: 100, bottom: 238 }, way: 'down', side: 'right' } });
  edge.run();
  assert.deepEqual(styleOf(edge.els['map-help']), { ...AS_IS, maxHeight: '178px' });
  // one pixel less (177 px), and 36 px over it: neither side; inside the stage, from under it (more room), pushed up
  const less = fitPage({ 'map-help': { width: 240, chars: 2000, at: 690, holder: { top: 100, bottom: 239 }, way: 'down', side: 'right' } });
  less.run();
  assert.deepEqual(styleOf(less.els['map-help']), { ...AS_IS, maxHeight: '364px', top: `${58 - 100 - 6}px`, bottom: 'auto' });
});

test('drive round 96 fix 2: with that room on neither side a panel lies inside the stage over what holds it, from the side with more room, 8 px from the stage\'s edges', () => {
  // the G chart big, the view at its least height: the box from y 120 to 420; 56 px over it, none under it
  const gg = fitPage({ 'gg-help': { width: 240, chars: 210, at: 110, holder: { top: 120, bottom: 420 }, way: 'up', side: 'left' } });
  gg.run();
  // all of its text (6 lines, 126 px): from over the box, pushed down to 8 px under the stage's top
  assert.deepEqual(styleOf(gg.els['gg-help']), { ...AS_IS, top: `${58 - 120}px`, bottom: 'auto' });
  assert.deepEqual([gg.rect('gg-help').top, gg.rect('gg-help').bottom], [58, 58 + 126]);
  // more text than the stage holds: the stage less its margins, scrolled
  const long = fitPage({ 'gg-help': { width: 240, chars: 9000, at: 110, holder: { top: 120, bottom: 420 }, way: 'up', side: 'left' } });
  long.run();
  assert.deepEqual(styleOf(long.els['gg-help']), { ...AS_IS, maxHeight: `${380 - 16}px`, top: `${58 - 120}px`, bottom: 'auto' });
  // more room under: from under its holder, pushed up to 8 px over the stage's bottom (content-box: its padding off)
  const down = fitPage({ 'readout-help': { width: 360, chars: 600, at: 110, holder: { top: 140, bottom: 300 }, way: 'down', side: 'left', content: true } });
  down.run();
  const r = down.rect('readout-help');
  assert.equal(r.full, 216);
  assert.deepEqual([r.top, r.bottom], [430 - 8 - 216, 430 - 8]);
  assert.deepEqual(styleOf(down.els['readout-help']), { ...AS_IS, top: `${430 - 8 - 216 - 140 - 6}px`, bottom: 'auto' });
});

test('drive round 96 fix 2: fitHelps does nothing with no panel open, writes nothing unchanged, and measures a narrowed panel\'s width again only when its text changes', () => {
  const closed = fitPage({ 'map-help': { width: 240, chars: 9000, at: 690, holder: { top: 100, bottom: 200 }, way: 'down', side: 'right', hidden: true },
    simhelp: { width: 360, chars: 9000, at: 690, holder: { top: 386, bottom: 412 }, way: 'up', side: 'right', hidden: true } });
  closed.run();
  assert.deepEqual([closed.looked(), closed.writes()], [0, 0], 'nothing looked at, nothing written');
  // every case above, run again: not one write
  const cases = [
    { 'readout-help': { width: 360, chars: 1200, at: 110, holder: { top: 20, bottom: 194 }, way: 'down', side: 'left' } },
    { 'map-help': { width: 240, chars: 296, at: 690, holder: { top: 270, bottom: 420 }, way: 'down', side: 'right' } },
    { 'gg-help': { width: 240, chars: 9000, at: 110, holder: { top: 120, bottom: 420 }, way: 'up', side: 'left' } },
    { 'gg-help': { width: 240, chars: 300, at: 600, holder: { top: 406, bottom: 420 }, way: 'up', side: 'left' } },
  ];
  for (const panels of cases) {
    const p = fitPage(panels);
    p.run();
    const [id] = Object.keys(panels), first = styleOf(p.els[id]), n = p.writes();
    assert.ok(n > 0, `${id}: written the first time`);
    p.run();
    assert.equal(p.writes(), n, `${id}: nothing written again`);
    assert.deepEqual(styleOf(p.els[id]), first);
  }
  // narrowed: the text changes (another language): measured again without the limit, then narrowed as before
  const narrow = fitPage({ 'gg-help': { width: 240, chars: 300, at: 600, holder: { top: 406, bottom: 420 }, way: 'up', side: 'left' } });
  narrow.run();
  narrow.els['gg-help'].textContent = 'y'.repeat(100);
  narrow.run();
  assert.equal(narrow.els['gg-help'].style.maxWidth, '92px');
  assert.equal(narrow.els['gg-help'].style.maxHeight, '', '100 chars at 92 px: 9 lines, 180 px, fit');
  // the view's help, as wide as its text: held to 192 px, then a short text that fits there takes the limit off
  const short = fitPage({ simhelp: { width: 360, fit: true, chars: 600, at: 300, holder: { top: 386, bottom: 412 }, way: 'up', side: 'right' } });
  short.run();
  assert.equal(short.els.simhelp.style.maxWidth, `${300 - 108}px`);
  short.els.simhelp.textContent = 'z'.repeat(20);
  short.run();
  assert.deepEqual(styleOf(short.els.simhelp), AS_IS, 'its own 138 px fit');
  // and a panel placed before goes back where app.css places it once its own side has the room
  const back = fitPage({ 'map-help': { width: 240, chars: 30, at: 690, holder: { top: 100, bottom: 200 }, way: 'down', side: 'right',
    style: { maxHeight: '20px', top: '-90px', bottom: 'auto' } } });
  back.run();
  assert.deepEqual(styleOf(back.els['map-help']), AS_IS, 'the old limit and place taken off: it fits now');
  // hidden, or not shown (a folded table hides its panel): untouched
  const none = fitPage({ 'readout-help': { width: 360, chars: 9000, at: 110, holder: { top: 20, bottom: 300 }, way: 'down', side: 'left', none: true } });
  none.run();
  assert.equal(none.writes(), 0);
});

test('drive round 96 fix 2: a press on any open help panel is not the map\'s; a closed one takes nothing', () => {
  const rect = (left, top, right, bottom) => ({ getBoundingClientRect: () => ({ left, top, right, bottom }) });
  const els = { replaymapbox: { hidden: false, ...rect(500, 200, 650, 350) } };
  const ids = ['readout-help', 'map-help', 'gg-help', 'slide-help', 'simhelp'];
  const pointInMap = pageFunction('document', 'S',
    `${src.match(/\nconst VIEW_HELPS = [^;]*;/)[0]}\n${body('pointInMap')}\nreturn pointInMap;`)({ getElementById: id => els[id] ?? null }, { replay: {} });
  const at = { clientX: 560, clientY: 260 };
  assert.equal(pointInMap(at), true, 'the map, nothing over it');
  for (const id of ids) {
    els[id] = { hidden: false, ...rect(540, 240, 600, 300) };
    assert.equal(pointInMap(at), false, `${id} open over the map: the panel's`);
    assert.equal(pointInMap({ clientX: 620, clientY: 330 }), true, `${id}: beside it, the map's`);
    els[id].hidden = true;
    assert.equal(pointInMap(at), true, `${id} closed: the map's`);
    delete els[id];
  }
  // the map's press, drag, double-click and snap all ask pointInMap first (the timeline moves only through them)
  for (const f of ['mapPointerMove', 'mapPointerDown', 'mapDragDown', 'mapDoubleClick']) assert.match(body(f), /pointInMap\(e\)/, f);
});

test('drive round 96 fix 2: the options row is watched too, so the view\'s help is fitted again when checkboxes show or hide; an open chart help lies over the table', () => {
  assert.match(body('layout'), /resized\.observe\(\$\(box\)\);\s*\/\/[^\n]*\n\s*resized\.observe\(\$\('#simhelp'\)\.parentElement\);/);
  // the row is the positioned box that holds the panel
  assert.equal(cssDecl('.viewopts .viewrow', 'position'), 'relative');
  // readoutResized fits every open panel whatever was resized
  assert.match(body('readoutResized'), /\n {2}fitHelps\(\);\n\}/);
  // the chart column over the table while one of its panels is open
  assert.equal(cssDecl('.replayboxes:has(.boxhelp:not([hidden]))', 'z-index'), '3');
  assert.equal(cssDecl('.replayboxes', 'z-index'), '1');
});

test('drive round 96 fix 1: the wheel over a help panel scrolls the panel, never the map under it', () => {
  let looked = 0;
  const mapWheel = pageFunction('document', 'S', `${body('mapWheel')}\nreturn mapWheel;`)(
    { getElementById: () => { looked++; return null; } }, { replay: {} });
  const inHelp = { closest: sel => (sel === '.boxhelp, .simhelp' ? {} : null) };
  let stopped = 0;
  mapWheel({ target: inHelp, clientX: 1, clientY: 1, preventDefault: () => { stopped++; }, stopPropagation: () => { stopped++; } });
  assert.deepEqual([looked, stopped], [0, 0], 'left alone: the panel scrolls');
  mapWheel({ target: { closest: () => null }, clientX: 1, clientY: 1, preventDefault() {}, stopPropagation() {} });
  assert.equal(looked, 1, 'anywhere else the map is asked as before');
  // the 3D view and the timeline listen on their own canvases, which no panel is inside
  assert.match(readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8'), /canvas\.addEventListener\('wheel'/);
  assert.match(body('renderReplayBar'), /timeline\.addEventListener\('wheel', timelineWheel/);
});

test('drive round 36: the tyre\'s load and squash each line up, inside the one cell', () => {
  const b = body('drawReadout');
  // round 102: the details' Tyre cell: in the air as before; otherwise the load and ", " as text, then the squash in its own element
  assert.ok(b.includes("const load = force(c.tyre), squash = `${(c.squash * 1000).toFixed(1)} mm`;"));
  assert.ok(b.includes("() => (c.airborne ? [h('span', { class: 'air' }, look.air)] : [`${load}, `, h('span', { class: 'sq' }, squash)]));"));
  assert.equal(panelLook().air, 'in the air', 'the words from panelWords');
  assert.match(body('detailCells'), /r\.spring, r\.stiff, r\.tyre, r\.stop, r\.slip\)/, 'the Tyre cell after Spring and Stiffness, before Stops');
  // css: the squash's place is fixed, right-aligned, and holds "50.0 mm" (7 characters)
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const sq = rules.find(([s]) => s === '.simtable .sq');
  assert.ok(sq, 'a rule for the squash');
  assert.match(sq[1], /display:inline-block/);
  assert.match(sq[1], /text-align:right/);
  const w = Number(sq[1].match(/width:(\d+)ch/)[1]);
  assert.ok(w >= '50.0 mm'.length, `${w}ch holds 50.0 mm`);
  // panelWords holds the same width for the squash's place in the Tyre column's least width
  assert.match(src, new RegExp(`\\nconst SQUASH_CH = ${w};`));
  assert.ok(body('panelWords').includes("`${f}, ${'0'.repeat(SQUASH_CH)}`"));
  const col = Number.parseFloat(panelLook().widths[3]);
  assert.ok(col >= '12.00 kN, '.length + w, 'the longest tyre text fits its column');
  assert.match(css, /\.simtable \.air\{/, 'in the air keeps its colour rule');
});

test('drive round 37: the 3D view\'s help is there in a replay too, without the line about grabbing a dot', () => {
  const r = body('renderAll');
  assert.match(r, /for \(const id of \['#simspeedbox', '#weldbox', '#dampbox'\]\) \$\(id\)\.hidden = !!S\.replay;/);
  assert.match(r, /\$\('#helpbtn'\)\.hidden = false;/);
  assert.ok(!/'#helpbtn'\]\)/.test(r), 'a loaded run does not hide the button');
  // the lines: today's four, or the three without the grab line, each sentence once
  const sh = shown(body('showHelp')).replace(/\s+/g, ' ');
  // round 62 added the keys' sentence to this line
  // round 136: the click sentence between the two, only in a replay
  const line1 = "'Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset.', S.replay ? 'Click the view to play or pause.' : '', 'Keys: W A S D turn the view, Q zooms out, E zooms in.'";
  const grab = "'Grab a dot over a wheel, or anywhere on the dashed centre line, and drag to move the suspension.'";
  const u = "'The bold white U across each axle is its anti-roll bar.'";
  // round 88 fix 1: the weight sentence is one literal now; its words are looked for without a quote at a literal's edge,
  // and every place is found before the places are compared
  const weight = 'aboard (drawn where they sit), so it rests as low as it does there';
  const at = [line1, weight, grab, u].map(t => sh.indexOf(t));
  assert.ok(at.every(i => i >= 0), 'each line is there');
  assert.ok(at[0] > 0 && at[2] > at[1] && at[3] > at[2], 'today\'s order');
  assert.match(sh, /\.\.\.\(S\.replay \? \[\] : \[h\('p', \{\}, 'Grab a dot over a wheel, or anywhere on the dashed centre line, and drag to move the suspension\.'\)\]\)/);
  // round 88: the weight sentence is one key now, no longer split over two literals
  for (const s of [line1, grab, u, "'The car weighs what it does in the game, with 46 litres of fuel and the driver and co-driver aboard "]) assert.equal(srcShown.replace(/\s+/g, ' ').split(s).length, 2, s);
  assert.ok(!sh.includes('localStorage'), 'showHelp stores nothing');
  assert.match(sh, /setAttribute\('aria-expanded', String\(on\)\)/);
  // loading a run closes the panel (and says so), keeping the stored choice
  const rp = body('startReplay');
  assert.match(rp, /showHelp\(false\);/);
  assert.ok(!rp.includes("$('#simhelp').hidden = true"));
  assert.ok(!rp.includes('localStorage'));
  assert.match(body('useReplay'), /showHelp\(false\);/);
  // closing a run: the sim starts again and shows the help as the stored choice says (as before)
  assert.match(body('startSim'), /showHelp\(localStorage\.getItem\('acr-setup-studio-pushhelp'\) === 'shown'\)/);
  // a press on the button or the panel is not the map's
  assert.match(body('pointInMap'), /\['mapcolwrap', 'mapslidewrap', 'mapsize', 'map-helpbtn', 'helpbtn', \.\.\.VIEW_HELPS\.map\(\(\[id\]\) => id\)\]/);
  assert.match(css, /#simhelp\{[^}]*z-index:6/);
});

test('drive round 38: a run is saved to a file and opened again, all in the page', () => {
  const bar = shown(body('renderReplayBar'));
  // the open button in both no-run rows (one row, the connected one adds Replay a run before it)
  const noRun = bar.slice(bar.indexOf('if (!R) {'), bar.indexOf('} else {'));
  assert.match(noRun, /h\('button', \{ type: 'button', class: 'pushbtn', id: 'replay-openfile', onclick: openRunFile \}, 'Open a run file…'\)/);
  assert.match(noRun, /h\('div', \{ class: 'replayrow' \},\s*\.\.\.\(connected \? \[h\('button'[^]*?'Replay a run'\)\] : \[\]\),\s*openFile, \.\.\.demoLinks\(\)\)/, 'the open button in the row, with or without the app; drive round 160: the demo links follow it');
  assert.match(noRun, /\.\.\.\(connected \? \[\] : \[h\('p', \{ class: 'replayline hint' \}, 'Open a run file, or connect the companion app to replay your latest runs\.'\)\]\)/);
  assert.equal(src.split("'Open a run file, or connect the companion app to replay your latest runs.'").length, 2);
  assert.ok(!src.includes("'Replay a run: needs the companion app connected.'"), 'the old hint is gone');
  // drive round 160: the line has an id and says the share of a demo being downloaded (a file read from disk has none)
  assert.match(noRun, /DF\.loading && DF\.loading === replayRun\s*\? h\('p', \{ class: 'replayline hint', id: 'replayfileline', role: 'status' \}, typeof DF\.progress === 'number' \? fileProgressText\(\) : 'Loading…'\)/);
  assert.match(noRun, /DF\.error \? h\('p', \{ class: 'replayline bad' \}, DF\.error\)/);
  // the save button directly before Close, in the control row; the open button is not there
  const ctl = bar.slice(bar.indexOf('} else {'));
  // task 7 (S2): the button reads Save…, its title as before
  assert.match(ctl, /h\('button', \{ type: 'button', class: 'linkbtn', id: 'replay-save', title: 'Save this run to a file', onclick: saveRun \}, 'Save…'\),\s*h\('button', \{ type: 'button', class: 'linkbtn', id: 'replay-close'/);
  assert.ok(!ctl.includes('replay-openfile'), 'not shown with a run');
  // the sentences and the labels, each once
  // round 88: read in English (shown); the one with the car is a key with its value
  for (const s of ["'This file is not a saved run.'", "'This file was saved by a newer version of this page. Reload the page, then open the file again.'",
    "tr('This run was recorded with another car: {0}.', decoded.carModel)", "'The run could not be saved.'", "'Open a run file…'", "'Save…'",
    "'Save this run to a file'"]) assert.equal(srcShown.split(s).length, 2, s);
  // task 7 (S2): the browser's Save as dialog, the download and their texts are gone
  for (const s of ['showSaveFilePicker', 'URL.createObjectURL', "'Save to a file…'", "'The run could not be saved to that file.'", "'ACR Setup Studio run'"]) {
    assert.ok(!srcShown.includes(s), s);
  }
  // opening: the picker takes the extension from the module, one file; the car before useReplay; keepReplay; run guard;
  // task 8 (S3): the bytes, picked or from the app's folder, go through openRunBytes, which asks the app nothing
  const open = body('openRunFile'), take = body('openRunBytes');
  assert.match(open, /await pickFiles\(RUN_FILE_EXT, false\)/);
  assert.ok(take.indexOf('S.game.replay.carModel') > 0 && take.indexOf('S.game.replay.carModel') < take.indexOf('useReplay('), 'the car is compared before useReplay');
  assert.ok(take.indexOf('keepReplay()') > take.indexOf('useReplay('));
  assert.match(take, /if \(run !== replayRun\) return;/);
  assert.equal(take.split('run !== replayRun').length, 4, 'guarded in the share, after the read and in the catch');
  assert.match(take, /e\.code === 'newer'/);
  assert.ok(!/companion\./.test(take), 'the shared path asks the app nothing');
  assert.deepEqual([...take.matchAll(/trackEvent\(('[^']*')\)/g)].map(m => m[1]), ["'setups-replay-open-file'"], 'the one event of round 58, no other');
  assert.doesNotMatch(open, /trackEvent/);
  assert.match(src, /import \{ RUN_FILE_EXT, RunFileError, appVersionText, decodeRun, runFileName, encodeRun, readRunSetup \} from '\.\/runfile\.js';/);
  // saving (task 7, S2): through the app (the calls are in the task 7 tests below), the run built at the press, the
  // bytes at Save, the name from the module
  const save = shown(body('saveRun'));
  assert.match(save, /const run = \{ cols: R\.cols, carModel: S\.game\.replay\.carModel, track: R\.run\.track, started: R\.run\.started, setup, setupName: setup\?\.name, app: R\.run\.app \};/);
  assert.ok(save.indexOf('const run = ') < save.indexOf("h('dialog'"), 'the run is built before the dialog opens');
  assert.match(save, /companion\.writeRun\(typed \+ RUN_FILE_EXT, encodeRun\(run\)\)/);
  assert.match(save, /value: runFileName\(run\)\.slice\(0, -RUN_FILE_EXT\.length\)/);
  assert.match(save, /console\.warn\('The run could not be saved:', e\?\.code \?\? e\?\.name\);/);
  assert.ok(!/window\.|URL\.|Blob/.test(save), 'no Save as dialog of the browser and no download');
  // no file handle or anything of the save is kept in the page's state or storage
  assert.ok(!/(?:S|RL|RP)\.[a-zA-Z]*(?:handle|file|save)[a-zA-Z]* =/i.test(save + open + take), 'nothing stored in S, RL or RP');
  assert.ok(!/store\.|localStorage/.test(save), 'nothing in store or localStorage from the save');
  assert.ok(!/localStorage|store\.put|DF\.name/.test(open + take), 'nothing about the opened file is kept');
  // task 42: no file handle and no path is kept; the file's name goes to openRunBytes for the line that shows it with the run
  // (S.replay.file), and is kept with the kept run only, as its name alone
  assert.deepEqual(open.match(/[^\n]*file\.name[^\n]*/g).map(l => l.trim()), ['await openRunBytes(() => file.arrayBuffer(), file.name);']);
  assert.deepEqual(body('keepReplay').match(/\bfile[\w.]*\b[^,\n]*/g), ['file: fileNameOnly(R.file)']);
  // the lines go with a new file, a run loaded or closed, the list opening or closing
  for (const name of ['useReplay', 'closeReplay']) {
    assert.match(body(name), /DF\.error = '';\s*DF\.saveError = '';\s*DF\.saved = '';\s*DF\.loading = 0;/, name);
  }
  assert.match(body('toggleReplayList'), /DF\.error = '';/);
  assert.match(body('openReplayList'), /DF\.error = '';/);
  assert.match(take, /DF\.error = '';\s*DF\.loading = run;/);
  assert.match(save, /DF\.saveError = '';\s*DF\.saved = '';/, 'gone at the next save');
  // fix wave: the Get the app link after the line only with saveNeedsApp (the task 7 tests run it)
  assert.match(body('replayLines'), /DF\.saveError && h\('p', \{ class: 'replayline bad' \}, DF\.saveError,\s*\.\.\.\(DF\.saveNeedsApp \?/);
  assert.match(body('replayLines'), /DF\.saved && h\('p', \{ class: 'replayline hint', role: 'status' \}, tr\('Saved as \{0\}\.', DF\.saved\)\)/);
  // css: the row's right end (drive round 159: Open a file…, Save, Close) is pushed by its first button; the old rule that pushed only Close is gone
  assert.match(css, /#replay-openother\{margin-left:auto\}/);
  assert.ok(!css.includes('#replay-close{margin-left:auto}'));
  // the section's comment says what is new
  assert.match(src, /A loaded run can also be saved into the companion app's runs folder/);
});

// ------------------------------------------------------------------ task 7 (S2): a run is saved through the app

const RUNS_DIR = 'C:\\Users\\Someone\\Documents\\ACR Setup Studio\\Runs';

/** A run on screen, as saveRun reads it: the fixture's columns, the app connected. `replay` and `S` add to it. */
async function runState({ replay = {}, ...rest } = {}) {
  const { columns } = await import('../js/setups/telemetry.js');
  const cols = columns(readFileSync(new URL('./fixtures/replay-run.bin', import.meta.url)));
  return { replay: { cols, check: null, run: { track: 'T', started: new Date(2026, 11, 7, 17, 5), app: null }, ...replay },
    game: { replay: { carModel: 'Lancia Stratos HF' } }, current: { kind: 'save', key: 'k', name: 'Mine', surface: 'Gravel', values: { a: 1 }, base: { a: 1 } },
    compound: 'GravelHard', comp: { state: 'connected' }, ...rest };
}

/**
 * saveRun called on stand-ins, with the real file module: the page's state S, the app (`on`: COMPANION; runsDir answers
 * `dir`, writeRun answers `write(name, bytes)`), a DOM of plain objects. -> { saveRun, DF, log, dialog(): the dialog
 * in the page (null when none), parts(): its pieces, with press() (the form submitted) }
 */
async function saveRunCall(S, { on = true, dir = RUNS_DIR, write = async name => ({ name, path: `${RUNS_DIR}\\${name}` }) } = {}) {
  const { runFileName, encodeRun, RUN_FILE_EXT } = await import('../js/setups/runfile.js');
  const log = { sent: [], warned: [], lines: 0, shown: 0, focus: 0, selection: null, selected: 0, lost: 0, all: 0, fileLines: [], keptFiles: [] };
  let dlg = null;
  const h = (tag, attrs = {}, ...kids) => {
    const n = { tag, attrs, kids: kids.flat().filter(k => k != null && k !== false), value: attrs.value, disabled: false, open: false, textContent: '',
      listeners: {},
      addEventListener(type, fn) { (n.listeners[type] ??= []).push(fn); },
      showModal() { n.open = true; log.shown++; },
      close() { if (!n.open) return; n.open = false; for (const fn of n.listeners.close ?? []) fn(); },
      remove() { if (dlg === n) dlg = null; },
      focus() { log.focus++; },
      select() { log.selected++; },
      setSelectionRange(a, b) { log.selection = [a, b]; } };
    return n;
  };
  const all = n => [n, ...n.kids.filter(k => typeof k === 'object').flatMap(all)];
  const text = n => (typeof n === 'string' ? n : n.textContent || n.kids.map(text).join(''));
  const parts = () => {
    if (!dlg) return null;
    const nodes = all(dlg);
    const one = test => nodes.find(test);
    const form = one(n => n.tag === 'form');
    const input = one(n => n.tag === 'input');
    const label = one(n => n.tag === 'label');
    const buttons = nodes.filter(n => n.tag === 'button');
    return { dlg, form, input, label, buttons, text, title: one(n => n.tag === 'h2'), err: one(n => n.attrs.class === 'savemsg'),
      folder: nodes.find(n => n.tag === 'p' && text(n).startsWith('Folder:')),
      submit: buttons.find(b => b.attrs.type === 'submit'), cancel: buttons.find(b => b.attrs.type === 'button'),
      press: () => form.attrs.onsubmit({ preventDefault() {} }) };
  };
  const DF = { loading: 0, error: '', saveError: '', saveNeedsApp: false, saved: '', progress: null };
  const companion = {
    runsDir: () => dir,
    writeRun: async (name, bytes) => { log.sent.push({ name, bytes, disabled: parts()?.submit.disabled }); return write(name, bytes); },
  };
  const saveRun = pageFunction('S', 'DF', 'COMPANION', 'companion', 'showSaveError', 'showRunFile', 'keepReplay', 'runFileName', 'encodeRun', 'RUN_FILE_EXT',
    'h', 'document', 'console', 'say', 'loseCompanion', 'renderAll', `${body('fileNameOnly')}\n${body('saveRun')}\nreturn saveRun;`)(S, DF, on, on ? companion : null,
    () => { log.lines++; }, () => { log.fileLines.push(S.replay?.file); }, () => { log.keptFiles.push(S.replay?.file); },
    runFileName, encodeRun, RUN_FILE_EXT, h, { body: { append: d => { dlg = d; } } }, { warn: (...a) => log.warned.push(a) },
    (el, t, bad) => { el.textContent = t; el.bad = !!bad; },
    async () => { log.lost++; dlg?.close(); }, () => { log.all++; }); // the page's loseCompanion closes any dialog.savedlg
  return { saveRun, DF, log, dialog: () => dlg, parts };
}

test('task 7 (S2): Save… opens the dialog: heading, the file name without .acrdrive, the extension beside it, the folder, an empty line, Cancel and Save', async () => {
  const S = await runState();
  const r = await saveRunCall(S);
  r.saveRun();
  const d = r.parts();
  assert.ok(d, 'a dialog in the page');
  assert.equal(d.dlg.tag, 'dialog');
  assert.deepEqual(d.dlg.attrs, { class: 'savedlg', 'aria-labelledby': 'rundlg-title' });
  assert.ok(d.dlg.open && r.log.shown === 1, 'shown with showModal');
  assert.deepEqual([d.title.attrs.id, d.text(d.title)], ['rundlg-title', 'Save this run']);
  assert.equal(d.text(d.label.kids[0]), 'File name');
  assert.equal(d.input.attrs.id, 'rundlg-name');
  assert.equal(d.input.attrs.type, 'text');
  assert.equal(d.input.value, 'Lancia Stratos HF - T - Mine 2026-12-07 17-05', 'runFileName without the extension');
  // the fixed .acrdrive right after the input, in the label
  const box = all => all.kids.find(k => typeof k === 'object' && k.kids.includes(d.input));
  const holder = box(d.label);
  assert.ok(holder, 'the input and the extension together, in the label');
  assert.equal(d.text(holder.kids[holder.kids.indexOf(d.input) + 1]), '.acrdrive');
  assert.equal(d.text(d.folder), `Folder: ${RUNS_DIR}`);
  assert.equal(d.text(d.err), '', 'the error line is empty at first');
  assert.deepEqual(d.buttons.map(b => [d.text(b), b.attrs.type]), [['Cancel', 'button'], ['Save', 'submit']]);
  // the cursor at the end of the name, nothing selected
  assert.equal(r.log.focus, 1);
  assert.deepEqual(r.log.selection, [d.input.value.length, d.input.value.length]);
  assert.equal(r.log.selected, 0);
  assert.equal(r.log.sent.length, 0, 'nothing is sent before Save');
  // Cancel: the dialog goes, nothing is sent, nothing is said
  d.cancel.attrs.onclick();
  assert.equal(r.dialog(), null, 'removed on close');
  assert.equal(r.log.sent.length, 0);
  assert.deepEqual([r.DF.saveError, r.DF.saved], ['', '']);
});

test('task 7 (S2): Save sends the trimmed name with .acrdrive and the run\'s bytes, the button disabled meanwhile; the line says the name the app answered', async () => {
  const { decodeRun } = await import('../js/setups/runfile.js');
  const S = await runState();
  const r = await saveRunCall(S, { write: async name => ({ name: name.replace('.acrdrive', ' (2).acrdrive'), path: 'p' }) });
  r.DF.saveError = 'an old failure';
  r.DF.saveNeedsApp = true;
  r.saveRun();
  assert.equal(r.DF.saveError, '', 'gone when another save starts');
  assert.equal(r.DF.saveNeedsApp, false, 'and its link');
  const d = r.parts();
  d.input.value = '  My run  ';
  const pressed = d.press();
  assert.equal(d.submit.disabled, true, 'disabled while the request runs');
  await pressed;
  assert.equal(r.log.sent.length, 1);
  assert.equal(r.log.sent[0].name, 'My run.acrdrive');
  assert.equal(r.log.sent[0].disabled, true);
  const back = decodeRun(r.log.sent[0].bytes);
  assert.equal(back.setup.name, 'Mine');
  assert.equal(back.cols.n, S.replay.cols.n);
  assert.equal(r.dialog(), null, 'the dialog closes');
  assert.equal(r.DF.saved, 'My run (2).acrdrive', 'the name the app answered');
  assert.equal(r.DF.saveError, '');
  assert.ok(r.log.lines >= 2, 'the lines under the timeline are drawn again');
  // another save clears the line at its start
  r.saveRun();
  assert.equal(r.DF.saved, '');
  // the line itself
  assert.match(body('replayLines'), /DF\.saved && h\('p', \{ class: 'replayline hint', role: 'status' \}, tr\('Saved as \{0\}\.', DF\.saved\)\)/);
  assert.equal(i18n.tr('Saved as {0}.', 'x.acrdrive'), 'Saved as x.acrdrive.');
});

test('task 7 (S2): a name that cannot be used keeps the dialog open with its line; an empty one is not sent', async () => {
  const { CompanionError } = await import('../js/setups/companion.js');
  const S = await runState();
  let refuse = true;
  const r = await saveRunCall(S, { write: async name => { if (refuse) throw new CompanionError('bad-name'); return { name, path: 'p' }; } });
  r.saveRun();
  const d = r.parts();
  d.input.value = '   ';
  await d.press();
  assert.equal(r.log.sent.length, 0, 'an empty name is never sent');
  assert.equal(d.text(d.err), 'This name cannot be used as a file name.');
  assert.ok(d.dlg.open && r.dialog() === d.dlg, 'the dialog stays open');
  d.input.value = 'CON';
  await d.press();
  assert.equal(r.log.sent.length, 1);
  assert.equal(r.log.sent[0].name, 'CON.acrdrive');
  assert.equal(d.text(d.err), 'This name cannot be used as a file name.');
  assert.ok(d.dlg.open && r.dialog() === d.dlg, 'the dialog stays open');
  assert.equal(d.submit.disabled, false, 'Save can be pressed again');
  assert.deepEqual([r.DF.saveError, r.DF.saved, r.log.warned.length], ['', '', 0]);
  refuse = false;
  d.input.value = 'Mine';
  await d.press();
  assert.equal(r.dialog(), null);
  assert.equal(r.DF.saved, 'Mine.acrdrive');
});

test('task 7 (S2): any other failure closes the dialog; the line says the app\'s reason when it gave one; a run closed meanwhile hears nothing', async () => {
  const { CompanionError } = await import('../js/setups/companion.js');
  // err: the error, or name => the error (made from the name sent)
  const fail = async (err, during = () => {}) => {
    const S = await runState();
    const r = await saveRunCall(S, { write: async name => { during(S); throw typeof err === 'function' ? err(name) : err; } });
    r.saveRun();
    await r.parts().press();
    return { ...r, S };
  };
  // review fix 1: the app's reason is the raw OS error, which holds the folder (the Windows user name) and the file's
  // name (the setup's name); the client builds the error as it does for a 500 (appFailure: message, then the reason)
  const osError = name => `open ${RUNS_DIR}\\${name}: Access is denied.`;
  const reason = await fail(name => new CompanionError('failed', `The companion app could not write the run: ${osError(name)}`, osError(name)));
  const sentName = reason.log.sent[0].name;
  assert.equal(sentName, 'Lancia Stratos HF - T - Mine 2026-12-07 17-05.acrdrive');
  assert.equal(reason.dialog(), null, 'the dialog closes');
  assert.equal(reason.DF.saveError, `The run could not be saved: ${osError(sentName)}`, 'the page shows the reason');
  assert.equal(reason.DF.saved, '');
  assert.equal(reason.log.warned.length, 1);
  assert.equal(reason.log.warned[0][0], 'The run could not be saved:');
  // nothing warned holds the folder or the name: not as text, not in an error's message, reason or stack
  const said = reason.log.warned.flat().map(a => [String(a), a?.message, a?.reason, a?.stack].join('\n')).join('\n');
  for (const secret of [RUNS_DIR, sentName, 'Mine', 'Someone']) assert.ok(!said.includes(secret), secret);
  assert.deepEqual(reason.log.warned[0], ['The run could not be saved:', 'failed'], 'only the code');
  for (const e of [new CompanionError('unreachable', 'The companion app did not answer'), new CompanionError('too-large'), new CompanionError('no-runs'),
    new CompanionError('failed', 'x'), new Error('boom')]) {
    const r = await fail(e);
    assert.equal(r.dialog(), null, e.code);
    assert.equal(r.DF.saveError, 'The run could not be saved.', e.code);
    assert.equal(r.DF.saveNeedsApp, false, `${e.code}: no Get the app link`);
    assert.equal(r.log.warned.length, 1, e.code);
    assert.deepEqual(r.log.warned[0], ['The run could not be saved:', e.code ?? 'Error'], 'the code, or the error\'s kind');
    // fix wave: the app no longer answering is as everywhere on the page: loseCompanion and the whole page drawn again
    // (the status line says the app stopped; the line under the timeline stays); the other failures leave the connection alone
    assert.deepEqual([r.log.lost, r.log.all], e.code === 'unreachable' ? [1, 1] : [0, 0], e.code);
  }
  assert.deepEqual([reason.log.lost, reason.log.all], [0, 0]);
  // the app gone while a run that was closed meanwhile was being saved: still lost, nothing said under a timeline
  const lostClosed = await fail(new CompanionError('unreachable', 'The companion app did not answer'), S => { S.replay = null; });
  assert.deepEqual([lostClosed.log.lost, lostClosed.log.all, lostClosed.DF.saveError], [1, 1, '']);
  // closed or replaced while the app was writing: nothing is said, after a failure or a success
  for (const gone of [S => { S.replay = null; }, S => { S.replay = { ...S.replay }; }]) {
    const r = await fail(new CompanionError('failed', 'x', 'why'), gone);
    assert.equal(r.dialog(), null);
    assert.deepEqual([r.DF.saveError, r.DF.saved], ['', '']);
    const S = await runState();
    const ok = await saveRunCall(S, { write: async name => { gone(S); return { name, path: 'p' }; } });
    ok.saveRun();
    await ok.parts().press();
    assert.equal(ok.dialog(), null);
    assert.deepEqual([ok.DF.saveError, ok.DF.saved], ['', '']);
  }
});

test('task 7 (S2): without the app connected, or an app that keeps no runs, no dialog: the line says what is needed', async () => {
  const NEED = 'Saving a run needs the ACR Setup Studio Companion app, version 0.6.0 or newer.';
  for (const [what, S, opts] of [
    ['not connected', await runState({ comp: { state: 'lost' } }), {}],
    ['never connected', await runState({ comp: { state: 'idle' } }), {}],
    ['development mode', await runState(), { on: false }],
    ['an app without a runs folder', await runState(), { dir: null }]]) {
    const r = await saveRunCall(S, opts);
    r.DF.saved = 'Before.acrdrive';
    r.saveRun();
    assert.equal(r.dialog(), null, what);
    assert.equal(r.log.shown, 0, what);
    assert.equal(r.log.sent.length, 0, what);
    assert.equal(r.DF.saveError, NEED, what);
    assert.equal(r.DF.saveNeedsApp, true, `${what}: the line gets the Get the app link`);
    assert.equal(r.DF.saved, '', what);
    assert.ok(r.log.lines >= 1, what);
  }
  // fix wave: an app too old for runs (or none) gets the page's Get the app link after the line; no other line under
  // the timeline has it
  const GET = 'https://get.example/latest';
  const lines = DF => pageFunction('S', 'DF', 'h', 'P', 'changed', 'replayRun', 'GET_APP', 'trackEvent',
    `${body('checkText')}\n${body('setupOff')}\n${body('shownName')}\n${body('getAppLink')}\n${body('replayLines')}\nreturn replayLines();`)(
    { replay: { check: { state: 'fits' } }, data: { compounds: [] }, compound: 'G', current: { name: 'N', values: {}, base: {} } },
    { loading: 0, error: '', saveError: '', saveNeedsApp: false, saved: '', progress: null, ...DF },
    (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat().filter(k => k != null && k !== false) }), () => [], () => new Set(), 0, GET, () => {})
    .filter(Boolean).find(p => p.attrs.class === 'replayline bad');
  const need = lines({ saveError: NEED, saveNeedsApp: true });
  assert.equal(need.kids[0], NEED, 'the signed-off sentence as it was');
  const link = need.kids.at(-1);
  assert.equal(link.tag, 'a');
  assert.deepEqual([link.attrs.class, link.attrs.href, link.attrs.target, link.attrs.rel], ['act', GET, '_blank', 'noopener']);
  assert.deepEqual(link.kids, ['Get the app']);
  assert.deepEqual(need.kids.slice(1, -1), [' '], 'a space between the sentence and the link');
  for (const other of ['The run could not be saved.', 'The run could not be saved: disk full']) {
    const p = lines({ saveError: other });
    assert.deepEqual(p.kids, [other], `${other}: plain text`);
  }
  // the link is the companion line's own, made in one place
  assert.match(body('companionLine'), /getAppLink\('btn-fill'\),/); // the setups header: the filled button there, the ordinary link here
  assert.equal([...src.matchAll(/tr\('Get the app'\)/g)].length, 1);
  const save = body('saveRun');
  assert.match(save, /COMPANION && S\.comp\.state === 'connected' \? companion\.runsDir\(\) : null/);
  // no event and no console line carries the file's name or the folder
  assert.doesNotMatch(save, /trackEvent/);
  assert.doesNotMatch(save, /console\.[a-z]+\([^)]*(?:\bdir\b|\btyped\b|\bname\.value\b|\bdone\b)/);
  // review fix 1: never the whole error (its message and reason can hold the folder and the name)
  assert.doesNotMatch(save, /console\.[a-z]+\([^)]*\be\)/);
  assert.match(save, /console\.warn\('The run could not be saved:', e\?\.code \?\? e\?\.name\);/);
});

test('task 7 (S2): the new texts\' Spanish and Japanese are the approved ones; the keys of the old save are gone', () => {
  const want = {
    'Save…': ['Guardar…', '保存…'],
    'Save this run': ['Guardar esta pasada', 'この走行を保存'],
    'File name': ['Nombre del archivo', 'ファイル名'],
    'Folder: {0}': ['Carpeta: {0}', 'フォルダー：{0}'], // fix wave: the full-width colon of the rest of ja.json
    'This name cannot be used as a file name.': ['Este nombre no se puede usar como nombre de archivo.', 'この名前はファイル名として使えません。'],
    'Saved as {0}.': ['Guardada como {0}.', '{0} として保存しました。'],
    'The run could not be saved.': ['No se ha podido guardar la pasada.', '走行を保存できませんでした。'],
    'The run could not be saved: {0}': ['No se ha podido guardar la pasada: {0}', '走行を保存できませんでした：{0}'],
    'Saving a run needs the ACR Setup Studio Companion app, version 0.6.0 or newer.': ['Para guardar una pasada hace falta la app ACR Setup Studio Companion, versión 0.6.0 o posterior.',
      '走行を保存するには、ACR Setup Studio Companion アプリのバージョン 0.6.0 以降が必要です。'],
  };
  for (const [i, lang] of ['es', 'ja'].entries()) {
    const table = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8'));
    for (const [en, t] of Object.entries(want)) assert.equal(table[en], t[i], `${lang}: ${en}`);
    for (const gone of ['Save to a file…', 'The run could not be saved to that file.', 'ACR Setup Studio run']) assert.ok(!(gone in table), `${lang}: ${gone}`);
  }
});

test('task 7 (S2): the README says Save… writes into the companion app\'s runs folder, with no Save as dialog and no download', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('**Save…** opens a small dialog that saves the run into the companion app\'s runs folder (version 0.6.0 or newer, connected)'));
  assert.ok(readme.includes('the line under the timeline says the name it was saved as'));
  assert.ok(!readme.includes('**Save to a file…**') && !readme.includes('Save as dialog where it has one'));
});

// ------------------------------------------------------------------ task 8 (S3): a run is opened from the app's runs folder

const RUN_FILES = [
  { name: 'Lancia Stratos HF - Loutraki - Mine 2026-12-14 21-05.acrdrive', size: 1200, modified: '2026-12-14T21:07:00Z' },
  { name: 'Older one.ACRDRIVE', size: 900, modified: '2026-12-01T08:00:00Z' },
];
/** A file's date and time in the list: as the status line shows the save file's. */
const fileWhen = iso => new Date(iso).toLocaleString(i18n.dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** A run file's bytes, as the picker or the app hands them over: the fixture's run, recorded with `carModel`. */
async function runFileBytes(carModel = 'Lancia Stratos HF') {
  const { encodeRun } = await import('../js/setups/runfile.js');
  const S = await runState();
  return encodeRun({ cols: S.replay.cols, carModel, track: 'Loutraki', started: new Date(2026, 11, 14, 21, 5),
    setup: { name: 'Mine', surface: 'Gravel', values: { a: 2 }, compound: 'GravelHard' }, app: '0.4.0' });
}

/**
 * openRunFile called on stand-ins, with the real file module and the page's own openRunBytes, showFileLine and
 * fileProgressText: the page's state S (runState's; `noRun`: none open), the app (`on`: COMPANION; runsDir answers
 * `dir`, listRuns `list()`, readRun `read(name, { onProgress })`), the picker answering `picked`, a DOM of plain objects.
 * -> { openRunFile, DF, RL, log, dialog(): the dialog in the page (null when none), parts(): its pieces, run(), bump() }
 */
async function openRunFileCall(S, { on = true, dir = RUNS_DIR, list = async () => ({ dir: RUNS_DIR, files: RUN_FILES }),
  read = async () => { throw new Error('not asked'); }, picked = [], noRun = false } = {}) {
  const { decodeRun, RunFileError, RUN_FILE_EXT } = await import('../js/setups/runfile.js');
  const { CompanionError } = await import('../js/setups/companion.js');
  if (noRun) S.replay = null;
  const log = { used: [], kept: 0, forgot: 0, all: 0, warned: [], events: [], shown: 0, listed: 0, read: [], picks: 0, bars: [], lines: 0,
    line: { textContent: '' }, focused: null, lost: 0 };
  let dlg = null;
  const h = (tag, attrs = {}, ...kids) => {
    const n = { tag, attrs, kids: kids.flat().filter(k => k != null && k !== false), open: false, textContent: '', listeners: {},
      addEventListener(type, fn) { (n.listeners[type] ??= []).push(fn); },
      replaceChildren(...k) { n.kids = k.flat().filter(x => x != null && x !== false); n.textContent = ''; },
      showModal() { n.open = true; log.shown++; },
      close() { if (!n.open) return; n.open = false; for (const fn of n.listeners.close ?? []) fn(); },
      remove() { if (dlg === n) dlg = null; },
      focus() { log.focused = n; } };
    return n;
  };
  const all = n => [n, ...n.kids.filter(k => typeof k === 'object').flatMap(all)];
  const text = n => (typeof n === 'string' ? n : n.textContent || n.kids.map(text).join(''));
  const parts = () => {
    if (!dlg) return null;
    const nodes = all(dlg);
    const list = nodes.find(n => n.tag === 'ul');
    return { dlg, text, title: nodes.find(n => n.tag === 'h2'), folder: nodes.find(n => n.tag === 'p' && text(n).startsWith('Folder:')),
      status: nodes.find(n => n.tag === 'p' && !text(n).startsWith('Folder:')), list,
      files: list ? all(list).filter(n => n.tag === 'button') : [],
      close: nodes.find(n => n.tag === 'button' && n.attrs.class === 'linkbtn') };
  };
  const DF = { loading: 0, error: '', saveError: '', saved: '', progress: null };
  const RL = { state: 'closed', progress: null };
  const companion = {
    runsDir: () => dir,
    listRuns: async () => { log.listed++; return list(); },
    readRun: (name, opts) => { log.read.push(name); return read(name, opts); },
  };
  const code = `let replayRun = 0, listRun = 0;\n${DEMO_PRELUDE()}${src.match(/const fileProgressText = [^\n]*\n/)[0]}${body('showFileLine')}\n`
    + `${body('openRunBytes')}\n${body('openRunFile')}\nreturn { openRunFile, run: () => replayRun, bump: () => ++replayRun };`;
  const page = pageFunction('S', 'DF', 'RL', 'COMPANION', 'companion', 'h', 'document', 'console', 'pickFiles', 'RUN_FILE_EXT', 'decodeRun',
    'RunFileError', 'CompanionError', 'useReplay', 'keepReplay', 'forgetKeptReplay', 'renderAll', 'renderReplayBar', 'showSaveError', 'trackEvent',
    'loseCompanion', code)(
    S, DF, RL, on, on ? companion : null, h,
    { body: { append: d => { dlg = d; } }, getElementById: id => (id === 'replayfileline' ? log.line : null) },
    { warn: (...a) => log.warned.push(a) },
    async (accept, multiple) => { log.picks++; assert.deepEqual([accept, multiple], [RUN_FILE_EXT, false]); return picked; },
    RUN_FILE_EXT, decodeRun, RunFileError, CompanionError,
    (d, o) => { log.used.push([d, o]); S.replay = { taken: d }; DF.error = ''; DF.loading = 0; }, () => { log.kept++; }, () => { log.forgot++; },
    () => { log.all++; }, () => { log.bars.push({ error: DF.error, loading: DF.loading, progress: DF.progress }); }, () => { log.lines++; },
    name => log.events.push(name),
    async () => { log.lost++; dlg?.close(); }); // the page's loseCompanion closes any dialog.savedlg
  return { ...page, DF, RL, S, log, dialog: () => dlg, parts };
}
const nextTurn = () => new Promise(r => setImmediate(r));

test('task 8 (S3): with the app keeping runs, the open buttons show the runs folder\'s files in a dialog, newest first as sent; nothing else changes', async () => {
  let answer;
  const S = await runState();
  const r = await openRunFileCall(S, { list: () => new Promise(res => { answer = res; }) });
  const before = { replay: S.replay, run: r.run() };
  const opened = r.openRunFile();
  await nextTurn();
  const d = r.parts();
  assert.ok(d, 'a dialog in the page');
  assert.equal(d.dlg.tag, 'dialog');
  assert.deepEqual(d.dlg.attrs, { class: 'savedlg runfiles', 'aria-labelledby': 'runfilesdlg-title' });
  assert.ok(d.dlg.open && r.log.shown === 1, 'shown with showModal');
  assert.deepEqual([d.title.attrs.id, d.text(d.title)], ['runfilesdlg-title', 'Run files']);
  assert.equal(d.text(d.folder), `Folder: ${RUNS_DIR}`);
  assert.equal(d.text(d.status), 'Loading…', 'until the app answers');
  assert.equal(d.status.attrs.role, 'status');
  assert.equal(d.list, undefined);
  assert.equal(d.text(d.close), 'Close');
  assert.equal(d.close.attrs.type, 'button');
  assert.equal(r.log.listed, 1);
  // fix wave: the heading takes the focus right after showModal (it can hold it, and nothing happens on Enter there), so
  // Tab goes on to the first file and then Close, never out of the dialog
  assert.deepEqual(d.title.attrs, { id: 'runfilesdlg-title', tabindex: '-1' });
  assert.equal(r.log.focused, d.title, 'the heading has the focus');
  answer({ dir: RUNS_DIR, files: RUN_FILES });
  await opened;
  const e = r.parts();
  assert.equal(e.status, undefined, 'the loading line goes');
  assert.ok(e.list, 'a list');
  assert.deepEqual(e.files.map(b => b.attrs.type), ['button', 'button']);
  // the name without its extension (in any letter case), then its date and time, in the order the app sent them
  assert.deepEqual(e.files.map(b => b.kids.map(e.text)), [
    ['Lancia Stratos HF - Loutraki - Mine 2026-12-14 21-05', ` · ${fileWhen(RUN_FILES[0].modified)}`],
    ['Older one', ` · ${fileWhen(RUN_FILES[1].modified)}`]]);
  // the list arriving moves no focus (Enter as it arrives opens nothing); after the heading, Tab reaches the files first, Close last
  assert.equal(r.log.focused, e.title, 'the focus stays on the heading');
  const order = (function all(n) { return [n, ...n.kids.filter(k => typeof k === 'object').flatMap(all)]; })(e.dlg);
  assert.ok(order.indexOf(e.title) < order.indexOf(e.files[0]) && order.indexOf(e.files.at(-1)) < order.indexOf(e.close), 'heading, files, Close');
  // nothing on the page changed: no load started, no line, no bar, no picker, no event
  assert.deepEqual([S.replay, r.run()], [before.replay, before.run]);
  assert.deepEqual([r.DF.loading, r.DF.error, r.DF.progress], [0, '', null]);
  assert.deepEqual([r.log.bars.length, r.log.lines, r.log.picks, r.log.read.length, r.log.events.length, r.log.warned.length], [0, 0, 0, 0, 0, 0]);
  // Close: the dialog goes, still nothing changed
  e.close.attrs.onclick();
  assert.equal(r.dialog(), null, 'removed on close');
  assert.deepEqual([S.replay, r.run(), r.log.bars.length, r.log.lines], [before.replay, before.run, 0, 0]);
  // Escape is the dialog's own (showModal): nothing stops it
  assert.equal(d.dlg.listeners.cancel, undefined);
});

test('task 8 (S3): the folder\'s list: empty, the app\'s failure, and an answer after Close draws nothing', async () => {
  const { CompanionError } = await import('../js/setups/companion.js');
  const empty = await openRunFileCall(await runState(), { list: async () => ({ dir: RUNS_DIR, files: [] }) });
  await empty.openRunFile();
  assert.equal(empty.parts().text(empty.parts().status), 'No runs in this folder yet.');
  assert.equal(empty.parts().list, undefined);
  for (const err of [new CompanionError('failed', 'The companion app could not list the runs', `C:\\Users\\Someone\\x`),
    new CompanionError('no-runs'), new Error('boom')]) {
    const r = await openRunFileCall(await runState(), { list: async () => { throw err; } });
    await r.openRunFile();
    const d = r.parts();
    assert.equal(d.text(d.status), 'The companion app could not list the run files. Try again, or restart the app.', err.code);
    assert.ok(d.dlg.open, 'the dialog stays, with its Close');
    assert.equal(d.list, undefined);
    assert.ok(!r.log.warned.flat().some(a => String(a).includes('Someone')), 'no folder in the console');
    // fix round 1: the failure is logged, by its code only (the reason can hold the folder's path)
    assert.deepEqual(r.log.warned, [['The run files could not be listed:', err.code ?? 'Error']], err.code);
    assert.deepEqual([r.DF.error, r.log.bars.length, r.log.lines], ['', 0, 0], 'nothing on the page');
    assert.deepEqual([r.log.lost, r.log.all], [0, 0], 'the app is still there');
  }
  // fix wave: the app no longer answering is as everywhere on the page: loseCompanion (it closes this dialog, a save
  // dialog's class) and the page drawn again, so the status line says the app stopped
  const gone = await openRunFileCall(await runState(), { list: async () => { throw new CompanionError('unreachable', 'The companion app did not answer'); } });
  await gone.openRunFile();
  assert.deepEqual([gone.log.lost, gone.log.all], [1, 1]);
  assert.equal(gone.dialog(), null, 'the dialog is closed');
  assert.deepEqual(gone.log.warned, [['The run files could not be listed:', 'unreachable']]);
  assert.deepEqual([gone.DF.error, gone.log.bars.length, gone.log.lines], ['', 0, 0]);
  // fix wave: the folder line names the folder the app listed (changed in the app since the last status), once it answers
  let listed;
  const moved = await openRunFileCall(await runState(), { list: () => new Promise(res => { listed = res; }) });
  const opening = moved.openRunFile();
  await nextTurn();
  assert.equal(moved.parts().text(moved.parts().folder), `Folder: ${RUNS_DIR}`, 'the last status\'s folder until the app answers');
  listed({ dir: 'D:\\Elsewhere\\Runs', files: RUN_FILES });
  await opening;
  assert.equal(moved.parts().text(moved.parts().folder), 'Folder: D:\\Elsewhere\\Runs', 'the folder the files are from');
  assert.equal(moved.parts().files.length, 2);
  const movedEmpty = await openRunFileCall(await runState(), { list: async () => ({ dir: 'D:\\Elsewhere\\Runs', files: [] }) });
  await movedEmpty.openRunFile();
  assert.equal(movedEmpty.parts().text(movedEmpty.parts().folder), 'Folder: D:\\Elsewhere\\Runs', 'an empty folder is named too');
  // closed before the app answered: nothing more is drawn into it
  let answer;
  const late = await openRunFileCall(await runState(), { list: () => new Promise(res => { answer = res; }) });
  const opened = late.openRunFile();
  await nextTurn();
  const d = late.parts();
  d.close.attrs.onclick();
  answer({ dir: RUNS_DIR, files: RUN_FILES });
  await opened;
  assert.equal(late.dialog(), null);
  assert.ok(!all(d.dlg).some(n => n.tag === 'ul'), 'no list drawn into the closed dialog');
  function all(n) { return [n, ...n.kids.filter(k => typeof k === 'object').flatMap(all)]; }
});

test('task 8 (S3): a click on a file closes the dialog and loads it through readRun, with the share line, to the same state as the same file picked', async () => {
  const bytes = await runFileBytes();
  // the picked file, with the app not there
  const P = await runState();
  const picked = await openRunFileCall(P, { on: false, picked: [{ name: RUN_FILES[0].name,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }] });
  await picked.openRunFile();
  assert.equal(picked.log.used.length, 1);
  // the same file from the folder
  let finish, progress;
  const S = await runState();
  const r = await openRunFileCall(S, { read: (name, { onProgress }) => { progress = onProgress; return new Promise(res => { finish = () => res(bytes); }); } });
  await r.openRunFile();
  const d = r.parts();
  d.files[0].attrs.onclick();
  assert.equal(r.dialog(), null, 'the dialog closes');
  assert.deepEqual(r.log.read, [RUN_FILES[0].name], 'the file\'s whole name, as the app sent it');
  assert.equal(r.DF.loading, r.run(), 'loading');
  assert.equal(r.DF.progress, null, 'no share before the first piece');
  assert.equal(r.log.lines, 1, 'a run is open: only the lines under its timeline are drawn');
  progress(300, 1200);
  assert.equal(r.DF.progress, 0.25);
  assert.equal(r.log.line.textContent, 'Loading… 25%');
  progress(5, 0); // no size announced: the share stays as it was
  assert.equal(r.DF.progress, 0.25);
  finish();
  await nextTurn();
  assert.equal(r.log.used.length, 1);
  assert.deepEqual(r.log.used[0], picked.log.used[0], 'useReplay gets the same run, setup, { choose: true } and the file\'s name');
  assert.deepEqual(r.log.used[0][1], { choose: true, file: RUN_FILES[0].name });
  assert.deepEqual([r.log.kept, picked.log.kept], [1, 1]);
  assert.deepEqual(r.log.events, ['setups-replay-open-file'], 'the one event, without a name or a folder');
  assert.deepEqual(picked.log.events, ['setups-replay-open-file']);
  assert.deepEqual([r.DF.loading, r.DF.progress, r.DF.error], [0, null, '']);
  assert.deepEqual(r.log.warned, []);
  // with no run open the whole bar draws the line (its share too)
  const N = await openRunFileCall(await runState(), { noRun: true, read: async (name, { onProgress }) => { onProgress(600, 1200); return bytes; } });
  await N.openRunFile();
  N.parts().files[1].attrs.onclick();
  await nextTurn();
  assert.deepEqual(N.log.read, [RUN_FILES[1].name]);
  assert.ok(N.log.bars.length >= 1 && N.log.bars[0].loading > 0, 'the bar with the loading line');
  assert.equal(N.log.line.textContent, 'Loading… 50%');
  assert.equal(N.log.used.length, 1);
});

test('task 8 (S3): from the folder, another car\'s run is refused as a picked one is; a file gone from the folder, and the app\'s other failures, say so', async () => {
  const { CompanionError } = await import('../js/setups/companion.js');
  const other = await runFileBytes('Alpine A110');
  const pick = async (read, opts = {}) => {
    const S = await runState();
    const r = await openRunFileCall(S, { read, ...opts });
    const open = S.replay;
    await r.openRunFile();
    r.parts().files[0].attrs.onclick();
    await nextTurn();
    return { ...r, open };
  };
  const car = await pick(async () => other);
  assert.equal(car.DF.error, 'This run was recorded with another car: Alpine A110.');
  assert.equal(car.S.replay, car.open, 'the open run stays');
  assert.deepEqual([car.log.used.length, car.log.kept, car.log.events.length], [0, 0, 0]);
  const gone = await pick(async () => { throw new CompanionError('no-file', 'There is no such run'); });
  assert.equal(gone.DF.error, 'That file is no longer in the folder.');
  assert.equal(gone.S.replay, gone.open);
  assert.equal(gone.log.warned.length, 0);
  // fix round 1: the app's other failures blame the app, not the file
  for (const err of [new CompanionError('failed', 'The companion app could not hand over the run', `open C:\\Users\\Someone\\${RUN_FILES[0].name}: denied`),
    new CompanionError('unreachable', 'The companion app did not answer'), new CompanionError('no-runs'), new CompanionError('bad-name')]) {
    const r = await pick(async () => { throw err; });
    const lost = err.code === 'unreachable';
    // the app no longer answering leaves no line of its own: the status line says the app stopped, as for a list or a run
    // loaded from the app ("try again" is wrong once the app is gone)
    assert.equal(r.DF.error, lost ? '' : 'The companion app could not hand over the file. Try again, or restart the app.', err.code);
    assert.equal(r.S.replay, r.open, err.code);
    // the console never holds the file's name or the folder (the app's reason can hold both)
    assert.ok(!r.log.warned.flat().some(a => /Someone|Loutraki - Mine/.test(String(a))), err.code);
    assert.deepEqual(r.log.events, [], err.code);
    // fix wave: the app no longer answering is as everywhere on the page: loseCompanion and the whole page drawn again
    // (the status line says the app stopped); the other failures leave the connection alone
    assert.deepEqual([r.log.lost, r.log.all], lost ? [1, 1] : [0, 0], err.code);
  }
  assert.equal(gone.log.lost, 0, 'a file gone from the folder is not the app gone');
  // with no run open: the line under the open button, in the bar
  const none = await pick(async () => { throw new CompanionError('no-file'); }, { noRun: true });
  assert.equal(none.log.bars.at(-1).error, 'That file is no longer in the folder.');
  // bytes from the app that are not a run, and a picked file that cannot be read, keep their texts
  const junk = await pick(async () => new Uint8Array([1, 2, 3]));
  assert.equal(junk.DF.error, 'This file is not a saved run.');
  const unreadable = await openRunFileCall(await runState(), { on: false, picked: [{ arrayBuffer: async () => { throw new Error('NotReadableError'); } }] });
  await unreadable.openRunFile();
  assert.equal(unreadable.DF.error, 'This file is not a saved run.');
});

test('task 8 (S3): without the app connected, or an app that keeps no runs, the file picker as before; the folder is never asked', async () => {
  for (const [what, S, opts] of [
    ['not connected', await runState({ comp: { state: 'lost' } }), {}],
    ['never connected', await runState({ comp: { state: 'idle' } }), {}],
    ['development mode', await runState(), { on: false }],
    ['an app without a runs folder', await runState(), { dir: null }]]) {
    const r = await openRunFileCall(S, opts);
    await r.openRunFile();
    assert.equal(r.log.picks, 1, what);
    assert.equal(r.dialog(), null, what);
    assert.deepEqual([r.log.listed, r.log.read.length, r.log.shown], [0, 0, 0], what);
  }
  const open = body('openRunFile');
  assert.match(open, /COMPANION && S\.comp\.state === 'connected' \? companion\.runsDir\(\) : null/);
  // no event in the dialog's code, and its one console line (fix round 1) holds the error's code only: the names and
  // the folder stay on the page
  assert.doesNotMatch(open, /trackEvent/);
  assert.deepEqual([...open.matchAll(/console\.[a-z]+\(([^;]*)\);/g)].map(m => m[1]), ["'The run files could not be listed:', e?.code ?? e?.name"]);
  assert.doesNotMatch(body('openRunBytes'), /trackEvent\([^)]*(?:name|dir)/);
});

test('task 8 (S3): a newer load makes a file still coming from the folder stale: it applies nothing, and its share no longer moves the line', async () => {
  const bytes = await runFileBytes();
  let finish, progress;
  const S = await runState();
  const r = await openRunFileCall(S, { read: (name, { onProgress }) => { progress = onProgress; return new Promise(res => { finish = () => res(bytes); }); } });
  const open = S.replay;
  await r.openRunFile();
  r.parts().files[0].attrs.onclick();
  await nextTurn();
  r.bump(); // a newer load, a restore or Close took the run
  r.DF.loading = 0;
  progress(600, 1200);
  assert.equal(r.DF.progress, null, 'the stale load does not write the share');
  assert.equal(r.log.line.textContent, '');
  finish();
  await nextTurn();
  assert.deepEqual([r.log.used.length, r.log.kept, r.log.events.length], [0, 0, 0], 'nothing applied');
  assert.equal(S.replay, open);
  assert.equal(r.DF.error, '');
  // and a failure that comes after a newer load says nothing
  const { CompanionError } = await import('../js/setups/companion.js');
  let fail;
  const f = await openRunFileCall(await runState(), { read: () => new Promise((_, rej) => { fail = () => rej(new CompanionError('no-file')); }) });
  await f.openRunFile();
  f.parts().files[0].attrs.onclick();
  await nextTurn();
  f.bump();
  fail();
  await nextTurn();
  assert.equal(f.DF.error, '');
  // the shared path is the one each source takes: the picked file and the folder's both call it, and it asks the app nothing
  const take = body('openRunBytes');
  assert.match(body('openRunFile'), /openRunBytes\(\(\) => file\.arrayBuffer\(\), file\.name\)/);
  assert.match(body('openRunFile'), /openRunBytes\(onProgress => companion\.readRun\(f\.name, \{ onProgress \}\), f\.name\)/);
  assert.doesNotMatch(take, /companion\.|pickFiles/);
  assert.match(take, /const run = \+\+replayRun;/);
});

test('task 8 (S3): the new texts\' Spanish and Japanese are the approved ones', () => {
  const want = {
    'Run files': ['Archivos de pasadas', '走行ファイル'],
    'No runs in this folder yet.': ['Todavía no hay pasadas en esta carpeta.', 'このフォルダーにはまだ走行がありません。'],
    'The companion app could not list the run files.': ['La app complementaria no ha podido listar los archivos de pasadas.',
      'コンパニオンアプリが走行ファイルの一覧を取得できませんでした。'],
    'That file is no longer in the folder.': ['Ese archivo ya no está en la carpeta.', 'そのファイルはもうフォルダーにありません。'],
    // fix round 1
    'The companion app could not hand over the file.': ['La app complementaria no ha podido enviar el archivo.', 'コンパニオンアプリからファイルを受け取れませんでした。'],
  };
  for (const [i, lang] of ['es', 'ja'].entries()) {
    const table = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8'));
    for (const [en, t] of Object.entries(want)) assert.equal(table[en], t[i], `${lang}: ${en}`);
  }
  for (const s of ["'Run files'", "'No runs in this folder yet.'", "'That file is no longer in the folder.'",
    "'The companion app could not list the run files. Try again, or restart the app.'",
    "'The companion app could not hand over the file. Try again, or restart the app.'"]) assert.equal(srcShown.split(s).length, 2, s);
});

test('task 8 (S3): the README and the page\'s comment say the open buttons list the app\'s runs folder; no "keeps no list" is left', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('**Open a run file…** reads it again: with the app connected (version 0.6.0 or newer), it lists the run files in the app\'s runs folder, newest first, each with its date and time, and a click opens one; without the app, the browser\'s file dialog opens.'));
  assert.ok(!readme.includes('The page keeps no list of those files.'));
  assert.ok(!src.includes('the page keeps no list'));
  assert.match(src, /opened again later from a list of the app's runs folder/);
  // fix wave: the companion app's section and the client's row name the runs folder; loseCompanion's comment says
  // it closes the two run dialogs too
  assert.ok(readme.includes('The page also saves a run into the app\'s runs folder, and lists and opens the runs in it.'));
  assert.ok(readme.includes('the runs folder (`runsDir`, `listRuns`, `readRun`, `writeRun`)'));
  const lose = src.slice(src.lastIndexOf('/**', src.indexOf('\nasync function loseCompanion(')), src.indexOf('\nasync function loseCompanion('));
  assert.match(lose.replace(/\s*\n\s*\*\s*/g, ' '), /the two run dialogs/);
  assert.doesNotMatch(lose, /was for saving into the game/);
  // the dialogs' look: the list of files taller than the bar's list; the save dialog's label column fits "Nombre del archivo"
  assert.match(css, /\.savedlg \.replaylist\{overflow-wrap:anywhere;max-height:min\(55vh,420px\)\}/);
  assert.match(css, /\.savedlg label\.runlabel\{grid-template-columns:max-content minmax\(0,1fr\)\}/);
  // the owner's hand test: the dialog that lists the run files is wider than the other dialogs, so a long file name fits
  assert.match(css, /\.savedlg\.runfiles\{width:min\(720px,92vw\)\}/);
  assert.match(css, /\.savedlg\{[^}]*width:min\(460px,92vw\)/, 'the other dialogs as wide as they were');
  assert.match(body('openRunFile'), /h\('dialog', \{ class: 'savedlg runfiles', 'aria-labelledby': 'runfilesdlg-title' \}/);
  assert.match(css, /\.savedlg label\{display:grid;grid-template-columns:70px minmax\(0,1fr\);/, 'the other dialogs as they were');
  assert.match(body('saveRun'), /h\('label', \{ class: 'runlabel' \}, h\('span', \{\}, tr\('File name'\)\)/);
});

test('drive round 39: the car triangle on the map is 13 px wide and 18 px high, nose up', () => {
  const draw = body('drawMap');
  assert.ok(/ctx\.moveTo\(cx, cy - 11\);\s+ctx\.lineTo\(cx \+ 6\.5, cy \+ 7\);\s+ctx\.lineTo\(cx - 6\.5, cy \+ 7\);\s+ctx\.closePath\(\);\s+ctx\.fill\(\);/.test(draw), 'the three points');
  assert.ok(!/small triangle/.test(draw), 'the comment does not say small');
});

test('drive round 38 fix 1: a chosen file takes over cleanly, a run that cannot be shown is a refused file, the lines look right', () => {
  // task 8 (S3): the picked file's bytes go through openRunBytes, only once a file is chosen
  const open = body('openRunBytes');
  const take = open.slice(open.indexOf('++replayRun'));
  // B: what the file cancels leaves nothing behind, and only once a file is chosen
  const pick = body('openRunFile');
  assert.ok(pick.indexOf('pickFiles(') < pick.indexOf('if (!file) return;') && pick.indexOf('if (!file) return;') < pick.indexOf('openRunBytes('),
    'nothing is cancelled before a file is chosen');
  assert.match(take, /listRun\+\+;[\s\S]*RL\.progress = null;/);
  assert.match(take, /if \(RL\.state === 'loading'\) RL\.state = 'closed';/);
  assert.ok(take.indexOf('RL.progress = null') < take.indexOf('showFileLine('), 'before the first draw');
  // C: useReplay throwing ends as a refused file
  const caught = open.slice(open.indexOf('} catch (e) {'));
  assert.match(caught, /if \(taken\) \{[\s\S]*?S\.replay = null;[\s\S]*?forgetKeptReplay\(\);[\s\S]*?renderAll\(\);[\s\S]*?\} else showFileLine\(\);/);
  // (the app no longer answering returns earlier, with no line of its own: the line here is the refused file's)
  assert.ok(caught.indexOf('DF.error =') < caught.indexOf('if (taken)'), 'the line is set before the page is drawn again');
  assert.ok(open.indexOf('useReplay(') < open.indexOf('keepReplay()'), 'kept only after it was shown');
  // E and F
  assert.match(css, /\.replayline\.bad\{[^}]*color:var\(--warn-text\)/);
  assert.ok(css.indexOf('.replayline{') < css.indexOf('.replayline.bad{'), 'after .replayline');
  assert.match(css, /\.replayline\.hint\{margin:0\}/);
  assert.match(css, /\.replayrow \+ \.replayline\.hint\{margin:6px 0 0\}/);
  assert.ok(css.indexOf('.replayline.hint{margin:0}') < css.indexOf('.replayrow + .replayline.hint{'), 'the row rule comes later');
});

// ------------------------------------------------------------------ round 42: the sideways chart

test('drive round 42: the sideways box is built in layout beside the G chart box, with its exact texts', () => {
  const l = shown(body('layout'));
  const row = l.slice(l.indexOf("class: 'replayboxes'"), l.indexOf("class: 'viewctl viewopts'"));
  assert.match(l, /h\('div', \{ class: 'replayboxes', id: 'replayboxes' \}/);
  assert.ok(row.indexOf("id: 'replayggbox'") > 0 && row.indexOf("id: 'replayggbox'") < row.indexOf("id: 'replayslidebox'"), 'the G chart first, the sideways chart under it (round 60: a column)');
  assert.ok(l.indexOf("class: 'replayboxes'") < l.indexOf("class: 'viewctl viewopts'") && l.indexOf("class: 'replayboxes'") > l.indexOf("id: 'replaymapbox'"));
  const box = row.slice(row.indexOf("id: 'replayslidebox'"));
  assert.match(box, /^id: 'replayslidebox', hidden: true/);
  assert.match(row, /h\('div', \{ class: 'replayslidebox', id: 'replayslidebox', hidden: true \}/);
  assert.match(box, /id: 'slidewhole'[^]*'Whole stage'/);
  assert.match(box, /checked: localStorage\.getItem\(SLIDE_WHOLE_KEY\) !== 'hidden'/);
  assert.match(box, /localStorage\.setItem\(SLIDE_WHOLE_KEY/);
  const bar = box.slice(box.indexOf("class: 'ggbar'"), box.indexOf("h('canvas'"));
  assert.ok(bar.indexOf("id: 'slidewhole'") < bar.indexOf("id: 'slide-helpbtn'") && bar.indexOf("id: 'slide-helpbtn'") < bar.indexOf("id: 'slidesize'"), 'whole, ?, size');
  assert.ok(bar.includes("'aria-controls': 'slide-help'") && bar.includes("'aria-label': 'What the sideways chart shows'") && bar.includes("'aria-expanded': 'false'"));
  assert.match(bar, /onclick: \(\) => toggleBoxHelp\('slide-helpbtn', 'slide-help'\)/);
  assert.match(bar, /onclick: \(\) => setSlideSize\(!\$\('#replayslidebox'\)\.classList\.contains\('big'\)\)/);
  // round 101: no title (the tooltip shows the value under the mouse), its label stays
  assert.match(box, /h\('canvas', \{ class: 'replayslide', id: 'replayslide', role: 'img',\s*'aria-label': 'Sideways chart of the stage played so far' \}\)/);
  assert.ok(box.indexOf("id: 'replayslide'") < box.indexOf("id: 'slidescore'"), 'the score line under the canvas');
  // round 88: the words and the value's span are one key, put together by withNodes
  assert.match(box, /h\('div', \{ class: 'slidescore', id: 'slidescore' \}, \.\.\.withNodes\('Sideways score: \{0\}', h\('span', \{ id: 'slidescoreval' \}, '–'\)\),/);
  assert.deepEqual(i18n.withNodes('Sideways score: {0}', 'SPAN'), ['Sideways score: SPAN'], 'the words, then the span');
  assert.deepEqual(i18n.withNodes('Sideways score: {0}', { span: 1 }), ['Sideways score: ', { span: 1 }]);
  const panel = box.slice(box.indexOf("id: 'slide-help'"));
  assert.match(panel, /^id: 'slide-help', hidden: true/);
  assert.equal([...panel.matchAll(/h\('p', \{\}/g)].length, 4); // round 50: a paragraph on the list of the best slides
  const p1 = panel.indexOf("'The triangle at the bottom is the car. The dot moves away from it when the car slides: to the left in a left turn, to the right in a right turn. The dot\\'s angle from the middle line is the slide angle, and its distance from the triangle is how fast the car moves laterally, in km/h.'");
  const p2 = panel.indexOf("'Sideways score: one number for the stage. Every slide adds to it: the bigger the slide angle and the higher the speed, the more it adds. Only slides between the start and the finish count. A smooth slide counts in full: the angle goes up once and comes down once. If the angle goes up and down more than that, the slide loses part of its score. A slide counts when its angle is over 5° for at least 0.3 s. A slide that ends with the car stopped scores nothing.'");
  // round 52: the list holds every slide of the run
  const p2b = panel.indexOf("h('p', {}, 'The arrow next to the score opens the list of all the slides of the stage, the best first. Click a slide to jump to its start.')");
  const p3 = panel.indexOf("'Double-click the sideways chart to clear the part you have played.'");
  assert.ok(p1 > 0 && p2 > p1 && p2b > p2 && p3 > p2b, 'four paragraphs in order, the list one between the score and the double-click');
  assert.ok(!l.includes("class: 'simhelp', id: 'slide-help'"));
  assert.match(l, /\$\('#replayslide'\)\.addEventListener\('dblclick', clearSlide\);/);
  assert.match(l, /onThemeChange\(\(\) => \{[^}]*drawSlide\(\);[^}]*\}\)/);
  assert.match(l, /RP\.slide\) RP\.slide\.stale = RP\.slide\.cloudStale = true/);
  assert.match(l, /setSlideSize\(localStorage\.getItem\(SLIDE_SIZE_KEY\) === 'big', false\);/); // round 141: both kept big, both big when they fit (fitCharts)
  const size = body('setSlideSize');
  for (const t of ["'Make the chart bigger'", "'Make the chart smaller'", "'−'", 'SLIDE_SIZE_KEY', 'drawSlide()']) assert.ok(size.includes(t), t);
});

test('drive round 42, round 60: the sideways chart opens from its tab (no checkbox now), shown with a run, remembered, collapsed at first', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  assert.ok(!opts.includes("'Sideways chart'") && !src.includes("id: 'slidewrap'") && !src.includes("id: 'slidebox'"), 'round 60: the checkbox is gone');
  assert.match(l, /id: 'slidetab'[^]*h\('span', \{ class: 'sign' \}, '▸'\), ' Sideways chart'/);
  for (const k of ["SLIDE_KEY = 'acr-setup-studio-slidechart'", "SLIDE_WHOLE_KEY = 'acr-setup-studio-slidewhole'", "SLIDE_SIZE_KEY = 'acr-setup-studio-slidesize'"]) assert.ok(src.includes(`const ${k};`), k);
  // open only when kept as 'shown': collapsed at first (round 99: CHART_OPEN reads every chart of CHARTS so)
  assert.match(src, /slide: \['slidetab', 'slidestrip', SLIDE_KEY, \(\) => drawSlide\(\)\]/);
  assert.match(src, /const CHART_OPEN = Object\.fromEntries\(Object\.entries\(CHARTS\)\.map\(\(\[name, \[, , key\]\]\) => \[name, localStorage\.getItem\(key\) === 'shown'\]\)\);/);
  const set = body('setChartOpen');
  // round 99: the tab, the strip, the key and the drawing from CHARTS, by the chart's name
  assert.match(set, /const \[tab, strip, key, draw\] = CHARTS\[name\];/);
  assert.match(set, /localStorage\.setItem\(key, open \? 'shown' : 'hidden'\);\s*showCharts\(\);/);
  assert.match(set, /if \(open\) draw\(\);/);
  assert.match(body('renderAll'), /showCharts\(\);/);
  assert.match(body('showCharts'), /\$\('#replayslidebox'\)\.hidden = !\(on && CHART_OPEN\.slide\);/);
  assert.doesNotMatch(css, /#slidewrap/);
});

test('drive round 42: drawMoment marks the sideways pieces with ggSpan, drawn or not; a double-click, Close and a new run clear', () => {
  const d = body('drawMoment');
  assert.ok(d.includes('const sl = slideState(R.cols);'));
  assert.match(d, /ggSpan\(sl\.time \?\? R\.time, R\.time, R\.cols\.t\[0\], sl\.pts\.step, sl\.pts\.side\.length\)/);
  assert.match(d, /if \(!sl\.seen\[p\] && Number\.isFinite\(sl\.pts\.side\[p\]\)\) markSlide\(sl, p\)/); // the stage's pieces only
  assert.ok(d.indexOf('markSlide(') < d.indexOf('drawSlide()') && d.indexOf('drawGG()') < d.indexOf('slideState('));
  for (const f of ['slideAt', 'slidePoints', 'slideScale', 'slideRing', 'sidewaysScore']) assert.ok(new RegExp(String.raw`import \{[^}]*\b${f}\b[^}]*\} from '\./telemetry\.js'`).test(src), f);
  assert.match(body('clearSlide'), /\.seen\.fill\(0\)/);
  assert.match(body('useReplay'), /RP\.slide = null;/);
  assert.match(body('closeReplay'), /RP\.slide = null;/);
  assert.match(src, /\bslide: null\b/);
  const st = body('slideState');
  assert.match(st, /slidePoints\(cols\)/);
  // round 52: the edge is worked out by drawSlide for the size drawn, not here
  assert.match(st, /edge: null/);
  assert.doesNotMatch(st, /slideScale\(/);
  assert.match(st, /sidewaysScore\(cols\)/);
  // a piece is marked even when the box is hidden, but nothing is measured then
  const m = body('markSlide');
  assert.match(m, /c\.offsetParent === null\) \{ sl\.stale = true; return; \}/);
  assert.match(m, /slideXY\(/);
});

test('drive round 42: drawSlide places every layer with one helper, the car at the bottom middle, rays and rings from the car', () => {
  assert.match(src, /const slideXY = \(side, ahead, W, H, edge\) => \{/);
  const xy = src.slice(src.indexOf('const slideXY'), src.indexOf('const slideXY') + 600);
  assert.match(xy, /cx = W \/ 2, cy = H - 14, k = \(cy - 8\) \/ edge/);
  assert.match(xy, /Math\.max\(2, Math\.min\(W - 2, cx \+ ux \* k\)\)/);
  assert.match(xy, /Math\.max\(2, Math\.min\(cy, cy - uy \* k\)\)/);
  // round 44: the distance from the car is the sideways speed, the direction is where the car goes
  const fn = new Function(`${src.slice(src.indexOf('const slideXY'), src.indexOf('\n};\n', src.indexOf('const slideXY')) + 3)}\nreturn slideXY;`)();
  const W = 150, H = 128, edge = 40, cx = 75, cy = 114, k = (cy - 8) / edge; // the small canvas
  const at = (side, ahead) => fn(side, ahead, W, H, edge);
  const near2 = (p, x, y, m) => assert.ok(Math.abs(p[0] - x) < 1e-9 && Math.abs(p[1] - y) < 1e-9, `${m}: ${p}`);
  near2(at(0, 100), cx, cy, 'straight and fast: at the car');
  near2(at(0, 0), cx, cy, 'standing: at the car');
  const r30 = Math.PI / 6;
  near2(at(30, 30 / Math.tan(r30)), cx + 30 * Math.sin(r30) * k, cy - 30 * Math.cos(r30) * k, '30 degrees at 60 km/h: 30 km/h out, on the 30 degree ray');
  near2(at(15, 15 / Math.tan(r30)), cx + 15 * Math.sin(r30) * k, cy - 15 * Math.cos(r30) * k, '30 degrees at 30 km/h: 15 km/h out');
  near2(at(-10, 10), cx - 10 * Math.SQRT1_2 * k, cy - 10 * Math.SQRT1_2 * k, 'the car goes to its right: the chart shows it on the left (a slide in a right turn)');
  near2(at(20, -20), cx + 20 * Math.SQRT1_2 * k, cy, 'backwards: on the base line');
  near2(at(500, 0), W - 2, cy, 'beyond the edge: on the border');
  near2(at(NaN, 5), cx, cy, 'not a number: at the car');
  const g = body('drawSlide');
  assert.equal([...g.matchAll(/drawImage\(/g)].length, 2, 'cloud and played pieces');
  assert.equal([...g.matchAll(/slideXY\(/g)].length, 2, 'the layers and the dot now go through the helper (the layer loop and the moment)');
  assert.match(g, /slideAt\(R\.cols, sl\.index\)/);
  for (const v of ['--accent', '--muted-text', '--line', '--fg-strong']) assert.ok(g.includes(`'${v}'`), v);
  assert.match(g, /devicePixelRatio/);
  assert.match(g, /stale/);
  assert.match(g, /\.checked/);
  // the base line, a half ring at every ring step with its number, a ray every 15 degrees from -75 to 75
  assert.match(g, /ctx\.moveTo\(0, cy\); ctx\.lineTo\(W, cy\)/);
  assert.match(g, /const ring = slideRing\(edge\);\s*for \(let v = ring; v <= edge \+ 1e-9; v \+= ring\)/);
  assert.match(g, /ctx\.arc\(cx, cy, v \* k, Math\.PI, 2 \* Math\.PI\)/);
  assert.match(g, /ctx\.fillText\(String\(v\), cx \+ 3, cy - v \* k \+ 10\)/);
  assert.match(g, /for \(let a = -75; a <= 75; a \+= 15\) \{\s*if \(a === 0\) \{ ctx\.moveTo\(cx, cy\); ctx\.lineTo\(cx, cy - R0\); continue; \}/);
  assert.match(g, /cx - Math\.sin\(a \* Math\.PI \/ 180\) \* R0, cy - Math\.cos\(a \* Math\.PI \/ 180\) \* R0/);
  // the labels: 15, 30 and 45 on a big chart (W of 200 and more), 30 only on a small one, inside the box
  assert.match(g, /const labels = W >= 200 \? \[15, 30, 45\] : \[30\]/);
  assert.match(g, /ctx\.measureText\(text\)\.width/);
  assert.match(g, /`\$\{m\}°`/);
  assert.match(g, /Math\.min\(R0 - 10, \(cx - half\) \/ Math\.abs\(sin\)\)/);
  // round 88: the charts' font, with Japanese's fonts before the generic family
  assert.match(g, /ctx\.font = CANVAS_FONT;/);
  assert.match(src, /\nconst CANVAS_FONT = `10px -apple-system,"Segoe UI",\$\{wideFonts\(\)\},sans-serif`;\n/);
  // the car: a small triangle
  assert.match(g, /ctx\.moveTo\(cx, cy - 6\); ctx\.lineTo\(cx \+ 4, cy \+ 5\); ctx\.lineTo\(cx - 4, cy \+ 5\); ctx\.closePath\(\); ctx\.fill\(\)/);
  assert.match(g, /ctx\.arc\(x, y, 3, 0, 2 \* Math\.PI\)/);
  // the score line: set only when it changed, a dash without a score
  assert.match(g, /sl\.score \? String\(sl\.score\.score\) : '–'/);
  assert.match(g, /textContent !== /);
  assert.doesNotMatch(src.slice(src.indexOf('function drawSlide'), src.indexOf('function drawSlide') + 6000), /for \(let p = 0; p < [^)]*\.n\b/);
});

test('drive round 42: the sideways chart\'s css: the column (round 60), the square canvas in two sizes, the score line, the help panel', () => {
  assert.match(css, /\.replayboxes\{[^}]*position:absolute[^}]*display:flex;flex-direction:column;align-items:flex-start;gap:8px/);
  assert.match(css, /\.replayggbox,\.replayslidebox\{[^}]*position:relative/);
  assert.match(css, /\.replayslidebox\[hidden\]\{display:none\}/);
  // the width is the G chart canvas's (150 px, big the same min(...)); the height is in the next test
  assert.match(css, /\.replayslidebox\{--sw:150px\}/);
  assert.match(css, /\.replayslidebox\.big\{--sw:min\(300px, max\(150px, calc\(100cqw - 180px\)\)\)\}/);
  assert.match(css, /@container \(max-width:800px\)\{[^@]*\.replayslidebox\.big\{--sw:min\(300px, max\(150px, calc\(100cqw - 340px\)\)\)\}/);
  assert.match(css, /\.slidescore\{[^}]*font-size:11\.5px[^}]*color:var\(--muted-text\)[^}]*border-top:1px solid var\(--line\)[^}]*padding:2px 6px/);
  assert.match(css, /\.slidescore span\{[^}]*color:var\(--fg-strong\)/);
  assert.match(css, /#slide-help\{left:-1px;bottom:100%;margin-bottom:6px\}/);
});

test('drive round 42: the README names the sideways chart and its score', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('**Sideways chart**'));
  assert.ok(readme.includes('sideways score'));
  assert.ok(readme.includes('how fast the car moves sideways'), 'the dot is the sideways speed');
  assert.ok(readme.includes('every slide adds to it, more for a bigger slide angle and a higher speed'), 'the score is a score, not a length');
  assert.ok(!readme.includes('metres moved sideways'), 'not metres');
  assert.ok(!readme.includes('every minute'), 'not per minute');
  assert.ok(!readme.includes('against where its nose points'), 'the first wording is gone');
  // round 50: smooth slides count in full; a slide is over 5° for at least 0.3 s
  assert.ok(readme.includes('a smooth slide counts in full'), 'smooth');
  assert.ok(readme.includes('over 5° for at least 0.3 s'), 'what counts as a slide');
  assert.ok(!readme.includes('counting only a slide angle over 5°'), 'the old wording is gone');
});

test('drive round 42 fix 1: the sideways box is as tall as the G chart box: its canvas is shorter by the score line\'s fixed height', () => {
  const line = /\.slidescore\{[^}]*box-sizing:border-box[^}]*;height:(\d+)px/.exec(css);
  assert.ok(line, 'the score line has a fixed height, border box');
  assert.match(css, /\.slidescore\{[^}]*line-height:\d+px/);
  assert.match(css, new RegExp(String.raw`\.replayslide\{[^}]*display:block[^}]*width:var\(--sw\)[^}]*height:calc\(var\(--sw\) - ${line[1]}px\)`));
  assert.doesNotMatch(css, /\.replayslide\{[^}]*aspect-ratio/);
  // the G chart canvas stays square at the same width, so the boxes' heights differ by nothing
  assert.match(css, /\.replaygg\{[^}]*width:150px;aspect-ratio:1/);
  assert.match(css, /\.replayggbox\.big \.replaygg\{width:min\(300px, max\(150px, calc\(100cqw - 180px\)\)\)\}/);
  // the drawing takes its scale and base line from the height, labels from the width
  const g = body('drawSlide');
  assert.match(g, /cy = H - 14, k = \(cy - 8\) \/ edge/);
  // round 45: two labels under the base line, the shorter words when the long ones would come near the car
  // round 88: the words in the language in force, looked up once (turnWords) and measured as they are drawn
  assert.match(g, /const \[leftTurn, rightTurn, left, right\] = turnWords\(\);/);
  assert.match(g, /const wide = Math\.max\(ctx\.measureText\(leftTurn\)\.width, ctx\.measureText\(rightTurn\)\.width\) > cx - 14;/);
  assert.match(g, /const names = wide \? \[left, right\] : \[leftTurn, rightTurn\];/);
  assert.match(shown(body('turnWords')), /turnWordsSeen = \['Left turn', 'Right turn', 'Left', 'Right'\];/);
  assert.match(g, /ctx\.textAlign = 'left';\s*ctx\.fillText\(names\[0\], 4, H - 3\);\s*ctx\.textAlign = 'right';\s*ctx\.fillText\(names\[1\], W - 4, H - 3\);/);
  assert.ok(g.indexOf("names[0]") > g.indexOf("ctx.fillStyle = col('--muted-text')"), 'in the muted colour');
  assert.match(g, /\(cx - half\) \/ Math\.abs\(sin\)/);
});

test('drive round 42 fix 1: the column of boxes lets the pointer through; the two boxes and the tabs take it', () => {
  assert.match(css, /\.replayboxes\{[^}]*pointer-events:none/);
  assert.match(css, /\.replayggbox,\.replayslidebox\{[^}]*pointer-events:auto/);
  assert.match(css, /\.charttab\{[^}]*pointer-events:auto/);
  // the help panels and every control are inside the column
  const l = shown(body('layout'));
  const row = l.slice(l.indexOf("class: 'replayboxes'"), l.indexOf("class: 'viewctl viewopts'"));
  for (const id of ['ggtab', 'ggstrip', 'ggwhole', 'gg-helpbtn', 'ggsize', 'replaygg', 'gg-help', 'slidetab', 'slidestrip', 'slidewhole', 'slide-helpbtn', 'slidesize', 'replayslide', 'slide-help']) assert.ok(row.includes(`id: '${id}'`), id);
});

test('drive round 43: the best slides are an orange band under the line of the map, with a Slides checkbox beside Colours and a line in the help', () => {
  const l = shown(body('layout'));
  // the checkbox: directly after Colours, the same look, its key and its title
  assert.match(l, /h\('label', \{ class: 'mapcolwrap', id: 'mapslidewrap',\s*title: 'Orange edge: the best slides of the stage\. The stronger the colour, the higher the slide\\'s score\.' \},\s*h\('input', \{ type: 'checkbox', id: 'mapslides'[^]*'Slides'\)/);
  assert.ok(l.indexOf("'Colours'") >= 0 && l.indexOf("id: 'mapslidewrap'") > l.indexOf("'Colours'") &&l.indexOf("id: 'mapslidewrap'") < l.indexOf("id: 'map-helpbtn'"), 'between Colours and the ?');
  assert.ok(src.includes("const MAPSLIDES_KEY = 'acr-setup-studio-mapslides';"));
  assert.match(l, /checked: localStorage\.getItem\(MAPSLIDES_KEY\) === '1'/);
  assert.doesNotMatch(l, /MAPSLIDES_KEY\) !== '0'/, 'round 58: nothing stored is not ticked');
  assert.ok(src.includes("const MAPSLIDES_KEY = 'acr-setup-studio-mapslides'; // localStorage: '1' = the map with the band on the best slides"));
  assert.match(l, /localStorage\.setItem\(MAPSLIDES_KEY, e\.target\.checked \? '1' : '0'\)/);
  // the help: one more paragraph straight after the colours one (round 84c follow-up 1: then the Slides checkbox's line)
  const mapSrc = l.slice(l.indexOf("id: 'replaymapbox'"), l.indexOf("id: 'replayggbox'"));
  const panel = mapSrc.slice(mapSrc.indexOf("id: 'map-help'"));
  assert.match(panel, /'Map colours: red where the car slows down, green where it speeds up\.'\),\s*h\('p', \{\}, 'Orange edge on the line: the best slides of the stage, 7 at most\. The stronger the colour, the higher that slide\\'s score\.'\),\s*h\('p', \{\}, 'Slides: this checkbox shows or hides the orange edge\.'\),\s*h\('p', \{\}, 'Click the line/);
  assert.ok(!src.includes('the more the car moved sideways'), 'round 50: the old texts are gone');
  // the drawing: before the line; --slide, 9.5 px, round joins and caps; alpha 0.4 + 0.55 v on both parts
  const m = body('drawMap');
  assert.match(m, /getElementById\('mapslides'\)\?\.checked/);
  assert.match(m, /RP\.map\[`\$\{part\}Slides`\]/);
  assert.match(m, /lineWidth = 9\.5/);
  assert.match(m, /strokeStyle = col\('--slide'\)/);
  assert.doesNotMatch(m.slice(m.indexOf('lineWidth = 9.5'), m.indexOf("for (const [part, colour]")), /--accent/, 'the band is not the accent');
  assert.ok(m.indexOf('lineWidth = 9.5') > 0 && m.indexOf('lineWidth = 9.5') < m.indexOf("['behind', '--muted-text']"), 'the band is drawn before the line');
  const band = m.slice(m.indexOf('lineWidth = 9.5'), m.indexOf("for (const [part, colour]"));
  assert.match(band, /lineJoin = 'round'/);
  assert.match(band, /lineCap = 'round'/);
  assert.match(band, /globalAlpha = 0\.4 \+ 0\.55 \* value;/);
  assert.doesNotMatch(band, /0\.6|'behind' \?|\* \(part/, 'no factor for the part driven: one strength');
  assert.match(band, /if \(!v\)/, 'only the marked segments');
  assert.doesNotMatch(band, /forEach\([^\n]*stroke\(/);
  assert.doesNotMatch(band, /for \([^\n]*\) [^\n]*stroke\(/);
  assert.equal([...band.matchAll(/\.stroke\(/g)].length, 1, 'one stroke call, for a whole run');
  // neighbouring segments of one value are one subpath: moveTo only when a run starts
  assert.match(band, /v !== value/);
  assert.equal([...band.matchAll(/\.moveTo\(/g)].length, 1, 'one moveTo, where a run starts');
  // everything after the band is as before
  const after = m.slice(m.indexOf('lineWidth = 9.5'));
  assert.match(after, /ctx\.globalAlpha = 1;\s*ctx\.lineCap = 'butt';\s*\}\s*ctx\.lineWidth = 1\.5;\s*ctx\.lineJoin = 'round';/);
  // the colour: --slide, an orange, in each of the three blocks that set --accent
  assert.equal([...css.matchAll(/--accent:#[0-9A-Fa-f]{6};/g)].length, 3);
  assert.equal([...css.matchAll(/--accent:#[0-9A-Fa-f]{6}; --slide:#(?:D9580B|FF8A1F);/g)].length, 3, '--slide next to every --accent');
  assert.equal([...css.matchAll(/--slide:#D9580B;/g)].length, 1, 'light');
  assert.equal([...css.matchAll(/--slide:#FF8A1F;/g)].length, 2, 'dark, twice');
  assert.match(css.slice(0, css.indexOf('@media')), /--slide:#D9580B/);
  // the pointer rules leave the label out as they do Colours
  assert.match(body('pointInMap'), /\['mapcolwrap', 'mapslidewrap', 'mapsize', 'map-helpbtn', 'helpbtn', \.\.\.VIEW_HELPS\.map\(\(\[id\]\) => id\)\]/);
  // the css: the two labels in one row on the map's bottom edge, the row lets the pointer through, the ? stays right
  assert.match(css, /\.mapchecks\{[^}]*position:absolute[^}]*left:1px[^}]*bottom:1px[^}]*display:flex[^}]*pointer-events:none/);
  assert.match(css, /#map-helpbtn\{position:absolute;right:1px;bottom:1px/);
  assert.match(l, /h\('div', \{ class: 'mapchecks' \},\s*h\('label', \{ class: 'mapcolwrap', id: 'mapcolwrap'/);
});

test('drive round 48: the map zooms out to the run\'s own size: the wheel and a kept radius are limited by mapReach', () => {
  assert.match(src, /import \{[^}]*\bmapReach\b[^}]*\} from '\.\/telemetry\.js'/);
  // the wheel
  assert.match(body('mapWheel'), /mapZoom\(RP\.mapRadius, e\.deltaY, e\.deltaMode, mapReach\(S\.replay\.cols\)\)/);
  // a kept radius is read without an upper limit (no run yet), then limited when a run is loaded
  assert.match(body('storedMapRadius'), /mapZoom\([^\n]*, 0, 0, MAP_RADIUS_KEPT_MAX\);/);
  assert.ok(src.includes('const MAP_RADIUS_KEPT_MAX = 1e6;'));
  assert.match(body('useReplay'), /RP\.mapRadius = mapZoom\(RP\.mapRadius, 0, 0, mapReach\(cols\)\);/);
  // the kept value is written only after a wheel turn, as before
  assert.equal([...src.matchAll(/localStorage\.setItem\(MAPRADIUS_KEY/g)].length, 1);
  assert.ok(body('mapWheel').includes('localStorage.setItem(MAPRADIUS_KEY'));
  // no other call of mapZoom
  assert.equal([...src.matchAll(/mapZoom\(/g)].length, 3, 'storedMapRadius, mapWheel, useReplay');
});

test('drive round 48, round 52, round 60, round 84b, round 94, round 102, round 117, round 129 (and its fix 1): the options row, from the left: Road, Arrows, Wheels welded, Tyres, Floor, Crew, Heavy parts, then the view\'s ?', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  const row = opts.slice(opts.indexOf("h('div', { class: 'viewrow' }"));
  // round 84b: Float moved to the top row, Heavy parts added after Tyres;
  // its follow-up 1: kN and Dampers off moved to the top row too; round 94: Road right after Pedals; round 102: Pedals gone;
  // round 117: Arrows right after Road; round 123: Collision boxes gone; round 129: Floor between Tyres and Heavy parts;
  // its fix 1: Crew between Floor and Heavy parts; drive round 151: Ride height right after Arrows
  const names = ['Road', 'Arrows', 'Ride height', 'Wheels welded', 'Tyres', 'Floor', 'Crew', 'Heavy parts'];
  const seen = [...row.matchAll(/\}\), '([^']+)'\)/g)].map(m => m[1]);
  assert.deepEqual(seen, names, 'round 60: the two chart checkboxes are gone, nothing else in between');
  const labels = [...row.matchAll(/h\('label', \{ class: 'exag[^']*'[^}]*\}/g)].map(m => m[0]);
  assert.equal(labels.length, 9, 'drive round 162: the Speed list is one more');
  assert.match(labels[0], /id: 'roadwrap'/, 'round 102: the first label of the row');
  assert.match(labels[1], /id: 'arrowswrap'/, 'round 117');
  assert.match(labels[2], /id: 'ridewrap'/, 'drive round 151');
  assert.match(labels[3], /id: 'simspeedbox'/, 'drive round 162: the Speed list of press and lift, directly before Wheels welded');
  assert.match(labels[4], /id: 'weldbox'/);
  // round 88 fix 1: read as it shows in English, so a label wrapped in tr is seen too
  assert.ok(!srcShown.includes("'Sideways chart'),") && !srcShown.includes("'G chart'),"), 'no label G chart or Sideways chart anywhere');
  for (const id of ['slidewrap', 'ggwrap', 'slidebox', 'ggbox']) assert.ok(!src.includes(`'${id}'`) && !src.includes(`#${id}`) && !css.includes(`#${id}`), id);
  // round 60: after the last checkbox (round 84b follow-up 1: Heavy parts), in the same row, the panel of the view's help (out of the row's flow) and its ? last
  const tail = row.slice(row.indexOf("'Heavy parts')"));
  assert.match(tail, /^'Heavy parts'\),\s*(?:\/\/[^\n]*\s*)?h\('div', \{ class: 'simhelp', id: 'simhelp', hidden: true \}\),\s*h\('button', \{ type: 'button', class: 'helpbtn', id: 'helpbtn', hidden: true, 'aria-expanded': 'false',\s*'aria-controls': 'simhelp', 'aria-label': 'How the 3D view works', onclick: toggleHelp \}, '\?'\)\)\),\s*h\('div', \{ class: 'viewempty', $/, 'the last item of the row, and of the options');
  assert.equal(src.split("id: 'helpbtn'").length, 2, 'one ? of the view');
  // its look as before (round, 26 px, over .viewctl button), but in the row's flow; the panel above the row, right edges level
  // fix 1: the shared rules carry the look only; each place is set where it is used (no declaration that nothing uses)
  assert.match(css, /\.helpbtn,\.viewctl \.helpbtn\{width:26px;height:26px;border-radius:50%;padding:0;/);
  assert.match(css, /#helpbtn\{margin-left:8px\}/);
  assert.match(css, /\.viewopts \.viewrow\{position:relative\}/);
  assert.match(css, /#simhelp\{position:absolute;z-index:6;right:0;bottom:100%;margin-bottom:6px;width:max-content\}/);
  assert.match(css, /\.simhelp\{max-width:360px;font-size:12px;/);
  const shared = css.replace(/\/\*[^]*?\*\//g, '').match(/(?:^|\})\s*(\.simhelp|\.helpbtn,\.viewctl \.helpbtn)\{[^}]*\}/g);
  assert.equal(shared.length, 2);
  for (const r of shared) assert.doesNotMatch(r, /(position|left|right|top|bottom):/, r);
  // the timeline's ? and help stay where they are
  assert.match(css, /\.replaybar \.helpbtn\{position:absolute;right:10px;bottom:10px\}/);
  assert.match(css, /\.replaybar \.simhelp\{max-width:520px;margin-top:8px\}/);
  // round 60: the chart boxes in one column, the G chart's before (over) the sideways chart's, each with its tab before it
  const col = l.slice(l.indexOf("class: 'replayboxes'"), l.indexOf("class: 'viewctl viewopts'"));
  const at = id => col.indexOf(`id: '${id}'`);
  assert.ok(at('ggtab') > 0 && at('ggtab') < at('replayggbox') && at('replayggbox') < at('slidetab') && at('slidetab') < at('replayslidebox'), 'G chart tab, G chart box, sideways tab, sideways box');
});

test('drive round 123: the page has no Collision boxes checkbox (#boxes) and the view no showBoxes, boxSegs or box colour; the data stays for the brake lights', () => {
  const v3 = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  assert.ok(!src.includes("id: 'boxes'") && !src.includes('#boxes') && !srcShown.includes('Collision boxes'), 'no checkbox, no label');
  assert.ok(!src.includes('showBoxes') && !v3.includes('showBoxes'), 'no flag');
  assert.ok(!v3.includes('boxSegs') && !/\bbox: col\(/.test(v3) && !v3.includes("kind === 'box'"), 'no drawing of the boxes');
  // task 5: the car is prepared in given.js (prepareCar), which page.js useGame calls
  assert.ok(readFileSync(new URL('../js/setups/given.js', import.meta.url), 'utf8').includes('car.boxes = body.boxes;'), 'the boxes stay in the car, for the brake lights\' height');
  for (const f of ['es', 'ja']) assert.ok(!('Collision boxes' in JSON.parse(readFileSync(new URL(`../lang/${f}.json`, import.meta.url), 'utf8'))), f);
});

// ------------------------------------------------------------------ round 50: the list of the best slides

test('drive round 50: the score line ends with a button that opens and closes the list of the best slides', () => {
  const l = shown(body('layout'));
  const row = l.slice(l.indexOf("class: 'replayboxes'"), l.indexOf("class: 'viewctl viewopts'"));
  const box = row.slice(row.indexOf("id: 'replayslidebox'"));
  // the button after the number, inside the score line
  assert.match(box, /h\('div', \{ class: 'slidescore', id: 'slidescore' \}, \.\.\.withNodes\('Sideways score: \{0\}', h\('span', \{ id: 'slidescoreval' \}, '–'\)\),\s*h\('button', \{ type: 'button', class: 'ggsize', id: 'slidelistbtn', 'aria-controls': 'slidelist', 'aria-expanded': 'false',\s*'aria-label': 'List of the slides', title: 'List of the slides', onclick: \(\) => \{ const open = \$\('#slidelist'\)\.hidden; setSlideList\(open\); if \(open\) trackEvent\('setups-slide-list-open'\); \} \}, '▸'\)\),/);
  // the panel: in the box, after the score line, hidden at first
  assert.match(box, /h\('div', \{ class: 'slidelist', id: 'slidelist', hidden: true \}\)/);
  assert.ok(box.indexOf("id: 'slidescore'") < box.indexOf("id: 'slidelist'") && box.indexOf("id: 'slidelist'") < box.indexOf("id: 'slide-help'"));
  assert.ok(row.includes("id: 'slidelist'"), 'inside the row of boxes');
  // the key, closed when there is no value
  assert.ok(src.includes("const SLIDE_LIST_KEY = 'acr-setup-studio-slidelist';"));
  assert.match(l, /setSlideList\(localStorage\.getItem\(SLIDE_LIST_KEY\) === 'open', false\);/);
  assert.equal([...src.matchAll(/localStorage\.setItem\(SLIDE_LIST_KEY/g)].length, 1, 'stored in setSlideList only');
  // setSlideList run on stand-ins of the panel, the button and the storage: the two states
  const fn = new Function('document', 'localStorage', 'SLIDE_LIST_KEY', `${body('setSlideList')}\nreturn setSlideList;`);
  const list = { hidden: true }, attrs = {}, btn = { textContent: '▸', setAttribute: (k, v) => { attrs[k] = v; } }, kept = {};
  const doc = { getElementById: id => ({ slidelist: list, slidelistbtn: btn })[id] ?? null };
  const store = { setItem: (k, v) => { kept[k] = v; } };
  const set = fn(doc, store, 'acr-setup-studio-slidelist');
  set(true);
  assert.deepEqual([list.hidden, attrs['aria-expanded'], btn.textContent, kept['acr-setup-studio-slidelist']], [false, 'true', '◂', 'open']);
  set(false);
  assert.deepEqual([list.hidden, attrs['aria-expanded'], btn.textContent, kept['acr-setup-studio-slidelist']], [true, 'false', '▸', 'closed']);
  delete kept['acr-setup-studio-slidelist'];
  set(true, false);
  assert.deepEqual([list.hidden, attrs['aria-expanded'], btn.textContent], [false, 'true', '◂']);
  assert.ok(!('acr-setup-studio-slidelist' in kept), 'the stored choice is not written when the page starts');
  // no panel on the page: nothing happens
  assert.doesNotThrow(() => fn({ getElementById: () => null }, store, 'k')(true));
});

test('drive round 50: the rows are built from slides() once per run, not when a frame is drawn; the empty line', () => {
  assert.match(src, /import \{[^}]*\bslides\b[^}]*\} from '\.\/telemetry\.js'/);
  const f = shown(body('fillSlideList'));
  // round 52: every slide the run has (slides(..., Infinity)), headed Slides
  assert.match(f, /const best = slides\(cols, Infinity\);/);
  assert.match(f, /h\('div', \{ class: 'slidelisthead' \}, 'Slides'\)/);
  assert.ok(!src.includes("'Best slides'"), 'the old heading and button text are gone');
  assert.match(f, /h\('button', \{ type: 'button', class: 'sliderow', title: 'Jump to the start of this slide', onclick: \(\) => \{ trackEvent\('setups-slide-jump'\); jumpToSlide\(cols\.t\[s\.from\]\); \} \}/);
  // task 48: the time is the stage clock's at the slide's first record, else the time from the run's start
  assert.match(f, /slideRowTexts\(k, times \? times\[s\.from\] : cols\.t\[s\.from\] - cols\.t\[0\], s\.score\)/);
  assert.match(f, /h\('span', \{ class: 'place' \}, place\), h\('span', \{\}, start\), h\('span', \{ class: 'score' \}, score\)/);
  assert.match(f, /best\.length \?[^]*: \[h\('div', \{ class: 'slidenone' \}, 'No slides in this stage\.'\)\]/);
  assert.match(f, /list\.replaceChildren\(/);
  // once per loaded run: when the run is taken on, and nowhere else
  assert.match(body('useReplay'), /fillSlideList\(cols\);/);
  assert.equal([...src.matchAll(/fillSlideList\(/g)].length, 2, 'its definition and useReplay');
  assert.equal([...src.matchAll(/\bslides\(/g)].length, 2, 'slides() is called in fillSlideList and, round 51, in drawTimeline (telemetry caches the list per run)');
  for (const name of ['drawSlide', 'drawMoment', 'slideState', 'markSlide']) assert.ok(!body(name).includes('slides('), name);
  // the texts of a row, run: the place, the start as m:ss like the replay bar's clock, the score rounded
  // (round 148: clockText from telemetry.js)
  const texts = new Function('clockText', `${src.slice(src.indexOf('const slideRowTexts'), src.indexOf('\n', src.indexOf('const slideRowTexts')))}\nreturn slideRowTexts;`)(T.clockText);
  assert.deepEqual(texts(0, 0, 35.4), ['1', '0:00', '35']);
  assert.deepEqual(texts(6, 75.4, 20.5), ['7', '1:15', '21']);
  assert.deepEqual(texts(2, 600.2, 3.49), ['3', '10:00', '3']);
  assert.deepEqual(texts(1, 59.9, 12), ['2', '0:59', '12'], 'the seconds as the replay clock shows them, not rounded up');
  // task 48: no stage time at the slide's first record: a dash
  assert.deepEqual(texts(3, Number.NaN, 8), ['4', '–', '8']);
});

test('task 48: a slide row shows the stage time at the slide\'s first record, the one the stage clock shows after a click on it', () => {
  // run on stand-ins: the recording starts at t 100, the stage clock at 0:40.5 at the first record
  const run = stage => {
    const rows = [], jumps = [];
    const list = { replaceChildren: (...kids) => rows.push(...kids) };
    const h = (tag, attrs, ...kids) => ({ tag, attrs, kids });
    const fill = pageFunction('S', 'h', 'slides', 'document', 'clockText', 'trackEvent', 'jumpToSlide', 'cols',
      `${src.slice(src.indexOf('const slideRowTexts'), src.indexOf('\n', src.indexOf('const slideRowTexts')))}\n${body('fillSlideList')}\nfillSlideList(cols);`);
    const cols = { n: 5, t: [100, 101, 102, 103, 104] };
    const best = [{ from: 3, score: 20 }, { from: 1, score: 12 }];
    fill({ replay: { cols, stage } }, h, () => best, { getElementById: () => list }, T.clockText, () => {}, t => jumps.push(t), cols);
    const sliderows = rows.filter(r => r.attrs?.class === 'sliderow');
    for (const r of sliderows) r.attrs.onclick();
    return { texts: sliderows.map(r => r.kids.map(k => k.kids[0])), jumps };
  };
  const times = Float64Array.from([40.5, 41.5, 42.5, 43.5, 44.5]);
  const a = run({ times, result: null });
  assert.deepEqual(a.texts, [['1', '0:43', '20'], ['2', '0:41', '12']], 'the stage time, not the time from the recording\'s start');
  assert.deepEqual(a.jumps, [103, 101], 'a click still goes to the slide\'s first record');
  // the player's clock at that record shows the same minutes and seconds
  const stageClock = pageFunction('clockText', `${body('stageClockText')}\nreturn stageClockText;`)(T.clockText);
  assert.equal(stageClock({ times, result: null }, 3).now.slice(0, -4), a.texts[0][1]);
  // no stage clock in the run: the time from the recording's start, as before
  assert.deepEqual(run({ times: null, result: null }).texts, [['1', '0:03', '20'], ['2', '0:01', '12']]);
  // a stage clock, but no stage time at a slide's first record: a dash; the row still jumps
  const gap = run({ times: Float64Array.from([Number.NaN, Number.NaN, 2, 3, 4]), result: null });
  assert.deepEqual(gap.texts, [['1', '0:03', '20'], ['2', '–', '12']]);
  assert.deepEqual(gap.jumps, [103, 101]);
});

test('drive round 50: a click on a row sets the replay time to the slide\'s start as a click on the map\'s line does', () => {
  const j = body('jumpToSlide');
  assert.match(j, /R\.time = Math\.max\(R\.cols\.t\[0\], Math\.min\(R\.cols\.t\[R\.cols\.n - 1\], t\)\);\s*RP\.dirty = true;\s*updateReplayControls\(\);/);
  assert.match(body('mapPointerDown'), /R\.time = Math\.max\(R\.cols\.t\[0\], Math\.min\(R\.cols\.t\[R\.cols\.n - 1\], RP\.mapSnap\.time\)\);\s*RP\.dirty = true;\s*updateReplayControls\(\);/);
  assert.doesNotMatch(j, /playing/, 'playing or paused stays');
  // run on stand-ins
  let updates = 0;
  const S = { replay: { cols: { t: [10, 20, 30], n: 3 }, time: 10, playing: true } }, RP = { dirty: false };
  const jump = new Function('S', 'RP', 'updateReplayControls', `${j}\nreturn jumpToSlide;`)(S, RP, () => updates++);
  jump(25);
  assert.deepEqual([S.replay.time, RP.dirty, updates, S.replay.playing], [25, true, 1, true]);
  jump(5);
  assert.equal(S.replay.time, 10, 'not before the run');
  jump(99);
  assert.equal(S.replay.time, 30, 'not after it');
  S.replay = null;
  assert.doesNotThrow(() => jump(15), 'no run: nothing');
});

test('drive round 50: the css: the button at the right end of the 22 px score line, the panel right of the box, bottom-aligned, no taller, scrolling', () => {
  // the button looks like the size button and sits at the right end of the score line, out of its flow
  assert.match(css, /\.ggbar \.ggsize,\.slidescore \.ggsize\{font:12px -apple-system,"Segoe UI",var\(--wide-fonts\),sans-serif;color:var\(--muted-text\)/);
  assert.match(css, /\.ggbar \.ggsize:hover,\.slidescore \.ggsize:hover\{color:var\(--accent-text\);border-color:var\(--accent-edge\)\}/);
  assert.match(css, /\.ggbar \.ggsize:focus-visible,\.slidescore \.ggsize:focus-visible\{outline:2px solid var\(--accent\)/);
  assert.match(css, /\.slidescore\{box-sizing:border-box;height:22px;[^}]*position:relative\}/);
  assert.match(css, /#slidelistbtn\{position:absolute;right:4px;top:2px;height:17px;line-height:15px\}/);
  // the panel
  const p = /\n\.slidelist\{([^}]*)\}/.exec(css);
  assert.ok(p, 'the panel has a rule');
  for (const d of ['position:absolute', 'z-index:4', 'left:calc(100% + 5px)', 'bottom:-1px', 'width:132px', 'max-height:calc(100% + 2px)',
    'overflow-y:auto', 'box-sizing:border-box', 'background:var(--surface)', 'border:1px solid var(--line)', 'border-radius:2px', 'pointer-events:auto']) {
    assert.ok(p[1].includes(d), d);
  }
  assert.ok(Number(/z-index:(\d+)/.exec(p[1])[1]) < Number(/\.boxhelp\{[^}]*z-index:(\d+)/.exec(css)[1]), 'under the help panels');
  assert.match(css, /\.slidelist\[hidden\]\{display:none\}/);
  assert.match(css, /\.slidelisthead\{[^}]*font-size:11\.5px[^}]*color:var\(--muted-text\)/);
  // the rows: as wide as the panel, tabular figures, the place muted, the score at the right end, hover and focus visible
  assert.match(css, /\.sliderow\{[^}]*display:flex[^}]*width:100%[^}]*font-variant-numeric:tabular-nums/);
  assert.match(css, /\.sliderow \.place\{[^}]*color:var\(--muted-text\)/);
  assert.match(css, /\.sliderow \.score\{margin-left:auto\}/);
  assert.match(css, /\.sliderow:hover\{color:var\(--accent-text\);background:var\(--accent-wash\)\}/);
  assert.match(css, /\.sliderow:focus-visible\{outline:2px solid var\(--accent\)/);
  assert.match(css, /\.slidenone\{[^}]*color:var\(--muted-text\)/);
});

test('drive round 51: the timeline marks the best slides in the colour of the map band while Slides on the map is ticked', () => {
  const t = body('drawTimeline');
  // the gate: the map's checkbox, then the same list as the map
  assert.match(t, /getElementById\('mapslides'\)\?\.checked/);
  assert.match(t, /slides\(R\.cols\)/);
  const at = t.indexOf("getElementById('mapslides')");
  const grey = t.indexOf("ctx.fillStyle = col('--muted');");
  assert.ok(at > 0 && grey > at, 'drawn before the grey shape');
  assert.ok(at > t.indexOf('const band = H - 14'), 'after the band is known');
  const b = t.slice(at, grey);
  // the colour: the map band's variable, read like the others
  assert.match(b, /ctx\.fillStyle = col\('--slide'\)/);
  // across: the times of the first and last record through the own span, at least 3 px (slideBlock)
  assert.match(b, /slideBlock\(T\[s\.from\], T\[s\.to\], from, to, W\)/);
  assert.match(b, /if \(!blk\) continue;/);
  // strength: the map band's formula, the best being the first of the list, and back to 1 after
  assert.match(b, /globalAlpha = 0\.4 \+ 0\.55 \* \(s\.score \/ list\[0\]\.score\)/);
  assert.match(b, /globalAlpha = 1;/);
  assert.ok(b.lastIndexOf('globalAlpha = 1;') > b.indexOf('globalAlpha = 0.4'), 'reset after the blocks');
  // down: the whole main band, between the two rows of marks, above the strip
  assert.match(b, /ctx\.fillRect\(blk\.x, 7, blk\.w, band - strip\)/);
  // the grey shape, the marks, the time now and the strip are as before, after it
  const rest = t.slice(grey);
  assert.match(rest, /m\.kind === 'air' \? 0 : H - 5 - strip, Math\.max\(2, x\(m\.to\) - a\), 5\)/);
  assert.match(rest, /ctx\.fillRect\(Math\.round\(x\(R\.time\)\) - 1, 0, 2, H\)/);
  assert.match(src, /import \{[^}]*\bslideBlock\b[^}]*\} from '\.\/telemetry\.js'/);
});

test('drive round 51: ticking or unticking Slides draws the timeline again at once', () => {
  const l = shown(body('layout'));
  assert.match(l, /localStorage\.setItem\(MAPSLIDES_KEY, e\.target\.checked \? '1' : '0'\); drawMap\(\); drawTimeline\(\);/);
  // the Colours checkbox does not touch the timeline
  assert.match(l, /localStorage\.setItem\(MAPCOL_KEY, e\.target\.checked \? '1' : '0'\); drawMap\(\); \}/);
});

test('drive round 51: the help of the timeline has a line for the orange blocks, with an orange swatch, after the bump stop line (drive round 154: right after the line of the checkboxes)', () => {
  const b = shown(body('renderReplayBar'));
  const help = b.slice(b.indexOf("id: 'replay-help'"));
  const bump = "h('p', {}, h('span', { class: 'swatch bump' }), 'Along the bottom: a wheel is on its bump stop, with the setup selected here.'),";
  const slide = "h('p', {}, h('span', { class: 'swatch slide' }), 'Orange: the best slides of the stage, the same as on the map. The Slides checkbox on the map turns them on.'),";
  // drive round 154: the lines of the new marks and their checkboxes come between them; the slides line after those
  const off = "h('p', {}, 'The Bottoming out and Body hits checkboxes turn these marks off.'),";
  assert.ok(help.includes(off + '\n        ' + slide), 'directly after the line of the checkboxes');
  assert.ok(help.indexOf(bump) >= 0 && help.indexOf(bump) < help.indexOf(off), 'after the bump stop line');
  assert.match(css, /\.swatch\.slide\{[^}]*background:var\(--slide\)/);
});

// ------------------------------------------------------------------ round 84b: the top row's checkboxes; Heavy parts

test('drive round 84b and its follow-up 1 (round 89: in two rows; round 97: Angles ×10 gone): top right, 3D, Front, Side, Top, then Float, kN, Dampers off; each unchanged but Float\'s name and title; none left in the options row', () => {
  const l = shown(body('layout'));
  const top = l.slice(l.indexOf("h('div', { class: 'viewctl' }"), l.indexOf("class: 'replaymapbox'"));
  const row = top.slice(top.indexOf("h('div', { class: 'viewrow' }"));
  assert.deepEqual([...row.matchAll(/\}\), '([^']+)'\)/g)].map(m => m[1]), ['Float', 'kN', 'Dampers off', 'Spring only'], 'the checkboxes of the rows, Spring only in the row under them');
  // the four view buttons first, then (round 89: in the next row) Float
  assert.match(row, /^h\('div', \{ class: 'viewrow' \},\s*\.\.\.\['three', 'front', 'side', 'top'\]\.map\(v => h\('button', [^\n]*\n\s*\{ three: '3D', front: 'Front', side: 'Side', top: 'Top' \}\[v\]\)\)\),\s*(?:\/\/[^\n]*\s*)*h\('div', \{ class: 'viewrow' \},\s*h\('label', \{ class: 'exag', title: 'Keep the 3D view at the top of the window while the page scrolls' \},\s*h\('input', \{ type: 'checkbox', id: 'float',\s/);
  // each in a label.exag, its input, handler and ids as before (Float: its new name and title; Dampers off
  // still hidden at first), and Dampers off the last item of the row
  assert.match(row, /h\('div', \{ class: 'viewrow' \},\s*h\('label', \{ class: 'exag', title: 'Keep the 3D view at the top of the window while the page scrolls' \},\s*h\('input', \{ type: 'checkbox', id: 'float',\s*onchange: e => setFloat\(e\.target\.checked\) \}\), 'Float'\),\s*h\('label', \{ class: 'exag', title: 'Shows the forces in kilonewtons instead of kilograms\.' \},\s*h\('input', \{ type: 'checkbox', id: 'units', onchange: \(\) => \{ drawReadout\(\.\.\.lastReadout\); RP\.dirty = true; \} \}\), 'kN'\),\s*h\('label', \{ class: 'exag', id: 'dampbox', hidden: true, title: 'Leaves the dampers out, to see the springs alone\.' \},\s*h\('input', \{ type: 'checkbox', id: 'nodamp', onchange: e => \{\s*if \(SIM\.sim\) \{ SIM\.sim\.dampers = !e\.target\.checked; SIM\.dirty = true; \}\s*\} \}\), 'Dampers off'\)\),\s*\/\/ Spring only[^\n]*\s*h\('div', \{ class: 'viewrow' \},\s*h\('label', \{ class: 'exag', title: 'Shows the spring by itself in the details: its own force and its own stiffness, without the levers of the suspension\.' \},\s*h\('input', \{ type: 'checkbox', id: 'springonly', checked: localStorage\.getItem\(SPRINGONLY_KEY\) === 'shown',\s*onchange: e => setSpringOnly\(e\.target\.checked\) \}\), 'Spring only'\)\),\s*\/\/ the map of the line/);
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  for (const t of ["id: 'float'", "id: 'units'", "id: 'springonly'", "id: 'dampbox'", "id: 'nodamp'", "'Float'", "'kN'", "'Spring only'", "'Dampers off'"]) assert.ok(!opts.includes(t), `${t}: not in the options row`);
  for (const id of ['float', 'units', 'springonly', 'dampbox', 'nodamp']) assert.equal(src.split(`id: '${id}'`).length, 2, `one ${id}`);
  // what reads, shows and hides them finds them by their ids, as before
  assert.match(src, /SIM\.sim\.dampers = !\$\('#nodamp'\)\.checked;/);
  assert.match(src, /const inKN = \$\('#units'\)\?\.checked;/);
  assert.match(body('renderAll'), /for \(const id of \['#simspeedbox', '#weldbox', '#dampbox'\]\) \$\(id\)\.hidden = !!S\.replay;/);
  // drive round 113 (the owner's ask): Float unticked at first and the view not floating at start, on every car
  assert.match(l, /\n {2}setFloat\(false\);\n/, 'not floating at start');
  assert.ok(!/setFloat\(true\)/.test(src), 'nothing makes it float but the checkbox');
  assert.ok(!/id: 'float', checked/.test(src) && !/checked: [^,]+,\s*onchange: e => setFloat\(/.test(src), 'Float unticked at first');
  // the old name nowhere: not in js/, the README, the stylesheet or the tests
  const old = 'Float' + ' on top';
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(!readme.includes(old) && !css.includes(old), 'README.md, app.css');
  for (const dir of ['../js/', './']) {
    for (const f of readdirSync(new URL(dir, import.meta.url), { recursive: true }).filter(f => f.endsWith('.js'))) {
      assert.ok(!readFileSync(new URL(dir + f.replaceAll('\\', '/'), import.meta.url), 'utf8').includes(old), `${dir}${f}`);
    }
  }
});

test('drive round 84b (round 129: after Floor; its fix 1: after Crew): Heavy parts directly after Crew, its title, ticked only when kept shown (round 98 fix 1: off at first), the view redrawn at once, no tracking', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  // follow-up 1: Dampers off moved to the top row, so the label is followed by the view's help (the slice ends at its id)
  const label = opts.slice(opts.indexOf("'Crew'),"), opts.indexOf("id: 'simhelp'"));
  assert.match(label, /^'Crew'\),\s*(?:\/\/[^\n]*\s*)*h\('label', \{ class: 'exag', title: 'The engine, the gearbox and the fuel tank' \},\s*h\('input', \{ type: 'checkbox', id: 'parts', checked: localStorage\.getItem\(PARTS_KEY\) === 'shown',\s*onchange: e => \{\s*localStorage\.setItem\(PARTS_KEY, e\.target\.checked \? 'shown' : 'hidden'\);\s*view\.showParts = e\.target\.checked;\s*view\.draw\(\);\s*\} \}\), 'Heavy parts'\),\s*(?:\/\/[^\n]*\s*)*h\('div', \{ class: 'simhelp', $/, 'directly after Crew, the last checkbox of the row');
  assert.doesNotMatch(label, /trackEvent/, 'no tracking event');
  assert.ok(src.includes("const PARTS_KEY = 'acr-setup-studio-parts';"));
  assert.equal([...src.matchAll(/localStorage\.setItem\(PARTS_KEY/g)].length, 1);
  assert.equal([...src.matchAll(/localStorage\.getItem\(PARTS_KEY\)/g)].length, 1, 'read once, by the checkbox');
  assert.equal(src.split("id: 'parts'").length, 2, 'one Heavy parts');
  // round 98 fix 1: nothing kept is off; a choice made by hand ('shown' or 'hidden') is kept
  const checked = src.match(/id: 'parts', checked: ([^,]+),/)[1];
  const tick = v => new Function('localStorage', 'PARTS_KEY', `return ${checked};`)({ getItem: k => (k === 'acr-setup-studio-parts' ? v : 'x') }, 'acr-setup-studio-parts');
  assert.deepEqual([null, 'shown', 'hidden', 'yes'].map(tick), [false, true, false, false]);
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes('**Heavy parts** (off at first, the choice kept)'));
  // the view starts in the stored state: as soon as it is made, from the checkbox
  assert.match(l, /\n {2}view = new View3D\(\$\('#view'\)\);\n {2}view\.showParts = \$\('#parts'\)\.checked;/);
});

test('drive round 129 (fix 1): Floor between Tyres and Crew, shown at rest and with a run loaded, ticked unless kept hidden (nothing kept: ticked), kept as Heavy parts keeps its own, the view at rest drawn again (renderView: fix 1, without the floor\'s contact) and redrawn at once without its floor, no tracking', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  const label = opts.slice(opts.indexOf("'Tyres'),"), opts.indexOf("'Crew'),"));
  assert.match(label, /^'Tyres'\),\s*(?:\/\/[^\n]*\s*)*h\('label', \{ class: 'exag',\s*title: 'Shows or hides the floor under the car\. Unticked, the floor does not stop the car when you press it down\.' \},\s*h\('input', \{ type: 'checkbox', id: 'floorbox', checked: localStorage\.getItem\(FLOOR_KEY\) !== 'hidden',\s*onchange: e => \{\s*localStorage\.setItem\(FLOOR_KEY, e\.target\.checked \? 'shown' : 'hidden'\);\s*view\.showFloor = e\.target\.checked;\s*renderView\(\);\s*view\.draw\(\);\s*\} \}\), 'Floor'\),\s*(?:\/\/[^\n]*\s*)*h\('label', \{ class: 'exag', title: 'Shows or hides the driver and the co-driver\. Their weight stays in every number\.' \},\s*h\('input', \{ type: 'checkbox', id: 'crewbox', checked: [^\n]*\n(?:[^\n]*\n){4}\s*\} \}\), $/, 'between Tyres and Crew');
  // no id and no hidden on its label: shown at rest and with a run loaded, as Tyres and Heavy parts
  assert.doesNotMatch(label.slice(label.indexOf("'Tyres'),") + 9), /hidden: true|id: '\w+wrap'/);
  assert.doesNotMatch(label, /trackEvent/, 'no tracking event');
  assert.ok(src.includes("const FLOOR_KEY = 'acr-setup-studio-floor';"));
  assert.equal([...src.matchAll(/localStorage\.setItem\(FLOOR_KEY/g)].length, 1);
  assert.equal([...src.matchAll(/localStorage\.getItem\(FLOOR_KEY\)/g)].length, 1, 'read once, by the checkbox');
  assert.equal(src.split("id: 'floorbox'").length, 2, 'one Floor');
  // nothing kept or 'shown': ticked; 'hidden': not
  const checked = src.match(/id: 'floorbox', checked: ([^,]+),/)[1];
  const tick = v => new Function('localStorage', 'FLOOR_KEY', `return ${checked};`)({ getItem: k => (k === 'acr-setup-studio-floor' ? v : 'x') }, 'acr-setup-studio-floor');
  assert.deepEqual([null, 'shown', 'hidden'].map(tick), [true, true, false]);
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes('**Floor** (on at first, the choice kept)'));
  // the view starts in the stored state: as soon as it is made, from the checkbox, after Heavy parts'
  assert.match(l, /\n {2}view\.showParts = \$\('#parts'\)\.checked;[^\n]*\n {2}view\.showFloor = \$\('#floorbox'\)\.checked;/);
});

test('drive round 129 fix 1: Crew between Floor and Heavy parts, shown whenever Heavy parts is, ticked unless kept hidden (nothing kept: ticked), kept, the view redrawn at once without the driver and co-driver, no tracking', () => {
  const l = shown(body('layout'));
  const opts = l.slice(l.indexOf("class: 'viewctl viewopts'"), l.indexOf("id: 'viewempty'"));
  const label = opts.slice(opts.indexOf("'Floor'),"), opts.indexOf("'Heavy parts'),"));
  assert.match(label, /^'Floor'\),\s*(?:\/\/[^\n]*\s*)*h\('label', \{ class: 'exag', title: 'Shows or hides the driver and the co-driver\. Their weight stays in every number\.' \},\s*h\('input', \{ type: 'checkbox', id: 'crewbox', checked: localStorage\.getItem\(CREW_KEY\) !== 'hidden',\s*onchange: e => \{\s*localStorage\.setItem\(CREW_KEY, e\.target\.checked \? 'shown' : 'hidden'\);\s*view\.showCrew = e\.target\.checked;\s*view\.draw\(\);\s*\} \}\), 'Crew'\),\s*(?:\/\/[^\n]*\s*)*h\('label', \{ class: 'exag', title: 'The engine, the gearbox and the fuel tank' \},\s*h\('input', \{ type: 'checkbox', id: 'parts', checked: [^\n]*\n(?:[^\n]*\n){4}\s*\} \}\), $/, 'between Floor and Heavy parts');
  // no id and no hidden on its label: shown whenever Heavy parts is (neither is ever hidden)
  assert.doesNotMatch(label.slice(label.indexOf("'Floor'),") + 9), /hidden: true|id: '\w+wrap'/);
  assert.doesNotMatch(label, /trackEvent/, 'no tracking event');
  assert.ok(src.includes("const CREW_KEY = 'acr-setup-studio-crew';"));
  assert.equal([...src.matchAll(/localStorage\.setItem\(CREW_KEY/g)].length, 1);
  assert.equal([...src.matchAll(/localStorage\.getItem\(CREW_KEY\)/g)].length, 1, 'read once, by the checkbox');
  assert.equal(src.split("id: 'crewbox'").length, 2, 'one Crew');
  const checked = src.match(/id: 'crewbox', checked: ([^,]+),/)[1];
  const tick = v => new Function('localStorage', 'CREW_KEY', `return ${checked};`)({ getItem: k => (k === 'acr-setup-studio-crew' ? v : 'x') }, 'acr-setup-studio-crew');
  assert.deepEqual([null, 'shown', 'hidden'].map(tick), [true, true, false]);
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes('**Crew** (on at first, the choice kept)'));
  // the view starts in the stored state, after the Floor's
  assert.match(l, /\n {2}view\.showFloor = \$\('#floorbox'\)\.checked;[^\n]*\n {2}view\.showCrew = \$\('#crewbox'\)\.checked;/);
});

// Follow-up 2: `.viewctl .exag{display:flex}` is an author rule, so it beats the browser's own
// [hidden]{display:none}; a label of the view's rows that the page hides through `hidden` needs its own rule.
test('drive round 84b follow-up 2: every label of the 3D view\'s rows hidden through `hidden` has a [hidden]{display:none} rule that beats .viewctl .exag{display:flex}', () => {
  const l = shown(body('layout'));
  const ctl = l.slice(l.indexOf("h('div', { class: 'viewctl' }"), l.indexOf("id: 'viewempty'"));
  // the labels of both rows that start hidden, with their classes (taken from the page, not listed by hand)
  const hidden = [...ctl.matchAll(/h\('label', \{ class: '([^']*)', id: '([^']+)', hidden: true/g)].map(m => ({ id: m[2], classes: m[1].split(' ') }));
  assert.deepEqual(hidden.map(h => h.id).sort(), ['arrowswrap', 'dampbox', 'ridewrap', 'roadwrap', 'simspeedbox', 'weldbox']); // round 102: no pedalwrap; round 117: arrowswrap; drive round 151: ridewrap
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m, at) => ({ sels: m[1].split(',').map(s => s.trim()), decl: m[2], at }));
  // specificity [ids, classes + attributes]; no element selectors in these rules
  const spec = sel => [(sel.match(/#[\w-]+/g) || []).length, (sel.match(/\.[\w-]+/g) || []).length + (sel.match(/\[[^\]]*\]/g) || []).length];
  const flex = rules.find(r => r.sels.includes('.viewctl .exag') && /display:flex/.test(r.decl));
  assert.ok(flex, 'the rule that shows the labels');
  const beats = (s, at) => { const [a, b] = spec(s), [fa, fb] = spec('.viewctl .exag'); return a > fa || (a === fa && (b > fb || (b === fb && at > flex.at))); };
  for (const { id, classes } of hidden) {
    const hits = rules.filter(r => /(^|;)\s*display:none\s*(;|$)/.test(r.decl)).flatMap(r => r.sels.map(s => ({ s, at: r.at })))
      .filter(({ s }) => s.startsWith('.viewctl ') && s.endsWith('[hidden]'))
      .filter(({ s }) => { const last = s.slice('.viewctl '.length, -'[hidden]'.length); return last === `#${id}` || classes.some(c => last === `.${c}`); })
      .filter(({ s, at }) => beats(s, at));
    assert.ok(hits.length > 0, `#${id}: no [hidden]{display:none} rule that beats .viewctl .exag`);
  }
  assert.match(css, /\.viewctl #dampbox\[hidden\]\{display:none\}/);
});

// ------------------------------------------------------------------ round 52: the pedals (round 102: the panel's, on every car)

test('drive round 52 (round 102): no Pedals checkbox: the pedals are the panel\'s on every car, shown while a run is loaded', () => {
  const l = shown(body('layout'));
  assert.ok(!/pedalwrap|pedalbox/.test(l), 'no label and no checkbox');
  assert.ok(!src.includes('PEDAL_KEY') && !src.includes('acr-setup-studio-pedals'), 'its key neither read nor written');
  assert.ok(!body('renderAll').includes('pedalwrap'));
  assert.ok(!css.includes('pedalwrap'));
  assert.ok(!src.includes("'The brake and throttle pedals as two bars next to the car, while a run is played'"), 'nor its title');
});

test('drive round 52 (round 102): the moment drawn gives the panel the pedals of the record shown, and the 3D view none', () => {
  const d = body('drawMoment');
  assert.match(d, /snap\.pedals = \{ gas: R\.cols\.gas\[mo\.index\], brake: R\.cols\.brake\[mo\.index\] \};/);
  const set = d.slice(d.indexOf('view.set('), d.indexOf(');', d.indexOf('view.set(')));
  assert.ok(set.length > 0 && !set.includes('pedals'), 'the view is given no pedals');
  // the same record as the readout's gear, speed and revs
  assert.match(d, /gearText\(R\.cols\.gear\[mo\.index\]\)/);
  assert.match(d, /R\.cols\.speedKmh\[mo\.index\]/);
  assert.ok(d.indexOf('snap.pedals') < d.indexOf('drawReadout('));
  // drawReadout hands them on (updatePedals shows them only with a run: setupsPageText.test.js, round 107 fix 1)
  assert.match(body('drawReadout'), /const pedals = snap\?\.pedals \?\? null;/);
  assert.match(body('drawReadout'), /updatePedals\(parts, pedals\);/);
});

test('drive round 52 (round 102): the 3D view\'s help has no pedals paragraph (the panel\'s help has their line); --throttle beside every --brake', () => {
  const sh = shown(body('showHelp'));
  // drive round 154: with the two new colours and the checkboxes
  const ground = "h('p', {}, 'A track is blue where its wheel is in the air, and red where the wheel is on its bump stop. A track is pink where the bump stop of its wheel is fully pressed in. Both tracks are yellow where the body of the car hits something. The timeline marks the same places. The checkboxes under the timeline show or hide these colours.'),";
  // drive round 157: the paragraph of a click on a track between them
  assert.ok(sh.includes(ground + "\n      h('p', {}, 'Click a track to jump to that place. A dot on the track shows the place.'),\n      h('p', {}, 'Violet arrow:"), 'the ground lines paragraph, the click on a track, then the g arrow\'s');
  assert.ok(!srcShown.includes('The two bars next to the car are the pedals'));
  assert.ok(srcShown.includes("'A full bar is a pedal pressed all the way.'") || src.includes("tr('A full bar is a pedal pressed all the way.')"), 'the panel\'s sentence stays');
  // the colour: in every block that sets --brake, green, light and dark
  const brake = [...css.matchAll(/--brake:#[0-9A-Fa-f]{6};/g)].length;
  assert.ok(brake >= 3);
  assert.equal([...css.matchAll(/--throttle:#[0-9A-Fa-f]{6};/g)].length, brake);
  for (const block of css.split('}')) if (block.includes('--brake:#')) assert.ok(block.includes('--throttle:#'), block.slice(0, 60));
  assert.equal([...css.matchAll(/--throttle:#2E9E55;/g)].length, 1, 'light');
  assert.equal([...css.matchAll(/--throttle:#3CCF6E;/g)].length, 2, 'dark, twice');
  assert.match(css.slice(0, css.indexOf('@media')), /--throttle:#2E9E55;/);
});

test('drive round 52: the README names the two pedal bars (round 102: in the panel, no checkbox)', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('In the panel of values, two bars in the bottom right corner of the main panel show the pedals: red the brake, green the throttle, and a full bar is a pedal pressed all the way.'));
  assert.ok(!readme.includes('**Pedals**') && !readme.includes('Two bars to the right of the car'));
});

// ------------------------------------------------------------------ round 52: the sideways chart's edge

test('drive round 52: the sideways chart takes its edge with the aspect of the size drawn, again when the size changes', () => {
  // the aspect: the fan's height over the half width the picture offers, as slideXY places a moment
  const line = src.slice(src.indexOf('const slideAspect'), src.indexOf('\n', src.indexOf('const slideAspect')));
  assert.match(line, /^const slideAspect = \(W, H\) => \(H - 14 - 8\) \/ \(W \/ 2 - 2\);$/);
  const aspect = new Function(`${line}\nreturn slideAspect;`)();
  assert.equal(aspect(150, 128), 106 / 73, 'small: 106 px up, 73 px to each side');
  assert.equal(aspect(300, 278), 256 / 148, 'big: 256 px up, 148 px to each side');
  const xy = src.slice(src.indexOf('const slideXY'), src.indexOf('\n};\n', src.indexOf('const slideXY')));
  assert.match(xy, /cx = W \/ 2, cy = H - 14, k = \(cy - 8\) \/ edge/, 'the same cy and k as slideXY');
  assert.match(xy, /Math\.min\(W - 2, /, 'the clamp stays as a guard');
  // drawSlide: when the size drawn is not the one the edge was worked out for, the edge is worked out again
  // and both layers are drawn again with it; before the layers, the rings and the moment use it
  const g = body('drawSlide');
  assert.match(g, /if \(sl\.W !== W \|\| sl\.H !== H\) \{\s*sl\.edge = slideScale\(pts, slideAspect\(W, H\)\);\s*sl\.stale = sl\.cloudStale = true;\s*\}/);
  const at = g.indexOf('sl.edge = slideScale(');
  assert.ok(at > g.indexOf('const W = ') || at > g.indexOf('W = c.clientWidth'), 'with the size as drawn');
  assert.ok(at < g.indexOf("layer('cloud'") && at < g.indexOf("layer('off'"), 'before the layers are rebuilt');
  assert.ok(at < g.indexOf('const { edge } = sl;'), 'the edge is read after it is worked out');
  assert.ok(g.indexOf('const { edge } = sl;') < g.indexOf('const layer = '), 'the layers use it');
  assert.ok(at < g.indexOf('sl.W = W; sl.H = H;'), 'the size is kept after');
  // once per size, not at every frame: the only call of slideScale in the page
  assert.equal([...src.matchAll(/slideScale\(/g)].length, 1);
  // the size button and a resize reach drawSlide with the new size
  assert.match(body('setSlideSize'), /drawSlide\(\);/);
});

// ------------------------------------------------------------------ round 52: the list shows every slide

test('drive round 52: the list holds every ranked slide, the map and the timeline keep their 7', () => {
  assert.match(body('fillSlideList'), /slides\(cols, Infinity\)/);
  // the timeline and the map: the default of slides (7)
  assert.match(body('drawTimeline'), /const list = slides\(R\.cols\);/);
  const tel = readFileSync(new URL('../js/setups/telemetry.js', import.meta.url), 'utf8');
  const map = tel.slice(tel.indexOf('export function mapSlides('), tel.indexOf('\n}\n', tel.indexOf('export function mapSlides(')));
  assert.match(map, /list = slides\(cols\);/);
  assert.match(tel, /export function slides\(cols, most = 7\)/);
  // the help says so; the old line is gone
  assert.ok(srcShown.includes("h('p', {}, 'The arrow next to the score opens the list of all the slides of the stage, the best first. Click a slide to jump to its start.')"));
  assert.ok(!srcShown.includes('7 at most. Click a slide'), 'round 88 fix 1: read as it shows, its sentences joined');
  // the row's title and the empty line stay
  assert.ok(srcShown.includes("title: 'Jump to the start of this slide'") && srcShown.includes("'No slides in this stage.'"));
});

test('drive round 52: the list scrolls under a sticky, opaque heading; the place is a right-aligned column three digits wide', () => {
  const p = /\n\.slidelist\{([^}]*)\}/.exec(css);
  assert.ok(p[1].includes('overflow-y:auto') && p[1].includes('max-height:calc(100% + 2px)'), 'its largest height, scrolling');
  const head = /\n\.slidelisthead\{([^}]*)\}/.exec(css);
  assert.ok(head, 'the heading has a rule');
  for (const d of ['position:sticky', 'top:0', 'z-index:1', 'background:linear-gradient(var(--surface),var(--surface)),var(--bg)']) assert.ok(head[1].includes(d), d);
  // the rows do not make a stacking context of their own above it
  assert.doesNotMatch(/\n\.sliderow\{([^}]*)\}/.exec(css)[1], /z-index|position/);
  const place = /\n\.sliderow \.place\{([^}]*)\}/.exec(css);
  for (const d of ['flex:0 0 3ch', 'text-align:right', 'color:var(--muted-text)']) assert.ok(place[1].includes(d), d);
  assert.doesNotMatch(place[1], /min-width/);
});

// ------------------------------------------------------------------ round 58: three more counted events

test('drive round 58: a run put on the page from a file sends setups-replay-open-file, once, right after keepReplay()', () => {
  // task 8 (S3): in openRunBytes, the path of a picked file and of one from the app's runs folder
  const f = body('openRunBytes');
  assert.equal([...src.matchAll(/'setups-replay-open-file'/g)].length, 1);
  assert.equal([...f.matchAll(/trackEvent\(/g)].length, 1);
  const keep = f.indexOf('keepReplay();');
  const ev = f.indexOf("trackEvent('setups-replay-open-file');");
  assert.ok(keep > 0 && ev > keep, 'after keepReplay()');
  assert.match(f.slice(keep, ev), /^keepReplay\(\);\s*$/, 'directly after it');
  // not before a file is known, not before the other-car return, not in the catch
  assert.ok(body('openRunFile').indexOf('if (!file) return;') < body('openRunFile').indexOf('openRunBytes('), 'a file was picked');
  assert.doesNotMatch(body('openRunFile'), /trackEvent/);
  assert.ok(ev > f.indexOf('another car'), 'after the other-car return');
  assert.ok(ev > f.indexOf('useReplay('), 'after the run is on the page');
  assert.ok(ev < f.indexOf('} catch (e) {'), 'not in the catch');
});

test('drive round 163: openDemoRun sends setups-demo-click, setups-demo-open, setups-demo-open-<id> and setups-demo-error, each at its place', () => {
  const f = body('openDemoRun');
  for (const name of ["'setups-demo-click'", "'setups-demo-open'", "'setups-demo-open-'", "'setups-demo-error'"]) {
    assert.equal([...src.matchAll(new RegExp(name, 'g'))].length, 1, `${name} once in the source`);
  }
  assert.equal([...f.matchAll(/trackEvent\(/g)].length, 4, 'no other event in the function');
  // the click: right after the first guard
  assert.match(f, /if \(!S\.game\?\.replay \|\| S\.replay\) return;\n\s*trackEvent\('setups-demo-click'\);\n/);
  // the run is on the page: right after keepReplay(), then the demo's own event, the line after
  assert.match(f, /keepReplay\(\);\n\s*trackEvent\('setups-demo-open'\);\n\s*trackEvent\('setups-demo-open-' \+ d\.id\);\n\s*\} catch \(e\) \{/);
  // the failure: in the catch, after the newer-load return, on the path of the error text
  const c = f.slice(f.indexOf('} catch (e) {'), f.indexOf('} finally {'));
  const newer = c.indexOf('if (run !== replayRun) return;'), ev = c.indexOf("trackEvent('setups-demo-error');"), text = c.indexOf("tr('The demo run could not be loaded.')");
  assert.ok(newer >= 0 && ev > newer, 'never for a load that a newer action ended');
  assert.ok(text > 0 && Math.abs(ev - text) < 120, 'on the path that shows the error text');
  // openRunBytes (task 8: the path openRunFile's files take) still sends exactly one event
  assert.equal([...body('openRunBytes').matchAll(/trackEvent\(/g)].length, 1);
});

test('drive round 58: the click that opens the slide list sends setups-slide-list-open, a click that closes it does not, the page itself does not', () => {
  assert.equal([...src.matchAll(/'setups-slide-list-open'/g)].length, 1);
  const l = shown(body('layout'));
  assert.match(l, /id: 'slidelistbtn'[^]*?onclick: \(\) => \{ const open = \$\('#slidelist'\)\.hidden; setSlideList\(open\); if \(open\) trackEvent\('setups-slide-list-open'\); \} \}, '▸'\)\),/);
  // setSlideList is also what the page calls from the kept choice: it sends nothing
  assert.doesNotMatch(body('setSlideList'), /trackEvent/);
  assert.match(l, /setSlideList\(localStorage\.getItem\(SLIDE_LIST_KEY\) === 'open', false\);/);
});

test('drive round 58: a click on a row of the slide list sends setups-slide-jump, jumpToSlide itself does not', () => {
  assert.equal([...src.matchAll(/'setups-slide-jump'/g)].length, 1);
  assert.match(shown(body('fillSlideList')), /class: 'sliderow', title: 'Jump to the start of this slide', onclick: \(\) => \{ trackEvent\('setups-slide-jump'\); jumpToSlide\(cols\.t\[s\.from\]\); \} \}/);
  assert.doesNotMatch(body('jumpToSlide'), /trackEvent/);
});

// ------------------------------------------------------------------ round 59: three more counted events (a box ticked)

test('drive round 59, round 60: opening the G chart or the sideways chart from its tab, or ticking the map\'s Slides, sends one event each, only from that control', () => {
  const l = shown(body('layout'));
  const cases = [
    // round 60: from the tab's click only; not the strip that collapses the box, not setChartOpen, not the kept choice
    // round 104: the tab's numbers follow the name
    ['setups-gchart-on', "id: 'ggtab'", /onclick: \(\) => \{ setChartOpen\('gg', true\); trackEvent\('setups-gchart-on'\); \} \},\s*h\('span', \{ class: 'sign' \}, '▸'\), ' G chart',/],
    ['setups-sideways-chart-on', "id: 'slidetab'", /onclick: \(\) => \{ setChartOpen\('slide', true\); trackEvent\('setups-sideways-chart-on'\); \} \},\s*h\('span', \{ class: 'sign' \}, '▸'\), ' Sideways chart'\)/],
    ['setups-map-slides-on', "id: 'mapslides'", /localStorage\.setItem\(MAPSLIDES_KEY, e\.target\.checked \? '1' : '0'\); drawMap\(\); drawTimeline\(\); if \(e\.target\.checked\) trackEvent\('setups-map-slides-on'\); \} \}\), 'Slides'\)/],
  ];
  for (const [name, id, rule] of cases) {
    assert.equal([...src.matchAll(new RegExp(`'${name}'`, 'g'))].length, 1, `${name} is in the page once`);
    const at = l.indexOf(id);
    assert.ok(at > 0, id);
    assert.match(l.slice(at, at + 700), rule, name);
    assert.ok(l.slice(at, at + 700).indexOf(name) > 0);
  }
  // nothing else ticks the map's Slides box, so nothing else could send its event (the two charts' events: the tabs, below)
  assert.doesNotMatch(src, /#?mapslides'\)(\??)\.checked = /);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('`setups-gchart-on` (the G chart opened)'));
  assert.ok(readme.includes('`setups-sideways-chart-on` (the sideways chart opened)'));
  assert.ok(readme.includes('It also sends twenty-eight events'));
  // round 60: the strips collapse without an event; setChartOpen and showCharts send none
  for (const name of ['setChartOpen', 'showCharts', 'renderAll']) assert.ok(!body(name).includes('trackEvent'), name);
  for (const strip of ['ggstrip', 'slidestrip']) {
    const at = l.indexOf(`id: '${strip}'`);
    const btn = l.slice(at, l.indexOf('}, \'◂\')', at));
    assert.match(btn, /onclick: \(\) => setChartOpen\('(gg|slide)', false\) $/, strip);
  }
});

test('drive round 60: each chart box has a strip along its left side that collapses it to a tab; the tab opens it', () => {
  const l = shown(body('layout'));
  const col = l.slice(l.indexOf("class: 'replayboxes'"), l.indexOf("class: 'viewctl viewopts'"));
  for (const [name, box, tab, strip, title] of [['gg', 'replayggbox', 'ggtab', 'ggstrip', 'G chart'], ['slide', 'replayslidebox', 'slidetab', 'slidestrip', 'sideways chart']]) {
    const text = name === 'gg' ? 'G chart' : 'Sideways chart';
    assert.ok(col.includes(`h('button', { type: 'button', class: 'charttab', id: '${tab}', hidden: true, 'aria-expanded': 'false', 'aria-controls': '${box}',\n                title: 'Show the ${title}', 'aria-label': 'Show the ${title}', onclick: () => { setChartOpen('${name}', true); trackEvent(`), tab);
    // fix 1: the sign in its own element, so it can be bigger than the name; the button's text is still "▸ G chart"
    // round 104: on the G chart's tab the numbers follow the name, in the same button
    assert.ok(col.includes(`h('span', { class: 'sign' }, '▸'), ' ${text}'${name === 'gg' ? ',' : '),'}`), `${tab}: the sign, then the name`);
    // the strip: the box's first child, before its header
    const b = col.slice(col.indexOf(`h('div', { class: '${box}', id: '${box}', hidden: true },`));
    assert.match(b, new RegExp(String.raw`^h\('div', \{ class: '${box}', id: '${box}', hidden: true \},\s*h\('button', \{ type: 'button', class: 'chartstrip', id: '${strip}', 'aria-expanded': 'true', 'aria-controls': '${box}',\s*title: 'Hide the ${title}', 'aria-label': 'Hide the ${title}', onclick: \(\) => setChartOpen\('${name}', false\) \}, '◂'\),\s*h\('div', \{ class: 'ggbar' \}`), strip);
  }
  // setChartOpen run on stand-ins: the choice kept under the old keys and values, the boxes and tabs as it says, focus moved along
  const store = {}, ls = { setItem: (k, v) => { store[k] = v; }, getItem: k => store[k] ?? null };
  const el = id => ({ id, hidden: false, focus() { focused = id; } });
  let focused = null, drawn = [];
  const els = Object.fromEntries(['replayggbox', 'ggtab', 'ggstrip', 'replayslidebox', 'slidetab', 'slidestrip'].map(id => [id, el(id)]));
  // round 99: the page's own CHARTS and CHART_OPEN; the suspension chart's box and tab stand in
  const susp = { replaysuspbox: el('replaysuspbox'), susptab: el('susptab') };
  const doc = { getElementById: id => els[id] ?? null, activeElement: null };
  const make = replay => new Function('document', 'localStorage', '$', 'S', 'GG_KEY', 'SLIDE_KEY', 'SUSP_KEY', 'drawGG', 'drawSlide', 'drawSusp', 'hideChartTip', 'fitCharts',
    `${src.match(/\nconst CHARTS = [^;]*;/)[0]}\n${src.match(/\nconst CHART_OPEN = [^\n]*\n/)[0]}\n${body('setChartOpen')}\n${body('showCharts')}\nreturn { setChartOpen, showCharts, CHART_OPEN };`)(
    doc, ls, sel => els[sel.slice(1)] ?? susp[sel.slice(1)], { replay }, 'acr-setup-studio-ggchart', 'acr-setup-studio-slidechart', 'acr-setup-studio-suspchart',
    () => drawn.push('gg'), () => drawn.push('slide'), () => drawn.push('susp'), () => {}, () => {});
  // nothing kept: both collapsed; no run: neither the boxes nor the tabs
  let f = make(null);
  f.showCharts();
  assert.deepEqual(Object.values(els).filter(e => !e.id.endsWith('strip')).map(e => e.hidden), [true, true, true, true]);
  f = make({});
  f.showCharts();
  assert.deepEqual([els.replayggbox.hidden, els.ggtab.hidden, els.replayslidebox.hidden, els.slidetab.hidden], [true, false, true, false], 'with a run: two tabs');
  doc.activeElement = els.ggtab;
  f.setChartOpen('gg', true);
  assert.equal(store['acr-setup-studio-ggchart'], 'shown');
  assert.deepEqual([els.replayggbox.hidden, els.ggtab.hidden], [false, true]);
  assert.equal(focused, 'ggstrip', 'the focus goes from the tab to the strip of the opened box');
  assert.deepEqual(drawn, ['gg']);
  doc.activeElement = null; focused = null;
  f.setChartOpen('slide', true);
  assert.equal(store['acr-setup-studio-slidechart'], 'shown');
  assert.equal(focused, null, 'no focus moved when the button had none');
  assert.deepEqual(drawn, ['gg', 'slide']);
  doc.activeElement = els.slidestrip;
  f.setChartOpen('slide', false);
  assert.equal(store['acr-setup-studio-slidechart'], 'hidden');
  assert.deepEqual([els.replayslidebox.hidden, els.slidetab.hidden], [true, false]);
  assert.equal(focused, 'slidetab');
  assert.deepEqual(drawn, ['gg', 'slide'], 'nothing drawn when collapsed');
  // kept from before: read with the old values, so each visitor's choice carries over
  assert.equal(make({}).CHART_OPEN.gg, true);
  assert.equal(make({}).CHART_OPEN.slide, false);
  // round 99: from CHARTS, each chart's key read the same way
  assert.match(src, /const CHART_OPEN = Object\.fromEntries\(Object\.entries\(CHARTS\)\.map\(\(\[name, \[, , key\]\]\) => \[name, localStorage\.getItem\(key\) === 'shown'\]\)\);/);
  // css: the column at the left edge, bottom 10 px, on top of the table; the strip along the box's left side; the tab
  assert.match(css, /\.replayboxes\{position:absolute;left:10px;bottom:10px;z-index:1;display:flex;flex-direction:column;align-items:flex-start;gap:8px;pointer-events:none\}/);
  assert.match(css, /\.replayggbox,\.replayslidebox\{[^}]*padding-left:15px/);
  assert.match(css, /\.chartstrip\{position:absolute;left:0;top:0;bottom:0;width:15px;box-sizing:border-box;[^}]*border-right:1px solid var\(--line\)/);
  assert.match(css, /\.charttab\[hidden\]\{display:none\}/);
  assert.match(css, /@container \(max-width:800px\)\{[^@]*\.replayboxes\{left:170px\}/);
});

test('drive round 60 fix 1: the arrows of the fold button, the strips and the tabs are drawn big enough to see', () => {
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const body = sel => rules.find(([s]) => s === sel)?.[1] ?? '';
  const size = sel => Number.parseFloat((body(sel).match(/(?:^|;)\s*font(?:-size)?:(?:[^;]*?\s)?(\d+(?:\.\d+)?)px/) ?? [])[1]);
  // the small triangles (▴ ▾ ◂ ▸) take about half their font size: at 17px they are about as big as the + of the size
  // button at 12px; the buttons keep their sizes
  const plus = size('.ggbar .ggsize,.slidescore .ggsize');
  assert.equal(plus, 12);
  for (const sel of ['#readout-fold', '.chartstrip', '.charttab .sign']) assert.equal(size(sel), 17, sel);
  assert.match(body('#readout-fold'), /width:18px;height:18px/);
  assert.match(body('.chartstrip'), /width:15px/);
  // centred in their buttons; the tab's sign takes no extra height, so the tab is as tall as before
  assert.match(body('#readout-fold'), /display:flex;align-items:center;justify-content:center/);
  assert.match(body('.chartstrip'), /display:flex;align-items:center;justify-content:center/);
  assert.match(body('.charttab'), /display:inline-flex;align-items:center;gap:4px/);
  assert.match(body('.charttab .sign'), /line-height:0/);
  // muted, the accent on hover
  for (const sel of ['#readout-fold', '.chartstrip', '.charttab']) {
    assert.match(body(sel), /color:var\(--muted-text\)/, sel);
    assert.match(body(`${sel}:hover`), /color:var\(--accent-text\)/, `${sel}:hover`);
  }
  assert.ok(!/(^|;)color:/.test(body('.charttab .sign')), 'the sign takes the tab\'s colour, also on hover');
});

test('drive round 141 part B: both charts may be big when the view is tall enough: the page measures, chartSizes decides, the kept sizes follow', () => {
  // no comment says one chart is big at a time any more
  assert.doesNotMatch(src, /[Oo]nly one chart is big|one chart is big at a time/);
  assert.doesNotMatch(body('setGGSize') + body('setSlideSize'), /classList\.contains\('big'\)\) set(Slide|GG)Size\(false/);
  // run on stand-ins with the real functions: a stage height, the boxes' heights, the hidden state of each box
  const kept = {};
  const heights = { replayggbox: 210, replayslidebox: 190 };
  const box = id => { const c = new Set(); return { hidden: false, classList: { toggle: (k, on) => (on ? c.add(k) : c.delete(k)), contains: k => c.has(k) },
    getBoundingClientRect: () => ({ height: heights[id] }) }; };
  const btn = () => ({ setAttribute() {} });
  const stage = { h: 1000, getBoundingClientRect() { return { height: stage.h }; } };
  const els = { replayggbox: box('replayggbox'), ggsize: btn(), replayslidebox: box('replayslidebox'), slidesize: btn() };
  const fns = pageFunction('document', 'localStorage', 'GG_SIZE_KEY', 'SLIDE_SIZE_KEY', 'drawGG', 'drawSlide', 'chartSizes',
    `let chartsSeen = false;\n${body('setGGSize')}\n${body('setSlideSize')}\n${body('fitCharts')}\nreturn { setGGSize, setSlideSize, fitCharts, seen: () => chartsSeen };`)(
    { getElementById: id => els[id], querySelector: sel => (sel === '.viewstage' ? stage : null) }, { setItem: (k, v) => { kept[k] = v; } }, 'gg', 'slide',
    () => {}, () => {}, T.chartSizes);
  const state = () => [els.replayggbox.classList.contains('big'), els.replayslidebox.classList.contains('big')];
  const fitH = 210 + 190 + T.CHARTS_GAP + T.CHARTS_BOTTOM + T.CHARTS_STAGE_MARGIN;
  // the start: boxes not shown yet: nothing measured, both kept big are both big
  els.replayggbox.hidden = els.replayslidebox.hidden = true;
  fns.setGGSize(true, false);
  fns.setSlideSize(true, false);
  assert.deepEqual(state(), [true, true]);
  assert.equal(fns.seen(), false);
  assert.deepEqual(kept, {});
  // the boxes shown, the view too small for both: the sideways chart small, its kept size left as it was (the page's start)
  els.replayggbox.hidden = els.replayslidebox.hidden = false;
  stage.h = fitH - 1;
  fns.fitCharts();
  assert.deepEqual(state(), [true, false]);
  assert.deepEqual(kept, {}, 'the start: kept sizes untouched');
  // the room comes back: nothing is made big by itself
  stage.h = 2000;
  fns.fitCharts();
  assert.deepEqual(state(), [true, false]);
  // + on the sideways chart while the G chart is big: both fit, both big, both kept big
  fns.setSlideSize(true);
  assert.deepEqual(state(), [true, true]);
  assert.deepEqual([kept.gg, kept.slide], [undefined, 'big']);
  // the room goes with both big: the sideways chart small, its kept size follows, the G chart stays big
  stage.h = fitH - 1;
  fns.fitCharts();
  assert.deepEqual(state(), [true, false]);
  assert.equal(kept.slide, 'small');
  // the room is not enough for both: + on the sideways chart makes the G chart small (its kept size follows)
  fns.setSlideSize(true);
  assert.deepEqual(state(), [false, true]);
  assert.deepEqual([kept.gg, kept.slide], ['small', 'big']);
  // and + on the G chart makes the sideways chart small
  fns.setGGSize(true);
  assert.deepEqual(state(), [true, false]);
  assert.deepEqual([kept.gg, kept.slide], ['big', 'small']);
  // one collapsed to its tab does not count: the other may be big whatever the room
  fns.setSlideSize(true);
  els.replayslidebox.hidden = true;
  stage.h = 100;
  fns.fitCharts();
  assert.deepEqual(state(), [false, true]);
  els.replayggbox.classList.toggle('big', true);
  fns.fitCharts();
  assert.deepEqual(state(), [true, true], 'a collapsed box is not looked at');
  // opened from its tab while both would be big and do not fit: the chart just opened stays as kept, the other goes small
  els.replayslidebox.hidden = false;
  fns.fitCharts('slide');
  assert.deepEqual(state(), [false, true]);
  els.replayggbox.classList.toggle('big', true);
  fns.fitCharts('gg');
  assert.deepEqual(state(), [true, false]);
  // a stage with no height (not laid out): nothing changes
  fns.setSlideSize(true, false);
  stage.h = 0;
  const before = state();
  fns.fitCharts();
  assert.deepEqual(state(), before);
  // the page applies it: when a chart opens, when a box or the stage changes size, and at the start
  assert.match(body('setChartOpen'), /if \(open && \(name === 'gg' \|\| name === 'slide'\)\) fitCharts\(name\);/);
  assert.match(body('readoutResized'), /fitCharts\(\);/);
  assert.match(body('setGGSize'), /if \(big\) fitCharts\('gg', keep\);/);
  assert.match(body('setSlideSize'), /if \(big\) fitCharts\('slide', keep\);/);
  const l = shown(body('layout'));
  assert.match(l, /setGGSize\(localStorage\.getItem\(GG_SIZE_KEY\) === 'big', false\);\s*setSlideSize\(localStorage\.getItem\(SLIDE_SIZE_KEY\) === 'big', false\);/);
  // the sizes the style sheet gives: column at 10 px from the stage's bottom, 8 px apart (what chartSizes counts with)
  assert.match(css, /\.replayboxes\{[^}]*left:10px;bottom:10px;[^}]*gap:8px/);
  assert.deepEqual([T.CHARTS_BOTTOM, T.CHARTS_GAP, T.CHARTS_STAGE_MARGIN], [10, 8, 10]);
});

test('drive round 141 part C: the map has a size button, + small and − big, 300 px square, kept as the charts\' sizes are, told to mapAround', () => {
  const l = shown(body('layout'));
  const map = l.slice(l.indexOf("id: 'replaymapbox'"), l.indexOf("id: 'susptab'"));
  assert.match(map, /h\('button', \{ type: 'button', class: 'ggsize', id: 'mapsize', title: 'Make the map bigger', 'aria-label': 'Make the map bigger',\s*onclick: \(\) => setMapSize\(!\$\('#replaymapbox'\)\.classList\.contains\('big'\)\) \}, '\+'\)/);
  assert.ok(src.includes("const MAPSIZE_KEY = 'acr-setup-studio-mapsize';"));
  assert.match(l, /setMapSize\(localStorage\.getItem\(MAPSIZE_KEY\) === 'big', false\);/);
  // run on stand-ins: the class, the button's sign and labels, the choice kept, the room worked out, the next frame draws
  const kept = {}, set = {};
  const cls = new Set();
  const mapbox = { hidden: false, classList: { toggle: (k, on) => (on ? cls.add(k) : cls.delete(k)), contains: k => cls.has(k) },
    parentElement: { id: 'column' }, style: { getPropertyValue: k => set[k] ?? '', setProperty: (k, v) => { set[k] = v; } },
    getBoundingClientRect: () => ({ top: 100 }) };
  const btn = { textContent: '+', title: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const mk = h => ({ hidden: h, getBoundingClientRect: () => ({ height: 40 }) });
  const els = { replaymapbox: mapbox, mapsize: btn, susptab: mk(false), replaysuspbox: mk(true), replaysusp: mk(false) };
  const RPs = { dirty: false };
  const stage = { clientWidth: 1000, getBoundingClientRect: () => ({ bottom: 700 }) };
  const f = pageFunction('document', 'localStorage', 'MAPSIZE_KEY', 'RP', 'getComputedStyle', 'mapBigSide', 'MAP_SMALL_PX', 'SUSP_STAGE_MARGIN',
    `${body('fitMap')}\n${body('mapBigAt')}\n${body('setMapSize')}\nreturn setMapSize;`)( // (round 148: the room rule in mapBigAt)
    { getElementById: id => els[id], querySelector: sel => (sel === '.viewstage' ? stage : null) }, { setItem: (k, v) => { kept[k] = v; } }, 'mapsize', RPs,
    () => ({ rowGap: '6px' }), T.mapBigSide, 150, 10);
  f(true);
  assert.deepEqual([cls.has('big'), btn.textContent, btn.title, btn.attrs['aria-label'], kept.mapsize, RPs.dirty], [true, '−', 'Make the map smaller', 'Make the map smaller', 'big', true]);
  // the room: the stage's bottom 700 less the map's top 100, less the suspension chart's tab (40) and the column's gap (6), less the 10 px margin
  assert.equal(set['--map-side'], '300px', '544 px of room: 300');
  stage.getBoundingClientRect = () => ({ bottom: 400 });
  f(true);
  assert.equal(set['--map-side'], '244px', '300 - 40 - 6 - 10 = 244');
  // with the suspension chart open: its box at its small size (the chrome and 150 px of canvas), not as big as it is now
  els.susptab.hidden = true; els.replaysuspbox.hidden = false; els.replaysusp.getBoundingClientRect = () => ({ height: 300 });
  els.replaysuspbox.getBoundingClientRect = () => ({ height: 340 });
  stage.getBoundingClientRect = () => ({ bottom: 500 });
  f(true);
  assert.equal(set['--map-side'], `${400 - 6 - (40 + 150) - 10}px`, 'the box less its canvas, plus a small canvas: 194');
  stage.getBoundingClientRect = () => ({ bottom: 100 });
  f(true);
  assert.equal(set['--map-side'], '150px', 'never under 150');
  f(false);
  assert.deepEqual([cls.has('big'), btn.textContent, btn.title, kept.mapsize], [false, '+', 'Make the map bigger', 'small']);
  f(true, false);
  assert.equal(kept.mapsize, 'small', 'not kept when asked not to');
  // the page works the room out again when the stage, the map box or the suspension box changes size
  assert.match(body('readoutResized'), /\n {2}fitMap\(\);/);
  assert.match(body('readoutResized'), /replaymapbox/);
  // the line, the clicks, the wheel and the snap work at the size shown: they read the box's own rectangle and canvas
  assert.match(body('pointInMap'), /'mapsize'/, 'the size button takes the pointer: no jump on the line under it');
  assert.ok(body('mapBoxPx').includes('Math.min(c.clientWidth, c.clientHeight)'));
});

test('drive round 141 part C: the two new labels are in both language files, in the brief\'s words', () => {
  const lang = code => JSON.parse(readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8'));
  const es = lang('es'), ja = lang('ja');
  assert.equal(es['Make the map bigger'], 'Ampliar el mapa');
  assert.equal(es['Make the map smaller'], 'Reducir el mapa');
  assert.equal(ja['Make the map bigger'], 'マップを大きくする');
  assert.equal(ja['Make the map smaller'], 'マップを小さくする');
});

test('drive round 141 part C: the map\'s style: 300 px square when big, the button in the top right corner, hidden with a small map in the narrow layout', () => {
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  assert.match(rule('.replaymapbox.big'), /width:var\(--map-side, ?300px\);height:var\(--map-side, ?300px\)/);
  assert.match(rule('.replaymapbox .ggsize'), /^position:absolute;right:1px;top:1px;pointer-events:auto;/);
  // the look of the charts' size button (.ggbar .ggsize): the same font, colours, border, size and hover and focus
  const chart = rule('.ggbar .ggsize,.slidescore .ggsize'), mapBtn = rule('.replaymapbox .ggsize');
  for (const part of chart.split(';').filter(Boolean)) assert.ok(mapBtn.includes(part.trim().replace(/\s+/g, ' ')), part);
  assert.equal(rule('.replaymapbox .ggsize:hover'), rule('.ggbar .ggsize:hover,.slidescore .ggsize:hover'));
  assert.equal(rule('.replaymapbox .ggsize:focus-visible'), rule('.ggbar .ggsize:focus-visible,.slidescore .ggsize:focus-visible'));
  const narrow = css.slice(css.indexOf('@container (max-width:800px){'));
  assert.match(narrow.slice(0, narrow.indexOf('\n}\n')), /\.replaymapbox\.big\{width:150px;height:150px\}/);
  assert.match(narrow.slice(0, narrow.indexOf('\n}\n')), /\.replaymapbox \.ggsize\{display:none\}/);
});

// ------------------------------------------------------------------ round 61: the run file holds the setup selected

test('drive round 61: a saved run holds the setup on screen when Save is pressed, and its name is in the file\'s name, unless the check says off', async () => {
  const save = body('saveRun');
  assert.match(save, /const setup = R\.check\?\.state === 'off' \? null\s*: \{ name: S\.current\.name, surface: S\.current\.surface \?\? '', values: \{ \.\.\.S\.current\.values \}, compound: S\.compound \};/);
  // run on stand-ins, with the real file module (task 7, S2: through the app's dialog)
  const { decodeRun } = await import('../js/setups/runfile.js');
  const run = async (check, during = () => {}) => {
    const S = await runState({ replay: { check, run: { track: 'Greece Loutraki - Aghii Theodori', started: new Date(2026, 11, 7, 23, 35) } },
      current: { kind: 'save', key: 'k', name: 'Gravel · Balanced', surface: 'Gravel', values: { a: 1, b: 'X' }, base: { a: 2, b: 'X' } } });
    const r = await saveRunCall(S);
    r.saveRun();
    const d = r.parts();
    const name = `${d.input.value}.acrdrive`;
    during(S); // while the dialog is open
    await d.press();
    return { name, setup: decodeRun(r.log.sent[0].bytes).setup };
  };
  const named = 'Lancia Stratos HF - Greece Loutraki - Aghii Theodori - Gravel · Balanced 2026-12-07 23-35.acrdrive';
  const held = { name: 'Gravel · Balanced', surface: 'Gravel', values: { a: 1, b: 'X' }, compound: 'GravelHard' };
  for (const check of [{ state: 'fits' }, { state: 'unchecked' }, null]) {
    // an edit made while the dialog is open is not in the file: the setup is the one on screen at the press
    const r = await run(check, S => { S.current.values.a = 99; S.current.name = 'Other'; S.compound = 'GravelSoft'; });
    assert.equal(r.name, named, JSON.stringify(check));
    assert.deepEqual(r.setup, held, JSON.stringify(check));
  }
  const off = await run({ state: 'off' });
  assert.equal(off.name, 'Lancia Stratos HF - Greece Loutraki - Aghii Theodori 2026-12-07 23-35.acrdrive');
  assert.equal(off.setup, null);
});

// ------------------------------------------------------------------ round 61: opening a run file selects its setup

test('drive round 61: the run file\'s setup is an entry first in the list, with its one line, picked as an own setup', () => {
  const list = body('renderList');
  assert.match(list, /const fromRun = runEntries\(\)\.map\(e => item\(\{ kind: 'run', key: e\.key \}, e\.name, tr\('From the run file'\)\)\);/);
  // round 79: a link's setups come before it; the run file's still before the defaults
  assert.match(list, /h\('div', \{ class: 'listbody' \},\s*fromLink\.length \? h\('ul', \{\}, \.\.\.fromLink\) : null,\s*fromRun\.length \? h\('ul', \{\}, \.\.\.fromRun\) : null,\s*h\('h3', \{\}, tr\('Game defaults'\)\)/, 'first in the list, before the defaults');
  assert.equal(src.split("'From the run file'").length, 2, 'the line under it, once');
  // marked like the others; a click counts as setups-pick-own and goes through pick (the same question)
  assert.match(list, /const on = S\.current && S\.current\.kind === src\.kind && S\.current\.key === src\.key;/);
  assert.match(list, /trackEvent\(src\.kind === 'default' \? 'setups-pick-default' : 'setups-pick-own'\); pick\(src\);/);
  // the one new visible text, also as the editor's line for such a setup
  assert.match(body('renderEditor'), /S\.current\.kind === 'run' \? tr\('From the run file\.'\)/);
});

test('drive round 61: the entries: the loaded run\'s (unless the list has it) and the one on screen, once each, loaded first', () => {
  const entries = (loaded, current) => new Function('loadedRunChoice', 'S', `${body('runEntries')}\nreturn runEntries();`)(() => loaded, { current });
  const A = { key: 'a', name: 'A' }, B = { key: 'b', name: 'B' };
  assert.deepEqual(entries(null, { kind: 'default', key: 'x' }), [], 'no run loaded, a default on screen');
  assert.deepEqual(entries({ src: { kind: 'default', key: 'x' }, compound: 'c' }, { kind: 'default', key: 'x' }), [], 'found in the list: no entry');
  assert.deepEqual(entries({ src: { kind: 'run', key: 'a' }, compound: 'c', entry: A }, { kind: 'default', key: 'x' }), [A]);
  assert.deepEqual(entries({ src: { kind: 'run', key: 'a' }, compound: 'c', entry: A }, { kind: 'run', key: 'a', entry: A }), [A], 'once');
  assert.deepEqual(entries({ src: { kind: 'run', key: 'a' }, compound: 'c', entry: A }, { kind: 'run', key: 'b', entry: B }), [A, B]);
  assert.deepEqual(entries(null, { kind: 'run', key: 'b', entry: B }), [B], 'closed, still on screen');
  assert.deepEqual(entries(null, null), []);
  // the loaded run's: from S.replay.setup, against the page's list (defaults, then own setups)
  assert.match(src, /const loadedRunChoice = \(\) => \(S\.replay\?\.setup \? runSetupChoice\(S\.replay\.setup, runCar\(\), listForRun\(\), S\.replay\.run\?\.track\) : null\);/);
  assert.match(body('listForRun'), /\[\.\.\.S\.data\.setups\.map\(d => \(\{ kind: 'default', key: d\.name \}\)\), \.\.\.S\.mine\.map\(s => \(\{ kind: 'save', key: s\.time\.getTime\(\) \+ s\.name \}\)\)\]/);
  assert.match(body('runCar'), /surfaces: \[\.\.\.new Set\(\[\.\.\.S\.data\.setups\.map\(d => d\.surface\), \.\.\.allSurfaces\(\)\]\)\], stages: S\.stages,/);
});

test('drive round 131: opening a file whose setup was saved with an empty surface puts it on screen with the surface and tyres found', async () => {
  const { runSetupChoice } = await import('../js/setups/runsetup.js');
  const { settle } = await import('../js/setups/model.js');
  const data = JSON.parse(readFileSync(new URL('../setups-data/lancia-stratos.json', import.meta.url), 'utf8'));
  const paramsFor = surface => data.params.map(p => (p.bySurface?.[surface ?? ''] ? { ...p, ...p.bySurface[surface ?? ''] } : p));
  const compoundFor = s => data.defaultCompound[s];
  const gravel = data.setups.find(d => d.surface === 'Gravel');
  const list = data.setups.map(d => ({ src: { kind: 'default', key: d.name }, name: d.name, surface: d.surface, values: { ...d.values } }));
  const stages = [{ id: 'g1', name: 'Loutraki', location: 'Greece', surfaces: ['Gravel'] }];
  const open = (setup, track) => {
    const picked = [];
    const S = { data, stages, replay: { setup, run: { track } } };
    const f = pageFunction('S', 'runSetupChoice', 'listForRun', 'allSurfaces', 'paramsFor', 'compoundFor', 'pick',
      `${body('runCar')}\n${src.match(/\nconst loadedRunChoice = .*;\n/)[0]}\n${body('selectRunSetup')}\nreturn { selectRunSetup, loadedRunChoice };`)(
      S, runSetupChoice, () => list, () => ['Snow'], paramsFor, compoundFor, (src, o) => picked.push({ src, o }));
    f.selectRunSetup();
    return { picked, choice: f.loadedRunChoice() };
  };
  // the same as the gravel default: that default, on the gravel tyres, not the file's
  const same = open({ name: gravel.name, surface: '', values: { ...gravel.values }, compound: 'TarmacSoft' }, 'Greece Loutraki - Aghii Theodori');
  assert.deepEqual(same.picked, [{ src: { kind: 'default', key: gravel.name }, o: { compound: 'GravelSoft' } }]);
  // another setup of that stage (a name the list does not have): the file's own entry, on the stage's gravel
  const values = { ...gravel.values, 'Suspensions.Front.SpringStiffness': 57500 };
  const own = open({ name: 'Mine', surface: '', values, compound: 'TarmacSoft' }, 'Greece Loutraki - Aghii Theodori');
  assert.equal(own.picked.length, 1);
  assert.equal(own.picked[0].src.kind, 'run');
  assert.equal(own.picked[0].o.compound, 'GravelSoft');
  assert.deepEqual([own.choice.entry.surface, own.choice.entry.compound], ['Gravel', 'GravelSoft']);
  assert.deepEqual(own.choice.entry.values, settle(paramsFor('Gravel'), values));
  // no stage found: the first default setup's surface
  assert.equal(open({ name: 'Mine', surface: '', values, compound: 'GravelHard' }, 'Finland Nowhere').choice.entry.surface, data.setups[0].surface);
  // a file that names its surface keeps its own tyres
  assert.equal(open({ name: gravel.name, surface: 'Gravel', values: { ...gravel.values }, compound: 'GravelHard' }, 'x').picked[0].o.compound, 'GravelHard');
});

test('drive round 61: opening a file puts its setup on screen through pick (asked first), before the run is built; nothing else does', () => {
  const open = body('openRunBytes');
  assert.match(open, /useReplay\(\{ cols: decoded\.cols, run: \{ track: decoded\.track, started: decoded\.started, app: decoded\.app \}, setup: decoded\.setup \}, \{ choose: true, file \}\);/);
  const use = body('useReplay');
  assert.match(use, /function useReplay\(\{ cols, run, setup = null \}, \{ choose = false, kept = false, file = null \} = \{\}\)/);
  assert.match(use, /S\.replay = \{ cols, run, setup, replay: null,/);
  const chosen = use.indexOf('if (choose) selectRunSetup();');
  assert.ok(chosen > 0 && chosen < use.indexOf('compute();') && chosen < use.indexOf('rebuildReplay()'), 'chosen before the run is built');
  assert.equal(src.split('selectRunSetup()').length, 3, 'defined once, called only from useReplay');
  // drive round 160: a demo run is a run file too, opened from the site: the one more (task 42: an opened file with its name)
  assert.equal(src.split('{ choose: true }').length + src.split('{ choose: true, file }').length, 4,
    'only a run file just opened (picked, or a demo run of the site) chooses');
  assert.match(body('selectRunSetup'), /const choice = loadedRunChoice\(\);\s*if \(choice\) pick\(choice\.src, \{ compound: choice\.compound \}\);/);
  // the question comes before anything changes, and a refusal changes nothing; a gone entry is not asked about (fix 1)
  const pick = body('pick');
  const asked = pick.indexOf("confirm(sentences(tr('Your changes to this setup are not saved.'), tr('Switch anyway?')))");
  assert.ok(pick.indexOf('if (!own) return false;') < asked && asked < pick.indexOf('S.current = {'));
  // the app's runs have no setup; the kept run brings its own back and selects nothing
  assert.match(body('loadRun'), /useReplay\(\{ cols, run: \{ track: d\.track, started: d\.started, app \} \}\);/);
  assert.match(body('restoreReplay'), /useReplay\(\{ cols: kept\.cols, run: \{ track: kept\.track, started: new Date\(kept\.started\), app: appVersionText\(kept\.app\) \}, setup: readRunSetup\(kept\.setup\) \}, \{ kept: true, file: kept\.file \}\);/);
  assert.match(body('keepReplay'), /cols: sentColumns\(R\.cols\),\s*setup: R\.setup, app: R\.run\.app, file: fileNameOnly\(R\.file\), keptAt: Date\.now\(\) \};/); // drive round 146: keptAt; task 42 (fix round 1): the file's name
  assert.match(src, /const REPLAY_KEPT_VERSION = 1;/, 'an old kept run reads as one without a setup');
  // no new counted event
  assert.deepEqual([...open.matchAll(/trackEvent\(('[^']*')\)/g)].map(m => m[1]), ["'setups-replay-open-file'"]);
  assert.doesNotMatch(body('selectRunSetup') + body('runEntries') + body('useReplay'), /trackEvent\(/);
});

test('drive round 61: pick takes the tyres given, else a run setup\'s own, else the surface\'s; a refusal or a gone entry switches nothing', () => {
  const run = (src, opts, { answer = true, edited = false, own } = {}) => {
    const calls = [];
    const S = { current: { kind: 'default', key: 'x', values: { a: edited ? 2 : 1 }, base: { a: 1 } }, compound: 'Before' };
    const pick = pageFunction('S', 'P', 'changed', 'confirm', 'setupOf', 'compoundFor', 'renderAll', 'rememberCurrent', 'shareGearing',
      `${body('pick')}\nreturn pick;`)(S, () => [{ id: 'a' }], (ps, v, b) => new Set(ps.filter(p => v[p.id] !== b[p.id]).map(p => p.id)),
      () => { calls.push('asked'); return answer; }, () => own, s => `${s}Soft`, () => calls.push('render'), () => calls.push('remember'), () => calls.push('share'));
    return { ok: pick(src, opts), S, calls };
  };
  const fromFile = { name: 'D', values: { a: 5 }, surface: 'Gravel', track: null, version: null, index: null, entry: { key: 'k', compound: 'GravelHard' } };
  const def = { name: 'T', values: { a: 7 }, surface: 'Tarmac', track: null, version: null, index: null };
  assert.equal(run({ kind: 'run', key: 'k' }, {}, { own: fromFile }).S.compound, 'GravelHard');
  assert.equal(run({ kind: 'run', key: 'k' }, { compound: 'GravelMedium' }, { own: fromFile }).S.compound, 'GravelMedium');
  assert.equal(run({ kind: 'default', key: 'T' }, {}, { own: def }).S.compound, 'TarmacSoft');
  assert.equal(run({ kind: 'default', key: 'T' }, { compound: 'TarmacHard' }, { own: def }).S.compound, 'TarmacHard');
  const d = run({ kind: 'run', key: 'k' }, {}, { own: fromFile }).S.current;
  assert.deepEqual([d.kind, d.key, d.base, d.values, d.entry.key], ['run', 'k', { a: 5 }, { a: 5 }, 'k'], 'nothing shows as an edit');
  // unsaved changes: asked; No keeps the setup and its tyres
  const no = run({ kind: 'run', key: 'k' }, { compound: 'GravelHard' }, { answer: false, edited: true, own: fromFile });
  assert.deepEqual([no.ok, no.S.current.key, no.S.compound, no.calls], [false, 'x', 'Before', ['asked']]);
  const yes = run({ kind: 'run', key: 'k' }, {}, { edited: true, own: fromFile });
  assert.deepEqual([yes.ok, yes.S.current.key, yes.calls], [true, 'k', ['asked', 'render', 'remember', 'share']]);
  // an entry that is gone: nothing switches, nothing throws
  const gone = run({ kind: 'run', key: 'k' }, {}, { own: null });
  assert.deepEqual([gone.ok, gone.S.current.key, gone.calls], [false, 'x', []]);
  // fix 1: with unsaved changes too, and the question is not asked for it
  const goneEdited = run({ kind: 'run', key: 'k' }, {}, { edited: true, own: null });
  assert.deepEqual([goneEdited.ok, goneEdited.S.current.key, goneEdited.calls], [false, 'x', []]);
});

test('drive round 61: a run file\'s setup on screen comes back after a reload with its edits, kept with itself', async () => {
  const { readRunSetup } = await import('../js/setups/runfile.js');
  const { runSetupOwn: realOwn } = await import('../js/setups/runsetup.js');
  const { keptValues } = await import('../js/setups/setupList.js');
  const { settle } = await import('../js/setups/model.js');
  const data = JSON.parse(readFileSync(new URL('../setups-data/lancia-stratos.json', import.meta.url), 'utf8'));
  const paramsFor = () => data.params;
  const compoundFor = s => data.defaultCompound[s];
  let stored = null, throwing = false;
  const runSetupOwn = (...a) => { if (throwing) throw new Error('rebuild failed'); return realOwn(...a); };
  const warned = [];
  const S = { data, mine: [], current: null, compound: null, notes: {}, errors: {}, saved: '', saveName: null };
  const fns = new Function('S', 'slug', 'writeCurrent', 'readRunSetup', 'runSetupOwn', 'keptValues', 'settle', 'paramsFor', 'compoundFor', 'allSurfaces', 'setupOf', 'standIn', 'console',
    'forgetShareFallback', // round 79 fix 1 (tested in shareLinkPage.test.js)
    `${body('rememberCurrent')}\n${body('restoreCurrent')}\n${body('runCar')}\n${body('runSetupAsOwn')}\nreturn { rememberCurrent, restoreCurrent, runSetupAsOwn, runCar };`)(
    S, 'car', (_, v) => { stored = JSON.parse(JSON.stringify(v)); }, readRunSetup, runSetupOwn, keptValues, settle, paramsFor, compoundFor, () => ['Snow'],
    () => { throw new Error('setupOf is not for a run setup'); }, null, { warn: (...a) => warned.push(a) }, () => {});
  const gravel = data.setups.find(d => d.surface === 'Gravel');
  const entry = runSetupOwn({ name: 'From a file', surface: 'Gravel', values: { ...gravel.values, 'Suspensions.Front.SpringStiffness': 57500 }, compound: 'GravelHard' }, fns.runCar());
  const own = fns.runSetupAsOwn(entry);
  S.current = { kind: 'run', key: entry.key, ...own, base: { ...own.values }, values: { ...own.values, 'Suspensions.Rear.SpringStiffness': 50000 } };
  S.compound = 'GravelMedium';
  fns.rememberCurrent();
  assert.deepEqual(stored.setup, { name: 'From a file', surface: 'Gravel', values: entry.values, compound: 'GravelHard' });
  assert.equal(stored.kind, 'run');
  S.current = null; S.compound = null;
  fns.restoreCurrent(stored);
  assert.equal(S.current.kind, 'run');
  assert.equal(S.current.key, entry.key);
  assert.equal(S.current.name, 'From a file');
  assert.deepEqual(S.current.base, entry.values);
  assert.equal(S.current.values['Suspensions.Rear.SpringStiffness'], 50000, 'the edit is back, as an edit');
  assert.equal(S.current.base['Suspensions.Rear.SpringStiffness'], entry.values['Suspensions.Rear.SpringStiffness']);
  assert.equal(S.compound, 'GravelMedium');
  assert.deepEqual(S.current.entry, entry);
  // a kept setup that is not well formed, or of a surface the car does not have: nothing is restored
  for (const setup of [undefined, null, { ...stored.setup, values: 'x' }, { ...stored.setup, surface: 'Moon' }]) {
    S.current = null;
    fns.restoreCurrent({ ...stored, setup });
    assert.equal(S.current, null, JSON.stringify(setup));
  }
  // fix 1: kept values the page would not accept (kept before the fix) are not restored: the setup's and the edits'
  const bad = JSON.parse(JSON.stringify(stored));
  bad.setup.values['Wheels.Front.TyrePressure'] = -1e6;
  bad.values['Suspensions.Front.SpringStiffness'] = 1e308;
  bad.values['Gearbox.GearboxMain.GearsSet'] = 'NoSuchSet';
  fns.restoreCurrent(bad);
  assert.equal(S.current.base['Wheels.Front.TyrePressure'], gravel.values['Wheels.Front.TyrePressure']);
  assert.equal(S.current.values['Suspensions.Front.SpringStiffness'], 57500, 'a refused edit keeps the setup\'s own value');
  assert.equal(S.current.values['Gearbox.GearboxMain.GearsSet'], entry.values['Gearbox.GearboxMain.GearsSet']);
  assert.equal(S.current.values['Suspensions.Rear.SpringStiffness'], 50000, 'the good edit stays');
  // fix 1: a rebuild that throws at boot: as if nothing was kept, and the page goes on
  throwing = true;
  S.current = null;
  assert.doesNotThrow(() => fns.restoreCurrent(stored));
  assert.equal(S.current, null);
  assert.equal(warned.length, 1);
  throwing = false;
  // the other kinds keep no setup with them
  S.current = { kind: 'default', key: 'Gravel · Balanced', values: {}, entry: undefined };
  fns.rememberCurrent();
  assert.ok(!('setup' in stored));
});

test('drive round 61 fix 1: no name longer than the name box allows reaches the save', () => {
  assert.match(src, /\nconst SAVE_NAME_MAX = 15;/);
  const dlg = body('openSaveDialog');
  assert.match(dlg, /maxlength: SAVE_NAME_MAX,/);
  assert.match(dlg, /saveToGame\(\{ name: fitSaveName\(name\.value\), track:/);
  assert.match(dlg, /const replace = !note\.hidden;/);
  assert.equal(src.split('saveToGame(').length, 3, 'defined once, called only from the dialog, which cuts the name');
  const fit = new Function('SAVE_NAME_MAX', `${body('fitSaveName')}\nreturn fitSaveName;`)(15);
  assert.equal(fit('  abc  '), 'abc');
  assert.equal(fit('x'.repeat(50)), 'x'.repeat(15));
  assert.equal(fit(`${'y'.repeat(14)}  zz`), 'y'.repeat(14), 'cut, then no space at the end');
  // the first name: at most 15 for every kind; a setup's own name is cut and trimmed, a default is its surface and preset
  const first = (current, setups = []) => new Function('S', 'SAVE_NAME_MAX', `${body('defaultSaveName')}\nreturn defaultSaveName();`)({ current, data: { setups } }, 15);
  for (const kind of ['save', 'run', 'link']) {
    assert.equal(first({ kind, name: 'Loose' }), 'Loose');
    assert.equal(first({ kind, name: 'n'.repeat(15) }), 'n'.repeat(15), 'an own name of 15 stays whole');
    assert.equal(first({ kind, name: 'n'.repeat(20) }), 'n'.repeat(15));
    assert.equal(first({ kind, name: `${'n'.repeat(14)} more` }), 'n'.repeat(14), 'cut, then no space at the end');
  }
  const defaults = [['Gravel', 'Balanced'], ['Tarmac', 'Balanced'], ['Snow', 'Balanced'], ['Tarmac', 'Aggressive']]
    .map(([surface, preset]) => ({ name: `${surface} · ${preset}`, surface, preset }));
  assert.deepEqual(defaults.map(d => first({ kind: 'default', key: d.name, name: d.name }, defaults)),
    ['Gravel Balanced', 'Tarmac Balanced', 'Snow Balanced', 'Tarmac Aggressi']);
  for (const kind of ['save', 'run', 'link', 'default']) for (const n of [0, 1, 14, 15, 16, 100]) {
    assert.ok(first({ kind, name: 'q'.repeat(n), key: 'none' }, defaults).length <= 15, `${kind} ${n}`);
  }
});

test('drive round 61: every place that reads a setup\'s kind knows the run file\'s', () => {
  assert.match(body('setupOf'), /if \(src\.kind === 'run'\) return runSetupAsOwn\(runEntries\(\)\.find\(e => e\.key === src\.key\)\);/);
  assert.match(body('pick'), /const own = setupOf\(src\);\s*if \(!own\) return false;/);
  assert.match(body('defaultSaveName'), /S\.current\.kind === 'default'/);
  // Close of the save file and Disconnect leave it on screen: it is not in the save file
  for (const name of ['closeSaveFile', 'disconnectCompanion']) assert.match(body(name), /if \(S\.current\?\.kind === 'save'\) \{/, name);
  // saved into the game like an own setup: no template of its own, then showSaved makes it the saved setup
  assert.match(body('templateIn'), /if \(S\.current\.kind !== 'save'\) return undefined;/);
  assert.match(body('restoreCurrent'), /kept\.kind !== 'default' && kept\.kind !== 'save' && kept\.kind !== 'run'/);
});

test('drive round 62: the camera keys hang on the document, by event.code, not with Ctrl, Alt or Meta, nor while typing', () => {
  assert.match(src, /document\.addEventListener\('keydown', camKeyDown\);/);
  assert.match(src, /document\.addEventListener\('keyup', camKeyUp\);/);
  assert.match(src, /import \{[^}]*\bORBIT_KEYS\b[^}]*\} from '\.\/view3d\.js'/);
  assert.match(src, /import \{[^}]*\btypingIn\b[^}]*\} from '\.\/telemetry\.js'/);
  const k = body('camKeyDown');
  // the six physical keys (ORBIT_KEYS, tested in view3d.test.js), never the character
  assert.match(k, /!ORBIT_KEYS\[e\.code\]/);
  assert.doesNotMatch(k, /e\.key\b/);
  assert.match(k, /if \(!view \|\|/, 'nothing without the 3D view');
  // the modifiers; Shift makes no difference
  assert.match(k, /if \(e\.ctrlKey \|\| e\.altKey \|\| e\.metaKey\) return;/);
  assert.doesNotMatch(k, /shiftKey/);
  // the typing rule is the replay's (typingIn), not written here again
  assert.match(k, /if \(typingIn\(\{ tag: t\.tagName \?\? '', type: t\.type \?\? '', editable: Boolean\(t\.isContentEditable\) \}\)\) return;/);
  assert.doesNotMatch(src, /'TEXTAREA'|'SELECT'|isContentEditable\) \|\|/);
  // prevented only once taken, after every check
  const prevent = k.indexOf('e.preventDefault()');
  for (const s of ['!ORBIT_KEYS[e.code]', 'e.metaKey', 'typingIn(']) assert.ok(k.indexOf(s) > 0 && k.indexOf(s) < prevent, s);
  // no run needed, and none of the replay's or the view's state in the way
  assert.doesNotMatch(k, /S\.replay|RP\.|SIM\.|mode/);
  // the browser's repeats of a held key do not start it again
  assert.match(k, /if \(CAM\.keys\.get\(e\.code\)\?\.down\) return;/);
  assert.match(k, /CAM\.keys\.set\(e\.code, \{ moved: 0, down: true \}\);/);
  assert.match(body('camKeyUp'), /k\.down = false/);
});

test('drive round 62: losing the window\'s focus or hiding the page stops the camera keys', () => {
  assert.match(src, /window\.addEventListener\('blur', camKeysStop\);/);
  assert.match(src, /document\.addEventListener\('visibilitychange', \(\) => \{ if \(document\.hidden\) camKeysStop\(\); \}\);/);
  const stop = body('camKeysStop');
  assert.match(stop, /CAM\.keys\.clear\(\);/);
  assert.match(stop, /cancelAnimationFrame\(CAM\.frame\);/);
});

test('drive round 62: the camera keys\' frame moves by the time passed, and draws once: not where a loop draws anyway', () => {
  const f = body('camKeyFrame');
  assert.match(f, /const dt = Math\.max\(0, Math\.min\(0\.1, \(ts - CAM\.last\) \/ 1000\)\);/);
  assert.match(f, /CAM\.last = ts;/);
  assert.match(f, /view\.turnByKeys\(CAM\.keys, dt\);/);
  assert.match(f, /if \(k\.down\) k\.moved \+= dt;\s*else CAM\.keys\.delete\(code\);/);
  // a run playing draws the view every frame (replayFrame), the car moving on its springs too (simFrame)
  assert.match(f, /const drawnByLoop = \(RP\.on && S\.replay\?\.playing\) \|\| \(SIM\.on && SIM\.sim && !SIM\.sim\.atRest\(\)\);/);
  assert.match(f, /if \(!drawnByLoop\) view\.draw\(\);/);
  assert.equal(f.split('view.draw()').length, 2, 'one draw');
  assert.match(f, /if \(CAM\.keys\.size\) CAM\.frame = requestAnimationFrame\(camKeyFrame\);/);
  // one loop: started by a key only when not running
  assert.match(body('camKeyDown'), /if \(!CAM\.frame\) \{ CAM\.last = performance\.now\(\); CAM\.frame = requestAnimationFrame\(camKeyFrame\); \}/);
  // the replay's loop is not touched
  assert.doesNotMatch(body('replayFrame'), /CAM\b|turnByKeys/);
});

test('drive round 62: the view\'s help and the README name the keys', () => {
  const sh = shown(body('showHelp')).replace(/\s+/g, ' ');
  assert.ok(sh.includes("h('p', {}, sentences('Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset.', S.replay ? 'Click the view to play or pause.' : '', 'Keys: W A S D turn the view, Q zooms out, E zooms in.')),"));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('The keys W, A, S and D turn the view, Q zooms out and E zooms in (not while typing in a field).'));
});

test('drive round 102: the README describes the panel of values on every car: the main panel, the details, the wheels, the weight trail, the suspension chart, the tooltips', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const phrase of [
    'The panel of values in the top left is always there, on every car.',
    'The main panel has a standing bar for each wheel, the rear wheels on the left and the front wheels on the right, with the wheel\'s travel from rest in mm beside it.',
    'A bar is the wheel\'s whole travel, droop stop at the bottom and bump stop at the top,',
    'The arrow at the right edge of the main panel opens the details beside it (the choice kept): for each wheel the Spring value, which is the force of the spring alone at the wheel (a stop\'s force is not in it),',
    'The mouse over the car shows the two shares at that place.',
    'The four wheels of the car in the panel are spin and lock meters: a wheel fills toward the front of the car in green when it spins, and toward the rear in red when it locks.',
    'A wheel filled to its end is 100%: a locked wheel stands still, and a spinning wheel turns twice as fast as the ground under it moves.',
    '**Trail**, over the car, makes the weight\'s dot leave a dot at each place it has been while the run plays,',
    'The **Suspension chart**, opened from its tab under the map, shows how much of its travel each wheel uses',
    'Over the G chart, the sideways chart and the suspension chart the mouse shows the value under it:',
    '**Road**, first in the row of options in the bottom right (on at first, the choice kept),',
  ]) assert.ok(readme.includes(phrase), phrase);
  for (const gone of ['table of values', 'droop stop on the left', 'untick **Pedals**', '**Road**, next to', 'Lancia Stratos only', 'The numbers in the top left']) {
    assert.ok(!readme.includes(gone), gone);
  }
  // the Spin / lock percent as the panel's help says it; task 2: the game's own value, no floor of 20 km/h
  assert.ok(readme.includes('how much faster (spin, written +35% in green) or slower (lock, written \u221235% in red) the wheel turns than the ground under it moves, in percent of the ground\'s speed (the game\'s own value, the slip ratio it sends with each record; a run saved before the file kept it shows no slip)'));
  assert.ok(!readme.includes('a spin is in percent of 20 km/h'));
});

// ------------------------------------------------------------------ round 65: the setup's values are locked while a run is loaded

/** The names of the top-level functions whose source asks the question `q`. */
const askers = q => [...src.matchAll(/\n(?:async )?function (\w+)\(/g)].map(m => m[1]).filter(n => body(n).includes(q));

test('drive round 65: one shared question, true exactly while a run is loaded, asked by every path that writes a value or the tyres', () => {
  assert.match(src, /\nconst setupLocked = \(\) => Boolean\(S\.replay\);/);
  assert.equal(src.split('const setupLocked =').length, 2, 'defined once');
  // asked in these places and nowhere else: the list, Save setup… and its dialog are not gated
  // followKept: another browser tab's pick is not shown while a run is loaded (Close reads it again)
  assert.deepEqual(askers('setupLocked()').sort(), ['applyGearing', 'control', 'followKept', 'renderEditor', 'scrubbable', 'setLive', 'setValue', 'tyrePicker']);
  for (const name of ['pick', 'renderList', 'renderStatus', 'saveClicked', 'openSaveDialog', 'selectRunSetup', 'showSaved']) {
    assert.doesNotMatch(body(name), /setupLocked/, name);
  }
  // the question, not the condition written out in each place (setLive's readout line is older and not about the lock)
  for (const name of ['setValue', 'setLive', 'applyGearing', 'tyrePicker', 'control', 'scrubbable', 'renderEditor']) {
    assert.doesNotMatch(body(name).replace('if (!S.replay) drawReadout();', ''), /S\.replay/, name);
  }
  // asked first: before anything is counted or written
  const first = (name, re) => assert.match(body(name), re, name);
  first('setValue', /function setValue\(id, v\) \{\s*if \(setupLocked\(\)\) return;[^\n]*\n\s*trackEvent\('setups-edit-value'\);/);
  first('setLive', /function setLive\(p, v\) \{\s*if \(setupLocked\(\) \|\| v === S\.current\.values\[p\.id\]\) return;[^\n]*\n\s*trackEvent\('setups-edit-value'\);/);
  first('applyGearing', /function applyGearing\(rec\) \{\s*if \(!rec \|\| !S\.current \|\| setupLocked\(\)\) return null;/);
  // the tyre selector's handler and the number's typed text: nothing written, not even an error
  assert.match(body('tyrePicker'), /onchange: e => \{ if \(setupLocked\(\)\) return; S\.compound = e\.target\.value;/);
  assert.match(body('control'), /onchange: e => \{\s*if \(setupLocked\(\)\) return;[^\n]*\n\s*const r = parse\(p, e\.target\.value\);/);
  // a scrub does not start: no drag, no capture, no scrubbing cursor on the page
  const scrub = body('scrubbable');
  const gate = scrub.indexOf('if (e.button !== 0 || setupLocked()) return;');
  assert.ok(gate > 0 && gate < scrub.indexOf('drag = {'), 'refused before the drag starts');
  // still one counted event for an edit, in the two places it was
  assert.equal(src.split("trackEvent('setups-edit-value')").length, 3);
});

test('drive round 65: the controls get disabled from the question; the bar keeps only the range in its tooltip', () => {
  const c = body('control');
  assert.match(c, /const locked = setupLocked\(\);/);
  assert.match(c, /h\('select', \{ id: `in-\$\{p\.id\}`, class: bad \? 'bad' : null, disabled: locked, onchange: e => setValue\(p\.id, e\.target\.value\)/, 'option selectors');
  assert.match(c, /id: `in-\$\{p\.id\}`, class: 'num' \+ \(bad \? ' bad' : ''\), type: 'text', inputmode: 'decimal', disabled: locked,/, 'number fields');
  assert.match(c, /disabled: locked \|\| \(dir > 0 \? v >= p\.max : v <= p\.min\),/, '− and +');
  assert.match(c, /h\('span', \{ class: 'rangebar', title: rangeTip\(p, locked\) \}/, 'the bar\'s tooltip');
  assert.match(src, /import \{[^}]*\brangeTip\b[^}]*\} from '\.\/model\.js';/);
  assert.equal(src.split('Click or drag to set.').length, 1, 'the bar\'s text lives in model.js (rangeTip) now');
  const t = body('tyrePicker');
  assert.match(t, /const locked = setupLocked\(\);/);
  assert.match(t, /h\('select', \{ id: 'compound', disabled: locked, onchange:/, 'Tyres fitted');
  const e = body('renderEditor');
  assert.match(e, /const locked = setupLocked\(\);/);
  assert.match(e, /h\('button', \{ type: 'button', class: 'reset', disabled: locked, title: tr\('Back to \{0\}', format\(p, S\.current\.base\[p\.id\]\)\)/, 'reset');
  assert.match(e, /el\.classList\.toggle\('locked', locked\);/);
  // the focus goes back to the field that had it, never into a disabled one
  assert.match(e, /if \(focused && !locked\) document\.getElementById\(focused\)\?\.focus\(\);/);
  assert.doesNotMatch(e, /if \(focused\) document/);
});

test('drive round 65: the editor\'s head while locked: the locked line replaces the how-to sentence, the rest stays', () => {
  const e = body('renderEditor');
  const LOCKED = 'The setup is locked while a run is loaded. Close the run to change it.';
  // one key per sentence, joined by sentences (a space between them in English)
  const LOCKED_KEYS = "sentences(tr('The setup is locked while a run is loaded.'), tr('Close the run to change it.'))";
  assert.equal(`${'The setup is locked while a run is loaded.'} ${'Close the run to change it.'}`, LOCKED);
  assert.equal(src.split(LOCKED_KEYS).length, 2, 'the exact text, once');
  assert.ok(e.includes("!locked && tr('Type a value or use − and + (Shift for ten steps, arrow keys in a field).')"), 'the how-to only while not locked');
  assert.ok(e.includes(`...(locked ? [h('p', { class: 'cap lockline' }, ${LOCKED_KEYS})] : [])`), 'a line of its own');
  const head = e.indexOf("S.current.kind === 'default' ? tr(\"The game's default setup, ACR {0}.\", S.data.gameVersion)");
  const lock = e.indexOf(LOCKED_KEYS), changedLine = e.indexOf("h('p', { class: 'cap changedline' }");
  assert.ok(head > 0 && lock > head && changedLine > lock, 'the first sentence, the locked line, then the changed line');
  assert.match(e, /S\.current\.kind === 'run' \? tr\('From the run file\.'\)/);
  assert.match(e, /!diff\.size \? '' : diff\.size > 1 \? tr\('\{0\} values changed\.', diff\.size\) : tr\('\{0\} value changed\.', diff\.size\)/);
  // a small notice box in the page's orange (--slide), not the colour of errors
  const rule = css.match(/\.cap\.lockline\{([^}]*)\}/);
  assert.ok(rule, '.cap.lockline');
  assert.match(rule[1], /(?:^|;)color:var\(--slide\)(?:;|$)/, 'text');
  assert.match(rule[1], /font-weight:600/);
  assert.match(rule[1], /font-size:13\.5px/);
  assert.match(rule[1], /line-height:1\.4/);
  assert.match(rule[1], /border-left:3px solid var\(--slide\)/, 'left border only');
  assert.doesNotMatch(rule[1], /(?:^|;)border:/);
  assert.match(rule[1], /background:color-mix\(in srgb, var\(--slide\) 12%, transparent\)/, 'the wash');
  assert.match(rule[1], /padding:7px 10px/);
  assert.match(rule[1], /border-radius:2px/);
  assert.match(rule[1], /display:inline-block/, 'as wide as its text');
  assert.match(rule[1], /margin:2px 0 12px/);
  assert.doesNotMatch(rule[1], /warn/);
  assert.match(css, /\/\*[^*]*--slide[^*]*\*\/\s*\.edhead \.cap\.lockline/, 'a comment says why --slide');
});

test('drive round 65: the lock goes on and off with the run, the editor drawn again at both; the gearing is read again at Close', () => {
  // S.replay is set in useReplay only, and cleared in Close (and where a run that cannot be shown is dropped)
  assert.deepEqual(askers('S.replay = {'), ['useReplay']);
  const use = body('useReplay');
  const set = use.indexOf('S.replay = {'), errors = use.indexOf('S.errors = {};'), drawn = use.lastIndexOf('renderAll();');
  assert.ok(set > 0 && errors > set && drawn > errors, 'an unfinished text\'s error is dropped, then the editor is drawn locked');
  assert.match(src, /\nfunction renderAll\(\) \{[^]*?renderEditor\(\);/);
  const close = body('closeReplay');
  const cleared = close.indexOf('S.replay = null;'), applied = close.indexOf('applyGearing(rec);');
  const shared = close.indexOf('if (!standIn) { rememberCurrent(); shareGearing(); }'), redrawn = close.lastIndexOf('renderAll();');
  assert.ok(cleared > 0 && applied > cleared && shared > applied && redrawn > shared, 'unlocked, the shared gearing applied as at the start, then drawn');
  assert.equal(close.split('applyGearing(').length, 2, 'applied once, after the lock is off');
  // nothing else unlocks: playing, pausing and picking another setup leave S.replay alone
  for (const name of ['pick', 'togglePlay', 'renderList']) assert.doesNotMatch(body(name), /S\.replay = /, name);
});

test('drive round 65: a locked field looks locked but reads as before; the changed mark stays', () => {
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim().split(',').map(s => s.trim()), m[2]]);
  const rule = sel => rules.filter(([s]) => s.includes(sel)).map(([, b]) => b).join(';');
  const num = rule('.num:disabled');
  assert.match(num, /cursor:default/);
  assert.match(num, /background:transparent/, 'a quieter background');
  assert.match(num, /opacity:1/);
  assert.match(num, /-webkit-text-fill-color:var\(--fg-strong\)/, 'the number keeps its colour');
  assert.doesNotMatch(num, /(?:^|;)color:/, 'the colour of .num stays');
  for (const sel of ['.pctl select:disabled', '.tyrectl select:disabled']) {
    const r = rule(sel);
    assert.match(r, /cursor:default/, sel);
    assert.match(r, /background:transparent/, sel);
    assert.match(r, /opacity:1/, sel);
    assert.match(r, /color:var\(--fg\)/, sel);
  }
  assert.match(rule('.editor.locked .rangebar'), /cursor:default/, 'the bar: no pointer look');
  assert.match(rule('.reset:disabled'), /cursor:default/);
  assert.match(rule('.stepbtn:disabled'), /cursor:default/);
  // nothing of the lock hides the changed mark or the bar's position
  for (const [sels, b] of rules) {
    if (sels.some(s => s.includes('.locked') || s.includes(':disabled'))) assert.doesNotMatch(b, /display:none|visibility:hidden/, sels.join(','));
  }
  assert.match(css, /\.prow\.changed \.plabel::after\{/);
});

test('drive round 65: the README says the values are locked while a run is loaded', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('then calipers, then pads) follow it. While a run is loaded the values are locked; **Close** the run to change them.'));
});

test('drive round 145: every download of records passes the seconds the index said the app keeps', () => {
  assert.equal([...src.matchAll(/\btelemetryRecords\(/g)].length, 2);
  // the list: the index it just read (RL.keepSeconds is set after the overviews); loading a run: the one kept from it
  // (round 148 part D: with graphics when the index names its bytes, before the keepSeconds)
  assert.match(body('openReplayList'), /telemetryRecords\(\{ stretch: s\.id, every: 100,\s*\.\.\.\(graphicsBytes \? \{ graphics: true \} : \{\}\), keepSeconds: index\.keepSeconds \}\)/);
  const load = body('loadRun');
  const call = load.slice(load.indexOf('telemetryRecords('), load.indexOf('onProgress:', load.indexOf('telemetryRecords(')));
  assert.match(call, /\bkeepSeconds: RL\.keepSeconds, $/);
});

test('the sentence of an empty list comes from what the app says it keeps, not from a fixed number', () => {
  assert.match(src, /noRunText\(RL\.keepSeconds\)/);
  assert.match(src, /import \{[^}]*\bnoRunText\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(src, /RL\.keepSeconds = index\.keepSeconds/);
  assert.ok(!src.includes('keeps the last 15 minutes'));
  assert.ok(!src.includes('No run recorded yet.'), 'the sentence lives in telemetry.js');
});

test('drive round 77: a run of another car links to that cars page, from an index fetched once', () => {
  assert.match(src, /import \{[^}]*\botherCarLine\b[^}]*\} from '\.\/telemetry\.js'/);
  const list = body('replayList');
  // the line comes from the pure function, with this page's own slug, and the old text is not built here
  assert.match(list, /otherCarLine\(d\.carModel, [^,]+, slug\)/);
  assert.ok(!src.includes('replay is not available for this car yet.`'), 'the fallback sentence lives in telemetry.js');
  // a link is an ordinary one in the same tab to /<slug>/setups/, built from SITE like the page's fetches
  assert.match(list, /h\('a', \{ href: new URL\(`\$\{p\.slug\}\/setups\/`, SITE\)\.href \}, p\.text\)/);
  assert.ok(!/target:\s*'_blank'/.test(list));
  assert.ok(!/trackEvent\(/.test(list), 'the link is not tracked');
  // fetched once, through json(), the first time the list holds a run of another car; no error text, no retry
  assert.equal([...src.matchAll(/json\('setups-data\/replay-cars\.json'\)/g)].length, 1);
  const ask = body('askReplayCars');
  assert.match(ask, /if \(RC\.asked\) return;\s*RC\.asked = true;/);
  assert.match(ask, /json\('setups-data\/replay-cars\.json'\)\.then\(/);
  assert.match(ask, /renderReplayBar\(\)/, 'drawn again when it arrives');
  assert.ok(!/setTimeout|retry/i.test(ask));
  const other = list.slice(list.indexOf('d.carModel !== S.game.replay.carModel'));
  assert.ok(other.indexOf('askReplayCars()') > 0 && other.indexOf('askReplayCars()') < other.indexOf('otherCarLine('));
  // the fetch helper is the page's own, shared with boot()
  assert.match(src, /\nconst json = path => fetch\(new URL\(path, SITE\)\)/);
  assert.equal([...src.matchAll(/const json = path =>/g)].length, 1);
  // a link in that line looks like the page's other links
  assert.match(css, /\.replaylist li\.other a\{color:var\(--link-text\);text-decoration:underline;text-decoration-color:var\(--link-line\)\}/);
  // the two lines that stay
  // round 88: the first a key with its value
  assert.ok(src.includes("tr('This run was recorded with another car: {0}.', decoded.carModel)"));
  assert.ok(srcShown.includes("'Replay is not available for this car yet.'"));
});

test('drive round 77: the README says a run of another car is listed with a link to that car\'s page', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes("a run of another car is listed with a link to that car's page)"));
  assert.ok(!readme.includes('listed but cannot be loaded here'));
  assert.ok(readme.includes('`setups-data/replay-cars.json`'));
});

test('round 81: the player shows the length of the run after the stage name, worked out once per run', () => {
  const bar = shown(body('renderReplayBar'));
  assert.match(bar, /h\('span', \{ class: 'replaylen', id: 'replay-length', title: 'Length of this run' \}, distanceText\(R\.lengthM\)\)/);
  assert.match(bar, /distanceText\(R\.lengthM\) \? \[h\('span', \{ class: 'replaylen'/); // no element when there is no length
  assert.ok(bar.indexOf("class: 'replaystage'") < bar.indexOf("class: 'replaylen'") && bar.indexOf("class: 'replaylen'") < bar.indexOf("id: 'replay-save'"));
  assert.ok(bar.indexOf("id: 'replay-stage'") < bar.indexOf("class: 'replaylen'"));
  assert.match(body('useReplay'), /S\.replay\.lengthM = runLengthM\(cols\);/);
  assert.match(src, /import \{[^}]*\brunLengthM\b[^}]*\bdistanceText\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(css, /\.replaylen\{color:var\(--fg\);white-space:nowrap\}/);
  assert.doesNotMatch(tele.slice(tele.indexOf('export function sidewaysScore')), /dt <= SLIDE_HOLE_S/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes("Next to the stage's name the row shows how long the run is, in km."));
});

// ------------------------------------------------------------------ round 84: the weight bar (round 102: the panel's two)

test('drive round 84: the numbers of a weight bar, whole percents in fields of three characters that add up to 100', () => {
  // round 88: shareTexts gives the two numbers, each for a field of its own; round 102: the panel writes them at the ends
  // of its two weight bars without the field's spaces (updatePanel)
  const numbers = new Function(`${body('shareTexts')}\nreturn shareTexts;`)();
  assert.deepEqual(numbers(0), ['100%', '  0%']);
  assert.deepEqual(numbers(0.584), [' 42%', ' 58%']);
  assert.deepEqual(numbers(1), ['  0%', '100%']);
  assert.deepEqual(numbers(null), ['  —', '  —']);
  // the share's own is rounded, the other side's is 100 minus it, so they always add up to 100; the lengths never change
  for (let i = 0; i <= 1000; i++) {
    const [other, own] = numbers(i / 1000);
    assert.match(other, /^[ \d]{2}\d%$/);
    assert.match(own, /^[ \d]{2}\d%$/);
    assert.equal(Number(other.slice(0, 3)) + Number(own.slice(0, 3)), 100, `${i / 1000}`);
    assert.equal(Number(own.slice(0, 3)), Math.round(100 * (i / 1000)), `${i / 1000}`);
  }
  assert.match(body('updatePanel'), /const \[rearNum, frontNum\] = shareTexts\(front\), \[rightNum, leftNum\] = shareTexts\(left\);/);
  assert.ok(body('updatePanel').includes('putText(el, text.trim())'));
});

test('drive round 84 (round 102): the anti-roll bars\' line under the details: one text that wraps, adding nothing to their width, greyed off the setup; the old weight bar\'s styles gone', () => {
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const decl = (sel, prop) => {
    const m = rules.filter(([s]) => s.split(',').map(x => x.trim()).includes(sel)).map(([, b]) => b.match(new RegExp(`(?:^|;)${prop}:([^;]+)`))).find(Boolean);
    return m && m[1].trim();
  };
  const line = '.readout .arbline';
  // fix 1: one text, a block that wraps it; the flex row that set the old weight bar beside the text is gone
  for (const prop of ['display', 'flex-wrap', 'align-items', 'column-gap', 'row-gap']) assert.equal(decl(line, prop), undefined, prop);
  assert.equal(decl(line, 'width'), '0');
  assert.equal(decl(line, 'min-width'), '100%');
  assert.equal(decl(line, 'font'), '11px "SF Mono",Menlo,Consolas,monospace', 'monospace, as before');
  assert.match(body('detailCells'), /const arb = h\('p', \{ class: 'arbline' \}\);/);
  assert.ok(body('drawReadout').includes("putText(cells.arb, tr('Anti-roll bars: front {0}, rear {1}', kn(arb.front), kn(arb.rear)));"));
  assert.ok(rules.some(([s, b]) => s.split(',').map(x => x.trim()).includes('.readout.offsetup .arbline') && b.includes('opacity:.55')));
  // the old table's travel bars and weight bar: no rule and no class left
  const gone = /\.(wshare|wbar|wtext|wnum|wrear|wfront|tbar|tnow|trest|tzone|tnum)\b/;
  assert.ok(!rules.some(([s]) => gone.test(s)), 'no rule');
  assert.ok(!/class: '(wshare|wbar|wtext|wnum|tbar|tnow|trest|tzone|tnum)\b/.test(src), 'no element');
});

// ------------------------------------------------------------------ round 84c: each help text in the help of the thing it explains

const VIEW_HELP_FLOOR = "The shape of the floor under the car is approximated from the game's data."
  + ' The physics simulation takes it into account.';
const VIEW_HELP_REST = [
  'Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset. Keys: W A S D turn the view, Q zooms out, E zooms in.',
  'The car weighs what it does in the game, with 46 litres of fuel and the driver and co-driver aboard (drawn where they sit), so it rests as low as it does there: heavier and lower than the car\'s own data says.',
  'Grab a dot over a wheel, or anywhere on the dashed centre line, and drag to move the suspension.',
  // drive round 113: the floor's paragraph, the same in both modes, just before the anti-roll bar's line
  VIEW_HELP_FLOOR,
  'The bold white U across each axle is its anti-roll bar.',
];
// follow-up 1: the anti-roll bar's line is the last in both modes (app.css mutes a help panel's last line)
const VIEW_HELP_RUN = [
  // drive round 136: the click sentence between the two
  'Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset. Click the view to play or pause. Keys: W A S D turn the view, Q zooms out, E zooms in.',
  VIEW_HELP_REST[1],
  'The lines in front of the car are the tracks of the front wheels. The lines behind the car are the tracks of the rear wheels.',
  'The fainter lines beside the tracks continue the ground 0.75 m to each side, with the slope under each wheel.',
  // drive round 154: the two new colours and the checkboxes that show or hide them
  'A track is blue where its wheel is in the air, and red where the wheel is on its bump stop. A track is pink where the bump stop of its wheel is fully pressed in. Both tracks are yellow where the body of the car hits something. The timeline marks the same places. The checkboxes under the timeline show or hide these colours.',
  // drive round 157: a click on a track
  'Click a track to jump to that place. A dot on the track shows the place.',
  'Violet arrow: the car\'s total acceleration, from braking or speeding up together with cornering. It points the way the tyres push the car. The number at its tip is its size in g.',
  'Blue arrow: the direction the car moves in. The number at its tip is the slide angle: the angle between where the car points and where it moves.',
  // task 39 (fix round 2): the hit arrow
  'Yellow arrow pointing into the car: a hit on the body. It shows the direction of the push, and it is longer when the hit changed the car\'s speed more. '
    + 'The number next to it is the force of the hit, spread evenly over the time the hit lasts. Sliding along a wall also pushes the car backwards, so the '
    + 'arrow then comes from the side and the front.',
  VIEW_HELP_FLOOR,
  VIEW_HELP_REST[4],
];

/** showHelp, toggleHelp, startSim and startReplay run on stand-ins of the page: the panel, its button, the storage,
 *  S, SIM and RP. h builds { tag, attrs, kids }; a paragraph's text is its string children joined. */
function viewHelpPage() {
  const h = (tag, attrs, ...kids) => ({ tag, attrs, kids });
  const panel = { hidden: true, kids: [], replaceChildren(...k) { this.kids = k; } };
  const btnAttrs = {}, btn = { setAttribute: (k, v) => { btnAttrs[k] = v; } };
  const $ = sel => ({ '#simhelp': panel, '#helpbtn': btn })[sel];
  const kept = {}, localStorage = { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  const S = { replay: null, measures: {} }, SIM = { on: false }, RP = { on: false }, view = {};
  const fns = ['showHelp', 'toggleHelp', 'startSim', 'startReplay'].map(body).join('\n');
  const page = pageFunction('h', '$', 'localStorage', 'S', 'SIM', 'RP', 'view',
    `const stopSim = () => { SIM.on = false; };\nconst fitHelps = () => {};\nconst requestAnimationFrame = () => 1;\nconst simFrame = null, replayFrame = null;\n${fns}\nreturn { showHelp, toggleHelp, startSim, startReplay };`)(h, $, localStorage, S, SIM, RP, view);
  const lines = () => panel.kids.map(p => { assert.equal(p.tag, 'p'); return p.kids.join(''); });
  return { ...page, panel, btnAttrs, kept, S, SIM, RP, lines };
}

test('drive round 84c: the 3D view\'s help, rendered: four lines without a run, eight with one (round 94: nine; round 102: eight, the pedals paragraph gone; round 113: five and nine, the floor\'s paragraph), in the order and words approved', () => {
  const p = viewHelpPage();
  p.showHelp(true);
  assert.deepEqual(p.lines(), VIEW_HELP_REST);
  assert.equal(p.panel.hidden, false);
  p.S.replay = {};
  p.showHelp(true);
  assert.deepEqual(p.lines(), VIEW_HELP_RUN);
  // closed, the panel holds the lines of the mode now all the same
  p.showHelp(false);
  assert.equal(p.panel.hidden, true);
  assert.deepEqual(p.lines(), VIEW_HELP_RUN);
  p.S.replay = null;
  p.showHelp(false);
  assert.deepEqual(p.lines(), VIEW_HELP_REST);
  // the litres are written in the source as before, not worked out (round 88: in the one key of the sentence)
  assert.ok(body('showHelp').includes("tr(\"The car weighs what it does in the game, with 46 litres of fuel and the driver and co-driver aboard (drawn"));
});

test('drive round 84c: loading and closing a run with the 3D view\'s help open switches its lines', () => {
  const p = viewHelpPage();
  p.startSim(); // the page without a run: the help as stored, none stored is closed
  assert.equal(p.panel.hidden, true);
  p.toggleHelp(); // opened
  assert.equal(p.panel.hidden, false);
  assert.equal(p.kept['acr-setup-studio-pushhelp'], 'shown');
  assert.deepEqual(p.lines(), VIEW_HELP_REST);
  // a run is loaded (useReplay sets S.replay, then renderAll starts the replay): the panel closes as before, and
  // its lines are the replay's at once, so the ? opens the right ones
  p.S.replay = {};
  p.startReplay();
  assert.equal(p.panel.hidden, true);
  assert.equal(p.btnAttrs['aria-expanded'], 'false');
  assert.deepEqual(p.lines(), VIEW_HELP_RUN);
  p.toggleHelp();
  assert.equal(p.panel.hidden, false);
  assert.deepEqual(p.lines(), VIEW_HELP_RUN);
  // the run is closed with the help open (closeReplay: RP.on off, S.replay null, then renderAll starts press and lift)
  p.RP.on = false;
  p.S.replay = null;
  p.startSim();
  assert.equal(p.panel.hidden, false, 'open, as stored');
  assert.deepEqual(p.lines(), VIEW_HELP_REST);
  // the page does those steps in that order: S.replay set before useReplay closes the help, and null before
  // closeReplay's renderAll, which starts the replay or press and lift by S.replay
  const use = body('useReplay');
  assert.ok(use.indexOf('S.replay = {') >= 0 && use.indexOf('S.replay = {') < use.indexOf('showHelp(false);'));
  const close = body('closeReplay');
  assert.ok(close.indexOf('S.replay = null;') >= 0 && close.indexOf('S.replay = null;') < close.indexOf('renderAll();'));
  assert.match(body('renderAll'), /if \(S\.replay\) startReplay\(\);\s*else startSim\(\);/);
});

test('drive round 84c: the timeline\'s help is its six lines (drive round 154: ten), in order, without the three that moved to the 3D view\'s', () => {
  const b = shown(body('renderReplayBar'));
  const help = b.slice(b.indexOf("id: 'replay-help'"), b.indexOf('updateReplayControls();'));
  const lines = [...help.matchAll(/h\('p', \{\}, (?:h\('span', \{ class: 'swatch (\w+)' \}\), )?'((?:[^'\\]|\\.)*)'\)/g)].map(m => [m[1] ?? '', m[2]]);
  assert.deepEqual(lines, [
    ['', 'The timeline is the whole run, from start to end. The vertical line is the time shown now.'],
    ['', 'Grey shape: how far the suspension is pressed in, for the wheel that is pressed in the most. Higher means further in.'],
    ['air', 'Along the top: a wheel is in the air.'],
    ['bump', 'Along the bottom: a wheel is on its bump stop, with the setup selected here.'],
    // drive round 154: the two new marks, each after the line of the checkbox that shows it
    ['', 'The Stops and Air checkboxes turn these two on.'], // drive round 157 (C): two checkboxes
    ['end', 'Along the bottom: the bump stop of a wheel is fully pressed in, with the setup selected here. It cannot push back any harder.'],
    ['hit', 'Above the bottom row: the body of the car hits something, the ground or an obstacle. The page finds it from a push on the car that does not come through the tyres.'],
    ['', 'The Bottoming out and Body hits checkboxes turn these marks off.'],
    ['slide', 'Orange: the best slides of the stage, the same as on the map. The Slides checkbox on the map turns them on.'],
    ['', 'Scroll over the timeline to zoom in and out. Shift and scroll moves it, and so does a drag with the right mouse button.'],
  ]);
  assert.equal([...help.matchAll(/h\('p'/g)].length, 10, 'no other line');
  for (const gone of ['ground lines', 'two bars next to the car', 'tracks of the front wheels', 'arrow']) assert.ok(!help.includes(gone), gone);
});

test('drive round 84c: what the new lines say is what the view draws', () => {
  const v3 = readFileSync(new URL('../js/setups/view3d.js', import.meta.url), 'utf8');
  const tel = readFileSync(new URL('../js/setups/telemetry.js', import.meta.url), 'utf8');
  // blue: the direction of travel and a wheel in the air (--accent); red: the bump stop (--warn); the g its own (--garrow)
  assert.match(v3, /travel: col\('--accent'\), accel: col\('--garrow'\)/);
  assert.match(v3, /air: col\('--accent'\), bump: col\('--warn'\)/);
  // the g arrow along (lat, long), lat to the car's left where the path bends to the left; its label the size in g
  assert.match(v3, /tip = \[lat \* ACCEL_M_PER_G, 0, long \* ACCEL_M_PER_G\]/);
  assert.match(tel, /k = 0 lateral \(positive: the path bends to the left\)/);
  assert.match(v3, /return \{ text: `\$\{g\.toFixed\(2\)\} g`/);
  // the travel arrow's label: the slide angle in whole degrees
  assert.match(v3, /return \{ text: `\$\{Math\.round\(scene\.travel\.angle\)\}°`/);
  assert.match(body('drawMoment'), /travel: motion, accel: g,/);
});

// ------------------------------------------------------------------ round 84c follow-up 1

test('drive round 94: the 3D view\'s help says what the ground beside the tracks is, in a replay only, right after the tracks; its 0.75 is GROUND_BESIDE_M', () => {
  const sentence = 'The fainter lines beside the tracks continue the ground 0.75 m to each side, with the slope under each wheel.';
  const p = viewHelpPage();
  p.showHelp(true);
  assert.ok(!p.lines().includes(sentence), 'not without a run');
  p.S.replay = {};
  p.showHelp(true);
  const lines = p.lines();
  assert.equal(lines.filter(l => l === sentence).length, 1, 'once in a replay');
  assert.equal(lines[lines.indexOf(sentence) - 1], VIEW_HELP_RUN[2], 'right after the two sentences of the tracks');
  // its own key, written out (not put in from the constant), and the number the page draws with
  assert.ok(body('showHelp').includes(`tr('${sentence}')`));
  const constant = src.match(/\nconst GROUND_BESIDE_M = ([\d.]+);/);
  assert.ok(constant, 'GROUND_BESIDE_M');
  assert.equal(Number(sentence.match(/ ([\d.]+) m to each side/)[1]), Number(constant[1]));
  // the Japanese says the same number, half width, a half-width space before m
  const ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  assert.ok(ja[sentence].includes(`${constant[1]} m`), ja[sentence]);
  // and so does the Spanish, the number written as the code writes it
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8'));
  assert.ok(es[sentence].includes(` ${constant[1]} m `), es[sentence]);
});

test('drive round 84c follow-up 1: the anti-roll bar\'s line is the 3D view\'s last line in both modes, the one app.css mutes', () => {
  assert.match(css, /\.simhelp p:last-child\{margin:0;color:var\(--muted-text\)\}/);
  const p = viewHelpPage();
  p.showHelp(true);
  assert.equal(p.lines().at(-1), 'The bold white U across each axle is its anti-roll bar.');
  p.S.replay = {};
  p.showHelp(true);
  assert.equal(p.lines().at(-1), 'The bold white U across each axle is its anti-roll bar.');
  assert.ok(!p.lines().slice(0, -1).includes('The bold white U across each axle is its anti-roll bar.'), 'once');
});

/** A box help panel's lines, from the layout's source: from `id: '<id>'` to the next `id: '` of another element. */
function boxHelpLines(id, until) {
  const l = shown(body('layout'));
  const panel = l.slice(l.indexOf(`id: '${id}', hidden: true`), l.indexOf(until, l.indexOf(`id: '${id}', hidden: true`)));
  assert.ok(panel.length > 0, id);
  const lines = [...panel.matchAll(/h\('p', \{\}, '((?:[^'\\]|\\.)*)'\)/g)].map(m => m[1].replace(/\\'/g, "'"));
  assert.equal([...panel.matchAll(/h\('p'/g)].length, lines.length, `${id}: every line is plain text`);
  return lines;
}

test('drive round 84c follow-up 1: the map\'s help is its seven lines, the Slides checkbox\'s straight after the orange edge\'s', () => {
  assert.deepEqual(boxHelpLines('map-help', "id: 'susptab'"), [ // round 99: the suspension chart's tab comes next
    'Map colours: red where the car slows down, green where it speeds up.',
    'Orange edge on the line: the best slides of the stage, 7 at most. The stronger the colour, the higher that slide\'s score.',
    'Slides: this checkbox shows or hides the orange edge.',
    'Click the line on the map to jump to that place.',
    'Scroll over the map to zoom in and out.',
    'Drag with the right mouse button to move the map.',
    'Double-click an empty place on the map to put the car back in the middle.',
  ]);
  // the checkbox it names: Slides, on the map, drawing the orange edge
  assert.match(body('layout'), /id: 'mapslides'[^]*?'Slides'\)/);
  assert.match(body('drawMap'), /getElementById\('mapslides'\)\?\.checked/);
});

test('drive round 84c follow-up 1: the G chart\'s help is its two lines, the axes first; up is speeding up, left a left turn', () => {
  assert.deepEqual(boxHelpLines('gg-help', "id: 'slidetab'"), [
    'The chart shows the g on the car. Left and right is sideways g, up is speeding up, down is braking.',
    'Double-click the G chart to clear the part you have played.',
    // drive round 147: the scale set with the mouse wheel, and Auto
    'Turn the mouse wheel over the G chart to change its scale in steps of 0.5 g. Auto goes back to the scale that fits the run.',
  ]);
  // round 101: the canvas's own title is gone (the tooltip shows the value under the mouse); the help holds what it said
  assert.ok(!shown(body('layout')).includes("'Sideways g across, forward g up (braking is down). Double-click to clear.'"));

  // what the chart draws: ggXY puts positive long (accelerating, gAt) up and positive lat (a left turn) left
  const ggXY = new Function('ggClamp', `${src.slice(src.indexOf('const ggXY = '), src.indexOf('\n};\n', src.indexOf('const ggXY = ')) + 3)}\nreturn ggXY;`)((lat, long) => [lat, long]);
  const [cx, cy] = ggXY(0, 0, 200, 200, 1);
  assert.ok(ggXY(0, 0.5, 200, 200, 1)[1] < cy, 'speeding up: up');
  assert.ok(ggXY(0, -0.5, 200, 200, 1)[1] > cy, 'braking: down');
  assert.ok(ggXY(0.5, 0, 200, 200, 1)[0] < cx, 'a left turn: left');
  assert.ok(ggXY(-0.5, 0, 200, 200, 1)[0] > cx, 'a right turn: right');
  assert.match(body('drawGG'), /ggXY\(pts\.lat\[p\], pts\.long\[p\], W, H, edge\)/);
  assert.match(body('drawGG'), /const now = gAt\(R\.cols, gg\.index\), \[x, y\] = ggXY\(now\.lat, now\.long, W, H, edge\)/);
});

// ------------------------------------------------------------------ round 84 follow-up 1: the weight bar averaged in a replay

test('drive round 84 follow-up 1: in a replay the weight bars get the shares around the record drawn; press and lift their own', () => {
  const d = body('drawMoment');
  // the corners keep the moment's own loads (the details' Tyre column), the bars get the shares over WEIGHT_WINDOW_S
  assert.ok(d.includes('snap.push({ w, side: wh.side, fromRest: wh.travel - M.m.travel, tyre: wh.load,'), 'the Tyre column: the moment\'s load');
  // round 98: through drawReadout, which also takes the left share, from the same window
  assert.ok(d.includes('  const weight = [R.cols.t, R.cols.wheelLoad, mo.index, WEIGHT_WINDOW_S];\n'));
  assert.ok(d.includes('  drawReadout(snap, arb, frontShareAround(...weight), leftShareAround(...weight));\n'));
  assert.equal(d.split('drawReadout(').length, 2, 'drawn once');
  // from the run and the record only: nothing kept from frame to frame
  const call = d.match(/const weight = \[([^\]]*)\]/)[1];
  assert.doesNotMatch(call, /RP\.|R\.time|lastReadout/);
  // press and lift, and the car at rest: no share given, so the bars show the corners' own (updatePanel)
  assert.ok(src.includes('  drawReadout(snap, SIM.sim.arbForce);\n'));
  assert.match(body('updatePanel'), /if \(front === undefined\) front = frontShare\(snap\);\n {2}if \(left === undefined\) left = leftShare\(snap\);/);
  for (const name of ['setReadoutOpen', 'setReadoutDetails']) assert.ok(body(name).includes('drawReadout(...lastReadout);'), name);
  // round 102: drawReadout is the one entry, on every car
  const r = body('drawReadout');
  assert.match(r, /^\nfunction drawReadout\(snap, arb, front, left\) \{/);
  assert.ok(r.includes('lastReadout = [snap, arb, front, left];'), 'kept for the redraw in the other unit, and open or collapsed');
  // the window is the one constant, used in this one place; round 100: and by the weight trail, whose points are the dot's
  assert.equal(src.replace(/\/\/[^\n]*/g, '').split('WEIGHT_WINDOW_S').length - 1, 3, 'imported, and used here and by the weight trail (comments aside)');
  assert.ok(body('trailState').includes('weightPoints(R.cols, WEIGHT_WINDOW_S)'), 'the weight trail: the same window');
  assert.doesNotMatch(src, /frontShareAround\([^)]*\b0\.\d/, 'no window written out');
});

test('drive round 84 follow-up 1: the share at a moment is the same after playing forward to it, backward to it and jumping to it', async () => {
  const { WEIGHT_WINDOW_S, frontShareAround, Axle } = await import('../js/setups/derived.js');
  const { buildReplay } = await import('../js/setups/replay.js');
  const { columns, playStep } = await import('../js/setups/telemetry.js');
  const cols = columns(readFileSync(new URL('./fixtures/replay-run.bin', import.meta.url)));
  const car = JSON.parse(readFileSync(new URL('../setups-data/lancia-stratos.game.json', import.meta.url), 'utf8')).car;
  const replay = buildReplay(cols, {
    car, axles: { front: new Axle(car, 'front'), rear: new Axle(car, 'rear') },
    setup: { front: { ring: 0.115, k: 35000, rod: 0 }, rear: { ring: 0.118, k: 35000, rod: 0 } },
    tyres: { front: car.compounds.GravelHard.front.tyre, rear: car.compounds.GravelHard.rear.tyre },
  });
  // the page's own expression, run on the moment the replay gives for a time
  // round 98: the window's arguments in their own line, the front share from them
  const args = body('drawMoment').match(/const weight = (\[[^\]]*\]);/)[1];
  assert.match(body('drawMoment'), /drawReadout\(snap, arb, frontShareAround\(\.\.\.weight\), /);
  const shareAt = new Function('R', 'mo', 'frontShareAround', 'WEIGHT_WINDOW_S', `return frontShareAround(...${args});`);
  const R = { cols };
  const at = time => shareAt(R, replay.at(time), frontShareAround, WEIGHT_WINDOW_S);
  const start = cols.t[0], end = cols.t[cols.n - 1];
  for (const target of [3.03, 17.5, 30, 41.27, end]) {
    // played forward at 60 frames a second from the start, and backward from the end, each frame drawn
    let time = start, seen = [];
    while (time < target) { seen.push(at(time)); time = Math.min(target, playStep(time, 1 / 60, 1, 1, start, end).time); }
    const forward = at(time);
    time = end;
    while (time > target) { seen.push(at(time)); time = Math.max(target, playStep(time, 1 / 60, -1, 1, start, end).time); }
    const backward = at(time);
    const jumped = at(target);
    assert.ok(seen.length > 0);
    assert.equal(forward, jumped, `${target}: forward`);
    assert.equal(backward, jumped, `${target}: backward`);
    assert.ok(typeof jumped === 'number' && jumped > 0 && jumped < 1, `${target}: ${jumped}`);
  }
  // the calculation holds nothing between calls: weightShares' source runs alone, with only its arguments
  // (frontShareAround reads it, kept per load column), and gives what the page reads
  const src2 = readFileSync(new URL('../js/setups/derived.js', import.meta.url), 'utf8');
  const fn = src2.slice(src2.indexOf('export function weightShares('), src2.indexOf('\n}\n', src2.indexOf('export function weightShares(')) + 2);
  const alone = new Function(`${fn.replace('export ', '')}\nreturn weightShares;`)()(cols.t, cols.wheelLoad, 0.5);
  for (const i of [0, 100, 500, cols.n - 1]) assert.equal(alone.front[i], frontShareAround(cols.t, cols.wheelLoad, i, 0.5));
});

// ------------------------------------------------------------------ round 89: the view's checkboxes in a row of their own

/**
 * The arguments of the call whose opening parenthesis is at `at` in `code`, split at its own commas, each without the
 * comments before it. Strings and comments are stepped over, so a comma, a bracket or an apostrophe in them counts for
 * nothing.
 */
function callArgs(code, at) {
  const args = [];
  let depth = 0, start = at + 1;
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') { i = code.indexOf('\n', i); continue; }
    if (c === "'" || c === '"' || c === '`') {
      for (i++; code[i] !== c; i++) if (code[i] === '\\') i++;
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth === 0) { args.push(code.slice(start, i)); break; }
    else if (c === ',' && depth === 1) { args.push(code.slice(start, i)); start = i + 1; }
  }
  return args.map(a => a.replace(/^\s*(?:\/\/[^\n]*\s*)*/, '').trim()).filter(Boolean);
}

test('drive round 89: the top right of the view holds, in this order, a row of the four view buttons, a row of the checkboxes (round 97: three, Angles ×10 gone), then the map (round 99: then the suspension chart\'s tab and box)', () => {
  const l = body('layout');
  const open = "h('div', { class: 'viewctl' },";
  assert.equal(l.split(open).length, 2, 'one top .viewctl');
  const [tag, props, ...kids] = callArgs(l, l.indexOf(open) + 1);
  assert.deepEqual([tag, props], ["'div'", "{ class: 'viewctl' }"]);
  assert.equal(kids.length, 6, 'three rows, the map and (round 99) the suspension chart\'s tab and box, nothing else');
  // a call of h: its tag, its props and its children
  const parts = code => { const [t, p, ...c] = callArgs(code, code.indexOf('(')); return { t, p, c }; };
  const [buttons, checks, spring, map, tab, box] = kids.map(parts);
  // the first row: the four view buttons only
  assert.deepEqual([buttons.t, buttons.p], ["'div'", "{ class: 'viewrow' }"]);
  assert.equal(buttons.c.length, 1);
  assert.match(buttons.c[0], /^\.\.\.\['three', 'front', 'side', 'top'\]\.map\(v => h\('button', /);
  // the second row: the checkboxes, each a label.exag with its input, in the order of before
  assert.deepEqual([checks.t, checks.p], ["'div'", "{ class: 'viewrow' }"]);
  for (const label of checks.c) assert.match(label, /^h\('label', \{ class: 'exag'/, label);
  assert.deepEqual(checks.c.map(c => c.match(/h\('input', \{ type: 'checkbox', id: '([^']+)'/)?.[1]), ['float', 'units', 'nodamp']);
  // fix round 2 of round 164: Spring only alone in a row of its own, right under the checkboxes
  assert.deepEqual([spring.t, spring.p], ["'div'", "{ class: 'viewrow' }"]);
  assert.equal(spring.c.length, 1);
  assert.equal((spring.c[0].match(/type: 'checkbox'/g) ?? []).length, 1, 'the only control in its row');
  assert.equal(kids.indexOf(kids[1]) + 1, kids.indexOf(kids[2]), 'the next sibling of the row holding #units');
  assert.match(spring.c[0], /^h\('label', \{ class: 'exag'[^\n]*\n\s*h\('input', \{ type: 'checkbox', id: 'springonly', /);
  // then the map's box
  assert.equal(map.t, "'div'");
  assert.match(map.p, /^\{ class: 'replaymapbox', id: 'replaymapbox', hidden: true \}$/);
  // round 99: under it, the suspension chart's tab and box
  assert.deepEqual([tab.t, box.t], ["'button'", "'div'"]);
  assert.match(tab.p, /class: 'charttab', id: 'susptab', hidden: true/);
  assert.match(box.p, /^\{ class: 'replaysuspbox', id: 'replaysuspbox', hidden: true \}$/);
});

// ------------------------------------------------------------------ round 99: the suspension chart

test('drive round 99: the suspension chart\'s box is built in layout under the map, with its exact texts, keys and help', () => {
  const l = shown(body('layout'));
  // in the map's column (.viewctl), straight after the map's box: its tab, then its box (round 89's test holds the order)
  const box = l.slice(l.indexOf("id: 'susptab'"), l.indexOf("class: 'replayboxes'"));
  assert.ok(l.indexOf("id: 'replaymapbox'") < l.indexOf("id: 'susptab'") && l.indexOf("id: 'susptab'") < l.indexOf("class: 'replayboxes'"));
  // the tab: "▸ Suspension chart", its event from its click only
  assert.ok(box.startsWith(`id: 'susptab', hidden: true, 'aria-expanded': 'false', 'aria-controls': 'replaysuspbox',
                  title: 'Show the suspension chart', 'aria-label': 'Show the suspension chart', onclick: () => { setChartOpen('susp', true); trackEvent('setups-suspension-chart-on'); } },
                  h('span', { class: 'sign' }, '▸'), ' Suspension chart'),`));
  assert.equal([...src.matchAll(/'setups-suspension-chart-on'/g)].length, 1, 'in the page once');
  // the box: the strip first, then the bar (Whole run, ?, size), the canvas, the help
  assert.match(box, /h\('div', \{ class: 'replaysuspbox', id: 'replaysuspbox', hidden: true \},\s*h\('button', \{ type: 'button', class: 'chartstrip', id: 'suspstrip', 'aria-expanded': 'true', 'aria-controls': 'replaysuspbox',\s*title: 'Hide the suspension chart', 'aria-label': 'Hide the suspension chart', onclick: \(\) => setChartOpen\('susp', false\) \}, '◂'\),\s*h\('div', \{ class: 'ggbar' \}/);
  const bar = box.slice(box.indexOf("class: 'ggbar'"), box.indexOf("h('canvas'"));
  assert.ok(bar.indexOf("id: 'suspwhole'") < bar.indexOf("'Whole stage'") && bar.indexOf("'Whole stage'") < bar.indexOf("id: 'susp-helpbtn'") && bar.indexOf("id: 'susp-helpbtn'") < bar.indexOf("id: 'suspsize'"));
  assert.match(bar, /checked: localStorage\.getItem\(SUSP_WHOLE_KEY\) !== 'hidden',\s*onchange: e => \{\s*localStorage\.setItem\(SUSP_WHOLE_KEY, e\.target\.checked \? 'shown' : 'hidden'\);\s*if \(RP\.susp\) RP\.susp\.cloudStale = true;\s*drawSusp\(\);/);
  assert.ok(bar.includes("'aria-controls': 'susp-help', 'aria-label': 'What the suspension chart shows', onclick: () => toggleBoxHelp('susp-helpbtn', 'susp-help') }, '?')"));
  assert.match(bar, /onclick: \(\) => setSuspSize\(!\$\('#replaysuspbox'\)\.classList\.contains\('big'\)\)/);
  // round 101: no title (the tooltip shows the value under the mouse), its label stays
  assert.match(box, /h\('canvas', \{ class: 'replaysusp', id: 'replaysusp', role: 'img',\s*'aria-label': 'Chart of the suspension travel used in the stage played so far' \}\)/);
  assert.deepEqual(boxHelpLines('susp-help', "class: 'replayboxes'"), [
    'The chart shows how much of its travel each wheel uses.',
    'Each bar is one wheel, seen from above with the front of the car at the top.',
    'Up is compressed, down is extended. The shaded ends are the bump stop at the top and the droop stop at the bottom.',
    'A wide row of dots: the wheel is often at that height. No dots: the wheel is never there.',
    'The time the car stands still is not counted.',
    'Double-click the chart to clear the part you have played.',
  ]);
  assert.ok(!/average/i.test(box), 'no visible text says average');
  // the three keys, the open state read with the others' rule (collapsed at first), Whole run ticked at first
  for (const k of ["SUSP_KEY = 'acr-setup-studio-suspchart'", "SUSP_WHOLE_KEY = 'acr-setup-studio-suspwhole'", "SUSP_SIZE_KEY = 'acr-setup-studio-suspsize'"]) assert.ok(src.includes(`const ${k};`), k);
  assert.match(src, /susp: \['susptab', 'suspstrip', SUSP_KEY, \(\) => drawSusp\(\)\]/);
  assert.match(l, /setSuspSize\(localStorage\.getItem\(SUSP_SIZE_KEY\) === 'big', false\);/);
  const size = shown(body('setSuspSize'));
  for (const t of ["'Make the chart bigger'", "'Make the chart smaller'", "'−'", 'SUSP_SIZE_KEY', 'drawSusp()']) assert.ok(size.includes(t), t);
  // the help panel is fitted like the others, opens down from the box with its right edge level, and closes with a run
  const list = pageFunction(`${src.match(/\nconst VIEW_HELPS = [^;]*;/)[0]}\nreturn VIEW_HELPS;`)();
  assert.deepEqual(list.find(([id]) => id === 'susp-help'), ['susp-help', 'down', 'right']);
  assert.match(body('closeBoxHelps'), /\['susp-helpbtn', 'susp-help'\]/);
  // double-click clears; the theme draws it again with every layer stale; the observer fits the helps when it resizes
  assert.match(l, /\$\('#replaysusp'\)\.addEventListener\('dblclick', clearSusp\);/);
  assert.match(l, /if \(RP\.susp\) RP\.susp\.baseStale = RP\.susp\.stale = RP\.susp\.cloudStale = true;[^\n]*\n\s*drawSusp\(\);\n\s*\}\);/);
  // css: the G chart's box and canvas sizes; past `.viewctl button` for the strip and the tab; greyed off the setup
  assert.equal(cssDecl('.replaysuspbox', 'pointer-events'), 'auto');
  assert.equal(cssDecl('.replaysuspbox', 'padding-left'), '15px');
  assert.equal(cssDecl('.replaysuspbox[hidden]', 'display'), 'none');
  assert.equal(cssDecl('.replaysusp', 'width'), '150px');
  assert.equal(cssDecl('.replaysusp', 'aspect-ratio'), '1');
  // (drive round 98 fix 1: the big size is the G chart's, held to the room fitSusp hands over: the next test)
  assert.equal(cssDecl('.replayggbox.big .replaygg', 'width'), 'min(300px, max(150px, calc(100cqw - 180px)))');
  assert.equal(cssDecl('.replaysuspbox.big .replaysusp', 'width'), 'max(150px, min(300px, calc(100cqw - 180px), var(--susp-room, 300px)))');
  assert.equal(cssDecl('.viewctl .chartstrip', 'padding'), '0');
  assert.equal(cssDecl('.viewctl .chartstrip', 'border'), '0');
  assert.equal(cssDecl('.viewctl .chartstrip', 'border-right'), '1px solid var(--line)');
  assert.equal(cssDecl('.viewctl .chartstrip', 'font'), cssDecl('.chartstrip', 'font'));
  assert.equal(cssDecl('.viewctl .charttab', 'padding'), cssDecl('.charttab', 'padding'));
  assert.equal(cssDecl('.replaysuspbox.offsetup .replaysusp', 'opacity'), cssDecl('.readout.offsetup .readsvg', 'opacity'));
  assert.equal(cssDecl('.replaysuspbox.offsetup .replaysusp', 'filter'), cssDecl('.readout.offsetup .readsvg', 'filter'));
});

test('drive round 98 fix 1: the suspension chart lies over the bottom right column, its help over both; big, it is held inside the view stage', () => {
  // the stacking: the box over .viewctl.viewopts (no z-index on either column), its help panel inside it; over the
  // table of values while its help is open, as the chart column is; #simhelp still over it
  assert.equal(cssDecl('.replaysuspbox', 'position'), 'relative');
  assert.equal(cssDecl('.replaysuspbox', 'z-index'), '2');
  assert.equal(cssDecl('.replaysuspbox:has(.boxhelp:not([hidden]))', 'z-index'), cssDecl('.replayboxes:has(.boxhelp:not([hidden]))', 'z-index'));
  for (const sel of ['.viewctl', '.viewctl.viewopts', '.viewopts .viewrow']) assert.equal(cssDecl(sel, 'z-index'), undefined, sel);
  assert.ok(Number(cssDecl('.boxhelp', 'z-index')) > 0 && Number(cssDecl('#simhelp', 'z-index')) > 3);
  // the room: from the box's top to 10 px above the stage's bottom, less the box's border and bar; written only when it
  // changes, with the chart drawn again for it; nothing while the box is hidden
  const props = {};
  let drawn = 0;
  const box = { hidden: false, getBoundingClientRect: () => ({ top: 222, height: 176 }),
    style: { getPropertyValue: k => props[k] ?? '', setProperty: (k, v) => { props[k] = v; } } };
  const canvas = { getBoundingClientRect: () => ({ height: 150 }) };
  let stageBottom = 540;
  const document = { getElementById: id => ({ replaysuspbox: box, replaysusp: canvas })[id], querySelector: s => (s === '.viewstage' ? { getBoundingClientRect: () => ({ bottom: stageBottom }) } : null) };
  const fit = pageFunction('document', 'drawSusp', `${src.match(/\nconst SUSP_STAGE_MARGIN = [^;]*;/)[0]}\n${body('fitSusp')}\nreturn fitSusp;`)(document, () => { drawn++; });
  fit();
  assert.equal(props['--susp-room'], '282px', '540 - 10 - 222 - (176 - 150)');
  assert.equal(drawn, 1);
  fit();
  assert.equal(drawn, 1, 'the same room: nothing written, nothing drawn');
  stageBottom = 400.6;
  fit();
  assert.equal(props['--susp-room'], '142px', 'a lower stage: less room, whole px down');
  stageBottom = 100;
  fit();
  assert.equal(props['--susp-room'], '0px', 'never below nothing (app.css keeps the small size)');
  box.hidden = true;
  stageBottom = 900;
  fit();
  assert.equal(props['--susp-room'], '0px', 'hidden: nothing done');
  assert.equal(drawn, 3);
  // fitted whenever the helps are, before them; and the map box, under which the box moves, is watched too
  assert.match(body('readoutResized'), /\n {2}fitSusp\(\);\n {2}fitHelps\(\);\n\}/);
  assert.match(body('readoutResized'), /\n {2}fitCharts\(\);[^\n]*\n {2}fitMap\(\);/);
  assert.match(body('layout'), /for \(const box of \['\.viewstage', '#replayggbox', '#replayslidebox', '#replaysuspbox', '#replaymapbox'\]\) resized\.observe\(\$\(box\)\);/);
});

test('drive round 99: the suspension chart is there only with a run (round 102: on every car), collapsed at first, opened from its tab', () => {
  const store = {}, ls = { setItem: (k, v) => { store[k] = v; }, getItem: k => store[k] ?? null };
  let focused = null;
  const el = id => ({ id, hidden: true, focus() { focused = id; } });
  const ids = ['replayggbox', 'ggtab', 'ggstrip', 'replayslidebox', 'slidetab', 'slidestrip', 'replaysuspbox', 'susptab', 'suspstrip'];
  const make = replay => {
    const els = Object.fromEntries(ids.map(id => [id, el(id)])), drawn = [];
    const f = new Function('document', 'localStorage', '$', 'S', 'GG_KEY', 'SLIDE_KEY', 'SUSP_KEY', 'drawGG', 'drawSlide', 'drawSusp', 'hideChartTip', 'fitCharts',
      `${src.match(/\nconst CHARTS = [^;]*;/)[0]}\n${src.match(/\nconst CHART_OPEN = [^\n]*\n/)[0]}\n${body('setChartOpen')}\n${body('showCharts')}\n`
      + 'return { setChartOpen, showCharts, CHART_OPEN };')(
      { getElementById: id => els[id] ?? null, activeElement: null }, ls, sel => els[sel.slice(1)], { replay },
      'acr-setup-studio-ggchart', 'acr-setup-studio-slidechart', 'acr-setup-studio-suspchart', () => drawn.push('gg'), () => drawn.push('slide'), () => drawn.push('susp'), () => {}, () => {});
    f.showCharts();
    return { ...f, els, drawn, susp: () => [els.replaysuspbox.hidden, els.susptab.hidden] };
  };
  // with a run: the tab, collapsed at first, beside the two other charts' tabs; no run: nothing
  const first = make({});
  assert.deepEqual(first.susp(), [true, false], 'in a replay: its tab');
  assert.deepEqual([first.els.ggtab.hidden, first.els.slidetab.hidden], [false, false], 'the two other charts are there');
  assert.deepEqual(make(null).susp(), [true, true], 'no run: neither');
  // nothing in it asks which car the page is: the same on every car
  assert.ok(!/\bslug\b/.test(body('showCharts')) && !/\bslug\b/.test(body('setChartOpen')));
  // opened from its tab: kept 'shown' under its key, drawn, the focus to its strip; collapsed: kept 'hidden', not drawn
  const p = make({});
  p.setChartOpen('susp', true);
  assert.equal(store['acr-setup-studio-suspchart'], 'shown');
  assert.deepEqual(p.susp(), [false, true]);
  assert.deepEqual(p.drawn, ['susp']);
  p.setChartOpen('susp', false);
  assert.equal(store['acr-setup-studio-suspchart'], 'hidden');
  assert.deepEqual(p.susp(), [true, false]);
  assert.deepEqual(p.drawn, ['susp'], 'nothing drawn when collapsed');
  assert.equal(focused, null);
  // kept open from before: open; anything else: collapsed
  store['acr-setup-studio-suspchart'] = 'shown';
  assert.equal(make({}).CHART_OPEN.susp, true);
  assert.deepEqual(make({}).susp(), [false, true]);
  store['acr-setup-studio-suspchart'] = 'yes';
  assert.equal(make({}).CHART_OPEN.susp, false);
  // round 102: drawMoment works its state out on every car, after the sideways chart's (no switch any more)
  const d = body('drawMoment');
  assert.ok(d.indexOf('drawSlide();') < d.indexOf('suspState(') && !src.includes('suspOn'));
  assert.equal([...src.matchAll(/\bsuspState\(/g)].length, 2, 'defined, and called by drawMoment only');
  assert.match(d, /const \[uFirst, uLast\] = ggSpan\(su\.time \?\? R\.time, R\.time, R\.cols\.t\[0\], su\.step, su\.starts\.length - 1\);\s*for \(let p = uFirst; p <= uLast; p\+\+\) markSusp\(su, p\);/);
  // the strip collapses without an event
  assert.ok(!body('setChartOpen').includes('trackEvent') && !body('showCharts').includes('trackEvent'));
});

test('drive round 99: suspLayout: the rows one dot high and the dots across a bar, at the small and the big size; the car\'s nose up', async () => {
  const { WHEELS } = await import('../js/setups/replay.js');
  const code = src.slice(src.indexOf('const suspLayout = '), src.indexOf('\n};\n', src.indexOf('const suspLayout = ')) + 3);
  const suspLayout = new Function('WHEELS', `${code}\nreturn suspLayout;`)(WHEELS);
  const small = suspLayout(150, 150), big = suspLayout(300, 300);
  assert.deepEqual([small.pitch, small.r, small.rows, small.most, small.barW, small.barH], [3, 1, 18, 19, 57, 54]);
  assert.deepEqual([big.pitch, big.r, big.rows, big.most, big.barW, big.barH], [4, 1.5, 32, 33, 132, 128]);
  for (const [L, W] of [[small, 150], [big, 300], [suspLayout(220, 220), 220], [suspLayout(199, 199), 199]]) {
    assert.equal(L.barH, L.rows * L.pitch, `${W}: whole rows`);
    // the widest pile fits across the bar, one more does not
    assert.ok((L.most - 1) * L.pitch + 2 * L.r <= L.barW && L.most * L.pitch + 2 * L.r > L.barW, `${W}: most`);
    // front left, front right, rear left, rear right: the left wheels on the left, the front on top, all inside
    const [fl, fr, rl, rr] = L.bars;
    assert.ok(fl.x < fr.x && rl.x < rr.x && fl.x === rl.x && fr.x === rr.x, `${W}: left on the left`);
    assert.ok(fl.y === fr.y && rl.y === rr.y && fl.y + L.barH < rl.y, `${W}: front on top, apart`);
    assert.ok(fl.x >= 12 && fr.x + L.barW <= W - 12 && fl.y >= 14 && rl.y + L.barH <= W - 14, `${W}: room for the words`);
  }
  assert.deepEqual(WHEELS.map(([w, s]) => `${w} ${s}`), ['front 1', 'front -1', 'rear 1', 'rear -1']);
});

/**
 * Round 99: the suspension chart's code (suspState, markSusp, clearSusp, drawSusp) called on stand-ins: a made-up run of
 * 3 s, records 3 ms apart, the car standing in its first 0.3 s; each wheel's travel a slow wave, the front left one
 * once on its bump stop; bars from -0.1 to 0.1 m. Every 2D context records its calls. -> the page's state and stand-ins
 */
async function suspPage() {
  const derived = await import('../js/setups/derived.js');
  const tele = await import('../js/setups/telemetry.js');
  const { WHEELS } = await import('../js/setups/replay.js');
  const n = 1000, t = new Float64Array(n), speedKmh = new Float32Array(n), travel = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    t[i] = i * 0.003;
    speedKmh[i] = i < 100 ? 0 : 60;
    for (let k = 0; k < 4; k++) travel[i * 4 + k] = 0.05 * Math.sin(i / (40 + 9 * k));
  }
  travel[500 * 4] = 0.2; // one record beyond the bump end
  const cols = { n, t, speedKmh };
  const stops = { droopEnd: -0.1, droop: -0.08, bump: 0.08, bumpEnd: 0.1 };
  const standingBar = () => ({ rest: 0, stops, ends: derived.travelEnds(stops, 0), marks: derived.travelBar(stops, 0, 0, 0) });
  // a 2D context that records its calls; its canvas
  const made = [];
  const canvas = () => {
    const log = [], state = {};
    const ctx = new Proxy(state, { get: (s, k) => (k in s ? s[k] : (...a) => log.push([k, ...a])), set: (s, k, v) => { s[k] = v; log.push(['=', k, v]); return true; } });
    const cv = { width: 0, height: 0, log, getContext: () => ctx };
    made.push(cv);
    return cv;
  };
  const classes = new Set(), box = { classList: { contains: k => classes.has(k), toggle: (k, on) => (on ? classes.add(k) : classes.delete(k)) } };
  const c = Object.assign(canvas(), { clientWidth: 150, clientHeight: 150, offsetParent: {}, parentElement: box });
  const whole = { checked: true }, page = { off: false };
  const S = { replay: { cols, replay: { travel }, check: {} } }, RP = { susp: null };
  const document = { getElementById: id => ({ replaysusp: c, suspwhole: whole })[id] ?? null, createElement: () => canvas() };
  const names = ['document', 'window', 'getComputedStyle', 'S', 'RP', 'WHEELS', 'standingBar', 'setupOff', 'travelBar',
    'ggPieceStarts', 'travelTimes', 'travelDotUnit', 'travelDots', 'pileOffsets', 'CANVAS_FONT'];
  const values = [document, { devicePixelRatio: 1 }, () => ({ getPropertyValue: k => k }), S, RP, WHEELS, standingBar, () => page.off,
    derived.travelBar, tele.ggPieceStarts, tele.travelTimes, tele.travelDotUnit, tele.travelDots, tele.pileOffsets, '10px sans-serif'];
  const layout = src.slice(src.indexOf('const suspLayout = '), src.indexOf('\n};\n', src.indexOf('const suspLayout = ')) + 3);
  const api = pageFunction(...names, `${layout}\n${body('suspState')}\n${body('markSusp')}\n${body('clearSusp')}\n${body('drawSusp')}\n`
    + 'return { suspState, markSusp, clearSusp, drawSusp };')(...values);
  return { ...api, S, RP, c, box, classes, whole, page, made, cols, travel, tele };
}
/** Round 99: the calls of a recorded context since `from`, by name. */
const callsOf = (log, name, from = 0) => log.slice(from).filter(([k]) => k === name);

test('drive round 99: drawSusp: the whole run counted at the first draw, three images and four lines a frame, the layers drawn again only when they change', async () => {
  const p = await suspPage();
  const st = p.suspState(p.S.replay);
  assert.strictEqual(p.suspState(p.S.replay), st, 'the same replay: the same state');
  // marked before the first draw: kept, not counted yet
  for (let q = 0; q < 10; q++) p.markSusp(st, q);
  assert.equal(st.played, null);
  st.now = [0, 0.05, -0.2, Number.NaN];
  p.drawSusp();
  // counted for the size drawn: 18 rows at 150 px, the whole run and the marked pieces
  assert.equal(st.rows, 18);
  const ends = st.ends, whole = p.tele.travelTimes(p.cols, p.travel, ends, 18);
  assert.deepEqual(st.whole.map(a => Array.from(a)), whole.map(a => Array.from(a)));
  const { starts } = p.tele.ggPieceStarts(p.cols);
  assert.deepEqual(st.played.map(a => Array.from(a)), p.tele.travelTimes(p.cols, p.travel, ends, 18, 0, starts[10] - 1).map(a => Array.from(a)), 'pieces 0 to 9');
  assert.equal(st.unit, p.tele.travelDotUnit(whole, 19), 'the whole run\'s busiest row fills its bar');
  assert.ok(whole[0][17] > 0 && whole[0][17] < 0.01, 'the one record beyond the bump end is in the top row');
  // the layers: three offscreen canvases, each row's dots as travelDots gives them with its layer's own unit (fix 1)
  const [base, cloud, off] = [st.base, st.cloud, st.off];
  assert.ok(base && cloud && off && new Set([base, cloud, off]).size === 3);
  assert.equal(st.playedUnit, p.tele.travelDotUnit(st.played, 19), 'the part played\'s busiest row fills its bar');
  const dots = (times, unit) => times.reduce((sum, a) => sum + Array.from(a).reduce((s, v) => s + p.tele.travelDots(v, unit, 19), 0), 0);
  assert.equal(callsOf(cloud.log, 'arc').length, dots(whole, st.unit));
  assert.equal(callsOf(off.log, 'arc').length, dots(st.played, st.playedUnit));
  assert.ok(dots(whole, st.unit) > 100 && dots(st.played, st.playedUnit) > 0);
  assert.ok(callsOf(cloud.log, 'arc').length > 0 && cloud.log.some(([k, a, b]) => k === '=' && a === 'fillStyle' && b === '--muted-text'));
  assert.ok(off.log.some(([k, a, b]) => k === '=' && a === 'fillStyle' && b === '--fg-strong'));
  // the top row of the front left bar: a short hit beyond the bump end is one dot (with the bar's middle at 12 + 28.5)
  const top = callsOf(cloud.log, 'arc').filter(([, , y]) => y === st.L.bars[0].y + 0.5 * 3);
  assert.equal(top.filter(([, x]) => x < 75).length, 1, 'one dot');
  assert.deepEqual(top.filter(([, x]) => x < 75)[0].slice(1, 4), [12 + 57 / 2, st.L.bars[0].y + 1.5, 1], 'on the middle line');
  // the bars: track, two zones, the rest mark per bar, and the four words
  assert.deepEqual(callsOf(base.log, 'fillText').map(([, w]) => w), ['Front', 'Rear', 'L', 'R']);
  assert.equal(callsOf(base.log, 'fillRect').length, 4 * 4);
  // the frame: the three images, then the line of each wheel now that is a number, in the accent colour
  const main = p.c.log, at = main.length;
  p.drawSusp();
  const again = main.slice(at);
  assert.deepEqual(callsOf(again, 'drawImage').map(([, im]) => im), [base, cloud, off], 'the bars, the whole run, the part played');
  const lines = callsOf(again, 'fillRect');
  assert.equal(lines.length, 3, 'the fourth wheel\'s travel is not a number: no line');
  assert.ok(again.some(([k, a, b]) => k === '=' && a === 'fillStyle' && b === '--accent'));
  // held 1 px inside the bar: -0.2 m is below the droop end
  const rl = st.L.bars[2];
  assert.deepEqual(lines[2].slice(1), [rl.x, rl.y + st.L.barH - 2, st.L.barW, 2]);
  // nothing changed: no offscreen canvas was drawn on
  const sizes = [base, cloud, off].map(cv => cv.log.length);
  p.drawSusp();
  assert.deepEqual([base, cloud, off].map(cv => cv.log.length), sizes, 'the layers are kept');
  // pieces marked: only the part played's layer is drawn on, with its unit worked out again (what is drawn again, rows or
  // the whole layer: the fix 1 test below)
  const unitBefore = st.unit;
  for (let q = 10; q < 40; q++) p.markSusp(st, q);
  p.drawSusp();
  assert.deepEqual([base, cloud].map(cv => cv.log.length), sizes.slice(0, 2));
  assert.ok(off.log.length > sizes[2]);
  assert.equal(st.unit, unitBefore, 'the whole run\'s unit is left');
  assert.equal(st.playedUnit, p.tele.travelDotUnit(st.played, 19));
  // Whole run unticked: the faint layer is not drawn; ticked again: drawn from the kept canvas
  p.whole.checked = false;
  const at2 = main.length;
  p.drawSusp();
  assert.deepEqual(callsOf(main.slice(at2), 'drawImage').map(([, im]) => im), [base, off]);
  p.whole.checked = true;
  const at3 = main.length;
  p.drawSusp();
  assert.deepEqual(callsOf(main.slice(at3), 'drawImage').map(([, im]) => im), [base, cloud, off]);
});

test('drive round 99: drawSusp: double-click clears the part played; another size counts again; a run off the setup is greyed; a rebuilt replay is a new state', async () => {
  const p = await suspPage();
  let st = p.suspState(p.S.replay);
  st.now = [0, 0, 0, 0];
  p.drawSusp();
  assert.equal(st.seen.length, 60, '3 s: 60 pieces');
  for (let q = 0; q < 60; q++) p.markSusp(st, q);
  p.drawSusp();
  assert.ok(st.played.some(a => a.some(v => v > 0)));
  // double-click: the part played cleared, its layer drawn again empty; the whole run stays
  const wholeBefore = st.whole.map(a => Array.from(a)), offAt = st.off.log.length;
  p.clearSusp();
  assert.ok(st.played.every(a => a.every(v => v === 0)) && st.seen.every(v => v === 0));
  assert.equal(callsOf(st.off.log, 'arc', offAt).length, 0, 'no dot left');
  assert.ok(callsOf(st.off.log, 'clearRect', offAt).length > 0);
  assert.deepEqual(st.whole.map(a => Array.from(a)), wholeBefore);
  // pieces reached again count again, each once whatever the order: markSusp itself leaves a piece already marked (fix 1)
  for (const q of [25, 23, 24, 23, 25]) p.markSusp(st, q);
  const { starts } = p.tele.ggPieceStarts(p.cols);
  const once = p.tele.travelTimes(p.cols, p.travel, st.ends, 18, starts[23], starts[26] - 1);
  assert.ok(once[0].some(v => v > 0));
  for (let k = 0; k < 4; k++) Array.from(once[k]).forEach((v, r) => assert.ok(Math.abs(st.played[k][r] - v) < 1e-12, `wheel ${k}, row ${r}`));
  // the big size: 32 rows, the whole run and the marks counted again, every layer drawn again
  p.clearSusp();
  for (const q of [10, 11, 12]) p.markSusp(st, q);
  p.c.clientWidth = p.c.clientHeight = 300;
  const olds = [st.base, st.cloud, st.off], logs = olds.map(cv => cv.log.length);
  p.drawSusp();
  assert.equal(st.rows, 32);
  assert.deepEqual(st.whole.map(a => Array.from(a)), p.tele.travelTimes(p.cols, p.travel, st.ends, 32).map(a => Array.from(a)));
  assert.deepEqual(st.played.map(a => Array.from(a)), p.tele.travelTimes(p.cols, p.travel, st.ends, 32, starts[10], starts[13] - 1).map(a => Array.from(a)));
  assert.equal(st.unit, p.tele.travelDotUnit(st.whole, 33));
  assert.ok([st.base, st.cloud, st.off].every((cv, k) => cv !== olds[k] && cv.width === 300 && cv.log.length > 0), 'all three drawn again, at the new size');
  assert.deepEqual(olds.map(cv => cv.log.length), logs, 'the old ones are left');
  assert.equal(st.base.width, 300);
  // a run that does not fit the setup: the box greyed (app.css .offsetup), and back
  p.page.off = true;
  p.drawSusp();
  assert.ok(p.classes.has('offsetup'));
  p.page.off = false;
  p.drawSusp();
  assert.ok(!p.classes.has('offsetup'));
  // the replay built again (another setup): a new state, the whole run counted again, the part played cleared
  p.S.replay.replay = { travel: p.travel.map(v => v / 2) };
  const fresh = p.suspState(p.S.replay);
  assert.notStrictEqual(fresh, st);
  assert.ok(fresh.seen.every(v => v === 0) && fresh.played === null);
  p.RP.susp = fresh;
  fresh.now = [0, 0, 0, 0];
  p.drawSusp();
  assert.deepEqual(fresh.whole.map(a => Array.from(a)), p.tele.travelTimes(p.cols, fresh.travel, fresh.ends, 32).map(a => Array.from(a)));
  assert.ok(fresh.played.every(a => a.every(v => v === 0)));
  // and rebuildReplay drops the state, as Close and a new run do
  assert.match(body('rebuildReplay'), /\n {2}RP\.susp = null;\n\}/);
  for (const f of ['useReplay', 'closeReplay']) assert.match(body(f), /RP\.susp = null;/, f);
  // hidden (another car, or collapsed): nothing drawn, nothing counted
  p.c.offsetParent = null;
  const quiet = p.c.log.length;
  p.drawSusp();
  assert.equal(p.c.log.length, quiet);
});

test('drive round 98 fix 1: the part played has its own unit: its busiest row fills its bar, the whole run is left, clear starts it again, redrawn whole only when the unit changes some row', async () => {
  const p = await suspPage();
  // every wheel at 0 m (row 9 of 18) but in pieces 30 to 59, where it is at 0.05 m (row 13); the first 0.3 s standing
  const { starts } = p.tele.ggPieceStarts(p.cols);
  const travel = new Float32Array(p.cols.n * 4);
  for (let i = starts[30]; i < p.cols.n; i++) for (let k = 0; k < 4; k++) travel[i * 4 + k] = 0.05;
  p.S.replay.replay = { travel };
  const st = p.suspState(p.S.replay), rowY = r => st.L.bars[0].y + st.L.barH - (r + 0.5) * 3;
  st.now = [0, 0, 0, 0];
  p.markSusp(st, 10);
  p.drawSusp();
  const { cloud, off } = st, cloudLog = cloud.log.length, wholeUnit = st.unit;
  assert.equal(wholeUnit, p.tele.travelDotUnit(st.whole, 19));
  // a short part played of a long run: its one row fills the bar, where the whole run's unit gives it one dot
  assert.equal(st.playedUnit, p.tele.travelDotUnit(st.played, 19));
  assert.ok(st.playedUnit < wholeUnit / 10, 'the two units are apart');
  assert.equal(p.tele.travelDots(st.played[0][9], wholeUnit, 19), 1);
  const arcsAt = (log, r, from) => callsOf(log, 'arc', from).filter(([, x, y]) => y === rowY(r) && x < 75);
  assert.equal(arcsAt(off.log, 9, 0).length, 19, 'row 9 of the front left bar: full');
  // another piece in the same row: the unit grows, but no row's dots change with it, so nothing is drawn
  let at = off.log.length;
  p.markSusp(st, 11);
  p.drawSusp();
  assert.ok(st.playedUnit > 0 && st.playedUnit === p.tele.travelDotUnit(st.played, 19));
  assert.equal(callsOf(off.log, 'arc', at).length + callsOf(off.log, 'clearRect', at).length, 0, 'nothing to draw');
  // a piece in row 13: the unit is left (row 9 is still the busiest), only the row that changed, in each bar
  const u = st.playedUnit;
  at = off.log.length;
  p.markSusp(st, 30);
  p.drawSusp();
  assert.equal(st.playedUnit, u);
  const rows = callsOf(off.log, 'clearRect', at);
  assert.equal(rows.length, 4, 'one row in each bar');
  assert.deepEqual(rows.map(a => a.slice(1)), st.L.bars.map(b => [b.x, b.y + st.L.barH - 14 * 3, 57, 3]));
  const half = arcsAt(off.log, 13, at).length;
  assert.ok(half >= 8 && half <= 11, `about half a bar: ${half}`);
  // three more: row 13 the busiest, a unit that changes row 9's dots: the layer is drawn again whole
  at = off.log.length;
  for (const q of [31, 32, 33]) p.markSusp(st, q);
  p.drawSusp();
  assert.ok(st.playedUnit > u);
  assert.deepEqual(callsOf(off.log, 'clearRect', at).map(a => a.slice(1)), [[0, 0, 150, 150]], 'the whole layer');
  assert.equal(arcsAt(off.log, 13, at).length, 19, 'row 13 now fills its bar');
  assert.equal(arcsAt(off.log, 9, at).length, p.tele.travelDots(st.played[0][9], st.playedUnit, 19));
  assert.ok(arcsAt(off.log, 9, at).length < 19);
  // the whole run's picture and unit: left as they were by all that playing
  assert.equal(cloud.log.length, cloudLog);
  assert.equal(st.unit, wholeUnit);
  // double-click: the part played's unit starts again from nothing; the next piece fills its row again
  p.clearSusp();
  assert.equal(st.playedUnit, 0);
  p.markSusp(st, 12);
  at = off.log.length;
  p.drawSusp();
  assert.equal(st.playedUnit, p.tele.travelDotUnit(st.played, 19));
  assert.equal(arcsAt(off.log, 9, at).length, 19);
  assert.equal(arcsAt(off.log, 13, at).length, 0);
  assert.equal(cloud.log.length, cloudLog);
});

test('drive round 99: the chart\'s bars and the main panel\'s share one rule for their ends, zones and rest (standingBar)', () => {
  const s = body('standingBar');
  assert.match(s, /return \{ rest, stops, ends: travelEnds\(stops, rest\), marks: travelBar\(stops, rest, rest, rest\) \};/);
  assert.match(body('drawPanel'), /const \{ rest, stops, ends, marks \} = standingBar\(w\);/);
  assert.equal([...body('drawPanel').matchAll(/travelEnds\(|travelBar\(stops, rest, rest, rest\)/g)].length, 0, 'the panel no longer works them out itself');
  assert.match(body('suspState'), /bars = WHEELS\.map\(\(\[w\]\) => standingBar\(w\)\)/);
  // the line now: travelBar of the bar's own stops and rest, as the panel's updatePanel
  assert.match(body('drawSusp'), /travelBar\(stops, rest, st\.now\[k\], rest\)\.now/);
});

// ------------------------------------------------------------------ round 100: the weight trail on the Stratos panel

test('drive round 100: drawMoment marks the weight trail\'s pieces before the panel draws them; the state is per run; the double-click on the car is caught before the 3D view', () => {
  const d = body('drawMoment');
  assert.ok(d.includes('  trailMoment(R);\n  drawReadout(snap, arb, frontShareAround(...weight), leftShareAround(...weight));\n'), 'marked, then drawn');
  assert.equal([...src.matchAll(/\btrailMoment\(/g)].length, 2, 'defined, and called by drawMoment only');
  // marked as the G chart's: ggSpan from the last moment's time, a piece marked once; only while Trail is ticked
  const m = body('trailMoment');
  assert.match(m, /if \(!trailOn\(\)\) return;\n {2}const st = trailState\(R\);\n {2}if \(!TRAIL_SHOW\.trail\) return;/);
  assert.match(m, /ggSpan\(st\.time \?\? R\.time, R\.time, R\.cols\.t\[0\], st\.pts\.step, st\.seen\.length\);\n {2}for \(let p = first; p <= last; p\+\+\) if \(!st\.seen\[p\] && Number\.isFinite\(st\.pts\.front\[p\]\)\) markTrail\(st, p\);/);
  assert.match(src, /\nconst trailOn = \(\) => \(TRAIL_SHOW\.trail \|\| TRAIL_SHOW\.whole\) && Boolean\(S\.replay\);\n/); // round 102: every car
  // the keys, off at first
  for (const k of ["TRAIL_KEY = 'acr-setup-studio-weighttrail'", "TRAIL_WHOLE_KEY = 'acr-setup-studio-weightwhole'"]) assert.ok(src.includes(`const ${k};`), k);
  assert.match(src, /const TRAIL_SHOW = \{ trail: localStorage\.getItem\(TRAIL_KEY\) === 'shown', whole: localStorage\.getItem\(TRAIL_WHOLE_KEY\) === 'shown' \};/);
  // the state: in RP, dropped by a new run and by Close, kept by a replay built again for another setup
  assert.match(src, /\bweight: null, mapRadius:/);
  for (const f of ['useReplay', 'closeReplay']) assert.match(body(f), /\n {2}RP\.weight = null;/, f);
  assert.ok(!body('rebuildReplay').includes('RP.weight'));
  // the double-click: on the stage, in the capture phase, as the map's
  assert.match(body('layout'), /\$\('\.viewstage'\)\.addEventListener\('dblclick', trailDoubleClick, \{ capture: true \}\);/);
  // the points: the G chart's dot size, the dot's own mapping and hold
  assert.match(body('trailXY'), /dotInCar\(carAt\.x\(f\), carAt\.y\(l\)\)/);
  assert.match(body('drawPanel'), /\n {2}const at = carAt;\n/);
  assert.ok(!/average/i.test(shown(body('readoutHelpLines'))), 'no visible text says average');
});

// ------------------------------------------------------------------ round 101: the value under the mouse on the charts

/** Round 101: a top-level const's whole statement, from `const name = ` to the `;` that ends a line with every bracket
 *  closed (the consts read here hold no string or comment with a bracket in it). */
function constSrc(name) {
  const at = src.indexOf(`\nconst ${name} = `);
  assert.ok(at >= 0, `const ${name} exists`);
  let depth = 0;
  for (let i = at + 1; i < src.length; i++) {
    const c = src[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && depth === 0 && src[i + 1] === '\n') return `${src.slice(at, i + 1)}\n`;
  }
  throw new Error(`const ${name}: no end`);
}
/** Round 101: the section of the tooltip, as it stands in the page. */
const TIP_SECTION = () => src.slice(src.indexOf('// ------------------------------------------------------------------ round 101: the value under the mouse'),
  src.indexOf('/**\n * The map: the line driven'));

/**
 * Round 101: the tooltip's section of page.js run on stand-ins, with the page's own latText, longText, travelText,
 * suspLayout, suspAt, PANEL, carAt, CHARTS, showCharts, clearGG, clearSlide, clearSusp and trailDoubleClick. The stage at
 * (100, 50), 800 x 400 px; the tip 80 x 18 px, counting the writes of its text. `car`: the page's slug.
 */
async function tipPage(car = 'lancia-stratos') {
  // drive round 163: a clock the harness owns (setTimeout and clearTimeout of the page), moved by clock.tick(ms)
  const clock = { now: 0, timers: new Map(), id: 0, tick(ms) {
    const end = clock.now + ms;
    for (;;) {
      const due = [...clock.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      clock.timers.delete(due[0]);
      clock.now = due[1].at;
      due[1].fn();
    }
    clock.now = end;
  } };
  const fakeSetTimeout = (fn, ms) => { clock.timers.set(++clock.id, { at: clock.now + ms, fn }); return clock.id; };
  const fakeClearTimeout = id => { clock.timers.delete(id); };
  const { ggPlace, slidePlace } = await import('../js/setups/telemetry.js');
  const { travelAtShare } = await import('../js/setups/derived.js');
  const { WHEELS } = await import('../js/setups/replay.js');
  const stage = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 400 }) };
  let textNow = '';
  const tip = { hidden: true, style: {}, offsetWidth: 80, offsetHeight: 18, parentElement: stage, writes: 0,
    get textContent() { return textNow; }, set textContent(v) { textNow = v; tip.writes++; } };
  const box = id => ({ id, hidden: false });
  // drive round 163: the help box: its children as the page makes them (the stand-in h), its size, its writes
  let helpNodes = [];
  const help = { hidden: true, style: {}, offsetWidth: 120, offsetHeight: 50, parentElement: stage, writes: 0,
    replaceChildren(...n) { helpNodes = n; help.writes++; } };
  const els = { charttip: tip, charthelp: help, readout: { hidden: false, getBoundingClientRect: () => ({ left: 200, top: 150, width: 800, height: 200, right: 1000, bottom: 350 }) }, ...Object.fromEntries(['replayggbox', 'ggtab', 'replayslidebox', 'slidetab',
    'replaysuspbox', 'susptab'].map(id => [id, box(id)])) };
  // fix 1 (amendment): the 3D view's canvas, its classes, and each change of them
  const viewClasses = new Set(), viewEl = { id: 'view', toggles: 0, classList: { contains: c => viewClasses.has(c),
    toggle: (c, on) => { viewEl.toggles++; if (on) viewClasses.add(c); else viewClasses.delete(c); } } };
  els.view = viewEl;
  const document = { getElementById: id => els[id] ?? null };
  const RP = { gg: null, slide: null, susp: null, weight: null };
  const S = { replay: {} }, CHART_OPEN = { gg: true, slide: true, susp: true }, cleared = [];
  // the car's body on screen at (300, 200), as drawn (150 x 64 px); the panel in the box
  const body100 = { getBoundingClientRect: () => ({ left: 300, top: 200, width: 150, height: 64, right: 450, bottom: 264 }) };
  // round 103: and the wheels' spin or lock the panel last drew (shape.slip, WHEELS' order)
  const readoutKept = { shape: { body: body100, slip: [] }, layout: '' };
  const TRAIL_SHOW = { trail: true, whole: false };
  const hNode = (tag, attrs, ...kids) => ({ tag, cls: attrs?.class ?? '', text: kids.join('') });
  const names = ['document', '$', 'RP', 'S', 'slug', 'CHART_OPEN', 'readoutKept', 'TRAIL_SHOW', 'WHEELS', 'ggPlace', 'slidePlace',
    'travelAtShare', 'signed', 'drawGG', 'drawSlide', 'drawSusp', 'clearTrail', 'h', 'setTimeout', 'clearTimeout', 'charUnits'];
  const values = [document, sel => els[sel.slice(1)] ?? null, RP, S, car, CHART_OPEN, readoutKept, TRAIL_SHOW, WHEELS, ggPlace, slidePlace,
    travelAtShare, new Function(`${constSrc('signed')}return signed;`)(), () => {}, () => {}, () => {}, () => cleared.push('car'),
    hNode, fakeSetTimeout, fakeClearTimeout, charUnits];
  const code = `${constSrc('PANEL')}${constSrc('carAt')}${constSrc('wheelBox')}${PANEL_WORDS()}${body('slipText')}\n${body('readoutTexts')}\n`
    + `${constSrc('suspLayout')}${constSrc('suspAt')}${constSrc('latLast')}`
    + `${body('latText')}\n${body('longText')}\n${body('travelText')}\n${body('showCharts')}\n`
    + `${body('ggEdge')}\n${body('clearGG')}\n${body('clearSlide')}\n${body('clearSusp')}\n${body('trailDoubleClick')}\n${TIP_SECTION()}\n`
    + 'return { chartTipMove, chartTipLeave, carTipMove, chartTipText, carTipText, carTipAt, hideChartTip, showCharts, tipPlace, suspLayout,'
    + ' clearGG, clearSlide, clearSusp, trailDoubleClick, owner: () => tipOwner, TIP_GAP, carTipAgain, wheelAt, wheelBox, slipText, PANEL,'
    + ' hideChartHelp, helpAt, helpKey: () => helpKey, HELP_TIP_DELAY_MS, readoutTexts, panelWords, chartHelpPress };';
  const api = pageFunction(...names, code)(...values);
  // drive round 163: the panel's parts on screen, as drawPanel and detailCells keep them, the drawing 1:1 with its top left at
  // (219, 178) so that the car's body stands at (300, 200); each a stand-in with the one method the page reads
  const O = { x: 219, y: 178 }, P = api.PANEL, gone = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }) };
  const flags = { pedals: false, details: false };
  const part = (x, y, w, h, on = () => true) => ({ getBoundingClientRect: () => (on()
    ? { left: O.x + x, top: O.y + y, width: w, height: h, right: O.x + x + w, bottom: O.y + y + h } : gone.getBoundingClientRect()) });
  const bars = {};
  for (const [w, side] of WHEELS) {
    const x = w === 'rear' ? P.rearX : P.frontX, y0 = P.top + (side > 0 ? 0 : P.barH + P.gap);
    const lx = w === 'rear' ? x - P.lightGap - P.lightR : x + P.barW + P.lightGap + P.lightR;
    const light = cy => part(lx - P.lightR, cy - P.lightR, 2 * P.lightR, 2 * P.lightR);
    bars[`${w} ${side}`] = { track: part(x, y0, P.barW, P.barH), lights: { bump: light(y0 + P.lightEdge), droop: light(y0 + P.barH - P.lightEdge) },
      num: part(w === 'rear' ? x - 4 - 40 : x + P.barW + 4, y0 + P.barH / 2 - 6, 40, 12) };
  }
  Object.assign(readoutKept.shape, { bars, longTrack: part(P.carX, P.longY, P.carW, P.longH), latTrack: part(P.latX, P.carY, P.latW, P.carH),
    num: { rear: part(P.carX - 6 - 24, P.longY + 4 - 6, 24, 12), front: part(P.carX + P.carW + 6, P.longY + 4 - 6, 24, 12),
      left: part(P.latX + 4 - 12, P.carY - 8 - 6, 24, 12), right: part(P.latX + 4 - 12, P.carY + P.carH + 8 - 6, 24, 12) } });
  readoutKept.pedals = { tracks: [part(P.pedalX, P.brakeY, P.pedalW, P.pedalH, () => flags.pedals), part(P.pedalX, P.gasY, P.pedalW, P.pedalH, () => flags.pedals)] };
  // the details beside the main panel: five heads in a row (the first, empty, is not kept), the anti-roll bars' line under them
  readoutKept.cells = { heads: [0, 1, 2, 3, 4].map(i => part(370 + 70 * i, 0, 60, 24, () => flags.details)), arb: part(370, 110, 330, 14, () => flags.details) };
  // a canvas of a chart at (x, y) on screen, w x h px
  const canvas = (id, x, y, w, h) => ({ id, getBoundingClientRect: () => ({ left: x, top: y, width: w, height: h }) });
  // a mouse event: nothing may stop it or keep its default
  const ev = (target, clientX, clientY, more = {}) => ({ pointerType: 'mouse', currentTarget: target, target, clientX, clientY, buttons: 0,
    preventDefault() { throw new Error('preventDefault'); }, stopPropagation() { throw new Error('stopPropagation'); }, ...more });
  // what the help box shows now: null while hidden, else { title, paras } as its children say
  const helpShown = () => (help.hidden ? null : { title: helpNodes.find(n => n.cls === 'helptitle')?.text ?? null,
    paras: helpNodes.filter(n => n.cls !== 'helptitle').map(n => n.text) });
  return { ...api, tip, help, helpShown, clock, flags, O, els, RP, S, CHART_OPEN, readoutKept, TRAIL_SHOW, cleared, canvas, ev, view: viewEl, arrow: () => viewClasses.has('overcar') };
}

test('drive round 101: each inverse mapping undoes the chart\'s own mapping on a grid of places, the edges included', async () => {
  const { ggPlace, ggClamp, slidePlace } = await import('../js/setups/telemetry.js');
  const { travelAtShare, travelBar, travelEnds } = await import('../js/setups/derived.js');
  const { WHEELS } = await import('../js/setups/replay.js');
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`);
  // the G chart: the page's ggXY, inside the ring a round trip; between the ring and the square's corners on the ring in the
  // same direction; outside the square nothing
  const ggXY = new Function('ggClamp', `${constSrc('ggXY')}return ggXY;`)(ggClamp);
  for (const [W, H, edge] of [[150, 150, 1.5], [300, 300, 2], [160, 150, 1]]) {
    const half = Math.min(W, H) / 2;
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
      const x = W / 2 - half + i * half / 5, y = H / 2 - half + j * half / 5, p = ggPlace(x, y, W, H, edge);
      assert.ok(p, `${x}, ${y}: inside the square`);
      const [X, Y] = ggXY(p.lat, p.long, W, H, edge);
      if (Math.hypot(p.lat, p.long) <= edge) { near(X, x, 'x'); near(Y, y, 'y'); continue; }
      near(Math.atan2(Y - H / 2, X - W / 2), Math.atan2(y - H / 2, x - W / 2), 'beyond the ring: the same direction');
    }
    assert.equal(ggPlace(W / 2 - half - 0.5, H / 2, W, H, edge), null);
    assert.equal(ggPlace(W / 2, H / 2 + half + 0.5, W, H, edge), null);
    // and from the values: a left turn on the left, speeding up up
    const [x, y] = ggXY(0.56, -0.44, W, H, edge), p = ggPlace(x, y, W, H, edge);
    near(p.lat, 0.56, 'lat'); near(p.long, -0.44, 'long');
  }
  // the sideways chart: the page's slideXY. From the values (going forwards, inside the picture) to the place and back:
  // the place's angle is the slide angle, its distance the sideways speed; from a place off the middle line to the values
  // and back: the same place
  const slideXY = new Function(`${constSrc('slideXY')}return slideXY;`)();
  for (const [W, H, edge] of [[150, 128, 20], [300, 278, 50], [220, 198, 40]]) {
    const cx = W / 2, cy = H - 14, k = (cy - 8) / edge;
    for (let a = -80; a <= 80; a += 10) for (const v of [0.5, edge / 3, edge / 2]) {
      const side = Math.sign(a) * v, ahead = a === 0 ? 30 : v / Math.tan(Math.abs(a) * Math.PI / 180);
      const [x, y] = slideXY(side, ahead, W, H, edge);
      if (x <= 2 || x >= W - 2) continue; // held at the picture's side border
      const p = slidePlace(x, y, W, H, edge);
      near(p.angle, a === 0 ? 0 : a, `${a}°`);
      near(p.speed, a === 0 ? 0 : v, `${a}°, ${v} km/h`);
    }
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
      const x = 2 + i * (W - 4) / 12, y = 2 + j * (cy - 2) / 12, p = slidePlace(x, y, W, H, edge);
      if (Math.hypot(x - cx, cy - y) / k > edge) { assert.equal(p, null, `${x}, ${y}: beyond the edge`); continue; }
      if (x === cx) continue; // the middle line: only the car's own place is drawn there
      const t = Math.tan(Math.abs(p.angle) * Math.PI / 180), side = Math.sign(p.angle) * p.speed, ahead = t ? p.speed / t : 0;
      const [X, Y] = slideXY(side, ahead, W, H, edge);
      near(X, x, `${x}, ${y}: x`); near(Y, y, `${x}, ${y}: y`);
    }
    // the base line and the ring belong to the chart; under the base line and past the ring nothing
    assert.ok(slidePlace(cx - 10, cy, W, H, edge));
    assert.ok(slidePlace(cx, cy - (cy - 8), W, H, edge));
    assert.equal(slidePlace(cx - 10, cy + 0.5, W, H, edge), null, 'under the base line');
    assert.equal(slidePlace(cx, cy - (cy - 8) - 0.5, W, H, edge), null, 'past the ring');
  }
  // the suspension chart: the page's suspLayout and drawSusp's place of a share (barY), travelBar's share of a travel
  const suspLayout = new Function('WHEELS', `${constSrc('suspLayout')}return suspLayout;`)(WHEELS);
  const suspAt = new Function(`${constSrc('suspAt')}return suspAt;`)();
  assert.match(body('drawSusp'), /const barY = \(k, s\) => L\.bars\[k\]\.y \+ \(1 - s\) \* L\.barH;/);
  const barY = (L, k, s) => L.bars[k].y + (1 - s) * L.barH;
  const stops = { droopEnd: -0.09, droop: -0.07, bump: 0.08, bumpEnd: 0.11 }, rest = 0.01, ends = travelEnds(stops, rest);
  for (const [W, H] of [[150, 150], [300, 300], [220, 220]]) {
    const L = suspLayout(W, H);
    for (const [k, b] of L.bars.entries()) for (let j = 0; j <= 20; j++) for (const x of [b.x, b.x + L.barW / 2, b.x + L.barW]) {
      const y = b.y + j * L.barH / 20, at = suspAt(L, x, y);
      assert.equal(at.k, k, `${W}: bar ${k}`);
      near(barY(L, k, at.s), y, 'the share back to its place');
      near(travelBar(stops, rest, travelAtShare(ends, at.s), rest).now, at.s, 'the travel back to its share');
    }
    // between the bars, and just off a bar's edge: nothing
    const [a, b] = L.bars;
    assert.equal(suspAt(L, (a.x + L.barW + b.x) / 2, a.y + L.barH / 2), null);
    assert.equal(suspAt(L, a.x - 0.5, a.y + 1), null);
    assert.equal(suspAt(L, a.x + 1, a.y + L.barH + 0.5), null, 'between the rows');
  }
  // the panel's car: carAt and its inverse, the body's corners included
  const { PANEL, carAt } = new Function(`${constSrc('PANEL')}${constSrc('carAt')}return { PANEL, carAt };`)();
  for (let i = 0; i <= 10; i++) {
    const x = PANEL.carX + i * PANEL.carW / 10, y = PANEL.carY + i * PANEL.carH / 10;
    near(carAt.x(carAt.front(x)), x, 'x'); near(carAt.y(carAt.left(y)), y, 'y');
    near(carAt.front(carAt.x(i / 10)), i / 10, 'front'); near(carAt.left(carAt.y(i / 10)), i / 10, 'left');
  }
  assert.equal(carAt.front(PANEL.carX + PANEL.carW), 1, 'the nose: all front');
  assert.equal(carAt.left(PANEL.carY), 1, 'the top: all left');
});

test('drive round 101: the tooltips\' texts, in the owner\'s formats, each one key', async () => {
  const p = await tipPage();
  // the G chart: lateral as the gear box writes it, then longitudinal; the middle 0.00 / 0.00
  p.RP.gg = { W: 150, H: 150, edge: 1.5 }; // 50 px per g
  assert.equal(p.chartTipText('gg', 75 + 28, 75 - 22), '0.56 R / +0.44');
  assert.equal(p.chartTipText('gg', 75 - 28, 75 + 22), '0.56 L / −0.44');
  assert.equal(p.chartTipText('gg', 75, 75), '0.00 / 0.00');
  assert.equal(p.chartTipText('gg', -1, 75), null, 'outside the square');
  // the sideways chart: whole degrees with the side (a place on the left a slide in a left turn), whole km/h
  p.RP.slide = { W: 200, H: 150, edge: 50 }; // the car at (100, 136), 2.56 px per km/h
  const at = (deg, v) => [100 + Math.sin(deg * Math.PI / 180) * v * 2.56, 136 - Math.cos(deg * Math.PI / 180) * v * 2.56];
  assert.equal(p.chartTipText('slide', ...at(-12, 35)), '12° L / 35 km/h');
  assert.equal(p.chartTipText('slide', ...at(30.4, 20.6)), '30° R / 21 km/h');
  assert.equal(p.chartTipText('slide', ...at(0, 10)), '0° L / 10 km/h', 'on the middle line: L, as the car\'s ties go to Left');
  // fix 1: the side of the angle shown: just right of the line (0.1 px, 0.4°) still 0° and L; R from a shown 1°
  assert.equal(p.chartTipText('slide', 100.1, 136 - 25.6), '0° L / 10 km/h', '0.1 px right of the middle line');
  assert.equal(p.chartTipText('slide', ...at(0.4, 10)), '0° L / 10 km/h');
  assert.equal(p.chartTipText('slide', ...at(-0.4, 10)), '0° L / 10 km/h');
  assert.equal(p.chartTipText('slide', ...at(0.6, 10)), '1° R / 10 km/h');
  assert.equal(p.chartTipText('slide', 100, 140), null, 'under the triangle');
  assert.equal(p.chartTipText('slide', ...at(10, 51)), null, 'past the edge');
  p.RP.slide.edge = null;
  assert.equal(p.chartTipText('slide', ...at(-12, 35)), null, 'not drawn yet');
  // the suspension chart: the wheel's two letters, then its travel from rest as the panel writes it; between the bars nothing
  const L = p.suspLayout(150, 150), ends = { lo: 0, hi: 0.2 };
  p.RP.susp = { L, bars: [0, 1, 2, 3].map(() => ({ rest: 0.1, ends })) };
  const y = (k, s) => L.bars[k].y + (1 - s) * L.barH, mid = k => L.bars[k].x + L.barW / 2;
  assert.deepEqual([0, 1, 2, 3].map(k => p.chartTipText('susp', mid(k), y(k, 0.66))), ['FL +32 mm', 'FR +32 mm', 'RL +32 mm', 'RR +32 mm']);
  assert.equal(p.chartTipText('susp', mid(2), y(2, 0.25)), 'RL −50 mm');
  assert.equal(p.chartTipText('susp', mid(0), y(0, 0.5)), 'FL 0 mm');
  assert.equal(p.chartTipText('susp', (L.bars[0].x + L.barW + L.bars[1].x) / 2, y(0, 0.5)), null, 'between the bars');
  // the car: for each axis only the larger share, front or rear first, whole percents adding up to 100; 50 % is Front, Left
  assert.equal(p.carTipText(0.38, 0.55), 'Rear 62% / Left 55%');
  assert.equal(p.carTipText(0.71, 0.2), 'Front 71% / Right 80%');
  assert.equal(p.carTipText(0.5, 0.5), 'Front 50% / Left 50%');
  assert.equal(p.carTipText(0.496, 0.504), 'Front 50% / Left 50%', 'rounded to 50: Front and Left');
  assert.equal(p.carTipText(0.494, 0.494), 'Rear 51% / Right 51%');
  // one key each, the separator inside it; the letters of the wheels outside tr; the car's words passed in
  const sec = TIP_SECTION();
  assert.ok(sec.includes("tr('{0} / {1}', latText(p.lat), longText(p.long))"));
  assert.ok(sec.includes("const deg = Math.round(Math.abs(p.angle));\n    return tr('{0}° {1} / {2} km/h', deg, deg > 0 && p.angle > 0 ? tr('R') : tr('L'), Math.round(p.speed));"));
  assert.ok(sec.includes("tr('{0} {1}% / {2} {3}%', f >= 50 ? tr('Front') : tr('Rear'), f >= 50 ? f : 100 - f, l >= 50 ? tr('Left') : tr('Right'), l >= 50 ? l : 100 - l)"));
  assert.ok(sec.includes("const WHEEL_LETTERS = { 'front 1': 'FL', 'front -1': 'FR', 'rear 1': 'RL', 'rear -1': 'RR' };"));
  assert.ok(!/tr\('F[LR]'|tr\('R[LR]'/.test(src), 'the wheels\' letters are the same in every language');
  const ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  for (const [k, v] of [['{0} / {1}', '{0} / {1}'], ['{0}° {1} / {2} km/h', '{0}° {1} / {2} km/h'], ['{0} {1}% / {2} {3}%', '{0} {1}% / {2} {3}%'],
    ['Left', '左'], ['Right', '右'], ['Front', 'フロント'], ['Rear', 'リア'], ['L', '左'], ['R', '右']]) assert.equal(ja[k], v, k);
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8'));
  for (const [k, v] of [['{0} / {1}', '{0} / {1}'], ['{0}° {1} / {2} km/h', '{0}° {1} / {2} km/h'], ['{0} {1}% / {2} {3}%', '{0} {1}% / {2} {3}%'],
    ['Left', 'Izquierda'], ['Right', 'Derecha'], ['Front', 'Frontal'], ['Rear', 'Trasero'], ['L', 'I'], ['R', 'D']]) assert.equal(es[k], v, k);
  assert.ok(!/average/i.test(sec.replace(/\/\/[^\n]*|\/\*[^]*?\*\//g, '')), 'no visible text says average');
});

test('drive round 101: the tooltip shows on a move over a chart, follows the mouse, hides on leave, on collapse and when the replay closes', async () => {
  const p = await tipPage();
  p.RP.gg = { W: 150, H: 150, edge: 1.5 };
  const gg = p.canvas('replaygg', 110, 300, 150, 150);
  p.chartTipMove(p.ev(gg, 110 + 75 + 28, 300 + 75 - 22));
  assert.equal(p.tip.hidden, false);
  assert.equal(p.tip.textContent, '0.56 R / +0.44');
  assert.equal(p.owner(), 'gg');
  // TIP_GAP right of and above the mouse, from the stage's top left corner (100, 50)
  assert.equal(p.tip.style.transform, `translate(${213 - 100 + p.TIP_GAP}px, ${353 - 50 - p.TIP_GAP - 18}px)`);
  // the same text again: not written again; another place: moved
  const writes = p.tip.writes;
  p.chartTipMove(p.ev(gg, 110 + 75 + 28, 300 + 75 - 22));
  assert.equal(p.tip.writes, writes, 'the text set only when it changed');
  p.chartTipMove(p.ev(gg, 110 + 75, 300 + 75));
  assert.equal(p.tip.textContent, '0.00 / 0.00');
  assert.equal(p.tip.writes, writes + 1);
  // a touch: nothing
  p.chartTipMove(p.ev(gg, 110 + 10, 300 + 10, { pointerType: 'touch' }));
  assert.equal(p.tip.textContent, '0.00 / 0.00');
  // leaving the chart hides it; leaving another chart does not
  p.chartTipLeave(p.ev(p.canvas('replayslide', 0, 0, 1, 1), 0, 0));
  assert.equal(p.tip.hidden, false, 'another chart\'s leave');
  p.chartTipLeave(p.ev(gg, 0, 0));
  assert.equal(p.tip.hidden, true);
  assert.equal(p.owner(), null);
  // collapsed: showCharts hides the box and the tooltip with it; another chart collapsed leaves it
  p.chartTipMove(p.ev(gg, 110 + 75, 300 + 75));
  p.CHART_OPEN.slide = false;
  p.showCharts();
  assert.equal(p.tip.hidden, false, 'the sideways chart collapsed: the G chart\'s tooltip stays');
  p.CHART_OPEN.gg = false;
  p.showCharts();
  assert.equal(p.tip.hidden, true, 'the G chart collapsed: its tooltip goes');
  // the replay closed: the boxes hidden, the tooltip with them, and closeReplay hides it whoever shows it
  p.CHART_OPEN.gg = true;
  p.showCharts();
  p.chartTipMove(p.ev(gg, 110 + 75, 300 + 75));
  p.S.replay = null;
  p.showCharts();
  assert.equal(p.tip.hidden, true);
  assert.match(body('closeReplay'), /\n {2}hideChartTip\(\); \/\/ round 101\n/);
  p.chartTipMove(p.ev(gg, 110 + 75, 300 + 75));
  p.hideChartTip();
  assert.equal(p.tip.hidden, true, 'no owner given: hidden whoever shows it');
  // a place with no value on the chart hides it
  p.chartTipMove(p.ev(gg, 110 + 75, 300 + 75));
  p.RP.gg = null;
  p.chartTipMove(p.ev(gg, 110 + 75, 300 + 75));
  assert.equal(p.tip.hidden, true, 'no value there: hidden');
  // the listeners: on each chart's canvas, a mouse's move and leave, passive; the car's on the stage
  const l = body('layout');
  assert.match(l, /for \(const id of Object\.keys\(TIP_CHARTS\)\) \{\n {4}\$\(`#\$\{id\}`\)\.addEventListener\('pointermove', chartTipMove, \{ passive: true \}\);\n {4}\$\(`#\$\{id\}`\)\.addEventListener\('pointerleave', chartTipLeave, \{ passive: true \}\);\n {2}\}/);
  assert.match(l, /\$\('\.viewstage'\)\.addEventListener\('pointermove', carTipMove, \{ passive: true \}\);\n {2}\$\('\.viewstage'\)\.addEventListener\('pointerleave', \(\) => hideChartTip\('car'\), \{ passive: true \}\);/);
  assert.ok(src.includes("const TIP_CHARTS = { replaygg: 'gg', replayslide: 'slide', replaysusp: 'susp' };"), 'not the map');
  // one element for the page, the last in the stage, hidden at first
  assert.match(l, /h\('div', \{ class: 'boxhelp', id: 'readout-help', hidden: true \}\)\),\n {14}\/\/ round 101[^\n]*\n {14}h\('div', \{ class: 'charttip', id: 'charttip', hidden: true, 'aria-hidden': 'true' \}\),\n {14}\/\/ drive round 163[^\n]*\n {14}h\('div', \{ class: 'charthelp', id: 'charthelp', hidden: true, 'aria-hidden': 'true' \}\)\),\n {12}h\('div', \{ class: 'replaybar'/);
  assert.equal([...src.matchAll(/class: 'charttip'/g)].length, 1, 'made once');
});

test('drive round 101: the tooltip stays inside the view stage, flipped to the mouse\'s other side near an edge', async () => {
  const p = await tipPage(), g = p.TIP_GAP;
  assert.deepEqual(p.tipPlace(100, 100, 80, 18, 800, 400), [100 + g, 100 - g - 18], 'up and right');
  assert.deepEqual(p.tipPlace(790, 100, 80, 18, 800, 400), [790 - g - 80, 100 - g - 18], 'near the right edge: left of the mouse');
  assert.deepEqual(p.tipPlace(100, 5, 80, 18, 800, 400), [100 + g, 5 + g], 'near the top: under the mouse');
  assert.deepEqual(p.tipPlace(795, 395, 80, 18, 800, 400), [795 - g - 80, 395 - g - 18], 'the bottom right corner: left of the mouse, above it');
  assert.deepEqual(p.tipPlace(30, 3, 80, 18, 60, 40), [0, 3 + g], 'a stage narrower than the tooltip: held at its left edge');
  assert.deepEqual(p.tipPlace(30, 3, 20, 18, 60, 15), [30 + g, 0], 'one lower than the tooltip: held at its top edge');
});

test('drive round 101: the car\'s tooltip, from the view under the panel, inside the body only; a double-click on each chart still clears with the tooltip showing', async () => {
  const p = await tipPage();
  const view = { id: 'view' };
  // the car's body at (300, 200), 150 x 64: rear 62 %, left 55 %
  p.carTipMove(p.ev(view, 300 + 0.38 * 150, 200 + 0.45 * 64));
  assert.equal(p.tip.hidden, false);
  assert.equal(p.tip.textContent, 'Rear 62% / Left 55%');
  assert.equal(p.owner(), 'car');
  p.carTipMove(p.ev(view, 300 + 75, 200 + 32));
  assert.equal(p.tip.textContent, 'Front 50% / Left 50%', 'the middle');
  // the corners of its rectangle, and just off it
  p.carTipMove(p.ev(view, 450, 264));
  assert.equal(p.tip.textContent, 'Front 100% / Right 100%');
  p.carTipMove(p.ev(view, 300, 200));
  assert.equal(p.tip.textContent, 'Rear 100% / Left 100%');
  p.carTipMove(p.ev(view, 299, 230));
  assert.equal(p.tip.hidden, true, 'off the body');
  // something between the mouse and the view (a chart box over the car), a button held (a drag of the view), a touch: none
  for (const e of [p.ev({ id: 'replaygg' }, 375, 232), p.ev(view, 375, 232, { buttons: 1 }), p.ev(view, 375, 232, { pointerType: 'touch' })]) {
    p.carTipMove(e);
    assert.equal(p.tip.hidden, true);
  }
  // with or without a run
  p.S.replay = null;
  p.carTipMove(p.ev(view, 375, 232));
  assert.equal(p.tip.textContent, 'Front 50% / Left 50%');
  assert.equal(p.tip.hidden, false, 'no run: shown too');
  // a chart's move does not take the car's tooltip away, and the car's leave only its own
  p.S.replay = {};
  p.chartTipLeave(p.ev(p.canvas('replaygg', 0, 0, 1, 1), 0, 0));
  assert.equal(p.tip.hidden, false);
  // the double-click on the car still clears the trail with the tooltip showing, and the tooltip stays
  p.trailDoubleClick(Object.assign(p.ev(view, 375, 232), { preventDefault() {}, stopPropagation() {} }));
  assert.deepEqual(p.cleared, ['car']);
  assert.equal(p.tip.hidden, false);
  // folded or hidden, or the table on another car: none
  p.readoutKept.layout = null;
  p.carTipMove(p.ev(view, 375, 232));
  assert.equal(p.tip.hidden, true, 'folded');
  p.readoutKept.layout = '';
  p.els.readout.hidden = true;
  assert.equal(p.carTipAt(375, 232), null, 'the box hidden');
  p.els.readout.hidden = false;
  assert.equal(p.carTipAt(375, 232), 'Front 50% / Left 50%');
  // each chart's double-click clears with its tooltip showing (the tooltip lets the pointer through: app.css)
  p.RP.gg = { W: 150, H: 150, edge: 1.5, seen: new Uint8Array([1, 1]) };
  p.RP.slide = { W: 200, H: 150, edge: 50, seen: new Uint8Array([1, 1]) };
  const L = p.suspLayout(150, 150);
  p.RP.susp = { L, W: 150, H: 150, bars: [0, 1, 2, 3].map(() => ({ rest: 0.1, ends: { lo: 0, hi: 0.2 } })), seen: new Uint8Array([1, 1]), played: [new Float64Array([1])] };
  for (const [id, x, y, clear] of [['replaygg', 75, 75, p.clearGG], ['replayslide', 100, 100, p.clearSlide],
    ['replaysusp', L.bars[0].x + 2, L.bars[0].y + 2, p.clearSusp]]) {
    // fix 1: each canvas's box the size its chart was drawn at; this chart's own tooltip showing
    const st0 = { replaygg: p.RP.gg, replayslide: p.RP.slide, replaysusp: p.RP.susp }[id];
    p.hideChartTip();
    p.chartTipMove(p.ev(p.canvas(id, 0, 0, st0.W, st0.H), x, y));
    assert.equal(p.tip.hidden, false, id);
    assert.equal(p.owner(), { replaygg: 'gg', replayslide: 'slide', replaysusp: 'susp' }[id]);
    const st = { replaygg: p.RP.gg, replayslide: p.RP.slide, replaysusp: p.RP.susp }[id];
    clear();
    assert.deepEqual([...st.seen], [0, 0], `${id}: cleared`);
    assert.equal(p.tip.hidden, false, `${id}: the tooltip stays`);
  }
  for (const [id, f] of [['replaygg', 'clearGG'], ['replayslide', 'clearSlide'], ['replaysusp', 'clearSusp']]) {
    assert.ok(body('layout').includes(`$('#${id}').addEventListener('dblclick', ${f});`), id);
  }
  assert.ok(body('layout').includes("$('.viewstage').addEventListener('dblclick', trailDoubleClick, { capture: true });"));
  // the box: opaque, over every box in the view, letting the pointer through, the numbers' font, hidden by [hidden]
  assert.match(css, /\.charttip\{position:absolute;left:0;top:0;z-index:7;pointer-events:none;white-space:nowrap;[^}]*font:11\.5px "SF Mono",Menlo,Consolas,var\(--wide-fonts\),monospace;[^}]*background:var\(--surface\);border:1px solid var\(--line\)/);
  assert.match(css, /\.charttip\[hidden\]\{display:none\}/);
  const z = [...css.matchAll(/z-index:(\d+)/g)].map(m => Number(m[1])).filter(v => v < 50);
  assert.equal(Math.max(...z), 7, 'above every box over the view (the page\'s own tip box, 50, is fixed and not in the stage)');
  // nothing in the section stops an event or keeps its default
  assert.ok(!/preventDefault|stopPropagation/.test(TIP_SECTION()));
});

test('drive round 101 fix 1: the place under the mouse scaled to the size the chart was drawn at, when its box on screen is another size', async () => {
  const p = await tipPage();
  // each canvas's box twice the size its chart was drawn at (a resize before the next draw), at (10, 20) on screen
  p.RP.gg = { W: 150, H: 150, edge: 1.5 };
  p.chartTipMove(p.ev(p.canvas('replaygg', 10, 20, 300, 300), 10 + 2 * (75 + 28), 20 + 2 * (75 - 22)));
  assert.equal(p.tip.textContent, '0.56 R / +0.44', 'the G chart: the value drawn there');
  p.RP.slide = { W: 200, H: 150, edge: 50 };
  const a = -12 * Math.PI / 180, sx = 100 + Math.sin(a) * 35 * 2.56, sy = 136 - Math.cos(a) * 35 * 2.56;
  p.chartTipMove(p.ev(p.canvas('replayslide', 10, 20, 400, 300), 10 + 2 * sx, 20 + 2 * sy));
  assert.equal(p.tip.textContent, '12° L / 35 km/h', 'the sideways chart');
  const L = p.suspLayout(150, 150);
  p.RP.susp = { L, W: 150, H: 150, bars: [0, 1, 2, 3].map(() => ({ rest: 0.1, ends: { lo: 0, hi: 0.2 } })) };
  const b = L.bars[3];
  p.chartTipMove(p.ev(p.canvas('replaysusp', 10, 20, 300, 300), 10 + 2 * (b.x + L.barW / 2), 20 + 2 * (b.y + 0.34 * L.barH)));
  assert.equal(p.tip.textContent, 'RR +32 mm', 'the suspension chart');
  // only the width doubled: each axis on its own
  p.chartTipMove(p.ev(p.canvas('replaygg', 10, 20, 300, 150), 10 + 2 * (75 + 28), 20 + 75 - 22));
  assert.equal(p.tip.textContent, '0.56 R / +0.44');
  // not drawn yet, or a box of no size: nothing
  p.RP.susp = { L, W: 0, H: 0, bars: p.RP.susp.bars };
  p.hideChartTip();
  p.chartTipMove(p.ev(p.canvas('replaysusp', 10, 20, 300, 300), 10 + 2 * (b.x + 2), 20 + 2 * (b.y + 2)));
  assert.equal(p.tip.hidden, true, 'not drawn: hidden');
  p.chartTipMove(p.ev(p.canvas('replaygg', 10, 20, 150, 150), 10 + 75, 20 + 75));
  assert.equal(p.tip.hidden, false);
  p.chartTipMove(p.ev(p.canvas('replaygg', 10, 20, 0, 0), 10, 20));
  assert.equal(p.tip.hidden, true, 'no box');
  assert.match(TIP_SECTION(), /\(e\.clientX - r\.left\) \* d\.W \/ r\.width, \(e\.clientY - r\.top\) \* d\.H \/ r\.height\)/);
});

test('drive round 101 fix 1: the weight dot in the accent colour, as the charts\' dot of now, greyed with the drawing off the setup', () => {
  // a mark's colour, inline as the charts give theirs (app.css keeps --accent out of its fill rules: text roles only)
  assert.match(body('drawPanel'), /dot = sv\('circle', \{ class: 'rdot', r: P\.dotR, style: 'fill:var\(--accent\)' \}\);/);
  assert.equal([...css.matchAll(/\.rdot\b/g)].length, 0, 'no rule of the sheet over it: one look, in every state');
  assert.equal([...src.matchAll(/'rdot'/g)].length, 1, 'the one dot, made once per drawing');
  assert.match(body('drawGG'), /ctx\.fillStyle = col\('--accent'\);\n {2}ctx\.beginPath\(\);\n {2}ctx\.arc\(x, y, 3,/);
  assert.match(css, /\.readsvg \.rdash\{stroke:var\(--fg-strong\);stroke-width:1;stroke-dasharray:2 2;opacity:\.7\}/, 'the dashed lines keep their style');
  // the layer that holds the dot is a .readsvg, greyed with the rest
  assert.match(css, /\.readout\.offsetup \.readsvg\{opacity:\.55;filter:grayscale\(1\)\}/);
  assert.match(body('readoutParts'), /const top = sv\('svg', \{ class: 'readsvg readtop'/);
  // the help does not name the dot's colour
  assert.ok(!/dot[^.]*\b(white|black|grey|gray|cyan|blue|accent|bright)\b/i.test(shown(body('readoutHelpLines'))));
});

test('drive round 101 (round 102): the suspension chart\'s and the car\'s tooltips on every car, the same places giving the same texts', async () => {
  const s = await tipPage();
  const L = s.suspLayout(150, 150);
  const susp = { L, bars: [0, 1, 2, 3].map(() => ({ rest: 0.1, ends: { lo: 0, hi: 0.2 } })) };
  for (const car of ['lancia-stratos', 'alfa-romeo-gta-1300-junior-1972', 'mini-cooper-s-1964', 'skoda-fabia-rs-rally2-2022']) {
    const p = await tipPage(car);
    p.RP.susp = susp;
    assert.equal(p.chartTipText('susp', L.bars[0].x + 2, L.bars[0].y + 2).slice(0, 3), 'FL ', car);
    assert.equal(p.carTipAt(375, 232), 'Front 50% / Left 50%', car);
    p.RP.gg = { W: 150, H: 150, edge: 1.5 };
    assert.equal(p.chartTipText('gg', 75, 75), '0.00 / 0.00', car);
  }
  // the tooltip's section asks nothing of the car
  assert.ok(!/\bslug\b|newPanel|NEW_PANEL_CARS|suspOn/.test(TIP_SECTION()));
});

test('drive round 101: the four drawing areas lose their title; their help panels hold what the titles said; labels stay', () => {
  const l = shown(body('layout'));
  for (const id of ['replaygg', 'replayslide', 'replaysusp']) {
    const canvas = l.slice(l.indexOf(`h('canvas', { class: '${id}', id: '${id}'`), l.indexOf('}),', l.indexOf(`id: '${id}'`)));
    assert.ok(canvas.length > 0 && !canvas.includes('title:'), id);
    assert.ok(canvas.includes("'aria-label':"), `${id}: its label stays`);
  }
  for (const gone of ['Sideways g across, forward g up (braking is down).', 'Slides in left turns are on the left, in right turns on the right.',
    "Each wheel's travel, compressed is up."]) assert.ok(!srcShown.includes(gone), gone);
  // what each title said, in its chart's help: the axes, the sides of the turns, up compressed; and the double-click
  assert.ok(boxHelpLines('gg-help', "id: 'slidetab'").join(' ').includes('Left and right is sideways g, up is speeding up, down is braking.'));
  assert.ok(boxHelpLines('gg-help', "id: 'slidetab'").includes('Double-click the G chart to clear the part you have played.'));
  const slide = boxHelpLines('slide-help', "class: 'viewctl viewopts'").join(' ');
  assert.ok(slide.includes('to the left in a left turn, to the right in a right turn.') && slide.includes('Double-click the sideways chart to clear the part you have played.'));
  const susp = boxHelpLines('susp-help', "class: 'replayboxes'").join(' ');
  assert.ok(susp.includes('how much of its travel each wheel uses') && susp.includes('Up is compressed, down is extended.') && susp.includes('Double-click the chart to clear the part you have played.'));
  // the car's title stays (the box lets the pointer through, so it is the drawing's text, never a browser tooltip)
  assert.match(body('drawPanel'), /const carTitle = sv\('title', \{\}, look\.car\)/);
  assert.match(body('drawReadout'), /putText\(shape\.carTitle, carText\);/); // round 102: the panel's one entry
});

test('drive round 101 fix 1 (amendment): the arrow over the panel\'s car, set and cleared with its tooltip; the hand elsewhere and while dragging', async () => {
  const p = await tipPage(), view = p.view;
  assert.equal(p.arrow(), false, 'the hand at first');
  // over the car's body: the tooltip and the arrow together; moving on over it writes nothing again
  p.carTipMove(p.ev(view, 375, 232));
  assert.deepEqual([p.tip.hidden, p.arrow()], [false, true]);
  const toggles = view.toggles;
  p.carTipMove(p.ev(view, 380, 240));
  p.carTipMove(p.ev(view, 381, 240));
  assert.equal(view.toggles, toggles, 'no class written while nothing changed');
  // off the body: both go
  p.carTipMove(p.ev(view, 299, 230));
  assert.deepEqual([p.tip.hidden, p.arrow()], [true, false]);
  // a button held (a drag of the view started on the car): the hand again
  p.carTipMove(p.ev(view, 375, 232));
  p.carTipMove(p.ev(view, 376, 232, { buttons: 1 }));
  assert.deepEqual([p.tip.hidden, p.arrow()], [true, false]);
  // leaving the stage, folding the panel (hideChartTip('car')), closing the replay (hideChartTip())
  for (const hide of [() => p.hideChartTip('car'), () => p.hideChartTip()]) {
    p.carTipMove(p.ev(view, 375, 232));
    assert.equal(p.arrow(), true);
    hide();
    assert.deepEqual([p.tip.hidden, p.arrow()], [true, false]);
  }
  p.carTipMove(p.ev(view, 375, 232));
  p.readoutKept.layout = null; // folded: the next move finds no car
  p.carTipMove(p.ev(view, 375, 232));
  assert.equal(p.arrow(), false);
  p.readoutKept.layout = '';
  // a chart's tooltip never gives the view the arrow, and takes it away if the car had it
  p.carTipMove(p.ev(view, 375, 232));
  p.RP.gg = { W: 150, H: 150, edge: 1.5 };
  p.chartTipMove(p.ev(p.canvas('replaygg', 0, 0, 150, 150), 75, 75));
  assert.deepEqual([p.tip.hidden, p.arrow()], [false, false]);
  // the leave of the stage and the fold and the close call the hiding that clears it
  assert.match(body('layout'), /\$\('\.viewstage'\)\.addEventListener\('pointerleave', \(\) => hideChartTip\('car'\), \{ passive: true \}\);/);
  assert.match(body('setReadoutOpen'), /if \(!open\) hideChartTip\('car'\);/);
  assert.match(body('closeReplay'), /\n {2}hideChartTip\(\); \/\/ round 101\n/);
  // the rule: the arrow over the hand, and the grabbing hand of a press after it, of the same weight, so it wins
  const rule = css.indexOf('#view.overcar{cursor:default}'), active = css.indexOf('#view:active{cursor:grabbing}');
  assert.ok(css.indexOf('#view{display:block;') < rule && rule > 0 && rule < active, 'the hand, then the arrow, then grabbing');
  assert.equal([...css.matchAll(/overcar/g)].length, 1, 'one rule');
  assert.equal([...src.matchAll(/'overcar'/g)].length, 2, 'set and read in carCursor only');
});

// ------------------------------------------------------------------ round 103: each wheel's spin and lock on the Stratos panel

test('drive round 103: the tooltip on a wheel: its letters and its spin or lock, inside its block grown by 2 px, in place of the car\'s; none without a run', async () => {
  const p = await tipPage(), P = p.PANEL;
  const view = p.view;
  // the drawing 1:1 on screen, the car's body at (300, 200): a place (x, y) of the drawing is (300 + x - carX, 200 + y - carY)
  const at = (x, y) => p.ev(view, 300 + x - P.carX, 200 + y - P.carY);
  const carText = (x, y) => p.carTipText((x - P.carX) / P.carW, 1 - (y - P.carY) / P.carH);
  // A7: each block wheelW x wheelH (32 x 10), its middle wheelX (30) px in from the nose or the rear end, on the body's
  // edge line; FL, FR at the nose, the left ones at the top
  const box = (front, top) => ({ x: (front ? P.carX + P.carW - P.wheelX : P.carX + P.wheelX) - P.wheelW / 2,
    y: (top ? P.carY : P.carY + P.carH) - P.wheelH / 2, w: P.wheelW, h: P.wheelH });
  assert.deepEqual([0, 1, 2, 3].map(k => p.wheelBox(k)), [box(true, true), box(true, false), box(false, true), box(false, false)]);
  assert.deepEqual(p.wheelBox(0), { x: 185, y: 17, w: 32, h: 10 });
  const mid = k => { const b = p.wheelBox(k); return [b.x + b.w / 2, b.y + b.h / 2]; };
  p.readoutKept.shape.slip = [0.35, -1, 0.004, Number.NaN];
  const texts = [0, 1, 2, 3].map(k => { p.carTipMove(at(...mid(k))); return p.tip.hidden ? null : p.tip.textContent; });
  assert.deepEqual(texts, ['FL spin 35%', 'FR lock 100%', 'RL 0%', 'RR in the air']);
  assert.equal(p.owner(), 'car', 'the car\'s tooltip, so the arrow and its hiding are the car\'s');
  assert.equal(p.arrow(), true, 'the arrow over a wheel too');
  // the 2 px round the block, also where it leaves the body (over its top edge)
  const b = p.wheelBox(0), [cx, cy] = mid(0);
  for (const [x, y] of [[b.x - 2, cy], [b.x + b.w + 2, cy], [cx, b.y - 2], [cx, b.y + b.h + 2]]) {
    p.carTipMove(at(x, y));
    assert.equal(p.tip.textContent, 'FL spin 35%', `${x}, ${y}: inside the margin`);
  }
  p.carTipMove(at(cx, b.y - 2.1));
  assert.equal(p.tip.hidden, true, 'beyond the margin, off the body: none');
  p.carTipMove(at(b.x - 2.1, cy));
  assert.equal(p.tip.textContent, carText(b.x - 2.1, cy), 'beyond the margin, on the body: the car\'s');
  assert.equal(p.tip.textContent, 'Front 68% / Left 100%');
  p.carTipMove(at(P.carX + P.carW / 2, P.carY + P.carH / 2));
  assert.equal(p.tip.textContent, 'Front 50% / Left 50%', 'the car\'s everywhere else');
  // the number never above 999; a value that rounds to 0
  p.readoutKept.shape.slip = [12, -0.004, -0.006, 9.994];
  assert.deepEqual([0, 1, 2, 3].map(k => p.carTipAt(300 + mid(k)[0] - P.carX, 200 + mid(k)[1] - P.carY)),
    ['FL spin 999%', 'FR 0%', 'RL lock 1%', 'RR spin 999%']);
  // a button held: none
  p.carTipMove(Object.assign(at(cx, cy), { buttons: 1 }));
  assert.equal(p.tip.hidden, true);
  // no run: the car's own rule (inside the body only, its shares)
  p.S.replay = null;
  p.carTipMove(at(cx, cy + 2));
  assert.equal(p.tip.textContent, carText(cx, cy + 2), 'on the body: the car\'s');
  p.carTipMove(at(cx, b.y + 1));
  assert.equal(p.tip.hidden, true, 'off the body: none');
  // the letters outside tr, as the suspension chart's: one template of the letters, a space and the value's text
  assert.ok(TIP_SECTION().includes('if (carTipOnWheel) return parts.shape.slip[k] === null ? WHEEL_LETTERS[WHEELS[k].join(\' \')]\n'
    + '    : `${WHEEL_LETTERS[WHEELS[k].join(\' \')]} ${slipText(parts.shape.slip[k])}`;'));
  assert.ok(src.includes('\nconst WHEEL_TIP_PX = 2;\n'));
});

test('drive round 103: a wheel\'s tooltip follows the moment drawn under a still mouse, written only when it changed', async () => {
  const p = await tipPage(), P = p.PANEL, b = p.wheelBox(0);
  const ev = p.ev(p.view, 300 + b.x + b.w / 2 - P.carX, 200 + b.y + b.h / 2 - P.carY);
  p.readoutKept.shape.slip = [0.35, 0, 0, 0];
  p.carTipMove(ev);
  assert.equal(p.tip.textContent, 'FL spin 35%');
  const writes = p.tip.writes;
  p.readoutKept.shape.slip = [-0.5, 0, 0, 0];
  p.carTipAgain();
  assert.equal(p.tip.textContent, 'FL lock 50%');
  // the same text: neither the text nor the place written again
  p.tip.style.transform = 'unchanged';
  p.carTipAgain();
  assert.equal(p.tip.writes, writes + 1, 'the same text: not written again');
  assert.equal(p.tip.style.transform, 'unchanged', 'nor moved');
  // hidden (the mouse left, the panel folded, the replay closed): nothing shown again
  p.hideChartTip();
  p.carTipAgain();
  assert.equal(p.tip.hidden, true);
  // a chart's tooltip is not the car's: left alone
  p.RP.gg = { W: 150, H: 150, edge: 1.5 };
  p.chartTipMove(p.ev(p.canvas('replaygg', 0, 0, 150, 150), 75, 75));
  p.carTipAgain();
  assert.equal(p.tip.textContent, '0.00 / 0.00');
  // drawMoment asks after drawing the panel; the panel keeps each wheel's value for it (updatePanel)
  assert.ok(body('drawMoment').includes('  drawReadout(snap, arb, frontShareAround(...weight), leftShareAround(...weight));\n  carTipAgain();'));
  assert.match(body('updatePanel'), /shape\.slip\[k\] = c\.slip;\n {4}slipFill\(shape\.fills\[k\], wheelBox\(k\), c\.slip\);/);
});

test('drive round 103: drawMoment gives each corner its spin or lock at the record drawn (round 102: on every car); task 2: the game\'s own slip ratio, no tyre radii', () => {
  const d = body('drawMoment');
  assert.ok(d.includes('  const slips = wheelSlipAround(R.cols, mo.index);\n'
    + '  for (const c of snap) c.slip = R.cols.slipRatio ? slips[WHEELS.findIndex(([w, side]) => w === c.w && side === c.side)]\n'));
  assert.ok(!/newPanel|NEW_PANEL_CARS/.test(src), 'no switch');
  assert.ok(!/slipRadii/.test(src), 'no radii for the slip');
  assert.equal([...src.matchAll(/\bwheelSlipAround\(/g)].length, 1, 'worked out in drawMoment only') && assert.equal([...src.matchAll(/\bwheelSlip\(/g)].length, 0);
  // no marks of the whole run (A4)
  assert.ok(!/slipPeaks|SLIP_HOLD_S|rpeak/.test(src + tele));
});

// ------------------------------------------------------------------ drive round 104: the g of the moment on the G chart

test('drive round 104: the row and the tab\'s numbers in the gear box\'s look, on one line, the tab\'s gaps wider after the name', () => {
  const rule = sel => {
    const at = css.indexOf(`\n${sel}{`);
    assert.ok(at >= 0, sel);
    return css.slice(at + sel.length + 2, css.indexOf('}', at));
  };
  // the values: the gear box's numbers' font family and colour, at the tooltip's number size (round 105: 11.5 px, not 12 px)
  const numbers = rule('.replaydash .v').match(/font:[^;]*;/)[0].replace('font:12px', 'font:11.5px');
  assert.ok(rule('.glat,.glong').startsWith(numbers), 'the numbers font');
  // round 105 (9): bright in the open row only; the tab's numbers take the tab's own colour (no colour rule of theirs)
  assert.equal(rule('.ggnow .glat,.ggnow .glong'), 'color:var(--fg-strong)');
  const tabRules = cssRules().filter(([sel, b]) => /color/.test(b) && sel.split(',').some(x => !x.includes('.ggnow') && (/(^|\s)\.(glat|glong)$/.test(x.trim()) || /ggtab/.test(x))));
  assert.deepEqual(tabRules, [], 'no colour rule reaches the tab\'s numbers');
  assert.ok(!/fg-strong|font-weight/.test(rule('.glat,.glong') + rule('.charttab .glat') + rule('.charttab .glong')));
  assert.ok(rule('.glat,.glong').startsWith('font:11.5px "SF Mono",Menlo,Consolas,monospace;'));
  assert.match(css, /\.charttip\{[^}]*font:11\.5px "SF Mono",Menlo,Consolas,/, 'the same size as the tooltip');
  // the row: the gear box's labels' size and muted colour; one line, never wrapping; under the bar's kind of line
  const row = rule('.ggnow');
  for (const part of ['display:flex', 'font-size:11.5px', 'color:var(--muted-text)', 'white-space:nowrap', 'border-bottom:1px solid var(--line)']) {
    assert.ok(row.includes(part), part);
  }
  assert.ok(rule('.replaydash').includes('font-size:11.5px;color:var(--muted-text)'));
  assert.match(rule('.ggnow>span'), /display:flex/);
  // in the row lat left (its digits stand still when its side goes), long right (when its sign goes)
  assert.equal(rule('.ggnow .glat'), 'text-align:left');
  assert.equal(rule('.ggnow .glong'), 'text-align:right');
  // the tab: one line already (.charttab nowrap); lat right-aligned by the muted dot, long left-aligned
  assert.match(rule('.charttab'), /white-space:nowrap/);
  assert.equal(rule('.charttab .gdot'), 'display:inline-block;width:14px;text-align:center;color:var(--muted-text)');
  assert.equal(rule('.charttab .glat'), 'text-align:right');
  assert.equal(rule('.charttab .glong'), 'text-align:left');
  // the gap after the name (the tab's own gap and the numbers' margin) wider than the gaps around the dot
  const px = (text, name) => Number(text.match(new RegExp(String.raw`(?:^|;)${name}:(\d+)px`))[1]);
  const nums = rule('.charttab .ggnums');
  assert.ok(px(rule('.charttab'), 'gap') + px(nums, 'margin-left') > 0, 'name to numbers wider than number to number');
  assert.equal(/(?:^|;)gap:0(?:;|$)/.test(nums), true, 'round 105: no space between the numbers\' rooms and the dot\'s box');
  // the canvas keeps its sizes
  assert.match(css, /\.replaygg\{display:block;width:150px;aspect-ratio:1;/);
  assert.match(css, /\.replayggbox\.big \.replaygg\{width:min\(300px, max\(150px, calc\(100cqw - 180px\)\)\)\}/);
});

test('drive round 104: drawMoment writes the row and the tab whether the chart is open or not; the tooltip stays lat / long', () => {
  const d = body('drawMoment');
  const dash = d.slice(d.indexOf('const latNow'), d.indexOf('// the map of the line driven'));
  assert.match(dash, /\['gg-lat', latNow\], \['ggtab-lat', latNow\], \['gg-long', longNow\], \['ggtab-long', longNow\]/);
  assert.equal([...dash.matchAll(/\blatText\(/g)].length, 1);
  assert.equal([...dash.matchAll(/\blongText\(/g)].length, 1);
  assert.doesNotMatch(dash, /CHART_OPEN|hidden|replayggbox|ggtab'\)/, 'no condition on the chart being open');
  assert.match(dash, /if \(v && v\.textContent !== text\) v\.textContent = text;/);
  // the chart's own tooltip as it was
  assert.ok(src.includes("tr('{0} / {1}', latText(p.lat), longText(p.long))"));
});

// ------------------------------------------------------------------ drive round 105: small fixes after rounds 103 and 104

test('drive round 105 fix 1: a wheel has no tooltip without a slip to show: the car\'s own rule; in the air only for NaN', async () => {
  const p = await tipPage(), P = p.PANEL, b = p.wheelBox(0);
  const [mx, my] = [b.x + b.w / 2, b.y + b.h / 2];
  const ev = p.ev(p.view, 300 + mx - P.carX, 200 + my - P.carY);
  // a run loaded, the panel with no slip yet (or the replay failed: the car at rest, slip undefined)
  p.readoutKept.shape.slip = [];
  p.carTipMove(ev);
  assert.equal(p.tip.textContent, p.carTipText((mx - P.carX) / P.carW, 1 - (my - P.carY) / P.carH), 'the car\'s tooltip');
  p.readoutKept.shape.slip = [undefined, 0, 0, 0];
  p.carTipMove(ev);
  assert.ok(!p.tip.textContent.includes('FL') && !p.tip.textContent.includes('air'));
  // a wheel in the air: NaN says it
  p.readoutKept.shape.slip = [Number.NaN, 0, 0, 0];
  p.carTipMove(ev);
  assert.equal(p.tip.textContent, 'FL in the air');
});

test('task 2 fix: a run without slipRatio: the wheel\'s tooltip has its letters and no spin or lock part; a wheel without load still says it is in the air', async () => {
  const p = await tipPage(), P = p.PANEL;
  const mid = k => { const b = p.wheelBox(k); return [b.x + b.w / 2, b.y + b.h / 2]; };
  // null: the slip is not known (no column); NaN: in the air
  p.readoutKept.shape.slip = [null, Number.NaN, null, null];
  assert.deepEqual([0, 1, 2, 3].map(k => p.carTipAt(300 + mid(k)[0] - P.carX, 200 + mid(k)[1] - P.carY)),
    ['FL', 'FR in the air', 'RL', 'RR']);
  // the details' Slip column and the fill: as for a wheel in the air, the dash and no fill
  const { slipCell } = pageFunction(`${body('slipCell')}\nreturn { slipCell };`)();
  assert.deepEqual(slipCell(null), { text: '—', look: '' });
  // drawMoment: the game's slip when the run has the column; else null, or NaN for a wheel without load at the record drawn
  assert.ok(body('drawMoment').includes('  const slips = wheelSlipAround(R.cols, mo.index);\n'
    + '  for (const c of snap) c.slip = R.cols.slipRatio ? slips[WHEELS.findIndex(([w, side]) => w === c.w && side === c.side)]\n'
    + '    : c.airborne ? Number.NaN : null;\n'));
});

test('drive round 105 fix 2: the refresh at each frame does nothing unless the mouse was over a wheel, and reads no layout then', async () => {
  const p = await tipPage(), P = p.PANEL, b = p.wheelBox(0);
  const wheel = p.ev(p.view, 300 + b.x + b.w / 2 - P.carX, 200 + b.y + b.h / 2 - P.carY);
  const bodyEv = p.ev(p.view, 375, 232);
  let reads = 0;
  const rect = p.readoutKept.shape.body.getBoundingClientRect;
  p.readoutKept.shape.body.getBoundingClientRect = () => { reads++; return rect(); };
  p.readoutKept.shape.slip = [0.35, 0, 0, 0];
  // the mouse over the body, off the wheels: a frame reads no layout and writes no text
  p.carTipMove(bodyEv);
  const [r0, w0] = [reads, p.tip.writes];
  p.carTipAgain();
  p.carTipAgain();
  assert.deepEqual([reads, p.tip.writes], [r0, w0], 'no layout read, no text built');
  // over a wheel: it follows the run
  p.carTipMove(wheel);
  p.readoutKept.shape.slip = [-0.5, 0, 0, 0];
  const r1 = reads;
  p.carTipAgain();
  assert.ok(reads > r1);
  assert.equal(p.tip.textContent, 'FL lock 50%');
  // hidden: the place is gone, so a frame reads nothing, even if the tooltip is shown by another place's move later
  p.hideChartTip('car');
  const r2 = reads;
  p.carTipAgain();
  assert.equal(reads, r2);
  p.carTipMove(wheel);
  p.hideChartTip();
  p.carTipMove(bodyEv); // the car's tooltip again, now off a wheel
  const r3 = reads;
  p.carTipAgain();
  assert.equal(reads, r3, 'the place of the wheel was cleared by the hide and not kept by the move over the body');
  // the close of the replay clears it as well
  assert.match(body('closeReplay'), /\n {2}hideChartTip\(\); \/\/ round 101\n {2}carTipPlace = null; \/\/ round 105\n/);
  assert.match(body('hideChartTip'), /tipOwner = null;\n {2}carTipPlace = null; \/\/ round 105\n/);
});

test('drive round 105 fix 3: a fill narrower than 0.5 px is not drawn', () => {
  const attrs = {}, el = { getAttribute: k => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; } };
  const { slipFill, SLIP_COLOURS } = pageFunction('put', 'fix1', 'SLIP_COLOURS', `${body('slipFill')}\nreturn { slipFill, SLIP_COLOURS };`)(
    (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v); }, v => v.toFixed(1), { spin: '--throttle', lock: '--brake' });
  assert.ok(SLIP_COLOURS);
  const b = { x: 0, y: 0, w: 32, h: 10 }; // half of it: 16 px; 0.4 px is a share of 0.025, 0.6 px of 0.0375
  slipFill(el, b, 0.4 / 16);
  assert.equal(attrs.display, 'none', '0.4 px hidden');
  slipFill(el, b, 0.6 / 16);
  assert.equal(attrs.display, 'inline', '0.6 px shown');
  assert.equal(attrs.width, '0.6');
  slipFill(el, b, -0.4 / 16);
  assert.equal(attrs.display, 'none', 'a lock too');
  slipFill(el, b, 0);
  assert.equal(attrs.display, 'none');
});

test('drive round 105 fix 4: the Spin / lock cells are greyed with the other columns while the setup is not the run\'s', () => {
  const rules = cssRules().filter(([sel]) => sel.includes('.offsetup'));
  const names = rules.filter(([, b]) => b.includes('opacity:.55') && b.includes('var(--muted-text)')).flatMap(([sel]) => sel.split(',').map(s => s.trim()));
  // the table's cells: its first cell is the name's th, the values from the second, Spin / lock the sixth
  for (const n of [2, 3, 4, 5, 6]) assert.ok(names.includes(`.readout.offsetup .simtable td:nth-child(${n})`), `cell ${n}`);
  assert.match(body('detailCells'), /h\('th', \{\}, look\.names\[r\.w\]\[r\.side > 0 \? 0 : 1\]\), r\.spring, r\.stiff, r\.tyre, r\.stop, r\.slip/);
});

test('drive round 105 fix 7: the tab\'s dot is a box of 14 px of its own with its glyph centred, no gap round it', () => {
  assert.equal(cssDecl('.charttab .gdot', 'display'), 'inline-block');
  assert.equal(cssDecl('.charttab .gdot', 'width'), '14px');
  assert.equal(cssDecl('.charttab .gdot', 'text-align'), 'center');
  assert.equal(cssDecl('.charttab .ggnums', 'gap'), '0');
  // the rooms hold no padding or margin of their own that would make the two sides differ
  for (const sel of ['.charttab .glat', '.charttab .glong']) assert.ok(!/padding|margin/.test(css.match(new RegExp(`\\n${sel.replace(/\./g, '\\.')}\\{[^}]*\\}`))[0]), sel);
});

test('drive round 105 fix 8: the values at 11.5 px, and the open row\'s contents at most 146 px (font-file measure) in every language', () => {
  assert.equal(cssDecl('.glat', 'font').split(' ')[0], '11.5px');
  // Measured with fontTools from the Windows font files, no kerning: Consolas advance 1126/2048 em, 11.5 px
  const ch = 1126 / 2048 * 11.5;
  // Segoe UI / Yu Gothic UI at 11.5 px: Lat g + Long g, G lat + G long, 横G + 前後G
  // (Microsoft YaHei UI for 横G + 纵G); the French and the Italian words are the Spanish ones
  const labels = { en: 25.08 + 35.35, es: 23.57 + 33.84, ja: 19.39 + 30.89, fr: 23.57 + 33.84, de: 25.19 + 29.42, it: 23.57 + 33.84, zh: 20.05 + 20.05 };
  const rooms = { en: 6 + 5, es: 6 + 5, ja: 7 + 5, fr: 6 + 5, de: 6 + 5, it: 6 + 5, zh: 7 + 5 }; // gRooms (round 104's test): in ch
  const ggnow = cssDecl('.ggnow', 'padding'), pad = Number.parseFloat(ggnow.split(' ')[1]);
  const gap = cssDecl('.ggnow', 'gap'), inner = cssDecl('.ggnow>span', 'gap');
  assert.deepEqual([ggnow, gap, inner], ['2px 3px', '3px', '3px'], 'the row\'s spacing: 3 px padding, 3 px gaps');
  const spacing = 2 * pad + Number.parseFloat(gap) + 2 * Number.parseFloat(inner);
  const words = { es: ['G lat', 'G long'], fr: ['G lat', 'G long'], de: ['Quer', 'Längs'], it: ['G lat', 'G long'], zh: ['横G', '纵G'] };
  for (const [l, want] of Object.entries(words)) {
    const table = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    assert.deepEqual([table['Lat g'], table['Long g']], want, `the words measured here: ${l}`);
    // the room of the sideways value: its direction's letter, arrow or character
    assert.equal(Math.max(...['{0} L', '{0} R'].map(k => charUnits(table[k].replace('{0}', '0.00')))), rooms[l] - 5, l);
  }
  assert.deepEqual(Object.keys(labels), i18n.LANGS.map(l => l.code));
  for (const lang of Object.keys(labels)) {
    const width = labels[lang] + rooms[lang] * ch + spacing;
    assert.ok(width <= 146, `${lang}: ${width.toFixed(2)} px`);
  }
});

test('drive round 107 (round 102): the 3D view\'s help has no pedals paragraph on any car, with a run or without', () => {
  const p = viewHelpPage();
  p.S.replay = {};
  p.showHelp(true);
  assert.deepEqual(p.lines(), VIEW_HELP_RUN);
  assert.ok(!p.lines().some(l => /pedal/i.test(l)));
  p.S.replay = null;
  p.showHelp(true);
  assert.deepEqual(p.lines(), VIEW_HELP_REST);
  assert.ok(!/newPanel|panelCar/.test(body('showHelp')), 'nothing in it asks which car');
});

test('drive round 113: the 3D view\'s help says how the floor works, the same paragraph in both modes, just before the anti-roll bar\'s line', () => {
  const four = [
    "The shape of the floor under the car is approximated from the game's data.",
    'The physics simulation takes it into account.',
  ];
  const arb = 'The bold white U across each axle is its anti-roll bar.';
  const p = viewHelpPage();
  for (const replay of [null, {}]) {
    p.S.replay = replay;
    p.showHelp(true);
    const lines = p.lines(), mode = replay ? 'with a run' : 'without one';
    assert.equal(lines.filter(l => l === four.join(' ')).length, 1, `${mode}: the paragraph, once, its sentences in order`);
    assert.equal(lines.at(-2), four.join(' '), `${mode}: just before the anti-roll bar's line`);
    assert.equal(lines.at(-1), arb, `${mode}: the anti-roll bar's line still last`);
  }
  // each sentence its own key, written out in the source
  for (const s of four) assert.ok(body('showHelp').includes(`tr('${s}')`) || body('showHelp').includes(`tr(${JSON.stringify(s)})`), s);
});

// ------------------------------------------------------------------ drive round 136: one click on the 3D view plays or pauses

test('drive round 136: the 3D view\'s help has the click sentence between the two, in a replay only', () => {
  const sentence = 'Click the view to play or pause.';
  const p = viewHelpPage();
  p.showHelp(true);
  assert.ok(!p.lines().some(l => l.includes(sentence)), 'not without a run');
  assert.equal(p.lines()[0], 'Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset. Keys: W A S D turn the view, Q zooms out, E zooms in.');
  p.S.replay = {};
  p.showHelp(true);
  const [first] = p.lines();
  assert.equal(first.split(sentence).length, 2, 'once');
  assert.ok(first.indexOf('double-click to reset.') < first.indexOf(sentence) && first.indexOf(sentence) < first.indexOf('Keys: W A S D'));
  assert.ok(body('showHelp').includes("tr('Click the view to play or pause.')"));
});

test('drive round 136: the translations of the click sentence', () => {
  const key = 'Click the view to play or pause.', after = 'Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset.';
  const want = { es: 'Haz clic en la vista para reproducir o pausar.', ja: 'ビューをクリックすると再生または一時停止します。' };
  for (const [lang, text] of Object.entries(want)) {
    const raw = readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8');
    const table = JSON.parse(raw);
    assert.equal(table[key], text, lang);
    const keys = Object.keys(table);
    assert.equal(keys.indexOf(key), keys.indexOf(after) + 1, `${lang}: directly after the drag sentence`);
    assert.ok(!raw.includes('\r'), `${lang}: LF`);
  }
});


// ------------------------------------------------------------------ drive round 136 addendum 2: clicks, and double-clicks that must be quick

/** The page's click, press and double-click gate and togglePlay on stand-ins, with a clock the test sets. */
function clickPage(replay, { inBox = false, pick = null } = {}) {
  const calls = { updated: 0, asked: [] }; // drive round 157: asked, the places trackSnapAt was asked about
  const clock = { now: 100000 };
  const S = { replay }, RP = { dirty: false };
  const decl = src.match(/\nconst CLICKS = \[\], PRESSES = \[\];[^\n]*\n/);
  assert.ok(decl, 'CLICKS and PRESSES declared');
  const fns = ['togglePlay', 'viewClick', 'viewPress', 'viewDoubleGate'].map(body).join('\n');
  // drive round 157: and the snap point on a track at the click's place (pick: the one it finds, null none, or a function of
  // the place that gives it), with the real recordTime
  const page = pageFunction('S', 'RP', 'playKey', 'clickUndo', 'fastDoubleClick', 'performance', 'trackEvent', 'updateReplayControls', 'overViewBox', 'trackSnapAt', 'recordTime',
    `${decl[0]}\n${fns}\nreturn { togglePlay, viewClick, viewPress, viewDoubleGate, CLICKS, PRESSES };`)(S, RP, playKey, clickUndo, fastDoubleClick,
    { now: () => clock.now }, () => {}, () => { calls.updated++; }, () => inBox, at => { calls.asked.push(at); return typeof pick === 'function' ? pick(at) : pick; }, T.recordTime);
  const ev = (extra = {}) => ({ button: 0, target: { id: 'view' }, timeStamp: 0, stopped: 0, prevented: 0,
    stopImmediatePropagation() { this.stopped++; }, preventDefault() { this.prevented++; }, ...extra });
  /** A press at the clock's time, the click it makes, and a clock that moves on by gap ms. */
  const clickAfter = gap => { const e = ev({ timeStamp: clock.now }); p.viewPress(e); p.viewClick(e); clock.now += gap; };
  const p = { ...page, S, RP, clock, calls, ev, clickAfter };
  return p;
}
const runAt = (extra = {}) => ({ cols: { t: [0, 1, 2, 3], n: 4 }, time: 1.5, playing: false, dir: 1, ...extra });
/** A double-click as the browser sends it: two clicks 150 ms apart, then dblclick. Returns the dblclick event. */
function doubleClick(p, gap = 150) {
  p.clickAfter(gap); p.clickAfter(0);
  const e = p.ev();
  p.viewDoubleGate(e);
  return e;
}

test('drive round 136: a click over a box drawn on the view neither plays nor notes anything; outside one it does both', () => {
  const over = clickPage(runAt(), { inBox: true });
  over.viewClick(over.ev());
  assert.equal(over.S.replay.playing, false);
  assert.equal(over.CLICKS.length, 0);
  const out = clickPage(runAt());
  out.viewClick(out.ev());
  assert.equal(out.S.replay.playing, true);
  assert.equal(out.CLICKS.length, 1);
});

test('drive round 136: overViewBox is true inside (edges too) a shown box of the view, false outside, for a hidden box or none', () => {
  assert.match(src, /\n\/\/[^\n]*every box drawn over the view that lets the pointer through[^\n]*\nconst VIEW_BOXES = '\.readout, \.replaydash, #replaymapbox, \.warnbox';\n/);
  const boxes = {};
  const box = (l, t, r, b) => ({ getBoundingClientRect: () => ({ left: l, top: t, right: r, bottom: b, width: r - l, height: b - t }) });
  const stage = { querySelectorAll: sel => { assert.equal(sel, '.readout, .replaydash, #replaymapbox, .warnbox'); return Object.values(boxes); } };
  const over = pageFunction('$', `const VIEW_BOXES = '.readout, .replaydash, #replaymapbox, .warnbox';\n${body('overViewBox')}\nreturn overViewBox;`)(sel => (sel === '.viewstage' ? stage : null));
  const at = (x, y) => over({ clientX: x, clientY: y });
  assert.equal(at(50, 50), false, 'no box');
  for (const name of ['.readout', '.replaydash', '#replaymapbox', '.warnbox']) {
    for (const k of Object.keys(boxes)) delete boxes[k];
    boxes[name] = box(10, 20, 110, 120);
    assert.equal(at(50, 50), true, `${name}: inside`);
    assert.equal(at(10, 20), true, `${name}: its corner`);
    assert.equal(at(110, 120), true, `${name}: the far corner`);
    assert.equal(at(111, 50), false, `${name}: outside`);
    assert.equal(at(50, 121), false, `${name}: below`);
  }
  for (const k of Object.keys(boxes)) delete boxes[k];
  boxes['.warnbox'] = box(10, 20, 10, 20);
  assert.equal(at(10, 20), false, 'a hidden box (0 x 0)');
});

test('drive round 136: playing forward: click, click, fast double-click leaves it playing, forward, at the same time; the event goes on', () => {
  const p = clickPage(runAt({ playing: true }));
  p.clickAfter(150);
  p.S.replay.time = 1.7; p.clickAfter(0); // the run moved in between
  p.S.replay.time = 1.5;
  const e = p.ev();
  p.viewDoubleGate(e);
  assert.deepEqual([p.S.replay.playing, p.S.replay.dir, p.S.replay.time], [true, 1, 1.5]);
  assert.equal(e.stopped + e.prevented, 0, 'the event is not stopped');
  assert.equal(p.CLICKS.length, 0);
  assert.equal(p.RP.dirty, true);
  assert.ok(p.calls.updated >= 1);
});

test('drive round 136: paused backwards: click plays backwards, click pauses, fast double-click: paused, backwards, same time', () => {
  const p = clickPage(runAt({ dir: -1 }));
  p.clickAfter(150);
  assert.equal(p.S.replay.playing, true);
  p.S.replay.time = 0.9;
  p.clickAfter(0);
  assert.equal(p.S.replay.playing, false);
  p.viewDoubleGate(p.ev());
  assert.deepEqual([p.S.replay.playing, p.S.replay.dir, p.S.replay.time], [false, -1, 1.5]);
});

test('drive round 136: paused at the end, forward: a fast double-click leaves it paused at the end', () => {
  const p = clickPage(runAt({ time: 3 }));
  p.clickAfter(150);
  assert.equal(p.S.replay.time, 0, 'the first click started again from the start');
  p.clickAfter(0);
  p.viewDoubleGate(p.ev());
  assert.deepEqual([p.S.replay.playing, p.S.replay.dir, p.S.replay.time], [false, 1, 3]);
});

test('drive round 136: presses 400 ms apart: the double-click is stopped and does not count, the replay stays where the clicks left it', () => {
  const p = clickPage(runAt());
  p.clickAfter(400);
  p.clickAfter(0);
  const after = { ...p.S.replay };
  const notes = [...p.CLICKS];
  const e = p.ev();
  p.viewDoubleGate(e);
  assert.equal(e.stopped, 1);
  assert.equal(e.prevented, 1);
  assert.deepEqual({ ...p.S.replay }, after);
  assert.deepEqual(p.CLICKS, notes, 'the notes are untouched');
});

test('drive round 136: a fast double-click with only old notes puts nothing back, and does not stop the event', () => {
  const p = clickPage(runAt());
  p.clickAfter(150); p.clickAfter(0);
  p.clock.now += 5000;
  p.S.replay.time = 0.5; p.S.replay.playing = true;
  const e = p.ev();
  p.PRESSES.length = 0; p.PRESSES.push(1, 100); // fast presses, old notes
  p.viewDoubleGate(e);
  assert.deepEqual([p.S.replay.playing, p.S.replay.time], [true, 0.5]);
  assert.equal(e.stopped + e.prevented, 0);
});

test('drive round 136: a double-click over a box drawn on the view is left alone, slow or fast', () => {
  for (const gap of [400, 150]) {
    const p = clickPage(runAt());
    p.clickAfter(gap); p.clickAfter(0);
    const after = { ...p.S.replay };
    const notes = [...p.CLICKS];
    const boxed = clickPage(runAt(), { inBox: true });
    boxed.S.replay.time = 2;
    const e = boxed.ev();
    boxed.PRESSES.push(0, gap);
    boxed.viewDoubleGate(e);
    assert.equal(e.stopped + e.prevented, 0, `${gap} ms: the event is not touched`);
    assert.deepEqual([boxed.S.replay.playing, boxed.S.replay.time], [false, 2]);
    assert.ok(after && notes, 'unused');
  }
});

test('drive round 136: without a replay, or on another target than the canvas, the gate does nothing at all', () => {
  const none = clickPage(null);
  const e = none.ev();
  none.viewPress(e); none.viewClick(e); none.viewDoubleGate(e);
  assert.equal(e.stopped + e.prevented, 0);
  assert.equal(none.CLICKS.length, 0);
  const p = clickPage(runAt());
  p.clickAfter(400); p.clickAfter(0);
  const after = { ...p.S.replay };
  const bar = p.ev({ target: { id: 'resizebar' } });
  p.viewDoubleGate(bar);
  assert.equal(bar.stopped + bar.prevented, 0);
  assert.deepEqual({ ...p.S.replay }, after);
  // a press on another target is not kept
  p.PRESSES.length = 0;
  p.viewPress(p.ev({ target: { id: 'other' }, timeStamp: 5 }));
  p.viewPress(p.ev({ button: 2, timeStamp: 6 }));
  assert.equal(p.PRESSES.length, 0);
});

test('drive round 136: the lists keep the latest two only', () => {
  const p = clickPage(runAt());
  for (let i = 0; i < 5; i++) p.clickAfter(10);
  assert.equal(p.CLICKS.length, 2);
  assert.equal(p.PRESSES.length, 2);
});

test('drive round 136: the gate and the press listener are on the stage, and a run loaded or closed empties the lists', () => {
  assert.match(src, /\n {2}\$\('\.viewstage'\)\.addEventListener\('dblclick', viewDoubleGate, \{ capture: true \}\);\n/);
  assert.match(src, /\n {2}\$\('\.viewstage'\)\.addEventListener\('pointerdown', viewPress, \{ capture: true \}\);\n/);
  assert.match(src, /\n {2}view\.onClick = viewClick;\n/);
  assert.ok(!src.includes('onDoubleClick'));
  const use = body('useReplay');
  assert.match(use, /CLICKS\.length = 0;[^\n]*\n\s*PRESSES\.length = 0;[\s\S]*S\.replay = \{/);
  assert.match(body('closeReplay'), /CLICKS\.length = 0;[^\n]*\n\s*PRESSES\.length = 0;/);
});

test('drive round 136: viewClick does what Space without Shift does: plays or pauses in the direction set', () => {
  const run = replay => {
    const calls = [];
    const decl = src.match(/\nconst CLICKS = \[\], PRESSES = \[\];[^\n]*\n/)[0];
    // (drive round 157: no snap point on a track)
    new Function('S', 'togglePlay', 'playKey', 'performance', 'overViewBox', 'trackSnapAt', `${decl}${body('viewClick')}\nreturn viewClick;`)({ replay }, d => calls.push(d), playKey, { now: () => 0 }, () => false, () => null)({});
    return calls;
  };
  assert.deepEqual(run(null), []);
  assert.deepEqual(run({ playing: true, dir: -1 }), [-1]);
  assert.deepEqual(run({ playing: true, dir: 1 }), [1]);
  assert.deepEqual(run({ playing: false, dir: -1 }), [-1]);
  assert.deepEqual(run({ playing: false, dir: 1 }), [1]);
});

// ------------------------------------------------------------------ round 137: the run carries the companion app's version

test('drive round 137: the version travels with the run: read from the app after its records, from the file, kept and restored, written by Save', async () => {
  const load = body('loadRun');
  assert.ok(load.indexOf('companion.version()') > load.indexOf('telemetryRecords('), 'asked after the records were loaded');
  assert.match(body('openRunBytes'), /app: decoded\.app/);
  assert.doesNotMatch(body('openRunFile') + body('openRunBytes'), /companion\.version/, 'a file\'s run never takes the connected app\'s version');
  assert.match(body('restoreReplay'), /app: appVersionText\(kept\.app\)/);
  assert.match(body('keepReplay'), /app: R\.run\.app/);
  assert.match(body('saveRun'), /setup, setupName: setup\?\.name, app: R\.run\.app \}/);
  assert.match(src, /import \{[^}]*appVersionText[^}]*\} from '\.\/runfile\.js';/);
  // Save, run on stand-ins with the real file module (task 7, S2: through the app's dialog)
  const { decodeRun } = await import('../js/setups/runfile.js');
  const saved = async app => {
    const S = await runState({ replay: { run: { track: 'Greece Loutraki - Aghii Theodori', started: new Date(2026, 11, 7, 23, 35), app } } });
    const r = await saveRunCall(S);
    r.saveRun();
    await r.parts().press();
    return decodeRun(r.log.sent[0].bytes).app;
  };
  assert.equal(await saved('0.2.1'), '0.2.1', 'a run from the app, or from a file that had it');
  assert.equal(await saved(null), null, 'a file without one is saved without');
  assert.equal(await saved(undefined), null, 'a run kept before this round');
});

test('drive round 137: a kept run carries the version through keepReplay and restoreReplay; one kept before has none', async () => {
  const { appVersionText } = await import('../js/setups/runfile.js');
  let put;
  const S = { game: { replay: { carModel: 'c' } }, replay: { cols: { n: 1 }, setup: null, run: { track: 't', started: new Date(5), app: '0.2.1' } } };
  pageFunction('S', 'store', 'REPLAY_KEPT_VERSION', 'console', 'tabRunKey', 'sentColumns', `${body('fileNameOnly')}\n${body('keepReplay')}\nkeepReplay();`)(S, { put: async (k, v) => { put = v; } }, 1, console, Promise.resolve('replay:t'), c => c);
  await new Promise(r => setTimeout(r)); // drive round 146: put once the tab's key is known
  assert.equal(put.app, '0.2.1');
  const restored = async kept => {
    let got;
    const run = pageFunction('S', 'store', 'REPLAY_KEPT_VERSION', 'readRunSetup', 'appVersionText', 'useReplay', 'replayRun', 'console', 'renderAll',
      'tabRunKey', `${DEMO_PRELUDE()}${body('restoreReplay')}\nreturn restoreReplay;`);
    await run(S, { get: async () => kept, remove: async () => {} }, 1, () => null, appVersionText, a => { got = a.run; }, 0, console, () => {},
      Promise.resolve('replay:t'))();
    return got;
  };
  assert.equal((await restored({ ...put, version: 1 })).app, '0.2.1');
  const old = { ...put, version: 1 };
  delete old.app;
  assert.equal((await restored(old)).app, null);
  assert.equal((await restored({ ...put, version: 1, app: 9 })).app, null);
});

test('drive round 137 fix 1: loadRun asks the app\'s status at the load and stamps the run with that answer, or none; an overtaken load shows nothing', async () => {
  const { CompanionError } = await import('../js/setups/companion.js');
  const run = async ({ status, overtake = false }) => {
    const seen = { used: [], kept: 0, events: [] };
    let version = '0.2.0'; // what the connect left behind
    const companion = {
      telemetryRecords: async () => new Uint8Array(808),
      status: async () => { await status(() => { version = '0.3.0'; }, () => api.bump()); if (overtake) api.bump(); return {}; },
      version: () => version,
    };
    const RL = { stretches: [], progress: null, state: 'loading' };
    const S = { comp: { state: 'connected' }, game: { replay: { carModel: 'c' } } };
    const d = { carModel: 'c', track: 't', started: new Date(1), live: false, parts: [{ stretch: 1, from: 0, to: 1 }] };
    const names = ['COMPANION', 'S', 'RL', 'companion', 'RECORD_BYTES', 'document', 'progressText', 'renderReplayBar', 'columns', 'join', 'useReplay',
      'keepReplay', 'trackEvent', 'openReplayList', 'loseCompanion', 'renderAll', 'console', 'listRun'];
    const args = [true, S, RL, companion, 808, { getElementById: () => null }, () => '', () => {}, b => ({ n: b.length }), ps => ps[0],
      x => seen.used.push(x), () => { seen.kept++; }, e => seen.events.push(e), () => { seen.list = true; }, async () => {}, () => {}, console, 0];
    const make = pageFunction(...names, `${DEMO_PRELUDE()}let replayRun = 0;\n${body('loadRun')}\nreturn { loadRun, bump: () => { replayRun++; } };`);
    const api = make(...args);
    await api.loadRun(d);
    return { seen, RL };
  };
  // the app answered 0.2.0 at the connect and answers 0.3.0 to the status asked at the load
  const newer = await run({ status: async set => set() });
  assert.equal(newer.seen.used.length, 1);
  assert.equal(newer.seen.used[0].run.app, '0.3.0');
  // the status fails: no version, the run is still shown, no error state
  const failed = await run({ status: async () => { throw new CompanionError('unreachable'); } });
  assert.equal(failed.seen.used.length, 1);
  assert.equal(failed.seen.used[0].run.app, null);
  assert.notEqual(failed.RL.state, 'failed');
  assert.equal(failed.seen.kept, 1);
  // a load overtaken during that status shows nothing
  const late = await run({ status: async () => {}, overtake: true });
  assert.equal(late.seen.used.length, 0);
  assert.equal(late.seen.kept, 0);
});


// ------------------------------------------------------------------ drive round 139: the stage clock

const STAGE_TEXT = 'Stage time (the game\'s clock)';

test('drive round 139: the list keeps the index\'s graphicsBytes (42 or more, else 0) beside the stretches (round 148 part D: the overviews are asked with them too, tested there)', () => {
  const list = body('openReplayList');
  assert.match(list, /RL\.graphicsBytes = /);
  assert.match(src, /\nconst RL = \{[^}]*graphicsBytes: 0/);
  // run on stand-ins: what is kept for each index
  const kept = async graphicsBytes => {
    const RL = { state: 'closed', runs: [], stretches: [], graphicsBytes: 0 };
    const index = { recordBytes: 808, stretches: [], recording: false, now: 0, keepSeconds: 1200, ...(graphicsBytes === undefined ? {} : { graphicsBytes }) };
    const run = pageFunction('COMPANION', 'S', 'listRun', 'DF', 'RL', 'renderReplayBar', 'companion', 'RECORD_BYTES', 'columns', 'runs', 'loseCompanion', 'renderAll', 'console',
      `${DEMO_PRELUDE()}${body('openReplayList')}\nreturn openReplayList;`);
    await run(true, { comp: { state: 'connected' }, game: { replay: {} } }, 0, { error: '' }, RL, () => {}, { telemetryIndex: async () => index }, 808, () => ({}), () => [], async () => {}, () => {}, console)();
    return RL.graphicsBytes;
  };
  const run = async () => {
    assert.equal(await kept(42), 42);
    assert.equal(await kept(64), 64);
    assert.equal(await kept(41), 0);
    assert.equal(await kept(0), 0);
    assert.equal(await kept(undefined), 0, 'an app up to 0.2.1');
    assert.equal(await kept(42.5), 0);
    assert.equal(await kept('42'), 0);
    assert.equal(await kept(null), 0);
  };
  return run();
});

test('drive round 139: loadRun asks with graphics when the list holds graphicsBytes, reads at that size, counts the wider record; otherwise exactly as before', async () => {
  const load = body('loadRun');
  assert.match(load, /RECORD_BYTES \+ graphicsBytes/);
  const run = async graphicsBytes => {
    const asked = [], read = [];
    const companion = { telemetryRecords: async q => { asked.push(q); return new Uint8Array(850); }, status: async () => ({}), version: () => '1' };
    const RL = { stretches: [{ id: 1, records: 10, firstTime: 0, lastTime: 10 }], progress: null, state: 'loading', ...(graphicsBytes === undefined ? {} : { graphicsBytes }) };
    const S = { comp: { state: 'connected' }, game: { replay: { carModel: 'c' } } };
    const d = { carModel: 'c', track: 't', started: new Date(1), live: false, parts: [{ stretch: 1, from: 0, to: 10 }] };
    let total = 0;
    const names = ['COMPANION', 'S', 'RL', 'companion', 'RECORD_BYTES', 'document', 'progressText', 'renderReplayBar', 'columns', 'join', 'useReplay',
      'keepReplay', 'trackEvent', 'openReplayList', 'loseCompanion', 'renderAll', 'console', 'listRun'];
    const args = [true, S, RL, companion, 808, { getElementById: () => null }, () => '', () => {}, (b, g) => { read.push([b.length, g]); return { n: b.length }; }, ps => ps[0],
      () => {}, () => {}, () => {}, () => {}, async () => {}, () => {}, console, 0];
    const make = pageFunction(...names, `${DEMO_PRELUDE()}let replayRun = 0;\n${body('loadRun')}\nreturn { loadRun, bump: () => { replayRun++; } };`);
    const api = make(...args);
    // the progress callback is given the bytes expected: the wider record counts
    companion.telemetryRecords = async q => { asked.push(q); q.onProgress?.(0, 0); total = RL.progress; return new Uint8Array(850); };
    await api.loadRun(d);
    return { asked, read, total };
  };
  const wide = await run(42);
  assert.equal(wide.asked.length, 1);
  assert.equal(wide.asked[0].graphics, true);
  assert.equal(wide.asked[0].every, 1);
  assert.deepEqual(wide.read, [[850, 42]]);
  for (const g of [0, undefined]) {
    const plain = await run(g);
    assert.ok(!('graphics' in plain.asked[0]) || plain.asked[0].graphics !== true, 'no graphics query');
    assert.deepEqual(plain.read.map(r => r[1] ?? 0), [0]);
  }
});

test('drive round 139: useReplay works out the stage times and the result once per run', () => {
  assert.match(body('useReplay'), /S\.replay\.stage = \{ times: stageTimes\(cols\), result: stageResult\(cols\) \};/);
  assert.match(src, /import \{[^}]*\bstageResult\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(src, /import \{[^}]*\bstageTimes\b[^}]*\} from '\.\/telemetry\.js'/);
});

test('drive round 139: the player\'s row holds the stage clock span right after the time, before the stage\'s name', () => {
  const bar = shown(body('renderReplayBar'));
  assert.ok(bar.includes(`h('span', { class: 'replayclock', id: 'replayclock', title: '${STAGE_TEXT.replace(/'/g, "\\'")}', hidden: true })`));
  assert.ok(bar.indexOf("id: 'replaytime'") < bar.indexOf("id: 'replayclock'") && bar.indexOf("id: 'replayclock'") < bar.indexOf("id: 'replay-stage'"));
  assert.ok(bar.indexOf("id: 'replayclock'") < bar.indexOf("class: 'replaystage'"));
  assert.ok(srcShown.includes(`'${STAGE_TEXT.replace(/'/g, "\\'")}'`));
});

test('drive round 139: the clock text: Stage, the stage time at the record shown, and the result when the run holds the finish', () => {
  const make = pageFunction('clockText', `${body('stageClockText')}\nreturn stageClockText;`);
  const clock = s => { const ms = Math.max(0, Math.round(s * 1000)); return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; };
  const f = make(clock);
  const times = Float64Array.from([0, 62.345, NaN]);
  assert.deepEqual(f({ times, result: 160127 }, 1), { now: '1:02.345', result: ' / 2:40.127' });
  assert.deepEqual(f({ times, result: null }, 1), { now: '1:02.345', result: '' });
  assert.deepEqual(f({ times, result: 160127 }, 0), { now: '0:00.000', result: ' / 2:40.127' });
  assert.equal(f({ times, result: 160127 }, 2), null, 'not known at that record');
  assert.equal(f({ times: null, result: null }, 1), null);
  assert.equal(f(undefined, 1), null, 'a run that was not given stage times');
  assert.equal(f({ times, result: 160127 }, 99), null);
});

test('drive round 139: updateReplayControls fills the span (word, time now, result), hidden and empty when there is none, nothing rebuilt', () => {
  const upd = body('updateReplayControls');
  assert.match(upd, /showStageClock\(document\.getElementById\('replayclock'\), R\)/);
  const show = body('showStageClock');
  assert.match(show, /R\.replay\?\.at\(R\.time\)/, 'the record the gear, speed and revs box reads');
  assert.match(show, /`\${tr\('Stage'\)} `/);
  // run on a stand-in element
  const el = () => {
    const e = { hidden: true, children: [], replaceChildren(...c) { e.children = c; }, get textContent() { return e.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); } };
    return e;
  };
  const h = (tag, attrs, ...kids) => ({ tag, attrs, kids, get textContent() { return this.own ?? kids.join(''); }, set textContent(v) { this.own = v; } });
  const clock = s => { const ms = Math.max(0, Math.round(s * 1000)); return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; };
  const stageClockText = pageFunction('clockText', `${body('stageClockText')}\nreturn stageClockText;`)(clock);
  const make = pageFunction('stageClockText', 'h', 'tr', `${body('showStageClock')}\nreturn showStageClock;`)(stageClockText, h, i18n.tr);
  const at = index => ({ index });
  const e = el();
  const R = { time: 1, replay: { at: () => at(1) }, stage: { times: Float64Array.from([0, 62.345]), result: 160127 } };
  make(e, R);
  assert.equal(e.hidden, false);
  assert.equal(e.textContent, 'Stage 1:02.345 / 2:40.127');
  R.stage.result = null;
  make(e, R);
  assert.equal(e.textContent, 'Stage 1:02.345');
  R.stage.times = null;
  make(e, R);
  assert.equal(e.hidden, true);
  assert.equal(e.children.length, 0, 'empty');
  make(e, { ...R, stage: { times: Float64Array.from([0, NaN]), result: 5 } });
  assert.equal(e.hidden, true);
  assert.equal(e.children.length, 0);
  make(e, { ...R, stage: undefined });
  assert.equal(e.hidden, true);
  assert.doesNotThrow(() => make(null, R));
});

test('drive round 139: the look: the word muted, the times in the time\'s font and strong colour, a fixed room, no wrapping', () => {
  assert.match(css, /\.replayclock\{[^}]*color:var\(--muted-text\)[^}]*white-space:nowrap[^}]*\}/);
  assert.match(css, /\.replayclock\[hidden\]\{display:none\}/);
  assert.match(css, /\.replayclock-now,\.replayclock-result\{font:12px "SF Mono",Menlo,Consolas,monospace;color:var\(--fg-strong\)\}/);
  assert.match(css, /\.replayclock-now\{display:inline-block;min-width:8ch\}/);
});

test('drive round 139: Save puts the stage time into the file\'s name and the column into the file', async () => {
  assert.match(body('saveRun'), /run\.stageMs = R\.stage\?\.result \?\? null;/);
  const { decodeRun } = await import('../js/setups/runfile.js');
  const { columns } = await import('../js/setups/telemetry.js');
  const base = columns(readFileSync(new URL('./fixtures/replay-run.bin', import.meta.url)));
  // task 7 (S2): through the app's dialog; the name is the one the dialog offers, with the extension
  const saved = async (stageMs, withColumn) => {
    const cols = withColumn ? { ...base, stageMs: new Int32Array(base.n).fill(stageMs ?? -1) } : base;
    const S = await runState({ replay: { cols, stage: stageMs === undefined ? undefined : { times: null, result: stageMs } } });
    const r = await saveRunCall(S);
    r.saveRun();
    const d = r.parts();
    const name = `${d.input.value}.acrdrive`;
    await d.press();
    assert.equal(r.log.sent[0].name, name, 'the offered name is the one sent');
    return { name, back: decodeRun(r.log.sent[0].bytes).cols };
  };
  const done = await saved(160127, true);
  assert.equal(done.name, 'Lancia Stratos HF - T - Mine 2026-12-07 17-05 2m40.127s.acrdrive');
  assert.equal(done.back.stageMs.length, base.n);
  const open = await saved(null, true);
  assert.equal(open.name, 'Lancia Stratos HF - T - Mine 2026-12-07 17-05.acrdrive', 'a run without a final time');
  assert.ok(open.back.stageMs);
  const old = await saved(undefined, false);
  assert.equal(old.name, 'Lancia Stratos HF - T - Mine 2026-12-07 17-05.acrdrive');
  assert.ok(!('stageMs' in old.back), 'a run without the column: the file of before');
});

test('drive round 139: a kept run carries stageMs (the columns are kept whole); one kept before shows as before', async () => {
  let put;
  const cols = { n: 2, stageMs: Int32Array.from([0, 5]) };
  const S = { game: { replay: { carModel: 'c' } }, replay: { cols, setup: null, run: { track: 't', started: new Date(5), app: null } } };
  pageFunction('S', 'store', 'REPLAY_KEPT_VERSION', 'console', 'tabRunKey', 'sentColumns', `${body('fileNameOnly')}\n${body('keepReplay')}\nkeepReplay();`)(S, { put: async (k, v) => { put = v; } }, 1, console, Promise.resolve('replay:t'), c => c);
  await new Promise(r => setTimeout(r)); // drive round 146: put once the tab's key is known
  assert.equal(put.cols.stageMs, cols.stageMs);
  const { stageTimes, stageResult } = await import('../js/setups/telemetry.js');
  const useReplay = pageFunction('stageTimes', 'stageResult', 'cols', `const S = { replay: null }; ${'S.replay = { cols }; S.replay.stage = { times: stageTimes(cols), result: stageResult(cols) };'}\nreturn S.replay.stage;`);
  assert.deepEqual(Array.from(useReplay(stageTimes, stageResult, { n: 2, t: Float64Array.from([0, 0.003]), stageMs: Int32Array.from([0, 5]) }).times), [0, 0.005]);
  assert.deepEqual(useReplay(stageTimes, stageResult, { n: 2, t: Float64Array.from([0, 0.003]) }), { times: null, result: null });
});

test('drive round 139: a run opened from a file carries stageMs through the same useReplay', () => {
  assert.match(body('openRunBytes'), /useReplay\(\{ cols: decoded\.cols,/);
});

test('drive round 139: the new key is in both language files, in source order (the span comes before the stage button)', () => {
  for (const [code, text] of [['es', 'Tiempo de la etapa (el reloj del juego)'], ['ja', 'ステージタイム（ゲーム内の時計）']]) {
    const raw = readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8');
    const lang = JSON.parse(raw);
    assert.equal(lang[STAGE_TEXT], text, code);
    const keys = Object.keys(lang);
    assert.equal(keys.indexOf(STAGE_TEXT) + 1, keys.indexOf('Replay another run'), `${code}: where tools/langKeys.mjs puts it, just before Replay another run`);
    assert.ok(lang.Stage, `${code}: Stage exists`);
    assert.ok(!raw.includes('\r'), `${code}: LF`);
  }
});

// ------------------------------------------------------------------ drive round 142

// the bar's title, which the side handles share (no new key)
const BAR_TITLE = 'Drag to resize the view. Double-click: back to the default size.';
const pageDecl = name => src.match(new RegExp(`\\n((?:let|const) ${name} = [^\\n]*)\\n`))[1];

/**
 * Drive round 148 part A (round 142's harness, made for the new rule): the side handles (sideHandle) with sizeView, run on stand-ins.
 * The view's panel in its column (`room.left`..`room.right`, the viewer's box less its 10 px of padding on each side), its place as
 * the browser lays it out from its two margins; the window's visible width `room.client` (document.documentElement.clientWidth) and
 * its width `room.inner` (innerWidth, the phone's test). `drag(side, dx, how)`: a press on that handle, a move of dx px sideways and
 * the press's end (`how`: 'pointerup' or 'pointercancel') -> { left, right } of the panel, during: whether the page was in its
 * resizing look while dragged. Each handle keeps every listener given to it (`on`: type -> Set) and drops the ones taken off.
 */
function sideHandles({ left = 304, right = 1384, client = 1900, inner = 1915 } = {}) {
  const room = { left, right, client, inner, floating: false };
  const live = { get innerWidth() { return room.inner; }, innerHeight: 900, S: { replay: null }, pinSoon: () => {},
    getComputedStyle: () => ({ paddingLeft: '10px', paddingRight: '10px' }), dragViewEdges: T.dragViewEdges, viewHandlesShown: T.viewHandlesShown,
    keepViewEdges: T.keepViewEdges, keptViewEdges: T.keptViewEdges, VIEW_MIN_WIDTH: T.VIEW_MIN_WIDTH, VIEW_WINDOW_MARGIN: T.VIEW_WINDOW_MARGIN };
  const make = pageFunction('live', '$', 'h', 'document', 'window', `with (live) {
${['viewHeight', 'viewEdges', 'PHONE_MAX_WIDTH', 'PHONE_DEFAULT_FLOOR', 'defaultViewHeight', 'VIEW_MIN_HEIGHT', 'VIEW_MIN_HEIGHT_REPLAY'].map(pageDecl).join('\n')}
${body('viewMinHeight')}${body('draggedViewHeight')}${body('sizeView')}${body('resizeBar')}${body('viewColumn')}${body('sideHandle')}
return { sizeView, resizeBar, sideHandle };
}`);
  // the panel's style counts its writes; its place: the column less its left margin, plus the opposite of its right margin
  const writes = { marginLeft: 0, marginRight: 0 }, margins = { marginLeft: '', marginRight: '' };
  const style = {};
  for (const k of Object.keys(margins)) Object.defineProperty(style, k, { get: () => margins[k], set: v => { writes[k]++; margins[k] = v; }, enumerable: true });
  const px = v => Number.parseFloat(v) || 0;
  const panel = { style, getBoundingClientRect: () => ({ left: room.left + px(margins.marginLeft), right: room.right - px(margins.marginRight),
    width: room.right - px(margins.marginRight) - room.left - px(margins.marginLeft) }) };
  const canvas = { style: {}, getBoundingClientRect: () => ({ height: Number.parseFloat(canvas.style.height) }) };
  const viewer = { style: {}, clientLeft: 0, get clientWidth() { return room.right - room.left + 20; },
    classList: { contains: c => c === 'floating' && room.floating }, getBoundingClientRect: () => ({ left: room.left - 10, height: 0 }) };
  const els = { '.viewer': viewer, '.viewpanel': panel, '#view': canvas };
  const classes = new Set();
  const el = (tag, attrs) => {
    const n = { tag, attrs, hidden: false, on: {}, setPointerCapture: () => {},
      addEventListener: (t, f) => { (n.on[t] ??= new Set()).add(f); }, removeEventListener: (t, f) => { n.on[t]?.delete(f); } };
    n.fire = (t, e) => { for (const f of [...(n.on[t] ?? [])]) f(e); };
    n.count = t => n.on[t]?.size ?? 0;
    return n;
  };
  let handles = {};
  const document = { body: { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } },
    documentElement: { get clientWidth() { return room.client; } }, querySelectorAll: sel => (sel === '.hresize' ? Object.values(handles) : []) };
  const page = make(live, sel => els[sel] ?? null, el, document, { visualViewport: { offsetTop: 0, height: 900 } });
  handles = { left: page.sideHandle('left'), right: page.sideHandle('right') };
  page.sizeView();
  const edges = () => { const r = panel.getBoundingClientRect(); return { left: r.left, right: r.right }; };
  return {
    handles, panel, canvas, classes, room, writes, margins, edges,
    drag(side, dx, how = 'pointerup', button = 0) {
      const hd = handles[side];
      hd.fire('pointerdown', { button, clientX: 500, pointerId: 1, preventDefault: () => {} });
      hd.fire('pointermove', { clientX: 500 + dx });
      const during = classes.has('hresizing');
      hd.fire(how, {});
      return { ...edges(), during };
    },
    dbl(side) { handles[side].fire('dblclick', {}); return edges(); },
    size(o = {}) { Object.assign(room, o); page.sizeView(); return edges(); },
  };
}

test('drive round 148 part A: two handles, separators with the bar\'s title; the right handle moves only the right edge, 1:1, past the column out to 12 px before the window\'s visible width and no further', () => {
  const v = sideHandles();
  for (const side of ['left', 'right']) {
    const a = v.handles[side].attrs;
    assert.equal(a.class, `hresize ${side}`);
    assert.equal(a.role, 'separator');
    assert.equal(a['aria-orientation'], 'vertical');
    assert.equal(a.title, BAR_TITLE, 'the bar\'s own title');
  }
  assert.deepEqual(v.margins, { marginLeft: '', marginRight: '' }, 'nothing dragged: the panel on its column\'s edges');
  assert.deepEqual(v.edges(), { left: 304, right: 1384 });
  const height = v.canvas.style.height;
  // the right handle 100 px right: only the right edge, by exactly that; the page in its resizing look only while dragged
  assert.deepEqual(v.drag('right', 100), { left: 304, right: 1484, during: true });
  assert.ok(!v.classes.has('hresizing'), 'lifted: the page as before');
  assert.deepEqual(v.margins, { marginLeft: '0px', marginRight: '-100px' }, 'placed by its margins: past its column on the right');
  assert.deepEqual(v.drag('right', 37), { left: 304, right: 1521, during: true });
  assert.deepEqual(v.drag('right', -50), { left: 304, right: 1471, during: true });
  // out to the window's visible width less 12 px (1900 - 12), however far the pointer goes
  assert.deepEqual(v.drag('right', 3000), { left: 304, right: 1888, during: true });
  assert.equal(v.canvas.style.height, height, 'the height does not change with the width');
  assert.equal(v.drag('right', -50, 'pointerup', 2).right, 1888, 'another button: nothing');
});

test('drive round 148 part A: the left handle moves only the left edge, never left of the column; the least width (804) from either side; a double-click on either puts both edges back on the column', () => {
  const v = sideHandles();
  assert.deepEqual(v.drag('left', 100), { left: 404, right: 1384, during: true });
  assert.deepEqual(v.margins, { marginLeft: '100px', marginRight: '0px' });
  assert.deepEqual(v.drag('left', -500), { left: 304, right: 1384, during: true }, 'held at the column\'s left edge: the default again');
  assert.deepEqual(v.margins, { marginLeft: '', marginRight: '' });
  // the least width: the dragged edge stops there
  assert.deepEqual(v.drag('left', 2000), { left: 580, right: 1384, during: true });
  assert.deepEqual(v.drag('right', -2000), { left: 580, right: 1384, during: true }, 'already the least width: the right edge stays');
  assert.equal(v.dbl('left').left, 304, 'a double-click on the left handle');
  assert.deepEqual(v.margins, { marginLeft: '', marginRight: '' });
  assert.deepEqual(v.drag('right', -2000), { left: 304, right: 1108, during: true });
  assert.deepEqual(v.drag('right', 400), { left: 304, right: 1508, during: true });
  assert.deepEqual(v.drag('left', 50), { left: 354, right: 1508, during: true }, 'the right edge stays where it was dragged');
  assert.deepEqual(v.dbl('right'), { left: 304, right: 1384 }, 'a double-click on the right handle: both edges back');
  assert.deepEqual(v.margins, { marginLeft: '', marginRight: '' });
});

test('drive round 148 part A: limits, not demands: a smaller window holds the right edge and the dragged place comes back; a column that moved or shrank holds the edges; written only when they change; not kept', () => {
  const v = sideHandles();
  v.drag('right', 3000);
  assert.deepEqual(v.size({ client: 1600 }), { left: 304, right: 1588 }, 'a smaller window: held 12 px before its visible width');
  assert.deepEqual(v.size({ client: 1900 }), { left: 304, right: 1888 }, 'the room back: the dragged place');
  // the list opened: the column's left edge 154 px further right; the panel's left edge goes with it, the right edge stays
  assert.deepEqual(v.size({ left: 458 }), { left: 458, right: 1888 });
  assert.deepEqual(v.size({ left: 304 }), { left: 304, right: 1888 });
  // a column that shrank under the least width: the right edge out first
  v.dbl('right');
  v.drag('right', -2000); // 804 wide, its right edge 276 px inside the column
  assert.deepEqual(v.size({ left: 458 }), { left: 458, right: 1262 }, 'held at the least width: the right edge out');
  assert.deepEqual(v.size({ left: 304 }), { left: 304, right: 1108 }, 'as dragged again');
  // written only when they change
  const w = { ...v.writes };
  v.size();
  v.size();
  assert.deepEqual(v.writes, w, 'the same place: nothing written');
  // floating: the same edges
  assert.deepEqual(v.size({ floating: true }), { left: 304, right: 1108 });
  v.size({ floating: false });
  // not kept in the browser
  for (const f of ['sideHandle', 'sizeView', 'viewColumn']) assert.ok(!/localStorage/.test(body(f)), f);
  assert.equal(pageDecl('viewEdges'), 'let viewEdges = null;');
});

test('drive round 155 part A: the drag keeps keepViewEdges(...), sizeView hands keptViewEdges(...) to dragViewEdges; imported', () => {
  assert.match(body('sideHandle'), /viewEdges = keepViewEdges\(edges, column, limit\);/);
  assert.match(body('sizeView'), /const kept = viewEdges && keptViewEdges\(viewEdges, column, limit\);/);
  assert.match(body('sizeView'), /dragViewEdges\(\{ left: kept\.left, right: kept\.right, column, limit, least: VIEW_MIN_WIDTH \}\)/);
  for (const name of ['keepViewEdges', 'keptViewEdges']) {
    assert.match(src, new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./telemetry\\.js'`), name);
  }
});

test('drive round 155 part A: a right edge dragged out to the window\'s limit stays at the limit when the window changes width; a short gap is kept; left and inside edges follow the column', () => {
  // the column is centred: a wider window moves it right by half the growth
  const v = sideHandles({ left: 527, right: 1635, client: 1885, inner: 1900 });
  assert.deepEqual(v.drag('right', 3000), { left: 527, right: 1873, during: true }, 'out to the limit (1885 - 12)');
  assert.deepEqual(v.size({ client: 2385, inner: 2400, left: 777, right: 1885 }), { left: 777, right: 2373 }, 'the limit of the wider window');
  assert.deepEqual(v.size({ client: 1485, inner: 1500, left: 327, right: 1435 }), { left: 327, right: 1473 });
  // a gap of 100 px
  v.dbl('right');
  v.size({ client: 1885, inner: 1900, left: 527, right: 1635 });
  assert.deepEqual(v.drag('right', 138), { left: 527, right: 1773, during: true });
  assert.deepEqual(v.size({ client: 2385, inner: 2400, left: 777, right: 1885 }), { left: 777, right: 2273 });
  assert.deepEqual(v.size({ client: 1485, inner: 1500, left: 327, right: 1435 }), { left: 327, right: 1435 }, 'never left of the column\'s right edge');
  // the left edge only: the right stays on the column's right edge
  v.dbl('right');
  v.size({ client: 1885, inner: 1900, left: 527, right: 1635 });
  assert.deepEqual(v.drag('left', 150), { left: 677, right: 1635, during: true });
  assert.deepEqual(v.size({ client: 2385, inner: 2400, left: 777, right: 1885 }), { left: 927, right: 1885 });
  // the right edge inside the column: 135 px inside its right edge
  v.dbl('left');
  v.size({ client: 1885, inner: 1900, left: 527, right: 1635 });
  assert.deepEqual(v.drag('right', -135), { left: 527, right: 1500, during: true });
  assert.deepEqual(v.size({ client: 2385, inner: 2400, left: 777, right: 1885 }), { left: 777, right: 1750 });
});

test('drive round 155 part B: the replay timeline is 42 px high (a little taller than 34); drawTimeline reads the canvas\'s height, no number of its own', () => {
  assert.equal(cssDecl('#replaytl', 'height'), '42px');
  assert.ok(!/\b34\b/.test(body('drawTimeline')), 'no old height in the drawing');
});

test('drive round 148 part A: nothing to drag (the column\'s left edge to the window\'s limit not more than 804 px): both handles hidden; under the phone width the dragged place is not applied', () => {
  const v = sideHandles({ left: 304, right: 1084, client: 1120, inner: 1135 });
  assert.deepEqual([v.handles.left.hidden, v.handles.right.hidden], [true, true], '1120 - 12 - 304 = 804: not more');
  v.size({ client: 1121 });
  assert.deepEqual([v.handles.left.hidden, v.handles.right.hidden], [false, false], '805: offered');
  v.drag('right', 1);
  assert.deepEqual(v.edges(), { left: 304, right: 1109 }, 'from a column narrower than the least width: the least width at once, then the travel');
  v.size({ client: 1100 });
  assert.deepEqual([v.handles.left.hidden, v.handles.right.hidden], [true, true]);
  assert.deepEqual(v.margins, { marginLeft: '', marginRight: '' }, 'no room: the default, the dragged place kept for later');
  assert.deepEqual(v.size({ client: 1121 }), { left: 304, right: 1109 });
  // a phone: the dragged place not applied; back over 720 px: applied again
  const p = sideHandles();
  p.drag('right', 200);
  assert.deepEqual(p.size({ inner: 720, client: 705 }), { left: 304, right: 1384 }, 'at most 720 px: the default');
  assert.deepEqual(p.margins, { marginLeft: '', marginRight: '' });
  assert.deepEqual(p.size({ inner: 1915, client: 1900 }), { left: 304, right: 1584 });
  assert.equal(pageDecl('PHONE_MAX_WIDTH'), 'const PHONE_MAX_WIDTH = 720;');
});

test('drive round 148 part A: a press\'s listeners are all taken off at its end, whichever of pointerup and pointercancel ends it', () => {
  const v = sideHandles();
  for (const side of ['left', 'right']) {
    for (const how of ['pointerup', 'pointercancel']) {
      const hd = v.handles[side];
      hd.fire('pointerdown', { button: 0, clientX: 500, pointerId: 1, preventDefault: () => {} });
      assert.deepEqual(['pointermove', 'pointerup', 'pointercancel'].map(hd.count), [1, 1, 1], `${side}: pressed`);
      hd.fire('pointermove', { clientX: 520 });
      hd.fire(how, {});
      assert.deepEqual(['pointermove', 'pointerup', 'pointercancel'].map(hd.count), [0, 0, 0], `${side}, ${how}: none left`);
      assert.deepEqual([hd.count('pointerdown'), hd.count('dblclick')], [1, 1], 'the handle\'s own two stay');
      assert.ok(!v.classes.has('hresizing'));
    }
  }
  // the press ended: a move does nothing
  const before = v.edges();
  v.handles.right.fire('pointermove', { clientX: 900 });
  assert.deepEqual(v.edges(), before);
});

test('drive round 148 part A: VIEW_MIN_WIDTH 804 is tied to the stage\'s 800 px narrow layout through the panel\'s 1 px border', () => {
  assert.equal(T.VIEW_MIN_WIDTH, 804);
  assert.match(css, /\n@container \(max-width:800px\)\{/);
  assert.equal(cssDecl('.viewstage', 'container-type'), 'inline-size');
  assert.match(cssDecl('.panel', 'border'), /^1px solid /);
  assert.ok(T.VIEW_MIN_WIDTH - 2 > 800, 'the stage over 800 px');
  // the constant's comment says so
  const at = tele.indexOf('export const VIEW_MIN_WIDTH');
  assert.match(tele.slice(tele.lastIndexOf('/**', at), at), /@container \(max-width:800px\)/);
  assert.equal(T.VIEW_WINDOW_MARGIN, 12);
});

test('drive round 148 part A: the panel holds both handles after the replay row, before the bar; the look; hidden on a phone; no centring left in app.css, nothing clips it', () => {
  assert.match(body('layout'), /h\('div', \{ class: 'replaybar', id: 'replaybar' \}\),\s*(?:\/\/[^\n]*\n\s*)?sideHandle\('left'\), sideHandle\('right'\),\s*resizeBar\(\)\)\)/);
  for (const name of ['dragViewEdges', 'viewHandlesShown', 'VIEW_MIN_WIDTH', 'VIEW_WINDOW_MARGIN']) {
    assert.match(src, new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./telemetry\\.js'`), name);
  }
  assert.ok(!/dragViewWidth|viewColumnWidth|viewWidth\b/.test(src), 'round 142\'s centred width is gone');
  assert.equal(cssDecl('.viewpanel', 'margin-left'), undefined);
  assert.equal(cssDecl('.viewpanel', 'margin-right'), undefined);
  assert.match(body('sizeView'), /panel\.style\.marginLeft = /);
  assert.match(body('sizeView'), /panel\.style\.marginRight = /);
  assert.ok(!/maxWidth/.test(body('sizeView')));
  // no parent of the panel clips it: none of these has an overflow rule
  for (const sel of ['.viewer', '.setmain', '.setgrid', '.wrap', '.wrap.wide', 'body', 'html']) {
    assert.equal(cssDecl(sel, 'overflow'), undefined, sel);
    assert.equal(cssDecl(sel, 'overflow-x'), undefined, sel);
  }
  for (const [p, want] of [['position', 'absolute'], ['top', '0'], ['bottom', '9px'], ['width', '8px'], ['cursor', 'ew-resize'], ['touch-action', 'none']]) {
    assert.equal(cssDecl('.hresize', p), want, p);
  }
  assert.equal(cssDecl('.vresize', 'height'), '9px', 'the bar the handles stop above');
  assert.equal(cssDecl('.hresize.left', 'left'), '0');
  assert.equal(cssDecl('.hresize.right', 'right'), '0');
  // the grip: the bar's mark turned upright, at the middle height, lit on hover and while dragged
  assert.deepEqual([cssDecl('.vresize::after', 'width'), cssDecl('.vresize::after', 'height')], ['44px', '3px']);
  assert.deepEqual([cssDecl('.hresize::after', 'width'), cssDecl('.hresize::after', 'height'), cssDecl('.hresize::after', 'top')], ['3px', '44px', '50%']);
  assert.equal(cssDecl('.hresize::after', 'background'), cssDecl('.vresize::after', 'background'));
  assert.equal(cssDecl('.hresize:hover::after', 'background'), 'var(--accent-edge)');
  assert.equal(cssDecl('body.hresizing .hresize::after', 'background'), 'var(--accent-edge)');
  assert.match(css, /body\.hresizing,body\.hresizing \*\{cursor:ew-resize !important;user-select:none\}/);
  assert.match(css, /@media \(max-width:720px\)\{\.hresize\{display:none\}\}/);
  // no box of the stage reaches the 8 px at its edges: the boxes stand 10 px or more from them
  assert.equal(cssDecl('.readoutwrap', 'left'), '10px');
  assert.equal(cssDecl('.replayboxes', 'left'), '10px');
  assert.equal(cssDecl('.viewctl', 'right'), '12px');
});

test('drive round 148 part A: a width change of the stage sizes the view again (the edges held to a column that changed); its height alone does not', () => {
  const widthChanged = pageFunction(`const resizedWidths = new WeakMap();\n${body('widthChanged')}\nreturn widthChanged;`)();
  let sized = 0;
  const f = pageFunction('sizeView', 'placeMap', 'fitHelps', 'fitSusp', 'fitCharts', 'fitMap', 'RP', 'widthChanged', `${body('readoutResized')}\nreturn readoutResized;`)(
    () => { sized++; }, () => {}, () => {}, () => {}, () => {}, () => {}, { dirty: false }, widthChanged);
  const stage = { classList: { contains: c => c === 'viewstage' } };
  f([{ target: stage, contentRect: { width: 1000, height: 540 } }]);
  assert.equal(sized, 1, 'first seen');
  f([{ target: stage, contentRect: { width: 1000, height: 600 } }]);
  assert.equal(sized, 1, 'the height alone');
  f([{ target: stage, contentRect: { width: 846, height: 600 } }]);
  assert.equal(sized, 2, 'narrower');
  f([{ target: { id: 'readout' }, contentRect: { width: 400, height: 136 } }]);
  assert.equal(sized, 2, 'the panel of values: not');
});

test('drive round 142 part A: a width change of the stage or the replay row draws the moment again (the timeline at its new width), also while paused', () => {
  const widthChanged = pageFunction(`const resizedWidths = new WeakMap();\n${body('widthChanged')}\nreturn widthChanged;`)();
  const RP = { dirty: false };
  // (round 148: and placeMap, part E's map under the panel of values, stood in for)
  const f = pageFunction('sizeView', 'placeMap', 'fitHelps', 'fitSusp', 'fitCharts', 'fitMap', 'RP', 'widthChanged', `${body('readoutResized')}\nreturn readoutResized;`)(
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, RP, widthChanged);
  const stage = { classList: { contains: c => c === 'viewstage' } }, bar = { id: 'replaybar' }, gg = { id: 'replayggbox' };
  f([{ target: stage, contentRect: { width: 1000, height: 540 } }]);
  assert.equal(RP.dirty, true, 'first seen');
  RP.dirty = false;
  f([{ target: stage, contentRect: { width: 1000, height: 600 } }]);
  assert.equal(RP.dirty, false, 'the height alone: as before');
  f([{ target: stage, contentRect: { width: 900, height: 600 } }]);
  assert.equal(RP.dirty, true, 'narrower');
  RP.dirty = false;
  f([{ target: bar, contentRect: { width: 900, height: 80 } }]);
  assert.equal(RP.dirty, true, 'the replay row');
  RP.dirty = false;
  f([{ target: bar, contentRect: { width: 900, height: 120 } }, { target: gg, contentRect: { width: 10, height: 10 } }]);
  assert.equal(RP.dirty, false, 'a chart box is not the stage');
  assert.match(body('replayFrame'), /if \(!RP\.dirty\) return;\s*RP\.dirty = false;\s*drawMoment\(\);/);
  assert.match(body('updateReplayControls'), /drawTimeline\(\);\n\}/, 'the timeline drawn with the moment');
  assert.ok(!/\btr\(/.test(body('widthChanged')));
});

test('drive round 142 part B: fitPin hands pinRoom\'s room to app.css as --pin-room on .setmain; written only when it changes; not pinned or a narrow window: no property', () => {
  const props = {};
  let writes = 0, pinned = true, wide = true, end = 3000, boxTop = 12, stick = '12px';
  const main = { classList: { contains: c => c === 'pinmeasures' && pinned }, getBoundingClientRect: () => ({ bottom: end }),
    style: { getPropertyValue: k => props[k] ?? '', setProperty: (k, v) => { writes++; props[k] = v; }, removeProperty: k => { delete props[k]; } } };
  const box = { getBoundingClientRect: () => ({ top: boxTop }) };
  const win = { visualViewport: { offsetTop: 0, height: 1000 }, matchMedia: q => ({ matches: q === '(min-width:1100px)' && wide }) };
  const fit = pageFunction('$', 'window', 'innerHeight', 'getComputedStyle', 'pinRoom', 'PIN_MARGIN', 'PIN_LEAST',
    `${pageDecl('PIN_WIDE')}\n${body('fitPin')}\nreturn fitPin;`)(sel => ({ '.setmain': main, '#measures': box }[sel] ?? null), win, 1000,
    el => (el === box ? { top: stick } : {}), T.pinRoom, T.PIN_MARGIN, T.PIN_LEAST);
  const room = () => { fit(); return props['--pin-room']; };
  assert.equal(room(), '976px', 'the columns go on under the window: down to 12 px above its bottom');
  assert.equal(writes, 1);
  assert.equal(room(), '976px');
  assert.equal(writes, 1, 'the same: not written again');
  boxTop = 400;
  assert.equal(room(), '588px', 'not stuck yet: from its own top');
  boxTop = 12; end = 800;
  assert.equal(room(), '776px', 'the columns end inside the window: 12 px above their end');
  boxTop = -10;
  assert.equal(room(), '776px', 'slid up: worked out from the top where it sticks, so it keeps it');
  boxTop = 510; stick = '510px'; end = 3000;
  assert.equal(room(), '478px', 'under the floating view');
  win.visualViewport = { offsetTop: 200, height: 500 };
  boxTop = 12; stick = '12px';
  assert.equal(room(), '676px', 'zoomed in: the visible bottom');
  end = 50;
  assert.equal(room(), '120px', 'never under 120');
  pinned = false;
  assert.equal(room(), undefined, 'not pinned: no property');
  pinned = true; end = 3000;
  assert.equal(room(), '676px');
  wide = false;
  assert.equal(room(), undefined, 'under 1100 px: no property');
  assert.equal(pageDecl('PIN_WIDE'), "const PIN_WIDE = '(min-width:1100px)'; // app.css's query of the pinned measurements");
  assert.ok(css.includes('@media (min-width:1100px){\n  .setmain.pinmeasures{'), 'the same query in app.css');
});

test('drive round 142 part B: worked out again at most once a frame: on scroll, from sizeView (the window, the visible area, the view\'s height, Pin), and when the setup or the measurements are drawn', () => {
  let frames = 0, fits = 0;
  const queue = [];
  const soon = pageFunction('requestAnimationFrame', 'fitPin', `${pageDecl('pinFrame')}\n${body('pinSoon')}\nreturn pinSoon;`)(
    f => { queue.push(f); return ++frames; }, () => { fits++; });
  soon(); soon(); soon();
  assert.equal(frames, 1, 'one frame asked for');
  queue.shift()();
  assert.equal(fits, 1);
  soon();
  assert.equal(frames, 2, 'the next one after it ran');
  assert.match(src, /\nwindow\.addEventListener\('scroll', pinSoon, \{ passive: true \}\);/);
  assert.match(body('sizeView'), /\n {2}pinSoon\(\);/);
  for (const ev of ["window.visualViewport?.addEventListener('resize', sizeView);", "window.visualViewport?.addEventListener('scroll', sizeView);", "window.addEventListener('resize', sizeView);"]) assert.ok(src.includes(ev), ev);
  assert.match(body('setPinMeasures'), /sizeView\(\);/);
  for (const f of ['renderMeasures', 'renderEditor']) assert.match(body(f), /\n {2}pinSoon\(\);/, f);
  assert.match(body('renderReplayBar'), /sizeView\(\);/, 'a replay\'s row appearing: through sizeView');
  for (const f of ['fitPin', 'pinSoon', 'viewColumn']) assert.ok(!/\btr\(/.test(body(f)), `${f}: no text`); // (round 148: viewColumn)
});

test('drive round 142 part B: the css takes the room with today\'s calc as its fallback, and the box\'s bottom margin is the 12 px kept, so it never slides up at the columns\' end', () => {
  // the rule is wrapped over two lines (cssDecl reads a declaration after a ; only): read here as one
  const rule = css.match(/\n {2}\.setmain\.pinmeasures > \.measures\{([^}]*)\}/)[1].replace(/\s*\n\s*/g, '');
  const decl = prop => rule.match(new RegExp(`(?:^|;)${prop}:([^;]+)`))?.[1];
  assert.equal(decl('max-height'), 'var(--pin-room, calc(100vh - var(--pin-top,12px) - 130px))');
  assert.equal(decl('margin-bottom'), '12px');
  assert.equal(decl('position'), 'sticky');
  assert.equal(decl('top'), 'var(--pin-top,12px)');
  assert.equal(decl('overflow'), 'auto');
  assert.ok(css.slice(css.indexOf('@media (min-width:1100px){'), css.indexOf('/* "on the bump stop"')).includes('.setmain.pinmeasures > .measures{'), 'inside the wide window\'s query');
});

test('drive round 142 parts A and B: no new language key (the handles share the bar\'s two)', () => {
  assert.deepEqual([...body('sideHandle').matchAll(/\btr\('([^']*)'\)/g)].map(m => m[1]), ['Drag to resize the view.', 'Double-click: back to the default size.']);
  assert.deepEqual([...body('resizeBar').matchAll(/\btr\('([^']*)'\)/g)].map(m => m[1]), ['Drag to resize the view.', 'Double-click: back to the default size.']);
});

test('drive round 142 part C: the three new keys are in both language files, in the brief\'s words, where tools/langKeys.mjs puts them (after the empty list\'s sentence)', () => {
  const want = {
    'The companion app keeps the last {0} minutes of driving.': ['La app complementaria guarda los últimos {0} minutos de conducción.', 'コンパニオンアプリは直近{0}分間の走行を保持します。'],
    'The companion app keeps the newest driving.': ['La app complementaria guarda la conducción más reciente.', 'コンパニオンアプリは最新の走行を保持します。'],
    'Only driving counts: a run stays until newer driving takes its place, or until the app is closed.': [
      'Solo cuenta el tiempo de conducción: una pasada se conserva hasta que conducción más reciente ocupa su lugar o hasta que se cierra la app.',
      'カウントされるのは走行時間だけです。走行は、新しい走行に置き換えられるか、アプリを閉じるまで残ります。'],
  };
  for (const [i, code] of ['es', 'ja'].entries()) {
    const raw = readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8');
    const lang = JSON.parse(raw);
    for (const [k, v] of Object.entries(want)) assert.equal(lang[k], v[i], `${code}: ${k}`);
    const keys = Object.keys(lang), at = keys.indexOf('The companion app keeps the newest driving while the game is open.');
    assert.deepEqual(keys.slice(at + 1, at + 4), Object.keys(want), code);
    assert.ok(!raw.includes('\r'), `${code}: LF`);
  }
  // the text lives with noRunText; the page takes it from there
  assert.match(src, /import \{[^}]*\bkeptRunsText\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(body('replayList'), /h\('p', \{ class: 'replayline hint' \}, keptRunsText\(RL\.keepSeconds\)\)/);
  assert.ok(!src.includes('Only driving counts'), 'the sentence lives in telemetry.js');
  assert.match(css, /\.replaylist \+ \.replayline\.hint\{margin:6px 0 0\}/);
});

test('drive round 142, round 148: the README says the side edges of the view are handles, each moving its own edge; the stops\' lights; the stage time in the list of runs', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('double-click the bar for the default size. The left and right edges of the view are handles too: each moves its own edge, and the other edge stays. The right edge can go past the column, out to 12 px before the right edge of the window; the left edge never goes left of the column; the view is never narrower than 804 px. A view dragged wider than its column keeps its distance from the right edge of the window when the window\'s width changes. Double-click either one to put both edges back on the column. The handles are not shown when there is no room to drag, nor on a phone.'));
  assert.ok(!readme.includes('it stays centred'));
  assert.ok(readme.includes("A small dot beside each stop's end of the bar lights up while the wheel is on that stop."));
  assert.ok(readme.includes("listed with a link to that car's page), and the stage time when the whole stage was driven in it (from a companion app that hands over the game's stage clock; never while the run goes on)."));
});

// ------------------------------------------------------------------ drive round 148 part E: the map under the panel of values

/**
 * Drive round 148 part E: placeMap (with mapBigAt, fitMap's room rule) run on stand-ins. The map's box at its own place has its top at
 * `own.top` and its right edge at `own.right` (window px); the browser puts it `marginTop` lower; its width is 150, or its --map-side
 * when big. The readout's box: `readout` { right, bottom }, or hidden. The stage's bottom `stage.bottom`; under the map, the
 * suspension chart's tab, 40 px high, 6 px apart. `narrow`: the narrow layout (app.css places the map absolutely there).
 */
function mapPlacing() {
  const st = { own: { top: 80, right: 1300 }, readout: { right: 1200, bottom: 300 }, readoutHidden: false, hidden: false, big: false,
    stageBottom: 700, narrow: false, writes: 0, dash: null };
  let margin = '';
  const props = {};
  const box = {
    get hidden() { return st.hidden; }, classList: { contains: c => c === 'big' && st.big }, parentElement: { id: 'column' },
    style: { get marginTop() { return margin; }, set marginTop(v) { st.writes++; margin = v; },
      getPropertyValue: k => props[k] ?? '', setProperty: (k, v) => { props[k] = v; } },
    getBoundingClientRect: () => {
      const side = st.big ? Number.parseFloat(props['--map-side'] ?? '300') : 150, top = st.own.top + (Number.parseFloat(margin) || 0);
      return { top, bottom: top + side, left: st.own.right - side, right: st.own.right, width: side, height: side };
    },
  };
  const readout = { get hidden() { return st.readoutHidden; },
    getBoundingClientRect: () => (st.readoutHidden ? { right: 0, bottom: 0, width: 0, height: 0 } : { ...st.readout, width: st.readout.right - 20, height: st.readout.bottom - 20 }) };
  const mk = (hidden, height) => ({ hidden, getBoundingClientRect: () => ({ height }) });
  const els = { replaymapbox: box, readout, susptab: mk(false, 40), replaysuspbox: mk(true, 0), replaysusp: mk(false, 150) };
  // (fix 1) the box with Gear / Speed / Revs at the stage's bottom right: st.dash { top, hidden }, or null for none
  Object.defineProperty(els, 'replaydash', { get: () => (st.dash ? { hidden: st.dash.hidden,
    getBoundingClientRect: () => (st.dash.hidden ? { top: 0, bottom: 0, height: 0 } : { top: st.dash.top, bottom: st.stageBottom - 10, height: st.stageBottom - 10 - st.dash.top }) } : undefined) });
  const stage = { clientWidth: 1290, getBoundingClientRect: () => ({ bottom: st.stageBottom }) };
  const document = { getElementById: id => els[id] ?? null, querySelector: sel => (sel === '.viewstage' ? stage : null) };
  const getComputedStyle = el => (el === box ? { position: st.narrow ? 'absolute' : 'relative' } : { rowGap: '6px' });
  const page = pageFunction('document', 'getComputedStyle', 'mapPush', 'MAP_PUSH_GAP', 'mapBigSide', 'MAP_SMALL_PX', 'SUSP_STAGE_MARGIN',
    `${body('mapBigAt')}\n${body('fitMap')}\n${body('placeMap')}\nreturn { placeMap, fitMap };`)(
    document, getComputedStyle, T.mapPush, T.MAP_PUSH_GAP, T.mapBigSide, T.MAP_SMALL_PX, 10);
  const place = () => { page.placeMap(); page.fitMap(); return { margin, top: box.getBoundingClientRect().top }; };
  return { st, place, props, box };
}

test('drive round 148 part E: the map starts 8 px under the readout while the two would overlap, and is back at its own place when they do not', () => {
  const m = mapPlacing();
  // overlapping: the details open, the readout 1200 px right and 300 px down; the small map from 1150 to 1300, its top at 80
  assert.deepEqual(m.place(), { margin: '228px', top: 308 }, '300 + 8');
  // the readout made lower (a shorter warning): the map follows it up
  m.st.readout = { right: 1200, bottom: 200 };
  assert.deepEqual(m.place(), { margin: '128px', top: 208 });
  // the details closed: the readout ends left of the map: back at its own place
  m.st.readout = { right: 420, bottom: 150 };
  assert.deepEqual(m.place(), { margin: '', top: 80 });
  // open again, then the stage made wider (the map further right): not overlapping
  m.st.readout = { right: 1200, bottom: 300 };
  assert.equal(m.place().top, 308);
  m.st.own.right = 1700;
  assert.deepEqual(m.place(), { margin: '', top: 80 }, 'the stage wider');
  m.st.own.right = 1300;
  // the readout collapsed (a short bar), or not shown
  m.st.readout = { right: 1200, bottom: 42 };
  assert.deepEqual(m.place(), { margin: '', top: 80 }, 'the folded bar ends above the map');
  m.st.readout = { right: 1200, bottom: 300 };
  m.st.readoutHidden = true;
  assert.deepEqual(m.place(), { margin: '', top: 80 }, 'no readout');
  m.st.readoutHidden = false;
  // the map hidden: its place given back; shown again: placed again
  assert.equal(m.place().top, 308);
  m.st.hidden = true;
  assert.equal(m.place().margin, '', 'hidden');
  m.st.hidden = false;
  assert.equal(m.place().top, 308, 'shown again');
  // the narrow layout keeps working as it does: no margin there
  m.st.narrow = true;
  assert.equal(m.place().margin, '');
  m.st.narrow = false;
  assert.equal(m.place().margin, '228px');
  // written only when the place changes
  const w = m.st.writes;
  m.place();
  m.place();
  assert.equal(m.st.writes, w);
});

test('drive round 148 part E: a big map: whether it moves is worked out at its own place and size, its size then from its new top (fitMap); no going back and forth', () => {
  const m = mapPlacing();
  m.st.big = true;
  m.st.stageBottom = 500;
  m.st.readout = { right: 1100, bottom: 300 };
  // at its own place the big map is 300 px (500 - 80 - 40 - 6 - 10 = 364 of room) and starts at 1000: under the readout's 1100
  const first = m.place();
  assert.deepEqual(first, { margin: '228px', top: 308 });
  // from 308 its room is 500 - 308 - 56 = 136: the small size, 150 px, which would end clear of the readout ...
  assert.equal(m.props['--map-side'], '150px');
  assert.equal(m.box.getBoundingClientRect().left, 1150);
  // ... but it stays where it is, however often it is placed again
  for (let k = 0; k < 4; k++) assert.deepEqual(m.place(), first, `again ${k}`);
  // when there is room under the readout, its size from the new top
  m.st.stageBottom = 900;
  assert.deepEqual(m.place(), first);
  assert.equal(m.props['--map-side'], '300px', '900 - 308 - 56 = 536: 300');
  // not even room for the small map under the readout: small, and it reaches under the stage's bottom as any box does
  m.st.stageBottom = 400;
  assert.deepEqual(m.place(), first);
  assert.equal(m.props['--map-side'], '150px');
  assert.ok(m.box.getBoundingClientRect().bottom > 400);
});

test('drive round 148 part E: placed by the observers the page has, before the charts and the map are fitted; its top margin is all it writes; the rule in telemetry.js', () => {
  assert.match(body('readoutResized'), /\n {2}placeMap\(\);[^\n]*\n {2}fitCharts\(\);[^\n]*\n {2}fitMap\(\);/);
  // the readout, the stage and the map box are watched (readoutResized)
  assert.match(body('layout'), /resized\.observe\(\$\('#readout'\)\);/);
  assert.match(body('layout'), /for \(const box of \['\.viewstage', '#replayggbox', '#replayslidebox', '#replaysuspbox', '#replaymapbox'\]\) resized\.observe\(\$\(box\)\);/);
  const place = body('placeMap');
  assert.deepEqual([...place.matchAll(/\.style\.(\w+) = /g)].map(m => m[1]), ['marginTop']);
  assert.match(place, /mapPush\(/);
  assert.match(src, /import \{[^}]*\bmapPush\b[^}]*\} from '\.\/telemetry\.js'/);
  // fitMap and placeMap share the room rule (fix 1: fitMap tells it whether the map is pushed)
  assert.match(body('fitMap'), /mapBigAt\(box, stage, box\.getBoundingClientRect\(\)\.top, pushed\)/);
  assert.match(place, /mapBigAt\(box, stage, top\)/);
  // the map is a flex item of the right column: a top margin moves it and what stands under it; the rows of buttons above stay
  assert.equal(cssDecl('.viewctl', 'flex-direction'), 'column');
  assert.ok(!/\btr\(/.test(place));
});

test('drive round 148 fix 1: a pushed big map ends above the box with Gear / Speed / Revs while it is shown; an unpushed map keeps round 141\'s room exactly', () => {
  // the browser check: window 1920 x 1000, details open, the map big at the view's default height: its own top 186, pushed to 274, the
  // dash's top at 548; stage bottom 700 (what stands under the map: the tab, 40 px, 6 px apart; the 10 px margin kept)
  const m = mapPlacing();
  Object.assign(m.st, { big: true, own: { top: 186, right: 1300 }, readout: { right: 1200, bottom: 266 }, stageBottom: 700, dash: { top: 548, hidden: false } });
  assert.deepEqual(m.place(), { margin: '88px', top: 274 }, '266 + 8');
  assert.equal(m.props['--map-side'], `${548 - 274 - 6 - 40 - 10}px`, 'the room ends at the dash\'s top: 218');
  const b = m.box.getBoundingClientRect();
  assert.ok(b.bottom + 6 + 40 + 10 <= 548, 'the map and its tab end clear of the dash');
  // the dash hidden (or not there): today's room, from the stage's bottom
  m.st.dash.hidden = true;
  m.place();
  assert.equal(m.props['--map-side'], '300px', '700 - 274 - 56 = 370: 300');
  m.st.dash = null;
  m.place();
  assert.equal(m.props['--map-side'], '300px');
  // not pushed: round 141's rule exactly, the dash shown or not (the stage's bottom, never the dash's top)
  m.st.dash = { top: 548, hidden: false };
  m.st.readout = { right: 420, bottom: 150 };
  assert.deepEqual(m.place(), { margin: '', top: 186 });
  assert.equal(m.props['--map-side'], '300px', '700 - 186 - 56 = 458: 300, though it reaches under the dash as before this round');
  m.st.stageBottom = 500;
  m.place();
  assert.equal(m.props['--map-side'], `${500 - 186 - 56}px`, 'the stage\'s bottom: 258');
  // pushed with less room above the dash than the small size: mapBigSide's small size (accepted)
  Object.assign(m.st, { stageBottom: 700, readout: { right: 1200, bottom: 400 } });
  assert.deepEqual(m.place(), { margin: '222px', top: 408 });
  assert.equal(m.props['--map-side'], '150px', '548 - 408 - 56 = 84: 150');
  // whether it moves is still decided at its own place and size, without the dash: the same push with the dash hidden
  m.st.dash.hidden = true;
  assert.deepEqual(m.place(), { margin: '222px', top: 408 });
  // nothing goes back and forth
  m.st.dash.hidden = false;
  const first = m.place();
  for (let k = 0; k < 3; k++) assert.deepEqual(m.place(), first);
  // the dash is the page's #replaydash; placeMap's own-size rule never looks at it
  assert.match(body('mapBigAt'), /getElementById\('replaydash'\)/);
  assert.match(body('placeMap'), /mapBigAt\(box, stage, top\)/);
});

// ------------------------------------------------------------------ drive round 148 part D: the stage time in the list of runs

test('drive round 148 part D: the overviews are asked with graphics when the index names graphicsBytes (42 or more) and read at that size; an older app exactly as before; one request per stretch', async () => {
  const run = async graphicsBytes => {
    const asked = [], read = [], given = [];
    const RL = { state: 'closed', runs: [], stretches: [], graphicsBytes: 0 };
    const index = { recordBytes: 808, stretches: [{ id: 3 }, { id: 4 }], recording: false, now: 9, keepSeconds: 1500,
      ...(graphicsBytes === undefined ? {} : { graphicsBytes }) };
    const companion = { telemetryIndex: async () => index, telemetryRecords: async q => { asked.push(q); return new Uint8Array(0); } };
    const f = pageFunction('COMPANION', 'S', 'listRun', 'DF', 'RL', 'renderReplayBar', 'companion', 'RECORD_BYTES', 'columns', 'runs', 'loseCompanion', 'renderAll', 'console',
      `${DEMO_PRELUDE()}${body('openReplayList')}\nreturn openReplayList;`);
    await f(true, { comp: { state: 'connected' }, game: { replay: {} } }, 0, { error: '' }, RL, () => {}, companion, 808,
      (b, g) => { read.push(g); return { g }; }, s => { given.push(...s.map(x => x.overview)); return []; }, async () => {}, () => {}, console)();
    return { asked, read, given, RL };
  };
  for (const [g, want] of [[42, 42], [64, 64]]) {
    const r = await run(g);
    assert.deepEqual(r.asked, [{ stretch: 3, every: 100, graphics: true, keepSeconds: 1500 }, { stretch: 4, every: 100, graphics: true, keepSeconds: 1500 }], `${g}`);
    assert.deepEqual(r.read, [want, want], 'read at the wider size');
    assert.deepEqual(r.given, [{ g: want }, { g: want }], 'the overviews handed to runs');
    assert.equal(r.RL.graphicsBytes, want);
  }
  for (const g of [undefined, 0, 41, 42.5, '42', null]) {
    const r = await run(g);
    assert.deepEqual(r.asked, [{ stretch: 3, every: 100, keepSeconds: 1500 }, { stretch: 4, every: 100, keepSeconds: 1500 }], String(g));
    assert.deepEqual(r.read, [0, 0], String(g));
    assert.equal(r.RL.graphicsBytes, 0);
  }
  // the list's line is runLine's: the time comes with the run (runs' stageMs), the format is the player's row's
  assert.match(body('replayList'), /runLine\(d, now\)/);
  assert.match(src, /import \{[^}]*\bclockText\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.ok(!/\nfunction clockText\(/.test(src), 'one format function, in telemetry.js');
  assert.match(body('stageClockText'), /clockText\(at\)/);
});

// round 148 fix 1, finding 2: an answer without the graphics bytes under an index that names them
const FIX_REC_US = 3000, FIX_EVERY = 100;
const fixStatic = (car, track) => {
  const b = new Uint8Array(200).fill(0x55);
  const put = (s, at) => {
    for (let k = 0; k < s.length; k++) { b[at + 2 * k] = s.charCodeAt(k) & 255; b[at + 2 * k + 1] = s.charCodeAt(k) >> 8; }
    b[at + 2 * s.length] = 0; b[at + 2 * s.length + 1] = 0;
  };
  put(car, 68); put(track, 134);
  return Buffer.from(b).toString('base64');
};
/** The overview answer for a stretch of `n` records: every 100th record, `extra` bytes after each (0: plain records). A stage: the clock
 *  stands at 0:00.000 for 1000 records, runs with the records (3 ms each) to 0:09.000, where the car stops and the clock stands still to the
 *  end; the car runs at 72 km/h while the clock runs. The clock text sits at 12 bytes into the graphics bytes. */
const FIX_FINAL_MS = 9000;
const fixClock = i => Math.min(FIX_FINAL_MS, Math.max(0, (i - 1000) * 3));
const fixText = ms => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
const fixOverview = (n, extra) => {
  const size = T.RECORD_BYTES + extra, k = Math.ceil(n / FIX_EVERY);
  const out = new Uint8Array(k * size), dv = new DataView(out.buffer);
  for (let j = 0; j < k; j++) {
    const i = j * FIX_EVERY, at = j * size, running = i >= 1000 && fixClock(i) < FIX_FINAL_MS;
    dv.setBigInt64(at, BigInt(1e6 + i * FIX_REC_US), true);
    dv.setInt32(at + 8, 1000 + i, true);
    dv.setFloat32(at + 8 + 28, running ? 72 : 0, true);
    const x = 72 / 3.6 * (Math.min(Math.max(i, 1000), 4000) - 1000) * FIX_REC_US / 1e6;
    for (let w = 0; w < 4; w++) dv.setFloat32(at + 8 + 420 + w * 12, x, true);
    const text = fixText(fixClock(i));
    if (extra) for (let c = 0; c < text.length; c++) dv.setUint16(at + T.RECORD_BYTES + 12 + 2 * c, text.charCodeAt(c), true);
  }
  return out;
};
const fixList = async (answers, graphicsBytes = 42) => {
  const n = 6000, stretches = answers.map((_, j) => ({ id: j + 3, firstTime: 1e6 + j * 1e8, lastTime: 1e6 + j * 1e8 + (n - 1) * FIX_REC_US,
    records: n, startedAt: '2026-12-07T13:30:00Z', static: fixStatic('Lancia Stratos HF', j ? 'Alsace Obersteigen' : 'Greece Loutraki - Aghii Theodori') }));
  const RL = { state: 'closed', runs: [], stretches: [], graphicsBytes: 0 }, asked = [], warned = [];
  const index = { recordBytes: 808, stretches, recording: false, now: 1e6 + 3e8, keepSeconds: 1500, graphicsBytes };
  const companion = { telemetryIndex: async () => index,
    telemetryRecords: async q => { asked.push(q); return answers[q.stretch - 3](n); } };
  const f = pageFunction('COMPANION', 'S', 'listRun', 'DF', 'RL', 'renderReplayBar', 'companion', 'RECORD_BYTES', 'columns', 'runs', 'loseCompanion', 'renderAll', 'console',
    `${DEMO_PRELUDE()}${body('openReplayList')}\nreturn openReplayList;`);
  await f(true, { comp: { state: 'connected' }, game: { replay: {} } }, 0, { error: '' }, RL, () => {}, companion, 808, T.columns, T.runs,
    async () => {}, () => {}, { warn: (...a) => warned.push(a) })();
  return { RL, asked, warned };
};

test('drive round 148 fix 1: an answer without the graphics bytes under an index that names them still lists the runs, with no stage time', async () => {
  // the shape an app gives that leaves `graphics` out: plain 808-byte records
  const plain = await fixList([n => fixOverview(n, 0)]);
  assert.equal(plain.RL.state, 'ready', 'listed, not failed');
  assert.deepEqual(plain.warned, []);
  assert.equal(plain.RL.runs.length, 1);
  assert.equal(plain.RL.runs[0].stageMs, null);
  const line = T.runLine(plain.RL.runs[0], new Date(), () => '14:30');
  assert.ok(!/stage time/.test(line), line);
  assert.equal(plain.asked.length, 1, 'the answer is read again without the graphics columns, not asked again');
  assert.equal(plain.RL.graphicsBytes, 42, 'loadRun keeps the index\'s size');
  // with the graphics bytes the same run has its time (part D, unchanged)
  const wide = await fixList([n => fixOverview(n, 42)]);
  assert.equal(wide.RL.state, 'ready');
  assert.equal(wide.RL.runs[0].stageMs, FIX_FINAL_MS);
  assert.match(T.runLine(wide.RL.runs[0], new Date(), () => '14:30'), /stage time 0:09\.000/);
  // one stretch with them and one without: listed, and no run gets a stage time
  const mixed = await fixList([n => fixOverview(n, 42), n => fixOverview(n, 0)]);
  assert.equal(mixed.RL.state, 'ready');
  assert.equal(mixed.RL.runs.length, 2);
  assert.deepEqual(mixed.RL.runs.map(d => d.stageMs), [null, null]);
  // an answer of neither size is not the stage clock's: it fails as before this round
  const broken = await fixList([() => new Uint8Array(808 * 3 + 5)]);
  assert.equal(broken.RL.state, 'failed');
  assert.equal(broken.warned.length, 1);
});

test('drive round 148 part D: the new key is in both language files, in the brief\'s words, right after "still driving" (where tools/langKeys.mjs puts it)', () => {
  for (const [code, want] of [['es', 'tiempo de etapa {0}'], ['ja', 'ステージタイム {0}']]) {
    const raw = readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8');
    const lang = JSON.parse(raw), keys = Object.keys(lang);
    assert.equal(lang['stage time {0}'], want, code);
    assert.equal(keys[keys.indexOf('still driving') + 1], 'stage time {0}', code);
    assert.ok(!raw.includes('\r'), `${code}: LF`);
  }
  assert.ok(tele.includes("tr('stage time {0}', clockText(run.stageMs / 1000))"));
});

// ------------------------------------------------------------------ drive round 146: each tab keeps its own run

/** Drive round 146: a browser's Web Locks for its tabs, as navigator.locks gives them: one set of held names for the
 *  browser, a `navigator` per tab, and `gone` to release a tab's locks as the browser does when the tab goes away.
 *  Fix round 1: a request with a `signal` waits for a held lock, in turn, until it is granted or the signal ends it
 *  (rejected with the signal's reason, and no longer waiting); `ifAvailable` and `signal` together are refused, as in a
 *  browser. */
const browserLocks = () => {
  const held = new Set();
  const waiting = []; // { name, grant }
  // a lock let go goes to the first request waiting for it, at once (it stays held)
  const release = name => {
    const i = waiting.findIndex(w => w.name === name);
    if (i < 0) held.delete(name);
    else waiting.splice(i, 1)[0].grant();
  };
  return () => {
    const mine = new Set();
    const navigator = { locks: {
      async request(name, options, cb) {
        const { signal } = options;
        if (options.ifAvailable && signal) throw new DOMException('ifAvailable and signal together', 'NotSupportedError');
        assert.ok(options.ifAvailable === true || signal, 'never waits for a lock without an end');
        if (signal?.aborted) throw signal.reason;
        if (held.has(name)) {
          if (options.ifAvailable) return cb(null);
          await new Promise((resolve, reject) => {
            const w = { name, grant: resolve };
            waiting.push(w);
            signal.addEventListener('abort', () => {
              const i = waiting.indexOf(w);
              if (i >= 0) { waiting.splice(i, 1); reject(signal.reason); }
            }, { once: true });
          });
        }
        held.add(name);
        mine.add(name);
        try { return await cb({ name, mode: 'exclusive' }); } finally { if (mine.delete(name)) release(name); }
      },
      async query() { return { held: [...held].map(name => ({ name, mode: 'exclusive' })), pending: waiting.map(w => ({ name: w.name, mode: 'exclusive' })) }; },
    } };
    return { navigator, gone: () => { for (const n of [...mine]) { mine.delete(n); release(n); } } };
  };
};
/** The browser's IndexedDB store, shared by its tabs, with the real store.js's pure parts. */
const browserStore = async () => {
  const real = await import('../js/setups/store.js');
  const map = new Map();
  return { map, store: { ...real, keys: async () => [...map.keys()].sort(), get: async k => map.get(k), put: async (k, v) => { map.set(k, v); }, remove: async k => { map.delete(k); } } };
};
const sessionStore = (from = {}) => {
  const m = { ...from };
  return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
};
const settle = () => new Promise(r => setTimeout(r, 0));
const pageConst = name => src.match(new RegExp(`\\nconst ${name} = [^\\n]*\\n`))[0];
// a tab of the Setups page on `carModel`: claimTab as boot starts it, then keepReplay, restoreReplay and closeReplay
// run with stand-ins for the rest of the page
const TAB_NAMES = ['store', 'sessionStorage', 'navigator', 'S', 'REPLAY_KEPT_VERSION', 'readRunSetup', 'appVersionText', 'useReplay',
  'console', 'renderAll', 'RP', 'DF', 'RL', 'SIM', 'CLICKS', 'PRESSES', 'document', 'stopStepRepeat', 'cancelAnimationFrame',
  'setMapDragCursor', 'hideChartTip', 'closeBoxHelps', 'applyGearing', 'readSharedGearing', 'slug', 'standIn', 'rememberCurrent',
  'shareGearing', 'carTipPlace', 'replayRun', 'OWN_LOCK_WAIT_MS', 'AbortSignal', 'showGGAuto', 'sentColumns', // drive round 147: showGGAuto
  'followKept']; // the setup kept in another browser tab: the same one here
// fix round 1: `wait` stands in for OWN_LOCK_WAIT_MS (the suite does not wait a full second), `abortSignal` for AbortSignal
const makeTab = ({ store, session, navigator, carModel = 'c', wait = 20, abortSignal = AbortSignal }) => {
  const shown = [];
  const S = { game: { replay: { carModel } }, replay: null };
  const noop = () => {};
  const code = `${DEMO_PRELUDE()}${pageConst('TAB_ID_KEY')}${pageConst('TAB_LOCK')}let tabRunKey = Promise.resolve(store.REPLAY_KEY);
${body('holdLock')}\n${body('waitLock')}\n${body('removeLeft')}\n${body('copyKept')}\n${body('claimTab')}\n${body('fileNameOnly')}\n${body('keepReplay')}\n${body('restoreReplay')}
${body('forgetKeptReplay')}\n${body('closeReplay')}
return { start: () => { tabRunKey = claimTab(S.game.replay.carModel); return tabRunKey; }, keep: keepReplay, restore: restoreReplay, close: closeReplay };`;
  const t = pageFunction(...TAB_NAMES, code)(store, session, navigator, S, 1, () => null, a => a, r => { S.replay = r; shown.push(r); },
    { warn: noop, error: noop }, noop, {}, {}, {}, {}, [], [], { getElementById: () => null }, noop, noop, noop, noop, noop, noop, noop, 'slug', null,
    noop, noop, null, 0, wait, abortSignal, noop, c => c, () => false);
  return { ...t, S, shown, load: (track, started = 5) => { S.replay = { cols: { n: 1 }, setup: null, run: { track, started: new Date(started), app: null } }; t.keep(); } };
};
const keptRun = (carModel, track, keptAt) => ({ version: 1, carModel, track, started: 5, cols: { n: 1 }, setup: null, app: null, ...(keptAt === undefined ? {} : { keptAt }) });

test('drive round 146: each tab keeps, restores and closes its own run under \'replay:\' + its id; a run of another tab is never touched', async () => {
  const { map, store } = await browserStore();
  const tab = browserLocks();
  // the run the page before this round kept: the first tab takes it over, under its own key, and the old key goes
  map.set('replay', keptRun('c', 'Old stage'));
  const lA = tab(), sA = sessionStore();
  const A = makeTab({ store, session: sA, navigator: lA.navigator });
  const keyA = await A.start();
  assert.match(keyA, /^replay:.+/);
  assert.equal(keyA, `replay:${sA.m['acr-setup-studio-tab']}`, 'the id is kept in the tab\'s sessionStorage');
  await settle();
  assert.ok(!map.has('replay'), 'the old key is gone');
  assert.equal(map.get(keyA).track, 'Old stage');
  await A.restore();
  assert.deepEqual(A.shown.map(r => r.run.track), ['Old stage']);
  // a second tab: the first one's run is an open tab's, so it starts without one
  const lB = tab(), sB = sessionStore();
  const B = makeTab({ store, session: sB, navigator: lB.navigator });
  const keyB = await B.start();
  assert.notEqual(keyB, keyA);
  await B.restore();
  assert.deepEqual(B.shown, [], 'nothing shown');
  B.load('B stage', 7);
  await settle();
  assert.equal(map.get(keyB).track, 'B stage');
  assert.equal(map.get(keyB).carModel, 'c');
  assert.ok(Number.isFinite(map.get(keyB).keptAt), 'kept with the time it was kept');
  assert.equal(map.get(keyA).track, 'Old stage', 'the other tab\'s run is untouched by a load');
  // Close in the second tab: its own run goes, the first tab's stays
  B.close();
  await settle();
  assert.ok(!map.has(keyB));
  assert.equal(map.get(keyA).track, 'Old stage', 'untouched by close');
  // the first tab reloads: the same id, its own run back
  A.load('A stage', 9);
  await settle();
  lA.gone();
  const A2 = makeTab({ store, session: sA, navigator: lA.navigator });
  assert.equal(await A2.start(), keyA);
  await A2.restore();
  assert.deepEqual(A2.shown.map(r => r.run.track), ['A stage']);
  // "Duplicate tab" copies sessionStorage: a new id, the same run shown, kept under its own key from then on
  const lC = tab(), sC = sessionStore(sA.m);
  const C = makeTab({ store, session: sC, navigator: lC.navigator });
  const keyC = await C.start();
  assert.notEqual(keyC, keyA);
  assert.equal(keyC, `replay:${sC.m['acr-setup-studio-tab']}`);
  assert.equal(sA.m['acr-setup-studio-tab'], keyA.slice('replay:'.length), 'the first tab keeps its id');
  await C.restore();
  assert.deepEqual(C.shown.map(r => r.run.track), ['A stage']);
  C.close();
  await settle();
  assert.ok(!map.has(keyC));
  assert.equal(map.get(keyA).track, 'A stage', 'the copied tab\'s run stays');
  // the first tab goes away: a new tab (no id) on this car takes its run by taking its id, no copy
  lA.gone();
  const before = map.get(keyA);
  const D = makeTab({ store, session: sessionStore(), navigator: tab().navigator });
  assert.equal(await D.start(), keyA);
  assert.equal(map.get(keyA), before, 'the same run, not a copy');
  await D.restore();
  assert.deepEqual(D.shown.map(r => r.run.track), ['A stage']);
});

test('drive round 146 fix 1: a new tab takes the newest left run of its car; the other left runs stay, unless more than 14 days old or without a time', async () => {
  const { map, store } = await browserStore();
  const tab = browserLocks();
  const open = tab();
  // an open tab holds its lock (until it goes away: never, here)
  open.navigator.locks.request('acr-setup-studio-tab:open', { ifAvailable: true }, () => new Promise(() => {}));
  await settle();
  const ago = days => Date.now() - days * 24 * 60 * 60 * 1000;
  map.set('replay:open', keptRun('c', 'Open tab', ago(30)));
  map.set('replay:c-old', keptRun('c', 'Old', ago(3)));
  map.set('replay:c-older', keptRun('c', 'Older', ago(20)));
  map.set('replay:c-new', keptRun('c', 'New', ago(1)));
  map.set('replay:m-old', keptRun('mini', 'Mini old', ago(15)));
  map.set('replay:m-young', keptRun('mini', 'Mini young', ago(13)));
  map.set('replay:m-new', keptRun('mini', 'Mini new', ago(2)));
  map.set('replay:f-new', keptRun('fulvia', 'Fulvia new', ago(1)));
  map.set('replay:no-time', keptRun('fulvia', 'No time'));
  map.set('replay', keptRun('alpine', 'Before'));
  map.set('save', { bytes: 1 });
  const T = makeTab({ store, session: sessionStore(), navigator: tab().navigator });
  assert.equal(await T.start(), 'replay:c-new');
  await settle();
  assert.deepEqual([...map.keys()].sort(), ['replay', 'replay:c-new', 'replay:c-old', 'replay:f-new', 'replay:m-new', 'replay:m-young', 'replay:open', 'save']);
  await T.restore();
  assert.deepEqual(T.shown.map(r => r.run.track), ['New']);
});

test('drive round 146 fix 1: tabs asleep keep their runs when a new tab opens; one woken after the new tab took its id gets a new id and a copy', async () => {
  const { map, store } = await browserStore();
  const tab = browserLocks();
  // B and C on car c, C's run the newer; both asleep (the browser let go of their locks, sessionStorage kept)
  const lB = tab(), sB = sessionStore(), lC = tab(), sC = sessionStore();
  const B = makeTab({ store, session: sB, navigator: lB.navigator }), C = makeTab({ store, session: sC, navigator: lC.navigator });
  const keyB = await B.start(), keyC = await C.start();
  B.load('Q', 5);
  await settle();
  C.load('R', 6);
  await settle();
  // C's run the newer by the test's own doing, not by the clock: the two loads can fall in the same millisecond, and of
  // two runs kept at the same time the store takes the first by key (a random id), so B's could be the one taken
  const now = Date.now();
  map.set(keyB, { ...map.get(keyB), keptAt: now - 2000 });
  map.set(keyC, { ...map.get(keyC), keptAt: now - 1000 });
  lB.gone();
  lC.gone();
  // a new tab on car c takes C's run; B's stays
  const N = makeTab({ store, session: sessionStore(), navigator: tab().navigator });
  assert.equal(await N.start(), keyC);
  await settle();
  assert.equal(map.get(keyB).track, 'Q', 'the sleeping tab\'s run stays');
  // B wakes: its own id, its run back
  const B2 = makeTab({ store, session: sB, navigator: tab().navigator });
  assert.equal(await B2.start(), keyB);
  await B2.restore();
  assert.deepEqual(B2.shown.map(r => r.run.track), ['Q']);
  // C wakes: the new tab holds its id: a new id, with a copy of R
  const C2 = makeTab({ store, session: sC, navigator: tab().navigator });
  const keyC2 = await C2.start();
  assert.notEqual(keyC2, keyC);
  await C2.restore();
  assert.deepEqual(C2.shown.map(r => r.run.track), ['R']);
  assert.equal(map.get(keyC).track, 'R', 'the new tab\'s run is untouched');
});

test('drive round 146 fix 1: a kept run that cannot be read at start is neither taken nor removed', async () => {
  const { map, store } = await browserStore();
  const unreadable = new Set(['replay:bad', 'replay']);
  const reading = { ...store, get: async k => { if (unreadable.has(k)) throw new Error('could not be read'); return map.get(k); } };
  map.set('replay:bad', keptRun('c', 'Bad', Date.now()));
  map.set('replay', keptRun('c', 'Before'));
  // alone: the tab starts without a run, and the two stay
  const T = makeTab({ store: reading, session: sessionStore(), navigator: browserLocks()().navigator });
  const key = await T.start();
  await settle();
  assert.match(key, /^replay:.+/);
  assert.ok(!['replay:bad', 'replay'].includes(key), 'not taken');
  assert.deepEqual([...map.keys()].sort(), ['replay', 'replay:bad'], 'not removed');
  // beside a readable left run of this car: that one is taken, the two stay
  map.set('replay:ok', keptRun('c', 'Ok', Date.now() - 1000));
  const U = makeTab({ store: reading, session: sessionStore(), navigator: browserLocks()().navigator });
  assert.equal(await U.start(), 'replay:ok');
  await settle();
  assert.deepEqual([...map.keys()].sort(), ['replay', 'replay:bad', 'replay:ok']);
});

test('drive round 146 fix 1: a reload whose page before still holds the tab\'s lock waits for it: the same id, no copy, the lock then held', async () => {
  for (const [what, abortSignal] of [['AbortSignal.timeout', AbortSignal], ['no AbortSignal.timeout: an AbortController with a timer', {}]]) {
    const { map, store } = await browserStore();
    const tab = browserLocks();
    const lA = tab(), sA = sessionStore();
    const A = makeTab({ store, session: sA, navigator: lA.navigator });
    const keyA = await A.start();
    const idA = keyA.slice('replay:'.length);
    A.load('A stage', 9);
    await settle();
    // the reload starts while the page before still holds the lock; the page before lets go a moment later, within the wait
    const lA2 = tab();
    const A2 = makeTab({ store, session: sA, navigator: lA2.navigator, wait: 1000, abortSignal });
    const started = A2.start();
    await settle();
    assert.deepEqual((await lA2.navigator.locks.query()).pending.map(l => l.name), [`acr-setup-studio-tab:${idA}`], `${what}: waits for its lock`);
    lA.gone();
    assert.equal(await started, keyA, `${what}: the same id`);
    assert.equal(sA.m['acr-setup-studio-tab'], idA, what);
    assert.deepEqual([...map.keys()], [keyA], `${what}: no copy`);
    await A2.restore();
    assert.deepEqual(A2.shown.map(r => r.run.track), ['A stage'], what);
    // the lock is held until the page goes away: a tab with the same id now is a duplicate
    assert.deepEqual((await lA2.navigator.locks.query()).held.map(l => l.name), [`acr-setup-studio-tab:${idA}`], `${what}: held`);
    const D = makeTab({ store, session: sessionStore(sA.m), navigator: tab().navigator, abortSignal });
    assert.notEqual(await D.start(), keyA, `${what}: a duplicate after it`);
  }
});

test('drive round 146 fix 1: a tab whose lock another open tab keeps holding past the wait: a new id and a copy; the wait is withdrawn', async () => {
  for (const [what, abortSignal] of [['AbortSignal.timeout', AbortSignal], ['no AbortSignal.timeout: an AbortController with a timer', {}]]) {
    const { map, store } = await browserStore();
    const tab = browserLocks();
    const lA = tab(), sA = sessionStore();
    const A = makeTab({ store, session: sA, navigator: lA.navigator });
    const keyA = await A.start();
    const idA = keyA.slice('replay:'.length);
    A.load('A stage', 9);
    await settle();
    const lC = tab(), sC = sessionStore(sA.m);
    const C = makeTab({ store, session: sC, navigator: lC.navigator, wait: 30, abortSignal });
    const t0 = Date.now();
    const keyC = await C.start();
    assert.ok(Date.now() - t0 >= 25, `${what}: waited for the lock first`);
    assert.notEqual(keyC, keyA, `${what}: a new id`);
    assert.equal(keyC, `replay:${sC.m['acr-setup-studio-tab']}`, what);
    assert.equal(sA.m['acr-setup-studio-tab'], idA, `${what}: the other tab keeps its id`);
    await settle();
    assert.equal(map.get(keyC).track, 'A stage', `${what}: the copy`);
    assert.equal(map.get(keyA).track, 'A stage', `${what}: the other tab's run stays`);
    assert.deepEqual((await lC.navigator.locks.query()).pending, [], `${what}: no longer waiting`);
    // the first tab goes away: the withdrawn wait does not take its lock
    lA.gone();
    await settle();
    assert.ok(!(await lC.navigator.locks.query()).held.some(l => l.name === `acr-setup-studio-tab:${idA}`), what);
  }
});

test('drive round 146 fix 1: claimTab hands the present time to claimRun', async () => {
  const { store } = await browserStore();
  const calls = [];
  const watched = { ...store, claimRun: a => { calls.push(a); return store.claimRun(a); } };
  const before = Date.now();
  await makeTab({ store: watched, session: sessionStore(), navigator: browserLocks()().navigator }).start();
  assert.equal(calls.length, 1);
  assert.ok(Number.isFinite(calls[0].now) && calls[0].now >= before && calls[0].now <= Date.now(), 'now, in milliseconds');
  assert.match(body('claimTab'), /now: Date\.now\(\)/);
  assert.match(src, /\nconst OWN_LOCK_WAIT_MS = 1000;/);
  // the wait is a request with a signal that ends it, never with ifAvailable as well; one ended by its signal is no error
  const w = body('waitLock');
  assert.match(w, /AbortSignal\.timeout/);
  assert.match(w, /new AbortController\(\)/);
  assert.match(w, /\{ signal \}/);
  assert.doesNotMatch(w, /ifAvailable/);
  assert.match(body('claimTab'), /waitLock\(TAB_LOCK \+ was, OWN_LOCK_WAIT_MS\)/);
});

test('drive round 146: without navigator.locks, or where sessionStorage or the lock fails, the one key \'replay\' as before, no error', async () => {
  const cases = {
    'no navigator.locks': { session: sessionStore(), navigator: {} },
    'sessionStorage refused': { session: { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } }, navigator: browserLocks()().navigator },
    'the lock refused': { session: sessionStore(), navigator: { locks: { request: async () => { throw new Error('SecurityError'); }, query: async () => ({ held: [] }) } } },
  };
  for (const [what, { session, navigator }] of Object.entries(cases)) {
    const { map, store } = await browserStore();
    map.set('replay', keptRun('c', 'Kept'));
    const T = makeTab({ store, session, navigator });
    assert.equal(await T.start(), 'replay', what);
    await T.restore();
    assert.deepEqual(T.shown.map(r => r.run.track), ['Kept'], what);
    T.load('Loaded');
    await settle();
    assert.deepEqual([...map.keys()], ['replay'], what);
    assert.equal(map.get('replay').track, 'Loaded', what);
    T.close();
    await settle();
    assert.equal(map.size, 0, what);
  }
});

test('drive round 146: boot settles the tab\'s key before the kept run is read; every read, write and removal of the kept run uses it', () => {
  const b = body('boot');
  const claim = b.indexOf('if (S.game.replay) tabRunKey = claimTab(S.game.replay.carModel);');
  assert.ok(claim > 0 && claim < b.indexOf('restoreReplay()'), 'claimed first, on a visit that opened on a link too');
  assert.match(src, /\nlet tabRunKey = Promise\.resolve\(store\.REPLAY_KEY\);/);
  assert.match(src, /\nconst TAB_ID_KEY = 'acr-setup-studio-tab';/);
  assert.doesNotMatch(src, /store\.(?:get|put|remove)\('replay'\)/, 'no read, write or removal of the one key left');
  assert.match(body('forgetKeptReplay'), /tabRunKey\.then\(key => store\.remove\(key\)\)/);
  for (const name of ['closeReplay', 'openRunBytes']) assert.match(body(name), /forgetKeptReplay\(\);/, name);
  assert.match(body('restoreReplay'), /const key = await tabRunKey;/);
  // no new text: the tab's own key adds nothing to the page
  assert.doesNotMatch(body('claimTab') + body('holdLock') + body('removeLeft') + body('copyKept'), /\btr\(/);
});

// ------------------------------------------------------------------ drive round 147: the G chart's scale set by hand

/**
 * Drive round 147: the G chart's hand scale run on stand-ins, with the page's own ggState, ggEdge, setGGHand, showGGAuto,
 * ggWheelTurn, ggAuto and clearGG and the real rules of telemetry.js. `drawn`: each drawGG, with the edge in force and the two
 * layers' flags at that moment. A wheel event: its default and its way up counted.
 */
async function handPage() {
  const T = await import('../js/setups/telemetry.js');
  const els = { replayggbox: { hidden: false }, ggauto: { id: 'ggauto', hidden: true, blurs: 0 } };
  const document = { activeElement: null, getElementById: id => els[id] ?? null };
  els.ggauto.blur = () => { els.ggauto.blurs++; if (document.activeElement === els.ggauto) document.activeElement = null; };
  const RP = { gg: null }, S = { replay: null }, drawn = [];
  const names = ['document', 'RP', 'S', 'ggStagePoints', 'ggScale', 'ggWheel', 'ggHandScale', 'drawGG'];
  const code = `${constSrc('GG_AUTO_QUIET_MS')}${body('ggState')}\n${body('ggEdge')}\n${body('setGGHand')}\n${body('showGGAuto')}\n`
    + `${body('ggWheelTurn')}\n${body('ggAuto')}\n${body('clearGG')}\n`
    + 'return { ggState, ggEdge, setGGHand, showGGAuto, ggWheelTurn, ggAuto, clearGG };';
  const api = pageFunction(...names, code)(document, RP, S, T.ggStagePoints, T.ggScale, T.ggWheel, T.ggHandScale,
    () => { const gg = RP.gg; drawn.push(gg && { edge: api.ggEdge(gg), stale: gg.stale, cloudStale: gg.cloudStale }); });
  // a run whose points are all 1.2 g to the left: its own scale 1.5
  const run = (g = 1.2) => {
    const n = 100, accG = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) accG[i * 3] = g;
    return { n, t: Float64Array.from({ length: n }, (_, i) => i * 0.05), accG };
  };
  const wheel = (deltaY, deltaMode = 0, more = {}) => ({ deltaY, deltaMode, prevented: 0, stopped: 0, target: { id: 'replaygg' },
    preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; }, ...more });
  return { ...api, els, document, RP, S, drawn, run, wheel };
}

test('drive round 147: the button Auto in the G chart\'s box, over the canvas\'s top left corner, with its text, title and label, hidden at first', () => {
  const l = shown(body('layout'));
  const gg = l.slice(l.indexOf("id: 'replayggbox'"), l.indexOf("id: 'slidetab'"));
  assert.match(gg, /h\('div', \{ class: 'ggplot' \},\s*h\('canvas', \{ class: 'replaygg', id: 'replaygg', role: 'img',\s*'aria-label': 'G-G chart of the stage played so far' \}\),\s*h\('button', \{ type: 'button', class: 'ggauto', id: 'ggauto', hidden: true, title: 'Use the scale that fits this run',\s*'aria-label': 'Use the scale that fits this run', onclick: ggAuto \}, 'Auto'\)\)/);
  assert.ok(gg.indexOf("id: 'ggauto'") > gg.indexOf("id: 'replaygg'") && gg.indexOf("id: 'ggauto'") < gg.indexOf("id: 'gg-help'"), 'after the canvas, before the help');
  for (const text of ['Auto', 'Use the scale that fits this run']) assert.ok(srcShown.includes(`'${text}'`), text);
  // the box the button is placed in: the canvas's own size; the button in its top left corner, over the canvas, in the look of
  // the boxes' other small buttons, a visible keyboard focus, hidden by [hidden]
  assert.match(css, /\.ggplot\{position:relative\}/);
  assert.match(css, /\.ggauto\{position:absolute;left:1px;top:1px;[^}]*color:var\(--muted-text\);background:var\(--surface\);border:1px solid var\(--line\);border-radius:2px;[^}]*cursor:pointer\}/);
  assert.match(css, /\.ggauto:hover\{color:var\(--accent-text\);border-color:var\(--accent-edge\)\}/);
  assert.match(css, /\.ggauto:focus-visible\{outline:2px solid var\(--accent\);outline-offset:1px\}/);
  assert.match(css, /\.ggauto\[hidden\]\{display:none\}/);
  // in both sizes clear of the vertical axis and its numbers (the middle of the canvas, 75 px in on the small one) and of the
  // ◂ strip (outside the canvas's box): 14 px high, its text at 10 px, in the corner the ring leaves free
  const rule = css.match(/\.ggauto\{([^}]*)\}/)[1];
  assert.match(rule, /box-sizing:border-box;height:14px;padding:0 3px;font:10px\/12px /);
  assert.match(rule, /white-space:nowrap/);
});

test('drive round 147: the G chart\'s help has the wheel and Auto, a paragraph after the double-click\'s; the four texts in Spanish and Japanese', () => {
  const lines = boxHelpLines('gg-help', "id: 'slidetab'");
  assert.equal(lines.indexOf('Turn the mouse wheel over the G chart to change its scale in steps of 0.5 g. Auto goes back to the scale that fits the run.'),
    lines.indexOf('Double-click the G chart to clear the part you have played.') + 1);
  assert.ok(body('layout').includes("h('p', {}, sentences(tr('Turn the mouse wheel over the G chart to change its scale in steps of 0.5 g.'),\n"
    + "                    tr('Auto goes back to the scale that fits the run.')))"));
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8'));
  const ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  for (const [key, esText, jaText] of [
    ['Auto', 'Auto', '自動'],
    ['Use the scale that fits this run', 'Usar la escala que se ajusta a esta pasada', 'この走行に合うスケールを使う'],
    ['Turn the mouse wheel over the G chart to change its scale in steps of 0.5 g.', 'Gira la rueda del ratón sobre el gráfico G para cambiar su escala en pasos de 0,5 g.',
      'Gチャートの上でマウスホイールを回すと、スケールを0.5 g刻みで変更できます。'],
    ['Auto goes back to the scale that fits the run.', 'Auto vuelve a la escala que se ajusta a la pasada.', '「自動」を押すと、走行に合うスケールに戻ります。'],
  ]) {
    assert.equal(es[key], esText, key);
    assert.equal(ja[key], jaText, key);
  }
});

test('drive round 147: the wheel over the canvas changes the scale by 0.5 g a notch from the scale shown, the page never scrolls', async () => {
  const p = await handPage();
  // no run: the wheel is the page's
  let e = p.wheel(100);
  p.ggWheelTurn(e);
  assert.deepEqual([e.prevented, e.stopped], [0, 0], 'no run');
  const cols = p.run();
  p.S.replay = { cols };
  // the box collapsed: the page's too
  p.els.replayggbox.hidden = true;
  p.ggWheelTurn(e = p.wheel(100));
  assert.deepEqual([e.prevented, p.RP.gg?.hand ?? null], [0, null], 'the box collapsed');
  p.els.replayggbox.hidden = false;
  // the first notch out starts from the run's own scale (1.5)
  p.ggWheelTurn(e = p.wheel(100));
  assert.deepEqual([e.prevented, e.stopped], [1, 1]);
  assert.equal(p.RP.gg.edge, 1.5, 'the state keeps the run\'s own scale');
  assert.equal(p.RP.gg.hand, 2);
  assert.equal(p.ggEdge(p.RP.gg), 2);
  assert.equal(p.els.ggauto.hidden, false, 'Auto shows');
  // drawn at once with both layers drawn again
  assert.deepEqual(p.drawn.at(-1), { edge: 2, stale: true, cloudStale: true });
  // half a notch: no step, but the page does not scroll either
  const before = p.drawn.length;
  p.ggWheelTurn(e = p.wheel(-1.5, 1));
  assert.deepEqual([e.prevented, p.ggEdge(p.RP.gg), p.drawn.length], [1, 2, before], 'half a notch');
  p.ggWheelTurn(e = p.wheel(-1.5, 1));
  assert.deepEqual([e.prevented, p.ggEdge(p.RP.gg)], [1, 1.5], 'the second half: a step in');
  // a big turn: one step; down to 0.5 and no further, the page still not scrolled
  for (let k = 0; k < 5; k++) p.ggWheelTurn(e = p.wheel(-2000));
  assert.deepEqual([e.prevented, p.ggEdge(p.RP.gg)], [1, 0.5], 'held at 0.5');
  for (let k = 0; k < 12; k++) p.ggWheelTurn(e = p.wheel(300));
  assert.deepEqual([e.prevented, p.ggEdge(p.RP.gg)], [1, 4], 'held at 4');
  // a step that changes nothing draws nothing
  const at4 = p.drawn.length;
  p.ggWheelTurn(p.wheel(300));
  assert.equal(p.drawn.length, at4);
  // the marks are not cleared by a change of scale
  p.RP.gg.seen.fill(1);
  p.ggWheelTurn(p.wheel(-100));
  assert.ok(p.RP.gg.seen.every(v => v === 1));
  // at the run's own largest scale, a notch out changes nothing: no hand scale, Auto stays hidden
  const q = await handPage();
  q.S.replay = { cols: q.run(9) };
  q.ggWheelTurn(e = q.wheel(100));
  assert.deepEqual([e.prevented, q.RP.gg.edge, q.RP.gg.hand, q.els.ggauto.hidden], [1, 4, null, true]);
  // the listener: on the canvas (and on Auto, which lies over it), not passive, so its default can be kept; the bar, the row of
  // the numbers and the help are not the canvas
  const l = body('layout');
  assert.ok(l.includes("$('#replaygg').addEventListener('wheel', ggWheelTurn, { passive: false });"));
  assert.ok(l.includes("$('#ggauto').addEventListener('wheel', ggWheelTurn, { passive: false });"));
  assert.equal([...src.matchAll(/addEventListener\('wheel', ggWheelTurn/g)].length, 2);
  const w = body('ggWheelTurn');
  assert.ok(w.indexOf('e.preventDefault()') < w.indexOf('ggWheel('), 'the default kept before the notches are counted');
  assert.match(w, /ggWheel\(gg\.wheelRest, e\.deltaY, e\.deltaMode\)/);
  assert.match(w, /ggHandScale\(ggEdge\(gg\), steps\)/);
});

test('drive round 147: Auto ends the hand scale, the chart back to the run\'s own, the button hidden and not left with the focus; its double-click clears nothing', async () => {
  const p = await handPage();
  p.S.replay = { cols: p.run() };
  p.ggWheelTurn(p.wheel(-100));
  assert.equal(p.ggEdge(p.RP.gg), 1);
  p.RP.gg.seen.fill(1);
  p.document.activeElement = p.els.ggauto;
  p.ggAuto({ timeStamp: 5000 });
  assert.deepEqual([p.RP.gg.hand, p.ggEdge(p.RP.gg), p.els.ggauto.hidden], [null, 1.5, true]);
  assert.deepEqual(p.drawn.at(-1), { edge: 1.5, stale: true, cloudStale: true }, 'drawn at once, both layers again');
  assert.equal(p.document.activeElement, null, 'the focus is not left on a hidden button');
  assert.ok(p.RP.gg.seen.every(v => v === 1), 'the marks stay');
  // the second click of a double-click on Auto lands on the canvas once the button is hidden: the played part stays
  p.clearGG({ type: 'dblclick', timeStamp: 5000 + 400 });
  assert.ok(p.RP.gg.seen.every(v => v === 1), 'not cleared');
  // a double-click on the canvas later clears as ever; so does a call without an event
  p.clearGG({ type: 'dblclick', timeStamp: 5000 + 2000 });
  assert.ok(p.RP.gg.seen.every(v => v === 0), 'cleared');
  p.RP.gg.seen.fill(1);
  p.clearGG();
  assert.ok(p.RP.gg.seen.every(v => v === 0));
  // the double-click on the canvas still calls clearGG; Auto's is its own button, not the canvas, and moves no time
  assert.ok(body('layout').includes("$('#replaygg').addEventListener('dblclick', clearGG);"));
  assert.doesNotMatch(body('ggAuto') + body('setGGHand') + body('showGGAuto'), /\.time\b|clearGG|seen/);
  // the button's focus goes as the page's fields' does: blurred
  assert.match(body('showGGAuto'), /if \(!on && document\.activeElement === btn\) btn\.blur\(\);/);
});

test('drive round 147: the hand scale lives in the chart\'s state of the loaded run only: a new run, Close and a reload start with the run\'s own', async () => {
  const p = await handPage();
  p.S.replay = { cols: p.run() };
  p.ggWheelTurn(p.wheel(100));
  assert.equal(p.RP.gg.hand, 2);
  // the same run: the same state, the hand scale held (playing, paused, seeking, collapsed, big or small: ggState hands it back)
  assert.equal(p.ggState(p.S.replay.cols).hand, 2);
  // another run: a new state, with no hand scale
  const other = p.run(0.3);
  p.S.replay = { cols: other };
  const st = p.ggState(other);
  assert.deepEqual([st.edge, st.hand, st.wheelRest], [1, null, 0]);
  assert.match(body('ggState'), /hand: null, wheelRest: 0/);
  // useReplay (a run from the app, from a file, and the kept run after a reload) and closeReplay drop the state and hide Auto
  for (const name of ['useReplay', 'closeReplay']) {
    const b = body(name);
    assert.ok(b.indexOf('RP.gg = null;') >= 0 && b.indexOf('showGGAuto();') > b.indexOf('RP.gg = null;'), name);
  }
  p.RP.gg.hand = 3;
  p.showGGAuto();
  assert.equal(p.els.ggauto.hidden, false);
  p.RP.gg = null;
  p.showGGAuto();
  assert.equal(p.els.ggauto.hidden, true, 'no run: hidden');
  // nothing of it goes to the browser's storage or to other tabs; the kept run has no field for it; no tracking event
  const code = body('ggWheelTurn') + body('ggAuto') + body('setGGHand') + body('showGGAuto') + body('ggEdge');
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|store\.|BroadcastChannel|postMessage|trackEvent/);
  assert.doesNotMatch(body('keepReplay') + body('restoreReplay'), /hand|wheelRest/);
  // every reader of the edge reads the edge in force
  assert.equal([...src.matchAll(/\bgg\.edge\b/g)].length, 1, 'only ggEdge reads the run\'s own scale');
  assert.match(body('ggEdge'), /return gg\.hand \?\? gg\.edge;/);
  assert.match(body('drawGG'), /const pts = gg\.pts, edge = ggEdge\(gg\);/);
  assert.match(body('markGG'), /ggXY\(gg\.pts\.lat\[p\], gg\.pts\.long\[p\], gg\.W, gg\.H, ggEdge\(gg\)\)/);
  assert.match(TIP_SECTION(), /ggPlace\(x, y, gg\.W, gg\.H, ggEdge\(gg\)\)/);
  // the sideways chart has no hand scale
  assert.doesNotMatch(body('slideState') + body('drawSlide'), /hand/);
});

test('drive round 147: the rule lives in telemetry.js, exported, read by the page; the README says it', () => {
  for (const f of ['ggWheel', 'ggHandScale']) {
    assert.match(tele, new RegExp(String.raw`\nexport function ${f}\(`), f);
    assert.ok(new RegExp(String.raw`import \{[^}]*\b${f}\b[^}]*\} from '\./telemetry\.js'`).test(src), f);
  }
  assert.match(tele, /\nexport const GG_SCALE_MIN = 0\.5;/);
  assert.match(tele, /\nexport const GG_SCALE_MAX = 4;/);
  assert.match(tele, /\nexport const GG_SCALE_STEP = 0\.5;/);
  assert.match(tele, /MAP_PIXEL_BOOST/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('Turn the mouse wheel over the G chart to change its scale in steps of 0.5 g, from 0.5 to 4 g; **Auto** in its top left corner goes back to the scale that fits the run. The scale set by hand is not kept: each run loaded starts with its own.'));
});

// ------------------------------------------------------------------ drive round 154 (B, C): the marks' checkboxes; tooltips

/** Drive round 154: the three keys' declarations, for the harnesses below. */
const MARK_KEYS = () => ['STOPS_KEY', 'AIR_KEY', 'BOTTOM_KEY', 'HITS_KEY'].map(n => src.match(new RegExp(`\\nconst ${n} = [^\\n]*\\n`))?.[0] ?? '').join('');

test('drive round 154 (B): the three keys, and shownMarkKinds: Stops, air only when kept \'shown\', Bottoming out and Body hits unless kept \'hidden\'', () => {
  for (const k of ["STOPS_KEY = 'acr-setup-studio-marks-stops'", "BOTTOM_KEY = 'acr-setup-studio-marks-bottom'", "HITS_KEY = 'acr-setup-studio-marks-hits'"]) assert.ok(src.includes(`const ${k};`), k);
  const kinds = kept => pageFunction('localStorage', `${MARK_KEYS()}${body('shownMarkKinds')}\nreturn shownMarkKinds();`)({ getItem: k => kept[k] ?? null });
  assert.deepEqual(kinds({}), ['end', 'hit'], 'at first');
  // drive round 157 (C): Stops gives 'bump' alone, Air 'air' alone
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-stops': 'shown', 'acr-setup-studio-marks-air': 'shown' }), ['air', 'bump', 'end', 'hit']);
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-stops': 'yes', 'acr-setup-studio-marks-air': 'yes', 'acr-setup-studio-marks-bottom': 'hidden' }), ['hit']);
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-stops': 'shown', 'acr-setup-studio-marks-air': 'shown', 'acr-setup-studio-marks-bottom': 'hidden', 'acr-setup-studio-marks-hits': 'hidden' }), ['air', 'bump']);
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-bottom': 'x', 'acr-setup-studio-marks-hits': 'shown' }), ['end', 'hit']);
});

test('the hit arrow: drawMoment hands the view the newest hit with a direction at the time shown, only while Body hits is ticked', () => {
  const lines = body('drawMoment').match(/\n {2}const knock = [^\n]*\n(?: {2}\/\/[^\n]*\n)? {2}const hit = [^\n]*\n {4}text: [^\n]*\n/)?.[0];
  assert.ok(lines, 'the lines');
  assert.match(body('drawMoment'), /view\.set\(\{ [^\n]*\bhit, /);
  let kn = false;
  const document = { getElementById: id => (id === 'units' ? { checked: kn } : null) };
  const hitAt = (kinds, R) => pageFunction('shownMarkKinds', 'arrowHitAt', 'hitForceText', 'document', 'R', `${lines}\nreturn hit;`)(() => kinds, arrowHitAt, hitForceText, document, R);
  const hit = { from: 10, to: 10.04, speedChange: 2, meanForce: 57500, direction: { unit: [0, -1, 0], angle: 0, up: 90 } };
  const R = { hits: [hit], time: 10.1 };
  // its number, the hit's force spread evenly over its time, in the kN checkbox's units
  assert.deepEqual(hitAt(['end', 'hit'], R), { from: [0, -1, 0], kmh: 7.2, text: '5860 kg' });
  kn = true;
  assert.deepEqual(hitAt(['end', 'hit'], R), { from: [0, -1, 0], kmh: 7.2, text: '57.5 kN' });
  // a change of the checkbox draws the moment again at once, also while paused
  assert.match(src, /id: 'units', onchange: \(\) => \{ drawReadout\(\.\.\.lastReadout\); RP\.dirty = true; \}/);
  assert.equal(hitAt(['end'], R), null, 'Body hits unticked');
  assert.equal(hitAt(['end', 'hit'], { ...R, time: 10.31 }), null, 'after 0.3 s');
  assert.equal(hitAt(['end', 'hit'], { ...R, time: 9.9 }), null, 'before it');
  assert.match(src, /import \{ arrowHitAt, bodyHits, hitForceText \} from '\.\/hits\.js';/);
});

test('drive round 154 (B): rebuildReplay hands runMarks the replay\'s travel, the axles, the body hits (worked out once per run) and the setup\'s rods, and makes the states of the shown kinds', () => {
  const axle = (bump, bumpFull) => ({ stopTravels: () => ({ bump, bumpFull, bumpEnd: 0.09, droop: -0.05, droopEnd: -0.07 }) });
  const S = { axles: { front: axle(0.05, 0.07), rear: axle(0.06, null) }, game: {}, current: { values: {} } };
  const hits = [{ kind: 'hit', wheel: -1, from: 0.5, to: 0.6, peak: 9000 }];
  const merged = [{ kind: 'bump', wheel: 0, from: 0.2, to: 0.3 }, hits[0], { kind: 'end', wheel: 1, from: 0.55, to: 0.7 }, { kind: 'air', wheel: 2, from: 0.9, to: 1 }];
  const calls = { marks: [], hit: 0, states: [] };
  const fns = {
    replayGiven: () => ({ setup: { front: { rod: 0.001 }, rear: { rod: -0.002 } } }), buildReplay: () => ({ travel: 'replay travel' }),
    // the merging moved to telemetry.js runMarks (tested in telemetry.test.js), so the analysis' events use it too
    runMarks: (...a) => { calls.marks.push(a); return merged; },
    // hits.js bodyHits: the rule by what the run holds (tested in hits.test.js)
    bodyHits: cols => { calls.hit++; assert.equal(cols, R.cols); return hits; },
    checkSetup: () => 'check', wheelStates: (...a) => { calls.states.push(a); return 'states'; }, replayKey: () => 'key',
  };
  const kept = {};
  const rebuild = R => pageFunction('S', 'RP', 'localStorage', 'R0', ...Object.keys(fns), `${MARK_KEYS()}${body('shownMarkKinds')}\n${body('rebuildReplay')}\nS.replay = R0; rebuildReplay();`)(
    S, {}, { getItem: k => kept[k] ?? null }, R, ...Object.values(fns));
  let R = { cols: { n: 2, t: [0, 1] }, hits: null };
  rebuild(R);
  // the setup's steering rods (its toe) move the stops' places, as on the standing bar
  assert.deepEqual(calls.marks, [[R.cols, 'replay travel', S.axles, hits, { front: 0.001, rear: -0.002 }]]);
  assert.equal(calls.marks[0][2], S.axles);
  assert.equal(R.hits, hits);
  assert.equal(R.marks, merged);
  assert.deepEqual(calls.states, [[R.cols, R.marks, ['end', 'hit']]], 'the kinds shown at first');
  assert.equal(R.states, 'states');
  // another setup on the same run: the hits are not worked out again; the checkboxes' kinds as kept
  kept['acr-setup-studio-marks-stops'] = 'shown';
  kept['acr-setup-studio-marks-air'] = 'shown'; // drive round 157 (C): the two boxes
  rebuild(R);
  assert.equal(calls.hit, 1, 'once per run');
  assert.equal(calls.marks[1][3], hits);
  assert.deepEqual(calls.states[1][2], ['air', 'bump', 'end', 'hit']);
  // a new run starts without them
  assert.match(body('useReplay'), /S\.replay = \{ cols, run, setup, replay: null, marks: \[\], hits: null, /);
  R = { cols: { n: 2, t: [0, 1] }, hits: null };
  rebuild(R);
  assert.equal(calls.hit, 2);
  // all built before any is set, as before
  const b = body('rebuildReplay');
  assert.ok(b.indexOf('wheelStates(') < b.indexOf('R.replay ='), 'built before any is set');
  assert.match(src, new RegExp(String.raw`import \{[^}]*\brunMarks\b[^}]*\} from '\./telemetry\.js'`));
  assert.match(src, /import \{[^}]*\bbodyHits\b[^}]*\} from '\.\/hits\.js'/);
});

/** Drive round 154: drawTimeline called on a recording canvas, 1000 x 40 px, a run of 10 s, the time now at 5 s, with this
 *  storage and these marks: -> its fillRect calls as [fillStyle (the variable's name), x, y, w, h], in order. */
function timelineRects(kept, marks, zoom = null) {
  const rects = [], W = 1000, H = 40;
  const ctx = { fillStyle: '', globalAlpha: 1, setTransform() {}, clearRect() {}, fillRect: (...a) => rects.push([ctx.fillStyle, ...a]) };
  const c = { clientWidth: W, clientHeight: H, width: W, height: H, getContext: () => ctx };
  const n = 11, cols = { n, t: Float64Array.from({ length: n }, (_, i) => i) };
  const R = { replay: {}, cols, marks, time: 5 };
  const RP = { zoom, peaks: { cols, lo: 0, hi: 1 }, trace: { cols, n: W, from: zoom ? zoom.from : 0, to: zoom ? zoom.to : 10, peak: new Float32Array(W) } };
  const document = { getElementById: id => (id === 'replaytl' ? c : id === 'mapslides' ? { checked: false } : null) };
  // drive round 156: the marks' sizes from telemetry.js
  pageFunction('S', 'RP', 'document', 'window', 'getComputedStyle', 'localStorage', 'tracePeaks', 'traceColumns', 'slides', 'slideBlock',
    'END_MARK_MIN_W', 'HIT_MARK_H', 'HIT_MARK_MIN_W',
    `${MARK_KEYS()}${body('shownMarkKinds')}\n${body('drawTimeline')}\ndrawTimeline();`)(
    { replay: R }, RP, document, { devicePixelRatio: 1 }, () => ({ getPropertyValue: k => k }), { getItem: k => kept[k] ?? null },
    () => {}, () => {}, () => [], () => null, T.END_MARK_MIN_W, T.HIT_MARK_H, T.HIT_MARK_MIN_W);
  return rects;
}

/** Drive round 154: two lists of fillRect calls alike: the same colours in order, the numbers within 1e-6. */
function nearRects(got, want) {
  assert.deepEqual(got.map(r => r[0]), want.map(r => r[0]));
  got.forEach((r, k) => { for (let j = 1; j < 5; j++) assert.ok(Math.abs(r[j] - want[k][j]) < 1e-6, `${k}: ${r} is not ${want[k]}`); });
}

test('drive round 154 (B): the timeline draws only the shown kinds: air and bump as before, no travel left in the bottom row after them, the body hits in a row of their own just above it, at least 3 px wide', () => {
  const marks = [
    { kind: 'air', wheel: 0, from: 1, to: 2 },
    { kind: 'bump', wheel: 1, from: 3, to: 4 },
    { kind: 'end', wheel: 1, from: 3.5, to: 3.501 },
    { kind: 'hit', wheel: -1, from: 6, to: 6.001, peak: 9000 },
    { kind: 'end', wheel: 2, from: 7, to: 8 },
  ];
  // (drive round 157 (C): Stops and Air both ticked)
  const all = timelineRects({ 'acr-setup-studio-marks-stops': 'shown', 'acr-setup-studio-marks-air': 'shown' }, marks);
  const lastGrey = all.findLastIndex(r => r[0] === '--muted');
  assert.ok(lastGrey > 0);
  nearRects(all.slice(lastGrey + 1), [
    ['--accent', 100, 0, 100, 5],
    ['--warn', 300, 35, 100, 5],
    ['--travelend', 350, 35, 3, 5],
    ['--travelend', 700, 35, 100, 5],
    // drive round 156: the hit 12 px high, at least 4 px wide, its bottom where it was, in an edge of the background
    ['--bg', 599, 21, 6, 14],
    ['--gforce', 600, 22, 4, 12],
    ['--fg-strong', 499, 0, 2, 40],
  ]);
  // at first (nothing kept): bottoming out and the hits only
  nearRects(timelineRects({}, marks).filter(r => r[0] !== '--muted'),
    [['--travelend', 350, 35, 3, 5], ['--travelend', 700, 35, 100, 5], ['--bg', 599, 21, 6, 14], ['--gforce', 600, 22, 4, 12],
      ['--fg-strong', 499, 0, 2, 40]]);
  const none = { 'acr-setup-studio-marks-bottom': 'hidden', 'acr-setup-studio-marks-hits': 'hidden' };
  nearRects(timelineRects(none, marks).filter(r => r[0] !== '--muted'), [['--fg-strong', 499, 0, 2, 40]]);
  nearRects(timelineRects({ ...none, 'acr-setup-studio-marks-stops': 'shown', 'acr-setup-studio-marks-air': 'shown' }, marks).filter(r => r[0] !== '--muted'),
    [['--accent', 100, 0, 100, 5], ['--warn', 300, 35, 100, 5], ['--fg-strong', 499, 0, 2, 40]]);
  // zoomed in: the rows over the strip
  const zoomed = timelineRects({ 'acr-setup-studio-marks-stops': 'shown', 'acr-setup-studio-marks-air': 'shown' }, marks, { from: 0, to: 10 });
  assert.deepEqual(zoomed.filter(r => ['--warn', '--travelend', '--bg', '--gforce'].includes(r[0])).map(r => [r[0], r[2]]),
    [['--warn', 33], ['--travelend', 33], ['--travelend', 33], ['--bg', 19], ['--gforce', 20]]);
  assert.match(body('drawTimeline'), /H - 6 - HIT_MARK_H - strip/);
});

test('drive round 156 (A): the yellow marks 12 px high at H - 18 - strip, at least 4 px wide, all their edges in --bg painted before them; the sizes are telemetry.js\'s constants', () => {
  const marks = [
    { kind: 'end', wheel: 1, from: 3.5, to: 3.501 },
    { kind: 'hit', wheel: -1, from: 6, to: 6.001, peak: 9000 },
    { kind: 'hit', wheel: -1, from: 6.03, to: 6.2, peak: 9000 },
  ];
  const all = timelineRects({}, marks).filter(r => r[0] !== '--muted');
  nearRects(all, [
    ['--travelend', 350, 35, T.END_MARK_MIN_W, 5],
    ['--bg', 599, 21, 6, 14], ['--bg', 602, 21, 19, 14],
    ['--gforce', 600, 22, 4, 12], ['--gforce', 603, 22, 17, 12],
    ['--fg-strong', 499, 0, 2, 40],
  ]);
  // the edge's bottom (H - 5 - strip) meets the bottom row, it does not cover it
  const edge = all.find(r => r[0] === '--bg');
  assert.equal(edge[2] + edge[4], 40 - 5);
  // the grey shape before, the line of the time now after
  const every = timelineRects({}, marks);
  assert.ok(every.findLastIndex(r => r[0] === '--muted') < every.findIndex(r => r[0] === '--bg'));
  assert.equal(every.at(-1)[0], '--fg-strong');
  // the hits not shown: no edge either
  assert.deepEqual(timelineRects({ 'acr-setup-studio-marks-hits': 'hidden' }, marks).filter(r => ['--bg', '--gforce'].includes(r[0])), []);
  const b = body('drawTimeline');
  for (const name of ['HIT_MARK_H', 'HIT_MARK_MIN_W', 'END_MARK_MIN_W']) {
    assert.match(b, new RegExp(`\\b${name}\\b`), name);
    assert.match(src, new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./telemetry\\.js'`), `${name} imported`);
  }
  assert.doesNotMatch(b, /Math\.max\(3,/, 'no 3 written out');
  assert.match(b, /'--bg'/);
});

/** Drive round 156: seekTo called as the page calls it: a timeline 500 css px wide at x 100, a run from 0 to 10 s (task 48:
 *  a record every 0.01 s at 72 km/h, 20 m/s, its distances as the load of a run keeps them), the marks given, `snap` in
 *  snapToMark's place. -> { time: the time set, calls: snap's arguments }. */
function seekRun({ clientX, zoom = null, marks = [], kinds = ['end', 'hit'], snap = T.snapToMark }) {
  const calls = [], n = 1001, cols = { n, t: Float64Array.from({ length: n }, (_, i) => i / 100), speedKmh: new Float32Array(n).fill(72) };
  const R = { replay: {}, cols, distances: T.runDistances(cols), marks, time: 0 };
  const spy = (...a) => { calls.push(a); return snap(...a); };
  const e = { clientX, currentTarget: { getBoundingClientRect: () => ({ left: 100, width: 500 }), clientWidth: 500 } };
  pageFunction('S', 'RP', 'snapToMark', 'shownMarkKinds', 'updateReplayControls', 'e', `${body('seekTo')}\nseekTo(e);`)(
    { replay: R }, { zoom }, spy, () => kinds, () => {}, e);
  return { time: R.time, calls, R };
}

test('drive round 156 (B): seekTo passes the pointer\'s time through snapToMark with R.marks, shownMarkKinds(), the seconds a pixel of the span shown and (task 48) the run\'s distances; the result held inside the run', () => {
  const marks = [{ kind: 'hit', wheel: -1, from: 6, to: 6.2, peak: 9000 }];
  // the whole run: 10 s over 500 px
  let r = seekRun({ clientX: 350, marks, snap: t => t });
  assert.equal(r.calls.length, 1);
  const [time, given, kinds, spp] = r.calls[0];
  assert.ok(Math.abs(time - 5) < 1e-9, `time ${time}`);
  assert.equal(given, r.R.marks);
  assert.deepEqual(kinds, ['end', 'hit']);
  assert.ok(Math.abs(spp - 10 / 500) < 1e-12, `seconds a pixel ${spp}`);
  // task 48: the run and its distances, kept once per run (not worked out here)
  assert.equal(r.calls[0][4], r.R.cols);
  assert.equal(r.calls[0][5], r.R.distances);
  assert.equal(r.calls[0].length, 6, 'px left at its default');
  assert.doesNotMatch(body('seekTo'), /runDistances/);
  // zoomed: 2 s over 500 px
  r = seekRun({ clientX: 350, zoom: { from: 4, to: 6 }, snap: t => t });
  assert.ok(Math.abs(r.calls[0][0] - 5) < 1e-9);
  assert.ok(Math.abs(r.calls[0][3] - 2 / 500) < 1e-12, `zoomed: ${r.calls[0][3]}`);
  // the kinds shown, as shownMarkKinds gives them
  r = seekRun({ clientX: 350, kinds: ['air', 'bump'], snap: t => t });
  assert.deepEqual(r.calls[0][2], ['air', 'bump']);
  // the time set is what snapToMark gives, held inside the run
  assert.equal(seekRun({ clientX: 350, snap: () => 7.5 }).time, 7.5);
  assert.equal(seekRun({ clientX: 350, snap: () => -3 }).time, 0);
  assert.equal(seekRun({ clientX: 350, snap: () => 42 }).time, 10);
  // with the real snapToMark: 2 px before the hit (0.04 s), task 48: 3 m before the hit's start (0.15 s at 20 m/s); 10 px
  // before, the pointer's time
  assert.ok(Math.abs(seekRun({ clientX: 100 + (6 - 0.04) * 50, marks }).time - 5.85) < 1e-9);
  assert.ok(Math.abs(seekRun({ clientX: 100 + 6.1 * 50, marks }).time - 5.85) < 1e-9, 'inside the mark: the same place');
  // a mark 1 m after the run's start: the first record, inside the run
  assert.equal(seekRun({ clientX: 100 + 0.05 * 50, marks: [{ kind: 'end', wheel: 0, from: 0.05, to: 0.1 }] }).time, 0);
  assert.ok(Math.abs(seekRun({ clientX: 100 + (6 - 0.2) * 50, marks }).time - 5.8) < 1e-9);
  // hits not shown: no snap
  assert.ok(Math.abs(seekRun({ clientX: 100 + (6 - 0.04) * 50, marks, kinds: ['end'] }).time - 5.96) < 1e-9);
  // the pointer outside the timeline: still held at the ends
  assert.equal(seekRun({ clientX: 0, snap: t => t }).time, 0);
  assert.equal(seekRun({ clientX: 900, snap: t => t }).time, 10);
  assert.match(src, /import \{[^}]*\bsnapToMark\b[^}]*\} from '\.\/telemetry\.js'/);
});

test('task 48: the load of a run keeps its distances once, for a press on a mark; the time a press sets', () => {
  const load = src.slice(src.indexOf('S.replay = { cols, run, setup'), src.indexOf('fillSlideList(cols); // the list of the slides'));
  assert.match(load, /S\.replay\.distances = runDistances\(cols\);/);
  assert.equal([...src.matchAll(/\brunDistances\(/g)].length, 1, 'only there');
  assert.match(src, /import \{[^}]*\brunDistances\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(body('seekTo'), /snapToMark\(from \+ f \* \(to - from\), R\.marks, shownMarkKinds\(\), \(to - from\) \/ width, R\.cols, R\.distances\)/);
});

test('drive round 154 (C): every checkbox of the page sits in a label with a title; the panel of values\' two have theirs', () => {
  const at = [...src.matchAll(/h\('input', \{ type: 'checkbox'/g)].map(m => m.index);
  assert.ok(at.length >= 19, `${at.length} checkboxes`);
  for (const i of at) {
    const label = src.lastIndexOf("h('label', {", i);
    assert.ok(label >= 0 && i - label < 400, `${src.slice(i, i + 60)}: in a label`);
    assert.match(src.slice(label, i), /^h\('label', \{[^}]*\btitle\b/, `${src.slice(i, i + 60)}: the label has a title`);
  }
  // the panel of values builds its two with one helper: each call hands it a title
  const parts = body('readoutParts');
  assert.match(parts, /const check = \(id, key, label, title\) => h\('label', \{ title \},/);
  const calls = [...parts.matchAll(/check\('(\w+)', '(\w+)', ([^)]*)\)/g)].map(m => [m[1], m[3].split(', ').length]);
  assert.deepEqual(calls, [['weighttrail', 2], ['weightwhole', 2]]);
  assert.ok(srcShown.includes("wholeTip: 'The weight dot\\'s places over the whole stage, faint.'"));
});

test('drive round 154 (B): the timeline\'s help and the 3D view\'s say the new marks and the checkboxes, in order', () => {
  const b = shown(body('renderReplayBar'));
  const help = b.slice(b.indexOf("id: 'replay-help'"), b.indexOf('updateReplayControls();'));
  const lines = [...help.matchAll(/h\('p', \{\}, (?:h\('span', \{ class: 'swatch (\w+)' \}\), )?'((?:[^'\\]|\\.)*)'\)/g)].map(m => [m[1] ?? '', m[2]]);
  assert.deepEqual(lines.slice(2, 7), [
    ['air', 'Along the top: a wheel is in the air.'],
    ['bump', 'Along the bottom: a wheel is on its bump stop, with the setup selected here.'],
    ['', 'The Stops and Air checkboxes turn these two on.'], // drive round 157 (C): two checkboxes
    ['end', 'Along the bottom: the bump stop of a wheel is fully pressed in, with the setup selected here. It cannot push back any harder.'],
    ['hit', 'Above the bottom row: the body of the car hits something, the ground or an obstacle. The page finds it from a push on the car that does not come through the tyres.'],
  ]);
  assert.deepEqual(lines[7], ['', 'The Bottoming out and Body hits checkboxes turn these marks off.']);
  assert.deepEqual(lines[8][0], 'slide');
  const sh = shown(body('showHelp'));
  assert.ok(sh.includes("h('p', {}, 'A track is blue where its wheel is in the air, and red where the wheel is on its bump stop. A track is pink where the bump stop of its wheel is fully pressed in. Both tracks are yellow where the body of the car hits something. The timeline marks the same places. The checkboxes under the timeline show or hide these colours.'),"));
  // the swatches take the marks' colours
  assert.match(css, /\.swatch\.end\{background:var\(--travelend\)\}/);
  assert.match(css, /\.swatch\.hit\{background:var\(--gforce\)\}/);
});

test('drive round 154 (B): --travelend in the light theme and in both dark blocks, beside --warn', () => {
  const light = css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{')));
  assert.match(light, /--warn:#9C3B2E; --travelend:#B5179E;/);
  for (const sel of [':root:not([data-theme="light"]){', ':root[data-theme="dark"]{']) {
    const block = css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
    assert.match(block, /--warn:#9C3B2E; --travelend:#F15BD3;/, sel);
  }
});

test('drive round 154: the README says the new marks, the three checkboxes with their first state, and the 3D view\'s tooltips', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  // drive round 156 (C2): one sentence about the bump stop (was "... fully pressed in. It cannot push back any harder.")
  for (const text of ['the bump stop of a wheel is fully pressed in and cannot push back any harder', 'the body of the car hits something, the ground or an obstacle',
    'a push on the car that does not come through the tyres', 'a yellow arrow pointing into the car shows the direction of the push',
    'The arrow is shown for a hit with one clear direction, in a run that holds the tyres\' forces', '**Stops**', '**Air**', '**Bottoming out**', '**Body hits**', 'tooltip']) { // drive round 157 (C): Stops and Air
    assert.ok(readme.includes(text), text);
  }
  assert.ok(!readme.includes('It cannot push back any harder'), 'no "It" that reads as the timeline');
});

test('drive round 156: the README says the snapping to a mark in the replay\'s part', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const replay = readme.slice(readme.indexOf('- **Replay a run**'), readme.indexOf('**Save…**'));
  // task 48: 3 m before the mark, no longer its start
  assert.ok(replay.includes('A click or a drag on the timeline within 5 px of a mark where a bump stop is fully pressed in or of a body hit goes to where the car was 3 m before that mark, along the path it drove (at most 3 s back, and not back across a gap in the recording)'));
  assert.ok(!replay.includes('goes to the start of that mark'));
  // drive round 157 (C): two checkboxes
  assert.ok(replay.includes('not to the marks of **Stops** or **Air**, nor to marks that are hidden'));
});

// ------------------------------------------------------------------ drive round 157: the road twice as long; a click on a track jumps there

test('drive round 157 (A): the road is asked for 8 m behind and 8 m ahead, beside GROUND_BESIDE_M; ground()\'s defaults stay 4', () => {
  const decl = src.match(/\nconst GROUND_BESIDE_M = 0\.75;\n(?:\/\/[^\n]*\n)*const GROUND_BEHIND_M = 8, GROUND_AHEAD_M = 8;\n/);
  assert.ok(decl, 'declared right after GROUND_BESIDE_M');
  const values = new Function(`${decl[0]}\nreturn [GROUND_BEHIND_M, GROUND_AHEAD_M];`)();
  assert.deepEqual(values, [8, 8]);
  const d = body('drawMoment');
  assert.equal(d.split('ground(').length, 2, 'the road is asked for once');
  assert.match(d, /ground\(R\.cols, mo\.index, \{ behind: GROUND_BEHIND_M, ahead: GROUND_AHEAD_M, states: R\.states, beside: GROUND_BESIDE_M \}\)/);
  assert.match(tele, /export function ground\(cols, i, \{ behind = 4, ahead = 4, /);
});

/** viewPointerMove and viewPointerLeave on stand-ins: a run or none, the boxes and the map under the pointer or not. */
function viewPointerPage({ replay = {}, inBox = false, inMap = false } = {}) {
  const S = { replay }, RP = { dirty: false, viewPointer: null };
  const page = pageFunction('S', 'RP', 'overViewBox', 'pointInMap', `${body('viewPointerMove')}\n${body('viewPointerLeave')}\nreturn { viewPointerMove, viewPointerLeave };`)(
    S, RP, () => inBox, () => inMap);
  const ev = (extra = {}) => ({ clientX: 120, clientY: 80, buttons: 0, target: { id: 'view' }, ...extra });
  return { ...page, S, RP, ev };
}

test('drive round 157: the pointer over the view is kept in a replay; not over a box, over the map, with a button held, off the canvas, or without a run', () => {
  const p = viewPointerPage();
  p.viewPointerMove(p.ev());
  assert.deepEqual(p.RP.viewPointer, { x: 120, y: 80 });
  assert.equal(p.RP.dirty, true, 'drawn again');
  p.RP.dirty = false;
  p.viewPointerMove(p.ev());
  assert.equal(p.RP.dirty, false, 'the same place: nothing to draw');
  p.viewPointerMove(p.ev({ clientX: 121 }));
  assert.deepEqual([p.RP.viewPointer, p.RP.dirty], [{ x: 121, y: 80 }, true]);
  // dropped by each of these
  for (const [what, page, e] of [
    ['a button held', viewPointerPage(), { buttons: 1 }],
    ['the right button held', viewPointerPage(), { buttons: 2 }],
    ['off the canvas', viewPointerPage(), { target: { id: 'replaymap' } }],
    ['over a box', viewPointerPage({ inBox: true }), {}],
    ['over the map', viewPointerPage({ inMap: true }), {}],
    ['without a run', viewPointerPage({ replay: null }), {}],
  ]) {
    page.RP.viewPointer = { x: 1, y: 2 };
    page.viewPointerMove(page.ev(e));
    assert.equal(page.RP.viewPointer, null, what);
    assert.equal(page.RP.dirty, true, `${what}: drawn again`);
  }
  // the pointer leaves the stage
  p.RP.dirty = false;
  p.viewPointerLeave();
  assert.deepEqual([p.RP.viewPointer, p.RP.dirty], [null, true]);
  p.RP.dirty = false;
  p.viewPointerLeave();
  assert.equal(p.RP.dirty, false, 'none kept: nothing to draw');
  // the move is not stopped: the view sees it as before
  assert.doesNotMatch(body('viewPointerMove'), /stopPropagation|preventDefault/);
});

test('drive round 157: the pointer\'s listeners are on the stage, the move a capture one as the map\'s; a run closed or loaded drops the pointer and the snap point', () => {
  assert.match(src, /\n {2}\$\('\.viewstage'\)\.addEventListener\('pointermove', viewPointerMove, \{ capture: true \}\);\n/);
  assert.match(src, /\n {2}\$\('\.viewstage'\)\.addEventListener\('pointerleave', viewPointerLeave\);\n/);
  assert.match(src, /\n {2}view\.overlay = drawTrackDot;[^\n]*\n/);
  assert.match(src, /viewPointer: null, trackSnap: null/);
  for (const name of ['closeReplay', 'useReplay']) {
    assert.match(body(name), /RP\.viewPointer = null;[^\n]*\n\s*RP\.trackSnap = null;/, name);
  }
  assert.match(src, /import \{[^}]*\btrackPick\b[^}]*\} from '\.\/telemetry\.js'/);
  assert.match(src, /import \{[^}]*\brecordTime\b[^}]*\} from '\.\/telemetry\.js'/);
});

// a road as ground() gives it, and a view whose screen is its x and z (screenPoints), the canvas at (100, 50) on the page;
// a point with y 1 is one the view cannot draw
const DOT_ROAD = {
  lines: [[[0, 0, 0], [10, 0, 0], [20, 0, 0]], [[0, 0, 30], [10, 0, 30]]], cross: [], kinds: null,
  records: [Float64Array.of(100, 101, 102), Float64Array.of(200, 201)], wheels: [Uint8Array.of(2, 2, 2), Uint8Array.of(3, 3)],
};
/** viewCursor, trackSnapAt and drawTrackDot on stand-ins, with the real trackPick: the view, its road, the pointer kept. */
function trackDotPage({ road = DOT_ROAD, pointer = null, replay = {}, mapSnap = null, mapDrag = null } = {}) {
  const canvas = { style: { cursor: 'unset' }, getBoundingClientRect: () => ({ left: 100, top: 50 }) };
  const view = { canvas, scene: { ground: road }, screenPoints: pts => pts.map(p => (p[1] ? null : [p[0], p[2]])) };
  const S = { replay }, RP = { viewPointer: pointer, trackSnap: null, mapSnap, mapDrag };
  const getComputedStyle = el => { assert.equal(el, canvas); return { getPropertyValue: name => ` colour${name} ` }; };
  const page = pageFunction('view', 'S', 'RP', 'getComputedStyle', 'trackPick',
    `${body('viewCursor')}\n${body('trackSnapAt')}\n${body('drawTrackDot')}\nreturn { viewCursor, trackSnapAt, drawTrackDot };`)(view, S, RP, getComputedStyle, T.trackPick);
  const calls = [];
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (...args) => calls.push({ fn: k, args, fillStyle: t.fillStyle, strokeStyle: t.strokeStyle, lineWidth: t.lineWidth })),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ...page, view, canvas, S, RP, ctx, calls };
}

test('drive round 157: the dot: drawn in the view\'s draw at the snap point, a 4 px disc in --accent with a 1 px edge in --surface; the cursor a pointer', () => {
  const p = trackDotPage({ pointer: { x: 105, y: 53 } });
  p.drawTrackDot(p.ctx, 800, 500);
  assert.deepEqual(p.RP.trackSnap, { side: 0, x: 5, y: 0, record: 100.5 });
  const arc = p.calls.find(c => c.fn === 'arc');
  assert.deepEqual(arc.args, [5, 0, 4, 0, Math.PI * 2]);
  const fill = p.calls.find(c => c.fn === 'fill'), stroke = p.calls.find(c => c.fn === 'stroke');
  assert.equal(fill.fillStyle, 'colour--accent');
  assert.deepEqual([stroke.strokeStyle, stroke.lineWidth], ['colour--surface', 1]);
  assert.ok(p.calls.indexOf(arc) < p.calls.indexOf(fill) && p.calls.indexOf(fill) < p.calls.indexOf(stroke), 'the disc, then its edge');
  assert.equal(p.canvas.style.cursor, 'pointer');
  // the next draw works it out again: the road has moved under the pointer that stayed (a jump, or playing)
  p.view.scene = { ground: { ...DOT_ROAD, lines: [DOT_ROAD.lines[0].map(([x, y, z]) => [x, y, z + 14]), DOT_ROAD.lines[1]] } };
  p.calls.length = 0;
  p.drawTrackDot(p.ctx, 800, 500);
  assert.equal(p.RP.trackSnap, null, 'the track moved 14 px down, 11 px from the pointer; the other is 27 px away');
  assert.equal(p.calls.length, 0, 'no dot');
  assert.equal(p.canvas.style.cursor, '');
  p.RP.viewPointer = { x: 105, y: 66 };
  p.drawTrackDot(p.ctx, 800, 500);
  assert.deepEqual(p.RP.trackSnap, { side: 0, x: 5, y: 14, record: 100.5 });
  assert.deepEqual(p.calls.find(c => c.fn === 'arc').args, [5, 14, 4, 0, Math.PI * 2]);
});

test('drive round 157: no snap point and no dot with Road unticked, without a pointer, too far from a track, without a run', () => {
  for (const [what, opts] of [
    ['Road unticked', { road: null, pointer: { x: 105, y: 53 } }],
    ['no pointer', {}],
    ['11 px from the tracks', { pointer: { x: 105, y: 61 } }],
    ['a point the view cannot draw', { road: { ...DOT_ROAD, lines: [[[0, 1, 0], [10, 0, 0], [20, 1, 0]], []] }, pointer: { x: 105, y: 53 } }],
  ]) {
    const p = trackDotPage(opts);
    p.RP.trackSnap = { side: 0, x: 1, y: 1, record: 1 }; // left from before
    p.drawTrackDot(p.ctx, 800, 500);
    assert.equal(p.RP.trackSnap, null, what);
    assert.equal(p.calls.length, 0, `${what}: nothing drawn`);
    assert.equal(p.canvas.style.cursor, '', `${what}: the cursor the style sheet's`);
  }
  // without a run (press and lift): nothing, and the cursor is not touched
  const none = trackDotPage({ replay: null, pointer: { x: 105, y: 53 } });
  none.drawTrackDot(none.ctx, 800, 500);
  assert.deepEqual([none.RP.trackSnap, none.calls.length, none.canvas.style.cursor], [null, 0, 'unset']);
  assert.equal(none.trackSnapAt({ x: 105, y: 53 }), null);
});

test('drive round 157: the cursor: grabbing while the map is dragged, else pointer on either snap point, else none', () => {
  const at = opts => trackDotPage(opts).viewCursor();
  assert.equal(at({}), '');
  assert.equal(at({ mapSnap: { x: 0, y: 0, time: 1 } }), 'pointer');
  const p = trackDotPage();
  p.RP.trackSnap = { side: 1, x: 0, y: 0, record: 3 };
  assert.equal(p.viewCursor(), 'pointer');
  assert.equal(at({ mapDrag: { id: 1 } }), 'grabbing');
  assert.equal(at({ mapDrag: { id: 1 }, mapSnap: { x: 0, y: 0, time: 1 } }), 'grabbing');
  // the dot's draw sets it too: a map drag stays grabbing over a track
  const drag = trackDotPage({ pointer: { x: 105, y: 53 }, mapDrag: { id: 1 } });
  drag.drawTrackDot(drag.ctx, 800, 500);
  assert.equal(drag.canvas.style.cursor, 'grabbing');
});

test('drive round 157: trackSnapAt works from the place it is given, on the road the view draws now', () => {
  const p = trackDotPage({ pointer: { x: 999, y: 999 } });
  assert.deepEqual(p.trackSnapAt({ x: 117.5, y: 51 }), { side: 0, x: 17.5, y: 0, record: 101.75 });
  assert.deepEqual(p.trackSnapAt({ x: 104, y: 78 }), { side: 1, x: 4, y: 30, record: 200.4 });
  assert.equal(p.trackSnapAt(null), null);
  assert.equal(p.RP.trackSnap, null, 'the kept snap point is the draw\'s, not set here');
});

test('drive round 157: a click on a track sets the time its wheel was there and notes the click; playing goes on, or stays paused', () => {
  for (const [playing, dir] of [[true, 1], [true, -1], [false, 1], [false, -1]]) {
    const p = clickPage(runAt({ playing, dir }), { pick: { side: 0, x: 3, y: 4, record: 1.25 } });
    p.viewClick(p.ev({ clientX: 210, clientY: 120 }));
    assert.deepEqual(p.calls.asked, [{ x: 210, y: 120 }], 'worked out from the click\'s own place');
    assert.equal(p.S.replay.time, 1.25, 'cols.t at record 1.25');
    assert.deepEqual([p.S.replay.playing, p.S.replay.dir], [playing, dir], 'not toggled');
    assert.deepEqual(p.CLICKS.map(({ playing: pl, dir: d, time }) => ({ playing: pl, dir: d, time })), [{ playing, dir, time: 1.5 }], 'noted as before');
    assert.equal(p.RP.dirty, true);
    assert.equal(p.calls.updated, 1);
  }
  // held inside the run
  const late = clickPage(runAt(), { pick: { side: 1, x: 0, y: 0, record: 7 } });
  late.viewClick(late.ev());
  assert.equal(late.S.replay.time, 3);
  // without a snap point: play or pause as before
  const off = clickPage(runAt());
  off.viewClick(off.ev({ clientX: 5, clientY: 6 }));
  assert.deepEqual([off.S.replay.playing, off.S.replay.time, off.CLICKS.length], [true, 1.5, 1]);
  assert.deepEqual(off.calls.asked, [{ x: 5, y: 6 }]);
  // over a box drawn on the view: nothing at all, not even asked
  const boxed = clickPage(runAt(), { inBox: true, pick: { side: 0, x: 0, y: 0, record: 2 } });
  boxed.viewClick(boxed.ev());
  assert.deepEqual([boxed.S.replay.time, boxed.S.replay.playing, boxed.CLICKS.length, boxed.calls.asked.length], [1.5, false, 0, 0]);
  // the code: noted first, then the jump, which returns before togglePlay
  const b = body('viewClick');
  assert.ok(b.indexOf('CLICKS.push(') < b.indexOf('trackSnapAt('));
  assert.match(b, /R\.time = recordTime\(R\.cols, pick\.record\);\s*RP\.dirty = true;\s*updateReplayControls\(\);\s*return;/);
});

test('drive round 157: a quick double-click whose clicks were jumps puts the replay back as it was before the first one', () => {
  for (const playing of [true, false]) {
    const p = clickPage(runAt({ playing }), { pick: { side: 0, x: 0, y: 0, record: 2.5 } });
    p.clickAfter(150);
    assert.equal(p.S.replay.time, 2.5);
    p.clickAfter(0);
    p.viewDoubleGate(p.ev());
    assert.deepEqual([p.S.replay.playing, p.S.replay.dir, p.S.replay.time], [playing, 1, 1.5], `playing ${playing}`);
  }
  // a jump, then a click off the tracks that plays: the same
  let asked = 0;
  const p = clickPage(runAt(), { pick: () => (asked++ === 0 ? { side: 0, x: 0, y: 0, record: 2.5 } : null) });
  p.clickAfter(150);
  p.clickAfter(0);
  assert.deepEqual([p.S.replay.playing, p.S.replay.time], [true, 2.5], 'jumped, then playing');
  p.viewDoubleGate(p.ev());
  assert.deepEqual([p.S.replay.playing, p.S.replay.time], [false, 1.5]);
  assert.equal(body('viewDoubleGate').includes('trackSnapAt'), false, 'the gate is unchanged');
});

test('drive round 157: the 3D view\'s help says the click on a track and the dot, right after the colours of the tracks, in a replay only', () => {
  const sentence = 'Click a track to jump to that place. A dot on the track shows the place.';
  const p = viewHelpPage();
  p.showHelp(true);
  assert.ok(!p.lines().includes(sentence), 'not without a run');
  p.S.replay = {};
  p.showHelp(true);
  const lines = p.lines();
  assert.equal(lines.filter(l => l === sentence).length, 1);
  assert.ok(lines[lines.indexOf(sentence) - 1].startsWith('A track is blue where'), 'right after the colours of the tracks');
  assert.ok(body('showHelp').includes("h('p', {}, sentences(tr('Click a track to jump to that place.'), tr('A dot on the track shows the place.'))),"));
});

test('drive round 157: the translations of the two sentences', () => {
  const want = {
    'Click a track to jump to that place.': { es: 'Haz clic en una rodada para ir a ese punto.', ja: '軌跡をクリックすると、その場所へ移動します。' },
    'A dot on the track shows the place.': { es: 'Un punto en la rodada muestra el lugar.', ja: '軌跡上の点が、その場所を示します。' },
  };
  for (const lang of ['es', 'ja']) {
    const raw = readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8');
    const table = JSON.parse(raw);
    for (const [en, t] of Object.entries(want)) assert.equal(table[en], t[lang], `${lang}: ${en}`);
    assert.ok(!raw.includes('\r'), `${lang}: LF`);
  }
});

test('drive round 157: the README says the click on a track, the dot within 10 px, and that playing goes on, in the replay\'s part', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const replay = readme.slice(readme.indexOf('- **Replay a run**'), readme.indexOf('**Save…**'));
  assert.ok(replay.includes('A click on a track in the 3D view jumps to the moment its wheel was at that place, and a dot shows the place while the pointer is within 10 px of a track; playing goes on, or stays paused.'));
  assert.ok(!replay.includes('4 m'));
});

// ------------------------------------------------------------------ drive round 157 (C): Stops and Air, two checkboxes

test('drive round 157 (C): the four keys; Stops shows the red marks alone, Air the blue ones alone, each off at first', () => {
  assert.ok(src.includes("const AIR_KEY = 'acr-setup-studio-marks-air';"), 'AIR_KEY');
  assert.ok(src.includes("const STOPS_KEY = 'acr-setup-studio-marks-stops';"), 'STOPS_KEY kept');
  const kinds = kept => pageFunction('localStorage', `${MARK_KEYS()}${body('shownMarkKinds')}\nreturn shownMarkKinds();`)({ getItem: k => kept[k] ?? null });
  assert.deepEqual(kinds({}), ['end', 'hit'], 'at first neither');
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-stops': 'shown' }), ['bump', 'end', 'hit'], 'Stops alone: bump without air');
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-air': 'shown' }), ['air', 'end', 'hit'], 'Air alone: air without bump');
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-air': 'shown', 'acr-setup-studio-marks-stops': 'hidden', 'acr-setup-studio-marks-bottom': 'hidden', 'acr-setup-studio-marks-hits': 'hidden' }), ['air']);
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-stops': 'shown', 'acr-setup-studio-marks-air': 'hidden', 'acr-setup-studio-marks-bottom': 'hidden' }), ['bump', 'hit']);
  assert.deepEqual(kinds({ 'acr-setup-studio-marks-air': 'yes' }), ['end', 'hit'], 'only \'shown\' ticks Air');
  // the timeline: Stops alone draws the bump stop's mark and not the air's, Air alone the other way round
  const marks = [{ kind: 'air', wheel: 0, from: 1, to: 2 }, { kind: 'bump', wheel: 1, from: 3, to: 4 }];
  const colours = kept => timelineRects({ 'acr-setup-studio-marks-bottom': 'hidden', 'acr-setup-studio-marks-hits': 'hidden', ...kept }, marks)
    .map(r => r[0]).filter(c => c === '--accent' || c === '--warn');
  assert.deepEqual(colours({ 'acr-setup-studio-marks-stops': 'shown' }), ['--warn']);
  assert.deepEqual(colours({ 'acr-setup-studio-marks-air': 'shown' }), ['--accent']);
  assert.deepEqual(colours({}), []);
  // the key 'Stops, air' is gone from the page and from the language files
  assert.ok(!src.includes("'Stops, air'") && !src.includes('The Stops, air checkbox'));
  for (const lang of ['es', 'ja']) {
    const table = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8'));
    assert.ok(!('Stops, air' in table) && !('The Stops, air checkbox turns these two on.' in table), lang);
  }
});

test('drive round 157 (C): the translations of Stops, Air and the timeline\'s help line, and the line in the help', () => {
  // Stops: the key is also the panel of values' column head, so the checkbox has that column's Japanese (ストッパー),
  // and the help line names the checkbox with the same word
  const want = {
    Stops: { es: 'Topes', ja: 'ストッパー' },
    Air: { es: 'Aire', ja: '浮き' },
    'The Stops and Air checkboxes turn these two on.': { es: 'Las casillas Topes y Aire activan estas dos.', ja: '「ストッパー」と「浮き」のチェックボックスで、この2つを表示します。' },
  };
  for (const lang of ['es', 'ja']) {
    const table = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8'));
    for (const [en, t] of Object.entries(want)) if (lang in t) assert.equal(table[en], t[lang], `${lang}: ${en}`);
  }
  const b = body('renderReplayBar');
  assert.ok(b.includes("h('p', {}, tr('The Stops and Air checkboxes turn these two on.')),"));
  // the two boxes, Air right after Stops, each with its own colour's sentence and the shared second one
  assert.match(b, /markBox\('stopsbox', STOPS_KEY, localStorage\.getItem\(STOPS_KEY\) === 'shown', tr\('Stops'\),\s*sentences\(tr\('Red: a wheel is on its bump stop\.'\), tr\('Shown on the timeline and on the tracks of the wheels\.'\)\), 'bump'\),\s*markBox\('airbox', AIR_KEY, localStorage\.getItem\(AIR_KEY\) === 'shown', tr\('Air'\),\s*sentences\(tr\('Blue: a wheel is in the air\.'\), tr\('Shown on the timeline and on the tracks of the wheels\.'\)\), 'air'\),\s*markBox\('bottombox'/);
});

test('drive round 157 (C): the README says four checkboxes, Stops (on the bump stop) and Air (in the air), both off at first', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('Four checkboxes in the bar\'s bottom right corner, left of the ?, show or hide the marks and the same colours on the tracks: **Stops** (on the bump stop) and **Air** (in the air), both off at first, and **Bottoming out** and **Body hits**, both on at first; the choices are kept.'));
  assert.ok(!readme.includes('Stops, air') && !readme.includes('Three checkboxes'));
});

// ------------------------------------------------------------------ drive round 159: open another run file while a run is open

test('drive round 159: the open run\'s row has Open a file… directly before Save…, the three together at the right end', () => {
  const bar = shown(body('renderReplayBar'));
  const noRun = bar.slice(bar.indexOf('if (!R) {'), bar.indexOf('} else {'));
  const ctl = bar.slice(bar.indexOf('} else {'));
  assert.match(ctl, /h\('button', \{ type: 'button', class: 'linkbtn', id: 'replay-openother', title: 'Open another run from a file', onclick: openRunFile \}, 'Open a file…'\),\s*h\('button', \{ type: 'button', class: 'linkbtn', id: 'replay-save'/);
  assert.equal(srcShown.split("'Open a file…'").length, 2, 'the label once');
  assert.equal(srcShown.split("'Open another run from a file'").length, 2, 'the title once');
  assert.ok(!noRun.includes('replay-openother'), 'only with a run');
  assert.ok(!ctl.includes('replay-openfile'), 'the no-run button stays in the no-run branch');
  assert.match(noRun, /id: 'replay-openfile', onclick: openRunFile \}, 'Open a run file…'\)/);
  // css: the first of the three takes the free space, the other two follow it
  assert.match(css, /#replay-openother\{margin-left:auto\}/);
  assert.ok(!css.includes('#replay-save{margin-left:auto}'), 'Save no longer pushes alone');
});

test('drive round 159: openRunFile no longer stops on an open run; the file\'s line is drawn under the timeline, without a new bar', () => {
  // task 8 (S3): the file's bytes are put on the page by openRunBytes
  const open = body('openRunBytes');
  assert.match(body('openRunFile'), /if \(!S\.game\?\.replay\) return;/);
  assert.doesNotMatch(body('openRunFile') + open, /S\.replay\) return/);
  assert.doesNotMatch(body('openRunFile') + open, /renderReplayBar\(\)/, 'the line is drawn by showFileLine');
  assert.match(open, /let taken = false;/);
  assert.ok(open.indexOf('taken = true;') < open.indexOf('useReplay('), 'the flag is set right before useReplay');
  assert.match(open, /if \(taken\) \{/);
  assert.match(body('showFileLine'), /if \(S\.replay && !whole\) showSaveError\(\);\s*else renderReplayBar\(\);/);
  const lines = body('replayLines');
  // task 8 (S3): with the share of a file coming from the app, under the timeline too
  assert.match(lines, /DF\.loading && DF\.loading === replayRun && h\('p', \{ class: 'replayline hint', id: 'replayfileline', role: 'status' \},\s*typeof DF\.progress === 'number' \? fileProgressText\(\) : tr\('Loading…'\)\),/);
  assert.match(lines, /DF\.error && h\('p', \{ class: 'replayline bad' \}, DF\.error\),/);
});

test('drive round 159: opening a file with a run open: refusals leave the run as it was, a good file replaces it', async () => {
  const { RunFileError } = await import('../js/setups/runfile.js');
  const make = ({ picked, decode, useFails = false, list = {}, noRun = false }) => {
    const calls = [], bars = [];
    const S = { game: { replay: { carModel: 'Car A' } }, data: { compounds: [{ id: 'G', label: 'Gravel Hard' }] }, compound: 'G',
      current: { name: 'N', values: {}, base: {} }, replay: noRun ? null : { check: { state: 'fits' }, playing: true, time: 12.5 } };
    const open = S.replay;
    const DF = { loading: 0, error: '', saveError: '' };
    const RL = { state: 'closed', progress: null, ...list };
    const shownLines = [];
    const h = (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat() });
    const document = { getElementById: id => (id === 'replaylines' ? { replaceChildren: (...k) => shownLines.push(k) } : null) };
    const lineText = () => shownLines.at(-1).map(p => `${p.attrs.class}|${p.attrs.role ?? ''}|${p.kids.join('')}`);
    const code = `${DEMO_PRELUDE()}let replayRun = 0, listRun = 0;\n${body('checkText')}\n${body('setupOff')}\n${body('shownName')}\n${body('replayLines')}\n${body('showSaveError')}\n${body('showFileLine')}\n`
      + `${src.match(/const fileProgressText = [^\n]*\n/)[0]}${body('openRunBytes')}\n${body('openRunFile')}\nreturn { openRunFile, run: () => replayRun };`;
    // task 8 (S3): no app (COMPANION false): the picker, as before
    const page = pageFunction('S', 'DF', 'RL', 'COMPANION', 'CompanionError', 'h', 'document', 'P', 'changed', 'pickFiles', 'RUN_FILE_EXT', 'decodeRun', 'RunFileError', 'useReplay',
      'keepReplay', 'forgetKeptReplay', 'renderAll', 'renderReplayBar', 'trackEvent', 'console', code)(S, DF, RL, false, class {}, h, document, () => [], () => new Set(),
      async () => { calls.push('pick'); return picked; }, '.acrdrive', decode, RunFileError,
      (d, o) => { calls.push(['useReplay', d, o]); S.replay = { replaced: true }; if (useFails) throw new Error('cannot be shown'); }, () => calls.push('keepReplay'), () => calls.push('forgetKeptReplay'),
      () => calls.push('renderAll'), () => { calls.push('renderReplayBar'); bars.push({ error: DF.error, progress: RL.progress, state: RL.state }); }, name => calls.push(['trackEvent', name]), { warn() {} });
    return { page, S, DF, RL, open, calls, bars, lineText, shownLines };
  };
  const file = bytes => [{ arrayBuffer: async () => bytes }];
  // the picker cancelled: nothing at all
  let t = make({ picked: [], decode: () => { throw new Error('not reached'); } });
  await t.page.openRunFile();
  assert.deepEqual(t.calls, ['pick']);
  assert.equal(t.S.replay, t.open);
  assert.equal(t.DF.loading, 0);
  assert.equal(t.shownLines.length, 0);
  // not a run
  t = make({ picked: file(1), decode: () => { throw new RunFileError('bad'); } });
  await t.page.openRunFile();
  assert.equal(t.S.replay, t.open, 'the same run');
  assert.deepEqual([t.open.playing, t.open.time], [true, 12.5]);
  assert.ok(!t.calls.includes('forgetKeptReplay') && !t.calls.includes('renderAll') && !t.calls.includes('renderReplayBar'));
  assert.ok(t.lineText().includes('replayline bad||This file is not a saved run.'), t.lineText().join('\n'));
  // saved by a newer page
  t = make({ picked: file(1), decode: () => { throw new RunFileError('newer'); } });
  await t.page.openRunFile();
  assert.equal(t.S.replay, t.open);
  assert.ok(t.lineText().includes('replayline bad||This file was saved by a newer version of this page. Reload the page, then open the file again.'));
  // a run of another car
  t = make({ picked: file(1), decode: () => ({ carModel: 'Car B', cols: {}, track: 'T', started: new Date(), app: null, setup: null }) });
  await t.page.openRunFile();
  assert.equal(t.S.replay, t.open);
  assert.ok(!t.calls.some(c => Array.isArray(c) && c[0] === 'useReplay') && !t.calls.includes('forgetKeptReplay') && !t.calls.includes('keepReplay'));
  assert.ok(t.lineText().includes('replayline bad||This run was recorded with another car: Car B.'));
  // fix round 1: a list or a run of the app being loaded is dropped by the pick, so the whole bar is drawn again (no
  // frozen "Loading… 40%" or list line left); the open run is the same object
  t = make({ picked: file(1), decode: () => { throw new RunFileError('bad'); }, list: { progress: 0.4 } });
  await t.page.openRunFile();
  assert.equal(t.RL.progress, null);
  assert.ok(t.calls.includes('renderReplayBar') && t.bars.every(b => b.progress === null), 'the whole bar, drawn without the progress');
  assert.equal(t.S.replay, t.open);
  assert.ok(!t.calls.includes('forgetKeptReplay'));
  t = make({ picked: file(1), decode: () => { throw new RunFileError('bad'); }, list: { state: 'loading' } });
  await t.page.openRunFile();
  assert.equal(t.RL.state, 'closed');
  assert.ok(t.calls.includes('renderReplayBar') && t.bars.every(b => b.state === 'closed'));
  assert.equal(t.S.replay, t.open);
  // an open list (not loading) is not touched by the pick: no rebuild
  t = make({ picked: file(1), decode: () => { throw new RunFileError('bad'); }, list: { state: 'ready' } });
  await t.page.openRunFile();
  assert.equal(t.RL.state, 'ready');
  assert.ok(!t.calls.includes('renderReplayBar'));
  // no run open: a refused file draws the bar, with the sentence
  t = make({ picked: file(1), decode: () => { throw new RunFileError('bad'); }, noRun: true });
  await t.page.openRunFile();
  assert.equal(t.S.replay, null);
  assert.ok(t.bars.length >= 2 && t.bars.at(-1).error === 'This file is not a saved run.', JSON.stringify(t.bars));
  assert.ok(!t.calls.includes('forgetKeptReplay') && !t.calls.includes('renderAll'));
  // loading: the line is among the lines while the file is read, and the run is untouched
  let release;
  const held = make({ picked: [{ arrayBuffer: () => new Promise(r => { release = () => r(1); }) }],
    decode: () => ({ carModel: 'Car A', cols: { n: 1 }, track: 'T', started: new Date(), app: 'x', setup: null }) });
  const running = held.page.openRunFile();
  await new Promise(r => setImmediate(r));
  assert.ok(held.lineText().includes('replayline hint|status|Loading…'), held.lineText().join('\n'));
  assert.equal(held.S.replay, held.open, 'the open run stays while the file is read');
  assert.ok(!held.calls.includes('renderReplayBar'), 'the bar is not rebuilt');
  release();
  await running;
  // a good file: useReplay with choose, keepReplay, the one event; the new run replaces the old
  const good = { carModel: 'Car A', cols: { n: 3 }, track: 'T', started: new Date(0), app: 'v', setup: { name: 's' } };
  t = make({ picked: file(1), decode: () => good });
  await t.page.openRunFile();
  const use = t.calls.find(c => Array.isArray(c) && c[0] === 'useReplay');
  assert.deepEqual(use[1], { cols: good.cols, run: { track: 'T', started: good.started, app: 'v' }, setup: good.setup });
  assert.deepEqual(use[2], { choose: true, file: null }, 'the made-up picked file has no name');
  assert.deepEqual(t.calls.filter(c => c !== 'pick').map(c => (Array.isArray(c) ? c[0] : c)).slice(-3), ['useReplay', 'keepReplay', 'trackEvent']);
  assert.equal(t.calls.filter(c => Array.isArray(c) && c[0] === 'trackEvent').length, 1);
  assert.notEqual(t.S.replay, t.open);
  // a failure after the new run was taken: nothing of it stays, the error shows in the no-run bar
  t = make({ picked: file(1), decode: () => good, useFails: true });
  await t.page.openRunFile();
  assert.equal(t.S.replay, null);
  assert.deepEqual(t.calls.slice(-2), ['forgetKeptReplay', 'renderAll']);
  assert.equal(t.DF.error, 'This file is not a saved run.');
  assert.ok(!t.calls.includes('keepReplay'));
});

test('drive round 159: the loading and error lines are the last of the lines under the timeline; none with no file', () => {
  const h = (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat() });
  const lines = DF => pageFunction('S', 'DF', 'h', 'P', 'changed', 'replayRun',
    `${body('checkText')}\n${body('setupOff')}\n${body('shownName')}\n${body('replayLines')}\nreturn replayLines();`)(
    { replay: { check: { state: 'fits' } }, data: { compounds: [] }, compound: 'G', current: { name: 'N', values: {}, base: {} } }, DF, h, () => [], () => new Set(), 7)
    .filter(Boolean).map(p => `${p.attrs.class}|${p.attrs.role ?? ''}|${p.kids.join('')}`);
  assert.equal(lines({ loading: 0, error: '', saveError: '' }).length, 1);
  assert.equal(lines({ loading: 7, error: '', saveError: '' }).at(-1), 'replayline hint|status|Loading…');
  assert.equal(lines({ loading: 6, error: '', saveError: '' }).length, 1, 'a read that was ended is not shown');
  assert.equal(lines({ loading: 0, error: 'Nope.', saveError: '' }).at(-1), 'replayline bad||Nope.');
});

test('drive round 159: the two new texts are in both language files, in the source order of the page', () => {
  for (const [lang, a, b] of [['es', 'Abrir un archivo…', 'Abrir otra pasada desde un archivo'], ['ja', 'ファイルを開く…', '別の走行をファイルから開く']]) {
    const text = readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8');
    const json = JSON.parse(text);
    assert.equal(json['Open a file…'], a, lang);
    assert.equal(json['Open another run from a file'], b, lang);
    // in the order the page's source first uses them (the key check wants source order): the title, then the label
    assert.ok(text.indexOf('"Open another run from a file"') < text.indexOf('"Open a file…"'), lang);
  }
});

test('drive round 159: the README says what Open a file… does with a run open', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('With a run open, **Open a file…** opens another run file in its place.'));
});

// ------------------------------------------------------------------ drive round 160: demo runs shipped with the site

test('drive round 160: the page takes the list from demoruns.js and asks the index once, only on a car with replay', async () => {
  assert.match(src, /import \{ DEMO_INDEX, demosFor, fetchDemo \} from '\.\/demoruns\.js';/);
  assert.match(src, /const DEMOS = \{ list: \[\], asked: false \};/);
  assert.match(src, /let demoAbort = null;/);
  // the index is asked where the bar of a car with replay is drawn without a run, never before the early return for a car without
  const bar = body('renderReplayBar');
  assert.ok(bar.indexOf('askDemos()') > bar.indexOf('Replay is not available for this car yet.'), 'after the car without replay returned');
  assert.ok(bar.indexOf('askDemos()') < bar.indexOf('} else {'), 'in the no-run branch');
  assert.equal(src.split('askDemos()').length, 3, 'its definition and that one call');
  const make = (replay, { fails = false, index } = {}) => {
    const asked = [], bars = [];
    const S = { game: replay ? { replay: { carModel: 'Car A' } } : {}, replay: null };
    const json = path => { asked.push(path); return fails ? Promise.reject(new Error('404')) : Promise.resolve(index); };
    const code = `const DEMOS = { list: [], asked: false };\n${body('askDemos')}\nreturn { askDemos, DEMOS };`;
    const page = pageFunction('S', 'json', 'DEMO_INDEX', 'demosFor', 'renderReplayBar', code)(S, json, 'demo-runs/index.json', demosFor, () => bars.push(1));
    return { ...page, asked, bars, S };
  };
  const { demosFor } = await import('../js/setups/demoruns.js');
  const entry = (id, carModel) => ({ id, file: `${id}.acrdrive.gz`, carModel, track: 'Stage', lengthM: 1000, seconds: 60, bytes: 10 });
  const flush = () => new Promise(r => setImmediate(r));
  // a car with replay: asked once, however often the bar is drawn; the car's entries are kept, then the bar is drawn
  let t = make(true, { index: { version: 1, runs: [entry('a', 'Car A'), entry('b', 'Car B')] } });
  t.askDemos(); t.askDemos(); t.askDemos();
  await flush();
  assert.deepEqual(t.asked, ['demo-runs/index.json']);
  assert.deepEqual(t.DEMOS.list.map(d => d.id), ['a']);
  assert.equal(t.bars.length, 1);
  // not fetchable, or malformed: no demos, no error text, no retry
  t = make(true, { fails: true });
  t.askDemos(); await flush(); t.askDemos(); await flush();
  assert.deepEqual(t.DEMOS.list, []);
  assert.equal(t.asked.length, 1);
  t = make(true, { index: { version: 7 } });
  t.askDemos(); await flush();
  assert.deepEqual(t.DEMOS.list, []);
  assert.equal(t.bars.length, 0, 'an empty list draws nothing again');
  // a car without replay never asks (and the bar of such a car returns before it gets here)
  t = make(false, { index: { version: 1, runs: [] } });
  t.askDemos(); await flush();
  assert.deepEqual(t.asked, []);
  assert.equal(t.DEMOS.asked, false);
});

test('drive round 160: the no-run row holds #replay-demos after #replay-openfile with the label and one button per entry; the open run\'s row has none', () => {
  const bar = shown(body('renderReplayBar'));
  const noRun = bar.slice(bar.indexOf('if (!R) {'), bar.indexOf('} else {'));
  const ctl = bar.slice(bar.indexOf('} else {'));
  assert.match(noRun, /h\('div', \{ class: 'replayrow' \},\s*\.\.\.\(connected \? \[h\('button'[^]*?'Replay a run'\)\] : \[\]\),\s*openFile,\s*\.\.\.demoLinks\(\)\)/, 'after the open button, with or without the app');
  assert.ok(!ctl.includes('demoLinks') && !ctl.includes('replay-demos'), 'none with a run open');
  const fn = shown(body('demoLinks'));
  assert.match(fn, /if \(!DEMOS\.list\.length\) return \[\];/);
  assert.match(fn, /h\('span', \{ class: 'demoruns', id: 'replay-demos' \}, h\('span', \{ class: 'demolabel' \}, 'Demo runs:'\),/);
  assert.match(fn, /h\('button', \{ type: 'button', class: 'linkbtn', 'data-demo': d\.id, title: 'Replay this demo run', onclick: \(\) => openDemoRun\(d\) \},\s*length \? `\$\{name\}, \$\{length\}` : name\)/);
  const make = list => {
    const h = (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat() });
    return pageFunction('DEMOS', 'h', 'gameText', 'distanceText', 'openDemoRun', `${body('demoLinks')}\nreturn demoLinks();`)(
      { list }, h, (kind, track) => `${kind}:${track}`, T.distanceText, d => d);
  };
  assert.deepEqual(make([]), [], 'an empty list adds nothing to the row');
  const [row] = make([{ id: 'a', track: 'Stage A', lengthM: 4123.4 }, { id: 'b', track: 'Stage B', lengthM: 900 }]);
  assert.equal(row.attrs.id, 'replay-demos');
  assert.equal(row.attrs.class, 'demoruns');
  assert.equal(row.kids[0].attrs.class, 'demolabel');
  assert.deepEqual(row.kids[0].kids, ['Demo runs:']);
  const buttons = row.kids.slice(1);
  assert.deepEqual(buttons.map(b => [b.tag, b.attrs.type, b.attrs.class, b.attrs['data-demo'], b.attrs.title, b.kids.join('')]), [
    ['button', 'button', 'linkbtn', 'a', 'Replay this demo run', 'stage:Stage A, 4.1 km'],
    ['button', 'button', 'linkbtn', 'b', 'Replay this demo run', 'stage:Stage B, 0.9 km']]);
  // a length that gives no text: the name alone
  const [odd] = make([{ id: 'c', track: 'Stage C', lengthM: NaN }]);
  assert.equal(odd.kids[1].kids.join(''), 'stage:Stage C');
});

test('drive round 160: the css puts the demo links at the row\'s right end, quiet', () => {
  assert.match(css, /\.demoruns\{[^}]*margin-left:auto/);
  assert.match(css, /\.demoruns\{[^}]*display:flex;[^}]*flex-wrap:wrap;[^}]*justify-content:flex-end;[^}]*align-items:baseline/);
  assert.match(css, /\.demolabel\{[^}]*color:var\(--muted-text\)[^}]*font-size:12px/);
  assert.match(css, /\.demoruns \.linkbtn\{color:var\(--muted-text\)\}/);
  assert.match(css, /\.demoruns \.linkbtn:hover\{color:var\(--fg\)\}/);
  assert.ok(css.indexOf('.demoruns{') > css.indexOf('.replayrow{'), 'next to .replayrow');
  assert.ok(!/\.demoruns[^{]*\{[^}]*(#[0-9a-fA-F]{3,6}|rgb)/.test(css), 'no new colour');
});

test('drive round 160: openDemoRun: the good path, each failure with the one sentence, a stale run applies nothing, and its four events', async () => {
  const { RunFileError } = await import('../js/setups/runfile.js');
  const open = body('openDemoRun');
  assert.equal([...open.matchAll(/trackEvent\(/g)].length, 4, 'drive round 163: the four events of the demo runs, and no other');
  assert.doesNotMatch(src.slice(src.indexOf('function demoLinks'), src.indexOf('function openDemoRun')), /trackEvent/);
  assert.match(open, /if \(!S\.game\?\.replay \|\| S\.replay\) return;/);
  assert.match(open, /useReplay\(\{ cols: decoded\.cols, run: \{ track: decoded\.track, started: decoded\.started, app: decoded\.app \}, setup: decoded\.setup \}, \{ choose: true \}\);\s*keepReplay\(\);/);
  assert.ok(open.indexOf('taken = true;') < open.indexOf('useReplay('));
  assert.ok(open.indexOf('S.game.replay.carModel') < open.indexOf('taken = true;'), 'the car is compared before the run is taken');
  const make = ({ fetched, decode, useFails = false, run = false, list = {} }) => {
    const calls = [], bars = [], texts = [], events = [];
    const S = { game: { replay: { carModel: 'Car A' } }, replay: run ? { open: true } : null };
    const DF = { loading: 0, error: '', saveError: '', progress: null };
    const RL = { state: 'closed', progress: null, ...list };
    const line = { set textContent(v) { texts.push(v); } };
    const document = { getElementById: id => (id === 'replayfileline' ? line : null) };
    const code = `let replayRun = 0, listRun = 0;\n${DEMO_PRELUDE()}${src.match(/const fileProgressText = [^\n]*\n/)[0]}${body('openDemoRun')}\nreturn { openDemoRun, run: () => replayRun, bump: () => ++replayRun };`;
    const page = pageFunction('S', 'DF', 'RL', 'document', 'fetch', 'SITE', 'fetchDemo', 'decodeRun', 'RunFileError', 'useReplay', 'keepReplay', 'forgetKeptReplay', 'renderAll',
      'renderReplayBar', 'trackEvent', 'console', code)(S, DF, RL, document, 'FETCH', 'SITE', async (d, o) => {
      calls.push(['fetchDemo', d.id, o.fetch, o.base, o.signal instanceof AbortSignal]);
      return fetched(d, o, page);
    }, decode, RunFileError, (d, o) => { calls.push(['useReplay', d, o]); S.replay = { replaced: true }; if (useFails) throw new Error('cannot be shown'); },
      () => calls.push('keepReplay'), () => calls.push('forgetKeptReplay'), () => calls.push('renderAll'),
      () => { calls.push('renderReplayBar'); bars.push({ loading: DF.loading, error: DF.error, progress: DF.progress }); }, name => events.push(name), { warn() {} });
    return { page, S, DF, RL, calls, bars, texts, events };
  };
  const entry = { id: 'a', file: 'a.acrdrive.gz', carModel: 'Car A', track: 'Stage A', lengthM: 1000, seconds: 60, bytes: 10 };
  const SENTENCE = 'The demo run could not be loaded.';
  const goodRun = { carModel: 'Car A', cols: { n: 3 }, track: 'Stage A', started: new Date(0), app: 'v', setup: { name: 'Demo' } };
  // the good path
  let t = make({ fetched: async (d, o) => { o.onProgress(0.25); o.onProgress(0.5); return new Uint8Array(3); }, decode: () => goodRun });
  await t.page.openDemoRun(entry);
  assert.equal(t.calls[0], 'renderReplayBar');
  assert.deepEqual(t.calls[1], ['fetchDemo', 'a', 'FETCH', 'SITE', true]);
  const use = t.calls.find(c => Array.isArray(c) && c[0] === 'useReplay');
  assert.deepEqual(use[1], { cols: goodRun.cols, run: { track: 'Stage A', started: goodRun.started, app: 'v' }, setup: goodRun.setup });
  assert.deepEqual(use[2], { choose: true });
  assert.deepEqual(t.calls.filter(c => c !== t.calls[0]).map(c => (Array.isArray(c) ? c[0] : c)), ['fetchDemo', 'useReplay', 'keepReplay']);
  assert.deepEqual(t.texts, ['Loading… 25%', 'Loading… 50%'], 'only the line\'s text changes as the bytes arrive');
  assert.equal(t.calls.filter(c => c === 'renderReplayBar').length, 1, 'the bar is not rebuilt per chunk');
  assert.deepEqual(t.bars, [{ loading: t.page.run(), error: '', progress: 0 }], 'the first draw shows 0 %');
  assert.equal(t.DF.loading, 0);
  assert.equal(t.DF.error, '');
  assert.deepEqual(t.events, ['setups-demo-click', 'setups-demo-open', 'setups-demo-open-a'], 'drive round 163: the click, the run on the page, which demo');
  // the failures: the fetch, gunzip (the fetch rejects), decode, another car's run
  for (const [what, opts] of [['fetch', { fetched: async () => { throw new Error('404'); }, decode: () => goodRun }],
    ['decode', { fetched: async () => new Uint8Array(1), decode: () => { throw new RunFileError('bad'); } }],
    ['another car', { fetched: async () => new Uint8Array(1), decode: () => ({ ...goodRun, carModel: 'Car B' }) }]]) {
    t = make(opts);
    await t.page.openDemoRun(entry);
    assert.equal(t.DF.error, SENTENCE, what);
    assert.equal(t.DF.loading, 0, what);
    assert.equal(t.S.replay, null, what);
    assert.deepEqual(t.bars.at(-1), { loading: 0, error: SENTENCE, progress: null }, what);
    assert.ok(!t.calls.some(c => Array.isArray(c) && c[0] === 'useReplay') && !t.calls.includes('keepReplay'), what);
    assert.deepEqual(t.events, ['setups-demo-click', 'setups-demo-error'], what); // drive round 163
  }
  // a failure after the run was taken: nothing of it stays
  t = make({ fetched: async () => new Uint8Array(1), decode: () => goodRun, useFails: true });
  await t.page.openDemoRun(entry);
  assert.equal(t.S.replay, null);
  assert.deepEqual(t.calls.slice(-2), ['forgetKeptReplay', 'renderAll']);
  assert.deepEqual(t.events, ['setups-demo-click', 'setups-demo-error'], 'a run that cannot be shown: the error, never the open events');
  assert.equal(t.DF.error, SENTENCE);
  assert.ok(!t.calls.includes('keepReplay'));
  // a run open, or a car without replay: nothing at all
  t = make({ fetched: async () => { throw new Error('not reached'); }, decode: () => goodRun, run: true });
  await t.page.openDemoRun(entry);
  assert.deepEqual(t.calls, []);
  assert.deepEqual(t.events, [], 'drive round 163: not even the click event');
  assert.equal(t.page.run(), 0);
  // a list load or a run from the app being loaded is dropped, as a picked file drops it
  t = make({ fetched: async () => new Uint8Array(1), decode: () => goodRun, list: { state: 'loading', progress: 0.4 } });
  await t.page.openDemoRun(entry);
  assert.equal(t.RL.progress, null);
  assert.equal(t.RL.state, 'closed');
  // a stale run (a newer action while it loads) applies nothing, and its progress goes nowhere
  let release;
  t = make({ fetched: (d, o) => new Promise(r => { release = () => { o.onProgress(0.9); r(new Uint8Array(1)); }; }), decode: () => goodRun });
  const running = t.page.openDemoRun(entry);
  await new Promise(r => setImmediate(r));
  t.page.bump();
  release();
  await running;
  assert.ok(!t.calls.some(c => Array.isArray(c) && c[0] === 'useReplay') && !t.calls.includes('keepReplay'));
  assert.deepEqual(t.texts, [], 'no text after it was replaced');
  assert.deepEqual(t.events, ['setups-demo-click'], 'drive round 163: a load that a newer action ended sends no open event');
  assert.equal(t.DF.error, '');
  t = make({ fetched: (d, o) => new Promise((_, rej) => { release = () => rej(new Error('late')); }), decode: () => goodRun });
  const failing = t.page.openDemoRun(entry);
  await new Promise(r => setImmediate(r));
  t.page.bump();
  release();
  await failing;
  assert.equal(t.DF.error, '', 'a stale failure says nothing');
  assert.deepEqual(t.events, ['setups-demo-click'], 'drive round 163: and no error event');
  // a second demo while one loads: the newer wins, the older fetch is aborted
  const signals = [];
  t = make({ fetched: (d, o) => { signals.push(o.signal); return new Promise(() => {}); }, decode: () => goodRun });
  t.page.openDemoRun(entry);
  await new Promise(r => setImmediate(r));
  t.page.openDemoRun({ ...entry, id: 'b' });
  await new Promise(r => setImmediate(r));
  assert.equal(signals.length, 2);
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);
});

test('drive round 160: the file\'s line shows the share of a demo and a picked file clears it; the page\'s other events are as they were', () => {
  const bar = shown(body('renderReplayBar'));
  const noRun = bar.slice(bar.indexOf('if (!R) {'), bar.indexOf('} else {'));
  assert.match(noRun, /DF\.loading && DF\.loading === replayRun\s*\? h\('p', \{ class: 'replayline hint', id: 'replayfileline', role: 'status' \}, typeof DF\.progress === 'number' \? fileProgressText\(\) : 'Loading…'\)/);
  assert.match(src, /const fileProgressText = \(\) => tr\('Loading… \{0\}%', Math\.floor\(100 \* DF\.progress\)\);/);
  // task 8 (S3): no share until a file from the app's runs folder sends one (openRunBytes's onProgress)
  assert.match(body('openRunBytes'), /DF\.loading = run;\s*DF\.progress = null;/, 'a file has no share at first');
  assert.match(src, /const DF = \{ loading: 0, error: '', saveError: '', saveNeedsApp: false, saved: '', progress: null \};/);
  // drive round 163: the demo's code sends three fixed names (and the one with the id), the rest of the page's events are as they were
  const names = [...src.matchAll(/trackEvent\('([^']*)'\)/g)].map(m => m[1]);
  assert.deepEqual(names.filter(n => /demo/.test(n)), ['setups-demo-click', 'setups-demo-open', 'setups-demo-error']);
});

test('drive round 160: the three new texts are in both language files, in the source order of the page', () => {
  for (const [lang, texts] of [['es', ['Pasadas de demostración:', 'Reproducir esta pasada de demostración', 'No se ha podido cargar la pasada de demostración.']],
    ['ja', ['デモ走行：', 'このデモ走行をリプレイ', 'デモ走行を読み込めませんでした。']]]) {
    const text = readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8');
    const json = JSON.parse(text);
    const keys = ['Demo runs:', 'Replay this demo run', 'The demo run could not be loaded.'];
    keys.forEach((k, i) => assert.equal(json[k], texts[i], `${lang} ${k}`));
    // the failure sentence is first used by openDemoRun, which comes before the links in the source
    const order = ['The demo run could not be loaded.', 'Demo runs:', 'Replay this demo run'];
    assert.deepEqual(order.map(k => text.indexOf(`"${k}"`)), order.map(k => text.indexOf(`"${k}"`)).sort((a, b) => a - b), `${lang} order`);
  }
  for (const s of ["tr('Demo runs:')", "tr('Replay this demo run')", "tr('The demo run could not be loaded.')"]) assert.equal(src.split(s).length, 2, s);
});

// ------------------------------------------------------------------ drive round 160, fix 1: every new load ends a demo's fetch

test('drive round 160 fix 1: abortDemo ends the fetch of the demo being loaded, silently: nothing applied, no error line, no warning', async () => {
  const { RunFileError } = await import('../js/setups/runfile.js');
  assert.match(body('abortDemo'), /demoAbort\?\.abort\(\);\s*demoAbort = null;/);
  const warnings = [], calls = [];
  const S = { game: { replay: { carModel: 'Car A' } }, replay: null };
  const DF = { loading: 0, error: '', saveError: '', progress: null };
  const RL = { state: 'closed', progress: null };
  const code = `let replayRun = 0, listRun = 0, demoAbort = null;\n${src.match(/const fileProgressText = [^\n]*\n/)[0]}${body('abortDemo')}\n${body('openDemoRun')}\nreturn { openDemoRun, abortDemo, bump: () => ++replayRun };`;
  let signal;
  const page = pageFunction('S', 'DF', 'RL', 'document', 'fetch', 'SITE', 'fetchDemo', 'decodeRun', 'RunFileError', 'useReplay', 'keepReplay', 'forgetKeptReplay',
    'renderAll', 'renderReplayBar', 'trackEvent', 'console', code)(S, DF, RL, { getElementById: () => null }, 'F', 'SITE',
    (d, o) => new Promise((_, rej) => { signal = o.signal; o.signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError'))); }),
    () => { calls.push('decode'); return {}; }, RunFileError, () => calls.push('useReplay'), () => calls.push('keepReplay'), () => calls.push('forget'),
    () => calls.push('renderAll'), () => calls.push('bar'), () => {}, { warn: (...a) => warnings.push(a) });
  const running = page.openDemoRun({ id: 'a', file: 'a.acrdrive.gz', bytes: 5 });
  await new Promise(r => setImmediate(r));
  page.bump(); // a newer load took the run
  page.abortDemo();
  await running;
  assert.equal(signal.aborted, true);
  assert.deepEqual(calls, ['bar'], 'nothing applied, no second draw');
  assert.equal(DF.error, '');
  assert.deepEqual(warnings, []);
});

test('drive round 160 fix 1: each place that bumps replayRun for a new load or a restore ends the demo fetch; a cancelled picker does not', async () => {
  // every place that bumps the run (a new load, a restore, Close, the list opening over a demo): none is left out of the pins below
  assert.equal([...src.matchAll(/\+\+replayRun|replayRun\+\+/g)].length, 6, 'restoreReplay, closeReplay, loadRun, openRunBytes, openDemoRun, openReplayList');
  assert.match(body('openDemoRun'), /\+\+replayRun;\s*listRun\+\+;[^]*?abortDemo\(\);\s*const abort = demoAbort = new AbortController\(\);/);
  for (const name of ['restoreReplay', 'closeReplay', 'loadRun', 'openRunBytes']) assert.match(body(name), /(?:\+\+replayRun|replayRun\+\+);\s*(?:\/\/[^\n]*\n\s*)?abortDemo\(\);/, name);
  // the picked file ends it only once a file is chosen
  const open = body('openRunFile');
  assert.ok(open.indexOf('if (!file) return;') < open.indexOf('openRunBytes('), 'a cancelled picker leaves the demo loading');
  assert.doesNotMatch(open, /abortDemo|replayRun/, 'the dialog of the app\'s runs folder ends nothing either');
  // opening the app's list ends a demo that is loading, and the line goes with it
  assert.match(body('openReplayList'), /if \(demoAbort\) \{[^\n]*\n\s*abortDemo\(\);\s*replayRun\+\+;\s*DF\.loading = 0;\s*DF\.progress = null;\s*\}/);
  // an aborted load is silent: the stale run returns before the error line and the warning
  const demo = body('openDemoRun');
  const caught = demo.slice(demo.indexOf('} catch (e) {'));
  assert.ok(caught.indexOf('if (run !== replayRun) return;') < caught.indexOf('console.warn'));
  assert.ok(caught.indexOf('if (run !== replayRun) return;') < caught.indexOf('DF.error ='));
  assert.match(demo, /if \(demoAbort === abort\) demoAbort = null;/, 'a finished load leaves nothing to abort');
});

test('drive round 160 fix 1: a picked file ends the demo fetch; opening the list does too; a cancelled picker does not', async () => {
  const { RunFileError } = await import('../js/setups/runfile.js');
  const make = picked => {
    const S = { game: { replay: { carModel: 'Car A' } }, replay: null };
    const DF = { loading: 0, error: '', saveError: '', progress: null };
    const RL = { state: 'closed', progress: null };
    const code = `let replayRun = 0, listRun = 0, demoAbort = null;\n${body('abortDemo')}\n${body('showFileLine')}\n${body('openRunBytes')}\n${body('openRunFile')}\n`
      + 'return { openRunFile, set: s => { demoAbort = s; }, abort: () => demoAbort };';
    const bars = [];
    const page = pageFunction('S', 'DF', 'RL', 'COMPANION', 'CompanionError', 'pickFiles', 'RUN_FILE_EXT', 'decodeRun', 'RunFileError', 'useReplay', 'keepReplay', 'forgetKeptReplay', 'renderAll',
      'renderReplayBar', 'trackEvent', 'showSaveError', 'console', code)(S, DF, RL, false, class {}, async () => picked, '.acrdrive', () => { throw new RunFileError('bad'); }, RunFileError,
      () => {}, () => {}, () => {}, () => {}, () => bars.push(1), () => {}, () => {}, { warn() {} });
    const controller = new AbortController();
    page.set(controller);
    return { page, controller };
  };
  let t = make([{ arrayBuffer: async () => 1 }]);
  await t.page.openRunFile();
  assert.equal(t.controller.signal.aborted, true);
  assert.equal(t.page.abort(), null);
  t = make([]);
  await t.page.openRunFile();
  assert.equal(t.controller.signal.aborted, false, 'nothing picked: the demo goes on');
  assert.equal(t.page.abort(), t.controller);
});

test('drive round 160 fix 1: opening the app\'s list ends a demo that is loading: its fetch is aborted and its line goes; with no demo loading nothing changes', () => {
  const make = loading => {
    const S = { comp: { state: 'connected' }, game: { replay: { carModel: 'Car A' } } };
    const DF = { loading: loading ? 1 : 0, error: 'x', saveError: '', progress: loading ? 0.5 : null };
    const RL = { state: 'closed', progress: null };
    const state = { replayRun: 1 };
    const code = `${DEMO_PRELUDE()}let replayRun = 1;\n${body('openReplayList')}\nreturn { openReplayList, set: c => { demoAbort = c; }, run: () => replayRun };`;
    const page = pageFunction('COMPANION', 'S', 'listRun', 'DF', 'RL', 'renderReplayBar', 'companion', 'RECORD_BYTES', 'columns', 'runs', 'loseCompanion', 'renderAll', 'console', code)(
      true, S, 0, DF, RL, () => {}, { telemetryIndex: () => new Promise(() => {}) }, 1, null, null, async () => {}, () => {}, console);
    const controller = new AbortController();
    if (loading) page.set(controller);
    return { page, controller, DF, state };
  };
  let t = make(true);
  t.page.openReplayList();
  assert.equal(t.controller.signal.aborted, true);
  assert.equal(t.page.run(), 2, 'the demo\'s run is over');
  assert.deepEqual([t.DF.loading, t.DF.progress, t.DF.error], [0, null, '']);
  t = make(false);
  t.page.openReplayList();
  assert.equal(t.page.run(), 1, 'no demo: the run is not touched');
});

// ------------------------------------------------------------------ drive round 163: the help box on the panel of values

/** Drive round 163: the mouse moved to the place (x, y) of the drawing (the panel's px), then HELP_TIP_DELAY_MS waited. -> what the box shows. */
function hoverHelp(p, x, y, wait = true) {
  p.carTipMove(p.ev(p.view, p.O.x + x, p.O.y + y));
  if (wait) p.clock.tick(p.HELP_TIP_DELAY_MS);
  return p.helpShown();
}
const SUSP = ['Suspension: how far the wheel has moved from where it rests.', '+ means compressed, − means extended.'].join(' ');
const BAR1 = 'The bar next to the number: where the wheel is in its whole travel, droop stop at the bottom, bump stop at the top. The bright line is the wheel now, the thin mark is where it rests.';
const BAR2 = 'The inner part of the bar is the stiffness of the spring at the wheel at that height, levers included. Where it gets wider, the spring gets stiffer. The outer part, in the colour of the stops, is the stiffness that a bump stop or a droop stop adds. The two parts have different scales: a stop is many times stiffer than a spring.';
const WHEELS_HELP = "Wheels: in a replay, a wheel fills toward the front of the car when it spins, and toward the rear when it locks. A wheel filled to its end is 100%: a locked wheel stands still, and a spinning wheel turns twice as fast as the ground under it moves. The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.";
const PEDALS_HELP = 'Pedals: in a replay, the two bars in the bottom right corner show the brake (red) and the throttle (green). A full bar is a pedal pressed all the way.';
const AT_REST = 'The thin mark is the share at rest.';
const WEIGHT1 = "Weight: the dot in the car shows where the car's weight is. Braking moves it to the front, accelerating to the rear. A left turn moves it to the right, a right turn to the left.";
const SMOOTH = 'In a replay the weight is smoothed: it is the share over the half second around the moment shown, so that bumps do not make it jump.';
const CLEAR = 'Double-click the car to clear the trail.';
const WHEEL_RATE = 'Wheel rate: how stiff the suspension is at the wheel at this moment. It is the stiffness of the spring × the motion ratio², plus a stop when the wheel is on it. Tick Spring only to see the stiffness of the spring itself.';
const SPRING_STIFF = 'Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops. It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed.';
const SPRING_BOX = 'Spring: the force in the spring itself, without the levers of the suspension. Untick Spring only to see the force at the wheel.';
const RATE_BOX = 'Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops. It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed. Untick Spring only to see the wheel rate.';
const STOPS_HELP = 'Stops: the force of a rubber bump stop or droop stop at the wheel. Red is the bump stop, cyan is the droop stop. The levers are taken into account as for the spring force.';
const SLIP_HELP = "Slip: how much faster or slower the wheel turns than the ground under it moves, in percent of the ground's speed. + in green is spin: the wheel turns faster. − in red is lock: the wheel turns slower. The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.";
// amendment 7: the Tyre head's second paragraph, with a run loaded (tipPage's S) and Spring only unticked
const TYRE_SUM = "With the car at rest: tyre load = spring at wheel + stops + the weight of the wheel itself. In a replay the load is the one the game recorded. While the car moves, the dampers and the anti-roll bars add to it, so the columns do not add up. The dampers' forces are not shown.";
const HEADS = ["Spring: the force of the spring at the wheel. The suspension's levers are taken into account: it is the force in the spring itself × the motion ratio. With Spring only ticked it is the force in the spring itself.",
  WHEEL_RATE,
  'Tyre: the load on the tyre, and how far that load squashes it.',
  STOPS_HELP,
  SLIP_HELP];
const ARBS = 'Anti-roll bars: what each bar pushes with. It comes from the difference between the left and the right wheel.';
const BUMP_LIGHT = 'Light of the bump stop: dim red when the wheel is on its bump stop, bright red when the stop is fully pressed in.';
const DROOP_LIGHT = 'Light of the droop stop: pale cyan while the spring is slack, bright cyan when the wheel is on its droop stop.';

test('drive round 163: the help box is made once beside #charttip, hidden at first, letting the pointer through; its rule', () => {
  const l = body('layout');
  assert.match(l, /h\('div', \{ class: 'charttip', id: 'charttip', hidden: true, 'aria-hidden': 'true' \}\),\n {14}\/\/ drive round 163[^\n]*\n {14}h\('div', \{ class: 'charthelp', id: 'charthelp', hidden: true, 'aria-hidden': 'true' \}\)\),/);
  assert.equal([...src.matchAll(/class: 'charthelp'/g)].length, 1, 'made once');
  const rule = /\n\.charthelp\{([^}]*)\}/.exec(css)[1].replace(/\s+/g, ' ');
  for (const d of ['position:absolute', 'left:0', 'top:0', 'z-index:7', 'pointer-events:none', 'box-sizing:border-box', 'max-width:300px', 'white-space:normal',
    'padding:6px 9px', 'font-size:12px', 'color:var(--fg)', 'background:var(--surface)', 'border:1px solid var(--line)', 'border-radius:2px']) assert.ok(rule.includes(d), d);
  assert.match(css, /\n\.charthelp\[hidden\]\{display:none\}/);
  assert.match(css, /\n\.charthelp p\{margin:0 0 5px\}/);
  assert.match(css, /\n\.charthelp p:last-child\{margin:0\}/);
  assert.match(css, /\n\.charthelp \.helptitle\{font-weight:600;color:var\(--fg-strong\)\}/);
  assert.equal(HELP_DELAY(), 500);
  // #charttip's rule is as it was
  assert.match(css, /\.charttip\{position:absolute;left:0;top:0;z-index:7;pointer-events:none;white-space:nowrap;padding:2px 6px;/);
});
const HELP_DELAY = () => Number(/\nconst HELP_TIP_DELAY_MS = (\d+);/.exec(src)[1]);

test('drive round 163: a bar, its number and its light: the wheel\'s name as the title, each its own text', async () => {
  const p = await tipPage(), P = p.PANEL;
  // front left: x 267, y 2 .. 50 (the track), the light 3 px in radius at x 293, y 7 (bump) and 45 (droop), the number right of the bar
  const names = { 'front 1': 'Front left', 'front -1': 'Front right', 'rear 1': 'Rear left', 'rear -1': 'Rear right' };
  for (const [key, name] of Object.entries(names)) {
    const bar = p.readoutKept.shape.bars[key], at = el => { const r = el.getBoundingClientRect(); return [r.left - p.O.x + r.width / 2, r.top - p.O.y + r.height / 2]; };
    assert.deepEqual(hoverHelp(p, ...at(bar.lights.bump)), { title: name, paras: [BUMP_LIGHT] }, `${key}: bump light`);
    p.hideChartTip();
    assert.deepEqual(hoverHelp(p, ...at(bar.lights.droop)), { title: name, paras: [DROOP_LIGHT] }, `${key}: droop light`);
    p.hideChartTip();
    assert.deepEqual(hoverHelp(p, ...at(bar.num)), { title: name, paras: [SUSP] }, `${key}: number`);
    p.hideChartTip();
    assert.deepEqual(hoverHelp(p, ...at(bar.track)), { title: name, paras: [BAR1, BAR2] }, `${key}: bar`);
    p.hideChartTip();
  }
  // the edges: the light grown 2 px (a circle of 3 px: its box 6 px, 8 px grown), the number's box, the track's rectangle
  const b = p.readoutKept.shape.bars['front 1'], r = b.lights.bump.getBoundingClientRect(), L = r.left - p.O.x, T = r.top - p.O.y;
  assert.deepEqual(hoverHelp(p, L - 2, T + 3), { title: 'Front left', paras: [BUMP_LIGHT] }, 'light: 2 px left of its box');
  p.hideChartTip();
  assert.equal(hoverHelp(p, L - 2.5, T + 3), null, 'light: beyond the 2 px, on nothing');
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, L + 8, T + 3), { title: 'Front left', paras: [BUMP_LIGHT] }, 'light: 2 px right of its box');
  p.hideChartTip();
  assert.equal(hoverHelp(p, P.frontX - 0.5, 20), null, 'left of the track');
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, P.frontX, 20), { title: 'Front left', paras: [BAR1, BAR2] }, 'the track\'s edge');
  p.hideChartTip();
  assert.equal(hoverHelp(p, P.frontX + P.barW + 0.5, 20), null, 'right of the track, between it and its number');
  // the order: a light over the number's box gives the light's text, a number over the track's gives the number's
  p.hideChartTip();
  const bar = p.readoutKept.shape.bars['front -1'], same = bar.lights.bump.getBoundingClientRect(), cx = same.left - p.O.x + 3, cy = same.top - p.O.y + 3;
  bar.num = bar.track = bar.lights.bump;
  assert.deepEqual(hoverHelp(p, cx, cy), { title: 'Front right', paras: [BUMP_LIGHT] }, 'light before number and bar');
  p.hideChartTip();
  bar.lights.bump = null;
  assert.deepEqual(hoverHelp(p, cx, cy), { title: 'Front right', paras: [SUSP] }, 'number before bar');
  p.hideChartTip();
  // an axle without a stop has no light and no hit there
  assert.equal(hoverHelp(p, cx + 40, cy), null);
  p.readoutKept.shape.bars['rear 1'].lights.droop = null;
  const dr = p.readoutKept.shape.bars['rear 1'].lights.bump.getBoundingClientRect();
  assert.equal(hoverHelp(p, dr.left - p.O.x + 3, dr.top - p.O.y + 38), null, 'no droop light on the rear: nothing where it would be');
});

test('drive round 163: the car: its tooltip as before, and under it the weight\'s paragraphs; a wheel; the pedals; the weight bars', async () => {
  const p = await tipPage(), P = p.PANEL;
  const body0 = [P.carX + 40, P.carY + 30];
  // the car with a run and Trail ticked (the harness's): the two boxes, the double-click sentence last
  assert.deepEqual(hoverHelp(p, ...body0), { title: null, paras: [WEIGHT1, `${SMOOTH} ${CLEAR}`] });
  assert.equal(p.tip.hidden, false);
  assert.match(p.tip.textContent, /^(Front|Rear) \d+% \/ (Left|Right) \d+%$/, '#charttip as before');
  p.hideChartTip();
  p.TRAIL_SHOW.trail = false;
  assert.deepEqual(hoverHelp(p, ...body0), { title: null, paras: [WEIGHT1, SMOOTH] }, 'Trail not ticked: no double-click sentence');
  p.hideChartTip();
  p.S.replay = null;
  assert.deepEqual(hoverHelp(p, ...body0), { title: null, paras: [WEIGHT1] }, 'no run: the first paragraph only');
  p.TRAIL_SHOW.trail = true;
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, ...body0), { title: null, paras: [WEIGHT1] }, 'Trail ticked without a run: no double-click sentence');
  // the wheels: in a replay with a slip, over the block (inside the body too): the value under #charttip, the wheels' text in the box
  p.hideChartTip();
  p.S.replay = {};
  p.readoutKept.shape.slip = [0.35, -1, 0.004, Number.NaN];
  const w0 = p.wheelBox(0), inBody = [w0.x + w0.w / 2, w0.y + w0.h - 1];
  assert.deepEqual(hoverHelp(p, ...inBody), { title: null, paras: [WHEELS_HELP] });
  assert.equal(p.tip.textContent, 'FL spin 35%');
  p.hideChartTip();
  // the part of a wheel outside the body, with a run and with none: the wheels' text alone (#charttip's own rule: none off the body)
  const outBody = [w0.x + w0.w / 2, w0.y + 2];
  assert.deepEqual(hoverHelp(p, ...outBody), { title: null, paras: [WHEELS_HELP] });
  assert.equal(p.tip.textContent, 'FL spin 35%', 'a run with a slip: its wheel value at the block\'s whole');
  p.hideChartTip();
  p.S.replay = null;
  assert.deepEqual(hoverHelp(p, ...outBody), { title: null, paras: [WHEELS_HELP] });
  assert.equal(p.tip.hidden, true, 'no run, off the body: no #charttip');
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, ...inBody), { title: null, paras: [WEIGHT1] }, 'no run, the part inside the body: the car\'s two boxes');
  assert.equal(p.tip.hidden, false);
  p.hideChartTip();
  // a run but no slip for the wheel yet: the car inside the body, the wheels off it
  p.S.replay = {};
  p.readoutKept.shape.slip = [];
  assert.deepEqual(hoverHelp(p, ...inBody), { title: null, paras: [WEIGHT1, `${SMOOTH} ${CLEAR}`] });
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, ...outBody), { title: null, paras: [WHEELS_HELP] });
  p.hideChartTip();
  // the pedal bars, only while shown: the rectangle round both bars, the 2 px between them in it
  assert.equal(hoverHelp(p, P.pedalX + 5, P.brakeY + 1), null, 'hidden: nothing');
  p.flags.pedals = true;
  assert.deepEqual(hoverHelp(p, P.pedalX + 5, P.brakeY + 1), { title: null, paras: [PEDALS_HELP] });
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, P.pedalX + P.pedalW - 1, P.gasY + 3), { title: null, paras: [PEDALS_HELP] });
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, P.pedalX + 5, P.brakeY + P.pedalH + 1), { title: null, paras: [PEDALS_HELP] }, 'between the bars');
  p.hideChartTip();
  assert.equal(hoverHelp(p, P.pedalX + 5, P.gasY + P.pedalH + 1), null, 'under the lower bar');
  assert.equal(hoverHelp(p, P.pedalX - 1, P.brakeY + 1), null, 'left of the bars');
  p.hideChartTip();
  // the weight bars and their numbers
  const longTip = `Share of the car's weight on the rear tyres and on the front tyres. ${AT_REST}`;
  const latTip = `Share of the car's weight on the left tyres and on the right tyres. ${AT_REST}`;
  const centre = el => { const r = el.getBoundingClientRect(); return [r.left - p.O.x + r.width / 2, r.top - p.O.y + r.height / 2]; };
  const sh = p.readoutKept.shape;
  for (const el of [sh.longTrack, sh.num.rear, sh.num.front]) { assert.deepEqual(hoverHelp(p, ...centre(el)), { title: null, paras: [longTip] }); p.hideChartTip(); }
  for (const el of [sh.latTrack, sh.num.left, sh.num.right]) { assert.deepEqual(hoverHelp(p, ...centre(el)), { title: null, paras: [latTip] }); p.hideChartTip(); }
  assert.equal(hoverHelp(p, P.carX + 20, P.longY - 3), null, 'over the bar under the car, off it');
});

test('drive round 163: the details: each head its own text, the first head, a row name and a value cell nothing, the anti-roll bars\' line; closed: nothing', async () => {
  const p = await tipPage();
  const centre = el => { const r = el.getBoundingClientRect(); return [r.left - p.O.x + r.width / 2, r.top - p.O.y + r.height / 2]; };
  const k = p.readoutKept.cells;
  // closed: no element has a size
  assert.equal(hoverHelp(p, ...centre(k.heads[0])), null);
  p.flags.details = true;
  const rect = k.heads[0].getBoundingClientRect();
  for (let i = 0; i < 5; i++) { assert.deepEqual(hoverHelp(p, ...centre(k.heads[i])), { title: null, paras: i === 2 ? [HEADS[2], TYRE_SUM] : [HEADS[i]] }, `head ${i}`); p.hideChartTip(); }
  assert.deepEqual(hoverHelp(p, ...centre(k.arb)), { title: null, paras: [ARBS] });
  p.hideChartTip();
  // the empty first head, a row's name and a value cell are not elements of the table: nothing (the page keeps no stand-in for them)
  assert.equal(hoverHelp(p, rect.left - p.O.x - 30, 10), null, 'left of the first kept head');
  assert.equal(hoverHelp(p, rect.left - p.O.x + 30, 60), null, 'a row\'s cell');
  // the table's heads are what the page keeps: five, in the column order
  assert.match(body('detailCells'), /const heads = look\.heads\.map\(\(t, i\) => \{ const th = h\('th', \{\}\); setHead\(th, t, i < 2 \? look\.units\[i\] : Infinity\); return th; \}\);/);
  assert.match(body('detailCells'), /return parts\.cells = \{ rows, arb, heads \};/);
  // folded: the details' texts go with the panel
  assert.deepEqual(hoverHelp(p, ...centre(k.heads[2])), { title: null, paras: [HEADS[2], TYRE_SUM] });
  p.flags.details = false;
  p.hideChartHelp('details');
  assert.equal(p.helpShown(), null, 'the details closed while it shows one of their texts');
  p.flags.details = true;
  // closing the details leaves a text of the main panel alone
  const car = hoverHelp(p, p.PANEL.carX + 40, p.PANEL.carY + 30);
  assert.ok(car);
  p.hideChartHelp('details');
  assert.deepEqual(p.helpShown(), car, 'a main panel text stays');
  assert.match(body('setReadoutDetails'), /if \(!open\) hideChartHelp\('details'\);/);
});

test('drive round 163: the conditions: a mouse only, no button, the target the view, the panel in the box and shown; the hiding', async () => {
  const p = await tipPage(), P = p.PANEL, view = p.view;
  const car = [p.O.x + P.carX + 40, p.O.y + P.carY + 30];
  const shown = () => { p.clock.tick(p.HELP_TIP_DELAY_MS); return p.helpShown(); };
  for (const e of [p.ev(view, ...car, { pointerType: 'touch' }), p.ev(view, ...car, { pointerType: 'pen' }), p.ev(view, ...car, { buttons: 1 }),
    p.ev({ id: 'replaygg' }, ...car), p.ev({ id: 'readout-fold' }, ...car)]) {
    p.carTipMove(e);
    assert.equal(shown(), null);
  }
  // a button goes down: the box goes
  p.carTipMove(p.ev(view, ...car));
  assert.ok(shown());
  p.carTipMove(p.ev(view, ...car, { buttons: 1 }));
  assert.equal(p.helpShown(), null);
  // folded, or #readout hidden: nothing
  p.readoutKept.layout = null;
  p.carTipMove(p.ev(view, ...car));
  assert.equal(shown(), null, 'folded');
  p.readoutKept.layout = '';
  p.els.readout.hidden = true;
  p.carTipMove(p.ev(view, ...car));
  assert.equal(shown(), null, '#readout hidden');
  p.els.readout.hidden = false;
  // leaving the stage and folding the panel (hideChartTip('car')), the run closed (hideChartTip())
  for (const hide of [() => p.hideChartTip('car'), () => p.hideChartTip(), () => p.hideChartHelp()]) {
    p.carTipMove(p.ev(view, ...car));
    assert.ok(shown());
    hide();
    assert.equal(p.helpShown(), null);
  }
  // a chart's own hide does not take it
  p.carTipMove(p.ev(view, ...car));
  shown();
  p.hideChartTip('gg');
  assert.ok(p.helpShown());
  // the listeners and hides in the page
  assert.match(body('layout'), /\$\('\.viewstage'\)\.addEventListener\('pointerleave', \(\) => hideChartTip\('car'\), \{ passive: true \}\);/);
  assert.match(body('setReadoutOpen'), /if \(!open\) hideChartTip\('car'\);/);
  assert.match(body('useReplay'), /\n {2}hideChartTip\(\); \/\/ drive round 163[^\n]*\n/);
  assert.match(body('closeReplay'), /\n {2}hideChartTip\(\); \/\/ round 101\n/);
  // the mouse outside the panel's own box: no element's rectangle is read, one rectangle only
  p.hideChartTip();
  let reads = 0;
  const count = el => { const f = el.getBoundingClientRect; el.getBoundingClientRect = () => { reads++; return f(); }; };
  const sh = p.readoutKept.shape;
  for (const b of Object.values(sh.bars)) { count(b.track); count(b.num); count(b.lights.bump); }
  count(sh.longTrack); // the car's body is read by #charttip's own test already, as before
  p.carTipMove(p.ev(view, 10, 10));
  assert.equal(reads, 0, 'off the panel: no element read');
  assert.equal(p.helpAt(10, 10), null);
});

test('drive round 163: the place: alone by tipPlace, with #charttip directly under it 2 px, over it at the stage\'s bottom, inside the stage, never overlapping; the arrow', async () => {
  const p = await tipPage(), P = p.PANEL;
  // the stage at (100, 50), 800 x 400; the help box 120 x 50; #charttip 80 x 18
  const bar = p.readoutKept.shape.bars['front 1'], r = bar.track.getBoundingClientRect(), x = r.left + 3, y = r.top + 20;
  p.carTipMove(p.ev(p.view, x, y));
  p.clock.tick(500);
  assert.deepEqual(p.help.style.transform, `translate(${p.tipPlace(x - 100, y - 50, 120, 50, 800, 400).map(Math.round).map(v => `${v}px`).join(', ')})`);
  assert.equal(p.arrow(), true, 'the arrow while the help box shows');
  assert.equal(p.tip.hidden, true, 'alone');
  // it follows the mouse while it stays on the element
  p.carTipMove(p.ev(p.view, x + 5, y + 5));
  assert.deepEqual(p.help.style.transform, `translate(${p.tipPlace(x + 5 - 100, y + 5 - 50, 120, 50, 800, 400).map(Math.round).map(v => `${v}px`).join(', ')})`);
  p.hideChartTip();
  assert.equal(p.arrow(), false, 'the hand after');
  // with #charttip: the car; the tooltip's place is its own (tipPlace), the help under it
  const cx = p.O.x + P.carX + 40, cy = p.O.y + P.carY + 30;
  p.carTipMove(p.ev(p.view, cx, cy));
  p.clock.tick(500);
  const t = /translate\((-?\d+)px, (-?\d+)px\)/.exec(p.tip.style.transform).slice(1).map(Number), h = /translate\((-?\d+)px, (-?\d+)px\)/.exec(p.help.style.transform).slice(1).map(Number);
  assert.deepEqual(h, [t[0], t[1] + 18 + 2], 'left edges level, 2 px under');
  assert.ok(h[1] >= t[1] + 18, 'no overlap');
  // near the stage's bottom: over it
  const low = 50 + 400 - 8;
  p.hideChartTip();
  p.els.readout.getBoundingClientRect = () => ({ left: 0, top: 0, width: 2000, height: 2000, right: 2000, bottom: 2000 });
  const body0 = p.readoutKept.shape.body, rr = body0.getBoundingClientRect;
  body0.getBoundingClientRect = () => ({ left: 300, top: low - 30, width: 150, height: 64, right: 450, bottom: low + 34 });
  p.carTipMove(p.ev(p.view, 375, low));
  p.clock.tick(500);
  const t2 = /translate\((-?\d+)px, (-?\d+)px\)/.exec(p.tip.style.transform).slice(1).map(Number), h2 = /translate\((-?\d+)px, (-?\d+)px\)/.exec(p.help.style.transform).slice(1).map(Number);
  assert.deepEqual(h2, [t2[0], t2[1] - 2 - 50], 'directly over it, 2 px');
  assert.ok(h2[1] >= 0 && h2[1] + 50 <= 400 && h2[0] >= 0 && h2[0] + 120 <= 800, 'inside the stage');
  assert.ok(h2[1] + 50 <= t2[1], 'never overlapping');
  body0.getBoundingClientRect = rr;
  // the right edge: held inside
  p.hideChartTip();
  p.help.offsetWidth = 300;
  body0.getBoundingClientRect = () => ({ left: 790, top: 100, width: 150, height: 64, right: 940, bottom: 164 });
  p.carTipMove(p.ev(p.view, 800, 110));
  p.clock.tick(500);
  const h3 = /translate\((-?\d+)px, (-?\d+)px\)/.exec(p.help.style.transform).slice(1).map(Number);
  assert.ok(h3[0] + 300 <= 800 && h3[0] >= 0, 'held inside the stage at its right edge');
});

test('drive round 163: the wait: 500 ms on the same element, a move inside it neither restarts nor cancels, leaving cancels, a new element while it shows is at once', async () => {
  const p = await tipPage(), P = p.PANEL;
  const bar = k => p.readoutKept.shape.bars[k].track.getBoundingClientRect();
  const a = bar('front 1'), b = bar('rear 1');
  const move = (r, dx = 3, dy = 20) => p.carTipMove(p.ev(p.view, r.left + dx, r.top + dy));
  // nothing before 500 ms; at 500 ms the box shows at the mouse's last place
  move(a);
  p.clock.tick(499);
  assert.equal(p.helpShown(), null);
  move(a, 5, 25); // inside the same element: no restart
  p.clock.tick(1);
  assert.deepEqual(p.helpShown(), { title: 'Front left', paras: [BAR1, BAR2] });
  assert.equal(p.help.style.transform, `translate(${p.tipPlace(a.left + 5 - 100, a.top + 25 - 50, 120, 50, 800, 400).map(Math.round).map(v => `${v}px`).join(', ')})`, 'at the last place');
  // it follows the mouse on the element
  move(a, 7, 30);
  assert.equal(p.help.style.transform, `translate(${p.tipPlace(a.left + 7 - 100, a.top + 30 - 50, 120, 50, 800, 400).map(Math.round).map(v => `${v}px`).join(', ')})`);
  // another element while it shows: at once
  move(b);
  assert.deepEqual(p.helpShown(), { title: 'Rear left', paras: [BAR1, BAR2] }, 'no new wait');
  assert.equal(p.clock.timers.size, 0, 'no timer running');
  // off every element: hidden; then an element waits the full delay again
  p.carTipMove(p.ev(p.view, 10, 10));
  assert.equal(p.helpShown(), null);
  move(a);
  p.clock.tick(499);
  assert.equal(p.helpShown(), null, 'a full 500 ms again');
  p.clock.tick(1);
  assert.ok(p.helpShown());
  p.hideChartTip();
  // leaving before 500 ms: nothing shows, also later
  move(a);
  p.clock.tick(300);
  p.carTipMove(p.ev(p.view, 10, 10));
  p.clock.tick(1000);
  assert.equal(p.helpShown(), null);
  assert.equal(p.clock.timers.size, 0);
  // another element before the box showed: a full 500 ms from the second one
  move(a);
  p.clock.tick(400);
  move(b);
  p.clock.tick(499);
  assert.equal(p.helpShown(), null);
  p.clock.tick(1);
  assert.deepEqual(p.helpShown(), { title: 'Rear left', paras: [BAR1, BAR2] });
  p.hideChartTip();
  // each ender ends a running timer
  const enders = { 'a button down': () => p.carTipMove(p.ev(p.view, a.left + 3, a.top + 20, { buttons: 1 })), 'a fold': () => p.hideChartTip('car'),
    'a run loaded or closed': () => p.hideChartTip(), 'the stage left': () => p.hideChartTip('car'), 'the help hidden': () => p.hideChartHelp() };
  for (const [what, end] of Object.entries(enders)) {
    move(a);
    p.clock.tick(200);
    assert.equal(p.clock.timers.size, 1, `${what}: waiting`);
    end();
    assert.equal(p.clock.timers.size, 0, `${what}: the timer ended`);
    p.clock.tick(1000);
    assert.equal(p.helpShown(), null, what);
  }
  // the details closed while the wait is for one of their texts
  p.flags.details = true;
  const head = p.readoutKept.cells.heads[1].getBoundingClientRect();
  move(head, 5, 5);
  p.clock.tick(100);
  p.hideChartHelp('details');
  assert.equal(p.clock.timers.size, 0);
  p.clock.tick(1000);
  assert.equal(p.helpShown(), null);
  // #charttip over the car shows at once while the help box is still waiting
  p.carTipMove(p.ev(p.view, p.O.x + P.carX + 40, p.O.y + P.carY + 30));
  assert.equal(p.tip.hidden, false);
  assert.equal(p.helpShown(), null);
  p.clock.tick(499);
  assert.equal(p.helpShown(), null);
  p.clock.tick(1);
  assert.ok(p.helpShown());
  assert.equal(p.help.hidden, false);
  // the arrow is the car's from the first move, the box's when it shows
  p.hideChartTip();
  move(a);
  assert.equal(p.arrow(), false, 'waiting: still the hand');
  p.clock.tick(500);
  assert.equal(p.arrow(), true);
  assert.equal(HELP_DELAY(), p.HELP_TIP_DELAY_MS);
});

test('drive round 163: one source of the sentences: the help panel\'s lines are as they were, and the tooltips take the same strings', async () => {
  const before = JSON.parse(String.raw`{"rest":["These values are worked out from the car's data and the setup selected here, for the car at rest or as you drag its suspension.",{"head":"Main panel"},"Suspension: how far the wheel has moved from where it rests. + means compressed, − means extended.","The bar next to the number: where the wheel is in its whole travel, droop stop at the bottom, bump stop at the top. The bright line is the wheel now, the thin mark is where it rests.","The inner part of the bar is the stiffness of the spring at the wheel at that height, levers included. Where it gets wider, the spring gets stiffer. The outer part, in the colour of the stops, is the stiffness that a bump stop or a droop stop adds. The two parts have different scales: a stop is many times stiffer than a spring.","Weight: the dot in the car shows where the car's weight is. The bar under the car is the share on the rear tyres and on the front tyres. The bar beside the car is the share on the left tyres and on the right tyres. The thin marks are the shares at rest. Braking moves it to the front, accelerating to the rear. A left turn moves it to the right, a right turn to the left. In a replay the weight is smoothed: it is the share over the half second around the moment shown, so that bumps do not make it jump. The wheels' movement is not smoothed: the bars and the mm numbers show the exact moment.","Trail: while the run plays, the weight dot leaves a dot at each place it has been. Whole stage: the dot's places over the whole stage, faint. Double-click the car to clear the trail.","Wheels: in a replay, a wheel fills toward the front of the car when it spins, and toward the rear when it locks. A wheel filled to its end is 100%: a locked wheel stands still, and a spinning wheel turns twice as fast as the ground under it moves. The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.","Pedals: in a replay, the two bars in the bottom right corner show the brake (red) and the throttle (green). A full bar is a pedal pressed all the way.",{"head":"Details panel"},"Spring: the force of the spring at the wheel. The suspension's levers are taken into account: it is the force in the spring itself × the motion ratio. With Spring only ticked it is the force in the spring itself.","Wheel rate: how stiff the suspension is at the wheel at this moment. It is the stiffness of the spring × the motion ratio², plus a stop when the wheel is on it. Tick Spring only to see the stiffness of the spring itself.","Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops. It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed.","Slip: how much faster or slower the wheel turns than the ground under it moves, in percent of the ground's speed. + in green is spin: the wheel turns faster. − in red is lock: the wheel turns slower. The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.","Tyre: the load on the tyre, and how far that load squashes it.","Stops: the force of a rubber bump stop or droop stop at the wheel. Red is the bump stop, cyan is the droop stop. The levers are taken into account as for the spring force.","Anti-roll bars: what each bar pushes with. It comes from the difference between the left and the right wheel.","kg is the weight of that many kilograms. Tick kN for kilonewtons.","The dampers' forces are not shown."],"run":["In a replay the game recorded two of these values: how far each spring is compressed, and the load on each tyre.",["The rest is worked out from them with the setup selected here: the travel from rest, the spring force, the stops and the anti-roll bars. They are right only with the setup you drove. ",{"strong":"That is why it is very important to select the correct setup."}],{"head":"Main panel"},"Suspension: how far the wheel has moved from where it rests. + means compressed, − means extended.","The bar next to the number: where the wheel is in its whole travel, droop stop at the bottom, bump stop at the top. The bright line is the wheel now, the thin mark is where it rests.","The inner part of the bar is the stiffness of the spring at the wheel at that height, levers included. Where it gets wider, the spring gets stiffer. The outer part, in the colour of the stops, is the stiffness that a bump stop or a droop stop adds. The two parts have different scales: a stop is many times stiffer than a spring.","Weight: the dot in the car shows where the car's weight is. The bar under the car is the share on the rear tyres and on the front tyres. The bar beside the car is the share on the left tyres and on the right tyres. The thin marks are the shares at rest. Braking moves it to the front, accelerating to the rear. A left turn moves it to the right, a right turn to the left. In a replay the weight is smoothed: it is the share over the half second around the moment shown, so that bumps do not make it jump. The wheels' movement is not smoothed: the bars and the mm numbers show the exact moment.","Trail: while the run plays, the weight dot leaves a dot at each place it has been. Whole stage: the dot's places over the whole stage, faint. Double-click the car to clear the trail.","Wheels: in a replay, a wheel fills toward the front of the car when it spins, and toward the rear when it locks. A wheel filled to its end is 100%: a locked wheel stands still, and a spinning wheel turns twice as fast as the ground under it moves. The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.","Pedals: in a replay, the two bars in the bottom right corner show the brake (red) and the throttle (green). A full bar is a pedal pressed all the way.",{"head":"Details panel"},"Spring: the force of the spring at the wheel. The suspension's levers are taken into account: it is the force in the spring itself × the motion ratio. With Spring only ticked it is the force in the spring itself.","Wheel rate: how stiff the suspension is at the wheel at this moment. It is the stiffness of the spring × the motion ratio², plus a stop when the wheel is on it. Tick Spring only to see the stiffness of the spring itself.","Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops. It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed.","Slip: how much faster or slower the wheel turns than the ground under it moves, in percent of the ground's speed. + in green is spin: the wheel turns faster. − in red is lock: the wheel turns slower. The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.","Tyre: the load on the tyre, and how far that load squashes it.","Stops: the force of a rubber bump stop or droop stop at the wheel. Red is the bump stop, cyan is the droop stop. The levers are taken into account as for the spring force.","Anti-roll bars: what each bar pushes with. It comes from the difference between the left and the right wheel.","kg is the weight of that many kilograms. Tick kN for kilonewtons.","The dampers' forces are not shown."]}`);
  for (const mode of ['rest', 'run']) assert.deepEqual(JSON.parse(JSON.stringify(readoutHelp(mode))), before[mode], mode);
  const p = await tipPage(), T = p.readoutTexts(), lines = readoutHelp('run').map(helpText);
  for (const t of [T.suspension, T.travelBar, T.stiffBar, T.weight, T.trail, T.wheels, T.pedals, T.spring, T.wheelRate, T.springStiff, T.slip, T.tyre, T.stops, T.arbs]) {
    assert.ok(lines.includes(t), t);
  }
  assert.equal(T.weightDot, WEIGHT1);
  assert.ok(T.weight.startsWith(`${T.weightDot.split(' Braking')[0]}`));
  // the tooltips' texts are those strings
  const centre = el => { const r = el.getBoundingClientRect(); return [r.left - p.O.x + r.width / 2, r.top - p.O.y + r.height / 2]; };
  assert.deepEqual(hoverHelp(p, ...centre(p.readoutKept.shape.bars['rear -1'].track)).paras, [T.travelBar, T.stiffBar]);
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, ...centre(p.readoutKept.shape.bars['rear -1'].num)).paras, [T.suspension]);
  p.hideChartTip();
  p.flags.details = true;
  assert.deepEqual(hoverHelp(p, ...centre(p.readoutKept.cells.arb)).paras, [T.arbs]);
  // the page defines each sentence once: the tooltips' code has no text of its own but the lights'
  const code = shown(body('helpAt'));
  assert.ok(!/tr\(|'[A-Z][a-z]+[^']* [^']*'/.test(code.replace(/key: `[^`]*`|'wheels'|'pedals'|'long'|'lat'|'arbs'|'main'|'details'|'(?:bump|droop|trail|bare|run|rest)'/g, '')), 'no text of its own in helpAt');
  assert.ok(!/average/i.test(shown(body('readoutTexts'))));
});

const KEYS164 = 756; // drive round 164 (fix round 3: and the smoothing sentence): 707 less the four texts that went (Stiffness, its help line, bump {0}, droop {0}) and the nine new ones; task 7 (S2): 724 less the three of the old run save and the nine of the new one; task 8 (S3): the four texts of the runs folder's list, and (fix round 1) the app's failure to hand over a file; and the two of the note beside the language switcher; task 2 of the MCP plan: less the sentence of the spin's floor of 20 km/h; and the sentence that only the slides between the start and the finish count; task 39 (fix round 2): the hit arrow's four sentences; task 42: Copy the file name, and (fix round 1) Copied!; task 45: the grip's title and its label (Drag to change the order, Change the order of {0}: up and down arrow keys); task 49: the three refusals of a move (Not moved: the game is running., Close the game, then move it again., Not moved: {0}); the reference setup: its ten new texts (the checkbox's title, Reference: {0}, Remove the reference, {0} (reference), the four sentences of the weight's help, touching, {0}%, topped out, {0} N) less the eight of the measurements once beside the setup values; the Gearing calculator tab: Gearing calculator in the place of Gearing, the list's Open the Setups tab to list them., and the Gearbox heading's Go to the gearing calculator; the bar about the Gearing calculator tab: its five texts less the two of the bar about the Setups tab; the top of the Setups page: the companion line's MCP sentence and It is free and open source. in the place of It is free., and the save file in the list (Connect the companion app to list them., the fallback, its link, its development-mode form and the four lines of an open file) in the place of the header's six (Open save file, its hint, the four Save file lines) and the list's two old hints
test('drive round 163: the two new texts of the lights are in both language files, and nothing else of the help is new', () => {
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8')), ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  assert.equal(es[BUMP_LIGHT], 'Luz del tope de compresión: rojo tenue cuando la rueda está sobre su tope de compresión, rojo vivo cuando el tope está comprimido al máximo.');
  assert.equal(es[DROOP_LIGHT], 'Luz del tope de extensión: cian pálido mientras el muelle está suelto, cian vivo cuando la rueda está sobre su tope de extensión.');
  assert.equal(ja[BUMP_LIGHT], 'バンプストップのランプ：ホイールがバンプストップに当たっていると暗い赤、バンプストップが限界まで縮むと明るい赤になります。');
  assert.equal(ja[DROOP_LIGHT], 'ドループストップのランプ：スプリングに遊びがある間は淡いシアン、ホイールがドループストップに当たると明るいシアンになります。');
  assert.equal(Object.keys(es).length, KEYS164);
  assert.equal(Object.keys(ja).length, KEYS164);
  // no event is sent by the help box
  assert.ok(!/trackEvent/.test(src.slice(src.indexOf('drive round 163: the help box on the panel of values'), src.indexOf('The map: the line driven'))));
});

test('drive round 163 fix 1: a press on the stage, through the listener the layout adds, ends a running wait and hides the box', async () => {
  const p = await tipPage();
  const line = /\$\('\.viewstage'\)\.addEventListener\('pointerdown', (\w+), \{ passive: true \}\);/.exec(body('layout'));
  assert.ok(line, 'a passive pointerdown listener on the stage');
  assert.equal(line[1], 'chartHelpPress');
  const press = p.chartHelpPress, r = p.readoutKept.shape.bars['front 1'].track.getBoundingClientRect();
  const move = () => p.carTipMove(p.ev(p.view, r.left + 3, r.top + 20));
  move();
  p.clock.tick(200);
  press(p.ev(p.view, r.left + 3, r.top + 20, { buttons: 1 }));
  assert.equal(p.clock.timers.size, 0);
  p.clock.tick(1000);
  assert.equal(p.helpShown(), null);
  move();
  p.clock.tick(499);
  assert.equal(p.helpShown(), null);
  p.clock.tick(1);
  assert.ok(p.helpShown());
  press(p.ev(p.view, r.left + 3, r.top + 20, { buttons: 1 }));
  assert.equal(p.helpShown(), null);
  assert.equal(p.arrow(), false);
  p.carTipMove(p.ev(p.view, p.O.x + p.PANEL.carX + 40, p.O.y + p.PANEL.carY + 30));
  press(p.ev(p.view, p.O.x + p.PANEL.carX + 40, p.O.y + p.PANEL.carY + 30, { buttons: 1 }));
  assert.equal(p.tip.hidden, false, '#charttip is left as it was by a press');
});

// ------------------------------------------------------------------ drive round 164: the stiffness column switches, a shorter Stops column

test('drive round 164: the Spring only checkbox is kept as the Trail one is: "shown" is ticked, anything else is not; a change keeps the choice and draws the panel again', () => {
  assert.match(src, /\nconst SPRINGONLY_KEY = 'acr-setup-studio-springonly';\n/);
  const kept = {}, drawn = [];
  const set = pageFunction('localStorage', 'drawReadout', 'lastReadout', `const SPRINGONLY_KEY = 'acr-setup-studio-springonly';\n${body('setSpringOnly')}\nreturn setSpringOnly;`)(
    { setItem: (k, v) => { kept[k] = v; } }, (...a) => drawn.push(a), ['snap', 'arb', 0.4, 0.6]);
  set(true);
  assert.deepEqual(kept, { 'acr-setup-studio-springonly': 'shown' });
  assert.deepEqual(drawn, [['snap', 'arb', 0.4, 0.6]], 'the panel drawn again with the last moment');
  set(false);
  assert.deepEqual(kept, { 'acr-setup-studio-springonly': 'hidden' });
  assert.equal(drawn.length, 2);
  // the layout reads it back as ticked only for 'shown'; the key is used in those two places only
  assert.equal(src.split('SPRINGONLY_KEY').length, 4, 'the constant, the checkbox, the setter');
  assert.ok(!/trackEvent\([^)]*springstiff/i.test(src), 'no event');
});

test('drive round 164: the stops: the droop stop is cyan like its light, greyed with the other cells of a run that does not fit; the bump stop stays red', () => {
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  assert.equal(rule('.simtable td.onstop'), 'color:var(--warn-text);font-weight:600');
  assert.equal(rule('.simtable td.ondroopstop'), 'color:var(--accent-text);font-weight:600');
  assert.ok(css.indexOf('\n.simtable td.ondroopstop{') > css.indexOf('\n.simtable td.onstop{'), 'next to it, after it');
  assert.equal(rule('.readout.offsetup .simtable td.ondroopstop'), 'color:var(--muted-text);font-weight:400');
  assert.equal(rule('.readout.offsetup .simtable td.onstop'), 'color:var(--muted-text);font-weight:400', 'the bump stop\'s as it was');
  // the words are gone: the force alone
  assert.doesNotMatch(src, /tr\('(?:bump|droop) \{0\}'/);
  assert.match(body('drawReadout'), /'ondroopstop'/);
});

test('drive round 164: the help box over the stiffness head: the wheel rate unticked, the spring\'s own ticked, a key of its own for each; over the Stops head the new sentence', async () => {
  const p = await tipPage();
  p.flags.details = true;
  const centre = el => { const r = el.getBoundingClientRect(); return [r.left - p.O.x + r.width / 2, r.top - p.O.y + r.height / 2]; };
  const [h1, h3] = [p.readoutKept.cells.heads[1], p.readoutKept.cells.heads[3]];
  assert.deepEqual(hoverHelp(p, ...centre(h1)), { title: null, paras: [WHEEL_RATE] }, 'unticked');
  const wheelKey = p.helpKey();
  // ticked while the box shows over the head: the next move writes the other text, not the box's old one
  p.els.springonly = { checked: true };
  p.carTipMove(p.ev(p.view, p.O.x + centre(h1)[0] + 1, p.O.y + centre(h1)[1]));
  assert.deepEqual(p.helpShown(), { title: null, paras: [RATE_BOX] });
  assert.notEqual(p.helpKey(), wheelKey, 'its own key');
  p.hideChartTip();
  assert.deepEqual(hoverHelp(p, ...centre(h1)), { title: null, paras: [RATE_BOX] }, 'ticked, from nothing');
  p.hideChartTip();
  // the Spring head: its three sentences unticked, the spring's own text ticked, a key of its own for each
  const h0 = p.readoutKept.cells.heads[0];
  assert.deepEqual(hoverHelp(p, ...centre(h0)), { title: null, paras: [SPRING_BOX] }, 'Spring, ticked');
  const own0 = p.helpKey();
  p.els.springonly = { checked: false };
  p.carTipMove(p.ev(p.view, p.O.x + centre(h0)[0] + 1, p.O.y + centre(h0)[1]));
  assert.deepEqual(p.helpShown(), { title: null, paras: [HEADS[0]] }, 'Spring, unticked, at once');
  assert.notEqual(p.helpKey(), own0);
  p.hideChartTip();
  p.els.springonly = { checked: true };
  // the other heads are the same in both states
  assert.deepEqual(hoverHelp(p, ...centre(h3)), { title: null, paras: [STOPS_HELP] });
  p.hideChartTip();
  p.els.springonly = { checked: false };
  assert.deepEqual(hoverHelp(p, ...centre(h1)), { title: null, paras: [WHEEL_RATE] }, 'unticked again');
  const T = p.readoutTexts();
  assert.deepEqual([T.wheelRate, T.springStiff, T.stops, T.springOwnBox, T.springRateBox], [WHEEL_RATE, SPRING_STIFF, STOPS_HELP, SPRING_BOX, RATE_BOX]);
  // the page reads the checkbox, and the head's text is not in helpAt
  assert.match(body('helpAt'), /\$\('#springonly'\)\?\.checked/);
});

test('drive round 164: both language files hold the new texts, exactly, and not the ones that went', () => {
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8')), ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  const table = [
    ['Shows the spring by itself in the details: its own force and its own stiffness, without the levers of the suspension.', 'Muestra en los detalles el muelle por sí solo: su propia fuerza y su propia rigidez, sin el efecto palanca de la suspensión.', '詳細に、スプリング単体の値を表示します。サスペンションのてこ比を含まない、スプリング自体の力と硬さです。'],
    ['With Spring only ticked it is the force in the spring itself.', 'Con Solo el muelle marcado, es la fuerza en el propio muelle.', '「スプリングのみ」にチェックを入れると、スプリング自体にかかる力を表示します。'],
    ['Spring: the force in the spring itself, without the levers of the suspension.', 'Muelle: la fuerza en el propio muelle, sin el efecto palanca de la suspensión.', 'スプリング：スプリング自体にかかる力です。サスペンションのてこ比は含みません。'],
    ['Untick Spring only to see the force at the wheel.', 'Desmarca Solo el muelle para ver la fuerza en la rueda.', '「スプリングのみ」のチェックを外すと、ホイール位置での力を表示します。'],
    ['Untick Spring only to see the wheel rate.', 'Desmarca Solo el muelle para ver la rigidez en la rueda.', '「スプリングのみ」のチェックを外すと、ホイールレートを表示します。'],
    ['Spring only', 'Solo el muelle', 'スプリングのみ'],
    ['Spring rate', 'Rigidez del muelle', 'スプリング\u200bレート'],
    ['Wheel rate: how stiff the suspension is at the wheel at this moment.', 'Rigidez en la rueda: lo rígida que es la suspensión en la rueda en este momento.', 'ホイールレート：この瞬間のホイール位置でのサスペンションの硬さです。'],
    ['It is the stiffness of the spring × the motion ratio², plus a stop when the wheel is on it.', 'Es la rigidez del muelle × la relación de movimiento², más el tope cuando la rueda está sobre él.', 'スプリングの硬さ × モーションレシオ² に、ホイールがストッパーに当たっているときはストッパーの分を加えた値です。'],
    ['Tick Spring only to see the stiffness of the spring itself.', 'Marca Solo el muelle para ver la rigidez del propio muelle.', '「スプリングのみ」にチェックを入れると、スプリング自体の硬さを表示します。'],
    ['Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops.', 'Rigidez del muelle: la rigidez del propio muelle en este momento, sin el efecto palanca y sin los topes.', 'スプリングレート：この瞬間のスプリング自体の硬さです。てこ比とストッパーは含みません。'],
    ['It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed.', 'Es el valor de rigidez del muelle de la configuración, o más cuando el muelle se endurece al comprimirse.', 'セットアップのスプリングの硬さの値と同じです。縮むほど硬くなるスプリングでは、それより大きくなります。'],
    ['Red is the bump stop, cyan is the droop stop.', 'El rojo es el tope de compresión, el cian es el tope de extensión.', '赤はバンプストップ、シアンはドループストップです。'],
  ];
  for (const [key, e, j] of table) { assert.equal(es[key], e, key); assert.equal(ja[key], j, key); }
  for (const gone of ['Shows the stiffness of the spring itself in the details, in place of the wheel rate.', 'Stiffness', 'bump {0}', 'droop {0}', 'Stiffness: how stiff the suspension is at the wheel at this moment, with the spring, the levers and a stop when the wheel is on it.']) {
    assert.ok(!(gone in es) && !(gone in ja), gone);
  }
  assert.equal(es['Wheel rate'], 'Rigidez en la rueda', 'the existing head');
});

test('drive round 164 (amendment 7): the help box over the Tyre head: the ? panel\'s line, then how the columns add up, in the four states; its key differs with each', async () => {
  const p = await tipPage();
  p.flags.details = true;
  const head = p.readoutKept.cells.heads[2], r = head.getBoundingClientRect(), at = [r.left - p.O.x + r.width / 2, r.top - p.O.y + r.height / 2];
  const TYRE = 'Tyre: the load on the tyre, and how far that load squashes it.';
  const REST = 'With the car at rest: tyre load = spring at wheel + stops + the weight of the wheel itself.';
  const REPLAY = 'In a replay the load is the one the game recorded.';
  const MOVES = 'While the car moves, the dampers and the anti-roll bars add to it, so the columns do not add up.';
  const DAMPERS = "The dampers' forces are not shown.";
  const OWN = 'With Spring only ticked, the first column is the force in the spring itself, not the spring at the wheel.';
  const keys = new Set();
  for (const [run, ticked] of [[false, false], [true, false], [false, true], [true, true]]) {
    p.S.replay = run ? {} : null;
    p.els.springonly = { checked: ticked };
    p.hideChartTip();
    const want = [REST, ...(run ? [REPLAY] : []), MOVES, DAMPERS, ...(ticked ? [OWN] : [])].join(' ');
    assert.deepEqual(hoverHelp(p, ...at), { title: null, paras: [TYRE, want] }, `run ${run}, ticked ${ticked}`);
    keys.add(p.helpKey());
  }
  assert.equal(keys.size, 4, 'a key for each state');
  // the ? panel's Tyre line is as it was in both modes
  for (const mode of ['rest', 'run']) assert.ok(readoutHelp(mode).map(helpText).includes(TYRE));
  assert.ok(!readoutHelp('run').map(helpText).some(l => l.includes('the columns do not add up')), 'help box only');
});

test('drive round 164 (amendment 5): slipCell: spin +35% green, lock with the real minus, 0%, in the air, the cap; headUnits on the heads of three languages', () => {
  const { slipCell, headUnits, headLines } = pageFunction('charUnits', `${constSrc('SLIP_MOST')}${body('slipCell')}\n${body('headBreaks')}\n${body('bestBreak')}\n${body('headUnits')}\n${body('headLines')}\nreturn { slipCell, headUnits, headLines };`)(charUnits);
  assert.deepEqual(slipCell(0.35), { text: '+35%', look: 'spin' });
  assert.deepEqual(slipCell(-0.35), { text: '\u221235%', look: 'lock' });
  assert.deepEqual(slipCell(-1), { text: '\u2212100%', look: 'lock' });
  assert.deepEqual(slipCell(0.004), { text: '0%', look: '' });
  assert.deepEqual(slipCell(-0.004), { text: '0%', look: '' });
  assert.deepEqual(slipCell(-0.006), { text: '\u22121%', look: 'lock' });
  assert.deepEqual(slipCell(Number.NaN), { text: '\u2014', look: '' }, 'a wheel in the air: the dash (the Tyre column keeps the words)');
  assert.deepEqual(slipCell(25), { text: '+999%', look: 'spin' });
  assert.deepEqual(slipCell(-25), { text: '\u2212999%', look: 'lock' });
  // two lines at most: the longer part of the best split, at a space or a U+200B; a head with neither place counts whole
  assert.equal(headUnits('Spring at wheel'), 8);
  assert.equal(headUnits('Spring force'), 6);
  assert.equal(headUnits('Tyre: load, squash'), 11);
  assert.equal(headUnits('Wheel rate'), 5);
  assert.equal(headUnits('Slip'), 4);
  assert.equal(headUnits('Stops'), 5);
  assert.equal(headUnits('Muelle en la rueda'), 9);
  assert.equal(headUnits('Rigidez en la rueda'), 10);
  assert.equal(headUnits('Deslizamiento'), 13);
  assert.equal(headUnits('ホイール位置のスプリング'), 24, 'no place to break: whole, wide characters two units each');
  assert.equal(headUnits('ホイール位置の\u200bスプリング'), 14);
  assert.equal(headUnits('ホイール\u200bレート'), 8);
  assert.equal(headUnits('スリップ'), 8);
  assert.equal(headUnits('スプリングの力'), 14);
  // headLines: one line when the whole head fits; else the two parts of the best split, the space or the U+200B dropped
  assert.deepEqual(headLines('Spring at wheel', 8), ['Spring', 'at wheel']);
  assert.deepEqual(headLines('Spring at wheel', 20), ['Spring at wheel'], 'fits whole');
  assert.deepEqual(headLines('Spring at wheel', 15), ['Spring at wheel'], 'just fits whole');
  assert.deepEqual(headLines('Spring at wheel', 14), ['Spring', 'at wheel']);
  assert.deepEqual(headLines('ホイール位置の\u200bスプリング', 14), ['ホイール位置の', 'スプリング']);
  assert.deepEqual(headLines('ホイール位置の\u200bスプリング', 24), ['ホイール位置のスプリング'], 'whole, the U+200B is never written');
  assert.deepEqual(headLines('スプリングの力', 3), ['スプリングの力'], 'no place to break: one line, however narrow');
  assert.deepEqual(headLines('Deslizamiento', 5), ['Deslizamiento']);
  assert.deepEqual(headLines('a b c d', 3), ['a b', 'c d'], 'two equal splits at the middle: the first of equal ones');
  assert.deepEqual(headLines('ab cd ef', 4), ['ab', 'cd ef'], 'equal longer parts: the first place');
  assert.deepEqual(headLines('Muelle en la rueda', 9), ['Muelle en', 'la rueda']);
});

test('drive round 164 (fix round 3): the slip a moment shows is wheelSlipAround\'s, one call for the four wheels: a slip that alternates record by record reads 0% with no class; the fill and the tooltip take the same value', async () => {
  const { wheelSlipAround } = await import('../js/setups/telemetry.js');
  const { slipCell } = pageFunction('charUnits', `${constSrc('SLIP_MOST')}${body('slipCell')}\nreturn { slipCell };`)(charUnits);
  // a made-up run (task 2: the game's slipRatio): the wheels alternating +20% / -20% record by record
  const run = ratio => {
    const n = 200, t = new Float64Array(n), L = new Float32Array(n * 4), R = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { t[i] = i * 0.005; for (let k = 0; k < 4; k++) { L[i * 4 + k] = 3000; R[i * 4 + k] = ratio(i); } }
    return { n, t, wheelLoad: L, slipRatio: R };
  };
  const cols = run(i => (i % 2 ? 0.2 : -0.2));
  assert.equal(slipCell(wheelSlipAround(cols, 100, 0)[0]).look !== '', true, 'the record\'s own value is coloured');
  for (const v of wheelSlipAround(cols, 100)) assert.deepEqual(slipCell(v), { text: '0%', look: '' });
  // task 2: lock -1 and spin +1 read -100% and +100% as before; a launch's +7.8 reads +780% (under SLIP_MOST); a run without
  // the column shows the dash for all four wheels
  for (const v of wheelSlipAround(run(() => -1), 100)) assert.deepEqual(slipCell(v), { text: '\u2212100%', look: 'lock' });
  for (const v of wheelSlipAround(run(() => 1), 100)) assert.deepEqual(slipCell(v), { text: '+100%', look: 'spin' });
  for (const v of wheelSlipAround(run(() => 7.8), 100)) assert.deepEqual(slipCell(v), { text: '+780%', look: 'spin' });
  const { slipRatio, ...old } = run(() => 0.3);
  assert.ok(slipRatio);
  for (const v of wheelSlipAround(old, 100)) assert.deepEqual(slipCell(v), { text: '\u2014', look: '' });
  // drawMoment: one call for the moment's four wheels, whose value goes to each corner; it reaches the details' cell (drawReadout),
  // the wheel's fill (updatePanel) and the tooltip (carTipAgain) through c.slip, nowhere else
  const d = body('drawMoment');
  assert.equal([...d.matchAll(/wheelSlipAround\(/g)].length, 1);
  assert.ok(d.includes('c.slip = R.cols.slipRatio ? slips[WHEELS.findIndex('));
  assert.ok(!/c\.slip\s*=/.test(src.replace(d, '')), 'no other place gives a corner its slip');
  // the sentence, last in the Slip line and in the wheels' line, in the three languages; no word for an average
  const K = 'The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.';
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8')), ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  assert.equal(es[K], 'El deslizamiento está suavizado durante el medio segundo alrededor del momento mostrado, para que los baches no lo hagan saltar.');
  assert.equal(ja[K], 'スリップはならしています：表示中の瞬間を中心とした0.5秒間の値を示すので、凹凸で数値が跳ねません。');
  assert.ok(!/media|promedio|average/i.test(es[K] + K));
  assert.ok(WHEELS_HELP.endsWith(K) && SLIP_HELP.endsWith(K));
});

test('drive round 164 (amendment 5): the slip colours: spin in the throttle\'s green, lock in the red of the bump stop\'s number, greyed with the other cells; the help box and the keys', () => {
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  assert.equal(rule('.simtable td.spin'), 'color:var(--throttle);font-weight:600');
  assert.equal(rule('.simtable td.lock'), 'color:var(--warn-text);font-weight:600');
  assert.equal(rule('.simtable td.lock'), rule('.simtable td.onstop'), 'the same red as the bump stop\'s number');
  assert.match(css, /\n\.readout\.offsetup \.simtable td\.spin,\.readout\.offsetup \.simtable td\.lock\{color:var\(--muted-text\);font-weight:400\}/);
  const es = JSON.parse(readFileSync(new URL('../lang/es.json', import.meta.url), 'utf8')), ja = JSON.parse(readFileSync(new URL('../lang/ja.json', import.meta.url), 'utf8'));
  const M = '\u2212';
  for (const [k, e, j] of [['Slip', 'Deslizamiento', 'スリップ'],
    ["Slip: how much faster or slower the wheel turns than the ground under it moves, in percent of the ground's speed.", 'Deslizamiento: cuánto más rápido o más lento gira la rueda de lo que se mueve el suelo bajo ella, en porcentaje de la velocidad del suelo.', 'スリップ：ホイールが下の路面より速く、または遅く回る度合いで、路面の速さに対する割合（%）です。'],
    ['+ in green is spin: the wheel turns faster.', '+ en verde es patinaje: la rueda gira más rápido.', '緑の + はスピン：ホイールが路面より速く回っています。'],
    [`${M} in red is lock: the wheel turns slower.`, `${M} en rojo es bloqueo: la rueda gira más lento.`, `赤の ${M} はロック：ホイールが路面より遅く回っています。`],
    ['With the car at rest: tyre load = spring at wheel + stops + the weight of the wheel itself.', 'Con el coche en reposo: carga del neumático = muelle en la rueda + topes + el peso de la propia rueda.', '静止時：タイヤ荷重 = ホイール位置のスプリング + ストッパー + ホイール自体の重さ。'],
    ['In a replay the load is the one the game recorded.', 'En una repetición, la carga es la que registró el juego.', 'リプレイでは、荷重はゲームが記録した値です。'],
    ['While the car moves, the dampers and the anti-roll bars add to it, so the columns do not add up.', 'Mientras el coche se mueve, los amortiguadores y las barras estabilizadoras se suman a ella, así que las columnas no cuadran.', '車が動いている間は、ダンパーとアンチロールバーの力が加わるため、各列の合計とは一致しません。'],
    ['With Spring only ticked, the first column is the force in the spring itself, not the spring at the wheel.', 'Con Solo el muelle marcado, la primera columna es la fuerza en el propio muelle, no el muelle en la rueda.', '「スプリングのみ」にチェックを入れると、最初の列はホイール位置の値ではなく、スプリング自体にかかる力になります。']]) {
    assert.equal(es[k], e, k); assert.equal(ja[k], j, k);
  }
  assert.ok(!('Spin / lock' in es) && !('Spin / lock' in ja) && !('Spring' in es));
  // the wheel's tooltip on the car keeps its words
  assert.ok(es['spin {0}%'] && ja['lock {0}%']);
  assert.match(src, /\$\{WHEEL_LETTERS\[WHEELS\[k\]\.join\(' '\)\]\} \$\{slipText\(parts\.shape\.slip\[k\]\)\}/);
});

test('every run the page shows is made ready in one place (useReplay); what is kept in the browser and saved is what the game sent', () => {
  const u = body('useReplay');
  // first, before anything reads the columns: a run from the app (loadRun), a file, a demo and a kept run all come through here
  assert.match(u, /^\n?function useReplay\([^\n]*\) \{\n\s*cols = readyColumns\(cols\);/);
  for (const f of ['loadRun', 'openRunBytes', 'openDemoRun', 'restoreReplay']) assert.ok(body(f).includes('useReplay({ cols'), f);
  // the browser keeps the columns as sent; a Save writes them as sent too (runfile.js encodeRun takes sentColumns)
  assert.ok(body('keepReplay').includes('cols: sentColumns(R.cols)'));
  assert.ok(!src.includes('readyColumns(') || src.split('readyColumns(').length === 2, 'made ready nowhere else');
  const rf = readFileSync(new URL('../js/setups/runfile.js', import.meta.url), 'utf8');
  assert.match(rf, /export function encodeRun\(\{ cols: given, [^}]*\}\) \{\n\s*const cols = sentColumns\(given\);/);
  // the analysis: the file's columns made ready before the stage is found and cut
  const an = readFileSync(new URL('../js/analysis/run.js', import.meta.url), 'utf8');
  assert.match(an, /all = readyColumns\(decoded\.cols\)/);
});

// ------------------------------------------------------------------ task 42: the loaded run's file name, at the panel's bottom

/**
 * runFileLine, copyRunFile and showCopied on stand-ins: a DOM of plain objects (getElementById finds the newest check
 * mark), the clipboard answering `write(text)` (none: no clipboard), the selection, the timers and a clock logged; the
 * run R is S.replay. -> { line(), R, log, timers, clock, keyboard(on), fire(): runs the newest timer }
 */
function runFileCall({ write = async () => {}, clipboard = true, file = RUN_NAME } = {}) {
  const log = { written: [], selected: [], cleared: 0, hides: 0 }, timers = [], clock = { now: 1000 };
  let current = null, status = null;
  const h = (tag, attrs = {}, ...kids) => {
    const n = { tag, attrs, kids: kids.flat().filter(k => k != null && k !== false), _hidden: attrs.hidden === true };
    Object.defineProperty(n, 'hidden', { get: () => n._hidden, set: v => { if (v && !n._hidden) log.hides++; n._hidden = v; } });
    if (attrs.id === 'runfilecheck') current = n;
    if (attrs.id === 'runfilestatus') status = n;
    return n;
  };
  const R = { file }, S = { replay: R };
  const window = { getSelection: () => ({ selectAllChildren: n => log.selected.push(n) }) };
  const navigator = clipboard ? { clipboard: { writeText: text => { log.written.push(text); return write(text); } } } : {};
  const document = { getElementById: id => ({ runfilecheck: current, runfilestatus: status })[id] ?? null };
  const made = pageFunction('h', 'window', 'navigator', 'setTimeout', 'clearTimeout', 'COPIED_ICON', 'S', 'document', 'Date', 'COPY_ICON',
    `let focusByKeyboard = false;\n${src.match(/const COPIED_MS = [^\n]*\n/)[0]}${src.match(/const COPY_DRAG_PX = [^\n]*\n/)[0]}let copiedTimer = 0;\n`
    + `${src.match(/const copiedLeft = [^\n]*\n/)[0]}${body('runFileLine')}\n${body('copyRunFile')}\n${body('showCopied')}\n`
    + 'return { runFileLine, keyboard: on => { focusByKeyboard = on; } };')(
    h, window, navigator, (fn, ms) => { timers.push({ fn, ms, live: true }); return timers.length; },
    id => { log.cleared++; if (timers[id - 1]) timers[id - 1].live = false; }, '<svg check/>', S, document, { now: () => clock.now }, '<svg copy/>');
  const fire = () => { const t = timers.at(-1); assert.ok(t?.live, 'a live timer'); t.live = false; t.fn(); };
  return { line: (r = R) => made.runFileLine(r), keyboard: made.keyboard, R, S, log, timers, clock, fire };
}
// text: the click area (the copy icon and the name together); name: the name's own text, the part selected
const fileParts = line => ({ text: line.kids[0], icon: line.kids[0].kids[0], name: line.kids[0].kids[1], check: line.kids[1], said: line.kids[2] });
const click = (text, at = [5, 5], to = at, detail = 1) => {
  text.attrs.onpointerdown({ clientX: at[0], clientY: at[1] });
  text.attrs.onclick({ clientX: to[0], clientY: to[1], detail });
};
const keyOn = (text, key) => { const e = { key, prevented: false, preventDefault() { e.prevented = true; } }; text.attrs.onkeydown(e); return e; };
const RUN_NAME = 'Made Up Car - Some Stage - Test 2026-12-17 10-00 3m01.234s.acrdrive';

test('task 42: the file name\'s line: none without a file; else the whole name as text, a click copies it, "Copy the file name" its title, no button', () => {
  const { line } = runFileCall();
  for (const R of [null, {}, { file: null }, { file: '' }]) assert.equal(line(R), null, JSON.stringify(R));
  const el = line();
  assert.deepEqual(el.attrs, { class: 'runfile', id: 'runfile' });
  const { text, icon, name, check, said } = fileParts(el);
  assert.equal(el.kids.length, 3);
  assert.deepEqual([text.attrs.class, text.attrs.id, text.attrs.role, text.attrs.tabindex, text.attrs.title, text.attrs['aria-label']],
    ['runfilebtn', 'runfilebtn', 'button', '0', 'Copy the file name', `Copy the file name: ${RUN_NAME}`]);
  // fix round 2: the copy icon, then the name, both inside the one click area; the icon hidden from readers, the name the only text
  assert.deepEqual(text.kids, [icon, name]);
  assert.deepEqual([icon.tag, icon.attrs, icon.kids], ['span', { class: 'runfilecopy', 'aria-hidden': 'true', html: '<svg copy/>' }, []],
    'no handler, no role, no tab stop of its own');
  assert.deepEqual([name.tag, name.attrs, name.kids], ['span', { class: 'runfilename' }, [RUN_NAME]], 'the whole name, as one text');
  assert.equal(JSON.stringify(el).match(/"role":"button"/g).length, 1, 'one button for a reader');
  assert.equal(JSON.stringify(el).match(/"tabindex"/g).length, 1, 'one tab stop');
  assert.deepEqual([check.attrs.class, check.attrs['aria-hidden'], check.hidden], ['runfilecheck', 'true', true]);
  assert.deepEqual(check.kids.map(k => [k.attrs.class, k.attrs.html ?? k.kids[0]]), [['runfileicon', '<svg check/>'], ['runfileword', 'Copied!']],
    'the mark, then the word');
  assert.deepEqual([said.attrs.class, said.attrs.id, said.attrs.role, said.kids, said.textContent], ['runfilestatus', 'runfilestatus', 'status', [], undefined],
    'a status line for readers, empty when drawn');
  assert.ok(!JSON.stringify(el).includes('"tag":"button"'), 'no button element of its own');
  // the icon is the page's small-icon style: 12 px, thin strokes, currentColor
  assert.match(src, /\nconst COPY_ICON = ICON\('<rect [^\n]*'\);\n/);
  assert.match(src.match(/const ICON = [^\n]*/)[0], /width="12" height="12" fill="none" stroke="currentColor" stroke-width="1\.5"/);
});

test('task 42: a click selects the name and copies exactly it; "✓ Copied!" for 1.5 s, said once to a reader; a drag that starts on it copies nothing', async () => {
  const { line, log, timers, clock, fire } = runFileCall();
  const { text, name, check, said } = fileParts(line());
  click(text);
  await nextTurn();
  assert.deepEqual(log.written, [RUN_NAME], 'exactly the name');
  assert.deepEqual(log.selected, [name], 'and the name selected whole, not the icon');
  assert.equal(check.hidden, false, 'the check mark and its word');
  assert.equal(said.textContent, 'Copied!', 'the status line says it');
  assert.deepEqual(timers.map(t => t.ms), [1500]);
  clock.now += 1500;
  fire();
  assert.equal(check.hidden, true, 'mark and word gone after 1.5 s');
  assert.equal(said.textContent, '', 'and the status line empty again');
  // a press moved further than 4 px before it is let go: a selection, no copy; a small shake is still a click
  click(text, [5, 5], [40, 6]);
  await nextTurn();
  assert.equal(log.written.length, 1, 'no copy after a drag');
  click(text, [5, 5], [7, 7]);
  await nextTurn();
  assert.equal(log.written.length, 2);
});

test('task 42 (fix round 2): a click on the copy icon is a click on the name: it selects the name and copies exactly it', async () => {
  const { line, log, timers } = runFileCall();
  const { text, icon, name, check } = fileParts(line());
  assert.ok(text.kids.includes(icon), 'the icon is inside the click area');
  assert.ok(!Object.keys(icon.attrs).some(k => k.startsWith('on')), 'no click of its own: its click is the area\'s');
  click(text, [1, 5]); // the icon's spot, at the area's left end
  await nextTurn();
  assert.deepEqual(log.written, [RUN_NAME], 'the name, not the icon');
  assert.deepEqual(log.selected, [name], 'only the name selected');
  assert.equal(check.hidden, false);
  assert.equal(timers.length, 1);
});

test('task 42: a press kept from before (let go elsewhere, or cancelled) does not swallow a later click', async () => {
  const { line, log } = runFileCall();
  const { text } = fileParts(line());
  // pressed on the name, let go elsewhere: no click on the name; then a click a reader or the keyboard makes (detail 0, at 0, 0)
  text.attrs.onpointerdown({ clientX: 50, clientY: 50 });
  text.attrs.onclick({ clientX: 0, clientY: 0, detail: 0 });
  await nextTurn();
  assert.equal(log.written.length, 1, 'copied');
  // a touch that ends in pointercancel: the next click counts on its own
  text.attrs.onpointerdown({ clientX: 50, clientY: 50 });
  text.attrs.onpointercancel({});
  text.attrs.onclick({ clientX: 200, clientY: 200, detail: 1 });
  await nextTurn();
  assert.equal(log.written.length, 2, 'copied');
});

test('task 42: two quick copies start the 1.5 s again; the mark goes once, at the end', async () => {
  const { line, log, clock, fire, timers } = runFileCall();
  const { text, check } = fileParts(line());
  click(text);
  await nextTurn();
  clock.now += 600;
  click(text);
  await nextTurn();
  assert.equal(timers.filter(t => t.live).length, 1, 'one timer left');
  assert.equal(timers.at(-1).ms, 1500, 'the whole 1.5 s from the second copy');
  assert.equal(check.hidden, false);
  clock.now += 1500;
  fire();
  assert.equal(check.hidden, true);
  assert.equal(log.hides, 1, 'hidden once');
  assert.equal(log.cleared, 3, 'each copy and the end clear the timer before them');
  assert.equal(timers.filter(t => t.live).length, 0, 'no timer left');
});

test('task 42: the check mark survives a new drawing of the bar within its 1.5 s; the timer never touches the removed line', async () => {
  const { line, clock, fire } = runFileCall();
  const first = fileParts(line());
  click(first.text);
  await nextTurn();
  clock.now += 500;
  const again = fileParts(line()); // renderReplayBar draws the row again
  assert.equal(again.check.hidden, false, 'still shown, 1 s left');
  assert.equal(again.said.textContent, undefined, 'not said a second time');
  clock.now += 1000;
  fire();
  assert.equal(again.check.hidden, true, 'the line on the page: its mark goes at 1.5 s');
  assert.equal(first.check.hidden, false, 'the removed one is not touched');
  assert.equal(fileParts(line()).check.hidden, true, 'a drawing after the 1.5 s has none');
  // another run on screen: a copy of the old one's line draws nothing on the new one
  const other = runFileCall();
  const old = fileParts(other.line());
  other.S.replay = { file: 'Other.acrdrive' };
  const now = fileParts(other.line(other.S.replay));
  click(old.text);
  await nextTurn();
  assert.equal(now.check.hidden, true);
  assert.equal(other.timers.length, 0);
});

test('task 42: when the clipboard refuses, or there is none, the name stays selected and no check mark shows', async () => {
  for (const opts of [{ write: async () => { throw new Error('NotAllowedError'); } }, { clipboard: false }]) {
    const { line, log, timers, R } = runFileCall(opts);
    const { text, name, check, said } = fileParts(line());
    click(text);
    await nextTurn();
    assert.deepEqual(log.selected, [name], 'selected, for Ctrl+C');
    assert.equal(check.hidden, true, 'no mark and no word');
    assert.equal(said.textContent, undefined, 'nothing said');
    assert.deepEqual([timers.length, R.copiedAt], [0, undefined]);
  }
});

test('task 42: by keyboard: Enter or Space copy when the focus came by Tab; after a mouse click Space is the replay\'s (play and pause)', async () => {
  const { keyForReplay } = await import('../js/setups/telemetry.js');
  const { line, log, keyboard } = runFileCall();
  const { text, check } = fileParts(line());
  assert.equal(text.attrs.tabindex, '0');
  // focused by the mouse (a click on the name): the name takes no key, and the replay takes Space, as on any other spot
  keyboard(false);
  for (const key of [' ', 'Enter']) assert.equal(keyOn(text, key).prevented, false, JSON.stringify(key));
  await nextTurn();
  assert.deepEqual(log.written, []);
  assert.equal(keyForReplay({ tag: 'SPAN', type: '', editable: false, inPlayer: false, inDialog: false, byKeyboard: false }), true,
    'Space plays and pauses');
  assert.doesNotMatch(src.slice(src.indexOf("h('div', { class: 'replayctl' }"), src.indexOf("h('div', { class: 'replaychecks'")), /runFileLine/,
    'the name is not among the player\'s controls');
  // focused by Tab: Enter and Space copy (and the page neither scrolls nor plays); other keys do nothing
  keyboard(true);
  assert.equal(keyOn(text, 'a').prevented, false);
  for (const key of ['Enter', ' ']) {
    assert.equal(keyOn(text, key).prevented, true, `${JSON.stringify(key)}: taken`);
    await nextTurn();
  }
  assert.deepEqual(log.written, [RUN_NAME, RUN_NAME]);
  assert.equal(check.hidden, false);
});

/**
 * keepReplay and restoreReplay on stand-ins: the browser's store as a Map under one tab key; useReplay sets S.replay as
 * the page's does (its file through fileNameOnly). -> { keep(R), restore(), S, saved(): the kept value, used }
 */
function keptCall() {
  const kept = new Map(), used = [];
  const S = { game: { replay: { carModel: 'Lancia Stratos HF' } }, replay: null };
  const store = { put: async (k, v) => { kept.set(k, v); }, get: async k => kept.get(k) ?? null, remove: async k => { kept.delete(k); } };
  const only = pageFunction(`${body('fileNameOnly')}\nreturn fileNameOnly;`)();
  const page = pageFunction('S', 'store', 'tabRunKey', 'REPLAY_KEPT_VERSION', 'sentColumns', 'fileNameOnly', 'useReplay', 'appVersionText',
    'readRunSetup', 'renderAll', 'console', `let replayRun = 0;\n${DEMO_PRELUDE()}${body('keepReplay')}\n${body('restoreReplay')}\nreturn { keepReplay, restoreReplay };`)(
    S, store, Promise.resolve('tab'), 7, cols => cols, only,
    (d, o) => { used.push([d, o]); S.replay = { cols: d.cols, run: d.run, file: only(o.file) }; }, v => v, v => v, () => {}, { warn() {} });
  const keep = async R => { S.replay = R; page.keepReplay(); await nextTurn(); };
  return { keep, restore: async () => { S.replay = null; await page.restoreReplay(); }, S, saved: () => kept.get('tab'), used, set: v => kept.set('tab', v) };
}

test('task 42: the name is kept with the kept run and comes back after a reload; a kept run without a name shows no line', async () => {
  const k = keptCall(), { line } = runFileCall();
  const run = { cols: { n: 3 }, run: { track: 'T', started: new Date(2026, 11, 17, 10), app: null }, setup: null };
  await k.keep({ ...run, file: RUN_NAME });
  assert.equal(k.saved().file, RUN_NAME, 'kept with the run');
  await k.restore();
  assert.equal(k.S.replay.file, RUN_NAME);
  assert.equal(fileParts(line(k.S.replay)).name.kids[0], RUN_NAME, 'shown again');
  // never a path, even if one came in
  await k.keep({ ...run, file: 'D:\\Sim\\Runs\\x.acrdrive' });
  assert.equal(k.saved().file, 'x.acrdrive');
  // recorded, a demo: kept without one; kept by an older page: no field at all. No line
  for (const file of [null, undefined]) {
    await k.keep({ ...run, file });
    assert.equal(k.saved().file, null);
    await k.restore();
    assert.equal(line(k.S.replay), null);
  }
  const older = { ...k.saved() };
  delete older.file;
  k.set(older);
  await k.restore();
  assert.equal(k.S.replay.file, null);
  assert.equal(line(k.S.replay), null);
  // the name is a field of the kept run, so it goes and is replaced with it (forgetKeptReplay removes the one value)
  assert.match(body('forgetKeptReplay'), /store\.remove\(key\)/);
});

test('task 42: which name: the picked file\'s, the app folder\'s file\'s; never a folder; none for a recorded run or a demo', async () => {
  const only = pageFunction(`${body('fileNameOnly')}\nreturn fileNameOnly;`)();
  assert.equal(only('a.acrdrive'), 'a.acrdrive');
  assert.equal(only('C:\\Users\\Someone\\Runs\\a b.acrdrive'), 'a b.acrdrive', 'a Windows path: its last part');
  assert.equal(only('/home/someone/runs/a.acrdrive'), 'a.acrdrive');
  for (const v of [null, undefined, '', 'C:\\Runs\\', 3]) assert.equal(only(v), null, String(v));
  assert.match(body('useReplay'), /S\.replay\.file = fileNameOnly\(file\);/);
  const bytes = await runFileBytes();
  const picked = await openRunFileCall(await runState(), { on: false, picked: [{ name: 'Picked one.acrdrive',
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }] });
  await picked.openRunFile();
  assert.equal(picked.log.used[0][1].file, 'Picked one.acrdrive');
  const app = await openRunFileCall(await runState(), { read: async () => bytes });
  await app.openRunFile();
  app.parts().files[1].attrs.onclick();
  await nextTurn();
  assert.equal(app.log.used[0][1].file, RUN_FILES[1].name, 'the name the app lists it under');
  // a recorded run of the list, a demo run: no name given (no line), never runFileName's proposal
  assert.match(body('loadRun'), /useReplay\(\{ cols, run: \{ track: d\.track, started: d\.started, app \} \}\);/);
  assert.match(body('openDemoRun'), /setup: decoded\.setup \}, \{ choose: true \}\);/);
  assert.doesNotMatch(body('runFileLine') + body('useReplay'), /runFileName/);
});

test('task 42: after a save the line shows the name the app answered, kept with the run; an answer without a name: no line; a failed save changes nothing', async () => {
  const S = await runState({ replay: { file: 'Opened.acrdrive', copiedAt: 5 } });
  const r = await saveRunCall(S, { write: async name => ({ name: name.replace('.acrdrive', ' (2).acrdrive'), path: 'p' }) });
  r.saveRun();
  r.parts().input.value = 'My run';
  await r.parts().press();
  assert.equal(S.replay.file, 'My run (2).acrdrive', 'the name the app answered, not the one typed');
  assert.equal(S.replay.copiedAt, null, 'the check mark of the old name goes');
  assert.deepEqual(r.log.fileLines, ['My run (2).acrdrive'], 'the line drawn again once');
  assert.deepEqual(r.log.keptFiles, ['My run (2).acrdrive'], 'kept with the run');
  // an answer with an empty name: the true name is not known, so no line (not the old one)
  const E = await runState({ replay: { file: 'Opened.acrdrive' } });
  const e = await saveRunCall(E, { write: async () => ({ name: '', path: 'p' }) });
  e.saveRun();
  await e.parts().press();
  assert.equal(E.replay.file, null);
  assert.deepEqual(e.log.fileLines, [null]);
  // a failure: the name and the line as they were
  const F = await runState({ replay: { file: 'Opened.acrdrive' } });
  const f = await saveRunCall(F, { write: async () => { const x = new Error('x'); x.code = 'failed'; throw x; } });
  f.saveRun();
  await f.parts().press();
  assert.equal(F.replay.file, 'Opened.acrdrive');
  assert.deepEqual([f.log.fileLines, f.log.keptFiles], [[], []]);
  // showRunFile replaces the line in the row, or takes it away, and draws the check mark from the run
  const row = { kids: [], prepend(n) { this.kids.unshift(n); } }, old = { removed: 0, remove() { this.removed++; } }, copied = [];
  const show = pageFunction('S', 'document', 'runFileLine', 'showCopied', `${body('showRunFile')}\nreturn showRunFile;`);
  const doc = { getElementById: id => ({ replaychecks: row, runfile: old })[id] ?? null };
  const R1 = { file: 'b.acrdrive' };
  show({ replay: R1 }, doc, R => (R?.file ? { line: R.file } : null), R => copied.push(R))();
  assert.deepEqual([old.removed, row.kids, copied], [1, [{ line: 'b.acrdrive' }], [R1]]);
  show({ replay: { file: null } }, doc, () => null, () => {})();
  assert.equal(old.removed, 2);
});

test('task 42: the line is the first thing in the marks\' row; quiet, cut at its end, one click selects it all; never under about 12 characters', () => {
  assert.match(body('renderReplayBar'), /h\('div', \{ class: 'replaychecks', id: 'replaychecks' \},\s*\/\/[^\n]*\n\s*runFileLine\(R\),/);
  const rule = sel => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.()]/g, '\\$&')}\\{([^}]*)\\}`))?.[1] ?? '';
  assert.match(rule('.runfilename'), /user-select:all/);
  assert.match(rule('.runfilename'), /overflow:hidden;text-overflow:ellipsis;white-space:nowrap/);
  assert.match(rule('.runfilebtn'), /color:var\(--muted-text\)/);
  assert.match(rule('.runfile'), /min-width:12ch/);
  assert.match(rule('.runfile'), /flex:1 1 12ch/);
  assert.match(rule('.runfile'), /margin-right:auto/);
  assert.ok(css.includes('\n.replaychecks .exag{flex:none}\n'), 'the checkboxes keep their width');
  assert.match(rule('.runfilecheck'), /^flex:none;.*white-space:nowrap/, 'the word never shrinks or wraps');
  assert.match(rule('.runfilename'), /min-width:0;flex:0 1 auto/, 'the name gives way');
  assert.match(rule('.runfilestatus'), /position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset\(50%\)/);
  // fix round 2: the icon never shrinks and is never selected; a faint wash behind icon and name on hover and on keyboard
  // focus (with the focus ring), from the page's colours in both themes, in padding taken back by an equal negative margin
  assert.match(rule('.runfilecopy'), /^flex:none;display:flex;user-select:none;-webkit-user-select:none$/);
  assert.match(rule('.runfilebtn'), /padding:1px 4px;margin:-1px -4px/);
  assert.match(rule('.runfilebtn'), /cursor:copy/);
  assert.equal(rule('.runfilebtn:hover,.runfilebtn:focus-visible'), 'color:var(--fg);background:var(--accent-wash)');
  assert.match(rule('.runfilebtn:focus-visible'), /outline:2px solid var\(--accent\)/);
  assert.equal((css.match(/--accent-wash:rgba\(/g) ?? []).length, 3, 'the wash is set for the light theme and both dark ones');
  assert.ok(css.includes('\n.replaychecks{display:flex;justify-content:flex-end;align-items:center;height:20px;white-space:nowrap}\n'),
    'the row as it was');
  // with a name the row may wrap: the name first, on a line of its own above the checkboxes where both do not fit
  assert.match(rule('.replaychecks:has(.runfile)'), /height:auto;min-height:20px;flex-wrap:wrap/);
  assert.deepEqual(rule('.replaychecks').match(/height:[^;]*/g), ['height:20px'], 'without a name the row is as before');
});

test('task 42: "Copy the file name" and "Copied!" in the six languages', () => {
  const want = { de: ['Dateinamen kopieren', 'Kopiert!'], es: ['Copiar el nombre del archivo', '¡Copiado!'],
    fr: ['Copier le nom du fichier', 'Copié\u00a0!'], it: ['Copia il nome del file', 'Copiato!'], ja: ['ファイル名をコピー', 'コピーしました'], zh: ['复制文件名', '已复制'] };
  for (const [l, [copy, copied]] of Object.entries(want)) {
    const t = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    assert.equal(t['Copy the file name'], copy, l);
    assert.equal(t['Copied!'], copied, l);
  }
});
