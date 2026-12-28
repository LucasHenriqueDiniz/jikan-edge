import { z } from 'zod';
import type { DateRange } from '../domain/anime';
import type { MangaListEntry } from '../domain/manga';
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
  volumes: z.number().nullable(),
  startDate: z.string().nullable(),
  published: dateRangeSchema,
  members: z.number().nullable(),
  favorites: z.number().nullable(),
});

const ROW_PATTERN = /<tr class="ranking-list">([\s\S]*?)<\/tr>/gi;

// The title is the heading's link. The cover's `alt` is only the fallback, because MAL escapes it twice:
// read from there, "Heaven's Feel" came out as `Heaven&#039;s Feel` (2026-12-24).
function rowImage(row: string): { title: string | null; imageUrl: string | null } {
  const tag = row.match(/<img[^>]*alt="Manga: ([^"]+)"[^>]*>/i);
  const heading = row.match(/<h3 class="[^"]*\bmanga_h3\b[^"]*">\s*<a[^>]*>([^<]+)<\/a>/i)?.[1];
  const title = heading ?? tag?.[1];
  return { title: title ? decodeHtml(title) : null, imageUrl: tag ? imageFrom(tag[0]) : null };
}

function rowInformation(row: string): {
  type: string | null;
  volumes: number | null;
  startDate: string | null;
  published: DateRange;
  members: number | null;
  favorites: number | null;
} {
  const match = row.match(/<div class="information[^"]*">([\s\S]*?)<\/div>/i);
  if (!match)
    return {
      type: null,
      volumes: null,
      startDate: null,
      published: parseMonthRange(null),
      members: null,
      favorites: null,
    };
  const segments = match[1].split(/<br\s*\/?>/i).map((segment) => decodeHtml(segment));
  const [typeVolumes, startDate, audience] = segments;
  const volumesMatch = typeVolumes?.match(/\((\d+)/);
  return {
    type: typeVolumes?.match(/^([^(]+?)\s*(?:\(|$)/)?.[1] ?? null,
    volumes: volumesMatch ? Number(volumesMatch[1]) : null,
    // The whole line, and not a date: apps read it since before `published` existed, so it stays as it is.
    startDate: startDate || null,
    published: parseMonthRange(startDate || null),
    ...rankingAudience(audience),
  };
}

export function parseTopManga(html: string): MangaListEntry[] {
  const entries: MangaListEntry[] = [];
  for (const match of html.matchAll(ROW_PATTERN)) {
    const row = match[1];
    const malId = Number(row.match(/href="https:\/\/myanimelist\.net\/manga\/(\d+)\//i)?.[1]);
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
  if (entries.length === 0) throw new ParserError('empty_top_manga_page');
  return entries;
}
