import type { CatalogueKind } from '../domain/catalogue';
import { withCleanText } from '../domain/text';

// Only a character and a person have one.
const cleanAbout = withCleanText('about');

// The kind to table map is what makes the interpolation below safe, as in `RandomRepository`.
const TABLES: Record<CatalogueKind, string> = {
  anime: 'anime',
  manga: 'manga',
  characters: 'characters',
  people: 'people',
};

/** Reads the detail tables in the order of their ids. Every statement is a range of the primary key. */
export class CatalogueRepository {
  constructor(private readonly db: D1Database) {}

  async topId(kind: CatalogueKind): Promise<number> {
    const row = await this.db.prepare(`SELECT max(mal_id) AS top FROM ${TABLES[kind]}`).first<{ top: number | null }>();
    return row?.top ?? 0;
  }

  // The cast is for D1, which binds a JavaScript number as a real: the division would keep its fraction.
  async countBetween(
    kind: CatalogueKind,
    after: number,
    upTo: number,
    blockSize: number,
  ): Promise<{ block: number; entries: number }[]> {
    const { results } = await this.db
      .prepare(
        `SELECT CAST((mal_id - 1) / ?3 AS INTEGER) AS block, count(*) AS entries FROM ${TABLES[kind]} WHERE mal_id > ?1 AND mal_id <= ?2 GROUP BY block`,
      )
      .bind(after, upTo, blockSize)
      .all<{ block: number; entries: number }>();
    return results;
  }

  // The skipped rows are read for their id alone, in the inner query: the payloads they carry are not.
  async list(kind: CatalogueKind, after: number, skip: number, limit: number): Promise<unknown[]> {
    const table = TABLES[kind];
    const { results } = await this.db
      .prepare(
        `SELECT payload_json FROM ${table} WHERE mal_id IN (SELECT mal_id FROM ${table} WHERE mal_id > ?1 ORDER BY mal_id LIMIT ?2 OFFSET ?3) ORDER BY mal_id`,
      )
      .bind(after, limit, skip)
      .all<{ payload_json: string }>();
    return results.map((row) => cleanAbout(JSON.parse(row.payload_json)));
  }
}
