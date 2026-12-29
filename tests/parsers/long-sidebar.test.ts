import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAnimeDetail } from '../../src/parsers/anime-detail.parser';
import { parseMangaDetail } from '../../src/parsers/manga-detail.parser';
import { parsePersonDetail } from '../../src/parsers/person-detail.parser';
import { parseProducerDetail } from '../../src/parsers/producer-detail.parser';
import { parseStatistics } from '../../src/parsers/statistics.parser';

const AT = '2026-12-29T00:00:00.000Z';
const read = (path: string) => readFileSync(`tests/fixtures/${path}`, 'utf8');
/** The same page with a sidebar longer than any measured, right before the text `before`. */
const longer = (html: string, before: string) => {
  expect(html).toContain(before);
  return html.replace(before, `<!--${' '.repeat(200_000)}-->${before}`);
};

// These parsers read a fixed number of characters, and a field past it was answered as `null` with no error (#108).
describe('a page with a very long sidebar', () => {
  it.each([
    [
      'anime',
      read('anime/detail-one-piece-real.html'),
      '<h2>Information</h2>',
      (h: string) => parseAnimeDetail(h, 21, AT),
    ],
    ['manga', read('manga/detail-real.html'), '<h2>Information</h2>', (h: string) => parseMangaDetail(h, 2, AT)],
    ['person', read('people/detail-seki-real.html'), 'Birthday:', (h: string) => parsePersonDetail(h, 1, AT)],
    ['producer', read('producers/detail-valid.html'), 'Established:', (h: string) => parseProducerDetail(h, 1, AT)],
  ])('answers the same %s', (_, html, before, parse) => {
    expect(parse(html).favorites ?? 0).toBeGreaterThan(0);
    expect(parse(longer(html, before))).toEqual(parse(html));
  });

  // Tenki no Ko's own page, from the heading of its statistics to the end of the scores (2026-12-29). On the whole
  // page it starts at character 144,284, and /v1/anime/38826/statistics answered `null` and no score.
  it('answers the statistics', () => {
    const html = read('statistics/anime-stats-tenki-no-ko-real.html');
    const statistics = parseStatistics(' '.repeat(144_284) + html, AT);
    expect(statistics.status).toEqual({
      inProgress: 28_332,
      completed: 884_096,
      onHold: 6_275,
      dropped: 2_424,
      planned: 241_787,
      total: 1_162_914,
    });
    expect(statistics.scores).toHaveLength(10);
    expect(statistics.scores[0]).toEqual({ score: 10, votes: 133_112, percentage: 19.1 });
  });
});
