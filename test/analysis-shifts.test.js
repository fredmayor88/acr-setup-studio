// The gear changes of a run, judged (js/analysis/shifts.js): each upshift's push after against before, with every
// reason it is not judged; each downshift's revs against the limit; too high a gear at full throttle; the car's limit and
// the gears to shift at the limiter. On made-up runs (testlib/analysisRun.js) with columns changed, never on the player's
// runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { AFTER_S, ASK_ROAD, AT_LIMITER_WEAKER, BRAKE_TEXT, HEEL_AND_TOE, MOST_SHIFTS, REASONS, axlesOf, shifts, shiftsAnswer } from '../js/analysis/shifts.js';
import { timeOf } from '../js/analysis/along.js';
import { allCarData, cutCols, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';
import { answer } from '../js/analysis/tools.js';
import { applyToGearing, recordFromSetups } from '../js/gearSync.js';
import { defaultState } from '../js/state.js';
import { fdValue } from '../js/charts/ladder.js';

const carData = allCarData();
const RPM = 60 / (2 * Math.PI);
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
/** Every record whose time lies in [a, b) s gets fn(i). */
const during = (cols, a, b, fn) => { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i, cols.t[i]); };
function edited(opts, edit, cut = null) {
  const made = madeRun(opts);
  let cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  if (cut) cols = cutCols(cols, cut[0], cut[1], false);
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }), known: made.known };
}
/** The setup's overall ratio of each gear (gear 1 first), as the page works it out. */
function gearsOf(slug, setupName) {
  const { data, gearing: g } = carData[slug], s = data.setups.find(x => x.name === setupName) ?? data.setups[0];
  const state = applyToGearing(g, defaultState(g), recordFromSetups(data.params, s.values, null));
  return g.gear_sets[state.set].gears.map(x => x.value * fdValue(g, state));
}
/** The curve's torque at x rpm, straight between its points. */
function torque(curve, x) {
  for (let k = 1; k < curve.length; k++) if (x <= curve[k][0]) return curve[k - 1][1] + (curve[k][1] - curve[k - 1][1]) * (x - curve[k - 1][0]) / (curve[k][0] - curve[k - 1][0]);
  return 0;
}
/** The revs every record in a gear turns at by the setup's gears and the rear wheels' speed, so they fit the setup. */
function revsFromWheels(cols, gears) {
  for (let i = 0; i < cols.n; i++) {
    const k = cols.gear[i] - 2;
    if (k < 0 || k >= gears.length) continue;
    cols.rpms[i] = (cols.wheelAngularSpeed[i * 4 + 2] + cols.wheelAngularSpeed[i * 4 + 3]) / 2 * RPM * gears[k];
  }
}

/** One upshift at `at` s: full throttle in `from` (dashboard) at `rpm` with the driven wheels pushing `push`, 0.1 s in
 *  neutral, 0.1 s with the clutch closing, then full throttle in `to` pushing `after` until `until`; the new gear stays
 *  to the end of the run. each(i, t) changes a record after. */
function upshift(cols, { at, from = 3, to = 4, rpm = 7000, push = 4000, after = 4000, until = at + 2, each = () => {} }) {
  during(cols, at - 1.2, until, (i, t) => {
    const s = t < at ? 'before' : t < at + 0.1 ? 'neutral' : t < at + 0.2 ? 'closing' : 'after';
    cols.gear[i] = { before: from, neutral: 0, closing: to, after: to }[s] + 1;
    cols.gas[i] = { before: 1, neutral: 0, closing: 0.5, after: 1 }[s];
    cols.clutch[i] = { before: 1, neutral: 0, closing: 0.5, after: 1 }[s];
    cols.brake[i] = 0;
    cols.rpms[i] = { before: rpm, neutral: rpm - 500, closing: rpm - 1500, after: rpm - 1500 }[s];
    const f = { before: push, neutral: 0, closing: after / 2, after }[s];
    for (const w of [2, 3]) { cols.fx[i * 4 + w] = f / 2; cols.slipRatio[i * 4 + w] = 0.02; }
    each(i, t);
  });
  during(cols, until, 99, i => { if (cols.gear[i] !== 1) cols.gear[i] = to + 1; });
}
const DRY = { road: 'dry' };
const upAt = (run, s) => shifts(run, DRY).upshifts.find(u => Math.abs(run.cols.t[u.at] - s) < 0.01);
const downAt = (run, s) => shifts(run).downshifts.find(d => Math.abs(run.cols.t[d.at] - s) < 0.01);

test('an upshift: the push after against before; early, late, no clear difference', () => {
  const cases = [[3200, 'early', 80], [4400, 'late', 110], [4000, 'no clear difference', 100], [3900, 'no clear difference', 97.5]];
  for (const [after, judgement, pct] of cases) {
    const run = open(edited({}, cols => upshift(cols, { at: 8, after })));
    const u = upAt(run, 8);
    assert.equal(u.from, 3); assert.equal(u.to, 4);
    assert.equal(u.judgement, judgement, `after ${after}`);
    assert.equal(u.notJudged, null);
    near(u.pushAfter_pct, pct, 1e-6, 'push after in % of before');
    assert.equal(u.liftRpm, 7000);
    assert.equal(u.limiterCut, false);
    // the push falls under half at the lift and is back at 70 % of after when the drive is back
    near(u.noDrive_s, 0.2, 0.01, 'time without drive');
  }
});

