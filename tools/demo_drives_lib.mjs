// The pure part of tools/demo_drives.mjs: bytes in, bytes or objects out; no file is read or written here.
import { gunzipSync } from 'node:zlib';
import { decodeDrive, readDriveSetup } from '../js/setups/drivefile.js';
import { driveLengthM } from '../js/setups/telemetry.js';
import { demoEntry } from '../js/setups/demodrives.js';

export const ID_RULE = 'an id has 1 to 60 characters of a-z, 0-9 and -, and starts with a letter or a digit';
const ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const NAME_MAX = 100;

export const validId = id => typeof id === 'string' && ID.test(id);

const headerOf = bytes => {
  const H = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  return { H, head: JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + H))) };
};

/**
 * A drive file ready to be shipped: the header's setup name and start time replaced, the columns' bytes copied as they are.
 * `setupName`: required when the file holds a setup (1 to 100 characters), an error when it holds none.
 * `started`: an ISO time; without it the date stays and the time of day becomes 12:00:00.000 UTC.
 * -> { bytes, drive (decoded), head }. Throws Error with a plain sentence.
 */
export function patchDrive(bytes, { setupName, started } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let before;
  try { before = decodeDrive(u8); } catch (e) { throw new Error(`This is not a drive file the page accepts (${e.message}).`); }
  const { H, head } = headerOf(u8);
  const hasSetup = head.setup !== undefined && head.setup !== null;
  if (hasSetup && !readDriveSetup(head.setup)) throw new Error('The setup in this drive is not well formed, so it cannot be renamed.');
  if (hasSetup) {
    const name = typeof setupName === 'string' ? setupName.trim() : '';
    if (!name) {
      throw new Error('This drive holds a setup, and its name comes from the player\'s own save file. '
        + 'Give it a name that is safe to publish with --setup-name "<name>".');
    }
    if (name.length > NAME_MAX) throw new Error(`The setup name is longer than ${NAME_MAX} characters.`);
    head.setup.name = name;
  } else if (setupName !== undefined) {
    throw new Error('--setup-name is for a drive that holds a setup, and this one holds none.');
  }
  if (started !== undefined) {
    const ms = typeof started === 'string' ? Date.parse(started) : NaN;
    if (!Number.isFinite(ms)) throw new Error(`--started is not a time: ${started}`);
    head.started = ms;
  } else {
    const d = new Date(head.started);
    d.setUTCHours(12, 0, 0, 0);
    head.started = d.getTime();
  }
  const header = new TextEncoder().encode(JSON.stringify(head));
  const rest = u8.subarray(12 + H);
  const out = new Uint8Array(12 + header.length + rest.length);
  out.set(u8.subarray(0, 8), 0);
  new DataView(out.buffer).setUint32(8, header.length, true);
  out.set(header, 12);
  out.set(rest, 12 + header.length);
  const drive = decodeDrive(out);
  // what the page reads from the new file is what it read from the old one, apart from the two fields
  if (drive.cols.n !== before.cols.n || drive.track !== before.track || drive.carModel !== before.carModel) throw new Error('The patched file reads differently.');
  for (const [name, a] of Object.entries(before.cols)) {
    if (typeof a === 'number') continue;
    const b = drive.cols[name];
    if (!b || Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) !== 0) {
      throw new Error(`The patched file reads differently (the column ${name}).`);
    }
  }
  return { bytes: out, drive, head };
}

/** The index entry for a drive and the size of its .gz file. Throws when the entry would not be well formed. */
export function entryFor(id, drive, gzBytes) {
  if (!validId(id)) throw new Error(`The id is not valid: ${ID_RULE}.`);
  const t = drive.cols.t;
  const entry = { id, file: `${id}.acrdrive.gz`, carModel: drive.carModel, track: drive.track,
    lengthM: Math.round(driveLengthM(drive.cols) * 10) / 10, seconds: Math.round((t[drive.cols.n - 1] - t[0]) * 100) / 100, bytes: gzBytes };
  if (!demoEntry(entry)) throw new Error('This drive does not make a well-formed entry (its track or car model is empty or over 100 characters, or it has no length in time).');
  return entry;
}

