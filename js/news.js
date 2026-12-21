// The one-time bar that tells visitors the gearing calculator is still there, now as the second tab of every car. It
// sits above the page's header on every page but a gears page, and stays until the visitor closes it, follows its link
// to the gearing calculator or opens any gears page (which marks it seen without showing it). From END on it shows
// nowhere. Runs itself when imported in a browser (like theme.js) and does nothing where there is no document.

import { isWide, sentences, withNodes, tr } from './i18n.js';
import { track } from './tracking.js';

/** Where the companion app is downloaded: its latest release (the Setups tab's Get the app links here too). */
export const GET_APP = 'https://github.com/fredmayor88/acr-setup-studio-companion/releases/latest';

export const NEWS = {
  before: sentences(tr('The gearing calculator you used before is still here.'),
    tr('It is now the second tab of every car and shows the same setup as the Setups tab.')),
  // the third sentence, with the link's text in place of {0}
  get: tr('Get the {0} for the full experience.'),
  app: tr('companion app'),
  link: tr('Open the gearing calculator'),
  close: tr('Close'),
};
/** The bar's text as one plain string: its three sentences. */
NEWS.text = sentences(NEWS.before, tr('Get the {0} for the full experience.', NEWS.app));

export const SEEN_KEY = 'acr-setup-studio-news-gearing';
export const SEEN = 'seen';
/** The first moment the bar shows nowhere: 1 March 2027, 00:00 UTC. */
export const END = Date.UTC(2027, 2, 1);

/** The site's root as a path, found from this module's own place (js/ -> ../). */
const ROOT = () => new URL('../', import.meta.url).pathname;

/**
 * What kind of page `pathname` is, from its place under the site's `root` (so a first folder
 * such as /some-folder/ does not shift anything): 'home', 'site' (the site's changelog),
 * 'gears' (a car's gearing calculator), 'car' (setups, changelog or drivetrain of one car) or 'other'.
 */
export function pageKind(pathname, root = '/') {
  const rel = pathname.startsWith(root) ? pathname.slice(root.length) : pathname.replace(/^\/+/, '');
  const parts = rel.split('/').filter(Boolean);
  if (parts[parts.length - 1] === 'index.html') parts.pop();
  if (parts.length === 0) return 'home';
  if (parts.length === 1) return parts[0] === 'changelog' ? 'site' : 'other';
  if (parts.length === 2) {
    if (parts[1] === 'gears') return 'gears';
    if (['setups', 'changelog', 'drivetrain'].includes(parts[1])) return 'car';
  }
  return 'other';
}

/** The link's target: the car's gearing calculator on a car's other pages, otherwise none. */
export const gearingHref = (pathname, root = '/') => (pageKind(pathname, root) === 'car' ? '../gears/' : null);

/** False for a gears page, whatever imported this module. */
export const isShownOn = (pathname, root = '/') => pageKind(pathname, root) !== 'gears';

/** True before END (`now`: a time in ms) unless the bar was seen. Never throws: blocked storage shows it. */
export function shouldShow(storage, now) {
  if (!(now < END)) return false;
  try {
    return storage?.getItem(SEEN_KEY) !== SEEN;
  } catch {
    return true;
  }
}

/** The browser's localStorage, or null where reading it throws (blocked storage). */
export function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** Remember that the visitor has been told. Blocked storage is not an error. */
export function markSeen(storage) {
  try {
    (storage ?? browserStorage()).setItem(SEEN_KEY, SEEN);
  } catch {
    // storage blocked: the bar is gone for this page view only
  }
}

/** The bar: the text (its third sentence with the companion app's link), then the link to the gearing calculator
 *  (when there is a target), then the close button. */
export function buildBar(doc, href, storage, count = track) {
  const bar = doc.createElement('aside');
  bar.className = 'news';
  bar.setAttribute('aria-label', tr('News'));
  const text = doc.createElement('span');
  text.className = 'newstext';
  // a new tab, so the page stays; counted, and the bar stays as it is
  const app = doc.createElement('a');
  app.className = 'newsapp';
  app.href = GET_APP;
  app.target = '_blank';
  app.rel = 'noopener';
  app.textContent = NEWS.app;
  app.addEventListener('click', () => count('news-gearing-companion'));
  // the three sentences joined as sentences() joins them: a space after the second, none after a wide character
  text.append(NEWS.before + (isWide(NEWS.before.slice(-1)) ? '' : ' '), ...withNodes(NEWS.get, app));
  bar.append(text);
  const end = doc.createElement('span');
  end.className = 'newsend';
  if (href) {
    const a = doc.createElement('a');
    a.href = href;
    a.textContent = NEWS.link;
    a.addEventListener('click', () => { markSeen(storage); count('news-gearing-open'); });
    end.append(a);
  }
  const x = doc.createElement('button');
  x.type = 'button';
  x.className = 'newsclose';
  x.setAttribute('aria-label', NEWS.close);
  x.textContent = '✕';
  x.addEventListener('click', () => {
    // focus inside the bar would drop to <body>: hand it to the page's first control
    const held = doc.activeElement && bar.contains?.(doc.activeElement);
    bar.remove();
    if (held) doc.querySelector('.wrap > header')?.querySelector('a[href], button')?.focus();
    markSeen(storage);
    count('news-gearing-close');
  });
  end.append(x);
  bar.append(end);
  return bar;
}

/** Put the bar before the page's header, if this page and this browser should have it. A gears page marks it seen. */
export function showNews(doc = globalThis.document, loc = globalThis.location,
  storage = browserStorage(), root = ROOT(), count = track, now = Date.now()) {
  if (!isShownOn(loc.pathname, root)) {
    markSeen(storage);
    return null;
  }
  if (!shouldShow(storage, now)) return null;
  const header = doc.querySelector('.wrap > header');
  if (!header) return null;
  const bar = buildBar(doc, gearingHref(loc.pathname, root), storage, count);
  header.before(bar);
  return bar;
}

if (globalThis.document && typeof globalThis.document.querySelector === 'function') showNews();
