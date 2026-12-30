import type { CatalogSource, SourceResult } from '../ports/driven/catalog-source.port';
import type { CacheEntry } from '../ports/driven/catalog-store.port';
import { type CacheDeps, isChallengedProfile, type ServiceError, sourceError } from './cacheable';

/** The `cache_entries` row that says when MyAnimeList last challenged a profile page. No row: not blocked. */
export const PROFILE_BLOCK_KEY = 'internal:profile-pages:challenged';
/** How long the first challenge answers for every profile page before a single request tries again. */
export const PROFILE_BLOCK_FIRST_SECONDS = 60;
/** The most a challenge answers for, after several tries in a row were challenged. */
export const PROFILE_BLOCK_MAX_SECONDS = 30 * 60;
const PROFILE_BLOCK_VERSION = 'profile-block-v1';

/** Twice as long as the row of the challenge before says it lasted, within the two limits. */
function blockSeconds(before: CacheEntry | null): number {
  const lasted = before ? (Date.parse(before.expiresAt) - Date.parse(before.fetchedAt)) / 1_000 : 0;
  if (Number.isNaN(lasted)) return PROFILE_BLOCK_FIRST_SECONDS;
  return Math.min(Math.max(2 * lasted, PROFILE_BLOCK_FIRST_SECONDS), PROFILE_BLOCK_MAX_SECONDS);
}

/** What MyAnimeList would answer for `url` while the block lasts. A null status: nothing was fetched. */
function stillChallenged(url: string): Exclude<SourceResult<string>, { kind: 'success' }> {
  return {
    kind: 'suspicious',
    reason: 'challenge_or_login',
    metadata: { url, status: null, contentType: null, durationMs: 0, sizeBytes: 0 },
  };
}

/**
 * The pages under `/profile/`, fetched from MyAnimeList only while it is not known to challenge them.
 *
 * When it challenges one of these pages it challenges them all (every one since 2026-12-07), so one
 * challenge is remembered for all users, in one row read by its key, and until the row expires nothing is
 * asked. After that the lease under the same key lets one request through: a challenge writes the row again,
 * for twice as long, a page that opens removes it, and any other failure (no such user, a timeout, a 5xx)
 * says nothing about the block and leaves the try to the next request.
 *
 * The first challenge closes the pages for `PROFILE_BLOCK_FIRST_SECONDS` only, since MyAnimeList also sends
 * one now and then with no block behind it; each challenged try doubles that, up to
 * `PROFILE_BLOCK_MAX_SECONDS`.
 *
 * One instance serves one request. A request reads the profile page more than once, so it waits for its
 * own try instead of being refused by the lease it holds.
 *
 * The list pages (`/animelist/`, `/mangalist/`) are not under it: whether one kind is challenged was never
 * shown to say the same of the other, and a list has the official API as a source of its own.
 */
export class ProfilePages {
  /** The single try this request is making, from before it asks for the lease until it lets it go. */
  private trying: Promise<SourceResult<string>> | undefined;

  constructor(
    private readonly deps: Pick<CacheDeps, 'cache' | 'locks'>,
    private readonly source: CatalogSource,
  ) {}

  /** The error `url` ends in while the block is known, or `null` when it is worth asking for. */
  async knownFailure(url: string, data?: string): Promise<ServiceError | null> {
    const row = await this.row();
    return row && this.deps.cache.isFresh(row) ? sourceError(stillChallenged(url), data) : null;
  }

  async getHtml(url: string, requiredMarkers: string[], owner: string): Promise<SourceResult<string>> {
    // Read again, although `knownFailure` just did: a request that waited for another one's refresh gets
    // here after that refresh was challenged.
    const row = await this.row();
    if (!row) return this.fetch(url, requiredMarkers, null);
    if (this.deps.cache.isFresh(row)) return stillChallenged(url);
    if (this.trying) {
      // Whatever it ends in, the row then says what to do.
      await this.trying.catch(() => {});
      return this.getHtml(url, requiredMarkers, owner);
    }
    this.trying = this.tryAgain(url, requiredMarkers, owner).finally(() => {
      this.trying = undefined;
    });
    return this.trying;
  }

  /** The one fetch let through after the block expired, under the lease that keeps it the only one. */
  private async tryAgain(url: string, requiredMarkers: string[], owner: string): Promise<SourceResult<string>> {
    if (!(await this.deps.locks.acquire(PROFILE_BLOCK_KEY, owner))) return stillChallenged(url);
    let renewed = false;
    try {
      // The request that held the lease before may have renewed the row since it was read above.
      const row = await this.row();
      if (row && this.deps.cache.isFresh(row)) return stillChallenged(url);
      const result = await this.fetch(url, requiredMarkers, row);
      renewed = isChallengedProfile(result);
      return result;
    } finally {
      // A renewed row ends the lease by itself (`refreshLeases` in the store port).
      if (!renewed) await this.attempt('release', () => this.deps.locks.release(PROFILE_BLOCK_KEY, owner));
    }
  }

  private row(): Promise<CacheEntry | null> {
    return this.deps.cache.get(PROFILE_BLOCK_KEY);
  }

  /** `before` is the row of the challenge this fetch follows, `null` when the door was open. */
  private async fetch(
    url: string,
    requiredMarkers: string[],
    before: CacheEntry | null,
  ): Promise<SourceResult<string>> {
    const result = await this.source.getHtml(url, requiredMarkers);
    if (isChallengedProfile(result)) {
      const now = Date.now();
      const seconds = blockSeconds(before);
      console.warn(JSON.stringify({ type: 'profile_pages_challenged', retryAfterSeconds: seconds }));
      await this.attempt('put', () =>
        this.deps.cache.put({
          resourceKey: PROFILE_BLOCK_KEY,
          fetchedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + seconds * 1_000).toISOString(),
          sourceStatus: 'challenged',
          parserVersion: PROFILE_BLOCK_VERSION,
        }),
      );
    }
    // Also when no row was there to begin with: another request may have written one while this page came.
    if (result.kind === 'success') await this.attempt('remove', () => this.deps.cache.remove(PROFILE_BLOCK_KEY));
    return result;
  }

  /** The caller already has its answer from MyAnimeList; failing to write this down must not take it away. */
  private async attempt(step: string, write: () => Promise<void>): Promise<void> {
    try {
      await write();
    } catch (error) {
      console.warn(JSON.stringify({ type: 'profile_block_write_failed', step, error: String(error) }));
    }
  }
}
