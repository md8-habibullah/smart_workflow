# 02 · Architecture

How the code is organised, how one request travels through it, and which design patterns are used.
Related reading: [ARCHITECTURE.md](../ai/ARCHITECTURE.md).

---

## The big picture

```mermaid
flowchart LR
    subgraph Browser
      UI["React SPA<br/>React Router · TanStack Query · Tailwind"]
    end
    subgraph Node["Node.js process (Express)"]
      direction TB
      MW["Global middleware<br/>helmet · CORS · JSON 100kb · rate limit"]
      RT["Routes<br/>authenticate · requireAdmin · multer"]
      CT["Controllers<br/>Zod validation · HTTP shape"]
      SV["Services<br/>taskService · allocationEngine<br/>authService · mailService · dashboardService"]
      RP["Repositories<br/>parameterised SQL"]
      DB[("SQLite: sql.js + data/smart_workflow.db<br/>or Turso (libSQL)")]
      MW --> RT --> CT --> SV --> RP --> DB
      CT --> RP
      W["Mail worker<br/>(outbox drain)"] --> RP
    end
    UI -- "fetch /api/... (Bearer JWT)" --> MW
    W -- SMTP --> MAIL[(Mail server)]
```

---

### Q: Describe your system architecture in one minute.
**[Basic]** It is a **client–server web application**:
- The **frontend** is a React Single-Page Application (SPA). It talks to the backend only through a JSON REST API.
- The **backend** is an Express application with a **layered architecture**: routes → controllers → services → repositories → database.
- The **database** is SQLite: by default run in memory by sql.js and saved to one file after every write; with `TURSO_DATABASE_URL` set, hosted on Turso.
- A small **background mail worker** sends e-mails from an outbox table.
In development, Vite serves React on port 5173 and proxies `/api` to Express on 5000. In single-server production, Express serves the built React files itself ([app.js](../../backend/src/app.js) lines 92–96), so it is one process on one port. On Vercel, `vercel.json` declares two services: `frontend` (the React build on the CDN) and `backend` (the same Express app as a serverless function), routed by path on one domain.

### Q: What are the layers and what is the job of each?
**[Basic]**

| Layer | Folder | Job | Must NOT |
| --- | --- | --- | --- |
| Routes | [routes/](../../backend/src/routes) | Map URL + method to a controller; attach `authenticate`, `requireAdmin`, upload middleware | Contain business logic |
| Controllers | [controllers/](../../backend/src/controllers) | Parse `req`, validate with Zod, call services, send JSON | Write SQL |
| Services | [services/](../../backend/src/services) | Business rules: state machine, eligibility, scoring, transactions, notifications | Know about `req`/`res` |
| Repositories | [repositories/](../../backend/src/repositories) | All SQL for a group of tables, always parameterised | Check permissions |
| Middleware | [middleware/](../../backend/src/middleware) | Auth, rate limits, uploads, 404/405, central error handler | |
| Config | [config/](../../backend/src/config) | env (root `.env`, demo mode), DB connection + queue, migrations, seed | |
| Utils | [utils/](../../backend/src/utils) | Errors, async wrapper, dates, pagination, demo guards, e-mail templates, encryption | |

The allocation maths is split out into [allocationScoring.js](../../backend/src/services/allocationScoring.js), a pure module with **no imports**; `allocationEngine.js` only loads data and explains the results.

### Q: Why use layers at all? Isn't it extra code?
**[Intermediate]** Layers give **separation of concerns**:
- You can test business rules without HTTP details, and change SQL without touching rules.
- The allocation engine is reused by five features (recommendations, assign, reassign, auto-assign, auto-allocate) because it does not depend on `req`; its scoring core does not even depend on the database.
- If we move from SQLite to PostgreSQL, only `config/db.js`, a new driver and some SQL in repositories change (adding Turso needed no repository SQL changes); services and controllers stay the same.
- New team members know where to look: "Where is the SQL for tasks?" → `taskRepository.js`.

Simple CRUD controllers (skills, departments) call repositories directly, because a service would only pass data through. That is a deliberate, pragmatic choice.

### Q: Trace one real request through the code: an employee submits a task for review.
**[Intermediate]** `PATCH /api/tasks/1/status` with body `{ "status": "REVIEW" }`:

