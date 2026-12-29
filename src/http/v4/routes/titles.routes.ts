import type { SearchEntry } from '../../../domain/search';
import { EPISODES_PAGE_SIZE, TOP_ANIME_TYPES, TOP_MANGA_TYPES } from '../../../source/mal-urls';
import type { SliceResponse } from '../../../services/list-slice';
import type { TitleSearchFilters } from '../../../services/search.service';
import type { App, AppContext } from '../../app-context';
import { NotServed } from '../errors';
import { anime, animeCharacter, animeFull, type AnimeRow, episode } from '../format/anime';
import { manga, mangaFull, type MangaRow } from '../format/manga';
import { cut, pagination, simplePagination } from '../pagination';
import type { JikanQuery } from '../query';
import {
  type JikanAnswer,
  type JikanServices,
  jikanRoute,
  askedPart,
  withinReach,
  listPart,
  type Part,
  pathId,
} from '../route';
import {
  ANIME_TYPES,
  animeRows,
  fromAnimeSearch,
  fromMangaSearch,
  inOrder,
  MANGA_TYPES,
  mangaRows,
  RATINGS,
  SORTED_HERE,
  storedAnime,
  storedManga,
  type TitleSearch,
  titleSearch,
  wholeOrRefuse,
} from '../titles';

const ANIME_FILTERS = ['airing', 'upcoming', 'bypopularity', 'favorite'] as const;
const MANGA_FILTERS = ['publishing', 'upcoming', 'bypopularity', 'favorite'] as const;

