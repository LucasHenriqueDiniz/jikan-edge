import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isMissingEpisode, parseEpisodeDetail } from '../../src/parsers/episode-detail.parser';

// The heading and notice of `/anime/21/x/episode/99999`, as MAL served them on 2026-10-11 — with a
// 200, which is why the page itself has to say the episode is missing.
const missing = readFileSync('tests/fixtures/episodes/episode-detail-missing-real.html', 'utf8');

describe('an episode MAL has no page for', () => {
  it('is recognised by its notice', () => {
    expect(isMissingEpisode(missing)).toBe(true);
  });

  // Without the check the parser happily returns every field null, which production served as a 200.
  it('is what the parser alone would have turned into an all-null episode', () => {
    expect(parseEpisodeDetail(missing, 21, 99_999)).toMatchObject({ title: null, synopsis: null });
  });

  it('does not match a real episode list row', () => {
    expect(isMissingEpisode(readFileSync('tests/fixtures/episodes/one-piece-filler-real.html', 'utf8'))).toBe(false);
  });
});

// The headings of `/anime/20/x/episode/26` and `/anime/21/x/episode/50`, fetched on 2026-12-22. The
// label is a `<span>` inside the heading, after the title.
describe('a Recap or Filler episode', () => {
  const heading = (label: string) => readFileSync(`tests/fixtures/episodes/episode-detail-${label}-real.html`, 'utf8');

  it('is flagged, with the label out of the title', () => {
    expect(parseEpisodeDetail(heading('recap'), 20, 26)).toMatchObject({
      title: 'Special Report: Live from the Forest of Death!',
      filler: false,
      recap: true,
    });
    expect(parseEpisodeDetail(heading('filler'), 21, 50)).toMatchObject({
      title: 'Usopp vs. Daddy the Parent! Showdown at High!',
      filler: true,
      recap: false,
    });
  });

  it('gets both flags when it has both labels', () => {
    const label = /<span[^>]*icon-episode-type-bg[^>]*>\s*Filler\s*<\/span>/;
    const both = heading('filler').replace(label, (filler) => filler + filler.replace('Filler', 'Recap'));
    expect(parseEpisodeDetail(both, 21, 50)).toMatchObject({
      title: 'Usopp vs. Daddy the Parent! Showdown at High!',
      filler: true,
      recap: true,
    });
  });
});
