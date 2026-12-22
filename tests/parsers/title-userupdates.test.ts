import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type MangaUserUpdate, withMangaCounters } from '../../src/domain/title-userupdates';
import { parseAnimeUserUpdates, parseMangaUserUpdates } from '../../src/parsers/title-userupdates.parser';

// One real row for each way MyAnimeList writes the counters, fetched on 2026-12-22 from the statistics
// pages of manga 2 and 120000 and of anime 1, with the usernames replaced by ExampleUser.
const fixture = (name: string) => readFileSync(`tests/fixtures/userupdates/${name}-counter-shapes-real.html`, 'utf8');

describe("a manga's user updates", () => {
  const rows = parseMangaUserUpdates(fixture('manga'));

  it('keep volumes and chapters apart', () => {
    expect(
      rows.map((row) => [row.status, row.volumesRead, row.volumesTotal, row.chaptersRead, row.chaptersTotal]),
    ).toEqual([
      ['Reading', 1, null, 43, null],
      ['Reading', null, null, 256, null],
      ['Reading', 25, null, null, null],
      ['Reading', null, null, null, null],
      ['Plan to Read', null, null, null, null],
      ['Completed', null, 3, 2000, 23],
      ['Reading', null, 3, null, 23],
    ]);
  });

  // The unit changes from row to row, which is why the four fields exist. These two do not move.
  it('keep `progress` and `total` as they were', () => {
    expect(rows.map((row) => [row.progress, row.total])).toEqual([
      [1, null],
      [256, null],
      [25, null],
      [null, null],
      [null, null],
      [2000, 23],
      [null, null],
    ]);
  });

  it('say neither when the row does not have the two columns', () => {
    const [row] = parseMangaUserUpdates(fixture('anime'));
    expect(row).toMatchObject({ progress: 13, total: 26, volumesRead: null, chaptersRead: null });
  });
});

describe("an anime's user updates", () => {
  const rows = parseAnimeUserUpdates(fixture('anime'));

  it('have the total even when nothing was seen', () => {
    expect(rows.map((row) => [row.status, row.progress, row.total])).toEqual([
      ['Watching', 13, 26],
      ['Watching', null, 26],
      ['Plan to Watch', null, null],
    ]);
  });

  it('have no volumes or chapters', () => {
    expect(Object.keys(rows[0])).toEqual(['username', 'imageUrl', 'score', 'status', 'progress', 'total', 'date']);
  });
});

describe('a manga row stored before it had volumes and chapters', () => {
  const stored = { username: 'ExampleUser', progress: 43, total: null } as MangaUserUpdate;

  it('gets the four fields as null', () => {
    expect(withMangaCounters(stored)).toEqual({
      ...stored,
      volumesRead: null,
      volumesTotal: null,
      chaptersRead: null,
      chaptersTotal: null,
    });
  });

  it('is left alone once it has them', () => {
    const [current] = parseMangaUserUpdates(fixture('manga'));
    expect(withMangaCounters(current)).toBe(current);
  });
});
