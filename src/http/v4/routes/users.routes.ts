import type { UserMediaListEntry } from '../../../domain/list-entry';
import { readSlice } from '../../../services/list-slice';
import { MAX_LIST_ENTRIES } from '../../../services/user.service';
import { USER_SEARCH_PAGE_SIZE } from '../../../source/mal-urls';
import type { App, AppContext } from '../../app-context';
import { NO_STORE } from '../../caching';
import { NotServed } from '../errors';
import { mediaOf } from '../format/common';
import { listedReview, recommendation } from '../format/review';
import {
  animeListEntry,
  favorites,
  foundUser,
  friend,
  mangaListEntry,
  profile,
  userStatistics,
  userUpdates,
} from '../format/user';
import { pagination } from '../pagination';
import { type JikanAnswer, type JikanServices, jikanRoute, listPart } from '../route';
import { searchText } from '../titles';
import { onlyPage } from './feeds.routes';

const LIST_PAGE = 300;

// Jikan's names of the parts of a list, with the status this API stores.
const LIST_STATUS = {
  anime: {
    watching: 'watching',
    completed: 'completed',
    onhold: 'on hold',
    dropped: 'dropped',
    plantowatch: 'plan to watch',
  },
  manga: {
    reading: 'reading',
    completed: 'completed',
    onhold: 'on hold',
    dropped: 'dropped',
    plantoread: 'plan to read',
  },
} as const;

const nameOf = (c: AppContext) => c.req.param('username') as string;

export function registerJikanUsers(app: App, services: JikanServices): void {
  const { userService, searchService, randomService, catalogueService } = services;
  const at = '/v4/users/:username';

  jikanRoute(app, '/v4/users', async (c, query) => {
    const part = listPart(query);
    const q = searchText(query);
    for (const name of ['gender', 'location', 'maxAge', 'minAge'])
      if (query.text(name) && query.text(name) !== 'any')
        throw new NotServed(`This API searches users by name alone, with no "${name}".`);
    if (q === undefined) throw new NotServed('MyAnimeList has no list of every user. Add "q" with a name.');
    const service = searchService(c);
    const result = await readSlice({ ...part, pageSize: USER_SEARCH_PAGE_SIZE }, async (page) => {
      const found = await service.users(q, page, c.get('requestId'));
      // A user has no id here, so the place in the list is what tells one from another.
      const place = (page - 1) * USER_SEARCH_PAGE_SIZE;
      return { ...found, data: found.data.map((user, index) => ({ ...user, malId: place + index })) };
    });
    const list = pagination(part.page, part.limit, { ...result, count: result.data.length });
    const { last_visible_page, has_next_page } = list;
    return {
      body: { pagination: { last_visible_page, has_next_page }, data: result.data.map(foundUser) },
      from: result,
    };
  });

  jikanRoute(app, '/v4/random/users', async (c) => {
    const picked = await randomService(c).pickUser();
    const result = await userService(c).profile(picked.username, c.get('requestId'));
    c.header('X-Cache-Status', 'local');
    c.header('Cache-Control', NO_STORE);
    return { body: { data: profile(result.data, result.fetchedAt) } };
  });

  jikanRoute(app, at, async (c) => {
    const result = await userService(c).profile(nameOf(c), c.get('requestId'));
    return { body: { data: profile(result.data, result.fetchedAt) }, from: result };
  });
  jikanRoute(app, `${at}/full`, async (c) => {
    const result = await userService(c).fullProfile(nameOf(c), c.get('requestId'));
    const user = result.data;
    const data = {
      ...profile(user.profile, result.fetchedAt),
      statistics: userStatistics(user.statistics),
      favorites: favorites(user.favorites),
      updates: userUpdates(user.updates, result.fetchedAt),
      about: user.profile.about,
      // Where a user's links are is a page MyAnimeList does not show this server.
      external: [],
    };
    return { body: { data }, from: result };
  });
  jikanRoute(app, `${at}/statistics`, async (c) => {
    const result = await userService(c).statistics(nameOf(c), c.get('requestId'));
    return { body: { data: userStatistics(result.data) }, from: result };
  });
  jikanRoute(app, `${at}/favorites`, async (c) => {
    const result = await userService(c).favoritesFor(nameOf(c), c.get('requestId'));
    return { body: { data: favorites(result.data) }, from: result };
  });
  jikanRoute(app, `${at}/userupdates`, async (c) => {
    const result = await userService(c).userUpdates(nameOf(c), c.get('requestId'));
    return { body: { data: userUpdates(result.data, result.fetchedAt) }, from: result };
  });
  jikanRoute(app, `${at}/about`, async (c) => {
    const result = await userService(c).about(nameOf(c), c.get('requestId'));
    return { body: { data: { about: result.data.about } }, from: result };
  });

  /** This API reads the first page of these alone. */
  const firstPage = (page: number, what: string) => {
    if (page > 1) throw new NotServed(`This API reads the first page of a user's ${what} alone.`);
  };
  jikanRoute(app, `${at}/friends`, async (c, query) => {
    firstPage(query.page(), 'friends');
    return onlyPage(await userService(c).friends(nameOf(c), c.get('requestId')), friend);
  });
  jikanRoute(app, `${at}/clubs`, async (c, query) => {
    firstPage(query.page(), 'clubs');
    const result = await userService(c).clubs(nameOf(c), c.get('requestId'));
    return onlyPage(result, ({ malId, name, url }) => ({ mal_id: malId, name, url }));
  });
  jikanRoute(app, `${at}/reviews`, async (c, query) => {
    firstPage(query.page(), 'reviews');
    const result = await userService(c).reviews(nameOf(c), c.get('requestId'));
    return onlyPage(result, (entry, readAt) => listedReview(mediaOf(entry.imageUrl), entry, readAt, nameOf(c)));
  });
  jikanRoute(app, `${at}/recommendations`, async (c, query) => {
    firstPage(query.page(), 'recommendations');
    const result = await userService(c).recommendations(nameOf(c), c.get('requestId'));
    return onlyPage(result, (entry) => recommendation(mediaOf(entry.imageUrl), entry, nameOf(c)));
  });

  for (const media of ['anime', 'manga'] as const)
    jikanRoute(app, `${at}/${media}list`, async (c, query): Promise<JikanAnswer> => {
      const page = query.page();
      const statuses: Record<string, string> = LIST_STATUS[media];
      const status = statuses[query.oneOf('status', ['all', ...Object.keys(statuses)]) ?? 'all'];
      const service = userService(c);
      const read = (from: number, limit: number) =>
        service.mediaList(nameOf(c), media, c.get('requestId'), from, limit);
      const result = await (status ? read(1, MAX_LIST_ENTRIES) : read(page, LIST_PAGE));
      const { entries } = result.data;
      const start = (page - 1) * LIST_PAGE;
      const part = status
        ? entries.filter((entry) => entry.status === status).slice(start, start + LIST_PAGE)
        : entries;
      return { body: { data: await listRows(c, media, part) }, from: result };
    });

  async function listRows(c: AppContext, media: 'anime' | 'manga', entries: UserMediaListEntry[]) {
    const ids = entries.map((entry) => entry.malId);
    if (media === 'anime') {
      const stored = await catalogueService(c).sheets('anime', ids);
      return entries.map((entry) => animeListEntry(entry, stored.get(entry.malId)));
    }
    const stored = await catalogueService(c).sheets('manga', ids);
    return entries.map((entry) => mangaListEntry(entry, stored.get(entry.malId)));
  }
}
