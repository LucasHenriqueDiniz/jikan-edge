/**
 * The binding, adding up the rows D1 says it wrote: what it bills, index entries included. `written()` answers
 * the rows since the last time it was asked.
 */
export function countingD1(db: D1Database): D1Database & { written: () => number } {
  let rows = 0;
  const counted = <T extends D1Result>(result: T): T => {
    rows += result.meta.rows_written;
    return result;
  };
  const originals = new WeakMap<object, D1PreparedStatement>();
  const statement = (real: D1PreparedStatement): D1PreparedStatement => {
    const counting = {
      bind: (...values: unknown[]) => statement(real.bind(...values)),
      run: async () => counted(await real.run()),
      all: async () => counted(await real.all()),
      first: async () => counted(await real.all()).results[0] ?? null,
    } as unknown as D1PreparedStatement;
    originals.set(counting, real);
    return counting;
  };
  return {
    prepare: (sql: string) => statement(db.prepare(sql)),
    batch: async (statements: D1PreparedStatement[]) =>
      (await db.batch(statements.map((each) => originals.get(each) ?? each))).map(counted),
    written: () => {
      const since = rows;
      rows = 0;
      return since;
    },
  } as unknown as D1Database & { written: () => number };
}
