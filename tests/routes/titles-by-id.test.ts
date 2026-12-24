import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';

// `?ids=` through the real app over a D1 that has three titles. MyAnimeList must never be asked.
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
let fetchedAt: Record<number, string>;
let asked: unknown[];

beforeEach(() => {
  fetchedAt = { 1: ago(1), 5: ago(2), 21: ago(3) };
  asked = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    throw new Error(`MyAnimeList was asked for ${String(input)}`);
  });
});
afterEach(() => vi.restoreAllMocks());

function database(): D1Database {
  const prepare = (sql: string) => {
    let ids: number[] = [];
    const statement = {
      bind: (...values: unknown[]) => {
        asked.push(/FROM (\w+)/.exec(sql)?.[1], ...values);
        ids = JSON.parse(String(values[0]));
        return statement;
      },
      // In the order of the key, as SQLite does, and not in the order asked.
      all: async () => ({
        results: Object.keys(fetchedAt)
          .map(Number)
          .filter((malId) => ids.includes(malId))
          .map((malId) => ({ payload_json: JSON.stringify({ malId, fetchedAt: fetchedAt[malId] }) })),
      }),
    };
    return statement;
  };
  return { prepare } as unknown as D1Database;
}
interface Body {
  data: { malId: number }[];
  meta: Record<string, unknown>;
  error?: { code: string; message: string };
}
const get = async (path: string) => {
  const response = await app.request(`http://localhost${path}`, undefined, { DB: database() });
  return { response, body: (await response.json()) as Body };
};

describe.each([
  ['anime', 'INVALID_ANIME_ID'],
  ['manga', 'INVALID_MANGA_ID'],
])('/v1/%s?ids=', (type, code) => {
  it('answers the titles in the order asked, once each, in one read', async () => {
    const { response, body } = await get(`/v1/${type}?ids=21,1,%205,1`);

    expect(response.status).toBe(200);
    expect(body.data.map((title) => title.malId)).toEqual([21, 1, 5]);
    expect(body.meta).toEqual({
      cached: true,
      stale: false,
      refreshFailed: false,
      fetchedAt: fetchedAt[21],
      notStored: [],
    });
    expect(asked).toEqual([type, '[21,1,5]']);
    expect(response.headers.get('x-cache-status')).toBe('local');
    expect(Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1])).toBeGreaterThan(0);
  });

  it('says which are not stored, and does not let that answer be used again unasked', async () => {
    const { response, body } = await get(`/v1/${type}?ids=999,5,998`);

    expect(body.data.map((title) => title.malId)).toEqual([5]);
    expect(body.meta.notStored).toEqual([999, 998]);
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });

  it('is an empty list, not an error, when none is stored', async () => {
    const { response, body } = await get(`/v1/${type}?ids=999`);
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ data: [], meta: { notStored: [999], stale: false } });
  });

  it('is stale when one of them is, and still asks nobody', async () => {
    fetchedAt[5] = ago(30);
    const { body } = await get(`/v1/${type}?ids=1,5`);
    expect(body.meta).toMatchObject({ stale: true, refreshFailed: false, fetchedAt: fetchedAt[5] });
  });

  it('takes the parameter written more than once', async () => {
    const { body } = await get(`/v1/${type}?ids=1&ids=5`);
    expect(body.data.map((title) => title.malId)).toEqual([1, 5]);
  });

  it.each(['', '1,,5', '1,abc', '0', '-1', '1.5', '1e3', '99999999999'])('refuses ids=%j', async (ids) => {
    const { response, body } = await get(`/v1/${type}?ids=${ids}`);
    expect(response.status).toBe(400);
    expect(body.error?.code).toBe(code);
    expect(asked).toEqual([]);
  });

  it('takes 50 and refuses 51', async () => {
    const ids = (count: number) => Array.from({ length: count }, (_, index) => index + 1).join();
    expect((await get(`/v1/${type}?ids=${ids(50)}`)).response.status).toBe(200);
    expect((await get(`/v1/${type}?ids=${ids(51)}`)).body.error).toMatchObject({ code, message: /at most 50/ });
  });

  it.each(['q=naruto', 'page=1', 'limit=5', 'order_by=score'])('goes alone, without %s', async (other) => {
    const { response, body } = await get(`/v1/${type}?ids=1&${other}`);
    expect(response.status).toBe(400);
    expect(body.error?.code).toBe('INVALID_QUERY');
  });
});
