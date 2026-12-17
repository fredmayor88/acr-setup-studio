// The companion app runs the analysis (the import closure of js/analysis/tools.js) in QuickJS, which refuses a call with
// more than 65,534 arguments: a list that grows with the run must never be spread into a call's arguments (f(...list),
// list.push(...more), Math.max(...values)). Array literals ([...list]) are not calls and are free. This reads the
// modules' text and names every argument spread left, each with why its list stays short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));

// file and call -> why its list stays short (never more than a few hundred entries, whatever the run)
const SHORT = {
  'js/i18n.js fetch(...args)': 'the arguments of one fetch call, passed on',
  'js/setups/kinematics.js r.push(...sub)': 'a 3-vector',
  'js/setups/ride.js Math.hypot(...p)': 'a 3-vector',
  'js/setups/derived.js Math.min(...[)': 'three numbers written out',
  'js/setups/derived.js Math.min(...lanes)': 'the floor\'s lanes of the car\'s data, under ten',
  'js/charts/ladder.js Math.min(...all)': 'the top speed of each gear of each gear set of the car, a few dozen',
  'js/charts/ladder.js Math.max(...all)': 'the top speed of each gear of each gear set of the car, a few dozen',
  'js/charts/ladder.js Math.max(...lanes.map)': 'the car\'s gear sets',
  'js/svg.js Math.max(...lines.map)': 'the lines of one tooltip',
  'js/setups/telemetry.js Math.min(...sides.map)': 'the road\'s two sides',
  'js/setups/telemetry.js Math.max(...sides.map)': 'the road\'s two sides',
  'js/setups/telemetry.js withNodes(...links)': 'two links (links.length === 2)',
  'js/setups/telemetry.js withNodes(...links.slice)': 'the last two links',
  'js/analysis/query.js correlate(...x)': 'three items: the values, their parts and the part',
  'js/analysis/query.js correlate(...y)': 'three items: the values, their parts and the part',
  'js/analysis/events.js notes.push(...hitNotes)': 'a few sentences on the hits',
};

/** The modules a module imports, itself included, however deep (relative imports only: the analysis has no others). */
function closure(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;'"]*?from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    closure(resolve(dirname(file), m[1] ?? m[2]), seen);
  }
  return seen;
}

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'await', 'case', 'of', 'in', 'do', 'else', 'function',
  'yield', 'void', 'delete', 'instanceof', 'new', 'throw']);
const WORD = /[\w$]/;

/** The argument spreads in a module's text: ['<callee>(...<what is spread>)'], strings, template
 *  texts, comments and regular expressions skipped; a parameter list's rest (function f(...a), (...a) =>) is not a call. */
function argumentSpreads(src) {
  const out = [], frames = []; // frames: { open: '(' '[' '{' or '${', call, from and at (its callee's start and end), spreads }
  let prev = '', prevWord = '';
  const skipString = (i, q) => { for (i++; i < src.length && src[i] !== q; i++) if (src[i] === '\\') i++; return i; };
  // a template text from just after ` or }: to its end (returns the ` index) or to a ${ (returns its index, opened)
  const skipTemplate = i => {
    for (; i < src.length; i++) {
      if (src[i] === '\\') { i++; continue; }
      if (src[i] === '`') return { end: i };
      if (src[i] === '$' && src[i + 1] === '{') return { open: i + 1 };
    }
    throw new Error('a template text does not end');
  };
  const template = i => {
    const t = skipTemplate(i);
    if (t.open !== undefined) { frames.push({ open: '${' }); return t.open; }
    prev = '`'; prevWord = '';
    return t.end;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (/\s/.test(c)) continue;
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
    if (c === '/' && (!prev || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || (WORD.test(prev) && KEYWORDS.has(prevWord)))) {
      // a regular expression: to its closing / outside a class
      let cls = false;
      for (i++; i < src.length; i++) {
        if (src[i] === '\\') { i++; continue; }
        if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; else if (src[i] === '/' && !cls) break;
      }
      while (WORD.test(src[i + 1] ?? '')) i++;
      prev = '/'; prevWord = '';
      continue;
    }
    if (c === '"' || c === "'") { i = skipString(i, c); prev = c; prevWord = ''; continue; }
    if (c === '`') { i = template(i + 1); continue; }
    if (c === '.' && src.startsWith('...', i)) {
      const f = frames.at(-1);
      if (f?.call && (prev === '(' || prev === ',')) {
        // what is spread: its name (sides.map), or [ for a list written out
        const what = /^[\w$.]*/.exec(src.slice(i + 3))[0].replace(/\.$/, '') || src[i + 3];
        f.spreads.push(`${src.slice(f.from, f.at)}(...${what})`);
      }
      i += 2; prev = '.'; prevWord = '';
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      let call = false, from = i;
      if (c === '(' && (prev === ')' || prev === ']' || (WORD.test(prev) && !KEYWORDS.has(prevWord)))) {
        call = true;
        from = i;
        while (from > 0 && /[\w$.]/.test(src[from - 1])) from--;
        // function name(...): a parameter list
        if (/\bfunction\s*\*?\s*$/.test(src.slice(Math.max(0, from - 12), from))) call = false;
      }
      frames.push({ open: c, call, from, at: i, spreads: [] });
      prev = c; prevWord = '';
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      const f = frames.pop();
      if (c === '}' && f?.open === '${') { i = template(i + 1); continue; }
      if (f?.spreads?.length) {
        // (...a) => or name(...a) { : a parameter list, not a call
        const after = src.slice(i + 1).match(/^\s*(=>|\{)/);
        if (!after) out.push(...f.spreads);
      }
      prev = c; prevWord = '';
      continue;
    }
    if (WORD.test(c)) {
      let j = i;
      while (j + 1 < src.length && WORD.test(src[j + 1])) j++;
      prevWord = src.slice(i, j + 1); prev = src[j]; i = j;
      continue;
    }
    prev = c; prevWord = '';
  }
  return out;
}

test('the scan finds an argument spread and leaves array literals, rest parameters, strings and regular expressions', () => {
  const src = 'const a = [...b]; f(...c); o.g(x, ...d.e); function h(...p) {} const k = (...q) => q; m(...r) { }\n'
    + "const s = '(...t)', u = /\\(...v/, w = `(...${y(...z)})`; // n(...o)\n/* n(...o) */ new Set(...aa)";
  assert.deepEqual(argumentSpreads(src), ['f(...c)', 'o.g(...d.e)', 'y(...z)', 'Set(...aa)']);
});

test('no list that grows with the run is spread into a call in the modules the analysis loads', () => {
  const files = [...closure(join(root, 'js/analysis/tools.js'))];
  assert.ok(files.length > 30, `${files.length} modules`);
  const found = files.flatMap(f => argumentSpreads(readFileSync(f, 'utf8')).map(s => `${relative(root, f).replace(/\\/g, '/')} ${s}`));
  const unknown = [...new Set(found.filter(s => !Object.hasOwn(SHORT, s)))];
  assert.deepEqual(unknown, [], 'an argument spread whose list may grow with the run: replace it by a loop, or name it in SHORT with why its list stays short');
  const gone = Object.keys(SHORT).filter(s => !found.includes(s));
  assert.deepEqual(gone, [], 'named in SHORT but no longer in the code');
});
