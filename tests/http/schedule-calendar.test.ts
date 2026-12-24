import { describe, expect, it } from 'vitest';
import type { ScheduleEntry } from '../../src/domain/schedule';
import { firstSlotFrom, slotInUtc } from '../../src/domain/schedule';
import { scheduleCalendar } from '../../src/http/schedule-calendar';

const jst = (day: string | null, time: string | null, timezone: string | null = 'JST') => ({
  day,
  time,
  timezone,
  string: `${day} at ${time} (${timezone})`,
});

describe('a broadcast in UTC', () => {
  it.each([
    ['Sundays', '23:15', 'Sundays', '14:15'],
    ['Sundays', '09:00', 'Sundays', '00:00'],
    // Before 09:00 in Japan it is still the day before in UTC, and Sunday goes back to Saturday.
    ['Sundays', '08:59', 'Saturdays', '23:59'],
    ['Mondays', '00:30', 'Sundays', '15:30'],
    ['Saturdays', '1:05', 'Fridays', '16:05'],
  ])('%s at %s JST is %s at %s', (day, time, utcDay, utcTime) => {
    expect(slotInUtc(jst(day, time))).toEqual({ day: utcDay, time: utcTime });
  });

  it('is null when MyAnimeList does not give a day, a time and JST', () => {
    for (const broadcast of [jst(null, null, null), jst('Sundays', null), jst('Sundays', '10:00', 'EST')])
      expect(slotInUtc(broadcast)).toBeNull();
    for (const time of ['24:00', '10:75']) expect(slotInUtc(jst('Sundays', time))).toBeNull();
  });

  it('starts at the first slot that is not before a moment', () => {
    const slot = { day: 'Thursdays', time: '14:00' };
    const first = (from: string) => firstSlotFrom(slot, new Date(from)).toISOString();
    // 2026-12-24 is a Thursday.
    expect(first('2026-12-24T14:00:00.000Z')).toBe('2026-12-24T14:00:00.000Z');
    expect(first('2026-12-24T14:00:00.001Z')).toBe('2026-12-31T14:00:00.000Z');
    expect(first('2026-12-25T00:00:00.000Z')).toBe('2026-12-31T14:00:00.000Z');
  });
});

const entry = (over: Partial<ScheduleEntry>): ScheduleEntry => ({
  malId: 21,
  title: 'One Piece',
  imageUrl: null,
  score: 8.7,
  type: 'TV',
  episodes: null,
  startDate: '1999-10-20',
  members: 1,
  broadcast: {
    ...jst('Sundays', '23:15'),
    utc: { day: 'Sundays', time: '14:15' },
    fetchedAt: '2026-12-23T00:00:00.000Z',
  },
  ...over,
});
const READ_AT = '2026-12-24T19:01:21.915Z';
const lines = (text: string) => text.replace(/\r\n /g, '').split('\r\n');

describe('the schedule as a calendar', () => {
  it('has one weekly event per title, from the first slot after the schedule was read', () => {
    const text = scheduleCalendar([entry({})], READ_AT);

    expect(lines(text)).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//jikan-edge//schedule//EN',
      'X-WR-CALNAME:Anime schedule (MyAnimeList)',
      'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
      'X-PUBLISHED-TTL:PT6H',
      'BEGIN:VEVENT',
      'UID:anime-21@jikan-edge',
      'DTSTAMP:20261224T190121Z',
      'DTSTART:20261227T141500Z',
      'RRULE:FREQ=WEEKLY',
      'SUMMARY:One Piece',
      'DESCRIPTION:Sundays at 23:15 (JST)\\, the weekly broadcast on MyAnimeList. It does not say which episode it is\\, or which week has none.',
      'URL:https://myanimelist.net/anime/21',
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('starts a title that has not premiered at its premiere', () => {
    const text = scheduleCalendar([entry({ startDate: '2027-01-10' })], READ_AT);
    expect(text).toContain('DTSTART:20270110T141500Z');
  });

  it('has no event for a title with no hour, or with no day for a premiere still to come', () => {
    const titles = [
      entry({ broadcast: null }),
      entry({ broadcast: { ...jst(null, null, null), utc: null, fetchedAt: READ_AT } }),
      entry({ startDate: '2027-01' }),
      entry({ startDate: '2026-12' }),
      entry({ startDate: null }),
    ];
    expect(scheduleCalendar(titles, READ_AT)).not.toContain('VEVENT');
    expect(scheduleCalendar([entry({ startDate: '2026-11' })], READ_AT)).toContain('VEVENT');
  });

  it('escapes the marks of the format and folds a line at 75 bytes', () => {
    const title = `A; B, C\\D\r${'転生したらスライムだった件🍥'.repeat(4)}`;
    const text = scheduleCalendar([entry({ title })], READ_AT);

    expect(lines(text)).toContain(`SUMMARY:A\\; B\\, C\\\\D\\n${'転生したらスライムだった件🍥'.repeat(4)}`);
    for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});
