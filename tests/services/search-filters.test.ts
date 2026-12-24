import { describe, expect, it } from 'vitest';
import type { CatalogSource } from '../../src/ports/driven/catalog-source.port';
import { SearchService } from '../../src/services/search.service';
import { D1CatalogStore } from '../../src/adapters/d1-catalog-store';

// The filter-to-URL mapping is private, so it is observed where it becomes visible: the URL handed
// to the source client. The stub records it and then fails, which is enough — nothing past the
// fetch matters here. A validation error happens *before* any fetch, so it propagates untouched,
// which is what lets the same helper assert both mappings and refusals.
async function params(filters: Record<string, string>): Promise<URLSearchParams> {
  let seen: string | null = null;
  const source: CatalogSource = {
    getHtml: async (url: string) => {
      seen = url;
      throw new Error('stop after recording the URL');
    },
  };
  const row = { first: async () => null, run: async () => ({ meta: { changes: 1 }, success: true }) };
  const db = { prepare: () => ({ bind: () => row, ...row }) };
  const service = new SearchService(new D1CatalogStore(db as never), source, { catalogTtlSeconds: 1 } as never);

  try {
    await service.anime('naruto', { page: 1 }, filters, 'req');
  } catch (error) {
    if (seen === null) throw error; // never reached the fetch: a rejected filter
  }
  return new URL(seen as unknown as string).searchParams;
}

describe('genres and magazines', () => {
  // MAL ANDs multiple ids rather than ORing them: on "love", genre 12 returns 16 results and genre
  // 49 returns 3, but both together return 0.
  it('sends one genre[] per id, which MyAnimeList treats as "must have all"', async () => {
    const q = await params({ genres: '1,46' });
    expect(q.getAll('genre[]')).toEqual(['1', '46']);
  });

  // `1abc` and `1.5` used to be read as genre 1.
  it.each(['action', '1abc', '1.5', '1e2', '-1', '0', '1,,2', '1,2x', '99999999999999999999'])(
    'refuses %j as a genre list',
    async (genres) => {
      await expect(params({ genres })).rejects.toThrow(/positive genre ids/);
    },
  );

  it('still takes a genre list with spaces after the commas', async () => {
    expect((await params({ genres: '1, 46' })).getAll('genre[]')).toEqual(['1', '46']);
  });

  it('sends the one magazine id', async () => {
    expect((await mangaParams({ magazines: '83' })).get('mid')).toBe('83');
  });

  it.each(['1abc', '1.5', 'jump', '0', '1,2'])('refuses %j as a magazine', async (magazines) => {
    await expect(mangaParams({ magazines })).rejects.toThrow(/single positive magazine id/);
  });

  // `gx=1` was shipped and withdrawn on 2026-07-30: with it set, 16 of 18 results were the same entries
  // the plain filter returns. `genre_ex[]` is the one MyAnimeList honours.
  it('excludes with genre_ex[], one per id, next to the genres asked for', async () => {
    const q = await params({ genres: '1', genresExclude: '8, 12' });
    expect(q.getAll('genre[]')).toEqual(['1']);
    expect(q.getAll('genre_ex[]')).toEqual(['8', '12']);
    expect(q.get('gx')).toBeNull();
    expect((await mangaParams({ genresExclude: '22' })).getAll('genre_ex[]')).toEqual(['22']);
  });

  it.each(['action', '1abc', '0', '1,,2'])('refuses %j as a list of genres to exclude', async (genresExclude) => {
    await expect(params({ genresExclude })).rejects.toThrow(/"genres_exclude" must be .* genre ids/);
  });

  it('sends the one producer id, for anime only', async () => {
    expect((await params({ producers: '569' })).get('p')).toBe('569');
    expect((await params({})).get('p')).toBeNull();
    await expect(mangaParams({ producers: '569' })).rejects.toThrow(/only applies to anime/);
  });

  it.each(['569,14', '569abc', 'mappa', '0'])('refuses %j as a producer', async (producers) => {
    await expect(params({ producers })).rejects.toThrow(/single positive producer id/);
  });
});

describe('sfw', () => {
  it.each(['', 'true', 'TRUE'])('excludes the Hentai genre with %j, on both media', async (sfw) => {
    expect((await params({ sfw })).getAll('genre_ex[]')).toEqual(['12']);
    expect((await mangaParams({ sfw })).getAll('genre_ex[]')).toEqual(['12']);
  });

  it('excludes nothing with false, or when it is absent', async () => {
    expect((await params({ sfw: 'false' })).has('genre_ex[]')).toBe(false);
    expect((await params({})).has('genre_ex[]')).toBe(false);
  });

  it('adds to the genres already excluded, once', async () => {
    expect((await params({ sfw: 'true', genresExclude: '12,8' })).getAll('genre_ex[]')).toEqual(['12', '8']);
  });

  it('refuses anything else', async () => {
    await expect(params({ sfw: '1' })).rejects.toThrow(/"sfw" must be "true" or "false"/);
  });
});

// Popularity is the place in the members ranking: number 1 has the most members.
describe('order_by=popularity', () => {
  it.each([
    [undefined, '1'],
    ['asc', '1'],
    ['desc', '2'],
  ])('with sort=%s sorts members with w=%s', async (sort, w) => {
    const q = await params({ orderBy: 'popularity', ...(sort ? { sort } : {}) });
    expect([q.get('o'), q.get('w')]).toEqual(['7', w]);
  });

  it.each([
    [undefined, '1'],
    ['desc', '1'],
    ['asc', '2'],
  ])('leaves order_by=members as it was with sort=%s', async (sort, w) => {
    const q = await params({ orderBy: 'members', ...(sort ? { sort } : {}) });
    expect([q.get('o'), q.get('w')]).toEqual(['7', w]);
  });
});

