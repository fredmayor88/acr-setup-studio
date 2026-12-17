// The hits in the analysis answers (js/analysis/events.js, the events tool, run_overview, corners): each hit's speed change,
// force and side, the touches they form, the notes and units an answer with a hit gives. On made-up runs
// (testlib/analysisRun.js) whose tyres' recorded forces are made larger for a few records: the car's movement then holds a
// push the tyres do not explain, from outside, of a known size and side. Never on the player's runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { HIT_FRICTION, HIT_UNITS, TOUCH_S, TOUCH_TEXT, eventsAnswer, hitNotes, hitStrengthText, hitsWhy, pushWord, touchesText } from '../js/analysis/events.js';
import { corners } from '../js/analysis/corners.js';
import { TOOLS, answer } from '../js/analysis/tools.js';
import { MOST_CHARACTERS } from '../js/analysis/query.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const LEFT = [1, 0], RIGHT = [-1, 0], FRONT = [0, 1], REAR = [0, -1];

/**
 * The made-up run (opts as madeRun's) with pushes from outside: [{ t (s of the run's clock), n (N), from ([left, forwards]:
 * the side it comes from), s (its length, 0.03 s) }]. The tyres' recorded forces are made larger by the push, so the car's
 * movement, which is not changed, holds a push of n the other way.
 */
function pushed(pushes, opts = {}, edit = () => {}) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  for (const { t, n, from, s = 0.03 } of pushes) {
    const len = Math.hypot(...from);
    for (let i = 0; i < cols.n; i++) if (cols.t[i] >= t - 1e-9 && cols.t[i] < t + s - 1e-9)
      for (let w = 0; w < 4; w++) { cols.fy[i * 4 + w] += from[0] / len * n / 4; cols.fx[i * 4 + w] += from[1] / len * n / 4; }
  }
  edit(cols, made.known);
  return { name: 'pushed.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }),
    known: made.known };
}
/** The km/h a push of n N for s seconds gives the made-up car. */
const kmhOf = (n, s = 0.03) => n * s / madeRun().known.model.mass * 3.6;
/** The made-up landing pressed four times harder: a push up the tyres do not explain (as test/analysis-events.test.js). */
const harder = (cols, K) => {
  for (let i = 0; i < cols.n; i++) if (cols.t[i] >= K.landing.from - 1e-9 && cols.t[i] < K.landing.to - 1e-9)
    for (let w = 0; w < 4; w++) { cols.wheelLoad[i * 4 + w] *= 4; cols.suspensionTravel[i * 4 + w] += 0.08; }
};
const timesIn = (text, part) => text.split(part).length - 1;
const sig3 = v => Number(v.toPrecision(3)) === v;

// five pushes on the straights: left and right 0.5 s apart (one touch), the front alone, the left and right front 0.1 s apart
const FIVE = [{ t: 7.2, n: 40000, from: LEFT }, { t: 7.7, n: 40000, from: RIGHT }, { t: 13, n: 60000, from: FRONT },
  { t: 15.5, n: 32000, from: [1, 1] }, { t: 15.6, n: 30000, from: [-1, 1] }];

test('pushWord: below and above from 45 degrees, else one of eight sides of 45 degrees each, centred on the side', () => {
  const words = [[0, 'front'], [22, 'front'], [23, 'left front'], [45, 'left front'], [90, 'left'], [135, 'left rear'], [180, 'rear'],
    [-180, 'rear'], [-158, 'rear'], [-157, 'right rear'], [-90, 'right'], [-45, 'right front'], [-22, 'front']];
  for (const [angle, word] of words) assert.equal(pushWord(angle, 0), word, `${angle} degrees`);
  assert.equal(pushWord(90, 44), 'left');
  assert.equal(pushWord(90, 45), 'below');
  assert.equal(pushWord(0, -44), 'front');
  assert.equal(pushWord(0, -45), 'above');
});

