# Session 9 (subagent): auth module implementation

Agent: Claude Sonnet 5.5 subagent, launched by the main session to implement `modules/auth/tasks.md`.
Date: 2026-12-03. Branch: `main` (no branches, no worktrees).

## 1. Task prompt (abridged)

Implement every task in `modules/auth/tasks.md` in order (Phase 0 Foundation, Phase 1 auth backend, Phase 2 auth
frontend), after reading `CLAUDE.md`, `CONTEXT.md`, `REQUIREMENTS.md` and the approved `modules/auth/{spec,plan,tasks,testcases}.md`.
Make the cases in `testcases.md` pass (Vitest unit, Supertest API, React Testing Library). Honor `CONTEXT.md` section 10
contracts (`CommanderCheck` default, event bus, `AppError` helpers, shared enums, `createApp` dependency injection)
because the six later modules build on these interfaces.

Rules: one Conventional Commit per task (`<type>(auth): <task title> [T-x.y]`, with the `Co-Authored-By` line),
`git pull --ff-only` then `git push origin main` after each, stage only the task's files, tick the task checkbox in the same
commit, never commit secrets, never force-push, leave `sessions/incidents-duplicate-session-14eda2a5.md` alone. Stay in each
task's scope and report deviations instead of diverging silently. Check the environment first (Node, Docker, Postgres);
if no database is reachable, still write every integration test, run everything that can run, and report honestly what
could not run. Finish with this export and a short report.

## 2. Environment found

| Check | Result |
|-------|--------|
| Node / npm | v24.15.0 / 11.12.1 (repo needs >= 22: ok) |
| `docker --version` | command not found |
| `psql --version` | command not found |
| Local Postgres service / port 5432 | none; `Test-NetConnection localhost -Port 5432` false |
| Python | not installed (used Node scripts for file patching) |

No database was available. I tried to start a throwaway embedded Postgres (npm package `embedded-postgres` installed in
`C:\tmp\pgdev`, outside the repo); the permission classifier denied launching it, twice. I did not work around that denial.
Consequence: every test that needs Postgres was written but never executed.

## 3. Chronological log

