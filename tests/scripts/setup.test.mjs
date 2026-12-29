import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_PATH,
  chooseDatabase,
  databaseEntry,
  PREVIEW_CONFIG_PATH,
  parseArgs,
  parseJsonOutput,
  patchConfigs,
  UPSTREAM,
} from '../../scripts/setup.mjs';

// Patching runs against the real config files, not a fixture: if one is ever reformatted so a pattern
// stops matching, this fails here rather than in a self-hoster's first command.
const COMMITTED = {
  config: readFileSync(CONFIG_PATH, 'utf8'),
  previewConfig: readFileSync(PREVIEW_CONFIG_PATH, 'utf8'),
};
const MINE = { id: '11111111-2222-3333-4444-555555555555', name: 'my-db' };
const TEST_DB = { id: '22222222-2222-3333-4444-555555555555', name: 'my-db-preview' };
const OTHER = { id: '33333333-2222-3333-4444-555555555555', name: 'other-db' };

const setup = (files = COMMITTED, options = {}) => patchConfigs(files, { database: MINE, ...options });
const ids = (text) => [...text.matchAll(/"(?:preview_)?database_id":\s*"([^"]*)"/g)].map((match) => match[1]);
const names = (text) => [...text.matchAll(/"database_name":\s*"([^"]*)"/g)].map((match) => match[1]);

/** What the guide says to do by hand to give previews a database of their own. */
const separated = () => {
  const { config, previewConfig } = setup();
  const production = config.indexOf(`"database_id": "${MINE.id}"`) + `"database_id": "${MINE.id}"`.length;
  return {
    config: config.slice(0, production) + config.slice(production).replaceAll(MINE.id, TEST_DB.id),
    previewConfig: previewConfig.replaceAll(MINE.id, TEST_DB.id),
  };
};

describe('setup argument parsing', () => {
  it('reads flags with and without values', () => {
    expect(parseArgs(['--db-name=my-db', '--worker-name=my-worker', '--yes'])).toEqual({ 'db-name': 'my-db', 'worker-name': 'my-worker', yes: true });
  });

  it('keeps the "=" inside a URL value', () => {
    expect(parseArgs(['--contact=https://example.com/?a=b'])['contact']).toBe('https://example.com/?a=b');
  });
});

describe('choosing the database', () => {
  const { config } = COMMITTED;

  it('uses the one asked for, and creates it when the account has none of that name', () => {
    const databases = [
      { uuid: OTHER.id, name: OTHER.name },
      { uuid: MINE.id, name: MINE.name },
    ];
    expect(chooseDatabase(databases, { requestedName: 'my-db', config })).toEqual(MINE);
    expect(chooseDatabase([databases[0]], { requestedName: 'my-db', config })).toEqual({ name: 'my-db', id: null });
  });

  it('is "jikan-edge" for a config that was never set up', () => {
    expect(chooseDatabase([], { requestedName: null, config })).toEqual({ name: 'jikan-edge', id: null });
  });

  it('keeps the one already configured when run again without a name', () => {
    const databases = [
      { uuid: OTHER.id, name: 'jikan-edge' },
      { uuid: MINE.id, name: MINE.name },
    ];
    expect(chooseDatabase(databases, { requestedName: null, config: setup().config })).toEqual(MINE);
  });

  // The guide's manual path pastes the id and leaves `database_name` as it was.
  it('goes by the configured id when the name beside it is not the real one', () => {
    const byHand = config.replaceAll(UPSTREAM.databaseIds[0], MINE.id);
    expect(chooseDatabase([{ uuid: MINE.id, name: MINE.name }], { requestedName: null, config: byHand })).toEqual(MINE);
  });

  it('ignores a banner printed before the JSON', () => {
    expect(parseJsonOutput(` ⛅️ wrangler 4.112.0\n─────────\n[{"uuid":"${MINE.id}","name":"my-db"}]`)).toEqual([
      { uuid: MINE.id, name: 'my-db' },
    ]);
  });

  it('survives output that is not JSON at all', () => {
    expect(parseJsonOutput('Authentication error [code: 10000]')).toBeNull();
  });
});

