import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CacheEntry } from '../../src/ports/driven/catalog-store.port';
import {
  CHALLENGED,
  profileBlocked,
  isOversizeRow,
  missingError,
  ServiceError,
  sourceError,
  withCache,
  type CacheDeps,
  type WaitUntil,
} from '../../src/services/cacheable';

const FRESH = '2999-01-01T00:00:00.000Z';

function deps(stored: CacheEntry | null): CacheDeps & {
  put: ReturnType<typeof vi.fn>;
  recordFailedRefresh: ReturnType<typeof vi.fn>;
  acquire: ReturnType<typeof vi.fn>;
  release: ReturnType<typeof vi.fn>;
} {
  const put = vi.fn(async () => {});
  const recordFailedRefresh = vi.fn(async () => {});
  const acquire = vi.fn(async () => true);
  const release = vi.fn(async () => {});
  const cache: CacheDeps['cache'] = {
    get: async () => stored,
    put,
    isFresh: (value: CacheEntry) => Date.parse(value.expiresAt) > Date.now(),
    remove: async () => {},
    recordFailedRefresh,
  };
  const locks: CacheDeps['locks'] = { acquire, release };
  return { cache, locks, put, recordFailedRefresh, acquire, release };
}

// Stands in for the Workers ExecutionContext: collects the promises handed to waitUntil so a test
// can await the work that outlives the response.
function background(): WaitUntil & { settled: () => Promise<unknown[]> } {
  const pending: Promise<unknown>[] = [];
  const waitUntil = ((promise: Promise<unknown>) => {
    pending.push(promise);
  }) as WaitUntil & { settled: () => Promise<unknown[]> };
  waitUntil.settled = () => Promise.all(pending);
  return waitUntil;
}

// Expired one second ago, so it is inside the revalidate window for any TTL above a second.
const JUST_EXPIRED = new Date(Date.now() - 1_000).toISOString();

function entry(parserVersion: string, expiresAt = FRESH): CacheEntry {
  return {
    resourceKey: 'user:x:profile',
    expiresAt,
    fetchedAt: '2026-07-30T00:00:00.000Z',
    sourceStatus: 'success',
    parserVersion,
  };
}

describe('withCache', () => {
  it('serves a fresh snapshot written by the current parser without refetching', async () => {
    const refresh = vi.fn(async () => 'new');
    const result = await withCache(deps(entry('v3')), 'user:x:profile', 60, 'v3', async () => 'stored', refresh, 'req');
    expect(refresh).not.toHaveBeenCalled();
    expect(result).toMatchObject({ data: 'stored', cached: true, stale: false });
  });

  // Without this, a parser fix never reaches anyone already holding a snapshot: the row keeps serving the
  // old values — and stays missing any newly added field — until the TTL happens to lapse.
  it('refetches a snapshot written by an older parser even while its TTL is still valid', async () => {
    const refresh = vi.fn(async () => 'new');
    const result = await withCache(deps(entry('v2')), 'user:x:profile', 60, 'v3', async () => 'stored', refresh, 'req');
    expect(refresh).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ data: 'new', cached: false, stale: false });
  });

  it('refetches once the TTL expires', async () => {
    const refresh = vi.fn(async () => 'new');
    await withCache(
      deps(entry('v3', '2000-01-01T00:00:00.000Z')),
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      refresh,
      'req',
    );
    expect(refresh).toHaveBeenCalledOnce();
  });

  // A mismatched row still beats a 503, and the response already flags it. This is a deliberate
  // trade and not an oversight: refusing here would surrender the property this API exists for —
  // answering while MyAnimeList is unreachable. A version bump that changes the *shape* of a
  // payload is handled by deleting those rows in a migration, so they never reach this path.
  it('falls back to the version-mismatched snapshot when the refetch fails', async () => {
    const refresh = vi.fn(async () => {
      throw new Error('upstream down');
    });
    const result = await withCache(deps(entry('v2')), 'user:x:profile', 60, 'v3', async () => 'stored', refresh, 'req');
    expect(result).toMatchObject({ data: 'stored', cached: true, stale: true, refreshFailed: true });
  });

  it('records the current parser version when it writes a snapshot', async () => {
    const dependencies = deps(entry('v2'));
    await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );
    expect(dependencies.put).toHaveBeenCalledWith(
      expect.objectContaining({ resourceKey: 'user:x:profile', parserVersion: 'v3' }),
    );
  });

  // refresh() already persisted the new value to its own domain table by the time cache.put() runs
  // — that write is only the freshness bookkeeping. Losing it must not throw away data we already
  // have, nor report a successful refresh as `refreshFailed`.
  it('still returns the freshly refreshed value when only the cache bookkeeping write fails', async () => {
    const dependencies = deps(entry('v2'));
    dependencies.put.mockImplementationOnce(async () => {
      throw new Error('D1 blip');
    });
    const result = await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );
    expect(result).toMatchObject({ data: 'new', cached: false, stale: false, refreshFailed: false });
  });

  // A caller whose refresh() can run long (a multi-page list scrape) needs a lease that outlives
  // the default 30s, or a second concurrent request reads the lock as abandoned mid-refresh and
  // starts a redundant scrape in parallel.
  it('passes a caller-supplied lease through to the lock instead of the repository default', async () => {
    const dependencies = deps(entry('v2'));
    await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
      300,
    );
    expect(dependencies.acquire).toHaveBeenCalledWith('user:x:profile', 'req', 300);
  });

  it('leaves the lease undefined when the caller does not supply one', async () => {
    const dependencies = deps(entry('v2'));
    await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );
    expect(dependencies.acquire).toHaveBeenCalledWith('user:x:profile', 'req', undefined);
  });
});

