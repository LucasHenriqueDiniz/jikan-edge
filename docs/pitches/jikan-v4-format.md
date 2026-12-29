---
tags:
  - pitch
  - parity
  - contract
status: active
kanban:
---

# Pitch — Jikan's own format at `/v4`

jikan-edge is not affiliated with Jikan. This document describes a compatibility format, checked against
Jikan's MIT-licensed source and against its archived answers.

## Problem

Jikan's public API closed on 2026-10-01. Apps written for it have a working client, types and error
handling, and nothing to point them at. Before this change `/v4/*` answered `404` here with the name of the `/v1` path, because
the paths match and the shapes do not: moving to `/v1` meant rewriting every place that reads an answer.

The demand is measured. `/v4/*` drew about 17,100 requests a day in one week of November and 130,000 `404`s
in the seven days to 2026-12-24, and 503 public GitHub projects still name Jikan's address. What they call
most: `/anime` (160 projects), `/top/anime` (57), `/anime/{id}` (52), `/manga` (26), `/random/anime` (18),
`/anime/{id}/full` (18), `/characters` (15), `/seasons/now` (13). Of the parameters, `q` (124), `limit` (51)
and `page` (38) are most of the use.

## Solution

An app changes `https://api.jikan.moe/v4` to `https://jikan.lucashdo.com/v4` and nothing else.

`/v4` is a translation at the HTTP edge. It calls the services `/v1` calls, in process, over the same cache
keys, and writes nothing to the database that `/v1` would not have written, with one exception: the daily count
of the catalogue, below. `/v1` stays the main API and none
of its answers changes.

```
GET /v4/... ─ src/http/v4/routes ─ parameters read the way Jikan read them
                     │
                     ├─ the services of /v1 (same cache keys) ─ MyAnimeList
                     ├─ stored titles, by primary key, for the fields a list does not print
                     └─ src/http/v4/format ─ pure converters, one per shape
```

**Lists.** Order, score, members, episodes and position come from the list, which is newer. The other
fields come from the stored title, with no extra request to MyAnimeList. A title that is not stored keeps
every field, as `null` or `[]`. Measured before this pitch: the 300 first of each ranking are all stored, 102
of the 103 of the current season, and 368 of the 370 results of eight searches.

**Filters.** One MyAnimeList does not have is applied to what is stored. One that cannot be honoured is a
`400` in Jikan's shape that says why; no list is ever answered without a filter that was asked for. Two
exceptions: `unapproved` is accepted and changes nothing, because only approved entries are public, and a
name Jikan never had (`query`, `nsfw`, `_`) is ignored, as Jikan ignored it.

**Errors** have Jikan's shape (`status`, `type`, `message` or `messages`, `error`), the `429`, the missing
route and a MyAnimeList failure included.

### Pagination, an exception to D7

Jikan's `pagination` says `last_visible_page` and `items.total`, and typed clients read both as integers, so
they cannot be `null`. MyAnimeList prints a total nowhere. What `/v4` answers:

| The list | `last_visible_page` and `total` |
|---|---|
| ends in what was read (a season, the last page of a search) | exact |
| prints the number of its last page (searches, episodes) | that page, and the fewest entries it implies |
| neither (rankings) | the current page plus one while there is another, and the fewest entries that are certain |

`has_next_page` is always right, and is what a client should follow. This is the one place where the API
answers a number MyAnimeList does not print, and it is a lower bound, never a guess above the truth.

### The order of a season, a second exception to D7

`/v1` keeps the order of MyAnimeList's page: by type, and by members inside each type. Jikan sorted the whole
season by members, and a season of 250 titles read 25 at a time shows nothing but new TV series otherwise. The
three season routes of `/v4` sort by members, highest first. The number is the page's own; only the order is
ours.

### The count of the catalogue

`/anime`, `/manga` and the like with no `q`, filter or order are the whole catalogue by ascending id, out of
what is stored. A total, and a page deep in the list, need to know how many entries come before a place, and
counting them on each request would read the whole table.

One row, `catalog:count` in `catalog_lists`, holds the number of stored entries in each block of 1,000 ids. The
trigger of the producer census writes it once a day, after the census. It reads by ranges of 3,000 ids of the
primary key, one at a time with a pause of 300 ms before each: some 210 reads and as many rows as there are
entries stored, about 300,000, for one row written. A read over 2 seconds, a run over 5 minutes or an error
ends the run and leaves the row of the day before. There is never a scan of a whole table in one statement.

