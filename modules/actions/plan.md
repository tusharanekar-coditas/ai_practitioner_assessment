# modules/actions/plan.md — Track Actions: Architecture and Approach

Status: **DRAFT** (2026-12-03, generated on product owner request with the recommended answers; awaiting review)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (approved 2026-12-03). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved), contract C1–C6. Builds on [`modules/auth/plan.md`](../auth/plan.md), [`modules/incidents/plan.md`](../incidents/plan.md) and [`modules/people/plan.md`](../people/plan.md).

---

## 1. Plan Decisions

The product owner asked for the recommended answer on every open point. Each row below is that answer.

| # | Question | Decision |
|---|----------|----------|
| A1 | Spec Open Questions OQ-1 – OQ-8 | Proposed defaults accepted. Spec marked approved, §11 changes applied (see §10) |
| A2 | Timeline `details` differ: actions spec said `actionId` and `changes.description`, the timeline-postmortem spec §4.1 (owner of every `details` schema, contract C4) says `actionItemId` and has no `description` key. `timelineService.record` validates `details` against the shared schema, so a mismatch fails at run time | Use the owner's name `actionItemId`. Add `description?: { changed: true }` to the owner's `ACTION_UPDATED` schema (additive), so a description-only edit still writes one valid entry (AC-R10). Domain events keep `actionId` (realtime spec E11/E12) |
| A3 | How does `ActionItemView` get `owner { id, name, isActive }`, `createdBy`, `incident { id, number, title, status }`? `userService.getSummariesByIds` has no `isActive` | Read-only Prisma relation `select` in `actions.repository.ts` (spec §9.2 allows it): one query per page, no N+1. Back-relation fields are added to `User` and `Incident` in `schema.prisma`; no writes to those tables. `number` is formatted with `formatIncidentNumber(seq)` from `packages/shared` |
| A4 | FK for `postmortem_id`? `postmortems` does not exist yet (actions is built 4th) | Plain nullable `uuid` column with an index, no FK now. The `timeline-postmortem` migration adds the FK (its plan P8) |
| A5 | Default list order (spec UC-4) in Prisma | Postgres enum `ActionStatus` is declared in display order (`OPEN`, `IN_PROGRESS`, `DONE`, `CANCELLED`), so `ORDER BY status` sorts correctly. `orderBy: [{ status: 'asc' }, { dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }]`. No raw SQL |
| A6 | Calendar date handling (OQ-4) | Prisma `DateTime @db.Date`. Shared helpers: `calendarDateSchema` (regex `^\d{4}-\d{2}-\d{2}$` plus a real-date check, so `2026-02-30` fails), `toDbDate('2026-12-03')` → `Date` at `00:00Z`, `fromDbDate(d)` → `d.toISOString().slice(0, 10)`. Dates are compared as `YYYY-MM-DD` strings |
| A7 | Check order on `/action-items/:id` endpoints (spec AC-R20) | `400` (Zod) → find the action's `incidentId` (`404 NOT_FOUND`) → `incidentService.lockForUpdate` → re-read the action under the lock → `403` → `400 INVALID_OWNER` → `409 INCIDENT_CLOSED` → `409 INVALID_TRANSITION` → no-op check. The incident of an existing action always exists (FK), so only the action can be `404` |
| A8 | Closed incident **and** no-op (same status / same values)? | `409` rules run before the no-op check, same as incidents (plan §5.2 step 3 before step 4). A same-status request on a Closed `MITIGATION` action → `409 INCIDENT_CLOSED`. A same-status request on a Closed `FOLLOW_UP` action → `200` no-op |
| A9 | Create flow: `assertWritable` also locks, but `403` and `400 INVALID_OWNER` must come before `409` | `lockForUpdate` (`404` + lock) → `requireIncidentRole` (`403`) → owner check (`400`) → `assertWritable` (`409`; the row is already locked by this transaction, so no wait). The `409` code and message stay owned by `incidents` |
| A10 | Owner check details | `userService.getActiveUserOrThrow(ownerId)`; any `NOT_FOUND` or inactive error → `400 INVALID_OWNER { ownerId }`. On `PATCH` the check runs only when `ownerId` differs from the current owner: keeping an inactive owner is not a change |
| A11 | `permissions` in lists | Pure `actionPermissions({ viewerId, viewerRole, ownerId, type, incidentStatus })`. Incident list: one `getRole` call per request. My actions: viewer is the owner of every row, no role lookup. `listByPostmortem`: one `getRole` when `viewerId` is given, else all `false` |
| A12 | How is the domain event tied to the commit, also inside `createFollowUp(tx, …)`? | Through the same after-commit queue `timelineService.record` uses (`afterCommit` of `runInTransaction`, reachable from `tx`). The caller's commit flushes it; rollback drops entry and event together |
| A13 | `description` normalisation | Trim; empty → `null`. Diff compares the normalised values, so `"  "` → `null` when already `null` is a no-op |
| A14 | Query parsing | `status` = comma-separated list parsed by Zod `preprocess` into an array of `ActionStatus`; `ALL` allowed only on `/me/action-items` and must be alone. `type` = one `ActionType`. Unknown values, unknown keys → `400 VALIDATION_ERROR` |
| A15 | My actions sort with `order=desc` on `dueDate` | Rows without a due date stay last for both orders. Ties by `createdAt asc`, then `id` |
| A16 | `:incidentId` format | UUID only (the web app already holds the incident id). `INC-0042` refs are resolved by the incidents detail page, not here |
| A17 | Concurrency | Every write locks the incident row first (AC-R19), so writes on one incident and incident status changes are serialised. No action-row lock and no retry needed |
| A18 | Follow-up lists on the postmortem page after an edit in the Actions panel | Action mutation hooks also invalidate `['incidents','detail',id,'postmortem']` when the action has a `postmortemId` (matches timeline-postmortem plan §9 item 3 for live updates) |

