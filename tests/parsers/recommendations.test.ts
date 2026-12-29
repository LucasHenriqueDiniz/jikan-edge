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

  it('counts `3 hours ago` from when the page was read', () => {
    const [entry] = parseRecommendations(html, false, '2026-12-29T15:36:00.000Z');
    expect(entry.date).toBe('2026-12-29T12:36:00+00:00');
  });

  it('keeps a recommendation with no date', () => {
    expect(parseRecommendations(html.replace(' - 3 hours ago', ''))[0]).toMatchObject({
      username: 'TownsAndCities',
      date: null,
    });
  });
});

// One card of `recommendations.php?s=recentrecs&t=anime&show=100`, fetched on 2026-12-22, with the
// author's username replaced by ExampleUser. The second title is 63431, whose name MAL prints four
// times before the `<strong>` that holds it, 1,605 characters after the side's own anchor.
describe('a recommendation with a very long title', () => {
  const card = readFileSync('tests/fixtures/recommendations/anime-long-title-real.html', 'utf8');

  it('has the day it was written', () => {
    expect(parseRecommendations(card)[0].date).toBe('2026-12-07T00:00:00+00:00');
  });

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

  it('does not take the second title from whatever follows the card', () => {
    const withoutSecondTitle = card.replace(/<strong>Tsuihou[^<]*<\/strong>/, '');
    expect(withoutSecondTitle).not.toBe(card);
    expect(parseRecommendations(`${withoutSecondTitle}<strong>Footer</strong>`, true)).toEqual([]);
  });
});

// The recommendation pages embed MAL's thumbnail (`…/142748t.jpg`); the rest of this API serves the
// original.
describe('recommendation images', () => {
  const card = readFileSync('tests/fixtures/recommendations/anime-long-title-real.html', 'utf8');

  it('are the original, not the thumbnail', () => {
    expect(parseRecommendations(card)[0]).toMatchObject({
      imageUrl: 'https://cdn.myanimelist.net/images/anime/1895/142748.jpg',
      recommendedImageUrl: 'https://cdn.myanimelist.net/images/anime/1963/160339.jpg',
    });
  });

  it('are the original in webp too', () => {
    const [entry] = parseRecommendations(card.replaceAll('.jpg', '.webp'));
    expect(entry.imageUrl).toBe('https://cdn.myanimelist.net/images/anime/1895/142748.webp');
  });
});