test('the limiter: a cut only where the revs reach 99 % of the limit and then fall by more than 1 % before the lift', () => {
  // the limit is 8500 rpm; the revs climb to it right at the lift without falling: no cut, judged by the push (late)
  const climb = open(edited({}, cols => upshift(cols, { at: 8, after: 4400, rpm: 8000, each: (i, t) => { if (t < 8) cols.rpms[i] = Math.min(8500, 8000 + 2000 * (t - 7.75)); } })));
  const c = upAt(climb, 8);
  assert.equal(c.limiterCut, false);
  assert.equal(c.judgement, 'late');
  near(c.pushAfter_pct, 110, 1e-6, 'measured');
  // the revs touch the limit and fall to 8300 (2.4 % under it) before the lift: the limiter cut the push. On a pair the
  // car does not shift at the limiter: not known, with no share; this is checked before the throttle, even with no push
  const cutAt = (each = () => {}) => open(edited({}, cols => upshift(cols, { at: 8, after: 4400, rpm: 8300, each: (i, t) => {
    if (t > 7.8 && t < 7.82) cols.rpms[i] = 8500;
    each(cols, i, t);
  } })));
  const u = upAt(cutAt(), 8);
  assert.equal(u.limiterCut, true);
  assert.equal(u.notJudged, 'limiter');
  assert.equal(u.judgement, null);
  assert.equal(u.pushAfter_pct, null);
  assert.equal(shifts(cutAt()).car.atLimiter.length, 0);
  const noPush = upAt(cutAt((cols, i, t) => { if (t > 7.7 && t < 8) for (const w of [2, 3]) cols.fx[i * 4 + w] = 0; }), 8);
  assert.equal(noPush.notJudged, 'limiter');
  // a fall of 0.8 % from the peak is no cut
  const small = upAt(open(edited({}, cols => upshift(cols, { at: 8, after: 4400, rpm: 8432, each: (i, t) => { if (t > 7.8 && t < 7.82) cols.rpms[i] = 8500; } }))), 8);
  assert.equal(small.limiterCut, false);
  assert.equal(small.judgement, 'late');
  // on a pair the car shifts at the limiter (the Alfa's 2>3, its gears fitting the revs): right at the limiter
  const slug = 'alfa-romeo-gta-1300-junior-1972', L = carData[slug].gearing.engine.redline, gears = gearsOf(slug, 'Tarmac · Balanced');
  const alfa = open(edited({ slug, setup: 'Tarmac · Balanced' }, cols => {
    upshift(cols, { at: 8, from: 2, to: 3, after: 3000, until: 9.5 });
    revsFromWheels(cols, gears);
    during(cols, 7.8, 7.82, i => { cols.rpms[i] = L; });
  }));
  assert.ok(shifts(alfa).car.atLimiter.some(([a, b]) => a === 2 && b === 3), JSON.stringify(shifts(alfa).car));
  const r = upAt(alfa, 8);
  assert.equal(r.limiterCut, true);
  assert.equal(r.judgement, 'right at the limiter');
  assert.equal(r.pushAfter_pct, null);
  assert.equal(r.noDrive_s, null);
  // on a wet road the same cut stands without a judgement
  assert.equal(shifts(alfa, { road: 'wet' }).upshifts.find(x => x.at === r.at).notJudged, 'surface');
});

test('early needs room under the limit, and every judgement holds with the times measured moved by 0.05 s', () => {
  // the revs rise 2000 rpm/s to the lift at 7.9 s, the throttle off 0.1 s before the new gear: at 8300 at the lift they
  // would pass 99 % of the limit (8415) within the shift; at 7800 they would not
  const rising = top => open(edited({}, cols => upshift(cols, { at: 8, after: 3200, rpm: top, each: (i, t) => {
    if (t < 7.9) cols.rpms[i] = top - 2000 * (7.9 - t);
    else if (t < 8) { cols.rpms[i] = top; cols.gas[i] = 0.5; }
  } })));
  const near_ = upAt(rising(8300), 8);
  assert.equal(near_.notJudged, 'nearLimiter');
  assert.equal(near_.judgement, null);
  near(near_.pushAfter_pct, 80, 1e-6, 'the number stands');
  assert.equal(upAt(rising(7800), 8).judgement, 'early');
  // a late shift needs no room: the push decides
  assert.equal(upAt(open(edited({}, cols => upshift(cols, { at: 8, after: 4400, rpm: 8400 }))), 8).judgement, 'late');
  // the push before is 3600 from 0.3 to 0.17 s before the lift, 4000 after that: 92.5 % as measured, about 103 % with
  // the time before moved 0.05 s back: not steady
  const shaky = open(edited({}, cols => upshift(cols, { at: 8, after: 3700, each: (i, t) => {
    if (t > 7.69 && t < 7.82) for (const w of [2, 3]) cols.fx[i * 4 + w] = 1800;
  } })));
  const s = upAt(shaky, 8);
  assert.equal(s.notJudged, 'unsteady');
  assert.equal(s.judgement, null);
  assert.equal(s.pushAfter_pct, null);
  // the same, steady: early
  assert.equal(upAt(open(edited({}, cols => upshift(cols, { at: 8, after: 3700 }))), 8).judgement, 'early');
  for (const k of ['limiter', 'nearLimiter', 'unsteady']) assert.match(REASONS[k], /^[A-Z].*\.$/s, k);
});

test('an upshift is not judged, with its reason, without full throttle, a closed clutch, grip, quiet after, the whole record, or the tyres', () => {
  const reason = (edit, cut) => upAt(open(edited({}, cols => upshift(cols, { at: 8, after: 3200, each: (i, t) => edit(cols, i, t) }), cut)), 8);
  const cases = {
    throttle: (cols, i, t) => { if (t > 7.85 && t < 7.9) cols.gas[i] = 0.9; },
    clutch: (cols, i, t) => { if (t > 8.5 && t < 8.55) cols.clutch[i] = 0.9; },
    brake: (cols, i, t) => { if (t > 7.85 && t < 7.9) cols.brake[i] = 0.1; },
    wheelspin: (cols, i, t) => { if (t > 8.5 && t < 8.55) cols.slipRatio[i * 4 + 3] = 0.15; },
    soon: (cols, i, t) => { if (t > 9.0 && t < 9.1) cols.gas[i] = 0.5; },
  };
  for (const [why, edit] of Object.entries(cases)) {
    const u = reason(edit);
    assert.equal(u.notJudged, why, why);
    assert.equal(u.judgement, null, why);
    assert.equal(u.pushAfter_pct, null, why);
  }
  // the throttle not fully down again within 1.5 s: the throttle; the clutch never closing: the clutch
  assert.equal(reason((cols, i, t) => { if (t >= 8.2) cols.gas[i] = 0.8; }).notJudged, 'throttle');
  assert.equal(reason((cols, i, t) => { if (t >= 8.2) cols.clutch[i] = 0.8; }).notJudged, 'clutch');
  // a lift just after the time measured, still within 1 s of the drive's return
  assert.equal(reason((cols, i, t) => { if (t > 8.2 + AFTER_S[1] + 0.1 && t < 8.2 + AFTER_S[1] + 0.15) cols.brake[i] = 0.2; }).notJudged, 'soon');
  // a hole of 0.15 s in the time measured after
  assert.equal(reason(() => {}, [8.5, 0.15]).notJudged, 'hole');
  // near the finish (18.177 s): the time after is not all in the stage
  const end = open(edited({}, cols => upshift(cols, { at: 17.75, after: 3200 })));
  assert.equal(upAt(end, 17.75).notJudged, 'end');
  // a run saved before the file kept the tyres' forces
  const old = open(edited({ tyres: false }, cols => { during(cols, 6.8, 10, i => { cols.gear[i] = 4; }); during(cols, 8, 8.1, i => { cols.gear[i] = 1; }); during(cols, 8.1, 99, i => { if (cols.gear[i] !== 1) cols.gear[i] = 5; }); }));
  assert.equal(upAt(old, 8).notJudged, 'tyres');
  for (const k of Object.keys(cases)) assert.match(REASONS[k], /^[A-Z].*\.$/s, k);
});

