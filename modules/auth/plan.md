# modules/auth/plan.md — Identity and Access: Architecture and Approach

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (approved). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved).

---

## 1. Plan Decisions

| # | Question | Decision |
|---|----------|----------|
| P1 | Where does project scaffolding go? | In this plan, as **Phase 0 — Foundation**, before any auth code |
| P2 | Session and failed-login storage? | Postgres via Prisma: own `express-session` store on a `Session` table, plus a `LoginThrottle` table |
| P3 | CSRF protection? | `SameSite=Lax` cookie + Origin check on state-changing requests |

## 2. Approach Overview

Three phases, built in order. Each phase ends with passing tests.

| Phase | Builds | Why first |
|-------|--------|-----------|
| **0 — Foundation** | Monorepo, Docker Compose, API shell, web shell, shared package, test setup | Nothing exists yet; every module needs it |
| **1 — Auth backend** | Data model, sessions, login/logout, password change, user admin, directory, seed | Server is the authority (NFR-1) |
| **2 — Auth frontend** | Login, forced password change, route guards, app shell, users admin page | Uses the finished API |

## 3. Phase 0 — Foundation

### 3.1 Monorepo

- Root `package.json` with npm workspaces: `apps/api`, `apps/web`, `packages/shared`.
- `tsconfig.base.json` (`strict`, `ES2022`, `moduleResolution: bundler`). Each package extends it.
- ESLint (flat config, `typescript-eslint`) + Prettier at the root.
- Root scripts: `dev`, `build`, `lint`, `test`, `test:e2e`, `db:migrate`, `db:seed`.
- `.env.example` with the variables in `CONTEXT.md` §8. `.env` is git-ignored.

### 3.2 `packages/shared`

- Exports enums (`AppRole` now; the rest of `CONTEXT.md` §6.2 as modules need them), Zod schemas, DTO types and the error-body type.
- Built with `tsc` to `dist/`. API and web import it as `@im/shared`.

### 3.3 `apps/api` shell

| Piece | Design |
|-------|--------|
| `config.ts` | Reads env vars and validates them with Zod at startup. Missing or invalid values stop the process with a clear message |
| `app.ts` | `createApp(deps)` builds the Express app from its dependencies (Prisma client, config, ports). Tests call it with a test database. No `listen` here |
| `server.ts` | Calls `createApp`, starts HTTP, starts the hourly expired-session cleanup, handles SIGTERM |
| `common/logger.ts` | `pino` + `pino-http`. Request ID from `X-Request-Id` or a new UUID. Redacts `password`, `currentPassword`, `newPassword`, `temporaryPassword`, `cookie`, `set-cookie` |
| `common/errors.ts` | `AppError(status, code, message, details?)` plus helpers (`badRequest`, `unauthenticated`, `forbidden`, `notFound`, `conflict`, `tooManyRequests`) |
| `common/error-handler.ts` | Turns `AppError` and `ZodError` into the `CONTEXT.md` §6.4 error body. Anything else → `500 INTERNAL_ERROR`, logged with stack |
| `common/validate.ts` | `validate({ body?, params?, query? })` middleware using shared Zod schemas |
| `common/db.ts` | One Prisma client |
| `common/event-bus.ts` | Typed in-process `EventEmitter`. Events are emitted only after a transaction commits. Needed now for `user.deactivated` (see §8) |
| `GET /api/v1/health` | Public liveness check (DB ping). Used by Docker Compose and Phase 3 operations |

### 3.4 `apps/web` shell

- Vite + React + TypeScript, Tailwind CSS, shadcn/ui initialized (`button`, `input`, `label`, `card`, `dialog`, `table`, `badge`, `dropdown-menu`, `toast`).
- React Router, TanStack Query provider.
- `lib/api.ts`: one `fetch` wrapper. Sends `credentials: 'include'` and JSON, parses error bodies into `ApiError { status, code, message, details }`.
- Vite dev server proxies `/api` and `/socket.io` to the API. The browser sees one origin, so `WEB_ORIGIN=http://localhost:5173`.

### 3.5 Docker Compose

| Service | Image | Notes |
|---------|-------|-------|
| `db` | `postgres:16` | Volume for data; health check `pg_isready` |
| `api` | `node:22` | Runs migrations, then `npm run dev -w apps/api`. Waits for `db` healthy. Port 3000 |
| `web` | `node:22` | `npm run dev -w apps/web`. Port 5173 |

`docker compose up` gives a running app (NFR-7). Seeding is a separate `npm run db:seed`, so restarts don't re-seed.

### 3.6 Test setup

