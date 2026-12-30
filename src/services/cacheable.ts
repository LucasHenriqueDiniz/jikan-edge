import type { CacheEntry, CatalogStore } from '../ports/driven/catalog-store.port';
import type { SourceResult } from '../source/source-types';

// Both moved to `src/domain/errors.ts`, and re-exported here so the fifteen files in `src/` and four
// in `tests/` that import them from this module keep resolving. The move was about the direction of
// one import — the domain used to reach into this layer — not about where callers should now look,
// so rewriting nineteen import paths would have been churn with no reader on the other side of it.
// Imported as well as re-exported: `export … from` forwards the names without binding them locally,
// and this module throws `ServiceError` itself in four places.
import { ServiceError, type ServiceErrorStatus } from '../domain/errors';
export { ServiceError, type ServiceErrorStatus };

// `ttlSeconds` is how long this resource stays fresh, carried out to the HTTP layer so
// `Cache-Control` can state the *remaining* freshness instead of a guess. Optional because a few
// responses are not produced by withCache at all (the random picks read D1 directly), and those
// must not advertise any cache lifetime.
export interface ServiceResponse<T> {
  data: T;
  cached: boolean;
  stale: boolean;
  refreshFailed: boolean;
  fetchedAt: string;
  ttlSeconds?: number;
  /** The refresh failed because MyAnimeList blocks the page (`sourceError`). Only with `refreshFailed`. */
  sourceBlocked?: boolean;
}

/**
 * Whether a failed write is D1 refusing the row for being too big.
 *
 * The match is deliberately just `SQLITE_TOOBIG` — the code SQLite itself raises — and not anything
 * looser like "too big" or a size check of our own. Same reasoning as `no such table` mapping to
 * DATABASE_NOT_MIGRATED and nothing else: widen this and an ordinary bug starts getting reported to
 * the caller as a capacity limit, which sends whoever debugs it in the wrong direction.
 *
 * Measured against the real remote D1 on 2026-08-27, writing bound parameters exactly the way the
 * repositories do: 4,194,256 bytes stores, 4,194,257 raises
 * `D1_ERROR: string or blob too big: SQLITE_TOOBIG`. That is 4 MiB minus the 48 bytes the row's
 * other columns occupy — the ceiling is per **row**, confirmed by padding the primary key by 1,000
 * bytes and watching the boundary drop by the same amount. Nothing truncates: every value under the
 * ceiling reads back byte-identical.
 *
 * Note this is roughly twice what Cloudflare documents (2,000,000 bytes, "maximum string, BLOB or
 * table row size"). The undocumented headroom is not something to build on — it can be aligned with
 * the documentation at any time, and the largest payload here is already 60% of the *documented*
 * ceiling — but it is the reason this is a guard rail today rather than an outage.
 */
export function isOversizeRow(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = error.cause instanceof Error ? error.cause.message : '';
  return `${error.message} ${cause}`.includes('SQLITE_TOOBIG');
}

/**
 * Where the fetch landed, not what was asked for: a user search that matches one user is redirected to
 * that profile.
 */
const landedPath = ({ metadata }: SourceResult<string>): string => new URL(metadata.finalUrl ?? metadata.url).pathname;

/** Whether MyAnimeList answered a profile page with a bot challenge, and not with any other failure. */
export const isChallengedProfile = (result: SourceResult<string>): boolean =>
  result.kind === 'suspicious' && result.reason === 'challenge_or_login' && landedPath(result).startsWith('/profile/');

/** `data` names what the page holds, for the message of a blocked profile page (`profileBlocked`). */
export function sourceError(
  result: Exclude<SourceResult<string>, { kind: 'success' }>,
  data = 'this data',
): ServiceError {
  const mapping: Record<string, [string, ServiceErrorStatus]> = {
    private: ['PRIVATE_PROFILE', 403],
    rate_limited: ['UPSTREAM_RATE_LIMITED', 429],
    timeout: ['UPSTREAM_TIMEOUT', 504],
    suspicious: ['UPSTREAM_SUSPICIOUS', 502],
    upstream_error: ['UPSTREAM_UNAVAILABLE', 503],
  };
  if (result.reason === 'restricted_club')
    return new ServiceError('PRIVATE_CLUB', 403, 'This club restricts public access on MyAnimeList.');
  if (result.kind === 'not_found') return missingError();
  const [code, status] = mapping[result.kind];
  if (result.reason !== 'challenge_or_login') return new ServiceError(code, status, 'Unable to refresh this resource.');
  return new ServiceError(code, status, isChallengedProfile(result) ? profileBlocked(data) : CHALLENGED, {
    // The pages under the lasting block. A challenge on any other page is a passing one, worth retrying.
    sourceBlocked: /^\/(?:profile|animelist|mangalist)\//.test(landedPath(result)),
  });
}