test('a hit\'s fields: speed change (the strength, km/h), duration, speed before, impulse, forces and the side, rounded', () => {
  const run = open(pushed(FIVE)), a = eventsAnswer(run, { kinds: ['hit'] });
  assert.deepEqual(a.counts, { hit: 5 });
  const hits = [...a.events].sort((x, y) => x.time - y.time);
  assert.deepEqual(hits.map(h => h.pushedFrom.word), ['left', 'right', 'front', 'left front', 'right front']);
  assert.deepEqual(hits.map(h => [h.pushedFrom.angle, h.pushedFrom.up]), [[90, 0], [-90, 0], [0, 0], [45, 0], [-45, 0]]);
  FIVE.forEach((p, k) => {
    const h = hits[k], what = `the push at ${p.t} s`;
    assert.equal(h.unit, 'km/h', what);
    assert.equal(h.strength, h.speedChangeKmh, `${what}: the strength is the speed change`);
    near(h.speedChangeKmh, kmhOf(p.n), 0.1, `${what}: speed change`);
    near(h.impulse, p.n * 0.03, p.n * 0.03 * 0.01, `${what}: impulse`);
    near(h.meanForce, p.n, p.n * 0.01, `${what}: mean force`);
    near(h.peakForce, p.n, p.n * 0.01, `${what}: peak force`);
    near(h.duration, 0.03, 1e-9, `${what}: duration`);
    near(h.speedBeforeKmh, 72, 0.5, `${what}: speed before`);
    assert.deepEqual(h.wheels, [], what);
    // rounded: speed changes to 0.1 km/h, impulse and forces to 3 significant digits, angles whole degrees
    assert.equal(h.speedChangeKmh, Math.round(h.speedChangeKmh * 10) / 10, what);
    for (const k of ['impulse', 'meanForce', 'peakForce']) assert.ok(sig3(h[k]), `${what}: ${k} ${h[k]}`);
    assert.ok(Number.isInteger(h.pushedFrom.angle) && Number.isInteger(h.pushedFrom.up), what);
    assert.equal(h.severalPushes, undefined, what);
  });
});

test('touches: a hit starting less than 1 s after the end of the hit before joins its touch; each with its hardest hit', () => {
  assert.equal(TOUCH_S, 1);
  const run = open(pushed(FIVE)), a = eventsAnswer(run, { kinds: ['hit'] });
  const hits = [...a.events].sort((x, y) => x.time - y.time);
  assert.deepEqual(hits.map(h => h.touch), [1, 1, 2, 3, 3]);
  assert.deepEqual(a.touches.map(t => [t.touch, t.hits]), [[1, 2], [2, 1], [3, 2]]);
  assert.deepEqual(a.touches.map(t => t.time), [hits[0].time, hits[2].time, hits[3].time], 'its first hit\'s time');
  // the hardest hit's speed change and side, not a sum (the left and the right push of touch 1 would cancel)
  near(a.touches[1].speedChangeKmh, kmhOf(60000), 0.1, 'touch 2');
  assert.deepEqual(a.touches[1].pushedFrom, { word: 'front', angle: 0, up: 0 });
  near(a.touches[0].speedChangeKmh, kmhOf(40000), 0.1, 'touch 1: its hardest hit, not the sum');
  // the hardest is its first hit: no hardestAt; a later one: its time beside the touch's first
  assert.ok(a.touches.every(t => !('hardestAt' in t)), JSON.stringify(a.touches));
  const later = eventsAnswer(open(pushed([{ t: 7.2, n: 20000, from: LEFT }, { t: 7.5, n: 50000, from: FRONT }])), { kinds: ['hit'] });
  const [first, hard] = [...later.events].sort((x, y) => x.time - y.time);
  assert.equal(later.touches.length, 1);
  assert.deepEqual(later.touches[0], { touch: 1, time: first.time, hits: 2, hardestAt: hard.time, speedChangeKmh: hard.speedChangeKmh,
    pushedFrom: { word: 'front', angle: 0, up: 0 } });
  assert.ok(later.units.touches.includes('hardestAt: the time of its hardest hit'), later.units.touches);
  assert.ok(!a.units.touches.includes('hardestAt'), 'named only when a touch has it');
  // the gap: from the last record of a hit to the first of the next, 0.9 s one touch, 1.1 s two
  const gaps = open(pushed([{ t: 7.2, n: 40000, from: LEFT }, { t: 7.2 + 0.03 + 0.9, n: 40000, from: LEFT },
    { t: 7.2 + 0.03 + 0.9 + 0.03 + 1.1, n: 40000, from: LEFT }]));
  const b = eventsAnswer(gaps, { kinds: ['hit'] });
  assert.deepEqual([...b.events].sort((x, y) => x.time - y.time).map(h => h.touch), [1, 1, 2]);
  assert.equal(b.touches.length, 2);
});

