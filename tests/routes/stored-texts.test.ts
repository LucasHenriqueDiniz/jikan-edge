import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseReviews } from '../../src/parsers/reviews.parser';
import { fakeMal, instance } from '../v4/fake-mal';

// A row stored before 2026-12-29 is only rewritten when somebody opens that entry, so every answer cleans it
// (#105). The texts are the ones production had stored.
const STORED: Record<string, string> = JSON.parse(readFileSync('tests/fixtures/stored-texts-real.json', 'utf8'));
const starting = (name: string) => STORED[Object.keys(STORED).find((key) => key.startsWith(name)) ?? ''];
const LEFT_OVER = /<div$|&[a-z]+;/i;

const OLD = '2026-12-20T00:00:00.000Z';
const images = { small: null, medium: null, large: null };
const base = { url: null, imageUrl: null, images, favorites: 1, fetchedAt: OLD };
const character = {
  ...base,
  malId: 743,
  name: 'Name',
  nicknames: [],
  nameKanji: null,
  about: starting('character 743'),
};
const person = {
  ...base,
  ...{ malId: 492, name: 'Name', givenName: null, familyName: null, alternateNames: [] },
  ...{ birthday: null, birthDate: null, website: null, about: starting('person 492') },
};

afterEach(() => vi.restoreAllMocks());

/** An instance with these rows, whose cache ran out, while MyAnimeList is down. */
async function withRows() {
  fakeMal(() => null);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('down', { status: 503 }));
  const api = instance();
  const run = (sql: string, ...values: unknown[]) =>
    api.DB.prepare(sql)
      .bind(...values)
      .run();
  for (const [table, row] of [
    ['characters', character],
    ['people', person],
  ] as const)
    await run(
      `INSERT INTO ${table}(mal_id, name, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, ?, 'old')`,
      ...[row.malId, row.name, JSON.stringify(row), OLD],
    );
  const reviews = parseReviews(readFileSync('tests/fixtures/reviews/anime-valid.html', 'utf8')).map((review) => ({
    ...review,
    reviewText: starting('review'),
  }));
  const lists: [string, unknown][] = [
    ['user:someone:reviews', reviews],
    ['catalog:reviews:anime:page:1', reviews],
    ['catalog:anime:1:reviews:page:1', reviews],
    ['catalog:manga:2:reviews:page:1', reviews],
    ['catalog:character:743:full', { ...character, anime: [], manga: [], voices: [] }],
    ['catalog:person:492:full', { ...person, anime: [], manga: [], voices: [] }],
  ];
  for (const [key, payload] of lists)
    await run(
      "INSERT INTO catalog_lists(resource_key, payload_json, fetched_at, parser_version) VALUES (?, ?, ?, 'old')",
      ...[key, JSON.stringify(payload), OLD],
    );
  for (const key of ['character:743:detail', 'person:492:detail', ...lists.map(([key]) => key)])
    await run(
      `INSERT INTO cache_entries(resource_key, fetched_at, expires_at, parser_version, source_status) VALUES (?, ?, ?, 'old', 'success')`,
      ...[key, OLD, OLD],
    );
  return api;
}

describe('an answer made from an old row', () => {
  it.each([
    ['/v1/characters/743', 'about'],
    ['/v1/characters/743/full', 'about'],
    ['/v1/random/characters', 'about'],
    ['/v4/characters/743', 'about'],
    ['/v4/characters', 'about'],
    ['/v1/people/492', 'about'],
    ['/v1/people/492/full', 'about'],
    ['/v1/random/people', 'about'],
    ['/v4/people', 'about'],
    ['/v1/users/someone/reviews', 'reviewText'],
    ['/v4/users/someone/reviews', 'review'],
    ['/v1/reviews/anime', 'reviewText'],
    ['/v1/anime/1/reviews', 'reviewText'],
    ['/v1/manga/2/reviews', 'reviewText'],
  ])('has no HTML left at %s', async (path, field) => {
    const { get } = await withRows();
    const { status, body } = await get(path);
    expect(status).toBe(200);
    const text = [body.data].flat()[0][field];
    expect(text.length).toBeGreaterThan(500);
    expect(text).not.toMatch(LEFT_OVER);
  });
});
