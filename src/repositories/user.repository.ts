import { LIST_PARSER_VERSION, type MediaType, type UserMediaListEntry } from '../domain/list-entry';
import { PARSER_VERSION, type UserProfile, type UserStatistics } from '../domain/user';

// Mirrors the `users` table in migration 0001 (plus `about_html`, added by 0014): the four columns declared NOT NULL (plus the primary
// key) are `string`, the rest are nullable. Reading the row as `Record<string, string | null>` and
// asserting the difference away with `!` said the same thing, but said it four times and in a place
// where nothing checks it against the schema.
type UserRow = {
  username_key: string;
  canonical_username: string;
  profile_url: string;
  avatar_url: string | null;
  about: string | null;
  about_html: string | null;
  gender: string | null;
  location: string | null;
  birthday: string | null;
  joined_at: string | null;
  last_online_at: string | null;
  fetched_at: string;
};

// The columns of a list entry besides its key, with the field of the entry each one stores.
const ENTRY_FIELDS = {
  title: 'title',
  image_url: 'imageUrl',
  status: 'status',
  score: 'score',
  progress: 'progress',
  total: 'total',
  started_at: 'startedAt',
  finished_at: 'finishedAt',
  updated_at: 'updatedAt',
} as const;
const ENTRY_COLUMNS = Object.keys(ENTRY_FIELDS);
const COMPARED_COLUMNS = [...ENTRY_COLUMNS, 'parser_version'];

/** Entries per statement: some 200 KB of JSON, far under the 2 MB D1 takes in one value. */
const ENTRIES_PER_STATEMENT = 500;

// Inserts the entries of a JSON array, and rewrites a stored one only when something in it changed.
const UPSERT_ENTRIES = [
  `INSERT INTO user_media_list_entries(username_key, media_type, mal_id, ${COMPARED_COLUMNS.join(', ')}, fetched_at)`,
  "SELECT ?1, ?2, value->>'malId',",
  `${Object.values(ENTRY_FIELDS)
    .map((field) => `value->>'${field}'`)
    .join(', ')}, ?3, value->>'fetchedAt'`,
  // `WHERE true` is what tells SQLite that the ON after it is not a join's.
  'FROM json_each(?4) WHERE true',
  'ON CONFLICT(username_key, media_type, mal_id) DO UPDATE SET',
  [...COMPARED_COLUMNS, 'fetched_at'].map((column) => `${column}=excluded.${column}`).join(', '),
  `WHERE ${COMPARED_COLUMNS.map((column) => `user_media_list_entries.${column} IS NOT excluded.${column}`).join(' OR ')}`,
].join(' ');

export class UserRepository {
  constructor(private readonly db: D1Database) {}

  async getProfile(key: string): Promise<UserProfile | null> {
    const row = await this.db.prepare('SELECT * FROM users WHERE username_key = ?').bind(key).first<UserRow>();
    if (!row) return null;
    return {
      username: row.username_key,
      canonicalUsername: row.canonical_username,
      profileUrl: row.profile_url,
      avatarUrl: row.avatar_url,
      about: row.about,
      aboutHtml: row.about_html,
      gender: row.gender,
      location: row.location,
      birthday: row.birthday,
      joinedAt: row.joined_at,
      lastOnlineAt: row.last_online_at,
      fetchedAt: row.fetched_at,
    };
  }

  async getStatistics(key: string): Promise<UserStatistics | null> {
    const row = await this.db
      .prepare('SELECT anime_json, manga_json FROM user_statistics WHERE username_key = ?')
      .bind(key)
      .first<{ anime_json: string; manga_json: string }>();
    return row ? { anime: JSON.parse(row.anime_json), manga: JSON.parse(row.manga_json) } : null;
  }

