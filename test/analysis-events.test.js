// The events of a run (js/analysis/events.js): jumps, landings, stop contact, bottoming out, hits, slides,
// lock-ups, wheelspin, spins, stalls and the limiter, inside the stage; the page's own detections (telemetry.js marks,
// hits.js bodyHits, slides) give the ones the page shows, so the page and the analysis name the same events. On made-up runs
// (testlib/analysisRun.js), some with columns changed, never on the player's runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { EVENT_KINDS, events, eventsAnswer } from '../js/analysis/events.js';
import { distanceOf, timeOf } from '../js/analysis/along.js';
import { placeOf } from '../js/analysis/place.js';
import { allSlides, runMarks, sidewaysScore, slideAt, slides } from '../js/setups/telemetry.js';
import { bodyHits } from '../js/setups/hits.js';
import { cornerHolding } from '../js/analysis/corners.js';
import { weightsOf } from '../js/analysis/along.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';
import { measurement } from '../js/analysis/measurements.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const throwsCode = (fn, code, what, says = []) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, `${what}: ${e.message}`);
  for (const s of [says].flat()) assert.ok(e.message.includes(s), `${what}: "${e.message}" names ${s}`);
  return true;
});
function edited(opts, edit) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}
const of = (list, kind) => list.filter(e => e.kind === kind);
/** Every record whose time lies in [a, b) s gets fn(cols, i). */
const during = (cols, a, b, fn) => { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i); };

test('the made-up run\'s jump: one, all four wheels, 0.5 s in the air, 10 m flown, where and when it begins', () => {
  const made = madeRun(), run = open(made), K = made.known;
  const { events: list } = events(run);
  const jumps = of(list, 'jump');
  assert.equal(jumps.length, 1, JSON.stringify(jumps));
  const j = jumps[0];
  assert.deepEqual(j.wheels, ['fl', 'fr', 'rl', 'rr']);
  near(j.seconds, K.jump.seconds, 0.004, 'seconds');
  near(j.strength, K.jump.seconds * 20, 0.05, 'metres flown, on the ground from above');
  assert.equal(j.unit, 'm');
  const T = timeOf(run), D = distanceOf(run), P = placeOf(run);
  near(j.time, T[j.from], 1e-9, 'time');
  near(run.cols.t[j.from], K.jump.from, 0.004, 'take-off');
  near(j.distance, D[j.from], 1e-9, 'distance');
  near(j.x, P.x[j.from], 1e-9, 'x');
  near(j.y, P.y[j.from], 1e-9, 'y');
});

test('the landing: the largest wheel load within 0.3 s of touching down, times that wheel\'s load at rest; only with the model', () => {
  const made = madeRun(), run = open(made);
  const lands = of(events(run).events, 'landing');
  assert.equal(lands.length, 1);
  near(lands[0].strength, 1 + made.known.landing.g, 0.02, 'loads 1 + the landing\'s g times at rest');
  assert.equal(lands[0].unit, '× at rest');
  near(run.cols.t[lands[0].from], made.known.landing.from, 0.004, 'touching down');
  // no setup in the file: no model, so no landing; the jump is still there
  const bare = open(madeRun({ setup: null }));
  const r = events(bare);
  assert.equal(of(r.events, 'landing').length, 0);
  assert.equal(of(r.events, 'jump').length, 1);
  const why = r.missing.find(m => m.kind === 'landing');
  assert.ok(why && why.why === bare.why('model'), JSON.stringify(r.missing));
  for (const k of ['stopContact', 'bottomingOut']) assert.ok(r.missing.some(m => m.kind === k), k);
});

