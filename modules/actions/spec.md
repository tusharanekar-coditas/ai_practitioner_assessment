# modules/actions/spec.md — Track Actions

Status: **APPROVED** (2026-12-03, product owner: every Open Question answered with its proposed default; §11 changes applied)
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.5, PM-3, §7, §8 (approved), [`modules/auth/spec.md`](../auth/spec.md) (approved), cross-module contract C1–C7 (reconciliation of the module drafts; to be folded into `CONTEXT.md`)

---

## 1. Purpose

Lets incident participants create action items, give each one an owner and an optional due date, and track it to Done or Cancelled. Mitigation actions are worked during the incident. Follow-up actions come after it, often from the postmortem, and stay changeable after the incident is Closed. Every change lands on the incident timeline. Each user gets one "My actions" page across all incidents.

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| ACT-1 | Participants create action items: title, description, owner, optional due date | Must |
| ACT-2 | Action status: Open → In Progress → Done, or Cancelled | Must |
| ACT-3 | Action type: Mitigation or Follow-up | Must |
| ACT-4 | Owner or IC updates action status; changes recorded on the timeline | Must |
| ACT-5 | "My actions" page across incidents | Must |
| ACT-6 | Overdue actions are flagged | Should |
| PM-3 | Follow-up actions created from the postmortem are linked action items (service interface only; the postmortem UI belongs to `timeline-postmortem`) | Must |
| TL-1 | Timeline auto-records "action created/updated" (this module writes those entries) | Must |
| §8 rule 7 | Closed incidents are read-only, except follow-up action status | — |
| NFR-1, NFR-2, NFR-6 | Server-side authorization, audit via timeline, UTC time | — |

## 3. Clarification Log (module level)

Decisions taken from the approved files. Points the approved files leave open are in §14 Open Questions; this spec assumes their proposed defaults.

| # | Question | Decision | Source |
|---|----------|----------|--------|
| C1 | Which "participants" may create actions? | Participants with role `COMMANDER`, `COMMS_LEAD` or `RESPONDER`. Observers are read-only. Non-participants (including Admins) cannot create | REQUIREMENTS §4.2 (Observer = read-only follower), CONTEXT §6.5 |
| C2 | Who may be the owner? | Any **active** user. They do not need to be a participant (see OQ-1) | ACT-1 "any user", AU-R16 |
| C3 | Who reads actions? | Any logged-in user, same as the incident detail page. App role `ADMIN` gives no incident role, so an Admin who is not a participant cannot create, edit or change status | INC-8, contract C2 |
| C4 | Can actions be deleted? | No. Use `CANCELLED`. Keeps the audit trail whole | NFR-2, TL-3 spirit |
| C5 | Which actions can still change after Close? | Only the **status** of `FOLLOW_UP` actions (see OQ-5) | §8 rule 7 |
| C6 | How does the postmortem link a follow-up? | The `timeline-postmortem` module calls `actionService.createFollowUp(...)`. The action stores `postmortemId` and is always `FOLLOW_UP` | PM-3 |
| C7 | Due date type? | Calendar date (`YYYY-MM-DD`), no time, no timezone (see OQ-4) | NFR-6 |

## 4. Domain Model

### 4.1 `ActionItem`

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `incidentId` | UUID | FK → `Incident`. Required. Never changes |
| `postmortemId` | UUID? | FK → `Postmortem`. Set only by `createFollowUp` (PM-3). Never changes. `null` for actions created on the incident page |
| `type` | `ActionType` | `MITIGATION` or `FOLLOW_UP`. Required. Never changes |
| `title` | string | Required, 1–200 chars after trimming |
| `description` | string? | 0–5000 chars after trimming. Empty string stored as `null` |
| `ownerId` | UUID | FK → `User`. Required. Must be active when set (AC-R3) |
| `createdById` | UUID | FK → `User`. The caller who created it. Never changes |
| `status` | `ActionStatus` | `OPEN`, `IN_PROGRESS`, `DONE`, `CANCELLED`. Starts `OPEN` |
| `dueDate` | date? | Calendar date, stored as Postgres `date`, sent as `YYYY-MM-DD`. Optional (see OQ-4) |
| `endedAt` | timestamptz? | Set when status becomes `DONE` or `CANCELLED`. Cleared on reopen |
| `createdAt`, `updatedAt` | timestamptz | UTC |

