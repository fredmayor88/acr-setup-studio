// The list of setups at the left of a car's Gearing calculator tab (js/app.js): the same tiles as the Setups tab's list
// (setupList.js), which only pick a setup. A pick makes it the car's kept setup (gearSync.js writeCurrent), shares its
// gearing and shows it, as picking it on the Setups tab and coming back would. Nothing here writes the game's file, the
// browser's copy of it or anything about the companion app: the player's own setups are read from the save file the
// Setups tab keeps in the browser (store.js), or from the companion app when the Setups tab connected to it before and the
// browser asks nothing. Read only, and silently when that fails: the list then says where to list them.

import { sentences, tr } from '../i18n.js';
import { COMPANION_KEY, LIST_KEY, PICKED_FROM, defaultLine, defaultSetup, defaultTitle, fileOrder, keptValues, listToggle, ownKey,
  ownLines, ownSetup, tile } from './setupList.js';
import { paramsForSurface, runSetupOwn, saveSetupValues, setupCar, startCompound } from './runsetup.js';
import { changed, problems, settle } from './model.js';
import { carSetups, parseSave } from './savefile.js';
import * as store from './store.js';
import { applyToSetups, onCurrentChange, publish, read as readShared, readCurrent, recordFromSetups,
  writeCurrent } from '../gearSync.js';
import { track } from '../tracking.js';

const KINDS = ['default', 'save', 'run', 'link'];
const isRecord = x => !!x && typeof x === 'object' && !Array.isArray(x);

// ------------------------------------------------------------------ what the list knows (no document)

/** The setup the car's tabs show, as a list source { kind, key }: the kept one (`kept`: gearSync readCurrent's), or the
 *  car's first game default when nothing usable is kept, or a default the car no longer has is kept (as the Setups tab
 *  then opens on its first default: page.js restoreCurrent). */
export function currentSource(data, kept) {
  if (isRecord(kept) && KINDS.includes(kept.kind) && typeof kept.key === 'string'
      && (kept.kind !== 'default' || data.setups.some(s => s.name === kept.key))) return { kind: kept.kind, key: kept.key };
  return { kind: 'default', key: data.setups[0].name };
}

/**
 * A setup of the list as it is: `{ name, values, surface, track, version, index }`, a run file's or a link's also with
 * `entry`; null when the list does not have it. `mine`: the player's own setups (savefile.js carSetups'), null when they
 * cannot be listed; `extra`: the run file's or link's setup in the list, `{ kind, entry }` (keptEntry's), or null.
 */
export function setupFrom(src, { data, paramsFor, mine, extra }) {
  if (src.kind === 'default') return defaultSetup(data, src.key);
  if (src.kind === 'save') return mine ? ownSetup(data, paramsFor, mine, src.key) : null;
  if (extra && extra.kind === src.kind && extra.entry.key === src.key) {
    const e = extra.entry;
    return { name: e.name, values: { ...e.values }, surface: e.surface, track: null, version: null, index: null, entry: e };
  }
  return null;
}

/** Whether two gearing records name a different gear set or a different final-drive ratio (a part only one of them names
 *  does not count, nor do the tyres). */
function gearingDiffers(a, b) {
  if (Number.isInteger(a.set) && Number.isInteger(b.set) && a.set !== b.set) return true;
  const ra = isRecord(a.ratios) ? a.ratios : {}, rb = isRecord(b.ratios) ? b.ratios : {};
  return Object.keys(ra).some(k => Object.hasOwn(rb, k) && ra[k] !== rb[k]);
}

/**
 * Whether the setup on the car's tabs has changes that are not saved, counted as the Setups tab counts them: the kept
 * values (keptValues) with the gearing shared since (`shared`: gearSync read's record, which holds every change made on
 * this tab) on top, against the setup's own values (`own`). The tyres never count. When the setup's own values are not
 * known here (`own` null: not in this list), only whether the gearing shared differs from the kept values' gearing.
 */
export function unsavedChanges({ data, paramsFor, own, kept, shared }) {
  if (!own) {
    if (!isRecord(shared) || !isRecord(kept?.values)) return false;
    return gearingDiffers(shared, recordFromSetups(data.params, kept.values));
  }
  const params = paramsFor(own.surface);
  const values = settle(params, applyToSetups(params, keptValues(data, params, own, kept), shared).values);
  return changed(params, values, own.values).size > 0;
}

/** What a pick of the list setup `src` (`own`: setupFrom's) writes: the kept setup (`current`, as the Setups tab keeps
 *  one: its own values, its tyres, and a run file's or a link's setup itself, marked as a pick here: `from`, which an
 *  open Setups tab follows) and the gearing it shares (`record`). */
export function pickedSetup(data, paramsFor, src, own) {
  const e = own.entry ?? null;
  const compound = e ? e.compound : startCompound(data, own.surface);
  const current = { kind: src.kind, key: src.key, values: own.values, compound,
    ...(e ? { setup: { name: e.name, surface: e.surface, values: e.values, compound: e.compound } } : {}), from: PICKED_FROM };
  return { current, record: recordFromSetups(paramsFor(own.surface), own.values, compound) };
}

