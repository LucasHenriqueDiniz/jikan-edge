export interface RecommendationEntry {
  malId: number;
  title: string;
  imageUrl: string | null;
  recommendedMalId: number;
  recommendedTitle: string;
  recommendedImageUrl: string | null;
  content: string | null;
  username: string | null;
}

// v3: entries with a very long title were dropped, and `imageUrl` was MAL's thumbnail.
export const RECOMMENDATION_PARSER_VERSION = 'recommendation-html-v3';
