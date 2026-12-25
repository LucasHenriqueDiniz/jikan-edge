import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from '../../src/config/env';
import { MalApiClient } from '../../src/source/mal-api-client';

const config: RuntimeConfig = {
  profileTtlSeconds: 1,
  listTtlSeconds: 1,
  animeTtlSeconds: 1,
  finishedTtlSeconds: 1,
  catalogTtlSeconds: 1,
  sourceTimeoutMs: 1_000,
  maxUpstreamBytes: 100_000,
  malUserAgent: 'test-agent',
};
const CLIENT_ID = 'test-client-id';
const LIST = 'https://api.myanimelist.net/v2/users/Xinil/animelist';

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8', ...headers },
  });
}

function entries(count: number, from = 1) {
  return Array.from({ length: count }, (_, index) => ({
    node: { id: from + index, title: `Title ${from + index}` },
    list_status: { status: 'completed' },
  }));
}

/** A fetcher that answers each call with the next response in line, and records what it was asked. */
function answering(...responses: (Response | Error)[]) {
  const calls: { url: string; headers: Headers; redirect: RequestRedirect | undefined }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), redirect: init?.redirect });
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;
  return { fetcher, calls };
}

afterEach(() => vi.restoreAllMocks());

describe('MalApiClient request', () => {
  it('asks for every entry with list status, the episode count and NSFW titles, with the client id', async () => {
    const { fetcher, calls } = answering(json({ data: entries(2), paging: {} }));
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);

    expect(result).toMatchObject({ kind: 'success', value: { pages: 1, truncated: false } });
    expect(result.kind === 'success' && result.value.items).toHaveLength(2);
    const url = new URL(calls[0].url);
    expect(`${url.origin}${url.pathname}`).toBe(LIST);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      fields: 'list_status,num_episodes',
      limit: '1000',
      nsfw: 'true',
      sort: 'anime_title',
    });
    expect(calls[0].headers.get('X-MAL-CLIENT-ID')).toBe(CLIENT_ID);
    expect(calls[0].headers.get('User-Agent')).toBe('test-agent');
    expect(calls[0].headers.get('Accept')).toBe('application/json');
    expect(calls[0].redirect).toBe('manual');
  });

  it('asks a manga list for the chapter count', async () => {
    const { fetcher, calls } = answering(json({ data: [], paging: {} }));
    await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'manga', 6_000);
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/v2/users/Xinil/mangalist');
    expect(url.searchParams.get('fields')).toBe('list_status,num_chapters');
    expect(url.searchParams.get('sort')).toBe('manga_title');
  });
});

describe('MalApiClient paging', () => {
  it('follows paging.next until the list ends', async () => {
    const second = `${LIST}?offset=1000&fields=list_status%2Cnum_episodes&limit=1000&nsfw=true&sort=anime_title`;
    const { fetcher, calls } = answering(
      json({ data: entries(1_000), paging: { next: second } }),
      json({ data: entries(234, 1_001), paging: { previous: LIST } }),
    );
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);

    expect(calls.map((call) => call.url)).toEqual([calls[0].url, second]);
    expect(calls[1].headers.get('X-MAL-CLIENT-ID')).toBe(CLIENT_ID);
    expect(result).toMatchObject({ kind: 'success', value: { pages: 2, truncated: false } });
    expect(result.kind === 'success' && result.value.items).toHaveLength(1_234);
  });

  it('stops at the entry cap and says the list was cut, instead of passing a prefix off as the list', async () => {
    const { fetcher, calls } = answering(
      json({ data: entries(1_000), paging: { next: `${LIST}?offset=1000` } }),
      json({ data: entries(1_000, 1_001), paging: { next: `${LIST}?offset=2000` } }),
    );
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 2_000);
    expect(calls).toHaveLength(2);
    expect(result).toMatchObject({ kind: 'success', value: { pages: 2, truncated: true } });
  });

  it('never sends the client id to a next page on another host', async () => {
    const { fetcher, calls } = answering(
      json({ data: entries(1_000), paging: { next: 'https://example.com/v2/users/Xinil/animelist?offset=1000' } }),
    );
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'paging_next_not_allowed' });
    expect(calls).toHaveLength(1);
  });

  it('refuses a next page that belongs to another list', async () => {
    for (const next of [
      'https://api.myanimelist.net/v2/users/someone_else/animelist?offset=1000',
      'https://api.myanimelist.net/v2/users/Xinil/mangalist?offset=1000',
      'http://api.myanimelist.net/v2/users/Xinil/animelist?offset=1000',
    ]) {
      const { fetcher, calls } = answering(json({ data: entries(1_000), paging: { next } }));
      const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);
      expect(result).toMatchObject({ kind: 'suspicious', reason: 'paging_next_not_allowed' });
      expect(calls).toHaveLength(1);
    }
  });

  it('follows a next page that names the user in another case', async () => {
    const { fetcher, calls } = answering(
      json({
        data: entries(1_000),
        paging: { next: 'https://api.myanimelist.net/v2/users/xinil/animelist?offset=1000' },
      }),
      json({ data: entries(5, 1_001), paging: {} }),
    );
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);
    expect(result).toMatchObject({ kind: 'success', value: { pages: 2, truncated: false } });
    expect(new URL(calls[1].url).pathname).toBe('/v2/users/xinil/animelist');
  });

  // Every page must ask for what the first one asked for, or the rest of the list would come back
  // without its NSFW titles, or without the list status the parser refuses to do without.
  it('puts back the parameters a next page left out, and keeps the ones it set', async () => {
    const { fetcher, calls } = answering(
      json({ data: entries(1_000), paging: { next: `${LIST}?offset=1000&limit=500` } }),
      json({ data: entries(5, 1_001), paging: {} }),
    );
    await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);
    expect(Object.fromEntries(new URL(calls[1].url).searchParams)).toEqual({
      offset: '1000',
      limit: '500',
      fields: 'list_status,num_episodes',
      nsfw: 'true',
      sort: 'anime_title',
    });
  });

  // Six short pages that still point to a seventh say nothing about the list's size: the API is not
  // paging as asked. Read as LIST_TOO_LARGE, a list of 1,200 would answer 501.
  it('refuses pages that run out before the entry cap, instead of calling the list too large', async () => {
    const { fetcher, calls } = answering(
      json({ data: entries(100), paging: { next: `${LIST}?offset=100` } }),
      json({ data: entries(100, 101), paging: { next: `${LIST}?offset=200` } }),
    );
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 2_000);
    expect(calls).toHaveLength(2);
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'too_many_pages' });
  });

  it('refuses a next page that points back at one already read', async () => {
    const page = `${LIST}?offset=1000`;
    const { fetcher } = answering(
      json({ data: entries(1_000), paging: { next: page } }),
      json({ data: entries(1_000, 1_001), paging: { next: page } }),
    );
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('Xinil', 'anime', 6_000);
    expect(result).toMatchObject({ kind: 'suspicious', reason: 'paging_loop' });
  });
});

