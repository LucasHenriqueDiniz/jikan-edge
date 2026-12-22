import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRecommendations } from '../../src/parsers/recommendations.parser';

const html = readFileSync('tests/fixtures/recommendations/anime-valid.html', 'utf8');

describe('recommendations parser', () => {
  it('extracts recommendation pairs', () => {
    const entries = parseRecommendations(html);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      malId: 46488,
      title: 'Tai-Ari deshita. Ojousama wa Kakutou Game nante Shinai',
      recommendedMalId: 59360,
      recommendedTitle: 'Rock wa Lady no Tashinami deshite',
      username: 'TownsAndCities',
    });
    expect(entries[0].content).toContain('upper class all girls boarding school');
  });
});

// One card of `recommendations.php?s=recentrecs&t=anime&show=100`, fetched on 2026-12-22, with the
// author's username replaced by ExampleUser. The second title is 63431, whose name MAL prints four
// times before the `<strong>` that holds it, 1,605 characters after the side's own anchor.
describe('a recommendation with a very long title', () => {
  const card = readFileSync('tests/fixtures/recommendations/anime-long-title-real.html', 'utf8');

  it('is kept, with both titles whole', () => {
    const entries = parseRecommendations(card);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      malId: 30831,
      title: 'Kono Subarashii Sekai ni Shukufuku wo!',
      recommendedMalId: 63431,
      username: 'ExampleUser',
    });
    expect(entries[0].recommendedTitle).toMatch(/^Tsuihou sareta Cheat Fuyo Majutsushi.*Nokotta Hitotachi Daijoubu\?$/);
  });

  // Each side reads up to the other's anchor and no further, so a side whose title is missing drops
  // the card instead of borrowing the other side's.
  it('does not read the second title as the first one', () => {
    const withoutFirstTitle = card.replace('<strong>Kono Subarashii Sekai ni Shukufuku wo!</strong>', '');
    expect(parseRecommendations(withoutFirstTitle, true)).toEqual([]);
  });
});
