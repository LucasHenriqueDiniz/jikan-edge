import type { UserMediaListEntry } from './list-entry';
import type { UserUpdate, UserUpdates } from './user-updates';

/** How many of each the profile shows. */
const SHOWN = 3;

const PACIFIC = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** `Apr 19, 2021 2:44 PM`: the profile's text for a date, which is in Pacific time. */
export function profileDate(iso: string): string {
  const part = Object.fromEntries(PACIFIC.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return `${part.month} ${part.day}, ${part.year} ${part.hour}:${part.minute} ${part.dayPeriod}`;
}

function lastOf(entries: UserMediaListEntry[]): UserUpdate[] {
  return entries
    .filter((entry): entry is UserMediaListEntry & { updatedAt: string } => entry.updatedAt !== null)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, SHOWN)
    .map(({ malId, title, imageUrl, score, status, progress, total, updatedAt }) => {
      // The profile prints no counter for a title that was only planned.
      const planned = status?.startsWith('plan to ') ?? false;
      return {
        entry: { malId, title, imageUrl },
        score,
        status: status ?? '',
        progress: planned ? null : progress,
        total: planned ? null : total,
        date: profileDate(updatedAt),
      };
    });
}

/**
 * The profile's "Last Updates" read from the user's lists, for when the profile page cannot be read: the
 * three entries of each that the user changed last, by the time MyAnimeList keeps for each entry.
 *
 * The page now and then leaves a recent entry out, most often a dropped one, by a rule it does not tell and
 * the lists do not explain (`docs/routes.md`). Nothing is left out here.
 */
export function updatesFromLists(anime: UserMediaListEntry[], manga: UserMediaListEntry[]): UserUpdates {
  return { anime: lastOf(anime), manga: lastOf(manga) };
}