## 2. Approach Overview

| Phase | When | Builds |
|-------|------|--------|
| **1 — Shared contract and data model** | Module 4, after `people` | Shared enums, schemas, view type, error code, events, `canTransition`, `isOverdue`; `ActionItem` model and migration |
| **2 — Actions backend** | After phase 1 | Pure domain rules, repository with view projection, `actionService` (6 flows + 3 ports), routes, timeline entries, events, seed |
| **3 — Actions frontend** | After phase 2 | Actions panel slot on the incident page, create/edit dialog, status menu, My actions page, end-to-end journeys |

Each phase ends with passing tests. `timeline-postmortem` (built 6th) uses the phase 2 ports `createFollowUp` and `listByPostmortem`; nothing here waits for it.

## 3. Phase 1 — Shared Contract and Data Model

### 3.1 `packages/shared/src/actions/`

| Export | Content |
|--------|---------|
| `ActionStatus`, `ActionType` | Enums (`CONTEXT.md` §6.2), if not already present |
| `ACTION_TRANSITIONS`, `canTransition(from, to)`, `allowedNextActionStatuses(from)` | Spec §4.2 table. `canTransition(x, x)` is `false`; the service treats same status as a no-op before asking |
| `isOpenAction(status)` | `OPEN` or `IN_PROGRESS` |
| `isOverdue(dueDate, status, today)` | `dueDate !== null && isOpenAction(status) && today > dueDate` (string compare, A6) |
| `calendarDateSchema`, `toDbDate`, `fromDbDate` | A6 |
| `createActionItemSchema` | `.strict()` `{ title: trimmed 1–200, type: ActionType, ownerId: uuid, description?: trimmed ≤ 5000 \| null, dueDate?: calendarDate \| null }` |
| `createFollowUpInputSchema` | Same without `type` (re-exported for `timeline-postmortem`, its plan §3) |
| `updateActionItemSchema` | `.strict()` `{ title?, description?, ownerId?, dueDate? }`, all as above; `{}` allowed |
| `changeActionStatusSchema` | `.strict()` `{ status: ActionStatus }` |
| `actionItemQuerySchema` | `{ status?: ActionStatus[], type?: ActionType, page, pageSize }` (A14) |
| `myActionItemQuerySchema` | `{ status?: ActionStatus[] \| 'ALL' (default [OPEN, IN_PROGRESS]), type?, dueBefore?: calendarDate, sort: 'dueDate' \| 'createdAt' \| 'updatedAt' (default dueDate), order: 'asc' \| 'desc' (default asc), page, pageSize }` |
| `actionItemViewSchema`, `ActionItemView` | Spec §4.4: all fields, refs, `dueDate` as `YYYY-MM-DD \| null`, `permissions { canChangeStatus, canEdit }` |
| Error code | `INVALID_OWNER` (reuses `INCIDENT_CLOSED`, `INVALID_TRANSITION`, `FORBIDDEN`) |
| Event payloads | `ActionCreatedEvent { incidentId, actorId, occurredAt, actionId, ownerId, type, status }`, `ActionUpdatedEvent { …, fields: ActionField[] }` with `ActionField = 'title' \| 'description' \| 'ownerId' \| 'dueDate' \| 'status'` |
| Timeline schema change | `ACTION_UPDATED.details.changes.description?: { changed: true }` in the timeline `details` union (A2), if the `incidents` build did not add it already |

