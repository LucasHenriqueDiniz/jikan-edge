import { D1CatalogStore } from './adapters/d1-catalog-store';
import { D1_RETRY_POLICY } from './adapters/d1-retry';
import type { Env } from './config/env';
import { CacheRetentionService } from './services/cache-retention.service';
import { CatalogueCountService } from './services/catalogue.service';
import { ProducerCensusService } from './services/producer-census.service';

/** The trigger of the producer census, as `triggers.crons` in `wrangler.jsonc` writes it. */
export const CENSUS_CRON = '23 */6 * * *';

/**
 * The Worker's cron entry point (`triggers.crons` in `wrangler.jsonc`): the producer census, and
 * the daily count of the catalogue after it, on its own trigger, and the cache retention run on any other.
 *
 * The store is built with a zero retry window. The request path retries an overloaded D1 because a
 * caller is waiting; here nobody is, and the right answer to an overloaded database is to stop and let
 * the next run try — so the first refusal ends the run (CacheRetentionService treats any error so).
 */
export async function scheduled(controller: ScheduledController, env: Env): Promise<void> {
  const type = controller.cron === CENSUS_CRON ? 'producer_census' : 'cache_retention';
  if (!env.DB) {
    console.warn(JSON.stringify({ type, skipped: 'no D1 binding' }));
    return;
  }
  const store = new D1CatalogStore(env.DB, { ...D1_RETRY_POLICY, windowMs: 0 });
  const report =
    type === 'producer_census'
      ? await new ProducerCensusService(store.producerCensus, store.catalogLists).run()
      : await new CacheRetentionService(store.retention, store.catalogLists).run();
  const log = report.stoppedBy === 'error' ? console.error : console.log;
  log(JSON.stringify({ type, ...report }));
  // After the census and not beside it: the database answers one of them at a time. A census that failed
  // says it is busy, and the count waits for the next run.
  if (type !== 'producer_census' || report.stoppedBy === 'error') return;
  const count = await new CatalogueCountService(store).run();
  const logCount = count.stoppedBy === 'error' ? console.error : console.log;
  logCount(JSON.stringify({ type: 'catalogue_count', ...count }));
}
