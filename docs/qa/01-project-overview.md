# 01 · Project Overview

What the system is, who uses it, and why it was built this way.
Related reading: [README.md](../../README.md), [ARCHITECTURE.md](../ai/ARCHITECTURE.md).

---

### Q: What is the name of your project and what does it do, in one sentence?
**[Basic]** It is the **Smart Workforce & Task Allocation System**. It helps a manager give each task to the best-suited employee, based on skills, deadlines, current workload, focus and fairness. Then it tracks the task through work, review and completion.

### Q: What problem does it solve?
**[Basic]** In many small teams, a manager assigns tasks "by memory" or by asking around. This causes problems:
- The same few strong people get overloaded, while others are idle.
- Tasks go to people who do not have the right skill.
- Nobody can see who is late, who is free, or what happened to a task.

The system makes allocation **data-driven and explainable** (every score is shown), and it keeps an **audit trail** of every action.

### Q: What are the main objectives of the project?
**[Basic]**
1. Store employees, their skills (with a proficiency level) and their daily capacity.
2. Recommend the best candidates for a task with a transparent score (0–100).
3. Enforce a clear task workflow (state machine) with role checks.
4. Track time (work logs), comments, files and history for each task.
5. Give admins dashboards and reports (workload, overdue tasks, project progress, performance).
6. Notify people in the app and, optionally, by e-mail.

### Q: What is in scope and what is out of scope?
**[Intermediate]**

| In scope | Out of scope (not built) |
| --- | --- |
| Users, approval of self-registration, roles | Payroll, leave, attendance |
| Departments, skills, projects, project membership | Real-time chat / WebSockets |
| Tasks, required skills, smart allocation, auto-assign, batch auto-allocate | Native mobile app |
| Workflow, work logs, comments, attachments, history | Multi-company (multi-tenant) support |
| Notifications + e-mail (outbox), forgot password | Single sign-on (Google/Microsoft login) |
| Dashboards, 5 reports, CSV export | Machine-learning predictions |
| Public demo deployment on Vercel; persistent cloud database (Turso) | Permanent file storage in the cloud |

The original version had Leave/Payroll menu items with no backend; they were removed (see [AUDIT_REPORT.md](../ai/AUDIT_REPORT.md)).

### Q: Who are the users, and what can each role do?
**[Basic]** There are three roles, checked by [authMiddleware.js](../../backend/src/middleware/authMiddleware.js):

| Role | Can do |
| --- | --- |
| `SUPER_ADMIN` | Everything an admin can do **plus** change roles, create admin accounts, manage other super admins, configure e-mail (SMTP) settings |
| `ADMIN` | Approve/reject registrations, manage departments, skills, employees, projects, tasks, run allocation, see reports |
| `EMPLOYEE` | See only their own tasks, start work, log hours, comment, upload files, submit for review, edit own profile and own skills |

### Q: How does a new employee get an account?
**[Basic]** Two ways:
1. **Self-registration** (`POST /api/auth/register`). The account starts as `PENDING`; login is blocked until an admin approves it. All admins get a notification.
2. **Admin creates it** (`POST /api/admin/users`). It is `APPROVED` immediately. Only a super admin can create admin-role accounts ([adminController.js](../../backend/src/controllers/adminController.js) lines 86–93).

### Q: Why did you build a web application and not a mobile app?
**[Intermediate]**
- Managers do allocation, reports and approvals on a desktop with a large screen; a web app fits this best.
- One code base works on any device with a browser. The UI is responsive (mobile drawer, horizontally scrollable Kanban), so employees can still use it on a phone.
- No app-store publishing, no installation, instant updates.
- The original project actually had a Flutter mobile client, but it was mostly a static mock-up (buttons did nothing). We replaced it with React to cover every backend feature ([AUDIT_REPORT.md](../ai/AUDIT_REPORT.md)).
- The REST API is client-independent, so a mobile app can be added later without changing the backend.

