// What happens in a run, and where: jumps, landings, stop contact, bottoming out, hits, slides, lock-ups, wheelspin,
// spins and stalls, inside the stage: the run holds the stage's records alone (run.js), so an event is found on them
// only: one that began before the start (a launch's wheelspin) begins at the start, one that goes on after the finish ends
// there. The page's own detections give the ones the page shows (over the whole recording), so the
// page and the analysis name the same events: the timeline's marks (telemetry.js runMarks: air, bump stop, fully pressed
// stop, body hit) and the slides (telemetry.js slides, the page's list of them). Pure: no browser and no Node; each kind
// worked out once per run (run.memo).
//
// events(run, { kinds }) -> { events: [event], missing: [{ kind, why }] }: the kinds asked for (all of EVENT_KINDS when
//   none), each event { kind, from, to (records), x, y (m: place.js placeOf at `from`, NaN where it has none), time,
//   distance (along.js timeOf and distanceOf at `from`), seconds (the stage time from `from` to `to`), strength, unit, wheels
//   (of 'fl', 'fr', 'rl', 'rr'; [] for the whole car), launch (wheelspin only, true at the start line) }, in time order.
//   A kind this run cannot tell is in `missing`, with the reason; the others still answer.
//   - jump: every wheel without load (the four wheels' air marks at once) for AIR_S (0.03 s) or longer. from: the first
//     record in the air, to: the first one touching down. strength: the metres flown, from above (m).
//   - landing (needs the model): touching down after a jump. strength: the largest load of a wheel within LANDING_S
//     (0.3 s) after it, divided by that wheel's load at rest (its corner mass times g) (× at rest); from: touching down.
//   - stopContact, bottomingOut (need the model): the page's bump stop and fully pressed stop marks; the marks of
//     several wheels at once are one event. strength: how far the most pressed wheel's travel goes past where its
//     stop starts to touch (stopContact) or is fully pressed (bottomingOut) (mm).
//   - hit: the page's body hit marks (hits.js bodyHits: a push on the body that does not come through the tyres); wheels [].
//     touch: the number of its touch (touchesOf: hits whose starts are less than TOUCH_S after the end of the hit before
//     are one touch, as a car bouncing along a wall hits it several times). On a run with the tyres' forces recorded with
//     the full step: strength the speed change the hit gave the car (km/h; sorting and thinning go by it), duration (s),
//     speedBeforeKmh, speedChangeKmh, impulse (N s), meanForce (N, impulse / duration), peakForce (N), and pushedFrom
//     { word, angle, up } (pushWord) or, for a hit of several pushes, severalPushes: true. On any other run: strength the
//     largest push up (N), and the rest not known (hitsWhy says why).
//   - slide: the page's slides (telemetry.js allSlides, the stage's only): the ones its list shows (slides: 1 point or
//     more) and those that end with the car standing (failed, 0 points); slides under 1 point are not listed but count
//     in slidePoints. strength: the largest angle between where the
//     car points and where it goes (°); wheels []; points: the page's score of the slide; stopped: true for one that
//     ends with the car standing; kmh: the speed at its start, topKmh the highest in it; side: 'left' when the car's
//     nose points to the left of where it goes (the page's sideways chart puts its dot on the left: telemetry.js
//     slideAt's side summed over the slide's records is negative), else 'right': the car's side, not the corner's;
//     throttle, brake: the pedals' means over it by time, 0 to 1 (as grip.js unusedGrip takes them).
//   - lockUp, wheelspin (need the tyres' values): the slip ratio of a wheel with load (telemetry.js wheelHasLoad), with
//     its sign the same in both directions (telemetry.js wheelSlipRatio: a locked wheel sliding backwards is a lock-up,
//     never wheelspin), at LOCK_SLIP (-90 %) or less, or WHEELSPIN_SLIP (+50 %) or more, while the car is not in reverse
//     gear, at TRAVEL_KMH (5 km/h) or faster (neutral counts:
//     the game records it in every gear change, and on the recorded runs wheels lock in a downshift while braking); a lock-up also needs
//     the brake pedal at BRAKE_ON (5 %) or more. Wheelspin within LAUNCH_M (5 m) of the stage's start counts below
//     TRAVEL_KMH too (the launch from standing). Pieces of one wheel at most SLIP_JOIN_S (0.1 s) apart are one, kept when
//     SLIP_MIN_S (0.05 s) long or longer; the wheels' pieces that overlap are one event. strength: the largest slip of its
//     wheels (%: the slip ratio is the wheel's speed at its tread less the ground's speed, as a share of the ground's
//     speed). A wheelspin starting within LAUNCH_M of the stage's start at LAUNCH_KMH (12 km/h) or slower is the launch:
//     launch: true. Wheels that nearly stop the same way without the brake pedal are no lock-up (the handbrake is not in
//     the game's data): eventsAnswer's note counts them (lockedWithoutBrake).
//   - spin: the car moves backwards along where it points (telemetry.js slidePoints: ahead below 0, so more than 90°
//     from its path), at TRAVEL_KMH (5 km/h) or faster, for SPIN_MIN_S (0.1 s) or longer, in no record in reverse
//     gear. strength: the largest angle (°); wheels []. corners.js leaves a bend with a spin in it out.
//   - stall: the engine stops (isEngineRunning 0) while the stage clock runs; pieces at most STALL_JOIN_S (0.1 s)
//     apart are one. strength: null.
//   - limiter: not listed. The limiter is the car data's red line (the game's currentMaxRpm): in drive (clutch closed, no
//     gear change within 1 s) the revs stop within 1 % over it on all 26 recorded runs; they pass it, by up to a third,
//     only after a downshift while the clutch closes. shifts.js says which upshifts came right at the limiter.
//   - steeringReversal: the steering, after moving one way, turns back by REVERSAL_MIN (10 % of the game's
//     steering scale) or more, and from where that stops turns again the other way by REVERSAL_MIN or more. The points
//     where it turns are found with REVERSAL_MIN of slack (a turn counts once the steering has come back that far from the
//     farthest point); from: where it turned back, to: where it turned again; strength: how far it turned back (% of the
//     scale). Only the stage's records count, and the first turn needs a move into it, so a run's first move is none.
//     A hole of more than TRAVEL_HOLE_S (telemetry.js) in the recording ends the stretch looked at: the steering starts
//     afresh after it, so no reversal spans a hole.
//   - gearChange: the recorded gear leaves a gear (reverse or a forward gear, not neutral) and, after no more
//     than GEAR_NEUTRAL_MAX_S in neutral, is in another one. from: the first record out of the old gear, to: the first
//     one in the new; seconds: the time between them (0 when the game records no neutral between); strength: null;
//     fromGear, toGear: as the dashboard shows them (-1 reverse, 1 first); rpmLeft: the revs at the last record in the
//     old gear, rpmIn: at the first record in the new. Neutral and back into the same gear is no change.
// eventsAnswer(run, { kinds?, most? }, { cornerOf? }) -> the events tool's answer: the counts by kind, and at most `most`
//   (MOST_EVENTS) events; a longer list is thinned by strength (slides by points, as the page lists them), kind by kind in
//   turn, and the note says how many there are. With slides asked for or counted, slidePoints: the page's sideways score
//   of the stage (telemetry.js sidewaysScore) and how many slides under 1 point it holds that are not listed. cornerOf(run, from, to): a slide's corner (corners.js cornerHolding; given
//   by the caller, as corners.js reads this file). The kinds
//   of which a run has many (MANY_KINDS: steering reversals, gear changes) are counted always but listed only when their
//   kind is asked for.

