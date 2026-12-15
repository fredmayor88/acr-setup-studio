// The checks of testlib/setupsAllCars.js carTests on the car this file is named after: one file per car, so that
// node --test runs the cars side by side. test/setupsAllCars.test.js fails while a car has no file here.
import { carTests } from '../../testlib/setupsAllCars.js';

carTests(import.meta.url);
