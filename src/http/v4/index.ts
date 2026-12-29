import { getPath } from 'hono/utils/url';
import { workerVersion } from '../../config/env';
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

/** The path a request is routed by. Jikan took one with a slash at the end, as `/v4/anime/?q=naruto`; `/v1` does not. */
export function routedPath(request: Request): string {
  const path = getPath(request);
  if (!isJikanPath(path)) return path;
  // Not `/\/+$/`, which reads a long run of slashes again from each one of them, before any rate limit.
  let end = path.length;
  while (path[end - 1] === '/') end -= 1;
  return path.slice(0, end);
}

/**
 * `/v4`: Jikan's own paths, parameters and shapes, over the services and the cached rows of `/v1`. It is a
 * translation and holds no data of its own. This project is not affiliated with Jikan.
 */
export function registerJikanRoutes(app: App, services: JikanServices): void {
  app.get('/v4', root);
  registerJikanTitles(app, services);
  registerJikanMedia(app, services);
  registerJikanPeople(app, services);
  registerJikanSeasons(app, services);
  registerJikanGroups(app, services);
  registerJikanFeeds(app, services);
  registerJikanUsers(app, services);
}

/** What Jikan's own root said of itself, about this API. */
function root(c: AppContext): Response {
  const { origin } = new URL(c.req.url);
  c.header('X-Cache-Status', 'local');
  c.header('Cache-Control', 'public, max-age=300');
  return c.json({
    version: workerVersion(c.env),
    website_url: origin,
    documentation_url: `${origin}/docs`,
    github_url: 'https://github.com/LucasHenriqueDiniz/jikan-edge',
    production_api_url: `${origin}/v4`,
  });
}

/** The routes Jikan had and this API does not, with the reason. */
const NOT_SERVED: [RegExp, string][] = [
  [/^\/v4\/top\/reviews$/, 'MyAnimeList has no ranking of reviews that this API can read. See /v4/reviews/anime.'],
  [/^\/v4\/users\/userbyid\/[^/]+$/, 'MyAnimeList has no public page that turns a user id into a username.'],
  [/^\/v4\/users\/[^/]+\/external$/, "MyAnimeList blocks this server from the profile page, where a user's links are."],
  [/^\/v4\/users\/[^/]+\/history$/, "MyAnimeList blocks this server from the page of a user's history."],
];

export function jikanNotFound(c: AppContext): Promise<Response> {
  const reason = NOT_SERVED.find(([pattern]) => pattern.test(c.req.path))?.[1];
  return jikanErrorResponse(c, new NotServed(reason ? `This route is not served here. ${reason}` : 'Not Found', 404));
}
