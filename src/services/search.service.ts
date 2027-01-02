import type { RuntimeConfig } from '../config/env';
import { CHARACTER_SEARCH_PARSER_VERSION, type CharacterSearchResult } from '../domain/character-search';
import { PERSON_SEARCH_PARSER_VERSION, type PersonSearchResult } from '../domain/person-search';
import type { AnimeDetail } from '../domain/anime';
import type { MangaDetail } from '../domain/manga';
import {
  ANIME_SEARCH_PARSER_VERSION,
  type AnimeSearchEntry,
  MANGA_SEARCH_PARSER_VERSION,
  type MangaSearchEntry,
  type SearchEntry,
} from '../domain/search';
import { parseAnimeDetail } from '../parsers/anime-detail.parser';
import { parseMangaDetail } from '../parsers/manga-detail.parser';
import { USER_SEARCH_PARSER_VERSION, type UserSearchResult } from '../domain/user-search';
import { parseCharacterSearch } from '../parsers/character-search.parser';
import { ParserError } from '../parsers/html';
import { parsePersonSearch } from '../parsers/person-search.parser';
import { lastSearchPage, parseAnimeSearchResults, parseMangaSearchResults } from '../parsers/search.parser';
import { parseUserSearch, entrySchema as userSearchEntrySchema } from '../parsers/user-search.parser';
import type { CatalogSource, SourceResult } from '../ports/driven/catalog-source.port';
import type { CatalogStore } from '../ports/driven/catalog-store.port';
import { SEARCH_PAGE_SIZE, searchUrl, userSearchUrl } from '../source/mal-urls';
import {
  type CacheDeps,
  isChallengedProfile,
  ServiceError,
  type ServiceResponse,
  sourceError,
  storeEmptyPage,
  type WaitUntil,
  withCache,
} from './cacheable';
import { readSlice, type Selection, type SliceRequest, type SliceResponse, type SourcePage } from './list-slice';
import { type StoredPage, sourcePage } from './results-page';

// MyAnimeList's own limit, on its five searches: "Your search text must be no more than 100 characters in
// length." (2026-12-24). It counts characters, not bytes: 100 kana search normally. Until then this was
// 64, which refused the full title of many an anime made from a light novel.
const MAX_QUERY_LENGTH = 100;

// An exact-title search on MAL 303-redirects to the entity's detail page; MalClient follows the
// redirect, so metadata.finalUrl is a detail URL like https://myanimelist.net/anime/1/Cowboy_Bebop.
// Routing on that is more precise than the old title-string marker guard, which rejected the detail
// page as UPSTREAM_SUSPICIOUS (issue #16). Genre-browse redirects land on /anime/genre/... — no
// trailing id — so this pattern does not match them.
const DETAIL_LANDING = /^https:\/\/myanimelist\.net\/(anime|manga)\/(\d+)\b/;

// The results table's Rated column prints the short form (`PG-13`, `R+`), the detail page the long one
// (`PG-13 - Teens 13 or older`). An exact-title match must answer in the same form as a results row.
function shortRating(rating: string | null): string | null {
  const short = rating?.split(' - ')[0].trim();
  return short && short !== 'None' ? short : null;
}

// AnimeDetail carries every SearchEntry field; the one gap is url, which is nullable on the detail
// but required on the entry, so it falls back to the landing URL (the canonical detail URL). The dates
// are the detail's own, which are full dates or null — a results row can also carry `2027-10`.
function animeDetailToEntry(detail: AnimeDetail, landed: string): AnimeSearchEntry {
  return {
    malId: detail.malId,
    url: detail.url ?? landed,
    title: detail.title,
    imageUrl: detail.imageUrl,
    synopsis: detail.synopsis,
    type: detail.type,
    score: detail.score,
    startDate: detail.aired.from,
    endDate: detail.aired.to,
    members: detail.members,
    episodes: detail.episodes,
    rating: shortRating(detail.rating),
  };
}

