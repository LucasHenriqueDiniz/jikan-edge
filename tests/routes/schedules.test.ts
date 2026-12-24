import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';

// The schedule through the real app: MyAnimeList's page gives the day, and the hour comes from what is
// stored of each title.
const card = (malId: number, title: string) =>
  `<div class="js-seasonal-anime js-anime-type-all js-anime-type-1"><h2 class="h2_anime_title"><a href="https://myanimelist.net/anime/${malId}/X" class="link-title">${title}</a></h2><span class="js-members">100</span><span class="js-score">8.00</span><span class="js-start_date">20261004</span><img data-src="https://cdn.myanimelist.net/x.jpg"></div>`;
const week = `<html><body class="seasonal-anime">
  <div class="anime-header">Sunday</div>${card(1, 'Stored')}${card(2, 'Never read')}
  <div class="anime-header">Monday</div>${card(3, 'After midnight')}${card(4, 'Moved to another day')}
  <div class="anime-header">Unknown</div>${card(5, 'With an old hour')}
  ${' '.repeat(600)}</body></html>`;
const slot = (day: string, time: string) =>
  JSON.stringify({ day, time, timezone: 'JST', string: `${day} at ${time} (JST)` });

let fetched: string[];
let asked: unknown[];
beforeEach(() => {
  fetched = [];
  asked = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    fetched.push(String(input));
    return new Response(week, { status: 200, headers: { 'content-type': 'text/html' } });
  });
});
afterEach(() => vi.restoreAllMocks());

/** An empty D1, but for the broadcasts of the titles that are stored. */
function database(): D1Database {
  const prepare = (sql: string) => {
    const statement = {
      bind: (...values: unknown[]) => {
        if (sql.includes('$.broadcast')) asked.push(...values);
        return statement;
      },
      first: async () => null,
      run: async () => ({ meta: { changes: 1 } }),
      all: async () => ({
        results: [
          { malId: 1, broadcast: slot('Sundays', '23:15'), fetchedAt: '2026-12-22T10:00:00.000Z' },
          { malId: 3, broadcast: slot('Mondays', '00:30'), fetchedAt: '2026-12-23T10:00:00.000Z' },
          { malId: 4, broadcast: slot('Tuesdays', '22:00'), fetchedAt: '2026-10-01T10:00:00.000Z' },
          { malId: 5, broadcast: slot('Fridays', '22:00'), fetchedAt: '2026-10-01T10:00:00.000Z' },
        ],
      }),
    };
    return statement;
  };
  return { prepare } as unknown as D1Database;
}
const get = (path: string) => app.request(`http://localhost${path}`, undefined, { DB: database() });

describe('/v1/schedules', () => {
  it('gives the broadcast MyAnimeList publishes and the same moment in UTC, from one page', async () => {
    const response = await get('/v1/schedules');
    const { data } = (await response.json()) as { data: Record<string, { malId: number; broadcast: unknown }[]> };

    expect(data.sunday).toMatchObject([
      {
        malId: 1,
        broadcast: {
          day: 'Sundays',
          time: '23:15',
          timezone: 'JST',
          string: 'Sundays at 23:15 (JST)',
          utc: { day: 'Sundays', time: '14:15' },
          fetchedAt: '2026-12-22T10:00:00.000Z',
        },
      },
      { malId: 2, broadcast: null },
    ]);
    // Monday in Japan, and still Sunday in UTC. The group is MyAnimeList's, so it stays under Monday.
    expect(data.monday).toMatchObject([
      { malId: 3, broadcast: { utc: { day: 'Sundays', time: '15:30' } } },
      // The title's page is older than the schedule and names another day, so its hour is not converted.
      { malId: 4, broadcast: { day: 'Tuesdays', time: '22:00', utc: null } },
    ]);
    expect(data.unknown).toMatchObject([{ malId: 5, broadcast: { day: 'Fridays', utc: null } }]);
    expect(asked).toEqual(['[3,4,1,2,5]']);
    expect(fetched).toEqual(['https://myanimelist.net/anime/season/schedule']);
  });

  it('is a calendar with format=ics, of the whole week or of one day', async () => {
    const response = await get('/v1/schedules?format=ics');
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(response.headers.get('cache-control')).toMatch(/^public, max-age=\d+/);
    expect(response.headers.get('etag')).toBeTruthy();
    expect([...text.matchAll(/UID:anime-(\d+)/g)].map((match) => match[1])).toEqual(['3', '1']);

    const monday = await (await get('/v1/schedules?filter=monday&format=ICS')).text();
    expect([...monday.matchAll(/UID:anime-(\d+)/g)].map((match) => match[1])).toEqual(['3']);
  });

  it('refuses another format before reading anything', async () => {
    const response = await get('/v1/schedules?format=xml');
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('INVALID_FILTER');
    expect(fetched).toEqual([]);
  });
});
