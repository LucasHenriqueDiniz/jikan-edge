import type { CatalogStore } from '../ports/driven/catalog-store.port';

/**
 * How the cleanup is paced. A page is 500 entries read by key, and the pause between pages leaves D1's
 * single queue to live requests: 30 pages with a second between them is ~30 s of wall time every ten
 * minutes, up to 2.16 million entries a day. The table had some 990,000 on 2026-12-25, so a whole pass
 * takes about eleven hours, and an entry goes at most that long after its 14 days.
 *
 * 14 days of retention: an entry is refreshed whenever it is requested after it expires, so one that
 * expired 14 days ago has not been served fresh in two weeks. What is lost by deleting it is a stale
 * copy to fall back on when MyAnimeList is down, for something nobody has asked for since.
 */
export const RETENTION_POLICY = {
  keepExpiredDays: 14,
  pageSize: 500,
  maxPages: 30,
  pauseMs: 1_000,
};

export type RetentionPolicy = typeof RETENTION_POLICY;

/** Where the next run starts, as a `catalog_lists` row. No cache entry has this key, so no run deletes it. */
export const RETENTION_POSITION_KEY = 'internal:cache-retention:position';
const RETENTION_POSITION_VERSION = 'retention-position-v1';

export interface RetentionClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const REAL_CLOCK: RetentionClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface RetentionReport {
  cutoff: string;
  /** The position this run started from; 0 is the start of the table. */
  from: number;
  pages: number;
  scanned: number;
  cacheEntries: number;
  payloads: number;
  databaseBytes: number | null;
  /** `end`: the end of the table, so the next run starts over. `cap`: maxPages reached. */
  stoppedBy: 'end' | 'cap' | 'error';
  error?: string;
}

/**
 * One cleanup run: a stretch of `cache_entries`, in bounded pages, from where the last run stopped. The end
 * of the table ends the run, and the next one starts over. Any failure ends the run instead of being
 * retried — the next run is ten minutes away, and a database that is refusing work is the last thing a
 * cleanup should add load to. The position is saved only by a run that worked, so the one after a failure
 * repeats its pages.
 *
 * The loop is bounded by attempts, not by successful pages. Counting only successes, a database
 * that refused every call would be asked forever, once a second; this was found by a mutant that
 * dropped the early exit on failure and hung the test instead of failing it.
 */
export class CacheRetentionService {
  constructor(
    private readonly store: CatalogStore['retention'],
    private readonly catalog: CatalogStore['catalogLists'],
    private readonly policy: RetentionPolicy = RETENTION_POLICY,
    private readonly clock: RetentionClock = REAL_CLOCK,
  ) {}

  async run(): Promise<RetentionReport> {
    const startedAt = this.clock.now();
    const report: RetentionReport = {
      cutoff: new Date(startedAt - this.policy.keepExpiredDays * 86_400_000).toISOString(),
      from: 0,
      pages: 0,
      scanned: 0,
      cacheEntries: 0,
      payloads: 0,
      databaseBytes: null,
      stoppedBy: 'cap',
    };
    try {
      report.from = (await this.catalog.get<number>(RETENTION_POSITION_KEY)) ?? 0;
      const next = await this.walk(report);
      const savedAt = new Date(startedAt).toISOString();
      await this.catalog.put(RETENTION_POSITION_KEY, next, savedAt, RETENTION_POSITION_VERSION);
    } catch (error) {
      report.stoppedBy = 'error';
      report.error = error instanceof Error ? error.message : String(error);
    }
    return report;
  }

  /** Prunes page after page, adding to `report`, and answers where the next run starts. */
  private async walk(report: RetentionReport): Promise<number> {
    let position = report.from;
    for (let attempt = 0; attempt < this.policy.maxPages; attempt += 1) {
      if (attempt > 0) await this.clock.sleep(this.policy.pauseMs);
      const page = await this.store.prunePage(position, report.cutoff, this.policy.pageSize);
      report.pages += 1;
      report.scanned += page.scanned;
      report.cacheEntries += page.cacheEntries;
      report.payloads += page.payloads;
      report.databaseBytes = page.databaseBytes;
      if (page.scanned < this.policy.pageSize) {
        report.stoppedBy = 'end';
        return 0;
      }
      position = page.last;
    }
    return position;
  }
}
