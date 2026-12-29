import { z } from 'zod';
import type { ImageKind, ImageSet } from '../domain/image';
import type { MalRef } from '../domain/mal-ref';

export type { ImageKind, ImageSet, MalRef };

// The named entities MAL actually emits in prose. Anything outside this table is left alone rather
// than guessed at — a wrong character is worse than a visible `&frac34;`.
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lt: '<',
  gt: '>',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  middot: '·',
  bull: '•',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  deg: '°',
  times: '×',
  frac12: '½',
  prime: '′',
  Prime: '″',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
  // The accented letters of Latin-1, all of them: MAL writes some names with these (`Geb&auml;ude`).
  Agrave: 'À',
  Aacute: 'Á',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Aring: 'Å',
  AElig: 'Æ',
  Ccedil: 'Ç',
  Egrave: 'È',
  Eacute: 'É',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Igrave: 'Ì',
  Iacute: 'Í',
  Icirc: 'Î',
  Iuml: 'Ï',
  ETH: 'Ð',
  Ntilde: 'Ñ',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  Oslash: 'Ø',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Ucirc: 'Û',
  Uuml: 'Ü',
  Yacute: 'Ý',
  THORN: 'Þ',
  szlig: 'ß',
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  aring: 'å',
  aelig: 'æ',
  ccedil: 'ç',
  egrave: 'è',
  eacute: 'é',
  ecirc: 'ê',
  euml: 'ë',
  igrave: 'ì',
  iacute: 'í',
  icirc: 'î',
  iuml: 'ï',
  eth: 'ð',
  ntilde: 'ñ',
  ograve: 'ò',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  oslash: 'ø',
  ugrave: 'ù',
  uacute: 'ú',
  ucirc: 'û',
  uuml: 'ü',
  yacute: 'ý',
  thorn: 'þ',
  yuml: 'ÿ',
};

// Tags are stripped BEFORE entities are decoded, and the order is load-bearing: decoding first
// turns a literal `&lt;b&gt;` written by a user into a real `<b>`, which the tag stripper then
// eats. Stripping first means an entity can never be mistaken for markup.
function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z][a-z0-9]*);/gi, (whole, name: string) =>
      Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : whole,
    );
}

export function decodeHtml(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

// Phrasing tags render inline, so removing one must not add a space either. Replacing every tag with
// a space turned `Twitter: @<a href="…">seki0908</a>` into `@ seki0908` on every profile that links a
// handle. Block-level tags still become a space: two adjacent `<div>`s are two runs of text.
const INLINE_TAG =
  /<\/?(?:a|abbr|b|bdi|bdo|cite|code|em|font|i|img|kbd|mark|q|s|small|span|strike|strong|sub|sup|u|var|wbr)\b[^>]*>/gi;

// Same decoding, but paragraph structure survives. MAL separates paragraphs inside a synopsis with
// `<br>`, and `decodeHtml` flattens all of them into spaces — which is how every synopsis this API
// served came out as one wall of text. Only the long-form fields need this.
export function richText(value: string): string {
  const withBreaks = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(INLINE_TAG, '')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withBreaks)
    .replace(/[^\S\n]+/g, ' ') // collapse spaces/tabs, never newlines
    .replace(/[^\S\n]*\n[^\S\n]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Inner HTML of the `<div>` that starts at `openIndex`, matched by depth rather than by the first
 * `</div>`.
 *
 * Free-text fields users control — a profile About, a review body — routinely contain nested divs
 * (a centred image is the common case). A non-greedy `([\s\S]*?)<\/div>` stops at the *inner*
 * close and silently truncates: measured against a real profile whose About opens with a centred
 * image, that pattern returned the wrapper markup and none of the text. Counting depth is the
 * difference between reading the whole field and reading its first tag.
 *
 * Returns everything to the end of the document if the div is never closed, which beats returning
 * nothing when MyAnimeList emits unbalanced markup.
 */
export function divContent(html: string, openIndex: number): string {
  const tags = /<div\b|<\/div\s*>/gi;
  tags.lastIndex = openIndex;
  let depth = 0;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) {
        const inner = html.slice(openIndex, match.index);
        return inner.slice(inner.indexOf('>') + 1);
      }
    } else {
      depth += 1;
    }
  }
  const inner = html.slice(openIndex);
  return inner.slice(inner.indexOf('>') + 1);
}

// MAL's CDN serves a resized copy under `/r/{width}x{height}/`, signed with `?s=`. That resize is
// what the list pages embed, so every list route in this API was publishing a 50x70 stamp (2 KB)
// where a 56 KB poster exists at the same path. Dropping both segments yields the original.
export function originalImage(url: string): string;
export function originalImage(url: null): null;
export function originalImage(url: string | null): string | null;
export function originalImage(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/\/r\/\d+x\d+(?=\/)/, '').replace(/\?s=[^&]*$/, '');
}