Indexes needed (detail in `plan.md`): `(incidentId)`, `(ownerId, status)`, `(postmortemId)`.

### 4.2 Status transitions

Pure domain function `canTransition(from, to)`. Assumes OQ-3 default.

| From | To | Allowed | Note |
|------|----|---------|------|
| `OPEN` | `IN_PROGRESS` | Yes | Start work |
| `OPEN` | `DONE` | Yes | Shortcut for quick fixes (see OQ-3) |
| `OPEN` | `CANCELLED` | Yes | |
| `IN_PROGRESS` | `DONE` | Yes | |
| `IN_PROGRESS` | `CANCELLED` | Yes | |
| `IN_PROGRESS` | `OPEN` | Yes | Step back (work stopped) |
| `DONE` | `OPEN` | Yes | Reopen (see OQ-3) |
| `CANCELLED` | `OPEN` | Yes | Reopen (see OQ-3) |
| `DONE` | `IN_PROGRESS`, `CANCELLED` | No | Reopen to `OPEN` first |
| `CANCELLED` | `IN_PROGRESS`, `DONE` | No | Reopen to `OPEN` first |
| any | same status | No-op | `200`, nothing written (AC-R11) |

Any "No" → `409 INVALID_TRANSITION` with `details: { from, to, allowed }` (`allowed` = statuses reachable from `from`). The code is owned by `incidents` and reused here (contract C3).

Terms: an **open action** has status `OPEN` or `IN_PROGRESS`. An **open incident** is any incident not `CLOSED`, and an **active incident** is `INVESTIGATING`, `IDENTIFIED` or `MONITORING` (contract C2). Action rules depend only on whether the incident is `CLOSED`.

### 4.3 Overdue (ACT-6)

Pure function `isOverdue(dueDate, status, today)` in `packages/shared`, so API and web use the same rule. Assumes OQ-4 default.

- An action is **overdue** when `dueDate` is set, `status` is `OPEN` or `IN_PROGRESS`, and `today > dueDate`.
- `today` is the **viewer's local calendar date** (browser timezone, NFR-6). An action due today is not overdue.
- The server stores no overdue flag. The web app computes it. Server filters take an explicit `dueBefore=YYYY-MM-DD`, which the web app fills with its local `today`.

### 4.4 Views

| View | Fields | Who sees it |
|------|--------|-------------|
| `ActionItemView` | All fields of §4.1 except FKs replaced by refs: `owner { id, name, isActive }`, `createdBy { id, name }`, `incident { id, number, title, status }` (`number` is the string `"INC-0042"`, as returned by `incidentService`). Plus `permissions { canChangeStatus, canEdit }` computed for the caller | Any logged-in user |

`permissions` lets the UI hide controls. The server still checks every call (CONTEXT §6.5).

## 5. Business Rules

