import jikan4 from 'jikan4.js';
import { expect, PROFILES, reads, refusal, run } from './check.mjs';

const { protocol, host, pathname } = new URL(process.env.JIKAN_BASE);
const jikan = new jikan4.Client({
  host,
  baseUri: pathname.replace(/^\/|\/$/g, ''),
  secure: protocol === 'https:',
  disableCaching: true,
});
const list = (entries, count) => {
  expect(entries.length === count, `${count} entries and not ${entries.length}`);
  expect(new Set(entries.map((entry) => entry.id)).size === count, 'no entry twice');
  return entries.map((entry) => entry.title?.default ?? entry.name).slice(0, 2);
};

await run('jikan4.js', {
  'an anime': async () => (await jikan.anime.get(1)).title.default,
  'an anime in full': async () => (await jikan.anime.getFull(1)).themeSongs.openings[0],
  'the cast': async () => (await jikan.anime.getCharacters(1))[0].voiceActors[0].person.name,
  'the episodes': async () => (await jikan.anime.getEpisodes(1, 0, 5))[0].title.default,
  'a manga': async () => (await jikan.manga.get(2)).authors[0].name,
  'a manga in full': async () => (await jikan.manga.getFull(2)).relations[0].relation,
  'a search across two pages': async () => list(await jikan.anime.search('gundam', {}, 20, 10), 10),
  'the catalogue': async () => `${(await jikan.anime.list(0, 2)).length} entries`,
  'a character search': async () => list(await jikan.characters.search('spike', {}, 0, 3), 3),
  'the ranking': async () => list(await jikan.top.listAnime({ filter: 'bypopularity' }, 0, 30), 30),
  'the current season': async () => list(await jikan.seasons.getNow(0, 12), 12),
  'the genres': async () => (await jikan.genres.listAnime())[0].name,
  'a random anime': async () => (await jikan.anime.random()).title.default,
  'an id that does not exist': async () => {
    expect((await jikan.anime.get(99999999)) === undefined, 'undefined');
    return 'undefined';
  },
  'an invalid request': async () => {
    const error = await refusal(() => jikan.anime.search('gundam', { type: 'Cartoon' }, 0, 1));
    expect(error.status === 400, `a 400 and not ${error}`);
    return error.error;
  },
  'a request that cannot be honoured': async () => {
    const error = await refusal(() => jikan.anime.search('', { orderBy: 'title' }, 0, 1));
    expect(error.status === 400, `a 400 and not ${error}`);
    return error.message;
  },
  // Not here: the relations of a club, which it asks for as a list with pages and never stops
  // asking, whoever answers.
  // It builds an object out of every answer, so each call reads the fields it needs.
  ...reads({
    'the staff': () => jikan.anime.getStaff(1),
    'an episode': () => jikan.anime.getEpisode(1, 1),
    'the news': () => jikan.anime.getNews(1, 0, 5),
    'the news of a manga': () => jikan.manga.getNews(2, 0, 5),
    'the recent recommendations': () => jikan.recommendations.getAnimeRecommendations(0, 5),
    'the recent recommendations of manga': () => jikan.recommendations.getMangaRecommendations(0, 5),
    'the topics': () => jikan.anime.getTopics(1),
    'the videos': () => jikan.anime.getVideos(1),
    'the episode videos': () => jikan.anime.getVideosEpisodes(1, 0, 5),
    'the pictures': () => jikan.anime.getPictures(1),
    'the statistics': () => jikan.anime.getStatistics(1),
    'the recommendations': () => jikan.anime.getRecommendations(1),
    'the updates': () => jikan.anime.getUserUpdates(1, 0, 5),
    'the reviews': () => jikan.anime.getReviews(1, 0, 5),
    'the relations': () => jikan.anime.getRelations(1),
    'the themes': () => jikan.anime.getThemes(1),
    'the links': () => jikan.anime.getExternal(1),
    'the streaming links': () => jikan.anime.getStreamingLinks(1),
    'the week': () => jikan.anime.listScheduled(0, 5),
    'the characters of a manga': () => jikan.manga.getCharacters(2),
    'the topics of a manga': () => jikan.manga.getTopics(2),
    'the pictures of a manga': () => jikan.manga.getPictures(2),
    'the statistics of a manga': () => jikan.manga.getStatistics(2),
    'the recommendations of a manga': () => jikan.manga.getRecommendations(2),
    'the updates of a manga': () => jikan.manga.getUserUpdates(2),
    // Of a finished one: a review of a title still publishing is preliminary, and those come only if asked for.
    'the reviews of a manga': () => jikan.manga.getReviews(1),
    'the relations of a manga': () => jikan.manga.getRelations(2),
    'the links of a manga': () => jikan.manga.getExternal(2),
    'a random manga': () => jikan.manga.random(),
    'a character in full': () => jikan.characters.getFull(1),
    'the anime of a character': () => jikan.characters.getAnime(1),
    'the manga of a character': () => jikan.characters.getManga(1),
    'the voices of a character': () => jikan.characters.getVoiceActors(1),
    'the pictures of a character': () => jikan.characters.getPictures(1),
    'the top characters': () => jikan.characters.listTop(0, 5),
    'a person search': () => jikan.people.search('seki', {}, 0, 3),
    'a person in full': () => jikan.people.getFull(1),
    'the roles of a person': () => jikan.people.getVoiceActors(1),
    'the pictures of a person': () => jikan.people.getPictures(1),
    'the top people': () => jikan.people.listTop(0, 5),
    'the producers': () => jikan.producers.list(0, 30),
    'a producer in full': () => jikan.producers.getFull(1),
    'the links of a producer': () => jikan.producers.getExternal(1),
    'the magazines': () => jikan.magazines.list(0, 30),
    'a club': () => jikan.clubs.get(1),
    'the members of a club': () => jikan.clubs.getMembers(1),
    'the staff of a club': () => jikan.clubs.getStaff(1),
    'the anime reviews': () => jikan.reviews.getAnimeReviews({}, 0, 5),
    'the manga reviews': () => jikan.reviews.getMangaReviews({}, 0, 5),
    'the seasons': () => jikan.seasons.list(),
    'the next season': () => jikan.seasons.getUpcoming(0, 5),
    'a past season': () => jikan.seasons.get('fall', 2020, 0, 5),
    'the statistics of a user': () => jikan.users.getStatistics('Xinil'),
    'the updates of a user': () => jikan.users.getUpdates('Xinil'),
    ...(PROFILES && {
      'a user': () => jikan.users.get('Xinil'),
      'a user in full': () => jikan.users.getFull('Xinil'),
      'the favorites of a user': () => jikan.users.getFavorites('Xinil'),
      'the recommendations of a user': () => jikan.users.getRecommendations('Xinil', 0, 5),
      'the friends of a user': () => jikan.users.getFriends('Xinil', 0, 5),
    }),
  }),
});