### 3.2 Prisma model

```prisma
enum ActionStatus {
  OPEN         // declaration order = list order (A5)
  IN_PROGRESS
  DONE
  CANCELLED
}

enum ActionType {
  MITIGATION
  FOLLOW_UP
}

model ActionItem {
  id           String       @id @default(uuid()) @db.Uuid
  incidentId   String       @map("incident_id") @db.Uuid
  postmortemId String?      @map("postmortem_id") @db.Uuid      // FK added by timeline-postmortem (A4)
  type         ActionType
  title        String       @db.VarChar(200)
  description  String?      @db.VarChar(5000)
  ownerId      String       @map("owner_id") @db.Uuid
  createdById  String       @map("created_by_id") @db.Uuid
  status       ActionStatus @default(OPEN)
  dueDate      DateTime?    @map("due_date") @db.Date
  endedAt      DateTime?    @map("ended_at") @db.Timestamptz
  createdAt    DateTime     @default(now()) @map("created_at") @db.Timestamptz
  updatedAt    DateTime     @updatedAt @map("updated_at") @db.Timestamptz
  incident     Incident     @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  owner        User         @relation("ActionOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  createdBy    User         @relation("ActionCreatedBy", fields: [createdById], references: [id], onDelete: Restrict)

  @@index([incidentId])
  @@index([ownerId, status])
  @@index([postmortemId])
  @@map("action_items")
}
```

Raw SQL appended to the same migration (data guards the API already enforces):

```sql
ALTER TABLE action_items ADD CONSTRAINT action_items_title_not_blank CHECK (length(btrim(title)) > 0);
ALTER TABLE action_items ADD CONSTRAINT action_items_ended_at_matches_status
  CHECK ((status IN ('DONE','CANCELLED')) = (ended_at IS NOT NULL));
ALTER TABLE action_items ADD CONSTRAINT action_items_follow_up_type
  CHECK (postmortem_id IS NULL OR type = 'FOLLOW_UP');
```

`User` gains `ownedActions ActionItem[] @relation("ActionOwner")` and `createdActions ActionItem[] @relation("ActionCreatedBy")`; `Incident` gains `actionItems ActionItem[]`. Users and incidents are never hard-deleted, so `Restrict` never fires.

## 4. Phase 2 — Actions Backend

### 4.1 File layout

