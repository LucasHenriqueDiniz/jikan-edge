import { beforeAll, expect, it } from 'vitest';
import { applyD1Migrations, createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import type { Env } from '../../src/config/env';
import worker from '../../src/index';

// The whole Worker, with the bindings `wrangler.jsonc` declares: what a request at a preview's address stores,
// and what it reads, is in the test database.
const bindings = env as unknown as Env & {
  PREVIEW_DB: D1Database;
  TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
};
const PRODUCTION = 'https://jikan.lucashdo.com';
const PREVIEW = 'https://some-branch-jikan-edge.lucas-hdo.workers.dev';

beforeAll(async () => {
  for (const db of [bindings.DB, bindings.PREVIEW_DB]) await applyD1Migrations(db, bindings.TEST_MIGRATIONS);
  const store = (db: D1Database, malId: number) =>
    db
      .prepare(
        "INSERT INTO anime(mal_id, title, payload_json, fetched_at, parser_version) VALUES (?1, 'x', ?2, ?3, 'x')",
      )
      .bind(malId, JSON.stringify({ malId }), new Date().toISOString())
      .run();
  await store(bindings.DB, 1);
  await store(bindings.PREVIEW_DB, 2);
});

async function randomAnime(origin: string): Promise<number> {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`${origin}/v1/random/anime`), bindings, ctx);
  await waitOnExecutionContext(ctx);
  return ((await response.json()) as { data: { malId: number } }).data.malId;
}

it('reads production at its own address and the test database at the address of a preview', async () => {
  expect(await randomAnime(PRODUCTION)).toBe(1);
  expect(await randomAnime(PREVIEW)).toBe(2);
});