```mermaid
sequenceDiagram
    participant UI as React (TaskBoard / TaskDetailPage)
    participant APP as app.js middleware
    participant R as taskRoutes.js
    participant C as taskController.changeStatus
    participant S as taskService.changeStatus
    participant Q as db.js runExclusive / withTransaction
    participant DB as sql.js file or Turso
    UI->>APP: PATCH /api/tasks/1/status (Bearer token)
    APP->>APP: helmet, CORS, express.json(100kb), apiRateLimiter
    APP->>R: router for /api/tasks
    R->>R: authenticate: jwt.verify + reload account from DB
    R->>C: changeStatus(req, res)
    C->>C: parseId(1), statusChangeSchema.parse(body)
    C->>S: changeStatus(1, 'REVIEW', note, req.user)
    S->>Q: withTransaction(callback)
    Q->>DB: BEGIN IMMEDIATE
    S->>DB: load task, check TRANSITIONS + actor
    S->>DB: UPDATE tasks, INSERT task_history
    S->>DB: INSERT notifications (+ email_outbox) for admins
    Q->>DB: COMMIT (file store then saves: tmp + rename)
    C-->>UI: 200 { success, message, data: task }
    UI->>UI: invalidate ['tasks','task','dashboard'] queries
```

Files: [app.js](../../backend/src/app.js) → [taskRoutes.js](../../backend/src/routes/taskRoutes.js) line 23 → [authMiddleware.js](../../backend/src/middleware/authMiddleware.js) lines 22–69 → [taskController.js](../../backend/src/controllers/taskController.js) lines 64–70 → [taskService.js](../../backend/src/services/taskService.js) lines 176–229 → [db.js](../../backend/src/config/db.js) lines 105–122.

### Q: What happens when something goes wrong inside that request?
**[Intermediate]**
- Services throw an `AppError` with a status code (`badRequest`, `forbidden`, `conflict`… in [errors.js](../../backend/src/utils/errors.js)).
- `withTransaction` catches it, runs `ROLLBACK`, and re-throws.
- [asyncHandler.js](../../backend/src/utils/asyncHandler.js) passes the rejected promise to `next(err)`.
- The global [errorHandler.js](../../backend/src/middleware/errorHandler.js) turns it into `{ success: false, message, errors }`. Zod errors → 400 with a field list, malformed JSON → 400, body too large → 413, bad charset → 415, Multer errors → 400/413, JWT errors → 401, SQLite `UNIQUE` → 409, `FOREIGN KEY`/`CHECK`/`NOT NULL` → 400, unknown → 500 with a generic message and a short `reference` id that is also written to the server log (the stack is only in the response in development).
- It also deletes any uploaded files from that failed request (`cleanupRequestFiles`).
- A URL that matches nothing goes to [notFoundHandler.js](../../backend/src/middleware/notFoundHandler.js): a known path with the wrong method → **405** with an `Allow` header, otherwise a JSON 404.

### Q: What design patterns did you use? Give a concrete example of each.
**[Intermediate]**

| Pattern | Where | What it gives us |
| --- | --- | --- |
| **Layered architecture** | routes/controllers/services/repositories | Separation of concerns |
| **Repository** | `*Repository.js` with optional executor `ex` | SQL in one place; same function works inside or outside a transaction |
| **Singleton** (shared resource) | one store opened by [db.js](../../backend/src/config/db.js) | Exactly one database handle per process |
| **Strategy / driver** | `config/drivers/sqljs.js`, `config/drivers/libsql.js` | Swap the database engine without touching repositories |
| **Unit of Work / Transaction script** | `withTransaction(async (tx) => …)` | Multi-step changes are all-or-nothing |
| **Producer–consumer queue** | `runExclusive` promise chain | Statements never interleave |
| **State machine** | `TRANSITIONS` in [taskService.js](../../backend/src/services/taskService.js) | Only legal status changes, with role per transition |
| **Middleware chain (Chain of Responsibility)** | Express `authenticate → requireAdmin → controller → errorHandler` | Cross-cutting concerns reused on every route |
| **Transactional outbox** | `email_outbox` table + mail worker | E-mail only for committed changes; no network I/O inside a request |
| **Observer (publish/subscribe)** | `onEnqueue` listeners in [emailRepository.js](../../backend/src/repositories/emailRepository.js) | Worker wakes up immediately when mail is queued, without a hard dependency |
| **Strategy** | `createTransport` picks LOG or SMTP transport in [mailService.js](../../backend/src/services/mailService.js) | Same delivery code, different transport |
| **Factory** | `makeUploader(kind, allowed, maxBytes, maxFiles)` in [upload.js](../../backend/src/middleware/upload.js) | Two configured uploaders from one function |
| **DTO / mapping** | `toSessionUser`, `toDto` in controllers | Never leak password hashes or stored file names |