| # | Rule | Source |
|---|------|--------|
| AC-R1 | Any logged-in user can read the actions of any incident and their own "My actions" list | C3, NFR-1 |
| AC-R2 | To create an action on an incident, the caller must be a participant with role `COMMANDER`, `COMMS_LEAD` or `RESPONDER`. Otherwise `403 FORBIDDEN` | ACT-1, C1 |
| AC-R3 | The owner must be an existing, active user (`userService.getActiveUserOrThrow`). Unknown or inactive → `400 INVALID_OWNER`. The owner is not added to the incident as a participant (see OQ-1) | ACT-1, AU-R16 |
| AC-R4 | `type` is required on create. The REST endpoint accepts `MITIGATION` or `FOLLOW_UP` and never takes `postmortemId`. `createFollowUp` (PM-3) always sets `FOLLOW_UP` and the given `postmortemId`. `type`, `incidentId`, `postmortemId`, `createdById` never change | ACT-3, PM-3 |
| AC-R5 | New actions start `OPEN` | ACT-2 |
| AC-R6 | Status changes follow §4.2 only | ACT-2 |
| AC-R7 | Only the current owner or the incident's `COMMANDER` changes status. The owner may do so even when not a participant. Others → `403 FORBIDDEN` | ACT-4 |
| AC-R8 | Only the current owner or the incident's `COMMANDER` edits `title`, `description`, `dueDate` and `ownerId` (see OQ-2). A new owner must pass AC-R3 | ACT-4 (extended) |
| AC-R9 | On a `CLOSED` incident: no create, no detail edits (`title`, `description`, `dueDate`, `ownerId`), no status change of `MITIGATION` actions. All → `409 INCIDENT_CLOSED`. Status changes of `FOLLOW_UP` actions stay allowed, including reopen (see OQ-5). The `COMMANDER` at close time is still the IC for AC-R7. Create and detail edits use `incidentService.assertWritable(tx, incidentId)`. Status changes use `incidentService.lockForUpdate(tx, incidentId)` and then apply this rule by action type | §8 rule 7, contract C3 |
| AC-R10 | Every create, detail edit and status change writes exactly **one** timeline entry through `timelineService.record(tx, ...)` in the same DB transaction as the change. This also applies to follow-up status changes on Closed incidents (see OQ-6). `record()` does no status check and queues its own `timeline.entry-created` event | ACT-4, TL-1, NFR-2, CONTEXT §3.2, contract C3 |
| AC-R11 | An update that changes nothing (same status, same field values) returns `200` with the current view and writes no timeline entry and no event | NFR-2 (no noise) |
| AC-R12 | After commit, the service emits domain event `action.created` or `action.updated` (payloads in §9.1, no free text). Nothing is emitted on rollback or no-op | CONTEXT §3.2, contract C5 |
| AC-R19 | Every write locks the incident row first (`assertWritable` or `lockForUpdate`), so writes on one incident are serialized with incident status changes. A status change racing with Close sees the final incident status | contract C3 |
| AC-R20 | Checks run in this order on every endpoint: `401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` → `404 NOT_FOUND` (incident, then action) → `403 FORBIDDEN` (role / owner) → `400 INVALID_OWNER` → `409` business rules (`INCIDENT_CLOSED`, `INVALID_TRANSITION`) | contract C1 |
| AC-R13 | Actions are never deleted. Cancel instead | C4 |
| AC-R14 | `endedAt` is set to now (UTC) on entering `DONE` or `CANCELLED`, and cleared on reopen to `OPEN` | ACT-2 |
| AC-R15 | `dueDate` may be any valid calendar date, past dates included (allows back-filling). The UI warns when it is before the viewer's local today | OQ-4 |
| AC-R16 | Deactivating a user does not change their actions. They keep the owner, show as `owner.isActive = false`, and the IC can reassign (while not Closed) or change status (see OQ-7) | AU-R16 |
| AC-R17 | Closing an incident is not blocked by open actions, and nothing is auto-changed. Open `MITIGATION` actions of a Closed incident stay as they are, read-only (see OQ-8) | §8 rule 7 |
| AC-R18 | An owner who leaves the incident (PPL-4) stays the owner | C2 |

## 6. Use Cases and Acceptance Criteria

Error checks in every use case follow the order in AC-R20 (contract C1). Example: an Observer creating an action on a Closed incident gets `403 FORBIDDEN`, not `409 INCIDENT_CLOSED`.

