// What each route accepts, by Hono route pattern. A route missing from this table is a bug, and
// `tests/routes/query-contract.test.ts` enumerates `app.routes` to prove none is.
//
// This exists because the API used to answer `200` to `?limit=5`, `?sfw` and `?sort=asc` and
// quietly ignore all three — the worst kind of divergence, since the caller has no way to tell it
// did nothing. Silence is now impossible: a parameter is either honoured or refused.
export const QUERY_CONTRACT: Record<string, readonly string[]> = {
  '/health': [],

  // Users
  '/v1/users': ['q', 'page'],
  '/v1/users/:username': [],
  '/v1/users/:username/statistics': [],
  '/v1/users/:username/favorites': [],
  '/v1/users/:username/userupdates': [],
  '/v1/users/:username/full': [],
  '/v1/users/:username/about': [],
  '/v1/users/:username/friends': [],
  '/v1/users/:username/clubs': [],
  '/v1/users/:username/reviews': [],
  '/v1/users/:username/recommendations': [],
  // `limit` is real here and only here: these two paginate over D1, not over a MyAnimeList page.
  '/v1/users/:username/animelist': ['page', 'limit'],
  '/v1/users/:username/mangalist': ['page', 'limit'],

  // Anime
  '/v1/anime': [
    'q',
    'page',
    'type',
    'status',
    'rating',
    'score',
    'min_score',
    'genres',
    'order_by',
    'sort',
    'letter',
    'start_date',
    'end_date',
  ],
  '/v1/anime/:id': [],
  '/v1/anime/:id/full': [],
  '/v1/anime/:id/relations': [],
  '/v1/anime/:id/external': [],
  '/v1/anime/:id/streaming': [],
  '/v1/anime/:id/characters': [],
  '/v1/anime/:id/staff': [],
  '/v1/anime/:id/statistics': [],
  '/v1/anime/:id/pictures': [],
  '/v1/anime/:id/news': ['page'],
  '/v1/anime/:id/forum': [],
  '/v1/anime/:id/episodes': ['page'],
  '/v1/anime/:id/episodes/:episode': [],
  '/v1/anime/:id/videos': [],
  '/v1/anime/:id/videos/episodes': ['page'],
  '/v1/anime/:id/recommendations': [],
  '/v1/anime/:id/reviews': ['page', 'preliminary', 'spoilers'],
  '/v1/anime/:id/userupdates': ['page'],
  '/v1/anime/:id/themes': [],
  '/v1/anime/:id/moreinfo': [],

  // Manga
  '/v1/manga': [
    'q',
    'page',
    'type',
    'status',
    'score',
    'min_score',
    'genres',
    'magazines',
    'order_by',
    'sort',
    'letter',
    'start_date',
    'end_date',
  ],
  '/v1/manga/:id': [],
  '/v1/manga/:id/full': [],
  '/v1/manga/:id/relations': [],
  '/v1/manga/:id/external': [],
  '/v1/manga/:id/characters': [],
  '/v1/manga/:id/statistics': [],
  '/v1/manga/:id/pictures': [],
  '/v1/manga/:id/news': ['page'],
  '/v1/manga/:id/forum': [],
  '/v1/manga/:id/recommendations': [],
  '/v1/manga/:id/reviews': ['page', 'preliminary', 'spoilers'],
  '/v1/manga/:id/userupdates': ['page'],
  '/v1/manga/:id/moreinfo': [],

  // Characters / People
  '/v1/characters': ['q', 'page'],
  '/v1/characters/:id': [],
  '/v1/characters/:id/full': [],
  '/v1/characters/:id/anime': [],
  '/v1/characters/:id/manga': [],
  '/v1/characters/:id/voices': [],
  '/v1/characters/:id/pictures': [],
  '/v1/people': ['q', 'page'],
  '/v1/people/:id': [],
  '/v1/people/:id/full': [],
  '/v1/people/:id/anime': [],
  '/v1/people/:id/manga': [],
  '/v1/people/:id/voices': [],
  '/v1/people/:id/pictures': [],
  '/v1/people/:id/news': [],

  // Producers / Clubs / Magazines
  '/v1/producers': ['q'],
  '/v1/producers/:id': [],
  '/v1/producers/:id/full': [],
  '/v1/producers/:id/external': [],
  '/v1/clubs': ['page'],
  '/v1/clubs/:id': [],
  '/v1/clubs/:id/staff': [],
  '/v1/clubs/:id/relations': [],
  '/v1/clubs/:id/members': ['page'],
  '/v1/magazines': ['q'],

  // Top / genres / seasons / schedules
  // The accepted values differ by media, and the service enforces that: anime takes all four of
  // Jikan's, manga only `bypopularity` and `favorite`, because topmanga.php has no publishing or
  // upcoming tab and silently serves the unfiltered list for those.
  '/v1/top/anime': ['page', 'filter'],
  '/v1/top/manga': ['page', 'filter'],
  '/v1/top/characters': ['page'],
  '/v1/top/people': ['page'],
  '/v1/genres/anime': ['filter'],
  '/v1/genres/manga': ['filter'],
  '/v1/seasons': [],
  '/v1/seasons/now': ['continuing'],
  '/v1/seasons/upcoming': [],
  '/v1/seasons/:year/:season': ['continuing'],
  '/v1/schedules': ['filter'],

  // Watch / recommendations / reviews / random
  '/v1/watch/episodes': [],
  '/v1/watch/episodes/popular': [],
  '/v1/watch/promos': ['page'],
  '/v1/watch/promos/popular': [],
  '/v1/recommendations/anime': ['page'],
  '/v1/recommendations/manga': ['page'],
  '/v1/reviews/anime': ['page', 'preliminary', 'spoilers'],
  '/v1/reviews/manga': ['page', 'preliminary', 'spoilers'],
  '/v1/random/anime': [],
  '/v1/random/manga': [],
  '/v1/random/characters': [],
  '/v1/random/people': [],
  '/v1/random/users': [],
};