import { AnalysisError } from './errors.js';
import { distanceOf, holesWhy, timeOf, weightsOf } from './along.js';
import { placeOf } from './place.js';
import { AIR_S, TRAVEL_HOLE_S, TRAVEL_KMH, allSlides, marks, runMarks, sidewaysScore, slideAt, slidePoints, slides, wheelHasLoad, wheelSlipRatio } from '../setups/telemetry.js';
import { bodyHits, fullStep, medianStep } from '../setups/hits.js';
import { bumpStopTravel } from '../setups/replay.js';
import { fixed } from './format.js';

export const EVENT_KINDS = Object.freeze(['jump', 'landing', 'stopContact', 'bottomingOut', 'hit', 'slide', 'lockUp', 'wheelspin', 'spin', 'stall', 'limiter',
  'steeringReversal', 'gearChange']);
export const MANY_KINDS = Object.freeze(['steeringReversal', 'gearChange']); // listed only when asked for (eventsAnswer)
export const LANDING_S = 0.3; // a landing's load: the largest within this long after touching down (s); on the recorded runs the peak comes 0.02 to 0.35 s after it, later only in a crash
export const LOCK_SLIP = -0.9; // a locked wheel: slip ratio at this or less (a locked wheel sits at -1 on the recorded runs)
export const WHEELSPIN_SLIP = 0.5; // a spinning wheel: slip ratio at this or more (4 to 5 times the slip at which the tyres grip most, 0.10 to 0.13)
export const SLIP_JOIN_S = 0.1; // pieces of one wheel's lock or spin at most this far apart are one (s)
export const SLIP_MIN_S = 0.05; // a lock or a spin of a wheel this long or longer counts (s); 0.03 s and less is a wheel touching down or a bump
export const LAUNCH_M = 5; // a wheelspin starting within this of the stage's start can be the launch (m); on the recorded runs it starts within 1 m
export const LAUNCH_KMH = 12; // ... when it starts at this speed or slower (km/h); on the recorded runs the launch's wheelspin starts under 12 km/h
export const BRAKE_ON = 0.05; // a lock-up needs the brake pedal at this or more (0 to 1); corners.js's braking too
export const SPIN_MIN_S = 0.1; // a spin: backwards along where the car points for this long or longer (s); a reset of the car shows 0.05 s
export const STALL_JOIN_S = 0.1; // a stall: the engine's stops at most this far apart are one (s); the flag flickers 0.01 to 0.02 s apart when it stalls
export const REVERSAL_MIN = 0.1; // a steering reversal: the least turn back and again (the game's steering scale, 1 = full)
export const GEAR_NEUTRAL_MAX_S = 1; // a gear change: at most this long in neutral between the two gears (s)
export const MOST_EVENTS = 100; // eventsAnswer: at most this many events unless asked otherwise
export const WHEELS = Object.freeze(['fl', 'fr', 'rl', 'rr']);

const LIMITER_WHY = 'Limiter hits are not listed. The limiter is the car data\'s red line: in drive the recorded revs stop within 1 % over '
  + 'it, and they pass it only after a downshift, while the clutch closes. The shifts tool says which upshifts came right at the limiter.';
const STALL_WHY = 'This run file does not keep whether the engine runs (an older run file), so stalls are not known.';
const PLURAL = { jump: 'jumps', landing: 'landings', stopContact: 'stop contacts', bottomingOut: 'times bottoming out', hit: 'hits', slide: 'slides',
  lockUp: 'lock-ups', wheelspin: 'wheelspins', spin: 'spins', stall: 'stalls', limiter: 'limiter hits', steeringReversal: 'steering reversals',
  gearChange: 'gear changes' };
const SINGULAR = { jump: 'jump', landing: 'landing', stopContact: 'stop contact', bottomingOut: 'time bottoming out', hit: 'hit', slide: 'slide',
  lockUp: 'lock-up', wheelspin: 'wheelspin', spin: 'spin', stall: 'stall', limiter: 'limiter hit', steeringReversal: 'steering reversal',
  gearChange: 'gear change' };
const G = 9.81;
const DEG = 180 / Math.PI;
const bad = text => new AnalysisError('bad-request', text);
// joined with commas, not format.js' quoted (a list of names for `list`): its messages list every kind, with no "or"
const quoted = list => list.map(k => `"${k}"`).join(', ');

/** The first record at or after time s (n when none). */
function recordAt(T, s) {
  let lo = 0, hi = T.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] < s - 1e-9) lo = m + 1; else hi = m; }
  return lo;
}

/** An event of the run: the shared fields from its records. */
function eventOf(run, kind, from, to, strength, unit, wheels, more = {}) {
  const T = timeOf(run), D = distanceOf(run), P = placeOf(run);
  return { kind, from, to, x: P.x[from], y: P.y[from], time: T[from], distance: D[from], seconds: T[to] - T[from], strength, unit, wheels, ...more };
}
const inStage = (run, i) => i >= run.from && i <= run.to;

