# modules/auth/spec.md — Identity and Access

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.1 (approved)

---

## 1. Purpose

Lets people log in and out, keeps everything else behind login, and lets Admins manage user accounts. Gives the other modules: the current user, app-role checks, and a lookup of active users.

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| AUTH-1 | Log in with email + password; log out | Must |
| AUTH-2 | Passwords stored hashed | Must |
| AUTH-3 | Unauthenticated users see only the login page | Must |
| AUTH-4 | Admin creates users, sets app role, deactivates users | Must |
| AUTH-5 | Seed script creates first Admin | Must |
| AUTH-6 | User changes own password | Must |
| AUTH-7 | Admin resets a user's password to a temporary one | Must |
| AUTH-8 | Account safeguards (rate limit, last-Admin, self-action, IC guard, reactivation) | Must |
| NFR-1 | Server-side auth on every endpoint except login | — |

## 3. Clarification Log (module level)

| # | Question | Decision |
|---|----------|----------|
| A1 | Password rules? | Length 8–128 characters. No character-class rules |
| A2 | Session lifetime? | Expires after 12 h with no requests. Each request resets the 12 h (rolling) |
| A3 | Forgotten password (no email in v1)? | Admin sets a temporary password. User must change it at next login |
| A4 | Login rate limit? | 5 failed attempts for one email within 15 min locks that email for 15 min |
| A5 | Last Admin? | The last active Admin cannot be deactivated or demoted |
| A6 | Self-actions? | An Admin cannot deactivate, demote or admin-reset **their own** account |
| A7 | Deactivating an Incident Commander? | Refused while the user is IC of any incident that is not Closed |
| A8 | Reactivation? | Allowed. Users are never hard-deleted |
| A9 | User directory? | Any Member can search **active** users (name, email). Admins see all users with role and state |

## 4. Domain Model

### 4.1 `User`

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `email` | string | Required, valid email, ≤ 254 chars. Trimmed and stored lower-case. Unique |
| `name` | string | Required, 1–100 chars after trimming |
| `passwordHash` | string | argon2id hash. Never returned by the API or logged |
| `appRole` | `AppRole` | `ADMIN` or `MEMBER` |
| `isActive` | boolean | Default `true` |
| `mustChangePassword` | boolean | `true` after admin create or admin reset |
| `lastLoginAt` | timestamptz? | Set on each successful login |
| `deactivatedAt` | timestamptz? | Set on deactivate, cleared on reactivate |
| `createdAt`, `updatedAt` | timestamptz | UTC |

### 4.2 `Session`

Server-side session record (store table used by `express-session`). Holds the `userId`. Expires 12 h after the last request. Also stores the `userId` in its own column, so the server can delete all sessions of one user.

### 4.3 Failed-login tracking

For each normalized email: count of failed attempts in the current 15-minute window, and a `lockedUntil` time. Counts also apply to emails that don't exist, so responses don't reveal which accounts exist. A successful login clears the count. Storage is decided in `plan.md`.

### 4.4 Public views of a user

| View | Fields | Who sees it |
|------|--------|-------------|
| `UserSummary` | `id`, `name`, `email` | Any logged-in user (active users only) |
| `UserDetail` | `UserSummary` + `appRole`, `isActive`, `mustChangePassword`, `lastLoginAt`, `deactivatedAt`, `createdAt` | Admins; and the user themself via `/auth/me` |

## 5. Business Rules

