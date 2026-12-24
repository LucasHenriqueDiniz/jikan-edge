import type { AnimeListEntry } from '../domain/anime';
import { SCHEDULE_DAYS, type ScheduleDay } from '../domain/schedule';

export { SCHEDULE_DAYS, type ScheduleDay };

import { ParserError } from './html';
import { parseSeasonalEntries } from './season-now.parser';

// v4: the shared seasonal card parser started emitting `type`, which was null on every entry here
// too — the schedule reuses the same cards, one day heading at a time.
//
// v5: an unknown `score` is null instead of 0, and `startDate` is a date instead of MAL's sort key.
//
// v6: the stored week carries each title's `broadcast`, which comes from the title's own page.
export const SCHEDULE_PARSER_VERSION = 'schedule-html-v6';

export function parseScheduleByDay(html: string): Record<ScheduleDay, AnimeListEntry[]> {
  const result = Object.fromEntries(SCHEDULE_DAYS.map((day) => [day, []])) as unknown as Record<
    ScheduleDay,
    AnimeListEntry[]
  >;
  const sections = html.split('class="anime-header">');
  let total = 0;
  for (const section of sections.slice(1)) {
    const day = section
      .slice(0, 40)
      .match(/^([A-Za-z]+)</)?.[1]
      ?.toLowerCase() as ScheduleDay | undefined;
    if (!day || !SCHEDULE_DAYS.includes(day)) continue;
    const entries = parseSeasonalEntries(section);
    result[day] = entries;
    total += entries.length;
  }
  if (total === 0) throw new ParserError('empty_schedule_page');
  return result;
}
