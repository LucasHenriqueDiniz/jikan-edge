import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTopAnime } from '../../src/parsers/top-anime.parser';

const html = readFileSync('tests/fixtures/anime/top-anime-page1.html', 'utf8');

describe('top anime parser', () => {
  it('extracts ranked entries from a MAL-paginated page', () => {
    const entries = parseTopAnime(html);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      malId: 52991,
      title: 'Sousou no Frieren',
      score: 9.25,
      type: 'TV',
      episodes: 28,
      members: 1_487_685,
    });
    expect(entries[1]).toMatchObject({ malId: 1, title: 'Cowboy Bebop', score: 8.75 });
  });
});

// The row of 60022 (One Piece Fan Letter) in `topanime.php`, fetched on 2026-12-22: `TV Special (1 eps)`.
describe('a type with two words', () => {
  const row = readFileSync('tests/fixtures/anime/top-anime-tv-special-real.html', 'utf8');

  it('is read whole', () => {
    expect(parseTopAnime(row)[0]).toMatchObject({ malId: 60022, type: 'TV Special', episodes: 1 });
  });

  it('is still read when no count follows it', () => {
    const withoutCount = row.replace(/TV Special \([^)]*\)/, 'TV Special');
    expect(parseTopAnime(withoutCount)[0]).toMatchObject({ malId: 60022, type: 'TV Special', episodes: null });
  });
});

// The rows of 33050 and 57864 in `topanime.php?limit=50`, fetched on 2026-12-24. The cover's `alt` is
// escaped twice (`Heaven&amp;#039;s Feel`), the heading once.
describe('a title with an apostrophe or an ampersand', () => {
  const rows = readFileSync('tests/fixtures/anime/top-anime-entity-title-real.html', 'utf8');

  it('comes out as text, without HTML entities', () => {
    expect(parseTopAnime(rows)).toMatchObject([
      { malId: 33050, title: "Fate/stay night Movie: Heaven's Feel - III. Spring Song" },
      { malId: 57864, title: 'Monogatari Series: Off & Monster Season' },
    ]);
  });
});
