import { z } from 'zod';
import type { RecommendationEntry } from '../domain/recommendation';
import { decodeHtml, imageFrom, ParserError } from './html';

export const entrySchema = z.object({
  malId: z.number().int().positive(),
  title: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  recommendedMalId: z.number().int().positive(),
  recommendedTitle: z.string().min(1),
  recommendedImageUrl: z.string().url().nullable(),
  content: z.string().nullable(),
  username: z.string().nullable(),
});

function parseSide(side: string): { malId: number; title: string; imageUrl: string | null } {
  return {
    malId: Number(side.match(/^id="#raArea\d_(\d+)"/i)?.[1]),
    title: decodeHtml(side.match(/<strong>([^<]+)<\/strong>/i)?.[1] ?? ''),
    imageUrl: imageFrom(side),
  };
}

function parseCard(chunk: string): RecommendationEntry | null {
  // Each side runs from its own anchor to the next one, or to the end of the card. A fixed length
  // dropped every card with a long title: MAL prints the name four times before the `<strong>`.
  const firstAt = chunk.search(/id="#raArea1_\d+"/i);
  const secondAt = chunk.search(/id="#raArea2_\d+"/i);
  if (firstAt === -1 || secondAt === -1) return null;
  const first = parseSide(chunk.slice(firstAt, secondAt));
  const second = parseSide(chunk.slice(secondAt));
  const content = decodeHtml(chunk.match(/recommendations-user-recs-text[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? '') || null;
  const username = chunk.match(/rec by <a href="\/profile\/[^"]*">([^<]+)<\/a>/i)?.[1] ?? null;
  const candidate = {
    malId: first.malId,
    title: first.title,
    imageUrl: first.imageUrl,
    recommendedMalId: second.malId,
    recommendedTitle: second.title,
    recommendedImageUrl: second.imageUrl,
    content,
    username: username ? decodeHtml(username) : null,
  };
  const parsed = entrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function parseRecommendations(html: string, allowEmpty = false): RecommendationEntry[] {
  const entries = html
    .split('class="spaceit borderClass"')
    .slice(1)
    .map(parseCard)
    .filter((entry): entry is RecommendationEntry => entry !== null);
  if (entries.length === 0 && !allowEmpty) throw new ParserError('empty_recommendations_page');
  return entries;
}
