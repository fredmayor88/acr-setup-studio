// Where in the stage each record is: the seconds and metres from the stage's start (along.js timeOf and distanceOf),
// so that a filter or a grouping can use them like any other value. Pure.
import { distanceOf, timeOf } from '../along.js';

const calc = { group: 'stage', source: 'calculated', per: 'car', needs: [], sign: 'negative before the stage\'s start' };

export const MEASUREMENTS = [
  { ...calc, id: 'stage.time', unit: 's',
    text: 'The seconds from the stage\'s start (from the run\'s first record when the run has no stage clock), negative before it.',
    get: run => Float32Array.from(timeOf(run)) },
  { ...calc, id: 'stage.distance', unit: 'm', decimals: 1,
    text: 'The metres driven from the stage\'s start (from the run\'s first record when the run has no stage clock), negative before it: '
      + 'the speed over the time, the length the page shows.',
    get: run => Float32Array.from(distanceOf(run)) },
];
