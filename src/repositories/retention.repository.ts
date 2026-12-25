import type { PrunedPage } from '../ports/driven/catalog-store.port';

// One page of the table in the order it is stored, found by key: it reads `limit` rows and stops.
const PAGE = [
  'SELECT count(*) AS scanned, max(position) AS last,',
  'json_group_array(resource_key) FILTER (WHERE expires_at < ?2) AS expired',
  'FROM (SELECT rowid AS position, resource_key, expires_at FROM cache_entries WHERE rowid > ?1 ORDER BY rowid LIMIT ?3)',
].join(' ');

// The deletes check the expiry again: a request may have refreshed one of these keys since the page was
// read, and its new copy must stay.
const STILL_EXPIRED =
  'SELECT resource_key FROM cache_entries WHERE resource_key IN (SELECT value FROM json_each(?1)) AND expires_at < ?2';

/**
 * Removes cache entries that expired long ago, with the `catalog_lists` payload and the refresh lease
 * stored under the same key.
 *
 * Why (2026-11-16): nothing ever deleted a cache row, and the production database had reached
 * 4.46 GB of D1's 10 GB ceiling, which cannot be raised. More than half of `cache_entries` was the
 * friends lists one scraper requested between 2026-10-19 and 2026-11-08, expired weeks before and
 * never asked for again. D1 gives the space back as soon as rows are deleted — measured on the
 * preview database: 69.8 MB of rows deleted, 1.4 MB left.
 *
 * It walks the table a page at a time instead of asking for the oldest expiry (2026-12-25, issue #66). That
 * question needs an index on `expires_at`, which every refresh then rewrote: one in five of all the rows
 * production wrote, for a cleanup that deleted 1,440 entries that day.
 *
 * Only `catalog_lists` loses its payload. An entry whose payload lives elsewhere — a title's
 * detail row, which `/v1/random/*` draws from, or a user's list entries — loses only its cache row:
 * the next request refetches it, and in the meantime there is simply no stale copy to fall back on
 * for something nobody asked for in the retention window.
 *
 * The deletes are one `batch()`, so they commit together: a payload never outlives its cache row half a
 * batch later, and a failure removes nothing.
 */
export class RetentionRepository {
  constructor(private readonly db: D1Database) {}

  async prunePage(after: number, cutoff: string, limit: number): Promise<PrunedPage> {
    const { results, meta } = await this.db
      .prepare(PAGE)
      .bind(after, cutoff, limit)
      .all<{ scanned: number; last: number | null; expired: string }>();
    const [{ scanned, last, expired }] = results;
    const page = { scanned, last: last ?? after, cacheEntries: 0, payloads: 0, databaseBytes: meta.size_after ?? 0 };
    if (expired === '[]') return page;
    const [payloads, , entries] = await this.db.batch(
      [
        `DELETE FROM catalog_lists WHERE resource_key IN (${STILL_EXPIRED})`,
        // Only a lease as old as the entry: a newer one belongs to a refresh that is running.
        `DELETE FROM refresh_leases WHERE resource_key IN (${STILL_EXPIRED}) AND expires_at < ?2`,
        `DELETE FROM cache_entries WHERE resource_key IN (${STILL_EXPIRED})`,
      ].map((sql) => this.db.prepare(sql).bind(expired, cutoff)),
    );
    return {
      ...page,
      cacheEntries: entries.meta.changes ?? 0,
      payloads: payloads.meta.changes ?? 0,
      databaseBytes: entries.meta.size_after ?? 0,
    };
  }
}
