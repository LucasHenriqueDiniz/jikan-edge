import type { CharacterRole, StaffMember } from '../../../domain/characters-staff';
import type { EpisodeDetail } from '../../../domain/episode-detail';
import type { ForumThread } from '../../../domain/forum';
import type { NewsItem } from '../../../domain/news';
import type { EntryStatistics } from '../../../domain/statistics';
import type { TitleRecommendation } from '../../../domain/title-recommendation';
import type { MangaUserUpdate, TitleUserUpdate } from '../../../domain/title-userupdates';
import type { EpisodeVideoEntry, MusicVideoEntry, TitleVideos } from '../../../domain/videos';
import type { WatchEpisodeEntry, WatchPromoEntry } from '../../../domain/watch';
import { moment, printedDay } from '../../../parsers/printed-date';
import { trailer } from './anime';
import { characterMeta, jpgImage, type Media, malPage, personMeta, profilePage, titleMeta, userMeta } from './common';

/** `Director, Storyboard (eps 1, 5)` as its two roles: a comma inside parentheses separates nothing. */
const roles = (text: string | null) => text?.split(/,\s*(?![^()]*\))/).filter(Boolean) ?? [];

export function staffMember(entry: StaffMember) {
  return { person: personMeta(entry.malId, entry.name, entry.imageUrl), positions: roles(entry.role) };
}

export function mangaCharacter(entry: CharacterRole) {
  return { character: characterMeta(entry.malId, entry.name, entry.imageUrl), role: entry.role ?? '' };
}

/** `Asteroid Blues (アステロイド・ブルース)`: the title in Latin letters, then the Japanese one. */
function otherTitles(text: string | null): { title_japanese: string | null; title_romanji: string | null } {
  const [, romanji, japanese] = text?.match(/^(.*?)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)$/) ?? [];
  if (japanese === undefined) return { title_japanese: null, title_romanji: text };
  return { title_japanese: japanese || null, title_romanji: romanji || null };
}

function seconds(duration: string | null): number | null {
  const parts = duration?.match(/^(\d+):(\d{2}):(\d{2})$/);
  return parts ? Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : null;
}

/** An episode's own page. `title` is the stored anime's, which is only in the address and not on that page. */
export function episodeDetail(entry: EpisodeDetail, title: string | undefined) {
  return {
    mal_id: entry.episode,
    url: `${malPage('anime', entry.malId, title ?? '_')}/episode/${entry.episode}`,
    title: entry.title ?? '',
    ...otherTitles(entry.titleAlternative),
    duration: seconds(entry.duration),
    aired: printedDay(entry.aired?.replace(/\s*\(JST\)$/, '') ?? null, '+09:00'),
    filler: entry.filler,
    recap: entry.recap,
    synopsis: entry.synopsis,
  };
}

export function newsItem(entry: NewsItem, readAt: string) {
  return {
    mal_id: entry.malId,
    url: entry.url,
    title: entry.title,
    date: moment(entry.date, readAt),
    author_username: entry.author,
    author_url: entry.author && profilePage(entry.author),
    forum_url: entry.forumUrl,
    images: jpgImage(entry.imageUrl),
    comments: entry.comments,
    excerpt: entry.excerpt ?? '',
  };
}

export function forumTopic(entry: ForumThread, readAt: string) {
  const url = `https://myanimelist.net/forum/?topicid=${entry.topicId}`;
  return {
    mal_id: entry.topicId,
    url,
    title: entry.title,
    date: moment(entry.startedDate, readAt),
    author_username: entry.startedBy,
    author_url: entry.startedBy && profilePage(entry.startedBy),
    comments: entry.replies,
    last_comment: {
      url: `${url}&goto=lastpost`,
      author_username: entry.lastPostBy,
      author_url: entry.lastPostBy && profilePage(entry.lastPostBy),
      date: entry.lastPostDate,
    },
  };
}

function video(embedUrl: string | null) {
  const youtubeId = embedUrl?.match(/\/embed\/([\w-]+)/)?.[1] ?? null;
  return trailer({ youtubeId, url: youtubeId && `https://www.youtube.com/watch?v=${youtubeId}`, embedUrl });
}

export function episodeVideo(entry: EpisodeVideoEntry) {
  return {
    mal_id: entry.episode,
    url: entry.url,
    title: entry.title ?? '',
    episode: `Episode ${entry.episode}`,
    images: jpgImage(entry.imageUrl),
  };
}

export function videos(entry: TitleVideos) {
  return {
    promo: entry.promos.map((promo) => ({ title: promo.title, trailer: video(promo.videoUrl) })),
    episodes: entry.episodes.map(episodeVideo),
    music_videos: entry.musicVideos.map((clip: MusicVideoEntry) => ({
      title: clip.title,
      video: video(clip.videoUrl),
      meta: { title: clip.songTitle && `"${clip.songTitle}"`, author: clip.songArtist },
    })),
  };
}

export function statistics(media: Media, { status, scores }: EntryStatistics) {
  const counts =
    media === 'anime'
      ? { watching: status.inProgress, plan_to_watch: status.planned }
      : { reading: status.inProgress, plan_to_read: status.planned };
  return {
    ...counts,
    completed: status.completed,
    on_hold: status.onHold,
    dropped: status.dropped,
    total: status.total,
    scores: [...scores].sort((a, b) => a.score - b.score),
  };
}

export function titleRecommendation(media: Media, from: number, entry: TitleRecommendation) {
  const pair = [from, entry.malId].sort((a, b) => a - b).join('-');
  return {
    entry: titleMeta(media, entry.malId, entry.title, entry.imageUrl),
    url: `https://myanimelist.net/recommendations/${media}/${pair}`,
    votes: entry.votes,
  };
}

function updateBase(entry: TitleUserUpdate, readAt: string) {
  return {
    user: userMeta(entry.username, entry.imageUrl),
    score: entry.score,
    status: entry.status,
    date: moment(entry.date, readAt),
  };
}

export function animeUserUpdate(entry: TitleUserUpdate, readAt: string) {
  return { ...updateBase(entry, readAt), episodes_seen: entry.progress, episodes_total: entry.total };
}

export function mangaUserUpdate(entry: MangaUserUpdate, readAt: string) {
  return {
    ...updateBase(entry, readAt),
    volumes_read: entry.volumesRead,
    volumes_total: entry.volumesTotal,
    chapters_read: entry.chaptersRead,
    chapters_total: entry.chaptersTotal,
  };
}

/** The page shows neither who needs a paid account nor where an episode is blocked, and Jikan's clients read both. */
export function watchEpisodes(entry: WatchEpisodeEntry) {
  const anime = titleMeta('anime', entry.animeId, entry.animeTitle, entry.imageUrl);
  return {
    entry: anime,
    episodes: entry.episodes.map((title) => {
      const number = Number(title.match(/\d+/)?.[0] ?? 0);
      return {
        mal_id: number,
        url: `${anime.url}/episode/${number}`,
        title,
        premium: entry.paidEpisodes?.includes(title) ?? false,
      };
    }),
    region_locked: entry.regionLocked ?? false,
  };
}

export function watchPromo(entry: WatchPromoEntry) {
  return {
    title: entry.title,
    entry: titleMeta('anime', entry.animeId, entry.animeTitle, entry.imageUrl),
    trailer: video(entry.videoUrl),
  };
}