test('a turbo car: full throttle for 0.95 s before the lift, and the push after taken 0.65 to 1 s after the drive is back', () => {
  const slug = 'lancia-037-evoluzione-2-1984';
  // the push after is 3200 from 0.65 s on; before that the turbo is still coming back (2000)
  const scene = (each = () => {}) => open(edited({ slug }, cols => upshift(cols, { at: 8, after: 3200, each: (i, t) => {
    if (t >= 8.2 && t < 8.2 + 0.6) for (const w of [2, 3]) cols.fx[i * 4 + w] = 1000;
    each(cols, i, t);
  } })));
  const u = upAt(scene(), 8);
  assert.equal(shifts(scene()).car.turbo, true);
  assert.equal(u.judgement, 'early');
  near(u.pushAfter_pct, 80, 1e-6, 'from 0.65 s after the drive is back');
  // full throttle only from 0.5 s before the lift: not judged
  assert.equal(upAt(scene((cols, i, t) => { if (t < 7.5) cols.gas[i] = 0.6; }), 8).notJudged, 'throttle');
  // the clutch slipping before the lift
  assert.equal(upAt(scene((cols, i, t) => { if (t > 7.8 && t < 7.85) cols.clutch[i] = 0.9; }), 8).notJudged, 'clutch');
});

test('on loose ground and where the ground is not known the numbers stand without a judgement', () => {
  // a gravel stage of the Stratos named in the track; no setup and no stage: not known
  const loose = open(edited({ track: 'Wales Hafren South' }, cols => upshift(cols, { at: 8, after: 3200 })));
  const u = upAt(loose, 8);
  assert.equal(u.notJudged, 'loose');
  assert.equal(u.judgement, null);
  near(u.pushAfter_pct, 80, 1e-6, 'the number stands');
  assert.deepEqual(shifts(loose).ground, { loose: true, from: 'stage', name: 'Hafren South' });
  const unknown = open(edited({ setup: null }, cols => upshift(cols, { at: 8, after: 3200 })));
  assert.equal(upAt(unknown, 8).notJudged, 'surface');
  // too high a gear: not known on loose ground, nor where the ground is not known (never an empty list)
  const slug = 'lancia-stratos', gears = gearsOf(slug, 'Tarmac · Balanced');
  const fits = opts => open(edited({ slug, ...opts }, cols => revsFromWheels(cols, gears)));
  assert.match(shiftsAnswer(fits({ track: 'Wales Hafren South' }), DRY).tooHighGear.notKnown, /^Loose ground: .* so too high a gear is not known\.$/);
  assert.ok(Array.isArray(shiftsAnswer(fits({}), DRY).tooHighGear), 'tarmac: a list');
  const run = fits({});
  run.memo('shifts:surface', () => ({ loose: null, from: null, name: null }));
  assert.match(shiftsAnswer(run, DRY).tooHighGear.notKnown, /surface is not known/);
  // the setup's surface where no stage is named
  assert.deepEqual(shifts(open(madeRun())).ground, { loose: false, from: 'setup', name: 'Tarmac' });
});

test('the road comes from the player: upshifts judged and too high a gear given only on a dry road and tarmac ground', () => {
  const scene = opts => open(edited(opts, cols => upshift(cols, { at: 8, after: 3200 })));
  const slug = 'lancia-stratos', gears = gearsOf(slug, 'Tarmac · Balanced');
  const fits = opts => open(edited({ slug, ...opts }, cols => revsFromWheels(cols, gears)));
  // without road: the numbers without a judgement, and the answer opens with what to ask
  const run = scene({}), none = upAt(run, 8), plain = shifts(run).upshifts.find(u => u.at === none.at);
  assert.deepEqual([plain.notJudged, plain.judgement], ['surface', null]);
  near(plain.pushAfter_pct, 80, 1e-6, 'the number stands');
  const a = shiftsAnswer(run);
  assert.deepEqual(Object.keys(a).slice(0, 3), ['ask', 'run', 'road']);
  assert.equal(a.ask, 'Ask the player whether the road was dry, wet or snowy, then call again with road.');
  assert.equal(a.ask, ASK_ROAD);
  assert.equal(a.road, null);
  assert.match(a.reasons.surface, /^Whether the road was dry, wet or snowy is not known .* ask the player\.$/);
  assert.match(shiftsAnswer(fits({})).tooHighGear.notKnown, /^Whether the road was dry is not known .* ask the player\.$/);
  assert.match(shiftsAnswer(run, { road: 'unknown' }).reasons.surface, /is not known/);
  assert.equal('ask' in shiftsAnswer(run, { road: 'unknown' }), false);
  // wet and snowy: the same, said so
  for (const [road, word] of [['wet', 'wet'], ['snow', 'snowy']]) {
    const w = shiftsAnswer(run, { road });
    assert.equal('ask' in w, false, road);
    assert.equal(w.road, road);
    assert.ok(w.upshifts.every(u => u.judgement === null && u.notJudged === 'surface'), road);
    assert.match(w.reasons.surface, new RegExp(`^The road was ${word}, as the player said: an earlier shift can be right where the tyres have less grip`));
    assert.match(w.note, new RegExp(`The road was ${word}, as the player said: the game does not record it\\.`));
    assert.match(shiftsAnswer(fits({}), { road }).tooHighGear.notKnown, new RegExp(`^The road was ${word}, as the player said: .* too high a gear is not known\\.$`));
  }
  // dry with a tarmac setup: judged; the note calls the surface the setup's, not the road's
  assert.equal(upAt(run, 8).judgement, 'early');
  assert.match(shiftsAnswer(run, DRY).note, /The ground is taken as tarmac from the setup, which is for Tarmac: if the stage was gravel, the judgements do not count\./);
  assert.ok(Array.isArray(shiftsAnswer(fits({}), DRY).tooHighGear));
  // dry with a gravel setup: loose ground
  const gravel = scene({ setup: 'Gravel · Balanced' });
  assert.equal(upAt(gravel, 8).notJudged, 'loose');
  assert.match(shiftsAnswer(gravel, DRY).note, /the setup is for Gravel; the road itself is not recorded/);
  // a stage that names another surface than the setup: the stage's
  const turini = scene({ setup: 'Gravel · Balanced', track: 'France Col de Turini' });
  assert.deepEqual(shifts(turini).ground, { loose: false, from: 'stage', name: 'Col de Turini' });
  assert.equal(upAt(turini, 8).judgement, 'early');
  assert.equal(upAt(scene({ track: 'Wales Hafren South' }), 8).notJudged, 'loose');
  // the downshifts need no road
  assert.strictEqual(shifts(run).downshifts, shifts(run, DRY).downshifts);
  // a road that is not one of the four
  assert.throws(() => shiftsAnswer(run, { road: 'damp' }), e => e instanceof AnalysisError && e.code === 'bad-request'
    && e.message.includes('"dry", "wet", "snow" or "unknown"') && /ask the player/.test(e.message));
});