### UC-1 Create an action on the incident page (ACT-1, ACT-3)
- **Given** a participant with role `COMMANDER`, `COMMS_LEAD` or `RESPONDER` on an incident that is not `CLOSED`, **when** they send `title`, `type`, `ownerId` and optional `description` and `dueDate`, **then** the action is stored with `status = OPEN`, `createdById` = caller, one `ACTION_CREATED` timeline entry is written in the same transaction, `action.created` is emitted after commit, and the response is `201 ActionItemView`.
- Caller is an `OBSERVER` or not a participant → `403 FORBIDDEN`.
- Incident does not exist → `404 NOT_FOUND`.
- Incident is `CLOSED` → `409 INCIDENT_CLOSED`.
- Owner unknown or inactive → `400 INVALID_OWNER`.
- Missing or bad `title`, `type`, bad `dueDate` format, or unknown field (e.g. `postmortemId`, `status`) → `400 VALIDATION_ERROR`.
- Owner who is not a participant is accepted and is not added as a participant (OQ-1).

### UC-2 Change status (ACT-2, ACT-4)
- **Given** the owner or the IC, **when** they send a `status` allowed by §4.2, **then** status changes, `endedAt` follows AC-R14, one `ACTION_UPDATED` timeline entry with `changes.status { from, to }` is written, `action.updated` is emitted, and the response is `200 ActionItemView`.
- Caller is neither owner nor IC → `403 FORBIDDEN` (a Responder who is not the owner is refused).
- Transition not in §4.2 → `409 INVALID_TRANSITION` with `details: { from, to, allowed }`.
- Same status as now → `200`, no timeline entry, no event (AC-R11).
- Incident `CLOSED` and action is `MITIGATION` → `409 INCIDENT_CLOSED`.
- Incident `CLOSED` and action is `FOLLOW_UP` → allowed, timeline entry still written (OQ-5, OQ-6).
- Action does not exist → `404 NOT_FOUND`.

### UC-3 Edit details or reassign (ACT-4 extended)
- **Given** the owner or the IC on an incident that is not `CLOSED`, **when** they send any of `title`, `description`, `dueDate` (`null` clears it), `ownerId`, **then** the changed fields are saved, one `ACTION_UPDATED` timeline entry lists all changed fields, `action.updated` is emitted, and the response is `200 ActionItemView`.
- Allowed in any action status (including `DONE` and `CANCELLED`).
- Caller is neither owner nor IC → `403 FORBIDDEN` (OQ-2).
- New owner unknown or inactive → `400 INVALID_OWNER`.
- Incident `CLOSED` → `409 INCIDENT_CLOSED`, for both action types (OQ-5).
- Body contains `status`, `type`, `incidentId` or `postmortemId` → `400 VALIDATION_ERROR` (status has its own endpoint).
- Empty body or no real change → `200`, nothing written (AC-R11).

### UC-4 List actions of an incident (INC-8, RT-1)
- Any logged-in user gets the incident's actions as `ActionItemView`, paginated, filterable by `status` (multi) and `type`.
- Default sort: `OPEN`, `IN_PROGRESS`, `DONE`, `CANCELLED`; then `dueDate` ascending with no due date last; then `createdAt` ascending.
- Incident does not exist → `404 NOT_FOUND`.

### UC-5 Get one action
- Any logged-in user gets the `ActionItemView`, or `404 NOT_FOUND`.

### UC-6 My actions (ACT-5)
- Returns actions where `ownerId` = caller, across all incidents (Closed ones included), as `ActionItemView`, paginated.
- Filters: `status` (multi, default `OPEN,IN_PROGRESS`; `status=ALL` returns every status), `type`, `dueBefore=YYYY-MM-DD` (returns only actions with `dueDate < dueBefore`; the web app uses it with local today for "Overdue only").
- Sort: `sort=dueDate|createdAt|updatedAt`, `order=asc|desc`. Default `dueDate asc`, no due date last, ties by `createdAt asc`.
- Bad filter or sort value → `400 VALIDATION_ERROR`.
- A user with no actions gets `{ items: [], total: 0, page, pageSize }`.

### UC-7 Overdue flag (ACT-6, Should)
- On the incident Actions panel and the My actions page, every action where `isOverdue(dueDate, status, localToday)` is true shows an "Overdue" badge.
- Due today → not overdue. `DONE` or `CANCELLED` → never overdue. No due date → never overdue.

