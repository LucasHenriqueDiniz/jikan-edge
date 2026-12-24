import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations, env } from 'cloudflare:test';
import { AnimeRepository } from '../../src/repositories/anime.repository';

// Against a real SQLite, because what is under test is the SQL: more ids than D1 takes as bound values,
// and payloads that have no broadcast.
const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: import('cloudflare:test').D1Migration[] };
const db = () => bindings.DB;
const READ_AT = '2026-12-24T00:00:00.000Z';

async function anime(malId: number, payload: Record<string, unknown>) {
  await db()
    .prepare('INSERT INTO anime(mal_id, title, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?, ?)')
    .bind(malId, 'Title', JSON.stringify(payload), READ_AT, 'v')
    .run();
}

beforeAll(async () => applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS));
beforeEach(async () => {
  await db().prepare('DELETE FROM anime').run();
});

describe('the broadcasts of the stored anime', () => {
  const broadcast = { day: 'Sundays', time: '23:15', timezone: 'JST', string: 'Sundays at 23:15 (JST)' };

  it('come for the ids asked that are stored with one, however many ids there are', async () => {
    await anime(150, { broadcast });
    await anime(151, { broadcast: { day: null, time: null, timezone: null, string: null } });
    await anime(152, { broadcast: 'Sundays at 23:15 (JST)' });
    await anime(153, {});
    await anime(900, { broadcast });

    const asked = Array.from({ length: 200 }, (_, index) => index + 1);
    expect(await new AnimeRepository(db()).broadcasts(asked)).toEqual([
      { malId: 150, broadcast, fetchedAt: READ_AT },
      { malId: 151, broadcast: { day: null, time: null, timezone: null, string: null }, fetchedAt: READ_AT },
    ]);
  });

  it('are none for an empty week', async () => {
    expect(await new AnimeRepository(db()).broadcasts([])).toEqual([]);
  });
});
