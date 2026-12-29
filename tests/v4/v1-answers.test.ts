import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  charactersPage,
  fakeMal,
  instance,
  page,
  rankingPage,
  rows,
  searchPage,
  storeAnime,
  storedAnime,
} from './fake-mal';

// The answers of /v1 that share code with /v4, taken from `main` before /v4 existed (3760c96, 2026-12-29).
// The snapshot was written by this same file run over that tree; what it holds is a hash of the whole body
// and of the headers a client reads. A change here is a change to /v1.
//
// The fields added since then are taken out before the hash, so what they leave has to be what there was.
const ADDED = /"(titleRomaji|forumUrl)":(null|"[^"]*"),/g;

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-29T12:00:00.000Z') }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const PAGES: Record<string, string> = {
  '/anime/1': page('anime/detail-real.html', 'Score: <h2>Information</h2>'),
  '/manga/2': page('manga/detail-real.html', 'Score: <h2>Information</h2>'),
  '/anime/season': page('anime/season-now-real.html'),
  '/anime/season/later': page('anime/season-upcoming-real.html'),
  '/anime/season/2026/fall': page('anime/season-sections-real.html'),
  '/anime/1/x/characters': page('characters/anime-characters-valid.html', '<h2>Characters & Voice Actors</h2>'),
  '/anime/21/x/episode': page('episodes/one-piece-filler-real.html', '<h2 class="h2_overwrite">Episodes</h2>'),
};
const serve = (url: URL): string | null => {
  const media = url.pathname.slice(1, 6) as 'anime' | 'manga';
  if (url.searchParams.get('cat') === 'genre') return page(`${media}/genre-taxonomy.html`);
  if (/^\/(anime|manga)\.php$/.test(url.pathname)) return searchPage(media, rows(180), url);
  if (/^\/top(anime|manga)\.php$/.test(url.pathname))
    return rankingPage(url.pathname.slice(4, 9) as 'anime' | 'manga', rows(180), url);
  if (url.pathname === '/character.php')
    return url.searchParams.has('q') ? charactersPage(rows(180), url) : page('characters/top-characters-page1.html');
  return PAGES[url.pathname] ?? null;
};

const PATHS = [
  '/v1/anime?q=title',
  '/v1/anime?q=title&page=2',
  '/v1/anime?q=title&page=4',
  '/v1/anime?q=title&page=5',
  '/v1/anime?q=title&limit=20&page=3',
  '/v1/anime?type=tv&status=airing&order_by=score',
  '/v1/anime?q=title&limit=0',
  '/v1/manga?q=title&limit=40&page=2',
  '/v1/characters?q=name',
  '/v1/characters?q=name&limit=30&page=2',
  '/v1/top/anime',
  '/v1/top/anime?filter=bypopularity&limit=10&page=2',
  '/v1/top/anime?filter=airing&page=2',
  '/v1/top/anime?genres=1',
  '/v1/top/manga?limit=10',
  '/v1/top/characters',
  '/v1/seasons/now',
  '/v1/seasons/now?limit=5&page=2',
  '/v1/seasons/upcoming',
  '/v1/seasons/2026/fall',
  '/v1/genres/anime',
  '/v1/genres/manga',
  '/v1/anime/1',
  '/v1/anime/1/full',
  '/v1/anime/1/characters',
  '/v1/anime/21/episodes',
  '/v1/anime/21/episodes?page=2',
  '/v1/manga/2',
  '/v1/manga/2/full',
  '/v1/random/anime',
  '/v1/anime/404404',
  '/v1/anime?nope=1',
  '/v1/nope',
  '/nope',
];

it('no answer of /v1 changed', async () => {
  const asked = fakeMal(serve);
  const { DB, get } = instance();
  await storeAnime(DB, storedAnime(7));
  const answers: string[] = [];
  // Twice, for the answer that is read back from the database.
  for (const path of [...PATHS, ...PATHS]) {
    const { status, headers, text } = await get(path);
    const kept = ['x-cache-status', 'cache-control', 'content-type', 'x-stale-reason'].map((name) => headers.get(name));
    // The random pick has more than one stored title to choose from by its second round.
    const body = path.includes('random')
      ? ''
      : text.replaceAll(headers.get('x-request-id') as string, 'ID').replace(ADDED, '');
    const digest = createHash('sha256')
      .update(JSON.stringify([kept, body]))
      .digest('hex')
      .slice(0, 16);
    answers.push(`${status} ${path} ${headers.get('x-cache-status')} ${digest}`);
  }
  expect(answers).toMatchSnapshot();
  expect(asked.map((url) => url.replace('https://myanimelist.net', ''))).toMatchSnapshot();
}, 30_000);