// Parameters that exist in Jikan v4 but this API does not honour, on any route. The ones that are
// refused on some routes only are in UNSUPPORTED_ON_ROUTE, below. Refused with a message that says
// *why*, because someone porting from Jikan needs to tell "I typo'd the name" apart from "that
// feature is not here" — and a bare UNKNOWN_PARAMETER cannot say which.
export const UNSUPPORTED_PARAMS: Record<string, string> = {
  limit:
    "Not supported outside the user list routes: this API serves one MyAnimeList page per request, so a limit would either slice that page (a different result from Jikan's) or require crawling several pages upstream.",
  // The substitute named here has to be one that works: this message used to send the caller to
  // `genres_exclude`, which is refused a few lines below — one 400 pointing at the next.
  sfw: 'Not supported: MyAnimeList has no server-side safe-for-work switch, and approximating one by excluding a few genre ids would be a guess wearing the name of a guarantee. Use "rating", which maps to MyAnimeList\'s own classification dropdown — anime search only, since the manga search page carries no equivalent field.',
  // Not impossible, but not free either: MyAnimeList's form has one score dropdown and it is a
  // minimum, so an upper bound could only be applied after parsing the page. Dropping entries from
  // a 50-row page would leave `meta.pagination.count` short of the page size, which is what
  // `hasNextPage` is derived from — the filter would arrive at the cost of a lying paginator.
  // Filling the page back up means fetching several pages per request, which is the sweeping this
  // project's source policy avoids.
  max_score:
    'Not supported: MyAnimeList\'s search form offers a single minimum-score dropdown, which is what "score" and "min_score" map to. An upper bound could only be applied after the fact, which would make this route\'s page size and "hasNextPage" wrong.',
  // Jikan supports these against its own database. This API reads MyAnimeList's search page, and
  // each of the three was measured against it rather than assumed.
  producers:
    'Not supported: MyAnimeList\'s search page has a producer field, but it no longer filters — searching "gundam" with and without it returns the same results. Producer catalogues live at /v1/producers/:id.',
  genres_exclude:
    "Not supported: MyAnimeList's exclude flag no longer inverts a genre filter — with it set, 16 of 18 results are the same entries the un-inverted filter returns. Excluding a genre reliably would mean filtering after the fetch, which would break the page size this route reports.",
  unapproved: 'Not supported: this API reads the public pages, which list approved entries only.',
  // These two used to say MAL does not separate preliminary or spoiler reviews. It does, with toggles
  // it filters on itself (see review-filter.ts); the review routes take both now.
  preliminary: 'Only the review routes take it: /v1/reviews/{anime,manga} and /v1/{anime,manga}/:id/reviews.',
  spoilers: 'Only the review routes take it: /v1/reviews/{anime,manga} and /v1/{anime,manga}/:id/reviews.',
  kids: "Not supported yet: season cards carry MyAnimeList's own kids marker, but this API does not filter on it.",
  // Used to read "no equivalent switch on the public pages". The season page has one — the
  // "TV (Continuing)" block — and the season routes take it now.
  continuing: 'Only the season routes take it: /v1/seasons/now and /v1/seasons/:year/:season.',
};

