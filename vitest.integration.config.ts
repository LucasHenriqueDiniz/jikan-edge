import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: { TEST_MIGRATIONS: await readD1Migrations(path.join(__dirname, 'migrations')) },
        // The simulator names a database by its `preview_database_id`, which is the same in `DB` and in
        // `PREVIEW_DB`: they would be one database here, and in Cloudflare they are two.
        d1Databases: { PREVIEW_DB: 'preview-database' },
      },
    })),
  ],
  // Some of these run hundreds of statements against a real SQLite: 5.7 s for the slowest on a CI machine.
  test: { include: ['tests/integration/**/*.test.ts'], testTimeout: 30_000 },
});