test('a downshift: the most revs within 0.5 s after the clutch closes, over the limit when past 1 % over it', () => {
  const down = (peak, clutchCloses = true) => open(edited({}, cols => during(cols, 7, 11, (i, t) => {
    const s = t < 8 ? 0 : t < 8.1 ? 1 : 2;
    cols.gear[i] = [5, 1, 4][s];
    cols.clutch[i] = s === 0 ? 1 : s === 1 ? 0 : clutchCloses && t >= 8.3 ? 1 : 0.5;
    cols.rpms[i] = s === 0 ? 5000 : t > 8.6 && t < 8.65 ? peak : 6500;
  })));
  const over = downAt(down(9000), 8);
  assert.equal(over.from, 4); assert.equal(over.to, 3);
  assert.equal(over.rpmBefore, 5000);
  assert.equal(over.peakRpm, 9000);
  near(over.overLimit_pct, 100 * (9000 / 8500 - 1), 1e-6, 'over the limit');
  const within = downAt(down(8550), 8);
  assert.equal(within.peakRpm, 8550);
  assert.equal(within.overLimit_pct, null, 'within 1 % over the limit is drive');
  // a peak past the 0.5 s after the clutch closes does not count
  const late = open(edited({}, cols => during(cols, 7, 11, (i, t) => {
    cols.gear[i] = t < 8 ? 5 : t < 8.1 ? 1 : 4; cols.clutch[i] = t < 8 ? 1 : t < 8.3 ? 0 : 1; cols.rpms[i] = t > 8.9 && t < 8.95 ? 9000 : 6000;
  })));
  assert.equal(downAt(late, 8).overLimit_pct, null);
  const open_ = downAt(down(9000, false), 8);
  assert.equal(open_.notJudged, 'clutch');
  assert.equal(open_.peakRpm, null);
});

/** A downshift from 3rd gear to `to` (dashboard) at `at` s, in the made-up run's corner at 72 km/h: 0.1 s in neutral,
 *  0.05 s in the new gear with the clutch open, 0.05 s closing (0.5), then closed; the old gear back 1.5 s after. The revs
 *  of 2nd and 3rd gear follow the driven wheels by `ratios`, so the run shows them; with the clutch open the revs are
 *  `match` of what the new gear needs. The driven wheels' slip ratio is `slip` from `slipFrom` s after `at` for
 *  `slipFor` s, else `before` (to at) and 0. each(cols, i, t) changes a record after. A second downshift in the same run
 *  takes revs: false, so the first one's revs stay. */
function downshift(cols, { at = 10, to = 2, ratios = { 2: 12, 3: 9 }, match = 0.6, slip = 0, slipFrom = 0.2, slipFor = 0.2, before = 0, brake = 0,
  driven = [2, 3], revs = true, each = () => {} } = {}) {
  const wd = i => driven.reduce((sum, w) => sum + cols.wheelAngularSpeed[i * 4 + w], 0) / driven.length;
  if (revs) for (let i = 0; i < cols.n; i++) { const g = cols.gear[i] - 1; if (ratios[g]) cols.rpms[i] = wd(i) * RPM * ratios[g]; }
  during(cols, at - 1, at + 1.5, (i, t) => {
    const s = t < at ? 'old' : t < at + 0.1 ? 'neutral' : t < at + 0.15 ? 'open' : t < at + 0.2 ? 'closing' : 'new';
    cols.gear[i] = { old: 3, neutral: 0, open: to, closing: to, new: to }[s] + 1;
    cols.clutch[i] = { old: 1, neutral: 0, open: 0, closing: 0.5, new: 1 }[s];
    cols.gas[i] = 0;
    cols.brake[i] = brake;
    cols.rpms[i] = s === 'old' ? wd(i) * RPM * ratios[3] : s === 'new' ? wd(i) * RPM * (ratios[to] ?? 1) : match * wd(i) * RPM * (ratios[to] ?? 1);
    if (cols.slipRatio) for (const w of driven) cols.slipRatio[i * 4 + w] = t >= at + slipFrom && t < at + slipFrom + slipFor ? slip : t < at ? before : 0;
    each(cols, i, t);
  });
}
const downRun = (opts = {}, made = {}) => open(edited(made, cols => downshift(cols, opts)));

test('a downshift\'s revs as the clutch began to close against what the new gear needed, and the throttle before', () => {
  const run = downRun({ each: (cols, i, t) => { if (t >= 10.05 && t < 10.17) cols.gas[i] = 1; } }), d = downAt(run, 10);
  assert.deepEqual([d.from, d.to], [3, 2]);
  const c = run.cols, k0 = d.clutchStart;
  near(c.t[k0], 10.15, 0.004, 'the clutch\'s start: the last record before it closes under 0.02');
  assert.ok(c.clutch[k0] < 0.02 && c.clutch[k0 + 1] >= 0.02);
  // the run's own ratio of 2nd gear and rolling radius: the revs needed are 12 times the driven wheels' turning
  const ax = axlesOf(run);
  near(ax.ratio.get(2), 12, 0.01, 'the ratio of 2nd gear from the run');
  near(d.revsNeeded_rpm, ax.ratio.get(2) * c.speedKmh[k0] / 3.6 / ax.radius * RPM, 1e-6, 'revs needed');
  near(d.revsMatch_pct, 60, 1.5, 'revs match');
  assert.equal(d.revsAtClutch_rpm, c.rpms[k0]);
  assert.equal(d.neededOverLimit, false);
  near(d.throttlePeak_pct, 100, 1e-9, 'the most throttle');
  near(d.throttleLead_s, 0.1, 0.004, 'from 60 % throttle to the clutch\'s start');
  // no throttle: no lead
  assert.equal(downAt(downRun(), 10).throttleLead_s, null);
  // a gear that needs more than the limit at that speed: its own field, whatever the throttle did
  const high = downAt(downRun({ ratios: { 2: 30, 3: 9 } }), 10);
  assert.ok(high.revsNeeded_rpm > 1.02 * 8500, `${high.revsNeeded_rpm}`);
  assert.equal(high.neededOverLimit, true);
  const a = shiftsAnswer(downRun({ ratios: { 2: 30, 3: 9 } }), DRY);
  assert.equal(a.downshifts.find(x => x.gears === '3>2').neededOverLimit, true);
  assert.match(a.rules.downshift, /needs more than 2 % over the limit at that speed, so no throttle could have matched the revs/);
});

