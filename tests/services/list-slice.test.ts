import { describe, expect, it, vi } from 'vitest';
import type { ServiceResponse } from '../../src/services/cacheable';
import { readSlice } from '../../src/services/list-slice';

interface Title {
  malId: number;
}
const titles = (ids: number[]): Title[] => ids.map((malId) => ({ malId }));
const range = (from: number, to: number) => titles(Array.from({ length: to - from + 1 }, (_, index) => from + index));
/** The even ids from `2 * from` to `2 * to`. */
const evens = (from: number, to: number) => range(from, to).map(({ malId }) => ({ malId: malId * 2 }));

/** A list of `length` titles, 1 first, served in pages of 50 like MyAnimeList's. */
function list(length: number, meta: Record<number, Partial<ServiceResponse<Title[]>>> = {}) {
  return vi.fn(async (page: number): Promise<ServiceResponse<Title[]>> => {
    const from = (page - 1) * 50;
    return {
      data: range(from + 1, Math.min(from + 50, Math.max(from, length))),
      cached: true,
      stale: false,
      refreshFailed: false,
      fetchedAt: '2026-12-24T12:00:00.000Z',
      ttlSeconds: 21_600,
      ...meta[page],
    };
  });
}
const pages = (read: ReturnType<typeof list>) => read.mock.calls.map(([page]) => page);

describe('readSlice without a limit', () => {
  it('reads the page asked for and answers what it says', async () => {
    const read = list(120, { 2: { cached: false, fetchedAt: '2026-12-24T13:00:00.000Z' } });

    expect(await readSlice({ page: 2, pageSize: 50 }, read)).toEqual({
      data: range(51, 100),
      cached: false,
      stale: false,
      refreshFailed: false,
      fetchedAt: '2026-12-24T13:00:00.000Z',
      ttlSeconds: 21_600,
      perPage: 50,
      hasNextPage: true,
      size: { entries: 100, exact: false },
    });
    expect(pages(read)).toEqual([2]);
  });

  it('leaves the page as it is', async () => {
    const read = async () => ({ ...(await list(500)(1)), data: titles([7, 7, 8]) });

    expect((await readSlice({ page: 1, pageSize: 50 }, read)).data).toEqual(titles([7, 7, 8]));
  });

  it('says there is no next page after a short one', async () => {
    expect(await readSlice({ page: 3, pageSize: 50 }, list(120))).toMatchObject({
      data: range(101, 120),
      hasNextPage: false,
    });
  });
});

describe('readSlice with a limit', () => {
  it.each([
    ['the first half of a page', 1, 25, range(1, 25), [1], true],
    ['the second half of the same page', 2, 25, range(26, 50), [1], true],
    ['the next page', 3, 25, range(51, 75), [2], true],
    ['a window over two pages', 3, 20, range(41, 60), [1, 2], true],
    ['the last entries', 5, 25, range(101, 120), [3], false],
    ['a window that ends with the list', 6, 20, range(101, 120), [3], false],
    ['nothing past the end', 7, 25, [], [4], false],
    ['one entry', 1, 1, titles([1]), [1], true],
  ])('answers %s', async (_name, page, limit, data, read, hasNextPage) => {
    const readPage = list(120);

    expect(await readSlice({ page, limit, pageSize: 50 }, readPage)).toMatchObject({
      data,
      perPage: limit,
      hasNextPage,
    });
    expect(pages(readPage)).toEqual(read);
  });

  it('is as old as the older of the two pages, and as stale as the worse', async () => {
    const read = list(120, {
      1: { fetchedAt: '2026-12-24T09:00:00.000Z', stale: true },
      2: { cached: false, refreshFailed: true },
    });

    expect(await readSlice({ page: 3, limit: 20, pageSize: 50 }, read)).toMatchObject({
      cached: false,
      stale: true,
      refreshFailed: true,
      fetchedAt: '2026-12-24T09:00:00.000Z',
    });
  });
});

