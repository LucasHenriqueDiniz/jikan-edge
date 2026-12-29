import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_COUNT_KEY } from '../../src/domain/catalogue';
import { CatalogListRepository } from '../../src/repositories/catalog-list.repository';
import {
  charactersPage,
  fakeMal,
  instance,
  type Listed,
  rankingPage,
  ref,
  rows,
  searchPage,
  storeAnime,
  storedAnime,
} from './fake-mal';

afterEach(() => vi.restoreAllMocks());

const ids = (body: Listed): number[] => body.data.map((entry: { mal_id: number }) => entry.mal_id);

describe('the pages of a list', () => {
  const lists: [string, (url: URL) => string | null][] = [
    ['/v4/anime?q=title', (url) => searchPage('anime', rows(180), url)],
    ['/v4/manga?q=title', (url) => searchPage('manga', rows(180), url)],
    ['/v4/top/anime?filter=bypopularity', (url) => rankingPage('anime', rows(180), url)],
    ['/v4/characters?q=name', (url) => charactersPage(rows(180), url)],
  ];
  it.each(lists.flatMap(([path, serve]) => [25, 20].map((limit) => ({ path, serve, limit }))))(
    'five of $limit of $path are the entries of /v1, in its order, once each',
    async ({ path, serve, limit }) => {
      fakeMal(serve);
      const { get } = instance();
      const seen: number[] = [];
      for (let page = 1; page <= 5; page += 1) {
        const { body } = await get(`${path}&limit=${limit}&page=${page}`);
        expect(body.pagination).toMatchObject({ current_page: page, has_next_page: true });
        expect(body.pagination.items).toMatchObject({ count: limit, per_page: limit });
        seen.push(...ids(body));
      }
      const own: number[] = [];
      for (let page = 1; page <= 3; page += 1) {
        const { text } = await get(`${path.replace('/v4', '/v1')}&page=${page}`);
        own.push(...JSON.parse(text).data.map((entry: { malId: number }) => entry.malId));
      }
      expect(seen).toEqual(own.slice(0, 5 * limit));
      expect(new Set(seen).size).toBe(5 * limit);
    },
  );

  // Seen on 2026-12-29: 92, on place 47 of the first page of "gundam", is also on place 2 of the second.
  it('an entry MyAnimeList repeats on its next page is answered once, and the pages after keep their place', async () => {
    const all = rows(180);
    all[51] = all[46];
    fakeMal((url) => searchPage('anime', all, url));
    const { get } = instance();
    const seen: number[] = [];
    for (let page = 1; page <= 4; page += 1) seen.push(...ids((await get(`/v4/anime?q=title&page=${page}`)).body));
    expect(seen).toEqual(rows(100).flatMap(({ id }) => (id === 52 ? [] : [id])));
  });

  it('says the least the list has while it goes on, and exactly how long it is at its end', async () => {
    fakeMal((url) => searchPage('anime', rows(180), url));
    const { get } = instance();
    // The pager links four pages of 50, so there are 151 at least.
    expect((await get('/v4/anime?q=title')).body.pagination).toEqual({
      last_visible_page: 7,
      has_next_page: true,
      current_page: 1,
      items: { count: 25, total: 151, per_page: 25 },
    });
    expect((await get('/v4/anime?q=title&page=8')).body.pagination).toEqual({
      last_visible_page: 8,
      has_next_page: false,
      current_page: 8,
      items: { count: 5, total: 180, per_page: 25 },
    });
  });

  it('with no pager to read, there is one page more than this one', async () => {
    fakeMal((url) => rankingPage('anime', rows(180), url));
    const { body } = await instance().get('/v4/top/anime?limit=20&page=2');
    expect(body.pagination).toMatchObject({ last_visible_page: 3, items: { count: 20, total: 50 } });
  });

  it('answers an empty list for no match and for a page past the end', async () => {
    fakeMal((url) => searchPage('anime', url.searchParams.get('q') === 'none' ? [] : rows(10), url));
    const { get } = instance();
    const empty = { last_visible_page: 1, has_next_page: false, items: { count: 0, total: 0, per_page: 25 } };
    expect((await get('/v4/anime?q=none')).body).toMatchObject({ pagination: empty, data: [] });
    expect((await get('/v4/anime?q=title&page=9')).body).toMatchObject({
      pagination: { has_next_page: false },
      data: [],
    });
  });
});

/** A stored row with no more than what its list needs. */
const storedAs = (DB: D1Database, table: string, id: number) => {
  const payload = {
    ...storedAnime(id),
    name: 'Name',
    published: { from: null, to: null, string: null },
    authors: [],
    serializations: [],
  };
  const name = table === 'anime' || table === 'manga' ? 'title' : 'name';
  return DB.prepare(
    `INSERT INTO ${table}(mal_id, ${name}, payload_json, fetched_at, parser_version) VALUES (?, 'x', ?, 'x', 'x')`,
  )
    .bind(id, JSON.stringify(payload))
    .run();
};