/** A slide's fields beyond an event's (see the top of this file). */
function slideMore(run, s) {
  const { speedKmh: V, gas, brake } = run.cols, w = weightsOf(run);
  let top = -Infinity, side = 0, sw = 0, thr = 0, brk = 0;
  for (let i = s.from; i <= s.to; i++) {
    if (V[i] > top) top = V[i];
    side += slideAt(run.cols, i).side;
    sw += w[i]; thr += w[i] * gas[i]; brk += w[i] * brake[i];
  }
  return { points: s.score, stopped: s.failed, kmh: V[s.from], topKmh: top, side: side < 0 ? 'left' : 'right',
    throttle: sw > 0 ? thr / sw : Number.NaN, brake: sw > 0 ? brk / sw : Number.NaN };
}

/** Pieces [a, b] (records, b the first record after) of one test, joined across `join` s and kept when `least` s long. */
function piecesOf(run, on, join, least) {
  const { n, t } = run.cols, out = [];
  for (let i = 0; i < n;) {
    if (!on(i)) { i++; continue; }
    let j = i;
    while (j < n && on(j)) j++;
    const last = out[out.length - 1];
    if (last && t[i] - t[last.b] <= join + 1e-9) last.b = Math.min(j, n - 1);
    else out.push({ a: i, b: Math.min(j, n - 1) });
    i = j;
  }
  return out.filter(p => t[p.b] - t[p.a] >= least - 1e-9);
}

/** Pieces of several wheels that overlap, as one: [{ a, b, wheels: [w] }] in time order. */
function overlapping(perWheel) {
  const all = perWheel.flatMap((list, w) => list.map(p => ({ ...p, w }))).sort((p, q) => p.a - q.a);
  const out = [];
  for (const p of all) {
    const last = out[out.length - 1];
    if (last && p.a <= last.b) { last.b = Math.max(last.b, p.b); last.ws.add(p.w); } else out.push({ a: p.a, b: p.b, ws: new Set([p.w]) });
  }
  return out.map(p => ({ a: p.a, b: p.b, wheels: [...p.ws].sort() }));
}

/** The stage's knocks on the body, one per touch (touchesOf) or landing after a jump: [[[a, b], ...], ...], each knock the
 *  records of its hits ([first, last] of each) or of its touch-down ([b, b]). A touch and a landing (or two of either)
 *  whose starts are at most LANDING_S apart are one (a landing often hits the body as well). corners.js counts a knock in
 *  a corner when any of its spans lies in it, so a touch across a corner's edge counts in both corners. */
export function hitsAndLandings(run) {
  return run.memo('events:knocks', () => {
    const T = run.cols.t;
    const all = [...touchesOf(run).map(t => ({ at: t.from, spans: t.spans })), ...jumpsOf(run).map(j => ({ at: j.b, spans: [[j.b, j.b]] }))]
      .sort((p, q) => p.at - q.at), out = [];
    for (const k of all) {
      const last = out[out.length - 1];
      if (last && T[k.at] - T[last.at] <= LANDING_S + 1e-9) for (const s of k.spans) last.spans.push(s); // a loop: QuickJS takes 65,534 arguments at most
      else out.push({ at: k.at, spans: [...k.spans] });
    }
    return out.map(k => k.spans);
  });
}

/** The jumps of the stage: the four wheels' air marks at once, AIR_S or longer. -> [{ a, b }] records. */
function jumpsOf(run) {
  return run.memo('events:jumps', () => {
    const T = run.cols.t, air = marks(run.cols, null, null).filter(m => m.kind === 'air');
    const byWheel = [0, 1, 2, 3].map(w => air.filter(m => m.wheel === w));
    // the times all four wheels are in the air: the overlap of the four lists
    let spans = byWheel[0].map(m => [m.from, m.to]);
    for (const list of byWheel.slice(1)) {
      const next = [];
      for (const [a, b] of spans) for (const m of list) { const lo = Math.max(a, m.from), hi = Math.min(b, m.to); if (hi > lo) next.push([lo, hi]); }
      spans = next;
    }
    return spans.filter(([a, b]) => b - a >= AIR_S - 1e-9).map(([a, b]) => ({ a: recordAt(T, a), b: recordAt(T, b) })).sort((p, q) => p.a - q.a);
  });
}

/** The setup's steering rods (its toe), which move the stops' places, as the replay's setup holds them. */
const rodsOf = run => ({ front: run.given.setup.front.rod, rear: run.given.setup.rear.rod });

/** The page's marks of the run (runMarks), with this run's replay and the setup's rods. */
function pageMarks(run) {
  return run.memo('events:marks', () => runMarks(run.cols, run.replay.travel, run.car.axles, hitsOf(run), rodsOf(run)));
}
const hitsOf = run => run.memo('events:hits', () => bodyHits(run.cols));

export const TOUCH_S = 1; // a hit that starts less than this after the end of the hit before belongs to its touch (s)
const PUSH_WORDS = ['front', 'left front', 'left', 'left rear', 'rear', 'right rear', 'right', 'right front'];

/** The side a push came from as a word: "below" when it points 45 degrees up or more, "above" when 45 down or more, else
 *  one of PUSH_WORDS, 45 degrees each, centred on its angle seen from above (0 front, 90 left, 180 rear, -90 right). */
export function pushWord(angle, up) {
  if (up >= 45) return 'below';
  if (up <= -45) return 'above';
  return PUSH_WORDS[((Math.round(angle / 45) % 8) + 8) % 8];
}

/** Why a hit's side and speed change are not known in this run (the push up alone), or null when they are. */
export function hitsWhy(run) {
  const cols = run.cols;
  if (fullStep(cols)) return null;
  if (!cols.fx || !cols.fy) {
    return 'This run\'s file does not hold the tyres\' forces (an older app recorded it), so a hit is found from the push up on the car '
      + 'alone: the side it came from, its speed change and its force are not known.';
  }
  return `This run was recorded with ${fixed(1000 * medianStep(cols), 1)} ms between records, too far apart to tell a hit's side and speed change, `
    + 'so a hit is found from the push up on the car alone: the side it came from, its speed change and its force are not known.';
}

