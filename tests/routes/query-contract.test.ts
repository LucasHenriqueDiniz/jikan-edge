import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isJikanPath } from '../../src/http/v4';
import app from '../../src/app';
import type { Env } from '../../src/config/env';
import { QUERY_CONTRACT, UNSUPPORTED_ON_ROUTE, UNSUPPORTED_PARAMS } from '../../src/http/query-contract';
import { stubDatabase } from '../helpers/stub-database';

const env = { DB: stubDatabase('ok') } as Partial<Env>;
const call = (path: string) => app.request(`http://localhost${path}`, undefined, env);
const body = async (response: Response) => (await response.json()) as { error?: { code: string; message: string } };

describe('query contract coverage', () => {
  // The guard is only as good as the table behind it, and a route added without an entry would be
  // silently unguarded — back to accepting anything. Enumerating the router is the only way to keep
  // the two in step without a catch-all, which Hono's ordered composition rules out.
  it('has an entry for every registered GET route', () => {
    const registered = [...new Set(app.routes.filter((route) => route.method === 'GET').map((route) => route.path))];
    // `/v4` takes Jikan's parameters by Jikan's rules, in a table of its own: tests/v4/errors.test.ts.
    const missing = registered.filter((path) => !isJikanPath(path) && !(path in QUERY_CONTRACT));
    expect(missing).toEqual([]);
  });

  it('has no entry for a route that no longer exists', () => {
    const registered = new Set(app.routes.filter((route) => route.method === 'GET').map((route) => route.path));
    expect(Object.keys(QUERY_CONTRACT).filter((path) => !registered.has(path))).toEqual([]);
  });

  // These messages exist to hand the caller a way forward, so a substitute that is itself refused
  // is worse than none: it costs a second request to arrive at the same 400. `sfw` shipped for
  // weeks recommending `genres_exclude`, which had its own entry in this very table.
  it('never recommends a parameter that is itself refused', () => {
    const refused = new Set(Object.keys(UNSUPPORTED_PARAMS));
    const deadEnds = Object.entries(UNSUPPORTED_PARAMS).flatMap(([name, message]) =>
      [...message.matchAll(/"([^"]+)"/g)]
        .map((quoted) => quoted[1])
        .filter((token) => token !== name && refused.has(token))
        .map((token) => `${name} -> ${token}`),
    );
    expect(deadEnds).toEqual([]);
  });

  it('refuses nothing on a route that is not served, or that takes the parameter', () => {
    const wrong = Object.entries(UNSUPPORTED_ON_ROUTE).flatMap(([path, refused]) =>
      Object.keys(refused)
        .filter((name) => !QUERY_CONTRACT[path] || QUERY_CONTRACT[path].includes(name))
        .map((name) => `${path} ${name}`),
    );
    expect(wrong).toEqual([]);
  });

  it('never recommends a parameter that is refused on the same route', () => {
    const deadEnds = Object.entries(UNSUPPORTED_ON_ROUTE).flatMap(([path, refused]) =>
      Object.entries(refused).flatMap(([name, message]) =>
        [...message.matchAll(/"([^"]+)"/g)]
          .map((quoted) => quoted[1])
          .filter((token) => token !== name && (token in refused || token in UNSUPPORTED_PARAMS))
          .map((token) => `${path} ${name} -> ${token}`),
      ),
    );
    expect(deadEnds).toEqual([]);
  });

  // The README tells someone porting from Jikan which of its parameters are refused, and where.
  it('is what the README lists', () => {
    const section = readFileSync('README.md', 'utf8').split('### Unknown parameters are refused')[1].split('\n### ')[0];
    const names = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    const listed: Record<string, string[]> = {};
    for (const [, routes, refused] of section.matchAll(/^\| (`\/v1.*?) \| (.*?) \|$/gm))
      for (const route of names(routes)) listed[route] = names(refused).sort();
    const inCode = Object.entries(UNSUPPORTED_ON_ROUTE).map(([path, refused]) => [path, Object.keys(refused).sort()]);
    expect(listed).toEqual(Object.fromEntries(inCode));
    for (const name of Object.keys(UNSUPPORTED_PARAMS)) expect(section).toContain(`\`${name}\``);
  });
});

describe('query guard', () => {
  it('lets a parameter the route declares through', async () => {
    expect((await call('/v1/anime?q=cowboy')).status).not.toBe(400);
  });

  it('refuses a parameter the route does not know, and says what it does take', async () => {
    const response = await call('/v1/anime?bogus=1');
    expect(response.status).toBe(400);
    const { error } = await body(response);
    expect(error?.code).toBe('UNKNOWN_PARAMETER');
    expect(error?.message).toContain('order_by');
  });

  // The whole point of the split: someone porting from Jikan has to be able to tell a typo apart
  // from a feature this API deliberately does not have.
  it('tells an unsupported Jikan parameter apart from an unknown one, and explains why', async () => {
    const { error } = await body(await call('/v1/top/anime?max_score=5'));
    expect(error?.code).toBe('UNSUPPORTED_PARAMETER');
    expect(error?.message).toContain('/v1/anime');
  });

  it('takes from a search what it refuses elsewhere, saying where it works', async () => {
    for (const query of ['sfw', 'genres_exclude=12', 'producers=569', 'order_by=popularity'])
      expect((await call(`/v1/anime?${query}`)).status, query).not.toBe(400);
    for (const path of ['/v1/top/anime?sfw', '/v1/manga?q=a&producers=1', '/v1/seasons/now?genres_exclude=12']) {
      const { error } = await body(await call(path));
      expect(error?.code, path).toBe('UNSUPPORTED_PARAMETER');
      expect(error?.message, path).toContain('/v1/anime');
    }
  });

  it('takes limit from the searches, the rankings and the user lists, and refuses it elsewhere', async () => {
    const lists = ['/v1/anime?q=a&', '/v1/manga?q=a&', '/v1/characters?q=a&', '/v1/people?q=a&'];
    const rankings = ['anime', 'manga', 'characters', 'people'].map((name) => `/v1/top/${name}?`);
    for (const path of [...lists, ...rankings, '/v1/users/Xinil/animelist?'])
      expect((await call(`${path}limit=5`)).status, path).not.toBe(400);
    for (const path of ['/v1/seasons/now?', '/v1/reviews/anime?', '/v1/anime/1/episodes?', '/v1/users?q=xinil&'])
      expect((await body(await call(`${path}limit=5`))).error?.code, path).toBe('UNSUPPORTED_PARAMETER');
  });

  it('refuses a limit past one MyAnimeList page, and a type a ranking has no tab for', async () => {
    for (const query of ['limit=0', 'limit=51', 'limit=2.5', 'limit=x'])
      expect((await body(await call(`/v1/top/anime?${query}`))).error?.code, query).toBe('INVALID_LIMIT');
    for (const path of ['/v1/top/anime?type=music', '/v1/top/anime?type=tv,bogus', '/v1/top/manga?type=tv'])
      expect((await body(await call(path))).error?.code, path).toBe('INVALID_FILTER');
  });

  it('refuses a bad page instead of quietly serving page 1', async () => {
    for (const page of ['0', 'abc', '-1', '999999']) {
      expect((await body(await call(`/v1/top/anime?page=${page}`))).error?.code).toBe('INVALID_PAGE');
    }
  });

  // MAL ignores an unrecognised ranking tab and serves the unfiltered list with a 200, so passing
  // the value straight through would answer 200 with the wrong data. And the two media genuinely
  // differ: topmanga.php has no publishing or upcoming tab.
  it('accepts the top filters each medium actually honours, and refuses the rest', async () => {
    expect((await call('/v1/top/anime?filter=airing')).status).not.toBe(400);
    expect((await call('/v1/top/manga?filter=bypopularity')).status).not.toBe(400);

    const bogus = await body(await call('/v1/top/anime?filter=bogus'));
    expect(bogus.error?.code).toBe('INVALID_FILTER');
    expect(bogus.error?.message).toContain('airing');

    // Valid for anime, silently ignored by MAL for manga — so it is refused rather than honoured.
    const wrongMedium = await body(await call('/v1/top/manga?filter=upcoming'));
    expect(wrongMedium.error?.code).toBe('INVALID_FILTER');
    expect(wrongMedium.error?.message).toBe('"filter" must be one of: bypopularity, favorite.');
  });

  // Jikan's own names, from its OpenAPI file. They were reported as typos until 2026-12-22.
  it.each([
    ['/v1/top/anime?rating=g', 'rating'],
    ['/v1/seasons/now?filter=tv', 'filter'],
    ['/v1/seasons/2026/fall?page=2', 'page'],
    ['/v1/seasons/upcoming?page=2', 'page'],
    ['/v1/schedules?page=2', 'page'],
    ['/v1/users/Xinil/animelist?status=completed', 'status'],
    ['/v1/users/Xinil/mangalist?status=completed', 'status'],
    ['/v1/characters?q=spike&order_by=favorites', 'order_by'],
    ['/v1/people?q=seki&letter=S', 'letter'],
    ['/v1/producers?page=2', 'page'],
    ['/v1/magazines?sort=asc', 'sort'],
    ['/v1/clubs?q=naruto', 'q'],
    ['/v1/clubs?category=anime', 'category'],
    ['/v1/users?q=xinil&gender=female', 'gender'],
    ['/v1/users?q=xinil&location=x', 'location'],
    ['/v1/users?q=xinil&minAge=18', 'minAge'],
    ['/v1/users?q=xinil&maxAge=30', 'maxAge'],
    ['/v1/anime/1/forum?filter=episode', 'filter'],
    ['/v1/manga/1/forum?filter=episode', 'filter'],
    ['/v1/users/Xinil/friends?page=2', 'page'],
    ['/v1/users/Xinil/reviews?page=2', 'page'],
    ['/v1/users/Xinil/recommendations?page=2', 'page'],
    ['/v1/users/Xinil/clubs?page=2', 'page'],
  ])('says %s is unsupported, with a reason', async (path, name) => {
    const response = await call(path);
    expect(response.status).toBe(400);
    const { error } = await body(response);
    expect(error?.code).toBe('UNSUPPORTED_PARAMETER');
    expect(error?.message).toMatch(new RegExp(`^"${name}" is not supported on this route\\. Not \\w+`));
  });

  it('still calls the same name a typo on a route where Jikan has no such parameter', async () => {
    expect((await body(await call('/v1/anime/1?type=movie'))).error?.code).toBe('UNKNOWN_PARAMETER');
  });

  // `constructor` was found in the table of reasons, and the message carried a function's source.
  it.each(['constructor', '__proto__', 'toString'])('calls %s a typo, on any route', async (name) => {
    for (const path of ['/v1/anime?q=naruto&', '/v1/clubs?', '/health?']) {
      const { error } = await body(await call(`${path}${name}=1`));
      expect(error?.code).toBe('UNKNOWN_PARAMETER');
      expect(error?.message).toContain(`"${name}" is not a parameter of this route`);
    }
  });

  it('answers 400 to the invalid values that used to drop the filter', async () => {
    for (const query of [
      'q=naruto&start_date=2020-02-30',
      'q=naruto&type=constructor',
      'q=naruto&rating=constructor',
      'genres=1abc',
      'genres=1.5',
    ]) {
      const response = await call(`/v1/anime?${query}`);
      expect(response.status).toBe(400);
      expect((await body(response)).error?.code).toBe('INVALID_FILTER');
    }
  });

  it('guards routes that take nothing at all', async () => {
    const { error } = await body(await call('/v1/anime/1/themes?filter=bogus'));
    expect(error?.code).toBe('UNKNOWN_PARAMETER');
    expect(error?.message).toContain('takes none');
  });
});
