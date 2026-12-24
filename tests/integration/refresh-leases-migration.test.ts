import { describe, expect, it } from 'vitest';
import { applyD1Migrations, type D1Migration, env } from 'cloudflare:test';

const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const MIGRATION = '0015_refresh_leases_without_rowid.sql';

// A database that has been serving, migrated under a refresh in progress: the lock it holds has to be
// there afterwards, or a second request would fetch the same page from MyAnimeList again.
describe('migration 0015 on a database in use', () => {
  it('keeps the running leases, leaves the expired ones behind and drops the index', async () => {
    const at = bindings.TEST_MIGRATIONS.findIndex((migration) => migration.name === MIGRATION);
    expect(at).toBeGreaterThan(0);
    await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS.slice(0, at));

    const insert = bindings.DB.prepare(
      'INSERT INTO refresh_leases(resource_key, owner, acquired_at, expires_at) VALUES (?, ?, ?, ?)',
    );
    const now = Date.now();
    const iso = (ms: number) => new Date(now + ms).toISOString();
    await bindings.DB.batch([
      insert.bind('anime:1:detail', 'running', iso(-5_000), iso(25_000)),
      insert.bind('anime:2:detail', 'abandoned', iso(-60_000), iso(-30_000)),
      insert.bind('anime:3:detail', 'old', '2026-09-11T14:16:37.443Z', '2026-09-11T14:17:07.443Z'),
    ]);

    await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);

    const { results } = await bindings.DB.prepare('SELECT * FROM refresh_leases').all();
    expect(results).toEqual([
      { resource_key: 'anime:1:detail', owner: 'running', acquired_at: iso(-5_000), expires_at: iso(25_000) },
    ]);
    const schema = await bindings.DB.prepare(
      "SELECT name, sql FROM sqlite_master WHERE tbl_name LIKE 'refresh_leases%'",
    ).all<{ name: string; sql: string }>();
    expect(schema.results.map((row) => row.name)).toEqual(['refresh_leases']);
    expect(schema.results[0].sql).toMatch(/WITHOUT ROWID/);
  });
});