| # | Rule | Source |
|---|------|--------|
| AU-R1 | Every API endpoint and socket connection requires a valid session, except `POST /auth/login` | AUTH-3, NFR-1 |
| AU-R2 | Passwords are hashed with argon2id. Plain text is never stored, returned or logged | AUTH-2 |
| AU-R3 | Login fails with one generic error for wrong email, wrong password or inactive user | Security |
| AU-R4 | 5 failed logins for one email within 15 min lock that email for 15 min. While locked, even a correct password is refused | A4 |
| AU-R5 | A new session ID is issued on login (prevents session fixation) | Security |
| AU-R6 | While `mustChangePassword` is true, the user may only call `GET /auth/me`, `POST /auth/change-password` and `POST /auth/logout`. Everything else returns `403 PASSWORD_CHANGE_REQUIRED` | A3 |
| AU-R7 | Change password needs the current password. The new password must follow A1 and differ from the current one | AUTH-6 |
| AU-R8 | After a password change, the user's other sessions are ended and the current one stays | Security |
| AU-R9 | Only Admins create users, change app roles, deactivate, reactivate and reset passwords | AUTH-4 |
| AU-R10 | Admin-created users start with `mustChangePassword = true` | A3 |
| AU-R11 | Admin reset sets a temporary password, sets `mustChangePassword = true` and ends all of that user's sessions | A3 |
| AU-R12 | Deactivation ends all of the user's sessions. Their open sockets are disconnected (once `realtime` exists) | AUTH-4 |
| AU-R13 | An action that would leave zero active Admins is refused (deactivate or demote) | A5 |
| AU-R14 | An Admin cannot deactivate, demote or admin-reset themself | A6 |
| AU-R15 | Deactivation is refused while the user is Incident Commander of any non-Closed incident. The error lists those incidents | A7 |
| AU-R16 | Deactivated users keep their history: they stay as authors on timelines, owners of past actions, etc. They cannot log in, be added to incidents, or be given actions | A8 |
| AU-R17 | Email stays unique across active and inactive users | — |
| AU-R18 | Seed script creates the first Admin from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, with `mustChangePassword = false`. Running it again does not create duplicates | AUTH-5 |

## 6. Use Cases and Acceptance Criteria

### UC-1 Log in (AUTH-1)
- **Given** an active user with correct email and password, **when** they log in, **then** a session cookie is set, `lastLoginAt` is updated, the failed-attempt count resets, and the response returns their `UserDetail`.
- Email matching ignores case and surrounding spaces.
- Wrong password, unknown email or inactive user → `401 INVALID_CREDENTIALS`, and the attempt counts toward AU-R4.
- Fifth failure within 15 min → that email is locked. Further attempts return `429 TOO_MANY_ATTEMPTS` until the lock ends.
- If `mustChangePassword` is true, the response says so and the web app sends the user to the change-password page.

### UC-2 Log out (AUTH-1)
- The session is destroyed and the cookie cleared. Response `204`.
- Logging out without a session also returns `204`.

### UC-3 Access control (AUTH-3)
- Any protected endpoint without a valid session → `401 UNAUTHENTICATED`.
- In the web app, any route except `/login` sends a logged-out user to `/login`, then back to the page they wanted after login.
- An expired session (12 h idle) behaves the same as no session.

### UC-4 Current user
- `GET /auth/me` returns the `UserDetail` of the session user, or `401`.

### UC-5 Change own password (AUTH-6)
- Correct current password and a valid new one → hash updated, `mustChangePassword = false`, other sessions ended (AU-R8). Response `204`.
- Wrong current password → `400 INVALID_CURRENT_PASSWORD`.
- New password breaks A1, or equals the current one → `400 VALIDATION_ERROR`.

### UC-6 Admin creates a user (AUTH-4)
- Input: email, name, app role, temporary password (A1 rules).
- Result: active user with `mustChangePassword = true`, returned as `UserDetail` with `201`.
- Duplicate email (any case) → `409 EMAIL_TAKEN`.
- A non-Admin caller → `403 FORBIDDEN`.

### UC-7 Admin edits a user (AUTH-4)
- Admin may change `name` and `appRole`.
- Demoting the last active Admin → `409 LAST_ADMIN`.
- Changing your own role → `409 SELF_ACTION_NOT_ALLOWED`.

### UC-8 Admin deactivates / reactivates a user (AUTH-4)
- Deactivate: `isActive = false`, `deactivatedAt` set, all of the user's sessions ended.
- Refused with `409 USER_IS_COMMANDER` (details: incident numbers) if AU-R15 applies.
- Refused with `409 LAST_ADMIN` or `409 SELF_ACTION_NOT_ALLOWED` per AU-R13 / AU-R14.
- Deactivating an already inactive user, or reactivating an active user, is a no-op that returns the current `UserDetail` (idempotent).
- Reactivate: `isActive = true`, `deactivatedAt` cleared. Password unchanged.

