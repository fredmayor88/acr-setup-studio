// Task 8, second part: two kinds of event from the driver's recorded inputs (js/analysis/events.js): steering reversals and
// gear changes. Both can be many: the events answer counts them always and lists them only when their kind is asked for.
// On made-up runs (testlib/analysisRun.js) with the inputs changed by hand, never on the player's runs. Known answers are
// worked out by hand from the inputs written here and from how the made-up run picks its gears and revs (its top comment).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { EVENT_KINDS, events, eventsAnswer } from '../js/analysis/events.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
function edited(edit) {
  const made = madeRun(), cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols);
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
function each(cols, a, b, fn) { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i, cols.t[i]); }
const of = (run, kind) => events(run, { kinds: [kind] }).events;

/** The steering on the straight after the corner: 0 to 20 % right (12.6 to 12.8 s), back to 10 % left (to 13.1 s), then to
 *  `end` (to 13.3 s), held there to the stage's end. */
const zigzag = end => edited(cols => each(cols, 12.6, 18.2, (i, t) => {
  cols.steerAngle[i] = t < 12.8 ? (t - 12.6) : t < 13.1 ? 0.2 - (t - 12.8) : t < 13.3 ? -0.1 + (end + 0.1) * (t - 13.1) / 0.2 : end;
}));

test('task 8, second part: a steering reversal: the steering turns back by 10 % of its scale or more, then again by as much the other way', () => {
  // by hand: 20 % right at 12.8 s, back by 30 % to 10 % left at 13.1 s, then 15 % to the right again (to 5 %): one
  // reversal, from 12.8 to 13.1 s, strength 30 %. The made-up corner's own steering (7.6 % right, in and out) moves less
  // than 10 % and turns nothing
  const run = zigzag(0.05), list = of(run, 'steeringReversal');
  assert.equal(list.length, 1, JSON.stringify(list));
  near(run.cols.t[list[0].from], 12.8, 0.004, 'from');
  near(run.cols.t[list[0].to], 13.1, 0.004, 'to');
  near(list[0].strength, 30, 0.5, 'how far it turned back');
  assert.equal(list[0].unit, '%');
  // the steering going back only 8 % the other way after 13.1 s: it never turns again, so no reversal
  assert.equal(of(zigzag(-0.02), 'steeringReversal').length, 0);
  assert.equal(of(open(madeRun()), 'steeringReversal').length, 0, 'the made-up run as made');
});

test('task 8, second part: a gear change: from which gear to which, the revs leaving the old one and in the new one, the time between', () => {
  // by hand: the made-up run changes 1st to 2nd at 8 m/s (4 s) and 2nd to 3rd at 14 m/s (5.5 s) speeding up, 3rd to 2nd
  // at 14 m/s braking (17.177 s), all in the stage, each straight from one gear to the next. Revs: 900 + speed x 500 in
  // 1st, x 330 in 2nd, x 260 in 3rd
  const run = open(madeRun()), list = of(run, 'gearChange');
  assert.deepEqual(list.map(e => [e.fromGear, e.toGear]), [[1, 2], [2, 3], [3, 2]]);
  const [up] = list;
  near(run.cols.t[up.from], 4, 0.004, 'when');
  near(up.seconds, 0, 1e-9, 'no time between');
  near(up.rpmLeft, 900 + 8 * 500, 5, 'revs leaving 1st');
  near(up.rpmIn, 900 + 8 * 330, 5, 'revs in 2nd');
  assert.equal(up.strength, null);
  // neutral for 0.2 s between 1st and 2nd: the change takes 0.2 s; neutral and then the same gear again is no change
  const slow = edited(cols => { each(cols, 4, 4.2, i => { cols.gear[i] = 1; }); each(cols, 5.4, 5.45, i => { cols.gear[i] = 1; }); });
  const changes = of(slow, 'gearChange');
  near(changes[0].seconds, 0.2, 0.004, 'through neutral');
  assert.equal(changes[0].toGear, 2);
  assert.deepEqual(changes.map(e => [e.fromGear, e.toGear]), [[1, 2], [2, 3], [3, 2]], 'a moment in neutral within 2nd');
  // starting off from neutral is no change from a gear
  assert.ok(!list.some(e => e.fromGear === 0));
});

test('task 8, second part: reversals and gear changes are counted in the answer but listed only when asked for', () => {
  assert.deepEqual(EVENT_KINDS.slice(-2), ['steeringReversal', 'gearChange']);
  const run = zigzag(0.05), answer = eventsAnswer(run, {});
  assert.equal(answer.counts.steeringReversal, 1);
  assert.equal(answer.counts.gearChange, 3);
  assert.ok(!answer.events.some(e => e.kind === 'steeringReversal' || e.kind === 'gearChange'), 'not listed unless asked');
  assert.match(answer.note, /steering reversal|gear change/);
  const asked = eventsAnswer(run, { kinds: ['gearChange'] });
  assert.equal(asked.events.length, 3);
  assert.deepEqual(Object.keys(asked.events[0]).filter(k => /Gear|rpm/.test(k)), ['fromGear', 'toGear', 'rpmLeft', 'rpmIn']);
  assert.doesNotMatch(JSON.stringify(asked), /NaN|Infinity|undefined/);
});

