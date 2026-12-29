import app from './app';
import type { Env } from './config/env';
import { bindingsFor } from './config/preview';
import { scheduled } from './scheduled';

// HTTP goes to the Hono app; the cron trigger runs the cache retention (see `scheduled.ts`).
export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => app.fetch(request, bindingsFor(request.url, env), ctx),
  scheduled,
};
