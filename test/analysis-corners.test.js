// Task 7: the corners of a run (js/analysis/corners.js), from the driven path (js/analysis/place.js placeOf): found on the
// path's curvature over distance, numbered in driving order inside the stage, with their speeds and phases; and the
// ranges and groupings by corner and phase of query.js. On made-up runs (testlib/analysisRun.js: bends of a known radius
// and side at 72 km/h), never on the player's runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { CORNER_PHASES, CORNERS_NOTE, MIDDLE_CURVE, bendsLeftOut, corners, cornersAnswer } from '../js/analysis/corners.js';
import { compareRuns } from '../js/analysis/compare.js';
import { answer } from '../js/analysis/tools.js';
import { distanceOf, timeOf } from '../js/analysis/along.js';
import { placeOf } from '../js/analysis/place.js';
import { measure, series } from '../js/analysis/query.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const throwsCode = (fn, code, what, says = []) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, `${what}: ${e.message}`);
  assert.match(e.message, /^[A-Z"].*\.$/s, `${what}: a sentence`);
  for (const s of [says].flat()) assert.ok(e.message.includes(s), `${what}: "${e.message}" names ${s}`);
  return true;
});
/** The record at time t (s of the run's t). */
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
/** A made-up run with some columns changed: edit(cols) changes a copy. */
function edited(opts, edit) {
  const made = madeRun(opts), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}

test('task 7: the made-up run\'s one corner of 50 m radius is found once: right, its radius within 3 %, its place, length and speeds', () => {
  const made = madeRun(), run = open(made), K = made.known, B = K.bends[0];
  const list = corners(run);
  assert.equal(list.length, 1, JSON.stringify(list.map(c => [c.side, c.radius, c.degrees])));
  const c = list[0];
  assert.equal(c.n, 1);
  assert.equal(c.side, 'right');
  near(c.radius, 50, 50 * 0.03, 'radius');
  near(c.degrees, 90, 3, 'degrees');
  // where the bend starts and ends: within 5 m of the made-up arc; no braking before it, so the corner starts there
  const D = distanceOf(run);
  near(D[c.from], B.startM, 5, 'start');
  near(D[c.to], B.startM + B.length, 5, 'end');
  near(c.distance, D[c.from], 1e-9, 'distance is the start\'s');
  near(c.length, D[c.to] - D[c.from], 1e-9, 'length');
  assert.equal(c.phases.braking, null, 'no braking before it');
  // its tightest point: on the arc, 50 m from the arc's centre
  const T = run.cols.t, mid = at(run, (K.corner.from + K.corner.to) / 2), P = placeOf(run);
  assert.ok(Math.hypot(c.x - P.x[mid], c.y - P.y[mid]) < 40, 'the tightest point lies on the arc');
  // 72 km/h throughout
  for (const k of ['entryKmh', 'lowestKmh', 'exitKmh']) near(c[k], 72, 0.5, k);
  assert.ok(T[c.from] >= K.corner.from - 0.3 && T[c.to] <= K.corner.to + 0.3, 'inside the arc\'s time, give or take 5 m');
});

test('task 7: a straight has no corner; a hairpin is one corner; an S-bend is two; the side of each from the path seen from above', () => {
  assert.deepEqual(corners(open(madeRun({ bends: [] }))), []);
  const hair = corners(open(madeRun({ bends: [{ radius: 15, degrees: 180, side: 'left' }] })));
  assert.equal(hair.length, 1, JSON.stringify(hair.map(c => [c.side, c.radius, c.degrees])));
  assert.equal(hair[0].side, 'left');
  near(hair[0].radius, 15, 15 * 0.03, 'hairpin radius');
  near(hair[0].degrees, 180, 4, 'hairpin degrees');
  const s = corners(open(madeRun({ bends: [{ radius: 40, degrees: 60, side: 'left' }, { radius: 40, degrees: 60, side: 'right' }] })));
  assert.deepEqual(s.map(c => [c.n, c.side]), [[1, 'left'], [2, 'right']]);
  for (const c of s) near(c.radius, 40, 40 * 0.03, `S-bend ${c.n} radius`);
  // a bend too small to count: 20 degrees
  assert.deepEqual(corners(open(madeRun({ bends: [{ radius: 100, degrees: 20, side: 'left' }] }))), []);
});

