import type { CatalogueKind } from '../../../domain/catalogue';
import type { CharacterDetail } from '../../../domain/character';
import type { PersonDetail } from '../../../domain/person';
import { readSlice, type SliceResponse, type SourcePage } from '../../../services/list-slice';
import { SEARCH_PAGE_SIZE, TOP_PAGE_SIZE } from '../../../source/mal-urls';
import type { App, AppContext } from '../../app-context';
import { NotServed } from '../errors';
import { character, type CharacterRow, characterRow } from '../format/character';
import { characterImages, jpgImage } from '../format/common';
import {
  appearance,
  characterFull,
  characterVoice,
  type PersonRow,
  person,
  personAnime,
  personFull,
  personManga,
  personRow,
  personVoice,
} from '../format/people';
import { cut, pagination } from '../pagination';
import {
  type JikanAnswer,
  type JikanServices,
  jikanRoute,
  listPart,
  type Part,
  pathId,
  askedPart,
  withinReach,
} from '../route';
import { inOrder, searchText, SORTED_HERE, sortOf, wholeOrRefuse } from '../titles';

interface Listed {
  mal_id: number;
  name: string;
  favorites: number | null;
  birthday?: string | null;
}

/** What tells the characters from the people. The lists of both work the same. */
interface Kind<Row extends { malId: number }, Stored extends { malId: number }, Out extends Listed> {
  kind: CatalogueKind & ('characters' | 'people');
  orders: readonly (keyof Listed & string)[];
  whole: (detail: Stored) => Out;
  row: (row: Row, detail: Stored | undefined) => Out;
  top: (c: AppContext, page: number) => Promise<SourcePage<Row>>;
  search: (c: AppContext, q: string, page: number) => Promise<SourcePage<Row>>;
}

const ID = ':id{[0-9]+}';

export function registerJikanPeople(app: App, services: JikanServices): void {
  const { characterService, personService, searchService, catalogueService } = services;

  function lists<Row extends { malId: number }, Stored extends { malId: number }, Out extends Listed>(
    of: Kind<Row, Stored, Out>,
  ): void {
    async function rowsOf(c: AppContext, rows: Row[]): Promise<Out[]> {
      const ids = rows.map((row) => row.malId);
      const stored = (await catalogueService(c).sheets(of.kind, ids)) as unknown as Map<number, Stored>;
      return rows.map((row) => of.row(row, stored.get(row.malId)));
    }

    async function answered(c: AppContext, part: Part, result: SliceResponse<Row>): Promise<JikanAnswer> {
      const data = await rowsOf(c, result.data);
      const list = { ...result, count: data.length };
      return { body: { pagination: pagination(part.page, part.limit, list), data }, from: result };
    }

    const ranking = async (c: AppContext, part: Part) =>
      answered(c, part, await readSlice({ ...part, pageSize: TOP_PAGE_SIZE }, (page) => of.top(c, page)));

    jikanRoute(app, `/v4/top/${of.kind}`, (c, query) => ranking(c, listPart(query)));

    jikanRoute(app, `/v4/${of.kind}`, async (c, query) => {
      const asked = askedPart(query);
      const q = searchText(query);
      const orderBy = query.oneOf('order_by', of.orders);
      const sort = sortOf(query);
      if (query.text('letter')) throw new NotServed('"letter" is not served here: use "q" with the start of the name.');

      if (q === undefined) {
        if (orderBy === 'favorites' && sort === 'desc') return ranking(c, withinReach(asked));
        if (orderBy !== undefined && (orderBy !== 'mal_id' || sort === 'desc'))
          throw new NotServed(`MyAnimeList does not list all of its ${of.kind} by "${orderBy}" ${sort}. Add "q".`);
        const list = await catalogueService(c).list(of.kind, asked.page, asked.limit);
        c.header('X-Cache-Status', 'local');
        c.header('Cache-Control', 'public, max-age=300');
        const data = (list.data as unknown as Stored[]).map(of.whole);
        return { body: { pagination: pagination(asked.page, asked.limit, { ...list, count: data.length }), data } };
      }

      const part = withinReach(asked);
      const readPage = (page: number) => of.search(c, q, page);
      if (orderBy === undefined)
        return answered(c, part, await readSlice({ ...part, distinct: true, pageSize: SEARCH_PAGE_SIZE }, readPage));
      const everyPage = { page: 1, limit: SORTED_HERE, pageSize: SEARCH_PAGE_SIZE };
      const whole = { keep: () => true, maxPages: SORTED_HERE / SEARCH_PAGE_SIZE };
      const result = await readSlice(everyPage, readPage, whole);
      const rows = await rowsOf(c, wholeOrRefuse(result, orderBy));
      const list = cut(
        inOrder(rows, (row) => row[orderBy] ?? null, sort),
        part.page,
        part.limit,
      );
      return { body: { pagination: pagination(part.page, part.limit, list), data: list.data }, from: result };
    });
  }

  lists<CharacterRow, CharacterDetail, ReturnType<typeof character>>({
    kind: 'characters',
    orders: ['mal_id', 'name', 'favorites'],
    whole: character,
    row: characterRow,
    top: (c, page) => characterService(c).topCharacters(page, c.get('requestId')),
    search: (c, q, page) => searchService(c).characters(q, page, c.get('requestId')),
  });
  lists<PersonRow, PersonDetail, ReturnType<typeof person>>({
    kind: 'people',
    orders: ['mal_id', 'name', 'birthday', 'favorites'],
    whole: person,
    row: personRow,
    top: (c, page) => personService(c).topPeople(page, c.get('requestId')),
    search: (c, q, page) => searchService(c).people(q, page, c.get('requestId')),
  });

  jikanRoute(app, `/v4/characters/${ID}`, async (c) => {
    const result = await characterService(c).detail(pathId(c), c.get('requestId'));
    return { body: { data: character(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/characters/${ID}/full`, async (c) => {
    const result = await characterService(c).full(pathId(c), c.get('requestId'));
    return { body: { data: characterFull(result.data) }, from: result };
  });
  for (const media of ['anime', 'manga'] as const)
    jikanRoute(app, `/v4/characters/${ID}/${media}`, async (c) => {
      const result = await characterService(c)[media](pathId(c), c.get('requestId'));
      return { body: { data: result.data.map((entry) => appearance(media, entry)) }, from: result };
    });
  jikanRoute(app, `/v4/characters/${ID}/voices`, async (c) => {
    const result = await characterService(c).voices(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(characterVoice) }, from: result };
  });
  jikanRoute(app, `/v4/characters/${ID}/pictures`, async (c) => {
    const result = await characterService(c).pictures(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map((picture) => characterImages(picture.imageUrl)) }, from: result };
  });

  jikanRoute(app, `/v4/people/${ID}`, async (c) => {
    const result = await personService(c).detail(pathId(c), c.get('requestId'));
    return { body: { data: person(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/people/${ID}/full`, async (c) => {
    const result = await personService(c).full(pathId(c), c.get('requestId'));
    return { body: { data: personFull(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/people/${ID}/anime`, async (c) => {
    const result = await personService(c).anime(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(personAnime) }, from: result };
  });
  jikanRoute(app, `/v4/people/${ID}/manga`, async (c) => {
    const result = await personService(c).manga(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(personManga) }, from: result };
  });
  jikanRoute(app, `/v4/people/${ID}/voices`, async (c) => {
    const result = await personService(c).voices(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(personVoice) }, from: result };
  });
  jikanRoute(app, `/v4/people/${ID}/pictures`, async (c) => {
    const result = await personService(c).pictures(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map((picture) => jpgImage(picture.imageUrl)) }, from: result };
  });
}
