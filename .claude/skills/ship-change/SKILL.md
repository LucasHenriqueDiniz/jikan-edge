---
name: ship-change
description: Takes a finished jikan-edge change to production and records it - CHANGELOG.md entry, generated pages, D1 migrations, push, published version id. Use when committing a change that API consumers can see, when a change adds a migration, or when the user asks to push, deploy, or fill in a "to be confirmed" version in CHANGELOG.md.
---

# Ship a change

A push to `main` deploys to production in about a minute, so the order below matters. Pushing and
migrating a remote database both change what other people's apps receive: do them when the user has
asked to ship this change, not because the code is ready. The measurements behind these steps are in
`docs/agent-guide/deploy-and-changelog.md`.

## In the commit

- `CHANGELOG.md`: an entry under today's date heading, in the form of the entries already there (what
  changed, why, *Before* / *After* with a real request). The "Published versions" line says "to be
  confirmed".
- Regenerate what is generated, and commit it with the change:
  - `pnpm vitest run tests/changelog -u` writes `site/changelog.html`
  - `pnpm vitest run tests/openapi -u` writes `site/openapi.json`, when a response schema or a query
    parameter changed

  `-u` goes after the path. Before it, vitest takes the path as the flag's value and updates every
  snapshot in the suite.
- `pnpm lint`, `pnpm typecheck` and `pnpm test` pass; `pnpm test:integration` too when the change
  touches D1, a repository or cache priming.

## Migration, when there is one

Every migration goes to two databases: `pnpm run db:migrate:preview` and `pnpm run db:migrate:remote`
(production).

- **The new code needs it** (a new column or table): apply it to both before the push. Otherwise every
  statement that names the missing column fails from the deploy until the migration runs.
- **It rewrites or deletes cached payloads**: apply it after the deploy, or the old code writes the old
  shape again. It must not rename a key onto one the new code writes (`UNIQUE constraint failed`).
- After an error, `7429` included, run `npx wrangler d1 migrations list jikan-edge --remote` and the
  migration's own counts before retrying. It may have applied. Do not re-run its SQL by hand.

## Push

- First check that the newest entry of `npx wrangler deployments list` is the build of the last commit
  on `main`, about a minute after its push. A later one was made by hand, possibly from another
  session's uncommitted tree, and this push would undo that work silently: stop and tell the user.
- Push, and let the build deploy. Do not run `wrangler deploy` as well: it publishes the file tree
  rather than the commit, and creates a second version id for the same change.

## After the deploy

- The version id is the one `npx wrangler deployments list` shows for the build the push triggered.
  `X-Worker-Version` on `https://jikan.lucashdo.com/health` answers with the same id.
- Call the affected route in production and confirm that the new behavior is there.
- Replace "to be confirmed" with the first eight characters of the id, regenerate the changelog page
  and commit it separately as `docs(changelog): record <id>, the version that ...`. An entry cannot
  name the version that publishes it, so this commit always comes second, and its own deploy is not
  recorded.