test('task 7: two bends of one side with a short straight between: one corner when the path never gets near straight, else two', () => {
  const close = corners(open(madeRun({ bends: [{ radius: 50, degrees: 45, side: 'right', then: 10 }, { radius: 50, degrees: 45, side: 'right' }] })));
  assert.equal(close.length, 1, '10 m between them');
  near(close[0].degrees, 90, 4, 'one corner of both');
  const apart = corners(open(madeRun({ bends: [{ radius: 50, degrees: 45, side: 'right', then: 60 }, { radius: 50, degrees: 45, side: 'right' }] })));
  assert.equal(apart.length, 2, '60 m between them');
  assert.deepEqual(apart.map(c => c.n), [1, 2]);
});

test('task 7: the radius is the tightest 20 m of path, and agrees with the speed over the yaw rate where the car does not slide', () => {
  const run = open(madeRun()), c = corners(run)[0], K = madeRun().known;
  const i = at(run, (K.corner.from + K.corner.to) / 2), v = run.cols.speedKmh[i] / 3.6, yaw = Math.abs(run.cols.localAngularVel[i * 3 + 1]);
  near(c.radius, v / yaw, 0.03 * v / yaw, 'speed / yaw rate');
});

test('task 7 fix 1: phases: braking from the first braking after the fastest point before the bend, entry up to the tightest part, the middle the tightest part, exit to the end; no overlap, no gap; the lowest speed has its own place', () => {
  // the made-up corner with braking 1 s before it, and the speed falling to 50 km/h in its middle and rising again
  const made = edited({}, (cols, K) => {
    const { from, to } = K.corner, mid = (from + to) / 2;
    for (let i = 0; i < cols.n; i++) {
      const t = cols.t[i];
      if (t >= from - 1 && t < from + 0.5) cols.brake[i] = 0.6;
      if (t >= from - 1 && t <= to + 1) cols.speedKmh[i] = 72 - 22 * Math.max(0, 1 - Math.abs(t - mid) / (mid - from + 1));
    }
  });
  const run = open(made), [c] = corners(run), T = run.cols.t, K = made.known, S = run.cols.speedKmh, D = distanceOf(run);
  const { braking, entry, middle, exit } = c.phases;
  assert.ok(braking && entry && middle && exit, JSON.stringify(c.phases));
  near(T[braking.from], K.corner.from - 1, 0.01, 'braking starts with the brake');
  assert.equal(c.from, braking.from, 'the corner\'s records start with its braking');
  assert.equal(entry.from, braking.to + 1);
  assert.equal(middle.from, entry.to + 1);
  assert.equal(exit.from, middle.to + 1);
  assert.equal(c.to, exit.to);
  // where the corner is: where it starts to bend; where its braking starts: brakingFrom
  near(c.distance, D[entry.from], 1e-9, 'distance: where it starts to bend');
  near(c.time, timeOf(run)[entry.from], 1e-9, 'time: where it starts to bend');
  near(c.length, D[c.to] - D[entry.from], 1e-9, 'length: the bend\'s');
  near(c.brakingFrom.distance, D[braking.from], 1e-9, 'brakingFrom metres');
  near(c.brakingFrom.time, timeOf(run)[braking.from], 1e-9, 'brakingFrom seconds');
  // the lowest speed: 50 km/h at the arc's middle, which lies in the middle phase here
  near(c.lowestKmh, 50, 0.5, 'lowest');
  const low = at(run, (K.corner.from + K.corner.to) / 2);
  near(c.lowestAt.distance, D[low], 1.5, 'where the lowest speed is');
  assert.equal(c.lowestAt.phase, 'middle');
  near(c.entryKmh, S[entry.from], 1e-6, 'entry speed: where it starts to bend');
  near(c.exitKmh, S[c.to], 1e-6, 'exit speed: at its end');
  assert.deepEqual(CORNER_PHASES, ['braking', 'entry', 'middle', 'exit']);
});

