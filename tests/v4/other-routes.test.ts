import { afterEach, describe, expect, it, vi } from 'vitest';
import { episodeDetail, staffMember } from '../../src/http/v4/format/media';
import { moment } from '../../src/http/v4/format/moment';
import { PersonRepository } from '../../src/repositories/person.repository';
import type { PersonDetail } from '../../src/domain/person';
import { fakeMal, instance, page, storeAnime, storedAnime } from './fake-mal';
import { NOT_PRINTED, NOT_STORED, REAL_ANSWERS, schemaProblems } from './jikan-schema';

afterEach(() => vi.restoreAllMocks());

// A saved excerpt has the part of the page a parser reads, and not always what says which page it is.
const MARKERS = [
  '<h1 class="title-name"></h1><div id="content"></div><i class="reviews-horiznav-nav-sort-block"></i>',
  '<h2>Synopsis</h2><h2>Summary Stats</h2><h2>Related News</h2><h2>Recent Forum Discussion</h2><h2>Reviews</h2>',
  '<h2>Recommendations</h2><h2>Pictures</h2><h2>Characters & Voice Actors</h2><h2>Characters</h2><h2>Staff</h2>',
  '<b>Club Stats</b> Search Results Profile Anime Stats Favorites Last Anime Updates Friends Clubs',
  '<i class="js-fancybox-video video-list recommendations-user-recs-text review-element season/1"></i>',
  '<div class="club-list page-forum"></div><div class="page-forum"></div><h2 class="mb8">News</h2>',
  '<a>Make a recommendation</a><i class="genre-name-link seasonal-anime"></i> Score: <h2>Information</h2>',
  '<a href="?go=voiceactor&do=addpic"></a>',
].join('');
const withMarkers = (html: string) => html.replace('</body>', () => `<!-- ${MARKERS} --></body>`);
const saved = (name: string) => withMarkers(page(name));
const made = (body: string) =>
  withMarkers(`<html><head><title>- MyAnimeList.net</title></head><body>${body}${' '.repeat(600)}</body></html>`);

const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
/** Lists that are only taken whole, longer than any saved excerpt. */
const directory = (path: string) =>
  made(
    numbers(1200)
      .map(
        (id) =>
          `<a href="/${path}/${id}/Name_${id}" class="genre-name-link">${id === 1 ? 'Studio Pierrot' : `Name ${id}`} (${id * 3})</a>`,
      )
      .join(''),
  );
const archive = made(
  numbers(40)
    .map((year) => `<a href="https://myanimelist.net/anime/season/${1980 + year}/fall">Fall</a>`)
    .join(''),
);
const airing = (malId: number, members: number, typeId = 1) =>
  `<div class="js-seasonal-anime js-anime-type-all js-anime-type-${typeId}"><h2 class="h2_anime_title"><a href="https://myanimelist.net/anime/${malId}/X" class="link-title">Name ${malId}</a></h2><span class="js-members">${members}</span><span class="js-score">8.00</span><span class="js-start_date">20260101</span><img data-src="https://cdn.myanimelist.net/x.jpg"></div>`;
const week = made(
  `<div class="anime-header">Monday</div>${airing(1, 500)}${airing(2, 100)}${airing(3, 900, 3)}
  <div class="anime-header">Friday</div>${airing(4, 300)}<i class="seasonal-anime"></i>`,
);

