import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClubList } from '../../src/parsers/club-list.parser';

const html = readFileSync('tests/fixtures/clubs/index-valid.html', 'utf8');

describe('club list parser', () => {
  it('extracts club entries', () => {
    const clubs = parseClubList(html);
    expect(clubs).toEqual([
      {
        malId: 94046,
        title: 'chud club',
        imageUrl: 'https://cdn.myanimelist.net/images/clubs/18/374551.jpg',
        description: 'club for chuds',
        members: 25,
      },
      {
        malId: 39921,
        title: "Namine's Club",
        imageUrl: 'https://cdn.myanimelist.net/images/clubs/16/371139.jpg',
        description: 'A cafe for fans',
        members: 12,
      },
    ]);
  });
});

// The Detective Conan club's row of `clubs.php`, fetched on 2026-12-22, with the president's and the
// last commenter's usernames replaced by ExampleUser. MAL prints its member count as `1,558`.
describe('a club with 1,000 members or more', () => {
  it('has its member count', () => {
    const [club] = parseClubList(readFileSync('tests/fixtures/clubs/thousands-members-real.html', 'utf8'));
    expect(club).toMatchObject({ malId: 2418, title: 'Detective Conan', members: 1_558 });
  });
});
