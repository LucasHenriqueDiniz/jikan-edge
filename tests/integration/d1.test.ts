import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations, env } from 'cloudflare:test';
import { CacheRepository } from '../../src/repositories/cache.repository';
import { RefreshLockRepository } from '../../src/repositories/refresh-lock.repository';
import { UserRepository } from '../../src/repositories/user.repository';
import type { UserProfile, UserStatistics } from '../../src/domain/user';
import type { UserMediaListEntry } from '../../src/domain/list-entry';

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
  for (const table of ['user_media_list_entries', 'user_statistics', 'users', 'cache_entries', 'refresh_leases'])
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
    const written: number[] = [];
    const counting = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => {
            const result = await bindings.DB.prepare(sql)
              .bind(...values)
              .run();
            written.push(result.meta.rows_written);
            return result;
          },
        }),
      }),
    } as unknown as D1Database;
    const locks = new RefreshLockRepository(counting);
    expect(await locks.acquire('anime:1:detail', 'first', -1)).toBe(true);
    expect(await locks.acquire('anime:1:detail', 'second')).toBe(true);
    await locks.release('anime:1:detail', 'second');
    expect(written).toEqual([1, 1, 1]);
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
