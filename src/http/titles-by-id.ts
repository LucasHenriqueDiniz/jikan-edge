import { configFrom } from '../config/env';
import { ServiceError } from '../domain/errors';
import type { StoredTitles } from '../services/stored-titles';
import type { AppContext } from './app-context';
import { cacheControlFor, isStale } from './caching';
import { success } from './response';

/** The `ids` of a request to a search, or undefined when it is a search. The two do not mix. */
export function idsParam(c: AppContext): string | undefined {
  const ids = c.req.queries('ids');
  if (ids === undefined) return undefined;
  const other = [...new URL(c.req.url).searchParams.keys()].find((name) => name !== 'ids');
  if (other)
    throw new ServiceError('INVALID_QUERY', 400, `"ids" goes alone: it is not a search, so it takes no "${other}".`);
  return ids.join(',');
}

/**
 * The answer to `?ids=`. `local`, like the random picks: nothing upstream was asked and nothing will be
 * refreshed. A title that is not stored may be a minute later, so an answer that misses one is asked again.
 */
export function titlesBody<T>(c: AppContext, { data, notStored, fetchedAt }: StoredTitles<T>) {
  const ttlSeconds = configFrom(c.env).animeTtlSeconds;
  const stale = isStale(fetchedAt, ttlSeconds);
  c.header('X-Cache-Status', 'local');
  const keep = cacheControlFor({ stale, fetchedAt, ttlSeconds });
  c.header('Cache-Control', keep === null || notStored.length > 0 ? 'no-cache' : keep);
  return success(data, { cached: true, stale, refreshFailed: false, fetchedAt, notStored });
}
