import { z } from 'zod';
import type { DateRange, TopAnimeEntry } from '../domain/anime';
import {
  dateRangeSchema,
  decodeHtml,
  imageFrom,
  numeric,
  ParserError,
  parseMonthRange,
  rankingAudience,
  rankingPosition,
} from './html';

export const entrySchema = z.object({
  malId: z.number().int().positive(),
  rank: z.number().int().positive().nullable(),
  title: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  score: z.number().nullable(),
  type: z.string().nullable(),
  episodes: z.number().nullable(),
  startDate: z.string().nullable(),
  aired: dateRangeSchema,
  members: z.number().nullable(),
  favorites: z.number().nullable(),
});

const ROW_PATTERN = /<tr class="ranking-list">([\s\S]*?)<\/tr>/gi;

// The title is the heading's link. The cover's `alt` is only the fallback, because MAL escapes it twice:
// read from there, "Heaven's Feel" came out as `Heaven&#039;s Feel` (2026-12-24).
function rowImage(row: string): { title: string | null; imageUrl: string | null } {
  const tag = row.match(/<img[^>]*alt="Anime: ([^"]+)"[^>]*>/i);
  const heading = row.match(/<h3 class="[^"]*\banime_ranking_h3\b[^"]*">\s*<a[^>]*>([^<]+)<\/a>/i)?.[1];
  const title = heading ?? tag?.[1];
  return { title: title ? decodeHtml(title) : null, imageUrl: tag ? imageFrom(tag[0]) : null };
}

function rowInformation(row: string): {
  type: string | null;
  episodes: number | null;
  startDate: string | null;
  aired: DateRange;
  members: number | null;
  favorites: number | null;
} {
  const match = row.match(/<div class="information[^"]*">([\s\S]*?)<\/div>/i);
  if (!match)
    return {
      type: null,
      episodes: null,
      startDate: null,
      aired: parseMonthRange(null),
      members: null,
      favorites: null,
    };
  const segments = match[1].split(/<br\s*\/?>/i).map((segment) => decodeHtml(segment));
  const [typeEpisodes, startDate, audience] = segments;
  const episodesMatch = typeEpisodes?.match(/\((\d+)/);
  return {
    type: typeEpisodes?.match(/^([^(]+?)\s*(?:\(|$)/)?.[1] ?? null,
    episodes: episodesMatch ? Number(episodesMatch[1]) : null,
    // The whole line, and not a date: apps read it since before `aired` existed, so it stays as it is.
    startDate: startDate || null,
    aired: parseMonthRange(startDate || null),
    ...rankingAudience(audience),
  };
}

export function parseTopAnime(html: string): TopAnimeEntry[] {
  const entries: TopAnimeEntry[] = [];
  for (const match of html.matchAll(ROW_PATTERN)) {
    const row = match[1];
    const malId = Number(row.match(/href="https:\/\/myanimelist\.net\/anime\/(\d+)\//i)?.[1]);
    if (!malId) continue;
    const { title, imageUrl } = rowImage(row);
    const score = numeric(row.match(/class="text on score-label[^"]*">([\d.]+)<\/span>/i)?.[1] ?? null);
    const candidate = {
      malId,
      rank: rankingPosition(row),
      title: title ?? '',
      imageUrl,
      score,
      ...rowInformation(row),
    };
    const parsed = entrySchema.safeParse(candidate);
    if (parsed.success) entries.push(parsed.data);
  }
  if (entries.length === 0) throw new ParserError('empty_top_anime_page');
  return entries;
}
