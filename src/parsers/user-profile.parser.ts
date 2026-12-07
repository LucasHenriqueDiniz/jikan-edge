import { z } from 'zod';
import {
  type AnimeStatistics,
  type MangaStatistics,
  type UserProfile,
  type UserStatistics,
  usernameKey,
} from '../domain/user';
import { capture, divContent, numeric, ParserError, richText } from './html';

export const profileSchema = z.object({
  username: z.string().min(1).max(64),
  canonicalUsername: z.string().min(1).max(64),
  profileUrl: z.string().url(),
  avatarUrl: z.string().url().nullable(),
  about: z.string().nullable(),
  aboutHtml: z
    .string()
    .nullable()
    .describe(
      "The About as MyAnimeList renders it, unchanged. Untrusted HTML: it carries MAL's inline onClick handlers (spoiler buttons), <iframe> embeds and style attributes, so sanitise it before rendering. Can be set where `about` is null, when the About is only images.",
    ),
  gender: z.string().nullable(),
  location: z.string().nullable(),
  birthday: z.string().nullable(),
  joinedAt: z.string().nullable(),
  lastOnlineAt: z.string().nullable(),
  fetchedAt: z.string().datetime(),
});

function section(html: string, marker: string, maxLength = 8_000): string {
  const index = html.indexOf(marker);
  return index === -1 ? '' : html.slice(index, index + maxLength);
}

// The About text was looked up by anchoring on the literal string "About Me", which appears nowhere
// on a MyAnimeList profile - so the field could only ever be null, for every user. The real markup
// is a dedicated container, and it is absent (not empty) when a user has written nothing, which is
// what makes it a safe anchor: no container means no About, rather than a lookup that silently
// missed. Verified 2026-08-27 against five real profiles - the three with an About had exactly one
// container each, the two without had none.
//
// The content is read by div depth, not to the first `</div>`: an About commonly opens with a
// nested div (a centred image), and stopping at the inner close returned the wrapper markup with
// none of the prose.
//
// `aboutHtml` is that same inner markup, trimmed and otherwise unchanged (issue #20): entities stay
// encoded and nothing is rewritten, so each consumer sanitises it for its own renderer. It is not
// derived from `about`: an About made only of images has HTML and no text.
function parseAbout(html: string): { about: string | null; aboutHtml: string | null } {
  const container = html.indexOf('class="user-profile-about');
  if (container === -1) return { about: null, aboutHtml: null };
  const opening = html.indexOf('<div class="word-break">', container);
  if (opening === -1) return { about: null, aboutHtml: null };
  const inner = divContent(html, opening);
  return { about: richText(inner) || null, aboutHtml: inner.trim() || null };
}

function labelledValue(html: string, label: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return capture(html, new RegExp(`${escaped}<\\/span>\\s*<span[^>]*>([\\s\\S]*?)<\\/span>`, 'i'));
}