/** Saved pages of MyAnimeList, by path. */
const PAGES: Record<string, string> = {
  '/anime/1': 'anime/detail-one-piece-real.html',
  '/anime/1/x/characters': 'characters/anime-characters-valid.html',
  '/manga/2/x/characters': 'characters/manga-characters-valid.html',
  '/anime/1/x/episode/1': 'episodes/episode-detail-recap-real.html',
  '/anime/1/x/news': 'news/anime-page-1-real.html',
  '/manga/2/x/news': 'news/manga-news-item-without-picture-real.html',
  '/anime/1/x/forum': 'forum/anime-forum-valid.html',
  '/manga/2/x/forum': 'forum/anime-forum-thousands-real.html',
  '/anime/1/x/video': 'videos/one-piece-page-2-real.html',
  '/anime/1/x/pics': 'pictures/anime-pics-valid.html',
  '/manga/2/x/pics': 'pictures/anime-pics-valid.html',
  '/people/118/x/pics': 'pictures/person-pics-real.html',
  '/anime/1/x/moreinfo': 'anime/moreinfo-valid.html',
  '/manga/2/x/moreinfo': 'anime/moreinfo-valid.html',
  '/anime/1/x/userrecs': 'recommendations/anime-title-recs-valid.html',
  '/anime/1/x/reviews': 'reviews/one-piece-title-reviews-real.html',
  '/manga/2/x/reviews': 'reviews/one-piece-title-reviews-real.html',
  '/character/40': 'characters/full-valid.html',
  '/people/1': 'people/full-valid.html',
  '/people/2': 'people/media-valid.html',
  '/people.php': 'people/top-people-page1.html',
  '/clubs.php': 'clubs/index-valid.html',
  '/anime/producer/1': 'producers/full-valid.html',
  '/recommendations.php': 'recommendations/anime-valid.html',
  '/reviews.php': 'reviews/anime-feed-reactions-real.html',
  '/watch/episode': 'watch/episodes-valid.html',
  '/watch/episode/popular': 'watch/episodes-valid.html',
  '/watch/promotion': 'watch/promos-page-1-real.html',
  '/watch/promotion/popular': 'watch/promos-valid.html',
  '/users.php': 'users/search-list-valid.html',
  '/profile/Xinil': 'users/profile-real.html',
  '/profile/Xinil/friends': 'users/friends-valid.html',
  '/profile/Xinil/clubs': 'users/clubs-valid.html',
  '/profile/Xinil/reviews': 'reviews/anime-valid.html',
  '/profile/Xinil/recommendations': 'recommendations/anime-valid.html',
  '/animelist/Xinil': 'users/anime-list-modern.html',
  '/mangalist/Xinil': 'users/manga-list-modern.html',
};
const berserk = saved('manga/detail-real.html').replace(
  '</body>',
  () => `${page('manga/relations-berserk-real.html')}</body>`,
);
const serve = (url: URL) => {
  if (url.pathname === '/manga/2') return berserk;
  if (url.pathname === '/anime/producer') return directory('anime/producer');
  if (url.pathname === '/manga/magazine') return directory('manga/magazine');
  if (url.pathname === '/anime/season/archive') return archive;
  if (url.pathname === '/anime/season/schedule') return week;
  if (url.pathname.endsWith('/x/stats'))
    return saved(
      url.searchParams.has('show') || url.pathname.startsWith('/manga')
        ? 'userupdates/manga-page-1-real.html'
        : 'statistics/anime-stats-valid.html',
    );
  if (url.pathname === '/people.php' && url.searchParams.has('q')) return saved('people/search-valid.html');
  if (url.pathname === '/clubs.php' && url.searchParams.get('t') === 'members')
    return saved('clubs/members-valid.html');
  if (url.pathname === '/clubs.php' && url.searchParams.has('cid')) return saved('clubs/detail-valid.html');
  return PAGES[url.pathname] ? saved(PAGES[url.pathname]) : null;
};

