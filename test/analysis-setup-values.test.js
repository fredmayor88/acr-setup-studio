// The setup tool's values (js/analysis/setupInfo.js): every legal value of every setting, for every car and every default
// setup, so an AI program can suggest a change the game takes from the answer alone: a range with its step, every option
// (no cut), the options' names on the game's setup screen, and for a setting whose options depend on another (calipers on
// discs, pads on calipers) the options per option of that setting. Checked against the Setups page's own model (model.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupInfo } from '../js/analysis/setupInfo.js';
import { TOOLS, answer } from '../js/analysis/tools.js';
import { MOST_CHARACTERS } from '../js/analysis/query.js';
import { carOf } from '../js/analysis/run.js';
import { allCarData } from '../testlib/analysisRun.js';
import { paramsForSurface, startCompound } from '../js/setups/runsetup.js';
import { allOptions, isNumeric, options, problems } from '../js/setups/model.js';

const cars = allCarData();
const setupOf = (slug, s) => ({ name: s.name, surface: s.surface, values: s.values, compound: startCompound(cars[slug].data, s.surface) });
/** Whether the page's own check takes `id` with these values (what legal: false is worked out from). */
const takes = (params, values, id) => !problems(params, values).some(x => x.id === id);
const host = { runs: () => [], runBytes: () => null, cars: () => Object.keys(cars), carData: s => cars[s] ?? null, saveBytes: () => null, log: () => {} };

test('every car, every default setup: each setting gives its range and step, or every option legal with the other values', () => {
  let longest = 0;
  for (const [slug, entry] of Object.entries(cars)) {
    const car = carOf(slug, entry);
    for (const s of entry.data.setups) {
      const what = `${slug} ${s.name}`, a = setupInfo({ car, setup: setupOf(slug, s) });
      const params = paramsForSurface(entry.data.params, s.surface), byId = new Map(params.map(p => [p.id, p]));
      assert.deepEqual(a.values.map(v => v.id), params.map(p => p.id), what);
      for (const v of a.values) {
        const p = byId.get(v.id), at = `${what} ${v.id}`;
        assert.equal(v.moreOptions, undefined, at);
        if (isNumeric(p)) {
          assert.deepEqual([v.min, v.max, v.step], [p.min, p.max, p.step], at);
          // the ends and every step between them are legal
          for (const x of [p.min, p.max, Number((p.min + p.step * Math.floor((p.max - p.min) / p.step / 2)).toFixed(6))]) {
            assert.ok(takes(params, { ...s.values, [p.id]: x }, p.id), `${at} = ${x}`);
          }
          continue;
        }
        const legal = options(p, s.values);
        assert.deepEqual(v.options, legal.map(o => o.id), at);
        longest = Math.max(longest, v.options.length);
        for (const id of v.options) assert.ok(takes(params, { ...s.values, [p.id]: id }, p.id), `${at} = ${id}`);
        // the names on the game's setup screen: only when one differs from its id
        const named = new Map(allOptions(p).map(o => [o.id, o.label]));
        const differs = [...named].some(([id, label]) => id !== label);
        if (!p.dependsOn) {
          assert.equal(v.dependsOn, undefined, at);
          assert.equal(v.optionsBy, undefined, at);
          if (legal.some(o => o.label !== o.id)) assert.deepEqual(v.optionLabels, legal.map(o => o.label), at);
          else assert.equal(v.optionLabels, undefined, at);
          continue;
        }
        // depends on another setting: the options for every option of that setting, each legal when it has that value
        const dep = byId.get(p.dependsOn);
        assert.equal(v.dependsOn, p.dependsOn, at);
        assert.deepEqual(Object.keys(v.optionsBy).sort(), allOptions(dep).map(o => o.id).sort(), at);
        for (const [other, ids] of Object.entries(v.optionsBy)) {
          const with_ = { ...s.values, [p.dependsOn]: other };
          assert.deepEqual(ids, options(p, with_).map(o => o.id), `${at} with ${other}`);
          assert.ok(ids.length, `${at} with ${other}: some option`);
          for (const id of ids) assert.ok(takes(params, { ...with_, [p.id]: id }, p.id), `${at} = ${id} with ${other}`);
        }
        assert.deepEqual(v.optionsBy[s.values[p.dependsOn]], v.options, `${at}: options are those of the value it has`);
        if (!differs) { assert.equal(v.optionLabels, undefined, at); continue; }
        // a name for every id in options and optionsBy's lists, each once; the keys are named in the other setting's entry
        const ids = new Set([...v.options, ...Object.values(v.optionsBy).flat()]);
        assert.deepEqual(Object.keys(v.optionLabels).sort(), [...ids].sort(), at);
        for (const id of ids) assert.equal(v.optionLabels[id], named.get(id), `${at} ${id}`);
        // the keys are named in the other setting's entry: its list of names (a disc), or its object of names (a caliper)
        const d = a.values.find(x => x.id === p.dependsOn);
        if (d.optionLabels) for (const k of Object.keys(v.optionsBy)) assert.ok(d.dependsOn ? k in d.optionLabels : d.options.includes(k), `${at} key ${k}`);
      }
    }
  }
  assert.equal(longest, 50, 'the longest list: the Delta Integrale\'s centre differential, in full');
});

