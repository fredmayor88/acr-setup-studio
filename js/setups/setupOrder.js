// The order of the player's own setups in the Setups page's list ("Your setups"), as the player puts them. Pure: no DOM
// and no storage here; page.js keeps the text in localStorage per car (ORDER_KEY). Only the list on the page uses it:
// the game's save file is never changed by it, and S.mine keeps its own order (newest first), which other code relies on.
//
// A kept entry is { time (ms), name }: the save file gives a setup no id, so an entry finds its setup by time and name,
// else by the same time (it was renamed), else by the same name (it was saved again, so it has a new time).

/** The localStorage key of a car's order. */
export const ORDER_KEY = slug => `acr-setup-studio-setorder:${slug}`;

/** The stored text -> [{ time, name }]. Anything not well formed counts as none ([]): a damaged or hand-edited text
 *  never throws, and the list is then newest first. */
export function readOrder(text) {
  if (typeof text !== 'string') return [];
  let list;
  try { list = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(list) || !list.every(e => e && typeof e === 'object' && Number.isFinite(e.time) && typeof e.name === 'string')) return [];
  return list.map(e => ({ time: e.time, name: e.name }));
}

/** The text to store for the setups in this order (entries with no setup are gone with it). */
export const writeOrder = setups => JSON.stringify(setups.map(s => ({ time: s.time.getTime(), name: s.name })));

// how an entry finds its setup, tried in this order over the whole list, so an exact match is never taken by a looser one
const MATCHES = [
  (s, e) => s.time.getTime() === e.time && s.name === e.name,
  (s, e) => s.time.getTime() === e.time, // renamed
  (s, e) => s.name === e.name, // saved again: the first of that name in `mine`, the newest
];

/** The setups `mine` (S.mine: newest first) in the kept order: the ones with no entry (new) on top, newest first, then
 *  the kept ones. Each setup and each entry is used once, so two setups of the same time and name both stay. A new list. */
export function inOrder(mine, kept) {
  const at = new Array(kept.length).fill(-1), used = new Set();
  for (const match of MATCHES) {
    kept.forEach((e, k) => {
      if (at[k] >= 0) return;
      const i = mine.findIndex((s, j) => !used.has(j) && match(s, e));
      if (i >= 0) { at[k] = i; used.add(i); }
    });
  }
  const fresh = mine.filter((_, j) => !used.has(j)).sort((a, b) => b.time.getTime() - a.time.getTime());
  return [...fresh, ...at.filter(i => i >= 0).map(i => mine[i])];
}

/** The list with the item at `from` taken out and put at `to` (its place in the new list, held to the ends). A new list. */
export function moved(list, from, to) {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item);
  return out;
}
