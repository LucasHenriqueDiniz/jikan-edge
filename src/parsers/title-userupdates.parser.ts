import { z } from 'zod';
import type { MangaUserUpdate, TitleUserUpdate } from '../domain/title-userupdates';
import { decodeHtml, numeric, originalImage } from './html';

export const schema = z.object({
  username: z.string().min(1),
  imageUrl: z.string().url().nullable(),
  score: z.number().nullable(),
  status: z.string().min(1),
  progress: z.number().nullable(),
  total: z.number().nullable(),
  date: z.string().min(1),
});

export const mangaSchema = schema.extend({
  volumesRead: z.number().nullable(),
  volumesTotal: z.number().nullable(),
  chaptersRead: z.number().nullable(),
  chaptersTotal: z.number().nullable(),
});

interface Counter {
  read: number | null;
  total: number | null;
}
const NOTHING: Counter = { read: null, total: null };

/** A member's row: what both media share, and its counters, one for an anime and two for a manga. */
interface UpdateRow {
  update: Omit<TitleUserUpdate, 'progress' | 'total'>;
  counters: Counter[];
}

// `18 / 26`, `43 / ?` when MAL does not know the total, `- / 26` when nothing was read, and `-` or an
// empty cell when there is neither.
function parseCounter(cell: string): Counter {
  const match = cell.match(/^(\d+|-)(?:\s*\/\s*(\d+|\?))?$/);
  if (!match) return NOTHING;
  const [, read, total] = match;
  return {
    read: read === '-' ? null : Number(read),
    total: total === undefined || total === '?' ? null : Number(total),
  };
}

// The recent-member-updates rows live on the same /stats page used by /statistics — MAL has no
// dedicated userupdates page per title (verified by byte comparison; see docs/routes.md), but the
// data itself is public here. The anime and manga variants of this page use slightly different
// row markup (anime: compact cells with class="ac"; manga: multi-line cells with align="center"
// and separate volume/chapter columns), so extraction is anchored on the image-member avatar
// links and tolerant about the cells that follow.
function updateRows(html: string): UpdateRow[] {
  const rows: UpdateRow[] = [];
  const chunks = html.split('class="image-member"');
  for (let index = 1; index < chunks.length; index += 1) {
    const previous = chunks[index - 1];
    const anchor = previous.match(
      /<a href="https:\/\/myanimelist\.net\/profile\/([^"]+)" style="background-image:url\(([^)]*)\)"\s*$/i,
    );
    if (!anchor) continue;
    const username = decodeHtml(anchor[1]);
    const imageUrl = anchor[2] && !anchor[2].includes('kaomoji') ? originalImage(anchor[2]) : null;
    const rowEnd = chunks[index].indexOf('</tr>');
    const row = chunks[index].slice(0, rowEnd === -1 ? 3_000 : rowEnd);
    const cells = [
      ...row.matchAll(/<td class="borderClass(?:\s+ac)?"(?:\s+align="center")?>\s*([\s\S]*?)\s*<\/td>/gi),
    ].map((cell) => decodeHtml(cell[1]));
    if (cells.length < 3) continue;
    const scoreText = cells[0];
    rows.push({
      update: {
        username,
        imageUrl,
        score: numeric(scoreText === '-' ? null : scoreText),
        status: cells[1],
        date: cells[cells.length - 1],
      },
      counters: cells.slice(2, -1).map(parseCounter),
    });
  }
  return rows;
}

function valid<T>(shape: z.ZodType<T>, candidates: T[]): T[] {
  return candidates.flatMap((candidate) => {
    const parsed = shape.safeParse(candidate);
    return parsed.success ? [parsed.data] : [];
  });
}

export function parseAnimeUserUpdates(html: string): TitleUserUpdate[] {
  return valid(
    schema,
    updateRows(html).map(({ update: { date, ...update }, counters: [episodes = NOTHING] }) => ({
      ...update,
      progress: episodes.read,
      total: episodes.total,
      date,
    })),
  );
}

export function parseMangaUserUpdates(html: string): MangaUserUpdate[] {
  return valid(
    mangaSchema,
    updateRows(html).map(({ update: { date, ...update }, counters }) => {
      // By position, so a row without exactly the two columns says neither.
      const [volumes, chapters] = counters.length === 2 ? counters : [NOTHING, NOTHING];
      const counted = counters.find((counter) => counter.read !== null) ?? NOTHING;
      return {
        ...update,
        progress: counted.read,
        total: counted.total,
        volumesRead: volumes.read,
        volumesTotal: volumes.total,
        chaptersRead: chapters.read,
        chaptersTotal: chapters.total,
        date,
      };
    }),
  );
}
