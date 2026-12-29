import { orNull } from './stored-fields';

export interface ForumThread {
  topicId: number;
  title: string;
  startedBy: string | null;
  startedDate: string | null;
  replies: number | null;
  lastPostBy: string | null;
  /** ISO 8601 in UTC, counted from when the page was read where it says `Yesterday`. */
  lastPostDate: string | null;
}

export const storedThread = orNull<ForumThread>({ lastPostDate: null });

export const FORUM_PARSER_VERSION = 'forum-html-v3';
