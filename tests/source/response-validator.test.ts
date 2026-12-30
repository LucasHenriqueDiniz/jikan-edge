import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifyHtml } from '../../src/source/response-validator';

const metadata = {
  url: 'https://myanimelist.net/profile/a',
  status: 200,
  contentType: 'text/html; charset=UTF-8',
  durationMs: 1,
  sizeBytes: 600,
};
const validBody = `<html><body>${'valid profile '.repeat(60)} Profile Anime Stats</body></html>`;

// This module is the only thing standing between "we trust this response" and "we don't" for every
// one of the 96 routes — every kind classifyHtml can return needs its own test, not just the two
// (challenge page, 404) it had before.
describe('response validator', () => {
  it('rejects challenge pages even with 200', () =>
    expect(classifyHtml(readFileSync('tests/fixtures/users/suspicious.html', 'utf8'), metadata).kind).toBe(
      'suspicious',
    ));

  // What MyAnimeList answered a Worker on Cloudflare for /profile/<name> and /animelist/<name> from
  // 2026-12-07: a 202 with `x-amzn-waf-action: challenge`. Before the marker it fell through to the
  // required-marker check and was logged as parser drift.
  it("names AWS WAF's challenge page a challenge, not a missing structure", () => {
    const body = readFileSync('tests/fixtures/users/aws-waf-challenge.html', 'utf8');
    expect(classifyHtml(body, { ...metadata, status: 202, sizeBytes: 2255 }, ['Profile', 'Anime Stats'])).toEqual({
      kind: 'suspicious',
      reason: 'challenge_or_login',
      metadata: { ...metadata, status: 202, sizeBytes: 2255 },
    });
  });

  it('reads the block phrases anywhere but on a page with a title MyAnimeList wrote', () => {
    const page = (title: string, body = '') =>
      `<html><head><title>\n${title}\n</title></head><body>${body}${' '.repeat(600)}</body></html>`;
    const kind = (body: string) => classifyHtml(body, metadata).kind;
    expect(kind(page('Access denied | myanimelist.net used Cloudflare to restrict access'))).toBe('suspicious');
    expect(kind(page('Just a moment...'))).toBe('suspicious');
    expect(kind(page('Error', '<h1>Access Denied</h1>'))).toBe('suspicious');
    expect(kind(page('Search Manga - MyAnimeList.net', 'value="just a moment" Access Denied'))).toBe('success');
    expect(kind(page('Just a Moment | Manga - MyAnimeList.net'))).toBe('success');
    // What anybody can write in the text of their own profile.
    const about = 'window.gokuProps = 1 cf-chl challenge-platform';
    expect(kind(page("tester's Profile - MyAnimeList.net", about))).toBe('success');
    expect(kind(page('', about))).toBe('suspicious');
  });

  it('keeps a restricted-club notice to club pages', () => {
    const body = `<div class="badresult">No access</div>${'<p>page</p>'.repeat(60)}`;
    const club = { ...metadata, url: 'https://myanimelist.net/clubs.php?id=1&action=view&t=members' };
    expect(classifyHtml(body, club)).toMatchObject({ kind: 'private', reason: 'restricted_club' });
    expect(classifyHtml(body, metadata).kind).toBe('success');
  });

  it('classifies missing profiles', () =>
    expect(classifyHtml('', { ...metadata, status: 404 }).kind).toBe('not_found'));

  it('classifies a rate-limited response', () => {
    expect(classifyHtml('', { ...metadata, status: 429 }).kind).toBe('rate_limited');
  });

  it('classifies unauthorized and forbidden as private, the same as MAL hiding a profile', () => {
    expect(classifyHtml('', { ...metadata, status: 401 }).kind).toBe('private');
    expect(classifyHtml('', { ...metadata, status: 403 }).kind).toBe('private');
  });

  it('classifies a network-level failure with no status as an upstream error', () => {
    expect(classifyHtml('', { ...metadata, status: null }).kind).toBe('upstream_error');
  });

  it('classifies a 5xx as an upstream error, not suspicious', () => {
    expect(classifyHtml('', { ...metadata, status: 500 }).kind).toBe('upstream_error');
    expect(classifyHtml('', { ...metadata, status: 503 }).kind).toBe('upstream_error');
  });

  it('classifies a status outside 2xx/404/429/401/403/5xx as an upstream error', () => {
    expect(classifyHtml('', { ...metadata, status: 100 }).kind).toBe('upstream_error');
  });

  it('rejects a non-HTML content type even on a 200 with a plausible body', () => {
    const result = classifyHtml(validBody, { ...metadata, contentType: 'application/json' });
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'unexpected_content_type' });
  });

  it('rejects a body too short to be a real page', () => {
    const result = classifyHtml('too short', metadata);
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'document_too_small' });
  });

  it('rejects a response missing a marker the caller said this page must have', () => {
    const result = classifyHtml(validBody, metadata, ['Something Not On This Page']);
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'required_structure_missing' });
  });

  it('accepts a plausible HTML response that has every required marker', () => {
    const result = classifyHtml(validBody, metadata, ['Profile', 'Anime Stats']);
    expect(result.kind).toBe('success');
    if (result.kind === 'success') expect(result.value).toBe(validBody);
  });
});

// MAL's page for a character id that does not exist is a 200 (fetched 2026-10-11). Left to the
// marker check it was `suspicious`, so the caller got a 502 for an id that simply does not exist.
describe('an invalid-id page', () => {
  const invalid = readFileSync('tests/fixtures/characters/detail-invalid-id-real.html', 'utf8');

  it('is not_found, even though the page is a 200 without the required marker', () => {
    const result = classifyHtml(invalid, { ...metadata, sizeBytes: invalid.length }, ['title-name']);
    expect(result.kind).toBe('not_found');
  });

  it('does not swallow a real character page', () => {
    const real = readFileSync('tests/fixtures/characters/detail-luffy-real.html', 'utf8');
    expect(classifyHtml(real, { ...metadata, sizeBytes: real.length }, ['title-name']).kind).toBe('success');
  });
});

// User search answers an offset past its window with a 400. It stays an upstream error, but named, so
// the service can tell it apart without reading the status code and the client knows not to retry it.
describe('a 400', () => {
  it('is an upstream error with the bad_request reason', () => {
    expect(classifyHtml(validBody, { ...metadata, status: 400 })).toMatchObject({
      kind: 'upstream_error',
      reason: 'bad_request',
    });
  });
});