const FIRST_PROFILE_PAGE = {
  page: 'Not supported yet: this route returns only the first page of this list. MyAnimeList has blocked profile pages for this API since 2026-12-07, so the next ones could not be checked.',
};
const LIST_STATUS = {
  status: 'Not supported yet: the list comes with every status, and each entry has its "status" to filter on.',
};
const FORUM_FILTER = {
  filter: "Not supported: this route returns the topics on the title's MyAnimeList forum page, every kind together.",
};
const WHOLE_DIRECTORY = 'Not needed: the whole directory comes in one response, to sort or filter on your side.';
const WHOLE_SEASON = {
  filter: 'Not supported yet: the whole list comes in one response, and each entry has its "type" to filter on.',
  page: 'Not needed: the whole list comes in one response.',
};
const NAME_SEARCH =
  'Not supported yet: this route sends MyAnimeList only "q" and "page", and keeps the order it answers in.';
const USER_SEARCH = 'Not supported yet: this route sends MyAnimeList only "q" and "page".';
const CLUB_SEARCH =
  "Not supported: this route is MyAnimeList's club index, which ignores a search. Its real club search runs on an internal endpoint that this API does not call.";

// Jikan v4 parameters refused on the routes where Jikan has them, by Hono route pattern. The same name
// elsewhere is a typo, or a parameter that works. Taken from Jikan's own OpenAPI file (jikan-rest,
// storage/api-docs/api-docs.json, commit 23bcaca, read 2026-12-22), not from memory.
export const UNSUPPORTED_ON_ROUTE: Record<string, Record<string, string>> = {
  '/v1/users': { gender: USER_SEARCH, location: USER_SEARCH, minAge: USER_SEARCH, maxAge: USER_SEARCH },
  '/v1/users/:username/friends': FIRST_PROFILE_PAGE,
  '/v1/users/:username/clubs': FIRST_PROFILE_PAGE,
  '/v1/users/:username/reviews': FIRST_PROFILE_PAGE,
  '/v1/users/:username/recommendations': FIRST_PROFILE_PAGE,
  '/v1/users/:username/animelist': LIST_STATUS,
  '/v1/users/:username/mangalist': LIST_STATUS,
  '/v1/anime/:id/forum': FORUM_FILTER,
  '/v1/manga/:id/forum': FORUM_FILTER,
  '/v1/characters': { order_by: NAME_SEARCH, sort: NAME_SEARCH, letter: NAME_SEARCH },
  '/v1/people': { order_by: NAME_SEARCH, sort: NAME_SEARCH, letter: NAME_SEARCH },
  '/v1/producers': {
    page: WHOLE_DIRECTORY,
    order_by: WHOLE_DIRECTORY,
    sort: WHOLE_DIRECTORY,
    letter: WHOLE_DIRECTORY,
  },
  '/v1/magazines': {
    page: WHOLE_DIRECTORY,
    order_by: WHOLE_DIRECTORY,
    sort: WHOLE_DIRECTORY,
    letter: WHOLE_DIRECTORY,
  },
  '/v1/clubs': {
    q: CLUB_SEARCH,
    type: CLUB_SEARCH,
    category: CLUB_SEARCH,
    order_by: CLUB_SEARCH,
    sort: CLUB_SEARCH,
    letter: CLUB_SEARCH,
  },
  '/v1/top/anime': {
    type: 'Not supported yet: this ranking takes only the tabs listed for "filter". /v1/anime takes "type", with "order_by" to sort by score.',
    rating:
      'Not supported yet: this ranking takes only the tabs listed for "filter". /v1/anime takes "rating", with "order_by" to sort by score.',
  },
  '/v1/top/manga': {
    type: 'Not supported yet: this ranking takes only the tabs listed for "filter". /v1/manga takes "type", with "order_by" to sort by score.',
  },
  '/v1/seasons/now': WHOLE_SEASON,
  '/v1/seasons/upcoming': WHOLE_SEASON,
  '/v1/seasons/:year/:season': WHOLE_SEASON,
  '/v1/schedules': { page: 'Not needed: the whole week comes in one response.' },
};