### Q: Explain the "optional executor" (`ex`) idea in the repositories.
**[Intermediate]** Every repository function has a last parameter `ex = defaultExecutor`:
```js
// backend/src/repositories/userRepository.js, line 39
export const updatePassword = (userId, passwordHash, ex = defaultExecutor) =>
  ex.query(`UPDATE users SET password_hash = ?, password_changed_at = ? ... WHERE id = ?`, [passwordHash, toSqlDateTime(new Date()), userId]);
```
- Called normally, it uses `defaultExecutor` (`{ query, queryOne }`), and each call is its own queued statement.
- Called with `tx` from `withTransaction`, it runs **inside** the open transaction.
So the same function is reused in both cases, and a service can combine many repository calls into one atomic operation. This is a simple form of **dependency injection**.

### Q: Why must code inside `withTransaction` always use `tx` and never the global `query`?
**[Hard]** `withTransaction` holds the exclusive queue for the whole callback. The global `query()` also waits for the queue. If the callback called `query()`, it would wait for the transaction to finish, and the transaction would wait for `query()` → **deadlock** (the request hangs). Also, the statement would not be part of the transaction. That is why services pass `tx` to every repository call.

### Q: Why is the app a SPA with a REST API, and not server-rendered pages?
**[Intermediate]**
- Rich interactions (drag-and-drop Kanban, live filters, modals, progress bars) are natural in React.
- A clean JSON API can be reused by a future mobile app or other systems.
- After the first load, only JSON travels over the network, so navigation is fast.
- The API is stateless (JWT), which keeps the backend simple.
Trade-off: SEO does not matter here (it is an internal tool behind login), so SPA disadvantages are small.

### Q: Why a monolith and not microservices?
**[Intermediate]**
- One small team, one domain, one database → microservices would add network calls, distributed transactions, deployment complexity and monitoring cost with no benefit.
- The allocation, assignment, history and notification must change **atomically**. In one process this is one SQL transaction. With microservices it would need sagas.
- The code is still **modular** (clear layers and folders), so parts like the mail worker could be extracted later if needed. This is called a *modular monolith*.

### Q: What does the response format look like, and why is it consistent?
**[Basic]**
```json
{ "success": true, "message": "optional", "data": { } }
{ "success": false, "message": "Human readable", "errors": [{ "field": "deadline", "message": "..." }] }
```
The frontend client ([api.js](../../frontend/src/lib/api.js)) relies on this: it throws an `ApiError` with `message` and `details` whenever `success` is false, so every page shows errors the same way.

### Q: Which HTTP status codes do you use and when?
**[Basic]** `200` OK · `201` created · `400` validation or business rule broken, malformed JSON · `401` no/invalid/expired token · `403` logged in but not allowed (or a public-demo restriction) · `404` not found · `405` wrong method on a known path (+ `Allow` header) · `409` conflict (duplicate, wrong state, already assigned) · `413` body or file too large · `415` unsupported body charset · `429` rate limit · `503` password reset by e-mail not available · `500` unexpected error (with a `reference` id).

### Q: How is the backend started and stopped safely?
**[Intermediate]** [server.js](../../backend/src/server.js):
- `app.listen(PORT)`; if the port is busy, it prints a clear message and exits (lines 20–27).
- After listening, it starts the mail worker if `EMAIL_WORKER` is on (line 17).
- On `SIGINT`/`SIGTERM` it stops the worker, calls `saveDb()` one more time, closes the server, and force-exits after 3 seconds (lines 29–37).
- Last line of defence (lines 39–63): an `unhandledRejection` is only logged (one stray promise must not take the API down). An `uncaughtException` means the process state is unknown, so it stops the worker, runs `ROLLBACK` (never save a half-finished transaction), saves the committed data and exits with code 1 so a supervisor can restart it.
- On Vercel, `server.js` is not used: the `backend` service runs the app exported by [app.js](../../backend/src/app.js), and the platform manages the process.

### Q: Where is configuration kept?
**[Basic]** In **one** file for the whole repository: the root `.env` (template `.env.example`), loaded by [env.js](../../backend/src/config/env.js) from `ROOT_DIR`: `PORT`, `NODE_ENV`, `DB_FILE`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `BCRYPT_ROUNDS`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `SETTINGS_SECRET`, `EMAIL_WORKER`, `PASSWORD_RESET_TTL_MINUTES`, `DEMO_MODE`, `DEMO_ALLOW_UPLOADS`, `TRUST_PROXY`, `ALLOWED_ORIGINS`, plus `VITE_*` keys for the frontend. Variables already set in the environment win (that is how Vercel and the tests configure the app). Each has a safe default for development. In production, a missing or short `JWT_SECRET` stops the server unless demo mode is on (lines 38–45). `NODE_ENV` must **not** go into `.env`: Vite reads the same file and would bundle React's development build. E-mail settings are the exception: they are stored in the database (see [07-email-system.md](07-email-system.md)).

