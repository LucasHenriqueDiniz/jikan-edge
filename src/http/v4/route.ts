import type { AnimeService } from '../../services/anime.service';
import type { CatalogueService } from '../../services/catalogue.service';
import type { CharacterService } from '../../services/character.service';
import type { ClubService } from '../../services/club.service';
import type { MangaService } from '../../services/manga.service';
import type { PersonService } from '../../services/person.service';
import type { ProducerService } from '../../services/producer.service';
import type { RandomService } from '../../services/random.service';
import type { RecommendationService } from '../../services/recommendation.service';
import type { ReviewService } from '../../services/review.service';
import type { SearchService } from '../../services/search.service';
import type { UserService } from '../../services/user.service';
import type { WatchService } from '../../services/watch.service';
import { type App, type AppContext, cacheHeader } from '../app-context';
import type { Freshness } from '../caching';
import { JIKAN_QUERY } from './contract';
import { jikanErrorResponse, NotServed } from './errors';
import { JikanQuery } from './query';

type Factory<T> = (c: AppContext) => T;

/** What the `/v4` routes read from: the services `/v1` has, built per request. */
export interface JikanServices {
  animeService: Factory<AnimeService>;
  mangaService: Factory<MangaService>;
  characterService: Factory<CharacterService>;
  searchService: Factory<SearchService>;
  randomService: Factory<RandomService>;
  catalogueService: Factory<CatalogueService>;
  clubService: Factory<ClubService>;
  personService: Factory<PersonService>;
  producerService: Factory<ProducerService>;
  recommendationService: Factory<RecommendationService>;
  reviewService: Factory<ReviewService>;
  watchService: Factory<WatchService>;
  userService: Factory<UserService>;
}

export interface JikanAnswer {
  body: Record<string, unknown>;
  /** How fresh the data is, for the headers. Absent when the route set them itself. */
  from?: Freshness & { cached: boolean; sourceBlocked?: boolean };
}

/** Registers one route of `JIKAN_QUERY`, with Jikan's errors around it. */
export function jikanRoute(
  app: App,
  path: string,
  answer: (c: AppContext, query: JikanQuery) => Promise<JikanAnswer>,
): void {
  app.get(path, async (c) => {
    try {
      const { body, from } = await answer(c, new JikanQuery(c, JIKAN_QUERY[path]));
      if (from) cacheHeader(c, from);
      return c.json(body);
    } catch (error) {
      return jikanErrorResponse(c, error);
    }
  });
}

/** The numeric id of a path. The route pattern takes digits only, as Jikan's did. */
export function pathId(c: AppContext, name = 'id'): string {
  return String(Number(c.req.param(name)));
}

// MyAnimeList's lists are read 50 at a time, and a page number past this one is never a real request.
const MAX_PLACES = 50_000;

export interface Part {
  page: number;
  limit: number;
}

/** The part of a list a request asks for. The catalogue stored here has it, however deep. */
export function askedPart(query: JikanQuery): Part {
  return { page: query.page(), limit: query.limit() };
}

/** The same, of a list that is read from MyAnimeList. */
export const listPart = (query: JikanQuery): Part => withinReach(askedPart(query));

export function withinReach(part: Part): Part {
  if (part.page * part.limit > MAX_PLACES)
    throw new NotServed(`This list is read up to its place ${MAX_PLACES}, and this page is past it.`);
  return part;
}
