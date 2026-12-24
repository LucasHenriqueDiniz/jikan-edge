import { ServiceError } from './errors';

interface Pagination {
  page: number;
  limit: number;
  count: number;
  total: number | null;
  hasNextPage: boolean;
  truncatedAt?: number;
}

/** One page of a list, as cached: its items, and whether MyAnimeList links a page after it. */
export interface ListPage<T> {
  items: T[];
  hasNextPage: boolean;
}

// A page number past this is never a real request: MAL's own listings run out long before, and each
// distinct page fetched writes a cache row and costs an upstream request. Before this cap,
// `?page=500000` reached MyAnimeList for real — measured at 1.5s to 8.6s per call.
export const MAX_PAGE = 1000;
const MAX_LIMIT = 300;
const DEFAULT_LIMIT = 100;

// Regex first, on purpose. `Number.parseInt` silently accepts `1e9` as 1, `1.5` as 1 and ` 1` as 1,
// which is how `?page=abc` used to become page 1 without a word to the caller.
function positiveInteger(raw: string | undefined, name: string, max: number, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw))
    throw new ServiceError(`INVALID_${name}`, 400, `"${name.toLowerCase()}" must be a whole number.`);
  const value = Number(raw);
  if (value < 1 || value > max)
    throw new ServiceError(`INVALID_${name}`, 400, `"${name.toLowerCase()}" must be between 1 and ${max}.`);
  return value;
}

export function parsePageParam(raw: string | undefined): number {
  return positiveInteger(raw, 'PAGE', MAX_PAGE, 1);
}

/**
 * The `limit` of a list MyAnimeList serves in fixed pages, up to one of them. Absent when the caller
 * gave none, which means that page as it is.
 */
export function parseSliceLimitParam(raw: string | undefined, pageSize: number): number | undefined {
  return raw === undefined || raw === '' ? undefined : positiveInteger(raw, 'LIMIT', pageSize, pageSize);
}

export function parseLimitParam(raw: string | undefined): number {
  return positiveInteger(raw, 'LIMIT', MAX_LIMIT, DEFAULT_LIMIT);
}

// `total` is a number only where this API genuinely knows one — the user lists, counted in D1.
// Everything else is served one MyAnimeList page at a time, and MAL prints no total anywhere, so
// inventing one from `lastVisiblePage * perPage` would be a fabricated number in the `meta` of an
// API that just removed a field for being misleading.
//
// `hasNextPage` is derived from fullness unless the caller knows better: a page that came back with
// MAL's own page size almost certainly has another behind it. Cheap, and never costs the extra
// upstream request that checking would. A list whose page links the next one passes what it read.
export function paginationMeta(
  page: number,
  perPage: number,
  count: number,
  total: number | null = null,
  hasNextPage: boolean = total === null ? count >= perPage : page * perPage < total,
): Pagination {
  return {
    page,
    limit: perPage,
    count,
    total,
    hasNextPage,
  };
}
