// The work of the tool save_setup: a setup of a car (one of its setups by name, with some values changed) checked and
// built into the game's save file of setups as the Setups page's save builds it (savefile.js saveWithSetup, which page.js
// withSetup calls too), so the game gets the same bytes from either. Pure: no browser and no Node. It reads and writes
// nothing itself: tools.js reads the file through the host, hands its bytes over, and writes what saveBuilt gives with
// host.writeSave (the app writes them, never while the game runs, with a backup first, and only over the file they were
// built from).
//
// saveRequest(car, own, args) -> request: what to save, from the arguments alone (no file): the name, the stage, the
//   surface, the values (`from` with `changes`, taken as the setup tool takes them: setupInfo.js setupWithChanges), every
//   value checked on the surface as the page checks it before a save. A caliper or pads not sent that no longer fit a
//   disc or caliper sent are refused, not changed (the setup tool changes them): the caller sends them itself. So is a
//   value of an own `from` that the page's reading repairs (runsetup.js saveSetupValues), unless it is sent. A
//   setting of an own `from` whose two wheels differ is saved with one value, as the page saves it, and named
//   (wheelsDiffered). Throws AnalysisError.
// saveBuilt(car, bytes, request, now) -> { next, replaced, place, of, notFromTheSetup }: the file `bytes` with the setup
//   added, last in the car's list, or in place of the setup of its name with replace (the one savefile.js sameNamed
//   takes, as the page does); notFromTheSetup: the settings no setting of the page writes (the engine map, ...) whose saved
//   value, taken as the page takes it (from the setup the save starts from, else the car's default), differs from
//   `from`'s, or that
//   `from` has no value for (inFrom null): no value comes from another setup unnamed. Throws
//   AnalysisError: no-save, name-taken.
// savedAnswer(car, request, built, backup, from) -> the answer once the app wrote it.
// SAVE_TEXT: the sentence of each refusal of the file or the write.

import { AnalysisError } from './errors.js';
import { namedSetup } from './run.js';
import { legalText, notLegalOn, setupWithChanges } from './setupInfo.js';
import { paramsForSurface } from '../setups/runsetup.js';
import { options } from '../setups/model.js';
import { UNEDITED, dateToTicks, fromSave, listSetups, parseSave, sameNamed, saveWithSetup, setupSurface, valuesFromSave }
  from '../setups/savefile.js';
import { list, quote } from './format.js';

// the longest name: the game's own name box takes 15 characters (page.js SAVE_NAME_MAX). A longer one is refused, never
// cut: a name the player was told must be the name in the game
export const SAVE_NAME_MAX = 15;

export const SAVE_TEXT = Object.freeze({
  'no-save': 'Nothing was saved: the game has no save file of setups yet. Save one setup in the game first.',
  unreadable: 'Nothing was saved: the game\'s save file of setups could not be read. Save one setup in the game first.',
  'cannot-save': 'This version of the companion app cannot save setups into the game, so nothing was saved.',
  'game-running': 'Nothing was saved: the game is running, and the companion app writes the save file only while the game is closed. '
    + 'Close the game, then save again; this tool cannot close it.',
  changed: 'Nothing was saved: something else wrote the game\'s save file during the save, twice. Save again.',
  'not-a-setups-save': 'Nothing was saved: the companion app did not accept the new file as a save file of setups.',
  'call-ended': 'Nothing was saved: the call ended before the save file was written. Call save_setup again to save the setup.',
  'save-failed': 'The companion app could not finish the save, so it is not known whether the setup was saved. The tool setup with the car '
    + 'alone lists the player\'s own setups as the save file holds them now.',
});

const bad = text => new AnalysisError('bad-request', text);
const textOf = x => (typeof x === 'string' ? x : x.s);

/** The date and time a save file holds for a setup (the game's clock as it wrote it): 'YYYY-MM-DD HH:MM'. */
export const savedAt = d => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;

