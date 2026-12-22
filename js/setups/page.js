// The Setups tab: a list of setups on the left (the game's defaults and the player's own, from
// the save file), the running gear in 3D with the measurements it works out to, and an editor
// for every setup value, checked against the car's legal values. Saving adds the setup to the
// game's save file through the companion app, which keeps a backup.
//
// Data: setups-data/<slug>.json (ranges, options, defaults: tools/build_setups_data.py), and
// setups-data/<slug>.game.json (geometry, tyres, discs: tools/build_setups_game.mjs, which runs the
// game-file reader in js/game/ on the local install). The page needs no game files of its own.

// first: the language is in force before any module that imports it runs
import { dateLocale, gameText, isWide, sentences, wideFonts, withNodes, tr } from '../i18n.js';
import '../theme.js';
import '../sitefooter.js';
// the bar about the Gearing calculator tab (it shows here too), and the companion app's address (GET_APP)
import { GET_APP } from '../news.js';
import { onThemeChange } from '../theme.js';
import { WEIGHT_WINDOW_S, floorHull, frontShare, frontShareAround, heldWidths, leftShare, leftShareAround, springForce as springPush, springStiffness, springWidth, stepZones, stiffnessAt,
  rideFrequency, stiffnessProfile, stopOn, bumpFullOn, stopWidth, travelAtShare, travelBar, travelEnds } from './derived.js';
import { charUnits } from '../svg.js';
import { ORBIT_KEYS, View3D, layout as viewLayout } from './view3d.js';
import { AxleSim, BodySim, HAND_REACH_DOWN } from './dynamics.js';
import { Corner } from './kinematics.js';
import { changed, check, decimals, format, isNumeric, options, parse, problems, rangeTip, settle, step } from './model.js';
import { carSetups, listSetups, moveSetup, parseSave, removeSetup, renameSetup, sameNamed, saveWithSetup, serializeSave } from './savefile.js';
import { CompanionError, connectFailure, createCompanion, permissionState, refusalText, saveChanged, saveThrough,
  connectsOnLoad, watchPermission } from './companion.js';
import * as store from './store.js';
import { MAP_SMALL_PX, RECORD_BYTES, chartSizes, columns, mapBigSide, warningBox, runLine, runs, noRunText, otherCarLine, dragSpan, followSpan, gAt, gearText, ggClamp, ggHandScale, ggStagePoints, ggScale, ggSpan, ggWheel, ground, join, mapAround, mapPick, runMarks, recordTime, trackPick, keyForReplay, typingIn, clickUndo, fastDoubleClick, mapPan, mapReach, mapZoom, panSpan, playKey,
  playStep, runLengthM, runDistances, distanceText, sidewaysScore, slideAt, slidePoints, slideBlock, slideRing, slideScale, slides, speedStep, travel, wheelStates, wheelTurns, zoomSpan,
  ggPieceStarts, ggPlace, pileOffsets, slidePlace, stageResult, stageTimes, travelDotUnit, travelDots, travelTimes, weightPoints, wheelSlipAround,
  VIEW_MIN_WIDTH, VIEW_WINDOW_MARGIN, dragViewEdges, keepViewEdges, keptViewEdges, viewHandlesShown, PIN_LEAST, PIN_MARGIN, pinRoom, keptRunsText, MAP_PUSH_GAP, mapPush, clockText,
  END_MARK_MIN_W, HIT_MARK_H, HIT_MARK_MIN_W, snapToMark, readyColumns, sentColumns } from './telemetry.js';
import { arrowHitAt, bodyHits, hitForceText } from './hits.js';
import { DEMO_INDEX, demosFor, fetchDemo } from './demoruns.js';
import { moved } from './setupOrder.js';
import { COMPANION_KEY, defaultLine, defaultSetup, defaultTitle, keptValues, listToggle, ownLines, ownSetup, pickedOnGearing,
  tile } from './setupList.js';
import { refChosen, refMeasuresKey, refRenamed, refStanding, refValueText, sameSetup, sameValue, shortMeasures, usableMeasures } from './reference.js';
import { RUN_FILE_EXT, RunFileError, appVersionText, decodeRun, runFileName, encodeRun, readRunSetup } from './runfile.js';
import { paramsForSurface, runSetupChoice, runSetupOwn, saveSetupValues, startCompound } from './runsetup.js';
import { decodeShare, encodeShare } from './sharelink.js';
import { WHEELS, buildReplay, checkSetup, levelFrame, wheelForces, wheelState } from './replay.js';
import { axleValues, cap, compoundOf, measuresOf, prepareCar, rakeOf, replayGiven, rodOf, setupFor } from './given.js';
import { applyToSetups, compoundForSurface, isGearingParam, keptInSaveOnly, onChange as onSharedGearing,
  onCurrentChange, publish as publishGearing, read as readSharedGearing, readCurrent, recordFromSetups,
  sameGearing, writeCurrent } from '../gearSync.js';
// as trackEvent: `track` is also the stage of a setup in this file (saveToGame, pick)
import { track as trackEvent } from '../tracking.js';

const root = document.getElementById('setups');
const slug = root.dataset.car;
const SITE = new URL('../../', import.meta.url);

const S = {
  data: null,
  game: null,
  stages: [], // [{ id, name, location, surfaces }]: what a setup can be saved for
  axles: null, measures: null,
  // the reference setup: null or { kind, key }, the pair a list tile's setup has (refSetup says whether it still stands);
  // never kept anywhere. refMeasures: its measures with the tyres on screen (compute), null without a usable one
  ref: null, refMeasures: null,
  saveStatus: 'idle', saveError: '', save: null, mine: [], saveFile: null,
  // { kind: 'default'|'save'|'run'|'link', key, name, surface, base, values }; a 'run' setup (a run file's, see
  // runEntries) and a 'link' setup (a link's, see openLink) also have `entry`: the list entry it came from,
  // { key, name, surface, values, compound }
  current: null,
  links: [], // the setups opened from a link while the page is open, newest first: their list entries (addLink)
  linkMsg: '', // why a link opened could not be used ('' when there is nothing to say)
  compound: null,
  notes: {}, errors: {},
  // the line beside Save setup… ('' when there is none), and what it is: 'need' (why the page cannot save here, a
  // notice), 'link' (Share setup's link is in the address bar) or 'done' (a save); set together, read only with a line
  saved: '', savedKind: '',
  pinMeasures: true, // the measurements beside the setup values (on at first)
  saveName: null, // what is typed in the save dialog's name box; null: the default name for the setup shown
  // the companion app (never in development mode): state is 'idle' | 'connecting' | 'connected' |
  // 'asking' | 'missing' | 'blocked' | 'lost' | 'old'; gameRunning and hasSave as the app last
  // reported them; problem: while connected, why the game's file is not listed ('' when it is);
  // etag: the game's file last read (null: there was none; undefined: none read)
  comp: { state: 'idle', gameRunning: false, hasSave: true, problem: '', etag: undefined },
};

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(typeof kid === 'object' ? kid : String(kid));
  return n;
};
const $ = sel => root.querySelector(sel);
const mm = m => `${Math.round(m * 1000)} mm`;
const signed = (x, d = 0) => {
  const r = Number(x.toFixed(d)); // round first, so -0.0001 shows as ±0, not −0
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r).toFixed(d)}`;
};

// ------------------------------------------------------------------ boot

const json = path => fetch(new URL(path, SITE)).then(r => {
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
});

const SAVES_PATH = '%LOCALAPPDATA%\\acr\\Saved\\SaveGames';
const SAVE_FILE = 'CarSetupsDataSaveSlot.sav';

async function boot() {
  // the page keeps the edited field in place itself (anchored); the browser's own scroll
  // anchoring would compensate a second time
  document.documentElement.style.overflowAnchor = 'none';
  const [data, game] = await Promise.all([json(`setups-data/${slug}.json`), json(`setups-data/${slug}.game.json`)]);
  S.data = data;
  // read before the first pick, which would otherwise replace it
  let kept = readCurrent(slug);
  layout();
  pick({ kind: 'default', key: data.setups[0].name }, { boot: true });
  useGame(game.car);
  S.stages = game.stages ?? [];
  if (DEV) {
    useSave(new Uint8Array(await (await fetch('/__save')).arrayBuffer()), { name: 'dev', time: new Date() });
  } else {
    await restoreSave();
    // back from the game (or anywhere): the file and the game's state as they are now
    if (COMPANION) window.addEventListener('focus', refreshOnFocus);
  }
  // a link that holds a setup (#setup=…) opens on its setup, not on the one kept from last time; read from now on also
  // when one is pasted into the open tab
  const linked = openLink();
  if (linked) kept = null;
  window.addEventListener('hashchange', () => openLink());
  // the setup shown last time (its save setups exist only now), then the Gearing tab's gearing
  // on top of it, then what this page shows back to the Gearing tab: never before applying
  restoreCurrent(kept);
  if (keptInSaveOnly(kept, S.current)) {
    // a default setup stands in for the kept save setup: its gearing belongs to the setup not on screen,
    // so nothing is applied or written until the game's file arrives (or the player changes the setup)
    standIn = { rec: readSharedGearing(slug) };
  } else {
    applyGearing(readSharedGearing(slug));
    rememberCurrent();
    shareGearing();
  }
  renderAll();
  // the run replayed last, kept in the browser: there without the app (never asks the app); not on a visit that
  // opened on a link's setup, which would be locked under it (the run stays kept for the next visit)
  // drive round 146: first the key this tab keeps its run under (claimTab), also on a visit that opened on a link
  if (S.game.replay) tabRunKey = claimTab(S.game.replay.carModel);
  if (S.game.replay && !linked) restoreReplay().catch(e => console.error(e));
  onSharedGearing(slug, takeGearing);
  // a pick on the Gearing calculator tab in another browser tab of a setup whose gearing is the one shared already
  // publishes no gearing (followKept follows only such a pick, by its mark)
  onCurrentChange(slug, () => followKept(null));
  // Back or Forward from the bfcache does not boot again
  window.addEventListener('pageshow', e => { if (e.persisted) takeGearing(readSharedGearing(slug)); });
  // the app is looked for on load only after a Connect click worked on an earlier visit; in the
  // background, so the page shows at once with what the browser has
  if (COMPANION && localStorage.getItem(COMPANION_KEY) === '1') connectOnLoad(kept).catch(e => console.error(e));
}

// ------------------------------------------------------------------ shared with the Gearing tab

// While a default setup stands in for the kept save setup (the game's file is not read yet): { rec } with the
// gearing record found in the browser at boot (may be null); otherwise null.
let standIn = null;

/** Keep the setup on screen per car, so a return to this tab opens on it (js/gearSync.js). A run file's or a link's
 *  setup is kept with itself (`setup`): the run it came from may be closed by then, the link is read once. */
function rememberCurrent() {
  if (!S.current) return;
  standIn = null; // what is on screen is now what the browser keeps
  forgetShareFallback(); // the setup on screen changed: a link Share setup left in the address is no longer it
  const e = S.current.kind === 'run' || S.current.kind === 'link' ? S.current.entry : null;
  writeCurrent(slug, { kind: S.current.kind, key: S.current.key, values: S.current.values, compound: S.compound,
    ...(e ? { setup: { name: e.name, surface: e.surface, values: e.values, compound: e.compound } } : {}) });
}

/** Publish the gearing on screen (gear set, final drive, tyres fitted) for the Gearing tab. */
function shareGearing() {
  if (S.current) publishGearing(slug, recordFromSetups(P(), S.current.values, S.compound));
}

/**
 * The setup kept from the last visit, if it still exists: its own values as the base, the kept
 * values on top, so the edits show as edits. A run file's or a link's setup comes from the kept
 * one itself (rememberCurrent), so it is back before the kept run is; a link's is in the list
 * again (addLink).
 */
function restoreCurrent(kept) {
  if (!kept || (kept.kind !== 'default' && kept.kind !== 'save' && kept.kind !== 'run' && kept.kind !== 'link') || typeof kept.key !== 'string') return;
  let src = { kind: kept.kind, key: kept.key }, own;
  if (src.kind === 'run' || src.kind === 'link') {
    // held to the car's ranges like a file's (runsetup.js); whatever goes wrong here, the page boots on as if nothing was kept
    try {
      own = runSetupAsOwn(runSetupOwn(readRunSetup(kept.setup), runCar()));
    } catch (e) {
      console.warn('The kept setup from a run file or a link could not be restored:', e);
      own = null;
    }
    if (!own) return;
    src = { kind: src.kind, key: own.entry.key };
    if (src.kind === 'link') addLink(own.entry);
  } else {
    const exists = src.kind === 'default' ? S.data.setups.some(s => s.name === src.key)
      : S.mine.some(x => x.time.getTime() + x.name === src.key);
    if (!exists) return;
    own = setupOf(src);
  }
  // a run file's or a link's setup: its kept edits held to the same rule as its values (a value refused keeps the setup's
  // own); the same rule as the Gearing calculator tab's (setupList.js)
  S.current = { ...src, ...own, base: { ...own.values }, values: keptValues(S.data, paramsFor(own.surface), own, kept) };
  S.compound = S.data.compounds.some(c => c.id === kept.compound) ? kept.compound : own.entry?.compound ?? compoundFor(own.surface);
  S.notes = {}; S.errors = {}; S.saved = ''; S.saveName = null;
}

/**
 * The Gearing tab's gearing applied to the values (not the base: they show as changes, and Save
 * setup writes them) and the tyres fitted. Shares nothing back and counts nothing. -> the ids
 * that changed, or null when nothing did.
 */
function applyGearing(rec) {
  if (!rec || !S.current || setupLocked()) return null; // while a run is loaded: read again at Close (closeReplay)
  if (standIn && sameGearing(rec, standIn.rec)) return null; // the record of the setup that is not on screen
  const { values, changedIds } = applyToSetups(P(), S.current.values, rec);
  const compound = compoundForSurface(S.data, S.compound, rec.tyre);
  if (!changedIds.length && compound === S.compound) return null;
  S.current.values = settle(P(), values);
  S.compound = compound;
  if (changedIds.length) S.saved = '';
  rememberCurrent();
  return changedIds;
}

/** The kept setup (gearSync.js readCurrent's) as a list source { kind, key }, by restoreCurrent's rule: a run file's or a
 *  link's by the key of the setup kept with it. Null when nothing usable is kept. */
function keptSource(kept) {
  if (!kept || !['default', 'save', 'run', 'link'].includes(kept.kind) || typeof kept.key !== 'string') return null;
  if (kept.kind !== 'run' && kept.kind !== 'link') return { kind: kept.kind, key: kept.key };
  try {
    const own = runSetupOwn(readRunSetup(kept.setup), runCar());
    return own ? { kind: kept.kind, key: own.key } : null;
  } catch {
    return null;
  }
}

/**
 * A pick on the Gearing calculator tab in another browser tab made another setup the kept one (the kept record carries
 * its mark, setupList.js pickedOnGearing): this page shows it as a boot on it would (restoreCurrent, then the gearing
 * `rec` applied, then drawn), without a question (that tab asked, against the values this page kept) and without writing
 * the setup it showed back. A Save setup dialog still open is closed first, as its Cancel does: its name, stage and surface
 * were for the setup that was on screen. When this page cannot show it now (a run locks the setup, a default stands in for
 * a kept save setup, a save is being written, the list does not have it), it applies nothing and writes nothing: Close
 * (closeReplay) and the game's file read on load (connectOnLoad) read the kept setup again. Another setup kept without
 * the mark (another Setups tab wrote it) is not followed: the page goes on as before, its gearing applied as changes.
 * -> true when a marked kept setup is another one (the caller does nothing more); false otherwise.
 */
function followKept(rec) {
  const kept = readCurrent(slug);
  if (!pickedOnGearing(kept)) return false;
  const src = keptSource(kept);
  if (!src || !S.current || sameSetup(src, S.current)) return false;
  if (setupLocked() || standIn || savingSetup) return true;
  const was = S.current;
  restoreCurrent(kept);
  if (S.current === was) return true; // not in this page's list
  document.querySelector('dialog.savedlg[aria-labelledby="savedlg-title"]')?.close(); // the save dialog: as its Cancel
  S.linkMsg = ''; // as a pick
  forgetShareFallback(); // the setup on screen changed (rememberCurrent does it on a pick)
  applyGearing(rec);
  renderAll(); // a reference that is now the setup on screen stops being one (refSetup), as after a pick
  return true;
}

/** Gearing published by the Gearing tab while this page is open: applied and shown, on the setup the browser keeps. */
function takeGearing(rec) {
  if (followKept(rec)) return;
  const ids = applyGearing(rec);
  if (!ids) return;
  const field = ids.find(id => document.getElementById(`in-${id}`));
  if (field) anchored(field, renderAll);
  else renderAll();
}

/** An ordinary file picker: no folder is off limits to it, unlike the File System Access API,
 *  which Chrome refuses for Program Files and AppData. */
function pickFiles(accept, multiple) {
  return new Promise(resolve => {
    const input = h('input', { type: 'file', accept, multiple, hidden: true });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

// ------------------------------------------------------------------ the car

// Local development only (tools/devserver.mjs): ?dev on localhost reads the local save file over
// HTTP instead of through the file picker, which automation cannot operate, and never writes it.
const DEV = location.hostname === 'localhost' && new URLSearchParams(location.search).has('dev');

function useGame(game) {
  S.game = game;
  // what the page measures on the car's body (its floor, its lanes, ride height per lane, the boxes, the crew) and its
  // axles: given.js prepareCar, which the analysis uses too
  S.axles = prepareCar(game, S.data.body).axles;
}

/**
 * The car's settings with the legal range each has on `surface`: a few cars give a setting its
 * own range per surface (gravel springs softer than the tarmac range allows).
 */
const paramsBySurface = new Map();
function paramsFor(surface) {
  const key = surface ?? '';
  if (!paramsBySurface.has(key)) {
    paramsBySurface.set(key, paramsForSurface(S.data.params, surface));
  }
  return paramsBySurface.get(key);
}
/** The settings as the setup on screen has them. */
const P = () => paramsFor(S.current?.surface);

/** The measures of the setup on screen (given.js measuresOf), kept in S.measures; none without a car or a setup. */
function compute() {
  S.measures = null;
  S.refMeasures = null;
  if (!S.game || !S.current) return;
  S.measures = measuresOf({ car: S.game, axles: S.axles, values: S.current.values, compound: S.compound });
  if (S.ref) S.refMeasures = refMeasures();
}

/** The reference's measures: its own values with the tyres chosen on the page, the same car and axles. null when there
 *  is no reference, or they cannot be worked out: the table then shows the setup's own only. Worked out again only when
 *  the reference, its values or the tyres change (refMeasuresKey), not on each frame of a drag. */
function refMeasures() {
  const ref = refSetup();
  if (!ref) return null;
  const key = refMeasuresKey(ref, S.compound);
  if (refCache?.key === key && refCache.game === S.game && refCache.axles === S.axles) return refCache.M;
  let R = null;
  try {
    R = measuresOf({ car: S.game, axles: S.axles, values: ref.values, compound: S.compound });
    if (!usableMeasures(R)) R = null;
    else shortMeasures(R, S.axles, S.game); // what the table shows of it must be there too
  } catch (e) {
    console.warn('The reference setup\'s measurements could not be worked out:', e);
    R = null;
  }
  refCache = { key, game: S.game, axles: S.axles, M: R };
  return R;
}
// refMeasures' last answer and what it was worked out from: { key, game, axles, M }, or null
let refCache = null;

// ------------------------------------------------------------------ save file
//
// Opened with an ordinary file picker (Chrome will not let a page open %LOCALAPPDATA% itself), to
// list the player's setups; the page never writes it (saving is through the companion app, below).
// The page keeps the file in the browser (store.js) until another is opened or it is closed, so
// it is still there after a visit to another page or a reload.

function useSave(bytes, file) {
  S.save = parseSave(bytes);
  // a setup whose save names no surface is for its stage's (setupSurface); the save itself keeps its own list
  S.mine = carSetups(S.save, S.data.saveId, S.stages);
  S.saveFile = file;
  S.saveStatus = 'ready';
}

/** Keep the save file in the browser. Never in development mode, which reads the local one. */
function keepSave(bytes, file) {
  if (DEV) return;
  store.put('save', { bytes, name: file.name, time: file.time.getTime() })
    .catch(e => console.warn('The save file could not be kept in the browser:', e));
}

/** The save file kept from an earlier visit, if any; one that no longer reads is dropped. */
async function restoreSave() {
  const kept = await store.get('save').catch(() => null);
  if (!kept?.bytes) return;
  try {
    useSave(kept.bytes, { name: kept.name, time: new Date(kept.time) });
  } catch {
    S.save = null; S.mine = []; S.saveFile = null; S.saveStatus = 'idle';
    store.remove('save').catch(() => {});
  }
}

async function openSaveFile() {
  const [f] = await pickFiles('.sav', false);
  if (!f) return;
  try {
    if (f.name !== SAVE_FILE) {
      throw new Error(sentences(tr('That is {0}.', f.name), tr('The setups are in {0}, in {1}.', SAVE_FILE, SAVES_PATH)));
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const file = { name: f.name, time: new Date(f.lastModified) };
    useSave(bytes, file);
    keepSave(bytes, file);
    S.saved = '';
    trackEvent('setups-open-save');
  } catch (e) {
    S.saveStatus = 'error'; S.saveError = e.message;
    trackEvent('setups-open-save-error');
  }
  renderAll();
}

/**
 * Stop using the save file, and stop keeping it in the browser. The game's copy (from the companion
 * app, kept after it stopped answering) is not the file kept in the browser: that one stays.
 */
function closeSaveFile() {
  if (S.current?.kind === 'save') {
    pick({ kind: 'default', key: S.data.setups[0].name });
    if (S.current.kind === 'save') return; // the player kept their unsaved changes
  }
  const fromGame = !!S.saveFile?.fromGame;
  S.save = null; S.mine = []; S.saveFile = null; S.saveStatus = 'idle'; S.saved = '';
  if (!fromGame) store.remove('save').catch(() => {});
  renderAll();
}

// Why Save setup… cannot save here: only the companion app writes into the game.
const NO_SAVE = {
  dev: tr('Development mode reads the save file but never writes it.'),
  app: sentences(tr('Saving a setup needs the companion app.'), tr('Get the app, start it, then press Connect.')),
  // the visitor has the app; the companion line says what the browser is waiting for
  browser: tr('Saving a setup needs the companion app connected: see the line at the top.'),
};

/** The reason for the page as it is now: the browser is in the way, or there is no app. */
function needsApp() {
  if (!COMPANION) return NO_SAVE.dev; // development mode: there is no companion
  return S.comp.state === 'asking' || S.comp.state === 'blocked' ? NO_SAVE.browser : NO_SAVE.app;
}

/** Save setup…: the save dialog while the companion app is connected, else why not (no dialog). */
function saveClicked() {
  if (!(COMPANION && S.comp.state === 'connected')) {
    if (COMPANION) trackEvent('setups-save-no-app'); // not in development mode: it has no app to miss
    S.saved = needsApp(); S.savedKind = 'need';
    renderStatus();
    $('#save-msg')?.classList.add('flash'); // on the click only, not on every later render
    return;
  }
  openSaveDialog();
}

/** Add the setup being edited to the game's save file, through the app; with `replace`, in place of the setup of that
 *  name. `msg` shows why not; -> saved? */
async function saveToGame({ name, track, surface, replace }, msg) {
  // the values have to be legal on the surface the setup is saved for
  const params = paramsFor(surface || null);
  const bad = problems(params, S.current.values);
  if (!name) return say(msg, tr('Give the setup a name.'), true), false;
  if (bad.length) {
    return say(msg, bad.length > 1 ? tr('Fix {0} values first.', bad.length) : tr('Fix {0} value first.', bad.length), true), false;
  }
  if (!track) return say(msg, tr('Pick a stage.'), true), false;
  if (!(COMPANION && S.comp.state === 'connected')) return say(msg, needsApp(), true), false;
  return saveDirect({ name, track, surface, params, replace }, msg);
}

/**
 * The save file `base` with the setup being edited added as a new one, as bytes. `template`: the
 * save setup it was opened from, if any. `replace`: a save setup of `base` the new one takes the place of. `now`: the
 * new setup's time, which with its name is how the page finds it again (showSaved).
 */
function withSetup(base, template, { name, track, surface, params, replace }, now = new Date()) {
  // built where the analysis' save_setup builds its file too (savefile.js), so both give the game the same bytes
  return saveWithSetup(base, S.data, S.current.values, { name, track, surface, params, template, replace }, now);
}

/** A stage's name in the game (from the game's stage list), or its id when the list lacks it. */
const stageName = id => S.stages.find(st => st.id === id)?.name ?? id;

/**
 * A setup's name as the page shows it: a game default's is its surface and its preset in the game's words (gameText),
 * joined as the data joins them ('Asfalto · Equilibrado'); any other setup keeps its own name, as the player wrote it.
 * `setup` is a list setup's { kind, key, name }. What is stored, shared, compared and saved into the game is always
 * the name as the data has it, in English.
 */
function shownName(setup) {
  const d = setup.kind === 'default' ? S.data.setups.find(s => s.name === setup.key) : null;
  return d ? defaultTitle(d) : setup.name;
}

/** Every surface a setup can be saved for: the stages' own, in the order they first appear. */
const allSurfaces = () => [...new Set(S.stages.flatMap(st => st.surfaces))];

// The longest name a setup is saved under: the game's own name box takes 15 characters. The save dialog's name box
// allows no more (maxlength), its first name is cut to it (defaultSaveName), and the save cuts what it reads from the
// box to it (fitSaveName).
const SAVE_NAME_MAX = 15;

/**
 * The name the save writes, from the name box: no spaces at the ends, at most SAVE_NAME_MAX characters. Cut rather than
 * refused: typing cannot go past the box's maxlength, so only a value the page put in could be longer, and a cut needs
 * no message of its own.
 */
function fitSaveName(text) {
  return text.trim().slice(0, SAVE_NAME_MAX).trim();
}

/**
 * The save dialog: the setup's name, the stage it is for and its surface. The stage starts at the
 * edited setup's own (for a game default, the most recent setup's), the surface at the setup's
 * own where the stage runs on it, else the stage's first. The stage's surfaces are listed first;
 * the others follow, as the game also lets a setup be saved for them.
 */
function openSaveDialog() {
  S.saved = '';
  renderStatus();
  const target = saveTarget();
  const stage = id => S.stages.find(st => st.id === id);
  const name = h('input', { type: 'text', id: 'save-name', maxlength: SAVE_NAME_MAX, autocomplete: 'off',
    value: S.saveName ?? defaultSaveName(), oninput: e => { S.saveName = e.target.value; showReplace(); } });
  const locations = [...new Set(S.stages.map(st => st.location))];
  const stageSel = h('select', { id: 'save-stage' }, ...locations.map(loc => h('optgroup', { label: loc ? gameText('location', loc) : '' },
    ...S.stages.filter(st => st.location === loc).map(st => h('option', { value: st.id }, gameText('stage', st.name))))));
  stageSel.value = stage(target.track) ? target.track : S.stages[0]?.id ?? '';
  const surfSel = h('select', { id: 'save-surface' });
  const fillSurfaces = want => {
    const own = stage(stageSel.value)?.surfaces ?? [];
    const opts = [...own, ...allSurfaces().filter(x => !own.includes(x))];
    surfSel.replaceChildren(...opts.map(x => h('option', { value: x }, gameText('surface', x))));
    surfSel.value = own.includes(want) ? want : own[0] ?? opts[0] ?? '';
  };
  fillSurfaces(target.surface);
  stageSel.addEventListener('change', () => fillSurfaces(surfSel.value));
  const err = h('p', { class: 'savemsg', role: 'status' });
  const submit = h('button', { type: 'submit', class: 'act' }, tr('Save'));
  // A name that is already one of the game's setups of this car: saving replaces that setup. Shown while it is so.
  const note = h('p', { class: 'replacenote', role: 'status', hidden: true },
    sentences(tr('A setup with this name is already in the game.'), tr('Saving replaces it.')));
  const showReplace = () => {
    const n = fitSaveName(name.value);
    const replaces = n !== '' && S.mine.some(x => x.name === n);
    note.hidden = !replaces;
    submit.textContent = replaces ? tr('Replace') : tr('Save');
  };
  const dlg = h('dialog', { class: 'savedlg', 'aria-labelledby': 'savedlg-title' },
    h('form', { onsubmit: async e => {
      e.preventDefault();
      if (submit.disabled) return; // a save is under way: a second click must not add the setup twice
      submit.disabled = true;
      try {
        const replace = !note.hidden;
        if (await saveToGame({ name: fitSaveName(name.value), track: stageSel.value, surface: surfSel.value, replace }, err)) dlg.close();
      } finally {
        submit.disabled = false;
      }
    } },
      h('h2', { id: 'savedlg-title' }, tr('Save setup')),
      h('label', {}, h('span', {}, tr('Name')), name),
      note,
      h('label', {}, h('span', {}, tr('Stage')), stageSel),
      h('label', {}, h('span', {}, tr('Surface')), surfSel),
      err,
      h('div', { class: 'dlgbtns' },
        h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, tr('Cancel')),
        submit)));
  dlg.addEventListener('close', () => dlg.remove());
  showReplace();
  document.body.append(dlg);
  dlg.showModal();
  name.select();
}

/**
 * Where the save dialog starts: the stage and surface of the setup being edited; for a game
 * default, the stage of the most recent setup in the save file and the default's surface.
 */
function saveTarget() {
  const latest = S.save ? listSetups(S.save).sort((a, b) => b.time - a.time)[0] : null;
  const recent = [...S.mine].sort((a, b) => b.time - a.time)[0] ?? latest;
  return { track: S.current?.track ?? recent?.track ?? null, surface: S.current?.surface ?? null };
}

/** The save dialog's first name: a setup of the game's file, a run file or a link keeps its own name (so a setup of
 *  the game's file opens the dialog on a replace); a game default is its surface and its preset as the data has them,
 *  in English, with one space. Never longer than SAVE_NAME_MAX, cut and trimmed. */
function defaultSaveName() {
  const d = S.current.kind === 'default' ? S.data.setups.find(x => x.name === S.current.key) : null;
  const name = d ? `${d.surface} ${d.preset}` : S.current.name;
  return name.slice(0, SAVE_NAME_MAX).trim();
}

function say(el, text, bad) { el.textContent = text; el.classList.toggle('bad', !!bad); }

// ------------------------------------------------------------------ companion app
//
// A small Windows program (js/setups/companion.js is its client) that reads and writes the game's
// save file for the page, over HTTP on 127.0.0.1: no file picking. It is the only way to save a
// setup. While connected the save comes from the app (on load, when the window regains focus,
// before a save) and saving writes it there; otherwise the page lists a picked file, as above, and
// saves nothing. Never in development mode, which never writes.

const COMPANION = !DEV;
const STOPPED = sentences(tr('The companion app stopped answering.'), tr('Start it again, then press Connect.'));

const companion = COMPANION ? createCompanion({ fetch: (url, init) => fetch(url, init) }) : null;

// Counts connects, refreshes, saves, losses and disconnects: one that finishes after a newer one
// has started applies nothing.
let compRun = 0;
// While the state is 'asking': stops listening for the visitor's answer to the browser's prompt.
let stopAsking = null;

function unwatch() {
  stopAsking?.();
  stopAsking = null;
}

/**
 * Look for the app and read the game's file through it. The browser's own refusal is known
 * without a request. On load (no click) an app that does not answer is simply not mentioned.
 */
async function connectCompanion({ click }) {
  const run = ++compRun;
  unwatch();
  const before = await permissionState(navigator.permissions);
  if (run !== compRun) return;
  if (before === 'denied') {
    S.comp.state = 'blocked';
    renderAll();
    return;
  }
  S.comp.state = 'connecting';
  S.saved = ''; // a reason for not saving was for the state before this attempt
  renderStatus();
  let got;
  try {
    await companion.find();
    got = await readCompanion(undefined);
  } catch (e) {
    if (e.code === 'unreachable' || e.code === 'too-old') {
      // the browser asks on the click's first request and holds or fails it while it waits: the
      // permission, read again now, tells an open prompt, a Block and a missing app apart
      const after = click && e.code === 'unreachable' ? await permissionState(navigator.permissions) : null;
      if (run !== compRun) return;
      const next = connectFailure({ code: e.code, click, before, after });
      if (next === 'retry') return connectCompanion({ click });
      S.comp.state = next;
      if (next === 'asking') watchAsking(run);
      renderAll();
      return;
    }
    got = { failed: e }; // the app answered, and said what went wrong
  }
  if (run !== compRun) return;
  S.comp.state = 'connected';
  S.comp.etag = undefined;
  applyCompanion(got);
  S.saved = '';
  localStorage.setItem(COMPANION_KEY, '1');
  // a click that reached the app, or a visit that connected by itself (the app is in use)
  trackEvent(click ? 'setups-companion-connect' : 'setups-companion-auto');
  renderAll();
}

/**
 * While the browser's prompt is open: the visitor's Allow connects without a second click, and
 * Block shows the blocked text.
 */
async function watchAsking(run) {
  const stop = await watchPermission(navigator.permissions, state => {
    if (run !== compRun || S.comp.state !== 'asking') return;
    if (state === 'granted') { unwatch(); connectCompanion({ click: true }); }
    else if (state === 'denied') { unwatch(); S.comp.state = 'blocked'; renderAll(); }
  });
  if (run === compRun && S.comp.state === 'asking') stopAsking = stop;
  else stop?.();
}

/**
 * On load, after a Connect worked on an earlier visit, and never where the browser would ask
 * first: that prompt belongs to a click. The page is already shown; the setup kept from last time
 * may be in the game's file only, and is shown then, unless the player changed what is on screen.
 */
async function connectOnLoad(kept) {
  const shown = { current: S.current, values: S.current?.values, compound: S.compound };
  if (!connectsOnLoad(await permissionState(navigator.permissions), location.hostname)) return;
  await connectCompanion({ click: false });
  // the setup kept now: the Gearing calculator tab in another browser tab may have picked one while a default stood in
  // (followKept); a kept record another Setups tab wrote is not followed
  const now = readCurrent(slug);
  if (pickedOnGearing(now)) kept = now;
  if (S.comp.state !== 'connected' || !kept || !S.current) return;
  const untouched = S.current === shown.current && S.current.values === shown.values && S.compound === shown.compound;
  if (!untouched || (S.current.kind === kept.kind && S.current.key === kept.key)) return;
  restoreCurrent(kept);
  if (S.current === shown.current) { // not in the game's file either: the default setup is now the one kept
    if (standIn) { rememberCurrent(); shareGearing(); }
    return;
  }
  standIn = null; // the kept setup is shown: its gearing record is applied as before
  applyGearing(readSharedGearing(slug));
  rememberCurrent();
  shareGearing();
  renderAll();
}

/**
 * The game's state from the app, and its file when it is not the one last read (`etag`, as in
 * S.comp.etag). Changes nothing on the page. -> { status, file }: file undefined when unchanged,
 * null when there is none, else { bytes, etag }.
 */
async function readCompanion(etag) {
  const status = await companion.status();
  if (!saveChanged(status, etag)) return { status };
  let file = null;
  if (status.save?.found) {
    try {
      file = await companion.readSave();
    } catch (e) {
      if (e.code !== 'no-save') throw e; // gone since the status: none
    }
  }
  return { status, file };
}

/**
 * What readCompanion found, onto the page (or `{ failed }`: the app's own error). Not kept in the
 * browser: the file kept there from the file picker stays as it was. A file the app could not
 * read or this page cannot parse is not listed, and nothing can be saved into it; the companion
 * line says why. -> whether the file part changed (a full render is needed).
 */
function applyCompanion(got) {
  const noFile = () => { S.save = null; S.mine = []; S.saveFile = null; S.saveStatus = 'idle'; };
  if (got.failed) {
    S.comp.etag = undefined;
    S.comp.problem = tr('Companion app connected, but it reported a problem: {0}', got.failed.reason ?? got.failed.message);
    noFile();
    return true;
  }
  S.comp.gameRunning = !!got.status.game?.running;
  if (got.file === undefined) return false;
  S.comp.problem = '';
  S.comp.etag = got.file ? got.file.etag : null;
  S.comp.hasSave = !!got.file;
  if (!got.file) { noFile(); return true; }
  try {
    useSave(got.file.bytes, { name: SAVE_FILE, time: new Date(got.status.save.modified), fromGame: true });
  } catch (e) {
    S.comp.problem = tr("Companion app connected, but this page cannot read the game's setups file: {0}", e.message);
    noFile();
  }
  return true;
}

/** Back from the game: its state and file as they are now; the file is read only when it changed. */
async function refreshOnFocus() {
  if (S.comp.state !== 'connected') return;
  const run = ++compRun;
  const running = S.comp.gameRunning;
  let got;
  try {
    got = await readCompanion(S.comp.etag);
  } catch (e) {
    if (run !== compRun) return;
    if (e.code === 'unreachable') { await loseCompanion(); renderAll(); return; }
    got = { failed: e };
  }
  if (run !== compRun || S.comp.state !== 'connected') return;
  if (applyCompanion(got)) renderAll();
  else if (S.comp.gameRunning !== running) renderStatus(); // the status line only: an open select stays open
}

/**
 * The app stopped answering. The game's file as last read stays the page's save: it is the newest
 * copy there is (a file picked earlier may be weeks older, and would not list the setups saved in
 * the game since). Only when no game file was read, the picked file kept in the browser. An open
 * dialog of the save dialog's class closes: the setup save and rename dialogs write into the game,
 * and the two run dialogs (save a run, the runs folder's files) go through the app, none of
 * which is possible now. The status line says the app stopped answering.
 */
async function loseCompanion() {
  compRun++;
  S.comp.state = 'lost';
  S.comp.problem = '';
  S.comp.etag = undefined;
  S.saved = '';
  document.querySelector('dialog.savedlg')?.close();
  if (!S.saveFile?.fromGame) await restoreSave();
}

/**
 * Stop using the app, and stop looking for it on load: the picked file from before, or none. A
 * setup of the game's file on screen goes first, as with Close.
 */
async function disconnectCompanion() {
  if (S.current?.kind === 'save') {
    pick({ kind: 'default', key: S.data.setups[0].name });
    if (S.current.kind === 'save') return; // the player kept their unsaved changes
  }
  compRun++;
  unwatch();
  localStorage.removeItem(COMPANION_KEY);
  S.comp.state = 'idle';
  S.comp.problem = '';
  S.comp.etag = undefined;
  S.save = null; S.mine = []; S.saveFile = null; S.saveStatus = 'idle'; S.saved = '';
  await restoreSave();
  renderAll();
}

// A Save setup is being written (saveDirect): the values written are read from the setup on screen only once the app
// has handed over the game's file, so another browser tab's pick is not followed meanwhile (followKept).
let savingSetup = false;

/**
 * Save the setup into the game through the app: added to the file as it is now (the game may
 * have saved since the page read it; with `replace`, in place of the setup of that name), never while the game runs. `msg` shows why not; -> saved?
 */
async function saveDirect({ name, track, surface, params, replace }, msg) {
  savingSetup = true; // until the finally below: nothing before the try can throw
  const now = new Date(); // the new setup's time: with its name, its key in the list once the file is written
  try {
    const { bytes, etag } = await saveThrough(companion, fresh => {
      const base = parseSave(fresh);
      const template = templateIn(base);
      // the setup of that name as the file is now (the game may have saved since the dialog opened); none: only added
      const old = replace ? sameNamed(base, S.data.saveId, name, template) : null;
      return withSetup(base, template, { name, track, surface, params, replace: old ?? undefined }, now);
    });
    compRun++; // a refresh still under way read the file from before
    S.comp.gameRunning = false;
    S.comp.hasSave = true;
    S.comp.etag = etag;
    useSave(bytes, { name: SAVE_FILE, time: new Date(), fromGame: true });
    showSaved(now.getTime() + name);
    trackEvent('setups-save-direct');
    S.saved = sentences(tr('Saved "{0}" into the game.', name), tr('Start the game to use it.'),
      tr('The companion app kept the file from before as a backup.'));
    S.savedKind = 'done';
    renderAll();
    return true;
  } catch (e) {
    if (e.code === 'unreachable') {
      await loseCompanion(); // closes the dialog: the status line says it
      renderAll();
      return false;
    }
    // refused, or the app failed (it says why): the connection stays
    if (e.code === 'game-running') {
      S.comp.gameRunning = true;
      renderStatus();
    }
    say(msg, refusalText(e, !!replace), true);
    return false;
  } finally {
    savingSetup = false;
  }
}

/**
 * The save setup the edited one came from, in `save`, found by its time and name rather than its
 * place in the list: the game may have added or removed setups since the page read the file, and
 * the save starts from the game's file as it is now, not the one the setup was picked in. None
 * when it is gone (addSetup then copies the newest).
 */
function templateIn(save) {
  if (S.current.kind !== 'save') return undefined;
  const car = save.cars.find(c => (c.id.s ?? c.id) === S.data.saveId);
  const hit = car && listSetups({ cars: [car] }).find(s => s.time.getTime() + s.name === S.current.key);
  return hit ? car.setups[hit.index] : undefined;
}

/** The save setup of this car in `save` that a list tile's key (its time and name) names, found by those rather than by
 *  its place in the list (the game may have added or removed setups since the page read the file); null when gone. */
function savedSetupIn(save, key) {
  const car = save.cars.find(c => (c.id.s ?? c.id) === S.data.saveId);
  const hit = car && listSetups({ cars: [car] }).find(s => s.time.getTime() + s.name === key);
  return hit ? car.setups[hit.index] : null;
}

// A delete or a rename of a setup of the game's file is under way: a second press or submit does nothing.
let listEditing = false;

/** Deleting, renaming and (task 49) moving are offered only while the page can write the game's file: the app is
 *  connected and the list comes from the game's file, not from a file the player picked. */
const canEditList = () => COMPANION && S.comp.state === 'connected' && Boolean(S.saveFile?.fromGame);

/** The file the app just wrote becomes the page's copy of it, as after a save. */
function useWritten({ bytes, etag }) {
  compRun++; // a refresh still under way read the file from before
  S.comp.gameRunning = false;
  S.comp.hasSave = true;
  S.comp.etag = etag;
  useSave(bytes, { name: SAVE_FILE, time: new Date(), fromGame: true });
}

/** The setup to delete or rename is no longer in the game's file (the game changed it meanwhile): nothing was written,
 *  the list is read again from the file as it is. */
async function readListAgain() {
  const run = ++compRun;
  let got;
  try {
    got = await readCompanion(undefined);
  } catch (e) {
    if (run !== compRun) return;
    if (e.code === 'unreachable') { await loseCompanion(); renderAll(); return; }
    got = { failed: e };
  }
  if (run !== compRun || S.comp.state !== 'connected') return;
  applyCompanion(got);
  renderAll();
}

/** A delete or a rename that was refused or failed. The app no longer answering is as with a save (-> true: said by the
 *  companion line); otherwise the game running is noted. */
async function editFailed(e) {
  if (e.code === 'unreachable') {
    await loseCompanion(); // closes the dialog: the status line says it
    renderAll();
    return true;
  }
  if (e.code === 'game-running') S.comp.gameRunning = true;
  return false;
}

/**
 * The delete button of a tile: asks, then removes that setup from the game's file as it is now (found by its time and
 * name; the game may have changed the file since the list was read), through the app, never while the game runs. The
 * setup on screen being the deleted one, the page shows the game default for its surface, with no question: its
 * unsaved changes were of the setup just deleted. Another setup on screen stays as it is.
 */
async function deleteClicked(key, name) {
  if (listEditing || !canEditList()) return;
  if (!confirm(sentences(tr('Delete "{0}" from the game?', name), tr('The companion app keeps the file from before as a backup.')))) return;
  listEditing = true;
  const gone = new Error('gone');
  try {
    const written = await saveThrough(companion, fresh => {
      const base = parseSave(fresh);
      const setup = savedSetupIn(base, key);
      if (!setup) throw gone; // nothing is written
      const bytes = serializeSave(removeSetup(base, setup));
      parseSave(bytes); // never hand over something this reader could not read back
      return bytes;
    });
    useWritten(written);
    if (S.current?.kind === 'save' && S.current.key === key) showDefaultFor(S.current.surface);
    S.saved = sentences(tr('Deleted "{0}" from the game.', name), tr('The companion app kept the file from before as a backup.'));
    S.savedKind = 'done';
    renderAll();
  } catch (e) {
    if (e === gone) {
      await readListAgain();
    } else if (!(await editFailed(e))) {
      S.saved = e.code === 'game-running'
        ? sentences(tr('Not deleted: the game is running.'), tr('Close the game, then delete it again.'))
        : tr('Not deleted: {0}', e.reason ?? e.code ?? e.message);
      S.savedKind = 'bad';
      renderStatus();
    }
  } finally {
    listEditing = false;
  }
}

/** The game default for `surface` (else the first) on screen, with the tyres it starts on: as a click on it would show
 *  it, without the question about unsaved changes. */
function showDefaultFor(surface) {
  const d = S.data.setups.find(x => x.surface === surface) ?? S.data.setups[0];
  const src = { kind: 'default', key: d.name };
  const own = setupOf(src);
  S.current = { ...src, ...own, base: { ...own.values } };
  S.compound = compoundFor(own.surface);
  S.notes = {}; S.errors = {}; S.saveName = null; S.linkMsg = '';
  rememberCurrent();
  shareGearing();
}

/**
 * The rename button of a tile: a small dialog built as the save dialog is (and closed with it when the app stops
 * answering). The name as fitSaveName reads it; the same as the old name closes with nothing written; another setup's
 * name in the list is refused (a rename never replaces).
 */
function openRenameDialog(key, old) {
  if (listEditing || !canEditList()) return;
  const name = h('input', { type: 'text', id: 'rename-name', maxlength: SAVE_NAME_MAX, autocomplete: 'off', value: old.slice(0, SAVE_NAME_MAX) });
  const err = h('p', { class: 'savemsg', role: 'status' });
  const submit = h('button', { type: 'submit', class: 'act' }, tr('Rename'));
  const dlg = h('dialog', { class: 'savedlg', 'aria-labelledby': 'renamedlg-title' },
    h('form', { onsubmit: async e => {
      e.preventDefault();
      if (listEditing) return; // a rename or a delete is under way
      const next = fitSaveName(name.value);
      if (!next) return say(err, tr('Give the setup a name.'), true);
      if (next === old) { dlg.close(); return; }
      if (S.mine.some(x => x.name === next)) return say(err, tr('A setup with this name is already in the game.'), true);
      listEditing = true;
      submit.disabled = true;
      try {
        if (await renameInGame(key, old, next, err)) dlg.close();
      } finally {
        listEditing = false;
        submit.disabled = false;
      }
    } },
    h('h2', { id: 'renamedlg-title' }, tr('Rename setup')),
    h('label', {}, h('span', {}, tr('Name')), name),
    err,
    h('div', { class: 'dlgbtns' },
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, tr('Cancel')),
      submit)));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  name.select();
}

/**
 * Rename the setup `key` (named `old`) to `name` in the game's file as it is now, through the app, never while the game
 * runs; found by its time and name, written only when no other setup of this car has that name by now. Its time, stage,
 * surface and values stay, and its place in the list. On screen, it stays on screen under its new name, with its
 * unsaved changes. `msg` (the dialog's line) shows why not; -> done (the dialog closes)?
 */
async function renameInGame(key, old, name, msg) {
  const gone = new Error('gone'), taken = new Error('taken');
  try {
    const written = await saveThrough(companion, fresh => {
      const base = parseSave(fresh);
      const setup = savedSetupIn(base, key);
      if (!setup) throw gone; // nothing is written
      if (sameNamed(base, S.data.saveId, name)) throw taken;
      const bytes = serializeSave(renameSetup(base, setup, name));
      parseSave(bytes); // never hand over something this reader could not read back
      return bytes;
    });
    const shown = S.current?.kind === 'save' && S.current.key === key;
    useWritten(written);
    S.ref = refRenamed(S.ref, key, key.slice(0, -old.length) + name); // the reference renamed stays the reference
    if (shown) {
      S.current = { ...S.current, key: S.current.key.slice(0, -old.length) + name, name };
      rememberCurrent();
    }
    S.saved = tr('Renamed "{0}" to "{1}".', old, name);
    S.savedKind = 'done';
    renderAll();
    return true;
  } catch (e) {
    if (e === gone) {
      await readListAgain();
      return true;
    }
    if (e === taken) return say(msg, tr('A setup with this name is already in the game.'), true), false;
    if (await editFailed(e)) return false;
    if (e.code === 'game-running') renderStatus();
    say(msg, e.code === 'game-running'
      ? sentences(tr('Not renamed: the game is running.'), tr('Close the game, then rename it again.'))
      : tr('Not renamed: {0}', e.reason ?? e.code ?? e.message), true);
    return false;
  }
}

/**
 * Move the setup `key` to its place in `list` (the own setups in the new order) in the game's file as it is now, through
 * the app, never while the game runs: next to the same neighbour as on the screen (the one above it, or below it when it
 * goes to the top), both found by time and name, so a file the game changed meanwhile still gets the place the player
 * saw. Shown at once; the list goes back to the file's order when it fails. The moved setup or its neighbour gone from
 * the file, or the file already in that order: nothing written (the app would keep a backup of an unchanged file), the
 * list read again. No message when it worked; a refusal says why where a delete's does. The setup on screen and its
 * unsaved changes stay. `focus`: the grip keeps the focus (the arrow keys), unless the player put it elsewhere meanwhile.
 */
async function moveInGame(list, key, focus) {
  const at = list.findIndex(s => ownKey(s) === key);
  const place = at > 0 ? { after: ownKey(list[at - 1]) } : { before: ownKey(list[1]) };
  const gone = new Error('gone'), same = new Error('same');
  listEditing = true;
  movedOrder = list.map(ownKey);
  renderList();
  if (focus) focusGrip(key);
  try {
    const written = await saveThrough(companion, fresh => {
      const base = parseSave(fresh);
      const setup = savedSetupIn(base, key), near = savedSetupIn(base, place.after ?? place.before);
      if (!setup || !near) throw gone; // nothing is written
      const next = moveSetup(base, setup, place.after ? { after: near } : { before: near });
      if (next.cars.every((c, i) => c.setups.every((x, j) => x === base.cars[i].setups[j]))) throw same; // nothing to write
      const bytes = serializeSave(next);
      parseSave(bytes); // never hand over something this reader could not read back
      return bytes;
    });
    movedOrder = null;
    useWritten(written);
    S.saved = '';
    renderAll();
  } catch (e) {
    movedOrder = null;
    if (e === gone || e === same) {
      await readListAgain();
    } else if (!(await editFailed(e))) {
      S.saved = e.code === 'game-running'
        ? sentences(tr('Not moved: the game is running.'), tr('Close the game, then move it again.'))
        : tr('Not moved: {0}', e.reason ?? e.code ?? e.message);
      S.savedKind = 'bad';
      renderStatus();
      renderList();
    }
  } finally {
    listEditing = false;
  }
  // the redraws took the focus away (the old grip is gone): back to the grip, but not from where the player put it meanwhile
  const now = document.activeElement;
  if (focus && (!now || now === document.body || now === gripOf(key))) focusGrip(key);
}

/** The link to the app's latest release: on the companion line (`cls`: the page's filled main button), and after the
 *  line under a run's timeline that says saving a run needs the app (the ordinary act). */
function getAppLink(cls = 'act') {
  return h('a', { class: cls, href: GET_APP, target: '_blank', rel: 'noopener', onclick: () => trackEvent('setups-companion-get') }, tr('Get the app'));
}

/** The companion line of the status bar: the page's one row at the top. `saveAs`: Share setup, Save setup… and their
 *  messages, at its right end, in every state. */
function companionLine(saveAs) {
  const { state, gameRunning, hasSave, problem } = S.comp;
  if (state === 'connected') {
    const text = problem ? h('span', { class: 'bad' }, problem)
      : !hasSave ? sentences(tr('Companion app connected, but the game has no setups file yet.'), tr('Save one setup in the game first.'))
        : gameRunning ? sentences(tr('Companion app connected.'), tr('The game is running: close it before you save a setup.'))
          : sentences(tr('Companion app connected.'), tr('Setups are read from the game and saved into it.'));
    return h('div', { class: 'conn' }, h('span', { class: 'ok' }, '●'), text,
      h('button', { type: 'button', class: 'linkbtn', onclick: disconnectCompanion }, tr('Disconnect')), saveAs);
  }
  const intro = sentences(tr('The companion app saves your setups straight into the game and records your runs, so you can replay and analyse them here.'),
    tr('The app also has an MCP server: ask Claude or ChatGPT about your runs and let it save a setup into the game.'),
    tr('It is free and open source.'));
  const text = {
    idle: intro,
    connecting: intro,
    asking: sentences(tr('Your browser is asking if this page may reach apps on this PC.'), tr('Allow it, then press Connect again.')),
    missing: sentences(tr('The companion app did not answer.'), tr('Start acr-setup-studio-companion.exe, then press Connect again.')),
    blocked: sentences(tr('Your browser is blocking this page from reaching apps on this PC.'),
      tr('Allow it in the site settings (the icon left of the address), then press Connect again.')),
    lost: STOPPED,
    old: sentences(tr('This companion app is too old for this page.'), tr('Get the current one.')),
  }[state];
  // the text wraps in its own box, the two buttons stay beside it: Get the app filled (the thing to do), Connect outlined
  return h('div', { class: 'conn' },
    h('span', { class: state === 'idle' || state === 'connecting' || state === 'asking' ? 'conntext' : 'conntext bad' }, text),
    getAppLink('btn-fill'),
    h('button', { type: 'button', class: 'btn-outline', disabled: state === 'connecting',
      onclick: () => connectCompanion({ click: true }) }, tr('Connect')),
    saveAs);
}

// ------------------------------------------------------------------ choosing a setup

/** A list setup as it is in the game, the save file, a run file or a link: `{ name, values, surface, track, version,
 *  index }` (a run file's and a link's also `entry`); null for a run file's setup that is no longer in the list. */
function setupOf(src) {
  if (src.kind === 'run') return runSetupAsOwn(runEntries().find(e => e.key === src.key));
  if (src.kind === 'link') return runSetupAsOwn(S.links.find(e => e.key === src.key));
  // a game default and an own setup are read as the Gearing calculator tab reads them (setupList.js)
  return src.kind === 'default' ? defaultSetup(S.data, src.key) : ownSetup(S.data, paramsFor, S.mine, src.key);
}

/** The tyres a setup for `surface` starts on. */
const compoundFor = surface => startCompound(S.data, surface);

// ------------------------------------------------------------------ a run file's setup
//
// A run file can hold the setup selected when it was saved (runfile.js). Opening it selects the list setup that is
// the same, else the file's setup itself, as a setup of kind 'run' (runsetup.js): one more entry, first in the
// list, while that run is loaded and for as long as it is the setup on screen. It is edited, checked and saved into
// the game like an own setup.

/** What runsetup.js needs of the car: its settings, default setups, tyres, surfaces and the game's stages. */
function runCar() {
  return { params: S.data.params, setups: S.data.setups, compounds: S.data.compounds,
    surfaces: [...new Set([...S.data.setups.map(d => d.surface), ...allSurfaces()])], stages: S.stages, paramsFor, compoundFor };
}

/** The page's list setups, in the list's order, as runsetup.js compares them: { src, name, surface, values }. A
 *  link's setups come first, as in the list; with none opened, the defaults and the own setups as before. */
function listForRun() {
  return [...S.links.map(e => ({ kind: 'link', key: e.key })),
    ...[...S.data.setups.map(d => ({ kind: 'default', key: d.name })), ...S.mine.map(s => ({ kind: 'save', key: s.time.getTime() + s.name }))]]
    .map(src => ({ src, ...setupOf(src) }));
}

/** The loaded run's setup, if it holds one: runSetupChoice's answer (null: none, or its surface is not the car's). A
 *  setup saved with an empty surface finds it from the list, the run's stage and the car's first default setup. */
const loadedRunChoice = () => (S.replay?.setup ? runSetupChoice(S.replay.setup, runCar(), listForRun(), S.replay.run?.track) : null);

/** The list's entries for a run file's setup, first in the list: the loaded run's (unless a list setup is the same)
 *  and the one on screen, once each. */
function runEntries() {
  const out = [];
  const loaded = loadedRunChoice();
  if (loaded?.entry) out.push(loaded.entry);
  if (S.current?.kind === 'run' && !out.some(e => e.key === S.current.key)) out.push(S.current.entry);
  return out;
}

/** A run file's or a link's setup (runsetup.js's) in setupOf's shape, or null. */
function runSetupAsOwn(entry) {
  return entry ? { name: entry.name, values: { ...entry.values }, surface: entry.surface, track: null, version: null, index: null, entry } : null;
}

/** Opening a run file: the setup it holds on screen, as a click on it in the list would, with its tyres. Asks first
 *  when the setup on screen has unsaved changes; on No it stays. */
function selectRunSetup() {
  const choice = loadedRunChoice();
  if (choice) pick(choice.src, { compound: choice.compound });
}

// ------------------------------------------------------------------ a link that holds a setup
//
// Share setup copies a link that holds the setup on screen, with its unsaved changes (sharelink.js). Opening such a
// link, on load or pasted into the open tab, puts its setup on screen as a setup of kind 'link': read like a run
// file's (runsetup.js), first in the list for as long as the page is open, kept like a run file's setup after that.
// It is edited, checked and saved into the game like an own setup.

const SHARE_LABEL = tr('Share setup');
// where the browser refuses the clipboard (the link is put into the address bar)
const SHARE_REFUSED = tr('The link is in the address bar.');
const LINK_BAD = tr('This link does not hold a setup for this car.');

/** The hash of a link that holds the setup on screen: its name, its surface, the tyres selected and its values as
 *  they are now. */
function shareHash() {
  return encodeShare({ name: S.current.name, surface: S.current.surface ?? '', values: S.current.values, compound: S.compound },
    S.data.params);
}

// The hash Share setup put into the address bar itself (the clipboard refused), while it may still be there; else null.
let sharedInAddress = null;

/**
 * Share setup: the link to the clipboard, and "Copied" on the button for a moment (as app.js copyButton), not narrower
 * meanwhile, so nothing next to it moves. Where the browser refuses the clipboard, the link goes into the address bar
 * and the line beside the buttons says so (the button keeps its text) until the setup on screen changes or the next
 * click. Also while a run is loaded: it changes nothing on the page.
 */
async function shareClicked() {
  trackEvent('setups-share');
  if (S.saved && S.savedKind === 'link') { S.saved = ''; renderStatus(); } // the next click: that line goes
  const hash = shareHash();
  try {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}${hash}`);
  } catch {
    history.replaceState(history.state, '', hash);
    sharedInAddress = hash;
    S.saved = SHARE_REFUSED; S.savedKind = 'link';
    renderStatus();
    return;
  }
  const button = $('#share-setup'); // the bar may have been drawn again meanwhile
  if (!button) return;
  button.style.minWidth = `${button.offsetWidth}px`;
  button.textContent = tr('Copied');
  setTimeout(() => { button.textContent = SHARE_LABEL; button.style.minWidth = ''; }, 1500);
}

/** The setup on screen changed (rememberCurrent): the line about a link in the address bar goes, and so does that link
 *  from the address if the address still holds exactly the hash Share setup put there (a reload would open it). */
function forgetShareFallback() {
  if (S.saved && S.savedKind === 'link') S.saved = '';
  if (sharedInAddress === null) return;
  if (location.hash === sharedInAddress) history.replaceState(history.state, '', location.pathname + location.search);
  sharedInAddress = null;
}

/** A link's setup into the list: first, once (by its key). */
function addLink(entry) {
  S.links = [entry, ...S.links.filter(e => e.key !== entry.key)];
}

/**
 * The link in the address, if it is a setup link (#setup=…): the address is cleaned (its path and query stay), and its
 * setup is read like a run file's (runsetup.js) and put on screen as a click on it in the list would (asked first
 * when the setup on screen has unsaved changes). One the page cannot use says so, and the page goes on as without it.
 * -> whether its setup is on screen.
 */
function openLink() {
  const got = decodeShare(location.hash, S.data.params);
  if (!got) return false; // not a setup link: nothing changes
  history.replaceState(history.state, '', location.pathname + location.search);
  let own = null;
  try {
    if (!got.error) own = runSetupOwn(readRunSetup(got), runCar());
  } catch (e) {
    console.warn('The link could not be read:', e);
  }
  if (!own) {
    S.linkMsg = LINK_BAD;
    renderStatus();
    return false;
  }
  addLink(own);
  if (!pick({ kind: 'link', key: own.key }, { compound: own.compound })) {
    renderList(); // kept the setup on screen: the link's is in the list for later
    return false;
  }
  trackEvent('setups-open-link');
  return true;
}

/**
 * Show a list setup. It brings its own gearing and tyres (`compound`: these tyres instead), so they are shared with
 * the Gearing tab, except at boot (which shares only after applying the Gearing tab's). -> switched?
 */
function pick(src, { boot = false, compound = null } = {}) {
  const own = setupOf(src);
  if (!own) return false; // a run file's entry that is gone: nothing to switch to, nothing to ask
  if (S.current && changed(P(), S.current.values, S.current.base).size
      && !confirm(sentences(tr('Your changes to this setup are not saved.'), tr('Switch anyway?')))) return false;
  S.current = { ...src, ...own, base: { ...own.values } };
  S.compound = compound ?? own.entry?.compound ?? compoundFor(own.surface);
  S.notes = {}; S.errors = {}; S.saved = ''; S.saveName = null; S.linkMsg = '';
  renderAll();
  if (!boot) {
    rememberCurrent();
    shareGearing();
  }
  return true;
}

/**
 * After a save: the setup on screen becomes the one just saved, as it is in the file, so its
 * values are no longer unsaved changes and the list marks it. Nothing to confirm: the edits are
 * in it. Found by `key`, the time and name it was written with (saveDirect), not by its place: a save over a setup
 * takes that setup's place in the file and a new one goes last (addSetup), and the game may hold other setups of that
 * name, or of that time. The save is done by now, so a switch that fails must not read as a failed save: it only
 * leaves the setup as it was.
 */
function showSaved(key) {
  try {
    if (!S.mine.some(s => s.time.getTime() + s.name === key)) return;
    const src = { kind: 'save', key };
    const own = setupOf(src);
    if (own.surface !== S.current.surface) S.compound = compoundFor(own.surface);
    S.current = { ...src, ...own, base: { ...own.values } };
    S.notes = {}; S.errors = {}; S.saveName = null;
    rememberCurrent();
    shareGearing();
  } catch (e) {
    console.warn('The saved setup could not be shown:', e);
  }
}

// ------------------------------------------------------------------ the reference setup
//
// The player ticks any setup of the list as the reference (reference.js): its values show in grey beside the values on
// screen (renderEditor), its measurements under the setup's own (measureRows). At most one, never kept, never an edit:
// it asks nothing, changes no value and works while a run is loaded (it is only read).

/**
 * The reference as it stands, the one question every renderer asks: `{ kind, key, name, values, surface, ... }` (setupOf's
 * shape, `name` as the page shows it), or null. It stops being one (S.ref back to null) when it is the setup on screen
 * or the list no longer has it: deleted, its run closed, the save file closed or replaced. An own setup is in the list only
 * while the list shows the own tiles (renderList: the save file read, S.saveStatus 'ready'): a file that could not be
 * opened keeps S.mine but shows no own tile, so no own setup is the reference then.
 */
function refSetup() {
  let own = null;
  S.ref = refStanding(S.ref, S.current, src => {
    const listed = src.kind === 'save' ? S.saveStatus === 'ready' && S.mine.some(s => ownKey(s) === src.key)
      : src.kind === 'default' ? S.data.setups.some(d => d.name === src.key) : true;
    own = listed ? setupOf(src) : null;
    return Boolean(own);
  });
  return S.ref && own ? { ...own, ...S.ref, name: shownName({ ...S.ref, name: own.name }) } : null;
}

/** A tile's checkbox, or the × beside the reference's name: `next` is the new reference (reference.js refChosen), or
 *  null. Counted when one is set. The rows of setup values stay where they are on screen (keepRows). `focus`: the setup
 *  whose tile's checkbox gets the focus after (the ×, which the redraw takes away). */
function setRef(next, { focus = null } = {}) {
  const was = S.ref;
  S.ref = next;
  if (next && !sameSetup(next, was)) trackEvent('setups-set-reference');
  keepRows(() => {
    compute();
    renderList();
    renderMeasures();
    renderEditor();
  });
  if (focus) [...($('#list')?.querySelectorAll('input[data-ref]') ?? [])].find(i => i.dataset.ref === `${focus.kind}:${focus.key}`)?.focus({ preventScroll: true });
}

/**
 * Run `fn` (which draws the page again) and keep the rows of setup values where they were on screen: the first row of the
 * editor in the window stays in place (anchored, on its field), as a value's field does when it changes. The measurements
 * above the editor gain or lose a line per cell with a reference; pinned beside the editor nothing above the rows changes,
 * so there it scrolls only if the rows themselves change height (a narrow editor puts the reference's value on a second
 * line). No row in the window: nothing is kept.
 */
function keepRows(fn) {
  const rows = [...($('#editor')?.querySelectorAll('.prow') ?? [])];
  const seen = rows.find(r => { const b = r.getBoundingClientRect(); return b.bottom > 0 && b.top < window.innerHeight; });
  const id = seen?.querySelector('.plabel')?.htmlFor?.slice('in-'.length);
  if (id) anchored(id, fn);
  else fn();
}

/** The one question every change of a setup value or of the tyres asks first. While a run is loaded the setup is
 *  locked: the replay is for reading the values next to it, and a change would not show in the recorded motion. */
const setupLocked = () => Boolean(S.replay);

function setValue(id, v) {
  if (setupLocked()) return; // nothing written, nothing counted
  trackEvent('setups-edit-value');
  S.current.values = settle(P(), { ...S.current.values, [id]: v });
  S.saved = '';
  rememberCurrent();
  if (isGearingParam(P().find(p => p.id === id))) shareGearing();
  anchored(id, renderAll);
}

/**
 * Run `fn` (which re-renders) and keep the field `id` where it was on screen. The measurements
 * above the editor change height as values change (a warning line, a row, a wrapped cell); left
 * alone, the field being edited would jump with them.
 */
function anchored(id, fn) {
  const top = () => document.getElementById(`in-${id}`)?.getBoundingClientRect().top;
  const before = top();
  fn();
  const after = top();
  if (before !== undefined && after !== undefined && Math.abs(after - before) > 0.5) window.scrollBy(0, after - before);
}

// ------------------------------------------------------------------ press and lift

// The body on its springs, dampers, bump stops and anti-roll bars, the wheels welded to the
// ground (dynamics.js). Built for the setup on screen; rebuilt when it changes.
const SIM = { on: false, sim: null, corners: null, frame: 0, last: 0, values: null, pending: null, weld: false, changedAt: 0, dirty: false, speed: 1 }; // speed: press and lift's slow motion, 1 = real time, not kept

/**
 * The floor for the simulation, the points the body stops on in press and lift. Drive round 129: per lane of the floor
 * (S.game.floorLanes, lane 0 first), the points of that lane's lower hull (floorHull, the only points of it that can touch
 * flat ground, at any pitch and roll) at that lane's x, nose and tail included: the real body is there, so a car lifted
 * far enough by one end puts its other end on the ground as the real one would. A lane without a point gives none. Each
 * point with its lane and its height over the ground at the static solution (the body frame's origin sits -BaseY above the
 * wheel centres, which the layout puts at their loaded height). Drive round 129 fix 1: then each lane's ride points
 * (S.game.rideLanes), one per lane and axle with a ride value, at the lane's x and the axle's z, `ride` its axle: what
 * the ride-height labels read, so a label's reading is a point the body stops on and none reads under 0 mm.
 * -> [{ x, z, lane, h0, ride? }]
 */
function floorPoints(L) {
  const baseY = z => S.game.baseY.rear + (S.game.baseY.front - S.game.baseY.rear) * (z - L.zr) / (L.zf - L.zr);
  const stops = S.game.floorLanes.flatMap(({ x, profile }, lane) => floorHull(profile).map(({ y, z }) => ({ x, y, z, lane })));
  const hull = stops.map(({ x, y, z, lane }) => ({ x, z, lane, h0: L.bodyY(z) - baseY(z) + y }));
  // a ride value is from the wheel centre, which sits BaseY below the body frame's origin at its axle
  const ride = ['front', 'rear'].flatMap(w => S.game.rideLanes[w].map(({ x, lane, y }) => {
    const z = w === 'front' ? L.zf : L.zr;
    return { x, z, lane, h0: L.bodyY(z) + y, ride: w };
  }));
  return [...hull, ...ride];
}

/**
 * Drive round 121: what the ride-height labels take from the floor's contact with the ground (BodySim.floorTouch, `z`
 * the axles along the car): `depth`, the deepest point's depth under the ground (m, 0 when none touches); `grounded`,
 * per axle and side, whether a point that touches is counted for that label: on that side (the sign of its x; drive
 * round 129: a point of the middle lane, x = 0, on both sides) and nearer that axle than the other; `give` (fix 1), per
 * axle and side, how far that label is raised to hide the ground's give: the deepest of the points counted for it, or
 * with none the deepest overall (a car pressed flat onto its lowest point reads 0 mm at the other axle too, not less).
 * One depth for all labels made an axle that touched less deeply read the difference. Drive round 122: `touching`, every
 * point on the ground with its side and (round 129) its lane, for the view to draw that lane red there.
 * -> { depth, grounded: { front: { 1, [-1] }, rear: { 1, [-1] } }, give: (the same shape), touching: [{ x, z, side, lane }] }
 */
function floorContact(touch, z) {
  const grounded = { front: { 1: false, [-1]: false }, rear: { 1: false, [-1]: false } };
  const own = { front: { 1: 0, [-1]: 0 }, rear: { 1: 0, [-1]: 0 } };
  const touching = [];
  let depth = 0;
  for (const q of touch) {
    if (!(q.depth > 0)) continue;
    depth = Math.max(depth, q.depth);
    touching.push({ x: q.x, z: q.z, side: Math.sign(q.x), lane: q.lane });
    const df = Math.abs(q.z - z.front), dr = Math.abs(q.z - z.rear);
    if (df === dr) continue;
    const w = df < dr ? 'front' : 'rear';
    for (const side of q.x === 0 ? [1, -1] : [Math.sign(q.x)]) {
      grounded[w][side] = true;
      own[w][side] = Math.max(own[w][side], q.depth);
    }
  }
  const give = Object.fromEntries(['front', 'rear'].map(w => [w, { 1: grounded[w][1] ? own[w][1] : depth, [-1]: grounded[w][-1] ? own[w][-1] : depth }]));
  return { depth, grounded, give, touching };
}

/**
 * The same contact at rest, before the simulation runs (renderView): the floor points (floorPoints) at their static
 * heights, a point with its h0 under the ground touching that far in. The labels follow the simulation's rule: a label is
 * red while a floor point counted for it is under the ground, and reads the lowest ride point of its side's lanes and the
 * middle lane (drive round 129 fix 1) raised by the deepest such point's depth; that point need not be at the axle, so a
 * red label can read well over 0 mm, and the ride points are among them, so none reads under 0 mm.
 * -> as floorContact
 */
function restContact(L) {
  return floorContact(floorPoints(L).map(q => ({ x: q.x, z: q.z, lane: q.lane, depth: Math.max(0, -q.h0) })), { front: L.zf, rear: L.zr });
}

/** Along the car, the whole car's centre of mass in the simulation: the body's at `z0` (where the sprung loads balance, BodySim), each axle's unsprung mass (hubs, a live axle's body) at that axle. */
function centreOfMassZ(L, z0) {
  const hubs = ['front', 'rear'].map(w => [2 * S.axles[w].unsprungMass, w === 'front' ? L.zf : L.zr]);
  const body = 2 * (S.axles.front.sprungMass + S.axles.rear.sprungMass);
  return (body * z0 + hubs.reduce((a, [m, z]) => a + m * z, 0)) / (body + hubs.reduce((a, [m]) => a + m, 0));
}

function buildSim() {
  if (!S.measures) return;
  const key = simKey(), axles = {};
  for (const w of ['front', 'rear']) axles[w] = new AxleSim(S.axles[w], setupFor(S.game, w, S.current.values), S.measures[w].m.travel);
  const L = viewLayout({ car: S.game, axles: S.measures });
  const comp = compoundOf(S.game, S.compound);
  const tyres = Object.fromEntries(['front', 'rear'].map(w =>
    [w, { stiffness: S.measures[w].stiffness, damping: comp[w].tyre.damping || 450 }]));
  // drive round 129 fix 1: the floor only while the Floor checkbox is ticked (the key, simKey); unticked the body goes down as
  // far as the suspension, its bump stops and the tyres let it, and nothing of the floor touches the ground
  SIM.sim = new BodySim(S.game, axles, { zf: L.zf, zr: L.zr }, { welded: key.weld, tyres, floor: key.floor ? floorPoints(L) : [] });
  SIM.sim.dampers = !$('#nodamp').checked;
  view.cgZ = centreOfMassZ(L, SIM.sim.z0);
  SIM.axleZ = { front: L.zf, rear: L.zr }; // floorContact: which axle a floor point is nearer
  SIM.corners = Object.fromEntries(['front', 'rear'].map(w => [w,
    { 1: new Corner(S.axles[w].susp), [-1]: new Corner(S.axles[w].susp), rod: axles[w].rod }]));
  SIM.values = S.current.values;
  SIM.built = key;
}

/**
 * The car on its suspension is always live: grab a dot or the
 * centre line to move it. The loop idles while the car is at rest and nobody holds it, and the
 * simulation is rebuilt for a changed setup only once the value stops changing (building it takes
 * a moment); until then the 3D view shows the static solution.
 */
/**
 * Drive round 129 fix 1: whether the floor takes part in press and lift and in the contact the labels read (at rest and in
 * the simulation): the Floor checkbox, read here alone. Unticked the floor is neither drawn (the view's own flag) nor stopped
 * on; the page loaded with it kept hidden starts without it.
 */
const floorInContact = () => $('#floorbox')?.checked ?? true;

/** What the simulation was built for: the setup's values, the welding, the tyres fitted, (drive round 129 fix 1) the floor. */
const SIM_KEYS = ['values', 'weld', 'compound', 'floor'];
const simKey = () => ({ values: S.current.values, weld: $('#weld').checked, compound: S.compound, floor: floorInContact() });
const simCurrent = () => SIM.sim && SIM.built && SIM_KEYS.every(k => SIM.built[k] === simKey()[k]);

function startSim() {
  if (SIM.on || !S.measures || S.replay) return;
  SIM.on = true;
  view.mode = 'push';
  showHelp(localStorage.getItem('acr-setup-studio-pushhelp') === 'shown'); // hidden until asked for
  SIM.last = 0;
  SIM.frame = requestAnimationFrame(simFrame);
}

function simFrame(ts) {
  if (!SIM.on) return;
  SIM.frame = requestAnimationFrame(simFrame);
  if (!S.measures) return;
  const now = performance.now();
  if (!SIM.sim || !simCurrent()) {
    const key = simKey();
    if (!SIM.pending || SIM_KEYS.some(k => SIM.pending[k] !== key[k])) {
      SIM.pending = key; SIM.changedAt = now;
    }
    if (now - SIM.changedAt < 300) return; // still changing: the static view stands in
    const push = SIM.sim?.push;
    buildSim();
    if (push) SIM.sim.grab(push.x, push.z);
    SIM.dirty = true;
  }
  const dt = SIM.last ? Math.min(1 / 30, (ts - SIM.last) / 1000) : 1 / 60;
  SIM.last = ts;
  if (SIM.sim.atRest() && !SIM.dirty) return; // nothing moves: nothing to draw
  SIM.dirty = false;
  SIM.sim.advance(dt * SIM.speed);
  const snap = SIM.sim.snapshot();
  const contact = floorContact(SIM.sim.floorTouch(), SIM.axleZ);
  const deg = r => r * 180 / Math.PI;
  const axles = {};
  for (const w of ['front', 'rear']) {
    const M = S.measures[w], ax = S.axles[w];
    const states = {}, heights = {}, angles = {};
    for (const c of snap.filter(x => x.w === w)) {
      // on a live axle the other wheel's travel moves this one too
      const other = snap.find(x => x.w === w && x.side !== c.side);
      const st = SIM.corners[w][c.side].solve(M.m.travel + c.fromRest, SIM.corners[w].rod, M.m.travel + other.fromRest);
      states[c.side] = st;
      // body over the ground at the wheel: the exact static height (as in the table), moved by
      // what the simulation did since its own rest on its suspension alone (its 1 mm tables rest a fraction away
      // from it; drive round 121 fix 1: from there, as the floor's points are, so a label and the floor's points move
      // together; a label reads its side's lowest ride point, which the body stops on, so never under 0 mm, and a red
      // one over 0 mm when the point on the ground is not at the axle)
      heights[c.side] = M.loadedRadius - M.m.travel + c.rise;
      angles[c.side] = {
        toeOut: -deg(st.toeIn - ax.design.toeIn),
        camber: (S.current.values[`Wheels.${cap(w)}.Camber`] ?? ax.hub.StaticCamber ?? 0) + deg(st.camber - ax.design.camber),
      };
    }
    axles[w] = { axle: ax, m: M.m, tyre: M.tyre, disc: M.disc, loadedRadius: M.loadedRadius, states, heights, grounded: contact.grounded[w], give: contact.give[w], angles, ring: M.ring };
  }
  const s = SIM.sim.s;
  view.handForce = SIM.sim.grabForce();
  view.set({ car: S.game, axles, body: { y: s.y, p: s.p, r: s.r }, touching: contact.touching });
  drawReadout(snap, SIM.sim.arbForce);
}

/**
 * The values in the top left of the 3D view (drawReadout): per corner, how far the suspension has moved from
 * rest, what it holds, and the tyre's load and squash; the anti-roll bars' forces; where the weight is. At rest, from
 * the static measurements; while pushing, live from the simulation; in a replay, from the recording.
 */
let lastReadout = []; // what the readout showed last, to show again in the other unit, or open or collapsed
const READOUT_KEY = 'acr-setup-studio-readout'; // localStorage: 'closed' = the panel collapsed to its bar; 'open' or nothing = open
let readoutOpen = true; // the panel, or the short bar: set by setReadoutOpen, from the kept choice when the page is laid out

/**
 * The panel open, or collapsed to a short bar at the top left: the button's sign and words, the wrapper's class (the ?
 * and its panel are not shown collapsed), the choice kept, and the box drawn again as the one or the other. Collapsing
 * closes an open help panel. The button is outside the box drawReadout fills, so it keeps its focus and hover.
 */
function setReadoutOpen(open, keep = true) {
  readoutOpen = open;
  if (!open) hideChartTip('car'); // round 101: the car folded away takes its tooltip with it (round 163: and the help box)
  const btn = document.getElementById('readout-fold');
  if (btn) {
    const label = open ? tr('Hide the table') : tr('Show the table');
    btn.textContent = open ? '▴' : '▾';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-expanded', String(open));
  }
  document.getElementById('readoutwrap')?.classList.toggle('folded', !open);
  if (!open) {
    const help = document.getElementById('readout-help');
    if (help) help.hidden = true;
    document.getElementById('readout-helpbtn')?.setAttribute('aria-expanded', 'false');
  }
  if (keep) localStorage.setItem(READOUT_KEY, open ? 'open' : 'closed');
  drawReadout(...lastReadout);
}

/** The lines of the help panel of the values, a run loaded (mode 'run') or not ('rest'): the first lines depend
 *  on the mode, the rest is the same. Each sentence is its own key (sentences). Round 98: the bars standing and their
 *  width, and the dot in the car with its two bars. Fix 1: a line is a text, or a list of texts and { strong: text }
 *  (helpNode makes that part bold); the lines in two parts, each under a heading { head: text }: the main panel's, then
 *  the details panel's. */
function readoutHelpLines(mode) {
  // a run: the last sentence of the second line in bold, after the space sentences would put there (none after a
  // sentence that ends in a wide character)
  const right = sentences(tr('The rest is worked out from them with the setup selected here: the travel from rest, the spring force, the stops and the anti-roll bars.'),
    tr('They are right only with the setup you drove.'));
  const first = mode === 'run'
    ? [tr('In a replay the game recorded two of these values: how far each spring is compressed, and the load on each tyre.'),
      [isWide(right.slice(-1)) ? right : `${right} `, { strong: tr('That is why it is very important to select the correct setup.') }]]
    : [tr("These values are worked out from the car's data and the setup selected here, for the car at rest or as you drag its suspension.")];
  const T = readoutTexts();
  return [...first,
    { head: T.mainHead },
    T.suspension, T.travelBar, T.stiffBar, T.weight, T.trail, T.wheels, T.pedals,
    { head: T.detailsHead },
    T.spring, T.wheelRate, T.springStiff, T.slip, T.tyre, T.stops, T.arbs, T.units, T.dampers,
  ];
}
/**
 * Drive round 163: the sentences of the panel's help, each defined once: the help panel (readoutHelpLines) puts them in
 * its lines, and the help box at the mouse (helpAt) shows the same strings. The order of the tr calls is the order the
 * help panel's lines had before, so the language files keep theirs. The two lights' texts are only for the help box.
 */
function readoutTexts() {
  const suspension = sentences(tr('Suspension: how far the wheel has moved from where it rests.'), tr('+ means compressed, − means extended.'));
  const spring = sentences(tr('Spring: the force of the spring at the wheel.'),
    tr("The suspension's levers are taken into account: it is the force in the spring itself × the motion ratio."),
    tr('With Spring only ticked it is the force in the spring itself.'));
  const tyre = tr('Tyre: the load on the tyre, and how far that load squashes it.');
  const stops = sentences(tr('Stops: the force of a rubber bump stop or droop stop at the wheel.'), tr('Red is the bump stop, cyan is the droop stop.'),
    tr('The levers are taken into account as for the spring force.'));
  const arbs = sentences(tr('Anti-roll bars: what each bar pushes with.'), tr('It comes from the difference between the left and the right wheel.'));
  const units = sentences(tr('kg is the weight of that many kilograms.'), tr('Tick kN for kilonewtons.'));
  const dampers = tr("The dampers' forces are not shown.");
  const mainHead = tr('Main panel');
  const travelBar = sentences(tr('The bar next to the number: where the wheel is in its whole travel, droop stop at the bottom, bump stop at the top.'),
    tr('The bright line is the wheel now, the thin mark is where it rests.'));
  const stiffBar = sentences(tr('The inner part of the bar is the stiffness of the spring at the wheel at that height, levers included.'),
    tr('Where it gets wider, the spring gets stiffer.'),
    tr('The outer part, in the colour of the stops, is the stiffness that a bump stop or a droop stop adds.'),
    tr('The two parts have different scales: a stop is many times stiffer than a spring.'));
  const dot = tr("Weight: the dot in the car shows where the car's weight is."), under = tr('The bar under the car is the share on the rear tyres and on the front tyres.');
  const beside = tr('The bar beside the car is the share on the left tyres and on the right tyres.'), thin = tr('The thin marks are the shares at rest.');
  const braking = tr('Braking moves it to the front, accelerating to the rear.'), leftTurn = tr('A left turn moves it to the right, a right turn to the left.');
  const smoothed = tr('In a replay the weight is smoothed: it is the share over the half second around the moment shown, so that bumps do not make it jump.');
  const exact = tr("The wheels' movement is not smoothed: the bars and the mm numbers show the exact moment.");
  const weight = sentences(dot, under, beside, thin, braking, leftTurn, smoothed, exact);
  // round 100: the two checkboxes over the car and the double-click on it
  const trailOnly = tr('Trail: while the run plays, the weight dot leaves a dot at each place it has been.'), whole = tr("Whole stage: the dot's places over the whole stage, faint.");
  const clear = tr('Double-click the car to clear the trail.');
  const trail = sentences(trailOnly, whole, clear);
  // round 103: each wheel's spin and lock on the car
  const slipWindow = tr('The slip is smoothed over the half second around the moment shown, so that bumps do not make it jump.'); // fix round 3 of round 164: the last sentence of the Slip line and of the wheels' line
  const wheels = sentences(tr('Wheels: in a replay, a wheel fills toward the front of the car when it spins, and toward the rear when it locks.'),
    tr('A wheel filled to its end is 100%: a locked wheel stands still, and a spinning wheel turns twice as fast as the ground under it moves.'), slipWindow);
  // round 107: the replay's pedal bars
  const pedals = sentences(tr('Pedals: in a replay, the two bars in the bottom right corner show the brake (red) and the throttle (green).'),
    tr('A full bar is a pedal pressed all the way.'));
  const detailsHead = tr('Details panel');
  // drive round 164: the stiffness column's two states, each its own text (the help box shows the one that is ticked)
  const wheelRate = sentences(tr('Wheel rate: how stiff the suspension is at the wheel at this moment.'),
    tr('It is the stiffness of the spring × the motion ratio², plus a stop when the wheel is on it.'), tr('Tick Spring only to see the stiffness of the spring itself.'));
  const springStiff = sentences(tr('Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops.'),
    tr('It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed.'));
  // round 103: the Spin / lock column
  // drive round 164 (amendment 5): the column is Slip, signed and in colours
  const slip = sentences(tr("Slip: how much faster or slower the wheel turns than the ground under it moves, in percent of the ground's speed."),
    tr('+ in green is spin: the wheel turns faster.'), tr('− in red is lock: the wheel turns slower.'), slipWindow);
  // amendment 3 of round 164: the help box's own texts over the two heads while Spring only is ticked (the ? panel lists the lines above)
  const tyreRest = tr('With the car at rest: tyre load = spring at wheel + stops + the weight of the wheel itself.');
  const tyreReplay = tr('In a replay the load is the one the game recorded.');
  const tyreMoves = tr('While the car moves, the dampers and the anti-roll bars add to it, so the columns do not add up.');
  const tyreOwn = tr('With Spring only ticked, the first column is the force in the spring itself, not the spring at the wheel.');
  const springOwnBox = sentences(tr('Spring: the force in the spring itself, without the levers of the suspension.'), tr('Untick Spring only to see the force at the wheel.'));
  const springRateBox = sentences(tr('Spring rate: the stiffness of the spring itself at this moment, without the levers and without the stops.'),
    tr('It is the Spring Stiffness value of the setup, or more where a spring gets stiffer as it is compressed.'), tr('Untick Spring only to see the wheel rate.'));
  return { suspension, spring, tyre, stops, arbs, units, dampers, mainHead, travelBar, stiffBar, weight, trail, wheels, pedals, detailsHead, wheelRate, springStiff, slip,
    // the help box only: the weight's two paragraphs, the double-click's sentence, and the two lights
    weightDot: sentences(dot, braking, leftTurn), smoothed, clear, springOwnBox, springRateBox, tyreRest, tyreReplay, tyreMoves, tyreOwn,
    lights: { bump: tr('Light of the bump stop: dim red when the wheel is on its bump stop, bright red when the stop is fully pressed in.'),
      droop: tr('Light of the droop stop: pale cyan while the spring is slack, bright cyan when the wheel is on its droop stop.') } };
}
/** Fix 1 of round 98: one of readoutHelpLines' items as the help panel shows it: a heading, its own element with a line
 *  over it (app.css .helphead), or a line, its { strong } parts in bold. */
function helpNode(item) {
  if (item.head) return h('h4', { class: 'helphead' }, item.head);
  return h('p', {}, ...[item].flat().map(k => (typeof k === 'string' ? k : h('strong', {}, k.strong))));
}
let readoutHelpMode = null;
/** The panel's lines for the mode now (a run loaded or not). Only the panel's lines are replaced, and only when
 *  the mode changed; the ? button and the panel are never rebuilt by the redraw of the numbers. */
function syncReadoutHelp() {
  const mode = S.replay ? 'run' : 'rest';
  if (readoutHelpMode === mode) return;
  readoutHelpMode = mode;
  $('#readout-help').replaceChildren(...readoutHelpLines(mode).map(helpNode));
  fitHelps(); // other lines: open, it may need another size
}

/** A suspension bar's number: how far the wheel has moved from rest, d in mm (more than 0: compressed). Whole millimetres with
 *  a sign, "+48 mm" compressed and "−15 mm" extended; "0 mm" within 0.5 mm of rest, so never "+0" or "−0". */
function travelText(d) {
  return Math.abs(d) < 0.5 ? '0 mm' : `${signed(d)} mm`;
}

/** The two numbers at the ends of a weight bar of the panel (updatePanel), from a share of the car's weight (frontShare,
 *  leftShare): the other side's first, then the share's own. Whole percents that add up to 100 (the share's rounded, the
 *  other 100 minus it), each number in a field of three characters before its %: 0.584 gives " 42%" and " 58%". No share
 *  (null): a dash in each field, "  —". The panel writes them without the field's spaces. */
function shareTexts(share) {
  if (!Number.isFinite(share)) return ['  —', '  —'];
  const front = Math.round(100 * share);
  return [`${String(100 - front).padStart(3)}%`, `${String(front).padStart(3)}%`];
}

// ------------------------------------------------------------------ round 98: the graphical panel
//
// The values drawn: the main panel (the four suspension bars standing, the car seen from above with the weight's dot,
// the two weight bars) and beside it the details panel (each wheel's numbers: spring, stiffness, tyre, stops, spin or
// lock; and the anti-roll bars' forces).

// round 98: localStorage: 'open' = the details panel open beside the main panel; 'closed' or nothing = closed
const READOUT_DETAILS_KEY = 'acr-setup-studio-readout-details';
let readoutDetails = false; // the details panel open: set by setReadoutDetails, from the kept choice when the page is laid out

/**
 * Round 98: the details panel open beside the main panel, or closed: the button's sign and words, the panel shown or
 * hidden, the choice kept, and the box drawn again. The button and the panel are lasting parts of the box (readoutParts)
 * that the redraw never builds again, so the button keeps its focus and hover.
 */
function setReadoutDetails(open, keep = true) {
  readoutDetails = open;
  const { more, details } = readoutParts();
  const label = open ? tr('Hide the details') : tr('Show the details');
  more.textContent = open ? '◂' : '▸';
  more.title = label;
  more.setAttribute('aria-label', label);
  more.setAttribute('aria-expanded', String(open));
  details.hidden = !open;
  if (!open) hideChartHelp('details'); // drive round 163: a text of the details goes with them
  if (keep) localStorage.setItem(READOUT_DETAILS_KEY, open ? 'open' : 'closed');
  drawReadout(...lastReadout);
}

// fix 1 of round 98: the longest stiffness the details show (four digits before the point), for its column's width
const STIFFNESS_WIDEST = '0000.0 kN/m';
// round 103: the most percent a wheel's spin or lock is written with (slipText): never wider than three digits
const SLIP_MOST = 999;
// round 103: the colours of a wheel's spin and lock fill on the panel's car: the throttle's and the brake's, given inline
// as the charts give their marks' colours (app.css :root), softened over the wheel's grey block to the theme's
// --slip-fill opacity (A11: stronger on the light theme)
const SLIP_COLOURS = { spin: '--throttle', lock: '--brake' };

/** Round 103: a wheel's spin or lock (wheelSlipAround's value) as the details panel and the wheel's tooltip write it: whole
 *  percents of its size, at most SLIP_MOST, "spin 35%" or "lock 100%"; "0%" for one that rounds to 0; "in the air" for
 *  NaN (not a number; a run without slipRatio gives null, which carTipAt writes as no part at all). */
function slipText(v) {
  if (!Number.isFinite(v)) return tr('in the air');
  const p = Math.min(SLIP_MOST, Math.round(100 * Math.abs(v)));
  if (p === 0) return '0%';
  return v > 0 ? tr('spin {0}%', p) : tr('lock {0}%', p);
}

/**
 * Drive round 164 (amendment 5): a wheel's slip as the details' last column writes it: -> { text, look }. Spin (rounds to more
 * than 0): "+35%", look 'spin'; lock: "−35%" with the real minus sign, look 'lock'; one that rounds to 0: "0%"; not a number
 * (in the air): the dash, as with no run. The size is capped at SLIP_MOST as slipText's. look '' is no class (the cell keeps its look).
 */
function slipCell(v) {
  if (!Number.isFinite(v)) return { text: '\u2014', look: '' };
  const p = Math.min(SLIP_MOST, Math.round(100 * Math.abs(v)));
  if (p === 0) return { text: '0%', look: '' };
  return v > 0 ? { text: `+${p}%`, look: 'spin' } : { text: `−${p}%`, look: 'lock' };
}

/**
 * Drive round 164 (fix round 1): where a head may be broken: at a space, or at a U+200B (zero width space, a mark for the page
 * only in a translation: never written, counted 0 units). -> the head without its U+200B, and the break places in it as
 * { at, skip } (the part before `at`, the part after `at + skip`); a space is dropped (skip 1), a U+200B is not in the text (skip 0).
 */
function headBreaks(head) {
  let clean = '';
  const places = [];
  for (const ch of head) {
    if (ch === '\u200b') places.push({ at: clean.length, skip: 0 });
    else {
      if (ch === ' ') places.push({ at: clean.length, skip: 1 });
      clean += ch;
    }
  }
  return { clean, places };
}

/** Drive round 164 (fix round 1): the best place to break a head: the one whose longer part is shortest (the first of two equal
 *  ones). -> { at, skip, units } or null for a head with no place. */
function bestBreak(head) {
  const { clean, places } = headBreaks(head);
  let best = null;
  for (const p of places) {
    const units = Math.max(charUnits(clean.slice(0, p.at)), charUnits(clean.slice(p.at + p.skip)));
    if (best === null || units < best.units) best = { ...p, units };
  }
  return best;
}

/** Drive round 164 (amendment 6, fix round 1): the width (charUnits) a head needs on two lines at most: the longer part of its
 *  best split, or its whole width when it has no place to break. */
function headUnits(head) {
  const best = bestBreak(head);
  return best ? best.units : charUnits(headBreaks(head).clean);
}

/** Drive round 164 (fix round 1): the lines a head is written in for a column of `units` (charUnits): one when the whole head
 *  fits, else the two parts of its best split; no place to break: one line. -> an array of one or two texts. */
function headLines(head, units) {
  const { clean } = headBreaks(head), best = bestBreak(head);
  if (charUnits(clean) <= units || best === null) return [clean];
  return [clean.slice(0, best.at), clean.slice(best.at + best.skip)];
}

/** Drive round 164 (fix round 1): a head written in its lines (text, <br>, text), only when they changed: the element is kept,
 *  `head` is the whole head as one text (a space between the parts of a break at a space, nothing at a U+200B). */
function setHead(th, head, units) {
  const lines = headLines(head, units), key = lines.join('\n');
  if (th.shown === key) return;
  th.shown = key;
  th.head = headBreaks(head).clean;
  th.replaceChildren(...lines.flatMap((t, i) => (i ? [h('br'), t] : [t])));
}
/** Drive round 149: the details' Spring cell: the word "slack" where the spring holds exactly nothing (force, N: 0, -0
 *  too; derived.js springForce gives 0 when the spring is not compressed), else `text`, the force as the column writes it. */
function springText(force, text) {
  return force === 0 ? tr('slack') : text;
}
// the tyre's squash: a place of its own this many ch wide (app.css .simtable .sq), so the loads before it line up
const SQUASH_CH = 7;
let panelLook = null; // what panelWords worked out, once: the language never changes while the page is open
/**
 * Round 98: the graphical panel's words and the widths of the details' columns, worked out once, the first time the panel
 * is drawn: the collapsed bar's word (folded); the details' heads, row names and "in the air"; the labels of the main
 * panel's drawings: the car's, and each weight bar's tip. Round 100: the car's label while a run is loaded, and the two
 * checkboxes' words. Each column of values is at least as wide as the longest text it can hold, its head included, and
 * 1.5ch of gap before it (round 106), counted with charUnits (a wide character is two), so a value that changes, or a
 * wheel that leaves the ground or touches a stop, never makes a column wider, whichever unit is shown; the names'
 * column as wide as its longest name needs: 0.8 of its character units (the names are in the page's sans-serif), rounded
 * up. The table is laid out by the browser (app.css .simtable): these widths are its columns' least, and a text that
 * needs more gets it, never cut. Spring and Stops hold the longest force in each unit (round 164: Stops the force alone), Spring also the word for a slack
 * spring (springText, drive round 149); Tyre the load, its comma and the
 * squash's place (SQUASH_CH), or the words of a wheel in the air; Stiffness its longest value (STIFFNESS_WIDEST) or head, of the wheel rate or
 * (round 164) the spring's own stiffness; Spin /
 * lock its longest text (slipText). The texts that hold a value are looked up as they are drawn, as their value changes
 * with every moment.
 */
function panelWords() {
  if (panelLook) return panelLook;
  // the longest force in each unit: 12.00 kN (no corner holds 100 kN), 1223 kg
  const forces = ['00.00 kN', '0000 kg'];
  const folded = tr('Suspension'), spring = tr('Spring at wheel'), springForceHead = tr('Spring force'), tyre = tr('Tyre: load, squash'), stops = tr('Stops'), air = tr('in the air');
  const slack = tr('slack'); // drive round 149: what the Spring column writes for a slack spring (springText)
  const names = { front: [tr('Front left'), tr('Front right')], rear: [tr('Rear left'), tr('Rear right')] };
  const atRest = tr('The thin mark is the share at rest.');
  const widest = texts => Math.max(...texts.map(charUnits));
  // drive round 164: a stop's force alone (the colour tells which stop); the stiffness column's head is the wheel rate, or the
  // spring's own stiffness when its checkbox is ticked: its least width holds the longer head and the longest value of either
  // drive round 164 (amendment 6): a head wraps inside its column, so a column holds its longest value and each head on two lines
  // at most (headUnits)
  const need = (heads, values) => Math.max(widest(values), ...heads.map(headUnits));
  // fix round 1: only the Spring and the rate heads may be broken; the others stand on one line and their columns count them whole
  const stiffness = tr('Wheel rate'), springRateHead = tr('Spring rate');
  // round 103: the Spin / lock column, last
  const slip = tr('Slip'), slipWidest = [`+${SLIP_MOST}%`, `\u2212${SLIP_MOST}%`]; // amendment 5: signed; fix round 3: a wheel in the air is a dash, not words
  const gap = units => `${units + 1.5}ch`;
  const springUnits = need([spring, springForceHead], [slack, ...forces]), rateUnits = need([stiffness, springRateHead], [slack, STIFFNESS_WIDEST]); // what columns 1 and 2 hold
  return panelLook = {
    folded, air, names, heads: [spring, stiffness, tyre, stops, slip], springForceHead, springRateHead, units: [springUnits, rateUnits],
    widths: [`${Math.ceil(widest(Object.values(names).flat()) * 0.8)}ch`, gap(springUnits),
      gap(rateUnits),
      gap(widest([tyre, air, ...forces.map(f => `${f}, ${'0'.repeat(SQUASH_CH)}`)])), gap(widest([stops, ...forces])), gap(widest([slip, ...slipWidest]))],
    car: tr("Weight: the dot in the car shows where the car's weight is."),
    // round 100: the car's words while a run is loaded, when a double-click on it clears the weight trail
    carRun: sentences(tr("Weight: the dot in the car shows where the car's weight is."), tr('Double-click to clear.')),
    trail: tr('Trail'), trailTip: tr('The weight dot leaves a dot at each place it has been.'), whole: tr('Whole stage'),
    wholeTip: tr("The weight dot's places over the whole stage, faint."),
    longTip: sentences(tr("Share of the car's weight on the rear tyres and on the front tyres."), atRest),
    latTip: sentences(tr("Share of the car's weight on the left tyres and on the right tyres."), atRest),
  };
}

/**
 * Round 98: the main panel's drawing, in px: an svg of this fixed size, so the panel never changes size as the values
 * change. Fix 1: no band at the top: the bars start at the top, and the fold button and the ? (outside the svg, app.css)
 * stand one over the other in a column of their own at the left, `left` px wide with its gap. Right of it: the rear
 * wheels' bars, the car seen from above (nose right, its left side up, the bars' height in the middle), the bar of the
 * share left to right beside it, the front wheels' bars; in each pair the left wheel's bar over the right wheel's, its
 * travel's number on its outer side, 4 px from the bar, in a room (num) just wide enough for the longest it can be,
 * "−000 mm": 7 characters of the stack's widest font (0.602 em at 11 px, 46.4 px), whole px up (fix 2: no wider; the
 * svg ends at the front room's end, W = frontX + barW + 4 + num). The bar of the share front to
 * rear is under the car, its numbers at its ends, under the bars' bottom. The two weight bars span exactly the car's
 * body, the room of the dot, so the dot's dashed lines run straight down and right to their lines of now. carR: the
 * body's corner radius; dotR: the dot's. Round 103: the wheels' blocks wheelW x wheelH px, their middles wheelX px in
 * from the body's ends (wheelBox); round 107: the replay's two pedal bars lie in the drawing's bottom right corner, pedalW x
 * pedalH px from pedalX (the front suspension bars' left edge), the brake's at brakeY and the throttle's at gasY, 2 px under
 * it, the lower one ending on the weight bar's bottom (readoutParts' pedals, updatePedals); the drawing 2 px taller and everything in it 2 px lower (top 2), the checkboxes' room
 * where it was, so the bigger wheels leave it the same room. Round 103 (A9): the buttons' column goes (left 0): the
 * fold button stays in the box's top left corner, the ? stands in its bottom left corner (app.css), and the rear bars'
 * numbers lie in the rows between the two; the drawing 24 px narrower and everything in it 24 px further left.
 * Drive round 148 part B: each bar has a small light per stop on its outer side, lightR px in radius (6 px across; round 161: was 4), lightGap px
 * clear of the bar; fix 1: at fixed heights, the bump light's centre lightEdge px under the bar's top edge and the droop light's
 * lightEdge px above its bottom edge, on every car and setup: above and below the travel number's line, beside it in x. Nothing else
 * moves (fix 1: the drawing keeps its 336 px; a light that reaches past its edge shows, as .readsvg has overflow visible).
 * Drive round 150: lightGap is 5 px (was 3).
 */
const PANEL = { W: 336, H: 122, top: 2, left: 0, num: 47, lightR: 3, lightGap: 5, lightEdge: 5, barW: 18, barH: 48, gap: 8, rearX: 51, frontX: 267,
  carX: 81, carY: 22, carW: 150, carH: 64, carR: 12, latX: 243, latW: 8, longY: 112, longH: 8, dotR: 4, wheelX: 30, wheelW: 32, wheelH: 10,
  pedalX: 267, pedalW: 64, pedalH: 4, brakeY: 110, gasY: 116 };
/** Round 100 (drawPanel's, round 98): where the weight's shares put the dot in the drawing, before dotInCar holds it inside
 *  the car's outline: all front, the nose; all left, the top. The one rule of the dot and of the weight trail's points.
 *  Round 101: and its inverse, for the car's tooltip: the share on the front tyres at x, on the left tyres at y. */
const carAt = { x: f => PANEL.carX + f * PANEL.carW, y: l => PANEL.carY + (1 - l) * PANEL.carH,
  front: x => (x - PANEL.carX) / PANEL.carW, left: y => 1 - (y - PANEL.carY) / PANEL.carH };
/** Round 103 (drawPanel's wheels, round 98): the block of wheel k (WHEELS' order: front left, front right, rear left, rear
 *  right) in the drawing, wheelW x wheelH px, its middle wheelX px from the body's nose (the front ones) or rear end (the
 *  rear ones) and on the body's edge line (the left ones at the top), half outside, half inside. The one rule of the
 *  wheels, their spin and lock fill and their tooltip. -> { x, y, w, h } */
const wheelBox = k => {
  const P = PANEL, mid = k < 2 ? P.carX + P.carW - P.wheelX : P.carX + P.wheelX, edge = k % 2 === 0 ? P.carY : P.carY + P.carH;
  return { x: mid - P.wheelW / 2, y: edge - P.wheelH / 2, w: P.wheelW, h: P.wheelH };
};
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Round 98: h for the elements of an svg. */
const sv = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(typeof kid === 'object' ? kid : String(kid));
  return n;
};
/** Round 98: an attribute or a text of the main panel, written only when it changed: it is drawn at every frame of a replay. */
const put = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
const putText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const fix1 = v => v.toFixed(1); // a place in the drawing, as its attributes hold it

let readoutKept = null; // the graphical panel's lasting parts (readoutParts)
/**
 * Round 98: the parts of the open box that stay from one drawn moment to the next: the row of the two panels, the main
 * panel's drawing (filled by drawPanel, again only when the setup changes), the details button and the details panel.
 * Made once, the first time they are asked for; the button is never built again, so it keeps its focus. Fix 1: the
 * three side by side, each a cell of the row of its own (app.css), the button a strip over the row's whole height
 * between the two panels, so nothing of either panel lies over it. layout: 'open' once they are in the box
 * (null: they are not in the box); cells: the details' table, made the first time it is drawn (detailCells).
 * Round 100: and the weight trail's parts. The drawing stands in a box of its own (main, app.css .readmain), as big as
 * the drawing, with two layers placed over it against that box, so they can neither move apart from it nor make it
 * bigger: the trail's canvas over the car's body (trail, at the body's place and size in px), then a second svg of the
 * drawing's size (top) that holds the car's cross at rest, its dashed lines and its dot (drawPanel), so they lie over
 * the trail's points. Layers are stacked by the page in their order (a canvas inside the svg, in a foreignObject between
 * the body and the cross, was painted over the cross: a browser draws a canvas on a layer of its own). And the two
 * checkboxes in the room over the car between the two pairs of bars (checks, a foreignObject last in the drawing). The
 * canvas and the checkboxes hidden until drawTrail and drawReadout show them.
 */
function readoutParts() {
  if (readoutKept) return readoutKept;
  const P = PANEL, look = panelWords();
  const svg = sv('svg', { class: 'readsvg', width: P.W, height: P.H, viewBox: `0 0 ${P.W} ${P.H}` });
  const more = h('button', { type: 'button', class: 'readmore', id: 'readout-more', 'aria-expanded': 'false', 'aria-controls': 'readout-details',
    onclick: () => setReadoutDetails(!readoutDetails) });
  const details = h('div', { class: 'readdetails', id: 'readout-details', hidden: true });
  const trail = h('canvas', { class: 'rtrail', hidden: true, style: `left:${P.carX}px;top:${P.carY}px;width:${P.carW}px;height:${P.carH}px` });
  const top = sv('svg', { class: 'readsvg readtop', width: P.W, height: P.H, viewBox: `0 0 ${P.W} ${P.H}`, 'aria-hidden': 'true' });
  // round 107: the replay's pedals, a layer of their own over the others (not a .readsvg, so the grey of a run that does
  // not fit the setup does not reach it: the pedals come from the recording); each bar's track and its fill, clipped to the
  // track's rounded shape; hidden until updatePedals shows them
  const bar = (name, y, colour) => {
    const id = `rpedalclip${name}`;
    return { clip: sv('clipPath', { id }, sv('rect', { x: P.pedalX, y, width: P.pedalW, height: P.pedalH, rx: 2 })),
      track: sv('rect', { class: 'rtrack', x: P.pedalX, y, width: P.pedalW, height: P.pedalH, rx: 2 }),
      fill: sv('rect', { class: 'rpedal', x: P.pedalX, y, height: P.pedalH, 'clip-path': `url(#${id})`, display: 'none',
        style: `fill:var(${colour});fill-opacity:var(--slip-fill)` }) };
  };
  const pedalBars = { brake: bar('brake', P.brakeY, '--brake'), gas: bar('gas', P.gasY, '--throttle') };
  const pedalLook = tr('Pedals');
  // fix 1: the bars shown or hidden by the group's display attribute, not the outer svg's: app.css has svg{display:block},
  // which wins over the attribute of an svg (no rule of the sheet gives a g a display)
  const pedalGroup = sv('g', { role: 'img', 'aria-label': pedalLook, display: 'none' },
    pedalBars.brake.track, pedalBars.brake.fill, pedalBars.gas.track, pedalBars.gas.fill);
  const pedalsTop = sv('svg', { class: 'readpedals', width: P.W, height: P.H, viewBox: `0 0 ${P.W} ${P.H}` },
    sv('defs', {}, pedalBars.brake.clip, pedalBars.gas.clip), pedalGroup);
  const main = h('div', { class: 'readmain' }, svg, trail, top, pedalsTop);
  const row = h('div', { class: 'readpanel' }, main, more, details);
  const check = (id, key, label, title) => h('label', { title },
    h('input', { type: 'checkbox', id, checked: TRAIL_SHOW[key], onchange: e => setTrailShow(key, e.target.checked) }), label);
  // the checkboxes' room, as wide as the car, lifted TRAIL_LIFT px into the box's top padding (app.css lets the drawing
  // show it): 16 px high, from y -4 to 12, as before round 103; the drawing's contents stand PANEL.top lower, so a gap of
  // 5 px stays over the bigger wheels
  const checks = sv('foreignObject', { x: P.carX, y: -TRAIL_LIFT, width: P.carW, height: P.carY - P.top - 4, display: 'none' },
    h('div', { class: 'readchecks' }, check('weighttrail', 'trail', look.trail, look.trailTip), check('weightwhole', 'whole', look.whole, look.wholeTip)));
  return readoutKept = { row, main, svg, trail, top, pedals: { layer: pedalsTop, group: pedalGroup, brake: pedalBars.brake.fill, gas: pedalBars.gas.fill, tracks: [pedalBars.brake.track, pedalBars.gas.track] }, more, details, checks, shape: null, profiles: {}, layout: null, cells: null };
}

/**
 * Round 98, round 99: a standing suspension bar of axle w for the setup on screen, the one rule of the main panel's bars
 * and the suspension chart's: its stops (Axle.stopTravels() with the setup's steering rod, the places the free travel to
 * each stop is measured to), the travel at rest, the ends and stops travelEnds gives
 * with a missing stop placed from rest (so they stay put while the wheel moves), and the zones and the mark at rest
 * travelBar gives (shares of the bar from its droop end). -> { rest, stops, ends, marks }
 */
function standingBar(w) {
  const rest = S.measures[w].m.travel, stops = S.axles[w].stopTravels(rodOf(S.axles[w], w, S.current.values));
  return { rest, stops, ends: travelEnds(stops, rest), marks: travelBar(stops, rest, rest, rest) };
}

/** Round 98: what one axle's suspension bars are drawn from: its ring, spring rate and steering rod (toe), as Axle.measure takes them. */
function axleKey(w) {
  const a = S.axles[w].values(axleValues(w, S.current.values));
  return `${a.ring} ${a.k} ${rodOf(S.axles[w], w, S.current.values)}`;
}

/**
 * Round 98: the main panel's drawing for the setup on screen, built again only when the car's axles or an axle's ring,
 * spring rate or toe changed (axleKey), else the one kept is given back. Each axle's stiffness along its bars
 * (stiffnessProfile, slow) is kept with its own key, so a change on one axle works that axle out again only; the drawing
 * is built again whole, as its scales are the four bars'. Each suspension bar, from the bottom: the track, the stops'
 * zones faintly over its whole width, then two layers symmetric about its middle line: the outer one, in the zone's
 * colour, what the stop adds to the spring (stopWidth, on the scale of the most any stop of that kind adds in the four
 * bars, held from the stop's start to the bar's end by heldWidths) outside the inner one, the spring alone at the wheel
 * (springWidth, on the scale of the stiffest spring in the four bars); then the rest mark and the line of now over the
 * whole width. Then the numbers, the two weight bars with their marks at rest, and the car with the cross where the dot
 * rests. -> what updatePanel moves: { key, axles, bars: { 'front 1': { w, stops, rest, y, now, num }, ... }, at, dot,
 * down, across, longNow, latNow, num }; round 100: and car, carTitle, body: the car's group, its title and its body. The
 * cross, the dashed lines and the dot are drawn into the layer over the weight trail's canvas (readoutParts' top); the
 * checkboxes last in the drawing. Round 103: and under the cross in that layer, each wheel's spin and lock fill (fills),
 * clipped to its block; slip: the values updatePanel last drew, for the wheels' tooltip
 */
function drawPanel(parts, look, restTyre) {
  const key = `${axleKey('front')} ${axleKey('rear')}`;
  if (parts.shape?.key === key && parts.shape.axles === S.axles) return parts.shape;
  hideChartHelp(); // drive round 163: a new drawing: the help box and its wait were for elements of the old one
  const P = PANEL, axle = {};
  for (const w of ['front', 'rear']) {
    const { rest, stops, ends, marks } = standingBar(w);
    if (parts.profiles[w]?.key !== axleKey(w) || parts.profiles[w].axle !== S.axles[w]) {
      const a = S.axles[w].values(axleValues(w, S.current.values));
      parts.profiles[w] = { key: axleKey(w), axle: S.axles[w], p: stiffnessProfile(S.axles[w], { ring: a.ring, k: a.k, rod: rodOf(S.axles[w], w, S.current.values) }, ends) };
    }
    const p = parts.profiles[w].p, zones = stepZones(p.at, ends);
    axle[w] = { rest, stops, ends, marks, p, zones, added: Array.from(p.rate, (r, i) => (zones[i] ? Math.max(0, r - p.spring[i]) : 0)) };
  }
  // the scales: the stiffest spring, and the most a bump stop and a droop stop add, anywhere in the four bars
  const all = f => Object.values(axle).flatMap(f);
  const maxSpring = Math.max(...all(a => Array.from(a.p.spring)));
  const maxAdded = Object.fromEntries(['droop', 'bump'].map(z => [z, Math.max(0, ...all(a => a.added.filter((_, i) => a.zones[i] === z)))]));
  const bars = {}, groups = [], nums = [];
  for (const [w, side] of WHEELS) {
    const { rest, stops, ends, marks, p, zones, added } = axle[w];
    // compression up: the bump end at the top of the bar, a share s of its length (travelBar's) at y
    const x = w === 'rear' ? P.rearX : P.frontX, y0 = P.top + (side > 0 ? 0 : P.barH + P.gap), mid = x + P.barW / 2;
    const y = s => y0 + (1 - s) * P.barH, ys = Array.from(p.at, t => fix1(y(Math.max(0, Math.min(1, (t - ends.lo) / (ends.hi - ends.lo))))));
    const inner = Array.from(p.spring, v => springWidth(v, maxSpring));
    const outer = heldWidths(p.at, added.map((v, i) => (zones[i] ? stopWidth(v, maxAdded[zones[i]]) : 0)), ends);
    // one layer over the steps from..to: up its right edge, each step at its width, and back down its left edge
    const layer = (cls, from, to, width) => {
      if (from >= to) return null;
      let d = `M${mid},${ys[from]}`;
      for (let i = from; i < to; i++) d += `H${(mid + width(i) * P.barW / 2).toFixed(2)}V${ys[i + 1]}`;
      for (let i = to - 1; i >= from; i--) d += `H${(mid - width(i) * P.barW / 2).toFixed(2)}V${ys[i]}`;
      return sv('path', { class: cls, d: `${d}Z` });
    };
    const droopSteps = zones.filter(z => z === 'droop').length, bumpFrom = zones.indexOf('bump') < 0 ? zones.length : zones.indexOf('bump');
    const band = (cls, [from, to]) => sv('rect', { class: cls, x, y: fix1(y(to)), width: P.barW, height: fix1(Math.max(0, y(from) - y(to))) });
    const now = sv('rect', { class: 'rnow', x, width: P.barW, height: 2 });
    // drive round 148 part B: a small light per stop, on the bar's outer side (left of the rear bars, right of the front ones); fix 1: at
    // fixed heights, the same on every car and setup, the bump light lightEdge px under the bar's top edge and the droop light lightEdge
    // px above its bottom edge. app.css lights it from the group's class (onbump, ondroop, and onfull on top of onbump from 70 % of the bump stop: updatePanel's
    // stopOn, bumpFullOn; round 161: onslack while the spring is slack): each light has three states, off, dim, alert. None for a stop the axle has not
    const lightX = w === 'rear' ? x - P.lightGap - P.lightR : x + P.barW + P.lightGap + P.lightR;
    const lights = { bump: null, droop: null }; // drive round 163: kept for the help box
    const light = kind => (lights[kind] = stops[kind] == null ? null
      : sv('circle', { class: `rlight ${kind}`, cx: lightX, cy: kind === 'bump' ? y0 + P.lightEdge : y0 + P.barH - P.lightEdge, r: P.lightR }));
    const track = sv('rect', { class: 'rtrack', x, y: y0, width: P.barW, height: P.barH, rx: 2 });
    const name = look.names[w][side > 0 ? 0 : 1];
    const group = sv('g', { class: 'rbar', role: 'img', 'aria-label': name }, sv('title', {}, name),
      track,
      band('droopzone', marks.droopZone), band('bumpzone', marks.bumpZone),
      layer('rdroopadd', 0, droopSteps, i => inner[i] + outer[i]), layer('rbumpadd', bumpFrom, zones.length, i => inner[i] + outer[i]),
      layer('rspring', 0, zones.length, i => inner[i]),
      sv('rect', { class: 'rrest', x, y: fix1(y(marks.rest) - 0.5), width: P.barW, height: 1 }), now,
      light('droop'), light('bump'));
    groups.push(group);
    const num = sv('text', { class: 'rnum', x: w === 'rear' ? x - 4 : x + P.barW + 4, y: y0 + P.barH / 2,
      'text-anchor': w === 'rear' ? 'end' : 'start', 'dominant-baseline': 'central' });
    nums.push(num);
    bars[`${w} ${side}`] = { w, stops, rest, y, now, num, group, track, lights }; // drive round 163: the track and the lights, for the help box
  }
  // the weight: the shares at rest (the tyres' loads standing on the setup), the cross and the marks there
  const restCorners = WHEELS.map(([w, side]) => ({ w, side, tyre: restTyre(w) }));
  const at = carAt;
  const fx = at.x(frontShare(restCorners)), ly = at.y(leftShare(restCorners));
  const longTrack = sv('rect', { class: 'rtrack', x: P.carX, y: P.longY, width: P.carW, height: P.longH, rx: 2 });
  const latTrack = sv('rect', { class: 'rtrack', x: P.latX, y: P.carY, width: P.latW, height: P.carH, rx: 2 });
  const longNow = sv('rect', { class: 'rnow', y: P.longY, width: 2, height: P.longH });
  const latNow = sv('rect', { class: 'rnow', x: P.latX, width: P.latW, height: 2 });
  // fix 1 of round 101: the dot in the accent, as every chart's dot of now (drawGG), so it reads over the weight trail's
  // points; a mark's colour, given inline as the charts give theirs (app.css :root)
  const down = sv('line', { class: 'rdash' }), across = sv('line', { class: 'rdash' }), dot = sv('circle', { class: 'rdot', r: P.dotR, style: 'fill:var(--accent)' });
  const text = (x, y, anchor) => sv('text', { class: 'rnum', x, y, 'text-anchor': anchor, 'dominant-baseline': 'central' });
  const num = { rear: text(P.carX - 6, P.longY + P.longH / 2, 'end'), front: text(P.carX + P.carW + 6, P.longY + P.longH / 2, 'start'),
    left: text(P.latX + P.latW / 2, P.carY - 8, 'middle'), right: text(P.latX + P.latW / 2, P.carY + P.carH + 8, 'middle') };
  const wheel = k => { const b = wheelBox(k); return sv('rect', { class: 'rwheel', x: b.x, y: b.y, width: b.w, height: b.h, rx: 2 }); };
  // round 103: over each wheel, in the layer over the weight trail (readoutParts' top), its spin or lock fill from its
  // middle (updatePanel sets it), clipped to the wheel's rounded block (a clipPath of the same rect)
  const slips = WHEELS.map((_, k) => {
    const b = wheelBox(k), id = `rslipclip${k}`;
    const fill = sv('rect', { class: 'rslip', y: b.y, height: b.h, 'clip-path': `url(#${id})`, display: 'none' });
    return { clip: sv('clipPath', { id }, sv('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 2 })), fill };
  });
  const glass = P.carX + 0.66 * P.carW;
  // round 100: the car's label and title, which drawReadout gives the double-click while a run is loaded
  const carTitle = sv('title', {}, look.car), body = sv('rect', { class: 'rbody', x: P.carX, y: P.carY, width: P.carW, height: P.carH, rx: P.carR });
  const car = sv('g', { role: 'img', 'aria-label': look.car }, carTitle,
    wheel(2), wheel(0), wheel(3), wheel(1),
    body, sv('path', { class: 'rglass', d: `M${fix1(glass)},${P.carY + 8}Q${fix1(glass + 9)},${P.carY + P.carH / 2} ${fix1(glass)},${P.carY + P.carH - 8}` }));
  // round 100: the cross at rest, the dashed lines and the dot in the layer over the weight trail's canvas (readoutParts)
  // fix 1 (amendments 3, 4): the cross in the box's own colour (app.css), so it reads over the points, over a soft
  // backing of the same path in the points' colour, so it also reads on the bare body
  const crossD = `M${fix1(fx - 5)},${fix1(ly)}H${fix1(fx + 5)}M${fix1(fx)},${fix1(ly - 5)}V${fix1(ly + 5)}`;
  // round 103: the wheels' spin and lock first, so the cross, the dashed lines and the dot lie over them
  parts.top.replaceChildren(sv('defs', {}, ...slips.map(s => s.clip)), ...slips.map(s => s.fill),
    sv('path', { class: 'rglow', d: crossD }), sv('path', { class: 'rcross', d: crossD }), down, across, dot);
  parts.svg.replaceChildren(...groups, ...nums,
    sv('g', { role: 'img', 'aria-label': look.longTip }, sv('title', {}, look.longTip),
      longTrack,
      sv('rect', { class: 'wrest', x: fix1(fx - 0.5), y: P.longY, width: 1, height: P.longH }), longNow),
    sv('g', { role: 'img', 'aria-label': look.latTip }, sv('title', {}, look.latTip),
      latTrack,
      sv('rect', { class: 'wrest', x: P.latX, y: fix1(ly - 0.5), width: P.latW, height: 1 }), latNow),
    num.rear, num.front, num.left, num.right,
    // the car last: wheels, body, windscreen (round 100: its cross at rest, dashed lines and dot in the layer over the
    // drawing and the trail, so over the weight bars too); then the two checkboxes, in the room over it
    car, parts.checks);
  return parts.shape = { key, axles: S.axles, bars, at, dot, down, across, longNow, latNow, longTrack, latTrack, num, car, carTitle, body,
    fills: slips.map(s => s.fill), slip: [] };
}

/**
 * Fix 1 of round 98: where the weight's dot is drawn for the place (x, y) of the shares, held so that the whole dot is
 * inside the car's outline: inside its body by the dot's radius, and in a rounded corner inside the corner's arc by it
 * too (the body less the radius all round is a rounded rectangle with corners the radius smaller). -> [x, y]
 */
function dotInCar(x, y) {
  const P = PANEL, r = P.dotR, round = P.carR - r, hold = (v, a, b) => Math.max(a, Math.min(b, v));
  const x0 = P.carX + r, x1 = P.carX + P.carW - r, y0 = P.carY + r, y1 = P.carY + P.carH - r;
  let X = hold(x, x0, x1), Y = hold(y, y0, y1);
  // the middle of the nearest corner's arc: in a corner, the place is at most `round` from it
  const cx = hold(X, x0 + round, x1 - round), cy = hold(Y, y0 + round, y1 - round), d = Math.hypot(X - cx, Y - cy);
  if (d > round) [X, Y] = [cx + (X - cx) * round / d, cy + (Y - cy) * round / d];
  return [X, Y];
}

/**
 * Round 98: the main panel at one moment, from the corners (snap) and the weight's shares (none given: the corners'
 * own): each bar's line of now and its number, the dot, its two dashed lines, the weight bars' lines of now and their
 * numbers. Only these move, and each is written only when it changed. A line of now is held 1 px inside its bar's ends,
 * so its 2 px are whole there too; the dot is held inside the car's outline (dotInCar), its dashed lines run straight
 * down and right to the weight bars, each on its bar's line of now (fix 2: beside the dot where it is held). No share: no line in its bar and dashes for its numbers, and no dot and no
 * dashed lines (the cross stays). Round 103: each corner's spin or lock (its slip, wheelSlipAround's value; none without a
 * run) as its wheel's fill (slipFill), kept in shape.slip for the wheel's tooltip.
 * Round 161: `springs` (a Map) gets each corner's spring force (springShown), the one slack test of the bar's class (onslack) and of
 * the details' Spring cell.
 */
function updatePanel(shape, snap, front, left, springs = new Map()) {
  const P = PANEL, hold = (v, a, b) => Math.max(a + 1, Math.min(b - 1, v));
  for (const c of snap) {
    const bar = shape.bars[`${c.w} ${c.side}`];
    const yNow = hold(bar.y(travelBar(bar.stops, bar.rest, bar.rest + c.fromRest, bar.rest).now), bar.y(1), bar.y(0));
    put(bar.now, 'y', fix1(yNow - 1));
    // drive round 141: the wheel on a stop (the same travel as the line of now); round 148 part B: the class lights that stop's light
    // (app.css), the zones look the same on a stop as off it; round 158: onfull too, after onbump, once the bump stop is pressed in
    // to 70 % (bumpFullOn): the bump light's third state. Round 161: the droop light's two lit states: onslack while the wheel's spring is
    // slack (the details' word "slack": springShown(snap, c) === 0, worked out here once per corner and kept in `springs`, the Map
    // the caller gives, for the details' Spring cell) and the
    // wheel is on no stop; ondroop on the droop stop, slack or not; the bump classes win over onslack
    const travel = bar.rest + c.fromRest, on = stopOn(bar.stops, travel), spring = springShown(snap, c);
    springs.set(c, spring);
    put(bar.group, 'class', on ? ['rbar', 'on' + on, ...(on === 'bump' && bumpFullOn(bar.stops, travel) ? ['onfull'] : [])].join(' ')
      : spring === 0 ? ['rbar', 'onslack'].join(' ') : 'rbar');
    putText(bar.num, travelText(c.fromRest * 1000));
    // round 103: the wheel's spin or lock, kept for its tooltip (carTipAt) and drawn as its fill
    const k = WHEELS.findIndex(([w, side]) => w === c.w && side === c.side);
    shape.slip[k] = c.slip;
    slipFill(shape.fills[k], wheelBox(k), c.slip);
  }
  if (front === undefined) front = frontShare(snap);
  if (left === undefined) left = leftShare(snap);
  const [rearNum, frontNum] = shareTexts(front), [rightNum, leftNum] = shareTexts(left);
  for (const [el, text] of [[shape.num.rear, rearNum], [shape.num.front, frontNum], [shape.num.left, leftNum], [shape.num.right, rightNum]]) putText(el, text.trim());
  const show = (el, on) => put(el, 'display', on ? 'inline' : 'none');
  // the weight bars' lines of now: their middles, held 1 px inside the car's length and width (whole numbers there)
  const xNow = front === null ? null : Math.round(hold(shape.at.x(front), P.carX, P.carX + P.carW) * 10) / 10;
  const yNow = left === null ? null : Math.round(hold(shape.at.y(left), P.carY, P.carY + P.carH) * 10) / 10;
  show(shape.longNow, xNow !== null);
  if (xNow !== null) put(shape.longNow, 'x', fix1(xNow - 1));
  show(shape.latNow, yNow !== null);
  if (yNow !== null) put(shape.latNow, 'y', fix1(yNow - 1));
  const both = xNow !== null && yNow !== null;
  for (const el of [shape.dot, shape.down, shape.across]) show(el, both);
  if (!both) return;
  const [x, y] = dotInCar(shape.at.x(front), shape.at.y(left)).map(fix1);
  put(shape.dot, 'cx', x);
  put(shape.dot, 'cy', y);
  // fix 2: each dashed line straight, on its bar's line of now, from level with the dot to the bar: where the dot is held
  // inside the outline (near an edge) it runs a few px beside the dot, and always ends on the line of now
  for (const [k, v] of [['x1', fix1(xNow)], ['y1', y], ['x2', fix1(xNow)], ['y2', String(P.longY)]]) put(shape.down, k, v);
  for (const [k, v] of [['x1', x], ['y1', fix1(yNow)], ['x2', String(P.latX)], ['y2', fix1(yNow)]]) put(shape.across, k, v);
}

/**
 * Round 103: a wheel's fill on the panel's car for its spin or lock s (wheelSlipAround's value at the moment shown; none: not a
 * number), the wheel's block b (wheelBox): from the block's middle toward the nose (right) for a spin, toward the rear
 * (left) for a lock, min(1, |s|) of half the block's length, so a fully locked wheel has its rear half filled; in the
 * throttle's colour for a spin and the brake's for a lock, at the theme's --slip-fill opacity over the wheel's grey. No value, or one
 * under half a px: no fill (round 105: it showed as a faint hairline). Each attribute written only when it changed.
 */
function slipFill(el, b, s) {
  const len = Number.isFinite(s) ? Math.min(1, Math.abs(s)) * b.w / 2 : 0, mid = b.x + b.w / 2;
  if (len < 0.5) { put(el, 'display', 'none'); return; }
  put(el, 'x', fix1(s > 0 ? mid : mid - len));
  put(el, 'width', fix1(len));
  put(el, 'style', `fill:var(${s > 0 ? SLIP_COLOURS.spin : SLIP_COLOURS.lock});fill-opacity:var(--slip-fill)`);
  put(el, 'display', 'inline');
}

/**
 * Round 107: the replay's pedal bars at the moment shown: the layer visible only while a run is loaded and gave values
 * (pedals: { gas, brake } as the recording holds them, 0 to 1; none: null; no checkbox), each fill from its
 * bar's left end toward the right, value (held between 0 and 1) x the bar's length, none under half a px. Each attribute
 * written only when it changed.
 */
function updatePedals(parts, pedals) {
  const P = PANEL, on = Boolean(S.replay && pedals);
  put(parts.pedals.group, 'display', on ? 'inline' : 'none'); // fix 1: the group's, not the svg's (app.css svg{display:block})
  if (!on) return;
  for (const k of ['brake', 'gas']) {
    const v = Number.isFinite(pedals[k]) ? Math.max(0, Math.min(1, pedals[k])) : 0, len = v * P.pedalW, el = parts.pedals[k];
    if (len < 0.5) { put(el, 'display', 'none'); continue; }
    put(el, 'width', fix1(len));
    put(el, 'display', 'inline');
  }
}

/**
 * Fix 1 of round 98: the details panel's table, made once, the first time it is drawn open, then kept: its columns, its
 * head, a row per wheel with a cell per value, and the anti-roll bars' line under it. -> { rows: in WHEELS' order, each
 * { w, side, spring, stiff, tyre, stop, slip (round 103: the last column, Spin / lock) }, arb }
 */
function detailCells(parts, look) {
  if (parts.cells) return parts.cells;
  const rows = WHEELS.map(([w, side]) => ({ w, side, spring: h('td', {}), stiff: h('td', {}), tyre: h('td', {}), stop: h('td', {}), slip: h('td', {}) }));
  const arb = h('p', { class: 'arbline' });
  // drive round 163: kept for the help box; fix round 1 of round 164: written in lines by setHead (only the first two may break)
  const heads = look.heads.map((t, i) => { const th = h('th', {}); setHead(th, t, i < 2 ? look.units[i] : Infinity); return th; });
  parts.details.replaceChildren(
    h('table', { class: 'simtable' },
      // each column at least as wide as its longest text can be (panelWords), so the panel keeps its size
      h('colgroup', {}, ...look.widths.map(w => h('col', { style: `width:${w}` }))),
      h('thead', {}, h('tr', {}, h('th', {}, ''), ...heads)),
      h('tbody', {}, ...rows.map(r => h('tr', {}, h('th', {}, look.names[r.w][r.side > 0 ? 0 : 1]), r.spring, r.stiff, r.tyre, r.stop, r.slip)))),
    arb);
  return parts.cells = { rows, arb, heads };
}

/** Fix 1 of round 98: a cell's content set again only when what it shows changed (`shown`, a text that tells it). */
function fill(el, shown, make) {
  if (el.shown === shown) return;
  el.shown = shown;
  el.replaceChildren(...make());
}

/**
 * Round 98: the values in the top left of the 3D view, the graphical panel: snap the four corners and arb the anti-roll
 * bars' forces (none: the car at rest on the selected setup); front and left the weight's shares when they are not the
 * corners' own (in a replay, frontShareAround's and leftShareAround's averages). The main panel's drawing is built once
 * per setup (drawPanel) and moved at each moment (updatePanel); the details panel beside it, each wheel's numbers, is
 * filled at each moment only while it is open, each cell written only when it changed (fix 1: its table made once,
 * detailCells). Its Stiffness: the stiffness at the wheel at its travel now (stiffnessAt, on the axle's profile drawPanel
 * keeps), in kN/m whatever the unit. A run that does not fit the setup: the panels are greyed (app.css); the warning
 * itself is only in the red box over the replay's picture (showSetupAlert).
 */
function drawReadout(snap, arb, front, left) {
  const box = $('#readout');
  if (!box) return;
  lastReadout = [snap, arb, front, left];
  const pedals = snap?.pedals ?? null; // round 107: drawMoment's, with a run
  if (!S.measures) { box.hidden = true; hideChartHelp(); return; } // drive round 163: and the help box with it
  box.hidden = false;
  syncReadoutHelp();
  const look = panelWords();
  // a tyre's load with the car standing on the selected setup: the sprung load and the wheel's own weight
  const restTyre = w => S.axles[w].load + S.axles[w].unsprungMass * 9.81;
  if (!snap) {
    snap = [];
    for (const w of ['front', 'rear']) for (const side of [1, -1]) {
      const M = S.measures[w], load = S.axles[w].load;
      snap.push({ w, side, fromRest: 0, tyre: restTyre(w), squash: M.squash,
        // at the wheel, as the simulation reports them: the rubber's force × its motion ratio
        stops: { bump: M.m.bump?.compression > 0 ? M.m.bump.share * load : 0, droop: M.m.droop?.compression > 0 ? M.m.droop.share * load : 0 } });
    }
    arb = { front: 0, rear: 0 };
  }
  // greyed when the springs say another setup (setupOff)
  box.classList.toggle('offsetup', setupOff(S.replay?.check));
  const parts = readoutParts();
  // collapsed: one short line, room for the button (outside the box) and the word
  if (!readoutOpen) {
    parts.layout = null;
    box.replaceChildren(h('div', { class: 'readbar' }, h('span', {}, look.folded)));
    return;
  }
  // open: the row of the two panels; the box's children are set again only when the parts were out of the box, so the
  // lasting parts keep their place and the details button its focus
  if (parts.layout !== 'open') {
    parts.layout = 'open';
    box.replaceChildren(parts.row);
  }
  const shape = drawPanel(parts, look, restTyre);
  const springs = new Map(); // each corner's spring force (N): updatePanel's slack test, and the details' Spring cell, one work
  updatePanel(shape, snap, front, left, springs);
  updatePedals(parts, pedals); // round 107
  // round 100: while a run is loaded the two checkboxes show over the car, and while Trail is ticked too the car's words
  // tell its double-click (fix 1: with nothing to clear it is the 3D view's); the weight trail on the car (drawTrail)
  const carText = S.replay && TRAIL_SHOW.trail ? look.carRun : look.car;
  put(shape.car, 'aria-label', carText);
  putText(shape.carTitle, carText);
  put(parts.checks, 'display', S.replay ? 'inline' : 'none');
  drawTrail(parts);
  if (!readoutDetails) return; // closed: the details panel is neither worked out nor written
  // forces in kN, or as the mass that weighs as much (kg); `kn` shows the size only
  const inKN = $('#units')?.checked;
  const own = Boolean($('#springonly')?.checked); // drive round 164: the stiffness column shows the spring's own stiffness
  const force = f => (inKN ? `${(f / 1000).toFixed(2)} kN` : `${Math.round(f / 9.81)} kg`);
  const kn = f => force(Math.abs(f));
  const cells = detailCells(parts, look);
  setHead(cells.heads[0], own ? look.springForceHead : look.heads[0], look.units[0]);
  setHead(cells.heads[1], own ? look.springRateHead : look.heads[1], look.units[1]); // the head's lines only: the table is not built again
  for (const r of cells.rows) {
    const c = snap.find(k => k.w === r.w && k.side === r.side), rest = shape.bars[`${r.w} ${r.side}`].rest;
    const k = stiffnessAt(parts.profiles[r.w].p, rest + c.fromRest);
    // what the rubber stops carry (under 5 N: not touching, as far as anyone can tell): the force alone, red for the bump stop
    // (onstop) and cyan for the droop stop (ondroopstop)
    const stop = c.stops?.bump > 5 ? { text: kn(c.stops.bump), look: 'onstop' } : c.stops?.droop > 5 ? { text: kn(c.stops.droop), look: 'ondroopstop' } : null;
    const load = force(c.tyre), squash = `${(c.squash * 1000).toFixed(1)} mm`;
    const spring = springs.get(c);
    // amendment 2 of round 164: Spring only ticked, the force in the spring itself in place of the force at the wheel
    const pushed = own ? springOwnShown(snap, c) : spring;
    putText(r.spring, pushed === null ? '—' : springText(spring, force(pushed)));
    // round 164: the wheel rate; or the spring's own stiffness, the word slack where the Spring cell says it (the same `spring`)
    const own1 = own ? springStiffShown(snap, c) : null;
    putText(r.stiff, own ? (own1 === null ? '—' : springText(spring, `${(own1 / 1000).toFixed(1)} kN/m`)) : k === null ? '—' : `${(k / 1000).toFixed(1)} kN/m`);
    fill(r.tyre, c.airborne ? 'air' : `${load}|${squash}`,
      () => (c.airborne ? [h('span', { class: 'air' }, look.air)] : [`${load}, `, h('span', { class: 'sq' }, squash)]));
    put(r.stop, 'class', stop ? stop.look : 'dim');
    putText(r.stop, stop ? stop.text : '—');
    // round 103: the wheel's spin or lock at the moment shown (slipText); no run: the dash of the weight's numbers
    const sl = S.replay && c.slip !== undefined ? slipCell(c.slip) : { text: '—', look: '' };
    put(r.slip, 'class', sl.look);
    putText(r.slip, sl.text);
  }
  putText(cells.arb, tr('Anti-roll bars: front {0}, rear {1}', kn(arb.front), kn(arb.rear)));
}

// ------------------------------------------------------------------ round 100: the weight trail on the panel's car
//
// While a run is loaded, the weight dot can leave a point at each of ggPoints' pieces (0.05 s) in
// the car of the main panel: where the dot stands at that piece, by its own rule (weightPoints, carAt, dotInCar). Built
// like the G chart: the whole stage faint (Whole stage), the pieces the playback has passed since the trail was cleared or
// switched on bright (Trail), the same marking of pieces (ggSpan), each layer on an offscreen canvas drawn again only when
// its content, the size or the theme changes, so a frame draws two images onto the panel's canvas (readoutParts' trail,
// under the dot). Both checkboxes are off at first; while both are, nothing of it is worked out, marked or drawn.

// localStorage: 'shown' = the checkbox ticked; anything else (nothing at first) = off
const TRAIL_KEY = 'acr-setup-studio-weighttrail';
const TRAIL_WHOLE_KEY = 'acr-setup-studio-weightwhole';
// how far the checkboxes' row stands over the drawing's top (px): into the box's top padding (app.css .readout, 6 px),
// 2 px clear of its border, so the row ends 4 px over the car's wheels
const TRAIL_LIFT = 4;
// drive round 164: the Spring only checkbox in the view's row, as kept: 'shown' = ticked; anything else (nothing at first) = off
const SPRINGONLY_KEY = 'acr-setup-studio-springonly';

/** Drive round 164: the Spring only checkbox ticked or not: kept, and the panel drawn again with its last moment. */
function setSpringOnly(on) {
  localStorage.setItem(SPRINGONLY_KEY, on ? 'shown' : 'hidden');
  drawReadout(...lastReadout);
}

/** Round 100: the two checkboxes over the car, as kept: Trail (the bright points, and the marking) and Whole stage (the
 *  faint points). Set by setTrailShow. */
const TRAIL_SHOW = { trail: localStorage.getItem(TRAIL_KEY) === 'shown', whole: localStorage.getItem(TRAIL_WHOLE_KEY) === 'shown' };

/** Round 100: a checkbox over the car ticked or not: kept, and the moment drawn again. Trail ticked: an empty trail from
 *  this moment (nothing was marked while it was off). */
function setTrailShow(key, on) {
  TRAIL_SHOW[key] = on;
  localStorage.setItem(key === 'trail' ? TRAIL_KEY : TRAIL_WHOLE_KEY, on ? 'shown' : 'hidden');
  const st = RP.weight;
  if (key === 'trail' && on && st) {
    st.seen.fill(0);
    st.time = null;
    st.stale = true;
  }
  RP.dirty = true; // the next frame draws the moment again, also while paused
}

/** Round 100: whether the weight trail is worked on: a run loaded, and a checkbox over the car ticked. */
const trailOn = () => (TRAIL_SHOW.trail || TRAIL_SHOW.whole) && Boolean(S.replay);

/** Round 100: the trail's state for the run loaded: the dot's place at each piece (weightPoints, worked out once, when a
 *  checkbox is first ticked), the marks, the offscreen canvases. Made again for another run (useReplay and closeReplay
 *  drop it); a change of setup keeps it, as the places come from the recorded loads only. */
function trailState(R) {
  if (RP.weight?.cols === R.cols) return RP.weight;
  const pts = weightPoints(R.cols, WEIGHT_WINDOW_S);
  return RP.weight = { cols: R.cols, pts, seen: new Uint8Array(pts.front.length), time: null, off: null, cloud: null, stale: true, cloudStale: true };
}

/** Round 100: where piece p's point is drawn on the trail's canvas, in px from the car's top left corner: the dot's place
 *  for the piece's shares, held inside the car's outline as the dot is. A share that is not a number: null, no point. */
function trailXY(pts, p) {
  const f = pts.front[p], l = pts.left[p];
  if (!Number.isFinite(f) || !Number.isFinite(l)) return null;
  const [x, y] = dotInCar(carAt.x(f), carAt.y(l));
  return [x - PANEL.carX, y - PANEL.carY];
}

/** Round 100: the pieces the time passed since the last moment, marked as the G chart's are (drawMoment, before the panel
 *  is drawn), only while Trail is ticked: nothing is marked while it is off. */
function trailMoment(R) {
  if (!trailOn()) return;
  const st = trailState(R);
  if (!TRAIL_SHOW.trail) return;
  const [first, last] = ggSpan(st.time ?? R.time, R.time, R.cols.t[0], st.pts.step, st.seen.length);
  for (let p = first; p <= last; p++) if (!st.seen[p] && Number.isFinite(st.pts.front[p])) markTrail(st, p); // the stage's pieces only
  st.time = R.time;
}

/** Round 100: piece p is shown from now on: marked, and its point added to the bright layer when that is current. */
function markTrail(st, p) {
  st.seen[p] = 1;
  if (st.stale || !st.off) { st.stale = true; return; }
  const at = trailXY(st.pts, p);
  if (!at) return;
  const ctx = st.off.getContext('2d');
  ctx.beginPath();
  ctx.arc(at[0], at[1], GG_DOT, 0, 2 * Math.PI);
  ctx.fill();
}

/** Round 100: double-click on the car: the trail is cleared (the whole stage's faint points and the dot stay). */
function clearTrail() {
  if (!RP.weight) return;
  RP.weight.seen.fill(0);
  RP.weight.stale = true;
  if (readoutKept) drawTrail(readoutKept);
}

/**
 * Round 100: the trail on the panel's car, at the moment last drawn (drawReadout), shown only while it is worked on
 * (trailOn) and made (trailState). Each ticked layer drawn again when stale (a clear, Trail ticked, the theme) or of
 * another size (the screen's pixel ratio), then one image of each ticked layer onto the canvas, of the car's size in px:
 * nothing else is worked out.
 */
function drawTrail(parts) {
  const st = RP.weight, on = trailOn() && Boolean(st) && st.cols === S.replay.cols;
  if (parts.trail.hidden !== !on) parts.trail.hidden = !on;
  // fix 1: and only while the canvas is in the page: the panel folded, its row is out of the box, and a detached element
  // has no colours (a theme changed then would leave the layers in the old one's). The stale layers stay stale and are
  // drawn when the panel is shown again (setReadoutOpen draws the box)
  if (!on || !parts.trail.isConnected) return;
  const c = parts.trail, dpr = window.devicePixelRatio || 1, W = Math.round(PANEL.carW * dpr), H = Math.round(PANEL.carH * dpr);
  if (c.width !== W || c.height !== H) {
    c.width = W; c.height = H;
  }
  // a layer: its offscreen canvas of the canvas's size, cleared, each piece's point that `each` takes, in CSS px
  const sized = k => st[k] && st[k].width === W && st[k].height === H;
  const layer = (k, colour, alpha, each) => {
    const cv = sized(k) ? st[k] : (st[k] = Object.assign(document.createElement('canvas'), { width: W, height: H }));
    const x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = colour;
    x.globalAlpha = alpha;
    for (let p = 0; p < st.seen.length; p++) {
      const at = each(p) ? trailXY(st.pts, p) : null;
      if (!at) continue;
      x.beginPath();
      x.arc(at[0], at[1], GG_DOT, 0, 2 * Math.PI);
      x.fill();
    }
  };
  // the G chart's colours: the whole stage faint, the trail bright; read only for a layer drawn again, and (fix 1) none
  // read: nothing drawn, the layer left stale
  const col = name => getComputedStyle(c).getPropertyValue(name).trim();
  const cloud = TRAIL_SHOW.whole && (st.cloudStale || !sized('cloud')), off = TRAIL_SHOW.trail && (st.stale || !sized('off'));
  const faint = cloud ? col('--muted-text') : '', bright = off ? col('--fg-strong') : '';
  if ((cloud && !faint) || (off && !bright)) return;
  if (cloud) { layer('cloud', faint, 0.2, () => true); st.cloudStale = false; }
  if (off) { layer('off', bright, 0.7, p => st.seen[p]); st.stale = false; }
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (TRAIL_SHOW.whole) ctx.drawImage(st.cloud, 0, 0);
  if (TRAIL_SHOW.trail) ctx.drawImage(st.off, 0, 0);
}

/** Round 100: a double-click on the main panel's car while a run is loaded and Trail is ticked clears the trail, and the
 *  3D view under the panel (which lets the pointer through to it) does not see it. Caught on the stage before the view,
 *  as the map's is, only with the panel in the box and nothing between the pointer and the view (the event's target).
 *  Fix 1: Trail off, there is nothing to clear: the double-click is the view's, as anywhere else. */
function trailDoubleClick(e) {
  const parts = readoutKept;
  if (!S.replay || !TRAIL_SHOW.trail || !parts?.shape || parts.layout === null || e.target?.id !== 'view') return;
  const r = parts.shape.body.getBoundingClientRect();
  if (!r.width || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  clearTrail();
  e.preventDefault();
  e.stopPropagation();
}

/**
 * Called by a ResizeObserver (layout) when the panel of values or the replay row under the view changes size. The
 * replay row, which shows the setup warning too, can grow with it, and floating the view has to fit with the row: sized
 * again. Round 96 fix 1: also when the view stage or a chart box changes size; whatever moved, every open help panel over
 * the view is fitted to its room again (fitHelps).
 */
function readoutResized(entries) {
  // round 142: the stage or the replay's row at another width (the side handles, the window, the column)
  const widths = entries?.filter(widthChanged) ?? [];
  // round 148 part A: the stage at another width (its column changed): the dragged edges held to what is possible now
  if (entries?.some(e => e.target?.id === 'replaybar' || e.target?.id === 'setupalert') || widths.some(e => e.target?.id !== 'replaybar')) sizeView();
  placeMap(); // round 148 part E: the map under the panel of values when the two would overlap
  fitCharts(); // round 141: the room for two big charts may be gone (the view dragged lower, a smaller window)
  fitMap();
  if (entries?.some(e => e.target?.id === 'replaymapbox')) RP.dirty = true; // the map's box changed size: its line is drawn again
  // round 142: at another width, the moment is drawn again, the timeline at its new width, also while paused
  if (widths.length) RP.dirty = true;
  fitSusp();
  fitHelps();
}

// round 142: the width each of the stage and the replay's row had when readoutResized last saw it
const resizedWidths = new WeakMap();

/** Round 142 part A: whether a ResizeObserver entry is the view stage or the replay's row at another width than it last had. */
function widthChanged(e) {
  const t = e.target;
  if (t?.id !== 'replaybar' && !t?.classList?.contains('viewstage')) return false;
  const width = e.contentRect?.width;
  if (resizedWidths.get(t) === width) return false;
  resizedWidths.set(t, width);
  return true;
}

const SUSP_STAGE_MARGIN = 10; // room kept between the suspension chart's box and the view stage's bottom edge (px)

/**
 * Drive round 98 fix 1: the suspension chart big lies over the bottom right column (.viewctl.viewopts, app.css) but never
 * runs out of the view stage. The room its canvas has, from the box's top to SUSP_STAGE_MARGIN above the stage's bottom,
 * less the box's border and bar, goes to app.css as --susp-room on the box, which holds the big size to it (the canvas
 * stays square); the chart is drawn again for it. Written only when it changes; nothing while the box is hidden. Called
 * with fitHelps (readoutResized: the stage, the map box over it or the box itself changed size).
 */
function fitSusp() {
  const box = document.getElementById('replaysuspbox'), c = document.getElementById('replaysusp');
  const stage = document.querySelector('.viewstage');
  if (!box || !c || !stage || box.hidden) return;
  const b = box.getBoundingClientRect(), s = stage.getBoundingClientRect();
  const room = `${Math.max(0, Math.floor(s.bottom - SUSP_STAGE_MARGIN - b.top - (b.height - c.getBoundingClientRect().height)))}px`;
  if (box.style.getPropertyValue('--susp-room') === room) return;
  box.style.setProperty('--susp-room', room);
  drawSusp();
}

/**
 * The help panels that open over the 3D view, each with the way it opens from what holds it: 'down' (its top under its
 * holder) or 'up' (its bottom above it), and the side it is fixed by, 'left' or 'right' (app.css places each so).
 */
const VIEW_HELPS = [['readout-help', 'down', 'left'], ['map-help', 'down', 'right'], ['gg-help', 'up', 'left'],
  ['slide-help', 'up', 'left'], ['simhelp', 'up', 'right'], ['susp-help', 'down', 'right']];
const HELP_MARGIN = 8; // room kept between a help panel and the edge of the view stage (px)
const HELP_FLOOR = 160; // an open help panel shows at least this much of its text, or all of it when it has less (px)
// each panel's width without a limit, with the text it was measured with: a panel held narrower is not measured again
// (that would take its limit off and put it back) until its text changes
const helpWidths = new WeakMap();

/**
 * Round 96 fix 1: every open help panel over the 3D view held inside the view stage, HELP_MARGIN from its edges: no wider
 * than the room from the side it is fixed by to the stage's other side, and no taller than its room; app.css lets its
 * text scroll then. A panel whose text fits gets no limit, so it looks as before. The limits count its padding and border.
 * Fix 2: a panel always shows at least HELP_FLOOR of its text (all of it when it has less). It opens the way app.css opens
 * it when that side has that room; otherwise to the other side of what holds it, when that side has it; otherwise inside
 * the stage, towards the side with more room, pushed back inside the stage's margins so it lies over what holds it (and
 * over the charts, the panel of values and the map). Worked out from where things are now, each time. Nothing open: nothing done;
 * a style is written only when it changes.
 */
function fitHelps() {
  const open = VIEW_HELPS.map(([id, way, side]) => [document.getElementById(id), way, side]).filter(([p]) => p && !p.hidden);
  if (!open.length) return;
  const stage = document.querySelector('.viewstage');
  if (!stage) return;
  const s = stage.getBoundingClientRect();
  for (const [p, way, side] of open) fitHelp(p, way, side, s);
}

/** fitHelps for one open panel `p` that opens `way` and is fixed by `side`, the stage's rectangle `s`. */
function fitHelp(p, way, side, s) {
  const set = (prop, v) => { if (p.style[prop] !== v) p.style[prop] = v; };
  const px = v => Number.parseFloat(v) || 0;
  let r = p.getBoundingClientRect();
  if (!r.width && !r.height) return; // not shown (a folded table hides its panel)
  const cs = getComputedStyle(p);
  const inner = cs.boxSizing === 'border-box';
  // the width: its own, unless that runs past the stage's other side
  const text = p.textContent;
  let known = helpWidths.get(p);
  if (p.style.maxWidth && known?.text !== text) {
    p.style.maxWidth = ''; // other text, held narrower: measured without the limit again
    r = p.getBoundingClientRect();
  }
  if (!p.style.maxWidth) helpWidths.set(p, known = { text, width: r.width });
  const wide = side === 'left' ? s.right - HELP_MARGIN - r.left : r.right - (s.left + HELP_MARGIN);
  set('maxWidth', known.width > wide ? `${Math.max(0, Math.floor(wide - (inner ? 0 : r.width - px(cs.width))))}px` : '');
  // the height: the whole box at that width (scrollHeight: its text and padding, however it is held), its padding and
  // border, and the least it shows
  const border = px(cs.borderTopWidth) + px(cs.borderBottomWidth), chrome = border + px(cs.paddingTop) + px(cs.paddingBottom);
  const full = p.scrollHeight + border, least = Math.min(full, chrome + HELP_FLOOR);
  // what holds it (its containing block: the offsets are from its padding box) and the gap app.css leaves to it
  const hold = p.offsetParent, h = hold.getBoundingClientRect();
  const top = h.top + hold.clientTop, bottom = top + hold.clientHeight;
  const gap = px(way === 'down' ? cs.marginTop : cs.marginBottom);
  const room = { down: s.bottom - HELP_MARGIN - (bottom + gap), up: top - gap - (s.top + HELP_MARGIN) };
  const other = way === 'down' ? 'up' : 'down';
  let opens = way, tall = room[way], y = null;
  if (room[way] < least) {
    if (room[other] >= least) opens = other, tall = room[other];
    else {
      // neither side: inside the stage, from the side with more room, pushed back within the margins
      opens = room.down >= room.up ? 'down' : 'up';
      tall = s.bottom - s.top - 2 * HELP_MARGIN;
      const height = Math.min(full, tall);
      y = opens === 'down' ? bottom + gap : top - gap - height;
      y = Math.max(s.top + HELP_MARGIN, Math.min(s.bottom - HELP_MARGIN - height, y));
    }
  }
  const height = Math.min(full, tall);
  set('maxHeight', full > tall ? `${Math.max(0, Math.floor(tall - (inner ? 0 : chrome)))}px` : '');
  // where: app.css's own place when it opens its own way; else its top, from the holder's padding box, less its top margin
  if (y === null && opens !== way) y = opens === 'down' ? bottom + gap : top - gap - height;
  set('top', y === null ? '' : `${Math.round(y - top - px(cs.marginTop))}px`);
  set('bottom', y === null ? '' : 'auto');
}

/** Pin the 3D view to the top of the window while the page scrolls under it. */
function setFloat(on) {
  $('.viewer').classList.toggle('floating', on);
  sizeView();
  requestAnimationFrame(() => view?.draw());
}

// the height dragged with the bar under the view (px); null: the default. Kept as dragged: the least height for the
// present state (viewMinHeight) is applied when the view is sized, so it comes back when a run is closed
let viewHeight = null;
// round 142 part A, round 148 part A: the edges dragged with the side handles of the view's panel, each from its column's edge of
// the same side: { left, right, gap } (px, right positive; round 155: gap, the right edge's distance from the window's limit when
// it was dragged past the column, else null: keepViewEdges); null: the default (the panel on its column's edges). Limits, never demands:
// sizeView holds them to what is possible each time (dragViewEdges), so the dragged place comes back with the room. Not kept.
let viewEdges = null;
// drive round 119: a phone, a window at most this wide (px): the site's phone breakpoint, @media (max-width:720px) in app.css
const PHONE_MAX_WIDTH = 720;
// round 119 fix 1: the least default height on a phone, the height at which the whole car is clear of the panel of values
// at the top and the checkbox rows at the bottom: those take a fixed height (about 146 and 70 px) and the car is drawn
// about as large at every phone width, so the view must not get lower with a narrower phone
const PHONE_DEFAULT_FLOOR = 430; // px
// The view's height with nothing dragged: 0.62 of the window's width, at most 540 px. On a phone 1.1 of it, at least
// PHONE_DEFAULT_FLOOR (at most 540 px too): there the panel of values at the top and the two rows of checkboxes at the
// bottom take about 200 px of the view, and the whole car needs the room between them. Read at each sizing, so it follows
// the width when a phone is turned.
const defaultViewHeight = () => Math.min(innerWidth <= PHONE_MAX_WIDTH ? Math.max(innerWidth * 1.1, PHONE_DEFAULT_FLOOR) : innerWidth * 0.62, 540);
const VIEW_MIN_HEIGHT = 300; // the least height the view can be dragged to (px)
const VIEW_MIN_HEIGHT_REPLAY = 380; // the same while a run is loaded: the charts at the left and the boxes at the right need it

/** The least height of the view now: lower than the default, but never above it (a narrow window). */
function viewMinHeight() {
  return Math.min(defaultViewHeight(), S.replay ? VIEW_MIN_HEIGHT_REPLAY : VIEW_MIN_HEIGHT);
}

/** The height a drag of the bar under the view gives: not under the least height now, not over twice the window's. */
function draggedViewHeight(height) {
  return Math.max(viewMinHeight(), Math.min(innerHeight * 2, height));
}

/**
 * The view's height: the default, or the height dragged, never under the least height for the present state
 * (viewMinHeight: lower while no run is loaded). Floating, it also has to fit what is on
 * screen: sticky positioning pins it to the top of the page's layout, but when the page is zoomed
 * in (pinch or touch) the visible part can sit lower and be smaller, so the view follows the
 * visible area's top, and gets shorter only if it would not fit.
 */
function sizeView() {
  const viewer = $('.viewer'), canvas = $('#view');
  if (!viewer || !canvas) return;
  const vv = window.visualViewport;
  const floating = viewer.classList.contains('floating');
  viewer.style.top = floating && vv ? `${Math.max(0, Math.round(vv.offsetTop))}px` : '';
  let height = viewHeight === null ? defaultViewHeight() : Math.max(viewMinHeight(), viewHeight);
  // floating, the replay row under the canvas (its controls and the list of runs) has to fit too
  const bar = floating ? ($('#replaybar')?.getBoundingClientRect().height ?? 0) + ($('#setupalert')?.getBoundingClientRect().height ?? 0) : 0;
  if (floating) height = Math.min(height, Math.max(120, (vv?.height ?? innerHeight) * 0.75 - bar));
  canvas.style.height = `${Math.round(height)}px`;
  // round 148 part A: the panel's place, the edges dragged held to what is possible now (dragViewEdges: the column, 12 px before the
  // window's visible right edge, the least width), as its two margins: the left one from the column's left edge, the right one
  // negative when it reaches past the column's right edge. The default, a phone or no room: no margins, on the column's edges. The
  // handles only when there is room to drag (viewHandlesShown). Each written only when it changes
  const panel = $('.viewpanel');
  if (panel) {
    const column = viewColumn(), limit = document.documentElement.clientWidth - VIEW_WINDOW_MARGIN;
    // round 155 part A: kept as keepViewEdges made them (a right edge dragged past the column keeps its gap to the limit)
    const kept = viewEdges && keptViewEdges(viewEdges, column, limit);
    const edges = kept && innerWidth > PHONE_MAX_WIDTH
      ? dragViewEdges({ left: kept.left, right: kept.right, column, limit, least: VIEW_MIN_WIDTH }) : null;
    const left = edges ? `${Math.round(edges.left - column.left)}px` : '', right = edges ? `${Math.round(column.right - edges.right)}px` : '';
    if (panel.style.marginLeft !== left) panel.style.marginLeft = left;
    if (panel.style.marginRight !== right) panel.style.marginRight = right;
    const shown = viewHandlesShown({ column, limit, least: VIEW_MIN_WIDTH });
    for (const handle of document.querySelectorAll('.hresize')) if (handle.hidden === shown) handle.hidden = !shown;
  }
  // the pinned measurements stop just under the floating view, or near the top of the window
  const main = $('.setmain');
  if (main) main.style.setProperty('--pin-top', `${floating ? Math.round(viewer.getBoundingClientRect().height) + 10 : 12}px`);
  pinSoon(); // round 142 part B: and reach down as far as the window lets them
}

/** Pin the measurements in a column beside the setup values, where they stay in view. */
function setPinMeasures(on) {
  S.pinMeasures = on;
  $('.setmain')?.classList.toggle('pinmeasures', on);
  sizeView();
}
window.visualViewport?.addEventListener('resize', sizeView);
window.visualViewport?.addEventListener('scroll', sizeView);
window.addEventListener('resize', sizeView);

/** The bar under the view: drag to make the view taller or shorter (draggedViewHeight); double-click for the default. */
function resizeBar() {
  const bar = h('div', { class: 'vresize', role: 'separator', 'aria-orientation': 'horizontal',
    title: sentences(tr('Drag to resize the view.'), tr('Double-click: back to the default size.')) });
  bar.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = $('#view').getBoundingClientRect().height;
    document.body.classList.add('vresizing');
    const move = ev => { viewHeight = draggedViewHeight(h0 + ev.clientY - y0); sizeView(); };
    const up = () => {
      bar.removeEventListener('pointermove', move);
      document.body.classList.remove('vresizing');
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up, { once: true });
    bar.addEventListener('pointercancel', up, { once: true });
  });
  bar.addEventListener('dblclick', () => { viewHeight = null; sizeView(); });
  return bar;
}

/** Round 148 part A (in place of round 142's width of the column): the view panel's column, the viewer's box less its padding: { left, right } in the
 *  window's px, where the panel's edges are with nothing dragged. */
function viewColumn() {
  const viewer = $('.viewer');
  if (!viewer) return { left: 0, right: 0 };
  const cs = getComputedStyle(viewer), padLeft = Number.parseFloat(cs.paddingLeft) || 0;
  const left = viewer.getBoundingClientRect().left + (viewer.clientLeft || 0) + padLeft;
  return { left, right: left + viewer.clientWidth - padLeft - (Number.parseFloat(cs.paddingRight) || 0) };
}

/**
 * Round 142 part A, round 148 part A: a handle along the left or the right edge (`side`) of the view's panel, the bar's kind turned
 * upright. A drag moves that edge only, by exactly the pointer's sideways travel, the other edge staying (dragViewEdges, from the edges
 * and the column where the press began): the right edge out past the column to 12 px before the window's visible right edge, the left
 * edge never left of the column's, never narrower than VIEW_MIN_WIDTH. A double-click puts both edges back on the column's. Every
 * listener of a press is taken off at its end, by pointerup or pointercancel. Whatever follows the stage's size follows it
 * (readoutResized, the 3D view's own observer).
 */
function sideHandle(side) {
  const handle = h('div', { class: `hresize ${side}`, role: 'separator', 'aria-orientation': 'vertical',
    title: sentences(tr('Drag to resize the view.'), tr('Double-click: back to the default size.')) });
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const x0 = e.clientX, start = $('.viewpanel').getBoundingClientRect(), column = viewColumn();
    const limit = document.documentElement.clientWidth - VIEW_WINDOW_MARGIN;
    document.body.classList.add('hresizing');
    const move = ev => {
      const edges = dragViewEdges({ left: start.left, right: start.right, dx: ev.clientX - x0, side, column, limit, least: VIEW_MIN_WIDTH });
      viewEdges = keepViewEdges(edges, column, limit);
      sizeView();
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.body.classList.remove('hresizing');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('dblclick', () => { viewEdges = null; sizeView(); });
  return handle;
}

const PIN_WIDE = '(min-width:1100px)'; // app.css's query of the pinned measurements
let pinFrame = 0; // round 142 part B: the frame asked for by pinSoon, 0 while none is

/**
 * Round 142 part B: the room the pinned measurements' box has (pinRoom), from where things are on the screen: the box's own
 * top, or the top where it sticks (its sticky top) when it has slid up above it at the page's end, so it keeps that top; the
 * window's visible bottom; the bottom of .setmain, the columns' end. It goes to app.css as --pin-room on .setmain, written only
 * when it changes; not pinned, or a window under 1100 px: no property (app.css's own height, which applies only pinned).
 */
function fitPin() {
  const main = $('.setmain'), box = $('#measures');
  if (!main || !box) return;
  if (!main.classList.contains('pinmeasures') || !window.matchMedia?.(PIN_WIDE).matches) {
    if (main.style.getPropertyValue('--pin-room')) main.style.removeProperty('--pin-room');
    return;
  }
  const vv = window.visualViewport;
  const bottom = vv ? vv.offsetTop + vv.height : innerHeight;
  const top = Math.max(box.getBoundingClientRect().top, Number.parseFloat(getComputedStyle(box).top) || 0);
  const room = `${pinRoom({ top, bottom, end: main.getBoundingClientRect().bottom, margin: PIN_MARGIN, least: PIN_LEAST })}px`;
  if (main.style.getPropertyValue('--pin-room') !== room) main.style.setProperty('--pin-room', room);
}

/** Round 142 part B: fitPin at the next frame, once however often it is asked for before then. */
function pinSoon() {
  if (pinFrame) return;
  pinFrame = requestAnimationFrame(() => { pinFrame = 0; fitPin(); });
}
window.addEventListener('scroll', pinSoon, { passive: true });

function showHelp(on) {
  const help = $('#simhelp');
  help.hidden = !on;
  $('#helpbtn').setAttribute('aria-expanded', String(on));
  help.replaceChildren(
    h('p', {}, sentences(tr('Drag to turn the view, right-drag to move it, scroll to zoom, double-click to reset.'),
      S.replay ? tr('Click the view to play or pause.') : '',
      tr('Keys: W A S D turn the view, Q zooms out, E zooms in.'))),
    h('p', {}, tr("The car weighs what it does in the game, with 46 litres of fuel and the driver and co-driver aboard (drawn where they sit), so it rests as low as it does there: heavier and lower than the car's own data says.")),
    // press and lift is off in a replay, so there is no dot to grab
    ...(S.replay ? [] : [h('p', {}, tr('Grab a dot over a wheel, or anywhere on the dashed centre line, and drag to move the suspension.'))]),
    // a run loaded: what the view draws of it (ground lines, the two arrows), before the anti-roll bar's
    // line, which stays last in both modes (the panel's last line is the muted one)
    ...(S.replay ? [
      h('p', {}, sentences(tr('The lines in front of the car are the tracks of the front wheels.'),
        tr('The lines behind the car are the tracks of the rear wheels.'))),
      h('p', {}, tr('The fainter lines beside the tracks continue the ground 0.75 m to each side, with the slope under each wheel.')),
      h('p', {}, sentences(tr('A track is blue where its wheel is in the air, and red where the wheel is on its bump stop.'),
        tr('A track is pink where the bump stop of its wheel is fully pressed in.'), tr('Both tracks are yellow where the body of the car hits something.'),
        tr('The timeline marks the same places.'), tr('The checkboxes under the timeline show or hide these colours.'))),
      h('p', {}, sentences(tr('Click a track to jump to that place.'), tr('A dot on the track shows the place.'))),
      h('p', {}, sentences(tr("Violet arrow: the car's total acceleration, from braking or speeding up together with cornering."),
        tr('It points the way the tyres push the car.'), tr('The number at its tip is its size in g.'))),
      h('p', {}, sentences(tr('Blue arrow: the direction the car moves in.'),
        tr('The number at its tip is the slide angle: the angle between where the car points and where it moves.'))),
      h('p', {}, sentences(tr('Yellow arrow pointing into the car: a hit on the body.'),
        tr("It shows the direction of the push, and it is longer when the hit changed the car's speed more."),
        tr('The number next to it is the force of the hit, spread evenly over the time the hit lasts.'),
        tr('Sliding along a wall also pushes the car backwards, so the arrow then comes from the side and the front.'))),
    ] : []),
    // the floor, the same in both modes (drive round 113)
    h('p', {}, sentences(tr("The shape of the floor under the car is approximated from the game's data."),
      tr('The physics simulation takes it into account.'))),
    h('p', {}, tr('The bold white U across each axle is its anti-roll bar.')));
  fitHelps(); // shown, or other lines: held inside the view
}

function toggleHelp() {
  const on = $('#simhelp').hidden;
  localStorage.setItem('acr-setup-studio-pushhelp', on ? 'shown' : 'hidden');
  showHelp(on);
}

/** Press and lift off: its loop stops asking for frames and the view's handles go. */
function stopSim() {
  SIM.on = false;
  cancelAnimationFrame(SIM.frame);
  SIM.sim?.release();
  view.mode = 'orbit';
  view.grab = null;
  view.handForce = 0;
}

// ------------------------------------------------------------------ replay of a recorded run
//
// While the game runs, the companion app keeps the newest of its physics packets, the minutes the player set in the app
// (15 to 60, 25 by default; its index names them as keepSeconds) (js/setups/telemetry.js reads them). Here the page lists the runs in them, loads one and plays
// it in the 3D view: the recorded motion drawn with the setup and tyres selected on the page
// (js/setups/replay.js). Offered only on the cars whose data says so (car.replay); no other car's
// page asks the app anything about recordings. The app is asked only when the list is opened or a
// run is loaded. The run loaded last is kept in the browser (store.js), each tab's under a key of its own (drive round
// 146, claimTab): its columns and its car, stage and start (and the setup its file held), never the raw records. While a
// run is loaded press and lift is off.
// A loaded run can also be saved into the companion app's runs folder (a small dialog to change the file's name;
// the app writes the file) and opened again later from a list of the app's runs folder (asked from the app each time
// the open button is pressed, shown in a dialog, never kept), or without the app with the ordinary file picker
// (js/setups/runfile.js); the page keeps no handle or folder of those files. The file holds the setup
// on screen when it was saved; opening it selects that setup (see "a run file's setup" above).

// the skip buttons and Ctrl+Left / Ctrl+Right: seconds of the run's own time. The buttons' labels are made from it;
// their titles are whole keys that name it, and test/replayPage.test.js holds the titles to it
const REPLAY_SKIP_S = 1;
const REPLAY_SPEEDS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1];
/** An option's text in the two speed lists: the percent, 0.5% for 0.005, else a whole number (1%, 10%, 100%). */
function speedText(s) {
  return `${Math.round(s * 1000) / 10}%`;
}
const REPLAY_FIRST_SPEED = 0.1;
const SPEED_KEY = 'acr-setup-studio-replayspeed'; // localStorage: the speed chosen last
const REPEAT_MS = [400, 60]; // a step button held: the first repeat after, then one every
const MAPCOL_KEY = 'acr-setup-studio-mapcolours'; // localStorage: '0' = the map's line without colours
const MAPSLIDES_KEY = 'acr-setup-studio-mapslides'; // localStorage: '1' = the map with the band on the best slides
const GG_KEY = 'acr-setup-studio-ggchart'; // localStorage: 'shown' = the G chart open, anything else = collapsed to its tab
const GG_WHOLE_KEY = 'acr-setup-studio-ggwhole'; // 'shown' | 'hidden': the whole stage as a cloud in the chart
const GG_SIZE_KEY = 'acr-setup-studio-ggsize'; // 'big' | 'small'
// the 3D view draws the ground this far beside each track (m); the help writes the number out: 0.75 m
const GROUND_BESIDE_M = 0.75;
// drive round 157: and this far behind and ahead of the car (m; ground() alone draws 4 m each way)
const GROUND_BEHIND_M = 8, GROUND_AHEAD_M = 8;
const ROAD_KEY = 'acr-setup-studio-road'; // localStorage: 'hidden' = the Road checkbox off (ticked otherwise)
const ARROWS_KEY = 'acr-setup-studio-arrows'; // localStorage: 'shown' = the Arrows checkbox ticked; 'hidden' or nothing = off (round 117: off at first)
const RIDE_KEY = 'acr-setup-studio-rideheight'; // localStorage: 'shown' = the Ride height checkbox ticked; anything else = off (drive round 151: off at first)
const PARTS_KEY = 'acr-setup-studio-parts'; // localStorage: 'shown' = the Heavy parts checkbox ticked; 'hidden' or nothing = off (round 98 fix 1: off at first)
const FLOOR_KEY = 'acr-setup-studio-floor'; // localStorage: 'hidden' = the Floor checkbox off; 'shown' or nothing = ticked (drive round 129)
const CREW_KEY = 'acr-setup-studio-crew'; // localStorage: 'hidden' = the Crew checkbox off; 'shown' or nothing = ticked (drive round 129 fix 1)
// drive round 154: the checkboxes under the timeline (four since drive round 157), which show or hide its marks and the tracks' colours
const STOPS_KEY = 'acr-setup-studio-marks-stops'; // localStorage: 'shown' = Stops ticked; anything else = off (off at first)
const AIR_KEY = 'acr-setup-studio-marks-air'; // localStorage: 'shown' = Air ticked; anything else = off (off at first; drive round 157)
const BOTTOM_KEY = 'acr-setup-studio-marks-bottom'; // localStorage: 'hidden' = Bottoming out off; anything else = ticked
const HITS_KEY = 'acr-setup-studio-marks-hits'; // localStorage: 'hidden' = Body hits off; anything else = ticked
const SLIDE_KEY = 'acr-setup-studio-slidechart'; // 'shown' = the sideways chart open, anything else = collapsed to its tab
const SLIDE_WHOLE_KEY = 'acr-setup-studio-slidewhole'; // 'shown' | 'hidden': the whole stage as a cloud in the sideways chart
const SLIDE_SIZE_KEY = 'acr-setup-studio-slidesize'; // 'big' | 'small'
const SLIDE_LIST_KEY = 'acr-setup-studio-slidelist'; // 'open' | 'closed': the list of the slides next to the sideways score
// round 99: the suspension chart's, as the G chart's
const SUSP_KEY = 'acr-setup-studio-suspchart'; // 'shown' = the suspension chart open, anything else = collapsed to its tab
const SUSP_WHOLE_KEY = 'acr-setup-studio-suspwhole'; // 'shown' | 'hidden': the whole stage, faint, in the suspension chart
const SUSP_SIZE_KEY = 'acr-setup-studio-suspsize'; // 'big' | 'small'
// the charts that open from a tab and collapse to it (setChartOpen), by name: the tab, the strip that collapses the box,
// the key of the open state, and the drawing done when it opens (round 99: three charts, one table)
const CHARTS = { gg: ['ggtab', 'ggstrip', GG_KEY, () => drawGG()], slide: ['slidetab', 'slidestrip', SLIDE_KEY, () => drawSlide()],
  susp: ['susptab', 'suspstrip', SUSP_KEY, () => drawSusp()] };
// each open or collapsed to its tab; the kept choices, with the values the checkboxes kept: open only when kept 'shown'
const CHART_OPEN = Object.fromEntries(Object.entries(CHARTS).map(([name, [, , key]]) => [name, localStorage.getItem(key) === 'shown']));
const MAP_RADIUS_M = 80; // the map: from the car in the middle to the middle of each edge (m), at first
const MAPSIZE_KEY = 'acr-setup-studio-mapsize'; // 'big' | 'small'
const MAPRADIUS_KEY = 'acr-setup-studio-mapradius'; // localStorage: the map's radius after zooming it with the wheel (m)
const MAP_RADIUS_KEPT_MAX = 1e6; // a kept radius is read with this upper limit: no run is loaded yet, useReplay limits it to the run's
const TRACE_BLOCK = 32; // the timeline's trace: records per block of the per-block largest compression
// The kept run's format: a kept run of another one (or none) is dropped, never shown.
const REPLAY_KEPT_VERSION = 1;
// Drive round 146: each tab keeps its run under 'replay:' + its id (store.js tabKey). The id is kept in the tab's
// sessionStorage (it survives a reload, and other tabs do not share it), and the tab holds a Web Lock named after it for
// as long as it is open, so that a tab can tell which kept runs belong to a tab still open (claimTab).
const TAB_ID_KEY = 'acr-setup-studio-tab'; // sessionStorage: this tab's id
const TAB_LOCK = 'acr-setup-studio-tab:'; // a tab's Web Lock: this, then its id
// fix round 1: how long a tab that starts with an id whose lock is held waits for it (ms): after a reload the page before
// may not have let go yet; a lock still held after this is another open tab's
const OWN_LOCK_WAIT_MS = 1000;
// the key this tab keeps its run under, settled once per page load (boot starts claimTab): store.REPLAY_KEY, the one
// key for every tab as before round 146, until then and where the browser cannot tell its tabs apart
let tabRunKey = Promise.resolve(store.REPLAY_KEY);
// A held step button's repeat. One for the page, not one per button: a button the bar's rebuild
// removed gets no pointerup, so the rebuild (and Close) stop it here.
let stepTimer = 0;
const stopStepRepeat = () => { clearTimeout(stepTimer); stepTimer = 0; };

// The list under "Replay a run": state 'closed' | 'loading' | 'ready' | 'old' (an app without
// the recorder) | 'failed'; runs as telemetry.runs gives them; stretches: the index's, for
// the progress of a load; progress: while a run loads, 0..1, else null.
const RL = { state: 'closed', runs: [], stretches: [], graphicsBytes: 0, keepSeconds: undefined, progress: null };
// The replay loop: on while a run is loaded. built: the setup the replay was built for
// (replayKey); pending, changedAt: a change not built yet, and since when; corners: one
// kinematics.Corner per wheel; forces: what the springs and stops hold, per axle and mm of travel
// (forcesKey: the setup they are for); help: the timeline's help box is open; trace: the timeline's trace, per pixel column; failed:
// the setup (replayKey) a moment could not be built or drawn for, not tried again until it changes.
// zoom: the timeline's visible span { from, to } (s of the run's time), null for the whole run;
// followed: the time the span was last made to follow; peaks: the run's largest compression per
// record and per block of records, for the trace; map: the map's line around the moment drawn (mapAround);
// gg: the g-g chart's state for the run (ggState); slide: the sideways chart's (slideState); susp: round 99, the
// suspension chart's (suspState), for the replay built last; weight: round 100, the weight trail's (trailState), for the
// run loaded.
const RP = { on: false, frame: 0, last: 0, dirty: false, built: '', pending: '', changedAt: 0, corners: null,
  forces: new Map(), forcesKey: '', trace: null, failed: null, help: false, zoom: null, followed: null, peaks: null, tlDrag: null, mapPan: { x: 0, y: 0 }, mapDrag: null, map: null, mapPointer: null, mapSnap: null, viewPointer: null, trackSnap: null, gg: null, slide: null, susp: null, weight: null, mapRadius: storedMapRadius(),
  reveal: false };
// Counts loads, restores and Close: one that finishes after a newer one started applies nothing.
let replayRun = 0;
// The same for opening the list.
let listRun = 0;

/** The map's radius kept from an earlier visit, within its range (the upper limit is the run's, applied by
 *  useReplay); MAP_RADIUS_M when there is none. */
function storedMapRadius() {
  const v = Number(localStorage.getItem(MAPRADIUS_KEY));
  return mapZoom(Number.isFinite(v) && v > 0 ? v : MAP_RADIUS_M, 0, 0, MAP_RADIUS_KEPT_MAX);
}

/** The wheel over the map zooms it (not the 3D view under it, not the page): caught on the stage before
 *  the view sees it, only with a run loaded and the pointer inside the map's box. */
function mapWheel(e) {
  // round 96 fix 1: over a help panel the wheel scrolls the panel's text, never the map under it
  if (e.target?.closest?.('.boxhelp, .simhelp')) return;
  const box = document.getElementById('replaymapbox');
  if (!S.replay || !box || box.hidden) return;
  const r = box.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  e.preventDefault();
  e.stopPropagation();
  const radius = mapZoom(RP.mapRadius, e.deltaY, e.deltaMode, mapReach(S.replay.cols));
  if (radius === RP.mapRadius) return; // a sideways scroll, or the limit: nothing to store or draw
  RP.mapRadius = radius;
  RP.mapPan = mapPan(RP.mapPan, 0, 0, 1, radius); // the car stays within the new radius
  localStorage.setItem(MAPRADIUS_KEY, String(radius));
  RP.dirty = true; // the next frame draws the map again, also while paused
}

/** Round 141 part C: the map's box side now, in pixels (the canvas is square), or undefined while it is not shown (mapAround then
 *  takes its default). */
function mapBoxPx() {
  const c = document.getElementById('replaymap');
  return c ? Math.min(c.clientWidth, c.clientHeight) || undefined : undefined;
}

/**
 * Round 141 part C: the big map never pushes what stands under it out of the view stage. Its side (mapBigSide) is the room from the
 * map's top to the stage's bottom, less what stands under it in its column at its small size (the suspension chart's box with a
 * small chart, or its tab, and the column's gap) and the margin fitSusp keeps; it goes to app.css as --map-side on the box, written
 * only when it changes. The suspension chart then takes the room fitSusp gives it. Nothing while the box is hidden or small.
 * Round 148 fix 1: while placeMap has pushed it down, the room ends at the top of the box with Gear / Speed / Revs (mapBigAt).
 */
function fitMap() {
  const box = document.getElementById('replaymapbox'), stage = document.querySelector('.viewstage');
  if (!box || !stage || box.hidden || !box.classList.contains('big')) return;
  const pushed = (Number.parseFloat(box.style.marginTop) || 0) > 0; // placeMap moved it down under the readout
  const side = `${mapBigAt(box, stage, box.getBoundingClientRect().top, pushed)}px`;
  if (box.style.getPropertyValue('--map-side') !== side) box.style.setProperty('--map-side', side);
}

/** Round 141 part C (fitMap's room), round 148 part E: the big map's side (mapBigSide) when the map's box has its top at `top` (window
 *  px): the room from there to the stage's bottom, less what stands under it at its small size, the column's gap and the margin kept.
 *  Round 148 fix 1: a map `pushed` down under the readout has its room end at the top of the box with Gear / Speed / Revs (#replaydash,
 *  at the stage's bottom right) while that box is shown, so it never reaches under it; an unpushed map keeps round 141's room. */
function mapBigAt(box, stage, top, pushed = false) {
  const susp = document.getElementById('replaysuspbox'), tab = document.getElementById('susptab'), canvas = document.getElementById('replaysusp');
  const under = !susp.hidden ? susp.getBoundingClientRect().height - canvas.getBoundingClientRect().height + MAP_SMALL_PX
    : tab.hidden ? 0 : tab.getBoundingClientRect().height;
  const gap = under ? parseFloat(getComputedStyle(box.parentElement).rowGap) || 0 : 0;
  let bottom = stage.getBoundingClientRect().bottom;
  const dash = pushed ? document.getElementById('replaydash') : null;
  if (dash && !dash.hidden) {
    const d = dash.getBoundingClientRect();
    if (d.height) bottom = Math.min(bottom, d.top);
  }
  return mapBigSide({ room: bottom - top - gap - under - SUSP_STAGE_MARGIN, stageW: stage.clientWidth });
}

/**
 * Drive round 148 part E: the map's box goes down when the panel of values (#readout, its details open) reaches over it: mapPush, from
 * the readout's box and the map's at its own place and size (its top less the margin given here; big, its side worked out from that top
 * by mapBigAt), as the box's top margin. What stands under the map in its column (the suspension chart's tab or box) goes down with it;
 * the rows of view buttons and checkboxes above it stay. The size the map then gets from its new top (fitMap, and fitSusp's room) never
 * decides whether it moves, so nothing goes back and forth, and moving it does not change the readout. Nothing moves while the map is
 * hidden or the readout is not shown, nor on the narrow layout (app.css places the map absolutely there, where a margin would not move
 * it). Written only when it changes.
 */
function placeMap() {
  const box = document.getElementById('replaymapbox');
  if (!box) return;
  const readout = document.getElementById('readout'), stage = document.querySelector('.viewstage');
  let push = 0;
  if (!box.hidden && readout && !readout.hidden && stage && getComputedStyle(box).position !== 'absolute') {
    const r = readout.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.width && r.height) {
      const top = b.top - (Number.parseFloat(box.style.marginTop) || 0);
      const side = box.classList.contains('big') ? mapBigAt(box, stage, top) : b.width;
      push = mapPush({ readout: { right: r.right, bottom: r.bottom }, map: { left: b.right - side, top }, gap: MAP_PUSH_GAP });
    }
  }
  const margin = push ? `${push}px` : '';
  if (box.style.marginTop !== margin) box.style.marginTop = margin;
}

/** Round 141 part C: the map's size, 'big' (300 px square, held to the room: fitMap) or 'small' (150 px): the box, its button and
 *  the choice kept. The narrow layout shows it small whatever is kept (app.css). */
function setMapSize(big, keep = true) {
  const box = document.getElementById('replaymapbox'), btn = document.getElementById('mapsize');
  if (!box || !btn) return;
  box.classList.toggle('big', big);
  const label = big ? tr('Make the map smaller') : tr('Make the map bigger');
  btn.textContent = big ? '−' : '+';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  if (keep) localStorage.setItem(MAPSIZE_KEY, big ? 'big' : 'small');
  fitMap();
  RP.dirty = true; // the next frame draws the map again at its size, also while paused
}

const MAP_SNAP_PX = 12; // how near the pointer must be to the map's line, in pixels

// every box drawn over the view that lets the pointer through (pointer-events: none) belongs here
const VIEW_BOXES = '.readout, .replaydash, #replaymapbox, .warnbox';

/** Whether the pointer of e is over one of the boxes drawn over the 3D view (VIEW_BOXES, shown): a press there reaches the
 *  canvas, but is not on the empty wireframe. */
function overViewBox(e) {
  return [...($('.viewstage')?.querySelectorAll(VIEW_BOXES) ?? [])].some(el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  });
}

/** Is the pointer over the map's box, but not over its Colours label or its ? button? Only with a run loaded. */
function pointInMap(e) {
  const box = document.getElementById('replaymapbox');
  if (!S.replay || !box || box.hidden) return false;
  const inside = r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  // the labels, the size button and the ? take the pointer, and so does every open help panel (fix 2: one may lie over the map)
  const out = ['mapcolwrap', 'mapslidewrap', 'mapsize', 'map-helpbtn', 'helpbtn', ...VIEW_HELPS.map(([id]) => id)].map(id => document.getElementById(id));
  return inside(box.getBoundingClientRect()) && !out.some(el => el && !el.hidden && inside(el.getBoundingClientRect()));
}

/** The pointer's place over the map, kept for the next draw, which finds the snap point. Not stopped: the
 *  view under the map sees the move as before. During a drag (a button held) there is no snap. */
function mapPointerMove(e) {
  if (RP.mapDrag && e.pointerId === RP.mapDrag.id) {
    if (e.buttons === 0) endMapDrag(e); // the release was missed
    else {
      const c = document.getElementById('replaymap');
      RP.mapPan = mapPan(RP.mapDrag.pan, e.clientX - RP.mapDrag.x, e.clientY - RP.mapDrag.y, Math.min(c.clientWidth, c.clientHeight) / 2 / RP.mapRadius, RP.mapRadius);
      RP.dirty = true;
    }
  }
  const at = e.buttons === 0 && pointInMap(e) ? { x: e.clientX, y: e.clientY } : null;
  if (at?.x === RP.mapPointer?.x && at?.y === RP.mapPointer?.y) return;
  RP.mapPointer = at;
  RP.dirty = true;
}
function mapPointerLeave() {
  if (!RP.mapPointer) return;
  RP.mapPointer = null;
  RP.dirty = true;
}

/** Drive round 157: the pointer's place over the 3D view's canvas in a replay, kept for the next draw, which finds the snap
 *  point on a track (drawTrackDot). None over a box drawn on the view, over the map, off the canvas, or while a button is
 *  held (a drag of the view). Not stopped: the view sees the move as before. */
function viewPointerMove(e) {
  const at = S.replay && e.target?.id === 'view' && e.buttons === 0 && !overViewBox(e) && !pointInMap(e) ? { x: e.clientX, y: e.clientY } : null;
  if (at?.x === RP.viewPointer?.x && at?.y === RP.viewPointer?.y) return;
  RP.viewPointer = at;
  RP.dirty = true;
}
function viewPointerLeave() {
  if (!RP.viewPointer) return;
  RP.viewPointer = null;
  RP.dirty = true;
}

/** Drive round 157: the 3D view's cursor in a replay: grabbing while the map is dragged, else a pointer on a snap point (the
 *  map's or a track's), else the style sheet's. */
function viewCursor() {
  return RP.mapDrag ? 'grabbing' : RP.mapSnap || RP.trackSnap ? 'pointer' : '';
}

/** Drive round 157: the place on a wheel's track nearest to the page point `at` ({ x, y }, as clientX and clientY), within
 *  TRACK_SNAP_PX (trackPick), on the road the 3D view draws now (its scene's ground: none while Road is unticked) where the
 *  view puts it on the screen now (screenPoints). -> { side, x, y, record }, x and y in css px of the canvas, or null: no
 *  place, no run, no road, or no track within reach. */
function trackSnapAt(at) {
  const road = view?.scene?.ground;
  if (!at || !S.replay || !road?.records) return null;
  const r = view.canvas.getBoundingClientRect();
  return trackPick(road.lines.map(pts => view.screenPoints(pts)), road.records, road.wheels, at.x - r.left, at.y - r.top);
}

/** Drive round 157: drawn by the 3D view over its scene at the end of each draw (view.overlay), so in the same frame as the
 *  scene: the snap point on a track, worked out again from the pointer kept and the road drawn now, and in a replay the
 *  cursor and the dot there: a filled circle of 4 css px in --accent with a 1 px edge in --surface, as the map's. */
function drawTrackDot(ctx) {
  RP.trackSnap = trackSnapAt(RP.viewPointer);
  if (!S.replay) return;
  view.canvas.style.cursor = viewCursor();
  if (!RP.trackSnap) return;
  const css = getComputedStyle(view.canvas), col = name => css.getPropertyValue(name).trim();
  ctx.beginPath();
  ctx.arc(RP.trackSnap.x, RP.trackSnap.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = col('--accent');
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = col('--surface');
  ctx.stroke();
}

/** A right press on the map starts moving it: the 3D view under it starts no pan. A drag left over is replaced. The
 *  view's own contextmenu handler (the canvas under the map, which gets the event) keeps the browser's menu away. */
function mapDragDown(e) {
  const R = S.replay;
  if (e.button === 2 && R?.replay && pointInMap(e)) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    RP.mapDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: RP.mapPan };
    setMapDragCursor(true);
  }
}
/** A double-click on an empty place of the map (not on the line, the label or the ?) puts the car back in the
 *  middle, and what is under the map does not see it. Any other double-click is left alone. */
function mapDoubleClick(e) {
  const R = S.replay;
  if (R?.replay && pointInMap(e) && !RP.mapSnap) {
    RP.mapPan = { x: 0, y: 0 };
    RP.dirty = true;
    e.preventDefault();
    e.stopPropagation();
  }
}

/** The grabbing cursor while the map is dragged: on the stage, which holds the pointer capture (the browser draws
 *  the capturing element's cursor), and on the view under the map. Back to the style sheet's when it is over. */
function setMapDragCursor(on) {
  for (const el of [document.querySelector('.viewstage'), document.getElementById('view')]) if (el) el.style.cursor = on ? 'grabbing' : '';
}
/** The drag of the map is over (release, cancel, lost capture of its pointer). */
function endMapDrag(e) {
  if (!RP.mapDrag || (e && e.pointerId !== RP.mapDrag.id)) return;
  RP.mapDrag = null;
  setMapDragCursor(false);
  RP.dirty = true;
}

/** A left press on the map's snap point jumps there, and the 3D view starts no drag. Playing goes on, or
 *  stays paused. Any other press is the view's, as before. */
function mapPointerDown(e) {
  const R = S.replay;
  if (e.button !== 0 || !R?.replay || !RP.mapSnap || !pointInMap(e)) return;
  e.preventDefault();
  e.stopPropagation();
  R.time = Math.max(R.cols.t[0], Math.min(R.cols.t[R.cols.n - 1], RP.mapSnap.time));
  RP.dirty = true;
  updateReplayControls();
}

/** The speed chosen last, or the first speed. */
function replaySpeed() {
  const v = Number(localStorage.getItem(SPEED_KEY));
  return REPLAY_SPEEDS.includes(v) ? v : REPLAY_FIRST_SPEED;
}

/** What the replay is built for: the tyres, and per axle the ring, spring, toe and tyre pressure; task 4: and the front
 *  brake bias, which only the setup check reads (another setup that differs in it alone is checked again). */
function replayKey() {
  const v = S.current.values;
  return [S.compound, ...['Front', 'Rear'].flatMap(A => [`Suspensions.${A}.AdjusterRing`, `Suspensions.${A}.SpringStiffness`,
    `Wheels.${A}.Toe`, `Wheels.${A}.TyrePressure`, `Axles.${A}.ARBStiffness`].map(id => v[id])), v['Brakes.BrakesMain.FrontBias']].join(' ');
}

/**
 * The replay, its timeline marks, the wheels' states from them (for the ground lines) and the setup
 * check, for the setup on screen: all four built before any is set, so a failure leaves the run as
 * it was built for RP.built. Drive round 154: the marks also say where a wheel's bump stop is fully pressed in (each
 * axle's bumpFull, against the same travels as the bump marks) and where the body hits something (R.hits: the run's
 * own, worked out once per run), merged in time order; the states are those of the kinds the checkboxes under the
 * timeline show.
 */
function rebuildReplay() {
  // what replay.js needs: the car, its axles, the setup and the tyres on screen (given.js)
  const R = S.replay, given = replayGiven({ car: S.game, axles: S.axles, values: S.current.values, compound: S.compound });
  const replay = buildReplay(R.cols, given);
  const hits = R.hits ?? bodyHits(R.cols);
  // on a live axle a bump mark is where the axle reaches its stop, between its two wheels' travels (telemetry.js runMarks)
  const mk = runMarks(R.cols, replay.travel, S.axles, hits, { front: given.setup.front.rod, rear: given.setup.rear.rod });
  const check = checkSetup(R.cols, given);
  const states = wheelStates(R.cols, mk, shownMarkKinds());
  R.replay = replay;
  R.marks = mk;
  R.check = check;
  R.states = states;
  R.hits = hits;
  RP.built = RP.pending = replayKey();
  RP.dirty = true;
  // round 99: the suspension chart's travels are this replay's: its state is made again (the whole run counted
  // again, the part played cleared) when the next moment is drawn
  RP.susp = null;
}

/** The ? of the map and of the charts: opens or closes its panel, apart from the other help boxes. */
function toggleBoxHelp(buttonId, panelId) {
  const panel = document.getElementById(panelId);
  panel.hidden = !panel.hidden;
  document.getElementById(buttonId).setAttribute('aria-expanded', String(!panel.hidden));
  fitHelps(); // opened: held inside the view
}
/** All of those panels shut (a run closed or loaded). */
function closeBoxHelps() {
  for (const [button, panel] of [['gg-helpbtn', 'gg-help'], ['slide-helpbtn', 'slide-help'], ['map-helpbtn', 'map-help'], ['susp-helpbtn', 'susp-help']]) {
    const p = document.getElementById(panel), b = document.getElementById(button);
    if (p) p.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
  }
}

/** A run onto the page: { cols, run: { track, started }, setup: a run file's setup or null }. Starts paused, at its
 *  start. `choose`: a run file just opened, whose setup is put on screen (selectRunSetup) before the run is built.
 *  `kept`: the run this tab kept, shown again after a reload (the setup check's box is not scrolled to). */
function useReplay({ cols, run, setup = null }, { choose = false, kept = false, file = null } = {}) {
  cols = readyColumns(cols); // the one place a run's columns are made ready for the page (telemetry.js), before anything reads them
  hideChartTip(); // drive round 163: the tooltips and the help box of the panel do not outlive the run they were shown for
  DF.error = '';
  DF.saveError = '';
  DF.saved = '';
  DF.loading = 0;
  CLICKS.length = 0; // a note of the run before is not for this one
  PRESSES.length = 0;
  RP.viewPointer = null; // drive round 157: the pointer over the view and the snap point on a track, from before
  RP.trackSnap = null;
  S.replay = { cols, run, setup, replay: null, marks: [], hits: null, check: null, states: null, time: cols.t[0] ?? 0, playing: false, dir: 1, speed: replaySpeed() };
  // task 42: the name of the file the run came from (null: recorded, a demo, kept without one; runFileLine), never a path
  S.replay.file = fileNameOnly(file);
  S.replay.lengthM = runLengthM(cols); // the length shown in the player's row, once per run
  S.replay.distances = runDistances(cols); // task 48: the path driven to each record, for a press on a mark (seekTo), once per run
  S.replay.stage = { times: stageTimes(cols), result: stageResult(cols) }; // the game's stage clock (null: the run has none), once per run
  S.errors = {}; // the setup is locked now: a field's unfinished text is dropped, and the field shows the setup's value
  RL.state = 'closed';
  RL.progress = null;
  RP.trace = null;
  RP.peaks = null;
  RP.map = null;
  RP.gg = null;
  showGGAuto(); // drive round 147: the scale set by hand ends with the run before
  RP.slide = null;
  RP.susp = null;
  RP.weight = null; // round 100: another run, another trail
  fillSlideList(cols); // the list of the slides, once per run
  RP.zoom = null;
  RP.failed = null;
  RP.help = false;
  RP.mapPan = { x: 0, y: 0 };
  RP.mapRadius = mapZoom(RP.mapRadius, 0, 0, mapReach(cols)); // a kept radius larger than this run allows becomes its largest
  RP.mapDrag = null;
  RP.reveal = !kept; // a run just opened: the setup check's box is scrolled to once, when it warns (showSetupAlert)
  setMapDragCursor(false);
  closeBoxHelps();
  showHelp(false); // another run: the 3D view's help closes too, its stored choice stays
  if (choose) selectRunSetup(); // first: the run is built once, for the setup it is drawn with
  compute();
  if (S.measures) rebuildReplay();
  renderAll();
}

/** The tab's Web Lock `name`, held until the tab goes away -> true when this tab got it, false when another tab holds it. */
function holdLock(name) {
  return new Promise((resolve, reject) => {
    navigator.locks.request(name, { ifAvailable: true }, lock => {
      resolve(Boolean(lock));
      return lock ? new Promise(() => {}) : null; // never settles: held for as long as the page is open
    }).catch(reject);
  });
}

/** Drive round 146 fix 1: the tab's Web Lock `name`, waited for at most `ms`, then held until the tab goes away like
 *  holdLock's -> true when it came in time, false when not (the request ended by its signal is no error, and no longer
 *  waits). A signal and ifAvailable cannot be given together. */
function waitLock(name, ms) {
  let signal, timer;
  if (typeof AbortSignal.timeout === 'function') signal = AbortSignal.timeout(ms);
  else {
    const c = new AbortController();
    timer = setTimeout(() => c.abort(), ms);
    signal = c.signal;
  }
  return new Promise((resolve, reject) => {
    navigator.locks.request(name, { signal }, () => {
      clearTimeout(timer);
      resolve(true);
      return new Promise(() => {}); // never settles: held for as long as the page is open
    }).catch(e => (signal.aborted ? resolve(false) : reject(e)));
  });
}

/** A left run removed while this tab holds its tab's lock, so that a tab starting at the same moment cannot take it
 *  meanwhile; one whose lock another tab holds stays. The one key of before has no lock. */
function removeLeft(key) {
  const id = store.tabId(key);
  if (id === null) return store.remove(key);
  return navigator.locks.request(TAB_LOCK + id, { ifAvailable: true }, lock => (lock ? store.remove(key) : null));
}

/** The run kept under `from` copied under `to` -> false when it could not be. */
async function copyKept(from, to) {
  try {
    const d = await store.get(from);
    if (d) await store.put(to, d);
    return true;
  } catch {
    return false;
  }
}

/**
 * Drive round 146: the key this tab keeps its run under, settled at boot (store.js claimRun decides): the tab's own id
 * after a reload; a new id with a copy of the run when another open tab holds the id ("Duplicate tab" copies
 * sessionStorage; first it waits OWN_LOCK_WAIT_MS for its lock, which after a reload the page before may still hold);
 * for a tab that starts without an id, the id of the newest run of this car left by a tab that is gone, else a new one,
 * and the runs left behind more than store.LEFT_RUN_DAYS days ago removed (the others stay: their tab may only be
 * asleep). -> 'replay:' + the id; store.REPLAY_KEY, as before this round, without Web Locks or where sessionStorage or
 * the lock fails. Never throws.
 */
async function claimTab(carModel) {
  try {
    const locks = navigator.locks;
    if (typeof locks?.request !== 'function' || typeof locks?.query !== 'function') return store.REPLAY_KEY;
    const was = sessionStorage.getItem(TAB_ID_KEY);
    let held = ((await locks.query()).held ?? []).map(l => l.name)
      .filter(n => typeof n === 'string' && n.startsWith(TAB_LOCK)).map(n => n.slice(TAB_LOCK.length));
    // fix round 1: its own id's lock held: the page before a reload may not have let go yet; it comes in time: no copy
    const own = was !== null && held.includes(was) && (await waitLock(TAB_LOCK + was, OWN_LOCK_WAIT_MS));
    if (own) held = held.filter(h => h !== was);
    const kept = [];
    if (was === null) { // only a tab that starts without an id looks at the runs left behind: read those, not an open tab's
      for (const key of await store.keys()) {
        const id = store.tabId(key);
        if (key !== store.REPLAY_KEY && (id === null || held.includes(id))) continue;
        let d;
        try { d = await store.get(key); } catch { continue; } // fix round 1: could not be read: neither taken nor removed
        kept.push({ key, carModel: d?.carModel, keptAt: d?.keptAt });
      }
    }
    const plan = store.claimRun({ kept, held, carModel, id: was, now: Date.now() });
    let id = plan.take, copy = plan.copy;
    if (id === null || !(own || (await holdLock(TAB_LOCK + id)))) {
      if (id !== null) copy = null; // taken by a tab that started at the same moment: this one starts without a run
      id = crypto.randomUUID();
      if (!(await holdLock(TAB_LOCK + id))) return store.REPLAY_KEY;
    }
    sessionStorage.setItem(TAB_ID_KEY, id);
    const key = store.tabKey(id);
    const copied = copy ? await copyKept(copy, key) : true;
    // the old key goes only once its run is under this tab's key
    for (const k of plan.remove) if (copied || k !== copy) await removeLeft(k).catch(() => {});
    return key;
  } catch {
    return store.REPLAY_KEY;
  }
}

/** Keep the run in the browser, under this tab's key: its columns, car, stage, start, the setup its file held (null: none),
 *  the name of the file it came from (task 42: the name only, never a path; null: none) and when it was kept (keptAt, drive
 *  round 146). */
function keepReplay() {
  const R = S.replay;
  const value = { version: REPLAY_KEPT_VERSION, carModel: S.game.replay.carModel, track: R.run.track, started: R.run.started.getTime(), cols: sentColumns(R.cols),
    setup: R.setup, app: R.run.app, file: fileNameOnly(R.file), keptAt: Date.now() };
  tabRunKey.then(key => store.put(key, value))
    .catch(e => console.warn('The run could not be kept in the browser:', e));
}

/** The run kept for this tab goes (Close, and a run that cannot be shown); another tab's stays. */
function forgetKeptReplay() {
  tabRunKey.then(key => store.remove(key)).catch(() => {});
}

/** The run kept from an earlier visit, on the page of the car it was driven with only. */
async function restoreReplay() {
  if (!S.game?.replay) return;
  const run = ++replayRun;
  abortDemo(); // a demo still being fetched is not wanted now
  const key = await tabRunKey; // drive round 146: this tab's
  const kept = await store.get(key).catch(() => null);
  if (run !== replayRun || !kept) return;
  // kept by an earlier version of the page, or with no records: dropped, not shown
  if (kept?.version !== REPLAY_KEPT_VERSION || !kept?.cols?.n) {
    store.remove(key).catch(() => {});
    return;
  }
  if (kept?.carModel !== S.game.replay.carModel) return;
  try {
    // its setup comes back too (a run kept before setups were saved has none); the setup on screen stays
    useReplay({ cols: kept.cols, run: { track: kept.track, started: new Date(kept.started), app: appVersionText(kept.app) }, setup: readRunSetup(kept.setup) }, { kept: true, file: kept.file });
  } catch (e) {
    console.warn('The kept run could not be shown:', e);
    S.replay = null;
    store.remove(key).catch(() => {});
    renderAll();
  }
}

/** Close: the run is forgotten, here and in the browser, and press and lift is back. */
function closeReplay() {
  replayRun++;
  abortDemo();
  DF.error = '';
  DF.saveError = '';
  DF.saved = '';
  DF.loading = 0;
  stopStepRepeat();
  RP.on = false;
  cancelAnimationFrame(RP.frame);
  RP.trace = null; // it holds the run's columns
  RP.peaks = null;
  RP.tlDrag = null;
  RP.map = null;
  RP.mapPointer = null;
  RP.mapSnap = null;
  RP.viewPointer = null; // drive round 157
  RP.trackSnap = null;
  RP.mapPan = { x: 0, y: 0 };
  RP.mapDrag = null;
  setMapDragCursor(false);
  const viewCanvas = document.getElementById('view');
  if (viewCanvas) viewCanvas.style.cursor = '';
  RP.gg = null;
  showGGAuto(); // drive round 147: and its scale set by hand
  RP.slide = null;
  RP.susp = null;
  RP.weight = null; // round 100
  hideChartTip(); // round 101
  carTipPlace = null; // round 105
  RP.zoom = null;
  RP.failed = null;
  RP.help = false;
  closeBoxHelps();
  CLICKS.length = 0;
  PRESSES.length = 0;
  S.replay = null;
  RL.state = 'closed';
  RL.progress = null;
  forgetKeptReplay();
  SIM.dirty = true; // press and lift draws the car at once
  // the setup is no longer locked: the Gearing tab's gearing, not applied while the run was loaded, is read and
  // applied as at the page's start (boot), so the two tabs agree again; on the setup the browser keeps, when another
  // browser tab picked another one meanwhile (followKept)
  const rec = readSharedGearing(slug);
  if (!followKept(rec)) {
    applyGearing(rec);
    if (!standIn) { rememberCurrent(); shareGearing(); }
  }
  renderAll();
}

/** The list of runs: the app's index, then an overview of each stretch, cut into runs. */
async function openReplayList() {
  if (!(COMPANION && S.comp.state === 'connected') || !S.game?.replay) return;
  const run = ++listRun;
  if (demoAbort) { // a demo still being fetched is not wanted now: its line goes with it
    abortDemo();
    replayRun++;
    DF.loading = 0;
    DF.progress = null;
  }
  DF.error = '';
  RL.state = 'loading';
  renderReplayBar();
  try {
    const index = await companion.telemetryIndex();
    // records of another size than this page reads: an app this page is too old or too new for
    if (index.recordBytes !== undefined && index.recordBytes !== RECORD_BYTES) {
      if (run !== listRun) return;
      RL.state = 'old';
      renderReplayBar();
      return;
    }
    const clockNow = Date.now();
    // the bytes of the game's graphics page after each record (the app after 0.2.1 names them); drive round 148 part D: the overviews
    // are asked with them too and read at that size, so runs can give each run its stage time (none from an older app)
    const graphicsBytes = Number.isInteger(index.graphicsBytes) && index.graphicsBytes >= 42 ? index.graphicsBytes : 0;
    const stretches = [];
    let plain = false; // round 148 fix 1: an overview came without the graphics bytes
    for (const s of index.stretches) {
      try {
        const bytes = await companion.telemetryRecords({ stretch: s.id, every: 100,
          ...(graphicsBytes ? { graphics: true } : {}), keepSeconds: index.keepSeconds });
        let overview;
        try {
          overview = columns(bytes, graphicsBytes);
        } catch (e) {
          // not whole records with the graphics bytes: an app that leaves `graphics` out sends plain records, read as they are (an
          // answer of neither size still fails); the list never fails over the stage clock, its runs just have no stage time
          if (!graphicsBytes || !(e instanceof RangeError)) throw e;
          overview = columns(bytes);
          plain = true;
        }
        stretches.push({ ...s, overview });
      } catch (e) {
        if (e.code !== 'no-stretch') throw e; // gone since the index: not listed
      }
    }
    if (plain) for (const s of stretches) delete s.overview.stageMs; // no run gets a stage time from part of its stretches
    if (run !== listRun) return;
    RL.runs = runs(stretches, index.recording, index.now, clockNow);
    RL.stretches = index.stretches;
    RL.graphicsBytes = graphicsBytes; // kept for loadRun
    RL.keepSeconds = index.keepSeconds;
    RL.state = 'ready';
  } catch (e) {
    if (run !== listRun) return;
    if (e.code === 'unreachable') {
      RL.state = 'closed';
      await loseCompanion();
      renderAll();
      return;
    }
    RL.state = e.code === 'no-telemetry' ? 'old' : 'failed';
    if (RL.state === 'failed') console.warn('The runs could not be listed:', e);
  }
  renderReplayBar();
}

/** The list open or closed (not while a run loads). */
function toggleReplayList() {
  if (RL.progress !== null) return;
  DF.error = ''; // the list opens or closes: the file's line goes
  if (RL.state === 'closed') { openReplayList(); return; }
  listRun++;
  RL.state = 'closed';
  renderReplayBar();
}

/**
 * Load a run of the list: every record of each of its parts, turned into columns part by part
 * (the packet numbers jump over a pause, so never in one piece), then joined. A run still being
 * driven is loaded up to now. The bytes go as soon as their columns are made.
 */
async function loadRun(d) {
  if (!(COMPANION && S.comp.state === 'connected') || !S.game?.replay) return;
  if (d.carModel !== S.game.replay.carModel) return;
  const run = ++replayRun;
  abortDemo(); // a demo still being fetched is not wanted now
  listRun++; // a list still being made is not wanted now
  const graphicsBytes = RL.graphicsBytes || 0; // the app's extra bytes per record (0: it has none, the records are as before)
  // the bytes expected, part by part: its share of its stretch's records, until the app says
  const expect = d.parts.map(p => {
    const s = RL.stretches.find(x => x.id === p.stretch);
    const share = s && s.lastTime > s.firstTime ? Math.min(1, (p.to - p.from) / (s.lastTime - s.firstTime)) : 1;
    return (s?.records ?? 0) * share * (RECORD_BYTES + graphicsBytes);
  });
  let done = 0;
  const progress = (k, got, total) => {
    if (run !== replayRun) return;
    if (total) expect[k] = total;
    RL.progress = Math.min(1, (done + got) / Math.max(1, expect.reduce((a, b) => a + b, 0)));
    const line = document.getElementById('replayprogress');
    if (line) line.textContent = progressText();
  };
  RL.progress = 0;
  renderReplayBar();
  try {
    const pieces = [];
    for (const [k, p] of d.parts.entries()) {
      const last = k === d.parts.length - 1;
      const bytes = await companion.telemetryRecords({ stretch: p.stretch, from: p.from, to: d.live && last ? undefined : p.to,
        every: 1, ...(graphicsBytes ? { graphics: true } : {}), keepSeconds: RL.keepSeconds, onProgress: (got, total) => progress(k, got, total) });
      if (run !== replayRun) return;
      done += bytes.byteLength;
      expect[k] = bytes.byteLength;
      pieces.push(columns(bytes, graphicsBytes));
    }
    const cols = join(pieces);
    if (!cols.n) { // no records after all: as a run that is gone, the list again
      RL.progress = null;
      openReplayList();
      return;
    }
    // the version of the app that holds these records: asked now, not the one remembered from the connect (the app may
    // have been replaced since); when it cannot be asked the run has none, and is shown all the same
    let app = null;
    try {
      await companion.status();
      app = companion.version();
    } catch { /* no version is better than a remembered one */ }
    if (run !== replayRun) return;
    useReplay({ cols, run: { track: d.track, started: d.started, app } });
    keepReplay();
    trackEvent('setups-replay-load');
  } catch (e) {
    if (run !== replayRun) return;
    RL.progress = null;
    if (e.code === 'unreachable') {
      RL.state = 'closed';
      await loseCompanion();
      renderAll();
      return;
    }
    // gone from the app since the list was made: the list again, as it is now
    if (e.code === 'no-stretch') { openReplayList(); return; }
    RL.state = e.code === 'no-telemetry' ? 'old' : 'failed';
    if (RL.state === 'failed') console.warn('The run could not be loaded:', e);
    renderReplayBar();
  }
}

// What the page says about a run file, nothing more: loading holds the replayRun of a file being read (so a later
// load, restore or Close ends it), progress the share of a demo run, or of a file from the app's runs folder, fetched so far (0 to 1; null for a file read from disk), error the line under the open button (no run open) or under the timeline (a run open), saveError the line under the timeline (saveNeedsApp: followed by the Get the app link), saved the name the app saved the run as (the line under the timeline).
const DF = { loading: 0, error: '', saveError: '', saveNeedsApp: false, saved: '', progress: null };

/** Open a run file. With the companion app connected and keeping runs: a small dialog in the save dialog's pattern
 *  lists the files in its runs folder, newest first as the app sends them, each with its date and time; a click on
 *  one closes the dialog and reads that file from the app. Closing it opens nothing and changes nothing. Without such
 *  an app: the ordinary file picker. Either way the bytes then take the same path (openRunBytes). The folder and the
 *  files' names hold the Windows user name and setups' names: shown in the dialog, never logged or counted. */
async function openRunFile() {
  if (!S.game?.replay) return;
  const dir = COMPANION && S.comp.state === 'connected' ? companion.runsDir() : null;
  if (!dir) {
    const [file] = await pickFiles(RUN_FILE_EXT, false);
    if (!file) return;
    await openRunBytes(() => file.arrayBuffer(), file.name);
    return;
  }
  const status = h('p', { class: 'hint', role: 'status' }, tr('Loading…'));
  const box = h('div', {}, status);
  // the heading holds the focus (not Close, the last control): Tab goes on to the first file, and Enter there does nothing
  const title = h('h2', { id: 'runfilesdlg-title', tabindex: '-1' }, tr('Run files'));
  // the folder of the last status until the list comes: then the one the app listed (it may have been changed in the app)
  const folder = h('p', { class: 'rundir' }, tr('Folder: {0}', dir));
  const dlg = h('dialog', { class: 'savedlg runfiles', 'aria-labelledby': 'runfilesdlg-title' },
    title,
    folder,
    box,
    h('div', { class: 'dlgbtns' }, h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, tr('Close'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  title.focus();
  let listed, files;
  try {
    ({ dir: listed, files } = await companion.listRuns());
  } catch (e) {
    console.warn('The run files could not be listed:', e?.code ?? e?.name); // never the error: its reason can hold the folder's path
    if (e?.code === 'unreachable') { // as everywhere on the page: it closes this dialog, the status line says the app stopped
      await loseCompanion();
      renderAll();
      return;
    }
    if (dlg.open) box.replaceChildren(h('p', { class: 'savemsg bad', role: 'status' },
      sentences(tr('The companion app could not list the run files.'), tr('Try again, or restart the app.'))));
    return;
  }
  if (!dlg.open) return; // closed while the app answered
  if (listed) folder.replaceChildren(tr('Folder: {0}', listed));
  if (!files.length) {
    box.replaceChildren(h('p', { class: 'hint', role: 'status' }, tr('No runs in this folder yet.')));
    return;
  }
  // the date and time as the status line shows the save file's
  const when = iso => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : ` · ${d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  };
  const buttons = files.map(f => h('button', { type: 'button', onclick: () => {
    dlg.close();
    openRunBytes(onProgress => companion.readRun(f.name, { onProgress }), f.name);
  } }, h('span', { class: 't' }, f.name.toLowerCase().endsWith(RUN_FILE_EXT) ? f.name.slice(0, -RUN_FILE_EXT.length) : f.name),
  h('span', { class: 's' }, when(f.modified))));
  // the focus stays where it is (on the heading, or where the player moved it): Enter as the list arrives must not open a run
  box.replaceChildren(h('ul', { class: 'replaylist' }, ...buttons.map(b => h('li', {}, b))));
}

/** Put a run file's bytes on the page, the same for a picked file and one from the app's runs folder. read(onProgress)
 *  gives a promise of the bytes; onProgress(received, total) is called while they arrive, where the source can say so,
 *  and shows the share on the line. `file`: the file's name, shown with the run (runFileLine). A newer load, a restore or
 *  Close makes this one stale (replayRun): it then applies nothing and says nothing. */
async function openRunBytes(read, file = null) {
  const run = ++replayRun;
  abortDemo(); // a demo still being fetched is not wanted now (a cancelled picker or a closed dialog leaves it)
  listRun++; // a list still being made is not wanted now
  // what the file drops from the bar (a run being loaded from the app, with its line, or a list still being made) is
  // drawn by the whole bar; a list that is open stays as it is, so it needs nothing
  const dropped = RL.progress !== null || RL.state === 'loading';
  RL.progress = null;
  if (RL.state === 'loading') RL.state = 'closed';
  DF.error = '';
  DF.loading = run;
  DF.progress = null;
  showFileLine(dropped);
  // only the line's text changes as the bytes arrive, when the source says how many there are
  const onProgress = (received, total) => {
    if (run !== replayRun || !(total > 0)) return;
    DF.progress = Math.min(1, received / total);
    const line = document.getElementById('replayfileline');
    if (line) line.textContent = fileProgressText();
  };
  let taken = false; // set right before the run is put on the page: after it, a failure drops the new run
  try {
    const decoded = decodeRun(await read(onProgress));
    if (run !== replayRun) return;
    DF.loading = 0;
    DF.progress = null;
    if (decoded.carModel !== S.game.replay.carModel) {
      DF.error = tr('This run was recorded with another car: {0}.', decoded.carModel);
      showFileLine();
      return;
    }
    taken = true;
    useReplay({ cols: decoded.cols, run: { track: decoded.track, started: decoded.started, app: decoded.app }, setup: decoded.setup }, { choose: true, file });
    keepReplay();
    trackEvent('setups-replay-open-file');
  } catch (e) {
    if (run !== replayRun) return;
    DF.loading = 0;
    DF.progress = null;
    // the app's failures by their code only: the reason it gives can hold the file's path, so its name
    if (e instanceof CompanionError) {
      if (e.code !== 'no-file') console.warn('The companion app could not hand over the run file:', e.code);
    } else if (!(e instanceof RunFileError)) console.warn('The run file could not be read:', e);
    // as everywhere on the page: the status line says the app stopped, and no line of its own is left here
    if (e instanceof CompanionError && e.code === 'unreachable') {
      await loseCompanion();
      renderAll();
      return;
    }
    // an app that could not hand the file over is the app's failure, not the file's
    DF.error = e instanceof CompanionError
      ? (e.code === 'no-file' ? tr('That file is no longer in the folder.')
        : sentences(tr('The companion app could not hand over the file.'), tr('Try again, or restart the app.')))
      : e instanceof RunFileError && e.code === 'newer'
        ? sentences(tr('This file was saved by a newer version of this page.'), tr('Reload the page, then open the file again.'))
        : tr('This file is not a saved run.');
    if (taken) { // a run that cannot be shown: nothing of it stays
      S.replay = null;
      forgetKeptReplay();
      renderAll();
    } else showFileLine(); // a file that was refused: a run that is open stays as it was
  }
}

/** Open a demo run of the site: fetched when its link is clicked (never before), then the same as a picked file. Only with no
 *  run open (the links are not shown with one). A newer load, of a file, a list or another demo, wins: this one applies nothing. */
async function openDemoRun(d) {
  if (!S.game?.replay || S.replay) return;
  trackEvent('setups-demo-click');
  const run = ++replayRun;
  listRun++; // a list still being made is not wanted now
  RL.progress = null;
  if (RL.state === 'loading') RL.state = 'closed';
  abortDemo();
  const abort = demoAbort = new AbortController();
  DF.error = '';
  DF.loading = run;
  DF.progress = 0;
  renderReplayBar();
  // only the line's text changes as the bytes arrive: the bar is not drawn again for each part
  const onProgress = share => {
    if (run !== replayRun) return;
    DF.progress = share;
    const line = document.getElementById('replayfileline');
    if (line) line.textContent = fileProgressText();
  };
  let taken = false; // set right before the run is put on the page: after it, a failure drops the new run
  try {
    const bytes = await fetchDemo(d, { fetch, base: SITE, onProgress, signal: abort.signal });
    if (run !== replayRun) return;
    const decoded = decodeRun(bytes);
    if (decoded.carModel !== S.game.replay.carModel) throw new RunFileError('other-car');
    DF.loading = 0;
    DF.progress = null;
    taken = true;
    useReplay({ cols: decoded.cols, run: { track: decoded.track, started: decoded.started, app: decoded.app }, setup: decoded.setup }, { choose: true });
    keepReplay();
    trackEvent('setups-demo-open');
    trackEvent('setups-demo-open-' + d.id);
  } catch (e) {
    if (run !== replayRun) return;
    DF.loading = 0;
    DF.progress = null;
    trackEvent('setups-demo-error');
    console.warn('The demo run could not be loaded:', e);
    DF.error = tr('The demo run could not be loaded.');
    if (taken) { // a run that cannot be shown: nothing of it stays
      S.replay = null;
      forgetKeptReplay();
      renderAll();
    } else renderReplayBar();
  } finally {
    if (demoAbort === abort) demoAbort = null;
  }
}

/** The line about a run file being read or refused: with a run open, only the lines under its timeline are drawn
 *  again (the run goes on playing, the zoom and the focus stay); with none, or when `whole` (the list or a run
 *  from the app was dropped, whose lines only the bar draws), the whole bar. */
function showFileLine(whole = false) {
  if (S.replay && !whole) showSaveError();
  else renderReplayBar();
}

/** Save the loaded run into the companion app's runs folder: a small dialog in the save dialog's pattern, where
 *  the player can change the file's name (.acrdrive is added), then the app writes it. The app never overwrites: the
 *  name it answers is the one written, and the line under the timeline says it. A name the app refuses keeps the
 *  dialog open with its line; any other failure closes it and says so under the timeline. The run is the one loaded
 *  when the button was pressed, and the file holds the setup and tyres on screen then (with their unsaved changes),
 *  its name in the file's name; not when the check says it is most likely not the setup driven, unless only the brake
 *  bias differs. Without the app
 *  connected, or an app that keeps no runs, no dialog: the line says what is needed. The folder holds the Windows
 *  user name: it is shown in the dialog, never logged or counted. */
function saveRun() {
  const R = S.replay;
  if (!R) return;
  const setup = R.check?.state === 'off' ? null
    : { name: S.current.name, surface: S.current.surface ?? '', values: { ...S.current.values }, compound: S.compound };
  const run = { cols: R.cols, carModel: S.game.replay.carModel, track: R.run.track, started: R.run.started, setup, setupName: setup?.name, app: R.run.app };
  run.stageMs = R.stage?.result ?? null; // the final stage time goes into the file's name (the column goes with cols)
  DF.saveError = '';
  DF.saved = '';
  const dir = COMPANION && S.comp.state === 'connected' ? companion.runsDir() : null;
  DF.saveNeedsApp = !dir; // the line gets the companion line's Get the app link
  if (!dir) DF.saveError = tr('Saving a run needs the ACR Setup Studio Companion app, version 0.6.0 or newer.');
  showSaveError();
  if (!dir) return;
  const name = h('input', { type: 'text', id: 'rundlg-name', autocomplete: 'off', value: runFileName(run).slice(0, -RUN_FILE_EXT.length) });
  const err = h('p', { class: 'savemsg', role: 'status' });
  const submit = h('button', { type: 'submit', class: 'act' }, tr('Save'));
  const dlg = h('dialog', { class: 'savedlg', 'aria-labelledby': 'rundlg-title' },
    h('form', { onsubmit: async e => {
      e.preventDefault();
      if (submit.disabled) return; // a save is under way: a second press must not write the run twice
      const typed = name.value.trim();
      if (!typed) return say(err, tr('This name cannot be used as a file name.'), true);
      submit.disabled = true;
      try {
        const done = await companion.writeRun(typed + RUN_FILE_EXT, encodeRun(run));
        dlg.close();
        if (S.replay !== R) return; // closed or replaced meanwhile: nothing to say on this page
        DF.saved = done.name;
        // task 42: the run's file is now the one written, under the name the app answered (none: not known, no line); kept with the run
        R.file = fileNameOnly(done.name);
        R.copiedAt = null;
        keepReplay();
        showRunFile();
        showSaveError();
      } catch (e) {
        if (e?.code === 'bad-name') return say(err, tr('This name cannot be used as a file name.'), true);
        dlg.close();
        // the code only: the app's reason (and the message made with it) can hold the folder and the file's name
        console.warn('The run could not be saved:', e?.code ?? e?.name);
        // the app no longer answering, as everywhere on the page: the status line says it stopped, the page is drawn again
        const lost = e?.code === 'unreachable';
        if (lost) await loseCompanion();
        if (S.replay === R) DF.saveError = e?.reason ? tr('The run could not be saved: {0}', e.reason) : tr('The run could not be saved.');
        if (lost) renderAll();
        else if (S.replay === R) showSaveError();
      } finally {
        submit.disabled = false;
      }
    } },
    h('h2', { id: 'rundlg-title' }, tr('Save this run')),
    h('label', { class: 'runlabel' }, h('span', {}, tr('File name')), h('span', { class: 'runname' }, name, h('span', {}, RUN_FILE_EXT))),
    h('p', { class: 'rundir' }, tr('Folder: {0}', dir)),
    err,
    h('div', { class: 'dlgbtns' },
      h('button', { type: 'button', class: 'linkbtn', onclick: () => dlg.close() }, tr('Cancel')),
      submit)));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  name.focus(); // the cursor at the end of the name, nothing selected
  name.setSelectionRange(name.value.length, name.value.length);
}

/** The lines under the timeline, again (they hold the line about a save that failed, and about a file being read or refused). */
function showSaveError() {
  const lines = document.getElementById('replaylines');
  if (lines && S.replay) lines.replaceChildren(...replayLines().filter(Boolean));
}

const fileProgressText = () => tr('Loading… {0}%', Math.floor(100 * DF.progress));
const progressText = () => tr('Loading… {0}%', Math.floor(100 * (RL.progress ?? 0)));

// (drive round 148 part D: clockText, m:ss.mmm, lives in telemetry.js, shared with the list of runs' line)
/** The stage clock of the player's row at record `index`: { now: 'm:ss.mmm' (the stage time there), result: ' / m:ss.mmm' (the
 *  final time) or '' (the run does not hold the finish) }; null when the run has no stage times or not at that record. */
function stageClockText(stage, index) {
  const at = stage?.times?.[index];
  if (!(at >= 0)) return null; // undefined and NaN too
  return { now: clockText(at), result: stage.result == null ? '' : ` / ${clockText(stage.result / 1000)}` };
}

/** Fill the player's stage clock (the span #replayclock) for the record shown now (the one the gear, speed and revs box
 *  reads): 'Stage 1:02.345 / 2:40.127'. Without a stage time there it is empty and hidden. Its three parts are made once
 *  and only their text changes. */
function showStageClock(el, R) {
  if (!el) return;
  const mo = R.stage?.times ? R.replay?.at(R.time) : null;
  const text = mo ? stageClockText(R.stage, mo.index) : null;
  if (!text) {
    if (!el.hidden || el.firstChild) { el.hidden = true; el.replaceChildren(); }
    return;
  }
  if (el.hidden || !el.firstChild) {
    el.replaceChildren(h('span', { class: 'replayclock-word' }, `${tr('Stage')} `), h('span', { class: 'replayclock-now' }), h('span', { class: 'replayclock-result' }));
    el.hidden = false;
  }
  const [, now, result] = el.children;
  if (now.textContent !== text.now) now.textContent = text.now;
  if (result.textContent !== text.result) result.textContent = text.result;
}

/** m:ss */
function lengthText(s) {
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

/** The setup check's warning: what the check found, what follows from it and what to do; shown only in the alert box
 *  over the replay's picture (showSetupAlert). Always shown whole: it wraps (app.css).
 *  Task 4: with only the brake bias off (checkSetup's bias), the first sentence alone: the bias does not change the
 *  replay, so it may well be exact. */
function checkText(c) {
  // said only when it does not fit (the springs off at standstill, or held at an end too often; or the brake bias);
  // a setup that fits, or a run with nothing to check it against, says nothing
  const first = tr('This is most likely not the setup you drove.');
  if (c?.state === 'off') return sentences(first, tr('The replay may not be exact.'), tr('Select the setup you drove in the list on the left.'));
  return c?.bias === 'off' ? first : '';
}

/** The setup check's warning (checkText) in its alert box over the replay's picture, or the box hidden without
 *  one. Its words are set only when they change: the box is a role="alert", so a screen reader says them once when they
 *  appear, and the picture under it moves only then, never while the replay plays. */
function showSetupAlert() {
  const box = document.getElementById('setupalert');
  if (!box) return;
  const text = S.replay ? checkText(S.replay.check) : '';
  // shown before its words go in, and emptied before it hides: a live region is read when its words change while shown
  if (text && box.hidden) box.hidden = false;
  if (box.textContent !== text) box.textContent = text;
  if (!text && !box.hidden) box.hidden = true;
  // a run just opened (from a file or the list of runs, not a reload) gets its check once: with a warning and the box
  // not all inside the window (the controls that open a run are far below it), the box is scrolled to the window's top,
  // once; never for a setup chosen or edited later, nor while playing
  if (RP.reveal && S.replay?.check) {
    RP.reveal = false;
    if (text && !S.replay.playing && alertOutOfSight(box.getBoundingClientRect(), window.innerHeight)) {
      box.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  }
}

/** Is the box (its rect from getBoundingClientRect) not all inside a window `height` px high. */
function alertOutOfSight(rect, height) {
  return rect.top < 0 || rect.bottom > height;
}

/** Task 4: the springs say another setup was driven (checkSetup's state): what the replay draws from the setup is greyed
 *  (the panel of values, the suspension chart). The brake bias alone greys nothing. */
function setupOff(c) {
  return c?.state === 'off';
}

/** The two lines under the timeline: what the run is drawn with and the check; an edited setup. */
function replayLines() {
  const R = S.replay;
  const label = S.data.compounds.find(c => c.id === S.compound)?.label;
  const tyres = label ? gameText('compound', label) : S.compound;
  const edited = changed(P(), S.current.values, S.current.base).size > 0;
  // with the warning, which says what to select, the older instruction is left out: it is never said twice (task 4: the
  // warning of the brake bias alone does not say it, so the instruction stays). The warning itself is in the
  // alert box over the replay's picture (showSetupAlert), not repeated here
  const drawnWith = tr('Drawn with the setup and tyres selected here: "{0}", {1}.', shownName(S.current), tyres);
  const drawn = setupOff(R.check) ? drawnWith : sentences(drawnWith, tr('Select what you drove in this run.'));
  return [
    h('p', { class: 'replayline' }, drawn),
    edited && h('p', { class: 'replayline need' },
      tr('This is the recorded motion drawn with your edited setup, not a prediction of how the car would drive.')),
    DF.saveError && h('p', { class: 'replayline bad' }, DF.saveError,
      ...(DF.saveNeedsApp ? [...(isWide(DF.saveError.slice(-1)) ? [] : [' ']), getAppLink()] : [])),
    DF.saved && h('p', { class: 'replayline hint', role: 'status' }, tr('Saved as {0}.', DF.saved)),
    // a run file being read, or why it was not opened, while a run is open
    DF.loading && DF.loading === replayRun && h('p', { class: 'replayline hint', id: 'replayfileline', role: 'status' },
      typeof DF.progress === 'number' ? fileProgressText() : tr('Loading…')),
    DF.error && h('p', { class: 'replayline bad' }, DF.error),
  ];
}

// The pages that replay each carModel (setups-data/replay-cars.json), for the line of another car's run. Asked once,
// the first time the list holds such a run; until it arrives, or if it cannot be fetched, the line says the replay is
// not available. No error text and no retry.
const RC = { index: undefined, asked: false };
function askReplayCars() {
  if (RC.asked) return;
  RC.asked = true;
  json('setups-data/replay-cars.json').then(index => { RC.index = index; renderReplayBar(); }, () => {});
}

// The demo runs shipped with the site (demo-runs/index.json, kept by tools/demo_runs.mjs): the index is asked once, the
// first time the row of a car with replay is drawn without a run; the demos of this car are offered at the right end of
// that row, with or without the app. If the index cannot be fetched, or is not well formed: no demos, no error text, no retry.
const DEMOS = { list: [], asked: false };
let demoAbort = null; // the fetch of the demo being loaded: a newer demo ends it
/** End the fetch of the demo being loaded, if there is one. The caller makes the load stale (replayRun), which keeps the end silent. */
function abortDemo() {
  demoAbort?.abort();
  demoAbort = null;
}
function askDemos() {
  if (DEMOS.asked || !S.game?.replay) return;
  DEMOS.asked = true;
  json(DEMO_INDEX).then(index => {
    DEMOS.list = demosFor(index, S.game.replay.carModel);
    if (DEMOS.list.length && !S.replay) renderReplayBar();
  }, () => {});
}

/** The demo runs of this car, as one span at the right end of the row under the 3D view: [] when there are none. */
function demoLinks() {
  if (!DEMOS.list.length) return [];
  return [h('span', { class: 'demoruns', id: 'replay-demos' }, h('span', { class: 'demolabel' }, tr('Demo runs:')),
    ...DEMOS.list.map(d => {
      const name = gameText('stage', d.track), length = distanceText(d.lengthM);
      return h('button', { type: 'button', class: 'linkbtn', 'data-demo': d.id, title: tr('Replay this demo run'), onclick: () => openDemoRun(d) },
        length ? `${name}, ${length}` : name);
    }))];
}

/** The runs under the button: loading, the app too old, none, or one line each. */
function replayList() {
  if (RL.progress !== null) return h('p', { class: 'replayline', id: 'replayprogress', role: 'status' }, progressText());
  if (RL.state === 'closed') return null;
  if (RL.state === 'loading') return h('p', { class: 'replayline hint', role: 'status' }, tr('Loading…'));
  if (RL.state === 'old') return h('p', { class: 'replayline bad' }, sentences(tr('This companion app is too old for replays.'), tr('Get the current one.')));
  if (RL.state === 'failed') {
    return h('p', { class: 'replayline bad' },
      sentences(tr('The companion app could not hand over the runs.'), tr('Try again, or restart the app.')));
  }
  if (!RL.runs.length) {
    return h('p', { class: 'replayline hint' }, noRunText(RL.keepSeconds));
  }
  const now = new Date();
  // round 142 part C: the line under the list says what keeps a run
  return h('div', { class: 'replayruns' }, h('ul', { class: 'replaylist' }, ...RL.runs.map(d => {
    const line = [h('span', { class: 't' }, gameText('stage', d.track)), h('span', { class: 's' }, ` · ${runLine(d, now)}`)];
    if (d.carModel !== S.game.replay.carModel) {
      // another car's run: listed, with its name, but it cannot be loaded here: a link to the page that can
      askReplayCars();
      const pieces = otherCarLine(d.carModel, RC.index, slug)
        .map(p => p.slug ? h('a', { href: new URL(`${p.slug}/setups/`, SITE).href }, p.text) : p.text);
      return h('li', { class: 'other' }, ...line, h('span', { class: 's' }, ...pieces));
    }
    return h('li', {}, h('button', { type: 'button', onclick: () => loadRun(d) }, ...line));
  })), h('p', { class: 'replayline hint' }, keptRunsText(RL.keepSeconds)));
}

/**
 * The row under the 3D view. On a car without replay, one line saying so. With no run loaded:
 * "Replay a run" while the app is connected (it opens the list), else the two ways to replay one. With a
 * run: the controls, the timeline and the two lines.
 */
function renderReplayBar() {
  showSetupAlert();
  const bar = $('#replaybar');
  if (!bar || !S.data || !S.game) return;
  stopStepRepeat(); // a held step button goes with the bar, and gets no pointerup
  if (!S.game?.replay) {
    bar.replaceChildren(h('p', { class: 'replayline hint' }, tr('Replay is not available for this car yet.')));
    return;
  }
  const connected = COMPANION && S.comp.state === 'connected';
  if (!connected) { RL.state = 'closed'; RL.progress = null; } // the list is the app's
  const focused = bar.contains(document.activeElement) ? document.activeElement.id : null;
  const R = S.replay;
  if (!R) {
    askDemos();
    const openFile = h('button', { type: 'button', class: 'pushbtn', id: 'replay-openfile', onclick: openRunFile }, tr('Open a run file…'));
    // about the file: being read, or why it was not opened
    const fileLine = DF.loading && DF.loading === replayRun
      ? h('p', { class: 'replayline hint', id: 'replayfileline', role: 'status' }, typeof DF.progress === 'number' ? fileProgressText() : tr('Loading…'))
      : DF.error ? h('p', { class: 'replayline bad' }, DF.error) : null;
    bar.replaceChildren(
      h('div', { class: 'replayrow' },
        ...(connected ? [h('button', { type: 'button', class: 'pushbtn', id: 'replay-open', 'aria-expanded': String(RL.state !== 'closed'),
          onclick: toggleReplayList }, tr('Replay a run'))] : []),
        openFile, ...demoLinks()),
      ...(connected ? [] : [h('p', { class: 'replayline hint' }, tr('Open a run file, or connect the companion app to replay your latest runs.'))]),
      ...[fileLine].filter(Boolean),
      ...[connected && replayList()].filter(Boolean));
  } else {
    const speed = h('select', { id: 'replay-speed', 'aria-label': tr('Speed'), title: tr('Speed (- slower, + faster)'),
      onchange: e => setReplaySpeed(Number(e.target.value)) },
      ...REPLAY_SPEEDS.map(s => h('option', { value: s, selected: s === R.speed }, speedText(s))));
    const timeline = h('canvas', { id: 'replaytl', tabindex: 0,
      'aria-label': sentences(tr('Timeline.'), tr('Click or drag to set the time.'), tr('Scroll to zoom.')),
      title: sentences(tr('Click or drag to set the time.'), tr('Scroll to zoom.')) });
    // the right button drags the zoomed span; what the drag started from is kept in RP, so a rebuilt bar loses nothing
    timeline.addEventListener('pointerdown', e => {
      if (RP.tlDrag && !RP.tlDrag.el.isConnected) RP.tlDrag = null; // left over from a bar that was replaced
      if (RP.tlDrag) return;
      if (e.button === 2) {
        timeline.setPointerCapture(e.pointerId);
        RP.tlDrag = { el: timeline, id: e.pointerId, x: e.clientX, span: RP.zoom };
        timeline.style.cursor = 'grabbing';
        return;
      }
      if (e.button !== 0) return;
      timeline.focus();
      timeline.setPointerCapture(e.pointerId);
      seekTo(e);
    });
    timeline.addEventListener('pointermove', e => {
      if (RP.tlDrag) {
        const R = S.replay;
        if (!R?.replay || RP.tlDrag.id !== e.pointerId) return;
        RP.zoom = dragSpan(RP.tlDrag.span, e.clientX - RP.tlDrag.x, timeline.getBoundingClientRect().width, R.cols.t[0], R.cols.t[R.cols.n - 1]);
        drawTimeline();
      } else if (timeline.hasPointerCapture(e.pointerId)) seekTo(e);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) timeline.addEventListener(ev, endTimelineDrag);
    timeline.addEventListener('contextmenu', e => e.preventDefault());
    // not passive: the wheel zooms the timeline, it never scrolls the page
    timeline.addEventListener('wheel', timelineWheel, { passive: false });
    // drive round 154: a checkbox of the marks, as the 3D view's (label.exag), kept under its key (setMarksShown)
    // drive round 165: a small bar in the colour of the kind's marks (app.css .markbar) between the checkbox and its text
    const markBox = (id, key, on, label, title, kind) => h('label', { class: 'exag', title },
      h('input', { type: 'checkbox', id, checked: on, onchange: e => setMarksShown(key, e.target.checked) }),
      h('span', { class: `markbar ${kind}`, 'aria-hidden': 'true' }), label);
    bar.replaceChildren(
      h('div', { class: 'replayctl' },
        h('div', { class: 'replayrow' },
          skipButton(-REPLAY_SKIP_S, `−${REPLAY_SKIP_S} s`, 'replay-skipback', tr('Back 1 second (Ctrl+Left arrow)')),
          stepButton(-1, '|◀', 'replay-back', tr('Back one sample (Left arrow; Shift: 0.1 s)')),
          h('button', { type: 'button', class: 'pushbtn', id: 'replay-rev', onclick: () => togglePlay(-1) }),
          h('button', { type: 'button', class: 'pushbtn', id: 'replay-play', onclick: () => togglePlay(1) }),
          stepButton(1, '▶|', 'replay-fwd', tr('Forward one sample (Right arrow; Shift: 0.1 s)')),
          skipButton(REPLAY_SKIP_S, `+${REPLAY_SKIP_S} s`, 'replay-skipfwd', tr('Forward 1 second (Ctrl+Right arrow)')),
          speed,
          h('span', { class: 'replaytime', id: 'replaytime' }),
          h('span', { class: 'replayclock', id: 'replayclock', title: tr("Stage time (the game's clock)"), hidden: true }),
          connected
            ? h('button', { type: 'button', class: 'linkbtn', id: 'replay-stage', 'aria-expanded': String(RL.state !== 'closed'),
              title: tr('Replay another run'), onclick: toggleReplayList }, `${gameText('stage', R.run.track)} ▾`)
            : h('span', { class: 'replaystage' }, gameText('stage', R.run.track)),
          ...(distanceText(R.lengthM) ? [h('span', { class: 'replaylen', id: 'replay-length', title: tr('Length of this run') }, distanceText(R.lengthM))] : []),
          h('button', { type: 'button', class: 'linkbtn', id: 'replay-openother', title: tr('Open another run from a file'), onclick: openRunFile }, tr('Open a file…')),
          h('button', { type: 'button', class: 'linkbtn', id: 'replay-save', title: tr('Save this run to a file'), onclick: saveRun }, tr('Save…')),
          h('button', { type: 'button', class: 'linkbtn', id: 'replay-close', title: tr('Close this run'),
            onclick: closeReplay }, tr('Close'))),
        timeline),
      h('div', { id: 'replaylines' }, ...replayLines().filter(Boolean)),
      ...[connected && replayList()].filter(Boolean),
      h('button', { type: 'button', class: 'helpbtn', id: 'replay-helpbtn', 'aria-expanded': String(RP.help),
        'aria-controls': 'replay-help', 'aria-label': tr('What the timeline shows'), onclick: toggleReplayHelp }, '?'),
      h('div', { class: 'simhelp', id: 'replay-help', hidden: !RP.help },
        h('p', {}, sentences(tr('The timeline is the whole run, from start to end.'), tr('The vertical line is the time shown now.'))),
        h('p', {}, sentences(tr('Grey shape: how far the suspension is pressed in, for the wheel that is pressed in the most.'),
          tr('Higher means further in.'))),
        h('p', {}, h('span', { class: 'swatch air' }), tr('Along the top: a wheel is in the air.')),
        h('p', {}, h('span', { class: 'swatch bump' }), tr('Along the bottom: a wheel is on its bump stop, with the setup selected here.')),
        h('p', {}, tr('The Stops and Air checkboxes turn these two on.')),
        h('p', {}, h('span', { class: 'swatch end' }), sentences(tr('Along the bottom: the bump stop of a wheel is fully pressed in, with the setup selected here.'),
          tr('It cannot push back any harder.'))),
        h('p', {}, h('span', { class: 'swatch hit' }), sentences(tr('Above the bottom row: the body of the car hits something, the ground or an obstacle.'),
          tr('The page finds it from a push on the car that does not come through the tyres.'))),
        h('p', {}, tr('The Bottoming out and Body hits checkboxes turn these marks off.')),
        h('p', {}, h('span', { class: 'swatch slide' }), sentences(tr('Orange: the best slides of the stage, the same as on the map.'),
          tr('The Slides checkbox on the map turns them on.'))),
        h('p', {}, sentences(tr('Scroll over the timeline to zoom in and out.'),
          tr('Shift and scroll moves it, and so does a drag with the right mouse button.')))),
      // drive round 154: the checkboxes of the marks, the last in the bar's flow: in its bottom right corner, directly left
      // of the round ? (app.css), with the help box open or closed
      h('div', { class: 'replaychecks', id: 'replaychecks' },
        // task 42: the run file's name at the row's left end, when the run came from a file
        runFileLine(R),
        // drive round 157: Stops the red marks (bump), Air the blue ones (air), each on its own
        markBox('stopsbox', STOPS_KEY, localStorage.getItem(STOPS_KEY) === 'shown', tr('Stops'),
          sentences(tr('Red: a wheel is on its bump stop.'), tr('Shown on the timeline and on the tracks of the wheels.')), 'bump'),
        markBox('airbox', AIR_KEY, localStorage.getItem(AIR_KEY) === 'shown', tr('Air'),
          sentences(tr('Blue: a wheel is in the air.'), tr('Shown on the timeline and on the tracks of the wheels.')), 'air'),
        markBox('bottombox', BOTTOM_KEY, localStorage.getItem(BOTTOM_KEY) !== 'hidden', tr('Bottoming out'),
          sentences(tr('Pink: the bump stop of a wheel is fully pressed in.'), tr('It cannot push back any harder.'),
            tr('Shown on the timeline and on the tracks of the wheels.')), 'end'),
        markBox('hitsbox', HITS_KEY, localStorage.getItem(HITS_KEY) !== 'hidden', tr('Body hits'),
          sentences(tr('Yellow: the body of the car hits something, the ground or an obstacle.'),
            tr('The page finds it from a push on the car that does not come through the tyres.'),
            tr('Shown on the timeline and on the tracks of the wheels.')), 'hit')));

    updateReplayControls();
  }
  // without scrolling: the setup check's box may just have been scrolled into view (showSetupAlert)
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  sizeView(); // the panel's height changed with the row
}

// ------------------------------------------------------------------ task 42: the loaded run's file name

/** A file's name without any folder (a name with a path is cut to its last part); null for none. */
function fileNameOnly(name) {
  return (typeof name === 'string' && name.split(/[\\/]/).pop()) || null;
}

// how long the check mark shows after a copy that worked (ms)
const COPIED_MS = 1500;
// a press that moves further than this before it is let go is a drag (a selection), not a click that copies (px)
const COPY_DRAG_PX = 4;
// the one timer that ends the check mark; it finds the mark by its id when it runs, so it never touches a removed line
let copiedTimer = 0;

/**
 * The line with the run file's name, at the left end of the row of the marks' checkboxes (the panel's bottom line):
 * null when the run did not come from a file (recorded and not saved, a demo run, a run kept without a name). One click
 * on the name, or on the small copy icon in front of it (one click area, one button for a reader), selects the name
 * whole and copies it (copyRunFile); a drag that starts on it copies nothing. Enter or Space copy
 * only when the keyboard put the focus there (focusByKeyboard): after a mouse click Space plays and pauses, as
 * everywhere else outside a field. Cut with an ellipsis at its end on screen when it does not fit (app.css
 * .runfilename); the copy is always the whole name. The check mark is drawn from R.copiedAt, so a new drawing of the bar
 * within COPIED_MS keeps it.
 */
function runFileLine(R) {
  const name = R?.file;
  if (!name) return null;
  const label = tr('Copy the file name');
  // the mark and the word "Copied!" after a copy that worked; a reader hears the word once, from runfilestatus (empty when drawn)
  const check = h('span', { class: 'runfilecheck', id: 'runfilecheck', 'aria-hidden': 'true', hidden: !(copiedLeft(R) > 0) },
    h('span', { class: 'runfileicon', html: COPIED_ICON }), h('span', { class: 'runfileword' }, tr('Copied!')));
  const said = h('span', { class: 'runfilestatus', id: 'runfilestatus', role: 'status' });
  let down = null;
  // fix round 2: the icon says it can be clicked; it is part of the click area, hidden from readers and never selected or copied
  const text = h('span', { class: 'runfilename' }, name);
  const btn = h('span', { class: 'runfilebtn', id: 'runfilebtn', role: 'button', tabindex: '0', title: label, 'aria-label': `${label}: ${name}`,
    onpointerdown: e => { down = [e.clientX, e.clientY]; },
    onpointercancel: () => { down = null; },
    onclick: e => {
      // a click made by a reader or the keyboard (detail 0) has no press of its own: a press kept from before does not count
      const moved = e.detail !== 0 && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > COPY_DRAG_PX;
      down = null;
      if (!moved) copyRunFile(R, text);
    },
    onkeydown: e => {
      if ((e.key !== 'Enter' && e.key !== ' ') || !focusByKeyboard) return;
      e.preventDefault();
      copyRunFile(R, text);
    } }, h('span', { class: 'runfilecopy', 'aria-hidden': 'true', html: COPY_ICON }), text);
  return h('div', { class: 'runfile', id: 'runfile' }, btn, check, said);
}

/** How long the run's check mark has still to show (ms; 0 or less: none). */
const copiedLeft = R => (R?.copiedAt == null ? 0 : COPIED_MS - (Date.now() - R.copiedAt));

/** Select the name whole, then put it on the clipboard; after a copy that worked, the check mark for COPIED_MS from now
 *  (a second copy starts them again), with the word "Copied!", which a reader hears from the status line. When the
 *  clipboard refuses (or there is none), the name stays selected, for Ctrl+C, and no mark and no word show. */
async function copyRunFile(R, text) {
  window.getSelection?.()?.selectAllChildren(text);
  try {
    await navigator.clipboard.writeText(R.file);
  } catch {
    return;
  }
  R.copiedAt = Date.now();
  showCopied(R);
  const said = S.replay === R && document.getElementById('runfilestatus');
  if (said) said.textContent = tr('Copied!');
}

/** The check mark and its word on the page as R.copiedAt says (the status line emptied when they go), and the timer that ends it; for the run on screen only. */
function showCopied(R) {
  clearTimeout(copiedTimer);
  copiedTimer = 0;
  if (S.replay !== R) return;
  const left = copiedLeft(R), check = document.getElementById('runfilecheck');
  if (check) check.hidden = !(left > 0);
  const said = left > 0 ? null : document.getElementById('runfilestatus');
  if (said) said.textContent = '';
  if (left > 0) copiedTimer = setTimeout(() => showCopied(R), left);
}

/** The file name's line again, in place (after a save gave the run a file, or another name). */
function showRunFile() {
  const row = document.getElementById('replaychecks');
  if (!row) return;
  document.getElementById('runfile')?.remove();
  const line = runFileLine(S.replay);
  if (line) row.prepend(line);
  showCopied(S.replay);
}

/** A step button: one sample each press, repeated while it is held. */
function stepButton(dir, label, id, title) {
  let button = null;
  const repeat = ms => {
    stepTimer = setTimeout(() => {
      if (!button.isConnected) { stepTimer = 0; return; } // gone with a rebuilt bar
      stepRecord(dir);
      repeat(REPEAT_MS[1]);
    }, ms);
  };
  return button = h('button', { type: 'button', class: 'pushbtn', id, title, 'aria-label': title,
    onpointerdown: e => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      stopStepRepeat();
      stepRecord(dir);
      repeat(REPEAT_MS[0]);
    },
    onpointerup: stopStepRepeat, onpointercancel: stopStepRepeat, onlostpointercapture: stopStepRepeat,
    // the keyboard's Enter (a pointer's press has already stepped)
    onclick: e => { if (e.detail === 0) stepRecord(dir); } }, label);
}

/** Drive round 154: the kinds of marks the checkboxes under the timeline show now, as kept: 'air' with Air and 'bump' with
 *  Stops (drive round 157: two checkboxes), 'end' with Bottoming out, 'hit' with Body hits. */
function shownMarkKinds() {
  return [...(localStorage.getItem(AIR_KEY) === 'shown' ? ['air'] : []),
    ...(localStorage.getItem(STOPS_KEY) === 'shown' ? ['bump'] : []),
    ...(localStorage.getItem(BOTTOM_KEY) !== 'hidden' ? ['end'] : []),
    ...(localStorage.getItem(HITS_KEY) !== 'hidden' ? ['hit'] : [])];
}

/** Drive round 154: a checkbox of the marks ticked or not: kept under its key, the wheels' states made again from the marks
 *  (when a replay is built), the moment and the timeline drawn again. */
function setMarksShown(key, on) {
  localStorage.setItem(key, on ? 'shown' : 'hidden');
  const R = S.replay;
  if (R?.replay) R.states = wheelStates(R.cols, R.marks, shownMarkKinds());
  RP.dirty = true; // the next frame draws the moment again, also while paused
  drawTimeline();
}

/** Open or close the timeline's help box; kept in RP.help, so a rebuilt bar shows it as it was. */
function toggleReplayHelp() {
  RP.help = !RP.help;
  $('#replay-help').hidden = !RP.help;
  $('#replay-helpbtn').setAttribute('aria-expanded', String(RP.help));
  sizeView(); // the box can change the panel's height
}

// the play buttons' words, looked up once (playLabels): the language never changes while the page is open
let playWords = null;
/** The two play buttons, [id, direction, arrow, the label as Space's, the other label], and the label of pause. */
function playLabels() {
  if (!playWords) {
    playWords = { pause: tr('Pause (Space)'), buttons: [['replay-rev', -1, '◀', tr('Play backwards (Space)'), tr('Play backwards (Shift+Space)')],
      ['replay-play', 1, '▶', tr('Play (Space)'), tr('Play (Shift+Space)')]] };
  }
  return playWords;
}

/** The play buttons, the time and the timeline, as the run is now. Nothing is rebuilt. */
function updateReplayControls() {
  const R = S.replay;
  if (!R) return;
  // the button of the direction set is Space's: it plays, or pauses while playing; the other one
  // plays that way (Shift+Space). The direction set is the pressed one, also while paused.
  const words = playLabels();
  for (const [id, dir, arrow, play, other] of words.buttons) {
    const button = document.getElementById(id);
    if (!button) continue;
    const set = R.dir === dir;
    const pause = R.playing && set;
    const label = pause ? words.pause : set ? play : other;
    if (button.title !== label) {
      button.textContent = pause ? '❚❚' : arrow;
      button.title = label;
      button.setAttribute('aria-label', label);
    }
    const pressed = String(set);
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  }
  const time = document.getElementById('replaytime');
  const duration = R.replay?.duration ?? 0;
  if (time) time.textContent = `${clockText(R.time - R.cols.t[0])} / ${lengthText(duration)}`;
  showStageClock(document.getElementById('replayclock'), R);
  if (RP.tlDrag && !RP.tlDrag.el.isConnected) RP.tlDrag = null; // the bar was rebuilt under the drag
  // zoomed in, the visible span follows the time when it moved (not when the span itself was zoomed or moved)
  if (RP.followed !== R.time) {
    if (!RP.tlDrag) RP.zoom = followSpan(RP.zoom, R.time); // not while the span is held in a drag
    RP.followed = R.time;
  }
  drawTimeline();
}

/**
 * The wheel over the timeline: zooms in (up) and out around the time under the pointer, by 1.25
 * a notch; Shift, or a sideways wheel, moves the visible span by a tenth of its width a notch. The
 * page never scrolls from here.
 */
function timelineWheel(e) {
  e.preventDefault();
  const R = S.replay;
  if (!R?.replay) return;
  const T = R.cols.t, start = T[0], end = T[R.cols.n - 1];
  // the wheel's turn in notches: given in pixels (about 100 a notch), lines (3) or pages
  const notches = d => d * ([1 / 100, 1 / 3, 1][e.deltaMode] ?? 1 / 100);
  const sideways = e.shiftKey ? e.deltaX || e.deltaY : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
  if (sideways) {
    if (RP.zoom) RP.zoom = panSpan(RP.zoom, notches(sideways) * (RP.zoom.to - RP.zoom.from) / 10, start, end);
  } else if (e.deltaY) {
    const from = RP.zoom ? RP.zoom.from : start, to = RP.zoom ? RP.zoom.to : end;
    const r = e.currentTarget.getBoundingClientRect();
    const at = from + Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width || 1))) * (to - from);
    RP.zoom = zoomSpan(RP.zoom, at, 1.25 ** notches(e.deltaY), start, end);
  }
  drawTimeline();
}

/** The largest index of a rising array whose value is at most v; -1 if none. */
function atOrBefore(A, v) {
  let lo = 0, hi = A.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (A[m] <= v) lo = m + 1; else hi = m - 1; }
  return hi;
}

/** One sample forward or back from the time now, and pause. */
function stepRecord(dir) {
  const R = S.replay;
  if (!R) return;
  const T = R.cols.t, n = R.cols.n, eps = 1e-7;
  const i = dir > 0 ? Math.min(n - 1, atOrBefore(T, R.time + eps) + 1) : Math.max(0, atOrBefore(T, R.time - eps));
  R.time = T[i];
  R.playing = false;
  RP.dirty = true;
  updateReplayControls();
}

/** The right-button drag on the timeline is over (release, cancel, lost capture); the cursor is as it was. */
function endTimelineDrag(e) {
  if (!RP.tlDrag || (e && e.pointerId !== RP.tlDrag.id)) return;
  RP.tlDrag.el.style.cursor = '';
  RP.tlDrag = null;
}

/** Move the time by `dt` seconds, within the run, and pause. */
function jumpBy(dt) {
  const R = S.replay;
  if (!R) return;
  R.time = Math.max(R.cols.t[0], Math.min(R.cols.t[R.cols.n - 1], R.time + dt));
  R.playing = false;
  RP.dirty = true;
  updateReplayControls();
}

/** Move the time by `dt` seconds of the run, within the run; playing or paused stays as it was. */
function skipBy(dt) {
  const R = S.replay;
  if (!R) return;
  R.time = Math.max(R.cols.t[0], Math.min(R.cols.t[R.cols.n - 1], R.time + dt));
  RP.dirty = true;
  updateReplayControls();
}

/** A button that skips `dt` seconds of the run. */
function skipButton(dt, label, id, title) {
  return h('button', { type: 'button', class: 'pushbtn', id, title, 'aria-label': title, onclick: () => skipBy(dt) }, label);
}

// The replay's state before each of the latest two clicks on the 3D view (clickUndo), and the times of the latest two left
// presses on it: a double-click is two clicks and then the view's own action (reset, clear the trail, centre the map), so
// the gate below puts the replay back as it was before the first click, and does not let a slow pair count as a
// double-click at all. Both are emptied when a run is loaded or closed.
const CLICKS = [], PRESSES = [];

/** One left click on the 3D view (e: its release): what Space without Shift does (play in the direction set, or pause),
 *  after noting the state it found. Nothing without a replay, and nothing over a box drawn on the view (overViewBox).
 *  Drive round 157: a click on a wheel's track (trackSnapAt at the click's place) goes to the time the wheel was there
 *  instead, and the playing is not touched. */
function viewClick(e) {
  const R = S.replay;
  if (!R || overViewBox(e)) return;
  CLICKS.push({ at: performance.now(), playing: R.playing, dir: R.dir, time: R.time });
  if (CLICKS.length > 2) CLICKS.shift();
  // drive round 157: on a track (the click's own place), the time its wheel was there; playing goes on, or stays paused
  const pick = trackSnapAt({ x: e.clientX, y: e.clientY });
  if (pick) {
    R.time = recordTime(R.cols, pick.record);
    RP.dirty = true;
    updateReplayControls();
    return;
  }
  togglePlay(playKey(R.playing, false, R.dir).dir);
}

/** A left press on the 3D view's canvas: its time is kept (the latest two). */
function viewPress(e) {
  if (e.button !== 0 || e.target?.id !== 'view') return;
  PRESSES.push(e.timeStamp);
  if (PRESSES.length > 2) PRESSES.shift();
}

/** The stage's double-click gate, a capture listener so it runs before the canvas's own (the view's reset). Only on the empty
 *  wireframe in a replay (the canvas the target, not over a box drawn on it; anywhere else the event is left alone, so the
 *  trail's and the map's double-clicks are as ever): two presses more than DOUBLE_CLICK_MS apart are not a double-click
 *  (the event is stopped, the two clicks stay two clicks); a quick pair puts the replay back as it was before its first
 *  click, and the event goes on to the view's reset. */
function viewDoubleGate(e) {
  const R = S.replay;
  if (!R || e.target?.id !== 'view' || overViewBox(e)) return;
  if (!fastDoubleClick(PRESSES)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
  const u = clickUndo(CLICKS, performance.now());
  CLICKS.length = 0;
  if (!u) return;
  R.playing = u.playing; R.dir = u.dir; R.time = u.time;
  RP.dirty = true;
  updateReplayControls();
}

/**
 * Play in direction dir (1 forward, -1 backwards), or pause. Pressed while playing that way: pause.
 * Pressed while playing the other way: that way, with no pause between. Play forward at the end
 * starts again from the start; play backwards at the start, from the end.
 */
function togglePlay(dir = 1) {
  const R = S.replay;
  if (!R) return;
  if (R.playing && R.dir === dir) {
    R.playing = false;
  } else {
    if (!R.playing) {
      if (dir > 0 && R.time >= R.cols.t[R.cols.n - 1]) R.time = R.cols.t[0];
      if (dir < 0 && R.time <= R.cols.t[0]) R.time = R.cols.t[R.cols.n - 1];
      trackEvent('setups-replay-play');
    }
    R.dir = dir;
    R.playing = true;
  }
  RP.dirty = true;
  updateReplayControls();
}

/** The time at a pointer on the timeline, within the visible span; drive round 156: near a shown pink or yellow mark,
 *  task 48: where the car was MARK_LEAD_M (3 m) before the mark's start (snapToMark), held inside the run. */
function seekTo(e) {
  const R = S.replay;
  if (!R?.replay) return;
  const r = e.currentTarget.getBoundingClientRect(), width = r.width || 1;
  const f = Math.max(0, Math.min(1, (e.clientX - r.left) / width));
  const from = RP.zoom ? RP.zoom.from : R.cols.t[0], to = RP.zoom ? RP.zoom.to : R.cols.t[R.cols.n - 1];
  const time = snapToMark(from + f * (to - from), R.marks, shownMarkKinds(), (to - from) / width, R.cols, R.distances);
  R.time = Math.max(R.cols.t[0], Math.min(R.cols.t[R.cols.n - 1], time));
  RP.dirty = true;
  updateReplayControls();
}

/** A new speed, from the select or from the keys: kept on the run, stored, and shown in the select. */
function setReplaySpeed(speed) {
  const R = S.replay;
  if (!R || !Number.isFinite(speed)) return;
  R.speed = speed;
  localStorage.setItem(SPEED_KEY, String(speed));
  const sel = document.getElementById('replay-speed');
  if (sel) sel.value = String(speed);
}

/** A new speed of the simulation (press and lift), from its select or the keys: a speed of the list only; not kept. */
function setSimSpeed(speed) {
  if (!REPLAY_SPEEDS.includes(speed)) return;
  SIM.speed = speed;
  const sel = document.getElementById('sim-speed');
  if (sel) sel.value = String(speed);
}

/**
 * The replay's keys, from anywhere on the page while a run is loaded: Space pauses while playing,
 * else plays in the direction set; Shift+Space turns the direction around and plays; Left/Right one
 * sample, with Shift 0.1 s, with Ctrl (Ctrl+Left and Ctrl+Right) REPLAY_SKIP_S (1 s), as the skip buttons; - and + one step slower and faster.
 * Not where the key belongs to something else (keyForReplay): a field, a dialog, a control reached with Tab, a browser shortcut.
 */
function replayKeys(e) {
  const R = S.replay;
  if (e.defaultPrevented) return;
  const space = e.key === ' ', arrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  const slower = e.key === '-' || e.key === '_', faster = e.key === '+' || e.key === '=';
  if (!space && !arrow && !slower && !faster) return;
  if (!R && !slower && !faster) return; // with no run loaded only - and + are ours: the simulation's speed
  const t = e.target;
  const skip = arrow && e.ctrlKey && !e.shiftKey;
  if (!keyForReplay({ tag: t.tagName ?? '', type: t.type ?? '', editable: Boolean(t.isContentEditable),
    inPlayer: Boolean(t.closest?.('.replayctl')), inDialog: Boolean(t.closest?.('dialog[open], [role="dialog"], [aria-modal="true"]')),
    byKeyboard: focusByKeyboard, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, skip })) return;
  e.preventDefault(); // not also a click on a focused button, a toggled box or a scroll of the page
  if (slower || faster) {
    if (R) setReplaySpeed(speedStep(REPLAY_SPEEDS, R.speed, faster ? 1 : -1));
    else setSimSpeed(speedStep(REPLAY_SPEEDS, SIM.speed, faster ? 1 : -1));
  } else if (space) {
    spaceTaken = true; // its release is ours too
    if (e.repeat) return;
    // through the buttons' path: the button of key.dir pauses when that way is playing, else plays it
    const key = playKey(R.playing, e.shiftKey, R.dir);
    togglePlay(key.dir);
  } else {
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (skip) skipBy(dir * REPLAY_SKIP_S);
    else if (e.shiftKey) jumpBy(dir * 0.1);
    else stepRecord(dir);
  }
}
// Space taken on its press: a focused button or box would act on the release, so that is the replay's too.
let spaceTaken = false;
function replayKeyUp(e) {
  if (e.key !== ' ' || !spaceTaken) return;
  spaceTaken = false;
  e.preventDefault();
}
// How the focus got where it is: a pointer press puts it there by the mouse, Tab by the keyboard. (The
// browser's own keyboard-focus test turns on at the very key press, so it cannot tell the two apart here.)
let focusByKeyboard = false;
document.addEventListener('pointerdown', () => { focusByKeyboard = false; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Tab') focusByKeyboard = true; }, true);
document.addEventListener('keydown', replayKeys);
document.addEventListener('keyup', replayKeyUp);

// ------------------------------------------------------------------ the 3D view's camera keys

// W A S D turn the 3D view as a drag does, Q zooms out and E zooms in (ORBIT_KEYS and orbitKeys in view3d.js).
// keys: code -> { moved: the seconds it has moved the camera in this press, down: false once let go }.
const CAM = { keys: new Map(), frame: 0, last: 0 };

/**
 * A camera key, by its place on the keyboard (event.code), with or without a run: taken unless Ctrl, Alt or
 * Meta is held (the browser's shortcuts) or the player types in a field (typingIn, the replay's keys' rule too).
 */
function camKeyDown(e) {
  if (!view || e.defaultPrevented || !ORBIT_KEYS[e.code]) return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target;
  if (typingIn({ tag: t.tagName ?? '', type: t.type ?? '', editable: Boolean(t.isContentEditable) })) return;
  e.preventDefault(); // no scroll and no typing
  if (CAM.keys.get(e.code)?.down) return;
  CAM.keys.set(e.code, { moved: 0, down: true });
  if (!CAM.frame) { CAM.last = performance.now(); CAM.frame = requestAnimationFrame(camKeyFrame); }
}

/** A camera key let go: its last step gives a short tap at least the least step (orbitKeys). */
function camKeyUp(e) {
  const k = CAM.keys.get(e.code);
  if (k) k.down = false;
}

/** Every camera key let go, with no last step: the window lost the focus or the page is hidden, and the release may never come. */
function camKeysStop() {
  CAM.keys.clear();
  cancelAnimationFrame(CAM.frame);
  CAM.frame = 0;
}

/**
 * One frame of the camera keys: the camera moves for the time since the last frame (at most 0.1 s), so as
 * fast at any frame rate, and the view is drawn once. While a run plays (replayFrame) or the car moves on
 * its springs (simFrame), that loop draws the view this frame anyway, with the new camera.
 */
function camKeyFrame(ts) {
  CAM.frame = 0;
  if (!view) { CAM.keys.clear(); return; }
  const dt = Math.max(0, Math.min(0.1, (ts - CAM.last) / 1000));
  CAM.last = ts;
  view.turnByKeys(CAM.keys, dt);
  for (const [code, k] of CAM.keys) {
    if (k.down) k.moved += dt;
    else CAM.keys.delete(code);
  }
  const drawnByLoop = (RP.on && S.replay?.playing) || (SIM.on && SIM.sim && !SIM.sim.atRest());
  if (!drawnByLoop) view.draw();
  if (CAM.keys.size) CAM.frame = requestAnimationFrame(camKeyFrame);
}
document.addEventListener('keydown', camKeyDown);
document.addEventListener('keyup', camKeyUp);
window.addEventListener('blur', camKeysStop);
document.addEventListener('visibilitychange', () => { if (document.hidden) camKeysStop(); });

/**
 * The run's largest spring compression of the four wheels, per record and per block of
 * TRACE_BLOCK records, and its range over the whole run: worked out once per run, so the trace
 * of any visible span is found without walking all records.
 */
function tracePeaks(cols) {
  const X = cols.suspensionTravel, n = cols.n;
  const rec = new Float32Array(n), block = new Float32Array(Math.ceil(n / TRACE_BLOCK)).fill(-Infinity);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    let v = -Infinity;
    for (let k = 0; k < 4; k++) {
      const x = X[i * 4 + k];
      if (x > v) v = x;
      if (x < lo) lo = x;
    }
    rec[i] = v;
    if (v > hi) hi = v;
    if (v > block[(i / TRACE_BLOCK) | 0]) block[(i / TRACE_BLOCK) | 0] = v;
  }
  return { cols, rec, block, lo, hi };
}

/** The number of values of a rising array below v. */
function countBelow(A, v) {
  let lo = 0, hi = A.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (A[m] < v) lo = m + 1; else hi = m; }
  return lo;
}

/**
 * The trace of the span [from, to] (s) in `cols` pixel columns: per column the largest compression
 * among its records (peaks: tracePeaks), from the blocks where a column spans whole ones.
 */
function traceColumns(peaks, T, from, to, cols) {
  const { rec, block } = peaks, peak = new Float32Array(cols), span = (to - from) || 1;
  // the records of column p: [edge(p), edge(p + 1)); the last column takes the record at the span's end
  const edge = p => (p === cols ? atOrBefore(T, to) + 1 : countBelow(T, from + p * span / cols));
  for (let p = 0, a = edge(0); p < cols; p++) {
    const b = edge(p + 1);
    let v = -Infinity, r = a;
    for (; r < b && r % TRACE_BLOCK; r++) if (rec[r] > v) v = rec[r];
    for (; r + TRACE_BLOCK <= b; r += TRACE_BLOCK) if (block[r / TRACE_BLOCK] > v) v = block[r / TRACE_BLOCK];
    for (; r < b; r++) if (rec[r] > v) v = rec[r];
    // a column without a record of its own (zoomed in far): the one before it holds
    peak[p] = b > a ? v : p ? peak[p - 1] : rec[Math.max(0, a - 1)];
    a = b;
  }
  return peak;
}

/**
 * The timeline: the largest spring compression of the four wheels as a low trace, the marks
 * (a wheel in the air along the top, a bump stop touched along the bottom; drive round 154: a bump stop fully pressed
 * in along the bottom too, the body hits in a row just above it; only the kinds shownMarkKinds gives), and the time now, over
 * the visible span (RP.zoom, or the whole run). Zoomed in, a strip along the bottom shows which
 * part of the run is visible, and the bottom row of marks sits just above it.
 */
function drawTimeline() {
  const c = document.getElementById('replaytl'), R = S.replay;
  if (!c || !R?.replay) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const css = getComputedStyle(c), col = name => css.getPropertyValue(name).trim();
  const T = R.cols.t, n = R.cols.n, start = T[0], end = T[n - 1];
  const from = RP.zoom ? RP.zoom.from : start, to = RP.zoom ? RP.zoom.to : end, span = (to - from) || 1;
  const x = t => (t - from) / span * W;
  const strip = RP.zoom ? 2 : 0; // the strip along the bottom, zoomed in
  // per pixel column, the largest compression among its records (worked out once per width and span)
  const cols = Math.max(1, Math.round(W));
  if (!RP.peaks || RP.peaks.cols !== R.cols) RP.peaks = tracePeaks(R.cols);
  if (!RP.trace || RP.trace.cols !== R.cols || RP.trace.n !== cols || RP.trace.from !== from || RP.trace.to !== to) {
    RP.trace = { cols: R.cols, n: cols, from, to, peak: traceColumns(RP.peaks, T, from, to, cols) };
  }
  const { peak } = RP.trace, { lo, hi } = RP.peaks; // the height scale is the whole run's
  const band = H - 14; // between the two rows of marks
  // the best slides (the map's list), while the map's Slides is ticked: a block over the whole main band, in the
  // map band's colour and strength; the grey shape, the marks, the time now and the strip are drawn over it
  if (document.getElementById('mapslides')?.checked) {
    const list = slides(R.cols);
    ctx.fillStyle = col('--slide');
    for (const s of list) {
      const blk = slideBlock(T[s.from], T[s.to], from, to, W);
      if (!blk) continue;
      ctx.globalAlpha = 0.4 + 0.55 * (s.score / list[0].score);
      ctx.fillRect(blk.x, 7, blk.w, band - strip);
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = col('--muted');
  for (let p = 0; p < cols; p++) {
    const v = peak[p] === -Infinity ? lo : peak[p];
    const hgt = Math.max(1, band * 0.7 * (hi > lo ? (v - lo) / (hi - lo) : 0));
    ctx.fillRect(p * W / cols, H - 7 - strip - hgt, W / cols + 0.5, hgt);
  }
  // drive round 154: only the kinds the checkboxes under the timeline show (shownMarkKinds)
  const kinds = shownMarkKinds();
  for (const m of R.marks) {
    if ((m.kind !== 'air' && m.kind !== 'bump') || !kinds.includes(m.kind)) continue;
    if (m.to < from || m.from > to) continue;
    ctx.fillStyle = col(m.kind === 'air' ? '--accent' : '--warn');
    const a = x(m.from);
    ctx.fillRect(a, m.kind === 'air' ? 0 : H - 5 - strip, Math.max(2, x(m.to) - a), 5);
  }
  // drive round 154: a bump stop fully pressed in, in the bottom row over the bump stops, at least END_MARK_MIN_W wide
  if (kinds.includes('end')) {
    ctx.fillStyle = col('--travelend');
    for (const m of R.marks) {
      if (m.kind !== 'end' || m.to < from || m.from > to) continue;
      const a = x(m.from);
      ctx.fillRect(a, H - 5 - strip, Math.max(END_MARK_MIN_W, x(m.to) - a), 5);
    }
  }
  // the body hits directly above it, 1 px apart; drive round 156: HIT_MARK_H high (at H - 18 - strip), at least
  // HIT_MARK_MIN_W wide, each in an edge of the page's background 1 px wide on every side: all the edges first, then the marks
  if (kinds.includes('hit')) {
    const hits = R.marks.filter(m => m.kind === 'hit' && m.to >= from && m.from <= to).map(m => [x(m.from), x(m.to)]);
    const y = H - 6 - HIT_MARK_H - strip;
    ctx.fillStyle = col('--bg');
    for (const [a, b] of hits) ctx.fillRect(a - 1, y - 1, Math.max(HIT_MARK_MIN_W, b - a) + 2, HIT_MARK_H + 2);
    ctx.fillStyle = col('--gforce');
    for (const [a, b] of hits) ctx.fillRect(a, y, Math.max(HIT_MARK_MIN_W, b - a), HIT_MARK_H);
  }
  ctx.fillStyle = col('--fg-strong');
  ctx.fillRect(Math.round(x(R.time)) - 1, 0, 2, H);
  if (strip) {
    const whole = (end - start) || 1, a = (from - start) / whole * W;
    ctx.fillStyle = col('--fg');
    ctx.fillRect(a, H - strip, Math.max(2, (to - from) / whole * W), strip);
  }
}

/** Press and lift off, and the replay's own loop on. */
function startReplay() {
  if (RP.on || !S.measures || !S.replay) return;
  stopSim();
  showHelp(false); // closed when a run starts, as before; the stored choice is kept
  RP.on = true;
  RP.last = 0;
  RP.dirty = true;
  RP.frame = requestAnimationFrame(replayFrame);
}

/**
 * The replay's loop, in press and lift's place: the time moves on while playing, the moment is
 * drawn when anything changed. A changed setup is built into the replay once it stops changing
 * (building takes a moment); until then the replay as built stands in.
 */
function replayFrame(ts) {
  if (!RP.on) return;
  RP.frame = requestAnimationFrame(replayFrame);
  const R = S.replay;
  if (!R || !S.measures) return;
  const now = performance.now();
  const key = replayKey();
  if (RP.failed !== null && RP.failed !== key) RP.failed = null; // another setup: tried afresh
  if (RP.failed === key) return; // this setup could not be drawn: nothing until it changes
  if (key !== RP.built && key !== RP.pending) { RP.pending = key; RP.changedAt = now; }
  let rebuilt = false;
  try {
    if (!R.replay || (key !== RP.built && !(now - RP.changedAt < 300))) {
      rebuilt = true;
      rebuildReplay();
      showSetupAlert();
      const lines = document.getElementById('replaylines');
      if (lines) lines.replaceChildren(...replayLines().filter(Boolean));
    }
    if (R.playing) {
      const step = playStep(R.time, RP.last ? Math.min(0.1, (ts - RP.last) / 1000) : 0, R.dir, R.speed, R.cols.t[0], R.cols.t[R.cols.n - 1]);
      R.time = step.time;
      R.playing = step.playing;
      RP.dirty = true;
    }
    RP.last = ts;
    if (!RP.dirty) return;
    RP.dirty = false;
    drawMoment();
  } catch (e) {
    // a setup being edited, drawn against the replay built for the one before: built in a moment
    if (!rebuilt && key !== RP.built) { RP.dirty = true; return; }
    // this setup cannot be built or drawn: paused, said once, tried again when the setup changes
    RP.failed = key;
    RP.reveal = false; // the run is open: a later setup is no opening
    R.playing = false;
    console.warn('The run could not be drawn with this setup:', e);
  }
  updateReplayControls();
}

/**
 * What the springs and stops hold at the wheel at this travel (N), for the setup on screen, the
 * other wheel of the axle at `other` (replay.js wheelForces; kept per axle until the setup changes).
 */
function forcesAt(w, travel, other) {
  const key = replayKey();
  if (RP.forcesKey !== key) { RP.forces.clear(); RP.forcesKey = key; }
  if (!RP.forces.has(w)) RP.forces.set(w, new Map());
  const ax = S.axles[w], a = ax.values(axleValues(w, S.current.values));
  return wheelForces(ax, { ring: a.ring, k: a.k, rod: rodOf(ax, w, S.current.values) }, travel, other, RP.forces.get(w));
}

// Round 108: the spring kept apart from the stops, the damper and the bar, in the three modes (kept per axle until its
// ring, spring rate or steering rod changes; the key is the setup's own, so no replay is needed)
const SPRING = { cache: new Map(), key: {} };

/**
 * What the spring alone holds at the wheel (N) at this travel, the other wheel of the axle at `other`: replay.js
 * wheelForces' spring, for the setup on screen. The one rule behind the Spring value at rest, in press and lift and in a replay.
 */
function springForce(w, travel, other) {
  return springState(w, travel, other).spring;
}

/**
 * Drive round 164: the spring's state at the wheel: replay.js wheelForces' result for the spring alone: `spring` (N, at the wheel)
 * and `x` (m, the spring's own compression), kept per axle as springForce's was.
 */
function springState(w, travel, other) {
  const ax = S.axles[w], a = ax.values(axleValues(w, S.current.values)), rod = rodOf(ax, w, S.current.values);
  const key = `${a.ring} ${a.k} ${rod}`;
  if (SPRING.key[w] !== key || SPRING.axle?.[w] !== ax) {
    SPRING.cache.set(w, new Map());
    SPRING.key[w] = key;
    (SPRING.axle ??= {})[w] = ax;
  }
  return wheelForces(ax, { ring: a.ring, k: a.k, rod }, travel, other, SPRING.cache.get(w));
}

/**
 * The Spring value of a wheel of snap (the four corners the panel shows): from the wheel's travel and its
 * axle's other wheel's: the snapshot's own travel (press and lift), else the travel at rest and the change from it (a
 * replay, the car at rest).
 */
function springShown(snap, c) {
  return springForce(c.w, ...springTravels(snap, c));
}

/** Drive round 164: the two travels the spring's state is worked out from, for a corner of snap: its own, and the other wheel
 *  of its axle's. The Spring value and the spring's own stiffness both start from these. */
function springTravels(snap, c) {
  const rest = S.measures[c.w].m.travel;
  const travelOf = k => k.travel ?? rest + k.fromRest;
  const other = snap.find(k => k.w === c.w && k.side !== c.side) ?? c;
  return [travelOf(c), travelOf(other)];
}

/** Drive round 164 (amendment 2): the force in the spring itself (N, no motion ratio) for a corner of snap, from the same state
 *  springShown reads: derived.js springForce at that state's compression. None (null): the compression is not a number. */
function springOwnShown(snap, c) {
  const [travel, other] = springTravels(snap, c), F = springState(c.w, travel, other);
  if (!Number.isFinite(F.x)) return null;
  // as springStiffShown: a wheel force that is not 0 is a spring that is pressed
  return F.spring > 0 ? springPush(S.axles[c.w].hub, S.axles[c.w].values(axleValues(c.w, S.current.values)).k, Math.max(F.x, 1e-9)) : 0;
}

/** Drive round 164: the stiffness of the spring itself (N/m) for a corner of snap, from the same state springShown reads: the
 *  setup's rate, a progressive spring's rise and a packer's rate (derived.js springStiffness), without levers or stops. None
 *  (null): the compression is not a number. */
function springStiffShown(snap, c) {
  const [travel, other] = springTravels(snap, c), F = springState(c.w, travel, other);
  if (!Number.isFinite(F.x)) return null;
  // a force that is not 0 is a spring that is pressed, even where the compression read off the travel's steps rounds to 0
  return springStiffness(S.axles[c.w].hub, S.axles[c.w].values(axleValues(c.w, S.current.values)).k, F.spring > 0 ? Math.max(F.x, 1e-9) : 0);
}

/** The moment at the run's time, in the 3D view and its read-out. */
function drawMoment() {
  const R = S.replay, mo = R.replay?.at(R.time);
  if (!mo) return;
  if (!RP.corners) {
    RP.corners = Object.fromEntries(['front', 'rear'].map(w => [w, { 1: new Corner(S.axles[w].susp), [-1]: new Corner(S.axles[w].susp) }]));
  }
  const deg = r => r * 180 / Math.PI;
  const g = gAt(R.cols, mo.index); // the g felt over a tenth of a second around the record
  const axles = {}, snap = [], arb = {};
  for (const w of ['front', 'rear']) {
    const M = S.measures[w], ax = S.axles[w], rod = rodOf(ax, w, S.current.values);
    const states = {}, heights = {}, angles = {}, wheelTravel = {};
    const pair = mo.wheels.filter(x => x.w === w);
    for (const wh of pair) {
      // on a live axle the other wheel's travel moves this one too
      const other = pair.find(x => x.side !== wh.side).travel;
      const st = wheelState(RP.corners[w][wh.side], ax, wh.travel, other, rod);
      states[wh.side] = st;
      wheelTravel[wh.side] = wh.travel;
      // the body frame at rest: the pose places it
      heights[wh.side] = M.loadedRadius - M.m.travel;
      angles[wh.side] = {
        toeOut: -deg(st.toeIn - ax.design.toeIn),
        camber: (S.current.values[`Wheels.${cap(w)}.Camber`] ?? ax.hub.StaticCamber ?? 0) + deg(st.camber - ax.design.camber),
      };
      const F = forcesAt(w, wh.travel, other);
      snap.push({ w, side: wh.side, fromRest: wh.travel - M.m.travel, tyre: wh.load,
        squash: M.tyre.radius - wh.radius, airborne: wh.airborne, stops: { bump: F.bump, droop: F.droop } });
    }
    axles[w] = { axle: ax, m: M.m, tyre: M.tyre, disc: M.disc, loadedRadius: M.loadedRadius, states, heights, angles, ring: M.ring };
    // the anti-roll bar, as press and lift works it out: its rate times the two sides' difference
    arb[w] = setupFor(S.game, w, S.current.values).arb * (wheelTravel[1] - wheelTravel[-1]);
  }
  // how far each wheel has turned at the record drawn, from its own recorded speed
  const turns = wheelTurns(R.cols), spin = { front: {}, rear: {} };
  WHEELS.forEach(([w, side], k) => { spin[w][side] = turns[mo.index * 4 + k]; });
  const steer = { front: Object.fromEntries(mo.wheels.filter(x => x.w === 'front').map(x => [x.side, x.steer])) };
  // the ground's height under each loaded wheel, where its tyre is drawn squashed; none in the air
  const under = { front: {}, rear: {} };
  for (const wh of mo.wheels) under[wh.w][wh.side] = wh.airborne ? null : wh.ground[1];
  // the level frame of the record drawn: the ground, the direction of travel and the map are in it
  const frame = levelFrame(R.cols, mo.index), motion = travel(R.cols, mo.index, frame);
  // round 107: the pedals of the record drawn, as two bars in the graphical panel (drawReadout), as the corners' slip is
  snap.pedals = { gas: R.cols.gas[mo.index], brake: R.cols.brake[mo.index] };
  // the road (the tracks, the cross lines, the ground beside them and the middle line) while Road is ticked; else none
  const road = document.getElementById('roadbox')?.checked
    ? ground(R.cols, mo.index, { behind: GROUND_BEHIND_M, ahead: GROUND_AHEAD_M, states: R.states, beside: GROUND_BESIDE_M }) : null;
  // round 117: the direction of travel and the g, arrows and labels, drawn while Arrows is ticked (the view leaves them out else)
  const arrows = !!document.getElementById('arrowsbox')?.checked;
  // drive round 151: while Ride height is ticked, the ground under each wheel (level frame, a wheel in the air too), over
  // which the view draws the ride heights; left out else
  const rideGround = document.getElementById('ridebox')?.checked ? { front: {}, rear: {} } : null;
  if (rideGround) for (const wh of mo.wheels) rideGround[wh.w][wh.side] = wh.ground;
  // the newest hit on the body as an arrow, while Body hits is ticked (hits.js arrowHitAt: only one with a direction, for
  // ARROW_MIN_S or its length from its start, by the time shown alone)
  const knock = shownMarkKinds().includes('hit') ? arrowHitAt(R.hits, R.time) : null;
  // its number: the hit's force spread evenly over its time, in the units of the kN checkbox (as the panel's loads)
  const hit = knock ? { from: knock.direction.unit, kmh: knock.speedChange * 3.6,
    text: hitForceText(knock.meanForce, !!document.getElementById('units')?.checked) } : null;
  view.set({ car: S.game, axles, pose: mo.pose, steer, under, ground: road, travel: motion, accel: g, arrows, hit, brake: R.cols.brake[mo.index], spin, ...(rideGround ? { rideGround } : {}) });
  // the weight bars: the shares on the front tyres and on the left tyres, averaged over WEIGHT_WINDOW_S around the record
  // drawn, from the recorded loads (the Tyre column keeps the moment's own)
  const weight = [R.cols.t, R.cols.wheelLoad, mo.index, WEIGHT_WINDOW_S];
  // round 103: each wheel's spin or lock at the record drawn, the game's own slip ratio (task 2), for the graphical panel's
  // wheels, its details and the wheels' tooltip (fix round 3 of round 164: smoothed over SLIP_WINDOW_S around the record).
  // A run saved without slipRatio: null, the slip is not known; NaN only for a wheel without load at the record drawn
  // (in the air, as the details' Tyre cell says it)
  const slips = wheelSlipAround(R.cols, mo.index);
  for (const c of snap) c.slip = R.cols.slipRatio ? slips[WHEELS.findIndex(([w, side]) => w === c.w && side === c.side)]
    : c.airborne ? Number.NaN : null;
  // round 100: the weight trail's pieces the time passed, marked as the G chart's are, before the panel draws them
  trailMoment(R);
  drawReadout(snap, arb, frontShareAround(...weight), leftShareAround(...weight));
  carTipAgain(); // round 103: a wheel's tooltip follows the moment drawn
  // gear, speed and revs of the record drawn (the slide angle is drawn by the view, at the arrow); round 104: the g of
  // the record on the G chart, in its row (open) and on its tab (collapsed), each text made once for both, written
  // whether the chart is open or not. A text is set only when it changed
  const latNow = latText(g.lat), longNow = longText(g.long);
  const dash = [['replaydash-gear', gearText(R.cols.gear[mo.index])], ['replaydash-speed', `${Math.round(R.cols.speedKmh[mo.index])} km/h`],
    ['replaydash-revs', `${Math.round(R.cols.rpms[mo.index])} rpm`],
    ['gg-lat', latNow], ['ggtab-lat', latNow], ['gg-long', longNow], ['ggtab-long', longNow]];
  for (const [id, text] of dash) {
    const v = document.getElementById(id);
    if (v && v.textContent !== text) v.textContent = text;
  }
  // the map of the line driven, around the record drawn
  RP.map = mapAround(R.cols, mo.index, frame, { radius: RP.mapRadius, box: mapBoxPx() }); // round 141: told the box's size
  drawMap();
  // the g-g chart: the pieces the time passed since the last moment are marked as shown, drawn or not
  const gg = ggState(R.cols);
  const [first, last] = ggSpan(gg.time ?? R.time, R.time, R.cols.t[0], gg.pts.step, gg.pts.lat.length);
  for (let p = first; p <= last; p++) if (!gg.seen[p] && Number.isFinite(gg.pts.lat[p])) markGG(gg, p); // the stage's pieces only
  gg.time = R.time;
  gg.index = mo.index;
  drawGG();
  // the sideways chart, the same way
  const sl = slideState(R.cols);
  const [sFirst, sLast] = ggSpan(sl.time ?? R.time, R.time, R.cols.t[0], sl.pts.step, sl.pts.side.length);
  for (let p = sFirst; p <= sLast; p++) if (!sl.seen[p] && Number.isFinite(sl.pts.side[p])) markSlide(sl, p); // the stage's pieces only
  sl.time = R.time;
  sl.index = mo.index;
  drawSlide();
  // round 99: the suspension chart, the same way, with each wheel's travel now
  const su = suspState(R);
  const [uFirst, uLast] = ggSpan(su.time ?? R.time, R.time, R.cols.t[0], su.step, su.starts.length - 1);
  for (let p = uFirst; p <= uLast; p++) markSusp(su, p); // a piece marked already: markSusp leaves it
  su.time = R.time;
  su.now = WHEELS.map(([w, side]) => mo.wheels.find(x => x.w === w && x.side === side).travel);
  drawSusp();
}

/** Longitudinal g as shown: two decimals with a sign, a plain 0.00 for zero. */
function longText(v) {
  const r = Number(v.toFixed(2));
  return r === 0 ? '0.00' : signed(r, 2);
}
// the last lateral g latText gave, in hundredths with the side's sign, and its text: looked up again only when it changed
const latLast = { c: null, text: '' };
/** Lateral g as shown: two decimals and the side the car turns to, a plain 0.00 under 0.005. */
function latText(v) {
  const c = Math.round(Math.abs(v) * 100);
  if (c === 0) return '0.00';
  const signedC = v > 0 ? c : -c;
  if (latLast.c !== signedC) {
    latLast.c = signedC;
    latLast.text = v > 0 ? tr('{0} L', (c / 100).toFixed(2)) : tr('{0} R', (c / 100).toFixed(2));
  }
  return latLast.text;
}

/** Round 104: the rooms of the g values on the G chart (its row and its tab), as CSS widths: each as wide as its longest
 *  text in the page's language, counted with charUnits (a wide character is two), so nothing moves while they change. */
function gRooms() {
  const units = texts => `${Math.max(...texts.map(charUnits))}ch`;
  return { lat: units([tr('{0} L', '0.00'), tr('{0} R', '0.00')]), long: units(['+0.00', '−0.00']) };
}

// The words and numbers drawn on the charts' canvases: the page's sans-serif, with the fonts app.css gives wide characters
const CANVAS_FONT = `10px -apple-system,"Segoe UI",${wideFonts()},sans-serif`;

// ------------------------------------------------------------------ the g-g chart
//
// Lateral g across (a left turn on the left), longitudinal g up (braking down), the edge from
// ggScale of the run. Three layers: the whole stage as a faint cloud (the stage's pieces only, ggStagePoints), the pieces the playback has
// passed since the last clear, and the moment now. The first two are drawn onto offscreen canvases
// when they change (a piece is marked, the size or the theme changes), so a frame draws two images,
// the rings and one dot.

/** The chart's state for the run: the pieces (ggStagePoints: the stage's), the edge, the marks, the offscreen
 *  canvases and what they are drawn for. Made when the first moment is drawn. Drive round 147: `edge` is the run's own
 *  scale; `hand` the scale set with the mouse wheel (null: none), `wheelRest` the part of a notch the wheel has turned,
 *  `autoAt` the time of the last press of Auto. All in memory only: each run loaded starts with its own scale. */
function ggState(cols) {
  if (RP.gg?.cols === cols) return RP.gg;
  const pts = ggStagePoints(cols); // the stage's pieces only: the dot for now goes on outside it (gAt)
  return RP.gg = { cols, pts, edge: ggScale(pts), seen: new Uint8Array(pts.lat.length), time: null, index: 0,
    off: null, cloud: null, stale: true, cloudStale: true, hand: null, wheelRest: 0, autoAt: -Infinity };
}

/** Drive round 147: the chart's edge in force: the scale set by hand when there is one, else the run's own. */
function ggEdge(gg) {
  return gg.hand ?? gg.edge;
}

/** Drive round 147: the scale set by hand (an edge in g) or none (null: the run's own again), in the chart's state only.
 *  Auto shows while there is one. When the edge in force changes, both layers are drawn again and the chart at once (also
 *  while paused); the marks stay. */
function setGGHand(gg, hand) {
  const before = ggEdge(gg);
  gg.hand = hand;
  if (hand === null) gg.wheelRest = 0;
  showGGAuto();
  if (ggEdge(gg) === before) return;
  gg.stale = gg.cloudStale = true;
  drawGG();
}

/** Drive round 147: Auto shown only while a scale set by hand is in force; hidden, it does not keep the keyboard focus. */
function showGGAuto() {
  const btn = document.getElementById('ggauto');
  if (!btn) return;
  const on = typeof RP.gg?.hand === 'number';
  if (!on && document.activeElement === btn) btn.blur();
  btn.hidden = !on;
}

/** Drive round 147: the mouse wheel over the G chart's canvas (and over Auto, which lies on it), with a run loaded and the
 *  box open: the page does not scroll and the 3D view does not zoom (also at the two limits and for a part of a notch), and
 *  each whole notch moves the scale by 0.5 g (ggWheel, ggHandScale), from the scale shown. A notch that changes nothing
 *  (a limit) sets no hand scale. */
function ggWheelTurn(e) {
  const R = S.replay, box = document.getElementById('replayggbox');
  if (!R || !box || box.hidden) return;
  e.preventDefault();
  e.stopPropagation();
  const gg = ggState(R.cols), { steps, rest } = ggWheel(gg.wheelRest, e.deltaY, e.deltaMode);
  gg.wheelRest = rest;
  if (!steps) return;
  const edge = ggHandScale(ggEdge(gg), steps);
  if (edge !== ggEdge(gg)) setGGHand(gg, edge);
}

// Drive round 147: a double-click on the canvas this soon after a press of Auto is not a clear: its second click lands on
// the canvas once the button is hidden (ms; more than a double-click's time)
const GG_AUTO_QUIET_MS = 1000;

/** Drive round 147: Auto: the scale set by hand ends, the chart goes back to the run's own. */
function ggAuto(e) {
  const gg = RP.gg;
  if (!gg) return showGGAuto();
  gg.autoAt = e.timeStamp;
  setGGHand(gg, null);
}

const GG_DOT = 1.5; // the radius of a piece's dot (px)
/** Where a g value goes on a chart of W x H px with the edge `edge`: [x, y]. */
const ggXY = (lat, long, W, H, edge) => {
  const k = Math.min(W, H) / 2 / edge, [a, b] = ggClamp(lat, long, edge); // beyond the edge: on it
  return [W / 2 - a * k, H / 2 - b * k];
};

/** Piece p is shown from now on: marked, and added to the offscreen canvas when that is current. */
function markGG(gg, p) {
  gg.seen[p] = 1;
  const c = document.getElementById('replaygg');
  if (gg.stale || !gg.off || !c || c.offsetParent === null) { gg.stale = true; return; }
  const ctx = gg.off.getContext('2d');
  const [x, y] = ggXY(gg.pts.lat[p], gg.pts.long[p], gg.W, gg.H, ggEdge(gg));
  ctx.beginPath();
  ctx.arc(x, y, GG_DOT, 0, 2 * Math.PI);
  ctx.fill();
}

/** Double-click on the chart: the gathered dots are cleared (the dot for now stays). Drive round 147: not the double-click
 *  whose first click pressed Auto (GG_AUTO_QUIET_MS). */
function clearGG(e) {
  if (!RP.gg) return;
  if (e && e.timeStamp - RP.gg.autoAt < GG_AUTO_QUIET_MS) return;
  RP.gg.seen.fill(0);
  RP.gg.stale = true;
  drawGG();
}

/** The chart, at the moment last drawn. Does nothing while the box is hidden. */
function drawGG() {
  const c = document.getElementById('replaygg'), gg = RP.gg, R = S.replay;
  if (!c || !gg || !R || c.offsetParent === null) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  }
  const css = getComputedStyle(c), col = name => css.getPropertyValue(name).trim();
  const pts = gg.pts, edge = ggEdge(gg); // drive round 147: the edge in force
  // the two layers, rebuilt from the marks (or every piece) when stale or of another size
  const sized = k => gg[k] && gg[k].width === c.width && gg[k].height === c.height;
  const layer = (k, colour, alpha, each) => {
    const cv = gg[k] && sized(k) ? gg[k] : (gg[k] = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }));
    const x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = colour;
    x.globalAlpha = alpha;
    for (let p = 0; p < pts.lat.length; p++) {
      if (!each(p) || !Number.isFinite(pts.lat[p])) continue; // a piece outside the stage has no point
      const [px, py] = ggXY(pts.lat[p], pts.long[p], W, H, edge);
      x.beginPath();
      x.arc(px, py, GG_DOT, 0, 2 * Math.PI);
      x.fill();
    }
  };
  const whole = document.getElementById('ggwhole')?.checked;
  if (whole && (gg.cloudStale || !sized('cloud'))) { layer('cloud', col('--muted-text'), 0.2, () => true); gg.cloudStale = false; }
  if (gg.stale || !sized('off')) { layer('off', col('--fg-strong'), 0.7, p => gg.seen[p]); gg.stale = false; }
  gg.W = W; gg.H = H;
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  // the cross and the rings every 0.5 g, with their numbers
  ctx.strokeStyle = col('--line');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H);
  ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
  ctx.stroke();
  const k = Math.min(W, H) / 2 / edge;
  ctx.fillStyle = col('--muted-text');
  ctx.font = CANVAS_FONT;
  for (let g = 0.5; g <= edge + 1e-9; g += 0.5) {
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, g * k, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fillText(g.toFixed(1), W / 2 + 3, H / 2 - g * k + 10);
  }
  // the layers are in device pixels
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (whole && gg.cloud) ctx.drawImage(gg.cloud, 0, 0);
  if (gg.off) ctx.drawImage(gg.off, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // the moment now
  const now = gAt(R.cols, gg.index), [x, y] = ggXY(now.lat, now.long, W, H, edge);
  ctx.fillStyle = col('--accent');
  ctx.beginPath();
  ctx.arc(x, y, 3, 0, 2 * Math.PI);
  ctx.fill();
}

/** The chart's size, 'big' (300 px) or 'small' (150 px): the box, its button, and the choice kept. Round 141: both charts
 *  may be big when the view is tall enough for both (fitCharts); made big, this chart keeps its size and, when the two
 *  do not fit, the sideways chart is made small (and its kept size follows). */
function setGGSize(big, keep = true) {
  const box = document.getElementById('replayggbox'), btn = document.getElementById('ggsize');
  if (!box || !btn) return;
  box.classList.toggle('big', big);
  const label = big ? tr('Make the chart smaller') : tr('Make the chart bigger');
  btn.textContent = big ? '−' : '+';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  if (keep) localStorage.setItem(GG_SIZE_KEY, big ? 'big' : 'small');
  drawGG();
  if (big) fitCharts('gg', keep);
}

let chartsSeen = false; // fitCharts has measured the two boxes once: the page's start is over

/**
 * Drive round 141 part B: both charts may be big when the column of the two boxes, both big, fits in the view stage (the
 * rule is chartSizes': the page only measures and applies). The boxes are measured as they are (both big already: their bars
 * and lines and the big canvas the style sheet gives at this width) and the stage's height read; with both open and both big
 * and no room, one goes small and its kept size follows: the sideways chart, or the G chart when the sideways chart was
 * just made big or opened (`just`: 'gg' or 'slide'). A chart collapsed to its tab does not count. Nothing is made big here:
 * when the room comes back the sizes stay as they are. The first time the boxes are measured (the page's start, `just`
 * none) the kept sizes are left as they were, so a window that is too small this time does not change them. Called by
 * the two size buttons, when a chart is opened, and with fitHelps (readoutResized: the stage or a box changed size).
 */
function fitCharts(just = null, keep = true) {
  const gg = document.getElementById('replayggbox'), slide = document.getElementById('replayslidebox'), stage = document.querySelector('.viewstage');
  if (!gg || !slide || !stage || gg.hidden || slide.hidden) return;
  const need = { gg: gg.getBoundingClientRect().height, slide: slide.getBoundingClientRect().height }, stageH = stage.getBoundingClientRect().height;
  if (!need.gg || !need.slide || !stageH) return;
  if (!chartsSeen && just === null) keep = false;
  chartsSeen = true;
  const big = { gg: gg.classList.contains('big'), slide: slide.classList.contains('big') };
  const sizes = chartSizes({ stageH, need, open: { gg: true, slide: true }, big, just });
  if (sizes.gg !== big.gg) setGGSize(sizes.gg, keep);
  if (sizes.slide !== big.slide) setSlideSize(sizes.slide, keep);
}

// ------------------------------------------------------------------ the sideways chart
//
// The car's nose points up and sits at the bottom middle. A dot is at the slide angle (the direction
// the car really goes, from slideAt) and as far from the car as its sideways speed, in km/h. The chart
// is mirrored, so a slide in a left turn is on the left and one in a right turn on the right (see
// slideXY). Built like the g-g chart: the same three layers, the same
// offscreen canvases, the same marking of pieces. Under the canvas, the score of the stage.

/** The chart's state for the run: the pieces (slidePoints), the edge, the score, the marks, the
 *  offscreen canvases and what they are drawn for. Made when the first moment is drawn. The edge is
 *  worked out by drawSlide, for the size the chart is drawn at (W and H). */
function slideState(cols) {
  if (RP.slide?.cols === cols) return RP.slide;
  const pts = slidePoints(cols);
  return RP.slide = { cols, pts, edge: null, score: sidewaysScore(cols), seen: new Uint8Array(pts.side.length),
    time: null, index: 0, off: null, cloud: null, stale: true, cloudStale: true };
}

/** Where a speed goes on a sideways chart of W x H px with the edge `edge` (km/h of sideways speed): [x, y].
 *  The car is at the bottom middle. The dot is at the angle of the car's direction of travel from the nose
 *  (the slide angle) at the distance |side| from the car, so straight driving, at any speed, is at the car.
 *  The chart is mirrored: side is positive when the car goes to its left, so the nose points to the right of
 *  where the car goes and the dot is drawn on the right. In a slide that is the side of the turn: a left turn
 *  is on the left. A value beyond the picture goes on its border, backwards on the base line. */
const slideXY = (side, ahead, W, H, edge) => {
  const cx = W / 2, cy = H - 14, k = (cy - 8) / edge;
  const sx = Number.isFinite(side) ? side : 0, sy = Number.isFinite(ahead) ? ahead : 0;
  const h = Math.hypot(sx, sy), d = Math.abs(sx);
  const ux = h > 0 ? sx / h * d : 0, uy = h > 0 ? sy / h * d : 0;
  return [Math.max(2, Math.min(W - 2, cx + ux * k)), Math.max(2, Math.min(cy, cy - uy * k))];
};
/** The fan's height over the half width the picture offers, in slideXY's terms ((cy - 8) / (W / 2 - 2)): with
 *  the edge slideScale gives for it, no moment going forwards is clamped at a side border. */
const slideAspect = (W, H) => (H - 14 - 8) / (W / 2 - 2);

/** Piece p is shown from now on: marked, and added to the offscreen canvas when that is current. */
function markSlide(sl, p) {
  sl.seen[p] = 1;
  const c = document.getElementById('replayslide');
  if (sl.stale || !sl.off || !c || c.offsetParent === null) { sl.stale = true; return; }
  const ctx = sl.off.getContext('2d');
  const [x, y] = slideXY(sl.pts.side[p], sl.pts.ahead[p], sl.W, sl.H, sl.edge);
  ctx.beginPath();
  ctx.arc(x, y, GG_DOT, 0, 2 * Math.PI);
  ctx.fill();
}

/** Double-click on the chart: the gathered dots are cleared (the dot for now stays). */
function clearSlide() {
  if (!RP.slide) return;
  RP.slide.seen.fill(0);
  RP.slide.stale = true;
  drawSlide();
}

// the sideways chart's words under its base line, looked up once (turnWords)
let turnWordsSeen = null;
/** [left turn, right turn, left, right] in the language in force: the long words, and the short ones for a narrow chart. */
function turnWords() {
  if (!turnWordsSeen) turnWordsSeen = [tr('Left turn'), tr('Right turn'), tr('Left'), tr('Right')];
  return turnWordsSeen;
}

/** The sideways chart, at the moment last drawn. Does nothing while the box is hidden. */
function drawSlide() {
  const c = document.getElementById('replayslide'), sl = RP.slide, R = S.replay;
  if (!c || !sl || !R || c.offsetParent === null) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  }
  const css = getComputedStyle(c), col = name => css.getPropertyValue(name).trim();
  const { pts } = sl;
  // the edge, for the size drawn: worked out again when the size changes (the size button, a resize), and then
  // the rings, their numbers and both layers are drawn with it
  if (sl.W !== W || sl.H !== H) {
    sl.edge = slideScale(pts, slideAspect(W, H));
    sl.stale = sl.cloudStale = true;
  }
  const { edge } = sl;
  // the two layers, rebuilt from the marks (or every piece) when stale or of another size
  const sized = k => sl[k] && sl[k].width === c.width && sl[k].height === c.height;
  const layer = (k, colour, alpha, each) => {
    const cv = sl[k] && sized(k) ? sl[k] : (sl[k] = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }));
    const x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = colour;
    x.globalAlpha = alpha;
    for (let p = 0; p < pts.side.length; p++) {
      if (!each(p) || !Number.isFinite(pts.side[p])) continue; // a piece outside the stage has no point
      const [px, py] = slideXY(pts.side[p], pts.ahead[p], W, H, edge);
      x.beginPath();
      x.arc(px, py, GG_DOT, 0, 2 * Math.PI);
      x.fill();
    }
  };
  const whole = document.getElementById('slidewhole')?.checked;
  if (whole && (sl.cloudStale || !sized('cloud'))) { layer('cloud', col('--muted-text'), 0.2, () => true); sl.cloudStale = false; }
  if (sl.stale || !sized('off')) { layer('off', col('--fg-strong'), 0.7, p => sl.seen[p]); sl.stale = false; }
  sl.W = W; sl.H = H;
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  // the base line, a half ring at every ring step of sideways speed with its number, a ray every 15 degrees (0 is the middle line)
  const cx = W / 2, cy = H - 14, k = (cy - 8) / edge, R0 = edge * k;
  ctx.strokeStyle = col('--line');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, cy); ctx.lineTo(W, cy);
  ctx.stroke();
  ctx.fillStyle = col('--muted-text');
  ctx.font = CANVAS_FONT;
  const ring = slideRing(edge);
  for (let v = ring; v <= edge + 1e-9; v += ring) {
    ctx.beginPath();
    ctx.arc(cx, cy, v * k, Math.PI, 2 * Math.PI);
    ctx.stroke();
    ctx.fillText(String(v), cx + 3, cy - v * k + 10);
  }
  ctx.beginPath();
  for (let a = -75; a <= 75; a += 15) {
    if (a === 0) { ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - R0); continue; }
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx - Math.sin(a * Math.PI / 180) * R0, cy - Math.cos(a * Math.PI / 180) * R0);
  }
  ctx.stroke();
  // the ray labels, just inside the outer ring, or where the ray leaves the box when that comes first
  const labels = W >= 200 ? [15, 30, 45] : [30];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const m of labels) for (const a of [-m, m]) {
    const text = `${m}°`, half = ctx.measureText(text).width / 2 + 2, sin = Math.sin(a * Math.PI / 180);
    const d = Math.min(R0 - 10, (cx - half) / Math.abs(sin));
    ctx.fillText(text, cx - sin * d, cy - Math.cos(a * Math.PI / 180) * d);
  }
  // under the base line: a slide in a left turn is on the left; shorter words when the long ones would come
  // nearer than 6 px to the car's triangle (it reaches 4 px each side of the middle), measured as they are drawn,
  // in the language in force
  ctx.textBaseline = 'alphabetic';
  const [leftTurn, rightTurn, left, right] = turnWords();
  const wide = Math.max(ctx.measureText(leftTurn).width, ctx.measureText(rightTurn).width) > cx - 14;
  const names = wide ? [left, right] : [leftTurn, rightTurn];
  ctx.fillStyle = col('--muted-text');
  ctx.textAlign = 'left';
  ctx.fillText(names[0], 4, H - 3);
  ctx.textAlign = 'right';
  ctx.fillText(names[1], W - 4, H - 3);
  ctx.textAlign = 'start';
  // the layers are in device pixels
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (whole && sl.cloud) ctx.drawImage(sl.cloud, 0, 0);
  if (sl.off) ctx.drawImage(sl.off, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // the car, then the moment now
  ctx.fillStyle = col('--muted-text');
  ctx.beginPath();
  ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + 4, cy + 5); ctx.lineTo(cx - 4, cy + 5); ctx.closePath(); ctx.fill();
  const now = slideAt(R.cols, sl.index), [x, y] = slideXY(now.side, now.ahead, W, H, edge);
  ctx.fillStyle = col('--accent');
  ctx.beginPath();
  ctx.arc(x, y, 3, 0, 2 * Math.PI);
  ctx.fill();
  // the score of the stage: the text is set only when it changed
  const val = document.getElementById('slidescoreval'), text = sl.score ? String(sl.score.score) : '–';
  if (val && val.textContent !== text) val.textContent = text;
}

/** The sideways chart's size, 'big' (300 px) or 'small' (150 px): the box, its button, and the choice kept. Round 141: both
 *  charts may be big when the view is tall enough for both (fitCharts); made big, this chart keeps its size and, when the
 *  two do not fit, the G chart is made small (and its kept size follows). */
function setSlideSize(big, keep = true) {
  const box = document.getElementById('replayslidebox'), btn = document.getElementById('slidesize');
  if (!box || !btn) return;
  box.classList.toggle('big', big);
  const label = big ? tr('Make the chart smaller') : tr('Make the chart bigger');
  btn.textContent = big ? '−' : '+';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  if (keep) localStorage.setItem(SLIDE_SIZE_KEY, big ? 'big' : 'small');
  drawSlide();
  if (big) fitCharts('slide', keep);
}

/** The list of the slides next to the sideways score: open or closed, its button, and the choice kept. */
function setSlideList(open, keep = true) {
  const list = document.getElementById('slidelist'), btn = document.getElementById('slidelistbtn');
  if (!list || !btn) return;
  list.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = open ? '◂' : '▸';
  if (keep) localStorage.setItem(SLIDE_LIST_KEY, open ? 'open' : 'closed');
}

/** A chart open (its box) or collapsed (its tab), from a click on the tab or on the strip at the box's left side: the
 *  choice kept, the boxes and tabs shown as it says, the focus moved from the button that went to the one that came,
 *  and the opened chart drawn. Sends no event: the tab's click does. Round 99: any chart of CHARTS, by its name. */
function setChartOpen(name, open) {
  const [tab, strip, key, draw] = CHARTS[name];
  const moveFocus = document.activeElement === document.getElementById(open ? tab : strip);
  CHART_OPEN[name] = open;
  localStorage.setItem(key, open ? 'shown' : 'hidden');
  showCharts();
  if (open && (name === 'gg' || name === 'slide')) fitCharts(name); // round 141: the chart just opened stays as kept when both do not fit
  if (moveFocus) document.getElementById(open ? strip : tab)?.focus();
  if (open) draw();
}

/** Each chart's box when open, its tab when collapsed; neither while no run is loaded (round 99: the suspension
 *  chart's too). */
function showCharts() {
  const on = Boolean(S.replay);
  $('#replayggbox').hidden = !(on && CHART_OPEN.gg);
  $('#ggtab').hidden = !(on && !CHART_OPEN.gg);
  $('#replayslidebox').hidden = !(on && CHART_OPEN.slide);
  $('#slidetab').hidden = !(on && !CHART_OPEN.slide);
  $('#replaysuspbox').hidden = !(on && CHART_OPEN.susp);
  $('#susptab').hidden = !(on && !CHART_OPEN.susp);
  // round 101: a chart collapsed or hidden takes its tooltip with it
  for (const name of ['gg', 'slide', 'susp']) if ($(`#replay${name}box`).hidden) hideChartTip(name);
}

/** The texts of the row at place k (0 = the best) for a slide that starts at `start` seconds (fillSlideList: the stage
 *  clock's, or from the run's start without one): [the place, the start as m:ss (the player's clock without its
 *  thousandths; '–' when there is no time, NaN: the stage clock has none at that record), the score rounded]. */
const slideRowTexts = (k, start, score) => [String(k + 1), start >= 0 ? clockText(start).slice(0, -4) : '–', String(Math.round(score))];

/** The list of every slide of the stage that slides ranks (all of them, not only the 7 the map and the timeline
 *  mark), best first: a heading, then one row per slide with its place, its start and its score; a click on a row
 *  jumps to its start. The start is the stage time at the slide's first record, the time the player's stage clock
 *  shows after that click; a run without a stage clock shows the time from its start. Filled once per loaded run,
 *  after S.replay.stage is made. */
function fillSlideList(cols) {
  const list = document.getElementById('slidelist');
  if (!list) return;
  const best = slides(cols, Infinity);
  const times = S.replay?.stage?.times; // the stage clock of each record, or null
  list.replaceChildren(h('div', { class: 'slidelisthead' }, tr('Slides')),
    ...(best.length ? best.map((s, k) => {
      const [place, start, score] = slideRowTexts(k, times ? times[s.from] : cols.t[s.from] - cols.t[0], s.score);
      return h('button', { type: 'button', class: 'sliderow', title: tr('Jump to the start of this slide'), onclick: () => { trackEvent('setups-slide-jump'); jumpToSlide(cols.t[s.from]); } },
        h('span', { class: 'place' }, place), h('span', {}, start), h('span', { class: 'score' }, score));
    }) : [h('div', { class: 'slidenone' }, tr('No slides in this stage.'))]));
}

/** A row of the list: the replay time goes to time t, within the run, as a click on the map's line does.
 *  Playing goes on, or stays paused. */
function jumpToSlide(t) {
  const R = S.replay;
  if (!R) return;
  R.time = Math.max(R.cols.t[0], Math.min(R.cols.t[R.cols.n - 1], t));
  RP.dirty = true;
  updateReplayControls();
}

// ------------------------------------------------------------------ round 99: the suspension chart
//
// Four bars standing, compression up, laid out as the car seen from above with its nose up: front left and front right
// in the top row, rear left and rear right under them, the left wheels on the left. Each bar runs from its droop end to
// its bump end with the stops' zones shaded and a thin mark at rest, as the main panel's standing bars (standingBar). It
// is cut into rows one dot high, and in each row the dots are piled outward from the bar's middle line, as many as the
// time the wheel spent at that height (travelTimes, travelDots): one dot is the same time in the four bars of a layer,
// each layer with its own unit (the part played fills its bars as the whole stage does). Built like the G chart: the whole stage faint, the part played since the last clear bright, the line of each
// wheel now over them, the same marking of pieces (ggSpan); the bars and their words on a third offscreen canvas, so a
// frame draws three images and four lines. Only while a run is loaded; without one its box and tab stay hidden and
// nothing of it is worked out.

/**
 * Round 99: the suspension chart's drawing on a canvas of W x H px. Room for the words: Front over the top row and Rear
 * under the bottom row (top), L and R at the sides (side). The dots' pitch and radius, bigger on a chart 200 px wide or
 * more (the big size). Each bar is half the width the words leave, less a gap, and a whole number of rows high (one dot
 * pitch each); most: the dots that fit across it. -> { pitch, r, rows, most, barW, barH, bars: in WHEELS' order, each
 * bar's top left corner { x, y } }
 */
const suspLayout = (W, H) => {
  const side = 12, top = 14, colGap = 12, rowGap = 10, big = W >= 200;
  const pitch = big ? 4 : 3, r = big ? 1.5 : 1;
  const barW = Math.floor((W - 2 * side - colGap) / 2);
  const rows = Math.max(1, Math.floor((H - 2 * top - rowGap) / 2 / pitch)), barH = rows * pitch;
  const most = Math.max(1, Math.floor((barW - 2 * r) / pitch) + 1);
  const y0 = Math.round((H - 2 * barH - rowGap) / 2);
  // the left wheels (side 1) in the left column, the front axle in the top row
  const bars = WHEELS.map(([w, s]) => ({ x: s > 0 ? side : W - side - barW, y: w === 'front' ? y0 : y0 + barH + rowGap }));
  return { pitch, r, rows, most, barW, barH, bars };
};

/** Round 101: the inverse of drawSusp's places, for the tooltip: the bar of suspLayout's L that the place (x, y) is on (k,
 *  in WHEELS' order) and the share of that bar's length from its droop end (s, 0 at its bottom edge, 1 at its top edge),
 *  or null off the bars. */
const suspAt = (L, x, y) => {
  const k = L.bars.findIndex(b => x >= b.x && x <= b.x + L.barW && y >= b.y && y <= b.y + L.barH);
  return k < 0 ? null : { k, s: 1 - (y - L.bars[k].y) / L.barH };
};

/** Round 99: the chart's state for the replay built last: each wheel's bar (standingBar, for the setup it was built
 *  with) and its ends, the pieces (ggPieceStarts) and their marks. The counts (the whole stage's and the part played's),
 *  the dots' unit and the layers are worked out by drawSusp, for the size it is drawn at. Made when the first moment is
 *  drawn, and again after rebuildReplay (which drops it). */
function suspState(R) {
  if (RP.susp?.replay === R.replay) return RP.susp;
  const { step, starts } = ggPieceStarts(R.cols), bars = WHEELS.map(([w]) => standingBar(w));
  return RP.susp = { replay: R.replay, cols: R.cols, travel: R.replay.travel, bars, ends: bars.map(b => b.ends), step, starts,
    seen: new Uint8Array(starts.length - 1), time: null, now: null, L: null, W: 0, H: 0, rows: 0, whole: null, played: null,
    unit: 0, playedUnit: 0, drawn: null, base: null, cloud: null, off: null, baseStale: true, cloudStale: true, stale: true, marked: false };
}

/** Round 99: piece p is shown from now on: marked, and its records counted into the part played once the counts exist
 *  (drawSusp makes them from the marks, at its first draw and for a size with other rows); drawSusp draws the rows it
 *  changed. Fix 1: a piece already marked is left as it is, so none is counted twice, whoever calls. */
function markSusp(st, p) {
  if (st.seen[p]) return;
  st.seen[p] = 1;
  if (!st.played) return;
  travelTimes(st.cols, st.travel, st.ends, st.rows, st.starts[p], st.starts[p + 1] - 1, st.played);
  st.marked = true;
}

/** Round 99: double-click on the chart: the part played is cleared (the whole stage and the lines now stay). Fix 1: its
 *  layer stale, so its unit is worked out again from nothing played (0) when it is drawn. */
function clearSusp() {
  const st = RP.susp;
  if (!st) return;
  st.seen.fill(0);
  if (st.played) for (const a of st.played) a.fill(0);
  st.stale = true;
  drawSusp();
}

/** Round 99: the chart, at the moment last drawn. Does nothing while the box is hidden. */
function drawSusp() {
  const c = document.getElementById('replaysusp'), st = RP.susp, R = S.replay;
  if (!c || !st || !R || c.offsetParent === null) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  }
  // a run that does not fit the setup: greyed, as the graphical panel's values are (app.css); not for the brake bias alone
  const off = setupOff(R.check), box = c.parentElement;
  if (box.classList.contains('offsetup') !== off) box.classList.toggle('offsetup', off);
  const css = getComputedStyle(c), col = name => css.getPropertyValue(name).trim();
  // the drawing for the size, worked out again when the size changes; the counts with it when its rows did (the whole
  // stage, and the part played from the marks); the whole stage's unit (the part played's is worked out with its layer)
  if (st.W !== W || st.H !== H) {
    const L = suspLayout(W, H);
    if (L.rows !== st.rows) {
      st.rows = L.rows;
      st.whole = travelTimes(st.cols, st.travel, st.ends, L.rows);
      st.played = Array.from({ length: 4 }, () => new Float64Array(L.rows));
      for (let p = 0; p < st.seen.length; p++) if (st.seen[p]) travelTimes(st.cols, st.travel, st.ends, L.rows, st.starts[p], st.starts[p + 1] - 1, st.played);
    }
    st.L = L; st.W = W; st.H = H;
    st.unit = travelDotUnit(st.whole, L.most);
    st.baseStale = st.cloudStale = st.stale = true;
  }
  const { L } = st;
  // an offscreen canvas of the chart's size, cleared, drawn on in CSS px
  const sized = k => st[k] && st[k].width === c.width && st[k].height === c.height;
  const fresh = k => {
    const cv = sized(k) ? st[k] : (st[k] = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }));
    const x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    return x;
  };
  // the n dots of row r of bar k, piled outward from its middle line; a share s of a bar's length (travelBar's) at y
  const dots = (x, k, r, n) => {
    const b = L.bars[k], mid = b.x + L.barW / 2, y = b.y + L.barH - (r + 0.5) * L.pitch;
    for (const o of pileOffsets(n)) {
      x.beginPath();
      x.arc(mid + o * L.pitch, y, L.r, 0, 2 * Math.PI);
      x.fill();
    }
  };
  const barY = (k, s) => L.bars[k].y + (1 - s) * L.barH;
  // the bars and their words: when stale (the size, the theme, a new state) or of another size
  if (st.baseStale || !sized('base')) {
    const x = fresh('base');
    st.bars.forEach(({ marks }, k) => {
      const b = L.bars[k], band = ([from, to]) => x.fillRect(b.x, barY(k, to), L.barW, barY(k, from) - barY(k, to));
      x.globalAlpha = 1;
      x.fillStyle = col('--line');
      x.fillRect(b.x, b.y, L.barW, L.barH);
      // the stops' zones and the mark at rest in the main panel's colours (app.css .readsvg)
      x.globalAlpha = 0.18;
      x.fillStyle = col('--accent-text');
      band(marks.droopZone);
      x.fillStyle = col('--warn-text');
      band(marks.bumpZone);
      x.globalAlpha = 0.6;
      x.fillStyle = col('--fg');
      x.fillRect(b.x, barY(k, marks.rest) - 0.5, L.barW, 1);
    });
    x.globalAlpha = 1;
    x.fillStyle = col('--muted-text');
    x.font = CANVAS_FONT;
    x.textAlign = 'center';
    x.textBaseline = 'alphabetic';
    x.fillText(tr('Front'), W / 2, L.bars[0].y - 4);
    x.fillText(tr('Rear'), W / 2, L.bars[2].y + L.barH + 11);
    x.textBaseline = 'middle';
    const cy = (L.bars[0].y + L.bars[2].y + L.barH) / 2;
    x.fillText(tr('L'), 6, cy);
    x.fillText(tr('R'), W - 6, cy);
    st.baseStale = false;
  }
  // the two layers of dots, each with its own unit: the whole stage (only while Whole stage is ticked) and the part
  // played, each row's count kept
  const layer = (k, colour, alpha, times, unit, kept) => {
    const x = fresh(k);
    x.fillStyle = colour;
    x.globalAlpha = alpha;
    for (let w = 0; w < 4; w++) for (let r = 0; r < L.rows; r++) {
      const n = travelDots(times[w][r], unit, L.most);
      if (kept) kept[w * L.rows + r] = n;
      dots(x, w, r, n);
    }
  };
  const offLayer = () => {
    st.drawn = new Uint16Array(4 * L.rows);
    layer('off', col('--fg-strong'), 0.7, st.played, st.playedUnit, st.drawn);
  };
  const whole = document.getElementById('suspwhole')?.checked;
  if (whole && (st.cloudStale || !sized('cloud'))) { layer('cloud', col('--muted-text'), 0.35, st.whole, st.unit); st.cloudStale = false; }
  if (st.stale || !sized('off')) {
    // fix 1: the part played's own unit, its busiest row over most, so that row just fills its bar
    st.playedUnit = travelDotUnit(st.played, L.most);
    offLayer();
    st.stale = st.marked = false;
  } else if (st.marked) {
    // pieces marked since: the unit worked out again from the part played. When the change of unit alone changes some
    // row's dots (a row's first dot included: from no unit, none has any), the layer is drawn again whole; else only the
    // rows whose dots changed, each cleared across its bar and drawn again
    const u = travelDotUnit(st.played, L.most), was = st.playedUnit;
    st.playedUnit = u;
    if (u !== was && st.played.some(rows => rows.some(t => travelDots(t, u, L.most) !== travelDots(t, was, L.most)))) {
      offLayer();
      st.marked = false;
    }
  }
  if (st.marked) {
    const x = st.off.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = col('--fg-strong');
    x.globalAlpha = 0.7;
    for (let w = 0; w < 4; w++) for (let r = 0; r < L.rows; r++) {
      const n = travelDots(st.played[w][r], st.playedUnit, L.most), i = w * L.rows + r;
      if (n === st.drawn[i]) continue;
      st.drawn[i] = n;
      x.clearRect(L.bars[w].x, L.bars[w].y + L.barH - (r + 1) * L.pitch, L.barW, L.pitch);
      dots(x, w, r, n);
    }
    st.marked = false;
  }
  const ctx = c.getContext('2d');
  // the layers are in device pixels
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(st.base, 0, 0);
  if (whole && st.cloud) ctx.drawImage(st.cloud, 0, 0);
  if (st.off) ctx.drawImage(st.off, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // the line of each wheel now, held 1 px inside its bar's ends as the main panel's are
  if (!st.now) return;
  ctx.fillStyle = col('--accent');
  st.bars.forEach(({ stops, rest }, k) => {
    if (!Number.isFinite(st.now[k])) return;
    const b = L.bars[k], y = barY(k, travelBar(stops, rest, st.now[k], rest).now);
    ctx.fillRect(b.x, Math.max(b.y + 1, Math.min(b.y + L.barH - 1, y)) - 1, L.barW, 2);
  });
}

/** Round 99: the suspension chart's size, 'big' or 'small' as the G chart's: the box, its button, and the choice kept.
 *  It stands in another column than the G chart and the sideways chart, so it is big or small on its own. */
function setSuspSize(big, keep = true) {
  const box = document.getElementById('replaysuspbox'), btn = document.getElementById('suspsize');
  if (!box || !btn) return;
  box.classList.toggle('big', big);
  const label = big ? tr('Make the chart smaller') : tr('Make the chart bigger');
  btn.textContent = big ? '−' : '+';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  if (keep) localStorage.setItem(SUSP_SIZE_KEY, big ? 'big' : 'small');
  drawSusp();
}

// ------------------------------------------------------------------ round 101: the value under the mouse on the charts
//
// One small box over the view (#charttip, made once in layout, the last child of the stage), shown while the mouse is over
// a chart's drawing and the chart has a value at that place: the G chart, the sideways chart, the suspension chart, and the
// car of the main panel. Its text is the value of the place, by the mapping the chart draws with, inverted
// (ggPlace, slidePlace, suspAt with travelAtShare, carAt's front and left). It follows the mouse (pointermove, a mouse
// only); its text is written only when it changed. The box lets the pointer through (app.css .charttip) and nothing here
// stops an event or keeps its default, so a click, a double-click or the wheel reaches the chart as before. Hidden when
// the mouse leaves, when the chart is collapsed or hidden (showCharts, setReadoutOpen), and when the replay closes.

const TIP_GAP = 10; // px between the mouse and the tooltip's nearer corner
// the chart whose value the tooltip shows now ('gg', 'slide', 'susp', 'car'), null while it is hidden
let tipOwner = null;
// drive round 163: where #charttip stands in the stage now: [left, top, width, height] in px; null while it is hidden
let tipBox = null;
// the three charts' canvases, by id: the chart each one is
const TIP_CHARTS = { replaygg: 'gg', replayslide: 'slide', replaysusp: 'susp' };
// round 101: each suspension bar's wheel as the tooltip names it, in WHEELS' order: the same letters in every language
const WHEEL_LETTERS = { 'front 1': 'FL', 'front -1': 'FR', 'rear 1': 'RL', 'rear -1': 'RR' };

/** Round 101: where the tooltip of w x h px goes in the stage of W x H px, the mouse at (x, y) from the stage's top left
 *  corner: TIP_GAP right of the mouse and TIP_GAP above it; on the mouse's other side where it would leave the stage on
 *  that side, and then held inside the stage. -> [left, top] */
const tipPlace = (x, y, w, h, W, H) => {
  const left = x + TIP_GAP + w <= W ? x + TIP_GAP : x - TIP_GAP - w, top = y - TIP_GAP - h >= 0 ? y - TIP_GAP - h : y + TIP_GAP;
  return [Math.max(0, Math.min(W - w, left)), Math.max(0, Math.min(H - h, top))];
};

/** Round 101: the tooltip shown with `text` for the chart `owner`, at the mouse (clientX, clientY). */
function showChartTip(owner, text, clientX, clientY) {
  const tip = document.getElementById('charttip'), stage = tip?.parentElement;
  if (!tip || !stage) return;
  tipOwner = owner;
  carCursor(owner === 'car');
  if (tip.textContent !== text) tip.textContent = text;
  if (tip.hidden) tip.hidden = false;
  const s = stage.getBoundingClientRect();
  const [left, top] = tipPlace(clientX - s.left, clientY - s.top, tip.offsetWidth, tip.offsetHeight, s.width, s.height);
  tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  tipBox = [Math.round(left), Math.round(top), tip.offsetWidth, tip.offsetHeight]; // drive round 163: where the help box stands under it
}

/** Round 101: the tooltip hidden: whoever shows it (no owner given), or only while the chart `owner` shows it. */
function hideChartTip(owner = null, keepHelp = false) {
  if (!keepHelp && (owner === null || owner === 'car')) hideChartHelp(); // drive round 163: the car's hover is the tooltip and the help box
  if (tipOwner === null || (owner !== null && owner !== tipOwner)) return;
  tipOwner = null;
  carTipPlace = null; // round 105
  tipBox = null;
  carCursor(keepHelp && helpKey !== null); // drive round 163: the arrow stays while the help box shows
  const tip = document.getElementById('charttip');
  if (tip) tip.hidden = true;
}

/** Fix 1 of round 101 (amendment): the normal arrow over the panel's car while its tooltip shows, as over the charts,
 *  not the 3D view's hand that the view under the panel has: a class on the view (app.css #view.overcar), set and
 *  cleared with the car's tooltip (showChartTip, hideChartTip), written only when it changes. A press still shows the
 *  grabbing hand (#view:active comes after it in the sheet), and a move with a button held hides the tooltip and so
 *  clears it. */
function carCursor(on) {
  const view = document.getElementById('view');
  if (view && view.classList.contains('overcar') !== on) view.classList.toggle('overcar', on);
}

/** Round 101: the text of the chart `name` ('gg', 'slide' or 'susp') at the place (x, y) px of its canvas, for the size
 *  it was last drawn at; null where it has no value there (or is not drawn). */
function chartTipText(name, x, y) {
  if (name === 'gg') {
    const gg = RP.gg, p = gg?.W ? ggPlace(x, y, gg.W, gg.H, ggEdge(gg)) : null;
    return p ? tr('{0} / {1}', latText(p.lat), longText(p.long)) : null;
  }
  if (name === 'slide') {
    const sl = RP.slide, p = sl?.edge ? slidePlace(x, y, sl.W, sl.H, sl.edge) : null;
    if (!p) return null;
    // fix 1: the side decided on the angle shown: a shown 0° is L (the tie's ruling), R only to the right and not 0
    const deg = Math.round(Math.abs(p.angle));
    return tr('{0}° {1} / {2} km/h', deg, deg > 0 && p.angle > 0 ? tr('R') : tr('L'), Math.round(p.speed));
  }
  // the suspension chart: with a run loaded, over a bar only
  const st = RP.susp, at = S.replay && st?.L ? suspAt(st.L, x, y) : null;
  if (!at) return null;
  const { rest, ends } = st.bars[at.k], [w, side] = WHEELS[at.k];
  return `${WHEEL_LETTERS[`${w} ${side}`]} ${travelText((travelAtShare(ends, at.s) - rest) * 1000)}`;
}

/** Round 101: the car's tooltip for the shares on the front tyres and on the left tyres: for each axis only the larger
 *  share, on the side the place is on, in whole percents that add up to 100 as the weight bars' numbers (shareTexts);
 *  at exactly 50 %, Front and Left. */
function carTipText(front, left) {
  const f = Math.round(100 * front), l = Math.round(100 * left);
  return tr('{0} {1}% / {2} {3}%', f >= 50 ? tr('Front') : tr('Rear'), f >= 50 ? f : 100 - f, l >= 50 ? tr('Left') : tr('Right'), l >= 50 ? l : 100 - l);
}

/** Round 101: the car's tooltip at the mouse (clientX, clientY): only with the main panel in the box
 *  and shown, and the mouse inside the car body's rectangle; the place in the drawing from the body's own rectangle on
 *  screen. -> the text, or null */
function carTipAt(clientX, clientY) {
  const parts = readoutKept;
  if (!parts?.shape || parts.layout === null || document.getElementById('readout')?.hidden) return null;
  const r = parts.shape.body.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const x = PANEL.carX + (clientX - r.left) * PANEL.carW / r.width, y = PANEL.carY + (clientY - r.top) * PANEL.carH / r.height;
  // round 103: while a run is loaded, over a wheel's block grown by WHEEL_TIP_PX on every side (in the drawing's px),
  // the wheel's letters and its spin or lock at the moment drawn (updatePanel keeps it), in place of the car's
  // round 105: only while the panel has a slip for it (a number, NaN for in the air, or null for a run without slipRatio); none yet: the car's tooltip
  const k = S.replay ? wheelAt(x, y) : -1;
  carTipOnWheel = k >= 0 && parts.shape.slip[k] !== undefined;
  // a run without slipRatio (null): the letters alone, no spin or lock part
  if (carTipOnWheel) return parts.shape.slip[k] === null ? WHEEL_LETTERS[WHEELS[k].join(' ')]
    : `${WHEEL_LETTERS[WHEELS[k].join(' ')]} ${slipText(parts.shape.slip[k])}`;
  if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
  return carTipText(carAt.front(x), carAt.left(y));
}

// round 103: how far round a wheel's block its tooltip shows (px of the drawing)
const WHEEL_TIP_PX = 2;
/** Round 103: the wheel (WHEELS' index) whose block, grown by WHEEL_TIP_PX on every side, holds the place (x, y) of the
 *  drawing; -1 for none. */
function wheelAt(x, y) {
  return WHEELS.findIndex((_, k) => {
    const b = wheelBox(k), m = WHEEL_TIP_PX;
    return x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
  });
}

// round 103: where the mouse was when the car's tooltip was last shown (carTipMove), for carTipAgain; round 105: only
// when it was on a wheel (carTipAt says so in carTipOnWheel), the one text that changes under a still mouse; null: else,
// and cleared when the tooltip hides and when the replay closes
let carTipPlace = null, carTipOnWheel = false;
/** Round 103: the moment drawn changed (drawMoment) with the car's tooltip showing: its text again at the same place, so
 *  a wheel's tooltip follows the run as it plays under a still mouse; written only when it changed. */
function carTipAgain() {
  if (tipOwner !== 'car' || !carTipPlace) return; // round 105: no place kept unless over a wheel: no layout read
  const text = carTipAt(...carTipPlace);
  if (text === null) hideChartTip('car');
  else if (text !== document.getElementById('charttip')?.textContent) {
    showChartTip('car', text, ...carTipPlace);
    placeChartHelp(); // its size changed: the help box stands under it again
  }
}

/** Round 101: the mouse moved on a chart's canvas (its pointermove): its value there shown, or the tooltip hidden. Fix 1:
 *  the place scaled from the canvas's box on screen to the size the chart was last drawn at (its state's W and H, as
 *  drawGG, drawSlide and drawSusp keep them), on both axes, so the value is the one drawn there also when the box was
 *  resized before the next draw. Not drawn yet, or a box of no size: no value. */
function chartTipMove(e) {
  if (e.pointerType !== 'mouse') return;
  const c = e.currentTarget, name = TIP_CHARTS[c.id], r = c.getBoundingClientRect(), d = { gg: RP.gg, slide: RP.slide, susp: RP.susp }[name];
  const text = d?.W && d?.H && r.width && r.height
    ? chartTipText(name, (e.clientX - r.left) * d.W / r.width, (e.clientY - r.top) * d.H / r.height) : null;
  if (text === null) hideChartTip(name);
  else showChartTip(name, text, e.clientX, e.clientY);
}

/** Round 101: the mouse left a chart's canvas: its tooltip hidden. */
function chartTipLeave(e) {
  hideChartTip(TIP_CHARTS[e.currentTarget.id]);
}

/** Round 101: the mouse moved on the view stage: the car's tooltip. The main panel lets the pointer through to the 3D view,
 *  so over the car the view is the event's target, as for the car's double-click (trailDoubleClick); with nothing between
 *  the mouse and the view, and no button held (a drag of the view passing over the car shows nothing). */
function carTipMove(e) {
  if (e.pointerType !== 'mouse') return;
  const over = e.target?.id === 'view' && !e.buttons;
  const text = over ? carTipAt(e.clientX, e.clientY) : null;
  const help = over ? helpAt(e.clientX, e.clientY) : null; // drive round 163: the help box's element under the mouse
  if (text === null) hideChartTip('car', help !== null);
  else {
    showChartTip('car', text, e.clientX, e.clientY);
    carTipPlace = carTipOnWheel ? [e.clientX, e.clientY] : null;
  }
  helpMove(help, e.clientX, e.clientY);
}

// ------------------------------------------------------------------ drive round 163: the help box on the panel of values
//
// A second small box in the stage (#charthelp, beside #charttip): over a part of the panel of values (a bar, its number or
// its light, the car, a weight bar, the pedal bars, a column head of the details, the anti-roll bars' line) the mouse
// waits HELP_TIP_DELAY_MS on the same element, and the box shows what the help panel's ? says of it, from the same
// sentences (readoutTexts). Moves inside the element neither restart nor cancel the wait. While the box shows, another
// element changes its text at once. Everything that hides it also ends a running wait (hideChartHelp). It lets the
// pointer through (app.css .charthelp). Its place: placeChartHelp. A press on the stage (chartHelpPress), a fold, a new drawing and a run loaded or closed hide it too.

const HELP_TIP_DELAY_MS = 500;
// the element whose help shows now (its key), and the part of the panel it is in ('main' or 'details'); null: none
let helpKey = null, helpPart = null;
// the wait running: { key, part, help, at: [clientX, clientY], timer }; null: none
let helpWait = null;
const HELP_GAP = 2; // px between #charttip and the help box under it

/** The element of the panel of values under the mouse (clientX, clientY), first match of the table of the help box:
 *  { key, part, title, paras }: title the wheel's name (a text) or null, paras a function of the panel's sentences (worked out
 *  only when the text is shown), or null. The mouse is tested against the box of the whole panel first (one rectangle);
 *  an element that has no size on screen is never hit. Needs the panel in the box and shown, as carTipAt. */
function helpAt(x, y) {
  const parts = readoutKept, box = document.getElementById('readout');
  if (!parts?.shape || parts.layout === null || box?.hidden) return null;
  const all = box.getBoundingClientRect();
  if (x < all.left || x > all.right || y < all.top || y > all.bottom) return null;
  const shape = parts.shape, look = panelWords();
  const inside = (el, grow = 0) => {
    const r = el?.getBoundingClientRect();
    return Boolean(r && r.width && r.height && x >= r.left - grow && x <= r.right + grow && y >= r.top - grow && y <= r.bottom + grow);
  };
  const name = (w, side) => look.names[w][side > 0 ? 0 : 1];
  const bar = k => shape.bars[k.join(' ')];
  // 1 a bar's light, its circle grown 2 px; 2 a bar's number; 3 a bar's track
  for (const [w, side] of WHEELS) for (const kind of ['bump', 'droop']) {
    if (inside(bar([w, side]).lights?.[kind], 2)) return { key: `light ${w} ${side} ${kind}`, part: 'main', title: name(w, side), paras: T => [T.lights[kind]] };
  }
  for (const [w, side] of WHEELS) if (inside(bar([w, side]).num)) return { key: `num ${w} ${side}`, part: 'main', title: name(w, side), paras: T => [T.suspension] };
  for (const [w, side] of WHEELS) if (inside(bar([w, side]).track)) return { key: `bar ${w} ${side}`, part: 'main', title: name(w, side), paras: T => [T.travelBar, T.stiffBar] };
  // 4 a wheel block of the car, where #charttip shows its spin or lock, or off the car's body
  const r = shape.body.getBoundingClientRect(), sized = Boolean(r.width && r.height);
  const onBody = sized && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  if (sized) {
    const k = wheelAt(PANEL.carX + (x - r.left) * PANEL.carW / r.width, PANEL.carY + (y - r.top) * PANEL.carH / r.height);
    if (k >= 0 && ((S.replay && shape.slip[k] !== undefined) || !onBody)) return { key: 'wheels', part: 'main', title: null, paras: T => [T.wheels] };
  }
  // 5 the pedal bars, only while they have a size (shown), the rectangle round both
  const [a, b] = (parts.pedals?.tracks ?? []).map(t => t.getBoundingClientRect());
  if (a?.width && b?.width && x >= Math.min(a.left, b.left) && x <= Math.max(a.right, b.right) && y >= Math.min(a.top, b.top) && y <= Math.max(a.bottom, b.bottom)) {
    return { key: 'pedals', part: 'main', title: null, paras: T => [T.pedals] };
  }
  // 6 the weight bar under the car and its two numbers, 7 the one beside it
  if ([shape.longTrack, shape.num.rear, shape.num.front].some(el => inside(el))) return { key: 'long', part: 'main', title: null, paras: () => [look.longTip] };
  if ([shape.latTrack, shape.num.left, shape.num.right].some(el => inside(el))) return { key: 'lat', part: 'main', title: null, paras: () => [look.latTip] };
  // 8 the car's body: the weight, and with a run the smoothing, and with Trail ticked the double-click
  if (onBody) {
    const run = Boolean(S.replay), trail = run && TRAIL_SHOW.trail;
    return { key: `car ${run ? 'run' : 'rest'} ${trail ? 'trail' : 'bare'}`, part: 'main', title: null,
      paras: T => [T.weightDot, ...(run ? [sentences(T.smoothed, ...(trail ? [T.clear] : []))] : [])] };
  }
  // 9 a column head of the details' table, 10 the anti-roll bars' line
  const heads = parts.cells?.heads ?? [];
  const column = heads.findIndex(th => inside(th));
  // drive round 164: the Spring head (0) and the stiffness head (1) show the text of the state the Spring only checkbox is in, each state with a key of its own
  // amendment 7: the Tyre head (2) also shows how the columns add up, with a run or not, and one more sentence while Spring only is ticked
  const ticked = Boolean($('#springonly')?.checked), run = Boolean(S.replay);
  const own = column >= 0 && column <= 1 && ticked;
  if (column === 2) return { key: `head 2 ${run ? 'run' : 'rest'}${ticked ? ' own' : ''}`, part: 'details', title: null,
    paras: T => [T.tyre, sentences(T.tyreRest, ...(run ? [T.tyreReplay] : []), T.tyreMoves, T.dampers, ...(ticked ? [T.tyreOwn] : []))] };
  if (column >= 0) return { key: `head ${column}${own ? ' own' : ''}`, part: 'details', title: null,
    paras: T => [[own ? T.springOwnBox : T.spring, own ? T.springRateBox : T.wheelRate, T.tyre, T.stops, T.slip][column]] };
  if (inside(parts.cells?.arb)) return { key: 'arbs', part: 'details', title: null, paras: T => [T.arbs] };
  return null;
}

/** The help box's text for `help` (helpAt's), written as a title line when it has one and one paragraph each. */
function helpNodes(help) {
  const T = readoutTexts();
  return [...(help.title ? [h('p', { class: 'helptitle' }, help.title)] : []), ...help.paras(T).map(text => h('p', {}, text))];
}

/** The help box shows `help` (helpAt's) with the mouse at (clientX, clientY): its text written only when the element
 *  changed, then its place. */
function showChartHelp(help, clientX, clientY) {
  const box = document.getElementById('charthelp');
  if (!box?.parentElement) return;
  if (help.key !== helpKey) box.replaceChildren(...helpNodes(help));
  helpKey = help.key;
  helpPart = help.part;
  if (box.hidden) box.hidden = false;
  carCursor(true);
  placeChartHelp([clientX, clientY]);
}

/** Where the help box stands. Alone: tipPlace with its own size. With #charttip showing (the car, a wheel in a replay):
 *  its left edge level with the tooltip's, HELP_GAP px under it, or the same over it where it would leave the stage's
 *  bottom; held inside the stage. `at`: the mouse's place; none: the last one. */
let helpMouse = null;
function placeChartHelp(at = helpMouse) {
  const box = document.getElementById('charthelp'), stage = box?.parentElement;
  if (helpKey === null || !stage || !at) return;
  helpMouse = at;
  const s = stage.getBoundingClientRect(), w = box.offsetWidth, hh = box.offsetHeight;
  let left, top;
  if (tipOwner === 'car' && tipBox) {
    const [tl, tt, , th] = tipBox;
    left = tl;
    top = tt + th + HELP_GAP + hh <= s.height ? tt + th + HELP_GAP : tt - HELP_GAP - hh;
    left = Math.max(0, Math.min(s.width - w, left));
    top = Math.max(0, Math.min(s.height - hh, top));
  } else [left, top] = tipPlace(at[0] - s.left, at[1] - s.top, w, hh, s.width, s.height);
  box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

/** Drive round 163: a button went down on the stage: the help box hidden and its wait ended (#charttip is left as it is). */
function chartHelpPress() {
  hideChartHelp();
}

/** The help box hidden and any wait ended; with `part` ('details'), only when the box shows or waits for a text of that part. */
function hideChartHelp(part = null) {
  if (helpWait && (part === null || helpWait.part === part)) { clearTimeout(helpWait.timer); helpWait = null; }
  if (helpKey === null || (part !== null && part !== helpPart)) return;
  helpKey = null;
  helpPart = null;
  helpMouse = null;
  const box = document.getElementById('charthelp');
  if (box) box.hidden = true;
  carCursor(tipOwner === 'car');
}

/** The mouse moved on the stage: `help` is what helpAt found under it (null: nothing). Shown at once while the box shows
 *  (a new element changes its text with no wait); else a wait of HELP_TIP_DELAY_MS starts when the mouse comes onto an
 *  element and ends when it leaves it; the box then shows at the mouse's last place. */
function helpMove(help, clientX, clientY) {
  if (help === null) { hideChartHelp(); return; }
  if (helpKey !== null) { showChartHelp(help, clientX, clientY); return; }
  if (helpWait?.key === help.key) { helpWait.help = help; helpWait.at = [clientX, clientY]; return; }
  if (helpWait) clearTimeout(helpWait.timer);
  const wait = helpWait = { key: help.key, part: help.part, help, at: [clientX, clientY], timer: null };
  wait.timer = setTimeout(() => {
    if (helpWait !== wait) return;
    helpWait = null;
    showChartHelp(wait.help, ...wait.at);
  }, HELP_TIP_DELAY_MS);
}

/**
 * The map: the line driven in this run around the car, seen from above. The car is in the
 * middle with its nose up (the map turns around it), RP.mapRadius from it to the middle of each
 * edge; the part already driven is muted, the part still ahead drawn over it.
 */
function drawMap() {
  const c = document.getElementById('replaymap');
  if (!c || !RP.map) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
  if (!W || !H) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const css = getComputedStyle(c), col = name => css.getPropertyValue(name).trim();
  const scale = Math.min(W, H) / 2 / RP.mapRadius; // px per metre
  const cx = W / 2 - RP.mapPan.x * scale, cy = H / 2 + RP.mapPan.y * scale; // where the car is: the middle, less the pan
  // the best slides: a band under the line, the stronger the colour the better the slide (mark = its share of
  // the best score), the same strength on both parts. Neighbouring segments of one mark are one subpath, so
  // the round joins apply and the translucent band has no darker spots; one stroke per run. The line, its
  // colours, the snap point and the car are drawn over it.
  if (document.getElementById('mapslides')?.checked) {
    ctx.lineWidth = 9.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = col('--slide');
    for (const part of ['behind', 'ahead']) {
      const pts = RP.map[part], marks = RP.map[`${part}Slides`];
      let run = null, value = 0; // the path of the run being built, and its mark
      const strokeRun = () => {
        if (!run) return;
        ctx.globalAlpha = 0.4 + 0.55 * value;
        ctx.stroke(run);
        run = null;
      };
      for (let k = 1; k < pts.length; k++) {
        const v = marks[k]; // a segment takes its second point's mark
        if (!v) { strokeRun(); continue; }
        if (v !== value) strokeRun();
        if (!run) { run = new Path2D(); run.moveTo(cx + pts[k - 1][0] * scale, cy - pts[k - 1][1] * scale); value = v; }
        run.lineTo(cx + pts[k][0] * scale, cy - pts[k][1] * scale);
      }
      strokeRun();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
  }
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  const coloured = document.getElementById('mapcol')?.checked;
  for (const [part, colour] of [['behind', '--muted-text'], ['ahead', '--fg-strong']]) {
    const pts = RP.map[part], kinds = RP.map[`${part}Kinds`];
    if (!coloured) {
      ctx.strokeStyle = col(colour);
      ctx.beginPath();
      pts.forEach(([x, y], k) => (k ? ctx.lineTo(cx + x * scale, cy - y * scale) : ctx.moveTo(cx + x * scale, cy - y * scale)));
      ctx.stroke();
      continue;
    }
    // a segment takes its second point's colour; one path per colour, so three strokes at most
    const paths = new Map([[0, new Path2D()], [-1, new Path2D()], [1, new Path2D()]]);
    for (let k = 1; k < pts.length; k++) {
      const path = paths.get(kinds[k]) ?? paths.get(0);
      path.moveTo(cx + pts[k - 1][0] * scale, cy - pts[k - 1][1] * scale);
      path.lineTo(cx + pts[k][0] * scale, cy - pts[k][1] * scale);
    }
    for (const [kind, path] of paths) {
      ctx.strokeStyle = col(kind < 0 ? '--brake' : kind > 0 ? '--ok' : colour);
      ctx.globalAlpha = kind && part === 'behind' ? 0.55 : 1; // the part driven stays the quieter one
      ctx.stroke(path);
    }
    ctx.globalAlpha = 1;
  }
  // the snap point: where a click would jump to, on the line nearest to the pointer
  RP.mapSnap = null;
  if (RP.mapPointer) {
    const r = c.getBoundingClientRect(), R = S.replay;
    const x = (RP.mapPointer.x - r.left - cx) / scale, y = (cy - (RP.mapPointer.y - r.top)) / scale;
    RP.mapSnap = mapPick(R.cols, RP.map, x, y, MAP_SNAP_PX / scale);
  }
  const view = document.getElementById('view');
  if (view) view.style.cursor = viewCursor();
  if (RP.mapSnap) {
    ctx.beginPath();
    ctx.arc(cx + RP.mapSnap.x * scale, cy - RP.mapSnap.y * scale, 4, 0, Math.PI * 2);
    ctx.fillStyle = col('--accent');
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = col('--surface');
    ctx.stroke();
  }
  // the car: a triangle pointing up, in CSS pixels, so it keeps its size at any zoom
  ctx.fillStyle = col('--accent');
  ctx.beginPath();
  ctx.moveTo(cx, cy - 11);
  ctx.lineTo(cx + 6.5, cy + 7);
  ctx.lineTo(cx - 6.5, cy + 7);
  ctx.closePath();
  ctx.fill();
}

// ------------------------------------------------------------------ rendering

function layout() {
  const rooms = gRooms();
  root.replaceChildren(
    h('div', { class: 'gamebar', id: 'status' }),
    h('div', { class: 'setgrid', id: 'grid' },
      h('aside', { class: 'setlist', id: 'list' }),
      h('div', { class: 'setmain' },
        h('section', { class: 'viewer' },
          h('div', { class: 'panel viewpanel' },
            // the setup check's warning, in the alert red right over the replay's picture (showSetupAlert)
            h('div', { class: 'setupalert', id: 'setupalert', role: 'alert', hidden: true }),
            // the canvas and what is drawn over it; the replay's row under it, in the same panel
            h('div', { class: 'viewstage' },
              h('canvas', { id: 'view', 'aria-label': sentences(tr('The running gear in 3D.'),
                tr('Drag to turn, right-drag to move the view, scroll or pinch to zoom, double-click to reset.')) }),
              h('div', { class: 'viewctl' },
                h('div', { class: 'viewrow' },
                  ...['three', 'front', 'side', 'top'].map(v => h('button', { type: 'button', onclick: () => view.setView(v) },
                    { three: '3D', front: tr('Front'), side: tr('Side'), top: tr('Top') }[v]))),
                // the view's checkboxes, in a row of their own under the buttons
                h('div', { class: 'viewrow' },
                  h('label', { class: 'exag', title: tr('Keep the 3D view at the top of the window while the page scrolls') },
                    h('input', { type: 'checkbox', id: 'float',
                      onchange: e => setFloat(e.target.checked) }), tr('Float')),
                  h('label', { class: 'exag', title: tr('Shows the forces in kilonewtons instead of kilograms.') },
                    h('input', { type: 'checkbox', id: 'units', onchange: () => { drawReadout(...lastReadout); RP.dirty = true; } }), 'kN'),
                  h('label', { class: 'exag', id: 'dampbox', hidden: true, title: tr('Leaves the dampers out, to see the springs alone.') },
                    h('input', { type: 'checkbox', id: 'nodamp', onchange: e => {
                      if (SIM.sim) { SIM.sim.dampers = !e.target.checked; SIM.dirty = true; }
                    } }), tr('Dampers off'))),
                // Spring only, alone in a row of its own under the checkboxes
                h('div', { class: 'viewrow' },
                  h('label', { class: 'exag', title: tr('Shows the spring by itself in the details: its own force and its own stiffness, without the levers of the suspension.') },
                    h('input', { type: 'checkbox', id: 'springonly', checked: localStorage.getItem(SPRINGONLY_KEY) === 'shown',
                      onchange: e => setSpringOnly(e.target.checked) }), tr('Spring only'))),
                // the map of the line driven around the car, while a run is loaded
                h('div', { class: 'replaymapbox', id: 'replaymapbox', hidden: true },
                  h('canvas', { class: 'replaymap', id: 'replaymap', role: 'img', 'aria-label': tr('Map of the driven line around the car') }),
                  h('div', { class: 'mapchecks' },
                    h('label', { class: 'mapcolwrap', id: 'mapcolwrap', title: sentences(tr('Red: the car slows down.'), tr('Green: it speeds up.')) },
                      h('input', { type: 'checkbox', id: 'mapcol', checked: localStorage.getItem(MAPCOL_KEY) !== '0',
                        onchange: e => { localStorage.setItem(MAPCOL_KEY, e.target.checked ? '1' : '0'); drawMap(); } }), tr('Colours')),
                    h('label', { class: 'mapcolwrap', id: 'mapslidewrap',
                      title: sentences(tr('Orange edge: the best slides of the stage.'), tr("The stronger the colour, the higher the slide's score.")) },
                      h('input', { type: 'checkbox', id: 'mapslides', checked: localStorage.getItem(MAPSLIDES_KEY) === '1',
                        onchange: e => { localStorage.setItem(MAPSLIDES_KEY, e.target.checked ? '1' : '0'); drawMap(); drawTimeline(); if (e.target.checked) trackEvent('setups-map-slides-on'); } }), tr('Slides'))),
                  h('button', { type: 'button', class: 'ggsize', id: 'mapsize', title: tr('Make the map bigger'), 'aria-label': tr('Make the map bigger'),
                    onclick: () => setMapSize(!$('#replaymapbox').classList.contains('big')) }, '+'),
                  h('button', { type: 'button', class: 'minihelp', id: 'map-helpbtn', 'aria-expanded': 'false',
                    'aria-controls': 'map-help', 'aria-label': tr('What the map shows'), onclick: () => toggleBoxHelp('map-helpbtn', 'map-help') }, '?'),
                  h('div', { class: 'boxhelp', id: 'map-help', hidden: true },
                    h('p', {}, tr('Map colours: red where the car slows down, green where it speeds up.')),
                    h('p', {}, sentences(tr('Orange edge on the line: the best slides of the stage, 7 at most.'),
                      tr("The stronger the colour, the higher that slide's score."))),
                    h('p', {}, tr('Slides: this checkbox shows or hides the orange edge.')),
                    h('p', {}, tr('Click the line on the map to jump to that place.')),
                    h('p', {}, tr('Scroll over the map to zoom in and out.')),
                    h('p', {}, tr('Drag with the right mouse button to move the map.')),
                    h('p', {}, tr('Double-click an empty place on the map to put the car back in the middle.')))),
                // round 99: the suspension chart, under the map in its column, right edges level: the G chart's kind of
                // box (its tab, the strip that collapses it, Whole stage, ?, the size button, the canvas), shown only
                // with a run (showCharts)
                h('button', { type: 'button', class: 'charttab', id: 'susptab', hidden: true, 'aria-expanded': 'false', 'aria-controls': 'replaysuspbox',
                  title: tr('Show the suspension chart'), 'aria-label': tr('Show the suspension chart'), onclick: () => { setChartOpen('susp', true); trackEvent('setups-suspension-chart-on'); } },
                  h('span', { class: 'sign' }, '▸'), ' ' + tr('Suspension chart')),
                h('div', { class: 'replaysuspbox', id: 'replaysuspbox', hidden: true },
                  h('button', { type: 'button', class: 'chartstrip', id: 'suspstrip', 'aria-expanded': 'true', 'aria-controls': 'replaysuspbox',
                    title: tr('Hide the suspension chart'), 'aria-label': tr('Hide the suspension chart'), onclick: () => setChartOpen('susp', false) }, '◂'),
                  h('div', { class: 'ggbar' },
                    h('label', { title: tr('Adds the whole stage to the chart, faint.') }, h('input', { type: 'checkbox', id: 'suspwhole', checked: localStorage.getItem(SUSP_WHOLE_KEY) !== 'hidden',
                      onchange: e => {
                        localStorage.setItem(SUSP_WHOLE_KEY, e.target.checked ? 'shown' : 'hidden');
                        if (RP.susp) RP.susp.cloudStale = true;
                        drawSusp();
                      } }), tr('Whole stage')),
                    h('span', { class: 'ggright' },
                      h('button', { type: 'button', class: 'minihelp', id: 'susp-helpbtn', 'aria-expanded': 'false',
                        'aria-controls': 'susp-help', 'aria-label': tr('What the suspension chart shows'), onclick: () => toggleBoxHelp('susp-helpbtn', 'susp-help') }, '?'),
                      h('button', { type: 'button', class: 'ggsize', id: 'suspsize', onclick: () => setSuspSize(!$('#replaysuspbox').classList.contains('big')) }))),
                  h('canvas', { class: 'replaysusp', id: 'replaysusp', role: 'img',
                    'aria-label': tr('Chart of the suspension travel used in the stage played so far') }),
                  h('div', { class: 'boxhelp', id: 'susp-help', hidden: true },
                    h('p', {}, tr('The chart shows how much of its travel each wheel uses.')),
                    h('p', {}, tr('Each bar is one wheel, seen from above with the front of the car at the top.')),
                    h('p', {}, sentences(tr('Up is compressed, down is extended.'),
                      tr('The shaded ends are the bump stop at the top and the droop stop at the bottom.'))),
                    h('p', {}, sentences(tr('A wide row of dots: the wheel is often at that height.'), tr('No dots: the wheel is never there.'))),
                    h('p', {}, tr('The time the car stands still is not counted.')),
                    h('p', {}, tr('Double-click the chart to clear the part you have played.'))))),
              // the display and simulation options, bottom right, in one column with what stands
              // above them: the warnings about the setup, then gear, speed and revs while a run is loaded
              // round 60: the two charts in one column at the left edge, the G chart over the sideways chart. Each box has
              // a strip along its left side that collapses it to a tab, which stands in the box's place and opens it again
              // the g-g chart: a small box, a header over the canvas
              h('div', { class: 'replayboxes', id: 'replayboxes' },
              h('button', { type: 'button', class: 'charttab', id: 'ggtab', hidden: true, 'aria-expanded': 'false', 'aria-controls': 'replayggbox',
                title: tr('Show the G chart'), 'aria-label': tr('Show the G chart'), onclick: () => { setChartOpen('gg', true); trackEvent('setups-gchart-on'); } },
                h('span', { class: 'sign' }, '▸'), ' ' + tr('G chart'),
                // round 104: collapsed, the g of the moment after the name: lat, a dot, long (the tooltip's order), no labels
                h('span', { class: 'ggnums' },
                  h('span', { class: 'glat', id: 'ggtab-lat', style: `min-width:${rooms.lat}` }), h('span', { class: 'gdot' }, '·'),
                  h('span', { class: 'glong', id: 'ggtab-long', style: `min-width:${rooms.long}` }))),
              h('div', { class: 'replayggbox', id: 'replayggbox', hidden: true },
                h('button', { type: 'button', class: 'chartstrip', id: 'ggstrip', 'aria-expanded': 'true', 'aria-controls': 'replayggbox',
                  title: tr('Hide the G chart'), 'aria-label': tr('Hide the G chart'), onclick: () => setChartOpen('gg', false) }, '◂'),
                h('div', { class: 'ggbar' },
                  h('label', { title: tr('Adds the whole stage to the chart, faint.') }, h('input', { type: 'checkbox', id: 'ggwhole', checked: localStorage.getItem(GG_WHOLE_KEY) !== 'hidden',
                    onchange: e => {
                      localStorage.setItem(GG_WHOLE_KEY, e.target.checked ? 'shown' : 'hidden');
                      if (RP.gg) RP.gg.cloudStale = true;
                      drawGG();
                    } }), tr('Whole stage')),
                  h('span', { class: 'ggright' },
                    h('button', { type: 'button', class: 'minihelp', id: 'gg-helpbtn', 'aria-expanded': 'false',
                      'aria-controls': 'gg-help', 'aria-label': tr('What the G chart shows'), onclick: () => toggleBoxHelp('gg-helpbtn', 'gg-help') }, '?'),
                    h('button', { type: 'button', class: 'ggsize', id: 'ggsize', onclick: () => setGGSize(!$('#replayggbox').classList.contains('big')) }))),
                // round 104: open, the g of the moment in a row of its own between the bar and the canvas: lat first, as
                // the chart's across, then long
                h('div', { class: 'ggnow' },
                  h('span', {}, h('span', {}, tr('Lat g')), h('span', { class: 'glat', id: 'gg-lat', style: `min-width:${rooms.lat}` })),
                  h('span', {}, h('span', {}, tr('Long g')), h('span', { class: 'glong', id: 'gg-long', style: `min-width:${rooms.long}` }))),
                // drive round 147: the canvas in a box of its own size, which places Auto over the canvas's top left corner
                // (the chart is round: the corner is free), shown only while a scale set by hand is in force
                h('div', { class: 'ggplot' },
                  h('canvas', { class: 'replaygg', id: 'replaygg', role: 'img',
                    'aria-label': tr('G-G chart of the stage played so far') }),
                  h('button', { type: 'button', class: 'ggauto', id: 'ggauto', hidden: true, title: tr('Use the scale that fits this run'),
                    'aria-label': tr('Use the scale that fits this run'), onclick: ggAuto }, tr('Auto'))),
                h('div', { class: 'boxhelp', id: 'gg-help', hidden: true },
                  h('p', {}, sentences(tr('The chart shows the g on the car.'),
                    tr('Left and right is sideways g, up is speeding up, down is braking.'))),
                  h('p', {}, tr('Double-click the G chart to clear the part you have played.')),
                  h('p', {}, sentences(tr('Turn the mouse wheel over the G chart to change its scale in steps of 0.5 g.'),
                    tr('Auto goes back to the scale that fits the run.'))))),
              // the sideways chart: the same kind of box, under the G chart's
              h('button', { type: 'button', class: 'charttab', id: 'slidetab', hidden: true, 'aria-expanded': 'false', 'aria-controls': 'replayslidebox',
                title: tr('Show the sideways chart'), 'aria-label': tr('Show the sideways chart'), onclick: () => { setChartOpen('slide', true); trackEvent('setups-sideways-chart-on'); } },
                h('span', { class: 'sign' }, '▸'), ' ' + tr('Sideways chart')),
              h('div', { class: 'replayslidebox', id: 'replayslidebox', hidden: true },
                h('button', { type: 'button', class: 'chartstrip', id: 'slidestrip', 'aria-expanded': 'true', 'aria-controls': 'replayslidebox',
                  title: tr('Hide the sideways chart'), 'aria-label': tr('Hide the sideways chart'), onclick: () => setChartOpen('slide', false) }, '◂'),
                h('div', { class: 'ggbar' },
                  h('label', { title: tr('Adds the whole stage to the chart, faint.') }, h('input', { type: 'checkbox', id: 'slidewhole', checked: localStorage.getItem(SLIDE_WHOLE_KEY) !== 'hidden',
                    onchange: e => {
                      localStorage.setItem(SLIDE_WHOLE_KEY, e.target.checked ? 'shown' : 'hidden');
                      if (RP.slide) RP.slide.cloudStale = true;
                      drawSlide();
                    } }), tr('Whole stage')),
                  h('span', { class: 'ggright' },
                    h('button', { type: 'button', class: 'minihelp', id: 'slide-helpbtn', 'aria-expanded': 'false',
                      'aria-controls': 'slide-help', 'aria-label': tr('What the sideways chart shows'), onclick: () => toggleBoxHelp('slide-helpbtn', 'slide-help') }, '?'),
                    h('button', { type: 'button', class: 'ggsize', id: 'slidesize', onclick: () => setSlideSize(!$('#replayslidebox').classList.contains('big')) }))),
                h('canvas', { class: 'replayslide', id: 'replayslide', role: 'img',
                  'aria-label': tr('Sideways chart of the stage played so far') }),
                h('div', { class: 'slidescore', id: 'slidescore' }, ...withNodes(tr('Sideways score: {0}'), h('span', { id: 'slidescoreval' }, '–')),
                  h('button', { type: 'button', class: 'ggsize', id: 'slidelistbtn', 'aria-controls': 'slidelist', 'aria-expanded': 'false',
                    'aria-label': tr('List of the slides'), title: tr('List of the slides'), onclick: () => { const open = $('#slidelist').hidden; setSlideList(open); if (open) trackEvent('setups-slide-list-open'); } }, '▸')),
                // the list of the slides, to the right of the box (filled by fillSlideList)
                h('div', { class: 'slidelist', id: 'slidelist', hidden: true }),
                h('div', { class: 'boxhelp', id: 'slide-help', hidden: true },
                  h('p', {}, sentences(tr('The triangle at the bottom is the car.'),
                    tr('The dot moves away from it when the car slides: to the left in a left turn, to the right in a right turn.'),
                    tr("The dot's angle from the middle line is the slide angle, and its distance from the triangle is how fast the car moves laterally, in km/h."))),
                  h('p', {}, sentences(tr('Sideways score: one number for the stage.'),
                    tr('Every slide adds to it: the bigger the slide angle and the higher the speed, the more it adds.'),
                    tr('Only slides between the start and the finish count.'),
                    tr('A smooth slide counts in full: the angle goes up once and comes down once.'),
                    tr('If the angle goes up and down more than that, the slide loses part of its score.'),
                    tr('A slide counts when its angle is over 5° for at least 0.3 s.'),
                    tr('A slide that ends with the car stopped scores nothing.'))),
                  h('p', {}, sentences(tr('The arrow next to the score opens the list of all the slides of the stage, the best first.'),
                    tr('Click a slide to jump to its start.'))),
                  h('p', {}, tr('Double-click the sideways chart to clear the part you have played.'))))),
              h('div', { class: 'viewctl viewopts' },
                h('div', { class: 'warnbox', id: 'warnbox', hidden: true, role: 'status' }),
                h('div', { class: 'replaydash', id: 'replaydash', hidden: true },
                  ...[['gear', tr('Gear')], ['speed', tr('Speed')], ['revs', tr('Revs')]].map(([name, label]) =>
                    h('div', {}, h('span', {}, label), h('span', { class: 'v', id: `replaydash-${name}` })))),
                h('div', { class: 'viewrow' },
                  // the road under and beside the car (the ground lines), while a run is played
                  h('label', { class: 'exag', id: 'roadwrap', hidden: true, title: tr('The ground under and beside the car, with the tracks of the wheels.') },
                    h('input', { type: 'checkbox', id: 'roadbox', checked: localStorage.getItem(ROAD_KEY) !== 'hidden',
                      onchange: e => {
                        localStorage.setItem(ROAD_KEY, e.target.checked ? 'shown' : 'hidden');
                        RP.dirty = true; // the next frame draws the moment again, also while paused
                      } }), tr('Road')),
                  // round 117: the two arrows on the ground (the direction of travel and the g) and their labels, while a run
                  // is played; off at first
                  h('label', { class: 'exag', id: 'arrowswrap', hidden: true,
                    title: tr("Two arrows on the ground: the direction the car moves in (blue) and the car's total acceleration (violet).") },
                    h('input', { type: 'checkbox', id: 'arrowsbox', checked: localStorage.getItem(ARROWS_KEY) === 'shown',
                      onchange: e => {
                        localStorage.setItem(ARROWS_KEY, e.target.checked ? 'shown' : 'hidden');
                        RP.dirty = true; // the next frame draws the moment again, also while paused
                      } }), tr('Arrows')),
                  // drive round 151: the ride heights at each axle at the moment played, measured square to the ground under
                  // the car, while a run is played; off at first (outside a replay they are always shown)
                  h('label', { class: 'exag', id: 'ridewrap', hidden: true,
                    title: tr('The ride height at each axle at the moment shown, measured square to the ground under the car.') },
                    h('input', { type: 'checkbox', id: 'ridebox', checked: localStorage.getItem(RIDE_KEY) === 'shown',
                      onchange: e => {
                        localStorage.setItem(RIDE_KEY, e.target.checked ? 'shown' : 'hidden');
                        RP.dirty = true; // the next frame draws the moment again, also while paused
                      } }), tr('Ride height')),
                  // drive round 162: the speed of the simulation (slow motion), press and lift's own; 100% at first, not kept
                  h('label', { class: 'exag simspeed', id: 'simspeedbox', hidden: true, title: tr('Speed of the simulation (- slower, + faster)') },
                    tr('Speed'), h('select', { id: 'sim-speed', onchange: e => setSimSpeed(Number(e.target.value)) },
                      ...REPLAY_SPEEDS.map(s => h('option', { value: s, selected: s === 1 }, speedText(s))))),
                  h('label', { class: 'exag weld', id: 'weldbox', hidden: true,
                    title: sentences(tr('Keeps the wheels on the ground.'), tr('Unticked, the car can be lifted off the ground and dropped.')) },
                    h('input', { type: 'checkbox', id: 'weld' }), tr('Wheels welded')),
                  h('label', { class: 'exag', title: sentences(tr('Shows or hides the tyres.'), tr('The rims and the brake discs stay.')) },
                    h('input', { type: 'checkbox', id: 'tyres', checked: true, onchange: e => { view.showTyres = e.target.checked; view.draw(); } }), tr('Tyres')),
                  // drive round 129: the floor's lines (its five lanes, the lines across and their red); kept. Fix 1: unticked
                  // the floor is also out of press and lift (floorInContact): the simulation is rebuilt as for a changed
                  // value, and the view at rest drawn again without its contact (no red, every give 0)
                  h('label', { class: 'exag',
                    title: sentences(tr('Shows or hides the floor under the car.'), tr('Unticked, the floor does not stop the car when you press it down.')) },
                    h('input', { type: 'checkbox', id: 'floorbox', checked: localStorage.getItem(FLOOR_KEY) !== 'hidden',
                      onchange: e => {
                        localStorage.setItem(FLOOR_KEY, e.target.checked ? 'shown' : 'hidden');
                        view.showFloor = e.target.checked;
                        renderView();
                        view.draw();
                      } }), tr('Floor')),
                  // drive round 129 fix 1: the driver and the co-driver; kept. The drawing only: the masses, the weights and
                  // every number stay; the heavy parts follow their own checkbox
                  h('label', { class: 'exag', title: sentences(tr('Shows or hides the driver and the co-driver.'), tr('Their weight stays in every number.')) },
                    h('input', { type: 'checkbox', id: 'crewbox', checked: localStorage.getItem(CREW_KEY) !== 'hidden',
                      onchange: e => {
                        localStorage.setItem(CREW_KEY, e.target.checked ? 'shown' : 'hidden');
                        view.showCrew = e.target.checked;
                        view.draw();
                      } }), tr('Crew')),
                  // the tank, engine and gearbox boxes and their pictograms; kept; view.draw() redraws the scene it holds,
                  // so the picture is right at once in press and lift and in a replay, playing or paused
                  h('label', { class: 'exag', title: tr('The engine, the gearbox and the fuel tank') },
                    h('input', { type: 'checkbox', id: 'parts', checked: localStorage.getItem(PARTS_KEY) === 'shown',
                      onchange: e => {
                        localStorage.setItem(PARTS_KEY, e.target.checked ? 'shown' : 'hidden');
                        view.showParts = e.target.checked;
                        view.draw();
                      } }), tr('Heavy parts')),
                  // round 60: the 3D view's help at the end of the row; its panel above the row, right edges level
                  h('div', { class: 'simhelp', id: 'simhelp', hidden: true }),
                  h('button', { type: 'button', class: 'helpbtn', id: 'helpbtn', hidden: true, 'aria-expanded': 'false',
                    'aria-controls': 'simhelp', 'aria-label': tr('How the 3D view works'), onclick: toggleHelp }, '?'))),
              h('div', { class: 'viewempty', id: 'viewempty' }),
              // the panel of values; its collapse button, ? and help panel are beside it, not in it, because drawReadout sets
              // its children (setReadoutOpen gives the button its sign and words)
              h('div', { class: 'readoutwrap', id: 'readoutwrap' },
                h('div', { class: 'readout', id: 'readout', hidden: true }),
                h('button', { type: 'button', class: 'readfold', id: 'readout-fold', 'aria-controls': 'readout', onclick: () => setReadoutOpen(!readoutOpen) }),
                h('button', { type: 'button', class: 'minihelp', id: 'readout-helpbtn', 'aria-expanded': 'false',
                  'aria-controls': 'readout-help', 'aria-label': tr('What the table shows'), onclick: () => toggleBoxHelp('readout-helpbtn', 'readout-help') }, '?'),
                h('div', { class: 'boxhelp', id: 'readout-help', hidden: true })),
              // round 101: the value under the mouse on a chart, over everything in the stage (showChartTip)
              h('div', { class: 'charttip', id: 'charttip', hidden: true, 'aria-hidden': 'true' }),
              // drive round 163: the help of a part of the panel of values, at the mouse after a short wait (helpAt)
              h('div', { class: 'charthelp', id: 'charthelp', hidden: true, 'aria-hidden': 'true' })),
            h('div', { class: 'replaybar', id: 'replaybar' }),
            // round 142: the handles along its two side edges, then the bar under it
            sideHandle('left'), sideHandle('right'),
            resizeBar())),
        h('section', { class: 'measures', id: 'measures' }),
        h('section', { class: 'editor', id: 'editor' }))));
  // the 3D view does not float at first (Float unticked); the measurements are pinned as S.pinMeasures says
  setFloat(false);
  setPinMeasures(S.pinMeasures);
  const listOpen = localStorage.getItem('acr-setup-studio-setlist') !== 'closed';
  $('#grid').classList.toggle('collapsed', !listOpen);
  view = new View3D($('#view'));
  view.showParts = $('#parts').checked; // the heavy parts as the checkbox starts (PARTS_KEY)
  view.showFloor = $('#floorbox').checked; // drive round 129: the floor's lines as the checkbox starts (FLOOR_KEY)
  view.showCrew = $('#crewbox').checked; // drive round 129 fix 1: the driver and the co-driver as the checkbox starts (CREW_KEY)
  // the view sized again with the replay row; the help panels over the view fitted again when the stage, the panel of
  // values or a chart box changes size
  const resized = new ResizeObserver(readoutResized);
  resized.observe($('#readout'));
  resized.observe($('#replaybar'));
  resized.observe($('#setupalert'));
  // (drive round 98 fix 1: and the map box, under which the suspension chart's box moves: fitSusp)
  for (const box of ['.viewstage', '#replayggbox', '#replayslidebox', '#replaysuspbox', '#replaymapbox']) resized.observe($(box));
  // fix 2: and the options row, which holds the view's help and grows or shrinks as its checkboxes show or hide
  resized.observe($('#simhelp').parentElement);
  // before the 3D view's own wheel handling (the stage is above its canvas, and this is the capture phase)
  $('.viewstage').addEventListener('wheel', mapWheel, { passive: false, capture: true });
  // the click on the map's line: seen before the view's own pointer handlers, which it stops when it takes the press
  $('.viewstage').addEventListener('pointermove', mapPointerMove, { capture: true });
  $('.viewstage').addEventListener('pointerdown', mapPointerDown, { capture: true });
  $('.viewstage').addEventListener('pointerleave', mapPointerLeave);
  // drive round 157: the pointer over the view's canvas, for the snap point on a track (drawTrackDot, drawn by the view)
  $('.viewstage').addEventListener('pointermove', viewPointerMove, { capture: true });
  $('.viewstage').addEventListener('pointerleave', viewPointerLeave);
  $('.viewstage').addEventListener('pointerdown', mapDragDown, { capture: true });
  $('.viewstage').addEventListener('pointerdown', viewPress, { capture: true });
  // on the empty wireframe in a replay: a slow pair does not count as a double-click, a quick one leaves the replay as it was
  $('.viewstage').addEventListener('dblclick', viewDoubleGate, { capture: true });
  $('.viewstage').addEventListener('dblclick', mapDoubleClick, { capture: true });
  // round 100: the double-click on the main panel's car, which lets the pointer through to the view
  $('.viewstage').addEventListener('dblclick', trailDoubleClick, { capture: true });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) $('.viewstage').addEventListener(ev, endMapDrag);
  setReadoutOpen(localStorage.getItem(READOUT_KEY) !== 'closed', false);
  // round 98: the graphical panel's details closed at first
  setReadoutDetails(localStorage.getItem(READOUT_DETAILS_KEY) === 'open', false);
  // round 141: both kept big from before: both big; when the boxes are first shown and measured, fitCharts makes the
  // sideways chart small if the view is not tall enough for both (its kept size left as it was)
  setGGSize(localStorage.getItem(GG_SIZE_KEY) === 'big', false);
  setSlideSize(localStorage.getItem(SLIDE_SIZE_KEY) === 'big', false);
  setSlideList(localStorage.getItem(SLIDE_LIST_KEY) === 'open', false);
  setSuspSize(localStorage.getItem(SUSP_SIZE_KEY) === 'big', false); // round 99: in its own column, big or small on its own
  setMapSize(localStorage.getItem(MAPSIZE_KEY) === 'big', false); // round 141: the map's size, kept as the charts' are
  $('#replaygg').addEventListener('dblclick', clearGG);
  // drive round 147: the wheel over the G chart's canvas, and over Auto which lies on it, sets its scale; the page does not scroll
  $('#replaygg').addEventListener('wheel', ggWheelTurn, { passive: false });
  $('#ggauto').addEventListener('wheel', ggWheelTurn, { passive: false });
  $('#replayslide').addEventListener('dblclick', clearSlide);
  $('#replaysusp').addEventListener('dblclick', clearSusp);
  // round 101: the value under the mouse on each chart (a mouse only); the car's on the stage, as its double-click
  for (const id of Object.keys(TIP_CHARTS)) {
    $(`#${id}`).addEventListener('pointermove', chartTipMove, { passive: true });
    $(`#${id}`).addEventListener('pointerleave', chartTipLeave, { passive: true });
  }
  $('.viewstage').addEventListener('pointermove', carTipMove, { passive: true });
  $('.viewstage').addEventListener('pointerleave', () => hideChartTip('car'), { passive: true });
  $('.viewstage').addEventListener('pointerdown', chartHelpPress, { passive: true }); // drive round 163: a press ends the help box's wait
  // any click or touch on the 3D view: turning it, moving it, or lifting the car by a handle
  $('#view').addEventListener('pointerdown', () => trackEvent('setups-click-wireframe'));
  view.onGrab = (x, z) => SIM.sim?.grab(x, z);
  // the hand reaches 50 cm up (enough to lift the car clear) and 90 cm down (HAND_REACH_DOWN: enough to press the floor
  // onto the ground on any car and setup, with its force cap 7 x the weight down, 3 x up, in dynamics.js); the hand's
  // stiffness is unchanged, but it moves less than the mouse at first (handLift), so low forces take more travel
  view.onPull = lift => SIM.sim?.pull(Math.max(-HAND_REACH_DOWN, Math.min(0.5, lift)));
  view.onRelease = () => SIM.sim?.release();
  view.onSlide = (x, z) => { SIM.sim?.moveGrab(x, z); SIM.dirty = true; };
  // one left click on the view plays or pauses a replay (viewClick); double-clicks in a replay go through viewDoubleGate
  view.onClick = viewClick;
  view.overlay = drawTrackDot; // drive round 157: the dot on a track, over the scene in every draw
  if (DEV) window.__setupsView = view; // local testing only: lets a script find the handles
  onThemeChange(() => {
    view.draw(); drawTimeline(); drawMap();
    if (RP.gg) RP.gg.stale = RP.gg.cloudStale = true; // the dots take the new colours
    drawGG();
    if (RP.slide) RP.slide.stale = RP.slide.cloudStale = true;
    drawSlide();
    if (RP.weight) RP.weight.stale = RP.weight.cloudStale = true; // round 100: the weight trail's points
    if (readoutKept) drawTrail(readoutKept);
    if (RP.susp) RP.susp.baseStale = RP.susp.stale = RP.susp.cloudStale = true; // round 99: the bars too
    drawSusp();
  });
}
let view;

function renderAll() {
  if (!S.data) return;
  compute();
  renderStatus(); renderList(); renderMeasures(); renderEditor(); renderWarnings(); renderView(); renderReplayBar();
  if (!simCurrent() && !S.replay) drawReadout();
  if (S.measures) {
    // the welding and the dampers are press and lift's: off while a run is loaded; the 3D view's help is there in both
    for (const id of ['#simspeedbox', '#weldbox', '#dampbox']) $(id).hidden = !!S.replay;
    $('#helpbtn').hidden = false;
    $('#replaydash').hidden = !S.replay;
    $('#replaymapbox').hidden = !S.replay;
    $('#roadwrap').hidden = !S.replay;
    $('#arrowswrap').hidden = !S.replay;
    $('#ridewrap').hidden = !S.replay;
    showCharts();
    if (S.replay) startReplay();
    else startSim();
  }
}

function renderStatus() {
  const el = $('#status');
  if (!el) return;
  // a save reads as done; why the page cannot save is a notice that stands out (told by its kind, not its words)
  const saveAs = S.current && h('span', { class: 'saveas' },
    h('button', { type: 'button', class: 'act', id: 'share-setup', onclick: shareClicked }, SHARE_LABEL),
    h('button', { type: 'button', class: 'act', onclick: saveClicked }, tr('Save setup…')),
    h('span', { class: 'savemsg' + (!S.saved ? '' : S.savedKind === 'need' ? ' need' : S.savedKind === 'bad' ? ' bad' : ' good'), id: 'save-msg', role: 'status' }, S.saved),
    // a link that could not be used, said where the page says why it does not save
    h('span', { class: 'savemsg bad', id: 'link-msg', role: 'status' }, S.linkMsg));
  // one row: the companion line, these buttons at its right end, connected or not (the save file opened by hand is the
  // list's, under Your setups: saveFileLines); development mode has no companion: these buttons alone
  el.replaceChildren(COMPANION ? companionLine(saveAs) : h('div', { class: 'conn' }, saveAs));
}

/** Under Your setups while the companion app is not connected: the save file opened by hand, the fallback for a visitor
 *  without the app. No file open: the hint to connect the app, then how to open the file; a failed open: the same, then
 *  why; a file open: what it holds, with Open again and Close (not in development mode), above its tiles. */
function saveFileLines() {
  const fileBtn = (which, act, label, title = null) => h('button', { type: 'button', class: 'linkbtn', 'data-file': which, title,
    onclick: () => fileDone(which, act()) }, label);
  if (S.saveStatus === 'ready') {
    const when = d => d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    // one key per form: one setup or several, with the file's time or without
    const n = S.mine.length, time = S.saveFile?.time && !DEV ? when(S.saveFile.time) : null;
    const line = time === null
      ? (n === 1 ? tr('From your save file: {0} setup', n) : tr('From your save file: {0} setups', n))
      : (n === 1 ? tr('From your save file: {0} setup (file from {1})', n, time) : tr('From your save file: {0} setups (file from {1})', n, time));
    return [h('p', { class: 'fileline' }, line, !DEV && fileBtn('again', openSaveFile, tr('Open again')),
      !DEV && fileBtn('close', closeSaveFile, tr('Close'), tr('Stop using this file; the page forgets it')))];
  }
  const open = fileBtn('open', openSaveFile, tr('Open your save file'));
  const name = h('b', {}, SAVE_FILE);
  // the folder breaks only after a backslash (<wbr>: the text, and what is copied, stay exactly the path)
  const path = h('code', { class: 'path', title: tr("Copy, then paste into the file dialog's address bar") },
    ...SAVES_PATH.split('\\').flatMap((part, i, all) => (i < all.length - 1 ? [`${part}\\`, h('wbr')] : [part])));
  return [COMPANION && h('p', { class: 'hint' }, tr('Connect the companion app to list them.')),
    h('p', { class: 'fallback' }, ...(COMPANION ? withNodes(tr('No companion app? {0} instead: {1} in {2}'), open, name, path)
      : withNodes(tr('{0} to list them: {1} in {2}'), open, name, path))),
    S.saveStatus === 'error' && h('p', { class: 'fileerr bad' }, S.saveError)];
}

/** After Open your save file, Open again or Close (`done`: what the press started): the list was drawn again and the
 *  button pressed with it, so the focus would be left on the page's body. It goes to the same button drawn anew, else
 *  to the file's other button, else to the list's toggle; a focus the visitor put elsewhere meanwhile stays. */
function fileDone(which, done) {
  const restore = () => {
    const now = document.activeElement;
    if (now && now !== document.body) return;
    const list = $('#list');
    for (const sel of [`[data-file="${which}"]`, '[data-file="open"]', '[data-file="again"]', '.listtoggle']) {
      const el = list?.querySelector(sel);
      if (!el) continue;
      el.focus();
      if (document.activeElement === el) return; // else (hidden, say) the next one
    }
  };
  // a failed action gives the focus back too, and its error goes on as before
  return Promise.resolve(done).then(restore, e => { restore(); throw e; });
}

// The small icons of a tile's buttons, drawn in the text's colour.
const ICON = d => `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
const TRASH_ICON = ICON('<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9.5h6.8L12 4M6.5 6.5v4M9.5 6.5v4"/>');
const PENCIL_ICON = ICON('<path d="M10.5 2.5l3 3-8 8-3.5.5.5-3.5zM9 4l3 3"/>');
// task 42: the check mark after the run file's name, for a moment after it was copied
const COPIED_ICON = ICON('<path d="M3 8.5l3 3 7-7"/>');
// task 42 (fix round 2): two overlapping squares, in front of the run file's name
// task 45: six dots, the grip that changes the order of Your setups
const GRIP_ICON = ICON('<path stroke-width="2.2" d="M6 3.5h0M10 3.5h0M6 8h0M10 8h0M6 12.5h0M10 12.5h0"/>');
const COPY_ICON = ICON('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/>');

function renderList() {
  const el = $('#list');
  // the toggle and the tiles are drawn as on the Gearing calculator tab (setupList.js)
  const toggle = listToggle(h, $('#grid').classList.contains('collapsed'),
    () => { const g = $('#grid'); g.classList.toggle('collapsed'); localStorage.setItem('acr-setup-studio-setlist', g.classList.contains('collapsed') ? 'closed' : 'open'); renderList(); });
  // the reference setup (refSetup), ticked on its tile
  const refNow = S.ref ? refSetup() : null;
  const refLabel = tr('Set as reference setup');
  // `actions`: the small buttons at the tile's top right corner, siblings of the tile's button (never inside it); `cls`: the
  // tile's classes; `key`: an own setup's, when its order can be changed (a press on the tile may become a drag)
  const item = (src, title, sub, warn, actions = [], { cls = [], key = null } = {}) => {
    const on = S.current && S.current.kind === src.kind && S.current.key === src.key;
    // every tile's last small button, at the far right: the reference checkbox (disabled on the setup on screen); the
    // reference's tile also gets a coloured left edge. A press on it neither picks the setup nor drags the tile
    const isRef = Boolean(refNow) && refNow.kind === src.kind && refNow.key === src.key;
    cls = [...cls, isRef && 'isref'];
    actions = [...actions, h('label', { class: ['rowact', 'refbox', isRef && 'on', on && 'self'].filter(Boolean).join(' '), title: refLabel },
      h('input', { type: 'checkbox', 'data-ref': `${src.kind}:${src.key}`, checked: isRef, disabled: on, title: refLabel, 'aria-label': refLabel,
        onchange: e => setRef(refChosen(S.ref, src, e.target.checked)) }))];
    return tile(h, { title, sub, warn, on, actions, cls, key, onpointerdown: key === null ? null : e => orderPress(e, key),
      onpick: () => { trackEvent(src.kind === 'default' ? 'setups-pick-default' : 'setups-pick-own'); pick(src); } });
  };
  // deleting and renaming: only on the player's own setups, only while the page can write the game's file
  const editable = canEditList();
  const rowAction = (kind, label, icon, onclick) => h('button', { type: 'button', class: `rowact ${kind}`, title: label, 'aria-label': label, html: icon, onclick });
  // a link's setup: first, for as long as the page is open
  const fromLink = S.links.map(e => item({ kind: 'link', key: e.key }, e.name, tr('From a link')));
  // a run file's setup: next, while its run is loaded and while it is on screen
  const fromRun = runEntries().map(e => item({ kind: 'run', key: e.key }, e.name, tr('From the run file')));
  const defaults = S.data.setups.map(s => item({ kind: 'default', key: s.name }, shownName({ kind: 'default', key: s.name, name: s.name }),
    defaultLine(S.data)));
  // task 49: the player's setups in the order of the game's file, the order the game lists them in (S.mine keeps its own,
  // newest first); with two or more, a grip to move one, only where rename and delete are: a move writes the file
  const ordered = editable && S.mine.length > 1;
  const mine = ownInOrder().map(s => {
    const key = s.time.getTime() + s.name;
    const v = saveSetupValues(S.data, paramsFor, s);
    const bad = problems(paramsFor(s.surface), v).length;
    const { sub, warn } = ownLines(s, { stage: stageName(s.track), gameVersion: S.data.gameVersion, bad });
    return item({ kind: 'save', key }, s.name, sub, warn,
      [ordered && gripButton(s.name, key), ...(editable ? [rowAction('rename', tr('Rename this setup'), PENCIL_ICON, () => openRenameDialog(key, s.name)),
        rowAction('delete', tr('Delete this setup'), TRASH_ICON, () => deleteClicked(key, s.name))] : [])].filter(Boolean),
      { cls: [ordered && 'ordered', editable && 'editable'], key: ordered ? key : null });
  });
  // the reference checkbox that had the focus has it again in the list drawn anew (the companion app's poll draws it every few seconds)
  const active = el.ownerDocument?.activeElement;
  const focusedRef = active?.closest?.('.refbox') ? active.dataset.ref : null;
  // Your setups: the tiles, else why there are none. Not connected, the save file opened by hand is the fallback: how to
  // open it, or the file's line above its tiles (saveFileLines)
  const connected = COMPANION && S.comp.state === 'connected';
  const own = S.saveStatus === 'ready' ? (mine.length ? h('ul', { class: 'mine' }, ...mine) : h('p', { class: 'hint' }, tr('None for this car yet.')))
    // connected with no setups file in the game: there is nothing to open
    : connected ? h('p', { class: 'hint' }, S.comp.problem ? tr('Not listed: see the line at the top.') : tr('None for this car yet.'))
      : null;
  el.replaceChildren(toggle,
    h('div', { class: 'listbody' },
      fromLink.length ? h('ul', {}, ...fromLink) : null,
      fromRun.length ? h('ul', {}, ...fromRun) : null,
      h('h3', {}, tr('Game defaults')), h('ul', {}, ...defaults),
      h('h3', {}, tr('Your setups')),
      ...(connected ? [] : saveFileLines()), own));
  if (focusedRef !== null) [...el.querySelectorAll('input[data-ref]')].find(i => i.dataset.ref === focusedRef)?.focus({ preventScroll: true });
  // the companion app's poll can draw the list again during a drag: it goes on with the new tiles
  if (orderDrag?.on) placeOrderDrag();
}

// ------------------------------------------------------------------ the order of Your setups

// task 45, task 49: the player puts their own setups in the order they like. The game lists a car's setups in the order of
// its list in the save file, so the list shows that order, and a move writes the file through the app as a rename does
// (moveInGame, in the companion section beside deleteClicked and renameInGame), only while the page can write it
// (canEditList). S.mine keeps its own order (newest first), which listForRun relies on. A mouse drags a
// tile; touch and pen drag its grip only (a finger on a tile still scrolls the list); the arrow keys move it from the
// focused grip.
const DRAG_PX = 4; // a press becomes a drag after this much movement; less is a click, which selects the setup
const EDGE_PX = 32; // a drag this close to the top or bottom edge of what scrolls scrolls it
const EDGE_STEP_MOST = 14; // px per frame at most

/** An own setup's key: its time and name, as the list's tiles and the file know it. */
const ownKey = s => s.time.getTime() + s.name;

// while a move is being written: the keys in the order shown (the move on the screen at once); null: the file's order
let movedOrder = null;

/** The player's own setups in the order of the game's file (first on top), or while a move is written, in its order (a
 *  setup the move did not know of, from a read of the file meanwhile, last). A new list. */
function ownInOrder() {
  const list = [...S.mine].sort((a, b) => a.index - b.index);
  if (!movedOrder) return list;
  const at = s => { const i = movedOrder.indexOf(ownKey(s)); return i < 0 ? Infinity : i; };
  return list.sort((a, b) => at(a) - at(b));
}

/** The grip of the setup `key` in the list as it is drawn now, if any; and focus it. */
const gripOf = key => ownTiles().find(t => t.dataset.key === key)?.querySelector('.grip');
const focusGrip = key => gripOf(key)?.focus();

/** The grip of an own setup's tile: its title, and the keys it takes for the keyboard. */
function gripButton(name, key) {
  return h('button', { type: 'button', class: 'rowact grip', title: tr('Drag to change the order'), 'aria-label': tr('Change the order of {0}: up and down arrow keys', name),
    html: GRIP_ICON, onkeydown: e => gripKey(e, key) });
}

// a press on an own setup's tile that may become a drag: { id (the pointer), key, x0, y0, x, y, on (dragging), cancelled
// (Escape, or its setup gone: the release still selects nothing), line (the drop line), frame (the scroll's) }
let orderDrag = null;

/** The own setups' tiles as the list shows them now, in its order: [li], each with its key in data-key. */
const ownTiles = () => [...($('#list')?.querySelectorAll('li[data-key]') ?? [])];

/** A press on an own setup's tile: a mouse anywhere on it but its rename and delete buttons and its reference checkbox, touch and pen on the grip
 *  only. The window's listeners follow the pointer, wherever it goes and whatever the list draws meanwhile. A drag still
 *  there from before (its release never reached the page) ends first, with no change. */
function orderPress(e, key) {
  if (orderDrag) endOrderDrag();
  if (e.button !== 0 || listEditing) return; // task 49: not while a move, a rename or a delete is written
  const grip = Boolean(e.target.closest?.('.grip'));
  if (!grip && (e.pointerType !== 'mouse' || e.target.closest?.('.rename, .delete, .refbox'))) return;
  if (grip) e.preventDefault(); // no text selected; the grip is no button to click
  orderDrag = { id: e.pointerId, key, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, cancelled: false, line: null, frame: 0 };
  addEventListener('pointermove', orderMove);
  addEventListener('pointerup', orderUp);
  addEventListener('pointercancel', orderCancel);
  addEventListener('keydown', orderEscape, true); // before the page's own keys
  addEventListener('blur', orderLost); // Alt+Tab, a system menu: the release goes elsewhere
  document.addEventListener('visibilitychange', orderHidden);
}

function orderMove(e) {
  const d = orderDrag;
  if (!d || e.pointerId !== d.id) return;
  if (e.buttons === 0) { endOrderDrag(); return; } // released where the page did not see it (also after Escape): no change
  if (d.cancelled) return;
  d.x = e.clientX;
  d.y = e.clientY;
  if (!d.on) {
    if (Math.hypot(d.x - d.x0, d.y - d.y0) < DRAG_PX) return;
    d.on = true;
    getSelection()?.removeAllRanges(); // a mouse that started on the name may have begun to select it
    d.frame = requestAnimationFrame(orderScroll);
  }
  placeOrderDrag();
}

/** Where the dragged setup would go: the gap (0 to the number of tiles) above the first tile whose middle is under the
 *  pointer, shown by a thin line; the dragged tile dimmed. The tiles are found again on each call, so a list drawn again
 *  during the drag goes on with its new ones; when its setup is gone the drag stops with no change. -> the gap, or -1. */
function placeOrderDrag() {
  const d = orderDrag, tiles = ownTiles(), li = tiles.find(t => t.dataset.key === d.key);
  if (!li) { stopOrderDrag(); return -1; }
  $('#list').classList.add('reordering');
  for (const t of tiles) t.classList.toggle('dragged', t === li);
  const rects = tiles.map(t => t.getBoundingClientRect());
  let gap = rects.findIndex(r => d.y < (r.top + r.bottom) / 2);
  if (gap < 0) gap = tiles.length;
  const ul = li.parentElement, top = ul.getBoundingClientRect().top;
  const y = gap === 0 ? rects[0].top : gap === tiles.length ? rects[gap - 1].bottom : (rects[gap - 1].bottom + rects[gap].top) / 2;
  d.line ??= h('li', { class: 'dropline', 'aria-hidden': 'true' });
  if (d.line.parentElement !== ul) ul.append(d.line);
  d.line.style.top = `${y - top - 1}px`; // 2 px high, on the gap's middle
  return gap;
}

/** The drag shown no more and the scroll stopped; the listeners stay until the release, which then selects nothing. */
function stopOrderDrag() {
  const d = orderDrag;
  d.on = false;
  d.cancelled = true;
  if (d.frame) cancelAnimationFrame(d.frame);
  d.frame = 0;
  d.line?.remove();
  for (const t of ownTiles()) t.classList.remove('dragged');
  $('#list')?.classList.remove('reordering');
}

/** The press over: nothing of it left, no listener either. */
function endOrderDrag() {
  stopOrderDrag();
  removeEventListener('pointermove', orderMove);
  removeEventListener('pointerup', orderUp);
  removeEventListener('pointercancel', orderCancel);
  removeEventListener('keydown', orderEscape, true);
  removeEventListener('blur', orderLost);
  document.removeEventListener('visibilitychange', orderHidden);
  orderDrag = null;
}

/** The window lost the focus or the page was hidden during a press: its release will not come here; no change. */
function orderLost() {
  if (orderDrag) endOrderDrag();
}
function orderHidden() {
  if (document.visibilityState === 'hidden') orderLost();
}

/** The click that follows a drag's release, kept from the tile: a drag never selects. It comes in the same turn as the
 *  release, so the catcher goes at the next one. */
function quietClick() {
  const stop = e => { e.stopPropagation(); e.preventDefault(); };
  document.addEventListener('click', stop, true);
  setTimeout(() => document.removeEventListener('click', stop, true), 0);
}

/** The release: a press that never moved is a click (it selects the setup, as before); a drag released over the list's
 *  column puts the setup at the line's place; elsewhere, after Escape, or with its setup gone, nothing changes. */
function orderUp(e) {
  const d = orderDrag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.on && !d.cancelled) { endOrderDrag(); return; }
  d.x = e.clientX;
  d.y = e.clientY;
  const gap = d.on ? placeOrderDrag() : -1;
  const r = $('#list').getBoundingClientRect(), key = d.key;
  endOrderDrag();
  quietClick();
  if (gap < 0 || d.x < r.left || d.x > r.right) return;
  const list = ownInOrder(), from = list.findIndex(s => ownKey(s) === key);
  const to = gap > from ? gap - 1 : gap;
  if (from >= 0 && to !== from && !listEditing && canEditList()) moveInGame(moved(list, from, to), key, false); // its own place: nothing written
}

/** The pointer taken by the browser (a touch turned into a scroll, a lost window): no change. */
function orderCancel(e) {
  if (orderDrag && e.pointerId === orderDrag.id) endOrderDrag();
}

/** Escape during a drag: no change, and the page's own keys do not get it. */
function orderEscape(e) {
  if (e.key !== 'Escape' || !orderDrag?.on) return;
  e.preventDefault();
  e.stopPropagation();
  stopOrderDrag();
}

/** While dragging, each frame: near the top or bottom edge of what scrolls (the list's own box when it scrolls, else the
 *  page) scroll it, faster the nearer, and place the line again. */
function orderScroll() {
  const d = orderDrag;
  if (!d?.on) return;
  d.frame = requestAnimationFrame(orderScroll);
  const box = $('#list'), inBox = box.scrollHeight > box.clientHeight + 1;
  const r = inBox ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight };
  const near = d.y < r.top + EDGE_PX ? d.y - r.top - EDGE_PX : d.y > r.bottom - EDGE_PX ? d.y - r.bottom + EDGE_PX : 0;
  if (!near) return;
  const step = Math.sign(near) * Math.min(EDGE_STEP_MOST, Math.ceil(Math.abs(near) / 3));
  if (inBox) box.scrollTop += step;
  else scrollBy(0, step);
  placeOrderDrag();
}

/** ArrowUp and ArrowDown on a setup's grip: one place up or down, one write for each (moveInGame), and the focus on that
 *  setup's grip in the list drawn again. The keys stop here: the replay and the 3D view take arrow keys on the page. A
 *  key pressed while a write is under way does nothing. */
function gripKey(e, key) {
  if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  e.preventDefault();
  e.stopPropagation();
  if (listEditing || !canEditList()) return;
  const list = ownInOrder(), from = list.findIndex(s => ownKey(s) === key), to = from + (e.key === 'ArrowUp' ? -1 : 1);
  if (from < 0 || to < 0 || to >= list.length) return;
  moveInGame(moved(list, from, to), key, true);
}

// ------------------------------------------------------------------ tooltips and warnings

/**
 * A paragraph that starts with a bold lead-in: the lead-in, then the rest's sentences, with the
 * space between them that `sentences` puts (none after a lead-in that ends in a wide character).
 */
const lead = (b, ...rest) => [h('b', {}, b), sentences(b, ...rest).slice(b.length)];

// one key per sentence; a paragraph's sentences joined by `sentences`
const TIPS = {
  weight: [sentences(tr('The weight on each axle with fuel and crew.'), tr('It is the same for every setup of this car.'),
    tr('Raising or lowering one end tilts the body and moves a very small part of the weight to the other axle.'),
    tr('The page leaves that out to keep the model simple.'))],
  bump: [
    sentences(tr('A rubber block the suspension meets when it compresses far enough.'),
      tr('It pushes back harder the more it is squashed, so the suspension never hits metal.')),
    lead(tr('… mm of wheel travel free:'), tr('how far the wheel can still go up from ride height before it touches the rubber.')),
    lead(tr('Touching, carries …% of the weight:'), tr('the car already sits on the rubber at rest.'),
      tr('Over bumps that corner is much stiffer than its spring alone.')),
  ],
  droop: [
    tr('The limit on how far the suspension can extend, for example a wheel hanging in a dip or lifted off the ground.'),
    lead(tr('… mm of wheel travel free:'), tr('how far the wheel can still drop from ride height before it reaches the droop stop.')),
    lead(tr('Topped out, pulls down … N:'),
      tr('the spring pushes up harder than the car weighs, so the suspension sits fully extended and the stop holds the body down with that force.'),
      tr('That wheel cannot drop any further into a dip.')),
  ],
  rideHeight: [sentences(tr('How far the body can drop at each axle before its floor touches the ground.'),
    tr("The floor's shape comes from the game's own model of the car."),
    tr('Mud flaps and suspension arms can hang lower.'), tr("The tyres' squash under the car's weight is included."))],
  wheelRate: [sentences(tr('How stiff the suspension is at the wheel.'),
    tr('Think about it as an effective spring rate after taking into account the levers.'))],
  motionRatio: [sentences(tr('How far the spring moves for each millimetre of wheel movement.'),
    tr('0.58 means 5.8 mm of spring for 10 mm of wheel.'), tr('Wheel rate = spring rate × motion ratio².'))],
  rake: [sentences(tr('How much the body is tilted nose-down or nose-up, measured between the two axles.'),
    tr('0 mm: the body is level.'), tr('A positive number: the rear is higher than the front.'))],
  camber: [sentences(tr('The camber the wheel really has where the car rests with this setup.'),
    tr('The Camber setting is exact only at the height the car was designed to sit at.'),
    tr('Higher or lower than that, the suspension arms tilt the wheel a little, so this number can differ from the setting.'))],
  toe: [sentences(tr('The toe each wheel really has where the car rests with this setup.'),
    tr('The Toe setting is a length in metres; this is the angle it gives.'),
    tr('The angle also changes a little with the height the car sits at.'))],
  frequency: [sentences(tr("How many times per second the car would bounce on that axle's springs, without the dampers."),
    tr('Higher means a firmer, busier ride; lower means softer, with more body movement.'))],
};
const APPROX = tr("If the car drives fine, don't worry about it.");

/** A small "?" that shows `lines` (strings or arrays of nodes, one paragraph each) on hover or focus. */
function tip(...lines) {
  const btn = h('button', { type: 'button', class: 'qtip', 'aria-label': tr('What is this?') }, '?');
  const paras = lines.filter(Boolean);
  const show = () => {
    let box = document.getElementById('tipbox');
    if (!box) { box = h('div', { id: 'tipbox', class: 'tipbox', role: 'tooltip' }); document.body.append(box); }
    box.replaceChildren(...paras.map(l => h('p', {}, ...[].concat(l).map(x => (typeof x === 'string' ? x : x.cloneNode(true))))));
    box.hidden = false;
    const r = btn.getBoundingClientRect();
    const w = box.offsetWidth, hh = box.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left));
    const below = r.bottom + 6 + hh < innerHeight;
    box.style.left = `${left}px`;
    box.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - hh - 6)}px`;
  };
  const hide = () => { const box = document.getElementById('tipbox'); if (box) box.hidden = true; };
  btn.addEventListener('mouseenter', show);
  btn.addEventListener('focus', show);
  btn.addEventListener('mouseleave', () => { if (document.activeElement !== btn) hide(); });
  btn.addEventListener('blur', hide);
  btn.addEventListener('click', show); // touch: a tap shows it
  return btn;
}

/** Drive round 141 part A: the stops an axle sits on at rest, pure from the measures M (none: nothing): [{ kind, w, stop, pct }],
 *  the kind (`front bump`, `rear bump`, `front droop`, `rear droop`) what the closed box remembers, never the percentage. */
function stopKinds(M) {
  if (!M) return [];
  const out = [];
  for (const w of ['front', 'rear']) {
    const m = M[w].m;
    if (m.bump?.compression > 0) out.push({ kind: `${w} bump`, w, stop: 'bump', pct: Math.round(m.bump.share * 100) });
    if (m.droop?.compression > 0) out.push({ kind: `${w} droop`, w, stop: 'droop', pct: 0 });
  }
  return out;
}

/** The axles sitting on a stop at rest: [{ kind, text }]. */
function stopWarnings() {
  // one key per axle: the axle's word is part of the sentence
  return stopKinds(S.measures).map(({ kind, w, stop, pct }) => ({ kind, text: stop === 'bump'
    ? (w === 'front' ? tr('Front sits on its bump stop: {0}% of the weight', pct) : tr('Rear sits on its bump stop: {0}% of the weight', pct))
    : (w === 'front' ? tr('Front topped out on its droop stop') : tr('Rear topped out on its droop stop')) }));
}

// drive round 141 part A: the kinds of the warnings shown now, and the kinds the player closed (nothing is kept in the browser)
const WARN_BOX = { kinds: [], closed: [] };

/** The × of the warning box: the box is closed for the kinds of warning it shows now (renderWarnings opens it again for a new kind). */
function closeWarnings() {
  WARN_BOX.closed = [...WARN_BOX.kinds];
  const box = $('#warnbox');
  if (box) box.hidden = true;
}

/** Bottom right of the 3D view: every warning about this setup, or nothing. Round 141: closed with its × by kind (warningBox). */
function renderWarnings() {
  const box = $('#warnbox');
  if (!box || !S.current) return;
  const label = new Map(S.data.params.map(p => [p.id, gameText('setting', p.label)]));
  const stops = stopWarnings();
  const values = problems(P(), S.current.values).map(x => ({ kind: x.id, text: tr('{0}: not a legal value', label.get(x.id) ?? x.id) }));
  const lines = [...stops, ...values];
  WARN_BOX.kinds = lines.map(l => l.kind);
  const shown = warningBox(WARN_BOX.kinds, WARN_BOX.closed);
  WARN_BOX.closed = shown.closed;
  box.hidden = !shown.show;
  box.replaceChildren(...lines.map(l => h('p', {}, l.text)), ...(stops.length ? [h('p', { class: 'approx' }, APPROX)] : []),
    ...(lines.length ? [h('button', { type: 'button', class: 'warnclose', title: tr('Close'), 'aria-label': tr('Close'), onclick: closeWarnings }, '×')] : []));
}

function measureRows() {
  const M = S.measures;
  // with a reference (S.refMeasures), each value cell's second line: the reference's value in its short form
  // (reference.js shortMeasures), dimmer when it is the same as the value above it; without one, nothing
  const R = S.refMeasures;
  const short = R ? { own: shortMeasures(M, S.axles, S.game), ref: shortMeasures(R, S.axles, S.game) } : null;
  const refLine = (key, w) => {
    if (!short) return null;
    const own = w ? short.own[key][w] : short.own[key], ref = w ? short.ref[key][w] : short.ref[key];
    return h('span', { class: 'mref' + (own === ref ? ' same' : '') }, ref);
  };
  const both = (label, fn, note, help, key) => h('tr', {},
    h('th', {}, label, help && tip(...help), note && h('span', { class: 'mnote' }, note)),
    h('td', {}, fn('front'), refLine(key, 'front')), h('td', {}, fn('rear'), refLine(key, 'rear')));
  // rake: the body's tilt between the axles, 0 = level (given.js rakeOf, which the run analysis' setup tool uses too)
  const { rake, pitchDeg } = rakeOf(S.game, M);
  const toe = w => {
    const t = M[w].m.toeOut;
    if (Math.abs(t) < 0.005) return '0.00°';
    const deg = Math.abs(t).toFixed(2);
    return t > 0 ? tr('{0}° out', deg) : tr('{0}° in', deg);
  };
  const kn = x => `${(x / 1000).toFixed(1)} kN/m`;
  const touching = w => M[w].m.bump && M[w].m.bump.compression > 0;
  // wheel travel free to a stop, with its share of the travel between the two stops
  const freeText = (w, free) => {
    const { bump, droop } = M[w].m;
    const total = bump && droop ? bump.freeAtWheel + droop.freeAtWheel : null;
    const at = Math.round(free * 1000);
    // resting on the other stop, the wheel is already past its contact point: all of it is free
    return total > 0 ? tr('{0} mm ({1}%) of wheel travel free', at, Math.min(100, Math.round(100 * free / total)))
      : tr('{0} mm of wheel travel free', at);
  };
  // a dim note after a value: a space before it, unless the translation starts with a wide character
  const afterValue = text => (isWide(text[0]) ? text : ` ${text}`);
  const stopCell = w => {
    const b = M[w].m.bump;
    if (!b) return '—';
    if (b.compression > 0) {
      return h('span', { class: 'bad' }, ...withNodes(tr('touching: carries {0}% of the weight {1}'), Math.round(b.share * 100),
        h('span', { class: 'dim' }, tr('{0} N, {1} mm into the rubber', Math.round(b.force), (b.compression * 1000).toFixed(1)))));
    }
    return freeText(w, b.freeAtWheel);
  };
  const stopNote = which => {
    const kinds = new Set(['front', 'rear'].map(w => M[w].m[which]).filter(Boolean)
      .map(b => (b.retainer ? tr('a strap') : b.mount === 'damper' ? tr('rubber on the damper') : b.mount === 'spring' ? tr('rubber on the spring') : tr('a rubber block'))));
    return kinds.size === 1 ? [...kinds][0] : null;
  };
  const all = Math.round(2 * (S.axles.front.cornerMass + S.axles.rear.cornerMass));
  const pitch = Math.abs(pitchDeg).toFixed(2);
  const rows = [
    both(tr('Weight on the axle'), w => {
      const axle = 2 * S.axles[w].cornerMass, every = 2 * (S.axles.front.cornerMass + S.axles.rear.cornerMass);
      return `${Math.round(axle)} kg (${Math.round(100 * axle / every)} %)`;
    }, tr('{0} kg in all with fuel and crew', all), TIPS.weight, 'weight'),
    both(tr('Ride height'), w => mm(M[w].m.rideHeight), null, TIPS.rideHeight, 'rideHeight'),
    h('tr', {}, h('th', {}, tr('Rake'), tip(...TIPS.rake), h('span', { class: 'mnote' }, tr('body tilt between the axles, 0 = level'))), h('td', { colspan: 2 },
      `${signed(rake * 1000)} mm`, h('span', { class: 'dim' }, afterValue(!Math.round(rake * 1000) ? tr('(level)')
        : rake > 0 ? tr('(rear higher, {0}°)', pitch) : tr('(front higher, {0}°)', pitch))), refLine('rake'))),
    both(tr('Bump stop'), stopCell, stopNote('bump'), TIPS.bump, 'bump'),
    both(tr('Droop stop'), w => {
      const d = M[w].m.droop;
      if (!d) return '—';
      if (d.compression > 0) return h('span', { class: 'bad' }, tr('topped out: pulls down {0} N', Math.round(d.force)));
      return freeText(w, d.freeAtWheel);
    }, stopNote('droop'), TIPS.droop, 'droop'),
    both(tr('Wheel rate').replaceAll('\u200b', ''), w => touching(w)
      ? h('span', {}, ...withNodes(tr('{0} with the bump stop {1}'), kn(M[w].m.wheelRate), h('span', { class: 'dim' }, tr('spring alone {0}', kn(M[w].m.springRate)))))
      : kn(M[w].m.springRate), tr('spring × motion ratio²'), TIPS.wheelRate, 'wheelRate'),
    both(tr('Motion ratio'), w => M[w].m.motionRatio.toFixed(2), null, TIPS.motionRatio, 'motionRatio'),
    both(tr('Ride frequency'), w => {
      const spring = rideFrequency(M[w].m.springRate, S.axles[w].sprungMass);
      return touching(w) ? h('span', {}, ...withNodes(tr('{0} Hz with the bump stop {1}'), M[w].m.frequency.toFixed(2),
        h('span', { class: 'dim' }, tr('spring alone {0} Hz', spring.toFixed(2)))))
        : `${spring.toFixed(2)} Hz`;
    }, null, TIPS.frequency, 'frequency'),
    both(tr('Camber at ride height'), w => `${M[w].m.camber.toFixed(2)}°`, null, TIPS.camber, 'camber'),
    both(tr('Toe per wheel'), toe, tr('at ride height'), TIPS.toe, 'toe'),
    both(tr('Tyre'), w => h('span', {}, M[w].tyre.code, h('span', { class: 'dim' },
      afterValue(tr('{0} wide, {1} tall', Math.round(M[w].tyre.width * 1000), Math.round(M[w].tyre.radius * 2000))))), null, null, 'tyre'),
    both(tr('Tyre stiffness'), w => h('span', {}, `${(M[w].stiffness / 1000).toFixed(0)} kN/m`,
      h('span', { class: 'dim' }, afterValue(tr('squashed {0} mm at rest', (M[w].squash * 1000).toFixed(1))))), tr("the game's carcass rate plus a gain per psi"), null, 'tyreStiffness'),
    both(tr('Brake disc'), w => M[w].disc ? `${Math.round(M[w].disc.diameter * 1000)} × ${Math.round(M[w].disc.thickness * 1000)} mm` : '—', null, null, 'disc'),
  ];
  return rows;
}

function renderMeasures() {
  pinSoon(); // round 142 part B: pinned, the box's room worked out again
  const el = $('#measures');
  if (!S.measures) {
    el.replaceChildren(h('h2', {}, tr('Measurements')), h('p', { class: 'cap' }, tr('Loading…')));
    return;
  }
  const M = S.measures;
  // one pair of sentences per axle: the axle's word is part of both
  const warn = ['front', 'rear'].filter(w => M[w].m.bump?.compression > 0).map(w => {
    const m = M[w].m;
    const share = Math.round(m.bump.share * 100), wheel = (m.wheelRate / 1000).toFixed(0), spring = (m.springRate / 1000).toFixed(0);
    return h('p', { class: 'cap axlewarn' }, w === 'front'
      ? sentences(tr('Front: sits on its bump stop.'),
        tr("The rubber carries {0}% of the corner's weight, so over bumps the front is much stiffer than its spring alone: {1} kN/m at the wheel instead of {2} kN/m.", share, wheel, spring))
      : sentences(tr('Rear: sits on its bump stop.'),
        tr("The rubber carries {0}% of the corner's weight, so over bumps the rear is much stiffer than its spring alone: {1} kN/m at the wheel instead of {2} kN/m.", share, wheel, spring)));
  });
  el.replaceChildren(
    h('div', { class: 'mhead' },
      h('h2', {}, tr('Measurements')),
      h('label', { class: 'exag pinbox', title: tr('Keep the measurements in view beside the setup values') },
        h('input', { type: 'checkbox', id: 'pinmeasures', checked: !!S.pinMeasures, onchange: e => setPinMeasures(e.target.checked) }), tr('Pin'))),
    // with a reference: whose the second line of each cell is, under the heading
    ...(S.refMeasures ? [h('p', { class: 'mlegend' }, h('i', { 'aria-hidden': 'true' }), tr('{0} (reference)', refSetup()?.name ?? ''))] : []),
    h('p', { class: 'cap' }, tr("Worked out from the car's geometry in the game files.")),
    ...warn,
    ...(stopWarnings().length ? [h('p', { class: 'cap' }, APPROX)] : []),
    h('div', { class: 'mwrap' },
      h('table', { class: 'mtable' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, tr('Front')), h('th', {}, tr('Rear')))),
        h('tbody', {}, ...measureRows()))));
}

/** The tyres fitted: not a setup value, picked per stage in the game. Shown first, right under the setup's name and lines and above its first section, Gearbox, where it is not forgotten. */
function tyrePicker() {
  const locked = setupLocked();
  return h('div', { class: 'ctl tyrectl' },
    h('label', { for: 'compound' }, tr('Tyres fitted')),
    h('select', { id: 'compound', disabled: locked, onchange: e => { if (setupLocked()) return; S.compound = e.target.value; rememberCurrent(); shareGearing(); renderAll(); } },
      ...S.data.compounds.map(c => h('option', { value: c.id, selected: c.id === S.compound }, gameText('compound', c.label)))),
    h('span', { class: 'hint' }, tr('Picked per stage in the game, not part of the setup.')));
}

/** A setting's control: a stepper for a number, a select for an option. `bad`: the value has an error (the field gets the
 *  red border); `line`: the id of the line under the setting's name that says what is wrong or what was done (none: null). */
function control(p, { bad = Boolean(S.errors[p.id]), line = null } = {}) {
  const v = S.current.values[p.id];
  const base = S.current.base[p.id];
  const locked = setupLocked(); // while a run is loaded: shown as it is, not changed
  const name = gameText('setting', p.label); // the setting's name in the game's words; p.label stays the data's
  if (!isNumeric(p)) {
    const opts = options(p, S.current.values);
    return h('select', { id: `in-${p.id}`, class: bad ? 'bad' : null, disabled: locked, onchange: e => setValue(p.id, e.target.value), 'aria-label': name,
      'aria-invalid': bad ? 'true' : null, 'aria-describedby': line },
      ...opts.map(o => h('option', { value: o.id, selected: o.id === v }, gameText('option', o.label))));
  }
  const d = decimals(p.step);
  const input = h('input', {
    id: `in-${p.id}`, class: 'num' + (bad ? ' bad' : ''), type: 'text', inputmode: 'decimal', disabled: locked,
    value: v === undefined ? '' : Number(v).toFixed(d), 'aria-label': `${name}${p.unit ? ', ' + p.unit : ''}`,
    'aria-invalid': bad ? 'true' : null, 'aria-describedby': line,
    onkeydown: e => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        setValue(p.id, step(p, v, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey ? 10 : 1));
        requestAnimationFrame(() => document.getElementById(`in-${p.id}`)?.focus());
      } else if (e.key === 'Enter') e.target.blur();
      else if (e.key === 'Escape') { e.target.value = Number(v).toFixed(d); delete S.errors[p.id]; e.target.blur(); }
    },
    onchange: e => {
      if (setupLocked()) return; // no value, and no error for a text that can no longer be finished
      const r = parse(p, e.target.value);
      if (!r.ok) { S.errors[p.id] = r.error; delete S.notes[p.id]; renderEditor(); return; }
      delete S.errors[p.id];
      if (r.note) S.notes[p.id] = r.note; else delete S.notes[p.id];
      setValue(p.id, r.value);
    },
  });
  const btn = (dir, label) => h('button', {
    type: 'button', class: 'stepbtn', 'aria-label': dir > 0 ? tr('Increase {0}', name) : tr('Decrease {0}', name),
    disabled: locked || (dir > 0 ? v >= p.max : v <= p.min),
    onclick: e => { delete S.errors[p.id]; delete S.notes[p.id]; setValue(p.id, step(p, v, dir, e.shiftKey ? 10 : 1)); },
  }, label);
  // where the value sits in the allowed range; the tick is the setup's own value
  const pct = x => `${(Math.max(0, Math.min(1, (x - p.min) / (p.max - p.min || 1))) * 100).toFixed(2)}%`;
  const bar = h('span', { class: 'rangebar', title: rangeTip(p, locked) },
    h('span', { class: 'rangefill', style: `width:${pct(v)}` }),
    base !== undefined && h('span', { class: 'rangebase', style: `left:${pct(base)}` }),
    h('span', { class: 'rangepos', style: `left:${pct(v)}` }));
  scrubbable(p, input, bar);
  return h('span', { class: 'stepper' }, btn(-1, '−'), h('span', { class: 'numwrap' }, input, bar), btn(1, '+'));
}

/** A value kept in range and on the step grid. */
function onGrid(p, raw) {
  const c = check(p, Math.max(p.min, Math.min(p.max, raw)));
  return c.ok ? c.value : raw;
}

/**
 * Big changes fast. Drag left or right on the number to scrub through the whole range (300 px
 * for all of it; Shift for a tenth of that); a click without a drag still lets you type. Click or
 * drag on the bar under it to jump straight to that point of the range.
 */
function scrubbable(p, input, bar) {
  let drag = null;
  const start = (e, kind) => {
    if (e.button !== 0 || setupLocked()) return;
    drag = { kind, x0: e.clientX, v0: S.current.values[p.id], moving: kind === 'bar', id: e.pointerId };
    if (kind === 'bar') {
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      document.body.classList.add('scrubbing');
      move(e);
    }
  };
  const move = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.kind === 'number' && !drag.moving) {
      if (Math.abs(e.clientX - drag.x0) < 4) return;
      drag.moving = true;
      input.setPointerCapture(e.pointerId);
      input.blur();
      window.getSelection()?.removeAllRanges();
      document.body.classList.add('scrubbing');
    }
    e.preventDefault();
    const span = p.max - p.min;
    let raw;
    if (drag.kind === 'bar') {
      const r = bar.getBoundingClientRect();
      raw = p.min + span * (e.clientX - r.left) / (r.width || 1);
    } else {
      raw = drag.v0 + (e.clientX - drag.x0) * span / 300 * (e.shiftKey ? 0.1 : 1);
    }
    setLive(p, onGrid(p, raw));
  };
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moving;
    drag = null;
    document.body.classList.remove('scrubbing');
    if (moved) { delete S.errors[p.id]; delete S.notes[p.id]; rememberCurrent(); anchored(p.id, renderAll); }
  };
  input.addEventListener('pointerdown', e => start(e, 'number'));
  // a click (not a drag) selects the number, so typing replaces it
  input.addEventListener('focus', () => setTimeout(() => { if (document.activeElement === input) input.select(); }));
  bar.addEventListener('pointerdown', e => start(e, 'bar'));
  for (const el of [input, bar]) {
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}

let liveFrame = 0;
/** Set a value while it is being dragged: this row now, the measurements and 3D once per frame. */
function setLive(p, v) {
  if (setupLocked() || v === S.current.values[p.id]) return; // locked: nothing written, nothing counted
  trackEvent('setups-edit-value');
  S.current.values = settle(P(), { ...S.current.values, [p.id]: v });
  S.saved = '';
  const input = document.getElementById(`in-${p.id}`);
  if (!input) return;
  input.value = Number(v).toFixed(decimals(p.step));
  const row = input.closest('.prow');
  const f = `${(Math.max(0, Math.min(1, (v - p.min) / (p.max - p.min || 1))) * 100).toFixed(2)}%`;
  row.querySelector('.rangefill').style.width = f;
  row.querySelector('.rangepos').style.left = f;
  row.classList.toggle('changed', v !== S.current.base[p.id]);
  // the reference's value beside it: dimmer while the two are the same
  const ref = row.querySelector('.refv');
  if (ref) ref.classList.toggle('same', sameValue(p, v, ref.dataset.v === undefined ? undefined : Number(ref.dataset.v)));
  if (liveFrame) return;
  liveFrame = requestAnimationFrame(() => anchored(p.id, () => {
    liveFrame = 0;
    compute();
    renderMeasures();
    renderView();
    if (!S.replay) drawReadout(); // a loaded run shows its moment (replayFrame)
  }));
}

function renderEditor() {
  pinSoon(); // round 142 part B: the columns' end may have moved
  const el = $('#editor');
  if (!S.current) return;
  const diff = changed(P(), S.current.values, S.current.base);
  const bad = new Map(problems(P(), S.current.values).map(x => [x.id, x.error]));
  const focused = document.activeElement?.id;
  const locked = setupLocked();
  // the reference (refSetup): its value of each setting in the third column, as the control would show it, dimmer when it
  // is the same as the value on screen; no unit, no difference
  const ref = S.ref ? refSetup() : null;
  const refCell = p => {
    const v = ref.values[p.id], text = refValueText(p, v);
    return h('span', { class: 'refv' + (sameValue(p, S.current.values[p.id], v) ? ' same' : ''), title: `${ref.name}: ${text}`,
      'data-v': isNumeric(p) && v !== undefined && v !== null ? String(v) : null }, text);
  };
  const sections = [];
  let cur = null;
  for (const p of P()) {
    if (!cur || cur.name !== p.section) { cur = { name: p.section, rows: [] }; sections.push(cur); }
    const unit = p.unit && isNumeric(p) ? p.unit : '';
    // one key per form: with a unit or without, with steps or without
    const lo = isNumeric(p) ? check(p, p.min).value.toFixed(decimals(p.step)) : '', hi = isNumeric(p) ? p.max.toFixed(decimals(p.step)) : '';
    const range = !isNumeric(p) ? ''
      : unit ? (p.step ? tr('{0} to {1} {2}, steps of {3}', lo, hi, unit, p.step) : tr('{0} to {1} {2}', lo, hi, unit))
        : p.step ? tr('{0} to {1}, steps of {2}', lo, hi, p.step) : tr('{0} to {1}', lo, hi);
    // an error (one typed, then a value not legal) or a note: one line under the setting's name, cut to its cell, the whole
    // text in its title, tied to the field for a screen reader; the row keeps its height
    const err = S.errors[p.id] || bad.get(p.id) || '', note = err ? '' : S.notes[p.id] || '';
    const line = err || note ? `pline-${p.id}` : null;
    cur.rows.push(h('div', { class: 'prow' + (diff.has(p.id) ? ' changed' : '') },
      h('span', { class: 'pname' },
        h('label', { class: 'plabel', for: `in-${p.id}`, title: range }, gameText('setting', p.label)),
        line && h('span', { class: err ? 'perr' : 'pnote', id: line, title: err || note }, err || note)),
      h('span', { class: 'pctl' }, control(p, { bad: Boolean(err), line }), unit && h('span', { class: 'unit' }, unit)),
      h('span', { class: 'pref' }, ref && refCell(p)),
      diff.has(p.id) ? h('button', { type: 'button', class: 'reset', disabled: locked, title: tr('Back to {0}', format(p, S.current.base[p.id])),
        onclick: () => { delete S.errors[p.id]; delete S.notes[p.id]; setValue(p.id, S.current.base[p.id]); } }, tr('reset')) : h('span')));
  }
  const from = S.current.kind === 'default' ? tr("The game's default setup, ACR {0}.", S.data.gameVersion)
    : S.current.kind === 'run' ? tr('From the run file.')
      : S.current.kind === 'link' ? tr('From a link.')
        : tr('Your setup for {0}, made in ACR {1}.', S.current.track, S.current.version);
  el.replaceChildren(
    h('div', { class: 'edhead' },
      h('h2', {}, shownName(S.current)),
      h('p', { class: 'cap' }, sentences(from, !locked && tr('Type a value or use − and + (Shift for ten steps, arrow keys in a field).'))),
      ...(locked ? [h('p', { class: 'cap lockline' }, sentences(tr('The setup is locked while a run is loaded.'), tr('Close the run to change it.')))] : []),
      // its own line, always there (empty while nothing changed), so the header keeps its height
      h('p', { class: 'cap changedline' }, !diff.size ? '' : diff.size > 1 ? tr('{0} values changed.', diff.size) : tr('{0} value changed.', diff.size))),
    tyrePicker(),
    // the reference's name at its column, with the × that removes it: a line always there (empty without a reference), so
    // nothing moves when one is chosen; .refgap stands for the columns before it (app.css)
    h('div', { class: 'refhead' }, h('span', { class: 'refgap' }), h('span', { class: 'refname' }, ...(ref ? [
      ...withNodes(tr('Reference: {0}'), h('b', { title: ref.name }, ref.name)),
      h('button', { type: 'button', class: 'refx', title: tr('Remove the reference'), 'aria-label': tr('Remove the reference'),
        onclick: () => setRef(null, { focus: { kind: ref.kind, key: ref.key } }) }, '×')] : []))),
    // the Gearbox's heading line also leads to the whole Gearing calculator tab, at its right end
    ...sections.map(s => h('div', { class: 'psection' }, s.name === 'Gearbox'
      ? h('div', { class: 'phead' }, h('h3', {}, gameText('section', s.name)),
        h('a', { class: 'gearlink', href: '../gears/', onclick: () => trackEvent('setups-open-gearing') }, tr('Go to the gearing calculator')))
      : h('h3', {}, gameText('section', s.name)), ...s.rows)));
  el.classList.toggle('locked', locked);
  // with a reference its column has a least width, and in a narrow editor its value goes under the control (app.css)
  el.classList.toggle('hasref', Boolean(ref));
  // the field that had the focus gets it back; a locked editor has no field to take it
  if (focused && !locked) document.getElementById(focused)?.focus();
}

function renderView() {
  const empty = $('#viewempty');
  // a loaded run draws (replayFrame), with the setup as it is now
  if (S.replay && S.measures) { empty.hidden = true; RP.dirty = true; return; }
  // the live simulation draws, unless the setup just changed and it is not rebuilt yet
  if (simCurrent() && S.measures) { empty.hidden = true; return; }
  if (!S.measures) {
    view.set(null);
    empty.hidden = false;
    empty.textContent = tr('Loading…');
    return;
  }
  empty.hidden = true;
  // drive round 129 fix round 1: this view at rest stands in for the simulation, so the simulation draws its own moment
  // the first frame it is current again (simFrame), also when nothing is rebuilt: a change undone within the 300 ms it
  // waits (the Floor box ticked again, the tyre chosen back) makes it current with this view still on screen
  SIM.dirty = true;
  // drive round 129 fix 1: with the floor out of the contact (the Floor checkbox unticked) nothing touches: no red, give 0
  const L = viewLayout({ car: S.game, axles: S.measures });
  const contact = floorInContact() ? restContact(L) : floorContact([], { front: L.zf, rear: L.zr });
  view.set({ car: S.game, axles: Object.fromEntries(['front', 'rear'].map(w => [w,
    { axle: S.axles[w], m: S.measures[w].m, tyre: S.measures[w].tyre, disc: S.measures[w].disc, loadedRadius: S.measures[w].loadedRadius, grounded: contact.grounded[w], give: contact.give[w],
      ring: S.measures[w].ring }])), touching: contact.touching });
}

boot().catch(e => {
  console.error(e);
  root.replaceChildren(h('p', { class: 'bad' }, tr('The Setups tab could not start: {0}', e.message)));
});
