// Drive round 160: the demo drives shipped with the site: the pure module (js/setups/demodrives.js), the tool that keeps
// the folder (tools/demo_drives.mjs and its pure part) and the shipped folder. The page's own rules are in replayPage.test.js.
// Drives for these tests are made here with encodeDrive from the repository's small test fixture, never a real recording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { columns } from '../js/setups/telemetry.js';
import { decodeDrive, encodeDrive } from '../js/setups/drivefile.js';
import { DEMO_DIR, DEMO_INDEX, demosFor, fetchDemo, gunzipIfNeeded } from '../js/setups/demodrives.js';
import { checkFolder, entryFor, patchDrive, withEntry, withMoved, withoutEntry } from '../tools/demo_drives_lib.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = join(ROOT, 'tools', 'demo_drives.mjs');
const fixture = () => columns(readFileSync(new URL('./fixtures/replay-drive.bin', import.meta.url)));
const SETUP = { name: 'Alice save slot 3', surface: 'Gravel', values: { a: 1, b: 'x' }, compound: 'G' };
const STARTED = new Date(Date.UTC(2026, 11, 7, 17, 5, 9, 123));
const drive = (extra = {}) => encodeDrive({ cols: fixture(), carModel: 'Lancia Stratos HF', track: 'Greece Loutraki - Aghii Theodori',
  started: STARTED, app: '0.3.0', ...extra });

const good = (id = 'a', extra = {}) => ({ id, file: `${id}.acrdrive.gz`, carModel: 'Car A', track: 'Stage', lengthM: 1234.5, seconds: 90.25, bytes: 1000, ...extra });
const index = (...drives) => ({ version: 1, drives });

// ------------------------------------------------------------------ demosFor

test('demosFor: a good index gives its entries for the car, in order, as new objects', () => {
  const idx = index(good('a'), good('b', { carModel: 'Car B' }), good('c'));
  const out = demosFor(idx, 'Car A');
  assert.deepEqual(out.map(e => e.id), ['a', 'c']);
  assert.deepEqual(out[0], good('a'));
  assert.notEqual(out[0], idx.drives[0]);
  assert.deepEqual(demosFor(idx, 'Car B').map(e => e.id), ['b']);
  assert.deepEqual(demosFor(idx, 'Car C'), []);
  assert.deepEqual(Object.keys(out[0]), ['id', 'file', 'carModel', 'track', 'lengthM', 'seconds', 'bytes']);
  out[0].track = 'changed';
  assert.equal(idx.drives[0].track, 'Stage');
});

test('demosFor: an index that is not version 1 with a list of drives gives nothing', () => {
  for (const bad of [null, undefined, 'x', 5, [], { version: 2, drives: [good()] }, { version: '1', drives: [good()] }, { drives: [good()] },
    { version: 1 }, { version: 1, drives: {} }, { version: 1, drives: 'a' }]) assert.deepEqual(demosFor(bad, 'Car A'), [], JSON.stringify(bad));
});

test('demosFor: each way an entry is dropped leaves its good neighbours', () => {
  const cases = {
    'not a plain object': 'text', 'null': null, 'an array': [], 'no id': { ...good('x'), id: undefined },
    'id with a capital': good('Ab'), 'id with a space': good('a b'), 'id with an underscore': good('a_b'), 'id starting with a dash': good('-a'),
    'id of 61 characters': good('a'.repeat(61)), 'empty id': good(''), 'id not a text': good('x', { id: 5 }),
    'file of another name': good('x', { file: 'y.acrdrive.gz' }), 'file without gz': good('x', { file: 'x.acrdrive' }),
    'empty car model': good('x', { carModel: '' }), 'car model over 100': good('x', { carModel: 'c'.repeat(101) }), 'car model a number': good('x', { carModel: 4 }),
    'empty track': good('x', { track: '' }), 'track over 100': good('x', { track: 't'.repeat(101) }), 'track missing': good('x', { track: undefined }),
    'negative length': good('x', { lengthM: -1 }), 'length NaN': good('x', { lengthM: NaN }), 'length infinite': good('x', { lengthM: Infinity }),
    'length a text': good('x', { lengthM: '5' }),
    'zero seconds': good('x', { seconds: 0 }), 'negative seconds': good('x', { seconds: -3 }), 'seconds NaN': good('x', { seconds: NaN }),
    'zero bytes': good('x', { bytes: 0 }), 'bytes with a fraction': good('x', { bytes: 10.5 }), 'bytes a text': good('x', { bytes: '10' }),
  };
  for (const [what, bad] of Object.entries(cases)) {
    const out = demosFor(index(good('a'), bad, good('b')), 'Car A');
    assert.deepEqual(out.map(e => e.id), ['a', 'b'], what);
  }
  // the edges that stay
  assert.deepEqual(demosFor(index(good('a'.repeat(60)), good('0'), good('x', { lengthM: 0 }), good('y', { carModel: 'c'.repeat(100) })), 'Car A').map(e => e.id), ['a'.repeat(60), '0', 'x']);
});

