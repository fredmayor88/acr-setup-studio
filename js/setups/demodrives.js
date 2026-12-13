// The demo drives shipped with the site: a folder (demo-drives/) with an index and one gzipped drive file per entry.
// Pure: no DOM, no page state; node can import it too. The page asks the index once, shows the entries of its own car,
// and fetches a demo only when its link is clicked. The folder is kept by tools/demo_drives.mjs.
//
// index.json: { "version": 1, "drives": [{ id, file, carModel, track, lengthM, seconds, bytes }] }, in the order shown.
// `file` is always '<id>.acrdrive.gz'; `bytes` is the size of that .gz file.

export const DEMO_INDEX = 'demo-drives/index.json';
export const DEMO_DIR = 'demo-drives/';

const ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const text = v => typeof v === 'string' && v.length >= 1 && v.length <= 100;
const plain = v => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/** One entry of the index as a new object, or null when it is not well formed. */
export function demoEntry(e) {
  if (!plain(e)) return null;
  const { id, file, carModel, track, lengthM, seconds, bytes } = e;
  if (typeof id !== 'string' || !ID.test(id) || file !== `${id}.acrdrive.gz`) return null;
  if (!text(carModel) || !text(track)) return null;
  if (typeof lengthM !== 'number' || !Number.isFinite(lengthM) || lengthM < 0) return null;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || !(seconds > 0)) return null;
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) return null;
  return { id, file, carModel, track, lengthM, seconds, bytes };
}

/** The well-formed entries of the index for one car model, in order, as new objects. An entry that is not well formed, or
 *  whose id came before, is dropped and the others stay; an index that is not version 1 with a list of drives gives []. */
export function demosFor(index, carModel) {
  if (!plain(index) || index.version !== 1 || !Array.isArray(index.drives)) return [];
  const seen = new Set(), out = [];
  for (const raw of index.drives) {
    const e = demoEntry(raw);
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    if (e.carModel === carModel) out.push(e);
  }
  return out;
}

/** bytes (ArrayBuffer | Uint8Array) -> Uint8Array: gunzipped when they start with the gzip magic 1f 8b, else the same
 *  bytes (a server that already decoded the file). Damaged gzip rejects. */
export async function gunzipIfNeeded(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 2 || u8[0] !== 0x1f || u8[1] !== 0x8b) return u8;
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Fetch a demo's drive file and give its bytes, gunzipped. `onProgress(share)` gets the part received, 0 to 1, of the
 *  size the index gives, as the body arrives. A response that is not ok rejects. */
export async function fetchDemo(entry, { fetch, base, onProgress, signal }) {
  const res = await fetch(new URL(DEMO_DIR + entry.file, base), { signal });
  if (!res.ok) throw new Error(`${entry.file}: ${res.status}`);
  const done = () => onProgress?.(1);
  // a load that was ended meanwhile: its bytes are not gunzipped
  const ended = () => { if (signal?.aborted) throw signal.reason ?? new DOMException('', 'AbortError'); };
  if (!res.body || typeof res.body.getReader !== 'function') {
    const all = new Uint8Array(await res.arrayBuffer());
    ended();
    done();
    return gunzipIfNeeded(all);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0, last = -1;
  for (;;) {
    const { done: end, value } = await reader.read();
    ended();
    if (end) break;
    chunks.push(value);
    received += value.length;
    last = Math.min(1, received / entry.bytes);
    onProgress?.(last);
  }
  if (last !== 1) done();
  const all = new Uint8Array(received);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return gunzipIfNeeded(all);
}
