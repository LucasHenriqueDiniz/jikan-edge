import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPatches, configPatches, CONFIG_PATH, databaseIdFrom, parseArgs, parseJsonOutput } from '../../scripts/setup.mjs';

// Patching runs against the real wrangler.jsonc, not a fixture: if the file is ever reformatted so a
// pattern stops matching, this fails here rather than in a self-hoster's first command.
const CONFIG = readFileSync(CONFIG_PATH, 'utf8');
const ID = '11111111-2222-3333-4444-555555555555';
const patched = (options) => applyPatches(CONFIG, configPatches({ databaseId: ID, dbName: 'jikan-edge', ...options }));

describe('setup argument parsing', () => {
  it('reads flags with and without values', () => {
    expect(parseArgs(['--db-name=my-db', '--worker-name=my-worker', '--yes'])).toEqual({ 'db-name': 'my-db', 'worker-name': 'my-worker', yes: true });
  });

  it('keeps the "=" inside a URL value', () => {
    expect(parseArgs(['--contact=https://example.com/?a=b'])['contact']).toBe('https://example.com/?a=b');
  });
});

describe('reading the database id out of wrangler', () => {
  it('finds the requested database by name', () => {
    const output = JSON.stringify([{ uuid: 'other', name: 'something-else' }, { uuid: ID, name: 'jikan-edge' }]);
    expect(databaseIdFrom(output, 'jikan-edge')).toBe(ID);
  });

  it('ignores a banner printed before the JSON', () => {
    expect(parseJsonOutput(` ⛅️ wrangler 4.112.0\n─────────\n[{"uuid":"${ID}","name":"jikan-edge"}]`)).toEqual([{ uuid: ID, name: 'jikan-edge' }]);
  });

  it('reports nothing rather than guessing when the database is absent', () => {
    expect(databaseIdFrom(JSON.stringify([{ uuid: ID, name: 'other' }]), 'jikan-edge')).toBeNull();
  });

  it('survives output that is not JSON at all', () => {
    expect(databaseIdFrom('Authentication error [code: 10000]', 'jikan-edge')).toBeNull();
  });
});

describe('patching wrangler.jsonc', () => {
  it('writes the database id into the D1 binding', () => {
    expect(patched({})).toMatch(new RegExp(`"database_id":\\s*"${ID}"`));
  });

  // The config names a database in several places: production, `PREVIEW_DB` (the preview of a branch),
  // `preview_database_id` (wrangler dev) and the `previews` block. An upstream id left in any of them points
  // a fork at a database in someone else's account.
  it('leaves no upstream database id anywhere, preview ones included', () => {
    const result = patched({});
    expect(result).not.toMatch(/"(preview_)?database_id":\s*"(?!11111111-)/);
    expect(result).toMatch(new RegExp(`"preview_database_id":\\s*"${ID}"`));
    expect(result.match(new RegExp(`"database_id":\\s*"${ID}"`, 'g'))).toHaveLength(3);
  });

  it('leaves the rest of the config, including its comments, intact', () => {
    const result = patched({});
    expect(result).toContain('"binding": "DB"');
    expect(result).toContain('// Forking this?');
    expect(result.split('\n').length).toBe(CONFIG.split('\n').length);
  });

  // A fork inheriting the maintainer's custom domain fails `wrangler deploy` outright: the zone is
  // not in its account. Emptying the list leaves the fork on its own workers.dev URL.
  it('drops the custom domain route, and stays idempotent once it is empty', () => {
    const result = patched({});
    expect(result).toContain('"routes": []');
    expect(result).not.toContain('custom_domain');
    expect(applyPatches(result, configPatches({ databaseId: ID, dbName: 'jikan-edge' }))).toBe(result);
  });

  // The rate limiters carry a `"name"` too — renaming one of those would silently split a fork's
  // rate-limit counters instead of renaming the Worker.
  it('renames the Worker without touching the rate limiter names', () => {
    const result = patched({ workerName: 'my-jikan' });
    expect(result).toMatch(/^\s*"name": "my-jikan",$/m);
    expect(result).toContain('"name": "API_RATE_LIMIT"');
    expect(result).toContain('"name": "API_BURST_LIMIT"');
  });

  it('points the MyAnimeList user agent at the fork, in production and in previews', () => {
    const result = patched({ contact: 'https://mine.workers.dev' });
    expect(result.match(/"MAL_USER_AGENT": "jikan-edge\/0\.1 \(\+https:\/\/mine\.workers\.dev\)"/g)).toHaveLength(2);
    expect(result).not.toContain('jikan.lucashdo.com)"');
  });

  it('leaves the user agent alone when no contact is given', () => {
    expect(patched({})).toContain('"MAL_USER_AGENT": "jikan-edge/0.1 (+https://jikan.lucashdo.com)"');
  });

  it('refuses to write a half-patched config when a pattern stops matching', () => {
    expect(() => applyPatches('{ "no": "match" }', configPatches({ databaseId: ID, dbName: 'jikan-edge' }))).toThrow(/edit it by hand/);
  });
});
