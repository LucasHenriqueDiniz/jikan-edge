import { originalImage } from '../../../parsers/html';

// Building blocks of Jikan's v4 shapes. Every field Jikan declares is present in what these return, `null`
// or empty when it is not known: a typed client reads a missing key as a broken answer.

const MAL = 'https://myanimelist.net';

/**
 * `Naruto: Shippuuden` as `Naruto__Shippuuden`, the way MyAnimeList writes it: a space and a few signs are one
 * `_` each, the other ASCII signs are dropped and the rest is kept (`Yu☆Gi☆Oh`). It gives 2,417 of the 2,420
 * addresses in the archived answers.
 */
export function slug(name: string): string {
  return name.replace(/[\s:;/+&=]/g, '_').replace(/[!-,.<>?@[-^`{-~]/g, '');
}

/** The text, or null for the notice MyAnimeList shows where nobody wrote one. */
export function written(text: string | null): string | null {
  return text === null || /^No (synopsis information has been added|biography written)/.test(text) ? null : text;
}

/** A page of MyAnimeList, for the rows whose stored entry kept the id and the name but not the link. */
export function malPage(kind: 'anime' | 'manga' | 'character' | 'people', malId: number, name: string): string {
  return `${MAL}/${kind}/${malId}/${slug(kind === 'people' || kind === 'character' ? givenNameFirst(name) : name)}`;
}

/** A user's page. */
export const profilePage = (username: string) => `${MAL}/profile/${encodeURIComponent(username)}`;

// MyAnimeList lists a person as `Yamadera, Kouichi` and links them as `Kouichi_Yamadera`.
export function givenNameFirst(name: string): string {
  const [family, given] = name.split(', ');
  return given ? `${given} ${family}` : name;
}

export interface JikanRef {
  mal_id: number;
  type: string;
  name: string;
  url: string;
}

export function refs(type: string, entries: { malId: number; name: string; url: string }[]): JikanRef[] {
  return entries.map(({ malId, name, url }) => ({ mal_id: malId, type, name, url }));
}

// The two suffixes MyAnimeList's image host takes. It has every image as `jpg` and as `webp`, and some pages
// print the second.
function variant(url: string, suffix: string, extension: 'jpg' | 'webp'): string {
  const other = extension === 'webp' ? /\.(\w+)(\?.*)?$/ : /\.(webp)(\?.*)?$/;
  const kind = url.replace(other, (_, _own, query = '') => `.${extension}${query}`);
  return kind.replace(/(\.\w+(\?.*)?)$/, `${suffix}$1`);
}

export interface TitleImages {
  jpg: { image_url: string | null; small_image_url: string | null; large_image_url: string | null };
  webp: { image_url: string | null; small_image_url: string | null; large_image_url: string | null };
}

export function titleImages(raw: string | null): TitleImages {
  const url = originalImage(raw);
  const files = (extension: 'jpg' | 'webp') => ({
    image_url: url && variant(url, '', extension),
    small_image_url: url && variant(url, 't', extension),
    large_image_url: url && variant(url, 'l', extension),
  });
  return { jpg: files('jpg'), webp: files('webp') };
}

export interface CharacterImages {
  jpg: { image_url: string | null };
  webp: { image_url: string | null; small_image_url: string | null };
}

export function characterImages(raw: string | null): CharacterImages {
  const url = originalImage(raw);
  return {
    jpg: { image_url: url && variant(url, '', 'jpg') },
    webp: { image_url: url && variant(url, '', 'webp'), small_image_url: url && variant(url, 't', 'webp') },
  };
}

export function jpgImage(raw: string | null): { jpg: { image_url: string | null } } {
  const url = originalImage(raw);
  return { jpg: { image_url: url && variant(url, '', 'jpg') } };
}

export function userImages(url: string | null) {
  return { jpg: { image_url: url }, webp: { image_url: url } };
}

export type Media = 'anime' | 'manga';

/** The title an entry is about, as Jikan names one inside another answer. */
export function titleMeta(media: Media, malId: number, title: string, imageUrl: string | null, url?: string) {
  return { mal_id: malId, url: url ?? malPage(media, malId, title), images: titleImages(imageUrl), title };
}

export function characterMeta(malId: number, name: string, imageUrl: string | null, url?: string) {
  return { mal_id: malId, url: url ?? malPage('character', malId, name), images: characterImages(imageUrl), name };
}

export function personMeta(malId: number, name: string, imageUrl: string | null, url?: string) {
  return { mal_id: malId, url: url ?? malPage('people', malId, name), images: jpgImage(imageUrl), name };
}

export function userMeta(username: string, imageUrl: string | null) {
  return { username, url: profilePage(username), images: userImages(imageUrl) };
}

/** Which of the two a title is, where MyAnimeList's page mixes them: its image is kept apart by it. */
export const mediaOf = (imageUrl: string | null): Media => (imageUrl?.includes('/images/manga/') ? 'manga' : 'anime');

interface DateParts {
  day: number | null;
  month: number | null;
  year: number | null;
}

export interface JikanDateRange {
  from: string | null;
  to: string | null;
  prop: { from: DateParts; to: DateParts };
  string: string | null;
}

const NO_DATE: DateParts = { day: null, month: null, year: null };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** `Apr 3, 1998`, `Jul 2026`, `May, 1979` or `2001`. Jikan dates a missing day or month as the first one. */
function printedDate(text: string | undefined): DateParts {
  const match = text?.trim().match(/^(?:([A-Za-z]{3})[a-z]*,?\s+(?:(\d{1,2}),\s*)?)?(\d{4})$/);
  if (!match) return NO_DATE;
  const month = match[1] ? MONTHS.indexOf(match[1].toLowerCase()) + 1 : 1;
  return month === 0 ? NO_DATE : { day: match[2] ? Number(match[2]) : 1, month, year: Number(match[3]) };
}

/** `1998-04-03`, `1998-04` or `1998`, which is how the lists carry a date. */
function isoParts(text: string | null): DateParts {
  const match = text?.match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/);
  return match ? { day: Number(match[3] ?? 1), month: Number(match[2] ?? 1), year: Number(match[1]) } : NO_DATE;
}

const pad = (value: number | null, length = 2) => String(value).padStart(length, '0');
const midnight = (date: DateParts) =>
  date.year === null ? null : `${pad(date.year, 4)}-${pad(date.month)}-${pad(date.day)}T00:00:00+00:00`;

function dateRange(from: DateParts, to: DateParts, string: string | null): JikanDateRange {
  return { from: midnight(from), to: midnight(to), prop: { from, to }, string };
}

/** The range out of the text of the title's own page. */
export function printedRange(range: { from: string | null; to: string | null; string: string | null }): JikanDateRange {
  if (range.string === null) return listedRange(range.from, range.to);
  const [start, end] = range.string.split(/\s+to\s+/i);
  return dateRange(printedDate(start), printedDate(end), range.string);
}

/** The range out of the dates a list row carries, which has no text of its own. */
export function listedRange(from: string | null, to: string | null): JikanDateRange {
  return dateRange(isoParts(from), isoParts(to), null);
}

/** A day MyAnimeList prints as `Apr 8, 2024`, as Jikan dates it. The offset is `+09:00` on an episode's own page. */
export function printedDay(text: string | null, offset = '+00:00'): string | null {
  const day = midnight(printedDate(text ?? undefined));
  return day === null ? null : day.replace('+00:00', offset);
}

export interface JikanTitle {
  type: string;
  title: string;
}

/** Jikan's order: the default title, the synonyms, then Japanese and English. */
export function titles(names: {
  title: string;
  titleSynonyms: string[];
  titleJapanese: string | null;
  titleEnglish: string | null;
}): JikanTitle[] {
  return [
    { type: 'Default', title: names.title },
    ...names.titleSynonyms.map((title) => ({ type: 'Synonym', title })),
    ...(names.titleJapanese ? [{ type: 'Japanese', title: names.titleJapanese }] : []),
    ...(names.titleEnglish ? [{ type: 'English', title: names.titleEnglish }] : []),
  ];
}

export function relations(entries: { relation: string; malId: number; type: 'anime' | 'manga'; title: string }[]) {
  const groups = new Map<string, JikanRef[]>();
  for (const { relation, malId, type, title } of entries) {
    const group = groups.get(relation) ?? [];
    group.push({ mal_id: malId, type, name: title, url: malPage(type, malId, title) });
    groups.set(relation, group);
  }
  return [...groups].map(([relation, entry]) => ({ relation, entry }));
}

export function links(entries: { name: string; url: string }[]): { name: string; url: string }[] {
  return entries.map(({ name, url }) => ({ name, url }));
}
