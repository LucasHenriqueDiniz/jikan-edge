import { JikanClient } from '@tutkli/jikan-ts';
import ky from 'ky';
import { expect, PROFILES, reads, refusal, run } from './check.mjs';

const jikan = new JikanClient({ kyInstance: ky.create({ prefixUrl: process.env.JIKAN_BASE, retry: 0 }) });
const list = (answer, count) => {
  expect(answer.data.length === count, `${count} entries and not ${answer.data.length}`);
  expect(answer.data.every((entry) => Number.isInteger(entry.mal_id)), 'an id on each');
  expect(answer.pagination.items.count === count, 'the count of the page');
  return `${answer.data.map((entry) => entry.title ?? entry.name).slice(0, 2)}, ${answer.pagination.items.total}+`;
};

await run('jikan-ts', {
  'an anime': async () => (await jikan.anime.getAnimeById(1)).data.title,
  'an anime in full': async () => (await jikan.anime.getAnimeFullById(1)).data.theme.openings[0],
  'the cast': async () => (await jikan.anime.getAnimeCharacters(1)).data[0].voice_actors[0].person.name,
  'the episodes': async () => (await jikan.anime.getAnimeEpisodes(1)).data[0].title,
  'a manga': async () => (await jikan.manga.getMangaById(2)).data.authors[0].name,
  'a manga in full': async () => (await jikan.manga.getMangaFullById(2)).data.relations[0].entry[0].name,
  'a search with q, limit and page': async () =>
    list(await jikan.anime.getAnimeSearch({ q: 'gundam', limit: 6, page: 2 }), 6),
  'a search with sfw and an order': async () =>
    list(await jikan.anime.getAnimeSearch({ q: 'gundam', sfw: true, order_by: 'popularity', sort: 'asc' }), 25),
  'a manga search': async () => list(await jikan.manga.getMangaSearch({ q: 'berserk', limit: 3 }), 3),
  'a character search': async () => list(await jikan.characters.getCharacterSearch({ q: 'spike', limit: 3 }), 3),
  'the ranking': async () => list(await jikan.top.getTopAnime({ filter: 'bypopularity', limit: 10 }), 10),
  'the current season': async () => list(await jikan.seasons.getSeasonNow({ limit: 12 }), 12),
  'the genres': async () => (await jikan.genres.getAnimeGenres()).data[0].name,
  'a random anime': async () => (await jikan.random.getRandomAnime()).data.title,
  'an id that does not exist': async () => {
    const error = await refusal(() => jikan.anime.getAnimeById(99999999));
    expect(error.response.status === 404, 'a 404');
    return (await error.response.json()).type;
  },
  'an invalid request': async () => {
    const error = await refusal(() => jikan.anime.getAnimeSearch({ q: 'gundam', limit: 50 }));
    expect(error.response.status === 400, 'a 400');
    return (await error.response.json()).messages.limit[0];
  },
  // The types of this client are not checked when it runs, so one call of each group is enough.
  ...reads({
    'the news': () => jikan.anime.getAnimeNews(1, 1),
    'the reviews': () => jikan.anime.getAnimeReviews(1),
    'a character': () => jikan.characters.getCharacterFullById(1),
    'a person': () => jikan.people.getPersonFullById(1),
    'the producers': () => jikan.producers.getProducersSearch({ limit: 5 }),
    'the magazines': () => jikan.magazines.getMagazines({ limit: 5 }),
    'a club': () => jikan.clubs.getClubsById(1),
    'the week': () => jikan.schedules.getSchedules({ filter: 'monday' }),
    'the recommendations': () => jikan.recommendations.getRecentAnimeRecommendations(),
    'the promos': () => jikan.watch.getWatchRecentPromos(),
    'the statistics of a user': () => jikan.users.getUserStatistics('Xinil'),
    ...(PROFILES && { 'a user': () => jikan.users.getUserFullProfile('Xinil') }),
  }),
});
