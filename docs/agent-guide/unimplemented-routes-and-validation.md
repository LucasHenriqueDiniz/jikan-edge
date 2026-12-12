# Unimplemented routes and validation state

## Unimplemented routes (consolidated list)

Each one was investigated against the real MAL pages; the detailed evidence is in `docs/routes.md`. **Do not reopen any of them without new evidence** — the reason for each block is on record:

| Jikan route | State | Reason |
| --- | --- | --- |
| `clubs?q=` (club search) | `400 UNKNOWN_PARAMETER`; the index is served without `q` | `clubs.php?q=` does not filter server-side; the real search is an internal JS endpoint, forbidden by the source policy |
| `top/reviews` | not served | MAL has no review ranking (no sort by helpfulness, dates at day granularity); it would be a disguised alias of `reviews/anime` |
| `users/:u/history` | not served | the history page is empty without login; `users/:u/userupdates` covers the public equivalent |
| `users/:u/external` | not served | the MAL profile exposes no structured external links |
| `users/userbyid/:id` | not served | depends on an internal Jikan mechanism, with no public MAL page behind it |
| per-episode forum | not served | no reliable dedicated public page per episode |

Known limitations in served routes: `anime/:id/streaming` can come back empty in production (geo-dependent); `random/*` draws only from the local D1 catalog.

## Validation state

Before widening the product, add sanitized fixtures, a corpus benchmark (p50/p95), stale/lease tests and a contract for the new route.

The real production corpus was measured in two rounds on 2026-07-26 via `wrangler tail` — see `docs/results/2026-07-26-catalog-corpus-benchmark.md`. The post-parity remeasurement (49 misses covering every family, Workers Paid plan) landed at **p50 7ms / p95 27ms / max 48ms** of cpuTime; the heavy tail is explained by document size (One Piece manga characters 48ms, a prolific person's full 41ms, magazines 27ms) and sits comfortably under the paid plan's 30s ceiling. An earlier attempt to optimize `MalClient` to read only a prefix of the body was reverted (the spikes appeared just as much in the original version; the cause is external to the code and irrelevant after the plan upgrade).
