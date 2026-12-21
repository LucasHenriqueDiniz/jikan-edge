---
status: done
---

# Profile without the profile page — Slice 03: say it was a challenge

| | |
|---|---|
| **Delivers** | a route whose page MyAnimeList answered with a bot challenge, and that has no cached copy, says so in `error.message` |
| **Needs** | nothing |
| **Tests** | `tests/services/cacheable.test.ts` (`sourceError`: the challenge message, the generic one otherwise); `tests/services/user-statistics-from-lists.test.ts` (the statistics error carries it) |
| **Done when** | `pnpm lint && pnpm typecheck && pnpm test` green |
| **If stuck** | — |

**Why.** The profile, `favorites`, `userupdates`, `full`, `about`, `friends`, `clubs`, `reviews` and
`recommendations` have no other source (slice 02, and the official API serves only `@me`). With no
cached copy they answer `502 UPSTREAM_SUSPICIOUS`, "Unable to refresh this resource.", which reads
like a page this API misread.

**Decision.** Same code and status, so no caller that checks them breaks; `sourceError` gives the
message "MyAnimeList answered this server with a bot challenge instead of the page, and no copy of it
is cached." whenever the source classified the page as `challenge_or_login`. A new code was weighed
and refused: callers already handle `UPSTREAM_SUSPICIOUS`, and a code that changes breaks them.

## Result (2026-12-20)

- [x] `CHALLENGED` in `src/services/cacheable.ts`, used by `sourceError`
- [x] Tests green
