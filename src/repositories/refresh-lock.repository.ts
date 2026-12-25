export class RefreshLockRepository {
  constructor(private readonly db: D1Database) {}

  // A lease ends when it expires, when it is released, or when the refresh it covers wrote its cache row:
  // the row's `fetched_at` is then at or after `acquired_at`, both from the clock of the same request. The
  // last one is why a refresh that worked deletes nothing, which would be one more row written each time.
  async acquire(resourceKey: string, owner: string, leaseSeconds = 30): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + leaseSeconds * 1_000).toISOString();
    const result = await this.db
      .prepare(`INSERT INTO refresh_leases(resource_key, owner, acquired_at, expires_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(resource_key) DO UPDATE SET owner=excluded.owner, acquired_at=excluded.acquired_at, expires_at=excluded.expires_at
      WHERE refresh_leases.expires_at < ? OR EXISTS (SELECT 1 FROM cache_entries
        WHERE cache_entries.resource_key = refresh_leases.resource_key AND cache_entries.fetched_at >= refresh_leases.acquired_at)`)
      .bind(resourceKey, owner, now.toISOString(), expiresAt, now.toISOString())
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  async release(resourceKey: string, owner: string): Promise<void> {
    await this.db
      .prepare('DELETE FROM refresh_leases WHERE resource_key = ? AND owner = ?')
      .bind(resourceKey, owner)
      .run();
  }
}
