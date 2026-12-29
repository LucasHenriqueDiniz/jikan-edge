---
tags:
  - architecture
  - status/active
---

# Architecture — jikan-edge

> **This file records what already holds in the code, so nobody re-decides it per feature.**
>
> It is not a rules file and it is not aspirational. The house style lives in the `hexagram`
> plugin and in <https://imgabriel.dev/architecture/>. What goes here is this project: the shape
> that is actually built, when each piece was decided, where it diverges from the house style and
> why, and what is still wrong.

Two neighbouring files, and what each is for:

- [`../architecture.md`](../architecture.md) — the prose walkthrough of the request flow. Still current.
- [`initial-decisions.md`](initial-decisions.md) and [`source-strategy.md`](source-strategy.md) —
  the discovery-phase proposals, kept as the record of what was considered. Partly superseded; the
  marks are in those files.

## How to keep this file

Four habits, and they are the whole point of the format:

- **Record, do not prescribe.** Present tense, about the code as it stands.
- **Date every decision.** `Decided YYYY-MM-DD.` A reader needs to know whether a line predates the
  thing they are looking at.
- **Declare divergence from the house style, with the reason.** A divergence stated is a decision. A
  divergence unstated is a bug somebody will helpfully fix.
- **End with your own gaps.** A file that lists its own violations gets trusted. One that does not gets
  read once.

---

## The shape

*What the tree looks like and what each directory is for. Only what exists.*

![[component-view]]

The diagram above is **generated** by [`tools/architecture_diagram.py`](../../tools/architecture_diagram.py)
from the actual `from '...'` statements between the directories below, so it cannot drift from the
code without the counts changing. A **dashed** arrow is `import type` only — erased at build time,
which is why `services -> ports` (24 type imports, and no value import at all) is the hexagon
working rather than a dependency. A **red** arrow is a rule being broken, and the generator exits
non-zero while one exists.

**Today there is none: `python3 tools/architecture_diagram.py` exits 0 over 10 folders and 17
relationships.** It did not when the generator was written — it found two, and both were closed on
2026-09-05 rather than documented. `ports -> source` went when `SourceResult`, `SourceMetadata` and
`FetchBudget` moved into `catalog-source.port.ts`. `services -> repositories` was a single
`import type { UserRepository }` in `user.service.ts`, used to derive a return shape as
`Awaited<ReturnType<UserRepository['listEntries']>>['entries']` — the application naming its adapter
to describe something the port already declares. It is `UserMediaListEntry[]` now.

That second one is the generator earning its place: nothing else had reported it. `pnpm lint` cannot
see a layering rule, `tsc` was perfectly happy, and the type import survived the whole
dependency-injection rollout because the constructor it belonged to had already stopped naming the
adapter.

Regenerate with `python3 tools/architecture_diagram.py`, and look at it with
`python3 tools/render_architecture.py`. **Do not nudge the boxes in Obsidian** — the next run
overwrites them silently, which is the trade the `diagrams` skill asks you to make consciously.

```
src/
  domain/          entities and value objects for every resource, plus each resource's
                   PARSER_VERSION constant. Types and small pure helpers only.
  parsers/         pure HTML -> domain. Given a string, returns a domain value or throws
                   ParserError. Never fetches, never touches the database.
  ports/driven/    the conversations a service is allowed to have: CatalogSource,
                   CatalogStore and UserListSource. Interfaces and their contract types,
                   no implementations.
  adapters/        d1-catalog-store.ts, which composes the repositories into the store
                   port. The only place a D1 binding becomes a port.
  source/          the driven side of MyAnimeList: MalClient, MalApiClient (the official
                   API, user lists only), URL builders, response
                   validation, fetch policy, the SourceResult union.
  repositories/    the driven side of D1. One file per resource, plus cache.repository
                   and refresh-lock.repository for the shared cache tables.
  services/        the use cases. One per resource, coordinating source + parser +
                   repository. cacheable.ts holds withCache, ServiceError,
                   ServiceResponse<T> and sourceError(). profile-pages.ts holds what
                   is remembered of MyAnimeList's challenge on profile pages.
  http/            the driving side: error mapping, cache headers, query contract and
                   guards, response envelope, setup diagnostics.
    app-context.ts the App/AppContext types plus background() and cacheHeader(),
                   which every route module needs. Separate from app.ts so the
                   modules can import them without importing the app itself.
    v4/            Jikan's format over the same services: its own parameters, errors and
                   shapes. Depends on services/, and nothing in /v1 depends on it.
    routes/        one module per resource, each exporting registerXRoutes(app, deps)
                   and receiving its service factories rather than building them.
  config/env.ts    reads the Worker bindings into a RuntimeConfig with fallbacks.
  observability/   structured metric lines.
  app.ts           the composition root: middleware, /health, the twelve service
                   factories, and the calls that mount http/routes/*.
  index.ts         the Worker entry point. Two lines.
```

