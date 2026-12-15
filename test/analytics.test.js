import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// No page carries a static GoatCounter tag: each counted page carries one inline script that loads the
// counter. The build writes it (ANALYTICS in tools/setup-studio/layout.py); the hand-written pages carry
// it themselves. The counter keeps the name the site had before it was renamed.

const SKIP = new Set(['.git', 'node_modules', 'test', 'js', 'data']);
function htmlFiles(dir = '.') {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...htmlFiles(p));
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

const pages = htmlFiles();
const counted = pages.filter(p => readFileSync(p, 'utf8').includes('gc.zgo.at'));
const guard = html => html.match(/<script>(\(function\(\)\{var d=document,e;[\s\S]*?)<\/script>/)?.[1];

/** Runs a page's guard script as if it were served at `pathname`; returns what it added. */
function runGuard(html, pathname) {
  const added = [];
  const document = {
    createElement: tag => ({ tag, dataset: {} }),
    head: { appendChild: el => added.push(el) },
  };
  new Function('document', 'location', guard(html))(document, { pathname });
  return added;
}

test('no page loads GoatCounter through a static tag', () => {
  assert.ok(counted.length > 60, `only ${counted.length} counted pages found`);
  for (const p of pages) assert.doesNotMatch(readFileSync(p, 'utf8'), /data-goatcounter=/, p);
});

test('every counted page carries the same script, in its head', () => {
  const scripts = new Set();
  for (const p of counted) {
    const html = readFileSync(p, 'utf8');
    const g = guard(html);
    assert.ok(g, p);
    assert.ok(html.indexOf(g) < html.indexOf('</head>'), p);
    scripts.add(g);
  }
  assert.equal(scripts.size, 1);
});

test('the script loads GoatCounter and adds nothing else', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const path of ['/', '/lancia-stratos/gears/']) {
    const [el, ...rest] = runGuard(html, path);
    assert.equal(rest.length, 0, path);
    assert.equal(el.tag, 'script', path);
    assert.equal(el.src, '//gc.zgo.at/count.js', path);
    assert.equal(el.async, true, path);
    assert.equal(el.dataset.goatcounter, 'https://acr-car-lab.goatcounter.com/count', path);
  }
});
