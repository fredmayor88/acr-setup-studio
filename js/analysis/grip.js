// Grip used and unused grip (spec, "Grip used and unused"): how much of the most its tyres gave each axle used, and the
// places where the driver left grip unused. Pure: no browser and no Node; each value worked out once per run, tyre and road
// (run.memo).
//
// The arguments: the game sends neither the road's surface nor which tyres were fitted, so every question here names both.
// - road: one of ROADS. Only 'dry' is known: the rule was tested on dry tarmac and gravel only, and the game moves a tyre's
//   limit slip angle on wet roads and snow by a rule that is not known (a lower limit would show unused grip that is not
//   there). Any other road: not known. Missing or not one of ROADS: bad-request.
// - tyre: one of the car's tyre ids (slide.js: the limit slip angle and ratio come from them), or 'unknown': not known, ask
//   the player. Missing: bad-request naming the car's tyres. A tyre whose radius the run's wheels contradict
//   (slide.js tyreRadiusCheck): not known.
// Every answer names the tyre and the road it was worked out for, and says that the game records neither.
//
// The slide share (slide.js slideShares): per tyre hypot(tan(slip angle) / tan(limit angle), slip ratio / limit ratio), 1 at
// the limit; per axle the two tyres' shares weighted by load over 0.1 s.
//
// The limit (limitReached): an axle reached its limit when its tyres spent at least LIMIT_S (2 s) at a slide share over
// LIMIT_FROM (0.8) and under LIMIT_TO (1.5), each with over LIMIT_LOAD_N (1200 N) on it, above LIMIT_KMH (30 km/h): the two
// tyres' time added and halved, inside the stage (run.from..run.to). The most the tyres give: the least-squares line of
// force / load (the recorded fx and fy, hypot, over the recorded load) on load through those tyre-records, each weighted by
// its seconds; one line per axle, braking and cornering together. How much it varied: the line through the first half of
// those records (in time order, cut where half of their seconds is reached) explains explainedPct of the second half's
// forces: 1 - the second half's squared misses of force from that line times the load, over their forces' squared spread
// round their own mean (0 at least), each record weighted by its seconds. The spec's trial gave 91 to 96 % on tarmac and 46
// to 81 % on gravel without saying how it was worked out; this reading gives 80 to 98 % on the recorded runs (Task 10
// report), so which reading is meant is a question for Fred.
//
// Grip used (gripUsed): per axle and record, its two tyres' force (hypot of fx and fy) over the line at each tyre's load
// times that load, both summed over the records within 0.1 s (as the slide share); the load the line is read at is kept
// within the loads it was drawn through, so it is never stretched past them. In percent; none for an axle that did not
// reach its limit. In the answers a value over 100 is "at the limit", and where the most varied (explainedPct under
// EXPLAINED_PCT, 80 %) the percentage is rounded to 10.
//
// A place with unused grip (unusedGrip), one rule: at least PLACE_S (0.5 s) of records in a row inside the stage, each
// above PLACE_KMH (30 km/h), with the throttle under PLACE_THROTTLE (95 %) and both axles' slide share under PLACE_SLIDE
// (0.30). A step of more than TRAVEL_HOLE_S (0.05 s) between two records ends a place (a hole in the recording), and the
// record before it stands for no time. Each record stands for the time up to the next one. Places are ordered by the sum
// over their records of (1 - the larger axle's slide share) x its seconds, the most first.
//
// unusedGrip(run, { road, tyre, most = MOST_PLACES }) -> { run, known: true, road, tyre, places: [{ n, x, y, distance,
//   time, seconds, slideShare, gripUsed?, kmh, throttle, brake, steering, corner, pedals? }], total: { places, seconds },
//   limit: { front, rear: { reached, seconds, explainedPct? } }, units, note } | { run, known: false, road, tyre, why }.
//   A place: where it starts (x, y: place.js placeOf; distance and time from the stage's start), its seconds, and over its
//   records, each weighted by its seconds: the larger axle's slide share, the larger axle's grip used (only when both axles
//   reached their limit), the speed, the pedals (%), the steering (% of the game's scale, positive to the right); corner:
//   the corner holding most of its time (corners.js), null when most of it lies in none; pedals: 'brake' when on every
//   record the brake is at PEDAL_ON (5 %) or more and the throttle under it: the grip left there is unused braking grip.
// limitReached(run, { road, tyre }) -> { front, rear: { reached, seconds, explainedPct? } }.
// gripUsed(run, { road, tyre }) -> Float32Array(n * 2): grip used in percent per record and axle (front, rear), NaN where
//   there is none; neither rounded nor capped.
// gripValues(run, args, which) -> Float32Array: the measurement table's tyre.slideShare ('wheel'), axle.slideShare ('axle')
//   and axle.gripUsed ('used': capped at 100, rounded to 10 where the most varied; not known when an axle never reached
//   its limit). Without "road" and "tyre": not known, with the sentence that names them.