| Task | Commit | What was done |
|------|--------|---------------|
| T-0.1 | `dd10bd7` | Root tooling already existed from `9eeed01`. Verified `npm install` and `npm run lint`; ticked the task |
| T-0.2 | `12a9336` | `@im/shared` skeleton: `ErrorBody`, `ErrorCode`, `Paginated<T>`, `paginationQuerySchema`; 4 unit tests; root `typecheck` script |
| T-0.3 | `211b9d5` | `docker-compose.yml` with `db` (postgres:16, healthcheck) and `docker/postgres/init.sql` creating `incident` and `incident_test` |
| T-0.4 | `167c438` | API shell: `config`, `createApp(deps)`, `server`, `logger`, `errors`, `error-handler`, `validate`, `db`, `event-bus`, `clock`, `/health`, JSON 404. Smoke-checked in-process: health 503 without DB, 404 body, config error message |
| T-0.5 | `6780d77` | Vitest projects `unit` and `integration`, global setup (`prisma migrate reset`), `createTestApp`, fake clock, capturing logger, `truncate`; 10 unit tests pass; integration tests written |
| T-0.6 | `0a4f157` | Vite + React + TS + Tailwind v4, hand-written shadcn/ui components, router, providers, `lib/api.ts`, query client. `vite build` ok; dev proxy verified with a stub API |
| T-0.7 | `356b014` | Vitest + jsdom + RTL setup, Playwright config, smoke test; `lib/api.ts` tests (8); Playwright smoke passes against the web dev server (Chromium installed) |
| T-0.8 | `69f7144` | `api` and `web` compose services, `README.md` "Run locally". Compose YAML parsed with js-yaml; not run (no Docker) |
| T-1.1 | `4a5286a` | Prisma schema (plan 4.1 exactly) and first migration `20261203120000_auth_init`, generated with `prisma migrate diff` (no DB); schema tests written |
| T-1.2 | `40f210a` | Shared auth enums, schemas, types, `AuthErrorCode`; 10 tests |
| T-1.3 | `0bd19fb` | `auth.domain.ts`; 23 unit tests, 100% line and branch coverage of the file |
| T-1.4 | `bb6ecc9` | `password.ts` (argon2id, `dummyVerify`, injectable `PasswordHasher`); 5 tests |
| T-1.5 | `43230bb` | `PrismaSessionStore`, `SessionService`, session middleware, hourly cleanup in `server.ts`, `createServices`; store tests written |
| T-1.6 | `8294556` | `usersRepository` (db-first signatures), `toUserDetail`/`toUserSummary`, `createUser` test helper; tests written |
| T-1.7 | `9838686` | `login-throttle.ts` (Serializable, retries); rule added to domain: a failure while locked keeps the lock; tests written |
| T-1.8 | `ec83cd8` | Login, logout, me, `requireAuth`, origin check, `loginAs` helper; 29 API tests written (incl. TC-1.5-08..11, TC-1.7-01..07) |
| T-1.9 | `b2c0b8b` | `POST /auth/change-password`; 9 API tests written |
| T-1.10 | `65cafc2` | Admin user management, `requireAdmin`, `CommanderCheck` port, `user.deactivated` after commit; 29 API tests written, incl. both race cases |
| T-1.11 | `9252265` | `GET /users`, `GET /users/:id`, `getActiveUserOrThrow`, `searchActive`, `lockActiveUser`; 19 API tests written |
| T-1.12 | `0ebac6e` | `prisma/seed.ts` (exported `seed`, `parseSeedEnv`); missing-variable exit verified by hand; 5 tests written |
| T-2.1 | `e07d855` | `useMe`, `useLogin`, `useLogout`, `useChangePassword`, `lib/session-expiry.ts` (global 401); 7 tests |
| T-2.2 | `23e14f5` | `LoginPage`, message helpers; 11 tests |
| T-2.3 | `aac9509` | Guards, `ChangePasswordPage`, final route table; 17 tests |
| T-2.4 | `be4d5cb` | App shell layout and `UserMenu`; 7 tests |
| T-2.5 | `1113501` | Users admin page, dialogs, hooks, error messages; 15 tests |
| T-2.6 | `934d265` | `e2e/auth.spec.ts` (TC-2.6-01..06, 7 Playwright tests). Lists correctly; not run |
| T-2.7 | `31c182e` | README (seeded accounts, password reset, test instructions), e2e smoke fix. Left `[~]`, see deviations |

## 4. Verification commands and real outcomes

Final run on `main` at `31c182e`:

| Command | Outcome |
|---------|---------|
| `npm run lint` | clean (eslint exit 0) |
| `npm run typecheck` | clean in `@im/shared`, `@im/api`, `@im/web` |
| `npm run build` | ok: shared `tsc`, api `tsc --noEmit`, web `tsc` + `vite build` (warns about a chunk over 500 kB) |
| `npx prettier --check .` | all files formatted |
| `npm test -w packages/shared` | 2 files, 14 tests passed |
| `npm run test:unit -w apps/api` | 5 files, 39 tests passed |
| `npm test -w apps/web` | 7 files, 65 tests passed |
| `npm test -w apps/api` (all projects) | fails in global setup: `P1001 Can't reach database server at localhost:5432` |
| `npm test` (root) | shared and web pass; api fails with the same P1001 |
| `E2E_START_WEB=1 npx playwright test smoke` | 1 passed (web dev server only) |
| `npx playwright test --list` | 8 tests in 2 files listed (auth.spec.ts parses) |
| `prisma validate`, `prisma generate`, `prisma migrate diff --script` | ok |
| `tsx prisma/seed.ts` with `SEED_ADMIN_EMAIL=` | prints the message naming `SEED_ADMIN_EMAIL`, exit 1 |

Not run (need Postgres): 127 integration test cases in 10 files under `apps/api/src` (`*.api.test.ts`, `*.int.test.ts`),
the 80% coverage gate (`TC-1.12-05`), the Playwright journeys `TC-2.6-01..06`, and `docker compose up` (`TC-0.8-01`,
`TC-2.7-02`).