describe('the whole catalogue', () => {
  it('comes by id out of what is stored, and asks MyAnimeList for nothing', async () => {
    const asked = fakeMal(() => null);
    const { DB, get } = instance();
    for (const id of [30, 1, 21, 5, 7]) await storeAnime(DB, storedAnime(id));
    const first = await get('/v4/anime?limit=2');
    expect(ids(first.body)).toEqual([1, 5]);
    expect(first.body.pagination).toMatchObject({ last_visible_page: 2, has_next_page: true, items: { total: 3 } });
    const last = await get('/v4/anime?limit=2&page=3&unapproved');
    expect(ids(last.body)).toEqual([30]);
    expect(last.body.pagination).toMatchObject({ last_visible_page: 3, has_next_page: false, items: { total: 5 } });
    expect(asked).toEqual([]);
  });

  it('has its real total and any page of it once the daily count is stored', async () => {
    const { DB, get } = instance();
    const stored = [1, 5, 999, 1000, 1001, 3500, 3501];
    for (const id of stored) await storeAnime(DB, storedAnime(id));
    const count = { countedAt: '2026-12-29T00:23:00.000Z', blocks: { anime: [4, 1, 0, 2] } };
    await new CatalogListRepository(DB).put(CATALOGUE_COUNT_KEY, count, count.countedAt, 'v');
    const seen: number[] = [];
    for (const page of [1, 2, 3, 4]) {
      const { body } = await get(`/v4/anime?limit=2&page=${page}`);
      expect(body.pagination).toMatchObject({ last_visible_page: 4, has_next_page: page < 4, items: { total: 7 } });
      seen.push(...ids(body));
    }
    expect(seen).toEqual(stored);
  });

  it.each(['anime', 'manga', 'characters', 'people'])('of %s answers its last page, however deep', async (kind) => {
    const { DB, get } = instance();
    for (const id of [59_001, 59_002]) await storedAs(DB, kind, id);
    const blocks = { [kind]: [...new Array(59).fill(1000), 2] };
    const count = { countedAt: '2026-12-29T00:23:00.000Z', blocks };
    await new CatalogListRepository(DB).put(CATALOGUE_COUNT_KEY, count, count.countedAt, 'v');
    const { status, body } = await get(`/v4/${kind}?page=2361`);
    expect(status).toBe(200);
    expect(ids(body)).toEqual([59_001, 59_002]);
    expect(body.pagination).toMatchObject({ last_visible_page: 2361, has_next_page: false, items: { total: 59_002 } });
    const past = await get(`/v4/${kind}?page=99999999999999999999`);
    expect([past.status, past.body.data]).toEqual([200, []]);
    expect((await get(`/v4/${kind}?q=name&page=2361`)).status).toBe(400);
  });

  it('is refused past what can be reached with no count', async () => {
    const { status, body } = await instance().get('/v4/anime?page=401');
    expect(status).toBe(400);
    expect(body).toMatchObject({ status: 400, type: 'BadRequestException', error: expect.any(String) });
  });
});

