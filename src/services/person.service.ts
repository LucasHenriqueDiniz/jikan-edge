import type { RuntimeConfig } from '../config/env';
import { PERSON_PARSER_VERSION, type PersonDetail } from '../domain/person';
import { PERSON_FULL_PARSER_VERSION, type PersonFull } from '../domain/person-full';
import {
  PERSON_MEDIA_PARSER_VERSION,
  type PublishedManga,
  type StaffPosition,
  type VoiceActingRole,
} from '../domain/person-media';
import { PICTURES_PARSER_VERSION, type Picture } from '../domain/picture';
import { NEWS_PARSER_VERSION, type NewsItem, storedNewsItem } from '../domain/news';
import { TOP_PEOPLE_PARSER_VERSION, type TopPersonEntry } from '../domain/top-person';
import { withCleanText } from '../domain/text';
import { parsePersonDetail } from '../parsers/person-detail.parser';
import { parsePersonFull } from '../parsers/person-full.parser';
import { parsePersonAnimeStaff, parsePersonManga, parsePersonVoiceActingRoles } from '../parsers/person-media.parser';
import { parsePictures } from '../parsers/pictures.parser';
import { parseNews } from '../parsers/news.parser';
import { parseTopPeople } from '../parsers/top-people.parser';
import type { CatalogSource } from '../ports/driven/catalog-source.port';
import type { CatalogStore } from '../ports/driven/catalog-store.port';
import { newsUrl, personDetailUrl, picturesUrl, topPeopleUrl } from '../source/mal-urls';
import { NEWS_PAGE_MARKERS, PICTURES_PAGE_MARKERS } from '../source/page-markers';
import {
  type CacheDeps,
  mapData,
  ServiceError,
  type ServiceResponse,
  sourceError,
  storeEmptyPage,
  type WaitUntil,
  withCache,
} from './cacheable';

interface PersonMediaBundle {
  anime: StaffPosition[];
  manga: PublishedManga[];
  voices: VoiceActingRole[];
}

export class PersonService {
  private readonly cache: CatalogStore['cacheEntries'];
  private readonly deps: CacheDeps;
  private readonly people: CatalogStore['people'];
  private readonly catalog: CatalogStore['catalogLists'];
  constructor(
    store: CatalogStore,
    private readonly source: CatalogSource,
    private readonly config: RuntimeConfig,
    waitUntil?: WaitUntil,
  ) {
    this.cache = store.cacheEntries;
    this.deps = { cache: store.cacheEntries, locks: store.refreshLeases, waitUntil };
    this.people = store.people;
    this.catalog = store.catalogLists;
  }

