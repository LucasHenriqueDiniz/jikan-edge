import type { CompanyTitles } from '../domain/producer-list';

// Every company named by the anime in a range of ids, with how many of them name it. An anime counts
// once for a company that is in two roles, which is how MyAnimeList counts in its own directory.
//
// The aliases avoid `id`: `json_each` has a column of that name, and `GROUP BY` would take it instead.
//
// `type = 'object'`: a payload written before 2026-07-30 holds these lists as plain names, with no id.
const COMPANIES_SQL = [
  'SELECT company AS malId, max(company_name) AS name, count(*) AS count FROM (',
  "SELECT a.mal_id, json_extract(c.value, '$.malId') AS company, max(json_extract(c.value, '$.name')) AS company_name",
  'FROM anime AS a,',
  "(SELECT '$.studios' AS path UNION ALL SELECT '$.producers' UNION ALL SELECT '$.licensors') AS role,",
  'json_each(a.payload_json, role.path) AS c',
  "WHERE a.mal_id > ?1 AND a.mal_id <= ?2 AND c.type = 'object'",
  'GROUP BY a.mal_id, company',
  ') WHERE company IS NOT NULL AND company_name IS NOT NULL GROUP BY company',
].join(' ');

/** Counts the companies of the stored anime. The caller sets the size of each read: see `CENSUS_POLICY`. */
export class ProducerCensusRepository {
  constructor(private readonly db: D1Database) {}

  async topAnimeId(): Promise<number> {
    const row = await this.db.prepare('SELECT max(mal_id) AS top FROM anime').first<{ top: number | null }>();
    return row?.top ?? 0;
  }

  async companiesBetween(after: number, upTo: number): Promise<CompanyTitles[]> {
    return (await this.db.prepare(COMPANIES_SQL).bind(after, upTo).all<CompanyTitles>()).results;
  }
}