test('two pushes from different sides in one hit: severalPushes, no side, the size of their sum', () => {
  // 15 ms from the left, then 15 ms from the front: joined into one hit, whose pushes are 45 degrees from their mean
  const run = open(pushed([{ t: 7.2, n: 40000, from: LEFT, s: 0.015 }, { t: 7.215, n: 40000, from: FRONT, s: 0.015 }]));
  const a = eventsAnswer(run, { kinds: ['hit'] });
  assert.equal(a.events.length, 1, JSON.stringify(a.events));
  const [h] = a.events;
  assert.equal(h.severalPushes, true);
  assert.equal(h.pushedFrom, undefined);
  near(h.impulse, Math.hypot(600, 600), 10, 'the size of the sum of the pushes');
  near(h.speedChangeKmh, kmhOf(40000 * Math.SQRT2, 0.015), 0.1, 'speed change');
  assert.deepEqual(a.touches, [{ touch: 1, time: h.time, hits: 1, speedChangeKmh: h.speedChangeKmh, severalPushes: true }]);
  assert.equal(a.units.severalPushes, HIT_UNITS.severalPushes);
  assert.equal(a.units.pushedFrom, undefined, 'no hit or touch with a side: no unit for it');
  assert.ok(a.units.touches.includes('severalPushes: that hit was pushed from more than one side, so the touch has no side here; events lists '
    + 'every hit of the touch with its own.'), a.units.touches);
  assert.ok(!a.units.touches.includes('pushedFrom (as a hit'), 'no touch with a side: not named');
  // the touch's severalPushes is said also when no hit is listed (hits counted among every kind, one event listed)
  const one = eventsAnswer(run, { most: 1 });
  assert.ok(!one.events.some(e => e.kind === 'hit'));
  assert.ok(one.units.touches.includes('severalPushes: that hit'), one.units.touches);
  assert.match(HIT_UNITS.severalPushes, /size of the sum of its pushes/);
});

test('the notes and units: the friction note with the touches, the forces\' notes once with a listed hit; only the keys and the case at hand', () => {
  const run = open(pushed(FIVE)), a = eventsAnswer(run, { kinds: ['hit'] });
  assert.equal(hitsWhy(run), null, 'the tyres\' forces with the full step');
  assert.ok(a.note.includes('5 hits in 3 touches (touches says what a touch is).'), a.note);
  const notes = [HIT_FRICTION, ...hitNotes(run)];
  for (const n of notes) assert.equal(timesIn(a.note, n), 1, n);
  assert.match(HIT_FRICTION, /left side reads as a push from the left front, and a front corner at speed can read as front\./);
  assert.ok(hitNotes(run)[0].startsWith('peakForce depends on the 3 ms between two records of this run'), hitNotes(run)[0]);
  for (const k of ['touch', 'duration', 'speedBeforeKmh', 'speedChangeKmh', 'impulse', 'meanForce', 'peakForce', 'pushedFrom'])
    assert.equal(a.units[k], HIT_UNITS[k], k);
  assert.match(a.units.duration, /seconds is the length of its mark on the page/);
  assert.equal(a.units.touches, touchesText(run, a.touches));
  assert.ok(a.units.touches.startsWith(TOUCH_TEXT));
  assert.ok(!a.units.touches.includes('largestPushUp') && !/without/i.test(a.units.touches), 'only this case\'s fields');
  assert.equal(a.units.strength.hit, hitStrengthText(run));
  assert.equal(a.units.strength.hit, 'km/h: the speed change the hit gave the car (speedChangeKmh); never negative');
  // every kind: the hits are there with the others, the notes still once
  const all = eventsAnswer(run, { most: 100 });
  for (const n of notes) assert.equal(timesIn(all.note, n), 1, n);
  assert.equal(all.touches.length, 3);
  // a hit counted but not listed: the touches with the friction note and the units of their keys, not the forces' notes
  const one = eventsAnswer(run, { most: 1 });
  assert.ok(!one.events.some(e => e.kind === 'hit'), JSON.stringify(one.events));
  assert.equal(one.touches.length, 3);
  assert.equal(timesIn(one.note, HIT_FRICTION), 1);
  for (const n of hitNotes(run)) assert.ok(!one.note.includes(n), n);
  assert.equal(one.units.pushedFrom, HIT_UNITS.pushedFrom, 'the touches hold a side');
  assert.equal(one.units.touches, touchesText(run, one.touches));
  for (const k of ['duration', 'impulse', 'severalPushes']) assert.equal(one.units[k], undefined, k);
  // hits not asked for, or none: nothing about them
  for (const b of [eventsAnswer(run, { kinds: ['jump'] }), eventsAnswer(open(madeRun()), { kinds: ['hit'] })]) {
    assert.equal(b.touches, undefined);
    assert.ok(!(b.note ?? '').includes('touch'), b.note);
    for (const n of notes) assert.ok(!(b.note ?? '').includes(n), n);
    for (const k of [...Object.keys(HIT_UNITS), 'touches']) assert.equal(b.units[k], undefined, k);
  }
});