test('task 7 fix 1: the middle is the tightest part of the bend: its curvature at least 80 % of the tightest, around the tightest point', () => {
  // one right-hand corner of three arcs: 80 m for 30 degrees, 25 m for 60 degrees, 80 m for 30 degrees
  const made = madeRun({ bends: [{ radius: 80, degrees: 30, side: 'right' }, { radius: 25, degrees: 60, side: 'right' }, { radius: 80, degrees: 30, side: 'right' }] });
  const run = open(made), list = corners(run), D = distanceOf(run), tight = made.known.bends[1];
  assert.equal(list.length, 1, 'one corner');
  const { middle, entry, exit } = list[0].phases;
  assert.equal(MIDDLE_CURVE, 0.8);
  near(list[0].radius, 25, 25 * 0.03, 'the tightest');
  // inside the 25 m arc (its curvature over 20 m reaches 80 % of the tightest 6 m inside each end of it), never in the 80 m ones
  assert.ok(D[middle.from] >= tight.startM - 1 && D[middle.to] <= tight.startM + tight.length + 1, `${D[middle.from]}..${D[middle.to]} in ${tight.startM}..${tight.startM + tight.length}`);
  assert.ok(D[middle.to] - D[middle.from] > tight.length - 16, 'most of it');
  assert.ok(entry && exit, 'the wider arcs are its entry and exit');
});

test('task 7 fix 1: braking that begins in the corner before: that corner\'s exit ends there, and this corner says where its braking begins', () => {
  // left 90 degrees, 40 m straight, right 90 degrees; the brake pressed from half-way through the left's exit to the right
  const opts = { bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] };
  const B = madeRun(opts).known.bends;
  const made = edited(opts, cols => { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= B[0].to - 0.3 && cols.t[i] < B[1].from + 0.3) cols.brake[i] = 0.5; });
  const run = open(made), [c1, c2] = corners(run), T = run.cols.t;
  assert.ok(c2.phases.braking, 'the second corner has its braking');
  near(T[c2.phases.braking.from], B[0].to - 0.3, 0.01, 'from the brake');
  assert.equal(c1.to, c2.phases.braking.from - 1, 'the first corner ends where the braking for the next begins');
  assert.ok(c2.phases.braking.from > c1.phases.middle.to, 'not before the first corner\'s middle');
  assert.equal(c2.brakingInCorner, 1, 'says the braking begins in corner 1');
  assert.equal(c1.brakingInCorner, undefined);
  const answer = cornersAnswer(run, { corner: 2 });
  assert.equal(answer.corners[0].brakingInCorner, 1);
  // corner 1 has no braking: its bend starts about 80 m after the stage's start, so the sentence names no other start than
  // the 50 m before it (Task 7 minor A)
  throwsCode(() => cornerRangeOf(run, 1, 'braking'), 'not-known', 'no braking', ['50 m']);
  assert.doesNotMatch(cornersAnswer(run, { corner: 1 }).corners[0].emptyPhases.braking, /stage's start/);
});

