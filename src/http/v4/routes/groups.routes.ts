import { readSlice } from '../../../services/list-slice';
import { CLUB_LIST_PAGE_SIZE, CLUB_MEMBERS_PAGE_SIZE } from '../../../source/mal-urls';
import type { App, AppContext } from '../../app-context';
import { InvalidParameter, NotServed } from '../errors';
import { links, userMeta } from '../format/common';
import { club, clubRelations, clubRow, magazine, producer, producerFull, producerRow } from '../format/groups';
import { cut, pagination } from '../pagination';
import type { JikanQuery } from '../query';
import { type JikanServices, jikanRoute, listPart, pathId } from '../route';
import { inOrder, searchText, sortOf } from '../titles';
import { fullPage } from './media.routes';

const ID = ':id{[0-9]+}';

interface Company {
  malId: number;
  name: string;
  count: number;
}

/** A list that is whole in memory, by its first letter, its order and its page. */
function companies<T extends Company>(entries: T[], query: JikanQuery, orderBy: string | undefined) {
  const letter = query.text('letter')?.toLowerCase();
  if (letter !== undefined && !/^[a-z]$/.test(letter))
    throw new InvalidParameter('letter', 'The letter must be 1 letter.');
  const { page, limit } = listPart(query);
  const kept = letter ? entries.filter((entry) => entry.name.toLowerCase().startsWith(letter)) : entries;
  const value = (entry: T) => (orderBy === 'name' ? entry.name : orderBy === 'count' ? entry.count : entry.malId);
  const list = cut(inOrder(kept, value, sortOf(query)), page, limit);
  return { data: list.data, pagination: pagination(page, limit, list) };
}

export function registerJikanGroups(app: App, services: JikanServices): void {
  const { producerService, mangaService, clubService, catalogueService } = services;

  jikanRoute(app, '/v4/magazines', async (c, query) => {
    const orderBy = query.oneOf('order_by', ['mal_id', 'name', 'count']);
    const result = await mangaService(c).magazines(searchText(query), c.get('requestId'));
    const list = companies(result.data, query, orderBy);
    return { body: { pagination: list.pagination, data: list.data.map(magazine) }, from: result };
  });

  jikanRoute(app, '/v4/producers', async (c, query) => {
    const orderBy = query.oneOf('order_by', ['mal_id', 'count', 'favorites', 'established']);
    if (orderBy === 'favorites' || orderBy === 'established')
      throw new NotServed(`MyAnimeList's list of producers has no "${orderBy}" to sort by. "count" is the closest.`);
    const result = await producerService(c).list(searchText(query), c.get('requestId'));
    const list = companies(result.data, query, orderBy);
    const stored = await catalogueService(c).sheets(
      'producers',
      list.data.map((entry) => entry.malId),
    );
    const data = list.data.map((entry) => producerRow(entry, stored.get(entry.malId)));
    return { body: { pagination: list.pagination, data }, from: result };
  });

  /** The producer's own page does not say how many titles it has, and the list does. */
  async function oneProducer(c: AppContext) {
    const result = await producerService(c).full(pathId(c), c.get('requestId'));
    const list = await producerService(c)
      .list(undefined, c.get('requestId'))
      .catch(() => null);
    return { result, count: list?.data.find((entry) => entry.malId === result.data.malId)?.count ?? null };
  }
  jikanRoute(app, `/v4/producers/${ID}`, async (c) => {
    const { result, count } = await oneProducer(c);
    return { body: { data: producer(result.data, count) }, from: result };
  });
  jikanRoute(app, `/v4/producers/${ID}/full`, async (c) => {
    const { result, count } = await oneProducer(c);
    return { body: { data: producerFull(result.data, count) }, from: result };
  });
  jikanRoute(app, `/v4/producers/${ID}/external`, async (c) => {
    const result = await producerService(c).external(pathId(c), c.get('requestId'));
    return { body: { data: links(result.data) }, from: result };
  });

  jikanRoute(app, '/v4/clubs', async (c, query) => {
    query.oneOf('sort', ['asc', 'desc']);
    for (const name of ['q', 'type', 'category', 'order_by', 'letter'])
      if (query.text(name))
        throw new NotServed(`This API reads MyAnimeList's list of clubs as it is, with no "${name}".`);
    const part = listPart(query);
    const service = clubService(c);
    const slice = { ...part, pageSize: CLUB_LIST_PAGE_SIZE };
    const result = await readSlice(slice, (page) => service.list(page, c.get('requestId')));
    const data = result.data.map(clubRow);
    const list = { ...result, count: data.length };
    return { body: { pagination: pagination(part.page, part.limit, list), data }, from: result };
  });
  jikanRoute(app, `/v4/clubs/${ID}`, async (c) => {
    const result = await clubService(c).detail(pathId(c), c.get('requestId'));
    return { body: { data: club(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/clubs/${ID}/members`, async (c, query) => {
    const page = query.page();
    const result = await clubService(c).members(pathId(c), page, c.get('requestId'));
    return fullPage(page, CLUB_MEMBERS_PAGE_SIZE, result, (member) => ({
      ...userMeta(member.username, member.avatarUrl),
      url: member.url,
    }));
  });
  jikanRoute(app, `/v4/clubs/${ID}/staff`, async (c) => {
    const result = await clubService(c).staff(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(({ url, username }) => ({ url, username })) }, from: result };
  });
  jikanRoute(app, `/v4/clubs/${ID}/relations`, async (c) => {
    const result = await clubService(c).relations(pathId(c), c.get('requestId'));
    return { body: { data: clubRelations(result.data) }, from: result };
  });
}
