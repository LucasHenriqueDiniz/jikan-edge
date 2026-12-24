import { describe, expect, it } from 'vitest';
import { completeDirectory } from '../../src/domain/producer-list';

const urlOf = (malId: number) => `https://myanimelist.net/anime/producer/${malId}`;
// The numbers of 2026-12-24. Satelight is one of the few where the two counts differ, by one.
const directory = [
  { malId: 4, name: 'Bones', count: 173, url: urlOf(4) },
  { malId: 41, name: 'Satelight', count: 122, url: urlOf(41) },
];
const census = [
  { malId: 4, name: 'Bones', count: 173 },
  { malId: 17, name: 'Aniplex', count: 717 },
  { malId: 41, name: 'Satelight', count: 123 },
  { malId: 569, name: 'MAPPA', count: 127 },
];

describe('the producer directory with the companies MyAnimeList leaves out', () => {
  it('gains them in id order, with a real count', () => {
    expect(completeDirectory(directory, census, urlOf)).toEqual([
      directory[0],
      { malId: 17, name: 'Aniplex', count: 717, url: 'https://myanimelist.net/anime/producer/17' },
      directory[1],
      { malId: 569, name: 'MAPPA', count: 127, url: 'https://myanimelist.net/anime/producer/569' },
    ]);
  });

  it("keeps MyAnimeList's own count where there is one", () => {
    const satelight = completeDirectory(directory, census, urlOf).find((entry) => entry.malId === 41);
    expect(satelight).toBe(directory[1]);
  });

  it('is the directory as it came before the first census', () => {
    expect(completeDirectory(directory, null, urlOf)).toBe(directory);
  });

  it('is the directory as it came when no title can be compared', () => {
    const untitled = [{ ...directory[0], count: 0 }];
    expect(completeDirectory(untitled, [{ malId: 569, name: 'MAPPA', count: 127 }], urlOf)).toBe(untitled);
  });

  it.each([
    ['too few titles stored', 90],
    ['too many titles for the same company', 260],
  ])('is the directory as it came when the counts disagree: %s', (_, bones) => {
    const wrong = census.map((company) => (company.malId === 4 ? { ...company, count: bones } : company));
    expect(completeDirectory(directory, wrong, urlOf)).toBe(directory);
  });
});