/**
 * MyAnimeList has no such page: a 404, or a page that says so. The message says whose answer it is: until
 * 2026-12-24 it was "Unable to refresh this resource.", which reads like a failure worth retrying, and ids
 * that MyAnimeList deleted or merged were asked for thousands of times a week.
 */
export const missingError = (): ServiceError =>
  new ServiceError(
    'NOT_FOUND',
    404,
    'MyAnimeList has no such page: it never existed there, or it was removed or merged into another entry.',
  );

/**
 * The message for a profile page MyAnimeList answered with a bot challenge, which it has done for every
 * one fetched from Cloudflare since 2026-12-07 (`docs/routes.md`). It tells a caller the three things
 * the code cannot: that this is a block and not a passing failure, that there is no other source, and
 * that a retry is wasted. Same code and status as before, so no caller breaks.
 */
export const profileBlocked = (data: string): string =>
  `MyAnimeList has blocked profile pages for this server since 2026-12-07, and no copy of this one is cached. MyAnimeList's official API does not offer ${data} for other users, so there is no other source. Retrying will not help while the block lasts.`;

/**
 * The message for any other page answered with a bot challenge or a login page: the code alone,
 * `UPSTREAM_SUSPICIOUS`, reads like a page this API had misread.
 */
export const CHALLENGED =
  'MyAnimeList answered this server with a bot challenge instead of the page, and no copy of it is cached.';

/**
 * Whether a list page MAL answered `not_found` is simply past the end of the list.
 *
 * MAL's paginated listings — search, rankings, the review and recommendation feeds, the club
 * index and its member pages — answer a page beyond the last with its generic 404 (measured
 * 2026-10-11 on every one of them). That 404 used to reach the caller as `NOT_FOUND`, which reads
 * as "this resource does not exist" when the honest answer is an empty page. Only past page 1: a
 * listing whose *first* page 404s is not a short list, it is a broken URL.
 */
export function isPastLastPage(result: SourceResult<string>, page: number): boolean {
  return result.kind === 'not_found' && page > 1;
}

/**
 * Records a list page as empty and answers it. An empty page is a real answer — the end of a list,
 * or a search with no match — so it is cached like any other, under the route's own parser version.
 */
export async function storeEmptyPage<T>(
  catalog: CatalogStore['catalogLists'],
  cacheKey: string,
  parserVersion: string,
): Promise<T[]> {
  await catalog.put(cacheKey, [], new Date().toISOString(), parserVersion);
  return [];
}

/**
 * Whether a paginated fetch landed on a page other than the one asked for.
 *
 * A title's review page past the last one answers 303 to page 1, and the client follows redirects,
 * so without this check `?page=999` served page 1's twenty reviews with `hasNextPage: true` — a
 * paginator that never ends.
 */
export function landedOnAnotherPage(result: SourceResult<string>, page: number): boolean {
  if (page <= 1 || !result.metadata.finalUrl) return false;
  return new URL(result.metadata.finalUrl).searchParams.get('p') !== String(page);
}

/**
 * Whether a fetch ended on a page with another path than the one asked for.
 *
 * MAL has no page for a season it has not opened and answers 303 to `/anime/season`, the current one.
 * That page carries every marker a season page does, so `/v1/seasons/2030/winter` served the current
 * season's titles as Winter 2030, and cached them under that key.
 */
export function landedOnAnotherPath(result: SourceResult<string>, requestedUrl: string): boolean {
  if (!result.metadata.finalUrl) return false;
  return new URL(result.metadata.finalUrl).pathname !== new URL(requestedUrl).pathname;
}

/**
 * Keeps work alive after the response is sent. On Workers this is `ExecutionContext.waitUntil`; the
 * runtime is free to tear the isolate down once a response is returned, so a promise that is merely
 * left unawaited may never finish. Optional throughout: without it every refresh runs inline, which
 * is exactly how this module behaved before, so tests and any non-Workers caller stay deterministic.
 */
export type WaitUntil = (promise: Promise<unknown>) => void;

