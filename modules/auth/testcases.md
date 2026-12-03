# modules/auth/testcases.md — Identity and Access: Test Cases

Status: **DRAFT — awaiting human approval**
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) and [`tasks.md`](./tasks.md) (both approved). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-1.8-03` belongs to task T-1.8. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `I` API integration (Vitest + Supertest + test DB) · `S` session store (Vitest + test DB) · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright) · `M` manual check
- **Covers:** requirement (`AUTH-n`, `NFR-n`), rule (`AU-Rn`), use case (`UC-n`) or decision (`An`) from `spec.md`.
- Time-based cases use the injected clock. No real waiting.
- "Error `X`" means the response body is `{ "error": { "code": "X", ... } }` per `CONTEXT.md` §6.4.
- Default fixtures: `admin` (active Admin), `admin2` (second active Admin), `member` (active Member), `inactive` (deactivated Member). All with known passwords.

---

## Phase 0 — Foundation

### T-0.2 Shared package

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-0.2-01 | U | `paginationQuerySchema` parses `{}` | `{ page: 1, pageSize: 20 }` | CONTEXT §6.4 |
| TC-0.2-02 | U | Parses `{ page: "2", pageSize: "50" }` | Numbers `2`, `50` | CONTEXT §6.4 |
| TC-0.2-03 | U | `pageSize` 0, 101; `page` 0 | Each rejected | CONTEXT §6.4 |
| TC-0.2-04 | U | `pageSize` 100 | Accepted | CONTEXT §6.4 |

### T-0.4 / T-0.5 API shell

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-0.5-01 | I | `GET /api/v1/health` with no session | `200`, DB reachable | Plan §3.3 |
| TC-0.5-02 | I | `GET /api/v1/does-not-exist` | `404`, error `NOT_FOUND` in standard shape | CONTEXT §6.4 |
| TC-0.5-03 | I | A test route throws a plain `Error` | `500`, error `INTERNAL_ERROR`, generic message, no stack trace in body | CONTEXT §6.7 |
| TC-0.5-04 | I | A test route with `validate()` gets a bad body | `400`, error `VALIDATION_ERROR`, `details` names the bad field | CONTEXT §6.4 |
| TC-0.5-05 | I | Request without `X-Request-Id` / with `X-Request-Id: abc` | Response has a generated ID / echoes `abc` | CONTEXT §6.7 |
| TC-0.5-06 | U | Config loaded without `DATABASE_URL` | Throws; message names `DATABASE_URL` | Plan §3.3 |
| TC-0.5-07 | U | Logger logs an object with `password`, `newPassword`, `cookie` | Those values are redacted in output | CONTEXT §6.7 |
| TC-0.5-08 | U | Event queued inside a transaction that commits / rolls back | Delivered once after commit / never delivered | Plan §3.3 |

### T-0.7 Web and end-to-end setup

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-0.7-01 | U | `api.get('/x')` | `fetch` called with `credentials: 'include'` and JSON `Accept` | Plan §3.4 |
| TC-0.7-02 | U | Server returns `409` with standard error body | Throws `ApiError` with `status`, `code`, `message`, `details` | Plan §3.4 |
| TC-0.7-03 | U | Server returns `502` with HTML body | Throws `ApiError` with `status: 502`, `code: 'UNKNOWN'` | Plan §3.4 |
| TC-0.7-04 | E | Open the web app | Page loads without console errors | Plan §3.6 |

### T-0.8 Full stack

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-0.8-01 | M | Clean clone → `cp .env.example .env` → `docker compose up` | `db` healthy, `http://localhost:3000/api/v1/health` = `200`, `http://localhost:5173` loads | NFR-7 |

---

## Phase 1 — Auth Backend

### T-1.1 Data model

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | I | Run migrations on an empty DB | Succeeds; tables `users`, `sessions`, `login_throttles` exist | Spec §4 |
| TC-1.1-02 | I | Insert two users with the same (normalized) email | Second insert fails on unique constraint | AU-R17 |

