/**
 * The key a client's requests are counted under by the rate limiter.
 *
 * An IPv4 address is its own key. An IPv6 client is counted by its /64, the network a single
 * connection is given: that prefix is to IPv6 what one address is to IPv4. People behind the same /64
 * share a budget, as people behind the same IPv4 address always did. An IPv4 address written in IPv6
 * form (`::ffff:a.b.c.d`) counts as that IPv4 address.
 */
export function rateLimitKey(address: string | undefined): string {
  if (!address) return 'unknown';
  if (!address.includes(':')) return address;
  const groups = ipv6Groups(address);
  // Cloudflare writes this header, so an address that does not parse is not expected; counting it as
  // written keeps it limited.
  if (!groups) return address;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff)
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`;
}

/** The eight 16-bit groups of an IPv6 address, or `null` when it is not one. */
function ipv6Groups(address: string): number[] | null {
  // The last two groups may be written as an IPv4 address.
  const octets =
    address
      .match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
      ?.slice(1)
      .map(Number) ?? [];
  if (octets.some((octet) => octet > 255)) return null;
  const text = address.replace(/\d+\.\d+\.\d+\.\d+$/, () =>
    [octets[0] * 256 + octets[1], octets[2] * 256 + octets[3]].map((group) => group.toString(16)).join(':'),
  );
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const [head, tail] = [halves[0], halves[1] ?? ''].map((half) => (half ? half.split(':') : []));
  const missing = 8 - head.length - tail.length;
  // `::` stands for at least one group; without it all eight are written out.
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/i.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}