describe('the other /v4 routes, against the official schema of Jikan', () => {
  it.each([
    ['/anime/{id}/staff', '/v4/anime/1/staff'],
    ['/anime/{id}/episodes/{episode}', '/v4/anime/1/episodes/1'],
    ['/anime/{id}/news', '/v4/anime/1/news'],
    ['/anime/{id}/forum', '/v4/anime/1/forum'],
    ['/anime/{id}/videos', '/v4/anime/1/videos'],
    ['/anime/{id}/videos/episodes', '/v4/anime/1/videos/episodes'],
    ['/anime/{id}/pictures', '/v4/anime/1/pictures'],
    ['/anime/{id}/statistics', '/v4/anime/1/statistics'],
    ['/anime/{id}/moreinfo', '/v4/anime/1/moreinfo'],
    ['/anime/{id}/recommendations', '/v4/anime/1/recommendations'],
    ['/anime/{id}/reviews', '/v4/anime/1/reviews'],
    ['/anime/{id}/relations', '/v4/anime/1/relations'],
    ['/anime/{id}/themes', '/v4/anime/1/themes'],
    ['/anime/{id}/external', '/v4/anime/1/external'],
    ['/anime/{id}/streaming', '/v4/anime/1/streaming'],
    ['/manga/{id}/characters', '/v4/manga/2/characters'],
    ['/manga/{id}/news', '/v4/manga/2/news'],
    ['/manga/{id}/forum', '/v4/manga/2/forum'],
    ['/manga/{id}/pictures', '/v4/manga/2/pictures'],
    ['/manga/{id}/moreinfo', '/v4/manga/2/moreinfo'],
    ['/manga/{id}/userupdates', '/v4/manga/2/userupdates'],
    ['/manga/{id}/reviews', '/v4/manga/2/reviews'],
    ['/manga/{id}/relations', '/v4/manga/2/relations'],
    ['/manga/{id}/external', '/v4/manga/2/external'],
    ['/characters/{id}', '/v4/characters/40'],
    ['/characters/{id}/full', '/v4/characters/40/full'],
    ['/characters/{id}/anime', '/v4/characters/40/anime'],
    ['/characters/{id}/manga', '/v4/characters/40/manga'],
    ['/characters/{id}/voices', '/v4/characters/40/voices'],
    ['/people', '/v4/people?q=seki'],
    ['/top/people', '/v4/top/people'],
    ['/people/{id}', '/v4/people/1'],
    ['/people/{id}/full', '/v4/people/1/full'],
    ['/people/{id}/anime', '/v4/people/2/anime'],
    ['/people/{id}/voices', '/v4/people/1/voices'],
    ['/people/{id}/pictures', '/v4/people/118/pictures'],
    ['/producers', '/v4/producers'],
    ['/producers/{id}', '/v4/producers/1'],
    ['/producers/{id}/full', '/v4/producers/1/full'],
    ['/producers/{id}/external', '/v4/producers/1/external'],
    ['/magazines', '/v4/magazines'],
    ['/clubs', '/v4/clubs'],
    ['/clubs/{id}', '/v4/clubs/1'],
    ['/clubs/{id}/members', '/v4/clubs/1/members'],
    ['/clubs/{id}/staff', '/v4/clubs/1/staff'],
    ['/clubs/{id}/relations', '/v4/clubs/1/relations'],
    ['/recommendations/anime', '/v4/recommendations/anime'],
    ['/recommendations/manga', '/v4/recommendations/manga'],
    ['/seasons', '/v4/seasons'],
    ['/schedules', '/v4/schedules'],
    ['/watch/episodes', '/v4/watch/episodes'],
    ['/watch/episodes/popular', '/v4/watch/episodes/popular'],
    ['/watch/promos', '/v4/watch/promos'],
    ['/watch/promos/popular', '/v4/watch/promos/popular'],
    ['/users', '/v4/users?q=xinil'],
    ['/users/{username}', '/v4/users/Xinil'],
    ['/users/{username}/full', '/v4/users/Xinil/full'],
    ['/users/{username}/statistics', '/v4/users/Xinil/statistics'],
    ['/users/{username}/favorites', '/v4/users/Xinil/favorites'],
    ['/users/{username}/userupdates', '/v4/users/Xinil/userupdates'],
    ['/users/{username}/friends', '/v4/users/Xinil/friends'],
    ['/users/{username}/recommendations', '/v4/users/Xinil/recommendations'],
    ['/users/{username}/clubs', '/v4/users/Xinil/clubs'],
  ])('%s has every field, and no other', async (route, path) => {
    fakeMal(serve);
    const { status, body, text } = await instance().get(path);
    expect(status, text.slice(0, 300)).toBe(200);
    expect([body.data].flat().length, 'an empty list proves nothing').toBeGreaterThan(0);
    expect(schemaProblems(route, body, [...REAL_ANSWERS, ...NOT_STORED, ...NOT_PRINTED])).toEqual([]);
  });
});

