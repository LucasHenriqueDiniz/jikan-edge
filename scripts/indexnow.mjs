/**
 * Tells IndexNow which pages of the site are new or changed, so that Bing reads them again soon. Bing
 * and the engines that share its list take part; Google does not.
 *
 *   node scripts/indexnow.mjs <state.json>            # prints the pages
 *   node scripts/indexnow.mjs <state.json> --submit   # sends them, then writes the state
 *
 * The pages are the ones of the live sitemap, read as they are served, so a change is announced only once
 * deployed. The state has a hash of every page announced so far. The dates of the sitemap are not used:
 * they are written by hand, have no hour, and the changelog has none. With no state every page goes.
 * .github/workflows/indexnow.yml runs this once a day and keeps the state; a run that fails writes none,
 * and the next one sends what it missed.
 *
 * The key is not a secret: the site serves it at /<key>.txt, which is how an engine checks that who
 * announces the page is who publishes it.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ORIGIN = 'https://jikan.lucashdo.com';
const SITEMAP = `${ORIGIN}/sitemap.xml`;
const KEY = 'd995ea79e4677fc3db6fa79d512c346c';
const KEY_URL = `${ORIGIN}/${KEY}.txt`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const TIMEOUT_MS = 30_000;

async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`GET ${url}: ${response.status}`);
  return response.text();
}

/** Each page of a sitemap with the hash of what it serves now. */
async function pagesOf(url) {
  const pages = [...(await read(url)).matchAll(/<loc>\s*([^<\s]+)/g)].map(([, page]) => page);
  if (pages.length === 0) throw new Error(`${url} lists no page.`);
  const hash = async (page) =>
    createHash('sha256')
      .update(await read(page))
      .digest('hex');
  return Object.fromEntries(await Promise.all(pages.map(async (page) => [page, await hash(page)])));
}

const [statePath, flag] = process.argv.slice(2);
if (!statePath || (flag !== undefined && flag !== '--submit'))
  throw new Error('usage: indexnow.mjs <state.json> [--submit]');

const live = await pagesOf(SITEMAP);
const announced = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
const urlList = Object.keys(live).filter((url) => announced[url] !== live[url]);
console.log([`${Object.keys(live).length} pages in the sitemap, ${urlList.length} to announce`, ...urlList].join('\n'));

if (flag === '--submit') {
  if (urlList.length > 0) {
    if ((await read(KEY_URL)).trim() !== KEY) throw new Error(`${KEY_URL} does not serve the key.`);
    const sent = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(ORIGIN).host, key: KEY, keyLocation: KEY_URL, urlList }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!sent.ok) throw new Error(`IndexNow answered ${sent.status}: ${await sent.text()}`);
    console.log(`Sent: HTTP ${sent.status}${sent.status === 202 ? ', key check pending' : ''}`);
  }
  // A page missing today stays, so that one bad answer of the site does not announce it all over again.
  writeFileSync(statePath, JSON.stringify({ ...announced, ...live }));
}
