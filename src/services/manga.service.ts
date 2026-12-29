import type { RuntimeConfig } from '../config/env';
import { MANGA_PARSER_VERSION, TOP_MANGA_PARSER_VERSION, type MangaDetail, type MangaListEntry } from '../domain/manga';
import { cleanReview } from '../domain/review';
import { TOP_MANGA_FILTERS, TOP_MANGA_TYPES, TOP_PAGE_SIZE } from '../source/mal-urls';
import { readSlice, type SliceRequest, type SliceResponse } from './list-slice';
import { storedTitles, type StoredTitles } from './stored-titles';
import { parseRanking, RANKING_WALK_PAGES, type RankingQuery, withFavorites } from './top-filter';
import type { ExternalLink, RelationEntry } from '../domain/anime';
import { GENRE_PARSER_VERSION, type GenreTaxonomyEntry } from '../domain/genre';
import { MAGAZINE_PARSER_VERSION, type Magazine } from '../domain/magazine';
import { CHARACTERS_STAFF_PARSER_VERSION, type CharacterRole } from '../domain/characters-staff';
import { STATISTICS_PARSER_VERSION, type EntryStatistics } from '../domain/statistics';
import { PICTURES_PARSER_VERSION, type Picture } from '../domain/picture';
import { NEWS_PARSER_VERSION, type NewsItem, storedNewsItem } from '../domain/news';
import type { ListPage } from '../domain/pagination';
import { FORUM_PARSER_VERSION, type ForumThread, storedThread } from '../domain/forum';
import { MORE_INFO_PARSER_VERSION, type MoreInfo } from '../domain/more-info';
import { TITLE_RECOMMENDATIONS_PARSER_VERSION, type TitleRecommendation } from '../domain/title-recommendation';
import { TITLE_REVIEWS_PARSER_VERSION, type TitleReview } from '../domain/title-review';
import { parseMangaDetail } from '../parsers/manga-detail.parser';
import { parseGenreTaxonomy } from '../parsers/genre-taxonomy.parser';
import { parseTopManga } from '../parsers/top-manga.parser';
import { parseMagazines } from '../parsers/magazines.parser';
import { parseCharacters } from '../parsers/characters-staff.parser';
import { TITLE_USERUPDATES_PARSER_VERSION, type MangaUserUpdate, withMangaCounters } from '../domain/title-userupdates';
import { parseMangaUserUpdates } from '../parsers/title-userupdates.parser';
import { parseStatistics } from '../parsers/statistics.parser';
import { parsePictures } from '../parsers/pictures.parser';
import { parseNews } from '../parsers/news.parser';
import { listPage } from '../parsers/next-page';
import { parseForum } from '../parsers/forum.parser';
import { parseMoreInfo } from '../parsers/more-info.parser';
import { parseTitleRecommendations } from '../parsers/title-recommendations.parser';
import { parseTitleReviews } from '../parsers/title-reviews.parser';
import type { CatalogSource } from '../ports/driven/catalog-source.port';
import type { CatalogStore } from '../ports/driven/catalog-store.port';
import {
  charactersUrl,
  forumUrl,
  genreTaxonomyUrl,
  magazinesUrl,
  mangaDetailUrl,
  moreInfoUrl,
  newsUrl,
  picturesUrl,
  statisticsUrl,
  titleRecommendationsUrl,
  titleReviewsUrl,
  titleUserUpdatesUrl,
  topMangaUrl,
} from '../source/mal-urls';
import { CHARACTER_PAGE_BUDGET, refreshLeaseSecondsFor } from '../source/fetch-policy';
import {
  CHARACTERS_PAGE_MARKERS,
  DETAIL_PAGE_MARKERS,
  FORUM_PAGE_MARKERS,
  NEWS_PAGE_MARKERS,
  PICTURES_PAGE_MARKERS,
  RECOMMENDATIONS_PAGE_MARKERS,
} from '../source/page-markers';
import {
  type CacheDeps,
  isPastLastPage,
  landedOnAnotherPage,
  mapData,
  ServiceError,
  type ServiceResponse,
  sourceError,
  storeEmptyPage,
  type WaitUntil,
  withCache,
} from './cacheable';
import type { ReviewFilter } from './review-filter';
import { parseGenreFilter } from './genre-filter';