describe('the lists of the other routes', () => {
  const ids = (body: { data: { mal_id: number }[] }) => body.data.map((entry) => entry.mal_id);

  it.each(['producers', 'magazines'])('%s are read whole: page, letter and order', async (list) => {
    const asked = fakeMal(serve);
    const { get } = instance();
    const { body } = await get(`/v4/${list}?page=3&limit=20`);
    expect(body.pagination).toEqual({
      last_visible_page: 60,
      has_next_page: true,
      current_page: 3,
      items: { count: 20, total: 1200, per_page: 20 },
    });
    expect(ids(body)[0]).toBe(41);
    expect(ids((await get(`/v4/${list}?order_by=count&sort=desc&limit=2`)).body)).toEqual([1200, 1199]);
    expect(ids((await get(`/v4/${list}?letter=s`)).body)).toEqual([1]);
    expect(ids((await get(`/v4/${list}?q=name 77&limit=3`)).body)).toEqual([77, 770, 771]);
    expect(asked).toHaveLength(1);
  });

  it('a stored producer fills its row, and the page of one has the count of the list', async () => {
    fakeMal(serve);
    const { get } = instance();
    expect((await get('/v4/producers/1')).body.data).toMatchObject({
      count: 3,
      established: '1979-05-01T00:00:00+00:00',
    });
    expect((await get('/v4/producers?limit=1')).body.data[0]).toMatchObject({
      favorites: 6417,
      established: '1979-05-01T00:00:00+00:00',
    });
  });

  it('the week has the TV series alone, the fewest members first, as Jikan had it', async () => {
    fakeMal(serve);
    const { get } = instance();
    expect(ids((await get('/v4/schedules')).body)).toEqual([2, 4, 1]);
    expect(ids((await get('/v4/schedules?filter=monday')).body)).toEqual([2, 1]);
    expect(ids((await get('/v4/schedules/friday')).body)).toEqual([4]);
    expect((await get('/v4/schedules/someday')).status).toBe(400);
  });

  it('the people of the catalogue are the stored ones, and a pick is one of them', async () => {
    fakeMal(serve);
    const { DB, get } = instance();
    const stored = {
      malId: 118,
      url: null,
      name: 'Kamiya, Hiroshi',
      givenName: '浩史',
      familyName: '神谷',
      alternateNames: 'ヒロC',
      birthday: 'Jan 28, 1975',
      website: null,
      imageUrl: null,
      about: null,
      favorites: 5,
      fetchedAt: '2026-12-29T00:00:00.000Z',
    } as unknown as PersonDetail;
    await new PersonRepository(DB).put(stored, stored.fetchedAt, 'person-html-v2');
    const { body } = await get('/v4/people');
    expect(body.data[0]).toMatchObject({
      mal_id: 118,
      name: 'Hiroshi Kamiya',
      url: 'https://myanimelist.net/people/118/Hiroshi_Kamiya',
      birthday: '1975-01-28T00:00:00+00:00',
      alternate_names: [],
    });
    expect(schemaProblems('/people', body)).toEqual([]);
    expect(schemaProblems('/random/people', (await get('/v4/random/people')).body)).toEqual([]);
  });

  it.each([
    '/v4/people?order_by=birthday',
    '/v4/producers?order_by=favorites',
    '/v4/clubs?q=bebop',
    '/v4/anime/1/forum?filter=episode',
    '/v4/users',
    '/v4/users?q=xinil&gender=male',
    '/v4/users/Xinil/friends?page=2',
  ])('%s says why it cannot be answered', async (path) => {
    const asked = fakeMal(serve);
    const { status, body } = await instance().get(path);
    expect(status).toBe(400);
    expect((body as unknown as { message: string }).message.length).toBeGreaterThan(20);
    expect(asked).toEqual([]);
  });

  it('reviews leave out the preliminary ones and the spoilers until they are asked for', async () => {
    const asked = fakeMal(serve);
    const { get } = instance();
    await get('/v4/anime/1/reviews');
    await get('/v4/anime/1/reviews?preliminary=true&spoilers=true');
    expect(asked[0]).toContain('preliminary=off&spoiler=off');
    expect(asked[1]).toContain('preliminary=on&spoiler=on');
  });

  it.each(['anime', 'manga'])('the %s list of a user, whole and by status', async (media) => {
    fakeMal(serve);
    const { DB, get } = instance();
    const { status, body, text } = await get(`/v4/users/Xinil/${media}list`);
    expect(status, text.slice(0, 200)).toBe(200);
    const [first] = body.data;
    const statusField = media === 'anime' ? 'watching_status' : 'reading_status';
    expect(Object.keys(body)).toEqual(['data']);
    expect(first[statusField]).toBeGreaterThan(0);
    expect(first[media].url).toContain(`/${media}/${first[media].mal_id}/`);
    const completed = (await get(`/v4/users/Xinil/${media}list?status=completed`)).body.data;
    expect(completed).toEqual(body.data.filter((entry: Record<string, unknown>) => entry[statusField] === 2));
    expect((await get(`/v4/users/Xinil/${media}list?status=airing`)).status).toBe(400);
    if (media === 'manga') return;
    await storeAnime(DB, storedAnime(first.anime.mal_id));
    const filled = (await get('/v4/users/Xinil/animelist')).body.data[0];
    expect(filled.anime).toMatchObject({ season: 'spring', year: 1998, studios: [{ name: 'Sunrise' }] });
  });
});

