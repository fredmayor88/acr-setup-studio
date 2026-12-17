// The share of the limit slip (spec, "Grip used and unused"): how near each tyre is to its limit slip, from the game's own
// slip angle and slip ratio and the limit angle and limit ratio of the tyres the caller names (the car's game data). 1 is
// the limit. The grip values (grip.js) are built on it. Pure: no browser and
// no Node.
//
// Which tyres were on the car is not recorded: the game's tyre name field is empty in the recordings, and the run file's
// and the setup's compound is the page's own choice. The limit slip differs about three times between the tyre families
// (in the cars' data: tarmac 9 to 11 degrees, gravel 31 to 35, snow 35 to 40), so nothing is assumed: the caller
// names the tyre (a compound id of the car's data), there is no default, and an id the car does not have is a bad
// request that names the ones it has.
//
// What the run can say about the tyre: tyreRadiusCheck. The game turns each wheel on its tyre's unloaded radius (the
// rolling radius from its wheel speed and slip ratio is the unloaded one, not the squashed one), so the radius the
// wheels roll on is measured from the game's own wheel speed, slip ratio and the wheel's speed along itself, and set
// against the named tyre's radius in the car's data. A tyre whose radius it contradicts gets no shares. Where tyre
// families share a radius (many cars' tarmac and wet tyres, the Skoda's every tyre, the WRC cars' tarmac and gravel within
// 1 mm) the check cannot tell them apart: it only rules out a tyre of another size.
//
// A tyre's share: hypot(tan(slip angle) / tan(limit angle), slip ratio / limit ratio), no value where the wheel has no load
// (in the air the game's slips are 0, which is not true). An axle's: its two tyres' shares weighted by their loads, over the
// records within SLIDE_SMOOTH_S / 2 each way (a box of 0.1 s, as the spec's slide.py), no value where no tyre of the axle
// has a load in that window.
//
// The limit angle is the file's base value: the game moves it between limitAngle x limitAngleMin and x limitAngleMax by a
// rule that is not known, which is why the spec gives these for dry roads only.
import { AnalysisError } from './errors.js';
import { wheelAlong } from '../setups/telemetry.js';
import { drivenWheels } from './groups/drivetrain.js';

export const SLIDE_SMOOTH_S = 0.1; // the box an axle's share is smoothed over (s)
const DEG = Math.PI / 180;
// tyreRadiusCheck (limits written down before the check was run on the recorded runs)
export const RADIUS_FIT_M = 0.001; // the radius rolled on fits the tyre's when within this of it (m) ...
export const RADIUS_FIT_DRIVEN_M = 0.0015; // ... and within this on a driven axle (m)
export const RADIUS_LEAST = 200; // fewer steady wheel-records on an axle: not known
const STEADY_KMH = 30; // a steady wheel-record: the car at this speed or more,
const STEADY_SLIP_RATIO = 0.02; // the slip ratio within this either way,
const STEADY_SLIP_ANGLE = 2 * DEG; // the slip angle within this either way (rad),
const STEADY_WHEEL_RAD_S = 5; // the wheel turning faster than this (rad/s),

const AXLES = ['front', 'rear'];

// The tyres' names in the game, by id. They are the car data's labels but for FullSnow, which the game calls "Snow":
// "(Studs)" is this site's own (research/game-labels: COMPOUND_FULLSNOW).
const GAME_NAMES = Object.freeze({ TarmacSoft: 'Tarmac Soft', TarmacMedium: 'Tarmac Medium', TarmacHard: 'Tarmac Hard', TarmacWet: 'Tarmac Wet',
  TarmacWinter: 'Tarmac Winter', TarmacSnow: 'Tarmac Snow', GravelSoft: 'Gravel Soft', GravelMedium: 'Gravel Medium', GravelHard: 'Gravel Hard',
  FullSnow: 'Snow' });
const SITE_NAMES = Object.freeze({ FullSnow: 'Snow (Studs)' });
/** A tyre id with its name in the game after it, and this site's name where it differs: FullSnow ("Snow" in the game,
 *  "Snow (Studs)" on this site). An id without a known name stays as it is. */
export function tyreNamed(id) {
  if (!GAME_NAMES[id]) return id;
  return SITE_NAMES[id] ? `${id} ("${GAME_NAMES[id]}" in the game, "${SITE_NAMES[id]}" on this site)` : `${id} ("${GAME_NAMES[id]}")`;
}
/** The tyres' names in the game, by id, for the ids given. */
export const tyreGameNames = ids => Object.fromEntries(ids.filter(id => GAME_NAMES[id]).map(id => [id, GAME_NAMES[id]]));

