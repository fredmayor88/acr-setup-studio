// The browser's own storage (IndexedDB) for the Setups tab: the save file the player opened,
// kept until they open another or close it, so it is still there after a visit to another page
// or a reload; and the drive each tab loaded last (drive round 146: under a key of the tab's own, see
// claimDrive). Nothing leaves the browser.

const DB = 'acr-car-lab-setups', STORE = 'files';

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req?.result); };
    t.onerror = t.onabort = () => { db.close(); reject(t.error); };
  });
}

export const get = key => tx('readonly', s => s.get(key));
export const put = (key, value) => tx('readwrite', s => s.put(value, key));
export const remove = key => tx('readwrite', s => s.delete(key));
export const keys = () => tx('readonly', s => s.getAllKeys());

// Drive round 146: each tab keeps its loaded drive under a key of its own, 'replay:' + the tab's id (page.js claimTab).
// REPLAY_KEY: the one key the page kept a drive under before, and still does in a browser that cannot tell its tabs apart.
export const REPLAY_KEY = 'replay';
export const tabKey = id => `${REPLAY_KEY}:${id}`;
/** The id of the tab a key keeps the drive of; null for any other key (the one key of before too). */
export const tabId = key => (typeof key === 'string' && key.startsWith(`${REPLAY_KEY}:`) ? key.slice(REPLAY_KEY.length + 1) : null);
// when a drive was kept; one kept before round 146 has no time and counts as the oldest
const keptTime = d => (Number.isFinite(d.keptAt) ? d.keptAt : -Infinity);
const newest = list => list.reduce((a, d) => (a && keptTime(a) >= keptTime(d) ? a : d), null);
// Drive round 146 fix 1: a drive left by a tab that is gone stays for a later visit (the tab may only be asleep), and is
// removed once it was kept more than this many days ago
export const LEFT_DRIVE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Which kept drive a tab takes when it starts, and which kept drives go. `kept`: the kept drives, { key, carModel,
 * keptAt }; `held`: the ids whose tab is open (it holds its lock); `carModel`: this page's car; `id`: the tab's id from
 * its sessionStorage, null for a tab that starts without one; `now`: the present time (ms). -> { take, copy, remove }:
 * take, the id the tab takes as its own (null: it makes a new one); copy, the key whose drive is copied under the tab's
 * new key (null: none); remove, the keys to remove, after the copy.
 * - A tab with an id keeps it, unless another open tab holds it ("Duplicate tab" copies sessionStorage): then a new id,
 *   with a copy of that tab's drive. Nothing else is looked at.
 * - A tab without one: the drives whose tab is gone are left (and the one under REPLAY_KEY). The tab takes the newest
 *   left drive of its car, however old, by its id; under REPLAY_KEY, by a copy, and the old key goes (also when a newer
 *   drive of this car is taken). A drive left by a tab that is gone stays for a later visit (that tab may only be
 *   asleep), and is removed once it is more than LEFT_DRIVE_DAYS days old, or when it has no time; the one under
 *   REPLAY_KEY of another car has no time and stays. A drive of an open tab is never taken or removed, and a key that
 *   keeps no drive is never touched.
 */
export function claimDrive({ kept, held, carModel, id, now }) {
  const open = new Set(held);
  if (id !== null && id !== undefined) return open.has(id) ? { take: null, copy: tabKey(id), remove: [] } : { take: id, copy: null, remove: [] };
  const left = kept.filter(d => d.key === REPLAY_KEY || (tabId(d.key) !== null && !open.has(tabId(d.key))));
  const mine = newest(left.filter(d => d.carModel === carModel));
  const old = d => !Number.isFinite(d.keptAt) || now - d.keptAt > LEFT_DRIVE_DAYS * DAY_MS;
  const remove = left.filter(d => d !== mine && d.key !== REPLAY_KEY && old(d)).map(d => d.key);
  // the old key of this car goes in every case: taken by a copy, or older than the drive taken
  if (mine && mine.key !== REPLAY_KEY && left.some(d => d.key === REPLAY_KEY && d.carModel === carModel)) remove.push(REPLAY_KEY);
  if (!mine) return { take: null, copy: null, remove };
  if (mine.key === REPLAY_KEY) return { take: null, copy: REPLAY_KEY, remove: [...remove, REPLAY_KEY] };
  return { take: tabId(mine.key), copy: null, remove };
}

// The page's earlier store (the save folder link and a copy of the game data, both gone): cleared
// once, so it does not sit in the browser for nothing.
export const clearOld = () => new Promise(resolve => {
  const r = indexedDB.deleteDatabase('acr-car-lab');
  r.onsuccess = r.onerror = r.onblocked = () => resolve();
});