The request flow is the same one [`../architecture.md`](../architecture.md) describes:
public MAL HTML → `MalClient` → response validation → pure parser → normalized domain → D1 / cache →
Hono → client.

## Ports

*One line per port: the conversation it names, its adapters, and why it exists.*

Three, one per driven conversation, decided in
[the ports ADR](adr-ports-for-driven-dependencies.md) and named for the conversation rather than the
technology behind it. The third came on 2026-12-13, when MyAnimeList's official API became a second
way to read a user's list:

| conversation | port | adapters |
|---|---|---|
| the catalog source | `CatalogSource` (`src/ports/driven/catalog-source.port.ts`) — one method, returning `SourceResult<string>` | `MalClient` (`src/source/mal-client.ts`), the real MAL fetch. Tests declare their own stand-ins against the interface. |
| the store | `CatalogStore` (`src/ports/driven/catalog-store.port.ts`) — cache bookkeeping, refresh leases, and the payload tables, grouped as members of one interface | `D1CatalogStore` (`src/adapters/d1-catalog-store.ts`), composing the repositories. Tests use it over a real D1 via `@cloudflare/vitest-pool-workers`, or an in-memory fake. |
| the user lists | `UserListSource` (`src/ports/driven/user-list-source.port.ts`) — one method, returning `SourceResult<UserListPages>`, a whole list's raw items | `MalApiClient` (`src/source/mal-api-client.ts`), MyAnimeList's official API v2. Optional: `src/app.ts` builds it only when the Worker has the `MAL_CLIENT_ID` secret, and `UserService` reads the list pages through `CatalogSource` without it or when it fails. |

**No D1 type appears in any port** — not `D1Database`, not `D1Result`. That is the property that
makes them ports rather than the driver with an interface in front of it, and it is checked by
`tests/services/anime-service-ports.test.ts`, which builds `AnimeService` from fakes alone and
cannot compile if a signature starts carrying one.

`SourceResult` was already behaving like a port contract before the ports existed: a domain-shaped
discriminated union (`success | not_found | private | rate_limited | timeout | suspicious |
upstream_error`), so no upstream `Response` reaches a service. `sourceError()` is the single place
that maps it to an HTTP status.

**The rollout is complete**, as of 2026-09-04 and
[slice 3](../plans/dependency-injection/slice-03-roll-out-remaining-services.md). All twelve services
receive a built store and take `(store, source, config, waitUntil?)`; none constructs an adapter, and
`src/services/` does not name `D1Database` anywhere — comments included, which is what the gate
actually checks. Every route module receives factories; none builds a service.

Six of the resources store one payload per MyAnimeList id and nothing else, so the port carries them
as `DetailStore<T>` rather than six hand-written members that differ only in a type argument.
`favorites` and `updates` are the username-keyed equivalent, `KeyedStore<T>`. `users` stayed
bespoke — it reads and writes two payloads at once and its list is a collection, so forcing it into
the generic would have meant renaming methods to fit a shape it does not have.

## Decisions

*Context, decision, and what it rules out. Newest first. A superseded entry stays, marked.*

### D7 — the API serves what exists on MyAnimeList, and nothing we compute

**Context.** With nearly the whole catalog in D1, new features could be built out of our own rows: a watch
order for a franchise, a history of scores, the cast two titles share, a ranking sorted here.

**Decision.** The API answers with data that exists on MyAnimeList. An order and a position are the ones
its page shows, and where our database and the site disagree, the site is right. Choosing among its
entries (a filter, a `limit`), changing the unit of a value it publishes (a time in JST given in UTC too)
and counting what it lists itself are ways of serving that data, and stay. Decided 2026-12-24 by the
owner.

**Rules out.** The three examples above, and any prediction: the number of the next episode, or the week a
broadcast skips.

**In `/v4`, Jikan's own order is kept.** `/v4` promises Jikan's format to apps written for it (2026-12-29), so
a season comes by members and the week by members from the fewest, which are orders of Jikan and not of the
page. A search of up to 250 entries can also be sorted by `title`, `scored_by` or `favorites`, which
MyAnimeList does not offer. Nothing else is computed there, and none of it reaches `/v1`.

