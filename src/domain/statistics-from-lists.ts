import type { UserMediaListEntry } from './list-entry';
import type { AnimeStatistics, MangaStatistics, UserStatistics } from './user';

/** The mean of the scored entries, two decimals as MAL shows it; `0` when none is scored, as on the profile. */
function meanScore(entries: UserMediaListEntry[]): number {
  const scores = entries.map((entry) => entry.score).filter((score): score is number => score !== null);
  if (scores.length === 0) return 0;
  return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 100) / 100;
}

function countOf(entries: UserMediaListEntry[], status: string): number {
  return entries.filter((entry) => entry.status === status).length;
}

function progressSum(entries: UserMediaListEntry[]): number {
  return entries.reduce((sum, entry) => sum + (entry.progress ?? 0), 0);
}

/**
 * The profile's statistics counted from the user's lists, for when the profile page cannot be read.
 *
 * The stored entries carry status, score and progress, so the counts, the mean score and the
 * episodes or chapters follow. They carry neither rewatches nor episode lengths nor volumes, so
 * `rewatched`, `reread`, `daysWatched`, `daysRead` and `volumesRead` are `null`: unknown, not zero.
 * MAL's own episode and chapter counters also add rewatches, so theirs can be higher than this sum.
 */
export function statisticsFromLists(anime: UserMediaListEntry[], manga: UserMediaListEntry[]): UserStatistics {
  const animeStats: AnimeStatistics = {
    watching: countOf(anime, 'watching'),
    completed: countOf(anime, 'completed'),
    onHold: countOf(anime, 'on hold'),
    dropped: countOf(anime, 'dropped'),
    planToWatch: countOf(anime, 'plan to watch'),
    totalEntries: anime.length,
    rewatched: null,
    episodesWatched: progressSum(anime),
    daysWatched: null,
    meanScore: meanScore(anime),
  };
  const mangaStats: MangaStatistics = {
    reading: countOf(manga, 'reading'),
    completed: countOf(manga, 'completed'),
    onHold: countOf(manga, 'on hold'),
    dropped: countOf(manga, 'dropped'),
    planToRead: countOf(manga, 'plan to read'),
    totalEntries: manga.length,
    reread: null,
    chaptersRead: progressSum(manga),
    volumesRead: null,
    daysRead: null,
    meanScore: meanScore(manga),
  };
  return { anime: animeStats, manga: mangaStats };
}
