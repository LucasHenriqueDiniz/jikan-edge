import type { Env } from './env';

// The address Cloudflare gives a version of this Worker that is not the one deployed: the name of the branch,
// or the start of the version id, before the name of the Worker.
const PREVIEW_HOST = /^[^.]+-jikan-edge\.[^.]+\.workers\.dev$/;

/**
 * The bindings a request runs with. The preview of a branch is a version of the production Worker, and
 * Cloudflare gives it production's bindings: all that tells it apart is the address it is called at. It gets the
 * test database, so nothing a branch stores is ever read by `/v1` in production. Without a `PREVIEW_DB`, or at
 * any other address, nothing changes.
 */
export function bindingsFor(url: string, env: Env): Env {
  return env.PREVIEW_DB && PREVIEW_HOST.test(new URL(url).hostname) ? { ...env, DB: env.PREVIEW_DB } : env;
}
