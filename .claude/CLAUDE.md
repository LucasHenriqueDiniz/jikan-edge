# Project guide for agents

## State and goal

`jikan-edge` holds the initial vertical slice of **JikanV2** for WeebProfile: Cloudflare Workers, Hono, D1 and parsing of public MyAnimeList HTML. The goal is to validate viability on the Free plan without trying to reproduce Jikan's 100 routes.

The milestone's production code is authorized for user profile, statistics and lists, and — by a decision recorded in `docs/planning/jikan-v4-route-validation.md` ("Expansion decision (2026-07-26)") — for the P0 anime catalog: detail, genres, top and current season. Preserve the separation between source client, pure parser, domain, D1, services and HTTP.

**Full-parity decision (2026-07-26):** the user explicitly decided to widen the scope to every Jikan route (recorded in `docs/planning/jikan-v4-route-validation.md`, section "Full-parity decision"). This supersedes the earlier scope limit — new route groups (manga, characters, people, clubs, producers, seasons, watch, recommendations, reviews, magazines, schedules, search) are now authorized for incremental implementation, following the same per-route quality bar (real page probe, fixture, parser, tests, contract) already used for the anime catalog. Work in progress, in batches.

## Commands

`pnpm test` (vitest) · `pnpm typecheck` · `pnpm lint` (biome) · `pnpm test:integration` · `pnpm benchmark` · `pnpm dev` (`wrangler dev --remote`, binds the preview D1) · `pnpm dev:local` · `pnpm build` · `pnpm run db:migrate:remote` + `pnpm run db:migrate:preview` (every migration goes to both) · `pnpm vitest run tests/changelog -u` after editing `CHANGELOG.md`.

To see how MAL answers Cloudflare's network, run the Worker with the `jikan-edge-remote` config in `.claude/launch.json` (`wrangler dev --remote`); `--local` goes out through the machine's network and reproduces none of it.

## Layout

`src/source/` MAL client, URLs, page markers · `src/parsers/` pure HTML parsers (`html.ts` = shared helpers) · `src/domain/` · `src/repositories/` + `src/adapters/` D1 · `src/services/` (`cacheable.ts` = `withCache`) · `src/http/` routes, query contract, errors · `src/scheduled.ts` retention cron · `migrations/` · `tests/` (`fixtures/` are real MAL bytes) · `site/` landing page (`changelog.html`, `openapi.json` generated) · `docs/routes.md` per-route contract.

## Reading order

1. `README.md`
2. `docs/architecture.md`
3. `docs/planning/jikan-v4-route-validation.md`
4. `docs/results/initial-viability.md`
5. The applicable research in `docs/research/`

## Working rules

