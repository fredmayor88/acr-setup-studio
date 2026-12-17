// Where each record of a run lies on the ground, seen from above: the place of corners (corners.js) and events
// (events.js). Pure: no browser and no Node; worked out once per run (run.memo).
//
// placeOf(run) -> { x, y: Float64Array(n), piece: Int32Array(n) } in metres: the middle of the four tyres' contact points
//   (telemetry.js contactMiddle, the page's map), x = minus the game's x and y = the game's z, so the picture is the right
//   way round (a bend to the left turns left, as the game's yaw rate says; checked on the recorded runs). NaN where a
//   record has no place it can be trusted with:
//   - a contact point at exactly 0, 0, 0 that is still there: the game sends one now and then (4 records in 35 recorded
//     runs), and the run is opened with them filled from the records around them (telemetry.js readyColumns), so only
//     one it could not fill (at the run's ends, across a hole or a jump) reaches here;
//   - a record further from the last trusted one than its speed allows plus JUMP_M, unless the records after it go on
//     from it (PIECE_RECORDS of them in a row, each close to the one before): then the car was put somewhere else (the
//     game resets it, as in one recorded run, 2 m back) and a new piece of path begins there.
//   piece: which piece of path the record belongs to, from 0; -1 for a record without a place. A path never joins two
//   pieces (the corners are found within one piece).

import { JUMP_M, placeAt } from '../setups/telemetry.js';

export { placeAt }; // the middle of the four contact points from above: telemetry.js, where the stage's finish reads it too
// a record further than its speed allows plus JUMP_M from the last trusted one is not trusted (m): telemetry.js, where a
// contact point at 0, 0, 0 is filled only within it too
export { JUMP_M };
export const PIECE_RECORDS = 30; // this many records in a row, each close to the one before, after a record that is not trusted: the car was put there (0.09 s at 333 a second)

/** Where each record lies on the ground, seen from above (see the top of this file). */
export function placeOf(run) {
  return run.memo('place', () => {
    const { n, t: T, speedKmh: V, tyreContactPoint: P } = run.cols;
    const x = new Float64Array(n).fill(Number.NaN), y = new Float64Array(n).fill(Number.NaN), piece = new Int32Array(n).fill(-1);
    // the middle of the four contact points; none where a contact point is exactly 0, 0, 0
    const mx = new Float64Array(n).fill(Number.NaN), my = new Float64Array(n).fill(Number.NaN);
    for (let i = 0; i < n; i++) {
      const p = placeAt(P, i);
      if (p) { mx[i] = p.x; my[i] = p.y; }
    }
    // how far the car can have gone from record a to record b, by the speed (either's), plus JUMP_M
    const reach = (a, b) => Math.max(V[a] || 0, V[b] || 0) / 3.6 * Math.max(0, T[b] - T[a]) + JUMP_M;
    const apart = (a, b) => Math.hypot(mx[b] - mx[a], my[b] - my[a]);
    let last = -1, at = -1; // the last trusted record, and its piece
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(mx[i])) continue;
      if (last >= 0 && apart(last, i) <= reach(last, i)) {
        x[i] = mx[i]; y[i] = my[i]; piece[i] = at; last = i;
        continue;
      }
      // the first record, or one away from the last trusted: a new piece when the records after it go on from it
      let k = i, row = 1;
      for (let j = i + 1; j < n && row < PIECE_RECORDS; j++) {
        if (Number.isNaN(mx[j])) continue;
        if (apart(k, j) > reach(k, j)) break;
        k = j; row++;
      }
      if (last >= 0 && row < PIECE_RECORDS && k < n - 1) continue; // a short stray: no place
      at++;
      x[i] = mx[i]; y[i] = my[i]; piece[i] = at; last = i;
    }
    return { x, y, piece };
  });
}
