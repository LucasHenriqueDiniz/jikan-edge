import type { ListPage } from '../domain/pagination';
import { ParserError } from './html';

// The link each list prints to its next page, and only while there is one. Checked on 2026-12-22:
// episode videos on the first, second, last (28th) and a page past the end of One Piece; news on the
// first, second and past the end, and on lists of one page; user updates on a first and a second page
// with more behind them and on a list of one page; promos on the first two pages.
const NEXT_PAGE_LINK = {
  // By number: its pager also links the last page, from every page before it.
  episodeVideos: (page: number) => `/video?p=${page + 1}"`,
  promos: (page: number) => `/watch/promotion?p=${page + 1}"`,
  news: () => '>More News</a>',
  userUpdates: () => '>Next Page</a>',
};

/**
 * One page of a list, with `hasNextPage` read from the page itself instead of guessed from its size.
 * A page with another behind it has rows, so finding none means MAL changed its markup: that is an
 * error, not an empty list to cache over the good one.
 */
export function listPage<T>(html: string, list: keyof typeof NEXT_PAGE_LINK, page: number, items: T[]): ListPage<T> {
  const hasNextPage = html.includes(NEXT_PAGE_LINK[list](page));
  if (hasNextPage && items.length === 0) throw new ParserError('empty_page_before_the_last');
  return { items, hasNextPage };
}