test('demosFor: a second entry with an id already seen is dropped', () => {
  const out = demosFor(index(good('a'), good('b'), good('a', { track: 'Other' })), 'Car A');
  assert.deepEqual(out.map(e => [e.id, e.track]), [['a', 'Stage'], ['b', 'Stage']]);
  // the first one counts even when it is for another car
  assert.deepEqual(demosFor(index(good('a', { carModel: 'Car B' }), good('a')), 'Car A'), []);
});

test('the module names the folder and the index', () => {
  assert.equal(DEMO_INDEX, 'demo-drives/index.json');
  assert.equal(DEMO_DIR, 'demo-drives/');
});

// ------------------------------------------------------------------ gunzipIfNeeded

test('gunzipIfNeeded: gzipped bytes give the original, other bytes the same bytes, damaged gzip rejects', async () => {
  const raw = new Uint8Array(5000).map((_, k) => (k * 7) % 251);
  const gz = gzipSync(raw);
  assert.deepEqual(await gunzipIfNeeded(gz), raw);
  assert.deepEqual(await gunzipIfNeeded(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.length)), raw, 'an ArrayBuffer too');
  const plain = new Uint8Array([65, 67, 82, 68, 82, 73, 86, 69]);
  assert.equal(await gunzipIfNeeded(plain), plain, 'the same bytes');
  assert.ok((await gunzipIfNeeded(new Uint8Array([1]))) instanceof Uint8Array);
  const damaged = gz.slice();
  for (let k = 20; k < 60; k++) damaged[k] ^= 0xff;
  await assert.rejects(gunzipIfNeeded(damaged));
  await assert.rejects(gunzipIfNeeded(gz.subarray(0, gz.length - 30)), 'cut short');
});

// ------------------------------------------------------------------ fetchDemo

const respond = (body, { ok = true, status = 200, chunks } = {}) => {
  const res = { ok, status };
  if (chunks) {
    let k = 0;
    res.body = { getReader: () => ({ read: async () => (k < chunks.length ? { done: false, value: chunks[k++] } : { done: true, value: undefined }) }) };
  }
  res.arrayBuffer = async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length);
  return res;
};

test('fetchDemo: asks demo-drives/<file> under the base; a body in chunks gives rising shares ending at 1 and the gunzipped bytes', async () => {
  const raw = new Uint8Array(4000).map((_, k) => k % 13);
  const gz = gzipSync(raw);
  const asked = [], shares = [];
  const cut = [gz.subarray(0, 10), gz.subarray(10, 25), gz.subarray(25)];
  const out = await fetchDemo({ file: 'x.acrdrive.gz', bytes: gz.length }, {
    fetch: async (url, o) => { asked.push([String(url), o?.signal]); return respond(gz, { chunks: cut }); },
    base: new URL('https://example.test/site/'), onProgress: s => shares.push(s), signal: 'S' });
  assert.deepEqual(asked, [['https://example.test/site/demo-drives/x.acrdrive.gz', 'S']]);
  assert.deepEqual(out, raw);
  assert.equal(shares.at(-1), 1);
  assert.deepEqual(shares.slice(0, 3), [10 / gz.length, 25 / gz.length, 1]);
  assert.deepEqual([...shares].sort((a, b) => a - b), shares, 'rising');
  // more bytes than the index says (a server that decodes): never over 1
  const more = [];
  await fetchDemo({ file: 'x.acrdrive.gz', bytes: 5 }, { fetch: async () => respond(raw, { chunks: [raw.subarray(0, 100), raw.subarray(100)] }), base: 'https://example.test/', onProgress: s => more.push(s) });
  assert.ok(more.every(s => s <= 1) && more.at(-1) === 1);
});

