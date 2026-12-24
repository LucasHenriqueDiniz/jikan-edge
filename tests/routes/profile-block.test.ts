import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';
import { FAVORITES_PARSER_VERSION } from '../../src/parsers/user-favorites.parser';

// Through the real app, with the page MyAnimeList answers a Worker for every profile since 2026-12-07.
// A caller has to be told that it is a block, that there is no other source and that a retry is wasted,
// without the code, the status or the shape of `meta` changing under the ones already in use.
const challengePage = readFileSync('tests/fixtures/users/aws-waf-challenge.html', 'utf8');
let respond: () => Response;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  respond = () => new Response(challengePage, { status: 202, headers: { 'content-type': 'text/html' } });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
});
afterEach(() => vi.restoreAllMocks());

/** A D1 that answers every read with `row`, every lease free. */
function database(row: Record<string, string> | null): D1Database {
  const statement = { bind: () => statement, first: async () => row, run: async () => ({ meta: { changes: 1 } }) };
  return { prepare: () => statement } as unknown as D1Database;
}

const nothingCached = () => database(null);
const favoritesFromBeforeTheBlock = () =>
  database({
    resource_key: 'user:tester:favorites',
    payload_json: '{"anime":[],"manga":[],"characters":[],"people":[]}',
    fetched_at: '2026-12-07T12:00:00.000Z',
    expires_at: '2026-12-07T18:00:00.000Z',
    source_status: 'success',
    parser_version: FAVORITES_PARSER_VERSION,
  });

const get = async (path: string, DB: D1Database) => {
  const response = await app.request(`http://localhost${path}`, undefined, { DB });
  return { response, body: (await response.json()) as { error?: { code: string; message: string }; meta?: object } };
};

describe('a user whose profile page is blocked and not cached', () => {
  it('is told that the favorites are blocked, with no other source, and not to retry', async () => {
    const { response, body } = await get('/v1/users/tester/favorites', nothingCached());

    expect(response.status).toBe(502);
    expect(body.error).toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      message:
        "MyAnimeList has blocked profile pages for this server since 2026-12-07, and no copy of this one is cached. MyAnimeList's official API does not offer favorites for other users, so there is no other source. Retrying will not help while the block lasts.",
    });
  });

  it.each(['', '/full', '/about', '/friends', '/clubs', '/reviews', '/recommendations'])(
    'is told the same on /v1/users/:username%s, without naming favorites',
    async (route) => {
      const { response, body } = await get(`/v1/users/tester${route}`, nothingCached());

      expect(response.status).toBe(502);
      expect(body.error?.code).toBe('UPSTREAM_SUSPICIOUS');
      expect(body.error?.message).toContain('blocked profile pages for this server since 2026-12-07');
      expect(body.error?.message).toContain('does not offer this data for other users');
    },
  );

  // These two can be read from the lists, so they are not said to have no other source.
  it.each(['statistics', 'userupdates'])('is not told a retry is wasted on %s', async (route) => {
    const { response, body } = await get(`/v1/users/tester/${route}`, nothingCached());

    expect(response.status).toBe(502);
    expect(body.error?.message).toContain('this deployment has no MyAnimeList client id');
    expect(body.error?.message).not.toContain('Retrying');
  });
});

describe('a stored copy the block keeps from refreshing', () => {
  it('says why in X-Stale-Reason, and leaves meta as it was', async () => {
    const { response, body } = await get('/v1/users/tester/favorites', favoritesFromBeforeTheBlock());

    expect(response.status).toBe(200);
    expect(response.headers.get('x-stale-reason')).toBe('source-blocked');
    expect(response.headers.get('access-control-expose-headers')).toContain('X-Stale-Reason');
    expect(body.meta).toEqual({
      cached: true,
      stale: true,
      refreshFailed: true,
      fetchedAt: '2026-12-07T12:00:00.000Z',
    });
  });

  it('says nothing when the refresh failed for another reason', async () => {
    respond = () => new Response('', { status: 404 });
    const { response, body } = await get('/v1/users/tester/favorites', favoritesFromBeforeTheBlock());

    expect(body.meta).toMatchObject({ stale: true, refreshFailed: true });
    expect(response.headers.has('x-stale-reason')).toBe(false);
  });
});
