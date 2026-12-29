import { afterEach, describe, expect, it, vi } from 'vitest';
import { relations, slug, titleImages } from '../../src/http/v4/format/common';
import { fakeMal, instance, page, storeAnime, storedAnime } from './fake-mal';
import { NOT_STORED, REAL_ANSWERS, schemaProblems } from './jikan-schema';

afterEach(() => vi.restoreAllMocks());

const SEARCH = 'Search Anime - MyAnimeList.net Search Manga - MyAnimeList.net';
/** Saved pages of MyAnimeList, by path. */
const PAGES: Record<string, string> = {
  '/anime.php': page('search/anime-columns-real.html', SEARCH),
  '/manga.php': page('search/manga-columns-real.html', SEARCH),
  '/topanime.php': page('anime/top-anime-dates-real.html'),
  '/topmanga.php': page('manga/top-manga-page1.html'),
  '/anime/1': page('anime/detail-real.html', 'Score: <h2>Information</h2>'),
  '/manga/2': page('manga/detail-real.html', 'Score: <h2>Information</h2>'),
  '/anime/season': page('anime/season-now-real.html'),
  '/anime/season/later': page('anime/season-upcoming-real.html'),
  '/anime/season/2026/fall': page('anime/season-sections-real.html'),
  '/anime/1/x/characters': page('characters/anime-characters-valid.html', '<h2>Characters & Voice Actors</h2>'),
  '/anime/21/x/episode': page('episodes/one-piece-filler-real.html', '<h2 class="h2_overwrite">Episodes</h2>'),
  '/character.php': page('characters/top-characters-page1.html', 'Search Results'),
};
const serve = (url: URL) => {
  if (url.searchParams.get('cat') === 'genre') return page(`${url.pathname.slice(1, 6)}/genre-taxonomy.html`);
  if (url.pathname === '/character.php' && url.searchParams.has('q')) return page('characters/search-valid.html');
  return PAGES[url.pathname] ?? null;
};

describe('the first /v4 routes, against the official schema of Jikan', () => {
  it.each([
    ['/anime', '/v4/anime?q=frieren'],
    ['/manga', '/v4/manga?q=berserk'],
    ['/top/anime', '/v4/top/anime'],
    ['/top/manga', '/v4/top/manga'],
    ['/top/characters', '/v4/top/characters'],
    ['/anime/{id}', '/v4/anime/1'],
    ['/anime/{id}/full', '/v4/anime/1/full'],
    ['/anime/{id}/characters', '/v4/anime/1/characters'],
    ['/anime/{id}/episodes', '/v4/anime/21/episodes'],
    ['/manga/{id}', '/v4/manga/2'],
    ['/manga/{id}/full', '/v4/manga/2/full'],
    ['/characters', '/v4/characters?q=spike'],
    ['/genres/anime', '/v4/genres/anime'],
    ['/genres/manga', '/v4/genres/manga'],
    ['/seasons/now', '/v4/seasons/now'],
    ['/seasons/upcoming', '/v4/seasons/upcoming'],
    ['/seasons/{year}/{season}', '/v4/seasons/2026/fall'],
  ])('%s has every field, and no other', async (route, path) => {
    fakeMal(serve);
    const { status, body } = await instance().get(path);
    expect(status).toBe(200);
    expect([body.data].flat().length).toBeGreaterThan(0);
    expect(schemaProblems(route, body, [...REAL_ANSWERS, ...NOT_STORED])).toEqual([]);
  });

  it('a stored title fills a list row whole, and the catalogue and the random pick are stored titles', async () => {
    const asked = fakeMal(serve);
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(52991));
    const { body } = await get('/v4/top/anime?limit=1&page=1');
    const [stored] = (await get('/v4/anime')).body.data;
    expect(schemaProblems('/anime', await get('/v4/anime').then((answer) => answer.body))).toEqual([]);
    expect(schemaProblems('/random/anime', (await get('/v4/random/anime')).body)).toEqual([]);
    expect(stored.title).toBe('Title 52991');
    expect(body.data).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });

  it('a title stored in the first version, with its genres as names, still answers every field', async () => {
    const { DB, get } = instance();
    const old = { ...storedAnime(5), genres: ['Action'], broadcast: 'Saturdays' } as never;
    await storeAnime(DB, old, 'anime-html-v1');
    const { body } = await get('/v4/anime');
    expect(schemaProblems('/anime', body, [...REAL_ANSWERS, ...NOT_STORED])).toEqual([]);
    expect(body.data[0]).toMatchObject({ mal_id: 5, title: 'Title 5', genres: [] });
  });
});

