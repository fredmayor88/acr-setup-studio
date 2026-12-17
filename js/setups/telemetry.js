// Recorded driving data, read into columns. The Windows app hands the page a stream of 808-byte
// records: an int64 (little endian) of microseconds on the app's clock, then 800 bytes of the
// game's "physics" memory page, also little endian. Here those bytes become typed arrays, one per
// field, with one value (or a few) per record. Time comes from the packet numbers, not the clock.
// With the app's newer records (drive round 139) each record is followed by the first bytes of the game's "graphics"
// page, which hold the stage clock as text; it becomes the column `stageMs`.
// Also here: the app's stretches cut and joined into the runs the page lists, the columns of a
// run's parts joined into one, the marks for the timeline, the ground under the wheels, the
// line driven for the map, and the timeline's zoom.

import { dateLocale, sentences, withNodes, tr } from '../i18n.js';
import { bumpStopTravel, levelFrame } from './replay.js';
import { frontShareAround, leftShareAround } from './derived.js';

export const RECORD_BYTES = 808, PACKET_BYTES = 800;
const HEAD = RECORD_BYTES - PACKET_BYTES; // the clock, before the packet

// name -> { at: byte offset in the packet, type: 'i32' | 'f32', n: values per record }
// Wheel order in every 4-valued field: front left, front right, rear left, rear right.
const f = (at, n = 1, type = 'f32') => ({ at, type, n });
export const FIELDS = {
  packetId: f(0, 1, 'i32'),
  gas: f(4),
  brake: f(8),
  gear: f(16, 1, 'i32'),
  rpms: f(20, 1, 'i32'),
  steerAngle: f(24),
  speedKmh: f(28),
  velocity: f(32, 3),
  accG: f(44, 3),
  wheelLoad: f(72, 4),
  wheelsPressure: f(88, 4),
  wheelAngularSpeed: f(104, 4),
  suspensionTravel: f(184, 4),
  heading: f(208),
  pitch: f(212),
  roll: f(216),
  localAngularVel: f(296, 3),
  clutch: f(364),
  tyreContactPoint: f(420, 12),
  tyreContactNormal: f(468, 12),
  tyreContactHeading: f(516, 12),
  localVelocity: f(568, 3),
};

// The rest of the packet, named as Assetto Corsa Competizione names it, so a run keeps everything the game sent. With
// FIELDS it covers all 800 bytes. Many of these stay 0 (game-assumptions.md says which): columns() leaves out a value that
// is 0 in every record, so each of them may be missing from a run. fx and fy: the tyre's force along and across the wheel
// (N); slipAngle in rad; the temperatures in kelvin.
export const MORE_FIELDS = {
  fuel: f(12),
  wheelSlip: f(56, 4),
  tyreWear: f(120, 4),
  tyreDirtyLevel: f(136, 4),
  tyreCoreTemperature: f(152, 4),
  camberRAD: f(168, 4),
  drs: f(200),
  tc: f(204),
  cgHeight: f(220),
  carDamage: f(224, 5),
  numberOfTyresOut: f(244, 1, 'i32'),
  pitLimiterOn: f(248, 1, 'i32'),
  abs: f(252),
  kersCharge: f(256),
  kersInput: f(260),
  autoShifterOn: f(264, 1, 'i32'),
  rideHeight: f(268, 2),
  turboBoost: f(276),
  ballast: f(280),
  airDensity: f(284),
  airTemp: f(288),
  roadTemp: f(292),
  finalFF: f(308),
  performanceMeter: f(312),
  engineBrake: f(316, 1, 'i32'),
  ersRecoveryLevel: f(320, 1, 'i32'),
  ersPowerLevel: f(324, 1, 'i32'),
  ersHeatCharging: f(328, 1, 'i32'),
  ersIsCharging: f(332, 1, 'i32'),
  kersCurrentKJ: f(336),
  drsAvailable: f(340, 1, 'i32'),
  drsEnabled: f(344, 1, 'i32'),
  brakeTemp: f(348, 4),
  tyreTempI: f(368, 4),
  tyreTempM: f(384, 4),
  tyreTempO: f(400, 4),
  isAIControlled: f(416, 1, 'i32'),
  brakeBias: f(564),
  p2pActivations: f(580, 1, 'i32'),
  p2pStatus: f(584, 1, 'i32'),
  currentMaxRpm: f(588, 1, 'i32'),
  mz: f(592, 4),
  fx: f(608, 4),
  fy: f(624, 4),
  slipRatio: f(640, 4),
  slipAngle: f(656, 4),
  tcInAction: f(672, 1, 'i32'),
  absInAction: f(676, 1, 'i32'),
  suspensionDamage: f(680, 4),
  tyreTemp: f(696, 4),
  waterTemp: f(712),
  brakePressure: f(716, 4),
  frontBrakeCompound: f(732, 1, 'i32'),
  rearBrakeCompound: f(736, 1, 'i32'),
  padLife: f(740, 4),
  discLife: f(756, 4),
  ignitionOn: f(772, 1, 'i32'),
  starterEngineOn: f(776, 1, 'i32'),
  isEngineRunning: f(780, 1, 'i32'),
  kerbVibration: f(784),
  slipVibrations: f(788),
  gVibrations: f(792),
  absVibrations: f(796),
};

export const RECORD_GAP_S = 0.1; // a time from one record to the next longer than this is a gap in the recording: nothing is counted across it (s); the page's gap (the run analysis has its own, TRAVEL_HOLE_S)
export const STAGE_HOLD_S = 0.25; // stageTimes: the next step of the game's clock this soon after a run began: the clock was running (s of t)
export const STAGE_DONE_S = 1; // stageResult: the final time held at least this long at the run's end (s of t)
const GRAPHICS_CLOCK_AT = 12, GRAPHICS_CLOCK_UNITS = 15, GRAPHICS_MIN_BYTES = GRAPHICS_CLOCK_AT + 2 * GRAPHICS_CLOCK_UNITS; // 42
const CLOCK_TEXT = /^(?:(\d+):)?(\d+):(\d{2})\.(\d{3})$/;

/** The game's stage clock text as whole milliseconds, or -1 when it is not a clock. '02:40.127' -> 160127, '2:40.127'
 *  the same, '75:03.250' -> 4503250, '1:02:40.127' -> 3760127 (hours, should the game ever write them: then the minutes
 *  are 0 to 59 too). Minutes, seconds (0 to 59), a point and three digits of thousandths; anything else (a non-string,
 *  '02:40', '02:61.000', '-1:00.000') gives -1, and so does a time that does not fit an int32. */
export function stageClockMs(text) {
  const m = typeof text === 'string' ? CLOCK_TEXT.exec(text) : null;
  if (!m) return -1;
  const [hours, minutes, seconds] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (seconds > 59 || (m[1] !== undefined && minutes > 59)) return -1;
  const ms = ((hours * 60 + minutes) * 60 + seconds) * 1000 + Number(m[4]);
  return ms <= 0x7fffffff ? ms : -1;
}

const make = (type, length) => (type === 'i32' ? new Int32Array(length) : new Float32Array(length));

/** bytes: ArrayBuffer | Uint8Array of whole records in time order, each of RECORD_BYTES (808) + graphicsBytes bytes:
 *  the 808 bytes, then (from the newer app) the first graphicsBytes bytes of the game's graphics page. With
 *  graphicsBytes of 42 or more the result also has `stageMs`: an Int32Array(n), the stageClockMs of the clock text at
 *  graphics bytes 12 to 41 of each kept record (-1 where it is not a clock, all zero bytes included). With less
 *  (the default 0) there is no `stageMs` key at all; the records are read at that size all the same.
 *  -> { n, clock: Float64Array (s, app clock), packetId: Int32Array, t: Float64Array (s from the
 *       first record, from packet numbers), step: number (s per packet, measured),
 *       <every FIELDS name>: Int32Array | Float32Array of length n * FIELDS[name].n,
 *       <a MORE_FIELDS name>: the same, only when one of its values is not 0 }
 *  A record whose packet number equals the one before it is dropped. */
export function columns(bytes, graphicsBytes = 0) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const size = RECORD_BYTES + graphicsBytes;
  if (!Number.isInteger(size) || graphicsBytes < 0 || u8.byteLength % size !== 0) {
    throw new RangeError(`Length ${u8.byteLength} is not a whole number of ${size}-byte records`);
  }
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const total = u8.byteLength / size;

  // Which records to keep: the first of each run of equal packet numbers.
  const keep = [];
  let last = null;
  for (let r = 0; r < total; r++) {
    const id = view.getInt32(r * size + HEAD, true);
    if (id !== last) keep.push(r);
    last = id;
  }
  const n = keep.length;

  const out = { n, clock: new Float64Array(n), t: new Float64Array(n), step: 0 };
  for (let i = 0; i < n; i++) out.clock[i] = Number(view.getBigInt64(keep[i] * size, true)) / 1e6;

  for (const [name, { at, type, n: per }] of Object.entries(FIELDS)) {
    const col = make(type, n * per);
    const read = type === 'i32' ? (o => view.getInt32(o, true)) : (o => view.getFloat32(o, true));
    for (let i = 0; i < n; i++) {
      const base = keep[i] * size + HEAD + at;
      for (let k = 0; k < per; k++) col[i * per + k] = read(base + 4 * k);
    }
    out[name] = col;
  }
  for (const [name, { at, type, n: per }] of Object.entries(MORE_FIELDS)) {
    const read = type === 'i32' ? (o => view.getInt32(o, true)) : (o => view.getFloat32(o, true));
    let col = null; // made at the first value that is not 0
    for (let i = 0; i < n; i++) {
      const base = keep[i] * size + HEAD + at;
      for (let k = 0; k < per; k++) {
        const v = read(base + 4 * k);
        if (v !== 0) (col ??= make(type, n * per))[i * per + k] = v;
      }
    }
    if (col) out[name] = col;
  }

  if (graphicsBytes >= GRAPHICS_MIN_BYTES) {
    out.stageMs = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const at = keep[i] * size + RECORD_BYTES + GRAPHICS_CLOCK_AT;
      let text = '';
      for (let k = 0; k < GRAPHICS_CLOCK_UNITS; k++) {
        const c = view.getUint16(at + 2 * k, true);
        if (!c) break;
        text += String.fromCharCode(c);
      }
      out.stageMs[i] = stageClockMs(text);
    }
  }

  // step: least-squares slope of the clock over the packet number.
  const id = out.packetId;
  if (n > 1) {
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += id[i]; sy += out.clock[i]; }
    const mx = sx / n, my = sy / n;
    let sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) { sxy += (id[i] - mx) * (out.clock[i] - my); sxx += (id[i] - mx) ** 2; }
    out.step = sxx > 0 ? sxy / sxx : 0;
  }
  for (let i = 0; i < n; i++) out.t[i] = (id[i] - id[0]) * out.step;
  return out;
}

/** A piece of a columns object, records [from, to): same shape, t starting at 0. */
export function slice(cols, from, to) {
  to = Math.min(to, cols.n);
  const n = Math.max(0, to - from);
  const out = { n, step: cols.step };
  out.clock = cols.clock.slice(from, to);
  out.t = new Float64Array(n);
  const t0 = cols.t[from];
  for (let i = 0; i < n; i++) out.t[i] = cols.t[from + i] - t0;
  for (const [name, { n: per }] of Object.entries(FIELDS)) out[name] = cols[name].slice(from * per, to * per);
  for (const [name, { n: per }] of Object.entries(MORE_FIELDS)) if (cols[name]) out[name] = cols[name].slice(from * per, to * per);
  if (cols.stageMs) out.stageMs = cols.stageMs.slice(from, to);
  return out;
}

// ------------------------------------------------------------------ the stage names

