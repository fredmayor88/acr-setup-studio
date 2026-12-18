// CarSetupsDataSaveSlot.sav: read every setup in it, add one (or add one in place of another), remove one, rename one,
// move one.
//
// The file is a GVAS save. Everything up to the FString "CarSetupsSaveGameData" is a header
// this module copies untouched; it holds no checksum (it is identical in saves with different
// content). After that FString comes a uint32: the number of bytes that follow. Then:
//
//   int32 1, int32 car count, per car: FString car id, int32 setup count, per setup:
//     int32 flags (2 or 18), uint8 255, int32 1         copied as they are
//     FString name, FString author, int64 time (FDateTime ticks)
//     FString game version, FString car id, FString track
//     int32 n + n FString surfaces, int32 n + n FString weathers, int32 n + n FString (always 0)
//     int32 n + n (FString key, FString value)          e.g. Wheels.FrontLeft.Camber = -2.800000
//
// parse(serialize(parse(bytes))) is byte-identical to the input (test/savefile.test.js checks it
// on the local save). The game lists a car's setups in the order of its list here (seen on ACR 0.7), so the page shows
// them in that order too. Writing *adds* a setup, last in its car's list; when it takes the place of one the player
// named the same, it goes in that one's place, as the game does when it saves over a setup. Removing leaves one setup
// out, renaming changes one setup's name in place, and moving puts one setup next to another of its car; a car left with
// no setup stays in the file with an empty list. Every other setup in the file stays as it is.

import { tr } from '../i18n.js';

const MARK = 'CarSetupsSaveGameData';

class Reader {
  constructor(buf, o) { this.buf = buf; this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); this.o = o; }
  i32() { const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  u8() { return this.buf[this.o++]; }
  i64() { const v = this.dv.getBigInt64(this.o, true); this.o += 8; return v; }
  str() {
    const n = this.i32();
    if (n === 0) return { s: '', wide: false, empty: true };
    if (n < 0) {
      const s = new TextDecoder('utf-16le').decode(this.buf.subarray(this.o, this.o - 2 * n - 2));
      this.o += -2 * n;
      return { s, wide: true };
    }
    const s = new TextDecoder('utf-8').decode(this.buf.subarray(this.o, this.o + n - 1));
    this.o += n;
    return { s, wide: false };
  }
  list() { const n = this.i32(); return Array.from({ length: n }, () => this.str()); }
}

class Writer {
  constructor() { this.parts = []; this.size = 0; }
  bytes(u8) { this.parts.push(u8); this.size += u8.length; }
  i32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); this.bytes(b); }
  u8(v) { this.bytes(Uint8Array.of(v)); }
  i64(v) { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, v, true); this.bytes(b); }
  str(x) {
    const { s, wide, empty } = typeof x === 'string' ? { s: x, wide: /[^\x00-\x7f]/.test(x), empty: x === '' } : x;
    if (empty || s === '') { this.i32(0); return; }
    if (wide) {
      const b = new Uint8Array(2 * s.length + 2);
      for (let i = 0; i < s.length; i++) { b[2 * i] = s.charCodeAt(i) & 255; b[2 * i + 1] = s.charCodeAt(i) >> 8; }
      this.i32(-(s.length + 1));
      this.bytes(b);
    } else {
      const b = new TextEncoder().encode(s);
      this.i32(b.length + 1);
      this.bytes(b);
      this.u8(0);
    }
  }
  list(xs) { this.i32(xs.length); for (const x of xs) this.str(x); }
  out() {
    const u8 = new Uint8Array(this.size);
    let o = 0;
    for (const p of this.parts) { u8.set(p, o); o += p.length; }
    return u8;
  }
}

function markOffset(u8) {
  const needle = new TextEncoder().encode(MARK + '\0');
  outer: for (let i = 0; i + needle.length < u8.length; i++) {
    for (let k = 0; k < needle.length; k++) if (u8[i + k] !== needle[k]) continue outer;
    return i - 4; // the FString's length prefix
  }
  throw new Error(tr('Not an ACR setups save: no CarSetupsSaveGameData'));
}

