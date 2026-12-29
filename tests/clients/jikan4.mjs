import jikan4 from 'jikan4.js';
import { expect, refusal, run } from './check.mjs';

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
});
