import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';
import { charactersPage, fakeMal, instance, page, rankingPage, rows, searchPage } from './fake-mal';
import { site } from './mal-site';

// /v4 writes to the rows /v1 reads, and the published version may be the older one: during a deploy, after
// going back, and while a branch is previewed. So what /v4 writes has to have the shape `main` writes.
//
// `stored-rows-main.json` holds the shape of each row, without a value of it. It was written by this same
// file over the tree of `main` (82380bd, 2026-12-29), with WRITE_STORED_ROWS=1, when /v1 alone existed.
// The trailer of the saved One Piece was null there, as it was past the characters read: the types are of one found.
const MAIN = 'tests/fixtures/stored-rows-main.json';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-29T12:00:00.000Z') }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const HEAD = '<h2>Characters & Voice Actors</h2><h2 class="h2_overwrite">Episodes</h2>';
const FIRST: Record<string, string> = {
  '/anime/season': page('anime/season-now-real.html'),
  '/anime/season/later': page('anime/season-upcoming-real.html'),
  '/anime/season/2026/fall': page('anime/season-sections-real.html'),
  '/anime/21/x/episode': page('episodes/one-piece-filler-real.html', HEAD),
};
const serve = (url: URL): string | null => {
  const media = url.pathname.slice(1, 6) as 'anime' | 'manga';
  if (url.searchParams.get('cat') === 'genre') return page(`${media}/genre-taxonomy.html`);
  if (/^\/(anime|manga)\.php$/.test(url.pathname)) return searchPage(media, rows(180), url);
  if (/^\/top(anime|manga)\.php$/.test(url.pathname))
    return rankingPage(url.pathname.slice(4, 9) as 'anime' | 'manga', rows(180), url);
  if (url.pathname === '/character.php')
    return url.searchParams.has('q') ? charactersPage(rows(180), url) : page('characters/top-characters-page1.html');
  if (url.pathname === '/manga/2/x/userrecs')
    return (site(new URL('/anime/1/x/userrecs', url)) as string).replace(/\/anime\//g, '/manga/');
  // The saved lists are an excerpt, shorter than the count on the saved profile: another user has them.
  if (/^\/(anime|manga)list\/Reader$/.test(url.pathname))
    return site(new URL(url.pathname.replace('Reader', 'Xinil'), url));
  return FIRST[url.pathname] ?? site(url);
};

/** Each route of /v4 beside the ones of /v1 that read what it stores. */
const ROUTES: [v4: string, v1: string][] = [
  ['/anime?q=title', '/anime?q=title'],
  ['/anime?q=title&page=3', '/anime?q=title&page=2'],
  ['/anime?status=airing&type=tv', '/anime?status=airing&type=tv&order_by=mal_id&sort=asc'],
  ['/manga?q=title', '/manga?q=title'],
  ['/characters?q=name', '/characters?q=name'],
  ['/top/anime', '/top/anime'],
  ['/top/anime?filter=bypopularity', '/top/anime?filter=bypopularity'],
  ['/top/manga', '/top/manga'],
  ['/top/characters', '/top/characters'],
  ['/top/people', '/top/people'],
  ['/genres/anime', '/genres/anime'],
  ['/genres/manga', '/genres/manga'],
  ['/seasons', '/seasons'],
  ['/seasons/now', '/seasons/now'],
  ['/seasons/upcoming', '/seasons/upcoming'],
  ['/seasons/2026/fall', '/seasons/2026/fall'],
  ['/schedules', '/schedules'],
  ['/schedules/monday', '/schedules'],
  ...['', '/full', '/characters', '/staff', '/news', '/forum', '/videos', '/videos/episodes', '/pictures']
    .concat(['/statistics', '/moreinfo', '/recommendations', '/userupdates', '/relations', '/themes'])
    .concat(['/external', '/streaming', '/episodes/1'])
    .map((part): [string, string] => [`/anime/1${part}`, `/anime/1${part}`]),
  ['/anime/21/episodes', '/anime/21/episodes'],
  ...['', '/full', '/characters', '/news', '/forum', '/pictures', '/statistics', '/moreinfo', '/recommendations']
    .concat(['/userupdates', '/relations', '/external'])
    .map((part): [string, string] => [`/manga/2${part}`, `/manga/2${part}`]),
  ...['', '/full', '/anime', '/manga', '/voices', '/pictures'].map((part): [string, string] => [
    `/characters/40${part}`,
    `/characters/40${part}`,
  ]),
  ['/people?q=seki', '/people?q=seki'],
  ...['', '/full', '/anime', '/manga', '/voices'].map((part): [string, string] => [
    `/people/1${part}`,
    `/people/1${part}`,
  ]),
  ['/people/118/pictures', '/people/118/pictures'],
  ['/producers', '/producers'],
  ...['', '/full', '/external'].map((part): [string, string] => [`/producers/1${part}`, `/producers/1${part}`]),
  ['/magazines', '/magazines'],
  ['/clubs', '/clubs'],
  ...['', '/members', '/staff', '/relations'].map((part): [string, string] => [`/clubs/1${part}`, `/clubs/1${part}`]),
  ['/recommendations/anime', '/recommendations/anime'],
  ['/recommendations/manga', '/recommendations/manga'],
  ['/reviews/anime', '/reviews/anime?preliminary=false&spoilers=false'],
  ['/reviews/manga', '/reviews/manga?preliminary=false&spoilers=false'],
  ['/anime/1/reviews', '/anime/1/reviews?preliminary=false&spoilers=false'],
  ['/manga/2/reviews', '/manga/2/reviews?preliminary=false&spoilers=false'],
  ['/watch/episodes', '/watch/episodes'],
  ['/watch/episodes/popular', '/watch/episodes/popular'],
  ['/watch/promos', '/watch/promos'],
  ['/watch/promos/popular', '/watch/promos/popular'],
  ['/users?q=xinil', '/users?q=xinil'],
  ...['', '/full', '/statistics', '/favorites', '/userupdates', '/about', '/friends', '/clubs', '/reviews']
    .concat(['/recommendations'])
    .map((part): [string, string] => [`/users/Xinil${part}`, `/users/Xinil${part}`]),
  ['/users/Reader/animelist', '/users/Reader/animelist'],
  ['/users/Reader/mangalist', '/users/Reader/mangalist'],
];

/** These answer out of the rows already there, so they go last. */
const STORED = ['/anime', '/manga', '/characters', '/people', '/producers?page=2'].concat(
  ['anime', 'manga', 'characters', 'people'].map((kind) => `/random/${kind}`),
);

interface Shape {
  types: Set<string>;
  objects: number;
  fields: Map<string, Shape & { seen: number }>;
  item: Shape | null;
}
const empty = (): Shape => ({ types: new Set(), objects: 0, fields: new Map(), item: null });
/** The names and types of a JSON value, with the entries of a list seen as one. */
function look(value: unknown, into: Shape): Shape {
  if (Array.isArray(value)) {
    into.types.add('[]');
    into.item ??= empty();
    for (const entry of value) look(entry, into.item);
  } else if (value !== null && typeof value === 'object') {
    into.types.add('{}');
    into.objects += 1;
    for (const [name, field] of Object.entries(value)) {
      const known = into.fields.get(name) ?? { ...empty(), seen: 0 };
      known.seen += 1;
      into.fields.set(name, known);
      look(field, known);
    }
  } else into.types.add(value === null ? 'null' : typeof value);
  return into;
}
const write = (shape: Shape): string =>
  [...shape.types]
    .sort()
    .map((type) => {
      if (type === '[]') return `[${write(shape.item as Shape)}]`;
      if (type !== '{}') return type;
      const fields = [...shape.fields].sort(([a], [b]) => (a < b ? -1 : 1));
      return `{${fields.map(([name, field]) => `${name}${field.seen < shape.objects ? '?' : ''}:${write(field)}`).join(',')}}`;
    })
    .join('|');

const KEYS: Record<string, string> = {
  anime: 'mal_id',
  manga: 'mal_id',
  characters: 'mal_id',
  people: 'mal_id',
  producers: 'mal_id',
  clubs: 'mal_id',
  users: 'username_key',
  user_statistics: 'username_key',
  user_favorites: 'username_key',
  user_updates: 'username_key',
  user_media_list_entries: 'media_type',
  catalog_lists: 'resource_key',
  cache_entries: 'resource_key',
};
/** The shape of every row in the database, by table and key, with its JSON read. */
async function stored(DB: D1Database): Promise<Record<string, string>> {
  const shapes = new Map<string, Shape>();
  for (const [table, key] of Object.entries(KEYS)) {
    const { results } = await DB.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>();
    for (const row of results) {
      const name = `${table} ${row[key]} ${row.parser_version}`;
      const read = Object.entries(row).map(([column, value]) => [
        column,
        column.endsWith('_json') ? JSON.parse(value as string) : value,
      ]);
      shapes.set(name, look(Object.fromEntries(read), shapes.get(name) ?? empty()));
    }
  }
  return Object.fromEntries(
    [...shapes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, shape]) => [key, write(shape)]),
  );
}

