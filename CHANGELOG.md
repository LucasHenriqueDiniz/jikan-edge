# Changelog

Changes that matter to anyone **consuming** the API. The technical detail behind each item — including the evidence each decision rests on — lives in [`docs/routes.md`](docs/routes.md).

`jikan-edge` ships by continuous deploy to Cloudflare Workers, with no versioned releases, so sections are dated rather than numbered. Each one names the published version id, which is the real unit of delivery.

This file starts on 2026-07-30 and does not reconstruct earlier history.

## 2027-01-02

Published version: to be confirmed.

### Fixed

- **Exact-match user searches no longer fail with `502` while MyAnimeList blocks profile pages.** When a search at
  `/v1/users?q=` or `/v4/users?q=` matches a single user, MyAnimeList redirects to `/profile/{username}`, which
  currently hits a bot challenge. On a cache miss, the route now answers `200` with that single user from the redirect
  URL (`avatarUrl` and `joinedAt` as `null`) using a short 60-second `Cache-Control` lifetime instead of failing with
  `502 UPSTREAM_SUSPICIOUS`. Existing cached entries with full profile details are kept as stale fallback.

## 2026-12-30

Published version: `b7d0f3e9` (the profile pages MyAnimeList blocks).

### Changed

- **A user route that MyAnimeList blocks answers at once.** MyAnimeList has refused the profile pages to this server
  since 2026-12-07, and every request asked for them again. A refusal is now remembered for all users, for one minute
  at first and for up to 30 minutes while MyAnimeList keeps refusing. Then one request tries again, so these routes
  come back on their own when the block ends. It applies to
  `/v1/users/{username}`, `full`, `about`, `favorites`, `friends`, `clubs`, `reviews` and `recommendations`, and
  to the same routes at `/v4`. The codes, the messages, `X-Stale-Reason` and the formats do not change.
  `animelist`, `mangalist`, `statistics` and `userupdates` still refresh from MyAnimeList's official API.
  *Before:* `GET /v1/users/{username}/friends` → `502` after 0.6 to 0.9 s. *After:* the same `502`, without that wait.

## 2026-12-29

Published versions: `14442f44` (the format of Jikan at `/v4`); `84e17f4a` (the new fields, and
the trailer); `35e315c5` (the guide, the home page and the support page); `7e52808d`
(self-hosting and the docs page, which change no answer); `eefdd6c6` (the statistics);
`0233090e` (the texts).

### Added

