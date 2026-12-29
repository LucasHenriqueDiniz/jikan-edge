import type { ServiceResponse } from './cacheable';
import type { SourcePage } from './list-slice';

/** A page of a list, as cached: its entries, and the last page its pager links. */
export interface ResultsPage<T> {
  items: T[];
  /** Null in a row stored before the pager was read. */
  lastPage: number | null;
}

/** What a cached row can hold. One stored before 2026-12-29, and an empty page, is the list alone. */
export type StoredPage<T> = ResultsPage<T> | T[];

export function pageOf<T>(stored: StoredPage<T>): ResultsPage<T> {
  return Array.isArray(stored) ? { items: stored, lastPage: null } : stored;
}

export function sourcePage<T>({ data, ...rest }: ServiceResponse<StoredPage<T>>): SourcePage<T> {
  const { items, lastPage } = pageOf(data);
  return { ...rest, data: items, lastPage };
}