/** A stage of the car as a run's track names it ("Wales Hafren South"), its id when the car's data lacks it. */
function stageText(car, id) {
  const st = car.stages.find(s => s.id === id);
  return st ? `${st.location} ${st.name}` : id;
}

/** Every surface a setup can be saved for: the stages' own, in the order they first appear (page.js allSurfaces). */
const surfacesOf = car => [...new Set(car.stages.flatMap(st => st.surfaces))];

/** What to save, checked without the file (see the top of this file). `own`: savefile.js carSetups' entries of the car. */
export function saveRequest(car, own, args) {
  const name = args.name.trim();
  if (!name) throw bad('"name" is empty once the spaces at its ends are left out: send the name the game is to list the setup under.');
  if (name.length > SAVE_NAME_MAX) {
    throw bad(`"name" is the name the game lists the setup under: 1 to ${SAVE_NAME_MAX} characters once the spaces at its ends are `
      + `left out, as the game's own name box takes, and this one has ${name.length}. A longer name is refused, never cut.`);
  }
  // a control, format, line or paragraph separator character (a line break, U+200B, U+2028, U+FEFF, ...), or half of a
  // surrogate pair: what the player reads in the game's list must be the whole name, and the file's text must be whole
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name)) {
    throw bad('"name" holds a line break, a control character, an invisible formatting character (such as a zero-width space) or half of a '
      + 'two-part character (a lone surrogate); such a name is refused.');
  }
  const stage = car.stages.find(s => s.id === args.stage);
  if (!stage) {
    const all = list(car.stages.map(s => `${quote(s.id)} (${s.location} ${s.name})`));
    throw bad(`The ${car.slug} has no stage "${args.stage}". Its stages are ${all}; the tool setup with the car alone lists them with their `
      + 'surfaces.');
  }
  const surfaces = surfacesOf(car);
  if (!surfaces.includes(args.surface)) throw bad(`"surface" is one of ${list(surfaces.map(quote), 'or')}, not ${quote(args.surface)}.`);
  const from = namedSetup(car, own, args.from, args.fromOwn === true);
  // fromOwn names the player's own: never the default of that name in its place, which namedSetup falls back on
  if (args.fromOwn === true && from.from !== 'own') {
    throw new AnalysisError('unknown-setup', `The player has no own setup named "${args.from}" for the ${car.slug}: "fromOwn" true takes only `
      + 'the player\'s own. Without it, the default setup of that name is taken.');
  }
  const sent = id => !!args.changes && Object.hasOwn(args.changes, id);
  const { values, changed, also } = setupWithChanges(car, from, args.changes);
  // an own setup as the file holds it: one value per axle (its left wheel's, as the page reads it) before the page's reading
  // repairs it, and per wheel
  const entry = from.from === 'own' ? own.find(s => s.name === from.name && s.time.getTime() === from.time.getTime()) : null;
  const raw = entry ? valuesFromSave(car.data.params, entry.raw) : null;
  // what the page's reading repaired (saveSetupValues: a part that does not fit its own part, an option the car does not
  // have, a setting the setup lacks): refused unless sent, so no value is saved that the caller did not name
  const repaired = raw ? car.data.params.filter(p => !sameValue(raw[p.id], from.values[p.id])).map(p => p.id) : [];
  const params = paramsForSurface(car.data.params, args.surface), byId = new Map(params.map(p => [p.id, p]));
  const unsent = repaired.filter(id => !sent(id));
  const repairs = unsent.length && `The setup in "from" holds ${unsent.length === 1 ? 'a value' : `${unsent.length} values`} that the `
    + 'Setups page repairs when it reads the setup (a part that does not fit the part it goes on, an option the car does not have, or a '
    + `setting the setup lacks), and this tool saves no value that was not named: ${unsent.map(id => `${id} = ${raw[id] === undefined
      ? 'null (the setup lacks it; ' : `${JSON.stringify(raw[id])} (`}it takes ${legalText(byId.get(id), values)})`).join('; ')}. Send `
    + `${unsent.length === 1 ? 'it' : 'each'} in "changes" to save ${unsent.length === 1 ? 'it' : 'them'}.`;
  // a part not sent that no longer fits a part sent: refused, the same way
  const parts = also.length && partsText(car, values, also, sent);
  // the page's check before a save: every value legal with the settings of the surface it is saved for
  const wrong = notLegalOn(car, args.surface, values);
  if (repairs || parts || wrong.length) {
    const one = w => `${w.id} = ${JSON.stringify(w.value)} (${w.problem}; it takes ${w.legal})`;
    const legal = wrong.length && `${wrong.length === 1 ? 'One value is' : `${wrong.length} values are`} not legal on ${args.surface}: `
      + `${wrong.map(one).join('; ')}.`;
    throw new AnalysisError('not-legal', `Nothing was saved. ${[repairs, parts, legal].filter(Boolean).join(' ')} The tool setup gives `
      + 'every setting\'s legal values on a surface.');
  }
  // a repaired value sent: in changed, from the value the file holds (null where the setup lacks it)
  const order = new Map(car.data.params.map((p, i) => [p.id, i]));
  const all = changed.filter(c => !repaired.includes(c.id))
    .concat(repaired.map(id => ({ id, from: raw[id] ?? null, to: values[id] })).filter(c => c.from === null || !sameValue(c.from, c.to)))
    .sort((a, b) => order.get(a.id) - order.get(b.id));
  // per wheel: the page (and so this save) keeps one value per axle, the left wheel's
  const wheelsDiffered = [];
  for (const p of entry ? car.data.params : []) {
    if (p.corners.length !== 2) continue;
    const [left, right] = p.corners.map(k => fromSave(p, entry.raw[k]));
    if (left === undefined || right === undefined || same(left, right)) continue;
    wheelsDiffered.push({ id: p.id, left, right, saved: values[p.id] });
  }
  // the values `from` has for the settings no setting of the page writes: a default's (the ones every car has, then its
  // own), an own setup's as the file holds them
  const d = from.from === 'default' ? car.data.setups.find(x => x.name === from.name) : null;
  const fromRaw = entry ? entry.raw : { ...UNEDITED, ...d?.unedited };
  return { name, stage, surface: args.surface, from, values, changed: all, replace: args.replace === true, wheelsDiffered, fromRaw };
}