describe('the values the other routes write in their own way', () => {
  it.each([
    ['Asteroid Blues (アステロイド・ブルース)', 'Asteroid Blues', 'アステロイド・ブルース'],
    ['Kita (Part 1) (北（前）(1))', 'Kita (Part 1)', '北（前）(1)'],
    ['Tensai', 'Tensai', null],
    [null, null, null],
  ])('an episode, with its other titles out of "%s"', (titleAlternative, title_romanji, title_japanese) => {
    const entry = {
      malId: 1,
      episode: 3,
      title: 'Blues',
      titleAlternative,
      duration: '00:24:10',
      aired: 'Oct 24, 1998(JST)',
      synopsis: null,
      filler: false,
      recap: false,
    };
    expect(episodeDetail(entry, 'Cowboy Bebop')).toMatchObject({
      mal_id: 3,
      url: 'https://myanimelist.net/anime/1/Cowboy_Bebop/episode/3',
      title_romanji,
      title_japanese,
      duration: 1450,
      aired: '1998-10-24T00:00:00+09:00',
    });
  });

  it('a role with a comma inside its parentheses is one role', () => {
    const role = 'Director, Storyboard (eps 1, 5)';
    expect(staffMember({ malId: 1, name: 'Seki, Tomokazu', imageUrl: null, role }).positions).toEqual([
      'Director',
      'Storyboard (eps 1, 5)',
    ]);
  });

  it('the about of a user is an object, as Jikan answered it', async () => {
    fakeMal(serve);
    expect(Object.keys((await instance().get('/v4/users/Xinil/about')).body.data)).toEqual(['about']);
  });

  it.each([
    ['24 seconds ago', '2026-12-29T15:35:36+00:00'],
    ['1 hour ago', '2026-12-29T14:36:00+00:00'],
    ['Today, 3:04 AM', '2026-12-29T11:04:00+00:00'],
    ['Yesterday, 12:30 AM', '2026-12-28T08:30:00+00:00'],
    ['Dec 2, 1:00 PM', '2026-12-02T21:00:00+00:00'],
    ['Dec 30, 1:00 PM', '2025-12-30T21:00:00+00:00'],
    ['Nov 5, 2018 2:27 PM', '2018-11-05T22:27:00+00:00'],
    ['Jul 19, 2023 10:33 AM', '2023-07-19T17:33:00+00:00'],
    ['Aug 24, 2008', '2008-08-24T00:00:00+00:00'],
    ['Never', null],
  ])('the time "%s", printed in Pacific time', (text, iso) =>
    expect(moment(text, '2026-12-29T15:36:00.000Z')).toBe(iso),
  );
});
