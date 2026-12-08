import fs from 'fs';
import { api, login, passwordOf, ACCOUNTS } from './helpers.js';
import { query, queryOne } from '../src/config/db.js';
import { CLEARED_TABLES } from '../src/config/seedData.js';
import { uploadPath } from '../src/middleware/upload.js';

const count = async (table) => (await queryOne(`SELECT COUNT(*) AS c FROM ${table}`)).c;
const reset = (token, password = 'habibullah') => api(token).post('/settings/reset-data', { password });
const signIn = (email, password = passwordOf(email)) => api().post('/auth/login', { email, password });

describe('Super admin data reset', () => {
  let owner, admin, john;
  let seeded;

  beforeAll(async () => {
    owner = await login(ACCOUNTS.superAdmin);
    admin = await login(ACCOUNTS.admin);
    john = await login(ACCOUNTS.john);
    seeded = Object.fromEntries(await Promise.all(CLEARED_TABLES.map(async (t) => [t, await count(t)])));
  });

  it('covers every table, so a new one cannot be forgotten', async () => {
    const tables = await query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'libsql_%'");
    const kept = ['email_settings', '_schema_version'];
    expect(tables.map((t) => t.name).filter((n) => !kept.includes(n)).sort()).toEqual([...CLEARED_TABLES].sort());
  });

  it('is for super admins only', async () => {
    expect((await reset(admin, 'password@123')).statusCode).toBe(403);
    expect((await reset(john, 'password@123')).statusCode).toBe(403);
    expect((await reset(undefined)).statusCode).toBe(401);
  });

  it('needs the correct password and changes nothing without it', async () => {
    expect((await reset(owner, 'wrong-password')).statusCode).toBe(400);
    expect((await reset(owner, '')).statusCode).toBe(400);
    for (const table of CLEARED_TABLES) expect([table, await count(table)]).toEqual([table, seeded[table]]);
  });

  describe('after other people damaged the data', () => {
    let visitorId, visitorToken, staleAdmin, fileOnDisk, response;

    beforeAll(async () => {
      expect((await api(admin).delete('/tasks/4')).statusCode).toBe(200);
      await api(admin).post('/departments', { name: 'Vandal department' });
      const created = await api(admin).post('/admin/users', {
        email: 'visitor@example.com', password: 'visitor-1', fullName: 'Visitor', employeeCode: 'VIS001', jobPosition: 'Guest', departmentId: 1, role: 'EMPLOYEE'
      });
      expect(created.statusCode).toBe(201);
      visitorId = (await queryOne("SELECT id FROM users WHERE email = 'visitor@example.com'")).id;
      visitorToken = (await signIn('visitor@example.com', 'visitor-1')).body.data.token;
      await api(admin).post('/admin/users/3/reset-password', { newPassword: 'hijacked-1' });
      await api(owner).put('/settings/email', {
        enabled: true, transport: 'LOG', fromName: 'Kept sender', fromEmail: 'kept@example.com', appUrl: 'http://localhost:5173', smtpHost: '', smtpPort: 587, smtpSecure: false, smtpUser: '', disabledEvents: []
      });
      fileOnDisk = uploadPath('attachments', 'reset-test.txt');
      fs.writeFileSync(fileOnDisk, 'junk');
      await query("INSERT INTO attachments (task_id, uploaded_by, original_name, stored_name, mime_type, size_bytes) VALUES (2, 2, 'junk.txt', 'reset-test.txt', 'text/plain', 4)");
      staleAdmin = admin;
      // Tokens are stamped in whole seconds: step past the one the old sessions were issued in.
      await new Promise((resolve) => setTimeout(resolve, 1100));
      response = await reset(owner);
    });

    it('restores the demo data', async () => {
      expect(response.statusCode).toBe(200);
      for (const table of CLEARED_TABLES) expect([table, await count(table)]).toEqual([table, seeded[table]]);
      expect(await queryOne("SELECT id FROM departments WHERE name = 'Vandal department'")).toBeNull();
      expect((await signIn(ACCOUNTS.john)).statusCode).toBe(200);
      expect((await signIn(ACCOUNTS.superAdmin)).statusCode).toBe(200);
    });

    it('dates everything from today', async () => {
      const row = await queryOne(
        `SELECT (SELECT COUNT(*) FROM users WHERE DATE(created_at) != DATE('now')) AS old_accounts,
                (SELECT COUNT(*) FROM tasks WHERE status != 'COMPLETED' AND deadline > DATETIME('now')) AS upcoming,
                (SELECT MAX(work_date) FROM work_logs) >= DATE('now', '-4 days') AS recent_work`
      );
      expect(row.old_accounts).toBe(0);
      expect(row.upcoming).toBeGreaterThan(0);
      expect(row.recent_work).toBe(1);
    });

    it('keeps the owner signed in and ends other sessions', async () => {
      expect(response.body.data.staysSignedIn).toBe(true);
      expect((await api(owner).get('/auth/me')).statusCode).toBe(200);
      expect((await api(staleAdmin).get('/auth/me')).statusCode).toBe(401);
      expect((await api(visitorToken).get('/auth/me')).statusCode).toBe(401);
    });

    it('never gives a removed account id to someone new', async () => {
      await api(owner).post('/admin/users', {
        email: 'next@example.com', password: 'visitor-2', fullName: 'Next', employeeCode: 'VIS002', jobPosition: 'Guest', departmentId: 1, role: 'EMPLOYEE'
      });
      expect((await queryOne("SELECT id FROM users WHERE email = 'next@example.com'")).id).toBeGreaterThan(visitorId);
    });

    it('removes uploaded files and keeps the e-mail settings', async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fs.existsSync(fileOnDisk)).toBe(false);
      expect((await queryOne('SELECT from_email FROM email_settings')).from_email).toBe('kept@example.com');
    });
  });

  it('works on the public demo too, and a second super admin is signed out', async () => {
    process.env.DEMO_MODE = 'true';
    try {
      await api(owner).post('/admin/users', {
        email: 'second.owner@example.com', password: 'second-1', fullName: 'Second Owner', employeeCode: 'SA002', jobPosition: 'Owner', departmentId: 1, role: 'ADMIN'
      });
      const { id } = await queryOne("SELECT id FROM users WHERE email = 'second.owner@example.com'");
      expect((await api(owner).patch(`/admin/users/${id}/role`, { role: 'SUPER_ADMIN' })).statusCode).toBe(200);
      const second = (await signIn('second.owner@example.com', 'second-1')).body.data.token;

      const res = await reset(second, 'second-1');
      expect(res.statusCode).toBe(200);
      expect(res.body.data.staysSignedIn).toBe(false);
      expect((await api(second).get('/auth/me')).statusCode).toBe(401);
    } finally {
      delete process.env.DEMO_MODE;
    }
  });

  it('keeps a password the owner chose, and gives demo accounts theirs back', async () => {
    const token = (await signIn(ACCOUNTS.superAdmin)).body.data.token;
    const changed = await api(token).post('/auth/change-password', { currentPassword: 'habibullah', newPassword: 'my-private-1', confirmPassword: 'my-private-1' });
    expect(changed.statusCode).toBe(200);
    const john = (await signIn(ACCOUNTS.john)).body.data.token;
    await api(john).post('/auth/change-password', { currentPassword: 'password@123', newPassword: 'vandal-1', confirmPassword: 'vandal-1' });

    expect((await reset(changed.body.data.token, 'my-private-1')).statusCode).toBe(200);
    expect((await signIn(ACCOUNTS.superAdmin, 'my-private-1')).statusCode).toBe(200);
    expect((await signIn(ACCOUNTS.superAdmin, 'habibullah')).statusCode).toBe(401);
    expect((await signIn(ACCOUNTS.john)).statusCode).toBe(200);
  });
});
