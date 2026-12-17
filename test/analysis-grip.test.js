// Grip used and unused grip (js/analysis/grip.js; spec, "Grip used and unused"): the axles' limit, the grip used in
// percent of the most the tyres gave, and the places where the driver left grip unused. On made-up runs
// (testlib/analysisRun.js) with some columns changed, never on the player's runs. Known answers are worked out by hand from
// how the made-up run is made and from the numbers written into it here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRun } from '../js/analysis/run.js';
import { AnalysisError } from '../js/analysis/errors.js';
import { listMeasurements, measurement, valuesOf } from '../js/analysis/measurements.js';
import { measure, series } from '../js/analysis/query.js';
import { compareRuns } from '../js/analysis/compare.js';
import { answer } from '../js/analysis/tools.js';
import { slideShares, tyreNamed, tyreRadiusCheck } from '../js/analysis/slide.js';
import { GAP_S, holesWhy } from '../js/analysis/along.js';
import { EVENT_KINDS, events } from '../js/analysis/events.js';
import { ASK_ROAD, FITS_FROM, FITS_TO, GATE_S, NOTE_BY_FORCE_MOST, OWN_UNDER, forceLoadReference, DRY_TYRES, HALF_LEAST_S, LIMIT_S, NOTE_MOST, PLACE_S, PLACE_SLIDE, PLACE_SLIDE_GRAVEL, placeSlide, ROADS, SPREAD_MOST_PCT, gripUsed, limitReached, tyreCheck, unusedGrip } from '../js/analysis/grip.js';
import { allCarData, madeRun } from '../testlib/analysisRun.js';
import { encodeRun } from '../js/setups/runfile.js';