/** The one other shape, which `main` reads since 82380bd: these lists beside the number of their last page. */
const WITH_LAST_PAGE = /^catalog_lists catalog:(search:(anime|manga|characters):|anime:\d+:episodes:)/;
const withoutLastPage = (shape: string) =>
  shape.replace(/payload_json:\{items:(\[.*\]),lastPage:number\}/, 'payload_json:$1');

/** The fields added to what `main` writes, by row and by the /v1 routes that answer them. `main` answers what is stored. */
const ADDED: { row: RegExp; path: RegExp; fields: string[] }[] = [
  { row: /^catalog_lists .*:forum /, path: /\/forum$/, fields: ['lastPostDate'] },
  { row: /^catalog_lists .*:news:/, path: /\/news$/, fields: ['comments', 'forumUrl'] },
  {
    row: /^catalog_lists catalog:anime:\d+:episodes:/,
    path: /^\/v1\/anime\/\d+\/episodes$/,
    fields: ['forumUrl', 'titleRomaji'],
  },
  {
    row: /^catalog_lists (catalog|user:\w+):recommendations/,
    path: /1\/(users\/\w+\/recommen|recommen)/,
    fields: ['date'],
  },
  {
    row: /^catalog_lists catalog:watch:episodes:/,
    path: /\/watch\/episodes/,
    fields: ['paidEpisodes', 'regionLocked'],
  },
  { row: /^clubs /, path: /^\/v1\/clubs\/1$/, fields: ['access', 'imageUrl'] },
];
const withoutAdded = (key: string, shape: string) =>
  (ADDED.find(({ row }) => row.test(key))?.fields ?? []).reduce((left, field) => {
    const without = left.replace(new RegExp(`(?<=[{,])${field}:[^,}]*,?`), '').replace(',}', '}');
    return without === left ? `${left} has no ${field}` : without;
  }, shape);