### UC-8 Follow-up from the postmortem (PM-3)
- `timeline-postmortem` calls `actionService.createFollowUp(tx, ...)` (§9.1) with the postmortem's incident and ID. The action is created as in UC-1 with `type = FOLLOW_UP` and `postmortemId` set, inside the caller's transaction (`tx` is required). The timeline entry is written in that transaction, and `action.created` is queued on its after-commit queue.
- Same checks as UC-1: caller role (AC-R2), owner active (AC-R3), incident not `CLOSED` (AC-R9). Same errors.
- The caller guarantees that the postmortem belongs to the incident and that the postmortem may be edited (e.g. not `PUBLISHED`). Actions does not read `Postmortem`.
- After creation the follow-up behaves like any other action (UC-2, UC-3). Publishing the postmortem does not freeze its follow-ups.

### UC-9 Owner deactivated (AU-R16)
- Their actions stay unchanged and show the owner with an "inactive" badge (`owner.isActive = false`).
- The IC can reassign (UC-3, while not Closed) or change status (UC-2). Assigning a new action to that user → `400 INVALID_OWNER` (OQ-7).

## 7. Timeline Entries Written

Written via `timelineService.record(tx, { incidentId, type, actorId, details })`. `actorId` = caller. `occurredAt` is left out (defaults to now, UTC). People in `details` are `{ id, name }` snapshots at event time (contract C4).

| Type | When | `details` |
|------|------|-----------|
| `ACTION_CREATED` | UC-1, UC-8 | `{ actionItemId, title, type, owner: { id, name }, dueDate, postmortemId }` |
| `ACTION_UPDATED` | UC-2, UC-3 | `{ actionItemId, title, changes }`. `changes` holds only changed fields: `status { from, to }`, `title { from, to }`, `description { changed: true }` (text not copied), `owner { from: { id, name }, to: { id, name } }`, `dueDate { from, to }` |

Field names follow the `details` schemas in the timeline-postmortem spec §4.1, which owns them (contract C4). `title` in `ACTION_UPDATED` is the title after the change. Domain events keep `actionId` (§9.1, realtime spec E11/E12).

## 8. API Contract

Base path `/api/v1`. All endpoints need `requireAuth`. Errors follow `CONTEXT.md` §6.4.

| Method | Path | Who | Body / query | Success |
|--------|------|-----|--------------|---------|
| GET | `/incidents/:incidentId/action-items` | Logged in | `?status=&type=&page=&pageSize=` | `200 { items: ActionItemView[], total, page, pageSize }` |
| POST | `/incidents/:incidentId/action-items` | IC, Comms Lead, Responder of the incident | `{ title, type, ownerId, description?, dueDate? }` | `201 ActionItemView` |
| GET | `/action-items/:id` | Logged in | — | `200 ActionItemView` |
| PATCH | `/action-items/:id` | Owner or IC | `{ title?, description?, ownerId?, dueDate? \| null }` | `200 ActionItemView` |
| POST | `/action-items/:id/status` | Owner or IC | `{ status }` | `200 ActionItemView` |
| GET | `/me/action-items` | Logged in | `?status=&type=&dueBefore=&sort=&order=&page=&pageSize=` | `200 { items: ActionItemView[], total, page, pageSize }` |

`status` query takes a comma-separated list of `ActionStatus` values (or `ALL` on `/me/action-items`). `dueDate` and `dueBefore` are `YYYY-MM-DD`.

### 8.1 Error codes added by this module

| HTTP | Code | When |
|------|------|------|
| 400 | `INVALID_OWNER` | Owner unknown or inactive (AC-R3) |

### 8.2 Error codes reused

| HTTP | Code | Owner | When |
|------|------|-------|------|
| 409 | `INVALID_TRANSITION` | `incidents` (contract C3) | Status change not in §4.2. `details { from, to, allowed }` |
| 409 | `INCIDENT_CLOSED` | `incidents` (contract C3) | AC-R9 |
| 403 | `FORBIDDEN` | CONTEXT §6.4 | AC-R2, AC-R7, AC-R8 |