export function parseSave(u8) {
  const at = markOffset(u8);
  const head = u8.slice(0, at + 4 + MARK.length + 1);
  const r = new Reader(u8, head.length);
  const size = r.dv.getUint32(r.o, true);
  r.o += 4;
  if (r.o + size !== u8.length) throw new Error(tr('Save file size field does not match the file'));
  const version = r.i32();
  const ncars = r.i32();
  const cars = [];
  for (let c = 0; c < ncars; c++) {
    const id = r.str();
    const n = r.i32();
    const setups = [];
    for (let i = 0; i < n; i++) {
      const s = { flags: r.i32(), marker: r.u8(), one: r.i32() };
      s.name = r.str(); s.author = r.str(); s.ticks = r.i64();
      s.version = r.str(); s.car = r.str(); s.track = r.str();
      s.surfaces = r.list(); s.weathers = r.list(); s.extra = r.list();
      const np = r.i32();
      s.params = Array.from({ length: np }, () => [r.str(), r.str()]);
      setups.push(s);
    }
    cars.push({ id, setups });
  }
  if (r.o !== u8.length) throw new Error(tr('Save file has {0} bytes this reader does not understand', u8.length - r.o));
  return { head, version, cars };
}

export function serializeSave(save) {
  const w = new Writer();
  w.i32(save.version);
  w.i32(save.cars.length);
  for (const car of save.cars) {
    w.str(car.id);
    w.i32(car.setups.length);
    for (const s of car.setups) {
      w.i32(s.flags); w.u8(s.marker); w.i32(s.one);
      w.str(s.name); w.str(s.author); w.i64(s.ticks);
      w.str(s.version); w.str(s.car); w.str(s.track);
      w.list(s.surfaces); w.list(s.weathers); w.list(s.extra);
      w.i32(s.params.length);
      for (const [k, v] of s.params) { w.str(k); w.str(v); }
    }
  }
  const body = w.out();
  const out = new Uint8Array(save.head.length + 4 + body.length);
  out.set(save.head, 0);
  new DataView(out.buffer).setUint32(save.head.length, body.length, true);
  out.set(body, save.head.length + 4);
  return out;
}

const text = x => (typeof x === 'string' ? x : x.s);

/** Every setup as plain data: { name, author, time (Date), version, car, track, surface, values }. */
export function listSetups(save) {
  return save.cars.flatMap(car => car.setups.map((s, index) => ({
    index, name: text(s.name), author: text(s.author), car: text(s.car), track: text(s.track),
    version: text(s.version), time: ticksToDate(s.ticks),
    surface: s.surfaces.map(text)[0] ?? null, weathers: s.weathers.map(text),
    raw: Object.fromEntries(s.params.map(([k, v]) => [text(k), text(v)])),
  })));
}

/**
 * The setups of one car (`saveId`: the car's id in the save, setups-data/<slug>.json's saveId) as the Setups page lists
 * them: listSetups' entries of that car, each with its surface (setupSurface, from the game's `stages`), newest first.
 */
export function carSetups(save, saveId, stages) {
  return listSetups(save).filter(s => s.car === saveId).map(s => ({ ...s, surface: setupSurface(s, stages) }))
    .sort((a, b) => b.time - a.time);
}

/**
 * The surface a saved setup is for: the one its save names; else the first surface of its stage in the game's data
 * (`stages`: [{ id, surfaces }]); else none. The game often writes a setup with no surface at all. Read only: the save
 * keeps its own (empty) list.
 */
export function setupSurface({ surface, track }, stages) {
  return surface ?? (stages ?? []).find(st => st.id === track)?.surfaces?.[0] ?? null;
}