### T-1.2 Shared auth schemas

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `passwordSchema` with 7 / 8 / 128 / 129 chars | Reject / accept / accept / reject | A1 |
| TC-1.2-02 | U | `passwordSchema` with `"abcdefgh"` (letters only) | Accepted (no character-class rules) | A1 |
| TC-1.2-03 | U | `emailSchema` with `"  Alice@Example.COM "` | Returns `"alice@example.com"` | Spec §4.1 |
| TC-1.2-04 | U | `emailSchema` with `"not-an-email"` / 255-char address | Rejected | Spec §4.1 |
| TC-1.2-05 | U | `nameSchema` with `"  Bob  "` / `""` / `"   "` / 101 chars | `"Bob"` / reject / reject / reject | Spec §4.1 |
| TC-1.2-06 | U | `createUserSchema` with `appRole: "OWNER"` | Rejected | Spec §4.1 |
| TC-1.2-07 | U | `updateUserSchema` with `{}` | Rejected (needs `name` or `appRole`) | UC-7 |
| TC-1.2-08 | U | `loginSchema` with a 3-char password | Accepted (policy is not applied at login, only non-empty) | UC-1 |

### T-1.3 Pure domain rules

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.3-01 | U | `normalizeEmail("  A@B.Com ")` | `"a@b.com"` | Spec §4.1 |
| TC-1.3-02 | U | `nextThrottleState(empty, failure, t0)` | `failedCount 1`, `windowStart t0`, not locked | AU-R4 |
| TC-1.3-03 | U | 4th failure within 15 min | `failedCount 4`, not locked | AU-R4 |
| TC-1.3-04 | U | 5th failure within 15 min at `t` | `lockedUntil = t + 15 min`, count and window reset | AU-R4 |
| TC-1.3-05 | U | Failure 16 min after `windowStart` with count 4 | New window: `failedCount 1` | AU-R4 |
| TC-1.3-06 | U | Success after 3 failures | Cleared state | AU-R4 |
| TC-1.3-07 | U | `isLocked` with `lockedUntil` 10 min ahead / in the past / exactly now | `locked, retryAfterSeconds 600` / not locked / not locked | AU-R4 |
| TC-1.3-08 | U | `checkDeactivate` where actor = target | `SELF_ACTION_NOT_ALLOWED` | AU-R14 |
| TC-1.3-09 | U | `checkDeactivate` with commanded incidents `[INC-0001]` | `USER_IS_COMMANDER` with that list | AU-R15 |
| TC-1.3-10 | U | `checkDeactivate` of an active Admin when `activeAdminCount = 1` | `LAST_ADMIN` | AU-R13 |
| TC-1.3-11 | U | `checkDeactivate` of an Admin with `activeAdminCount = 2`; of a Member | `ok`; `ok` | AU-R13 |
| TC-1.3-12 | U | `checkDeactivate` that is self **and** commander **and** last Admin | `SELF_ACTION_NOT_ALLOWED` (order: self → commander → last Admin) | AU-R13–15 |
| TC-1.3-13 | U | `checkDeactivate` of an already inactive user | `ok` (idempotent) | UC-8 |
| TC-1.3-14 | U | `checkRoleChange` self | `SELF_ACTION_NOT_ALLOWED` | AU-R14 |
| TC-1.3-15 | U | `checkRoleChange` demote active Admin, `activeAdminCount = 1` / `2` | `LAST_ADMIN` / `ok` | AU-R13 |
| TC-1.3-16 | U | `checkRoleChange` promote Member; demote inactive Admin; same role | `ok` each | UC-7 |
| TC-1.3-17 | U | `checkAdminReset` self / other | `SELF_ACTION_NOT_ALLOWED` / `ok` | AU-R14 |
| TC-1.3-18 | U | `isAllowedWhilePasswordChangeRequired` for `GET /auth/me`, `POST /auth/change-password`, `POST /auth/logout` | `true` each | AU-R6 |
| TC-1.3-19 | U | Same for `GET /users`, `GET /auth/change-password`, `POST /users` | `false` each | AU-R6 |

### T-1.4 Password hashing

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.4-01 | U | `hashPassword("secret123")` | Not equal to input; starts with `$argon2id$` | AU-R2 |
| TC-1.4-02 | U | Hash the same password twice | Two different hashes (salted) | AU-R2 |
| TC-1.4-03 | U | `verifyPassword` with right / wrong password | `true` / `false` | AU-R2 |
| TC-1.4-04 | U | `dummyVerify()` | Resolves `false` | Spec §10 |