// Measured against the real remote D1 on 2026-08-27: a bound parameter of 4,194,256 bytes stores
// and reads back byte-identical; 4,194,257 raises this. Nothing truncates, and the ceiling is
// per-row, not per-value. Until then this failure reached the caller as a bare 500 with no clue
// that the cause was a size limit rather than a bug.
const TOO_BIG = () => {
  throw new Error('D1_ERROR: string or blob too big: SQLITE_TOOBIG');
};

describe('a row D1 refuses for being too large', () => {
  it('is an explained 507 rather than a bare 500 when there is nothing cached to fall back to', async () => {
    const dependencies = deps(null);
    await expect(withCache(dependencies, 'k', 60, 'v3', async () => null, TOO_BIG, 'req')).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
      status: 507,
    });
  });

  // Serving something beats serving nothing, exactly as for an upstream outage — but this one never
  // clears on its own, so it is logged at error level rather than passing as a transient blip.
  it('keeps answering from the stored copy when there is one, and says so loudly', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await withCache(
      deps(entry('v3', '2000-01-01T00:00:00.000Z')),
      'k',
      60,
      'v3',
      async () => 'stored',
      TOO_BIG,
      'req',
    );
    expect(result).toMatchObject({ data: 'stored', cached: true, stale: true, refreshFailed: true });
    expect(logged.mock.calls[0]?.[0]).toContain('payload_too_large');
    logged.mockRestore();
  });

  // The match is only on SQLITE_TOOBIG. Widening it would start reporting ordinary bugs to callers
  // as a capacity limit, which is the sort of wrong signal that costs an afternoon.
  it('leaves every other write failure exactly as it was', async () => {
    const dependencies = deps(null);
    await expect(
      withCache(
        dependencies,
        'k',
        60,
        'v3',
        async () => null,
        () => {
          throw new Error('D1_ERROR: no such column: x');
        },
        'req',
      ),
    ).rejects.toThrow('no such column');
  });

  it('reports the same way when the failure lands in a background refresh', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const waitUntil = background();
    const dependencies = { ...deps(entry('v3', JUST_EXPIRED)), waitUntil };
    await withCache(dependencies, 'k', 60, 'v3', async () => 'stored', TOO_BIG, 'req');
    await waitUntil.settled();
    expect(logged.mock.calls[0]?.[0]).toContain('payload_too_large');
    logged.mockRestore();
  });
});

describe('isOversizeRow', () => {
  it('recognises the error however D1 wraps it', () => {
    expect(isOversizeRow(new Error('D1_ERROR: string or blob too big: SQLITE_TOOBIG'))).toBe(true);
    expect(
      isOversizeRow(
        Object.assign(new Error('D1_ERROR'), { cause: new Error('string or blob too big: SQLITE_TOOBIG') }),
      ),
    ).toBe(true);
  });

  it('does not fire on anything else', () => {
    expect(isOversizeRow(new Error('D1_ERROR: no such table: anime'))).toBe(false);
    expect(isOversizeRow(new Error('too big'))).toBe(false);
    expect(isOversizeRow('SQLITE_TOOBIG')).toBe(false);
  });
});