test('fetchDemo: a response that is not ok rejects; no body stream falls back to arrayBuffer() and one onProgress(1)', async () => {
  await assert.rejects(fetchDemo({ file: 'x.acrdrive.gz', bytes: 5 }, { fetch: async () => respond(new Uint8Array(1), { ok: false, status: 404 }), base: 'https://example.test/', onProgress() {} }), /404/);
  const raw = new Uint8Array([1, 2, 3, 4]), gz = gzipSync(raw), shares = [];
  const out = await fetchDemo({ file: 'x.acrdrive.gz', bytes: gz.length }, { fetch: async () => respond(gz), base: 'https://example.test/', onProgress: s => shares.push(s) });
  assert.deepEqual(out, raw);
  assert.deepEqual(shares, [1]);
  // an already decoded file comes back as it is
  assert.deepEqual(await fetchDemo({ file: 'x.acrdrive.gz', bytes: 4 }, { fetch: async () => respond(raw), base: 'https://example.test/' }), raw);
  // a damaged file rejects
  await assert.rejects(fetchDemo({ file: 'x.acrdrive.gz', bytes: 5 }, { fetch: async () => respond(Uint8Array.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 1, 2, 3])), base: 'https://example.test/' }));
});

// ------------------------------------------------------------------ the tool's pure part

const headerOf = bytes => {
  const H = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
  return { H, head: JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + H))) };
};

test('patchDrive: only the setup name and the start change; every column byte and every other header field stays', () => {
  const src = drive({ setup: SETUP });
  const { bytes, drive: d } = patchDrive(src, { setupName: 'Demo setup', started: '2026-01-02T03:04:05.678Z' });
  const a = headerOf(src), b = headerOf(bytes);
  assert.deepEqual(Buffer.from(bytes.subarray(12 + b.H)), Buffer.from(src.subarray(12 + a.H)), 'the columns byte for byte');
  assert.equal(b.head.setup.name, 'Demo setup');
  assert.equal(b.head.started, Date.UTC(2026, 0, 2, 3, 4, 5, 678));
  assert.deepEqual({ ...b.head, setup: { ...b.head.setup, name: SETUP.name }, started: a.head.started }, a.head, 'the rest of the header');
  assert.equal(b.head.app, '0.3.0');
  assert.equal(d.setup.name, 'Demo setup');
  const before = decodeDrive(src);
  assert.equal(d.cols.n, before.cols.n);
  assert.equal(d.track, before.track);
  assert.equal(d.carModel, before.carModel);
  assert.deepEqual(d.cols.speedKmh, before.cols.speedKmh);
  assert.ok(b.H !== a.H, 'the header length is written again');
  assert.equal(new DataView(bytes.buffer).getUint32(8, true), b.H);
  assert.deepEqual(Buffer.from(src), Buffer.from(drive({ setup: SETUP })), 'the source bytes are not touched');
});

test('patchDrive: without --started the date stays and the time becomes 12:00:00.000 UTC', () => {
  for (const [from, to] of [[Date.UTC(2026, 11, 7, 17, 5, 9, 123), Date.UTC(2026, 11, 7, 12, 0, 0, 0)], [Date.UTC(2026, 11, 7, 0, 0, 0, 1), Date.UTC(2026, 11, 7, 12, 0, 0, 0)],
    [Date.UTC(2026, 11, 7, 23, 59, 59, 999), Date.UTC(2026, 11, 7, 12, 0, 0, 0)]]) {
    const { head } = patchDrive(drive({ started: new Date(from) }));
    assert.equal(head.started, to);
  }
});

