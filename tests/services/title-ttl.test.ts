import { describe, expect, it, vi } from 'vitest';
import { configFrom, type Env } from '../../src/config/env';
import type { CacheEntry } from '../../src/ports/driven/catalog-store.port';
import { type CacheDeps, withCache } from '../../src/services/cacheable';
import { titleTtl } from '../../src/services/title-ttl';

const ttl = titleTtl(configFrom({} as Env));
const SIX_HOURS = 21_600;
const SEVEN_DAYS = 604_800;

describe('titleTtl', () => {
  it.each([
    ['Finished Airing', SEVEN_DAYS],
    ['Finished', SEVEN_DAYS],
    ['Currently Airing', SIX_HOURS],
    ['Publishing', SIX_HOURS],
    ['Not yet aired', SIX_HOURS],
    // Nothing says these stay as they are.
    ['On Hiatus', SIX_HOURS],
    ['Discontinued', SIX_HOURS],
    [null, SIX_HOURS],
  ])('%s is good for %d seconds', (status, seconds) => {
    expect(ttl({ status })).toBe(seconds);
  });
});

describe('withCache with a ttl read off the value', () => {
  const store = (row: CacheEntry | null) => {
    const put = vi.fn(async (_entry: CacheEntry) => {});
    const deps: CacheDeps = {
      cache: {
        get: async () => row,
        put,
        isFresh: (entry) => Date.parse(entry.expiresAt) > Date.now(),
        recordFailedRefresh: async () => {},
      },
      locks: { acquire: async () => true, release: async () => {} },
    };
    return { deps, put };
  };
  const read = (deps: CacheDeps, stored: { status: string } | null, fetched: { status: string }) =>
    withCache(
      deps,
      'anime:1:detail',
      ttl,
      'v1',
      async () => stored,
      async () => fetched,
      'req',
    );
  const life = (entry: CacheEntry) => (Date.parse(entry.expiresAt) - Date.parse(entry.fetchedAt)) / 1_000;

  // The refresh that finds a title finished keeps it for a week, whatever the stored copy said.
  it('stores the page for as long as the page just read says', async () => {
    const expired = {
      resourceKey: 'anime:1:detail',
      fetchedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2026-12-01T06:00:00.000Z',
      sourceStatus: 'success',
      parserVersion: 'v1',
    };
    const { deps, put } = store(expired);
    const result = await read(deps, { status: 'Currently Airing' }, { status: 'Finished Airing' });
    expect(result.ttlSeconds).toBe(SEVEN_DAYS);
    expect(life(put.mock.calls[0][0])).toBeCloseTo(SEVEN_DAYS, 0);
  });

  it('announces the life of the stored copy it serves', async () => {
    const fresh = {
      resourceKey: 'anime:1:detail',
      fetchedAt: new Date().toISOString(),
      expiresAt: '2999-01-01T00:00:00.000Z',
      sourceStatus: 'success',
      parserVersion: 'v1',
    };
    const { deps } = store(fresh);
    expect(await read(deps, { status: 'Finished' }, { status: 'x' })).toMatchObject({
      cached: true,
      ttlSeconds: SEVEN_DAYS,
    });
  });
});
