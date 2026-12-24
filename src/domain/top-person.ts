export interface TopPersonEntry {
  malId: number;
  rank: number | null;
  name: string;
  nameKanji: string | null;
  imageUrl: string | null;
  birthday: string | null;
  favorites: number | null;
}

// v3: `rank`.
export const TOP_PEOPLE_PARSER_VERSION = 'top-people-html-v3';