```
apps/api/src/modules/actions/
├── actions.routes.ts       # /incidents/:incidentId/action-items, /action-items/:id*, /me/action-items
├── actions.controller.ts   # Zod parse, call service, shape response
├── actions.service.ts      # actionService: flows (4.4) + ports (4.6)
├── actions.repository.ts   # Prisma queries, view projection (A3), list ordering (A5)
├── actions.domain.ts       # pure rules (4.2)
├── actions.mapper.ts       # row + refs + permissions -> ActionItemView
├── actions.events.ts       # typed bus map entries
└── __tests__/
    ├── actions.domain.test.ts
    ├── actions.create.api.test.ts
    ├── actions.status.api.test.ts
    ├── actions.edit.api.test.ts
    ├── actions.read.api.test.ts
    ├── actions.ports.api.test.ts
    └── actions.concurrency.api.test.ts
```

### 4.2 Pure domain rules (`actions.domain.ts`)

Each function returns `{ ok: true, … }` or `{ ok: false, code, details? }`. No I/O (NFR-5).

| Function | Result / errors | Rules |
|----------|-----------------|-------|
| `authorizeActionWrite({ viewerId, viewerRole, ownerId })` | `ok` if `viewerId = ownerId` or `viewerRole = COMMANDER`; else `FORBIDDEN` | AC-R7, AC-R8 |
| `checkClosedForStatus({ incidentStatus, type })` | `INCIDENT_CLOSED` if `CLOSED` and `MITIGATION` | AC-R9 |
| `checkClosedForEdit({ incidentStatus })` | `INCIDENT_CLOSED` if `CLOSED` | AC-R9 |
| `planStatusChange({ from, to, now })` | `NO_CHANGE` if equal; `INVALID_TRANSITION { from, to, allowed }` if `!canTransition`; else `{ status: to, endedAt }` with `endedAt = now` for `DONE`/`CANCELLED`, `null` for `OPEN`/`IN_PROGRESS` | AC-R6, AC-R11, AC-R14 |
| `diffActionDetails(current, input)` | `{ fields, changes, data }`; `fields` empty → no-op. `changes` in the timeline shape (A2): `title { from, to }`, `description { changed: true }`, `owner { from, to }` (refs filled by the service), `dueDate { from, to }` | AC-R8, AC-R11, A13 |
| `actionPermissions({ viewerId, viewerRole, ownerId, type, incidentStatus })` | `{ canChangeStatus, canEdit }` (A11) | Spec §4.4 |
| `normalizeDescription(s)` | Trimmed string or `null` | A13 |

### 4.3 Write skeleton

```
runActionWrite(actor, target, body) = runInTransaction(async (tx, afterCommit) => {
  1. incidentId = target.incidentId ?? repo.findIncidentId(target.actionId)     // 404 NOT_FOUND (A7)
  2. incident  = incidentService.lockForUpdate(tx, incidentId)                   // 404 (create path), lock
  3. action    = target.actionId ? repo.getForWrite(tx, target.actionId) : null  // fresh under the lock
  4. role      = participantService.getRole(incidentId, actor.id, { tx })
  5. flow body: authorize (403) → owner check (400 INVALID_OWNER) → closed rule (409)
       → plan / diff (409 or NO_CHANGE → return current view, nothing written)
       → write row → timelineService.record(tx, …) → afterCommit.push(action event)
})
→ after commit: info log (4.8), return view built by repo.getView(id, actor.id)
```

`runInTransaction` and `afterCommit` come from the incidents build (incidents plan §5.2). Default isolation (Read Committed) is enough because of the incident row lock (A17).

### 4.4 Flows

