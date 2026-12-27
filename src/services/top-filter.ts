import type { RankingType } from '../source/mal-urls';
import { ServiceError } from './cacheable';

// MyAnimeList ignores an unrecognised ranking tab silently: `topanime.php?type=bogus` answers 200
// with the unfiltered list. Handing the value straight through would therefore turn `?filter=bogus`
// into a wrong list dressed as a correct one — the exact failure mode the query guard exists to
// remove. So the allowed set is enforced here, and it differs by media: see TOP_ANIME_FILTERS and
// TOP_MANGA_FILTERS in mal-urls.ts for the measurement behind that difference.
export function parseTopFilter(raw: string | undefined, allowed: readonly string[]): string | null {
  if (raw === undefined || raw === '') return null;
  const filter = raw.toLowerCase();
  if (!allowed.includes(filter)) {
    throw new ServiceError('INVALID_FILTER', 400, `"filter" must be one of: ${allowed.join(', ')}.`);
  }
  return filter;
}

/** What a caller may ask of a ranking, as it came in the query. */
export interface RankingQuery {
  filter?: string;
  type?: string;
}

/**
 * A page saved before `favorites` existed holds that number in `members` when it is of the favorites tab. Such
 * a page is still answered while MyAnimeList does not, so the number is put under its own name on the way out.
 */
export function withFavorites<T extends { members: number | null; favorites: number | null }>(
  stored: T[] | null,
  tab: string | null,
): T[] | null {
  if (!stored) return null;
  return stored.map((entry) => {
    if (entry.favorites !== undefined) return entry;
    return tab === 'favorite' ? { ...entry, members: null, favorites: entry.members } : { ...entry, favorites: null };
  });
}

// How far a ranking is read when one of its tabs is filtered by type: 750 places. "Airing" (339) and
// "upcoming" (603) end before that; "by popularity" and "favorites" have tens of thousands (2026-12-24).
export const RANKING_WALK_PAGES = 15;

/**
 * The tab of MyAnimeList's ranking to read, and which of its rows to keep.
 *
 * A type alone is a tab of its own, with its own positions. MyAnimeList takes one tab at a time, so a type
 * together with a `filter`, or several types, are picked out of the rows of the wider tab. They keep the
 * order and the `rank` that tab gives them.
 */
export function parseRanking(
  query: RankingQuery,
  filters: readonly string[],
  types: Record<string, RankingType>,
): { tab: string | null; keep?: (entry: { type: string | null }) => boolean } {
  const filter = parseTopFilter(query.filter, filters);
  if (query.type === undefined || query.type === '') return { tab: filter };
  const asked = query.type.split(',').map((raw) => {
    const name = raw.trim().toLowerCase();
    if (!Object.hasOwn(types, name))
      throw new ServiceError('INVALID_FILTER', 400, `"type" must be one or more of: ${Object.keys(types).join(', ')}.`);
    return types[name];
  });
  // `tv,tv` is one type.
  const chosen = [...new Set(asked)];
  if (chosen.length === 1 && filter === null) return { tab: chosen[0].tab };
  const labels = new Set(chosen.flatMap((type) => type.labels));
  return { tab: filter, keep: (entry) => entry.type !== null && labels.has(entry.type) };
}