// The manga counterpart: the middle column is volumes, not episodes (the documented anime/manga
// search asymmetry). Same url fallback as the anime mapper.
function mangaDetailToEntry(detail: MangaDetail, landed: string): MangaSearchEntry {
  return {
    malId: detail.malId,
    url: detail.url ?? landed,
    title: detail.title,
    imageUrl: detail.imageUrl,
    synopsis: detail.synopsis,
    type: detail.type,
    score: detail.score,
    startDate: detail.published.from,
    endDate: detail.published.to,
    members: detail.members,
    volumes: detail.volumes,
    chapters: detail.chapters,
  };
}

export interface TitleSearchFilters {
  type?: string;
  status?: string;
  rating?: string;
  score?: string;
  minScore?: string;
  genres?: string;
  genresExclude?: string;
  sfw?: string;
  producers?: string;
  magazines?: string;
  orderBy?: string;
  sort?: string;
  letter?: string;
  startDate?: string;
  endDate?: string;
  maxScore?: string;
}

// All values verified against real anime.php/manga.php responses (server-side filtering confirmed;
// see docs/routes.md). order_by uses the sort-column codes from the results-table header links.
//
// The type codes are the search form's own `<option>` values (re-read 2026-10-11), each confirmed by
// the type column of the results: anime `7` returns only CM, `8` only PV, `9` only TV Special; manga
// `2` only Light Novel and `8` only Novel. `novel` used to map to `2`, so `?type=novel` returned light
// novels.
const ANIME_TYPE_MAP: Record<string, string> = {
  tv: '1',
  ova: '2',
  movie: '3',
  special: '4',
  ona: '5',
  music: '6',
  cm: '7',
  pv: '8',
  tv_special: '9',
};
const MANGA_TYPE_MAP: Record<string, string> = {
  manga: '1',
  lightnovel: '2',
  oneshot: '3',
  doujin: '4',
  manhwa: '5',
  manhua: '6',
  novel: '8',
};
// What the type column of the results says for each of them, one search per code (2026-12-24).
const TYPE_LABELS: Record<string, string> = {
  tv: 'TV',
  ova: 'OVA',
  movie: 'Movie',
  special: 'Special',
  ona: 'ONA',
  music: 'Music',
  cm: 'CM',
  pv: 'PV',
  tv_special: 'TV Special',
  manga: 'Manga',
  lightnovel: 'Light Novel',
  oneshot: 'One-shot',
  doujin: 'Doujinshi',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  novel: 'Novel',
};
const STATUS_MAP: Record<string, string> = {
  airing: '1',
  publishing: '1',
  complete: '2',
  finished: '2',
  upcoming: '3',
};
// Two statuses only the manga form has: "On Hiatus" and "Discontinued".
const MANGA_ONLY_STATUS_MAP: Record<string, string> = { hiatus: '4', discontinued: '5' };
const RATING_MAP: Record<string, string> = { g: '1', pg: '2', pg13: '3', r17: '4', r: '5', rx: '6' };
// The `o=` column codes, each checked against the live results rather than taken from Jikan's
// legacy builder: `episodes` sorts 500/293/220, `id` sorts 64614/64501/64487, `members` puts Naruto
// and Shippuuden first, `rated` groups by classification. **`title` (code 0) is not here on
// purpose** — it returns the same order for both directions and is not alphabetical, so MAL is
// ignoring it, and offering it would be an ordering that does not order.
const ORDER_BY_MAP: Record<string, string> = {
  start_date: '2',
  score: '3',
  episodes: '4',
  volumes: '4',
  end_date: '5',
  type: '6',
  members: '7',
  popularity: '7',
  rating: '8',
  mal_id: '9',
};

// `Object.hasOwn`, because a plain object also answers to the names JavaScript gives every object:
// `map['constructor']` is a function, and `?type=constructor` went to MAL as one, which ignored it.
function codeFor(name: string, value: string, map: Record<string, string>): string {
  const key = value.toLowerCase();
  if (!Object.hasOwn(map, key))
    throw new ServiceError('INVALID_FILTER', 400, `Invalid "${name}"; allowed: ${Object.keys(map).join(', ')}.`);
  return map[key];
}

