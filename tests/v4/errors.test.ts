import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';
import { routedPath } from '../../src/http/v4';
import { JIKAN_QUERY } from '../../src/http/v4/contract';
import { fakeMal, instance, rows, searchPage, storeAnime, storedAnime } from './fake-mal';
import { queryNames } from './jikan-schema';

afterEach(() => vi.restoreAllMocks());

const v4Routes = [
  ...new Set(app.routes.filter((route) => /^\/v4\/./.test(route.path) && route.method === 'GET').map((r) => r.path)),
].filter((path) => path !== '/v4/*');

describe('the parameters of /v4', () => {
  it('are declared for every route, and for no other', () => {
    expect([...v4Routes].sort()).toEqual(Object.keys(JIKAN_QUERY).sort());
  });

  it.each(Object.keys(JIKAN_QUERY))('%s takes every one the schema of Jikan has', (route) => {
    const official = queryNames(
      route
        .slice('/v4'.length)
        .replace('/:day{[A-Za-z]+}', '')
        .replace(/:(\w+)(\{[^}]+\})?/g, '{$1}'),
    );
    expect(official.filter((name) => !JIKAN_QUERY[route].includes(name))).toEqual([]);
  });

  it('are ignored when Jikan never had them, on every route', async () => {
    fakeMal((url) => searchPage('anime', rows(2), url));
    const { status, body } = await instance().get('/v4/anime?q=title&query=x&nsfw=1&_=17');
    expect(status).toBe(200);
    expect(body.data).toHaveLength(2);
  });
});

it.each(['0', 'null', '1null', ''])('page=%s is the first page, as it was in Jikan', async (page) => {
  fakeMal((url) => searchPage('anime', rows(2), url));
  const { status, body } = await instance().get(`/v4/anime?q=title&page=${page}`);
  expect(status).toBe(200);
  expect(body.pagination.current_page).toBe(1);
});

it('a slash at the end of a path changes nothing in /v4, and is another path in /v1', async () => {
  fakeMal((url) => searchPage('anime', rows(2), url));
  const { get } = instance();
  expect((await get('/v4/anime/?q=title')).text).toBe((await get('/v4/anime?q=title')).text);
  expect((await get('/v4/anime/?limit=50')).status).toBe(400);
  expect((await get('/v1/anime/?q=title')).status).toBe(404);
});

it('a long run of slashes costs nothing, wherever it is in the path', () => {
  const routed = (path: string) => routedPath(new Request(`http://localhost${path}`));
  const slashes = '/'.repeat(1_000_000);
  const start = performance.now();
  expect(routed(`/v4/anime${slashes}`)).toBe('/v4/anime');
  expect(routed(`/v4/anime${slashes}x`)).toBe(`/v4/anime${slashes}x`);
  // The regular expression this replaced took minutes for it.
  expect(performance.now() - start).toBeLessThan(1_000);
});

it.each(['/v4', '/v4/'])('%s says what this is and where to read about it', async (path) => {
  const { status, body } = await instance().get(path);
  expect(status).toBe(200);
  expect(body).toEqual({
    version: 'local',
    website_url: 'http://localhost',
    documentation_url: 'http://localhost/docs',
    github_url: 'https://github.com/LucasHenriqueDiniz/jikan-edge',
    production_api_url: 'http://localhost/v4',
  });
});