/** The made-up run's columns without the records after `a` and before `b` (s): a hole in the recording. */
function withHole(cols, a, b) {
  const keep = [];
  for (let i = 0; i < cols.n; i++) if (!(cols.t[i] > a + 1e-9 && cols.t[i] < b - 1e-9)) keep.push(i);
  const out = { ...cols, n: keep.length };
  for (const k of Object.keys(cols)) {
    if (!ArrayBuffer.isView(cols[k]) || cols[k].length % cols.n) continue;
    const per = cols[k].length / cols.n, v = new cols[k].constructor(keep.length * per);
    keep.forEach((i, j) => { for (let q = 0; q < per; q++) v[j * per + q] = cols[k][i * per + q]; });
    out[k] = v;
  }
  return out;
}
function editedWith(edit, hole) {
  const made = madeRun();
  let cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols);
  if (hole) cols = withHole(cols, ...hole);
  return open({ name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) });
}
const zig = (t, end) => (t < 12.8 ? (t - 12.6) : t < 13.1 ? 0.2 - (t - 12.8) : t < 13.3 ? -0.1 + (end + 0.1) * (t - 13.1) / 0.2 : end);

test('task 8 fix 1: no steering reversal across a hole of more than 0.05 s in the recording', () => {
  // the zigzag of the test above, with the records from 12.94 to 13.0 s taken out (a hole of 0.06 s in the swing back): the
  // steering starts afresh after the hole, so the swing it saw before is not joined to the one after it: no reversal
  const holed = editedWith(cols => each(cols, 12.6, 18.2, (i, t) => { cols.steerAngle[i] = zig(t, 0.05); }), [12.94, 13.0]);
  assert.ok(holed.cols.t.some((x, j) => j > 0 && x - holed.cols.t[j - 1] > 0.05), 'the hole is there');
  assert.equal(of(holed, 'steeringReversal').length, 0);
  // a hole of 0.03 s is no hole: the reversal is found as before
  const small = editedWith(cols => each(cols, 12.6, 18.2, (i, t) => { cols.steerAngle[i] = zig(t, 0.05); }), [12.97, 13.0]);
  assert.equal(of(small, 'steeringReversal').length, 1);
});

test('task 8 fix 1: steering noise under 10 % is no reversal; steering that moves in steps is one', () => {
  // by hand: +-4 % at 10 Hz on the straight after the corner (8 % from top to bottom, under the 10 % slack): none
  const noisy = edited(cols => each(cols, 12.6, 18.2, (i, t) => { cols.steerAngle[i] = 0.04 * Math.sin(2 * Math.PI * 10 * t); }));
  assert.equal(of(noisy, 'steeringReversal').length, 0);
  // 0 to 20 % in four steps of 5 % (each held 0.1 s), down to 10 % left in six steps of 5 %, up to 5 % in three: the holds
  // turn nothing, so one reversal from the 20 % to the 10 % left, strength 30 %
  const steps = [0, 0.05, 0.1, 0.15, 0.2, 0.15, 0.1, 0.05, 0, -0.05, -0.1, -0.05, 0, 0.05];
  const stepped = edited(cols => each(cols, 12.6, 18.2, (i, t) => { cols.steerAngle[i] = steps[Math.min(steps.length - 1, Math.floor((t - 12.6) / 0.1 + 1e-9))]; }));
  const list = of(stepped, 'steeringReversal');
  assert.equal(list.length, 1, JSON.stringify(list));
  near(list[0].strength, 30, 1e-3, 'how far it turned back');
  near(stepped.cols.t[list[0].from], 13.0, 0.004, 'from the first record at 20 %');
});

test('task 8 fix 1: gear changes into and out of reverse, and none through more than 1 s of neutral', () => {
  // by hand, the made-up run's gears (game numbering: 0 reverse, 1 neutral, 2 first): 3rd (game 4) from 5.5 s on; from
  // 15.0 s neutral for 0.1 s, reverse for 0.5 s, neutral for 0.1 s, then 3rd again: 3rd to reverse and reverse to 3rd,
  // each 0.1 s, the dashboard's -1 for reverse
  const rev = edited(cols => {
    each(cols, 15.0, 15.1, i => { cols.gear[i] = 1; });
    each(cols, 15.1, 15.6, i => { cols.gear[i] = 0; });
    each(cols, 15.6, 15.7, i => { cols.gear[i] = 1; });
  });
  const changes = of(rev, 'gearChange').map(e => [e.fromGear, e.toGear, Math.round(e.seconds * 100) / 100]);
  assert.deepEqual(changes, [[1, 2, 0], [2, 3, 0], [3, -1, 0.1], [-1, 3, 0.1], [3, 2, 0]]);
  // neutral from 4.0 to 5.2 s, 1.2 s, between 1st and 2nd: more than GEAR_NEUTRAL_MAX_S, no change from 1st to 2nd
  const long = edited(cols => each(cols, 4.0, 5.2, i => { cols.gear[i] = 1; }));
  assert.deepEqual(of(long, 'gearChange').map(e => [e.fromGear, e.toGear]), [[2, 3], [3, 2]]);
});