describe('what is asked of MyAnimeList', () => {
  /** The parameters of the one search a request makes. */
  async function asked(path: string): Promise<string> {
    const urls = fakeMal((url) =>
      url.pathname.startsWith('/top')
        ? rankingPage('anime', rows(5), url)
        : searchPage(url.pathname.slice(1, 6) as 'anime', rows(5), url),
    );
    const { status, text } = await instance().get(path);
    expect(status, text).toBe(200);
    const url = new URL(urls[0]);
    for (const name of ['c[]', 'cat', 'q']) url.searchParams.delete(name);
    return `${url.pathname.slice(1)}?${decodeURIComponent(url.searchParams.toString())}`;
  }

  // The values the archive saw the most, and the order Jikan gives each when `sort` is absent: ascending.
  it.each([
    ['/v4/anime?order_by=popularity', 'anime.php?o=7&w=1'],
    ['/v4/anime?order_by=popularity&sort=desc', 'anime.php?o=7&w=2'],
    ['/v4/anime?order_by=rank', 'anime.php?o=3&w=1'],
    ['/v4/anime?order_by=score&sort=desc', 'anime.php?o=3&w=1'],
    ['/v4/anime?order_by=members&sort=desc', 'anime.php?o=7&w=1'],
    ['/v4/anime?order_by=start_date', 'anime.php?o=2&w=2'],
    ['/v4/anime?order_by=mal_id&sort=desc', 'anime.php?o=9&w=1'],
    ['/v4/anime?status=airing', 'anime.php?status=1&o=9&w=2'],
    ['/v4/anime?status=complete&type=tv', 'anime.php?type=1&status=2&o=9&w=2'],
    ['/v4/anime?q=x&status=&type=&order_by=', 'anime.php?'],
    ['/v4/anime?sfw', 'anime.php?genre_ex[]=12&genre_ex[]=49&o=9&w=2'],
    ['/v4/anime?q=x&sfw=false', 'anime.php?'],
    ['/v4/anime?q=x&genres=1,2&genres_exclude=9', 'anime.php?genre[]=1&genre[]=2&genre_ex[]=9'],
    ['/v4/anime?producers=14', 'anime.php?p=14&o=9&w=2'],
    ['/v4/anime?rating=r17&min_score=7', 'anime.php?r=4&score=7&o=9&w=2'],
    ['/v4/anime?letter=a', 'anime.php?letter=A&o=9&w=2'],
    ['/v4/anime?start_date=2024-01-05', 'anime.php?sm=1&sd=5&sy=2024&o=9&w=2'],
    ['/v4/manga?status=hiatus&magazines=2', 'manga.php?status=4&mid=2&o=9&w=2'],
    ['/v4/anime?order_by=favorites&sort=desc', 'topanime.php?type=favorite'],
    ['/v4/top/anime', 'topanime.php?'],
    ['/v4/top/anime?filter=bypopularity', 'topanime.php?type=bypopularity'],
    ['/v4/top/anime?filter=airing', 'topanime.php?type=airing'],
    ['/v4/top/anime?filter=upcoming', 'topanime.php?type=upcoming'],
    ['/v4/top/anime?filter=favorite', 'topanime.php?type=favorite'],
    ['/v4/top/anime?filter=tv', 'topanime.php?type=tv'],
    ['/v4/top/anime?type=movie', 'topanime.php?type=movie'],
    ['/v4/top/anime?type=tv&filter=bypopularity', 'topanime.php?type=bypopularity'],
    ['/v4/top/anime?rating=pg13', 'anime.php?r=3&o=3&w=1'],
    ['/v4/top/anime?rating=g&filter=airing&sfw', 'anime.php?status=1&r=1&genre_ex[]=12&genre_ex[]=49&o=3&w=1'],
    ['/v4/top/anime?type=music', 'anime.php?type=6&o=3&w=1'],
    ['/v4/top/manga?filter=publishing', 'manga.php?status=1&o=3&w=1'],
    ['/v4/top/manga?filter=upcoming', 'manga.php?status=3&o=7&w=1'],
  ])('%s', async (path, expected) => expect(await asked(path)).toBe(expected));
});

describe('the filters MyAnimeList does not have', () => {
  it('a minimum with a fraction, and a maximum', async () => {
    const scores = [7.4, 7.5, 8.1, 9];
    fakeMal((url) =>
      searchPage(
        'anime',
        rows(4, (id) => ({ score: scores[id - 1] })),
        url,
      ),
    );
    const { get } = instance();
    expect(ids((await get('/v4/anime?q=x&min_score=7.5')).body)).toEqual([2, 3, 4]);
    expect(ids((await get('/v4/anime?q=x&min_score=7.5&max_score=8.5')).body)).toEqual([2, 3]);
    expect(ids((await get('/v4/anime?q=x&score=8.1')).body)).toEqual([3]);
  });

  it('is applied to 250 places, and a page past them says so', async () => {
    fakeMal((url) =>
      searchPage(
        'anime',
        rows(400, (id) => ({ score: id % 2 ? 7.6 : 7.1 })),
        url,
      ),
    );
    const { get } = instance();
    const last = await get('/v4/anime?q=x&min_score=7.5&page=5');
    expect(last.body.pagination).toMatchObject({ has_next_page: true, items: { count: 25 } });
    const past = await get('/v4/anime?q=x&min_score=7.5&page=6');
    expect(past.status).toBe(400);
    expect(past.text).toContain('first 250 entries');
  });

  it('an order of Jikan sorts a whole search, and is refused for a longer one', async () => {
    const names = ['Beta', 'alpha', 'Gamma'];
    fakeMal((url) =>
      searchPage(
        'anime',
        url.searchParams.get('q') === 'short' ? rows(3, (id) => ({ title: names[id - 1] })) : rows(300),
        url,
      ),
    );
    const { get } = instance();
    expect(ids((await get('/v4/anime?q=short&order_by=title')).body)).toEqual([2, 1, 3]);
    expect(ids((await get('/v4/anime?q=short&order_by=title&sort=desc&limit=2&page=2')).body)).toEqual([2]);
    expect((await get('/v4/anime?q=long&order_by=title')).status).toBe(400);
    expect((await get('/v4/anime?order_by=title')).status).toBe(400);
  });

  it('sfw on the ranking leaves out the adult titles, and the ones it cannot tell', async () => {
    fakeMal((url) => rankingPage('anime', rows(4), url));
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(1));
    await storeAnime(DB, storedAnime(2, { genres: [ref(12, 'Hentai')], rating: 'Rx - Hentai' }));
    await storeAnime(DB, storedAnime(3, { genres: [ref(49, 'Erotica')] }));
    const { body } = await get('/v4/top/anime?sfw');
    expect(ids(body)).toEqual([1]);
    expect(body.data[0]).toMatchObject({ rank: 1, scored_by: 100 });
  });

  it('characters by favorites, name and id', async () => {
    fakeMal((url) =>
      charactersPage(
        rows(3, (id) => ({ title: ['Bo', 'Ada', 'Cy'][id - 1] })),
        url,
      ),
    );
    const { get } = instance();
    expect(ids((await get('/v4/characters?q=x&order_by=name')).body)).toEqual([2, 1, 3]);
    expect(ids((await get('/v4/characters?q=x&order_by=mal_id&sort=desc')).body)).toEqual([3, 2, 1]);
    expect((await get('/v4/characters?order_by=name&sort=asc')).status).toBe(400);
  });
});

