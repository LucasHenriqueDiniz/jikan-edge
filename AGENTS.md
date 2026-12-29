# Project guide for agents

## What this is

`jikan-edge` is a public anime and manga REST API, live at `jikan.lucashdo.com`: a Cloudflare Worker (Hono, D1) that parses public MyAnimeList HTML. It was started for WeebProfile and other people's apps call it too, so a response shape that changes breaks callers nobody here can see. It runs on the Workers Paid plan; self-hosters may be on Free, where the heaviest routes exceed the 10 ms CPU ceiling on a cache miss.

Scope: every Jikan route is authorized, by the full-parity decision of 2026-07-26 (`docs/planning/jikan-v4-route-validation.md`, section "Full-parity decision"), with one quality bar per route: a probe of the real page, a fixture, a parser, tests and a contract. The Jikan routes not served, and why, are in `docs/agent-guide/unimplemented-routes-and-validation.md`.

Preserve the separation between source client, pure parser, domain, D1, services and HTTP.

## Commands

`pnpm test` (vitest) · `pnpm typecheck` · `pnpm lint` (biome; `pnpm lint:fix`) · `pnpm test:integration` (real workerd, its own CI job) · `pnpm benchmark` · `pnpm dev` (`wrangler dev --remote`, binds the preview D1) · `pnpm dev:local` · `pnpm build` · `pnpm run db:migrate:remote` + `pnpm run db:migrate:preview` (every migration goes to both) · `pnpm vitest run tests/changelog -u` after editing `CHANGELOG.md`.

A code change is ready when lint, typecheck and `pnpm test` pass: CI and the pre-push hook run those three. Add `pnpm test:integration` when it touches D1, a repository or cache priming; CI runs it too.

To see how MAL answers Cloudflare's network, run the Worker with the `jikan-edge-remote` config in `.claude/launch.json` (`wrangler dev --remote`); `--local` goes out through the machine's network and reproduces none of it.

## Layout

`src/source/` MAL client, URLs, page markers · `src/parsers/` pure HTML parsers (`html.ts` = shared helpers) · `src/domain/` · `src/ports/driven/` interfaces the services depend on · `src/repositories/` + `src/adapters/` D1 · `src/services/` (`cacheable.ts` = `withCache`) · `src/http/` routes, query contract, errors; `src/http/v4/` Jikan's format · `src/scheduled.ts` crons (retention, producer census) · `migrations/` · `tests/` (`fixtures/*-real.html` are real MAL bytes) · `site/` the site, pages sharing `site.css` and `site.js` (`changelog.html`, `openapi.json` generated) · `docs/routes.md` per-route contract and its evidence · `docs/architecture/ARCHITECTURE.md` structure of record, with the accepted divergences and known gaps · `docs/README.md` index of the rest.

## Working rules

