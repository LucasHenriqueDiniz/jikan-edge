import type { MangaDetail } from '../domain/manga';

export class MangaRepository {
  constructor(private readonly db: D1Database) {}
  async get(malId: number): Promise<MangaDetail | null> {
    const row = await this.db
      .prepare('SELECT payload_json FROM manga WHERE mal_id=?')
      .bind(malId)
      .first<{ payload_json: string }>();
    return row ? (JSON.parse(row.payload_json) as MangaDetail) : null;
  }
  // The ids go as one JSON value: D1 takes at most 100 bound values. A row of the first version, from before
  // 2026-07-30, has its genres and studios as plain names, which is not the shape a title has now.
  async getMany(malIds: number[]): Promise<MangaDetail[]> {
    const { results } = await this.db
      .prepare(
        `SELECT payload_json FROM manga WHERE mal_id IN (SELECT value FROM json_each(?)) AND parser_version<>'manga-html-v1'`,
      )
      .bind(JSON.stringify(malIds))
      .all<{ payload_json: string }>();
    return results.map((row) => JSON.parse(row.payload_json) as MangaDetail);
  }
  async put(detail: MangaDetail, fetchedAt: string, version: string): Promise<void> {
    await this.db
      .prepare(`INSERT INTO manga(mal_id, title, payload_json, fetched_at, parser_version)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(mal_id) DO UPDATE SET title=excluded.title, payload_json=excluded.payload_json, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version`)
      .bind(detail.malId, detail.title, JSON.stringify(detail), fetchedAt, version)
      .run();
  }
}