test('a run without the tyres\' forces, or recorded with a longer step: the push up (N), and why the rest is not known', () => {
  for (const [opts, says] of [[{ tyres: false }, 'does not hold the tyres\' forces'], [{ step: 0.006 }, '6 ms between records']]) {
    const run = open(pushed([], opts, harder)), why = hitsWhy(run), what = JSON.stringify(opts);
    assert.ok(why && why.includes(says) && why.includes('are not known'), `${what}: ${why}`);
    for (const a of [eventsAnswer(run, { kinds: ['hit'] }), eventsAnswer(run, { most: 1 })]) {
      for (const h of a.events.filter(e => e.kind === 'hit')) {
        assert.equal(h.unit, 'N', what);
        assert.ok(sig3(h.strength), `${what}: strength to 3 digits, as largestPushUp: ${h.strength}`);
        for (const k of ['speedChangeKmh', 'impulse', 'pushedFrom', 'severalPushes', 'duration']) assert.equal(h[k], undefined, `${what}: ${k}`);
        assert.ok(Number.isInteger(h.touch), what);
      }
      for (const t of a.touches) assert.ok(t.largestPushUp > 0 && sig3(t.largestPushUp) && t.speedChangeKmh === undefined, `${what}: ${JSON.stringify(t)}`);
      assert.equal(timesIn(a.note, why), 1, what);
      for (const n of [HIT_FRICTION, ...hitNotes(run)]) assert.ok(!a.note.includes(n), `${what}: ${n}`);
      assert.equal(a.units.pushedFrom, undefined, what);
      assert.equal(a.units.touches, touchesText(run, a.touches), what);
      assert.ok(a.units.touches.includes('largestPushUp') && !a.units.touches.includes('speedChangeKmh') && !/without/i.test(a.units.touches),
        `${what}: ${a.units.touches}`);
    }
    const a = eventsAnswer(run, { kinds: ['hit'] });
    assert.ok(a.events.length >= 1, what);
    assert.equal(a.units.strength.hit, 'N: the largest push up on the body, to 3 significant digits; never negative', what);
    // a touch of one hit: its largestPushUp is that hit's strength
    for (const t of a.touches.filter(x => x.hits === 1)) assert.equal(t.largestPushUp, a.events.find(e => e.touch === t.touch).strength, what);
  }
});

test('thinned by the speed change: the hardest hits are the ones listed', () => {
  // the front's 60000 N and the first of the two 40000 N (listed in time order)
  const a = eventsAnswer(open(pushed(FIVE)), { kinds: ['hit'], most: 2 });
  assert.equal(a.events.length, 2);
  assert.deepEqual(a.events.map(e => e.pushedFrom.word).sort(), ['front', 'left']);
  near(Math.max(...a.events.map(e => e.speedChangeKmh)), kmhOf(60000), 0.1, 'the hardest');
  assert.equal(a.touches.length, 3, 'the touches are all given');
});

/** A host for the tools (as test/analysis-tools.test.js) holding these runs. */
const hostOf = runs => ({
  runs: () => runs.map((r, k) => ({ name: r.name, size: r.bytes.length, modified: Date.UTC(2026, 11, 16, 10, k) })),
  runBytes: name => runs.find(r => r.name === name)?.bytes ?? null, cars: () => Object.keys(carData), carData: s => carData[s] ?? null,
  setups: s => carData[s]?.data.setups ?? null, saveBytes: () => null, log: () => {},
});
const ask = (host, tool, args) => {
  const text = answer(tool, JSON.stringify(args), host);
  assert.ok(text.length <= MOST_CHARACTERS, `${tool}: ${text.length} characters`);
  return JSON.parse(text);
};

