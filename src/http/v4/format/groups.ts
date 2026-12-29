import type { ClubDetail } from '../../../domain/club';
import type { ClubListEntry } from '../../../domain/club-list';
import type { ClubRelations } from '../../../domain/club-relations';
import type { Magazine } from '../../../domain/magazine';
import type { ProducerDetail } from '../../../domain/producer';
import type { ProducerFull } from '../../../domain/producer-full';
import type { ProducerListEntry } from '../../../domain/producer-list';
import { printedDay } from '../../../parsers/printed-date';
import { jpgImage, links, malPage, slug } from './common';

const company = (malId: number, name: string) => `https://myanimelist.net/anime/producer/${malId}/${slug(name)}`;

/** A row of the producers. The directory has the address without the name. The other names and the text about it are on the producer's own page alone. */
export function producerRow(row: Omit<ProducerListEntry, 'url'>, detail: ProducerDetail | undefined) {
  return {
    mal_id: row.malId,
    url: company(row.malId, row.name),
    titles: [{ type: 'Default', title: row.name }],
    images: jpgImage(detail?.imageUrl ?? null),
    favorites: detail?.favorites ?? null,
    established: printedDay(detail?.established ?? null),
    about: null as string | null,
    count: row.count,
  };
}

export function producer(detail: ProducerFull, count: number | null) {
  return { ...producerRow({ ...detail, count: 0 }, detail), about: detail.about, count };
}

export function producerFull(detail: ProducerFull, count: number | null) {
  return { ...producer(detail, count), external: links(detail.external) };
}

export const magazine = ({ malId, name, url, count }: Magazine) => ({ mal_id: malId, name, url, count });

const clubPage = (malId: number) => `https://myanimelist.net/clubs.php?cid=${malId}`;

/** The list prints no category, date or access: they are on the club's own page. */
export function clubRow(entry: ClubListEntry) {
  return {
    mal_id: entry.malId,
    name: entry.title,
    url: clubPage(entry.malId),
    images: jpgImage(entry.imageUrl),
    members: entry.members,
    category: null as string | null,
    created: null as string | null,
    access: null as string | null,
  };
}

export function club(detail: ClubDetail) {
  return {
    ...clubRow({ ...detail, description: null }),
    category: detail.category?.toLowerCase() ?? null,
    created: printedDay(detail.created),
    access: detail.access,
  };
}

export function clubRelations({ anime, manga, characters }: ClubRelations) {
  const ref = (type: 'anime' | 'manga' | 'character', malId: number, name: string) => ({
    mal_id: malId,
    type,
    name,
    url: malPage(type, malId, name),
  });
  return {
    anime: anime.map((entry) => ref('anime', entry.malId, entry.title)),
    manga: manga.map((entry) => ref('manga', entry.malId, entry.title)),
    characters: characters.map((entry) => ref('character', entry.malId, entry.name)),
  };
}