### UC-9 Admin resets a password
- Admin sets a temporary password (A1 rules) for another user → AU-R11 applies. Response `204`.
- Resetting your own password through this endpoint → `409 SELF_ACTION_NOT_ALLOWED` (use UC-5 instead).

### UC-10 User directory (A9)
- Member: `GET /users?q=` returns active users whose name or email contains `q` (case-insensitive), as `UserSummary`, paginated.
- Admin: same endpoint returns `UserDetail`, includes inactive users, and can filter by `isActive` and `appRole`.
- `GET /users/:id`: a Member gets the `UserSummary` of an active user, otherwise `404`. An Admin gets the `UserDetail` of any user.

### UC-11 Seed first Admin (AUTH-5)
- `npm run db:seed` creates the Admin from env vars if no user has that email. Otherwise it leaves it unchanged.
- Missing env vars → the seed stops with a clear error message.

## 7. API Contract

Base path `/api/v1`. Errors follow `CONTEXT.md` §6.4.

| Method | Path | Who | Body / query | Success |
|--------|------|-----|--------------|---------|
| POST | `/auth/login` | Public | `{ email, password }` | `200 UserDetail` |
| POST | `/auth/logout` | Any | — | `204` |
| GET | `/auth/me` | Logged in | — | `200 UserDetail` |
| POST | `/auth/change-password` | Logged in | `{ currentPassword, newPassword }` | `204` |
| GET | `/users` | Logged in | `?q=&isActive=&appRole=&page=&pageSize=` (filters Admin-only) | `200 { items, total, page, pageSize }` |
| GET | `/users/:id` | Logged in | — | `200 UserSummary` or `UserDetail` |
| POST | `/users` | Admin | `{ email, name, appRole, temporaryPassword }` | `201 UserDetail` |
| PATCH | `/users/:id` | Admin | `{ name?, appRole? }` | `200 UserDetail` |
| POST | `/users/:id/deactivate` | Admin | — | `200 UserDetail` |
| POST | `/users/:id/reactivate` | Admin | — | `200 UserDetail` |
| POST | `/users/:id/reset-password` | Admin | `{ temporaryPassword }` | `204` |

### 7.1 Error codes added by this module

| HTTP | Code | When |
|------|------|------|
| 401 | `INVALID_CREDENTIALS` | Login failed (AU-R3) |
| 429 | `TOO_MANY_ATTEMPTS` | Email locked (AU-R4). Response includes `Retry-After` header |
| 403 | `PASSWORD_CHANGE_REQUIRED` | AU-R6 |
| 400 | `INVALID_CURRENT_PASSWORD` | UC-5 |
| 409 | `EMAIL_TAKEN` | UC-6 |
| 409 | `LAST_ADMIN` | AU-R13 |
| 409 | `SELF_ACTION_NOT_ALLOWED` | AU-R14 |
| 409 | `USER_IS_COMMANDER` | AU-R15 |

`401`, `403`, `404`, `400 VALIDATION_ERROR` as in `CONTEXT.md`.

## 8. UI

| Page | Route | Who | Content |
|------|-------|-----|---------|
| Login | `/login` | Public | Email, password, submit. Generic error. Lock message with retry time |
| Change password | `/account/password` | Logged in | Current, new, confirm. Forced (no way out except logout) when `mustChangePassword` is true |
| Users admin | `/admin/users` | Admin | Table: name, email, role, active, last login. Search + filters. Create, edit, deactivate/reactivate, reset password dialogs. Error messages for `LAST_ADMIN`, `SELF_ACTION_NOT_ALLOWED`, `USER_IS_COMMANDER` (with incident links) |
| App shell | — | Logged in | Shows current user name, role badge, logout. "Users" nav link only for Admins |