// past this many characters the parts refusal names the pads only as depending on the caliper chosen (the tool setup's
// optionsBy gives them), so the answer stays short
const PARTS_MOST = 4000;

/** The refusal's sentences on parts not sent that no longer fit a part sent (`also`: setupWithChanges' list): for each
 *  part sent, the part not sent that no longer fits it and the options that do, each with the parts that go on it. */
function partsText(car, values, also, sent) {
  const byId = new Map(car.data.params.map(p => [p.id, p]));
  const onIt = id => car.data.params.find(q => q.dependsOn === id && q.optionsBy);
  const build = withNext => also.map(({ id, from: was }) => {
    const p = byId.get(id), on = p.dependsOn, fit = options(p, values).map(o => o.id), next = onIt(id);
    if (also.some(x => x.id === on)) {
      // a part on a part that was not sent either (pads on a caliper): it goes with the option chosen for that part
      const ok = options(byId.get(on), values).map(o => o.id).filter(c => (p.optionsBy[c] ?? []).some(o => o.id === was));
      return ok.length
        ? `${id} was not sent either, and its option "${was}" fits ${on} ${list(ok.map(quote), 'or')} only: with another ${on}, send ${id} `
          + 'too, one of the options given with it.'
        : `${id} was not sent either, and its option "${was}" fits none of those options of ${on}: send ${id} too, one of the options given `
          + `with the ${on} chosen.`;
    }
    const each = next && withNext ? fit.map(o => `${quote(o)} (with ${next.id} ${list((next.optionsBy[o] ?? []).map(x => quote(x.id)), 'or')})`)
      : fit.map(quote);
    return `${on} ${sent(on) ? 'was sent as' : 'is'} "${values[on]}". ${id} was not sent, and its option "${was}" does not fit it. The options `
      + `of ${id} that fit it are ${list(each, 'or')}.${next && !withNext ? ` The options of ${next.id} depend on the ${id} chosen; the tool `
      + 'setup gives them (optionsBy).' : ''}`;
  });
  const lead = 'This tool changes no value by itself, so a part that was not sent and does not fit a part that was sent refuses the save.';
  const text = items => `${lead} ${items.join(' ')} Send each part named in "changes" too.`;
  const full = text(build(true));
  return full.length <= PARTS_MOST ? full : text(build(false));
}

