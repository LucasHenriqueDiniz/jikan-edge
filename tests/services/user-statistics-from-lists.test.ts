import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from '../../src/config/env';
import { LIST_PARSER_VERSION, type MediaType, type UserMediaListEntry } from '../../src/domain/list-entry';
import { PARSER_VERSION, type UserProfile, type UserStatistics } from '../../src/domain/user';
import type { UserUpdates } from '../../src/domain/user-updates';
import type { CatalogSource } from '../../src/ports/driven/catalog-source.port';
import type { CacheEntry, CatalogStore } from '../../src/ports/driven/catalog-store.port';
import type { UserListSource } from '../../src/ports/driven/user-list-source.port';
import { ServiceError } from '../../src/services/cacheable';
import {
  PRIVATE_LIST_STATISTICS,
  PRIVATE_LIST_UPDATES,
  statisticsBlocked,
  updatesBlocked,
  UserService,
} from '../../src/services/user.service';

// `/statistics` and `/userupdates` while MyAnimeList challenges the profile page (since 2026-12-07): read from the lists
// the official API returns, and only then. Built from the ports alone.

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
const officialList = (mediaType: MediaType) =>
  (JSON.parse(readFileSync(`tests/fixtures/users/official-${mediaType}list.json`, 'utf8')) as { data: unknown[] }).data;
const profilePage = readFileSync('tests/fixtures/users/profile-real.html', 'utf8');

/**
 * What the profile page said on 2026-12-06, the last copy stored before the challenge. Its counters match
 * the lists: below them, the list refresh would refuse the API list as short (`declaredTotalShortfall`).
 */
const storedStats = {
  anime: { totalEntries: 4, daysWatched: 142.3 },
  manga: { totalEntries: 3 },
} as unknown as UserStatistics;
const storedProfile = { username: 'tester', fetchedAt: '2026-12-06T10:00:00.000Z' } as UserProfile;
const storedUpdates = { anime: [{ status: 'watching' }], manga: [] } as unknown as UserUpdates;
const expiredProfileCache: CacheEntry = {
  resourceKey: 'user:tester:profile',
  fetchedAt: '2026-12-06T10:00:00.000Z',
  expiresAt: '2026-12-06T10:01:00.000Z',
  sourceStatus: 'success',
  parserVersion: PARSER_VERSION,
};

/** Both lists stored at `fetchedAt` and expired since, with one completed entry each. */
function storedLists(fetchedAt: string) {
  const entry = (mediaType: MediaType): UserMediaListEntry => ({
    username: 'tester',
    mediaType,
    malId: 1,
    title: 't',
    imageUrl: null,
    status: 'completed',
    score: 8,
    progress: 10,
    total: 10,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    fetchedAt,
  });
  const cache = (mediaType: MediaType): [string, CacheEntry] => [
    `user:tester:${mediaType}-list`,
    {
      resourceKey: `user:tester:${mediaType}-list`,
      fetchedAt,
      expiresAt: new Date(Date.parse(fetchedAt) + 60_000).toISOString(),
      sourceStatus: 'success',
      parserVersion: LIST_PARSER_VERSION,
    },
  ];
  return {
    entries: [
      ['tester:anime', [entry('anime')]],
      ['tester:manga', [entry('manga')]],
    ] as [string, UserMediaListEntry[]][],
    cache: [cache('anime'), cache('manga')],
  };
}

function inMemoryStore(seed: { profile?: boolean; listsFetchedAt?: string } = {}) {
  const seeded = seed.listsFetchedAt ? storedLists(seed.listsFetchedAt) : { entries: [], cache: [] };
  const cacheEntries = new Map<string, CacheEntry>([
    ...(seed.profile
      ? ['user:tester:profile', 'user:tester:updates'].map((resourceKey): [string, CacheEntry] => [
          resourceKey,
          { ...expiredProfileCache, resourceKey },
        ])
      : []),
    ...seeded.cache,
  ]);
  const lists = new Map<string, UserMediaListEntry[]>(seeded.entries);
  let profile = seed.profile ? storedProfile : null;
  let stats = seed.profile ? storedStats : null;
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
      async recordFailedRefresh() {},
    },
    refreshLeases: {
      async acquire() {
        return true;
      },
      async release() {},
    },
    updates: {
      async get() {
        return seed.profile ? storedUpdates : null;
      },
      async put() {},
    },
    users: {
      async getProfile() {
        return profile;
      },
      async getStatistics() {
        return stats;
      },
      async saveProfile(value: UserProfile, valueStats: UserStatistics) {
        profile = value;
        stats = valueStats;
      },
      async replaceList(key: string, mediaType: MediaType, entries: UserMediaListEntry[]) {
        lists.set(`${key}:${mediaType}`, entries);
      },
      async listEntries(key: string, mediaType: MediaType, page: number, limit: number) {
        const all = lists.get(`${key}:${mediaType}`) ?? [];
        return { entries: all.slice((page - 1) * limit, page * limit), total: all.length };
      },
    },
  } as unknown as CatalogStore;
  return { store, readStats: () => stats };
}

