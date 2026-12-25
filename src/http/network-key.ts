// The name an HTTP library gives itself. A browser says Mozilla, and so do the clients that imitate one.
const LIBRARY = /^(curl|wget|python|aiohttp|httpx|go-http|java|okhttp|axios|node|undici|got|ruby|php|guzzle)[^ ]*/i;

/**
 * What a script that changes address on every request is counted under: its network and the library it calls
 * with. `null` for everybody else, who is counted by address alone (`rateLimitKey`): people behind one provider
 * share neither a budget nor a library, and a request with no network came from inside Cloudflare.
 */
export function networkKey(asn: number | undefined, userAgent: string | undefined): string | null {
  const library = userAgent?.match(LIBRARY)?.[0];
  return asn && library ? `AS${asn} ${library.toLowerCase()}` : null;
}