describe('MalApiClient answers', () => {
  it('reads a 403 from the API as a private list and a 404 as a user that does not exist', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const forbidden = answering(json({ message: '', error: 'forbidden' }, 403));
    expect(await new MalApiClient(config, CLIENT_ID, forbidden.fetcher).getUserList('a', 'anime', 6_000)).toMatchObject(
      {
        kind: 'private',
      },
    );
    const missing = answering(json({ message: 'user not found', error: 'not_found' }, 404));
    expect(await new MalApiClient(config, CLIENT_ID, missing.fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'not_found',
    });
  });

  // Measured 2026-12-13: a wrong client id answers 400 `Invalid client id`, from home and from Cloudflare alike.
  it('reads a rejected client id as an upstream error, not as anything about the user, and does not retry it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher, calls } = answering(json({ message: 'Invalid client id', error: 'bad_request' }, 400));
    expect(await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'upstream_error',
      reason: 'bad_request',
    });
    expect(calls).toHaveLength(1);
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual(
      expect.objectContaining({ type: 'official_list_refused', status: 400, message: 'Invalid client id' }),
    );
    const unauthorized = answering(json({ error: 'invalid_token' }, 401));
    expect(
      await new MalApiClient(config, CLIENT_ID, unauthorized.fetcher).getUserList('a', 'anime', 6_000),
    ).toMatchObject({ kind: 'upstream_error', reason: 'unauthorized' });
  });

  // The list pages answer a Worker with this since 2026-12-07; the API did not on 2026-12-13, but if it
  // starts to, the list must fall back rather than read the challenge as an answer.
  it('reads an AWS WAF challenge as suspicious', async () => {
    const challenge = readFileSync('tests/fixtures/users/aws-waf-challenge.html', 'utf8');
    const { fetcher } = answering(
      new Response(challenge, {
        status: 202,
        headers: { 'content-type': 'text/html; charset=UTF-8', 'x-amzn-waf-action': 'challenge' },
      }),
    );
    expect(await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'suspicious',
      reason: 'challenge_or_login',
    });
  });

  // A WAF *block* answers 403 too. Read as a private list, it would make every user private at once.
  it('never reads a 403 that is not the API speaking as a private list', async () => {
    const { fetcher } = answering(
      new Response('<html><body>Request blocked.</body></html>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      }),
    );
    expect(await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'suspicious',
      reason: 'unexpected_content_type',
    });
  });

  it('reads a 200 that is not a list as suspicious', async () => {
    const html = answering(new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect(await new MalApiClient(config, CLIENT_ID, html.fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'suspicious',
      reason: 'unexpected_content_type',
    });
    const shapeless = answering(json({ items: [] }));
    expect(await new MalApiClient(config, CLIENT_ID, shapeless.fetcher).getUserList('a', 'anime', 6_000)).toMatchObject(
      { kind: 'suspicious', reason: 'unexpected_payload' },
    );
  });

  it('reads a 429 as rate limited', async () => {
    const { fetcher } = answering(json({ error: 'too_many_requests' }, 429));
    expect(await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'rate_limited',
    });
  });

  it('refuses a page larger than the upstream size ceiling', async () => {
    const { fetcher } = answering(json({ data: entries(2_000), paging: {} }));
    const small = { ...config, maxUpstreamBytes: 1_000 };
    expect(await new MalApiClient(small, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'suspicious',
      reason: 'document_too_large',
    });
  });
});

describe('MalApiClient retry', () => {
  it('retries a server error once and returns what the retry got', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher, calls } = answering(json({ error: 'internal' }, 503), json({ data: entries(3), paging: {} }));
    const result = await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000);
    expect(calls).toHaveLength(2);
    expect(result.kind).toBe('success');
  });

  it('gives up after one retry of a network failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher, calls } = answering(
      new TypeError('Network connection lost.'),
      new TypeError('Network connection lost.'),
    );
    expect(await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000)).toMatchObject({
      kind: 'upstream_error',
      reason: 'fetch_failed',
    });
    expect(calls).toHaveLength(2);
  });

  it('does not retry a private list', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher, calls } = answering(json({ message: '', error: 'forbidden' }, 403));
    await new MalApiClient(config, CLIENT_ID, fetcher).getUserList('a', 'anime', 6_000);
    expect(calls).toHaveLength(1);
  });
});