export function registerJikanTitles(app: App, services: JikanServices): void {
  const { animeService, mangaService, searchService, catalogueService } = services;

  /** What the catalogue lists have in common: the stored entries by id, with no request to MyAnimeList. */
  async function catalogue(c: AppContext, kind: 'anime' | 'manga', part: Part): Promise<JikanAnswer> {
    const service = catalogueService(c);
    c.header('X-Cache-Status', 'local');
    c.header('Cache-Control', 'public, max-age=300');
    const list =
      kind === 'anime'
        ? await service
            .list('anime', part.page, part.limit)
            .then((found) => ({ ...found, data: found.data.map(storedAnime) }))
        : await service
            .list('manga', part.page, part.limit)
            .then((found) => ({ ...found, data: found.data.map(storedManga) }));
    return {
      body: { pagination: pagination(part.page, part.limit, { ...list, count: list.data.length }), data: list.data },
    };
  }

  const rowsOf = {
    anime: (c: AppContext, entries: SearchEntry[]) => animeRows(catalogueService(c), entries.map(fromAnimeSearch)),
    manga: (c: AppContext, entries: SearchEntry[]) => mangaRows(catalogueService(c), entries.map(fromMangaSearch)),
  };

  async function searched(
    c: AppContext,
    media: 'anime' | 'manga',
    part: Part,
    search: Pick<TitleSearch, 'q' | 'filters' | 'keep'>,
  ): Promise<JikanAnswer> {
    const slice = { ...part, distinct: true };
    const result = await searchService(c)[media](search.q, slice, search.filters, c.get('requestId'), search.keep);
    return answered(part, result, await rowsOf[media](c, result.data));
  }

  /** A search in an order MyAnimeList does not have, which takes the whole of it. */
  async function sortedHere(
    c: AppContext,
    media: 'anime' | 'manga',
    part: Part,
    search: TitleSearch,
  ): Promise<JikanAnswer> {
    const orderBy = search.orderBy as 'title' | 'scored_by' | 'favorites';
    const everyPage = { page: 1, limit: SORTED_HERE };
    const keep = search.keep ?? (() => true);
    const result = await searchService(c)[media](search.q, everyPage, search.filters, c.get('requestId'), keep);
    const rows: Record<string, unknown>[] = await rowsOf[media](c, wholeOrRefuse(result, orderBy));
    const sorted = inOrder(rows, (row) => row[orderBy] as string | number | null, search.sort);
    const list = cut(sorted, part.page, part.limit);
    return { body: { pagination: pagination(part.page, part.limit, list), data: list.data }, from: result };
  }

  async function titles(c: AppContext, media: 'anime' | 'manga', query: JikanQuery): Promise<JikanAnswer> {
    const asked = askedPart(query);
    const search = titleSearch(media, query);
    const { orderBy, sort } = search;
    if (!search.narrowed) {
      if (orderBy === undefined || (orderBy === 'mal_id' && sort === 'asc')) return catalogue(c, media, asked);
      if (orderBy === 'favorites' && sort === 'desc')
        return ranking[media](c, withinReach(asked), { filter: 'favorite' });
      if (search.sortHere)
        throw new NotServed(
          `MyAnimeList does not list every ${media} by "${orderBy}" ${sort}. Add "q" or a filter, or use another order.`,
        );
    }
    const part = withinReach(asked);
    return search.sortHere ? sortedHere(c, media, part, search) : searched(c, media, part, search);
  }

  const ranking = {
    async anime(
      c: AppContext,
      part: Part,
      query: { filter?: string; type?: string },
      sfw = false,
    ): Promise<JikanAnswer> {
      const store = catalogueService(c);
      const among = sfw ? (ids: number[]) => store.suitable(ids, { sfw }) : undefined;
      const result = await animeService(c).topAnime(part, query, c.get('requestId'), among);
      const { filter, type } = query;
      const rows: AnimeRow[] = result.data.map((entry) => ({
        malId: entry.malId,
        title: entry.title,
        imageUrl: entry.imageUrl,
        type: entry.type,
        episodes: entry.episodes,
        score: entry.score,
        members: entry.members,
        favorites: entry.favorites,
        startDate: entry.aired.from,
        endDate: entry.aired.to,
        ...positionIn(entry.rank, filter, type),
      }));
      return answered(part, result, await animeRows(store, rows));
    },
    async manga(c: AppContext, part: Part, query: { filter?: string; type?: string }): Promise<JikanAnswer> {
      const result = await mangaService(c).topManga(part, query, c.get('requestId'));
      const { filter, type } = query;
      const rows: MangaRow[] = result.data.map((entry) => ({
        malId: entry.malId,
        title: entry.title,
        imageUrl: entry.imageUrl,
        type: entry.type,
        volumes: entry.volumes,
        score: entry.score,
        members: entry.members,
        favorites: entry.favorites,
        startDate: entry.published.from,
        endDate: entry.published.to,
        ...positionIn(entry.rank, filter, type),
      }));
      return answered(part, result, await mangaRows(catalogueService(c), rows));
    },
  };

  jikanRoute(app, '/v4/anime', (c, query) => titles(c, 'anime', query));
  jikanRoute(app, '/v4/manga', (c, query) => titles(c, 'manga', query));

  jikanRoute(app, '/v4/top/anime', async (c, query) => {
    const part = listPart(query);
    // Jikan answered a type given as `filter` for years, and its callers still send `filter=tv`.
    const asked = query.oneOf('filter', [...ANIME_FILTERS, ...ANIME_TYPES]);
    const isType = asked !== undefined && !(ANIME_FILTERS as readonly string[]).includes(asked);
    const filter = isType ? undefined : asked;
    const type = query.oneOf('type', ANIME_TYPES) ?? (isType ? asked : undefined);
    const rating = query.oneOf('rating', RATINGS);
    const sfw = query.flag('sfw');
    if (rating === undefined && (type === undefined || hasRanking(type)))
      return ranking.anime(c, part, { filter, type }, sfw);
    return searched(c, 'anime', part, { filters: { ...rankedSearch(filter, sfw), type, rating } });
  });

  jikanRoute(app, '/v4/top/manga', async (c, query) => {
    const part = listPart(query);
    const filter = query.oneOf('filter', MANGA_FILTERS);
    const type = query.oneOf('type', MANGA_TYPES);
    const sfw = query.flag('sfw');
    // MyAnimeList's ranking of manga has no tab for these two, and its search has the status.
    const hasTab = filter !== 'publishing' && filter !== 'upcoming';
    if (hasTab && !sfw && (type === undefined || Object.hasOwn(TOP_MANGA_TYPES, type)))
      return ranking.manga(c, part, { filter, type });
    const keep = sfw ? (entry: SearchEntry) => entry.type !== 'Doujinshi' : undefined;
    return searched(c, 'manga', part, { filters: { ...rankedSearch(filter, sfw), type }, keep });
  });

  jikanRoute(app, '/v4/anime/:id{[0-9]+}', async (c) => {
    const result = await animeService(c).detail(pathId(c), c.get('requestId'));
    return { body: { data: anime(result.data) }, from: result };
  });

  jikanRoute(app, '/v4/anime/:id{[0-9]+}/full', async (c) => {
    const result = await animeService(c).full(pathId(c), c.get('requestId'));
    return { body: { data: animeFull(result.data) }, from: result };
  });

  jikanRoute(app, '/v4/anime/:id{[0-9]+}/characters', async (c) => {
    const result = await animeService(c).characters(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(animeCharacter) }, from: result };
  });

  jikanRoute(app, '/v4/anime/:id{[0-9]+}/episodes', async (c, query) => {
    const page = query.page();
    const result = await animeService(c).episodes(pathId(c), page, c.get('requestId'));
    const hasNextPage = result.data.length >= EPISODES_PAGE_SIZE;
    return {
      body: {
        pagination: simplePagination(page, result.data.length, hasNextPage, result.lastPage),
        data: result.data.map(episode),
      },
      from: result,
    };
  });

  jikanRoute(app, '/v4/manga/:id{[0-9]+}', async (c) => {
    const result = await mangaService(c).detail(pathId(c), c.get('requestId'));
    return { body: { data: manga(result.data) }, from: result };
  });

  jikanRoute(app, '/v4/manga/:id{[0-9]+}/full', async (c) => {
    const result = await mangaService(c).full(pathId(c), c.get('requestId'));
    return { body: { data: mangaFull(result.data) }, from: result };
  });
}

/** The ranking of a filter as a search, for what MyAnimeList's ranking has no tab for. */
function rankedSearch(filter: string | undefined, sfw: boolean): TitleSearchFilters {
  if (filter === 'favorite')
    throw new NotServed('MyAnimeList\'s favorites ranking takes no other filter than one "type", and no "rating".');
  const byMembers = filter === 'bypopularity' || filter === 'upcoming';
  const status = filter === 'bypopularity' ? undefined : filter;
  return {
    status,
    genresExclude: sfw ? '12,49' : undefined,
    orderBy: byMembers ? 'members' : 'score',
    sort: 'desc',
  };
}

// MyAnimeList's tab of specials has the TV specials too, which are another type.
const hasRanking = (type: string) => type !== 'special' && Object.hasOwn(TOP_ANIME_TYPES, type);

/** What the position on a ranking is of: the title's rank only on the whole list, and its popularity on that tab. */
function positionIn(position: number | null, filter?: string, type?: string): { rank?: number; popularity?: number } {
  if (position === null || type !== undefined) return {};
  if (filter === undefined) return { rank: position };
  return filter === 'bypopularity' ? { popularity: position } : {};
}

function answered(part: Part, result: SliceResponse<unknown>, data: unknown[]): JikanAnswer {
  return {
    body: { pagination: pagination(part.page, part.limit, { ...result, count: data.length }), data },
    from: result,
  };
}
