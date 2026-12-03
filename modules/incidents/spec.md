# modules/incidents/spec.md — Understand What's Broken

Status: **APPROVED** (2026-12-03, product owner: every Open Question answered with its proposed default; §13 changes applied)
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.2, §7, §8 (approved), [`modules/auth/spec.md`](../auth/spec.md) (approved)

---

## 1. Purpose

Lets any user declare an incident, and lets the incident team run it: change severity and status, keep the affected services and symptoms current, and close it. Gives Admins a service catalog. Shows the incident list, the incident detail page and dashboard counts.

Because this module is built 2nd (`CONTEXT.md` §9), its build also ships two early parts owned by later modules, each in that module's own folder:

- **Timeline** (`modules/timeline-postmortem/`): the full `TimelineEntry` table, the full `TimelineEntryType` enum with `details` schemas, `timelineService.record(...)`, `formatTimelineEntry`, read-only `GET /incidents/:id/timeline` and the `postmortemGate` stub (timeline-postmortem spec §9.3).
- **People** (`modules/people/`): the minimal `Participant` model, the `participantService` read functions and `addInitialCommander` (see OQ-1).

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| INC-1 | Any Member declares an incident: title, severity, summary/symptoms, affected services (1..n) | Must |
| INC-2 | New incident starts as `INVESTIGATING`; declarer becomes IC | Must |
| INC-3 | Readable ID (`INC-0042`); created / resolved / closed timestamps | Must |
| INC-4 | IC changes severity at any time; recorded on timeline | Must |
| INC-5 | Status lifecycle: forward one step; one step back from `MONITORING` / `RESOLVED`; `CLOSED` final | Must |
| INC-6 | IC or Responders edit affected services and symptoms while not Closed | Must |
| INC-7 | Incident list: filter by status, severity, service; sort by created date; active first | Must |
| INC-8 | Incident detail page: header, services, people, timeline, actions, updates | Must |
| INC-9 | Admin manages the service catalog | Must |
| INC-10 | Dashboard: open incidents by severity | Should |
| TL-1 (part) | Auto-record declare, severity change, status change, service change | Must |
| NFR-2 | Every state change records who and when | — |
| NFR-4 | Declare in under 30 seconds | — |
| NFR-5 | Lifecycle rule is a pure, unit-tested function | — |

Business rules covered from `REQUIREMENTS.md` §8: 2 (IC-only severity/status), 3 (lifecycle), 4 (close gate, through a port), 7 (Closed is read-only).

## 3. Clarification Log (module level)

No product owner input yet. These decisions follow from the approved files. Points that need a product owner answer are in §4.

| # | Question | Decision | Source |
|---|----------|----------|--------|
| I1 | What is "summary/symptoms"? | One free-text field `summary`. Plain text, line breaks kept, no Markdown in v1 | INC-1, INC-6 |
| I2 | How many services per incident? | 1 to 20, no duplicates | INC-1 |
| I3 | Severity change on a Resolved incident? | Allowed ("at any time"), until Closed | INC-4, rule 7 |
| I4 | Status change to the same status? | Not a transition → `409 INVALID_TRANSITION` | INC-5 |
| I5 | Severity or services set to the current value? | No-op: `200`, no timeline entry, no event | NFR-2 |
| I6 | Default list sort? | `createdAt` newest first, after the active-first grouping | INC-7 |
| I7 | Owning team? | Free text on the service (no Team entity in v1) | INC-9 |
| I8 | Readable number format? | `INC-` + number padded to 4 digits. Past 9999 it grows (`INC-10000`). Numbers are never reused | INC-3, `CONTEXT.md` §6.3 |
| I9 | Optional note on severity / status change? | Yes, optional `note` (≤ 1000 chars), stored in the timeline entry `details`. Helps the postmortem. Needs `note?` in the timeline-postmortem `details` schemas (§13 item 4) | TL-1, PM-2 |
| I10 | Where does the early timeline and people code live? | `apps/api/src/modules/timeline-postmortem/` and `apps/api/src/modules/people/` from the start, so ownership does not move later | `CONTEXT.md` §5, §9; contract C3 |

## 4. Open Questions (answered 2026-12-03)

The product owner accepted the proposed default for every question: **OQ-1 to OQ-8 = (a)**. The rest of this spec already reads as if those answers hold.

