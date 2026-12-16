// Where in the stage each record is: the stage time and the metres from the stage's start (along.js timeOf and
// distanceOf), so that a filter or a grouping can use them like any other value. Pure.
import { distanceOf, timeOf } from '../along.js';

const calc = { group: 'stage', source: 'calculated', per: 'car', needs: [], sign: '' };

export const MEASUREMENTS = [
  { ...calc, id: 'stage.time', unit: 's',
    text: 'The seconds from the stage\'s start on the game\'s stage clock, the stage time the player sees (by the recorded time from the '
      + 'run\'s first record when the run has no stage clock or does not hold the start).',
    get: run => Float32Array.from(timeOf(run)) },
  { ...calc, id: 'stage.distance', unit: 'm', decimals: 1,
    text: 'The metres driven from the stage\'s start (from the run\'s first record when the run has no stage clock or does not hold the '
      + 'start): the speed over the time, the length the page shows.',
    get: run => Float32Array.from(distanceOf(run)) },
];