// The retention cron deletes what expired more than 14 days ago, which is only "nobody asked for it"
// while refreshes succeed. Since 2026-12-07 MyAnimeList challenges every profile and list page fetched
// from Cloudflare, so a user requested every day kept its expiry from the last good fetch and would
// have lost its only copy two weeks later.
describe('withCache when a refresh fails and the stored copy is served', () => {
  const DAY = 24 * 3_600_000;
  const longExpired = (days: number) => new Date(Date.now() - days * DAY).toISOString();
  const failing = async (): Promise<string> => {
    throw new Error('upstream challenge');
  };

  it('moves the expiry to one TTL before now, so the cron counts from this request', async () => {
    const dependencies = deps(entry('v3', longExpired(10)));
    const before = Date.now();
    const result = await withCache(dependencies, 'user:x:profile', 7_200, 'v3', async () => 'stored', failing, 'r');
    const after = Date.now();

    expect(result).toMatchObject({ data: 'stored', stale: true, refreshFailed: true });
    expect(dependencies.recordFailedRefresh).toHaveBeenCalledOnce();
    const [key, fetchedAt, expiresAt] = dependencies.recordFailedRefresh.mock.calls[0] as [string, string, string];
    expect(key).toBe('user:x:profile');
    expect(fetchedAt).toBe('2026-07-30T00:00:00.000Z');
    // Still expired and still outside the revalidate window: the next request retries MyAnimeList.
    expect(Date.parse(expiresAt)).toBeGreaterThanOrEqual(before - 7_200_000);
    expect(Date.parse(expiresAt)).toBeLessThanOrEqual(after - 7_200_000);
  });

  it('does it for a row D1 refused for being too large as well', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dependencies = deps(entry('v3', longExpired(10)));
    await withCache(dependencies, 'k', 60, 'v3', async () => 'stored', TOO_BIG, 'r');
    expect(dependencies.recordFailedRefresh).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  // A day of slack against a 14-day retention: without it every request for a resource whose
  // refresh keeps failing would cost a D1 write.
  it('writes nothing while the expiry is less than a day behind', async () => {
    const dependencies = deps(entry('v3', longExpired(0.5)));
    await withCache(dependencies, 'k', 60, 'v3', async () => 'stored', failing, 'r');
    expect(dependencies.recordFailedRefresh).not.toHaveBeenCalled();
  });

  // An account deleted or renamed, or a profile made private, is MyAnimeList's answer, not an outage:
  // the copy is still served, but it goes on the schedule its last good fetch set, as /privacy says.
  it.each([
    ['NOT_FOUND', 404],
    ['PRIVATE_PROFILE', 403],
  ] as const)('leaves the clock alone when MyAnimeList answers %s', async (code, status) => {
    const dependencies = deps(entry('v3', longExpired(10)));
    const gone = async (): Promise<string> => {
      throw new ServiceError(code, status, 'Unable to refresh this resource.');
    };
    const result = await withCache(dependencies, 'user:x:profile', 7_200, 'v3', async () => 'stored', gone, 'r');
    expect(result).toMatchObject({ data: 'stored', stale: true, refreshFailed: true });
    expect(dependencies.recordFailedRefresh).not.toHaveBeenCalled();
  });

  it('restarts the clock for the challenge, which reaches withCache as UPSTREAM_SUSPICIOUS', async () => {
    const dependencies = deps(entry('v3', longExpired(10)));
    const challenged = async (): Promise<string> => {
      throw new ServiceError('UPSTREAM_SUSPICIOUS', 502, 'Unable to refresh this resource.');
    };
    await withCache(dependencies, 'user:x:profile', 7_200, 'v3', async () => 'stored', challenged, 'r');
    expect(dependencies.recordFailedRefresh).toHaveBeenCalledOnce();
  });

  it('still serves the copy when the write fails', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dependencies = deps(entry('v3', longExpired(10)));
    dependencies.recordFailedRefresh.mockRejectedValueOnce(new Error('D1_ERROR: overloaded'));
    const result = await withCache(dependencies, 'k', 60, 'v3', async () => 'stored', failing, 'r');
    expect(result).toMatchObject({ data: 'stored', stale: true, refreshFailed: true });
    expect(warned.mock.calls.some(([line]) => String(line).includes('failed_refresh_record_failed'))).toBe(true);
    warned.mockRestore();
  });

  it('runs the write behind the response when the runtime can keep it alive', async () => {
    const waitUntil = background();
    const dependencies = { ...deps(entry('v3', longExpired(10))), waitUntil };
    await withCache(dependencies, 'k', 60, 'v3', async () => 'stored', failing, 'r');
    await waitUntil.settled();
    expect(dependencies.recordFailedRefresh).toHaveBeenCalledOnce();
  });

  it('has nothing to keep when nothing was stored', async () => {
    const dependencies = deps(null);
    await expect(withCache(dependencies, 'k', 60, 'v3', async () => null, failing, 'r')).rejects.toThrow(
      'upstream challenge',
    );
    expect(dependencies.recordFailedRefresh).not.toHaveBeenCalled();
  });
});

