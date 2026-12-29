import type { AnimeDetail } from '../../domain/anime';
import type { MangaDetail } from '../../domain/manga';
import type { AnimeSearchEntry, MangaSearchEntry, SearchEntry } from '../../domain/search';
import { ADULT_GENRES, type CatalogueService } from '../../services/catalogue.service';
import type { SliceResponse } from '../../services/list-slice';
import type { TitleSearchFilters } from '../../services/search.service';
import { type AnimeRow, animeRow, type JikanAnime } from './format/anime';
import { type JikanManga, type MangaRow, mangaRow } from './format/manga';
import { InvalidParameter, NotServed } from './errors';
import type { JikanQuery } from './query';

export const ANIME_TYPES = ['tv', 'movie', 'ova', 'special', 'ona', 'music', 'cm', 'pv', 'tv_special'] as const;
export const MANGA_TYPES = ['manga', 'novel', 'lightnovel', 'oneshot', 'doujin', 'manhwa', 'manhua'] as const;
export const TYPE_LABEL: Record<(typeof ANIME_TYPES)[number], string> = {
  tv: 'TV',
  movie: 'Movie',
  ova: 'OVA',
  special: 'Special',
  ona: 'ONA',
  music: 'Music',
  cm: 'CM',
  pv: 'PV',
  tv_special: 'TV Special',
};
export const RATINGS = ['g', 'pg', 'pg13', 'r17', 'r', 'rx'] as const;
const ANIME_STATUS = ['airing', 'complete', 'upcoming'] as const;
const MANGA_STATUS = ['publishing', 'complete', 'hiatus', 'discontinued', 'upcoming'] as const;
const ORDERS = ['mal_id', 'title', 'start_date', 'end_date', 'score', 'scored_by', 'rank', 'popularity', 'members'];
const ANIME_ORDERS = [...ORDERS, 'favorites', 'episodes'];
const MANGA_ORDERS = [...ORDERS, 'favorites', 'chapters', 'volumes'];

/** The orders MyAnimeList's search has. `rank` is the score from the highest down. */
const SORTED_THERE = new Set([
  'mal_id',
  'start_date',
  'end_date',
  'score',
  'rank',
  'popularity',
  'members',
  'episodes',
]);
const SORTED_THERE_MANGA = new Set([...SORTED_THERE, 'volumes']);

export type Sort = 'asc' | 'desc';

export interface TitleSearch {
  q?: string;
  /** Whether anything narrows the list: a text or a filter. */
  narrowed: boolean;
  filters: TitleSearchFilters;
  keep?: (entry: SearchEntry) => boolean;
  orderBy?: string;
  sort: Sort;
  /** The order is one MyAnimeList's search does not have. */
  sortHere: boolean;
}

export function sortOf(query: JikanQuery): Sort {
  return query.oneOf('sort', ['asc', 'desc']) ?? 'asc';
}

/** MyAnimeList takes 100 characters, and Jikan took 255. */
export function searchText(query: JikanQuery): string | undefined {
  const q = query.text('q');
  if (q !== undefined && q.length > 100)
    throw new InvalidParameter(
      'q',
      'The q must not be greater than 100 characters, the most MyAnimeList searches for.',
    );
  return q;
}

function single(query: JikanQuery, one: string, many: string): number | undefined {
  const ids = [...query.ids(many), ...query.ids(one)];
  if (ids.length > 1)
    throw new NotServed(`"${many}" takes one id here: MyAnimeList's search has no way to ask for several.`);
  return ids[0];
}