## 9. Interfaces

### 9.1 Provided to other modules

| Interface | Purpose |
|-----------|---------|
| `requireAuth` middleware | Rejects requests without a session with `401`, enforces AU-R6, puts `req.user` (`{ id, name, email, appRole }`) on the request |
| `requireAdmin` middleware | `403` unless `req.user.appRole === ADMIN` |
| `userService.getActiveUserOrThrow(id)` | Used by `people` and `actions` to make sure a referenced user exists and is active (AU-R16). Unknown or inactive user → `404` / `400` as the caller decides |
| `userService.lockActiveUser(tx, id)` | Used by `people` (and `incidents` declare, via `addInitialCommander`) before making a user Incident Commander. Writes a new version of the user row (`UPDATE … WHERE is_active`) so a concurrent deactivation fails its Serializable check and retries. Unknown → `404 NOT_FOUND`, inactive → `409 USER_INACTIVE` (added 2026-12-03, people plan P3) |
| `userService.searchActive(q)` | Directory lookup for pickers |
| `authenticateSocket(handshake)` | Validates the session cookie on a Socket.IO handshake (for `realtime`, RT-4) |
| `sessionService.destroyAllForUser(userId)` | Used by AU-R8, AU-R11, AU-R12 |
| Domain event `user.deactivated` | `realtime` uses it to disconnect the user's sockets |

### 9.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `CommanderCheck.listOpenIncidentsCommandedBy(userId)` | `incidents` / `people` | Needed for AU-R15. Until those modules exist, `auth` ships a default that returns an empty list. The real version (`participantService.listOpenIncidentsCommandedBy`) is plugged in when `incidents` is built, together with the early `Participant` model (changed 2026-12-03, incidents spec §13 item 3) |

## 10. Security Notes

- Cookie: `httpOnly`, `SameSite=Lax`, `Secure` when not on localhost. Name does not reveal the stack.
- Run a dummy argon2 verify when the email is unknown, so response time doesn't reveal which accounts exist.
- Never log request bodies of auth endpoints. Log admin user actions (who, what, target user ID) as structured log lines (`CONTEXT.md` §6.7). There is no separate audit table in v1 (not selected in A-round).
- CORS and Socket.IO accept only `WEB_ORIGIN`.

## 11. Changes Made to Approved Files

Approved by the product owner on 2026-12-03 and applied.

1. **`REQUIREMENTS.md` §6.1**
   - AUTH-6 (change own password): **Should → Must**. Required by the temporary-password flow (A3).
   - Add **AUTH-7** (Must): Admin resets a user's password to a temporary one, and the user must change it at next login.
   - Add **AUTH-8** (Must): login rate limit, last-Admin guard, no self-deactivate/demote, IC deactivation guard, reactivation (A4–A8).
2. **`CONTEXT.md` §6.4**: add `429 | Too many attempts (TOO_MANY_ATTEMPTS)` to the HTTP status table.

## 12. Out of Scope (this module)

- SSO / OAuth, MFA, email-based password reset, self sign-up (per `REQUIREMENTS.md` §9).
- Separate admin audit table (not selected).
- Profile pictures, user preferences.

## 13. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| AUTH-1 | AU-R3, AU-R4, AU-R5 | UC-1, UC-2 |
| AUTH-2 | AU-R2 | UC-1, UC-5, UC-6, UC-9 |
| AUTH-3 / NFR-1 | AU-R1, AU-R6 | UC-3, UC-4 |
| AUTH-4 | AU-R9 – AU-R17 | UC-6, UC-7, UC-8, UC-10 |
| AUTH-5 | AU-R18 | UC-11 |
| AUTH-6 | AU-R7, AU-R8 | UC-5 |
| AUTH-7 | AU-R10, AU-R11 | UC-6, UC-9 |
| AUTH-8 | AU-R4, AU-R13 – AU-R16 | UC-1, UC-7, UC-8 |

## 14. Next Step

**Gate:** human approval of this `spec.md` and of the §11 changes. Then `modules/auth/plan.md`.
