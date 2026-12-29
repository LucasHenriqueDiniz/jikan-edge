import type { AnimeDetail } from '../../../domain/anime';
import type { UserMediaListEntry } from '../../../domain/list-entry';
import type { MangaDetail } from '../../../domain/manga';
import type { UserProfile, UserStatistics } from '../../../domain/user';
import type { Favorite, Favorites } from '../../../domain/user-favorites';
import type { UserSearchResult } from '../../../domain/user-search';
import type { UserFriend } from '../../../domain/user-social';
import type { UserUpdate, UserUpdates } from '../../../domain/user-updates';
import { moment, printedDay } from '../../../parsers/printed-date';
import { animeRow } from './anime';
import { characterMeta, type Media, personMeta, titleMeta, userImages, userMeta } from './common';
import { mangaRow } from './manga';

/** The profile prints no id. */
export function profile(user: UserProfile, readAt: string) {
  return {
    mal_id: null,
    username: user.canonicalUsername,
    url: user.profileUrl,
    images: userImages(user.avatarUrl),
    last_online: moment(user.lastOnlineAt, readAt),
    gender: user.gender,
    birthday: printedDay(user.birthday),
    location: user.location,
    joined: moment(user.joinedAt, readAt),
  };
}

export function userStatistics({ anime, manga }: UserStatistics) {
  return {
    anime: {
      days_watched: anime.daysWatched,
      mean_score: anime.meanScore,
      watching: anime.watching,
      completed: anime.completed,
      on_hold: anime.onHold,
      dropped: anime.dropped,
      plan_to_watch: anime.planToWatch,
      total_entries: anime.totalEntries,
      rewatched: anime.rewatched,
      episodes_watched: anime.episodesWatched,
    },
    manga: {
      days_read: manga.daysRead,
      mean_score: manga.meanScore,
      reading: manga.reading,
      completed: manga.completed,
      on_hold: manga.onHold,
      dropped: manga.dropped,
      plan_to_read: manga.planToRead,
      total_entries: manga.totalEntries,
      reread: manga.reread,
      chapters_read: manga.chaptersRead,
      volumes_read: manga.volumesRead,
    },
  };
}

export function favorites(all: Favorites) {
  const title = (media: Media) => (entry: Favorite) => ({
    ...titleMeta(media, entry.malId, entry.title ?? '', entry.imageUrl),
    type: entry.type ?? null,
    start_year: entry.startYear ?? null,
  });
  return {
    anime: all.anime.map(title('anime')),
    manga: all.manga.map(title('manga')),
    characters: all.characters.map((entry) => characterMeta(entry.malId, entry.name ?? '', entry.imageUrl)),
    people: all.people.map((entry) => personMeta(entry.malId, entry.name ?? '', entry.imageUrl)),
  };
}

/** `plan to watch`, as the lists say it, or `Plan to Watch`, as the profile does. */
const spokenStatus = (status: string) =>
  status.replace(/^on.hold$/i, 'On-Hold').replace(/\b(?!to\b)[a-z]/g, (letter) => letter.toUpperCase());

export function userUpdates(updates: UserUpdates, readAt: string) {
  const base = (media: Media, update: UserUpdate) => ({
    entry: titleMeta(media, update.entry.malId, update.entry.title, update.entry.imageUrl),
    // Jikan says 0 for a title without a score, here alone.
    score: update.score ?? 0,
    status: spokenStatus(update.status),
    date: moment(update.date, readAt),
  });
  return {
    anime: updates.anime.map((update) => ({
      ...base('anime', update),
      episodes_seen: update.progress,
      episodes_total: update.total,
    })),
    manga: updates.manga.map((update) => ({
      ...base('manga', update),
      chapters_read: update.progress,
      chapters_total: update.total,
    })),
  };
}

export function friend(entry: UserFriend, readAt: string) {
  return {
    user: userMeta(entry.username, entry.imageUrl),
    last_online: moment(entry.lastOnline, readAt),
    friends_since: moment(entry.friendsSince, readAt),
  };
}

/** A search prints when the user joined, and not when they were last there. */
export function foundUser(entry: UserSearchResult) {
  return { ...userMeta(entry.username, entry.avatarUrl), url: entry.url, last_online: null };
}

// MyAnimeList's own numbers. 5 is a status it no longer has.
const STATUS: Record<string, number> = {
  watching: 1,
  reading: 1,
  completed: 2,
  'on hold': 3,
  dropped: 4,
  'plan to watch': 6,
  'plan to read': 6,
};

function listed(entry: UserMediaListEntry) {
  return { score: entry.score ?? 0, tags: null, days: null, priority: null };
}

/** An entry of a user's anime list. What the title is comes from the stored one. */
export function animeListEntry(entry: UserMediaListEntry, detail: AnimeDetail | undefined) {
  const row = { malId: entry.malId, title: entry.title, imageUrl: entry.imageUrl, episodes: entry.total };
  const anime = animeRow(row, detail);
  return {
    watching_status: STATUS[entry.status ?? ''] ?? null,
    ...listed(entry),
    episodes_watched: entry.progress ?? 0,
    is_rewatching: null,
    watch_start_date: printedDate(entry.startedAt),
    watch_end_date: printedDate(entry.finishedAt),
    storage: null,
    anime: {
      mal_id: entry.malId,
      title: entry.title,
      url: anime.url,
      images: anime.images,
      type: anime.type,
      season: anime.season,
      year: anime.year,
      episodes: anime.episodes,
      rating: anime.rating,
      status: anime.status,
      airing: anime.airing,
      aired: anime.aired,
      studios: anime.studios,
      licensors: anime.licensors,
      genres: anime.genres,
      demographics: anime.demographics,
    },
  };
}

/** An entry of a user's manga list. MyAnimeList counts chapters and volumes, and the stored list the chapters. */
export function mangaListEntry(entry: UserMediaListEntry, detail: MangaDetail | undefined) {
  const row = { malId: entry.malId, title: entry.title, imageUrl: entry.imageUrl, chapters: entry.total };
  const manga = mangaRow(row, detail);
  return {
    reading_status: STATUS[entry.status ?? ''] ?? null,
    ...listed(entry),
    chapters_read: entry.progress ?? 0,
    volumes_read: null,
    is_rereading: null,
    read_start_date: printedDate(entry.startedAt),
    read_end_date: printedDate(entry.finishedAt),
    retail: null,
    manga: {
      mal_id: entry.malId,
      title: entry.title,
      url: manga.url,
      images: manga.images,
      type: manga.type,
      chapters: manga.chapters,
      volumes: manga.volumes,
      status: manga.status,
      publishing: manga.publishing,
      published: manga.published,
      magazines: manga.serializations,
      genres: manga.genres,
      demographics: manga.demographics,
    },
  };
}

/** `2002-10-18` as Jikan dates it. A date without its month or day is left out: it would be a wrong day. */
const printedDate = (day: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? `${day}T00:00:00+00:00` : null);