/** Reads the parameters `/anime` and `/manga` share, checks them by Jikan's rules, and says them in MyAnimeList's. */
export function titleSearch(media: 'anime' | 'manga', query: JikanQuery): TitleSearch {
  const isAnime = media === 'anime';
  const q = searchText(query);
  const letter = query.text('letter');
  if (letter !== undefined && !/^[A-Za-z]$/.test(letter))
    throw new InvalidParameter('letter', 'The letter must be 1 letter.');
  if (letter && q) throw new InvalidParameter('letter', 'The letter field prohibits q from being present.');

  const score = query.number('score', 1, 9.99);
  const min = query.number('min_score', 0, 10);
  const max = query.number('max_score', 1, 10);
  if (score !== undefined && (min !== undefined || max !== undefined))
    throw new InvalidParameter('score', 'The score field prohibits min_score / max_score from being present.');
  if (min !== undefined && max !== undefined && min > max)
    throw new InvalidParameter('min_score', `The min score must be less than or equal to ${max}.`);
  const lowest = score ?? (min || undefined);
  const highest = score ?? (max === 10 ? undefined : max);

  const startDate = query.date('start_date');
  const endDate = query.date('end_date');
  if (startDate && endDate && startDate > endDate)
    throw new InvalidParameter('start_date', 'The start date must be a date before or equal to end date.');

  const orderBy = query.oneOf('order_by', isAnime ? ANIME_ORDERS : MANGA_ORDERS);
  const sort = sortOf(query);
  const sfw = query.flag('sfw');
  query.flag('unapproved');
  const excluded = new Set([...query.ids('genres_exclude'), ...(sfw ? ADULT_GENRES : [])]);

  const filters: TitleSearchFilters = {
    type: query.oneOf('type', isAnime ? ANIME_TYPES : MANGA_TYPES),
    status: query.oneOf<string>('status', isAnime ? ANIME_STATUS : MANGA_STATUS),
    genres: query.ids('genres').join(',') || undefined,
    genresExclude: [...excluded].join(',') || undefined,
    // MyAnimeList's minimum is a whole number. The rest of a minimum like 7.5 is applied to its answer.
    minScore: lowest === undefined || lowest < 1 ? undefined : String(Math.floor(lowest)),
    maxScore: highest?.toString(),
    letter,
    startDate,
    endDate,
  };
  if (isAnime) {
    filters.rating = query.oneOf('rating', RATINGS);
    filters.producers = single(query, 'producer', 'producers')?.toString();
  } else {
    filters.magazines = single(query, 'magazine', 'magazines')?.toString();
  }
  const filtered = Object.values(filters).some((value) => value !== undefined);

  const wholeMinimum = lowest === undefined || Number.isInteger(lowest);
  const conditions: ((entry: SearchEntry) => boolean)[] = [];
  if (!wholeMinimum) conditions.push((entry) => entry.score !== null && entry.score >= lowest);
  // Jikan's `sfw` leaves out this type of manga as well.
  if (sfw && !isAnime) conditions.push((entry) => entry.type !== 'Doujinshi');

  const sortHere = orderBy !== undefined && !(isAnime ? SORTED_THERE : SORTED_THERE_MANGA).has(orderBy);
  if (!sortHere) Object.assign(filters, orderOn(orderBy ?? (q ? undefined : 'mal_id'), sort));
  return {
    q,
    narrowed: q !== undefined || filtered,
    filters,
    keep: conditions.length > 0 ? (entry) => conditions.every((holds) => holds(entry)) : undefined,
    orderBy,
    sort,
    sortHere,
  };
}

function orderOn(orderBy: string | undefined, sort: Sort): Pick<TitleSearchFilters, 'orderBy' | 'sort'> {
  if (orderBy === undefined) return {};
  // The first of the ranking is the highest score.
  if (orderBy === 'rank') return { orderBy: 'score', sort: sort === 'asc' ? 'desc' : 'asc' };
  return { orderBy, sort };
}

/** The most entries put in an order MyAnimeList does not have: the whole of the list has to be read for it. */
export const SORTED_HERE = 250;

/**
 * A whole search put in another order. Only a whole one: the first page by title of a list read halfway
 * would be wrong. Entries without the value come last, either way.
 */
export function inOrder<T>(entries: T[], rankedBy: (entry: T) => string | number | null, sort: Sort): T[] {
  const direction = sort === 'desc' ? -1 : 1;
  return entries
    .map((entry) => ({ entry, value: rankedBy(entry) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null);
      const order =
        typeof a.value === 'string' ? a.value.localeCompare(String(b.value), 'en') : a.value - Number(b.value);
      return order * direction;
    })
    .map(({ entry }) => entry);
}

export function wholeOrRefuse<T>(result: SliceResponse<T>, orderBy: string): T[] {
  if (result.truncatedAt !== undefined || result.hasNextPage)
    throw new NotServed(
      `MyAnimeList's search does not sort by "${orderBy}", and this API sorts by it only a search of up to ${SORTED_HERE} entries. This one has more: add "q" or a filter.`,
    );
  return result.data;
}

// A payload of the first version has its genres as names and no broadcast, which is not what is read here.
function current(detail: AnimeDetail | MangaDetail): boolean {
  return detail.genres.every((genre) => typeof genre === 'object') && Array.isArray(detail.titleSynonyms);
}

export async function animeRows(catalogue: CatalogueService, rows: AnimeRow[]): Promise<JikanAnime[]> {
  const stored = await catalogue.sheets(
    'anime',
    rows.map((row) => row.malId),
  );
  return rows.map((row) => animeRow(row, stored.get(row.malId)));
}

export async function mangaRows(catalogue: CatalogueService, rows: MangaRow[]): Promise<JikanManga[]> {
  const stored = await catalogue.sheets(
    'manga',
    rows.map((row) => row.malId),
  );
  return rows.map((row) => mangaRow(row, stored.get(row.malId)));
}

const bare = (detail: AnimeDetail | MangaDetail) => ({
  malId: detail.malId,
  title: detail.title,
  imageUrl: detail.imageUrl,
  type: detail.type,
  score: detail.score,
  synopsis: detail.synopsis,
});

/** A stored title, which in a row of the first version is its name and little more. */
export const storedAnime = (detail: AnimeDetail): JikanAnime =>
  current(detail)
    ? animeRow({ malId: detail.malId, title: detail.title, imageUrl: null }, detail)
    : animeRow(bare(detail), undefined);
export const storedManga = (detail: MangaDetail): JikanManga =>
  current(detail)
    ? mangaRow({ malId: detail.malId, title: detail.title, imageUrl: null }, detail)
    : mangaRow(bare(detail), undefined);

export const fromAnimeSearch = (entry: SearchEntry): AnimeRow => entry as AnimeSearchEntry;
export const fromMangaSearch = (entry: SearchEntry): MangaRow => entry as MangaSearchEntry;