test('stop contact, bottoming out and hits are the page\'s own marks (telemetry.js runMarks, hits.js bodyHits), inside the stage', () => {
  // the made-up landing pressed harder: every wheel 4 times its load at rest and its spring far in, so the stops are met
  const made = edited({}, (cols, K) => during(cols, K.landing.from, K.landing.to, i => {
    for (let w = 0; w < 4; w++) { cols.wheelLoad[i * 4 + w] *= 4; cols.suspensionTravel[i * 4 + w] += 0.08; }
  }));
  const run = open(made), { events: list } = events(run);
  const page = runMarks(run.cols, run.replay.travel, run.car.axles, bodyHits(run.cols),
    { front: run.given.setup.front.rod, rear: run.given.setup.rear.rod });
  const T = run.cols.t, inStage = m => m.from >= T[run.from] && m.from <= T[run.to];
  // a mark's first record: an event starts there (a hit's mark starts HIT_PAD_S before its first record, between two records)
  const first = m => T.findIndex(t => t >= m.from - 1e-9);
  for (const [kind, mark] of [['stopContact', 'bump'], ['bottomingOut', 'end'], ['hit', 'hit']]) {
    const marks = page.filter(m => m.kind === mark && inStage(m));
    const ev = of(list, kind);
    // every mark of the page lies in one event of that kind, with its wheel
    for (const m of marks) {
      const e = ev.find(x => x.from <= first(m) && x.to >= first(m));
      assert.ok(e, `${kind}: the page's mark at ${m.from}`);
      if (m.wheel >= 0) assert.ok(e.wheels.includes(['fl', 'fr', 'rl', 'rr'][m.wheel]), `${kind}: wheel ${m.wheel}`);
    }
    for (const e of ev) assert.ok(marks.some(m => e.from <= first(m) && e.to >= first(m)), `${kind}: an event the page does not show`);
  }
  assert.ok(of(list, 'stopContact').length >= 1, 'the stops are met');
  // the loads pressed harder than the landing needs: the tyres push the body more than its movement shows, a hit
  assert.ok(of(list, 'hit').length >= 1, 'a hit');
  for (const e of of(list, 'stopContact')) assert.equal(e.unit, 'mm');
});

test('slides are the page\'s (telemetry.js slides), with their largest angle', () => {
  // the car's nose turned 25 degrees away from its path for 1 s on the straight after the corner
  const made = edited({}, (cols, K) => during(cols, K.corner.to + 0.3, K.corner.to + 1.3, i => { cols.heading[i] -= 25 * Math.PI / 180; }));
  const run = open(made), list = of(events(run).events, 'slide'), page = slides(run.cols, Infinity).filter(s => s.from >= run.from && s.from <= run.to);
  assert.equal(list.length, page.length);
  assert.ok(list.length >= 1);
  list.forEach((e, k) => { const p = page.slice().sort((a, b) => a.from - b.from)[k]; assert.equal(e.from, p.from); assert.equal(e.to, p.to); near(e.strength, p.peak, 1e-9, 'peak'); });
  assert.equal(list[0].unit, '°');
  assert.deepEqual(list[0].wheels, []);
});

/** The made-up run with the nose turned `deg` degrees away from the path (positive: to the left) from a to b s. */
const turned = (pieces, edit = () => {}) => edited({}, (cols, K) => {
  for (const [a, b, deg] of pieces(K)) during(cols, a, b, i => { cols.heading[i] -= deg * Math.PI / 180; });
  edit(cols, K);
});
const cornerOf = (run, from, to) => cornerHolding(run, from, to).corner;

