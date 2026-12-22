import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';

// The lists that stopped at MyAnimeList's first page until 2026-12-22, through the real app over
// excerpts of the real pages. The excerpts keep two rows of each page, so a `hasNextPage` guessed from
// the page size would be wrong on every one of them: it has to come from MyAnimeList's own link.
const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`, 'utf8');
const page = (name: string, marker = '') => `<html><body>${marker}${fixture(name)}${' '.repeat(600)}</body></html>`;
const videos = (name: string) => page(`videos/${name}`, '<div id="content">');
const stats = (name: string) => page(`userupdates/${name}`, '<h2>Summary Stats</h2>');

/** What MyAnimeList serves, by URL. Anything else is its 404. */
let served: Record<string, string>;
let fetched: string[];
let boundValues: unknown[];

beforeEach(() => {
  served = {};
  fetched = [];
  boundValues = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    fetched.push(url);
    const body = served[url];
    return new Response(body ?? 'not found', {
      status: body ? 200 : 404,
      headers: { 'content-type': 'text/html' },
    });
  });
});
afterEach(() => vi.restoreAllMocks());

/** An empty D1 with every lease free, which records what is bound to its statements. */
function database(): D1Database {
  const statement = {
    bind: (...values: unknown[]) => {
      boundValues.push(...values);
      return statement;
    },
    first: async () => null,
    run: async () => ({ meta: { changes: 1 } }),
  };
  return { prepare: () => statement } as unknown as D1Database;
}

interface Body {
  data: Record<string, unknown>[];
  meta: { pagination: object };
  error?: { code: string };
}
const get = async (path: string) => {
  const response = await app.request(`http://localhost${path}`, undefined, { DB: database() });
  return { status: response.status, body: (await response.json()) as Body };
};

const MAL = 'https://myanimelist.net';

describe('a list MyAnimeList pages', () => {
  it.each([
    {
      path: '/v1/anime/21/videos/episodes?page=2',
      url: `${MAL}/anime/21/x/video?p=2`,
      html: videos('one-piece-page-2-real.html'),
      key: 'catalog:anime:21:videos:episodes:page:2',
      first: { episode: 1066 },
      pagination: { page: 2, limit: 40, count: 2, total: null, hasNextPage: true },
    },
    {
      path: '/v1/anime/21/videos/episodes?page=28',
      url: `${MAL}/anime/21/x/video?p=28`,
      html: videos('one-piece-last-page-real.html'),
      key: 'catalog:anime:21:videos:episodes:page:28',
      first: { episode: 25 },
      pagination: { page: 28, limit: 40, count: 2, total: null, hasNextPage: false },
    },
    {
      path: '/v1/anime/21/news',
      url: `${MAL}/anime/21/x/news`,
      html: page('news/anime-page-1-real.html'),
      key: 'catalog:anime:21:news:page:1',
      first: { malId: 75015912 },
      pagination: { page: 1, limit: 30, count: 2, total: null, hasNextPage: true },
    },
    {
      path: '/v1/anime/21/news?page=2',
      url: `${MAL}/anime/21/x/news?p=2`,
      html: page('news/anime-page-2-real.html'),
      key: 'catalog:anime:21:news:page:2',
      first: { malId: 66551059 },
      pagination: { page: 2, limit: 30, count: 2, total: null, hasNextPage: true },
    },
    {
      path: '/v1/manga/4632/news',
      url: `${MAL}/manga/4632/x/news`,
      html: page('news/manga-news-item-without-picture-real.html'),
      key: 'catalog:manga:4632:news:page:1',
      first: { malId: 52191813 },
      pagination: { page: 1, limit: 30, count: 13, total: null, hasNextPage: false },
    },
    {
      path: '/v1/watch/promos',
      url: `${MAL}/watch/promotion`,
      html: page('watch/promos-page-1-real.html'),
      key: 'catalog:watch:promos:recent:page:1',
      first: { animeId: 65529 },
      pagination: { page: 1, limit: 30, count: 2, total: null, hasNextPage: true },
    },
    {
      path: '/v1/anime/21/userupdates?page=2',
      url: `${MAL}/anime/21/x/stats?show=75`,
      html: stats('anime-page-2-real.html'),
      key: 'catalog:anime:21:userupdates:page:2',
      first: { username: 'ExampleUser', status: 'Watching', progress: 64 },
      pagination: { page: 2, limit: 75, count: 2, total: null, hasNextPage: true },
    },
    {
      path: '/v1/manga/2/userupdates',
      url: `${MAL}/manga/2/x/stats`,
      html: stats('manga-page-1-real.html'),
      key: 'catalog:manga:2:userupdates:page:1',
      first: { username: 'ExampleUser', status: 'Reading', progress: 1, volumesRead: 1, chaptersRead: 43 },
      pagination: { page: 1, limit: 75, count: 2, total: null, hasNextPage: true },
    },
    {
      path: '/v1/manga/120000/userupdates',
      url: `${MAL}/manga/120000/x/stats`,
      html: stats('manga-last-page-real.html'),
      key: 'catalog:manga:120000:userupdates:page:1',
      first: { username: 'ExampleUser', status: 'Reading' },
      pagination: { page: 1, limit: 75, count: 2, total: null, hasNextPage: false },
    },
  ])('answers $path with its rows and what comes next', async ({ path, url, html, key, first, pagination }) => {
    served[url] = html;
    const { status, body } = await get(path);

    expect(status).toBe(200);
    expect(fetched).toEqual([url]);
    expect(body.data[0]).toMatchObject(first);
    expect(body.meta.pagination).toEqual(pagination);
    expect(boundValues).toContain(key);
  });

  it.each([
    '/v1/anime/21/videos/episodes',
    '/v1/anime/21/news',
    '/v1/manga/2/news',
    '/v1/watch/promos',
    '/v1/anime/21/userupdates',
    '/v1/manga/2/userupdates',
  ])('refuses a bad page on %s', async (path) => {
    for (const bad of ['0', 'abc', '1001']) {
      expect((await get(`${path}?page=${bad}`)).body.error?.code).toBe('INVALID_PAGE');
    }
    expect(fetched).toEqual([]);
  });
});

