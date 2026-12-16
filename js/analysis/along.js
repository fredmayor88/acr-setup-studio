// Where each record of a run lies: its time and its distance from the stage's start, and how much time it stands for.
// One calculation each, kept with the run (run.memo), for every question that counts seconds or metres: measure and
// series here, corners, events, comparing runs and unused grip later. Pure: no browser and no Node.
//
// timeOf(run) -> Float64Array(n): seconds from the stage's start (run.from), negative before it.
// distanceOf(run) -> Float64Array(n): metres along the line driven from the stage's start, negative before it; never
//   falls.
// weightsOf(run) -> Float64Array(n): the seconds each record stands for, the time up to the next record; a gap of more
//   than GAP_S stands for nothing (the recording missed that time, so nothing is known of it), and so does the last
//   record.

export const GAP_S = 0.1; // a time up to the next record longer than this is a gap in the recording (s), as runLengthM
export const JUMP_M = 1; // a step of the line this much longer than the speed allows is a jump of the recorded position (m)

/** The seconds of each record from the stage's start (run.from). */
export function timeOf(run) {
  return run.memo('along:time', () => {
    const { t, n } = run.cols, t0 = t[run.from], out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = t[i] - t0;
    return out;
  });
}

/**
 * The distance along the line driven, from the stage's start: the line is the middle of the four tyres' contact points
 * seen from above (as the page's map draws it), and each step adds its length on the ground. A step longer than the
 * speed allows over its time by more than JUMP_M adds the speed's length instead: the recording then placed the car
 * elsewhere for a moment, or put it back on the road (one recording holds a single record 477 m away).
 */
export function distanceOf(run) {
  return run.memo('along:distance', () => {
    const { n, t, speedKmh: v, tyreContactPoint: P } = run.cols, out = new Float64Array(n);
    let px = 0, pz = 0;
    for (let i = 0; i < n; i++) {
      let x = 0, z = 0;
      for (let w = 0; w < 4; w++) { x += P[i * 12 + w * 3]; z += P[i * 12 + w * 3 + 2]; }
      x /= 4; z /= 4;
      if (i > 0) {
        const dt = t[i] - t[i - 1], fast = Math.max(v[i], v[i - 1]) / 3.6;
        let step = Math.hypot(x - px, z - pz);
        if (!(step <= (Number.isFinite(fast) ? fast : 0) * Math.max(dt, 0) + JUMP_M)) {
          // the speed's length: a step whose speed is not a number adds nothing
          const s = (v[i] + v[i - 1]) / 2 / 3.6 * dt;
          step = Number.isFinite(s) && s > 0 ? s : 0;
        }
        out[i] = out[i - 1] + step;
      }
      px = x; pz = z;
    }
    const d0 = out[run.from];
    for (let i = 0; i < n; i++) out[i] -= d0;
    return out;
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
