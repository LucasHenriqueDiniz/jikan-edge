import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MediaType } from '../../src/domain/list-entry';
import { parseOfficialList } from '../../src/parsers/user-list-api.parser';
import { parseUserMediaListSnapshot } from '../../src/parsers/user-list.parser';

// The two JSON fixtures follow the response shape MyAnimeList documents for
// `GET /v2/users/{user_name}/animelist|mangalist?fields=list_status,num_episodes|num_chapters`. They are
// not captured bytes: a real capture needs the client id this change is waiting for. Replace them with
// one once the secret exists.
const officialAnime = JSON.parse(readFileSync('tests/fixtures/users/official-animelist.json', 'utf8')) as {
  data: unknown[];
};
const officialManga = JSON.parse(readFileSync('tests/fixtures/users/official-mangalist.json', 'utf8')) as {
  data: unknown[];
};
const fetchedAt = '2026-12-13T00:00:00.000Z';

function complete(items: unknown[], mediaType: MediaType) {
  const result = parseOfficialList(items, 'Xinil', mediaType, fetchedAt);
  if (result.kind !== 'complete') throw new Error(`expected a complete list, got ${result.kind}: ${result.reason}`);
  return result.items;
}

function item(status: Record<string, unknown>, node: Record<string, unknown> = {}) {
  return { node: { id: 1, title: 'Cowboy Bebop', ...node }, list_status: status };
}

describe('official API list items', () => {
  // API consumers must not be able to tell which source refreshed a list.
  it('produces exactly the fields the list-page parser produces', () => {
    const modern = parseUserMediaListSnapshot(
      readFileSync('tests/fixtures/users/anime-list-modern.html', 'utf8'),
      'Xinil',
      'anime',
      fetchedAt,
    );
    if (modern.kind !== 'complete') throw new Error('the modern fixture must parse');
    const [official] = complete(officialAnime.data, 'anime');
    expect(Object.keys(official).sort()).toEqual(Object.keys(modern.items[0]).sort());
  });

  it('maps an anime entry field by field', () => {
    const [onePiece, hack] = complete(officialAnime.data, 'anime');
    expect(onePiece).toEqual({
      username: 'Xinil',
      mediaType: 'anime',
      malId: 21,
      title: 'One Piece',
      imageUrl: 'https://cdn.myanimelist.net/images/anime/1244/138851.jpg',
      status: 'watching',
      score: 9,
      progress: 623,
      // An airing series: the API's 0 episodes means "not known yet", as on the list page.
      total: null,
      startedAt: '2003-02-15',
      finishedAt: null,
      updatedAt: '2014-09-17T03:19:53.000Z',
      fetchedAt,
    });
    expect(hack).toMatchObject({ total: 26, progress: 26, startedAt: '2002-04-04', finishedAt: '2002-10-18' });
  });

  it('maps a manga entry from chapters, not volumes', () => {
    const [berserk, monster, onePiece] = complete(officialManga.data, 'manga');
    expect(berserk).toMatchObject({ mediaType: 'manga', malId: 2, status: 'reading', progress: 364, total: null });
    expect(monster).toMatchObject({ status: 'completed', progress: 162, total: 162, finishedAt: '2009-01-30' });
    expect(onePiece).toMatchObject({ status: 'plan to read', score: null, progress: null });
  });

  it('names every status the way the list page does', () => {
    const anime = ['watching', 'completed', 'on_hold', 'dropped', 'plan_to_watch'];
    const manga = ['reading', 'completed', 'on_hold', 'dropped', 'plan_to_read'];
    expect(
      complete(
        anime.map((status, index) => item({ status }, { id: index + 1 })),
        'anime',
      ).map((e) => e.status),
    ).toEqual(['watching', 'completed', 'on hold', 'dropped', 'plan to watch']);
    expect(
      complete(
        manga.map((status, index) => item({ status }, { id: index + 1 })),
        'manga',
      ).map((e) => e.status),
    ).toEqual(['reading', 'completed', 'on hold', 'dropped', 'plan to read']);
  });

  it('treats a zero score, progress or count as unset', () => {
    const [, , eightySix, kite] = complete(officialAnime.data, 'anime');
    expect(eightySix).toMatchObject({ title: '86', status: 'on hold', score: null, progress: 5, total: 11 });
    expect(kite).toMatchObject({ status: 'plan to watch', score: null, progress: null, total: 2 });
  });

  it('drops a date the user set without a day, and keeps a title that reads as a number', () => {
    const [, , eightySix] = complete(officialAnime.data, 'anime');
    expect(eightySix).toMatchObject({ title: '86', startedAt: null, finishedAt: null });
    expect(complete([item({ status: 'completed', start_date: '2021' })], 'anime')[0].startedAt).toBeNull();
    expect(complete([item({ status: 'completed' }, { title: 86 })], 'anime')[0].title).toBe('86');
  });

  it('takes the large picture when there is no medium one, and none when there is no picture', () => {
    const [, , , kite] = complete(officialAnime.data, 'anime');
    expect(kite.imageUrl).toBe('https://cdn.myanimelist.net/images/anime/1224/113092l.jpg');
    expect(complete([item({ status: 'completed' })], 'anime')[0].imageUrl).toBeNull();
  });

  it('answers an empty list with no entries', () => {
    expect(parseOfficialList([], 'Xinil', 'anime', fetchedAt)).toEqual({ kind: 'complete', items: [] });
  });

  it('takes a status it does not know for a missing one, inherited names included', () => {
    for (const status of ['rewatching', 'constructor']) {
      expect(parseOfficialList([item({ status })], 'Xinil', 'anime', fetchedAt)).toEqual({
        kind: 'invalid',
        reason: 'list_status_missing',
      });
    }
  });

  // `fields=list_status` not honoured would otherwise store a list with every status, score and progress
  // blanked out, over a stored copy that has them.
  it('rejects the whole list when an entry comes without its list status', () => {
    const withoutStatus = [...officialAnime.data, { node: { id: 5, title: 'Cowboy Bebop: Tengoku no Tobira' } }];
    expect(parseOfficialList(withoutStatus, 'Xinil', 'anime', fetchedAt)).toEqual({
      kind: 'invalid',
      reason: 'list_status_missing',
    });
  });

  it('rejects a status that belongs to the other media type', () => {
    expect(parseOfficialList([item({ status: 'reading' })], 'Xinil', 'anime', fetchedAt)).toMatchObject({
      kind: 'invalid',
    });
  });

  it('rejects the whole list when one entry has no usable id or title', () => {
    expect(parseOfficialList([item({ status: 'completed' }, { id: '1' })], 'Xinil', 'anime', fetchedAt)).toEqual({
      kind: 'invalid',
      reason: 'invalid_list_item',
    });
    expect(parseOfficialList([item({ status: 'completed' }, { title: '' })], 'Xinil', 'anime', fetchedAt)).toEqual({
      kind: 'invalid',
      reason: 'invalid_list_item',
    });
  });
});
