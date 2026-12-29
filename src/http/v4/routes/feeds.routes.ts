import type { ServiceResponse } from '../../../services/cacheable';
import { RECOMMENDATIONS_PAGE_SIZE, REVIEWS_PAGE_SIZE } from '../../../source/mal-urls';
import type { App } from '../../app-context';
import { watchEpisodes, watchPromo } from '../format/media';
import { listedReview, recommendation } from '../format/review';
import { type JikanAnswer, type JikanServices, jikanRoute } from '../route';
import { fullPage, reviewFilter, sourcePage } from './media.routes';

/** A list MyAnimeList shows on one page. */
export const onlyPage = <T>(result: ServiceResponse<T[]>, format: (entry: T, readAt: string) => unknown): JikanAnswer =>
  sourcePage(1, { ...result, data: { items: result.data, hasNextPage: false } }, format);

/** What is new on MyAnimeList: recommendations, reviews and videos. */
export function registerJikanFeeds(app: App, services: JikanServices): void {
  const { recommendationService, reviewService, watchService } = services;

  for (const media of ['anime', 'manga'] as const) {
    jikanRoute(app, `/v4/recommendations/${media}`, async (c, query) => {
      const page = query.page();
      const result = await recommendationService(c)[media](page, c.get('requestId'));
      return fullPage(page, RECOMMENDATIONS_PAGE_SIZE, result, (entry) => recommendation(media, entry));
    });
    jikanRoute(app, `/v4/reviews/${media}`, async (c, query) => {
      const page = query.page();
      const result = await reviewService(c)[media](page, reviewFilter(query), c.get('requestId'));
      return fullPage(page, REVIEWS_PAGE_SIZE, result, (entry, readAt) => listedReview(media, entry, readAt));
    });
  }

  jikanRoute(app, '/v4/watch/episodes', async (c) =>
    onlyPage(await watchService(c).episodes(false, c.get('requestId')), watchEpisodes),
  );
  jikanRoute(app, '/v4/watch/episodes/popular', async (c) =>
    onlyPage(await watchService(c).episodes(true, c.get('requestId')), watchEpisodes),
  );
  jikanRoute(app, '/v4/watch/promos', async (c, query) => {
    const page = query.page();
    return sourcePage(page, await watchService(c).promos(page, c.get('requestId')), watchPromo);
  });
  jikanRoute(app, '/v4/watch/promos/popular', async (c) =>
    onlyPage(await watchService(c).popularPromos(c.get('requestId')), watchPromo),
  );
}
