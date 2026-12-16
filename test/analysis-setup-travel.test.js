// The setup tool's alongTravel ends inside the page's free travel, on every car once. In a file of its own,
// as it takes several seconds and no other test needs to wait for it (node --test runs the files side by side).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer } from '../js/analysis/tools.js';
import { allCarData } from '../testlib/analysisRun.js';

const cars = allCarData();
/** A host without runs or a save file: the setup tool by car and setup name. */
const hostOf = () => ({ runs: () => [], runBytes: () => null, cars: () => Object.keys(cars), carData: slug => cars[slug] ?? null,
  saveBytes: () => null, log: () => {} });
const ask = (host, tool, args) => JSON.parse(answer(tool, JSON.stringify(args), host));

test('alongTravel ends inside the page\'s free travel, on every car once', () => {
  // every car once, the surfaces in turn (each one on some car), and the Mini's Tarmac setup: the one whose bump stop touches at
  // rest. Fewer than every default setup, as working out the travel takes about 0.15 s per axle
  const surfaces = new Set();
  let n = 0, touching = 0;
  Object.keys(cars).forEach((slug, i) => {
    const setups = cars[slug].data.setups;
    const d = slug === 'mini-cooper-s-1964' ? setups.find(x => x.surface === 'Tarmac') : setups[i % setups.length];
    surfaces.add(d.surface);
    const a = ask(hostOf(), 'setup', { car: slug, setup: d.name, alongTravel: true });
    for (const w of ['front', 'rear']) {
      const f = a.alongTravel[w], r = a.atRest[w], what = `${slug} ${d.name} ${w}`;
      assert.ok(f.fromRest_mm.length > 0, what);
      // past the page's free travel (rounded to the mm) no column; where a stop touches at rest, none on its side of rest
      const droop = r.droopStopToppedOut ? 0 : r.droopStopFree_mm + 0.5, bump = r.bumpStopTouching ? 0 : r.bumpStopFree_mm + 0.5;
      if (!Number.isNaN(droop)) assert.ok(f.fromRest_mm.every(x => -x < droop), `${what}: droop ${droop}: ${f.fromRest_mm}`);
      if (!Number.isNaN(bump)) assert.ok(f.fromRest_mm.every(x => x < bump), `${what}: bump ${bump}: ${f.fromRest_mm}`);
      for (const side of ['droopSide', 'bumpSide']) assert.match(f.endsAt[side], /from rest|at rest/, `${what}: ${f.endsAt[side]}`);
      if (r.bumpStopTouching) touching++;
      n++;
    }
  });
  assert.equal(n, 2 * Object.keys(cars).length);
  assert.deepEqual([...surfaces].sort(), ['Gravel', 'Snow', 'Tarmac']);
  assert.ok(touching > 0, 'a bump stop that touches at rest');
});
