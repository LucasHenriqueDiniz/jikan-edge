import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrunedPage } from '../../src/ports/driven/catalog-store.port';
import { scheduled } from '../../src/scheduled';
import {
  CacheRetentionService,
  RETENTION_POLICY,
  RETENTION_POSITION_KEY,
} from '../../src/services/cache-retention.service';
import { OVERLOADED } from '../helpers/stub-database';

const NOW = Date.parse('2026-11-16T12:00:00.000Z');

/**
 * A table of `rows` cache entries at positions 1 to `rows`, two of them deleted by each page. `failAt` is the
 * page that fails, counted from 1.
 */
function table(rows: number, failAt = Number.POSITIVE_INFINITY) {
  const calls: { after: number; cutoff: string; limit: number }[] = [];
  const store = {
    async prunePage(after: number, cutoff: string, limit: number): Promise<PrunedPage> {
      calls.push({ after, cutoff, limit });
      if (calls.length === failAt) throw new Error(OVERLOADED);
      const scanned = Math.min(limit, rows - after);
      return { scanned, last: after + scanned, cacheEntries: 2, payloads: 1, databaseBytes: 4e9 - calls.length };
    },
  };
  return { store, calls };
}

/** The row the position is kept in, `null` before the first run. */
function savedPosition(position: number | null = null) {
  const saved: number[] = [];
  const catalog = {
    get: async (key: string) => (key === RETENTION_POSITION_KEY ? (saved.at(-1) ?? position) : null),
    put: async (key: string, value: unknown) => {
      if (key === RETENTION_POSITION_KEY) saved.push(value as number);
    },
  } as unknown as ConstructorParameters<typeof CacheRetentionService>[1];
  return { catalog, saved };
}

function recordingClock() {
  const slept: number[] = [];
  return { clock: { now: () => NOW, sleep: async (ms: number) => void slept.push(ms) }, slept };
}

describe('CacheRetentionService', () => {
  it('prunes what expired more than 14 days before now', async () => {
    const { store, calls } = table(10);
    await new CacheRetentionService(store, savedPosition().catalog, RETENTION_POLICY, recordingClock().clock).run();
    expect(calls).toEqual([{ after: 0, cutoff: '2026-11-02T12:00:00.000Z', limit: 500 }]);
  });

  it('goes on to the end of the table, pausing between pages, and starts over next time', async () => {
    const { store, calls } = table(1_120);
    const { catalog, saved } = savedPosition();
    const { clock, slept } = recordingClock();

    const report = await new CacheRetentionService(store, catalog, RETENTION_POLICY, clock).run();

    expect(calls.map((call) => call.after)).toEqual([0, 500, 1_000]);
    expect(slept).toEqual([1_000, 1_000]);
    expect(report).toMatchObject({ from: 0, pages: 3, scanned: 1_120, cacheEntries: 6, payloads: 3, stoppedBy: 'end' });
    expect(report.databaseBytes).toBe(4e9 - 3);
    expect(saved).toEqual([0]);
  });

  it('stops at the cap, and the next run goes on from there', async () => {
    const { store, calls } = table(3_100);
    const { catalog, saved } = savedPosition();
    const service = new CacheRetentionService(
      store,
      catalog,
      { ...RETENTION_POLICY, maxPages: 4 },
      recordingClock().clock,
    );

    expect(await service.run()).toMatchObject({ from: 0, pages: 4, scanned: 2_000, stoppedBy: 'cap' });
    expect(saved).toEqual([2_000]);
    expect(await service.run()).toMatchObject({ from: 2_000, pages: 3, scanned: 1_100, stoppedBy: 'end' });
    expect(calls.map((call) => call.after)).toEqual([0, 500, 1_000, 1_500, 2_000, 2_500, 3_000]);
    expect(saved).toEqual([2_000, 0]);
  });

  it('ends the run on the first failure instead of retrying it, and leaves the position where it was', async () => {
    const { store, calls } = table(5_000, 2);
    const { catalog, saved } = savedPosition(700);

    const report = await new CacheRetentionService(store, catalog, RETENTION_POLICY, recordingClock().clock).run();

    expect(calls.map((call) => call.after)).toEqual([700, 1_200]);
    expect(report).toMatchObject({ from: 700, pages: 1, cacheEntries: 2, stoppedBy: 'error', error: OVERLOADED });
    expect(saved).toEqual([]);
  });
});

describe('the scheduled entry point', () => {
  afterEach(() => vi.restoreAllMocks());

  // Nobody waits on the cron, so it must not spend the request path's 12 s retrying an overloaded
  // database: with the request policy this test would sit in retries until it timed out.
  it('gives up on an overloaded database at once and logs it as an error', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refuse = async () => {
      throw new Error(OVERLOADED);
    };
    const refusing = {
      prepare: () => ({ bind: () => ({ first: refuse, all: refuse, run: refuse }) }),
      batch: refuse,
    } as unknown as D1Database;

    const started = Date.now();
    await scheduled({} as ScheduledController, { DB: refusing } as never);

    expect(Date.now() - started).toBeLessThan(1_000);
    const logged = JSON.parse(errors.mock.calls[0][0] as string);
    expect(logged).toMatchObject({ type: 'cache_retention', stoppedBy: 'error', pages: 0 });
    expect(logged.error).toContain(OVERLOADED);
  });

  it('skips the run on a deploy with no database bound', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await scheduled({} as ScheduledController, {} as never);
    expect(JSON.parse(warned.mock.calls[0][0] as string)).toMatchObject({ skipped: 'no D1 binding' });
  });
});