- Vitest workspace: `api` (node environment), `web` (jsdom), `shared`.
- API integration tests use database `incident_test` on the same Postgres. A global setup runs `prisma migrate reset --force --skip-seed` once. Each test file truncates the tables it uses.
- Helpers: `createTestApp()`, `createUser({ role, password, mustChangePassword })`, `loginAs(user)` → Supertest agent that keeps the cookie.
- Coverage with `@vitest/coverage-v8`, threshold 80% lines on `apps/api/src/modules/**` (NFR-5).
- Playwright in `e2e/`, runs against the Docker Compose stack with seeded data.

## 4. Phase 1 — Auth Backend

### 4.1 Data model (Prisma)

```prisma
enum AppRole {
  ADMIN
  MEMBER
}

model User {
  id                 String    @id @default(uuid()) @db.Uuid
  email              String    @unique            // stored lower-case
  name               String
  passwordHash       String    @map("password_hash")
  appRole            AppRole   @default(MEMBER) @map("app_role")
  isActive           Boolean   @default(true) @map("is_active")
  mustChangePassword Boolean   @default(false) @map("must_change_password")
  lastLoginAt        DateTime? @map("last_login_at") @db.Timestamptz
  deactivatedAt      DateTime? @map("deactivated_at") @db.Timestamptz
  createdAt          DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt          DateTime  @updatedAt @map("updated_at") @db.Timestamptz
  sessions           Session[]

  @@map("users")
}

model Session {
  sid       String   @id
  userId    String?  @map("user_id") @db.Uuid
  data      Json
  expiresAt DateTime @map("expires_at") @db.Timestamptz
  user      User?    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
  @@map("sessions")
}

model LoginThrottle {
  email       String    @id                 // normalized; may not match any user
  failedCount Int       @default(0) @map("failed_count")
  windowStart DateTime? @map("window_start") @db.Timestamptz
  lockedUntil DateTime? @map("locked_until") @db.Timestamptz

  @@map("login_throttles")
}
```

Email uniqueness is enforced on the lower-cased value. The service always normalizes before reading or writing.

### 4.2 File layout

```
apps/api/src/modules/auth/
├── auth.routes.ts            # /auth/*
├── auth.controller.ts
├── auth.service.ts           # login, logout, changePassword
├── users.routes.ts           # /users/*
├── users.controller.ts
├── users.service.ts          # admin ops, directory, getActiveUserOrThrow
├── users.repository.ts       # Prisma queries for User
├── auth.domain.ts            # pure rules (see 4.3)
├── password.ts               # argon2id hash / verify / dummyVerify
├── login-throttle.ts         # throttle service + repository
├── session.store.ts          # PrismaSessionStore extends express-session Store
├── session.service.ts        # destroyAllForUser, destroyOthers
├── middleware/
│   ├── require-auth.ts
│   ├── require-admin.ts
│   └── origin-check.ts
├── ports/commander-check.ts  # interface + default (returns [])
└── __tests__/
```

The module has two resources, so files carry `auth.` or `users.` prefixes (see §8).

### 4.3 Pure domain rules (`auth.domain.ts`)

No I/O. Unit-tested on their own (NFR-5).

| Function | Returns |
|----------|---------|
| `nextThrottleState(state, outcome, now)` | New `{ failedCount, windowStart, lockedUntil }` after a failed or successful login (AU-R4) |
| `isLocked(state, now)` | `{ locked: boolean, retryAfterSeconds }` |
| `checkDeactivate({ actorId, target, activeAdminCount, commandedIncidents })` | `ok` or error `SELF_ACTION_NOT_ALLOWED` / `USER_IS_COMMANDER` / `LAST_ADMIN` (AU-R13–15) |
| `checkRoleChange({ actorId, target, newRole, activeAdminCount })` | `ok` or `SELF_ACTION_NOT_ALLOWED` / `LAST_ADMIN` |
| `checkAdminReset({ actorId, targetId })` | `ok` or `SELF_ACTION_NOT_ALLOWED` |
| `isAllowedWhilePasswordChangeRequired(method, path)` | `true` only for `GET /auth/me`, `POST /auth/change-password`, `POST /auth/logout` (AU-R6) |
| `normalizeEmail(raw)` | Trimmed, lower-case |

Throttle rule: a failure starts a new 15-min window if none is open, otherwise adds 1. On the 5th failure in a window: `lockedUntil = now + 15 min`, count and window reset. Success clears the row. A request while `lockedUntil > now` is refused before the password is checked.

The password policy (8–128 chars) is a shared Zod schema (`passwordSchema`), so the web app and the API check the same rule.

### 4.4 Sessions

