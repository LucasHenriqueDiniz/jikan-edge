import { z } from 'zod';
import type { RecommendationEntry } from '../domain/recommendation';
import { decodeHtml, imageFrom, ParserError } from './html';
import { moment } from './printed-date';

export const entrySchema = z.object({
  malId: z.number().int().positive(),
  title: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  recommendedMalId: z.number().int().positive(),
  recommendedTitle: z.string().min(1),
  recommendedImageUrl: z.string().url().nullable(),
  content: z.string().nullable(),
  username: z.string().nullable(),
  date: z.string().nullable(),
});

// This page embeds MAL's small copy, the original's name plus a `t`: `148976t.jpg` for `148976.jpg`.
// Not in `originalImage`, which every route goes through and where the `t` could mean something else.
function withoutThumbnailSuffix(url: string | null): string | null {
  return url?.replace(/(\/\d+)t(\.(?:jpg|webp))$/i, '$1$2') ?? null;
}

function parseSide(side: string): { malId: number; title: string; imageUrl: string | null } {
  return {
    malId: Number(side.match(/^id="#raArea\d_(\d+)"/i)?.[1]),
    title: decodeHtml(side.match(/<strong>([^<]+)<\/strong>/i)?.[1] ?? ''),
    imageUrl: withoutThumbnailSuffix(imageFrom(side)),
  };
}

function parseCard(chunk: string, readAt: string): RecommendationEntry | null {
  // Each side runs from its own anchor to what follows it: the other anchor, then the comment. A fixed
  // length dropped every card with a long title, since MAL prints the name four times before the
  // `<strong>`, and with no end at all the last card would read on into the rest of the page.
  const firstAt = chunk.search(/id="#raArea1_\d+"/i);
  const secondAt = chunk.search(/id="#raArea2_\d+"/i);
  if (firstAt === -1 || secondAt === -1) return null;
  const first = parseSide(chunk.slice(firstAt, secondAt));
  const commentAt = chunk.indexOf('recommendations-user-recs-text', secondAt);
  const second = parseSide(chunk.slice(secondAt, commentAt === -1 ? undefined : commentAt));
  const content = decodeHtml(chunk.match(/recommendations-user-recs-text[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? '') || null;
  // `Anime rec by <a href="/profile/X">X</a> - 46 minutes ago`, and a day alone after a week.
  const [, username, printed] = chunk.match(/rec by <a href="\/profile\/[^"]*">([^<]+)<\/a>(?:\s*-\s*([^<]+))?/i) ?? [];
  const candidate = {
    malId: first.malId,
    title: first.title,
    imageUrl: first.imageUrl,
    recommendedMalId: second.malId,
    recommendedTitle: second.title,
    recommendedImageUrl: second.imageUrl,
    content,
    username: username ? decodeHtml(username) : null,
    date: moment(printed ? decodeHtml(printed) : null, readAt),
  };
  const parsed = entrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function parseRecommendations(
  html: string,
  allowEmpty = false,
  readAt = new Date().toISOString(),
): RecommendationEntry[] {
  const entries = html
    .split('class="spaceit borderClass"')
    .slice(1)
    .map((chunk) => parseCard(chunk, readAt))
    .filter((entry): entry is RecommendationEntry => entry !== null);
  if (entries.length === 0 && !allowEmpty) throw new ParserError('empty_recommendations_page');
  return entries;
}