An instance with no count yet answers the list as far as its first 10,000 entries, with the fewest that are
certain as the total.

## Surface

- 96 routes under `/v4`, plus a `404` with the reason on the four Jikan had and this API does not serve.
- `/v4` takes Jikan's names, limits and defaults, which differ from `/v1`'s: 25 a page at most, ascending
  order when `sort` is absent, and `continuing` off on the seasons.
- ETag, conditional requests, the database check, the rate limit (one budget for `/v1` and `/v4`) and the
  request metric cover both.
- `docs/routes.md`, the README, the site's `/docs`, the changelog and the agent guide stop saying that `/v4`
  does not exist.

### What each route cannot fill

Everything not listed is filled. "Built" is an address or a label put together from data that is on the page.

| Route | Field | What `/v4` answers |
|---|---|---|
| every title | `approved` | `true`: only approved entries are public |
| every title | `explicit_genres` | `[]`, as Jikan answered; Ecchi and Hentai are in `genres` |
| every anime | `trailer.images` | built from the YouTube id; `null` without one |
| every relation | `entry[].url` | built from the id and the title |
| `/anime`, `/manga`, `/top/*`, `/seasons/*`, `/schedules` | what the list does not print, for a title that is not stored | `null` or `[]`; `airing` and `publishing` follow from the dates the list prints, because typed clients read them as booleans |
| `/anime/{id}/episodes` | `title_romanji`, `forum_url` | `null` |
| `/anime/{id}/episodes/{episode}` | `url` | built |
| `/anime/{id}/news`, `/manga/{id}/news` | `forum_url`, `comments` | `null`; `author_url` is built |
| `/anime/{id}/forum`, `/manga/{id}/forum` | `last_comment.url`, `last_comment.date` | `null`; `author_url` is built |
| `/anime/{id}/videos` | `music_videos[].meta` | both fields `null` |
| `/characters`, `/people`, `/top/people` | what the list does not print, for an entry that is not stored | `null` or `[]` |
| `/people/{id}`, `/top/people` | `birthday` without a year | `null` |
| `/clubs`, `/clubs/{id}` | `access`; `images` on the detail; `category` and `created` on the list | `null` |
| `/producers` | `established`, `favorites`, `about`, `images` for a company that is not stored | `null` |
| `/watch/episodes*` | `region_locked`, `episodes[].premium` | `false` |
| `/recommendations/*`, `/users/{username}/recommendations` | `date` | `null` |
| `/users/{username}*` | `mal_id`, `external` | `null` and `[]` |

### Not served

| Route | Why |
|---|---|
| `/top/reviews` | MyAnimeList has no ranking of reviews to read |
| `/users/userbyid/{id}` | MyAnimeList has no public page by user id |
| `/users/{username}/external` | the profile page is blocked for this server, and no copy of these links is stored |
| `/users/{username}/history` | the same, for the history page |

## Scope

**In:** the 96 routes in two batches by use, a contract test against Jikan's OpenAPI file, a comparison with
archived answers, a run of four client libraries against the preview, and the documentation.

**Out:** a new table, or a new write other than the daily count; a change to any `/v1` answer; the internal endpoints of MyAnimeList;
orders MyAnimeList does not offer (`title`, `scored_by`, and `favorites` in a search with a query), which are
a `400`.

## Settled

1. **Order of the seasons.** By members, as Jikan's.
2. **Reach of a filter MyAnimeList does not have.** A search is read for 250 places and a ranking for 750.
   Past that `/v4` answers `400` with the reason, instead of a short list that looks complete.

## Done

- Every `/v4` answer passes Jikan's OpenAPI file with every declared field present, no extra field, and
  `nullable` respected. That file marks nothing as required, so the test does. Where a real answer
  disagrees with the file, the real answer wins, in a short list with the reason of each.
- Over a sample of archived answers: the same fields and types, and equal values where they are stable
  (title, type, dates, duration, genres), with each difference explained.
- Five pages of 25 and of 20 of a search and of a ranking give the entries of `/v1`, in its order, with none
  repeated or skipped. A season has its own order.
- `@tutkli/jikan-ts`, `jikan4.js`, `jikanpy-v4` and JikanDotNet work with only the address changed, or the
  exact place where one does not is written down.
- A test proves that no `/v1` answer changed.
