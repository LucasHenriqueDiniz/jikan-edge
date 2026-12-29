import type { AnimeDetail, Broadcast } from '../domain/anime';
import type { StoredAudience, StoredBroadcast } from '../ports/driven/catalog-store.port';

export class AnimeRepository {
  constructor(private readonly db: D1Database) {}
  async get(malId: number): Promise<AnimeDetail | null> {
    const row = await this.db
      .prepare('SELECT payload_json FROM anime WHERE mal_id=?')
      .bind(malId)
      .first<{ payload_json: string }>();
    return row ? (JSON.parse(row.payload_json) as AnimeDetail) : null;
  }
  // The ids go as one JSON value: D1 takes at most 100 bound values. A row of the first version, from before
  // 2026-07-30, has its genres and studios as plain names, which is not the shape a title has now.
  async getMany(malIds: number[]): Promise<AnimeDetail[]> {
    const { results } = await this.db
      .prepare(
        `SELECT payload_json FROM anime WHERE mal_id IN (SELECT value FROM json_each(?)) AND parser_version<>'anime-html-v1'`,
      )
      .bind(JSON.stringify(malIds))
      .all<{ payload_json: string }>();
    return results.map((row) => JSON.parse(row.payload_json) as AnimeDetail);
  }
  // One JSON value, for the same reason: a week has some 130 titles.
  // A payload written before 2026-07-30 has no `broadcast`, or a string there.
  async broadcasts(malIds: number[]): Promise<StoredBroadcast[]> {
    const { results } = await this.db
      .prepare(
        `SELECT mal_id AS malId, json_extract(payload_json, '$.broadcast') AS broadcast, fetched_at AS fetchedAt
        FROM anime WHERE mal_id IN (SELECT value FROM json_each(?)) AND json_type(payload_json, '$.broadcast')='object'`,
      )
      .bind(JSON.stringify(malIds))
      .all<{ malId: number; broadcast: string; fetchedAt: string }>();
    return results.map((row) => ({ ...row, broadcast: JSON.parse(row.broadcast) as Broadcast }));
  }
  async audiences(malIds: number[]): Promise<StoredAudience[]> {
    const ids = (list: string) =>
      `(SELECT json_group_array(json_extract(value, '$.malId')) FROM json_each(payload_json, '$.${list}') WHERE type='object')`;
    const { results } = await this.db
      .prepare(
        `SELECT mal_id AS malId, json_extract(payload_json, '$.rating') AS rating, ${ids('genres')} AS genres, ${ids('demographics')} AS demographics
        FROM anime WHERE mal_id IN (SELECT value FROM json_each(?)) AND parser_version<>'anime-html-v1'`,
      )
      .bind(JSON.stringify(malIds))
      .all<{ malId: number; rating: string | null; genres: string; demographics: string }>();
    return results.map(({ malId, rating, genres, demographics }) => ({
      malId,
      rating,
      genres: [...JSON.parse(genres), ...JSON.parse(demographics)],
    }));
  }
  async put(detail: AnimeDetail, fetchedAt: string, version: string): Promise<void> {
    await this.db
      .prepare(`INSERT INTO anime(mal_id, title, payload_json, fetched_at, parser_version)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(mal_id) DO UPDATE SET title=excluded.title, payload_json=excluded.payload_json, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version`)
      .bind(detail.malId, detail.title, JSON.stringify(detail), fetchedAt, version)
      .run();
  }
}
