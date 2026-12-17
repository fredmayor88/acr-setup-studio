// The work of the tool save_setup: a setup of a car (one of its setups by name, with some values changed) checked and
// built into the game's save file of setups as the Setups page's save builds it (savefile.js saveWithSetup, which page.js
// withSetup calls too), so the game gets the same bytes from either. Pure: no browser and no Node. It reads and writes
// nothing itself: tools.js reads the file through the host, hands its bytes over, and writes what saveBuilt gives with
// host.writeSave (the app writes them, never while the game runs, with a backup first, and only over the file they were
// built from).
//
// saveRequest(car, own, args) -> request: what to save, from the arguments alone (no file): the name, the stage, the
//   surface, the values (`from` with `changes`, taken as the setup tool takes them: setupInfo.js setupWithChanges), every
//   value checked on the surface as the page checks it before a save. Throws AnalysisError.
// saveBuilt(car, bytes, request, now) -> { next, replaced, place, of }: the file `bytes` with the setup added, last in the
//   car's list, or in place of the setup of its name with replace (the one savefile.js sameNamed takes, as the page does).
//   Throws AnalysisError: no-save, name-taken.
// savedAnswer(car, request, built, backup, from) -> the answer once the app wrote it.
// SAVE_TEXT: the sentence of each refusal of the file or the write.

import { AnalysisError } from './errors.js';
import { namedSetup } from './run.js';
import { notLegalOn, setupWithChanges } from './setupInfo.js';
import { paramsForSurface } from '../setups/runsetup.js';
import { carSetups, dateToTicks, listSetups, parseSave, sameNamed, saveWithSetup } from '../setups/savefile.js';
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
    throw bad(`"name" is the name the game lists the setup under: 1 to ${SAVE_NAME_MAX} characters once the spaces at its ends are left out, `
      + `as the game's own name box takes, and this one has ${name.length}. A longer name is refused, never cut.`);
  }
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) {
    throw bad('"name" holds a line break or another control character, which the game\'s name box does not take.');
  }
  const stage = car.stages.find(s => s.id === args.stage);
  if (!stage) {
    throw bad(`The ${car.slug} has no stage "${args.stage}". Its stages are ${list(car.stages.map(s => `${quote(s.id)} (${s.location} ${s.name})`))}; `
      + 'the tool setup with the car alone lists them with their surfaces.');
  }
  const surfaces = surfacesOf(car);
  if (!surfaces.includes(args.surface)) throw bad(`"surface" is one of ${list(surfaces.map(quote), 'or')}, not ${quote(args.surface)}.`);
  const from = namedSetup(car, own, args.from, args.fromOwn === true);
  // fromOwn names the player's own: never the default of that name in its place, which namedSetup falls back on
  if (args.fromOwn === true && from.from !== 'own') {
    throw new AnalysisError('unknown-setup', `The player has no own setup named "${args.from}" for the ${car.slug}: "fromOwn" true takes only the `
      + 'player\'s own. Without it, the default setup of that name is taken.');
  }
  const { values, changed, alsoChanged } = setupWithChanges(car, from, args.changes);
  // the page's check before a save: every value legal with the settings of the surface it is saved for
  const wrong = notLegalOn(car, args.surface, values);
  if (wrong.length) {
    const one = w => `${w.id} = ${JSON.stringify(w.value)} (${w.problem}; it takes ${w.legal})`;
    throw new AnalysisError('not-legal', `Nothing was saved: ${wrong.length === 1 ? 'one value is' : `${wrong.length} values are`} not legal on `
      + `${args.surface}: ${wrong.map(one).join('; ')}. The tool setup gives every setting's legal values on a surface.`);
  }
  return { name, stage, surface: args.surface, from, values, changed, alsoChanged, replace: args.replace === true };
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
  const hit = mine && from.from === 'own' ? listSetups({ cars: [mine] }).find(s => s.time.getTime() === from.time.getTime() && s.name === from.name) : null;
  const template = hit ? mine.setups[hit.index] : undefined;
  const old = sameNamed(base, id, name, template);
  if (old && !request.replace) {
    const s = carSetups(base, id, car.stages).find(x => x.index === mine.setups.indexOf(old));
    throw new AnalysisError('name-taken', `The ${car.slug} already has a setup named "${name}" in the game's save file: for `
      + `${s.track ? stageText(car, s.track) : 'no stage'}, ${s.surface ?? 'no surface'}, saved ${savedAt(s.time)}. Nothing was saved. Send `
      + 'replace: true to save over it: the new setup then takes its place in the game\'s list.');
  }
  const next = saveWithSetup(base, car.data, request.values,
    { name, track: request.stage.id, surface: request.surface, params: paramsForSurface(car.data.params, request.surface), template, replace: old ?? undefined }, now);
  // its place: the replaced one's, else last. Checked on the file as it reads back before anything is written: the setup
  // there, and one setup more than before (none with replace)
  const at = old ? mine.setups.indexOf(old) : (mine?.setups.length ?? 0);
  const back = parseSave(next), listed = back.cars.find(c => textOf(c.id) === id).setups;
  const count = save => save.cars.reduce((n, c) => n + c.setups.length, 0);
  if (textOf(listed[at]?.name ?? '') !== name || listed[at].ticks !== dateToTicks(now) || count(back) !== count(base) + (old ? 0 : 1)) {
    throw new Error('save_setup: the file built does not hold the new setup where it belongs');
  }
  return { next, replaced: !!old, place: at + 1, of: listed.length };
}

/** The answer once the app wrote the file: plain facts. `from`: the tag of the setup it started from (tools.js). */
export function savedAnswer(car, request, built, backup, from) {
  const { stage, surface, name } = request;
  const notes = ['The game lists the new setup after its next start.'];
  if (request.replace && !built.replaced) notes.push(`The car had no setup named "${name}" in the file, so nothing was replaced: it was added as a new one.`);
  if (!stage.surfaces.includes(surface)) {
    notes.push(`The stage ${stage.name} is listed with ${list(stage.surfaces)} only; the setup is saved for ${surface} all the same, as the game allows it.`);
  }
  return {
    saved: { car: car.slug, name, stage: { id: stage.id, name: stage.name, location: stage.location }, surface, replaced: built.replaced,
      place: { n: built.place, of: built.of }, backup },
    from,
    changed: request.changed,
    ...(request.alsoChanged ? { alsoChanged: request.alsoChanged } : {}),
    note: notes.join(' '),
    units: {
      'saved.place': 'n: the new setup\'s place in the car\'s list of setups in the save file, from 1, in the order the game lists them; of: how many the car has there',
      'saved.backup': 'the file name of the copy of the save file from before the save, which the companion app kept; null: the app gave none',
      changed: 'each setting whose value differs from the setup in "from", from and to, as the tool setup gives them',
    },
  };
}
