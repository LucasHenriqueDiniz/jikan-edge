import type { AppContext } from './app-context';
import { NO_STORE } from './caching';

/**
 * The message for a path no route answers — and, for a Jikan v4 path, where the route lives instead.
 *
 * Why the Jikan case has its own text (2026-11-17): `/v4/*` drew ~17.1k requests a day for a week,
 * 99.9% of them one client polling a fixed list of 1,162 anime ids, plus about eight one-off
 * attempts a day from other clients — people pointing a Jikan client at this host. They all got
 * `Route not found.`, which says nothing about why.
 *
 * What it deliberately does NOT do is alias `/v4` to `/v1`. The paths match Jikan's, the shapes do
 * not (camelCase, `{ data, meta }`, `images.{small,medium,large}`, `aired.{from,to,string}`), so a
 * Jikan client served `/v1` would read `undefined` in silence — worse than a 404 that says why. A real
 * `/v4` adapter is a separate decision: docs/research/2026-07-19-jikan-compatibility-market-scope.md
 * recommends one only for a few routes, and only once demand is measured.
 */
const JIKAN_V4_PATH = /^\/v4(?:\/|$)/;

export function notFoundMessage(url: string): string {
  const { origin, pathname } = new URL(url);
  if (!JIKAN_V4_PATH.test(pathname)) return 'Route not found.';
  const native = pathname.replace(/^\/v4/, '/v1');
  return (
    `This API is not a drop-in replacement for Jikan v4. Routes live under /v1 (try ${native}), and ` +
    'responses use a different shape: camelCase fields, a { data, meta } envelope, and different image ' +
    'and date objects. The public Jikan API (api.jikan.moe) was shut down on 1 October 2026, and ' +
    `${origin}/jikan-api-alternative says what changes in each call. Migration guide: ${origin}/#migrate`
  );
}

/** What belongs to the API. An unknown path in here answers JSON to everyone, a browser included. */
const API_PATH = /^\/(?:v1|v4|health)(?:\/|$)/;

/**
 * The site's not-found page, for a person who followed a broken link; `null` when the answer is the JSON
 * error. Only a client that asks for `text/html` by name gets the page, so curl, `fetch` and every HTTP
 * library (`Accept: *\/*`) keep the JSON they always had.
 */
export async function notFoundPage(c: AppContext): Promise<Response | null> {
  if (!c.env?.ASSETS || API_PATH.test(c.req.path) || !c.req.header('Accept')?.includes('text/html')) return null;
  const page = await c.env.ASSETS.fetch(new URL('/404', c.req.url)).catch(() => null);
  if (!page?.ok) return null;
  c.header('Cache-Control', NO_STORE);
  c.header('X-Cache-Status', 'error');
  c.header('Content-Type', 'text/html; charset=utf-8');
  c.header('Vary', 'Accept');
  return c.body(await page.text(), 404);
}
