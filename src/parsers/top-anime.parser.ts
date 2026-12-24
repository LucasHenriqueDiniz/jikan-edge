import { z } from 'zod';
import type { AnimeListEntry } from '../domain/anime';
import { decodeHtml, imageFrom, numeric, ParserError } from './html';

export const entrySchema = z.object({
  malId: z.number().int().positive(),
  title: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  score: z.number().nullable(),
  type: z.string().nullable(),
  episodes: z.number().nullable(),
  startDate: z.string().nullable(),
  members: z.number().nullable(),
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
  members: number | null;
} {
  const match = row.match(/<div class="information[^"]*">([\s\S]*?)<\/div>/i);
  if (!match) return { type: null, episodes: null, startDate: null, members: null };
  const segments = match[1].split(/<br\s*\/?>/i).map((segment) => decodeHtml(segment));
  const [typeEpisodes, startDate, membersText] = segments;
  const episodesMatch = typeEpisodes?.match(/\((\d+)/);
  return {
    type: typeEpisodes?.match(/^([^(]+?)\s*(?:\(|$)/)?.[1] ?? null,
    episodes: episodesMatch ? Number(episodesMatch[1]) : null,
    startDate: startDate || null,
    members: numeric(membersText?.match(/([\d,]+)/)?.[1] ?? null),
  };
}

export function parseTopAnime(html: string): AnimeListEntry[] {
  const entries: AnimeListEntry[] = [];
  for (const match of html.matchAll(ROW_PATTERN)) {
    const row = match[1];
    const malId = Number(row.match(/href="https:\/\/myanimelist\.net\/anime\/(\d+)\//i)?.[1]);
    if (!malId) continue;
    const { title, imageUrl } = rowImage(row);
    const score = numeric(row.match(/class="text on score-label[^"]*">([\d.]+)<\/span>/i)?.[1] ?? null);
    const candidate = { malId, title: title ?? '', imageUrl, score, ...rowInformation(row) };
    const parsed = entrySchema.safeParse(candidate);
    if (parsed.success) entries.push(parsed.data);
  }
  if (entries.length === 0) throw new ParserError('empty_top_anime_page');
  return entries;
}
