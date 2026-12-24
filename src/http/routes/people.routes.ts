import type { App } from '../app-context';
import { cacheHeader, sliceBody, sliceRequest } from '../app-context';
import { errorResponse } from '../../http/errors';
import { success } from '../../http/response';
import { SEARCH_PAGE_SIZE, TOP_PAGE_SIZE } from '../../source/mal-urls';
import type { PersonService } from '../../services/person.service';
import { readSlice } from '../../services/list-slice';
import type { SearchService } from '../../services/search.service';

import type { AppContext } from '../app-context';
type Factory<T> = (c: AppContext) => T;

// 9 routes, moved out of src/app.ts unchanged.
export function registerPeopleRoutes(
  app: App,
  deps: { personService: Factory<PersonService>; searchService: Factory<SearchService> },
): void {
  const { personService, searchService } = deps;
  app.get('/v1/top/people', async (c) => {
    try {
      const service = personService(c);
      const slice = { ...sliceRequest(c, TOP_PAGE_SIZE), pageSize: TOP_PAGE_SIZE };
      const result = await readSlice(slice, (page) => service.topPeople(page, c.get('requestId')));
      cacheHeader(c, result);
      return c.json(sliceBody(c, result));
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/people', async (c) => {
    try {
      const service = searchService(c);
      const slice = { ...sliceRequest(c, SEARCH_PAGE_SIZE), pageSize: SEARCH_PAGE_SIZE };
      const result = await readSlice(slice, (page) => service.people(c.req.query('q'), page, c.get('requestId')));
      cacheHeader(c, result);
      return c.json(sliceBody(c, result));
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/people/:id', async (c) => {
    try {
      const result = await personService(c).detail(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/people/:id/full', async (c) => {
    try {
      const result = await personService(c).full(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/people/:id/anime', async (c) => {
    try {
      const result = await personService(c).anime(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/people/:id/manga', async (c) => {
    try {
      const result = await personService(c).manga(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/people/:id/voices', async (c) => {
    try {
      const result = await personService(c).voices(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/people/:id/pictures', async (c) => {
    try {
      const result = await personService(c).pictures(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/people/:id/news', async (c) => {
    try {
      const result = await personService(c).news(c.req.param('id'), c.get('requestId'));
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
