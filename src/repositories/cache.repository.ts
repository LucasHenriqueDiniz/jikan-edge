import type { CacheEntry } from '../ports/driven/catalog-store.port';

export class CacheRepository {
  constructor(private readonly db: D1Database) {}

  async get(resourceKey: string): Promise<CacheEntry | null> {
    const row = await this.db
      .prepare(
        'SELECT resource_key, expires_at, fetched_at, source_status, parser_version FROM cache_entries WHERE resource_key = ?',
      )
      .bind(resourceKey)
      .first<Record<string, string>>();
    return row
      ? {
          resourceKey: row.resource_key,
          expiresAt: row.expires_at,
          fetchedAt: row.fetched_at,
          sourceStatus: row.source_status,
          parserVersion: row.parser_version,
        }
      : null;
  }

  async put(entry: CacheEntry): Promise<void> {
    await this.db
      .prepare(`INSERT INTO cache_entries(resource_key, expires_at, fetched_at, source_status, parser_version)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(resource_key) DO UPDATE SET expires_at=excluded.expires_at, fetched_at=excluded.fetched_at, source_status=excluded.source_status, parser_version=excluded.parser_version`)
      .bind(entry.resourceKey, entry.expiresAt, entry.fetchedAt, entry.sourceStatus, entry.parserVersion)
      .run();
  }

  async remove(resourceKey: string): Promise<void> {
    await this.db.prepare('DELETE FROM cache_entries WHERE resource_key = ?').bind(resourceKey).run();
  }

  async recordFailedRefresh(resourceKey: string, fetchedAt: string, expiresAt: string): Promise<void> {
    // The `fetched_at` match keeps a refresh that landed since the read from being marked; the
    // `expires_at` one keeps the expiry from ever moving back. Both make a lost race a no-op.
    await this.db
      .prepare(
        `UPDATE cache_entries SET expires_at = ?3, source_status = 'refresh_failed'
      WHERE resource_key = ?1 AND fetched_at = ?2 AND expires_at < ?3`,
      )
      .bind(resourceKey, fetchedAt, expiresAt)
      .run();
  }

  isFresh(entry: CacheEntry, now = new Date()): boolean {
    return Date.parse(entry.expiresAt) > now.getTime();
  }
}