### D6 — Biome is the linter and the formatter, and it starts in check-only mode

**Context.** There was no linter and no formatter at all; `tsc --noEmit` has no opinion about style,
unused values or floating promises. Turning any of them on rewrites `src/app.ts` in whatever diff it
happens to land in.

**Decision.** Biome 2.5.12, pinned exactly, configured to what the code already does (2-space, single
quotes, semicolons, LF, `lineWidth` 120) and wired to `pnpm lint` / `pnpm lint:fix` only — not to CI.
`files.includes` is an allowlist, so the tool cannot reach `tests/fixtures/*.html`, `.kanban.json` or
the CRLF files in `site/`. `organizeImports` is off. Decided 2026-09-04; the numbers behind each value
are in [`slice-01`](../plans/code-hygiene/slice-01-add-linter-check-only.md).

*Completed 2026-09-04 by slice 2: the reformat landed (139 files, tool-generated only), the 25
findings it could not fix were cleared by hand, and CI now runs `pnpm run lint` as its first step —
which amends D5.*

**Rules out.** ESLint + Prettier (two tools, a plugin chain, and formatting only via the second) and
oxlint (does not format). Also rules out reviewing a formatting change and a behavioural one in the
same diff: config, reformat and hand fixes are three commits by construction.

### D5 — CI runs typecheck and the unit suite, and no build

*Amended 2026-09-04 by D6: `pnpm run lint` is now the job's first step. The "and no build" half stands.*

**Context.** Workers Builds compiles and publishes on every push to `main` and reports back as a check
on the commit. A `wrangler deploy --dry-run` step in CI repeats that compilation without publishing.

**Decision.** CI runs `pnpm run typecheck` and `pnpm test` only. Decided 2026-09-02.

**Rules out.** CI catching a bundler-only failure before the host does. The host's own check is the
signal for that.

### D4 — an unstorable row gets a typed answer, not a 500

**Context.** D1 refuses a row over its ceiling with `SQLITE_TOOBIG`. Measured against the real remote
D1 on 2026-08-27: 4,194,256 bytes stores and 4,194,257 raises, and the ceiling is per row, not per
value.

**Decision.** `isOversizeRow()` matches `SQLITE_TOOBIG` and nothing looser, and the resource answers
with a typed 507 `PAYLOAD_TOO_LARGE` instead of a bare 500. Decided 2026-08-27.

**Rules out.** A size check of our own, and any looser string match — widening it turns an ordinary bug
into a reported capacity limit and sends whoever debugs it the wrong way.

### D3 — one shared cache orchestration, not one per entity

**Context.** Cache / stale / lease handling started as a private method belonging to `UserService`, and
every new resource wanted the same thing.

**Decision.** `withCache` in `src/services/cacheable.ts` owns it, and every service delegates. If stale
data exists and the source fails, the answer is still a 200 carrying `meta.stale=true` and
`meta.refreshFailed=true`.

**Rules out.** Per-resource freshness rules that drift apart. A resource that genuinely needs different
behaviour reads D1 directly and advertises no cache lifetime (the random picks do this).

### D2 — D1 is the only storage

**Context.** [`initial-decisions.md`](initial-decisions.md) proposed splitting payload from index, with
R2 as a candidate for the canonical document. The `SNAPSHOTS_BUCKET` binding existed for that and was
never referenced from `src/`.

**Decision.** The binding was removed — [`../architecture.md`](../architecture.md) records
2026-07-30 — and D1 holds both the normalized entities and `cache_entries`. Single-record resources get
a dedicated table with a `payload_json` column; list-shaped resources with no entity of their own use
the generic `catalog_lists` table keyed by `resource_key`.

**Rules out.** The payload/index split, and the benchmark that was going to decide it. **This supersedes
item 2 of `initial-decisions.md`.**

### D1 — the source is MyAnimeList's public HTML, not the official API

**Context.** Reproducing the public, cached data model that made Jikan useful, without depending on the
official API's coverage, credentials or contract.

**Decision.** Scrape public MAL HTML, under the limits in
[`source-strategy.md`](source-strategy.md): no login, no cookies, no private data, no CAPTCHA or
challenge circumvention, never on a consumer's synchronous path, always cached and rate-limited.
Decided during discovery; the two files carry no date of their own.

**Rules out.** The official MAL API for now, and any Jikan payload-parity promise — this API serves its
own `/v1`.

## Divergences from the house style

