import { printedDay } from './common';

// MyAnimeList prints a time in Pacific time and Jikan answers it in UTC.
const PACIFIC = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  dateStyle: 'short',
  timeStyle: 'medium',
  hourCycle: 'h23',
});

const SECONDS: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86_400 };
const DAY_MS = 86_400_000;

/** What the clocks in Pacific time say, as if it were UTC. */
function pacificClock(at: number): number {
  const [year, month, day, hour, minute, second] = PACIFIC.format(at).split(/\D+/).map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** The moment the clocks in Pacific time say this. The second pass is for the hours around a change of clocks. */
function fromPacific(clock: number): number {
  const near = clock + (clock - pacificClock(clock));
  return near + (clock - pacificClock(near));
}

const written = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, '+00:00');

/**
 * A time as MyAnimeList prints it: `24 seconds ago`, `Today, 3:04 AM`, `Dec 2, 1:00 PM`,
 * `Nov 5, 2018 2:27 PM` or a day alone. `readAt` is when the page was read, which the first ones count from.
 */
export function moment(text: string | null, readAt: string): string | null {
  if (!text) return null;
  const now = Date.parse(readAt);
  const ago = text.match(/^(\d+) (second|minute|hour|day)s? ago$/i);
  if (ago) return written(now - Number(ago[1]) * SECONDS[ago[2].toLowerCase()] * 1000);
  const parts = text.match(/^(Today|Yesterday|[A-Z][a-z]{2} \d{1,2})(?:, (\d{4}))?,? (\d{1,2}):(\d{2}) ([AP])M$/);
  if (!parts) return printedDay(text);
  const [, day, year, hour, minute, half] = parts;
  const today = pacificClock(now) - (pacificClock(now) % DAY_MS);
  const thisYear = new Date(today).getUTCFullYear();
  const midnight = (inYear: number | string) => Date.parse(`${day}, ${inYear} 00:00:00 UTC`);
  let start = today;
  if (day === 'Yesterday') start -= DAY_MS;
  else if (day !== 'Today') start = midnight(year ?? thisYear);
  // With no year it is the last time that day came.
  if (!year && start > today) start = midnight(thisYear - 1);
  const minutes = ((Number(hour) % 12) + (half === 'P' ? 12 : 0)) * 60 + Number(minute);
  return written(fromPacific(start + minutes * 60_000));
}
