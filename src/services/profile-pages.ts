import type { CatalogSource, SourceResult } from '../ports/driven/catalog-source.port';
import { type CacheDeps, isChallengedProfile, type ServiceError, sourceError } from './cacheable';

/** The `cache_entries` row that says when MyAnimeList last challenged a profile page. No row: not blocked. */
export const PROFILE_BLOCK_KEY = 'internal:profile-pages:challenged';
/** How long one challenge answers for every profile page before a single request tries again. */
export const PROFILE_BLOCK_SECONDS = 30 * 60;
const PROFILE_BLOCK_VERSION = 'profile-block-v1';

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
 * challenge is remembered for all users, in one row read by its key. For `PROFILE_BLOCK_SECONDS` nothing
 * is asked. After that the lease under the same key lets one request through: a challenge renews the row, a
 * page that opens removes it, and any other failure (no such user, a timeout, a 5xx) says nothing about the
 * block and leaves the try to the next request.
 *
 * The list pages (`/animelist/`, `/mangalist/`) are not under it: whether one kind is challenged was never
 * shown to say the same of the other, and a list has the official API as a source of its own.
 */
export class ProfilePages {
  constructor(
    private readonly deps: Pick<CacheDeps, 'cache' | 'locks'>,
    private readonly source: CatalogSource,
  ) {}

  /** The error `url` ends in while the block is known, or `null` when it is worth asking for. */
  async knownFailure(url: string, data?: string): Promise<ServiceError | null> {
    return (await this.state()) === 'blocked' ? sourceError(stillChallenged(url), data) : null;
  }

  async getHtml(url: string, requiredMarkers: string[], owner: string): Promise<SourceResult<string>> {
    // Read again, although `knownFailure` just did: a request that waited for another one's refresh gets
    // here after that refresh was challenged.
    const state = await this.state();
    if (state === 'blocked') return stillChallenged(url);
    if (state === 'open') return this.fetch(url, requiredMarkers);
    if (!(await this.deps.locks.acquire(PROFILE_BLOCK_KEY, owner))) return stillChallenged(url);
    let renewed = false;
    try {
      // The request that held the lease before may have renewed the row since it was read above.
      if ((await this.state()) === 'blocked') return stillChallenged(url);
      const result = await this.fetch(url, requiredMarkers);
      renewed = isChallengedProfile(result);
      return result;
    } finally {
      // A renewed row ends the lease by itself (`refreshLeases` in the store port).
      if (!renewed) await this.attempt('release', () => this.deps.locks.release(PROFILE_BLOCK_KEY, owner));
    }
  }

  private async state(): Promise<'open' | 'blocked' | 'due'> {
    const row = await this.deps.cache.get(PROFILE_BLOCK_KEY);
    if (!row) return 'open';
    return this.deps.cache.isFresh(row) ? 'blocked' : 'due';
  }

  private async fetch(url: string, requiredMarkers: string[]): Promise<SourceResult<string>> {
    const result = await this.source.getHtml(url, requiredMarkers);
    if (isChallengedProfile(result)) {
      const now = Date.now();
      console.warn(JSON.stringify({ type: 'profile_pages_challenged', retryAfterSeconds: PROFILE_BLOCK_SECONDS }));
      await this.attempt('put', () =>
        this.deps.cache.put({
          resourceKey: PROFILE_BLOCK_KEY,
          fetchedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + PROFILE_BLOCK_SECONDS * 1_000).toISOString(),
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
