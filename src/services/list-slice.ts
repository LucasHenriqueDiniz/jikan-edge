import type { ServiceResponse } from './cacheable';

/** The part of a list a caller asked for. Without `limit`, one MyAnimeList page. */
export interface SliceRequest {
  page: number;
  limit?: number;
  /**
   * Leave out what the MyAnimeList page before this window already had. Its search gives a few entries again at
   * the start of the next page (7 of the first 150 for "gundam", 2026-12-29).
   */
  distinct?: boolean;
}

/** A page of MyAnimeList's list. `lastPage` is the last one its pager links, which can be short of the real last. */
export type SourcePage<T> = ServiceResponse<T[]> & { lastPage?: number | null };

export type SliceResponse<T> = ServiceResponse<T[]> & {
  perPage: number;
  hasNextPage: boolean;
  /** How many places of MyAnimeList's list were read, when the answer ends there and the list does not. */
  truncatedAt?: number;
  /** How many entries the list has, as far as the pages read say: all of them when `exact`, at least that many otherwise. */
  size: { entries: number; exact: boolean };
};

export interface Selection<T> {
  /** Entries to leave out, wherever they are. The list is then read from its first page. */
  keep?: (entry: T) => boolean;
  /** Where the list ends for this caller: at the first entry that fails. */
  until?: (entry: T) => boolean;
  /** The most MyAnimeList pages to read. Only with `keep`. */
  maxPages?: number;
}

// Pages read at the same time when a filter needs many of them. One after another, the 15 pages of a ranking
// took 15 s when none was cached and 2.7 s when all were (2026-12-24).
const PAGES_AT_ONCE = 5;

/** The entries without the ones already in `seen`, which it adds to. */
function unseen<T extends { malId: number }>(entries: T[], seen = new Set<number>()): T[] {
  return entries.filter(({ malId }) => {
    const isNew = !seen.has(malId);
    seen.add(malId);
    return isNew;
  });
}

/**
 * Cuts the asked part out of MyAnimeList's own list, in its own order.
 *
 * MyAnimeList serves fixed pages of 50. A `limit` is a window over them: 25 a page is half of one, and a
 * window that starts in one page and ends in the next reads both. A filter MyAnimeList does not have
 * (`keep`) is applied to its pages from the first one on, so the entries stay in its order and every
 * position is the one it published. That costs a page for every 50 places read, so it stops at `maxPages`
 * and says so in `truncatedAt`. After the first page it reads several at once: as many as the rows kept so far
 * say are missing.
 *
 * The pages of one answer can be hours apart, and an entry that changed place in between is on two of them. It
 * is answered once, where it came first. With `keep` the next entry takes the free place. Without it the answer
 * is one short, so that the pages after it still start where they did.
 *
 * Every page goes through `readPage` and its own cache entry, shared by all the windows over it. Without
 * `limit`, `keep` or `until` this reads the one page asked for, and answers what it says.
 */
export async function readSlice<T extends { malId: number }>(
  { page, limit, distinct, pageSize }: SliceRequest & { pageSize: number },
  readPage: (page: number) => Promise<SourcePage<T>>,
  { keep, until, maxPages = Number.POSITIVE_INFINITY }: Selection<T> = {},
): Promise<SliceResponse<T>> {
  const perPage = limit ?? pageSize;
  const start = (page - 1) * perPage;
  const end = start + perPage;
  const firstPage = keep ? 1 : Math.floor(start / pageSize) + 1;
  const skipped = (firstPage - 1) * pageSize;
  const outOfReach = start >= maxPages * pageSize;

  const parts: SourcePage<T>[] = [];
  const entries: T[] = [];
  const kept = new Set<number>();
  let ended = false;
  let at = firstPage;
  const done = () => ended || outOfReach || at > maxPages || skipped + entries.length >= end;
  const pagesAhead = () => {
    if (!keep || parts.length === 0) return 1;
    const keptPerPage = entries.length / parts.length;
    return Math.min(PAGES_AT_ONCE, maxPages - at + 1, Math.ceil((end - entries.length) / keptPerPage));
  };
  do {
    const batch = await Promise.allSettled(Array.from({ length: pagesAhead() }, (_, index) => readPage(at + index)));
    for (const result of batch) {
      if (result.status === 'rejected') throw result.reason;
      const part = result.value;
      parts.push(part);
      const cut = until ? part.data.findIndex((entry) => !until(entry)) : -1;
      const inside = cut === -1 ? part.data : part.data.slice(0, cut);
      entries.push(...(keep ? unseen(inside.filter(keep), kept) : inside));
      ended = cut !== -1 || part.data.length < pageSize;
      at += 1;
      if (done()) break;
    }
  } while (!done());

  // A page past the end is empty and says nothing of how long the list is.
  const sizeOf = () => {
    const seen = entries.length === 0 && skipped > 0 ? 0 : skipped + entries.length;
    if (ended) return { entries: seen, exact: seen > 0 || skipped === 0 };
    const linked = keep || until ? 0 : Math.max(0, ...parts.map((part) => ((part.lastPage ?? 1) - 1) * pageSize + 1));
    return { entries: Math.max(seen, linked), exact: false };
  };
  const more = skipped + entries.length > end;
  const truncated = !ended && !more && (outOfReach || at > maxPages);
  const asked = entries.slice(start - skipped, end - skipped);
  // One MyAnimeList page more when it is not cached, which it is for whoever reads the list in order. Without it
  // the answer still stands.
  const before =
    distinct && !keep && firstPage > 1 && asked.length > 0 ? await readPage(firstPage - 1).catch(() => null) : null;
  const answered = new Set(before?.data.map(({ malId }) => malId));
  const { lastPage: _, ...first } = parts[0];
  return {
    ...first,
    data: parts.length > 1 || before ? unseen(asked, answered) : asked,
    cached: parts.every((part) => part.cached),
    stale: parts.some((part) => part.stale),
    refreshFailed: parts.some((part) => part.refreshFailed),
    // The age of the answer is the age of its oldest part.
    fetchedAt: parts.map((part) => part.fetchedAt).sort()[0],
    ...(parts.some((part) => part.sourceBlocked) ? { sourceBlocked: true } : {}),
    perPage,
    hasNextPage: more || (!ended && !truncated),
    ...(truncated ? { truncatedAt: maxPages * pageSize } : {}),
    size: sizeOf(),
  };
}
