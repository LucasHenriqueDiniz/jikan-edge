import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForum } from '../../src/parsers/forum.parser';

const html = readFileSync('tests/fixtures/forum/anime-forum-valid.html', 'utf8');

const READ_AT = '2026-12-29T15:36:00.000Z';

describe('forum parser', () => {
  it('extracts forum threads', () => {
    const threads = parseForum(html, READ_AT);
    expect(threads).toEqual([
      {
        topicId: 101271,
        title: 'Cowboy Bebop Episode 8 Discussion',
        startedBy: 'KillthisAccount',
        startedDate: 'Jul 23, 2009',
        replies: 159,
        lastPostBy: 'TheGhoster_12',
        lastPostDate: '2026-07-21T03:40:00+00:00',
      },
    ]);
  });

  // Real row (2026-12-07, issue #19): MAL writes 1,200 with a thousands separator, and the
  // count came out null.
  it('reads a reply count with a thousands separator', () => {
    const real = readFileSync('tests/fixtures/forum/anime-forum-thousands-real.html', 'utf8');
    expect(parseForum(real, READ_AT)).toEqual([
      {
        topicId: 2151690,
        title: 'Sousou no Frieren Episode 28 Discussion',
        startedBy: 'anime-prime',
        startedDate: 'Mar 22, 2024',
        replies: 1200,
        lastPostBy: 'nikqiv',
        lastPostDate: '2026-11-23T21:36:00+00:00',
      },
    ]);
  });

  // Real pages (2026-11-05): anime 38099 and manga 175006, which have no topics. 502 before.
  describe('a title with no topics', () => {
    const anime = readFileSync('tests/fixtures/forum/anime-no-topics-real.html', 'utf8');
    const manga = readFileSync('tests/fixtures/forum/manga-no-topics-real.html', 'utf8');

    it('is an empty list on anime and manga', () => {
      expect(parseForum(anime)).toEqual([]);
      expect(parseForum(manga)).toEqual([]);
    });

    it('is still an error without the notice', () => {
      expect(() => parseForum(anime.replace('No discussion topic was found.', ''))).toThrow('empty_forum_page');
    });

    it('is still an error when topic rows are there but none parse', () => {
      const broken = `${html.replaceAll('topicid=', 'thread=')}${anime}`;
      expect(() => parseForum(broken)).toThrow('empty_forum_page');
    });
  });
});