| # | Question | Options | Decision |
|---|----------|---------|------------------|
| OQ-1 | `Participant` is owned by `people`, built after `incidents`. How does declare make the declarer IC (INC-2)? | (a) Build split: during the incidents build, the minimal `Participant` model, the `participantService` read functions and `participantService.addInitialCommander(tx, incidentId, userId)` are created inside `modules/people/`; declare calls `addInitialCommander`; the real auth `CommanderCheck` is plugged in then; `people` later adds join/leave/roles/handoff, endpoints and UI. (b) Store `commanderId` on `Incident` and move it to `Participant` later. (c) Build `people` before `incidents` | **(a)**. Same pattern as the timeline (`CONTEXT.md` §9). One source of truth for roles from day one, no data migration later, and AU-R15 works from the incidents build |
| OQ-2 | What counts as an **active** incident? Drives list ordering (INC-7), dashboard (INC-10) and the stakeholder view (COM-3) | (a) `INVESTIGATING`, `IDENTIFIED`, `MONITORING`. (b) Every status except `CLOSED` | **(a)**. Resolved incidents are no longer hurting customers. The dashboard shows `RESOLVED` (awaiting close) as a separate count |
| OQ-3 | Can `title` be edited, by whom, and is the edit recorded? INC-6 names only services and symptoms | (a) IC or Responders edit `title` and `summary`; each edit is recorded on the timeline. (b) Title fixed after declare; summary edits not recorded. (c) Only IC edits the title | **(a)**. Matches INC-6 roles and NFR-2 ("every state change records who and when") |
| OQ-4 | On regression `RESOLVED` → `MONITORING`, what happens to `resolvedAt`, and what is "duration" on the header (INC-8)? | (a) Clear `resolvedAt`; set it again on the next resolve. Duration = `createdAt` → `resolvedAt` (or now while unresolved). (b) Keep the first `resolvedAt`. (c) Duration = `createdAt` → `closedAt` | **(a)**. Duration measures customer impact. Every resolve is still on the timeline |
| OQ-5 | Can an Admin delete a catalog service that incidents reference? | (a) Never hard-delete; Admin **archives** (hidden from pickers, kept on old incidents, can be restored). (b) Delete when unreferenced, else archive. (c) Hard delete with cascade | **(a)**. Keeps incident history intact and is the same model as user deactivation (AU-R16) |
| OQ-6 | Who can view incidents? | (a) Every logged-in user sees every incident (list, detail, timeline). (b) Detail only for participants; others use the stakeholder view | **(a)**. Single-organization internal tool (`REQUIREMENTS.md` §10). Observers exist to follow, not to gain access |
| OQ-7 | Can an Admin change severity/status without being IC (e.g. IC unreachable)? | (a) No. Admin must take IC through `people` (PPL-3). (b) Yes, Admin override, recorded on the timeline | **(a)**. Rule 2 says "only IC". Keeps one owner |
| OQ-8 | Until `timeline-postmortem` exists, can a SEV1/SEV2 incident be Closed? | (a) No: the early `postmortemGate` stub refuses SEV1/SEV2 close with `POSTMORTEM_REQUIRED`. (b) Yes: the default allows all, the real gate comes later | **(a)**. Rule 4 holds at every build stage. SEV3/SEV4 close works now for demos and tests |

## 5. Domain Model

### 5.1 `Service` (catalog)

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `name` | string | Required, 1–100 chars after trimming. Unique, case-insensitive |
| `description` | string? | ≤ 1000 chars |
| `owningTeam` | string | Required, 1–100 chars after trimming (I7) |
| `isActive` | boolean | Default `true`. `false` = archived (see OQ-5) |
| `archivedAt` | timestamptz? | Set on archive, cleared on restore |
| `createdAt`, `updatedAt` | timestamptz | UTC |

### 5.2 `Incident`

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `seq` | integer | From DB sequence `incident_number_seq`. Unique, never reused. API shows it as `number: "INC-0042"` (I8) |
| `title` | string | Required, 1–200 chars after trimming |
| `summary` | string | Required, 1–5000 chars after trimming (I1) |
| `severity` | `Severity` | `SEV1`–`SEV4` |
| `status` | `IncidentStatus` | Starts `INVESTIGATING` |
| `declaredById` | UUID → `User` | Who declared. Never changes (the IC can) |
| `createdAt` | timestamptz | Declare time |
| `updatedAt` | timestamptz | Last change |
| `resolvedAt` | timestamptz? | Set when status becomes `RESOLVED`. Cleared on regression to `MONITORING` (see OQ-4) |
| `closedAt` | timestamptz? | Set when status becomes `CLOSED` |

### 5.3 `IncidentService`

| Field | Type | Rules |
|-------|------|-------|
| `incidentId` | UUID → `Incident` | Composite PK with `serviceId` |
| `serviceId` | UUID → `Service` | |
| `addedAt` | timestamptz | |

### 5.4 `TimelineEntry` (owned by `timeline-postmortem`, built during this module)

The table, the full `TimelineEntryType` enum and the `details` schemas are defined in the timeline-postmortem spec §4.1–§4.2 and ship with this build (its §9.3). This module records only through `timelineService.record` (§11.3) and never touches the table directly. Append-only (TL-3).

Entry types this module records (contract C4). `details` shapes follow timeline-postmortem §4.1; `note?` is this module's addition (I9, §13 item 4):