### Q: What is novel or "smart" about your system compared to Trello or Jira?
**[Intermediate]** Trello and Jira track tasks, but **a human still chooses the assignee**. Our system:
- Filters candidates by **hard rules** (required skills at a minimum level, project membership, active approved employee).
- Ranks eligible candidates with a **weighted, explainable score**: skill fit 35% (experts for critical work, "just qualified" people for routine work), deadline fit 25% (an earliest-deadline-first simulation of the person's queue), workload 20%, focus 10%, fairness 10%.
- Shows **why** someone is ineligible ("Lacks required skill: Node.js"), warnings ("Would push "X" past its deadline"), the projected finish date and a confidence level.
- Uses **remaining hours** (estimate minus logged hours), so workload falls as people log work.
- Can **auto-assign** the top candidate in one atomic step, or **auto-allocate** every pending task at once with a regret-based batch planner.

### Q: Which technologies did you use and why?
**[Basic]**

| Part | Technology | Reason |
| --- | --- | --- |
| Backend | Node.js + Express 4 (ES modules) | Simple, popular, same language as the frontend |
| Database | SQLite: **sql.js** (WebAssembly) locally, **Turso** (libSQL) when configured | No database server to install; real SQL with constraints; same SQL for the hosted database |
| Validation | Zod | Declarative schemas, good error messages |
| Auth | JWT + bcryptjs | Stateless tokens; safe password hashing; pure JS (no native build) |
| E-mail | nodemailer | Works with any SMTP provider |
| Frontend | React 19 + Vite | Fast dev server, component model |
| Server state | TanStack Query | Caching, refetching, invalidation |
| Styling | Tailwind CSS v4 | Fast, consistent styling |
| Tests | Jest + supertest | Real HTTP requests against the app |

### Q: How do you run the project?
**[Basic]** From the repository root:
```bash
npm install     # one npm workspace: installs backend and frontend
npm run dev     # API on :5000 and React on :5173
```
There is one lockfile and one optional config file, the root `.env` (template `.env.example`). The same repo also deploys to Vercel as a public demo.
Open http://localhost:5173 and sign in, for example as `admin@allocate.habibullah.dev` / `password@123`. On first start, the database file is created, migrated and filled with demo data automatically ([db.js](../../backend/src/config/db.js) lines 36–50). If `TURSO_DATABASE_URL` is set in `.env`, the same happens in the Turso database instead of a file.

### Q: What demo data does the system contain?
**[Basic]** [seedData.js](../../backend/src/config/seedData.js) creates 9 users (1 super admin, 1 admin, 7 employees, one of them `PENDING`), 4 departments, 11 skills, 3 projects (one is members-only), and 15 tasks in every status. This includes an overdue task (task 8), a task nobody is qualified for (task 10, "Video Editing"), and 6 recently completed tasks with work logs, comments and history. [seedHistory.js](../../backend/src/config/seedHistory.js) adds 33 older rated tasks in an archived project (48 tasks in total) for the performance page. Dates are relative to "now" (`'+5 days'`), so the demo always looks fresh.

### Q: What are the main limitations of your project?
**[Intermediate]** Honest list:
- **Writes run one at a time** in each server process. Good for a team of tens of users, not for thousands. With the default sql.js file, every write also re-exports the whole file.
- **No real-time updates.** Notifications are polled every 30 s ([AppLayout.jsx](../../frontend/src/components/layout/AppLayout.jsx)).
- **JWT stored in `localStorage`**, so an XSS bug could steal it (we reduce XSS risk, but an httpOnly cookie would be stronger).
- **The batch planner is a heuristic** (regret-based greedy), not a proven optimum; capacity ignores holidays and leave.
- **Weights are fixed constants**, chosen by reasoning, not learned from data.
- The demo `.db` file is committed to git, and an old `backend/.env` with a development secret is still in the git history (the current `.env` is git-ignored).
- **The Vercel deployment is a demo**: built-in accounts have public passwords, and uploaded files are not kept (without Turso, the data is not kept either).
- No automated end-to-end browser test is committed (only backend integration tests).

### Q: What future work would you do?
**[Intermediate]**
- Move to PostgreSQL (the repository layer makes this a contained change).
- WebSockets or Server-Sent Events for live notifications.
- Cloud object storage for uploaded files and photos.
- Learn weights from history (which assignments finished on time).
- httpOnly cookie sessions + CSRF protection; two-factor login.
- Calendar awareness (holidays, leave) in the deadline-fit calculation.
- Committed Playwright end-to-end tests in CI.

### Q: How big is the project?
**[Basic]** About 7,000 lines of backend source (77 files in `backend/src`), about 2,100 lines of tests (185 tests in 15 test files), and about 10,700 lines of React code in 63 files. The database has 19 tables after 8 migrations.

### Q: What did you personally learn from this project?
**[Basic]** (Adapt to your own experience.) Good points to mention: designing a layered backend; why transactions matter (and how a shared connection breaks them); writing a state machine; designing a fair, explainable scoring function; secure password and token handling; the transactional outbox pattern for e-mail; writing integration tests that catch real bugs (for example the login backdoor and the privilege-escalation bug).

### Q: Is this a real product or a prototype?
**[Basic]** It is a **working prototype / university project**. All features work end to end on real data, it has tests and migrations, but it is sized for a small organisation and a demo. The limitations above explain what is needed for production.