| Use case | Body |
|----------|------|
| UC-1 Create | step 1 uses `:incidentId` → `participantService.requireIncidentRole(incidentId, actor, [COMMANDER, COMMS_LEAD, RESPONDER], { tx })` (`403`) → owner check (A10) → `incidentService.assertWritable(tx, incidentId)` (`409`, A9) → insert `{ status: OPEN, createdById: actor, postmortemId: null }` → `ACTION_CREATED { actionItemId, title, type, owner, dueDate, postmortemId: null }` → `action.created`. `201` |
| UC-2 Change status | `authorizeActionWrite` (`403`) → `checkClosedForStatus` (`409`) → `planStatusChange` (`409` / no-op) → update `status`, `endedAt` → `ACTION_UPDATED { actionItemId, title, changes: { status } }` → `action.updated { fields: ['status'] }`. `200` |
| UC-3 Edit / reassign | `authorizeActionWrite` (`403`) → if `ownerId` given and differs: owner check (`400`) → `checkClosedForEdit` (`409`) → `diffActionDetails` (no-op if empty) → update changed columns → `ACTION_UPDATED { actionItemId, title: newTitle, changes }` → `action.updated { fields }`. `200`. Works in any action status |
| UC-4 List by incident | `incidentService.getIncidentOrThrow` (`404`) → `getRole` once → `repo.listByIncident(incidentId, filters, page)` ordered per A5 → map with permissions |
| UC-5 Get one | `repo.getView(id)` (`404`) → `getRole(view.incidentId, viewer)` → map |
| UC-6 My actions | `repo.listByOwner(viewer, filters, sort, page)`: `ownerId = viewer`; `status in` (default open, `ALL` = no filter); `type`; `dueBefore` → `dueDate < dueBefore` (nulls excluded); order per A15. Permissions with `viewerRole = null` (viewer is owner) |

Snapshots for `owner` refs in `details` (`{ id, name }`) are read in the same transaction (contract C4).

### 4.5 Repository view projection (A3)

```ts
const viewSelect = {
  id: true, incidentId: true, postmortemId: true, type: true, title: true, description: true,
  status: true, dueDate: true, endedAt: true, createdAt: true, updatedAt: true,
  owner: { select: { id: true, name: true, isActive: true } },
  createdBy: { select: { id: true, name: true } },
  incident: { select: { id: true, seq: true, title: true, status: true } },
} satisfies Prisma.ActionItemSelect;
```

`actions.mapper.ts` turns `seq` into `number` (`formatIncidentNumber`), `dueDate` into `YYYY-MM-DD` (`fromDbDate`) and adds `permissions`. Lists run `findMany` + `count` in one `$transaction([...])`.

### 4.6 Ports for other modules (contract C3)

| Function | Behaviour |
|----------|-----------|
| `createFollowUp(tx, { incidentId, postmortemId, title, description?, ownerId, dueDate?, actorId })` | Parses input with `createFollowUpInputSchema` (`400`). Runs the UC-1 body inside the **caller's** `tx` (steps 2–5 of §4.3) with `type = FOLLOW_UP` and the given `postmortemId`; the timeline entry carries `postmortemId`. Event goes on the caller's after-commit queue (A12). Returns `ActionItemView` (permissions for `actorId`). Does not read `Postmortem` (spec UC-8) |
| `listByPostmortem(postmortemId, { viewerId? })` | All actions with that `postmortemId`, ordered per A5, no pagination (a postmortem has few follow-ups). Permissions per A11 |
| `listByIncident(incidentId, filters, { viewerId? })` | Same as UC-4 for server-side callers |

### 4.7 Routes and controller

Mounted under `requireAuth`. Validation via `validate({ params, body, query })` with §3.1 schemas (`400` before any DB call, C1).

| Route | Controller → service |
|-------|----------------------|
| `GET /incidents/:incidentId/action-items` | `listForIncident(req.user, incidentId, query)` |
| `POST /incidents/:incidentId/action-items` | `create(req.user, incidentId, body)` → `201` |
| `GET /action-items/:id` | `get(req.user, id)` |
| `PATCH /action-items/:id` | `update(req.user, id, body)` |
| `POST /action-items/:id/status` | `changeStatus(req.user, id, body.status)` |
| `GET /me/action-items` | `listMine(req.user, query)` |

### 4.8 Timeline entries, events and logging

| Change | Timeline type (`details`) | Domain event (payload + `incidentId`, `actorId`, `occurredAt`) |
|--------|---------------------------|----------------------------------------------------------------|
| Create / follow-up | `ACTION_CREATED { actionItemId, title, type, owner, dueDate, postmortemId }` | `action.created { actionId, ownerId, type, status: OPEN }` |
| Status change | `ACTION_UPDATED { actionItemId, title, changes: { status } }` | `action.updated { actionId, ownerId, type, status, fields: ['status'] }` |
| Detail edit | `ACTION_UPDATED { actionItemId, title, changes }` | `action.updated { …, fields }` (`ownerId` = owner after the change) |