// Digits first: `Number.parseInt` reads `1abc` and `1.5` as 1. Null when it is not a positive id.
function parseId(raw: string): number | null {
  const text = raw.trim();
  const id = Number(text);
  return /^\d+$/.test(text) && id > 0 && Number.isSafeInteger(id) ? id : null;
}

// A day the month does not have rolls over to the next one (February 30 becomes March 1), so a date
// is real when it comes back unchanged. MAL drops a filter with an impossible date without a word.
function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseGenreIds(name: string, value: string): string[] {
  return value.split(',').map((raw) => {
    const id = parseId(raw);
    if (id === null)
      throw new ServiceError('INVALID_FILTER', 400, `"${name}" must be comma-separated positive genre ids.`);
    return String(id);
  });
}

// The genre MyAnimeList files adult titles under, on both media. Every anime it rates "Rx - Hentai" has
// it: `r=6&genre_ex[]=12` finds nothing (2026-12-24).
const HENTAI_GENRE_ID = '12';

// A flag in Jikan, so a bare `?sfw` is `true`.
function parseSfw(raw: string | undefined): boolean {
  if (raw === undefined || raw.toLowerCase() === 'false') return false;
  if (raw === '' || raw.toLowerCase() === 'true') return true;
  throw new ServiceError('INVALID_FILTER', 400, '"sfw" must be "true" or "false".');
}

/** The types asked for, checked. One is MyAnimeList's own filter; more than one is not. */
function parseTypes(type: 'anime' | 'manga', raw: string | undefined): string[] {
  if (!raw) return [];
  const map = type === 'anime' ? ANIME_TYPE_MAP : MANGA_TYPE_MAP;
  const names = raw.split(',').map((name) => name.trim().toLowerCase());
  for (const name of names) codeFor('type', name, map);
  return [...new Set(names)];
}

function parseMaxScore(filters: TitleSearchFilters): number | null {
  const raw = filters.maxScore?.trim();
  if (!raw) return null;
  const max = Number(raw);
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(raw) || max < 1 || max > 10)
    throw new ServiceError('INVALID_FILTER', 400, '"max_score" must be a number from 1 to 10, like 7 or 7.5.');
  if (max < Number(filters.score ?? filters.minScore ?? 0))
    throw new ServiceError('INVALID_FILTER', 400, '"max_score" is lower than the minimum score asked for.');
  // The list by descending score, the default order of `order_by=score`, starts at the other end, and
  // where it reaches the maximum is thousands of places down.
  if (filters.orderBy?.toLowerCase() === 'score' && (filters.sort || 'desc').toLowerCase() === 'desc')
    throw new ServiceError(
      'INVALID_FILTER',
      400,
      '"max_score" with "order_by=score" needs "sort=asc": MyAnimeList has no maximum score, and its descending list starts at the highest.',
    );
  return max;
}

// How far a search is read when part of the filter is applied here: 250 places. Each distinct search has
// its own pages, so this is also the most requests to MyAnimeList that one request can cause.
const SEARCH_WALK_PAGES = 5;

/**
 * The filters MyAnimeList's form does not have, applied to its results in its order: several types, and a
 * maximum score. With the scores ascending, a maximum is only where the list ends, and the pages before
 * the one asked for need no reading.
 */
function selectionFor(filters: TitleSearchFilters, types: string[], maxScore: number | null) {
  const labels = types.length > 1 ? new Set(types.map((name) => TYPE_LABELS[name])) : null;
  const ofType = (entry: SearchEntry) => labels === null || (entry.type !== null && labels.has(entry.type));
  const upToMax = (entry: SearchEntry) => maxScore === null || (entry.score !== null && entry.score <= maxScore);
  const byScore = filters.orderBy?.toLowerCase() === 'score';
  if (maxScore !== null && byScore)
    return labels ? { until: upToMax, keep: ofType, maxPages: SEARCH_WALK_PAGES } : { until: upToMax };
  if (labels === null && maxScore === null) return {};
  return { keep: (entry: SearchEntry) => ofType(entry) && upToMax(entry), maxPages: SEARCH_WALK_PAGES };
}

