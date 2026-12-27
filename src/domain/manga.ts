import type { ImageSet } from './image';
import type { DateRange, ExternalLink, RelationEntry } from './anime';
import type { MalRef } from './mal-ref';

export interface MangaDetail {
  malId: number;
  url: string | null;
  title: string;
  titleEnglish: string | null;
  titleJapanese: string | null;
  titleSynonyms: string[];
  imageUrl: string | null;
  images: ImageSet;
  synopsis: string | null;
  background: string | null;
  type: string | null;
  volumes: number | null;
  chapters: number | null;
  status: string | null;
  publishing: boolean;
  published: DateRange;
  authors: MalRef[];
  // `serializations` is the array MAL's own page carries; the old singular `serialization` string
  // could only ever hold the first magazine.
  serializations: MalRef[];
  genres: MalRef[];
  themes: MalRef[];
  demographics: MalRef[];
  score: number | null;
  scoredBy: number | null;
  rank: number | null;
  popularity: number | null;
  members: number | null;
  favorites: number | null;
  relations: RelationEntry[];
  externalLinks: ExternalLink[];
  fetchedAt: string;
}

// A row of the ranking. `rank` and `published` read like `TopAnimeEntry`'s `rank` and `aired`.
export interface MangaListEntry {
  malId: number;
  rank: number | null;
  title: string;
  imageUrl: string | null;
  score: number | null;
  type: string | null;
  volumes: number | null;
  startDate: string | null;
  published: DateRange;
  members: number | null;
  /** Only on the favorites tab, which prints it in place of `members`. Null on the others. */
  favorites: number | null;
}

// v3: relations read the `entries-table` as well as the tiles (Berserk lost its Spin-Off and Other).
// v4: `background` was null for every manga.
export const MANGA_PARSER_VERSION = 'manga-html-v4';

// Same reasoning as TOP_ANIME_PARSER_VERSION: the top list is a different shape from the detail,
// and sharing one version coupled their invalidation for no reason.
//
// v2: `type` was cut to its first word ("Light Novel" came out as "Light").
// v3: titles still held HTML entities ("Omniscient Reader&#039;s Viewpoint").
// v4: `rank` and `published`.
// v5: `favorites`, which the favorites tab used to answer in `members`.
export const TOP_MANGA_PARSER_VERSION = 'top-manga-html-v5';