- **Jikan's own format, at `/v4`.** An app written for Jikan changes its address from
  `https://api.jikan.moe/v4` to `https://jikan.lucashdo.com/v4` and keeps its code: the same paths,
  parameters, fields, pages of 25 and errors. This project is not affiliated with Jikan. `/v1` is still the
  main API, and none of its answers changes. A field that cannot be filled is `null` or `[]`, a filter that
  cannot be honoured is a `400` that says why, and four routes are not served. The differences are in
  [`docs/routes.md`](docs/routes.md#jikans-format-at-v4).
  *Before:* `GET /v4/anime/1` → `404`. *After:* `{ "data": { "mal_id": 1, … } }`.
- **A guide for an app made for Jikan.**
  [`/jikan-api-alternative`](https://jikan.lucashdo.com/jikan-api-alternative) has the line to change, how to give the
  new address to four client libraries, and where the answers are not the same.
- **New fields, from pages the API already read.** No field that existed changes.
  - `/v1/recommendations/anime`, `/v1/recommendations/manga` and `/v1/users/{user}/recommendations`: `date`.
  - `/v1/anime/{id}/news`, `/v1/manga/{id}/news` and `/v1/people/{id}/news`: `forumUrl` and `comments`.
  - `/v1/anime/{id}/forum` and `/v1/manga/{id}/forum`: `lastPostDate`.
  - `/v1/anime/{id}/episodes`: `titleRomaji` and `forumUrl`.
  - `/v1/anime/{id}/videos`: `songTitle` and `songArtist` in each of `musicVideos`.
  - `/v1/clubs/{id}`: `imageUrl` and `access`.
  - `/v1/watch/episodes` and `/v1/watch/episodes/popular`: `paidEpisodes` and `regionLocked`.

  `date` and `lastPostDate` are in UTC, worked out when the page was read. What was cached before has `null` in these
  fields until it refreshes. `/v4` fills the same fields of Jikan's.
  *Before:* `GET /v1/recommendations/anime` → `"username": "…"`. *After:* `"username": "…", "date": "2026-12-29T14:50:00+00:00"`.

### Fixed

- **The trailer of the most popular anime is back.** `trailer` was `null` in `/v1/anime/{id}` and
  `/v1/anime/{id}/full` for titles with a long page, such as One Piece, Death Note and Jujutsu Kaisen, although
  MyAnimeList shows the video. An anime already cached gets it when it refreshes.
  *Before:* `GET /v1/anime/21` → `"trailer": { "youtubeId": null, … }`.
  *After:* `"trailer": { "youtubeId": "-tviZNY6CSw", … }`.
- **Texts have no HTML left in them.** The `about` of a character could end in `<div`, and the `about` of a person or
  a character and the text of reviews could have `&quot;`, `&rsquo;` or `&gamma;` in the place of the character.
  It is right in every answer of `/v1` and `/v4` at once, also for what was cached before. A `<` or a `&` that is
  part of the text does not change.
  *Before:* `GET /v1/users/{username}/reviews` → `"an all around &quot;fun&quot; manga"`.
  *After:* `"an all around \"fun\" manga"`.
- **The statistics of a title with a long page are back.** `/v1/anime/{id}/statistics` answered `null` in every
  number and no score for titles such as Tenki no Ko, although MyAnimeList shows them. The same limit no longer
  applies to the details of an anime, a manga, a person or a producer, where no field had been lost. An entry
  already cached gets the numbers when it refreshes. `/v4` had the same error.
  *Before:* `GET /v1/anime/38826/statistics` → `"completed": null, … "scores": []`.
  *After:* `"completed": 884096, … "scores": [{ "score": 10, "votes": 133112, … }, …]`.
- **The [docs page](https://jikan.lucashdo.com/docs) fits a screen of 320 px.** The button with the address of the
  API and the list of routes made it wider than the screen, and it scrolled sideways.
- **Self-hosting: `pnpm run setup` works with a database of another name, and is safe to run again.** After
  `--db-name=my-db`, `pnpm run db:migrate:remote` and `pnpm run db:migrate:local` could not find the database.
  Running `setup` again put the production database in the place of a separate test one, and removed your own
  route. Now it changes only what still belongs to this project or to the old database of `DB`, and it also
  writes your id into `wrangler.preview-migrations.jsonc`. Without `--db-name`, it keeps the database you already
  use. The [guide](docs/self-hosting.md) has a corrected manual path and D1 limits, and says that `/v4` comes with
  your copy.
- **Self-hosting: a copy no longer signs its requests to MyAnimeList as this project.** Without a contact of its
  own, a copy sent `jikan-edge/0.1 (+https://jikan.lucashdo.com)`. Now it sends `jikan-edge/0.1`, also in a copy
  made before today, once it updates. Set yours with `pnpm run setup --contact=…`, so MyAnimeList can reach you.

## 2026-12-27

Published version: `8e78a377`.

### Fixed

- **The ranking by favorites says favorites.** `/v1/top/anime` and `/v1/top/manga` have a new field,
  `favorites`. With `?filter=favorite` it is how many people have the title in their favorites, and it is
  `null` in every other ranking. **`?filter=favorite` no longer puts that number in `members`**, where it was
  taken for the number of people with the title in their list. MyAnimeList does not show that one there, so
  `members` is `null`. If your app reads favorites from `members`, read `favorites` instead. Nothing else in these
  answers changes.
  *Before:* `GET /v1/top/anime?filter=favorite` → One Piece with `"members": 258371`.
  *After:* `"members": null, "favorites": 258420`.

## 2026-12-25

Published version: `be8e4692`.

### Changed

- **A cached resource nobody asks for goes up to half a day later than before.** It is still deleted once it
  has been expired for 14 days, by a cleanup that now walks the cache twice a day instead of looking for the
  oldest entry. No answer changes: this, and writing only what a refresh changed, is so that the database
  writes fewer rows for the same requests. *Before:* deleted within ten minutes of the 14 days.
  *After:* within twelve hours.
- **Self-hosting: two migrations, `0016` and `0017`.** They drop two indexes and change no data. Deploy the code
  first, then run `pnpm run db:migrate:remote`.

## 2026-12-24

Published versions: `749928f9` (everything under Fixed); `1549e3c6` (the new site); `6ec87342`
(`rank` and dates on the rankings); `1e1a9405` (the producer search); `cc9fc814` (the
remembered `404`, and the search filters); `9d5890da` (`limit`, types and `max_score`);
`11132590` (the hours of the schedule); `d793cab6` (`ids`); `1fd344d8` (the last updates of
a user); `fb80f21b` (a title listed twice).

### Added

- **The rankings say the position and give dates.** `/v1/top/anime`, `/v1/top/manga`, `/v1/top/people`
  and `/v1/top/characters` have `rank`, the position in the ranking you asked for, `?filter=` included.
  `/v1/top/anime` has `aired` and `/v1/top/manga` has `published`, `{ from, to, string }` as in the
  detail routes. MyAnimeList shows only months there, so `from` and `to` are `"1998-04"`, `"1998"` or
  `null`. Nothing was removed: `startDate` still has the whole text, which is not a date.
  *Before:* `"startDate": "Apr 1998 - Apr 1999"`. *After:* the same, plus `"rank": 51` and
  `"aired": { "from": "1998-04", "to": "1999-04", "string": "Apr 1998 - Apr 1999" }`.
- **The searches and the rankings take `limit`.** On `/v1/anime`, `/v1/manga`, `/v1/characters`,
  `/v1/people` and the four `/v1/top/*`, 1 to 50: a smaller page of the same list, in MyAnimeList's order.
  `limit=25&page=2` is places 26 to 50. Without it nothing changes: 50 per page.
  *Before:* `GET /v1/top/anime?limit=10` → `400 UNSUPPORTED_PARAMETER`. *After:* the first ten.
- **The anime and manga rankings take `type`.** One type alone is MyAnimeList's own ranking of that type:
  `/v1/top/anime?type=movie`, `/v1/top/manga?type=novel`. Together with `filter`, or with several types
  (`type=tv,movie`), the entries are picked out of the ranking of all types and keep their `rank` in it, so the
  numbers skip.
- **The searches take several types and `max_score`.** `/v1/anime?q=love&type=tv,movie&max_score=6`.
  MyAnimeList has neither, so this API reads its pages in order and keeps the entries that match, up to 250
  places of a search and 750 of a ranking. When the list goes on after that, `meta.pagination.truncatedAt` says
  how many places were read, and `hasNextPage` is `false`. The field is absent everywhere else.
- **Several titles in one request.** `/v1/anime?ids=1,5,21` and `/v1/manga?ids=2,13` answer up to 50 titles, in
  the order asked, each in the shape of its detail route. They come from what is stored here, and
  MyAnimeList is not asked: an id that is not stored is in `meta.notStored`, and `fetchedAt` says how old each
  title is. It counts as one request in the rate limits.
  *Before:* 50 titles were 50 requests, most of a minute's budget. *After:* one.
- **The schedule has hours, in Japan and in UTC, and a calendar to subscribe to.** Each entry of
  `/v1/schedules` has `broadcast`, the weekly slot on the title's MyAnimeList page and the same moment in UTC:
  `{ day: "Sundays", time: "23:15", timezone: "JST", string, utc: { day: "Sundays", time: "14:15" }, fetchedAt }`,
  or `null` when that page was never read here. `/v1/schedules?format=ics` answers the week as a calendar for
  Google Calendar and the others. It does not say which episode is next or which week has none, because
  MyAnimeList does not. Nothing was removed or renamed.
- **The searches take `genres_exclude`, `sfw`, `producers` and `order_by=popularity`.** They were refused,
  the first and the third because this API had concluded that MyAnimeList ignores them; it does not.
  `genres_exclude` takes ids separated by commas, and an entry that carries any of them is left out.
  `sfw` leaves out the genre Hentai. `producers` takes one id, on `/v1/anime` only, and matches the studio,
  the producers and the licensors: `/v1/anime?producers=569&order_by=popularity` is everything MAPPA made,
  the best known first.
  *Before:* `GET /v1/anime?producers=569` → `400 UNSUPPORTED_PARAMETER`. *After:* its 127 titles, 50 per page.
- **A page for the state of the service, and one with working examples.** [`/status`](https://jikan.lucashdo.com/status)
  calls nine routes from your browser and says what answered, how fast and how old the data is; it also
  says what is stopped, and why. [`/examples`](https://jikan.lucashdo.com/examples) has five short pieces
  of code in JavaScript, Python and curl next to their live result.

### Changed

- **A user's last updates answer again.** `/v1/users/{username}/userupdates` was one of the routes stopped by
  MyAnimeList's block of profile pages since 2026-12-07. It now gives the three entries that changed last in
  each of the user's lists, which come from MyAnimeList's official API, and the header
  `X-Updates-Source: lists` says so. The fields are the same. The page of the profile sometimes leaves out a
  dropped entry; here nothing is left out.
  *Before:* `502 UPSTREAM_SUSPICIOUS`, or a copy from before the block. *After:* `200`, up to two hours old.
- **A browser that opens an address that does not exist gets a page.** It used to show the JSON error.
  Only a request that asks for `text/html` by name, outside `/v1`, `/v4` and `/health`, gets it: the
  status is still `404`, and every other client, curl and `fetch` included, still gets the same JSON.
  *Before:* `GET /nope` in a browser → `{"error":{"code":"NOT_FOUND",…}}`. *After:* a page that links to
  the home page and the docs.
- **A `404` from MyAnimeList is remembered for an hour.** Every request for an id that does not exist there
  used to ask MyAnimeList again, 0.7 to 2 seconds each. Now the first one does, and the next hour answers
  from the database. A title approved, or an episode listed, less than an hour after somebody asked for it
  shows up when that hour ends. Users are not included. The message also says whose answer it is.
  *Before:* `GET /v1/anime/48374/full` → `404`, `"Unable to refresh this resource."`. *After:* `404`,
  `"MyAnimeList has no such page: it never existed there, or it was removed or merged into another
  entry."`
- **The site was redrawn, and its fonts are its own.** No page loads anything from Google Fonts any
  more. Every address, every section link and every API response is the same.

### Fixed

Found by comparing the 80 routes that read a MyAnimeList page with the page itself.

- **A manga's `background` has its text.** It was `null` for every manga in `/v1/manga/{id}` and
  `/full`: MyAnimeList writes that heading differently on manga and anime pages.
  *Before:* `GET /v1/manga/2` → `"background": null`. *After:* `"Berserk won the Excellence Award at the
  sixth Tezuka Osamu Cultural Prize in 2002. …"`.
- **A character's `about` no longer ends in `<div`.** It did in `/v1/characters/{id}` and `/full` for
  every character whose page has another section after the biography, which is nearly all of them.
- **Ranking titles are plain text.** In `/v1/top/anime` and `/v1/top/manga`, a title with an apostrophe
  or an ampersand kept MyAnimeList's HTML entity.
  *Before:* `"Gintama&#039;"`. *After:* `"Gintama'"`.
- **A recommendation made by two people counts two votes.** `/v1/anime/{id}/recommendations` and
  `/v1/manga/{id}/recommendations` answered `votes: 1` for it. Three or more were right.
- **Theme songs written as plain text are listed.** `/v1/anime/{id}/themes` and `/full` skipped them.
  *Before:* `GET /v1/anime/52991/themes` → one ending. *After:* two, with "bliss" by milet.
- **Links are decoded.** An address with an apostrophe or an ampersand, in the external links of an
  anime, a manga or a producer and in a person's `website`, came with the HTML entity in it, and did
  not open.
- **The producer search finds every studio of the anime we have.** `/v1/producers` had 931 of MyAnimeList's
  2,861 producers, the ones its directory page links; it now has about 2,840. For the new ones, `count` is
  how many anime saved by this API name the company, and it matched MyAnimeList's own number in 911 of the
  922 producers that have both. The entries that were already there are the same.
  *Before:* `GET /v1/producers?q=mappa` → `[]`. *After:* `[{ "malId": 569, "name": "MAPPA", "count": 127, … }]`.
- **A search takes up to 100 characters.** The limit was 64, shorter than MyAnimeList's own, so searching a
  long title by its full name was refused. It applies to `q` in `/v1/anime`, `/v1/manga`, `/v1/characters`,
  `/v1/people` and `/v1/users`.
  *Before:* `GET /v1/anime?q=Yuusha Party wo Tsuihou sareta Beast Tamer, Saikyoushu no Nekomimi Shoujo to Deau`
  → `400 INVALID_QUERY`. *After:* `200`, with that anime first.
- **A title is not listed twice in one answer.** With several types, `max_score`, or a `limit` that is not
  a divisor of 50, the searches and the rankings join pages of MyAnimeList read at different times, and a title
  that changed place in between was on both. It is answered once, so an answer with `limit` alone can have one
  entry less than the limit: `hasNextPage` still says whether there is more.
  *Before:* `GET /v1/anime?q=love&type=tv,movie&max_score=6.5&order_by=members&sort=desc` → 24 entries, two of
  them `41182`. *After:* 23.
- **`/v1/random/users` answers again.** It drew any user ever saved, and nearly all of them have no copy
  left to serve since MyAnimeList blocked profile pages, so it answered `502` almost every time. It now
  draws only among the profiles that can be served.

## 2026-12-22

Published versions: `090b4f98` (a season not opened yet); `15f77518` (the IPv6 rate limit);
`593f5073` (pictures, private clubs, and the search for a block page's words); `c7efc2e6` (what the
profile block stops); `0ff8884d` (season scores and dates); `859e728b` (the lists, rankings, episode
labels, images and accents); `506b93e0` (`page` on six lists, and the parameter checks);
`b7ab4ebb` (anime and manga user updates).

### Changed

- **Jikan v4 parameters this API does not take are reported as such, with the reason.** On 20 routes,
  14 names that Jikan has there answered `UNKNOWN_PARAMETER`, as if they were typos: `type` and
  `rating` on `/v1/top/anime`, `filter` and `page` on the seasons, `status` on the user lists, and
  others. They now answer `UNSUPPORTED_PARAMETER`, still a `400`, and the README lists them by route.
  *Before:* `GET /v1/top/anime?type=movie` → `UNKNOWN_PARAMETER`. *After:*
  `UNSUPPORTED_PARAMETER`, with a pointer to `/v1/anime`, which takes `type`.
- **The rate limit counts an IPv6 client by its /64 network.** The limits are the same, 30 requests
  per 10 seconds and 60 per minute. Requests from one /64, the network a single connection is given,
  now share them, the way requests from one IPv4 address do. Servers that share a /64, as some
  hosting providers arrange it, share the limit too. Nothing changes over IPv4.

- **Season lists and the schedule write `startDate` as a date, and unknown values as `null`.**
  `/v1/seasons/now`, `/v1/seasons/upcoming`, `/v1/seasons/{year}/{season}` and `/v1/schedules` passed
  on the numbers MyAnimeList sorts its cards by, where zeros mean "not known". `startDate` now has
  the format search already uses, with only the part that is known: `2027-01-13`, `2027-10`, `2027`
  or `null`. A title without a score has `score: null` instead of `0`. If you parsed `YYYYMMDD`, this
  changes what you read.
  *Before:* `"score": 0, "startDate": "20271000"`. *After:* `"score": null, "startDate": "2027-10"`.
- **The API says which user data cannot be updated, and why.** Since 2026-12-07 MyAnimeList blocks
  profile pages requested from Cloudflare's network, where this API runs, and its official API does
  not offer favorites, friends or the rest of a profile for other users. When nothing is cached,
  the `502 UPSTREAM_SUSPICIOUS` of those routes now says so, and that retrying does not help while the
  block lasts. A cached copy the block keeps from refreshing carries a new response header,
  `X-Stale-Reason: source-blocked`. Codes, statuses and response bodies are otherwise the same. Anime
  lists, manga lists and statistics still update; the README lists what does and what does not.
- **A club closed to the public answers `403 PRIVATE_CLUB`.** MyAnimeList says plainly that such a
  club restricts public access, and `/v1/clubs/{id}`, `/staff` and `/relations` answered `503`,
  `/members` `502`, as if MyAnimeList were down. The four now answer the same `403`, with a message
  that says so.
  *Before:* `GET /v1/clubs/95005` → `503 UPSTREAM_UNAVAILABLE`. *After:* `403 PRIVATE_CLUB`.

### Fixed

- **An invalid search filter is a `400`, not an unfiltered `200`.** In `/v1/anime` and `/v1/manga`, a
  date that does not exist made MyAnimeList drop the filter and answer everything. `genres=1abc` and
  `genres=1.5` were read as genre 1, `magazines` had the same fault, and `type`, `status`, `rating`
  and `order_by` accepted the word `constructor`. All of them now answer `400 INVALID_FILTER`.
  *Before:* `GET /v1/anime?q=naruto&start_date=2020-02-30` → 34 results, from 2002 on. *After:*
  `400`, `"start_date" is not a real date.`
- **An anime's user updates have the total when nothing was watched.** MyAnimeList writes `- / 26` for
  such a member, and `/v1/anime/{id}/userupdates` answered `total: null`, as if the number of episodes
  were not known. *After:* `"progress": null, "total": 26`.
- **Pictures routes answer an empty list when there are no pictures.** An anime, manga, character or
  person with none added on MyAnimeList answered `502 UPSTREAM_SUSPICIOUS` on every request. It now
  answers `200` with `data: []`, and is cached like any other list.
  *Before:* `GET /v1/anime/23189/pictures` → `502`. *After:* `data: []`.
- **A search for "just a moment" or "access denied" is no longer taken for a bot challenge.** The
  search page repeats the query, and those are also the words of a block page, so the search answered
  `502 UPSTREAM_SUSPICIOUS`. They no longer count on a page MyAnimeList wrote.
  *Before:* `GET /v1/manga?q=just%20a%20moment` → `502`. *After:* the 2 titles MyAnimeList finds.
- **A season MyAnimeList has not opened yet answers an empty list.** MyAnimeList redirects such a
  season to the current one, and `/v1/seasons/{year}/{season}` served the current season's titles
  as if they were the ones asked for. It now answers `200` with `data: []`, like the other lists
  with nothing to show, so a client walking the seasons forward reaches an end.
  *Before:* `GET /v1/seasons/2030/winter` → the 94 titles of Winter 2027. *After:* `data: []`.
- **The recommendation feeds no longer drop titles with very long names.** An entry whose title is very
  long was left out of `/v1/recommendations/anime`, `/v1/recommendations/manga` and
  `/v1/users/{user}/recommendations`, with no sign of it. On the two global feeds a page one entry
  short also said there was no next page, so a client following `hasNextPage` stopped there.
  *Before:* `GET /v1/recommendations/anime?page=2` → `count: 98`, `hasNextPage: false`.
  *After:* `count: 100`, `hasNextPage: true`.
- **The club list has the member count of its biggest clubs.** MyAnimeList prints a count of 1,000 or
  more with a comma, and `/v1/clubs` answered `members: null` for every such club, 18 of the 50 on
  the first page. *Before:* `GET /v1/clubs` → *Detective Conan* with `members: null`.
  *After:* `members: 1558`.
- **Search results have their synopsis when it is short.** `/v1/anime` and `/v1/manga` answered
  `synopsis: null` for any title whose synopsis MyAnimeList prints whole, about 200 characters or
  less, as if it had none. When such a title was the last on the page, its synopsis had the rest of
  its row at the end instead. Longer synopses do not change, and a title without one is still `null`.
  *Before:* `GET /v1/anime?q=naruto` → *Road of Naruto* with `synopsis: null`.
  *After:* `"In celebration of 20 years of Naruto, …"`.
- **The rankings give the whole type.** `/v1/top/anime` and `/v1/top/manga` cut a type of two words to
  the first one: a light novel was `"Light"`, and a TV special was `"TV"`, which is a different type.
  They are now `"Light Novel"` and `"TV Special"`, the words the detail routes use.
  *Before:* `GET /v1/top/anime` → 60022 (*One Piece Fan Letter*) with `type: "TV"`.
  *After:* `type: "TV Special"`.
- **The magazine list has the magazines with parentheses in their names.** `/v1/magazines` left out 41
  of the 1,503 in MyAnimeList's directory, *Shounen Jump (Weekly)* and *Shounen Magazine (Weekly)*
  among them, so their ids could not be found for the `magazines` filter of the manga search.
  *Before:* `GET /v1/magazines?q=shounen%20jump` → 4 magazines, without *Shounen Jump (Weekly)*.
  *After:* 6, with it (id 83) and *Shounen Jump (Monthly)* (id 129).
- **The season list includes the current season.** `/v1/seasons` left out the one season MyAnimeList
  shows as current. *Before:* `GET /v1/seasons` → `{"year":2027,"seasons":["spring","summer"]}`
  first. *After:* `{"year":2027,"seasons":["winter","spring","summer"]}`.
- **An episode's title no longer ends in "Recap" or "Filler".** MyAnimeList prints that label next to
  the title, and `/v1/anime/{id}/episodes/{episode}` read both as the title. The label is now in the
  `recap` and `filler` fields, below. *Before:* `GET /v1/anime/20/episodes/26` →
  `title: "Special Report: Live from the Forest of Death! Recap"`. *After:*
  `title: "Special Report: Live from the Forest of Death!"`.
- **Images in the recommendation feeds are the full-size ones.** `imageUrl` and `recommendedImageUrl`
  were MyAnimeList's thumbnails in the same two feeds and in `/v1/users/{user}/recommendations`.
  *Before:* `GET /v1/recommendations/anime` → `…/images/anime/1895/142748t.jpg` (4 KB).
  *After:* `…/images/anime/1895/142748.jpg` (62 KB).
- **Accented letters are decoded wherever MyAnimeList writes them as HTML entities.** *Before:*
  `GET /v1/people/118/voices` → `characterName: "Geb&auml;ude-B&auml;ude"`. *After:*
  `"Gebäude-Bäude"`. The voice roles, here and in `/v1/people/{id}/full`, are fetched again at
  once; any other route with such a letter changes when its cached copy expires.

### Added

- **Six lists that stopped at MyAnimeList's first page take `page`.** They are
  `/v1/anime/{id}/videos/episodes`, `/v1/anime/{id}/news`, `/v1/manga/{id}/news`, `/v1/watch/promos`,
  `/v1/anime/{id}/userupdates` and `/v1/manga/{id}/userupdates`. They had no way to ask for the rest
  and no sign that there was more. They now carry `meta.pagination`, where `hasNextPage` is what
  MyAnimeList's own page says, and a page past the end is `200` with `data: []`. Without `page`,
  `data` is the first page, as before. `/v1/users/{user}/friends` still returns the first 100 friends
  only, and the docs now say so.
  *Before:* `GET /v1/anime/21/videos/episodes?page=2` → `400`. *After:* episodes 1027 to 1066.
- **Volumes and chapters, apart, in a manga's user updates.** In `/v1/manga/{id}/userupdates`,
  `progress` is the volumes read when there is a number for them and the chapters otherwise, and
  nothing said which. Each entry now also has `volumesRead`, `volumesTotal`, `chaptersRead` and
  `chaptersTotal`. `progress` and `total` have the same values as before.
  *Before:* `"progress": 43`. *After:* also `"volumesRead": 43, "chaptersRead": 386`.
- **`filler` and `recap` on a single episode.** `/v1/anime/{id}/episodes/{episode}` has the two
  booleans the episode list already had, with the same meaning. *Before:* neither field.
  *After:* `GET /v1/anime/20/episodes/26` → `filler: false`, `recap: true`.

## 2026-12-21

Published version: `f77bb2ad`.

### Fixed

- **Statistics for a user with a private list say so.** When the profile page is blocked and
  nothing is cached, `/v1/users/{user}/statistics` counts the lists, and a private anime or
  manga list answered `502 UPSTREAM_SUSPICIOUS` with the bot-challenge message. It now answers
  `403 PRIVATE_PROFILE`, saying the list is private. A stored copy is still served first.
  *Before:* `GET /v1/users/nekomata1037/statistics` → `502`.

## 2026-12-20

Published version: `04d43060`.

### Changed

- **User statistics answer again, counted from the anime and manga lists.** Since 2026-12-07
  MyAnimeList answers the profile page this API fetches with a bot challenge, and MyAnimeList
  Support confirmed on 2026-12-15 that it gives no individual access to it. So
  `/v1/users/{user}/statistics` served the copy taken before that date, and a user nobody had
  cached got `502 UPSTREAM_SUSPICIOUS`. When the profile page cannot refresh, the statistics are
  now counted from the lists MyAnimeList's official API returns, and the response carries
  `X-Statistics-Source: lists`. The shape is the same. The counts per status, `totalEntries`,
  `meanScore` (the mean of the scored entries) and `episodesWatched`/`chaptersRead` (the sum of
  each entry's progress) are current. `rewatched`, `reread`, `daysWatched`, `daysRead` and
  `volumesRead` are `null`, because the lists do not carry them, and `episodesWatched`/`chaptersRead`
  leave out rewatches, which MyAnimeList's own counter adds. When a list is private, the route
  answers as before: the stored copy, or `502`. A user the API does not know answers
  `404 NOT_FOUND`. A profile copy that is only stale also gives way to the lists, whenever they
  refreshed or are at least newer than it: the answer is always the most recent copy there is.
  `/v1/users/{user}/full` uses the same statistics, but still needs the profile.
  *Before:* `GET /v1/users/ZeroCrystal/statistics` → `502`; `GET /v1/users/Xinil/statistics` →
  the copy from 2026-12-07, `meta.stale: true`. *After:* `200` with the current counts,
  `meta.stale: false`.
- **A list no longer stays stuck on an old copy after its owner removed entries.** A list read from
  the official API was refused when it had fewer entries than the profile's counter, and that counter
  stopped updating on 2026-12-07. So a user who removed entries since kept getting the old list,
  `meta.stale: true`, for good. A counter more than two days old is no longer used for that check.
- **When MyAnimeList's API stops answering, the error says so.** A list nobody had cached, with the
  API failing, answered `502 UPSTREAM_SUSPICIOUS`, which came from the blocked list pages. It now
  answers the API's failure: `503 UPSTREAM_UNAVAILABLE`, `504 UPSTREAM_TIMEOUT` or
  `429 UPSTREAM_RATE_LIMITED`. A cached list is still served stale, as before.
- **A page MyAnimeList blocks says so.** With no cached copy, the profile and the routes built on its
  page answered `502 UPSTREAM_SUSPICIOUS` with "Unable to refresh this resource.", which reads like a
  page this API misread. When MyAnimeList answered with its bot challenge, the message is now
  "MyAnimeList answered this server with a bot challenge instead of the page, and no copy of it is
  cached." The code and the status do not change.

## 2026-12-13 (second release of the day)

Published versions: `eb9ccdab` (the code, inactive without the secret); `d9696923` (the
`MAL_CLIENT_ID` secret, which turned it on at 20:31 UTC).

### Changed

- **User anime and manga lists refresh again, from MyAnimeList's official API.** Since 2026-12-07
  MyAnimeList answers the list pages this API fetches with a bot challenge, so every list has been
  served from cache with `meta.stale: true` and `refreshFailed: true`, and a user nobody had cached
  got `502 UPSTREAM_SUSPICIOUS`. With a MyAnimeList client id configured,
  `/v1/users/{user}/animelist` and `/mangalist` now read the list from `api.myanimelist.net`
  (MyAnimeList's API v2) and fall back to the list pages when it fails. The response shape is the
  same, field for field. Two values can differ from a list read from the list pages: `imageUrl` is
  MyAnimeList's picture URL rather than the list page's resized one, and users on MyAnimeList's
  classic list layout now get `status`, `startedAt`, `finishedAt` and `updatedAt` instead of `null`.
  A private list still answers `403 PRIVATE_PROFILE`, and a user that does not exist `404 NOT_FOUND`.
  An empty public list answers `200` with no entries, where it answered `502`, unless a list is
  already stored for that user. The profile and the routes built on it (`statistics`, `favorites`,
  `userupdates`, `full`, `about`, `friends`, `clubs`, `reviews`, `recommendations`) cannot use the
  API, which serves only the signed-in user's own profile; they are still served from cache.
  *Before:* `GET /v1/users/AMayacrab/animelist` → `200` with the list fetched on 2026-12-02,
  `meta.stale: true`; an uncached user → `502`. *After:* the list as it is on MyAnimeList,
  `meta.stale: false`.

## 2026-12-13

Published versions: `72ea9f22` (the copy kept while still requested); `3e43d879` (the security
headers).

### Fixed

- **A cached copy that is still being requested is no longer deleted while MyAnimeList refuses to
  refresh it.** Since 2026-11-17 a resource nobody requested for 14 days after it expired is deleted.
  The 14 days were counted from the last successful fetch, so a refresh that kept failing looked the
  same as nobody asking. Since 2026-12-07 MyAnimeList has answered the profile and list pages this API
  fetches with a bot challenge, so a user requested every day would have lost its last copy two
  weeks later, and its `200` with `meta.stale: true` would have become a `502`. The 14 days now
  count from the last request whose refresh failed. The copy is still flagged `stale: true` and
  `refreshFailed: true`, and every request still tries MyAnimeList first. This does not apply when
  MyAnimeList answers that the page is gone or hidden (`NOT_FOUND`, `PRIVATE_PROFILE`): a profile
  deleted, renamed or made private still goes on the schedule its last good fetch set. *Before:*
  `GET /v1/users/AMayacrab/animelist` → `200` with the list fetched on 2026-12-02, then
  `502 UPSTREAM_SUSPICIOUS` from 2026-12-16. *After:* the same `200` for as long as someone requests
  it at least once every 13 days, less the resource's cache lifetime (2 hours for a list, 6 for a
  profile).

### Added

- **Two security headers on every API response.** `X-Content-Type-Options: nosniff` and
  `Strict-Transport-Security: max-age=31536000` (this host only), on successes, errors, `304`s,
  `429`s and preflights alike. CORS is unchanged: `Access-Control-Allow-Origin: *` as before, and
  neither header limits what a page on another origin can read. The site's pages got the same pair,
  plus three page-only headers, from `site/_headers` earlier the same day. *Before:* neither header
  on `GET /health`. *After:* both.

## 2026-12-12

Published versions: `f6f069d4` (the wait for a failed refresh); `acbb09c1` (the CORS headers).

### Fixed

- **Two requests sent together for something MyAnimeList does not have no longer get different
  answers.** Since `5774f35e` (2026-11-18) the second request waits for what the first one fetches.
  When that fetch failed there was nothing to wait for, and it still waited the full five seconds and
  answered `503 REFRESH_IN_PROGRESS`. It now fetches for itself as soon as the first one gives up.
  *Before:* a `GET` and a `HEAD` together for `/v1/anime/99999991` → `404` in 1.9 s for one, `503`
  in 6.9 s for the other. *After:* `404` for both. Waiting requests fetch one at a time, so with many
  of them on the same failing page the last ones can still get the `503`, with its `Retry-After: 5`.
- **A web page on another origin can read the response headers, and revalidate with `If-None-Match`.**
  Apart from a few standard ones such as `Cache-Control`, a browser hides every header the API does not
  name, and it named none: a frontend that got a `429` could not see how long to wait. A request carrying
  `If-None-Match` was blocked before it was sent. *Before:* `response.headers.get('Retry-After')` on a
  `429` → `null`. *After:* `10` or `60`. Readable now: `ETag`, `Retry-After`, `X-Cache-Status`, `X-Request-Id` and
  `X-Worker-Version`. Callers outside a browser see no difference in how they read them.

## 2026-12-07

Published versions: `6058e650` (the forum reply counts); `f7712ca2` (`aboutHtml`).

### Fixed

- **A forum topic with 1,000 or more replies had `replies: null`.** MyAnimeList writes the count
  with a thousands separator (`1,200`), and the parser only read plain digits, so the count was
  dropped. Affects `/v1/anime/:id/forum` and `/v1/manga/:id/forum` (issue #19). *Before:*
  `GET /v1/anime/52991/forum` → topic `2151690` ("Episode 28 Discussion") with `replies: null`.
  *After:* `replies: 1200`. Cached forum lists are refetched on their next request.

### Added

- **`aboutHtml` on `/v1/users/:username`, `/v1/users/:username/full` and `/v1/users/:username/about`:
  the About as MyAnimeList renders it** (issue #20). `about` stays exactly as it was, plain text;
  `aboutHtml` keeps what the text drops — images, centred blocks, links, colours, spoiler buttons.
  **It is untrusted HTML**: it carries MyAnimeList's inline `onClick` handlers and `<iframe>` embeds,
  so sanitise it before rendering. `null` when the profile has no About; an About made only of
  images has `aboutHtml` and `about: null`. *Before:* `GET /v1/users/AMayacrab/about` →
  `{ "about": "…• 𝚐𝚒𝚝𝚑𝚞𝚋 • 𝚕𝚊𝚜𝚝.𝚏𝚖 •…" }`, the five images and the link targets gone. *After:* the
  same `about`, plus `aboutHtml` starting `<div style="text-align: center;"><img class="userimg …`.
  Cached profiles are refetched on their next request.

## 2026-11-18

Published versions: `b00d5e16` (the news fixes); `0c287825` (the user `Cache-Control`); `19ba28ff`, then `87cd9ef8` (the `/random` picks); `5774f35e` (the wait for a refresh in flight).

### Fixed

- **`/news` answered `502` for every title or person without news.** MyAnimeList's empty news page
  is a heading and nothing else — no "no news" notice — and the check that the page was the right
  one looked for a link only news items have. Every such request failed, and since a `502` is never
  cached, each retry went back to MyAnimeList: 135 of the 140 `502`s on 2026-11-18 were one client
  polling nine such titles. Affects `/v1/anime/:id/news`, `/v1/manga/:id/news` and
  `/v1/people/:id/news`. *Before:* `GET /v1/anime/124/news` → `502 UPSTREAM_SUSPICIOUS`. *After:*
  `200`, `data: []`, cached like any other page.
- **A news item without a picture was lost.** The list was cut at each item's picture, so an item
  with none was merged into the one before it and dropped: manga `4632` returned 12 of its 13 news
  items. Every item is returned now, with `imageUrl: null` where there is no picture. Cached news
  lists are refetched on their next request.
- **`/v1/users/:username/statistics` and `/v1/users/:username/full` sent no `Cache-Control`.** Both
  built their answer without the freshness every other cached route carries, so a browser or a CDN
  had nothing to cache them by. `statistics` now announces the profile's remaining freshness, like
  `/v1/users/:username`; `full` announces that of its oldest part, since favorites and updates are
  cached apart from the profile and can be hours older. *Before:* no `Cache-Control`. *After:* e.g.
  `Cache-Control: public, max-age=18000, stale-while-revalidate=21600`.
- **Two requests sent together for something not cached yet no longer lose one of the two.** The
  first fetches from MyAnimeList; the second used to answer `503 REFRESH_IN_PROGRESS` at once, and
  it was the `GET` as often as the other one — an app sending a `GET` and a `HEAD` together lost a
  request on 11 of 12 uncached pages in a test. The second request now waits, up to five seconds,
  for what the first one fetches and answers it. *Before:* `503`, no `Retry-After`. *After:* `200`
  for both; a `503 REFRESH_IN_PROGRESS` remains only if the fetch takes longer than five seconds,
  and it now carries `Retry-After: 5`.

### Changed

- **`/v1/random/*` no longer reads the whole table to pick one entry.** The pick sorted every
  stored row by a random key — 58,851 rows read per anime pick, a fifth of everything the
  database read in the week of 2026-11-11, and up to a second of database time per call that
  every other request queued behind. It now looks up 32 random ids and picks one of those it
  finds: 164 rows read and about 4–20 ms, in one database query. Still a uniform draw from the
  local catalog, with the same body, the same `404 NO_LOCAL_ENTRIES` and the same `no-store`. The
  first version (`19ba28ff`) took two queries per pick, and since each one crosses from the edge to
  the database, it answered ~110 ms slower than before from South America (median 0.30 → 0.41 s);
  the follow-up (`87cd9ef8`) puts the pick back in one, and the median is now 0.27 s from there.

## 2026-11-17

Published versions: `c50fb4cd` (the cache retention), `3a29cf39` (the external-link fix), `4cc1eafb`
(the internal-error mapping), `24bdf18d` (the user updates fix), `34e525fd` (the version header),
`c9910032` (the Jikan-path message).

### Fixed

- **22 anime answered `502` on `/v1/anime/:id` because of one malformed external link.** MyAnimeList
  writes the "Available At" and "Resources" links into the page as users typed them. Most are full
  URLs; some are a bare host with no scheme (`mahouritsu.com`), and a few are not a URL at all. One
  such link failed the whole detail page, every time: 96 failed requests on 2026-11-16, on 22 titles
  (e.g. `39948`, `38778`, `791`), on `/v1/anime/:id` and on every route derived from it — `/full`,
  `/external`, `/relations`, `/streaming`, `/themes`. A bare host is now completed with `https://`
  (MyAnimeList gives no scheme, so `https` is this API's choice), and a link that cannot be read as a
  URL is left out of `externalLinks` instead of failing the page. A link that was already a full URL
  is unchanged. The manga detail reads its links the same way and gets the same fix. *Before:*
  `GET /v1/anime/39948` → `502 UPSTREAM_SUSPICIOUS`, every time. *After:* `200`, with
  `{ "name": "Official Site", "url": "https://mahouritsu.com" }` in `externalLinks`.
- **`/v1/users/:username/userupdates` returned `progress`, `total` and `score` as `null` on every
  entry, and titles with HTML entities.** The numbers were on MyAnimeList's page all along; the parser
  stopped reading each entry one line before them. Affects `/v1/users/:username/full` too, which
  embeds the same feed. `total` is still `null` when MyAnimeList does not know it (`41/?`), and a
  plan-to-watch or plan-to-read entry has no counter, so both stay `null` there. *Before:*
  `{ "title": "I Became the Sea Guardian&#039;s Adopted Daughter", "progress": null, "total": null,
  "score": null }`. *After:* `{ "title": "I Became the Sea Guardian's Adopted Daughter",
  "progress": 60, "total": 60, "score": 5 }`. Cached feeds are refetched on their next request.

### Changed

- **A cached resource nobody has requested for 14 days after it expired is now deleted.** Every ten
  minutes the Worker removes cache entries that expired more than 14 days earlier, in small paced
  batches. Nothing was ever deleted before, and the database was growing toward its fixed 10 GB
  ceiling: 4.46 GB on 2026-11-16, most of it the friends lists one scraper requested between
  2026-10-19 and 2026-11-08 and nobody asked for again. What a caller can notice: such a resource is
  fetched from MyAnimeList again on its next request (`X-Cache-Status: miss`, a few seconds), and if
  MyAnimeList is down at that moment there is no stale copy left to fall back on. Anything requested
  within the window behaves exactly as before. Title details, which `/v1/random/*` draws from, and
  user lists keep their data; only their cache bookkeeping is removed.
- **An internal error of the database answers `503 DATABASE_UNAVAILABLE` with `Retry-After: 10`,
  not `500 INTERNAL_ERROR`.** On 2026-11-16, from 19:30:43 to 19:31:28 UTC, the database executed
  nothing and 88 requests failed with D1's `internal error` — an outage on Cloudflare's side that
  reached callers as if it were a bug in this API. Unlike an overload it is not retried inside the
  request, because the platform does not say whether a write that failed this way was applied. The
  same `503` message now reads "temporarily unavailable" instead of "temporarily overloaded"; the
  code and status are unchanged. Other database failures (a lost connection, an SQL error) are still
  `500`.
- **`X-Worker-Version` carries the id of the version that answered.** It was a fixed string written
  by hand on 2026-07-19 and never updated, so every response since then said
  `jikan-edge-2026-07-19` whatever code produced it — the version that served the database incident
  of 2026-11-16 included. It now comes from Cloudflare's version metadata: the full version id, whose
  first eight characters are the ones this file lists under "Published versions". It reads `local`
  where there is no deployed version (`wrangler dev --remote`, tests). *Before:*
  `X-Worker-Version: jikan-edge-2026-07-19`. *After:* e.g.
  `X-Worker-Version: 4cc1eafb-fcb4-4629-8b1e-37dd97a31029`.
- **A Jikan v4 path says where the route lives.** `GET /v4/...` answered `404 NOT_FOUND` with
  `Route not found.` and nothing else — about 17,000 requests a day from clients built for Jikan and
  pointed at this host. It still answers `404 NOT_FOUND`, now with a message that names the matching
  `/v1` path and links the migration guide. `/v4` is deliberately not an alias of `/v1`: the paths
  mirror Jikan's but the response shape does not, and a Jikan client reading this shape would get
  `undefined` with no error. Any path no route answers now also carries `X-Cache-Status: error` and
  `Cache-Control: no-store`, like every other error, instead of `X-Cache-Status: unknown` and no
  `Cache-Control`. *Before:* `{ "code": "NOT_FOUND", "message": "Route not found." }`. *After:*
  `{ "code": "NOT_FOUND", "message": "This API is not a drop-in replacement for Jikan v4. Routes live
  under /v1 (try /v1/anime/1), …" }`.

## 2026-11-16

Published versions: `ea5847b0` (the database retry and `DATABASE_UNAVAILABLE`), `af9cfec5` (the
`episodes` fix).

Origin: a WeebProfile card lost to `500 INTERNAL_ERROR` on `/v1/users/:username/favorites` during
its 03:07 UTC cron. Every 500 of that week — 984 of them — was the D1 database refusing a query as
overloaded: not a bug, and not MyAnimeList. The check after that deploy found the `episodes` item.

### Fixed

- **A briefly overloaded database is waited out inside the request.** A query D1 refuses as
  overloaded, or while it restarts, is retried for up to 12 s, so a stall that clears in time
  answers normally. *Before:* `500 INTERNAL_ERROR`, in under a second. *After:* the usual `200`, a
  few seconds later (4–10 s measured against a blocked test database).
- **`/v1/anime/:id/episodes` of a single-episode title answers `200` with `data: []`.** MyAnimeList
  has no episode page for a movie, an OVA or a special, and answers it with the same 404 it gives an
  id with no title, so the route answered `404 NOT_FOUND` — uncached, fetching MyAnimeList again on
  every request (~500 an hour on 2026-11-16). The title's own page now tells the two apart, and the
  empty list is cached like any other page. *Before:* `GET /v1/anime/28851/episodes` → `404`, every
  time. *After:* `200`, `data: []`, then `X-Cache-Status: hit`. An id with no title is still
  `404 NOT_FOUND`.

### Changed

- **New error: `503 DATABASE_UNAVAILABLE` with `Retry-After: 10`**, when the database stays
  overloaded through the whole retry window. It replaces the `500 INTERNAL_ERROR` the same condition
  gave before, so a client can tell a passing outage from a bug. Unlike an upstream failure, no stale
  copy can be served here: it lives in the database that is down.
- **`X-Cache-Status` is `error` on every error response**, where it used to be `unknown`. Successful
  responses are unchanged (`hit`, `miss`, `stale`, `local`).

## 2026-11-05

Published version: `4f505cd5`. Over the 24 hours after it went live (2026-11-05 22:05 to 2026-11-06
22:05 UTC), 96 of 316,449 requests answered `502` (0.03%), against 54,018 of 333,416 (16.2%) in the
24 hours before.

Origin: one day of production traffic (2026-11-04/05). 16% of the requests that reached the API —
53.6k of 331k — answered `502 UPSTREAM_SUSPICIOUS`, and every one of them was a title where
MyAnimeList simply has nothing to show. The same title failed every time (no id got both a 502 and
a 200 that day), and a 502 is never cached, so each retry fetched the MAL page again.

### Fixed

- **A list MyAnimeList has nothing in answered `502`; it is `200` with `data: []` now.** MAL shows a
  notice on these pages ("No episode information has been added to this title.", "No characters or
  voice actors have been added…", "No recommendations have been made…", "No discussion topic was
  found."), and the check that the page was the right one looked for the list's rows — absent
  exactly when the list is empty. Affects:
  - `/v1/anime/:id/episodes` on page 1 — long-running shows MAL lists without episode data, e.g.
    Pakkororin (`38099`, 1,512 episodes, none listed). 22k of the day's 502s, on 849 titles.
  - `/v1/anime/:id/characters` and `/staff`, `/v1/manga/:id/characters`. **`/staff` was lost too**:
    a title with no characters can have staff — anime `29955` has a director — and the whole page
    used to fail.
  - `/v1/anime/:id/recommendations`, `/v1/manga/:id/recommendations`.
  - `/v1/anime/:id/forum`, `/v1/manga/:id/forum`.

  *Before:* `GET /v1/anime/38099/episodes` → `502`. *After:* `200`, `data: []`.
- **An anime with no genres answered `502` on `/v1/anime/:id`, `/full`, `/relations`, `/external`
  and the other routes derived from the detail page.** The page check required the word "Genre", which
  is not on the page when MAL lists no genres (274 titles that day, e.g. `38099`, `45824`). The
  response itself always supported it: those titles now answer with `genres: []`. The manga detail
  page had the same check; no manga without genres was found to reproduce it, and it was changed with
  the anime one.

A page that is genuinely broken still answers `502`: an empty list needs MAL's own notice, and a page
whose rows exist but no longer parse is still an error.

Not changed: `/v1/anime/:id/news` on a title with no news still answers `502`. That page carries no
"nothing here" notice to tell an empty list from a broken one.

## 2026-10-13

Published version: `a0004e26`. (As always, the commit that fills in this id ships in the *next*
build — an entry can never name the version that publishes it.) Written on 2026-10-11; dated by the
day it reached production.

Origin: a measurement of 70 routes, with every divergence checked against the live MyAnimeList page.
Every call there returned 200; what it found were **200s carrying wrong or missing data**, plus a few
status codes that described the wrong thing.

### Fixed

- **Relations were 2% complete on long-running titles.** Only the cover tiles at the top of the
  related-entries block were read, never the table under them: One Piece answered with 2 of its 94
  relations, and Berserk lost its Spin-Off and Other entries. Affects `/v1/anime/:id`, `/full`,
  `/relations` and the manga equivalents. Now 94 and 9, matching the page.
- **`synopsis` was `null` on the anime with the longest pages** — One Piece, Detective Conan and
  Naruto Shippuuden among them — because the parser read a fixed 90 KB prefix and the synopsis now
  starts past it.
- **`nameKanji`, `favorites` and `about` were `null` on most popular characters.** Same cause, a
  60 KB prefix: five of the six characters measured (Luffy, Lelouch, Zoro, Naruto, Goku) had all
  three missing.
- **Filler and recap episodes were silently dropped** from `/v1/anime/:id/episodes` — 11 of the 100
  on One Piece's first page.
- **`?type=novel` on manga search returned light novels.** It now returns novels; `lightnovel` is
  still light novels.
- **A title nobody has reviewed answered `502`** on `/v1/anime|manga/:id/reviews`. It is an empty
  list now.
- **`/v1/anime/:id/reviews?page=999` returned page 1 again**, with `hasNextPage: true` — a paginator
  that never ended, because MAL redirects a page past the last back to the first. Past the last page
  it is an empty list now.
- A person's `about` no longer gets a space where an inline link was (`@ seki0908` → `@seki0908`).

### Changed

- **An empty result is `200` with `data: []`, not an error.** A search with no match used to answer
  `404 NOT_FOUND` with "Unable to refresh this resource."; a page past the end of any list answered
  `404`, and on some lists `502` or `503`. All of these are now an empty page with
  `hasNextPage: false`: anime, manga, character and user search; the top lists; the review and
  recommendation feeds; the club index and club members; a title's reviews; the episode list.
  *Before:* `GET /v1/anime?q=zzqqxxyyvvkk` → `404`. *After:* `200`, `data: []`.
- **A thing that does not exist is `404`.** `/v1/characters/99999999` answered `502
  UPSTREAM_SUSPICIOUS`, and `/v1/anime/21/episodes/99999` answered **`200` with every field `null`**.
  Both are `404 NOT_FOUND` now.
- **`name` on `/v1/characters/:id` (and `/full`, `/v1/random/characters`) no longer contains the
  nicknames.** *Before:* `Luffy "Mugiwara, Straw Hat" Monkey D.` *After:* `Luffy Monkey D.`, with
  the nicknames in the new `nicknames` field. `top/characters` keeps MAL's family-first form
  (`Monkey D., Luffy`): the detail page does not carry it for most characters.
- **`alternateNames` on `/v1/people/:id` (and `/full`, `/v1/random/people`) is a list.** *Before:*
  `"Seki Mondoya, 門戸 開, Monto Hiraku"`. *After:* `["Seki Mondoya", "門戸 開", "Monto Hiraku"]`, and
  `[]` where there are none.
- **A search query under three characters is searched.** MyAnimeList treats `q=86` as matching
  nothing, so the anime called *86* could not be found; it is now sent quoted, the way MAL's own
  search accepts it, and returns the four *86* titles. Quoted, MAL matches by substring, so a
  short query also brings titles that merely contain it (`86` brings *GR86 x Initial D* too).

### Added

- **`/v1/anime/:id/episodes?page=N`**, 100 episodes a page (One Piece: 12 pages). It used to serve
  the first page only. Each episode also carries `filler` and `recap`.
- **`preliminary` and `spoilers` on the review routes** (`/v1/reviews/anime|manga`,
  `/v1/anime|manga/:id/reviews`), each `true` or `false`. They map to MyAnimeList's own toggles,
  which filter on its side. Without either you get MAL's default — preliminary reviews **in**,
  spoiler reviews **out**, the same as before. Note that is the opposite of Jikan's preliminary
  default; `?preliminary=false` gets Jikan's behaviour. Both used to be refused as unsupported, on
  the claim that MAL does not separate those reviews. It does.
- **Each review now carries `reviewId`, `url`, `isPreliminary`, `isSpoiler`, `episodesWatched` /
  `chaptersRead`** (from the Preliminary tag, the only place MAL prints them) and **`reactions`**
  (`overall`, `nice`, `loveIt`, `funny`, `confusing`, `informative`, `wellWritten`, `creative`;
  `null` where the page prints none).
- **`continuing` on season entries, and as a parameter.** Entries MAL lists under "TV
  (Continuing)" carry `continuing: true`. `/v1/seasons/now` and `/v1/seasons/:year/:season` still
  return them by default; `?continuing=false` drops them (165 → 120 entries on `seasons/now` the day
  this shipped). Jikan excludes them unless asked, so a port from Jikan wants `?continuing=false`.
- **Search results carry `startDate`, `endDate` and `members`**, plus `rating` on anime and
  `chapters` on manga — read from the same results page, no extra request. A date MAL only partly
  knows keeps what it knows: an announced October 2027 is `2027-10`, a year alone is `2027`. The
  dates come from a two-digit year: up to five years ahead reads as this century, so MAL's handful
  of titles from 1917–1931 show up in the 2000s. The detail page has the full date.
- **New search filter values:** anime `type=cm`, `pv`, `tv_special`; manga `status=hiatus` and
  `discontinued`.
- **`birthDate`** on people, `YYYY-MM-DD`, only when MAL prints day, month and year. `birthday` keeps
  MAL's own text, because many birthdays there have no year (`Sep 8`) and a date field would drop
  them.
- **An OpenAPI 3.1 document at [`/openapi.json`](https://jikan.lucashdo.com/openapi.json)**, one
  path per route with its query parameters and response schema, generated from the code and checked
  by a test so it cannot drift. The parameters this API refuses, with the reason for each, are under
  `x-unsupported-parameters`.

## 2026-09-14

Published version: `8470d88f`. (As always, the commit that fills in this id ships in the *next*
build — an entry can never name the version that publishes it.)

### Fixed

- **An exact-title search no longer returns `502 UPSTREAM_SUSPICIOUS`** ([issue #16](https://github.com/LucasHenriqueDiniz/jikan-edge/issues/16)). Searching for a title by its full name — e.g. `GET /v1/anime?q=Lv999+no+Murabito&order_by=start_date&sort=desc` — answered 502, while a shorter query (`q=Lv999`) worked and returned that very entry. The more precisely you asked, the more likely you were to hit the error.

  The cause: MyAnimeList redirects an exact-title search straight to that title's detail page instead of showing a results list, and the API was treating the detail page as a suspicious response. It now recognizes that redirect and returns the matched title as a **one-entry list** (anime entries carry `episodes`, manga entries `volumes`, as everywhere else). Both `/v1/anime?q=` and `/v1/manga?q=` are fixed. A genuine wrong page is still refused with 502, and a detail page the parser cannot read degrades to 502 rather than a 500. No cache invalidation was needed — the old behavior was an error, which was never cached.

- **`GET /v1/manga/:id` no longer returns `500 INTERNAL_ERROR` for a manga with a distinct English title.** Titles such as `/v1/manga/4632` (*Oyasumi Punpun*) failed outright: MyAnimeList embeds the English title *inside* the main title element, and the parser could not read past it, so it rejected the whole page. It now reads the title correctly. Surfaced while fixing the search redirect above (the same titles broke that route too).

- **A page the parser cannot read now answers `502 UPSTREAM_SUSPICIOUS`, not `500 INTERNAL_ERROR`.** When MyAnimeList serves markup a route's parser does not recognize, that is an upstream-shaped failure, and it now carries the same `502` code as any other suspicious upstream response — consistent across every route, where before some routes leaked a generic `500`.

## 2026-08-27

Published versions: `4ce71084`, `9d3445dd`, `a07e0742`, `629508ce`, `ebeba400`, `5b41891e`,
`f2b389cd`, `086145f9`, `2139e894`, `9679c755`, `44d028aa`, `0523faba`, `b9cf7782`, `f7d1a163`,
`feaf775d`, `aa5baaa9`, `dff313ec`, `61a0c56e`, `7f6b59d3`, `1f16e42c`. The deploy publishing this
filled-in line is not named — an entry can never name the version that ships it, the same
structural gap as the 2026-08-16 section.

Of those, eight carried the changes below: `629508ce` raised the size ceiling to 5 MiB, recovering
five of the seven affected titles, `5b41891e` added the per-call fetch budget that recovered the
remaining two, `9679c755` carried both the profile fix and the cache headers, `0523faba` the genre
fix, `f7d1a163` the seasonal media type, `aa5baaa9` the random-route changes, `61a0c56e` the
refresh that no longer blocks the caller who trips it, and `1f16e42c` the unstorable-resource
error. The rest are documentation and a line-ending correction, with no change in behaviour.

`1f16e42c` took about 15 minutes to appear rather than the usual minute. Nothing was wrong with it —
worth knowing only because a build that has not shown up yet is not the same as a build that
failed, and the difference is not visible from `wrangler deployments list`.

The `?sfw` item below was written on 2026-08-26 and merged the next morning. As with the 2026-08-16
section, the date here is the one it reached production, not the one it was written on.

### Added

- **Responses now carry `Cache-Control` and `ETag`, so they can finally be cached and
  revalidated.** Until now not one response carried either, which made every route uncacheable by
  omission: browsers, CDNs and your own HTTP client had no way to reuse an answer or to ask whether
  it had changed, so a client polling a route re-downloaded an identical body every time.

  `Cache-Control` states the freshness that **remains**, not the full TTL — a resource fetched five
  hours into its six-hour life advertises one hour, so a shared cache cannot keep serving it long
  after this API considers it stale. It also carries `stale-while-revalidate`, which lets a shared
  cache keep answering during a refresh instead of making a caller wait on MyAnimeList.

  `ETag` enables conditional requests. Send it back as `If-None-Match` and an unchanged resource
  answers `304` with no body — on `GET /v1/anime/21/characters` that is **1,132,672 bytes down to
  0**. All the header's real forms work: a list, `*`, and `W/` weak tags.

  **Two things are deliberately never cached.** Errors are `no-store`, so an upstream outage or a
  rate-limit answer cannot outlive the condition that caused it. `/v1/random/*` is `no-store` too —
  a shared cache storing those would pin one entity and serve it to everyone, which is the opposite
  of what the route promises.

  **Nothing about the bodies changed**, and no request that worked before behaves differently. If
  you ignore the new headers you get exactly what you got yesterday.

### Added

- **A resource too large for this deployment to store now says so: `507 PAYLOAD_TOO_LARGE`.** The
  database has a hard ceiling on how large a single stored record can be. Nothing reaches it today —
  the largest is a little under a third of the measured limit — but the biggest records are cast and
  staff lists for very long-running series, and those only grow.

  Until now hitting it would have been indistinguishable from a bug. With no earlier copy of the
  resource stored, you would have received a bare `500 INTERNAL_ERROR` with nothing pointing at
  size; with an earlier copy, you would have kept receiving that copy, flagged `"stale": true`,
  with no way to tell a passing MyAnimeList outage from a resource that can never be updated again.

  Now the first case is `507` with the code `PAYLOAD_TOO_LARGE`, and the second still serves the
  stored copy — answering something beats answering nothing — but is recorded as an operational
  error rather than a routine refresh failure, because unlike an outage it does not clear on its
  own.

  No other error changed. This is recognised only from the database's own too-large signal, so an
  ordinary failure is still reported as an ordinary failure.

### Changed

- **The request that trips a cache expiry is no longer the one that pays for the refresh.** When a
  resource's six-hour lifetime lapsed, the next caller waited out the full fetch from MyAnimeList —
  seconds — while everyone arriving beside them was handed the stored copy instantly. The penalty
  landed on whoever got there first, which is backwards.

  That caller now gets the stored copy immediately too, and the refresh runs after the response is
  sent. Measured on one route with a 60-second lifetime: the first request past expiry went from
  doing a cold fetch's work to **686 ms**, and the request after it already saw the refreshed
  copy. Nothing else about the answer changed — it is flagged `"stale": true` exactly as the
  concurrent case already was, and `Cache-Control` still says `max-age=0` so your own cache
  revalidates.

  **A resource that has been expired for longer than its own lifetime is not served this way** —
  there the caller waits and gets fresh data, because handing back something that old is worse than
  the wait. That boundary is the same one `stale-while-revalidate` in the header already advertised.

  This does not apply after a parser fix either: when the stored copy predates a correction, callers
  wait and get the corrected value rather than the old one one last time.

- **The five `/v1/random/*` routes now all answer the same `meta` shape.** Four of them
  (`anime`, `manga`, `characters`, `people`) returned `meta: { requestId }` while
  `/v1/random/users` returned the standard `cached`, `stale`, `refreshFailed` and `fetchedAt`. A
  client reading `meta.fetchedAt` got `undefined` on four routes of the same group and a real value
  on the fifth. All five now return the standard four fields.

  **`requestId` is gone from the body of those four successful responses.** It was the only one of
  93 successful responses in this API that carried it — `requestId` belongs to error bodies, where
  it is the handle to quote in a bug report, and every error still carries it. If you were reading
  it from a `200` on these routes, it was available nowhere else, so nothing else in your code
  depended on it.

  `stale` on those four is worked out from the age of the stored entity, because they are the only
  reads that never refresh: a pick can hand you something scraped weeks ago, and now says so.
  `cached` is always `true` and `refreshFailed` always `false` — the entity comes from the local
  catalogue and nothing was fetched to get it.

### Fixed

- **`GET /v1/random/users` was cacheable, which made it not random.** It answered
  `Cache-Control: public, max-age=21599`, so a shared cache or CDN would store one "random" user and
  hand that same profile to everyone for six hours. The other four picks already said `no-store`;
  this one reads a real profile through the normal caching path and inherited that profile's
  lifetime. It now says `no-store` like the rest of the group.

- **Every seasonal entry said its `type` was `null`.** All 891 entries across `GET /v1/seasons/now`,
  `/v1/seasons/upcoming` and `/v1/seasons/:year/:season`, plus all 130 in `GET /v1/schedules`,
  reported `"type": null`. Not one entry in the group had a type, so anything that sorted or grouped
  by media type — TV versus movie versus ONA — had nothing to work with.

  They now carry the same value the detail route gives for the same anime: `TV`, `OVA`, `Movie`,
  `Special`, `ONA`, `TV Special`, or `Unknown` where MyAnimeList itself says unknown (61 of the 415
  upcoming entries, which is the honest answer for a show that has not announced a format yet).
  Verified across 1,021 live entries with no nulls left, and one sample of each type checked against
  `/v1/anime/:id`.

  Cached seasons and schedules refresh into the new shape on their next read.

- **Browsing by genre alone returned nothing, for every genre and both media types.** `GET
  /v1/anime?genres=1` answered `200` with `"data": []` — for Action, which has 5012 titles by this
  API's own `/v1/genres/anime` count. `GET /v1/manga?genres=1` did the same. Every genre id was
  affected. You were told "nothing matches", which is worse than an error: a plausible wrong answer
  is one you have no reason to question.

  It only broke when a genre was the **whole** request. Adding anything at all — `q`, `type`,
  `order_by`, or just asking for page 2 — worked, which is why the fault could sit there unnoticed:
  `?genres=1` returned 0 items while `?genres=1&page=2` returned 50.

  MyAnimeList redirects a request whose only parameter is one genre to its genre-browsing page,
  which is a different page with different markup, and the results parser found no rows there.
  Requests now carry the same category field MyAnimeList's own search form sends, so a genre-only
  search stays on the search page. Nothing else about search changed: the same queries return the
  same results in the same order.

  **The guard that should have caught it was also fixed.** The check that decides whether an
  upstream page is the page we asked for was weak enough to accept the genre-browsing page. It now
  rejects it, so this class of mistake answers `502 UPSTREAM_SUSPICIOUS` instead of an empty list. A
  search that genuinely matches nothing still returns an empty list, as before.

  Empty results already cached for a genre-only search are discarded rather than served out for the
  rest of their lifetime.

- **User profiles were missing their avatar and their About text — for every user.** `GET
  /v1/users/:username` returned `avatarUrl: null` and `about: null`, and
  `GET /v1/users/:username/about` returned `{ "about": null }`, no matter whose profile you asked
  for. Both fields are now populated whenever MyAnimeList actually has them.

  These were two unrelated faults that happened to land on the same page. The avatar was searched
  for only in the first 30,000 characters of the profile, and it sits right around that boundary —
  so whether you got an avatar was decided by a few dozen bytes of unrelated markup further up the
  page. The About text was looked up by searching for the heading `About Me`, which does not appear
  anywhere on a MyAnimeList profile, so that field could never have been anything but null.

  **`null` still means null.** A user with no profile picture, or who has written no About, still
  gets `null` for that field — the fix does not invent content. Verified against real profiles in
  both directions.

  If you worked around these by treating the fields as unavailable, you can stop. Cached profiles
  refresh into the new shape on their next read rather than all at once.

- **One Piece and Detective Conan now return their cast and staff too.** These were the two titles
  the earlier fix in this same section could not reach — 9.9 MB and 7.3 MB, past both the 5 MiB
  ceiling and the 8-second upstream timeout. `GET /v1/anime/21/staff` returns **541 staff members**
  and `/characters` returns **1482**; Detective Conan returns 471 and 2110. Every route listed as
  broken earlier today now works.

  This also makes the staff fix announced on 2026-08-16 real for the first time: it promised the
  full One Piece staff list instead of the first 80, and that route has been answering `502` ever
  since, so nobody ever received the fix. 541 is the number it was written for.

  Rather than loosen the limits for all 96 routes, the character-page fetch now asks for its own
  budget (20 s, 16 MiB) while the global defaults stay at 8 s and 5 MiB — a runaway document on any
  other route still gets caught. **One consequence worth knowing if you time out clients:** a cold
  request for One Piece takes around 7 seconds, because the page genuinely is 10 MB. Cached
  requests are unaffected, and the 6-hour TTL means almost all of them are cached.

  **No response shape changes**, and nothing that worked before behaves differently.

- **The longest-running series returned `502` for their entire cast and staff.** `GET
  /v1/anime/:id/characters` and `/staff` answered `502 UPSTREAM_SUSPICIOUS` for **One Piece,
  Detective Conan, Naruto, Naruto Shippuden, Bleach, Pokémon and Fairy Tail** — both routes read
  the same MyAnimeList page, so both failed together. The page for these titles is simply larger
  than the 2 MiB ceiling this API imposed on any upstream document; that ceiling is now 5 MiB.

  **Five of the seven are fixed** (Naruto, Fairy Tail, Bleach, Pokémon, Naruto Shippuden), along
  with the titles that were about to cross the same line — Dragon Ball Z sat at 96 % of the old
  limit and One Piece's *manga* page at 91 %, both answering `200` only by luck of timing.
  **One Piece and Detective Conan still fail**, at 9.9 MB and 7.3 MB: those are held back by the
  8-second upstream timeout rather than by the size limit, and lifting that safely is a separate
  change. If you consume those two titles, this release does not yet help you.

  There was never any cached data behind these routes to fall back on, so this was a hard error
  rather than stale data — and it means the One Piece staff fix announced on 2026-08-16 ("returned
  80 of One Piece's 542 staff members") has in fact never been reachable in production for that
  title. It becomes reachable when the timeout change lands.

  **No response shape changes.** Requests that already worked return exactly what they returned
  before; the parser was never the problem.

- **`?sfw` pointed you at a parameter that is also refused.** The `400 UNSUPPORTED_PARAMETER` for
  `sfw` ended with `Use "genres_exclude" or "rating".`, but `genres_exclude` is refused by this same
  API — taking the advice bought a second request and the same wall. The message now names only
  `rating`, and says it applies to anime search (`GET /v1/anime`), since MyAnimeList's manga search
  page carries no classification field. **Error text only:** the same requests are accepted and
  refused as before.

## 2026-08-18

Published versions: `3810fd7b`, `96e592e6`, `5fb481a6`, `40959124`, `b0e3ba13`, `b689413b`,
`3d97bdf8`, `2d4f3446`, `c214be3f`.

Nine for three changes, because each one shipped twice: the Cloudflare Git integration deploys on
every push to `main`, and these were also deployed by hand. The push-triggered build is the one
that ends up serving, since it lands last. Deploying manually before pushing is redundant here.

### Changed

- **New base URL: `https://jikan.lucashdo.com`.** All documentation, the landing page and `llms.txt`
  now point there. **Nothing breaks:** `https://jikan-edge.lucas-hdo.workers.dev` still serves the
  exact same Worker, on the same D1 cache, and is not scheduled for removal — no redirect, no
  deprecation window, no action required from existing integrations. The custom domain is additive
  (`workers_dev` stays `true`); prefer it for new work so a future move off `*.workers.dev` costs
  nothing.

- **`MAL_USER_AGENT` now identifies the API as `jikan-edge/0.1 (+https://jikan.lucashdo.com)`.**
  Only MyAnimeList sees this; no response changes.

### Fixed

- **Self-hosting: `npm run setup` empties the `routes` list.** Without it a fork would inherit the
  maintainer's custom domain and `wrangler deploy` would fail on a zone it cannot claim.

## 2026-08-16

Published versions: `d75c8e94`, `80846de6`, `3853a33d`.

`3853a33d` carried no code — it is the deploy that published this entry, and it was added here on
2026-08-18, after the fact. An entry cannot name the version that ships it, so the last id of any
day has to be filled in afterwards; the gap is expected, not a missing release.

Everything here except the last two entries was written on **2026-08-10** and only reached production
today. The deploy pipeline itself was broken: a stray `pnpm-workspace.yaml` made every Cloudflare
build fail while installing dependencies, so no build had succeeded since the Git integration was
connected on that date, and production kept serving code from 2026-07-31. If you consume this API,
these are fixes you had not been getting yet — not fixes you already had.

### Fixed

- **Opening and ending themes came back empty.** `GET /v1/anime/:id/full` and `/themes` answered
  `{ "openings": [], "endings": [] }` for titles whose theme widget MAL has already migrated —
  Frieren returned nothing at all, and Fullmetal Alchemist: Brotherhood, which carries both markups
  on the same page, lost half its themes. Both formats are now read per line rather than per page.

- **Staff lists stopped at the first 80 KB of the page.** `GET /v1/anime/:id/staff` returned 80 of
  One Piece's 542 staff members — ~85 % dropped with a `200` and no indication anything was missing.
  The cut now falls at the next real heading, or at the end of the document.

- **`GET /health` accepted query parameters it documents as invalid.** `?anything=1` answered `200`
  instead of `400`; the guard existed but was registered after the route, so it never ran.

- **A database blip could hide data that had already been saved.** When the refreshed value was
  stored but the bookkeeping write that follows it failed, the response fell back to the **previous**
  value labelled `refreshFailed: true`, even though the new one was already in the database.

- **User search answered `500` on an unrecognised page.** `GET /v1/users?q=` now answers
  `502 UPSTREAM_SUSPICIOUS`, and no longer risks echoing the query back as if it were a username it
  had actually found.

- **`background` ended with a stray "Edit".** Every anime with a Background section carried the
  next section's edit link as the last word of the text — `"…anime aimed at adult audiences.\n\nEdit"`.
  Cached entries keep the old value until their 6 h TTL expires; nothing else changes about the field.

### Changed

- **`ClubDetail.staff` is now `{ username, url, role }[]`**, where it used to be strings shaped like
  `"Name (Role)"`. `GET /v1/clubs/:id` and `/staff` are affected. The profile link was always in the
  markup and was being thrown away, and the concatenated form was ambiguous whenever a name or a role
  contained parentheses.

### Operational notes

- Detail, `full` and the media sub-routes of the same entity now prime each other's cache, so asking
  for `/full` right after `/detail` no longer triggers a second fetch of the same page upstream. No
  response shape or value changes.
- Failed upstream requests are retried once, but only for connection errors and timeouts — never for
  answers MAL gave deliberately (not found, private, rate limited).
- One migration ships, `0012`, and it only repairs stored bookkeeping: the parser version recorded
  for user update rows, which had been frozen at its first value.

## 2026-07-30 (second release of the day)

Published versions: `42f848f4`, `c098b3b5`, `1320a613`, `89bfcadc`, `cdcce2cd`, `499408ac`, `53c31b76`.

Two things landed together: the self-hosting fix below, and a content sweep that compared every
route against the official Jikan v4.

Prompted by [issue #1](https://github.com/LucasHenriqueDiniz/jikan-edge/issues/1): the first person to
self-host this got `500 INTERNAL_ERROR` on every route, and nothing in the response or the README
said why.

### Added

- **`GET /health` now reports `data.checks.database`** — `ok`, `not_migrated`, `not_configured` or
  `unavailable`. Additive: `status` and `service` are unchanged, and the route still answers `200`
  when the database is degraded, so uptime monitors keep reading it the same way.
- **A setup command for self-hosters**: `npm run setup` creates the D1 database, writes its id into
  `wrangler.jsonc` and applies the migrations. Full guide in
  [`docs/self-hosting.md`](docs/self-hosting.md), including the Free-plan CPU caveat.

### Fixed

- **A deploy with no schema no longer fails as an unexplained server error.** Every route reads the
  cache table first, so an un-migrated database produced `500 INTERNAL_ERROR` everywhere. Those two
  cases now answer `503` with `DATABASE_NOT_MIGRATED` or `DATABASE_NOT_CONFIGURED` and the command
  that fixes them. A genuine D1 outage still answers `500` — being told to re-run migrations you
  already ran is worse than being told nothing.

### Removed

- **The unused `SNAPSHOTS_BUCKET` R2 binding.** It was never referenced in the code, but it forced
  everyone cloning the project to create an R2 bucket. Nothing about the API changes; self-hosting
  loses a required step. If you already created the bucket, you can delete it.

---

The rest of this release comes from a second sweep: every route compared side by side against the
official `api.jikan.moe/v4` in the same window. No route was broken — all 98 answered `200`. What
turned up was **content**: data leaving thinner than the source, unusable, or wrong in a way nothing
flagged.

### ⚠️ Breaking

- **Genres, studios and authors are objects now, not strings.** `["Action", "Sci-Fi"]` became
  `[{ "malId": 1, "name": "Action", "url": "…" }]`. Applies to `genres`, `themes`, `demographics`,
  `studios`, `authors` and `producers`/`licensors` on anime and manga detail.

  This closes a loop that was broken inside the API itself: `GET /v1/anime?genres=1` has always
  taken numeric ids, but no response ever handed one back — you could filter by genre and never
  learn a title's genre ids. They were in the page all along, in the link this API was reading the
  name out of.

- **`serialization` is now `serializations`, and it is an array.** A manga can run in more than one
  magazine; a string could only ever hold the first.

- **`aired` and `published` are objects.** `"Apr 3, 1998 to Apr 24, 1999"` became
  `{ "from": "1998-04-03", "to": "1999-04-24", "string": "Apr 3, 1998 to Apr 24, 1999" }`. `string`
  keeps MAL's own wording, so nothing is lost. A date only appears when the page gives day, month
  and year — Berserk reads `"Aug 25, 1989 to ?"`, so its `to` is `null` rather than an invented one.

- **`GET /v1/manga?q=` returns `volumes` instead of `episodes`.** The old field was not merely
  misnamed: MAL's manga results table carries the **volume count** in the column this API was
  reading as episodes. Searching Fullmetal Alchemist returned `episodes: 27`, and 27 is its volume
  count (it has 116 chapters). Manga has no episodes; the number was real and the label was wrong.

- **A query parameter this API does not honour is now `400`, not a silent `200`.** `?limit=5`,
  `?sfw`, `?sort=asc` and `?min_score=8` used to answer `200` and do nothing, which is the one kind
  of divergence a caller cannot detect. Two codes tell the cases apart: `UNKNOWN_PARAMETER` for a
  name that does not exist, `UNSUPPORTED_PARAMETER` for one Jikan has and this API deliberately does
  not — with the reason in the message. `?limit=` still works on the two user list routes, which
  page over local storage rather than over a MyAnimeList page.

- **An invalid `page` or `limit` is `400` instead of being quietly corrected.** `?page=0`, `?page=abc`
  and `?page=-5` all used to become page 1 without a word; `?limit=99999` became 300. `page` is also
  capped at 1000 now — every distinct page number costs a real upstream request.

### Added

- **`url` on every entity**, carrying MAL's canonical link with its slug. Previously 78 of 95 routes
  gave no way to link back without rebuilding the URL by hand.
- **`images` on anime, manga, character and person detail**: `{ small, medium, large }`. The
  variants are **not** uniform on MAL's CDN — a character has no large, a person has no small, a
  producer logo has neither — so each is `null` where the CDN genuinely has nothing, never a
  derived URL that 404s.
- **Fields that were always on the page and never emitted**: `scoredBy` (how many votes are behind
  the score), `season`, `year`, `airing`/`publishing`, `broadcast`, `background`, `titleSynonyms`
  and `trailer`.
- **`meta.pagination` on every paginated route** — `{ page, limit, count, total, hasNextPage }`.
  Before, only the user lists had it and everything else returned a bare array with no way to know
  whether another page existed. `total` is a number only on the user lists, which are counted
  locally; elsewhere it is `null`, because MAL prints no total and deriving one would be invention.
- **Search filters `sort`, `letter`, `min_score`, `start_date`, `end_date` and `magazines`** (manga
  only). Dates take Jikan's `YYYY-MM-DD`. One edge belongs to the source rather than to us: an entry
  whose date MyAnimeList does not have is **included** by either bound rather than filtered out.
- **`order_by` went from 3 accepted values to 9**: `start_date`, `score`, `episodes`/`volumes`,
  `end_date`, `type`, `members`, `rating`, `mal_id`. `title` is deliberately absent — MyAnimeList
  returns the same order in both directions for it, so offering it would be a sort that does not
  sort.
- **`genres` with several ids means "has all of them", not "has any"** — that is MyAnimeList's
  behaviour, not a choice here: on "love", genre 12 returns 16 results and genre 49 returns 3, and
  the two together return zero.

### Withdrawn the same day

- **`genres_exclude` was announced earlier in this release and does not work.** The check behind it
  compared result *counts* — 17 without the flag, 20 with it — and stopped there. Comparing the
  actual entries, 16 of the 18 results are the same ones the un-inverted filter returns: MyAnimeList
  ignores the flag. It now answers `400` with that evidence in the message. The same investigation
  retired `producers`: the field exists on the search page but no longer filters — "gundam" with and
  without it returns the same set.

### Fixed

- **List routes served a 50×70 thumbnail where a poster exists.** 31 routes published the resized
  copy MAL embeds in its own tables — 2 KB where the same path holds 56 KB. `imageUrl` is now the
  original everywhere.
- **Long text arrived with every paragraph break flattened.** Synopses, `about` and `moreinfo` came
  through as one wall of text because tag stripping turned MAL's `<br>` into spaces. Cowboy Bebop's
  synopsis is 1,027 characters and had zero line breaks.
- **Some punctuation reached responses undecoded** — `&mdash;` was visible in `/v1/anime/5114` and
  `/v1/manga/2`. Related: entities were being decoded *before* tags were stripped, so a literal
  `&lt;b&gt;` written by a user turned into a real tag and was eaten.

### Known divergence, on purpose

- **`duration` keeps MAL's punctuation**: `"24 min. per ep."`, where Jikan prints `"24 min per ep"`.
  That is what the page says, and this API reports the source rather than tidying it.
- **`?filter=` on `/v1/top/anime` and `/v1/top/manga` takes different values per medium.** Anime
  accepts Jikan's four (`airing`, `upcoming`, `bypopularity`, `favorite`); manga accepts only
  `bypopularity` and `favorite`. That is not an omission: comparing the id sets, `publishing` and
  `upcoming` return the unfiltered manga list unchanged, because MAL's top-manga page has no such
  tab. Jikan lists all four; two of them do nothing there. Anything else is `400 INVALID_FILTER` —
  MAL ignores an unrecognised tab silently and serves the unfiltered list with a `200`, so passing
  the value through would answer with the wrong data and no way to tell.

## 2026-07-30

Published versions: `116479bb`, `7d5fea93`, `f2185eaf`, `48dbfd6a`, `400eff03`, `044942c8`.

A day on a single theme: data that existed at the source and the API either withheld or got wrong without saying so. Found by sweeping all 98 routes in production, not by a bug report.

### ⚠️ Breaking

- **`sourceVersion` is gone from every response.** The field appeared on profiles, statistics, list entries and on anime, manga, character, person, club and producer details. It published the internal cache-invalidation token (`user-html-v3`, `anime-html-v1`, …) and was being read as the API version — which is the `v1` in the path and **has never changed**. If you read this field, stop: it was never contract. The cache mechanism is untouched; it simply stopped being public.

  For a few hours after the first deploy the field still showed up in responses served from rows written before the change. A migration now strips it from those rows, so it is gone everywhere rather than fading out over a TTL cycle.

### Fixed

- **User lists returned 502 for a large share of accounts.** `GET /v1/users/:username/animelist` and `/mangalist` failed for every user whose profile uses MAL's **modern** list layout — which is the user's own setting, not something wrong with the page. The parser only recognised classic-layout markup.

- **The classic layout was dropping entries silently.** Worse than the 502, because it answered 200: without the `?status=7` parameter, MAL's page serves fewer entries than the profile declares.

  | User | Layout | Before | Now | Profile declares |
  | --- | --- | ---: | ---: | ---: |
  | Xinil | modern | 502 | 399 | 399 |
  | Karinyia | modern | 502 | 2,354 | 2,354 |
  | jet2r0cks | modern | 502 | 898 | 898 |
  | AMayacrab | classic | **273** (no error) | 360 | 360 |
  | Zel | classic | 514 | 514 | 514 |

- **An anime titled "86" took down an entire list.** MAL leaves a numeric-looking title unquoted, so `86` (*86 Eighty-Six*), `1` and `663114` arrive as JSON numbers. The title came out empty, failed validation — and since one invalid item rejects the whole page, a 2,354-entry list fell over because of a single row.

- **Profile statistics could serve a manga number as if it were the anime one.** Extraction used a fixed 8 KB window from `Anime Stats`, and `Manga Stats` sits ~2 KB away — inside it. With every row present the answer came out right by luck of match order; MAL omitting or renaming one row was enough to serve the wrong value with no error at all.

- **`daysWatched`, `rewatched`, `daysRead` and `reread` were never emitted** by `GET /v1/users/:username/statistics`. Not a source limitation — all four have always been in the same profile HTML the API already fetched.

### Added

- **List entries carry more fields** when they come from the modern layout: `status` (`watching`/`reading`, `completed`, `on hold`, `dropped`, `plan to watch`/`plan to read`), `total`, `startedAt`, `finishedAt` and `updatedAt`. On the classic layout they stay `null`, because the page does not expose them — a deliberate asymmetry: an honest `null` beats an invented value.

- **New `501 LIST_TOO_LARGE` error** when a list runs past the 6,000 entries the API reads in one refresh. It is the only code that does not come from the source. Before this limit existed explicitly, the overflow was truncated silently.

- **`GET /v1/genres/anime` and `GET /v1/genres/manga` work.** They used to return 500 — MAL serves the genre sidebar of its browse pages truncated to ~12 entries for requests coming from Cloudflare's network, and the API refuses to cache a partial taxonomy as if it were whole. The full taxonomy turned out to be on a different public page (the search page's content filter), which arrives intact: **78 entries for anime, 79 for manga**, verified from Cloudflare's own network rather than from a developer machine.

  Each entry now carries `count` (titles in that genre) and `type` — `genres`, `explicit_genres`, `themes` or `demographics`, the same four categories Jikan uses — and `?filter=` narrows the list to one of them (`400 INVALID_FILTER` otherwise). The ids are the ones the `genres` filter on anime/manga search expects.

- **A completeness guard on lists**: the assembled list is checked against the profile's own `totalEntries`. Extracting fewer entries than declared is now rejected with the counts in the message (`extracted 273 of 360`) instead of becoming an incomplete 200. Extracting more is accepted — a counter cached before the user added entries is legitimately behind.

### Operational notes

- The statistics fields needed no migration — they are JSON in columns that already existed. One migration did ship, and it only rewrites stored payloads: it strips the leftover `sourceVersion` key and drops the two cached genre rows, whose content was the old truncated taxonomy.
- The list cache version is separate from the profile one, so this fix invalidated lists only — cached profiles and statistics were not dragged into a mass refetch. The genre taxonomy has its own cache version too, for the same reason.

## Before 2026-07-30

Not covered here. Two earlier changes still catch consumers off guard and are described in [`docs/routes.md`](docs/routes.md): `GET /v1/schedules` without a filter began returning an object keyed by day instead of a flat list (2026-07-27), and favorites and `userupdates` began emitting `malId` instead of `mal_id`.
