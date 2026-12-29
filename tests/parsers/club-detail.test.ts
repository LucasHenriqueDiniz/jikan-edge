import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClubDetail } from '../../src/parsers/club-detail.parser';

const html = readFileSync('tests/fixtures/clubs/detail-valid.html', 'utf8');

describe('club detail parser', () => {
  it('normalizes a public club detail page', () => {
    const detail = parseClubDetail(html, 1, '2026-07-26T00:00:00.000Z');
    expect(detail.title).toBe('Cowboy Bebop');
    // A club page has no <link rel="canonical">, so og:url is the only source — and it keeps the
    // `clubs.php?cid=` form rather than a slug.
    expect(detail.url).toBe('https://myanimelist.net/clubs.php?cid=15826');
    expect(detail.members).toBe(1400);
    expect(detail.pictures).toBe(25);
    expect(detail.category).toBe('Anime');
    expect(detail.created).toBe('Mar 29, 2007');
    expect(detail.staff).toEqual([
      { username: 'Xinil', url: 'https://myanimelist.net/profile/Xinil', role: 'President' },
      { username: 'ExampleUser', url: 'https://myanimelist.net/profile/ExampleUser', role: 'Secretary' },
    ]);
  });

  // The right column of club 1, read on 2026-12-29.
  it('has the picture of the club and who can see it', () => {
    const real = readFileSync('tests/fixtures/clubs/detail-image-real.html', 'utf8');
    expect(parseClubDetail(real, 1)).toMatchObject({
      imageUrl: 'https://cdn.myanimelist.net/images/clubs/16/222057.jpg',
      access: 'public',
      members: 1403,
    });
    expect(parseClubDetail(html, 1)).toMatchObject({ imageUrl: null, access: 'public' });
  });
});
