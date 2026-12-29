import type { RuntimeConfig } from '../config/env';
import {
  ANIME_PARSER_VERSION,
  SEASON_PARSER_VERSION,
  TOP_ANIME_PARSER_VERSION,
  type AnimeDetail,
  type AnimeListEntry,
  type ExternalLink,
  type RelationEntry,
  type SeasonEntry,
  type StreamingEntry,
  type TopAnimeEntry,
} from '../domain/anime';
import { GENRE_PARSER_VERSION, type GenreTaxonomyEntry } from '../domain/genre';
import { ANIME_FULL_PARSER_VERSION, type AnimeFull } from '../domain/anime-full';
import type { AnimeThemeSongs } from '../domain/anime-theme';
import { VIDEOS_PARSER_VERSION, type EpisodeVideoEntry, type TitleVideos, storedVideos } from '../domain/videos';
import { EPISODE_DETAIL_PARSER_VERSION, type EpisodeDetail, withTypeFlags } from '../domain/episode-detail';
import { TITLE_USERUPDATES_PARSER_VERSION, type TitleUserUpdate } from '../domain/title-userupdates';
import { CHARACTERS_STAFF_PARSER_VERSION, type CharacterRole, type StaffMember } from '../domain/characters-staff';
import { STATISTICS_PARSER_VERSION, type EntryStatistics } from '../domain/statistics';
import { PICTURES_PARSER_VERSION, type Picture } from '../domain/picture';
import { NEWS_PARSER_VERSION, type NewsItem, storedNewsItem } from '../domain/news';
import type { ListPage } from '../domain/pagination';
import { FORUM_PARSER_VERSION, type ForumThread, storedThread } from '../domain/forum';
import { isOnDay, type ScheduleByDay, type ScheduleEntry, slotInUtc } from '../domain/schedule';
import { EPISODES_PARSER_VERSION, type Episode, storedEpisode } from '../domain/episode';
import { MORE_INFO_PARSER_VERSION, type MoreInfo } from '../domain/more-info';
import { TITLE_RECOMMENDATIONS_PARSER_VERSION, type TitleRecommendation } from '../domain/title-recommendation';
import { TITLE_REVIEWS_PARSER_VERSION, type TitleReview } from '../domain/title-review';
import { cleanReview } from '../domain/review';
import { parseAnimeDetail } from '../parsers/anime-detail.parser';
import { parseAnimeFull } from '../parsers/anime-full.parser';
import { parseGenreTaxonomy } from '../parsers/genre-taxonomy.parser';
import { parseCharacters, parseStaff } from '../parsers/characters-staff.parser';
import { parseStatistics } from '../parsers/statistics.parser';
import { parsePictures } from '../parsers/pictures.parser';
import { parseNews } from '../parsers/news.parser';
import { parseForum } from '../parsers/forum.parser';
import { listPage } from '../parsers/next-page';
import { lastEpisodesPage, parseEpisodes } from '../parsers/episodes.parser';
import { parseMoreInfo } from '../parsers/more-info.parser';
import { parseTitleRecommendations } from '../parsers/title-recommendations.parser';
import { parseTitleReviews } from '../parsers/title-reviews.parser';
import { parseSeasonNow } from '../parsers/season-now.parser';
import { parseTitleVideos } from '../parsers/videos.parser';
import { isMissingEpisode, parseEpisodeDetail } from '../parsers/episode-detail.parser';
import { parseAnimeUserUpdates } from '../parsers/title-userupdates.parser';
import {
  SEASON_ARCHIVE_PARSER_VERSION,
  parseSeasonArchive,
  type SeasonArchiveEntry,
} from '../parsers/season-archive.parser';
import {
  SCHEDULE_DAYS,
  SCHEDULE_PARSER_VERSION,
  parseScheduleByDay,
  type ScheduleDay,
} from '../parsers/schedule.parser';
import { parseTopAnime } from '../parsers/top-anime.parser';
import type { CatalogSource } from '../ports/driven/catalog-source.port';
import type { CatalogStore } from '../ports/driven/catalog-store.port';
import {
  animeDetailUrl,
  charactersUrl,
  episodeDetailUrl,
  episodesUrl,
  forumUrl,
  genreTaxonomyUrl,
  moreInfoUrl,
  newsUrl,
  picturesUrl,
  scheduleUrl,
  seasonArchiveUrl,
  seasonByYearUrl,
  seasonNowUrl,
  seasonUpcomingUrl,
  statisticsUrl,
  titleUserUpdatesUrl,
  titleRecommendationsUrl,
  titleReviewsUrl,
  TOP_ANIME_FILTERS,
  TOP_ANIME_TYPES,
  TOP_PAGE_SIZE,
  topAnimeUrl,
  videosUrl,
} from '../source/mal-urls';
import { readSlice, type SliceRequest, type SliceResponse, type SourcePage } from './list-slice';
import { type StoredPage, sourcePage } from './results-page';
import { storedTitles, type StoredTitles } from './stored-titles';
import { parseRanking, RANKING_WALK_PAGES, type RankingQuery, withFavorites } from './top-filter';
import { CHARACTER_PAGE_BUDGET, refreshLeaseSecondsFor } from '../source/fetch-policy';
import {
  CHARACTERS_PAGE_MARKERS,
  DETAIL_PAGE_MARKERS,
  EPISODES_PAGE_MARKERS,
  FORUM_PAGE_MARKERS,
  NEWS_PAGE_MARKERS,
  PICTURES_PAGE_MARKERS,
  RECOMMENDATIONS_PAGE_MARKERS,
} from '../source/page-markers';
import {
  type CacheDeps,
  isPastLastPage,
  landedOnAnotherPage,
  landedOnAnotherPath,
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

const GENRES_CACHE_KEY = 'catalog:genres:anime';

// `?continuing=false` drops the cards MAL lists under "TV (Continuing)". Filtered on the way out, not
// cached apart: both answers come from the same page. The default keeps them, as MAL's page does and
// as this route always has — Jikan excludes them unless asked, and switching to that would shrink
// `/v1/seasons/now` from 165 entries to 120 for every caller who never mentioned it.
function filterContinuing(result: ServiceResponse<SeasonEntry[]>, continuing: boolean): ServiceResponse<SeasonEntry[]> {
  return continuing ? result : { ...result, data: result.data.filter((entry) => !entry.continuing) };
}
interface AnimeCharactersAndStaff {
  characters: CharacterRole[];
  staff: StaffMember[];
}
const VALID_SEASONS = new Set(['winter', 'spring', 'summer', 'fall']);

export class AnimeService {
  private readonly cache: CatalogStore['cacheEntries'];
  private readonly deps: CacheDeps;
  private readonly anime: CatalogStore['anime'];
  private readonly catalog: CatalogStore['catalogLists'];
  // Receives its collaborators; constructs nothing. `src/app.ts` builds the store and the source and
  // hands them over, the way it already handed over `background(c)` — a capability passed in rather
  // than reached for. The optional `source` parameter is gone with it: a dependency that defaults to
  // a real adapter is a composition root hiding in a constructor, and it was also what let a test
  // pass a stand-in the compiler never checked.
  constructor(
    store: CatalogStore,
    private readonly source: CatalogSource,
    private readonly config: RuntimeConfig,
    waitUntil?: WaitUntil,
  ) {
    this.cache = store.cacheEntries;
    this.deps = { cache: store.cacheEntries, locks: store.refreshLeases, waitUntil };
    this.anime = store.anime;
    this.catalog = store.catalogLists;
  }

  private validateMalId(rawId: string): number {
    const malId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(malId) || malId <= 0 || String(malId) !== rawId)
      throw new ServiceError('INVALID_ANIME_ID', 400, 'Anime id is invalid.');
    return malId;
  }

  /** Several titles as they are stored, without asking MyAnimeList for any. */
  async stored(rawIds: string): Promise<StoredTitles<AnimeDetail>> {
    return storedTitles(rawIds, 'INVALID_ANIME_ID', (malIds) => this.anime.getMany(malIds));
  }

  async detail(rawId: string, requestId: string): Promise<ServiceResponse<AnimeDetail>> {
    const malId = this.validateMalId(rawId);
    return withCache(
      this.deps,
      `anime:${malId}:detail`,
      this.config.animeTtlSeconds,
      ANIME_PARSER_VERSION,
      () => this.anime.get(malId),
      async () => {
        const source = await this.source.getHtml(animeDetailUrl(malId), DETAIL_PAGE_MARKERS);
        if (source.kind !== 'success') throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        const detail = parseAnimeDetail(source.value, malId, fetchedAt);
        await this.anime.put(detail, fetchedAt, ANIME_PARSER_VERSION);
        await this.primeFullCache(malId, source.value, fetchedAt);
        return detail;
      },
      requestId,
    );
  }

  full(rawId: string, requestId: string): Promise<ServiceResponse<AnimeFull>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:anime:${malId}:full`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      ANIME_FULL_PARSER_VERSION,
      () => this.catalog.get<AnimeFull>(cacheKey),
      async () => {
        const source = await this.source.getHtml(animeDetailUrl(malId), DETAIL_PAGE_MARKERS);
        if (source.kind !== 'success') throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        const full = parseAnimeFull(source.value, malId, fetchedAt);
        await this.catalog.put(cacheKey, full, fetchedAt, ANIME_FULL_PARSER_VERSION);
        await this.primeDetailCache(malId, full, fetchedAt);
        return full;
      },
      requestId,
    );
  }

  // detail() and full() read the exact same MAL page. Left alone, a client that calls both close
  // together (or two different clients doing so at once) pays for two real upstream fetches of the
  // same HTML, doubling load on MAL for no reason. Whichever one actually refreshes now also writes
  // the other's cache row from the HTML it already has in hand — reads stay independent and cheap,
  // only the write on a genuine refresh gets shared. Best-effort: a priming failure must not fail
  // the request that triggered it, since the primary write above already succeeded.
  private async primeFullCache(malId: number, html: string, fetchedAt: string): Promise<void> {
    try {
      const full = parseAnimeFull(html, malId, fetchedAt);
      const cacheKey = `catalog:anime:${malId}:full`;
      await this.catalog.put(cacheKey, full, fetchedAt, ANIME_FULL_PARSER_VERSION);
      await this.primeCacheEntry(cacheKey, ANIME_FULL_PARSER_VERSION, fetchedAt);
    } catch (error) {
      console.warn(
        JSON.stringify({ type: 'cache_priming_failed', resource: 'anime_full', malId, error: String(error) }),
      );
    }
  }

  private async primeDetailCache(malId: number, full: AnimeFull, fetchedAt: string): Promise<void> {
    try {
      // AnimeFull is AnimeDetail plus themeSongs — strip it before writing to the plain detail
      // table, or /v1/anime/:id would start leaking a field that only /full ever promised.
      const { themeSongs: _themeSongs, ...detail } = full;
      await this.anime.put(detail, fetchedAt, ANIME_PARSER_VERSION);
      await this.primeCacheEntry(`anime:${malId}:detail`, ANIME_PARSER_VERSION, fetchedAt);
    } catch (error) {
      console.warn(
        JSON.stringify({ type: 'cache_priming_failed', resource: 'anime_detail', malId, error: String(error) }),
      );
    }
  }

  private async primeCacheEntry(resourceKey: string, parserVersion: string, fetchedAt: string): Promise<void> {
    const expiresAt = new Date(Date.parse(fetchedAt) + this.config.animeTtlSeconds * 1000).toISOString();
    await this.cache.put({ resourceKey, fetchedAt, expiresAt, sourceStatus: 'success', parserVersion });
  }

  async relations(rawId: string, requestId: string): Promise<ServiceResponse<RelationEntry[]>> {
    const result = await this.detail(rawId, requestId);
    return { ...result, data: result.data.relations };
  }

  async externalLinks(rawId: string, requestId: string): Promise<ServiceResponse<ExternalLink[]>> {
    const result = await this.detail(rawId, requestId);
    return { ...result, data: result.data.externalLinks };
  }

  async streaming(rawId: string, requestId: string): Promise<ServiceResponse<StreamingEntry[]>> {
    const result = await this.detail(rawId, requestId);
    return { ...result, data: result.data.streaming };
  }

  private async charactersAndStaff(
    rawId: string,
    requestId: string,
  ): Promise<ServiceResponse<AnimeCharactersAndStaff>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:anime:${malId}:characters-staff`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      CHARACTERS_STAFF_PARSER_VERSION,
      () => this.catalog.get<AnimeCharactersAndStaff>(cacheKey),
      async () => {
        const source = await this.source.getHtml(
          charactersUrl('anime', malId),
          CHARACTERS_PAGE_MARKERS.anime,
          CHARACTER_PAGE_BUDGET,
        );
        if (source.kind !== 'success') throw sourceError(source);
        const value = { characters: parseCharacters(source.value, 'anime'), staff: parseStaff(source.value) };
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, CHARACTERS_STAFF_PARSER_VERSION);
        return value;
      },
      requestId,
      refreshLeaseSecondsFor(CHARACTER_PAGE_BUDGET),
    );
  }

  async characters(rawId: string, requestId: string): Promise<ServiceResponse<CharacterRole[]>> {
    const result = await this.charactersAndStaff(rawId, requestId);
    return { ...result, data: result.data.characters };
  }

  async staff(rawId: string, requestId: string): Promise<ServiceResponse<StaffMember[]>> {
    const result = await this.charactersAndStaff(rawId, requestId);
    return { ...result, data: result.data.staff };
  }

  // `whenMissing` decides what a 404 from MAL means for this resource. Absent, it is the caller's 404;
  // a route whose page MAL leaves out for titles that do exist passes one that answers for them, and
  // what it returns is cached like a parsed page, so the 404 is not fetched again on every request.
  private async perAnimeResource<T>(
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
    const cacheKey = `catalog:anime:${malId}:${resource}`;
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
    return this.perAnimeResource(
      rawId,
      'statistics',
      statisticsUrl('anime', malId),
      ['Summary Stats'],
      STATISTICS_PARSER_VERSION,
      (html) => parseStatistics(html),
      requestId,
    );
  }

  pictures(rawId: string, requestId: string): Promise<ServiceResponse<Picture[]>> {
    const malId = this.validateMalId(rawId);
    return this.perAnimeResource(
      rawId,
      'pictures',
      picturesUrl('anime', malId),
      PICTURES_PAGE_MARKERS.entry,
      PICTURES_PARSER_VERSION,
      parsePictures,
      requestId,
    );
  }

  async news(rawId: string, page: number, requestId: string): Promise<ServiceResponse<ListPage<NewsItem>>> {
    const malId = this.validateMalId(rawId);
    const result = await this.perAnimeResource(
      rawId,
      `news:page:${page}`,
      newsUrl('anime', malId, page),
      NEWS_PAGE_MARKERS,
      NEWS_PARSER_VERSION,
      (html) => listPage(html, 'news', page, parseNews(html)),
      requestId,
    );
    return mapData(result, (page) => ({ ...page, items: page.items.map(storedNewsItem) }));
  }

  async forum(rawId: string, requestId: string): Promise<ServiceResponse<ForumThread[]>> {
    const malId = this.validateMalId(rawId);
    const result = await this.perAnimeResource(
      rawId,
      'forum',
      forumUrl('anime', malId),
      FORUM_PAGE_MARKERS,
      FORUM_PARSER_VERSION,
      parseForum,
      requestId,
    );
    return mapData(result, (threads) => threads.map(storedThread));
  }

  async episodes(rawId: string, page: number, requestId: string): Promise<SourcePage<Episode>> {
    const malId = this.validateMalId(rawId);
    // Past page 1, MAL answers an offset beyond the last episode with the same page and no rows: an
    // empty page there is the end of the list. On page 1 it is only empty with MAL's "no episode
    // information" notice, which the parser checks — the marker is the heading every shape carries.
    const pastFirst = page > 1;
    const result = await this.perAnimeResource<StoredPage<Episode>>(
      rawId,
      `episodes:page:${page}`,
      episodesUrl(malId, page),
      EPISODES_PAGE_MARKERS,
      EPISODES_PARSER_VERSION,
      (html) => ({ items: parseEpisodes(html, pastFirst), lastPage: lastEpisodesPage(html) }),
      requestId,
      () => this.emptyIfTitleExists(malId),
    );
    const list = sourcePage(result);
    return { ...list, data: list.data.map(storedEpisode) };
  }

  /**
   * An empty list for a page MAL answers 404 where the title may still exist, or MAL's own error.
   *
   * MAL answers 404 for the episode page of a title with a single episode — a movie, an OVA, a
   * special — and the same 404 for an id with no title at all: the two pages are identical, down to
   * the visible text (measured 2026-11-16, ids 28851 and 99999999). Only the title's own page tells
   * them apart (200 against 404), so that is what is asked, unparsed: existence is the whole question.
   *
   * Before, the 404 reached the caller as NOT_FOUND and was not cached, so every request for a
   * movie's episodes fetched MAL again — ~500 an hour from browsers on 2026-11-16, 0.8–1.7 s each.
   * An empty list is what a list route answers when there is nothing to list, and it is cached.
   *
   * Past the last row of the user updates MAL answers 404 as well (measured 2026-12-22).
   */
  private async emptyIfTitleExists(malId: number): Promise<never[]> {
    if (await this.anime.get(malId)) return [];
    const title = await this.source.getHtml(animeDetailUrl(malId), DETAIL_PAGE_MARKERS);
    if (title.kind !== 'success') throw sourceError(title);
    return [];
  }

  recommendations(rawId: string, requestId: string): Promise<ServiceResponse<TitleRecommendation[]>> {
    const malId = this.validateMalId(rawId);
    return this.perAnimeResource(
      rawId,
      'recommendations',
      titleRecommendationsUrl('anime', malId),
      RECOMMENDATIONS_PAGE_MARKERS,
      TITLE_RECOMMENDATIONS_PARSER_VERSION,
      (html) => parseTitleRecommendations(html, 'anime'),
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
    const cacheKey = `catalog:anime:${malId}:reviews:page:${page}${filter.key}`;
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
        const source = await this.source.getHtml(titleReviewsUrl('anime', malId, page, filter.params), [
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
    return this.perAnimeResource(
      rawId,
      'moreinfo',
      moreInfoUrl('anime', malId),
      ['id="content"'],
      MORE_INFO_PARSER_VERSION,
      parseMoreInfo,
      requestId,
    );
  }

  async videos(rawId: string, requestId: string): Promise<ServiceResponse<TitleVideos>> {
    const malId = this.validateMalId(rawId);
    const result = await this.perAnimeResource(
      rawId,
      'videos',
      videosUrl(malId),
      ['id="content"'],
      VIDEOS_PARSER_VERSION,
      parseTitleVideos,
      requestId,
    );
    return mapData(result, storedVideos);
  }

  videosEpisodes(
    rawId: string,
    page: number,
    requestId: string,
  ): Promise<ServiceResponse<ListPage<EpisodeVideoEntry>>> {
    const malId = this.validateMalId(rawId);
    return this.perAnimeResource(
      rawId,
      `videos:episodes:page:${page}`,
      videosUrl(malId, page),
      ['id="content"'],
      VIDEOS_PARSER_VERSION,
      (html) => listPage(html, 'episodeVideos', page, parseTitleVideos(html).episodes),
      requestId,
    );
  }

  async episodeDetail(rawId: string, rawEpisode: string, requestId: string): Promise<ServiceResponse<EpisodeDetail>> {
    const malId = this.validateMalId(rawId);
    const episode = Number.parseInt(rawEpisode, 10);
    if (!Number.isInteger(episode) || episode <= 0 || String(episode) !== rawEpisode)
      throw new ServiceError('INVALID_EPISODE', 400, 'Episode number is invalid.');
    const result = await this.perAnimeResource(
      rawId,
      `episode:${episode}`,
      episodeDetailUrl(malId, episode),
      ['Synopsis'],
      EPISODE_DETAIL_PARSER_VERSION,
      (html) => {
        if (isMissingEpisode(html)) throw new ServiceError('NOT_FOUND', 404, 'This anime has no such episode.');
        return parseEpisodeDetail(html, malId, episode);
      },
      requestId,
    );
    return { ...result, data: withTypeFlags(result.data) };
  }

  userUpdates(rawId: string, page: number, requestId: string): Promise<ServiceResponse<ListPage<TitleUserUpdate>>> {
    const malId = this.validateMalId(rawId);
    return this.perAnimeResource(
      rawId,
      `userupdates:page:${page}`,
      titleUserUpdatesUrl('anime', malId, page),
      ['Summary Stats'],
      TITLE_USERUPDATES_PARSER_VERSION,
      (html) => listPage(html, 'userUpdates', page, parseAnimeUserUpdates(html)),
      requestId,
      page > 1 ? async () => ({ items: await this.emptyIfTitleExists(malId), hasNextPage: false }) : undefined,
    );
  }

  async themes(rawId: string, requestId: string): Promise<ServiceResponse<AnimeThemeSongs>> {
    const result = await this.full(rawId, requestId);
    return { ...result, data: result.data.themeSongs };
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
        const source = await this.source.getHtml(genreTaxonomyUrl('anime'), ['category-type', 'name="genre[]"']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseGenreTaxonomy(source.value, 'anime');
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(GENRES_CACHE_KEY, value, fetchedAt, GENRE_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return filter ? { ...result, data: result.data.filter((entry) => entry.type === filter) } : result;
  }

  /** `among` says which of a page's titles to keep, for a filter that takes more than the row to decide. */
  async topAnime(
    slice: SliceRequest,
    query: RankingQuery,
    requestId: string,
    among?: (malIds: number[]) => Promise<Set<number>>,
  ): Promise<SliceResponse<TopAnimeEntry>> {
    const { tab, keep } = parseRanking(query, TOP_ANIME_FILTERS, TOP_ANIME_TYPES);
    if (among) {
      const kept = new Set<number>();
      return readSlice<TopAnimeEntry>(
        { ...slice, pageSize: TOP_PAGE_SIZE },
        async (page) => {
          const part = await this.topAnimePage(page, tab, requestId);
          for (const malId of await among(part.data.map((entry) => entry.malId))) kept.add(malId);
          return part;
        },
        { keep: (entry) => kept.has(entry.malId) && (keep?.(entry) ?? true), maxPages: RANKING_WALK_PAGES },
      );
    }
    return readSlice<TopAnimeEntry>(
      { ...slice, pageSize: TOP_PAGE_SIZE },
      (page) => this.topAnimePage(page, tab, requestId),
      keep ? { keep, maxPages: RANKING_WALK_PAGES } : {},
    );
  }

  private topAnimePage(page: number, tab: string | null, requestId: string): Promise<ServiceResponse<TopAnimeEntry[]>> {
    const cacheKey = `catalog:top:anime:page:${page}${tab ? `:${tab}` : ''}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      TOP_ANIME_PARSER_VERSION,
      async () => withFavorites(await this.catalog.get<TopAnimeEntry[]>(cacheKey), tab),
      async () => {
        const source = await this.source.getHtml(topAnimeUrl(page, tab), ['ranking-list']);
        if (isPastLastPage(source, page)) {
          return storeEmptyPage(this.catalog, cacheKey, TOP_ANIME_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseTopAnime(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, TOP_ANIME_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async seasonNow(continuing: boolean, requestId: string): Promise<ServiceResponse<SeasonEntry[]>> {
    const cacheKey = 'catalog:season:now';
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      SEASON_PARSER_VERSION,
      () => this.catalog.get<SeasonEntry[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(seasonNowUrl(), ['seasonal-anime']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseSeasonNow(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, SEASON_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return filterContinuing(result, continuing);
  }

  async seasonByYear(
    rawYear: string,
    rawSeason: string,
    continuing: boolean,
    requestId: string,
  ): Promise<ServiceResponse<SeasonEntry[]>> {
    const year = Number.parseInt(rawYear, 10);
    const season = rawSeason.toLowerCase();
    if (!Number.isInteger(year) || year < 1917 || year > 2100 || String(year) !== rawYear)
      throw new ServiceError('INVALID_SEASON_YEAR', 400, 'Season year is invalid.');
    if (!VALID_SEASONS.has(season))
      throw new ServiceError('INVALID_SEASON', 400, 'Season must be one of winter, spring, summer, fall.');
    const cacheKey = `catalog:season:${year}:${season}`;
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      SEASON_PARSER_VERSION,
      () => this.catalog.get<SeasonEntry[]>(cacheKey),
      async () => {
        const url = seasonByYearUrl(year, season);
        const source = await this.source.getHtml(url, ['seasonal-anime']);
        // After the kind check: a redirect to a page that is not a season page stays an error.
        if (source.kind !== 'success') throw sourceError(source);
        if (landedOnAnotherPath(source, url)) return storeEmptyPage(this.catalog, cacheKey, SEASON_PARSER_VERSION);
        const value = parseSeasonNow(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, SEASON_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return filterContinuing(result, continuing);
  }

  async seasonUpcoming(requestId: string): Promise<ServiceResponse<SeasonEntry[]>> {
    const cacheKey = 'catalog:season:upcoming';
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      SEASON_PARSER_VERSION,
      () => this.catalog.get<SeasonEntry[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(seasonUpcomingUrl(), ['seasonal-anime']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseSeasonNow(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, SEASON_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async seasonArchive(requestId: string): Promise<ServiceResponse<SeasonArchiveEntry[]>> {
    const cacheKey = 'catalog:season:archive';
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      SEASON_ARCHIVE_PARSER_VERSION,
      () => this.catalog.get<SeasonArchiveEntry[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(seasonArchiveUrl(), ['season/1']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseSeasonArchive(source.value);
        await this.catalog.put(cacheKey, value, new Date().toISOString(), SEASON_ARCHIVE_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async schedule(
    rawFilter: string | undefined,
    requestId: string,
  ): Promise<ServiceResponse<ScheduleByDay | ScheduleEntry[]>> {
    const filter = rawFilter?.toLowerCase();
    if (filter !== undefined && !SCHEDULE_DAYS.includes(filter as ScheduleDay))
      throw new ServiceError('INVALID_FILTER', 400, `Invalid "filter"; allowed: ${SCHEDULE_DAYS.join(', ')}.`);
    const cacheKey = 'catalog:schedule:by-day';
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      SCHEDULE_PARSER_VERSION,
      () => this.catalog.get<ScheduleByDay>(cacheKey),
      async () => {
        const source = await this.source.getHtml(scheduleUrl(), ['seasonal-anime']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = await this.withBroadcasts(parseScheduleByDay(source.value));
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, SCHEDULE_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return filter ? { ...result, data: result.data[filter as ScheduleDay] } : result;
  }

  /**
   * MyAnimeList's schedule gives the day and not the hour, which is on each title's page. It is taken from
   * the pages already stored here, so the week still costs the one page it always did. A failed read fails
   * the refresh, on purpose: the copy that is then served has its hours, and a week of nulls would be kept.
   */
  private async withBroadcasts(week: ReturnType<typeof parseScheduleByDay>): Promise<ScheduleByDay> {
    const malIds = Object.values(week).flatMap((entries) => entries.map((entry) => entry.malId));
    const stored = new Map((await this.anime.broadcasts(malIds)).map((row) => [row.malId, row]));
    const withBroadcast = (entry: AnimeListEntry, day: ScheduleDay): ScheduleEntry => {
      const row = stored.get(entry.malId);
      if (!row) return { ...entry, broadcast: null };
      const utc = isOnDay(row.broadcast, day) ? slotInUtc(row.broadcast) : null;
      return { ...entry, broadcast: { ...row.broadcast, utc, fetchedAt: row.fetchedAt } };
    };
    return Object.fromEntries(
      SCHEDULE_DAYS.map((day) => [day, week[day].map((entry) => withBroadcast(entry, day))]),
    ) as ScheduleByDay;
  }
}
