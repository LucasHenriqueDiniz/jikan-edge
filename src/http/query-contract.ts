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

// Parameters that exist in Jikan v4 but this API does not honour. Refused with a message that says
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
