import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompanyTitles } from '../../src/domain/producer-list';
import { CENSUS_CRON, scheduled } from '../../src/scheduled';
import { ProducerCensusService } from '../../src/services/producer-census.service';
import { OVERLOADED } from '../helpers/stub-database';
import { readFileSync } from 'node:fs';

const company = (malId: number, name: string, count: number): CompanyTitles => ({ malId, name, count });

function run(top: number, answers: (CompanyTitles[] | Error)[]) {
  const ranges: [number, number][] = [];
  const stored: [string, unknown][] = [];
  const slept: number[] = [];
  const census = {
    topAnimeId: async () => top,
    async companiesBetween(after: number, upTo: number) {
      const answer = answers[ranges.length];
      ranges.push([after, upTo]);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  const catalog = {
    get: async () => null,
    put: async (key: string, value: unknown) => void stored.push([key, value]),
  };
  const policy = { idsPerRead: 100, pauseMs: 5 };
  const service = new ProducerCensusService(census, catalog, policy, async (ms) => void slept.push(ms));
  return service.run().then((report) => ({ report, ranges, stored, slept }));
}

describe('ProducerCensusService', () => {
  it('adds up what each range found and stores one list, in id order', async () => {
    const { report, ranges, stored, slept } = await run(250, [
      [company(569, 'MAPPA', 2), company(17, 'Aniplex', 5)],
      [],
      [company(569, 'MAPPA', 3)],
    ]);

    expect(ranges).toEqual([
      [0, 100],
      [100, 200],
      [200, 300],
    ]);
    expect(stored).toEqual([['catalog:producers:census', [company(17, 'Aniplex', 5), company(569, 'MAPPA', 5)]]]);
    expect(report).toEqual({ reads: 3, companies: 2, stoppedBy: 'done' });
    expect(slept).toEqual([5, 5]);
  });

  it('stores nothing when a read fails, and stops asking', async () => {
    const { report, ranges, stored } = await run(250, [[company(569, 'MAPPA', 2)], new Error(OVERLOADED), []]);

    expect(stored).toEqual([]);
    expect(ranges).toHaveLength(2);
    expect(report).toMatchObject({ stoppedBy: 'error', error: OVERLOADED });
  });

  it('stores nothing when no anime is stored', async () => {
    const { report, stored } = await run(0, []);
    expect(stored).toEqual([]);
    expect(report).toMatchObject({ reads: 0, stoppedBy: 'empty' });
  });
});

describe('the trigger of the census', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is one of the crons of the Worker', () => {
    expect(readFileSync('wrangler.jsonc', 'utf8')).toContain(`"${CENSUS_CRON}"`);
  });

  it.each([
    [CENSUS_CRON, 'producer_census'],
    ['*/10 * * * *', 'cache_retention'],
  ])('%s runs %s', async (cron, type) => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await scheduled({ cron } as ScheduledController, {} as never);
    expect(JSON.parse(warned.mock.calls[0][0] as string)).toMatchObject({ type });
  });
});