// The suffixes are NOT uniform across entity types (see domain/image.ts), so deriving them blindly
// would publish 404s:
//   anime, manga    `t` and `l`           character       `t` only (`l` is 404)
//   person          `l` only (`t` is 404) producer, club  neither
const VARIANTS: Record<ImageKind, { small: boolean; large: boolean }> = {
  anime: { small: true, large: true },
  manga: { small: true, large: true },
  character: { small: true, large: false },
  person: { small: false, large: true },
};

function withSuffix(url: string, suffix: string): string | null {
  // Producer logos have no file extension at all, so there is nothing to suffix.
  return /\.(jpg|jpeg|png|webp)$/i.test(url) ? url.replace(/\.(jpg|jpeg|png|webp)$/i, `${suffix}.$1`) : null;
}

export function imageVariants(url: string | null, kind: ImageKind): ImageSet {
  const medium = originalImage(url);
  if (!medium) return { small: null, medium: null, large: null };
  const allowed = VARIANTS[kind];
  return {
    small: allowed.small ? withSuffix(medium, 't') : null,
    medium,
    large: allowed.large ? withSuffix(medium, 'l') : null,
  };
}

export function capture(html: string, pattern: RegExp): string | null {
  const match = html.match(pattern);
  return match?.[1] ? decodeHtml(match[1]) : null;
}

// `capture` for the long-form fields, where paragraph breaks are part of the content.
/**
 * The markup between `open` and the first `close` after it, searched over the whole document.
 *
 * This is the alternative to a fixed `html.slice(0, N)` prefix. The prefixes were sized against the
 * pages measured when each parser was written, and MAL's sidebar keeps growing: on 2026-10-11 the
 * anime synopsis started at byte 96,736 on One Piece (window 90,000), and a character's kanji name and
 * favourites sat past 105 KB on five of six pages measured (window 60,000). Anchoring on the field's
 * own marker costs two `indexOf` scans and no regex over the prefix, so it is also no slower.
 */
export function spanBetween(html: string, open: string, close: string): string | null {
  const start = html.indexOf(open);
  if (start === -1) return null;
  const end = html.indexOf(close, start + open.length);
  return end === -1 ? null : html.slice(start + open.length, end);
}

/**
 * The part of a detail page before its row of tabs (Details, News, Pictures…): the title and the whole sidebar,
 * however long it is. The tabs open the main column on the page of an anime, a manga, a person and a company. The
 * whole document when they are missing.
 */
export function beforeTabs(html: string): string {
  const end = html.indexOf('id="horiznav_nav"');
  return end === -1 ? html : html.slice(0, end);
}

export function richCapture(html: string, pattern: RegExp): string | null {
  const match = html.match(pattern);
  if (!match?.[1]) return null;
  return richText(match[1]) || null;
}

export const imageSetSchema = z.object({
  small: z.string().url().nullable(),
  medium: z.string().url().nullable(),
  large: z.string().url().nullable(),
});

export function numeric(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

// MAL lazy-loads images: the real URL lives in `data-src` and `src` usually holds a spacer. The
// fallback order matters — reading `src` first would return the spacer on every lazy-loaded row.
// The result is normalised to the full-size image; `new URL` is only a validity guard, because a
// relative or non-https value would fail `z.string().url()` further down anyway.
// `pictures.parser.ts` deliberately does NOT come through here: there the thumbnail is a field of
// its own, so it has to survive.
export function imageFrom(html: string): string | null {
  const candidate =
    /\sdata-src="([^"]+)"/i.exec(html)?.[1] ??
    /\sdata-srcset="([^\s,"]+)/i.exec(html)?.[1] ??
    /\ssrcset="([^\s,"]+)/i.exec(html)?.[1] ??
    /\ssrc="([^"]+)"/i.exec(html)?.[1];
  if (!candidate || /spacer\.gif|placeholder/i.test(candidate)) return null;
  try {
    return new URL(candidate).protocol === 'https:' ? originalImage(candidate) : null;
  } catch {
    return null;
  }
}

// Detail pages carry several images (cover, sidebar ads, related entries), so the cover has to be
// isolated by its own tag before extracting. Each entity anchors on something different — that
// anchor is the only part that varies between the six detail parsers.
export function taggedImage(html: string, anchor: RegExp): string | null {
  const tag = html.match(anchor)?.[0];
  return tag ? imageFrom(tag) : null;
}