import { AnalysisError } from './errors.js';
import { SLIDE_SMOOTH_S, slideShares, tyreRadiusCheck } from './slide.js';
import { distanceOf, timeOf } from './along.js';
import { placeOf } from './place.js';
import { cornerKeys } from './corners.js';
import { TRAVEL_HOLE_S } from '../setups/telemetry.js';

export const ROADS = Object.freeze(['dry', 'wet', 'snow', 'unknown']);
export const PLACE_S = 0.5; // a place: at least this long (s)
export const PLACE_KMH = 30; // ... above this speed (km/h)
export const PLACE_THROTTLE = 0.95; // ... with the throttle under this (0 to 1)
export const PLACE_SLIDE = 0.3; // ... and both axles' slide share under this
export const LIMIT_FROM = 0.8; // at the limit: a tyre's slide share over this
export const LIMIT_TO = 1.5; // ... and under this
export const LIMIT_LOAD_N = 1200; // ... with over this load on it (N)
export const LIMIT_KMH = 30; // ... above this speed (km/h)
export const LIMIT_S = 2; // an axle reached its limit with at least this long there (s: its two tyres' time added and halved)
export const EXPLAINED_PCT = 80; // the first half's line explains less of the second half: the most varied, grip used rounded to 10
export const MOST_PLACES = 10; // unusedGrip lists at most this many places unless asked otherwise
const PEDAL_ON = 0.05; // a pedal at this or more is pressed (as driver.js's)
const AXLES = ['front', 'rear'];
const KEYS = ['road', 'tyre', 'most'];

export const OTHER_REASONS = 'Unused grip is grip the tyres had left: a crest, a narrow road, the next corner or waiting for the car to turn '
  + 'are also reasons for it, so look at the pedals, the steering and the corner of each place first.';
const PLACE_RULE = `A place is ${PLACE_S} s or more above ${PLACE_KMH} km/h with the throttle under ${PLACE_THROTTLE * 100} % and both axles under `
  + `${PLACE_SLIDE.toFixed(2)} of their limit slip (slideShare, 1 at the limit), up to the stage's finish; the places are ordered by how far `
  + 'under the limit they stay times how long, the most unused grip first.';
const ROAD_DRY = 'Worked out for a dry road, as named: the game does not send the road\'s surface or the weather.';
const ROAD_NOT_KNOWN = road => `Grip used and unused grip are not known for a ${road} road yet: the game does not send the road's surface or `
  + 'the weather, and it moves the tyres\' limit slip angle there by a rule that is not known, so they are worked out for a dry road only.';
const ROAD_UNKNOWN = 'Grip used and unused grip are worked out for a dry road only, and the game does not send the road\'s surface or the '
  + 'weather, so ask the player whether the road was dry and give "road": "dry" if it was.';
const AT_LIMIT = 'A grip used over 100 % is given as "at the limit".';
const BRAKING = 'A place with pedals "brake" had the brake as its only pedal: the grip left there is unused braking grip.';