/** The same answer with its data changed. */
export const mapData = <T>(result: ServiceResponse<T>, change: (data: T) => T): ServiceResponse<T> => ({
  ...result,
  data: change(result.data),
});

// Projected out of the store port rather than declared fresh, so this is the same contract the
// adapter is checked against and not a second copy of it that can drift. Only the two members
// withCache actually talks to: it reads and writes cache bookkeeping and holds a refresh lease, and
// has no business reaching the payload tables.
export interface CacheDeps {
  cache: CatalogStore['cacheEntries'];
  locks: CatalogStore['refreshLeases'];
  waitUntil?: WaitUntil;
  /** Pauses between looks while another request's refresh runs. Injected so tests do not wait. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * The error a refresh would end in, when that is known without asking MyAnimeList, or `null`. Asked only
   * when there is no fresh copy, and before the lease, so an answer that is already known writes nothing.
   */
  knownFailure?: () => Promise<ServiceError | null>;
}

// The pauses between looks at the cache row while another request holds the lease and nothing is
// stored to serve meanwhile: five seconds in all. A refresh is one MyAnimeList fetch — 1.1–1.8 s for
// the three that made a concurrent request fail on 2026-11-18 — so it lands well inside; the source
// timeout (8 s, retried once) is the case left to Retry-After.
const LOOKS_WHILE_REFRESHING_MS = [250, 250, 500, 500, 1_000, 1_000, 1_500];
export const REFRESH_RETRY_AFTER_SECONDS = 5;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// `source_status` of a `cache_entries` row that holds MyAnimeList's 404 instead of the bookkeeping of a
// stored copy.
const MISSING = 'not_found';

// How long a 404 is believed before MyAnimeList is asked again. Shorter than the six hours a page is
// kept: a title that was just approved or an episode that was just listed was a 404 minutes ago.
const MISSING_TTL_SECONDS = 3_600;

/** Whether the row says MyAnimeList has no such page, recently enough and as this parser version reads it. */
function isKnownMissing(deps: CacheDeps, cache: CacheEntry | null, parserVersion: string): boolean {
  return cache?.sourceStatus === MISSING && cache.parserVersion === parserVersion && deps.cache.isFresh(cache);
}

/**
 * Stores that MyAnimeList has no such page, so that asking again costs two primary-key reads instead of a
 * MyAnimeList request and a lease write. Awaited while the lease is still held, so a request waiting for it reads
 * this row instead of asking MyAnimeList too. Best effort: the caller gets the same 404 either way. Answers
 * whether the row was written, which is what ends the lease.
 *
 * Not for users: a name that does not exist can be registered at any moment, and a name somebody typed
 * is not something to keep.
 */
async function rememberMissing(deps: CacheDeps, key: string, parserVersion: string): Promise<boolean> {
  if (key.startsWith('user:')) return false;
  const now = Date.now();
  try {
    await deps.cache.put({
      resourceKey: key,
      fetchedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + MISSING_TTL_SECONDS * 1_000).toISOString(),
      sourceStatus: MISSING,
      parserVersion,
    });
    return true;
  } catch (error) {
    console.warn(JSON.stringify({ type: 'cache_bookkeeping_failed', key, error: String(error) }));
    return false;
  }
}

/**
 * The value another request's refresh wrote, or `null` while there is none. The cache row is read
 * first and the payload only once the row shows the refresh finished. The row has to be fresh and
 * written by this parser version; anything else is not the refresh being waited for. A refresh that
 * found no such page wrote that instead, and it is thrown as the 404 it is.
 */
async function landedRefresh<T>(
  deps: CacheDeps,
  key: string,
  ttl: number,
  parserVersion: string,
  read: () => Promise<T | null>,
): Promise<ServiceResponse<T> | null> {
  const cache = await deps.cache.get(key);
  if (isKnownMissing(deps, cache, parserVersion)) throw missingError();
  if (!cache || cache.parserVersion !== parserVersion || !deps.cache.isFresh(cache)) return null;
  const stored = await read();
  if (!stored) return null;
  return {
    data: stored,
    cached: true,
    stale: false,
    refreshFailed: false,
    fetchedAt: cache.fetchedAt,
    ttlSeconds: ttl,
  };
}