- `express-session` options: `name: 'im.sid'`, `secret: SESSION_SECRET`, `resave: false`, `saveUninitialized: false`, `rolling: true`, cookie `{ httpOnly: true, sameSite: 'lax', secure: NODE_ENV === 'production', maxAge: 12h }`.
- `PrismaSessionStore` implements `get`, `set`, `destroy`, `touch`. `set` copies `data.userId` into the `userId` column and sets `expiresAt` from the cookie expiry. `get` ignores expired rows.
- `server.ts` deletes expired rows every hour (`unref`'d timer).
- `session.service.ts`: `destroyAllForUser(userId, tx?)`, `destroyOthers(userId, keepSid)`. Both are plain `DELETE … WHERE user_id = …`.

### 4.5 Middleware order

```
pino-http → express.json (100kb) → session → origin-check
  → /api/v1/health, POST /api/v1/auth/login           (public)
  → requireAuth → module routers (requireAdmin where needed)
  → 404 handler → error handler
```

- **origin-check (P3):** for `POST/PUT/PATCH/DELETE`, if an `Origin` header is present and is not `WEB_ORIGIN` → `403 FORBIDDEN`. Requests without `Origin` (curl, Supertest) pass. Browsers always send `Origin` on cross-site POSTs, so forged requests from another site are blocked.
- **requireAuth:** reads `session.userId` and loads the user **on every request**, so a deactivation or reset applies at once. No session or no user → `401 UNAUTHENTICATED`. Inactive user → destroy session, then `401`. `mustChangePassword` and route not allowed → `403 PASSWORD_CHANGE_REQUIRED`. Otherwise sets `req.user = { id, name, email, appRole }`.
- **requireAdmin:** `403 FORBIDDEN` unless `req.user.appRole === 'ADMIN'`.

At demo scale (≤ 50 users) one primary-key lookup per request is cheap (NFR-3).

### 4.6 Flows

**Login (UC-1)**
1. Validate body. `email = normalizeEmail(email)`.
2. Load throttle row. If locked → `429 TOO_MANY_ATTEMPTS` with `Retry-After`.
3. Load user by email. If found → `argon2.verify`. If not found → `dummyVerify()` (same cost).
4. If it fails, or the user is inactive → save `nextThrottleState(…, 'failure')`, then `401 INVALID_CREDENTIALS`.
5. On success: delete the throttle row, `req.session.regenerate()` (AU-R5), set `session.userId`, update `lastLoginAt`, return `UserDetail`.

**Change password (UC-5)**
1. Verify `currentPassword` → else `400 INVALID_CURRENT_PASSWORD`.
2. If `newPassword` verifies against the current hash → `400 VALIDATION_ERROR` (same as current).
3. In one transaction: update hash, set `mustChangePassword = false`, `destroyOthers(userId, req.sessionID)`.
4. `req.session.regenerate()` and set `userId` again. Return `204`.

**Admin user changes (UC-6 – UC-9)**
- Every check-then-write that counts Admins runs in a `Serializable` transaction: count active Admins → domain check → update. On a serialization conflict, retry once, then `409`. Two Admins can't demote each other at the same moment and leave zero.
- **Deactivate:** `checkDeactivate` (uses the `CommanderCheck` result, read inside the same Serializable transaction by passing `{ tx }`; added 2026-12-03, people plan P3 / §3.5) → update `isActive=false, deactivatedAt=now` → `destroyAllForUser` in the same transaction → after commit, emit `user.deactivated { userId }`.
- **Reactivate:** set `isActive=true, deactivatedAt=null`. Idempotent.
- **Reset:** `checkAdminReset` → hash → `mustChangePassword=true` → `destroyAllForUser`, in one transaction.
- **Create:** normalize email → hash temp password → insert with `mustChangePassword=true`. Unique violation (`P2002`) → `409 EMAIL_TAKEN`.
- Each admin action logs `{ event: 'user.<action>', actorId, targetUserId }` at `info`.

**Directory (UC-10)**
- Member: `where isActive = true AND (name ILIKE %q% OR email ILIKE %q%)`, select `UserSummary` fields, paginated, ordered by name.
- Admin: same, plus optional `isActive` / `appRole` filters, select `UserDetail` fields.
- Member query params `isActive` / `appRole` are ignored, not rejected.

**Seed (UC-11, AUTH-5)**
- `prisma/seed.ts` validates `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` with Zod. Upserts the Admin by email with an empty `update` (re-runs change nothing).
- Also creates demo Members (`alice@example.test`, `bob@example.test`, password from `SEED_DEMO_PASSWORD`, `mustChangePassword=false`) for local demos and end-to-end tests. Later modules extend the same seed file.

### 4.7 `CommanderCheck` port

```ts
export interface CommanderCheck {
  listOpenIncidentsCommandedBy(userId: string, opts?: { tx?: Prisma.TransactionClient }): Promise<{ id: string; number: string }[]>;
}
export const noIncidentsCommanderCheck: CommanderCheck = {
  listOpenIncidentsCommandedBy: async () => [],
};
```

`createApp` receives it as a dependency. The `incidents` build passes in the real version (`participantService.listOpenIncidentsCommandedBy`, from the early `people` code; changed 2026-12-03, incidents spec §13 item 3). Tests use a stub to cover `USER_IS_COMMANDER` now.

### 4.8 Shared package additions

| Export | Used by |
|--------|---------|
| `AppRole` enum | API, web |
| `passwordSchema`, `emailSchema` | All forms and endpoints below |
| `loginSchema`, `changePasswordSchema` | `/auth/*` |
| `createUserSchema`, `updateUserSchema`, `resetPasswordSchema`, `userListQuerySchema` | `/users/*` |
| `UserSummary`, `UserDetail`, `Paginated<T>` types | API responses, web |
| `ErrorBody`, error code constants | API error handler, web `ApiError` |

## 5. Phase 2 — Auth Frontend

### 5.1 Routes and guards

| Route | Guard | Page |
|-------|-------|------|
| `/login` | Public (logged-in users are sent to `/`) | `LoginPage` |
| `/account/password` | `RequireAuth` | `ChangePasswordPage` |
| `/admin/users` | `RequireAuth` → `RequireAdmin` | `UsersAdminPage` |
| `/` and every other route | `RequireAuth` → `RequirePasswordChanged` | Placeholder home until `incidents` |

- `RequireAuth`: uses the `useMe()` query (`GET /auth/me`). `401` → `/login?next=<path>`.
- `RequirePasswordChanged`: if `me.mustChangePassword` → `/account/password`. In that state the page shows only the form and a logout button.
- `RequireAdmin`: non-Admins get a "not allowed" page. The server still enforces this.
- Global: any `401` from `lib/api.ts` clears the query cache and sends the user to `/login`.

### 5.2 Feature folders

```
apps/web/src/features/
├── auth/   LoginPage, ChangePasswordPage, RequireAuth, RequirePasswordChanged,
│           RequireAdmin, useMe, useLogin, useLogout, useChangePassword
└── users/  UsersAdminPage, UsersTable, CreateUserDialog, EditUserDialog,
            ResetPasswordDialog, DeactivateConfirm, useUsers, useUserMutations
```

- Forms use React Hook Form + the shared Zod schemas, so client and server errors match.
- Error codes become messages: `TOO_MANY_ATTEMPTS` → "Too many attempts. Try again in N minutes." (from `Retry-After`). `LAST_ADMIN`, `SELF_ACTION_NOT_ALLOWED` and `USER_IS_COMMANDER` (lists incident numbers; links once `incidents` exists) get their own messages.
- App shell: top bar with app name, nav (Users link for Admins only), user menu with name, role badge, change password and logout. Layout works at laptop and tablet widths (NFR-4).

## 6. Testing Approach

Detailed cases go in `testcases.md`. Planned levels:

| Level | What |
|-------|------|
| Unit | `auth.domain.ts` functions; `passwordSchema`, `normalizeEmail` |
| Integration (Supertest) | Every endpoint in spec §7 and every UC acceptance criterion; middleware order; origin check; throttle lock and expiry (fake timers via injected clock) |
| Store | `PrismaSessionStore` get/set/destroy/touch, expiry, `destroyAllForUser` |
| Frontend | Guards' redirects, login error messages, forced password change flow |
| End-to-end | Seeded Admin logs in → creates user → new user logs in → forced change → reaches home; Admin deactivates user → user's next request is sent to login |

A `clock` dependency (`() => Date`) is passed into the services, so throttle and session-expiry tests don't wait real time.

## 7. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Load user on every request | Instant deactivation | One DB lookup per request. Fine at this scale |
| Own session store | `userId` column for "log out everywhere" | ~80 lines to own and test, instead of a library |
| Throttle by email only | Simple, matches A4 | An attacker can lock out a known email for 15 min. Acceptable for an internal tool |
| Origin check allows missing `Origin` | Supertest and curl keep working | Non-browser clients aren't CSRF vectors, so no real loss |
| Serializable transactions for Admin changes | Last-Admin rule holds under races | Rare retry on conflict |

## 8. Changes Made to Approved Files

Approved by the product owner on 2026-12-03 and applied to `CONTEXT.md`.

1. **`CONTEXT.md` §9 note.** It says the domain event bus is set up in the `incidents` module. `auth` already emits `user.deactivated` (spec §9.1), so the bus moves to **Phase 0 Foundation** of `auth`. `incidents` then only adds its own events.
2. **`CONTEXT.md` §4 file naming.** It shows one `<module>.routes.ts` / `.service.ts` per module. Proposed addition: *"A module with more than one resource may split files by resource prefix, e.g. `auth.service.ts` and `users.service.ts` in `modules/auth`."*
3. **`CONTEXT.md` §8 env vars.** Add `SEED_DEMO_PASSWORD` (demo Members' password) and `NODE_ENV`.

## 9. Next Step

**Gate:** human approval of this `plan.md` and the §8 changes. Then `modules/auth/tasks.md`.
