/*
 * Default store: sql.js keeps the whole SQLite database in memory and persists it
 * to a file after every committed write (nothing to install or configure).
 */
import initSqlJs from 'sql.js';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const dbDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data');

const loadSqlJs = () => {
  // Serverless builds copy the binary next to db.js (npm run build → scripts/copy-wasm.js); the
  // import.meta.url reference lets Vercel's bundler ship it. Locally it is read from node_modules.
  const bundledWasm = new URL('../sql-wasm.wasm', import.meta.url);
  const sqlJsDir = path.dirname(createRequire(import.meta.url).resolve('sql.js'));
  return initSqlJs(
    fs.existsSync(bundledWasm) ? { wasmBinary: fs.readFileSync(bundledWasm) } : { locateFile: (file) => path.join(sqlJsDir, file) }
  );
};

const normalise = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));

/** The store interface over one open sql.js database. `getDb` allows the database to be swapped on reset. */
export const sqlJsStore = (getDb) => {
  const execute = (sql, params = []) => {
    const stmt = getDb().prepare(sql);
    try {
      stmt.bind(normalise(params));
      if (stmt.getColumnNames().length > 0) {
        const rows = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        return rows;
      }
      stmt.step();
    } finally {
      stmt.free();
    }
    const [{ values }] = getDb().exec('SELECT last_insert_rowid(), changes()');
    return { insertId: Number(values[0][0]), affectedRows: Number(values[0][1]) };
  };
  // db.export() resets connection pragmas, so foreign keys are switched on again before each unit of work.
  const foreignKeysOn = () => getDb().exec('PRAGMA foreign_keys = ON;');
  const rollback = () => {
    try {
      getDb().exec('ROLLBACK');
    } catch {
      /* no transaction was open */
    }
  };

  return {
    parallelReads: false,
    execute: async (sql, params) => {
      foreignKeysOn();
      return execute(sql, params);
    },
    begin: async () => {
      foreignKeysOn();
      getDb().exec('BEGIN IMMEDIATE');
      return {
        execute: async (sql, params) => execute(sql, params),
        exec: async (sql) => getDb().exec(sql),
        batch: async (statements) => statements.forEach(([sql, params]) => execute(sql, params)),
        commit: async () => getDb().exec('COMMIT'),
        rollback: async () => rollback()
      };
    },
    readVersion: async () => getDb().exec('PRAGMA user_version')[0].values[0][0],
    writeVersion: async (handle, version) => handle.exec(`PRAGMA user_version = ${Number(version)}`),
    rollbackNow: rollback,
    persist: () => {},
    backup: () => null
  };
};

export const openSqlJs = async (dbFile) => {
  const SQL = await loadSqlJs();
  const dbPath = dbFile === ':memory:' ? null : path.resolve(dbDir, dbFile);
  let db = dbPath && fs.existsSync(dbPath) ? new SQL.Database(fs.readFileSync(dbPath)) : new SQL.Database();

  return {
    ...sqlJsStore(() => db),
    /** Writes the database to disk atomically (tmp file + rename). */
    persist: () => {
      if (!dbPath) return;
      try {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        const tmp = `${dbPath}.tmp`;
        fs.writeFileSync(tmp, Buffer.from(db.export()));
        fs.renameSync(tmp, dbPath);
      } catch (err) {
        console.error('Failed to save SQLite DB to disk:', err.message);
      }
    },
    /** Copies the file before an upgrade so a failed or unwanted migration can be rolled back. */
    backup: (fromVersion, toVersion) => {
      if (!dbPath || !fs.existsSync(dbPath) || fromVersion === 0 || fromVersion >= toVersion) return null;
      const dir = path.join(dbDir, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const target = path.join(dir, `${path.basename(dbPath, '.db')}.v${fromVersion}.${stamp}.db`);
      fs.copyFileSync(dbPath, target);
      return target;
    },
    reset: async () => {
      db.close();
      db = new SQL.Database();
    }
  };
};
