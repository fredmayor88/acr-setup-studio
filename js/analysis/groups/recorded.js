// A value the game recorded, as a measurement's get(run): the run file's column, with a unit change only (a scale and an
// offset, or one function of the recorded number). Shared by the groups; no calculation beyond the unit. Pure.
import { AnalysisError } from '../errors.js';

/**
 * get(run) for the column `column` (per: values per record, 1 or 4) of a run, each value v becoming v * scale + add, or
 * map(v) when given. `label` names the value in the sentence for a run whose file does not hold the column (runs saved
 * before the run file kept it): that throws not-known. -> (run) => Float32Array(n * per)
 */
export function recorded({ column, label, scale = 1, add = 0, map = null }) {
  return run => {
    const src = run.cols[column];
    if (!src) {
      throw new AnalysisError('not-known', `This run's file does not hold the ${label} (runs saved before the run file kept it do not), `
        + 'so it is not known for this run.');
    }
    const out = new Float32Array(src.length);
    if (map) for (let i = 0; i < src.length; i++) out[i] = map(src[i]);
    else for (let i = 0; i < src.length; i++) out[i] = src[i] * scale + add;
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