  async saveProfile(profile: UserProfile, stats: UserStatistics): Promise<void> {
    const key = profile.username.toLowerCase();
    await this.db.batch([
      this.db
        .prepare(`INSERT INTO users(username_key, canonical_username, profile_url, avatar_url, about, about_html, gender, location, birthday, joined_at, last_online_at, fetched_at, parser_version, source_status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(username_key) DO UPDATE SET canonical_username=excluded.canonical_username, profile_url=excluded.profile_url, avatar_url=excluded.avatar_url, about=excluded.about, about_html=excluded.about_html, gender=excluded.gender, location=excluded.location, birthday=excluded.birthday, joined_at=excluded.joined_at, last_online_at=excluded.last_online_at, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version, source_status=excluded.source_status`)
        .bind(
          key,
          profile.canonicalUsername,
          profile.profileUrl,
          profile.avatarUrl,
          profile.about,
          profile.aboutHtml,
          profile.gender,
          profile.location,
          profile.birthday,
          profile.joinedAt,
          profile.lastOnlineAt,
          profile.fetchedAt,
          PARSER_VERSION,
          'success',
        ),
      this.db
        .prepare(`INSERT INTO user_statistics(username_key, anime_json, manga_json, fetched_at, parser_version) VALUES(?,?,?,?,?)
        ON CONFLICT(username_key) DO UPDATE SET anime_json=excluded.anime_json, manga_json=excluded.manga_json, fetched_at=excluded.fetched_at, parser_version=excluded.parser_version`)
        .bind(key, JSON.stringify(stats.anime), JSON.stringify(stats.manga), profile.fetchedAt, PARSER_VERSION),
    ]);
  }

  // Writes only what changed: a list is read again every two hours while somebody asks for it, and deleting
  // it whole to insert it back wrote five rows per entry each time (2026-12-25).
  async replaceList(key: string, mediaType: MediaType, entries: UserMediaListEntry[]): Promise<void> {
    const statements = [
      this.db
        .prepare(
          'DELETE FROM user_media_list_entries WHERE username_key = ? AND media_type = ? AND mal_id NOT IN (SELECT value FROM json_each(?))',
        )
        .bind(key, mediaType, JSON.stringify(entries.map((entry) => entry.malId))),
    ];
    for (let start = 0; start < entries.length; start += ENTRIES_PER_STATEMENT) {
      const chunk = JSON.stringify(entries.slice(start, start + ENTRIES_PER_STATEMENT));
      statements.push(this.db.prepare(UPSERT_ENTRIES).bind(key, mediaType, LIST_PARSER_VERSION, chunk));
    }
    await this.db.batch(statements);
  }

  async listEntries(
    key: string,
    mediaType: MediaType,
    page: number,
    limit: number,
  ): Promise<{ entries: UserMediaListEntry[]; total: number }> {
    const offset = (page - 1) * limit;
    const [count, rows] = await this.db.batch([
      this.db
        .prepare('SELECT COUNT(*) AS total FROM user_media_list_entries WHERE username_key = ? AND media_type = ?')
        .bind(key, mediaType),
      this.db
        .prepare(
          'SELECT * FROM user_media_list_entries WHERE username_key = ? AND media_type = ? ORDER BY title LIMIT ? OFFSET ?',
        )
        .bind(key, mediaType, limit, offset),
    ]);
    const total = Number((count.results[0] as { total: number } | undefined)?.total ?? 0);
    const entries = rows.results.map((row) => {
      const item = row as unknown as Record<string, string | number | null>;
      return {
        username: key,
        mediaType,
        malId: Number(item.mal_id),
        title: String(item.title),
        imageUrl: item.image_url as string | null,
        status: item.status as string | null,
        score: item.score === null ? null : Number(item.score),
        progress: item.progress === null ? null : Number(item.progress),
        total: item.total === null ? null : Number(item.total),
        startedAt: item.started_at as string | null,
        finishedAt: item.finished_at as string | null,
        updatedAt: item.updated_at as string | null,
        fetchedAt: String(item.fetched_at),
      };
    });
    return { entries, total };
  }
}
