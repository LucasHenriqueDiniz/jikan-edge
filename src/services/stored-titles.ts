import { ServiceError } from '../domain/errors';

/** The most titles one request takes. */
export const MAX_IDS = 50;

export interface StoredTitles<T> {
  /** In the order asked, each as `/v1/{type}/{id}` answers it, with its own `fetchedAt`. */
  data: T[];
  /** The ids asked for that are not stored here. MyAnimeList may have them. */
  notStored: number[];
  /** When the oldest of them was read. Now, when there are none. */
  fetchedAt: string;
}

function parseIds(raw: string, code: string): number[] {
  const parts = raw.split(',').map((part) => part.trim());
  const ids = [...new Set(parts.map(Number))];
  if (parts.some((part) => !/^[1-9]\d{0,9}$/.test(part)))
    throw new ServiceError(code, 400, '"ids" must be ids separated by commas, like 1,5,21.');
  if (ids.length > MAX_IDS) throw new ServiceError(code, 400, `"ids" takes at most ${MAX_IDS} ids.`);
  return ids;
}

/**
 * Several titles in one answer, out of what is stored. It never asks MyAnimeList, neither for a title it
 * does not have nor for one that is old: fifty ids would be fifty pages for one request. What is missing
 * is said in `notStored`, and how old each title is in its `fetchedAt`.
 */
export async function storedTitles<T extends { malId: number; fetchedAt: string }>(
  raw: string,
  code: string,
  getMany: (malIds: number[]) => Promise<T[]>,
): Promise<StoredTitles<T>> {
  const ids = parseIds(raw, code);
  const stored = new Map((await getMany(ids)).map((title) => [title.malId, title]));
  const data = ids.flatMap((id) => stored.get(id) ?? []);
  return {
    data,
    notStored: ids.filter((id) => !stored.has(id)),
    fetchedAt: data.map((title) => title.fetchedAt).sort()[0] ?? new Date().toISOString(),
  };
}
