const BASE = 'https://myanimelist.net';

// How many rows MyAnimeList puts on one page, per family. Most of these were already encoded in
// the arithmetic below (`show=(page-1)*50`); the two that use `?p=` carried no number at all and
// were measured against the live pages: clubs.php serves 50, and a title's review page serves 20
// (the 50 in docs/routes.md is the *global* reviews feed, a different page).
export const SEARCH_PAGE_SIZE = 50;
export const USER_SEARCH_PAGE_SIZE = 24;
export const TOP_PAGE_SIZE = 50;
export const CLUB_LIST_PAGE_SIZE = 50;
export const CLUB_MEMBERS_PAGE_SIZE = 36;
export const RECOMMENDATIONS_PAGE_SIZE = 100;
export const REVIEWS_PAGE_SIZE = 50;
export const TITLE_REVIEWS_PAGE_SIZE = 20;
export const EPISODES_PAGE_SIZE = 100;
// Measured 2026-12-22 on One Piece, Berserk and the promo index.
export const EPISODE_VIDEOS_PAGE_SIZE = 40;
export const NEWS_PAGE_SIZE = 30;
export const WATCH_PROMOS_PAGE_SIZE = 30;
export const TITLE_USERUPDATES_PAGE_SIZE = 75;

export function profileUrl(username: string): string {
  return `${BASE}/profile/${encodeURIComponent(username)}`;
}

export function userSubPageUrl(username: string, sub: 'friends' | 'clubs' | 'reviews' | 'recommendations'): string {
  return `${BASE}/profile/${encodeURIComponent(username)}/${sub}`;
}

// `status=7` is MAL's "All" tab. Without it the page ships a partial list: the modern layout embeds a single
// entry and loads the rest over XHR, and the classic layout renders fewer rows than the profile declares
// (AMayacrab: 273 of 360). With it, both layouts serve the whole list from the public page.
// `offset` pages the modern layout in blocks of 300; the classic layout ignores it and returns everything.
export function animeListUrl(username: string, offset = 0): string {
  return `${BASE}/animelist/${encodeURIComponent(username)}?status=7${offset > 0 ? `&offset=${offset}` : ''}`;
}

export function mangaListUrl(username: string, offset = 0): string {
  return `${BASE}/mangalist/${encodeURIComponent(username)}?status=7${offset > 0 ? `&offset=${offset}` : ''}`;
}

// MyAnimeList's official API v2, used for the user lists only and only when the Worker has a client
// id (`MAL_CLIENT_ID`). Its profile endpoint serves `@me` alone, so profiles stay on the pages above.
export const OFFICIAL_API_HOST = 'api.myanimelist.net';
const OFFICIAL_API_BASE = `https://${OFFICIAL_API_HOST}/v2`;
/** The largest page the list endpoints serve (`limit` above 1000 is refused). */
export const OFFICIAL_LIST_PAGE_SIZE = 1000;

/**
 * The first page of a user's list on the official API. `fields` asks for `list_status` (status, score,
 * progress, start and finish dates, last update) and the one node field the response shape needs
 * beside the id, title and picture the endpoint always sends: the episode or chapter count, for
 * `total`. `nsfw=true` because the list page shows every entry, and the API leaves NSFW titles out
 * unless asked. Sorted by title so the offsets stay put while the pages are read; the next pages come
 * from the response's own `paging.next`.
 */
export function officialListUrl(username: string, mediaType: 'anime' | 'manga'): string {
  const params = new URLSearchParams({
    fields: `list_status,${mediaType === 'anime' ? 'num_episodes' : 'num_chapters'}`,
    limit: String(OFFICIAL_LIST_PAGE_SIZE),
    nsfw: 'true',
    sort: `${mediaType}_title`,
  });
  return `${OFFICIAL_API_BASE}/users/${encodeURIComponent(username)}/${mediaType}list?${params.toString()}`;
}