test('patchDrive: a setup needs a name, a drive without a setup refuses one, a bad time and a bad file are refused', () => {
  assert.throws(() => patchDrive(drive({ setup: SETUP })), /--setup-name/);
  assert.throws(() => patchDrive(drive({ setup: SETUP }), { setupName: '   ' }), /--setup-name/);
  assert.throws(() => patchDrive(drive({ setup: SETUP }), { setupName: 'x'.repeat(101) }), /100/);
  assert.equal(patchDrive(drive({ setup: SETUP }), { setupName: 'x'.repeat(100) }).head.setup.name.length, 100);
  assert.throws(() => patchDrive(drive(), { setupName: 'x' }), /holds none/);
  assert.equal(patchDrive(drive()).head.setup, undefined);
  assert.throws(() => patchDrive(drive(), { started: 'yesterday' }), /--started/);
  assert.throws(() => patchDrive(new Uint8Array(20)), /not a drive file/);
});

test('entryFor: track, car model, length rounded to 0.1, seconds to 0.01, the size of the gz file', () => {
  const d = decodeDrive(drive());
  const e = entryFor('my-id', d, 4321);
  assert.deepEqual(e, { id: 'my-id', file: 'my-id.acrdrive.gz', carModel: 'Lancia Stratos HF', track: 'Greece Loutraki - Aghii Theodori',
    lengthM: 1327.6, seconds: 59.94, bytes: 4321 });
  assert.deepEqual(demosFor(index(e), 'Lancia Stratos HF'), [e]);
  assert.throws(() => entryFor('Bad Id', d, 1), /id/);
});