const EPOCH_TICKS = 621355968000000000n; // 0001-01-01 to 1970-01-01, in 100 ns ticks
export const ticksToDate = t => new Date(Number((t - EPOCH_TICKS) / 10000n));
export const dateToTicks = d => BigInt(d.getTime()) * 10000n + EPOCH_TICKS;

// ---------------------------------------------------------------- values <-> save strings

/** A save value string -> the raw value the page uses. */
export function fromSave(p, s) {
  if (s === undefined) return undefined;
  const m = /^\(([^:]*):(.*)\)$/.exec(s);
  if (m) return m[2];
  if (p.kind === 'option') return s;
  const n = Number(s);
  return Number.isFinite(n) ? Number(n.toFixed(6)) : undefined;
}

/** The raw value -> the string the game writes. */
export function toSave(p, v) {
  if (p.kind === 'option') return `(${p.wrap}:${v})`;
  if (p.kind === 'int' || p.kind === 'bool') return String(Math.round(Number(v)));
  return Number(v).toFixed(6);
}

/** The page's values (one per axle) for a save setup (one per corner). */
export function valuesFromSave(params, raw) {
  const out = {};
  for (const p of params) {
    const v = fromSave(p, raw[p.corners[0]]);
    if (v !== undefined) out[p.id] = v;
  }
  return out;
}

// Keys the game writes that the page does not edit, and what a new setup gets when the file
// has no setup of this car to copy them from.
export const UNEDITED = Object.freeze({
  'Wheels.Steering.FFBPlayerMultiplier': '1.000000', 'Other.Electronic.ABS': '0',
  'Other.Electronic.TCS': '0', 'Other.Lights.AdditionalLights': '0',
});

/**
 * The save setup of car `carId` whose name is exactly `name` (same characters, same case): with several, `prefer` when it
 * is one of them, else the one with the latest time. null when there is none, or no such car.
 */
export function sameNamed(save, carId, name, prefer) {
  const car = save.cars.find(c => text(c.id) === carId);
  const hits = (car?.setups ?? []).filter(s => text(s.name) === name);
  if (!hits.length) return null;
  if (prefer && hits.includes(prefer)) return prefer;
  return hits.reduce((a, b) => (b.ticks > a.ticks ? b : a));
}

/**
 * Add a setup. `values` is one value per axle (param ids), `meta` = { name, track, surface,
 * carId, version, author?, template?, unedited?, replace? }. `unedited`: this car's own settings the game
 * writes and the page does not edit ({ key: value }), on top of the ones every car has. The template is a save setup of the same car whose key
 * order and unedited keys are copied (the newest one when not given). The new setup is added last in the car's list (the
 * game lists it last). `replace`: a save setup of this car in `save`; the new setup takes its place in the list, and
 * that one setup is left out. A `replace` that is not in the car's list is not left out (the new setup is added last).
 * Returns a new save; the input is not modified.
 */
export function addSetup(save, params, values, meta, now = new Date()) {
  const next = { head: save.head, version: save.version, cars: save.cars.map(c => ({ ...c, setups: [...c.setups] })) };
  let car = next.cars.find(c => text(c.id) === meta.carId);
  if (!car) {
    car = { id: meta.carId, setups: [] };
    next.cars.push(car);
  }
  const template = meta.template ?? [...car.setups].sort((a, b) => (a.ticks < b.ticks ? 1 : -1))[0];
  const written = new Map();
  for (const p of params) for (const k of p.corners) written.set(k, toSave(p, values[p.id]));
  const keys = template ? template.params.map(([k]) => text(k)) : [];
  const unedited = { ...UNEDITED, ...meta.unedited };
  for (const k of [...written.keys(), ...Object.keys(unedited)]) if (!keys.includes(k)) keys.push(k);
  const kept = template ? Object.fromEntries(template.params.map(([k, v]) => [text(k), v])) : {};
  const pairs = keys.map(k => [k, written.get(k) ?? kept[k] ?? unedited[k]]).filter(([, v]) => v !== undefined);
  const at = meta.replace ? car.setups.indexOf(meta.replace) : -1;
  car.setups.splice(at >= 0 ? at : car.setups.length, at >= 0 ? 1 : 0, {
    flags: 2, marker: 255, one: 1,
    name: meta.name, author: meta.author ?? (template ? template.author : ''), ticks: dateToTicks(now),
    version: meta.version, car: meta.carId, track: meta.track,
    surfaces: meta.surface ? [meta.surface] : [], weathers: [], extra: [],
    params: pairs,
  });
  return next;
}