/** The widest window, in px, on which the list sits in a row of its own above the charts (app.css: its narrow rule and,
 *  the exact opposite, its folded rule), so beside the open list the charts' column is never under 720 px. The Setups
 *  tab's is 900. */
export const NARROW_PX = 1052;

/** Whether the list starts folded (`stored`: LIST_KEY's value): on a narrow window (NARROW_PX or less) unless it was
 *  opened ('open'), on a wider one only when it was folded ('closed'). */
export const startsCollapsed = (stored, narrow) => (narrow ? stored !== 'open' : stored === 'closed');

/** The car's own setups in a save file's bytes (savefile.js), or null when the file cannot be read. */
export function ownFromSave(bytes, data, stages) {
  try {
    return carSetups(parseSave(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), data.saveId, stages);
  } catch {
    return null;
  }
}

/** The kept run file's or link's setup as the list's entry, `{ kind, entry }` (runsetup.js runSetupOwn's, as the Setups
 *  tab restores it), or null. `car`: runsetup.js setupCar's; `readRunSetup`: runfile.js's. */
export function keptEntry(kept, car, readRunSetup) {
  if (!isRecord(kept) || (kept.kind !== 'run' && kept.kind !== 'link')) return null;
  try {
    const entry = runSetupOwn(readRunSetup(kept.setup), car);
    return entry ? { kind: kept.kind, entry } : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ the list on the page

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(typeof kid === 'object' ? kid : String(kid));
  return n;
};

function stored(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null; // storage blocked: as if nothing was stored
  }
}

const SITE = new URL('../../', import.meta.url);

/**
 * The list in `list` (the <aside> in the grid `grid`), for the car `slug`. `show(record)`: shows a gearing record on the
 * page, as gearing from the Setups tab is shown (app.js takeShared). `first(record)`: the gearing of the setup the list
 * marks when nothing is kept and nothing is shared (a first visit), for the page to show without sharing it. Loads what
 * it needs itself; a failure leaves the list folded away and the page as it was.
 */
