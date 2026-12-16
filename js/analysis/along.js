// Where each record of a run lies: its time and its distance from the stage's start, and how much time it stands for.
// One calculation each, kept with the run (run.memo), for every question that counts seconds or metres: measure and
// series here, corners, events, comparing runs and unused grip later. Pure: no browser and no Node. The run holds the
// stage's records only (run.js), so run.from is 0 and run.to its last record.
//
// timeOf(run) -> Float64Array(n): seconds from the stage's start, on the game's stage clock, the time the player sees:
//   telemetry.js stageTimes (the clock's steps of 10 ms filled in by the recorded time, as the page and compare.js take
//   it). A record whose clock shows no time (a short -1 inside the stage) takes the time before it plus the recorded time
//   up to it, and a record whose clock would show less than the one before takes that one's time: it never falls and has
//   no NaN. Over a gap in the recording the clock runs on, so the time after the gap is the clock's. A run without the
//   game's stage clock, or without the stage's start (the clock already running at the first record), counts the
//   recorded time from its first record on the stage instead (why('stage') says so): it never falls either, as a run
//   file whose time steps back is refused when it is read (runfile.js decodeRun); two records may share a time.
// distanceOf(run) -> Float64Array(n): metres from the stage's start: the page's distance record by record
//   (telemetry.js runDistances, whose last value is the length the player shows), the speed over the time up to each
//   record, nothing across a gap. It falls only where the speed is below 0, which no recording holds.
// weightsOf(run) -> Float64Array(n): the seconds each record stands for, the time up to the next record by timeOf, so
//   the seconds of a stretch are its stage time; a gap of more than GAP_S of recorded time stands for nothing (the
//   recording missed that time, so nothing is known of it), and so does the last record. Where the stage clock jumps
//   ahead, the one record before the jump stands for the clock's whole step (up to 0.1 s on the recorded runs): left as
//   it is, as the clock is the stage time the player sees.
// holesWhy(run) -> the sentence that says most of the stage's time lies in holes in the recording (steps of more than
//   GAP_S from one record to the next), so what weighs records by their time is not known; null when it does not.
// rises(run, kind) -> whether timeOf ('time') or distanceOf ('distance') never falls, so that a range of it can be found
//   by halving.

import { TRAVEL_HOLE_S, runDistances, stageTimes } from '../setups/telemetry.js';

export const GAP_S = TRAVEL_HOLE_S; // a time up to the next record longer than this is a gap in the recording (s): the analysis' one hole
export const MOST_IN_HOLES = 0.5; // more than this share of the stage's time in holes: what weighs records by time is not known

/** The seconds of each record from the stage's start, on the game's stage clock where the run holds the start (see the top of this file). */
export function timeOf(run) {
  return run.memo('along:time', () => {
    const { t, n } = run.cols, t0 = t[run.from], out = new Float64Array(n);
    const S = run.startSeen ? stageTimes(run.cols) : null;
    if (!S) {
      for (let i = 0; i < n; i++) out[i] = t[i] - t0;
      return out;
    }
    for (let i = 0; i < n; i++) {
      const before = i > 0 ? out[i - 1] : 0, v = S[i];
      if (Number.isFinite(v)) out[i] = Math.max(v, before);
      else out[i] = i > 0 ? before + (t[i] - t[i - 1]) : 0;
    }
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

/** The sentence saying most of the stage's time lies in holes in the recording, or null (see the top of this file). */
export function holesWhy(run) {
  return run.memo('along:holes', () => {
    const T = run.cols.t, whole = T[run.to] - T[run.from];
    let holes = 0;
    for (let i = run.from; i < run.to; i++) { const dt = T[i + 1] - T[i]; if (dt > GAP_S + 1e-9) holes += dt; }
    if (!(whole > 0) || !(holes / whole > MOST_IN_HOLES)) return null;
    return `Most of this run's time (${Math.round(holes / whole * 100)} %) lies in holes in the recording (steps of more than ${GAP_S} s `
      + 'from one record to the next), so it is not known.';
  });
}

/** The seconds each record stands for: up to the next record by timeOf, 0 across a gap of more than GAP_S of recorded time
 *  and for the last record. */
export function weightsOf(run) {
  return run.memo('along:weights', () => {
    const { t, n } = run.cols, T = timeOf(run), out = new Float64Array(n);
    for (let i = 0; i + 1 < n; i++) {
      const dt = t[i + 1] - t[i];
      out[i] = dt > 0 && dt <= GAP_S + 1e-9 ? T[i + 1] - T[i] : 0;
    }
    return out;
  });
}
