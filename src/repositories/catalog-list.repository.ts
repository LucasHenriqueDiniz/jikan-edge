export class CatalogListRepository {
  constructor(private readonly db: D1Database) {}
  async get<T>(resourceKey: string): Promise<T | null> {
    const row = await this.db
      .prepare('SELECT payload_json FROM catalog_lists WHERE resource_key=?')
      .bind(resourceKey)
      .first<{ payload_json: string }>();
    return row ? (JSON.parse(row.payload_json) as T) : null;
  }
  // A list that came back the same is left as it is, and D1 bills nothing for it. `fetched_at` is then when
  // this payload was first read; when it was last checked is in `cache_entries`, which every answer uses.
  async put<T>(resourceKey: string, payload: T, fetchedAt: string, version: string): Promise<void> {
    await this.db
      .prepare(`INSERT INTO catalog_lists(resource_key, payload_json, fetched_at, parser_version)
      VALUES (?, ?, ?, ?) ON CONFLICT(resource_key) DO UPDATE SET payload_json=excluded.payload_json, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version
      WHERE catalog_lists.payload_json <> excluded.payload_json OR catalog_lists.parser_version <> excluded.parser_version`)
      .bind(resourceKey, JSON.stringify(payload), fetchedAt, version)
      .run();
  }
}