/** The index text: 1 space of indent, a final newline. */
export const indexText = index => `${JSON.stringify(index, null, 1)}\n`;

/** index (kept as it is) -> a new index with the entry replacing the one of its id in place, else at the end. */
export function withEntry(index, entry) {
  const drives = index.drives.slice();
  const at = drives.findIndex(d => d.id === entry.id);
  if (at >= 0) drives[at] = entry; else drives.push(entry);
  return { ...index, drives };
}

export function withoutEntry(index, id) {
  if (!index.drives.some(d => d.id === id)) throw new Error(`There is no demo drive with the id ${id}.`);
  return { ...index, drives: index.drives.filter(d => d.id !== id) };
}

/** Move an entry to a place of the list (1 = first). */
export function withMoved(index, id, position) {
  const at = index.drives.findIndex(d => d.id === id);
  if (at < 0) throw new Error(`There is no demo drive with the id ${id}.`);
  const n = index.drives.length;
  if (!Number.isInteger(position) || position < 1 || position > n) throw new Error(`The position must be a whole number from 1 to ${n}.`);
  const drives = index.drives.slice();
  const [e] = drives.splice(at, 1);
  drives.splice(position - 1, 0, e);
  return { ...index, drives };
}

/** One line for an entry. */
export const entryLine = e => `${e.id}  ${e.carModel}  ${e.track}  ${(e.lengthM / 1000).toFixed(2)} km  ${e.seconds} s  ${e.bytes} bytes`;

/**
 * What is wrong with the folder, as a list of sentences (empty: it agrees with its index).
 * indexSource: the text of index.json, or null when there is none; names: [{ name, dir }] of what the folder holds;
 * read(name): the bytes of a file; cars: the car models the site replays.
 */
export function checkFolder({ indexSource, names, read, cars }) {
  const problems = [];
  if (indexSource === null) return ['index.json is missing.'];
  let index;
  try { index = JSON.parse(indexSource); } catch { return ['index.json is not JSON.']; }
  if (!index || typeof index !== 'object' || Array.isArray(index) || index.version !== 1) problems.push('index.json is not version 1.');
  if (!index || !Array.isArray(index.drives)) return [...problems, 'index.json has no list of drives.'];
  const wanted = new Set(['index.json']);
  const seen = new Set();
  index.drives.forEach((raw, k) => {
    const e = demoEntry(raw);
    const label = typeof raw?.id === 'string' ? raw.id : `entry ${k + 1}`;
    if (!e) { problems.push(`${label}: the entry is not well formed.`); return; }
    if (seen.has(e.id)) { problems.push(`${e.id}: the id is in the list twice.`); return; }
    seen.add(e.id);
    wanted.add(e.file);
    if (!cars.has(e.carModel)) problems.push(`${e.id}: the site does not replay the car model ${e.carModel}.`);
    if (!names.some(n => n.name === e.file && !n.dir)) { problems.push(`${e.id}: the file ${e.file} is missing.`); return; }
    const gz = read(e.file);
    if (gz.length !== e.bytes) problems.push(`${e.id}: the file has ${gz.length} bytes, the index says ${e.bytes}.`);
    let drive;
    try { drive = decodeDrive(gunzipSync(gz)); } catch (err) { problems.push(`${e.id}: the file is not a gzipped drive the page accepts (${err.message}).`); return; }
    const t = drive.cols.t;
    const now = { carModel: drive.carModel, track: drive.track, lengthM: Math.round(driveLengthM(drive.cols) * 10) / 10,
      seconds: Math.round((t[drive.cols.n - 1] - t[0]) * 100) / 100 };
    for (const key of ['carModel', 'track', 'lengthM', 'seconds']) {
      if (now[key] !== e[key]) problems.push(`${e.id}: ${key} is ${JSON.stringify(e[key])} in the index, ${JSON.stringify(now[key])} in the file.`);
    }
  });
  for (const n of names) {
    if (n.dir) problems.push(`${n.name}: a folder, and demo-drives is flat.`);
    else if (!wanted.has(n.name)) problems.push(`${n.name}: a file that no entry uses.`);
  }
  return problems;
}

