import { z } from 'zod';
import type { SeasonArchiveEntry } from '../domain/season-archive';
import { ParserError } from './html';

export type { SeasonArchiveEntry };

// v3: the season MAL shows as current was missing.
export const SEASON_ARCHIVE_PARSER_VERSION = 'season-archive-html-v3';

const SEASON_ORDER = ['winter', 'spring', 'summer', 'fall'];
export const entrySchema = z.object({
  year: z.number().int().min(1900).max(2100),
  seasons: z.array(z.string()).min(1),
});

const SEASON_LINK =
  /href="https:\/\/myanimelist\.net\/anime\/season\/(?<year>\d{4})\/(?<season>winter|spring|summer|fall)"/gi;
// The current season's link is `/anime/season`, so only its text says which one it is. The breadcrumb
// has the same href, around "Seasonal Anime".
const CURRENT_SEASON_LINK =
  /href="https:\/\/myanimelist\.net\/anime\/season"[^>]*>\s*(?<season>winter|spring|summer|fall)\s+(?<year>\d{4})\s*<\/a>/gi;

export function parseSeasonArchive(html: string): SeasonArchiveEntry[] {
  const byYear = new Map<number, Set<string>>();
  for (const match of [...html.matchAll(SEASON_LINK), ...html.matchAll(CURRENT_SEASON_LINK)]) {
    const { year: yearText, season } = match.groups as { year: string; season: string };
    const year = Number(yearText);
    let seasons = byYear.get(year);
    if (!seasons) {
      seasons = new Set();
      byYear.set(year, seasons);
    }
    seasons.add(season.toLowerCase());
  }
  const list = [...byYear.entries()]
    .map(([year, seasons]) => ({ year, seasons: SEASON_ORDER.filter((season) => seasons.has(season)) }))
    .sort((a, b) => b.year - a.year);
  const validated = z.array(entrySchema).safeParse(list);
  if (!validated.success || validated.data.length < 30) throw new ParserError('invalid_season_archive');
  return validated.data;
}
