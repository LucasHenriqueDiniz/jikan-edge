import { describe, expect, it } from 'vitest';
import app from '../../src/app';

type ErrorBody = { error: { code: string; message: string; requestId: string } };

async function get(path: string) {
  const response = await app.request(`http://localhost${path}`);
  return { response, body: (await response.json()) as ErrorBody };
}

// `/v4/*` drew ~17.1k requests a day (2026-11-10 to 16), all answered a bare `Route not found.`:
// Jikan clients pointed at this host, told nothing about where the route lives or why it will not
// parse as Jikan's.
describe('a Jikan v4 path', () => {
  it('answers 404 with the /v1 path and the migration guide', async () => {
    const { response, body } = await get('/v4/anime/1');

    expect(response.status).toBe(404);
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.message).toContain('not a drop-in replacement for Jikan v4');
    expect(body.error.message).toContain('(try /v1/anime/1)');
    expect(body.error.message).toContain('http://localhost/#migrate');
    // Whoever still calls a Jikan path may not know that the public Jikan API is gone.
    expect(body.error.message).toContain('(api.jikan.moe) was shut down on 1 October 2026');
    expect(body.error.message).toContain('http://localhost/jikan-api-alternative ');
    expect(body.error.requestId).toBe(response.headers.get('x-request-id'));
  });

  it('covers the bare prefix too', async () => {
    const { body } = await get('/v4');
    expect(body.error.message).toContain('(try /v1)');
  });

  it('is told apart from a path that only starts with the same characters', async () => {
    const { body } = await get('/v4x/anime/1');
    expect(body.error.message).toBe('Route not found.');
  });
});

describe('a path no route answers', () => {
  it('says Route not found, and is marked as an error that nothing may cache', async () => {
    const { response, body } = await get('/nope');

    expect(response.status).toBe(404);
    expect(body.error).toMatchObject({ code: 'NOT_FOUND', message: 'Route not found.' });
    expect(response.headers.get('x-cache-status')).toBe('error');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

// A person who follows a broken link gets a page; a program keeps the JSON it always had.
describe('the not-found page of the site', () => {
  const asked: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (url: URL) => {
        asked.push(url.pathname);
        return new Response('<h1>No page at this stop</h1>', { headers: { 'Content-Type': 'text/html' } });
      },
    },
  };
  const browser = { headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } };

  it('answers a browser on an unknown path, still as an uncached 404', async () => {
    const response = await app.request('http://localhost/nope', browser, env);

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-cache-status')).toBe('error');
    expect(await response.text()).toContain('No page at this stop');
    expect(asked).toEqual(['/404']);
  });

  it.each(['/v1/nope', '/v4/anime/1', '/health/nope'])('leaves %s in JSON, even for a browser', async (path) => {
    const response = await app.request(`http://localhost${path}`, browser, env);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it.each(['*/*', 'application/json', ''])('leaves a client that accepts "%s" in JSON', async (accept) => {
    const response = await app.request('http://localhost/nope', { headers: { Accept: accept } }, env);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(((await response.json()) as ErrorBody).error.message).toBe('Route not found.');
  });

  it.each([
    ['fail', async () => Promise.reject(new Error('assets are down'))],
    ['have no such page', async () => new Response('missing', { status: 404 })],
  ])('falls back to JSON when the assets %s', async (_, fetch) => {
    const response = await app.request('http://localhost/nope', browser, { ASSETS: { fetch } });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('falls back to JSON where there are no assets', async () => {
    const response = await app.request('http://localhost/nope', browser);
    expect(response.headers.get('content-type')).toContain('application/json');
  });
});