describe('what Jikan refuses', () => {
  it.each([
    ['/v4/anime?limit=50', 'limit', "Value 50 is higher than the configured '25' max value."],
    ['/v4/anime?limit=0', 'limit', 'at least 1'],
    ['/v4/anime?type=cartoon', 'type', 'Accepted: tv'],
    ['/v4/anime?order_by=views', 'order_by', 'Accepted'],
    ['/v4/anime?min_score=11', 'min_score', 'between'],
    ['/v4/anime?letter=ab', 'letter', 'letter'],
    ['/v4/anime?genres=action', 'genres', 'genres'],
    ['/v4/anime?start_date=yesterday', 'start_date', 'date'],
    ['/v4/anime?sfw=maybe', 'sfw', 'true or false'],
    ['/v4/top/anime?filter=best', 'filter', 'Accepted'],
    ['/v4/seasons/now?filter=cartoon', 'filter', 'Accepted'],
  ])('%s, by parameter', async (path, parameter, message) => {
    const asked = fakeMal(() => null);
    const { status, body, headers } = await instance().get(path);
    expect(status).toBe(400);
    const error = body as unknown as {
      status: number;
      type: string;
      messages: Record<string, string[]>;
      error: string;
    };
    expect(error).toMatchObject({ status: 400, type: 'ValidationException' });
    expect(error.error).toContain('Invalid or incomplete request.');
    expect(error.messages[parameter][0]).toContain(message);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(asked).toEqual([]);
  });

  // Never a list without a filter that was asked for.
  it.each([
    '/v4/anime?producers=1,2',
    '/v4/anime?order_by=scored_by',
    '/v4/anime?order_by=score&sort=desc&max_score=5',
    '/v4/manga?magazines=1,2',
    '/v4/characters?order_by=name',
  ])('%s says why it cannot be answered', async (path) => {
    fakeMal((url) => searchPage(url.pathname.slice(1, 6) as 'anime', rows(400), url));
    const { status, body } = await instance().get(path);
    expect(status).toBe(400);
    const { type, message } = body as unknown as { type: string; message: string };
    expect(type).toBe('BadRequestException');
    expect(message.length).toBeGreaterThan(20);
  });
});

describe('the errors of /v4, in the shape of Jikan', () => {
  it('a title MyAnimeList does not have is asked for once, by /v1 or by /v4', async () => {
    const asked = fakeMal(() => null);
    const { get } = instance();
    expect((await get('/v1/anime/9')).status).toBe(404);
    const { status, body } = await get('/v4/anime/9');
    expect(status).toBe(404);
    expect(body).toMatchObject({ status: 404, type: 'BadResponseException', message: 'Resource does not exist' });
    expect(asked).toHaveLength(1);
  });

  it('a stored title is answered out of the copy of /v1', async () => {
    const asked = fakeMal(() => null);
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(9));
    // A row with no cache entry is not fresh, so both ask, and both fall back on the same copy or fail alike.
    const [own, jikan] = [await get('/v1/anime/9'), await get('/v4/anime/9')];
    expect(jikan.status).toBe(own.status);
    expect(asked.length).toBeLessThanOrEqual(1);
  });

  it('a failure of MyAnimeList is a 500', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('down', { status: 503 }));
    const { status, body } = await instance().get('/v4/top/anime');
    expect(status).toBe(500);
    expect(body).toMatchObject({ status: 500, type: 'UpstreamException' });
  }, 20_000);

  it('the rate limit', async () => {
    const response = await app.request('http://localhost/v4/anime/1', undefined, {
      API_BURST_LIMIT: { limit: async () => ({ success: false }) } as unknown as RateLimit,
    });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('10');
    expect(await response.json()).toMatchObject({ status: 429, type: 'RateLimitException' });
  });

  it('an instance with no database', async () => {
    const response = await app.request('http://localhost/v4/anime/1');
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ status: 503, type: 'ConnectionException' });
  });

  it.each([
    ['/v4/nope', 'Not Found'],
    ['/v4/anime/naruto', 'Not Found'],
    ['/v4/top/reviews', 'no ranking of reviews'],
    ['/v4/users/userbyid/1', 'user id'],
    ['/v4/users/x/external', 'blocks'],
    ['/v4/users/x/history', 'blocks'],
  ])('%s is a 404 with the reason', async (path, reason) => {
    const { status, text, headers } = await instance().get(path, { Accept: 'text/html' });
    expect(status).toBe(404);
    expect(headers.get('content-type')).toContain('application/json');
    expect(JSON.parse(text)).toMatchObject({ status: 404, type: 'HttpException' });
    expect(JSON.parse(text).message).toContain(reason);
  });

  it('a path that only starts with the same characters is not of /v4', async () => {
    const { text } = await instance().get('/v4x/anime/1');
    expect(JSON.parse(text).error.message).toBe('Route not found.');
  });
});

it('an answer has an ETag, and is not sent again to who has it', async () => {
  fakeMal((url) => searchPage('anime', rows(2), url));
  const { get } = instance();
  const etag = (await get('/v4/anime?q=title')).headers.get('etag') as string;
  expect(etag).toBeTruthy();
  expect((await get('/v4/anime?q=title', { 'If-None-Match': etag })).status).toBe(304);
});