export function startGearList({ slug, grid, list, show, first = () => {} }) {
  // data: setups-data/<slug>.json; stages: the game's (.game.json); mine: the own setups (null: not listed); kept: the
  // kept setup; keptExtra: the kept run file's or link's setup (keptEntry), extra: the last one, listed while the page is open
  const L = { data: null, stages: [], paramsFor: null, mine: null, fromApp: false, kept: readCurrent(slug), keptExtra: null, extra: null };
  const narrow = globalThis.matchMedia?.(`(max-width:${NARROW_PX}px)`).matches ?? false;
  grid.classList.toggle('collapsed', startsCollapsed(stored(LIST_KEY), narrow));

  const listed = () => ({ data: L.data, paramsFor: L.paramsFor, mine: L.mine, extra: L.extra });
  // a kept run file's or link's setup is listed by its entry's key, as the Setups tab lists it
  const currentNow = () => (L.keptExtra ? { kind: L.keptExtra.kind, key: L.keptExtra.entry.key } : currentSource(L.data, L.kept));
  const stageName = id => L.stages.find(st => st.id === id)?.name ?? id;

  let keptRun = 0;
  async function readKept(kept) {
    const run = ++keptRun;
    let extra = null;
    if (isRecord(kept) && (kept.kind === 'run' || kept.kind === 'link')) {
      try {
        // the run file reader only for a visitor whose kept setup came from a run file or a link
        const { readRunSetup } = await import('./runfile.js');
        extra = keptEntry(kept, setupCar(L.data, L.stages, L.paramsFor), readRunSetup);
      } catch (e) {
        console.warn('The kept setup from a run file or a link could not be read:', e);
      }
    }
    if (run !== keptRun) return;
    L.kept = kept;
    L.keptExtra = extra;
    if (extra) L.extra = extra;
  }

  function toggled() {
    grid.classList.toggle('collapsed');
    try {
      localStorage.setItem(LIST_KEY, grid.classList.contains('collapsed') ? 'closed' : 'open');
    } catch {
      // storage blocked: the list is folded or open for this visit only
    }
    render();
    list.querySelector('.listtoggle')?.focus();
  }

  function picked(src) {
    const own = setupFrom(src, listed());
    if (!own) return;
    const cur = currentNow(), shown = setupFrom(cur, listed());
    // the first default shown for a kept default the car no longer has: the Setups tab keeps none of that one's values
    const kept = L.keptExtra || (isRecord(L.kept) && L.kept.kind === cur.kind && L.kept.key === cur.key) ? L.kept : null;
    if (unsavedChanges({ data: L.data, paramsFor: L.paramsFor, own: shown, kept, shared: readShared(slug) })
        && !confirm(sentences(tr('Your changes to this setup are not saved.'), tr('Switch anyway?')))) return;
    const { current, record } = pickedSetup(L.data, L.paramsFor, src, own);
    writeCurrent(slug, current);
    publish(slug, record);
    show(record);
    track(src.kind === 'default' ? 'gearing-pick-default' : 'gearing-pick-own');
    keptRun++; // a kept setup still being read is no longer the kept one
    L.kept = current;
    L.keptExtra = own.entry ? { kind: src.kind, entry: own.entry } : null;
    render();
    list.querySelector('[aria-current]')?.focus();
  }

  function render() {
    const { data, paramsFor } = L;
    if (!data) return;
    const cur = currentNow();
    const item = (src, title, sub, warn = '') => tile(h, { title, sub, warn, on: src.kind === cur.kind && src.key === cur.key,
      onpick: () => picked(src) });
    const extra = L.extra ? item({ kind: L.extra.kind, key: L.extra.entry.key }, L.extra.entry.name,
      L.extra.kind === 'link' ? tr('From a link') : tr('From the run file')) : null;
    const defaults = data.setups.map(d => item({ kind: 'default', key: d.name }, defaultTitle(d), defaultLine(data)));
    const mine = (L.mine ? fileOrder(L.mine) : []).map(s => {
      const bad = problems(paramsFor(s.surface), saveSetupValues(data, paramsFor, s)).length;
      const { sub, warn } = ownLines(s, { stage: stageName(s.track), gameVersion: data.gameVersion, bad });
      return item({ kind: 'save', key: ownKey(s) }, s.name, sub, warn);
    });
    list.replaceChildren(listToggle(h, grid.classList.contains('collapsed'), toggled),
      h('div', { class: 'listbody' },
        extra && h('ul', {}, extra),
        h('h3', {}, tr('Game defaults')), h('ul', {}, ...defaults),
        h('h3', {}, tr('Your setups')),
        !L.mine ? h('p', { class: 'hint' }, tr('Open the Setups tab to list them.'))
          : mine.length ? h('ul', { class: 'mine' }, ...mine) : h('p', { class: 'hint' }, tr('None for this car yet.'))));
  }

  // the companion app, when the Setups tab connected to it before and the browser asks nothing; read only
  let app = null, etag;
  async function readApp() {
    const { saveChanged } = await import('./companion.js');
    const status = await app.status();
    if (!saveChanged(status, etag)) return;
    let file = null;
    if (status.save?.found) {
      try {
        file = await app.readSave();
      } catch (e) {
        if (e.code !== 'no-save') throw e; // gone since the status: none
      }
    }
    const mine = file ? ownFromSave(file.bytes, L.data, L.stages) : [];
    etag = file ? file.etag : null;
    if (!mine) return; // a game file this page cannot read: the list stays as it was
    L.mine = mine;
    L.fromApp = true;
    render();
  }
  async function connectApp() {
    if (stored(COMPANION_KEY) !== '1') return;
    const c = await import('./companion.js');
    if (!c.connectsOnLoad(await c.permissionState(globalThis.navigator?.permissions), location.hostname)) return;
    app = c.createCompanion({ fetch: (url, init) => fetch(url, init) });
    await app.find();
    await readApp();
    // back from the game: its file as it is now, read only when it changed
    globalThis.addEventListener?.('focus', () => {
      if (app) readApp().catch(e => { if (e.code === 'unreachable') app = null; });
    });
  }

  async function load() {
    const json = path => fetch(new URL(path, SITE)).then(r => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json();
    });
    const [data, game] = await Promise.all([json(`setups-data/${slug}.json`), json(`setups-data/${slug}.game.json`)]);
    const bySurface = new Map();
    L.paramsFor = surface => {
      const key = surface ?? '';
      if (!bySurface.has(key)) bySurface.set(key, paramsForSurface(data.params, surface));
      return bySurface.get(key);
    };
    L.stages = game.stages ?? [];
    L.data = data;
    // the Setups tab in another browser tab picked or changed the setup, also while this page loaded (read again
    // below); Back or Forward from the bfcache
    onCurrentChange(slug, kept => readKept(kept).then(render));
    globalThis.addEventListener?.('pageshow', e => { if (e.persisted) readKept(readCurrent(slug)).then(render); });
    await readKept(readCurrent(slug));
    render();
    // a first visit: the charts show the gearing of the tile marked (the first default); nothing is written or counted
    if (!readCurrent(slug) && !readShared(slug)) {
      const src = currentNow();
      first(pickedSetup(data, L.paramsFor, src, setupFrom(src, listed())).record);
    }
    // local development (tools/devserver.mjs, ?dev on localhost): the local save file, as the Setups tab reads it
    if (location.hostname === 'localhost' && new URLSearchParams(location.search).has('dev')) {
      L.mine = ownFromSave(await (await fetch('/__save')).arrayBuffer(), data, L.stages);
      render();
      return;
    }
    const kept = await store.get('save').catch(() => null);
    if (kept?.bytes && !L.fromApp) {
      L.mine = ownFromSave(kept.bytes, data, L.stages);
      render();
    }
    await connectApp().catch(() => {}); // not there, or not answering: the list stays as it is
  }

  load().catch(e => {
    console.warn('The list of setups could not be shown:', e);
    grid.classList.add('collapsed'); // nothing to list: the charts take the room
  });
}