export function animeDetailUrl(malId: number): string {
  return `${BASE}/anime/${malId}`;
}

// MAL's ranking tabs are `type=`, and it **ignores an unrecognised value silently** — `?type=bogus`
// serves the unfiltered list with a 200. So the value has to be checked here rather than handed
// through, or `?filter=bogus` would answer 200 with the wrong list.
//
// The two media do not accept the same set, verified by comparing the id sets: anime honours all
// four, while topmanga.php only honours `bypopularity` and `favorite` — `publishing` and `upcoming`
// come back identical to the unfiltered page, because that page has no such tab. Jikan lists all
// four for manga; two of them do nothing there.
export const TOP_ANIME_FILTERS = ['airing', 'upcoming', 'bypopularity', 'favorite'] as const;
export const TOP_MANGA_FILTERS = ['bypopularity', 'favorite'] as const;

/** A type of title in the rankings: its tab, and what the rows of that tab say their type is. */
export interface RankingType {
  tab: string;
  labels: readonly string[];
}

// The tabs by type, under Jikan's names. Each was opened on 2026-12-24 and lists only its own type,
// except `special`, which mixes Special and TV Special. The types without a tab (`music`, `cm`, `pv`,
// `tv_special`) answer the unfiltered ranking, like any name MAL does not know.
export const TOP_ANIME_TYPES: Record<string, RankingType> = {
  tv: { tab: 'tv', labels: ['TV'] },
  movie: { tab: 'movie', labels: ['Movie'] },
  ova: { tab: 'ova', labels: ['OVA'] },
  special: { tab: 'special', labels: ['Special', 'TV Special'] },
  ona: { tab: 'ona', labels: ['ONA'] },
};
export const TOP_MANGA_TYPES: Record<string, RankingType> = {
  manga: { tab: 'manga', labels: ['Manga'] },
  novel: { tab: 'novels', labels: ['Novel'] },
  lightnovel: { tab: 'lightnovels', labels: ['Light Novel'] },
  oneshot: { tab: 'oneshots', labels: ['One-shot'] },
  doujin: { tab: 'doujin', labels: ['Doujinshi'] },
  manhwa: { tab: 'manhwa', labels: ['Manhwa'] },
  manhua: { tab: 'manhua', labels: ['Manhua'] },
};

export function topAnimeUrl(page: number, tab: string | null = null): string {
  const limit = (page - 1) * TOP_PAGE_SIZE;
  const params = new URLSearchParams();
  if (tab) params.set('type', tab);
  if (limit > 0) params.set('limit', String(limit));
  const query = params.toString();
  return query ? `${BASE}/topanime.php?${query}` : `${BASE}/topanime.php`;
}

export function seasonNowUrl(): string {
  return `${BASE}/anime/season`;
}

export function seasonByYearUrl(year: number, season: string): string {
  return `${BASE}/anime/season/${year}/${season}`;
}

export function seasonUpcomingUrl(): string {
  return `${BASE}/anime/season/later`;
}

// The search page's content filter, not the genre browse page (`/anime/genre/1/Action`): MAL serves
// that page's genre sidebar truncated to ~12 entries for requests from Cloudflare's network, while
// this one carries all 78/79 entries with their categories and counts.
export function genreTaxonomyUrl(type: 'anime' | 'manga'): string {
  return `${BASE}/${type}.php?cat=genre`;
}

export function mangaDetailUrl(malId: number): string {
  return `${BASE}/manga/${malId}`;
}

export function topMangaUrl(page: number, tab: string | null = null): string {
  const limit = (page - 1) * TOP_PAGE_SIZE;
  const params = new URLSearchParams();
  if (tab) params.set('type', tab);
  if (limit > 0) params.set('limit', String(limit));
  const query = params.toString();
  return query ? `${BASE}/topmanga.php?${query}` : `${BASE}/topmanga.php`;
}

export function characterDetailUrl(malId: number): string {
  return `${BASE}/character/${malId}`;
}

