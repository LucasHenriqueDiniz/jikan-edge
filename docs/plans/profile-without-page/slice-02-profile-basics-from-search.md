---
status: done
---

# Profile without the profile page — Slice 02: profile basics from the user search (not built)

| | |
|---|---|
| **Delivers** | nothing in code: the measurement that rules the idea out |
| **Needs** | slice 01 |
| **Tests** | none |
| **Done when** | the measurement below is recorded here and in `docs/routes.md` |
| **If stuck** | — |

**The idea.** `users.php?q=` answered a Worker `200` on 2026-12-13, and its results carry the avatar
and the join date, so `/v1/users/:username` could answer those instead of `502`.

**Measured on 2026-12-20, production.** `/v1/users?q=` for `xinil`, `abcde` and `naruto` answered
`200`; for `ZeroCrystal`, `nekomata1037` and `zerocrysta` it answered `502 UPSTREAM_SUSPICIOUS`. A
query matching one user exactly (or leaving only one result) makes MyAnimeList redirect to that
user's profile page (`parseUserSearch` already handles that shape), and the profile page is the one
that is challenged. So the search cannot give the profile of the very user asked for. Reaching it
by searching for part of the name instead would be guessing the query until the user shows up in a
list, for an avatar that is MyAnimeList's default picture for most accounts.

**Decision.** Not built. `/v1/users/:username` keeps the stale copy or answers the challenge error of
slice 03.
