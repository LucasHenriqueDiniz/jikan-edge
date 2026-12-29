import type { ServiceResponse } from './cacheable';

/** A page of a list, as cached: its entries, and the last page its pager links. */
export interface ResultsPage<T> {
  items: T[];
  lastPage: number | null;
}

/**
 * What a cached list page can hold: the list alone, which is what this version writes, or `ResultsPage`, which
 * is what `/v4` writes. Both are read, because the two versions share the rows: while a deploy spreads, after a
 * rollback, and from the preview of a branch, which wrote the second one in the production database on 2026-12-29
 * and turned those searches into a 500 here.
 */
export type StoredPage<T> = ResultsPage<T> | T[];

export function entriesOnly<T>({ data, ...rest }: ServiceResponse<StoredPage<T>>): ServiceResponse<T[]> {
  return { ...rest, data: Array.isArray(data) ? data : data.items };
}