/** The car's tyres of compound id `tyre`: { front: { tyre }, rear: { tyre } }; bad-request for an id it does not have. */
export function compoundFor(run, tyre) {
  const all = run.car.game.compounds, ids = Object.keys(all);
  if (typeof tyre !== 'string' || !Object.hasOwn(all, tyre)) {
    throw new AnalysisError('bad-request', `${typeof tyre === 'string' ? `"${tyre}" is not a tyre of this car` : 'No tyre was named'}; `
      + `its tyres are ${ids.map(tyreNamed).join(', ')}.`);
  }
  return all[tyre];
}

/** The tyres' limits: { angle: [front, rear] (rad), ratio: [front, rear] }; not-known when the data lacks them. */
function limitsOf(comp) {
  const grip = AXLES.map(w => comp?.[w]?.tyre?.grip ?? {});
  if (!grip.every(g => g.limitAngle > 0 && g.limitRatio > 0)) {
    throw new AnalysisError('not-known', 'The limit slip angle and slip ratio of these tyres are not in the car\'s data.');
  }
  return { angle: grip.map(g => g.limitAngle * DEG), ratio: grip.map(g => g.limitRatio) };
}

/** The radius the wheels roll on, per axle: the median over its steady wheel-records of speed along the wheel x (1 + slip
 *  ratio) / wheel speed; NaN with fewer than RADIUS_LEAST of them. -> { front, rear: { radius (m), records } } */
function rolledRadii(run) {
  return run.memo('slide:rolled', () => {
    const { n, speedKmh: V, wheelLoad: W, slipRatio: SR, slipAngle: SA, wheelAngularSpeed: w } = run.cols, along = wheelAlong(run.cols);
    const seen = [[], []];
    for (let i = 0; i < n; i++) {
      if (!(V[i] >= STEADY_KMH)) continue;
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k;
        if (!(W[j] > 0) || !(Math.abs(SR[j]) <= STEADY_SLIP_RATIO) || !(Math.abs(SA[j]) <= STEADY_SLIP_ANGLE) || !(w[j] > STEADY_WHEEL_RAD_S)) continue;
        // the wheel's speed along itself (telemetry.js wheelAlong: none near a hole or the run's ends)
        if (!along || Number.isNaN(along[j])) continue;
        seen[k >> 1].push(along[j] * (1 + SR[j]) / w[j]);
      }
    }
    const median = xs => { xs.sort((p, q) => p - q); const h = xs.length >> 1; return xs.length % 2 ? xs[h] : (xs[h - 1] + xs[h]) / 2; };
    return Object.fromEntries(AXLES.map((ax, a) => [ax, { radius: seen[a].length >= RADIUS_LEAST ? median(seen[a]) : NaN, records: seen[a].length }]));
  });
}

// How close the check is: the speed along the wheel is the contact point's movement in all three
// directions, so a road sloping along the car does not shorten it (the level movement alone is short by the slope's
// cosine: a slope of 5 % is 0.13 %, 0.4 mm of a 320 mm radius, which put the radius 0.4 to 0.5 mm under the data's on
// most recorded runs before). With the run's likely tyre the radius measured here is within 0.20 mm of the data's on
// every axle of the 26 recorded runs, except the Stratos's rear on its two gravel runs (+0.39 mm with 1909 records and
// +0.65 mm with 860). A driven axle reads too large on hard runs: on nine runs of the Stratos with the tyres the player
// named, its rear 0.55 mm over (gravel), 0.73 and 0.97 mm (snow), while the undriven front stayed within 0.18 mm. So the limit
// is RADIUS_FIT_DRIVEN_M (1.5 mm) on a driven axle (groups/drivetrain.js drivenWheels) and RADIUS_FIT_M (1 mm) on the
// other: the check rules out tyres more than that larger or smaller than the ones fitted, not tyres of the same size. The
// wider limit lets through tyres the check by forces (grip.js tyreCheck) refuses, so it goes only with that check.
/**
 * Whether the wheels' size in the run fits tyre `tyre` (a compound id of the car's data), per axle: { front, rear: {
 * measured (m, NaN when not known), data (the tyre's radius, m; NaN when the car's data lacks it), records (steady
 * wheel-records), state: 'fits' (within RADIUS_FIT_M, RADIUS_FIT_DRIVEN_M on a driven axle) | 'contradicts' | 'not-known' (fewer than RADIUS_LEAST, or no radius
 * in the car's data), why (with 'not-known' only: the reason in a sentence) } }. Needs the car's data and the tyres' slip.
 */