test('a change taken from the lists is never legal: false, a disc with a caliper and pads from optionsBy included', () => {
  for (const [slug, entry] of Object.entries(cars)) {
    const car = carOf(slug, entry), s = entry.data.setups[0], setup = setupOf(slug, s);
    const a = setupInfo({ car, setup });
    // one end of every list (and range), then the other: a disc, the caliper optionsBy gives for it, the pads for that caliper
    for (const end of [0, -1]) {
      const changes = {};
      for (const v of a.values) {
        if (v.min !== undefined) changes[v.id] = end ? v.max : v.min;
        else if (v.optionsBy) changes[v.id] = v.optionsBy[changes[v.dependsOn] ?? s.values[v.dependsOn]].at(end);
        else changes[v.id] = v.options.at(end);
      }
      const c = setupInfo({ car, setup, changes });
      const wrong = c.changed.values.filter(x => x.legal === false);
      assert.deepEqual(wrong, [], `${slug} ${end ? 'last' : 'first'}: ${JSON.stringify(wrong)}`);
    }
  }
});

test('changes and against: the settings listed give the same fields; a refusal lists every option', () => {
  const slug = 'lancia-stratos', entry = cars[slug], car = carOf(slug, entry), s = entry.data.setups[0];
  const discs = entry.data.params.find(p => p.id === 'Brakes.Front.Disc').options.map(o => o.id);
  const other = discs.find(d => d !== s.values['Brakes.Front.Disc']);
  const a = setupInfo({ car, setup: setupOf(slug, s), changes: { 'Brakes.Front.Disc': other } });
  const caliper = a.values.find(v => v.id === 'Brakes.Front.Caliper');
  assert.ok(caliper, 'the caliper changed with the disc');
  assert.equal(caliper.dependsOn, 'Brakes.Front.Disc');
  assert.deepEqual(Object.keys(caliper.optionsBy).sort(), [...discs].sort());
  assert.ok(caliper.optionLabels && typeof caliper.optionLabels === 'object' && !Array.isArray(caliper.optionLabels));
  const g = setupInfo({ car, setup: setupOf(slug, s), against: setupOf(slug, entry.data.setups[1]) });
  for (const v of g.values.filter(x => x.options)) assert.equal(v.moreOptions, undefined, v.id);
  // the refusal of an option the setting does not take names all of them, the 50 of the Delta Integrale's centre differential
  const integrale = 'lancia-delta-integrale-evoluzione-1992', d = cars[integrale].data;
  const centre = d.params.find(p => p.id === 'Differentials.Centre.CentreDifferentialRatio');
  assert.equal(centre.options.length, 50);
  assert.throws(() => setupInfo({ car: carOf(integrale, cars[integrale]), setup: setupOf(integrale, d.setups[0]), changes: { [centre.id]: 'none' } }),
    e => { for (const o of centre.options) assert.ok(e.message.includes(`"${o.id}"`), o.id); return !/more\b/.test(e.message); });
});

test('the units say what the new fields hold; the tool says its answer holds every legal value', () => {
  const slug = 'lancia-stratos', a = setupInfo({ car: carOf(slug, cars[slug]), setup: setupOf(slug, cars[slug].data.setups[0]) });
  for (const k of ['optionLabels', 'dependsOn', 'optionsBy']) assert.ok(a.units.values.includes(k), k);
  assert.match(TOOLS.find(t => t.name === 'setup').description, /every legal value: the range and step, or every option, the game takes on the setup's surface/);
});

test('every car\'s every default setup fits in one answer', () => {
  for (const [slug, entry] of Object.entries(cars)) {
    for (const s of entry.data.setups) {
      const text = answer('setup', JSON.stringify({ car: slug, setup: s.name }), host);
      assert.ok(text.length <= MOST_CHARACTERS, `${slug} ${s.name}: ${text.length}`);
      assert.equal(JSON.parse(text).error, undefined, `${slug} ${s.name}: ${text.slice(0, 300)}`);
    }
  }
});
