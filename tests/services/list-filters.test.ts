import { describe, expect, it } from 'vitest';
import type { RuntimeConfig } from '../../src/config/env';
import { TOP_ANIME_PARSER_VERSION } from '../../src/domain/anime';
import { TOP_MANGA_PARSER_VERSION } from '../../src/domain/manga';
import { ANIME_SEARCH_PARSER_VERSION } from '../../src/domain/search';
import type { CatalogSource } from '../../src/ports/driven/catalog-source.port';
import type { CatalogStore } from '../../src/ports/driven/catalog-store.port';
import { AnimeService } from '../../src/services/anime.service';
import { MangaService } from '../../src/services/manga.service';
import { SearchService } from '../../src/services/search.service';

type Row = { malId: number; type: string | null; score?: number | null };

/** The pages of MyAnimeList, all saved and fresh; `read` says which ones a request looked at. */
function saved(parserVersion: string, pages: Record<string, Row[]>) {
  const read: string[] = [];
  const store = {
    cacheEntries: {
      get: async (resourceKey: string) => ({
        resourceKey,
        fetchedAt: '2026-12-24T12:00:00.000Z',
        expiresAt: '2999-01-01T00:00:00.000Z',
        sourceStatus: 'success',
        parserVersion,
      }),
      isFresh: () => true,
    },
    catalogLists: {
      get: async (key: string) => {
        read.push(key);
        return pages[key] ?? [];
      },
    },
  } as unknown as CatalogStore;
  const source = {
    getHtml: async (url: string) => {
      throw new Error(`MyAnimeList was asked for ${url}`);
    },
  } as unknown as CatalogSource;
  return { read, args: [store, source, {} as RuntimeConfig] as const };
}

/** Rows numbered from `first`, whose types repeat in the order given. */
const rows = (first: number, count: number, types: string[]): Row[] =>
  Array.from({ length: count }, (_, index) => ({ malId: first + index, type: types[index % types.length] }));
const ids = (answer: { data: { malId: number }[] }) => answer.data.map((entry) => entry.malId);

describe('the type of a ranking', () => {
  const pages = {
    'catalog:top:anime:page:1': rows(1, 50, ['TV']),
    'catalog:top:anime:page:1:tv': rows(1000, 50, ['TV']),
    'catalog:top:anime:page:1:airing': rows(1, 50, ['TV', 'ONA', 'Special', 'TV Special', 'Movie']),
    'catalog:top:anime:page:2:airing': rows(51, 30, ['TV', 'ONA']),
  };
  const anime = () => {
    const { read, args } = saved(TOP_ANIME_PARSER_VERSION, pages);
    return { read, service: new AnimeService(...args) };
  };

  it("alone is MyAnimeList's own tab, at any page", async () => {
    const { read, service } = anime();

    expect(ids(await service.topAnime({ page: 1, limit: 2 }, { type: 'TV' }, 'r'))).toEqual([1000, 1001]);
    expect(read).toEqual(['catalog:top:anime:page:1:tv']);
  });

  it('is still one when it is written twice', async () => {
    const { read, service } = anime();

    expect(ids(await service.topAnime({ page: 1, limit: 2 }, { type: 'tv,TV' }, 'r'))).toEqual([1000, 1001]);
    expect(read).toEqual(['catalog:top:anime:page:1:tv']);
  });

  it('with a filter is picked out of that tab, in its order', async () => {
    const { read, service } = anime();

    const answer = await service.topAnime({ page: 2, limit: 8 }, { filter: 'airing', type: 'tv' }, 'r');

    // TV is every fifth row of the first page, ten in all, and every second one of the second page.
    expect(ids(answer)).toEqual([41, 46, 51, 53, 55, 57, 59, 61]);
    expect(answer).toMatchObject({ perPage: 8, hasNextPage: true });
    expect(read).toEqual(['catalog:top:anime:page:1:airing', 'catalog:top:anime:page:2:airing']);
  });

  it('counts a TV special as a special, as the tab of specials does', async () => {
    const answer = await anime().service.topAnime({ page: 1, limit: 4 }, { filter: 'airing', type: 'special' }, 'r');

    expect(ids(answer)).toEqual([3, 4, 8, 9]);
  });

  it('can be several, with or without a filter', async () => {
    const { read, service } = anime();

    expect(ids(await service.topAnime({ page: 1, limit: 3 }, { filter: 'airing', type: 'movie, ona' }, 'r'))).toEqual([
      2, 5, 7,
    ]);
    await service.topAnime({ page: 1, limit: 3 }, { type: 'tv,movie' }, 'r');
    expect(read).toEqual(['catalog:top:anime:page:1:airing', 'catalog:top:anime:page:1']);
  });

  it.each(['music', 'tv_special', 'constructor', 'tv,', 'tv,bogus'])('refuses %j', async (type) => {
    await expect(anime().service.topAnime({ page: 1 }, { type }, 'r')).rejects.toThrow(
      '"type" must be one or more of: tv, movie, ova, special, ona.',
    );
  });

  it('uses the names Jikan gives to the manga tabs', async () => {
    const { read, args } = saved(TOP_MANGA_PARSER_VERSION, {});
    const service = new MangaService(...args);

    for (const type of ['manga', 'novel', 'lightnovel', 'oneshot', 'doujin', 'manhwa', 'manhua'])
      await service.topManga({ page: 1 }, { type }, 'r');

    expect(read.map((key) => key.split(':').at(-1))).toEqual([
      'manga',
      'novels',
      'lightnovels',
      'oneshots',
      'doujin',
      'manhwa',
      'manhua',
    ]);
  });
});