const bad = text => new AnalysisError('bad-request', text);
const notKnown = text => new AnalysisError('not-known', text);
const quoted = names => names.map(n => `"${n}"`);
const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);
const fixed = (v, d) => { if (!Number.isFinite(v)) return null; const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };

// ------------------------------------------------------------------ the arguments

/** The car's tyre ids. */
const tyreIds = run => Object.keys(run.car.game.compounds);

/** road and tyre checked (see the top of this file): { road, tyre }, or throws bad-request or not-known. */
function checked(run, args) {
  const { road, tyre } = args ?? {};
  if (road === undefined || road === null || !ROADS.includes(road)) {
    throw bad(`Grip used and unused grip need "road"${road === undefined || road === null ? '' : `, and "${road}" is not one`}: `
      + `${list(quoted(ROADS), 'or')}, whether the road was dry. The game does not send it, so ask the player.`);
  }
  if (typeof tyre !== 'string' || !tyre) {
    run.need('car');
    throw bad(`Grip used and unused grip need "tyre": the tyres fitted, one of this car's ${list(tyreIds(run))}, or "unknown". `
      + 'The game does not record which tyres were fitted, so ask the player.');
  }
  if (road !== 'dry') throw notKnown(road === 'unknown' ? ROAD_UNKNOWN : ROAD_NOT_KNOWN(road));
  if (tyre === 'unknown') {
    run.need('car');
    throw notKnown('Which tyres were fitted is not known, and grip used and unused grip need them: the game does not record which tyres '
      + `were fitted, so ask the player (this car's tyres are ${list(tyreIds(run))}) and give that as "tyre".`);
  }
  return { road, tyre };
}

// ------------------------------------------------------------------ the limit

/** The seconds each record stands for here: the time up to the next record, none before a step of more than TRAVEL_HOLE_S
 *  (a hole in the recording) and for the last record. */
function stepWeights(run) {
  return run.memo('grip:weights', () => {
    const { n, t: T } = run.cols, out = new Float64Array(n);
    for (let i = 0; i + 1 < n; i++) { const dt = T[i + 1] - T[i]; out[i] = dt > 0 && dt <= TRAVEL_HOLE_S + 1e-9 ? dt : 0; }
    return out;
  });
}

/** The weighted least-squares line y = a + b x over points from p0 to p1 (not included): { a, b } or null when x does not
 *  vary (or no point weighs anything). */
function line(xs, ys, ws, p0, p1) {
  let sw = 0, sx = 0, sy = 0;
  for (let p = p0; p < p1; p++) { sw += ws[p]; sx += ws[p] * xs[p]; sy += ws[p] * ys[p]; }
  if (!(sw > 0)) return null;
  const mx = sx / sw, my = sy / sw;
  let sxx = 0, sxy = 0;
  for (let p = p0; p < p1; p++) { const dx = xs[p] - mx; sxx += ws[p] * dx * dx; sxy += ws[p] * dx * (ys[p] - my); }
  if (!(sxx > 1e-9 * sw * Math.max(1, mx * mx))) return null;
  const b = sxy / sxx;
  return { a: my - b * mx, b };
}

/** Per axle: { reached, seconds, line: { a, b, lo, hi } | null, explainedPct (NaN when not known) } (see the top of this
 *  file), inside the stage. */