## 5. Deviations and choices

1. **T-0.1** was already satisfied by commit `9eeed01`; only ticked.
2. **`@im/shared` resolution.** API and web resolve it to `packages/shared/src` through tsconfig `paths` and a Vite/Vitest
   alias, so nothing needs building first. The package still builds to `dist/` with `tsc`. The API `build` script is
   `tsc --noEmit` (the API runs through `tsx`).
3. **Vitest has two projects in `apps/api`:** `unit` (`*.test.ts`) and `integration` (`*.api.test.ts`, `*.int.test.ts`,
   with the DB reset global setup). `npm test` runs both; `npm run test:unit` needs no database.
4. **Web libraries.** Versions: Vite 7, Vitest 3, Prisma 6.19, Express 5, Zod 3, Tailwind 4. shadcn components are
   hand-written (no CLI): `button input label card dialog table badge dropdown-menu`, plus Sonner for the `toast` and a
   styled native `<select>`.
5. **Cookie lifetime.** `express-session` sends `Expires`, not `Max-Age`. `TC-1.5-08` asserts `Expires` is 12 h ahead.
6. **Auth attached per router, not globally.** `requireAuth` is mounted inside each router, so an unknown route returns
   `404` without a session (`TC-0.5-02`). `POST /auth/logout` sits before `requireAuth` so logout without a session is `204`.
7. **CONTEXT section 10 C1 order for `/users/:id` admin routes:** the service loads the target (`404`) before the Admin check
   (`403`). `requireAdmin` is used only on `POST /users`.
8. **`getActiveUserOrThrow`:** unknown user `404 NOT_FOUND`, inactive user `409 USER_INACTIVE`. `lockActiveUser` (spec 9.1) was
   added in T-1.11 next to the two functions named in the task.
9. **`authenticateSocket(handshake)` (spec 9.1) is not implemented.** No task in `tasks.md` covers it; the `realtime`
   build must add it (cookie unsign, `sessionStore.get`, load the user, reject inactive users).
10. **Extra code/rules:** `AuthErrorCode.CONCURRENT_MODIFICATION` (retry exhausted on Admin-count checks); a failed login while
    an email is already locked leaves the lock unchanged (otherwise parallel guesses could clear it); throttle writes retry up
    to 8 times under Serializable.
11. **Web extras:** `lib/session-expiry.ts` installs the global 401 redirect. `/auth/me` and `/auth/login` are excluded from it
    (the route guard and the login form handle their own 401s; including them loops).
12. **Web tests use `MemoryRouter` + `useRoutes`,** not `createMemoryRouter`: jsdom's `AbortSignal` is rejected by Node's
    `Request`, which the data-router `navigate()` creates. The production app uses `createBrowserRouter` on the same routes.
13. **E2E smoke test** now opens `/login` and ignores the expected logged-out `/auth/me` console message.
14. **T-2.7 is `[~]`, not `[x]`.** Its done-when (all checks green, clean compose, every test case passing) cannot be shown here.
    Tasks T-0.5, T-0.8, T-1.1, T-1.5..T-1.12 and T-2.6 are ticked, but their DB-backed or Docker-backed parts are unverified;
    each commit message says so.
15. **Migration SQL** was generated with `prisma migrate diff` (no DB) and has never been applied.

## 6. Open issues

- Run the whole suite once against a real Postgres (`docker compose up db`, then `npm test`, `npm run test:coverage -w apps/api`,
  `npm run test:e2e` after `docker compose up` and `npm run db:seed`) and fix whatever fails. The riskiest cases are the two
  concurrency tests (`TC-1.10-10`, `TC-1.10-18`, they rely on Serializable conflicts becoming `P2034`) and the throttle
  parallelism test.
- `docker compose up` was never executed (healthcheck, shared `node_modules` volumes, `dotenv -e ../../.env` when `.env` is
  absent inside the container).
- Add `authenticateSocket` in the `realtime` build (item 9).
- The web bundle is one chunk over 500 kB (Vite warning); split routes later if it matters.
