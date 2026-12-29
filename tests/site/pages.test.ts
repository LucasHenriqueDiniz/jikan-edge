import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The pages are written by hand and share a header, a footer and a stylesheet with no build step to
// keep them equal. These checks are what notices when one of them is edited alone.
const SITE = join(import.meta.dirname, '../../site');
const read = (name: string) => readFileSync(join(SITE, name), 'utf8').replaceAll('\r\n', '\n');
const pages = readdirSync(SITE).filter((name) => name.endsWith('.html'));
const part = (html: string, tag: string) => html.match(new RegExp(`<${tag} class="[^"]*"[\\s\\S]*?</${tag}>`))?.[0];
const withoutCurrent = (html = '') => html.replaceAll(' aria-current="page"', '');

describe('the pages of the site', () => {
  it('are the nine that are known', () => {
    expect(pages.sort()).toEqual([
      '404.html',
      'changelog.html',
      'docs.html',
      'examples.html',
      'index.html',
      'jikan-api-alternative.html',
      'privacy.html',
      'status.html',
      'support.html',
    ]);
  });

  it.each(pages)('%s has the shared header, footer and files', (name) => {
    const html = read(name);
    const home = read('index.html');
    expect(part(home, 'header')).toBeTruthy();
    expect(withoutCurrent(part(html, 'header'))).toBe(withoutCurrent(part(home, 'header')));
    expect(part(home, 'footer')).toContain('unofficial service');
    expect(part(html, 'footer')).toBe(part(home, 'footer'));
    expect(html.match(/<link rel="stylesheet"[^>]*>/g)).toEqual(['<link rel="stylesheet" href="/site.css">']);
    expect(html.match(/<script[^>]+src=[^>]*>/g)).toEqual(['<script src="/site.js" defer>']);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it.each(pages)('%s links only to pages and files that exist', (name) => {
    const targets = [...read(name).matchAll(/(?:href|src)="\/([^"#?]*)/g)].map((match) => match[1] ?? '');
    const missing = targets.filter((path) => {
      // Answered by the Worker, not by a file.
      if (path === '' || path === 'health' || path.startsWith('v1/')) return false;
      return !existsSync(join(SITE, path)) && !existsSync(join(SITE, `${path}.html`));
    });
    expect(missing).toEqual([]);
  });

  it.each(pages)('%s links only to sections that exist', (name) => {
    const targets = [...read(name).matchAll(/href="(?:\/([\w-]*))?#([^"]+)"/g)];
    const missing = targets.filter(([, page, id]) => {
      const file = page === undefined ? name : `${page || 'index'}.html`;
      return !read(file).includes(`id="${id}"`);
    });
    expect(missing.map(([href]) => href)).toEqual([]);
  });

  it('name the donation pages in one place, support.html', () => {
    const files = [...pages, 'site.js', 'site.css', 'llms.txt'];
    expect(files.filter((name) => /lucashdo\.com\/(?:doar|donate)|ko-fi|buymeacoffee/i.test(read(name)))).toEqual([
      'support.html',
    ]);
    // A redirect is answered before the page of the same name.
    expect(existsSync(join(SITE, '_redirects'))).toBe(false);
  });

  it.each(['support.html', 'index.html', 'examples.html'])(
    '%s draws a can for every two days of the full machine',
    (name) => {
      const [, can, full] = read('site.js').match(/var CAN = (\d+), DOLLAR = \d+, FULL = (\d+)/) ?? [];
      expect(read(name).match(/<g class="can"/g)).toHaveLength(Number(full) / Number(can));
    },
  );

  it('are in the sitemap, except the 404', () => {
    const listed = [...read('sitemap.xml').matchAll(/<loc>https:\/\/jikan\.lucashdo\.com\/(.*)<\/loc>/g)];
    expect(listed.map(([, path]) => `${path || 'index'}.html`).sort()).toEqual(
      pages.filter((name) => name !== '404.html'),
    );
  });

  it('load nothing from a font or script host', () => {
    expect(pages.filter((name) => /googleapis|gstatic|<script[^>]+src="https?:/.test(read(name)))).toEqual([]);
  });

  it.each(['support.html', 'examples.html'])('%s has half a price tag for each dollar of the full machine', (name) => {
    const [, dollar, full] = read('site.js').match(/DOLLAR = (\d+), FULL = (\d+)/) ?? [];
    expect(read(name).match(/<g class="dollar"/g)).toHaveLength(Number(full) / Number(dollar));
  });

  it('says next to each amount the days it buys, with $5 chosen', () => {
    const [, dollar, full] = read('site.js').match(/DOLLAR = (\d+), FULL = (\d+)/) ?? [];
    const amounts = [...read('support.html').matchAll(/value="(\d+)"( checked)?><b>\$(\d+)<\/b> ([^<]+)</g)];
    expect(amounts.map(([, value, checked, price, buys]) => [value, price, buys, Boolean(checked)])).toEqual(
      ['1', '5', '10'].map((n) => {
        const days = Number(n) * Number(dollar);
        return [n, n, days === Number(full) ? 'a month' : `${days} days`, n === '5'];
      }),
    );
  });

  it('has a lamp letter for all that the board of the support page says, and room for it', () => {
    const letters = Object.fromEntries(
      [
        ...(read('support.html').match(/const LETTERS = \{(.*)\};/)?.[1] ?? '').matchAll(
          /'?([^\s',])'?: '([0-9a-f]+)'/g,
        ),
      ].map(([, letter, bytes = '']) => [letter, bytes.length / 2]),
    );
    const months = Array.from({ length: 12 }, (_, i) =>
      new Date(Date.UTC(2027, i, 15)).toLocaleDateString('en-GB', { month: 'long' }).slice(0, 3).toUpperCase(),
    );
    const said = [
      ...['OPEN 24H', 'INSERT COIN', '- - -', '1 DAY LEFT', '365 DAYS PAID', '$9.99 OF $10'],
      ...months.flatMap((month) => [`${month} $0 OF $10`, `${month} $9 OF $10`, `${month} GOAL MET`]),
    ];
    // A letter is followed by one dark column, and a space is two. The board has 75.
    const columns = (text: string) =>
      [...text].reduce((sum, letter) => sum + (letter === ' ' ? 2 : letters[letter] + 1), 0);
    expect(said.filter((text) => !(columns(text) <= 76))).toEqual([]);
  });
});

describe('the page about the end of the public Jikan API', () => {
  type Schema = { properties?: Record<string, Schema>; items?: Schema; anyOf?: Schema[]; $ref?: string };
  const spec = JSON.parse(read('openapi.json')) as {
    paths: Record<string, { get: { responses: Record<string, { content: Record<string, { schema: Schema }> }> } }>;
    components: { schemas: Record<string, Schema> };
  };
  const has = (schema: Schema | undefined, path: string[]): boolean => {
    if (!schema) return false;
    if (schema.$ref) return has(spec.components.schemas[schema.$ref.split('/').pop() ?? ''], path);
    if (schema.anyOf) return schema.anyOf.some((option) => has(option, path));
    if (schema.items) return has(schema.items, path);
    const [first, ...rest] = path;
    return first === undefined || has(schema.properties?.[first], rest);
  };
  // Each card is a call: its new address, and a table with the fields of both sides.
  const cards = read('jikan-api-alternative.html').replaceAll('<wbr>', '').split('<div class="call"').slice(1);
  const calls = cards.map((card) => ({
    address: card.match(/<p class="hop"><s>\/v4([^<]*)<\/s><a href="\/v1([^"]*)">\/v1([^<]*)<\/a>/)?.slice(1) ?? [],
    fields: [...card.matchAll(/<\/td><td>(.*)<\/td><\/tr>/g)].flatMap(([, cell = '']) =>
      [...cell.matchAll(/<code>([\w.[\]]+)<\/code>/g)].map(([, field = '']) => field.replaceAll('[]', '')),
    ),
  }));

  it('has the same path on both sides of each call', () => {
    expect(calls).toHaveLength(8);
    for (const { address } of calls) expect(new Set(address).size).toBe(1);
  });

  it('names only fields that the new route answers', () => {
    const missing = calls.flatMap(({ address: [path = ''], fields }) => {
      const asked = `/v1${path.replace(/\?.*/, '')}`.split('/');
      const route = Object.keys(spec.paths).find((known) => {
        const parts = known.split('/');
        return parts.length === asked.length && parts.every((part, i) => part.startsWith('{') || part === asked[i]);
      });
      const schema = spec.paths[route ?? '']?.get.responses['200']?.content['application/json']?.schema;
      return fields.filter((field) => !has(schema, ['data', ...field.split('.')])).map((field) => `${path}: ${field}`);
    });
    expect(missing).toEqual([]);
    expect(calls.flatMap(({ fields }) => fields).length).toBeGreaterThan(20);
  });
});

describe('the route list of the docs', () => {
  const documented = [...read('docs.html').matchAll(/<code class="path"[^>]*>([\s\S]*?)<\/code>/g)].map((match) =>
    (match[1] ?? '')
      .replace(/<[^>]+>/g, '')
      .replace(/^GET\s+/, '')
      .replace(/\?.*$/, '')
      .replace(/:\w+/g, '{}')
      .trim(),
  );
  const contract = Object.keys((JSON.parse(read('openapi.json')) as { paths: object }).paths).map((path) =>
    path.replace(/\{\w+\}/g, '{}'),
  );

  it('has every route of openapi.json and nothing else', () => {
    expect([...new Set(documented)].sort()).toEqual([...new Set(contract)].sort());
  });

  it('is as long as the pages say', () => {
    const routes = contract.filter((path) => path.startsWith('/v1/')).length;
    for (const name of ['index.html', 'docs.html', 'examples.html'])
      expect(read(name).replace(/<[^>]+>/g, '')).toMatch(new RegExp(`\\b${routes} (?:GET )?routes`));
    expect(read('index.html')).toContain(`<b>${routes}</b> routes`);
  });
});
