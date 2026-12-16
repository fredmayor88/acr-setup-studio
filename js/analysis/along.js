// Where each record of a run lies: its time and its distance from the stage's start, and how much time it stands for.
// One calculation each, kept with the run (run.memo), for every question that counts seconds or metres: measure and
// series here, corners, events, comparing runs and unused grip later. Pure: no browser and no Node.
//
// timeOf(run) -> Float64Array(n): seconds from the stage's start (run.from), negative before it. It never falls: a run
//   file whose time steps back is refused when it is read (runfile.js decodeRun); two records may share a time.
// distanceOf(run) -> Float64Array(n): metres from the stage's start, negative before it: the page's distance record by
//   record (telemetry.js runDistances, whose last value is the length the player shows), the speed over the time up to
//   each record, nothing across a gap. It falls only where the speed is below 0, which no recording holds.
// weightsOf(run) -> Float64Array(n): the seconds each record stands for, the time up to the next record; a gap of more
//   than GAP_S stands for nothing (the recording missed that time, so nothing is known of it), and so does the last
//   record.
// rises(run, kind) -> whether timeOf ('time') or distanceOf ('distance') never falls, so that a range of it can be found
//   by halving.

import { RECORD_GAP_S, runDistances } from '../setups/telemetry.js';

export const GAP_S = RECORD_GAP_S; // a time up to the next record longer than this is a gap in the recording (s): the page's

/** The seconds of each record from the stage's start (run.from). */
export function timeOf(run) {
  return run.memo('along:time', () => {
    const { t, n } = run.cols, t0 = t[run.from], out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = t[i] - t0;
    return out;
  });
}

/** The distance driven from the stage's start, in metres: the page's (telemetry.js runDistances) from run.from. */
export function distanceOf(run) {
  return run.memo('along:distance', () => {
    const out = runDistances(run.cols), d0 = run.cols.n ? out[run.from] : 0;
    for (let i = 0; i < out.length; i++) out[i] -= d0;
    return out;
  });
}

/** Whether the run's time ('time') or distance ('distance') never falls from one record to the next. */
export function rises(run, kind) {
  return run.memo(`along:rises:${kind}`, () => {
    const A = kind === 'time' ? timeOf(run) : distanceOf(run);
    for (let i = 1; i < A.length; i++) if (!(A[i] >= A[i - 1])) return false;
    return true;
  });
}

/** The seconds each record stands for: up to the next record, 0 across a gap of more than GAP_S and for the last record. */
export function weightsOf(run) {
  return run.memo('along:weights', () => {
    const { t, n } = run.cols, out = new Float64Array(n);
    for (let i = 0; i + 1 < n; i++) {
      const dt = t[i + 1] - t[i];
      out[i] = dt > 0 && dt <= GAP_S ? dt : 0;
    }
    return out;
  });
}