test('task 7 minor A: corner 1 without braking says "counted from the stage\'s start" only when its bend starts less than 50 m after it', () => {
  // the stage clock starts 5 s later: the bend (at 8.5 s) starts about 30 m after the stage's start
  const late = edited({}, cols => { for (let i = 0; i < cols.n; i++) cols.stageMs[i] = Math.max(0, cols.stageMs[i] - 5000); });
  const run = open(late), D = distanceOf(run), [c] = corners(run);
  assert.ok(D[c.bendFrom] - D[run.from] < 50, `the bend starts ${D[c.bendFrom] - D[run.from]} m after the start`);
  assert.equal(c.phases.braking, null);
  assert.match(cornersAnswer(run, { corner: 1 }).corners[0].emptyPhases.braking, /counted from the stage's start/);
});

test('task 7 minor B: the search for where the slowing began ends where the speed is below 5 km/h: no braking through a stop', () => {
  // before the corner (at 8.5 s): braking from 72 km/h to 0 from 7.2 to 7.5 s, standing with the brake held to 8 s, then
  // off again to 30 km/h at 8.5 s
  const made = edited({}, cols => {
    for (let i = 0; i < cols.n; i++) {
      const t = cols.t[i];
      if (t >= 7.2 && t < 7.5) { cols.speedKmh[i] = 72 * (7.5 - t) / 0.3; cols.brake[i] = 0.5; }
      else if (t >= 7.5 && t < 8) { cols.speedKmh[i] = 0; cols.brake[i] = 0.5; }
      else if (t >= 8 && t < 8.5) cols.speedKmh[i] = 30 * (t - 8) / 0.5;
    }
  });
  // Task 9 fix 1: the search for the last press ends at the stop too (8 to 8.08 s, after the last press at 8 s): no braking
  const run = open(made), [c] = corners(run);
  assert.equal(c.phases.braking, null);
  assert.match(c.whyNot.braking, /stood still between its last braking and the bend/);
});

test('task 9 fix 1: c-7\'s corner 1: braking, the brake let go, a standstill, then off into the bend: no braking phase', () => {
  // before the corner (at 8.5 s): braking from 72 km/h to 20 km/h from 6.6 to 7 s, rolling without the brake to a stop at
  // 7.3 s, standing to 7.6 s, then off without the brake to 30 km/h at 8.5 s: the last press lies before the standstill
  const made = edited({}, cols => {
    for (let i = 0; i < cols.n; i++) {
      const t = cols.t[i];
      if (t >= 6.6 && t < 7) { cols.speedKmh[i] = 72 - 52 * (t - 6.6) / 0.4; cols.brake[i] = 0.6; }
      else if (t >= 7 && t < 7.3) { cols.speedKmh[i] = 20 * (7.3 - t) / 0.3; cols.brake[i] = 0; }
      else if (t >= 7.3 && t < 7.6) { cols.speedKmh[i] = 0; cols.brake[i] = 0; }
      else if (t >= 7.6 && t < 8.5) { cols.speedKmh[i] = 30 * (t - 7.6) / 0.9; cols.brake[i] = 0; }
    }
  });
  const run = open(made), [c] = corners(run);
  assert.equal(c.phases.braking, null);
  assert.equal(c.whyNot.braking, 'the car stood still between its last braking and the bend');
  assert.equal(cornersAnswer(run, { corner: 1 }).corners[0].emptyPhases.braking, 'The car stood still between its last braking and the bend.');
});

test('task 7 minor D: a corner cut by the stage\'s end or start says its lowest speed and where it is are only of the part seen', () => {
  const K = madeRun().known.corner, mid = (K.from + K.to) / 2;
  const ended = edited({}, cols => {
    const stop = cols.stageMs[at({ cols }, mid)];
    for (let i = 0; i < cols.n; i++) if (cols.stageMs[i] > stop) cols.stageMs[i] = stop;
  });
  assert.match(cornersAnswer(open(ended), { corner: 1 }).corners[0].notKnown, /lowest speed and where it is/);
  const started = edited({}, cols => {
    const S = cols.stageMs, last = S[cols.n - 1], finish = cols.t[S.indexOf(last)];
    for (let i = 0; i < cols.n; i++) S[i] = Math.floor((Math.min(Math.max(cols.t[i], mid), finish) - mid) * 100 + 1e-9) * 10;
  });
  assert.match(cornersAnswer(open(started), { corner: 1 }).corners[0].notKnown, /lowest speed and where it is/);
});
const cornerRangeOf = (run, corner, phase) => measure(run, { values: ['motion.speed'], range: { corner, phase } });

test('task 7 fix 1: a corner cut by the finish or the start: cut, and what needs the missing part left out with the reason', () => {
  const K = madeRun().known.corner, mid = (K.from + K.to) / 2;
  // the stage clock stops in the middle of the corner (the finish there), and holds to the run's end
  const ended = edited({}, cols => {
    const stop = cols.stageMs[at({ cols }, mid)];
    for (let i = 0; i < cols.n; i++) if (cols.stageMs[i] > stop) cols.stageMs[i] = stop;
  });
  const run = open(ended), list = corners(run);
  assert.equal(list.length, 1, JSON.stringify(list));
  const c = list[0];
  assert.equal(c.cut, 'end');
  for (const k of ['exitKmh', 'degrees', 'length']) assert.equal(c[k], null, k);
  assert.equal(c.phases.exit, null);
  assert.ok(c.to <= run.to);
  const a = cornersAnswer(run, { corner: 1 }).corners[0];
  assert.equal(a.cut, 'end');
  assert.match(a.notKnown, /end/);
  assert.doesNotMatch(JSON.stringify(a), /NaN|undefined/);
  throwsCode(() => cornerRangeOf(run, 1, 'exit'), 'not-known', 'cut exit', ['end']);
  // the clock starts in the middle of the corner
  const started = edited({}, cols => {
    const S = cols.stageMs, last = S[cols.n - 1], finish = cols.t[S.indexOf(last)];
    for (let i = 0; i < cols.n; i++) S[i] = Math.floor((Math.min(Math.max(cols.t[i], mid), finish) - mid) * 100 + 1e-9) * 10;
  });
  const s = corners(open(started));
  assert.equal(s.length, 1, JSON.stringify(s));
  assert.equal(s[0].cut, 'start');
  for (const k of ['entryKmh', 'degrees', 'length']) assert.equal(s[0][k], null, k);
  assert.equal(s[0].phases.braking, null);
  assert.equal(s[0].phases.entry, null);
  // a corner well inside the stage is not cut
  assert.equal(corners(open(madeRun()))[0].cut, undefined);
});

test('task 7 fix 1: a corner with a hit or a landing inside carries how many, and its speeds are said not to be a clean corner\'s', () => {
  // all four wheels in the air for 0.1 s in the middle of the corner: a jump and its landing
  const made = edited({}, (cols, K) => {
    const mid = (K.corner.from + K.corner.to) / 2;
    for (let i = 0; i < cols.n; i++) if (cols.t[i] >= mid && cols.t[i] < mid + 0.1) for (let w = 0; w < 4; w++) cols.wheelLoad[i * 4 + w] = 0;
  });
  const run = open(made), [c] = corners(run);
  assert.equal(c.hits, 1);
  const a = cornersAnswer(run, {}).corners[0];
  assert.equal(a.hits, 1);
  assert.match(cornersAnswer(run, {}).note, /clean corner/);
  assert.equal(corners(open(madeRun()))[0].hits, 0);
});

test('task 7 fix 1: no corner: the sentence says when bends were left out because the car stood or spun in them', () => {
  const stood = edited({}, (cols, K) => { for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (K.corner.from + K.corner.to) / 2) < 0.2) cols.speedKmh[i] = 3; });
  throwsCode(() => cornerRangeOf(open(stood), 1), 'bad-request', 'stood', ['1 bend', 'stood']);
  const spun = edited({}, (cols, K) => { for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (K.corner.from + K.corner.to) / 2) < 0.2) cols.heading[i] += Math.PI; });
  throwsCode(() => cornerRangeOf(open(spun), 1), 'bad-request', 'spun', ['1 bend', 'spun']);
  throwsCode(() => cornerRangeOf(open(madeRun({ bends: [] })), 1), 'bad-request', 'a straight', ['no corner']);
});

