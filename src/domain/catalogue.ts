/** The stored entries that can be listed one after another, by id. */
export const CATALOGUE_KINDS = ['anime', 'manga', 'characters', 'people'] as const;
export type CatalogueKind = (typeof CATALOGUE_KINDS)[number];

/** How many ids one block of the count covers: 1 to 1,000 is the first one. */
export const CATALOGUE_BLOCK = 1_000;

/**
 * How many entries are stored in each block of ids. A list by id finds its place with it, and its total,
 * without reading the rows before that place.
 *
 * Stored in `catalog_lists` with no `cache_entries` row, like the producer census: it never expires.
 */
export interface CatalogueCount {
  countedAt: string;
  blocks: Record<CatalogueKind, number[]>;
}
export const CATALOGUE_COUNT_KEY = 'catalog:count';
export const CATALOGUE_COUNT_VERSION = 'catalogue-count-v1';
