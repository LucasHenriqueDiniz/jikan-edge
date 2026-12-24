export interface TitleRecommendation {
  malId: number;
  title: string;
  imageUrl: string | null;
  votes: number;
}

// v3: two recommendations were counted as one.
export const TITLE_RECOMMENDATIONS_PARSER_VERSION = 'title-recommendations-html-v3';
