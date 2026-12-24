import { firstSlotFrom, type ScheduleEntry } from '../domain/schedule';

export const CALENDAR_TYPE = 'text/calendar; charset=utf-8';

const JST_OFFSET_MS = 9 * 3_600_000;
const encoder = new TextEncoder();

const escapeText = (text: string): string =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/[,;]/g, (mark) => `\\${mark}`)
    .replace(/[\r\n]+/g, '\\n');

/** A line of more than 75 bytes goes on in the next one, after a space (RFC 5545, 3.1). */
function fold(line: string): string {
  let folded = '';
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      folded += '\r\n ';
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
}

const stamp = (date: Date): string => `${date.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;

/**
 * From when a title's weekly slot counts: the moment the schedule was read, or its premiere when that is
 * later. Null when MyAnimeList has no day for a premiere that is still to come: the slot has no first week.
 */
function countsFrom(entry: ScheduleEntry, readAt: Date): Date | null {
  const { startDate } = entry;
  if (startDate === null) return null;
  const today = new Date(readAt.getTime() + JST_OFFSET_MS).toISOString();
  if (startDate < today.slice(0, startDate.length)) return readAt;
  if (startDate.length < 10) return null;
  const premiere = new Date(`${startDate}T00:00:00+09:00`);
  return premiere > readAt ? premiere : readAt;
}

/**
 * The schedule as an iCalendar file: one event per title, repeated weekly at the hour MyAnimeList
 * publishes. A title with no hour has no event. The events carry no episode number and no end, because
 * MyAnimeList's schedule has neither: a title leaves the file when it leaves the schedule, so a calendar
 * has to subscribe to the address and not import the file once.
 */
export function scheduleCalendar(entries: ScheduleEntry[], fetchedAt: string): string {
  const readAt = new Date(fetchedAt);
  const events = entries.flatMap((entry) => {
    const slot = entry.broadcast?.utc;
    const from = countsFrom(entry, readAt);
    if (!slot || !from) return [];
    return [
      'BEGIN:VEVENT',
      `UID:anime-${entry.malId}@jikan-edge`,
      `DTSTAMP:${stamp(readAt)}`,
      `DTSTART:${stamp(firstSlotFrom(slot, from))}`,
      'RRULE:FREQ=WEEKLY',
      `SUMMARY:${escapeText(entry.title)}`,
      `DESCRIPTION:${escapeText(
        `${entry.broadcast?.string}, the weekly broadcast on MyAnimeList. It does not say which episode it is, or which week has none.`,
      )}`,
      `URL:https://myanimelist.net/anime/${entry.malId}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ];
  });
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//jikan-edge//schedule//EN',
    'X-WR-CALNAME:Anime schedule (MyAnimeList)',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    ...events,
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
