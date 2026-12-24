import { describe, expect, it } from 'vitest';
import type { RuntimeConfig } from '../../src/config/env';
import { PRODUCER_LIST_PARSER_VERSION } from '../../src/domain/producer-list';
import type { CatalogSource } from '../../src/ports/driven/catalog-source.port';
import type { CatalogStore } from '../../src/ports/driven/catalog-store.port';
import { ProducerService } from '../../src/services/producer.service';

const bones = { malId: 4, name: 'Bones', count: 173, url: 'https://myanimelist.net/anime/producer/4' };
const census = [
  { malId: 4, name: 'Bones', count: 173 },
  { malId: 569, name: 'MAPPA', count: 127 },
];

// Everything is saved and fresh, so an answer that needed MyAnimeList would fail here.
function service(saved: Record<string, unknown>) {
  const store = {
    cacheEntries: {
      get: async (resourceKey: string) => ({
        resourceKey,
        fetchedAt: '2026-12-24T12:00:00.000Z',
        expiresAt: '2999-01-01T00:00:00.000Z',
        sourceStatus: 'success',
        parserVersion: PRODUCER_LIST_PARSER_VERSION,
      }),
      isFresh: () => true,
    },
    catalogLists: { get: async (key: string) => saved[key] ?? null },
  } as unknown as CatalogStore;
  const source = {
    getHtml: async () => {
      throw new Error('MyAnimeList was asked');
    },
  } as unknown as CatalogSource;
  return new ProducerService(store, source, {} as RuntimeConfig);
}

describe('GET /v1/producers', () => {
  const complete = service({ 'catalog:producers': [bones], 'catalog:producers:census': census });

  it('finds a producer that the directory of MyAnimeList leaves out (#70)', async () => {
    expect((await complete.list(' Mappa ', 'r')).data).toEqual([
      { malId: 569, name: 'MAPPA', count: 127, url: 'https://myanimelist.net/anime/producer/569' },
    ]);
  });

  it('lists them all when nothing is searched', async () => {
    expect((await complete.list(undefined, 'r')).data.map((entry) => entry.name)).toEqual(['Bones', 'MAPPA']);
  });

  it('answers with the directory alone while there is no census', async () => {
    const fresh = service({ 'catalog:producers': [bones] });
    expect((await fresh.list(undefined, 'r')).data).toEqual([bones]);
    expect((await fresh.list('mappa', 'r')).data).toEqual([]);
  });
});