| Type | When | `details` |
|------|------|-----------|
| `INCIDENT_DECLARED` | UC-1 | `{ title, severity, status, summary, services: ServiceRef[], commander: UserRef }`. Names the IC (people writes no separate join entry for the declarer) |
| `SEVERITY_CHANGED` | UC-2 | `{ from: Severity, to: Severity, note? }` |
| `STATUS_CHANGED` | UC-3 | `{ from: IncidentStatus, to: IncidentStatus, isRegression: boolean, note? }` |
| `SERVICES_CHANGED` | UC-4 | `{ added: ServiceRef[], removed: ServiceRef[] }` |
| `INCIDENT_DETAILS_CHANGED` | UC-5 (see OQ-3) | `{ changes: { title?: { from, to }, summary?: { from, to } } }` |

`ServiceRef` here is a `{ id, name }` snapshot, so later renames do not change history.

### 5.5 `Participant` (owned by `people`, built during this module, see OQ-1)

Minimal model created early inside `modules/people/`: `id`, `incidentId`, `userId`, `role` (`IncidentRole`), `createdAt`; unique (`incidentId`, `userId`); partial unique index allowing one `COMMANDER` per incident. `people` defines the full rules later. This module reads and writes it **only** through `participantService` (§11.2).

### 5.6 Public views

| View | Fields |
|------|--------|
| `ServiceRef` | `id`, `name`, `isActive` |
| `ServiceDetail` | `ServiceRef` + `description`, `owningTeam`, `archivedAt`, `createdAt`, `updatedAt` |
| `IncidentSummary` | `id`, `number`, `title`, `severity`, `status`, `isActive`, `services: ServiceRef[]`, `commander: UserSummary`, `createdAt`, `resolvedAt`, `closedAt` |
| `IncidentDetail` | `IncidentSummary` + `summary`, `declaredBy: UserSummary`, `updatedAt`, `viewer: { role: IncidentRole \| null, canChangeSeverity, canChangeStatus, canEdit, allowedNextStatuses: IncidentStatus[] }` |
| `IncidentStats` | `active: { SEV1, SEV2, SEV3, SEV4, total }`, `resolvedAwaitingClose: number` |
| `TimelineEntryView` | As in timeline-postmortem spec §7.2 |

`isActive` follows OQ-2 (contract C2 "active"). `commander` comes from `participantService.getCommanders` (batch, list pages) or `getCommander` (detail). `viewer` lets the web app hide controls; the server still checks (`CONTEXT.md` §6.5). `UserSummary` comes from `auth` (deactivated users still show by name on history).

## 6. Business Rules

| # | Rule | Source |
|---|------|--------|
| IN-R1 | Any logged-in, active user (Member or Admin) can declare an incident | INC-1 |
| IN-R2 | A new incident has status `INVESTIGATING`, the next readable number, and the declarer as its only `COMMANDER` (see OQ-1) | INC-2, INC-3 |
| IN-R3 | Declare needs 1–20 distinct services, all **active** in the catalog | INC-1, I2, OQ-5 |
| IN-R4 | Only the IC changes severity and status (no Admin override, see OQ-7) | Rule 2 |
| IN-R5 | Severity can change in any status except `CLOSED` | INC-4, I3 |
| IN-R6 | Status transitions (pure function `checkStatusTransition(from, to)`): forward exactly one step; back one step only `MONITORING` → `IDENTIFIED` and `RESOLVED` → `MONITORING`; nothing leaves `CLOSED`. Anything else → `INVALID_TRANSITION` | INC-5, rule 3 |
| IN-R7 | `RESOLVED` → `CLOSED` also needs `postmortemGate.canClose` to return `ok: true`, called inside the Close transaction with the current severity. SEV1/SEV2 need a Published postmortem (see OQ-8). An `ok: true` with `warning: 'POSTMORTEM_UNPUBLISHED'` still closes | PM-5, rule 4 |
| IN-R8 | Entering `RESOLVED` sets `resolvedAt = now`. Leaving it back to `MONITORING` clears `resolvedAt` (see OQ-4). Entering `CLOSED` sets `closedAt = now` | INC-3 |
| IN-R9 | IC or Responders edit affected services, `title` and `summary` (see OQ-3). Comms Lead and Observers cannot | INC-6 |
| IN-R10 | Services edit keeps 1–20 distinct services. Newly added services must be active. An archived service already on the incident may stay | INC-6, OQ-5 |
| IN-R11 | A `CLOSED` incident is read-only: every change in this module returns `409 INCIDENT_CLOSED`. Other modules use `incidentService.assertWritable` (§11.1) for the same rule | Rule 7 |
| IN-R12 | Each change and its timeline entry are written in one DB transaction. Domain events are emitted only after commit, once per change (`record()` queues `timeline.entry-created` itself) | NFR-2, `CONTEXT.md` §3.2 |
| IN-R13 | Setting severity, services, title or summary to the current value is a no-op: no write, no timeline entry, no event | I5 |
| IN-R14 | Every write flow in this module (severity, status, services, title/summary) first takes the incident row lock with `incidentService.lockForUpdate(tx, id)`, the same lock other modules take through `assertWritable`. Writes on one incident are serialized, so two concurrent changes cannot both pass the rule check | INC-5, contract C3 |
| IN-R15 | Every logged-in user can read every incident, its timeline and the catalog (see OQ-6) | OQ-6 |
| IN-R16 | Only Admins create, edit, archive and restore catalog services. Services are never hard-deleted (see OQ-5) | INC-9 |
| IN-R17 | Service names are unique ignoring case, across active and archived services | INC-9 |
| IN-R18 | Check order on every endpoint: `401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` → `404 NOT_FOUND` → `403 FORBIDDEN` → `409` rule (`INCIDENT_CLOSED`, then `INVALID_TRANSITION` / `POSTMORTEM_REQUIRED`). `400 INVALID_SERVICE` needs the DB, so it comes after `403` | `CONTEXT.md` §6.4, contract C1 |