export const COVER_IMAGE = /<img[^>]*itemprop="image"[^>]*>/i;
export const PORTRAIT_IMAGE = /<img[^>]*class="portrait[^"]*"[^>]*>/i;
export const VOICE_ACTOR_IMAGE = /<img[^>]*data-src="[^"]*\/voiceactors\/[^"]*"[^>]*>/i;
export const COMPANY_LOGO_IMAGE = /<img[^>]*data-src="[^"]*company_logos[^"]*"[^>]*>/i;

function escapeLabel(label: string): string {
  return label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// MAL labels a sidebar field as `<span class="dark_text">Label:</span>` followed by the value.
// Several labels are singular or plural depending on how many values there are ("Studio" vs
// "Studios"), hence the variadic form: the first label that matches wins.
export function labelValue(html: string, ...labels: string[]): string | null {
  for (const label of labels) {
    const value = capture(html, new RegExp(`${escapeLabel(label)}:<\\/span>([\\s\\S]*?)<\\/div>`, 'i'));
    if (value !== null) return value;
  }
  return null;
}

// Same lookup, but returns the raw HTML instead of decoded text — needed wherever the anchors
// inside the block still carry information (the MAL id in the href, for one).
export function labelBlock(html: string, ...labels: string[]): string {
  for (const label of labels) {
    const match = html.match(new RegExp(`${escapeLabel(label)}:<\\/span>([\\s\\S]*?)<\\/div>`, 'i'));
    if (match) return match[1];
  }
  return '';
}

// Ranked/Popularity print as `#49`, unlike every other numeric field.
export function rankedValue(html: string, label: string): number | null {
  return numeric(capture(html, new RegExp(`${escapeLabel(label)}:<\\/span>\\s*#([\\d,]+)`, 'i')));
}

export function anchorTexts(block: string): string[] {
  return [...block.matchAll(/<a[^>]*>([^<]+)<\/a>/gi)].map((match) => decodeHtml(match[1]));
}

export const malRefSchema = z.object({
  malId: z.number().int().positive(),
  name: z.string().min(1),
  url: z.string().url(),
});

// Same anchors `anchorTexts` reads, but keeping the id and the link instead of throwing them away.
// Sidebar hrefs are relative (`/anime/genre/1/Action`) while list pages use absolute ones, so both
// forms are accepted. An anchor whose href does not carry an id is skipped rather than emitted
// with a fabricated one.
export function anchorRefs(block: string): MalRef[] {
  const refs: MalRef[] = [];
  for (const match of block.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/gi)) {
    const [, href, text] = match;
    const malId = Number(href.match(/\/(\d+)(?:\/|$)/)?.[1]);
    const name = decodeHtml(text);
    if (!Number.isInteger(malId) || malId <= 0 || !name) continue;
    refs.push({ malId, name, url: href.startsWith('http') ? href : `${MAL_BASE}${href}` });
  }
  return refs;
}

const MAL_BASE = 'https://myanimelist.net';

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

// MAL writes an airing range as one human string: "Apr 3, 1998 to Apr 24, 1999", "Aug 25, 1989 to ?",
// "2024", "Not available". Only a complete day/month/year is turned into a date — a partial one
// stays `null` rather than being padded to an invented January 1st. `string` always carries what
// the page said, so nothing is lost by being strict here.
// `Sep 8, 1972` (MAL pads single-digit days with a second space) as `1972-09-08`; anything with a
// part missing is null rather than a guess.
export function isoDate(raw: string): string | null {
  const match = raw.trim().match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})$/);
  if (!match) return null;
  const month = MONTHS[match[1].toLowerCase()];
  if (!month) return null;
  return `${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}

export const dateRangeSchema = z.object({
  from: z.string().nullable(),
  to: z.string().nullable(),
  string: z.string().nullable(),
});

export function parseDateRange(raw: string | null): { from: string | null; to: string | null; string: string | null } {
  if (!raw) return { from: null, to: null, string: null };
  const [start, end] = raw.split(/\s+to\s+/i);
  return { from: isoDate(start ?? ''), to: end ? isoDate(end) : null, string: raw };
}

// `Apr 1998` as `1998-04` and `1998` as itself, the partial dates `startDate` has in search and seasons.
function monthOrYear(raw: string): string | null {
  const match = raw.trim().match(/^(?:([A-Za-z]{3})[a-z]*\s+)?(\d{4})$/);
  if (!match) return null;
  if (!match[1]) return match[2];
  const month = MONTHS[match[1].toLowerCase()];
  return month ? `${match[2]}-${String(month).padStart(2, '0')}` : null;
}

// The date line of a ranking row, which never has a day: "Apr 1998 - Apr 1999", "Aug 1989 -",
// "2001 - Sep 2003", and "-" for a title with no date.
export function parseMonthRange(raw: string | null): { from: string | null; to: string | null; string: string | null } {
  const [start = '', end = ''] = (raw ?? '').split('-');
  return { from: monthOrYear(start), to: monthOrYear(end), string: raw };
}

// The position a ranking row prints in its first cell. The class says `top-anime-rank-text` on the
// anime and manga pages and `pepole-rank-text`, with MAL's typo, on the people and character ones.
export function rankingPosition(row: string): number | null {
  return numeric(row.match(/<span class="[^"]*-rank-text[^"]*">\s*([\d,]+)\s*<\/span>/i)?.[1] ?? null);
}

// The last line of a ranking row: "2,756,624 members", or "258,420 favorites" on the favorites tab. The word
// says which number it is, so a word MAL has not used before is neither.
export function rankingAudience(line: string | undefined): { members: number | null; favorites: number | null } {
  const [, count, word] = line?.match(/([\d,]+)\s+(member|favorite)s?\b/i) ?? [];
  const total = numeric(count ?? null);
  const isFavorites = word?.toLowerCase() === 'favorite';
  return { members: isFavorites ? null : total, favorites: isFavorites ? total : null };
}

// The curated "Background" section, which most titles do not have. Anchored on the heading id and
// stopped at the next heading — not at a byte budget, which is the mistake this codebase has
// already paid for twice in the profile parser.
//
// `</td>` and `floatRightHeader` are stops because MAL puts each section's "Edit" link *before* its
// own `<h2>`: `<div class="floatRightHeader"><a>Edit</a></div><h2 id="related_entries">`. Cutting
// only at `<h2` left that anchor inside the previous section, so every title with a Background
// answered with a trailing "Edit".
//
// A manga page writes the heading in another way, with no id and the "Edit" link inside it. A title
// with no Background has no heading at all, on both.
const BACKGROUND_HEADING =
  /<h2[^>]*id="background"|<h2[^>]*>\s*(?:<div class="floatRightHeader">(?:(?!<\/h2>)[\s\S])*?<\/div>)?\s*Background\s*<\/h2>/i;

export function backgroundSection(html: string): string | null {
  const start = html.search(BACKGROUND_HEADING);
  if (start === -1) return null;
  const rest = html.slice(start);
  const bodyStart = rest.indexOf('</h2>');
  if (bodyStart === -1) return null;
  const body = rest.slice(bodyStart + '</h2>'.length);
  const end = body.search(/<h2|<\/td>|<div class="border_solid"|<div class="floatRightHeader"/i);
  return richText(end === -1 ? body : body.slice(0, end)) || null;
}

export function titleSynonyms(html: string): string[] {
  const raw = labelValue(html, 'Synonyms', 'Synonym');
  return raw
    ? raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    : [];
}

// The canonical URL, with slug, that MAL puts on every page. Confirmed present on all seven detail
// pages: anime, manga, character, person and producer carry both `<link rel="canonical">` and
// `og:url`; club and profile carry only `og:url`, so that is the one to read.
export function canonicalUrl(html: string): string | null {
  const url =
    html.match(/<meta property="og:url" content="([^"]+)"/i)?.[1] ??
    html.match(/<link rel="canonical" href="([^"]+)"/i)?.[1];
  return url?.startsWith('https://myanimelist.net/') ? url : null;
}

// The same test the schemas' `z.string().url()` applies, so a value this accepts never fails there.
function isAbsoluteUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

// A host name with a dot and a letters-only TLD, at the start, followed by the end or by a path,
// query or fragment.
const BARE_HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?=[/?#]|$)/i;

// External links on a title page are typed in by MAL users and written into the href unchecked.
// Most are absolute; some are a bare host ("mahouritsu.com", "www.ctv.co.jp/nyandafull/"), which a
// browser resolves against MAL's own page, so the link is dead on MAL too; a few are not a URL at
// all (a Japanese title, "http:// https://…"). One such link failed the whole detail schema, and
// 22 anime answered 502 on every request in one day of production traffic (2026-11-16).
//
// A bare host gets `https://`: MAL gives no scheme, so the scheme is our choice, not MAL's. What
// cannot be completed is dropped — `null` — rather than guessed at.
export function externalUrl(href: string): string | null {
  if (isAbsoluteUrl(href)) return href;
  const completed = `https://${href}`;
  return BARE_HOST.test(href) && isAbsoluteUrl(completed) ? completed : null;
}

export class ParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParserError';
  }
}