export function tyreRadiusCheck(run, tyre) {
  run.need('car');
  run.need('tyres');
  const comp = compoundFor(run, tyre), rolled = rolledRadii(run), wheels = drivenWheels(run.car.data);
  const driven = AXLES.filter((_, a) => wheels.includes(a * 2));
  return Object.fromEntries(AXLES.map(ax => {
    const measured = rolled[ax].radius, given = comp[ax]?.tyre?.radius, data = given > 0 ? given : Number.NaN, records = rolled[ax].records;
    if (Number.isNaN(data)) {
      return [ax, { measured, data, records, state: 'not-known',
        why: `The radius of the ${tyre} tyres at the ${ax} is not in the car's data, so the wheels' size in this run cannot be set against it.` }];
    }
    if (Number.isNaN(measured)) {
      return [ax, { measured, data, records, state: 'not-known',
        why: `Fewer than ${RADIUS_LEAST} records of the ${ax} wheels roll steadily in this run (${records}), so the radius they roll on is not known.` }];
    }
    const limit = driven.includes(ax) ? RADIUS_FIT_DRIVEN_M : RADIUS_FIT_M;
    return [ax, { measured, data, records, state: Math.abs(measured - data) <= limit ? 'fits' : 'contradicts' }];
  }));
}

/**
 * Each tyre's and each axle's share of the limit slip in a run, for tyre `tyre` (a compound id of the car's data, named by
 * the caller): { wheel: Float32Array(n * 4), axle: Float32Array(n * 2) }, NaN where there is none. Needs the car's data
 * and the tyres' slip; not-known when tyreRadiusCheck finds the wheels' size contradicts the tyre or the tyre's limits are
 * not in the data. Worked out once per run and tyre.
 */
export function slideShares(run, tyre) {
  run.need('car');
  run.need('tyres');
  const comp = compoundFor(run, tyre);
  return run.memo(`slide:share:${tyre}`, () => {
    const check = tyreRadiusCheck(run, tyre), off = AXLES.filter(ax => check[ax].state === 'contradicts');
    if (off.length) {
      const mm = x => (x * 1000).toFixed(1);
      throw new AnalysisError('not-known', `The wheels' size in this run does not fit the ${tyre} tyres: the ${off.join(' and ')} wheels roll on `
        + `${off.map(ax => `${mm(check[ax].measured)} mm`).join(' and ')} of radius, the car's data gives ${off.map(ax => `${mm(check[ax].data)} mm`).join(' and ')}, `
        + 'so how near a tyre is to its limit slip is not known for these tyres.');
    }
    const { n, t: T, slipAngle: SA, slipRatio: SR, wheelLoad: W } = run.cols;
    const lim = limitsOf(comp), tanLim = lim.angle.map(Math.tan);
    const wheel = new Float32Array(n * 4), axle = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, a = k >> 1;
        wheel[j] = W[j] > 0 ? Math.hypot(Math.tan(SA[j]) / tanLim[a], SR[j] / lim.ratio[a]) : NaN;
      }
    }
    // the box: a running sum of share x load and of load per axle over the records within half the box each way
    const half = SLIDE_SMOOTH_S / 2 + 1e-9, sum = new Float64Array(4); // front share x load, front load, rear ..., rear ...
    const count = [0, 0]; // tyres with a load in the window, per axle (a running sum of loads never gets back to exactly 0); a share that is not a number never enters
    const add = (i, s) => {
      for (let a = 0; a < 2; a++) {
        for (const k of [a * 2, a * 2 + 1]) {
          const l = W[i * 4 + k];
          if (l > 0 && Number.isFinite(wheel[i * 4 + k])) { sum[a * 2] += s * wheel[i * 4 + k] * l; sum[a * 2 + 1] += s * l; count[a] += s; }
        }
      }
    };
    let lo = 0, hi = 0; // the window is lo..hi-1
    for (let i = 0; i < n; i++) {
      while (hi < n && T[hi] <= T[i] + half) add(hi++, 1);
      while (T[lo] < T[i] - half) add(lo++, -1);
      for (let a = 0; a < 2; a++) {
        axle[i * 2 + a] = count[a] > 0 ? Math.max(0, sum[a * 2]) / sum[a * 2 + 1] : NaN;
      }
    }
    return { wheel, axle };
  });
}
