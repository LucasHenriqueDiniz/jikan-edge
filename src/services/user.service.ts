import type { RuntimeConfig } from '../config/env';
import { LIST_PARSER_VERSION, type MediaType, type UserMediaListEntry } from '../domain/list-entry';
import { PARSER_VERSION, type UserProfile, type UserStatistics, usernameKey } from '../domain/user';
import { LIST_PAGE_SIZE, listLayout, parseUserMediaListSnapshot } from '../parsers/user-list.parser';
import { parseUserProfile, parseUserStatistics } from '../parsers/user-profile.parser';
import { FAVORITES_PARSER_VERSION, parseUserFavorites, type Favorites } from '../parsers/user-favorites.parser';
import { parseUserUpdates, type UserUpdates } from '../parsers/user-updates.parser';
import { parseOfficialList } from '../parsers/user-list-api.parser';
import { statisticsFromLists } from '../domain/statistics-from-lists';
import { updatesFromLists } from '../domain/updates-from-lists';
import { animeListUrl, mangaListUrl, OFFICIAL_LIST_PAGE_SIZE, profileUrl, userSubPageUrl } from '../source/mal-urls';
import type { CatalogSource, SourceResult } from '../ports/driven/catalog-source.port';
import type { CatalogStore } from '../ports/driven/catalog-store.port';
import type { UserListPages, UserListSource } from '../ports/driven/user-list-source.port';
import { USER_SOCIAL_PARSER_VERSION, type UserClub, type UserFriend } from '../domain/user-social';
import { parseUserFriends } from '../parsers/user-friends.parser';
import { parseUserClubs } from '../parsers/user-clubs.parser';
import { cleanReview, REVIEW_PARSER_VERSION, type ReviewEntry } from '../domain/review';
import { parseReviews } from '../parsers/reviews.parser';
import {
  RECOMMENDATION_PARSER_VERSION,
  type RecommendationEntry,
  storedRecommendation,
} from '../domain/recommendation';
import { parseRecommendations } from '../parsers/recommendations.parser';
import {
  type CacheDeps,
  mapData,
  ServiceError,
  type ServiceErrorStatus,
  type ServiceResponse,
  sourceError,
  type WaitUntil,
  withCache,
} from './cacheable';
import { ProfilePages } from './profile-pages';

// `-v2`: progress, total and score were null on every entry and titles kept their HTML entities. Bumped on
// its own so the fix refetches only the updates feed, not every cached profile.
const UPDATES_PARSER_VERSION = `${PARSER_VERSION}:updates-v2`;
/**
 * Bounds one user's refresh, nothing wider. The largest list measured so far is 2,354 entries (8 pages), so
 * 20 leaves real headroom — and hitting the cap now raises `LIST_TOO_LARGE` instead of quietly storing a
 * prefix, which means the number is wrong loudly rather than the data being wrong silently.
 */
const MAX_LIST_PAGES = 20;
/** The most entries one refresh stores, whichever source it reads: 6,000. */
export const MAX_LIST_ENTRIES = MAX_LIST_PAGES * LIST_PAGE_SIZE;
/** The official API's pages of 1,000 that cover `MAX_LIST_ENTRIES`. */
const OFFICIAL_LIST_MAX_PAGES = Math.ceil(MAX_LIST_ENTRIES / OFFICIAL_LIST_PAGE_SIZE);
// withCache's default lock lease (30s, RefreshLockRepository's own default) is sized for a single
// upstream fetch. mediaList can make up to MAX_LIST_PAGES sequential fetches, each bounded by
// sourceTimeoutMs — worst case far exceeds 30s. A lease that expires mid-refresh lets a second
// request read the lock as abandoned and start a redundant full scrape of the same list in
// parallel. Sized off the real worst case (pages * per-page timeout) plus headroom for parsing and
// D1 writes between pages, not a guess. With the official API configured, its pages come first and
// the list pages only after it failed, so its pages are added to the worst case.
export function listRefreshLeaseSeconds(sourceTimeoutMs: number, officialPages = 0): number {
  return Math.ceil(((MAX_LIST_PAGES + officialPages) * sourceTimeoutMs) / 1000) + 60;
}

/** Data of the profile, marked when it was read from the lists instead of the profile. */
type ProfileOrLists<T> = ServiceResponse<T> & { derivedFrom?: 'lists' };
export type StatisticsResponse = ProfileOrLists<UserStatistics>;
export type UpdatesResponse = ProfileOrLists<UserUpdates>;