describe('date filters', () => {
  // MAL's advanced search splits each bound into three selects, month first: sm/sd/sy for the
  // start bound, em/ed/ey for the end one.
  it('maps YYYY-MM-DD onto the three selects MAL uses, in the right order', async () => {
    const q = await params({ startDate: '2015-01-02', endDate: '2020-12-31' });
    expect([q.get('sm'), q.get('sd'), q.get('sy')]).toEqual(['1', '2', '2015']);
    expect([q.get('em'), q.get('ed'), q.get('ey')]).toEqual(['12', '31', '2020']);
  });

  it("drops the leading zero, which is not what MAL's option values look like", async () => {
    const q = await params({ startDate: '2015-01-05' });
    expect(q.get('sm')).toBe('1');
    expect(q.get('sd')).toBe('5');
  });

  it('sends nothing when neither bound is given', async () => {
    const q = await params({});
    for (const key of ['sm', 'sd', 'sy', 'em', 'ed', 'ey']) expect(q.get(key)).toBeNull();
  });

  it.each(['2015', '2015-1-2', '15-01-02', 'yesterday', '2015/01/02'])(
    'refuses %j rather than guessing at it',
    async (value) => {
      await expect(params({ startDate: value })).rejects.toThrow(/YYYY-MM-DD/);
    },
  );

  it('refuses a date that could never exist', async () => {
    await expect(params({ startDate: '2015-13-01' })).rejects.toThrow(/not a real date/);
    await expect(params({ endDate: '2015-01-32' })).rejects.toThrow(/not a real date/);
  });

  // MAL drops a filter with an impossible date, so `start_date=2020-02-30` answered every result.
  it.each(['2020-02-30', '2021-02-29', '2020-04-31', '2020-00-10', '2020-01-00'])(
    'refuses %s, a day its month does not have',
    async (value) => {
      await expect(params({ startDate: value })).rejects.toThrow(/"start_date" is not a real date/);
      await expect(params({ endDate: value })).rejects.toThrow(/"end_date" is not a real date/);
    },
  );

  it('takes the last day of February in a leap year', async () => {
    const q = await params({ startDate: '2020-02-29' });
    expect([q.get('sm'), q.get('sd'), q.get('sy')]).toEqual(['2', '29', '2020']);
  });
});

// The same recorder for manga search, whose type and status vocabularies differ.
async function mangaParams(filters: Record<string, string>): Promise<URLSearchParams> {
  let seen: string | null = null;
  const source: CatalogSource = {
    getHtml: async (url: string) => {
      seen = url;
      throw new Error('stop after recording the URL');
    },
  };
  const row = { first: async () => null, run: async () => ({ meta: { changes: 1 }, success: true }) };
  const db = { prepare: () => ({ bind: () => row, ...row }) };
  const service = new SearchService(new D1CatalogStore(db as never), source, { catalogTtlSeconds: 1 } as never);
  try {
    await service.manga('sword', { page: 1 }, filters, 'req');
  } catch (error) {
    if (seen === null) throw error;
  }
  return new URL(seen as unknown as string).searchParams;
}

// Each code is the search form's own <option> value, confirmed 2026-10-11 by the type column of the
// results (anime 7 → only CM, 8 → only PV, 9 → only TV Special; manga 2 → only Light Novel, 8 → only
// Novel).
describe('type and status codes', () => {
  it('maps the three anime types that were missing', async () => {
    expect((await params({ type: 'cm' })).get('type')).toBe('7');
    expect((await params({ type: 'pv' })).get('type')).toBe('8');
    expect((await params({ type: 'tv_special' })).get('type')).toBe('9');
  });

  // `novel` used to be sent as 2, which is MAL's Light Novel.
  it('sends novel as Novel and lightnovel as Light Novel', async () => {
    expect((await mangaParams({ type: 'novel' })).get('type')).toBe('8');
    expect((await mangaParams({ type: 'lightnovel' })).get('type')).toBe('2');
  });

  it('maps the two statuses only manga has', async () => {
    expect((await mangaParams({ status: 'hiatus' })).get('status')).toBe('4');
    expect((await mangaParams({ status: 'discontinued' })).get('status')).toBe('5');
  });

  it('refuses them on anime, which has no such status', async () => {
    await expect(params({ status: 'hiatus' })).rejects.toThrow(/status/);
  });

  // Every JavaScript object answers to these names, so the lookup found something and the filter went to
  // MAL as the text of a function. MAL ignored it and answered unfiltered.
  it.each(['constructor', '__proto__'])('refuses %s, a name inherited by every object', async (name) => {
    await expect(params({ type: name })).rejects.toThrow('Invalid "type"; allowed: tv, ');
    await expect(params({ status: name })).rejects.toThrow('Invalid "status"; allowed: airing, ');
    await expect(params({ rating: name })).rejects.toThrow('Invalid "rating"; allowed: g, ');
    await expect(params({ orderBy: name })).rejects.toThrow('Invalid "order_by"; allowed: start_date, ');
    await expect(mangaParams({ type: name })).rejects.toThrow('Invalid "type"; allowed: manga, ');
    await expect(mangaParams({ status: name })).rejects.toThrow('Invalid "status"; allowed: airing, ');
  });
});
