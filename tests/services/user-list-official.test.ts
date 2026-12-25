import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from '../../src/config/env';
import { LIST_PARSER_VERSION, type MediaType, type UserMediaListEntry } from '../../src/domain/list-entry';
import type { UserStatistics } from '../../src/domain/user';
import type { CatalogSource, SourceResult } from '../../src/ports/driven/catalog-source.port';
import type { CacheEntry, CatalogStore } from '../../src/ports/driven/catalog-store.port';
import type { UserListPages, UserListSource } from '../../src/ports/driven/user-list-source.port';
import { ServiceError } from '../../src/services/cacheable';
import { listRefreshLeaseSeconds, UserService } from '../../src/services/user.service';

// The list routes with MyAnimeList's official API in front of the list pages, built from the ports alone.
// Since 2026-12-07 the list pages answer a Worker with a bot challenge; the API is what refreshes a list
// when the Worker has a client id, and the list pages stay the fallback and the only source without one.

const config: RuntimeConfig = {
  profileTtlSeconds: 60,
  listTtlSeconds: 7_200,
  animeTtlSeconds: 60,
  finishedTtlSeconds: 60,
  catalogTtlSeconds: 60,
  sourceTimeoutMs: 1_000,
  maxUpstreamBytes: 5_000_000,
  malUserAgent: 'test',
};
const LIST_KEY = 'user:xinil:anime-list';
const officialAnime = JSON.parse(readFileSync('tests/fixtures/users/official-animelist.json', 'utf8')) as {
  data: unknown[];
};
const modernAnimePage = readFileSync('tests/fixtures/users/anime-list-modern.html', 'utf8');
const challengePage = readFileSync('tests/fixtures/users/aws-waf-challenge.html', 'utf8');

function storedEntry(malId: number, title: string): UserMediaListEntry {
  return {
    username: 'xinil',
    mediaType: 'anime',
    malId,
    title,
    imageUrl: null,
    status: 'completed',
    score: 8,
    progress: 12,
    total: 12,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    fetchedAt: '2026-12-02T15:02:00.000Z',
  };
}

function statistics(animeTotal: number): UserStatistics {
  return { anime: { totalEntries: animeTotal }, manga: { totalEntries: 0 } } as unknown as UserStatistics;
}

/** The store port over maps: the cache row, the lease and the users' lists, nothing else. */
function inMemoryStore(
  seed: { list?: UserMediaListEntry[]; cache?: CacheEntry; stats?: UserStatistics; profileFetchedAt?: string } = {},
) {
  const lists = new Map<string, UserMediaListEntry[]>(seed.list ? [['xinil:anime', seed.list]] : []);
  const cacheEntries = new Map<string, CacheEntry>(seed.cache ? [[seed.cache.resourceKey, seed.cache]] : []);
  const held = new Set<string>();
  const store = {
    cacheEntries: {
      async get(key: string) {
        return cacheEntries.get(key) ?? null;
      },
      async put(entry: CacheEntry) {
        cacheEntries.set(entry.resourceKey, entry);
      },
      isFresh(entry: CacheEntry) {
        return Date.parse(entry.expiresAt) > Date.now();
      },
      async recordFailedRefresh(key: string, fetchedAt: string, expiresAt: string) {
        const entry = cacheEntries.get(key);
        if (entry && entry.fetchedAt === fetchedAt)
          cacheEntries.set(key, { ...entry, expiresAt, sourceStatus: 'refresh_failed' });
      },
    },
    refreshLeases: {
      async acquire(key: string) {
        if (held.has(key)) return false;
        held.add(key);
        return true;
      },
      async release(key: string) {
        held.delete(key);
      },
    },
    users: {
      // The profile the counter came with; fetched just now unless the test says otherwise.
      async getProfile() {
        return seed.stats ? { fetchedAt: seed.profileFetchedAt ?? new Date().toISOString() } : null;
      },
      async getStatistics() {
        return seed.stats ?? null;
      },
      async replaceList(key: string, mediaType: MediaType, entries: UserMediaListEntry[]) {
        lists.set(`${key}:${mediaType}`, entries);
      },
      async listEntries(key: string, mediaType: MediaType, page: number, limit: number) {
        // `ORDER BY title`, which SQLite compares byte by byte.
        const all = [...(lists.get(`${key}:${mediaType}`) ?? [])].sort((a, b) => (a.title < b.title ? -1 : 1));
        return { entries: all.slice((page - 1) * limit, page * limit), total: all.length };
      },
    },
  } as unknown as CatalogStore;
  return { store, cacheEntries, lists };
}