test('run_overview gives the touches beside the count, with what a touch is, the friction note and the side\'s unit; the events tool says what a hit holds', () => {
  const made = pushed(FIVE), o = ask(hostOf([made]), 'run_overview', { run: made.name }), run = open(made);
  assert.equal(o.events.hit, 5);
  assert.deepEqual(o.hitTouches, eventsAnswer(run, { kinds: ['hit'] }).touches);
  assert.equal(o.units.hitTouches, touchesText(run, o.hitTouches));
  assert.equal(o.units['hitTouches.pushedFrom'], HIT_UNITS.pushedFrom);
  assert.equal(o.notes.filter(n => n === HIT_FRICTION).length, 1, JSON.stringify(o.notes));
  // without the side: why, in place of the friction note and the side's unit
  const old = pushed([], { tyres: false }, harder), p = ask(hostOf([old]), 'run_overview', { run: old.name });
  assert.ok(p.hitTouches.length >= 1);
  assert.ok(p.notes.includes(hitsWhy(open(old))), JSON.stringify(p.notes));
  assert.ok(!p.notes.includes(HIT_FRICTION));
  assert.equal(p.units['hitTouches.pushedFrom'], undefined);
  assert.equal(p.units.hitTouches, touchesText(open(old), p.hitTouches));
  const bare = madeRun(), b = ask(hostOf([bare]), 'run_overview', { run: bare.name });
  assert.equal(b.hitTouches, undefined);
  assert.equal(b.units.hitTouches, undefined);
  assert.ok(!(b.notes ?? []).includes(HIT_FRICTION));
  assert.match(TOOLS.find(t => t.name === 'events').description, /speed change it gave the car and the side the push came from; hits close together are one touch/);
});

test('a corner counts the touches inside it, not every hit', () => {
  const K = madeRun().known, mid = (K.corner.from + K.corner.to) / 2;
  // three hits 0.2 s apart: one touch
  const one = open(pushed([0, 0.2, 0.4].map(d => ({ t: mid + d, n: 40000, from: LEFT }))));
  assert.equal(eventsAnswer(one, { kinds: ['hit'] }).counts.hit, 3);
  assert.equal(corners(one)[0].hits, 1);
  // two hits 1.5 s apart: two touches
  const two = open(pushed([{ t: mid - 0.75, n: 40000, from: LEFT }, { t: mid + 0.75, n: 40000, from: LEFT }]));
  assert.equal(corners(two)[0].hits, 2);
  // a touch that begins before the corner and goes on inside it counts in the corner
  const T = open(madeRun()).cols.t, [c] = corners(open(madeRun())), start = T[c.from];
  const across = open(pushed([{ t: start - 0.5, n: 40000, from: LEFT }, { t: start + 0.3, n: 40000, from: LEFT }]));
  assert.equal(eventsAnswer(across, { kinds: ['hit'] }).touches.length, 1);
  assert.equal(corners(across)[0].hits, 1, 'its first hit before the corner');
});

test('a touch across the edge between two corners counts in both', () => {
  const opts = { bends: [{ radius: 60, degrees: 90, side: 'left', then: 30 }, { radius: 60, degrees: 90, side: 'right', then: 60 }] };
  const base = open(madeRun(opts)), T = base.cols.t, [c1, c2] = corners(base);
  assert.ok(c1 && c2 && T[c2.from] > T[c1.to], 'two corners, the second after the first');
  // hits less than 1 s apart from the end of the first corner to the start of the second: one touch
  const ts = [T[c1.to] - 0.3, T[c1.to] + 0.4, T[c2.from] + 0.1];
  assert.ok(ts[2] - ts[1] < 1 && ts[1] - ts[0] < 1);
  const run = open(pushed(ts.map(t => ({ t, n: 40000, from: LEFT })), opts));
  assert.equal(eventsAnswer(run, { kinds: ['hit'] }).touches.length, 1);
  assert.deepEqual(corners(run).slice(0, 2).map(c => c.hits), [1, 1]);
});

test('60 hits, each its own touch: every answer still fits', () => {
  const sides = [LEFT, RIGHT, FRONT, REAR, [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const made = pushed(Array.from({ length: 60 }, (_, k) => ({ t: 9 + 1.1 * k, n: 20000 + 1000 * k, from: sides[k % 8] })),
    { bends: [{ radius: 200, degrees: 5, side: 'left', then: 1400 }] });
  const host = hostOf([made]);
  const hitsOnly = ask(host, 'events', { run: made.name, kinds: ['hit'], most: 100 });
  assert.equal(hitsOnly.counts.hit, 60);
  assert.equal(hitsOnly.touches.length, 60);
  assert.ok(hitsOnly.events.length >= 30, `${hitsOnly.events.length} listed`);
  const all = ask(host, 'events', { run: made.name, most: 100 });
  assert.equal(all.touches.length, 60);
  assert.equal(ask(host, 'run_overview', { run: made.name }).hitTouches.length, 60);
  ask(host, 'corners', { run: made.name });
});
