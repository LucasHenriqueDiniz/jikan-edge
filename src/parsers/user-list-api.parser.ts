import type { MediaType, UserMediaListEntry } from '../domain/list-entry';
import { entrySchema } from './user-list.parser';

/**
 * The official API's list statuses, in the words the list-page parser already emits, so a list reads
 * the same whichever source refreshed it. Per media type: an anime list has no `reading`.
 */
const STATUS_NAMES: Record<MediaType, Record<string, string>> = {
  anime: {
    watching: 'watching',
    completed: 'completed',
    on_hold: 'on hold',
    dropped: 'dropped',
    plan_to_watch: 'plan to watch',
  },
  manga: {
    reading: 'reading',
    completed: 'completed',
    on_hold: 'on hold',
    dropped: 'dropped',
    plan_to_read: 'plan to read',
  },
};

type OfficialListParseResult = { kind: 'complete'; items: UserMediaListEntry[] } | { kind: 'invalid'; reason: string };

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Zero is the API's "unset" for a score, an episode or chapter count and the progress, as on the list page. */
function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

/**
 * `YYYY-MM-DD`, the format the list-page parser emits. A date the user only set in part (`2017-05`,
 * `2017`) has no day to give and becomes `null`, as a date without a day already does on the list page.
 */
function listDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

/** `2017-11-11T19:51:22+00:00` → `2017-11-11T19:51:22.000Z`, the form the list page's epoch seconds become. */
function timestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function imageUrl(picture: Record<string, unknown> | undefined): string | null {
  for (const size of ['medium', 'large']) {
    const url = picture?.[size];
    if (typeof url === 'string' && url.length > 0) return url;
  }
  return null;
}

/**
 * One item of `data[]` — `{ node: { id, title, main_picture, num_episodes | num_chapters }, list_status:
 * { status, score, num_episodes_watched | num_chapters_read, start_date, finish_date, updated_at } }` —
 * or `null` when it carries no status this list could have. Every entry of a list has one, so a missing
 * `list_status` means the `fields` asked for were not honoured, and storing the rest would serve a list
 * with every status, score and progress blanked out.
 */
function officialEntry(
  item: unknown,
  username: string,
  mediaType: MediaType,
  fetchedAt: string,
): UserMediaListEntry | null {
  const node = record(record(item)?.node);
  const listStatus = record(record(item)?.list_status);
  const names = STATUS_NAMES[mediaType];
  const rawStatus = listStatus?.status;
  const status = typeof rawStatus === 'string' && Object.hasOwn(names, rawStatus) ? names[rawStatus] : null;
  if (!node || !listStatus || status === null) return null;
  return {
    username,
    mediaType,
    malId: typeof node.id === 'number' ? node.id : Number.NaN,
    title: text(node.title),
    imageUrl: imageUrl(record(node.main_picture)),
    status,
    score: positive(listStatus.score),
    progress: positive(mediaType === 'anime' ? listStatus.num_episodes_watched : listStatus.num_chapters_read),
    total: positive(mediaType === 'anime' ? node.num_episodes : node.num_chapters),
    startedAt: listDate(listStatus.start_date),
    finishedAt: listDate(listStatus.finish_date),
    updatedAt: timestamp(listStatus.updated_at),
    fetchedAt,
  };
}

/**
 * The official API's list items as `UserMediaListEntry` rows, checked against the same schema the list
 * pages are. One item that does not fit rejects the whole list, as on the list page: a list with
 * entries silently missing is the failure this API is built to avoid.
 */
export function parseOfficialList(
  items: unknown[],
  username: string,
  mediaType: MediaType,
  fetchedAt: string,
): OfficialListParseResult {
  const entries: UserMediaListEntry[] = [];
  for (const item of items) {
    const candidate = officialEntry(item, username, mediaType, fetchedAt);
    if (candidate === null) return { kind: 'invalid', reason: 'list_status_missing' };
    const parsed = entrySchema.safeParse(candidate);
    if (!parsed.success) return { kind: 'invalid', reason: 'invalid_list_item' };
    entries.push(parsed.data);
  }
  return { kind: 'complete', items: entries };
}