test('a slide gives the page\'s points, its speeds, corner, side and pedals; slidePoints is the page\'s total, at the top', () => {
  const made = turned(K => [[K.corner.to + 0.3, K.corner.to + 1.3, 25]]), run = open(made);
  const a = eventsAnswer(run, { kinds: ['slide'] }, { cornerOf });
  assert.equal(Object.keys(a)[1], 'slidePoints', 'at the top');
  assert.deepEqual(a.slidePoints, { total: Number(sidewaysScore(run.cols).total.toFixed(1)), notListed: 0,
    text: 'Each sideways metre counts once at a slide angle of 10 degrees and twice at 20, less when the angle goes up and down more than once; only the stage counts.' });
  const [e] = a.events, [s] = events(run, { kinds: ['slide'] }).events, page = allSlides(run.cols).find(x => x.from === s.from);
  assert.equal(e.points, Number(page.score.toFixed(1)));
  assert.ok(e.points >= 1);
  assert.equal('stopped' in e, false);
  const { speedKmh: V, gas, brake } = run.cols, w = weightsOf(run);
  let top = 0, sw = 0, thr = 0, brk = 0, side = 0;
  for (let i = s.from; i <= s.to; i++) { top = Math.max(top, V[i]); sw += w[i]; thr += w[i] * gas[i]; brk += w[i] * brake[i]; side += slideAt(run.cols, i).side; }
  assert.equal(e.kmh, Number(V[s.from].toFixed(1)));
  assert.equal(e.topKmh, Number(top.toFixed(1)));
  assert.equal(e.throttle, Math.round(100 * thr / sw));
  assert.equal(e.brake, Math.round(100 * brk / sw));
  // the nose turned to the left of the path: the car goes to the right of it, the page's dot on the left
  assert.ok(side < 0);
  assert.equal(e.side, 'left');
  assert.equal(e.corner, cornerHolding(run, s.from, s.to).corner);
  assert.equal(e.strength, Number(page.peak.toFixed(1)));
  for (const k of ['points', 'stopped', 'kmh', 'topKmh', 'corner', 'side', 'throttle', 'brake', 'slidePoints', 'counts.slide']) assert.equal(typeof a.units[k], 'string', k);
  // the nose to the right: right
  const right = open(turned(K => [[K.corner.to + 0.3, K.corner.to + 1.3, -25]]));
  assert.equal(eventsAnswer(right, { kinds: ['slide'] }).events[0].side, 'right');
  // without the slides asked for: no slidePoints; without a cornerOf: no corner
  assert.equal('slidePoints' in eventsAnswer(run, { kinds: ['jump'] }), false);
  assert.equal('corner' in eventsAnswer(run, { kinds: ['slide'] }).events[0], false);
});

