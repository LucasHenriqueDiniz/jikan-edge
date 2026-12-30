import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';
import { USER_SOCIAL_PARSER_VERSION } from '../../src/domain/user-social';
import { PROFILE_BLOCK_KEY, ProfilePages } from '../../src/services/profile-pages';
import { sqliteD1 } from '../helpers/sqlite-d1';

// Issue #77: MyAnimeList challenges every profile page fetched from Cloudflare, so one challenge answers
// for all of them, for 1 minute at first and up to 30. Through the whole app, with the real schema and what it stored.
const fixture = (name: string) => readFileSync(`tests/fixtures/users/${name}`, 'utf8');
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
const challenge = () => html(fixture('aws-waf-challenge.html'), 202);
const friendsPage = () => html(fixture('friends-valid.html') + ' '.repeat(600));
const profilePage = () => html(fixture('profile-real.html'));
/** A page that takes a while, so that what else arrives meanwhile finds it on its way. */
const later = (answer: () => Response) => new Promise<Response>((resolve) => setTimeout(() => resolve(answer()), 50));

const START = Date.parse('2026-12-29T12:00:00.000Z');
const minutes = (count: number) => vi.setSystemTime(START + count * 60_000);

let DB: D1Database;
let respond: (url: string) => Response | Promise<Response>;
let asked: string[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  DB = sqliteD1();
  asked = [];
  respond = challenge;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    asked.push(new URL(String(input)).pathname);
    return respond(String(input));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const get = async (path: string, env: object = {}, ctx?: ExecutionContext) => {
  const response = await app.request(`http://localhost${path}`, undefined, { DB, ...env }, ctx);
  return { status: response.status, headers: response.headers, body: (await response.json()) as { meta?: object } };
};
const friends = (user: string) => get(`/v1/users/${user}/friends`);
const blockRow = () =>
  DB.prepare('SELECT * FROM cache_entries WHERE resource_key = ?').bind(PROFILE_BLOCK_KEY).first<{
    fetched_at: string;
    expires_at: string;
  }>();
/** How long the stored challenge closes the profile pages. */
const blockSeconds = async () => {
  const row = await blockRow();
  return row && (Date.parse(row.expires_at) - Date.parse(row.fetched_at)) / 1_000;
};
const afterTheBlock = async () => {
  vi.setSystemTime(Date.parse((await blockRow())?.expires_at ?? '') + 1_000);
};
const leases = () =>
  DB.prepare("SELECT resource_key FROM refresh_leases WHERE resource_key LIKE 'user:%'").all<{
    resource_key: string;
  }>();

async function storeFriends(user: string, fetchedAt: string, expiresAt: string) {
  const key = `user:${user}:friends`;
  await DB.prepare('INSERT INTO catalog_lists(resource_key, payload_json, fetched_at, parser_version) VALUES (?,?,?,?)')
    .bind(key, '[]', fetchedAt, USER_SOCIAL_PARSER_VERSION)
    .run();
  await DB.prepare(
    "INSERT INTO cache_entries(resource_key, expires_at, fetched_at, source_status, parser_version) VALUES (?,?,?,'success',?)",
  )
    .bind(key, expiresAt, fetchedAt, USER_SOCIAL_PARSER_VERSION)
    .run();
}

/** An answer without what differs between any two requests. */
const comparable = ({ status, headers, body }: Awaited<ReturnType<typeof get>>) => {
  const text = JSON.stringify(body).replace(/"requestId":"[^"]*"/g, '');
  return { status, text, stale: headers.get('x-stale-reason'), cacheControl: headers.get('cache-control') };
};

describe('one challenge answers for every profile page', () => {
  it('asks MyAnimeList once for two users with no copy, and takes no lease for the second', async () => {
    const first = await friends('alice');
    const second = await friends('bob');

    expect(asked).toEqual(['/profile/alice/friends']);
    expect(first.status).toBe(502);
    expect(comparable(second)).toEqual(comparable(first));
    expect((await leases()).results).toEqual([]);
  });

  const ROUTES = [
    '',
    '/full',
    '/about',
    '/statistics',
    '/favorites',
    '/userupdates',
    '/friends',
    '/clubs',
    '/reviews',
    '/recommendations',
  ];
  it.each(['/v1', '/v4'].flatMap((api) => ROUTES.map((route) => `${api}/users/tester${route}`)))(
    '%s answers the same without asking',
    async (path) => {
      const before = await get(path);
      expect(before.status).toBeGreaterThanOrEqual(400);
      expect(asked.length).toBe(1);

      expect(comparable(await get(path))).toEqual(comparable(before));
      expect(asked.length).toBe(1);
    },
  );

  it('serves an old copy as a failed refresh does, and still restarts the retention clock', async () => {
    await storeFriends('alice', '2026-12-01T00:00:00.000Z', '2026-12-01T06:00:00.000Z');
    await storeFriends('bob', '2026-12-01T00:00:00.000Z', '2026-12-01T06:00:00.000Z');
    const refused = await friends('alice');
    const known = await friends('bob');

    expect(asked).toHaveLength(1);
    expect(known.headers.get('x-stale-reason')).toBe('source-blocked');
    expect(known.body.meta).toMatchObject({ stale: true, refreshFailed: true });
    expect(comparable(known)).toEqual(comparable(refused));
    const expiry = (user: string) =>
      DB.prepare('SELECT expires_at, source_status FROM cache_entries WHERE resource_key = ?')
        .bind(`user:${user}:friends`)
        .first();
    expect(await expiry('bob')).toEqual(await expiry('alice'));
    expect(await expiry('bob')).toMatchObject({ source_status: 'refresh_failed' });
  });

  it('serves a copy that just expired as one being refreshed, without the refresh', async () => {
    const background: Promise<unknown>[] = [];
    const ctx = { waitUntil: (work: Promise<unknown>) => background.push(work), passThroughOnException() {} };
    for (const user of ['alice', 'bob'])
      await storeFriends(user, '2026-12-29T05:59:00.000Z', '2026-12-29T11:59:00.000Z');
    const refreshing = await get('/v1/users/alice/friends', {}, ctx as unknown as ExecutionContext);
    await Promise.all(background);
    background.length = 0;
    const known = await get('/v1/users/bob/friends', {}, ctx as unknown as ExecutionContext);
    await Promise.all(background);

    expect(asked).toEqual(['/profile/alice/friends']);
    expect(comparable(known)).toEqual(comparable(refreshing));
    expect(known.body.meta).toMatchObject({ stale: true, refreshFailed: false });
  });
});

describe('once the block expires', () => {
  it('closes for twice as long after each challenged try, from 1 minute up to 30', async () => {
    const users = ['alice', 'bob', 'carol', 'dave', 'erin'];
    await friends('alice');
    let shutAt = START;
    for (const [tries, length] of [1, 2, 4, 8, 16, 30, 30].entries()) {
      vi.setSystemTime(shutAt + length * 60_000 - 1_000);
      expect((await friends('bob')).status).toBe(502);
      expect(asked).toHaveLength(tries + 1);

      shutAt += length * 60_000 + 1_000;
      vi.setSystemTime(shutAt);
      const answers = await Promise.all(users.map(friends));
      expect(answers.map(({ status }) => status)).toEqual([502, 502, 502, 502, 502]);
      expect(asked).toHaveLength(tries + 2);
    }
  });

  it('counts several challenges at the same time as one', async () => {
    respond = () => later(challenge);
    await Promise.all(['alice', 'bob', 'carol', 'dave', 'erin'].map(friends));

    expect(asked).toHaveLength(5);
    expect(await blockSeconds()).toBe(60);
  });

  it('starts from 1 minute again after a page has opened', async () => {
    await friends('alice');
    await afterTheBlock();
    await friends('alice');
    await afterTheBlock();
    await friends('alice');
    expect(await blockSeconds()).toBe(240);

    await afterTheBlock();
    respond = friendsPage;
    expect((await friends('bob')).status).toBe(200);
    expect(await blockRow()).toBeNull();

    respond = challenge;
    await friends('carol');
    expect(await blockSeconds()).toBe(60);
  });

  it.each([
    ['a user that does not exist', () => html('', 404)],
    ['an error of MyAnimeList', () => html('', 503)],
  ])('keeps the length the next challenge doubles after %s', async (_, answer) => {
    await friends('alice');
    await afterTheBlock();
    await friends('alice');
    await afterTheBlock();
    const before = await blockRow();

    respond = answer;
    await friends('nobody');
    expect(await blockRow()).toEqual(before);

    respond = challenge;
    await friends('carol');
    expect(await blockSeconds()).toBe(240);
  });

  it('starts from 1 minute after a row with a date it cannot read', async () => {
    await DB.prepare(
      "INSERT INTO cache_entries(resource_key, expires_at, fetched_at, source_status, parser_version) VALUES (?,?,'','challenged','profile-block-v1')",
    )
      .bind(PROFILE_BLOCK_KEY, '2026-12-29T11:00:00.000Z')
      .run();
    await friends('alice');

    expect(asked).toHaveLength(1);
    expect(await blockSeconds()).toBe(60);
  });

  it('asks once when the same user is asked for twice at the same time', async () => {
    await friends('alice');
    minutes(31);
    const answers = await Promise.all([friends('alice'), friends('alice')]);
    expect(answers.map(({ status }) => status)).toEqual([502, 502]);
    expect(asked).toHaveLength(2);
  });

  it('looks at the row again once it has the try, in case the one before it was just challenged', async () => {
    const row = { resourceKey: PROFILE_BLOCK_KEY, fetchedAt: '', sourceStatus: '', parserVersion: '' };
    let expiresAt = '2026-12-29T11:59:00.000Z';
    const deps = {
      cache: {
        get: async () => ({ ...row, expiresAt }),
        isFresh: (entry: { expiresAt: string }) => Date.parse(entry.expiresAt) > Date.now(),
      },
      locks: {
        acquire: async () => {
          expiresAt = '2026-12-29T12:30:00.000Z';
          return true;
        },
        release: async () => {},
      },
    } as unknown as ConstructorParameters<typeof ProfilePages>[0];
    const getHtml = vi.fn();
    const result = await new ProfilePages(deps, { getHtml }).getHtml('https://myanimelist.net/profile/a', [], 'r');
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'challenge_or_login' });
    expect(getHtml).not.toHaveBeenCalled();
  });

  it('opens for everybody once a page opens, and drops the row', async () => {
    await friends('alice');
    minutes(31);
    respond = friendsPage;

    expect((await friends('alice')).status).toBe(200);
    expect(await blockRow()).toBeNull();
    const others = await Promise.all(['bob', 'carol', 'dave'].map(friends));
    expect(others.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(asked).toHaveLength(5);
  });

  it.each([
    ['a user that does not exist', () => html('', 404)],
    ['an error of MyAnimeList', () => html('', 503)],
  ])('leaves the try to the next request after %s', async (_, answer) => {
    await friends('alice');
    minutes(31);
    respond = answer;
    const failed = await friends('nobody');
    expect(failed.status).not.toBe(502);

    respond = friendsPage;
    expect((await friends('bob')).status).toBe(200);
    expect(await blockRow()).toBeNull();
  });
});

