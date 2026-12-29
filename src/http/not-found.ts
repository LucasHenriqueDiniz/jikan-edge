import type { AppContext } from './app-context';
import { NO_STORE } from './caching';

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