`401`, `404`, `400 VALIDATION_ERROR` as in `CONTEXT.md`.

## 9. Interfaces

### 9.1 Provided to other modules

| Interface | Used by | Purpose |
|-----------|---------|---------|
| `actionService.createFollowUp(tx, { incidentId, postmortemId, title, description?, ownerId, dueDate?, actorId })` → `ActionItemView` | `timeline-postmortem` | PM-3. `tx` is required and comes first. Runs UC-8 inside the caller's transaction. `action.created` is queued on that transaction's after-commit queue |
| `actionService.listByPostmortem(postmortemId, { viewerId? })` → `ActionItemView[]` | `timeline-postmortem` | "Follow-up actions" section (PM-2) and Markdown export (PM-7). `permissions` are computed for `viewerId`; without it they are all `false` |
| `actionService.listByIncident(incidentId, filters)` → `Paginated<ActionItemView>` | `incidents` (detail page data, if aggregated) | INC-8 |
| Domain event `action.created` | `realtime` | `{ incidentId, actorId, occurredAt, actionId, ownerId, type, status }`. No free text (contract C5) |
| Domain event `action.updated` | `realtime` | `{ incidentId, actorId, occurredAt, actionId, ownerId, type, status, fields }`. `fields` = changed field names from `'title' \| 'description' \| 'ownerId' \| 'dueDate' \| 'status'`. `ownerId` is the owner after the change. No free text (contract C5) |
| Shared: Zod schemas `CreateActionItem`, `UpdateActionItem`, `ChangeActionStatus`, `ActionItemQuery`, `MyActionItemQuery`; type `ActionItemView`; functions `canTransition`, `isOverdue` | `apps/web`, `apps/api` | Live in `packages/shared` (CONTEXT §2) |

### 9.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `requireAuth` middleware, `req.user` | `auth` | AC-R1 |
| `userService.getActiveUserOrThrow(id)` | `auth` | AC-R3. This module maps both "unknown" and "inactive" to `400 INVALID_OWNER` |
| `GET /users?q=` (`userService.searchActive`) | `auth` | Owner picker in the UI |
| `incidentService.getIncidentOrThrow(incidentId, { tx? })` → `{ id, number, title, severity, status, createdAt, resolvedAt, closedAt }` | `incidents` | `404 NOT_FOUND` when missing. Used for reads and for the 404 step of AC-R20 |
| `incidentService.assertWritable(tx, incidentId)` | `incidents` | Locks the incident row, throws `409 INCIDENT_CLOSED` if `CLOSED`. Used by create, detail edit and `createFollowUp` (AC-R9, AC-R19) |
| `incidentService.lockForUpdate(tx, incidentId)` | `incidents` | Locks the incident row, no status check. Used by status changes, so `FOLLOW_UP` status can change on a Closed incident (AC-R9, AC-R19) |
| `participantService.getRole(incidentId, userId, { tx? })` → `IncidentRole \| null` | `people` | AC-R7, AC-R8 (is caller `COMMANDER`?) and `permissions`. Works for Closed incidents. Built early, during the incidents build (contract C3) |
| `participantService.requireIncidentRole(incidentId, userId, roles[], { tx? })` | `people` | AC-R2. Throws `403 FORBIDDEN` with `details { requiredRoles, actualRole }`. No incident status check; no Admin bypass |
| `timelineService.record(tx, { incidentId, type, actorId, details, occurredAt? })` → `TimelineEntryView` | `timeline-postmortem` (built early, during incidents) | AC-R10. Entry types `ACTION_CREATED`, `ACTION_UPDATED` (contract C4). No status check, so OQ-6 works. Queues `timeline.entry-created` itself |
| Domain event bus with after-commit queue | `auth` Phase 0 (Foundation) | AC-R12 |
| Read-only joins of `User` (name, isActive) and `Incident` (number, title, status) in the actions repository | `auth`, `incidents` | For `ActionItemView` and My actions sorting. No writes to other modules' tables. Exact approach in `plan.md` |

