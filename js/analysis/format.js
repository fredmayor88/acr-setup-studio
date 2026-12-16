// The small formatting helpers the analysis' answers share. Pure: no browser and no Node.

/** v rounded to d decimals, -0 as 0; null when v is not a finite number (an answer's "no value"). */
export const fixed = (v, d) => { if (!Number.isFinite(v)) return null; const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };

/** v rounded to d decimals, -0 as 0; a value that is not a finite number stays as it is (NaN stays NaN). */
export const roundTo = (v, d) => { const r = Math.round(v * 10 ** d) / 10 ** d; return r === 0 ? 0 : r; };

/** Names joined for a sentence: "a", "a and b", "a, b and c" (or another last word, such as "or"). */
export const list = (names, last = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`);

/** A name in double quotes. */
export const quote = s => `"${s}"`;

/** Each name in double quotes: a list for `list`. */
export const quoted = names => names.map(quote);