test('task 7 fix 1: measure and series answers that use corners or phases carry the note that the numbers belong to this run', () => {
  const run = open(madeRun());
  assert.ok(measure(run, { values: ['motion.speed'], range: { corner: 1 } }).note.includes(CORNERS_NOTE));
  assert.ok(measure(run, { values: ['motion.speed'], groupBy: { by: 'phase' } }).note.includes(CORNERS_NOTE));
  assert.ok(series(run, { values: ['motion.speed'], range: { corner: 1, phase: 'middle' }, points: 10 }).note.includes(CORNERS_NOTE));
  assert.ok(!(measure(run, { values: ['motion.speed'] }).note ?? '').includes(CORNERS_NOTE));
});

test('a bend left out because the car stood in it is named, with its side and place, in every answer that lists or groups by corners', () => {
  const opts = { bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] };
  const stood = edited(opts, (cols, K) => {
    const B = K.bends[1];
    for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (B.from + B.to) / 2) < 0.2) cols.speedKmh[i] = 3;
  });
  const run = open(stood), B = stood.known.bends[1];
  assert.equal(corners(run).length, 1, 'the first bend stays a corner');
  const sentence = bendsLeftOut(run);
  assert.match(sentence, /^1 bend of 30 degrees or more was left out because the car stood \(under 5 km\/h\) in it: a right bend at (\d+) m from the stage's start\.$/);
  near(Number(sentence.match(/at (\d+) m/)[1]), B.startM, 5, 'its place');
  assert.equal(bendsLeftOut(open(madeRun(opts))), null, 'none without a stop');
  assert.ok(cornersAnswer(run, {}).note.includes(sentence), 'corners');
  assert.ok(cornersAnswer(run, { corner: 1 }).note.includes(sentence), 'one corner');
  assert.ok(measure(run, { values: ['motion.speed'], groupBy: { by: 'corner' } }).note.includes(sentence), 'measure by corner');
  assert.ok(measure(run, { values: ['motion.speed'], groupBy: { by: 'phase' } }).note.includes(sentence), 'measure by phase');
  assert.ok(measure(run, { values: ['motion.speed'], range: { corner: 1 } }).note.includes(sentence), 'measure in a corner');
  assert.ok(series(run, { values: ['motion.speed'], range: { corner: 1 }, points: 10 }).note.includes(sentence), 'series in a corner');
  assert.ok(!(measure(run, { values: ['motion.speed'] }).note ?? '').includes(sentence), 'not without corners');
  assert.equal(compareRuns(run, open(madeRun(opts)), { points: 5 }).corners.bendsLeftOut, `The first run: ${sentence}`, 'compare_runs');
  assert.equal(compareRuns(open(madeRun(opts)), run, { points: 5 }).corners.bendsLeftOut, undefined, 'only the first run\'s corners are listed');
  const host = { runs: () => [{ name: stood.name, size: stood.bytes.length, modified: 0 }], runBytes: () => stood.bytes,
    cars: () => Object.keys(carData), carData: slug => carData[slug] ?? null, setups: slug => carData[slug]?.data.setups ?? null, saveBytes: () => null, log: () => {} };
  const overview = JSON.parse(answer('run_overview', JSON.stringify({ run: stood.name }), host));
  assert.equal(overview.corners, 1);
  assert.equal(overview.cornersLeftOut, sentence, 'run_overview');
});