### Q: How is the repository organised, and why one install?
**[Basic]** The root [package.json](../../package.json) is an **npm workspace** with two packages, `backend` and `frontend`. One `npm install` installs both into one `node_modules`, with **one** `package-lock.json` (the per-folder lockfiles and per-folder `.env` files were removed). Root scripts delegate with `-w`: `dev` runs both halves with `concurrently`, `check` runs tests + lint + build. Benefits: one command for teammates and examiners, no version drift between two lockfiles, and Vercel can build the whole thing from the repo root. Node.js 20 or newer is required (`engines`).

### Q: How does the same code run on Vercel?
**[Intermediate]** [vercel.json](../../vercel.json) uses Vercel **services**: `frontend` (root `frontend/`, Vite, output `dist`, with a service rewrite to `index.html` for client-side routes) and `backend` (root `backend/`, Express, entrypoint `src/app.js`). Top-level rewrites send `/api/*` to `backend` and keep the `/api` prefix; everything else goes to `frontend`. There are no bindings, because the browser calls the API on the same domain. On Vercel, `app.js` calls `enableOnDemandDelivery()`, since there are no background timers on serverless, so queued e-mail is delivered right after it is queued. The sql.js WebAssembly file is copied next to `db.js` by the backend build and referenced via `import.meta.url`, so the bundler ships it. Because serverless disks are read-only and instances are short-lived, Vercel runs in **public demo mode**: the database is always in memory and seeded on each cold start, so data is temporary. See [DEPLOYMENT.md](../ai/DEPLOYMENT.md).

### Q: How does the frontend know which API URL to call?
**[Basic]** [api.js](../../frontend/src/lib/api.js) uses `import.meta.env.VITE_API_BASE_URL || '/api'`. In development `/api` is proxied by Vite ([vite.config.js](../../frontend/vite.config.js), which reads the root `.env` through `envDir: '..'`) to `http://localhost:5000`, so there is no CORS problem. In single-server production and on Vercel the same origin serves both, so `/api` works too.

### Q: Is the backend stateless?
**[Intermediate]** The **HTTP layer** is stateless: no server sessions; every request carries a JWT. The **process** holds the exclusive queue and the mail worker timer, and with the default sql.js store also the whole database. That is why you can't run two servers on the same `.db` file (see [10-hard-and-cross-questions.md](10-hard-and-cross-questions.md)). With Turso the data is outside the process, so several instances can share it.

### Q: How would you add a new feature, for example "task tags"?
**[Intermediate]**
1. Add migration 8 in [schema.js](../../backend/src/config/schema.js) (`tags`, `task_tags` tables). Never edit old migrations.
2. Add `tagRepository.js` with parameterised SQL and the `ex` parameter.
3. Add Zod schemas in [schemas.js](../../backend/src/validators/schemas.js).
4. Add controller + routes with `authenticate`/`requireAdmin`.
5. Add integration tests in `backend/tests/`.
6. Frontend: add calls to [endpoints.js](../../frontend/src/lib/endpoints.js), a page or component, and invalidate the right query keys after mutations.

### Q: What are the main modules of the backend by feature?
**[Basic]** Auth & accounts (authService, adminController), Organisation (departments, skills, employees, projects), Tasks (taskService, allocationEngine, work logs, comments, attachments), Insight (dashboardService, reportRepository), Communication (notifications, emailRepository, mailService, emailTemplates).

### Q: Why Express 4 and not NestJS or Fastify?
**[Intermediate]** Express is the most widely known Node framework; it is small and easy to explain in a viva. NestJS adds decorators, modules and dependency injection, which is powerful but heavy for this size. Fastify is faster, but at our scale the bottleneck is the database, not the HTTP framework.

### Q: Why ES modules (`import`) on the backend?
**[Basic]** `"type": "module"` in [package.json](../../backend/package.json). It is the modern JavaScript standard, the same syntax as the frontend, and it allows **top-level `await`**, which [db.js](../../backend/src/config/db.js) lines 13–15 and 52 use to open and prepare the database before anything else runs.
