# Database

SQLite. By default it runs through `sql.js` (WebAssembly) with the file `backend/data/<DB_FILE>` (default `smart_workflow.db`); `DB_FILE=:memory:` gives an ephemeral database, which the test suite uses. When `TURSO_DATABASE_URL` is set, the same schema lives in a Turso (libSQL) database instead ([setup](DEPLOYMENT.md#persistent-database-turso)).

## Entity relationships

```mermaid
erDiagram
    USERS ||--o| EMPLOYEES : "has profile"
    DEPARTMENTS ||--o{ EMPLOYEES : employs
    DEPARTMENTS ||--o{ PROJECTS : owns
    EMPLOYEES ||--o{ EMPLOYEE_SKILLS : holds
    SKILLS ||--o{ EMPLOYEE_SKILLS : ""
    PROJECTS ||--o{ PROJECT_MEMBERS : ""
    EMPLOYEES ||--o{ PROJECT_MEMBERS : ""
    PROJECTS ||--o{ TASKS : contains
    TASKS ||--o{ TASK_SKILLS : requires
    SKILLS ||--o{ TASK_SKILLS : ""
    TASKS ||--o{ TASK_ASSIGNMENTS : ""
    EMPLOYEES ||--o{ TASK_ASSIGNMENTS : ""
    TASKS ||--o{ WORK_LOGS : ""
    EMPLOYEES ||--o{ WORK_LOGS : ""
    TASKS ||--o{ COMMENTS : ""
    USERS ||--o{ COMMENTS : writes
    TASKS ||--o{ TASK_HISTORY : audit
    USERS ||--o{ NOTIFICATIONS : receives
    TASKS ||--o{ TASK_REVIEWS : rated
    EMPLOYEES ||--o{ TASK_REVIEWS : receives
```

## Tables

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `users` | Login identity | `email` UNIQUE; `role` ∈ SUPER_ADMIN/ADMIN/EMPLOYEE; `approval_status` ∈ PENDING/APPROVED/REJECTED; `is_active` |
| `employees` | Profile (1:1 with user) | `employee_code` UNIQUE (`EMP###`); `daily_capacity_hours` 0 to 24; `department_id` SET NULL on delete |
| `departments` | Org units | `name` UNIQUE, `is_active` |
| `skills` | Catalogue | `name` UNIQUE, `category` |
| `employee_skills` | Employee ↔ skill | PK(employee, skill); `numeric_score` **generated** from level (25/50/75/100) |
| `projects` | Group tasks | `requires_membership` restricts allocation to members; `is_archived` soft delete |
| `project_members` | Project ↔ employee | PK(project, employee) |
| `tasks` | Work items | `priority`, `status` (CHECK), `estimated_hours > 0`, `deadline` (UTC), `completed_at` |
| `task_skills` | Requirements | PK(task, skill); generated `min_numeric_score` |
| `task_assignments` | Assignment history | `is_current`; **partial unique index**: at most one current assignment per task |
| `work_logs` | Time tracking | `hours_worked` 0 to 24; `work_date` `YYYY-MM-DD` |
| `comments` | Discussion | |
| `task_history` | Audit trail | `action`, `details`, `actor_id` |
| `notifications` | In-app inbox | `type`, `is_read` |
| `task_reviews` | Manager rating at approval | `rating` 1 to 5, `employee_id`, `reviewer_id`; cascades with the task |
| `attachments` | Files on tasks | `original_name` (display only), `stored_name` (random, UNIQUE), `mime_type`, `size_bytes`; cascades with the task |

All foreign keys are enforced (`PRAGMA foreign_keys = ON`). Deleting a task cascades to its skills, assignments, logs, comments and history.

## Migrations

`backend/src/config/schema.js` holds an ordered list; the number applied is recorded in `PRAGMA user_version` (file) or in the `_schema_version` table (Turso, where that pragma is read-only). On startup every pending migration runs in its own transaction, re-checking the version under the write lock.

| Version | Change |
| --- | --- |
| 1 | Base schema (idempotent `CREATE … IF NOT EXISTS`, so pre-versioning databases adopt it) |
| 2 | `tasks.completed_at`; one-current-assignment unique index; extra indexes; replaces the broken legacy seed password hash with a real bcrypt hash of `password123` |
| 3 | `users.avatar_file`; `attachments` table + index (file uploads) |
| 4 | `users.password_changed_at` (session revocation); `email_settings` (single row, id = 1), `email_outbox` (+ status/next-attempt index), `password_resets` (SHA-256 token hashes) |
| 5 | Repair: adds `users.password_changed_at` to databases that ran an early build of migration 4 (no-op otherwise) |
| 6 | Moves the built-in demo accounts (and the default sender address) to `@allocate.habibullah.dev`; skips an address whose new form already exists |
| 7 | `task_reviews` table + indexes (employee performance) |
| 8 | New passwords for the built-in accounts: the super admin gets its own; accounts still on `password123` move to `password@123` (other passwords are left alone) |

**Adding a change:** append a new function to `migrations`, never edit a released one. `GET /api/health` reports `schemaVersion`.

**Backups:** before applying pending migrations to a database *file*, the server copies it to `backend/data/backups/<name>.v<old>.<timestamp>.db` (git-ignored). To roll back, stop the server and copy the backup over `smart_workflow.db`.

| Command | What it does |
| --- | --- |
| `npm run db:status` | Read-only: schema version vs. the code's (for a file also pending migrations and backup count) |
| `npm run db:migrate` | Applies pending migrations (backing a file up first) and prints row counts per table (safe to repeat) |
| `npm run db:reset` | Wipes and reseeds demo data. A remote database needs `-- --yes-erase-remote` |

**Uploaded files** live in `backend/uploads/{attachments,avatars}/` (git-ignored), named with 32 random hex characters plus the extension. Deleting an attachment or a task, or replacing a photo, removes the file from disk; failed uploads are cleaned up automatically.

## E-mail tables

| Table | Purpose |
| --- | --- |
| `email_settings` | The one global configuration (CHECK `id = 1`): enabled, transport `SMTP`/`LOG`, host/port/TLS/user, `smtp_password_enc` (AES-256-GCM, key from `SETTINGS_SECRET` or `JWT_SECRET`), sender, `app_url`, `disabled_events` (JSON array) |
| `email_outbox` | Transactional outbox. Rows are inserted in the same transaction as the notification that caused them, so rolled-back changes never send mail. `status` PENDING → SENT, or PENDING (retry after 1 min, then 4 min) → FAILED after 3 attempts |
| `password_resets` | One-time reset tokens: only `token_hash` (SHA-256) is stored, with `expires_at` and `used_at` |

## Persistence model

[`config/db.js`](../../backend/src/config/db.js) offers `query`, `queryOne` and `withTransaction` over one of two drivers in `config/drivers/`. Repositories do not know which one is active.

| | `sqljs.js` (default) | `libsql.js` (Turso) |
| --- | --- | --- |
| Where data lives | In memory, saved to a file after each committed write (`<file>.tmp`, then rename: atomic on the same volume) | On the Turso server; nothing is kept in the app |
| Concurrency | One promise queue for every statement and transaction | Writes and transactions queued per instance; reads run in parallel; Turso makes competing writers wait |
| Foreign keys | Switched on before each unit of work | Verified at startup; the app refuses to run without them |
| Schema version | `PRAGMA user_version` | `_schema_version` table |
| Backup before migration | Yes, into `data/backups/` | No: use Turso's own backups |

Every statement on Turso is a network round trip, so bulk work is batched: the seed is one batch, and auto-allocation collects its writes with `deferWrites(tx)` and sends them together. Its number of round trips does not grow with the number of tasks, which keeps it inside Turso's transaction time limit.

Both are fine for university/demo scale. The sql.js driver is not meant for heavy concurrent use.

## Seed data

Created automatically when the `users` table is empty, or on demand with `npm run db:reset`. Passwords: the super admin has its own password (`SUPER_ADMIN_PASSWORD`, default in `backend/src/config/demoAccounts.js`); every other account uses `password@123`. All dates are relative to the moment of seeding.

**Reset from the app:** `POST /api/settings/reset-data` (page **System → Demo data**, super admin only, password required) empties the tables in `CLEARED_TABLES` and seeds again in **one transaction**, so others see either the old or the new data. E-mail settings and the super admin's password are kept, uploaded files are deleted, ids are not reused (an old session can never become a new account), and every other session is signed out.

| Email | Role | Notes |
| --- | --- | --- |
| superadmin@allocate.habibullah.dev | Super Admin | |
| admin@allocate.habibullah.dev | Admin | |
| john.doe@ | Employee | Backend: JS/Node expert |
| jane.smith@ | Employee | Designer |
| alex.jones@ | Employee | Flutter/Dart |
| rahim.uddin@ | Employee | QA |
| nusrat.jahan@ | Employee | Full-stack |
| tanvir.ahmed@ | Employee | Product analyst |
| sarah.khan@ | Employee | **Pending approval** |

Plus 4 departments, 11 skills, 3 projects (one members-only), and 15 tasks covering every status: one overdue, one that nobody is qualified for, and six completed over the last two weeks (one late) with time logs, comments and timestamped history, so dashboards, trends and reports have realistic data. A fourth, archived project holds 33 older delivered tasks with ratings for the [performance](PERFORMANCE.md) views.
