import { describe, expect, it } from 'vitest';
import type { MediaType, UserMediaListEntry } from '../../src/domain/list-entry';
import { statisticsFromLists } from '../../src/domain/statistics-from-lists';

function entry(
  mediaType: MediaType,
  status: string,
  score: number | null,
  progress: number | null,
): UserMediaListEntry {
  return {
    username: 'tester',
    mediaType,
    malId: Math.floor(Math.random() * 1e9),
    title: 't',
    imageUrl: null,
    status,
    score,
    progress,
    total: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    fetchedAt: '2026-12-20T00:00:00.000Z',
  };
}

describe('statisticsFromLists', () => {
  it('counts each status, sums the progress and averages only the scored entries', () => {
    const stats = statisticsFromLists(
      [
        entry('anime', 'watching', 9, 623),
        entry('anime', 'completed', 7, 26),
        entry('anime', 'completed', null, 12),
        entry('anime', 'on hold', null, 5),
        entry('anime', 'dropped', 4, null),
        entry('anime', 'plan to watch', null, null),
      ],
      [entry('manga', 'reading', 10, 364), entry('manga', 'plan to read', null, null)],
    );
    expect(stats.anime).toEqual({
      watching: 1,
      completed: 2,
      onHold: 1,
      dropped: 1,
      planToWatch: 1,
      totalEntries: 6,
      rewatched: null,
      episodesWatched: 666,
      daysWatched: null,
      meanScore: 6.67,
    });
    expect(stats.manga).toEqual({
      reading: 1,
      completed: 0,
      onHold: 0,
      dropped: 0,
      planToRead: 1,
      totalEntries: 2,
      reread: null,
      chaptersRead: 364,
      volumesRead: null,
      daysRead: null,
      meanScore: 10,
    });
  });

  it('answers zeros for empty lists, as the profile shows for a user with none', () => {
    const stats = statisticsFromLists([], []);
    expect(stats.anime.totalEntries).toBe(0);
    expect(stats.anime.meanScore).toBe(0);
    expect(stats.anime.episodesWatched).toBe(0);
    expect(stats.manga.chaptersRead).toBe(0);
  });
});
