import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTopManga } from '../../src/parsers/top-manga.parser';

const html = readFileSync('tests/fixtures/manga/top-manga-page1.html', 'utf8');

describe('top manga parser', () => {
  it('extracts ranked entries from a MAL-paginated page', () => {
    const entries = parseTopManga(html);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      malId: 2,
      title: 'Berserk',
      score: 9.46,
      type: 'Manga',
      volumes: null,
      members: 804_370,
    });
    expect(entries[1]).toMatchObject({ malId: 656, title: 'Vagabond', score: 9.24, volumes: 37 });
  });
});

// The row of 23751 (Monogatari Series: Second Season) in `topmanga.php`, fetched on 2026-12-22:
// `Light Novel (6 vols)`.
describe('a type with two words', () => {
  const row = readFileSync('tests/fixtures/manga/top-manga-light-novel-real.html', 'utf8');

  it('is read whole', () => {
    expect(parseTopManga(row)[0]).toMatchObject({ malId: 23751, type: 'Light Novel', volumes: 6 });
  });

  it('is still read when no count follows it', () => {
    const withoutCount = row.replace(/Light Novel \([^)]*\)/, 'Light Novel');
    expect(parseTopManga(withoutCount)[0]).toMatchObject({ malId: 23751, type: 'Light Novel', volumes: null });
  });
});

describe('the position and the dates of a row', () => {
  it('come with the dates apart, and `startDate` as it always was', () => {
    const row = readFileSync('tests/fixtures/manga/top-manga-light-novel-real.html', 'utf8');
    expect(parseTopManga(row)[0]).toMatchObject({
      rank: 22,
      startDate: 'Oct 2010 - Dec 2011',
      published: { from: '2010-10', to: '2011-12', string: 'Oct 2010 - Dec 2011' },
    });
  });
});

// The row of 143441 in `topmanga.php`, fetched on 2026-12-24. The cover's `alt` is escaped twice
// (`Reader&amp;#039;s`), the heading once.
describe('a title with an apostrophe', () => {
  const row = readFileSync('tests/fixtures/manga/top-manga-entity-title-real.html', 'utf8');

  it('comes out as text, without HTML entities', () => {
    expect(parseTopManga(row)).toMatchObject([{ malId: 143441, title: "Omniscient Reader's Viewpoint" }]);
  });
});

// The first two rows of `topmanga.php?type=favorite`, fetched on 2026-12-27. That tab prints
// "140,336 favorites" where the others print "804,370 members".
describe('the number at the end of a row', () => {
  const favorites = readFileSync('tests/fixtures/manga/top-manga-favorite-real.html', 'utf8');

  it('is `favorites` on the favorites tab, and `members` is null there', () => {
    expect(parseTopManga(favorites)[0]).toMatchObject({
      malId: 2,
      title: 'Berserk',
      rank: 1,
      members: null,
      favorites: 140_336,
    });
  });

  it('is `members` on the others, and `favorites` is null there', () => {
    expect(parseTopManga(html)[0]).toMatchObject({ members: 804_370, favorites: null });
  });

  it('is neither when the word is another one', () => {
    const unknown = favorites.replaceAll(' favorites', ' watchers');
    expect(parseTopManga(unknown)[0]).toMatchObject({ members: null, favorites: null });
  });
});
