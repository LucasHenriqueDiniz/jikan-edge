import type { SourceMetadata, SourceResult } from './source-types';

// `window.gokuProps =` is the configuration of AWS WAF's challenge page (a `202` of about 2 KB that
// MyAnimeList sends instead of profile and list pages fetched from Cloudflare since 2026-12-07). Left
// to the marker check below it was logged as `required_structure_missing`, which reads like parser
// drift. `AwsWafIntegration` alone would not do: the same SDK can sit on an ordinary page.
const suspiciousMarkers = [/cf-chl/i, /challenge-platform/i, /window\.gokuProps\s*=/];

// Two phrases of block pages that are also ordinary words: a search for "just a moment" repeats the
// query in the page, and was refused as a challenge.
const blockPhrases = /access denied|just a moment/i;

// None of them counts on a page whose title ends in `- MyAnimeList.net`, as MyAnimeList's own titles do
// and a block page's does not. Anybody can write a marker in the text of their profile, and one page read
// as a challenge stops every profile page from being asked for (`ProfilePages`).
function isChallenge(body: string): boolean {
  return (
    (blockPhrases.test(body) || suspiciousMarkers.some((marker) => marker.test(body))) &&
    !/<title[^>]*>[^<]*- MyAnimeList\.net\s*<\/title>/i.test(body)
  );
}

// A club closed to the public. Its page is a `418` and its members page a `200`, each with one of
// these notices where the content would be (club 95005, 2026-12-22).
const RESTRICTED_CLUB = /<div class="badresult">\s*(?:This club restricts public user access\.|No access)\s*<\/div>/i;

function isRestrictedClub(body: string, metadata: SourceMetadata): boolean {
  return metadata.url.includes('/clubs.php?') && RESTRICTED_CLUB.test(body);
}

export function classifyHtml(
  body: string,
  metadata: SourceMetadata,
  requiredMarkers: string[] = [],
): SourceResult<string> {
  if (metadata.status === 404) return { kind: 'not_found', metadata };
  if (metadata.status === 429) return { kind: 'rate_limited', metadata };
  if (metadata.status === 401 || metadata.status === 403) return { kind: 'private', metadata };
  // Ahead of the status checks, which read the club page's `418` as an outage.
  if (isRestrictedClub(body, metadata)) return { kind: 'private', reason: 'restricted_club', metadata };
  if (metadata.status === null || metadata.status >= 500) return { kind: 'upstream_error', metadata };
  // MAL refusing the request itself — user search answers an offset past its window this way. Still an
  // upstream error, but a deterministic one, and named so a caller can tell it apart without reading
  // the status code (which the port keeps out of services).
  if (metadata.status === 400) return { kind: 'upstream_error', reason: 'bad_request', metadata };
  if (metadata.status < 200 || metadata.status >= 300) return { kind: 'upstream_error', metadata };
  if (!metadata.contentType?.toLowerCase().includes('text/html'))
    return { kind: 'suspicious', reason: 'unexpected_content_type', metadata };
  if (body.trim().length < 512) return { kind: 'suspicious', reason: 'document_too_small', metadata };
  if (isChallenge(body)) return { kind: 'suspicious', reason: 'challenge_or_login', metadata };
  // MAL's "no such id" page for characters comes back as a 200 — `<h1 class="h1">Invalid</h1>` over
  // `<div class="badresult">Invalid ID provided.</div>` — where the other entities answer 404. Left to
  // the marker check below it failed as `required_structure_missing` and reached the caller as a
  // 502, telling them MAL was misbehaving when the id simply does not exist.
  if (/<div class="badresult">\s*Invalid ID provided\./i.test(body)) return { kind: 'not_found', metadata };
  if (requiredMarkers.some((marker) => !body.includes(marker)))
    return { kind: 'suspicious', reason: 'required_structure_missing', metadata };
  return { kind: 'success', value: body, metadata };
}
