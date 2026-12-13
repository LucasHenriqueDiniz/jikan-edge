import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { stubDatabase } from '../helpers/stub-database';

// site/_headers gives the landing pages their security headers, and Cloudflare never applies that
// file to a Worker response, so the API sets its own. Each case below leaves the middleware by a
// different exit: a route, the not-found handler, the preflight and the rate limiter.
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'strict-transport-security': 'max-age=31536000',
};

function expectSecurityAndOpenCors(response: Response) {
  for (const [name, value] of Object.entries(SECURITY)) expect(response.headers.get(name), name).toBe(value);
  expect(response.headers.get('access-control-allow-origin')).toBe('*');
}

describe('security headers on Worker responses', () => {
  it('are on a route answer', async () => {
    const response = await app.request('http://localhost/health', undefined, { DB: stubDatabase('ok') });
    expect(response.status).toBe(200);
    expectSecurityAndOpenCors(response);
  });

  it('are on a route that does not exist', async () => {
    const response = await app.request('http://localhost/v4/anime/1', undefined, { DB: stubDatabase('ok') });
    expect(response.status).toBe(404);
    expectSecurityAndOpenCors(response);
  });

  it('are on a preflight, which returns before the rate limiter and the routes', async () => {
    const env = { DB: stubDatabase('ok') };
    const response = await app.request('http://localhost/v1/watch/episodes', { method: 'OPTIONS' }, env);
    expect(response.status).toBe(204);
    expectSecurityAndOpenCors(response);
  });

  it('are on a rate-limited answer', async () => {
    const response = await app.request('http://localhost/v1/watch/episodes', undefined, {
      DB: stubDatabase('ok'),
      API_BURST_LIMIT: { limit: async () => ({ success: false }) } as unknown as RateLimit,
    });
    expect(response.status).toBe(429);
    expectSecurityAndOpenCors(response);
  });
});