describe('the values Jikan writes in its own way', () => {
  it('the thumbnails of a trailer come from its id, and a synopsis nobody wrote is null', async () => {
    const { DB, get } = instance();
    const trailer = { youtubeId: 'abc', url: 'https://www.youtube.com/watch?v=abc', embedUrl: 'https://e/abc' };
    const synopsis = 'No synopsis information has been added to this title. Help improve our database.';
    await storeAnime(DB, storedAnime(1, { trailer, synopsis }));
    const [title] = (await get('/v4/anime')).body.data;
    expect(title.synopsis).toBeNull();
    expect(title.trailer.images).toMatchObject({
      image_url: 'https://img.youtube.com/vi/abc/default.jpg',
      maximum_image_url: 'https://img.youtube.com/vi/abc/maxresdefault.jpg',
    });
  });

  it.each([
    ['Naruto: Shippuuden', 'Naruto__Shippuuden'],
    ['Yu☆Gi☆Oh! Duel Monsters', 'Yu☆Gi☆Oh_Duel_Monsters'],
    ["9: Ruler's Crown - Branch X", '9__Rulers_Crown_-_Branch_X'],
    ['Steins;Gate', 'Steins_Gate'],
  ])('the address of %s', (name, slugged) => expect(slug(name)).toBe(slugged));

  it('an image MyAnimeList printed as webp has its jpg too', () => {
    const { jpg, webp } = titleImages('https://cdn.myanimelist.net/images/manga/3/288818.webp');
    expect(jpg.small_image_url).toBe('https://cdn.myanimelist.net/images/manga/3/288818t.jpg');
    expect(webp.large_image_url).toBe('https://cdn.myanimelist.net/images/manga/3/288818l.webp');
  });

  it('dates, duration, broadcast, titles, references and the empty background', async () => {
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(1));
    const [title] = (await get('/v4/anime')).body.data;
    expect(title).toMatchObject({
      aired: {
        from: '1998-04-03T00:00:00+00:00',
        to: null,
        prop: { from: { day: 3, month: 4, year: 1998 }, to: { day: null, month: null, year: null } },
        string: 'Apr 3, 1998 to ?',
      },
      duration: '24 min per ep',
      broadcast: { day: 'Saturdays', time: '01:00', timezone: 'Asia/Tokyo', string: 'Saturdays at 01:00 (JST)' },
      background: '',
      titles: [
        { type: 'Default', title: 'Title 1' },
        { type: 'Synonym', title: 'Other' },
        { type: 'Japanese', title: 'タイトル' },
      ],
      studios: [{ mal_id: 14, type: 'anime', name: 'Sunrise' }],
      explicit_genres: [],
      images: {
        jpg: { small_image_url: 'https://cdn.myanimelist.net/images/anime/1/1t.jpg' },
        webp: { large_image_url: 'https://cdn.myanimelist.net/images/anime/1/1l.webp' },
      },
    });
  });

  it.each([
    ['Jul 2026 to ?', '2026-07-01T00:00:00+00:00', { day: 1, month: 7, year: 2026 }],
    ['2001 to 2004', '2001-01-01T00:00:00+00:00', { day: 1, month: 1, year: 2001 }],
    ['Not available', null, { day: null, month: null, year: null }],
  ])('a date with a part missing: %s', async (string, from, parts) => {
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(1, { aired: { from: null, to: null, string } }));
    const [title] = (await get('/v4/anime')).body.data;
    expect(title.aired).toMatchObject({ from, prop: { from: parts }, string });
  });

  it('a title with no score has neither the votes', async () => {
    const { DB, get } = instance();
    await storeAnime(DB, storedAnime(1, { score: null, scoredBy: 12, rank: null }));
    expect((await get('/v4/anime')).body.data[0]).toMatchObject({ score: null, scored_by: null, rank: null });
  });

  it('the relations of a title come grouped, with a link made of the name', () => {
    const entries = [
      { relation: 'Sequel', malId: 1735, type: 'anime' as const, title: 'Naruto: Shippuuden' },
      { relation: 'Side Story', malId: 34, type: 'manga' as const, title: 'Di Gi Charat' },
      { relation: 'Sequel', malId: 7, type: 'anime' as const, title: 'Zero-G' },
    ];
    const link = (path: string) => `https://myanimelist.net/${path}`;
    expect(relations(entries)).toEqual([
      {
        relation: 'Sequel',
        entry: [
          { mal_id: 1735, type: 'anime', name: 'Naruto: Shippuuden', url: link('anime/1735/Naruto__Shippuuden') },
          { mal_id: 7, type: 'anime', name: 'Zero-G', url: link('anime/7/Zero-G') },
        ],
      },
      {
        relation: 'Side Story',
        entry: [{ mal_id: 34, type: 'manga', name: 'Di Gi Charat', url: link('manga/34/Di_Gi_Charat') }],
      },
    ]);
  });
});
