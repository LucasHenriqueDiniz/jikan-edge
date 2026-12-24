import { type CompanyTitles, PRODUCER_CENSUS_KEY, PRODUCER_CENSUS_VERSION } from '../domain/producer-list';
import type { CatalogStore } from '../ports/driven/catalog-store.port';

/**
 * How the count is paced. Measured twice in production (2026-12-24, ids up to 65,841): 44 reads of 1,500
 * ids, 2.7 and 3.4 s of SQL in total, 152 and 199 ms at worst, 216 thousand rows read. D1 answers one
 * query at a time, so the pause is what lets the live requests through.
 */
export const CENSUS_POLICY = { idsPerRead: 1_500, pauseMs: 500 };

export interface CensusReport {
  reads: number;
  companies: number;
  /** `done`: every anime was counted and the result is stored. `empty`: there is nothing to count. */
  stoppedBy: 'done' | 'empty' | 'error';
  error?: string;
}

/**
 * Counts how many of the stored anime name each company, and stores the list under one key.
 *
 * MyAnimeList's producer directory links a third of its producers; MAPPA, Wit Studio and Aniplex are
 * not on it (issue #70). The anime pages already stored name nearly all of them, so the rest comes from
 * there, with no request to MyAnimeList.
 *
 * All or nothing: a failure ends the run and leaves the last list in place, because half a count would
 * be a wrong number for every company.
 */
export class ProducerCensusService {
  constructor(
    private readonly census: CatalogStore['producerCensus'],
    private readonly catalog: CatalogStore['catalogLists'],
    private readonly policy = CENSUS_POLICY,
    private readonly sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {}

  async run(): Promise<CensusReport> {
    const report: CensusReport = { reads: 0, companies: 0, stoppedBy: 'done' };
    const companies = new Map<number, CompanyTitles>();
    try {
      const top = await this.census.topAnimeId();
      for (let after = 0; after < top; after += this.policy.idsPerRead) {
        if (after > 0) await this.sleep(this.policy.pauseMs);
        for (const found of await this.census.companiesBetween(after, after + this.policy.idsPerRead)) {
          const known = companies.get(found.malId);
          companies.set(found.malId, known ? { ...known, count: known.count + found.count } : found);
        }
        report.reads += 1;
      }
      report.companies = companies.size;
      if (companies.size === 0) return { ...report, stoppedBy: 'empty' };
      const list = [...companies.values()].sort((a, b) => a.malId - b.malId);
      await this.catalog.put(PRODUCER_CENSUS_KEY, list, new Date().toISOString(), PRODUCER_CENSUS_VERSION);
    } catch (error) {
      return { ...report, stoppedBy: 'error', error: error instanceof Error ? error.message : String(error) };
    }
    return report;
  }
}
