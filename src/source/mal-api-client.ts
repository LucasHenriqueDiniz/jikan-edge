import type { RuntimeConfig } from '../config/env';
import type { MediaType } from '../domain/list-entry';
import type { SourceMetadata, SourceResult } from '../ports/driven/catalog-source.port';
import type { UserListPages, UserListSource } from '../ports/driven/user-list-source.port';
import { OFFICIAL_API_HOST, OFFICIAL_LIST_PAGE_SIZE, officialListUrl } from './mal-urls';

// Same single retry as MalClient, for the same reason: a dropped connection, not an outage. A list that
// still fails goes back to the list pages, one layer up.
const RETRY_DELAY_MS = 200;

type ListPage = { data: unknown[]; next: string | null };

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/**
 * The next page's URL, `null` at the end of the list, or `undefined` when `paging.next` points anywhere
 * but the same list on the API. The URL comes from MyAnimeList's response, never from a caller, and is
 * still checked: the client id travels with every request it is used for.
 *
 * A parameter of the page just read that `next` leaves out is put back, so a `next` that dropped
 * `nsfw` or `fields` cannot read the rest of the list without its NSFW titles or its list status.
 */
function nextPage(paging: unknown, current: string): string | null | undefined {
  const next = isRecord(paging) ? paging.next : undefined;
  if (next === undefined || next === null) return null;
  if (typeof next !== 'string') return undefined;
  let url: URL;
  try {
    url = new URL(next);
  } catch {
    return undefined;
  }
  const asked = new URL(current);
  // Usernames are ASCII letters, digits, `_` and `-`, and MyAnimeList may echo one in its own case.
  if (
    url.protocol !== 'https:' ||
    url.hostname !== OFFICIAL_API_HOST ||
    url.pathname.toLowerCase() !== asked.pathname.toLowerCase()
  )
    return undefined;
  for (const [name, value] of asked.searchParams)
    if (name !== 'offset' && !url.searchParams.has(name)) url.searchParams.set(name, value);
  return url.toString();
}

/**
 * What one answer of the official API means, in `SourceResult` terms.
 *
 * Measured on 2026-12-13, from a home connection and from a Worker on Cloudflare's network alike: the
 * list endpoints answer JSON — `403 {"error":"forbidden"}` without a client id, `400 {"message":"Invalid
 * client id","error":"bad_request"}` with a wrong one — where the list *pages* answer that Worker with
 * AWS WAF's `202` challenge. A `403` with a client id is a list its owner keeps private. Only
 * MyAnimeList's own JSON errors are read as answers about the user: an HTML page with the same status
 * (a WAF block, a challenge) is `suspicious`, so it can never turn every user into a private one.
 */
function classify(body: string, metadata: SourceMetadata, wafAction: string | null): SourceResult<ListPage> {
  if (wafAction) return { kind: 'suspicious', reason: 'challenge_or_login', metadata };
  const status = metadata.status ?? 0;
  const json = metadata.contentType?.toLowerCase().includes('application/json') ? parseJson(body) : undefined;
  if (status === 200) {
    if (json === undefined) return { kind: 'suspicious', reason: 'unexpected_content_type', metadata };
    if (!isRecord(json) || !Array.isArray(json.data))
      return { kind: 'suspicious', reason: 'unexpected_payload', metadata };
    const next = nextPage(json.paging, metadata.url);
    if (next === undefined) return { kind: 'suspicious', reason: 'paging_next_not_allowed', metadata };
    return { kind: 'success', value: { data: json.data, next }, metadata };
  }
  if (status === 429) return { kind: 'rate_limited', metadata };
  if (status >= 500) return { kind: 'upstream_error', reason: 'server_error', metadata };
  if (!isRecord(json)) return { kind: 'suspicious', reason: 'unexpected_content_type', metadata };
  // Logged with MyAnimeList's own words, so the first 403 in production says whether it was a private
  // list or a client id the API stopped accepting.
  console.warn(
    JSON.stringify({
      type: 'official_list_refused',
      url: metadata.url,
      status,
      error: typeof json.error === 'string' ? json.error : null,
      message: typeof json.message === 'string' ? json.message : null,
    }),
  );
  if (status === 404) return { kind: 'not_found', metadata };
  if (status === 403) return { kind: 'private', metadata };
  if (status === 400) return { kind: 'upstream_error', reason: 'bad_request', metadata };
  if (status === 401) return { kind: 'upstream_error', reason: 'unauthorized', metadata };
  return { kind: 'upstream_error', reason: 'unexpected_status', metadata };
}

