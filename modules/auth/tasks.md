# modules/auth/tasks.md — Identity and Access: Work Items

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md) (approved). Requirements: [`spec.md`](./spec.md) (approved). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- One task = one commit: `<type>(auth): <task title> [T-x.y]`.
- **Done when** lists what must be true. The matching test cases come from `testcases.md` (next step) and must pass before the task is done.
- Keep changes inside the task's files. If a task needs a change outside its scope, stop and raise it.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| 0 — Foundation | T-0.1 – T-0.8 | Empty app runs with `docker compose up`, tests run, CI-ready scripts |
| 1 — Auth backend | T-1.1 – T-1.12 | All auth API endpoints work and are tested |
| 2 — Auth frontend | T-2.1 – T-2.7 | Login, forced password change, users admin page, end-to-end journeys |

---

## Phase 0 — Foundation (plan §3)

### [x] T-0.1 Root workspace and tooling
- **Depends on:** —
- **Files:** `package.json`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc`, `.gitignore`, `.gitattributes` (`* text=auto eol=lf`), `.env.example`
- **Do:** npm workspaces (`apps/*`, `packages/*`); strict TS base config; ESLint flat config with `typescript-eslint`; Prettier; root scripts `dev`, `build`, `lint`, `test`, `test:e2e`, `db:migrate`, `db:seed`; `.env.example` with every variable in `CONTEXT.md` §8.
- **Done when:** `npm install` and `npm run lint` succeed on the empty workspace.

### [x] T-0.2 Shared package skeleton
- **Depends on:** T-0.1
- **Files:** `packages/shared/{package.json,tsconfig.json,src/index.ts,src/errors.ts,src/pagination.ts}`
- **Do:** package `@im/shared` built with `tsc`; export `ErrorBody` type, error code constants from `CONTEXT.md` §6.4, `Paginated<T>` type and `paginationQuerySchema` (page ≥ 1, pageSize 1–100, default 20).
- **Done when:** `npm run build -w packages/shared` succeeds; unit tests for `paginationQuerySchema` pass.

### [x] T-0.3 Postgres in Docker Compose
- **Depends on:** T-0.1
- **Files:** `docker-compose.yml`, `docker/postgres/init.sql`
- **Do:** `db` service on `postgres:16` with a volume and `pg_isready` health check; init script creates databases `incident` and `incident_test`.
- **Done when:** `docker compose up db` reports healthy and both databases exist.

### [x] T-0.4 API shell
- **Depends on:** T-0.2, T-0.3
- **Files:** `apps/api/{package.json,tsconfig.json}`, `apps/api/prisma/schema.prisma` (datasource + generator only), `apps/api/src/{app.ts,server.ts,config.ts}`, `apps/api/src/common/{logger.ts,errors.ts,error-handler.ts,validate.ts,db.ts,event-bus.ts,clock.ts}`
- **Do:** everything in plan §3.3: Zod-checked config, `createApp(deps)`, pino logging with request ID and redaction, `AppError` + helpers, central error handler, `validate()` middleware, Prisma client, typed event bus (emit after commit), injectable `clock`, `GET /api/v1/health`, JSON 404 handler.
- **Done when:** API starts locally; `/api/v1/health` returns `200`; unknown route returns `404 NOT_FOUND` error body; invalid config stops startup with a clear message.

### [x] T-0.5 API test setup
- **Depends on:** T-0.4
- **Files:** `apps/api/vitest.config.ts`, `apps/api/test/{global-setup.ts,helpers/app.ts,helpers/db.ts}`
- **Do:** Vitest node environment; global setup runs `prisma migrate reset --force --skip-seed` on `incident_test`; `createTestApp()`; `truncate(tables)` helper; coverage via `@vitest/coverage-v8` with 80% line threshold on `src/modules/**`.
- **Done when:** health and 404 integration tests pass with `npm test -w apps/api`.

### [ ] T-0.6 Web shell
- **Depends on:** T-0.2
- **Files:** `apps/web/*` (Vite scaffold), `apps/web/src/app/{router.tsx,providers.tsx,layout.tsx}`, `apps/web/src/lib/{api.ts,query-client.ts}`, `apps/web/src/components/ui/*`, `apps/web/vite.config.ts`
- **Do:** Vite + React + TS; Tailwind; shadcn/ui init with the components in plan §3.4; React Router; TanStack Query provider; `lib/api.ts` (`credentials: 'include'`, JSON, `ApiError`); dev proxy for `/api` and `/socket.io` to port 3000.
- **Done when:** `npm run dev -w apps/web` shows a placeholder page; a request to `/api/v1/health` through the proxy succeeds.

### [ ] T-0.7 Web and end-to-end test setup
- **Depends on:** T-0.6
- **Files:** `apps/web/vitest.config.ts`, `apps/web/src/test/setup.ts`, `e2e/{playwright.config.ts,smoke.spec.ts}`
- **Do:** Vitest with jsdom + React Testing Library; Playwright config pointing at `http://localhost:5173`; smoke test that the app loads.
- **Done when:** `lib/api.ts` unit tests (error parsing, credentials) pass; Playwright smoke test passes against the running dev stack.

### [ ] T-0.8 Full stack in Docker Compose
- **Depends on:** T-0.4, T-0.6
- **Files:** `docker-compose.yml`, `README.md`
- **Do:** add `api` (migrate then dev, waits for healthy `db`, port 3000) and `web` (port 5173) services; README "Run locally" section with the one command (NFR-7).
- **Done when:** from a clean clone, `cp .env.example .env && docker compose up` serves the placeholder page and the health endpoint.

---

## Phase 1 — Auth Backend (plan §4)

### [ ] T-1.1 Auth data model
- **Depends on:** T-0.5
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*`
- **Do:** `AppRole` enum, `User`, `Session`, `LoginThrottle` models exactly as plan §4.1; first migration.
- **Covers:** spec §4
- **Done when:** `npm run db:migrate` applies cleanly to an empty DB; Prisma client generates.

### [ ] T-1.2 Shared auth schemas and types
- **Depends on:** T-0.2
- **Files:** `packages/shared/src/auth/{enums.ts,schemas.ts,types.ts}`
- **Do:** `AppRole`; `emailSchema` (trim, lower-case, ≤ 254), `nameSchema` (trim, 1–100), `passwordSchema` (8–128); `loginSchema`, `changePasswordSchema`, `createUserSchema`, `updateUserSchema`, `resetPasswordSchema`, `userListQuerySchema`; `UserSummary`, `UserDetail`; auth error codes from spec §7.1.
- **Covers:** A1, spec §4.4, §7
- **Done when:** schema unit tests pass (boundaries 7/8/128/129 chars, email normalization, name trimming).

### [ ] T-1.3 Pure auth domain rules
- **Depends on:** T-1.2
- **Files:** `apps/api/src/modules/auth/auth.domain.ts`
- **Do:** `normalizeEmail`, `nextThrottleState`, `isLocked`, `checkDeactivate`, `checkRoleChange`, `checkAdminReset`, `isAllowedWhilePasswordChangeRequired` (plan §4.3).
- **Covers:** AU-R4, AU-R6, AU-R13, AU-R14, AU-R15
- **Done when:** domain unit tests pass with 100% branch coverage of this file.

### [ ] T-1.4 Password hashing
- **Depends on:** T-0.4
- **Files:** `apps/api/src/modules/auth/password.ts`
- **Do:** `hashPassword`, `verifyPassword`, `dummyVerify` with argon2id.
- **Covers:** AU-R2
- **Done when:** hash never equals input; verify true/false correct; `dummyVerify` always resolves `false`.

### [ ] T-1.5 Session store and session middleware
- **Depends on:** T-1.1
- **Files:** `apps/api/src/modules/auth/{session.store.ts,session.service.ts}`, `apps/api/src/app.ts`
- **Do:** `PrismaSessionStore` (`get`, `set`, `destroy`, `touch`; `userId` column; ignores expired); `destroyAllForUser`, `destroyOthers`; wire `express-session` with plan §4.4 options; hourly expired-row cleanup in `server.ts`.
- **Covers:** A2, AU-R8, AU-R11, AU-R12
- **Done when:** store tests pass (save/load, expiry, touch extends expiry, destroy by user, destroy others keeps one).

### [ ] T-1.6 Users repository
- **Depends on:** T-1.1
- **Files:** `apps/api/src/modules/auth/users.repository.ts`, `apps/api/test/helpers/users.ts`
- **Do:** find by id / email, create, update, count active Admins, search (Member and Admin projections, pagination). Test helper `createUser({ role, password, mustChangePassword, isActive })`.
- **Covers:** spec §4.1, §4.4
- **Done when:** repository integration tests pass.

### [ ] T-1.7 Login throttle
- **Depends on:** T-1.3, T-1.1
- **Files:** `apps/api/src/modules/auth/login-throttle.ts`
- **Do:** load / record failure / clear, using `nextThrottleState` and the injected clock.
- **Covers:** AU-R4
- **Done when:** integration tests with fake clock pass (lock on 5th failure, refusal while locked, unlock after 15 min, window reset after 15 min, success clears).

### [ ] T-1.8 Login, logout, me, requireAuth, origin check
- **Depends on:** T-1.4, T-1.5, T-1.6, T-1.7
- **Files:** `apps/api/src/modules/auth/{auth.routes.ts,auth.controller.ts,auth.service.ts}`, `apps/api/src/modules/auth/middleware/{require-auth.ts,origin-check.ts}`, `apps/api/src/app.ts`, `apps/api/test/helpers/auth.ts`
- **Do:** `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` per plan §4.6; `requireAuth` (load user each request, inactive → destroy + 401, AU-R6 gate); origin check; middleware order per plan §4.5; test helper `loginAs(user)`.
- **Covers:** AUTH-1, AUTH-3, AU-R1, AU-R3, AU-R4, AU-R5, AU-R6, UC-1 – UC-4
- **Done when:** UC-1 – UC-4 tests pass, including generic error, lock + `Retry-After`, session regeneration, expired session = 401, foreign `Origin` = 403.

### [ ] T-1.9 Change own password
- **Depends on:** T-1.8
- **Files:** `apps/api/src/modules/auth/{auth.routes.ts,auth.controller.ts,auth.service.ts}`
- **Do:** `POST /auth/change-password` per plan §4.6.
- **Covers:** AUTH-6, AU-R7, AU-R8, UC-5
- **Done when:** UC-5 tests pass, including other sessions ended, current session kept, `mustChangePassword` cleared.

### [ ] T-1.10 Admin user management
- **Depends on:** T-1.8
- **Files:** `apps/api/src/modules/auth/{users.routes.ts,users.controller.ts,users.service.ts}`, `apps/api/src/modules/auth/middleware/require-admin.ts`, `apps/api/src/modules/auth/ports/commander-check.ts`, `apps/api/src/app.ts`
- **Do:** `POST /users`, `PATCH /users/:id`, `POST /users/:id/deactivate`, `/reactivate`, `/reset-password`; `requireAdmin`; Serializable transactions with one retry for Admin-count checks; `CommanderCheck` port with default; emit `user.deactivated` after commit; structured admin action logs.
- **Covers:** AUTH-4, AUTH-7, AUTH-8, AU-R9 – AU-R17, UC-6 – UC-9
- **Done when:** UC-6 – UC-9 tests pass, including `EMAIL_TAKEN`, `LAST_ADMIN`, `SELF_ACTION_NOT_ALLOWED`, `USER_IS_COMMANDER` (stub port), idempotent deactivate/reactivate, sessions ended, event emitted once.

### [ ] T-1.11 User directory and `getActiveUserOrThrow`
- **Depends on:** T-1.10
- **Files:** `apps/api/src/modules/auth/{users.routes.ts,users.controller.ts,users.service.ts}`
- **Do:** `GET /users`, `GET /users/:id` with Member vs Admin projections; `userService.getActiveUserOrThrow`, `userService.searchActive` for other modules.
- **Covers:** A9, AU-R16, UC-10
- **Done when:** UC-10 tests pass (Member never sees inactive users, `appRole` or other Admin-only fields; Admin filters work; pagination shape matches `CONTEXT.md` §6.4).

### [ ] T-1.12 Seed script
- **Depends on:** T-1.4, T-1.6
- **Files:** `apps/api/prisma/seed.ts`, `apps/api/package.json`
- **Do:** Zod-checked env; upsert first Admin (no change on re-run); demo Members `alice@example.test`, `bob@example.test` with `SEED_DEMO_PASSWORD`.
- **Covers:** AUTH-5, AU-R18, UC-11
- **Done when:** running seed twice leaves exactly one Admin and two demo Members; missing env var exits non-zero with a clear message; backend coverage ≥ 80% on `src/modules/**`.

---

## Phase 2 — Auth Frontend (plan §5)

### [ ] T-2.1 Auth hooks and global 401 handling
- **Depends on:** T-0.7, T-1.8
- **Files:** `apps/web/src/features/auth/hooks/*`, `apps/web/src/lib/api.ts`
- **Do:** `useMe`, `useLogin`, `useLogout`, `useChangePassword`; any `401` clears the query cache and sends the user to `/login`.
- **Covers:** UC-3
- **Done when:** hook tests with mocked fetch pass.

### [ ] T-2.2 Login page
- **Depends on:** T-2.1
- **Files:** `apps/web/src/features/auth/LoginPage.tsx`
- **Do:** form with shared `loginSchema`; generic error for `INVALID_CREDENTIALS`; lock message from `Retry-After`; redirect to `next` or `/`.
- **Covers:** UC-1
- **Done when:** component tests pass for success, invalid credentials, locked, validation errors.

### [ ] T-2.3 Route guards and change-password page
- **Depends on:** T-2.2
- **Files:** `apps/web/src/features/auth/{RequireAuth.tsx,RequirePasswordChanged.tsx,RequireAdmin.tsx,ChangePasswordPage.tsx}`, `apps/web/src/app/router.tsx`
- **Do:** guards and routes per plan §5.1; forced mode with only form + logout.
- **Covers:** UC-3, UC-5, AU-R6
- **Done when:** guard redirect tests pass; change-password tests pass for success, wrong current password, same password.

### [ ] T-2.4 App shell
- **Depends on:** T-2.3
- **Files:** `apps/web/src/app/layout.tsx`, `apps/web/src/components/UserMenu.tsx`
- **Do:** top bar, nav with Admin-only Users link, user menu (name, role badge, change password, logout); laptop and tablet widths.
- **Covers:** spec §8, NFR-4
- **Done when:** Users link shows for Admin only; logout returns to `/login`.

### [ ] T-2.5 Users admin page
- **Depends on:** T-2.4, T-1.11
- **Files:** `apps/web/src/features/users/*`
- **Do:** table with search + filters; create, edit, reset-password dialogs; deactivate confirm; reactivate; error messages for `EMAIL_TAKEN`, `LAST_ADMIN`, `SELF_ACTION_NOT_ALLOWED`, `USER_IS_COMMANDER`.
- **Covers:** UC-6 – UC-10, spec §8
- **Done when:** component tests pass for each dialog's success and error paths.

### [ ] T-2.6 End-to-end journeys
- **Depends on:** T-2.5, T-1.12, T-0.8
- **Files:** `e2e/auth.spec.ts`
- **Do:** journeys from plan §6: seeded Admin logs in → creates user → new user logs in → forced change → home; Admin deactivates user → user's next action sends them to login; unauthenticated visit to `/admin/users` → login.
- **Covers:** AUTH-1, AUTH-3, AUTH-4, AUTH-6, AUTH-7
- **Done when:** Playwright suite passes against `docker compose up` + seed.

### [ ] T-2.7 Module wrap-up
- **Depends on:** T-2.6
- **Files:** `README.md`, `modules/auth/tasks.md`
- **Do:** full check: `npm run lint`, `npm test` (all workspaces, coverage gate), `npm run test:e2e`, clean `docker compose up` from scratch; update README (seeded accounts, how to reset a password); tick all tasks.
- **Done when:** all checks green; every test case in `testcases.md` marked passing.

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| AUTH-1 | T-1.8, T-2.2, T-2.6 |
| AUTH-2 | T-1.4 |
| AUTH-3 / NFR-1 | T-1.8, T-2.1, T-2.3 |
| AUTH-4 | T-1.10, T-1.11, T-2.5 |
| AUTH-5 | T-1.12 |
| AUTH-6 | T-1.9, T-2.3 |
| AUTH-7 | T-1.10, T-2.5 |
| AUTH-8 | T-1.3, T-1.7, T-1.10 |
| NFR-4 | T-2.4 |
| NFR-5 | T-0.5, T-1.3, T-1.12 |
| NFR-7 | T-0.3, T-0.8 |

## Next Step

**Gate:** human approval of this `tasks.md`. Then `modules/auth/testcases.md`.
