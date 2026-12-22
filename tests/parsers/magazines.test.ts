import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMagazines } from '../../src/parsers/magazines.parser';

function buildLargeFixture(count: number): string {
  const entries = Array.from(
    { length: count },
    (_, index) =>
      `<a href="/manga/magazine/${index + 1}/Mag_${index + 1}" class="genre-name-link">Mag ${index + 1} (${index + 1})</a>`,
  ).join('\n');
  return `<!doctype html><html><body>${entries}</body></html>`;
}

describe('magazines parser', () => {
  it('extracts a large magazine directory', () => {
    const magazines = parseMagazines(buildLargeFixture(600));
    expect(magazines.length).toBe(600);
    expect(magazines[0]).toEqual({
      malId: 1,
      name: 'Mag 1',
      count: 1,
      url: 'https://myanimelist.net/manga/magazine/1/Mag_1',
    });
  });

  it('rejects an implausibly short magazine directory', () => {
    const html = readFileSync('tests/fixtures/magazines/short-list.html', 'utf8');
    expect(() => parseMagazines(html)).toThrow('invalid_magazine_list');
  });
});

// Three neighbouring links of MAL's magazine directory, fetched on 2026-12-22. Two of the names have
// parentheses of their own, before the ones that hold the number of titles.
describe('a magazine with parentheses in its name', () => {
  const real = readFileSync('tests/fixtures/magazines/parentheses-real.html', 'utf8');
  const byId = new Map(parseMagazines(real + buildLargeFixture(600)).map((magazine) => [magazine.malId, magazine]));

  it('is listed, with the count from the last parentheses', () => {
    expect(byId.get(83)).toMatchObject({ name: 'Shounen Jump (Weekly)', count: 830 });
    expect(byId.get(129)).toMatchObject({ name: 'Shounen Jump (Monthly)', count: 67 });
    expect(byId.get(548)).toMatchObject({ name: 'Shounen Jump NEXT!', count: 34 });
  });

  it('gets a valid url', () => {
    const url = byId.get(83)?.url ?? '';
    expect(url).toBe('https://myanimelist.net/manga/magazine/83/Shounen_Jump_(Weekly)');
    expect(new URL(url).href).toBe(url);
  });

  // MAL prints `(1988)` on this page today and `1,558` on the club list.
  it('reads a count with a thousands separator', () => {
    const magazines = parseMagazines(real.replace('(830)', '(1,830)') + buildLargeFixture(600));
    expect(magazines.find((magazine) => magazine.malId === 83)?.count).toBe(1_830);
  });
});
