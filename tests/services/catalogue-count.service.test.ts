import { describe, expect, it } from 'vitest';
import { D1CatalogStore } from '../../src/adapters/d1-catalog-store';
import { CATALOGUE_COUNT_KEY, type CatalogueCount } from '../../src/domain/catalogue';
import { CatalogueCountService, COUNT_POLICY } from '../../src/services/catalogue.service';
import { sqliteD1 } from '../helpers/sqlite-d1';
import { storeAnime, storedAnime } from '../v4/fake-mal';

const HOUR = 3_600_000;

/** The count over a database with these anime, on a clock that each read moves by `readMs`. */
async function counting(ids: number[], readMs = 0) {
  const DB = sqliteD1();
  const own = new D1CatalogStore(DB);
  for (const id of ids) await storeAnime(DB, storedAnime(id));
  const clock = { now: Date.parse('2026-12-29T00:23:00.000Z'), slept: 0 };
  const catalogue = {
    topId: (kind: 'anime') => own.catalogue.topId(kind),
    list: () => Promise.reject(new Error('not read here')),
    countBetween: async (...range: Parameters<typeof own.catalogue.countBetween>) => {
      clock.now += readMs;
      return own.catalogue.countBetween(...range);
    },
  };
  const service = new CatalogueCountService(
    { catalogue, catalogLists: own.catalogLists },
    COUNT_POLICY,
    async (ms) => {
      clock.slept += ms;
    },
    () => clock.now,
  );
  const stored = () => own.catalogLists.get<CatalogueCount>(CATALOGUE_COUNT_KEY);
  return { DB, service, stored, clock };
}

describe('the daily count of the catalogue', () => {
  it('counts each block of a thousand ids, in ranges with a pause before each', async () => {
    const { service, stored, clock } = await counting([1, 1000, 1001, 3001, 7500]);
    expect(await service.run()).toEqual({ reads: 3, entries: 5, stoppedBy: 'done' });
    expect(await stored()).toEqual({
      countedAt: '2026-12-29T00:23:00.000Z',
      blocks: { anime: [2, 1, 0, 1, 0, 0, 0, 1], manga: [], characters: [], people: [] },
    });
    expect(clock.slept).toBe(3 * COUNT_POLICY.pauseMs);
  });

  it('runs once a day', async () => {
    const { DB, service, stored, clock } = await counting([1]);
    await service.run();
    await storeAnime(DB, storedAnime(2));
    clock.now += 6 * HOUR;
    expect(await service.run()).toMatchObject({ reads: 0, stoppedBy: 'recent' });
    clock.now += 18 * HOUR;
    expect(await service.run()).toMatchObject({ stoppedBy: 'done' });
    expect((await stored())?.blocks.anime).toEqual([2]);
  });

  it('keeps the count of the day before when a read is slow', async () => {
    const { DB, service, stored, clock } = await counting([1], COUNT_POLICY.slowMs);
    await service.run();
    const before = await stored();
    expect(before).not.toBeNull();
    await storeAnime(DB, storedAnime(2));
    clock.now += 24 * HOUR;
    const slow = await counting([1, 2], COUNT_POLICY.slowMs + 1);
    expect(await slow.service.run()).toMatchObject({ reads: 1, stoppedBy: 'slow' });
    expect(await slow.stored()).toBeNull();
    expect(await stored()).toEqual(before);
  });

  it('stores nothing for an empty database', async () => {
    const { service, stored } = await counting([]);
    expect(await service.run()).toMatchObject({ stoppedBy: 'empty' });
    expect(await stored()).toBeNull();
  });
});
