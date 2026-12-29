import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations, env } from 'cloudflare:test';
import { CacheRepository } from '../../src/repositories/cache.repository';
import { CatalogListRepository } from '../../src/repositories/catalog-list.repository';
import { RefreshLockRepository } from '../../src/repositories/refresh-lock.repository';
import { UserRepository } from '../../src/repositories/user.repository';
import type { UserProfile, UserStatistics } from '../../src/domain/user';
import type { UserMediaListEntry } from '../../src/domain/list-entry';
import { withCache } from '../../src/services/cacheable';
import { countingD1 } from '../helpers/counting-d1';

const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: import('cloudflare:test').D1Migration[] };
const fetchedAt = '2026-07-19T00:00:00.000Z';
const profile: UserProfile = {
  username: 'CaseUser',
  canonicalUsername: 'CaseUser',
  profileUrl: 'https://myanimelist.net/profile/CaseUser',
  avatarUrl: null,
  about: null,
  aboutHtml: null,
  gender: null,
  location: null,
  birthday: null,
  joinedAt: null,
  lastOnlineAt: null,
  fetchedAt,
};
const statistics: UserStatistics = {
  anime: {
    watching: 1,
    completed: 2,
    onHold: 0,
    dropped: 0,
    planToWatch: 3,
    totalEntries: 6,
    rewatched: 1,
    episodesWatched: 12,
    daysWatched: 0.5,
    meanScore: 8,
  },
  manga: {
    reading: 1,
    completed: 0,
    onHold: 0,
    dropped: 0,
    planToRead: 0,
    totalEntries: 1,
    reread: 0,
    chaptersRead: 5,
    volumesRead: 1,
    daysRead: 0.1,
    meanScore: 7,
  },
};
function entry(id: number, type: 'anime' | 'manga' = 'anime'): UserMediaListEntry {
  return {
    username: 'caseuser',
    mediaType: type,
    malId: id,
    title: `Title ${id}`,
    imageUrl: null,
    status: null,
    score: null,
    progress: null,
    total: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    fetchedAt,
  };
}

beforeAll(async () => applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS));
beforeEach(async () => {
  for (const table of [
    'user_media_list_entries',
    'user_statistics',
    'users',
    'cache_entries',
    'catalog_lists',
    'refresh_leases',
  ])
    await bindings.DB.prepare(`DELETE FROM ${table}`).run();
});

