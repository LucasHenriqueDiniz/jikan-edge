import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import app from '../../src/app';
import type { AnimeDetail } from '../../src/domain/anime';
import { AnimeRepository } from '../../src/repositories/anime.repository';
import { sqliteD1 } from '../helpers/sqlite-d1';

const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`, 'utf8');
/** A saved page, with the markers its excerpt may have lost and the length a page has at least. */
export const page = (name: string, marker = '') =>
  `<html><head><title>- MyAnimeList.net</title></head><body>${marker}${fixture(name)}${' '.repeat(600)}</body></html>`;

export interface Row {
  id: number;
  title?: string;
  type?: string;
  score?: number | null;
  members?: number;
}
export const rows = (count: number, make: (id: number) => Partial<Row> = () => ({})): Row[] =>
  Array.from({ length: count }, (_, index) => ({ id: index + 1, ...make(index + 1) }));

const PAGE = 50;
const pageAt = (url: URL, name: string) => Number(url.searchParams.get(name) ?? 0) / PAGE + 1;
const pager = (page: number, last: number) =>
  last === 1
    ? ''
    : `<span class="bgColor1" style="padding: 2px;">${Array.from({ length: Math.min(last, 20) }, (_, at) =>
        at + 1 === page ? `[${page}]` : `<a href="?show=${at * PAGE}">${at + 1}</a>`,
      ).join(' ')}</span>`;

/** MyAnimeList's search over these rows, in pages of 50 with its pager. */
export function searchPage(media: 'anime' | 'manga', all: Row[], url: URL): string | null {
  const at = pageAt(url, 'show');
  const part = all.slice((at - 1) * PAGE, at * PAGE);
  if (part.length === 0) return null;
  const cell = (value: unknown) => `<td class="borderClass ac bgColor0" width="45">${value ?? '-'}</td>`;
  const head = ['Type', media === 'anime' ? 'Eps.' : 'Vol.', 'Score', 'Members']
    .map((name) => `<td class="borderClass bgColor1 ac fw-b">${name}</td>`)
    .join('');
  const body = part.map(
    (row) => `<tr><td><a href="https://myanimelist.net/${media}/${row.id}/Title" id="sarea${row.id}">
      <img data-src="https://cdn.myanimelist.net/images/${media}/1/${row.id}.jpg"></a><strong>${row.title ?? `Title ${row.id}`}</strong>
      <div class="pt4">A synopsis.</div></td>${cell(row.type ?? (media === 'anime' ? 'TV' : 'Manga'))}${cell(12)}${cell(
        row.score === null ? 'N/A' : (row.score ?? 7.5),
      )}${cell(row.members ?? 1000)}</tr>`,
  );
  const name = media === 'anime' ? 'Anime' : 'Manga';
  return `<html><head><title>Search ${name} - MyAnimeList.net</title></head><body>${pager(at, Math.ceil(all.length / PAGE))}
    <table><tr>${head}</tr>${body.join('')}</table>${' '.repeat(600)}</body></html>`;
}

/** MyAnimeList's ranking over these rows. */
export function rankingPage(media: 'anime' | 'manga', all: Row[], url: URL): string | null {
  const from = Number(url.searchParams.get('limit') ?? 0);
  const part = all.slice(from, from + PAGE);
  if (part.length === 0) return null;
  const line = url.searchParams.get('type') === 'favorite' ? 'favorites' : 'members';
  const body = part.map(
    (
      row,
      index,
    ) => `<tr class="ranking-list"><td><span class="top-anime-rank-text rank1">${from + index + 1}</span></td><td>
      <a href="https://myanimelist.net/${media}/${row.id}/Title"><img alt="${name(media)}: ${row.title ?? `Title ${row.id}`}" data-src="https://cdn.myanimelist.net/images/${media}/1/${row.id}.jpg"></a>
      <div class="information di-ib mt4"> ${row.type ?? 'TV'} (12 eps)<br> Apr 1998 - Apr 1999<br> ${row.members ?? 1000} ${line} </div></td>
      <td><span class="text on score-label score-8">${row.score ?? 8.5}</span></td></tr>`,
  );
  return `<html><head><title>Top - MyAnimeList.net</title></head><body><table>${body.join('')}</table>${' '.repeat(600)}</body></html>`;
}
const name = (media: string) => (media === 'anime' ? 'Anime' : 'Manga');

export function charactersPage(all: Row[], url: URL): string | null {
  const at = pageAt(url, 'show');
  const part = all.slice((at - 1) * PAGE, at * PAGE);
  if (part.length === 0) return null;
  const body = part.map(
    (row) =>
      `<tr><td><img data-src="https://cdn.myanimelist.net/images/characters/1/${row.id}.jpg"></td><td><a href="https://myanimelist.net/character/${row.id}/Name">${row.title ?? `Name ${row.id}`}</a></td></tr>`,
  );
  return `<html><head><title>- MyAnimeList.net</title></head><body>Search Results ${pager(at, Math.ceil(all.length / PAGE))}<table>${body.join('')}</table>${' '.repeat(600)}</body></html>`;
}

/** Answers every request to MyAnimeList with `serve`, where null is its 404, and keeps the addresses asked for. */
export function fakeMal(serve: (url: URL) => string | null): string[] {
  const asked: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    asked.push(String(input));
    const body = serve(new URL(String(input)));
    return new Response(body ?? 'not found', {
      status: body === null ? 404 : 200,
      headers: { 'content-type': 'text/html' },
    });
  });
  return asked;
}

export interface Listed {
  pagination: {
    last_visible_page: number;
    has_next_page: boolean;
    current_page: number;
    items: { count: number; total: number; per_page: number };
  };
  // biome-ignore lint/suspicious/noExplicitAny: the shape is what these tests check, against the schema.
  data: any;
}

/** The whole app over one database, so what a request stores is there for the next one. */
export function instance() {
  const DB = sqliteD1();
  const get = async (path: string, headers: Record<string, string> = {}) => {
    const response = await app.request(`http://localhost${path}`, { headers }, { DB });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      text,
      body: (text ? JSON.parse(text) : null) as Listed,
    };
  };
  return { DB, get };
}

