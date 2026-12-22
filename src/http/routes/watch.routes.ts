import type { App } from '../app-context';
import { cacheHeader } from '../app-context';
import { errorResponse } from '../../http/errors';
import { success } from '../../http/response';
import { paginationMeta } from '../../domain/pagination';
import type { WatchService } from '../../services/watch.service';
import { WATCH_PROMOS_PAGE_SIZE } from '../../source/mal-urls';

import type { AppContext } from '../app-context';
type Factory<T> = (c: AppContext) => T;

// 4 routes, moved out of src/app.ts unchanged.
export function registerWatchRoutes(app: App, deps: { watchService: Factory<WatchService> }): void {
  const { watchService } = deps;

  app.get('/v1/watch/episodes', async (c) => {
    try {
      const result = await watchService(c).episodes(false, c.get('requestId'));
      cacheHeader(c, result);
      return c.json(
        success(result.data, {
          cached: result.cached,
          stale: result.stale,
          refreshFailed: result.refreshFailed,
          fetchedAt: result.fetchedAt,
        }),
      );
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/watch/episodes/popular', async (c) => {
    try {
      const result = await watchService(c).episodes(true, c.get('requestId'));
      cacheHeader(c, result);
      return c.json(
        success(result.data, {
          cached: result.cached,
          stale: result.stale,
          refreshFailed: result.refreshFailed,
          fetchedAt: result.fetchedAt,
        }),
      );
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/watch/promos', async (c) => {
    try {
      const result = await watchService(c).promos(c.get('page'), c.get('requestId'));
      cacheHeader(c, result);
      return c.json(
        success(result.data.items, {
          cached: result.cached,
          stale: result.stale,
          refreshFailed: result.refreshFailed,
          fetchedAt: result.fetchedAt,
          pagination: paginationMeta(
            c.get('page'),
            WATCH_PROMOS_PAGE_SIZE,
            result.data.items.length,
            null,
            result.data.hasNextPage,
          ),
        }),
      );
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/watch/promos/popular', async (c) => {
    try {
      const result = await watchService(c).popularPromos(c.get('requestId'));
      cacheHeader(c, result);
      return c.json(
        success(result.data, {
          cached: result.cached,
          stale: result.stale,
          refreshFailed: result.refreshFailed,
          fetchedAt: result.fetchedAt,
        }),
      );
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });
}
