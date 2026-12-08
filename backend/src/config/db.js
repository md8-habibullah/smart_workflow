import { env } from './env.js';
import { runMigrations, SCHEMA_VERSION } from './schema.js';
import { buildSeedStatements, CLEARED_TABLES } from './seedData.js';
import { toSqlDateTime } from '../utils/dates.js';

/*
 * One interface over two stores: sql.js (default, a local SQLite file) and
 * Turso / libSQL when TURSO_DATABASE_URL is set. Writes and transactions go
 * through one exclusive queue so that an async transaction never interleaves with
 * another request's statements; a remote database may serve reads in parallel.
 */

const store = env.TURSO_DATABASE_URL
  ? await (await import('./drivers/libsql.js')).openLibsql({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN })
  : await (await import('./drivers/sqljs.js')).openSqlJs(env.DB_FILE);

/** Details of the last startup migration, reported by `npm run db:migrate`. */
export const migrationReport = { from: 0, to: 0, backup: null };

const seedIfEmpty = async () => {
  const hasUsers = async (ex) => (await ex.execute('SELECT COUNT(*) AS c FROM users'))[0].c > 0;
  if (await hasUsers(store)) return;
  // Built before the transaction opens: password hashing is slow and a remote transaction is time-limited.
  const statements = buildSeedStatements();
  const handle = await store.begin();
  try {
    // Checked again under the write lock: another instance may have seeded first.
    if (!(await hasUsers(handle))) await handle.batch(statements);
    await handle.commit();
  } catch (error) {
    await handle.rollback();
    throw error;
  }
};

const initialise = async () => {
  migrationReport.from = await store.readVersion();
  migrationReport.backup = store.backup(migrationReport.from, SCHEMA_VERSION);
  await runMigrations(store);
  migrationReport.to = await store.readVersion();
  if (migrationReport.from !== migrationReport.to && migrationReport.from > 0) {
    console.log(`Database migrated v${migrationReport.from} → v${migrationReport.to} (backup: ${migrationReport.backup ?? 'none'})`);
  }
  await seedIfEmpty();
  // Point e-mail links at the public URL unless the super admin already chose one.
  if (env.APP_URL) {
    await store.execute("UPDATE email_settings SET app_url = ? WHERE id = 1 AND app_url = 'http://localhost:5173'", [env.APP_URL]);
  }
  store.persist();
};

await initialise();

/** Drops everything and re-creates schema + seed data (used by db:reset). */
export const resetDatabase = async () => {
  await store.reset();
  await initialise();
};

/** Flushes committed data to disk (nothing to do for a remote database). */
export const saveDb = () => store.persist();

/** Last resort when the process is crashing: never write a half-finished transaction to disk. */
export const abortAndSave = () => {
  store.rollbackNow();
  store.persist();
};

// ---------------------------------------------------------------------------
// Exclusive queue and public helpers
// ---------------------------------------------------------------------------

let tail = Promise.resolve();

const runExclusive = (fn) => {
  const run = tail.then(fn);
  tail = run.catch(() => {});
  return run;
};

const isReadStatement = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i.test(sql);

/**
 * Executes a single statement. SELECT-like statements resolve to an array of
 * row objects; writes resolve to { insertId, affectedRows }.
 */
export const query = (sql, params = []) => {
  if (store.parallelReads && isReadStatement(sql)) return store.execute(sql, params);
  return runExclusive(async () => {
    const result = await store.execute(sql, params);
    if (!Array.isArray(result)) store.persist();
    return result;
  });
};

export const queryOne = async (sql, params = []) => {
  const rows = await query(sql, params);
  return rows[0] || null;
};

/**
 * Runs `callback(tx)` inside BEGIN/COMMIT. `tx.query` / `tx.queryOne` have
 * the same contract as the module-level helpers. Any thrown error rolls back.
 */
export const withTransaction = (callback) =>
  runExclusive(async () => {
    const handle = await store.begin();
    const tx = {
      query: (sql, params = []) => handle.execute(sql, params),
      queryOne: async (sql, params = []) => (await handle.execute(sql, params))[0] || null,
      batch: (statements) => handle.batch(statements)
    };
    try {
      const result = await callback(tx);
      await handle.commit();
      store.persist();
      return result;
    } catch (error) {
      await handle.rollback();
      throw error;
    }
  });

/**
 * For bulk work inside a transaction: writes are held back and sent together by
 * flush() (one round trip on a remote database) and identical reads run once.
 * Callers must not use write results or expect to read their own writes.
 */
export const deferWrites = (tx) => {
  const writes = [];
  const reads = new Map();
  const run = (sql, params = []) => {
    if (!isReadStatement(sql)) {
      writes.push([sql, params]);
      return Promise.resolve({ insertId: null, affectedRows: 0 });
    }
    const key = JSON.stringify([sql, params]);
    if (!reads.has(key)) reads.set(key, tx.query(sql, params));
    return reads.get(key);
  };
  return {
    query: run,
    queryOne: async (sql, params) => (await run(sql, params))[0] || null,
    flush: () => tx.batch(writes)
  };
};

/**
 * Replaces all data with fresh demo data (dates relative to now) in ONE transaction, so other
 * requests see either the old data or the new, never an empty database. Ids are not reused, so
 * an old session can never point at a new account. Returns the uploaded files that lost their rows.
 */
export const reseedDatabase = ({ keepSessionOf = null, keepPasswordOf = null } = {}) => {
  const seed = buildSeedStatements(); // before the transaction: password hashing is slow
  return withTransaction(async (tx) => {
    const kept = keepPasswordOf && (await tx.queryOne('SELECT password_hash FROM users WHERE id = ? AND email = ?', [keepPasswordOf.id, keepPasswordOf.email]));
    const attachments = await tx.query('SELECT stored_name FROM attachments');
    const avatars = await tx.query('SELECT avatar_file FROM users WHERE avatar_file IS NOT NULL');
    await tx.batch([
      ...CLEARED_TABLES.map((table) => [`DELETE FROM ${table}`, []]),
      ...seed,
      ...(kept ? [['UPDATE users SET password_hash = ? WHERE id = ?', [kept.password_hash, keepPasswordOf.id]]] : []),
      // Sessions opened before the reset end, except the one that asked for it.
      ['UPDATE users SET password_changed_at = ? WHERE id != ?', [toSqlDateTime(new Date()), keepSessionOf ?? 0]]
    ]);
    return { attachments: attachments.map((r) => r.stored_name), avatars: avatars.map((r) => r.avatar_file) };
  });
};

/** The default executor; repositories accept an optional `tx` that has the same shape. */
export const defaultExecutor = { query, queryOne };
