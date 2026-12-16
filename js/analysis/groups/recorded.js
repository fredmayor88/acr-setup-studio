// A value the game recorded, as a measurement's get(run): the run file's column, with a unit change only (a scale and an
// offset), and no value (NaN) where a rule given says the record has none. Shared by the groups; no calculation beyond
// the unit. Pure.
import { AnalysisError } from '../errors.js';

/**
 * get(run) for the column `column` (per: values per record, 1 or 4) of a run, each value v becoming v * scale + add.
 * `when`, if given, is { column, label, rule }: a column of the same size and a rule on its value: where the rule says no, the value is NaN (a
 * tyre's slip where its wheel has no load). `label` names the value in the sentence for a run whose file does not hold
 * the column (runs saved before the run file kept it): that throws not-known. `source`, if given, gives the column from
 * the run's columns in place of reading it (null when the file lacks it): the slip ratio with its sign made the same in
 * both directions. -> (run) => Float32Array(n * per)
 */
export function recorded({ column, label, scale = 1, add = 0, when = null, source = null }) {
  return run => {
    const src = source ? source(run.cols) : run.cols[column];
    if (!src) {
      throw new AnalysisError('not-known', `This run's file does not hold the ${label} (runs saved before the run file kept it do not), `
        + 'so it is not known for this run.');
    }
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = src[i] * scale + add;
    if (when) {
      const by = run.cols[when.column];
      if (!by) throw new AnalysisError('not-known', `This run's file does not hold the ${when.label}, so the ${label} is not known for this run.`);
      for (let i = 0; i < src.length; i++) if (!when.rule(by[i])) out[i] = Number.NaN;
    }
    return out;
  };
}

/** One value of a column of three per record (the game's accG, localAngularVel), times `scale`. */
export function recordedOf3({ column, index, label, scale = 1 }) {
  return run => {
    const src = run.cols[column];
    if (!src) throw new AnalysisError('not-known', `This run's file does not hold the ${label}, so it is not known for this run.`);
    const n = run.cols.n, out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = src[i * 3 + index] * scale;
    return out;
  };
}

export const DEG = 180 / Math.PI;