## 7. Use Cases and Acceptance Criteria

### UC-1 Declare an incident (INC-1, INC-2, INC-3)
- **Given** a logged-in user and valid input `{ title, severity, summary, serviceIds }`, **when** they declare, **then** the incident is created with status `INVESTIGATING`, `number` like `INC-0042`, `createdAt` set, the services linked, the user stored as `COMMANDER` through `participantService.addInitialCommander(tx, incidentId, userId)`, and one `INCIDENT_DECLARED` timeline entry. Response `201 IncidentDetail`.
- After commit, `incident.declared` is emitted (plus `timeline.entry-created`, queued by `record()`).
- Missing or invalid field, 0 or more than 20 services, or duplicate service IDs → `400 VALIDATION_ERROR`.
- Unknown or archived service ID → `400 INVALID_SERVICE` (details: `serviceIds`).
- Two declares at the same time get different numbers. Numbers increase and are never reused, even if a transaction rolls back (gaps allowed).
- If any write fails, nothing is saved: no incident, no IC row, no timeline entry, no event.

### UC-2 Change severity (INC-4)
- **Given** the IC of a non-Closed incident, **when** they set a different severity (optional `note`), **then** `severity` is updated, a `SEVERITY_CHANGED { from, to, note? }` entry is recorded, and `incident.severity-changed` is emitted. Response `200 IncidentDetail`.
- Same severity as now → `200`, nothing recorded (IN-R13).
- Caller is not the IC (including Admins, Responders) → `403 FORBIDDEN`.
- Incident is `CLOSED` → `409 INCIDENT_CLOSED`.
- Unknown incident → `404 NOT_FOUND`.

### UC-3 Change status (INC-5)
- **Given** the IC and a target status allowed by IN-R6, **when** they change status (optional `note`), **then** `status` is updated, timestamps follow IN-R8, a `STATUS_CHANGED { from, to, isRegression, note? }` entry is recorded, and `incident.status-changed` is emitted. Response `200 IncidentDetail`.
- Allowed: `INVESTIGATING`→`IDENTIFIED`, `IDENTIFIED`→`MONITORING`, `MONITORING`→`RESOLVED`, `RESOLVED`→`CLOSED`, `MONITORING`→`IDENTIFIED`, `RESOLVED`→`MONITORING`.
- Skip (e.g. `INVESTIGATING`→`RESOLVED`), back two steps, back from `IDENTIFIED`, same status → `409 INVALID_TRANSITION` (details: `from`, `to`, `allowed`).
- Any change on a `CLOSED` incident → `409 INCIDENT_CLOSED`.
- `RESOLVED`→`CLOSED` when `postmortemGate.canClose` returns `ok: false` → `409 POSTMORTEM_REQUIRED` with the gate's `details { severity, postmortemStatus }`, nothing changes. Until `timeline-postmortem` exists, the stub refuses SEV1/SEV2 and allows SEV3/SEV4 (see OQ-8).
- `ok: true` with `warning: 'POSTMORTEM_UNPUBLISHED'` (SEV3/SEV4 with an unpublished postmortem) → the Close succeeds. The Close dialog warns about this before the IC confirms (§9.1).
- Regression `RESOLVED`→`MONITORING` clears `resolvedAt`; resolving again sets a new `resolvedAt` (see OQ-4).
- Caller is not the IC → `403 FORBIDDEN`.
- Two concurrent requests from the same state: one succeeds, the other gets `409 INVALID_TRANSITION` (IN-R14).

### UC-4 Edit affected services (INC-6)
- **Given** the IC or a Responder of a non-Closed incident, **when** they submit the full new list `{ serviceIds }`, **then** links are replaced, a `SERVICES_CHANGED { added, removed }` entry is recorded, and `incident.details-updated` (`fields: ['services']`) is emitted. Response `200 IncidentDetail`.
- Same set as now → `200`, nothing recorded.
- Empty list, more than 20, or duplicates → `400 VALIDATION_ERROR`.
- Adding an unknown or archived service → `400 INVALID_SERVICE`. Keeping an archived service already linked is allowed (IN-R10).
- Comms Lead, Observer, non-participant → `403 FORBIDDEN`. `CLOSED` → `409 INCIDENT_CLOSED`.

