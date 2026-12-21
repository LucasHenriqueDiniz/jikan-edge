---
status: done
---

# Profile without the profile page — Slice 01b: newest copy wins, and API failures are loud

| | |
|---|---|
| **Delivers** | a stale profile gives way to lists that are newer; a list is no longer refused against the profile counter frozen on 2026-12-07; an official-API failure logs `official_api_unavailable` at error level and, with nothing cached, answers the API's own error code |
| **Needs** | slice 01 |
| **Tests** | `tests/services/user-statistics-from-lists.test.ts` (newer stale lists win, an older one loses); `tests/services/user-list-official.test.ts` (counter older than two days ignored, `503`/`504` and the error log when the API fails and the list pages are challenged) |
| **Done when** | `pnpm lint && pnpm typecheck && pnpm test` green |
| **If stuck** | drop the age rule and keep slice 01's `refreshFailed` condition |

**Why.** The owner, on reviewing slice 01 (2026-12-20): a stored copy that is too old should give way
to a newer one, and a stopped API should show up as an error and in the logs.

**What surfaced it.** Slice 01's own test: a stored profile counter of 399 made the API list of 4
entries be refused as short. In production that is every user who removed entries since 2026-12-07.

## Result (2026-12-20)

- [x] `statistics` uses the lists over any stale profile when they refreshed or are newer
- [x] `declaredTotalShortfall` ignores a counter whose profile is older than two days
- [x] `official_api_unavailable` error log; the API's error code when the list pages fail too
- [x] Tests green; the one failure left is `tests/parsers/html.test.ts`, which fails on `main` too under Node 24.22 (CI pins 24.19)