const metadata = { url: 'https://example.test', status: 200, contentType: 'text/html', durationMs: 1, sizeBytes: 1 };

/** The profile page: challenged as MalClient classifies AWS WAF's `202`, or the real page. */
function profileSource(challenged: boolean): CatalogSource {
  return {
    async getHtml() {
      if (challenged)
        return { kind: 'suspicious', reason: 'challenge_or_login', metadata: { ...metadata, status: 202 } };
      return { kind: 'success', value: profilePage, metadata };
    },
  };
}

function api(answer: 'lists' | 'not_found' | 'private' | 'upstream_error') {
  const calls: MediaType[] = [];
  const source: UserListSource = {
    async getUserList(_username, mediaType) {
      calls.push(mediaType);
      if (answer !== 'lists') return { kind: answer, reason: 'test', metadata };
      return { kind: 'success', value: { items: officialList(mediaType), pages: 1, truncated: false }, metadata };
    },
  };
  return { source, calls };
}

afterEach(() => vi.restoreAllMocks());

describe('statistics while the profile page is challenged', () => {
  it('count the lists for a user nobody cached, instead of answering 502', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const service = new UserService(store, profileSource(true), config, undefined, api('lists').source);

    const result = await service.statistics('tester', 'req');

    expect(result.derivedFrom).toBe('lists');
    expect(result.stale).toBe(false);
    expect(result.data.anime).toEqual({
      watching: 1,
      completed: 1,
      onHold: 1,
      dropped: 0,
      planToWatch: 1,
      totalEntries: 4,
      rewatched: null,
      episodesWatched: 654,
      daysWatched: null,
      meanScore: 8,
    });
    expect(result.data.manga).toMatchObject({ reading: 1, completed: 1, planToRead: 1, totalEntries: 3 });
    expect(result.data.manga).toMatchObject({ chaptersRead: 526, meanScore: 9.5, volumesRead: null });
  });

  it('count the lists over a profile copy frozen since the challenge, without overwriting it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { store, readStats } = inMemoryStore({ profile: true });
    const service = new UserService(store, profileSource(true), config, undefined, api('lists').source);

    const result = await service.statistics('tester', 'req');

    expect(result.derivedFrom).toBe('lists');
    expect(result.data.anime.totalEntries).toBe(4);
    // The stored row is the counter the list refresh checks itself against; it stays the profile's.
    expect(readStats()).toBe(storedStats);
  });

  it('keep the stale profile copy when the lists cannot be read either', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore({ profile: true });
    const service = new UserService(store, profileSource(true), config, undefined, api('private').source);

    const result = await service.statistics('tester', 'req');

    expect(result.derivedFrom).toBeUndefined();
    expect(result.stale).toBe(true);
    expect(result.data).toBe(storedStats);
  });

  it("count lists that failed to refresh too, when their copy is newer than the profile's", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store } = inMemoryStore({ profile: true, listsFetchedAt: '2026-12-14T10:00:00.000Z' });
    const service = new UserService(store, profileSource(true), config, undefined, api('upstream_error').source);

    const result = await service.statistics('tester', 'req');

    expect(result.derivedFrom).toBe('lists');
    expect(result).toMatchObject({ stale: true, refreshFailed: true, fetchedAt: '2026-12-14T10:00:00.000Z' });
    expect(result.data.anime.completed).toBe(1);
  });

  it('keep the profile copy when it is newer than lists that failed to refresh', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store } = inMemoryStore({ profile: true, listsFetchedAt: '2026-12-01T10:00:00.000Z' });
    const service = new UserService(store, profileSource(true), config, undefined, api('upstream_error').source);

    const result = await service.statistics('tester', 'req');

    expect(result.derivedFrom).toBeUndefined();
    expect(result.data).toBe(storedStats);
  });

  it('answer 403 PRIVATE_PROFILE, saying the list is private, when nothing is cached and a list is private', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const service = new UserService(store, profileSource(true), config, undefined, api('private').source);

    await expect(service.statistics('tester', 'req')).rejects.toMatchObject({
      code: 'PRIVATE_PROFILE',
      status: 403,
      message: PRIVATE_LIST_STATISTICS,
    });
  });

  it('answer the same 403, naming no block, when the profile failed for another reason', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const timedOut: CatalogSource = {
      async getHtml() {
        return { kind: 'timeout', reason: 'timeout', metadata };
      },
    };
    const service = new UserService(store, timedOut, config, undefined, api('private').source);

    const error = await service.statistics('tester', 'req').catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'PRIVATE_PROFILE', status: 403 });
    expect((error as ServiceError).message).not.toMatch(/block|challenge/i);
  });

  it('say the profile is blocked and the lists failed, when neither answered and nothing is cached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const blocked: CatalogSource = {
      async getHtml(url) {
        return { kind: 'suspicious', reason: 'challenge_or_login', metadata: { ...metadata, url, status: 202 } };
      },
    };
    const service = new UserService(store, blocked, config, undefined, api('upstream_error').source);

    await expect(service.statistics('tester', 'req')).rejects.toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      status: 502,
      message: statisticsBlocked(true),
    });
  });

  it('answer 404 NOT_FOUND for a user the API does not know', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore();
    const service = new UserService(store, profileSource(true), config, undefined, api('not_found').source);

    const error = await service.statistics('tester', 'req').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).status).toBe(404);
  });

  it('try nothing more without a client id: the list pages are challenged too', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = inMemoryStore();
    let fetches = 0;
    const source: CatalogSource = {
      async getHtml(url) {
        fetches += 1;
        return profileSource(true).getHtml(url, []);
      },
    };
    const service = new UserService(store, source, config);

    await expect(service.statistics('tester', 'req')).rejects.toMatchObject({ code: 'UPSTREAM_SUSPICIOUS' });
    expect(fetches).toBe(1);
  });
});