### UC-5 Edit title and summary (INC-6, see OQ-3)
- **Given** the IC or a Responder of a non-Closed incident, **when** they send `{ title?, summary? }` (at least one), **then** changed fields are saved, an `INCIDENT_DETAILS_CHANGED` entry holds `from` / `to` of each changed field, and `incident.details-updated` (`fields` = the changed ones of `'title'`, `'summary'`) is emitted. Response `200 IncidentDetail`.
- Values equal to the current ones → `200`, nothing recorded.
- Empty body or invalid lengths → `400 VALIDATION_ERROR`. Roles and Closed as in UC-4.

### UC-6 Incident list (INC-7)
- `GET /incidents` returns `IncidentSummary` items, paginated (`CONTEXT.md` §6.4).
- Filters, combinable: `status` (one or more), `severity` (one or more), `serviceId` (one or more; matches incidents linked to any of them, archived services included).
- Order: active incidents first (see OQ-2), then the rest; inside each group by `createdAt`, `sort=createdAt:desc` (default) or `createdAt:asc`.
- Invalid filter value → `400 VALIDATION_ERROR`.
- Any logged-in user can list (IN-R15).

### UC-7 Incident detail (INC-8)
- `GET /incidents/:ref` returns `IncidentDetail`. `ref` is the UUID or the readable number (`INC-0042`, case-insensitive; leading zeros optional).
- Unknown `ref` → `404 NOT_FOUND`.
- `viewer` reflects the caller's incident role. For a `CLOSED` incident all `can*` flags are `false` and `allowedNextStatuses` is empty.
- `GET /incidents/:id/timeline` (read-only, early part of `timeline-postmortem`, its §9.3) returns `TimelineEntryView` items in timeline-postmortem TP-R9 order (`occurredAt`, `recordedAt`, `seq`), oldest first by default, `?order=desc` to reverse, paginated. `timeline-postmortem` later adds `?types=` and notes.

### UC-8 Dashboard counts (INC-10, Should)
- `GET /incidents/stats` returns `IncidentStats`: active incidents counted by severity, plus the number of `RESOLVED` incidents awaiting close (see OQ-2).
- Any logged-in user.

### UC-9 Manage the service catalog (INC-9)
- Admin creates a service `{ name, description?, owningTeam }` → `201 ServiceDetail`. Duplicate name (any case, archived included) → `409 SERVICE_NAME_TAKEN`.
- Admin edits `{ name?, description?, owningTeam? }` → `200 ServiceDetail`. Same duplicate rule. Renames show on all incidents; timeline history keeps the old name (§5.4).
- Admin archives → `isActive = false`, `archivedAt` set. Restore → `isActive = true`, `archivedAt` cleared. Both idempotent and return `200 ServiceDetail` (see OQ-5).
- Archived services: hidden from declare and edit pickers, still shown on incidents that use them (with an "archived" tag), still usable as a list filter.
- There is no delete endpoint.
- Non-Admin on any write → `403 FORBIDDEN`.
- `GET /services` (any logged-in user): `?q=&status=ACTIVE|ARCHIVED|ALL&page=&pageSize=`, default `ACTIVE`, ordered by name.

### UC-10 Seed data
- `npm run db:seed` adds a sample catalog (about 6 services) and sample incidents in several statuses and severities, each with an IC and matching timeline entries. Re-running creates no duplicates (`CONTEXT.md` §8).

## 8. API Contract

Base path `/api/v1`. All endpoints need `requireAuth`. Errors follow `CONTEXT.md` §6.4.

| Method | Path | Who | Body / query | Success |
|--------|------|-----|--------------|---------|
| POST | `/incidents` | Logged in | `{ title, severity, summary, serviceIds }` | `201 IncidentDetail` |
| GET | `/incidents` | Logged in | `?status=&severity=&serviceId=&sort=&page=&pageSize=` (multi-value as repeated params) | `200 { items: IncidentSummary[], total, page, pageSize }` |
| GET | `/incidents/stats` | Logged in | — | `200 IncidentStats` |
| GET | `/incidents/:ref` | Logged in | — | `200 IncidentDetail` |
| PATCH | `/incidents/:id` | IC, Responder | `{ title?, summary? }` | `200 IncidentDetail` |
| POST | `/incidents/:id/severity` | IC | `{ severity, note? }` | `200 IncidentDetail` |
| POST | `/incidents/:id/status` | IC | `{ status, note? }` | `200 IncidentDetail` |
| PUT | `/incidents/:id/services` | IC, Responder | `{ serviceIds }` | `200 IncidentDetail` |
| GET | `/incidents/:id/timeline` | Logged in | `?order=asc\|desc&page=&pageSize=` | `200 { items: TimelineEntryView[], total, page, pageSize }` |
| GET | `/services` | Logged in | `?q=&status=&page=&pageSize=` | `200 { items: ServiceDetail[], total, page, pageSize }` |
| POST | `/services` | Admin | `{ name, description?, owningTeam }` | `201 ServiceDetail` |
| PATCH | `/services/:id` | Admin | `{ name?, description?, owningTeam? }` | `200 ServiceDetail` |
| POST | `/services/:id/archive` | Admin | — | `200 ServiceDetail` |
| POST | `/services/:id/restore` | Admin | — | `200 ServiceDetail` |

