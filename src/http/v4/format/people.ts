import type { CharacterFull } from '../../../domain/character-full';
import type { CharacterMediaEntry } from '../../../domain/character-media';
import type { PersonDetail } from '../../../domain/person';
import type { PersonFull } from '../../../domain/person-full';
import type { PublishedManga, StaffPosition, VoiceActingRole } from '../../../domain/person-media';
import type { VoiceActor } from '../../../domain/voice-actor';
import { printedDay } from '../../../parsers/printed-date';
import { character } from './character';
import { characterMeta, givenNameFirst, jpgImage, type Media, malPage, personMeta, titleMeta, written } from './common';

export interface PersonRow {
  malId: number;
  name: string;
  url?: string;
  imageUrl: string | null;
  nameKanji?: string | null;
  birthday?: string | null;
  favorites?: number | null;
}

export function person(detail: PersonDetail) {
  return {
    mal_id: detail.malId,
    url: detail.url ?? malPage('people', detail.malId, detail.name),
    website_url: detail.website,
    images: jpgImage(detail.imageUrl),
    name: givenNameFirst(detail.name),
    given_name: detail.givenName,
    family_name: detail.familyName,
    // One text in a page stored before they were read apart.
    alternate_names: Array.isArray(detail.alternateNames) ? detail.alternateNames : [],
    birthday: printedDay(detail.birthday),
    favorites: detail.favorites,
    about: written(detail.about),
  };
}
export type JikanPerson = ReturnType<typeof person>;

export function personRow(row: PersonRow, detail: PersonDetail | undefined): JikanPerson {
  if (detail) return { ...person(detail), favorites: row.favorites ?? detail.favorites };
  const [family, given] = row.nameKanji?.split(' ') ?? [];
  return {
    mal_id: row.malId,
    url: row.url ?? malPage('people', row.malId, row.name),
    website_url: null,
    images: jpgImage(row.imageUrl),
    name: givenNameFirst(row.name),
    given_name: given ?? null,
    family_name: given ? family : null,
    alternate_names: [],
    birthday: printedDay(row.birthday ?? null),
    favorites: row.favorites ?? null,
    about: null,
  };
}

export function personAnime(entry: StaffPosition) {
  return {
    position: entry.positions.join(', '),
    anime: titleMeta('anime', entry.animeId, entry.animeTitle, entry.imageUrl),
  };
}

export function personManga(entry: PublishedManga) {
  return {
    position: entry.positions.join(', '),
    manga: titleMeta('manga', entry.mangaId, entry.mangaTitle, entry.imageUrl),
  };
}

export function personVoice(entry: VoiceActingRole) {
  return {
    role: entry.characterRole ?? '',
    anime: titleMeta('anime', entry.animeId, entry.animeTitle, entry.animeImageUrl),
    character: characterMeta(entry.characterId, entry.characterName, entry.characterImageUrl),
  };
}

export function personFull(detail: PersonFull) {
  return {
    ...person(detail),
    anime: detail.anime.map(personAnime),
    manga: detail.manga.map(personManga),
    voices: detail.voices.map(personVoice),
  };
}

/** A title a character is in. */
export function appearance<M extends Media>(media: M, entry: CharacterMediaEntry) {
  const title = titleMeta(media, entry.malId, entry.title, entry.imageUrl);
  return { role: entry.role ?? '', [media]: title } as { role: string } & Record<M, typeof title>;
}

export function characterVoice(entry: VoiceActor) {
  return { language: entry.language ?? '', person: personMeta(entry.malId, entry.name, entry.imageUrl) };
}

export function characterFull(detail: CharacterFull) {
  return {
    ...character(detail),
    anime: detail.anime.map((entry) => appearance('anime', entry)),
    manga: detail.manga.map((entry) => appearance('manga', entry)),
    voices: detail.voices.map(characterVoice),
  };
}
