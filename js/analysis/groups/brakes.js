// The brakes: the discs' temperature and the front brake bias as the game recorded them, the setup's bias, and,
// worked out from the recorded tyre forces, the front tyres' share of the force holding the car back; and each wheel's
// lock-ups as the run's lock-up events find them. Pure.
//
// How each was confirmed or checked on the 26 recorded runs (research/game-assumptions.md):
// - brakeTemp: kelvin. At each run's first record every disc is at the recorded air temperature (to 0.1 K) on 25 runs,
//   and above it on the other (309 to 325 K against 296 K); every run's discs warm
//   while braking (brake 0.3 or more: 11 to 41 K a second on the mean) and cool otherwise (brake under 0.05: -0.8 to -4.0
//   K a second).
// - brakeBias: the setup's Front Bias (Brakes.BrakesMain.FrontBias) as a share at the stage's start; the player can move
//   it during a stage with keys the game lets them assign; 0.5 on a car without the setting (game-assumptions.md).
// - fx: newtons, negative holding the car back (groups/tyres.js).
// A value that is only arithmetic on values the game recorded, each with a confirmed sign and unit, is given when its text
// says that arithmetic and claims nothing more. Its check is a hand-worked test.
// - brakes.frontShare: the front tyres' fx over the four tyres' summed fx, while the brake pedal is at BRAKE_ON or more
//   and the four hold the car back by SHARE_LEAST_N or more; over 100 or under 0 where one axle's tyres push forwards (2,631
//   of 118,069 such records on the 26 runs, 2 %). Known not to follow from it: it is not the brake bias.
//   Braking with 0.3 or more above 30 km/h, every wheel loaded and none locking (slip ratio -0.05 to 0), its median per run
//   is 0.02 to 0.31 over the recorded bias on the 18 runs with 300 such records or more (the front-driven cars most), and
//   that also with the clutch open (no engine braking): on these cars the brake's own split is not the bias setting alone.
//   (Check D3 in tools/check_analysis.mjs measured the same with torque, the force times the radius: 0.02 to 0.31 over on 17.)
// - brakes.wheelLocked: the lock-up events' own pieces of each wheel (events.js lockUpPieces), not a second rule.
// The brakes' own torque is not given: the game does not send it. The grip used and unused while braking are the grip
// values' (grip.js).
import { AnalysisError } from '../errors.js';
import { recorded } from './recorded.js';
import { BRAKE_ON, lockUpPieces } from '../events.js';

export const SHARE_LEAST_N = 500; // brakes.frontShare: no value while the four tyres hold the car back by less (N)
const KELVIN = 273.15;

function frontShare(run) {
  const { n, fx, brake } = run.cols, out = new Float32Array(n).fill(Number.NaN);
  for (let i = 0; i < n; i++) {
    if (!(brake[i] >= BRAKE_ON)) continue;
    const front = fx[i * 4] + fx[i * 4 + 1], all = front + fx[i * 4 + 2] + fx[i * 4 + 3];
    if (all <= -SHARE_LEAST_N) out[i] = 100 * front / all;
  }
  return out;
}

function setupBias(run) {
  const bias = run.given.frontBias;
  if (typeof bias !== 'number') {
    throw new AnalysisError('not-known', `The ${run.slug} has no front brake bias setting, so the setup's bias is not known; the game sends 0.5 for it (brakes.bias).`);
  }
  return new Float32Array(run.cols.n).fill(100 * bias);
}

function wheelLocked(run) {
  const out = new Float32Array(run.cols.n * 4);
  lockUpPieces(run).forEach((pieces, w) => { for (const p of pieces) for (let i = p.a; i < p.b; i++) out[i * 4 + w] = 100; });
  return out;
}

export const MEASUREMENTS = [
  { group: 'brakes', source: 'game', per: 'wheel', needs: [], id: 'brakes.discTemperature', unit: '°C', sign: '',
    text: 'The brake disc\'s temperature in °C, as the game sends it; it is the air\'s temperature when the discs start cold.',
    get: recorded({ column: 'brakeTemp', label: 'brake discs\' temperature', add: -KELVIN }) },
  { group: 'brakes', source: 'game', per: 'car', needs: [], id: 'brakes.bias', unit: '%', sign: '',
    text: 'The front brake bias in percent, as the game sends it at each moment: the setup\'s Front Bias, which the player can move during a stage with keys the game lets them assign; 50 on a car without that setting.',
    get: recorded({ column: 'brakeBias', label: 'brake bias', scale: 100 }) },
  { group: 'brakes', source: 'calculated', per: 'car', needs: ['model'], id: 'brakes.setupBias', unit: '%', sign: '',
    text: 'The front brake bias of the setup the run is worked out with, in percent (its Front Bias setting), the same in every record.',
    get: setupBias },
  { group: 'brakes', source: 'calculated', per: 'car', needs: ['tyres'], id: 'brakes.frontShare', unit: '%', sign: '',
    text: 'The front tyres\' share of the force the four tyres hold the car back with, in percent, from the game\'s tyre forces, while the brake pedal is pressed 5 % or more and the four hold it back by 500 N or more; it is over 100 or under 0 when one axle\'s tyres push forwards (2 % of such records on the recorded runs). Engine braking and a locked wheel are in it too, and it is not the brake bias: braking hard without locking, its median is 2 to 31 points over brakes.bias on the 18 recorded runs with enough such braking.',
    get: frontShare },
  { group: 'brakes', source: 'calculated', per: 'wheel', needs: ['tyres'], id: 'brakes.wheelLocked', unit: '%', sign: '', decimals: 1,
    text: 'Whether the wheel is locked: 100 during each of its lock-ups as the run\'s lock-up events find them (the brake pressed and the slip ratio at -90 % or less for 0.05 s or longer), else 0. Its mean over a part of the run is the share of that time.',
    get: wheelLocked },
];