Mutations take the UUID only. The timeline endpoint is code in `modules/timeline-postmortem/` (I10), listed here because this module ships it first.

### 8.1 Error codes added by this module

| HTTP | Code | When |
|------|------|------|
| 400 | `INVALID_SERVICE` | Unknown or archived service on declare / add (IN-R3, IN-R10). `details.serviceIds` |
| 409 | `INCIDENT_CLOSED` | Any change to a `CLOSED` incident (IN-R11). Already the example in `CONTEXT.md` §6.4 |
| 409 | `INVALID_TRANSITION` | Status rule broken (IN-R6). Listed in `CONTEXT.md` §6.4. `details: { from, to, allowed }` |
| 409 | `POSTMORTEM_REQUIRED` | Close gate refused (IN-R7). Listed in `CONTEXT.md` §6.4 |
| 409 | `SERVICE_NAME_TAKEN` | Duplicate catalog name (IN-R17) |

`401`, `403 FORBIDDEN`, `404 NOT_FOUND`, `400 VALIDATION_ERROR` as in `CONTEXT.md`.

### 8.2 Domain events (emitted after commit)

Names `<entity>.<kebab-past-tense-verb>` (contract C5). One event per change, emitted on the event bus after commit. Every payload carries `incidentId`, `actorId`, `occurredAt` (ISO UTC) plus:

| Domain event | Emitted by | Extra fields |
|--------------|------------|--------------|
| `incident.declared` | UC-1 | `number, severity, status` |
| `incident.severity-changed` | UC-2 | `number, from, to, status` |
| `incident.status-changed` | UC-3 | `number, from, to, severity` |
| `incident.details-updated` | UC-4, UC-5 | `number, fields: ('title' \| 'summary' \| 'services')[], severity, status` |

No free text (title, summary, note) goes in payloads. Each timeline entry also produces `timeline.entry-created`, queued by `timelineService.record()`; this module does not emit it. Socket mapping is owned by the `realtime` spec.

## 9. UI

| Page | Route | Who | Content |
|------|-------|-----|---------|
| Dashboard | `/` | Logged in | Count tiles for active SEV1–SEV4 and "Resolved, awaiting close" (INC-10). Active incidents list. "Declare incident" button |
| Incident list | `/incidents` | Logged in | Table: number, title, severity badge, status badge, services, IC, created (local time), duration. Filters (status, severity, service) and sort kept in the URL query. Active first. Paginated |
| Declare incident | `/incidents/new` | Logged in | One screen: title, severity (with the §4.3 meanings as hints), summary, services multi-select (active only, searchable). Submit disabled while sending. Goes to the detail page on success. Doable in < 30 s (NFR-4). Message if the catalog is empty |
| Incident detail | `/incidents/:number` | Logged in | See 9.1 |
| Services admin | `/admin/services` | Admin | Table: name, owning team, description, state. Search, state filter. Create, edit, archive / restore. Message for `SERVICE_NAME_TAKEN` |
| App shell | — | Logged in | Adds nav links: Dashboard, Incidents; "Services" for Admins only |

### 9.1 Incident detail page: what this module renders vs. slots

| Section | Owner | Notes |
|---------|-------|-------|
| Header: number, title, severity, status, IC, duration | `incidents` | Duration ticks live while unresolved (see OQ-4). Severity and status controls shown only when `viewer.canChange*`; status menu lists `allowedNextStatuses`. Close asks for confirmation; for SEV3/SEV4 with an unpublished postmortem the dialog warns that the draft will freeze (gate `warning: 'POSTMORTEM_UNPUBLISHED'`). Error messages for `INVALID_TRANSITION`, `POSTMORTEM_REQUIRED` (link to the postmortem slot), `INCIDENT_CLOSED`. "Closed, read-only" banner |
| Summary / symptoms, edit title | `incidents` | Inline edit when `viewer.canEdit` |
| Affected services | `incidents` | Edit dialog when `viewer.canEdit`. Archived services tagged |
| Timeline | `timeline-postmortem` | This module ships a basic read-only list. `timeline-postmortem` replaces it with notes and filters |
| People | `people` (slot) | Shows only the IC (from `IncidentDetail.commander`) until `people` fills the slot |
| Action items | `actions` (slot) | Hidden until the module exists |
| Stakeholder updates | `communications` (slot) | Hidden until the module exists. `communications` also hooks the after-status-change prompt (COM-4) |
| Postmortem | `timeline-postmortem` (slot) | Hidden until the module exists |

Slots are React components registered by each feature folder. An empty slot renders nothing. Layout works at laptop and tablet widths (NFR-4). Until `realtime` exists, mutations invalidate the affected queries; afterwards socket events invalidate the same TanStack Query keys (contract C6): `['incidents','list',filters]`, `['incidents','detail',id]`, `['incidents','detail',id,'timeline']`, `['dashboard']`.