function limitOf(run, tyre) {
  return run.memo(`grip:limit:${tyre}`, () => {
    const S = slideShares(run, tyre).wheel, { speedKmh: V, wheelLoad: W, fx, fy } = run.cols, w = stepWeights(run);
    return AXLES.map((_, a) => {
      const xs = [], ys = [], ws = [];
      let seconds = 0, lo = Infinity, hi = -Infinity;
      for (let i = run.from; i <= run.to; i++) {
        if (!(V[i] > LIMIT_KMH)) continue;
        for (const k of [a * 2, a * 2 + 1]) {
          const j = i * 4 + k, s = S[j], load = W[j];
          if (!(load > LIMIT_LOAD_N) || !(s > LIMIT_FROM && s < LIMIT_TO)) continue;
          xs.push(load); ys.push(Math.hypot(fx[j], fy[j]) / load); ws.push(w[i]);
          seconds += w[i] / 2;
          if (load < lo) lo = load;
          if (load > hi) hi = load;
        }
      }
      const reached = seconds >= LIMIT_S - 1e-9;
      if (!reached) return { reached, seconds, line: null, explainedPct: Number.NaN };
      const all = line(xs, ys, ws, 0, xs.length);
      // the halves: the records at the limit in time order, cut where half of their seconds is reached
      let half = 0, cut = xs.length;
      for (let p = 0; p < xs.length; p++) { half += ws[p]; if (half >= seconds) { cut = p + 1; break; } }
      const first = line(xs, ys, ws, 0, cut);
      let explainedPct = Number.NaN;
      if (first) {
        // the forces of the second half (force / load x load) against the first half's line times the load
        let sw = 0, sf = 0;
        for (let p = cut; p < xs.length; p++) { sw += ws[p]; sf += ws[p] * ys[p] * xs[p]; }
        if (sw > 0) {
          const mf = sf / sw;
          let res = 0, tot = 0;
          for (let p = cut; p < xs.length; p++) {
            const f = ys[p] * xs[p];
            res += ws[p] * (f - (first.a + first.b * xs[p]) * xs[p]) ** 2;
            tot += ws[p] * (f - mf) ** 2;
          }
          explainedPct = tot > 0 ? Math.max(0, 100 * (1 - res / tot)) : res === 0 ? 100 : 0;
        }
      }
      return { reached, seconds, line: all ? { ...all, lo, hi } : null, explainedPct };
    });
  });
}

/** Whether the most an axle's tyres give varied in the run: its first half's line explains under EXPLAINED_PCT of the
 *  second half, or how much is not known. */
const varied = l => !(l.explainedPct >= EXPLAINED_PCT - 1e-9);

/** limitReached's answer from limitOf. */
const limitAnswer = lim => Object.fromEntries(AXLES.map((ax, a) => [ax, { reached: lim[a].reached, seconds: lim[a].seconds,
  ...(lim[a].reached && Number.isFinite(lim[a].explainedPct) ? { explainedPct: Math.round(lim[a].explainedPct) } : {}) }]));

/** Whether each axle reached its limit in the run's stage: { front, rear: { reached, seconds, explainedPct? } }. */
export function limitReached(run, args) {
  const { tyre } = checked(run, args);
  return limitAnswer(limitOf(run, tyre));
}

// ------------------------------------------------------------------ grip used

/** Grip used in percent per record and axle, for tyre (see the top of this file). */
function usedOf(run, tyre) {
  return run.memo(`grip:used:${tyre}`, () => {
    const lim = limitOf(run, tyre), { n, t: T, wheelLoad: W, fx, fy } = run.cols, out = new Float32Array(n * 2).fill(Number.NaN);
    const half = SLIDE_SMOOTH_S / 2 + 1e-9;
    lim.forEach((l, a) => {
      if (!l.line) return;
      const { a: c0, b: c1, lo, hi } = l.line;
      const need = new Float64Array(n), can = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        for (const k of [a * 2, a * 2 + 1]) {
          const j = i * 4 + k, load = W[j];
          if (!(load > 0)) continue;
          need[i] += Math.hypot(fx[j], fy[j]);
          can[i] += (c0 + c1 * Math.min(hi, Math.max(lo, load))) * load;
        }
      }
      // both summed over the records within half the box each way
      let lo_ = 0, hi_ = 0, sn = 0, sc = 0;
      for (let i = 0; i < n; i++) {
        while (hi_ < n && T[hi_] <= T[i] + half) { sn += need[hi_]; sc += can[hi_]; hi_++; }
        while (T[lo_] < T[i] - half) { sn -= need[lo_]; sc -= can[lo_]; lo_++; }
        if (sc > 1e-6) out[i * 2 + a] = 100 * Math.max(0, sn) / sc;
      }
    });
    return out;
  });
}

