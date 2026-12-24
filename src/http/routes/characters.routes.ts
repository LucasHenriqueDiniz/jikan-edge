import type { App } from '../app-context';
import { cacheHeader, sliceBody, sliceRequest } from '../app-context';
import { errorResponse } from '../../http/errors';
import { success } from '../../http/response';
import { SEARCH_PAGE_SIZE, TOP_PAGE_SIZE } from '../../source/mal-urls';
import type { CharacterService } from '../../services/character.service';
import { readSlice } from '../../services/list-slice';
import type { SearchService } from '../../services/search.service';

import type { AppContext } from '../app-context';
type Factory<T> = (c: AppContext) => T;

// 8 routes, moved out of src/app.ts unchanged.
export function registerCharactersRoutes(
  app: App,
  deps: { characterService: Factory<CharacterService>; searchService: Factory<SearchService> },
): void {
  const { characterService, searchService } = deps;
  app.get('/v1/top/characters', async (c) => {
    try {
      const service = characterService(c);
      const slice = { ...sliceRequest(c, TOP_PAGE_SIZE), pageSize: TOP_PAGE_SIZE };
      const result = await readSlice(slice, (page) => service.topCharacters(page, c.get('requestId')));
      cacheHeader(c, result);
      return c.json(sliceBody(c, result));
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/characters', async (c) => {
    try {
      const service = searchService(c);
      const slice = { ...sliceRequest(c, SEARCH_PAGE_SIZE), pageSize: SEARCH_PAGE_SIZE };
      const result = await readSlice(slice, (page) => service.characters(c.req.query('q'), page, c.get('requestId')));
      cacheHeader(c, result);
      return c.json(sliceBody(c, result));
    } catch (error) {
      return errorResponse(c, error, c.get('requestId'));
    }
  });

  app.get('/v1/characters/:id', async (c) => {
    try {
      const result = await characterService(c).detail(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/characters/:id/full', async (c) => {
    try {
      const result = await characterService(c).full(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/characters/:id/anime', async (c) => {
    try {
      const result = await characterService(c).anime(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/characters/:id/manga', async (c) => {
    try {
      const result = await characterService(c).manga(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/characters/:id/voices', async (c) => {
    try {
      const result = await characterService(c).voices(c.req.param('id'), c.get('requestId'));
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

  app.get('/v1/characters/:id/pictures', async (c) => {
    try {
      const result = await characterService(c).pictures(c.req.param('id'), c.get('requestId'));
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
