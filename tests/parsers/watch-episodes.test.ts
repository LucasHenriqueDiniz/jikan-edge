import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWatchEpisodes } from '../../src/parsers/watch-episodes.parser';

const html = readFileSync('tests/fixtures/watch/episodes-valid.html', 'utf8');

describe('watch episodes parser', () => {
  it('extracts recent episode entries', () => {
    const entries = parseWatchEpisodes(html);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ animeId: 50855, animeTitle: 'Yamato yo, Towa ni: Rebel 3199' });
    expect(entries[0].episodes).toEqual(['Episode 22', 'Episode 21']);
    expect(entries[0].imageUrl).toContain('cdn.myanimelist.net');
  });

  // Two cards of the page, read on 2026-12-29: MyAnimeList marks the block of the second one as blocked.
  it('tells the paid episodes and the blocked titles', () => {
    const real = readFileSync('tests/fixtures/watch/episodes-blocked-real.html', 'utf8');
    const read = (page: string) =>
      parseWatchEpisodes(page).map(({ animeId, paidEpisodes, regionLocked }) => [animeId, paidEpisodes, regionLocked]);
    expect(read(real)).toEqual([
      [59978, ['Episode 1'], false],
      [6811, ['Episode 26', 'Episode 25'], true],
    ]);
    const free = real.replace(/<span\s+class="icon-pay[^>]*><\/span>/, '');
    expect(read(free)[0]).toEqual([59978, [], false]);
  });
});
