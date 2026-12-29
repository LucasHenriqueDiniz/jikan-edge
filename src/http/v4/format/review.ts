import type { RecommendationEntry } from '../../../domain/recommendation';
import type { ReviewEntry } from '../../../domain/review';
import type { TitleReview } from '../../../domain/title-review';
import { moment } from '../../../parsers/printed-date';
import { type Media, profilePage, titleMeta, userMeta } from './common';

type Review = Omit<TitleReview, 'imageUrl' | 'username'>;

function review(media: Media, entry: Review, readAt: string) {
  const { reactions } = entry;
  return {
    mal_id: entry.reviewId,
    url: entry.url,
    type: media,
    // A card with no reaction prints none.
    reactions: {
      overall: reactions?.overall ?? 0,
      nice: reactions?.nice ?? 0,
      love_it: reactions?.loveIt ?? 0,
      funny: reactions?.funny ?? 0,
      confusing: reactions?.confusing ?? 0,
      informative: reactions?.informative ?? 0,
      well_written: reactions?.wellWritten ?? 0,
      creative: reactions?.creative ?? 0,
    },
    date: moment(entry.date, readAt),
    review: entry.reviewText ?? '',
    score: entry.score,
    tags: entry.tag ? [entry.tag] : [],
    is_spoiler: entry.isSpoiler,
    is_preliminary: entry.isPreliminary,
    ...(media === 'anime' ? { episodes_watched: entry.episodesWatched } : { chapters_read: entry.chaptersRead }),
  };
}

/** A review on the page of its title. */
export function titleReview(media: Media, entry: TitleReview, readAt: string) {
  return { ...review(media, entry, readAt), user: userMeta(entry.username ?? '', entry.imageUrl) };
}

/** A review out of a list of many titles, which prints the title's image and not the user's. */
export function listedReview(media: Media, entry: ReviewEntry, readAt: string, username = entry.username) {
  return {
    ...review(media, entry, readAt),
    entry: titleMeta(media, entry.malId, entry.title, entry.imageUrl),
    user: userMeta(username ?? '', null),
  };
}

export function recommendation(media: Media, entry: RecommendationEntry, username = entry.username) {
  return {
    mal_id: `${entry.malId}-${entry.recommendedMalId}`,
    entry: [
      titleMeta(media, entry.malId, entry.title, entry.imageUrl),
      titleMeta(media, entry.recommendedMalId, entry.recommendedTitle, entry.recommendedImageUrl),
    ],
    content: entry.content ?? '',
    date: entry.date,
    user: { url: profilePage(username ?? ''), username: username ?? '' },
  };
}
