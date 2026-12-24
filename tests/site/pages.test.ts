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
  it('are the seven that are known', () => {
    expect(pages.sort()).toEqual([
      '404.html',
      'changelog.html',
      'docs.html',
      'examples.html',
      'index.html',
      'privacy.html',
      'status.html',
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
      // Answered by the Worker or by site/_redirects, not by a file.
      if (path === '' || path === 'support' || path === 'health' || path.startsWith('v1/')) return false;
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

  it('name the donation page in one place, site/_redirects', () => {
    const files = [...pages, 'site.js', 'site.css', 'llms.txt'];
    expect(files.filter((name) => /lucashdo\.com\/(?:doar|donate)|ko-fi|buymeacoffee/i.test(read(name)))).toEqual([]);
    expect(read('_redirects')).toMatch(/^\/support https:\/\/lucashdo\.com\/donate\/jikan 302$/m);
  });

  it('load nothing from a font or script host', () => {
    expect(pages.filter((name) => /googleapis|gstatic|<script[^>]+src="https?:/.test(read(name)))).toEqual([]);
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
