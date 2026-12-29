# Local development

1. Install dependencies with `pnpm install`. **Not `npm install`** — `package.json` pins
   `packageManager: pnpm@11`, the only lockfile here is `pnpm-lock.yaml`, and CI runs
   `pnpm install --frozen-lockfile`. Installing with npm resolves a different tree and ignores
   `pnpm-workspace.yaml`, whose `allowBuilds` is what lets esbuild and workerd run their postinstall.
   No pnpm yet? `npm install -g pnpm@11`.
2. To run on **another** Cloudflare account, follow [`self-hosting.md`](self-hosting.md) — `pnpm run setup` creates the D1 database and writes its id into `wrangler.jsonc` and `wrangler.preview-migrations.jsonc`. The committed configuration points at this milestone's resources; there is no longer an R2 bucket to create.
3. Run `pnpm run db:migrate:local`. `pnpm run dev` starts a local preview with remote bindings, which is the recommended way to validate the MAL fetch; `pnpm run dev:local` uses the simulator for health and local D1 only.
   - If you skip the migration, the server starts, but every route of the API answers `503` and `/health` says why:

     ```json
     { "data": { "status": "ok", "service": "jikan-edge", "checks": { "database": "not_migrated" } } }
     ```

     Run `pnpm run db:migrate:local`. Then `checks.database` is `"ok"`. The `status` above it is `"ok"` in both cases:
     it only says that the Worker is up.
   - `pnpm run dev` binds the **preview** D1 (`jikan-edge-preview`, through `preview_database_id`), not production's. Until 2026-10-13 it bound production's, so every request in a remote dev session read and wrote the database the API serves. When your branch adds a migration, apply it there first: `pnpm run db:migrate:preview`.
   - The local simulator keys its database by that same id, so the first `db:migrate:local` after that change starts a fresh local database; the old one stays in `.wrangler/` unused.
   - The user lists read MyAnimeList's official API only when the Worker has the `MAL_CLIENT_ID` secret. To try that path in `wrangler dev`, put `MAL_CLIENT_ID=<your client id>` in `.dev.vars` (git-ignored; get an id at `https://myanimelist.net/apiconfig`). Without it the lists come from the list pages, which answer Cloudflare's network with a bot challenge since 2026-12-07 — see `docs/routes.md`.
4. The commit hook needs no step: `pnpm install` runs the root `prepare` script, which sets
   `core.hooksPath` to `.githooks` **only if nothing else claims it**. Git versions the hook but not
   the setting that points at it, so without that a fresh clone would have `.githooks/commit-msg` on
   disk and inactive. It strips AI attribution trailers from commit messages, leaving a human
   `Co-authored-by` alone. If you already point `core.hooksPath` somewhere of your own, the script
   leaves your value alone and this repo's hook stays inert — wire it by hand, or move the file into
   the directory you do use. Worth knowing either way: `core.hooksPath` **replaces** `.git/hooks`
   rather than adding to it.
5. Before pushing, run the three checks CI runs, in this order:

   ```bash
   pnpm run lint         # Biome: format and lint in one pass, with --error-on-warnings
   pnpm run typecheck
   pnpm test
   ```

   `pnpm test` is the unit suite only — vitest's default config excludes `tests/integration/**`,
   which needs a real workerd and runs under `pnpm run test:integration`. Note that neither vitest
   config enables `test.typecheck`, so a type-only mistake is invisible to the suite and `typecheck`
   is the gate that catches it.

Local development creates D1 state in the `.wrangler` directory. Do not use `load.json`: this milestone uses public HTML pages, plus MyAnimeList's official API for the user lists when a client id is configured. For a manual check, use `/v1/users/AMayacrab` without turning that name into configuration or hard-coded data.