export const ref = (malId: number, name: string) => ({
  malId,
  name,
  url: `https://myanimelist.net/anime/genre/${malId}/x`,
});

/** An anime as its page stores it. */
export function storedAnime(malId: number, over: Partial<AnimeDetail> = {}): AnimeDetail {
  const imageUrl = `https://cdn.myanimelist.net/images/anime/1/${malId}.jpg`;
  return {
    malId,
    url: `https://myanimelist.net/anime/${malId}/Title`,
    title: `Title ${malId}`,
    titleEnglish: null,
    titleJapanese: 'タイトル',
    titleSynonyms: ['Other'],
    imageUrl,
    images: { small: null, medium: imageUrl, large: null },
    trailer: { youtubeId: null, url: null, embedUrl: null },
    synopsis: 'Stored.',
    background: null,
    type: 'TV',
    episodes: 24,
    status: 'Finished Airing',
    airing: false,
    aired: { from: '1998-04-03', to: null, string: 'Apr 3, 1998 to ?' },
    season: 'spring',
    year: 1998,
    broadcast: { day: 'Saturdays', time: '01:00', timezone: 'JST', string: 'Saturdays at 01:00 (JST)' },
    studios: [ref(14, 'Sunrise')],
    producers: [],
    licensors: [],
    genres: [ref(1, 'Action')],
    themes: [],
    demographics: [],
    duration: '24 min. per ep.',
    rating: 'R - 17+ (violence & profanity)',
    score: 8,
    scoredBy: 100,
    rank: 49,
    popularity: 43,
    members: 500,
    favorites: 7,
    source: 'Original',
    relations: [],
    externalLinks: [],
    streaming: [],
    fetchedAt: '2026-12-29T00:00:00.000Z',
    ...over,
  };
}
export const storeAnime = (DB: D1Database, detail: AnimeDetail, version = 'anime-html-v3') =>
  new AnimeRepository(DB).put(detail, detail.fetchedAt, version);