describe('a request does not refuse itself', () => {
  /**
   * `/full` for a profile that expired a minute ago, with no copy of the favorites, just as the block
   * expires: the profile is served and refreshed behind the response, and that refresh is the single try.
   */
  async function fullDuringItsOwnTry(first: () => Response, then = first) {
    vi.setSystemTime(START - 6 * 3_600_000 - 60_000);
    respond = profilePage;
    expect((await get('/v1/users/alice')).status).toBe(200);
    // Long enough before for any block to be over by now.
    minutes(-31);
    respond = challenge;
    await friends('bob');
    minutes(0);

    asked = [];
    let answered = 0;
    respond = () => later(answered++ === 0 ? first : then);
    const background: Promise<unknown>[] = [];
    const ctx = { waitUntil: (work: Promise<unknown>) => background.push(work), passThroughOnException() {} };
    const full = await get('/v1/users/alice/full', {}, ctx as unknown as ExecutionContext);
    await Promise.all(background);
    return full;
  }

  it('waits for the try behind its own response, and answers when the page opens', async () => {
    const full = await fullDuringItsOwnTry(profilePage);

    expect(full.status).toBe(200);
    expect(full.body).toHaveProperty('data.favorites');
    expect(await blockRow()).toBeNull();
  });

  it('answers blocked, after one fetch, when that try is challenged', async () => {
    const full = await fullDuringItsOwnTry(challenge);

    expect(full.status).toBe(502);
    expect(JSON.stringify(full.body)).toContain('has blocked profile pages');
    expect(asked).toEqual(['/profile/alice']);
  });

  it('makes its own try when that one says nothing about the block', async () => {
    const full = await fullDuringItsOwnTry(() => html('', 404), profilePage);

    expect(full.status).toBe(200);
    expect(await blockRow()).toBeNull();
  });
});