/**
 * What came of another request's refresh: the value it wrote (`landed`), the lease it let go of
 * (`lease` — it is now this request's), or `null` if neither happened by the end of the wait.
 *
 * Only the cache row is read between pauses — one primary-key lookup — and the payload once, after the
 * row shows the refresh finished: a user list can be thousands of rows, and reading it on every look
 * would make the wait the expensive part.
 *
 * When the row has not landed, the look also tries the lease. The other request releases it when its
 * refresh ends without writing the row, and a refresh that ended so failed. Waiting on
 * after that only ran out the clock: anime 99999991 in production (5774f35e, before a 404 was written
 * down) answered the waiting request 503 at 6.9 s, where the request that fetched had its 404 at 1.87 s.
 * Taking the lease lets this request fetch and answer what MyAnimeList says.
 */
async function awaitRunningRefresh<T>(
  deps: CacheDeps,
  key: string,
  ttl: number,
  parserVersion: string,
  read: () => Promise<T | null>,
  owner: string,
  leaseSeconds: number | undefined,
): Promise<{ kind: 'landed'; response: ServiceResponse<T> } | { kind: 'lease' } | null> {
  const sleep = deps.sleep ?? pause;
  for (const ms of LOOKS_WHILE_REFRESHING_MS) {
    await sleep(ms);
    const response = await landedRefresh(deps, key, ttl, parserVersion, read);
    if (response) return { kind: 'landed', response };
    if (await deps.locks.acquire(key, owner, leaseSeconds)) return { kind: 'lease' };
  }
  return null;
}

// Whether a resource went stale recently enough to be worth serving while it refreshes. The window
// is one more TTL past expiry, which is exactly what `Cache-Control: stale-while-revalidate=<ttl>`
// already promises downstream — the internal behaviour and the advertised one are the same rule.
// Past that, or with an unreadable timestamp, the caller waits for fresh data instead.
function withinRevalidateWindow(expiresAt: string, ttl: number, now = Date.now()): boolean {
  const expiry = Date.parse(expiresAt);
  return !Number.isNaN(expiry) && now < expiry + ttl * 1_000;
}

// How far behind its target an expiry has to fall before a failed refresh writes it again. The cron
// keeps 14 days; a day of slack costs nothing there and spares a D1 write on every request for a
// resource whose refresh keeps failing.
const FAILED_REFRESH_RECORD_SLACK_MS = 24 * 3_600_000;

// MyAnimeList answering that the page is gone (account deleted or renamed) or hidden (profile or club
// made private) is not an outage, and restarting the cron's clock for it would keep serving the old copy
// for as long as anyone asks — against what /privacy promises for a profile its owner hid. The copy
// is still served stale as before; it just goes on the schedule its last good fetch set.
const GONE_OR_HIDDEN = new Set(['NOT_FOUND', 'PRIVATE_PROFILE', 'PRIVATE_CLUB']);

function isGoneOrHidden(error: unknown): boolean {
  return error instanceof ServiceError && GONE_OR_HIDDEN.has(error.code);
}

/**
 * Keeps the copy a failed refresh is about to serve from being taken by the retention cron.
 *
 * The cron deletes what expired more than 14 days ago, on the premise that a resource requested after
 * its expiry gets refreshed, so an old expiry means nobody asked for it. A failed refresh leaves the
 * expiry where it was, and the premise goes with it: since 2026-12-07 MyAnimeList answers profile and
 * list pages fetched from Cloudflare with a challenge, and users asked for every day would have lost
 * their last copy two weeks later, the 200 turning into a 502.
 *
 * The expiry moves to one TTL before now: still expired, and still outside the revalidate window, so
 * the next request tries MyAnimeList again exactly as before. Only the cron's clock restarts — a copy
 * nobody asks for goes about two weeks after the last request, as the cron intends. Not called when
 * MyAnimeList says the page is gone or hidden (`GONE_OR_HIDDEN`). Best effort: a write that fails is
 * logged, and the caller still gets the copy.
 */
async function recordFailedRefresh(deps: CacheDeps, key: string, cache: CacheEntry, ttl: number, now = Date.now()) {
  const target = now - ttl * 1_000;
  const expiry = Date.parse(cache.expiresAt);
  if (!Number.isNaN(expiry) && expiry >= target - FAILED_REFRESH_RECORD_SLACK_MS) return;
  const write = deps.cache.recordFailedRefresh(key, cache.fetchedAt, new Date(target).toISOString()).catch((error) =>
    console.warn(
      JSON.stringify({
        type: 'failed_refresh_record_failed',
        key,
        error: error instanceof Error ? error.message : String(error),
      }),
    ),
  );
  if (deps.waitUntil) deps.waitUntil(write);
  else await write;
}

