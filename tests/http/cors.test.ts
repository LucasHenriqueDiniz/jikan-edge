import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { WATCH_PARSER_VERSION } from '../../src/domain/watch';
import { stubDatabase } from '../helpers/stub-database';

// What a browser lets a page on another origin do is decided by these headers alone, and `curl` never
// notices one missing: a frontend used to get the `Retry-After` of a 429 over the wire and read `null`
// from it, and could not send back the `ETag` the changelog tells callers to send.
const ORIGIN = 'https://frontend.example';
const list = (value: string | null) => (value ?? '').split(',').map((name) => name.trim().toLowerCase());

// One row that answers both reads of a fresh cached list: the cache entry and its payload.
function databaseWithFreshList(): D1Database {
  const row = {
    resource_key: 'catalog:watch:episodes:recent',
    payload_json: '[]',
    fetched_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    source_status: 'success',
    parser_version: WATCH_PARSER_VERSION,
  };
  const statement = { bind: () => statement, first: async () => row };
  return { prepare: () => statement } as unknown as D1Database;
}

describe('CORS', () => {
  it('lets a preflight for a conditional request through', async () => {
    const response = await app.request(
      'http://localhost/v1/watch/episodes',
      {
        method: 'OPTIONS',
        headers: {
          Origin: ORIGIN,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'if-none-match',
        },
      },
      { DB: stubDatabase('ok') },
    );

    expect(response.status).toBe(204);
    expect(list(response.headers.get('access-control-allow-headers'))).toContain('if-none-match');
  });

  it('exposes Retry-After on a rate-limited answer, which returns before the routes run', async () => {
    const response = await app.request(
      'http://localhost/v1/watch/episodes',
      { headers: { Origin: ORIGIN } },
      {
        DB: stubDatabase('ok'),
        API_BURST_LIMIT: { limit: async () => ({ success: false }) } as unknown as RateLimit,
      },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('10');
    expect(list(response.headers.get('access-control-expose-headers'))).toContain('retry-after');
  });

  // The 304 is a new Response built from the headers of the 200 it replaces, so it is checked apart.
  it('exposes every documented header on a 200, and on the 304 its ETag earns', async () => {
    const env = { DB: databaseWithFreshList() };
    const call = (headers: Record<string, string>) =>
      app.request('http://localhost/v1/watch/episodes', { headers: { Origin: ORIGIN, ...headers } }, env);

    const first = await call({});
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).not.toBeNull();

    const second = await call({ 'If-None-Match': etag as string });
    expect(second.status).toBe(304);

    for (const response of [first, second]) {
      const exposed = list(response.headers.get('access-control-expose-headers'));
      for (const name of ['etag', 'x-cache-status', 'x-request-id', 'x-worker-version']) {
        expect(response.headers.has(name), `${response.status} carries ${name}`).toBe(true);
        expect(exposed, `${response.status} exposes ${name}`).toContain(name);
      }
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
    }
  });
});
