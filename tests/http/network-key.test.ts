import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';
import { networkKey } from '../../src/http/network-key';

describe('networkKey', () => {
  it('joins the network and the library with its version', () => {
    expect(networkKey(200373, 'curl/7.88.1')).toBe('AS200373 curl/7.88.1');
    expect(networkKey(16509, 'axios/1.7.2 (something)')).toBe('AS16509 axios/1.7.2');
  });

  it.each([
    ['a browser', 5483, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'],
    ['an app that names itself', 16509, 'WeebProfile/1.0'],
    ['no user agent', 16509, undefined],
    ['a service binding, which has no network', undefined, 'node'],
  ])('leaves %s to the limit by address', (_who, asn, userAgent) => {
    expect(networkKey(asn, userAgent)).toBeNull();
  });
});

describe('the limit by network', () => {
  afterEach(() => vi.restoreAllMocks());

  const call = (userAgent: string, limit: (options: { key: string }) => Promise<{ success: boolean }>) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const request = new Request('http://localhost/nope', { headers: { 'User-Agent': userAgent } });
    Object.defineProperty(request, 'cf', { value: { asn: 200373 } });
    return app.request(request, undefined, { NETWORK_RATE_LIMIT: { limit } });
  };

  it('refuses a library over it with 429 and Retry-After', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const response = await call('curl/7.88.1', limit);
    expect(limit).toHaveBeenCalledWith({ key: 'AS200373 curl/7.88.1' });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
  });

  it('does not count a browser', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    expect((await call('Mozilla/5.0', limit)).status).toBe(404);
    expect(limit).not.toHaveBeenCalled();
  });
});