test('task 7: nothing before the start or after the finish; numbers from 1 in driving order inside the stage; without a stage clock the whole run', () => {
  const run = open(madeRun({ bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] }));
  const list = corners(run);
  assert.deepEqual(list.map(c => c.n), [1, 2]);
  for (const c of list) assert.ok(c.from >= run.from && c.to <= run.to);
  assert.ok(list[0].to < list[1].from);
  const none = open(madeRun({ stage: false }));
  assert.equal(corners(none).length, 1);
});

test('task 7: a stretch in which the car stands, or spins, is no corner', () => {
  // the speed under 5 km/h in the middle of the bend
  const stood = edited({}, (cols, K) => { for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (K.corner.from + K.corner.to) / 2) < 0.2) cols.speedKmh[i] = 3; });
  assert.deepEqual(corners(open(stood)), []);
  // the car turned round against its path for 0.4 s in the bend
  const spun = edited({}, (cols, K) => { for (let i = 0; i < cols.n; i++) if (Math.abs(cols.t[i] - (K.corner.from + K.corner.to) / 2) < 0.2) cols.heading[i] += Math.PI; });
  assert.deepEqual(corners(open(spun)), []);
});

test('task 7: one record far off (a wheel\'s contact point at 0, 0, 0) makes no corner and moves no place', () => {
  const made = edited({ bends: [] }, cols => { const i = Math.round(10 / 0.003); cols.tyreContactPoint.fill(0, i * 12 + 3, i * 12 + 6); });
  const run = open(made);
  assert.deepEqual(corners(run), []);
  const P = placeOf(run), i = Math.round(10 / 0.003);
  assert.ok(Number.isNaN(P.x[i]) && Number.isNaN(P.y[i]), 'that record has no place');
  assert.ok(Number.isFinite(P.x[i - 1]) && Number.isFinite(P.x[i + 1]));
  // a record pushed 300 m away and back: no corner either, and no place
  const far = open(edited({ bends: [] }, cols => { const i = Math.round(11 / 0.003); for (let w = 0; w < 4; w++) cols.tyreContactPoint[i * 12 + w * 3] += 300; }));
  assert.deepEqual(corners(far), []);
  assert.ok(Number.isNaN(placeOf(far).x[Math.round(11 / 0.003)]));
});

test('task 7: placeOf: the middle of the four contact points from above, x = -(the game\'s x), y = the game\'s z, so a left bend turns left', () => {
  const run = open(madeRun()), P = placeOf(run), C = run.cols.tyreContactPoint, i = 1000;
  let x = 0, z = 0;
  for (let w = 0; w < 4; w++) { x += C[i * 12 + w * 3] / 4; z += C[i * 12 + w * 3 + 2] / 4; }
  near(P.x[i], -x, 1e-9, 'x');
  near(P.y[i], z, 1e-9, 'y');
});