/** Two game versions as the save writes them ('0.7.1.0'), compared number by number: < 0, 0 or > 0. */
export function cmpVersion(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/**
 * The parsed save file `base` with a setup of the car added, as the bytes to write: the Setups page's save and the
 * analysis' save_setup both build it here, so the game gets the same file from either. `data`: the car's
 * setups-data/<slug>.json; `values`: one per axle (param ids); `params`: the car's settings (their corners say what to
 * write); `template`: the save setup it started from, if any (else addSetup copies the car's newest); `replace`: a save
 * setup of `base` the new one takes the place of. The version is the newest the file holds (else the data's game
 * version), and the settings the game writes that the page does not edit come from the car's default setup of that
 * surface (else its first). `now`: the new setup's time, which with its name is how a setup is found again. The bytes
 * are read back before they are given: never hand over something this reader could not read.
 */
export function saveWithSetup(base, data, values, { name, track, surface, params, template, replace }, now = new Date()) {
  const versions = listSetups(base).map(s => s.version).filter(v => /^\d+\.\d+/.test(v));
  const version = versions.sort(cmpVersion).pop() ?? `${data.gameVersion}.0.0`;
  const unedited = (data.setups.find(d => d.surface === surface) ?? data.setups[0]).unedited;
  const next = addSetup(base, params, values,
    { name, track, surface: surface || null, carId: data.saveId, version, template, unedited, replace }, now);
  const bytes = serializeSave(next);
  parseSave(bytes);
  return bytes;
}

/**
 * The save with the save setup `setup` taken out of its car's list and put next to `before` (just above it) or `after`
 * (just below it), another setup of the same car's list: the order the game lists them in. Every setup keeps its bytes;
 * only its car's order changes, and every other car is untouched. A `setup` or neighbour in no list, a neighbour of
 * another car, or the setup itself as its neighbour changes nothing. Returns a new save; the input is not modified.
 */
export function moveSetup(save, setup, { before, after } = {}) {
  const next = setups => ({ head: save.head, version: save.version, cars: save.cars.map(c => ({ ...c, setups: setups(c) })) });
  const near = before ?? after;
  return next(c => {
    const list = [...c.setups];
    if (near === setup || !list.includes(setup) || !list.includes(near)) return list;
    list.splice(list.indexOf(setup), 1);
    list.splice(list.indexOf(near) + (before ? 0 : 1), 0, setup);
    return list;
  });
}

/**
 * The save without `setup`, one save setup (the object in a car's `setups`). Every other setup of every car stays as it
 * is, in its order; a car left with no setup stays, with an empty list. A `setup` that is in no list changes nothing.
 * Returns a new save; the input is not modified.
 */
export function removeSetup(save, setup) {
  return { head: save.head, version: save.version,
    cars: save.cars.map(c => ({ ...c, setups: c.setups.filter(s => s !== setup) })) };
}

/**
 * The save with the save setup `setup` named `name`, and otherwise the same (its time too), in the same place. Every
 * other setup stays as it is. A `setup` that is in no list changes nothing. A name with characters outside ASCII is
 * written as the writer writes any such text. Returns a new save; the input is not modified.
 */
export function renameSetup(save, setup, name) {
  return { head: save.head, version: save.version,
    cars: save.cars.map(c => ({ ...c, setups: c.setups.map(s => (s === setup ? { ...s, name } : s)) })) };
}
