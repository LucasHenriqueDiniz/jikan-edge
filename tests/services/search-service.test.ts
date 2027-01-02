import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { D1CatalogStore } from '../../src/adapters/d1-catalog-store';
import { USER_SEARCH_PARSER_VERSION } from '../../src/domain/user-search';
import type { CatalogSource } from '../../src/ports/driven/catalog-source.port';
import { ServiceError } from '../../src/services/cacheable';
import { SearchService } from '../../src/services/search.service';

function stubDb() {
  const row = { first: async () => null, run: async () => ({ meta: { changes: 1 }, success: true }) };
  return { prepare: () => ({ bind: () => row, ...row }) } as never;
}

// A byte-real Cowboy Bebop detail page (malId 1) — the same fixture the anime-detail parser is
// tested against, so the mapping is exercised end to end, not against invented markup.
const animeDetailHtml = readFileSync('tests/fixtures/anime/detail-real.html', 'utf8');
const mangaDetailHtml = readFileSync('tests/fixtures/manga/detail-real.html', 'utf8');

// MAL 303-redirects an exact-title search to the entity detail page (confirmed live, see
// docs/pitches/search-exact-match-redirect.md). MalClient follows the redirect, so the body the
// service receives is the detail page and metadata.finalUrl is the detail URL. The old title-string
// marker guard rejected that as UPSTREAM_SUSPICIOUS; landing-URL routing turns it into a match.
describe('anime search that MAL redirects to a detail page', () => {
  it('returns the matched title as a one-entry list instead of 502', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'success' as const,
        value: animeDetailHtml,
        metadata: {
          url,
          finalUrl: 'https://myanimelist.net/anime/1/Cowboy_Bebop',
          status: 200,
          contentType: 'text/html',
          durationMs: 1,
          sizeBytes: animeDetailHtml.length,
        },
      }),
    };
    const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 1 } as never);

    const result = await service.anime('Cowboy Bebop', { page: 1 }, { orderBy: 'start_date', sort: 'desc' }, 'req');
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      malId: 1,
      title: 'Cowboy Bebop',
      url: 'https://myanimelist.net/anime/1/Cowboy_Bebop',
    });
    expect(result.data[0]).toHaveProperty('episodes');
  });
});

describe('manga search that MAL redirects to a detail page', () => {
  it('returns a one-entry list carrying volumes (not episodes) instead of 502', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'success' as const,
        value: mangaDetailHtml,
        metadata: {
          url,
          finalUrl: 'https://myanimelist.net/manga/2/Berserk',
          status: 200,
          contentType: 'text/html',
          durationMs: 1,
          sizeBytes: mangaDetailHtml.length,
        },
      }),
    };
    const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 1 } as never);

    const result = await service.manga('Berserk', { page: 1 }, { orderBy: 'start_date', sort: 'desc' }, 'req');
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      malId: 2,
      title: 'Berserk',
      url: 'https://myanimelist.net/manga/2/Berserk',
    });
    expect(result.data[0]).toHaveProperty('volumes');
    expect(result.data[0]).not.toHaveProperty('episodes');
  });
});

// Some real detail pages the search redirects to cannot be parsed (an independent detail-parser
// gap — the direct /v1/manga/:id route fails on them too). When that happens the search route must
// degrade like the rest of the API — 502 UPSTREAM_SUSPICIOUS — not leak the ParserError as a 500.
describe('a detail redirect whose page cannot be parsed', () => {
  it('answers 502 UPSTREAM_SUSPICIOUS instead of a raw 500', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'success' as const,
        value: `${'<html><body>'.padEnd(600, 'x')}</body></html>`, // no detail markup: parser throws
        metadata: {
          url,
          finalUrl: 'https://myanimelist.net/anime/62322/Lv999_no_Murabito',
          status: 200,
          contentType: 'text/html',
          durationMs: 1,
          sizeBytes: 600,
        },
      }),
    };
    const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 1 } as never);

    await expect(service.anime('Lv999 no Murabito', { page: 1 }, {}, 'req')).rejects.toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      status: 502,
    });
  });
});

// Neither the "User Search Results" list shape nor a single-profile redirect — an upstream page
// this parser has never seen. Before this fix, getHtml's requiredMarkers was `[]`, so classifyHtml
// let it through as `success`, and the raw ParserError from parseUserSearch surfaced as a generic
// 500 INTERNAL_ERROR instead of the 502 UPSTREAM_SUSPICIOUS every other route gives for this case.
describe('user search on an unrecognised page shape', () => {
  it('answers 502 UPSTREAM_SUSPICIOUS instead of a raw 500', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'success' as const,
        value: `${'<html><body>'.padEnd(600, 'x')}</body></html>`,
        metadata: { url, status: 200, contentType: 'text/html', durationMs: 1, sizeBytes: 600 },
      }),
    };
    const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 1 } as never);

    await expect(service.users('nonexistent-shape', 1, 'req')).rejects.toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      status: 502,
    });
  });

  it('still throws ServiceError, not a raw ParserError, so the HTTP layer maps it correctly', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'success' as const,
        value: `${'<html><body>'.padEnd(600, 'x')}</body></html>`,
        metadata: { url, status: 200, contentType: 'text/html', durationMs: 1, sizeBytes: 600 },
      }),
    };
    const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 1 } as never);

    await expect(service.users('nonexistent-shape', 1, 'req')).rejects.toBeInstanceOf(ServiceError);
  });
});