test('task 7: the corners answer: the list, or one corner with its phases, times and metres from the stage\'s start, and the note that the numbers belong to this run', () => {
  const run = open(madeRun({ bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] }));
  const all = cornersAnswer(run, {});
  assert.equal(all.run, run.name);
  assert.equal(all.count, 2);
  assert.equal(all.corners.length, 2);
  assert.ok(all.note.includes(CORNERS_NOTE));
  const T = timeOf(run), D = distanceOf(run), [c1] = corners(run);
  const a = all.corners[0];
  for (const k of ['n', 'side', 'x', 'y', 'time', 'distance', 'seconds', 'length', 'radius', 'degrees', 'entryKmh', 'lowestKmh', 'lowestAt', 'exitKmh', 'brakingFrom', 'hits']) assert.ok(k in a, k);
  near(a.time, T[c1.bendFrom], 0.001, 'time: where it starts to bend');
  near(a.distance, D[c1.bendFrom], 0.1, 'distance: where it starts to bend');
  assert.equal(a.brakingFrom, null, 'no braking');
  assert.ok(!('phases' in a), 'the list has no phases');
  const one = cornersAnswer(run, { corner: 2 });
  assert.equal(one.corners.length, 1);
  assert.equal(one.corners[0].n, 2);
  assert.deepEqual(Object.keys(one.corners[0].phases), CORNER_PHASES);
  assert.doesNotMatch(JSON.stringify(all), /NaN|Infinity|undefined/);
  throwsCode(() => cornersAnswer(run, { corner: 3 }), 'bad-request', 'no corner 3', ['2 corners']);
  throwsCode(() => cornersAnswer(run, { corner: 'first' }), 'bad-request', 'not a number');
  throwsCode(() => cornersAnswer(run, { bend: 1 }), 'bad-request', 'unknown key', ['"corner"']);
});

test('task 7: query.js: a range of a corner (all its phases) or of one phase; grouping by corner and by phase; the time outside them', () => {
  const run = open(madeRun({ bends: [{ radius: 40, degrees: 90, side: 'left', then: 40 }, { radius: 40, degrees: 90, side: 'right' }] }));
  const [c1, c2] = corners(run), T = timeOf(run);
  const one = measure(run, { values: ['motion.speed'], range: { corner: 2 } });
  assert.equal(one.range.records, c2.to - c2.from + 1);
  near(one.range.fromS, T[c2.from], 0.001, 'from');
  const mid = measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'middle' } });
  assert.equal(mid.range.records, c1.phases.middle.to - c1.phases.middle.from + 1);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'braking' } }), 'not-known', 'no braking', ['braking']);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 3 } }), 'bad-request', 'no corner 3', ['2 corners']);
  throwsCode(() => measure(run, { values: ['motion.speed'], range: { corner: 1, phase: 'apex' } }), 'bad-request', 'unknown phase', ['"middle"']);
  const s = series(run, { values: ['motion.speed'], range: { corner: 1 }, points: 10 });
  near(s.range.fromS, T[c1.from], 0.001, 'series from');
  const by = measure(run, { values: ['motion.speed'], groupBy: { by: 'corner' } });
  assert.deepEqual(by.rows.map(r => r.group), [{ corner: 1 }, { corner: 2 }]);
  assert.deepEqual(by.rows.map(r => r.records), [c1.to - c1.from + 1, c2.to - c2.from + 1]);
  assert.ok(by.outside.records > 0, 'the stage outside the corners');
  assert.equal(by.rows[0].records + by.rows[1].records + by.outside.records, by.range.records);
  const ph = measure(run, { values: ['motion.speed'], groupBy: { by: 'phase' } });
  assert.deepEqual(ph.rows.map(r => r.group.phase), CORNER_PHASES);
  const inPhases = ph.rows.reduce((n, r) => n + r.records, 0);
  assert.equal(inPhases, by.rows[0].records + by.rows[1].records, 'the phases are the corners\' records');
  // a straight: a grouping by corner keeps no row, and a corner range is refused
  const straight = open(madeRun({ bends: [] }));
  assert.deepEqual(measure(straight, { values: ['motion.speed'], groupBy: { by: 'corner' } }).rows, []);
  throwsCode(() => measure(straight, { values: ['motion.speed'], range: { corner: 1 } }), 'bad-request', 'no corner', ['no corner']);
});
