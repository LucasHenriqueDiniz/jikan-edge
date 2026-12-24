export interface TopCharacterWorkRef {
  malId: number;
  title: string;
}

export interface TopCharacterEntry {
  malId: number;
  rank: number | null;
  name: string;
  nameKanji: string | null;
  imageUrl: string | null;
  animeography: TopCharacterWorkRef[];
  mangaography: TopCharacterWorkRef[];
  favorites: number | null;
}

// v3: `rank`.
export const TOP_CHARACTERS_PARSER_VERSION = 'top-characters-html-v3';