*Where this project does something the house style says not to, and the argument.*

| what | house style says | here | why |
|---|---|---|---|
| layer names | `domain / ports / application / adapters` + composition root | `domain / parsers / ports / adapters / source / repositories / services / http` | the names describe the four layers the spec asks for — `services` is the application layer, `source` + `repositories` are the driven side, `http` is the driving side — using the vocabulary the codebase and its whole test suite were written in. Renaming is a rename of everything, not a structural change. Undeclared, this reads as a missing hexagon. |
| driven grouping | group by resource, file per technology (`store/postgres.ts`) | `repositories/<resource>.repository.ts`, flat | there is exactly one technology (D1). A second one would need the directory-per-resource layout the `clean-code` skill describes. |
| some domain types live in `parsers/` | the domain owns its types | `Favorite`, `Favorites`, `UserUpdate`, `UserUpdates`, `SeasonArchiveEntry`, `ScheduleByDay`, `ClubRelations` are exported from parser files | not argued, just how they grew. A gap, below — not a divergence anyone should defend. Parse-result wrappers (`SeasonParseResult`, `ListParseResult`, the completeness-evidence types) do belong to the parser layer and stay. |
| Cloudflare resource names | `<owner>-<project>-<resource>-<env>` | `jikan-edge` (Worker) and `jikan-edge` (D1) | accepted as a permanent exception on 2026-09-03 — see [`adr-cloudflare-resource-names.md`](adr-cloudflare-resource-names.md). The Worker name **is** the `*.workers.dev` hostname `README.md` promises not to remove, and a differently-named D1 is a different database, so that rename is create-migrate-cutover against a live account. An audit will keep finding this gap; the ADR is the answer it should find. |
| the agent guide | one `CLAUDE.md` | two identical copies, `.claude/CLAUDE.md` and `AGENTS.md` | kept in step by `tests/config/agent-guide-sync.test.ts`. The test compares the two copies; it does not check that the paths they name exist, and a third copy at the repository root would sit outside the guard entirely. |

## Known gaps

*The violations that exist right now. Being honest here is what makes the rest of the file credible.*

- [x] ~~**`src/domain/pagination.ts` imports `ServiceError` from `../services/cacheable`.**~~ Closed
      2026-09-04 by
      [domain-boundary slice 1](../plans/domain-boundary/slice-01-service-error-to-domain.md), exactly
      as this entry proposed: `src/domain/errors.ts` holds the class, `cacheable.ts` re-exports it,
      and none of the nineteen call sites moved. **Every import in `src/domain/` now resolves inside
      `src/domain/`** — no arrow out of the domain at all, not merely none into `src/services/`.
- [x] ~~**Eleven of the twelve services still construct their own adapters.**~~ Closed 2026-09-04 by
      [dependency-injection slice 3](../plans/dependency-injection/slice-03-roll-out-remaining-services.md).
      All twelve take the ports; `RandomService` gained both a repository and a factory. `D1Database`
      now appears only where a binding belongs: `config/env.ts` (the binding declaration),
      `repositories/` and `adapters/` (the driver side), `app.ts` (the composition root) and
      `http/diagnostics.ts` (`/health` probing the binding directly). The port names it only in a
      comment saying it does not appear in any signature.
- [x] ~~**`SourceResult` and `FetchBudget` still live in `src/source/`.**~~ Closed 2026-09-05. Both
      moved into `catalog-source.port.ts`, which is where `CacheEntry` already lived for the same
      reason. The split that made it possible is the type against the policy: `FetchBudget` is a
      parameter of `getHtml` so it belongs to the port, while the budgets themselves —
      `CHARACTER_PAGE_BUDGET`, measured against One Piece at 9.88 MB — stay in `fetch-policy.ts`,
      which now imports the type from the port. `source-types.ts` is a re-export, so the adapter, the
      validator and three test files did not change.
- [x] ~~**Seven domain-shaped types are exported from `src/parsers/`.**~~ Closed 2026-09-04 by
      [domain-boundary slice 2](../plans/domain-boundary/slice-02-parser-types-to-domain.md). Eight
      names in five new domain files; the parsers re-export every one, so the services that read them
      from there — a legal direction — did not change. `src/repositories/` imports nothing from
      `src/parsers/` any more. The five genuinely parser-internal types (`ListLayout`,
      `ListParseResult`, `SeasonParseResult`, and the two completeness-evidence shapes) stayed, and
      that was re-measured rather than assumed: nothing outside `src/parsers/` names them.
