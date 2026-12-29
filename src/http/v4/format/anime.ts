import type { AnimeDetail, Trailer } from '../../../domain/anime';
import type { AnimeFull } from '../../../domain/anime-full';
import type { AnimeThemeSongs, ThemeSong } from '../../../domain/anime-theme';
import type { CharacterRole } from '../../../domain/characters-staff';
import type { Episode } from '../../../domain/episode';
import {
  characterImages,
  jpgImage,
  links,
  listedRange,
  malPage,
  printedDay,
  printedRange,
  refs,
  relations,
  titleImages,
  titles,
  written,
} from './common';

/** What a list says about a title. `undefined` is a column the list does not have. */
export interface AnimeRow {
  malId: number;
  title: string;
  url?: string;
  imageUrl: string | null;
  type?: string | null;
  episodes?: number | null;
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

/**
 * The thumbnails of the video, built from its id as Jikan did. Its last answers have them all null, with the
 * id: it stopped reading them when MyAnimeList moved to YouTube's no-cookie player.
 */
function trailerImages(youtubeId: string | null | undefined) {
  const image = (file: string) => (youtubeId ? `https://img.youtube.com/vi/${youtubeId}/${file}.jpg` : null);
  return {
    image_url: image('default'),
    small_image_url: image('sddefault'),
    medium_image_url: image('mqdefault'),
    large_image_url: image('hqdefault'),
    maximum_image_url: image('maxresdefault'),
  };
}

export function trailer(source: Trailer | null) {
  return {
    youtube_id: source?.youtubeId ?? null,
    url: source?.url ?? null,
    embed_url: source?.embedUrl ?? null,
    images: trailerImages(source?.youtubeId),
  };
}

/** `24 min. per ep.` as `24 min per ep`, `1 hr. 46 min.` as `1 hr 46 min`. */
const duration = (text: string | null) => text?.replace(/\./g, '') ?? null;

// The search column has the short form of the rating, and Jikan answers with the long one.
const LONG_RATING = [
  'G - All Ages',
  'PG - Children',
  'PG-13 - Teens 13 or older',
  'R - 17+ (violence & profanity)',
  'R+ - Mild Nudity',
  'Rx - Hentai',
];
export function longRating(text: string | null | undefined): string | null {
  if (!text || text === 'None') return null;
  return LONG_RATING.find((rating) => rating === text || rating.split(' - ')[0] === text) ?? text;
}

const known = (type: string | null | undefined) => (type && type !== 'Unknown' ? type : null);

function broadcast(source: AnimeDetail['broadcast']) {
  // The page writes the zone as `(JST)`, and Jikan as the zone's own name.
  if (source.time === null) return { day: null, time: null, timezone: null, string: source.string };
  return {
    day: source.day,
    time: source.time,
    timezone: source.timezone === 'JST' ? 'Asia/Tokyo' : source.timezone,
    string: source.string,
  };
}

export function anime(detail: AnimeDetail) {
  return {
    mal_id: detail.malId,
    url: detail.url ?? malPage('anime', detail.malId, detail.title),
    images: titleImages(detail.imageUrl),
    trailer: trailer(detail.trailer),
    approved: true,
    titles: titles(detail),
    title: detail.title,
    title_english: detail.titleEnglish,
    title_japanese: detail.titleJapanese,
    title_synonyms: detail.titleSynonyms,
    type: known(detail.type),
    source: detail.source,
    episodes: detail.episodes,
    status: detail.status,
    airing: detail.airing,
    aired: printedRange(detail.aired),
    duration: duration(detail.duration),
    rating: longRating(detail.rating),
    score: detail.score,
    scored_by: detail.score === null ? null : detail.scoredBy,
    rank: detail.rank,
    popularity: detail.popularity,
    members: detail.members,
    favorites: detail.favorites,
    synopsis: written(detail.synopsis),
    background: (detail.background ?? '') as string | null,
    season: detail.season,
    year: detail.year,
    broadcast: broadcast(detail.broadcast),
    producers: refs('anime', detail.producers),
    licensors: refs('anime', detail.licensors),
    studios: refs('anime', detail.studios),
    genres: refs('anime', detail.genres),
    explicit_genres: refs('anime', []),
    themes: refs('anime', detail.themes),
    demographics: refs('anime', detail.demographics),
  };
}
export type JikanAnime = ReturnType<typeof anime>;

/**
 * One row of a list. The row's own numbers are newer than the stored page's, and they are what the list is
 * sorted by, so they win. A title this API has not stored is answered with what the row says and `null` for
 * the rest: no page is fetched for it.
 */
export function animeRow(row: AnimeRow, detail: AnimeDetail | undefined, now = new Date()): JikanAnime {
  const base = detail ? anime(detail) : unstored(row, now);
  return {
    ...base,
    episodes: row.episodes ?? base.episodes,
    score: row.score === undefined ? base.score : row.score,
    scored_by: row.score === null ? null : base.scored_by,
    members: row.members ?? base.members,
    favorites: row.favorites ?? base.favorites,
    rank: row.rank ?? base.rank,
    popularity: row.popularity ?? base.popularity,
  };
}

function unstored(row: AnimeRow, now: Date): JikanAnime {
  const aired = listedRange(row.startDate ?? null, row.endDate ?? null);
  return {
    ...anime({
      malId: row.malId,
      url: row.url ?? null,
      title: row.title,
      titleEnglish: null,
      titleJapanese: null,
      titleSynonyms: [],
      imageUrl: row.imageUrl,
      images: { small: null, medium: null, large: null },
      trailer: { youtubeId: null, url: null, embedUrl: null },
      synopsis: row.synopsis ?? null,
      background: null,
      type: row.type ?? null,
      episodes: null,
      status: null,
      airing: startedNotEnded(aired, now),
      aired: { from: null, to: null, string: null },
      season: null,
      year: null,
      broadcast: { day: null, time: null, timezone: null, string: null },
      studios: [],
      producers: [],
      licensors: [],
      genres: [],
      themes: [],
      demographics: [],
      duration: null,
      rating: null,
      score: null,
      scoredBy: null,
      rank: null,
      popularity: null,
      members: null,
      favorites: null,
      source: null,
      relations: [],
      externalLinks: [],
      streaming: [],
      fetchedAt: '',
    }),
    background: null,
    aired,
  };
}

/** `airing` and `publishing` cannot be null for a typed client, so the dates of the row answer. */
export function startedNotEnded(range: { from: string | null; to: string | null }, now: Date): boolean {
  const today = now.toISOString();
  return range.from !== null && range.from <= today && (range.to === null || range.to >= today);
}

function song({ title, artist, episodes }: ThemeSong, index: number, all: ThemeSong[]): string {
  const number = all.length > 1 ? `${index + 1}: ` : '';
  return `${number}"${title}"${artist ? ` by ${artist}` : ''}${episodes ? ` (${episodes})` : ''}`;
}

export function themes(songs: AnimeThemeSongs) {
  return { openings: songs.openings.map(song), endings: songs.endings.map(song) };
}

export function animeFull(detail: AnimeFull) {
  return {
    ...anime(detail),
    relations: relations(detail.relations),
    theme: themes(detail.themeSongs),
    external: links(detail.externalLinks),
    streaming: links(detail.streaming),
  };
}

export function animeCharacter(entry: CharacterRole) {
  return {
    character: {
      mal_id: entry.malId,
      url: malPage('character', entry.malId, entry.name),
      images: characterImages(entry.imageUrl),
      name: entry.name,
    },
    role: entry.role ?? '',
    favorites: entry.favorites ?? 0,
    voice_actors: entry.voiceActors.map((actor) => ({
      person: {
        mal_id: actor.malId,
        url: malPage('people', actor.malId, actor.name),
        images: jpgImage(actor.imageUrl),
        name: actor.name,
      },
      language: actor.language ?? '',
    })),
  };
}

export function episode(entry: Episode) {
  return {
    mal_id: entry.number,
    url: entry.url,
    title: entry.title,
    title_japanese: entry.titleJapanese,
    title_romanji: null,
    aired: printedDay(entry.aired),
    score: entry.score,
    filler: entry.filler,
    recap: entry.recap,
    forum_url: null,
  };
}