test('the index helpers: replace in place, add at the end, remove, move', () => {
  const idx = index(good('a'), good('b'), good('c'));
  assert.deepEqual(withEntry(idx, good('b', { track: 'New' })).drives.map(e => [e.id, e.track]), [['a', 'Stage'], ['b', 'New'], ['c', 'Stage']]);
  assert.deepEqual(withEntry(idx, good('d')).drives.map(e => e.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(withoutEntry(idx, 'b').drives.map(e => e.id), ['a', 'c']);
  assert.throws(() => withoutEntry(idx, 'z'), /no demo drive/);
  assert.deepEqual(withMoved(idx, 'c', 1).drives.map(e => e.id), ['c', 'a', 'b']);
  assert.deepEqual(withMoved(idx, 'a', 3).drives.map(e => e.id), ['b', 'c', 'a']);
  assert.throws(() => withMoved(idx, 'a', 0), /1 to 3/);
  assert.throws(() => withMoved(idx, 'a', 4), /1 to 3/);
  assert.throws(() => withMoved(idx, 'z', 1), /no demo drive/);
  assert.equal(idx.drives.length, 3, 'the index given is not changed');
});

test('checkFolder (pure): an empty index and a good file agree', () => {
  const cars = new Set(['Lancia Stratos HF']);
  assert.deepEqual(checkFolder({ indexSource: '{"version":1,"drives":[]}', names: [{ name: 'index.json', dir: false }], read: () => null, cars }), []);
  assert.deepEqual(checkFolder({ indexSource: null, names: [], read: () => null, cars }), ['index.json is missing.']);
});

// ------------------------------------------------------------------ the tool as a command

const withFolder = fn => {
  const base = mkdtempSync(join(tmpdir(), 'acr-demo-test-'));
  try { return fn(base, join(base, 'demos')); } finally { rmSync(base, { recursive: true, force: true }); }
};
const tool = (dir, ...args) => spawnSync(process.execPath, [TOOL, '--dir', dir, ...args], { encoding: 'utf8' });
const indexOf = dir => JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
const put = (base, name, bytes) => { const p = join(base, name); writeFileSync(p, bytes); return p; };

test('the tool: add writes the gz file and the entry; the file gunzips to a drive the page accepts, with the new name and start', () => withFolder((base, dir) => {
  const src = put(base, 'in.acrdrive', drive({ setup: SETUP }));
  const before = readFileSync(src);
  const r = tool(dir, 'add', src, '--id', 'stratos-one', '--setup-name', 'Demo setup');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^stratos-one {2}Lancia Stratos HF {2}Greece Loutraki - Aghii Theodori {2}1\.3 km {2}59\.94 s {2}\d+ bytes -> \d+ bytes\n$/);
  assert.deepEqual(readFileSync(src), before, 'the drive file is only read');
  const idx = indexOf(dir);
  assert.equal(idx.version, 1);
  assert.equal(idx.drives.length, 1);
  const gz = readFileSync(join(dir, 'stratos-one.acrdrive.gz'));
  assert.deepEqual(idx.drives[0], { id: 'stratos-one', file: 'stratos-one.acrdrive.gz', carModel: 'Lancia Stratos HF',
    track: 'Greece Loutraki - Aghii Theodori', lengthM: 1327.6, seconds: 59.94, bytes: gz.length });
  const text = readFileSync(join(dir, 'index.json'), 'utf8');
  assert.equal(text, `${JSON.stringify(idx, null, 1)}\n`);
  assert.ok(!text.includes('\r'));
  const d = decodeDrive(gunzipSync(gz));
  assert.equal(d.setup.name, 'Demo setup');
  assert.equal(d.started.getTime(), Date.UTC(2026, 11, 7, 12, 0, 0, 0));
  assert.equal(d.app, '0.3.0');
  assert.equal(d.cols.n, 1000);
  assert.equal(tool(dir, 'check').status, 0);
}));

test('the tool: add with an id already there replaces it in place; a new id goes to the end; --started sets the start', () => withFolder((base, dir) => {
  const src = put(base, 'in.acrdrive', drive());
  for (const id of ['one', 'two', 'three']) assert.equal(tool(dir, 'add', src, '--id', id).status, 0);
  assert.deepEqual(indexOf(dir).drives.map(e => e.id), ['one', 'two', 'three']);
  const other = put(base, 'other.acrdrive', drive({ track: 'Another stage' }));
  const r = tool(dir, 'add', other, '--id', 'two', '--started', '2025-05-06T07:08:09Z');
  assert.equal(r.status, 0, r.stderr);
  const idx = indexOf(dir);
  assert.deepEqual(idx.drives.map(e => [e.id, e.track]), [['one', 'Greece Loutraki - Aghii Theodori'], ['two', 'Another stage'], ['three', 'Greece Loutraki - Aghii Theodori']]);
  assert.equal(decodeDrive(gunzipSync(readFileSync(join(dir, 'two.acrdrive.gz')))).started.getTime(), Date.UTC(2025, 4, 6, 7, 8, 9));
  assert.deepEqual(readdirSync(dir).sort(), ['index.json', 'one.acrdrive.gz', 'three.acrdrive.gz', 'two.acrdrive.gz']);
  assert.equal(tool(dir, 'check').status, 0);
}));

test('the tool: add refuses, with a sentence and exit 1 and nothing written, a drive of a car the site does not replay, a setup without a name, a name without a setup, a bad id, a bad file', () => withFolder((base, dir) => {
  const cases = [
    [drive({ carModel: 'Unknown Car' }), ['--id', 'a'], /Unknown Car/],
    [drive({ setup: SETUP }), ['--id', 'a'], /--setup-name/],
    [drive(), ['--id', 'a', '--setup-name', 'x'], /holds none/],
    [drive(), ['--id', 'A b'], /id/],
    [drive(), [], /--id/],
    [new Uint8Array(30), ['--id', 'a'], /not a drive file/],
    [drive(), ['--id', 'a', '--started', 'nope'], /--started/],
  ];
  for (const [bytes, args, message] of cases) {
    const src = put(base, 'in.acrdrive', bytes);
    const r = tool(dir, 'add', src, ...args);
    assert.equal(r.status, 1, `${args}`);
    assert.match(r.stderr, message, `${args}`);
    assert.deepEqual(readdirSync(base).sort(), ['in.acrdrive'], `nothing written for ${args}`);
  }
  assert.equal(tool(dir, 'add', join(base, 'missing.acrdrive'), '--id', 'a').status, 1);
}));

test('the tool: remove takes the entry and its file; an unknown id is an error; move changes the place; list gives a line per entry', () => withFolder((base, dir) => {
  const src = put(base, 'in.acrdrive', drive());
  for (const id of ['one', 'two', 'three']) tool(dir, 'add', src, '--id', id);
  let r = tool(dir, 'list');
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^1 {2}one /);
  assert.match(lines[2], /^3 {2}three /);
  assert.equal(tool(dir, 'move', 'three', '1').status, 0);
  assert.deepEqual(indexOf(dir).drives.map(e => e.id), ['three', 'one', 'two']);
  assert.equal(tool(dir, 'move', 'three', '9').status, 1);
  assert.equal(tool(dir, 'move', 'nope', '1').status, 1);
  assert.equal(tool(dir, 'move', 'one', 'x').status, 1);
  r = tool(dir, 'remove', 'one');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(indexOf(dir).drives.map(e => e.id), ['three', 'two']);
  assert.deepEqual(readdirSync(dir).sort(), ['index.json', 'three.acrdrive.gz', 'two.acrdrive.gz']);
  r = tool(dir, 'remove', 'one');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no demo drive/);
  assert.equal(tool(dir, 'check').status, 0);
}));