export function parseUserProfile(
  html: string,
  requestedUsername: string,
  fetchedAt = new Date().toISOString(),
): UserProfile {
  const head = html.slice(0, 30_000);
  const status = section(html, 'user-status', 12_000);
  const canonical =
    capture(head, /<span class="di-ib po-r">\s*([^<]+?)'s Profile\s*<\/span>/i) ??
    capture(head, /<title>\s*([^<|]+?)(?:&#039;|'s) Profile/i) ??
    requestedUsername;
  const profile: UserProfile = {
    username: requestedUsername,
    canonicalUsername: canonical,
    profileUrl: `https://myanimelist.net/profile/${encodeURIComponent(canonical)}`,
    // Searched over the whole document rather than `head`: `user-image` lands around byte 30k, right
    // on the old 30,000-char prefix boundary, so whether a profile got an avatar was decided by a
    // few dozen bytes of unrelated markup above it (measured 2026-08-27: Archaeon at 29,965 parsed,
    // AMayacrab at 30,047 did not - 82 bytes apart). The class occurs exactly once per profile, so
    // there is no second avatar for this to drift onto.
    avatarUrl: capture(html, /<div class="user-image[^>]*">\s*<img[^>]+(?:data-src|src)="([^"]+)"/i),
    ...parseAbout(html),
    gender: labelledValue(status, 'Gender'),
    location: labelledValue(status, 'Location'),
    birthday: labelledValue(status, 'Birthday'),
    joinedAt: labelledValue(status, 'Joined'),
    lastOnlineAt: labelledValue(status, 'Last Online'),
    fetchedAt,
  };
  const validated = profileSchema.safeParse(profile);
  if (!validated.success || usernameKey(validated.data.canonicalUsername) !== usernameKey(canonical))
    throw new ParserError('invalid_profile');
  return validated.data;
}

// The profile renders Anime Stats and then Manga Stats. The two headings sit ~2 KB apart — well inside the
// 8 KB window this used to take — so an anime bucket missing a label silently fell through to the manga
// number below it. Cut the anime bucket at the next heading instead.
function statsSection(html: string, marker: 'Anime Stats' | 'Manga Stats'): string {
  const start = html.indexOf(marker);
  if (start === -1) return '';
  const rest = html.slice(start);
  const boundary = marker === 'Anime Stats' ? rest.indexOf('Manga Stats', marker.length) : -1;
  return boundary === -1 ? rest.slice(0, 12_000) : rest.slice(0, boundary);
}

// Each bucket holds two lists (`stats-status`, `stats-data`) followed by the "Last * Updates" feed, which
// repeats the same status words. Narrowing to the right `<ul>` keeps generic labels — "Completed",
// "Episodes" — from reaching that feed.
function statsList(section: string, className: 'stats-status' | 'stats-data'): string {
  const start = section.indexOf(className);
  if (start === -1) return '';
  const end = section.indexOf('</ul>', start);
  return end === -1 ? section.slice(start) : section.slice(start, end);
}

// Status counts live in `<a class="... circle anime watching">Watching</a><span ...>1</span>`;
// anchoring on `>Label</a>` avoids the class names, graph pixel widths and `lh10` digits nearby.
function statusCount(html: string, label: string): number {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return numeric(capture(html, new RegExp(`>${escaped}<\\/a>\\s*<span[^>]*>\\s*([\\d,]+)`, 'i'))) ?? 0;
}

// Totals live in `<span class="...">Label</span><span class="...">1,234</span>` (labels are
// "Total Entries", "Episodes", "Chapters", "Volumes" — not "Episodes Watched"/"Chapters Read").
function dataValue(html: string, label: string): number | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return numeric(capture(html, new RegExp(`>${escaped}<\\/span>\\s*<span[^>]*>\\s*([\\d,]+)`, 'i')));
}

// Unlike every other stat, the "Days" value sits *outside* a span (`<span ...>Days: </span>12.5`),
// so neither `dataValue` nor the `Mean Score:` pattern (whose value is wrapped in `<span
// class="score-label">`) reaches it — hence a third shape. Fractional, so `[\d.,]` not `[\d,]`.
function daysValue(html: string): number | null {
  return numeric(capture(html, /Days:\s*<\/span>\s*([\d.,]+)/i));
}

function meanScore(html: string): number | null {
  return numeric(capture(html, /Mean Score:\s*<\/span>\s*<span[^>]*>\s*([\d.]+)/i));
}

function parseAnimeBucket(html: string): AnimeStatistics {
  const data = statsSection(html, 'Anime Stats');
  const status = statsList(data, 'stats-status');
  const totals = statsList(data, 'stats-data');
  return {
    watching: statusCount(status, 'Watching'),
    completed: statusCount(status, 'Completed'),
    onHold: statusCount(status, 'On-Hold'),
    dropped: statusCount(status, 'Dropped'),
    planToWatch: statusCount(status, 'Plan to Watch'),
    totalEntries: dataValue(totals, 'Total Entries') ?? 0,
    rewatched: dataValue(totals, 'Rewatched'),
    episodesWatched: dataValue(totals, 'Episodes'),
    daysWatched: daysValue(data),
    meanScore: meanScore(data),
  };
}

function parseMangaBucket(html: string): MangaStatistics {
  const data = statsSection(html, 'Manga Stats');
  const status = statsList(data, 'stats-status');
  const totals = statsList(data, 'stats-data');
  return {
    reading: statusCount(status, 'Reading'),
    completed: statusCount(status, 'Completed'),
    onHold: statusCount(status, 'On-Hold'),
    dropped: statusCount(status, 'Dropped'),
    planToRead: statusCount(status, 'Plan to Read'),
    totalEntries: dataValue(totals, 'Total Entries') ?? 0,
    reread: dataValue(totals, 'Reread'),
    chaptersRead: dataValue(totals, 'Chapters'),
    volumesRead: dataValue(totals, 'Volumes'),
    daysRead: daysValue(data),
    meanScore: meanScore(data),
  };
}

export function parseUserStatistics(html: string): UserStatistics {
  return { anime: parseAnimeBucket(html), manga: parseMangaBucket(html) };
}
