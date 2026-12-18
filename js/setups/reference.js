// The reference setup of the Setups page: any setup of the car's list that the player ticks, whose values show in grey
// beside the values being edited and whose measurements show under the setup's own. It is { kind, key }, the pair a
// list tile's setup has; never kept anywhere, so after a reload there is none. page.js asks these; pure.
import { tr } from '../i18n.js';
import { decimals, format, isNumeric } from './model.js';
import { rakeOf } from './given.js';
import { rideFrequency } from './derived.js';

/** Whether `a` and `b` name the same list setup. */
export const sameSetup = (a, b) => Boolean(a && b && a.kind === b.kind && a.key === b.key);

/** The reference after the checkbox on the tile of `src` was ticked (`on`) or unticked: ticking moves it there, unticking
 *  that tile's removes it. A new object or null. */
export function refChosen(ref, src, on) {
  if (on) return { kind: src.kind, key: src.key };
  return sameSetup(ref, src) ? null : ref;
}

/** The reference as it stands now: none when it is the setup on screen (`current`) or `exists(ref)` no longer finds it
 *  (deleted, its run closed, the save file closed or replaced). */
export function refStanding(ref, current, exists) {
  if (!ref || sameSetup(ref, current) || !exists(ref)) return null;
  return ref;
}

/** The reference after the own setup `key` was renamed and has the key `next` now: it stays the reference. */
export function refRenamed(ref, key, next) {
  return ref && ref.kind === 'save' && ref.key === key ? { kind: 'save', key: next } : ref;
}

/** The reference's value of the setting `p` as its control shows it: a number with the step's decimals, an option's
 *  name in the game's words (also one that is not legal for the setup on screen), "—" when it has none. */
export const refValueText = (p, v) => format(p, v);

/** Whether two values of the setting `p` are the same as its control shows them: numbers by value at the step's
 *  decimals, options by id. A missing value is the same only as another missing one. */
export function sameValue(p, a, b) {
  const none = v => v === undefined || v === null;
  if (none(a) || none(b)) return none(a) && none(b);
  if (isNumeric(p)) return Number(a).toFixed(decimals(p.step)) === Number(b).toFixed(decimals(p.step));
  return a === b;
}

/** What the reference's measurements are worked out from, as one text: the reference (`ref`, refSetup's answer: kind,
 *  key, values) and the tyres chosen on the page. Its measurements are worked out again only when this changes: another
 *  reference, a rename, other values (saved over, the save file read again), other tyres; never during a drag of a value
 *  on screen. */
export const refMeasuresKey = (ref, compound) => JSON.stringify([ref.kind, ref.key, compound ?? null, ref.values ?? null]);

/** Whether `M` (given.js measuresOf) has the numbers the Measurements table shows, on both axles. */
export function usableMeasures(M) {
  const ok = x => Number.isFinite(x);
  return Boolean(M) && ['front', 'rear'].every(w => {
    const a = M[w], m = a?.m;
    return Boolean(m && a.tyre) && ok(a.stiffness) && ok(a.loadedRadius)
      && ['rideHeight', 'springRate', 'wheelRate', 'motionRatio', 'frequency', 'camber', 'toeOut', 'travel'].every(k => ok(m[k]));
  });
}

/**
 * The short form of every value cell of the Measurements table, for the reference's line under each cell and to tell
 * whether it is the same as the value above it: the numbers of the cell without its grey note. Made from the numbers,
 * never by cutting a translated text. `M`: given.js measuresOf; `axles`, `car`: the page's (S.axles, S.game).
 * -> { weight, rideHeight, bump, droop, wheelRate, motionRatio, frequency, camber, toe, tyre, tyreStiffness, disc }, each
 * { front, rear }, and `rake`, the one text of its wide cell.
 */
export function shortMeasures(M, axles, car) {
  const both = fn => ({ front: fn('front'), rear: fn('rear') });
  const mm = m => `${Math.round(m * 1000)} mm`;
  const kn = x => `${(x / 1000).toFixed(1)} kN/m`;
  const touching = w => M[w].m.bump?.compression > 0;
  const every = 2 * (axles.front.cornerMass + axles.rear.cornerMass);
  // wheel travel free to a stop, with its share of the travel between the two stops, as the cell has it
  const free = (w, at) => {
    const { bump, droop } = M[w].m;
    const total = bump && droop ? bump.freeAtWheel + droop.freeAtWheel : null;
    return total > 0 ? `${Math.round(at * 1000)} mm (${Math.min(100, Math.round(100 * at / total))}%)` : mm(at);
  };
  const r = Number((rakeOf(car, M).rake * 1000).toFixed(0)); // rounded as the cell's own number is (page.js signed)
  return {
    weight: both(w => {
      const axle = 2 * axles[w].cornerMass;
      return `${Math.round(axle)} kg (${Math.round(100 * axle / every)} %)`;
    }),
    rideHeight: both(w => mm(M[w].m.rideHeight)),
    rake: `${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r)} mm`,
    bump: both(w => {
      const b = M[w].m.bump;
      if (!b) return '—';
      return b.compression > 0 ? tr('touching, {0}%', Math.round(b.share * 100)) : free(w, b.freeAtWheel);
    }),
    droop: both(w => {
      const d = M[w].m.droop;
      if (!d) return '—';
      return d.compression > 0 ? tr('topped out, {0} N', Math.round(d.force)) : free(w, d.freeAtWheel);
    }),
    wheelRate: both(w => kn(touching(w) ? M[w].m.wheelRate : M[w].m.springRate)),
    motionRatio: both(w => M[w].m.motionRatio.toFixed(2)),
    frequency: both(w => `${(touching(w) ? M[w].m.frequency : rideFrequency(M[w].m.springRate, axles[w].sprungMass)).toFixed(2)} Hz`),
    camber: both(w => `${M[w].m.camber.toFixed(2)}°`),
    toe: both(w => {
      const t = M[w].m.toeOut;
      if (Math.abs(t) < 0.005) return '0.00°';
      const deg = Math.abs(t).toFixed(2);
      return t > 0 ? tr('{0}° out', deg) : tr('{0}° in', deg);
    }),
    tyre: both(w => M[w].tyre.code),
    tyreStiffness: both(w => `${(M[w].stiffness / 1000).toFixed(0)} kN/m`),
    disc: both(w => (M[w].disc ? `${Math.round(M[w].disc.diameter * 1000)} × ${Math.round(M[w].disc.thickness * 1000)} mm` : '—')),
  };
}