- The house rules (architecture, naming, git, testing) are skills of the `hexagram` Claude Code plugin (`imgabrieldev/hexagram`), installed per machine. Where they differ, this repo's own instructions win.
- In `/v1`, treat Jikan as a functional reference, not as a full-compatibility requirement. In `/v4` its format is the requirement.
- **The API serves what exists on MyAnimeList. Data we would compute or invent stays out**: no order, position, prediction or summary of our own (`docs/architecture/ARCHITECTURE.md`, D7). Where our database and the site disagree, the site is right.
- **A branch that changes the shape of a stored row ships the reading of both shapes to `main` first, in a change of its own.** While a deploy spreads, and after a rollback, the old version reads what the new one wrote. The preview of a branch has the test database, almost empty (`src/config/preview.ts`).
- **Every push to `main` deploys to production in about a minute.** A migration the new code needs goes to both databases before the push, and `wrangler deploy` is not run by hand before one: it publishes the file tree, not the commit.
- **`/v4/*` answers in Jikan's own format** (`src/http/v4/`), for apps written for Jikan that change only the address. It is a translation over the services and cache keys of `/v1`: it makes no request to itself, stores nothing `/v1` would not store (but for the daily count of the catalogue) and never changes a `/v1` answer. `/v1` stays the main API, and what is new goes there. What `/v4` cannot honour is a `400` in Jikan's shape saying why, never a list without the filter asked for; a field MyAnimeList or this API does not have is `null` or `[]`, never missing. `tests/v4/` holds it to Jikan's official schema, and the rows it stores to the shape `main` reads. This project is not affiliated with Jikan. Contract: `docs/routes.md`, "Jikan's format at `/v4`".
- Use controlled refresh, D1 and stale fallback; never replace valid data with a suspicious document.
- Only use `https://myanimelist.net`, and MyAnimeList's official API (`https://api.myanimelist.net/v2`) for the user lists when the Worker has the `MAL_CLIENT_ID` secret; URLs are centralized in `src/source/mal-urls.ts`.
- Do not use a headless browser, internal endpoints, mass scraping or client-supplied URLs.
- Do not widen the scope to every Jikan route without a recorded decision. The full-parity decision already covers the implemented groups: anime, manga, characters, producers, clubs, people, seasons, watch, recommendations, reviews, magazines, schedules and anime/manga search.
- A commit that changes anything an API consumer can see (response contract, error code, visible bug fix, cache behavior) carries its `CHANGELOG.md` entry in the same commit. Only the published version id comes later, because it exists only after the deploy: write "to be confirmed", never a guessed id.
- For platform limits, pricing and APIs, research current official documentation before asserting anything.
- **No batch shell editing of a file containing a non-ASCII character** (`Set-Content`, `perl -pi`, in-place `sed`/`awk`): it corrupts the text and neither tests nor typecheck notice. Use the editing tool, or Node reading and writing `'utf8'`.
- Keep each file's line endings; Git converts nothing here. `src/` and `tests/` are LF; this file, `docs/agent-guide/`, `docs/routes.md` and the hand-written pages of `site/` are CRLF. A `git diff --stat` larger than the change means they flipped.

## Detail, read on demand

Measured facts and the reasons behind past decisions. Read the matching file before working in its area.

- [docs/agent-guide/deploy-and-changelog.md](/docs/agent-guide/deploy-and-changelog.md) — committing a consumer-visible change, editing `CHANGELOG.md`, pushing to `main`, deploying, `wrangler.jsonc`, preview D1, migrations
- [docs/agent-guide/routes-and-scope.md](/docs/agent-guide/routes-and-scope.md) — adding, changing or reopening a route (search, clubs, random, episodes, genres…), rate limit, landing page, self-hosting
- [docs/agent-guide/users-and-lists.md](/docs/agent-guide/users-and-lists.md) — `/v1/users/*`: profile statistics, `animelist`/`mangalist` (and the official API behind them), `PARSER_VERSION`/`LIST_PARSER_VERSION`
- [docs/agent-guide/parsers-and-fixtures.md](/docs/agent-guide/parsers-and-fixtures.md) — writing or fixing a parser, `src/parsers/html.ts`, images, fixtures, search params, `site/openapi.json`
- [docs/agent-guide/editing-encoding-line-endings.md](/docs/agent-guide/editing-encoding-line-endings.md) — any batch or shell edit, or a diffstat that looks too big
- [docs/agent-guide/query-params.md](/docs/agent-guide/query-params.md) — a query param, a filter, pagination or a page size; `src/http/query-contract.ts`
- [docs/agent-guide/cache.md](/docs/agent-guide/cache.md) — `withCache`, stale fallback, leases, cache keys, parser versions, `sourceVersion`, the retention cron
- [docs/agent-guide/production-errors-and-d1.md](/docs/agent-guide/production-errors-and-d1.md) — production errors (500/502/503/504), analytics or logs, querying the production D1, `d1-retry.ts`, page markers
- [docs/agent-guide/review-2026-08-10.md](/docs/agent-guide/review-2026-08-10.md) — theme songs, staff, `/health`, `ServiceError`, `MalClient` retry, detail/full cache priming
- [docs/agent-guide/unimplemented-routes-and-validation.md](/docs/agent-guide/unimplemented-routes-and-validation.md) — implementing a missing Jikan route or widening the product
- [docs/agent-guide/repo-tooling.md](/docs/agent-guide/repo-tooling.md) — the git hooks, setting up a clone, where the house-style rules live