/** Grip used in percent per record and axle (front, rear), NaN where there is none; neither rounded nor capped. */
export function gripUsed(run, args) {
  const { tyre } = checked(run, args);
  return usedOf(run, tyre);
}

/** Why an axle has no grip used, in a sentence's words: 'the rear axle never reached its limit in this run (...)'. */
function whyNoLine(ax, l) {
  if (!l.reached) {
    return `the ${ax} axle never reached its limit in this run (${l.seconds.toFixed(1)} s at a slide share of ${LIMIT_FROM} to ${LIMIT_TO} `
      + `with over ${LIMIT_LOAD_N} N on a tyre above ${LIMIT_KMH} km/h; ${LIMIT_S} s are needed)`;
  }
  return `the ${ax} axle's loads at its limit do not vary, so no line of the most its tyres give can be drawn through them`;
}

const ARGS_NEEDED = 'This value needs two arguments beside the run: "road", whether the road was dry, wet, snow or unknown, and "tyre", '
  + 'which of the car\'s tyres were fitted (or "unknown"). The game records neither, so ask the player.';

/** The measurement table's grip values (see the top of this file). */
export function gripValues(run, args, which) {
  if (args?.road === undefined || args?.road === null || args?.tyre === undefined || args?.tyre === null) throw notKnown(ARGS_NEEDED);
  const { tyre } = checked(run, args);
  if (which === 'wheel') return slideShares(run, tyre).wheel;
  if (which === 'axle') return slideShares(run, tyre).axle;
  const lim = limitOf(run, tyre), off = AXLES.map((ax, a) => (lim[a].line ? null : whyNoLine(ax, lim[a]))).filter(Boolean);
  if (off.length) {
    const why = off.join(', and ');
    throw notKnown(`Grip used is not known for this run: ${why}. axle.slideShare is given.`);
  }
  const used = usedOf(run, tyre), out = new Float32Array(used.length);
  for (let i = 0; i < used.length; i++) {
    const v = Math.min(100, used[i]);
    out[i] = varied(lim[i % 2]) ? Math.round(v / 10) * 10 : v;
  }
  return out;
}

// ------------------------------------------------------------------ the places

/** A grip used as an answer gives it: 'at the limit' over 100, else whole percent, or to 10 where the most varied. */
const usedText = (v, tens) => (v > 100 ? 'at the limit' : tens ? Math.round(v / 10) * 10 : Math.round(v));

/** The sentence on the tyre: named, not recorded, and what the wheels' size in the run says. */
function tyreSentence(run, tyre) {
  const check = tyreRadiusCheck(run, tyre), mm = x => (x * 1000).toFixed(1);
  const named = `Worked out for the ${tyre} tyres, as named: the game does not record which tyres were fitted.`;
  if (AXLES.every(ax => check[ax].state === 'fits')) {
    return `${named} The wheels' size in this run fits them (they roll on ${mm(check.front.measured)} mm at the front and `
      + `${mm(check.rear.measured)} mm at the rear, the car's data gives ${mm(check.front.data)} and ${mm(check.rear.data)} mm), which only rules `
      + 'out tyres of a clearly other size.';
  }
  return `${named} ${AXLES.filter(ax => check[ax].state === 'not-known').map(ax => check[ax].why).join(' ')}`;
}

