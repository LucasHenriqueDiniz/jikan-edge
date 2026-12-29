import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { D1CatalogStore } from '../../src/adapters/d1-catalog-store';
import app from '../../src/app';
import { CHARACTER_SEARCH_PARSER_VERSION } from '../../src/domain/character-search';
import { EPISODES_PARSER_VERSION } from '../../src/domain/episode';
import { ANIME_SEARCH_PARSER_VERSION, MANGA_SEARCH_PARSER_VERSION } from '../../src/domain/search';
import { sqliteD1 } from '../helpers/sqlite-d1';

// On 2026-12-29 the preview of the /v4 branch cached pages as `{ items, lastPage }` in the production
// database. `/v1/anime?q=gundam` and `/v1/characters?q=spike` answered 500 there, and an episode list would have
// answered that object as its `data`.
const title = { malId: 80, title: 'Mobile Suit Gundam', url: 'https://myanimelist.net/anime/80/x', type: 'TV' };
const ROWS: [path: string, key: string, version: string, items: unknown[]][] = [
  ['/v1/anime?q=gundam', 'catalog:search:anime:gundam:page:1', ANIME_SEARCH_PARSER_VERSION, [title]],
  ['/v1/manga?q=gundam&limit=1', 'catalog:search:manga:gundam:page:1', MANGA_SEARCH_PARSER_VERSION, [title, title]],
  ['/v1/characters?q=spike', 'catalog:search:characters:spike:page:1', CHARACTER_SEARCH_PARSER_VERSION, [{ malId: 1 }]],
  ['/v1/anime/1/episodes', 'catalog:anime:1:episodes:page:1', EPISODES_PARSER_VERSION, [{ number: 1 }]],
];

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('nothing here asks MyAnimeList'));
});
afterEach(() => vi.restoreAllMocks());

async function answer(path: string, key: string, version: string, payload: unknown) {
  const DB = sqliteD1();
  const store = new D1CatalogStore(DB);
  const fetchedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  await store.catalogLists.put(key, payload, fetchedAt, version);
  await store.cacheEntries.put({
    resourceKey: key,
    fetchedAt,
    expiresAt,
    sourceStatus: 'success',
    parserVersion: version,
  });
  const response = await app.request(`http://localhost${path}`, undefined, { DB });
  const body = (await response.json()) as { data: unknown[]; meta: { pagination: unknown } };
  return { status: response.status, data: body.data, pagination: body.meta?.pagination };
}

it.each(ROWS)('%s answers the same for a page cached with its last page', async (path, key, version, items) => {
  const listAlone = await answer(path, key, version, items);
  expect(listAlone.status).toBe(200);
  expect(listAlone.data[0]).toMatchObject(items[0] as object);
  expect(await answer(path, key, version, { items, lastPage: 4 })).toEqual(listAlone);
});
