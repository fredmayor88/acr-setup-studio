// The errors of the run analysis. Each has a code the tools act on and a message: one or two plain English sentences an
// AI program reads and may pass on to the player. A message says what is missing and, where something can be done, what;
// it holds no folder path and no tuning tip. Pure: no browser, no Node.
//
// not-a-run      the bytes are not a run file, or it is damaged, or a newer version saved it
// unknown-run    no run of that name (the caller found no bytes for it)
// unknown-car    the run's car is not one this version knows, or a car was named that it does not know
// ambiguous-car  the run's car name fits more than one car and nothing in the run tells which
// unknown-setup  a setup was named that the car does not have
// bad-request    the request itself is wrong (a value of the wrong kind, a car of another name than the run's)
// not-known      what was asked for needs something this run does not have
//
// save_setup's refusals (saveSetup.js); nothing was saved, but after save-failed it is not known whether it was:
// not-legal          a value is not one the car's data takes on the surface
// name-taken         the car has a setup of that name in the save file, and replace was not sent
// no-save            the game has no save file of setups, or it cannot be read
// cannot-save        this app gives no way to write the save file (no host.writeSave)
// game-running, changed, not-a-setups-save, call-ended, save-failed: host.writeSave's refusals (changed: twice;
//   call-ended: the call was no longer waited for, or the MCP was switched off, when the app was to write)

export const ERROR_CODES = Object.freeze(['not-a-run', 'unknown-run', 'unknown-car', 'ambiguous-car', 'unknown-setup', 'bad-request',
  'not-known', 'not-legal', 'name-taken', 'no-save', 'cannot-save', 'game-running', 'changed', 'not-a-setups-save', 'save-failed', 'call-ended']);

/** True for the linkage solver's error at a travel past what the suspension's links reach (kinematics.js: "<joint>: no
 *  solution (residual …)"); any other error is no such travel and goes on. */
export function pastTheLinks(e) {
  return e instanceof Error && / no solution \(residual /.test(e.message);
}

export class AnalysisError extends Error {
  /** code: one of ERROR_CODES (any other is a mistake in the code: TypeError); message: the sentence for the AI program;
   *  fields: an object of values the answer carries beside the message, or none */
  constructor(code, message, fields) {
    if (!ERROR_CODES.includes(code)) throw new TypeError(`Not an analysis error code: ${code}`);
    super(message);
    this.name = 'AnalysisError';
    this.code = code;
    if (fields) this.fields = fields;
  }
}
