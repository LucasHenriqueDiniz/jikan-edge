import type { ProducerDetail } from '../domain/producer';

export class ProducerRepository {
  constructor(private readonly db: D1Database) {}
  async get(malId: number): Promise<ProducerDetail | null> {
    const row = await this.db
      .prepare('SELECT payload_json FROM producers WHERE mal_id=?')
      .bind(malId)
      .first<{ payload_json: string }>();
    return row ? (JSON.parse(row.payload_json) as ProducerDetail) : null;
  }
  async getMany(malIds: number[]): Promise<ProducerDetail[]> {
    const { results } = await this.db
      .prepare('SELECT payload_json FROM producers WHERE mal_id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(malIds))
      .all<{ payload_json: string }>();
    return results.map((row) => JSON.parse(row.payload_json) as ProducerDetail);
  }
  async put(detail: ProducerDetail, fetchedAt: string, version: string): Promise<void> {
    await this.db
      .prepare(`INSERT INTO producers(mal_id, name, payload_json, fetched_at, parser_version)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(mal_id) DO UPDATE SET name=excluded.name, payload_json=excluded.payload_json, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version`)
      .bind(detail.malId, detail.name, JSON.stringify(detail), fetchedAt, version)
      .run();
  }
}