// Before this, the request that tripped the TTL waited out the whole upstream fetch while every
// request arriving beside it was handed the stale row instantly by the lock-contended branch. The
// penalty landed on whoever got there first.
describe('withCache serving stale while it revalidates', () => {
  it('answers from the stale row immediately and refreshes behind the response', async () => {
    const waitUntil = background();
    const dependencies = { ...deps(entry('v3', JUST_EXPIRED)), waitUntil };
    // A refresh that cannot finish until this test lets it: if the answer depended on it, awaiting
    // withCache below would hang instead of returning.
    let finishRefresh = (): void => {};
    const refresh = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finishRefresh = () => resolve('new');
        }),
    );

    const result = await withCache(dependencies, 'user:x:profile', 60, 'v3', async () => 'stored', refresh, 'req');

    expect(result).toMatchObject({ data: 'stored', cached: true, stale: true, refreshFailed: false });
    // The upstream call is still in flight, and the freshness row has not been rewritten yet.
    expect(dependencies.put).not.toHaveBeenCalled();

    finishRefresh();
    await waitUntil.settled();
    expect(refresh).toHaveBeenCalledOnce();
    expect(dependencies.put).toHaveBeenCalledWith(expect.objectContaining({ parserVersion: 'v3' }));
  });

  // The background task owns the lock once the response leaves, so it has to be the one to drop it.
  // Releasing on the way out instead would let a second request start a duplicate scrape.
  it('holds the lock until the background refresh fails, then releases it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const waitUntil = background();
    const dependencies = { ...deps(entry('v3', JUST_EXPIRED)), waitUntil };
    let fail = (_error: Error) => {};
    await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      () =>
        new Promise<string>((_resolve, reject) => {
          fail = reject;
        }),
      'req',
    );
    expect(dependencies.release).not.toHaveBeenCalled();
    fail(new Error('upstream down'));
    await waitUntil.settled();
    expect(dependencies.release).toHaveBeenCalledWith('user:x:profile', 'req');
    warn.mockRestore();
  });

  // Nobody is left to receive the error — the caller already has a 200 — so it must not surface as
  // an unhandled rejection, and the response must not have been affected by it.
  it('swallows a background refresh failure without disturbing the answer already sent', async () => {
    const waitUntil = background();
    const dependencies = { ...deps(entry('v3', JUST_EXPIRED)), waitUntil };
    const result = await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => {
        throw new Error('upstream down');
      },
      'req',
    );
    expect(result).toMatchObject({ data: 'stored', stale: true, refreshFailed: false });
    await expect(waitUntil.settled()).resolves.toBeDefined();
    expect(dependencies.release).toHaveBeenCalledOnce();
  });

  // A version bump means the stored value is not merely older but wrong — the empty genre lists of
  // 2026-08-27 are the case in point. Those callers wait and get the corrected value. This is the
  // one place where the version *is* checked; the failure fallbacks below still ignore it, because
  // there the alternative is answering nothing at all.
  it('does not serve a stale row written by a different parser version', async () => {
    const waitUntil = background();
    const dependencies = { ...deps(entry('v2', JUST_EXPIRED)), waitUntil };
    const result = await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );
    expect(result).toMatchObject({ data: 'new', cached: false, stale: false });
  });

  // Past one TTL beyond expiry — the same window `Cache-Control: stale-while-revalidate` advertises
  // — the row is old enough that handing it back is worse than making the caller wait.
  it('makes the caller wait once the row is older than the revalidate window', async () => {
    const waitUntil = background();
    const longExpired = new Date(Date.now() - 3_600 * 1_000).toISOString();
    const dependencies = { ...deps(entry('v3', longExpired)), waitUntil };
    const result = await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );
    expect(result).toMatchObject({ data: 'new', cached: false, stale: false });
  });

  // Without an ExecutionContext there is nothing keeping a detached promise alive, so refreshing
  // inline is the only honest option. This is also what keeps the test suite deterministic.
  it('refreshes inline when there is no way to keep work alive past the response', async () => {
    const dependencies = deps(entry('v3', JUST_EXPIRED));
    const result = await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );
    expect(result).toMatchObject({ data: 'new', cached: false, stale: false });
  });
});

