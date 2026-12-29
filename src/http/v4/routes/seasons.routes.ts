import type { AnimeDetail, SeasonEntry } from '../../../domain/anime';
import { GENRE_KINDS, type GenreTaxonomyEntry } from '../../../domain/genre';
import { ServiceError } from '../../../domain/errors';
import type { ServiceResponse } from '../../../services/cacheable';
import { isAdult } from '../../../services/catalogue.service';
import type { App, AppContext } from '../../app-context';
import { NO_STORE } from '../../caching';
import { anime } from '../format/anime';
import { cut, pagination } from '../pagination';
import type { JikanQuery } from '../query';
import { type JikanAnswer, type JikanServices, jikanRoute, listPart } from '../route';
import { ANIME_TYPES, animeRows, TYPE_LABEL } from '../titles';

/** How many stored titles a random pick may draw before giving up on one that `sfw` allows. */
const DRAWS = 5;

export function registerJikanSeasons(app: App, services: JikanServices): void {
  const { animeService, mangaService, randomService, catalogueService } = services;

  /**
   * A season as Jikan had it: every type together, the most members first, in pages. MyAnimeList's page groups
   * them by type, and prints the members of each.
   */
  async function season(
    c: AppContext,
    query: JikanQuery,
    read: (continuing: boolean) => Promise<ServiceResponse<SeasonEntry[]>>,
  ): Promise<JikanAnswer> {
    const part = listPart(query);
    const type = query.oneOf('filter', ANIME_TYPES);
    const sfw = query.flag('sfw');
    const kids = query.optionalFlag('kids');
    query.flag('unapproved');
    const result = await read(query.flag('continuing'));
    const store = catalogueService(c);
    let entries = type ? result.data.filter((entry) => entry.type === TYPE_LABEL[type]) : result.data;
    if (sfw || kids !== undefined) {
      const suitable = await store.suitable(
        entries.map((entry) => entry.malId),
        { sfw, kids },
      );
      entries = entries.filter((entry) => suitable.has(entry.malId));
    }
    const list = cut(byMembers(entries), part.page, part.limit);
    const data = await animeRows(store, list.data);
    return { body: { pagination: pagination(part.page, part.limit, list), data }, from: result };
  }

  jikanRoute(app, '/v4/seasons/now', (c, query) =>
    season(c, query, (continuing) => animeService(c).seasonNow(continuing, c.get('requestId'))),
  );
  jikanRoute(app, '/v4/seasons/upcoming', (c, query) =>
    season(c, query, () => animeService(c).seasonUpcoming(c.get('requestId'))),
  );
  jikanRoute(app, '/v4/seasons/:year{[0-9]+}/:season', (c, query) => {
    const { year, season: name } = c.req.param() as { year: string; season: string };
    return season(c, query, (continuing) => animeService(c).seasonByYear(year, name, continuing, c.get('requestId')));
  });

  for (const media of ['anime', 'manga'] as const)
    jikanRoute(app, `/v4/genres/${media}`, async (c, query) => {
      const filter = query.oneOf('filter', GENRE_KINDS);
      const service = media === 'anime' ? animeService(c) : mangaService(c);
      const result = await service.genres(filter, c.get('requestId'));
      return { body: { data: result.data.map(genre) }, from: result };
    });

  jikanRoute(app, '/v4/random/anime', async (c, query) => {
    const sfw = query.flag('sfw');
    query.flag('unapproved');
    c.header('X-Cache-Status', 'local');
    c.header('Cache-Control', NO_STORE);
    for (let draw = 0; draw < DRAWS; draw += 1) {
      const picked = (await randomService(c).pick('anime')).data as AnimeDetail;
      // A payload of the first version has its genres as names: another draw, and not half an answer.
      if (!picked.genres.every((ref) => typeof ref === 'object') || typeof picked.broadcast !== 'object') continue;
      const genres = picked.genres.map((ref) => ref.malId);
      if (!sfw || !isAdult({ rating: picked.rating, genres })) return { body: { data: anime(picked) } };
    }
    throw new ServiceError('NO_LOCAL_ENTRIES', 404, 'No stored anime matches this request.');
  });
}

function byMembers(entries: SeasonEntry[]): SeasonEntry[] {
  return [...entries].sort((a, b) => (b.members ?? -1) - (a.members ?? -1));
}

const genre = ({ malId, name, url, count }: GenreTaxonomyEntry) => ({ mal_id: malId, name, url, count });