`occurredAt` of the event = the `occurredAt` of the timeline entry. Logs: `info { event: 'action.created' | 'action.updated', actorId, incidentId, actionId, fields }` after commit. Titles and descriptions are never logged.

### 4.9 Seed

Sample incidents get actions through `actionService` as their IC, so timeline entries exist: on the `MONITORING` incident two `MITIGATION` actions (one `IN_PROGRESS`, one `DONE`) and one overdue `OPEN` action owned by a demo Member; on the `RESOLVED` incident one `FOLLOW_UP` (`OPEN`, due in 14 days). Nothing is seeded on the `CLOSED` incident: the service refuses it (AC-R9), and the seed uses only service calls. Found by exact title before creating, so re-runs add nothing.

## 5. Phase 3 — Actions Frontend

### 5.1 Feature folder

```
apps/web/src/features/actions/
├── api.ts                        # calls through lib/api.ts
├── hooks/useIncidentActions.ts   # ['incidents','detail',id,'actions'], pageSize=100
├── hooks/useMyActions.ts         # ['actions','mine',filters]
├── hooks/useActionMutations.ts   # create, update, changeStatus + invalidation (5.3)
├── localToday.ts                 # viewer's local date as YYYY-MM-DD (en-CA format)
├── ActionsPanel.tsx              # incidents detail slot 'actions': Mitigation and Follow-up groups
├── ActionRow.tsx                 # title, status badge, owner (+ inactive), due date, Overdue, "from postmortem"
├── ActionStatusMenu.tsx          # allowedNextActionStatuses(status), only when permissions.canChangeStatus
├── ActionFormDialog.tsx          # create / edit; owner picker ['users',q]; past-date warning
├── MyActionsPage.tsx             # /my-actions table, filters, sort, inline status
├── errorMessages.ts              # INVALID_OWNER, INCIDENT_CLOSED, FORBIDDEN, INVALID_TRANSITION → text
├── register.ts                   # registerIncidentSlot('actions', ActionsPanel), route + nav link "My actions"
└── __tests__/
```

### 5.2 Viewer state

`me` from `['auth','me']`; own incident role from the participants list (`['incidents','detail',id,'participants']`). "Add action" shows for `COMMANDER`, `COMMS_LEAD`, `RESPONDER` while the incident is not `CLOSED`. Row controls follow `permissions` from the server. They only hide buttons; the server decides.

### 5.3 Cache updates

After a successful create, edit or status change: invalidate `['incidents','detail',id,'actions']` and `['actions','mine']` (prefix). If the action has a `postmortemId`, also `['incidents','detail',id,'postmortem']` (A18). On `409 INCIDENT_CLOSED` / `INVALID_TRANSITION` / `403`: show the message and refetch the same keys. Live updates for other viewers come from `realtime` (same keys). My actions refetches on window focus.

### 5.4 UI rules (spec §10)

- Overdue badge = `isOverdue(dueDate, status, localToday())`. Due dates shown as local calendar dates, never shifted by timezone.
- Date picker warns (does not block) when the date is before `localToday()` (AC-R15).
- Closed incident: "read-only" note; Add and Edit hidden; follow-up status menus stay.
- My actions: default filter Open + In progress; "Overdue only" sends `dueBefore = localToday()`; rows of Closed incidents show a read-only marker except follow-up status.
- Laptop and tablet widths (NFR-4).

## 6. Testing Approach

Detailed cases go in `testcases.md`.

