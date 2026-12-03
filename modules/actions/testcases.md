# modules/actions/testcases.md — Track Actions: Test Cases

Status: **DRAFT** (2026-12-03, generated on product owner request with the recommended answers; awaiting review)
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) (approved) and [`tasks.md`](./tasks.md). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-2.5-03` belongs to task T-2.5. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `I` API integration (Vitest + Supertest + test DB) · `R` race / concurrency (Vitest + test DB, parallel transactions) · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright) · `M` manual check
- **Covers:** requirement (`ACT-n`, `PM-n`, `NFR-n`), rule (`AC-Rn`), use case (`UC-n`), open-question default (`OQ-n`) or plan decision (`An`).
- "Error `X`" means the response body is `{ "error": { "code": "X", ... } }` per `CONTEXT.md` §6.4.
- "No side effects" means: no `ActionItem` row created or changed, no timeline entry written, no domain event emitted.
- Every successful write case also checks: exactly one timeline entry of the named type, `actorId` = caller, people in `details` are `{ id, name }`, `details` parses with the shared timeline schema; exactly one domain event of the named type, emitted after commit, payload has `incidentId`, `actorId`, `occurredAt`, `actionId` and no free text (no title, no description).
- Clock fixed at `2026-12-03T10:00:00Z` unless a case says otherwise.

**Fixtures** (fresh per test file):

| Name | What |
|------|------|
| `ic` | Active Member, `COMMANDER` of `inc`, `resolvedInc`, `closedInc` |
| `cl` | Active Member, `COMMS_LEAD` of `inc` |
| `resp`, `resp2` | Active Members, `RESPONDER` of `inc`, `resolvedInc`, `closedInc` |
| `obs` | Active Member, `OBSERVER` of `inc` |
| `outsider` | Active Member, not a participant |
| `inactive` | Deactivated Member, not a participant |
| `admin` | Active Admin, not a participant |
| `inc` | Incident in `INVESTIGATING` |
| `resolvedInc` | Incident in `RESOLVED` |
| `closedInc` | Incident in `CLOSED` |
| `mit` | `MITIGATION` on `inc`, owner `resp`, created by `ic`, `OPEN`, no due date |
| `fu` | `FOLLOW_UP` on `closedInc`, owner `resp`, `OPEN`, due `2026-12-10` |
| `closedMit` | `MITIGATION` on `closedInc`, owner `resp`, `IN_PROGRESS` |

---

## Phase 1 — Shared Contract and Data Model

### T-1.1 Enums, transitions, overdue, calendar dates

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | U | `ActionStatus`, `ActionType` exported from `@im/shared` | Values `OPEN, IN_PROGRESS, DONE, CANCELLED` and `MITIGATION, FOLLOW_UP` | CONTEXT §6.2 |
| TC-1.1-02 | U | `canTransition` over all 16 `(from, to)` pairs | `true` exactly for: `OPEN→IN_PROGRESS`, `OPEN→DONE`, `OPEN→CANCELLED`, `IN_PROGRESS→DONE`, `IN_PROGRESS→CANCELLED`, `IN_PROGRESS→OPEN`, `DONE→OPEN`, `CANCELLED→OPEN`. All others (incl. same status) `false` | ACT-2, spec §4.2, OQ-3 |
| TC-1.1-03 | U | `allowedNextActionStatuses` for each status | `OPEN: [IN_PROGRESS, DONE, CANCELLED]`, `IN_PROGRESS: [OPEN, DONE, CANCELLED]`, `DONE: [OPEN]`, `CANCELLED: [OPEN]` | Spec §4.2 |
| TC-1.1-04 | U | `isOverdue('2026-12-02', OPEN, '2026-12-03')` / `IN_PROGRESS` | `true` / `true` | ACT-6 |
| TC-1.1-05 | U | `isOverdue('2026-12-03', OPEN, '2026-12-03')` | `false` (due today is not overdue) | UC-7 |
| TC-1.1-06 | U | `isOverdue('2026-12-02', DONE, …)` / `CANCELLED` | `false` / `false` | UC-7 |
| TC-1.1-07 | U | `isOverdue(null, OPEN, '2026-12-03')` | `false` | UC-7 |
| TC-1.1-08 | U | `isOverdue('2025-12-31', OPEN, '2026-01-01')` (year boundary) | `true` | A6 |
| TC-1.1-09 | U | `calendarDateSchema` with `2026-12-03`, `2028-02-29` / `2026-02-30`, `2027-02-29`, `2026-13-01`, `2026-12-3`, `2026-12-03T00:00:00Z`, `""` | Accept / reject each | C7, A6 |
| TC-1.1-10 | U | `toDbDate('2026-12-03')` → `fromDbDate` round trip; also with `TZ=America/Los_Angeles` and `TZ=Asia/Kolkata` | Always `2026-12-03` | NFR-6, A6 |

### T-1.2 Request schemas, view, events, timeline schema

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `createActionItemSchema` with `{ title, type, ownerId }` | Accepts; `description`, `dueDate` absent | UC-1 |
| TC-1.2-02 | U | Title `"  Fix DNS  "` / `"   "` / 200 chars / 201 chars | `"Fix DNS"` / reject / accept / reject | Spec §4.1 |
| TC-1.2-03 | U | Description 5000 / 5001 chars after trimming; `"   "` | Accept / reject; `"   "` → `null` | Spec §4.1, A13 |
| TC-1.2-04 | U | Missing `type`; `type: "mitigation"`; `ownerId: "abc"`; `dueDate: "03/12/2026"` | Each rejected | UC-1 |
| TC-1.2-05 | U | Extra keys `postmortemId`, `status`, `foo` on create | Each rejected (`.strict()`) | AC-R4, UC-1 |
| TC-1.2-06 | U | `createFollowUpInputSchema` with `type` | Rejected (no `type` key) | PM-3 |
| TC-1.2-07 | U | `updateActionItemSchema` with `{}`, `{ dueDate: null }` / `{ status }`, `{ type }`, `{ incidentId }`, `{ postmortemId }` | Accept / reject each | UC-3 |
| TC-1.2-08 | U | `changeActionStatusSchema` with `DONE` / `done`, missing, extra key | Accept / reject | UC-2 |
| TC-1.2-09 | U | `actionItemQuerySchema` `status=OPEN,DONE` / `status=ALL` / `status=OPEN,FOO` / `type=FOLLOW_UP` | `[OPEN, DONE]` / reject / reject / accept | A14 |
| TC-1.2-10 | U | `myActionItemQuerySchema` with no params | `status [OPEN, IN_PROGRESS]`, `sort dueDate`, `order asc`, `page 1`, `pageSize 20` | UC-6 |
| TC-1.2-11 | U | `myActionItemQuerySchema` `status=ALL` / `status=ALL,OPEN` / `sort=title` / `order=up` / `dueBefore=2026-12-32` / `pageSize=101` | Accept / reject / reject / reject / reject / reject | UC-6, A14 |
| TC-1.2-12 | U | `actionItemViewSchema` parses a full view; missing `permissions` or `owner.isActive` | Accept / reject | Spec §4.4 |
| TC-1.2-13 | U | Timeline `ACTION_UPDATED` details schema with `changes: { description: { changed: true } }` / `description: { from: 'a', to: 'b' }` | Accept / reject | A2 |
| TC-1.2-14 | U | Timeline `ACTION_CREATED` details with `actionItemId` / with `actionId` only | Accept / reject | A2, C4 |
| TC-1.2-15 | U | `INVALID_OWNER` in shared error codes | Present | Spec §8.1 |

### T-1.3 Model and migration

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.3-01 | I | Run all migrations on an empty DB and on a DB with incidents and participants | Table `action_items` exists; enum `ActionStatus` in order `OPEN, IN_PROGRESS, DONE, CANCELLED` | Spec §4.1, A5 |
| TC-1.3-02 | I | Insert with only required fields | `status = OPEN`, `ended_at` null, `created_at`/`updated_at` set | AC-R5 |
| TC-1.3-03 | I | Insert with `title = '   '` | Fails on `action_items_title_not_blank` | Plan §3.2 |
| TC-1.3-04 | I | Insert `DONE` with `ended_at` null; insert `OPEN` with `ended_at` set | Both fail on `action_items_ended_at_matches_status` | AC-R14 |
| TC-1.3-05 | I | Insert `MITIGATION` with `postmortem_id` set | Fails on `action_items_follow_up_type` | AC-R4 |
| TC-1.3-06 | I | Insert with a random `postmortem_id` and `FOLLOW_UP` | Succeeds (no FK yet) | A4 |
| TC-1.3-07 | I | `pg_indexes` for `action_items` | Indexes on `(incident_id)`, `(owner_id, status)`, `(postmortem_id)` | Spec §4.1 |
| TC-1.3-08 | I | `due_date` column type | Postgres `date` | C7, CONTEXT §6.3 |

---

## Phase 2 — Actions Backend

### T-2.1 Pure domain rules

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | U | `authorizeActionWrite`: viewer = owner (role `null`); viewer `COMMANDER` not owner; viewer `RESPONDER` not owner; `COMMS_LEAD` not owner; `null` not owner | ok / ok / `FORBIDDEN` / `FORBIDDEN` / `FORBIDDEN` | AC-R7, AC-R8 |
| TC-2.1-02 | U | `checkClosedForStatus` for `CLOSED`+`MITIGATION`, `CLOSED`+`FOLLOW_UP`, `RESOLVED`+`MITIGATION` | `INCIDENT_CLOSED` / ok / ok | AC-R9, OQ-5 |
| TC-2.1-03 | U | `checkClosedForEdit` for `CLOSED` / each other status | `INCIDENT_CLOSED` / ok | AC-R9 |
| TC-2.1-04 | U | `planStatusChange(OPEN, DONE, now)` / `(IN_PROGRESS, CANCELLED, now)` | `{ status, endedAt: now }` | AC-R14 |
| TC-2.1-05 | U | `planStatusChange(DONE, OPEN, now)` / `(IN_PROGRESS, OPEN, now)` / `(OPEN, IN_PROGRESS, now)` | `endedAt: null` | AC-R14 |
| TC-2.1-06 | U | `planStatusChange(DONE, CANCELLED)` | `INVALID_TRANSITION`, `details { from: DONE, to: CANCELLED, allowed: [OPEN] }` | AC-R6 |
| TC-2.1-07 | U | `planStatusChange(OPEN, OPEN)` | `NO_CHANGE` | AC-R11 |
| TC-2.1-08 | U | `diffActionDetails` with same title (after trim), same description, same owner, same due date | `fields: []` | AC-R11 |
| TC-2.1-09 | U | Title change only | `fields: ['title']`, `changes.title { from, to }` | Spec §7 |
| TC-2.1-10 | U | Description change | `fields: ['description']`, `changes.description = { changed: true }`, no text in `changes` | Spec §7, A2 |
| TC-2.1-11 | U | `description: "  "` when current is `null` | No change | A13 |
| TC-2.1-12 | U | `dueDate: null` when set / set when `null` | `changes.dueDate { from: '2026-12-10', to: null }` / `{ from: null, to }` | UC-3 |
| TC-2.1-13 | U | Owner + title + due date together | One diff with three fields | UC-3 |
| TC-2.1-14 | U | `actionPermissions` for owner on open incident / IC on `CLOSED` `MITIGATION` / IC on `CLOSED` `FOLLOW_UP` / `RESPONDER` not owner | `{ true, true }` / `{ false, false }` / `{ canChangeStatus: true, canEdit: false }` / `{ false, false }` | Spec §4.4, A11 |

### T-2.2 Repository and mapper

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.2-01 | I | `getView(mit.id)` | `owner { id, name, isActive: true }`, `createdBy { id, name }`, `incident { id, number: 'INC-00nn', title, status: INVESTIGATING }`, `dueDate: null` | Spec §4.4, A3 |
| TC-2.2-02 | I | `getView(fu.id)` | `dueDate: '2026-12-10'` (string, no time) | A6 |
| TC-2.2-03 | I | `listByIncident` with 30 actions, `pageSize 20`, query counter | 20 items, `total 30`; at most 2 queries (rows + count), no per-row query | A3 |
| TC-2.2-04 | I | Actions on `inc`: `DONE` due 12-01, `OPEN` no due, `OPEN` due 12-05, `CANCELLED`, `IN_PROGRESS` due 12-04, `OPEN` due 12-05 created later | Order: `OPEN 12-05`, `OPEN 12-05 (later)`, `OPEN no due`, `IN_PROGRESS`, `DONE`, `CANCELLED` | UC-4, A5 |
| TC-2.2-05 | I | `listByOwner(resp)` returns rows from `inc` and `closedInc` only for `resp` | Only `resp`'s actions, both incidents | UC-6 |
| TC-2.2-06 | I | `action.created` / `action.updated` in the typed bus map | Type-checks; unknown payload keys fail `tsc` | C5 |

### T-2.3 Write skeleton and routes

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.3-01 | I | Each of the six routes without a session | `401 UNAUTHENTICATED` | NFR-1, AC-R20 |
| TC-2.3-02 | I | `POST /incidents/not-a-uuid/action-items`; `GET /action-items/123` | `400 VALIDATION_ERROR`; no DB query issued | C1, A16 |
| TC-2.3-03 | I | Force `timelineService.record` to throw inside a create | `500`; no side effects | AC-R10 |
| TC-2.3-04 | I | Spy on the bus during a create whose transaction is rolled back after `record` | No `action.created`, no `timeline.entry-created` | AC-R12, A12 |
| TC-2.3-05 | I | Successful create with a bus spy that records commit state | Event emitted only after commit, once | AC-R12 |
| TC-2.3-06 | I | Successful write | One `info` log with `event`, `actorId`, `incidentId`, `actionId`; log line has no title or description | Plan §4.8 |

### T-2.4 Create action

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.4-01 | I | `resp` posts `{ title: 'Roll back deploy', type: MITIGATION, ownerId: resp2 }` on `inc` | `201`; `status OPEN`, `createdBy = resp`, `postmortemId null`, `endedAt null`; `ACTION_CREATED { actionItemId, title, type, owner: resp2 ref, dueDate: null, postmortemId: null }`; `action.created { actionId, ownerId: resp2, type, status: OPEN }` | ACT-1, ACT-3, UC-1, AC-R5 |
| TC-2.4-02 | I | Same by `ic` and by `cl` | `201` each | AC-R2 |
| TC-2.4-03 | I | `ic` creates `FOLLOW_UP` with `dueDate: '2026-12-20'` and description | `201`; view `dueDate '2026-12-20'`; timeline `dueDate '2026-12-20'` | ACT-3 |
| TC-2.4-04 | I | `obs` creates on `inc` | `403 FORBIDDEN`, `details { requiredRoles: [COMMANDER, COMMS_LEAD, RESPONDER], actualRole: OBSERVER }`; no side effects | AC-R2, C1 |
| TC-2.4-05 | I | `outsider` creates; `admin` creates | `403 FORBIDDEN` both (no Admin bypass) | AC-R2, C2 |
| TC-2.4-06 | I | Random incident UUID | `404 NOT_FOUND` | UC-1 |
| TC-2.4-07 | I | `resp` creates on `closedInc` | `409 INCIDENT_CLOSED`; no side effects | AC-R9 |
| TC-2.4-08 | I | `ownerId` = random UUID / `inactive` | `400 INVALID_OWNER { ownerId }` both | AC-R3, OQ-7 |
| TC-2.4-09 | I | `ownerId = outsider` | `201`; `outsider` is **not** added to the participants list | OQ-1, AC-R3 |
| TC-2.4-10 | I | `dueDate: '2026-11-01'` (past) | `201` (allowed) | AC-R15 |
| TC-2.4-11 | I | Check order: `obs` on `closedInc` with `ownerId: inactive` | `403 FORBIDDEN` (not `400`, not `409`) | AC-R20 |
| TC-2.4-12 | I | Check order: `resp` on `closedInc` with `ownerId: inactive` | `400 INVALID_OWNER` (before `409`) | AC-R20, A9 |
| TC-2.4-13 | I | Check order: `obs` on a random incident UUID | `404 NOT_FOUND` | AC-R20 |
| TC-2.4-14 | I | Check order: invalid body (`type` missing) by `outsider` on random incident | `400 VALIDATION_ERROR` | AC-R20 |
| TC-2.4-15 | I | Body with `postmortemId` or `status: DONE` | `400 VALIDATION_ERROR` | AC-R4 |
| TC-2.4-16 | I | `resp` creates on `resolvedInc` | `201` (Resolved is not Closed) | AC-R9, C2 |

### T-2.5 Change status

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.5-01 | I | `resp` (owner) sets `mit` `IN_PROGRESS` | `200`; `ACTION_UPDATED { actionItemId, title, changes: { status: { from: OPEN, to: IN_PROGRESS } } }`; `action.updated { fields: ['status'], status: IN_PROGRESS, ownerId: resp }` | ACT-2, ACT-4, UC-2 |
| TC-2.5-02 | I | `ic` (not owner) sets `mit` `DONE` | `200`; `endedAt` = clock now | AC-R7, AC-R14 |
| TC-2.5-03 | I | `resp2` (Responder, not owner) / `cl` / `obs` / `admin` change `mit` | `403 FORBIDDEN` each; no side effects | AC-R7 |
| TC-2.5-04 | I | `mit` `DONE` → `CANCELLED` | `409 INVALID_TRANSITION { from: DONE, to: CANCELLED, allowed: [OPEN] }` | AC-R6 |
| TC-2.5-05 | I | `mit` `DONE` → `OPEN` (reopen) | `200`; `endedAt null` | OQ-3, AC-R14 |
| TC-2.5-06 | I | `mit` `IN_PROGRESS` → `OPEN` (step back); `OPEN` → `DONE` (shortcut) | `200` each | OQ-3 |
| TC-2.5-07 | I | `mit` `OPEN` → `OPEN` | `200` current view; no timeline entry, no event; `updatedAt` unchanged | AC-R11 |
| TC-2.5-08 | I | `resp` sets `closedMit` `DONE` | `409 INCIDENT_CLOSED`; no side effects | AC-R9, OQ-5 |
| TC-2.5-09 | I | `resp` sets `fu` (Closed incident) `DONE`, then reopens to `OPEN` | `200` each; two `ACTION_UPDATED` entries on `closedInc`'s timeline; two events | AC-R9, AC-R10, OQ-5, OQ-6 |
| TC-2.5-10 | I | `ic` (IC at close time) sets `fu` `CANCELLED` | `200` | AC-R9 |
| TC-2.5-11 | I | Owner `resp` leaves `inc` (people), then sets `mit` `IN_PROGRESS` | `200` (owner, not a participant) | AC-R18, AC-R7 |
| TC-2.5-12 | I | Random action UUID | `404 NOT_FOUND` | UC-2 |
| TC-2.5-13 | I | Check order: `obs` sets `closedMit` to an invalid status | `403 FORBIDDEN` | AC-R20 |
| TC-2.5-14 | I | Check order: `resp` sets `closedMit` (`IN_PROGRESS`) `IN_PROGRESS` (same status) | `409 INCIDENT_CLOSED` (Closed rule before no-op) | A8 |
| TC-2.5-15 | I | `resp` sets `fu` `OPEN` → `OPEN` | `200` no-op | A8, AC-R11 |
| TC-2.5-16 | I | Owner of `mit` is deactivated; `ic` sets it `CANCELLED` | `200`; view `owner.isActive false` | UC-9, AC-R16, OQ-7 |

### T-2.6 Edit details and reassign

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.6-01 | I | `resp` (owner) patches `mit` `{ title: 'New', dueDate: '2026-12-05' }` | `200`; one `ACTION_UPDATED` with `changes.title` and `changes.dueDate`, `title: 'New'`; one `action.updated { fields: ['title','dueDate'] }` | ACT-4, UC-3 |
| TC-2.6-02 | I | `ic` reassigns `mit` to `outsider` | `200`; `changes.owner { from: resp ref, to: outsider ref }`; event `ownerId: outsider`, `fields: ['ownerId']`; `outsider` not added as participant | OQ-1, OQ-2 |
| TC-2.6-03 | I | `ic` reassigns to `inactive` / random UUID | `400 INVALID_OWNER` | AC-R3, UC-9 |
| TC-2.6-04 | I | Owner deactivated; `ic` patches `{ ownerId: <same deactivated owner>, title: 'X' }` | `200`; only `title` changed; no `INVALID_OWNER` | A10 |
| TC-2.6-05 | I | `resp` patches `{ description: 'secret text' }` | `200`; `changes.description = { changed: true }`; timeline `details` and event contain no `'secret text'` | Spec §7, A2 |
| TC-2.6-06 | I | `resp` patches `{ dueDate: null }` on an action with a due date | `200`; `dueDate null`; `changes.dueDate.to null` | UC-3 |
| TC-2.6-07 | I | `resp2` / `cl` / `obs` / `admin` patch `mit` | `403 FORBIDDEN` | AC-R8, OQ-2 |
| TC-2.6-08 | I | `ic` patches `fu` and `closedMit` (Closed incident) | `409 INCIDENT_CLOSED` both | AC-R9, OQ-5 |
| TC-2.6-09 | I | Patch with `{ status: DONE }` / `{ type }` / `{ postmortemId }` / `{ incidentId }` | `400 VALIDATION_ERROR` | UC-3 |
| TC-2.6-10 | I | `resp` patches `{}`; patches same values as stored | `200` each; no side effects; `updatedAt` unchanged | AC-R11 |
| TC-2.6-11 | I | Patch a `DONE` action's title | `200` (any action status) | UC-3 |
| TC-2.6-12 | I | Check order: `obs` patches `fu` with `ownerId: inactive` | `403 FORBIDDEN` | AC-R20 |
| TC-2.6-13 | I | Check order: `ic` patches `fu` with `ownerId: inactive` | `400 INVALID_OWNER` (before `409`) | AC-R20 |
| TC-2.6-14 | I | Check order: `ic` patches `fu` with `{}` | `409 INCIDENT_CLOSED` (Closed rule before no-op) | A8 |
| TC-2.6-15 | I | After reassign to `resp2`, old owner `resp` patches | `403 FORBIDDEN`; `resp2` patch → `200` | AC-R8 |

### T-2.7 Reads

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.7-01 | I | `outsider` lists `inc` actions | `200 { items, total, page: 1, pageSize: 20 }` | AC-R1, C2 |
| TC-2.7-02 | I | List with `status=OPEN,IN_PROGRESS&type=MITIGATION` | Only matching rows | UC-4 |
| TC-2.7-03 | I | List on random incident UUID | `404 NOT_FOUND` | UC-4 |
| TC-2.7-04 | I | List `inc` as `resp` (owner of `mit`), `ic`, `resp2`, `admin` | `mit.permissions` = `{true,true}` / `{true,true}` / `{false,false}` / `{false,false}` | Spec §4.4, A11 |
| TC-2.7-05 | I | List `closedInc` as `ic` | `fu { canChangeStatus: true, canEdit: false }`, `closedMit { false, false }` | AC-R9, AC-R17 |
| TC-2.7-06 | I | `GET /action-items/:id` as `outsider`; random id | `200 ActionItemView` / `404 NOT_FOUND` | UC-5 |
| TC-2.7-07 | I | `resp` `GET /me/action-items` (owns `mit` OPEN, `fu` OPEN, `closedMit` IN_PROGRESS, one `DONE`) | Three items (default open statuses), incl. Closed incident rows; `DONE` excluded | ACT-5, UC-6, AC-R17 |
| TC-2.7-08 | I | `status=ALL` | Four items | UC-6 |
| TC-2.7-09 | I | `type=FOLLOW_UP` | Only `fu` | UC-6 |
| TC-2.7-10 | I | `dueBefore=2026-12-10` with dues `12-09`, `12-10`, `null` | Only the `12-09` action | UC-6, A15 |
| TC-2.7-11 | I | Default sort with dues `12-12`, `null`, `12-05` | `12-05`, `12-12`, `null` | UC-6 |
| TC-2.7-12 | I | `sort=dueDate&order=desc` | `12-12`, `12-05`, `null` (no due date stays last) | A15 |
| TC-2.7-13 | I | `sort=createdAt&order=desc`; `sort=updatedAt` | Ordered accordingly | UC-6 |
| TC-2.7-14 | I | `sort=title`; `status=FOO`; `dueBefore=tomorrow` | `400 VALIDATION_ERROR` each | UC-6 |
| TC-2.7-15 | I | `outsider` (owns nothing) `GET /me/action-items` | `200 { items: [], total: 0, page: 1, pageSize: 20 }` | UC-6 |
| TC-2.7-16 | I | My actions rows: permissions | `mit {true,true}`, `fu {true,false}`, `closedMit {false,false}` | A11 |
| TC-2.7-17 | I | Owner deactivated; any user reads the action | `owner.isActive false`, action unchanged | UC-9, AC-R16 |
| TC-2.7-18 | I | Close `inc` while `mit` is `OPEN` (incidents flow, gate allows) | Close succeeds; `mit` still `OPEN`, no action timeline entry | AC-R17, OQ-8 |

### T-2.8 Ports

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.8-01 | I | In a `runInTransaction`, `createFollowUp(tx, { incidentId: resolvedInc, postmortemId: P, title, ownerId: resp2, actorId: resp })`, commit | Row `type FOLLOW_UP`, `postmortemId P`; `ACTION_CREATED` with `postmortemId P`; `action.created` after the caller's commit | PM-3, UC-8 |
| TC-2.8-02 | I | Same, then the caller throws after the call | No row, no entry, no event | UC-8, A12 |
| TC-2.8-03 | I | `actorId: obs` / `outsider` | `403 FORBIDDEN` | UC-8, AC-R2 |
| TC-2.8-04 | I | `incidentId: closedInc` | `409 INCIDENT_CLOSED` | UC-8, AC-R9 |
| TC-2.8-05 | I | `ownerId: inactive` | `400 INVALID_OWNER` | UC-8, AC-R3 |
| TC-2.8-06 | I | Input with `type: MITIGATION` | `400 VALIDATION_ERROR` | AC-R4 |
| TC-2.8-07 | I | Follow-up created via port, then status change and edit through REST | Behave as UC-2 / UC-3 | UC-8 |
| TC-2.8-08 | I | `listByPostmortem(P)` with 2 follow-ups for `P` and 1 for another postmortem | 2 items, A5 order; permissions all `false` | PM-3, A11 |
| TC-2.8-09 | I | `listByPostmortem(P, { viewerId: resp2 })` (owner of one) | That row `{ true, true }`, other `{ false, false }` | A11 |
| TC-2.8-10 | I | `listByPostmortem(<unknown>)` | `[]` | PM-3 |
| TC-2.8-11 | I | `listByIncident(inc, { status: [OPEN] }, { viewerId: ic })` | Same rows as `GET` with `status=OPEN` | C3 |

### T-2.9 Concurrency, seed, coverage

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.9-01 | R | IC closes `resolvedInc` while owner sets a `MITIGATION` on it to `DONE` (both start together) | Either: status change first → `200`, then Close → `200`; or Close first → status change `409 INCIDENT_CLOSED`. Never a `DONE` mitigation change recorded after `closedAt` | AC-R19, AC-R9 |
| TC-2.9-02 | R | Same race with a `FOLLOW_UP` | Both succeed in either order | AC-R19, OQ-5 |
| TC-2.9-03 | R | `resp` creates an action while IC closes `resolvedInc` | Create `201` before Close, or `409 INCIDENT_CLOSED` after; no row created after `closedAt` | AC-R19 |
| TC-2.9-04 | R | Owner sets `OPEN → DONE` and IC sets `OPEN → CANCELLED` on one action at once | One `200`; the other `409 INVALID_TRANSITION` (from the first's result); exactly one timeline entry | AC-R19, AC-R6 |
| TC-2.9-05 | R | IC reassigns `mit` to `resp2` while `resp` edits its title | Serialised; if reassign first, `resp` gets `403`; final row consistent with entries | AC-R19, AC-R8 |
| TC-2.9-06 | I | Run seed twice | Seeded actions exist once; one overdue `OPEN` action; one `FOLLOW_UP` on the Resolved incident; none on the Closed incident; each has its `ACTION_CREATED` entry | Plan §4.9, NFR-7 |
| TC-2.9-07 | M | Coverage report for `src/modules/actions/**` | ≥ 80% lines; `actions.domain.ts` 100% branches | NFR-5 |

---

## Phase 3 — Actions Frontend

### T-3.1 API, hooks, helpers

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.1-01 | C | `useIncidentActions(id)` | Query key `['incidents','detail',id,'actions']`, request `pageSize=100` | C6 |
| TC-3.1-02 | C | `useMyActions(filters)` | Key `['actions','mine',filters]`; refetches on window focus | C6, spec §12 |
| TC-3.1-03 | C | Successful create / update / status change | Invalidates `['incidents','detail',id,'actions']` and `['actions','mine']` prefix | Spec §10 |
| TC-3.1-04 | C | Successful change on an action with `postmortemId` | Also invalidates `['incidents','detail',id,'postmortem']` | A18 |
| TC-3.1-05 | C | `409 INCIDENT_CLOSED` response | Error message shown; same keys refetched | Plan §5.3 |
| TC-3.1-06 | U | `localToday()` at `2026-12-03T23:30:00Z` with `TZ=Asia/Kolkata` / `TZ=America/New_York` | `2026-12-04` / `2026-12-03` | NFR-6, OQ-4 |
| TC-3.1-07 | U | `errorMessages` for `INVALID_OWNER`, `INCIDENT_CLOSED`, `FORBIDDEN`, `INVALID_TRANSITION`, unknown | Plain-text message each; unknown → generic | Spec §10 |

### T-3.2 Actions panel

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.2-01 | C | Panel with 2 mitigations and 1 follow-up | Two groups, "Mitigation" (2) then "Follow-up" (1), rows in server order | INC-8, ACT-3 |
| TC-3.2-02 | C | Row with due `2026-12-02`, `OPEN`, local today `2026-12-03` | "Overdue" badge; due shown as 3 Dec 2026 (no timezone shift) | ACT-6, UC-7 |
| TC-3.2-03 | C | Due today / `DONE` past due / no due | No "Overdue" badge | UC-7 |
| TC-3.2-04 | C | Owner `isActive false` | "inactive" badge next to the name | UC-9 |
| TC-3.2-05 | C | Row with `postmortemId` | "from postmortem" marker | PM-3 |
| TC-3.2-06 | C | Incident `CLOSED` | "read-only" note shown | §8 rule 7 |
| TC-3.2-07 | C | Empty list | "No actions yet" text | UC-4 |
| TC-3.2-08 | M | Panel at 1280 px and 768 px | No horizontal scroll; badges readable | NFR-4 |

### T-3.3 Dialog and status menu

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.3-01 | C | Viewer role `RESPONDER` / `OBSERVER` / none, incident open | "Add action" shown / hidden / hidden | AC-R2 |
| TC-3.3-02 | C | Viewer `COMMANDER`, incident `CLOSED` | "Add action" hidden | AC-R9 |
| TC-3.3-03 | C | Fill title, type, owner (picker queries `['users',q]`), submit | POST body `{ title, type, ownerId }`; dialog closes; list invalidated | UC-1 |
| TC-3.3-04 | C | Empty title / 201 chars | Inline error, no request | Spec §4.1 |
| TC-3.3-05 | C | Pick a due date before local today | Warning text shown; submit still allowed | AC-R15 |
| TC-3.3-06 | C | Server returns `400 INVALID_OWNER` | Message on the owner field; dialog stays open | UC-1 |
| TC-3.3-07 | C | Edit dialog | Type field not shown; only changed fields sent | UC-3 |
| TC-3.3-08 | C | Row with `permissions.canChangeStatus false` / `canEdit false` | No status menu / no Edit button | Spec §4.4 |
| TC-3.3-09 | C | Status menu on `DONE` row | Only "Open" (reopen) offered | Spec §4.2 |
| TC-3.3-10 | C | Choose "Done" from menu | `POST /action-items/:id/status { status: DONE }`; badge updates after refetch | UC-2 |
| TC-3.3-11 | C | Closed incident, `FOLLOW_UP` row with `canChangeStatus true` | Status menu shown; Edit hidden | OQ-5 |

### T-3.4 My actions page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.4-01 | C | Open `/my-actions` | Nav link "My actions" active; request with default filters (`status=OPEN,IN_PROGRESS`, `sort=dueDate`, `order=asc`) | ACT-5, UC-6 |
| TC-3.4-02 | C | Row content | Title, `INC-0042` + incident title (link to incident), incident status, type, status, due date, Overdue badge | Spec §10 |
| TC-3.4-03 | C | Tick "Overdue only" with local today `2026-12-03` | Request adds `dueBefore=2026-12-03` | UC-6, UC-7 |
| TC-3.4-04 | C | Change status filter to "All" / type to Follow-up | Request `status=ALL` / `type=FOLLOW_UP`; new query key | UC-6 |
| TC-3.4-05 | C | Change sort to "Updated", order desc | Request `sort=updatedAt&order=desc` | UC-6 |
| TC-3.4-06 | C | Inline status change on a row | Status request sent; `['actions','mine']` refetched | UC-2 |
| TC-3.4-07 | C | Row of a Closed incident, `MITIGATION` / `FOLLOW_UP` | Read-only marker, no status control / status control shown | AC-R17, OQ-5, OQ-8 |
| TC-3.4-08 | C | No actions | "Nothing assigned to you" empty state | UC-6 |

### T-3.5 End-to-end

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.5-01 | E | Responder opens an active seeded incident, adds a Mitigation owned by Member B with a due date | Action appears in the panel with `Open` badge | ACT-1, ACT-3 |
| TC-3.5-02 | E | Member B logs in, opens My actions | The new action is listed with incident link | ACT-5 |
| TC-3.5-03 | E | Member B moves it In progress → Done from My actions | Status `Done`; incident timeline shows "action created" and two "action updated" entries | ACT-2, ACT-4, TL-1 |
| TC-3.5-04 | E | Seeded overdue action | "Overdue" badge on panel and My actions | ACT-6 |
| TC-3.5-05 | E | Observer opens the incident | No "Add action", no status menu, no Edit | AC-R2, NFR-1 |
| TC-3.5-06 | E | IC closes a SEV3/SEV4 incident with an open follow-up; owner reopens the follow-up's page | Follow-up status menu works; mitigation rows read-only; "read-only" note shown | §8 rule 7, OQ-5 |

### T-3.6 Wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.6-01 | M | `npm run lint`, `npm test`, `npm run test:e2e` | All green; coverage gate passes | NFR-5 |
| TC-3.6-02 | M | Every row in this file | Marked passing | AI-DLC |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| ACT-1 | TC-1.2-01 – 05, TC-2.4-01 – 16, TC-3.3-01 – 06, TC-3.5-01 |
| ACT-2 | TC-1.1-02, 03, TC-2.1-04 – 07, TC-2.5-01 – 16, TC-3.3-09, 10, TC-3.5-03 |
| ACT-3 | TC-1.1-01, TC-2.4-01, 03, TC-3.2-01 |
| ACT-4 | TC-2.5-01 – 03, TC-2.6-01 – 15, TC-3.5-03 |
| ACT-5 | TC-2.7-07 – 16, TC-3.4-01 – 08, TC-3.5-02 |
| ACT-6 | TC-1.1-04 – 08, TC-3.2-02, 03, TC-3.4-03, TC-3.5-04 |
| PM-3 | TC-2.8-01 – 10, TC-3.2-05 |
| TL-1 / NFR-2 | Every successful write case (Conventions), TC-2.3-03 – 05, TC-2.5-09 |
| §8 rule 7 | TC-2.4-07, TC-2.5-08 – 10, 14, TC-2.6-08, TC-2.7-05, 18, TC-2.9-01 – 03, TC-3.5-06 |
| AC-R20 / C1 | TC-2.3-01, 02, TC-2.4-11 – 14, TC-2.5-13, 14, TC-2.6-12 – 14 |
| AU-R16 | TC-2.5-16, TC-2.6-04, TC-2.7-17, TC-3.2-04 |
| NFR-1 | TC-2.3-01, TC-2.4-04, 05, TC-2.5-03, TC-2.6-07, TC-3.5-05 |
| NFR-5 | TC-2.9-07, TC-3.6-01 |
| NFR-6 | TC-1.1-10, TC-3.1-06, TC-3.2-02 |

## Next Step

**Gate:** human approval of this `testcases.md`. Then implementation, task by task, starting with T-1.1.