describe('the filters the search page does not have', () => {
  const scored = (first: number, scores: (number | null)[], type = 'TV'): Row[] =>
    scores.map((score, index) => ({ malId: first + index, type, score }));
  const search = (pages: Record<string, Row[]> = {}) => {
    const { read, args } = saved(ANIME_SEARCH_PARSER_VERSION, pages);
    return { read, service: new SearchService(...args) };
  };

  it('takes one type to MyAnimeList, with the cache key it had', async () => {
    const { read, service } = search();

    await service.anime('love', { page: 2 }, { type: 'TV' }, 'r');

    expect(read).toEqual(['catalog:search:anime:love:page:2:type=1']);
  });

  it('picks several types out of the results, in their order', async () => {
    const { read, service } = search({
      'catalog:search:anime:love:page:1': rows(1, 50, ['TV', 'Music', 'Movie', null as unknown as string]),
    });

    expect(ids(await service.anime('love', { page: 1, limit: 4 }, { type: 'movie,tv' }, 'r'))).toEqual([1, 3, 5, 7]);
    expect(read).toEqual(['catalog:search:anime:love:page:1']);
  });

  it('refuses several types with nothing else, which MyAnimeList answers with nothing', async () => {
    await expect(search().service.anime(undefined, { page: 1 }, { type: 'tv,movie' }, 'r')).rejects.toMatchObject({
      code: 'INVALID_QUERY',
    });
    for (const type of ['tv,bogus', 'tv,,movie'])
      await expect(search().service.anime(undefined, { page: 1 }, { type }, 'r')).rejects.toMatchObject({
        code: 'INVALID_FILTER',
      });
  });

  it('leaves out what scores more than the maximum, and what has no score', async () => {
    const { read, service } = search({
      'catalog:search:anime::page:1:score=1&o=7&w=1': scored(1, [9, 7.5, null, 7.51, 6]),
    });

    const answer = await service.anime(undefined, { page: 1 }, { maxScore: '7.5', orderBy: 'members' }, 'r');

    expect(ids(answer)).toEqual([2, 5]);
    expect(read).toEqual(['catalog:search:anime::page:1:score=1&o=7&w=1']);
  });

  it('reads only the page asked for when the scores ascend, and ends at the maximum', async () => {
    const { read, service } = search({
      'catalog:search:anime::page:3:score=5&o=3&w=2': [
        ...scored(101, Array(30).fill(6)),
        ...scored(131, Array(20).fill(8)),
      ],
    });
    const filters = { maxScore: '7', minScore: '5', orderBy: 'score', sort: 'asc' };

    const answer = await service.anime(undefined, { page: 5, limit: 25 }, filters, 'r');

    expect(answer).toMatchObject({ hasNextPage: true });
    expect(ids(answer)[0]).toBe(101);
    expect(ids(await service.anime(undefined, { page: 6, limit: 25 }, filters, 'r'))).toEqual([
      126, 127, 128, 129, 130,
    ]);
    expect(read).toEqual(Array(2).fill('catalog:search:anime::page:3:score=5&o=3&w=2'));
  });

  it('stops at 250 places when nothing matches', async () => {
    const full = Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`catalog:search:anime:love:page:${index + 1}`, rows(1, 50, ['TV'])]),
    );
    const { read, service } = search(full);

    expect(await service.anime('love', { page: 1 }, { type: 'cm,pv' }, 'r')).toMatchObject({
      data: [],
      hasNextPage: false,
      truncatedAt: 250,
    });
    expect(read).toHaveLength(5);
  });

  it.each([
    [{ maxScore: '7', orderBy: 'score' }, /needs "sort=asc"/],
    [{ maxScore: '7', orderBy: 'score', sort: 'desc' }, /needs "sort=asc"/],
    [{ maxScore: '7', orderBy: 'score', sort: 'up' }, /"sort" must be/],
    [{ maxScore: '5', minScore: '6', orderBy: 'members' }, /lower than the minimum/],
    [{ maxScore: '0' }, /from 1 to 10/],
    [{ maxScore: '11' }, /from 1 to 10/],
    [{ maxScore: '7.555' }, /from 1 to 10/],
    [{ maxScore: 'seven' }, /from 1 to 10/],
  ])('refuses %j', async (filters, message) => {
    await expect(search().service.anime('love', { page: 1 }, filters, 'r')).rejects.toThrow(message);
  });
});
