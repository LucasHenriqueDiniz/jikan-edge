# Self-hosting jikan-edge

Running your own copy on your own Cloudflare account. No API keys, no upstream credentials, no
database to feed: the Worker fetches public MyAnimeList pages on demand and caches what it parsed.

**Your copy answers in Jikan's format too.** `/v4` comes with the Worker, with nothing to turn on. An app
written for Jikan points at `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/v4` and keeps its code. What is
different from the original is in [`routes.md`](routes.md#jikans-format-at-v4). This project is not
affiliated with Jikan.

Everything below was written against a real deploy. Where a number comes from Cloudflare's
documentation it is linked; where it comes from this project's own measurements it says so.

## Prerequisites

- **Node.js 22.13+** and **pnpm**. If `pnpm --version` fails, install it with `npm install -g pnpm@11`. Use
  pnpm and not npm for this repository: the only lockfile here is pnpm's.
- **A Cloudflare account.** The Free plan is enough to get it running — read
  [Free plan or Paid](#free-plan-or-paid) before putting it in front of anything real, because the
  10 ms CPU limit is a genuine constraint for this workload.
- Nothing else. No MyAnimeList account, token, or approval is required. One credential is optional:
  a MyAnimeList API client id for the user lists, below.

## Quick path

```bash
git clone https://github.com/LucasHenriqueDiniz/jikan-edge.git
cd jikan-edge
pnpm install
npx wrangler login

# creates your D1, writes its id into the config files, applies the migrations
pnpm run setup --worker-name=my-jikan --contact=https://my-jikan.YOUR-SUBDOMAIN.workers.dev
npx wrangler deploy
```

**Do not leave `--contact` out.** It is the address MyAnimeList sees in every request your copy makes. Without
it, your copy says only `jikan-edge/0.1`, and MyAnimeList has no way to reach you if something goes wrong. Any
page that leads to you works, if you do not know your subdomain yet.

Then confirm the deploy is actually usable — not just up:

```bash
curl https://my-jikan.YOUR-SUBDOMAIN.workers.dev/health
```

```json
{ "data": { "status": "ok", "service": "jikan-edge", "checks": { "database": "ok" } } }
```

`checks.database` is the whole point of that call. `"ok"` means the schema is there and every route
can serve. Any other value is diagnosed in [Troubleshooting](#troubleshooting).

### Options

`pnpm run setup` accepts these flags. It runs without any, but give it `--contact`:

| Flag | Effect |
| --- | --- |
| `--worker-name=my-jikan` | Renames the Worker (default `jikan-edge`), so your `workers.dev` URL is yours. |
| `--db-name=my-db` | Names the D1 database (default: the one already configured, or `jikan-edge` the first time). |
| `--contact=https://my-jikan.YOUR-SUBDOMAIN.workers.dev` | Sets `MAL_USER_AGENT` to point at **you** — see [Running it responsibly](#running-it-responsibly). |

Running it again is safe. The same database is reused, migrations that already ran are skipped, and what you
set yourself stays: your own route, your Worker's name, your contact, and a separate
[test database](#a-separate-test-database). Only with another `--db-name` does the Worker change database, and
the old one is not deleted. The script never deploys: publishing stays a separate command.

### The pages of `site/`

`wrangler deploy` also publishes the pages in `site/`, and they are about the original server: they give
`jikan.lucashdo.com` as the address of the API, and the privacy and support pages speak for its author. If you
make your copy public, change them first. `grep -rl jikan.lucashdo.com site` lists the files.

## What it sets up, and what it doesn't

| Resource | Needed? | Why |
| --- | --- | --- |
| **D1 database** | **Yes** | Every route reads the cache table before anything else. Created and migrated by `pnpm run setup`. |
| **Rate limiting bindings** | Yes, already configured | Nothing to create. `namespace_id` is [an integer you choose, scoped to your own account](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), so the values committed here work as-is in your account and share no counters with anyone else's. |
| **Static assets** (`site/`) | Included | The landing page at `/`. Deployed by `wrangler deploy` with no build step. They name the original server: see [The pages of `site/`](#the-pages-of-site). |
| **R2 bucket** | **No** | An unused `SNAPSHOTS_BUCKET` binding used to be required here, forcing an R2 subscription for nothing. It was removed. |
| **Secrets / env vars** | No | The defaults in `wrangler.jsonc` are complete. Only `MAL_USER_AGENT` is worth changing. One secret is optional: `MAL_CLIENT_ID`, see [The user lists and `MAL_CLIENT_ID`](#the-user-lists-and-mal_client_id). |
| **Cron trigger** | Yes, already configured | `triggers.crons` runs the cache retention every ten minutes: cache entries that expired more than 14 days ago are deleted in small batches, so D1 does not grow toward its fixed limit for one database (500 MB on Free, 10 GB on Paid). It reads the whole cache table twice a day, one row read per entry. Every six hours a second one does two counts. It counts the producers of the anime you have stored, for the ones MyAnimeList's directory leaves out; `/v1/producers` uses the count only once you have nearly every anime stored. Then, once a day, it counts the stored catalogue, which is what lets `/v4/anime` and the other lists of `/v4` with no search go past their first 10,000 entries. Nothing to create. To turn them all off, remove `triggers` from `wrangler.jsonc`; the API keeps working, but the database never shrinks and the two counts are never made. |

### The user lists and `MAL_CLIENT_ID`

Since 2026-12-07 MyAnimeList answers its profile and list pages, fetched from Cloudflare's network,
with a bot challenge (measurements in [`routes.md`](routes.md)), so on a Worker every
`/v1/users/{user}/*` route answers from its cache or not at all. The anime and manga lists can still
refresh, from MyAnimeList's official API, if you give the Worker a client id:

1. Create one at <https://myanimelist.net/apiconfig> (Create ID). Only the client id is used, never a
   client secret or a user's token.
2. `npx wrangler secret put MAL_CLIENT_ID` and paste it. Secrets are never written to `wrangler.jsonc`.

Without the secret the lists are read from the list pages, as before. With it, a failing API falls
back to them. The profile routes cannot use the API: it serves only the signed-in user's own profile.

### Doing it by hand

If you would rather not run the script, first create the database:

```bash
npx wrangler d1 create jikan-edge     # prints the database id
```

Wrangler then asks `Would you like Wrangler to add it on your behalf?` **Answer `n`** (the default is yes). It
would add one more database to `wrangler.jsonc`, under a binding the Worker does not read, and leave the ids of
the original project where they are (checked in wrangler 4.143.1).

Then edit two files:

1. **The database id.** In `wrangler.jsonc`, paste yours in every `database_id` and `preview_database_id`:
   five places. In `wrangler.preview-migrations.jsonc`, one place.
2. **The route.** In `wrangler.jsonc`, make it `"routes": [],`. The committed one is this project's domain. It
   is not in your account, so `wrangler deploy` fails with it.
3. **The contact.** In `wrangler.jsonc`, change the address in both `MAL_USER_AGENT` to yours. A copy that keeps
   the committed one does not send it: it says only `jikan-edge/0.1`.
4. **The name of the Worker**, if you want another one: the first `name` in `wrangler.jsonc`.

And publish:

```bash
pnpm run db:migrate:remote             # applies the migrations to the REMOTE database
npx wrangler deploy
```

Do not skip `db:migrate:remote`. `pnpm run db:migrate:local` is another thing: it migrates a file on your
computer, not your deployed database.

## Troubleshooting

Start with `/health`, then read the logs live with `npx wrangler tail` while you hit a route.

| What you see | What it means | Fix |
| --- | --- | --- |
| `checks.database: "not_migrated"`, or `503 DATABASE_NOT_MIGRATED` on `/v1/*` | The database exists but has no schema. | `pnpm run db:migrate:remote` |
| `checks.database: "not_configured"`, or `503 DATABASE_NOT_CONFIGURED` | No D1 is bound to the Worker. | Check `d1_databases[0].database_id` in `wrangler.jsonc`, or run again `pnpm run setup`. |
| `checks.database: "unavailable"` | The binding and schema are fine; D1 itself failed. | Retry, then check [Cloudflare status](https://www.cloudflarestatus.com/). |
| `500 INTERNAL_ERROR` on **every** route | A build from before this page existed: the two cases above were not diagnosed and surfaced as this. | Pull the latest `main` and redeploy. ([issue #1](https://github.com/LucasHenriqueDiniz/jikan-edge/issues/1)) |
| `Error 1102 — Worker exceeded resource limits` on heavy routes only | Free plan CPU limit. | [Free plan or Paid](#free-plan-or-paid) |
| `Error 1027` | Free plan daily request cap (100,000/day, resets at midnight UTC). | Wait, or upgrade. |
| `429 RATE_LIMITED` sooner than expected | The limiter counts per Cloudflare location, not globally, and is eventually consistent. | Expected behaviour; tune `limit` in `wrangler.jsonc` if you are the only user. |
| `404 NO_LOCAL_ENTRIES` on `/v1/random/*` | Random draws only from what your instance has already cached — by design, it never scans MAL for ids. | Fetch some entities first. |
| `/v1/anime/:id/streaming` returns `[]` | MAL resolves Cloudflare's network to a region with no availability data. | Not fixable from here; documented in [`routes.md`](routes.md). |

If none of these match, `npx wrangler tail` prints a JSON line per failure with the `requestId` that
the error response gave you.

## Free plan or Paid

Both work. The difference that matters for *this* workload is CPU time per request.

| | Workers Free | Workers Paid |
| --- | --- | --- |
| CPU per invocation | **10 ms**, fixed | 30 s default, up to 5 min |
| Requests | 100,000/day | 10 M/month included |
| D1 rows read | 5 M/day | 25 B/month included |
| D1 rows written | 100,000/day | 50 M/month included |
| D1 storage, one database | 500 MB, fixed | 10 GB, fixed |
| D1 storage, whole account | 5 GB | 5 GB included, up to 1 TB |

Your copy uses one database, so on Free the limit it meets is 500 MB, not 5 GB. When a daily D1
limit of the Free plan is reached, queries fail until midnight UTC. When the storage is full, nothing new can be stored.

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) (checked 2026-12-29).

**Why 10 ms is tight here.** A cache *hit* is a single D1 read and stays well under it. A cache *miss*
fetches a MyAnimeList page and parses it, and this project's production measurements put those at
**p50 7 ms, p95 27 ms, max 48 ms** of CPU
([corpus benchmark](results/2026-07-26-catalog-corpus-benchmark.md)). So on the Free plan the cheap
routes are fine and the heaviest misses — long character lists, prolific staff pages, magazine
indexes — will return **Error 1102** until something else warms that entry into cache.

Practical reading: Free is fine for a personal instance with light, repetitive traffic. If you want
every route to answer reliably on a cold cache, the Workers Paid plan is what this project runs on.

## Running it responsibly

You are pointing a scraper at someone else's website under your own name. The defaults in this repo
are deliberately conservative — please keep them that way.

- **Set `MAL_USER_AGENT` to your own URL** (`--contact=` does it for you). The committed one names this
  project's domain, and a copy never sends it: without yours, MyAnimeList sees only `jikan-edge/0.1` and
  cannot reach whoever runs the copy.
- **Keep the rate limiter.** It exists to protect MyAnimeList, not you.
- **Do not shorten the cache TTLs** to chase freshness. The 6 h/2 h defaults are what keep upstream
  load proportional to your users rather than to your traffic.
- **Only fetch the public pages already in `src/source/mal-urls.ts`.** No internal JSON endpoints, no
  headless browsers, no client-supplied URLs — the reasoning is in
  [`source-policy.md`](source-policy.md), and it is the difference between a cache and an attack.
- Your instance is **not affiliated with MyAnimeList or Jikan**. Say so if you publish it.

## Keeping a fork current

```bash
git remote add upstream https://github.com/LucasHenriqueDiniz/jikan-edge.git
git add -A && git commit -m "my instance"     # your ids, before the merge
git pull upstream main
pnpm install
pnpm run db:migrate:remote     # new migrations arrive with parser changes
npx wrangler deploy
```

`wrangler.jsonc` will conflict on the database ids — keep yours. Everything else in that file should
usually follow upstream. If you have a [separate test database](#a-separate-test-database), run
`pnpm run db:migrate:preview` too.

Parser fixes ship with a version token that invalidates affected cache rows automatically, so you do
not need to clear anything after an upgrade. Breaking changes to responses are listed in
[`CHANGELOG.md`](../CHANGELOG.md).

## Branch previews and `wrangler dev --remote`

You can skip this section if you only deploy. After `pnpm run setup` everything uses your one database, so a
remote dev session or the preview of a branch reads and writes your production data.

### A separate test database

To keep them apart, create a second database, and answer `n` when Wrangler offers to edit the file:

```bash
npx wrangler d1 create jikan-edge-preview
```

Paste its id everywhere but in the `database_id` of `DB`:

- in `wrangler.jsonc`: the `preview_database_id` of `DB`, both ids of `PREVIEW_DB`, and the one in `previews`;
- in `wrangler.preview-migrations.jsonc`: the only one there.

```bash
pnpm run db:migrate:preview
```

`pnpm run dev` (`wrangler dev --remote`) uses `preview_database_id`. Running `pnpm run setup` again keeps all of
this.

### Two kinds of preview

Cloudflare has two, and they do not get the same bindings
([its comparison](https://developers.cloudflare.com/workers/previews/compare-workflows/)):

| | Version URL | Preview |
| --- | --- | --- |
| Made by | `wrangler versions upload` | `wrangler preview` |
| Runs with | production's bindings, `DB` included | the `previews` block, and nothing from outside it |
| Its database here | `PREVIEW_DB`, chosen by the Worker itself | the `DB` of the `previews` block |

- **Version URL.** The Worker knows it by the address, `<branch>-jikan-edge.<account>.workers.dev`, and uses
  `PREVIEW_DB` in the place of `DB` (`src/config/preview.ts`). **If your Worker has another name, write it in
  that file.** Until you do, a Version URL reads and writes the production database.
- **Preview.** A variable or binding that is missing in the `previews` block is missing in the Preview. When you
  change `vars`, change both copies. If your repository is connected to Workers Builds, its branches use this
  kind only after "Set up Worker Previews" in the dashboard, which Cloudflare documents as irreversible.

## Local development

See [`local-development.md`](local-development.md). Short version: `pnpm run db:migrate:local` then
`pnpm run dev:local` for the simulator, or `pnpm run dev` for remote bindings when you need to see how
MyAnimeList actually answers Cloudflare's network — which is not the same as how it answers your
laptop.
