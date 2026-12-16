// The driver's inputs as the game recorded them: pedals, steering and gear. The values worked out from them (pedal
// speed, overlap, coasting, corrections, shifts) come with Task 8. Pure.
//
// How each sign and unit was confirmed on the recorded runs (Task 6 report; research/game-assumptions.md):
// - gas, brake: 0 to 1 on every run (0 released, 1 pressed fully).
// - clutch: 1 while driving in gear and 0 at the lowest point of every gear change (all 26 runs): 1 is engaged.
// - steerAngle: positive to the right (game-assumptions.md: r = -0.999 against the wheels' own direction); its scale is
//   the game's own: 21 to 35 degrees at the front wheels per unit, by car; it reached -1 and never passed it.
// - gear: 0 reverse, 1 neutral, 2 first (game-assumptions.md, gearText).
import { recorded } from './recorded.js';

const game = { group: 'driver', source: 'game', per: 'car', needs: [] };

export const MEASUREMENTS = [
  { ...game, id: 'driver.throttle', unit: '%', sign: '0 released, 100 pressed fully',
    text: 'The throttle pedal in percent, 0 released and 100 pressed fully.',
    get: recorded({ column: 'gas', label: 'throttle', scale: 100 }) },
  { ...game, id: 'driver.brake', unit: '%', sign: '0 released, 100 pressed fully',
    text: 'The brake pedal in percent, 0 released and 100 pressed fully.',
    get: recorded({ column: 'brake', label: 'brake', scale: 100 }) },
  { ...game, id: 'driver.clutch', unit: '%', sign: '100 engaged, 0 open',
    text: 'The clutch as the game sends it, in percent: 100 engaged, 0 open. In the recorded runs it is 100 while driving in gear and falls to 0 in every gear change.',
    get: recorded({ column: 'clutch', label: 'clutch', scale: 100 }) },
  { ...game, id: 'driver.steering', unit: '%', sign: 'positive to the right', decimals: 1,
    text: 'The steering as the game sends it, in percent of the game\'s own scale, positive to the right and negative to the left. 100 % turns the front wheels by about 21 to 35 degrees, depending on the car.',
    get: recorded({ column: 'steerAngle', label: 'steering', scale: 100 }) },
  { ...game, id: 'driver.gear', unit: '', sign: '-1 reverse, 0 neutral, 1 first gear', decimals: 2,
    text: 'The gear as the dashboard shows it: 1 is first gear, 0 neutral and -1 reverse.',
    get: recorded({ column: 'gear', label: 'gear', add: -1 }) },
];