/** What the lists can stand in for, and what to tell a caller when they cannot. */
interface FromLists<T> {
  name: string;
  build: (anime: UserMediaListEntry[], manga: UserMediaListEntry[]) => T;
  privateList: string;
  blocked: (hasOfficialLists: boolean) => string;
}

/**
 * How old a profile counter can be and still check a list against it: two days. Users add and remove
 * entries all the time, so an older counter says little about how long the list is now.
 */
const DECLARED_TOTAL_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

/** What the official API gave for one list: the entries, or a failure of the API itself. */
type OfficialListOutcome =
  | { kind: 'entries'; entries: UserMediaListEntry[] }
  | { kind: 'unavailable'; error: ServiceError };

interface UserFullProfile {
  profile: UserProfile;
  statistics: UserStatistics;
  favorites: Favorites;
  updates: UserUpdates;
}

/**
 * The `403` for statistics nobody can count: the profile page could not be read, whatever the reason,
 * and a list is private.
 */
export const PRIVATE_LIST_STATISTICS =
  "This user's anime or manga list is private, so its statistics cannot be counted from it, and the profile page that shows them could not be read.";

/**
 * The message when the profile page is blocked and the lists did not answer either. Unlike the rest of
 * the profile, statistics have that second source, so it does not say a retry is wasted.
 */
export const statisticsBlocked = (hasOfficialLists: boolean): string =>
  `MyAnimeList has blocked profile pages for this server since 2026-12-07, no copy of these statistics is cached, and ${
    hasOfficialLists
      ? "they could not be counted from the user's anime and manga lists."
      : 'this deployment has no MyAnimeList client id to count them from the lists.'
  }`;

export const PRIVATE_LIST_UPDATES =
  "This user's anime or manga list is private, so its last updates cannot be read from it, and the profile page that shows them could not be read.";

export const updatesBlocked = (hasOfficialLists: boolean): string =>
  `MyAnimeList has blocked profile pages for this server since 2026-12-07, no copy of these updates is cached, and ${
    hasOfficialLists
      ? "they could not be read from the user's anime and manga lists."
      : 'this deployment has no MyAnimeList client id to read them from the lists.'
  }`;

const STATISTICS: FromLists<UserStatistics> = {
  name: 'statistics',
  build: statisticsFromLists,
  privateList: PRIVATE_LIST_STATISTICS,
  blocked: statisticsBlocked,
};
const UPDATES: FromLists<UserUpdates> = {
  name: 'updates',
  build: updatesFromLists,
  privateList: PRIVATE_LIST_UPDATES,
  blocked: updatesBlocked,
};

export class UserService {
  private readonly deps: CacheDeps;
  private readonly profilePages: ProfilePages;
  private readonly users: CatalogStore['users'];
  private readonly favorites: CatalogStore['favorites'];
  private readonly updates: CatalogStore['updates'];
  private readonly catalog: CatalogStore['catalogLists'];
  /**
   * `officialLists` reads the user lists from MyAnimeList's official API, and is only given when the
   * Worker has a client id. Without it every list comes from the list pages, exactly as before.
   */
  constructor(
    store: CatalogStore,
    private readonly source: CatalogSource,
    private readonly config: RuntimeConfig,
    waitUntil?: WaitUntil,
    private readonly officialLists?: UserListSource,
  ) {
    this.deps = { cache: store.cacheEntries, locks: store.refreshLeases, waitUntil };
    this.profilePages = new ProfilePages(this.deps, source);
    this.users = store.users;
    this.favorites = store.favorites;
    this.updates = store.updates;
    this.catalog = store.catalogLists;
  }

