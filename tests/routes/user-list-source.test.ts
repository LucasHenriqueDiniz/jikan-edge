import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';

// Through the real app, so this fails if the composition root stops deciding the list source from the
// `MAL_CLIENT_ID` secret: with it the list routes read MyAnimeList's official API, without it (or with a
// blank one) they read the list pages exactly as before. The network is a mock of `fetch`; the database
// is a stub that keeps the list rows it is given, so the response carries what the API sent.

const officialAnime = readFileSync('tests/fixtures/users/official-animelist.json', 'utf8');
const challengePage = readFileSync('tests/fixtures/users/aws-waf-challenge.html', 'utf8');

/** `imageUrl` to `image_url`: the entries arrive as JSON and are read back as columns. */
const columnOf = (field: string) => field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** A D1 with nothing cached, every lease free, and a `user_media_list_entries` that keeps its rows. */
function listDatabase(): D1Database {
  let rows: Record<string, unknown>[] = [];
  const statement = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind: (...values: unknown[]) => statement(sql, values),
    first: async () => null,
    run: async () => ({ results: [], meta: { changes: 1 } }),
    all: async () => ({ results: [] }),
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: ReturnType<typeof statement>[]) =>
      statements.map(({ sql, args }) => {
        if (sql.startsWith('DELETE FROM user_media_list_entries')) rows = [];
        if (sql.startsWith('INSERT INTO user_media_list_entries'))
          for (const entry of JSON.parse(String(args[3])) as Record<string, unknown>[])
            rows.push(Object.fromEntries(Object.entries(entry).map(([field, value]) => [columnOf(field), value])));
        if (sql.includes('COUNT(*)')) return { results: [{ total: rows.length }] };
        if (sql.startsWith('SELECT * FROM user_media_list_entries')) return { results: rows };
        return { results: [], meta: { changes: 1 } };
      }),
  } as unknown as D1Database;
}

let requests: { url: string; clientId: string | null }[] = [];

beforeEach(() => {
  requests = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    requests.push({ url, clientId: new Headers(init?.headers).get('X-MAL-CLIENT-ID') });
    if (new URL(url).hostname === 'api.myanimelist.net')
      return new Response(officialAnime, {
        status: 200,
        headers: { 'content-type': 'application/json; charset=UTF-8' },
      });
    // The list pages, as they answer a Worker since 2026-12-07.
    return new Response(challengePage, {
      status: 202,
      headers: { 'content-type': 'text/html; charset=UTF-8', 'x-amzn-waf-action': 'challenge' },
    });
  });
});
afterEach(() => vi.restoreAllMocks());

const hosts = () => requests.map(({ url }) => new URL(url).hostname);

describe('the user list routes', () => {
  for (const [label, secret] of [
    ['without a client id', undefined],
    ['with a blank client id', '  '],
  ] as const)
    it(`read only the list pages ${label}, and answer as they did before`, async () => {
      const response = await app.request('http://localhost/v1/users/Xinil/animelist', undefined, {
        DB: listDatabase(),
        MAL_CLIENT_ID: secret,
      });

      expect(hosts()).not.toContain('api.myanimelist.net');
      expect(requests[0].url).toBe('https://myanimelist.net/animelist/Xinil?status=7');
      expect(response.status).toBe(502);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe('UPSTREAM_SUSPICIOUS');
    });

  it('read the official API with the client id and serve the same shape', async () => {
    const response = await app.request('http://localhost/v1/users/Xinil/animelist', undefined, {
      DB: listDatabase(),
      MAL_CLIENT_ID: 'test-client-id',
    });

    expect(hosts()).toEqual(['api.myanimelist.net']);
    expect(requests[0].clientId).toBe('test-client-id');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-cache-status')).toBe('miss');
    const body = (await response.json()) as {
      data: Record<string, unknown>[];
      meta: { pagination: { total: number }; stale: boolean };
    };
    expect(body.meta).toMatchObject({ stale: false, pagination: { total: 4 } });
    expect(body.data).toHaveLength(4);
    expect(Object.keys(body.data[0]).sort()).toEqual(
      [
        'fetchedAt',
        'finishedAt',
        'imageUrl',
        'malId',
        'mediaType',
        'progress',
        'score',
        'startedAt',
        'status',
        'title',
        'total',
        'updatedAt',
        'username',
      ].sort(),
    );
  });
});