### T-1.5 Sessions

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.5-01 | S | `set` a session with `userId`, then `get` | Same data back; `user_id` column filled | Spec §4.2 |
| TC-1.5-02 | S | `get` a row whose `expiresAt` is in the past | `null` | A2 |
| TC-1.5-03 | S | `touch` | `expiresAt` moves later | A2 |
| TC-1.5-04 | S | `destroy(sid)` | Row gone | UC-2 |
| TC-1.5-05 | S | `destroyAllForUser(u1)` with 2 sessions for `u1` and 1 for `u2` | `u1` rows gone, `u2` row kept | AU-R11, AU-R12 |
| TC-1.5-06 | S | `destroyOthers(u1, sidA)` with sessions `sidA`, `sidB` | Only `sidA` remains | AU-R8 |
| TC-1.5-07 | S | Expired-row cleanup with 1 expired and 1 live row | Only the expired row deleted | Plan §4.4 |
| TC-1.5-08 | I | Login response `Set-Cookie` | Name `im.sid`, `HttpOnly`, `SameSite=Lax`, `Max-Age=43200`; no `Secure` in test env | A2, Spec §10 |
| TC-1.5-09 | I | Same with `NODE_ENV=production` config | Cookie has `Secure` | Spec §10 |
| TC-1.5-10 | I | Logged-in request → `expiresAt` checked before and after | `expiresAt` moves forward (rolling) | A2 |
| TC-1.5-11 | I | Session row's `expiresAt` set into the past, then `GET /auth/me` | `401 UNAUTHENTICATED` | A2, UC-3 |

### T-1.6 Users repository

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.6-01 | I | `countActiveAdmins` with 2 active + 1 inactive Admin | `2` | AU-R13 |
| TC-1.6-02 | I | Member search `q = "ali"` matches `Alice` (name) and `x@alibaba.test` (email) | Both returned, case-insensitive | A9 |
| TC-1.6-03 | I | Member search when a matching user is inactive | Inactive user not returned | A9 |
| TC-1.6-04 | I | Member projection | Only `id`, `name`, `email` selected | Spec §4.4 |

### T-1.7 Login throttle

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.7-01 | I | 5 wrong passwords for `member`, then the correct one | 5× `401`, then `429 TOO_MANY_ATTEMPTS` | AU-R4 |
| TC-1.7-02 | I | Same, then clock + 15 min, correct password | `200` | AU-R4 |
| TC-1.7-03 | I | 5 failures for an email with no account, 6th attempt | `429` (unknown emails throttled too) | AU-R4, Spec §4.3 |
| TC-1.7-04 | I | 3 failures, 1 success, then 4 failures | No lock (success cleared the count) | AU-R4 |
| TC-1.7-05 | I | Failures as `Member@x.test`, `member@x.test `, `MEMBER@X.TEST` (5 total) | Locked: variants share one counter | AU-R4 |
| TC-1.7-06 | I | 4 failures, clock + 16 min, 4 more failures | No lock (window restarted) | AU-R4 |
| TC-1.7-07 | I | `429` response headers | `Retry-After` is a whole number of seconds ≤ 900 | Spec §7.1 |

### T-1.8 Login, logout, me, access control, origin check

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.8-01 | I | `POST /auth/login` with correct credentials | `200` `UserDetail`; `Set-Cookie im.sid`; body has no `passwordHash`; `lastLoginAt` updated | AUTH-1, UC-1 |
| TC-1.8-02 | I | Login with `"  MEMBER@X.TEST "` | `200` | UC-1 |
| TC-1.8-03 | I | Wrong password / unknown email / `inactive` with correct password | All `401 INVALID_CREDENTIALS` with **identical** bodies | AU-R3 |
| TC-1.8-04 | I | Unknown email | `dummyVerify` called once (spy) | Spec §10 |
| TC-1.8-05 | I | Missing `password` field | `400 VALIDATION_ERROR` | UC-1 |
| TC-1.8-06 | I | Logged in as `member`, then log in as `admin` on the same agent | Session ID changes; old session ID no longer works | AU-R5 |
| TC-1.8-07 | I | Login as a user with `mustChangePassword = true` | `200`, body `mustChangePassword: true` | UC-1, AU-R6 |
| TC-1.8-08 | I | `POST /auth/logout` while logged in, then `GET /auth/me` | `204`, cookie cleared; then `401` | AUTH-1, UC-2 |
| TC-1.8-09 | I | `POST /auth/logout` without a session | `204` | UC-2 |
| TC-1.8-10 | I | `GET /auth/me` with / without session | `200 UserDetail` / `401 UNAUTHENTICATED` | UC-4, UC-3 |
| TC-1.8-11 | I | `GET /users`, `POST /users`, `PATCH /users/:id` without a session | `401 UNAUTHENTICATED` each | AUTH-3, AU-R1 |
| TC-1.8-12 | I | Logged-in `member` is set inactive directly in the DB; next `GET /auth/me` | `401`; that session row deleted | AU-R12 |
| TC-1.8-13 | I | `mustChangePassword` user calls `GET /users` / `GET /auth/me` / `POST /auth/logout` | `403 PASSWORD_CHANGE_REQUIRED` / `200` / `204` | AU-R6 |
| TC-1.8-14 | I | `POST /auth/login` with `Origin: https://evil.test` | `403 FORBIDDEN`; no session created | P3 |
| TC-1.8-15 | I | `POST /auth/login` with `Origin` = `WEB_ORIGIN` / with no `Origin` | Normal handling (`200` with valid credentials) | P3 |
| TC-1.8-16 | I | `GET /auth/me` with `Origin: https://evil.test` (logged in) | `200` (origin check applies to state-changing methods only) | P3 |
| TC-1.8-17 | I | Login with a captured logger | Log output contains no password value and no session ID | CONTEXT §6.7 |

