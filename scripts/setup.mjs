#!/usr/bin/env node
// One-shot setup for a self-hosted deploy: create the D1 database, write its id into wrangler.jsonc and
// wrangler.preview-migrations.jsonc, and apply the migrations remotely. It is safe to run again: the same
// database is reused, applied migrations are skipped, and what you set yourself (a test database, your own
// route) stays.
//
// It deliberately stops short of deploying: `wrangler deploy` publishes whatever files exist on disk
// at that moment, so it stays a deliberate act. See docs/self-hosting.md.
//
// The pure helpers are exported and covered by tests/scripts/setup.test.mjs — a typo in the config
// patching would break the first command a self-hoster ever runs.

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const CONFIG_PATH = join(ROOT, 'wrangler.jsonc');
export const PREVIEW_CONFIG_PATH = join(ROOT, 'wrangler.preview-migrations.jsonc');

/**
 * What the committed config carries and no other account can use. A value equal to one of these was never
 * chosen by whoever runs this script, so it is safe to replace; any other value is theirs.
 */
export const UPSTREAM = {
  databaseIds: ['71f8a596-7855-47a5-906c-9a1cf46e12ee', '86f8a44d-560b-4074-a500-527f36325947'],
  domain: 'jikan.lucashdo.com',
};
const DEFAULT_DB_NAME = 'jikan-edge';

export function parseArgs(argv) {
  return Object.fromEntries(
    argv.map((arg) => {
      const [key, ...rest] = arg.replace(/^--/, '').split('=');
      return [key, rest.join('=') || true];
    }),
  );
}