describe('user search redirected to a challenged profile page', () => {
  it('returns the user from the redirect URL with null avatarUrl and joinedAt and a short TTL', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'suspicious' as const,
        reason: 'challenge_or_login',
        metadata: {
          url,
          finalUrl: 'https://myanimelist.net/profile/ZeroCrystal',
          status: 403,
          contentType: 'text/html',
          durationMs: 1,
          sizeBytes: 600,
        },
      }),
    };
    const catalog = new D1CatalogStore(stubDb());
    const service = new SearchService(catalog, source, { catalogTtlSeconds: 3600 } as never);

    const result = await service.users('zerocrysta', 1, 'req');

    expect(result.data).toEqual([
      {
        username: 'ZeroCrystal',
        url: 'https://myanimelist.net/profile/ZeroCrystal',
        avatarUrl: null,
        joinedAt: null,
      },
    ]);
    expect(result.ttlSeconds).toBe(60);
    expect(await catalog.catalogLists.get('catalog:search:users:zerocrysta:page:1')).toBeNull();
  });

  it('still throws 502 UPSTREAM_SUSPICIOUS when the challenge is not on a profile redirect', async () => {
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'suspicious' as const,
        reason: 'challenge_or_login',
        metadata: {
          url,
          finalUrl: 'https://myanimelist.net/users.php?q=ZeroCrystal',
          status: 403,
          contentType: 'text/html',
          durationMs: 1,
          sizeBytes: 600,
        },
      }),
    };
    const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 3600 } as never);

    await expect(service.users('ZeroCrystal', 1, 'req')).rejects.toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      status: 502,
    });
  });

  it('keeps an existing stale cached result instead of replacing it with null fields', async () => {
    const cached = [
      {
        username: 'ZeroCrystal',
        url: 'https://myanimelist.net/profile/ZeroCrystal',
        avatarUrl: 'https://cdn.myanimelist.net/images/userimages/1.jpg',
        joinedAt: 'Jan 1, 2020',
      },
    ];
    const source: CatalogSource = {
      getHtml: async (url: string) => ({
        kind: 'suspicious' as const,
        reason: 'challenge_or_login',
        metadata: {
          url,
          finalUrl: 'https://myanimelist.net/profile/ZeroCrystal',
          status: 403,
          contentType: 'text/html',
          durationMs: 1,
          sizeBytes: 600,
        },
      }),
    };
    const db = stubDb();
    const store = new D1CatalogStore(db);
    const cacheEntry = {
      resourceKey: 'catalog:search:users:zerocrystal:page:1',
      fetchedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2026-12-01T01:00:00.000Z',
      sourceStatus: 'success' as const,
      parserVersion: USER_SEARCH_PARSER_VERSION,
    };
    const fakeCatalog = {
      catalogLists: {
        get: async <T>(key: string) => (key === cacheEntry.resourceKey ? (cached as T) : null),
        put: async () => {},
      },
      cacheEntries: {
        get: async (key: string) => (key === cacheEntry.resourceKey ? cacheEntry : null),
        put: async () => {},
        isFresh: () => false,
        recordFailedRefresh: async () => {},
      },
      refreshLeases: {
        acquire: async () => true,
        release: async () => {},
      },
    };
    Object.assign(store, fakeCatalog);
    const service = new SearchService(store, source, { catalogTtlSeconds: 3600 } as never);

    const result = await service.users('ZeroCrystal', 1, 'req');

    expect(result.data).toEqual(cached);
    expect(result.stale).toBe(true);
    expect(result.refreshFailed).toBe(true);
  });
});

describe('the length of a search', () => {
  const asked: string[] = [];
  const source: CatalogSource = {
    getHtml: async (url: string) => {
      asked.push(new URL(url).searchParams.get('q') ?? '');
      return {
        kind: 'not_found' as const,
        metadata: { url, status: 404, contentType: 'text/html', durationMs: 1, sizeBytes: 600 },
      };
    },
  };
  const service = new SearchService(new D1CatalogStore(stubDb()), source, { catalogTtlSeconds: 1 } as never);
  const searches: [string, (q: string) => Promise<unknown>][] = [
    ['anime', async (q) => service.anime(q, { page: 1 }, {}, 'req')],
    ['manga', async (q) => service.manga(q, { page: 1 }, {}, 'req')],
    ['characters', async (q) => service.characters(q, 1, 'req')],
    ['people', async (q) => service.people(q, 1, 'req')],
    ['users', async (q) => service.users(q, 1, 'req')],
  ];

  it.each(searches)('of %s goes up to the 100 characters MyAnimeList takes', async (_name, search) => {
    asked.length = 0;

    // What MyAnimeList finds does not matter here, only whether it was asked.
    await search('a'.repeat(100)).catch(() => {});
    await expect(search('a'.repeat(101))).rejects.toMatchObject({
      code: 'INVALID_QUERY',
      status: 400,
      message: 'Query parameter "q" is required and must be 1-100 characters.',
    });

    expect(asked).toEqual(['a'.repeat(100)]);
  });
});
