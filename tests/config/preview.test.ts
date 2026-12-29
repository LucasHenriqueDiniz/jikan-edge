import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { configFrom, type Env } from '../../src/config/env';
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

// A copy keeps the committed `MAL_USER_AGENT` when its owner never set one, and MyAnimeList would take its requests
// for the original project's.
describe('who a request to MyAnimeList says it is from', () => {
  const committed = 'jikan-edge/0.1 (+https://jikan.lucashdo.com)';
  const agentAt = (url: string, agent: string) =>
    configFrom(bindingsFor(url, { ...env, MAL_USER_AGENT: agent } as Env)).malUserAgent;

  it('starts from the text in wrangler.jsonc, in production and in the previews block', () => {
    expect(readFileSync('wrangler.jsonc', 'utf8').split(`"MAL_USER_AGENT": "${committed}"`)).toHaveLength(3);
  });

  it.each([
    'https://jikan.lucashdo.com/v1/anime/1',
    'https://jikan-edge.lucas-hdo.workers.dev/v1/anime/1',
    'https://fix-self-hosting-jikan-edge.lucas-hdo.workers.dev/v4/anime/1',
  ])('is the original project at %s', (url) => {
    expect(agentAt(url, committed)).toBe(committed);
  });

  it.each([
    'https://my-jikan.fulano.workers.dev/v1/anime/1',
    'https://main-jikan-edge.fulano.workers.dev/v1/anime/1',
    'https://anime.example.com/v1/anime/1?from=jikan.lucashdo.com',
    'https://jikan.lucashdo.com.example.com/v1/anime/1',
    'http://localhost:8787/v1/anime/1',
  ])('is nobody in particular at %s', (url) => {
    expect(agentAt(url, committed)).toBe('jikan-edge/0.1');
  });

  it('is the contact a copy gave', () => {
    const own = 'jikan-edge/0.1 (+https://my-jikan.fulano.workers.dev)';
    expect(agentAt('https://my-jikan.fulano.workers.dev/v1/anime/1', own)).toBe(own);
  });
});
