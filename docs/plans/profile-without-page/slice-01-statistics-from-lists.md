---
status: done
---

# Profile without the profile page — Slice 01: statistics from the lists

| | |
|---|---|
| **Delivers** | `/v1/users/:username/statistics` answers `200` for a user nobody cached, and fresh counts for one cached before 2026-12-07, by counting the anime and manga lists the official API returns when the profile page cannot refresh |
| **Needs** | the official-API lists (`MAL_CLIENT_ID`, shipped 2026-12-13) — nothing else |
| **Tests** | `tests/services/user-statistics-from-lists.test.ts` and `tests/domain/statistics-from-lists.test.ts`: counts per status, mean over scored entries only, progress summed; derived when the profile throws or is served stale after a failed refresh; the profile's own numbers when it refreshes; the profile's error when a list cannot be read; `404` when the API does not know the user; nothing derived without a client id |
| **Done when** | `pnpm lint && pnpm typecheck && pnpm test` green; after deploy, `curl -si https://jikan.lucashdo.com/v1/users/ZeroCrystal/statistics` answers `200` with `X-Statistics-Source: lists` (it answered `502 UPSTREAM_SUSPICIOUS` on 2026-12-20) |
| **If stuck** | serve the derived statistics only for a user with no cached profile, and leave the stale ones alone |

**Why (2026-12-20).** MyAnimeList answers the profile page fetched from Cloudflare with AWS WAF's
challenge since 2026-12-07 (`docs/routes.md`). MAL Support answered on 2026-12-15 that it gives no
individual permission and points at the official API, whose user endpoint serves only `@me`. The
owner's decision: keep the user routes answering from what the official API does give, and never get
around the challenge (no proxy through another network, no browser).

**What the lists give and what they do not.** Counted from `UserMediaListEntry`:

| field | from the lists |
|---|---|
| status counts, `totalEntries` | yes |
| `meanScore` | the mean of the scored entries, two decimals, as MAL shows it |
| `episodesWatched` / `chaptersRead` | the sum of `progress`; MAL's own counter also adds rewatches, so it can be higher |
| `rewatched`, `reread`, `daysWatched`, `daysRead`, `volumesRead` | `null`: the stored entries do not carry them |

**Decisions.**

1. Derived only with a client id. Without one the lists come from the list pages, which are challenged
   the same way, so trying would cost two fetches to fail.
2. The profile wins when it refreshes. Derived when the profile throws (no copy) or comes back stale
   with `refreshFailed` — a copy frozen since 2026-12-07 is worse than current counts — and only when
   neither list is itself a failed refresh.
3. The derived statistics are not written to the profile's statistics row: that row is the counter the
   list refresh checks itself against (`declaredTotalShortfall`), and a counter made from the list
   would check the list against itself.
4. `X-Statistics-Source: lists` on a derived answer, so a caller can tell why `daysWatched` is `null`.
   The body keeps its shape.

## Result (2026-12-20)

- [x] `statisticsFromLists` and the fallback in `UserService.statistics`, `X-Statistics-Source: lists`
- [x] Tests listed above, green; lint and typecheck green
- [x] After the merge deploys: `curl -si https://jikan.lucashdo.com/v1/users/ZeroCrystal/statistics` → `200`, `X-Statistics-Source: lists` (2026-12-21, version `04d43060`; Xinil's counted totals, 399 anime and 76 manga, match the profile's)
- [x] Fill in the published version id in `CHANGELOG.md`

**Found on the way.** The list refresh checks the API list against the profile counter stored before
2026-12-07. A user who removed entries since then is refused as short, falls back to the challenged
list pages, and keeps both the stale list and the stale statistics. Candidate for its own slice.

## Next slices

Both settled on 2026-12-20: 02 measured and not built, 03 done. See their files.


- **02 — profile basics from the user search.** `users.php?q=` still answers a Worker; it carries the
  avatar and the join date. `/v1/users/:username` could answer those instead of `502`.
- **03 — a clear error for what has no source.** Favorites, about, friends, clubs, reviews,
  recommendations and updates: a code that says MyAnimeList blocks the page, instead of
  `UPSTREAM_SUSPICIOUS`.