/** UTF-16 text of a static snapshot (its first 200 bytes). -> { carModel, track } */
export function staticNames(bytes200) {
  const u8 = bytes200 instanceof Uint8Array ? bytes200 : new Uint8Array(bytes200);
  // text of up to `chars` UTF-16 units from byte `at`, ended by a zero
  const text = (at, chars) => {
    let s = '';
    for (let k = 0; k < chars && at + 2 * k + 1 < u8.length; k++) {
      const c = u8[at + 2 * k] | (u8[at + 2 * k + 1] << 8);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  return { carModel: text(68, 33), track: text(134, 33) };
}

// ------------------------------------------------------------------ joining the parts of a run

/** Columns of a run's parts, in order, as one columns object: every array joined; `t` goes on
 *  over each join by one step (the pause between two parts is skipped); `step` is the parts'
 *  mean weighted by record count; `clock` and `packetId` are kept as recorded; `stageMs` is there when at least one part
 *  has it (the records of a part without it get -1), and so is each of MORE_FIELDS (there they get 0). One part: that
 *  part's columns unchanged. */
export function join(parts) {
  if (parts.length === 1) return parts[0];
  const n = parts.reduce((s, p) => s + p.n, 0);
  const step = n ? parts.reduce((s, p) => s + p.step * p.n, 0) / n : 0;
  const out = { n, step, clock: new Float64Array(n), t: new Float64Array(n) };
  for (const [name, { type, n: per }] of Object.entries(FIELDS)) out[name] = make(type, n * per);
  for (const [name, { type, n: per }] of Object.entries(MORE_FIELDS)) if (parts.some(p => p[name])) out[name] = make(type, n * per);
  if (parts.some(p => p.stageMs)) out.stageMs = new Int32Array(n).fill(-1); // a part without it: -1 (no clock known)
  let at = 0, t0 = 0;
  for (const p of parts) {
    if (!p.n) continue;
    out.clock.set(p.clock, at);
    for (let i = 0; i < p.n; i++) out.t[at + i] = t0 + p.t[i] - p.t[0];
    for (const [name, { n: per }] of Object.entries(FIELDS)) out[name].set(p[name], at * per);
    for (const [name, { n: per }] of Object.entries(MORE_FIELDS)) if (p[name]) out[name].set(p[name], at * per);
    if (p.stageMs) out.stageMs.set(p.stageMs, at);
    at += p.n;
    t0 = out.t[at - 1] + step;
  }
  return out;
}

// ------------------------------------------------------------------ the stage clock

/**
 * The stage time at each record, in seconds (NaN where it is not known), from the columns' `stageMs`; null when the
 * columns have none, or no record with a value of 0 or more. The game rewrites its clock about 100 times a second but
 * records come 333 times a second, so a run of neighbouring records with the same value v (0 or more) is one step of
 * the clock, and the page never works the stage time out from the records' time and one offset (the clock does not go
 * exactly with the packet count). For such a run:
 *  - when the next run's value w is larger than v and that run starts at most STAGE_HOLD_S (0.25 s of t) after this
 *    one started, the clock was running: record i gets min(v / 1000 + (t[i] - t[first record of the run]), w / 1000);
 *  - else (the clock stood still: the wait at the start, after the finish; the last run of records; the next value is
 *    smaller or unknown) every record of the run gets v / 1000.
 * A record with a negative stageMs gets NaN. -> Float64Array(n) | null
 */
export function stageTimes(cols) {
  const S = cols.stageMs, n = cols.n, T = cols.t;
  if (!S || !S.length || !S.some(v => v >= 0)) return null;
  const out = new Float64Array(n).fill(Number.NaN);
  for (let a = 0; a < n;) {
    let b = a + 1;
    while (b < n && S[b] === S[a]) b++;
    const v = S[a];
    if (v >= 0) {
      const running = b < n && S[b] > v && T[b] - T[a] <= STAGE_HOLD_S + 1e-9;
      for (let i = a; i < b; i++) out[i] = running ? Math.min(v / 1000 + (T[i] - T[a]), S[b] / 1000) : v / 1000;
    }
    a = b;
  }
  return out;
}

/**
 * The final stage time in whole ms when the run holds the finish, else null. It holds it when the last record's
 * stageMs v is more than 0, the run of records at the end that carry v lasts at least STAGE_DONE_S (1 s of t, from its
 * first record to the last record of all), and the record before that run has a stageMs from 0 to less than v. Without
 * stageMs: null. -> number | null
 */
export function stageResult(cols) {
  const S = cols.stageMs, n = cols.n;
  if (!S || n < 2) return null;
  const v = S[n - 1];
  if (!(v > 0)) return null;
  let a = n - 1;
  while (a > 0 && S[a - 1] === v) a--;
  if (a === 0 || cols.t[n - 1] - cols.t[a] < STAGE_DONE_S - 1e-9) return null;
  return S[a - 1] >= 0 && S[a - 1] < v ? v : null;
}

// ------------------------------------------------------------------ the stage's records

// the stage clock: -1 standing this long or shorter between a time and one not smaller is no drop (s): the record gap
const CLOCK_BLANK_S = RECORD_GAP_S;
// a time that stands inside a run is a finish only when the car drives on through it: this far (m), from above this speed
// (km/h) at its first record
const FINISH_ROLL_M = 5, FINISH_KMH = 20;

/** Is wheel w's contact point of record i exactly 0, 0, 0: the game sends that now and then for one wheel of one record
 *  (4 records in 35 recorded runs, all moving), and a place, a direction or a speed worked out from it is wrong.
 *  readyColumns fills such a point from the records around it where it safely can; the places that read the points keep
 *  this guard for the ones it leaves as sent (at the run's ends, across a hole) and for columns not made ready. */
export function contactAtZero(P, i, w) {
  const o = i * 12 + w * 3;
  return P[o] === 0 && P[o + 1] === 0 && P[o + 2] === 0;
}

/** How far beyond what its speed covers the car may be from one record to another and still be on the same path (m): further
 *  than that it was put somewhere else (the game resets it). The run analysis' places (js/analysis/place.js) and the filling
 *  of a contact point at 0, 0, 0 (readyColumns) both use it; in the recorded runs only a reset and the points at 0, 0, 0
 *  pass it. */
export const JUMP_M = 1;

// a contact point that can be used: finite, and not the 0, 0, 0 the game sends now and then
const realContact = (P, i, w) => !contactAtZero(P, i, w)
  && Number.isFinite(P[i * 12 + w * 3]) && Number.isFinite(P[i * 12 + w * 3 + 1]) && Number.isFinite(P[i * 12 + w * 3 + 2]);
const SENT = new WeakMap(); // columns made ready -> the columns as the game sent them

/**
 * A run's columns made ready for use. The page's replay (useReplay: a run from the app, a file, one kept in the browser and
 * a demo run) and the run analysis (js/analysis/run.js openRun) read these, never the columns as they were sent. One thing
 * is done: a wheel's contact point of exactly 0, 0, 0 (contactAtZero) is filled from the same wheel's real points (finite,
 * not 0, 0, 0) on the records just before and just after it, on the straight line between them by time: one such record
 * between them lies halfway by time, and a few in a row each at its own time. Only when both of those records are in the
 * run and lie at most TRAVEL_HOLE_S apart, by the time and by the packet numbers (two parts joined keep t going by one
 * step, but their packet numbers jump over the pause), and no further apart than the faster of the two records' speeds
 * covers in that time plus JUMP_M (further: the car was put somewhere else there). At the run's start or end, across a
 * longer time, or across such a jump, the point stays
 * as it was sent: no path is made up there, and the guards of the places that read it (contactAtZero) still apply.
 * -> the same object when nothing is filled; else a new columns object with a tyreContactPoint of its own, every other
 * column shared. sentColumns gives the columns as the game sent them back (runfile.js encodeRun saves those).
 */
export function readyColumns(cols) {
  const P = cols?.tyreContactPoint;
  if (!P || SENT.has(cols)) return cols;
  const n = cols.n, T = cols.t, id = cols.packetId, step = cols.step, V = cols.speedKmh;
  let Q = null;
  for (let w = 0; w < 4; w++) {
    for (let i = 0; i < n; i++) {
      if (!contactAtZero(P, i, w)) continue;
      let j = i;
      while (j + 1 < n && contactAtZero(P, j + 1, w)) j++;
      const a = i - 1, b = j + 1;
      i = j;
      if (a < 0 || b >= n || !realContact(P, a, w) || !realContact(P, b, w)) continue;
      const span = T[b] - T[a];
      if (!(span > 0 && span <= TRAVEL_HOLE_S + 1e-9)) continue;
      if (id && (id[b] < id[a] || (id[b] - id[a]) * step > TRAVEL_HOLE_S + 1e-9)) continue;
      const pa = a * 12 + w * 3, pb = b * 12 + w * 3;
      const reach = Math.max(V?.[a] || 0, V?.[b] || 0) / 3.6 * span + JUMP_M;
      if (Math.hypot(P[pb] - P[pa], P[pb + 1] - P[pa + 1], P[pb + 2] - P[pa + 2]) > reach) continue;
      Q ??= P.slice();
      for (let k = a + 1; k < b; k++) {
        const f = (T[k] - T[a]) / span;
        for (let c = 0; c < 3; c++) Q[k * 12 + w * 3 + c] = P[a * 12 + w * 3 + c] + f * (P[b * 12 + w * 3 + c] - P[a * 12 + w * 3 + c]);
      }
    }
  }
  if (!Q) return cols;
  const out = { ...cols, tyreContactPoint: Q };
  SENT.set(out, cols);
  return out;
}

/** The columns as the game sent them: readyColumns' input for columns it made, else the columns themselves. */
export function sentColumns(cols) {
  return SENT.get(cols) ?? cols;
}

/** The middle of the four contact points of record i from above, { x, y } in metres (x = minus the game's x, y = the
 *  game's z), before any check against the speed; null where a contact point is exactly 0, 0, 0 or the middle is not a
 *  number. The analysis's places start from it (js/analysis/place.js). */
export function placeAt(P, i) {
  for (let w = 0; w < 4; w++) if (contactAtZero(P, i, w)) return null;
  const c = contactMiddle(P, i);
  return Number.isFinite(c.x) && Number.isFinite(c.z) ? { x: -c.x, y: c.z } : null;
}

/** The stage clock's attempts (the stage's records: see stageSpan): [{ from, to, end (its last record), startSeen, rose, ms, held
 *  (s its last time stands, to its last record), finished, paused (stood long enough, but the car did not drive on) }]. */
export function stageAttempts(cols) {
  const S = cols.stageMs, T = cols.t, n = cols.n, out = [];
  let D = null; // runDistances, worked out only for a time that stands inside the run
  for (let a = 0; a < n;) {
    if (S[a] < 0) { a++; continue; }
    let b = a;
    for (;;) {
      if (b + 1 < n && S[b + 1] >= S[b]) { b++; continue; }
      // a short piece of -1 (the game showed no time for a moment) between a time and one not smaller: no drop
      let c = b + 1;
      while (c < n && S[c] < 0) c++;
      if (c > b + 1 && c < n && S[c] >= S[b] && T[c] - T[b + 1] <= CLOCK_BLANK_S + 1e-9) { b = c; continue; }
      break;
    }
    if (S[b] > S[a]) {
      // the first record of its last time (a short -1 inside that time does not end it)
      let to = b;
      for (let k = b - 1; k >= a && (S[k] === S[b] || S[k] < 0); k--) if (S[k] === S[b]) to = k;
      // its last record of 0 (a short -1 between two of them does not end them), else its first
      let from = a;
      for (let k = a; k <= b && S[k] <= 0; k++) if (S[k] === 0) from = k;
      const held = T[b] - T[to], long = held >= STAGE_DONE_S - 1e-9;
      // inside the run: the car drives on through the finish
      let rolled = true;
      if (long && b < n - 1) {
        if (!D) D = runDistances(cols);
        // where the car is, guarded against a contact point at 0, 0, 0 (place.js placeAt): the first and the last record
        // of that time with a place; none: not known to have moved
        const P = cols.tyreContactPoint;
        let p = null, q = null;
        for (let k = to; k <= b && !p; k++) p = placeAt(P, k);
        for (let k = b; k >= to && !q; k--) q = placeAt(P, k);
        rolled = cols.speedKmh[to] > FINISH_KMH && D[b] - D[to] >= FINISH_ROLL_M && !!p && !!q && Math.hypot(q.x - p.x, q.y - p.y) >= FINISH_ROLL_M;
      }
      out.push({ from, to, end: b, startSeen: S[a] === 0, rose: S[b] - S[a], ms: S[b], held, finished: long && rolled, paused: long && !rolled });
    }
    a = b + 1;
  }
  return out;
}

const STAGE_SPANS = new WeakMap(); // cols -> stageSpan

/** The stage's records in a run: the game's stage clock cut into attempts (stageAttempts: at each drop of the clock; an
 *  attempt starts at its last record of 0, or at its first record when it begins above 0, and ends at the first record of
 *  its last time; finished when that time stands at least STAGE_DONE_S and the car drives on through it), and the
 *  attempt that counts: the last finished one, else the one whose clock rose most (the later of two that rose as much).
 *  -> { from, to (both included), k (which attempt), attempts } | null without a stage clock or one that never rises (then
 *  the whole run counts). The one rule of the page's slides and of the analysis (js/analysis/run.js). Worked out once per
 *  cols. */
export function stageSpan(cols) {
  if (STAGE_SPANS.has(cols)) return STAGE_SPANS.get(cols);
  const S = cols.stageMs;
  let out = null;
  if (S && S.length && S.some(v => v >= 0)) {
    const tries = stageAttempts(cols);
    let k = -1;
    for (let i = 0; i < tries.length; i++) if (tries[i].finished) k = i;
    if (k < 0) for (let i = 0; i < tries.length; i++) if (k < 0 || tries[i].rose >= tries[k].rose) k = i;
    if (k >= 0) out = { from: tries[k].from, to: tries[k].to, k, attempts: tries };
  }
  STAGE_SPANS.set(cols, out);
  return out;
}

/** The records from..to (both included) of a run's columns: every column with one or more values per record cut to them,
 *  the recorded time as it is. Views of the file's columns (subarray), not copies: the file's columns stay held for the
 *  setup check, and nothing writes into a run's columns (test/analysis-stage-only.test.js holds that). */
export function stagePart(cols, from, to) {
  const n = Math.max(0, to - from + 1), out = { ...cols, n };
  if (!cols.n) return out;
  for (const [k, v] of Object.entries(cols)) {
    if (!ArrayBuffer.isView(v) || v.length % cols.n) continue;
    const w = v.length / cols.n;
    out[k] = v.subarray(from * w, (from + n) * w);
  }
  // a part of columns made ready (readyColumns) keeps the same part of what the game sent (sentColumns)
  if (SENT.has(cols)) SENT.set(out, stagePart(SENT.get(cols), from, to));
  return out;
}

// ------------------------------------------------------------------ runs

const JOIN_M = 5; // a jump of more than this beyond what the speed covers is a cut (m)
const MOVING_KMH = 5, MOVING_S = 5; // a run is listed with at least MOVING_S seconds above MOVING_KMH

const fromBase64 = s => Uint8Array.from(atob(s || ''), ch => ch.charCodeAt(0));
/** The middle of the contact points of overview sample k (world, m): of the wheels whose point is not exactly 0, 0, 0 (the
 *  game sends that now and then for one wheel; the overview is not filled, readyColumns), all four when none is left. */
const middle = (ov, k) => {
  const P = ov.tyreContactPoint, c = [0, 0, 0];
  let wheels = [0, 1, 2, 3].filter(w => !contactAtZero(P, k, w));
  if (!wheels.length) wheels = [0, 1, 2, 3];
  for (const w of wheels) for (let q = 0; q < 3; q++) c[q] += P[k * 12 + w * 3 + q] / wheels.length;
  return c;
};
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Drive round 148 part D: a run's samples of the overviews in the shape stageResult reads ({ n, t, stageMs }): the samples a..b of each
 * of its pieces one after the other, as join puts a loaded run's parts together: t from each piece's own t, going on over a pause by
 * one step; a piece without stageMs gives -1 (no clock known).
 */
function overviewClock(pieces) {
  const n = pieces.reduce((sum, p) => sum + Math.max(0, p.b - p.a + 1), 0);
  const out = { n, t: new Float64Array(n), stageMs: new Int32Array(n).fill(-1) };
  let at = 0, t0 = 0;
  for (const p of pieces) {
    const m = p.b - p.a + 1;
    if (m <= 0) continue;
    for (let k = 0; k < m; k++) {
      out.t[at + k] = t0 + p.ov.t[p.a + k] - p.ov.t[p.a];
      if (p.ov.stageMs) out.stageMs[at + k] = p.ov.stageMs[p.a + k];
    }
    at += m;
    t0 = out.t[at - 1] + (p.ov.step || 0);
  }
  return out;
}

/** stretches: the app's index entries (`id`, `firstTime`, `lastTime`, `records`, `startedAt`,
 *  `static`), oldest first, each with `overview` = columns of its every-100th records (the first
 *  record is always one of them). recording: the index's flag.
 *  now: the app's clock (µs). clockNow: Date.now() at the time of the answer.
 *  -> newest first: [{ parts: [{ stretch: id, from: µs, to: µs }], carModel, track,
 *                      started: Date, seconds, km (number | null), live: boolean, stageMs: number | null }]
 *  `seconds` and `km` are summed over the parts (pauses left out). Drive round 148 part D: `stageMs`, the stage's final time (ms) when
 *  the stage was completed in the run, by the loaded run's own rule (stageResult) on the run's samples of the overviews
 *  (overviewClock); null without the overviews' stageMs column (an older app) and while the run is still being driven. The overview
 *  has one record in a hundred: a final time that stands less than STAGE_DONE_S in it counts as not completed. */
export function runs(stretches, recording, now, clockNow) {
  // Every stretch in pieces: it is cut inside where the position jumps more than JOIN_M beyond
  // what the faster of two successive samples' speeds covers between them. A cut leaves out the
  // records between the two samples, as it is not known where among them the jump was.
  const pieces = [];
  for (const s of stretches) {
    const ov = s.overview, m = ov ? ov.n : 0, names = staticNames(fromBase64(s.static));
    const starts = [0];
    for (let k = 1; k < m; k++) {
      const covered = Math.max(ov.speedKmh[k - 1], ov.speedKmh[k]) / 3.6 * (ov.clock[k] - ov.clock[k - 1]);
      if (apart(middle(ov, k - 1), middle(ov, k)) > JOIN_M + covered) starts.push(k);
    }
    starts.forEach((a, j) => {
      const b = j + 1 < starts.length ? starts[j + 1] - 1 : m - 1; // its last sample (-1: none)
      const from = j ? Math.round(ov.clock[a] * 1e6) : s.firstTime;
      const to = j + 1 < starts.length ? Math.round(ov.clock[b] * 1e6) : s.lastTime;
      // distance and time above MOVING_KMH: each sample's speed held until the next one
      let metres = 0, moving = 0;
      for (let k = a; k <= b; k++) {
        const dt = Math.max(0, (k < b ? ov.clock[k + 1] : to / 1e6) - ov.clock[k]);
        metres += ov.speedKmh[k] / 3.6 * dt;
        if (ov.speedKmh[k] > MOVING_KMH) moving += dt;
      }
      pieces.push({ s, ov, names, first: j === 0, a, b, from, to, km: b >= a ? metres / 1000 : null, moving });
    });
  }

  // Two stretches in a row are one run when the car and stage are the same, the packet number
  // goes up and the second starts within JOIN_M of where the first ended: its last sample moved on
  // at that sample's speed to the stretch's last record.
  const follows = (p, q) => {
    if (!q.first || p.b < p.a || q.b < q.a) return false;
    if (p.names.carModel !== q.names.carModel || p.names.track !== q.names.track) return false;
    if (!(q.ov.packetId[q.a] > p.ov.packetId[p.b])) return false;
    const after = p.ov.speedKmh[p.b] / 3.6 * Math.max(0, p.to / 1e6 - p.ov.clock[p.b]);
    return apart(middle(p.ov, p.b), middle(q.ov, q.a)) <= JOIN_M + after;
  };
  const groups = [];
  pieces.forEach((q, k) => {
    if (k && follows(pieces[k - 1], q)) groups.at(-1).push(q);
    else groups.push([q]);
  });

  const out = [];
  for (const g of groups) {
    if (g.reduce((t, p) => t + p.moving, 0) < MOVING_S) continue;
    const parts = g.map(p => ({ stretch: p.s.id, from: p.from, to: p.to }));
    out.push({
      parts,
      carModel: g[0].names.carModel,
      track: g[0].names.track,
      started: new Date(clockNow - (now - parts[0].from) / 1000),
      seconds: g.reduce((t, p) => t + (p.to - p.from) / 1e6, 0),
      km: g.some(p => p.km === null) ? null : g.reduce((t, p) => t + p.km, 0),
      live: Boolean(recording) && g.at(-1) === pieces.at(-1), // the newest stretch's last piece
    });
    const d = out.at(-1);
    d.stageMs = !d.live && g.some(p => p.ov?.stageMs) ? stageResult(overviewClock(g)) : null;
  }
  return out.reverse();
}

/** The sentence under the Replay button when the app has no run. keepSeconds: what the app says it keeps
 *  (`keepSeconds` of its answer to GET /v1/telemetry: the minutes the player set in the app, 15 to 60, 25 by default;
 *  1200 in the app before that setting, 900 in 0.2.0). Whole minutes, rounded
 *  down; without a usable number (not a finite number of at least 60), the sentence names no length. */
export function noRunText(keepSeconds) {
  const minutes = typeof keepSeconds === 'number' && Number.isFinite(keepSeconds) ? Math.floor(keepSeconds / 60) : 0;
  return sentences(tr('No run recorded yet.'), minutes >= 1
    ? tr('The companion app keeps the last {0} minutes of driving while the game is open.', minutes)
    : tr('The companion app keeps the newest driving while the game is open.'));
}

/** Drive round 142 part C: the line under a list of runs, what keeps a run. keepSeconds as noRunText reads it (whole
 *  minutes, rounded down; without a usable number, the first sentence names no length), then the sentence that only driving
 *  counts. */
export function keptRunsText(keepSeconds) {
  const minutes = typeof keepSeconds === 'number' && Number.isFinite(keepSeconds) ? Math.floor(keepSeconds / 60) : 0;
  return sentences(minutes >= 1
    ? tr('The companion app keeps the last {0} minutes of driving.', minutes)
    : tr('The companion app keeps the newest driving.'),
  tr('Only driving counts: a run stays until newer driving takes its place, or until the app is closed.'));
}

/** The line after a run of another car in the list. index: setups-data/replay-cars.json (carModel -> the pages
 *  that take it, [{ slug, name }]), or nothing while it is not there; ownSlug: this page, never linked.
 *  -> parts to show in a row: { text } plain, { text, slug } a link to that car's Setups page. One page that takes the
 *  carModel: "<carModel>: open this run on <that car's page>"; two or more: "<carModel>: open this run on that car's
 *  page: <name> or <name>" (names joined by ", ", the last by " or "). No page to point to: the old sentence.
 *  Each shape is a key of its own, with the links put in where its {n} are (withNodes): one page, two, and three or
 *  more. Past three, the names before the last two are joined the way that key joins its first two. */
export function otherCarLine(carModel, index, ownSlug) {
  const pages = (Array.isArray(index?.[carModel]) ? index[carModel] : []).filter(c => c.slug !== ownSlug);
  if (!pages.length) return [{ text: tr('{0}: replay is not available for this car yet.', carModel) }];
  const links = pages.map(c => ({ text: c.name, slug: c.slug }));
  let line;
  if (links.length === 1) {
    line = withNodes(tr('{0}: open this run on {1}'), carModel, { text: tr("that car's page"), slug: pages[0].slug });
  } else if (links.length === 2) {
    line = withNodes(tr("{0}: open this run on that car's page: {1} or {2}"), carModel, ...links);
  } else {
    // {1} is every name but the last two, joined by what the translation puts between {1} and {2}
    const text = tr("{0}: open this run on that car's page: {1}, {2} or {3}");
    const [one, two] = [text.indexOf('{1}'), text.indexOf('{2}')];
    const comma = one >= 0 && two > one ? text.slice(one + 3, two) : ', ';
    const head = links.slice(0, -2).flatMap((l, i) => (i ? [comma, l] : [l]));
    line = withNodes(text, carModel, head, ...links.slice(-2));
  }
  return line.flat().filter(p => p !== '').map(p => (typeof p === 'string' ? { text: p } : p));
}

/** A stage time, s -> 'm:ss.mmm' (whole ms; under 0: 0). The player's row's stage clock and the list of runs (drive round 148 part D:
 *  moved here from page.js, so both show a stage time the same way). */
export function clockText(s) {
  const ms = Math.max(0, Math.round(s * 1000));
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

/** One line of the list, without the stage name. started: Date, nowDate: Date. Drive round 148 part D: a run with a stageMs (runs':
 *  the stage completed in it) ends with its stage time, except while it is still being driven.
 *  -> 'started 14:05 (6 min ago) · 1:22 · 1.3 km' | 'started 14:05 (6 min ago) · still driving · 1.3 km'
 *     | 'started 14:05 (6 min ago) · 3:07 · 4.1 km · stage time 3:05.127' */
export function runLine(run, nowDate, timeText = d => d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })) {
  const min = Math.floor((nowDate - run.started) / 60000);
  const ago = min < 1 ? tr('just now') : min < 60 ? tr('{0} min ago', min) : tr('{0} h {1} min ago', Math.floor(min / 60), min % 60);
  const s = Math.round(run.seconds);
  const out = [tr('started {0} ({1})', timeText(run.started), ago),
    run.live ? tr('still driving') : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`];
  if (run.km != null) out.push(`${run.km.toFixed(1)} km`);
  if (!run.live && run.stageMs != null) out.push(tr('stage time {0}', clockText(run.stageMs / 1000)));
  return out.join(' · ');
}

// ------------------------------------------------------------------ marks

export const AIR_S = 0.03; // a wheel without load this long or longer is an air mark (s)

/** Marks for the timeline. bumpTravel: { front, rear } wheel travel where the bump stop is first touched (m), or null.
 *  travel: Float32Array n*4 of wheel travel (from the replay). -> [{ kind: 'air' | 'bump' | 'end', wheel: 0..3, from: s, to: s }]
 *  A mark runs from the first record of its run to the first record after it (or the last record),
 *  in time order. Drive round 154: fullTravel: { front, rear } the wheel travel where the bump stop is fully pressed in, so
 *  it pushes back no harder (Axle.stopTravels().bumpFull, m), or null, or null per axle: a run at or past it is an `end`
 *  mark, counted as a bump run is. Without it (or null) the result is what it was before. */
export function marks(cols, travel, bumpTravel, fullTravel = null) {
  const out = [], n = cols.n, T = cols.t;
  const spans = (kind, wheel, on, long) => {
    for (let i = 0; i < n;) {
      if (!on(i)) { i++; continue; }
      let j = i;
      while (j < n && on(j)) j++;
      const from = T[i], to = T[Math.min(j, n - 1)];
      if (long(to - from)) out.push({ kind, wheel, from, to });
      i = j;
    }
  };
  for (let w = 0; w < 4; w++) {
    spans('air', w, i => cols.wheelLoad[i * 4 + w] <= 0, d => d >= AIR_S - 1e-9); // 1e-9: rounding of t
    const stop = bumpTravel?.[w < 2 ? 'front' : 'rear'];
    if (stop != null) spans('bump', w, i => travel[i * 4 + w] >= stop, () => true);
    const full = fullTravel?.[w < 2 ? 'front' : 'rear'];
    if (full != null) spans('end', w, i => travel[i * 4 + w] >= full, () => true);
  }
  return out.sort((a, b) => a.from - b.from || a.wheel - b.wheel);
}

/**
 * The timeline's marks of a run for a replay's wheel travel (the page's, and the analysis' events): the air, bump stop
 * (on a live axle where the axle reaches its stop, between its two wheels' travels: replay.js bumpStopTravel) and fully
 * pressed stop marks of `marks` for each axle's stops (Axle.stopTravels(): bump, bumpFull), and the body hits `hits`
 * (hitMarks), merged in time order. travel: a replay's travel (n * 4, m); axles: { front, rear } Axle; rods: { front,
 * rear } the setup's steering rods (its toe: given.js rodOf, as the replay's setup holds them), which move the stops'
 * places; left out, the design length (0). -> marks' marks.
 */
export function runMarks(cols, travel, axles, hits, rods = null) {
  const stops = { front: axles.front.stopTravels(rods?.front ?? 0), rear: axles.rear.stopTravels(rods?.rear ?? 0) };
  return marks(cols, bumpStopTravel(travel, axles), { front: stops.front.bump, rear: stops.rear.bump },
    { front: stops.front.bumpFull, rear: stops.rear.bumpFull }).concat(hits).sort((a, b) => a.from - b.from);
}

// drive round 154: a push up on the body that does not come through the tyres (bodyPush, hitMarks)
export const PUSH_SPAN = 3; // records each way for the springs' acceleration
export const PUSH_MEAN = 2; // the push is smoothed over this many records each way
export const PUSH_MIN_KMH = 5; // at this speed or slower: a record is not in the fit, and does not count as a hit (km/h)
export const PUSH_MIN_RECORDS = 100; // fewer records to fit: no push
export const PUSH_FIT_ROUNDS = 5; // the fit is made this many times, each leaving out the records the one before missed most
export const PUSH_FIT_MISS = 6; // left out: a record missed by more than this many times the median miss
export const HIT_SHARE = 0.25; // a push of at least this share of the car's weight is a hit
export const HIT_JOIN_S = 0.1; // a counting record at most this long after a group's last one joins that group (s)
export const HIT_PAD_S = 0.02; // a hit mark runs this long before its first record and after its last (s)

/**
 * The least-squares solution b of rows · b ≈ y (rows: arrays of one length p), by its normal equations and Gaussian
 * elimination with partial pivoting. -> b (p numbers) | null: no row, or a pivot under 1e-9 in size.
 */
export function leastSquares(rows, y) {
  if (!rows.length) return null;
  const p = rows[0].length, X = new Float64Array(rows.length * p), idx = new Array(rows.length);
  rows.forEach((x, k) => { X.set(x, k * p); idx[k] = k; });
  return leastSquaresOf(X, p, y, idx);
}

/**
 * leastSquares over flat rows, without making an array per row: row i is X[i * p] to X[i * p + p - 1], its value y[i],
 * and only the rows whose numbers are in idx count. -> b (p numbers) | null: no row, or a pivot under 1e-9 in size.
 */
export function leastSquaresOf(X, p, y, idx) {
  if (!idx.length) return null;
  const A = Array.from({ length: p }, () => new Array(p).fill(0)), r = new Array(p).fill(0);
  for (const i of idx) {
    const o = i * p;
    for (let a = 0; a < p; a++) {
      r[a] += X[o + a] * y[i];
      for (let b = 0; b < p; b++) A[a][b] += X[o + a] * X[o + b];
    }
  }
  for (let a = 0; a < p; a++) {
    let best = a;
    for (let q = a + 1; q < p; q++) if (Math.abs(A[q][a]) > Math.abs(A[best][a])) best = q;
    if (!(Math.abs(A[best][a]) >= 1e-9)) return null;
    [A[a], A[best]] = [A[best], A[a]];
    [r[a], r[best]] = [r[best], r[a]];
    for (let q = a + 1; q < p; q++) {
      const f = A[q][a] / A[a][a];
      for (let k = a; k < p; k++) A[q][k] -= f * A[a][k];
      r[q] -= f * r[a];
    }
  }
  const b = new Array(p).fill(0);
  for (let a = p - 1; a >= 0; a--) {
    let s = r[a];
    for (let k = a + 1; k < p; k++) s -= A[a][k] * b[k];
    b[a] = s / A[a][a];
  }
  return b;
}

/** The median of a list of numbers (the lower middle one of an even count); NaN for none. By selection on a copy (the
 *  fits ask for it many times over a run's records), not by sorting. */
export function median(xs) {
  if (!xs.length) return NaN;
  const a = Float64Array.from(xs), k = (a.length - 1) >> 1;
  let lo = 0, hi = a.length - 1;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1];
    let i = lo, j = hi;
    while (i <= j) {
      while (a[i] < pivot) i++;
      while (a[j] > pivot) j--;
      if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break;
  }
  return a[k];
}

/**
 * Drive round 154: the push up on the body that does not come through the tyres, per record. While nothing but the tyres
 * holds the car up, the sum of the four tyre loads follows the vertical g (and the springs' movement); a push from below on
 * the body shows as vertical g the loads do not explain. With y the sum of the four loads, g the vertical g
 * (accG[i * 3 + 1]) and zf, zr the sums of the front and rear wheels' travel accelerations (each a second difference over
 * PUSH_SPAN records each way), a least-squares fit y = b0 + b1 g + b2 zf + b3 zr over the usable records with all four
 * loads over 0 and a speed over PUSH_MIN_KMH, made robust: PUSH_FIT_ROUNDS fits in all, each over the records the one
 * before missed by at most PUSH_FIT_MISS times the median miss (a round with fewer than PUSH_MIN_RECORDS such records, or
 * whose pivot fails, ends it with the fit before); then e = the fit less y on every usable record, and push the mean of e
 * over the usable records within PUSH_MEAN each way (0 with none). js/setups/hits.js uses it for runs without the tyres'
 * forces, or recorded with a longer step.
 *  -> { push: Float32Array(n) (N), weight: b0 (N) } | null: a column missing, fewer than PUSH_MIN_RECORDS records to fit,
 *     a pivot of the first fit under 1e-9 in size, or b0 not over 0.
 */
export function bodyPush(cols) {
  const { n, t: T, suspensionTravel: X, wheelLoad: L, accG: G, speedKmh: V } = cols;
  if (!n || !T || !X || !L || !G || !V) return null;
  const S = PUSH_SPAN, y = new Float64Array(n), g = new Float64Array(n), zf = new Float64Array(n), zr = new Float64Array(n);
  const usable = new Uint8Array(n);
  for (let i = S; i <= n - 1 - S; i++) {
    const a = T[i] - T[i - S], b = T[i + S] - T[i];
    if (!(a > 0 && b > 0)) continue;
    const dd = k => 2 * ((X[(i + S) * 4 + k] - X[i * 4 + k]) / b - (X[i * 4 + k] - X[(i - S) * 4 + k]) / a) / (a + b);
    y[i] = L[i * 4] + L[i * 4 + 1] + L[i * 4 + 2] + L[i * 4 + 3];
    g[i] = G[i * 3 + 1];
    zf[i] = dd(0) + dd(1);
    zr[i] = dd(2) + dd(3);
    usable[i] = Number.isFinite(y[i]) && Number.isFinite(g[i]) && Number.isFinite(zf[i]) && Number.isFinite(zr[i]) ? 1 : 0;
  }
  // the records the fit is over: usable, four loads, moving
  const fitted = [];
  for (let i = 0; i < n; i++) {
    if (usable[i] && L[i * 4] > 0 && L[i * 4 + 1] > 0 && L[i * 4 + 2] > 0 && L[i * 4 + 3] > 0 && V[i] > PUSH_MIN_KMH) fitted.push(i);
  }
  if (fitted.length < PUSH_MIN_RECORDS) return null;
  // robust: PUSH_FIT_ROUNDS fits, each over the records the one before missed by at most PUSH_FIT_MISS times its median miss
  // (a crash's own records bend a single fit: on a recorded run it took 780 kg for the vertical g where 1098 is right)
  // the fit's rows, [1, g, zf, zr] per record, flat (leastSquaresOf: no array per record)
  const rows = new Float64Array(n * 4);
  for (const i of fitted) { rows[i * 4] = 1; rows[i * 4 + 1] = g[i]; rows[i * 4 + 2] = zf[i]; rows[i * 4 + 3] = zr[i]; }
  let c = leastSquaresOf(rows, 4, y, fitted);
  if (!c) return null;
  const miss = new Float64Array(fitted.length);
  for (let round = 1; round < PUSH_FIT_ROUNDS; round++) {
    for (let k = 0; k < fitted.length; k++) { const i = fitted[k]; miss[k] = Math.abs(c[0] + c[1] * g[i] + c[2] * zf[i] + c[3] * zr[i] - y[i]); }
    const cut = PUSH_FIT_MISS * median(miss), kept = fitted.filter((_, k) => miss[k] <= cut);
    const next = kept.length >= PUSH_MIN_RECORDS ? leastSquaresOf(rows, 4, y, kept) : null;
    if (!next) break;
    c = next;
  }
  if (!(c[0] > 0)) return null;
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) if (usable[i]) e[i] = c[0] + c[1] * g[i] + c[2] * zf[i] + c[3] * zr[i] - y[i];
  const push = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0, k = 0;
    for (let j = Math.max(0, i - PUSH_MEAN); j <= Math.min(n - 1, i + PUSH_MEAN); j++) if (usable[j]) { sum += e[j]; k++; }
    push[i] = k ? sum / k : 0;
  }
  return { push, weight: c[0] };
}

/**
 * Drive round 154: the body hits of a run, from bodyPush's fit (null: none). A record counts when its push is at least
 * HIT_SHARE of the weight and the car moves faster than PUSH_MIN_KMH; a counting record at most HIT_JOIN_S after the
 * last counting record of the group before joins it. One mark per group, in time order:
 *  -> [{ kind: 'hit', wheel: -1 (all four), from: the first record's time less HIT_PAD_S, to: the last one's plus
 *       HIT_PAD_S (both held within the run's first and last time), peak: the largest push of its counting records (N) }]
 */
export function hitMarks(cols, fit) {
  if (!fit) return [];
  const n = cols.n, T = cols.t, V = cols.speedKmh, out = [];
  let group = null;
  const close = () => out.push({ kind: 'hit', wheel: -1, from: Math.max(T[0], T[group.first] - HIT_PAD_S),
    to: Math.min(T[n - 1], T[group.last] + HIT_PAD_S), peak: group.peak });
  for (let i = 0; i < n; i++) {
    if (!(fit.push[i] >= HIT_SHARE * fit.weight) || !(V[i] > PUSH_MIN_KMH)) continue;
    if (group && T[i] - T[group.last] <= HIT_JOIN_S + 1e-9) { // 1e-9: rounding of t
      group.last = i;
      group.peak = Math.max(group.peak, fit.push[i]);
    } else {
      if (group) close();
      group = { first: i, last: i, peak: fit.push[i] };
    }
  }
  if (group) close();
  return out;
}

// drive round 156: the timeline's pink (end) and yellow (hit) marks, as the page draws them (px)
export const HIT_MARK_H = 12; // a hit mark's height
export const HIT_MARK_MIN_W = 4; // a hit mark's least width
export const END_MARK_MIN_W = 3; // an end mark's least width
export const MARK_SNAP_PX = 5; // a press or drag on the timeline this close to a shown end or hit mark lands before it
// task 48: a press on a mark lands where the car was this far before it along its path (m), the same for every car, so
// playing shows the car come to the place; at most this far back in time (s), for a car that stood or crept before it
export const MARK_LEAD_M = 3, MARK_LEAD_MAX_S = 3;

/**
 * Drive round 156: the time a press or drag on the timeline sets, `time` being the pointer's: near a mark (markNear),
 * task 48: MARK_LEAD_M before the mark's `from` along the path driven (timeBefore, with `distances` = runDistances(cols),
 * worked out once per run); else `time`. A press and a drag take the same rule, so a press that moves a pixel or is held
 * still on a mark stays where it landed.
 */
export function snapToMark(time, marks, kinds, secondsPerPx, cols, distances, px = MARK_SNAP_PX) {
  const m = markNear(time, marks, kinds, secondsPerPx, px);
  return m ? timeBefore(cols, distances, m.from, MARK_LEAD_M) : time;
}

/**
 * The mark a press or drag on the timeline at `time` (the pointer's) counts for. Only the marks whose kind is in `kinds`
 * count, and of those only 'end' and 'hit'. A mark's drawn span runs from its `from` to `from` +
 * max(to - from, its least width (END_MARK_MIN_W, HIT_MARK_MIN_W) × secondsPerPx); the distance of `time` to it is 0
 * inside that span, else the distance to its nearer end, and the mark counts when that is at most px × secondsPerPx.
 *  -> the counting mark with the least distance (equal distances: the one whose `from` is nearest to `time`, then the
 *     earlier one); null when no mark counts or secondsPerPx is not a finite number over 0.
 */
export function markNear(time, marks, kinds, secondsPerPx, px = MARK_SNAP_PX) {
  if (!(typeof secondsPerPx === 'number' && Number.isFinite(secondsPerPx) && secondsPerPx > 0)) return null;
  let best = null, bestD = Infinity;
  for (const m of marks || []) {
    if ((m.kind !== 'end' && m.kind !== 'hit') || !kinds?.includes(m.kind)) continue;
    const end = m.from + Math.max(m.to - m.from, (m.kind === 'end' ? END_MARK_MIN_W : HIT_MARK_MIN_W) * secondsPerPx);
    const d = time < m.from ? m.from - time : time > end ? time - end : 0;
    if (!(d <= px * secondsPerPx)) continue;
    const off = Math.abs(m.from - time), bestOff = best ? Math.abs(best.from - time) : Infinity;
    if (d < bestD || (d === bestD && (off < bestOff || (off === bestOff && m.from < best.from)))) { best = m; bestD = d; }
  }
  return best;
}

// ------------------------------------------------------------------ what ground() and travel() share

const TRAVEL_SPAN = 5; // records each way the direction of travel is taken over (also: ground's backwards)
export const TRAVEL_KMH = 5; // slower: no direction of travel to show (also: the analysis' least speed for a corner, a spin, a slide's stop)
const TRAVEL_M = 0.01; // moved less: no direction to show (backwards: less than this is forward)

// ------------------------------------------------------------------ the ground

const POINT_M = 0.05; // a ground line has one point per this much path (m)
// the ground beside the tracks: a wheel's normal is smoothed over this much of its path each way (m), over at
// most this many records each way (a standing car's path does not grow); its slope is kept within ± this
const BESIDE_SMOOTH_M = 0.25, BESIDE_SMOOTH_RECORDS = 16, BESIDE_SLOPE = 0.6;
const BESIDE_ACROSS_M = 0.1; // the fallback across the car needs its two points at least this far apart sideways (m)
// the ground across the car (drive round 125): each cross line drawn through this many points, on crossCurve with the
// slope under each tyre at its ends. Each end's dy/dx is held within the chord's (the straight line between the two
// ends) ± CROSS_BEND: on a recorded run 90% of the moments bend the middle by under 11 mm and 99% by under 51 mm, but
// a single bad normal gives 0.4 m; with the limit the middle is at most (width / 8) × 0.3 from the chord, about 55 mm on
// a 1.5 m track
const CROSS_POINTS = 9, CROSS_BEND = 0.15;
const lerp3 = (a, b, t) => [(1 - t) * a[0] + t * b[0], (1 - t) * a[1] + t * b[1], (1 - t) * a[2] + t * b[2]];
const PATHS = new WeakMap(); // cols -> { wheel: [4 running path lengths], front, rear: each pair's mean }

/** Path distance: the running horizontal length of each wheel's contact points, per record. */
function paths(cols) {
  let p = PATHS.get(cols);
  if (p) return p;
  const n = cols.n, P = cols.tyreContactPoint;
  const wheel = [0, 1, 2, 3].map(() => new Float64Array(n));
  for (let w = 0; w < 4; w++) {
    for (let i = 1; i < n; i++) {
      const q = i * 12 + w * 3, r = q - 12;
      wheel[w][i] = wheel[w][i - 1] + Math.hypot(P[q] - P[r], P[q + 2] - P[r + 2]);
    }
  }
  const front = new Float64Array(n), rear = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    front[i] = (wheel[0][i] + wheel[1][i]) / 2;
    rear[i] = (wheel[2][i] + wheel[3][i]) / 2;
  }
  PATHS.set(cols, p = { wheel, front, rear });
  return p;
}
/** The largest index in [lo, hi] of a rising array whose value is at most v; lo - 1 if none. */
function lastAtMost(A, v, lo, hi) {
  while (lo <= hi) { const m = (lo + hi) >> 1; if (A[m] <= v) lo = m + 1; else hi = m - 1; }
  return hi;
}
/**
 * The ground lines at record i, in the level frame of that record.
 *  -> { lines: [left, right], cross: [segments [a, b]], kinds, records, wheels } (with `beside`: also outer, crossOuter, crossShape)
 * One line per side of the car (left: wheels 0 and 2, right: 1 and 3), a polyline of [x, y, z]
 * from its far end behind to its far end ahead, under both wheels of its side:
 *  - behind the car, the trailing wheel's own track, from `behind` metres of its path before now
 *    up to its contact point now;
 *  - between the two wheels, a blend of the two tracks: with L the level distance between the
 *    side's two contact points now and u from 0 (trailing wheel) to 1 (leading wheel),
 *    P(u) = (1 - u) A(u) + u B(u), A(u) the trailing wheel's track u L metres of its path after now,
 *    B(u) the leading wheel's track (1 - u) L metres before now. Where the two tracks agree this is
 *    the ground between the axles; where the car slides it goes smoothly from one wheel to the other;
 *  - ahead of the car, the leading wheel's own track up to `ahead` metres of its path after now.
 * The front wheels lead, or the rear ones while the car moves backwards (the frame's origin moving
 * against forward from record i - 1 to i + 1), so the line never doubles back over the car. A track
 * that ends (the run's first or last records) stands in with its last point. One point per 5 cm of
 * path, both contact points always included.
 * Cross lines every `crossEvery` metres of the leading pair's mean path: ahead between the two
 * leading tracks, between the axles between the two blends, behind between the two trailing tracks.
 * With `states` (wheelStates): `kinds`, one Uint8Array per line, the state of each point: that of
 * the wheel whose track it comes from, at the point's record (behind the trailing wheel, ahead the
 * leading one, between the axles the trailing wheel's at A(u) for u < 0.5, else the leading
 * wheel's at B(u)). Without: `kinds` null.
 * Always (drive round 157), point for point with `lines`: `records: [left, right]`, one Float64Array per line, the record
 * (with a fraction) each point comes from, the one its `kinds` entry is read at (kinds reads Math.floor of it), and
 * `wheels: [left, right]`, one Uint8Array per line, that wheel's index (0 front left, 1 front right, 2 rear left, 3 rear
 * right). At that record the wheel was at that place (between the axles, where the point is a blend, only nearly).
 * With `beside` > 0 (metres) and a `tyreContactNormal` column, the ground beside the tracks as well:
 *  - `outer: [left, right]`, one polyline per side, point for point with `lines` (same length and order): each
 *    point its line's point moved `beside` metres outwards, level and square to the car's long axis (x + on the
 *    left, − on the right), and raised by `beside` × the ground's slope in that direction there. The slope a
 *    normal n gives along a level unit direction d is -(n·d) / n.y. The normal is that of the wheel whose track
 *    the point comes from, at the point's record; between the axles the two wheels' normals are blended as the
 *    two points are, (1 - u) at A(u) and u at B(u). A wheel's normal at a record (with a fraction) is the
 *    weighted mean of the normals of its records within 0.25 m of its path each way (16 records each way at
 *    most; where two records are further apart than that, as far as the next record), each made unit first,
 *    the weight falling from 1 at the point's own path to 0 at that distance: this interpolates between
 *    records and keeps one noisy record from making the edge jagged. A record's normal
 *    with a length under 0.5, a y under 0.2 once unit, or no finite length is left out of the mean; with none
 *    left (or, between the axles, for either wheel) the slope is that of the ground across the car at that
 *    place instead: the point against the same place on the other side (the other wheel of its axle at the
 *    same record or records, blended alike), so the strip continues flat across. The slope is kept within
 *    ±0.6 (about 31 degrees);
 *  - `crossOuter`: per entry of `cross`, its two outer ends [left, right], worked out the same way from the
 *    cross line's own two points (the fallback: one end against the other);
 *  - `crossShape` (drive round 125): per entry of `cross`, the ground across the car between its two ends, a
 *    polyline of CROSS_POINTS (9) points from the left end to the right end (both ends the cross line's own points),
 *    on crossCurve: x and z evenly, y the cubic through the two ends' heights with the slope sideways at each end
 *    that `crossOuter` uses there (same wheels, records and blend), as dy/dx with x to the left (at the left end the
 *    slope outwards, at the right end minus it), each held within the chord's dy/dx ± CROSS_BEND (0.15). An end
 *    without a usable normal takes the chord's slope (so with none at either end the points lie on the straight
 *    cross line), and so do both when the two ends are closer than 0.1 m sideways. The middle point is at the mean
 *    of the two ends' heights plus (xLeft − xRight) / 8 × (dy/dx right − dy/dx left): a crown lifts it, a dish
 *    lowers it.
 * Without the column, or with `beside` 0 (the default): no `outer`, no `crossOuter` and no `crossShape` in the
 * result, which is then exactly what it was before the option.
 */
export function ground(cols, i, { behind = 4, ahead = 4, crossEvery = 0.5, states = null, beside = 0 } = {}) {
  const n = cols.n, N = beside > 0 ? cols.tyreContactNormal : null;
  if (!n) {
    const none = { lines: [[], []], cross: [], kinds: states ? [new Uint8Array(0), new Uint8Array(0)] : null,
      records: [new Float64Array(0), new Float64Array(0)], wheels: [new Uint8Array(0), new Uint8Array(0)] };
    return N ? { ...none, outer: [[], []], crossOuter: [], crossShape: [] } : none;
  }
  i = Math.max(0, Math.min(n - 1, i));
  const f = levelFrame(cols, i), P = cols.tyreContactPoint;
  const { wheel, front, rear } = paths(cols);
  // the record (with a fraction towards the next) where the rising array A reaches s, within the run
  const recordAt = (A, s) => {
    const r = lastAtMost(A, s, 0, n - 1);
    if (r < 0) return 0;
    if (r >= n - 1) return n - 1;
    return r + (s - A[r]) / (A[r + 1] - A[r]);
  };
  // wheel w's contact point at record x (with a fraction), in the level frame of record i
  const point = (x, w) => {
    const r = Math.floor(x), u = x - r, q = r * 12 + w * 3, d = [0, 0, 0];
    for (let k = 0; k < 3; k++) d[k] = (u ? P[q + k] + (P[q + 12 + k] - P[q + k]) * u : P[q + k]) - f.origin[k];
    return [d[0] * f.left[0] + d[2] * f.left[2], d[1], d[0] * f.forward[0] + d[2] * f.forward[2]];
  };
  // the state of wheel w at record x (with a fraction): that of the record the point is in
  const state = (x, w) => (states ? states[w][Math.floor(x)] : 0);
  const meanAt = (M, x) => { const r = Math.floor(x), u = x - r; return u ? M[r] + (M[r + 1] - M[r]) * u : M[r]; };

  // the ground beside the tracks (with `beside` and the normals only)
  const nA = new Float64Array(3), nB = new Float64Array(3);
  // wheel w's normal at record x (with a fraction), smoothed over its path, into out: false when none is usable
  const normalAt = (x, w, out) => {
    const S = wheel[w], s = meanAt(S, x), r0 = Math.floor(x);
    // records further apart than that: as far as the next record (then the two around x are blended linearly)
    const reach = r0 + 1 < n ? Math.max(BESIDE_SMOOTH_M, S[r0 + 1] - S[r0]) : BESIDE_SMOOTH_M;
    let sx = 0, sy = 0, sz = 0;
    for (let dir = -1; dir <= 1; dir += 2) {
      for (let k = 0, r = dir < 0 ? r0 : r0 + 1; k < BESIDE_SMOOTH_RECORDS && r >= 0 && r < n; k++, r += dir) {
        const wt = 1 - Math.abs(S[r] - s) / reach;
        if (wt <= 0) break;
        const q = r * 12 + w * 3, l = Math.hypot(N[q], N[q + 1], N[q + 2]);
        if (!(Number.isFinite(l) && l >= 0.5 && N[q + 1] / l >= 0.2)) continue;
        sx += wt * N[q] / l; sy += wt * N[q + 1] / l; sz += wt * N[q + 2] / l;
      }
    }
    if (!(sy > 0)) return false;
    out[0] = sx; out[1] = sy; out[2] = sz; // its length does not matter to the slope
    return true;
  };
  const limit = v => Math.max(-BESIDE_SLOPE, Math.min(BESIDE_SLOPE, v));
  // the slope outwards (sign 1: to the left, -1: to the right) from wheel wa's normal at xa, weight 1 - u, and
  // wheel wb's at xb, weight u (u 0: wa's alone); null when they cannot be used
  const normalSlope = (sign, xa, wa, xb, wb, u) => {
    if (!normalAt(xa, wa, nA)) return null;
    if (u > 0 && !normalAt(xb, wb, nB)) return null;
    const la = Math.hypot(nA[0], nA[1], nA[2]), lb = u > 0 ? Math.hypot(nB[0], nB[1], nB[2]) : 1;
    const nx = (1 - u) * nA[0] / la + (u > 0 ? u * nB[0] / lb : 0), ny = (1 - u) * nA[1] / la + (u > 0 ? u * nB[1] / lb : 0);
    const nz = (1 - u) * nA[2] / la + (u > 0 ? u * nB[2] / lb : 0);
    return limit(-sign * (nx * f.left[0] + nz * f.left[2]) / ny);
  };
  // the fallback: the slope outwards from p (level frame) of the ground across the car, p against q on the other side
  const acrossSlope = (sign, p, q) => {
    const dx = p[0] - q[0];
    return Math.abs(dx) < BESIDE_ACROSS_M ? 0 : limit(sign * (p[1] - q[1]) / dx);
  };
  const outerPoint = (sign, p, slope) => [p[0] + sign * beside, p[1] + beside * slope, p[2]];

  // backwards: the level displacement of the frame's origin from record i - 5 to i + 5 (within the run)
  // points against forward by more than 1 cm; a standing car's noise never counts
  const a = Math.max(0, i - TRAVEL_SPAN) * 12, b = Math.min(n - 1, i + TRAVEL_SPAN) * 12;
  let along = 0;
  for (let w = 0; w < 4; w++) along += ((P[b + w * 3] - P[a + w * 3]) * f.forward[0] + (P[b + w * 3 + 2] - P[a + w * 3 + 2]) * f.forward[2]) / 4;
  const back = along < -TRAVEL_M;

  const steps = m => Math.floor(m / POINT_M + 1e-9); // whole 5 cm steps in m metres
  const sides = [[0, 2], [1, 3]].map(([fw, rw], side) => {
    const lead = back ? rw : fw, trail = back ? fw : rw, SA = wheel[trail], SB = wheel[lead], sign = side ? -1 : 1;
    const q = i * 12, L = Math.hypot(P[q + lead * 3] - P[q + trail * 3], P[q + lead * 3 + 2] - P[q + trail * 3 + 2]);
    // P(u), the state of the point (the trailing wheel's at A(u) for u < 0.5, else the leading one's at B(u)),
    // and the two records it is blended from
    const blendAt = u => {
      const xa = recordAt(SA, SA[i] + u * L), xb = recordAt(SB, SB[i] - (1 - u) * L);
      const A = point(xa, trail), B = point(xb, lead);
      return [[0, 1, 2].map(k => (1 - u) * A[k] + u * B[k]), u < 0.5 ? state(xa, trail) : state(xb, lead), xa, xb];
    };
    // the ground beside P(u), outwards: the two wheels' normals blended, else across to the other side's blend
    const besideBlend = (p, u, xa, xb) => {
      let slope = normalSlope(sign, xa, trail, xb, lead, u);
      if (slope === null) {
        const A = point(xa, trail ^ 1), B = point(xb, lead ^ 1);
        slope = acrossSlope(sign, p, [(1 - u) * A[0] + u * B[0], (1 - u) * A[1] + u * B[1]]);
      }
      return outerPoint(sign, p, slope);
    };
    // the ground beside wheel w's own track at record x, outwards: its normal, else across to the other wheel of its axle
    const besideOwn = (p, x, w) => {
      let slope = normalSlope(sign, x, w, x, w, 0);
      if (slope === null) slope = acrossSlope(sign, p, point(x, w ^ 1));
      return outerPoint(sign, p, slope);
    };
    const far = Math.min(behind, SA[i] - SA[0]), end = Math.min(ahead, SB[n - 1] - SB[i]); // what the run has
    const line = [], kind = [], record = [], whose = [], outer = N ? [] : null;
    // a point, its state, and the record (with a fraction) and the wheel that state is read at
    const add = (p, k, x, w) => { line.push(p); kind.push(k); record.push(x); whose.push(w); };
    const on = (w, x) => { // wheel w's own track, at record x
      const p = point(x, w);
      add(p, state(x, w), x, w);
      if (outer) outer.push(besideOwn(p, x, w));
    };
    const between = u => {
      const [p, k, xa, xb] = blendAt(u);
      if (u < 0.5) add(p, k, xa, trail);
      else add(p, k, xb, lead);
      if (outer) outer.push(besideBlend(p, u, xa, xb));
    };
    if (n === 1) {
      on(trail, 0);
      on(lead, 0);
    } else {
      if (far > steps(far) * POINT_M + 1e-6) on(trail, recordAt(SA, SA[i] - far));
      for (let k = steps(far); k > 0; k--) on(trail, recordAt(SA, SA[i] - k * POINT_M));
      on(trail, i);
      for (let k = 1; k * POINT_M < L - 1e-6; k++) between(k * POINT_M / L);
      on(lead, i);
      for (let k = 1; k <= steps(end); k++) on(lead, recordAt(SB, SB[i] + k * POINT_M));
      if (end > steps(end) * POINT_M + 1e-6) on(lead, recordAt(SB, SB[i] + end));
    }
    return { lead, trail, sign, L, far, end, blendAt, line, kind, record, whose, outer };
  });

  // the ground across the car between a cross line's ends [left, right], from the slopes outwards its two ends' normals
  // give (null: none usable): CROSS_POINTS points on crossCurve, each end's dy/dx held within the chord's ± CROSS_BEND
  const bend = ([a, b], own) => {
    const dx = a[0] - b[0];
    if (Math.abs(dx) < BESIDE_ACROSS_M) return Array.from({ length: CROSS_POINTS }, (_, j) => (j === 0 ? a : j === CROSS_POINTS - 1 ? b : lerp3(a, b, j / (CROSS_POINTS - 1))));
    const chord = (a[1] - b[1]) / dx;
    const held = m => (m === null ? chord : Math.max(chord - CROSS_BEND, Math.min(chord + CROSS_BEND, m)));
    const mA = held(own[0]), mB = held(own[1] === null ? null : -own[1]);
    return Array.from({ length: CROSS_POINTS }, (_, j) => (j === 0 ? a : j === CROSS_POINTS - 1 ? b : crossCurve(a, b, mA, mB, j / (CROSS_POINTS - 1))));
  };

  // cross lines only where both lines are
  const cross = [], crossOuter = N ? [] : null, crossShape = N ? [] : null;
  if (crossEvery > 0) {
    const leadMean = back ? rear : front, trailMean = back ? front : rear;
    const Lm = (sides[0].L + sides[1].L) / 2;
    const ends = Math.min(...sides.map(s => recordAt(wheel[s.lead], wheel[s.lead][i] + s.end)));
    const starts = Math.max(...sides.map(s => recordAt(wheel[s.trail], wheel[s.trail][i] - s.far)));
    const hi = meanAt(leadMean, ends), lo = leadMean[i] - Lm - (trailMean[i] - meanAt(trailMean, starts));
    for (let k = Math.ceil(lo / crossEvery - 1e-9), last = Math.floor(hi / crossEvery + 1e-9); k <= last; k++) {
      const d = k * crossEvery, delta = leadMean[i] - d; // how far behind the leading pair now
      // per side: the end, and the wheels and records its normal comes from [point, xa, wa, xb, wb, u]
      let at;
      if (delta <= 0) {
        const x = recordAt(leadMean, d);
        at = sides.map(s => [point(x, s.lead), x, s.lead, x, s.lead, 0]);
      } else if (delta < Lm) {
        const u = 1 - delta / Lm;
        at = sides.map(s => { const [p, , xa, xb] = s.blendAt(u); return [p, xa, s.trail, xb, s.lead, u]; });
      } else {
        const x = recordAt(trailMean, trailMean[i] - (delta - Lm));
        at = sides.map(s => [point(x, s.trail), x, s.trail, x, s.trail, 0]);
      }
      cross.push([at[0][0], at[1][0]]);
      if (crossOuter) {
        // each end's slope outwards from its normals (null: none usable), shared by crossOuter and crossShape
        const own = sides.map((s, side) => { const [, xa, wa, xb, wb, u] = at[side]; return normalSlope(s.sign, xa, wa, xb, wb, u); });
        crossOuter.push(sides.map((s, side) => {
          const p = at[side][0];
          return outerPoint(s.sign, p, own[side] ?? acrossSlope(s.sign, p, at[1 - side][0]));
        }));
        crossShape.push(bend(cross.at(-1), own));
      }
    }
  }
  const out = { lines: sides.map(s => s.line), cross, kinds: states ? sides.map(s => Uint8Array.from(s.kind)) : null,
    records: sides.map(s => Float64Array.from(s.record)), wheels: sides.map(s => Uint8Array.from(s.whose)) };
  if (N) { out.outer = sides.map(s => s.outer); out.crossOuter = crossOuter; out.crossShape = crossShape; }
  return out;
}

/**
 * The ground across the car between a cross line's two ends: a cubic Hermite curve. a (left) and b (right) are
 * [x, y, z] in the level frame (x to the left), mA and mB the ground's dy/dx at each (x to the left: at the left end
 * its slope outwards, at the right end minus its slope outwards), t from 0 at a to 1 at b -> [x, y, z]. x and z go
 * evenly from a to b; y passes through both ends' heights with those slopes. t 0 gives a and t 1 gives b exactly; with
 * both slopes the chord's the curve is the straight line. The middle (t 0.5) is at the mean of the two heights plus
 * (xa − xb) / 8 × (mB − mA): a crown (the ground falling away outwards both sides, mA < 0 < mB) lifts it, a dish lowers
 * it. Pure: ends and slopes in, a point out.
 */
export function crossCurve(a, b, mA, mB, t) {
  const t2 = t * t, t3 = t2 * t, dx = b[0] - a[0];
  const h00 = 2 * t3 - 3 * t2 + 1, h01 = 3 * t2 - 2 * t3, h10 = t3 - 2 * t2 + t, h11 = t3 - t2;
  return [(1 - t) * a[0] + t * b[0], h00 * a[1] + h01 * b[1] + dx * (h10 * mA + h11 * mB), (1 - t) * a[2] + t * b[2]];
}

const STATE_OF = { air: 1, bump: 2, end: 3, hit: 4 }; // wheelStates: each kind of mark's value
const STATE_RANK = [0, 2, 1, 3, 4]; // wheelStates: per value, which wins where several cover a record (the higher)

/** Per record and wheel, what the timeline's marks say: -> [4 Uint8Array(n)], 0 nothing, 1 in the air,
 *  2 on the bump stop, 3 the bump stop fully pressed in (`end`), 4 a hit on the body (`hit`, wheel -1: all four wheels). Where several
 *  cover a record, 4 over 3 over 1 over 2. Drive round 154: only the marks whose kind is in `kinds` count. A mark covers
 *  the records from its first (time `from`) up to, not including, the record at its `to`, as marks() counts its run; a
 *  mark with `to` equal to `from` (a run of the run's last record alone) covers that record. */
export function wheelStates(cols, marks, kinds = ['air', 'bump', 'end', 'hit']) {
  const n = cols.n, T = cols.t, out = [0, 1, 2, 3].map(() => new Uint8Array(n));
  for (const m of marks) {
    if (!kinds.includes(m.kind)) continue;
    const rows = m.wheel < 0 ? out : [out[m.wheel]], v = STATE_OF[m.kind];
    let lo = 0, hi = n;
    while (lo < hi) { const k = (lo + hi) >> 1; if (T[k] < m.from) lo = k + 1; else hi = k; }
    for (let r = lo; r < n && (T[r] < m.to || (r === lo && m.to === m.from)); r++) {
      for (const s of rows) if (STATE_RANK[v] > STATE_RANK[s[r]]) s[r] = v;
    }
  }
  return out;
}

// ------------------------------------------------------------------ the direction of travel

/** Where the car is really going at record i (frame: levelFrame(cols, i)): the level displacement
 *  of the frame's origin (the mean of the four contact points) from record i - 5 to i + 5, within
 *  the run. -> { dir: [x, 0, z] (unit, level frame: x to the car's left, z forward), angle } | null.
 *  angle: the slide angle in degrees, 0 to 90, between the direction of travel and the car's long
 *  axis (moving backwards, against the tail). null under 5 km/h, a displacement under 1 cm, or a contact point at exactly 0, 0, 0 at either end or (the frame's) at
 *  record i. `wheels`: whose contact
 *  points' middle (0 to 3, fl fr rl rr), all four unless given (the run analysis' countersteer takes the rear two).
 *  `holeS`: null too when two of the records it looks over are more than this apart; the run analysis
 *  gives TRAVEL_HOLE_S, the page none, as a run recorded at a low rate (one record every 0.06 s, test/fixtures'
 *  replay-run.bin) would otherwise show no direction at all. */
const ALL_WHEELS = [0, 1, 2, 3];
export const TRAVEL_HOLE_S = 0.05; // the run analysis' hole: a step from one record to the next longer than this (s)
export function travel(cols, i, frame, wheels = ALL_WHEELS, holeS = Infinity) {
  const n = cols.n, P = cols.tyreContactPoint, T = cols.t;
  if (!(cols.speedKmh[i] >= TRAVEL_KMH)) return null;
  const ia = Math.max(0, i - TRAVEL_SPAN), ib = Math.min(n - 1, i + TRAVEL_SPAN);
  if (holeS < Infinity) for (let j = ia; j < ib; j++) if (T[j + 1] - T[j] > holeS + 1e-9) return null;
  for (const w of wheels) if (contactAtZero(P, ia, w) || contactAtZero(P, ib, w)) return null;
  for (let w = 0; w < 4; w++) if (contactAtZero(P, i, w)) return null;
  const a = ia * 12, b = ib * 12;
  let dx = 0, dz = 0;
  for (const w of wheels) { dx += (P[b + w * 3] - P[a + w * 3]) / wheels.length; dz += (P[b + w * 3 + 2] - P[a + w * 3 + 2]) / wheels.length; }
  if (Math.hypot(dx, dz) < TRAVEL_M) return null;
  const x = dx * frame.left[0] + dz * frame.left[2], z = dx * frame.forward[0] + dz * frame.forward[2], l = Math.hypot(x, z);
  return { dir: [x / l, 0, z / l], angle: Math.atan2(Math.abs(x), Math.abs(z)) * 180 / Math.PI };
}

// ------------------------------------------------------------------ the map

/** The middle of a record's four tyre contact points in the world, x and z (m): where the car is, from above. The one
 *  place of the map's line (mapLine) and of the analysis (js/analysis/place.js). P: tyreContactPoint (n * 12). */
export function contactMiddle(P, i) {
  let x = 0, z = 0;
  for (let w = 0; w < 4; w++) { x += P[i * 12 + w * 3] / 4; z += P[i * 12 + w * 3 + 2] / 4; }
  return { x, z };
}

const MAP_STEP_M = 1; // the map's line keeps one point per this much of the front pair's path (m)
const MAP_LINES = new WeakMap(); // cols -> mapLine

/** The line the car drove, for the map: the world position (the mean of the four contact points,
 *  x and z) at one record per metre of the front pair's path, the first and the last record always
 *  included. -> { x: Float32Array, z: Float32Array, record: Int32Array (rising) }. Worked out once per cols. */
export function mapLine(cols) {
  let m = MAP_LINES.get(cols);
  if (m) return m;
  const n = cols.n, P = cols.tyreContactPoint, { front } = paths(cols);
  const kept = [];
  for (let i = 0, next = 0; i < n; i++) {
    if (front[i] >= next || i === n - 1) {
      kept.push(i);
      next = (Math.floor(front[i] / MAP_STEP_M) + 1) * MAP_STEP_M;
    }
  }
  m = { x: new Float32Array(kept.length), z: new Float32Array(kept.length), record: Int32Array.from(kept) };
  kept.forEach((r, k) => { const c = contactMiddle(P, r); m.x[k] = c.x; m.z[k] = c.z; });
  MAP_LINES.set(cols, m);
  return m;
}

const MAP_KINDS = new WeakMap(); // cols -> mapKinds
const KIND_G = 0.1; // the longitudinal g (smoothed over a piece) from which the map's line is coloured

/** The map's colour at record i: -1 slowing down, 1 speeding up, 0 between, from the longitudinal g of
 *  the ggPoints piece the record falls in. (pts: ggPoints(cols)) */
function kindAt(cols, pts, i) {
  const p = Math.max(0, Math.min(pts.long.length - 1, Math.floor((cols.t[i] - cols.t[0]) / pts.step + 1e-9)));
  const g = pts.long[p];
  return g <= -KIND_G + 1e-6 ? -1 : g >= KIND_G - 1e-6 ? 1 : 0;
}

/** Where a slide's block goes on a timeline of `width` px showing the times from … to (s): the slide runs
 *  from its first record's time t0 to its last one's t1. { x, w } in px: x from the left edge (negative or
 *  beyond the width when the slide reaches past the span, the canvas clips it), w at least `minWidth`
 *  (a narrower block is widened around its middle). null when the slide lies wholly outside the span. */
export function slideBlock(t0, t1, from, to, width, minWidth = 3) {
  if (t1 < from || t0 > to) return null;
  const span = (to - from) || 1, a = (t0 - from) / span * width, b = (t1 - from) / span * width;
  const w = Math.max(minWidth, b - a);
  return { x: (a + b) / 2 - w / 2, w };
}

/** One value per point of mapLine(cols): -1 where the car slows down (the smoothed longitudinal g is
 *  at most -0.1), 1 where it speeds up (at least 0.1), else 0. -> Int8Array. Worked out once per cols. */
export function mapKinds(cols) {
  let k = MAP_KINDS.get(cols);
  if (k) return k;
  const rec = mapLine(cols).record, pts = ggPoints(cols);
  k = new Int8Array(rec.length);
  if (pts.long.length) for (let j = 0; j < rec.length; j++) k[j] = kindAt(cols, pts, rec[j]);
  MAP_KINDS.set(cols, k);
  return k;
}

// Small pixel turns (a trackpad) count four times (drive round 118: twice as fast as before), so 25 px or more is
// already a full notch. A full mouse notch (100 px) is still exactly one step, because one event never turns more
// than one notch.
const MAP_PIXEL_BOOST = 4;
/** The place shown in the middle of the map's box, in metres in the car's frame (x right, y forward; the car is
 *  0, 0), after a drag of dx, dy pixels (right and down positive) that started at `pan`: the picture follows the
 *  pointer. Each value stays within -radius and radius. A pan that is null or not finite counts as 0, 0; a scale
 *  that is not a positive finite number, or a dx or dy that is not finite, leaves the pan as it is; a radius
 *  that is not a positive finite number gives 0, 0. -> a new { x, y }. */
export function mapPan(pan, dx, dy, scale, radius) {
  if (!(radius > 0) || !Number.isFinite(radius)) return { x: 0, y: 0 };
  const from = pan && Number.isFinite(pan.x) && Number.isFinite(pan.y) ? pan : { x: 0, y: 0 };
  const move = scale > 0 && Number.isFinite(scale) && Number.isFinite(dx) && Number.isFinite(dy);
  const keep = v => Math.max(-radius, Math.min(radius, v)) + 0;
  return { x: keep(move ? from.x - dx / scale : from.x), y: keep(move ? from.y + dy / scale : from.y) };
}

export const MAP_MIN_RADIUS_M = 5; // the map zooms in to this radius at most (m; drive round 118, 25 m before)
/** The map's radius after a wheel event: zoomed by 1.25 for a full notch (deltaY 100 pixels, 3 lines, or
 *  1 page, towards the reader: out; away: in), by a part of that for a smaller turn (a trackpad sends
 *  many small ones), never by more than one notch an event. deltaMode: 0 pixels, 1 lines, 2 pages (any
 *  other counts as 0). Unchanged for deltaY 0 or not a number; kept within MAP_MIN_RADIUS_M (5 m) and
 *  `most` (a run's mapReach; a `most` that is not a finite number, or is under 400, counts as 400). A
 *  radius that is not a finite positive number counts as 80. */
export function mapZoom(radius, deltaY, deltaMode = 0, most = 400) {
  const r = Number.isFinite(radius) && radius > 0 ? radius : 80;
  const turn = Number.isFinite(deltaY) ? Math.max(-1, Math.min(1, deltaMode === 1 ? deltaY / 3 : deltaMode === 2 ? deltaY : deltaY / 100 * MAP_PIXEL_BOOST)) : 0;
  const top = typeof most === 'number' && Number.isFinite(most) && most >= 400 ? most : 400;
  return Math.max(MAP_MIN_RADIUS_M, Math.min(top, r * 1.25 ** turn));
}

const MAP_REACHES = new WeakMap(); // cols -> mapReach
const MAP_FLOOR_M = 400; // the map's radius can always grow to this much
const MAP_BOX_SLACK_M = 10; // mapAround: more than a point's distance to the next, so a segment out of the box is kept
const MAP_THIN_PX = 150; // the map's box, in pixels, when mapAround is not told

/** The largest radius the map zooms out to for this run, in metres: the diagonal of the bounding box of
 *  mapLine(cols) (an upper bound of the largest distance between two points of it, at most 1.41 times too
 *  large), times 1.05, up to the next 10 m, never under 400. With the car anywhere on the line and the map
 *  not moved, a radius of this shows every point of the run inside the box. Worked out once per cols. */
export function mapReach(cols) {
  let r = MAP_REACHES.get(cols);
  if (r !== undefined) return r;
  const m = mapLine(cols);
  let diag = 0;
  if (m.x.length) {
    let x0 = m.x[0], x1 = x0, z0 = m.z[0], z1 = z0; // a plain loop: a spread of every point overflows the stack on a long line
    for (let k = 1; k < m.x.length; k++) {
      const x = m.x[k], z = m.z[k];
      if (x < x0) x0 = x; else if (x > x1) x1 = x;
      if (z < z0) z0 = z; else if (z > z1) z1 = z;
    }
    diag = Math.hypot(x1 - x0, z1 - z0);
  }
  r = Math.max(MAP_FLOOR_M, Math.ceil(diag * 1.05 / 10 - 1e-9) * 10);
  MAP_REACHES.set(cols, r);
  return r;
}

/** The map's line around record i, in the car's frame of that record (frame: levelFrame(cols, i)):
 *  [x, y] with x metres to the car's right and y metres forward. The points of mapLine within
 *  reach x radius metres of the front pair's path before record i (`behind`, ending with the car's
 *  own point [0, 0]) and after it (`ahead`, starting with it), and farther out as far as the line comes into
 *  the box again: the part reaches out to the farthest point still within 2 x radius + 10 m of the car in
 *  both directions (the box, moved by up to a radius), with the one point after it. So no part of the line
 *  that can be inside the box is missing, however the line winds; at a radius of half of mapReach(cols), the
 *  whole line is handed over. `behindKinds` and `aheadKinds`: the
 *  mapKinds value of each of those points (the car's own point: that of record i). `behindSlides` and
 *  `aheadSlides`: the mapSlides value of each of those points (the car's own point: the value of the slide record i lies within, else 0). `behindRecords` and
 *  `aheadRecords`: the record each point belongs to (the car's own point: record i).
 *  Thinned: where a pixel of the box (`box` pixels wide, 150 at first) is 2 m of the map or more, a point
 *  is kept only when it is a pixel's path after the one kept before it, except that the car's own point,
 *  the last point of each part and every point next to a change of the colour value or the slide value
 *  stay, so the colours and the slides are exactly where they were. */
export function mapAround(cols, i, frame, { radius = 80, reach = 3, box = MAP_THIN_PX } = {}) {
  const m = mapLine(cols), { front } = paths(cols), R = m.record;
  const far = reach * radius, pixelM = 2 * radius / box, bound = 2 * radius + MAP_BOX_SLACK_M;
  const at = k => {
    const dx = m.x[k] - frame.origin[0], dz = m.z[k] - frame.origin[2];
    return [-(dx * frame.left[0] + dz * frame.left[2]), dx * frame.forward[0] + dz * frame.forward[2]];
  };
  const k = lastAtMost(R, i, 0, R.length - 1); // the last point at or before record i
  const kinds = mapKinds(cols), own = ggPoints(cols).long.length ? kindAt(cols, ggPoints(cols), i) : 0;
  const sl = mapSlides(cols), ownSlide = slideShare(slides(cols), i);
  // one part, walking out from the car: [{ j (the point of mapLine, -1 the car's), pos (path), kind, slide }], thinned
  const walk = (from, dir) => {
    const all = [{ j: -1, pos: front[i], kind: own, slide: ownSlide }];
    let end = from; // the last point of the part
    while (end >= 0 && end < R.length && Math.abs(front[R[end]] - front[i]) <= far) end += dir;
    end -= dir;
    for (let j = dir > 0 ? R.length - 1 : 0; dir > 0 ? j > end : j < end; j -= dir) { // beyond the path window: as far as a point is in the box
      const [x, y] = at(j);
      if (Math.abs(x) <= bound && Math.abs(y) <= bound) { end = Math.max(0, Math.min(R.length - 1, j + dir)); break; }
    }
    for (let j = from; dir > 0 ? j <= end : j >= end; j += dir) all.push({ j, pos: front[R[j]], kind: kinds[j], slide: sl[j] });
    if (pixelM < 2 * MAP_STEP_M) return all;
    const differs = (a, b) => a.kind !== b.kind || a.slide !== b.slide;
    const out = [];
    let last = all[0].pos;
    all.forEach((p, q) => {
      const edge = q === 0 || q === all.length - 1, change = (q > 0 && differs(p, all[q - 1])) || (q + 1 < all.length && differs(p, all[q + 1]));
      if (edge || change || Math.abs(p.pos - last) >= pixelM) { out.push(p); last = p.pos; }
    });
    return out;
  };
  const part = (from, dir) => {
    const w = walk(from, dir);
    return { pts: w.map(p => (p.j < 0 ? [0, 0] : at(p.j))), kinds: w.map(p => p.kind), slides: w.map(p => p.slide), records: w.map(p => (p.j < 0 ? i : R[p.j])) };
  };
  const b = part(R[k] === i ? k - 1 : k, -1), a = part(k + 1, 1);
  return { behind: b.pts.reverse(), ahead: a.pts, behindKinds: b.kinds.reverse(), aheadKinds: a.kinds, behindSlides: b.slides.reverse(), aheadSlides: a.slides,
    behindRecords: b.records.reverse(), aheadRecords: a.records };
}

/** The place on the map's line nearest to (x, y), in the map's metres (mapAround's result `map`), when it
 *  is at most `reach` metres away. The line is the segments between neighbouring points of `behind` and
 *  of `ahead`, so the place may lie between two points. -> { x, y, time } with the run's time there
 *  (cols.t of the segment's two records, by how far along the segment the place is), or null: the line
 *  farther away, no segment, or a value that is not finite. Of two places equally near, the one nearer
 *  in time to the car's own point. */
export function mapPick(cols, map, x, y, reach) {
  if (![x, y, reach].every(Number.isFinite) || reach < 0) return null;
  const own = map.behindRecords.at(-1), tOwn = cols.t[own];
  let best = null;
  for (const [pts, recs] of [[map.behind, map.behindRecords], [map.ahead, map.aheadRecords]]) {
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], dx = pts[k][0] - ax, dy = pts[k][1] - ay, len2 = dx * dx + dy * dy;
      if (!(len2 > 0)) continue;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
      const px = ax + f * dx, py = ay + f * dy, d = Math.hypot(x - px, y - py);
      if (d > reach) continue;
      const t0 = cols.t[recs[k - 1]], time = t0 + f * (cols.t[recs[k]] - t0), away = Math.abs(time - tOwn);
      if (!best || d < best.d - 1e-9 || (d <= best.d + 1e-9 && away < best.away)) best = { x: px, y: py, time, d, away };
    }
  }
  return best && { x: best.x, y: best.y, time: best.time };
}

export const TRACK_SNAP_PX = 10; // trackPick: a click or the pointer this close to a track on the 3D view snaps to it (css px)

/** Drive round 157: the place on the two tracks of the 3D view nearest to (x, y), when it is at most `reach` px away.
 *  lines: [left, right], each the track's points on the screen, [x, y] in css px, null for a point the view cannot draw
 *  (a segment with a null end does not count); records and wheels: [left, right], point for point with lines, as ground()
 *  gives them. The place is the nearest point of any segment between neighbouring points, so it may lie between two
 *  points. -> { side, x, y, record }: on a segment whose two ends come from the same wheel, the two records blended by how
 *  far along the segment the place is; on one whose ends come from different wheels (between the axles), the record of
 *  the nearer end. Of two places equally near, the one on the left line (side 0), then the one of the earlier point. null:
 *  no segment within reach, or x, y or reach not finite, or reach below 0. */
export function trackPick(lines, records, wheels, x, y, reach = TRACK_SNAP_PX) {
  if (![x, y, reach].every(Number.isFinite) || reach < 0) return null;
  let best = null;
  for (let side = 0; side < 2; side++) {
    const pts = lines[side] ?? [], recs = records[side], whs = wheels[side];
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      if (!a || !b) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
      const f = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
      const px = a[0] + f * dx, py = a[1] + f * dy, d = Math.hypot(x - px, y - py);
      if (d > reach || (best && d >= best.d - 1e-9)) continue;
      const record = whs[k - 1] === whs[k] ? recs[k - 1] + f * (recs[k] - recs[k - 1]) : f <= 0.5 ? recs[k - 1] : recs[k];
      best = { side, x: px, y: py, record, d };
    }
  }
  return best && { side: best.side, x: best.x, y: best.y, record: best.record };
}

/** Drive round 157: the run's time at a record with a fraction: cols.t of the two records around it, blended; held inside
 *  the run (below 0 the first time, above n - 1 the last). */
export function recordTime(cols, record) {
  const T = cols.t, n = cols.n;
  if (!(record > 0)) return T[0];
  if (record >= n - 1) return T[n - 1];
  const r = Math.floor(record), u = record - r;
  return u ? T[r] + (T[r + 1] - T[r]) * u : T[r];
}

// ------------------------------------------------------------------ g values

const G_WINDOW_S = 0.05; // gAt: records this close in time to record i, each way
const GG_STEP_S = 0.05; // ggPoints: one point per this much of the run's time
const GG_PIECES = new WeakMap(); // cols -> ggPoints

/** The g the car feels at record i: the mean of accG over the records within 0.05 s of its time
 *  (about 33 of them; fewer at the run's ends), found by walking out from i. accG holds three
 *  values per record: k = 0 lateral (positive: the path bends to the left), k = 1 vertical (not
 *  used), k = 2 longitudinal (positive: accelerating). -> { long, lat } in g; lat positive = left. */
export function gAt(cols, i) {
  const T = cols.t, A = cols.accG, n = cols.n, t = T[i], eps = 1e-9;
  let a = i, b = i;
  while (a > 0 && t - T[a - 1] <= G_WINDOW_S + eps) a--;
  while (b < n - 1 && T[b + 1] - t <= G_WINDOW_S + eps) b++;
  let long = 0, lat = 0;
  for (let j = a; j <= b; j++) { lat += A[j * 3]; long += A[j * 3 + 2]; }
  const m = b - a + 1;
  return { long: long / m, lat: lat / m };
}

/** The run cut into pieces of 0.05 s of its time, one point per piece: the mean of accG over the
 *  piece's records (a piece with none repeats the one before). Worked out once per cols. The map's colours read it
 *  (the whole run); the G chart reads ggStagePoints. -> { step, lat: Float32Array, long: Float32Array } */
export function ggPoints(cols) {
  let g = GG_PIECES.get(cols);
  if (g) return g;
  const [lat, long] = piecesIn(cols, 0, cols.n - 1, 2, (i, out) => { out[0] = cols.accG[i * 3]; out[1] = cols.accG[i * 3 + 2]; });
  GG_PIECES.set(cols, g = { step: GG_STEP_S, lat, long });
  return g;
}

/** ggPoints for the G chart: the same pieces, of the stage's records only (stageRecords): a piece with records before the
 *  start or after the finish has the mean of its records in the stage, and a piece with none in it is NaN (no point).
 *  The whole run without a stage clock that runs. Worked out once per cols. -> { step, lat, long } */
export function ggStagePoints(cols) {
  let g = GG_STAGE_PIECES.get(cols);
  if (g) return g;
  const { from, to } = stageRecords(cols);
  const [lat, long] = piecesIn(cols, from, to, 2, (i, out) => { out[0] = cols.accG[i * 3]; out[1] = cols.accG[i * 3 + 2]; });
  GG_STAGE_PIECES.set(cols, g = { step: GG_STEP_S, lat, long });
  return g;
}
const GG_STAGE_PIECES = new WeakMap(); // cols -> ggStagePoints

/** The records the page's charts count: the stage's (stageSpan), else the whole run. -> { from, to } (both included) */
export function stageRecords(cols) {
  const span = stageSpan(cols);
  return span ? { from: span.from, to: span.to } : { from: 0, to: cols.n - 1 };
}

/** The run's pieces of GG_STEP_S of its time (from its first record's time, as ggSpan and ggPieceStarts count them), each
 *  the mean of `k` values per record (`value(i, out)` writes record i's into out) over the piece's records from … to (both
 *  included). A piece between those records' pieces with none of them repeats the one before (a hole in the recording);
 *  a piece outside them is NaN. -> k Float32Arrays, one value per piece */
function piecesIn(cols, from, to, k, value) {
  const n = cols.n, T = cols.t;
  const count = n ? Math.max(1, Math.ceil((T[n - 1] - T[0]) / GG_STEP_S - 1e-9)) : 0;
  const out = Array.from({ length: k }, () => new Float32Array(count)), seen = new Uint32Array(count);
  const sums = Array.from({ length: k }, () => new Float64Array(count)), v = new Float64Array(k);
  const pieceOf = i => Math.min(count - 1, Math.floor((T[i] - T[0]) / GG_STEP_S + 1e-9));
  for (let i = Math.max(0, from); i <= to && i < n; i++) {
    const p = pieceOf(i);
    value(i, v);
    for (let q = 0; q < k; q++) sums[q][p] += v[q];
    seen[p]++;
  }
  const first = from <= to && n ? pieceOf(Math.max(0, from)) : count, last = from <= to && n ? pieceOf(Math.min(n - 1, to)) : -1;
  for (let p = 0; p < count; p++) {
    for (let q = 0; q < k; q++) {
      out[q][p] = p < first || p > last ? Number.NaN : seen[p] ? sums[q][p] / seen[p] : p > first ? out[q][p - 1] : 0;
    }
  }
  return out;
}

/** The pieces of ggPoints to mark as shown when the time went from tFrom to tTo (either order):
 *  all between them when they are at most `most` seconds apart (playing, a step), only the piece at
 *  tTo when further apart (a seek). t0: the run's first time, step: the piece length, n: the
 *  number of pieces. -> [first, last], within 0 … n - 1. */
export function ggSpan(tFrom, tTo, t0, step, n, most = 0.25) {
  const at = t => Math.max(0, Math.min(n - 1, Math.floor((t - t0) / step + 1e-9)));
  const to = at(tTo);
  if (Math.abs(tTo - tFrom) > most + 1e-9) return [to, to];
  const from = at(tFrom);
  return [Math.min(from, to), Math.max(from, to)];
}

/** The chart's edge in g, on both axes: the distance from the middle that 99% of the run's
 *  points are within (so a few single peaks are ignored), rounded up to the next 0.5, from 1 to 4.
 *  A point that is not a number is left out; none left: 1. */
export function ggScale(points) {
  const d = [];
  for (let k = 0; k < points.lat.length; k++) {
    const r = Math.hypot(points.lat[k], points.long[k]);
    if (Number.isFinite(r)) d.push(r);
  }
  if (!d.length) return 1;
  d.sort((a, b) => a - b);
  const top = d[Math.max(0, Math.min(d.length - 1, Math.ceil(0.99 * d.length) - 1))];
  return Math.min(4, Math.max(1, Math.ceil(top / 0.5 - 1e-9) * 0.5));
}

// Drive round 147: the G chart's scale set by hand with the mouse wheel: its edge from 0.5 to 4 g, in steps of 0.5 g
export const GG_SCALE_MIN = 0.5;
export const GG_SCALE_MAX = 4;
export const GG_SCALE_STEP = 0.5;

/** Drive round 147: a wheel event over the G chart counted in whole notches. One notch is deltaY 100 pixels, 3 lines or
 *  1 page (deltaMode 0, 1, 2; any other counts as 0), read as mapZoom reads them (pixels with the map's boost, so a
 *  trackpad feels the same on both); one event counts as one notch at most. `rest`: the part of a notch left from the
 *  events before (a trackpad sends many small ones; not a finite number: none). -> { steps, rest }: steps -1, 0 or 1,
 *  positive for a turn towards the reader (deltaY above 0: the edge larger, the chart shows more g, as the map zooms
 *  out), and the part of a notch left after them. A deltaY that is 0 or not a finite number: no step, the rest kept. */
export function ggWheel(rest, deltaY, deltaMode = 0) {
  const r = Number.isFinite(rest) ? rest : 0;
  if (!Number.isFinite(deltaY) || deltaY === 0) return { steps: 0, rest: r };
  const turn = Math.max(-1, Math.min(1, deltaMode === 1 ? deltaY / 3 : deltaMode === 2 ? deltaY : deltaY / 100 * MAP_PIXEL_BOOST));
  const sum = r + turn, steps = sum >= 1 - 1e-9 ? 1 : sum <= -1 + 1e-9 ? -1 : 0;
  const left = sum - steps;
  return { steps, rest: Math.abs(left) < 1e-9 ? 0 : left };
}

/** Drive round 147: the G chart's edge after `steps` notches of the wheel from `edge`: edge + steps x 0.5 g, put on the
 *  0.5 g grid, kept within 0.5 and 4. An edge that is not a finite positive number counts as 1, steps that are not a
 *  finite number as 0. */
export function ggHandScale(edge, steps) {
  const e = Number.isFinite(edge) && edge > 0 ? edge : 1, s = Number.isFinite(steps) ? steps : 0;
  const v = Math.round((e + s * GG_SCALE_STEP) / GG_SCALE_STEP) * GG_SCALE_STEP;
  return Math.max(GG_SCALE_MIN, Math.min(GG_SCALE_MAX, v));
}

/** A point of the chart kept within the edge: unchanged inside it, on the edge in the same direction
 *  beyond it, [0, 0] for values that are not numbers. -> [lat, long] */
export function ggClamp(lat, long, edge) {
  if (!Number.isFinite(lat) || !Number.isFinite(long)) return [0, 0];
  const d = Math.hypot(lat, long);
  return d > edge ? [lat * edge / d, long * edge / d] : [lat, long];
}

/** Round 101: the inverse of the page's ggXY: the g values of the place (x, y) on a G chart of W x H px with the edge
 *  `edge`, for the tooltip. The middle is 0 g, a place on the left a left turn (lat above 0), a place up speeding up
 *  (long above 0). Only inside the chart's square (min(W, H) wide, about the middle), else null; between the edge's ring
 *  and the square's corners the values go on past the edge (ggXY holds such a value on the ring). -> { lat, long } */
export function ggPlace(x, y, W, H, edge) {
  const half = Math.min(W, H) / 2;
  if (!(half > 0) || !(edge > 0) || !(Math.abs(x - W / 2) <= half) || !(Math.abs(y - H / 2) <= half)) return null;
  const k = half / edge;
  return { lat: (W / 2 - x) / k, long: (H / 2 - y) / k };
}

// ------------------------------------------------------------------ round 99: the suspension chart

const GG_STARTS = new WeakMap(); // cols -> ggPieceStarts
const TRAVEL_GAP_S = RECORD_GAP_S; // travelTimes: a record further than this from the next counts nothing (a gap in the recording)

/** Round 99: the records of each of ggPoints' pieces (0.05 s of the run's time, by the same rule): piece p holds the
 *  records starts[p] … starts[p + 1] - 1 (none when the two are equal), and the last entry is the run's record count.
 *  Worked out once per cols. -> { step, starts: Uint32Array, one more than the pieces } */
export function ggPieceStarts(cols) {
  let s = GG_STARTS.get(cols);
  if (s) return s;
  const n = cols.n, T = cols.t;
  const count = n ? Math.max(1, Math.ceil((T[n - 1] - T[0]) / GG_STEP_S - 1e-9)) : 0;
  const starts = new Uint32Array(count + 1);
  for (let i = 0; i < n; i++) starts[Math.min(count - 1, Math.floor((T[i] - T[0]) / GG_STEP_S + 1e-9)) + 1]++;
  for (let p = 0; p < count; p++) starts[p + 1] += starts[p];
  GG_STARTS.set(cols, s = { step: GG_STEP_S, starts });
  return s;
}

/**
 * Round 100: where the weight dot of the graphical panel stands at each of ggPoints' pieces (ggPieceStarts' records): the
 * front share and the left share by the dot's own rule (frontShareAround, leftShareAround over `windowS` seconds, from the
 * recorded loads of the stage's records only) at the middle of the piece's records in the stage (stageRecords), of an even
 * number the earlier of the two in the middle. A share that is null (the car in the air), or a piece without a record in the stage, is NaN. Nothing is kept: the page keeps it once per run.
 * -> { step, front: Float64Array, left: Float64Array }, one value per piece
 */
export function weightPoints(cols, windowS) {
  const { step, starts } = ggPieceStarts(cols), count = starts.length - 1, { from, to } = stageRecords(cols);
  const front = new Float64Array(count).fill(Number.NaN), left = new Float64Array(count).fill(Number.NaN);
  // the window takes in the stage's records only: views of them, made once so the shares are worked out once per call
  // (the whole run, the page's own columns, where the stage is all of it)
  const whole = from === 0 && to === cols.n - 1;
  const T = whole ? cols.t : cols.t.subarray(from, to + 1), L = whole ? cols.wheelLoad : cols.wheelLoad.subarray(from * 4, (to + 1) * 4);
  for (let p = 0; p < count; p++) {
    const a = Math.max(starts[p], from), b = Math.min(starts[p + 1] - 1, to);
    if (b < a) continue;
    const mid = ((a + b) >> 1) - from;
    front[p] = frontShareAround(T, L, mid, windowS) ?? Number.NaN;
    left[p] = leftShareAround(T, L, mid, windowS) ?? Number.NaN;
  }
  return { step, front, left };
}

/**
 * Round 99: the suspension chart's count: per wheel (WHEELS' order, as buildReplay's `travel`, 4 values a record, m), the
 * time spent in each of `rows` equal rows of its bar, from ends[k].lo (row 0) to ends[k].hi (row rows - 1); a travel
 * beyond an end in that end's row. The records from … to (both included) count, each by the time to the next record,
 * t[i + 1] - t[i]: the run's last record counts nothing, and neither does one more than 0.1 s before the next (a gap
 * in the recording) or after it (a step back), one with the car slower than TRAVEL_KMH (standing), or a travel that is
 * not a number. Added to `out` (4 Float64Arrays of `rows` s), made when not given, so the part played is counted piece
 * by piece into the same arrays. Only the stage's records count (stageRecords: from its start to the record before its
 * finish, the finish's own time to the next record lying past it); the whole run without a stage clock that runs. -> out
 */
export function travelTimes(cols, travel, ends, rows, from = 0, to = cols.n - 1, out = Array.from({ length: 4 }, () => new Float64Array(rows))) {
  const T = cols.t, V = cols.speedKmh, stage = stageRecords(cols), last = Math.min(to, cols.n - 2, stage.to - 1);
  for (let i = Math.max(0, from, stage.from); i <= last; i++) {
    const dt = T[i + 1] - T[i];
    if (!(dt > 0) || dt > TRAVEL_GAP_S + 1e-9 || !(V[i] >= TRAVEL_KMH)) continue;
    for (let k = 0; k < 4; k++) {
      const v = travel[i * 4 + k];
      if (!Number.isFinite(v)) continue;
      const { lo, hi } = ends[k];
      out[k][Math.max(0, Math.min(rows - 1, Math.floor((v - lo) / (hi - lo) * rows)))] += dt;
    }
  }
  return out;
}

/** Round 99: the time one dot stands for in a layer, the same in its four bars: the layer's busiest row (times:
 *  travelTimes', the four wheels; the whole run's or the part played's) over `most`, the dots that fit across a bar,
 *  so that row just fills its bar. 0 when no row has any time. */
export function travelDotUnit(times, most) {
  let top = 0;
  for (const rows of times) for (const v of rows) if (v > top) top = v;
  return top / most;
}

/** Round 99: a row's dots: its time over the unit, rounded, but at least one for any time above 0 (so one short hit on
 *  a stop shows), and never more than `most`. No time, or no unit: none. */
export function travelDots(time, unit, most) {
  if (!(time > 0) || !(unit > 0)) return 0;
  return Math.min(most, Math.max(1, Math.round(time / unit)));
}

/** Round 99: where a row's c dots stand across its bar, in dots from the bar's middle line: piled outward from it,
 *  alternating sides (on the line first for an odd count, half a dot right of it for an even one), so the pile is
 *  symmetric. -> c offsets, nearest first */
export function pileOffsets(c) {
  const odd = c % 2 === 1;
  return Array.from({ length: c }, (_, j) => {
    if (odd) return j ? (j % 2 ? 1 : -1) * Math.ceil(j / 2) : 0;
    return (j % 2 ? -1 : 1) * (Math.floor(j / 2) + 0.5);
  });
}

// ------------------------------------------------------------------ the sideways chart

const SLIDE_PIECES = new WeakMap(); // cols -> slidePoints
const SLIDE_SCORES = new WeakMap(); // cols -> sidewaysScore
const SLIDE_HOLE_S = RECORD_GAP_S; // sidewaysScore's distance: a gap in the recording longer than this is left out
const SLIDE_COUNT_DEG = 5; // sidewaysScore and slides: only a slide angle over this counts (degrees)
const SLIDE_COUNT_MARGIN_DEG = 0.001; // isSlid: float rounding of the recorded positions is about 0.0001 degrees

/** Is the car sliding at this moment: the angle between its direction of travel and its long axis,
 *  atan2(|side|, |ahead|), is more than 5 degrees (by a margin, so that exactly 5 is reliably not).
 *  The one rule of sidewaysScore and slides. Values that are not numbers: false. */
export function isSlid(side, ahead) {
  return Math.atan2(Math.abs(side), Math.abs(ahead)) * 180 / Math.PI > SLIDE_COUNT_DEG + SLIDE_COUNT_MARGIN_DEG;
}
const SLIDE_MIN_M = 100; // sidewaysScore: a run shorter than this has no score

/** The speed at record i split along the direction the car really goes (see travel), in km/h:
 *  side positive when the car goes to its left, ahead negative when it goes backwards. Where there
 *  is no direction of travel (under 5 km/h) both are 0, and so is a value that is not a number.
 *  -> { side, ahead } */
export function slideAt(cols, i) {
  const move = travel(cols, i, levelFrame(cols, i)), speed = cols.speedKmh[i];
  if (!move || !Number.isFinite(speed)) return { side: 0, ahead: 0 };
  const side = speed * move.dir[0], ahead = speed * move.dir[2];
  return { side: Number.isFinite(side) ? side : 0, ahead: Number.isFinite(ahead) ? ahead : 0 };
}

/** The run cut into the same pieces as ggPoints (0.05 s of its time), one point per piece: the
 *  mean of slideAt over the piece's records of the stage (stageRecords: a piece with records before the start or after
 *  the finish counts those in the stage, a piece with none in it is NaN; between, a piece with no record repeats the one
 *  before). The whole run without a stage clock that runs. Worked out once per cols.
 *  -> { step, side: Float32Array, ahead: Float32Array } */
export function slidePoints(cols) {
  let s = SLIDE_PIECES.get(cols);
  if (s) return s;
  const { from, to } = stageRecords(cols);
  const [side, ahead] = piecesIn(cols, from, to, 2, (i, out) => { const v = slideAt(cols, i); out[0] = v.side; out[1] = v.ahead; });
  SLIDE_PIECES.set(cols, s = { step: GG_STEP_S, side, ahead });
  return s;
}

/** The sideways chart's rings: every 10 km/h up to an edge of 50, every 20 above it. */
export function slideRing(edge) {
  return edge <= 50 ? 10 : 20;
}

/** The sideways chart's edge in km/h of sideways speed: the largest |side| of the points, rounded
 *  up to the next ring (see slideRing), at least 20. A point that is not a number is left out.
 *  aspect: the fan's height divided by the half width the picture offers ((cy - 8) / (W / 2 - 2) in
 *  the page's slideXY). With an aspect above 0 the edge is also at least the largest |ux| x aspect over
 *  the points going forwards (ahead 0 or more), ux = side / hypot(side, ahead) x |side| being the
 *  moment's sideways part on the chart: then no such moment reaches a side border. The rounding to a
 *  ring applies to the larger of the two. A point going backwards stays out of it (the chart pins it
 *  on its base line). */
export function slideScale(points, aspect = 0) {
  let top = 0;
  const wide = aspect > 0; // false for 0, a negative value and one that is not a number
  for (let k = 0; k < points.side.length; k++) {
    const s = points.side[k], r = Math.abs(s);
    if (Number.isFinite(r) && r > top) top = r;
    const f = points.ahead[k];
    if (!wide || !(f >= 0)) continue;
    const h = Math.hypot(s, f), across = h > 0 ? r / h * r * aspect : 0;
    if (Number.isFinite(across) && across > top) top = across; // a side that is not a number gives none
  }
  const step = slideRing(top);
  return Math.max(20, Math.ceil(top / step - 1e-9) * step);
}

/** Round 101: the inverse of the page's slideXY: what the place (x, y) on a sideways chart of W x H px with the edge
 *  `edge` stands for, for the tooltip. The car is at (W / 2, H - 14); angle: the place's angle from the car's middle line
 *  in degrees, below 0 on the left (a slide in a left turn), above 0 on the right; speed: the sideways speed its
 *  distance from the car stands for, in km/h. Under the base line (behind the car) or beyond the edge's ring: null.
 *  -> { angle, speed } */
export function slidePlace(x, y, W, H, edge) {
  const cx = W / 2, cy = H - 14, k = (cy - 8) / edge, dx = x - cx, dy = cy - y;
  if (!(k > 0) || !(dy >= 0)) return null;
  const speed = Math.hypot(dx, dy) / k;
  if (!(speed <= edge)) return null;
  return { angle: Math.atan2(dx, dy) * 180 / Math.PI, speed };
}

/** The distance the car drove up to each record, in metres (Float64Array(n), 0 at the first record): over the records
 *  after the first, with dt from 0 to 0.1 s (a larger one is a hole in the recording, a negative one is out too) and a
 *  speed that is a number, the sum of speed / 3.6 * dt. Nothing is counted across a hole. The one distance of runLengthM
 *  and of the analysis (js/analysis/along.js distanceOf). Nothing is kept between calls. */
export function runDistances(cols) {
  const out = new Float64Array(cols.n);
  let distance = 0;
  for (let i = 1; i < cols.n; i++) {
    const dt = cols.t[i] - cols.t[i - 1], speed = cols.speedKmh[i];
    if (dt >= 0 && dt <= SLIDE_HOLE_S && Number.isFinite(speed)) distance += speed / 3.6 * dt;
    out[i] = distance;
  }
  return out;
}

/** The distance the car drove, in metres: runDistances' last value (0 for an empty run). The one distance of
 *  sidewaysScore and of the length the player shows. */
export function runLengthM(cols) {
  return cols.n > 0 ? runDistances(cols)[cols.n - 1] : 0;
}

/**
 * Task 48: the latest time at or before `time` at which the car was `metres` along its path before the place it is at
 * `time`: distances = runDistances(cols), linear between two records (as runDistances counts a step), and flat across a
 * hole (a step over SLIDE_HOLE_S, or a negative one). At most MARK_LEAD_MAX_S before `time` (a car that stood or crept),
 * never before the first record, and never back across a hole: then the first record after it. -> s
 */
export function timeBefore(cols, distances, time, metres) {
  const T = cols.t, D = distances, n = cols.n;
  if (!(metres > 0) || !(n > 0)) return time;
  const step = i => T[i] - T[i - 1] >= 0 && T[i] - T[i - 1] <= SLIDE_HOLE_S; // the step to record i is counted
  let j = 0; // the last record at or before `time`
  for (let lo = 0, hi = n - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (T[m] <= time) { j = m; lo = m + 1; } else hi = m - 1; }
  if (!(T[0] <= time)) return time;
  const least = time - MARK_LEAD_MAX_S;
  let t1 = time, d1 = j + 1 < n && step(j + 1) ? D[j] + (D[j + 1] - D[j]) * (time - T[j]) / (T[j + 1] - T[j]) : D[j];
  const want = d1 - metres;
  for (let i = j; ; i--) {
    // the piece from record i to (t1, d1), on which the distance rises linearly
    if (D[i] <= want) return Math.max(least, T[i] + (want - D[i]) / (d1 - D[i]) * (t1 - T[i]));
    if (T[i] <= least) return least;
    if (i === 0) return T[0];
    if (!step(i)) return Math.max(least, T[i]); // a hole: the first record after it
    t1 = T[i]; d1 = D[i];
  }
}

/** A length in metres as the player shows it: kilometres, one decimal, then km ('12.4 km').
 *  A value that is not a finite number gives '' (no length is shown). */
export function distanceText(metres) {
  return typeof metres === 'number' && Number.isFinite(metres) ? `${(metres / 1000).toFixed(1)} km` : '';
}

/** One number for the stage: the sum of the scores of every slide of the stage (see allSlides and slides: all
 *  of them, also those the list leaves out; a slide that ends with the car stopped scores 0), so a bigger angle, a higher speed and a longer slide score
 *  more, and a slide whose angle goes up and down more than once scores less. A moment over 5 degrees
 *  that is not part of a slide (a run under 0.3 s) adds nothing. `total` is that sum, `score` the total
 *  rounded. `distance`: over the records after the first, with dt from 0 to 0.1 s (a larger one is a
 *  hole in the recording, a negative one is out too) and a speed that is a number, the sum of speed /
 *  3.6 * dt, over the stage's records. null when under 100 m of the stage were driven. Worked out once per cols. -> { score, total, distance (m) } | null */
export function sidewaysScore(cols) {
  if (SLIDE_SCORES.has(cols)) return SLIDE_SCORES.get(cols);
  const distance = runLengthM(slideStage(cols).part);
  let r = null;
  if (distance >= SLIDE_MIN_M) {
    let total = 0;
    for (const s of allSlides(cols)) total += s.score;
    r = { score: Math.round(total), total, distance };
  }
  SLIDE_SCORES.set(cols, r);
  return r;
}

const SLIDE_ALL = new WeakMap(); // cols -> every slide of the run, in run order
const SLIDE_LISTS = new WeakMap(); // cols -> the slides scoring at least SLIDE_MIN_SCORE, best first
const MAP_SLIDES = new WeakMap(); // cols -> mapSlides
const SLIDE_MIN_PIECES = 6; // slides: at least this many neighbouring pieces (0.3 s)
const SLIDE_MIN_SCORE = 1; // slides: a slide scoring under this many points is left out of the list (sidewaysScore still counts it)
const SLIDE_STOP_S = 1; // allSlides: seconds of the run's time after a slide's last record in which a speed under TRAVEL_KMH (the car standing) makes the slide failed
const SLIDE_WEIGHT_DEG = 10; // slides: a piece at this angle counts its sideways metres once, at twice it twice (degrees)

/** Does the car stand at the end of the slide: some record from `to` (included) to SLIDE_STOP_S (1 s) of the
 *  run's time after it has a speed under TRAVEL_KMH (5 km/h). Only records that exist count (a hole or the
 *  end of the recording shows no stop), and a speed that is not a number shows none. */
function standsAfter(cols, to) {
  const T = cols.t, end = T[to] + SLIDE_STOP_S;
  for (let j = to; j < cols.n && T[j] <= end; j++) if (cols.speedKmh[j] < TRAVEL_KMH) return true;
  return false;
}

/** Every slide of the stage, in run order: [{ from, to, score, peak, smooth, failed }] (see slides), from and to
 *  counted in the run's records. Only the stage's records count (stageSpan, as the analysis takes them; the whole run
 *  without a stage clock that rises): a slide that goes on over the finish counts up to the finish, one that began
 *  before the start counts from the start, and the car standing after the finish does not make a slide failed.
 *  A failed slide (failed: true, see standsAfter: the car stands within 1 s of its end) has score 0, the rest of
 *  its entry stays. Worked out once per cols; slides and sidewaysScore both read it, and so does the analysis
 *  (js/analysis/groups/motion.js, each record's slide score). The array is shared: do not change it. */
export function allSlides(cols) {
  let all = SLIDE_ALL.get(cols);
  if (all) return all;
  const { part, from: at } = slideStage(cols);
  all = at ? slidesIn(part).map(s => ({ ...s, from: s.from + at, to: s.to + at })) : slidesIn(part);
  SLIDE_ALL.set(cols, all);
  return all;
}

/** The records the slides count: the stage's (stageSpan), as columns of their own (stagePart; the run's own columns when
 *  the stage is all of them, or the run has no stage clock that rises), and the index of their first record in the
 *  run. Worked out once per cols. -> { part, from } */
function slideStage(cols) {
  let st = SLIDE_STAGES.get(cols);
  if (st) return st;
  const span = stageSpan(cols);
  st = !span || (span.from === 0 && span.to === cols.n - 1) ? { part: cols, from: 0 } : { part: stagePart(cols, span.from, span.to), from: span.from };
  SLIDE_STAGES.set(cols, st);
  return st;
}
const SLIDE_STAGES = new WeakMap(); // cols -> slideStage

/** allSlides on the records of `cols` alone, from and to counted in them. */
function slidesIn(cols) {
  const all = [];
  const sp = slidePoints(cols), count = sp.side.length, T = cols.t;
  const first = new Int32Array(count).fill(-1), last = new Int32Array(count).fill(-1);
  for (let i = 0; i < cols.n; i++) {
    const p = Math.min(count - 1, Math.floor((T[i] - T[0]) / GG_STEP_S + 1e-9));
    if (first[p] < 0) first[p] = i;
    last[p] = i;
  }
  const angle = p => Math.atan2(Math.abs(sp.side[p]), Math.abs(sp.ahead[p])) * 180 / Math.PI;
  for (let a = 0; a < count;) {
    if (!isSlid(sp.side[a], sp.ahead[a])) { a++; continue; }
    let b = a, raw = 0, peak = 0, moved = 0, from = -1, to = -1;
    for (; b < count && isSlid(sp.side[b], sp.ahead[b]); b++) {
      const deg = angle(b);
      if (first[b] >= 0) raw += Math.abs(sp.side[b]) / 3.6 * sp.step * deg / SLIDE_WEIGHT_DEG; // a piece with no record (a hole) adds no score
      peak = Math.max(peak, deg);
      if (b > a) moved += Math.abs(deg - angle(b - 1));
      if (first[b] >= 0) { if (from < 0) from = first[b]; to = last[b]; }
    }
    if (b - a >= SLIDE_MIN_PIECES && from >= 0) {
      const needed = 2 * (peak - SLIDE_COUNT_DEG), smooth = moved > needed ? needed / moved : 1;
      const failed = standsAfter(cols, to);
      all.push({ from, to, score: failed ? 0 : raw * smooth, peak, smooth, failed });
    }
    a = b;
  }
  return all;
}

/** The parts of the stage where the car slid the most, best first, at most `most`:
 *  [{ from, to, score, peak, smooth, failed }]. A slide is a run of neighbouring pieces of slidePoints whose slide angle
 *  atan2(|side|, |ahead|) is over 5 degrees (SLIDE_COUNT_DEG), at least 6 pieces (0.3 s) long. from: the first record
 *  of its first piece, to: the last record of its last piece (a record belongs to the piece slidePoints
 *  puts it in; a run whose pieces hold no record is no slide). peak: its largest angle in degrees.
 *  smooth: how smooth the slide is, above 0 to 1: the angle has to go from 5 degrees up to the peak and
 *  back, 2 x (peak - 5) degrees; if the sum of the angle's changes from piece to piece is larger than
 *  that, smooth is that need divided by the sum, else 1 (one rise and one fall, or a constant angle).
 *  score: the sum over its pieces of |side| / 3.6 * step * angle / 10 (the sideways metres, counted once
 *  at 10 degrees and twice at 20), times smooth. Equal scores: the earlier one first. Only slides with
 *  failed: the car stands at its end (some record from `to` to 1 s of the run's time after it, SLIDE_STOP_S, has a
 *  speed under 5 km/h, TRAVEL_KMH): a failed slide scores 0, so it is not listed (and adds nothing to sidewaysScore).
 *  Only slides with at least 1 point (SLIDE_MIN_SCORE) are listed, however small their share of the best one's score,
 *  so a run without real slides lists none. Worked out once per cols. */
export function slides(cols, most = 7) {
  let best = SLIDE_LISTS.get(cols);
  if (!best) {
    best = allSlides(cols).slice().sort((x, y) => y.score - x.score || x.from - y.from);
    best = best.filter(s => s.score >= SLIDE_MIN_SCORE);
    SLIDE_LISTS.set(cols, best);
  }
  return best.slice(0, most).map(s => ({ ...s }));
}

/** One value per point of mapLine(cols): 0 outside the slides(cols); inside one, that slide's score divided
 *  by the best slide's score (1 for the best). -> Float32Array. Worked out once per cols. */
export function mapSlides(cols) {
  let k = MAP_SLIDES.get(cols);
  if (k) return k;
  const rec = mapLine(cols).record, list = slides(cols);
  k = new Float32Array(rec.length);
  for (let j = 0; j < rec.length; j++) k[j] = slideShare(list, rec[j]);
  MAP_SLIDES.set(cols, k);
  return k;
}

/** The share of the best score held by the slide of the list that record i lies within (from … to), else 0. */
function slideShare(list, i) {
  const s = list.find(s => i >= s.from && i <= s.to);
  return s ? s.score / list[0].score : 0;
}

// ------------------------------------------------------------------ playing

/** The gear as shown: the game counts 0 reverse, 1 neutral, 2 first gear, 3 second, and so on. */
export function gearText(gear) {
  return gear === 0 ? 'R' : gear === 1 ? 'N' : String(gear - 1);
}

/** What Space (shift false) or Shift+Space (shift true) does, with the direction set now (dir: 1
 *  forward, -1 backwards). -> { playing, dir } as they are to be after the key: Shift turns the
 *  direction around and plays; Space pauses while playing, else plays in the direction set. */
export function playKey(playing, shift, dir) {
  return shift ? { playing: true, dir: -dir } : { playing: !playing, dir };
}

/**
 * Drive round 141 part A: whether the box of warnings about the setup shows. `now`: the kinds of the warnings there are now
 * (a stop warning's kind is its axle and stop, `front bump`; a value that is not legal, its parameter id; never the text, so a
 * changed percentage is the same kind); `closed`: the kinds the player closed. -> { show, closed }: the box shows when
 * a kind that was not closed is among `now`, and then nothing counts as closed any more; else it stays hidden, and only the
 * closed kinds still among `now` stay closed (one that went away is forgotten, so it shows again when it comes back).
 */
export function warningBox(now, closed) {
  if (now.some(k => !closed.includes(k))) return { show: true, closed: [] };
  return { show: false, closed: closed.filter(k => now.includes(k)) };
}

// the column of the two charts (.replayboxes, app.css) stands CHARTS_BOTTOM above the view stage's bottom, its boxes
// CHARTS_GAP apart; it ends at least CHARTS_STAGE_MARGIN under the stage's top
export const CHARTS_BOTTOM = 10, CHARTS_GAP = 8, CHARTS_STAGE_MARGIN = 10;

/**
 * Drive round 141 part B: which of the G chart and the sideways chart are big. `stageH`: the view stage's height (px);
 * `need`: { gg, slide }, the height each box has big (px, as measured: its bars and lines and the big canvas the style
 * sheet gives at this width); `open`: { gg, slide }, which boxes are open (not collapsed to their tabs); `big`: { gg, slide },
 * which are wanted big (their kept sizes, or what a button just asked); `just`: 'gg' or 'slide', the one just made big or
 * opened, else null. -> { gg, slide }: as wanted, except that with both open and both wanted big, they are both big only
 * when the column with both big fits in the stage (from CHARTS_BOTTOM above its bottom, ending CHARTS_STAGE_MARGIN under
 * its top); else only one: the one just made big or opened, and the G chart when none was (the sideways chart goes small).
 */
export function chartSizes({ stageH, need, open, big, just }) {
  const both = open.gg && open.slide && big.gg && big.slide;
  if (!both || need.gg + CHARTS_GAP + need.slide + CHARTS_BOTTOM + CHARTS_STAGE_MARGIN <= stageH) return { gg: big.gg, slide: big.slide };
  return just === 'slide' ? { gg: false, slide: true } : { gg: true, slide: false };
}

export const MAP_SMALL_PX = 150, MAP_BIG_PX = 300;

/**
 * Drive round 141 part C: the side (px) of the map's box when it is big: 300, or the room when that is less (`room`: from the
 * map's top to the stage's bottom, less what stands under it in its column at its small size and the margin kept below),
 * and at most the stage's width (`stageW`) less 180 px as the big charts; never under 150. A whole number.
 */
export function mapBigSide({ room, stageW }) {
  return Math.max(MAP_SMALL_PX, Math.min(MAP_BIG_PX, Math.floor(room), stageW - 180));
}

/** Drive round 148 part E: the room kept between the panel of values (the readout) and the map pushed under it (px). */
export const MAP_PUSH_GAP = 8;

/**
 * Drive round 148 part E: how far (px) the map's box goes down from its own place, so that it does not lie under the panel of values.
 * `readout`: the readout's box, { right, bottom }, or null while it is not shown; `map`: the map's box at its own place and size,
 * { left, top }, or null; all in the window's px. They overlap when the readout's right edge is right of the map's left edge less
 * `gap` and the map's top is above the readout's bottom: then the map starts `gap` under the readout's bottom. -> 0 (its own place),
 * or the px down, whole, rounded up.
 */
export function mapPush({ readout, map, gap = MAP_PUSH_GAP }) {
  if (!readout || !map) return 0;
  if (!(readout.right > map.left - gap && map.top < readout.bottom)) return 0;
  return Math.ceil(readout.bottom + gap - map.top);
}

/**
 * Drive round 142 part A, round 148 part A: the least width the view's panel can be dragged to with its side handles (px): 804, so the
 * stage (the panel less its border, 1 px on each side) stays over 800 px wide, out of its narrow layout (app.css
 * `@container (max-width:800px)` on .viewstage, where its boxes would lie over one another).
 */
export const VIEW_MIN_WIDTH = 804;
/** Drive round 148 part A: the room kept between the panel's right edge and the right edge of the window's visible width (px). */
export const VIEW_WINDOW_MARGIN = 12;

/**
 * Drive round 148 part A: the two edges of the view's panel after a drag of one of its side handles (round 142's dragViewWidth, which
 * kept the panel centred, is gone). All in the window's px: `left`, `right`: the panel's edges where the press began; `dx`: the pointer's
 * sideways travel since (right positive; not a finite number, or left out: none); `side`: 'left' or 'right', the handle dragged (left
 * out: no handle, the edges only held, as when the column or the window changed); `column`: the column's { left, right } edges, the
 * panel's place with nothing dragged; `limit`: how far right the right edge may go (12 px before the window's visible right edge; the
 * column's right edge is always allowed); `least`: the least width. First the edges are held to what is possible now: the left edge
 * never left of the column's, the right edge never right of the limit, at least `least` apart (the right edge out first, then the left
 * one back). Then the handle moves its own edge by exactly the travel, and stops at the limit, at the column's left edge or at the
 * least width; the other edge stays. -> { left, right }; or null, the default: both edges back on the column's (within half a px),
 * or nothing can be dragged (viewHandlesShown).
 */
export function dragViewEdges({ left, right, dx, side, column, limit, least = VIEW_MIN_WIDTH }) {
  const far = Math.max(limit, column.right);
  if (!(far - column.left > least)) return null;
  let l = Math.max(column.left, left), r = Math.min(far, right);
  if (r - l < least) r = Math.min(far, l + least);
  if (r - l < least) l = Math.max(column.left, r - least);
  const travel = Number.isFinite(dx) ? dx : 0;
  if (side === 'right') r = Math.min(far, Math.max(l + least, r + travel));
  else if (side === 'left') l = Math.max(column.left, Math.min(r - least, l + travel));
  if (Math.abs(l - column.left) < 0.5) l = column.left;
  if (Math.abs(r - column.right) < 0.5) r = column.right;
  return l === column.left && r === column.right ? null : { left: l, right: r };
}

/**
 * Drive round 155 part A: what is kept of a drag's edges (dragViewEdges' result, in the window's px, or null), so the panel follows
 * the window's width. The left edge keeps its distance from the column's left edge. A right edge dragged out past the column's right
 * edge keeps its distance from the window's limit (`gap`, 0 at the limit), not from the column, which moves when the window is wider;
 * a right edge at or inside the column's right edge keeps its distance from the column's right edge (`gap` null). -> { left, right,
 * gap }: `left`, `right` the distances from the column's edges of the same side (right positive), or null for null.
 */
export function keepViewEdges(edges, column, limit) {
  if (!edges) return null;
  const far = Math.max(limit, column.right);
  return { left: edges.left - column.left, right: edges.right - column.right,
    gap: edges.right > column.right + 0.5 ? Math.max(0, far - edges.right) : null };
}

/** Drive round 155 part A: the edges keepViewEdges kept, for the column and the limit now -> { left, right } in the window's px.
 *  A right edge kept by its gap sits `gap` before the limit, never left of the column's right edge. */
export function keptViewEdges(kept, column, limit) {
  return { left: column.left + kept.left,
    right: kept.gap == null ? column.right + kept.right : Math.max(column.right, Math.max(limit, column.right) - kept.gap) };
}

/** Drive round 148 part A: whether the side handles are offered: the widest the panel can be, from the column's left edge to the
 *  window's limit (or the column's right edge, if that is further), is more than the least width. Arguments as dragViewEdges'. */
export function viewHandlesShown({ column, limit, least = VIEW_MIN_WIDTH }) {
  return Math.max(limit, column.right) - column.left > least;
}

// drive round 142 part B: the pinned measurements' box ends PIN_MARGIN above the window's visible bottom or the columns' end,
// and has at least PIN_LEAST of room (px)
export const PIN_MARGIN = 12, PIN_LEAST = 120;

/**
 * Drive round 142 part B: the room (px) the pinned measurements' box has down the page. `top`: the box's top where it sticks;
 * `bottom`: the window's visible bottom; `end`: the columns' bottom (the bottom of .setmain), all in the same window
 * coordinates; `margin`: the room kept under the box; `least`: the least room. -> down to `margin` above the window's bottom
 * while the columns go on under it, or above the columns' end where they end inside the window; never under `least`; whole px,
 * rounded down.
 */
export function pinRoom({ top, bottom, end, margin = PIN_MARGIN, least = PIN_LEAST }) {
  return Math.max(least, Math.floor(Math.min(bottom, end) - top - margin));
}

/** The most a double-click's two presses on the 3D view may be apart for it to count (ms): quicker than the browser's own 500. */
export const DOUBLE_CLICK_MS = 300;

/** Whether the latest two presses make a double-click that counts. `downs`: the times (ms) of the latest presses, oldest
 *  first. True with at least two, and the last at most maxMs after the one before it. */
export function fastDoubleClick(downs, maxMs = DOUBLE_CLICK_MS) {
  if (downs.length < 2) return false;
  const gap = downs[downs.length - 1] - downs[downs.length - 2];
  return gap >= 0 && gap <= maxMs;
}

/** How long before a double-click a click's noted state is still one to put back (ms). */
export const CLICK_UNDO_MS = 600;

/** The state to put back after a double-click on the 3D view. `clicks`: the states noted before the latest clicks, oldest
 *  first, each { at (ms), playing, dir, time }. -> the oldest of them within windowMs before now (`at <= now` and
 *  `now - at <= windowMs`), or null when there is none. */
export function clickUndo(clicks, now, windowMs = CLICK_UNDO_MS) {
  return clicks.find(c => c.at <= now && now - c.at <= windowMs) ?? null;
}

/** Whether a key pressed with this target goes into a field the player types or picks in: an INPUT that
 *  takes text or numbers (not a checkbox, radio or button), a TEXTAREA, a SELECT, or anything content-editable.
 *  Facts: tag (upper case), type (of an INPUT), editable. The replay's keys and the 3D view's keys both ask it. */
export function typingIn({ tag, type, editable }) {
  if (editable || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(type);
}

/** Whether the replay takes a key (Space, Left, Right) pressed with this target. Facts: tag (upper
 *  case), type (of an INPUT), editable (content-editable), inPlayer (inside the player's controls),
 *  inDialog (inside an open dialog), byKeyboard (the focus was last moved with Tab, not with a pointer),
 *  ctrl, alt, meta, skip (the key is an arrow with Ctrl and without Shift: the 1 s skip). Yes, unless a
 *  browser shortcut (Ctrl is one, except for the skip), a dialog, a field one types or picks in, or a
 *  control outside the player that the keyboard focused (a reader who tabbed there keeps Space). */
export function keyForReplay({ tag, type, editable, inPlayer, inDialog, byKeyboard, ctrl, alt, meta, skip }) {
  if ((ctrl && !skip) || alt || meta || inDialog || typingIn({ tag, type, editable })) return false;
  if (!inPlayer && byKeyboard && tag !== 'BODY' && tag !== 'HTML') return false;
  return true;
}

/** The time after `seconds` of playing at `speed`, forward (dir 1) or backwards (dir -1), kept within
 *  [start, end]. -> { time, playing }; playing is false on arriving at end going forward, or at start going backwards. */
export function playStep(time, seconds, dir, speed, start, end) {
  const t = Math.max(start, Math.min(end, time + seconds * speed * dir));
  return { time: t, playing: dir > 0 ? t < end : t > start };
}

// ------------------------------------------------------------------ the wheels' angles

const WHEEL_TURNS = new WeakMap(); // cols -> wheelTurns

/** How far each wheel has turned since the first record, per record and wheel (the field's order: front
 *  left, front right, rear left, rear right), in rad within 0 to 2 pi. Each step adds the mean of the two
 *  records' speeds times the time between them, summed in a double so the error does not grow over a long
 *  run; a speed that is not a number counts as 0; a negative speed turns the wheel back.
 *  -> Float32Array(4 n). Worked out once per cols. */
export function wheelTurns(cols) {
  let out = WHEEL_TURNS.get(cols);
  if (out) return out;
  const n = cols.n, T = cols.t, V = cols.wheelAngularSpeed, TAU = 2 * Math.PI;
  out = new Float32Array(4 * n);
  const sum = [0, 0, 0, 0];
  const speed = (i, k) => (Number.isFinite(V[i * 4 + k]) ? V[i * 4 + k] : 0);
  for (let i = 1; i < n; i++) {
    const dt = T[i] - T[i - 1];
    for (let k = 0; k < 4; k++) {
      sum[k] += (speed(i - 1, k) + speed(i, k)) / 2 * dt;
      out[i * 4 + k] = ((sum[k] % TAU) + TAU) % TAU;
    }
  }
  WHEEL_TURNS.set(cols, out);
  return out;
}

// ------------------------------------------------------------------ each wheel's spin and lock

/** Is a wheel on the ground: its load (wheelLoad, N) is above 0. Not a number: no. The one rule of the slip a moment
 *  shows (wheelSlipAround) and of the analysis' slip (js/analysis/groups/tyres.js). */
export function wheelHasLoad(load) {
  return load > 0;
}

export const SLIP_WINDOW_S = 0.5; // wheelSlipAround: the slip shown is the slip over this long around the moment (s), as the weight's window
export const WHEEL_ALONG_SPAN = 5; // wheelAlong: the contact point's movement over this many records each way
export const WHEEL_SURE_MS = 0.5; // wheelSlipRatio: slower than this along itself, a wheel's direction over the ground is not certain (m/s)
export const WHEEL_LOCK_SLACK = 0.02; // wheelSlipRatio: a lock up to this much past 100 % is 100 % (share of the ground's speed)
export const WHEEL_TURNING_RAD_S = 1; // wheelSlipRatio: a wheel turning slower than this either way is not spinning (rad/s)
const ALONG = new WeakMap(), SLIP_RATIOS = new WeakMap();

/**
 * Each wheel's own speed over the ground along where it points (m/s, positive forwards), per record and wheel (the
 * field's order): its contact point's movement from WHEEL_ALONG_SPAN records before to as many after, over the time
 * between them, in all three directions, with the sign of its level part along the wheel. The heading points backwards
 * along the tyre: its opposite, level, is where the wheel points (the heading's own slope is not used: on the Fulvia's
 * rear wheels it points 7 % down where the wheels climb 6 %). NaN where the span does not fit in the run, holds a step of
 * more than TRAVEL_HOLE_S, the wheel's contact point is exactly 0, 0, 0 at either end, or the heading has no level part. In a spin a wheel can slide backwards while the car's own
 * forward speed is already positive again, so this is each wheel's, not the car's. null for a run without
 * tyreContactPoint or tyreContactHeading. -> Float64Array(4 n), worked out once per cols.
 */
export function wheelAlong(cols) {
  const P = cols.tyreContactPoint, H = cols.tyreContactHeading;
  if (!P || !H) return null;
  const kept = ALONG.get(cols);
  if (kept) return kept;
  const { n, t: T } = cols, out = new Float64Array(4 * n).fill(Number.NaN);
  // holes[i]: how many steps up to record i are longer than TRAVEL_HOLE_S
  const holes = new Int32Array(n);
  for (let i = 1; i < n; i++) holes[i] = holes[i - 1] + (T[i] - T[i - 1] > TRAVEL_HOLE_S + 1e-9 ? 1 : 0);
  for (let i = WHEEL_ALONG_SPAN; i < n - WHEEL_ALONG_SPAN; i++) {
    const a = i - WHEEL_ALONG_SPAN, b = i + WHEEL_ALONG_SPAN, dt = T[b] - T[a];
    if (holes[b] !== holes[a] || !(dt > 0)) continue;
    for (let k = 0; k < 4; k++) {
      const j = i * 4 + k, hx = -H[j * 3], hz = -H[j * 3 + 2], hl = Math.hypot(hx, hz);
      if (!(hl > 0) || contactAtZero(P, a, k) || contactAtZero(P, b, k)) continue;
      const move = c => (P[b * 12 + k * 3 + c] - P[a * 12 + k * 3 + c]) / dt, level = (move(0) * hx + move(2) * hz) / hl;
      out[j] = Math.sign(level) * Math.hypot(level, move(1));
    }
  }
  ALONG.set(cols, out);
  return out;
}

/**
 * Each wheel's spin (positive) or lock (negative) per record and wheel, as a share of the ground's speed: the game's
 * slipRatio, whose sign the game turns round while the wheel moves backwards over the ground (a locked wheel sliding
 * backwards reads +1, a wheel spinning backwards a negative value), so it is turned back where the wheel's own speed along
 * itself (wheelAlong) is WHEEL_SURE_MS or more backwards. There a wheel that turns forwards (WHEEL_TURNING_RAD_S or more)
 * has no value (NaN): the wheel and the ground go opposite ways, and the recorded value does not tell whether the wheel
 * outruns the ground (spin) or not (lock; on the recorded runs both happen there). Slower than that either way the direction is not certain, and
 * where it is not known (a run without the contact points, a hole, the run's first and last records) the sign stays as
 * recorded. A wheel that turns slower than WHEEL_TURNING_RAD_S either way is never spinning: a positive value there is
 * turned round. A lock is never more than 100 %: a value under -1 - WHEEL_LOCK_SLACK is -1 on a wheel that does not turn
 * (slower than WHEEL_TURNING_RAD_S, a wheel standing still) and no value on one that turns (the game's value lags a wheel
 * whose turning changes quickly); from there to -1 it is -1. The one rule of the page's slip (wheelSlipAround) and the
 * run analysis' (tyre.slipRatio, wheelspin, lock-ups). null for a run without slipRatio. -> Float32Array(4 n), worked out once per cols.
 */
export function wheelSlipRatio(cols) {
  const S = cols.slipRatio;
  if (!S) return null;
  const kept = SLIP_RATIOS.get(cols);
  if (kept) return kept;
  const along = wheelAlong(cols), W = cols.wheelAngularSpeed, out = Float32Array.from(S);
  for (let j = 0; j < out.length; j++) {
    if (along && along[j] <= -WHEEL_SURE_MS) out[j] = W && W[j] >= WHEEL_TURNING_RAD_S ? Number.NaN : -out[j];
    if (W && Math.abs(W[j]) < WHEEL_TURNING_RAD_S && out[j] > 0) out[j] = -out[j];
    // a lock is never more than 100 %: past it the game's value lags a wheel whose turning changes quickly
    if (out[j] < -1 - WHEEL_LOCK_SLACK) out[j] = W && Math.abs(W[j]) < WHEEL_TURNING_RAD_S ? -1 : Number.NaN;
    else if (out[j] < -1) out[j] = -1;
  }
  SLIP_RATIOS.set(cols, out);
  return out;
}

/**
 * The slip of the four wheels at record i, smoothed: per wheel the mean of the slip over the
 * records within window / 2 s of record i's time, before and after, both ends included (1e-9 s slack for the rounding of
 * t; at the run's ends what exists of it). The slip is the game's own, the column slipRatio with its sign made
 * the same in both directions (wheelSlipRatio; the field's order: front left, front right, rear left, rear right): how
 * much faster (spin, positive) or slower (lock, negative) the wheel turns than the ground under it moves, as a share of
 * the ground's speed: 0 rolling, -1 a wheel standing still on moving ground, 1 a wheel turning twice as fast as the
 * ground moves, forwards or backwards. A record whose wheelLoad is not above 0 (the wheel in the
 * air) or whose ratio is not finite has no value. NaN when fewer than half of the records have a value (the wheel was in
 * the air for most of the span); exactly half is enough. A run without slipRatio (saved before the site kept it): NaN for
 * all four. A window of 0 gives record i's own value. Nothing is kept between calls.
 * -> [front left, front right, rear left, rear right]
 */
export function wheelSlipAround(cols, i, window = SLIP_WINDOW_S) {
  const S = wheelSlipRatio(cols), L = cols.wheelLoad, T = cols.t, n = cols.n, half = window / 2;
  if (!S) return [Number.NaN, Number.NaN, Number.NaN, Number.NaN];
  let a = i, b = i;
  while (a > 0 && T[a - 1] >= T[i] - half - 1e-9) a--;
  while (b < n - 1 && T[b + 1] <= T[i] + half + 1e-9) b++;
  const out = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    let sum = 0, count = 0;
    for (let j = a; j <= b; j++) {
      const v = S[j * 4 + k];
      if (wheelHasLoad(L[j * 4 + k]) && Number.isFinite(v)) { sum += v; count++; }
    }
    out[k] = count > 0 && count * 2 >= b - a + 1 ? sum / count : Number.NaN;
  }
  return out;
}

// ------------------------------------------------------------------ the timeline's zoom

/** The timeline's visible span zoomed by `factor` (< 1: in) around the time `at`, which keeps its
 *  share of the span. span: { from, to } (s), or null for the whole run [start, end]. The result
 *  is kept inside [start, end] and at least `min` wide; null when it covers the whole run (also
 *  for a run shorter than min). */
export function zoomSpan(span, at, factor, start, end, min = 1) {
  const from = span ? span.from : start, to = span ? span.to : end;
  const width = Math.max(min, (to - from) * factor);
  if (width >= (end - start) * (1 - 1e-9)) return null; // a hair under the whole run is the whole run
  const share = to > from ? Math.max(0, Math.min(1, (at - from) / (to - from))) : 0.5;
  const a = Math.max(start, Math.min(end - width, at - share * width));
  return { from: a, to: a + width };
}

/** The span moved by the least amount that brings `time` into it, keeping its width (null stays null). */
export function followSpan(span, time) {
  if (!span || (time >= span.from && time <= span.to)) return span;
  return time < span.from ? { from: time, to: span.to - (span.from - time) } : { from: span.from + (time - span.to), to: time };
}

/** The span moved by `by` seconds, keeping its width, within [start, end] (null stays null). */
export function panSpan(span, by, start, end) {
  if (!span) return span;
  const width = span.to - span.from, a = Math.max(start, Math.min(end - width, span.from + by));
  return { from: a, to: a + width };
}

/** The span as it was at a press, after a drag of `dx` pixels on a timeline `width` pixels wide: the
 *  picture follows the pointer, so a drag to the right shows earlier times. Within [start, end]; null
 *  stays null; a width that is not a positive finite number, or a dx that is not finite, leaves it. */
export function dragSpan(span, dx, width, start, end) {
  if (!span || !(width > 0) || !Number.isFinite(width) || !Number.isFinite(dx)) return span;
  return panSpan(span, -dx / width * (span.to - span.from), start, end);
}

/** The speed one place slower (dir -1) or faster (dir 1) than `speed` in `speeds` (ascending); at either
 *  end it stays. A speed not in the list counts as the nearest one in it first (the slower on a tie);
 *  not a number counts as the slowest. */
export function speedStep(speeds, speed, dir) {
  let at = 0;
  if (Number.isFinite(speed)) {
    for (let k = 1; k < speeds.length; k++) if (Math.abs(speeds[k] - speed) < Math.abs(speeds[at] - speed)) at = k;
  }
  return speeds[Math.max(0, Math.min(speeds.length - 1, at + (dir < 0 ? -1 : 1)))];
}
