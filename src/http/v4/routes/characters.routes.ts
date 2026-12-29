import type { SliceResponse } from '../../../services/list-slice';
import { readSlice } from '../../../services/list-slice';
import { SEARCH_PAGE_SIZE, TOP_PAGE_SIZE } from '../../../source/mal-urls';
import type { App, AppContext } from '../../app-context';
import { NotServed } from '../errors';
import { character, type CharacterRow, characterRow } from '../format/character';
import { cut, pagination } from '../pagination';
import { type JikanAnswer, type JikanServices, jikanRoute, listPart } from '../route';
import { inOrder, searchText, SORTED_HERE, sortOf, wholeOrRefuse } from '../titles';

type Part = { page: number; limit: number };

export function registerJikanCharacters(app: App, services: JikanServices): void {
  const { characterService, searchService, catalogueService } = services;

  async function rowsOf(c: AppContext, rows: CharacterRow[]) {
    const stored = await catalogueService(c).sheets(
      'characters',
      rows.map((row) => row.malId),
    );
    return rows.map((row) => characterRow(row, stored.get(row.malId)));
  }

  async function answered(c: AppContext, part: Part, result: SliceResponse<CharacterRow>): Promise<JikanAnswer> {
    const data = await rowsOf(c, result.data);
    const list = { ...result, count: data.length };
    return { body: { pagination: pagination(part.page, part.limit, list), data }, from: result };
  }

  async function ranking(c: AppContext, part: Part): Promise<JikanAnswer> {
    const service = characterService(c);
    const slice = { ...part, pageSize: TOP_PAGE_SIZE };
    return answered(c, part, await readSlice(slice, (page) => service.topCharacters(page, c.get('requestId'))));
  }

  jikanRoute(app, '/v4/top/characters', (c, query) => ranking(c, listPart(query)));

  jikanRoute(app, '/v4/characters', async (c, query) => {
    const part = listPart(query);
    const q = searchText(query);
    const orderBy = query.oneOf('order_by', ['mal_id', 'name', 'favorites']);
    const sort = sortOf(query);
    if (query.text('letter')) throw new NotServed('"letter" is not served here: use "q" with the start of the name.');

    if (q === undefined) {
      if (orderBy === 'favorites' && sort === 'desc') return ranking(c, part);
      if (orderBy === 'name' || orderBy === 'favorites' || (orderBy === 'mal_id' && sort === 'desc'))
        throw new NotServed(`MyAnimeList does not list every character by "${orderBy}" ${sort}. Add "q".`);
      const list = await catalogueService(c).list('characters', part.page, part.limit);
      c.header('X-Cache-Status', 'local');
      c.header('Cache-Control', 'public, max-age=300');
      const data = list.data.map(character);
      return { body: { pagination: pagination(part.page, part.limit, { ...list, count: data.length }), data } };
    }

    const service = searchService(c);
    const readPage = (page: number) => service.characters(q, page, c.get('requestId'));
    if (orderBy === undefined)
      return answered(c, part, await readSlice({ ...part, distinct: true, pageSize: SEARCH_PAGE_SIZE }, readPage));
    const everyPage = { page: 1, limit: SORTED_HERE, pageSize: SEARCH_PAGE_SIZE };
    const whole = { keep: () => true, maxPages: SORTED_HERE / SEARCH_PAGE_SIZE };
    const result = await readSlice(everyPage, readPage, whole);
    const rows = await rowsOf(c, wholeOrRefuse(result, orderBy));
    const list = cut(
      inOrder(rows, (row) => row[orderBy], sort),
      part.page,
      part.limit,
    );
    return { body: { pagination: pagination(part.page, part.limit, list), data: list.data }, from: result };
  });
}