/** The sentence on the limit of each axle and what grip used is measured against. */
function limitSentence(lim) {
  const ok = AXLES.filter((_, a) => lim[a].line);
  const out = [];
  if (ok.length) {
    const secs = ax => lim[AXLES.indexOf(ax)].seconds.toFixed(1);
    out.push(`The ${ok[0]} axle reached its limit for ${secs(ok[0])} s${ok[1] ? ` and the ${ok[1]} axle for ${secs(ok[1])} s` : ''}; grip used is in `
      + 'percent of the most the tyres gave at each load in this run (a least-squares line of force over load through the moments at the limit).');
    const how = ok.map(ax => { const p = lim[AXLES.indexOf(ax)].explainedPct; return Number.isFinite(p) ? `${Math.round(p)} % at the ${ax}` : `an amount not known at the ${ax}`; });
    out.push(`How much that most varied in the run: a line through the first half of those moments explains ${list(how)} of the second half's forces.`);
    if (ok.some(ax => varied(lim[AXLES.indexOf(ax)]))) out.push(`Under ${EXPLAINED_PCT} % (or not known) on an axle means the most varied, so grip used is rounded to 10 %.`);
  }
  const off = AXLES.map((ax, a) => (lim[a].line ? null : whyNoLine(ax, lim[a]))).filter(Boolean);
  if (off.length) {
    const why = off.join(', and ');
    out.push(`${why[0].toUpperCase()}${why.slice(1)}, so the places give no grip used in percent, only the slide share.`);
  }
  return out.join(' ');
}

/** Every place with unused grip in the run's stage, for tyre, the most unused grip first: [{ a, b (records, both in),
 *  seconds, score }] (see the top of this file). */
function placesOf(run, tyre) {
  return run.memo(`grip:places:${tyre}`, () => {
    const shares = slideShares(run, tyre).axle, { t: T, gas, speedKmh: V } = run.cols, w = stepWeights(run);
    const larger = i => Math.max(shares[i * 2], shares[i * 2 + 1]);
    // the throttle as the game records it, in 32-bit numbers: 95 % recorded is 0.94999999 there, and is no place
    const ok = i => gas[i] < Math.fround(PLACE_THROTTLE) && V[i] > PLACE_KMH && shares[i * 2] < PLACE_SLIDE && shares[i * 2 + 1] < PLACE_SLIDE;
    // records in a row that pass, ended by a hole
    const found = [];
    for (let i = run.from; i <= run.to;) {
      if (!ok(i)) { i++; continue; }
      let b = i;
      while (b + 1 <= run.to && ok(b + 1) && !(T[b + 1] - T[b] > TRAVEL_HOLE_S + 1e-9)) b++;
      let seconds = 0, score = 0;
      for (let j = i; j <= b; j++) { seconds += w[j]; score += (1 - larger(j)) * w[j]; }
      if (seconds >= PLACE_S - 1e-9) found.push({ a: i, b, seconds, score });
      i = b + 1;
    }
    return found.sort((p, q) => q.score - p.score || p.a - q.a);
  });
}

/** Every place with unused grip in the run's stage, the most unused grip first: [{ a, b (records, both in), seconds,
 *  score }]; for the checks (tools/check_analysis.mjs). Throws as gripUsed. */
export function unusedGripPlaces(run, args) {
  const { tyre } = checked(run, args);
  return placesOf(run, tyre);
}

/** The places with the most unused grip (see the top of this file). Throws bad-request for a wrong question; a question
 *  this run cannot answer is { known: false, why }. */
