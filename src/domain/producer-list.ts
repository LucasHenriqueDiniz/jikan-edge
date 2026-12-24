export interface ProducerListEntry {
  malId: number;
  name: string;
  count: number;
  url: string;
}

export const PRODUCER_LIST_PARSER_VERSION = 'producer-list-html-v2';

/** A company named by the anime this instance has stored, and how many of them name it. */
export interface CompanyTitles {
  malId: number;
  name: string;
  count: number;
}

// Stored in `catalog_lists` with no `cache_entries` row: it never expires and the retention never
// deletes it. Each run of the census writes over it.
export const PRODUCER_CENSUS_KEY = 'catalog:producers:census';
export const PRODUCER_CENSUS_VERSION = 'producer-census-v1';

// How far the census may be from MyAnimeList, in titles, over the producers that have both counts.
// Measured on 2026-12-24: 911 of the 922 in both were equal and the difference was 0.2% of the titles.
const MAX_DISAGREEMENT = 0.05;

/**
 * MyAnimeList's directory plus the companies it leaves out, counted from the stored anime.
 *
 * The directory's own rows never change. The others are added only while the census agrees with the
 * directory where both have a number: an instance with few anime stored would say that MAPPA has two.
 */
export function completeDirectory(
  directory: ProducerListEntry[],
  census: CompanyTitles[] | null,
  urlOf: (malId: number) => string,
): ProducerListEntry[] {
  if (!census) return directory;
  const counted = new Map(census.map((company) => [company.malId, company.count]));
  const titles = directory.reduce((sum, entry) => sum + entry.count, 0);
  const apart = directory.reduce((sum, entry) => sum + Math.abs(entry.count - (counted.get(entry.malId) ?? 0)), 0);
  if (apart >= titles * MAX_DISAGREEMENT) return directory;
  const listed = new Set(directory.map((entry) => entry.malId));
  const missing = census
    .filter((company) => !listed.has(company.malId))
    .map(({ malId, name, count }) => ({ malId, name, count, url: urlOf(malId) }));
  return [...directory, ...missing].sort((a, b) => a.malId - b.malId);
}
