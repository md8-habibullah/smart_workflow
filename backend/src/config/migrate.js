/*
 * npm run db:migrate
 * Opens the database (which applies any pending migrations, after backing a local
 * file up) and prints a summary. Safe to run any number of times.
 */
import { query, migrationReport } from './db.js';
import { SCHEMA_VERSION } from './schema.js';
import { env } from './env.js';

const { from, to, backup } = migrationReport;
console.log(`Database: ${env.TURSO_DATABASE_URL || env.DB_FILE}`);
if (from === to) {
  console.log(`Schema is up to date (v${to}). Nothing to migrate.`);
} else if (from === 0) {
  console.log(`New database created at schema v${to} with demo data.`);
} else {
  console.log(`Migrated schema v${from} → v${to}.`);
  if (backup) console.log(`Backup of the previous file: ${backup}`);
}

const tables = await query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
console.log('\nTable            Rows');
for (const { name } of tables) {
  const [{ c }] = await query(`SELECT COUNT(*) AS c FROM "${name}"`);
  console.log(`${name.padEnd(16)} ${c}`);
}
console.log(`\nLatest schema version supported by this code: v${SCHEMA_VERSION}`);