test('the tool: check fails with a line for a missing file, a wrong size, a stray file, a folder, an entry that disagrees with its file, and a car the site does not replay', () => withFolder((base, dir) => {
  const src = put(base, 'in.acrdrive', drive());
  assert.equal(tool(dir, 'add', src, '--id', 'one').status, 0);
  assert.equal(tool(dir, 'add', src, '--id', 'two').status, 0);
  const good = readFileSync(join(dir, 'index.json'), 'utf8');
  const edit = fn => { const idx = JSON.parse(good); fn(idx); writeFileSync(join(dir, 'index.json'), `${JSON.stringify(idx, null, 1)}\n`); };
  const fails = (re) => { const r = tool(dir, 'check'); assert.equal(r.status, 1, r.stdout); assert.match(r.stderr, re); writeFileSync(join(dir, 'index.json'), good); };
  edit(i => { i.drives[0].bytes += 1; });
  fails(/one: the file has \d+ bytes, the index says \d+/);
  edit(i => { i.drives[1].track = 'Elsewhere'; });
  fails(/two: track is "Elsewhere" in the index/);
  edit(i => { i.drives[1].lengthM = 5; });
  fails(/two: lengthM is 5 in the index, 1327\.6 in the file/);
  edit(i => { i.drives[1].seconds = 5; });
  fails(/two: seconds/);
  edit(i => { i.drives[0].carModel = 'Unknown Car'; });
  fails(/one: the site does not replay the car model Unknown Car/);
  edit(i => { i.drives[0].file = 'x.gz'; });
  fails(/one: the entry is not well formed/);
  edit(i => { i.version = 2; });
  fails(/not version 1/);
  edit(i => { i.drives.push(i.drives[0]); });
  fails(/one: the id is in the list twice/);
  writeFileSync(join(dir, 'stray.acrdrive.gz'), 'x');
  fails(/stray\.acrdrive\.gz: a file that no entry uses/);
  rmSync(join(dir, 'stray.acrdrive.gz'));
  writeFileSync(join(dir, 'notes.txt'), 'x');
  fails(/notes\.txt: a file that no entry uses/);
  rmSync(join(dir, 'notes.txt'));
  mkdirSync(join(dir, 'sub'));
  fails(/sub: a folder/);
  rmSync(join(dir, 'sub'), { recursive: true });
  writeFileSync(join(dir, 'two.acrdrive.gz'), gzipSync(Buffer.from('not a drive')));
  edit(i => { i.drives[1].bytes = readFileSync(join(dir, 'two.acrdrive.gz')).length; });
  fails(/two: the file is not a gzipped drive/);
  rmSync(join(dir, 'two.acrdrive.gz'));
  fails(/two: the file two\.acrdrive\.gz is missing/);
  rmSync(join(dir, 'index.json'));
  assert.match(tool(dir, 'check').stderr, /index\.json is missing/);
}));

