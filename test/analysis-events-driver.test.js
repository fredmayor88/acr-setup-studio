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
