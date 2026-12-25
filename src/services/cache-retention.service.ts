import type { CatalogStore, PrunedPage } from '../ports/driven/catalog-store.port';

/**
 * How the cleanup is paced. A page is 500 entries read by key, and the pause between pages leaves D1's
 * single queue to live requests: 30 pages with a second between them is ~30 s of wall time every ten
 * minutes, up to 2.16 million entries a day. The table had some 990,000 on 2026-12-25, a pass of about
 * eleven hours. A pass starts twelve hours after the last one did, so an entry goes at most that long after
 * its 14 days, and a small self-hosted table is read twice a day instead of 144 times.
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
  passEveryMs: 12 * 3_600_000,
};

export type RetentionPolicy = typeof RETENTION_POLICY;

/** The `catalog_lists` row that holds the `RetentionPosition`. No cache entry has this key, so no run deletes it. */
export const RETENTION_POSITION_KEY = 'internal:cache-retention:position';
const RETENTION_POSITION_VERSION = 'retention-position-v1';

export interface RetentionPosition {
  /** Where the next run starts. 0 is the start of the table: the last pass is over. */
  next: number;
  passStartedAt: string;
}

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
  /** `end`: the end of the table. `cap`: maxPages reached. `rest`: too early for another pass. */
  stoppedBy: 'end' | 'cap' | 'rest' | 'error';
  error?: string;
}

/** Notes the failure that ended the run. A second one, saving the position, does not hide the first. */
function stopOn(error: unknown, report: RetentionReport): void {
  report.stoppedBy = 'error';
  report.error ??= error instanceof Error ? error.message : String(error);
}

/**
 * One cleanup run: a stretch of `cache_entries`, in bounded pages, from where the last run stopped. The end
 * of the table ends the run and the pass. Any failure ends the run instead of being retried — the next run
 * is ten minutes away, and a database that is refusing work is the last thing a cleanup should add load to
 * — and the pages before it still count: the next run starts at the one that failed.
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
    const now = this.clock.now();
    const report: RetentionReport = {
      cutoff: new Date(now - this.policy.keepExpiredDays * 86_400_000).toISOString(),
      from: 0,
      pages: 0,
      scanned: 0,
      cacheEntries: 0,
      payloads: 0,
      databaseBytes: null,
      stoppedBy: 'cap',
    };
    try {
      const at = new Date(now).toISOString();
      let position = await this.catalog.get<RetentionPosition>(RETENTION_POSITION_KEY);
      if (!position?.next) {
        if (position && now - Date.parse(position.passStartedAt) < this.policy.passEveryMs)
          return { ...report, stoppedBy: 'rest' };
        position = { next: 0, passStartedAt: at };
      }
      report.from = position.next;
      const next = await this.walk(report);
      if (report.pages > 0)
        await this.catalog.put(RETENTION_POSITION_KEY, { ...position, next }, at, RETENTION_POSITION_VERSION);
    } catch (error) {
      stopOn(error, report);
    }
    return report;
  }

  /** Prunes page after page, adding to `report`, and answers where the next run starts. */
  private async walk(report: RetentionReport): Promise<number> {
    let next = report.from;
    for (let attempt = 0; attempt < this.policy.maxPages; attempt += 1) {
      if (attempt > 0) await this.clock.sleep(this.policy.pauseMs);
      let page: PrunedPage;
      try {
        page = await this.store.prunePage(next, report.cutoff, this.policy.pageSize);
      } catch (error) {
        stopOn(error, report);
        return next;
      }
      report.pages += 1;
      report.scanned += page.scanned;
      report.cacheEntries += page.cacheEntries;
      report.payloads += page.payloads;
      report.databaseBytes = page.databaseBytes;
      if (page.scanned < this.policy.pageSize) {
        report.stoppedBy = 'end';
        return 0;
      }
      next = page.last;
    }
    return next;
  }
}
