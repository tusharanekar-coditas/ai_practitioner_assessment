# modules/incidents/testcases.md — Understand What's Broken: Test Cases

Status: **APPROVED** (2026-12-03, product owner: recommended defaults accepted)
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) and [`tasks.md`](./tasks.md) (both approved). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-3.9-04` belongs to task T-3.9 of this module. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `I` API integration (Vitest + Supertest + test DB) · `D` DB-level (Vitest + test DB, no HTTP) · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright) · `M` manual check
- **Covers:** requirement (`INC-n`, `TL-n`, `NFR-n`), rule (`IN-Rn`), use case (`UC-n`) or decision (`OQ-n`, `In`, `Pn`) from `spec.md` / `plan.md`.
- Time-based cases use the injected clock. Events are checked with a bus spy. No real waiting.
- "Error `X`" means the response body is `{ "error": { "code": "X", ... } }` per `CONTEXT.md` §6.4.
- **Fixtures** (users): `admin` (Admin), `ic` (Member, declares the incident and is its `COMMANDER`), `responder`, `comms` (`COMMS_LEAD`), `observer`, `outsider` (logged-in Member with no role), `inactive` (deactivated Member). Non-IC roles are inserted directly as `Participant` rows, since `people` endpoints do not exist yet.
- **Fixtures** (catalog): `svcA`, `svcB`, `svcC` (active), `svcOld` (archived).
- "Nothing recorded" means: no row change, no new timeline entry, no domain event.

---

## Phase 1 — Shared Contract and Data Model

### T-1.1 Shared incident schemas

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | U | `declareIncidentSchema` valid `{ title, severity: SEV2, summary, serviceIds: [a] }` | Parsed; `title`/`summary` trimmed | INC-1 |
| TC-1.1-02 | U | `title` 0 (after trim) / 1 / 200 / 201 chars | Reject / accept / accept / reject | Spec §5.2 |
| TC-1.1-03 | U | `summary` `"  line1\nline2  "` / 5000 / 5001 chars / only spaces | `"line1\nline2"` / accept / reject / reject | I1 |
| TC-1.1-04 | U | `serviceIds` `[]` / 1 / 20 / 21 items | Reject / accept / accept / reject | I2 |
| TC-1.1-05 | U | `serviceIds` with a duplicate / a non-UUID | Rejected each | I2 |
| TC-1.1-06 | U | `severity: "SEV5"`, `"sev1"` | Rejected each | Spec §5.2 |
| TC-1.1-07 | U | `changeSeveritySchema` / `changeStatusSchema` with `note` 1000 / 1001 chars | Accept / reject | I9 |
| TC-1.1-08 | U | `updateIncidentSchema` `{}` / `{ title }` / `{ summary }` | Reject / accept / accept | UC-5 |
| TC-1.1-09 | U | `incidentListQuerySchema` `{ status: "RESOLVED" }` / `{ status: ["INVESTIGATING","IDENTIFIED"] }` | Both become arrays | UC-6 |
| TC-1.1-10 | U | `incidentListQuerySchema` `{ status: "OPEN" }` / `{ sort: "title:asc" }` | Rejected each | UC-6 |
| TC-1.1-11 | U | `incidentListQuerySchema` `{}` | `sort: "createdAt:desc"`, `page 1`, `pageSize 20` | I6 |
| TC-1.1-12 | U | `incidentRefSchema` with a UUID / `INC-0042` / `inc-42` / `INC-` / `42` / `INC-4x` | Accept / accept / accept / reject / reject / reject | UC-7 |
| TC-1.1-13 | U | `createServiceSchema` `name` 100 / 101 chars; `owningTeam` missing; `description` 1001 chars | Accept / reject / reject / reject | Spec §5.1 |
| TC-1.1-14 | U | `updateServiceSchema` `{}` | Rejected | UC-9 |
| TC-1.1-15 | U | `serviceListQuerySchema` `{}` / `{ status: "ALL" }` / `{ status: "DELETED" }` | `ACTIVE` / `ALL` / reject | UC-9 |

### T-1.2 Shared incident helpers

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `isActiveStatus` for each of the 5 statuses | `true` for `INVESTIGATING`, `IDENTIFIED`, `MONITORING`; `false` for `RESOLVED`, `CLOSED` | OQ-2 |
| TC-1.2-02 | U | `allowedNextStatuses` for each status | `[IDENTIFIED]`, `[MONITORING]`, `[RESOLVED, IDENTIFIED]`, `[CLOSED, MONITORING]`, `[]` | INC-5 |
| TC-1.2-03 | U | `formatIncidentNumber(1)` / `(42)` / `(9999)` / `(10000)` | `INC-0001` / `INC-0042` / `INC-9999` / `INC-10000` | I8 |
| TC-1.2-04 | U | `parseIncidentRef("INC-0042")` / `("inc-42")` / `("INC-00042")` | `{ kind: 'number', seq: 42 }` each | UC-7 |
| TC-1.2-05 | U | `parseIncidentRef(<uuid>)` | `{ kind: 'uuid', id }` | UC-7 |
| TC-1.2-06 | U | `parseIncidentRef("INC-0")`, `("x")`, `("INC-1; DROP")` | `null` each | Spec §12 |
| TC-1.2-07 | U | `incidentDuration(t0, null, t0 + 90 min)` / `(t0, t0 + 30 min, t0 + 90 min)` | 90 min / 30 min | OQ-4, P8 |

### T-1.3 Shared timeline contract

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.3-01 | U | `TimelineEntryType` values | Exactly the 17 values of contract C4 | C4 |
| TC-1.3-02 | U | For each of the 17 types: a valid `details` | Accepted by the union schema | TP spec §4.1 |
| TC-1.3-03 | U | `SEVERITY_CHANGED` details missing `to` / with `note` 1001 chars | Rejected each | I9 |
| TC-1.3-04 | U | `STATUS_CHANGED` details without `isRegression` | Rejected | TP spec §4.1 |
| TC-1.3-05 | U | `INCIDENT_DECLARED` details without `commander` | Rejected | Spec §16 note |
| TC-1.3-06 | U | `formatTimelineEntry` for each of the 17 types (fixture per type) | Expected one-line text; never empty; no `undefined` | TP spec §9.1 |
| TC-1.3-07 | U | `formatTimelineEntry` for `STATUS_CHANGED` with `isRegression: true` and a `note` | Text mentions the regression and includes the note | I9 |
| TC-1.3-08 | U | `formatTimelineEntry` for `SERVICES_CHANGED` with added and removed | Lists both by snapshot name | Spec §5.4 |

### T-1.4 Incident domain rules

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.4-01 | U | `checkStatusTransition` for the 4 forward steps | `ok`, `isRegression: false` | IN-R6 |
| TC-1.4-02 | U | `MONITORING → IDENTIFIED`, `RESOLVED → MONITORING` | `ok`, `isRegression: true` | IN-R6 |
| TC-1.4-03 | U | Skips: `INVESTIGATING → MONITORING`, `INVESTIGATING → RESOLVED`, `INVESTIGATING → CLOSED`, `IDENTIFIED → RESOLVED`, `IDENTIFIED → CLOSED`, `MONITORING → CLOSED` | `INVALID_TRANSITION`, `allowed` = `allowedNextStatuses(from)` | IN-R6 |
| TC-1.4-04 | U | Backwards not allowed: `IDENTIFIED → INVESTIGATING`, `MONITORING → INVESTIGATING`, `RESOLVED → IDENTIFIED`, `RESOLVED → INVESTIGATING` | `INVALID_TRANSITION` each | IN-R6 |
| TC-1.4-05 | U | Same status for `INVESTIGATING`, `IDENTIFIED`, `MONITORING`, `RESOLVED` | `INVALID_TRANSITION` each | I4 |
| TC-1.4-06 | U | Any `to` (all 5) from `CLOSED` | `INCIDENT_CLOSED`, `allowed: []` | IN-R11 |
| TC-1.4-07 | U | Table test over all 25 `(from, to)` pairs | Exactly 6 `ok`; 5 `INCIDENT_CLOSED`; 14 `INVALID_TRANSITION` | NFR-5 |
| TC-1.4-08 | U | `statusTimestamps(MONITORING, RESOLVED, now, { resolvedAt: null })` | `resolvedAt = now`, `closedAt` unchanged | IN-R8 |
| TC-1.4-09 | U | `statusTimestamps(RESOLVED, MONITORING, now, { resolvedAt: t1 })` | `resolvedAt = null` | OQ-4 |
| TC-1.4-10 | U | `statusTimestamps(RESOLVED, CLOSED, now, { resolvedAt: t1 })` | `closedAt = now`, `resolvedAt = t1` | IN-R8 |
| TC-1.4-11 | U | `statusTimestamps(INVESTIGATING, IDENTIFIED, …)` | Both unchanged | IN-R8 |
| TC-1.4-12 | U | `diffServices([a,b], [b,c])` / `([a,b], [b,a])` | `{ added: [c], removed: [a] }` / both empty | IN-R13 |
| TC-1.4-13 | U | `diffDetails({ title: "A", summary: "S" }, { title: "A" })` / `({ …}, { title: "B", summary: "S" })` | Empty / only `title: { from: "A", to: "B" }` | IN-R13, OQ-3 |
| TC-1.4-14 | U | `viewerPermissions(COMMANDER, MONITORING)` | All `can*` true; `allowedNextStatuses: [RESOLVED, IDENTIFIED]` | Spec §5.6 |
| TC-1.4-15 | U | `viewerPermissions(RESPONDER, IDENTIFIED)` | Only `canEdit` true | IN-R9 |
| TC-1.4-16 | U | `viewerPermissions` for `COMMS_LEAD`, `OBSERVER`, `null` | All false, empty list | IN-R9 |
| TC-1.4-17 | U | `viewerPermissions(COMMANDER, CLOSED)` | All false, empty list | UC-7 |

### T-1.5 Data model and migration

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.5-01 | D | Migrate an empty DB | Tables `services`, `incidents`, `incident_services`, `participants`, `timeline_entries`; sequence `incident_number_seq` exist | Spec §5 |
| TC-1.5-02 | D | Insert two incidents without `seq` | `seq` 1 then 2 | I8 |
| TC-1.5-03 | D | Insert in a transaction that rolls back, then insert again | New `seq` skips the rolled-back value (gap, no reuse) | UC-1 |
| TC-1.5-04 | D | Insert services `Checkout` and `checkout` | Second fails on `services_name_lower_key` | IN-R17 |
| TC-1.5-05 | D | Two `COMMANDER` rows for one incident | Second fails on `participants_one_commander` | Spec §5.5 |
| TC-1.5-06 | D | Same user twice on one incident (different roles) | Second fails on unique (`incident_id`, `user_id`) | Spec §5.5 |
| TC-1.5-07 | D | Delete a service linked to an incident | Fails (restrict) | OQ-5 |

---

## Phase 2 — Early Parts of Other Modules

### T-2.1 User summaries by IDs

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | I | `getSummariesByIds([ic, inactive, unknownUuid])` | Map with `ic` and `inactive` (`id`, `name`, `email`); no entry for unknown | P6 |
| TC-2.1-02 | I | `getSummariesByIds([])` | Empty map; no DB query (spy) | P6 |
| TC-2.1-03 | I | `GET /users` as Member after the change | Still active users only (auth behavior unchanged) | AU-R16 |

### T-2.2 People early part

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.2-01 | I | `addInitialCommander(tx, inc, ic)` then commit | One `COMMANDER` row; no timeline entry; no event | OQ-1 |
| TC-2.2-02 | I | `addInitialCommander` in a transaction that rolls back | No row | IN-R12 |
| TC-2.2-03 | I | `getRole` for `ic` / `responder` / `outsider` | `COMMANDER` / `RESPONDER` / `null` (no throw) | Spec §11.2 |
| TC-2.2-04 | I | `getRole` on a `CLOSED` incident | Role returned | Spec §11.2 |
| TC-2.2-05 | I | `requireIncidentRole(inc, responder, [COMMANDER])` | `403 FORBIDDEN`, `details { requiredRoles: [COMMANDER], actualRole: RESPONDER }` | CONTEXT §6.5 |
| TC-2.2-06 | I | `requireIncidentRole(inc, admin, [COMMANDER])` where `admin` has no role | `403`, `actualRole: null` (no Admin bypass) | OQ-7, C2 |
| TC-2.2-07 | I | `getCommander` when the IC was later deactivated | Returns their `UserSummary` | Spec §5.6 |
| TC-2.2-08 | I | `getCommanders([inc1, inc2, inc3])` | Map of 3; at most 2 queries (spy) | Spec §11.2 |
| TC-2.2-09 | I | `listOpenIncidentsCommandedBy(ic)` with IC of 1 `INVESTIGATING`, 1 `RESOLVED`, 1 `CLOSED`, and `RESPONDER` on another | The 2 non-Closed ones, as `{ id, number: "INC-…" }` | AU-R15, C2 |

### T-2.3 Timeline record service and gate stub

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.3-01 | I | `record(tx, SEVERITY_CHANGED, valid details)`, commit | Row inserted; returns `TimelineEntryView` with `actor` name; `timeline.entry-created { incidentId, actorId, occurredAt, entryId, type }` once, after commit | TL-1, IN-R12 |
| TC-2.3-02 | I | Same, then the transaction rolls back | No row; no event | IN-R12 |
| TC-2.3-03 | I | `record` with `details` not matching `type` | Throws validation error; nothing inserted | TP spec §4.1 |
| TC-2.3-04 | I | `record` with `type: NOTE` | Throws; nothing inserted | TP spec §9.1 |
| TC-2.3-05 | I | `record` without `occurredAt` (clock fixed at `t`) / with `occurredAt: t0` | `occurredAt = t` / `t0`; `recordedAt = t` both | TP spec §4.2 |
| TC-2.3-06 | I | `list` with 3 entries in one transaction (same timestamps) | Order by `seq`; `order=desc` reverses | TP-R9 |
| TC-2.3-07 | I | `record` with `actorId: null` | `actor: null` in view | TP spec §4.2 |
| TC-2.3-08 | U | Gate stub `canClose` for SEV1 / SEV2 | `{ ok: false, code: POSTMORTEM_REQUIRED, details: { severity, postmortemStatus: null } }` | OQ-8, rule 4 |
| TC-2.3-09 | U | Gate stub for SEV3 / SEV4 | `{ ok: true }`, no warning | OQ-8 |

### T-2.4 Real `CommanderCheck`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.4-01 | I | `admin` deactivates `ic` who commands open `INC-0001` | `409 USER_IS_COMMANDER`, `details` lists `INC-0001`; `ic` still active | AU-R15 |
| TC-2.4-02 | I | `ic`'s only incident is `CLOSED`; deactivate | `200` | AU-R15, C2 |
| TC-2.4-03 | I | `responder` (not IC anywhere) deactivated | `200` | AU-R15 |

---

## Phase 3 — Incidents Backend

### T-3.1 Service catalog

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.1-01 | I | `admin` `POST /services { name: " Checkout API ", owningTeam: "Payments" }` | `201 ServiceDetail`; name trimmed; `isActive true`; `archivedAt null` | INC-9, UC-9 |
| TC-3.1-02 | I | Create `checkout api` when `Checkout API` exists / when it exists archived | `409 SERVICE_NAME_TAKEN` each | IN-R17 |
| TC-3.1-03 | I | `member` `POST /services` / `PATCH` / `archive` / `restore` | `403 FORBIDDEN` each | IN-R16 |
| TC-3.1-04 | I | No session on `GET /services` and `POST /services` | `401 UNAUTHENTICATED` | NFR-1 |
| TC-3.1-05 | I | `admin` `PATCH /services/:id { owningTeam: "Core" }` | `200`, updated, `updatedAt` moved | UC-9 |
| TC-3.1-06 | I | Rename `svcA` to `svcB`'s name in another case | `409 SERVICE_NAME_TAKEN` | IN-R17 |
| TC-3.1-07 | I | Rename `svcA` to its own name in a different case (`checkout api`) | `200` (same row, not a duplicate) | IN-R17 |
| TC-3.1-08 | I | Archive `svcA` | `200`, `isActive false`, `archivedAt` set | OQ-5 |
| TC-3.1-09 | I | Archive again | `200`, `archivedAt` unchanged | OQ-5 |
| TC-3.1-10 | I | Restore / restore again | `200`, `isActive true`, `archivedAt null` / unchanged | OQ-5 |
| TC-3.1-11 | I | `PATCH` / `archive` unknown UUID; `PATCH /services/abc` | `404 NOT_FOUND`; `400 VALIDATION_ERROR` | C1 |
| TC-3.1-12 | I | `DELETE /services/:id` | `404 NOT_FOUND` (no route) | UC-9 |
| TC-3.1-13 | I | `member` `GET /services` / `?status=ARCHIVED` / `?status=ALL` | Active only, by name / `svcOld` only / all | UC-9 |
| TC-3.1-14 | I | `GET /services?q=CHECK` | Name contains `check`, case-insensitive | UC-9 |
| TC-3.1-15 | I | Two concurrent creates of `Search` | One `201`, one `409 SERVICE_NAME_TAKEN` | IN-R17 |
| TC-3.1-16 | I | Rename `svcA` used by an incident's old timeline entry | Incident shows new name; old `INCIDENT_DECLARED` details keep old name | Spec §5.4 |

### T-3.2 `incidentService` ports

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.2-01 | I | `getIncidentOrThrow(id)` | `{ id, number: "INC-0001", title, severity, status, createdAt, resolvedAt, closedAt }` | C3 |
| TC-3.2-02 | I | `getIncidentOrThrow(unknown)` | `404 NOT_FOUND` | C3 |
| TC-3.2-03 | I | `assertWritable` on `MONITORING` / `CLOSED` | Returns incident / `409 INCIDENT_CLOSED` | IN-R11 |
| TC-3.2-04 | I | Tx A holds `lockForUpdate`; tx B calls `assertWritable` on same id | B waits until A commits | IN-R14 |
| TC-3.2-05 | I | Tx A closes the incident under lock and commits; waiting tx B's `assertWritable` | B gets `409 INCIDENT_CLOSED` | C3 |
| TC-3.2-06 | I | `canView(outsider, id)` / `(outsider, unknown)` | `'OK'` / `'NOT_FOUND'` | OQ-6 |

### T-3.3 Declare an incident

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.3-01 | I | `ic` `POST /incidents { title, severity: SEV2, summary, serviceIds: [svcA, svcB] }` | `201 IncidentDetail`: `status INVESTIGATING`, `number` `INC-0001`, `createdAt` set, `resolvedAt`/`closedAt` null, both services, `commander` = `ic`, `declaredBy` = `ic`, `viewer.role COMMANDER` | INC-1, INC-2, INC-3, UC-1 |
| TC-3.3-02 | I | DB after TC-3.3-01 | One `COMMANDER` participant (`ic`); 2 `incident_services` rows; exactly one `INCIDENT_DECLARED` entry with `{ title, severity, status, summary, services: [{id,name}×2], commander: { id, name } }`, `actorId = ic` | IN-R2, TL-1 |
| TC-3.3-03 | I | Bus spy for TC-3.3-01 | `incident.declared { incidentId, actorId, occurredAt, number, severity, status }` once, after commit; `timeline.entry-created` once; payload has no title/summary | Spec §8.2 |
| TC-3.3-04 | I | `admin` declares | `201` (any active user) | IN-R1 |
| TC-3.3-05 | I | No session | `401` | NFR-1 |
| TC-3.3-06 | I | Missing `title`; `serviceIds: []`; 21 services; duplicate IDs; `severity: SEV9` | `400 VALIDATION_ERROR` each; nothing created | UC-1 |
| TC-3.3-07 | I | `serviceIds` includes unknown UUID / `svcOld` | `400 INVALID_SERVICE`, `details.serviceIds` = bad IDs; nothing created | IN-R3, OQ-5 |
| TC-3.3-08 | I | 10 parallel declares | 10 distinct `number`s, all `201` | UC-1 |
| TC-3.3-09 | I | Declare after a declare that rolled back (TC-3.3-10 setup) | Number is higher than all earlier ones; the rolled-back number is never used | I8 |
| TC-3.3-10 | I | `timelineService.record` forced to throw during declare | `500`; no incident, no participant, no link, no entry, no event | UC-1, IN-R12 |
| TC-3.3-11 | I | Captured logger during declare | No summary text in logs | Spec §12 |

### T-3.4 Incident detail

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.4-01 | I | `outsider` `GET /incidents/:uuid` | `200 IncidentDetail`; `viewer { role: null, all can* false, allowedNextStatuses: [] }` | INC-8, OQ-6 |
| TC-3.4-02 | I | `GET /incidents/INC-0001`, `/inc-1`, `/INC-00001` | Same incident each | UC-7 |
| TC-3.4-03 | I | `GET /incidents/INC-9999` (none) / unknown UUID | `404 NOT_FOUND` | UC-7 |
| TC-3.4-04 | I | `GET /incidents/abc` | `400 VALIDATION_ERROR` (no DB query) | Spec §12 |
| TC-3.4-05 | I | `ic` views `MONITORING` incident | `viewer.canChangeSeverity/Status/Edit true`, `allowedNextStatuses [RESOLVED, IDENTIFIED]` | Spec §5.6 |
| TC-3.4-06 | I | `responder` views | Only `canEdit true` | IN-R9 |
| TC-3.4-07 | I | `ic` views `CLOSED` incident | All `can*` false; `allowedNextStatuses []` | UC-7 |
| TC-3.4-08 | I | `declaredBy`/`commander` user deactivated later | Still shown by name | Spec §5.6 |
| TC-3.4-09 | I | Incident with `svcOld` linked | Service present with `isActive false` | UC-9 |
| TC-3.4-10 | I | `IncidentDetail.isActive` for `MONITORING` / `RESOLVED` | `true` / `false` | OQ-2 |

### T-3.5 Incident list

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.5-01 | I | Incidents created in order: `I1 RESOLVED`, `I2 INVESTIGATING`, `I3 CLOSED`, `I4 MONITORING`; `GET /incidents` | Order `I4, I2, I3, I1` (active newest first, then rest newest first) | INC-7, I6, OQ-2 |
| TC-3.5-02 | I | Same with `sort=createdAt:asc` | `I2, I4, I1, I3` | INC-7 |
| TC-3.5-03 | I | 25 incidents (12 active), `pageSize=10`, pages 1–3 | Each incident once; all active before any inactive across pages; `total 25` | INC-7, CONTEXT §6.4 |
| TC-3.5-04 | I | `?status=RESOLVED&status=CLOSED` | Only those statuses | INC-7 |
| TC-3.5-05 | I | `?severity=SEV1` | Only SEV1 | INC-7 |
| TC-3.5-06 | I | `?serviceId=svcA&serviceId=svcB` | Incidents linked to either; no duplicates when linked to both | INC-7 |
| TC-3.5-07 | I | `?serviceId=svcOld` | Incidents using the archived service | UC-6 |
| TC-3.5-08 | I | Combined `status` + `severity` + `serviceId` | Intersection | UC-6 |
| TC-3.5-09 | I | `?status=OPEN` / `?serviceId=abc` / `?pageSize=101` | `400 VALIDATION_ERROR` each | UC-6 |
| TC-3.5-10 | I | Item shape | `IncidentSummary` fields only (no `summary`, no `viewer`); `commander` set | Spec §5.6 |
| TC-3.5-11 | I | List of 20 items, query count spy | Constant number of queries (no N+1) | Spec §11.2 |
| TC-3.5-12 | I | `outsider` lists | `200` | IN-R15 |

### T-3.6 Dashboard stats

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.6-01 | I | 2 SEV1 active, 1 SEV3 `MONITORING`, 1 SEV2 `RESOLVED`, 1 SEV1 `CLOSED` | `active { SEV1: 2, SEV2: 0, SEV3: 1, SEV4: 0, total: 3 }`, `resolvedAwaitingClose: 1` | INC-10, OQ-2 |
| TC-3.6-02 | I | Empty DB | All zeros | UC-8 |
| TC-3.6-03 | I | `GET /incidents/stats` | Not treated as `ref = "stats"` (route order) | Plan §5.4 |
| TC-3.6-04 | I | No session | `401` | NFR-1 |

### T-3.7 Timeline read endpoint

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.7-01 | I | After declare + severity change + status change, `GET /incidents/:id/timeline` | 3 entries oldest first: `INCIDENT_DECLARED`, `SEVERITY_CHANGED`, `STATUS_CHANGED`; `TimelineEntryView` shape | UC-7, TL-1 |
| TC-3.7-02 | I | `?order=desc` | Reversed | UC-7 |
| TC-3.7-03 | I | 25 entries, `?page=2&pageSize=10` | Entries 11–20; `total 25` | CONTEXT §6.4 |
| TC-3.7-04 | I | Unknown incident / `?order=up` | `404` / `400` | C1 |
| TC-3.7-05 | I | `outsider` on a `CLOSED` incident | `200` | OQ-6 |

### T-3.8 Change severity

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.8-01 | I | `ic` `POST /incidents/:id/severity { severity: SEV1, note: "customer reports" }` from SEV2 | `200 IncidentDetail` with SEV1; `SEVERITY_CHANGED { from: SEV2, to: SEV1, note }`; `incident.severity-changed { number, from, to, status }` once | INC-4, UC-2 |
| TC-3.8-02 | I | Same without `note` | Entry `details` has no `note` | I9 |
| TC-3.8-03 | I | Same severity as current | `200`; nothing recorded | IN-R13 |
| TC-3.8-04 | I | Change on a `RESOLVED` incident | `200` | I3, IN-R5 |
| TC-3.8-05 | I | `responder`, `comms`, `observer`, `outsider`, `admin` (no role) | `403 FORBIDDEN` each | IN-R4, OQ-7 |
| TC-3.8-06 | I | `ic` on a `CLOSED` incident | `409 INCIDENT_CLOSED` | IN-R11 |
| TC-3.8-07 | I | Unknown UUID / `:id = INC-0001` / body `{ severity: "X" }` | `404` / `400` / `400` | C1 |
| TC-3.8-08 | I | Check order: `outsider` on unknown incident with invalid body | `400` (validation before 404) | IN-R18 |
| TC-3.8-09 | I | Check order: `outsider` on a `CLOSED` incident | `403` (before 409) | IN-R18 |
| TC-3.8-10 | I | Captured logger | One `info` `{ event: 'incident.severity-changed', actorId, incidentId }`; no note text | Spec §12 |
| TC-3.8-11 | I | Payload of the event | No `note` | Spec §8.2 |

### T-3.9 Change status

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.9-01 | I | `ic` walks SEV3 incident `INVESTIGATING → IDENTIFIED → MONITORING → RESOLVED → CLOSED` | `200` each; 4 `STATUS_CHANGED` entries `isRegression false`; 4 `incident.status-changed` events; `resolvedAt` set at RESOLVED; `closedAt` set at CLOSED | INC-5, INC-3, IN-R8 |
| TC-3.9-02 | I | `MONITORING → IDENTIFIED` | `200`; entry `isRegression true` | IN-R6 |
| TC-3.9-03 | I | `RESOLVED (resolvedAt t1) → MONITORING` at `t2`, then `→ RESOLVED` at `t3` | After regression `resolvedAt null`; after re-resolve `resolvedAt t3`; both `STATUS_CHANGED` entries kept | OQ-4 |
| TC-3.9-04 | I | `INVESTIGATING → RESOLVED` | `409 INVALID_TRANSITION`, `details { from: INVESTIGATING, to: RESOLVED, allowed: [IDENTIFIED] }`; nothing recorded | IN-R6 |
| TC-3.9-05 | I | `IDENTIFIED → INVESTIGATING`; `RESOLVED → IDENTIFIED`; same status | `409 INVALID_TRANSITION` each | IN-R6, I4 |
| TC-3.9-06 | I | Any status change on `CLOSED` | `409 INCIDENT_CLOSED` | IN-R11 |
| TC-3.9-07 | I | `RESOLVED → CLOSED` on SEV1 / SEV2 (gate stub) | `409 POSTMORTEM_REQUIRED`, `details { severity, postmortemStatus: null }`; status stays `RESOLVED`; no entry; no event | IN-R7, OQ-8 |
| TC-3.9-08 | I | `RESOLVED → CLOSED` on SEV4 | `200`, `closedAt` set | IN-R7 |
| TC-3.9-09 | I | Gate replaced by a spy returning `{ ok: true, warning: 'POSTMORTEM_UNPUBLISHED' }` | `200` close; spy called once with `(tx, { incidentId, severity })` | IN-R7 |
| TC-3.9-10 | I | SEV2 `RESOLVED`: IC lowers to SEV3, then closes | `200` (gate gets current severity SEV3) | IN-R7 |
| TC-3.9-11 | I | `responder`, `admin` (no role) | `403 FORBIDDEN` | IN-R4, OQ-7 |
| TC-3.9-12 | I | Two concurrent `IDENTIFIED → MONITORING` requests by `ic` | One `200`; other `409 INVALID_TRANSITION`; exactly one entry | IN-R14 |
| TC-3.9-13 | I | Concurrent `MONITORING → RESOLVED` and severity change | Both succeed in some order; final row consistent; 2 entries | IN-R14 |
| TC-3.9-14 | I | `note` 1001 chars | `400` | I9 |
| TC-3.9-15 | I | Captured logger | One `info` `incident.status-changed` line | Spec §12 |

### T-3.10 Replace affected services

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.10-01 | I | `responder` `PUT /incidents/:id/services { serviceIds: [svcB, svcC] }` on `[svcA, svcB]` | `200`; links `[svcB, svcC]`; `SERVICES_CHANGED { added: [svcC], removed: [svcA] }` with names; `incident.details-updated { fields: ['services'] }` once | INC-6, UC-4 |
| TC-3.10-02 | I | `ic` does the same | `200` | IN-R9 |
| TC-3.10-03 | I | Same set in a different order | `200`; nothing recorded | IN-R13 |
| TC-3.10-04 | I | Incident linked to `svcOld`; submit `[svcOld, svcA]` | `200` (kept archived service allowed) | IN-R10 |
| TC-3.10-05 | I | Add `svcOld` to an incident not using it / add unknown UUID | `400 INVALID_SERVICE`, `details.serviceIds` | IN-R10 |
| TC-3.10-06 | I | `[]`, 21 IDs, duplicates | `400 VALIDATION_ERROR` | IN-R10 |
| TC-3.10-07 | I | `comms`, `observer`, `outsider` | `403 FORBIDDEN` | IN-R9 |
| TC-3.10-08 | I | `CLOSED` incident | `409 INCIDENT_CLOSED` | IN-R11 |
| TC-3.10-09 | I | Check order: `outsider` adds `svcOld` | `403` (before `INVALID_SERVICE`) | IN-R18 |

### T-3.11 Edit title and summary

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.11-01 | I | `responder` `PATCH /incidents/:id { title: "New" }` | `200`; `INCIDENT_DETAILS_CHANGED { changes: { title: { from, to } } }`; event `fields: ['title']` | OQ-3, UC-5 |
| TC-3.11-02 | I | `ic` changes both | One entry with both; `fields: ['title','summary']` | UC-5 |
| TC-3.11-03 | I | `{ title: <same>, summary: "new" }` | Only `summary` in the entry and in `fields` | IN-R13 |
| TC-3.11-04 | I | Both equal to current (after trim) | `200`; nothing recorded | IN-R13 |
| TC-3.11-05 | I | `{}`; `title` 201 chars | `400 VALIDATION_ERROR` | UC-5 |
| TC-3.11-06 | I | `comms`, `observer`, `outsider` | `403` | IN-R9 |
| TC-3.11-07 | I | `CLOSED` incident | `409 INCIDENT_CLOSED` | IN-R11 |
| TC-3.11-08 | I | Event payload | No title/summary text | Spec §8.2 |

### T-3.12 Status-view port

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.12-01 | I | `ACTIVE` section with mixed statuses | Only active statuses, newest first, with `services: [{ id, name }]` | C3, OQ-2 |
| TC-3.12-02 | I | `RECENTLY_RESOLVED` with `resolvedSince = now − 24h`; incidents resolved 2h and 30h ago, one `CLOSED` | Only the 2h one | C3 |
| TC-3.12-03 | I | Pagination `page 2, pageSize 1` | Correct page and `total` | CONTEXT §6.4 |

### T-3.13 Seed data

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.13-01 | I | Seed an empty DB | 6 services (1 archived); 6 incidents covering all 5 statuses; each with one `COMMANDER` and a first `INCIDENT_DECLARED` entry; timeline status entries match each incident's status | UC-10 |
| TC-3.13-02 | I | Seed twice | Still 6 services and 6 incidents; no extra entries | UC-10, CONTEXT §8 |
| TC-3.13-03 | I | Seeded `CLOSED` incident | SEV4 with `resolvedAt` and `closedAt` set | OQ-8 |
| TC-3.13-04 | M | `npm test -w apps/api -- --coverage` | Line coverage on `src/modules/**` ≥ 80% | NFR-5 |

---

## Phase 4 — Incidents Frontend

### T-4.1 Hooks, slots and shared components

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.1-01 | C | `useIncidents(filters)` | Calls `GET /incidents` with repeated params; cache key `['incidents','list',filters]` | C6 |
| TC-4.1-02 | C | `useChangeStatus` success | Detail cache updated under `ref` and `id`; list, timeline and `['dashboard']` invalidated | C6 |
| TC-4.1-03 | C | `useDeclareIncident` success | List and `['dashboard']` invalidated | C6 |
| TC-4.1-04 | C | `<IncidentSlot name="actions">` with nothing registered / after `registerIncidentSlot` | Renders nothing / renders the component with `incident` prop | P9 |
| TC-4.1-05 | C | `registerStatusChangeHook(fn)`, then a status change succeeds | `fn` called once with `{ incident, from, to }` | COM-4 hook |
| TC-4.1-06 | C | `<Duration createdAt resolvedAt={null}>` with fake timers +1 min | Text updates | OQ-4 |
| TC-4.1-07 | C | `SeverityBadge` / `StatusBadge` for each value | Distinct label; accessible text (not color only) | Spec §9 |
| TC-4.1-08 | C | `ServicePicker` typing "pay" | Shows matching active services only; max 20 selectable | INC-1, I2 |

### T-4.2 Dashboard and navigation

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.2-01 | C | Stats `{ SEV1: 2, …, resolvedAwaitingClose: 1 }` | Tiles show 2 / 0 / 1 / 0 and "Resolved, awaiting close 1" | INC-10 |
| TC-4.2-02 | C | Dashboard active list | Lists active incidents; links to `/incidents/INC-…` | INC-10 |
| TC-4.2-03 | C | Admin / Member nav | Services link shown / not shown; Dashboard and Incidents both | Spec §9 |
| TC-4.2-04 | C | Click "Declare incident" | Navigates to `/incidents/new` | Spec §9 |

### T-4.3 Incident list page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.3-01 | C | Page loads | Columns: number, title, severity, status, services, IC, created (local time), duration | INC-7, NFR-6 |
| TC-4.3-02 | C | Select status + severity filters | URL query updated; request sent with them | INC-7 |
| TC-4.3-03 | C | Open `/incidents?severity=SEV1&sort=createdAt:asc` directly | Filters pre-selected from URL | INC-7 |
| TC-4.3-04 | C | Archived service in a row | Shown with "archived" tag | UC-9 |
| TC-4.3-05 | C | Next page | `page=2` in URL and request | UC-6 |

### T-4.4 Declare incident page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.4-01 | C | Fill title, pick SEV2, summary, 2 services, submit | `POST /incidents` with those values; navigates to `/incidents/INC-0007` from the response | INC-1 |
| TC-4.4-02 | C | Submit while pending | Button disabled; one request only | Spec §9 |
| TC-4.4-03 | C | Empty title / no service | Field errors; no request | INC-1 |
| TC-4.4-04 | C | Severity options | Each shows its `SEVERITY_META` meaning | Spec §9 |
| TC-4.4-05 | C | API returns `400 INVALID_SERVICE` | Message on the services field; form keeps values | UC-1 |
| TC-4.4-06 | C | Catalog empty, as Member / Admin | Message / message with link to `/admin/services` | Spec §9 |

### T-4.5 Detail page: header and lifecycle controls

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.5-01 | C | `/incidents/INC-0001` loads | Header: number, title, severity, status, IC name, duration | INC-8 |
| TC-4.5-02 | C | `viewer` all false | No severity/status controls | Spec §9.1 |
| TC-4.5-03 | C | IC on `MONITORING` | Status menu lists exactly Resolved and Identified | INC-5 |
| TC-4.5-04 | C | IC picks Closed | Confirm dialog; request only after confirm | Spec §9.1 |
| TC-4.5-05 | C | Close returns `409 POSTMORTEM_REQUIRED` | Message with link to the postmortem slot route; status unchanged | IN-R7 |
| TC-4.5-06 | C | Mutation returns `409 INVALID_TRANSITION` / `INCIDENT_CLOSED` | Message shown; detail refetched | Spec §9.1 |
| TC-4.5-07 | C | `CLOSED` incident | "Closed, read-only" banner; no edit controls | Rule 7 |
| TC-4.5-08 | C | Severity change with note | Request body `{ severity, note }` | I9 |
| TC-4.5-09 | C | Nothing registered in `people` slot | IC shown from `commander` | Spec §9.1 |
| TC-4.5-10 | C | `/incidents/INC-9999` returns `404` | "Incident not found" page | UC-7 |

### T-4.6 Detail page: summary, services and timeline

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.6-01 | C | `canEdit` true: edit summary and save | `PATCH` with `{ summary }`; new text shown | INC-6 |
| TC-4.6-02 | C | `canEdit` false | No edit controls | IN-R9 |
| TC-4.6-03 | C | Summary containing `<b>x</b>` | Rendered as literal text | Spec §12 |
| TC-4.6-04 | C | Edit services dialog: remove one, add one | `PUT` with the full new list | INC-6 |
| TC-4.6-05 | C | Services dialog picker | Archived services not offered; an already-linked archived one stays selected with tag | IN-R10 |
| TC-4.6-06 | C | Timeline list with 3 entries, one `actor: null` | Local times, actor names, "System" for null, text from `formatTimelineEntry` | UC-7, NFR-6 |

### T-4.7 Services admin page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.7-01 | C | Page loads | Table: name, owning team, description, state | INC-9 |
| TC-4.7-02 | C | Create success | Dialog closes; row appears | UC-9 |
| TC-4.7-03 | C | Create returns `409 SERVICE_NAME_TAKEN` | Error on name field; dialog stays open | IN-R17 |
| TC-4.7-04 | C | Archive then Restore | State toggles; no delete action anywhere | OQ-5 |
| TC-4.7-05 | C | Member opens `/admin/services` | "Not allowed" page | IN-R16 |
| TC-4.7-06 | C | State filter "Archived" + search | Request with `status=ARCHIVED&q=…` | UC-9 |

### T-4.8 End-to-end journeys

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.8-01 | E | Member logs in → Declare (SEV3, 2 services) → detail page → Identified → Monitoring → Resolved → Closed (confirm) | Each step succeeds; timeline shows 5 entries; read-only banner at end | INC-1 – INC-5, INC-8 |
| TC-4.8-02 | E | Declare SEV1 → walk to Resolved → Close | Close refused with postmortem message; status stays Resolved | Rule 4, OQ-8 |
| TC-4.8-03 | E | Declare from dashboard, timed | From clicking "Declare incident" to detail page in < 30 s with typed input | NFR-4 |
| TC-4.8-04 | E | Admin archives a service → Member opens declare page | Archived service not in picker; still shown on old incident with tag | OQ-5 |
| TC-4.8-05 | E | Incident list: filter SEV1 + Investigating, reload page | Filters kept from URL; results match | INC-7 |
| TC-4.8-06 | E | Second Member opens an incident they are not on | Can read everything; no controls | OQ-6, IN-R4 |
| TC-4.8-07 | E | Dashboard, list, declare, detail pages at 1280 px and 768 px | No horizontal scroll; controls reachable | NFR-4 |

### T-4.9 Wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.9-01 | M | `npm run lint && npm test && npm run test:e2e` from root | All pass; coverage gate met | NFR-5 |
| TC-4.9-02 | M | Fresh clone → `docker compose up` → `npm run db:seed` → log in | Dashboard shows seeded counts; seeded incidents open | NFR-7, UC-10 |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| INC-1 / IN-R1 / IN-R3 | TC-1.1-01 – 06, TC-3.3-01, -04, -06, -07, TC-4.4-01 – 05, TC-4.8-01 |
| INC-2 / IN-R2 | TC-2.2-01, TC-3.3-01, -02 |
| INC-3 / I8 | TC-1.2-03, TC-1.5-02, -03, TC-3.3-08, -09, TC-3.9-01 |
| INC-4 / IN-R5 | TC-3.8-01 – 04, TC-4.5-08 |
| INC-5 / IN-R6 / NFR-5 | TC-1.2-02, TC-1.4-01 – 07, TC-3.9-01 – 06, TC-4.5-03, TC-4.8-01 |
| INC-6 / IN-R9 / IN-R10 | TC-1.4-15, -16, TC-3.10-01 – 09, TC-3.11-01 – 07, TC-4.6-01 – 05 |
| INC-7 | TC-1.1-09 – 11, TC-3.5-01 – 12, TC-4.3-01 – 05, TC-4.8-05 |
| INC-8 | TC-3.4-01 – 10, TC-4.5-01 – 10, TC-4.6-06 |
| INC-9 / IN-R16 / IN-R17 | TC-1.5-04, TC-3.1-01 – 16, TC-4.7-01 – 06 |
| INC-10 | TC-3.6-01 – 04, TC-4.2-01, -02 |
| TL-1 (part) / NFR-2 / IN-R12 | TC-1.3-01 – 08, TC-2.3-01 – 07, TC-3.3-02, -03, -10, TC-3.7-01 |
| IN-R4 / OQ-7 (IC only) | TC-2.2-06, TC-3.8-05, TC-3.9-11 |
| IN-R7 / rule 4 / OQ-8 | TC-2.3-08, -09, TC-3.9-07 – 10, TC-4.5-05, TC-4.8-02 |
| IN-R8 / OQ-4 | TC-1.4-08 – 11, TC-3.9-01, -03, TC-4.1-06 |
| IN-R11 / rule 7 | TC-1.4-06, -17, TC-3.2-03, -05, TC-3.8-06, TC-3.9-06, TC-3.10-08, TC-3.11-07, TC-4.5-07 |
| IN-R13 (no-op) | TC-1.4-12, -13, TC-3.8-03, TC-3.10-03, TC-3.11-03, -04 |
| IN-R14 (lock) | TC-3.2-04, -05, TC-3.9-12, -13 |
| IN-R15 / OQ-6 | TC-3.2-06, TC-3.4-01, TC-3.5-12, TC-3.7-05, TC-4.8-06 |
| IN-R18 / C1 (check order) | TC-3.8-08, -09, TC-3.10-09 |
| OQ-2 (active) | TC-1.2-01, TC-3.4-10, TC-3.5-01, TC-3.6-01, TC-3.12-01 |
| OQ-5 (archive) | TC-1.5-07, TC-3.1-08 – 12, TC-3.3-07, TC-3.10-04, -05, TC-4.8-04 |
| AU-R15 (real CommanderCheck) | TC-2.2-09, TC-2.4-01 – 03 |
| NFR-1 | TC-3.1-04, TC-3.3-05, TC-3.6-04 |
| NFR-4 | TC-4.8-03, -07 |
| UC-10 (seed) | TC-3.13-01 – 03, TC-4.9-02 |

Every use case UC-1 – UC-10 has at least one `I` case and, where it has UI, at least one `C` or `E` case.

## Findings While Writing Tests (accepted 2026-12-03 with the recommended defaults)

These do not change any approved file. They make points in `spec.md` testable.

1. **Validation comes before `404`** (TC-3.8-08). `CONTEXT.md` C1 puts `400` before `404`, so a bad body on an unknown incident returns `400`. Tests follow C1.
2. **Numbers can have gaps** (TC-1.5-03, TC-3.3-09). Services are checked before the insert (plan §5.3), so `INVALID_SERVICE` uses no number, but any later failure in the declare transaction does. Allowed by spec UC-1 ("gaps allowed"); tests assert "higher", not "next".
3. **Renaming a service to a different case of its own name is allowed** (TC-3.1-07). The unique index is on `lower(name)` and it is the same row, so this is not a duplicate.

## Next Step

Approved. Implementation starts at T-1.1, one task per commit, each task done when its test cases pass.
