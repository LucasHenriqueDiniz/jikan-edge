import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AnimeRepository } from '../../src/repositories/anime.repository';
import { CatalogueRepository } from '../../src/repositories/catalogue.repository';

// Against the real binding, which passes a JavaScript number as a real: a division in SQL keeps its
// fraction unless it is cast, and only this layer shows it.
const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: import('cloudflare:test').D1Migration[] };
const db = () => bindings.DB;

async function store(ids: number[], payload: (id: number) => unknown = (id) => ({ malId: id })) {
  const insert = db().prepare(
    'INSERT INTO anime(mal_id, title, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?, ?)',
  );
  await db().batch(ids.map((id) => insert.bind(id, 'Title', JSON.stringify(payload(id)), 'now', 'v')));
}

beforeAll(async () => applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS));
beforeEach(async () => {
  await db().prepare('DELETE FROM anime').run();
});

describe('the stored titles by id', () => {
  it('are counted by blocks of ids, inside the range alone', async () => {
    await store([1, 2, 999, 1000, 1001, 2000, 3000, 3001]);
    const catalogue = new CatalogueRepository(db());
    expect(await catalogue.topId('anime')).toBe(3001);
    expect(await catalogue.countBetween('anime', 0, 3000, 1000)).toEqual([
      { block: 0, entries: 4 },
      { block: 1, entries: 2 },
      { block: 2, entries: 1 },
    ]);
    expect(await catalogue.topId('manga')).toBe(0);
  });

  it('are listed after an id, past the ones to skip', async () => {
    await store([5, 1, 30, 21, 7]);
    const list = await new CatalogueRepository(db()).list('anime', 1, 1, 2);
    expect(list).toEqual([{ malId: 7 }, { malId: 21 }]);
  });
});

it('the audience of a title is its rating and genres, and genres stored as names break nothing', async () => {
  await store([1, 2], (id) =>
    id === 1
      ? { rating: 'G - All Ages', genres: [{ malId: 1, name: 'Action' }], demographics: [{ malId: 15, name: 'Kids' }] }
      : { rating: 'Rx - Hentai', genres: ['Hentai'] },
  );
  const audiences = await new AnimeRepository(db()).audiences([1, 2, 3]);
  expect(audiences.map(({ malId, rating }) => [malId, rating])).toEqual([
    [1, 'G - All Ages'],
    [2, 'Rx - Hentai'],
  ]);
  expect(audiences[0].genres).toEqual(expect.arrayContaining([1, 15]));
});
