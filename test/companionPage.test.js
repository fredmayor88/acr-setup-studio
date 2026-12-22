// The Setups page's wiring of the companion app (js/setups/page.js), read as text like the
// event-name test does: the page needs a browser to run, these rules do not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/setups/page.js', import.meta.url), 'utf8');

/** A top-level function's source, from `function name(` to its closing brace at column 0. */
function body(name) {
  const m = new RegExp(`\\n(?:async )?function ${name}\\(`).exec(src);
  assert.ok(m, `function ${name} exists`);
  return src.slice(m.index, src.indexOf('\n}\n', m.index) + 2);
}

/** The page's companion section: from its heading to the next section's. */
function section() {
  const start = src.indexOf('// ------------------------------------------------------------------ companion app');
  assert.ok(start > 0, 'the companion section exists');
  return src.slice(start, src.indexOf('// ------------------------------------------------------------------ ', start + 10));
}

/** Anything that touches the companion: its state, its functions, the client. */
const USE = /S\.comp\b|\b(?:connectCompanion|connectOnLoad|refreshOnFocus|disconnectCompanion|companionLine|saveDirect)\(|\bcompanion\.(?:find|status|readSave|writeSave|telemetryIndex|telemetryRecords|runsDir|writeRun|listRuns|readRun)\(|\bsaveThrough\(/;
const SWITCH = /\bCOMPANION\b/;

// and the replay's: its row, the list of runs, loading one
const GATED = ['boot', 'renderStatus', 'needsApp', 'saveClicked', 'saveToGame', 'renderList',
  'renderReplayBar', 'openReplayList', 'loadRun', 'saveRun', 'openRunFile'];

test('the companion line is part of the page, except in development mode', () => {
  assert.match(src, /const COMPANION = !DEV;/);
  assert.ok(!src.includes("has('companion')"), 'no ?companion switch');
  // one client, made only with the switch on
  assert.equal([...src.matchAll(/createCompanion\(/g)].length, 1);
  assert.match(src, /= COMPANION \? createCompanion\(/);
  // each function outside the section that touches the companion checks the switch first
  for (const name of GATED) {
    const b = body(name);
    const first = b.search(USE);
    assert.ok(first > 0, `${name} uses the companion`);
    const sw = b.search(SWITCH);
    assert.ok(sw > 0 && sw < first, `${name} checks COMPANION before it touches the companion`);
  }
  // and nothing else outside the section touches it
  let rest = src.replace(section(), '');
  for (const name of GATED) rest = rest.replace(body(name), '');
  assert.doesNotMatch(rest, USE);
});

test('a Connect that meets the browser\'s prompt reads the permission again and waits for the answer', () => {
  // the prompt shows on the click's first request, so the permission is known only after find();
  // connectFailure (tested in companion.test.js) turns it into the state
  const b = body('connectCompanion');
  const caught = b.slice(b.indexOf('} catch (e) {'));
  assert.match(caught, /click && e\.code === 'unreachable' \? await permissionState\(navigator\.permissions\)/);
  assert.match(caught, /connectFailure\(\{ code: e\.code, click, before, after \}\)/);
  assert.match(caught, /if \(next === 'asking'\) watchAsking\(run\);/);
  // while asking, the permission's change event connects (granted) or blocks (denied)
  const w = body('watchAsking');
  assert.match(w, /watchPermission\(navigator\.permissions,/);
  assert.match(w, /state === 'granted'\) \{ unwatch\(\); connectCompanion\(\{ click: true \}\); \}/);
  assert.match(w, /state === 'denied'\) \{ unwatch\(\); S\.comp\.state = 'blocked';/);
  // and the listener goes when the state leaves 'asking': a new Connect, or Disconnect
  assert.match(b, /const run = \+\+compRun;\n  unwatch\(\);/);
  assert.match(body('disconnectCompanion'), /unwatch\(\);/);
});

test('only an app that does not answer is missing or lost', () => {
  // the app's own failures and a file the page cannot read are shown while connected
  const apply = body('applyCompanion');
  assert.match(apply, /this page cannot read the game's setups file/);
  assert.match(apply, /got\.failed/);
  for (const name of ['connectCompanion', 'refreshOnFocus']) {
    const caught = body(name).slice(body(name).indexOf('} catch (e) {'));
    assert.match(caught, /e\.code === 'unreachable'/, `${name} tells unreachable apart`);
    assert.match(caught, /\{ failed: e \}/, `${name} keeps the app's failure`);
  }
  assert.match(body('refreshOnFocus'), /if \(e\.code === 'unreachable'\) \{ await loseCompanion\(\);/);
  // on save, only unreachable drops the connection; every refusal gets its sentence
  const save = body('saveDirect').slice(body('saveDirect').indexOf('} catch (e) {'));
  assert.equal([...save.matchAll(/loseCompanion\(/g)].length, 1);
  assert.match(save, /if \(e\.code === 'unreachable'\) \{/);
  assert.match(save, /say\(msg, refusalText\(e, !!replace\), true\);/);
});

test('a refresh that finishes after Disconnect, a save or a newer refresh applies nothing', () => {
  for (const name of ['connectCompanion', 'refreshOnFocus']) {
    assert.match(body(name), /const run = \+\+compRun;/);
    assert.match(body(name), /if \(run !== compRun/);
  }
  for (const name of ['disconnectCompanion', 'loseCompanion', 'saveDirect']) assert.match(body(name), /compRun\+\+;/);
  // a focus with the file unchanged reads nothing and re-renders nothing (an open select stays open)
  assert.match(body('readCompanion'), /if \(!saveChanged\(status, etag\)\) return \{ status \};/);
  assert.match(body('refreshOnFocus'), /readCompanion\(S\.comp\.etag\)/);
});

test('a save takes its template by identity, and Close keeps the picked file when closing the game\'s copy', () => {
  const b = body('saveDirect');
  assert.match(b, /const template = templateIn\(base\);/);
  assert.match(b, /withSetup\(base, template,/);
  assert.match(b, /sameNamed\(base, S\.data\.saveId, name, template\)/);
  assert.doesNotMatch(src, /S\.current\.index/);
  assert.match(body('closeSaveFile'), /if \(!fromGame\) store\.remove\('save'\)/);
});

test('the save dialog sends one save at a time', () => {
  const b = body('openSaveDialog');
  assert.match(b, /if \(submit\.disabled\) return;/);
  assert.match(b, /submit\.disabled = true;/);
  assert.match(b, /finally \{\n?\s*submit\.disabled = false;/);
});

test('Disconnect leaves a setup of the game\'s file the way Close does', () => {
  const b = body('disconnectCompanion');
  const pickAt = b.indexOf("pick({ kind: 'default', key: S.data.setups[0].name });");
  assert.ok(pickAt > 0 && pickAt < b.indexOf('localStorage.removeItem(COMPANION_KEY)'));
  assert.match(b, /if \(S\.current\.kind === 'save'\) return;/);
});

test('a lost connection keeps the game file as last read and closes the save dialog', () => {
  const b = body('loseCompanion');
  // the picked file can be weeks older than the game's: only a fallback when no game file was read
  assert.match(b, /if \(!S\.saveFile\?\.fromGame\) await restoreSave\(\);/);
  assert.equal([...b.matchAll(/restoreSave\(/g)].length, 1);
  // the open dialog was for saving into the game, which the page cannot do without the app
  assert.match(b, /document\.querySelector\('dialog\.savedlg'\)\?\.close\(\)/);
  // Disconnect still goes back to the picked file
  assert.match(body('disconnectCompanion'), /await restoreSave\(\);/);
});

test('the page never contacts the app on load unless it connected before and the permission is granted', () => {
  // one key for both tabs (the Gearing calculator tab's list looks for the app by it too)
  assert.match(readFileSync(new URL('../js/setups/setupList.js', import.meta.url), 'utf8'), /\nexport const COMPANION_KEY = 'acr-setup-studio-companion';/);
  assert.match(src, /import \{[^}]*\bCOMPANION_KEY\b[^}]*\} from '\.\/setupList\.js';/);
  assert.doesNotMatch(src, /'acr-setup-studio-companion'/);
  const b = body('boot');
  const connect = b.indexOf('connectOnLoad(kept)');
  assert.ok(connect > 0, 'boot connects');
  const remembered = b.indexOf("localStorage.getItem(COMPANION_KEY) === '1'");
  assert.ok(remembered > 0 && remembered < connect, 'boot reads the remembered connection first');
  // in the background, after the first render: the page never waits for the app to show
  assert.ok(b.lastIndexOf('renderAll();') < connect, 'boot renders before it connects');
  assert.doesNotMatch(b, /await connectOnLoad/);
  const load = body('connectOnLoad');
  const at = load.indexOf('connectCompanion({ click: false })');
  assert.ok(at > 0);
  // 'prompt' is never asked on load, except where the browser never asks anyway (served from this PC): connectsOnLoad
  assert.ok(load.includes('if (!connectsOnLoad(await permissionState(navigator.permissions), location.hostname)) return;'));
  assert.ok(!load.includes("['granted', 'unknown'].includes("));
  const asked = load.indexOf('connectsOnLoad(await permissionState(navigator.permissions), location.hostname)');
  assert.ok(asked > 0 && asked < at, 'connectOnLoad checks the permission first');
  // the other ways in: a click on Connect, and the visitor's Allow on the prompt that click opened
  const clicks = [...src.matchAll(/connectCompanion\(\{ click: true \}\)/g)];
  assert.equal(clicks.length, 2);
  assert.match(src, /onclick: \(\) => connectCompanion\(\{ click: true \}\)/);
  assert.match(body('watchAsking'), /connectCompanion\(\{ click: true \}\)/);
});

test('a connection made on load does not replace a setup changed since the page showed', () => {
  const load = body('connectOnLoad');
  const shown = load.indexOf('const shown = { current: S.current, values: S.current?.values, compound: S.compound };');
  assert.ok(shown > 0 && shown < load.indexOf('await '), 'what was shown is noted before anything is awaited');
  assert.match(load, /S\.current === shown\.current && S\.current\.values === shown\.values && S\.compound === shown\.compound/);
  assert.match(load, /restoreCurrent\(kept\);/);
});

test('a save calls showSaved once the new file is in use; it is not pick()', () => {
  const b = body('saveDirect');
  const use = b.lastIndexOf('useSave(bytes,');
  const show = b.indexOf('showSaved(now.getTime() + name);');
  assert.ok(use > 0 && show > use && b.indexOf('S.saved = sentences(') > show, 'saveDirect calls showSaved after useSave, before the message');
  // not pick(): the edits are in the saved setup, so there is nothing to confirm, and the message
  // about the save stays. (That the page then shows the setup is checked in a browser.)
  const s = body('showSaved');
  assert.doesNotMatch(s, /\bpick\(|confirm\(|S\.saved\b/);
  // task 49: by the time and name it was written with, not by its place in the file (run in setupsPageText.test.js)
  assert.match(b, /const now = new Date\(\);[^\n]*\n  try \{/);
  assert.match(b, /replace: old \?\? undefined \}, now\);/);
  assert.doesNotMatch(s, /\.index\b/);
  assert.match(s, /if \(!S\.mine\.some\(s => s\.time\.getTime\(\) \+ s\.name === key\)\) return;/);
  assert.match(s, /base: \{ \.\.\.own\.values \}/);
  // the save is done: a failed switch is not a failed save
  assert.match(s, /function showSaved\(key\) \{\n  try \{/);
  assert.match(s, /\} catch \(e\) \{\n    console\.warn\(/);
});

test('saving goes only through the companion app: the page never downloads the save file', () => {
  for (const gone of ['download(', 'Save and download', 'downloaded', "'setups-save'"]) {
    assert.ok(!src.includes(gone), `no ${gone}`);
  }
  // task 7 (S2): a saved run goes through the app as well, into its runs folder: nothing is a download
  assert.ok(!src.includes('URL.createObjectURL'), 'no download anywhere');
  assert.ok(body('saveRun').includes('companion.writeRun('), 'the run file is written by the app');
  assert.match(body('saveToGame'), /return saveDirect\(/);
  assert.match(body('openSaveDialog'), /h\('button', \{ type: 'submit', class: 'act' \}, tr\('Save'\)\)/);
  assert.match(src, /const STOPPED = sentences\(tr\('The companion app stopped answering\.'\), tr\('Start it again, then press Connect\.'\)\);/);
});

test('Save setup… is there whenever a setup is, and without the app says why instead of opening the dialog', () => {
  const status = body('renderStatus');
  // the file picker is for reading, and is the list's now (under Your setups, while not connected): one way to open it in every mode
  assert.ok(!status.includes('openSaveFile'));
  assert.ok(body('saveFileLines').includes("withNodes(tr('No companion app? {0} instead: {1} in {2}'), open, name, path)"));
  assert.match(body('renderList'), /\.\.\.\(connected \? \[\] : saveFileLines\(\)\), own\)\);/);
  assert.match(status, /el\.replaceChildren\(COMPANION \? companionLine\(saveAs\) : h\('div', \{ class: 'conn' \}, saveAs\)\);/);
  assert.match(status, /const saveAs = S\.current && h\('span', \{ class: 'saveas' \},/);
  assert.match(status, /onclick: saveClicked \}, tr\('Save setup…'\)\)/);
  assert.doesNotMatch(src, /onclick: openSaveDialog/);
  // the reason is not shown as a save (green)
  assert.ok(status.includes("class: 'savemsg' + (!S.saved ? '' : S.savedKind === 'need' ? ' need' : S.savedKind === 'bad' ? ' bad' : ' good')"));
  assert.ok(body('saveClicked').includes("S.saved = needsApp(); S.savedKind = 'need';"), 'the reason is stored as a notice');
  // three reasons: development mode, no app, and the browser in the way (the visitor has the app)
  assert.ok(src.includes("dev: tr('Development mode reads the save file but never writes it.'),"));
  assert.ok(src.includes("app: sentences(tr('Saving a setup needs the companion app.'), tr('Get the app, start it, then press Connect.')),"));
  assert.ok(src.includes("browser: tr('Saving a setup needs the companion app connected: see the line at the top.'),"));
  const why = body('needsApp');
  assert.match(why, /if \(!COMPANION\) return NO_SAVE\.dev;/);
  assert.match(why, /S\.comp\.state === 'asking' \|\| S\.comp\.state === 'blocked' \? NO_SAVE\.browser : NO_SAVE\.app;/);
  // not connected: the reason, and a return before the dialog is built
  const b = body('saveClicked');
  const check = b.indexOf("if (!(COMPANION && S.comp.state === 'connected')) {");
  const say = b.indexOf('S.saved = needsApp();');
  const ret = b.indexOf('return;');
  const open = b.indexOf('openSaveDialog();');
  assert.ok(check > 0 && say > check && ret > say && open > ret, 'saveClicked returns before openSaveDialog');
  assert.doesNotMatch(b.slice(0, open), /savedlg|showModal/);
});

test('not connected, the companion line offers Get the app first and Connect second', () => {
  const b = body('companionLine');
  // three sentences, each its own key
  assert.match(b, /const intro = sentences\(tr\('The companion app saves your setups straight into the game and records your runs, so you can replay and analyse them here\.'\),\n\s*tr\('The app also has an MCP server: ask Claude or ChatGPT about your runs and let it save a setup into the game\.'\),\n\s*tr\('It is free and open source\.'\)\);/);
  // the link is made in one place (the line under a run's timeline uses it too, in its ordinary look)
  assert.ok(body('getAppLink').includes("h('a', { class: cls, href: GET_APP, target: '_blank', rel: 'noopener'," +
    " onclick: () => trackEvent('setups-companion-get') }, tr('Get the app'))"));
  const get = b.indexOf("getAppLink('btn-fill'),");
  const connect = b.indexOf("h('button', { type: 'button', class: 'btn-outline', disabled: state === 'connecting',", get);
  assert.ok(get > 0 && connect > get, 'Get the app, then Connect');
  assert.ok(!b.includes("'·'"), 'no · between them');
  assert.match(b.slice(connect), /^[^\n]*\n\s*onclick: \(\) => connectCompanion\(\{ click: true \}\) \}, tr\('Connect'\)\),\n\s*saveAs\);/);
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  assert.match(css, /a\.act\{text-decoration:none\}/);
  // Connect is disabled while an attempt runs: it must look it, like the page's other disabled buttons
  assert.match(css, /\.btn-outline:disabled\{opacity:\.4;cursor:default\}/);
  assert.match(css, /\.linkbtn:disabled\{opacity:\.4;cursor:default\}/);
});

test('the setups header: its new texts are in all six language files, the ones that went are in none', () => {
  const added = ['The app also has an MCP server: ask Claude or ChatGPT about your runs and let it save a setup into the game.',
    'It is free and open source.', 'Connect the companion app to list them.', 'No companion app? {0} instead: {1} in {2}', 'Open your save file',
    '{0} to list them: {1} in {2}', 'From your save file: {0} setup', 'From your save file: {0} setups',
    'From your save file: {0} setup (file from {1})', 'From your save file: {0} setups (file from {1})'];
  const gone = ['It is free.', 'Open save file', 'To list your setups: use the companion app, or open {0} in {1}.',
    'Save file: {0} setup of this car', 'Save file: {0} setups of this car', 'Save file: {0} setup of this car (file from {1})',
    'Save file: {0} setups of this car (file from {1})', 'Connect the companion app, or open your save file above, to list them.',
    'Open your save file above to list them.'];
  for (const key of added) assert.ok(src.includes(`tr('${key}'`), `the page uses ${key}`);
  for (const key of gone) assert.ok(!src.includes(`'${key}'`), `the page no longer uses ${key}`);
  for (const l of ['de', 'es', 'fr', 'it', 'ja', 'zh']) {
    const lang = JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url), 'utf8'));
    for (const key of added) {
      assert.ok(lang[key], `${l}: ${key}`);
      for (const p of key.match(/\{\d\}/g) ?? []) assert.ok(lang[key].includes(p), `${l}: ${key} keeps ${p}`);
    }
    for (const key of gone) assert.ok(!(key in lang), `${l}: ${key} removed`);
    // the names stay as they are
    assert.match(lang[added[0]], /MCP/);
    assert.match(lang[added[0]], /Claude/);
    assert.match(lang[added[0]], /ChatGPT/);
  }
});

test('drive round 143: the tiles of Your setups get a rename and a delete button, only while the page can write the game\'s file', () => {
  const list = body('renderList');
  // offered on the player's own setups only: the one place the actions are built is the own setups' map
  assert.equal([...list.matchAll(/editable \?/g)].length, 1);
  assert.match(list, /const editable = canEditList\(\);/);
  // (task 49: in the order of the game's file)
  assert.match(list, /const mine = ownInOrder\(\)\.map\(s => \{[\s\S]*editable \? \[rowAction\('rename'[\s\S]*rowAction\('delete'/);
  assert.match(list, /const fromLink = S\.links\.map\(e => item\(\{ kind: 'link', key: e\.key \}, e\.name, tr\('From a link'\)\)\);/);
  assert.match(list, /const fromRun = runEntries\(\)\.map\(e => item\(\{ kind: 'run', key: e\.key \}, e\.name, tr\('From the run file'\)\)\);/);
  // the line under a default's name and the tile itself are setupList.js's, which the Gearing calculator tab draws with too
  assert.match(list, /const defaults = S\.data\.setups\.map\(s => item\(\{ kind: 'default', key: s\.name \}, shownName\([^\n]*\n\s*defaultLine\(S\.data\)\)\);/);
  assert.match(list, /return tile\(h, \{ title, sub, warn, on, actions, cls, key, onpointerdown: [^\n]*\n\s*onpick: /);
  // a sibling of the tile's button inside the li, never a button inside a button
  const shared = readFileSync(new URL('../js/setups/setupList.js', import.meta.url), 'utf8');
  assert.match(shared, /h\('li', \{ class: cls\.filter\(Boolean\)\.join\(' '\) \|\| null, [^\n]*\},\s*h\('button', \{ type: 'button'[\s\S]*warn && h\('span', \{ class: 'w' \}, warn\)\), \.\.\.actions\)/);
  assert.match(shared, /export const defaultLine = data => `\$\{tr\('Game default'\)\} · ACR \$\{data\.gameVersion\}`;/);
  assert.match(list, /\{ cls: \[ordered && 'ordered', editable && 'editable'\], key: ordered \? key : null \}/);
  // connected, and the list is the game's file (not one picked by hand)
  assert.match(src, /\nconst canEditList = \(\) => COMPANION && S\.comp\.state === 'connected' && Boolean\(S\.saveFile\?\.fromGame\);/);
  // small inline svg in the text's colour: no emoji, no image file
  assert.match(src, /stroke="currentColor"/);
  assert.match(src, /width="12" height="12"/); // (round 148 part C: 12 px, was 14)
  assert.doesNotMatch(body('renderList'), /\.png|\.svg|<img/);
  assert.match(list, /type: 'button', class: `rowact \$\{kind\}`, title: label, 'aria-label': label, html: icon, onclick/);
});

test('drive round 143: the buttons\' look: at the tile\'s top right, muted, the warning colour or the accent on hover and focus, a focus ring, nothing when the list is collapsed', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  assert.match(css, /\.setlist li\.editable\{position:relative\}/);
  assert.match(css, /\.setlist li \.rowact\{position:absolute;top:5px;/);
  assert.match(css, /color:var\(--muted-text\)/);
  assert.match(css, /\.setlist li \.rowact\.delete:hover,\.setlist li \.rowact\.delete:focus-visible\{color:var\(--warn-text\)/);
  assert.match(css, /\.setlist li \.rowact\.rename:hover,\.setlist li \.rowact\.rename:focus-visible\{color:var\(--accent-text\)/);
  assert.match(css, /\.setlist li \.rowact:focus-visible\{outline:2px solid var\(--accent\);outline-offset:1px\}/);
  // the tile's name line keeps clear of the two buttons; the other lines use the tile's full width (round 141 part E)
  assert.match(css, /\.setlist li\.editable \.t\{padding-right:\d+px\}/);
  assert.doesNotMatch(css, /\.setlist li\.editable>button:not\(\.rowact\)/);
  // the list body, buttons included, is hidden when collapsed
  assert.match(css, /\.setgrid\.collapsed \.listbody\{display:none\}/);
});

test('drive round 141 part E: the two buttons are dim at rest, stronger over the tile, in its focus and on the selected tile, full on their own hover and focus', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  // at rest: the muted colour at .35, with a short transition on opacity and colour
  const rest = rule('.setlist li .rowact');
  assert.match(rest, /color:var\(--muted-text\)/);
  assert.match(rest, /opacity:\.35/);
  assert.match(rest, /transition:opacity \.12s,color \.12s/);
  // over the tile (the li), with the focus inside it, and on the selected tile: .7
  const tile = rule('.setlist li:hover .rowact,.setlist li:focus-within .rowact,.setlist li button.on~.rowact');
  assert.match(tile, /^opacity:\.7$/);
  // their own hover and focus: full strength, today's colours (these rules are the more specific, so they win on a selected tile too)
  assert.match(rule('.setlist li .rowact.rename:hover,.setlist li .rowact.rename:focus-visible'), /^color:var\(--accent-text\);border-color:transparent;opacity:1$/);
  assert.match(rule('.setlist li .rowact.delete:hover,.setlist li .rowact.delete:focus-visible'), /^color:var\(--warn-text\);border-color:transparent;opacity:1$/);
  // the room for the icons is on the name line only; the stage line and the warning line keep the full width
  assert.match(rule('.setlist li.editable .t'), /^padding-right:72px$/); // (round 148 part C: 50, was 56; the reference checkbox: 72)
  assert.doesNotMatch(css, /\.setlist \.[sw]\{[^}]*padding-right/);
  // size and place of the buttons (round 148 part C: 20 px, was 22): top 5, 27 px and 49 px from the right (one place left of
  // the reference checkbox, at 5 px)
  assert.match(rest, /position:absolute;top:5px;width:20px;height:20px/);
  assert.match(css, /\.setlist li \.rowact\.delete\{right:27px\}/);
  assert.match(css, /\.setlist li \.rowact\.rename\{right:49px\}/);
  assert.match(css, /\.setlist li \.rowact\.refbox\{right:5px\}/);
});

test('drive round 143: delete and rename write only through the app, one at a time, and find the setup in the fresh file by its time and name', () => {
  for (const name of ['deleteClicked', 'renameInGame']) {
    const b = body(name);
    assert.match(b, /await saveThrough\(companion, fresh => \{/, name);
    assert.match(b, /savedSetupIn\(base, key\)/, name);
    assert.match(b, /if \(!setup\) throw gone; \/\/ nothing is written/, name);
    assert.match(b, /useWritten\(written\);/, name);
    assert.match(b, /renderAll\(\);/, name);
  }
  assert.match(body('deleteClicked'), /if \(listEditing \|\| !canEditList\(\)\) return;/);
  assert.match(body('openRenameDialog'), /if \(listEditing \|\| !canEditList\(\)\) return;/);
  assert.match(body('openRenameDialog'), /if \(listEditing\) return;/);
  assert.match(body('useWritten'), /compRun\+\+;/);
  assert.match(body('useWritten'), /S\.comp\.etag = etag;/);
  assert.match(body('useWritten'), /useSave\(bytes, \{ name: SAVE_FILE, time: new Date\(\), fromGame: true \}\);/);
  assert.match(body('savedSetupIn'), /s\.time\.getTime\(\) \+ s\.name === key/);
  // the dialog is a save dialog's class, so loseCompanion closes it
  assert.match(body('openRenameDialog'), /h\('dialog', \{ class: 'savedlg', /);
  assert.match(body('openRenameDialog'), /maxlength: SAVE_NAME_MAX,/);
  // no new tracking event
  assert.doesNotMatch(body('deleteClicked') + body('renameInGame') + body('openRenameDialog'), /trackEvent/);
});

test('drive round 143: the new texts are in both language files, in the brief\'s words', () => {
  const lang = f => JSON.parse(readFileSync(new URL(`../lang/${f}.json`, import.meta.url), 'utf8'));
  const es = lang('es'), ja = lang('ja');
  const want = [
    ['Rename this setup', 'Cambiar el nombre de esta configuración', 'このセットアップの名前を変更'],
    ['Rename setup', 'Cambiar el nombre de la configuración', 'セットアップの名前を変更'],
    ['Rename', 'Cambiar nombre', '名前を変更'],
    ['Renamed "{0}" to "{1}".', 'Se ha cambiado el nombre de «{0}» a «{1}».', '「{0}」の名前を「{1}」に変更しました。'],
    ['Not renamed: the game is running.', 'No se ha cambiado el nombre: el juego está abierto.', '名前は変更されませんでした：ゲームが起動中です。'],
    ['Close the game, then rename it again.', 'Cierra el juego y vuelve a cambiar el nombre.', 'ゲームを終了してから、もう一度名前を変更してください。'],
    ['Not renamed: {0}', 'No se ha cambiado el nombre: {0}', '名前は変更されませんでした：{0}'],
    ['Delete this setup', 'Eliminar esta configuración', 'このセットアップを削除'],
    ['Delete "{0}" from the game?', '¿Eliminar «{0}» del juego?', '「{0}」をゲームから削除しますか？'],
    ['The companion app keeps the file from before as a backup.', 'La app complementaria conserva el archivo anterior como copia de seguridad.', '以前のファイルはコンパニオンアプリがバックアップとして残します。'],
    ['Deleted "{0}" from the game.', 'Se ha eliminado «{0}» del juego.', '「{0}」をゲームから削除しました。'],
    ['Not deleted: the game is running.', 'No se ha eliminado: el juego está abierto.', '削除されませんでした：ゲームが起動中です。'],
    ['Close the game, then delete it again.', 'Cierra el juego y vuelve a eliminarla.', 'ゲームを終了してから、もう一度削除してください。'],
    ['Not deleted: {0}', 'No se ha eliminado: {0}', '削除されませんでした：{0}'],
    ['Close the game and press Replace again.', 'Cierra el juego y vuelve a pulsar Reemplazar.', 'ゲームを終了してから、もう一度「置き換える」を押してください。'],
    ['Press Replace again.', 'Vuelve a pulsar Reemplazar.', 'もう一度「置き換える」を押してください。'],
  ];
  for (const [key, e, j] of want) {
    assert.equal(es[key], e, `es: ${key}`);
    assert.equal(ja[key], j, `ja: ${key}`);
  }
});

test('drive round 148 part C: the two icons are drawn at 12 px with a 1.5 stroke in the same viewBox; their buttons 20 x 20 px at the tile\'s top right corner, the pencil 2 px left of the trashcan; the first line keeps 72 px free; colours and behaviour as before', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  const icon = src.match(/\nconst ICON = d => `([^`]*)`;/)[1];
  assert.match(icon, /^<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1\.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">\$\{d\}<\/svg>$/);
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  const rest = rule('.setlist li .rowact');
  assert.match(rest, /^position:absolute;top:5px;width:20px;height:20px;/);
  const px = sel => Number(rule(sel).match(/^right:(\d+)px$/)[1]);
  assert.equal(px('.setlist li .rowact.refbox'), 5, 'the reference checkbox 5 px from the right edge');
  assert.equal(px('.setlist li .rowact.delete') - (px('.setlist li .rowact.refbox') + 20), 2, 'the trashcan 2 px left of it');
  assert.equal(px('.setlist li .rowact.rename') - (px('.setlist li .rowact.delete') + 20), 2, 'the pencil 2 px left of the trashcan');
  assert.equal(rule('.setlist li.editable .t'), 'padding-right:72px');
  assert.ok(72 >= px('.setlist li .rowact.rename') + 20, 'the name clear of the pencil');
  // the rest as it was
  assert.match(rest, /color:var\(--muted-text\)/);
  assert.match(rest, /opacity:\.35/);
  assert.match(rest, /transition:opacity \.12s,color \.12s/);
  assert.equal(rule('.setlist li:hover .rowact,.setlist li:focus-within .rowact,.setlist li button.on~.rowact'), 'opacity:.7');
  assert.equal(rule('.setlist li .rowact.rename:hover,.setlist li .rowact.rename:focus-visible'), 'color:var(--accent-text);border-color:transparent;opacity:1');
  assert.equal(rule('.setlist li .rowact.delete:hover,.setlist li .rowact.delete:focus-visible'), 'color:var(--warn-text);border-color:transparent;opacity:1');
  assert.match(src, /\nconst TRASH_ICON = ICON\('<path d="M2\.5 4h11M6 4V2\.5h4V4M4 4l\.6 9\.5h6\.8L12 4M6\.5 6\.5v4M9\.5 6\.5v4"\/>'\);/);
  assert.match(src, /\nconst PENCIL_ICON = ICON\('<path d="M10\.5 2\.5l3 3-8 8-3\.5\.5\.5-3\.5zM9 4l3 3"\/>'\);/);
});

test('drive round 148 fix 1: the icon is drawn 12 x 12 px, centred in its 20 px button: the sheet-wide svg rule (width 100%, height auto) cannot size it', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  const rule = sel => { const i = css.indexOf(`\n${sel}{`); assert.ok(i >= 0, sel); return css.slice(i + sel.length + 2, css.indexOf('}', i)); };
  // the sheet-wide rule is still there (it is why the svg's own width and height attributes are not enough)
  assert.match(rule('svg'), /width:100%;height:auto/);
  const icon = rule('.setlist li .rowact svg').split(';');
  assert.ok(icon.includes('width:12px'), icon.join(';'));
  assert.ok(icon.includes('height:12px'), icon.join(';'));
  assert.ok(icon.includes('display:block'), 'as before');
  // centred: the button is a flex box centring its one child both ways
  assert.match(rule('.setlist li .rowact'), /display:flex;align-items:center;\s*justify-content:center;/);
});
