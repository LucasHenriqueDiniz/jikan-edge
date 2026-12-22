import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { rateLimitKey } from '../../src/http/rate-limit-key';

describe('rateLimitKey', () => {
  it.each([
    ['an IPv4 address as it is', '203.0.113.7', '203.0.113.7'],
    ['a full IPv6 address by its /64', '2001:0db8:00a1:0002:1111:2222:3333:4444', '2001:db8:a1:2::/64'],
    ['a compressed IPv6 address by the same /64', '2001:db8:a1:2::1', '2001:db8:a1:2::/64'],
    ['a prefix that is itself compressed', '2001:db8::1', '2001:db8:0:0::/64'],
    ['upper case like lower case', '2001:DB8:A1:2::ABCD', '2001:db8:a1:2::/64'],
    ['a trailing ::', '2001:db8:a1:2::', '2001:db8:a1:2::/64'],
    ['a leading ::', '::1', '0:0:0:0::/64'],
    ['an IPv4-mapped address as the IPv4 one', '::ffff:203.0.113.7', '203.0.113.7'],
    ['an IPv4-mapped address in hex as the IPv4 one', '::ffff:cb00:7107', '203.0.113.7'],
    ['an IPv4-mapped address written out as the IPv4 one', '0:0:0:0:0:FFFF:203.0.113.7', '203.0.113.7'],
    ['a missing address under one shared key', undefined, 'unknown'],
  ])('counts %s', (_case, address, key) => {
    expect(rateLimitKey(address)).toBe(key);
  });

  it('keeps neighbouring /64 networks apart', () => {
    expect(rateLimitKey('2001:db8:a1:2::1')).not.toBe(rateLimitKey('2001:db8:a1:3::1'));
  });

  it.each([
    '1:2:3',
    '1::2::3',
    '2001:db8::xyz',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4::5:6:7:8',
    '::ffff:999.0.113.7',
    '::ffff:1.999.1.1',
  ])('counts %s, which is not an address, as written', (address) => {
    expect(rateLimitKey(address)).toBe(address);
  });
});

describe('the rate limiter', () => {
  it('gives both windows the client key', async () => {
    const keys: string[] = [];
    const limiter = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: true };
      },
    };
    const env = { API_BURST_LIMIT: limiter, API_RATE_LIMIT: limiter };
    for (const address of ['2001:db8:a1:2::1', '2001:db8:a1:2:ffff::9', '203.0.113.7'])
      await app.request('http://localhost/nope', { headers: { 'CF-Connecting-IP': address } }, env);

    expect(keys).toEqual([
      '2001:db8:a1:2::/64',
      '2001:db8:a1:2::/64',
      '2001:db8:a1:2::/64',
      '2001:db8:a1:2::/64',
      '203.0.113.7',
      '203.0.113.7',
    ]);
  });
});