test('a downshift\'s effect: the driven wheels slipped, no slip or unclear, by the slip less the other wheels\', its start and length', () => {
  const effect = opts => downAt(downRun(opts), 10);
  const slipped = effect({ slip: -0.3 });
  assert.equal(slipped.effect, 'drivenWheelsSlipped');
  assert.equal(slipped.effectNotJudged, null);
  near(slipped.slipFromShift_pct, 30, 1e-4, 'the slip from the shift');
  near(slipped.slipStart_s, 0.05, 0.004, 'from the clutch\'s start');
  near(slipped.slipLength_s, 0.2, 0.004, 'its length');
  near(slipped.drivenSlipBefore_pct, 0, 1e-9, 'before');
  assert.equal(slipped.brake, false);
  assert.equal(effect({}).effect, 'none');
  assert.equal(effect({ slip: -0.1 }).effect, 'unclear');
  // with the brake on, 30 points
  const braked = effect({ slip: -0.2, brake: 0.5 });
  assert.deepEqual([braked.effect, braked.brake], ['unclear', true]);
  assert.equal(effect({ slip: -0.35, brake: 0.5 }).effect, 'drivenWheelsSlipped');
  // starting more than 0.1 s after the clutch's start, or lasting under 0.05 s: unclear
  assert.equal(effect({ slip: -0.3, slipFrom: 0.3 }).effect, 'unclear');
  assert.equal(effect({ slip: -0.3, slipFor: 0.03 }).effect, 'unclear');
  // the other wheels slipping the same way: not the shift's
  assert.equal(effect({ slip: -0.3, each: (cols, i, t) => { if (t >= 10.2 && t < 10.4) cols.slipRatio[i * 4] = cols.slipRatio[i * 4 + 1] = -0.3; } }).effect, 'none');
  // the revs over what the gear needs: the wheels pulled faster
  const over = effect({ match: 1.3, slip: 0.3 });
  assert.ok(over.revsMatch_pct > 100);
  assert.equal(over.effect, 'drivenWheelsSlipped');
  assert.equal(effect({ match: 1.3, slip: -0.3 }).effect, 'none', 'the other way');
  // the other wheels coming back from a lock as the clutch closes: not the driven wheels' slip
  const lock = (cols, i, t) => { if (t >= 9.9 && t < 10.18) cols.slipRatio[i * 4] = cols.slipRatio[i * 4 + 1] = -0.5; };
  const back = effect({ brake: 0.5, each: lock });
  assert.equal(back.effect, 'none');
  near(back.slipFromShift_pct, 0, 1e-9, 'their speeding up does not count');
  // ... and with the driven wheels slipping too, only theirs counts
  near(effect({ slip: -0.35, brake: 0.5, each: lock }).slipFromShift_pct, 35, 1e-4, 'the driven wheels\' own');
});

test('a downshift\'s effect is not known where the brake pedal rose while the clutch closed', () => {
  const effect = (rise, slip = -0.35) => downAt(downRun({ slip, brake: 0.5, each: (cols, i, t) => { if (t >= 10.17) cols.brake[i] = 0.5 + rise; } }), 10);
  const rose = effect(0.1);
  assert.deepEqual([rose.effect, rose.effectNotJudged], [null, 'brakeRising']);
  near(rose.slipFromShift_pct, 35, 1e-4, 'measured');
  assert.equal(effect(0.09).effect, 'drivenWheelsSlipped');
  // no slip: none, whatever the pedal did
  assert.equal(effect(0.3, 0).effect, 'none');
  // the pedal rising after the worst slip does not count
  assert.equal(downAt(downRun({ slip: -0.35, brake: 0.5, each: (cols, i, t) => { if (t >= 10.3) cols.brake[i] = 0.9; } }), 10).effect, 'drivenWheelsSlipped');
  assert.match(REASONS.brakeRising, /^The brake pedal rose by 10 points or more while the clutch closed, so whether the clutch or the harder braking slowed the driven wheels is not known\.$/);
});