// The store ends a lease when the refresh it covers writes its cache row (`refreshLeases` in the store port).
// Releasing it too was a D1 row written on every refresh, 15% of all the rows production wrote on 2026-12-25.
describe('withCache and the lease of a refresh that ended', () => {
  const ended = async (dependencies: CacheDeps, refresh: () => Promise<string>, stored: string | null = null) =>
    withCache(dependencies, 'anime:1:detail', 60, 'v3', async () => stored, refresh, 'req');

  it('leaves it to the cache row the refresh wrote', async () => {
    const dependencies = deps(null);
    await ended(dependencies, async () => 'new');
    expect(dependencies.put).toHaveBeenCalledOnce();
    expect(dependencies.release).not.toHaveBeenCalled();
  });

  it('does the same behind the response', async () => {
    const waitUntil = background();
    const dependencies = { ...deps(entry('v3', JUST_EXPIRED)), waitUntil };
    await ended(dependencies, async () => 'new', 'stored');
    await waitUntil.settled();
    expect(dependencies.put).toHaveBeenCalledOnce();
    expect(dependencies.release).not.toHaveBeenCalled();
  });

  // Nothing would end it before it expires, and until then every request would wait and answer 503.
  it('releases it when the refresh worked and the cache row could not be written', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dependencies = deps(null);
    dependencies.put.mockRejectedValueOnce(new Error('D1 blip'));
    await ended(dependencies, async () => 'new');
    expect(dependencies.release).toHaveBeenCalledWith('anime:1:detail', 'req');
    warn.mockRestore();
  });

  it('releases it when the refresh failed, with a copy to serve or without', async () => {
    const down = async () => {
      throw new ServiceError('UPSTREAM_TIMEOUT', 504, 'Unable to refresh this resource.');
    };
    const [empty, withCopy] = [deps(null), deps(entry('v3', '2026-12-01T00:00:00.000Z'))];
    await expect(ended(empty, down)).rejects.toMatchObject({ code: 'UPSTREAM_TIMEOUT' });
    expect(await ended(withCopy, down, 'stored')).toMatchObject({ stale: true, refreshFailed: true });
    expect(empty.release).toHaveBeenCalledOnce();
    expect(withCopy.release).toHaveBeenCalledOnce();
  });
});

