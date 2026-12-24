import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations, env } from 'cloudflare:test';
import { D1CatalogStore } from '../../src/adapters/d1-catalog-store';
import { ProducerCensusRepository } from '../../src/repositories/producer-census.repository';
import { ProducerCensusService } from '../../src/services/producer-census.service';

// Against a real SQLite, because what is under test is the SQL: who is counted, and once per anime.
const bindings = env as unknown as { DB: D1Database; TEST_MIGRATIONS: import('cloudflare:test').D1Migration[] };
const db = () => bindings.DB;

const ref = (malId: number, name: string) => ({ malId, name, url: `https://myanimelist.net/anime/producer/${malId}` });
async function anime(malId: number, payload: Record<string, unknown>) {
  await db()
    .prepare('INSERT INTO anime(mal_id, title, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?, ?)')
    .bind(malId, 'Title', JSON.stringify(payload), '2026-12-24T00:00:00.000Z', 'v')
    .run();
}

beforeAll(async () => applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS));
beforeEach(async () => {
  for (const table of ['anime', 'catalog_lists']) await db().prepare(`DELETE FROM ${table}`).run();
});

describe('the companies of the stored anime', () => {
  it('counts studios, producers and licensors, an anime once for each company', async () => {
    await anime(1, {
      studios: [ref(14, 'Sunrise')],
      producers: [ref(17, 'Aniplex')],
      licensors: [ref(102, 'Funimation')],
    });
    await anime(2, { studios: [ref(17, 'Aniplex')], producers: [ref(17, 'Aniplex')], licensors: [] });
    await anime(3, { studios: ['Sunrise'], producers: [], licensors: null });

    expect(await new ProducerCensusRepository(db()).companiesBetween(0, 100)).toEqual([
      { malId: 14, name: 'Sunrise', count: 1 },
      { malId: 17, name: 'Aniplex', count: 2 },
      { malId: 102, name: 'Funimation', count: 1 },
    ]);
  });

  it('reads the range it was given, the first id out and the last one in', async () => {
    for (const malId of [10, 11, 20, 21]) await anime(malId, { studios: [ref(malId, `Studio ${malId}`)] });

    const found = await new ProducerCensusRepository(db()).companiesBetween(10, 20);
    expect(found.map((company) => company.malId)).toEqual([11, 20]);
  });

  it('is stored whole after a run over several ranges', async () => {
    await anime(5, { studios: [ref(569, 'MAPPA')] });
    await anime(25, { studios: [ref(569, 'MAPPA')], producers: [ref(17, 'Aniplex')] });
    const store = new D1CatalogStore(db());
    const policy = { idsPerRead: 10, pauseMs: 0 };

    const report = await new ProducerCensusService(store.producerCensus, store.catalogLists, policy).run();

    expect(report).toEqual({ reads: 3, companies: 2, stoppedBy: 'done' });
    expect(await store.catalogLists.get('catalog:producers:census')).toEqual([
      { malId: 17, name: 'Aniplex', count: 1 },
      { malId: 569, name: 'MAPPA', count: 2 },
    ]);
  });
});