describe('D1 integration: persistence and cache', () => {
  it('upserts profile/statistics idempotently and normalizes username', async () => {
    const users = new UserRepository(bindings.DB);
    await users.saveProfile(profile, statistics);
    await users.saveProfile(profile, statistics);
    expect((await users.getProfile('caseuser'))?.canonicalUsername).toBe('CaseUser');
    expect((await bindings.DB.prepare('SELECT COUNT(*) count FROM users').first<{ count: number }>())?.count).toBe(1);
    expect((await users.getStatistics('caseuser'))?.anime.completed).toBe(2);
  });
  // `users` has one column per field, so a field the INSERT, the UPDATE or the row mapping forgets
  // comes back null with no error. The second save checks the ON CONFLICT branch, not just the INSERT.
  it('stores the About HTML in its own column, through insert and upsert', async () => {
    const users = new UserRepository(bindings.DB);
    await users.saveProfile({ ...profile, about: 'Hi', aboutHtml: '<b>Hi</b>' }, statistics);
    expect((await users.getProfile('caseuser'))?.aboutHtml).toBe('<b>Hi</b>');
    await users.saveProfile({ ...profile, about: 'Bye', aboutHtml: '<i>Bye</i>' }, statistics);
    expect(await users.getProfile('caseuser')).toMatchObject({ about: 'Bye', aboutHtml: '<i>Bye</i>' });
  });
  it('replaces a complete list atomically and keeps media types separate', async () => {
    const users = new UserRepository(bindings.DB);
    await users.replaceList('caseuser', 'anime', [entry(1), entry(2)]);
    await users.replaceList('caseuser', 'manga', [entry(9, 'manga')]);
    await users.replaceList('caseuser', 'anime', [entry(2)]);
    expect((await users.listEntries('caseuser', 'anime', 1, 10)).entries.map((item) => item.malId)).toEqual([2]);
    expect((await users.listEntries('caseuser', 'manga', 1, 10)).total).toBe(1);
  });
  // A list of 300 entries used to cost 1,500 rows every two hours, changed or not.
  it('writes only the list entries that changed', async () => {
    const db = countingD1(bindings.DB);
    const users = new UserRepository(db);
    const stored = async () => (await users.listEntries('caseuser', 'anime', 1, 10)).entries;
    const list = [entry(1), { ...entry(2), score: 7, progress: 3, total: 12, status: 'watching' }, entry(3)];
    await users.replaceList('caseuser', 'anime', list);
    // Three per entry: its row, its key and its title in the index the pages are read from.
    expect(db.written()).toBe(9);
    expect(await stored()).toEqual(list);

    const later = '2026-07-19T02:00:00.000Z';
    await users.replaceList(
      'caseuser',
      'anime',
      list.map((item) => ({ ...item, fetchedAt: later })),
    );
    expect(db.written()).toBe(0);
    expect(await stored()).toEqual(list);

    // One scored, one gone, one new.
    const changed = [{ ...entry(1), score: 9.5 }, list[1], entry(4)].map((item) => ({ ...item, fetchedAt: later }));
    await users.replaceList('caseuser', 'anime', changed);
    // The scored one takes two: SQLite writes the index entry of a column the UPDATE names, changed or not.
    expect(db.written()).toBe(2 + 1 + 3);
    expect(await stored()).toEqual([changed[0], list[1], changed[2]]);
  });
  it('writes an unchanged entry again when another parser version had stored it', async () => {
    const db = countingD1(bindings.DB);
    const users = new UserRepository(db);
    await users.replaceList('caseuser', 'anime', [entry(1), entry(2)]);
    await bindings.DB.prepare("UPDATE user_media_list_entries SET parser_version='older' WHERE mal_id=1").run();
    db.written();
    await users.replaceList('caseuser', 'anime', [entry(1), entry(2)]);
    expect(db.written()).toBe(2);
  });
  // The entries go to D1 in groups of 500, as JSON.
  it('stores a long list whole, with every field as it was', async () => {
    const users = new UserRepository(bindings.DB);
    const long = Array.from({ length: 1_201 }, (_, i) => entry(i + 1));
    const full: UserMediaListEntry = {
      ...entry(5_000),
      title: 'Zoku "Owarimonogatari" \\ 続・終物語 — é \u{1f431}',
      imageUrl: 'https://cdn.myanimelist.net/images/anime/1/1.jpg?a=1&b=2',
      status: 'completed',
      score: 8,
      progress: 6,
      total: 6,
      startedAt: '2019-05-19',
      finishedAt: '2019-06-22',
      updatedAt: '2019-06-22T10:00:00.000Z',
    };
    await users.replaceList('caseuser', 'anime', [...long, full]);
    const { entries, total } = await users.listEntries('caseuser', 'anime', 1, 2_000);
    expect(total).toBe(1_202);
    expect(entries.at(-1)).toEqual(full);
    expect(new Set(entries.map((item) => item.malId)).size).toBe(1_202);
    await users.replaceList('caseuser', 'anime', []);
    expect((await users.listEntries('caseuser', 'anime', 1, 10)).total).toBe(0);
  });
  it('marks cache fresh or stale from real D1 timestamps', async () => {
    const cache = new CacheRepository(bindings.DB);
    await cache.put({
      resourceKey: 'x',
      fetchedAt,
      expiresAt: '2999-01-01T00:00:00.000Z',
      sourceStatus: 'success',
      parserVersion: 'test',
    });
    const fresh = await cache.get('x');
    if (!fresh) throw new Error('expected the entry just written to be readable back');
    expect(cache.isFresh(fresh)).toBe(true);
    await cache.put({
      resourceKey: 'x',
      fetchedAt,
      expiresAt: '2000-01-01T00:00:00.000Z',
      sourceStatus: 'success',
      parserVersion: 'test',
    });
    const expired = await cache.get('x');
    if (!expired) throw new Error('expected the overwritten entry to be readable back');
    expect(cache.isFresh(expired)).toBe(false);
  });
  // D1 bills rows written and an index entry counts as one, so the lease table carries no index besides
  // its key (migration 0015, issue #65). An index added back shows here as a 2 or a 3.
  it('writes one row to take a lease, one to take over an expired one and one to release it', async () => {
    const db = countingD1(bindings.DB);
    const locks = new RefreshLockRepository(db);
    expect(await locks.acquire('anime:1:detail', 'first', -1)).toBe(true);
    expect(db.written()).toBe(1);
    expect(await locks.acquire('anime:1:detail', 'second')).toBe(true);
    expect(db.written()).toBe(1);
    expect(await locks.acquire('anime:1:detail', 'refused')).toBe(false);
    expect(db.written()).toBe(0);
    await locks.release('anime:1:detail', 'second');
    expect(db.written()).toBe(1);
  });
  // What production pays for each page it reads from MyAnimeList (issue #66). Before 2026-12-25 the three were 7, 5
  // and 5: an index on the expiry nobody read, a delete to let the lease go, and the same list written again.
  it('writes five rows for a new list, two when it comes back the same and three when it changed', async () => {
    const db = countingD1(bindings.DB);
    const lists = new CatalogListRepository(db);
    const deps = { cache: new CacheRepository(db), locks: new RefreshLockRepository(db) };
    // A TTL already over, so that every call is a refresh, right after the last one took its 30-second lease.
    const refresh = (episodes: string[], version = 'v1') =>
      withCache(
        deps,
        'catalog:anime:1:episodes:page:1',
        -1,
        version,
        () => lists.get<string[]>('catalog:anime:1:episodes:page:1'),
        async () => {
          await lists.put('catalog:anime:1:episodes:page:1', episodes, new Date().toISOString(), version);
          return episodes;
        },
        crypto.randomUUID(),
      );

    expect(await refresh(['one'])).toMatchObject({ data: ['one'], cached: false });
    expect(db.written()).toBe(5);
    expect(await refresh(['one'])).toMatchObject({ data: ['one'], cached: false });
    expect(db.written()).toBe(2);
    expect(await refresh(['one', 'two'])).toMatchObject({ data: ['one', 'two'], cached: false });
    expect(db.written()).toBe(3);
    // Same list read by a newer parser: the row has to say so.
    await refresh(['one', 'two'], 'v2');
    expect(db.written()).toBe(3);
    expect(await lists.get('catalog:anime:1:episodes:page:1')).toEqual(['one', 'two']);
  });
  it('gives a lease to one of many refreshes racing for a key, and to the next once it is released', async () => {
    const locks = new RefreshLockRepository(bindings.DB);
    const owners = Array.from({ length: 12 }, (_, i) => `owner-${i}`);
    const taken = await Promise.all(owners.map((owner) => locks.acquire('manga:2:detail', owner)));
    expect(taken.filter(Boolean)).toHaveLength(1);
    const winner = owners[taken.indexOf(true)];
    // Releasing with another owner's id leaves the lease where it is.
    await locks.release('manga:2:detail', 'someone-else');
    expect(await locks.acquire('manga:2:detail', 'late')).toBe(false);
    await locks.release('manga:2:detail', winner);
    expect(await locks.acquire('manga:2:detail', 'late')).toBe(true);
  });
  it('removes one cache entry, writing nothing when there is none', async () => {
    const db = countingD1(bindings.DB);
    const cache = new CacheRepository(db);
    const entry = { fetchedAt, expiresAt: fetchedAt, sourceStatus: 'success', parserVersion: 'test' };
    await cache.put({ ...entry, resourceKey: 'gone' });
    await cache.put({ ...entry, resourceKey: 'kept' });
    await cache.remove('gone');
    expect(await cache.get('gone')).toBeNull();
    expect(await cache.get('kept')).not.toBeNull();
    db.written();
    await cache.remove('gone');
    expect(db.written()).toBe(0);
  });
  it('moves the expiry of a failed refresh forward only, and only for the copy it read', async () => {
    const cache = new CacheRepository(bindings.DB);
    const row = { resourceKey: 'failing', fetchedAt, sourceStatus: 'success', parserVersion: 'test' };
    await cache.put({ ...row, expiresAt: '2026-01-01T00:00:00.000Z' });

    await cache.recordFailedRefresh('failing', fetchedAt, '2026-06-01T00:00:00.000Z');
    expect(await cache.get('failing')).toMatchObject({
      expiresAt: '2026-06-01T00:00:00.000Z',
      fetchedAt,
      sourceStatus: 'refresh_failed',
    });

    // Never back.
    await cache.recordFailedRefresh('failing', fetchedAt, '2026-03-01T00:00:00.000Z');
    expect((await cache.get('failing'))?.expiresAt).toBe('2026-06-01T00:00:00.000Z');

    // A refresh that landed since the read is left alone, and clears the mark.
    await cache.put({ ...row, fetchedAt: '2026-12-13T00:00:00.000Z', expiresAt: '2026-12-13T06:00:00.000Z' });
    await cache.recordFailedRefresh('failing', fetchedAt, '2026-12-31T00:00:00.000Z');
    expect(await cache.get('failing')).toMatchObject({
      expiresAt: '2026-12-13T06:00:00.000Z',
      sourceStatus: 'success',
    });
  });
});