test('a downshift\'s effect is not known, with its reason', () => {
  const why = (opts, made) => downAt(downRun(opts, made), 10).effectNotJudged;
  assert.equal(why({ slip: -0.3, each: (cols, i, t) => { if (t >= 10.25 && t < 10.3) for (const w of [2, 3]) cols.wheelLoad[i * 4 + w] = 100; } }), 'unloaded');
  assert.equal(why({ slip: -0.3, before: 0.2 }), 'slipping');
  assert.equal(why({ slip: -0.3, each: (cols, i, t) => { if (t >= 10.1 && t < 10.2) for (const w of [2, 3]) cols.slipRatio[i * 4 + w] = -0.15; } }), 'slippingAtClutch');
  // 2nd gear driven only with the driven wheels slipping 6 %: its ratio is not known
  const first = downAt(open(edited({}, cols => {
    downshift(cols, { slip: -0.3 });
    for (const [a, b] of [[4, 5.6], [17, 99]]) during(cols, a, b, i => { for (const w of [2, 3]) cols.slipRatio[i * 4 + w] = 0.06; });
    during(cols, 10.2, 11.5, i => { for (const w of [2, 3]) if (cols.slipRatio[i * 4 + w] === 0) cols.slipRatio[i * 4 + w] = 0.06; });
  })), 10);
  assert.deepEqual([first.effectNotJudged, first.revsNeeded_rpm, first.effect], ['gearRatio', null, null]);
  assert.equal(why({ slip: -0.3 }, { tyres: false }), 'tyres');
  // the clutch not closed within 1.5 s of the new gear
  const open_ = downAt(open(edited({}, cols => { downshift(cols, { slip: -0.3 }); during(cols, 10.1, 12, i => { cols.clutch[i] = 0; }); })), 10);
  assert.deepEqual([open_.effectNotJudged, open_.notJudged, open_.revsAtClutch_rpm], ['clutch', 'clutch', null]);
  // a hole in the recording in the time looked at; the stage's finish before its end
  assert.equal(downAt(open(edited({}, cols => downshift(cols, { slip: -0.3 }), [10.3, 0.15])), 10).effectNotJudged, 'hole');
  assert.equal(downAt(downRun({ at: 17.75, slip: -0.3 }), 17.75).effectNotJudged, 'end');
  // nearly at a standstill as the clutch began to close: no revs needed, no match, no effect
  const slow = kmh => downAt(downRun({ slip: -0.3, each: (cols, i, t) => { if (t >= 9.5 && t < 10.5) cols.speedKmh[i] = kmh; } }), 10);
  const still = slow(19.9);
  assert.deepEqual([still.effectNotJudged, still.effect, still.revsNeeded_rpm, still.revsMatch_pct, still.neededOverLimit], ['slow', null, null, null, null]);
  assert.equal(still.revsAtClutch_rpm, downRun().cols.rpms[still.clutchStart], 'the revs there still given');
  const moving = slow(20.1);
  assert.ok(moving.revsNeeded_rpm > 0 && moving.effect !== null && moving.effectNotJudged === null, 'judged from 20 km/h');
  assert.match(REASONS.slow, /^The car was under 20 km\/h as the clutch began to close, so the revs the new gear needed and the shift's effect are not known\.$/);
  // a front-driven car: the numbers without an effect
  const front = downAt(downRun({ slip: -0.3, driven: [0, 1] }, { slug: 'peugeot-306-ii-maxi-1997' }), 10);
  assert.deepEqual([front.effect, front.effectNotJudged], [null, 'frontDrive']);
  near(front.slipFromShift_pct, 30, 1e-4, 'measured');
  // four-wheel drive: the four wheels' slip alone
  const four = downAt(downRun({ slip: -0.3, driven: [0, 1, 2, 3] }, { slug: 'audi-quattro-gr4-1981' }), 10);
  assert.equal(four.effect, 'drivenWheelsSlipped');
  near(four.slipFromShift_pct, 30, 1e-4, 'the wheels\' slip alone');
  for (const k of ['unloaded', 'slipping', 'slippingAtClutch', 'gearRatio', 'frontDrive', 'brakeRising', 'slow']) assert.match(REASONS[k], /^[A-Z].*\.$/s, k);
});

test('a downshift whose new gear registers late: the clutch\'s start is looked for back through neutral', () => {
  // the new gear shows only at 10.17 s, with the clutch already at half from 10.15 s
  const late = downRun({ slip: -0.3, each: (cols, i, t) => { if (t >= 10 && t < 10.17) cols.gear[i] = 1; } }), d = downAt(late, 10), c = late.cols;
  near(c.t[d.clutchStart], 10.15, 0.004, 'in neutral');
  assert.ok(c.clutch[d.clutchStart] < 0.02 && c.gear[d.clutchStart] === 1);
  near(d.revsMatch_pct, 60, 1.5, 'the revs there');
  assert.equal(d.effect, 'drivenWheelsSlipped');
  // the clutch not open anywhere in neutral or the new gear before it closes: not known
  const shut = downAt(downRun({ slip: -0.3, each: (cols, i, t) => { if (t >= 10 && t < 10.2) cols.clutch[i] = 0.5; } }), 10);
  assert.deepEqual([shut.effectNotJudged, shut.effect, shut.clutchStart, shut.revsAtClutch_rpm, shut.revsMatch_pct], ['clutch', null, null, null, null]);
  assert.match(REASONS.clutch, /or was not seen to open before it\.$/);
});

test('the brake pedal through a downshift begun under braking: before, lowest, highest after it, at the end, under half; how it ended', () => {
  // 80 % before, 10 % at 10.05 to 10.1 s, 90 % from 10.15 s, 85 % once the clutch is closed
  const pedal = t => (t < 10.05 ? 0.8 : t < 10.1 ? 0.1 : t < 10.15 ? 0.5 : t < 10.2 ? 0.9 : 0.85);
  const d = downAt(downRun({ each: (cols, i, t) => { cols.brake[i] = pedal(t); } }), 10), b = d.braking;
  assert.deepEqual([b.brakeBefore_pct, b.brakeLowest_pct, b.brakeHighest_pct, b.brakeAfter_pct].map(x => Math.round(x)), [80, 10, 90, 85]);
  near(b.brakeUnderHalf_s, 0.05, 0.004, 'under 40 %');
  assert.equal(b.brakeEnd, 'held');
  // how the braking ended, the clutch closed at 10.2 s: let go at 10.05 s and kept off, let go 0.25 s after the clutch
  // closed: released; let go 0.35 s after, or 0.25 s after and pressed again 0.45 s after it: unclear
  const ending = (pedalAt, made = {}) => downAt(open(edited(made, cols => downshift(cols, { each: (c, i, t) => { c.brake[i] = pedalAt(t); } }))), 10).braking.brakeEnd;
  assert.equal(ending(t => (t < 10.05 ? 0.8 : 0)), 'released');
  assert.equal(ending(t => (t < 10.45 ? 0.8 : 0)), 'released');
  assert.equal(ending(t => (t < 10.55 ? 0.8 : 0)), 'unclear');
  assert.equal(ending(t => (t < 10.45 || (t >= 10.65 && t < 10.7) ? 0.8 : 0)), 'unclear');
  // held, but the next shift begins within the 0.5 s, or the stage ends: unclear
  assert.equal(ending(() => 0.8), 'held');
  const next = downAt(open(edited({}, cols => downshift(cols, { brake: 0.8, each: (c, i, t) => { if (t >= 10.6) c.clutch[i] = 0; } }))), 10);
  assert.equal(next.braking.brakeEnd, 'unclear');
  const atEnd = downAt(downRun({ at: 17.75, brake: 0.8 }), 17.75);
  assert.equal(atEnd.braking.brakeEnd, 'unclear');
  // begun without the brake: none
  assert.equal(downAt(downRun(), 10).braking, null);
  const a = shiftsAnswer(downRun({ each: (cols, i, t) => { cols.brake[i] = pedal(t); } }), DRY), x = a.downshifts.find(y => y.gears === '3>2');
  assert.deepEqual([x.brakeBefore_pct, x.brakeLowest_pct, x.brakeHighest_pct, x.brakeAfter_pct], [80, 10, 90, 85]);
  assert.equal(x.brakeEnd, 'held');
  assert.equal(a.summary.brakeInDownshifts.text, BRAKE_TEXT);
  assert.match(BRAKE_TEXT, /the brake pressure is not recorded\. A pedal held steady through the shift keeps the same braking\./);
  // with the made-up run's own downshift in its braking before the finish: the medians of the two
  const all = shifts(downRun({ each: (cols, i, t) => { cols.brake[i] = pedal(t); } }), DRY).downshifts.filter(y => y.braking);
  assert.equal(a.summary.brakeInDownshifts.underBraking, `${all.length} of ${a.summary.downshifts.reduce((sum, y) => sum + y.count, 0)}`);
  const mid = v => Math.round((v[0] + v[1]) / 2);
  assert.equal(all.length, 2);
  assert.deepEqual(all.map(y => y.braking.brakeEnd), ['held', 'held']);
  const counts = a.summary.brakeInDownshifts;
  assert.deepEqual([counts.held, counts.released, counts.unclear], [2, 0, 0]);
  assert.match(a.rules.brakeInDownshift, /The summary counts all three; its medians are over the held ones only\./);
  // the medians over the held ones only: a released one does not move them
  const mixed = shiftsAnswer(open(edited({}, cols => {
    downshift(cols, { at: 11.5, each: (c, i, t) => { c.brake[i] = t < 11.55 ? 0.8 : 0; } });
    downshift(cols, { at: 9, revs: false, each: (c, i, t) => { c.brake[i] = pedal(t + 1); } });
  })), DRY).summary.brakeInDownshifts;
  assert.deepEqual([mixed.held, mixed.released], [2, 1]);
  assert.equal(mixed.medianFall_pct, counts.medianFall_pct);
  assert.equal(a.summary.brakeInDownshifts.medianFall_pct, mid(all.map(y => y.braking.brakeBefore_pct - y.braking.brakeLowest_pct)));
  assert.equal(a.summary.brakeInDownshifts.medianLowestToHighest_pct, mid(all.map(y => y.braking.brakeHighest_pct - y.braking.brakeLowest_pct)));
});

test('the downshifts in the answer: per pair how many have an effect, the reasons, the largest slip first; what they bear on', () => {
  const made = edited({}, cols => {
    downshift(cols, { at: 11.5, slip: -0.5 });
    downshift(cols, { at: 9, slip: -0.2, revs: false });
  });
  const run = open(made), a = shiftsAnswer(run, DRY), s = shifts(run, DRY);
  const p = a.summary.downshifts.find(x => x.gears === '3>2'), mine = s.downshifts.filter(d => d.from === 3 && d.to === 2);
  assert.deepEqual(Object.keys(p).slice(0, 2), ['gears', 'judged']);
  assert.equal(p.judged, `${mine.filter(d => d.effect).length} of ${mine.length}`);
  assert.equal(p.slipped, 2);
  assert.equal(p.count, 3, 'and the made-up run\'s own 3>2 before its finish');
  near(p.medianRevsMatch_pct, 60, 1.5, 'the median revs match');
  // the largest slip first
  const listed = a.downshifts.filter(x => x.gears === '3>2');
  assert.deepEqual(listed.slice(0, 2).map(x => x.slipFromShift_pct), [50, 20]);
  assert.equal(shiftsAnswer(run, { road: 'dry', most: 1 }).downshifts.length, 0, 'the clearest upshift first, one item');
  assert.equal(shiftsAnswer(run, { road: 'dry', most: 2 }).downshifts[0].slipFromShift_pct, 50);
  // the note: how many have an effect, what one without may be, what bears on heel and toe, a shift made on purpose
  assert.match(a.note, new RegExp(`${s.downshifts.filter(d => d.effect).length} of the ${s.downshifts.length} downshifts have an effect\\. One without `
    + 'may have made the driven wheels slip or not: the records do not tell which\\.'));
  assert.ok(a.note.includes(HEEL_AND_TOE));
  assert.match(a.note, /An early or late shift can be the driver's choice, for example an early one on a slippery road for less push: ask the player before calling it a mistake\./);
  assert.match(a.rules.downshiftEffect, /Whether the shift started a slide is not known/);
  assert.doesNotMatch(JSON.stringify(a), /\bbad\b|\btiming\b|\b(soften|stiffen|raise|increase|reduce|improve)\b|works? the clutch/i);
  for (const k of Object.keys(a.reasons)) assert.match(a.reasons[k], /^[A-Z].*\.$/s, k);
});

test('too high a gear: naturally aspirated with its own curve, the lower gear pushing 15 % harder by the curve and the setup\'s gears', () => {
  const slug = 'lancia-stratos', gears = gearsOf(slug, 'Tarmac · Balanced'), curve = carData[slug].gearing.engine.curve;
  // 4th gear at 72 km/h, full throttle, a light push (within the grip the run used), for 1.5 s
  const made = edited({}, cols => {
    during(cols, 8, 9.5, i => { cols.gear[i] = 5; cols.gas[i] = 1; cols.clutch[i] = 1; cols.brake[i] = 0; for (const w of [2, 3]) { cols.fx[i * 4 + w] = 750; cols.slipRatio[i * 4 + w] = 0.02; } });
    revsFromWheels(cols, gears);
  });
  const run = open(made), s = shifts(run, DRY);
  assert.deepEqual(s.car.gears.map(r => +r.toFixed(9)), gears.map(r => +r.toFixed(9)));
  const list = s.tooHighGear.stretches;
  assert.equal(list.length, 1, JSON.stringify(list));
  const x = list[0], c = run.cols;
  assert.equal(x.gear, 4);
  near(c.t[x.from], 8, 0.01, 'from');
  near(c.t[x.to], 9.5, 0.01, 'to');
  const r = c.rpms[x.from], more = torque(curve, r * gears[2] / gears[3]) * gears[2] / (torque(curve, r) * gears[3]);
  assert.ok(more >= 1.15, `the made-up stretch needs a lower gear 15 % harder: ${more}`);
  near(x.harder_pct, 100 * (more - 1), 0.5, 'how much harder');
  const a = shiftsAnswer(run, DRY);
  assert.equal(a.tooHighGear[0].harder_pct % 5, 0, 'rounded to 5 %');
  assert.equal(a.tooHighGear[0].harder_pct, Math.round(100 * (more - 1) / 5) * 5);
  // the same push, too strong for the grip the run used at full throttle: none there (the run's own acceleration
  // in 2nd and 3rd, lighter than that, now counts)
  const strong = open(edited({}, cols => {
    during(cols, 8, 9.5, i => { cols.gear[i] = 5; cols.gas[i] = 1; cols.clutch[i] = 1; cols.brake[i] = 0; for (const w of [2, 3]) { cols.fx[i * 4 + w] = 3000; cols.slipRatio[i * 4 + w] = 0.02; } });
    revsFromWheels(cols, gears);
  }));
  const strongRun = y => strong.cols.t[y.to] >= 8 && strong.cols.t[y.from] < 9.5;
  assert.deepEqual(shifts(strong, DRY).tooHighGear.stretches.filter(y => strongRun(y)), []);
  // with wheelspin: none
  const spin = open(edited({}, cols => {
    during(cols, 8, 9.5, i => { cols.gear[i] = 5; cols.gas[i] = 1; cols.clutch[i] = 1; cols.brake[i] = 0; for (const w of [2, 3]) { cols.fx[i * 4 + w] = 750; cols.slipRatio[i * 4 + w] = 0.02; } });
    during(cols, 8.4, 8.6, i => { cols.slipRatio[i * 4 + 2] = 0.2; });
    revsFromWheels(cols, gears);
  }));
  // the spin cuts the stretch: 8 to 8.4 s is too short, 8.6 to 9.5 s stays
  const pieces = shifts(spin, DRY).tooHighGear.stretches.map(y => [spin.cols.t[y.from], spin.cols.t[y.to]]);
  assert.equal(pieces.length, 1, JSON.stringify(pieces));
  near(pieces[0][0], 8.6, 0.01, 'after the spin');
});

test('too high a gear is not known for a turbo car, nor where the setup\'s gears do not fit the revs', () => {
  const turbo = shiftsAnswer(open(madeRun({ slug: 'peugeot-208-rally4' })));
  assert.match(turbo.tooHighGear.notKnown, /turbo/);
  assert.equal(turbo.car.turbo, true);
  assert.match(turbo.car.shiftPoint, /not known/);
  assert.match(turbo.car.shiftPoint, /100 to 700 rpm/);
  // the made-up run's revs come from no gearbox: the gears do not fit
  const plain = shiftsAnswer(open(madeRun()));
  assert.match(plain.tooHighGear.notKnown, /do not turn the engine/);
  assert.match(plain.car.shiftPoint, /not known/);
  // no setup: the model's reason
  assert.match(shiftsAnswer(open(madeRun({ setup: null }))).tooHighGear.notKnown, /setup/);
});

test('the car: the limit, and the gears to shift at the limiter from the curve and the setup\'s gears, from 2nd gear up', () => {
  for (const slug of ['alfa-romeo-gta-1300-junior-1972', 'lancia-stratos']) {
    const data = carData[slug], setupName = data.data.setups.find(x => x.surface === 'Tarmac')?.name ?? data.data.setups[0].name;
    const gears = gearsOf(slug, setupName), curve = data.gearing.engine.curve, L = data.gearing.engine.redline;
    const run = open(edited({ slug, setup: setupName }, cols => revsFromWheels(cols, gears)));
    const s = shifts(run);
    assert.equal(s.car.limit_rpm, L);
    const expected = [];
    for (let k = 1; k + 1 < gears.length; k++) {
      if (torque(curve, L * gears[k + 1] / gears[k]) * gears[k + 1] / (torque(curve, L) * gears[k]) <= AT_LIMITER_WEAKER) expected.push([k + 1, k + 2]);
    }
    assert.deepEqual(s.car.atLimiter, expected, slug);
    const a = shiftsAnswer(run);
    if (expected.length) {
      assert.deepEqual(a.car.shiftAtLimiter, expected.map(([x, y]) => `${x}>${y}`));
      assert.match(a.car.shiftPoint, /the lower gear pulls harder right up to the limiter: by the car's torque curve/);
      assert.doesNotMatch(a.car.shiftPoint, /so shift/); // a fact, no advice
    } else {
      assert.equal(a.car.shiftAtLimiter, undefined);
      assert.match(a.car.shiftPoint, /An ideal shift point is not known/);
    }
  }
  // the Alfa: every pair from 2nd gear up
  const alfa = shifts(open(edited({ slug: 'alfa-romeo-gta-1300-junior-1972' }, cols => revsFromWheels(cols, gearsOf('alfa-romeo-gta-1300-junior-1972', carData['alfa-romeo-gta-1300-junior-1972'].data.setups[0].name)))));
  assert.ok(alfa.car.atLimiter.length >= 2 && alfa.car.atLimiter.every(([x]) => x >= 2), JSON.stringify(alfa.car.atLimiter));
});

test('the answer: the summary per pair of gears, the reasons explained once, the clearest first, thinned kind by kind', () => {
  const made = edited({}, cols => {
    upshift(cols, { at: 8, after: 3200, until: 9.5 });
    // a second upshift, not judged for wheelspin
    upshift(cols, { at: 10.5, from: 4, to: 5, after: 4400, until: 12.4, each: (i, t) => { if (t > 11.0 && t < 11.05) cols.slipRatio[i * 4 + 2] = 0.3; } });
  });
  const run = open(made), a = shiftsAnswer(run, DRY), s = shifts(run, DRY);
  const pairs = a.summary.upshifts.map(p => p.gears);
  assert.deepEqual(pairs, [...new Set(s.upshifts.map(u => `${u.from}>${u.to}`))].sort());
  const p34 = a.summary.upshifts.find(p => p.gears === '3>4'), p45 = a.summary.upshifts.find(p => p.gears === '4>5');
  assert.equal(p34.early, 1);
  assert.equal(p45.notJudged.wheelspin, 1);
  // how many of each pair's shifts are judged, and that one not judged may have been anything
  assert.equal(p34.judged, `${s.upshifts.filter(u => u.from === 3 && u.to === 4 && u.judgement).length} of ${p34.count}`);
  assert.equal(p45.judged, '0 of 1');
  assert.deepEqual(Object.keys(p45).slice(0, 2), ['gears', 'judged']);
  assert.match(a.note, new RegExp(`${s.upshifts.filter(u => u.judgement).length} of the ${s.upshifts.length} upshifts are judged\\. A shift that is not judged may `
    + 'have been early, late or right: the records do not tell which\\.'));
  assert.equal(p34.count, s.upshifts.filter(u => u.from === 3 && u.to === 4).length);
  assert.deepEqual(Object.keys(a.reasons), [...new Set(s.upshifts.concat(s.downshifts).map(x => x.notJudged).filter(Boolean))]);
  // the clearest first: the early one before the ones with no clear difference and the one not judged
  assert.equal(a.upshifts[0].judgement, 'early');
  assert.equal(a.upshifts[0].gears, '3>4');
  assert.equal(a.upshifts[a.upshifts.length - 1].notJudged !== undefined || a.upshifts[a.upshifts.length - 1].judgement !== 'early', true);
  near(a.upshifts[0].time, timeOf(run)[upAt(run, 8).at], 0.001, 'stage time');
  for (const k of ['x', 'y', 'distance', 'corner']) assert.ok(k in a.upshifts[0], k);
  assert.match(a.note, /What a shift cost in seconds is not known/);
  assert.doesNotMatch(a.note, /hundredths/);
  assert.match(a.note, /a corner right ahead, one gear change less/);
  assert.doesNotMatch(JSON.stringify(a), /\b(soften|stiffen|raise|increase|reduce|improve)\b/i);
  // thinned: one item, the clearest upshift
  const one = shiftsAnswer(run, { road: 'dry', most: 1 });
  assert.equal(one.upshifts.length + one.downshifts.length + (Array.isArray(one.tooHighGear) ? one.tooHighGear.length : 0), 1);
  assert.equal(one.upshifts[0].judgement, 'early');
  assert.match(one.note, /the 1 clearest are listed/);
  assert.equal(MOST_SHIFTS, 60);
  assert.throws(() => shiftsAnswer(run, { most: 0 }), e => e instanceof AnalysisError && e.code === 'bad-request');
  assert.throws(() => shiftsAnswer(run, { kinds: [] }), e => e instanceof AnalysisError && e.code === 'bad-request' && /"kinds"/.test(e.message));
});

test('the shifts tool answers through tools.js, within the size of every answer', () => {
  const made = edited({}, cols => upshift(cols, { at: 8, after: 3200 }));
  const host = { runs: () => [{ name: made.name, size: made.bytes.length, modified: 0 }], runBytes: n => (n === made.name ? made.bytes : null),
    cars: () => Object.keys(carData), carData: slug => carData[slug] ?? null, saveBytes: () => null, log: () => {} };
  const a = JSON.parse(answer('shifts', JSON.stringify({ run: made.name, road: 'dry' }), host));
  assert.equal(a.error, undefined, JSON.stringify(a));
  assert.equal(a.run, made.name);
  assert.ok(a.upshifts.some(u => u.judgement === 'early'));
  const bad = JSON.parse(answer('shifts', JSON.stringify({ run: made.name, most: 'all' }), host));
  assert.equal(bad.error, 'bad-request');
});
