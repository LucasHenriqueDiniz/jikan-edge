import type { Env } from './env';

// The address Cloudflare gives a version of this Worker that is not the one deployed: the name of the branch,
// or the start of the version id, before the name of the Worker.
const PREVIEW_HOST = /^[^.]+-jikan-edge\.[^.]+\.workers\.dev$/;

// Where the original project answers: its domain, and its Worker and previews in its own Cloudflare account.
const ORIGINAL_HOST = /^(?:jikan\.lucashdo\.com|[^.]+\.lucas-hdo\.workers\.dev)$/;
const ORIGINAL_CONTACT = 'jikan.lucashdo.com';

/**
 * The bindings a request runs with. The preview of a branch is a version of the production Worker, and
 * Cloudflare gives it production's bindings: all that tells it apart is the address it is called at. It gets the
 * test database, so nothing a branch stores is ever read by `/v1` in production. Without a `PREVIEW_DB`, or at
 * any other address, nothing changes.
 *
 * The committed `MAL_USER_AGENT` gives the original project's address, and a copy that never changed it would sign
 * its requests to MyAnimeList with it. At any address that is not the original's it is left out, and
 * `configFrom` answers with the neutral one. The crons do not come through here: none of them reads MyAnimeList.
 */
export function bindingsFor(url: string, env: Env): Env {
  const { hostname } = new URL(url);
  if (env.MAL_USER_AGENT?.includes(ORIGINAL_CONTACT) && !ORIGINAL_HOST.test(hostname))
    env = { ...env, MAL_USER_AGENT: undefined };
  return env.PREVIEW_DB && PREVIEW_HOST.test(hostname) ? { ...env, DB: env.PREVIEW_DB } : env;
}