/** The stage's hits with their touch: [{ hit (hits.js), a, b (records: its mark's first and last), touch (1, 2, ...) }]. */
function stageHits(run) {
  return run.memo('events:stageHits', () => {
    const T = run.cols.t, out = [];
    let touch = 0, end = -Infinity;
    for (const hit of hitsOf(run)) {
      const a = recordAt(T, hit.from);
      if (!inStage(run, a)) continue;
      const start = hit.start ?? hit.from, last = hit.last !== undefined ? T[hit.last] : hit.to;
      if (!(start - end < TOUCH_S)) touch++;
      end = Math.max(end, last);
      out.push({ hit, a, b: Math.min(recordAt(T, hit.to), run.cols.n - 1), touch });
    }
    return out;
  });
}

/**
 * The stage's touches: [{ touch, from (record of its first hit), time (s of stage time there), hits, hardest, hardestFrom
 * (record of its first record), spans ([first, last] records of each hit) }], hardest the hit of the touch with the largest
 * speed change (with the tyres' forces) or the largest push up (without).
 */
export function touchesOf(run) {
  return run.memo('events:touches', () => {
    const out = [], T = timeOf(run);
    for (const h of stageHits(run)) {
      let t = out[out.length - 1];
      if (!t || t.touch !== h.touch) out.push((t = { touch: h.touch, from: h.a, time: T[h.a], hits: 0, hardest: h.hit, hardestFrom: h.a, spans: [] }));
      t.hits++;
      t.spans.push([h.hit.first ?? h.a, h.hit.last ?? h.b]);
      const size = x => x.speedChange ?? x.peak;
      if (size(h.hit) > size(t.hardest)) { t.hardest = h.hit; t.hardestFrom = h.a; }
    }
    return out;
  });
}

/** A hit's pushedFrom, or null for a hit of several pushes (or of the push up alone). */
const pushedFromOf = hit => (hit.direction ? { word: pushWord(hit.direction.angle, hit.direction.up), angle: hit.direction.angle, up: hit.direction.up } : null);

/** The spins of the stage (see the top of this file): [{ from, to, peak }] records and degrees. */
export function spins(run) {
  return run.memo('events:spins', () => {
    const { n, t: T, gear } = run.cols, pts = slidePoints(run.cols), count = pts.ahead.length, out = [];
    if (!n) return out;
    // each piece's first and last record
    const first = new Int32Array(count).fill(-1), last = new Int32Array(count).fill(-1);
    for (let i = 0; i < n; i++) {
      const p = Math.min(count - 1, Math.floor((T[i] - T[0]) / pts.step + 1e-9));
      if (first[p] < 0) first[p] = i;
      last[p] = i;
    }
    for (let p = 0; p < count;) {
      if (!(pts.ahead[p] < 0)) { p++; continue; }
      let q = p, peak = 0;
      for (; q < count && pts.ahead[q] < 0; q++) peak = Math.max(peak, Math.atan2(Math.abs(pts.side[q]), pts.ahead[q]) * DEG);
      let a = -1, b = -1;
      for (let k = p; k < q; k++) { if (first[k] >= 0 && a < 0) a = first[k]; if (last[k] >= 0) b = last[k]; }
      p = q;
      const to = Math.min(n - 1, b + 1); // the first record after it, as a mark's end
      if (a < 0 || T[to] - T[a] < SPIN_MIN_S - 1e-9) continue;
      let reverse = false;
      if (gear) for (let i = a; i <= b; i++) if (gear[i] === 0) { reverse = true; break; }
      if (!reverse) out.push({ from: a, to, peak });
    }
    return out;
  });
}

/** Each kind's events in the stage, or { why } when this run cannot tell them. */
const KINDS = {
  jump(run) {
    const P = placeOf(run);
    return jumpsOf(run).filter(j => inStage(run, j.a)).map(({ a, b }) => {
      const flown = Math.hypot(P.x[b] - P.x[a], P.y[b] - P.y[a]);
      return eventOf(run, 'jump', a, b, Number.isFinite(flown) ? flown : null, 'm', [...WHEELS]);
    });
  },
  landing(run) {
    if (!run.replay) return { why: run.why('model') ?? run.why('car') };
    const { t: T, wheelLoad: L, n } = run.cols, ax = run.car.axles;
    const rest = [ax.front, ax.front, ax.rear, ax.rear].map(a => a.cornerMass * G);
    return jumpsOf(run).filter(j => inStage(run, j.a)).map(({ b }) => {
      let most = 0;
      for (let i = b; i < n && T[i] - T[b] <= LANDING_S + 1e-9; i++) for (let w = 0; w < 4; w++) most = Math.max(most, L[i * 4 + w] / rest[w]);
      return eventOf(run, 'landing', b, b, most, '× at rest', [...WHEELS]);
    });
  },
  stopContact: run => stopEvents(run, 'stopContact', 'bump', 'bump'),
  bottomingOut: run => stopEvents(run, 'bottomingOut', 'end', 'bumpFull'),
  hit(run) {
    return stageHits(run).map(({ hit, a, b, touch }) => {
      if (hit.speedChange === undefined) return eventOf(run, 'hit', a, b, hit.peak, 'N', [], { touch });
      const kmh = hit.speedChange * 3.6, from = pushedFromOf(hit);
      return eventOf(run, 'hit', a, b, kmh, 'km/h', [], { touch, duration: hit.duration, speedBeforeKmh: hit.speedBefore, speedChangeKmh: kmh,
        impulse: hit.impulse, meanForce: hit.meanForce, peakForce: hit.peakForce, ...(from ? { pushedFrom: from } : { severalPushes: true }) });
    });
  },
  slide(run) {
    const listed = new Set(slides(run.cols, Infinity).map(s => s.from));
    return allSlides(run.cols).filter(s => inStage(run, s.from) && (listed.has(s.from) || s.failed))
      .map(s => eventOf(run, 'slide', s.from, s.to, s.peak, '°', [], slideMore(run, s)));
  },
  lockUp: run => slipEvents(run, 'lockUp', s => s <= LOCK_SLIP, true),
  wheelspin: run => slipEvents(run, 'wheelspin', s => s >= WHEELSPIN_SLIP),
  spin(run) {
    return spins(run).filter(s => inStage(run, s.from)).map(s => eventOf(run, 'spin', s.from, s.to, s.peak, '°', []));
  },
  stall(run) {
    const E = run.cols.isEngineRunning;
    if (!E) return { why: STALL_WHY };
    return piecesOf(run, i => E[i] === 0, STALL_JOIN_S, 0).filter(p => inStage(run, p.a)).map(p => eventOf(run, 'stall', p.a, p.b, null, null, []));
  },
  limiter: () => ({ why: LIMITER_WHY }),
  steeringReversal(run) {
    const S = run.cols.steerAngle, T = run.cols.t, out = [];
    // each stretch without a hole of more than TRAVEL_HOLE_S on its own: after a hole the steering starts
    // afresh, so no reversal joins the moves on the two sides of one
    for (let start = run.from; start <= run.to;) {
      let end = start;
      while (end < run.to && !(T[end + 1] - T[end] > TRAVEL_HOLE_S + 1e-9)) end++;
      // the points where the steering turns, with REVERSAL_MIN of slack: dir 0 until it has moved that far either way
      const turns = [];
      let dir = 0, hi = start, lo = start, far = start;
      for (let i = start; i <= end; i++) {
        const v = S[i];
        if (dir === 0) {
          if (v > S[hi]) hi = i;
          if (v < S[lo]) lo = i;
          if (S[hi] - S[lo] >= REVERSAL_MIN) { turns.push(Math.min(hi, lo)); dir = hi > lo ? 1 : -1; far = Math.max(hi, lo); }
        } else if (dir * (v - S[far]) > 0) far = i;
        else if (dir * (S[far] - v) >= REVERSAL_MIN) { turns.push(far); dir = -dir; far = i; }
      }
      // the first point is where the first move began, not a turn: from the second on, each to the next
      for (let k = 1; k + 1 < turns.length; k++) {
        out.push(eventOf(run, 'steeringReversal', turns[k], turns[k + 1], Math.abs(S[turns[k + 1]] - S[turns[k]]) * 100, '%', []));
      }
      start = end + 1;
    }
    return out;
  },
  gearChange(run) {
    const { n, t: T, gear: g, rpms } = run.cols, NEUTRAL = 1, out = [];
    for (let i = 1; i < n; i++) {
      if (g[i] === g[i - 1] || g[i - 1] === NEUTRAL) continue;
      let j = i;
      while (j < n && g[j] === NEUTRAL) j++;
      if (j < n && g[j] !== g[i - 1] && T[j] - T[i] <= GEAR_NEUTRAL_MAX_S + 1e-9 && inStage(run, i)) {
        out.push(eventOf(run, 'gearChange', i, j, null, null, [], { fromGear: g[i - 1] - 1, toGear: g[j] - 1, rpmLeft: rpms[i - 1], rpmIn: rpms[j] }));
      }
      i = Math.max(i, j - 1);
    }
    return out;
  },
};