  private validateMalId(rawId: string): number {
    const malId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(malId) || malId <= 0 || String(malId) !== rawId)
      throw new ServiceError('INVALID_PERSON_ID', 400, 'Person id is invalid.');
    return malId;
  }

  async detail(rawId: string, requestId: string): Promise<ServiceResponse<PersonDetail>> {
    const malId = this.validateMalId(rawId);
    return withCache(
      this.deps,
      `person:${malId}:detail`,
      this.config.animeTtlSeconds,
      PERSON_PARSER_VERSION,
      () => this.people.get(malId),
      async () => {
        const source = await this.source.getHtml(personDetailUrl(malId), ['title-name']);
        if (source.kind !== 'success') throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        const detail = parsePersonDetail(source.value, malId, fetchedAt);
        await this.people.put(detail, fetchedAt, PERSON_PARSER_VERSION);
        await this.primeSiblingsFromHtml(malId, source.value, fetchedAt, 'detail');
        return detail;
      },
      requestId,
    );
  }

  async full(rawId: string, requestId: string): Promise<ServiceResponse<PersonFull>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:person:${malId}:full`;
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      PERSON_FULL_PARSER_VERSION,
      () => this.catalog.get<PersonFull>(cacheKey),
      async () => {
        const source = await this.source.getHtml(personDetailUrl(malId), ['title-name']);
        if (source.kind !== 'success') throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        const full = parsePersonFull(source.value, malId, fetchedAt);
        await this.catalog.put(cacheKey, full, fetchedAt, PERSON_FULL_PARSER_VERSION);
        await this.primeSiblingsFromFull(malId, full, fetchedAt, 'full');
        return full;
      },
      requestId,
    );
    return mapData(result, withCleanText('about'));
  }

  private media(rawId: string, requestId: string): Promise<ServiceResponse<PersonMediaBundle>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:person:${malId}:media`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      PERSON_MEDIA_PARSER_VERSION,
      () => this.catalog.get<PersonMediaBundle>(cacheKey),
      async () => {
        const source = await this.source.getHtml(personDetailUrl(malId), ['title-name']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = {
          anime: parsePersonAnimeStaff(source.value),
          manga: parsePersonManga(source.value),
          voices: parsePersonVoiceActingRoles(source.value),
        };
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, PERSON_MEDIA_PARSER_VERSION);
        await this.primeSiblingsFromHtml(malId, source.value, fetchedAt, 'media');
        return value;
      },
      requestId,
    );
  }

  // Same 3-way duplication as CharacterService, same fix: parsePersonFull already computes every
  // sub-shape (detail + anime + manga + voices) in one pass, so whichever of detail()/full()/
  // media() actually refreshes primes the other two from it instead of each doing its own fetch.
  // Best-effort — a priming failure must not fail the request that triggered it.
  private async primeSiblingsFromHtml(
    malId: number,
    html: string,
    fetchedAt: string,
    skip: 'detail' | 'media',
  ): Promise<void> {
    try {
      await this.writeSiblingCaches(malId, parsePersonFull(html, malId, fetchedAt), fetchedAt, skip);
    } catch (error) {
      console.warn(JSON.stringify({ type: 'cache_priming_failed', resource: 'person', malId, error: String(error) }));
    }
  }

  private async primeSiblingsFromFull(malId: number, full: PersonFull, fetchedAt: string, skip: 'full'): Promise<void> {
    try {
      await this.writeSiblingCaches(malId, full, fetchedAt, skip);
    } catch (error) {
      console.warn(JSON.stringify({ type: 'cache_priming_failed', resource: 'person', malId, error: String(error) }));
    }
  }

  private async writeSiblingCaches(
    malId: number,
    full: PersonFull,
    fetchedAt: string,
    skip: 'detail' | 'full' | 'media',
  ): Promise<void> {
    if (skip !== 'detail') {
      // PersonFull is PersonDetail plus anime/manga/voices — strip them before writing to the
      // plain detail cache, or /v1/people/:id would leak fields only /full ever promised.
      const { anime: _animeStaff, manga: _manga, voices: _voices, ...detail } = full;
      await this.people.put(detail, fetchedAt, PERSON_PARSER_VERSION);
      await this.primeCacheEntry(`person:${malId}:detail`, PERSON_PARSER_VERSION, fetchedAt);
    }
    if (skip !== 'full') {
      const cacheKey = `catalog:person:${malId}:full`;
      await this.catalog.put(cacheKey, full, fetchedAt, PERSON_FULL_PARSER_VERSION);
      await this.primeCacheEntry(cacheKey, PERSON_FULL_PARSER_VERSION, fetchedAt);
    }
    if (skip !== 'media') {
      const cacheKey = `catalog:person:${malId}:media`;
      const value: PersonMediaBundle = { anime: full.anime, manga: full.manga, voices: full.voices };
      await this.catalog.put(cacheKey, value, fetchedAt, PERSON_MEDIA_PARSER_VERSION);
      await this.primeCacheEntry(cacheKey, PERSON_MEDIA_PARSER_VERSION, fetchedAt);
    }
  }

  private async primeCacheEntry(resourceKey: string, parserVersion: string, fetchedAt: string): Promise<void> {
    const expiresAt = new Date(Date.parse(fetchedAt) + this.config.animeTtlSeconds * 1000).toISOString();
    await this.cache.put({ resourceKey, fetchedAt, expiresAt, sourceStatus: 'success', parserVersion });
  }

  async anime(rawId: string, requestId: string): Promise<ServiceResponse<StaffPosition[]>> {
    const result = await this.media(rawId, requestId);
    return { ...result, data: result.data.anime };
  }

  async manga(rawId: string, requestId: string): Promise<ServiceResponse<PublishedManga[]>> {
    const result = await this.media(rawId, requestId);
    return { ...result, data: result.data.manga };
  }

  async voices(rawId: string, requestId: string): Promise<ServiceResponse<VoiceActingRole[]>> {
    const result = await this.media(rawId, requestId);
    return { ...result, data: result.data.voices };
  }

  pictures(rawId: string, requestId: string): Promise<ServiceResponse<Picture[]>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:person:${malId}:pictures`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      PICTURES_PARSER_VERSION,
      () => this.catalog.get<Picture[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(picturesUrl('people', malId), PICTURES_PAGE_MARKERS.person);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parsePictures(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, PICTURES_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async news(rawId: string, requestId: string): Promise<ServiceResponse<NewsItem[]>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:person:${malId}:news`;
    const result = await withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      NEWS_PARSER_VERSION,
      () => this.catalog.get<NewsItem[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(newsUrl('people', malId), NEWS_PAGE_MARKERS);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseNews(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, NEWS_PARSER_VERSION);
        return value;
      },
      requestId,
    );
    return mapData(result, (items) => items.map(storedNewsItem));
  }

  topPeople(page: number, requestId: string): Promise<ServiceResponse<TopPersonEntry[]>> {
    const cacheKey = `catalog:top:people:page:${page}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      TOP_PEOPLE_PARSER_VERSION,
      () => this.catalog.get<TopPersonEntry[]>(cacheKey),
      async () => {
        // Past the last page MAL answers 200 with the heading and no `ranking-list` rows, so past
        // page 1 the heading is the marker and a page without rows is the end of the ranking.
        const source = await this.source.getHtml(
          topPeopleUrl(page),
          page > 1 ? ['<h1 class="h1">People'] : ['ranking-list'],
        );
        if (source.kind === 'success' && page > 1 && !source.value.includes('ranking-list')) {
          return storeEmptyPage(this.catalog, cacheKey, TOP_PEOPLE_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseTopPeople(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, TOP_PEOPLE_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }
}
