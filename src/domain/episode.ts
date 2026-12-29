import { orNull } from './stored-fields';

export interface Episode {
  number: number;
  title: string;
  titleJapanese: string | null;
  titleRomaji: string | null;
  url: string;
  aired: string | null;
  score: number | null;
  forumReplies: number | null;
  forumUrl: string | null;
  filler: boolean;
  recap: boolean;
}

export const storedEpisode = orNull<Episode>({ titleRomaji: null, forumUrl: null });

// v3: Filler and Recap rows were dropped (11 of One Piece's first 100), and the list now paginates.
export const EPISODES_PARSER_VERSION = 'episodes-html-v3';