/** The page's stop marks of one kind as events: strength the most travel past the stop of its wheels (mm). */
function stopEvents(run, kind, mark, stop) {
  if (!run.replay) return { why: run.why('model') ?? run.why('car') };
  const T = run.cols.t, n = run.cols.n, ax = run.car.axles;
  const rods = rodsOf(run), at = { front: ax.front.stopTravels(rods.front)[stop], rear: ax.rear.stopTravels(rods.rear)[stop] };
  const travel = run.memo('events:stopTravel', () => bumpStopTravel(run.replay.travel, ax));
  const list = pageMarks(run).filter(m => m.kind === mark);
  const perWheel = [0, 1, 2, 3].map(w => list.filter(m => m.wheel === w).map(m => ({ a: recordAt(T, m.from), b: Math.min(n - 1, recordAt(T, m.to)) })));
  return overlapping(perWheel).filter(p => inStage(run, p.a)).map(p => {
    let most = 0;
    for (const w of p.wheels) {
      const s = at[w < 2 ? 'front' : 'rear'];
      for (let i = p.a; i <= p.b; i++) most = Math.max(most, (travel[i * 4 + w] - s) * 1000);
    }
    return eventOf(run, kind, p.a, p.b, most, 'mm', p.wheels.map(w => WHEELS[w]));
  });
}

/** Each wheel's pieces [{ a, b }] of a lock-up or wheelspin (see the top of this file), over the stage; brake: true for
 *  a lock-up, which needs the brake pedal, false for the same without it (the handbrake's), null for wheelspin. */
function slipPieces(run, kind, on, brake) {
  const { wheelLoad: L, speedKmh: V, gear: G, brake: B } = run.cols, R = wheelSlipRatio(run.cols), D = distanceOf(run);
  const REVERSE = 0;
  // not in reverse gear (neutral counts: the game shows it in every gear change, and a downshift while braking is where
  // wheels lock), moving, and, for wheelspin near the start, from standing; the direction is each wheel's own (R)
  const moving = i => G[i] !== REVERSE && (V[i] >= TRAVEL_KMH || (kind === 'wheelspin' && D[i] <= LAUNCH_M));
  const pedal = brake === null ? () => true : brake ? i => B[i] >= BRAKE_ON : i => !(B[i] >= BRAKE_ON);
  return [0, 1, 2, 3].map(w => piecesOf(run, i => wheelHasLoad(L[i * 4 + w]) && on(R[i * 4 + w]) && moving(i) && pedal(i), SLIP_JOIN_S, SLIP_MIN_S));
}

/** Each wheel's lock-ups (the lockUp events' own pieces, before they are joined across wheels and kept by where
 *  they start), over the stage: [[{ a, b (the first record after) }] x 4]. Needs the tyres' values. */
export function lockUpPieces(run) {
  run.need('tyres');
  return run.memo('events:lockUpPieces', () => slipPieces(run, 'lockUp', s => s <= LOCK_SLIP, true));
}

/** Each wheel's wheelspin pieces, over the stage, as lockUpPieces. Needs the tyres' values. */
export function wheelspinPieces(run) {
  run.need('tyres');
  return run.memo('events:wheelspinPieces', () => slipPieces(run, 'wheelspin', s => s >= WHEELSPIN_SLIP, null));
}

/** The wheels' lock-ups or wheelspin (see the top of this file); brake: true for a lock-up, which needs the brake pedal, or
 *  false for the same without it (the handbrake's). */
