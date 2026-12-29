import { describe, expect, it } from 'vitest';
import type { Env } from '../../src/config/env';
import { bindingsFor } from '../../src/config/preview';

// Until 2026-12-29 the preview of a branch read and wrote the production database, and one stored rows that
// production could not read.
const production = { name: 'jikan-edge' } as unknown as D1Database;
const test = { name: 'jikan-edge-preview' } as unknown as D1Database;
const env = { DB: production, PREVIEW_DB: test, MAL_USER_AGENT: 'x' } as unknown as Env;

describe('the database of a request', () => {
  it.each([
    'https://feat-jikan-v4-jikan-edge.lucas-hdo.workers.dev/v4/anime/1',
    'https://a4c3de9e-jikan-edge.lucas-hdo.workers.dev/v1/anime?q=naruto',
  ])('is the test one at %s', (url) => {
    expect(bindingsFor(url, env)).toEqual({ ...env, DB: test });
  });

  it.each([
    'https://jikan.lucashdo.com/v1/anime/1',
    'https://jikan-edge.lucas-hdo.workers.dev/v1/anime/1',
    'https://jikan.lucashdo.com/v1/anime?q=x-jikan-edge.lucas-hdo.workers.dev',
    'https://x-jikan-edge.lucas-hdo.workers.dev.example.com/v1/anime/1',
    'https://x-jikan-edge.example.com/v1/anime/1',
    'http://localhost:8787/v1/anime/1',
  ])('is production at %s', (url) => {
    expect(bindingsFor(url, env)).toBe(env);
  });

  it('is the only one there is, where no test database is bound', () => {
    const alone = { DB: production } as unknown as Env;
    expect(bindingsFor('https://x-jikan-edge.lucas-hdo.workers.dev/v1/anime/1', alone)).toBe(alone);
  });
});