export function unusedGrip(run, request = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw bad('A question about unused grip is { "road": "dry", "tyre": one of the car\'s tyres, "most": n }, "most" optional.');
  }
  const extra = Object.keys(request).filter(k => !KEYS.includes(k));
  if (extra.length) throw bad(`A question about unused grip takes ${list(quoted(KEYS))} only, not ${list(quoted(extra))}.`);
  const most = request.most ?? MOST_PLACES;
  if (!Number.isInteger(most) || most < 1) throw bad('"most" is how many places to list at most, a whole number from 1.');
  const { road, tyre } = request;
  let shares, lim, tyreText;
  try {
    checked(run, request);
    shares = slideShares(run, tyre).axle;
    lim = limitOf(run, tyre);
    tyreText = tyreSentence(run, tyre);
  } catch (e) {
    if (e instanceof AnalysisError && e.code === 'not-known') return { run: run.name, known: false, road, tyre, why: e.message };
    throw e;
  }
  const { gas, brake, speedKmh: V, steerAngle } = run.cols, w = stepWeights(run);
  const both = lim.every(l => l.line), tens = lim.some(varied), used = both ? usedOf(run, tyre) : null;
  const larger = i => Math.max(shares[i * 2], shares[i * 2 + 1]);
  const found = placesOf(run, tyre);

  const P = placeOf(run), D = distanceOf(run), time = timeOf(run), { corner } = cornerKeys(run);
  const shown = found.slice(0, most).map((p, k) => {
    let sw = 0, share = 0, kmh = 0, thr = 0, brk = 0, steer = 0, gw = 0, g = 0, onlyBrake = true;
    const inCorner = new Map();
    for (let j = p.a; j <= p.b; j++) {
      const wj = w[j];
      sw += wj; share += wj * larger(j); kmh += wj * V[j]; thr += wj * gas[j]; brk += wj * brake[j]; steer += wj * steerAngle[j];
      inCorner.set(corner[j], (inCorner.get(corner[j]) ?? 0) + wj);
      if (!(brake[j] >= PEDAL_ON && gas[j] < PEDAL_ON)) onlyBrake = false;
      if (used) {
        const u = Math.max(used[j * 2], used[j * 2 + 1]);
        if (Number.isFinite(u)) { gw += wj; g += wj * u; }
      }
    }
    let best = 0, bestW = -1;
    for (const [c, cw] of inCorner) if (cw > bestW || (cw === bestW && c < best)) { best = c; bestW = cw; }
    return {
      n: k + 1, x: fixed(P.x[p.a], 1), y: fixed(P.y[p.a], 1), distance: fixed(D[p.a], 1), time: fixed(time[p.a], 3), seconds: fixed(p.seconds, 3),
      slideShare: fixed(share / sw, 2), ...(gw > 0 ? { gripUsed: usedText(g / gw, tens) } : {}),
      kmh: fixed(kmh / sw, 1), throttle: fixed(100 * thr / sw, 0), brake: fixed(100 * brk / sw, 0), steering: fixed(100 * steer / sw, 1),
      corner: best > 0 ? best : null, ...(onlyBrake ? { pedals: 'brake' } : {}),
    };
  });

  const total = found.reduce((s, p) => s + p.seconds, 0);
  const notes = [OTHER_REASONS, PLACE_RULE, ROAD_DRY, tyreText, limitSentence(lim)];
  if (shown.some(p => p.gripUsed === 'at the limit')) notes.push(AT_LIMIT);
  if (shown.some(p => p.pedals === 'brake')) notes.push(BRAKING);
  if (!found.length) notes.push('This run has no place with unused grip by this rule.');
  else if (shown.length < found.length) notes.push(`This run has ${found.length} places with unused grip; the ${shown.length} with the most are listed.`);
  notes.push(run.why('stage'), run.stageNote);
  return {
    run: run.name, known: true, road, tyre, places: shown,
    total: { places: found.length, seconds: fixed(total, 3) },
    limit: Object.fromEntries(Object.entries(limitAnswer(lim)).map(([ax, l]) => [ax, { ...l, seconds: fixed(l.seconds, 2) }])),
    units: { x: 'm', y: 'm', distance: 'm from the stage\'s start, where the place starts', time: 's from the stage\'s start, where the place starts',
      seconds: 's', slideShare: 'the larger axle\'s share of its limit slip, 1 at the limit', gripUsed: '% of the most these tyres gave at that load in this run, the larger axle\'s',
      kmh: 'km/h', throttle: '%', brake: '%', steering: '% of the game\'s steering scale, positive to the right' },
    note: notes.filter(Boolean).join(' '),
  };
}
