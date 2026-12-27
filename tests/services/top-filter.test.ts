import { describe, expect, it } from 'vitest';
import { withFavorites } from '../../src/services/top-filter';

// What a page saved before `favorites` existed looks like when it is read back.
const old = [{ malId: 21, members: 258_371 }] as { malId: number; members: number | null; favorites: number | null }[];

describe('a ranking page saved before `favorites` existed', () => {
  it('has the number of the favorites tab under its own name', () => {
    expect(withFavorites(old, 'favorite')).toEqual([{ malId: 21, members: null, favorites: 258_371 }]);
  });

  it.each([null, 'bypopularity'])('keeps `members` on the tab %j', (tab) => {
    expect(withFavorites(old, tab)).toEqual([{ malId: 21, members: 258_371, favorites: null }]);
  });

  it('leaves a page of today, and a missing one, as they are', () => {
    const today = [{ malId: 21, members: null, favorites: 258_420 }];
    expect(withFavorites(today, 'favorite')).toEqual(today);
    expect(withFavorites(null, 'favorite')).toBeNull();
  });
});