describe('readSlice with entries left out', () => {
  const even = ({ malId }: Title) => malId % 2 === 0;

  it('keeps the order of the list and fills the page from the ones after', async () => {
    const read = list(500);

    const first = await readSlice({ page: 1, limit: 25, pageSize: 50 }, read, { keep: even, maxPages: 4 });
    const third = await readSlice({ page: 3, limit: 25, pageSize: 50 }, read, { keep: even, maxPages: 4 });

    expect(first).toMatchObject({ data: evens(1, 25), hasNextPage: true });
    expect(third).toMatchObject({ data: evens(51, 75), hasNextPage: true });
    expect(first).not.toHaveProperty('truncatedAt');
    expect(pages(read)).toEqual([1, 1, 2, 3]);
  });

  it('stops at the most pages, and says where', async () => {
    const read = list(500);

    expect(await readSlice({ page: 4, limit: 25, pageSize: 50 }, read, { keep: even, maxPages: 4 })).toMatchObject({
      data: evens(76, 100),
      hasNextPage: false,
      truncatedAt: 200,
    });
    expect(pages(read)).toEqual([1, 2, 3, 4]);
  });

  it('reads several pages at once after the first, and no more than five', async () => {
    let open = 0;
    const together: number[] = [];
    const slow = vi.fn(async (page: number) => {
      open += 1;
      await new Promise((resolve) => setTimeout(resolve, 1));
      together.push(open);
      open -= 1;
      return list(2_000)(page);
    });

    // One entry in fifty is kept, so a page of 10 needs ten pages.
    const answer = await readSlice({ page: 1, limit: 10, pageSize: 50 }, slow, {
      keep: ({ malId }) => malId % 50 === 1,
      maxPages: 15,
    });

    expect(answer.data).toEqual(titles([1, 51, 101, 151, 201, 251, 301, 351, 401, 451]));
    expect(pages(slow)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(Math.max(...together)).toBe(5);
  });

  it('fails when a page it needs fails, and not for one past the end of the answer', async () => {
    const failing = (bad: number) =>
      vi.fn(async (page: number) => {
        if (page === bad) throw new Error(`page ${page}`);
        // Two entries in the first page and all of the second: the first page alone asks for five more.
        return page === 1 ? { ...(await list(500)(1)), data: titles([...Array(48).fill(1), 2, 4]) } : list(500)(page);
      });
    const slice = { page: 1, limit: 20, pageSize: 50 };

    await expect(readSlice(slice, failing(2), { keep: even, maxPages: 15 })).rejects.toThrow('page 2');
    expect((await readSlice(slice, failing(4), { keep: even, maxPages: 15 })).data).toHaveLength(20);
  });

  it('does not say so when the list ended first', async () => {
    const answer = await readSlice({ page: 2, pageSize: 50 }, list(120), { keep: even, maxPages: 4 });

    expect(answer).toMatchObject({ data: evens(51, 60), hasNextPage: false });
    expect(answer).not.toHaveProperty('truncatedAt');
  });

  it('reads one page, not all of them, for a page out of reach', async () => {
    const read = list(500);

    expect(await readSlice({ page: 1000, limit: 25, pageSize: 50 }, read, { keep: even, maxPages: 4 })).toMatchObject({
      data: [],
      hasNextPage: false,
      truncatedAt: 200,
    });
    expect(pages(read)).toEqual([1]);
  });
});

describe('readSlice with a title that moved between two pages', () => {
  // Page 1 was read when 50 was the last on it, page 2 after 50 had gone down one place.
  const moved = () =>
    vi.fn(async (page: number) =>
      page === 2 ? { ...(await list(500)(2)), data: [...titles([50]), ...range(52, 100)] } : list(500)(page),
    );

  it('answers it once and fills the place, with entries left out', async () => {
    const from40 = { keep: ({ malId }: Title) => malId >= 40, maxPages: 5 };

    expect(await readSlice({ page: 1, limit: 20, pageSize: 50 }, moved(), from40)).toMatchObject({
      data: [...range(40, 50), ...range(52, 60)],
      hasNextPage: true,
    });
    expect((await readSlice({ page: 2, limit: 20, pageSize: 50 }, moved(), from40)).data).toEqual(range(61, 80));
  });

  it('answers it once and leaves the next pages where they were, with a limit alone', async () => {
    expect(await readSlice({ page: 2, limit: 30, pageSize: 50 }, moved())).toMatchObject({
      data: [...range(31, 50), ...range(52, 60)],
      perPage: 30,
      hasNextPage: true,
    });
    expect((await readSlice({ page: 3, limit: 30, pageSize: 50 }, moved())).data).toEqual(range(61, 90));
  });
});

describe('readSlice with an end of its own', () => {
  const upTo = (last: number) => ({ until: ({ malId }: Title) => malId <= last });

  it('starts at the page asked for, not at the first', async () => {
    const read = list(500);

    expect(await readSlice({ page: 7, limit: 25, pageSize: 50 }, read, upTo(170))).toMatchObject({
      data: range(151, 170),
      hasNextPage: false,
    });
    expect(pages(read)).toEqual([4]);
  });

  it('has a next page while the end was not seen', async () => {
    expect(await readSlice({ page: 1, limit: 25, pageSize: 50 }, list(500), upTo(26))).toMatchObject({
      data: range(1, 25),
      hasNextPage: true,
    });
    expect(await readSlice({ page: 1, limit: 25, pageSize: 50 }, list(500), upTo(25))).toMatchObject({
      hasNextPage: false,
    });
  });

  it('answers nothing past its end', async () => {
    expect(await readSlice({ page: 9, limit: 25, pageSize: 50 }, list(500), upTo(170))).toMatchObject({
      data: [],
      hasNextPage: false,
    });
  });
});
