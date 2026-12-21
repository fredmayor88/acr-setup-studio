// The list of setups at the left of a car's Setups tab (js/setups/page.js) and of its Gearing calculator tab (js/app.js,
// through js/setups/gearList.js): what both read of a car's setups, and how both draw a tile. One place for each, so the
// two lists show the same setups with the same words. No page state and no document: each page hands over its data and
// its own element maker `h` (tag, attributes, children; an attribute that is null, undefined or false is left out, as is
// such a child).

import { dateLocale, gameText, tr } from '../i18n.js';
import { saveSetupValues } from './runsetup.js';

/** localStorage: 'closed' = the list folded to its toggle, 'open' = open; the same choice on both tabs. */
export const LIST_KEY = 'acr-setup-studio-setlist';

/** An own setup's key (savefile.js carSetups' entry): its time and name, as the tiles and the kept setup know it. */
export const ownKey = s => s.time.getTime() + s.name;

/** The own setups in the order of the game's file (first on top), the order the game lists them in: a new list. */
export const fileOrder = mine => [...mine].sort((a, b) => a.index - b.index);

/** A game default setup of the car (setups-data/<slug>.json, by its name): `{ name, values, surface, track, version,
 *  index }` with its own copy of the values, or null when the car has none of that name. */
export function defaultSetup(data, key) {
  const d = data.setups.find(s => s.name === key);
  return d ? { name: `${d.surface} · ${d.preset}`, values: { ...d.values }, surface: d.surface, track: null, version: null, index: null } : null;
}

/** An own setup of the car (`mine`: carSetups' entries, by ownKey) in the same shape, its values over the default setup
 *  of its surface (runsetup.js saveSetupValues, with `paramsFor`: the settings per surface); null when it is not there. */
export function ownSetup(data, paramsFor, mine, key) {
  const s = mine.find(x => ownKey(x) === key);
  return s ? { name: s.name, values: saveSetupValues(data, paramsFor, s), surface: s.surface, track: s.track, version: s.version, index: s.index } : null;
}

/** A game default's name as the pages show it: its surface and its preset in the game's words, joined as the data joins
 *  them ('Asfalto · Equilibrado'). */
export const defaultTitle = d => `${gameText('surface', d.surface)} · ${gameText('preset', d.preset)}`;

/** The line under a game default's name. */
export const defaultLine = data => `${tr('Game default')} · ACR ${data.gameVersion}`;

/**
 * The two lines under an own setup's name: `sub`, its stage (`stage`: the stage's name in the game), surface and date;
 * `warn`, made in an older game than `gameVersion` and how many of its values are not legal (`bad`), or '' when neither.
 * One key per form: made in an older game or not, one value not legal or several.
 */
export function ownLines(s, { stage, gameVersion, bad }) {
  const madeIn = (version, n) => (!n ? tr('Made in ACR {0}', version)
    : n > 1 ? tr('Made in ACR {0}: {1} values no longer legal', version, n) : tr('Made in ACR {0}: {1} value no longer legal', version, n));
  const old = !s.version.startsWith(gameVersion + '.');
  return {
    sub: `${gameText('stage', stage)}${s.surface ? ' · ' + gameText('surface', s.surface) : ''} · ${s.time.toLocaleDateString(dateLocale())}`,
    warn: old ? madeIn(s.version.split('.').slice(0, 2).join('.'), bad)
      : bad ? (bad > 1 ? tr('{0} values not legal', bad) : tr('{0} value not legal', bad)) : '',
  };
}

/** The button that folds the list to itself and opens it again. */
export function listToggle(h, collapsed, onclick) {
  return h('button', { type: 'button', class: 'listtoggle', 'aria-expanded': String(!collapsed), onclick },
    collapsed ? tr('Setups ›') : tr('‹ Hide'));
}

/**
 * One tile: an <li> holding the button that picks the setup (`onpick`) with its name, the line under it and the warning
 * line, marked when it is the setup on screen (`on`); then `actions`, the small buttons at its top right corner, siblings
 * of that button (never inside it). `cls`: the tile's classes (false ones left out); `key` and `onpointerdown`: an own
 * setup's whose order can be changed by dragging the tile (the Setups tab only).
 */
export function tile(h, { title, sub = '', warn = '', on = false, onpick, actions = [], cls = [], key = null, onpointerdown = null }) {
  return h('li', { class: cls.filter(Boolean).join(' ') || null, 'data-key': key, onpointerdown },
    h('button', { type: 'button', class: on ? 'on' : '', 'aria-current': on ? 'true' : null, onclick: onpick },
      h('span', { class: 't' }, title), sub && h('span', { class: 's' }, sub), warn && h('span', { class: 'w' }, warn)), ...actions);
}