/**
 * MyAnimeList's official API v2, for one thing: a user's anime or manga list. Built only when the Worker
 * has a client id (`MAL_CLIENT_ID`); the id goes in `X-MAL-CLIENT-ID`, which is all the API asks for a
 * public list. Pages of 1,000 entries, followed through `paging.next` until the list ends or
 * `maxEntries` is reached.
 */
export class MalApiClient implements UserListSource {
  constructor(
    private readonly config: RuntimeConfig,
    private readonly clientId: string,
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getUserList(username: string, mediaType: MediaType, maxEntries: number): Promise<SourceResult<UserListPages>> {
    const maxPages = Math.max(1, Math.ceil(maxEntries / OFFICIAL_LIST_PAGE_SIZE));
    const items: unknown[] = [];
    const visited = new Set<string>();
    let url: string | null = officialListUrl(username, mediaType);
    let metadata: SourceMetadata = { url, status: null, contentType: null, durationMs: 0, sizeBytes: 0 };
    let pages = 0;
    while (url !== null) {
      // Pages of 1,000 reach `maxEntries` in `maxPages`. Short pages that run out of pages first are not
      // a list too large to store, they are an API not paging as asked: refused, so the list pages run.
      if (pages === maxPages)
        return items.length >= maxEntries
          ? { kind: 'success', value: { items, pages, truncated: true }, metadata }
          : { kind: 'suspicious', reason: 'too_many_pages', metadata };
      // A `next` that points back at a page already read would never end; the cap would stop it, but
      // only after reading the same page again and again.
      if (visited.has(url)) return { kind: 'suspicious', reason: 'paging_loop', metadata };
      visited.add(url);
      const page = await this.page(url);
      if (page.kind !== 'success') return page;
      pages += 1;
      items.push(...page.value.data);
      metadata = page.metadata;
      url = page.value.next;
    }
    return { kind: 'success', value: { items, pages, truncated: false }, metadata };
  }

  private async page(url: string): Promise<SourceResult<ListPage>> {
    const first = await this.attempt(url);
    const transient =
      first.kind === 'timeout' ||
      (first.kind === 'upstream_error' && (first.reason === 'fetch_failed' || first.reason === 'server_error'));
    if (!transient) return first;
    await delay(RETRY_DELAY_MS);
    console.warn(JSON.stringify({ type: 'official_list_retry', url, firstAttemptKind: first.kind }));
    return this.attempt(url);
  }

  private async attempt(url: string): Promise<SourceResult<ListPage>> {
    const startedAt = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.sourceTimeoutMs);
    try {
      const response = await this.fetcher(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': this.config.malUserAgent,
          'X-MAL-CLIENT-ID': this.clientId,
        },
        // The API has no reason to redirect a list request; a redirect is classified, not followed.
        redirect: 'manual',
        signal: controller.signal,
      });
      const contentLength = Number(response.headers.get('content-length') ?? 0);
      const metadata: SourceMetadata = {
        url,
        finalUrl: url,
        status: response.status,
        contentType: response.headers.get('content-type'),
        durationMs: Math.round(performance.now() - startedAt),
        sizeBytes: contentLength,
      };
      if (contentLength > this.config.maxUpstreamBytes)
        return { kind: 'suspicious', reason: 'document_too_large', metadata };
      const body = await response.text();
      metadata.sizeBytes = new TextEncoder().encode(body).byteLength;
      metadata.durationMs = Math.round(performance.now() - startedAt);
      if (metadata.sizeBytes > this.config.maxUpstreamBytes)
        return { kind: 'suspicious', reason: 'document_too_large', metadata };
      return classify(body, metadata, response.headers.get('x-amzn-waf-action'));
    } catch (error) {
      console.warn(
        JSON.stringify({
          type: 'official_list_fetch_failed',
          url,
          error: error instanceof Error ? error.message : 'unknown',
        }),
      );
      return {
        kind: error instanceof DOMException && error.name === 'AbortError' ? 'timeout' : 'upstream_error',
        reason: 'fetch_failed',
        metadata: {
          url,
          status: null,
          contentType: null,
          durationMs: Math.round(performance.now() - startedAt),
          sizeBytes: 0,
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