// Two requests for a resource nobody has cached yet: the first takes the lease and goes to
// MyAnimeList, the second used to get `503 REFRESH_IN_PROGRESS` at once. Measured on 2026-11-18: an
// app sending a GET and a HEAD together lost one of the two on every uncached page — 11 of 12 pairs
// on the preview D1, and 4 of those 11 times the request that lost was the GET.
describe('withCache when another request holds the lease and nothing is stored', () => {
  const landed = entry('v3');

  /** A store that a running refresh fills after `polls` looks; the lease is always taken. */
  function refreshInFlight(polls: number, written: CacheEntry = landed) {
    let looks = 0;
    const reads = vi.fn(async () => (looks > polls ? 'written by the other request' : null));
    const sleeps: number[] = [];
    const refresh = vi.fn(async () => 'fetched here');
    const dependencies: CacheDeps = {
      cache: {
        get: async () => {
          looks += 1;
          return looks > polls ? written : null;
        },
        put: vi.fn(async () => {}),
        isFresh: (value: CacheEntry) => Date.parse(value.expiresAt) > Date.now(),
        remove: async () => {},
        recordFailedRefresh: vi.fn(async () => {}),
      },
      locks: { acquire: vi.fn(async () => false), release: vi.fn(async () => {}) },
      sleep: async (ms: number) => {
        sleeps.push(ms);
      },
    };
    const call = () => withCache(dependencies, 'user:x:profile', 60, 'v3', reads, refresh, 'req');
    return { call, reads, sleeps, refresh };
  }

  it('waits for the refresh in flight and answers with what it wrote', async () => {
    const { call, refresh, sleeps } = refreshInFlight(3);

    const result = await call();

    expect(result).toMatchObject({ data: 'written by the other request', cached: true, stale: false });
    expect(result.fetchedAt).toBe(landed.fetchedAt);
    expect(refresh).not.toHaveBeenCalled();
    expect(sleeps).toHaveLength(3);
  });

  // A user list can be thousands of rows; reading it on every look would make the wait the
  // expensive part. The cache row is one primary-key lookup.
  it('looks at the cache row while waiting, and reads the payload only once it has landed', async () => {
    const { call, reads } = refreshInFlight(4);

    await call();

    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('gives up after five seconds with REFRESH_IN_PROGRESS and a Retry-After', async () => {
    const { call, sleeps, refresh } = refreshInFlight(Number.POSITIVE_INFINITY);

    await expect(call()).rejects.toMatchObject({ code: 'REFRESH_IN_PROGRESS', status: 503, retryAfterSeconds: 5 });
    expect(sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(5_000);
    expect(refresh).not.toHaveBeenCalled();
  });

  // Only reachable mid-rollout, when an instance still on the previous version finishes a refresh.
  it('keeps waiting past a row written by an older parser', async () => {
    const { call } = refreshInFlight(1, entry('v2'));

    await expect(call()).rejects.toMatchObject({ code: 'REFRESH_IN_PROGRESS' });
  });

  it('still serves a stored row at once instead of waiting, when there is one', async () => {
    const sleep = vi.fn(async () => {});
    const dependencies = { ...deps(entry('v3', JUST_EXPIRED)), sleep };
    dependencies.acquire.mockResolvedValue(false);

    const result = await withCache(
      dependencies,
      'user:x:profile',
      60,
      'v3',
      async () => 'stored',
      async () => 'new',
      'req',
    );

    expect(result).toMatchObject({ data: 'stored', stale: true });
    expect(sleep).not.toHaveBeenCalled();
  });
});

// The other request can end without writing anything — MyAnimeList answered 404, or failed — and
// release the lease. Measured in production on 2026-11-18 (5774f35e), a GET and a HEAD together for
// anime 99999991: the HEAD fetched and got its 404 in 1.87 s, the GET waited out the five seconds
// and answered 503 at 6.9 s. Before the wait existed it answered that 503 in ~0.3 s.
describe('withCache when the request it waits for ends without writing anything', () => {
  /** Nothing ever lands; the lease is taken for the first `heldFor` attempts, then free. */
  function abandonedRefresh(heldFor: number, refresh: () => Promise<string>) {
    let attempts = 0;
    const acquire = vi.fn(async () => {
      attempts += 1;
      return attempts > heldFor;
    });
    const release = vi.fn(async () => {});
    const sleeps: number[] = [];
    const dependencies: CacheDeps = {
      cache: {
        get: async () => null,
        put: vi.fn(async () => {}),
        isFresh: () => false,
        remove: async () => {},
        recordFailedRefresh: vi.fn(async () => {}),
      },
      locks: { acquire, release },
      sleep: async (ms: number) => {
        sleeps.push(ms);
      },
    };
    const refreshSpy = vi.fn(refresh);
    const call = () =>
      withCache(dependencies, 'anime:1:episodes:page:1', 60, 'v3', async () => null, refreshSpy, 'req');
    return { call, acquire, release, sleeps, refresh: refreshSpy };
  }

  it('takes the lease once it is free and refreshes itself', async () => {
    const { call, refresh, sleeps } = abandonedRefresh(3, async () => 'fetched here');

    const result = await call();

    expect(result).toMatchObject({ data: 'fetched here', cached: false, stale: false });
    expect(refresh).toHaveBeenCalledOnce();
    // Attempt 1 is the one before the wait; attempt 4, after the third pause, is free.
    expect(sleeps).toHaveLength(3);
  });

  it('answers the error its own refresh gets, not REFRESH_IN_PROGRESS', async () => {
    const timedOut = new ServiceError('UPSTREAM_TIMEOUT', 504, 'Unable to refresh this resource.');
    const { call, release } = abandonedRefresh(2, async () => {
      throw timedOut;
    });

    await expect(call()).rejects.toBe(timedOut);
    // Held past the failure, the lease would keep the next request waiting out its 30 seconds.
    expect(release).toHaveBeenCalledOnce();
  });

  // A look and the try for the lease are two trips to D1, and the other request's row can land in between,
  // which ends its lease. The free lease then means "done", not "failed".
  it('answers what the other request wrote when it lands between the look and the lease', async () => {
    const dependencies = deps(null);
    let written: CacheEntry | null = null;
    dependencies.cache.get = async () => written;
    dependencies.acquire.mockResolvedValueOnce(false).mockImplementationOnce(async () => {
      written = entry('v3');
      return true;
    });
    const refresh = vi.fn(async () => 'fetched twice');

    const result = await withCache(
      { ...dependencies, sleep: async () => {} },
      'user:x:profile',
      60,
      'v3',
      async () => (written ? 'written by the other request' : null),
      refresh,
      'req',
    );

    expect(result).toMatchObject({ data: 'written by the other request', cached: true, stale: false });
    expect(refresh).not.toHaveBeenCalled();
    expect(dependencies.release).toHaveBeenCalledWith('user:x:profile', 'req');
  });
});

describe('withCache when several requests wait for the same refresh', () => {
  const timedOut = new ServiceError('UPSTREAM_TIMEOUT', 504, 'Unable to refresh this resource.');

  /** Requests sent together over one store with one lease, each fetch taking 1.1 s of a fake clock. */
  async function sendTogether(requests: number, fetch: (attempt: number) => string) {
    vi.useFakeTimers();
    try {
      let row: CacheEntry | null = null;
      let payload: string | null = null;
      let holder: string | null = null;
      let heldSince = '';
      let running = 0;
      let mostRunning = 0;
      const dependencies: CacheDeps = {
        cache: {
          get: async () => row,
          put: async (value) => {
            row = value;
          },
          isFresh: () => true,
          remove: async () => {},
          recordFailedRefresh: async () => {},
        },
        locks: {
          acquire: async (_key, owner) => {
            if (holder && !(row && row.fetchedAt >= heldSince)) return false;
            holder = owner;
            heldSince = new Date().toISOString();
            return true;
          },
          release: async (_key, owner) => {
            if (holder === owner) holder = null;
          },
        },
      };
      const refresh = vi.fn(async () => {
        const attempt = refresh.mock.calls.length;
        running += 1;
        mostRunning = Math.max(mostRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 1_100));
        running -= 1;
        payload = fetch(attempt);
        return payload;
      });
      const answers = Promise.allSettled(
        Array.from({ length: requests }, (_, index) =>
          withCache(dependencies, 'anime:1', 60, 'v3', async () => payload, refresh, `req-${index}`),
        ),
      );
      await vi.advanceTimersByTimeAsync(10_000);
      return { answers: await answers, fetches: refresh.mock.calls.length, mostRunning, holder };
    } finally {
      vi.useRealTimers();
    }
  }

  it('lets them refresh one at a time while every fetch fails, and leaves the lease free', async () => {
    const { answers, fetches, mostRunning, holder } = await sendTogether(3, () => {
      throw timedOut;
    });

    expect(answers).toEqual(Array(3).fill({ status: 'rejected', reason: timedOut }));
    expect(fetches).toBe(3);
    expect(mostRunning).toBe(1);
    expect(holder).toBeNull();
  });

  it('answers the rest with what the first successful retry wrote', async () => {
    const { answers, fetches } = await sendTogether(3, (attempt) => {
      if (attempt === 1) throw timedOut;
      return 'fetched by the second';
    });

    expect(answers).toMatchObject([
      { status: 'rejected', reason: timedOut },
      { status: 'fulfilled', value: { data: 'fetched by the second', cached: false } },
      { status: 'fulfilled', value: { data: 'fetched by the second', cached: true } },
    ]);
    expect(fetches).toBe(2);
  });

  it('answers the rest with the 404 the first one got, without asking MyAnimeList again', async () => {
    const { answers, fetches } = await sendTogether(3, () => {
      throw missingError();
    });

    expect(answers).toEqual(Array(3).fill({ status: 'rejected', reason: missingError() }));
    expect(fetches).toBe(1);
  });
});

// Ids MyAnimeList deleted or merged were asked for tens of thousands of times a week, each one a
// MyAnimeList request and two lease writes to learn the same 404.
describe('withCache and a page MyAnimeList does not have', () => {
  const NOW = Date.parse('2026-12-24T12:00:00.000Z');
  const KEY = 'catalog:anime:48374:full';
  const missing = async () => {
    throw missingError();
  };
  const known = (expiresAt: string, parserVersion = 'v3'): CacheEntry => ({
    resourceKey: KEY,
    fetchedAt: '2026-12-24T11:30:00.000Z',
    expiresAt,
    sourceStatus: 'not_found',
    parserVersion,
  });
  const IN_HALF_AN_HOUR = '2026-12-24T12:30:00.000Z';
  const HALF_AN_HOUR_AGO = '2026-12-24T11:30:00.000Z';

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes the 404 down for an hour, which is what ends the lease', async () => {
    const dependencies = deps(null);

    await expect(withCache(dependencies, KEY, 21_600, 'v3', async () => null, missing, 'req')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
    });

    expect(dependencies.put.mock.calls).toEqual([
      [
        {
          resourceKey: KEY,
          fetchedAt: '2026-12-24T12:00:00.000Z',
          expiresAt: '2026-12-24T13:00:00.000Z',
          sourceStatus: 'not_found',
          parserVersion: 'v3',
        },
      ],
    ]);
    expect(dependencies.release).not.toHaveBeenCalled();
  });

  it('answers the next request from it, without a lease or a fetch', async () => {
    const dependencies = deps(known(IN_HALF_AN_HOUR));
    const refresh = vi.fn(async () => 'new');

    await expect(withCache(dependencies, KEY, 21_600, 'v3', async () => null, refresh, 'req')).rejects.toEqual(
      missingError(),
    );

    expect(refresh).not.toHaveBeenCalled();
    expect(dependencies.acquire).not.toHaveBeenCalled();
    expect(dependencies.put).not.toHaveBeenCalled();
  });

  it.each([
    ['the hour is over', known(HALF_AN_HOUR_AGO)],
    ['the parser changed', known(IN_HALF_AN_HOUR, 'v2')],
  ])('asks MyAnimeList again once %s', async (_reason, row) => {
    const refresh = vi.fn(async () => 'new');

    const result = await withCache(deps(row), KEY, 21_600, 'v3', async () => null, refresh, 'req');

    expect(refresh).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ data: 'new', cached: false, stale: false });
  });

  // The retention cron deletes the cache entry of a title and keeps its detail row, which the random
  // routes draw from. That row was not served after its entry was gone, and a 404 must not bring it back.
  it.each([
    ['fresh', known(IN_HALF_AN_HOUR), 0],
    ['expired', known(HALF_AN_HOUR_AGO), 1],
  ])('does not serve a leftover copy as if a %s 404 were its bookkeeping', async (_state, row, fetches) => {
    const refresh = vi.fn(missing);
    const waitUntil = background();

    await expect(
      withCache({ ...deps(row), waitUntil }, KEY, 21_600, 'v3', async () => 'leftover', refresh, 'req'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    expect(refresh).toHaveBeenCalledTimes(fetches);
  });

  it('keeps serving a stored copy, whose bookkeeping it leaves alone', async () => {
    const dependencies = deps({ ...entry('v3', '2026-12-01T00:00:00.000Z'), resourceKey: KEY });

    const result = await withCache(dependencies, KEY, 21_600, 'v3', async () => 'stored', missing, 'req');

    expect(result).toMatchObject({ data: 'stored', stale: true, refreshFailed: true });
    expect(dependencies.put).not.toHaveBeenCalled();
  });

  it.each([
    ['a user', 'user:nobody:profile', missingError()],
    ['an outage', KEY, new ServiceError('UPSTREAM_TIMEOUT', 504, 'Unable to refresh this resource.')],
    ['a private club', KEY, new ServiceError('PRIVATE_CLUB', 403, 'This club restricts public access.')],
  ])('does not write down %s', async (_case, key, error) => {
    const dependencies = deps(null);
    const refresh = async () => {
      throw error;
    };

    await expect(withCache(dependencies, key, 21_600, 'v3', async () => null, refresh, 'req')).rejects.toBe(error);

    expect(dependencies.put).not.toHaveBeenCalled();
    expect(dependencies.release).toHaveBeenCalledOnce();
  });

  it('answers the 404 when writing it down fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dependencies = deps(null);
    dependencies.put.mockRejectedValueOnce(new Error('D1 blip'));

    await expect(withCache(dependencies, KEY, 21_600, 'v3', async () => null, missing, 'req')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    expect(dependencies.release).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('sourceError', () => {
  const metadata = {
    url: 'https://myanimelist.net/profile/x',
    status: 202,
    contentType: 'text/html',
    durationMs: 1,
    sizeBytes: 1,
  };

  // Since 2026-12-07 every profile page fetched from Cloudflare is a bot challenge. Same code and status as
  // any suspicious page, so no caller breaks; the message says what actually happened.
  it('says a challenged profile page is blocked, keeping UPSTREAM_SUSPICIOUS and 502', () => {
    const challenged = { kind: 'suspicious', reason: 'challenge_or_login' } as const;
    const blocked = { code: 'UPSTREAM_SUSPICIOUS', status: 502, sourceBlocked: true };
    expect(sourceError({ ...challenged, metadata })).toMatchObject({
      ...blocked,
      message: profileBlocked('this data'),
    });
    // `/v1/users?q=` for an exact name: MyAnimeList redirects the search to that user's profile.
    const redirected = { ...metadata, url: 'https://myanimelist.net/users.php?q=x', finalUrl: metadata.url };
    expect(sourceError({ ...challenged, metadata: redirected }).message).toBe(profileBlocked('this data'));
  });

  it('says a bot challenge on any other page is one, without calling it a profile', () => {
    const list = { ...metadata, url: 'https://myanimelist.net/animelist/x?status=7' };
    expect(sourceError({ kind: 'suspicious', reason: 'challenge_or_login', metadata: list })).toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      status: 502,
      message: CHALLENGED,
      sourceBlocked: true,
    });
    // Catalog pages are not under the block: a challenge there passes, and a retry is worth it.
    const anime = { ...metadata, url: 'https://myanimelist.net/anime/1' };
    expect(sourceError({ kind: 'suspicious', reason: 'challenge_or_login', metadata: anime })).toMatchObject({
      message: CHALLENGED,
      sourceBlocked: false,
    });
  });

  it('says a 404 is MyAnimeList answering, not a failed refresh', () => {
    const error = sourceError({ kind: 'not_found', metadata: { ...metadata, status: 404 } });

    expect(error).toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
      message: expect.stringContaining('MyAnimeList has no such page'),
    });
  });

  it('keeps the generic message for any other suspicious page', () => {
    const error = sourceError({ kind: 'suspicious', reason: 'required_structure_missing', metadata });
    expect(error).toMatchObject({
      code: 'UPSTREAM_SUSPICIOUS',
      status: 502,
      message: 'Unable to refresh this resource.',
    });
  });
});