/** Two values of a setting the same: equal, numbers within a millionth (the save's six decimals); undefined is none. */
const sameValue = (a, b) => a !== undefined && b !== undefined
  && (a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-6));

/** Two values as the save holds them, the same: equal, or the same number written two ways ('1' and '1.000000'). */
function same(a, b) {
  if (a === b) return true;
  const x = typeof a === 'string' && a.trim() !== '' ? Number(a) : a, y = typeof b === 'string' && b.trim() !== '' ? Number(b) : b;
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
    && Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x));
}

/** The file `bytes` with the setup of `request` in it, as the bytes to write (see the top of this file). `now`: the new
 *  setup's time. Throws AnalysisError: no-save (no file, or one that cannot be read), name-taken. */
export function saveBuilt(car, bytes, request, now) {
  if (!bytes) throw new AnalysisError('no-save', SAVE_TEXT['no-save']);
  let base;
  try { base = parseSave(bytes); } catch (e) {
    if (!(e instanceof Error)) throw e;
    throw new AnalysisError('no-save', SAVE_TEXT.unreadable);
  }
  const id = car.data.saveId, { name, from } = request;
  const mine = base.cars.find(c => textOf(c.id) === id);
  // the own setup it started from, found by its time and name as the page finds it (templateIn): the file may have
  // changed since; none when it is gone, and saveWithSetup then copies the car's newest
  const hit = mine && from.from === 'own'
    ? listSetups({ cars: [mine] }).find(s => s.time.getTime() === from.time.getTime() && s.name === from.name) : null;
  const template = hit ? mine.setups[hit.index] : undefined;
  const old = sameNamed(base, id, name, template);
  if (old && !request.replace) {
    // the car's list as the place comes from it (a setup's own car field may name another car)
    const entries = listSetups({ cars: [mine] }), s = entries[mine.setups.indexOf(old)], n = entries.filter(x => x.name === name).length;
    const said = `for ${s.track ? stageText(car, s.track) : 'no stage'}, ${setupSurface(s, car.stages) ?? 'no surface'}, `
      + `saved ${savedAt(s.time)}`;
    throw new AnalysisError('name-taken', n === 1
      ? `The ${car.slug} already has a setup named "${name}" in the game's save file: ${said}. Nothing was saved. Send replace: true to save `
        + 'over it: the new setup then takes its place in the game\'s list.'
      : `The ${car.slug} already has ${n} setups named "${name}" in the game's save file. Nothing was saved. Send replace: true to save over `
        + `one of them, the one ${said}${old === template ? ' (the setup in "from")' : ' (the newest of them)'}: the new setup then takes its `
        + `place in the game's list, and the other ${n === 2 ? 'one stays' : `${n - 1} stay`}.`);
  }
  const params = paramsForSurface(car.data.params, request.surface);
  const next = saveWithSetup(base, car.data, request.values,
    { name, track: request.stage.id, surface: request.surface, params, template, replace: old ?? undefined }, now);
  // its place: the replaced one's, else last. Checked on the file as it reads back before anything is written: the setup
  // there, and one setup more than before (none with replace)
  const at = old ? mine.setups.indexOf(old) : (mine?.setups.length ?? 0);
  const back = parseSave(next), listed = back.cars.find(c => textOf(c.id) === id).setups;
  const count = save => save.cars.reduce((n, c) => n + c.setups.length, 0);
  if (textOf(listed[at]?.name ?? '') !== name || listed[at].ticks !== dateToTicks(now) || count(back) !== count(base) + (old ? 0 : 1)) {
    throw new Error('save_setup: the file built does not hold the new setup where it belongs');
  }
  // the settings no setting of the page writes, as saved, where they differ from the setup in "from" or it has none
  const written = new Set(car.data.params.flatMap(p => p.corners));
  const notFromTheSetup = listed[at].params.map(([k, v]) => [textOf(k), textOf(v)])
    .filter(([k, v]) => !written.has(k) && (request.fromRaw[k] === undefined || !same(v, request.fromRaw[k])))
    .map(([key, saved]) => ({ key, saved, inFrom: request.fromRaw[key] ?? null }));
  return { next, replaced: !!old, place: at + 1, of: listed.length, notFromTheSetup };
}