const carData = allCarData();
const open = made => openRun({ name: made.name, bytes: made.bytes, carData, setups: {} });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);
const DEG = 180 / Math.PI;
const TYRE = 'TarmacMedium'; // the made-up run's tyres: the Tarmac setup's (its wheels roll on their radius, 0.296 m)
const DRY = { road: 'dry', tyre: TYRE };
const LIM = carData['lancia-stratos'].game.car.compounds[TYRE];
/** A sentence for an AI program: plain, ends with a full stop, no path, never "drive" for the run, no advice. */
function plain(s, what) {
  assert.equal(typeof s, 'string', what);
  assert.match(s, /^[A-Z"].*\.$/s, `${what}: a sentence: ${s}`);
  assert.doesNotMatch(s, /\\|[A-Za-z]:\/|\/(Users|home)\/|average|\bdrive\b|undefined|null|NaN|\[object|\bshould\b|\btry\b|time lost|lost time/i, `${what}: ${s}`);
}
const throwsCode = (fn, code, what, says = []) => assert.throws(fn, e => {
  assert.ok(e instanceof AnalysisError, `${what}: an AnalysisError, not ${e}`);
  assert.equal(e.code, code, `${what}: ${e.message}`);
  plain(e.message, what);
  for (const s of says) assert.ok(e.message.includes(s), `${what}: "${e.message}" names ${s}`);
  return true;
});
/** A made-up run with some columns changed: edit(cols, known) changes a copy; `hole`: [a, b] s of t whose records inside are
 *  taken out (a hole in the recording). */
function editedFile(opts, edit, hole) {
  const made = madeRun(opts);
  let cols = { ...made.cols };
  for (const k of Object.keys(cols)) if (ArrayBuffer.isView(cols[k])) cols[k] = cols[k].slice();
  edit(cols, made.known);
  if (hole) {
    const keep = [];
    for (let i = 0; i < cols.n; i++) if (!(cols.t[i] > hole[0] + 1e-9 && cols.t[i] < hole[1] - 1e-9)) keep.push(i);
    const out = { ...cols, n: keep.length };
    for (const k of Object.keys(cols)) {
      if (!ArrayBuffer.isView(cols[k]) || cols[k].length % cols.n) continue;
      const per = cols[k].length / cols.n, v = new cols[k].constructor(keep.length * per);
      keep.forEach((i, j) => { for (let q = 0; q < per; q++) v[j * per + q] = cols[k][i * per + q]; });
      out[k] = v;
    }
    cols = out;
  }
  return { name: 'edited.acrdrive', bytes: encodeRun({ cols, carModel: made.carModel, track: made.track, started: made.started, setup: made.setup }) };
}
const edited = (opts, edit, hole) => open(editedFile(opts, edit, hole));
/** The records whose time is in [a, b) (s of t). */
function each(cols, a, b, fn) { for (let i = 0; i < cols.n; i++) if (cols.t[i] >= a - 1e-9 && cols.t[i] < b - 1e-9) fn(i, cols.t[i]); }
const at = (run, t) => run.cols.t.findIndex(x => x >= t - 1e-9);
/** Full throttle on every record, then fn on the columns: so only the records fn gives under 95 % can be a place. */
const flatOut = fn => (cols, known) => { cols.gas.fill(1); fn(cols, known); };

// The "limit" run: through the made-up corner (8.6 to 12.3 s, 72 km/h) every tyre slips at its limit angle (slide share
// 1) on a load that swings from 1500 to 3500 N, with a force across of mu(load) x load, mu = 1.3 - 0.0001 x load: the
// most these tyres give is that line, and they use all of it. From 6.9 s up to the corner's changed part (8.6 s) every tyre
// carries 2000 N and half of what it could: 0.5 x mu(2000) x 2000 = 1100 N, no slip; from 7.0 s at 30 % throttle, the
// steering straight. Options: second, the line from 10.45 s on; from, where the corner's changed part starts; rear, the
// rear tyres' slide share in it (1 when not given); scatter(t), a factor on the force across.
const mu = load => 1.3 - 0.0001 * load;
const swing = t => 2500 + 1000 * Math.sin(2 * Math.PI * (t - 8.6) / 0.7);
function limitRun({ second = mu, step, from = 8.6, rear = 1, scatter = () => 1 } = {}) {
  return edited(step ? { step } : {}, cols => {
    each(cols, from, 12.3, (i, t) => {
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, lim = (k < 2 ? LIM.front : LIM.rear).tyre.grip.limitAngle / DEG, load = swing(t);
        cols.wheelLoad[j] = load; cols.slipAngle[j] = -Math.atan((k < 2 ? 1 : rear) * Math.tan(lim)); cols.slipRatio[j] = 0; cols.fx[j] = 0;
        // the second half of the corner may hold another line (second): the most the tyres give then varies
        cols.fy[j] = -(t < 10.45 ? mu(load) : second(load)) * load * scatter(t);
      }
    });
    each(cols, 6.9, 8.6, (i, t) => {
      if (t >= 7.0 - 1e-9) { cols.gas[i] = 0.3; cols.steerAngle[i] = 0; }
      for (let k = 0; k < 4; k++) { const j = i * 4 + k; cols.wheelLoad[j] = 2000; cols.fy[j] = 0.5 * mu(2000) * 2000; cols.fx[j] = 0; cols.slipAngle[j] = 0; cols.slipRatio[j] = 0; }
    });
  });
}
/** The stage's middle in time (s of t): where its two halves meet. */
const middle = run => (run.cols.t[run.from] + run.cols.t[run.to]) / 2;
/** Every place of an answer, both lists. */
const allPlaces = a => [...a.inCorners, ...a.onStraights];

test('the arguments: "road" and "tyre" are required, wet and snow only with the tyres tested, and an unknown road or tyre is not known', () => {
  const run = open(madeRun());
  assert.deepEqual([...ROADS], ['dry', 'wet', 'snow', 'unknown']);
  throwsCode(() => unusedGrip(run, { tyre: TYRE }), 'bad-request', 'road missing', ['"road"', 'dry', 'wet', 'snow', 'unknown']);
  throwsCode(() => unusedGrip(run, { road: 'damp', tyre: TYRE }), 'bad-request', 'a road that is none', ['"road"']);
  throwsCode(() => unusedGrip(run, { road: 'dry' }), 'bad-request', 'tyre missing', ['"tyre"', 'TarmacMedium ("Tarmac Medium")', 'GravelHard ("Gravel Hard")',
    'FullSnow ("Snow" in the game, "Snow (Studs)" on this site)', 'TarmacSnow ("Tarmac Snow")']);
  throwsCode(() => unusedGrip(run, { road: 'dry', tyre: 'Slicks' }), 'bad-request', 'a tyre the car does not have', ['TarmacMedium ("Tarmac Medium")']);
  throwsCode(() => unusedGrip(run, { road: 'dry', tyre: TYRE, most: 0 }), 'bad-request', 'most 0', ['"most"']);
  throwsCode(() => unusedGrip(run, { road: 'dry', tyre: TYRE, corner: 1 }), 'bad-request', 'a key it does not take', ['"corner"']);
  for (const road of ['wet', 'snow', 'unknown']) {
    const a = unusedGrip(run, { road, tyre: TYRE });
    assert.equal(a.known, false, road);
    plain(a.why, road);
    assert.ok(!('inCorners' in a), `${road}: no places`);
  }
  // an unknown road asks for it, as shifts does; wet and snow with other tyres than the ones tested: not known
  assert.equal(unusedGrip(run, { road: 'unknown', tyre: TYRE }).why, `Grip used and unused grip need the road, which the game does not send. ${ASK_ROAD}`);
  assert.equal(ASK_ROAD, 'Ask the player whether the road was dry, wet or snowy, then call again with road.');
  assert.equal(unusedGrip(run, { road: 'wet', tyre: TYRE }).why, 'Unused grip on a wet road was tested with the TarmacWet ("Tarmac Wet") tyres only, so it '
    + 'is not known for TarmacMedium.');
  // the game calls FullSnow "Snow"; "Snow (Studs)" is this site's name
  assert.equal(unusedGrip(run, { road: 'snow', tyre: 'TarmacSnow' }).why, 'Unused grip on snow was tested with the FullSnow ("Snow" in the game, "Snow (Studs)" '
    + 'on this site) tyres only, so it is not known for TarmacSnow.');
  // that comes before the wheels' size: the snow tyres are larger than the made-up wheels
  assert.match(unusedGrip(run, { road: 'snow', tyre: 'GravelMedium' }).why, /^Unused grip on snow was tested/);
  assert.match(unusedGrip(run, { road: 'snow', tyre: 'FullSnow' }).why, /^The wheels' size in this run does not fit the FullSnow tyres/);
  const unknown = unusedGrip(run, { road: 'dry', tyre: 'unknown' });
  assert.equal(unknown.known, false);
  assert.match(unknown.why, /does not record/);
  assert.match(unknown.why, /[Aa]sk the player/);
  assert.match(unknown.why, /TarmacMedium \("Tarmac Medium"\)/);
  // the wheels' size in the run does not fit the gravel tyres (1.5 and 3 mm larger): not known, with the reason
  const gravel = unusedGrip(run, { road: 'dry', tyre: 'GravelMedium' });
  assert.equal(gravel.known, false);
  assert.match(gravel.why, /does not fit the GravelMedium tyres/);
  // the same rules for the limit and the grip used
  throwsCode(() => limitReached(run, { tyre: TYRE }), 'bad-request', 'limit: road missing', ['"road"']);
  throwsCode(() => limitReached(run, { road: 'wet', tyre: TYRE }), 'not-known', 'limit: wet road', ['limit slip there is not known']);
  throwsCode(() => gripUsed(run, { road: 'dry', tyre: 'unknown' }), 'not-known', 'grip used: tyre unknown', ['ask the player']);
  throwsCode(() => gripUsed(run, { road: 'dry' }), 'bad-request', 'grip used: tyre missing', ['TarmacMedium']);
  // a run without the tyres' values: not known
  const old = unusedGrip(open(madeRun({ tyres: false })), DRY);
  assert.equal(old.known, false);
  plain(old.why, 'no tyre values');
});

test('an axle reached its limit with 2 s at a slide share of 0.8 to 1.5, over 1200 N, above 30 km/h; the made-up corner does not', () => {
  assert.equal(LIMIT_S, 2);
  // the made-up corner holds every tyre at a slide share of 0.37 (as the slide share's test): no axle reaches its limit
  const plainRun = open(madeRun()), none = limitReached(plainRun, DRY);
  for (const a of ['front', 'rear']) {
    assert.equal(none[a].reached, false, a);
    assert.equal(none[a].seconds, 0, a);
  }
  // the limit run: every tyre at a share of 1 from 8.6 to 12.3 s; by hand, each axle's two tyres' time added and halved is
  // the window's records times 0.003 s, within a step of the stage clock (10 ms) on which the records are weighed
  const run = limitRun(), lim = limitReached(run, DRY);
  let records = 0;
  each(run.cols, 8.6, 12.3, () => records++);
  for (const a of ['front', 'rear']) {
    assert.equal(lim[a].reached, true, a);
    near(lim[a].seconds, records * 0.003, 0.01, `${a}: seconds at the limit`);
  }
  // under 1200 N it does not count: the same run with every load in the corner at 1100 N
  const light = edited({}, cols => each(cols, 8.6, 12.3, i => {
    for (let k = 0; k < 4; k++) { cols.wheelLoad[i * 4 + k] = 1100; cols.slipAngle[i * 4 + k] = -(k < 2 ? LIM.front : LIM.rear).tyre.grip.limitAngle / DEG; }
  }));
  assert.equal(limitReached(light, DRY).front.reached, false, 'at 1100 N');
  // a share over 1.5 does not count: the slip angle at twice the limit angle's tangent
  const over = edited({}, cols => each(cols, 8.6, 12.3, i => {
    for (let k = 0; k < 4; k++) cols.slipAngle[i * 4 + k] = -Math.atan(1.6 * Math.tan((k < 2 ? LIM.front : LIM.rear).tyre.grip.limitAngle / DEG));
  }));
  assert.equal(limitReached(over, DRY).rear.seconds, 0, 'a share of 1.6');
});

test('grip used is the axle\'s forces over the least-squares line of force / load through the moments at the limit, times the load', () => {
  const run = limitRun(), G = gripUsed(run, DRY);
  assert.ok(G instanceof Float32Array && G.length === run.cols.n * 2);
  // in the corner the tyres give exactly the line: 100 %; on the straight half of it: 50 % (by hand: 1100 / (1.1 x 2000))
  for (const a of [0, 1]) {
    near(G[at(run, 10) * 2 + a], 100, 1e-3, `axle ${a} in the corner`);
    near(G[at(run, 7.7) * 2 + a], 50, 1e-3, `axle ${a} on the straight`);
  }
  // the measurement: the same numbers per axle, never over 100, in steps of 5
  const m = measurement('axle.gripUsed'), V = valuesOf(run, m, DRY);
  near(V[at(run, 7.7) * 2], 50, 1e-3, 'axle.gripUsed');
  assert.ok(V.every(v => Number.isNaN(v) || (v <= 100 && v % 5 === 0)), 'never over 100, in steps of 5');
  // the stage's two halves (its middle is at about 10.1 s) give the same line, and every moment lies on it
  const lim = limitReached(run, DRY);
  assert.equal(lim.front.halvesApartPct, 0);
  assert.equal(lim.front.spreadPct, 0);
  // not reached: no grip used, and the measurement says why
  throwsCode(() => valuesOf(open(madeRun()), m, DRY), 'not-known', 'not reached', ['never reached its limit', 'axle.slideShare', 'tyre.forceOverLoad']);
});

test('how much the most varied: the stage\'s two halves and the spread at the limit; halves over 10 % apart or a half under 0.5 s give no percentage', () => {
  assert.equal(HALF_LEAST_S, 0.5);
  // the corner's second part from 10.45 s holds a line 4 % under the first: the halves differ by a few percent, and grip
  // used is still given, in steps of 5
  const close = limitRun({ second: load => 0.96 * mu(load) }), c = unusedGrip(close, DRY);
  assert.ok(c.limit.front.halvesApartPct >= 1 && c.limit.front.halvesApartPct <= 6, `${c.limit.front.halvesApartPct} % apart`);
  assert.ok(c.limit.front.spreadPct > 0 && c.limit.front.spreadPct <= 10, `spread ${c.limit.front.spreadPct} %`);
  assert.match(c.units.halvesApartPct, /first and second half/);
  assert.match(c.units.spreadPct, /middle 80 %/);
  assert.ok(!('noGripUsed' in c.limit.front));
  const graded = allPlaces(c).filter(p => p.gripUsed);
  assert.ok(graded.length > 0);
  for (const p of graded) for (const v of Object.values(p.gripUsed)) assert.ok(v === 'at the limit' || v % 5 === 0, `${v} in steps of 5`);
  // 0.3 under the first line: the halves differ by more than 10 %, so no grip used, with the reason
  const far = limitRun({ second: load => 1.0 - 0.0001 * load }), f = unusedGrip(far, DRY);
  assert.ok(f.limit.front.halvesApartPct > 10, `${f.limit.front.halvesApartPct} % apart`);
  assert.ok(allPlaces(f).every(p => !p.gripUsed), 'no grip used');
  assert.ok(allPlaces(f).every(p => p.forceOverLoad && 'front' in p.forceOverLoad), 'the force over the load in its place');
  plain(f.limit.front.noGripUsed, 'no grip used');
  assert.match(f.limit.front.noGripUsed, /two halves, more than 10 %/);
  throwsCode(() => valuesOf(far, measurement('axle.gripUsed'), DRY), 'not-known', 'halves apart', ['two halves']);
  // The force over load at the limit scattered 25 % either way of the line, as much in both halves (every 0.05 s
  // up and down): the halves agree, but the spread is 50 %, 30 % or more, so no grip used, with the number
  assert.equal(SPREAD_MOST_PCT, 30);
  const wide = limitRun({ scatter: t => (Math.floor(t / 0.05) % 2 ? 1.25 : 0.75) }), w = unusedGrip(wide, DRY);
  assert.ok(w.limit.front.halvesApartPct <= 2, `${w.limit.front.halvesApartPct} % apart`);
  near(w.limit.front.spreadPct, 50, 2, 'spread');
  assert.match(w.limit.front.noGripUsed, /spreads over 5\d % around the most they gave .*30 % or more/);
  assert.ok(allPlaces(w).every(p => !p.gripUsed));
  throwsCode(() => valuesOf(wide, measurement('axle.gripUsed'), DRY), 'not-known', 'spread', ['30 % or more']);
  // the limit only from 0.3 s before the stage's middle: under 0.5 s in the first half, so no percentage
  const late = limitRun({ from: middle(open(madeRun())) - 0.3 }), l = unusedGrip(late, DRY);
  assert.equal(l.limit.front.reached, true);
  assert.ok(!('halvesApartPct' in l.limit.front));
  assert.match(l.limit.front.noGripUsed, /first half of the stage/);
  assert.ok(allPlaces(l).every(p => !p.gripUsed));
});

test('a place is 0.5 s or more above 30 km/h, throttle under 95 %, both axles\' slide share under 0.30; 0.49 s is none', () => {
  assert.equal(PLACE_S, 0.5);
  // one record every 0.01 s: 49 records of 0.01 s are 0.49 s, 50 are 0.5 s
  const window = (a, b, gas = 0.3) => edited({ step: 0.01 }, flatOut(cols => each(cols, a, b, i => { cols.gas[i] = gas; })));
  assert.equal(allPlaces(unusedGrip(window(7.0, 7.49), DRY)).length, 0, '0.49 s');
  const half = unusedGrip(window(7.0, 7.5), DRY);
  assert.equal(allPlaces(half).length, 1, '0.5 s');
  near(allPlaces(half)[0].seconds, 0.5, 1e-9, 'its seconds');
  // the throttle at 95 % is none; just under it, one place
  assert.equal(allPlaces(unusedGrip(window(7.0, 8.0, 0.95), DRY)).length, 0, 'throttle at 95 %');
  assert.equal(allPlaces(unusedGrip(window(7.0, 8.0, 0.9499), DRY)).length, 1, 'throttle at 94.99 %');
  // the made-up corner (slide share 0.37 on both axles) is none
  assert.equal(allPlaces(unusedGrip(window(8.6, 12.3), DRY)).length, 0, 'the corner at a slide share of 0.37');
  // the same corner at half the slip angle (0.19, 1.95 degrees) and half the force across (else its forces would not fit
  // these tyres: see the tyre check by forces below): a place, in corner 1
  const gentle = unusedGrip(edited({ step: 0.01 }, flatOut(cols => each(cols, 8.5, 12.4, i => {
    cols.gas[i] = 0.45;
    for (let k = 0; k < 4; k++) { cols.slipAngle[i * 4 + k] /= 2; cols.fy[i * 4 + k] /= 2; }
  }))), DRY);
  assert.equal(gentle.inCorners.length, 1);
  assert.equal(gentle.onStraights.length, 0);
  assert.equal(gentle.inCorners[0].kind, 'corner');
  assert.equal(gentle.inCorners[0].corner, 1);
});

test('with gravel tyres a place stays under 0.25 of the limit slip, with tarmac tyres under 0.30', () => {
  assert.equal(PLACE_SLIDE, 0.3);
  assert.equal(PLACE_SLIDE_GRAVEL, 0.25);
  for (const t of ['GravelSoft', 'GravelMedium', 'GravelHard']) assert.equal(placeSlide(t), 0.25, t);
  for (const t of ['TarmacSoft', 'TarmacMedium', 'TarmacHard', 'TarmacWet']) assert.equal(placeSlide(t), 0.3, t);
  // from 7.0 to 8.0 s, 30 % throttle and every tyre at `share` of these tyres' limit slip angle; the wheels turn as on
  // the tyres' radius
  const run = (tyre, share) => {
    const comp = carData['lancia-stratos'].game.car.compounds[tyre];
    return open(editedFile({ step: 0.01 }, flatOut(cols => {
      each(cols, 7.0, 8.0, i => {
        cols.gas[i] = 0.3;
        for (let k = 0; k < 4; k++) {
          const j = i * 4 + k, lim = comp[k < 2 ? 'front' : 'rear'].tyre.grip.limitAngle / DEG;
          cols.slipAngle[j] = -Math.atan(share * Math.tan(lim)); cols.slipRatio[j] = 0;
        }
      });
      for (let j = 0; j < cols.wheelAngularSpeed.length; j++) cols.wheelAngularSpeed[j] *= 0.296 / comp[j % 4 < 2 ? 'front' : 'rear'].tyre.radius;
    })));
  };
  const places = (tyre, share) => {
    const a = unusedGrip(run(tyre, share), { road: 'dry', tyre });
    assert.equal(a.known, true, a.why);
    return allPlaces(a).length;
  };
  assert.equal(places('TarmacMedium', 0.27), 1, 'tarmac at 0.27');
  assert.equal(places('GravelSoft', 0.27), 0, 'gravel at 0.27');
  assert.equal(places('GravelSoft', 0.23), 1, 'gravel at 0.23');
  const gravel = unusedGrip(run('GravelSoft', 0.23), { road: 'dry', tyre: 'GravelSoft' });
  assert.ok(gravel.note.includes('both axles under 0.25 of their limit slip (0.30 with tarmac tyres: gravel tyres give their most force at '
    + 'about 0.8 of their limit slip)'), gravel.note);
  assert.ok(gravel.note.length <= NOTE_MOST, `${gravel.note.length}`);
  assert.ok(unusedGrip(run('TarmacMedium', 0.27), DRY).note.includes('both axles under 0.30 of their limit slip and each axle'));
});

test('a record with an axle off the road (no tyre of it loaded) ends a place', () => {
  // under 95 % throttle from 7.0 to 8.2 s, one record every 0.01 s; from 7.50 to 7.55 s both rear tyres carry nothing:
  // a place of 0.5 s before (50 records) and one of 0.64 s after (7.56 to 8.19 s)
  const run = edited({ step: 0.01 }, flatOut(cols => each(cols, 7.0, 8.2, (i, t) => {
    cols.gas[i] = 0.3;
    if (t >= 7.5 - 1e-9 && t < 7.56 - 1e-9) for (const k of [2, 3]) { cols.wheelLoad[i * 4 + k] = 0; cols.fx[i * 4 + k] = 0; cols.fy[i * 4 + k] = 0; }
  })));
  const a = allPlaces(unusedGrip(run, DRY)).sort((p, q) => p.time - q.time);
  assert.equal(a.length, 2);
  near(a[0].seconds, 0.5, 1e-9, 'before');
  near(a[1].seconds, 0.64, 1e-9, 'after');
});

test('only up to the stage\'s finish; a run without a finish up to its last record, and the answer says so', () => {
  // the stop after the finish (18.177 s) at 36 km/h: under 95 % throttle from 18.2 to 18.9 s, no slip, still above 30 km/h
  const after = opts => edited(opts, flatOut(cols => each(cols, 18.2, 18.9, i => {
    cols.gas[i] = 0.3;
    for (let k = 0; k < 4; k++) cols.slipRatio[i * 4 + k] = 0;
  })));
  const finished = unusedGrip(after({}), DRY);
  assert.equal(allPlaces(finished).length, 0, 'after the finish');
  assert.ok(!('stage' in finished), 'the whole stage');
  const open_ = unusedGrip(after({ finish: false }), DRY);
  assert.equal(allPlaces(open_).length, 1, 'no finish: the stage goes on to the clock\'s last time');
  assert.match(open_.stage, /does not hold the stage's finish/);
  assert.doesNotMatch(open_.note, /stage's finish \(/, 'not in the note');
});

test('a hole of more than 0.05 s ends a place', () => {
  // under 95 % throttle from 7.0 to 8.2 s, one record every 0.01 s; the records after 7.50 and before 7.56 s taken out: a
  // place of 0.5 s before the hole (the record before it stands for no time) and one of 0.64 s after it
  const run = edited({ step: 0.01 }, flatOut(cols => each(cols, 7.0, 8.2, i => { cols.gas[i] = 0.3; })), [7.5, 7.56]);
  const a = allPlaces(unusedGrip(run, DRY)).sort((p, q) => p.time - q.time);
  assert.equal(a.length, 2);
  near(a[0].seconds, 0.5, 1e-9, 'before the hole');
  near(a[1].seconds, 0.64, 1e-9, 'after the hole');
  // 0.03 s is no hole
  assert.equal(allPlaces(unusedGrip(edited({ step: 0.01 }, flatOut(cols => each(cols, 7.0, 8.2, i => { cols.gas[i] = 0.3; })), [7.5, 7.53]), DRY)).length, 1);
});

test('each place says where, how long, how near the limit, the speed, the pedals, the steering and the corner; straights apart', () => {
  const run = limitRun(), a = unusedGrip(run, DRY);
  assert.equal(a.known, true);
  assert.equal(a.run, run.name);
  assert.equal(a.road, 'dry');
  assert.equal(a.tyre, TYRE);
  // the straights after the corner (12.427 to 14.427 s) and before the braking (15.027 to 16.427 s) at 30 % throttle, and
  // the first straight (from 7.0 s up to where the corner's slide share reaches 0.3) are places
  const first = allPlaces(a).find(p => Math.abs(p.time - (7.0 - run.cols.t[run.from])) < 0.01);
  assert.ok(first, 'the first straight is a place, from 7.0 s');
  // A place is on a straight only where the path is straight all through it (a radius over 1000 m over 20 m of
  // path) and no record lies in a corner. The first one runs on into the made-up corner (from 8.35 s), where the path
  // bends at 50 m: in inCorners, its corner null (most of its time lies in none)
  assert.equal(first.kind, 'corner');
  assert.ok(a.inCorners.includes(first));
  // the straights after the corner are straight all through: on straights
  assert.ok(a.onStraights.length >= 1);
  assert.ok(a.onStraights.every(p => p.kind === 'straight' && p.corner === null && p.time > 12.6 - run.cols.t[run.from]));
  for (const p of allPlaces(a)) {
    assert.deepEqual(Object.keys(p).filter(k => !['gripUsed', 'forceOverLoad'].includes(k)),
      ['n', 'kind', 'x', 'y', 'distance', 'time', 'seconds', 'slideShare', 'kmh', 'throttle', 'brake', 'pedals', 'steering', 'sidewaysG', 'corner']);
    assert.ok(p.seconds >= 0.5);
  }
  for (const l of [a.inCorners, a.onStraights]) assert.deepEqual(l.map(p => p.n), l.map((_, k) => k + 1));
  // What a place with corner null is
  const NULL_TEXT = "in no listed corner, and the path is not straight all through it: a gentle bend, or a straight with a slight curve or a corner's edge in it; see sidewaysG";
  assert.ok(a.units.corner.endsWith(`null in inCorners: ${NULL_TEXT}`), a.units.corner);
  assert.ok(a.units.kind.includes(`corner null: ${NULL_TEXT}`), a.units.kind);
  // by hand: on the first straight the tyres use half of the line (50 %) on each axle, at 72 km/h, 30 % throttle, no
  // brake, straight on, in no corner
  assert.deepEqual(first.gripUsed, { front: 50, rear: 50 });
  assert.ok(!('forceOverLoad' in first), 'both axles have grip used');
  near(first.kmh, 72, 0.1, 'speed');
  assert.equal(first.throttle, 30);
  assert.equal(first.brake, 0);
  assert.equal(first.pedals, 'throttle');
  near(first.steering, 0, 0.6, 'straight on (the place ends a few hundredths of a second into the corner)');
  assert.equal(first.corner, null);
  near(first.slideShare, 0, 0.01, 'no slip');
  // the order: (1 - the larger slide share) x time, the most unused grip first; the totals count them all
  for (const kind of ['inCorners', 'onStraights']) {
    const l = a[kind];
    assert.equal(a.total[kind].places, l.length, kind);
    near(a.total[kind].seconds, l.reduce((x, p) => x + p.seconds, 0), 0.01, `${kind}: total seconds`);
    for (let k = 1; k < l.length; k++) assert.ok((1 - l[k - 1].slideShare) * l[k - 1].seconds >= (1 - l[k].slideShare) * l[k].seconds - 0.01);
  }
  // the limit, per axle, and the words
  assert.equal(a.limit.front.reached, true);
  assert.equal(a.limit.rear.halvesApartPct, 0);
  plain(a.note, 'note');
  // The note keeps the road and the tyres as named, what a place is, the other reasons, the straights, the check by
  // forces and what the rule was tested on, in at most 1200 characters
  assert.equal(NOTE_MOST, 1200);
  assert.ok(a.note.length <= NOTE_MOST, `${a.note.length} characters`);
  for (const words of [/dry road and the TarmacMedium tyres the player named: the game records neither/, /A place is 0\.5 s or more/,
    /crest/, /a jump or rough ground/, /narrow road/, /next corner/, /waiting for the car to turn/, /throttle, not grip/,
    /could not be checked by the run's forces: under 1 s at slip angles of 1 to 2 degrees\./,
    /tested on 20 dry tarmac recordings at 0\.30 and 4 gravel recordings at 0\.25; the player named the tyres of 3 of them, the others' tyres were assumed\./,
    /On a straight with the brake off, the tyres stay far from their limit even at full throttle, so what is left there is throttle, not grip\./]) {
    assert.match(a.note, words);
  }
  assert.doesNotMatch(a.note, /halves|spread|99th percentile|least-squares/, 'how the fields are worked out is in units');
  assert.equal(a.rule, 'slide-share');
  assert.deepEqual(a.tyreCheck, { forces: 'not-checked', ratio: {} }, 'the made-up run has no slip angle of 1 to 2 degrees');
  assert.deepEqual(Object.keys(a), ['run', 'known', 'road', 'tyre', 'rule', 'inCorners', 'onStraights', 'total', 'limit', 'tyreCheck', 'units', 'note']);
  for (const k of ['gripUsed', 'forceOverLoad', 'pedals', 'halvesApartPct', 'spreadPct', 'noGripUsed', 'rule', 'tyreCheck']) plain(`The ${k}: ${a.units[k]}.`, k);
  assert.ok(!('forcesUnderPct' in a.units));
  assert.match(a.units.gripUsed, /"at the limit"/);
  assert.doesNotMatch(JSON.stringify(a), /time lost|lost time|NaN|undefined/);
  // most: the first n of each list only, and the note says how many there are
  const one = unusedGrip(run, { ...DRY, most: 1 });
  assert.equal(one.onStraights.length, 1);
  assert.deepEqual(one.onStraights[0], a.onStraights[0]);
  assert.equal(one.total.onStraights.places, a.onStraights.length);
  assert.equal(one.note, a.note);
});

test('the pedals of a place: the one at 5 % or more for most of it, both, or none', () => {
  // on the first straight from 7.0 to 7.8 s, the slip ratio left at 0
  const pedalsOf = (edit) => allPlaces(unusedGrip(edited({}, flatOut(cols => each(cols, 7.0, 7.8, (i, t) => {
    for (let k = 0; k < 4; k++) { cols.slipRatio[i * 4 + k] = 0; cols.fx[i * 4 + k] = 0; }
    edit(cols, i, t);
  }))), DRY));
  const brake = pedalsOf((cols, i) => { cols.gas[i] = 0; cols.brake[i] = 0.2; });
  assert.equal(brake.length, 1);
  assert.equal(brake[0].pedals, 'brake');
  assert.equal(brake[0].brake, 20);
  assert.equal(brake[0].throttle, 0);
  assert.equal(pedalsOf((cols, i) => { cols.gas[i] = 0.3; cols.brake[i] = 0.2; })[0].pedals, 'both');
  assert.equal(pedalsOf((cols, i) => { cols.gas[i] = 0; cols.brake[i] = 0; })[0].pedals, 'none');
  // the brake for 0.3 s, then the throttle for 0.5 s: the throttle for most of it
  assert.equal(pedalsOf((cols, i, t) => { const early = t < 7.3 - 1e-9; cols.gas[i] = early ? 0 : 0.3; cols.brake[i] = early ? 0.2 : 0; })[0].pedals, 'throttle');
  const a = unusedGrip(edited({}, flatOut(cols => each(cols, 7.0, 7.8, i => {
    cols.gas[i] = 0; cols.brake[i] = 0.2;
    for (let k = 0; k < 4; k++) { cols.slipRatio[i * 4 + k] = 0; cols.fx[i * 4 + k] = 0; }
  }))), DRY);
  assert.match(a.units.pedals, /unused braking grip/);
});

test('each place gives sidewaysG, the median size of the recorded sideways acceleration, and says what a small one means', () => {
  // the first straight from 7.0 to 7.8 s: 0.5 s at -0.3 g (to the right), then 0.3 s at 0.05 g: the median size is 0.3 g
  const a = unusedGrip(edited({}, flatOut(cols => each(cols, 7.0, 7.8, (i, t) => {
    cols.gas[i] = 0.3;
    for (let k = 0; k < 4; k++) { cols.slipRatio[i * 4 + k] = 0; cols.fx[i * 4 + k] = 0; }
    cols.accG[i * 3] = t < 7.5 - 1e-9 ? -0.3 : 0.05;
  }))), DRY);
  const places = allPlaces(a);
  assert.equal(places.length, 1);
  near(places[0].sidewaysG, 0.3, 1e-9, 'the median size, by time');
  // the other way round: 0.3 s at 0.3 g, 0.5 s at -0.05 g: 0.05 g
  const b = allPlaces(unusedGrip(edited({}, flatOut(cols => each(cols, 7.0, 7.8, (i, t) => {
    cols.gas[i] = 0.3;
    for (let k = 0; k < 4; k++) { cols.slipRatio[i * 4 + k] = 0; cols.fx[i * 4 + k] = 0; }
    cols.accG[i * 3] = t < 7.3 - 1e-9 ? 0.3 : -0.05;
  }))), DRY));
  near(b[0].sidewaysG, 0.05, 1e-9, 'the median size, by time');
  plain(`The sidewaysG: ${a.units.sidewaysG}.`, 'sidewaysG');
  assert.match(a.units.sidewaysG, /median size of the recorded sideways acceleration in g/);
  assert.match(a.units.sidewaysG, /where it is small, the tyres do little sideways work, and what is left is mostly throttle, as on a straight/);
});

test('an axle that never reached its limit: its force over its load at each place, naming tyre.forceOverLoad; the other keeps grip used', () => {
  // the rear tyres at half their limit slip in the corner: only the front reaches its limit
  const run = limitRun({ rear: 0.5 }), a = unusedGrip(run, DRY);
  assert.equal(a.limit.front.reached, true);
  assert.equal(a.limit.rear.reached, false);
  const first = allPlaces(a).find(p => Math.abs(p.time - (7.0 - run.cols.t[run.from])) < 0.01);
  // by hand: 1100 N over 2000 N on each rear tyre: 0.55
  assert.deepEqual(first.gripUsed, { front: 50 });
  assert.deepEqual(first.forceOverLoad, { rear: 0.55 });
  assert.match(a.limit.rear.noGripUsed, /^The rear axle never reached its limit/);
  assert.ok(!('noGripUsed' in a.limit.front));
  assert.match(a.units.forceOverLoad, /tyre\.forceOverLoad/);
  // the measurement: the front has values, the rear none, and a question says why
  const V = valuesOf(run, measurement('axle.gripUsed'), DRY);
  near(V[at(run, 7.7) * 2], 50, 1e-3, 'front');
  assert.ok(Number.isNaN(V[at(run, 7.7) * 2 + 1]), 'rear: none');
  const asked = measure(run, { values: ['axle.gripUsed'], range: { time: [7.2 - run.cols.t[run.from], 8.2 - run.cols.t[run.from]] }, ...DRY });
  assert.match(asked.note, /There is no axle\.gripUsed at the rear: the rear axle never reached its limit/);
  // neither axle at its limit (the made-up run): the force over the load of both; by hand 600 N over 2000 N, 0.3
  const none = unusedGrip(edited({}, cols => each(cols, 6.9, 8.6, (i, t) => {
    if (t >= 7.0 - 1e-9) { cols.gas[i] = 0.3; cols.steerAngle[i] = 0; }
    for (let k = 0; k < 4; k++) { const j = i * 4 + k; cols.wheelLoad[j] = 2000; cols.fy[j] = 600; cols.fx[j] = 0; cols.slipAngle[j] = 0; cols.slipRatio[j] = 0; }
  })), DRY);
  assert.equal(none.known, true, none.why);
  const p = allPlaces(none).find(q => Math.abs(q.time - 5.0) < 0.01);
  assert.deepEqual(Object.keys(p.forceOverLoad), ['front', 'rear']);
  // the place ends a few hundredths of a second into the made-up corner, with its larger forces
  for (const ax of ['front', 'rear']) near(p.forceOverLoad[ax], 0.3, 0.015, ax);
  assert.ok(!('gripUsed' in p));
});

// The tyre check by forces: on the straight after the made-up corner (72 km/h) every tyre given a slip angle of 1.5
// degrees, no slip ratio and a force across of slope x tan(1.5 degrees) x its load, so the check's slope is the one asked
// for, per axle. With the made-up run's tyres (TarmacMedium) the ratio is slope x K, K = tan(limit angle) / (muY0 x
// gammaY) from the car's data for each axle's tyres; by the wheels' size (0.296 m) only TarmacSoft, TarmacHard and TarmacWet
// can be named beside it. span: [from, to) s of t per axle; [12.5, 13.49) is 0.99 s of stage time, [12.5, 13.51) 1.01 s.
const K = Object.fromEntries(['TarmacSoft', 'TarmacMedium', 'TarmacHard', 'TarmacWet'].map(id => [id, Object.fromEntries(['front', 'rear'].map(ax => {
  const g = carData['lancia-stratos'].game.car.compounds[id][ax].tyre.grip;
  return [ax, Math.tan(g.limitAngle / DEG) / (g.muY0 * g.gammaY)];
}))]));
const ONE_AND_A_HALF = 1.5 / DEG;
function slopeFile(slope, span = {}) {
  return editedFile({}, cols => AXLES_.forEach((ax, a) => {
    const [from, to] = span[ax] ?? [12.5, 14.2];
    each(cols, from, to, i => {
      for (const k of [a * 2, a * 2 + 1]) {
        const j = i * 4 + k;
        cols.slipAngle[j] = -ONE_AND_A_HALF; cols.slipRatio[j] = 0; cols.fx[j] = 0;
        cols.fy[j] = slope[ax] * Math.tan(ONE_AND_A_HALF) * cols.wheelLoad[j];
      }
    });
  }));
}
const AXLES_ = ['front', 'rear'];
const slopeRun = (slope, span) => open(slopeFile(slope, span));
/** The slopes that give tyre `id` the ratio h on both axles. */
const slopeFor = (h, id = TYRE) => ({ front: h / K[id].front, rear: h / K[id].rear });

test('the tyre check by forces: the slope at slip angles of 1 to 2 degrees against the named tyres; fits, does not fit, not checked', () => {
  assert.deepEqual([FITS_FROM, FITS_TO], [0.5, 1.2]);
  // fits: every tyre of the same size fits too, and the answer says it rests on the player's word
  const run = slopeRun({ front: 15, rear: 15 }), c = tyreCheck(run, TYRE);
  assert.equal(c.state, 'fits');
  near(c.ratio.front, 15 * K.TarmacMedium.front, 0.006, 'front');
  near(c.ratio.rear, 15 * K.TarmacMedium.rear, 0.006, 'rear');
  assert.deepEqual(c.alsoFit, ['TarmacSoft', 'TarmacHard', 'TarmacWet']);
  assert.equal(c.text, 'The wheels\' size and the forces fit the TarmacMedium tyres, and also TarmacSoft, TarmacHard and TarmacWet: which of '
    + 'them was fitted rests on the player\'s word.');
  const a = unusedGrip(run, DRY);
  assert.equal(a.known, true);
  assert.deepEqual(a.tyreCheck, { forces: 'fits', ratio: c.ratio, alsoFit: ['TarmacSoft', 'TarmacHard', 'TarmacWet'] });
  assert.ok(a.note.includes(c.text));
  plain(a.note, 'note');
  assert.ok(a.note.length <= NOTE_MOST, `${a.note.length} characters`);
  // the wet tyres alone fit (slope 8): alsoFit empty, and the sentence says no other tyre fits
  const wet = tyreCheck(slopeRun({ front: 8, rear: 8 }), 'TarmacWet');
  assert.equal(wet.state, 'fits');
  assert.deepEqual(wet.alsoFit, []);
  assert.equal(wet.text, 'The wheels\' size and the forces fit the TarmacWet tyres, and no other tyres of this car.');
  // does not fit: refused with the ratios, and the tyres that would fit; grip used and unused grip are not known
  const low = slopeRun({ front: 8, rear: 8 }), no = unusedGrip(low, DRY);
  assert.equal(no.known, false);
  plain(no.why, 'refused');
  const r = tyreCheck(low, TYRE);
  assert.equal(r.state, 'does-not-fit');
  assert.equal(no.why, `The forces in this run do not fit the TarmacMedium tyres: at slip angles of 1 to 2 degrees the tyres' force grew `
    + `${r.ratio.front.toFixed(2)} (front) and ${r.ratio.rear.toFixed(2)} (rear) times as fast as expected of these tyres; 0.5 to 1.2 fits. `
    + 'By the wheels\' size and the forces, TarmacWet ("Tarmac Wet") would fit. Ask the player again which tyres were fitted. If these were, on a road they '
    + 'are not made for, this check was not tested for that. Until then grip used and unused grip are not known for this run.');
  assert.doesNotMatch(no.why, /most likely/);
  for (const id of ['tyre.slideShare', 'axle.slideShare', 'axle.gripUsed']) {
    throwsCode(() => valuesOf(low, measurement(id), DRY), 'not-known', id, ['do not fit the TarmacMedium tyres']);
  }
  const asked = measure(low, { values: ['axle.slideShare', 'motion.speed'], ...DRY });
  assert.match(asked.missing[0].why, /do not fit/);
  assert.deepEqual(Object.keys(asked.missing[0]), ['value', 'why']);
  assert.doesNotMatch(asked.note ?? '', /as given/);
  // none of the car's other tyres fits either
  const high = tyreCheck(slopeRun({ front: 30, rear: 30 }), TYRE);
  assert.equal(high.state, 'does-not-fit');
  assert.deepEqual(high.alsoFit, []);
  assert.match(high.text, /fits\. None of this car's other tyres fits either\. Ask the player again/);
  // not checked: no slip angle of 1 to 2 degrees in the made-up run; the answer is given and says so
  const none = tyreCheck(open(madeRun()), TYRE);
  assert.deepEqual(none, { state: 'not-checked', ratio: {}, text: 'The TarmacMedium tyres could not be checked by the run\'s forces: under 1 s '
    + 'at slip angles of 1 to 2 degrees.' });
  assert.ok(valuesOf(open(madeRun()), measurement('axle.slideShare'), DRY).length > 0);
  assert.match(measure(open(madeRun()), { values: ['axle.slideShare'], ...DRY }).note, /could not be checked by the run's forces/);
  // the wheels' size comes first: a tyre it rules out is not checked by the forces
  const gravel = unusedGrip(run, { road: 'dry', tyre: 'GravelMedium' });
  assert.match(gravel.why, /^The wheels' size in this run does not fit the GravelMedium tyres/);
});

test('the tyre check: an axle counts with 1 s; axles that disagree fit; both limits at their edges', () => {
  // 0.99 s on both axles: no axle counts, not checked; 1.01 s on the front alone: the front counts
  const short = tyreCheck(slopeRun({ front: 8, rear: 8 }, { front: [12.5, 13.49], rear: [12.5, 13.49] }), TYRE);
  assert.equal(short.state, 'not-checked');
  assert.ok(!('alsoFit' in short));
  const front = tyreCheck(slopeRun({ front: 8, rear: 15 }, { front: [12.5, 13.51], rear: [12.5, 13.49] }), TYRE);
  assert.equal(front.state, 'does-not-fit', 'the front alone counts, and it is under 0.5');
  assert.deepEqual(Object.keys(front.ratio), ['front']);
  assert.match(front.text, /grew \d\.\d\d \(front\) times as fast/);
  // the axles disagree: one under 0.5 and the other within, or one under and the other over: fits
  for (const [f, rr] of [[8, 15], [8, 30], [15, 30]]) {
    const c = tyreCheck(slopeRun({ front: f, rear: rr }), TYRE);
    assert.equal(c.state, 'fits', `${f} / ${rr}`);
  }
  // the edges, on the ratio as the answer shows it (2 decimals): 0.496 (0.50) and 1.204 (1.20) fit, 0.494 (0.49) and 1.206
  // (1.21) do not
  for (const [h, state] of [[0.496, 'fits'], [0.494, 'does-not-fit'], [1.204, 'fits'], [1.206, 'does-not-fit']]) {
    const c = tyreCheck(slopeRun(slopeFor(h)), TYRE);
    assert.equal(c.state, state, String(h));
  }
});

test('the wheels\' size: 1.5 mm on a driven axle, 1 mm on the other', () => {
  // the made-up Stratos drives its rear wheels: rear wheels 1.4 mm larger than the tyres' radius fit, the front ones not
  const bigger = (front, rear) => open(editedFile({}, cols => {
    for (let j = 0; j < cols.wheelAngularSpeed.length; j++) {
      const r = 0.296, by = (j % 4) < 2 ? front : rear;
      cols.wheelAngularSpeed[j] *= r / (r + by);
    }
  }));
  const rearOnly = tyreRadiusCheck(bigger(0, 0.0014), TYRE);
  assert.equal(rearOnly.rear.state, 'fits');
  assert.equal(rearOnly.front.state, 'fits');
  assert.equal(tyreRadiusCheck(bigger(0, 0.0016), TYRE).rear.state, 'contradicts');
  assert.equal(tyreRadiusCheck(bigger(0.0014, 0), TYRE).front.state, 'contradicts');
  assert.equal(tyreRadiusCheck(bigger(0.0009, 0), TYRE).front.state, 'fits');
});

// A wet road or snow: the "limit" run made for the tyres named. Through the made-up corner from 8.6 s every tyre slips at
// these tyres' limit angle up to `until` (per axle), and at 0.6 of it after, on a load that swings from 1500 to 3500 N,
// with a force across of mu(load) x load: the run's highest force over load (about 1.15). From 6.9 s up to the corner every
// tyre carries 2000 N and 1100 N across (0.55 of its load, under 60 % of the highest), from 7.0 s at 30 % throttle: a
// place. The wheels turn as on the tyres' radius (FullSnow: 0.310 m, the made-up run's 0.296 m). Options: flat, full
// throttle everywhere but [7.0, placeTo); slope, the tyre check's slope on the straight after the corner (slopeFile).
function roadFile(tyre, { until = {}, flat = false, placeTo = 8.6, step, slope } = {}) {
  const comp = carData['lancia-stratos'].game.car.compounds[tyre];
  return editedFile(step ? { step } : {}, cols => {
    if (flat) cols.gas.fill(1);
    each(cols, 8.6, 12.3, (i, t) => {
      for (let k = 0; k < 4; k++) {
        const j = i * 4 + k, ax = k < 2 ? 'front' : 'rear', lim = comp[ax].tyre.grip.limitAngle / DEG, load = swing(t);
        cols.wheelLoad[j] = load; cols.slipRatio[j] = 0; cols.fx[j] = 0;
        cols.slipAngle[j] = -Math.atan((t < (until[ax] ?? 12.3) - 1e-9 ? 1 : 0.6) * Math.tan(lim));
        cols.fy[j] = -mu(load) * load;
      }
    });
    each(cols, 6.9, 8.6, (i, t) => {
      if (t >= 7.0 - 1e-9 && t < placeTo - 1e-9) { cols.gas[i] = 0.3; cols.steerAngle[i] = 0; }
      for (let k = 0; k < 4; k++) { const j = i * 4 + k; cols.wheelLoad[j] = 2000; cols.fy[j] = 0.5 * mu(2000) * 2000; cols.fx[j] = 0; cols.slipAngle[j] = 0; cols.slipRatio[j] = 0; }
    });
    if (slope) {
      each(cols, 12.5, 14.2, i => {
        for (let k = 0; k < 4; k++) {
          const j = i * 4 + k;
          cols.slipAngle[j] = -ONE_AND_A_HALF; cols.slipRatio[j] = 0; cols.fx[j] = 0;
          cols.fy[j] = slope * Math.tan(ONE_AND_A_HALF) * cols.wheelLoad[j];
        }
      });
    }
    const radius = comp.front.tyre.radius;
    for (let j = 0; j < cols.wheelAngularSpeed.length; j++) cols.wheelAngularSpeed[j] *= 0.296 / radius;
  });
}
const roadRun = (tyre, opts) => open(roadFile(tyre, opts));
const WET = { road: 'wet', tyre: 'TarmacWet' };

test('a wet road with the TarmacWet tyres: the places where both axles\' force over load is under 60 % of the run\'s highest', () => {
  assert.equal(OWN_UNDER, 0.6);
  const run = roadRun('TarmacWet'), a = unusedGrip(run, WET);
  assert.equal(a.known, true, a.why);
  assert.deepEqual(Object.keys(a), ['run', 'known', 'road', 'tyre', 'rule', 'inCorners', 'onStraights', 'total', 'highestForce', 'tyreCheck', 'units', 'note']);
  assert.equal(a.rule, 'share-of-highest-force');
  // the highest: each axle's force over load over 0.1 s, its 99th percentile; the time at the limit, 3.7 s on both axles
  const { highest } = forceLoadReference(run);
  near(highest[0], 1.15, 0.01, 'front highest');
  for (const [k, ax] of ['front', 'rear'].entries()) {
    assert.equal(a.highestForce[ax].forceOverLoad, Math.round(100 * highest[k]) / 100, ax);
    near(a.highestForce[ax].limitSeconds, 3.7, 0.05, `${ax}: at the limit`);
    assert.equal(a.highestForce[ax].reachedLimit, true, ax);
  }
  assert.deepEqual(a.tyreCheck, { forces: 'not-checked', ratio: {} });
  // the first straight from 7.0 s: 0.55 of the load against the highest, in steps of 5
  const first = allPlaces(a).find(p => Math.abs(p.time - (7.0 - run.cols.t[run.from])) < 0.01);
  assert.ok(first, 'the first straight is a place');
  assert.deepEqual(first.forceOfHighestPct, { front: Math.round(100 * 0.55 / highest[0] / 5) * 5, rear: Math.round(100 * 0.55 / highest[1] / 5) * 5 });
  for (const p of allPlaces(a)) {
    assert.deepEqual(Object.keys(p), ['n', 'kind', 'x', 'y', 'distance', 'time', 'seconds', 'forceOfHighestPct', 'kmh', 'throttle', 'brake', 'pedals',
      'steering', 'sidewaysG', 'corner']);
    assert.ok(p.seconds >= 0.5);
    assert.ok(p.forceOfHighestPct.front <= 60 && p.forceOfHighestPct.rear <= 60, JSON.stringify(p));
  }
  // never the slide share, grip used or the limit on a wet road
  assert.doesNotMatch(JSON.stringify({ ...a, note: '', units: Object.keys(a.units) }), /slideShare|gripUsed|"limit"/);
  for (const k of ['forceOfHighestPct', 'highestForce', 'rule', 'tyreCheck']) plain(`The ${k}: ${a.units[k]}.`, k);
  // the note: the road, the rule with the highest, the other reasons, the check, what it was tested on
  plain(a.note, 'note');
  assert.ok(a.note.length <= NOTE_BY_FORCE_MOST && NOTE_BY_FORCE_MOST === 1500, `${a.note.length} characters`);
  assert.ok(a.note.startsWith('Worked out for a wet road and the TarmacWet tyres the player named; the game records neither. These are the places where both axles\' force over load was under 60 % of the '
    + `highest this run reached (front ${highest[0].toFixed(2)}, rear ${highest[1].toFixed(2)}). Whether the road had as much grip at that very place is not known. `
    + 'Unused grip is grip the tyres had left'), a.note);
  assert.match(a.note, /throttle, not grip\. The TarmacWet tyres could not be checked by the run's forces/);
  assert.ok(a.note.endsWith('Tested on one car and one stage, 2 runs.'), a.note);
  assert.doesNotMatch(a.note, /How near the tyres were to their limit slip/);
  assert.doesNotMatch(a.note, /places are missing|So few places/);
  // the same on snow with the FullSnow tyres, whose wheels are larger
  const snow = unusedGrip(roadRun('FullSnow'), { road: 'snow', tyre: 'FullSnow' });
  assert.equal(snow.known, true, snow.why);
  assert.match(snow.note, /^Worked out for a snowy road and the FullSnow tyres the player named; the game records neither\. These are the places/);
  assert.ok(snow.note.endsWith('Tested on one car and one stage, 3 runs.'), snow.note);
  // a dry road with the wet tyres: never tested there, so not known, before the wheels' size and the forces
  assert.equal(unusedGrip(run, { road: 'dry', tyre: 'TarmacWet' }).why, 'Grip used and unused grip on a dry road were tested with the '
    + 'TarmacSoft ("Tarmac Soft"), TarmacMedium ("Tarmac Medium"), TarmacHard ("Tarmac Hard"), GravelSoft ("Gravel Soft"), GravelMedium '
    + '("Gravel Medium") and GravelHard ("Gravel Hard") tyres only, so they are not known for TarmacWet ("Tarmac Wet").');
});

test('a wet road: an axle must have been at its limit for 3 s; an axle under it is named; under 2 s of places is said', () => {
  assert.equal(GATE_S, 3);
  // 2.99 s on both axles: not known, with the seconds (never read as 3.0)
  const under = unusedGrip(roadRun('TarmacWet', { until: { front: 11.59, rear: 11.59 } }), WET);
  assert.equal(under.known, false);
  plain(under.why, 'gate');
  assert.equal(under.why, 'Where the tyres had grip left is not known for this run: no axle was at its limit for 3 s (front 2.9 s, rear 2.9 s). '
    + 'The highest force it reached is then lower than the tyres could give, and a careful run measured against itself would look better used '
    + 'than it was. With a faster run of the same stage, on the same tyres and in the same weather, compare_runs with tyre.forceOverLoad shows '
    + 'where the other run had more force.');
  // 3.01 s on the rear, 1 s on the front: given, and the front is named
  const over = unusedGrip(roadRun('TarmacWet', { until: { front: 9.6, rear: 11.61 } }), WET);
  assert.equal(over.known, true, over.why);
  assert.equal(over.highestForce.rear.limitSeconds, 3);
  assert.equal(over.highestForce.rear.reachedLimit, true);
  assert.equal(over.highestForce.front.reachedLimit, false);
  assert.ok(over.note.includes(`The front axle was at its limit for only ${over.highestForce.front.limitSeconds.toFixed(1)} s, so its highest is lower `
    + 'than its tyres could give and places are missing from this list: in tests on careful runs about a sixth to a third of the time.'), over.note);
  assert.doesNotMatch(over.note, /The rear axle was at its limit/);
  // a place of 0.49 s is none, 0.5 s is one; under 2 s of places, the note says what so few mean
  const few = (to) => unusedGrip(roadRun('TarmacWet', { flat: true, placeTo: to, step: 0.01 }), WET);
  assert.equal(allPlaces(few(7.49)).length, 0, '0.49 s');
  const one = few(7.5);
  assert.equal(allPlaces(one).length, 1, '0.5 s');
  assert.ok(one.note.includes('So few places mean the run stayed close to its own highest force, not that it could not be faster.'), one.note);
  assert.doesNotMatch(unusedGrip(roadRun('TarmacWet'), WET).note, /So few places/);
  // the check by forces comes before the gate: forces that do not fit these tyres are refused
  const refused = unusedGrip(roadRun('TarmacWet', { slope: 30, until: { front: 9, rear: 9 } }), WET);
  assert.match(refused.why, /^The forces in this run do not fit the TarmacWet tyres/);
});

test('the measurement table: tyre.slideShare, axle.slideShare and axle.gripUsed need "road" and "tyre", and say so without them', () => {
  const run = limitRun();
  for (const id of ['tyre.slideShare', 'axle.slideShare', 'axle.gripUsed']) {
    const m = measurement(id);
    assert.deepEqual([...m.args], ['road', 'tyre'], id);
    throwsCode(() => valuesOf(run, m), 'not-known', `${id} without arguments`, ['"road"', '"tyre"']);
    throwsCode(() => valuesOf(run, m, { road: 'wet', tyre: TYRE }), 'not-known', `${id} on a wet road`, ['The slide share and grip used are not known '
      + 'for a wet road: the game does not send the road\'s surface or the weather, and the tyres\' limit slip there is not known. tyre.forceOverLoad, '
      + 'and unused_grip with the TarmacWet ("Tarmac Wet") tyres, answer on this road.']);
    throwsCode(() => valuesOf(run, m, { road: 'snow', tyre: 'FullSnow' }), 'not-known', `${id} on snow`, ['for a snowy road', 'unused_grip with the FullSnow ("Snow" in the game']);
    assert.deepEqual(listMeasurements({ search: id }).find(x => x.id === id).args, ['road', 'tyre'], `${id} listed with its arguments`);
  }
  const S = slideShares(run, TYRE);
  assert.deepEqual(valuesOf(run, measurement('tyre.slideShare'), DRY), S.wheel);
  assert.deepEqual(valuesOf(run, measurement('axle.slideShare'), DRY), S.axle);
  // measure takes the two arguments and hands them on; without them the values are missing with the sentence
  const range = { time: [7.2 - run.cols.t[run.from], 8.2 - run.cols.t[run.from]] };
  const asked = measure(run, { values: ['axle.gripUsed', 'axle.slideShare'], range, road: 'dry', tyre: TYRE });
  near(asked.rows[0]['axle.gripUsed_pct'].front.mean, 50, 0.01, 'grip used through measure');
  // the note names the road and the tyres given, and says that the game records neither
  const GIVEN = /dry road and the TarmacMedium tyres, as given: the game records neither/;
  assert.match(asked.note, GIVEN);
  const without = measure(run, { values: ['axle.gripUsed', 'motion.speed'] });
  assert.equal(without.missing[0].value, 'axle.gripUsed');
  assert.match(without.missing[0].why, /"road"/);
  assert.doesNotMatch(without.note ?? '', GIVEN);
  assert.doesNotMatch(measure(run, { values: ['motion.speed'], range, ...DRY }).note ?? '', GIVEN, 'no grip value asked for');
  throwsCode(() => measure(run, { values: ['motion.speed'], road: 'damp' }), 'bad-request', 'a road that is none', ['"road"']);
  // a filter on the slide share takes them too, and says so as well; so does a grouping and a series
  const filtered = measure(run, { values: ['motion.speed'], where: [{ value: 'axle.slideShare', axle: 'front', is: '>', to: 0.8 }], ...DRY });
  assert.ok(filtered.records > 0);
  assert.match(filtered.note, GIVEN);
  assert.match(series(run, { values: ['axle.slideShare'], range, points: 5, ...DRY }).note, GIVEN);
  // two grip values: each sentence of their notes once
  const sentences = asked.note.split(/(?<=\.) (?=[A-Z"])/);
  assert.equal(new Set(sentences).size, sentences.length, asked.note);
  assert.equal(asked.note.match(/as given: the game records neither/g).length, 1, asked.note);
});

test('on a dry road only the dry tarmac and gravel tyres were tested: any other is not known for unused grip and the grip values', () => {
  const run = limitRun();
  assert.deepEqual([...DRY_TYRES], ['TarmacSoft', 'TarmacMedium', 'TarmacHard', 'GravelSoft', 'GravelMedium', 'GravelHard']);
  for (const tyre of ['TarmacWet', 'TarmacWinter', 'TarmacSnow', 'FullSnow']) {
    const why = `Grip used and unused grip on a dry road were tested with the TarmacSoft ("Tarmac Soft"), TarmacMedium ("Tarmac Medium"), `
      + 'TarmacHard ("Tarmac Hard"), GravelSoft ("Gravel Soft"), GravelMedium ("Gravel Medium") and GravelHard ("Gravel Hard") tyres only, so '
      + `they are not known for ${tyreNamed(tyre)}.`;
    const a = unusedGrip(run, { road: 'dry', tyre });
    assert.equal(a.known, false, tyre);
    assert.equal(a.why, why);
    plain(a.why, tyre);
    for (const id of ['tyre.slideShare', 'axle.slideShare', 'axle.gripUsed']) {
      throwsCode(() => valuesOf(run, measurement(id), { road: 'dry', tyre }), 'not-known', `${id} with ${tyre}`, [why]);
    }
    const asked = measure(run, { values: ['axle.slideShare'], road: 'dry', tyre });
    assert.equal(asked.missing[0].why, why);
  }
  // the tested ones answer
  assert.equal(unusedGrip(run, DRY).known, true);
});

test('a tyre id the car does not have is a wrong question on every road, before the road\'s rule for its tyres', () => {
  const run = limitRun();
  for (const road of ['dry', 'wet', 'snow', 'unknown']) {
    throwsCode(() => unusedGrip(run, { road, tyre: 'Slicks' }), 'bad-request', `Slicks on ${road}`, ['"Slicks" is not a tyre of this car',
      'TarmacSoft ("Tarmac Soft")']);
  }
  throwsCode(() => valuesOf(run, measurement('axle.slideShare'), { road: 'wet', tyre: 'Slicks' }), 'bad-request', 'a grip value',
    ['"Slicks" is not a tyre of this car']);
  // "unknown" stays not known, asking
  assert.equal(unusedGrip(run, { road: 'wet', tyre: 'unknown' }).known, false);
});

test('compare_runs with a grip value says that the road and the tyres given count for both runs', () => {
  const run = limitRun(), other = limitRun();
  const BOTH = 'The road and the tyres given count for both runs: if the two had different ones, leave the grip values out here and ask '
    + 'measure or series of each run.';
  const withGrip = compareRuns(run, other, { values: ['axle.slideShare'], points: 5, ...DRY });
  assert.ok(withGrip.note.includes(BOTH), withGrip.note);
  assert.equal(withGrip.note.split(BOTH).length, 2, 'once');
  assert.ok(!compareRuns(run, other, { values: ['motion.speed'], points: 5, ...DRY }).note.includes(BOTH), 'no grip value');
  assert.ok(!compareRuns(run, other, { points: 5 }).note.includes(BOTH), 'no value');
});

test('which axle reaches its limit first and the measured grip curve are absent with a true reason; tyre.load says how to see its steadiness', () => {
  const first = measurement('axle.firstAtLimit');
  assert.equal(first.absent, 'not worked out');
  assert.match(first.text, /not worked out as a value of its own/);
  assert.match(first.text, /axle\.slideShare/);
  const curve = measurement('tyre.gripCurve');
  assert.equal(curve.absent, 'could not be checked');
  assert.match(curve.text, /only the force at the limit is checked/);
  assert.match(measurement('tyre.load').text, /Its spread in measure shows how steadily the tyre is pressed to the road\./);
  const run = open(madeRun());
  const a = measure(run, { values: ['tyre.load'], stats: ['mean', 'spread'] });
  assert.ok(Number.isFinite(a.rows[0]['tyre.load_N'].fl.spread), JSON.stringify(a.rows[0]));
});

test('a run recorded every 0.06 s lies in holes: its limit, grip, measures and events are not known, never "never reached its limit"', () => {
  const made = madeRun({ step: 0.06 }), run = open(made);
  assert.equal(GAP_S, 0.05, 'the analysis\' one hole');
  const why = holesWhy(run);
  assert.match(why, /^Most of this run's time \(100 %\) lies in holes in the recording \(steps of more than 0\.05 s from one record to the next\), so it is not known\.$/);
  const u = unusedGrip(run, { road: 'dry', tyre: 'TarmacSoft' });
  assert.equal(u.known, false);
  assert.equal(u.why, why);
  assert.doesNotMatch(JSON.stringify(u), /never reached/);
  assert.throws(() => measure(run, { values: ['motion.speed'] }), e => e instanceof AnalysisError && e.code === 'not-known' && e.message === why);
  assert.throws(() => series(run, { values: ['motion.speed'], points: 5 }), e => e instanceof AnalysisError && e.code === 'not-known' && e.message === why);
  const other = open(madeRun());
  assert.throws(() => compareRuns(run, other, { points: 5 }), e => e.code === 'not-known' && e.message === `The first run: ${why}`);
  assert.throws(() => compareRuns(other, run, { points: 5 }), e => e.code === 'not-known' && e.message === `The second run: ${why}`);
  const ev = events(run);
  assert.equal(ev.events.length, 0);
  assert.deepEqual(ev.missing.map(x => x.kind), [...EVENT_KINDS]);
  assert.ok(ev.missing.every(x => x.why === why));
  // a run recorded as the game does has no such answer
  assert.equal(holesWhy(other), null);
});

test('compare_runs gives the notes about the arguments for the second run too, each sentence beginning "The second run: "', () => {
  // the second run checked by its forces: its note has two sentences
  const a = open(madeRun()), b = slopeRun({ front: 15, rear: 15 });
  const ask = { values: ['axle.slideShare'], points: 5, ...DRY };
  const own = measure(b, { values: ['axle.slideShare'], ...DRY }).note;
  const c = compareRuns(a, b, ask);
  const first = measure(a, { values: ['axle.slideShare'], ...DRY }).note.split('. ')[0];
  assert.ok(c.note.includes(first), c.note);
  const sentences = own.split(/(?<=\.) (?=[A-Z0-9"])/);
  assert.ok(sentences.length >= 2, own);
  assert.ok(c.note.includes(sentences.map(s => `The second run: ${s}`).join(' ')), `${c.note}\n${own}`);
});

test('unused_grip: the units say what limit.seconds counts: each tyre over 1200 N, the car over 30 km/h, the two tyres halved', () => {
  const u = unusedGrip(open(madeRun()), { road: 'dry', tyre: TYRE });
  assert.match(u.units.limit, /each of its two tyres spent with a slide share over 0\.8 and under 1\.5, with over 1200 N on that tyre, while the car went over 30 km\/h/);
  assert.match(u.units.limit, /the two tyres' times added and halved, so it differs from a share of time measure gives/);
});
