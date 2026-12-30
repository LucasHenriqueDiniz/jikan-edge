# jikan-edge routes

Published base: `https://jikan.lucashdo.com`. The previous hostname
`https://jikan-edge.lucas-hdo.workers.dev` still serves the same Worker (`workers_dev` is still
`true` on purpose) — no consumer needs to migrate.

| Method | Route | Source on refresh | D1 cache | TTL |
| --- | --- | --- | --- | --- |
| GET | `/health` | none | `cache_entries` (a probe only, see below) | — |
| GET | `/v1/users/:username` | `https://myanimelist.net/profile/:username` | `users`, `user_statistics`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/statistics` | the same profile route | `users`, `user_statistics`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/favorites` | the same profile route | `user_favorites`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/userupdates` | the same profile route; the two user lists when it cannot refresh | `user_updates`, `user_media_list_entries`, `cache_entries` | 6 h; 2 h from the lists |
| GET | `/v1/users/:username/animelist?page=&limit=` | `https://api.myanimelist.net/v2/users/:username/animelist` when the Worker has `MAL_CLIENT_ID`; `https://myanimelist.net/animelist/:username` without it or when the API fails (see "User lists from MyAnimeList's official API") | `user_media_list_entries`, `cache_entries` | 2 h |
| GET | `/v1/users/:username/mangalist?page=&limit=` | `https://api.myanimelist.net/v2/users/:username/mangalist` when the Worker has `MAL_CLIENT_ID`; `https://myanimelist.net/mangalist/:username` otherwise, as above | `user_media_list_entries`, `cache_entries` | 2 h |
| GET | `/v1/users/:username/full` | combines profile + statistics + favorites + updates (same profile page) | the same as its components | 6 h |
| GET | `/v1/users/:username/about` | field derived from the profile (no new fetch) | `users`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/friends` | `https://myanimelist.net/profile/:username/friends` (its first page only, 100 friends) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/clubs` | `https://myanimelist.net/profile/:username/clubs` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/reviews` | `https://myanimelist.net/profile/:username/reviews` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/users/:username/recommendations` | `https://myanimelist.net/profile/:username/recommendations` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/users?q=&page=` | `https://myanimelist.net/users.php?q=` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/random/anime` | none (drawn from the local D1 catalog — see note) | `anime` | — |
| GET | `/v1/random/manga` | none (drawn from the local D1 catalog) | `manga` | — |
| GET | `/v1/random/characters` | none (drawn from the local D1 catalog) | `characters` | — |
| GET | `/v1/random/people` | none (drawn from the local D1 catalog) | `people` | — |
| GET | `/v1/random/users` | draws an already-saved profile and returns it through the normal profile flow | `users`, `cache_entries` | 6 h |
| GET | `/v1/anime?ids=`, `/v1/manga?ids=` | none | `anime`, `manga` | none: what is stored, of any age |
| GET | `/v1/anime?q=&page=&limit=` | `https://myanimelist.net/anime.php?q=` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id` | `https://myanimelist.net/anime/:id` | `anime`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/full` | same detail URL, richer parse (openings/endings) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/relations` | same detail route (derived field, no new fetch) | `anime`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/external` | same detail route (derived field, no new fetch) | `anime`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/streaming` | same detail route (derived field, no new fetch) | `anime`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/characters` | `https://myanimelist.net/anime/:id/x/characters` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/staff` | same characters route (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/statistics` | `https://myanimelist.net/anime/:id/x/stats` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/pictures` | `https://myanimelist.net/anime/:id/x/pics` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/news?page=` | `https://myanimelist.net/anime/:id/x/news?p=page` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/forum` | `https://myanimelist.net/anime/:id/x/forum` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/episodes?page=` | `https://myanimelist.net/anime/:id/x/episode?offset=(page-1)*100` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/episodes/:episode` | `https://myanimelist.net/anime/:id/x/episode/:episode` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/videos` | `https://myanimelist.net/anime/:id/x/video` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/videos/episodes?page=` | `https://myanimelist.net/anime/:id/x/video?p=page` (the page `videos` reads) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/userupdates?page=` | `https://myanimelist.net/anime/:id/x/stats?show=(page-1)*75` (the same statistics page) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/themes` | field derived from `/v1/anime/:id/full` (no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/recommendations` | `https://myanimelist.net/anime/:id/x/userrecs` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/reviews?page=` | `https://myanimelist.net/anime/:id/x/reviews` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/anime/:id/moreinfo` | `https://myanimelist.net/anime/:id/x/moreinfo` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/genres/anime?filter=` | `https://myanimelist.net/anime.php?cat=genre` (the search page's "Content Filter" block) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/top/anime?type=&filter=&page=&limit=` | `https://myanimelist.net/topanime.php` (MAL's native pagination, 50/page) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/seasons` | `https://myanimelist.net/anime/season/archive` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/seasons/now` | `https://myanimelist.net/anime/season` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/seasons/:year/:season` | `https://myanimelist.net/anime/season/:year/:season` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/seasons/upcoming` | `https://myanimelist.net/anime/season/later` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga?q=&page=` | `https://myanimelist.net/manga.php?q=` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id` | `https://myanimelist.net/manga/:id` | `manga`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/full` | alias of `/v1/manga/:id` (same data, no new fetch — see the note below) | `manga`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/relations` | same detail route (derived field, no new fetch) | `manga`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/external` | same detail route (derived field, no new fetch) | `manga`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/characters` | `https://myanimelist.net/manga/:id/x/characters` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/statistics` | `https://myanimelist.net/manga/:id/x/stats` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/pictures` | `https://myanimelist.net/manga/:id/x/pics` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/news?page=` | `https://myanimelist.net/manga/:id/x/news?p=page` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/forum` | `https://myanimelist.net/manga/:id/x/forum` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/recommendations` | `https://myanimelist.net/manga/:id/x/userrecs` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/reviews?page=` | `https://myanimelist.net/manga/:id/x/reviews` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/moreinfo` | `https://myanimelist.net/manga/:id/x/moreinfo` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/manga/:id/userupdates?page=` | `https://myanimelist.net/manga/:id/x/stats?show=(page-1)*75` (the same statistics page) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/genres/manga?filter=` | `https://myanimelist.net/manga.php?cat=genre` (the search page's "Content Filter" block) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/top/manga?type=&filter=&page=&limit=` | `https://myanimelist.net/topmanga.php` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/top/people?page=&limit=` | `https://myanimelist.net/people.php` (native `limit=` pagination, 50/page) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/top/characters?page=&limit=` | `https://myanimelist.net/character.php` (native `limit=` pagination, 50/page) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/characters?q=&page=&limit=` | `https://myanimelist.net/character.php?q=` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/characters/:id` | `https://myanimelist.net/character/:id` | `characters`, `cache_entries` | 6 h |
| GET | `/v1/characters/:id/full` | same detail URL, combines detail + anime + manga + voices | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/characters/:id/anime` | same detail URL (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/characters/:id/manga` | same detail URL (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/characters/:id/voices` | same detail URL (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/characters/:id/pictures` | `https://myanimelist.net/character/:id/x/pics` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/producers?q=` | `https://myanimelist.net/anime/producer`, plus the companies of the stored anime (`q` filtered locally) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/producers/:id` | `https://myanimelist.net/anime/producer/:id` | `producers`, `cache_entries` | 6 h |
| GET | `/v1/producers/:id/full` | same detail URL, richer parse | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/producers/:id/external` | same route as `full` (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/clubs?page=` | `https://myanimelist.net/clubs.php` (no search — see the note on club search) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/clubs/:id` | `https://myanimelist.net/clubs.php?cid=:id` | `clubs`, `cache_entries` | 6 h |
| GET | `/v1/clubs/:id/staff` | same detail route (derived field, no new fetch) | `clubs`, `cache_entries` | 6 h |
| GET | `/v1/clubs/:id/relations` | the club's own detail page (its own fetch, separate cache) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/clubs/:id/members?page=` | `https://myanimelist.net/clubs.php?id=:id&action=view&t=members` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people?q=&page=` | `https://myanimelist.net/people.php?q=` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people/:id` | `https://myanimelist.net/people/:id` | `people`, `cache_entries` | 6 h |
| GET | `/v1/people/:id/full` | same detail URL, combines detail + anime + manga + voices | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people/:id/anime` | same detail URL (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people/:id/manga` | same detail URL (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people/:id/voices` | same detail URL (derived field, no new fetch) | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people/:id/pictures` | `https://myanimelist.net/people/:id/x/pics` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/people/:id/news` | `https://myanimelist.net/people/:id/x/news` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/watch/episodes` | `https://myanimelist.net/watch/episode` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/watch/episodes/popular` | `https://myanimelist.net/watch/episode/popular` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/watch/promos?page=` | `https://myanimelist.net/watch/promotion?p=page` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/watch/promos/popular` | `https://myanimelist.net/watch/promotion/popular` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/recommendations/anime` | `https://myanimelist.net/recommendations.php?s=recentrecs&t=anime` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/recommendations/manga` | `https://myanimelist.net/recommendations.php?s=recentrecs&t=manga` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/reviews/anime` | `https://myanimelist.net/reviews.php?t=anime` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/reviews/manga` | `https://myanimelist.net/reviews.php?t=manga` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/magazines` | `https://myanimelist.net/manga/magazine` | `catalog_lists`, `cache_entries` | 6 h |
| GET | `/v1/schedules?filter=&format=` | `https://myanimelist.net/anime/season/schedule`; the hours from the stored `anime` rows, no fetch | `catalog_lists`, `cache_entries`, `anime` | 6 h |

`page` starts at 1 and goes up to 1000; `limit` is 1–300 (default 100) on the user lists, which paginate over D1, and 1–50 on four searches and the four rankings since 2026-12-24 (see "`limit`, types and a maximum score"); on every other route it is a 400 `UNSUPPORTED_PARAMETER`. Usernames accept only alphanumeric ASCII, `_` and `-`, up to 32 characters. Numeric IDs (anime/manga/character/producer/club) must be positive integers (400 otherwise). `:season` accepts `winter`/`spring`/`summer`/`fall`. Every response includes `meta`; errors include `error.code` and `requestId`.

**Query param validation (2026-07-30) — contract change.** Previously, a parameter a route did not implement was accepted and ignored: `?limit=5`, `?sfw`, `?sort=asc` and `?min_score=8` answered 200 with no effect at all, which is the kind of divergence a consumer has no way to detect. Now each route declares what it accepts in `src/http/query-contract.ts` and a middleware per route pattern refuses the rest, with two distinct codes: `UNKNOWN_PARAMETER` (a name that does not exist anywhere) and `UNSUPPORTED_PARAMETER` (exists in Jikan v4, not honored here — the message says why and points at the substitute). The distinction is the point: someone porting needs to know whether they got the name wrong or the feature does not exist.

**Fix of 2026-08-26 to that same promise of "pointing at the substitute":** the `sfw` message told you to use `"genres_exclude" or "rating"`, and `genres_exclude` is itself an entry in `UNSUPPORTED_PARAMS` — that is, the substitute on offer also answers 400, and following the advice cost a request to reach the same wall. It now points only at `rating`, with the caveat that it applies **only to anime search** (`manga.php` has no rating field; `buildTitleSearchParams` refuses `rating` outside anime). The test `never recommends a parameter that is itself refused` sweeps every message in the table and fails if any of them quotes a parameter the table itself refuses — the regression no longer depends on someone noticing.

**Fix of 2026-12-22 — 14 of Jikan's names were reported as typos.** Compared with Jikan's own OpenAPI file (`jikan-rest`, `storage/api-docs/api-docs.json`, commit `23bcaca`), 26 routes answered `UNKNOWN_PARAMETER` for a parameter Jikan has there. Six of them gained `page` (see "Lists that stopped at the first page"). The other 20 now answer `UNSUPPORTED_PARAMETER` with a reason, from `UNSUPPORTED_ON_ROUTE` in `src/http/query-contract.ts`. It is a table by route because the same name works elsewhere (`type`, `page`, `order_by`) or is a typo there. The README lists it, a test compares the two, and `openapi.json` has it on each operation as `x-unsupported-parameters`. No filter was added: `type`/`rating` on the rankings and `status` on the user lists are refused as "not supported yet".

**Fix of the same day — some invalid values dropped the filter.** All of these answered `200`, most of them unfiltered, and are now `400 INVALID_FILTER`: a date its month does not have (`2020-02-30`; MAL drops a filter with one without a word), a name every JavaScript object has (`type=constructor`, also `status`, `rating` and `order_by`), and an id `Number.parseInt` read in part (`genres=1abc` and `1.5` were genre 1; the same for `magazines`). `?constructor=1` is `UNKNOWN_PARAMETER`; its message used to carry the source of a function.

`page` and `limit` stopped being silently corrected: `?page=0`, `?page=abc`, `?page=-5`, `?page=1.5` and `?page=1e9` become 400 `INVALID_PAGE` (the old `parseInt` read all of them as page 1, `1e9` included), and `?limit=99999` becomes a 400 instead of becoming 300. The 1000-page ceiling exists because each distinct number **fires a real request to MAL and writes a cache row** — measured at 1.5 s to 8.6 s for `?page=200`.

The table's coverage does not depend on discipline: `tests/routes/query-contract.test.ts` enumerates `app.routes` and fails if any GET route has no entry. A catch-all on `/v1/*` would not do — Hono composes middleware in registration order rather than letting the specific one override the generic, so the generic would reject `?q=` before the route that accepts it ran.

**`meta.pagination` on every paginated route (2026-07-30)**: `{ page, limit, count, total, hasNextPage }`. Before, only the user lists had it, and the other 17 returned a bare array — the consumer had to request the next page and see whether it came back empty. `total` is a number only on the user lists, which are counted in D1; elsewhere it is `null`, because the MAL page prints no total anywhere and deriving one from `lastVisiblePage × perPage` would be an invented number. `hasNextPage` comes from "the page came back at that family's native size" — cheap, and never costs the extra request that checking would.

**`genres/anime` and `genres/manga` started serving again on 2026-07-30, by changing the source.** The earlier block (500) was in the *sidebar* of the genre browse page (`/anime/genre/1/Action`), which MAL delivers truncated to ~12 items for requests coming from Cloudflare's network. The complete taxonomy is in the "Content Filter" block of the search page (`anime.php?cat=genre`), which does **not** suffer the reduction — verified by running the Worker on Cloudflare's real edge (`wrangler dev --remote`, config `jikan-edge-remote` in `.claude/launch.json`): 78 entries for anime and 79 for manga, `meta.stale: false`. The original symptom is still recorded in [docs/results/2026-07-26-genre-taxonomy-cloudflare-network-block.md](results/2026-07-26-genre-taxonomy-cloudflare-network-block.md).

The new source is richer than the old one, so the payload changed shape: each entry is now `{ malId, name, url, count, type }`, where `count` is the number of titles in that genre and `type` is MAL's category — `genres`, `explicit_genres`, `themes` or `demographics` (the same four as Jikan). `?filter=` accepts exactly those four values and filters the already-cached list (400 `INVALID_FILTER` for anything else). The order is the document's: category by category, alphabetical within each. The parser refuses the document if an entire category is missing or if fewer than 40 entries come back — the same "do not cache a partial taxonomy as complete" rule, now anchored on four signals instead of one.

**Content parity batch (2026-07-30) — contract changes.** A paired comparison against `api.jikan.moe/v4`: no route broken (all 98 answered 200), but the data came out impoverished or mislabeled. What changed:

- `genres`/`themes`/`demographics`/`studios`/`authors`/`producers`/`licensors` stopped being `string[]` and became `[{ malId, name, url }]`. The id was always in the href the parser took only the text from (`<a href="/anime/genre/1/Action">`). This closed a broken loop inside the API itself: `?genres=1` accepts an id, but no response returned one.
- `serialization` (string) became `serializations` (array) — a manga runs in more than one magazine.
- `aired`/`published` became `{ from, to, string }`, with a date only when the page gives day, month and year. Berserk is `"Aug 25, 1989 to ?"`, so `to` is `null` rather than invented. **Without** Jikan's `prop.from.{day,month,year}`, which is redundant with `from`.
- **`/v1/manga?q=` returns `volumes`, not `episodes`** — and this was not a dead field: the middle column of the manga results table is the **volume** count. Fullmetal Alchemist returned `episodes: 27`, and 27 is its volume count (chapters are 116). Right number, wrong label. `SearchEntry` became `AnimeSearchEntry`/`MangaSearchEntry` with their own cache versions.
- Added: `url` (canonical, with slug, via `og:url` — present on all seven detail pages; club and profile only have `og:url`, no `<link rel=canonical>`), `scoredBy`, `season`, `year`, `airing`/`publishing`, `broadcast`, `background`, `titleSynonyms` and `trailer`.
- `imageUrl` became the original on every route. 31 routes served the thumbnail MAL embeds in its own tables — 2,134 bytes where the same path has 56,653. The normalization lives in exactly one place (`imageFrom`, in `html.ts`); `pictures.parser.ts` stays out on purpose, because there `thumbnailUrl` is a field of its own.
- Added `images: { small, medium, large }` **only on the four details** for anime, manga, character and person. The CDN variants are **not uniform** — measured with two samples per type: anime and manga have `t` and `l`; a character has only `t` (the `l` is a 404); a person has only `l` (the `t` is a 404); a producer logo and a club image have none. Where none exists, the field is `null`, never a derived URL that breaks.
- Synopsis, `about` and `moreinfo` preserve paragraphs. `decodeHtml` replaced every tag with a space, so MAL's `<br>` became a space and the synopsis came out as a wall of text (Cowboy Bebop: 1,027 characters, zero breaks). Long fields moved to `richText`. In the same batch, the named-entity table gained what it lacked (`&mdash;` leaked raw in `/v1/anime/5114` and `/v1/manga/2`) and the **order** was fixed: tags are stripped **before** decoding, otherwise a user-written `&lt;b&gt;` became a real tag and got swallowed.
- New search filters: `sort=asc|desc`, `letter`, `min_score` (alias of `score`), `start_date`/`end_date` (`YYYY-MM-DD`) and `magazines` (manga only).

**`genres_exclude` was published and withdrawn on the same day — and the reason matters more than the filter.** The first probe compared only the **count**: `genre[]=12` returned 17 results and `genre[]=12&gx=1` returned 20, so I took it as confirmed that `gx` inverted the selection. Comparing the **ids**, 16 of the 18 results from `gx=1` are exactly the same entries as the list without inversion — MAL is ignoring the flag. Excluding a genre reliably would require filtering after the fetch, which would break the page size the route reports. It now answers 400 `UNSUPPORTED_PARAMETER` with that evidence in the message. The same investigation took down `producers`: the `p=` field exists on the page, but searching "gundam" with and without it returns the same set. **Both verdicts were wrong and both filters are served since 2026-12-24; see "Filters that were refused by mistake".**

**Multiple `genres` is AND, not OR** — MAL's behavior, not our choice: for "love", genre 12 returns 16 results and 49 returns 3, but the two together return **zero**. An entry has to carry every id passed.

**`magazines` (manga only) uses `mid=` and accepts a single id**: "berserk" alone returns 50 results; with `mid=2` (Young Animal) it returns the 2 that actually run there.

**`order_by` went from 3 to 9 values**, each code checked against the result rather than against the legacy Jikan table: `start_date`, `score`, `episodes`/`volumes`, `end_date`, `type`, `members`, `rating`, `mal_id`. **`title` was left out on purpose** — code 0 returns the same order in both directions and it is not alphabetical, meaning MAL ignores it, and offering it would be a sort that does not sort.
- **`start_date`/`end_date` (2026-07-30, correcting a wrong verdict from the same day).** The first probe concluded "does not filter" and the parameter was even published as `UNSUPPORTED_PARAMETER`. **The probe was the thing that was wrong**: I ran it with an empty `q=`, which returns the default alphabetical dump, and I did not check the semantics of the result. Reading the search's real form, the fields exist and are six selects — `sm`/`sd`/`sy` and `em`/`ed`/`ey`, in **month, day, year** order. Redone with `q=naruto` and comparing id sets: `sy=2015&sm=1&sd=1` returns 50 results of which only 8 were in the unfiltered list, and the premiere dates check out in the detail (Aug/2015, Jul/2016, Apr/2017). `ey=2005&em=12&ed=31` returns only titles from 2003 to 2005. **One edge worth knowing**: an entry whose date MAL does not have (`Aired: Not available`) is **included** by either bound, not excluded — it was the only out-of-range result in both probes, and it is the source's behavior. **`genres_exclude` does not coexist with `genres`**: `gx=1` inverts the sense of every `genre[]` in the request rather than adding an exclusion — `genre[]=12` gives 17 results and `genre[]=12&gx=1` gives 20 disjoint ones — so passing both is a contradiction and is refused.

**`?filter=` on `top/anime` and `top/manga` (2026-07-30)**, mapped to MAL's `type=`. **The vocabulary differs between the two media, and this was measured, not deduced by symmetry**: anime accepts Jikan's four (`airing`, `upcoming`, `bypopularity`, `favorite`) and each one changes the top entry; manga accepts **only `bypopularity` and `favorite`** — comparing id sets, `publishing` and `upcoming` return exactly the same list as the unfiltered page (50 of 50 identical), because `topmanga.php` has no such tabs. Jikan lists all four for manga; two of them do nothing there. An invalid value is a 400 `INVALID_FILTER` with that medium's accepted list. **The validation is ours out of necessity**: MAL silently ignores an unknown `type=` and serves the unfiltered list with a 200, so passing the raw value through would turn `?filter=bogus` into a wrong list that looks right. The filter goes into the cache key.

**`rank`, `aired` and `published` on the rankings (2026-12-24, #71).** The four routes answer `rank`, the number MAL prints in the row's first cell, so with `?filter=` it is the position in that list and not the detail's `rank`. `top/anime` gained `aired` and `top/manga` gained `published`, `{ from, to, string }` like the detail's. The line on the page has a month at most, so `from`/`to` are `"1998-04"`, `"1998"` or `null`, the partial dates search and seasons already use. Shapes seen in 450 rows of nine pages: `Apr 1998 - Apr 1999`, `Aug 1989 -`, `2001 - 2001`, `2001 - Sep 2003`, `2027 -` and `-`. **`startDate` still holds the whole line, on purpose**: it is not a date, but apps read it as it is, and the right dates have their own field. A copy saved before this change and served while MAL is down lacks the new fields until the next refresh.

**`favorites` on `top/anime` and `top/manga` (2026-12-27, #80).** The last line of a row is `2,756,624 members` on every tab but `?type=favorite`, which prints `258,420 favorites` in its place (all 50 rows of the first page, anime and manga). The parsers took the number without reading the word, so `?filter=favorite` answered favorites in `members`. Now the word decides: `favorites` on that tab with `members: null`, the opposite on the others, and both `null` for a word not seen before. A copy saved before this change and served while MAL is down has the number moved as it is read (`withFavorites`), because there it was wrong and not just missing.

**Fix of 2026-12-22 — `type` was cut to its first word.** `Light Novel (6 vols)` gave `Light` and `TV Special (1 eps)` gave `TV`. The type is now everything before the parenthesis: 10 `Light Novel` on the first page of `top/manga` and 3 `TV Special` on that of `top/anime`, the detail routes' own words.

**A deliberate divergence, not a gap**: `duration` keeps MAL's punctuation (`"24 min. per ep."`, against Jikan's `"24 min per ep"`) — it is what the page says, and this API reports the source rather than tidying it.

Known simplifications: `top/anime`, `top/manga`, `top/people`, `seasons/*` return lean fields (`AnimeListEntry`/`MangaListEntry`/`TopPersonEntry`), not the full detail — use `/v1/anime/:id`/`/v1/manga/:id`/`/v1/people/:id` for that. `character`/`producer`/`club` return basic metadata (name, image, favorites, etc.), without related lists of anime/manga/members/voice roles.

`GET /v1/top/people?page=` (implemented 2026-07-26) uses `people.php` without a query — the same URL whose search attempt (`?q=`) is already documented, but without `q=` it becomes the real "People" ranking by favorites (the same `ranking-list` class used by `top/anime`/`top/manga`), with native pagination via `limit=` (not `show=`, which is only used by the search). It closes the People group (7/7 routes of the Jikan inventory).

`GET /v1/top/characters?page=` (implemented 2026-07-26) follows the same pattern: `character.php` without `q=` is the real "Characters" ranking by favorites, with two extra columns (`animeography`/`mangaography`) listing the works the character appears in — each as `{malId, title}`, without image or role (that already exists in detail via `/v1/characters/:id/anime`). Native pagination via `limit=`, 50/page.

**`/v1/top/reviews` was not implemented — a deliberate decision, not a gap**: MAL has no mechanism whatsoever for ranking reviews by helpfulness/votes. `reviews.php` (used by `/v1/reviews/anime`/`/v1/reviews/manga`) has only one mode, ordered by publication date, with sentiment filters (Recommended/Mixed/Not Recommended) but no "sort by helpful" or equivalent — confirmed by inspecting the page's real filter form, which carries no alternative ordering parameter. Beyond that, the exposed date field (`class="update_at"`) has day granularity only (e.g. "Jul 26, 2026", repeated across several reviews from the same day), so it would not even be possible to reliably interleave the anime and manga feeds to simulate a unified route. Implementing `/v1/top/reviews` today would in practice be a redundant alias of `/v1/reviews/anime`/`/v1/reviews/manga` pretending to be a route with different semantics — the decision is not to do that until there is evidence of a real ranking mechanism.

The project is on the Workers Paid plan (upgraded 2026-07-26) — Free's 10ms CPU ceiling no longer applies. `/v1/people/:id` (a real 1.25MB page) was implemented after the upgrade.

`watch/episodes` and `watch/promos` have no manga equivalent (MAL has no manga video page). `recommendations/*` and `reviews/*` serve MAL's "most recent" list and take `?page=` since 2026-07-27. `schedules` reuses the same parser as `seasons/now` (the same card structure on MAL) and has been grouped by weekday since the same day — see below.

`anime`/`manga` (search) accept `q` (1-100 characters, MAL's own limit; 1-64 until 2026-12-24) and, since 2026-07-27, **server-side filters verified one by one against MAL's real behavior**: `type` (anime: tv/ova/movie/special/ona/music; manga: manga/novel/lightnovel/oneshot/doujin/manhwa/manhua), `status` (airing|publishing/complete/upcoming), `rating` (anime only: g/pg/pg13/r17/r/rx), `score` (minimum, integer 1-10), `genres` (comma-separated ids, becomes a repeated `genre[]=`) and `order_by` (score/episodes|volumes/type — the column codes from the real sort links on the results table; always descending). Searching **by filters alone, without `q`, is valid** (e.g. `?genres=1&score=9`); `q` is only required when there is no filter at all (otherwise it would be a catalog dump). An invalid filter value → 400 `INVALID_FILTER` with the list of accepted values. `page` maps to MAL's native `show` parameter (`show = (page-1)*50`). **Superseded on 2026-10-11**: this paragraph used to say that a query with no real results falls back to popular titles. Measured that day, MAL answers it with a 404 and "No titles that matched your query were found.", which this API passed on as `404 NOT_FOUND` — it is now `200` with `data: []`. The vocabularies and the short-query rule changed the same day; see the 2026-10-11 section below.

**Fix of 2026-08-27 — `?genres=` on its own returned an empty list, for anime and manga, for every id.** `/v1/anime?genres=1` answered 200 with `data: []` even though Action has 5012 titles by our own `/v1/genres/anime`. The cause is a redirect: when a single genre is the whole request, `anime.php?q=&genre[]=1` answers **301 → `/anime/genre/1/Action`**, the genre browse page, whose markup has none of the result rows the search parser looks for — and the parser returns `[]` instead of failing. **Only page 1 broke**: from page 2 on the URL carries `show=`, and any second parameter is enough to suppress the 301 (confirmed in production: `?genres=1` → 0 items, `?genres=1&page=2` → 50). The same holds for manga (`manga.php?q=&genre[]=1` → `/manga/genre/1/Action`).

Two things changed, because two were wrong. **The URL** now carries the `cat` field (`cat=anime`/`cat=manga`) — which is not a trick: it is an `<input type="hidden" name="cat">` from MAL's own search form that we were failing to send. Verified as neutral for the searches that already worked (same set and same order for `q=naruto`, `?type=tv`, `?score=8`, `?genre[]=1&o=3` and in the no-match query fallback; the ordering difference that showed up in one round reproduces between two identical calls *without* the field — it is MAL jitter). **The marker required on the fetch** was `filterByType`, which the genre page also contains — it has a type filter of its own — so the wrong page passed the guard. It is now the `<title>` (`Search Anime - MyAnimeList.net`/`Search Manga - MyAnimeList.net`), present even when the search legitimately found nothing, and absent from the genre page; a wrong page now gives a 502 `UPSTREAM_SUSPICIOUS` instead of a plausible wrong response. `ANIME_SEARCH_PARSER_VERSION`/`MANGA_SEARCH_PARSER_VERSION` went to `v2` — without the bump, the already-stored empty lists would keep being served until the TTL expired. Character and person search were **not** touched: their form also has `cat` (`character`/`person`), but they do not redirect, so sending it would be cache churn with no behavior change. Semantics checked, not just the status: all 50 items of `?genres=1` have Action in their detail, `?genres=10` returns Fantasy, and pages 1 and 2 are disjoint.

**Fix of 2026-12-22 — `synopsis` was `null` when it was short.** The parser read up to the "read more" link, which MAL only adds to a synopsis it cut (about 200 characters). One it printed whole gave `null`, and on the last row of the page ran on through the type, dates and members to the pager. It now reads to the end of its own `<div>`, and drops the closing `...` only when the link is there. Search `road of`: 15 of 50 `null` before, 1 after (22313, which has no synopsis), and the 34 cut ones identical.

**Fix of 2026-09-14 ([issue #16](https://github.com/LucasHenriqueDiniz/jikan-edge/issues/16)) — an exact-title search returned `502 UPSTREAM_SUSPICIOUS`.** `GET /v1/anime?q=Lv999+no+Murabito&order_by=start_date&sort=desc` answered 502, while dropping part of the title (`q=Lv999`) worked and listed that very entry. **Root cause**: MAL 303-redirects an exact-title search to the entity's detail page (`anime.php?q=Lv999 no Murabito` → `/anime/62322/Lv999_no_Murabito`); `MalClient` follows the redirect, and the detail page has none of the search markup — so the `<title>` marker guard from the 2026-08-27 fix rejected it. **Confirmed on the real edge** (`wrangler dev --remote`): the `order_by`-only trigger the reporter saw is a Cloudflare-network quirk — from the edge, the plain exact search returns a 200 results page, but adding `o=`/`w=` makes MAL 303 to the detail page. From an ordinary network both variants 303. Manga behaves identically (`manga.php?q=Sun-Ken Rock` → `/manga/8848`; `Oyasumi Punpun` → `/manga/4632`) — ambiguous multi-title queries like `Berserk` simply do not redirect.

**What changed**: search now routes on the **post-redirect landing URL** (`SourceMetadata.finalUrl`, recorded by `MalClient` after following redirects) rather than the title string. A landing on `/{type}/{id}` is an exact match → the detail body already in hand is parsed with `parseAnimeDetail`/`parseMangaDetail` and mapped to a **one-entry** `SearchEntry` (anime carries `episodes`, manga `volumes`), no second fetch. A landing on `{type}.php` is a results page → parsed as before, **and still gated by the `<title>` marker as a content check**, so a wrong body served at the search URL (the genre-browse page) is still refused with 502 — the 2026-08-27 protection is kept, not dropped. Anything else (e.g. a `/anime/genre/...` redirect) is 502. A detail page that the parser cannot read degrades to 502 `UPSTREAM_SUSPICIOUS` rather than leaking a 500. **No `PARSER_VERSION` bump**: 502s were never cached and the shape of normal results is unchanged, so no stored row needs invalidating.

**Two follow-ups from that same batch (independent of #16, but surfaced by it):** (1) `parseMangaDetail` threw `invalid_manga_detail` on a manga with a distinct English title — MAL embeds it *inside* the h1 name span (`<span itemprop="name">Oyasumi Punpun<br><span class="title-english">Goodnight Punpun</span>`), and the title regex required `</span>` right after the name, so the `<br>` matched nothing and the empty title failed the schema. The direct `/v1/manga/4632` route hit the same 500. The regex now stops at the first tag; a byte-real fixture (`tests/fixtures/manga/detail-english-title.html`) covers it, and titles without an embedded English name parse identically (no `MANGA_PARSER_VERSION` bump). (2) A `ParserError` reaching the HTTP layer now maps to 502 `UPSTREAM_SUSPICIOUS` centrally in `errorResponse`, not a raw 500 — the detail services called their parsers with no guard (unlike the search route), so a too-strict parser leaked a 500. Logged under `parser_error` so a genuine parser bug stays observable.

Pagination added 2026-07-27: `reviews/anime|manga?page=` (MAL's native `p=` parameter, 50/page) and `recommendations/anime|manga?page=` (native `show=` parameter, 100/page). `magazines?q=` filters locally over the already-cached full directory (the same pattern as `producers?q=`).

**Fix of 2026-12-22 — magazines with parentheses in the name were missing.** The pattern took the first parenthesis as the title count, so `Shounen Jump (Weekly) (830)` did not match: 1,462 of the 1,503 links on MAL's page. The count is now the last pair of parentheses, with or without a thousands separator: 1,503. The `url` of those magazines keeps the parentheses (`…/83/Shounen_Jump_(Weekly)`), where MAL's own link has `Shounen_Jump_Weekly`; MAL answers `200` to it. `producers?q=` had the same pattern and got the same change, with no effect on today's directory (931 of 931 before and after).

**Fix of 2026-12-22 — recommendations with very long titles were dropped.** The parser looked for each side's title within 1,500 characters of its anchor. MAL prints the name four times before the `<strong>` that holds it, so a very long one (anime 63431, at 1,605) fell outside and the card was discarded: 98 of the 100 cards on page 2 of the anime feed, which also turned `hasNextPage` into `false`. Each side now runs from its own anchor to what follows it, the other anchor or the comment: 100 of 100. `/v1/users/:username/recommendations` reads the same parser.

**Fix of 2026-12-22 — recommendation images were thumbnails.** These pages embed `…/142748t.jpg`, MAL's small copy, and all 200 images of a page came out like that. The `t` is dropped in this parser only: `originalImage` serves every route, where a name ending in `t` could mean something else.

**Fix of 2026-07-30 to that prose**: the 50/page holds for the **global** list (`reviews.php`). The **per-title** reviews page (`/{type}/:id/x/reviews`) serves **20** — measured against `anime/1/x/reviews`, which carries 20 `review-element` blocks. The distinction started to matter when `meta.pagination` arrived: computing `hasNextPage` with 50 would make the field wrong on every title review page. Each family's page size is now an exported constant in `src/source/mal-urls.ts`, alongside the URL builders that already carried them in their arithmetic — and the two routes that use `?p=` (`clubs.php` and per-title reviews) carried no number at all, which is why they were measured: 50 and 20.

**`/v1/schedules` changed its contract on 2026-07-27**: without `filter`, it returns an object grouped by day (`{monday: [...], ..., sunday: [...], other: [...], unknown: [...]}` — the same nine groups as MAL's real page); with `?filter=monday` (or any day/other/unknown), it returns only that day's list. The previous flattened format was discontinued — it was a subset without the day information, which is the point of the route.

**A season MyAnimeList has not opened answers `200` with `data: []` (2026-12-22).** MAL has no page for it and answers `303` to `/anime/season` (checked on `2027/fall` and `2030/winter`; `2027/winter`, `spring` and `summer` answered `200`). The client follows the redirect, and the current season's page carries the same marker, so its 94 titles were served and cached as the season asked for. `seasonByYear` now compares `metadata.finalUrl` with the path it asked for (`landedOnAnotherPath`). A redirect to a page that is not a season page still fails on the marker. `SEASON_PARSER_VERSION` → `season-html-v4`.

**`score` and `startDate` on the season cards (2026-12-22).** The two are read from hidden fields MAL keeps for sorting the cards in the browser, where a value it does not have is written as zeros. An unscored title came out as `score: 0` (all 434 of `/anime/season/later`, 34 of `/anime/season/schedule`) and dates as `"20271000"` or `"00000000"`. `score` is now `null` there, and `startDate` is written the way search writes it: `2027-01-13`, `2027-10` when MAL has no day (7 of the upcoming titles), `2027` when it has no month (143), `null` when it has nothing (284). It applies to `seasons/now`, `seasons/upcoming`, `seasons/:year/:season` and `schedules`. The rankings keep MAL's own text (`Sep 2023 - Mar 2024`), which is a period, not a date. Fixture: `tests/fixtures/anime/season-upcoming-real.html`. `SEASON_PARSER_VERSION` → `season-html-v5` and `SCHEDULE_PARSER_VERSION` → `schedule-html-v5`.

**Fix of 2026-08-27 — `type` was `null` on every season entry.** The 891 entries of `seasons/now`, `seasons/upcoming` and `seasons/:year/:season`, plus the 130 of `schedules`, promised a field the parser filled with a literal `null` (`type: null` written in the code). The data was always on the page: each card carries its own medium in its class list, next to the `js-anime-type-all` they all have — `class="... js-seasonal-anime js-anime-type-all js-anime-type-5"`.

**The obvious anchor would be the wrong one.** The season page groups the cards under `<div class="anime-header">TV (New)</div>`, `ONA`, `Movie` and so on, and reading the header looks equivalent — but the `schedules` page reuses exactly the same cards under **weekday** headers, so there the header would say "Monday". The card's own class is the only source that works on both.

**The ids were resolved against three detail pages each, not deduced from the headers** — and that matters in two cases: `9` sits under a header that says "Special" but is `TV Special` in the detail, and `0` is MAL's own `Unknown` (61 of the 415 upcoming entries), not a parse failure. Map: `0` Unknown, `1` TV, `2` OVA, `3` Movie, `4` Special, `5` ONA, `9` TV Special. An id outside the table stays `null` rather than becoming an invented label. Checked live: 1,021 entries, zero `null`, and a sample of each type matches the `type` from the same anime's detail route. `SEASON_PARSER_VERSION` → `season-html-v2` and `SCHEDULE_PARSER_VERSION` → `schedule-html-v4`. New fixture `tests/fixtures/anime/season-now-real.html` with byte-for-byte real cards (including the `kids` and `r18` variants, which put extra classes before the type) under deliberately misleading headers — the old synthetic fixture has no `js-anime-type-all`, no header and none of those variants, so a parser reading the header would pass it.

`relations`/`external`/`streaming` are derived from the same detail page already fetched — they make no additional fetch, they just project a field of the already-cached `AnimeDetail`/`MangaDetail` (and trigger the same cache/refresh flow if it has not been fetched yet). Relations are returned in a simplified format (a flat list, not grouped by type). They come from two layouts on the same page — a few cover tiles and an `entries-table` under them — and until 2026-10-11 only the tiles were read (One Piece: 2 of 94).

**External links are completed or dropped, never passed through broken (2026-11-16).** MAL stores the "Available At"/"Resources" links as users typed them and writes them into the `href` unchecked. Most are absolute; some are a bare host (`href="mahouritsu.com"` on `39948`, `www.ctv.co.jp/nyandafull/` on `24845`), which a browser resolves against MAL's own page, so the link is dead on MAL too; a few are not a URL at all (a Japanese title as the href on `32816`, `http:// https://baike.baidu.com/…` on `44156`). Every item has to pass `z.string().url()`, so one such link turned the whole detail into `502 UPSTREAM_SUSPICIOUS`, and with it `/full`, `/external`, `/relations`, `/streaming` and `/themes`. One day of production traffic (2026-11-16 UTC) had 96 of those parser errors, on 22 anime, and no other kind of parser error; the extractor and the schema had not changed since the first release, so these titles had most likely failed all along. `externalUrl` (in `html.ts`) completes a bare host with `https://` — MAL gives no scheme, so the scheme is this API's choice — and drops what cannot be completed; an absolute URL is left exactly as written. The manga detail uses the same extractor and gets the same behaviour. **No parser-version bump**: the output only changes for pages that used to fail, and a 502 is never cached (checked: anime `1` and `21` and manga `4632` parse to identical objects before and after the change). Measured on `wrangler dev --remote`: all 22 answer `200`, and `502` again with the change reverted (checked on `39948` and `38778`). Not changed: the producer page's own extractor (`producer-full.parser.ts`) validates its links the same way, but no producer failed; and an entity left inside an href (`&#039;` in 39948's Wikipedia link) still passes through as written.

**`/v1/anime/:id/streaming` can return empty in production even when the page has real data** — it is confirmed that the streaming-availability widget (JSON embedded in `data-raw`) is present on a direct fetch and absent on a fetch through Cloudflare's network for the same anime at the same moment. Unlike the genres bug, this is plausibly expected: streaming availability is geo-restricted content by nature, and Cloudflare's network is probably detected in a different region by MAL. Not investigated in depth — low priority.

`characters`/`staff` come from the `/anime/:id/x/characters` page (or `/manga/:id/x/characters`) — **an important note**: that MAL route requires a non-empty slug segment in the URL (`/anime/{id}/{any-text}/characters`); omitting the slug returns a much smaller page without the characters/staff tables. Only the `id` matters for MAL's routing, so we use a fixed slug (`x`). `staff` is derived from the same characters page (no new fetch); manga has no `staff` (the equivalent is already covered by `authors` in the detail).

**Real bug fixed (2026-08-10): the Staff section was cut at a fixed 80 KB ceiling.** Confirmed live against One Piece (543 KB of staff, with no intermediate heading at all): the cut extracted 80 of the 542 real members — ~85% lost silently, with no error. The same class of error already fixed before in `backgroundSection`/`statisticsUrl` (a fixed byte window instead of cutting at the next real heading or at the end of the document). `CHARACTERS_STAFF_PARSER_VERSION` went from v2 to v3.

**`MAX_UPSTREAM_BYTES` rose from 2 to 5 MiB (2026-08-27) — the 2 MiB cut took down whole long-running series, with a 502.** Seven titles answered `502 UPSTREAM_SUSPICIOUS` on `/characters` **and** `/staff`, because both routes read the same page: One Piece (9.88 MB), Detective Conan (7.26), Naruto Shippuden (4.22), Pokémon (3.54), Bleach (3.04), Fairy Tail (2.54), Naruto (2.31). It was not a regression — neither row (`catalog:anime:21`/`:20`) had ever existed among the 106 `characters-staff` rows in D1, so there was never even a stale copy to serve. A side consequence: the 2026-08-10 staff fix above was validated against HTML downloaded **outside** the Worker, so in production it never actually ran on the very title that motivated it.

The cost of allowing those documents was **measured, not estimated**, with the real parsers over the real pages (8 documents, 0.87 to 9.88 MB): the parse is **linear at ~8.8 ms/MB** (no quadratic blowup in the regex passes) and the largest real page costs 85 ms and ~20 MB of heap — against ceilings of 30 s of CPU and 128 MB. The bottleneck is the **fetch**: 1.5 to 2.0 s for 2-3.5 MB, but 6.4 to 8.2 s for One Piece's 9.88 MB, against a `SOURCE_TIMEOUT_MS` of 8 s. Hence 5 MiB and no more: it covers five of the seven with wide timeout headroom, and leaves One Piece and Conan to a separate timeout change (which is a global knob, with a blast radius across every route — and `timeout` is still retried once in `mal-client.ts`, so an overrun costs ~16 s before the 504).

**Second stage (2026-08-27): a per-call fetch budget unblocks One Piece and Detective Conan.** The two that were left fit in neither 5 MiB nor 8 s. Rather than loosening the global limits for all 96 routes — where a runaway document would then go unnoticed everywhere — `MalClient.getHtml` accepts an optional third argument `{ timeoutMs, maxBytes }` and only the characters page fetch uses it (`CHARACTER_PAGE_BUDGET` in `src/source/fetch-policy.ts`: 20 s / 16 MiB). The global defaults stay at 8 s / 5 MiB.

The platform limits were **checked in Cloudflare's official documentation**, not assumed: an HTTP-triggered Worker **has no wall-clock ceiling** ("no hard limit on duration"), there is no per-subrequest time limit, and time spent waiting on `fetch` **does not count** as CPU time. So a long timeout costs no CPU and hits no duration limit. The only practical ceiling is the 30 s window the runtime gives in-flight requests when Cloudflare updates the runtime (a few times a week).

**That is why `timeout` stopped being retried when the budget is extended.** The retry exists for a transient blip on a short budget; on a generous budget that overran, repeating doubles an already long wait (20 s + 20 s = 40 s, past the 30 s window above) in exchange for a low chance of recovery. `upstream_error` still retries even on the extended budget — that one fails fast (connection refused/reset), so repeating is cheap. 16 MiB is deliberate headroom, not a snug fit around One Piece: the lesson of this whole investigation is that a tight ceiling turns normal source growth into a hard 502 on the day it is crossed.

The lock lease follows the budget (`refreshLeaseSecondsFor`, 50 s), for the same reason as `listRefreshLeaseSeconds`: a lease expiring mid-refresh lets a second request read the lock as abandoned and start a redundant 10 MB download in parallel.

**A method note, useful next time:** it was possible to time the real fetch from Cloudflare's edge without instrumenting anything, because the 502 already paid for the whole download. `mal-client.ts` reads `response.text()` **before** comparing the size, and MAL sends no `Content-Length` (a chunked response), so the cheap header check never fires and the 502's own latency was already the time to download the complete document. In other words: until now production was downloading One Piece's 10 MB on every request and throwing it away. Raising the ceiling adds no cost — it stops wasting what was already being paid for.

`statistics`/`pictures`/`news`/`forum` (anime and manga) and `episodes` (anime only) were implemented 2026-07-26, following the same dedicated-fetch + `catalog_lists` pattern. **`episodes` paginates since 2026-10-11** (`?page=`, 100 per page, MAL's `?offset=`); until then it fetched only the first page, because the parameter had not been found. `statistics` reuses the `Watching`/`Reading` and `Plan to Watch`/`Plan to Read` labels as per-medium variants.

`characters/:id/pictures`, `people/:id/pictures` and `people/:id/news` were implemented 2026-07-26, reusing `parsePictures`/`parseNews` unchanged — just a new URL (the same `/x/{resource}` pattern with a fixed slug). Real reconnaissance confirmed that **characters have neither a news page nor a forum on MAL** (`/character/:id/x/news` and any unrecognized sub-path fall back to MAL's generic home page, which accidentally exposes the site-wide "Recent News" sidebar widget — that is not the character's content; confirmed by comparing against a clearly invalid sub-path, which produces the same result) and that **people have no forum** (the same fallback behavior). The real links present on the character/person detail page itself confirm the available surface: a character only links `/featured` and `/pics`; a person only links `/news` and `/pics`. **A duplication note, not a bug**: the person pictures page repeats each `js-picture-gallery` twice in the HTML (visible cell + hover preview) with the same URL; the parser already ignores the second occurrence because it does not match the expected adjacency pattern, so the returned count is the real number of unique images.

**An entry with no pictures answers `200` with `data: []` (2026-12-22).** The marker was `js-picture-gallery`, the class of each picture, and the parser threw on zero pictures, so every anime, manga, character or person without one answered `502`, uncached. The marker is now the section heading (`Pictures</h2>`) for anime, manga and characters, and the "add a picture" link (`go=voiceactor&do=addpic`) for people, whose empty page has a notice and no heading. Both were checked on full and empty pages, and neither is on the detail page. `parsePictures` returns `[]` only when the section is there and no picture file (`/images/anime/7/…`) follows it, so a layout change still fails instead of storing an empty list. No manga without a picture was found to check: its page has the same heading. No parser-version bump: an empty page was never cached, and the other lists do not change.

`GET /v1/users?q=&page=` was implemented 2026-07-26. **MAL behavior worth knowing**: a query that exactly matches a username makes MAL answer with a 303 redirect straight to the profile page (instead of the results list) — `MalClient` already follows redirects automatically, so the parser recognizes both possible shapes (a real list with the "User Search Results" marker, or a single profile page) and always returns a list, with 1 item in the exact-match case. A query with no match at all returns an HTTP 404 from MAL itself ("No users found"); since 2026-10-11 that is `200` with `data: []`, and so is a page past MAL's own offset window, which it answers with a 400. MAL's native pagination in blocks of 24 (`show=24`, `48`, ...).

**Club search is not viable through the public sources this project allows** — reconfirmed on 2026-07-26 with new evidence (the earlier attempt only had the "suspicious response" label, with no root cause). The `?q=` parameter of `clubs.php` performs no server-side filtering at all: a search for "anime" and a search for a nonsense string (`zzzznonexistentclubquery123xyz`) return exactly the same set of clubs (same `cid`s, same order) as the page with no query at all — confirmed by comparing the extracted ID lists. Inspecting the clubs page's own HTML, the real search field (`name="q"`, `v-model="keyword"`) is a Vue component that intercepts Enter (`@keydown.enter.prevent="jump()"`) and dispatches to an incremental search over JS/AJAX — there is no server-side filtering reachable through a simple URL parameter. Following that path would require depending on MAL's internal incremental search endpoint, which the project's rules explicitly forbid (`Do not use... internal endpoints`). It stays blocked until there is a decision to maintain a club index of our own.

`GET /v1/clubs/:id/staff` is derived from the same `ClubDetail` already fetched (the `staff` field, which has existed since the original implementation — no new fetch). `GET /v1/clubs/:id/members?page=` uses a real URL different from the detail's (`clubs.php?id=:id&action=view&t=members`, note the `id` parameter instead of the `cid` used by the detail — confirmed from the real links on the club page itself), with MAL's native pagination in blocks of 36 (`show=36`, `72`, ...). The row structure is identical to `users?q=` (the same `<td align="center"  class="borderClass">` marker), but without the join-date field.

**A club closed to the public answers `403 PRIVATE_CLUB` (2026-12-22).** MAL answers `clubs.php?cid=95005` with `418` and "This club restricts public user access.", and its members page with `200` and "No access". They reached the caller as `503` and `502`. `classifyHtml` reads both notices on `clubs.php` URLs only, ahead of the status checks, as `private` with the reason `restricted_club`; it is not retried and, like a private profile, does not restart the retention clock of a stored copy.

**Contract change in `staff` (2026-08-10)**: the field moved from `string[]` (concatenated as `"Name (Role)"`) to `{ username, url, role }[]`. The regex already captured the original parser's `href="/profile/username"` and threw it away; the concatenated string was also ambiguous if the name or role contained parentheses. `username` comes from the anchor's own text (a MAL username is already URL-safe, with no slug to reconstruct), the same pattern as `ClubMember`. `CLUB_PARSER_VERSION` went from v2 to v3.

`GET /v1/clubs?page=` (the index, implemented 2026-07-26) is the same page used to attempt the search (`clubs.php`), just without the `q` parameter — it returns MAL's default listing, paginated natively with `p=2`, `p=3`, ... (not `show=`, unlike most of the other lists in this project). It contains a fixed "featured" clubs section that repeats in the first positions of several pages — MAL's own behavior, not a parser bug.

**Fix of 2026-12-22 — `members` was `null` for every club with 1,000 members or more.** MAL prints `1,558` and the pattern only took digits. 18 of the 50 clubs on the first page were `null`; none is now.

`GET /v1/producers/:id/full` (implemented 2026-07-26) fetches the same URL as `/v1/producers/:id`, but with a fuller parser that also extracts the description (`about`) and the external links (`external`) from the real page's "Available At" and "Resources" sections. `GET /v1/producers/:id/external` projects only the `external` field of `full` (no new fetch). **A real markup bug on MAL's side, not the parser's**: several hrefs in those sections carry a literal carriage return (`\r`) stuck before the attribute's closing quote (confirmed in the page's raw bytes, e.g. `href="http://pierrot.jp/\r"`); `z.string().url()` validates those URLs as valid anyway (JS's `URL` constructor discards those characters during internal normalization, but does not alter the original string), so without explicit handling the `\r` leaked into the response JSON. The parser now strips `\t`/`\r`/`\n` from the captured URL before validating. Covered by a regression fixture (`tests/fixtures/producers/full-valid.html`, which includes a real CR injected as a byte, not an HTML entity).

`GET /v1/characters?q=&page=` and `GET /v1/people?q=&page=` (implemented 2026-07-26) use `character.php`/`people.php`, confirmed as real server-side search (two real, distinct queries return completely different ID sets — unlike `clubs.php`). Native pagination in blocks of 50 (`show=50`, `100`, ...), the same scheme as `anime?q=`/`manga?q=`. **Zero-result behavior differs between the two**: `character.php` answers a plain HTTP 404 (like user search — no fallback), while `people.php` answers 200 with an explicit "No results returned" marker and an empty table; the people parser recognizes that marker and returns an empty list instead of trying (and failing) to extract rows from a table with no data `<tr>`.

`GET /v1/anime/:id/full` (implemented 2026-07-26) fetches the same URL as `/v1/anime/:id`, with a richer parser that reuses `parseAnimeDetail` and adds `themeSongs.openings`/`themeSongs.endings` (title, artist, episodes) from the page's real "Opening Theme"/"Ending Theme" sections — confirmed with Cowboy Bebop (1 opening, 3 endings) and Naruto (8 openings, 14 endings, a long series with many theme changes). A distinct field from the existing `themes: string[]` (which is MAL's "Themes" genre tag, like "Isekai"/"Military" — a different concept).

**Real bug fixed (2026-08-10): MAL is replacing the theme widget gradually, and the parser only recognized the old format.** Confirmed live: Frieren (100% new format) returned `{ openings: [], endings: [] }`; Fullmetal Alchemist: Brotherhood (mixed format in the same anime) silently lost half its themes. The new format replaces `<span class="theme-song-title">"Title"</span>` with loose text between quotes right after `<span class="theme-song-index">N:</span>`. The parser now tries both formats per line (not per whole document, since a page can have both at once). `ANIME_FULL_PARSER_VERSION` went from v2 to v3.

**`GET /v1/manga/:id/full` is a pure alias of `/v1/manga/:id`, not a genuinely new route**: MAL's manga detail page already includes everything Jikan's `full` schema would add (relations, external links) — there is no concept of openings/endings or streaming for manga. Documented this way because it is what the real page offers, not an implementation limitation.

`GET /v1/characters/:id/anime`, `/manga` and `/voices` (implemented 2026-07-26) are derived from the same character detail URL (`character/:id`) — the three sections (Animeography, Mangaography, Voice Actors) already come together on the page, so a single fetch is reused for all three fields (the same pattern as anime's `characters`/`staff`). The row structure is identical between animeography and mangaography (only `/anime/` changes to `/manga/` in the link); voice actors use separate `<table>` blocks per actor, one per language. **Legitimately empty fields, not an error**: a character may have no mangaography (original, never adapted) or no animeography (exists only in manga), and secondary characters may have no credited voice actor — the parser does not throw in those cases, it just returns an empty list.

`GET /v1/people/:id/anime` (staff positions), `/manga` (credits as author) and `/voices` (voice roles) — implemented 2026-07-26, derived from the same person detail URL. Three distinct tables on the same page (`js-table-people-staff`, `js-table-people-manga`, `js-table-people-character`), each row already identifiable by its own CSS class, so the parser does not need to delimit sections by heading — it just filters by row class across the whole document. `anime`/`manga` carry `positions: string[]` (e.g. `["Director", "Screenplay"]`, comma-separated; a mangaka's "Story & Art" stays a single item, without splitting on the "&"). `voices` carries the anime+character pair per voice role, with the role ("Main"/"Supporting") and images of both. Tested with Kouichi Yamadera (591 voice roles — a very prolific actor), Shinichirou Watanabe (48 staff positions) and Eiichiro Oda (16 manga) to validate at real scale, not just the fixture's minimal case.

**Fix of 2026-12-22 — accented letters written as entities.** MAL writes some names with `&auml;` and the like, and the entity table had no letters, so `/v1/people/118/voices` answered `Geb&auml;ude-B&auml;ude`. The table now has all 62 accented letters of Latin-1. Every parser reads it, but only the versions of a person's roles and of `/v1/people/:id/full`, which carries them, were bumped; the other routes pick it up when their cache expires.

`GET /v1/characters/:id/full` and `GET /v1/people/:id/full` (implemented 2026-07-26) close the characters and people groups. Unlike anime/producer `full`, there is no genuinely new field to extract here — the `anime`/`manga`/`voices` parsers already existed and were already tested on their own routes; `full` just makes **one fetch** of the same detail page and combines the detail plus the three lists into a single object, avoiding four separate requests for anyone who needs everything at once. Counts checked to match the individual routes exactly in production (character Spike Spiegel: 3/2/14; person Kouichi Yamadera: 6/0/591).

`GET /v1/anime/:id/recommendations` and `GET /v1/manga/:id/recommendations` (implemented 2026-07-26) use `/{type}/:id/x/userrecs` — unlike the global `/v1/recommendations/anime` list, here the title is already fixed (it is the `:id` itself), so each card only shows the OTHER recommended work. The `votes` field is `1 + N` when the "Read recommendations by N more users" link is present (no link = exactly 1 vote, not 0). No pagination (a single MAL page, e.g. 166 recommendations for Cowboy Bebop, 138 for Berserk).

`GET /v1/anime/:id/reviews?page=` and `GET /v1/manga/:id/reviews?page=` (implemented 2026-07-26) use `/{type}/:id/x/reviews`, with native pagination via `p=`. **Different from the global `/v1/reviews/anime`/`/v1/reviews/manga` list**: the per-title page does not link back to the title itself on each review (it would make no sense, it is already implicit in the URL), so the payload has no `malId`/`title` — only the review's own data (user, avatar, date, tag, score, text). Trying to reuse the global list's parser unadjusted would make every review fail validation (empty title) and the whole route return empty — hence a dedicated parser (`title-reviews.parser.ts`) that reuses the same field extraction, just without the part that identifies the title.

`GET /v1/anime/:id/moreinfo` and `GET /v1/manga/:id/moreinfo` (implemented 2026-07-26) use `/{type}/:id/x/moreinfo` — free-form MAL curation notes (suggested watch order, trivia about prototypes/related works, expired licensing, etc.), extracted from `<h2 class="mb8">More Info</h2>` up to the start of the ads block. **Most titles do not have this section** (confirmed by testing several real IDs in production: Cowboy Bebop, Berserk and Trigun have content; Naruto and others return `null`) — the parser never throws on absence, it just returns `{ "text": null }`.

**`/v1/anime/:id/userupdates` and `/v1/manga/:id/userupdates` — implemented 2026-07-26, reversing the earlier exclusion with new evidence**: the original conclusion (correct) was that `/{type}/:id/{slug}/userupdates` does not exist as a MAL page of its own — any invalid sub-path falls back to the detail page. What the initial investigation had not noticed is that **the data itself is public on another page**: the recent member updates section lives on the same `/stats` page already used by `/statistics` (that is exactly where upstream Jikan extracts it from). The route now fetches the stats page (with its own cache key) and extracts the member rows. **A markup note**: the anime and manga variants of that page use different markup (anime: compact `class="ac"` cells; manga: multi-line `align="center"` cells with separate volume/chapter columns) — the parser anchors on the avatars (`image-member`) and tolerates both formats.

**A manga's volumes and chapters, apart (2026-12-22, #61).** A manga row has two counters, *Vol. Read* and *Chap. Read*, and the route had one `progress` and one `total`: the volumes when they have a number, the chapters otherwise, with nothing saying which. `/v1/manga/:id/userupdates` now also has `volumesRead`, `volumesTotal`, `chaptersRead` and `chaptersTotal`, one column each, `null` where MAL has no number. `progress` and `total` keep their old rule there, so nobody's reading of them changes; new code should use the four. On 75 rows of manga 2, 30 had volumes in `progress` and 29 had chapters. A cached row from before this and served stale has the four as `null` (`withMangaCounters`), because its unit was not stored.

The same change reads `- / 26` (nothing seen of 26), 3 of 75 rows on anime 1: `total` is 26 there, where it was `null`, the value for a total MAL does not know. On a manga that total is in `volumesTotal` and `chaptersTotal`. `TITLE_USERUPDATES_PARSER_VERSION` → `title-userupdates-html-v3`. Fixtures: `tests/fixtures/userupdates/*-counter-shapes-real.html`, one real row for each way MAL writes the counters.

`GET /v1/users/:username/{full,about,friends,clubs,reviews,recommendations}` (implemented 2026-07-26) close the Users group. `about` and `full` are derived/combined from what already came from the profile page (no fetch beyond the components); `friends`/`clubs`/`reviews`/`recommendations` use the profile's real sub-pages. User reviews and recommendations reuse exactly the same parsers as the global lists (identical structure on MAL), with tolerance for an empty list — a user with no reviews is a valid `[]` result, not an error. **`/v1/users/:username/history` was not implemented — MAL's `/history/:username` page renders empty without login (confirmed in the project's original investigation); the equivalent data is already served by `/v1/users/:username/userupdates`, which comes from the profile's public "Last Updates" section.**

**`avatarUrl` and `about` were structurally always `null` (2026-08-27, found by the sweep of 124 calls).** Two independent defects on the same page, neither specific to any one user:

- **`avatarUrl` — a fixed prefix window, the fourth occurrence of that class in this repo.** The parser read `head = html.slice(0, 30_000)` and `class="user-image"` sits at around byte 30 thousand. That is: **which profile had an avatar was decided by a few dozen bytes of irrelevant markup above it** — measured on real profiles, Archaeon at 29,965 worked, AMayacrab at 30,047 did not, an 82-byte difference. The regex was always right; it just never saw the bytes. It now searches the whole document, which is safe because `class="user-image` appears **exactly once** on every profile checked.
- **`about` — a nonexistent anchor.** The search was `section(html, 'About Me', 12_000)`, and the literal string `About Me` **does not exist anywhere** on a MAL profile. The field could only be `null`, for every user — `/v1/users/:username/about` was a route incapable of returning anything else. The real container is `<div class="user-profile-about ...">` → `<div class="word-break">`, and it **disappears** when the user has written nothing (confirmed: of the five real profiles measured, the three with an About had exactly one container, the two without had none) — which is why absence genuinely means `null`, not a search that missed.

The content is read by **`<div>` depth** (`divContent` in `html.ts`, a new shared helper), not up to the first `</div>`: an About frequently opens with a nested div (a centered image is the common case), and stopping at the inner closing tag returned the wrapper's markup with no text at all. `PARSER_VERSION` went from `user-html-v4` to `v5` — required, because every profile cached under v4 stores `null` in both fields.

**Why the suite did not catch it**: `tests/fixtures/users/profile-valid.html` is 6,565 bytes — the whole fixture fits inside the 30 KB window, with `user-image` at byte 162, so the avatar passed the test and failed in production; and it contains neither `About Me` nor `word-break`, so the About path was never exercised. Exactly the "a synthetic fixture hides a missing field" risk already recorded in `CLAUDE.md`. Added `tests/fixtures/users/profile-real.html`, a byte-for-byte capture of a real profile (94 KB, avatar at byte 30,040, About with a nested div) — without it the fix would have no test capable of failing.

**`aboutHtml`: the About as MAL renders it (2026-12-07, issue #20).** `about` is plain text by design (`richText` drops every tag), which loses what most Abouts are made of: centred blocks, images, links, coloured text, spoiler buttons. `/v1/users/:username`, `/full` and `/about` now also carry `aboutHtml`, the inner markup of the same `<div class="word-break">` container, trimmed and otherwise unchanged — entities stay encoded and no tag is rewritten. `null` exactly when `about` is, except for an About made only of images, which has HTML and no text.

- **Untrusted markup, sanitised by the consumer.** Measured on 2026-12-07 against real profiles: Archaeon's About carries MAL's spoiler button with inline `onClick` handlers and a YouTube `<iframe>`; AMayacrab's, five `<img>` and `style` attributes. Images use a plain `src`, not the lazy-load `data-src`, and links were absolute in every About measured. Rewriting or filtering here would make this API the judge of what a renderer accepts; the field's OpenAPI description says to sanitise. The site's own demos escape `<` before `innerHTML`, so they never render it.
- **`users` has one column per field**, unlike the JSON payload tables, so the field needed migration `0014` (`about_html TEXT`). **It has to be applied to both databases before the code is pushed**: a push deploys, and an `INSERT` naming a missing column fails every profile refresh. The old code names its columns one by one, so it runs unchanged after the `ALTER`.
- `PARSER_VERSION` = `user-html-v6`: every profile cached under v5 has no `aboutHtml`, and would serve `null` until its 6 h TTL expired. The cost is one refetch per profile, on its next request — which a v5 row was at most 6 h away from anyway.

**Profile parsing fix (2026-07-27, reported by a real consumer during a port)**: the user statistics parser captured the **bar chart's pixel widths** (`width: 221.9px`) instead of the real counters — the numbers looked plausible because the chart is proportional, but they were wrong (e.g. completed 221 when the real value was 233). On top of that, `episodesWatched`/`chaptersRead`/`volumesRead` always came back `null` because the page's real labels are `Episodes`/`Chapters`/`Volumes` in separate spans, not `Episodes Watched:`/`Chapters Read:`. Fixed by anchoring the counters on `>Label</a>` and the totals on `>Label</span><span>`; the old synthetic fixture was replaced with markup copied from the real page. In the same batch: favorites and userupdates started emitting `malId` (camelCase, like the rest of the API — it used to leak `mal_id`), anime/manga favorites gained `startYear` (from `<span class="users">TV&middot;1998</span>`), `PARSER_VERSION` rose to `user-html-v2`, and `withCache` now treats a `parser_version` mismatch as a non-fresh cache (the version used to be written but never compared, so wrong data survived until the TTL).

**Missing statistics fields (2026-07-30, the same class as the bug above)**: `daysWatched`/`rewatched` (anime) and `daysRead`/`reread` (manga) were never emitted, so consumers expecting parity with Jikan got `null`/absent and fell back. It was not a source limitation: all four values are in the same profile HTML we already fetch (the fixture `tests/fixtures/users/profile-valid.html`, copied from the real page, already contained `Days: 12.5`, `Rewatched 1`, `Days: 3.1`, `Reread 0`) — the 2026-07-27 sweep simply did not cover them. `Rewatched`/`Reread` use the existing `dataValue` helper unchanged; `Days` needed a third regex format because it is **the only stat whose value sits outside a span** (`<span class="fn-grey2 fw-n">Days: </span>12.5`), different from both `>Label</span><span>value</span>` and `Mean Score:` (which wraps the value in `<span class="score-label">`). It is a fractional value, so the pattern accepts `.`. `PARSER_VERSION` rose to `user-html-v3` to invalidate already-cached profiles — `/v1/users/:username/statistics` reads the `user_statistics` row in D1 written by the profile refresh, so without the bump the old data (missing the fields) would survive until the 6 h TTL. No migration: the statistics are JSON in `anime_json`/`manga_json`. A side note: `site/index.html` already advertised `daysWatched` in the route grid example — now the example matches the real response.

**Leakage between the anime and manga blocks (2026-07-30, third round on the same bug)**: the two earlier fixes got the regexes right but kept `section(html, 'Anime Stats', 8_000)` — a fixed 8 KB window. On the real page `Manga Stats` sits ~2 KB from `Anime Stats`, that is **inside** the window, so the anime block could see the manga numbers. As long as every line exists the regex finds the anime match first and the result comes out right — but MAL only has to rename or omit a line for the manga value to be served as if it were the anime's, with no error at all. Reproduced in a test: removing the `Completed` line from the anime block, the old parser returned `4` (the manga's `completed`) instead of `0`. Fixed with `statsSection`, which cuts the anime block at the `Manga Stats` heading, and `statsList`, which restricts each lookup to the `<ul>` the line belongs to (`stats-status` for the status counters, `stats-data` for the totals) — this also closes a second path: generic labels like `Completed` and `Episodes` no longer reach the `Last Anime Updates` feed, which sits in the same section and repeats the same words. `PARSER_VERSION` did **not** rise (still `user-html-v3`): for well-formed pages no emitted value changes, so a bump would only cost a mass refetch. In the same batch, `withCache` gained test coverage (`tests/services/cacheable.test.ts`) — `parser_version` invalidation was in production with no test at all.

**`/v1/users/:username/userupdates`: progress, total and score were always null (2026-11-17)** — reported by WeebProfile, whose "Last Updates" card printed `? / ?` on every entry. The parser cut each entry at the first `</div>` followed by `</div>`, which closes the `graph-content` row, while the `Completed 60/60 · Scored 5` line sits in the `fn-grey2` div right after it — so the progress regex never saw it, and `score` was a hard-coded `null`. The route had shipped that way since 2026-07-27 with no parser test at all. Now each entry runs from its `statistics-updates` div to the next one, and progress and score are read from the `fn-grey2` line alone, so the last entry of the feed cannot reach into what follows it. Shapes measured on 83 entries of 22 real profiles: `N/N`, `N/?` (MAL does not know the total — `total: null`), `Plan to Watch`/`Plan to Read` with no counter at all (`progress` and `total` both `null`), `Scored -` (`score: null`). Titles are now decoded (`Sea Guardian&#039;s` → `Sea Guardian's`); consumers that decoded them on their side (WeebProfile does) are unaffected unless a title literally contains entity-shaped text. Checked end to end with `wrangler dev --remote`: 56 of 56 entries on 10 users matched the MAL page, field by field. Only the updates feed's cache version rose (`user-html-v5:updates-v2`); the profile, statistics and favorites keep theirs.

**User lists: the modern layout and silent truncation (2026-07-30)** — discovered by a sweep of every route in production, not by a report. `GET /v1/users/:username/animelist` and `/mangalist` returned **502 `UPSTREAM_SUSPICIOUS`** (`List snapshot rejected: empty_list_without_explicit_empty_marker`) for every user with the modern list layout — which is the user's own choice in MAL's settings, so there was nothing wrong with the page. The parser recognized only `class="animetitle"`, markup exclusive to the **classic** layout; in the modern one MAL delivers the entries as JSON inside the `data-items` attribute. The completeness guard was right all along: matching zero items, it refused to store an empty list as complete. Correlation measured on real users: modern → 502 (Xinil, Karinyia, jet2r0cks), classic → 200 (Zel, AMayacrab).

While investigating, a **second bug turned up, worse for being silent**: without a query param the modern layout's page carries only **one** entry (the rest would come from `load.json`, an internal endpoint barred by the source policy), and the classic one carries *fewer rows than the profile declares* — AMayacrab served **273 of 360**. The public URL `?status=7` (the "All" tab) fixes both cases: the modern layout starts rendering blocks of 300 entries in `data-items`, and the classic one returns all 360. Pagination via `&offset=` in blocks of 300 happens **only in the modern layout**; the classic one ignores the offset and returns everything in a single document, so the loop stops on the first page. A ceiling of 10 pages per refresh — that is the limit of one user's list, not a sweep of MAL.

Fields the classic layout never carried now come populated when the source is the modern layout: `status` (vocabulary `watching`/`reading`, `completed`, `on hold`, `dropped`, `plan to watch`/`plan to read`), `total`, `startedAt`, `finishedAt` and `updatedAt`. **A deliberate asymmetry**: in the classic layout those fields stay `null`, because the page does not expose them the same way — we prefer an honest `null` to an invented value. *(`total` left that list on 2026-07-30 — the classic page **does** have the number, in the same progress cell; see the progress-cell note below.)* Zero is MAL's "undefined" for score, episodes and chapters, so it becomes `null` and not `0` (One Piece has `anime_num_episodes: 0` because it is still airing). The dates come as `MM-DD-YY` without a century and are converted with a pivot on the current year (`10` → 2010, `98` → 1998). `LIST_PARSER_VERSION` (`user-list-html-v2`) is separate from the profile's `PARSER_VERSION`, so a list fix invalidates only the cached lists instead of dragging the whole profile and statistics along. Validated against the complete real pages, not just the fixture: 300+99 = **399** unique entries for Xinil and **360** for AMayacrab — exactly the `totalEntries` that `/statistics` reports for each.

**A numeric title arrives as a JSON number (2026-07-30)** — discovered only after the modern layout was deployed, with Karinyia still at 502 (`invalid_list_item`). MAL does **not add quotes** when a title looks like a number, so `86` (the anime *86 Eighty-Six*), `1` and `663114` arrive as numbers, not strings. Reading only strings emptied the title, and an empty title fails the entry's schema — since one invalid item rejects the whole page, **a single anime called "86" brought down a list of 2,354 entries**. The 3-item fixtures generated from Xinil contained no numeric title; only validation against the complete real pages caught it. Related, and for the same silent-corruption reason: the `data-items` attribute is read **raw**, not through `capture()` — that helper runs `decodeHtml`, which decodes `&amp;` before `&quot;`, strips anything tag-shaped and collapses repeated whitespace, and each of the three ruins the title or the JSON without raising an error.

**Two completeness guards on the lists (2026-07-30, closing the same batch)**: (1) the page ceiling stopped truncating silently. On leaving the loop with the last page still full, the service now throws **501 `LIST_TOO_LARGE`** instead of storing the prefix — erring high on the page count is preferable to serving half a list, which is exactly the bug this batch fixed. The ceiling rose from 10 to **20 pages (6,000 entries)**; the largest list measured so far has 2,354 (Karinyia, 8 pages). (2) `declaredTotal` stopped being a permanently `null` field in the parser's evidence — **MAL's list page declares no total at all** (the counters next to "All Anime" are drawn by JS), so the field could only lie that completeness had been checked. The real check moved to the service, which compares the assembled list against the `totalEntries` of the profile already persisted in D1: extracting **fewer** than declared now rejects with a 502 and the count in the message (`extracted 273 of 360`), which is the exact signature of AMayacrab's silent truncation. Extracting **more** does not reject — a counter cached before the user added entries legitimately lags behind. With no cached profile there is no counter, and the list is served without the check; the coverage comes from `tests/integration/user-list-guards.test.ts`, which exercises all five paths against a real D1.

**`sourceVersion` left the responses (2026-07-30) — contract change**: the field carried the internal cache-invalidation token (`user-html-v3`, `anime-html-v1`, …) and appeared in the payload of `users/:username`, `users/:username/statistics`, list entries and the details of anime, manga, character, person, club and producer. It was an implementation detail leaking into the contract, and actively misleading: consumers read `user-html-v3` as if the **API** were at v3, when the API version is the `v1` in the path and has never changed. The mechanism is still in place — the `parser_version` column is written in every table and `withCache` compares it on read, so a parser fix still invalidates the snapshot. The catalog repositories already received the version as a separate parameter, so the field inside the entity was duplication; `user.repository.ts` now imports the constant directly. No version bump accompanied the removal (there was no reason to force a mass refetch), so already-written rows still have `sourceVersion` inside `payload_json` — the field disappears for good as each row is rebuilt, within a 6 h TTL cycle.

**Progress cell and entities in the classic layout (2026-07-30)** — found during an API status sweep against AMayacrab's real profile, comparing entry by entry with the MAL page. Two fixes in the same code path, both restricted to the **classic** layout (the modern one reads JSON and was always right):

1. **`progress` came from a different cell.** The context window was `html.slice(start - 1_500, start + 1_500)` — it started **1.5 KB before** the title anchor — and the regex `/<td[^>]*>\s*(\d+)\s*<\/td>/` matched the first digits-only `<td>` it found. Every classic row opens with a position counter (`<td align="center" width="30">1</td>`, which restarts at 1 for each status group), so it was that number, or the neighboring row's, that came out as progress. Measured against the real page: **311 of 360 anime rows** and **all 60 determinable manga rows** wrong (Accel World reported 1 episode instead of 16; *A Returner's Magic* 1 chapter instead of 268). The window is now the row's own `<table>`, never crossing into the previous or next one. The same class as the wide-window bug already fixed twice in the profile parser, now in the list parser.
2. **`total` was discarded and the title carried a raw entity.** The cell has two shapes — `<span id="output918">101</span>/201` for anything in progress (either side can be `-`: unknown total for an airing series, nothing watched in plan-to-watch) and a bare number (`12`) for anything complete, where watched equals total (checked in the source: Acchi Kocchi renders `12` and the anime has 12 episodes; *A Returner's Magic* renders `268` against 268 chapters). The old regex matched neither, hence `total` always `null`. The span id does **not** work as a key — anime uses the MAL id (`output918`), manga uses the list entry id (`chap169785032`) — so what anchors it is the cell, and `width="70"` is what distinguishes it from the position (30), score (45), type (50), tags (125) and priority (80) columns. In the title, the classic path decoded only `&amp;`, so `&quot;` and `&#039;` arrived raw in the API (16 of AMayacrab's 227 manga titles); it now uses the same `decodeEntities` as the modern layout.

`LIST_PARSER_VERSION` rose to `user-list-html-v3` — here the bump is mandatory, unlike the third round of the profile bug: the emitted values change, and without invalidating the cache the wrong entries would survive until the 2 h TTL. The fixtures `tests/fixtures/users/anime-list.html` and `manga-list.html` stopped being hand-written stubs (which **had no progress cell at all**, and that is why the suite passed with the parser broken) and became real rows from AMayacrab's pages, one per status group, with MAL's markup byte for byte. Also validated against the complete real pages: the 360 anime entries and the 227 manga entries match field by field (progress, total, score, title) against an independent extraction from the HTML.

**Random group (implemented 2026-07-26) — a deliberately different policy from Jikan's**: MAL has no public "random" page, and upstream Jikan draws from their complete database. Here, `/v1/random/{anime,manga,characters,people,users}` draws **only from entities already persisted in the local D1** by earlier requests (uniformly, by key — see "Random picks without a table scan" below). An empty catalog for that type returns 404 `NO_LOCAL_ENTRIES` — it is not an upstream error, it is just an invitation to fetch a few details first. The bias (it only draws what has already been seen) is intentional and documented; the alternative would be a mass sweep of MAL ids, which the project's rules forbid.

**Fix of 2026-08-27 in the Random group — the group did not agree with itself.** `/v1/random/{anime,manga,characters,people}` returned `meta: { requestId }` while `/v1/random/users` returned the four standard keys (`cached`/`stale`/`refreshFailed`/`fetchedAt`), so anyone reading `meta.fetchedAt` got `undefined` on four of the same group's five routes. All five now emit the four standard keys.

**The `requestId` was removed from those four's success body** (contract change). The test that existed asserted it was there "like every other route" — **it was the reverse**: of the 93 success responses the API builds, that one was the **only** one carrying it. `requestId` belongs in the error body, where it is the correlation handle for support; in a 200 it only made those four the odd shape out. In those four, `stale` is computed here from the row's own `fetched_at` against the catalog TTL, because they are the only reads that do not go through `withCache` and are therefore never refreshed — returning a fixed `stale: false` would be asserting a freshness nobody checked. `cached` is always `true` and `refreshFailed` always `false`: the data comes from the local catalog and nothing was fetched to get it. An unreadable timestamp counts as stale.

**And `/v1/random/users` became `no-store` too** — a real bug, not just a shape inconsistency. It reads a real profile via `withCache`, so it inherited the profile's `Cache-Control` and was served with `public, max-age=21599`: a shared cache would pin **one** "random" user for six hours. It was the only one of the five a CDN could freeze. `X-Cache-Status` stays `local` on the four (nothing upstream is consulted) and hit/miss/stale on the users one, which can genuinely fetch.

**Random picks without a table scan (2026-11-18).** The pick was `SELECT payload_json, fetched_at FROM <table> ORDER BY RANDOM() LIMIT 1`, and SQLite reads every row — payload included — to sort them by a random key. From 2026-11-11 to 17 only the anime pick ran on production: 71 calls, 4,178,452 rows read (58,851 per call), 20% of every row D1 read that week, at p50 72 ms and p99 1.09 s of SQL. D1 runs one query at a time, so each call held the database for everyone else. `RandomRepository.sample` now reads by key, one statement per round:

1. `max(key)` in a CTE — an index search (`mal_id` is the rowid alias; `users`, keyed by text, used its implicit `rowid` until 2026-12-24).
2. 32 random keys in `[1, max]`, drawn by a recursive CTE with SQLite's `random()` (sign bit masked, so the modulo stays uniform), and the table LEFT JOINed on them — every probe a rowid lookup. A table no larger than 32 keys is probed whole. The LEFT JOIN always yields a row, so one answer tells an empty table (`top` null) from a round that found nothing (`hit` null).
3. One of the rows found, picked uniformly in the Worker. Every stored key is equally likely to be probed and then chosen, so the pick stays uniform over what is stored.
4. Three rounds that find nothing → the random sort **over the key alone**, then the row by that key. Only a table that is mostly gaps gets there (96 probes all miss one time in twenty at 3% density, one in a million at 13%), and such a table is small.

| measured | before | after |
| --- | --- | --- |
| statements per pick | 1 | 1 (2 in the first version — see below) |
| rows read per pick, production D1 | 58,851 (anime, 7-day mean) | 164 in each of 15 rounds by hand, all five tables — D1 counts the CTE's rows and two per key looked up |
| SQL time per pick, production D1 | p50 72 ms, p99 1.09 s (7 days) | 3.5–20.2 ms |
| keys found per round of 32 | — | anime 15–20, manga 9–13, characters 14–21, people 12–14, users 32 |
| `users` rowids stored | — | 200 of 200 probed (max rowid 4,722): a refresh is an upsert, and nothing deletes a user. Since 2026-12-24 the users draw no longer uses rowids: it picks among the profile entries of `cache_entries` |

Through the app on the preview D1 (`wrangler dev --remote`, 20 calls per route): anime 20×`200` with 17 distinct ids out of the 61 stored (a uniform draw expects 17.1); manga 20×`200` over its 2 rows; users 20×`200` over its 2 profiles; characters and people 20×`404 NO_LOCAL_ENTRIES` — both tables are empty there.

**The first draft fell back to `key >= <random> LIMIT 1`, and that fallback is biased.** It reads one row, but it picks an id with the probability of the gap in front of it. On the preview D1 (61 anime over 64,809 ids, so nearly every pick reached the fallback) it drew the same anime 4 times in the first 6 picks, and 12 distinct ids in 20. A freshly self-hosted catalog looks like that, and the old sort was uniform there. `tests/integration/catalog.test.ts` guards it on real SQLite: 600 draws over three ids spread across 900 must each land within 10 points of a third, and the `>=` fallback missed by 25.

**The first version took two statements, and that made the route slower.** It read `max(key)`, then an `IN` list bound from the Worker — 65 rows, 5–12 ms of SQL — and shipped as `19ba28ff`. Each statement is a round trip, though, and the Worker serving South America runs in POA (`cf-ray …-POA`) while the database runs in ENAM with read replication off (`wrangler d1 info`). From POA, `/v1/random/anime` went from a p50 of 0.30 s on the sort (11 warm calls on `48a0a799`) to 0.41 s (10 calls on `19ba28ff`): the round trip cost more than the SQL saved. Drawing the keys inside SQLite puts the round back in one statement, at 164 rows read instead of 65 — a count D1 bills, not one that holds the database.

No contract change: same routes, same body, same `404 NO_LOCAL_ENTRIES`, still `no-store`. Left: the 7-day `d1QueriesAdaptiveGroups` check of the new statements once the build is live (`docs/plans/random-without-table-scan/slice-01-sampled-ids.md`).

**Final parity batch (2026-07-26)**: `GET /v1/producers?q=` (the real directory of ~895 producers at `/anime/producer`, the same format as the magazine directory, with `q` applied locally over the cache), `GET /v1/seasons` (the season archive at `/anime/season/archive`, grouped by descending year), `GET /v1/anime/:id/videos` (the `/x/video` page with three distinct sections: Trailers/PVs, Music Videos and episode videos), `GET /v1/anime/:id/videos/episodes` (the episodes of the same page, paginated since 2026-12-22), `GET /v1/anime/:id/episodes/:episode` (the real individual episode page: title, alternative title, duration, air date and synopsis), `GET /v1/anime/:id/themes` (a projection of the `themeSongs` field already extracted by `full` — no new fetch), and `GET /v1/clubs/:id/relations` (the Anime/Manga/Character Relations sections of the club's own page — the same fetch as the detail, separate cache).

**Fixes of 2026-12-22 — the current season, and an episode's label.** In the archive, the current season's link is `/anime/season`, with the season only in its text (`Winter 2027`), so `/v1/seasons` left it out: 442 seasons before, 443 after. If MAL ever links it by year and season as well, it is still listed once. In an episode page, `Recap` or `Filler` is a `<span>` inside the heading, and it came out at the end of `title`; `/v1/anime/:id/episodes/:episode` now has it as `filler` and `recap`, booleans with the same meaning as in the episode list (checked on 20/26 and 21/50). An episode cached before this and served stale gets the two fields from the label its title still ends in (`withTypeFlags`), so the shape holds without a migration that would scan the production tables.

Still out (all with documented evidence): per-episode forum, club search (see the note above), `/v1/top/reviews` (see the note above), `/v1/users/:username/history` (see the note above), `/v1/users/:username/external` (the MAL profile exposes no structured external links — there is no real source). `genres/anime|manga` left this list on 2026-07-30 (source changed, see the note above).

## Comparison batch (2026-10-11)

Measured on 70 routes, and every difference checked against the live MyAnimeList page fetched through Cloudflare's network. Consumer-facing summary: `CHANGELOG.md`, 2026-10-11.

**Fixed byte windows, audited.** Eight detail parsers read a `slice(0, N)` prefix. Measured on pages picked to be large, two cut real fields: `character-detail` (60 KB; kanji, favourites and About sat at 77–112 KB on five of six pages) and `anime-detail` (90 KB; the synopsis started at 92–110 KB on One Piece, Detective Conan and Naruto Shippuuden). Both now read those fields relative to their own marker (`spanBetween` in `html.ts`). The other six had at least 23 KB of margin and were left alone; the table is in the research note.

**The windows are gone from the pages that grow (2026-12-29, issue #108).** `statistics` (120 KB) had stopped reading Tenki no Ko: its table starts at character 144,284, and the route answered `null` in every status and no score. It now reads from its own heading, `Summary Stats`. The details of an anime, a manga, a person and a company read everything before the row of tabs, `id="horiznav_nav"` (`beforeTabs` in `html.ts`), which closes the sidebar on all four. The marker suggested in the issue, the synopsis, is missing on a manga with no synopsis (`170000`, `150000`); the tabs are there. Measured on 18 pages: only those statistics changed, and no page takes longer to read. The profile (30 KB) and the club (60 KB, its title and address) keep theirs.

**Empty is not missing.** MAL answers a page past the end of a listing with its generic 404 — search, rankings, review and recommendation feeds, the club index and members — and zero search results with a 404 and the search page. All of those are `200` with `data: []` now (`isPastLastPage`, and an explicit `not_found` check on the searches). Three listings answer differently and are handled where they live: the character and people rankings answer 200 with the heading and no rows; user search past its offset window answers 400; a title's reviews past the last page answer **303 to page 1**, which `MalClient` followed silently — `metadata.finalUrl` now records where a fetch landed, and `landedOnAnotherPage` checks it. A title with no reviews says so on a 200 page ("No reviews have been submitted for this title." / "No reviews found that match this filter criteria.") and used to fail the `review-element` marker as a 502.

**Missing is 404.** A character id that does not exist is a 200 with `<div class="badresult">Invalid ID provided.</div>` — the validator classifies it as `not_found`. An episode number with no page is a 200 with an empty heading and `<div class="badresult al"> Sorry, this anime doesn't seem to have any episode information yet.` — `isMissingEpisode`. A nonexistent club already answered 404.

**Two refusals rested on false premises.** `preliminary`/`spoilers` were refused because "MAL does not separate preliminary reviews on the public pages"; both review pages take `preliminary=on|off&spoiler=on|off` and filter on their side. `continuing` was refused for "no equivalent switch"; the season page has a "TV (Continuing)" block (45 of 165 cards on `/anime/season`). Both are real parameters now, with MAL's defaults (preliminary in, spoilers out, continuing in). `kids` stays refused, but its message no longer claims the page lacks the marker — every season card carries `kids` in its class list.

**Search.** `c[]=a…g` on the same request adds start/end date, members and rating (anime) or chapters (manga); the columns are read by header name, because the manga table puts Chapters between Volumes and Score. A query under three characters is sent quoted — MAL treats `q=86` as no match and `q="86"` as a search. Type codes are the form's own options: anime `cm`=7, `pv`=8, `tv_special`=9; manga `novel` is 8 (it was sent as 2, which is Light Novel), `lightnovel` 2. Manga status gained `hiatus`=4 and `discontinued`=5.

**Filler rows.** A Filler or Recap episode row puts a `<span>` before the title link, and the title regex required the link to open the cell — 11 of One Piece's first 100 episodes vanished. They are kept and flagged now.

**Payload shape changes** (one-way for consumers, rewritten in place by migration `0013` so the stale fallback cannot serve the old shape): `alternateNames` string → list; character `nicknames` new, taken out of `name`. The episode list's cache key gained `:page:1`; its old rows are deleted with the other old-version list rows rather than renamed, because a rename collides with the rows the new code writes before the migration runs.

**Producer search** was left as it was then: `/anime/producer` lists 930 producers and lacks some (Toei Video, 141). The search form's `<select name="p">` lists 2,833, but only ids and names, so moving the search onto it would change the entry shape. Answered on 2026-12-24, below.

**The producers the directory leaves out (2026-12-24, #70).** `?q=mappa`, `?q=wit studio` and `?q=aniplex` answered an empty list: MyAnimeList's directory page links 931 of its 2,861 producers. The other names come from the anime this API has stored, whose pages name their studios, producers and licensors with the id. Nothing new is asked of MyAnimeList.

- **`count` is a number for all of them, and for these it is ours**: how many stored anime name the company in any of the three roles, one anime once. Checked against MyAnimeList's own number for the 922 producers that have both: 911 equal, 920 within one, 45 titles apart in 21,864. Counting only studios matched 540. Where the directory has a number, the directory's is the one served.
- **What runs.** The cron `23 */6 * * *` calls `ProducerCensusService`: it reads `anime` in ranges of 1,500 ids with a pause between them, and stores one list under `catalog:producers:census`. A failure keeps the list of the run before. The route merges that list into the directory on every read, so the directory's own cache and parser version did not change.
- **Cost.** A run is 44 reads, about 3 s of SQL (70 ms each, 199 ms at worst in two runs), 216 thousand rows read and one written. Four a day are 26 million rows read a month, 0.1% of the 25 billion the plan includes. Each call of the route reads one more row, of 132 KB.
- **The guard.** The companies are added only while the census is within 5% of the directory's titles. A self-hosted instance with few anime stored keeps answering the directory alone, instead of saying that MAPPA has two.
- **Still missing: 24 producers** of the 2,861, small ones that no stored anime names (`Kadokawa Games`, `CBC Radio`). They are left out rather than listed with an invented zero.

## Empty title pages answered 502 (2026-11-05)

Found in production analytics, not by a sweep: on 2026-11-04/05, 53.6k of the 331k requests that reached the Worker answered `502 UPSTREAM_SUSPICIOUS`. Every one checked was a title where MAL has nothing to show — 12 of 12 random episode ids carried "No episode information has been added to this title.", 10 of 10 random `full` ids had no `Genre` label. Deterministic per title (no id got both a 502 and a 200 that day), and never cached, so a client retrying a title (one did, ~26 times a day per id) refetched MAL every time.

**The cause was the required markers, not the parsers.** A marker passed to `getHtml` decides whether the page is the right one; a missing marker is `required_structure_missing` → 502. The markers were taken from the rows — `episode-list-data`, `js-anime-character-table`, `picSurround`, `data-topic-id` — or, on the detail page, from the `Genre` label, all absent exactly when the list is empty. They now live in `src/source/page-markers.ts`, each one checked on a full page and on an empty one, anime and manga: the section heading for episodes and characters, the "Make a recommendation" link for recommendations (the heading markup differs between anime and manga), `class="page-forum"` for the forum, and `Score:` + `<h2>Information</h2>` for the detail page. The detail parsers already handled a title with no genres (`genres: []`); only the marker refused it.

**An empty list needs MAL's notice.** Each parser accepts zero items only when the page has no rows *and* carries MAL's own wording — the same rule as a title's reviews since 2026-10-11:

| Page | Notice |
| --- | --- |
| episodes | `No episode information has been added to this title.` (page 1 and past the last page alike) |
| anime characters | `No characters or voice actors have been added to this title` |
| manga characters | `No characters for this manga have been added to this title` |
| recommendations (anime and manga) | `No recommendations have been made for this title.` |
| forum (anime and manga) | `No discussion topic was found.` |

A page that has rows and parses none of them is still an error. On the anime characters page the Staff section stays below the notice, and it is real: anime 29955 has no characters and one director, which the 502 used to lose with the rest. With no staff either, the heading is `<h2 id="staff">Staff</h2>` and `parseStaff` answers `[]`.

**No parser-version bump**: no response that used to succeed changes, and the 502s were never cached.

**`/v1/anime/:id/news` was left as it was here, and fixed on 2026-11-18** — see "Empty news pages" below. The empty page has the heading and no notice, which is what kept it open.

## D1 overload: retried inside the request, then 503 (2026-11-16)

Origin: the WeebProfile cron of 2026-11-16 lost a card to `500 INTERNAL_ERROR` on `/v1/users/ElectroHeavenVN/favorites` (requestId `6348a36f-f8d9-45a3-bffa-b77a968223ff`, 03:07:28 UTC).

**What the logs showed.** The request's only error log was `unhandled_error` with `D1_ERROR: D1 DB is overloaded. Requests queued for too long.`, after 9 ms of wall time: the first D1 read was refused and MyAnimeList was never reached. `/statistics` for the same user failed the same way 1 ms later. D1 analytics show no statement executed between 03:07:23 and 03:07:37 UTC, then a burst of 73 at 03:07:38. Over the week, counted per UTC day (exact; a 7-day query is sampled):

| day (UTC) | 500s | of which 03:00–03:15 |
| --- | --- | --- |
| 11-09, 11-10 | 0 | 0 |
| 11-11 | 88 | 0 |
| 11-12 | 147 | 0 |
| 11-13 | 145 | 0 |
| 11-14 | 160 | 0 |
| 11-15 | 331 — 331 `unhandled_error`, all `queued for too long` | 2 |
| 11-16 (to 13:30) | 113, of which 20 caused by a diagnostic scan | 14, all 03:07:26–34 |

By route: `/v1/anime/:id/episodes` 648 (66%), `/v1/anime/:id/full` 54, `/v1/characters/:id/full` 45, `/v1/anime/:id/recommendations` 43; user routes 9.

**What it was not.** Not the cache: the favorites row had been refreshed at 2026-11-15T03:07:21Z and nothing deletes expired rows, so a 24-hour-old copy existed — in the database that refused. Not the upstream: this API never calls `api.jikan.moe`, and when MyAnimeList fails a stale row is already served (`200`, `meta.stale: true`, `refreshFailed: true`, measured below).

**What changed.**

- `src/adapters/d1-retry.ts` wraps the binding inside `D1CatalogStore`. A statement refused with `D1 DB is overloaded` (any variant) or `Internal error while starting up D1 DB storage` is retried with exponential backoff and equal jitter (200 ms base, 2 s cap) within a **12 s window that belongs to the request**. Nothing else is retried: `Network connection lost` may follow a committed write, and the lease upsert is not idempotent.
- Once the window is spent the adapter throws `StoreUnavailableError` (domain), and `errorResponse` answers **`503 DATABASE_UNAVAILABLE`** with `Retry-After: 10`, logged as `database_unavailable`. A recovery is logged as `d1_retry_recovered`, with the retry count and the time waited.
- Every error response carries `X-Cache-Status: error` instead of the `unknown` the middleware filled in.

**Measured on `wrangler dev --remote` against the preview D1**, blocked by a CPU-bound `WITH RECURSIVE` count:

| scenario | before | after |
| --- | --- | --- |
| consumer's pair fired at the end of a 5.7 s block | 500 ×2 in 0.64 s, `unknown` | 200 ×2 in 4.4–5.7 s and 10.3–10.5 s (two runs, 4–9 retries) |
| same, plus 30 concurrent requests | 31× 500, 1× 429 | no 500: pair 200; extras 18× 200, 9× 404 from MAL, 3× 429 |
| ~11 s block | 500 ×2 in 8.2 s | 200 ×2 in ~10 s in one run, 503 in 10.6–11.9 s in another |
| ~25 s block | not run | 503 `DATABASE_UNAVAILABLE` ×2 in ~21.8 s, `Retry-After: 10` |
| MAL timing out, 24-hour row | 200 stale | 200 stale |
| MAL timing out, no row | 504, `unknown` | 504, `error` |

**The window is counted from the request, and that was measured, not assumed.** The first version opened it at the first refusal. On the ~25 s block a read waited ~21 s in D1's queue and succeeded, the write after it was refused, and the retry stretched the request to 32.4 s, where the code without retries fell back to its stale copy at ~23 s. What no window can fix: a statement D1 keeps queued for ~20 s costs ~20 s, with or without retries.

**Lab notes.** At 3.3 s and 4.5 s of CPU, requests only waited in the queue. From ~5.7 s, D1 answered `Too many resources consumed within a 10 second window` until the burst left its trailing 10-second window, ~7–10 s after the block; how long varied by run. Production's variant was `Requests queued for too long` (a full queue under real traffic, refused at once). Both take the same code path.

**Still open.** Why D1 overloads 88–331 times a day while it spends ~0.4% of the time executing statements. The 03:07 stall had no visible slow statement, and GraphQL `d1QueriesAdaptiveGroups` omits queries issued through the API (a 7.8 s diagnostic scan never appeared there). The known heavy statement was `ORDER BY RANDOM()` on `/v1/random/*`: 7.3M rows read in 125 calls, p99 1.6 s. Replaced on 2026-11-18 by a draw by key that reads 164 rows — see "Random picks without a table scan". After the fixes, no overload of its own on 2026-11-17 or 18 — see "Measured after the D1 fixes" below.

## Single-episode titles have no episode page (2026-11-16)

Found in the post-deploy check of 2026-11-16: 501 of the 1,224 `404`s between 20:00 and 21:00 UTC were `/v1/anime/:id/episodes`, from browsers (Hungary, Poland) asking for the same titles over and over — `57555` seventeen times, `28851` fourteen.

**What MAL does.** A title with one episode (a movie, an OVA, a special) has no episode page: `/anime/28851/x/episode` answers 404. So does `/anime/99999999/x/episode`, an id with no title, and the two pages are identical down to the visible text (1,936 characters each). Only the title's own page differs: `/anime/28851` is 200, `/anime/99999999` is 404. Measured on `28851`, `57555` and `52742` (all "Episodes: 1") against anime `1` (26 episodes, episode page 200).

**What changed.** A 404 on the episode page now asks whether the title exists — the stored detail row first, then MAL's title page, unparsed — and answers `200` with `data: []` when it does. The empty list is cached under the episodes key and parser version like any page, so the next request is a hit. An id with no title is still `404 NOT_FOUND`. Only a 404 takes this path: a timeout or an upstream error stays an error, because an empty list cached for six hours would hide a real title's episodes.

**Measured on `wrangler dev --remote`:**

| request | before | after |
| --- | --- | --- |
| `/v1/anime/28851/episodes`, first | 404 in 0.75 s | 200 `[]` in 2.05 s, `miss` |
| same, second | 404 in 1.53 s (MAL again) | 200 `[]` in 0.17 s, `hit` |
| `/v1/anime/99999999/episodes` | 404 in 0.72 s | 404 in 1.12 s |
| `/v1/anime/1/episodes` | 200, 26 episodes | 200, 26 episodes |

**Cost moved, not removed.** An id with no title now costs two MAL fetches (the episode page and the title page) instead of one, and is still not cached, since no 404 is (it is since 2026-12-24, see "A 404 is remembered"). None of the repeated 404s in the sample was such an id. No parser-version bump: nothing that used to succeed changes.

## Cache retention (2026-11-16)

Nothing ever deleted a cache row. On 2026-11-16 the production database was 4.46 GB of D1's fixed 10 GB ceiling (the documented limit "cannot be further increased"), having grown from 1.90 GB on 2026-10-16 — 83 MB a day on average, ~36 MB a day in November.

**What was in it.** Measured without scanning a production table (the queries that did scan caused real 500s, see the D1 overload section above): `max(rowid)` for row counts, twenty windows of 100 rowids for a uniform sample, payload sizes read by primary key.

| | rows | in the sample | expired |
| --- | --- | --- | --- |
| `cache_entries` | 2,270,868 | 53% `user:<name>:friends` | 71% more than 7 days ago, 11.5% more than 30 |
| `catalog_lists` | 1,961,351 | 60% friends lists; 21% character `full`/`media`/`pictures` | — |

The friends lists came from one client: user agent `manga-recsys-scraper/1.0`, 1,004,800 requests to `/v1/users/:name/friends` in 30 days, 60–69 thousand a day from 2026-10-19 to 2026-10-29 and again 2026-11-04 to 2026-11-08, just under the per-IP rate limit; it stopped on 2026-11-09. Their payloads average 745 bytes (median 196, n=100), so the friends lists account for roughly 1.3 GB including their cache rows and keys.

**D1 gives the space back.** Measured on the preview database, since the documentation does not say: 50,000 rows of 1 KB took it from 1.32 MB to 69.8 MB, and deleting them brought it back to 1.41 MB at once.

**What runs.** `triggers.crons` in `wrangler.jsonc` calls `scheduled` (`src/scheduled.ts`) every ten minutes. What a run does changed on 2026-12-25, and the end of this section describes it. Until then `CacheRetentionService` pruned in batches of 500: `RetentionRepository.pruneExpiredBefore` deleted the oldest cache entries that expired before the cutoff (now minus 14 days) through `idx_cache_entries_expiry`, and in the same `batch()` the `catalog_lists` payloads stored under the same keys. A payload kept anywhere else — the detail tables, which `/v1/random/*` draws from, and the user list entries — stays; only its cache row goes. One run stops after 30 batches, or as soon as a batch comes back short, with a second between batches; the loop is bounded by attempts, so a refusing database is asked at most 30 times. The cron builds its store with no retry window, and the first failure ends the run: the next run is ten minutes away.

**Why 14 days.** An entry is refreshed whenever it is requested after it expires, so one that expired 14 days ago has not been served fresh in two weeks. Deleting it costs only the stale copy for something nobody asked for since.

**Measured.** One batch of 500 keys costs ~6 ms of SQL across both deletes on the preview database, and 1,000 rows give back ~1.15 MB. Rehearsal on `wrangler dev --remote --test-scheduled` against the preview database, with 17,000 expired rows:

| run | batches | cache rows | payloads | database after | stopped by | wall time |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 30 | 15,000 | 15,000 | 3.8 MB (from 22.2 MB) | cap | 34.8 s |
| 2 | 5 | 2,000 | 2,000 | 1.32 MB | drained | 4.8 s |

During run 1 a cached route answered 30 of 30 requests with 200, median 0.17 s and maximum 0.30 s — the same as before the run (0.16 s). The 61 rows of the `anime` table were untouched.

At this pace production's backlog (~1.6 million expired rows) clears in about a day, after which a run deletes only what expired that day. Each run logs `type: cache_retention` with the counts, the database size after the last batch and why it stopped.

**Measured in production** (2026-11-17 01:00 to 2026-11-18 14:00 UTC, Workers Logs): 222 runs, none failed; 1,242,658 cache rows and 1,148,861 payloads deleted. The backlog was smaller than estimated and drained after 81 runs at the cap (~13.5 h); the 141 runs since stopped as `drained`. The database went from 4.461 GB (2026-11-17) to 2.678 GB (2026-11-18), D1 storage analytics.

**A failed refresh restarts the clock (2026-12-13).** "Expired 14 days ago" means "nobody asked for it in 14 days" only while refreshes succeed: a request after the expiry refreshes the row and moves the expiry forward. A refresh that fails leaves the expiry where the last good fetch put it. Since 2026-12-07 MyAnimeList answers the profile and list pages fetched from Cloudflare with a bot challenge (`202`, `x-amzn-waf-action: challenge`, 2,255 bytes, measured 2026-12-13), so every user resource has been served stale with `refreshFailed: true` since then — and the cron would have deleted the cache rows of users requested every day, with the `catalog_lists` payload for friends, clubs, reviews and recommendations, turning their `200` into a `502`. The first would have been AMayacrab's lists, fetched 2026-12-02T15:02Z, on 2026-12-16.

Now a refresh that fails while a stored copy is served moves that row's `expires_at` to one TTL before now and sets `source_status` to `refresh_failed` (`recordFailedRefresh` in `cacheable.ts`, SQL in `CacheRepository`). The row stays expired and outside the stale-while-revalidate window, so the next request still tries MyAnimeList first and still gets `refreshFailed: true`; only the cron's clock restarts, and a copy nobody asks for still goes about two weeks after the last request (between 13 and 14 days, less the TTL, because of the day of slack below). Not when MyAnimeList answers that the page is gone or hidden (`NOT_FOUND`, `PRIVATE_PROFILE`, `PRIVATE_CLUB`, `GONE_OR_HIDDEN` in `cacheable.ts`): the copy is still served stale, but a profile deleted, renamed or made private goes on the schedule its last good fetch set, as `/privacy` promises. The write is skipped while the expiry is less than a day behind that target, so a resource whose refresh keeps failing costs one D1 write a day, not one per request. It only applies while the row still holds the copy that was read (`fetched_at` matches) and never moves the expiry back; the next successful refresh writes `source_status = 'success'` again. **Reading production:** on a `refresh_failed` row, `expires_at` is the last failed attempt minus the TTL, not `fetched_at` plus the TTL.

**Since 2026-12-25 the cleanup walks the table instead of asking for the oldest expiry (issue #66).** `RetentionRepository.prunePage` reads the next 500 entries by `rowid` and deletes the ones that expired before the cutoff, with their `catalog_lists` payload and their refresh lease. A run does 30 pages with a second between them and saves where it stopped (`internal:cache-retention:position` in `catalog_lists`). The first failure still ends the run, and the next one starts at the page that failed. A pass over the table starts twelve hours after the last one did, so a small self-hosted table is read twice a day and not 144 times; until then a run logs `stoppedBy: rest` and reads only the position. Production had some 990,000 entries that day (40 windows of 100 rowids), a pass of about eleven hours, so an entry goes at 14 days and up to half a day more. A page of 500 reads 500 rows in 0.27 ms on the preview database, the same as the old query did through the index.

What it buys is the index: `idx_cache_entries_expiry` was rewritten by every refresh, 376,000 rows a day. Dropping it took 2.8 ms on the preview database with 100,000 entries, and is billed as one row. Creating it again took 78 ms there and writes one row per entry.

## What a refresh writes in D1 (2026-12-25)

D1 bills rows written, and an index entry is a row. Production was writing 1.87 million a day (24 hours to 2026-12-25 14:00 UTC), a pace of 56 million a month where the paid plan includes 50. Issues #66 and #87. The same statements on the preview database, before and after:

| | rows before | rows after |
| --- | --- | --- |
| a list nobody had asked for | 7 | 5 |
| a list that came back the same | 5 | 2 |
| a list that changed | 5 | 3 |
| a user list of 300 entries, new | 1,200 | 900 |
| the same list, two hours later, unchanged | 1,500 | 0 |
| the same list with one score changed | 1,500 | 2 |

The user list rows are besides the lease and the cache entry. In practice some entries change on every read: MyAnimeList's API answers the same picture as `.jpg` one time and `.webp` another, on 8 of 399 entries read again after a minute and a half and on 111 of 300 against a copy some hours old. Each costs two rows, where every entry cost five.

Nothing in an answer changed; how each cut works is in `docs/agent-guide/cache.md`.

## D1 internal errors answer 503 (2026-11-17)

The day after the overload fix shipped, the post-deploy check found 88 `500 INTERNAL_ERROR` in one burst: from 19:30:43 to 19:31:28 UTC on 2026-11-16 the production database executed no statement at all (D1 analytics, per second), and every request that reached it failed in ~10 ms with `D1_ERROR: internal error; reference = <id>` — 88 different reference ids. The overload fix did not cover this message on purpose: it retries only failures that prove the statement never ran.

Cloudflare's D1 documentation has no entry for `internal error; reference`. The nearest is API code 7500, "a platform-side storage event made the database temporarily unavailable", with the advice to retry with backoff; nothing says whether a write that failed this way was applied.

**What changed.** `retryingD1` now turns two platform failures into `StoreUnavailableError` on the first attempt, without retrying: `D1_ERROR: internal error; reference = …` and `Internal error in D1 DB storage caused object to be reset` (the database restarted, possibly under a statement). The HTTP layer answers them like an exhausted overload: `503 DATABASE_UNAVAILABLE`, `Retry-After: 10`, logged as `database_unavailable` with D1's message, reference id included. Not retried, because the refresh lease is a conditional upsert that must not run twice, and because a 45-second outage outlasts the 12-second window anyway. `Network connection lost` and SQL errors are still `500`.

The `503` message changed from "temporarily overloaded" to "temporarily unavailable" — with an internal error landing there too, "overloaded" would point whoever reads it at the wrong cause.

**Verified by test, not live.** An internal error cannot be produced on demand in `wrangler dev`, so the evidence is the exact production messages driven through the adapter and through the real app: the route answers `503` and each of the two reads `withCache` starts is tried once. Four mutants — no translation, translation with retries, any `D1_ERROR` treated as a platform failure, the old message — each fail the tests that name them.

## Empty news pages (2026-11-18)

**What broke.** On 2026-11-18, 135 of the day's 140 Worker `502`s were `/v1/anime/:id/news` — one client (`curl/7.88.1`) polling nine titles every hour from 03:00 UTC. All nine have no news. MAL's empty news page is the heading and nothing else: no "no news" notice, measured on anime 124/26, manga 120000 and person 60000. The required marker was `read more`, which only items carry, so every title without news answered `502 UPSTREAM_SUSPICIOUS` — and a 502 is never cached, so every poll refetched the page.

**The marker is now the heading, `<h2 class="mb8">News</h2>`** (`NEWS_PAGE_MARKERS`, used by anime, manga and people). It is on every news page, with items or without, and it is not on the title's detail page — which matters, because that is what MAL serves for a sub-path it does not know. An id with no title is still a 404 from MAL (`/anime/99999999/x/news`).

| page | heading | items |
| --- | --- | --- |
| anime 21, manga 2, person 1 | yes | 30, 25, 2 |
| anime 124 and 26, manga 120000, person 60000 | yes | 0 |
| anime 124 detail, and `/anime/124/x/bogussubpath` (detail fallback) | no — `<h2 id="recent_news">Recent News</h2>` instead | — |
| anime 99999999 | 404 | — |

**An empty list is the parser's call.** With the heading present and no item after it, `parseNews` returns `[]`, cached like any page. A page that lists items and yields none of them still throws: cached as empty for the TTL, a markup change would hide every item.

**A second bug, in the same parser.** Items were cut at the picture block (`picSurround`), so an item without a picture was merged into the item before it and lost — manga 4632 lists 13 items and returned 12. Items are now cut at MAL's separator (`<div class="borderClass"></div>`) and every one has its title paragraph; the picture is optional (`imageUrl: null`). `NEWS_PARSER_VERSION` = `news-html-v3`, since a value changes for pages like that one.

**Checked on `wrangler dev --remote`, both ends:** the nine polled titles, manga 120000 and person 60000 answered `200` with `data: []` (production: `502`), and the second request was a cache `hit`; manga 4632 answered 13 items, one without a picture (production: 12); anime 21 30 items, person 1 2 items, anime 99999999 `404`.

## Measured after the D1 fixes (2026-11-18)

The day-long check the overload fix was waiting for (`ea5847b0`, 2026-11-16 17:00 UTC; internal errors as 503 from `4cc1eafb`, 2026-11-17 01:43). Worker invocation analytics and Workers Logs, per UTC day — exact counts, not the sampled 7-day view. 2026-11-18 runs to 14:00 UTC.

| | 11 to 16 Nov (per day) | 17 Nov | 18 Nov (to 14:00) |
| --- | --- | --- | --- |
| Worker `500` | 88–329 | **0** | **0** |
| Worker `503` | 24–59 | 17 | 1 |
| `unhandled_error` (15 Nov) | 331 | 0 | 0 |
| `d1_retry_recovered` | — | 9 | 0 |
| `database_unavailable` | — | 1 (overload) | 1 (internal error) |
| `/v1/anime/:id/episodes` 404 share (zone) | 4.7–5.4% | 0.05% | 0.05% |
| CPU p50 | 2.29–2.87 ms | 2.51 ms | 2.34 ms |

The 17 November retries and its one `database_unavailable` all came from a diagnostic query run against production that day (the `min()`+`max()` scan below); there was no other overload on either day. The one on 18 November was an internal error, answered `503` as designed. The `503`s that remain are `UPSTREAM_UNAVAILABLE` — MyAnimeList failing — at their usual level.

Why the overloads stopped is not settled. They stopped as the retention drained the database from 4.46 to 2.68 GB, and also after the friends-list scraper behind most of that data had gone quiet; neither is proven to be the cause.

## MyAnimeList challenges profile and list pages fetched from Cloudflare (2026-12-07)

Every `/v1/users/:username/*` route that reads a profile or list page has failed to refresh since about 2026-12-07 16:00 UTC: the profile, `statistics`, `favorites`, `userupdates`, `full`, `about`, `friends`, `clubs`, `reviews`, `recommendations`, `animelist` and `mangalist`. The last refreshes seen in production were Xinil's favorites and updates, at 15:55 UTC that day; one other user's favorites did refresh later, on 2026-12-10 at 03:07 UTC (seen 2026-12-22). A cached user is served stale with `refreshFailed: true`; a user nobody cached answers `502 UPSTREAM_SUSPICIOUS`. `/v1/users?q=` (`users.php`) and every catalog route still refresh.

**What MyAnimeList sends.** Measured on 2026-12-13 from a Worker on Cloudflare's network (`wrangler dev --remote`, colo POA), with this API's user agent:

| URL | from the Worker | from a home connection |
| --- | --- | --- |
| `/profile/Zel` | `202`, 2,255 bytes, `x-amzn-waf-action: challenge` | `200`, 75 KB |
| `/animelist/Zel?status=7` | `202`, 2,243 bytes, `x-amzn-waf-action: challenge` | `200`, 1.3 MB |
| `/anime/1` | `200`, 203 KB | — |
| `/users.php?q=xinil` | `200`, 48 KB | — |

The `202` page loads AWS WAF's `challenge.js` and reloads itself once a browser has solved the challenge (`tests/fixtures/users/aws-waf-challenge.html`, tokens redacted). Production logs said the same before anyone looked at the page: `profile_source_rejected` with `status: 202`, `sizeBytes: 2255`.

**Why there is no fix in code.** The challenge is passed only by running its JavaScript in a browser. The source policy rules out a headless browser, and anything else would be getting around a bot check the site added on purpose. Since this change the page is classified as `challenge_or_login`, by `window.gokuProps =`, the challenge page's own configuration (`AwsWafIntegration` alone would not do: the same SDK can sit on an ordinary page; none of the profile, list or anime pages fetched on 2026-12-13 carries either). It used to fail the marker check and be logged as `required_structure_missing`, which reads like parser drift. Callers see the same `502` as before.

**Reading production.** `wrangler tail --format json`, filtered on `profile_source_rejected` (the list routes do not log why MyAnimeList was refused): `reason: challenge_or_login` with `status: 202` is this block; `required_structure_missing` is a page MyAnimeList changed.

Since 2026-12-30 these pages are asked for about twice an hour, not on every request, so few of these lines appear. `profile_pages_challenged` is logged for each challenge, whichever profile route asked, with how long nothing is asked after it (`retryAfterSeconds`). A `profile_source_rejected` with `status: null` was answered from the stored challenge, with no fetch.

**What changed on 2026-12-13.** `animelist` and `mangalist` can refresh again, from MyAnimeList's official API, once the Worker has a client id: next section. The other routes above read the profile page and stay blocked; the API cannot replace it.

## User lists from MyAnimeList's official API (2026-12-13)

The owner's decision on the block above: do not get around the challenge, read the lists from MyAnimeList's official API v2 instead. With the `MAL_CLIENT_ID` secret set (a client id from `https://myanimelist.net/apiconfig`, `npx wrangler secret put MAL_CLIENT_ID`), `GET /v1/users/:username/animelist` and `/mangalist` refresh from `https://api.myanimelist.net/v2/users/:username/animelist` (or `/mangalist`) with the `X-MAL-CLIENT-ID` header. Without the secret, or with a blank one, nothing runs differently from before: no request reaches the API. Code: `MalApiClient` (`src/source/mal-api-client.ts`) behind the `UserListSource` port, the mapping in `src/parsers/user-list-api.parser.ts`, the order and the fallback in `UserService.mediaList`.

**What the API answers a Worker.** Measured on 2026-12-13 from a throwaway Worker on Cloudflare's network (`wrangler dev --remote`, colo POA, this API's user agent) and from a home connection, without a client id since none existed yet:

| Request | from the Worker | from a home connection |
| --- | --- | --- |
| `api.myanimelist.net/v2/users/Xinil/animelist?limit=1`, no client id | `403`, JSON `{"message":"","error":"forbidden"}` | the same |
| the same, a user that does not exist | `403`, the same JSON | the same |
| the same, a wrong client id (`animelist` and `mangalist`) | `400`, JSON `{"message":"Invalid client id","error":"bad_request"}` | the same |
| `myanimelist.net/animelist/Xinil?status=7` (control) | `202`, `x-amzn-waf-action: challenge` | — |

Measured twice, the second time at 16:27 UTC (colo POA again, the same answers from both places; the challenge came with an empty body that time). So the API is not behind the challenge the list pages get. What it answers a valid client id from a Worker was not measured: that needs the client id this change waits for.

**The request.** `fields=list_status,num_episodes` (anime) or `list_status,num_chapters` (manga): `list_status` carries the status, score, progress, start and finish dates and last update; the episode or chapter count is the one node field beyond the id, title and picture that the response shape needs (`total`). `limit=1000`, the endpoint's largest page. `nsfw=true`, because the list page shows every entry and the API leaves NSFW titles out unless asked. `sort=anime_title` (`manga_title`), so offsets stay put while the pages are read. The next pages come from `paging.next`, followed only while it points at the same list on `https://api.myanimelist.net/v2` (the client id goes with every request; the username's case may differ) and never twice to the same URL. A parameter above that `next` leaves out is put back, so a dropped `nsfw` or `fields` cannot read the rest of the list without its NSFW titles or its statuses. At most 6 pages: 6,000 entries, the ceiling the list pages already have; a list still going after that answers `501 LIST_TOO_LARGE`, as the list pages would. Six pages that hold fewer than 6,000 entries and still point to a seventh are the API not paging as asked, not a large list: that falls back.

**The mapping, field by field.** The response shape does not change: same fields, same types, same order (`ORDER BY title` over D1), same `LIST_PARSER_VERSION` and cache key, so a list stored from the list pages is simply replaced at its next refresh.

| Response field | API field |
| --- | --- |
| `malId`, `title` | `node.id`, `node.title` |
| `imageUrl` | `node.main_picture.medium`, else `.large`, else `null` |
| `status` | `list_status.status`, in the list page's words: `on_hold` → `on hold`, `plan_to_watch` → `plan to watch`, `plan_to_read` → `plan to read` |
| `score` | `list_status.score`; `0` → `null` |
| `progress` | `list_status.num_episodes_watched` / `num_chapters_read`; `0` → `null` |
| `total` | `node.num_episodes` / `num_chapters`; `0` (not known yet) → `null` |
| `startedAt`, `finishedAt` | `list_status.start_date`, `finish_date` (`YYYY-MM-DD`); a date set without a day → `null` |
| `updatedAt` | `list_status.updated_at`, as an ISO timestamp in UTC |

Two values can differ from a list read from the list pages. `imageUrl` is the API's picture (`https://cdn.myanimelist.net/images/anime/1244/138851.jpg`) where the modern list page gives a resized one (`.../r/192x272/images/anime/1244/138851.jpg?s=…`). And a user on the classic list layout now gets `status`, `startedAt`, `finishedAt` and `updatedAt`, which that table never carried.

**Answers and fallback.** The API's own JSON `403` is a private list → `403 PRIVATE_PROFILE`; its `404` is a user that does not exist → `404 NOT_FOUND`. Both are final: the list pages are not tried, and a stored copy is served stale without restarting its retention clock, the rule a private or deleted profile already follows. Everything else falls back to the list pages, which is how the route behaved before: `400` (a wrong client id), `401`, `429`, `5xx` and timeouts (retried once first), a non-JSON answer (a WAF page with any status, so a block can never turn every user private), a `200` without `data[]`, a bad `paging.next`, an entry without a `list_status` (the `fields` not honoured would otherwise blank every status and score), an entry the schema refuses, and the two cross-checks below. While the list pages stay challenged, a fallback ends as before: a stored copy served stale, or `502 UPSTREAM_SUSPICIOUS`.

**Cross-checks kept.** The list is still compared with the profile's `totalEntries`; a shortfall falls back instead of being stored. That counter cannot refresh while the profile page is challenged, so a user who removed entries since keeps the stored list, as today, rather than risking entries the API left out. An empty list is stored only when nothing is stored for that user, where the list pages answered `502` for an empty list (they cannot tell it from a broken page); over a stored list it falls back, because a list that went private and came back as empty data would look the same.

**Not verified yet.** That a `403` with a valid client id means a private list, and a `404` a user that does not exist, is inferred (without a client id the API answers `403` for everyone, existing or not); the first `official_list_refused` lines with `status: 403` and `404` in production settle it. The fixtures `tests/fixtures/users/official-*list.json` follow the documented response shape and are not captured bytes; replace them with a real page once the secret exists.

**Profiles cannot follow.** API v2's user endpoint serves only `@me`, the account an OAuth token belongs to, with no way to ask for another user. The profile, `statistics`, `favorites`, `userupdates`, `full`, `about`, `friends`, `clubs`, `reviews` and `recommendations` stay on the profile pages and stay stale while those are challenged.

**Refresh lease.** One refresh can read the API's 6 pages and then the list pages' 20, so `listRefreshLeaseSeconds` adds the API's pages when the source is configured.

**Reading production.** `wrangler tail --format json`: `official_list_refreshed` (entries, pages) is a list the API refreshed; `official_list_fallback` names why the list pages were used instead (`reason`: the source kind, `list_status_missing`, `below_declared_total`, `empty_over_stored_list`…); `official_list_refused` carries the status and MyAnimeList's own `error` and `message` for every JSON refusal; `official_list_retry` and `official_list_fetch_failed` are the network.

## User statistics counted from the lists (2026-12-20)

**Why.** The profile page has been challenged since 2026-12-07 (above). MyAnimeList Support answered the owner on 2026-12-15 that it gives no individual permission and points at the official API, whose user endpoint serves only `@me`. The owner's decision: keep `/v1/users/:username/statistics` answering from what the official API does give, and never get around the challenge. Measured on 2026-12-20 in production before the change: `ZeroCrystal` and `nekomata1037` answered `502 UPSTREAM_SUSPICIOUS` on the profile and `statistics`, while `ZeroCrystal`'s `animelist` answered `200`, `X-Cache-Status: miss`, from the API.

**What it does.** `UserService.statistics` reads the profile as before. When the profile throws, or comes back stale with `refreshFailed`, and the Worker has a client id, it reads both lists through `mediaList` (the same cache, lease and guards as the list routes) and counts them (`statisticsFromLists`, `src/domain/statistics-from-lists.ts`). The answer carries `X-Statistics-Source: lists`.

| Field | Counted as |
| --- | --- |
| status counts, `totalEntries` | entries per `status`, and all of them |
| `meanScore` | mean of the entries with a score, two decimals; `0` with none, as the profile shows |
| `episodesWatched`, `chaptersRead` | sum of `progress`; MAL's counter adds rewatches, so it can be higher |
| `rewatched`, `reread`, `daysWatched`, `daysRead`, `volumesRead` | `null`: the stored entries carry none of them |

**Choices.** Without a client id nothing is tried, because the list pages are challenged like the profile. Over a stale profile (`meta.stale`, whether its refresh failed or another request holds the lease), the lists win when they refreshed, or when their copy is newer than the profile's even though their own refresh failed: the answer is the most recent copy there is. A list the API answers `404` for turns the route's answer into `404 NOT_FOUND`; a private list with no profile copy stored turns it into `403 PRIVATE_PROFILE` (2026-12-21, below); any other list failure keeps the profile's answer (the stale copy, or its error). The counted statistics are never written to the profile's statistics row, which holds the counter the list refresh checks itself against (`declaredTotalShortfall`).

**The counter check, aged out (same day).** That check used the counter stored before 2026-12-07, so a user who has since removed entries had every API list refused as short, fell back to the challenged list pages, and kept the old list and the old statistics for good. `declaredTotalShortfall` now ignores a counter whose profile was fetched more than two days ago (`DECLARED_TOTAL_MAX_AGE_MS`). Where the profile page refreshes (a self-host off Cloudflare), the counter stays fresh and the check stays on.

**When the API fails (same day).** Every API failure other than its own `403`/`404` — an error status, a timeout, a `429`, a challenge, a client that threw, items the parser does not recognise — is logged at error level as `official_api_unavailable` (`user`, `mediaType`, `reason`, `code`, `status`), on top of the `official_list_fallback` warning. Filter `wrangler tail --format json` on it: with the list pages challenged it is the one failure that leaves every uncached list without a source. When the list pages then fail as well, the caller gets the API's failure (`503 UPSTREAM_UNAVAILABLE`, `504 UPSTREAM_TIMEOUT`, `429 UPSTREAM_RATE_LIMITED`, or `502 UPSTREAM_SUSPICIOUS` for an unrecognised answer), not the list page's `502`, which pointed at the wrong source.

**A private list (2026-12-21).** With no profile copy stored, a private list used to end in the profile's own error, `502 UPSTREAM_SUSPICIOUS` with the challenge message, which hid the real reason. It now answers `403 PRIVATE_PROFILE`, saying the list is private and the profile page could not be read, whatever the profile's own error was (`PRIVATE_LIST_STATISTICS` in `user.service.ts`). Over a stored profile copy, a private list still gives way to that copy, served stale. Measured on 2026-12-20: `GET /v1/users/nekomata1037/statistics` → `502`, its manga list being private.

## What the profile routes cannot get back (2026-12-20)

**The user search does not reach the profile.** `/v1/users?q=` for `xinil`, `abcde` and `naruto` answered `200`; for `ZeroCrystal`, `nekomata1037` and `zerocrysta`, `502`. A query that matches one user exactly, or leaves only one result, makes MyAnimeList redirect to that user's profile page, which is challenged. So the search cannot stand in for the profile of the user asked for (`docs/plans/profile-without-page/slice-02-profile-basics-from-search.md`).

**The challenge says its name.** The profile, `favorites`, `userupdates` (until 2026-12-24, below), `full`, `about`, `friends`, `clubs`, `reviews` and `recommendations` have no other source. With no cached copy they still answer `502 UPSTREAM_SUSPICIOUS`, the code callers already handle, but `sourceError` now gives the message `CHALLENGED` ("MyAnimeList answered this server with a bot challenge instead of the page, and no copy of it is cached.") whenever the page was classified `challenge_or_login`. Any other suspicious page keeps "Unable to refresh this resource.".

**The message says what a caller can do about it (2026-12-22).** For a page under `/profile/` (`metadata.finalUrl`, so a user search redirected to a profile counts too), `sourceError` now says since when MyAnimeList blocks these pages, that its official API does not offer the data for other users, and that a retry does not help while the block lasts (`profileBlocked`; the favorites route names favorites). `statistics` has its own message, because the lists are a second source. `CHALLENGED` stays for every other challenged page, such as the list pages. Code and status do not change.

**A stale copy says why (2026-12-22).** When the refresh failed on a challenged profile or list page, the response carries `X-Stale-Reason: source-blocked`. It is a header, like `X-Statistics-Source`, so `meta` keeps its shape. It is not sent when the copy is stale for any other reason, or while another request is refreshing.

**One challenge answers for every profile page, for up to 30 minutes (2026-12-30, issue #77).** `friends` answered `502` about 4,100 times in the seven days to 2026-12-24, and each one asked MyAnimeList again for a page it refuses, wrote two D1 rows for the lease and took 0.6 to 0.9 s. A challenge is now remembered in one `cache_entries` row, `internal:profile-pages:challenged` (`ProfilePages`, `src/services/profile-pages.ts`). Until that row expires, a route that needs a page under `/profile/` answers what the failed refresh would have answered, with the same code, message, `meta` and `X-Stale-Reason`, without a lease or a fetch. Then one request tries. A page that opens deletes the row, so the routes come back on their own: the first request made after the row expires finds the block gone. A challenge writes the row again, for twice as long: 1 minute after the first one, then 2, 4, 8, 16 and 30, and 30 from there on. The time before is the row's own `expires_at` minus `fetched_at`. So one challenge by itself, with no block behind it, closes these pages for a minute and not for half an hour.

- **Under it:** `/v1/users/:username` and its `full`, `about`, `favorites`, `friends`, `clubs`, `reviews` and `recommendations`, the profile half of `statistics` and `userupdates` (which go on to read the lists), `/v1/random/users`, and the same routes at `/v4`.
- **Not under it:** `animelist` and `mangalist`, from the official API or from the list pages; `/v1/users?q=`, even when MyAnimeList redirects it to a profile (in the three days to 2026-12-30 it went to MyAnimeList twice, and both answers were `200`); every route that is not about a user, which never reads the row. Nor does a fresh copy: the row is read after the cache missed.
- **Only a challenge counts.** A user that does not exist, a private profile, a timeout, a `5xx` or a page without its structure neither writes the row nor changes how long the next challenge lasts.
- **A request waits for its own try.** `full` reads the profile page more than once. When the refresh of an old profile behind its response is the one trying, the favorites and the updates of the same request wait for what it finds. Other requests do not wait: they get the blocked answer at once.
- **The retention clock still restarts** on a copy served this way (`recordFailedRefresh`, at most one write a day), or the copies would be deleted 14 days later.

**What the official API has beyond its documentation, measured without a client id (2026-12-22).** Without one, a route that exists answers `403` and a route that does not answers `404`:

| Route under `https://api.myanimelist.net` | Answer |
| --- | --- |
| `/v2/users/{name}/favorites`, `/v2/users/@me/favorites` and variations | `404`: there is no favorites route |
| `/v2/characters/{id}`, `/v2/people/{id}`, `/v2/anime/{id}/characters` | `403`: they exist, and are not in the public documentation |

So favorites have no source but the profile page. The undocumented routes are not used here: nothing says they will stay or what they answer.

**"Just a moment" and "access denied" do not count on a page MAL wrote (2026-12-22).** The validator looked for the two phrases anywhere in the page, and MAL's search page repeats the query, so `/v1/manga?q=just a moment` was refused as a challenge. A page whose `<title>` ends in `- MyAnimeList.net` is no longer checked for them; every page fetched that day had such a title, and a block page does not. `cf-chl`, `challenge-platform` and `window.gokuProps =` still count anywhere.

Since 2026-12-29 the same goes for the other markers (`cf-chl`, `challenge-platform`, `window.gokuProps =`): anybody can write them in the text of a profile, and one page read as a challenge now stops every profile page from being asked for.

## Last updates read from the lists (2026-12-24, #76)

`/v1/users/:username/userupdates` was listed with the routes that have no other source. It has one: each entry of the lists the official API gives has the time of its last change, which is what the "Last Updates" of a profile are made of. When the profile page cannot refresh, the route answers with the three entries of each list that changed last (`updatesFromLists`), with the header `X-Updates-Source: lists`. It is the same path as the statistics: the lists win over a stale copy when they refreshed or are newer than it, a private list with no copy stored is `403 PRIVATE_PROFILE`, and without a client id nothing is tried. The lists are the ones already cached for two hours, so no new kind of request goes to MyAnimeList.

The fields are the profile's. `date` keeps its text in Pacific time, always with the year (`"Apr 19, 2021 2:44 PM"`); the page writes recent ones as "3 hours ago", which would be false in a cached answer. A planned title has `progress` and `total` `null`, as on the page; a count of 0 is `null` too, as in the list routes, where the page writes 0.

**Compared with the page.** Stored copies of the page against the stored lists of the same users, for the 10 feeds whose three dates are all still the ones in the list: the same three titles in the same order in 7. In the other 3 the page leaves out a recent entry, in 2 of them only dropped ones. Other pages do show dropped entries, so there is no rule to copy: nothing is left out here. Title, status, score and progress are the same in all of them, and the picture too unless MyAnimeList changed it since.

## Lists that stopped at the first page (2026-12-22)

Until this date `/v1/anime/:id/videos/episodes`, `/v1/anime|manga/:id/news`, `/v1/watch/promos` and `/v1/anime|manga/:id/userupdates` returned MAL's first page, said nothing about the rest, and refused `page` as if it were a typo. They take `page` now, one MAL page per request, and carry `meta.pagination`.

| Route | MAL's parameter | Rows per page | Link to the next page | Past the end |
| --- | --- | --- | --- | --- |
| `videos/episodes` | `?p=2` | 40 | `More` | 200, "No episode video has been added to this title." |
| `news` | `?p=2` | 30 | `More News` | 200, the heading and no rows |
| `watch/promos` | `?p=2` | 30 | `More` | 404 |
| `userupdates` | `?show=75`, counted in rows | 75 | `Next Page` | 404 |

**Measured on 2026-12-22**, on the first and second pages and past the end. One Piece (21) has 28 pages of episode videos, the last with 25. Berserk (manga 2), which had 25 news items on 2026-11-18, has an empty page 2, and the page of 13 items in the fixture of manga 4632 has no `More News` link. Manga 120000 has 30 updates, no `Next Page` link, and a 404 at `show=75`. Pages 1 and 2 of the videos, the news and the promos share no item. None of these redirects to page 1. Not measured: the last page of the promos, and a last page that is exactly full.

**`hasNextPage` is MAL's own link, not the page's size** (`src/parsers/next-page.ts`). Each of these pages links the next one only while there is one, so a row the parser skips does not end the list early. The other paginated routes still derive it from the size.

**A 404 on `userupdates` can be the end of the list or an id with no title**, so past page 1 the title's own page decides between `200 []` and `404`, as for the episodes (see "Single-episode titles have no episode page").

**Cache.** The keys carry `:page:N` on every page, and the stored value is `{ items, hasNextPage }`. The old keys (`…:news`, `…:userupdates`, `catalog:watch:promos:recent`) are no longer read, and the retention cron deletes them. `/v1/anime/:id/videos` is unchanged and keeps its own key, so MAL's first video page is fetched once for each of the two routes.

**`/v1/users/:username/friends` still stops at the first page**, 100 friends, and refuses `page` with that reason. MAL has more under `?p=`, but the page has been behind its challenge since 2026-12-07, so what it does past the first page could not be measured. `/v1/people/:id/news`, `/v1/watch/episodes` and the two `popular` lists also return one page.

## Every route compared with its page (2026-12-24)

One real request to each of the 97 routes, and the MyAnimeList page behind each of the 80 that read one, fetched from a home connection one every nine seconds with this API's user agent. Every field of the detail routes was compared; on the lists, the count, the order and six rows. The nine profile routes were asked to the API only: their pages are the blocked ones, and nothing was sent to them.

| Field | What was wrong | Why |
| --- | --- | --- |
| `background` on manga | `null` for every manga | An anime writes `<h2 id="background">`. A manga writes `<h2 style="…"><div class="floatRightHeader">…Edit…</div>Background</h2>`, with no id. A title without a Background has no heading on either. |
| `about` on characters | ended in `\n\n<div` | The block was cut at `class="normal_header"`, which is inside the next section's tag. The real fixture had been cut at the same place, so the test could not see it. |
| `title` on `top/anime` and `top/manga` | `Gintama&#039;` | Read from the cover's `alt`, which MAL escapes twice. The heading's link is escaped once. |
| `votes` on a title's recommendations | `1` when two people recommended it | The page says "1 more user", singular; the pattern asked for "users". |
| `themes`, `themeSongs` | a song was missing | A third shape of the row, plain text with no span: `S1: "bliss" by milet (eps Special Broadcast: 1-4)`. |
| External links, `website` | `…/The_World&#039;s_Finest…`, a dead link | Only `&amp;` was decoded, or nothing. |
| `random/users` | `502` on nearly every call | See "Random picks" above: it drew from `users` (4,794 rows), of which 21 still had the cache entry the profile flow falls back on. |

Two more were left as issues and answered the same day: #70 (the producer directory page links 931 of the 2,861 producers) with the companies of the stored anime, and #71 (`startDate` and rank on the rankings) with new fields.

## Filters that were refused by mistake (2026-12-24)

`/v1/anime` answered some 39,700 `400`s in the seven days to 2026-12-24, more than its `200`s. Analytics does not keep the query, so a live sample was read with names of parameters only: of 19 refusals, 10 were `producers`, 3 `sfw`, 3 a `q` of more than 64 characters and 1 `order_by=popularity`. MyAnimeList's search does all four.

| Parameter | Sent as | Evidence |
| --- | --- | --- |
| `producers` (anime, one id) | `p=` | Of the titles returned for MAPPA (127), Aniplex with `type=tv` (426) and Sunrise with `q=gundam` (145), the first 100 of each were compared with the stored details: 300 of 300 name the company as studio, producer or licensor. MAPPA's 127 is also what the producer census counts |
| `genres_exclude` | `genre_ex[]=`, one per id | The 100 anime with the most members, minus the 58 that carry Action, are the first 42 of the list that excludes Action, in the same order. The same holds for manga with Action (53) and Romance (20) |
| `sfw` | `genre_ex[]=12` | `r=6` (Rx) with `genre_ex[]=12` finds nothing, so no anime rated Rx is outside the genre Hentai. Jikan's `sfw` leaves out the Rx rating and that genre; for manga it also leaves out the type Doujinshi, which this does not |
| `order_by=popularity` | `o=7` with the direction reversed | Popularity is the place in the members ranking. Without `sort` it starts with the most members |

**Why July got them wrong.** `producers` was tried with "gundam" and Sunrise, which made nearly every Gundam: 145 of 166 results stay, and the first page looks the same. `genres_exclude` was tried with `gx=1`, which does nothing; `genre_ex[]` was not tried.

**`q` goes up to 100 characters**, MyAnimeList's limit in its five searches ("Your search text must be no more than 100 characters in length."). It was 64.

**Cost.** A request that used to be refused now reads one MyAnimeList page when it is not cached. If all 39,700 were such requests and none were cached, that is 5,700 pages a day, 2% of the 282,000 read on 2026-12-24.

## `limit`, types and a maximum score (2026-12-24)

What the searches and the rankings refused most after the filters above: `limit`, and on `/v1/top/anime` `type` and `filter` together. All of it is MyAnimeList's own pages, cut or filtered in their order. No position is computed here.

**Why not our own database.** It has 96% of the anime and 93% of the manga read in the last seven days, so sorting it would cost no request to MyAnimeList. It does not give MyAnimeList's order, because its rows are of different days. Compared on 2026-12-24, place by place:

| List | Places | Same title in the same place |
| --- | --- | --- |
| TV anime by members | 1–100 | 98 |
| TV anime by members | 2,001–2,100 | 42 (up to 8 places away) |
| TV anime by score | 1,001–1,100 | 73 (up to 23 places away) |
| Manga by members | 5,001–5,100 | 47 |

**`limit`** is a window over pages of 50 (`src/services/list-slice.ts`). A window that starts in one page and ends in the next reads both; each page keeps its own cache entry, shared by every window over it. It stops at 50 so that a request never costs more than two pages. It is not on `/v1/users?q=`, whose pages are of 24.

**`type` on the rankings.** MyAnimeList has a tab per type, and each has only its own type in it:

| `topanime.php?type=` | `topmanga.php?type=` |
| --- | --- |
| `tv`, `movie`, `ova`, `ona`, `special` (Special and TV Special together) | `manga`, `novels`, `lightnovels`, `oneshots`, `doujin`, `manhwa`, `manhua` |

`music`, `cm`, `pv` and `tv_special` have no tab: MyAnimeList answers them with the unfiltered list, so they are a `400` here. It takes one tab at a time. A type together with a `filter`, or several types, are therefore picked out of the wider tab, with that tab's `rank`. The members order of the ranking and of the search agree (150 of the first 150 TV anime), but the score order does not (41 of 82 airing TV anime in the same place), so `filter=airing&type=tv` reads the airing tab and not the search.

**Several types, and `max_score`, on the searches.** The form has one type and one minimum score. The rows carry both, so they are filtered here. MyAnimeList's ascending score starts with the titles that have none, so `max_score` sends `score=1` when no minimum was asked for: a title with no score is not a title below 7. With `order_by=score&sort=asc` and at most one type the maximum is where the list ends, and the page asked for is read directly. With `sort=desc` it would be thousands of places down, so that is a `400`.

**Where the reading stops.** 15 pages of a ranking, 5 of a search. The airing tab (339 titles) and the upcoming one (603) end before that; `bypopularity` and `favorite` have tens of thousands. When the list goes on, `hasNextPage` is `false` and `meta.pagination.truncatedAt` is the number of places read.

**A title on two pages.** Each page of MyAnimeList has its own cache entry, read at its own time, so a title that changed place in between is on both or on neither. On both, it is answered once (`41182` was twice in `q=love&type=tv,movie&max_score=6.5` by members, 2026-12-24). On neither, this API cannot know it, and the title is missing until the older page is read again.

**Checked against the site (2026-12-24)**, through the preview deployment, place by place and `rank` by `rank`: `limit` on `/v1/top/anime` (40 places), one type (35, anime and manga), a type with `filter` (37, down to the end of the airing tab), several types with `filter` (60) and three searches by members, with `limit`, two types and `max_score` (70). All the same. A search with no `order_by` cannot be compared that way: MyAnimeList itself gave 12 of 50 titles in the same place in two calls 1.5 s apart (`q=love`), so the titles that tie move between pages there. The end of a list is told by a page with fewer than 50 rows, so a row the parser dropped would end it early: 98 full pages of rankings and searches saved that day all give 50.

**Time.** After the first page the pages of a filter are read five at a time. The worst ranking (`filter=bypopularity` with a rare type, 15 pages) takes 5.5 s with nothing cached and 1.0 to 1.6 s with everything cached, where one by one it took 15 s and 2.7 s.

**Cost.** A request that was refused now reads at most 2 pages with `limit`, 15 in the worst ranking and 5 in the worst search, and only those not cached. All the filtered rankings together are at most 110 pages every 6 hours, however many people ask (anime: 7 airing, 13 upcoming, 15 each for `bypopularity`, `favorite` and no `filter`; manga: 15 for each of three), 440 a day against the 282,000 read on 2026-12-24. No D1 table or index was added: an order of our own would have cost about 1.9 million row writes a month.

## The schedule has hours (2026-12-24)

MyAnimeList's schedule page gives the day of each title and not the hour. The hour is on the title's own page ("Sundays at 23:15 (JST)"), which this API stores for nearly every title: of the 63 titles scheduled on a day on 2026-12-24, 62 had an hour stored, and all 62 name the same day as the schedule.

**`broadcast` on each entry.** The day, time, time zone and text of the title's page, `utc` with the same moment in UTC, and `fetchedAt`, when that page was read. The conversion is a constant nine hours: Japan has no daylight saving time. Any other time zone, and a title with no day and time, gives `utc: null`. The groups stay MyAnimeList's, which are days in Japan: a title at 00:30 on Monday is under `monday` with `utc.day` "Sundays". When the two pages disagree on the day, both are answered as they are and `utc` is `null`: the schedule is the newer page, and the hour may have changed with the day. Of the 83 titles listed that day, 62 had an hour and 21 a text with none ("Not scheduled once per week", "Unknown", "Sundays at Unknown").

**No request added.** The week is joined to the stored rows when it is refreshed, in one read by key of some 130 rows, every six hours at most (`AnimeRepository.broadcasts`). A title never read here has `broadcast: null`; it is not fetched for this.

**What it does not say, on purpose.** The number of the next episode and the weeks with no broadcast. MyAnimeList publishes neither, and counting from the premiere is wrong after the first week that is skipped (decision D7).

**`format=ics`** is the same week as iCalendar (`src/http/schedule-calendar.ts`), a weekly event per title at the published hour. It starts at the first slot after the schedule was read, or at the premiere when that is still to come; a title whose premiere has no day yet has no event. The events have no end, because the schedule has none: a title leaves the file when it leaves the schedule, so the address has to be subscribed to and not imported once. `site/robots.txt` lets `/v1/schedules` through, because Google Calendar does not fetch what that file refuses.

## Several titles in one request (2026-12-24)

`/v1/anime?ids=` and `/v1/manga?ids=` answer up to 50 titles out of the `anime` and `manga` tables, which hold nearly the whole catalog. Details were asked for one by one some 339,000 times in the seven days to 2026-12-24.

| Decision | Why |
| --- | --- |
| Each title is the answer of its detail route, not a search entry | Whoever asks for details one by one changes the address and nothing else |
| What is not stored goes in `meta.notStored`, with a `200` | Fetching it would turn one request into as many as 50 pages of MyAnimeList. The caller decides whether an id is worth a request of its own |
| Nothing is refreshed, however old | The same reason. `meta.stale` is `true` when the oldest title has outlived the 6 hours of the detail route, which is the usual case; each title says its own age in `fetchedAt` |
| `X-Cache-Status: local` | As on the random picks: nothing upstream was asked. An answer with something in `notStored` has `Cache-Control: no-cache`, because that title may be stored a minute later |
| **One request in the rate limits, whatever the number of ids** | The limits protect MyAnimeList and the CPU of the Worker. This asks MyAnimeList nothing, and 50 titles are one D1 statement by key (26 ms, 100 rows read, 737 KB for 50 of the best known anime), less than many single pages cost. Counting 50 would leave no reason to use it |
| 50 at most | The answer stays under 2 MB with the longest titles stored (36 KB for the longest of that sample) |
| `ids` with any other parameter is `400 INVALID_QUERY` | It is not a search: a filter that did nothing would be a silent lie |

A row written by the first version of the parsers, before 2026-07-30, has its genres and studios as plain names. It counts as not stored. A title MyAnimeList deleted after it was read here is still answered, with the `fetchedAt` of that day, where its detail route answers `404`: nothing here asks MyAnimeList whether it still exists.

## A 404 is remembered (2026-12-24)

In the seven days to 2026-12-24 Workers Observability had about 221,000 `404`s in 2.4 million requests (sampled, so orders of magnitude). Some 130,000 were `/v4/*`, answered without reading anything. Some 53,000 were `/v1/anime/:id/full`, and each of those cost a MyAnimeList request, two D1 lease writes and one to two seconds, because `withCache` kept nothing when a refresh ended in `NOT_FOUND`.

**The ids do not exist.** The most asked for were 48374, 42455, 56057 and 54061; MyAnimeList's own public page answers `404` for the four (checked 2026-12-24). Three of the four are still among the MyAnimeList ids AniList gives, so an app that takes its ids from there keeps asking.

**What changed.** When a refresh ends in `NOT_FOUND` and there is no copy to serve, `withCache` writes the `cache_entries` row with `source_status = 'not_found'` and an expiry one hour ahead (`rememberMissing` in `cacheable.ts`). Until then the same key answers `404` from two primary-key reads in D1, with no lease and no fetch, and so does a request that was waiting for that refresh. It follows the parser version like any other row.

| Decision | Why |
| --- | --- |
| One hour, not the six of a page | A title just approved or an episode just listed was a `404` minutes before. One hour already turns any number of requests into at most 24 a day per route and id |
| Not under `user:` | A name can be registered at any moment, and a name somebody typed is not something to keep |
| An expired `not_found` row counts as no row | The retention cron deletes a title's cache entry and keeps its detail row; read as that copy's bookkeeping, the row would serve a deleted title as stale |
| A stored copy is still served stale | Unchanged: nothing is written over the bookkeeping of a copy that exists |

The message of the `404` was "Unable to refresh this resource.", which reads like a failure worth retrying. It now says that MyAnimeList has no such page. The code and the status are the same. An episode with no page, which MyAnimeList answers with a `200` that says so, is remembered too: the first `404` keeps its own message, the repeats carry the general one.

## Health and configuration errors

`/health` started including `data.checks.database` on 2026-07-30 (an **additional** field, nothing removed):
`ok` | `not_migrated` | `not_configured` | `unavailable`. The probe is a `SELECT 1 FROM cache_entries LIMIT 1`.
The HTTP status stays **200 even when degraded** — an uptime monitor watches this route, and a broken database
is not the Worker being down; the diagnosis goes in the body.

Alongside came two error codes that only appear on a misconfigured instance, both **503**:

| Code | When | What to do |
| --- | --- | --- |
| `DATABASE_NOT_CONFIGURED` | no D1 bound to the Worker (checked before the route, not inferred from an error) | fix `d1_databases[0].database_id` in `wrangler.jsonc` |
| `DATABASE_NOT_MIGRATED` | D1 bound, no schema (`no such table`) | `npm run db:migrate:remote` |

The reason (issue #1): all 96 routes read `cache_entries` before anything else, so an instance without
migrations answered `500 INTERNAL_ERROR` on **all** of them, with no hint that the problem was the
deploy and not the code. Only `no such table` becomes `DATABASE_NOT_MIGRATED`; any other D1 failure
stays a 500 — telling someone to run a migration they already ran is worse than saying nothing. See
[`self-hosting.md`](self-hosting.md).

## HTTP cache headers (2026-08-27)

Before this, **none of the 124 calls measured in the sweep returned `Cache-Control`, `ETag` or `Vary`** — only `Content-Type`, `X-Request-Id` and the diagnostic `X-Cache-Status`. In other words: every route was non-cacheable by omission, nothing (browser, CDN, the consumer's HTTP client) could reuse a response or ask whether it had changed, and anyone polling re-downloaded the whole body every time. The heaviest route is 1.13 MB.

- **`Cache-Control` announces the freshness that REMAINS, not the whole TTL.** A resource fetched 5 h ago on a 6 h TTL announces 1 h. Announcing 6 h would leave a shared cache serving for 5 h after this API already considered the data old. A `stale` response announces `max-age=0` to force revalidation instead of propagating the age onward. `stale-while-revalidate` lets the shared cache keep answering during a refresh — it is the same behavior the API has internally **since 2026-08-27** (see below; until then that sentence held only for concurrent requests, not for the one that crossed the TTL), and it spares the consumer the seconds-long wait of a cold miss.
- **The `ETag` is a hash of the body actually sent**, not of `(key, fetchedAt)`. The concrete reason: `meta.cached` flips from `false` to `true` between the request that did the refresh and every read after it, so a tag derived from cache bookkeeping would declare two visibly different bodies identical. Two cached reads of an unchanged resource **are** byte for byte equal (a success response carries no `requestId`), so the 304 fires exactly when it should. 64 bits of SHA-256, costing a few ms on the catalog's largest body.
- **`If-None-Match` is handled as the specification requires**, not with string comparison: the header is a *list*, it accepts `*`, and it can mark entries as weak with `W/`. A simple exact comparison would return the whole body to anyone sending any of those forms, and the failure would look like "revalidation does not work here" rather than a bug — the hardest kind to notice. Weak comparison is the correct one for `If-None-Match` (RFC 9110).
- **A browser on another origin can use all of this since 2026-12-12.** `Access-Control-Allow-Headers` names `If-None-Match`, which is not a safelisted request header, so before that the preflight of a hand-written conditional request failed. `Access-Control-Expose-Headers` names `ETag`, `Retry-After`, `X-Cache-Status`, `X-Request-Id` and `X-Worker-Version`; a header left out of that list reads as `null` in page JavaScript even though it arrived. `tests/http/cors.test.ts` holds both lists.
- **Two cases are never cached, on purpose.** Errors are `no-store` (a MAL outage or a 429 held by a CDN would outlive the condition that caused it; on top of that a handler may already have set a success `Cache-Control` before throwing). And `/v1/random/*` is `no-store`: a shared cache holding that would pin one entity and serve it to everybody, the opposite of what the route promises. Four of the five random routes are also the only reads that do **not** go through `withCache`, so they have no TTL to announce — which is why `ttlSeconds` is optional in `ServiceResponse`. **`/v1/random/users` is the exception and that is how it escaped until 2026-08-27**: it goes through `withCache` and inherited the drawn profile's `Cache-Control` (`max-age=21599`), which let a CDN pin one user for six hours; today it overrides with `no-store` like the other four.

### Internal stale-while-revalidate (2026-08-27)

`withCache` already served stale immediately — but **only to whoever arrived alongside**. The request that crossed the TTL acquired the lock and stayed blocked on the fetch to MAL (seconds), while every concurrent request fell into the contended-lock branch and got the old row instantly. The penalty landed on whoever arrived **first**, which is the reverse of reasonable.

Now that request also gets the old row immediately, and the refresh runs behind the response via `ExecutionContext.waitUntil`. Measured live with `wrangler dev --remote` and a 60 s TTL, same route and same page:

| | before this change | now |
| --- | --- | --- |
| cold miss | 1747 ms | 1747 ms (unchanged — there is nothing to serve) |
| fresh hit | 512 ms | 512 ms |
| **first request after the TTL** | did the same work as a cold miss | **686 ms**, `X-Cache-Status: stale` |
| next request | — | `hit`, `max-age=57` — the row was rewritten by the background refresh |

**Four decisions worth more than the code:**

- **The window is one TTL past expiry — exactly what the header's `stale-while-revalidate` already promises.** Internal and announced behavior are now the same rule. A row older than that makes the caller wait: returning weeks-old data would be worse than the wait. An unreadable timestamp also makes it wait.
- **A `parserVersion` mismatch does NOT enter the SWR path.** The failure *fallbacks* still ignore the version on purpose (the alternative there is answering nothing), but here the alternative is waiting a few seconds, and a bump means the stored value is not merely older — it is wrong. The empty genre lists of 2026-08-27 are the concrete case: with indiscriminate SWR, each key would serve the empty list one more time after the deploy. Those callers wait and get the corrected value.
- **The lock is released by the background task, not on the way out.** Releasing earlier would let a second request start a duplicate scrape of the same resource.
- **A background refresh failure has nobody to be reported to** — the caller already got a 200 with the stale body. It goes to `console.warn` as `background_refresh_failed`, and the stored row keeps its old expiry, so the next request tries again instead of backing off.

`waitUntil` is optional throughout the path (`CacheDeps.waitUntil`). Without an `ExecutionContext` — which is the case for the tests' `app.request()` — the refresh runs inline, exactly as before this change; a dangling promise without `waitUntil` can be killed along with the isolate as soon as the response leaves. That is also what keeps the suite deterministic.

The logic is in `src/http/caching.ts` (`cacheControlFor`, `etagFor`, `matchesEtag`), outside `app.ts` precisely so it can be tested without the network — the routes' success path depends on MAL, so the age arithmetic and the tag comparison would have no test if they lived inside the handler.

### A request that arrives during another one's refresh waits for it (2026-11-18)

Found investigating the three `503`s of 2026-11-18 17:22–17:23 UTC, which were not the database. An app (Android WebView, `origin: https://onianime.hu`) sends a `GET` and a `HEAD` for the same URL at the same instant — the starts, computed from each log's end time minus its duration, were 5–11 ms apart. On a page nobody had cached, the first took the lease and went to MyAnimeList (1.1–1.8 s); the second found the lease taken and nothing stored, and `withCache` answered `503 REFRESH_IN_PROGRESS` at once, in ~270 ms, with no `Retry-After`. Nothing about it was specific to `HEAD`: two `GET`s lose the same way.

Now the second request waits for the refresh it lost the lease to: it looks at the `cache_entries` row after 250, 250, 500, 500, 1,000, 1,000 and 1,500 ms (five seconds in all), and once the row is fresh and written by the current parser version it reads the payload and answers it as a `hit`. Only the row is read between pauses — one primary-key lookup — because the payload of a user list can be thousands of rows. A refresh that has not landed after five seconds (the source timeout is 8 s, retried once) still ends in `503 REFRESH_IN_PROGRESS`, now with `Retry-After: 5`. A stored row, stale or not, is still served at once, as before: waiting is only for a request that would otherwise get nothing.

Measured on the preview D1 through the app (`wrangler dev --remote`), a `GET` and a `HEAD` fired together at the episodes page of titles not cached there:

| | pairs | a request answered `503` | of those, the `GET` |
| --- | --- | --- | --- |
| before | 12 | 11 (the twelfth title was already stored) | 4 |
| after | 12 | 0 — in each pair one is `miss`, the other `hit`, 1.15–1.92 s | — |

Three `GET` pairs fired the same way answered `200` twice each, with the same `data`. `ServiceError` gained an optional `retryAfterSeconds`, which `errorResponse` sends as `Retry-After`.

**The first version waited out a refresh that had already failed.** The other request releases the lease when its refresh ends, written or not, and one that ends without writing anything failed — MyAnimeList answered 404, or did not answer. Shipped as `5774f35e`, a `GET` and a `HEAD` together for anime `99999991` in production: the `HEAD` fetched and got its `404` in 1.87 s, the `GET` waited the full five seconds and answered `503 REFRESH_IN_PROGRESS` at 6.9 s, where before the wait it got that `503` in ~0.3 s. Each look now also tries the lease when the row has not landed; once it is free, the waiting request refreshes itself and answers what MyAnimeList says. On the preview D1, four such pairs on ids that do not exist answered `404` to both requests, the waiting one in 1.3–2.6 s; two pairs on real uncached pages still answered `200` to both. A free lease does not prove the other refresh failed, though: its write and its release can both land between a waiting request's look and its try for the lease, so the request that takes it looks at the row once more before fetching. Without that look, a simulation of 4,000 pairs whose first fetch succeeded, with 30–150 ms per D1 call, fetched the same page twice in 89, and answered the second fetch's error over the value already stored; with it, in none. Several waiting requests take turns: one fetch at a time per key, and whoever has not had the lease by the end of the five seconds gets the `503`. A try that loses the lease reads one row and writes none (local D1).

## What the pages also print (2026-12-29)

Fields that were on pages this API already read, and that it did not keep. No request to MyAnimeList was added, and
no other field changed.

| Route | New fields | Where the page has it |
|---|---|---|
| `recommendations/anime`, `recommendations/manga`, `users/:username/recommendations` | `date` | `Anime rec by X - 46 minutes ago`, or a day alone |
| `anime/:id/news`, `manga/:id/news`, `people/:id/news` | `forumUrl`, `comments` | `Discuss (13 comments)` |
| `anime/:id/forum`, `manga/:id/forum` | `lastPostDate` | under the user of the last post: `Yesterday, 12:31 AM` |
| `anime/:id/episodes` | `titleRomaji`, `forumUrl` | `Rintarou to Kaoruko (凛太郎と薫子)`, and the link of the number of replies |
| `anime/:id/videos` | `musicVideos[].songTitle`, `musicVideos[].songArtist` | `"Re:member" by FLOW`, below the video |
| `clubs/:id` | `imageUrl`, `access` | the picture above the figures, and `This is a public club.` |
| `watch/episodes`, `watch/episodes/popular` | `paidEpisodes`, `regionLocked` | the mark titled `Paid`, and the class `is_blocked` of the block |

**Times.** `date` and `lastPostDate` are ISO 8601 in UTC. MyAnimeList prints them in Pacific time or relative to now, so
they are worked out when the page is read, and an answer from the cache keeps the same time. A day with no time
is midnight UTC.

**`paidEpisodes`** has the names in `episodes` that are paid. **`regionLocked`** is what MyAnimeList shows this server, and
may differ where you are.

**Rows stored before.** The parser versions did not change, so nothing is fetched again for this: a row gets the fields
when it refreshes, within six hours of being asked for, and answers `null` in them until then. The version published
before reads the new rows, because it answers a stored entry as it is.

## Jikan's format at `/v4`

Since 2026-12-29, `https://jikan.lucashdo.com/v4` answers the routes, parameters, fields, pages and errors of Jikan's v4 API, for
apps written for it: they change the address and keep their code. This project is not affiliated with Jikan. The
format was read in Jikan's MIT-licensed source and official schema, and checked against 135 of its archived
answers. `/v1` is the main API and has what `/v4` cannot say: the age of an answer, `ids`, the hours of the
schedule.

**How it answers.** `/v4` calls the services of `/v1` over the same cache, so the two never disagree. A list
keeps the order and the numbers of the list, and takes the rest of each entry from its stored page, with no extra
request to MyAnimeList. For an entry that is not stored, what the list does not print is `null` or `[]`.
`/v4/anime` and `/v4/manga` with no search list what is stored, by id. The rate limits are shared with `/v1`.

### What differs from Jikan

- **A search has MyAnimeList's own results, in its order.** Jikan searched a copy with its own engine, so some
  searches find more here and some find less. Out of 32 archived searches: `Venti` had 2 characters there and
  has 19 or more here; `midnight mass` had 13 anime there and has none here; `Accel World` had 484 there, and
  has 4 here, all of them Accel World.
- **`items.total` of a search grows with the pages** while there are more, because MyAnimeList prints no total.
- **A filter MyAnimeList does not have reaches 250 entries of a search and 750 of a ranking.** Past that the
  answer is a `400` that says why, not a list that looks complete.
- **The dates of `/users/{username}/userupdates` are in UTC.** Jikan wrote MyAnimeList's Pacific time as if it were UTC, so the same
  update was 7 or 8 hours earlier there.
- **`/v4/anime`, `/v4/manga`, `/v4/characters` and `/v4/people` with no search list what is stored here**, by id.

### Blocked user pages

MyAnimeList blocks its profile pages for this server since 2026-12-07 ("MyAnimeList challenges profile and list
pages", above). `/users/{username}` and its `full`, `about`, `favorites`, `friends`, `clubs`, `reviews` and
`recommendations` answer only what is already stored. For a user with nothing stored, `/v1` answers `502` and
`/v4` answers a `500`, the status Jikan had for every failure of MyAnimeList:

```json
{
  "status": 500,
  "type": "UpstreamException",
  "message": "Request to MyAnimeList.net failed. …",
  "error": "MyAnimeList has blocked profile pages for this server since 2026-12-07, and no copy of this one is cached. …"
}
```

`statistics`, `userupdates`, `animelist` and `mangalist` still update.

### What each route cannot fill

Everything not listed is filled. "Built" is an address or a label put together from data that is on the page.

| Route | Field | What `/v4` answers |
|---|---|---|
| every title | `approved` | `true`: only approved entries are public |
| every title | `explicit_genres` | `[]`, as Jikan answered; Ecchi and Hentai are in `genres` |
| every anime | `trailer.images` | built from the YouTube id; `null` without one |
| every relation | `entry[].url` | built from the id and the title |
| `/anime`, `/manga`, `/top/*`, `/seasons/*`, `/schedules` | what the list does not print, for a title that is not stored | `null` or `[]`; `airing` and `publishing` follow from the dates the list prints, because typed clients read them as booleans |
| `/anime/{id}/episodes/{episode}` | `url` | built |
| `/anime/{id}/news`, `/manga/{id}/news` | `author_url` | built |
| `/anime/{id}/forum`, `/manga/{id}/forum` | `author_url`, `last_comment.url` | built |
| `/characters`, `/people`, `/top/people` | what the list does not print, for an entry that is not stored | `null` or `[]` |
| `/people/{id}`, `/top/people` | `birthday` without a year | `null` |
| `/clubs` | `category`, `created`, `access` | `null`; they are on `/clubs/{id}` |
| `/producers` | `titles` | the main name alone; the others are on `/producers/{id}` |
| `/producers` | `about`; and `established`, `favorites`, `images` for a company that is not stored | `null` |
| `/watch/episodes*` | `region_locked` | whether the title is blocked where this server reads the page |
| `/users/{username}/reviews` | `mal_id`, `url` | `null` in a copy stored before /v1 kept them, and the blocked pages do not update |
| the fields of "What the pages also print", above | in a row stored before them | `null`, or `false` for `premium` and `region_locked`, until the row refreshes |
| `/users/{username}`, `/users/{username}/full` | `mal_id`, `external` | `null` and `[]` |
| `/users/{username}/statistics`, counted from the lists | days, rewatched, reread, volumes read | `null` |

### Not served

Each one is a `404` that says why.

| Route | Why |
|---|---|
| `/top/reviews` | MyAnimeList has no ranking of reviews to read |
| `/users/userbyid/{id}` | MyAnimeList has no public page by user id |
| `/users/{username}/external` | the profile page is blocked for this server, and no copy of these links is stored |
| `/users/{username}/history` | the same, for the history page |

### Clients

With only the address changed: `@tutkli/jikan-ts` and `jikanpy-v4` read every route tried.
So do `jikan4.js` and JikanDotNet, but they refuse a `null` in a few fields: a row stored before /v1 kept the date of
a recommendation or the discussion of a news item breaks them until it refreshes, and so does an old copy of the
reviews of a user in JikanDotNet. `jikan4.js` also asks for the relations of a club for ever, whoever answers.
`tests/clients/` runs the four.

## Rate limiting

Hardened on 2026-07-27, before public announcement. Two limits per **global IP** (the old key was `IP:route`, which multiplied one IP's budget by the number of routes — ~5,700 req/min across 96 routes; fixed):

- **Burst**: 30 requests / 10 s per IP (`API_BURST_LIMIT`).
- **Sustained**: 60 requests / 60 s per IP (`API_RATE_LIMIT`).

The key is the client's address: an IPv4 address as it is, an IPv6 client by its /64 network, an IPv4-mapped IPv6 address as the IPv4 one (`rateLimitKey`, 2026-12-22). People behind one /64 share a budget, as people behind one IPv4 address always did.

It mirrors Jikan's own public policy (3 req/s, 60 req/min). Exceeded → 429 `RATE_LIMITED` with `Retry-After: 10` (burst) or `60` (sustained). Cloudflare's Rate Limiting API is colo-local and eventually consistent — the cut is not exact at the boundary (verified in production: a burst of 40 requests alternating across different routes produced 429s, confirming the key is global per IP and not per route), so treat the numbers as an operational target, not a rigid contract.

## Cache flow

A fresh hit makes no fetch to MAL. A miss makes one fetch from the source, writes the normalized data and then `cache_entries`. Stale cache is returned if the refresh fails; with no cache, the failure becomes an HTTP error. The lease is per resource and lasts 30 seconds; taking it writes one row in D1 and releasing it another (three and one until migration `0015`). Since 2026-08-27 the refresh is **no longer synchronous** on the request that crosses the TTL — see "Internal stale-while-revalidate" above. Since 2026-11-18 a request that finds the lease taken and nothing stored waits for that refresh instead of answering `503` — see "A request that arrives during another one's refresh waits for it" above.

### D1 row size ceiling and `507 PAYLOAD_TOO_LARGE` (2026-08-27)

A payload too large for D1 to accept was **not** a handled error: `catalog.put` runs inside `refresh()`, so the raw error became "refresh failed" — a 200 with frozen data if an old row existed, a **mute 500** if not (a fresh deploy, or a title requested for the first time). Nothing said the cause was size.

**The ceiling was measured, not read from the docs, and the two numbers diverge.** The [official D1 docs](https://developers.cloudflare.com/d1/platform/limits/) say `Maximum string, BLOB or table row size: 2,000,000 bytes (2 MB)`. Against the real remote D1, writing through a bound parameter exactly as the repositories do:

| bytes | result |
| --- | --- |
| 4,194,256 | writes, and the read comes back byte for byte identical |
| 4,194,257 | `D1_ERROR: string or blob too big: SQLITE_TOOBIG` |

That is 4 MiB (4,194,304) minus the 48 bytes of the other columns — that is, **the ceiling is the row's, not the value's**, confirmed by padding the primary key with 1,000 more bytes and watching the boundary drop by the same amount. **Nothing truncates**: below the ceiling the value always comes back intact. Method: the first probe went through literal SQL (`hex(zeroblob(...))`), which could have been a special path, so it was redone through a bound parameter in a throwaway Worker pointing at the same database.

**Do not build on that headroom.** It is undocumented and could be aligned with the docs at any time; against the **documented** 2 MB ceiling, today's largest row (`catalog:anime:21:characters-staff`, One Piece, 1,207,652 B) is already at 60%. Against the measured ceiling, 28.8%.

**What changed:** `isOversizeRow` recognizes **only** `SQLITE_TOOBIG` — the same discipline as `no such table` → `DATABASE_NOT_MIGRATED`; widening it would report a common bug to the caller as a capacity limit. With no stored copy, it becomes a **507 `PAYLOAD_TOO_LARGE`** (`ServiceErrorStatus` gained the 507; `tests/http/errors.test.ts` verifies that **every** status in the union reaches the client without being coerced to 500). With a stored copy, it keeps serving stale — answering something is still better than not answering — but a `console.error` goes out with `type: payload_too_large`, because this is the failure that **does not resolve itself**: MAL comes back, a document that crossed the ceiling does not shrink. The log goes out the same way when the failure lands in the background refresh.

**507 and not 501.** `LIST_TOO_LARGE` uses 501 and keeps using it: there the limit is ours (a ceiling on pages to fetch). Here the server cannot **store the representation**, which is literally what 507 (RFC 4918) describes.

The lists are obtained from a single public MAL document; the pagination exposed is only D1's, after the snapshot has been persisted. There is no multi-page upstream collection in this slice.
