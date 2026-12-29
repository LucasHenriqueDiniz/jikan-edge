// The query parameters Jikan has on each route, by Hono route pattern: the ones its schema declares, and
// the few its code reads and the schema leaves out (`producer`, `magazine`, `kids`). A name that is not here
// is ignored, as Jikan ignored it. One that is here is honoured, or refused with a 400 that says why.
//
// `unapproved` is read and changes nothing: MyAnimeList's public pages list approved entries only, so there
// is nothing it could bring in.
const LIST = ['page', 'limit'] as const;
const SEARCH = ['q', ...LIST, 'order_by', 'sort', 'letter'] as const;
const TITLES = [
  ...SEARCH,
  'type',
  'status',
  'score',
  'min_score',
  'max_score',
  'sfw',
  'unapproved',
  'genres',
  'genres_exclude',
  'start_date',
  'end_date',
] as const;
const SEASON = [...LIST, 'filter', 'sfw', 'kids', 'unapproved', 'continuing'] as const;

export const JIKAN_QUERY: Record<string, readonly string[]> = {
  '/v4/anime': [...TITLES, 'rating', 'producer', 'producers'],
  '/v4/anime/:id{[0-9]+}': [],
  '/v4/anime/:id{[0-9]+}/full': [],
  '/v4/anime/:id{[0-9]+}/characters': [],
  '/v4/anime/:id{[0-9]+}/episodes': ['page'],
  '/v4/manga': [...TITLES, 'magazine', 'magazines'],
  '/v4/manga/:id{[0-9]+}': [],
  '/v4/manga/:id{[0-9]+}/full': [],
  '/v4/characters': [...SEARCH],
  '/v4/top/anime': [...LIST, 'type', 'filter', 'rating', 'sfw'],
  '/v4/top/manga': [...LIST, 'type', 'filter', 'sfw'],
  '/v4/top/characters': [...LIST],
  '/v4/genres/anime': ['filter'],
  '/v4/genres/manga': ['filter'],
  '/v4/seasons/now': SEASON,
  '/v4/seasons/upcoming': SEASON,
  '/v4/seasons/:year{[0-9]+}/:season': SEASON,
  '/v4/random/anime': ['sfw', 'unapproved'],
};
