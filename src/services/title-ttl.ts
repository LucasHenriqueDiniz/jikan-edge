import type { RuntimeConfig } from '../config/env';

// As MyAnimeList writes them on an anime and on a manga page. "Discontinued" and "On Hiatus" stay out: a manga
// leaves both states without warning.
const FINISHED = new Set(['Finished Airing', 'Finished']);

/**
 * How long a title page is good for, which depends on what it says: a finished title gets no new episode or
 * chapter, only new scores and members. Measured on 2026-12-25, 96% of the anime pages and 81% of the manga pages
 * read again in a day were of finished titles.
 */
export function titleTtl({ animeTtlSeconds, finishedTtlSeconds }: RuntimeConfig) {
  return ({ status }: { status: string | null }): number =>
    status !== null && FINISHED.has(status) ? finishedTtlSeconds : animeTtlSeconds;
}
