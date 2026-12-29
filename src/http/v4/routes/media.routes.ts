import type { ServiceResponse } from '../../../services/cacheable';
import { parseReviewFilter, type ReviewFilter } from '../../../services/review-filter';
import { TITLE_REVIEWS_PAGE_SIZE } from '../../../source/mal-urls';
import type { App } from '../../app-context';
import { NotServed } from '../errors';
import { themes } from '../format/anime';
import { links, type Media, relations, titleImages } from '../format/common';
import {
  animeUserUpdate,
  episodeDetail,
  episodeVideo,
  forumTopic,
  mangaCharacter,
  mangaUserUpdate,
  newsItem,
  staffMember,
  statistics,
  titleRecommendation,
  videos,
} from '../format/media';
import { titleReview } from '../format/review';
import { simplePagination } from '../pagination';
import type { JikanQuery } from '../query';
import { type JikanAnswer, type JikanServices, jikanRoute, pathId } from '../route';

const ID = ':id{[0-9]+}';

/** Jikan leaves both kinds of review out until they are asked for. MyAnimeList shows the preliminary ones. */
export const reviewFilter = (query: JikanQuery): ReviewFilter =>
  parseReviewFilter(String(query.flag('preliminary')), String(query.flag('spoilers')));

/** A page MyAnimeList cuts, as it cuts it. */
export function sourcePage<T>(
  page: number,
  result: ServiceResponse<{ items: T[]; hasNextPage: boolean }>,
  format: (entry: T, readAt: string) => unknown,
): JikanAnswer {
  const { items, hasNextPage } = result.data;
  return {
    body: {
      pagination: simplePagination(page, items.length, hasNextPage),
      data: items.map((entry) => format(entry, result.fetchedAt)),
    },
    from: result,
  };
}

/** The same, of a page that does not say whether another follows: a full one is taken to have it. */
export function fullPage<T>(
  page: number,
  perPage: number,
  result: ServiceResponse<T[]>,
  format: (entry: T, readAt: string) => unknown,
): JikanAnswer {
  const items = result.data;
  return sourcePage(page, { ...result, data: { items, hasNextPage: items.length >= perPage } }, format);
}

/** What hangs from one anime or manga. */
export function registerJikanMedia(app: App, services: JikanServices): void {
  const { animeService, mangaService, catalogueService } = services;

  jikanRoute(app, `/v4/anime/${ID}/staff`, async (c) => {
    const result = await animeService(c).staff(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(staffMember) }, from: result };
  });
  jikanRoute(app, `/v4/anime/${ID}/episodes/:episode{[0-9]+}`, async (c) => {
    const id = pathId(c);
    const result = await animeService(c).episodeDetail(id, pathId(c, 'episode'), c.get('requestId'));
    const stored = await catalogueService(c).sheets('anime', [Number(id)]);
    return { body: { data: episodeDetail(result.data, stored.get(Number(id))?.title) }, from: result };
  });
  jikanRoute(app, `/v4/anime/${ID}/videos`, async (c) => {
    const result = await animeService(c).videos(pathId(c), c.get('requestId'));
    return { body: { data: videos(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/anime/${ID}/videos/episodes`, async (c, query) => {
    const page = query.page();
    return sourcePage(page, await animeService(c).videosEpisodes(pathId(c), page, c.get('requestId')), episodeVideo);
  });
  jikanRoute(app, `/v4/anime/${ID}/themes`, async (c) => {
    const result = await animeService(c).themes(pathId(c), c.get('requestId'));
    return { body: { data: themes(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/anime/${ID}/streaming`, async (c) => {
    const result = await animeService(c).streaming(pathId(c), c.get('requestId'));
    return { body: { data: links(result.data) }, from: result };
  });
  jikanRoute(app, `/v4/anime/${ID}/userupdates`, async (c, query) => {
    const page = query.page();
    return sourcePage(page, await animeService(c).userUpdates(pathId(c), page, c.get('requestId')), animeUserUpdate);
  });
  jikanRoute(app, `/v4/manga/${ID}/userupdates`, async (c, query) => {
    const page = query.page();
    return sourcePage(page, await mangaService(c).userUpdates(pathId(c), page, c.get('requestId')), mangaUserUpdate);
  });
  jikanRoute(app, `/v4/manga/${ID}/characters`, async (c) => {
    const result = await mangaService(c).characters(pathId(c), c.get('requestId'));
    return { body: { data: result.data.map(mangaCharacter) }, from: result };
  });

  for (const [media, serviceOf] of [
    ['anime', animeService],
    ['manga', mangaService],
  ] as [Media, typeof animeService | typeof mangaService][]) {
    const at = `/v4/${media}/${ID}`;
    jikanRoute(app, `${at}/news`, async (c, query) => {
      const page = query.page();
      return sourcePage(page, await serviceOf(c).news(pathId(c), page, c.get('requestId')), newsItem);
    });
    jikanRoute(app, `${at}/forum`, async (c, query) => {
      if ((query.oneOf('filter', ['all', 'episode', 'other']) ?? 'all') !== 'all')
        throw new NotServed("MyAnimeList's page mixes every kind of topic, and this API reads it with no filter.");
      const result = await serviceOf(c).forum(pathId(c), c.get('requestId'));
      return { body: { data: result.data.map((topic) => forumTopic(topic, result.fetchedAt)) }, from: result };
    });
    jikanRoute(app, `${at}/pictures`, async (c) => {
      const result = await serviceOf(c).pictures(pathId(c), c.get('requestId'));
      return { body: { data: result.data.map((picture) => titleImages(picture.thumbnailUrl)) }, from: result };
    });
    jikanRoute(app, `${at}/statistics`, async (c) => {
      const result = await serviceOf(c).statistics(pathId(c), c.get('requestId'));
      return { body: { data: statistics(media, result.data) }, from: result };
    });
    jikanRoute(app, `${at}/moreinfo`, async (c) => {
      const result = await serviceOf(c).moreInfo(pathId(c), c.get('requestId'));
      return { body: { data: { moreinfo: result.data.text } }, from: result };
    });
    jikanRoute(app, `${at}/recommendations`, async (c) => {
      const id = pathId(c);
      const result = await serviceOf(c).recommendations(id, c.get('requestId'));
      const data = result.data.map((entry) => titleRecommendation(media, Number(id), entry));
      return { body: { data }, from: result };
    });
    jikanRoute(app, `${at}/reviews`, async (c, query) => {
      const page = query.page();
      const result = await serviceOf(c).reviews(pathId(c), page, reviewFilter(query), c.get('requestId'));
      return fullPage(page, TITLE_REVIEWS_PAGE_SIZE, result, (entry, readAt) => titleReview(media, entry, readAt));
    });
    jikanRoute(app, `${at}/relations`, async (c) => {
      const result = await serviceOf(c).relations(pathId(c), c.get('requestId'));
      return { body: { data: relations(result.data) }, from: result };
    });
    jikanRoute(app, `${at}/external`, async (c) => {
      const result = await serviceOf(c).externalLinks(pathId(c), c.get('requestId'));
      return { body: { data: links(result.data) }, from: result };
    });
  }
}
