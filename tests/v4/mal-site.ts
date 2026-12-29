import { page } from './fake-mal';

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
  '/character/40/x/pics': 'pictures/anime-pics-valid.html',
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
/** MyAnimeList out of saved pages, for the routes past the first ones. */
export const site = (url: URL): string | null => {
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