/** Wrangler may print a banner before the JSON payload, so parse from the first bracket onwards. */
export function parseJsonOutput(stdout) {
  const start = stdout.search(/[[{]/);
  if (start < 0) return null;
  try {
    return JSON.parse(stdout.slice(start));
  } catch {
    return null;
  }
}

/** D1's API calls the id `uuid`; the alternatives cover wrangler renaming the field under us. */
const idOf = (database) => database?.uuid ?? database?.id ?? database?.database_id ?? null;

/**
 * The database to use: the one asked for by name, or else the one the config already has. Without the
 * second, running the script again with no `--db-name` would swap a database of another name for a new,
 * empty `jikan-edge`. An `id` of null means it has to be created.
 */
export function chooseDatabase(databases, { requestedName, config }) {
  const current = databaseEntry(config, 'DB');
  const own = current?.id && !UPSTREAM.databaseIds.includes(current.id) ? current : null;
  if (!requestedName && own) {
    const existing = databases.find((database) => idOf(database) === own.id);
    if (existing) return { name: existing.name, id: own.id };
  }
  const name = requestedName ?? own?.name ?? DEFAULT_DB_NAME;
  return { name, id: idOf(databases.find((database) => database?.name === name)) };
}

// The edits below are made on the text: JSON.parse would lose every comment of the file.
const D1_ENTRY = /\{[^{}]*"database_id"\s*:[^{}]*\}/g;
const fieldPattern = (key) => new RegExp(`("${key}"\\s*:\\s*")([^"]*)(")`);
const read = (text, key) => text.match(fieldPattern(key))?.[2] ?? null;
const write = (text, key, value) => text.replace(fieldPattern(key), (_, before, _old, after) => before + value + after);

/** The first entry with this binding, which is the top-level one: the `previews` block has its own `DB`, below. */
export function databaseEntry(config, binding) {
  const entry = (config.match(D1_ENTRY) ?? []).find((text) => read(text, 'binding') === binding);
  return entry ? { id: read(entry, 'database_id'), name: read(entry, 'database_name') } : null;
}

/** Points at `database` every entry whose id is one of `replaceable`, and leaves the others as they are. */
function repoint(config, database, replaceable) {
  return config.replace(D1_ENTRY, (entry) => {
    let updated = entry;
    if (replaceable.includes(read(entry, 'database_id'))) {
      updated = write(write(updated, 'database_id', database.id), 'database_name', database.name);
    }
    if (replaceable.includes(read(entry, 'preview_database_id'))) {
      updated = write(updated, 'preview_database_id', database.id);
    }
    return updated;
  });
}

function replaceOrFail(config, pattern, value) {
  if (config.search(pattern) < 0)
    throw new Error(`Could not find ${pattern} in wrangler.jsonc. Edit it by hand (see docs/self-hosting.md).`);
  return config.replace(pattern, (_, before, after) => before + value + after);
}

// `wrangler deploy` fails on a custom domain whose zone is not in the account. Only that route goes; without
// any, the Worker answers at its workers.dev address.
const ROUTE = `\\{[^{}]*"pattern"\\s*:\\s*"${UPSTREAM.domain.replaceAll('.', '\\.')}"[^{}]*\\}`;
const UPSTREAM_ROUTE = new RegExp(`,\\s*${ROUTE}|${ROUTE}(?:\\s*,\\s*)?`);

/**
 * `DB` always gets `database`. The other places that name one (`PREVIEW_DB`, `preview_database_id`, the
 * `previews` block) get it only while they hold an id of the original project or the one `DB` had, so a
 * test database of your own is kept. The same text comes back when there is nothing to change.
 */
export function patchConfigs({ config, previewConfig }, { database, contact, workerName }) {
  const current = databaseEntry(config, 'DB');
  if (!current)
    throw new Error('Could not find the "DB" database in wrangler.jsonc. Edit it by hand (see docs/self-hosting.md).');
  const replaceable = [...UPSTREAM.databaseIds, current.id];

  let updated = repoint(config, database, replaceable).replace(UPSTREAM_ROUTE, '');
  // The user agent is what MyAnimeList sees, in production and in the `previews` block, which inherits no vars.
  if (contact) updated = replaceOrFail(updated, /("MAL_USER_AGENT"\s*:\s*")[^"]*(")/g, `jikan-edge/0.1 (+${contact})`);
  // Anchored to the start of a line, so it cannot hit the `"name"` of a rate limiter.
  if (workerName) updated = replaceOrFail(updated, /^(\s*"name"\s*:\s*")[^"]*(")/m, workerName);

  // This file has to name the same database as `PREVIEW_DB`, which may be a test database of your own.
  const preview = databaseEntry(updated, 'PREVIEW_DB') ?? database;
  return { config: updated, previewConfig: repoint(previewConfig, preview, replaceable) };
}

async function main(argv) {
  const options = parseArgs(argv);
  const requestedName = typeof options['db-name'] === 'string' ? options['db-name'] : null;
  const workerName = typeof options['worker-name'] === 'string' ? options['worker-name'] : null;
  const contact = typeof options.contact === 'string' ? options.contact : null;

  const say = (message) => process.stdout.write(`${message}\n`);
  const fail = (message) => {
    process.stderr.write(`\n✖ ${message}\n`);
    process.exit(1);
  };

  // Wrangler runs through npx so the repo's pinned version is used rather than a global install.
  const wrangler = (args, { capture = true } = {}) => {
    const result = spawnSync('npx', ['--no-install', 'wrangler', ...args], {
      encoding: 'utf8',
      shell: process.platform === 'win32',
      stdio: capture ? 'pipe' : 'inherit',
    });
    if (result.error) fail(`Could not run wrangler: ${result.error.message}`);
    return { ok: result.status === 0, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };

  say('\njikan-edge setup\n');

  if (!wrangler(['--version']).ok) fail('Wrangler is not available. Run "pnpm install" in this repo first.');
  const whoami = wrangler(['whoami']);
  if (!whoami.ok || /not authenticated|not logged in/i.test(whoami.stdout))
    fail('Not logged in to Cloudflare. Run "npx wrangler login" first.');
  const account = whoami.stdout.match(/([\w.+-]+@[\w-]+\.[\w.]+\w)/);
  say(`✔ Cloudflare account${account ? ` (${account[1]})` : ''}`);

  const config = readFileSync(CONFIG_PATH, 'utf8');
  const previewConfig = readFileSync(PREVIEW_CONFIG_PATH, 'utf8');

  const list = () => {
    const result = wrangler(['d1', 'list', '--json']);
    const databases = result.ok ? parseJsonOutput(result.stdout) : null;
    if (!Array.isArray(databases)) fail(`Could not list your D1 databases:\n${result.stderr || result.stdout}`);
    return databases;
  };
  const database = chooseDatabase(list(), { requestedName, config });
  if (database.id) {
    say(`✔ D1 "${database.name}" already exists — reusing it`);
  } else {
    say(`… creating D1 database "${database.name}"`);
    const created = wrangler(['d1', 'create', database.name]);
    if (!created.ok) fail(`Could not create the D1 database:\n${created.stderr || created.stdout}`);
    database.id =
      chooseDatabase(list(), { requestedName: database.name, config }).id ??
      (created.stdout.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) ?? [])[0];
    if (!database.id)
      fail(
        `Database created, but its id could not be read from wrangler's output. Copy it from the Cloudflare dashboard into wrangler.jsonc.\n${created.stdout}`,
      );
    say(`✔ D1 "${database.name}" created`);
  }

  let patched;
  try {
    patched = patchConfigs({ config, previewConfig }, { database, contact, workerName });
  } catch (error) {
    fail(error.message);
  }
  for (const [path, before, after] of [
    [CONFIG_PATH, config, patched.config],
    [PREVIEW_CONFIG_PATH, previewConfig, patched.previewConfig],
  ]) {
    if (after !== before) writeFileSync(path, after);
    say(`✔ ${basename(path)} ${after === before ? 'already up to date' : 'updated'}`);
  }

  say('\n… applying migrations to the remote database\n');
  if (!wrangler(['d1', 'migrations', 'apply', 'DB', '--remote'], { capture: false }).ok) {
    fail('Migrations failed. Fix the error above, then re-run "pnpm run db:migrate:remote".');
  }

  say('\n✔ Setup complete.\n');
  say('Next:');
  say('  npx wrangler deploy');
  say(
    `  curl https://${workerName ?? 'YOUR-WORKER'}.<your-subdomain>.workers.dev/health   # checks.database must read "ok"`,
  );
  if (patched.config.includes(`(+https://${UPSTREAM.domain})"`))
    say(
      '\nNo contact set: your copy tells MyAnimeList only "jikan-edge/0.1", so MyAnimeList has no way to reach you.\nRe-run with --contact=https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev, or any page that leads to you.',
    );
}

// Guarded so the helpers above can be imported by tests without running the whole setup.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
