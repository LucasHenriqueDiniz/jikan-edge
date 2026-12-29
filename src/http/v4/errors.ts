import type { AppContext } from '../app-context';
import { errorResponse } from '../errors';

// Jikan's error shapes, out of its own exception handler. A client written for it reads `status`, `type`
// and `message`, and `messages` by parameter when the request is what is wrong. `error` is null on a missing
// route alone: jikan4.js ends its process on any other error without it.

/** A parameter with a value Jikan refuses too. */
export class InvalidParameter extends Error {
  constructor(
    readonly parameter: string,
    message: string,
  ) {
    super(message);
  }
}

/** A request Jikan takes and this API cannot answer truthfully. The message says why. */
export class NotServed extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message);
  }
}

const UPSTREAM =
  'Request to MyAnimeList.net failed. MyAnimeList.net may be down/unavailable, refuses to connect or took too long to respond. Please try again later.';

interface JikanError {
  status: 400 | 404 | 429 | 500 | 503;
  type: string;
  message: string;
  error: string | null;
}

/** One of this API's own errors as Jikan answers it. Jikan has one status for every failure of MyAnimeList: 500. */
export function jikanError(code: string, status: number, message: string): JikanError {
  if (code === 'RATE_LIMITED')
    return { status: 429, type: 'RateLimitException', message: 'You are being rate-limited.', error: message };
  if (status === 400) return { status: 400, type: 'BadRequestException', message, error: message };
  if (status === 404)
    return { status: 404, type: 'BadResponseException', message: 'Resource does not exist', error: message };
  if (status === 429)
    return {
      status: 429,
      type: 'RateLimitException',
      message: 'Jikan is being rate limited by MyAnimeList.',
      error: message,
    };
  if (code.startsWith('DATABASE_')) return { status: 503, type: 'ConnectionException', message, error: message };
  if (code === 'INTERNAL_ERROR') return { status: 500, type: 'HttpException', message, error: message };
  return { status: 500, type: 'UpstreamException', message: UPSTREAM, error: message };
}

export async function jikanErrorResponse(c: AppContext, error: unknown): Promise<Response> {
  if (error instanceof InvalidParameter) {
    refused(c);
    return c.json(
      {
        status: 400,
        type: 'ValidationException',
        messages: { [error.parameter]: [error.message] },
        error: `Invalid or incomplete request. Make sure your request is correct. ${new URL(c.req.url).origin}/docs`,
      },
      400,
    );
  }
  if (error instanceof NotServed) {
    refused(c);
    const { status, message } = error;
    if (status === 404) return c.json({ status, type: 'HttpException', message, error: null }, status);
    return c.json({ status, type: 'BadRequestException', message, error: message }, status);
  }
  // `errorResponse` is what logs, sets Retry-After and tells an outage of the database from a bug. Only the
  // body is Jikan's.
  const own = errorResponse(c, error, c.get('requestId'));
  const body = (await own.json()) as { error: { code: string; message: string } };
  const answer = jikanError(body.error.code, own.status, body.error.message);
  return c.json(answer, answer.status);
}

function refused(c: AppContext): void {
  c.header('Cache-Control', 'no-store');
  c.header('X-Cache-Status', 'error');
}