/** The same selection with one more condition. */
function narrowed(selection: Selection<SearchEntry>, also?: (entry: SearchEntry) => boolean): Selection<SearchEntry> {
  if (!also) return selection;
  const { keep } = selection;
  return {
    ...selection,
    keep: keep ? (entry) => keep(entry) && also(entry) : also,
    maxPages: SEARCH_WALK_PAGES,
  };
}

function buildTitleSearchParams(
  type: 'anime' | 'manga',
  filters: TitleSearchFilters,
  types: string[],
  maxScore: number | null,
): [string, string][] {
  const extra: [string, string][] = [];
  if (types.length === 1) {
    const map = type === 'anime' ? ANIME_TYPE_MAP : MANGA_TYPE_MAP;
    extra.push(['type', map[types[0]]]);
  }
  if (filters.status) {
    const map = type === 'manga' ? { ...STATUS_MAP, ...MANGA_ONLY_STATUS_MAP } : STATUS_MAP;
    extra.push(['status', codeFor('status', filters.status, map)]);
  }
  if (filters.rating) {
    if (type !== 'anime') throw new ServiceError('INVALID_FILTER', 400, '"rating" only applies to anime search.');
    extra.push(['r', codeFor('rating', filters.rating, RATING_MAP)]);
  }
  // MAL's form has one score dropdown, and it is a minimum — so `score` and `min_score` are the
  // same knob under two names. Accepting both is for people porting from Jikan; setting both to
  // different values is a contradiction worth refusing rather than silently picking one.
  const rawScore = filters.score ?? filters.minScore;
  if (filters.score && filters.minScore && filters.score !== filters.minScore) {
    throw new ServiceError(
      'INVALID_FILTER',
      400,
      '"score" and "min_score" are the same filter on MyAnimeList; pass only one.',
    );
  }
  if (rawScore) {
    const score = Number.parseInt(rawScore, 10);
    if (!Number.isInteger(score) || score < 1 || score > 10 || String(score) !== rawScore)
      throw new ServiceError('INVALID_FILTER', 400, '"score" must be an integer 1-10.');
    extra.push(['score', String(score)]);
  } else if (maxScore !== null) {
    // Leaves out the titles with no score, which the ascending list has first.
    extra.push(['score', '1']);
  }
  // Multiple ids are ANDed by MyAnimeList, not ORed: on "love", `genre[]=12` returns 16 and
  // `genre[]=49` returns 3, but the two together return 0 — an entry has to carry every id given.
  if (filters.genres) for (const id of parseGenreIds('genres', filters.genres)) extra.push(['genre[]', id]);
  // `genre_ex[]` drops every entry that carries the id. Checked on 2026-12-24 against the genres stored for
  // each title: the 100 anime with the most members, without the 58 that carry Action, are the first 42 of
  // the list that excludes it, in the same order. `gx=1`, tried in July, does nothing.
  const excluded = filters.genresExclude ? parseGenreIds('genres_exclude', filters.genresExclude) : [];
  if (parseSfw(filters.sfw)) excluded.push(HENTAI_GENRE_ID);
  for (const id of new Set(excluded)) extra.push(['genre_ex[]', id]);
  // Matches the company in any role: studio, producer or licensor. Checked on 2026-12-24 the same way: all
  // of the 100 titles looked at for each of MAPPA, Aniplex and Sunrise name it. In July this was refused
  // because "gundam" answered the same list with and without Sunrise, which made nearly every Gundam.
  if (filters.producers) {
    if (type !== 'anime') throw new ServiceError('INVALID_FILTER', 400, '"producers" only applies to anime search.');
    const producerId = parseId(filters.producers);
    if (producerId === null) {
      throw new ServiceError(
        'INVALID_FILTER',
        400,
        '"producers" takes a single positive producer id; MyAnimeList\'s search accepts one.',
      );
    }
    extra.push(['p', String(producerId)]);
  }
  // A magazine filter exists for manga only, as `mid=`. Confirmed: "berserk" alone returns 50
  // results, `mid=2` (Young Animal) narrows it to the 2 that actually run there.
  if (filters.magazines) {
    if (type !== 'manga') throw new ServiceError('INVALID_FILTER', 400, '"magazines" only applies to manga search.');
    const magazineId = parseId(filters.magazines);
    if (magazineId === null) {
      throw new ServiceError(
        'INVALID_FILTER',
        400,
        '"magazines" takes a single positive magazine id; MyAnimeList\'s search accepts one.',
      );
    }
    extra.push(['mid', String(magazineId)]);
  }
  // MAL's advanced search splits each bound into three selects — month, day, year, in that order:
  // `sm`/`sd`/`sy` for the start bound and `em`/`ed`/`ey` for the end one. Verified against the
  // live search and against the results' own Aired field: `ey=2005&em=12&ed=31` on "naruto" returns
  // titles from 2003, 2004 and 2005 and nothing later.
  //
  // One edge worth knowing rather than hiding: an entry whose date MAL does not have ("Aired: Not
  // available") is *included* by either bound rather than filtered out.
  for (const [value, name, keys] of [
    [filters.startDate, 'start_date', ['sm', 'sd', 'sy']],
    [filters.endDate, 'end_date', ['em', 'ed', 'ey']],
  ] as const) {
    if (!value) continue;
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) throw new ServiceError('INVALID_FILTER', 400, `"${name}" must be a date in YYYY-MM-DD form.`);
    const [, year, month, day] = match;
    if (!isRealDate(Number(year), Number(month), Number(day))) {
      throw new ServiceError('INVALID_FILTER', 400, `"${name}" is not a real date.`);
    }
    extra.push([keys[0], String(Number(month))], [keys[1], String(Number(day))], [keys[2], year]);
  }
  if (filters.letter) {
    if (!/^[A-Za-z]$/.test(filters.letter))
      throw new ServiceError('INVALID_FILTER', 400, '"letter" must be a single letter.');
    extra.push(['letter', filters.letter.toUpperCase()]);
  }
  if (filters.orderBy) {
    extra.push(['o', codeFor('order_by', filters.orderBy, ORDER_BY_MAP)]);
    // `w` is the direction: 1 descending, 2 ascending. Confirmed against the live search —
    // `o=3&w=1` returns Gintama and Shingeki, `o=3&w=2` returns the bottom of the score table.
    // Popularity is the place in the members ranking: ascending, and first unless asked otherwise, is the
    // title with the most members.
    const byPopularity = filters.orderBy.toLowerCase() === 'popularity';
    const ascending = filters.sort ? filters.sort.toLowerCase() === 'asc' : byPopularity;
    extra.push(['w', ascending === byPopularity ? '1' : '2']);
  } else if (filters.sort) {
    throw new ServiceError('INVALID_FILTER', 400, '"sort" needs "order_by" to say which column to sort.');
  }
  if (filters.sort && !['asc', 'desc'].includes(filters.sort.toLowerCase())) {
    throw new ServiceError('INVALID_FILTER', 400, '"sort" must be "asc" or "desc".');
  }
  return extra;
}

