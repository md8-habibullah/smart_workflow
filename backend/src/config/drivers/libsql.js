/*
 * Turso / libSQL store. A libsql:// (remote) URL uses the pure-JavaScript HTTP client, which also runs
 * on serverless hosts; file: and :memory: URLs use the native client (local testing).
 */
const LOCAL_URL = /^(file:|:memory:)/;

const statement = (sql, params = []) => ({
  sql,
  args: params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p))
});

// Same contract as the sql.js store: rows as plain objects, or { insertId, affectedRows } for writes.
const toResult = (set) =>
  set.columns.length
    ? set.rows.map((row) => Object.fromEntries(set.columns.map((column, i) => [column, row[i]])))
    : { insertId: Number(set.lastInsertRowid ?? 0), affectedRows: set.rowsAffected };

export const openLibsql = async ({ url, authToken }) => {
  const remote = !LOCAL_URL.test(url);
  if (remote && !authToken) {
    throw new Error(
      'TURSO_AUTH_TOKEN is missing. Create a token for this database in the Turso dashboard (or `turso db tokens create <name>`) ' +
        'and add it to the root .env file. To use the local SQLite file instead, remove TURSO_DATABASE_URL.'
    );
  }
  const { createClient } = remote ? await import('@libsql/client/web') : await import('@libsql/client');
  const client = createClient({ url, authToken: authToken || undefined });
  const execute = async (sql, params) => toResult(await client.execute(statement(sql, params)));

  // Cascading deletes and integrity checks depend on this; never run without it.
  const [pragma] = await execute('PRAGMA foreign_keys');
  if (!pragma?.foreign_keys) throw new Error('Foreign keys are not enforced by this database; refusing to use it.');

  return {
    parallelReads: remote,
    execute,
    begin: async () => {
      // 'write' takes the lock up front, so two server instances cannot interleave inside a transaction.
      const tx = await client.transaction('write');
      return {
        execute: async (sql, params) => toResult(await tx.execute(statement(sql, params))),
        exec: (sql) => tx.executeMultiple(sql),
        batch: async (statements) => {
          if (statements.length) await tx.batch(statements.map(([sql, params]) => statement(sql, params)));
        },
        commit: () => tx.commit(),
        rollback: async () => {
          try {
            await tx.rollback();
          } catch {
            /* already closed, e.g. by the server's transaction time limit */
          } finally {
            tx.close();
          }
        }
      };
    },
    // PRAGMA user_version is read-only on Turso Cloud, so applied versions are rows in a table.
    readVersion: async (handle) => {
      const run = handle ? handle.execute : execute;
      const [table] = await run("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table' AND name = '_schema_version'");
      if (table.c) {
        const [row] = await run('SELECT MAX(version) AS v FROM _schema_version');
        if (row.v !== null) return row.v;
      }
      // Set on a database that was imported from a local SQLite file.
      const [legacy] = await run('PRAGMA user_version');
      return legacy?.user_version ?? 0;
    },
    writeVersion: async (handle, version) => {
      await handle.execute('CREATE TABLE IF NOT EXISTS _schema_version (version INTEGER NOT NULL)');
      await handle.execute('INSERT INTO _schema_version (version) VALUES (?)', [version]);
    },
    reset: async () => {
      const objects = await execute(
        `SELECT type, name FROM sqlite_master
         WHERE type IN ('view', 'table') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'libsql_%' AND name NOT LIKE '_litestream%'
         ORDER BY type = 'table'`
      );
      // migrate() switches foreign keys off for the batch, so drop order does not matter.
      if (objects.length) await client.migrate(objects.map((o) => `DROP ${o.type.toUpperCase()} IF EXISTS "${o.name}"`));
    },
    rollbackNow: () => {},
    persist: () => {},
    backup: () => null,
    close: () => client.close()
  };
};