function slipEvents(run, kind, on, brake = null) {
  const why = run.why('tyres');
  if (why) return { why };
  const { wheelLoad: L, speedKmh: V } = run.cols, R = wheelSlipRatio(run.cols), D = distanceOf(run);
  const perWheel = kind === 'lockUp' && brake === true ? lockUpPieces(run) : kind === 'wheelspin' ? wheelspinPieces(run) : slipPieces(run, kind, on, brake);
  const out = [];
  for (const p of overlapping(perWheel)) {
    const a = p.a;
    if (!inStage(run, a)) continue;
    let most = 0;
    for (const w of p.wheels) for (let i = p.a; i < p.b; i++) if (wheelHasLoad(L[i * 4 + w]) && on(R[i * 4 + w])) most = Math.max(most, Math.abs(R[i * 4 + w]) * 100);
    const launch = kind === 'wheelspin' && D[a] <= LAUNCH_M && V[p.a] <= LAUNCH_KMH ? { launch: true } : {};
    out.push(eventOf(run, kind, a, p.b, most, '%', p.wheels.map(w => WHEELS[w]), launch));
  }
  return out;
}

/** How many times wheels nearly stopped as in a lock-up, but without the brake pedal (the handbrake, which the game does
 *  not send): null when the run lacks the tyres' values. */
export function lockedWithoutBrake(run) {
  return run.memo('events:lockedWithoutBrake', () => {
    const r = slipEvents(run, 'lockUp', s => s <= LOCK_SLIP, false);
    return Array.isArray(r) ? r.length : null;
  });
}

/** The kinds asked for: a list of EVENT_KINDS, else bad-request. */
function kindsOf(kinds) {
  if (kinds === undefined || kinds === null) return EVENT_KINDS;
  if (!Array.isArray(kinds) || !kinds.length) throw bad(`"kinds" is a list of the kinds of event: ${quoted(EVENT_KINDS)}.`);
  const unknown = kinds.filter(k => !EVENT_KINDS.includes(k));
  if (unknown.length) throw bad(`${quoted(unknown.map(String))} ${unknown.length === 1 ? 'is not a kind' : 'are not kinds'} of event; the kinds are ${quoted(EVENT_KINDS)}.`);
  return EVENT_KINDS.filter(k => kinds.includes(k));
}

/** The run's events of the kinds asked for (see the top of this file). */
export function events(run, { kinds } = {}) {
  const asked = kindsOf(kinds), list = [], missing = [];
  if (holesWhy(run)) return { events: list, missing: asked.map(kind => ({ kind, why: holesWhy(run) })) };
  for (const kind of asked) {
    const r = run.memo(`events:${kind}`, () => KINDS[kind](run));
    // a loop, not push(...r): QuickJS takes 65,534 arguments at most, and a kind can have more events
    if (Array.isArray(r)) { for (const e of r) list.push(e); } else missing.push({ kind, why: r.why });
  }
  list.sort((a, b) => a.from - b.from || EVENT_KINDS.indexOf(a.kind) - EVENT_KINDS.indexOf(b.kind));
  return { events: list, missing };
}

const STRENGTH_DIGITS = { m: 1, '× at rest': 2, mm: 1, N: 0, '°': 1, '%': 1, 'km/h': 1 };
// what `strength` is for each kind, with its unit and sign, for the answer's units
const STRENGTH_TEXT = {
  jump: 'm: the metres flown, measured from above; never negative',
  landing: '× at rest: the largest load of a wheel within 0.3 s of touching down, over that wheel\'s load at rest; never negative',
  stopContact: 'mm: how far the most pressed wheel\'s travel goes past where its bump stop starts to touch; never negative',
  bottomingOut: 'mm: how far the most pressed wheel\'s travel goes past where its bump stop is fully pressed; never negative',
  slide: '°: the largest angle between where the car points and where it goes, 0 to 90',
  lockUp: '%: the size of the largest slip of its wheels, without its sign (the slip ratio of a locked wheel is negative); never over 100',
  wheelspin: '%: the largest slip of its wheels; positive, as the slip ratio of a spinning wheel',
  spin: '°: the largest angle between where the car points and where it goes, over 90',
  stall: 'none: null',
  steeringReversal: '%: how far the steering turned back, as a share of the game\'s steering scale; never negative',
  gearChange: 'none: null',
};
export const NOT_LISTED_TEXT = 'Slides under 1 point are not listed (the page\'s list leaves them out) but count in the total.';
export const SLIDE_COUNT_TEXT = 'the number of slides listed by events, those that ended with the car standing (stopped, 0 points) included, which the page\'s list leaves out';
// a slide's fields, for the answer's units (slides asked for or counted)
const SLIDE_UNITS = Object.freeze({
  points: 'the page\'s score of the slide (its list shows it rounded); 0 with stopped',
  stopped: 'true: the car stands (under 5 km/h) within 1 s of the slide\'s end, inside the stage, so the slide scores 0',
  kmh: 'km/h at the slide\'s start', topKmh: 'km/h, the highest in the slide',
  corner: 'the corner holding most of the slide\'s time, by its number in corners; null when most of it lies in none',
  side: 'left: the car\'s nose points to the left of where it goes (the dot of the page\'s sideways chart on the left); right: the other way. '
    + 'It is the car\'s side, not the corner\'s: a swing the other way before the turn gives the other side',
  throttle: '%, the mean over the slide by time', brake: '%, the mean over the slide by time',
  slidePoints: 'total: the sum of every slide\'s points, the page\'s sideways score (shown there rounded); null when under 100 m of the stage were driven. '
    + `${NOT_LISTED_TEXT} notListed: how many slides that is`,
  'counts.slide': SLIDE_COUNT_TEXT,
});
/** The run's slide points: { total, notListed, text }; notListed: the stage's slides that are neither in the page's
 *  list (under 1 point) nor failed, so not listed by the events tool, though their points count in the total. */
export function slidePointsOf(run) {
  const score = sidewaysScore(run.cols), listed = new Set(slides(run.cols, Infinity).map(s => s.from));
  const notListed = allSlides(run.cols).filter(s => !s.failed && !listed.has(s.from)).length;
  return { total: score ? fixed(score.total, 1) : null, notListed, text: SLIDE_POINTS_TEXT };
}
export const SLIDE_POINTS_TEXT = 'Each sideways metre counts once at a slide angle of 10 degrees and twice at 20, less when the angle goes up and '
  + 'down more than once; only the stage counts.';
