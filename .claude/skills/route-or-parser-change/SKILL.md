---
name: route-or-parser-change
description: Adds or fixes a jikan-edge route, parser, query parameter or page marker - how to probe the real MyAnimeList page, and every file that has to change together. Use when a field comes out null or wrong, a route answers 502 or an unexpected empty list, or when adding a route, field, filter or pagination.
---

# Change a route or a parser

Nearly every bug here was a `200` with wrong data, caused by an assumption about MyAnimeList's page
that nobody had checked. Start from the bytes of the real page, not from the parser.

## Probe the page

- Fetch the public page and keep the excerpt that shows the case, byte for byte, as
  `tests/fixtures/<group>/<name>-real.html`. Check field by field what the excerpt contains: a fixture
  without the field lets a broken parser pass.
- Look at the shapes that are not the happy path: a title with nothing on that page (`38099` usually
  has nothing anywhere), a page past the last one, an id that does not exist, and a very long page (One
  Piece). MAL answers those with a 404, a 303, or a 200 with a notice, depending on the page.
- Before believing that a filter works, compare the result's ids with the unfiltered call. A 200 or a
  different count proves nothing.
- When the question is how MAL answers Cloudflare, use the `jikan-edge-remote` config in
  `.claude/launch.json`. The local Worker cannot show it.

## What changes together

| Change | Also touch |
| --- | --- |
| A value or shape a parser emits | its `*_PARSER_VERSION`, or the cache keeps serving the old value until the TTL. No bump when no emitted value changes: it refetches every cached row. |
| A shape change the stale fallback could still serve | a migration that patches or deletes those rows (`docs/agent-guide/cache.md`) |
| A new field on a user profile | a column and a migration: `users` has one column per field, the other tables store JSON |
| A new route | URL in `src/source/mal-urls.ts`, marker in `src/source/page-markers.ts`, parser, domain type, service through `withCache` with its own parser version, route module in `src/http/routes/`, `QUERY_CONTRACT` in `src/http/query-contract.ts`, `tests/openapi/route-schemas.ts`, `docs/routes.md`, `README.md`, the route grid in `site/index.html`, `site/llms.txt` |
| A query parameter | `QUERY_CONTRACT`, only once it is implemented. One that Jikan has and this API refuses goes in `UNSUPPORTED_PARAMS` (any route) or `UNSUPPORTED_ON_ROUTE` (the routes where Jikan has it) with the reason, and in the README's list. |
| A response schema or parameter | `site/openapi.json`, with `pnpm vitest run tests/openapi -u` |

A marker has to be on the empty shape of the page too; an empty list is the parser's decision, made on
MAL's own notice. A list route answers `200 []` for "nothing here", never 404 or 502.

Helpers for images, labels, long text and dates are in `src/parsers/html.ts`. Anchor a field to its own
marker instead of a fixed `slice(0, N)`: fixed windows have cut real fields off long
pages several times.

## Done

The parser test fails on the old code and passes on the new one, against real bytes; the route answers
correctly through the running Worker for the case that started this; lint, typecheck and `pnpm test`
pass. To commit and publish, use the `ship-change` skill.

Background, when the area calls for it: `docs/agent-guide/parsers-and-fixtures.md`,
`docs/agent-guide/query-params.md`, `docs/agent-guide/users-and-lists.md`.
