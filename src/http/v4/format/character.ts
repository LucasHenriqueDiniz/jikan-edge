import type { CharacterDetail } from '../../../domain/character';
import { characterImages, malPage, written } from './common';

/** What a list says about a character. `undefined` is a column the list does not have. */
export interface CharacterRow {
  malId: number;
  name: string;
  url?: string;
  imageUrl: string | null;
  nameKanji?: string | null;
  favorites?: number | null;
}

export function character(detail: CharacterDetail) {
  return {
    mal_id: detail.malId,
    url: detail.url ?? malPage('character', detail.malId, detail.name),
    images: characterImages(detail.imageUrl),
    name: detail.name,
    name_kanji: detail.nameKanji,
    // A page stored before the nicknames were read apart from the name has none.
    nicknames: detail.nicknames ?? [],
    favorites: detail.favorites,
    about: written(detail.about),
  };
}
export type JikanCharacter = ReturnType<typeof character>;

export function characterRow(row: CharacterRow, detail: CharacterDetail | undefined): JikanCharacter {
  if (detail) return { ...character(detail), favorites: row.favorites ?? detail.favorites };
  return {
    mal_id: row.malId,
    url: row.url ?? malPage('character', row.malId, row.name),
    images: characterImages(row.imageUrl),
    name: row.name,
    name_kanji: row.nameKanji ?? null,
    nicknames: [],
    favorites: row.favorites ?? null,
    about: null,
  };
}
