import type { AnimeDetail, AnimeListEntry, SeasonEntry } from '../../../domain/anime';
import type { CharacterDetail } from '../../../domain/character';
import type { RandomKind } from '../../../domain/random';
import { GENRE_KINDS, type GenreTaxonomyEntry } from '../../../domain/genre';
import { ServiceError } from '../../../domain/errors';
import type { MangaDetail } from '../../../domain/manga';
import type { PersonDetail } from '../../../domain/person';
import { SCHEDULE_DAYS, type ScheduleByDay, type ScheduleEntry } from '../../../domain/schedule';
import type { ServiceResponse } from '../../../services/cacheable';
import { isAdult } from '../../../services/catalogue.service';
import type { App, AppContext } from '../../app-context';
import { NO_STORE } from '../../caching';
import { anime } from '../format/anime';
import { character } from '../format/character';
import { manga } from '../format/manga';
import { person } from '../format/people';
import { cut, pagination, simplePagination } from '../pagination';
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
    const type = query.oneOf('filter', ANIME_TYPES);
    const result = await read(query.flag('continuing'));
    const entries = type ? result.data.filter((entry) => entry.type === TYPE_LABEL[type]) : result.data;
    return listed(c, query, { ...result, data: entries }, 'desc');
  }

  /** The titles of a page of anime, by members, that `sfw` and `kids` let through. */
  async function listed(
    c: AppContext,
    query: JikanQuery,
    result: ServiceResponse<AnimeListEntry[]>,
    sort: 'asc' | 'desc',
  ): Promise<JikanAnswer> {
    const part = listPart(query);
    const sfw = query.flag('sfw');
    const kids = query.optionalFlag('kids');
    query.flag('unapproved');
    const store = catalogueService(c);
    let entries = result.data;
    if (sfw || kids !== undefined) {
      const suitable = await store.suitable(
        entries.map((entry) => entry.malId),
        { sfw, kids },
      );
      entries = entries.filter((entry) => suitable.has(entry.malId));
    }
    const list = cut(byMembers(entries, sort), part.page, part.limit);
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

  jikanRoute(app, '/v4/seasons', async (c) => {
    const result = await animeService(c).seasonArchive(c.get('requestId'));
    return { body: { pagination: simplePagination(1, result.data.length, false), data: result.data }, from: result };
  });

  // Jikan's order here is the fewest members first, and it left out what is not a TV series.
  async function schedule(c: AppContext, query: JikanQuery, day: string | undefined): Promise<JikanAnswer> {
    const result = await animeService(c).schedule(day, c.get('requestId'));
    const data = Array.isArray(result.data) ? result.data : everyDay(result.data);
    return listed(c, query, { ...result, data: data.filter((entry) => entry.type === 'TV') }, 'asc');
  }
  jikanRoute(app, '/v4/schedules', (c, query) => schedule(c, query, query.oneOf('filter', SCHEDULE_DAYS)));
  jikanRoute(app, '/v4/schedules/:day{[A-Za-z]+}', (c, query) => schedule(c, query, c.req.param('day')));

  for (const media of ['anime', 'manga'] as const)
    jikanRoute(app, `/v4/genres/${media}`, async (c, query) => {
      const filter = query.oneOf('filter', GENRE_KINDS);
      const service = media === 'anime' ? animeService(c) : mangaService(c);
      const result = await service.genres(filter, c.get('requestId'));
      return { body: { data: result.data.map(genre) }, from: result };
    });

  /** A stored entry drawn until one suits: null is another draw. */
  async function drawn<T>(
    c: AppContext,
    kind: RandomKind,
    suits: (picked: T) => Record<string, unknown> | null,
  ): Promise<JikanAnswer> {
    c.header('X-Cache-Status', 'local');
    c.header('Cache-Control', NO_STORE);
    for (let draw = 0; draw < DRAWS; draw += 1) {
      const data = suits((await randomService(c).pick(kind)).data as T);
      if (data) return { body: { data } };
    }
    throw new ServiceError('NO_LOCAL_ENTRIES', 404, `No stored ${kind} match this request.`);
  }
  // A payload of the first version has its genres as names: another draw, and not half an answer.
  const current = ({ genres }: { genres: unknown[] }) => genres.every((genre) => typeof genre === 'object');
  const ids = (genres: { malId: number }[]) => genres.map((genre) => genre.malId);

  jikanRoute(app, '/v4/random/anime', (c, query) => {
    const sfw = query.flag('sfw');
    query.flag('unapproved');
    return drawn<AnimeDetail>(c, 'anime', (picked) => {
      if (!current(picked) || typeof picked.broadcast !== 'object') return null;
      return sfw && isAdult({ rating: picked.rating, genres: ids(picked.genres) }) ? null : anime(picked);
    });
  });
  jikanRoute(app, '/v4/random/manga', (c, query) => {
    const sfw = query.flag('sfw');
    query.flag('unapproved');
    return drawn<MangaDetail>(c, 'manga', (picked) => {
      if (!current(picked) || !Array.isArray(picked.titleSynonyms)) return null;
      const adult = picked.type === 'Doujinshi' || isAdult({ rating: null, genres: ids(picked.genres) });
      return sfw && adult ? null : manga(picked);
    });
  });
  jikanRoute(app, '/v4/random/characters', (c) => drawn<CharacterDetail>(c, 'characters', character));
  jikanRoute(app, '/v4/random/people', (c) => drawn<PersonDetail>(c, 'people', person));
}

/** A title is on one day of MyAnimeList's page, and once in the list of all of them. */
function everyDay(days: ScheduleByDay): ScheduleEntry[] {
  return [...new Map(SCHEDULE_DAYS.flatMap((day) => days[day] ?? []).map((entry) => [entry.malId, entry])).values()];
}

function byMembers(entries: AnimeListEntry[], sort: 'asc' | 'desc'): AnimeListEntry[] {
  const direction = sort === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => ((a.members ?? -1) - (b.members ?? -1)) * direction);
}

const genre = ({ malId, name, url, count }: GenreTaxonomyEntry) => ({ mal_id: malId, name, url, count });
