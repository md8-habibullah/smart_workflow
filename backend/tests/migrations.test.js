import bcrypt from 'bcryptjs';
import initSqlJs from 'sql.js';
import { runMigrations, SCHEMA_VERSION } from '../src/config/schema.js';
import { sqlJsStore } from '../src/config/drivers/sqljs.js';

const OLD = '@smartworkflow.org';
const NEW = '@allocate.habibullah.dev';

const rows = (db, sql) => db.exec(sql)[0]?.values ?? [];

describe('Migration 6: demo accounts leave the old domain', () => {
  let db;

  beforeAll(async () => {
    const SQL = await initSqlJs();
    db = new SQL.Database();
    const store = sqlJsStore(() => db);
    await runMigrations(store);
    // Recreate a database that was seeded before migration 6 existed.
    db.run("INSERT INTO users (email, password_hash) VALUES (?, 'x'), (?, 'x'), (?, 'x'), (?, 'x')", [
      `admin${OLD}`,
      `John.Doe${OLD.toUpperCase()}`,
      `taken${OLD}`,
      `taken${NEW}`
    ]);
    db.run('UPDATE email_settings SET from_email = ?', [`no-reply${OLD}`]);
    db.run("INSERT INTO email_outbox (to_email, subject, text_body, html_body, event_type) VALUES (?, 's', ?, ?, 'TEST')", [
      `admin${OLD}`,
      `Sign in as admin${OLD}`,
      `<p>admin${OLD}</p>`
    ]);
    db.exec('PRAGMA user_version = 5');
    await runMigrations(store);
  });

  afterAll(() => db.close());

  it('reaches the latest version', () => {
    expect(rows(db, 'PRAGMA user_version')[0][0]).toBe(SCHEMA_VERSION);
  });

  it('moves accounts to the new domain, keeping the local part', () => {
    const emails = rows(db, 'SELECT email FROM users ORDER BY id').map((r) => r[0]);
    expect(emails).toEqual(expect.arrayContaining([`admin${NEW}`, `John.Doe${NEW}`, `taken${NEW}`]));
  });

  it('leaves an account alone when its new address is already taken', () => {
    expect(rows(db, `SELECT COUNT(*) FROM users WHERE email = 'taken${OLD}'`)[0][0]).toBe(1);
  });

  it('rewrites the sender address and the outbox', () => {
    expect(rows(db, 'SELECT from_email FROM email_settings')[0][0]).toBe(`no-reply${NEW}`);
    const [to, text, html] = rows(db, 'SELECT to_email, text_body, html_body FROM email_outbox')[0];
    expect([to, text, html].join(' ')).not.toContain(OLD);
    expect(to).toBe(`admin${NEW}`);
  });
});

describe('Migration 8: new passwords for the built-in accounts', () => {
  let db;
  const hashOf = (email) => rows(db, `SELECT password_hash FROM users WHERE email = '${email}'`)[0][0];
  const changedAt = (email) => rows(db, `SELECT password_changed_at FROM users WHERE email = '${email}'`)[0][0];

  beforeAll(async () => {
    const SQL = await initSqlJs();
    db = new SQL.Database();
    const store = sqlJsStore(() => db);
    await runMigrations(store);
    // A database seeded before migration 8: shared old password, one account with its own.
    const old = bcrypt.hashSync('password123', 4);
    db.run('INSERT INTO users (email, password_hash) VALUES (?, ?), (?, ?), (?, ?), (?, ?)', [
      `superadmin${NEW}`, bcrypt.hashSync('whatever-it-was', 4),
      `admin${NEW}`, old,
      `own.choice${NEW}`, bcrypt.hashSync('my-own-secret', 4),
      'visitor@example.com', old
    ]);
    db.exec('PRAGMA user_version = 7');
    await runMigrations(store);
  });

  afterAll(() => db.close());

  it('gives the super admin its own password, whatever it had before', () => {
    expect(bcrypt.compareSync('habibullah', hashOf(`superadmin${NEW}`))).toBe(true);
    expect(changedAt(`superadmin${NEW}`)).toBeTruthy();
  });

  it('moves accounts still on the old demo password to the new one', () => {
    expect(bcrypt.compareSync('password@123', hashOf(`admin${NEW}`))).toBe(true);
    expect(bcrypt.compareSync('password123', hashOf(`admin${NEW}`))).toBe(false);
  });

  it('leaves chosen passwords and outside accounts alone', () => {
    expect(bcrypt.compareSync('my-own-secret', hashOf(`own.choice${NEW}`))).toBe(true);
    expect(bcrypt.compareSync('password123', hashOf('visitor@example.com'))).toBe(true);
    expect(changedAt('visitor@example.com')).toBeNull();
  });
});
