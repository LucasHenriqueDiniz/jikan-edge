import type { AnimeDetail } from '../domain/anime';
import {
  CATALOGUE_BLOCK,
  CATALOGUE_COUNT_KEY,
  CATALOGUE_COUNT_VERSION,
  CATALOGUE_KINDS,
  type CatalogueCount,
  type CatalogueKind,
} from '../domain/catalogue';
import type { CharacterDetail } from '../domain/character';
import { ServiceError } from '../domain/errors';
import type { MangaDetail } from '../domain/manga';
import type { PersonDetail } from '../domain/person';
import type { ProducerDetail } from '../domain/producer';
import type { CatalogStore } from '../ports/driven/catalog-store.port';

interface Stored {
  anime: AnimeDetail;
  manga: MangaDetail;
  characters: CharacterDetail;
  people: PersonDetail;
  producers: ProducerDetail;
}

export interface CataloguePage<T> {
  data: T[];
  hasNextPage: boolean;
  size: { entries: number; exact: boolean };
}

/**
 * How far the list goes while nothing says where an entry is: every row before the page is read to find it.
 * Production has the count. A new instance does not until its first night, nor does one with no cron.
 */
export const UNCOUNTED_REACH = 10_000;

// Hentai and Erotica. A title rated "Rx" has the first one, and the rating is read as well.
export const ADULT_GENRES = [12, 49];
const KIDS_DEMOGRAPHIC = 15;

export function isAdult({ rating, genres }: { rating: string | null; genres: number[] }): boolean {
  return (rating?.startsWith('Rx') ?? false) || genres.some((genre) => ADULT_GENRES.includes(genre));
}

/** Every stored entry of a kind, by id. Nothing here asks MyAnimeList. */
export class CatalogueService {
  constructor(private readonly store: CatalogStore) {}

  /** The stored detail of each of these ids. The ones that are not stored are left out. */
  async sheets<K extends keyof Stored>(kind: K, malIds: number[]): Promise<Map<number, Stored[K]>> {
    if (malIds.length === 0) return new Map();
    const stored = (await this.store[kind].getMany(malIds)) as Stored[K][];
    return new Map(stored.map((detail) => [detail.malId, detail]));
  }

  /** Of these anime, the ones stored here that are not for adults, or not for children. */
  async suitable(malIds: number[], { sfw, kids }: { sfw: boolean; kids?: boolean }): Promise<Set<number>> {
    if (malIds.length === 0) return new Set();
    const audiences = await this.store.anime.audiences(malIds);
    const fits = audiences.filter(
      (title) => (!sfw || !isAdult(title)) && (kids === undefined || title.genres.includes(KIDS_DEMOGRAPHIC) === kids),
    );
    return new Set(fits.map((title) => title.malId));
  }

  async list<K extends CatalogueKind>(kind: K, page: number, limit: number): Promise<CataloguePage<Stored[K]>> {
    const start = (page - 1) * limit;
    const blocks = (await this.store.catalogLists.get<CatalogueCount>(CATALOGUE_COUNT_KEY))?.blocks[kind];
    if (!blocks && start + limit > UNCOUNTED_REACH)
      throw new ServiceError(
        'INVALID_PAGE',
        400,
        `This list goes to its first ${UNCOUNTED_REACH} entries until they are counted, once a day.`,
      );
    const { after, skip } = blocks ? placeOf(start, blocks) : { after: 0, skip: start };
    // One more than asked, which is what says whether there is another page. Past the counted entries there are
    // only the ones stored since, and a page far beyond them is not worth a read.
    const rows =
      skip > UNCOUNTED_REACH ? [] : ((await this.store.catalogue.list(kind, after, skip, limit + 1)) as Stored[K][]);
    const seen = rows.length === 0 ? 0 : start + rows.length;
    const counted = blocks?.reduce((sum, entries) => sum + entries, 0) ?? 0;
    return {
      data: rows.slice(0, limit),
      hasNextPage: rows.length > limit,
      size: { entries: Math.max(seen, counted), exact: blocks !== undefined || (seen > 0 && rows.length <= limit) },
    };
  }
}

/** The block the place is in, as the id before it, and how many entries of that block come first. */
function placeOf(start: number, blocks: number[]): { after: number; skip: number } {
  let skip = start;
  let block = 0;
  while (block < blocks.length - 1 && skip >= blocks[block]) {
    skip -= blocks[block];
    block += 1;
  }
  return { after: block * CATALOGUE_BLOCK, skip };
}

/**
 * How the count is paced, like the producer census: D1 answers one query at a time, and the pause lets the
 * live requests through. A read that takes `slowMs` says the database is busy, and ends the run.
 */
export const COUNT_POLICY = {
  idsPerRead: 3 * CATALOGUE_BLOCK,
  pauseMs: 300,
  slowMs: 2_000,
  totalMs: 5 * 60_000,
  // The cron comes every six hours, and this runs in one of the four.
  everyMs: 20 * 3_600_000,
};

export interface CountReport {
  reads: number;
  entries: number;
  /** `recent`: the stored count is from today. `slow`: a read or the run took too long, and nothing was stored. */
  stoppedBy: 'done' | 'recent' | 'empty' | 'slow' | 'error';
  error?: string;
}

/** Counts the stored entries of each kind. All or nothing: what stops a run leaves the last count in place. */
export class CatalogueCountService {
  constructor(
    private readonly store: Pick<CatalogStore, 'catalogue' | 'catalogLists'>,
    private readonly policy = COUNT_POLICY,
    private readonly sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    private readonly now = () => Date.now(),
  ) {}

  async run(): Promise<CountReport> {
    const report: CountReport = { reads: 0, entries: 0, stoppedBy: 'done' };
    const startedAt = this.now();
    const blocks: CatalogueCount['blocks'] = { anime: [], manga: [], characters: [], people: [] };
    try {
      const last = await this.store.catalogLists.get<CatalogueCount>(CATALOGUE_COUNT_KEY);
      if (last && startedAt - Date.parse(last.countedAt) < this.policy.everyMs)
        return { ...report, stoppedBy: 'recent' };
      for (const kind of CATALOGUE_KINDS) {
        const top = await this.store.catalogue.topId(kind);
        blocks[kind] = new Array<number>(Math.ceil(top / CATALOGUE_BLOCK)).fill(0);
        for (let after = 0; after < top; after += this.policy.idsPerRead) {
          await this.sleep(this.policy.pauseMs);
          const askedAt = this.now();
          const upTo = after + this.policy.idsPerRead;
          for (const { block, entries } of await this.store.catalogue.countBetween(
            kind,
            after,
            upTo,
            CATALOGUE_BLOCK,
          )) {
            blocks[kind][block] = entries;
            report.entries += entries;
          }
          report.reads += 1;
          const at = this.now();
          if (at - askedAt > this.policy.slowMs || at - startedAt > this.policy.totalMs)
            return { ...report, stoppedBy: 'slow' };
        }
      }
      if (report.entries === 0) return { ...report, stoppedBy: 'empty' };
      const countedAt = new Date(startedAt).toISOString();
      await this.store.catalogLists.put(CATALOGUE_COUNT_KEY, { countedAt, blocks }, countedAt, CATALOGUE_COUNT_VERSION);
    } catch (error) {
      return { ...report, stoppedBy: 'error', error: error instanceof Error ? error.message : String(error) };
    }
    return report;
  }
}