### T-1.9 Change own password

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.9-01 | I | Correct current password + valid new one | `204`; login with old password `401`, with new `200` | AUTH-6, UC-5 |
| TC-1.9-02 | I | Same user logged in on agents A and B; A changes password | B's next request `401`; A's `GET /auth/me` `200` | AU-R8 |
| TC-1.9-03 | I | Agent A's session ID before vs after the change | Different | AU-R8 |
| TC-1.9-04 | I | `mustChangePassword` user changes password, then `GET /users` | `200`; `mustChangePassword` now `false` | AU-R6, UC-5 |
| TC-1.9-05 | I | Wrong current password | `400 INVALID_CURRENT_PASSWORD`; hash unchanged | AU-R7 |
| TC-1.9-06 | I | New password equal to current | `400 VALIDATION_ERROR` | AU-R7 |
| TC-1.9-07 | I | New password of 7 chars | `400 VALIDATION_ERROR` | A1 |
| TC-1.9-08 | I | No session | `401` | AU-R1 |

### T-1.10 Admin user management

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.10-01 | I | `admin` `POST /users` `{ email: " New@X.test", name, appRole: MEMBER, temporaryPassword }` | `201 UserDetail`; email `new@x.test`; `isActive true`; `mustChangePassword true` | AUTH-4, AU-R10, UC-6 |
| TC-1.10-02 | I | New user logs in with the temporary password | `200`, `mustChangePassword: true` | AUTH-7, UC-6 |
| TC-1.10-03 | I | Stored `password_hash` of the new user | Not equal to the temporary password | AU-R2 |
| TC-1.10-04 | I | Create with an email that exists in another case / belongs to `inactive` | `409 EMAIL_TAKEN` each | AU-R17 |
| TC-1.10-05 | I | `member` calls `POST /users` | `403 FORBIDDEN` | AU-R9 |
| TC-1.10-06 | I | Create with a 7-char temporary password | `400 VALIDATION_ERROR` | A1 |
| TC-1.10-07 | I | `PATCH /users/:member` `{ name: "New Name" }` | `200`, name updated | UC-7 |
| TC-1.10-08 | I | Promote `member` to `ADMIN`; demote `admin2` while `admin` is active | `200` each | UC-7 |
| TC-1.10-09 | I | `admin` changes own `appRole` | `409 SELF_ACTION_NOT_ALLOWED` | AU-R14 |
| TC-1.10-10 | I | `admin` and `admin2` (only two active Admins) demote each other **at the same time** | Exactly one `200`; the other `409 LAST_ADMIN`; one active Admin remains | AU-R13 |
| TC-1.10-11 | I | `PATCH /users/<unknown uuid>` / `/users/not-a-uuid` | `404 NOT_FOUND` / `400 VALIDATION_ERROR` | UC-7 |
| TC-1.10-12 | I | `member` calls `PATCH`, `deactivate`, `reactivate`, `reset-password` | `403 FORBIDDEN` each | AU-R9 |
| TC-1.10-13 | I | Deactivate `member` (who is logged in on another agent) | `200`, `isActive false`, `deactivatedAt` set; member's agent gets `401`; member's login `401` | AUTH-4, AU-R12, UC-8 |
| TC-1.10-14 | I | Deactivate `member` with an event-bus spy | `user.deactivated { userId }` emitted exactly once, after commit | Spec §9.1 |
| TC-1.10-15 | I | Deactivate an already inactive user | `200`, no change, no event | UC-8 |
| TC-1.10-16 | I | `admin` deactivates self | `409 SELF_ACTION_NOT_ALLOWED` | AU-R14 |
| TC-1.10-17 | I | Stub `CommanderCheck` returns `[{ number: "INC-0001" }]` for `member`; deactivate | `409 USER_IS_COMMANDER`, `details` includes `INC-0001`; `member` still active | AU-R15 |
| TC-1.10-18 | I | `admin` and `admin2` deactivate each other **at the same time** | Exactly one `200`; the other `409 LAST_ADMIN` | AU-R13 |
| TC-1.10-19 | I | Reactivate `inactive` | `200`, `isActive true`, `deactivatedAt null`; can log in with old password | AU-R16, UC-8 |
| TC-1.10-20 | I | Reactivate an active user | `200`, no change | UC-8 |
| TC-1.10-21 | I | Reset `member`'s password (member logged in elsewhere) | `204`; member's agent `401`; old password `401`; temp password `200` with `mustChangePassword true` | AUTH-7, AU-R11, UC-9 |
| TC-1.10-22 | I | `admin` resets own password via admin endpoint | `409 SELF_ACTION_NOT_ALLOWED` | AU-R14, UC-9 |
| TC-1.10-23 | I | Each admin action with a captured logger | One `info` line with `event`, `actorId`, `targetUserId`; no password values | Spec §10 |