test('a slide that ends with the car standing is listed with 0 points and stopped; the list thinned keeps the most points', () => {
  // the car stands (2 km/h) 0.2 s after the slide's end, inside the stage
  const made = turned(K => [[K.corner.to + 0.3, K.corner.to + 1.3, 25]],
    (cols, K) => during(cols, K.corner.to + 1.5, K.corner.to + 1.6, i => { cols.speedKmh[i] = 2; }));
  const run = open(made), [e] = eventsAnswer(run, { kinds: ['slide'] }).events;
  assert.deepEqual([e.points, e.stopped], [0, true]);
  assert.equal(slides(run.cols, Infinity).length, 0, 'the page\'s list leaves it out');
  // two slides: a short one at 20 degrees, the larger angle, and a long one at 12, the more points
  const two = open(turned(K => [[K.corner.to + 0.3, K.corner.to + 0.7, 20], [K.corner.to + 1.5, K.corner.to + 4, 12]]));
  const both = eventsAnswer(two, { kinds: ['slide'] }).events;
  assert.equal(both.length, 2);
  const [short, long] = both;
  assert.ok(short.strength > long.strength && long.points > short.points, JSON.stringify(both));
  const one = eventsAnswer(two, { kinds: ['slide'], most: 1 });
  assert.deepEqual(one.events.map(x => x.points), [long.points]);
  assert.match(one.note, /\(slides: the most points\)/);
  // thinned, but every slide listed (one slide, two lock-ups, two listed): the note does not name the slides' order
  const mix = open(turned(K => [[K.corner.to + 0.3, K.corner.to + 1.3, 25]], (cols, K) => {
    during(cols, K.braking.from + 0.2, K.braking.from + 0.5, i => { cols.slipRatio[i * 4] = -1; });
    during(cols, K.braking.from + 0.8, K.braking.from + 1.1, i => { cols.slipRatio[i * 4] = -1; });
  }));
  const cut = eventsAnswer(mix, { kinds: ['slide', 'lockUp'], most: 2 });
  assert.deepEqual([cut.counts.slide, cut.counts.lockUp, cut.events.length], [1, 2, 2], JSON.stringify(cut.counts));
  assert.match(cut.note, /strongest are listed, kind by kind in turn\./);
  assert.doesNotMatch(cut.note, /\(slides/);
});

test('lock-ups: a wheel with load at -90 % slip or less for at least 0.05 s; the wheels that lock together are one event; strength the largest lock in percent', () => {
  const made = edited({}, (cols, K) => {
    during(cols, K.braking.from + 0.2, K.braking.from + 0.5, i => { cols.slipRatio[i * 4] = -1; cols.slipRatio[i * 4 + 1] = -0.95; });
    during(cols, K.braking.from + 0.8, K.braking.from + 0.83, i => { cols.slipRatio[i * 4 + 2] = -1; }); // too short
  });
  const run = open(made), locks = of(events(run).events, 'lockUp');
  assert.equal(locks.length, 1, JSON.stringify(locks));
  assert.deepEqual(locks[0].wheels, ['fl', 'fr']);
  near(locks[0].strength, 100, 1e-6, 'locked');
  assert.equal(locks[0].unit, '%');
  near(locks[0].seconds, 0.3, 0.004, 'seconds');
  // a wheel in the air does not lock, whatever its slip
  const air = edited({}, (cols, K) => during(cols, K.jump.from + 0.1, K.jump.from + 0.4, i => { cols.slipRatio[i * 4] = -1; }));
  assert.equal(of(events(open(air)).events, 'lockUp').length, 0);
});

test('wheelspin: 50 % slip or more for at least 0.05 s; the launch at the start line is named as such', () => {
  const made = edited({}, (cols, K) => {
    during(cols, K.stage.start + 0.05, K.stage.start + 0.6, i => { cols.slipRatio[i * 4 + 2] = 1.5; cols.slipRatio[i * 4 + 3] = 1.4; });
    during(cols, 15.5, 15.8, i => { cols.slipRatio[i * 4 + 3] = 0.8; });
  });
  const list = of(events(open(made)).events, 'wheelspin');
  assert.equal(list.length, 2, JSON.stringify(list));
  assert.equal(list[0].launch, true);
  assert.deepEqual(list[0].wheels, ['rl', 'rr']);
  near(list[0].strength, 150, 1e-6, 'largest spin');
  assert.equal(list[1].launch, undefined);
  near(list[1].strength, 80, 1e-4, 'spin');
});

test('no lock-up without the brake pedal (a handbrake is not in the data: counted in the note), none at walking speed', () => {
  // the rear wheels stopped for 0.4 s at 72 km/h with no brake pedal: a handbrake pull
  const hand = edited({}, (cols, K) => during(cols, K.corner.to + 0.5, K.corner.to + 0.9, i => { cols.slipRatio[i * 4 + 2] = -1; cols.slipRatio[i * 4 + 3] = -1; cols.brake[i] = 0; }));
  const run = open(hand);
  assert.equal(of(events(run).events, 'lockUp').length, 0);
  const a = eventsAnswer(run, {});
  assert.match(a.note, /1 time .*without the brake pedal/);
  assert.match(a.note, /handbrake/);
  // a lock-up with the brake, at 3 km/h: none (and no handbrake note either)
  const slow = edited({}, (cols, K) => during(cols, K.braking.from + 0.2, K.braking.from + 0.5, i => { cols.slipRatio[i * 4] = -1; cols.speedKmh[i] = 3; }));
  assert.equal(of(events(open(slow)).events, 'lockUp').length, 0);
  assert.doesNotMatch(eventsAnswer(open(slow), {}).note ?? '', /handbrake/);
});

/** The rear right wheel turned round from 15.5 to 15.8 s: its heading reversed, so its contact point moves backwards along
 *  where it points, with the game's slip ratio `ratio`, the wheel turning at `turning` rad/s, and `edit` for more. */
const rearRightBackwards = (ratio, turning, edit = () => {}) => edited({}, cols => during(cols, 15.5, 15.8, i => {
  cols.slipRatio[i * 4 + 3] = ratio;
  cols.wheelAngularSpeed[i * 4 + 3] = turning;
  for (let c = 0; c < 3; c++) cols.tyreContactHeading[i * 12 + 9 + c] *= -1;
  edit(i, cols);
}));

test('no wheelspin in reverse gear; a locked wheel that slides backwards is a lock-up, not wheelspin; the launch is named by the speed its wheelspin begins at', () => {
  const reverse = edited({}, () => {});
  const rev = edited({}, cols => during(cols, 15.5, 15.8, i => { cols.slipRatio[i * 4 + 3] = 0.8; cols.gear[i] = 0; }));
  assert.equal(of(events(open(rev)).events, 'wheelspin').length, 0, 'reverse gear');
  assert.equal(of(events(open(reverse)).events, 'wheelspin').length, 0, 'none made');
  // locked and sliding backwards with the brake pressed: the game records +100 % there; a lock-up of that wheel
  const locked = open(rearRightBackwards(1, 0, (i, cols) => { cols.brake[i] = 0.6; }));
  const list = events(locked).events;
  assert.equal(of(list, 'wheelspin').length, 0, 'no wheelspin');
  const lock = of(list, 'lockUp').filter(e => e.wheels.includes('rr'));
  assert.equal(lock.length, 1, JSON.stringify(lock));
  assert.deepEqual(lock[0].wheels, ['rr']);
  // wheelspin within 5 m of the start but beginning at 72 km/h (the start line driven through): no launch
  const rolling = edited({}, (cols, K) => during(cols, K.stage.start + 0.05, K.stage.start + 0.3, i => { cols.slipRatio[i * 4 + 2] = 1.5; cols.speedKmh[i] = 72; }));
  const w = of(events(open(rolling)).events, 'wheelspin');
  assert.equal(w.length, 1);
  assert.equal(w[0].launch, undefined);
});

test('tyre.slipRatio is positive for spin and negative for lock in both directions; brakes.wheelLocked follows the lock-up', () => {
  const slip = run => measurement('tyre.slipRatio').get(run), locked = run => measurement('brakes.wheelLocked').get(run);
  const inSpan = (run, fn) => { const T = run.cols.t, out = []; for (let i = 0; i < run.cols.n; i++) if (T[i] >= 15.55 && T[i] < 15.75) out.push(fn(i)); return out; };
  // locked, sliding backwards, braking: the game's +100 % is a lock, -100 %
  const a = open(rearRightBackwards(1, 0, (i, cols) => { cols.brake[i] = 0.6; }));
  const sa = slip(a), la = locked(a);
  assert.ok(inSpan(a, i => sa[i * 4 + 3]).every(v => v === -100), 'locked');
  assert.ok(inSpan(a, i => la[i * 4 + 3]).every(v => v === 100), 'wheelLocked');
  // reversing, the wheel turning backwards faster than the ground moves: the game's -140 % is wheelspin, +140 %
  const b = open(rearRightBackwards(-1.4, -40, (i, cols) => { cols.gear[i] = 0; }));
  const sb = slip(b);
  assert.ok(inSpan(b, i => sb[i * 4 + 3]).every(v => Math.abs(v - 140) < 1e-3), 'spinning backwards');
  // the other wheels, moving forwards, as recorded
  assert.ok(inSpan(b, i => Math.abs(sb[i * 4 + 2] - 100 * b.cols.slipRatio[i * 4 + 2]) < 1e-3).every(Boolean));
});

test('a lock is never more than 100 %: past -102 % -100 on a wheel that does not turn, no value on one that turns; -100 to -102 % is -100', () => {
  const slip = run => measurement('tyre.slipRatio').get(run);
  const inSpan = (run, a, b, fn) => { const T = run.cols.t, out = []; for (let i = 0; i < run.cols.n; i++) if (T[i] >= a && T[i] < b) out.push(fn(i)); return out; };
  const lockUps = run => of(events(run).events, 'lockUp');
  // forwards, braking: the front left at -150 % for 0.3 s, standing still, turning, and at -101 %
  const front = (ratio, turning) => edited({}, (cols, K) => during(cols, K.braking.from + 0.2, K.braking.from + 0.5, i => {
    cols.slipRatio[i * 4] = ratio;
    if (turning !== null) cols.wheelAngularSpeed[i * 4] = turning;
  }));
  for (const [what, made, value, locks] of [
    ['standing still', front(-1.5, 0), -100, 1],
    ['turning', front(-1.5, null), Number.NaN, 0],
    ['just past 100 %', front(-1.01, null), -100, 1],
  ]) {
    const run = open(made), K = made.known, S = slip(run);
    const got = inSpan(run, K.braking.from + 0.21, K.braking.from + 0.49, i => S[i * 4]);
    assert.ok(got.length > 50 && got.every(v => Object.is(v, value) || (Number.isNaN(value) && Number.isNaN(v))), `${what}: ${got.slice(0, 3)}`);
    const l = lockUps(run).filter(e => e.wheels.includes('fl'));
    assert.equal(l.length, locks, `${what}: ${JSON.stringify(l)}`);
    for (const e of l) near(e.strength, 100, 1e-9, `${what}: strength`);
  }
  // backwards, braking: the game's +150 % on the rear right; standing still -100 and a lock-up of 100, turning no value
  const still = open(rearRightBackwards(1.5, 0, (i, cols) => { cols.brake[i] = 0.6; })), ss = slip(still);
  assert.ok(inSpan(still, 15.55, 15.75, i => ss[i * 4 + 3]).every(v => v === -100), 'backwards, standing still');
  const rr = lockUps(still).filter(e => e.wheels.includes('rr'));
  assert.equal(rr.length, 1);
  near(rr[0].strength, 100, 1e-9, 'backwards strength');
  const turning = open(rearRightBackwards(1.5, -5, (i, cols) => { cols.brake[i] = 0.6; })), st = slip(turning);
  assert.ok(inSpan(turning, 15.55, 15.75, i => st[i * 4 + 3]).every(Number.isNaN), 'backwards, turning');
  assert.equal(lockUps(turning).filter(e => e.wheels.includes('rr')).length, 0);
});

test('a spin: the car\'s direction turned more than 90 degrees from its path while it moves, not in reverse gear', () => {
  const spun = edited({}, () => {});
  const made = edited({}, cols => during(cols, 15.2, 15.6, i => { cols.heading[i] += Math.PI; }));
  const list = of(events(open(made)).events, 'spin');
  assert.equal(list.length, 1, JSON.stringify(list));
  assert.ok(list[0].strength > 170 && list[0].strength <= 180, `${list[0].strength}`);
  assert.equal(list[0].unit, '°');
  near(list[0].seconds, 0.4, 0.06, 'seconds');
  assert.equal(of(events(open(spun)).events, 'spin').length, 0);
  // the same in reverse gear: no spin
  const reverse = edited({}, cols => during(cols, 15.2, 15.6, i => { cols.heading[i] += Math.PI; cols.gear[i] = 0; }));
  assert.equal(of(events(open(reverse)).events, 'spin').length, 0);
});

test('stalls: the engine stops while the stage clock runs; standing before the start with the engine off is none', () => {
  const before = open(madeRun({ engineOff: [[0, 1.5]] }));
  assert.equal(of(events(before).events, 'stall').length, 0);
  const inside = open(madeRun({ engineOff: [[0, 1.5], [10, 10.6], [10.65, 10.8], [19, 19.5]] }));
  const stalls = of(events(inside).events, 'stall');
  // 10 to 10.8 s is one (0.05 s apart); 19 s is after the finish (18.177 s)
  assert.equal(stalls.length, 1, JSON.stringify(stalls));
  near(inside.cols.t[stalls[0].from], 10, 0.004, 'from');
  near(stalls[0].seconds, 0.8, 0.004, 'seconds');
  assert.equal(stalls[0].strength, null);
  // a run file without the engine's flag: stalls are not known
  const old = events(open(madeRun({ tyres: false })));
  assert.ok(old.missing.some(m => m.kind === 'stall'));
});

test('limiter hits are not listed, with the reason', () => {
  const r = events(open(madeRun()), { kinds: ['limiter'] });
  assert.deepEqual(r.events, []);
  assert.equal(r.missing.length, 1);
  assert.equal(r.missing[0].kind, 'limiter');
  assert.match(r.missing[0].why, /^[A-Z].*\.$/s);
});

test('kinds asked for only; an unknown kind names the kinds; a run without the tyres\' values lacks lock-ups and wheelspin', () => {
  const run = open(madeRun());
  const r = events(run, { kinds: ['jump'] });
  assert.ok(r.events.every(e => e.kind === 'jump'));
  assert.deepEqual(r.missing, []);
  throwsCode(() => events(run, { kinds: ['wheelie'] }), 'bad-request', 'unknown kind', ['"jump"', '"stall"']);
  throwsCode(() => events(run, { kinds: 'jump' }), 'bad-request', 'not a list');
  const old = events(open(madeRun({ tyres: false })));
  for (const k of ['lockUp', 'wheelspin']) assert.ok(old.missing.some(m => m.kind === k), k);
  assert.deepEqual(EVENT_KINDS, ['jump', 'landing', 'stopContact', 'bottomingOut', 'hit', 'slide', 'lockUp', 'wheelspin', 'spin', 'stall', 'limiter', 'steeringReversal', 'gearChange']);
});

test('the events answer: in time order, counts by kind, a list that is too long thinned by strength with a note', () => {
  // many short lock-ups on the front left during the braking
  const made = edited({}, (cols, K) => {
    for (let k = 0; k < 6; k++) during(cols, K.braking.from + 0.05 + k * 0.2, K.braking.from + 0.12 + k * 0.2, i => { cols.slipRatio[i * 4] = -0.91 - k * 0.01; });
  });
  const run = open(made);
  const all = eventsAnswer(run, {});
  assert.equal(all.run, run.name);
  assert.equal(all.counts.lockUp, 6);
  assert.equal(all.counts.jump, 1);
  const times = all.events.map(e => e.time);
  assert.deepEqual(times, times.slice().sort((a, b) => a - b));
  const few = eventsAnswer(run, { kinds: ['lockUp'], most: 2 });
  assert.equal(few.events.length, 2);
  near(few.events[0].strength, 95, 0.2, 'the strongest');
  assert.match(few.note, /6 lock-ups/);
  assert.doesNotMatch(JSON.stringify(all), /NaN|Infinity|undefined/);
  for (const e of all.events) for (const k of ['kind', 'x', 'y', 'time', 'distance', 'seconds', 'strength', 'unit', 'wheels']) assert.ok(k in e, k);
  throwsCode(() => eventsAnswer(run, { most: 0 }), 'bad-request', 'most');
  throwsCode(() => eventsAnswer(run, { kind: ['jump'] }), 'bad-request', 'unknown key', ['"kinds"']);
});

test('events: the units say for each kind asked for what strength is, in which unit, and its sign', () => {
  const run = open(madeRun()), a = eventsAnswer(run, { most: 400 });
  assert.deepEqual(Object.keys(a.units.strength), EVENT_KINDS.filter(k => k !== 'limiter'));
  for (const e of a.events) {
    const text = a.units.strength[e.kind];
    if (e.strength === null) assert.match(text, /^none: null$/, e.kind);
    else {
      assert.ok(text.startsWith(`${e.unit}: `), `${e.kind}: ${text}`);
      assert.ok(e.strength >= 0, `${e.kind}: ${e.strength}`);
    }
  }
  assert.match(a.units.strength.lockUp, /without its sign \(the slip ratio of a locked wheel is negative\); never over 100/);
  assert.match(a.units.strength.wheelspin, /positive/);
  assert.deepEqual(Object.keys(eventsAnswer(run, { kinds: ['jump', 'limiter'] }).units.strength), ['jump']);
});

test('events: a kind with more events than a call takes arguments (QuickJS: 65,534) is joined without a throw', () => {
  // a run that is only what events reads: its memo, holding 200,000 jumps (more than QuickJS takes, and than Node's own
  // limit, so a spread into push would fail here too); no holes in the recording
  const many = Array.from({ length: 200000 }, (_, k) => ({ kind: 'jump', from: 200000 - k }));
  const run = { memo: (key, make) => (key === 'events:jump' ? many : key === 'along:holes' ? null : make()) };
  const { events: list, missing } = events(run, { kinds: ['jump'] });
  assert.equal(list.length, many.length);
  assert.deepEqual(missing, []);
  assert.equal(list[0].from, 1, 'sorted by time');
});