## 10. UI

| Page / part | Route | Who | Content |
|-------------|-------|-----|---------|
| Actions panel on incident detail | `/incidents/:id` (section) | Logged in | Two groups: Mitigation, Follow-up. Each row: title, status badge, owner (with "inactive" badge), due date (local), "Overdue" badge, "from postmortem" marker when `postmortemId` is set. "Add action" button only for IC, Comms Lead, Responder while not Closed. Status menu only when `permissions.canChangeStatus`. Edit button only when `permissions.canEdit`. Closed incidents show a "read-only" note; follow-up status menus stay. Query key `['incidents','detail',id,'actions']`. Live updates come from `realtime` invalidating that key (RT-1); socket names and rooms are defined in the realtime spec |
| Create / edit action dialog | (dialog) | As above | Title, type (create only), owner picker (active users), description, due date (date picker, warns on past date). Shows `INVALID_OWNER`, `INCIDENT_CLOSED`, `FORBIDDEN` messages |
| My actions | `/my-actions` | Logged in | Table: title, incident (`INC-0042` + title, link), incident status, type, status, due date, "Overdue" badge. Filters: status (default Open + In progress), type, "Overdue only". Sort: due date (default), created, updated. Inline status change. Rows of Closed incidents are read-only except follow-up status. Query key `['actions','mine',filters]`. Nav link "My actions" in the app shell |

All server calls go through TanStack Query hooks with the contract C6 keys. After a successful create, edit or status change, the hook invalidates `['incidents','detail',id,'actions']` and `['actions','mine']` (prefix).

## 11. Changes Needed in Approved Files

Approved and applied 2026-12-03 (product owner: recommended answers). OQ-2 and OQ-3 defaults were accepted, so items 2 and 3 apply. Item 7 was added while writing `plan.md` (plan decision A2).

1. **`REQUIREMENTS.md` §6.5 ACT-1**: change "Participants create action items ... owner (any user)" to "Participants **except Observers** create action items ... owner (any **active** user)". Matches REQUIREMENTS §4.2 (Observer is read-only) and AU-R16.
2. **`REQUIREMENTS.md` §6.5 ACT-2**: add "Allowed transitions are listed in `modules/actions/spec.md` §4.2 (includes step back and reopen)". Only if OQ-3 default is accepted.
3. **`REQUIREMENTS.md` §6.5 ACT-4**: change to "Owner or IC updates action status **and details (title, description, owner, due date)**; changes recorded on the timeline". Only if OQ-2 default is accepted.
4. **`CONTEXT.md` §6.3 IDs and time**: add "Calendar dates without time (e.g. action `dueDate`) are stored as Postgres `date` and sent as `YYYY-MM-DD`, with no timezone. They are compared with the viewer's local date." Needed because §6.3 now says all times are `timestamptz` (OQ-4).
5. **`CONTEXT.md` §5 Core Entities**: `ActionItem` purpose → "Title, owner, type, status, due date, incident link, optional postmortem link". Makes the PM-3 link visible at the ownership level.
6. Check order, view rule, service names (`incidentService`, `participantService`, `timelineService.record`, `actionService`), `TimelineEntryType` values `ACTION_CREATED`/`ACTION_UPDATED`, domain events `action.created`/`action.updated`, and query keys: Covered by the central CONTEXT.md update (contract C1–C6).
7. **`modules/timeline-postmortem/spec.md` §4.1 `ACTION_UPDATED`**: add `description?: { changed: true }` to `changes`, so a description-only edit still writes one valid entry (AC-R10) without copying the text.

## 12. Out of Scope (this module)

- Deleting actions (AC-R13).
- Comments, attachments, sub-tasks or priority on actions.
- Reminders or notifications for due or overdue actions (no email/Slack in v1, REQUIREMENTS §9).
- Live updates of the My actions page (RT-1 covers the incident page only). My actions refetches on focus and on navigation.
- A close gate on open actions (AC-R17, unless OQ-8 changes it).
- Bulk edit or bulk reassignment.

