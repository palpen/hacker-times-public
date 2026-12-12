import { DatabaseSync } from 'node:sqlite';

// Mirror a SQLite-backed Durable Object. SQL and KV writes share the fate of
// the surrounding transaction, including when the simulated publisher fails.
export function memorySql() {
  const db = new DatabaseSync(':memory:');
  return {
    exec(query, ...args) {
      const statement = db.prepare(query);
      if (statement.columns().length) return { toArray: () => statement.all(...args) };
      return { rowsWritten: statement.run(...args).changes };
    },
    async transaction(run) {
      db.exec('BEGIN');
      try {
        const result = await run();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