// Measured on 2026-12-22. The videos and the news answer 200 with no rows, the promos and the user
// updates 404.
describe('a page past the end', () => {
  const end = (number: number, limit: number) => ({ page: number, limit, count: 0, total: null, hasNextPage: false });

  it('is empty on the episode videos', async () => {
    served[`${MAL}/anime/21/x/video?p=99`] = videos('one-piece-past-end-real.html');
    const { status, body } = await get('/v1/anime/21/videos/episodes?page=99');
    expect(status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.meta.pagination).toEqual(end(99, 40));
  });

  it('is empty on the news', async () => {
    served[`${MAL}/anime/21/x/news?p=1000`] = page('news/anime-past-end-real.html');
    const { status, body } = await get('/v1/anime/21/news?page=1000');
    expect(status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.meta.pagination).toEqual(end(1000, 30));
  });

  it('is empty on the promos', async () => {
    const { status, body } = await get('/v1/watch/promos?page=1000');
    expect(status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.meta.pagination).toEqual(end(1000, 30));
  });

  // MyAnimeList answers 404 both for a title that ran out of updates and for an id with no title.
  it.each([
    { path: '/v1/anime/21/userupdates?page=2', title: `${MAL}/anime/21` },
    { path: '/v1/manga/2/userupdates?page=2', title: `${MAL}/manga/2` },
  ])('is empty on $path when the title exists, and 404 when it does not', async ({ path, title }) => {
    served[title] = page('anime/detail-real.html', 'Score: <h2>Information</h2>');
    const { status, body } = await get(path);
    expect(status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.meta.pagination).toEqual(end(2, 75));

    served = {};
    expect((await get(path)).body.error?.code).toBe('NOT_FOUND');
  });
});

// Two real rows whose class no longer matches, with the link to the next page still there.
it('refuses a page with no rows and another behind it', async () => {
  const changed = stats('anime-page-2-real.html').replaceAll('image-member', 'renamed');
  served[`${MAL}/anime/21/x/stats?show=75`] = changed;
  const { status, body } = await get('/v1/anime/21/userupdates?page=2');
  expect(status).toBe(502);
  expect(body.error?.code).toBe('UPSTREAM_SUSPICIOUS');
  expect(boundValues).not.toContain('[]');
});

it('keeps /v1/anime/:id/videos as it was, with no page', async () => {
  served[`${MAL}/anime/21/x/video`] = videos('one-piece-page-2-real.html');
  const { status, body } = await get('/v1/anime/21/videos');
  expect(status).toBe(200);
  expect(Object.keys(body.data)).toEqual(['promos', 'musicVideos', 'episodes']);
  expect(body.meta).not.toHaveProperty('pagination');
  expect(boundValues).toContain('catalog:anime:21:videos');
});