- Treat Jikan as a functional reference, not as a full-compatibility requirement.
- **`/v4/*` answers `404 NOT_FOUND` naming the `/v1` path and the migration guide (2026-11-17) — do not alias it to `/v1`.** Measured 2026-11-10 to 16 in zone analytics (`requestSource: eyeball`): ~17.1k requests a day, 99.9% one client (NL, empty user agent) polling a fixed list of 1,162 anime ids, plus ~8 one-off attempts a day from other clients; `/v1` had ~192k. The paths match Jikan's and the shapes do not, so an alias hands a Jikan client `undefined` with no error. A real `/v4` adapter is the decision in `docs/research/2026-07-19-jikan-compatibility-market-scope.md`: a few routes, only after demand is measured (distinct clients a day on `/v4`). The message lives in `src/http/not-found.ts`; every unmatched path goes through `errorResponse`, so it says `X-Cache-Status: error` and `no-store`.
- Use controlled refresh, D1 and stale fallback; never replace valid data with a suspicious document.
- Only use `https://myanimelist.net`; URLs are centralized in `src/source/mal-urls.ts`.
- Do not use a headless browser, internal endpoints, mass scraping or client-supplied URLs.
- Do not widen the scope to every Jikan route without a recorded decision. The full-parity decision (line above) already covers the implemented groups: anime, manga, characters, producers, clubs, people, seasons, watch, recommendations, reviews, magazines, schedules and anime/manga search.
- **When committing any change that affects API consumers** (response contract, a new error code, a visible bug fix, observable cache behavior), **add the corresponding entry to `CHANGELOG.md` in the same commit** — not later, not "when I remember". The entry's content (what, why, before/after) can be written at commit time; only the "Published versions" line depends on a confirmed deploy, because the id only exists after the build. Leave the entry with its date and content ready and an explicit note like "Published version: to be confirmed" rather than inventing an id or skipping the entry — later you just come back and fill in the real id (`npx wrangler deployments list` or the dashboard's Deployments tab).
- For platform limits, pricing and APIs, research current official documentation before asserting anything.
- **No batch shell editing of a file containing a non-ASCII character.** The rule holds for *any* tool that rewrites the whole file, not just PowerShell: `Get-Content`/`Set-Content` without `-Encoding` read UTF-8 as ANSI and `宏一` becomes `å®ä¸€`; `perl -pi` without `use open qw(:std :utf8)` does the same damage in the other direction, and in-place `sed`/`awk` depend on the locale. Use the editing tool, or Node with `readFileSync(f, 'utf8')` + `writeFileSync(f, s, 'utf8')`.
- **Line endings are in the same family as encoding, and just as invisible: check the diffstat before committing.** `.gitattributes` has `* -text` precisely so Git converts nothing in either direction — but that protects against *Git's conversion*, not against the editing tool writing the file with the wrong line ending. When that happens, Git sees **every** line rewritten.

## Detail, read on demand

Moved verbatim from here (2026-12-08). Read the matching file before working in its area.

- [docs/agent-guide/deploy-and-changelog.md](../docs/agent-guide/deploy-and-changelog.md) — read when committing a consumer-visible change, editing `CHANGELOG.md`, pushing to `main`, deploying, or touching `wrangler.jsonc`, preview D1 or migrations
- [docs/agent-guide/routes-and-scope.md](../docs/agent-guide/routes-and-scope.md) — read when adding, changing or reopening a route (search, clubs, random, episodes, genres…), rate limit, landing page, self-hosting
- [docs/agent-guide/users-and-lists.md](../docs/agent-guide/users-and-lists.md) — read when touching `/v1/users/*`: profile statistics, `animelist`/`mangalist`, `PARSER_VERSION`/`LIST_PARSER_VERSION`
- [docs/agent-guide/parsers-and-fixtures.md](../docs/agent-guide/parsers-and-fixtures.md) — read when writing or fixing a parser, `src/parsers/html.ts`, images, fixtures, search params, `site/openapi.json`
- [docs/agent-guide/editing-encoding-line-endings.md](../docs/agent-guide/editing-encoding-line-endings.md) — read before any batch/shell edit, any edit of a non-ASCII or CRLF file (`docs/routes.md`, `site/*`, this file), or when the diffstat looks too big
- [docs/agent-guide/query-params.md](../docs/agent-guide/query-params.md) — read when adding a query param, a filter, pagination or a page size; editing `src/http/query-contract.ts`
- [docs/agent-guide/cache.md](../docs/agent-guide/cache.md) — read when touching `withCache`, stale fallback, leases, cache keys, parser versions, `sourceVersion`, or the retention cron
- [docs/agent-guide/production-errors-and-d1.md](../docs/agent-guide/production-errors-and-d1.md) — read when investigating production errors (500/502/503/504), reading analytics or logs, querying the production D1, `d1-retry.ts`, page markers
- [docs/agent-guide/review-2026-08-10.md](../docs/agent-guide/review-2026-08-10.md) — read when touching theme songs, staff, `/health`, `ServiceError`, `MalClient` retry, or detail/full cache priming
- [docs/agent-guide/unimplemented-routes-and-validation.md](../docs/agent-guide/unimplemented-routes-and-validation.md) — read before implementing a missing Jikan route or widening the product
- [docs/agent-guide/repo-tooling.md](../docs/agent-guide/repo-tooling.md) — read when the commit hook misbehaves, setting up a clone, or hunting a house-style rule file