const counted = (n, kind) => `${n} ${n === 1 ? SINGULAR[kind] : PLURAL[kind]}`;

// the hits: what a touch is, and the notes an answer with a hit or a touch gives once
export const TOUCH_TEXT = `A touch is a hit with the hits whose starts are less than ${TOUCH_S} s after the end of the hit before: a car bouncing `
  + 'along a wall or a bank hits it several times in one touch, so count the touches, not the hits.';
// with a hit's side or a touch's: the friction in the push, and what is not known
export const HIT_FRICTION = 'A hit\'s push holds the friction too, so a wall straight at the car\'s left side reads as a push from the left front, '
  + 'and a front corner at speed can read as front. What was hit is not known, nor where on the body.';
const HIT_BOUNCE = 'A car can bounce back off what it hit, so a speed change can be larger than the speed before: 30 km/h before and 40 km/h '
  + 'of change means it left at 10 km/h the other way.';
/** The notes an answer that lists a hit with its forces gives besides HIT_FRICTION: peakForce and this run's step, the bounce. */
export function hitNotes(run) {
  return [`peakForce depends on the ${fixed(1000 * medianStep(run.cols), 1)} ms between two records of this run and can be higher in truth; `
    + 'meanForce and speedChangeKmh are the ones to compare.', HIT_BOUNCE];
}
/** strength's unit text for a hit, for this run's case (with the side and speed change, or the push up alone). */
export function hitStrengthText(run) {
  return hitsWhy(run) ? 'N: the largest push up on the body, to 3 significant digits; never negative'
    : 'km/h: the speed change the hit gave the car (speedChangeKmh); never negative';
}
// a hit's fields, for the answer's units (those the listed hits hold)
export const HIT_UNITS = Object.freeze({
  touch: 'the number of the touch the hit belongs to (touches)',
  duration: 's, the hit\'s own length, from the record before its first to its last: the time its impulse and meanForce go with (seconds is the '
    + 'length of its mark on the page, which starts 0.02 s before the hit and ends 0.02 s after it)',
  speedBeforeKmh: 'km/h, the car\'s speed just before the hit',
  speedChangeKmh: 'km/h, the change of the car\'s speed the hit alone gave it (its impulse over the car\'s mass, the mass worked out from the run '
    + 'itself); what the speedometer shows differs, as the tyres work at the same time',
  impulse: 'N s, the push over the hit\'s time', meanForce: 'N, the impulse over the duration: the force spread evenly over the hit\'s time',
  peakForce: 'N, the largest push in one record',
  pushedFrom: 'the side the push came from: angle in degrees seen from above (0 from the front, 90 from the left, 180 from the rear, -90 from the '
    + 'right), up how many degrees the push points up (negative: down), word: "below" from 45 degrees up, "above" from 45 degrees down, else '
    + 'front, left front, left, left rear, rear, right rear, right or right front (45 degrees each)',
  severalPushes: 'true: the push turned during the hit, from more than one side, so no one side is right for it and pushedFrom is not given; '
    + 'its impulse and speed change are the size of the sum of its pushes',
});
const TOUCH_SEVERAL = 'severalPushes: that hit was pushed from more than one side, so the touch has no side here; events lists every hit of the '
  + 'touch with its own.';
const TOUCH_HARDEST_AT = 'hardestAt: the time of its hardest hit (s from the stage\'s start), given when that is not its first hit.';

/** What the touches (touchesAnswer) hold, for this run's case and only the keys they have. */
export function touchesText(run, touches) {
  const has = k => touches.some(t => k in t), parts = [TOUCH_TEXT];
  if (hitsWhy(run)) parts.push('Each: its number, the time of its first hit (s from the stage\'s start), how many hits, and largestPushUp: the largest '
    + 'push up on the body in its hits (N, 3 significant digits).');
  else {
    parts.push(`Each: its number, the time of its first hit (s from the stage's start), how many hits, and its hardest hit's speedChangeKmh${
      has('pushedFrom') ? ' and pushedFrom (as a hit\'s)' : ''}; speed changes are not added up, as they point different ways.`);
    if (has('severalPushes')) parts.push(TOUCH_SEVERAL);
  }
  if (has('hardestAt')) parts.push(TOUCH_HARDEST_AT);
  return parts.join(' ');
}

/** The touches of the run, as the answers list them (touchesOf). */
export function touchesAnswer(run) {
  const T = timeOf(run);
  return touchesOf(run).map(t => {
    const h = t.hardest, from = pushedFromOf(h), out = { touch: t.touch, time: fixed(t.time, 3), hits: t.hits };
    const at = t.hardestFrom !== t.from ? { hardestAt: fixed(T[t.hardestFrom], 3) } : {};
    if (h.speedChange === undefined) return { ...out, ...at, largestPushUp: sig3(h.peak) };
    return { ...out, ...at, speedChangeKmh: fixed(h.speedChange * 3.6, 1), ...(from ? { pushedFrom: roundedFrom(from) } : { severalPushes: true }) };
  });
}

/**
 * What goes with the touches wherever they are shown (the events tool, run_overview): note, the friction note or, on a run
 * whose hits have no side, hitsWhy; text, touchesText; pushedFrom, its unit when a touch holds one (else null).
 */
export function touchesWords(run, touches) {
  return { note: hitsWhy(run) ?? HIT_FRICTION, text: touchesText(run, touches),
    pushedFrom: touches.some(t => t.pushedFrom) ? HIT_UNITS.pushedFrom : null };
}
const sig3 = v => (Number.isFinite(v) ? Number(v.toPrecision(3)) : null);
const roundedFrom = f => ({ word: f.word, angle: fixed(f.angle, 0), up: fixed(f.up, 0) });

