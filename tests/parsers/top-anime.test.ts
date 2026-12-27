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

// Rows of `topanime.php?type=upcoming`, fetched on 2026-12-24: every shape the date line has there.
describe('the position and the dates of a row', () => {
  const rows = readFileSync('tests/fixtures/anime/top-anime-dates-real.html', 'utf8');

  it('come with the dates apart, and `startDate` as it always was', () => {
    const read = parseTopAnime(rows).map(({ rank, startDate, aired }) => [rank, startDate, aired.from, aired.to]);
    expect(read).toEqual([
      [1, 'Jul 2027 -', '2027-07', null],
      [3, 'May 2027 - May 2027', '2027-05', '2027-05'],
      [4, '-', null, null],
      [7, '2027 -', '2027', null],
      [38, '2027 - 2027', '2027', '2027'],
    ]);
  });

  it('keep the page text in `aired.string`', () => {
    expect(parseTopAnime(rows)[1].aired).toEqual({ from: '2027-05', to: '2027-05', string: 'May 2027 - May 2027' });
  });

  it('take the position from the page, on any page of the ranking', () => {
    const second = readFileSync('tests/fixtures/anime/top-anime-entity-title-real.html', 'utf8');
    expect(parseTopAnime(second)[0]).toMatchObject({
      rank: 97,
      aired: { from: '2020-08', to: '2020-08', string: 'Aug 2020 - Aug 2020' },
    });
  });

  it('are null when the row has neither', () => {
    const bare = rows
      .replace(/<span class="[^"]*rank-text[^"]*">\d+<\/span>/g, '')
      .replace(/<div class="information[^"]*">[\s\S]*?<\/div>/g, '');
    expect(parseTopAnime(bare)[0]).toMatchObject({
      malId: 62516,
      rank: null,
      startDate: null,
      aired: { from: null, to: null, string: null },
    });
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

// The first two rows of `topanime.php?type=favorite`, fetched on 2026-12-27. That tab prints
// "258,420 favorites" where the others print "1,487,685 members".
describe('the number at the end of a row', () => {
  const favorites = readFileSync('tests/fixtures/anime/top-anime-favorite-real.html', 'utf8');

  it('is `favorites` on the favorites tab, and `members` is null there', () => {
    expect(parseTopAnime(favorites)[0]).toMatchObject({
      malId: 21,
      title: 'One Piece',
      rank: 1,
      members: null,
      favorites: 258_420,
    });
  });

  it('is `members` on the others, and `favorites` is null there', () => {
    expect(parseTopAnime(html)[0]).toMatchObject({ members: 1_487_685, favorites: null });
  });

  it('is neither when the word is another one', () => {
    const unknown = favorites.replaceAll(' favorites', ' watchers');
    expect(parseTopAnime(unknown)[0]).toMatchObject({ members: null, favorites: null });
  });
});