Note: with self-actions blocked (AU-R14), an Admin acting on **another** active Admin always leaves at least one active Admin. So `LAST_ADMIN` can only happen in a race. TC-1.10-10 and TC-1.10-18 cover the race; TC-1.3-10 and TC-1.3-15 cover the rule directly.

### T-1.11 User directory and `getActiveUserOrThrow`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.11-01 | I | `member` `GET /users` | Only active users; each item has exactly `id`, `name`, `email` | A9, UC-10 |
| TC-1.11-02 | I | `member` `GET /users?q=ALI` | Users whose name or email contains `ali`, case-insensitive | UC-10 |
| TC-1.11-03 | I | `member` `GET /users?isActive=false&appRole=ADMIN` | Filters ignored; still active users only, Member fields only | UC-10 |
| TC-1.11-04 | I | `admin` `GET /users` | Includes `inactive`; items are `UserDetail`; no `passwordHash` | UC-10 |
| TC-1.11-05 | I | `admin` `GET /users?isActive=false` / `?appRole=ADMIN` | Only inactive users / only Admins | UC-10 |
| TC-1.11-06 | I | 25 users, `?page=3&pageSize=10` | 5 items; `total 25`, `page 3`, `pageSize 10` | CONTEXT §6.4 |
| TC-1.11-07 | I | `?pageSize=101` | `400 VALIDATION_ERROR` | CONTEXT §6.4 |
| TC-1.11-08 | I | Results order | Sorted by name ascending | Plan §4.6 |
| TC-1.11-09 | I | `member` `GET /users/:id` for active / inactive / unknown user | `200 UserSummary` / `404` / `404` | UC-10 |
| TC-1.11-10 | I | `admin` `GET /users/:inactiveId` | `200 UserDetail` | UC-10 |
| TC-1.11-11 | I | `userService.getActiveUserOrThrow` for active / inactive / unknown | Returns user / throws / throws | AU-R16 |
| TC-1.11-12 | I | `userService.searchActive("a")` | Inactive users never returned | AU-R16 |

### T-1.12 Seed script

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.12-01 | I | Seed an empty DB with env vars set | 1 Admin (`mustChangePassword false`, can log in) + `alice@example.test`, `bob@example.test` Members | AUTH-5, AU-R18 |
| TC-1.12-02 | I | Run the seed twice | Still 1 Admin and 2 Members | AU-R18 |
| TC-1.12-03 | I | Second run with a different `SEED_ADMIN_PASSWORD` | Original password still works (existing Admin unchanged) | AU-R18 |
| TC-1.12-04 | I | Seed without `SEED_ADMIN_EMAIL` | Exits non-zero; message names `SEED_ADMIN_EMAIL`; no users created | UC-11 |
| TC-1.12-05 | M | `npm test -w apps/api -- --coverage` | Line coverage on `src/modules/**` ≥ 80% | NFR-5 |