/** The answer once the app wrote the file: plain facts. `from`: the tag of the setup it started from (tools.js). */
export function savedAnswer(car, request, built, backup, from) {
  const { stage, surface, name } = request;
  const notes = ['The game lists the new setup after its next start.'];
  if (request.replace && !built.replaced) {
    notes.push(`The car had no setup named "${name}" in the file, so nothing was replaced: it was added as a new one.`);
  }
  const ids = request.wheelsDiffered.map(w => w.id), keys = built.notFromTheSetup.map(x => x.key);
  if (ids.length) {
    notes.push(`The setup in "from" has a different value on its left and its right wheel for ${list(ids)}; the saved setup has one value on `
      + 'both wheels, as the Setups page saves it (wheelsDiffered gives both values and the one saved).');
  }
  if (keys.length) {
    // also a key "from" has no value for: no value comes from another setup unnamed
    const one = keys.length === 1;
    notes.push(`${list(keys)} ${one ? 'is a setting' : 'are settings'} the Setups page does not edit and this tool cannot change. As the page `
      + `does, ${one ? 'it was' : 'they were'} taken from the setup the save starts from in the file (the setup in "from" when it is one of the `
      + 'player\'s own and still in the file, else the player\'s newest setup of this car), or from the car\'s default setup for the surface where '
      + `that setup has none; so ${one ? 'it is' : 'they are'} not the value of the setup in "from" (notFromTheSetup: inFrom is that setup's `
      + 'value, null where it has none).');
  }
  if (!stage.surfaces.includes(surface)) {
    notes.push(`The stage ${stage.name} is listed with ${list(stage.surfaces)} only; the setup is saved for ${surface} all the same, as the `
      + 'game allows it.');
  }
  return {
    saved: { car: car.slug, name, stage: { id: stage.id, name: stage.name, location: stage.location }, surface, replaced: built.replaced,
      place: { n: built.place, of: built.of }, backup },
    from,
    changed: request.changed,
    ...(ids.length ? { wheelsDiffered: request.wheelsDiffered } : {}),
    ...(keys.length ? { notFromTheSetup: built.notFromTheSetup } : {}),
    note: notes.join(' '),
    units: {
      'saved.place': 'n: the new setup\'s place in the car\'s list of setups in the save file, from 1, in the order the game lists them; of: '
        + 'how many the car has there',
      'saved.backup': 'the file name of the copy of the save file from before the save, which the companion app kept; null: the app gave none',
      changed: 'each setting whose value differs from the setup in "from", from and to, as the tool setup gives them',
      ...(ids.length ? { wheelsDiffered: 'each setting of the setup in "from" whose left and right wheel had different values: left and right, '
        + 'its values on each, and saved, the one value saved for both' } : {}),
      ...(keys.length ? { notFromTheSetup: 'each setting the Setups page does not edit whose saved value differs from the setup in "from": key, '
        + 'its name in the save file; saved, the value saved; inFrom, the value of the setup in "from", null where it has none' } : {}),
    },
  };
}