describe('D1 integration: refresh leases', () => {
  it('permits exactly one concurrent owner per key and allows distinct keys', async () => {
    const leases = new RefreshLockRepository(bindings.DB);
    const same = await Promise.all(['a', 'b'].map((owner) => leases.acquire('same', owner)));
    expect(same.filter(Boolean)).toHaveLength(1);
    expect(await Promise.all([leases.acquire('one', 'a'), leases.acquire('two', 'b')])).toEqual([true, true]);
  });
  // A refresh that worked leaves its lease behind: the cache row it wrote is what ends it.
  it('ends a lease when a cache row fetched since is stored under its key, and only then', async () => {
    const leases = new RefreshLockRepository(bindings.DB);
    const cache = new CacheRepository(bindings.DB);
    const row = (resourceKey: string, at: number) => ({
      resourceKey,
      fetchedAt: new Date(at).toISOString(),
      expiresAt: '2999-01-01T00:00:00.000Z',
      sourceStatus: 'success',
      parserVersion: 'test',
    });
    await cache.put(row('x', Date.now() - 60_000));
    expect(await leases.acquire('x', 'first', 300)).toBe(true);
    // The row of the refresh before this one, and the row of another key, say nothing about this lease.
    await cache.put(row('y', Date.now() + 1_000));
    expect(await leases.acquire('x', 'second')).toBe(false);

    await cache.put(row('x', Date.now()));
    // The next lease has to start after that row, or the row would end it too.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await leases.acquire('x', 'second')).toBe(true);
    expect(await leases.acquire('x', 'third')).toBe(false);
  });
  it('does not release another owner and recovers an expired lease', async () => {
    const leases = new RefreshLockRepository(bindings.DB);
    await bindings.DB.prepare(
      "INSERT INTO refresh_leases(resource_key, owner, acquired_at, expires_at) VALUES ('x','old','2000-01-01','2000-01-01')",
    ).run();
    expect(await leases.acquire('x', 'new')).toBe(true);
    await leases.release('x', 'wrong');
    expect(
      (await bindings.DB.prepare("SELECT owner FROM refresh_leases WHERE resource_key='x'").first<{ owner: string }>())
        ?.owner,
    ).toBe('new');
    await leases.release('x', 'new');
    expect(await leases.acquire('x', 'later')).toBe(true);
  });
});