describe('the last updates while the profile page is challenged', () => {
  const updates = (seed: Parameters<typeof inMemoryStore>[0], lists?: Parameters<typeof api>[0]) => {
    for (const level of ['warn', 'error', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    const blocked: CatalogSource = {
      async getHtml(url) {
        return { kind: 'suspicious', reason: 'challenge_or_login', metadata: { ...metadata, url, status: 202 } };
      },
    };
    const official = lists ? api(lists).source : undefined;
    return new UserService(inMemoryStore(seed).store, blocked, config, undefined, official).userUpdates(
      'tester',
      'req',
    );
  };

  it('are the newest entries of the lists for a user nobody cached', async () => {
    const result = await updates({}, 'lists');

    expect(result).toMatchObject({ derivedFrom: 'lists', cached: false, stale: false });
    expect(result.data.anime.length).toBeGreaterThan(0);
    expect(result.data.anime.length).toBeLessThanOrEqual(3);
    expect(result.data.manga.length).toBeLessThanOrEqual(3);
  });

  it('win over a copy frozen since the challenge, unless that copy is the newer one', async () => {
    expect((await updates({ profile: true }, 'lists')).derivedFrom).toBe('lists');

    const older = await updates({ profile: true, listsFetchedAt: '2026-12-01T10:00:00.000Z' }, 'upstream_error');
    expect(older).toMatchObject({ data: storedUpdates, stale: true });
    expect(older.derivedFrom).toBeUndefined();
  });

  it('keep the frozen copy when a list is private, and say so when there is no copy', async () => {
    expect((await updates({ profile: true }, 'private')).data).toBe(storedUpdates);
    await expect(updates({}, 'private')).rejects.toMatchObject({
      code: 'PRIVATE_PROFILE',
      status: 403,
      message: PRIVATE_LIST_UPDATES,
    });
  });

  it('answer the block, and what was tried, when there is nothing else', async () => {
    const error = { code: 'UPSTREAM_SUSPICIOUS', status: 502, sourceBlocked: true };
    await expect(updates({}, 'upstream_error')).rejects.toMatchObject({ ...error, message: updatesBlocked(true) });
    await expect(updates({})).rejects.toMatchObject({ ...error, message: updatesBlocked(false) });
    await expect(updates({}, 'not_found')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('statistics when the profile page refreshes', () => {
  it("answer the profile's own numbers and never read the lists", async () => {
    const { store } = inMemoryStore();
    const lists = api('lists');
    const service = new UserService(store, profileSource(false), config, undefined, lists.source);

    const result = await service.statistics('tester', 'req');

    expect(result.derivedFrom).toBeUndefined();
    expect(result.data.anime.daysWatched).not.toBeNull();
    expect(lists.calls).toEqual([]);
  });
});
