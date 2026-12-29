import { NotServed } from './errors';

/** The pagination of the lists Jikan cuts where MyAnimeList does. It has these two fields and no more. */
export function simplePagination(page: number, count: number, hasNextPage: boolean, lastPage?: number | null) {
  const here = count > 0 ? page : 1;
  return { last_visible_page: Math.max(hasNextPage ? page + 1 : here, lastPage ?? 1), has_next_page: hasNextPage };
}

export interface JikanPagination {
  last_visible_page: number;
  has_next_page: boolean;
  current_page: number;
  items: { count: number; total: number; per_page: number };
}

interface ListPart {
  count: number;
  hasNextPage: boolean;
  size: { entries: number; exact: boolean };
  /** The list goes on, and this API stopped reading it. */
  truncatedAt?: number;
}

/**
 * Jikan's pagination. Its typed clients read every number as an integer, so none can be null, and
 * MyAnimeList prints a total nowhere. While there is a next page, `total` and `last_visible_page` are the
 * least the list is known to have; on the last page they are exact. See ADR D7 in
 * `docs/architecture/ARCHITECTURE.md`, which this is an exception to.
 */
export function pagination(page: number, perPage: number, part: ListPart): JikanPagination {
  const { count, size, truncatedAt } = part;
  if (truncatedAt !== undefined && count === 0)
    throw new NotServed(
      `This filter is applied to the first ${truncatedAt} entries of MyAnimeList's list, and this page is past them. Ask for an earlier page or a narrower search.`,
    );
  const hasNextPage = part.hasNextPage || truncatedAt !== undefined;
  const upToHere = count === 0 && page > 1 ? 0 : (page - 1) * perPage + count;
  // A next page has at least one entry.
  const total = Math.max(hasNextPage ? page * perPage + 1 : upToHere, size.entries);
  return {
    last_visible_page: Math.max(1, Math.ceil(total / perPage)),
    has_next_page: hasNextPage,
    current_page: page,
    items: { count, total, per_page: perPage },
  };
}

/** A part of a list that is whole in memory. */
export function cut<T>(entries: T[], page: number, perPage: number): ListPart & { data: T[] } {
  const start = (page - 1) * perPage;
  const data = entries.slice(start, start + perPage);
  return {
    data,
    count: data.length,
    hasNextPage: entries.length > start + perPage,
    size: { entries: entries.length, exact: true },
  };
}