/** The events tool's answer (see the top of this file). */
export function eventsAnswer(run, request = {}, { cornerOf } = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw bad('A question about events is { "kinds": [...], "most": n }, both optional.');
  const extra = Object.keys(request).filter(k => k !== 'kinds' && k !== 'most');
  if (extra.length) throw bad(`A question about events takes "kinds" and "most" only, not ${quoted(extra)}.`);
  const most = request.most ?? MOST_EVENTS;
  if (!Number.isInteger(most) || most < 1) throw bad('"most" is how many events to list at most, a whole number from 1.');
  const { events: found, missing } = events(run, { kinds: request.kinds });
  const counts = {};
  for (const k of kindsOf(request.kinds)) if (!missing.some(m => m.kind === k)) counts[k] = 0;
  for (const e of found) counts[e.kind]++;
  // the kinds a run has many of: counted, listed only when asked for
  const all = request.kinds ? found : found.filter(e => !MANY_KINDS.includes(e.kind));
  // thinned: the strongest of each kind in turn (a stall by its length), until `most`
  let shown = all;
  if (all.length > most) {
    const rank = e => (e.kind === 'slide' ? e.points : e.strength ?? e.seconds); // slides by their points, as the page lists them
    const byKind = EVENT_KINDS.map(k => all.filter(e => e.kind === k).sort((a, b) => rank(b) - rank(a) || a.from - b.from));
    const keep = new Set();
    for (let r = 0; keep.size < most; r++) for (const list of byKind) if (r < list.length && keep.size < most) keep.add(list[r]);
    shown = all.filter(e => keep.has(e));
  }
  const notes = [];
  const unlisted = request.kinds ? [] : MANY_KINDS.filter(k => counts[k]);
  if (unlisted.length) {
    notes.push(`${unlisted.map(k => counted(counts[k], k)).join(' and ')} ${unlisted.length === 1 && counts[unlisted[0]] === 1 ? 'is' : 'are'} counted `
      + 'but not listed; ask for their kind to list them.');
  }
  if (shown.length < all.length) {
    const slidesCut = all.filter(e => e.kind === 'slide').length > shown.filter(e => e.kind === 'slide').length;
    notes.push(`This run has ${all.length} events to list (${EVENT_KINDS.filter(k => counts[k] && !unlisted.includes(k)).map(k => counted(counts[k], k)).join(', ')}); the ${shown.length} `
      + `strongest are listed, kind by kind in turn${slidesCut ? ' (slides: the most points)' : ''}.`);
  }
  const handbrake = kindsOf(request.kinds).includes('lockUp') ? lockedWithoutBrake(run) : null;
  const slidesCounted = kindsOf(request.kinds).includes('slide') && !missing.some(m => m.kind === 'slide');
  if (handbrake) {
    notes.push(`Wheels nearly stopped ${handbrake === 1 ? '1 time' : `${handbrake} times`} without the brake pedal; these are not listed as lock-ups: `
      + 'the handbrake is not in the game\'s data, so whether it was pulled is not known.');
  }
  // the hits: their touches beside their count, with the friction note (or why there is no side); the forces' notes once
  // when a hit with them is listed
  const hitsCounted = (counts.hit ?? 0) > 0, hitShown = shown.some(e => e.kind === 'hit');
  const touches = hitsCounted ? touchesAnswer(run) : null, words = touches ? touchesWords(run, touches) : null;
  if (hitsCounted) {
    notes.push(`${counted(counts.hit, 'hit')} in ${touches.length === 1 ? '1 touch' : `${touches.length} touches`} (touches says what a touch is).`, words.note);
    if (hitShown && !hitsWhy(run)) notes.push(...hitNotes(run));
  }
  if (run.why('stage')) notes.push(run.why('stage'));
  if (run.stageNote) notes.push(run.stageNote);
  const listed = shown.map(e => ({
    kind: e.kind, x: fixed(e.x, 1), y: fixed(e.y, 1), time: fixed(e.time, 3), distance: fixed(e.distance, 1), seconds: fixed(e.seconds, 3),
    strength: e.strength === null ? null : e.kind === 'hit' && e.unit === 'N' ? sig3(e.strength) : fixed(e.strength, STRENGTH_DIGITS[e.unit] ?? 2), unit: e.unit, wheels: e.wheels, ...(e.launch ? { launch: true } : {}),
    ...(e.kind === 'gearChange' ? { fromGear: e.fromGear, toGear: e.toGear, rpmLeft: fixed(e.rpmLeft, 0), rpmIn: fixed(e.rpmIn, 0) } : {}),
    ...(e.kind === 'hit' ? { touch: e.touch, ...(e.unit === 'km/h' ? {
      duration: fixed(e.duration, 3), speedBeforeKmh: fixed(e.speedBeforeKmh, 1), speedChangeKmh: fixed(e.speedChangeKmh, 1), impulse: sig3(e.impulse),
      meanForce: sig3(e.meanForce), peakForce: sig3(e.peakForce), ...(e.pushedFrom ? { pushedFrom: roundedFrom(e.pushedFrom) } : { severalPushes: true }),
    } : {}) } : {}),
    ...(e.kind === 'slide' ? {
      points: fixed(e.points, 1), ...(e.stopped ? { stopped: true } : {}), kmh: fixed(e.kmh, 1), topKmh: fixed(e.topKmh, 1),
      ...(cornerOf ? { corner: cornerOf(run, e.from, e.to) } : {}), side: e.side, throttle: fixed(100 * e.throttle, 0), brake: fixed(100 * e.brake, 0),
    } : {}),
  }));
  // the hits' fields: the units of those the listed hits hold, and of the touches
  const hitKeys = new Set(listed.filter(e => e.kind === 'hit').flatMap(e => Object.keys(e)));
  const hitUnits = hitsCounted ? { ...Object.fromEntries(Object.entries(HIT_UNITS).filter(([k]) => hitKeys.has(k))), touches: words.text,
    ...(words.pushedFrom ? { pushedFrom: words.pushedFrom } : {}) } : {};
  return {
    run: run.name, ...(slidesCounted ? { slidePoints: slidePointsOf(run) } : {}), counts, ...(touches ? { touches } : {}),
    events: listed,
    missing,
    units: { x: 'm', y: 'm', time: 's from the stage\'s start', distance: 'm from the stage\'s start', seconds: 's',
      strength: Object.fromEntries(kindsOf(request.kinds).filter(k => STRENGTH_TEXT[k] || k === 'hit').map(k => [k, k === 'hit' ? hitStrengthText(run) : STRENGTH_TEXT[k]])),
      ...(slidesCounted ? SLIDE_UNITS : {}), ...hitUnits },
    ...(notes.length ? { note: notes.join(' ') } : {}),
  };
}
