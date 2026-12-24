import { describe, expect, it } from 'vitest';
import type { UserMediaListEntry } from '../../src/domain/list-entry';
import { profileDate, updatesFromLists } from '../../src/domain/updates-from-lists';

const row = (over: Partial<UserMediaListEntry>): UserMediaListEntry => ({
  username: 'xinil',
  mediaType: 'anime',
  malId: 1,
  title: 'Title',
  imageUrl: null,
  status: 'watching',
  score: null,
  progress: 1,
  total: 12,
  startedAt: null,
  finishedAt: null,
  updatedAt: '2020-01-01T00:00:00.000Z',
  fetchedAt: '2026-12-24T21:18:21.132Z',
  ...over,
});

describe('the last updates read from the lists', () => {
  // Three rows of the list of Xinil, MyAnimeList's founder, on 2026-12-24, and what the profile page
  // printed for the same three the last time it could be read, on 2026-12-07.
  it('say what the profile page said', () => {
    const image = 'https://cdn.myanimelist.net/images/anime/1244/138851.jpg';
    const { anime, manga } = updatesFromLists(
      [
        row({
          malId: 11061,
          status: 'completed',
          score: 9,
          progress: 148,
          total: 148,
          updatedAt: '2020-09-06T04:35:20.000Z',
        }),
        row({
          malId: 21,
          title: 'One Piece',
          imageUrl: image,
          score: 9,
          progress: 623,
          total: null,
          updatedAt: '2021-04-19T21:44:42.000Z',
        }),
        row({ malId: 9201, status: 'plan to watch', progress: null, total: 3, updatedAt: '2020-09-24T04:50:42.000Z' }),
        row({ malId: 777, status: 'dropped', updatedAt: '2020-07-30T21:47:45.000Z' }),
        row({ malId: 5, updatedAt: null }),
      ],
      [],
    );

    expect(anime).toEqual([
      {
        entry: { malId: 21, title: 'One Piece', imageUrl: image },
        score: 9,
        status: 'watching',
        progress: 623,
        total: null,
        date: 'Apr 19, 2021 2:44 PM',
      },
      expect.objectContaining({ status: 'plan to watch', progress: null, total: null, date: 'Sep 23, 2020 9:50 PM' }),
      expect.objectContaining({ status: 'completed', progress: 148, total: 148, date: 'Sep 5, 2020 9:35 PM' }),
    ]);
    expect(manga).toEqual([]);
  });

  it('leave no status out', () => {
    const { manga } = updatesFromLists([], [row({ status: 'dropped' }), row({ status: 'on hold' })]);
    expect(manga.map((update) => update.status)).toEqual(['dropped', 'on hold']);
  });

  it('write the date in Pacific time, in summer and in winter', () => {
    expect(profileDate('2022-01-16T07:47:27.000Z')).toBe('Jan 15, 2022 11:47 PM');
    expect(profileDate('2021-07-01T07:05:00.000Z')).toBe('Jul 1, 2021 12:05 AM');
  });
});