---

## Phase 2 — Auth Frontend

### T-2.1 Hooks and 401 handling

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | C | `useMe` with API returning a user | Returns that user | UC-4 |
| TC-2.1-02 | C | Any API call returns `401` | Query cache cleared; navigates to `/login` | UC-3 |
| TC-2.1-03 | C | `useLogout` succeeds | Query cache cleared; navigates to `/login` | UC-2 |

### T-2.2 Login page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.2-01 | C | Valid submit at `/login?next=/admin/users` | Calls login; navigates to `/admin/users` | UC-1, UC-3 |
| TC-2.2-02 | C | Valid submit with no `next` | Navigates to `/` | UC-1 |
| TC-2.2-03 | C | API returns `401 INVALID_CREDENTIALS` | Shows "Invalid email or password." (does not say which) | AU-R3 |
| TC-2.2-04 | C | API returns `429` with `Retry-After: 600` | Shows "Too many attempts. Try again in 10 minutes." | AU-R4 |
| TC-2.2-05 | C | Submit with empty email | Field error shown; no request sent | UC-1 |
| TC-2.2-06 | C | Login response has `mustChangePassword: true` | Navigates to `/account/password` | AU-R6 |
| TC-2.2-07 | C | Already logged-in user opens `/login` | Redirected to `/` | Plan §5.1 |

### T-2.3 Guards and change-password page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.3-01 | C | Logged-out user opens `/admin/users` | Redirected to `/login?next=%2Fadmin%2Fusers` | AUTH-3, UC-3 |
| TC-2.3-02 | C | `mustChangePassword` user opens `/` | Redirected to `/account/password` | AU-R6 |
| TC-2.3-03 | C | Forced change-password page | Only the form and a logout button; no nav | AU-R6 |
| TC-2.3-04 | C | Member opens `/admin/users` | "Not allowed" page | AU-R9 |
| TC-2.3-05 | C | Change password success | Success toast; navigates to `/` | UC-5 |
| TC-2.3-06 | C | API returns `400 INVALID_CURRENT_PASSWORD` | Error on the current-password field | UC-5 |
| TC-2.3-07 | C | New and confirm fields differ | Client error; no request sent | UC-5 |
| TC-2.3-08 | C | New password of 7 chars | Client error from shared `passwordSchema`; no request sent | A1 |

### T-2.4 App shell

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.4-01 | C | Admin logged in / Member logged in | "Users" nav link shown / not shown | Spec §8 |
| TC-2.4-02 | C | User menu | Shows name and role badge; has Change password and Logout | Spec §8 |
| TC-2.4-03 | C | Click Logout | Calls logout; lands on `/login` | UC-2 |

### T-2.5 Users admin page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.5-01 | C | Page loads | Table shows name, email, role, active, last login | Spec §8 |
| TC-2.5-02 | C | Type in search / change filters | Request sent with `q` / `isActive` / `appRole`; table updates | UC-10 |
| TC-2.5-03 | C | Create dialog success | Dialog closes; new user in table; message tells Admin to share the temporary password | UC-6 |
| TC-2.5-04 | C | Create returns `409 EMAIL_TAKEN` | Error on email field; dialog stays open | UC-6 |
| TC-2.5-05 | C | Edit role returns `409 LAST_ADMIN` | Message: at least one active Admin is required | AU-R13 |
| TC-2.5-06 | C | Own row | Deactivate, role change and reset actions disabled | AU-R14 |
| TC-2.5-07 | C | Deactivate returns `409 USER_IS_COMMANDER` with `INC-0001`, `INC-0007` | Message lists both incident numbers | AU-R15 |
| TC-2.5-08 | C | Deactivate confirm → success; then Reactivate | Row shows inactive; then active again | UC-8 |
| TC-2.5-09 | C | Reset password success | Success message; dialog closes | UC-9 |