export function topCharactersUrl(page: number): string {
  const limit = (page - 1) * 50;
  return limit > 0 ? `${BASE}/character.php?limit=${limit}` : `${BASE}/character.php`;
}

export function producerDetailUrl(malId: number): string {
  return `${BASE}/anime/producer/${malId}`;
}

export function clubDetailUrl(malId: number): string {
  return `${BASE}/clubs.php?cid=${malId}`;
}

export function clubListUrl(page: number): string {
  const params = new URLSearchParams();
  if (page > 1) params.set('p', String(page));
  const query = params.toString();
  return query ? `${BASE}/clubs.php?${query}` : `${BASE}/clubs.php`;
}

export function clubMembersUrl(malId: number, page: number): string {
  const show = (page - 1) * 36;
  const params = new URLSearchParams({ id: String(malId), action: 'view', t: 'members' });
  if (show > 0) params.set('show', String(show));
  return `${BASE}/clubs.php?${params.toString()}`;
}

export function personDetailUrl(malId: number): string {
  return `${BASE}/people/${malId}`;
}

export function topPeopleUrl(page: number): string {
  const limit = (page - 1) * 50;
  return limit > 0 ? `${BASE}/people.php?limit=${limit}` : `${BASE}/people.php`;
}

export function watchEpisodesUrl(popular: boolean): string {
  return `${BASE}/watch/episode${popular ? '/popular' : ''}`;
}

export function watchPromosUrl(page = 1): string {
  return `${BASE}/watch/promotion${page > 1 ? `?p=${page}` : ''}`;
}

export function popularPromosUrl(): string {
  return `${BASE}/watch/promotion/popular`;
}

export function recommendationsUrl(type: 'anime' | 'manga', page = 1): string {
  const show = (page - 1) * 100;
  return `${BASE}/recommendations.php?s=recentrecs&t=${type}${show > 0 ? `&show=${show}` : ''}`;
}

export function reviewsUrl(type: 'anime' | 'manga', page = 1, filter: [string, string][] = []): string {
  const params = new URLSearchParams({ t: type });
  for (const [key, value] of filter) params.set(key, value);
  if (page > 1) params.set('p', String(page));
  return `${BASE}/reviews.php?${params.toString()}`;
}

export function magazinesUrl(): string {
  return `${BASE}/manga/magazine`;
}

export function scheduleUrl(): string {
  return `${BASE}/anime/season/schedule`;
}

export function charactersUrl(type: 'anime' | 'manga', malId: number): string {
  // MAL requires a non-empty slug segment here (any text works, only the id is used for
  // routing) — omitting it entirely returns a different, much shorter page without the
  // character/staff tables.
  return `${BASE}/${type}/${malId}/x/characters`;
}

export function statisticsUrl(type: 'anime' | 'manga', malId: number): string {
  return `${BASE}/${type}/${malId}/x/stats`;
}

// The member updates sit at the bottom of the statistics page, which pages them by row (`show=75` is
// page 2). Past the last row MAL answers 404.
export function titleUserUpdatesUrl(type: 'anime' | 'manga', malId: number, page: number): string {
  const show = (page - 1) * TITLE_USERUPDATES_PAGE_SIZE;
  return `${statisticsUrl(type, malId)}${show > 0 ? `?show=${show}` : ''}`;
}

export function picturesUrl(type: 'anime' | 'manga' | 'character' | 'people', malId: number): string {
  return `${BASE}/${type}/${malId}/x/pics`;
}

export function newsUrl(type: 'anime' | 'manga' | 'people', malId: number, page = 1): string {
  return `${BASE}/${type}/${malId}/x/news${page > 1 ? `?p=${page}` : ''}`;
}

export function forumUrl(type: 'anime' | 'manga', malId: number): string {
  return `${BASE}/${type}/${malId}/x/forum`;
}