describe('what does not shut the door', () => {
  it.each([
    ['a user that does not exist', () => html('', 404)],
    ['an error of MyAnimeList', () => html('', 503)],
    ['a slow page', () => Promise.reject(new DOMException('aborted', 'AbortError'))],
    ['a page without its structure', () => html(`<html><body>${'x'.repeat(600)}</body></html>`)],
  ])('%s', async (_, answer) => {
    respond = answer;
    expect((await friends('alice')).status).toBeGreaterThanOrEqual(400);
    expect(await blockRow()).toBeNull();

    respond = friendsPage;
    expect((await friends('bob')).status).toBe(200);
  });

  it('a challenged list page, whose door is not this one', async () => {
    expect((await get('/v1/users/alice/animelist')).status).toBe(502);
    expect(await blockRow()).toBeNull();
  });
});

describe('what does not depend on the profile page', () => {
  it('reads the lists, the statistics and the updates from the official API while it is shut', async () => {
    await friends('alice');
    respond = (url) => {
      if (!url.startsWith('https://api.myanimelist.net/')) return challenge();
      const type = url.includes('/animelist') ? 'anime' : 'manga';
      return new Response(fixture(`official-${type}list.json`), { headers: { 'content-type': 'application/json' } });
    };
    const env = { MAL_CLIENT_ID: 'client' };

    for (const route of ['statistics', 'userupdates', 'animelist', 'mangalist'])
      expect((await get(`/v1/users/bob/${route}`, env)).status).toBe(200);
    expect(asked.filter((path) => path.startsWith('/profile/'))).toEqual(['/profile/alice/friends']);
  });

  it('never reads the row on a route that is not about a user, nor for a fresh copy', async () => {
    await storeFriends('alice', '2026-12-29T11:00:00.000Z', '2026-12-29T17:00:00.000Z');
    const keys: unknown[] = [];
    const real = DB;
    const spy = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get: (target, name) =>
          name === 'bind'
            ? (...values: unknown[]) => {
                keys.push(...values);
                return spy(target.bind(...values));
              }
            : Reflect.get(target, name),
      });
    DB = { prepare: (sql: string) => spy(real.prepare(sql)) } as unknown as D1Database;
    await get('/v1/anime/1');
    expect((await friends('alice')).status).toBe(200);

    expect(keys).toContain('user:alice:friends');
    expect(keys).not.toContain(PROFILE_BLOCK_KEY);
  });
});