const v4Paths = [...ROUTES.map(([v4]) => v4), ...STORED].map((path) => `/v4${path}`);
const v1Paths = [...new Set(ROUTES.map(([, v1]) => `/v1${v1}`))];

async function ask(paths: string[]) {
  fakeMal(serve);
  const { DB, get } = instance();
  const refused: string[] = [];
  for (const path of paths) {
    const { status, text } = await get(path);
    if (status !== 200) refused.push(`${path} ${text.slice(0, 200)}`);
  }
  expect(refused).toEqual([]);
  return { DB, get };
}

if (process.env.WRITE_STORED_ROWS) {
  it('writes down what this tree stores', async () => {
    const { DB } = await ask(v1Paths);
    writeFileSync(MAIN, `${JSON.stringify(await stored(DB), null, 2)}\n`);
  }, 60_000);
} else {
  describe('the rows /v4 stores', () => {
    it('come from every route of /v4 that answers', () => {
      const routes = app.routes
        .filter(({ method, path }) => method === 'GET' && path.startsWith('/v4/'))
        .map(({ path }) => path);
      const asked = v4Paths.map((path) => path.split('?')[0]);
      const matches = (route: string) => {
        const pattern = new RegExp(`^${route.replace(/:\w+(\{[^}]*\})?/g, '[^/]+')}$`);
        return asked.some((path) => pattern.test(path));
      };
      expect(routes.length).toBeGreaterThan(80);
      expect([...new Set(routes)].filter((route) => !matches(route))).toEqual([
        // Stores the profile of whoever it draws, through the same call as /v4/users/{username}.
        '/v4/random/users',
      ]);
    });

    it('have the shape main writes, but for the lists it reads both ways and the fields added', async () => {
      const main = JSON.parse(readFileSync(MAIN, 'utf8')) as Record<string, string>;
      const { DB } = await ask(v4Paths);
      const differ = Object.entries(await stored(DB))
        .map(([key, shape]) => [key, withoutAdded(key, shape)])
        .filter(([key, shape]) => main[key] !== shape);
      const unknown = differ.filter(
        ([key, shape]) => !WITH_LAST_PAGE.test(key) || main[key] !== withoutLastPage(shape),
      );
      expect(unknown).toEqual([]);
      expect(differ.map(([key]) => key.split(' ')[1])).toEqual([
        'catalog:anime:21:episodes:page:1',
        'catalog:search:anime::page:1:type=1&status=1&o=9&w=2',
        'catalog:search:anime:title:page:1',
        'catalog:search:anime:title:page:2',
        'catalog:search:characters:name:page:1',
        'catalog:search:manga:title:page:1',
      ]);
    }, 60_000);

    it('answer null for the fields a row stored before them lacks, and the rest the same', async () => {
      const { DB, get } = await ask(v4Paths);
      const known = new Map<string, unknown>();
      const paths = v1Paths.filter((path) => ADDED.some((added) => added.path.test(path)));
      for (const path of paths) known.set(path, (await get(path)).body.data);
      for (const [table, key] of [
        ['catalog_lists', 'resource_key'],
        ['clubs', 'mal_id'],
      ]) {
        const { results } = await DB.prepare(`SELECT ${key} AS id, payload_json FROM ${table}`).all<{
          id: string;
          payload_json: string;
        }>();
        for (const { id, payload_json } of results) {
          const fields = ADDED.find(({ row }) => row.test(`${table} ${id} `))?.fields;
          if (!fields) continue;
          const old = JSON.stringify(JSON.parse(payload_json), (name, value) =>
            fields.includes(name) ? undefined : value,
          );
          expect(old, id).not.toBe(payload_json);
          await DB.prepare(`UPDATE ${table} SET payload_json=? WHERE ${key}=?`).bind(old, id).run();
        }
      }
      fakeMal(() => null);
      for (const path of paths) {
        const fields = ADDED.find((added) => added.path.test(path))?.fields as string[];
        const emptied = JSON.parse(JSON.stringify(known.get(path)), (name, value) =>
          fields.includes(name) ? null : value,
        );
        expect((await get(path)).body.data, path).toEqual(emptied);
        expect((await get(path.replace('/v1', '/v4'))).status, path).toBe(200);
      }
      expect(paths.length).toBeGreaterThan(10);
    }, 60_000);

    it('answer /v1 as its own would, with MyAnimeList down', async () => {
      const { get } = await ask(v4Paths);
      const own = await ask(v1Paths);
      const down = fakeMal(() => null);
      const differ: string[] = [];
      for (const path of v1Paths) {
        const [ofV4, alone] = [await get(path), await own.get(path)];
        const body = ({ text, headers }: typeof ofV4) => text.replaceAll(headers.get('x-request-id') as string, 'ID');
        if (ofV4.status !== 200 || body(ofV4) !== body(alone)) differ.push(`${path} ${ofV4.status}`);
      }
      expect(differ).toEqual([]);
      expect(down).toEqual([]);
    }, 60_000);
  });
}
