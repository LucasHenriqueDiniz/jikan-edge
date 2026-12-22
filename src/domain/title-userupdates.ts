export interface TitleUserUpdate {
  username: string;
  imageUrl: string | null;
  score: number | null;
  status: string;
  progress: number | null;
  total: number | null;
  date: string;
}

/**
 * MAL counts a manga twice, in volumes and in chapters, where an anime has one counter. `progress` and
 * `total` hold whichever of the two has something read, volumes first, so their unit changes from row
 * to row. They stay that way for the callers that read them; these four say what is what.
 */
export interface MangaUserUpdate extends TitleUserUpdate {
  volumesRead: number | null;
  volumesTotal: number | null;
  chaptersRead: number | null;
  chaptersTotal: number | null;
}

// v3: volumes and chapters apart on a manga, and the total of a title nothing was seen of (`- / 26`).
export const TITLE_USERUPDATES_PARSER_VERSION = 'title-userupdates-html-v3';

/**
 * Gives a row stored before v3 the four fields it lacks, as null: which unit its `progress` is in was
 * not stored. The stale fallback can still serve such a row, and the OpenAPI document marks the fields
 * required. It can go once the retention run has cleared the v2 rows.
 */
export function withMangaCounters(stored: MangaUserUpdate): MangaUserUpdate {
  if (stored.chaptersRead !== undefined) return stored;
  return { ...stored, volumesRead: null, volumesTotal: null, chaptersRead: null, chaptersTotal: null };
}