export async function withCache<T>(
  deps: CacheDeps,
  key: string,
  ttl: number,
  parserVersion: string,
  read: () => Promise<T | null>,
  refresh: () => Promise<T>,
  owner: string,
  leaseSeconds?: number,
): Promise<ServiceResponse<T>> {
  const [row, stored] = await Promise.all([deps.cache.get(key), read()]);
  if (isKnownMissing(deps, row, parserVersion)) throw missingError();
  // An expired 404 says nothing about a stored copy: a detail row outlives its cache entry, and read as
  // that copy's bookkeeping it would bring back, as stale, a title MyAnimeList deleted.
  const cache = row?.sourceStatus === MISSING ? null : row;
  if (cache && stored && cache.parserVersion === parserVersion && deps.cache.isFresh(cache))
    return {
      data: stored,
      cached: true,
      stale: false,
      refreshFailed: false,
      fetchedAt: cache.fetchedAt,
      ttlSeconds: ttl,
    };
  // The stale fallbacks below deliberately do NOT re-check `parserVersion`. After a change to the
  // *shape* of a payload that would mean serving the previous shape back, flagged only as
  // `stale: true` — but refusing instead would give up the one property this API is built on:
  // answering while MyAnimeList is unreachable. Most version bumps change values (a better image
  // URL, paragraph breaks), where the old row is valid and merely worse. The shape case is handled
  // where it belongs, by a migration that deletes the affected rows outright (see 0010), so they
  // are never reachable as a fallback in the first place.
  const servesWhileRefreshing =
    stored && cache && cache.parserVersion === parserVersion && withinRevalidateWindow(cache.expiresAt, ttl);

  // What a refresh that failed answers: the stored copy, or the error when there is none.
  const answerFailure = async (error: unknown): Promise<ServiceResponse<T>> => {
    if (!stored || !cache) throw error;
    if (!isGoneOrHidden(error)) await recordFailedRefresh(deps, key, cache, ttl);
    return {
      data: stored,
      cached: true,
      stale: true,
      refreshFailed: true,
      fetchedAt: cache.fetchedAt,
      ttlSeconds: ttl,
      ...(error instanceof ServiceError && error.sourceBlocked ? { sourceBlocked: true } : {}),
    };
  };

  // The same answers as below, for a refresh that is known to fail: a copy that would be served while it
  // refreshes behind the response goes out without the refresh, and any other is a failed refresh, the
  // cron's clock included.
  const known = await deps.knownFailure?.();
  if (known) {
    if (!deps.waitUntil || !servesWhileRefreshing) return answerFailure(known);
    return {
      data: stored,
      cached: true,
      stale: true,
      refreshFailed: false,
      fetchedAt: cache.fetchedAt,
      ttlSeconds: ttl,
    };
  }
  // `leaseSeconds` defaults to RefreshLockRepository's own 30s when omitted — that's plenty for a
  // single-page refresh. A caller whose `refresh` can run long (a multi-page list scrape) passes a
  // longer one explicitly, so a slow-but-healthy refresh doesn't lose its lock mid-flight to a
  // second request that reads the lease as abandoned and starts a redundant scrape in parallel.
  const locked = await deps.locks.acquire(key, owner, leaseSeconds);
  if (!locked) {
    if (stored && cache)
      return {
        data: stored,
        cached: true,
        stale: true,
        refreshFailed: false,
        fetchedAt: cache.fetchedAt,
        ttlSeconds: ttl,
      };
    // Nothing to serve while the other request fetches, so wait for what it writes. Until 2026-11-18
    // this answered 503 at once: two requests for an uncached resource, sent together, lost one of
    // the two every time — and it was the GET as often as not.
    const outcome = await awaitRunningRefresh(deps, key, ttl, parserVersion, read, owner, leaseSeconds);
    if (outcome?.kind === 'landed') return outcome.response;
    if (!outcome)
      throw new ServiceError('REFRESH_IN_PROGRESS', 503, 'Resource refresh is already in progress.', {
        retryAfterSeconds: REFRESH_RETRY_AFTER_SECONDS,
      });
    // The other request let the lease go; this one holds it now and goes on to refresh like any
    // request that took the lease first.
  }
  // Whether this refresh wrote its cache row. That row ends the lease (`refreshLeases` in the store port), so
  // releasing it as well would only be one more row written, on every refresh there is: 280,000 of the
  // 1.87 million rows production wrote on 2026-12-25.
  let rowWritten = false;
  const releaseUnlessWritten = async () => {
    if (!rowWritten) await deps.locks.release(key, owner);
  };
  const runRefresh = async (): Promise<{ value: T; fetchedAt: string }> => {
    const value = await refresh();
    const fetchedAt = new Date().toISOString();
    // The bookkeeping write to cache_entries is separate from refresh() succeeding: by this point
    // `value` is already the new data (refresh() persisted it to the domain table itself). A
    // failure writing this row only means the next request may re-check freshness sooner than
    // ideal — it must not throw away data we already have and report it as a failed refresh.
    try {
      await deps.cache.put({
        resourceKey: key,
        fetchedAt,
        expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
        sourceStatus: 'success',
        parserVersion,
      });
      rowWritten = true;
    } catch (bookkeepingError) {
      console.warn(JSON.stringify({ type: 'cache_bookkeeping_failed', key, error: String(bookkeepingError) }));
    }
    return { value, fetchedAt };
  };

  // Serve the stale copy now and refresh behind the response. Without this, the one request unlucky
  // enough to trip the TTL paid the full upstream cost — seconds against MyAnimeList — while every
  // request arriving beside it got the stale row instantly from the branch just above. The penalty
  // fell on whoever arrived first, which is backwards.
  //
  // Deliberately NOT done when `parserVersion` differs. The stale *fallbacks* ignore the version on
  // purpose (see the note above): there, the alternative is answering nothing at all. Here the
  // alternative is a few seconds of waiting, and a bump means the stored value is not merely older
  // but wrong — the empty genre lists of 2026-08-27 are the case in point. Those callers wait and
  // get the corrected value; they do not get the bad one one last time.
  if (deps.waitUntil && servesWhileRefreshing) {
    deps.waitUntil(
      runRefresh()
        // Nobody is left to receive this failure: the caller already has a 200 with the stale body.
        // The stored row keeps its old expiry, so the next request retries rather than backing off.
        // An oversize row is called out separately: it is the failure that will still be happening
        // tomorrow, and it would otherwise be one line among transient upstream blips.
        .catch((error) =>
          isOversizeRow(error)
            ? console.error(JSON.stringify({ type: 'payload_too_large', key, parserVersion, servingStale: true }))
            : console.warn(
                JSON.stringify({
                  type: 'background_refresh_failed',
                  key,
                  error: error instanceof Error ? error.message : String(error),
                }),
              ),
        )
        .finally(releaseUnlessWritten),
    );
    return {
      data: stored,
      cached: true,
      stale: true,
      refreshFailed: false,
      fetchedAt: cache.fetchedAt,
      ttlSeconds: ttl,
    };
  }

  try {
    // A lease taken after waiting does not prove the other refresh failed: it may have written its
    // row between this request's last look and its try for the lease. One more look,
    // now that nobody else can be writing, keeps that from fetching the same page twice — and from
    // answering MyAnimeList's error over a value that is already stored.
    const landed = locked ? null : await landedRefresh(deps, key, ttl, parserVersion, read);
    if (landed) return landed;
    const { value, fetchedAt } = await runRefresh().catch(async (error) => {
      const answers404 = error instanceof ServiceError && error.code === 'NOT_FOUND' && !(stored && cache);
      if (answers404) rowWritten = await rememberMissing(deps, key, parserVersion);
      throw error;
    });
    return { data: value, cached: false, stale: false, refreshFailed: false, fetchedAt, ttlSeconds: ttl };
  } catch (error) {
    // A row D1 will not accept is a different animal from an upstream outage, and it is the more
    // dangerous of the two because it never clears on its own: MyAnimeList comes back, a document
    // that outgrew the row limit does not shrink. Logged at error level either way, because the
    // branch that keeps answering is exactly the branch nobody would notice.
    if (isOversizeRow(error)) {
      console.error(
        JSON.stringify({ type: 'payload_too_large', key, parserVersion, servingStale: Boolean(stored && cache) }),
      );
      if (stored && cache) {
        await recordFailedRefresh(deps, key, cache, ttl);
        return {
          data: stored,
          cached: true,
          stale: true,
          refreshFailed: true,
          fetchedAt: cache.fetchedAt,
          ttlSeconds: ttl,
        };
      }
      throw new ServiceError('PAYLOAD_TOO_LARGE', 507, 'This resource is larger than this deployment can store.');
    }
    return await answerFailure(error);
  } finally {
    await releaseUnlessWritten();
  }
}