## 13. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| ACT-1 | AC-R2, AC-R3, AC-R5, AC-R15 | UC-1 |
| ACT-2 | AC-R6, AC-R11, AC-R14 | UC-2 |
| ACT-3 | AC-R4 | UC-1, UC-8 |
| ACT-4 | AC-R7, AC-R8, AC-R10, AC-R12, AC-R19 | UC-2, UC-3 |
| ACT-5 | AC-R1 | UC-6 |
| ACT-6 | §4.3 | UC-7 |
| PM-3 | AC-R4 | UC-8 |
| TL-1 / NFR-2 | AC-R10, AC-R11 | UC-1, UC-2, UC-3, UC-8 |
| §8 rule 7 | AC-R9, AC-R17 | UC-1, UC-2, UC-3 |
| AU-R16 | AC-R3, AC-R16 | UC-9 |
| NFR-1 | AC-R1, AC-R2, AC-R7, AC-R8, AC-R20 | all |
| NFR-6 | §4.3, AC-R15 | UC-7 |

## 14. Open Questions (answered)

Answered 2026-12-03 by the product owner: **every question takes its proposed default**. Text that depends on one is marked `(see OQ-n)`.

| # | Question | Options | Proposed default |
|---|----------|---------|------------------|
| OQ-1 | Must the action owner be a participant of the incident? | (a) Any active user, not added as participant; (b) Must be a non-Observer participant; (c) Any active user, auto-added as `RESPONDER` | (a). Matches ACT-1 "any user" and lets a service owner from another team take a follow-up without joining |
| OQ-2 | Who may edit title, description, due date and reassign the owner? | (a) Owner or IC; (b) IC only; (c) Owner, IC or the creator | (a). Same people as status changes (ACT-4), easy to explain |
| OQ-3 | Exact status transitions: allow `OPEN → DONE` shortcut, `IN_PROGRESS → OPEN` step back, and reopen `DONE/CANCELLED → OPEN`? | (a) All three allowed; (b) Strict `OPEN → IN_PROGRESS → DONE`, cancel from any open state, no reopen; (c) Allow reopen by IC only | (a). Matches how people really work; every change is still on the timeline |
| OQ-4 | Due date: calendar date or date-time, and when is it overdue? | (a) Date only (`YYYY-MM-DD`); overdue when the viewer's local date is after it; (b) Date-time (`timestamptz`); overdue when now > due time; (c) Date only, overdue after end of that day in UTC | (a). Users think in days; viewer-local fits NFR-6. Side effect: two viewers in different timezones may see the flag flip at different times |
| OQ-5 | On a Closed incident, what may change on a `FOLLOW_UP` action? | (a) Status only (literal rule 7); (b) Status, owner and due date; (c) Status, owner, due date, title, description | (a). Literal rule 7. Side effect: a follow-up whose owner leaves the company can only be cancelled, not reassigned, after Close |
| OQ-6 | Do follow-up status changes on a Closed incident still write timeline entries? | (a) Yes, append system entries (timeline stays the audit log, NFR-2); (b) No, record only on the action (`updatedAt`) | (a). Requires `timelineService.record` to accept these entry types on Closed incidents |
| OQ-7 | What happens to open actions when their owner is deactivated? | (a) Nothing changes; shown as "inactive owner"; IC reassigns or changes status; (b) Auto-reassign to the incident's IC; (c) Block deactivation while the user owns open actions | (a). No coupling into `auth` deactivation; history stays exact |
| OQ-8 | Can an incident close while it has `OPEN`/`IN_PROGRESS` `MITIGATION` actions? | (a) Yes, they stay as they are, read-only; (b) Close is blocked until they are Done/Cancelled; (c) They are auto-cancelled on Close (with timeline entries) | (a). No new close gate beyond PM-5. Side effect: they stay in the owner's My actions list (default filter) with a read-only marker |

## 15. Next Step

Spec approved. Next: `modules/actions/plan.md`.
