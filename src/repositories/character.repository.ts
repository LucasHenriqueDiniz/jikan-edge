import { withCleanText } from '../domain/text';
import type { CharacterDetail } from '../domain/character';

const cleanAbout = withCleanText('about');

export class CharacterRepository {
  constructor(private readonly db: D1Database) {}
  async get(malId: number): Promise<CharacterDetail | null> {
    const row = await this.db
      .prepare('SELECT payload_json FROM characters WHERE mal_id=?')
      .bind(malId)
      .first<{ payload_json: string }>();
    return row ? cleanAbout(JSON.parse(row.payload_json) as CharacterDetail) : null;
  }
  async getMany(malIds: number[]): Promise<CharacterDetail[]> {
    const { results } = await this.db
      .prepare('SELECT payload_json FROM characters WHERE mal_id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(malIds))
      .all<{ payload_json: string }>();
    return results.map((row) => cleanAbout(JSON.parse(row.payload_json) as CharacterDetail));
  }
  async put(detail: CharacterDetail, fetchedAt: string, version: string): Promise<void> {
    await this.db
      .prepare(`INSERT INTO characters(mal_id, name, payload_json, fetched_at, parser_version)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(mal_id) DO UPDATE SET name=excluded.name, payload_json=excluded.payload_json, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version`)
      .bind(detail.malId, detail.name, JSON.stringify(detail), fetchedAt, version)
      .run();
  }
}