  private validateUsername(username: string): string {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(username))
      throw new ServiceError('INVALID_USERNAME', 400, 'Username is invalid.');
    return usernameKey(username);
  }

  /**
   * `withCache` for what is read from the page at `url`, under `/profile/`: while MyAnimeList is known to
   * challenge those pages, it answers what a failed refresh would, without the refresh. `data` names what
   * the page holds, for the error's message.
   */
  private withProfilePage<T>(
    key: string,
    url: string,
    parserVersion: string,
    read: () => Promise<T | null>,
    refresh: () => Promise<T>,
    owner: string,
    data?: string,
  ): Promise<ServiceResponse<T>> {
    const deps = { ...this.deps, knownFailure: () => this.profilePages.knownFailure(url, data) };
    return withCache(deps, key, this.config.profileTtlSeconds, parserVersion, read, refresh, owner);
  }

  async profile(username: string, requestId: string): Promise<ServiceResponse<UserProfile>> {
    const key = this.validateUsername(username);
    const url = profileUrl(username);
    return this.withProfilePage(
      `user:${key}:profile`,
      url,
      PARSER_VERSION,
      () => this.users.getProfile(key),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Profile', 'Anime Stats'], requestId);
        if (source.kind !== 'success') {
          console.warn(
            JSON.stringify({
              type: 'profile_source_rejected',
              kind: source.kind,
              reason: source.reason,
              metadata: source.metadata,
            }),
          );
          throw sourceError(source);
        }
        const fetchedAt = new Date().toISOString();
        const profile = parseUserProfile(source.value, username, fetchedAt);
        const stats = parseUserStatistics(source.value);
        await this.users.saveProfile(profile, stats);
        return profile;
      },
      requestId,
    );
  }

  /**
   * The profile's statistics, or the same counted from the lists when the profile page cannot refresh.
   *
   * Since 2026-12-07 MyAnimeList answers the profile page fetched from Cloudflare with a bot challenge,
   * while the official API still serves the lists. The profile's own numbers win when they are fresh.
   * A profile that throws gives way to the lists; a stale one gives way to lists that refreshed, or that
   * are at least newer than it, so the answer is always the most recent copy there is.
   * `derivedFrom: 'lists'` marks that answer, whose rewatch, day and volume counters are `null`.
   */
  async statistics(username: string, requestId: string): Promise<StatisticsResponse> {
    const key = this.validateUsername(username);
    let profileResult: ServiceResponse<UserProfile>;
    try {
      profileResult = await this.profile(username, requestId);
    } catch (error) {
      return this.listsInstead(STATISTICS, username, key, requestId, error);
    }
    const newer = await this.listsOverStale(STATISTICS, username, key, requestId, profileResult);
    if (newer) return newer;
    const stats = await this.users.getStatistics(key);
    if (!stats) throw new ServiceError('CACHE_WRITE_FAILED', 503, 'Unable to read refreshed statistics.');
    return {
      data: stats,
      cached: profileResult.cached,
      stale: profileResult.stale,
      refreshFailed: profileResult.refreshFailed,
      sourceBlocked: profileResult.sourceBlocked,
      fetchedAt: profileResult.fetchedAt,
      // The statistics are written by the profile refresh, so they share its freshness. Left out, the
      // route had no TTL to announce and answered with no Cache-Control at all.
      ttlSeconds: profileResult.ttlSeconds,
    };
  }

  /** The lists' answer when the profile gave none, or the error that says why there is no answer at all. */
  private async listsInstead<T>(
    what: FromLists<T>,
    username: string,
    key: string,
    requestId: string,
    error: unknown,
  ): Promise<ProfileOrLists<T>> {
    const derived = await this.fromLists(what, username, key, requestId, true);
    if (derived) return derived;
    if (error instanceof ServiceError && error.sourceBlocked)
      throw new ServiceError(error.code, error.status, what.blocked(Boolean(this.officialLists)), {
        sourceBlocked: true,
      });
    throw error;
  }

  /** The lists' answer over a stale copy of the profile's, when it is the more recent of the two. */
  private async listsOverStale<T>(
    what: FromLists<T>,
    username: string,
    key: string,
    requestId: string,
    own: { stale: boolean; fetchedAt: string },
  ): Promise<ProfileOrLists<T> | null> {
    if (!own.stale) return null;
    const derived = await this.fromLists(what, username, key, requestId);
    if (!derived) return null;
    return !derived.refreshFailed || Date.parse(derived.fetchedAt) > Date.parse(own.fetchedAt) ? derived : null;
  }

  /**
   * What both lists say, or `null` to keep what the profile gives. Never without a
   * client id: the list pages are challenged like the profile page, so trying them would only fail
   * twice more. A user the API does not know is a `404`, more exact than the profile's error. With
   * `privateIsFinal` (no profile copy to fall back on), a private list is a `403 PRIVATE_PROFILE`
   * saying so, rather than the profile's error. Any other failure keeps the profile's answer.
   */
  private async fromLists<T>(
    what: FromLists<T>,
    username: string,
    key: string,
    requestId: string,
    privateIsFinal = false,
  ): Promise<ProfileOrLists<T> | null> {
    if (!this.officialLists) return null;
    let anime: ServiceResponse<{ entries: UserMediaListEntry[]; total: number }>;
    let manga: ServiceResponse<{ entries: UserMediaListEntry[]; total: number }>;
    try {
      anime = await this.mediaList(username, 'anime', requestId, 1, MAX_LIST_ENTRIES);
      manga = await this.mediaList(username, 'manga', requestId, 1, MAX_LIST_ENTRIES);
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'NOT_FOUND') throw error;
      if (privateIsFinal && error instanceof ServiceError && error.code === 'PRIVATE_PROFILE')
        throw new ServiceError('PRIVATE_PROFILE', 403, what.privateList);
      console.warn(
        JSON.stringify({
          type: `${what.name}_from_lists_failed`,
          user: key,
          error: error instanceof ServiceError ? error.code : error instanceof Error ? error.message : String(error),
        }),
      );
      return null;
    }
    const fetchedAt = anime.fetchedAt < manga.fetchedAt ? anime.fetchedAt : manga.fetchedAt;
    return {
      data: what.build(anime.data.entries, manga.data.entries),
      cached: anime.cached && manga.cached,
      stale: anime.stale || manga.stale,
      refreshFailed: anime.refreshFailed || manga.refreshFailed,
      sourceBlocked: anime.sourceBlocked || manga.sourceBlocked,
      fetchedAt,
      ttlSeconds: ttlUntilFirstExpiry(fetchedAt, [anime, manga]),
      derivedFrom: 'lists',
    };
  }

  async favoritesFor(username: string, requestId: string): Promise<ServiceResponse<Favorites>> {
    const key = this.validateUsername(username);
    const cacheKey = `user:${key}:favorites`;
    const url = profileUrl(username);
    return this.withProfilePage(
      cacheKey,
      url,
      FAVORITES_PARSER_VERSION,
      () => this.favorites.get(key),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Favorites'], requestId);
        if (source.kind !== 'success') throw sourceError(source, 'favorites');
        const value = parseUserFavorites(source.value);
        const fetchedAt = new Date().toISOString();
        await this.favorites.put(key, value, fetchedAt, FAVORITES_PARSER_VERSION);
        return value;
      },
      requestId,
      'favorites',
    );
  }

  /**
   * The profile's last updates, or the same read from the lists when the profile page cannot refresh. The
   * lists give way and win as they do for `statistics`.
   */
  async userUpdates(username: string, requestId: string): Promise<UpdatesResponse> {
    const key = this.validateUsername(username);
    let result: ServiceResponse<UserUpdates>;
    try {
      result = await this.profileUpdates(username, key, requestId);
    } catch (error) {
      return this.listsInstead(UPDATES, username, key, requestId, error);
    }
    return (await this.listsOverStale(UPDATES, username, key, requestId, result)) ?? result;
  }

  private profileUpdates(username: string, key: string, requestId: string): Promise<ServiceResponse<UserUpdates>> {
    const url = profileUrl(username);
    return this.withProfilePage(
      `user:${key}:updates`,
      url,
      UPDATES_PARSER_VERSION,
      () => this.updates.get(key),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Last Anime Updates'], requestId);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseUserUpdates(source.value);
        const at = new Date().toISOString();
        await this.updates.put(key, value, at, UPDATES_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async about(
    username: string,
    requestId: string,
  ): Promise<ServiceResponse<{ about: string | null; aboutHtml: string | null }>> {
    const result = await this.profile(username, requestId);
    return { ...result, data: { about: result.data.about, aboutHtml: result.data.aboutHtml } };
  }

  async fullProfile(username: string, requestId: string): Promise<ServiceResponse<UserFullProfile>> {
    const profile = await this.profile(username, requestId);
    const statistics = await this.statistics(username, requestId);
    const favorites = await this.favoritesFor(username, requestId);
    const updates = await this.userUpdates(username, requestId);
    return {
      data: { profile: profile.data, statistics: statistics.data, favorites: favorites.data, updates: updates.data },
      cached: profile.cached && statistics.cached && favorites.cached && updates.cached,
      stale: profile.stale || statistics.stale || favorites.stale || updates.stale,
      refreshFailed:
        profile.refreshFailed || statistics.refreshFailed || favorites.refreshFailed || updates.refreshFailed,
      sourceBlocked:
        profile.sourceBlocked || statistics.sourceBlocked || favorites.sourceBlocked || updates.sourceBlocked,
      fetchedAt: profile.fetchedAt,
      ttlSeconds: ttlUntilFirstExpiry(profile.fetchedAt, [profile, statistics, favorites, updates]),
    };
  }

  async friends(username: string, requestId: string): Promise<ServiceResponse<UserFriend[]>> {
    const key = this.validateUsername(username);
    const cacheKey = `user:${key}:friends`;
    const url = userSubPageUrl(username, 'friends');
    return this.withProfilePage(
      cacheKey,
      url,
      USER_SOCIAL_PARSER_VERSION,
      () => this.catalog.get<UserFriend[]>(cacheKey),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Friends'], requestId);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseUserFriends(source.value);
        await this.catalog.put(cacheKey, value, new Date().toISOString(), USER_SOCIAL_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async clubs(username: string, requestId: string): Promise<ServiceResponse<UserClub[]>> {
    const key = this.validateUsername(username);
    const cacheKey = `user:${key}:clubs`;
    const url = userSubPageUrl(username, 'clubs');
    return this.withProfilePage(
      cacheKey,
      url,
      USER_SOCIAL_PARSER_VERSION,
      () => this.catalog.get<UserClub[]>(cacheKey),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Clubs'], requestId);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseUserClubs(source.value);
        await this.catalog.put(cacheKey, value, new Date().toISOString(), USER_SOCIAL_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async reviews(username: string, requestId: string): Promise<ServiceResponse<ReviewEntry[]>> {
    const key = this.validateUsername(username);
    const cacheKey = `user:${key}:reviews`;
    const url = userSubPageUrl(username, 'reviews');
    const result = await this.withProfilePage(
      cacheKey,
      url,
      REVIEW_PARSER_VERSION,
      () => this.catalog.get<ReviewEntry[]>(cacheKey),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Reviews'], requestId);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseReviews(source.value, true);
        await this.catalog.put(cacheKey, value, new Date().toISOString(), REVIEW_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return mapData(result, (entries) => entries.map(cleanReview));
  }

  async recommendations(username: string, requestId: string): Promise<ServiceResponse<RecommendationEntry[]>> {
    const key = this.validateUsername(username);
    const cacheKey = `user:${key}:recommendations`;
    const url = userSubPageUrl(username, 'recommendations');
    const result = await this.withProfilePage(
      cacheKey,
      url,
      RECOMMENDATION_PARSER_VERSION,
      () => this.catalog.get<RecommendationEntry[]>(cacheKey),
      async () => {
        const source = await this.profilePages.getHtml(url, ['Recommendations'], requestId);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseRecommendations(source.value, true);
        await this.catalog.put(cacheKey, value, new Date().toISOString(), RECOMMENDATION_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return mapData(result, (entries) => entries.map(storedRecommendation));
  }

  async mediaList(
    username: string,
    mediaType: MediaType,
    requestId: string,
    page: number,
    limit: number,
  ): Promise<ServiceResponse<{ entries: UserMediaListEntry[]; total: number }>> {
    const key = this.validateUsername(username);
    const cacheKey = `user:${key}:${mediaType}-list`;
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.listTtlSeconds,
      LIST_PARSER_VERSION,
      async () => this.users.listEntries(key, mediaType, page, limit),
      async () => {
        const fetchedAt = new Date().toISOString();
        const official = await this.officialList(username, key, mediaType, fetchedAt);
        let entries: UserMediaListEntry[];
        if (official?.kind === 'entries') entries = official.entries;
        else {
          try {
            entries = await this.scrapedList(username, key, mediaType, fetchedAt);
          } catch (error) {
            // The API is the source that should have answered; the list pages are challenged from
            // Cloudflare and fail every time. Their 502 would point at the wrong thing.
            if (official?.kind === 'unavailable' && error instanceof ServiceError && error.status >= 429)
              throw official.error;
            throw error;
          }
        }
        await this.users.replaceList(key, mediaType, entries);
        return this.users.listEntries(key, mediaType, page, limit);
      },
      requestId,
      listRefreshLeaseSeconds(this.config.sourceTimeoutMs, this.officialLists ? OFFICIAL_LIST_MAX_PAGES : 0),
    );
    // A stored entry keeps the time of its last change (`replaceList`). The whole list was read at once, and
    // that is the time every entry answers with.
    const entries = result.data.entries.map((entry) => ({ ...entry, fetchedAt: result.fetchedAt }));
    return { ...result, data: { ...result.data, entries } };
  }

  /**
   * The list from MyAnimeList's official API; `unavailable` when the API itself failed, with the error to
   * answer if the list pages fail too; `null` to read the list pages for any other reason — always `null`
   * without a client id. Since 2026-12-07 MyAnimeList answers the list pages fetched from Cloudflare with
   * a bot challenge, while the API still answers (`docs/routes.md`). The API's own answers that the user
   * does not exist (`404`) or keeps the list private (`403`) are final and thrown as such; anything else
   * that goes wrong falls back to the list pages, which is how the route behaved before the API.
   *
   * An API failure is logged at error level as `official_api_unavailable`: with the list pages
   * challenged, it is the one failure that leaves every uncached list without a source.
   */
  private async officialList(
    username: string,
    key: string,
    mediaType: MediaType,
    fetchedAt: string,
  ): Promise<OfficialListOutcome | null> {
    if (!this.officialLists) return null;
    const fallBack = (reason: string, detail: Record<string, unknown> = {}): null => {
      console.warn(JSON.stringify({ type: 'official_list_fallback', user: key, mediaType, reason, ...detail }));
      return null;
    };
    const unavailable = (reason: string, error: ServiceError, detail: Record<string, unknown> = {}) => {
      fallBack(reason, detail);
      console.error(
        JSON.stringify({ type: 'official_api_unavailable', user: key, mediaType, reason, code: error.code, ...detail }),
      );
      return { kind: 'unavailable', error } as const;
    };
    const apiError = (code: string, status: ServiceErrorStatus) =>
      new ServiceError(code, status, "MyAnimeList's API did not answer, and its list pages are blocked.");
    let result: SourceResult<UserListPages>;
    try {
      result = await this.officialLists.getUserList(username, mediaType, MAX_LIST_ENTRIES);
    } catch (error) {
      return unavailable('source_threw', apiError('UPSTREAM_UNAVAILABLE', 503), {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    if (result.kind === 'not_found' || result.kind === 'private') throw sourceError(result);
    if (result.kind !== 'success') {
      const mapped = sourceError(result);
      return unavailable(result.kind, apiError(mapped.code, mapped.status), {
        sourceReason: result.reason ?? null,
        status: result.metadata.status,
      });
    }
    // More entries than one refresh stores. The list pages would end the same way, so it ends here.
    if (result.value.truncated)
      throw new ServiceError(
        'LIST_TOO_LARGE',
        501,
        `List exceeds the ${MAX_LIST_ENTRIES} entries this API reads in one refresh.`,
      );
    const parsed = parseOfficialList(result.value.items, username, mediaType, fetchedAt);
    // The API answered with items this parser does not recognise: it changed, which is the API failing too.
    if (parsed.kind !== 'complete') return unavailable(parsed.reason, apiError('UPSTREAM_SUSPICIOUS', 502));
    // Offsets can shift under a list edited while its pages are read; one entry seen twice is kept once.
    const entries = [...new Map(parsed.items.map((entry) => [entry.malId, entry])).values()];
    // An empty answer is a real empty list for a user nothing is stored for. Over a stored list it is
    // not proof enough to wipe it: a list that went private and came back as empty data would look the
    // same, and the stored copy is what the stale fallback serves.
    if (entries.length === 0 && (await this.users.listEntries(key, mediaType, 1, 1)).total > 0)
      return fallBack('empty_over_stored_list');
    // The same cross-check the list pages get, against a profile counter recent enough to mean something
    // (`declaredTotalShortfall`).
    const shortfall = await this.declaredTotalShortfall(key, mediaType, entries.length);
    if (shortfall) return fallBack('below_declared_total', shortfall);
    console.log(
      JSON.stringify({
        type: 'official_list_refreshed',
        user: key,
        mediaType,
        entries: entries.length,
        pages: result.value.pages,
      }),
    );
    return { kind: 'entries', entries };
  }

  /** The list read from MyAnimeList's list pages, the only source before the official API. */
  private async scrapedList(
    username: string,
    key: string,
    mediaType: MediaType,
    fetchedAt: string,
  ): Promise<UserMediaListEntry[]> {
    const marker = mediaType === 'anime' ? 'Anime List' : 'Manga List';
    const collected: UserMediaListEntry[] = [];
    // The classic layout returns the whole list in one document and ignores `offset`; only the modern one
    // pages. The cap bounds a single user's refresh — it is not a crawl of MAL.
    let exhausted = false;
    for (let pageIndex = 0; pageIndex < MAX_LIST_PAGES && !exhausted; pageIndex += 1) {
      const offset = pageIndex * LIST_PAGE_SIZE;
      const source = await this.source.getHtml(
        mediaType === 'anime' ? animeListUrl(username, offset) : mangaListUrl(username, offset),
        [marker],
      );
      if (source.kind !== 'success') throw sourceError(source);
      const snapshot = parseUserMediaListSnapshot(source.value, username, mediaType, fetchedAt);
      // A later page that comes back empty is simply the end of the list, not a rejected snapshot.
      if (snapshot.kind === 'partial' && snapshot.items.length === 0 && pageIndex > 0) {
        exhausted = true;
        break;
      }
      if (snapshot.kind !== 'complete')
        throw new ServiceError(
          'UPSTREAM_SUSPICIOUS',
          502,
          `List snapshot rejected: ${snapshot.kind === 'empty' ? snapshot.kind : snapshot.reason}.`,
        );
      collected.push(...snapshot.items);
      if (listLayout(source.value) === 'classic' || snapshot.items.length < LIST_PAGE_SIZE) exhausted = true;
    }
    // Leaving the loop with the last page still full means there are more entries than the cap allows.
    // Storing what we have would be the same silent truncation this guard exists to prevent.
    if (!exhausted)
      throw new ServiceError(
        'LIST_TOO_LARGE',
        501,
        `List exceeds the ${MAX_LIST_ENTRIES} entries this API reads in one refresh.`,
      );
    const deduped = [...new Map(collected.map((entry) => [entry.malId, entry])).values()];
    const shortfall = await this.declaredTotalShortfall(key, mediaType, deduped.length);
    if (shortfall)
      throw new ServiceError(
        'UPSTREAM_SUSPICIOUS',
        502,
        `List snapshot rejected: extracted ${shortfall.extracted} of ${shortfall.declared} declared entries.`,
      );
    return deduped;
  }

  /**
   * How far a list falls short of the profile's own counter, or `null` when it does not.
   *
   * MAL's list page never states how many entries the list has, so the only cross-check available is the
   * profile's own counter, already stored by a previous profile refresh. Missing entries are what the
   * truncation bug looked like (273 served against 360 declared); a surplus is not — a stale counter
   * simply predates entries the user has since added. No stored profile, no check.
   *
   * Nor with a counter older than `DECLARED_TOTAL_MAX_AGE_MS`. The profile page has been challenged since
   * 2026-12-07, so its counter froze that day; a user who removed entries since then would have every
   * newer list refused as short, and keep serving the old list and the old statistics for good.
   */
  private async declaredTotalShortfall(
    key: string,
    mediaType: MediaType,
    extracted: number,
  ): Promise<{ extracted: number; declared: number } | null> {
    const profile = await this.users.getProfile(key);
    const age = profile ? Date.now() - Date.parse(profile.fetchedAt) : Number.NaN;
    if (!(age <= DECLARED_TOTAL_MAX_AGE_MS)) return null;
    const declared = (await this.users.getStatistics(key))?.[mediaType].totalEntries ?? null;
    return declared !== null && declared > 0 && extracted < declared ? { extracted, declared } : null;
  }
}

/**
 * The TTL that makes `fetchedAt + ttl` the moment the first of `parts` goes stale.
 *
 * `/full` reports the profile's `fetchedAt` but is only as fresh as its oldest part — favorites and
 * updates are cached separately and can be hours older. Without a TTL it announced no Cache-Control
 * at all; with the profile's own TTL it would let a cache keep a part past its expiry. `undefined`
 * when any part has no TTL or no readable timestamp, which keeps the old, uncacheable answer.
 */
export function ttlUntilFirstExpiry(fetchedAt: string, parts: { fetchedAt: string; ttlSeconds?: number }[]) {
  const base = Date.parse(fetchedAt);
  const expiries = parts.map((part) =>
    part.ttlSeconds === undefined ? Number.NaN : Date.parse(part.fetchedAt) + part.ttlSeconds * 1000,
  );
  if (Number.isNaN(base) || expiries.some(Number.isNaN)) return undefined;
  return Math.max(0, Math.floor((Math.min(...expiries) - base) / 1000));
}
