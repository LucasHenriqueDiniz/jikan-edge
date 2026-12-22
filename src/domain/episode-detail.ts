export interface EpisodeDetail {
  malId: number;
  episode: number;
  title: string | null;
  titleAlternative: string | null;
  duration: string | null;
  aired: string | null;
  synopsis: string | null;
  filler: boolean;
  recap: boolean;
}

// v3: an episode MAL has no page for used to be cached as a 200 with every field null; it is a 404
// now, and the bump stops those rows being served for the rest of their TTL.
//
// v4: `filler` and `recap`, which used to be a word at the end of the title.
export const EPISODE_DETAIL_PARSER_VERSION = 'episode-detail-html-v4';

/**
 * Gives an episode stored before v4 the two fields it lacks, out of the label its title still ends in.
 * The stale fallback serves a stored row whatever its version, so without this such a row would answer
 * without two fields the OpenAPI document marks required. Done on read, not by a migration: that would
 * have to scan the production tables. It can go once the retention run has cleared the v3 rows.
 */
export function withTypeFlags(stored: EpisodeDetail): EpisodeDetail {
  if (stored.filler !== undefined && stored.recap !== undefined) return stored;
  const [, title, label] = stored.title?.match(/^(.*?)\s*\b(Filler|Recap)$/) ?? [];
  return {
    ...stored,
    title: label ? title || null : stored.title,
    filler: label === 'Filler',
    recap: label === 'Recap',
  };
}