describe('a row and the stored title', () => {
  it('the numbers of the row win, and the rest is the stored one', async () => {
    fakeMal((url) => rankingPage('anime', [{ id: 9, score: 9.1, members: 900 }], url));
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(9, { score: 8, members: 500, episodes: 24, rank: 49, popularity: 43 }));
    const top = (await get('/v4/top/anime')).body.data[0];
    expect(top).toMatchObject({ score: 9.1, members: 900, episodes: 12, rank: 1, popularity: 43, favorites: 7 });
    // The place on another tab is not the title's rank.
    expect((await get('/v4/top/anime?filter=airing')).body.data[0]).toMatchObject({ rank: 49, popularity: 43 });
    expect((await get('/v4/top/anime?filter=bypopularity')).body.data[0]).toMatchObject({ rank: 49, popularity: 1 });
  });
});

describe('a season', () => {
  const card = (id: number, type: number, members: number) =>
    `<div class="js-seasonal-anime js-anime-type-all js-anime-type-${type}"><a href="https://myanimelist.net/anime/${id}/x" class="link-title">Title ${id}</a><span class="js-members">${members}</span><span class="js-start_date">20261003</span></div>`;
  const html = `<html><body><div class="anime-header">TV (New)</div>${card(1, 1, 10)}${card(2, 1, 300)}<div class="anime-header">TV (Continuing)</div>${card(3, 1, 999)}<div class="anime-header">Movie</div>${card(4, 3, 200)}${' '.repeat(600)}</body></html>`;

  it.each([
    ['/v4/seasons/now', [2, 4, 1]],
    ['/v4/seasons/upcoming', [3, 2, 4, 1]],
    ['/v4/seasons/2026/fall', [2, 4, 1]],
    ['/v4/seasons/now?continuing', [3, 2, 4, 1]],
    ['/v4/seasons/now?filter=tv', [2, 1]],
    ['/v4/seasons/now?limit=2&page=2', [1]],
  ])('%s comes by members, every type together', async (path, expected) => {
    fakeMal(() => html);
    expect(ids((await instance().get(path)).body)).toEqual(expected);
  });

  it('sfw and kids read what is stored of each title', async () => {
    fakeMal(() => html);
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(1, { rating: 'Rx - Hentai' }));
    await storeAnime(DB, storedAnime(2, { demographics: [ref(15, 'Kids')] }));
    await storeAnime(DB, storedAnime(4));
    expect(ids((await get('/v4/seasons/now?sfw')).body)).toEqual([2, 4]);
    expect(ids((await get('/v4/seasons/now?kids')).body)).toEqual([2]);
    expect(ids((await get('/v4/seasons/now?kids=false&sfw=true')).body)).toEqual([4]);
  });

  it('the pages are exact, because the season is whole', async () => {
    fakeMal(() => html);
    const { body } = await instance().get('/v4/seasons/now?limit=1');
    expect(body.pagination).toEqual({
      last_visible_page: 3,
      has_next_page: true,
      current_page: 1,
      items: { count: 1, total: 3, per_page: 1 },
    });
  });
});

it('a random anime with sfw is never an adult one', async () => {
  const { DB, get } = instance();
  await storeAnime(DB, storedAnime(1, { rating: 'Rx - Hentai' }));
  expect((await get('/v4/random/anime?sfw')).status).toBe(404);
  expect((await get('/v4/random/anime')).body.data.mal_id).toBe(1);
});
