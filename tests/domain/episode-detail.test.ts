import { describe, expect, it } from 'vitest';
import { type EpisodeDetail, withTypeFlags } from '../../src/domain/episode-detail';

const episode = {
  malId: 20,
  episode: 26,
  titleAlternative: null,
  duration: '00:23:12',
  aired: null,
  synopsis: null,
};

describe('an episode stored before it had filler and recap', () => {
  const stored = (title: string | null) => withTypeFlags({ ...episode, title } as EpisodeDetail);

  it('gets them from the label its title ends in', () => {
    expect(stored('Special Report: Live from the Forest of Death! Recap')).toEqual({
      ...episode,
      title: 'Special Report: Live from the Forest of Death!',
      filler: false,
      recap: true,
    });
    expect(stored('Showdown at High! Filler')).toMatchObject({
      title: 'Showdown at High!',
      filler: true,
      recap: false,
    });
  });

  it('has both false without a label', () => {
    expect(stored('Asteroid Blues')).toMatchObject({ title: 'Asteroid Blues', filler: false, recap: false });
    expect(stored(null)).toMatchObject({ title: null, filler: false, recap: false });
  });

  it('is left alone once it has them, whatever its title says', () => {
    const current = { ...episode, title: 'The Recap', filler: false, recap: false };
    expect(withTypeFlags(current)).toBe(current);
  });
});