const GENRES_CACHE_KEY = 'catalog:genres:manga';
const MAGAZINES_CACHE_KEY = 'catalog:magazines';

export class MangaService {
  private readonly deps: CacheDeps;
  private readonly manga: CatalogStore['manga'];
  private readonly catalog: CatalogStore['catalogLists'];
  constructor(
    store: CatalogStore,
    private readonly source: CatalogSource,
    private readonly config: RuntimeConfig,
    waitUntil?: WaitUntil,
  ) {
    this.deps = { cache: store.cacheEntries, locks: store.refreshLeases, waitUntil };
    this.manga = store.manga;
    this.catalog = store.catalogLists;
  }

  private validateMalId(rawId: string): number {
    const malId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(malId) || malId <= 0 || String(malId) !== rawId)
      throw new ServiceError('INVALID_MANGA_ID', 400, 'Manga id is invalid.');
    return malId;
  }

  /** Several titles as they are stored, without asking MyAnimeList for any. */
  async stored(rawIds: string): Promise<StoredTitles<MangaDetail>> {
    return storedTitles(rawIds, 'INVALID_MANGA_ID', (malIds) => this.manga.getMany(malIds));
  }

  async detail(rawId: string, requestId: string): Promise<ServiceResponse<MangaDetail>> {
    const malId = this.validateMalId(rawId);
    return withCache(
      this.deps,
      `manga:${malId}:detail`,
      this.config.animeTtlSeconds,
      MANGA_PARSER_VERSION,
      () => this.manga.get(malId),
      async () => {
        const source = await this.source.getHtml(mangaDetailUrl(malId), DETAIL_PAGE_MARKERS);
        if (source.kind !== 'success') throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        const detail = parseMangaDetail(source.value, malId, fetchedAt);
        await this.manga.put(detail, fetchedAt, MANGA_PARSER_VERSION);
        return detail;
      },
      requestId,
    );
  }

  // The MAL manga detail page already carries everything Jikan's "full" schema would add
  // (relations, external links) — there's no separate theme-songs/streaming concept for manga,
  // so full() is a plain alias of detail() rather than a second fetch of the same data.
  full(rawId: string, requestId: string): Promise<ServiceResponse<MangaDetail>> {
    return this.detail(rawId, requestId);
  }

  async relations(rawId: string, requestId: string): Promise<ServiceResponse<RelationEntry[]>> {
    const result = await this.detail(rawId, requestId);
    return { ...result, data: result.data.relations };
  }

  async externalLinks(rawId: string, requestId: string): Promise<ServiceResponse<ExternalLink[]>> {
    const result = await this.detail(rawId, requestId);
    return { ...result, data: result.data.externalLinks };
  }

  async characters(rawId: string, requestId: string): Promise<ServiceResponse<CharacterRole[]>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:manga:${malId}:characters`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      CHARACTERS_STAFF_PARSER_VERSION,
      () => this.catalog.get<CharacterRole[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(
          charactersUrl('manga', malId),
          CHARACTERS_PAGE_MARKERS.manga,
          CHARACTER_PAGE_BUDGET,
        );
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseCharacters(source.value, 'manga');
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, CHARACTERS_STAFF_PARSER_VERSION);
        return value;
      },
      requestId,
      refreshLeaseSecondsFor(CHARACTER_PAGE_BUDGET),
    );
  }

  async genres(rawFilter: string | undefined, requestId: string): Promise<ServiceResponse<GenreTaxonomyEntry[]>> {
    const filter = parseGenreFilter(rawFilter);
    const result = await withCache(
      this.deps,
      GENRES_CACHE_KEY,
      this.config.catalogTtlSeconds,
      GENRE_PARSER_VERSION,
      () => this.catalog.get<GenreTaxonomyEntry[]>(GENRES_CACHE_KEY),
      async () => {
        const source = await this.source.getHtml(genreTaxonomyUrl('manga'), ['category-type', 'name="genre[]"']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseGenreTaxonomy(source.value, 'manga');
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(GENRES_CACHE_KEY, value, fetchedAt, GENRE_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return filter ? { ...result, data: result.data.filter((entry) => entry.type === filter) } : result;
  }

  async topManga(slice: SliceRequest, query: RankingQuery, requestId: string): Promise<SliceResponse<MangaListEntry>> {
    const { tab, keep } = parseRanking(query, TOP_MANGA_FILTERS, TOP_MANGA_TYPES);
    return readSlice<MangaListEntry>(
      { ...slice, pageSize: TOP_PAGE_SIZE },
      (page) => this.topMangaPage(page, tab, requestId),
      keep ? { keep, maxPages: RANKING_WALK_PAGES } : {},
    );
  }

  private topMangaPage(
    page: number,
    tab: string | null,
    requestId: string,
  ): Promise<ServiceResponse<MangaListEntry[]>> {
    const cacheKey = `catalog:top:manga:page:${page}${tab ? `:${tab}` : ''}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      TOP_MANGA_PARSER_VERSION,
      async () => withFavorites(await this.catalog.get<MangaListEntry[]>(cacheKey), tab),
      async () => {
        const source = await this.source.getHtml(topMangaUrl(page, tab), ['ranking-list']);
        if (isPastLastPage(source, page)) {
          return storeEmptyPage(this.catalog, cacheKey, TOP_MANGA_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseTopManga(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, TOP_MANGA_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async magazines(rawQuery: string | undefined, requestId: string): Promise<ServiceResponse<Magazine[]>> {
    const result = await withCache(
      this.deps,
      MAGAZINES_CACHE_KEY,
      this.config.catalogTtlSeconds,
      MAGAZINE_PARSER_VERSION,
      () => this.catalog.get<Magazine[]>(MAGAZINES_CACHE_KEY),
      async () => {
        const source = await this.source.getHtml(magazinesUrl(), ['genre-name-link']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseMagazines(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(MAGAZINES_CACHE_KEY, value, fetchedAt, MAGAZINE_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    const query = (rawQuery ?? '').trim().toLowerCase();
    return query
      ? { ...result, data: result.data.filter((magazine) => magazine.name.toLowerCase().includes(query)) }
      : result;
  }

  private async perMangaResource<T>(
    rawId: string,
    resource: string,
    url: string,
    requiredMarkers: string[],
    parserVersion: string,
    parse: (html: string) => T,
    requestId: string,
    whenMissing?: () => Promise<T>,
  ): Promise<ServiceResponse<T>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:manga:${malId}:${resource}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      parserVersion,
      () => this.catalog.get<T>(cacheKey),
      async () => {
        const source = await this.source.getHtml(url, requiredMarkers);
        let value: T;
        if (source.kind === 'success') value = parse(source.value);
        else if (source.kind === 'not_found' && whenMissing) value = await whenMissing();
        else throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, parserVersion);
        return value;
      },
      requestId,
    );
  }

  statistics(rawId: string, requestId: string): Promise<ServiceResponse<EntryStatistics>> {
    const malId = this.validateMalId(rawId);
    return this.perMangaResource(
      rawId,
      'statistics',
      statisticsUrl('manga', malId),
      ['Summary Stats'],
      STATISTICS_PARSER_VERSION,
      (html) => parseStatistics(html),
      requestId,
    );
  }

  async userUpdates(
    rawId: string,
    page: number,
    requestId: string,
  ): Promise<ServiceResponse<ListPage<MangaUserUpdate>>> {
    const malId = this.validateMalId(rawId);
    const result = await this.perMangaResource<ListPage<MangaUserUpdate>>(
      rawId,
      `userupdates:page:${page}`,
      titleUserUpdatesUrl('manga', malId, page),
      ['Summary Stats'],
      TITLE_USERUPDATES_PARSER_VERSION,
      (html) => listPage(html, 'userUpdates', page, parseMangaUserUpdates(html)),
      requestId,
      page > 1 ? async () => ({ items: await this.emptyIfTitleExists(malId), hasNextPage: false }) : undefined,
    );
    return { ...result, data: { ...result.data, items: result.data.items.map(withMangaCounters) } };
  }

  /**
   * Past the last row of the user updates MAL answers 404 (measured 2026-12-22), and an id with no title
   * is a 404 too. The title's own page tells them apart, as for the anime episodes.
   */
  private async emptyIfTitleExists(malId: number): Promise<never[]> {
    if (await this.manga.get(malId)) return [];
    const title = await this.source.getHtml(mangaDetailUrl(malId), DETAIL_PAGE_MARKERS);
    if (title.kind !== 'success') throw sourceError(title);
    return [];
  }

  pictures(rawId: string, requestId: string): Promise<ServiceResponse<Picture[]>> {
    const malId = this.validateMalId(rawId);
    return this.perMangaResource(
      rawId,
      'pictures',
      picturesUrl('manga', malId),
      PICTURES_PAGE_MARKERS.entry,
      PICTURES_PARSER_VERSION,
      parsePictures,
      requestId,
    );
  }

  async news(rawId: string, page: number, requestId: string): Promise<ServiceResponse<ListPage<NewsItem>>> {
    const malId = this.validateMalId(rawId);
    const result = await this.perMangaResource(
      rawId,
      `news:page:${page}`,
      newsUrl('manga', malId, page),
      NEWS_PAGE_MARKERS,
      NEWS_PARSER_VERSION,
      (html) => listPage(html, 'news', page, parseNews(html)),
      requestId,
    );
    return mapData(result, (page) => ({ ...page, items: page.items.map(storedNewsItem) }));
  }

  async forum(rawId: string, requestId: string): Promise<ServiceResponse<ForumThread[]>> {
    const malId = this.validateMalId(rawId);
    const result = await this.perMangaResource(
      rawId,
      'forum',
      forumUrl('manga', malId),
      FORUM_PAGE_MARKERS,
      FORUM_PARSER_VERSION,
      parseForum,
      requestId,
    );
    return mapData(result, (threads) => threads.map(storedThread));
  }

  recommendations(rawId: string, requestId: string): Promise<ServiceResponse<TitleRecommendation[]>> {
    const malId = this.validateMalId(rawId);
    return this.perMangaResource(
      rawId,
      'recommendations',
      titleRecommendationsUrl('manga', malId),
      RECOMMENDATIONS_PAGE_MARKERS,
      TITLE_RECOMMENDATIONS_PARSER_VERSION,
      (html) => parseTitleRecommendations(html, 'manga'),
      requestId,
    );
  }

  async reviews(
    rawId: string,
    page: number,
    filter: ReviewFilter,
    requestId: string,
  ): Promise<ServiceResponse<TitleReview[]>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:manga:${malId}:reviews:page:${page}${filter.key}`;
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      TITLE_REVIEWS_PARSER_VERSION,
      () => this.catalog.get<TitleReview[]>(cacheKey),
      async () => {
        // The sort/filter bar, not a review card: a title nobody has reviewed — or whose reviews the
        // toggles exclude — is a real page with no cards, and requiring one answered 502 for every such
        // title. The bar is on all of those, on anime and manga alike (the anime-only `<h2>` was tried
        // first and took manga reviews down).
        const source = await this.source.getHtml(titleReviewsUrl('manga', malId, page, filter.params), [
          'reviews-horiznav-nav-sort-block',
        ]);
        // Past the last page, manga answers 404 and anime a 303 to page 1 (measured 2026-10-11).
        if (isPastLastPage(source, page)) {
          return storeEmptyPage(this.catalog, cacheKey, TITLE_REVIEWS_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const value = landedOnAnotherPage(source, page) ? [] : parseTitleReviews(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, TITLE_REVIEWS_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return mapData(result, (entries) => entries.map(cleanReview));
  }

  moreInfo(rawId: string, requestId: string): Promise<ServiceResponse<MoreInfo>> {
    const malId = this.validateMalId(rawId);
    return this.perMangaResource(
      rawId,
      'moreinfo',
      moreInfoUrl('manga', malId),
      ['id="content"'],
      MORE_INFO_PARSER_VERSION,
      parseMoreInfo,
      requestId,
    );
  }
}
