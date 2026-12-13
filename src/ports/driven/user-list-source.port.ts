import type { MediaType } from '../../domain/list-entry';
import type { SourceResult } from './catalog-source.port';

/**
 * Every entry of one user's list, as the official API sent them, page after page. The items stay raw
 * here for the same reason `CatalogSource` hands back HTML: mapping them to the domain is the
 * parser's job, and a service can then refuse a list without the adapter knowing why.
 */
export interface UserListPages {
  items: unknown[];
  /** How many pages were read to collect `items`. */
  pages: number;
  /** The last page read still pointed to another one: the list holds more than `maxEntries`. */
  truncated: boolean;
}

/**
 * The user-list conversation: one user's whole anime or manga list, from a source that serves it as
 * data rather than as a page. `MalApiClient` (MyAnimeList's official API v2) is the one adapter;
 * `UserService` only has one when the Worker is given a client id, and reads the list pages through
 * `CatalogSource` otherwise or when this source fails.
 *
 * `not_found` and `private` carry the same meaning as on `CatalogSource`: the user does not exist, or
 * the list is not public. `maxEntries` bounds one refresh; the adapter stops there and says so with
 * `truncated` instead of storing a prefix as if it were the list.
 */
export interface UserListSource {
  getUserList(username: string, mediaType: MediaType, maxEntries: number): Promise<SourceResult<UserListPages>>;
}
