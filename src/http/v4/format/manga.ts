import type { MangaDetail } from '../../../domain/manga';
import { startedNotEnded } from './anime';
import { links, listedRange, malPage, printedRange, refs, relations, titleImages, titles, written } from './common';

/** What a list says about a title. `undefined` is a column the list does not have. */
export interface MangaRow {
  malId: number;
  title: string;
  url?: string;
  imageUrl: string | null;
  type?: string | null;
  volumes?: number | null;
  chapters?: number | null;
  score?: number | null;
  members?: number | null;
  favorites?: number | null;
  synopsis?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  /** Only from the list MyAnimeList sorts by it: elsewhere the position is the row's, not the title's. */
  rank?: number;
  popularity?: number;
}

export function manga(detail: MangaDetail) {
  return {
    mal_id: detail.malId,
    url: detail.url ?? malPage('manga', detail.malId, detail.title),
    images: titleImages(detail.imageUrl),
    approved: true,
    titles: titles(detail),
    title: detail.title,
    title_english: detail.titleEnglish,
    title_japanese: detail.titleJapanese,
    title_synonyms: detail.titleSynonyms,
    type: detail.type === 'Unknown' ? null : detail.type,
    chapters: detail.chapters,
    volumes: detail.volumes,
    status: detail.status,
    publishing: detail.publishing,
    published: printedRange(detail.published),
    score: detail.score,
    // Jikan's own duplicate of `score`, which its clients still read.
    scored: detail.score,
    scored_by: detail.score === null ? null : detail.scoredBy,
    rank: detail.rank,
    popularity: detail.popularity,
    members: detail.members,
    favorites: detail.favorites,
    synopsis: written(detail.synopsis),
    background: (detail.background ?? '') as string | null,
    authors: refs('people', detail.authors),
    serializations: refs('manga', detail.serializations),
    genres: refs('manga', detail.genres),
    explicit_genres: refs('manga', []),
    themes: refs('manga', detail.themes),
    demographics: refs('manga', detail.demographics),
  };
}
export type JikanManga = ReturnType<typeof manga>;

/** One row of a list, with the same precedence as `animeRow`. */
export function mangaRow(row: MangaRow, detail: MangaDetail | undefined, now = new Date()): JikanManga {
  const base = detail ? manga(detail) : unstored(row, now);
  const score = row.score === undefined ? base.score : row.score;
  return {
    ...base,
    chapters: row.chapters ?? base.chapters,
    volumes: row.volumes ?? base.volumes,
    score,
    scored: score,
    scored_by: score === null ? null : base.scored_by,
    members: row.members ?? base.members,
    favorites: row.favorites ?? base.favorites,
    rank: row.rank ?? base.rank,
    popularity: row.popularity ?? base.popularity,
  };
}

function unstored(row: MangaRow, now: Date): JikanManga {
  const published = listedRange(row.startDate ?? null, row.endDate ?? null);
  return {
    ...manga({
      malId: row.malId,
      url: row.url ?? null,
      title: row.title,
      titleEnglish: null,
      titleJapanese: null,
      titleSynonyms: [],
      imageUrl: row.imageUrl,
      images: { small: null, medium: null, large: null },
      synopsis: row.synopsis ?? null,
      background: null,
      type: row.type ?? null,
      volumes: null,
      chapters: null,
      status: null,
      publishing: startedNotEnded(published, now),
      published: { from: null, to: null, string: null },
      authors: [],
      serializations: [],
      genres: [],
      themes: [],
      demographics: [],
      score: null,
      scoredBy: null,
      rank: null,
      popularity: null,
      members: null,
      favorites: null,
      relations: [],
      externalLinks: [],
      fetchedAt: '',
    }),
    background: null,
    published,
  };
}

export function mangaFull(detail: MangaDetail) {
  return { ...manga(detail), relations: relations(detail.relations), external: links(detail.externalLinks) };
}