| Level | What |
|-------|------|
| Unit | Every `actions.domain.ts` function and branch; shared `canTransition` (full 4×4 matrix), `isOverdue`, `calendarDateSchema`, request schemas; `localToday` |
| Integration (Supertest) | Every endpoint and UC acceptance criterion; check order (C1) with combined failures; one timeline entry + one event per change, none on failure or no-op; Closed rules per type; ports `createFollowUp` (commit and rollback of the caller's `tx`) and `listByPostmortem`; migration constraints |
| Concurrency | Real Postgres: status change vs incident Close for both types, two status changes on one action, create vs Close |
| Frontend | Panel grouping, badges, control visibility, dialog success and error paths, My actions filters and sort, cache invalidation |
| End-to-end | Responder creates a mitigation for a Member → owner moves it to Done → timeline shows both entries → My actions of the owner; Closed incident: follow-up status still changes, mitigation read-only |

Helpers: `createIncident({ commander, status })` (incidents tests), `addParticipant(incident, user, role)` (people tests), `createAction({ incident, owner, type, status, dueDate })` (repo insert for setup), `captureEvents()` (bus spy), `timelineOf(incidentId)`, injected `clock`.

## 7. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Lock the incident row for every action write (A17) | Simple, correct ordering with Close (AC-R19) | Action writes queue behind other writes on the same incident. Fine at demo scale |
| Read-only relation joins to `User` and `Incident` (A3) | One query per page, includes `isActive` | Actions reads tables owned by other modules; limited to `select`, reviewed in code review |
| Viewer-local overdue (OQ-4) | Matches how people think about due dates | Two viewers in different timezones can see the flag at different times |
| `postmortem_id` without FK until module 6 (A4) | Actions builds before postmortems exist | Integrity relies on `createFollowUp` being the only writer until the FK lands |
| No action-row lock | Fewer locks | Relies on every write path taking the incident lock first; covered by the concurrency suite |
| Follow-ups not reassignable after Close (OQ-5) | Literal §8 rule 7 | A follow-up whose owner leaves can only be cancelled after Close |

## 8. Operations Notes (for `operations.md`, Phase 3)

- One migration (`actions`), no new environment variables, no background jobs (overdue is computed on read).
- Logs per §4.8. A spike of `INCIDENT_CLOSED` on `/action-items/*/status` usually means stale clients; worth a dashboard panel.

## 9. Requirement Coverage

| Requirement | Plan sections |
|-------------|---------------|
| ACT-1 | §3.1, §4.4 UC-1, §5 |
| ACT-2 | §3.1 (`canTransition`), §4.2 `planStatusChange`, §4.4 UC-2 |
| ACT-3 | §3.2, §4.4 UC-1, §4.6 |
| ACT-4 | §4.2, §4.4 UC-2 / UC-3, §4.8 |
| ACT-5 | §4.4 UC-6, §5.1 `MyActionsPage` |
| ACT-6 | §3.1 `isOverdue`, §5.4 |
| PM-3 | §4.6 `createFollowUp`, `listByPostmortem` |
| TL-1 / NFR-2 | §4.3, §4.8 |
| §8 rule 7 | §4.2 closed rules, A8, A9 |
| NFR-1 | §4.3, §4.4 (service-layer checks) |
| NFR-5 | §4.2 pure rules, §6 |
| NFR-6 | A6, §5.4 |

## 10. Changes Made to Approved Files

Applied 2026-12-03 with the recommended answers (A1, A2), commit `a51b5ff`.

1. **`modules/actions/spec.md`**: status approved; §14 answered with the proposed defaults; §7 `details` use `actionItemId`; §9.1 `listByPostmortem(postmortemId, { viewerId? })`; §11 marked applied with new item 7.
2. **`REQUIREMENTS.md`** (spec §11 items 1–3): ACT-1 excludes Observers and requires an active owner; ACT-2 points to the transition table; ACT-4 adds detail edits.
3. **`CONTEXT.md`** (spec §11 items 4–5): §6.3 calendar dates; §5 `ActionItem` purpose names the incident and postmortem links.
4. **`modules/timeline-postmortem/spec.md` §4.1**: `ACTION_UPDATED.changes.description?: { changed: true }` (A2).

## 11. Next Step

**Gate:** human approval of this `plan.md`. Then `modules/actions/tasks.md`.
