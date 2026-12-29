import { orNull } from './stored-fields';

export interface RecommendationEntry {
  malId: number;
  title: string;
  imageUrl: string | null;
  recommendedMalId: number;
  recommendedTitle: string;
  recommendedImageUrl: string | null;
  content: string | null;
  username: string | null;
  /** ISO 8601 in UTC, counted from when the page was read where it says `3 hours ago`. */
  date: string | null;
}

export const storedRecommendation = orNull<RecommendationEntry>({ date: null });

// v3: entries with a very long title were dropped, and `imageUrl` was MAL's thumbnail.
export const RECOMMENDATION_PARSER_VERSION = 'recommendation-html-v3';
