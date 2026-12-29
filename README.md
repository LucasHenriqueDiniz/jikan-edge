<p align="center">
  <img src=".github/banner.png" alt="jikan-edge" width="100%" />
</p>

# jikan-edge

**A [Jikan](https://github.com/jikan-me/jikan)-parity anime & manga REST API running entirely on Cloudflare Workers.**

[![API status](https://img.shields.io/website?url=https%3A%2F%2Fjikan.lucashdo.com%2Fhealth&label=api&up_message=online&down_message=down)](https://jikan.lucashdo.com/health)
[![Routes](https://img.shields.io/badge/routes-97%20under%20%2Fv1-blue)](docs/routes.md)
[![Runtime](https://img.shields.io/badge/runtime-Cloudflare%20Workers-f38020)](https://workers.cloudflare.com/)
[![No auth](https://img.shields.io/badge/auth-none%20required-brightgreen)](#quick-start)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Public MyAnimeList data — anime, manga, characters, people, producers, clubs, seasons, schedules, reviews, recommendations, user profiles and more — served from the edge with D1-backed caching, stale fallback, and per-route contract tests.

```
Base URL: https://jikan.lucashdo.com
```

No API key, no signup, no `Authorization` header. The previous hostname, `https://jikan-edge.lucas-hdo.workers.dev`, still serves the same Worker and is not scheduled for removal — existing integrations keep working without a change.

**Contents** — [Quick start](#quick-start) · [Coming from Jikan](#coming-from-jikan) · [Route surface](#route-surface) · [Using the API](#using-the-api) · [Rate limits](#rate-limits) · [Caching](#caching) · [Honest differences from Jikan](#honest-differences-from-jikan) · [Self-hosting](#self-hosting) · [Development](#development) · [Support](#support)

## Quick start

```bash
# Anime detail
curl https://jikan.lucashdo.com/v1/anime/1

# Search with server-side filters
curl "https://jikan.lucashdo.com/v1/anime?q=naruto&type=movie"
curl "https://jikan.lucashdo.com/v1/anime?genres=1&score=9&order_by=score"

# Several titles in one request
curl "https://jikan.lucashdo.com/v1/anime?ids=1,5,21"

# Current season, weekly schedule, top rankings
curl https://jikan.lucashdo.com/v1/seasons/now
curl "https://jikan.lucashdo.com/v1/schedules?filter=monday"
curl "https://jikan.lucashdo.com/v1/top/anime?page=1"

# User profiles
curl https://jikan.lucashdo.com/v1/users/USERNAME/full
```

`GET /v1/anime/1`, trimmed to one field per shape:

```json
{
  "data": {
    "malId": 1,
    "url": "https://myanimelist.net/anime/1/Cowboy_Bebop",
    "title": "Cowboy Bebop",
    "titleEnglish": "Cowboy Bebop",
    "type": "TV",
    "episodes": 26,
    "status": "Finished Airing",
    "aired": { "from": "1998-04-03", "to": "1999-04-24", "string": "Apr 3, 1998 to Apr 24, 1999" },
    "score": 8.75,
    "scoredBy": 1073406,
    "rank": 49,
    "members": 2081325,
    "imageUrl": "https://cdn.myanimelist.net/images/anime/4/19644.jpg",
    "images": {
      "small": "https://cdn.myanimelist.net/images/anime/4/19644t.jpg",
      "medium": "https://cdn.myanimelist.net/images/anime/4/19644.jpg",
      "large": "https://cdn.myanimelist.net/images/anime/4/19644l.jpg"
    },
    "genres": [{ "malId": 1, "name": "Action", "url": "https://myanimelist.net/anime/genre/1/Action" }],
    "studios": [{ "malId": 14, "name": "Sunrise", "url": "https://myanimelist.net/anime/producer/14/Sunrise" }]
  },
  "meta": { "cached": true, "stale": false, "refreshFailed": false, "fetchedAt": "2026-08-26T23:17:42.708Z" }
}
```

The full key set for this route also includes `titleJapanese`, `titleSynonyms`, `trailer`, `synopsis`, `background`, `airing`, `season`, `year`, `broadcast`, `producers`, `licensors`, `themes`, `demographics`, `duration`, `rating`, `popularity`, `favorites`, `source`, `relations`, `externalLinks` and `streaming`.

## Coming from Jikan

```diff
- https://api.jikan.moe/v4
+ https://jikan.lucashdo.com/v4
```

`/v4` answers in Jikan's own format, so the rest of the app stays as it is: see [Two formats](#two-formats-v1-and-v4).

## Route surface

97 GET routes under `/v1` (98 counting `/health`), covering **96 of the 100 endpoints** in Jikan
v4's published OpenAPI spec, plus one Jikan does not have (`/v1/people/{id}/news`). The same 96 are at `/v4`, in Jikan's format:

| Group | Routes |
| --- | --- |
| Anime | search (server-side filters — see [Search filters](#search-filters)), detail, full, characters, staff, episodes, episode detail, videos, pictures, statistics, news, forum, relations, themes, external, streaming, recommendations, reviews, moreinfo, userupdates, genre taxonomy (`?filter=genres\|explicit_genres\|themes\|demographics`) |
| Manga | search (same filters, `magazines` instead of `rating`), detail, full, characters, pictures, statistics, news, forum, relations, external, recommendations, reviews, moreinfo, userupdates, genre taxonomy |
| Seasons | now, by year/season, upcoming, archive, weekly schedule (`?filter=monday..sunday\|other\|unknown`) |
| Characters / People | detail, full, anime, manga, voices, pictures, news (people), search, top |
| Clubs / Producers / Magazines | detail, members, staff, relations (clubs); directory + detail + full + external (producers); directory with `?q=` (magazines) |
| Watch / Reviews / Recommendations | recent + popular episodes/promos; paginated global reviews & recommendations |
| Random | anime, manga, characters, people, users |
| Users | profile, full, about, statistics, favorites, updates, friends, clubs, reviews, recommendations, animelist, mangalist, search |

The full route table with source pages, cache TTLs and per-route notes lives in [`docs/routes.md`](docs/routes.md).

### User data: what still updates

> [!IMPORTANT]
> Since 2026-12-07 MyAnimeList blocks profile pages requested from Cloudflare's network, where this API runs. Favorites and most other user data cannot be updated while the block lasts, and MyAnimeList's official API does not offer them for other users. Anime lists, manga lists, statistics and last updates still update.

| Routes under `/v1/users/{user}` | Now |
| --- | --- |
| `/animelist`, `/mangalist` | Updating, from MyAnimeList's official API |
| `/statistics` | Updating, counted from those two lists. The rewatch, day and volume counters are `null` |
| `/userupdates` | Updating, the three entries of each list the user changed last |
| `/favorites`, the profile itself, `/full`, `/about`, `/friends`, `/clubs`, `/reviews`, `/recommendations` | Not updating. A route already cached for that user answers with the last copy, `meta.stale: true`; any other answers `502 UPSTREAM_SUSPICIOUS`, and retrying does not help. `/full` needs the profile, favorites and updates all cached |

The user search (`/v1/users?q=`) still updates, except when the search leads to a single user: MyAnimeList then redirects to the blocked profile page. Everything outside `/v1/users` is unaffected. Measurements are in [`docs/routes.md`](docs/routes.md#myanimelist-challenges-profile-and-list-pages-fetched-from-cloudflare-2026-12-07).

## Using the API

### Response envelope

Every successful response is `{ data, meta }`:

| `meta` field | Meaning |
| --- | --- |
| `cached` | Served from D1 without touching MyAnimeList |
| `stale` | Past its TTL and the refresh did not replace it — `data` is the last good copy |
| `refreshFailed` | A refresh was attempted and failed. Paired with `stale: true`, this is the API answering while MyAnimeList is unreachable |
| `fetchedAt` | ISO timestamp of when `data` was pulled from MyAnimeList |
| `pagination` | Present on paginated routes only (below) |

Errors are `{ "error": { code, message, requestId } }`. Quote the `requestId` when reporting one — it is also returned in the `X-Request-Id` header and written to the Worker's logs.

### Pagination

```json
"pagination": { "page": 2, "limit": 50, "count": 50, "total": null, "hasNextPage": true }
```

- `page` accepts **1–1000**. Anything else is `400 INVALID_PAGE` rather than being silently clamped to 1.
- `limit` is the size of a page. Without `?limit=` it is whatever MyAnimeList serves for that listing: 100 (recommendations, episodes), 75 (a title's user updates), 50 (search, top, clubs, global reviews), 40 (episode videos), 36 (club members), 30 (news, promos), 24 (user search), 20 (per-title reviews).
- `?limit=` is accepted on four searches (`/v1/anime`, `/v1/manga`, `/v1/characters`, `/v1/people`) and four rankings (`/v1/top/*`), **1–50**: a smaller page of the same list, in the same order, so `limit=25&page=2` is places 26 to 50. On `/v1/users/{user}/animelist` and `/mangalist`, which paginate over D1, it goes to 300 and the default is 100. Anywhere else it is a `400`.
- `total` is `null` on every route except the two user list routes. MyAnimeList prints no total anywhere, and deriving one from `lastPage × perPage` would be a fabricated number. `hasNextPage` comes from MyAnimeList's own link to the next page on the episode videos, news, promos and a title's user updates, and from page fullness elsewhere.
- `truncatedAt` is there only when the answer ends before MyAnimeList's list does. See [filters MyAnimeList does not have](#filters-myanimelist-does-not-have).

### Search filters

`GET /v1/anime` and `GET /v1/manga` filter server-side on MyAnimeList. Every value below was verified
against live responses by comparing result ids against the unfiltered call — a `200` does not prove a
filter was honoured, and MyAnimeList silently ignores parameters it does not recognize.

| Parameter | Accepted values | Notes |
| --- | --- | --- |
| `q` | 1–100 characters, MyAnimeList's own limit | Optional — a filters-only search with no `q` is valid |
| `page` | 1–1000 | 50 results per page, or `limit` |
| `limit` | 1–50 | |
| `type` | anime: `tv` `ova` `movie` `special` `ona` `music` `cm` `pv` `tv_special` · manga: `manga` `novel` `lightnovel` `oneshot` `doujin` `manhwa` `manhua` | One, or several separated by commas: `type=tv,movie`. Several need `q`, `order_by` or another filter with them |
| `status` | `airing`/`publishing`, `complete`/`finished`, `upcoming` · manga also `hiatus`, `discontinued` | |
| `rating` | `g` `pg` `pg13` `r17` `r` `rx` | Anime only |
| `score` / `min_score` | integer 1–10 | The same knob under two names — MyAnimeList's dropdown is a minimum. Passing both with different values is refused, not silently resolved |
| `max_score` | 1–10, with up to two decimals | `7.5` keeps 7.50 and below, and leaves out the titles with no score. With `order_by=score` it needs `sort=asc` |
| `genres` | comma-separated genre ids | **ANDed**, not ORed: an entry must carry every id given. Ids come from `/v1/genres/anime` and `/v1/genres/manga` |
| `genres_exclude` | comma-separated genre ids | An entry that carries any of them is left out |
| `sfw` | `true` (or just `?sfw`), `false` | Leaves out the genre Hentai (12), which every anime rated `rx` has. The same as `genres_exclude=12` |
| `producers` | a single producer id | Anime only. Studio, producer or licensor of the title. Ids from `/v1/producers` |
| `magazines` | a single magazine id | Manga only. Ids from `/v1/magazines` |
| `start_date` / `end_date` | `YYYY-MM-DD` | An entry MyAnimeList has no date for is *included* by either bound rather than filtered out |
| `letter` | a single letter | |
| `order_by` | `start_date` `score` `episodes`/`volumes` `end_date` `type` `members` `popularity` `rating` `mal_id` | `title` is deliberately absent: MyAnimeList returns the same non-alphabetical order for both directions, so offering it would be an ordering that does not order. `popularity` is the place in the members ranking, so `asc` (its default) starts with the most members |
| `sort` | `asc`, `desc` | Requires `order_by` |

### Filters of the rankings

| Route | `filter` | `type` |
| --- | --- | --- |
| `GET /v1/top/anime` | `airing` `upcoming` `bypopularity` `favorite` | `tv` `movie` `ova` `special` `ona` |
| `GET /v1/top/manga` | `bypopularity` `favorite` | `manga` `novel` `lightnovel` `oneshot` `doujin` `manhwa` `manhua` |

`type` takes one or several, separated by commas. The order and `rank` are always the ones on MyAnimeList's page:

- **One `type` alone** is MyAnimeList's own ranking of that type, and `rank` is the place in it.
- **`type` with `filter`, or several types**, are picked out of the ranking of all types. `rank` is the place in that one, so it skips numbers. `special` includes TV Specials, as MyAnimeList's own ranking does.

### Several titles in one request

`GET /v1/anime?ids=1,5,21` and `GET /v1/manga?ids=2,13` answer up to **50** titles, in the order asked, each in the shape of `/v1/anime/{id}` or `/v1/manga/{id}`.

```json
{ "data": [ { "malId": 1, "title": "Cowboy Bebop", "fetchedAt": "…" } ],
  "meta": { "cached": true, "stale": false, "refreshFailed": false, "fetchedAt": "…", "notStored": [99999] } }
```

- **It answers with what is stored here and never asks MyAnimeList.** An id that is not stored is in `meta.notStored`: MyAnimeList may have it, so ask for it alone, at `/v1/anime/{id}`.
- Each title has its own `fetchedAt`, and `meta.fetchedAt` is the oldest. For the newest data of one title, or to know whether MyAnimeList still has it, ask for it alone.
- `ids` goes alone, with no other parameter. A repeated id is answered once.
- It counts as **one** request in the [rate limits](#rate-limits).

### Schedule: hours, UTC and a calendar

Each entry of `GET /v1/schedules` has `broadcast`, the weekly slot MyAnimeList publishes on the title's page:

```json
"broadcast": { "day": "Sundays", "time": "23:15", "timezone": "JST", "string": "Sundays at 23:15 (JST)",
               "utc": { "day": "Sundays", "time": "14:15" }, "fetchedAt": "2026-12-22T10:00:00.000Z" }
```

- The groups (`monday`, `tuesday`…) are days in Japan, as on MyAnimeList. `utc.day` can be the day before.
- `utc` is `null` when MyAnimeList gives no hour, or when its schedule has the title on another day than the title's page. `broadcast` is `null` when the title's page was never read here. `fetchedAt` is when it was.
- **It is a slot, not an episode.** MyAnimeList does not publish the number of the next episode, or the weeks with no broadcast, so this API does not say them.

`GET /v1/schedules?format=ics` answers the same week as a calendar with one weekly event per title, and takes `filter` too. Subscribe to the address (Google Calendar: *Other calendars*, *From URL*) instead of importing the file: the events have no end, and a title leaves the calendar when it leaves MyAnimeList's schedule.

### Filters MyAnimeList does not have

MyAnimeList takes one type at a time and has no maximum score. For those this API reads its pages from the first one on, and keeps the entries that match. Nothing is reordered or renumbered, and each page is cached as usual.

That stops after 750 places of a ranking and 250 of a search. When MyAnimeList's list goes on after that, `hasNextPage` is `false` and `meta.pagination.truncatedAt` says how many places were read. `max_score` with `order_by=score&sort=asc` and at most one type has no such stop, because there the maximum is only where the list ends.

`meta.fetchedAt` is the age of the oldest page behind the answer.

### Unknown parameters are refused, not ignored

A parameter a route does not declare is a `400`, never a silent no-op. This API used to answer `200`
to `?rating=g`, `?sfw=1` and `?sort=asc` while honouring none of them — the worst kind of divergence,
because the caller has no way to tell it did nothing.

Two codes, and the distinction is the point for anyone moving an app from `/v4` to `/v1`:

```jsonc
// GET /v1/anime/1?sort_by=score
{ "error": { "code": "UNKNOWN_PARAMETER",
             "message": "\"sort_by\" is not a parameter of this route, which takes none." } }

// GET /v1/top/anime?rating=pg13
{ "error": { "code": "UNSUPPORTED_PARAMETER",
             "message": "\"rating\" is not supported on this route. Not supported yet: the rows of this ranking do not say it. /v1/anime takes \"rating\", with \"order_by\" to sort by score." } }
```

`UNKNOWN_PARAMETER` means the name exists nowhere — likely a typo. `UNSUPPORTED_PARAMETER` means it
exists in Jikan v4 and this API does not honour it; the message says why. Jikan parameters in that
second group, on any route: `limit` (outside the routes listed under [Pagination](#pagination)),
`unapproved`, `max_score`, `sfw` and `genres_exclude` (outside `/v1/anime` and `/v1/manga`),
`producers` (outside `/v1/anime`), `preliminary` and `spoilers` (outside the review routes), `kids`,
`continuing` (outside the season routes). And on the routes where Jikan has them:

| Route | Refused |
| --- | --- |
| `/v1/top/anime` | `rating` |
| `/v1/seasons/now`, `/v1/seasons/upcoming`, `/v1/seasons/:year/:season` | `filter`, `page` |
| `/v1/schedules` | `page` |
| `/v1/anime/:id/forum`, `/v1/manga/:id/forum` | `filter` |
| `/v1/characters`, `/v1/people` | `order_by`, `sort`, `letter` |
| `/v1/producers`, `/v1/magazines` | `page`, `order_by`, `sort`, `letter` |
| `/v1/clubs` | `q`, `type`, `category`, `order_by`, `sort`, `letter` |
| `/v1/users` | `gender`, `location`, `minAge`, `maxAge` |
| `/v1/users/:username/animelist`, `/v1/users/:username/mangalist` | `status` |
| `/v1/users/:username/friends`, `/v1/users/:username/clubs`, `/v1/users/:username/reviews`, `/v1/users/:username/recommendations` | `page` |

### Response headers

| Header | Value |
| --- | --- |
| `X-Cache-Status` | `hit`, `miss`, `stale`, `local` (random routes, drawn from D1), `rate_limited`, `error` (any error response), `unknown` |
| `X-Request-Id` | Matches `error.requestId`; use it when reporting a problem |
| `X-Stale-Reason` | `source-blocked` with `meta.refreshFailed: true`, when the refresh failed because MyAnimeList blocks the page — see [what still updates](#user-data-what-still-updates). Absent otherwise |
| `X-Statistics-Source` | `lists` on `/v1/users/:username/statistics` when the profile page could not refresh and the statistics were counted from the anime and manga lists instead. `rewatched`, `reread`, `daysWatched`, `daysRead` and `volumesRead` are `null` in that answer. Absent when they come from the profile |
| `X-Updates-Source` | `lists` on `/v1/users/:username/userupdates` when the profile page could not refresh and the updates were read from the anime and manga lists instead. Absent when they come from the profile |
| `X-Worker-Version` | Id of the deployed version that answered; its first 8 characters match the `CHANGELOG.md` "Published versions". `local` outside a deployment |
| `Retry-After` | On `429` — seconds until the exceeded window resets; on `503 DATABASE_UNAVAILABLE` and `503 REFRESH_IN_PROGRESS` — seconds to wait before retrying |
| `ETag` | On a `200` from `/v1` — send it back as `If-None-Match` and an unchanged resource answers `304` with no body. Absent on `/v1/random/*`, which is never cacheable |
| `Access-Control-Allow-Origin` | `*` — see [CORS](#cors) |

### Error codes

| HTTP | Codes | When |
| --- | --- | --- |
| `400` | `UNKNOWN_PARAMETER`, `UNSUPPORTED_PARAMETER`, `INVALID_PAGE`, `INVALID_LIMIT`, `INVALID_QUERY`, `INVALID_FILTER`, `INVALID_ANIME_ID` / `INVALID_MANGA_ID` / `INVALID_CHARACTER_ID` / `INVALID_PERSON_ID` / `INVALID_PRODUCER_ID` / `INVALID_CLUB_ID` / `INVALID_USERNAME`, `INVALID_EPISODE`, `INVALID_SEASON`, `INVALID_SEASON_YEAR` | The request is malformed. Nothing was fetched |
| `403` | `PRIVATE_PROFILE`, `PRIVATE_CLUB` | The MyAnimeList profile or list, or the club, is not public |
| `404` | `NOT_FOUND`, `NO_LOCAL_ENTRIES` | No such entry on MyAnimeList, or it was removed or merged into another (remembered for an hour, except for users); or `/v1/random/*` with an empty local catalog |
| `429` | `RATE_LIMITED`, `UPSTREAM_RATE_LIMITED` | You hit this API's limiter; or MyAnimeList rate-limited the Worker |
| `500` | `INTERNAL_ERROR` | A bug. The `requestId` is in the logs |
| `501` | `LIST_TOO_LARGE` | A user list exceeds the 6,000 entries one refresh reads. Refused rather than truncated silently |
| `502` | `UPSTREAM_SUSPICIOUS` | The page came back, but did not look like the page it should be, or MyAnimeList blocked it (the message says which). Never overwrites good cached data |
| `503` | `UPSTREAM_UNAVAILABLE`, `REFRESH_IN_PROGRESS`, `CACHE_WRITE_FAILED`, `DATABASE_UNAVAILABLE`, `DATABASE_NOT_CONFIGURED`, `DATABASE_NOT_MIGRATED` | Transient upstream failure, a concurrent refresh that had not finished after 5 s of waiting (honour `Retry-After`), the database stayed overloaded through 12 s of retries or failed internally (honour `Retry-After`), or (self-hosters) a D1 binding that is missing or un-migrated |
| `504` | `UPSTREAM_TIMEOUT` | MyAnimeList did not answer within the source timeout |

A `4xx`/`5xx` only reaches you when there is **no** usable cached copy. If one exists, you get `200` with `meta.stale: true` instead. The exception is `DATABASE_UNAVAILABLE`: the cached copy lives in the database that is unavailable.

### CORS

Fully open (`Access-Control-Allow-Origin: *`) — call the API directly from any browser frontend. Abuse control is handled by the rate limiter, not by origin restrictions. The headers in the table above are readable from a page on another origin, and `If-None-Match` is accepted from one.

## Rate limits

Two per-IP windows, enforced globally across all routes (mirroring Jikan's own policy):

- **30 requests / 10 seconds** (burst)
- **60 requests / minute** (sustained)

Exceeding either returns `429` with a `Retry-After` header. The key is the client IP alone (an IPv6 client counts as its /64 network), not IP-plus-route — a per-route key would let one client multiply its budget by the number of routes.

Every request counts as one, [`?ids=`](#several-titles-in-one-request) with 50 titles too.

## Caching

Fresh data is served straight from D1 without touching MyAnimeList. Cache misses fetch the public HTML page once, parse it, and persist the normalized result (TTL: 6 h for most resources, 2 h for user lists). Concurrent misses for the same resource are serialized by a lease so only one of them reaches upstream.

User anime and manga lists are the one exception to "the public HTML page": on a deployment with a MyAnimeList API client id (the optional `MAL_CLIENT_ID` secret), they are read from MyAnimeList's official API, falling back to the list pages. The response is the same either way. MyAnimeList has answered its profile and list pages, fetched from Cloudflare, with a bot challenge since 2026-12-07, so without the API the user routes serve their cached copy (`meta.stale: true`) or a `502` — details in [`docs/routes.md`](docs/routes.md).

If a refresh fails and a stale copy exists, the API answers `200` with `meta.stale: true` instead of erroring. That fallback is the property this project is built around, and it has been measured rather than assumed: during one upstream incident, 81 of Jikan's 94 routes were answering `504 "Jikan failed to connect to MyAnimeList"` while these routes kept serving.

## Honest differences from Jikan

`/v1` aims for **functional parity, not schema-identical cloning**. `/v4` is the one with Jikan's schema.

### Two formats: `/v1` and `/v4`

**An app written for Jikan changes only its address**, from `https://api.jikan.moe/v4` to
`https://jikan.lucashdo.com/v4`. `/v4` has Jikan's paths, parameters, fields, pages of 25 and errors. What it
cannot fill or serve is in [`docs/routes.md`](docs/routes.md#jikans-format-at-v4). This project is
not affiliated with Jikan.

`/v1` is this API's own format and the main one: new features go there. Pointing a Jikan client at it does not
work, because the shapes differ:

| | `/v1` | `/v4`, as in Jikan |
| --- | --- | --- |
| Envelope | `{ data, meta }` | `{ data, pagination }` |
| Field names | camelCase — `malId`, `titleEnglish` | snake_case — `mal_id`, `title_english` |
| Errors | `{ error: { code, message, requestId } }` | `{ status, type, message, error }` |
| Images | `imageUrl` + `images.{small,medium,large}` | `images.{jpg,webp}.{image,small_image,large_image}_url` |
| Dates | `{ from, to, string }` | `{ from, to, prop: { from: {…}, to: {…} }, string }` |
| Pagination | `meta.pagination` | top-level `pagination` |
| Items per page | 50 on top lists, a whole season in one response | 25, with a hard `limit=25` ceiling |
| Cache state | `meta.cached` / `stale` / `fetchedAt` + `X-Cache-Status` | not exposed |

Moving an app from `/v4` to `/v1` takes more than renaming fields: the shapes above differ too, and a mechanical
`mal_id → malId` leaves `undefined` in silence. [`docs/api.md`](docs/api.md) lists the shape changes
one by one.

Two things this API has that Jikan does not: **user anime and manga lists**, which Jikan deprecated
in May 2022 and gates behind a config flag, and `GET /v1/people/{id}/news`.

### Routes we can't serve (and why)

Each of these was investigated against the real MyAnimeList pages, with the evidence recorded in [`docs/routes.md`](docs/routes.md):

| Jikan route | Status here | Why |
| --- | --- | --- |
| `GET /clubs?q=` (club search) | `400` on `q` (index only) | `clubs.php?q=` performs **no** server-side filtering — any query returns the same list. MAL's real club search is an internal JS/AJAX endpoint, which this project's source policy forbids. |
| `GET /top/reviews` | Not served | MAL has no review ranking mechanism (no sort-by-helpful, day-only date granularity). Serving it would be `reviews/anime` wearing a costume. |
| `GET /users/{user}/history` | Not served | The MAL history page renders empty without login. `GET /v1/users/{user}/userupdates` covers the public equivalent. |
| `GET /users/{user}/external` | Not served | The MAL profile exposes no structured external links to source it from. |
| `GET /users/userbyid/{id}` | Not served | Depends on a Jikan-internal ID-to-username mechanism with no public MAL page behind it. |
| Per-episode forum (`forum?filter=episode`) | Not served | No dedicated public page per episode discussion worth scraping reliably. |

### Known limitations on served routes

- `GET /anime/{id}/streaming` may return `[]` in production even when data exists: streaming availability is geo-dependent and MAL resolves Cloudflare's network to a different region.
- `GET /users/{user}/friends` returns MyAnimeList's first page only, up to 100 friends. Its next pages could not be checked: MyAnimeList has blocked that page for this API since 2026-12-07.
- `GET /random/*` draws only from locally cached entries rather than the full MAL database (no mass ID scanning, by policy). Empty local catalog → `404 NO_LOCAL_ENTRIES`.

## Self-hosting

Your own instance on your own Cloudflare account. No API keys and no upstream credentials — the only
resource it needs is a D1 database, which the setup script creates and migrates for you. `/v4`, Jikan's
format, comes with it.

```bash
git clone https://github.com/LucasHenriqueDiniz/jikan-edge.git && cd jikan-edge
pnpm install
npx wrangler login
# creates D1, writes its id into the config, applies the migrations; --contact is what MyAnimeList sees
pnpm run setup --worker-name=my-jikan --contact=https://my-jikan.YOUR-SUBDOMAIN.workers.dev
npx wrangler deploy

curl https://my-jikan.YOUR-SUBDOMAIN.workers.dev/health   # checks.database must read "ok"
```

One caveat worth knowing before you pick a plan: Workers Free caps CPU at 10 ms per invocation, and
this API's heaviest cache misses measure p95 27 ms / max 48 ms — those routes return `Error 1102` on
Free. The full guide — manual setup, troubleshooting, plan limits, and what to change before sending
real traffic to MyAnimeList — is in [`docs/self-hosting.md`](docs/self-hosting.md).

## Development

```bash
pnpm install          # pnpm, not npm: the lockfile is pnpm's and CI installs with --frozen-lockfile
pnpm run db:migrate:local
pnpm run dev:local    # local simulator; `pnpm run dev` runs against the real network
pnpm test             # unit tests
pnpm run test:integration
pnpm run typecheck
pnpm run lint         # Biome, format + lint in one pass; CI runs it first and warnings fail it
pnpm run benchmark    # parser p95 smoke tests
```

Use `npm run dev` (`wrangler dev --remote`) for anything that depends on **how MyAnimeList responds
to Cloudflare's network** — `--local` egresses from your machine and will not reproduce it. It binds
the `jikan-edge-preview` database (`preview_database_id` in `wrangler.jsonc`), never production's,
and so do branch builds. A branch that adds a migration applies it there with
`pnpm run db:migrate:preview`.

Every route's accepted query parameters live in [`src/http/query-contract.ts`](src/http/query-contract.ts), and a test enumerates the router to fail if a route is missing from it. Architecture, source policy and local-dev details: [`docs/`](docs/README.md). Changes that affect consumers are listed in [`CHANGELOG.md`](CHANGELOG.md), also published at [jikan.lucashdo.com/changelog](https://jikan.lucashdo.com/changelog).

## Landing site

The public site (home with a live request demo, docs, examples, service status, changelog, privacy, support) lives in [`site/`](site/index.html) and is served by the same Worker via Cloudflare static assets: `/` serves the site, `/v1/*` and `/health` fall through to the API. No build step: plain HTML files that share `site.css` and `site.js`, deployed together with `wrangler deploy`.

## Support

The API is free for everyone. $10 a month pays for the server, the domain, card fees and part of the maintainer's work.
If jikan-edge saves you work, you can [buy the server a coffee](https://jikan.lucashdo.com/support): one dollar pays for
three days, and you can give once or every month.

Donating does not change your access: the routes and the limits are the same for everyone.

## Disclaimer

Not affiliated with MyAnimeList or Jikan. All data is collected from publicly accessible MyAnimeList pages (and, for user lists on a deployment with a client id, MyAnimeList's official API), cached aggressively, and rate-limited to keep upstream load minimal. If you are MyAnimeList and have concerns, please open an issue.

## License

[MIT](LICENSE)
