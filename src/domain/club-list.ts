export interface ClubListEntry {
  malId: number;
  title: string;
  imageUrl: string | null;
  description: string | null;
  members: number | null;
}

// v3: `members` was null for every club with 1,000 members or more.
export const CLUB_LIST_PARSER_VERSION = 'club-list-html-v3';