The Close dialog needs to know whether a SEV3/SEV4 postmortem is unpublished before the IC confirms. It reads this from the `postmortem` slot's query (`['incidents','detail',id,'postmortem']`) once `timeline-postmortem` exists. Before that, no postmortem can exist and no warning is shown.

## 10. Domain Functions (pure, `incidents.domain.ts`)

No I/O. Unit-tested to cover every status pair (NFR-5).

| Function | Returns |
|----------|---------|
| `checkStatusTransition(from, to)` | `{ ok: true, isRegression: boolean }` or `{ ok: false, code: 'INCIDENT_CLOSED' \| 'INVALID_TRANSITION', allowed }` (IN-R6) |
| `allowedNextStatuses(from)` | List for the UI and error details |
| `statusTimestamps(from, to, now, current)` | New `{ resolvedAt, closedAt }` (IN-R8) |
| `isActiveStatus(status)` | `true` for `INVESTIGATING`, `IDENTIFIED`, `MONITORING` (see OQ-2). Exported from `packages/shared` for other modules and the web app |
| `diffServices(currentIds, nextIds)` | `{ added, removed }` (IN-R13) |
| `formatIncidentNumber(seq)` / `parseIncidentRef(ref)` | `INC-0042` ↔ `42` (I8) |
| `viewerPermissions(role, status)` | The `viewer` block of `IncidentDetail` |

## 11. Interfaces

### 11.1 Provided to other modules

Service object `incidentService` in `apps/api/src/modules/incidents/` (contract C3).

| Interface | Purpose / used by |
|-----------|-------------------|
| `incidentService.getIncidentOrThrow(incidentId, { tx? })` | `{ id, number, title, severity, status, createdAt, resolvedAt, closedAt }` (`number` = `"INC-0042"`) or `404 NOT_FOUND`. Used by `people`, `actions`, `communications` (COM-1 snapshot), `timeline-postmortem` (PM-1 Resolved check) |
| `incidentService.lockForUpdate(tx, incidentId)` | Same shape. Takes `SELECT … FOR UPDATE` on the incident row; `404` if missing. No status check. This module's own write flows take the same lock (IN-R14) |
| `incidentService.assertWritable(tx, incidentId)` | `lockForUpdate` + `409 INCIDENT_CLOSED` if `CLOSED` (rule 7). Used by `people`, `actions` (except follow-up status), `communications`, `timeline-postmortem` notes. A concurrent Close waits for the lock |
| `incidentService.canView(userId, incidentId)` | `'OK' \| 'NOT_FOUND'`. Every logged-in user can view (see OQ-6, contract C2) |
| `incidentService.listForStatusView({ section: 'ACTIVE' \| 'RECENTLY_RESOLVED', resolvedSince?, page, pageSize })` | Paginated incidents with `services: [{ id, name }]`. `ACTIVE` = active statuses (see OQ-2). `RECENTLY_RESOLVED` = status `RESOLVED` with `resolvedAt >= resolvedSince`, newest first. Used by `communications` (COM-3) |
| `isActiveStatus`, `allowedNextStatuses`, `Severity` / `IncidentStatus` schemas | `packages/shared`; web app, `communications`, `realtime` |
| Domain events `incident.declared`, `incident.severity-changed`, `incident.status-changed`, `incident.details-updated` (§8.2) | `realtime` (RT-1, RT-2) |
| Error codes in §8.1 | `INVALID_TRANSITION` (`details { from, to, allowed }`) is reused by `actions` and `timeline-postmortem` for their own state machines |
| Web: `IncidentDetailPage` slots `people`, `actions`, `updates`, `postmortem`, `timeline`; status-change hook (COM-4); query keys in §9.1 | `people`, `actions`, `communications`, `timeline-postmortem`, `realtime` |

### 11.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `requireAuth`, `requireAdmin`, `req.user` | `auth` | Built |
| `UserSummary` type and lookup by IDs | `auth` | For `declaredBy` and timeline actors (inactive users included) |
| Event bus (`common/event-bus.ts`) with the transaction's after-commit queue | `auth` Phase 0 | Built |
| `participantService.addInitialCommander(tx, incidentId, userId)` | `people` (early part, built during this module, see OQ-1) | Declare, inside the declare transaction (IN-R2) |
| `participantService.getRole(incidentId, userId, { tx? })` → `IncidentRole \| null` | `people` (early) | For `viewer`. Works for Closed incidents |
| `participantService.requireIncidentRole(incidentId, userId, roles[], { tx? })` | `people` (early) | `403 FORBIDDEN` with `details { requiredRoles, actualRole }`. No Admin bypass (see OQ-7). Matches `CONTEXT.md` §6.5 |
| `participantService.getCommander(incidentId)` → `UserSummary` | `people` (early) | `commander` on the detail view |
| `participantService.getCommanders(incidentIds[])` → `Map<incidentId, UserSummary>` | `people` (early) | `commander` on list items, one batch query (no N+1) |
| `participantService.listOpenIncidentsCommandedBy(userId)` | `people` (early) | Plugged into auth's `CommanderCheck` during this build (§13 item 3) |
| `timelineService.record(tx, input)` | `timeline-postmortem` (early, built during this module) | See 11.3 |
| `formatTimelineEntry(entry)` | `timeline-postmortem` (early, `packages/shared`) | Basic timeline list on the detail page |
| `postmortemGate.canClose(tx, { incidentId, severity })` → `{ ok: true, warning?: 'POSTMORTEM_UNPUBLISHED' } \| { ok: false, code: 'POSTMORTEM_REQUIRED', details: { severity, postmortemStatus } }` | `timeline-postmortem` | Called inside the Close transaction with the current severity; `ok: false` → `409 POSTMORTEM_REQUIRED`. Early stub: SEV1/SEV2 refuse (`postmortemStatus: null`), SEV3/SEV4 ok (see OQ-8) |

