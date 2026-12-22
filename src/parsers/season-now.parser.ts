import { z } from 'zod';
import type { AnimeListEntry, SeasonEntry } from '../domain/anime';
import { decodeHtml, imageFrom, numeric, ParserError } from './html';

export const entrySchema = z.object({
  malId: z.number().int().positive(),
  title: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  score: z.number().nullable(),
  type: z.string().nullable(),
  episodes: z.number().nullable(),
  startDate: z.string().nullable(),
  members: z.number().nullable(),
});

interface SeasonCompletenessEvidence {
  extractedTotal: number;
  sourceBytes: number;
  terminalMarkerFound: boolean;
  duplicateIds: number[];
}
type SeasonParseResult =
  | { kind: 'complete'; items: SeasonEntry[]; evidence: SeasonCompletenessEvidence }
  | { kind: 'partial'; items: SeasonEntry[]; reason: string; evidence: SeasonCompletenessEvidence }
  | { kind: 'invalid'; reason: string; evidence: SeasonCompletenessEvidence };

const CARD_MARKER = 'js-seasonal-anime';

// MAL tags each seasonal card with its media type in the card's own class list, next to the
// `js-anime-type-all` that every card carries: `class="... js-seasonal-anime js-anime-type-all
// js-anime-type-5"`. The obvious-looking alternative — the `<div class="anime-header">TV (New)</div>`
// above each block — is the wrong anchor: the schedule page reuses these same cards under *day*
// headings, so there the heading says "Monday". The card's own class is right on both pages.
//
// The ids were resolved against three detail pages each rather than guessed from the headers, which
// matters for two of them: `9` sits under a heading that reads "Special" but is `TV Special` on the
// detail page, and `0` is MAL's own `Unknown` (61 of the 415 upcoming entries), not a parse failure.
// An id outside this table stays null rather than becoming an invented label.
const TYPE_BY_ID: Record<string, string> = {
  '0': 'Unknown',
  '1': 'TV',
  '2': 'OVA',
  '3': 'Movie',
  '4': 'Special',
  '5': 'ONA',
  '9': 'TV Special',
};

// Bounded to the head of the chunk because that is where the wrapper's class attribute is — the
// longest real prefix seen is `r18 js-r18 js-anime-type-all js-anime-type-N`, 46 characters.
function typeOf(chunk: string): string | null {
  const id = chunk.slice(0, 200).match(/js-anime-type-(\d+)/)?.[1];
  return id === undefined ? null : (TYPE_BY_ID[id] ?? null);
}

function cardChunks(html: string): string[] {
  return html.split(CARD_MARKER).slice(1);
}

// The hidden `js-score` and `js-start_date` fields exist for MAL's own sorting in the browser, so they
// always hold a number: `0` is an unscored title, and a date part MAL does not know is written as
// zeros. Neither is a value. The date comes out the way search writes it: `2027-01-13`, `2027-10`
// without the day, `2027` without the month, null when nothing is known.
function startDateOf(raw: string | null): string | null {
  const match = raw?.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match || match[1] === '0000') return null;
  const [, year, month, day] = match;
  if (month === '00') return year;
  const date = day === '00' ? `${year}-${month}` : `${year}-${month}-${day}`;
  // Parsing alone would let 2027-02-30 through: JavaScript reads it as March 2.
  const parsed = new Date(date);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

function parseCard(chunk: string): AnimeListEntry | null {
  const link = chunk.match(
    /<a href="https:\/\/myanimelist\.net\/anime\/(\d+)\/[^"]*" class="link-title">([^<]+)<\/a>/i,
  );
  if (!link) return null;
  const candidate = {
    malId: Number(link[1]),
    title: decodeHtml(link[2]),
    imageUrl: imageFrom(chunk),
    score: numeric(chunk.match(/class="js-score">([\d.]+)<\/span>/i)?.[1] ?? null) || null,
    type: typeOf(chunk),
    episodes: numeric(chunk.match(/<span>(\d+)\s*eps?<\/span>/i)?.[1] ?? null),
    startDate: startDateOf(chunk.match(/class="js-start_date">(\d+)<\/span>/i)?.[1] ?? null),
    members: numeric(chunk.match(/class="js-members">(\d+)<\/span>/i)?.[1] ?? null),
  };
  const parsed = entrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

// A season page groups its cards under `<div class="anime-header">` blocks — TV (New), TV
// (Continuing), ONA, OVA, Movie, Special — and the continuing block is the one fact here the cards
// do not carry themselves. (On `/anime/season`, 2026-10-11: 45 of 165 cards, One Piece among them.)
// The type is still read from the card's class, not from these headings; see TYPE_BY_ID for why.
const CONTINUING_HEADER = '<div class="anime-header">TV (Continuing)</div>';

function continuingRanges(html: string): [number, number][] {
  const ranges: [number, number][] = [];
  let at = html.indexOf(CONTINUING_HEADER);
  while (at !== -1) {
    const next = html.indexOf('<div class="anime-header">', at + CONTINUING_HEADER.length);
    ranges.push([at, next === -1 ? html.length : next]);
    at = html.indexOf(CONTINUING_HEADER, at + CONTINUING_HEADER.length);
  }
  return ranges;
}

export function parseSeasonNowSnapshot(html: string): SeasonParseResult {
  const entries = new Map<number, SeasonEntry>();
  const continuing = continuingRanges(html);
  let matched = 0;
  let offset = html.indexOf(CARD_MARKER);
  for (const chunk of cardChunks(html)) {
    const at = offset;
    offset += chunk.length + CARD_MARKER.length;
    const parsed = parseCard(chunk);
    if (!parsed) continue;
    matched += 1;
    entries.set(parsed.malId, { ...parsed, continuing: continuing.some(([start, end]) => at > start && at < end) });
  }
  const duplicateIds = matched === entries.size ? [] : [...entries.keys()];
  const evidence: SeasonCompletenessEvidence = {
    extractedTotal: matched,
    sourceBytes: new TextEncoder().encode(html).byteLength,
    terminalMarkerFound: /<\/html>\s*$/i.test(html),
    duplicateIds,
  };
  if (entries.size === 0) return { kind: 'invalid', reason: 'no_seasonal_entries_found', evidence };
  if (!evidence.terminalMarkerFound)
    return { kind: 'partial', items: [...entries.values()], reason: 'terminal_marker_missing', evidence };
  return { kind: 'complete', items: [...entries.values()], evidence };
}

export function parseSeasonNow(html: string): SeasonEntry[] {
  const result = parseSeasonNowSnapshot(html);
  if (result.kind !== 'complete') throw new ParserError(result.reason);
  return result.items;
}

// Extracts seasonal cards from an HTML fragment without the whole-document completeness checks —
// used by the day-grouped schedule parser, which slices the page into per-day sections first.
export function parseSeasonalEntries(fragment: string): AnimeListEntry[] {
  const entries = new Map<number, AnimeListEntry>();
  for (const chunk of cardChunks(fragment)) {
    const parsed = parseCard(chunk);
    if (parsed) entries.set(parsed.malId, parsed);
  }
  return [...entries.values()];
}