describe('patching the config files', () => {
  // An upstream id left anywhere points a fork at a database in someone else's account.
  it('writes the database everywhere the first time, previews included', () => {
    const { config, previewConfig } = setup();
    expect(ids(config)).toEqual(Array(5).fill(MINE.id));
    expect(names(config)).toEqual(Array(3).fill(MINE.name));
    expect(ids(previewConfig)).toEqual([MINE.id]);
    expect(names(previewConfig)).toEqual([MINE.name]);
  });

  it('knows every database id the committed files carry', () => {
    expect(new Set(ids(COMMITTED.config + COMMITTED.previewConfig))).toEqual(new Set(UPSTREAM.databaseIds));
  });

  it('leaves the rest of the config, including its comments, intact', () => {
    const { config } = setup();
    expect(config).toContain('// Forking this?');
    expect(config.split('\n').length).toBe(COMMITTED.config.split('\n').length);
  });

  it('changes nothing when run again', () => {
    const options = { workerName: 'my-jikan', contact: 'https://mine.workers.dev' };
    const once = setup(COMMITTED, options);
    expect(setup(once, options)).toEqual(once);
    expect(setup(once)).toEqual(once);
  });

  it('keeps a test database of your own when run again', () => {
    const files = separated();
    expect(databaseEntry(files.config, 'DB').id).toBe(MINE.id);
    expect(ids(files.config)).toEqual([MINE.id, ...Array(4).fill(TEST_DB.id)]);
    expect(setup(files)).toEqual(files);
  });

  it('moves DB to another database and leaves the test one alone', () => {
    const { config, previewConfig } = setup(separated(), { database: OTHER });
    expect(ids(config)).toEqual([OTHER.id, ...Array(4).fill(TEST_DB.id)]);
    expect(ids(previewConfig)).toEqual([TEST_DB.id]);
  });

  it('moves every place that shared the old database of DB', () => {
    const { config, previewConfig } = setup(setup(), { database: OTHER });
    expect(ids(config + previewConfig)).toEqual(Array(6).fill(OTHER.id));
  });

  it('gives the preview migrations the test database when only wrangler.jsonc was edited', () => {
    const files = { config: separated().config, previewConfig: COMMITTED.previewConfig };
    expect(ids(setup(files).previewConfig)).toEqual([TEST_DB.id]);
  });

  // A fork inheriting the maintainer's custom domain fails `wrangler deploy` outright: the zone is
  // not in its account. Without it the fork answers at its own workers.dev URL.
  it('drops the custom domain of the original project', () => {
    const { config } = setup();
    expect(config).toContain('"routes": []');
    expect(config).not.toContain('custom_domain');
  });

  it('keeps a route of your own, alone or beside the original one', () => {
    const mine = '{ "pattern": "anime.example.com", "custom_domain": true }';
    const upstream = '{ "pattern": "jikan.lucashdo.com", "custom_domain": true }';
    for (const routes of [mine, `${upstream}, ${mine}`, `${mine}, ${upstream}`]) {
      const config = COMMITTED.config.replace(upstream, routes);
      expect(setup({ ...COMMITTED, config }).config).toContain(`"routes": [${mine}]`);
    }
  });

  // The rate limiters carry a `"name"` too — renaming one of those would silently split a fork's
  // rate-limit counters instead of renaming the Worker.
  it('renames the Worker without touching the rate limiter names', () => {
    const { config } = setup(COMMITTED, { workerName: 'my-jikan' });
    expect(config).toMatch(/^\s*"name": "my-jikan",$/m);
    expect(config).toContain('"name": "API_RATE_LIMIT"');
    expect(config).toContain('"name": "API_BURST_LIMIT"');
  });

  it('points the MyAnimeList user agent at the fork, in production and in previews', () => {
    const { config } = setup(COMMITTED, { contact: 'https://mine.workers.dev' });
    expect(config.match(/"MAL_USER_AGENT": "jikan-edge\/0\.1 \(\+https:\/\/mine\.workers\.dev\)"/g)).toHaveLength(2);
    expect(config).not.toContain('jikan.lucashdo.com)"');
  });

  it('leaves the user agent alone when no contact is given', () => {
    expect(setup().config).toContain('"MAL_USER_AGENT": "jikan-edge/0.1 (+https://jikan.lucashdo.com)"');
  });

  it('refuses to write a half-patched config when a pattern stops matching', () => {
    const config = '{ "no": "match" }';
    expect(() => setup({ ...COMMITTED, config })).toThrow(/Edit it by hand/);
    const noAgent = COMMITTED.config.replaceAll('"MAL_USER_AGENT"', '"AGENT"');
    expect(() => setup({ ...COMMITTED, config: noAgent }, { contact: 'https://mine.dev' })).toThrow(/Edit it by hand/);
  });
});

// `wrangler d1 migrations apply` finds a database by name or by binding. A name breaks with `--db-name`.
it('applies the migrations by binding', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  expect(scripts['db:migrate:local']).toContain('migrations apply DB --local');
  expect(scripts['db:migrate:remote']).toContain('migrations apply DB --remote');
});
