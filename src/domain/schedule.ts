import type { AnimeListEntry, Broadcast } from './anime';

/**
 * The buckets the broadcast schedule is grouped into. `other` and `unknown` are MyAnimeList's own
 * two extra headings, not a fallback invented here.
 *
 * The const moved with the type rather than the union being spelled out in the domain. Spelling it
 * out would have broken the link that keeps the two honest — the parser iterates `SCHEDULE_DAYS` to
 * build the object, and `query-contract.ts` validates `?filter=` against it, so a day added to one
 * and not the other would compile.
 */
export const SCHEDULE_DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'other',
  'unknown',
] as const;

export type ScheduleDay = (typeof SCHEDULE_DAYS)[number];

/** A day of the week, named as MyAnimeList names a broadcast (`Sundays`), and a time of 24 hours. */
export interface WeeklySlot {
  day: string;
  time: string;
}

/**
 * The broadcast MyAnimeList publishes on the title's own page, and the same moment in UTC. It is a weekly
 * slot and nothing more: MyAnimeList says neither which episode is next nor which week has none.
 */
export interface ScheduledBroadcast extends Broadcast {
  /**
   * Null when MyAnimeList gives no day and time, or a time zone other than JST, and when its schedule has
   * the title on another day: that page is the newer of the two, and the hour may have changed with the day.
   */
  utc: WeeklySlot | null;
  /** When that page was read. It is not the page of the schedule. */
  fetchedAt: string;
}

/** `broadcast` is null when the title's page was never read here. */
export interface ScheduleEntry extends AnimeListEntry {
  broadcast: ScheduledBroadcast | null;
}

/** Contract note: `GET /v1/schedules` without a filter returns this object, not a flattened list. */
export type ScheduleByDay = Record<ScheduleDay, ScheduleEntry[]>;

const WEEK = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const DAY_MINUTES = 24 * 60;
const JST_OFFSET_MINUTES = 9 * 60;

/** Japan has had no daylight saving time since 1951, so a slot in JST is one slot in UTC all year. */
export function slotInUtc({ day, time, timezone }: Broadcast): WeeklySlot | null {
  const weekday = WEEK.findIndex((name) => name.toLowerCase() === day?.toLowerCase());
  const [, hours, minutes] = time?.match(/^(\d{1,2}):([0-5]\d)$/) ?? [];
  if (weekday === -1 || hours === undefined || Number(hours) > 23 || timezone !== 'JST') return null;
  const inWeek = weekday * DAY_MINUTES + Number(hours) * 60 + Number(minutes) - JST_OFFSET_MINUTES;
  const utc = (inWeek + 7 * DAY_MINUTES) % (7 * DAY_MINUTES);
  const two = (value: number) => String(value).padStart(2, '0');
  return { day: WEEK[Math.floor(utc / DAY_MINUTES)], time: `${two(Math.floor(utc / 60) % 24)}:${two(utc % 60)}` };
}

/** Whether a broadcast is on the day of the schedule's group: `Sundays` and `sunday`. */
export const isOnDay = ({ day }: Broadcast, group: ScheduleDay): boolean => day?.toLowerCase() === `${group}s`;

/** The first moment of a weekly slot in UTC that is not before `from`. */
export function firstSlotFrom(slot: WeeklySlot, from: Date): Date {
  const [hours, minutes] = slot.time.split(':').map(Number);
  const first = new Date(from);
  first.setUTCHours(hours, minutes, 0, 0);
  first.setUTCDate(first.getUTCDate() + ((WEEK.indexOf(slot.day) - first.getUTCDay() + 7) % 7));
  if (first < from) first.setUTCDate(first.getUTCDate() + 7);
  return first;
}
