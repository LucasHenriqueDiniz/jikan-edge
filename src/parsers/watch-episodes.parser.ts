import { z } from 'zod';
import type { WatchEpisodeEntry } from '../domain/watch';
import { decodeHtml, imageFrom, ParserError } from './html';

export const entrySchema = z.object({
  animeId: z.number().int().positive(),
  animeTitle: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  episodes: z.array(z.string()),
  paidEpisodes: z.array(z.string()).nullable(),
  regionLocked: z.boolean().nullable(),
});

function parseCard(chunk: string, regionLocked: boolean): WatchEpisodeEntry | null {
  const animeId = Number(chunk.match(/data-anime-id="(\d+)"/i)?.[1]);
  if (!animeId) return null;
  const imageUrl = imageFrom(chunk);
  const links = [...chunk.matchAll(/<a href="[^"]*\/episode\/\d+"[^>]*>([\s\S]*?)<\/a>/gi)].map((match) => match[1]);
  const titleMatch = chunk.match(/<a href="https:\/\/myanimelist\.net\/anime\/\d+\/[^"]*" class="mr4">([^<]+)<\/a>/i);
  const candidate = {
    animeId,
    animeTitle: titleMatch ? decodeHtml(titleMatch[1]) : '',
    imageUrl,
    episodes: links.map(decodeHtml),
    paidEpisodes: links.filter((link) => link.includes('icon-pay')).map(decodeHtml),
    regionLocked,
  };
  const parsed = entrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function parseWatchEpisodes(html: string): WatchEpisodeEntry[] {
  const chunks = html.split('class="video-list episode');
  const entries = chunks
    .slice(1)
    // The mark is on the block around the card: `<div class="video-list-outer-vertical is_blocked"><div `.
    .map((chunk, before) => parseCard(chunk, /\bis_blocked\b[^<>]*>\s*<div $/.test(chunks[before].slice(-200))))
    .filter((entry): entry is WatchEpisodeEntry => entry !== null);
  if (entries.length === 0) throw new ParserError('empty_watch_episodes_page');
  return entries;
}
