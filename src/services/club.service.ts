import type { RuntimeConfig } from '../config/env';
import { CLUB_PARSER_VERSION, type ClubDetail, type ClubStaffMember, storedClub } from '../domain/club';
import { CLUB_LIST_PARSER_VERSION, type ClubListEntry } from '../domain/club-list';
import { CLUB_MEMBERS_PARSER_VERSION, type ClubMember } from '../domain/club-member';
import { parseClubDetail } from '../parsers/club-detail.parser';
import { parseClubList } from '../parsers/club-list.parser';
import { parseClubMembers } from '../parsers/club-members.parser';
import {
  CLUB_RELATIONS_PARSER_VERSION,
  parseClubRelations,
  type ClubRelations,
} from '../parsers/club-relations.parser';
import type { CatalogSource } from '../ports/driven/catalog-source.port';
import type { CatalogStore } from '../ports/driven/catalog-store.port';
import { clubDetailUrl, clubListUrl, clubMembersUrl } from '../source/mal-urls';
import {
  type CacheDeps,
  isPastLastPage,
  mapData,
  ServiceError,
  type ServiceResponse,
  sourceError,
  storeEmptyPage,
  type WaitUntil,
  withCache,
} from './cacheable';

export class ClubService {
  private readonly deps: CacheDeps;
  private readonly clubs: CatalogStore['clubs'];
  private readonly catalog: CatalogStore['catalogLists'];
  constructor(
    store: CatalogStore,
    private readonly source: CatalogSource,
    private readonly config: RuntimeConfig,
    waitUntil?: WaitUntil,
  ) {
    this.deps = { cache: store.cacheEntries, locks: store.refreshLeases, waitUntil };
    this.clubs = store.clubs;
    this.catalog = store.catalogLists;
  }

  private validateMalId(rawId: string): number {
    const malId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(malId) || malId <= 0 || String(malId) !== rawId)
      throw new ServiceError('INVALID_CLUB_ID', 400, 'Club id is invalid.');
    return malId;
  }

  async detail(rawId: string, requestId: string): Promise<ServiceResponse<ClubDetail>> {
    const malId = this.validateMalId(rawId);
    const result = await withCache(
      this.deps,
      `club:${malId}:detail`,
      this.config.animeTtlSeconds,
      CLUB_PARSER_VERSION,
      () => this.clubs.get(malId),
      async () => {
        const source = await this.source.getHtml(clubDetailUrl(malId), ['Club Stats']);
        if (source.kind !== 'success') throw sourceError(source);
        const fetchedAt = new Date().toISOString();
        const detail = parseClubDetail(source.value, malId, fetchedAt);
        await this.clubs.put(detail, fetchedAt, CLUB_PARSER_VERSION);
        return detail;
      },
      requestId,
    );
    return mapData(result, storedClub);
  }

  list(page: number, requestId: string): Promise<ServiceResponse<ClubListEntry[]>> {
    const cacheKey = `catalog:clubs:page:${page}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.catalogTtlSeconds,
      CLUB_LIST_PARSER_VERSION,
      () => this.catalog.get<ClubListEntry[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(clubListUrl(page), ['class="club-list"']);
        if (isPastLastPage(source, page)) {
          return storeEmptyPage(this.catalog, cacheKey, CLUB_LIST_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseClubList(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, CLUB_LIST_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  async staff(rawId: string, requestId: string): Promise<ServiceResponse<ClubStaffMember[]>> {
    const result = await this.detail(rawId, requestId);
    return { ...result, data: result.data.staff };
  }

  relations(rawId: string, requestId: string): Promise<ServiceResponse<ClubRelations>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:club:${malId}:relations`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      CLUB_RELATIONS_PARSER_VERSION,
      () => this.catalog.get<ClubRelations>(cacheKey),
      async () => {
        const source = await this.source.getHtml(clubDetailUrl(malId), ['Club Stats']);
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseClubRelations(source.value);
        await this.catalog.put(cacheKey, value, new Date().toISOString(), CLUB_RELATIONS_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }

  members(rawId: string, page: number, requestId: string): Promise<ServiceResponse<ClubMember[]>> {
    const malId = this.validateMalId(rawId);
    const cacheKey = `catalog:club:${malId}:members:page:${page}`;
    return withCache(
      this.deps,
      cacheKey,
      this.config.animeTtlSeconds,
      CLUB_MEMBERS_PARSER_VERSION,
      () => this.catalog.get<ClubMember[]>(cacheKey),
      async () => {
        const source = await this.source.getHtml(clubMembersUrl(malId, page), [
          '<td align="center"  class="borderClass">',
        ]);
        if (isPastLastPage(source, page)) {
          return storeEmptyPage(this.catalog, cacheKey, CLUB_MEMBERS_PARSER_VERSION);
        }
        if (source.kind !== 'success') throw sourceError(source);
        const value = parseClubMembers(source.value);
        const fetchedAt = new Date().toISOString();
        await this.catalog.put(cacheKey, value, fetchedAt, CLUB_MEMBERS_PARSER_VERSION);
        return value;
      },
      requestId,
    );
  }
}
