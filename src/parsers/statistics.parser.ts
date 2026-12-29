import { z } from 'zod';
import type { EntryStatistics } from '../domain/statistics';
import { labelValue, numeric, ParserError } from './html';

const statusSchema = z.object({
  inProgress: z.number().nullable(),
  completed: z.number().nullable(),
  onHold: z.number().nullable(),
  dropped: z.number().nullable(),
  planned: z.number().nullable(),
  total: z.number().nullable(),
});
const scoreSchema = z.object({
  score: z.number().int().min(1).max(10),
  votes: z.number().int().min(0),
  percentage: z.number(),
});
export const statisticsSchema = z.object({
  status: statusSchema,
  scores: z.array(scoreSchema),
  fetchedAt: z.string().datetime(),
});

function extractScores(html: string): { score: number; votes: number; percentage: number }[] {
  const scores: { score: number; votes: number; percentage: number }[] = [];
  for (const match of html.matchAll(
    /class="score-label score-(\d+)">\d+<\/td>\s*<td><div class="spaceit_pad"><div class="updatesBar" style="float: left; height: 15px; width: ([\d.]+)%;"><\/div><span>&nbsp;[\d.]+%\s*<small>\((\d+)\s*votes\)<\/small>/gi,
  )) {
    scores.push({ score: Number(match[1]), percentage: Number(match[2]), votes: Number(match[3]) });
  }
  return scores.sort((a, b) => b.score - a.score);
}

export function parseStatistics(html: string, fetchedAt = new Date().toISOString()): EntryStatistics {
  // From its own heading on, however long the sidebar before it is: it starts at character 144,307 for Tenki no
  // Ko (2026-12-29), which was past the window of 120,000 and answered every number as `null`.
  const start = html.indexOf('Summary Stats');
  const summary = start === -1 ? html : html.slice(start);
  const statistics: EntryStatistics = {
    status: {
      inProgress: numeric(labelValue(summary, 'Watching', 'Reading')),
      completed: numeric(labelValue(summary, 'Completed')),
      onHold: numeric(labelValue(summary, 'On-Hold')),
      dropped: numeric(labelValue(summary, 'Dropped')),
      planned: numeric(labelValue(summary, 'Plan to Watch', 'Plan to Read')),
      total: numeric(labelValue(summary, 'Total')),
    },
    scores: extractScores(summary),
    fetchedAt,
  };
  const validated = statisticsSchema.safeParse(statistics);
  if (!validated.success) throw new ParserError('invalid_statistics');
  return validated.data;
}