// Exact-match user searches redirect straight to `/profile/<username>`. When MyAnimeList challenges
// that profile page, the redirect URL already names the matching user (issue #115).
const PROFILE_REDIRECT_PATH = /^\/profile\/([^/]+)\/?$/;
const CHALLENGED_PROFILE_REDIRECT_TTL_SECONDS = 60;

function challengedRedirectUser(source: Exclude<SourceResult<string>, { kind: 'success' }>): UserSearchResult | null {
  if (!isChallengedProfile(source) || !source.metadata.finalUrl) return null;
  const match = new URL(source.metadata.finalUrl).pathname.match(PROFILE_REDIRECT_PATH);
  if (!match?.[1]) return null;
  let username: string;
  try {
    username = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const candidate = {
    username,
    url: `https://myanimelist.net/profile/${encodeURIComponent(username)}`,
    avatarUrl: null,
    joinedAt: null,
  };
  const parsed = userSearchEntrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export class SearchService {
  private readonly deps: CacheDeps;
  private readonly catalog: CatalogStore['catalogLists'];
  constructor(
    store: CatalogStore,
    private readonly source: CatalogSource,
    private readonly config: RuntimeConfig,
    waitUntil?: WaitUntil,
  ) {
    this.deps = { cache: store.cacheEntries, locks: store.refreshLeases, waitUntil };
    this.catalog = store.catalogLists;
  }

  private validateQuery(rawQuery: string | undefined): string {
    const query = (rawQuery ?? '').trim();
    if (!query || query.length > MAX_QUERY_LENGTH)
      throw new ServiceError(
        'INVALID_QUERY',
        400,
        `Query parameter "q" is required and must be 1-${MAX_QUERY_LENGTH} characters.`,
      );
    return query;
  }

  private async search(
    type: 'anime' | 'manga',
    rawQuery: string | undefined,
    slice: SliceRequest,
    filters: TitleSearchFilters,
    requestId: string,
    keep?: (entry: SearchEntry) => boolean,
  ): Promise<SliceResponse<SearchEntry>> {
    const types = parseTypes(type, filters.type);
    const maxScore = parseMaxScore(filters);
    const extra = buildTitleSearchParams(type, filters, types, maxScore);
    const hasQuery = (rawQuery ?? '').trim() !== '';
    if (types.length > 1 && extra.length === 0 && !hasQuery)
      throw new ServiceError(
        'INVALID_QUERY',
        400,
        'More than one "type" needs "q", "order_by" or another filter: without one, MyAnimeList\'s search answers nothing.',
      );
    // A pure filter search (no text query) is valid on MAL — q is only required when there are
    // no filters at all, otherwise the request would be an unbounded catalog dump.
    const query = extra.length > 0 && !hasQuery ? '' : this.validateQuery(rawQuery);
    return readSlice(
      { ...slice, pageSize: SEARCH_PAGE_SIZE },
      (page) => this.searchPage(type, query, page, extra, requestId),
      narrowed(selectionFor(filters, types, maxScore), keep),
    );
  }

  private async searchPage(
    type: 'anime' | 'manga',
    query: string,
    page: number,
    extra: [string, string][],
    requestId: string,
  ): Promise<SourcePage<SearchEntry>> {
    const filterKey = extra.map(([key, value]) => `${key}=${value}`).join('&');
    const cacheKey = `catalog:search:${type}:${query.toLowerCase()}:page:${page}${filterKey ? `:${filterKey}` : ''}`;
    // Separate versions because the two searches no longer share a shape: the anime row's middle
    // column is episodes, the manga row's is volumes.
    const version = type === 'anime' ? ANIME_SEARCH_PARSER_VERSION : MANGA_SEARCH_PARSER_VERSION;
    const result = await withCache<StoredPage<SearchEntry>>(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      version,
      () => this.catalog.get<StoredPage<SearchEntry>>(cacheKey),
      async () => {
        // Route on where the fetch actually landed (metadata.finalUrl), not a title-string marker.
        // MAL redirects an exact-title search to the detail page; the old marker guard
        // ('Search Anime - MyAnimeList.net', absent on a detail page) turned that into a 502. The
        // landing URL tells us precisely which page we got: the search page, a detail page, or a
        // wrong page (e.g. the genre-browse redirect the old marker existed to catch).
        // getHtml is called with no required marker, because an exact-title match legitimately
        // lands on the detail page (which has no search marker). The marker is instead checked
        // below, on the results branch only, so a wrong body served at the search URL (the
        // genre-browse page MAL used to redirect us to) is still refused rather than parsed as empty.
        const marker = type === 'anime' ? 'Search Anime - MyAnimeList.net' : 'Search Manga - MyAnimeList.net';
        // MAL treats a query under three characters as matching nothing (`q=86` and `q=ab` both come
        // back "No titles that matched"), so the anime called *86* was unreachable. Quoted, the same
        // query is searched: `q="86"` returns the 86 titles. Quoting also switches MAL to substring
        // matching (it brings *GR86 x Initial D* too), so longer queries are left as typed.
        const sourceQuery = query.length > 0 && query.length < 3 ? `"${query}"` : query;
        const source = await this.source.getHtml(searchUrl(type, sourceQuery, page, extra), []);
        // Zero results and a page past the end are both a 404 here — the first with the search page and
        // "No titles that matched your query were found.", the second with MAL's generic page — and both
        // mean the same thing to the caller: an empty page, not a missing resource.
        if (source.kind === 'not_found') {
          return storeEmptyPage<SearchEntry>(this.catalog, cacheKey, version);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const landed = source.metadata.finalUrl ?? source.metadata.url;
        const detail = landed.match(DETAIL_LANDING);
        let value: SearchEntry[];
        if (detail && detail[1] === type) {
          // An exact-title match: the body is the entity's detail page. Reuse the detail parser and
          // map it to a single search entry — the title the user searched for. A detail page that
          // cannot be parsed (an independent detail-parser gap on some real pages) degrades to 502
          // UPSTREAM_SUSPICIOUS like the rest of the API, rather than leaking a ParserError as a 500.
          const malId = Number(detail[2]);
          try {
            value =
              type === 'anime'
                ? [animeDetailToEntry(parseAnimeDetail(source.value, malId), landed)]
                : [mangaDetailToEntry(parseMangaDetail(source.value, malId), landed)];
          } catch (error) {
            if (error instanceof ParserError) {
              throw sourceError({
                kind: 'suspicious',
                reason: `detail_parse_failed:${error.message}`,
                metadata: source.metadata,
              });
            }
            throw error;
          }
        } else if (landed.includes(`/${type}.php`) && source.value.includes(marker)) {
          value = type === 'anime' ? parseAnimeSearchResults(source.value) : parseMangaSearchResults(source.value);
        } else {
          // Neither a detail page nor a genuine search page — e.g. the /anime/genre/... browse page.
          throw sourceError({ kind: 'suspicious', reason: 'unexpected_search_landing', metadata: source.metadata });
        }
        const found = { items: value, lastPage: lastSearchPage(source.value) };
        await this.catalog.put(cacheKey, found, new Date().toISOString(), version);
        return found;
      },
      requestId,
    );
    return sourcePage(result);
  }

  /** `keep` is a condition of the caller's own that MyAnimeList's form does not have, applied to its results. */
  anime(
    query: string | undefined,
    slice: SliceRequest,
    filters: TitleSearchFilters,
    requestId: string,
    keep?: (entry: SearchEntry) => boolean,
  ): Promise<SliceResponse<SearchEntry>> {
    return this.search('anime', query, slice, filters, requestId, keep);
  }
  manga(
    query: string | undefined,
    slice: SliceRequest,
    filters: TitleSearchFilters,
    requestId: string,
    keep?: (entry: SearchEntry) => boolean,
  ): Promise<SliceResponse<SearchEntry>> {
    return this.search('manga', query, slice, filters, requestId, keep);
  }

  async users(
    rawQuery: string | undefined,
    page: number,
    requestId: string,
  ): Promise<ServiceResponse<UserSearchResult[]>> {
    const query = this.validateQuery(rawQuery);
    const cacheKey = `catalog:search:users:${query.toLowerCase()}:page:${page}`;
    let challengedRedirect: UserSearchResult[] | null = null;
    try {
      return await withCache(
        this.deps,
        cacheKey,
        this.config.catalogTtlSeconds,
        USER_SEARCH_PARSER_VERSION,
        () => this.catalog.get<UserSearchResult[]>(cacheKey),
        async () => {
          const source = await this.source.getHtml(userSearchUrl(query, page), []);
          // "No users found" comes with a 404. Further out MAL stops paginating altogether and answers
          // 400 (measured: `show=1008` is a 404, `show=2400` a 400), which past page 1 is the same end.
          if (
            source.kind === 'not_found' ||
            (page > 1 && source.kind === 'upstream_error' && source.reason === 'bad_request')
          ) {
            return storeEmptyPage(this.catalog, cacheKey, USER_SEARCH_PARSER_VERSION);
          }
          if (source.kind !== 'success') {
            const redirectedUser = challengedRedirectUser(source);
            if (redirectedUser) {
              // Keep any previously stored full entry intact via withCache's stale fallback; only
              // answer the redirect-derived match on a cold miss, without caching it long-term.
              const existing = await this.catalog.get<UserSearchResult[]>(cacheKey);
              if (existing === null) challengedRedirect = [redirectedUser];
            }
            throw sourceError(source);
          }
          let value: UserSearchResult[];
          try {
            value = parseUserSearch(source.value, query);
          } catch (error) {
            // Two legitimate shapes exist here (a results list, or an exact match redirecting straight
            // to a single profile), so a blanket requiredMarkers check on getHtml would false-positive
            // on whichever shape it didn't ask for. Anything that fails to parse as either is upstream
            // behaving unexpectedly, not a bug on our side — the same 502 every other route gives for a
            // suspicious response, instead of leaking a raw ParserError as a generic 500.
            if (error instanceof ParserError)
              throw sourceError({ kind: 'suspicious', reason: error.message, metadata: source.metadata });
            throw error;
          }
          const fetchedAt = new Date().toISOString();
          await this.catalog.put(cacheKey, value, fetchedAt, USER_SEARCH_PARSER_VERSION);
          return value;
        },
        requestId,
      );
    } catch (error) {
      if (challengedRedirect) {
        return {
          data: challengedRedirect,
          cached: false,
          stale: false,
          refreshFailed: false,
          fetchedAt: new Date().toISOString(),
          ttlSeconds: CHALLENGED_PROFILE_REDIRECT_TTL_SECONDS,
        };
      }
      throw error;
    }
  }

  async characters(
    rawQuery: string | undefined,
    page: number,
    requestId: string,
  ): Promise<SourcePage<CharacterSearchResult>> {
    const query = this.validateQuery(rawQuery);
    const cacheKey = `catalog:search:characters:${query.toLowerCase()}:page:${page}`;
    const result = await withCache<StoredPage<CharacterSearchResult>>(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      CHARACTER_SEARCH_PARSER_VERSION,
      () => this.catalog.get<StoredPage<CharacterSearchResult>>(cacheKey),
      async () => {
        const source = await this.source.getHtml(searchUrl('character', query, page), ['Search Results']);
        // "No results found" with a 404, for zero matches and past the last page alike.
        if (source.kind === 'not_found') {
          return storeEmptyPage<CharacterSearchResult>(this.catalog, cacheKey, CHARACTER_SEARCH_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const found = { items: parseCharacterSearch(source.value), lastPage: lastSearchPage(source.value) };
        await this.catalog.put(cacheKey, found, new Date().toISOString(), CHARACTER_SEARCH_PARSER_VERSION);
        return found;
      },
      requestId,
    );
    return sourcePage(result);
  }

  people(
    rawQuery: string | undefined,
    page: number,
    requestId: string,
  ): Promise<ServiceResponse<PersonSearchResult[]>> {
    const query = this.validateQuery(rawQuery);
    const cacheKey = `catalog:search:people:${query.toLowerCase()}:page:${page}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      PERSON_SEARCH_PARSER_VERSION,
      () => this.catalog.get<PersonSearchResult[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(searchUrl('people', query, page), ['Search Results']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parsePersonSearch(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, PERSON_SEARCH_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }
}