### T-2.6 End-to-end journeys

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.6-01 | E | Seeded Admin logs in → creates user → logs out → new user logs in with temp password → forced change → reaches home | Each step succeeds; new user ends on `/` | AUTH-1, AUTH-4, AUTH-6, AUTH-7 |
| TC-2.6-02 | E | Member logged in (browser A); Admin deactivates them (browser B); member clicks anything | Member sent to `/login` and can't log back in | AUTH-4, AU-R12 |
| TC-2.6-03 | E | Logged-out visit to `/admin/users` → log in as Admin | Lands on `/admin/users` | AUTH-3 |
| TC-2.6-04 | E | Member logged in | No "Users" link; direct visit to `/admin/users` shows "Not allowed" | AU-R9 |
| TC-2.6-05 | E | 5 wrong passwords on the login page | Lock message shown with minutes left | AU-R4 |
| TC-2.6-06 | E | Login page and users admin page at 1280 px and 768 px wide | No horizontal scroll; all controls reachable | NFR-4 |

### T-2.7 Wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.7-01 | M | `npm run lint && npm test && npm run test:e2e` from root | All pass; coverage gate met | NFR-5 |
| TC-2.7-02 | M | Fresh clone → README steps → log in with seeded Admin | Works as documented | NFR-7 |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| AUTH-1 | TC-1.8-01, -02, -08, TC-2.6-01 |
| AUTH-2 / AU-R2 | TC-1.4-01 – 03, TC-1.10-03 |
| AUTH-3 / AU-R1 / NFR-1 | TC-1.8-10, -11, TC-1.9-08, TC-2.3-01, TC-2.6-03 |
| AUTH-4 | TC-1.10-01, -13, TC-2.6-01, -02 |
| AUTH-5 / AU-R18 | TC-1.12-01 – 04 |
| AUTH-6 / AU-R7 / AU-R8 | TC-1.9-01 – 07, TC-2.3-05 – 08 |
| AUTH-7 / AU-R10 / AU-R11 | TC-1.10-01, -02, -21, TC-2.6-01 |
| AUTH-8: AU-R4 (throttle) | TC-1.3-02 – 07, TC-1.7-01 – 07, TC-2.2-04, TC-2.6-05 |
| AUTH-8: AU-R13 (last Admin) | TC-1.3-10, -11, -15, TC-1.10-10, -18, TC-2.5-05 |
| AUTH-8: AU-R14 (self-actions) | TC-1.3-08, -14, -17, TC-1.10-09, -16, -22, TC-2.5-06 |
| AUTH-8: AU-R15 (IC guard) | TC-1.3-09, TC-1.10-17, TC-2.5-07 |
| AUTH-8: AU-R16 (reactivation, history) | TC-1.10-19, TC-1.11-11, -12 |
| AU-R3 (generic error) | TC-1.8-03, -04, TC-2.2-03 |
| AU-R5 (new session ID) | TC-1.8-06 |
| AU-R6 (forced change) | TC-1.3-18, -19, TC-1.8-07, -13, TC-1.9-04, TC-2.2-06, TC-2.3-02, -03 |
| AU-R9 (Admin only) | TC-1.10-05, -12, TC-2.3-04, TC-2.6-04 |
| AU-R12 (deactivate ends sessions) | TC-1.8-12, TC-1.10-13, TC-2.6-02 |
| AU-R17 (unique email) | TC-1.1-02, TC-1.10-04 |
| A2 (12 h rolling session) | TC-1.5-02, -03, -08, -10, -11 |
| P3 (origin check) | TC-1.8-14 – 16 |
| NFR-4 | TC-2.6-06 |
| NFR-5 | TC-1.12-05, TC-2.7-01 |
| NFR-7 | TC-0.8-01, TC-2.7-02 |

Every use case UC-1 – UC-11 has at least one `I` case and, where it has UI, at least one `C` or `E` case.

## Findings While Writing Tests (need your sign-off)

These don't change any approved file. They make two points in the approved `spec.md` testable.

1. **`LAST_ADMIN` is only reachable in a race.** AU-R14 already stops an Admin from demoting or deactivating themself, so acting on another active Admin always leaves one. The rule still matters for simultaneous requests, which TC-1.10-10 and TC-1.10-18 test. No spec change proposed.
2. **Login does not apply the password policy** (TC-1.2-08). `loginSchema` only requires a non-empty password, so a policy change later doesn't lock out existing users. This is how I read spec UC-1; confirm it.

## Next Step

**Gate:** human approval of this `testcases.md`. Then implementation starts at T-0.1, one task per commit, each task done when its test cases pass.
