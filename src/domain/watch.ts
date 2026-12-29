import { orNull } from './stored-fields';

export interface WatchEpisodeEntry {
  animeId: number;
  animeTitle: string;
  imageUrl: string | null;
  episodes: string[];
  /** The ones of `episodes` that MyAnimeList marks as paid. */
  paidEpisodes: string[] | null;
  /** Whether MyAnimeList showed the videos as blocked where the page was read. */
  regionLocked: boolean | null;
}

export const storedWatchEpisodes = orNull<WatchEpisodeEntry>({ paidEpisodes: null, regionLocked: null });

export interface WatchPromoEntry {
  animeId: number;
  animeTitle: string;
  imageUrl: string | null;
  title: string;
  videoUrl: string | null;
}

export const WATCH_PARSER_VERSION = 'watch-html-v2';
