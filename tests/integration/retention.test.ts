import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations, env } from 'cloudflare:test';
import { RetentionRepository } from '../../src/repositories/retention.repository';

// Against a real SQLite (miniflare's D1) with the real migrations, because what is under test is the
// SQL itself: which rows a prune touches, in which order, and what it leaves alone.
const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: import('cloudflare:test').D1Migration[] };
const db = () => bindings.DB;

const PAGE = 500;
const CUTOFF = '2026-11-02T00:00:00.000Z'; // what a run on 2026-11-16 computes with 14 days of retention

async function cacheRow(key: string, expiresAt: string) {
  await db()
    .prepare(
      'INSERT INTO cache_entries(resource_key, expires_at, fetched_at, source_status, parser_version) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(key, expiresAt, expiresAt, 'success', 'v')
    .run();
}
async function payloadRow(key: string) {
  await db()
    .prepare('INSERT INTO catalog_lists(resource_key, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?)')
    .bind(key, '[1,2,3]', '2026-01-01T00:00:00.000Z', 'v')
    .run();
}
async function leaseRow(key: string, expiresAt: string) {
  await db()
    .prepare('INSERT INTO refresh_leases(resource_key, owner, acquired_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(key, 'req', expiresAt, expiresAt)
    .run();
}
async function animeRow(malId: number) {
  await db()
    .prepare('INSERT INTO anime(mal_id, title, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?, ?)')
    .bind(malId, 'Title', '{}', '2026-01-01T00:00:00.000Z', 'v')
    .run();
}
const keys = async (table: 'cache_entries' | 'catalog_lists' | 'refresh_leases') =>
  (
    await db().prepare(`SELECT resource_key FROM ${table} ORDER BY resource_key`).all<{ resource_key: string }>()
  ).results.map((row) => row.resource_key);

beforeAll(async () => applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS));
beforeEach(async () => {
  for (const table of ['cache_entries', 'catalog_lists', 'refresh_leases', 'anime'])
    await db().prepare(`DELETE FROM ${table}`).run();
});

const prune = (after = 0, limit = PAGE) => new RetentionRepository(db()).prunePage(after, CUTOFF, limit);

describe('prunePage', () => {
  it('deletes an entry that expired before the cutoff, with the catalog payload under its key', async () => {
    await cacheRow('user:someone:friends', '2026-10-20T00:00:00.000Z');
    await payloadRow('user:someone:friends');

    const result = await prune();

    expect(result).toMatchObject({ cacheEntries: 1, payloads: 1 });
    expect(result.databaseBytes).toBeGreaterThan(0);
    expect(await keys('cache_entries')).toEqual([]);
    expect(await keys('catalog_lists')).toEqual([]);
  });

  it('keeps what expired after the cutoff, and what has not expired at all', async () => {
    await cacheRow('catalog:anime:1:episodes:page:1', '2026-11-10T00:00:00.000Z');
    await payloadRow('catalog:anime:1:episodes:page:1');
    await cacheRow('catalog:anime:2:episodes:page:1', '2026-12-31T00:00:00.000Z');
    await payloadRow('catalog:anime:2:episodes:page:1');

    const result = await prune();

    expect(result).toMatchObject({ cacheEntries: 0, payloads: 0 });
    expect(await keys('catalog_lists')).toEqual(['catalog:anime:1:episodes:page:1', 'catalog:anime:2:episodes:page:1']);
  });

  // `anime:1:detail` keeps its payload in `anime`, which /v1/random/anime draws from. Only the cache
  // row goes; the title stays in the local catalogue.
  it('leaves a payload stored outside catalog_lists in place', async () => {
    await cacheRow('anime:1:detail', '2026-10-20T00:00:00.000Z');
    await animeRow(1);

    const result = await prune();

    expect(result).toMatchObject({ cacheEntries: 1, payloads: 0 });
    expect((await db().prepare('SELECT count(*) AS n FROM anime').first<{ n: number }>())?.n).toBe(1);
  });

  it('never touches a catalog payload whose cache entry is not being pruned', async () => {
    await payloadRow('catalog:orphan');
    await cacheRow('user:someone:friends', '2026-10-20T00:00:00.000Z');

    await prune();

    expect(await keys('catalog_lists')).toEqual(['catalog:orphan']);
  });

  // A refresh that worked leaves its lease row behind, so it has to go with the entry.
  it('deletes the lease a refresh left behind, but not one taken since', async () => {
    for (const key of ['left', 'running', 'kept'])
      await cacheRow(key, key === 'kept' ? '2026-12-31T00:00:00.000Z' : '2026-10-20T00:00:00.000Z');
    await leaseRow('left', '2026-10-19T18:00:30.000Z');
    await leaseRow('running', '2026-11-16T00:00:30.000Z');
    await leaseRow('kept', '2026-10-19T18:00:30.000Z');

    await prune();

    expect(await keys('cache_entries')).toEqual(['kept']);
    expect(await keys('refresh_leases')).toEqual(['kept', 'running']);
  });

  it('walks the table a page at a time, to the end', async () => {
    const old = '2026-10-01T00:00:00.000Z';
    const fresh = '2026-12-31T00:00:00.000Z';
    for (const [key, expiresAt] of Object.entries({ a: old, b: fresh, c: fresh, d: fresh, e: old })) {
      await cacheRow(key, expiresAt);
      await payloadRow(key);
    }

    const first = await prune(0, 2);
    expect(first).toMatchObject({ scanned: 2, cacheEntries: 1, payloads: 1 });
    // Nothing old in this one, so it only reads.
    const second = await prune(first.last, 2);
    expect(second).toMatchObject({ scanned: 2, cacheEntries: 0, payloads: 0 });
    expect(second.databaseBytes).toBeGreaterThan(0);
    const third = await prune(second.last, 2);
    expect(third).toMatchObject({ scanned: 1, cacheEntries: 1, payloads: 1 });

    expect(await keys('cache_entries')).toEqual(['b', 'c', 'd']);
    expect(await keys('catalog_lists')).toEqual(['b', 'c', 'd']);
    expect(await prune(third.last, 2)).toMatchObject({ scanned: 0, last: third.last, cacheEntries: 0 });
  });

  // It runs all day over a table of about a million rows: a page has to cost a page.
  it('reads the rows of the page and no others', async () => {
    for (let i = 0; i < 40; i += 1) await cacheRow(`key-${i}`, '2026-12-31T00:00:00.000Z');
    const reads: number[] = [];
    const counting = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          all: async () => {
            const result = await db()
              .prepare(sql)
              .bind(...values)
              .all();
            reads.push(result.meta.rows_read);
            return result;
          },
        }),
      }),
    } as unknown as D1Database;
    await new RetentionRepository(counting).prunePage(0, CUTOFF, 5);
    expect(reads).toHaveLength(1);
    expect(reads[0]).toBeLessThanOrEqual(10);
  });
});
