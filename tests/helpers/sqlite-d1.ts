import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { DatabaseSync as Database, SQLInputValue } from 'node:sqlite';

// Through `require` because Vite does not know this module as one of Node's and tries to bundle it.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
  DatabaseSync: new (path: string) => Database;
};

/**
 * A database with the real schema, answering like the D1 binding. For the tests that go through the whole
 * app and need what was stored to come back; the SQL itself is tested in workerd, in `tests/integration`.
 */
export function sqliteD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations').sort()) db.exec(readFileSync(`migrations/${file}`, 'utf8'));
  const statement = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...bound: SQLInputValue[]) => statement(sql, bound),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
  });
  // Like D1, a statement in a batch answers its rows, and a write has none.
  const batch = async (statements: { all: () => Promise<{ results: unknown[] }> }[]) => {
    const answers = [];
    for (const one of statements) answers.push(await one.all());
    return answers;
  };
  return { prepare: (sql: string) => statement(sql), batch } as unknown as D1Database;
}