### 11.3 `timelineService.record` (as this module uses it)

```ts
record(
  tx: Prisma.TransactionClient,
  input: {
    incidentId: string;
    type: TimelineEntryType;    // this module: the five types in §5.4
    actorId: string | null;
    details: TimelineDetails;   // typed by `type`, Zod-validated
    occurredAt?: Date;          // default: now
  },
): Promise<TimelineEntryView>;
```

- Called inside this module's write transaction (IN-R12). Insert only. No status or role checks.
- `record()` queues `timeline.entry-created` on the transaction's after-commit queue itself. This module does nothing extra.

## 12. Security Notes

- Role checks in the service layer for every write (`CONTEXT.md` §6.5). `viewer` flags are hints only.
- Summary and title render as plain text (React escaping, no HTML or Markdown).
- `GET /incidents/:ref` validates `ref` as UUID or `INC-\d+` before any query.
- Log each status and severity change as `{ event: 'incident.<change>', actorId, incidentId }` at `info`. Never log summaries.

## 13. Changes to Approved Files

Approved by the product owner on 2026-12-03 and applied.

1. **`CONTEXT.md`** (check order, active/open terms, service owners, `Participant` and timeline build splits in §9, `TimelineEntryType` enum, domain-event naming and catalog, query keys): Covered by the central CONTEXT.md update (contract C1–C6), applied as `CONTEXT.md` §10.
2. **`REQUIREMENTS.md` §6.2 INC-6 and §6.6 TL-1** (if OQ-3 = a): INC-6 → *"Title, summary/symptoms and affected services can be edited by IC or Responders while not Closed"*. TL-1 → add *"title/summary edit"* to the auto-recorded list.
3. **`modules/auth/spec.md` §9.2 and `plan.md` §4.7**: plug the real `CommanderCheck` (`participantService.listOpenIncidentsCommandedBy`) in when `incidents` is built, not when `people` is built. Otherwise an IC can be deactivated between the two builds, breaking AU-R15.
4. **Not an approved file, cross-spec note:** `timeline-postmortem` spec §4.1 should add optional `note` (≤ 1000 chars) to the `SEVERITY_CHANGED` and `STATUS_CHANGED` `details` schemas (I9). If refused, drop `note` from UC-2 / UC-3 and the API.

## 14. Out of Scope (this module)

- Joining, leaving, role assignment, IC hand-off (`people`).
- Manual timeline notes, timeline filters, postmortems, the real close gate (`timeline-postmortem`).
- Stakeholder updates and the stakeholder status view (`communications`).
- Socket gateway (`realtime`).
- Free-text search of incidents, custom fields, incident merge/link, incident deletion, reopening a Closed incident.
- Team entity for service ownership; service dependencies.

## 15. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| INC-1 | IN-R1, IN-R3 | UC-1 |
| INC-2 | IN-R2 | UC-1 |
| INC-3 | IN-R2, IN-R8 | UC-1, UC-3 |
| INC-4 | IN-R4, IN-R5, IN-R12, IN-R13 | UC-2 |
| INC-5 | IN-R4, IN-R6, IN-R7, IN-R8, IN-R14 | UC-3 |
| INC-6 | IN-R9, IN-R10, IN-R11, IN-R13 | UC-4, UC-5 |
| INC-7 | IN-R15 | UC-6 |
| INC-8 | IN-R15 | UC-7 |
| INC-9 | IN-R16, IN-R17 | UC-9 |
| INC-10 | — | UC-8 |
| TL-1 (part) | IN-R12 | UC-1 – UC-5 |
| PM-5 / rule 4 | IN-R7 | UC-3 |
| Rule 7 | IN-R11 | UC-2 – UC-5 |
| NFR-2 | IN-R12 | UC-1 – UC-5 |
| NFR-5 | IN-R6 (§10) | UC-3 |

## 16. Next Step

Approved. Next: `modules/incidents/plan.md`.

Note added at approval: `INCIDENT_DECLARED.details` now includes `commander: UserRef`, to match the timeline-postmortem spec §4.1, which owns the `details` schemas.