/**
 * The list pages, answering every URL with the same page and counting the calls. `challenged` answers as
 * MalClient classifies AWS WAF's `202` since 2026-12-07.
 */
function listPages(page: string, challenged = false) {
  const urls: string[] = [];
  const source: CatalogSource = {
    async getHtml(url) {
      urls.push(url);
      const metadata = { url, status: challenged ? 202 : 200, contentType: 'text/html', durationMs: 1, sizeBytes: 1 };
      if (challenged) return { kind: 'suspicious', reason: 'challenge_or_login', metadata };
      return { kind: 'success', value: page, metadata };
    },
  };
  return { source, urls };
}

const metadata = {
  url: 'https://api.myanimelist.net/v2/users/Xinil/animelist',
  status: 200,
  contentType: 'application/json',
  durationMs: 1,
  sizeBytes: 1,
};

function official(answer: SourceResult<UserListPages> | Error) {
  const calls: { username: string; mediaType: MediaType; maxEntries: number }[] = [];
  const source: UserListSource = {
    async getUserList(username, mediaType, maxEntries) {
      calls.push({ username, mediaType, maxEntries });
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { source, calls };
}

const listOf = (items: unknown[], pages = 1, truncated = false): SourceResult<UserListPages> => ({
  kind: 'success',
  value: { items, pages, truncated },
  metadata,
});
const refused = (kind: 'not_found' | 'private' | 'rate_limited' | 'suspicious' | 'upstream_error' | 'timeout') =>
  ({ kind, reason: 'test', metadata: { ...metadata, status: 403 } }) as SourceResult<UserListPages>;

/** A copy stored on 2026-12-02 and never refreshed since: expired, outside the revalidate window. */
const staleCache: CacheEntry = {
  resourceKey: LIST_KEY,
  fetchedAt: '2026-12-02T15:02:00.000Z',
  expiresAt: '2026-12-02T17:02:00.000Z',
  sourceStatus: 'success',
  parserVersion: LIST_PARSER_VERSION,
};

afterEach(() => vi.restoreAllMocks());

describe('user lists without a client id', () => {
  it('read the list pages, as before the official API', async () => {
    const { store } = inMemoryStore();
    const pages = listPages(modernAnimePage);
    const service = new UserService(store, pages.source, config);

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(pages.urls).toEqual(['https://myanimelist.net/animelist/Xinil?status=7']);
    expect(result.data.total).toBe(3);
    expect(result).toMatchObject({ cached: false, stale: false, refreshFailed: false });
  });

  it('serve the stored copy stale while the list pages are challenged, as they have since 2026-12-07', async () => {
    const { store } = inMemoryStore({ list: [storedEntry(1, 'Cowboy Bebop')], cache: staleCache });
    const service = new UserService(store, listPages(challengePage, true).source, config);

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(result).toMatchObject({ cached: true, stale: true, refreshFailed: true, fetchedAt: staleCache.fetchedAt });
    expect(result.data.entries.map((entry) => entry.title)).toEqual(['Cowboy Bebop']);
  });
});

describe('user lists with the official API', () => {
  // Its six pages of 1,000 come first, and the list pages only after it failed.
  it('hold the refresh lease long enough for the API pages and the list pages one after the other', () => {
    expect(listRefreshLeaseSeconds(8_000, 6)).toBe(listRefreshLeaseSeconds(8_000) + 6 * 8);
  });

  it('store and serve the list the API returned, without touching the list pages', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store, cacheEntries, lists } = inMemoryStore();
    const pages = listPages(challengePage, true);
    const api = official(listOf(officialAnime.data));
    const service = new UserService(store, pages.source, config, undefined, api.source);

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(api.calls).toEqual([{ username: 'Xinil', mediaType: 'anime', maxEntries: 6_000 }]);
    expect(pages.urls).toEqual([]);
    expect(result).toMatchObject({ cached: false, stale: false, refreshFailed: false, ttlSeconds: 7_200 });
    expect(result.data.total).toBe(4);
    expect(result.data.entries.map((entry) => entry.title)).toEqual(['.hack//Sign', '86', 'A Kite', 'One Piece']);
    expect(lists.get('xinil:anime')?.find((entry) => entry.malId === 21)).toMatchObject({
      status: 'watching',
      progress: 623,
    });
    expect(cacheEntries.get(LIST_KEY)).toMatchObject({ sourceStatus: 'success', parserVersion: LIST_PARSER_VERSION });
  });

  it('refresh a copy stored from the list pages before the challenge', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store } = inMemoryStore({ list: [storedEntry(1, 'Cowboy Bebop')], cache: staleCache });
    const service = new UserService(
      store,
      listPages(challengePage, true).source,
      config,
      undefined,
      official(listOf(officialAnime.data)).source,
    );

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(result).toMatchObject({ cached: false, stale: false, refreshFailed: false });
    expect(result.data.entries.map((entry) => entry.malId)).not.toContain(1);
  });

  it('keep one row for an entry two pages both carried', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const twice = [...officialAnime.data, officialAnime.data[0]];
    const service = new UserService(store, listPages('').source, config, undefined, official(listOf(twice, 2)).source);

    expect((await service.mediaList('Xinil', 'anime', 'req', 1, 100)).data.total).toBe(4);
  });

  it('answer a private list with 403 PRIVATE_PROFILE, without trying the list pages', async () => {
    const { store } = inMemoryStore();
    const pages = listPages(modernAnimePage);
    const service = new UserService(store, pages.source, config, undefined, official(refused('private')).source);

    await expect(service.mediaList('Xinil', 'anime', 'req', 1, 100)).rejects.toMatchObject({
      code: 'PRIVATE_PROFILE',
      status: 403,
    });
    expect(pages.urls).toEqual([]);
  });

  it('answer a user the API does not know with 404 NOT_FOUND', async () => {
    const { store } = inMemoryStore();
    const pages = listPages(modernAnimePage);
    const service = new UserService(store, pages.source, config, undefined, official(refused('not_found')).source);

    await expect(service.mediaList('Xinil', 'anime', 'req', 1, 100)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
    });
    expect(pages.urls).toEqual([]);
  });

  // The same rule as a profile the list pages call private: the copy is served, but its clock is not
  // restarted, so a list made private ages out as /privacy promises.
  it('serve a stored copy of a list made private without restarting its retention clock', async () => {
    const { store, cacheEntries } = inMemoryStore({ list: [storedEntry(1, 'Cowboy Bebop')], cache: staleCache });
    const service = new UserService(
      store,
      listPages(modernAnimePage).source,
      config,
      undefined,
      official(refused('private')).source,
    );

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(result).toMatchObject({ stale: true, refreshFailed: true });
    expect(cacheEntries.get(LIST_KEY)).toEqual(staleCache);
  });

  for (const kind of ['upstream_error', 'suspicious', 'rate_limited', 'timeout'] as const)
    it(`fall back to the list pages when the API answers ${kind}`, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { store } = inMemoryStore();
      const pages = listPages(modernAnimePage);
      const service = new UserService(store, pages.source, config, undefined, official(refused(kind)).source);

      const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

      expect(pages.urls).toEqual(['https://myanimelist.net/animelist/Xinil?status=7']);
      expect(result.data.total).toBe(3);
      expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual(
        expect.objectContaining({ type: 'official_list_fallback', reason: kind }),
      );
    });

  it('fall back to the list pages when the API source throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const pages = listPages(modernAnimePage);
    const service = new UserService(store, pages.source, config, undefined, official(new Error('boom')).source);

    expect((await service.mediaList('Xinil', 'anime', 'req', 1, 100)).data.total).toBe(3);
    expect(pages.urls).toHaveLength(1);
  });

  // Today's case: the API fails and the list pages are challenged. The error names the API, the source
  // that should have answered, and the failure is logged at error level.
  it('answer the API failure, logged as an error, when the API fails and the list pages are challenged', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cold = inMemoryStore();
    const failing = official(refused('upstream_error')).source;
    const coldService = new UserService(cold.store, listPages(challengePage, true).source, config, undefined, failing);
    const failure = await coldService.mediaList('Xinil', 'anime', 'req', 1, 100).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ServiceError);
    expect(failure).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', status: 503 });
    expect(logged.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual(
      expect.objectContaining({
        type: 'official_api_unavailable',
        reason: 'upstream_error',
        code: 'UPSTREAM_UNAVAILABLE',
      }),
    );

    const timedOut = official(refused('timeout')).source;
    const slowService = new UserService(
      inMemoryStore().store,
      listPages(challengePage, true).source,
      config,
      undefined,
      timedOut,
    );
    await expect(slowService.mediaList('Xinil', 'anime', 'req', 1, 100)).rejects.toMatchObject({
      code: 'UPSTREAM_TIMEOUT',
      status: 504,
    });

    const warm = inMemoryStore({ list: [storedEntry(1, 'Cowboy Bebop')], cache: staleCache });
    const warmService = new UserService(warm.store, listPages(challengePage, true).source, config, undefined, failing);
    expect(await warmService.mediaList('Xinil', 'anime', 'req', 1, 100)).toMatchObject({
      stale: true,
      refreshFailed: true,
    });
  });

  it('fall back to the list pages when an entry comes without its list status', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const pages = listPages(modernAnimePage);
    const blank = [{ node: { id: 1, title: 'Cowboy Bebop' } }];
    const service = new UserService(store, pages.source, config, undefined, official(listOf(blank)).source);

    expect((await service.mediaList('Xinil', 'anime', 'req', 1, 100)).data.total).toBe(3);
    expect(pages.urls).toHaveLength(1);
  });

  it('answer a list longer than one refresh stores with 501 LIST_TOO_LARGE, as the list pages would', async () => {
    const { store, lists } = inMemoryStore();
    const pages = listPages(modernAnimePage);
    const service = new UserService(
      store,
      pages.source,
      config,
      undefined,
      official(listOf(officialAnime.data, 6, true)).source,
    );

    await expect(service.mediaList('Xinil', 'anime', 'req', 1, 100)).rejects.toMatchObject({
      code: 'LIST_TOO_LARGE',
      status: 501,
    });
    expect(pages.urls).toEqual([]);
    expect(lists.size).toBe(0);
  });

  it('keep the cross-check against the profile counter, and fall back when the list comes up short', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore({ stats: statistics(10) });
    const pages = listPages(challengePage, true);
    const service = new UserService(
      store,
      pages.source,
      config,
      undefined,
      official(listOf(officialAnime.data)).source,
    );

    await expect(service.mediaList('Xinil', 'anime', 'req', 1, 100)).rejects.toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
    });
    expect(pages.urls).toHaveLength(1);
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual(
      expect.objectContaining({ reason: 'below_declared_total', extracted: 4, declared: 10 }),
    );
  });

  // The profile page has been challenged since 2026-12-07, so its counter froze that day.
  it('ignore a profile counter older than two days, which says little about the list now', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const { store } = inMemoryStore({ stats: statistics(10), profileFetchedAt: threeDaysAgo });
    const pages = listPages(challengePage, true);
    const service = new UserService(
      store,
      pages.source,
      config,
      undefined,
      official(listOf(officialAnime.data)).source,
    );

    expect((await service.mediaList('Xinil', 'anime', 'req', 1, 100)).data.total).toBe(4);
    expect(pages.urls).toEqual([]);
  });

  it('accept more entries than a profile counter that predates them', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store } = inMemoryStore({ stats: statistics(2) });
    const service = new UserService(
      store,
      listPages('').source,
      config,
      undefined,
      official(listOf(officialAnime.data)).source,
    );

    expect((await service.mediaList('Xinil', 'anime', 'req', 1, 100)).data.total).toBe(4);
  });

  it('answer an empty list for a user nothing is stored for', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const pages = listPages(challengePage, true);
    const service = new UserService(store, pages.source, config, undefined, official(listOf([])).source);

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(result.data).toEqual({ entries: [], total: 0 });
    expect(pages.urls).toEqual([]);
  });

  it('never wipe a stored list with an empty answer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store, lists } = inMemoryStore({ list: [storedEntry(1, 'Cowboy Bebop')], cache: staleCache });
    const service = new UserService(
      store,
      listPages(challengePage, true).source,
      config,
      undefined,
      official(listOf([])).source,
    );

    const result = await service.mediaList('Xinil', 'anime', 'req', 1, 100);

    expect(result).toMatchObject({ stale: true, refreshFailed: true });
    expect(lists.get('xinil:anime')).toHaveLength(1);
  });
});