// With a filter, the query string is the one MAL's own pager emits —
// `?sort=suggested&filter_check=&filter_hide=&preliminary=on&spoiler=off&p=2` — since that is the
// form measured. A page past the last one answers 303 to page 1, which is why the services check
// where the fetch actually landed (`metadata.finalUrl`) before trusting the cards.
export function titleReviewsUrl(
  type: 'anime' | 'manga',
  malId: number,
  page: number,
  filter: [string, string][] = [],
): string {
  const params = new URLSearchParams();
  if (filter.length > 0) {
    params.set('sort', 'suggested');
    params.set('filter_check', '');
    params.set('filter_hide', '');
    for (const [key, value] of filter) params.set(key, value);
  }
  if (page > 1) params.set('p', String(page));
  const query = params.toString();
  return `${BASE}/${type}/${malId}/x/reviews${query ? `?${query}` : ''}`;
}

export function titleRecommendationsUrl(type: 'anime' | 'manga', malId: number): string {
  return `${BASE}/${type}/${malId}/x/userrecs`;
}

export function moreInfoUrl(type: 'anime' | 'manga', malId: number): string {
  return `${BASE}/${type}/${malId}/x/moreinfo`;
}

// Paginated with `?offset=N`, 100 rows a page — measured on One Piece, whose 1,180 episodes run to
// `offset=1100`. An offset past the end answers 200 with the heading and no rows.
export function episodesUrl(malId: number, page = 1): string {
  const offset = (page - 1) * EPISODES_PAGE_SIZE;
  return `${BASE}/anime/${malId}/x/episode${offset > 0 ? `?offset=${offset}` : ''}`;
}

const SEARCH_COLUMNS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

export function searchUrl(
  type: 'anime' | 'manga' | 'character' | 'people',
  query: string,
  page: number,
  extra: [string, string][] = [],
): string {
  const show = (page - 1) * 50;
  const params = new URLSearchParams({ q: query });
  // MAL's own search form posts a hidden `cat` field, and leaving it out is not neutral. With a
  // single genre and nothing else, `anime.php?q=&genre[]=1` answers 301 -> /anime/genre/1/Action, a
  // genre-browse page with different markup and no result rows for this parser to find. That is why
  // `?genres=N` alone returned an empty list on page 1 only: from page 2 on, `show=` is a second
  // parameter, which is enough to suppress the redirect. Sending what the form sends keeps every
  // search on the search page. Character and people search carry the field too (`cat=character`,
  // `cat=person`) but never redirect, so they are left alone rather than churning their caches.
  if (type === 'anime' || type === 'manga') params.set('cat', type);
  if (show > 0) params.set('show', String(show));
  for (const [key, value] of extra) params.append(key, value);
  // Every result column the form offers, on the same request: `a`–`g` are type, the count, score,
  // start date, end date, members, and rating (anime) or chapters (manga) — the form's own option
  // values. Without them the table stops at type, count and score. Not part of `extra` on purpose:
  // it is the same for every search, so it stays out of the cache key.
  if (type === 'anime' || type === 'manga') for (const column of SEARCH_COLUMNS) params.append('c[]', column);
  return `${BASE}/${type}.php?${params.toString()}`;
}

export function producersIndexUrl(): string {
  return `${BASE}/anime/producer`;
}

export function seasonArchiveUrl(): string {
  return `${BASE}/anime/season/archive`;
}

export function videosUrl(malId: number, page = 1): string {
  return `${BASE}/anime/${malId}/x/video${page > 1 ? `?p=${page}` : ''}`;
}

export function episodeDetailUrl(malId: number, episode: number): string {
  return `${BASE}/anime/${malId}/x/episode/${episode}`;
}

export function userSearchUrl(query: string, page: number): string {
  const show = (page - 1) * 24;
  const params = new URLSearchParams({ q: query });
  if (show > 0) params.set('show', String(show));
  return `${BASE}/users.php?${params.toString()}`;
}
