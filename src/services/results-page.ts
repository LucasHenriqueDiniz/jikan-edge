import type { ServiceResponse } from './cacheable';
import type { SourcePage } from './list-slice';

/** A page of a list, as cached: its entries, and the last page its pager links. */
export interface ResultsPage<T> {
  items: T[];
  /** Null in a row stored before the pager was read. */
  lastPage: number | null;
}

/**
 * What a cached list page can hold: `ResultsPage`, which is what is written here, or the list alone, which is an
 * empty page and every one stored before `/v4`. The versions from `65b0fcf9` on read both, so going back to one of
 * them is safe; an older one answers 500 for the rows written here.
 */
export type StoredPage<T> = ResultsPage<T> | T[];

export function pageOf<T>(stored: StoredPage<T>): ResultsPage<T> {
  return Array.isArray(stored) ? { items: stored, lastPage: null } : stored;
}

export function sourcePage<T>({ data, ...rest }: ServiceResponse<StoredPage<T>>): SourcePage<T> {
  const { items, lastPage } = pageOf(data);
  return { ...rest, data: items, lastPage };
}