- [x] ~~**`src/app.ts` is 558 lines.**~~ Closed 2026-09-04 by
      [code-hygiene slice 3](../plans/code-hygiene/slice-03-split-app-ts.md). 197 lines at that
      commit and 215 today — the ports slice that followed added the twelfth service factory — and the
      93 route registrations live in twelve modules under `src/http/routes/`, none over 426 lines. The
      number got worse before it got better: the slice-2 reformat took the file to 1,782 — the
      handlers had been written one per line, up to 747 characters each, so nothing about it was 558
      lines' worth of code.
- [x] ~~**The lint findings are measured but unfixed.**~~ Closed 2026-09-04 by slice 2. `pnpm lint`
      exits 0 on a clean tree and CI runs it.
- [ ] **`src/services/anime.service.ts` is 617 lines**, the only file under `src/` over the
      `clean-code` soft limit of 500. It went 347 → 617 in the 2026-09-04 reformat, which did not
      inflate it so much as reveal it: the same code, with the handlers no longer written as single
      very long lines. Well inside the 1500 hard limit, so it is a candidate and not a defect — the
      same status `app.ts` had before it was split. The seam, if one is wanted, is visible in its 27
      public methods: 20 are per-title reads keyed by a MyAnimeList id (`detail`, `full`,
      `characters`, `staff`, `episodes`, `videos`, …) and **7 are catalogue-wide lists that take no
      id at all** — `genres`, `topAnime`, `seasonNow`, `seasonUpcoming`, `seasonByYear`,
      `seasonArchive`, `schedule`. That is the same split the route modules already make, where
      `seasons.routes.ts` was carved out of `anime.routes.ts` for exactly this reason.
      ⚠️ **This gap was published as closed for a day.** Slice 3's outcome, this file and the epic
      postmortem all claimed nothing under `src/` was over the limit, because the check run after the
      split measured only the files that slice had created. A measurement scoped to what you changed
      cannot test a claim about what you did not — see the correction in
      [`linter-formatter-and-app-ts.md`](../postmortem/linter-formatter-and-app-ts.md).
- [ ] **Still no dead-code tool (`knip`), and the manual sweep showed why one is worth having.** A
      grep found 19 of 405 exports with no importer; a symbol-by-symbol audit reclassified almost all
      of them as *over-exported* rather than dead — used inside their own file, often in the signature
      of something still exported. 14 lost the keyword on 2026-09-05. Exactly one was genuinely dead
      (`VOICE_ACTOR_PARSER_VERSION`, since deleted), and separating the two took two agents and a
      per-symbol trace, which is the work a tool does in a second. Biome cannot help: its
      `noUnusedPrivateClassMembers` only sees inside a class, and an exported symbol nothing imports
      goes on looking used.
- [x] ~~**Two declarations of `VoiceActor`.**~~ Closed 2026-09-05. `voice-actor.ts` and
      `characters-staff.ts` each declared the same four fields in a different order — the same type to
      TypeScript, two things to keep in step for a reader. One declaration now, in the file named for
      the concept.
- [x] ~~**The vault is incomplete.**~~ Closed 2026-09-04. Every folder the `workflow` skill names now
      exists: `pitches/`, `plans/`, `postmortem/`, `product/`, `roadmap/`, `architecture/diagrams/`,
      each with the template README, plus `.obsidian/` and the `.mcp.json` that points a vault at
      `./docs`.
- [ ] **Two folders still hold what a standard one would**: `docs/planning/` (scope, risks,
      milestones) and `docs/results/` (probes, benchmarks, audits — the material a postmortem is made
      of). Renaming either breaks named links in `.claude/CLAUDE.md`, `AGENTS.md` and
      `../architecture.md` that **no test covers**, and `docs/README.md` names `planning/` in its own
      table. New records go to `postmortem/`; the two folders stay until a slice moves them with the
      links.
- [ ] **`docs/architecture.md` (9 lines) sits beside `docs/architecture/ARCHITECTURE.md` (208).** The
      first is a prose summary of the request flow, the second is the file of record. Two documents
      named for the same thing is how a reader ends up with the older one.
- [ ] **`docs/DEVLOG.md`, `docs/PROGRESS.md` and `docs/IDEAS.md` do not exist.** The `workflow`
      skill's implement step ends in one line in the first and a mark in the second; ideas that do
      not fit the current slice go to the third. Today that traffic has nowhere to land, so it ends
      up in `docs/agent-guide/`, where the detail `.claude/CLAUDE.md` used to carry moved on 2026-12-08.
