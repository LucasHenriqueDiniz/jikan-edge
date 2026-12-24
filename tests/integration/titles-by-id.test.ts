import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations, env } from 'cloudflare:test';
import { AnimeRepository } from '../../src/repositories/anime.repository';
import { MangaRepository } from '../../src/repositories/manga.repository';

// Against a real SQLite, because what is under test is the SQL.
const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: import('cloudflare:test').D1Migration[] };
const db = () => bindings.DB;

beforeAll(async () => applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS));

describe.each([
  ['anime', () => new AnimeRepository(db())],
  ['manga', () => new MangaRepository(db())],
] as const)('several stored %s', (table, repository) => {
  const save = (malId: number, version: string) =>
    db()
      .prepare(`INSERT INTO ${table}(mal_id, title, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?, ?)`)
      .bind(malId, 'Title', JSON.stringify({ malId }), '2026-12-24T00:00:00.000Z', version)
      .run();
  beforeEach(async () => {
    await db().prepare(`DELETE FROM ${table}`).run();
  });

  it('come for the ids that are stored, but not in the shape of the first version', async () => {
    await save(1, `${table}-html-v3`);
    await save(2, `${table}-html-v1`);
    await save(150, `${table}-html-v2`);
    await save(900, `${table}-html-v3`);

    const asked = Array.from({ length: 200 }, (_, index) => 200 - index);
    const found = (await repository().getMany(asked)) as { malId: number }[];
    expect(found.map((title) => title.malId).sort((a, b) => a - b)).toEqual([1, 150]);
    expect(await repository().getMany([])).toEqual([]);
  });
});