test('the tool: no command or --help gives the usage; a wrong command gives it with exit 1; paths do not depend on the folder it is run from', () => {
  for (const args of [[], ['--help']]) {
    const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /node tools\/demo_drives\.mjs add <drive\.acrdrive> --id <id>/);
  }
  const r = spawnSync(process.execPath, [TOOL, 'frobnicate'], { encoding: 'utf8', cwd: tmpdir() });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Unknown command frobnicate/);
  assert.match(r.stderr, /node tools\/demo_drives\.mjs check/);
  // the default folder is the repository's, from any working folder
  const c = spawnSync(process.execPath, [TOOL, 'check'], { encoding: 'utf8', cwd: tmpdir() });
  assert.equal(c.status, 0, c.stderr);
});

// ------------------------------------------------------------------ the shipped folder

test('the shipped folder: check passes (today an empty list and no other file); *.gz is binary in .gitattributes', () => {
  const r = spawnSync(process.execPath, [TOOL, 'check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const idx = JSON.parse(readFileSync(join(ROOT, 'demo-drives', 'index.json'), 'utf8'));
  assert.equal(idx.version, 1);
  assert.deepEqual(idx.drives, [], 'the list is empty in this round');
  assert.deepEqual(readdirSync(join(ROOT, 'demo-drives')), ['index.json']);
  assert.equal(readFileSync(join(ROOT, 'demo-drives', 'index.json'), 'utf8'), '{\n "version": 1,\n "drives": []\n}\n');
  assert.match(readFileSync(join(ROOT, '.gitattributes'), 'utf8'), /^\*\.gz binary$/m);
});

test('the tool and its parts hold no carriage return', () => {
  for (const f of ['tools/demo_drives.mjs', 'tools/demo_drives_lib.mjs', 'js/setups/demodrives.js', 'test/demoDrives.test.js', 'demo-drives/index.json']) {
    assert.ok(!readFileSync(join(ROOT, f), 'utf8').includes('\r'), f);
  }
});

test('the README describes the demo drives: the folder, the commands, the renamed setup and the start time, fetched on click, the size guide', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8').replace(/\s+/g, ' ');
  for (const text of ['### Demo drives', 'A demo is fetched only when its link is clicked', 'node tools/demo_drives.mjs add', 'node tools/demo_drives.mjs remove',
    'node tools/demo_drives.mjs move', 'node tools/demo_drives.mjs list', 'node tools/demo_drives.mjs check', '--setup-name', '12:00:00 UTC',
    'about 70 KB once gzipped', 'GitHub refuses files over 100 MB']) assert.ok(readme.includes(text), text);
});

test('fetchDemo: a signal aborted while the body arrives rejects, and the bytes are not gunzipped', async () => {
  const raw = new Uint8Array(4000).map((_, k) => k % 13), gz = gzipSync(raw);
  const ctl = new AbortController();
  const chunks = [gz.subarray(0, 10), gz.subarray(10, 25), gz.subarray(25)];
  let k = 0;
  const res = { ok: true, status: 200, body: { getReader: () => ({ read: async () => {
    if (k === 1) ctl.abort(); // the player started something else while the body was coming
    return k < chunks.length ? { done: false, value: chunks[k++] } : { done: true, value: undefined };
  } }) } };
  await assert.rejects(fetchDemo({ file: 'x.acrdrive.gz', bytes: gz.length }, { fetch: async () => res, base: 'https://example.test/', signal: ctl.signal }), e => e.name === 'AbortError');
  // aborted before the fallback body is read: the same
  const ctl2 = new AbortController();
  await assert.rejects(fetchDemo({ file: 'x.acrdrive.gz', bytes: gz.length }, { fetch: async () => ({ ok: true, arrayBuffer: async () => { ctl2.abort(); return gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.length); } }),
    base: 'https://example.test/', signal: ctl2.signal }), e => e.name === 'AbortError');
});
