import type { App, AppContext } from '../app-context';
import { NotServed, jikanErrorResponse } from './errors';
import { registerJikanFeeds } from './routes/feeds.routes';
import { registerJikanGroups } from './routes/groups.routes';
import { registerJikanMedia } from './routes/media.routes';
import { registerJikanPeople } from './routes/people.routes';
import { registerJikanSeasons } from './routes/seasons.routes';
import { registerJikanTitles } from './routes/titles.routes';
import { registerJikanUsers } from './routes/users.routes';
import type { JikanServices } from './route';

/** Whether a path belongs to the API in Jikan's format, for what runs before any route. */
export const isJikanPath = (path: string): boolean => /^\/v4(?:\/|$)/.test(path);

/**
 * `/v4`: Jikan's own paths, parameters and shapes, over the services and the cached rows of `/v1`. It is a
 * translation and holds no data of its own. This project is not affiliated with Jikan.
 */
export function registerJikanRoutes(app: App, services: JikanServices): void {
  registerJikanTitles(app, services);
  registerJikanMedia(app, services);
  registerJikanPeople(app, services);
  registerJikanSeasons(app, services);
  registerJikanGroups(app, services);
  registerJikanFeeds(app, services);
  registerJikanUsers(app, services);
}

/** The routes Jikan had and this API does not, with the reason. */
const NOT_SERVED: [RegExp, string][] = [
  [/^\/v4\/top\/reviews$/, 'MyAnimeList has no ranking of reviews that this API can read. See /v4/reviews/anime.'],
  [/^\/v4\/users\/userbyid\/[^/]+$/, 'MyAnimeList has no public page that turns a user id into a username.'],
  [/^\/v4\/users\/[^/]+\/external$/, "MyAnimeList blocks this server from the profile page, where a user's links are."],
  [/^\/v4\/users\/[^/]+\/history$/, "MyAnimeList blocks this server from the page of a user's history."],
];

export function jikanNotFound(c: AppContext): Promise<Response> {
  const path = c.req.path.replace(/\/$/, '');
  const reason = NOT_SERVED.find(([pattern]) => pattern.test(path))?.[1];
  return jikanErrorResponse(c, new NotServed(reason ? `This route is not served here. ${reason}` : 'Not Found', 404));
}
