# modules/incidents/plan.md — Understand What's Broken: Architecture and Approach

Status: **APPROVED** (2026-12-03, product owner: every plan question answered with its recommended default)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (approved). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved). Builds on [`modules/auth/plan.md`](../auth/plan.md) (approved, Phase 0 Foundation).

---

## 1. Plan Decisions

The product owner accepted the recommended option for every question.

| # | Question | Options | Decision |
|---|----------|---------|----------|
| P1 | How is the readable number generated? | (a) Postgres sequence `incident_number_seq`, column default `nextval(...)`. (b) `MAX(seq) + 1` inside the transaction. (c) Prisma `autoincrement()` on a non-PK column | **(a)**. Concurrency-safe without locks, never reused, gaps allowed (spec UC-1). Named sequence matches spec §5.2 |
| P2 | Case-insensitive unique service name (IN-R17)? | (a) Unique index on `lower(name)` added by hand in the migration SQL. (b) `citext` column. (c) Check in code only | **(a)**. DB enforces it under races; no extension needed. `P2002` on that index → `409 SERVICE_NAME_TAKEN` |
| P3 | "Active first" list order (INC-7) cannot be expressed in Prisma `orderBy` | (a) Repository runs one raw SQL query (`Prisma.sql`) for the page of IDs + total, ordered by `CASE WHEN status IN (...) THEN 0 ELSE 1 END, created_at, seq`, then loads rows with Prisma. (b) Stored generated column `is_active`. (c) Sort in memory | **(a)**. One small, tested query; no schema trick Prisma does not model. (c) breaks pagination |
| P4 | How is the incident row locked (IN-R14)? | (a) `SELECT id FROM incidents WHERE id = $1 FOR UPDATE` via `tx.$queryRaw` in `incidentService.lockForUpdate`. (b) Serializable transactions with retry | **(a)**. Spec and contract C3 name this lock; other modules share it through `assertWritable`. No retries needed |
| P5 | Where do the early `timeline-postmortem` and `people` parts live? | (a) In their own module folders (spec I10, OQ-1), built as tasks of this module. (b) Inside `modules/incidents/` and moved later | **(a)**. Already decided by the spec; repeated here so tasks follow it |
| P6 | `UserSummary` for `declaredBy`, `commander` and timeline actors must include **deactivated** users. Auth only offers active-user lookups | (a) Add `userService.getSummariesByIds(ids): Map<id, UserSummary>` (includes inactive users) to `modules/auth/users.service.ts`, built as a task here. (b) Each module queries `User` itself | **(a)**. Keeps `User` access inside `auth` (`CONTEXT.md` §5). Additive, no behavior change for auth endpoints. Recorded in §11 |
| P7 | Web route for the detail page | (a) `/incidents/:number` (e.g. `/incidents/INC-0042`), fetched by `GET /incidents/:ref`; mutations use the UUID from the response. (b) `/incidents/:uuid` | **(a)**. Spec §9 route; readable URLs people paste in chat |
| P8 | Where is "duration" computed? | (a) Client, from `createdAt` / `resolvedAt` with a shared pure helper `incidentDuration(createdAt, resolvedAt, now)`. (b) Server field | **(a)**. Ticks live without refetching (spec §9.1); one helper for list and header |
| P9 | How do later modules plug into the detail page? | (a) Small slot registry in `features/incidents/slots.ts` (`registerIncidentSlot(name, Component)`, `<IncidentSlot name incident />`) plus `registerStatusChangeHook(fn)` for COM-4. (b) Hard-coded imports edited by each module | **(a)**. Later modules add one registration line and do not edit incidents components |
| P10 | Seed data shape (UC-10) | (a) 6 services (one archived) + 6 incidents, one per status plus an extra active SEV1, built through the same service functions with a fixed clock offset per incident, upserted by `title` marker so re-runs add nothing. (b) Raw inserts | **(a)**. Seeded timelines and IC rows match real ones; idempotent per `CONTEXT.md` §8 |

## 2. Approach Overview

Four phases, built in order. Each phase ends with passing tests. Auth Phase 0 (monorepo, API shell, event bus, test setup) must be done first.

| Phase | Builds | Why this order |
|-------|--------|----------------|
| **1 — Shared contract and data model** | Enums, Zod schemas, DTO types, pure domain functions, Prisma models + migration | Everything else imports these |
| **2 — Early parts of other modules** | `timeline-postmortem` early part (record, formatter, timeline endpoint, gate stub); `people` early part (`Participant`, `participantService`); auth `getSummariesByIds`; real `CommanderCheck` | Declare and every change need `record()` and `addInitialCommander` |
| **3 — Incidents backend** | Catalog, declare, read endpoints, severity, status, services, title/summary, `incidentService` ports, seed | Server is the authority (NFR-1) |
| **4 — Incidents frontend** | Hooks, dashboard, list, declare, detail page with slots, services admin, end-to-end | Uses the finished API |

## 3. Phase 1 — Shared Contract and Data Model

### 3.1 `packages/shared` additions

| File | Exports |
|------|---------|
| `src/incidents/enums.ts` | `Severity`, `IncidentStatus`, `IncidentRole` (`CONTEXT.md` §6.2), `ACTIVE_STATUSES`, `SEVERITY_META` (label + meaning from `REQUIREMENTS.md` §4.3, used as declare hints) |
| `src/incidents/domain.ts` | Pure, shared by API and web: `isActiveStatus`, `allowedNextStatuses`, `formatIncidentNumber`, `parseIncidentRef`, `incidentDuration` |
| `src/incidents/schemas.ts` | `declareIncidentSchema`, `changeSeveritySchema`, `changeStatusSchema`, `updateIncidentSchema` (at least one field), `replaceServicesSchema`, `incidentListQuerySchema`, `incidentRefSchema` (UUID or `INC-\d+`), `createServiceSchema`, `updateServiceSchema` (at least one field), `serviceListQuerySchema`, `noteSchema` (≤ 1000) |
| `src/incidents/types.ts` | `ServiceRef`, `ServiceDetail`, `IncidentSummary`, `IncidentDetail`, `IncidentViewer`, `IncidentStats` |
| `src/incidents/errors.ts` | `INVALID_SERVICE`, `INCIDENT_CLOSED`, `INVALID_TRANSITION`, `POSTMORTEM_REQUIRED`, `SERVICE_NAME_TAKEN` |
| `src/timeline/*` | `TimelineEntryType` (all 17 values, contract C4), `UserRef`, per-type `details` Zod schemas (discriminated union), `TimelineEntryView`, `formatTimelineEntry` (all types) |

Validation limits (spec §5): `title` 1–200, `summary` 1–5000 (both trimmed, line breaks kept), `serviceIds` 1–20 UUIDs with no duplicates, service `name` 1–100, `owningTeam` 1–100, `description` ≤ 1000. List filters accept repeated params (`?status=A&status=B`), normalized to arrays.

### 3.2 Prisma models

```prisma
enum Severity { SEV1 SEV2 SEV3 SEV4 }
enum IncidentStatus { INVESTIGATING IDENTIFIED MONITORING RESOLVED CLOSED }
enum IncidentRole { COMMANDER COMMS_LEAD RESPONDER OBSERVER }
enum TimelineEntryType { /* all 17 values from contract C4 */ }

model Service {
  id          String    @id @default(uuid()) @db.Uuid
  name        String                                   // unique on lower(name), see P2
  description String?
  owningTeam  String    @map("owning_team")
  isActive    Boolean   @default(true) @map("is_active")
  archivedAt  DateTime? @map("archived_at") @db.Timestamptz
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt   DateTime  @updatedAt @map("updated_at") @db.Timestamptz
  incidents   IncidentService[]
  @@map("services")
}

model Incident {
  id           String         @id @default(uuid()) @db.Uuid
  seq          Int            @unique @default(dbgenerated("nextval('incident_number_seq')"))
  title        String
  summary      String
  severity     Severity
  status       IncidentStatus @default(INVESTIGATING)
  declaredById String         @map("declared_by_id") @db.Uuid
  createdAt    DateTime       @default(now()) @map("created_at") @db.Timestamptz
  updatedAt    DateTime       @updatedAt @map("updated_at") @db.Timestamptz
  resolvedAt   DateTime?      @map("resolved_at") @db.Timestamptz
  closedAt     DateTime?      @map("closed_at") @db.Timestamptz
  declaredBy   User           @relation(fields: [declaredById], references: [id])
  services     IncidentService[]
  participants Participant[]
  timeline     TimelineEntry[]
  @@index([status, createdAt])
  @@index([severity])
  @@map("incidents")
}

model IncidentService {
  incidentId String   @map("incident_id") @db.Uuid
  serviceId  String   @map("service_id") @db.Uuid
  addedAt    DateTime @default(now()) @map("added_at") @db.Timestamptz
  incident   Incident @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  service    Service  @relation(fields: [serviceId], references: [id], onDelete: Restrict)
  @@id([incidentId, serviceId])
  @@index([serviceId])
  @@map("incident_services")
}

model Participant {                       // owned by people (early part)
  id         String       @id @default(uuid()) @db.Uuid
  incidentId String       @map("incident_id") @db.Uuid
  userId     String       @map("user_id") @db.Uuid
  role       IncidentRole
  createdAt  DateTime     @default(now()) @map("created_at") @db.Timestamptz
  incident   Incident     @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  user       User         @relation(fields: [userId], references: [id])
  @@unique([incidentId, userId])
  @@index([userId, role])
  @@map("participants")
}

model TimelineEntry {                     // owned by timeline-postmortem (early part)
  id         String            @id @default(uuid()) @db.Uuid
  seq        BigInt            @unique @default(autoincrement())
  incidentId String            @map("incident_id") @db.Uuid
  type       TimelineEntryType
  actorId    String?           @map("actor_id") @db.Uuid
  occurredAt DateTime          @map("occurred_at") @db.Timestamptz
  recordedAt DateTime          @default(now()) @map("recorded_at") @db.Timestamptz
  body       String?
  details    Json
  editedAt   DateTime?         @map("edited_at") @db.Timestamptz
  incident   Incident          @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  actor      User?             @relation(fields: [actorId], references: [id])
  @@index([incidentId, occurredAt])
  @@map("timeline_entries")
}
```

Hand-written SQL added to the generated migration:

```sql
CREATE SEQUENCE incident_number_seq START 1;            -- before the incidents table
CREATE UNIQUE INDEX services_name_lower_key ON services (lower(name));
CREATE UNIQUE INDEX participants_one_commander ON participants (incident_id) WHERE role = 'COMMANDER';
```

No `onDelete: Cascade` anywhere: incidents are never deleted (spec §14) and services are archived, never deleted (OQ-5).

### 3.3 Pure domain functions (`incidents.domain.ts` + shared)

| Function | Where | Notes |
|----------|-------|-------|
| `checkStatusTransition(from, to)` | API | `from === CLOSED` → `INCIDENT_CLOSED`; otherwise table lookup; returns `isRegression` |
| `allowedNextStatuses(from)` | shared | `INVESTIGATING: [IDENTIFIED]`, `IDENTIFIED: [MONITORING]`, `MONITORING: [RESOLVED, IDENTIFIED]`, `RESOLVED: [CLOSED, MONITORING]`, `CLOSED: []` |
| `statusTimestamps(from, to, now, current)` | API | `to = RESOLVED` → `resolvedAt = now`; `RESOLVED → MONITORING` → `resolvedAt = null`; `to = CLOSED` → `closedAt = now`; else unchanged |
| `isActiveStatus(status)` | shared | `ACTIVE_STATUSES.includes(status)` |
| `diffServices(currentIds, nextIds)` | API | `{ added, removed }`, order-insensitive; both empty = no-op |
| `formatIncidentNumber(seq)` / `parseIncidentRef(ref)` | shared | `42 → "INC-0042"`, `10000 → "INC-10000"`; parse accepts any case, optional leading zeros, returns `{ kind: 'uuid', id } \| { kind: 'number', seq } \| null` |
| `viewerPermissions(role, status)` | API | `CLOSED` → all `false`, `allowedNextStatuses: []`. `COMMANDER` → all `true`. `RESPONDER` → only `canEdit`. Others / `null` → all `false` |
| `diffDetails(current, input)` | API | Only fields whose trimmed value differs; empty = no-op (IN-R13) |
| `incidentDuration(createdAt, resolvedAt, now)` | shared | Milliseconds; uses `now` while unresolved (OQ-4) |

## 4. Phase 2 — Early Parts of Other Modules

### 4.1 `timeline-postmortem` early part (`apps/api/src/modules/timeline-postmortem/`)

| File | Contents |
|------|----------|
| `timeline.repository.ts` | `insert(tx, row)`, `listByIncident(incidentId, { order, page, pageSize })` ordered by `occurred_at, recorded_at, seq` (TP-R9), reversed for `desc` |
| `timeline.service.ts` | `timelineService.record(tx, input)`: refuses `NOTE`, validates `details` with the shared schema for `type`, sets `occurredAt` (default = now from the injected clock), inserts, maps to `TimelineEntryView`, queues `timeline.entry-created { incidentId, actorId, occurredAt, entryId, type }` on the transaction's after-commit queue. `timelineService.list(...)` for the endpoint |
| `timeline.routes.ts` / `timeline.controller.ts` | `GET /incidents/:id/timeline?order=&page=&pageSize=`. `404` if the incident is unknown (via `incidentService.getIncidentOrThrow`) |
| `postmortem-gate.ts` | Stub `postmortemGate.canClose(tx, { incidentId, severity })`: SEV1/SEV2 → `{ ok: false, code: 'POSTMORTEM_REQUIRED', details: { severity, postmortemStatus: null } }`; SEV3/SEV4 → `{ ok: true }` |

Actor names in `TimelineEntryView.actor` come from `userService.getSummariesByIds` (one batch per page).

### 4.2 `people` early part (`apps/api/src/modules/people/`)

| Function | Behavior |
|----------|----------|
| `addInitialCommander(tx, incidentId, userId)` | Insert `COMMANDER` row. No timeline entry, no event |
| `getRole(incidentId, userId, { tx? })` | Role or `null`. Never throws for "not a participant" |
| `requireIncidentRole(incidentId, userId, roles[], { tx? })` | `403 FORBIDDEN` `details { requiredRoles, actualRole }`. No Admin bypass, no status check |
| `getCommander(incidentId)` | `UserSummary` (inactive users included) |
| `getCommanders(incidentIds[])` | `Map<incidentId, UserSummary>` in one query + one user batch |
| `listOpenIncidentsCommandedBy(userId)` | `[{ id, number }]` for non-`CLOSED` incidents where the user is `COMMANDER` |

`app.ts` wiring: `createApp` now receives `{ listOpenIncidentsCommandedBy }` from `participantService` as the real `CommanderCheck` (spec §13 item 3; auth plan §4.7). Tests that need a stub still pass one in.

### 4.3 Auth addition (P6)

`userService.getSummariesByIds(ids: string[]): Promise<Map<string, UserSummary>>` in `modules/auth/users.service.ts`. Returns active **and** inactive users (history must show names). Not exposed over HTTP.

## 5. Phase 3 — Incidents Backend

### 5.1 File layout

```
apps/api/src/modules/incidents/
├── incidents.routes.ts        # /incidents/*
├── incidents.controller.ts
├── incidents.service.ts       # declare, changeSeverity, changeStatus, replaceServices, updateDetails,
│                              # list, getDetail, stats + ports in 5.5
├── incidents.repository.ts    # Prisma + the raw list query (P3), lock query (P4)
├── incidents.domain.ts        # 3.3 functions
├── incidents.mapper.ts        # rows -> IncidentSummary / IncidentDetail
├── services.routes.ts         # /services/*
├── services.controller.ts
├── services.service.ts        # catalog: list, create, update, archive, restore, findActiveByIds
├── services.repository.ts
└── __tests__/
```

### 5.2 Write flow (every change, IN-R12, IN-R14, IN-R18)

```
controller: validate params/body (400)
service: runInTransaction(async (tx, afterCommit) => {
  1. incident = incidentService.lockForUpdate(tx, id)         // 404
  2. participantService.requireIncidentRole(id, user, roles, { tx })   // 403
  3. if incident.status === CLOSED -> 409 INCIDENT_CLOSED
  4. domain check (transition / diff)                         // 409 or no-op
  5. DB checks that need data (INVALID_SERVICE, gate)          // 400 / 409
  6. update row(s); timelineService.record(tx, ...)
  7. afterCommit.push(domain event)
})
return getDetail(id, user)
```

- No-op (IN-R13): return after step 4 with no write, no entry, no event. Response is still `200 IncidentDetail`.
- The lock comes before the role check so the `404 → 403` order holds and the role is read under the lock.
- One `info` log per severity / status change: `{ event: 'incident.severity-changed' | 'incident.status-changed', actorId, incidentId }`. Summaries and titles are never logged.

### 5.3 Flows

**Declare (UC-1)**
1. Validate body (shared schema; 1–20 distinct UUIDs).
2. In one transaction: `servicesService.findActiveByIds(tx, ids)`; any missing or archived → `400 INVALID_SERVICE { serviceIds: [bad ids] }`.
3. Insert `Incident` (sequence assigns `seq`), insert `IncidentService` rows, `addInitialCommander(tx, id, userId)`.
4. `record(INCIDENT_DECLARED, { title, severity, status, summary, services: ServiceRef[], commander: UserRef })`.
5. After commit: `incident.declared { incidentId, actorId, occurredAt, number, severity, status }`.
6. Return `201 IncidentDetail`.

**Change severity (UC-2):** roles `[COMMANDER]`. Same value → no-op. Else update + `SEVERITY_CHANGED { from, to, note? }` + `incident.severity-changed`.

**Change status (UC-3):** roles `[COMMANDER]`. `checkStatusTransition` → `409 INVALID_TRANSITION { from, to, allowed }`. For `RESOLVED → CLOSED`, call `postmortemGate.canClose(tx, { incidentId, severity: incident.severity })` (severity read under the lock); `ok: false` → `409 POSTMORTEM_REQUIRED` with the gate's `details`, rolled back. Apply `statusTimestamps`, update, `STATUS_CHANGED { from, to, isRegression, note? }`, `incident.status-changed`.

**Replace services (UC-4):** roles `[COMMANDER, RESPONDER]`. `diffServices`; empty → no-op. Every **added** ID must be active (`INVALID_SERVICE`); kept archived IDs are fine. Delete removed links, insert added. `SERVICES_CHANGED { added, removed }` with `{ id, name }` snapshots. `incident.details-updated { fields: ['services'] }`.

**Update title / summary (UC-5):** roles `[COMMANDER, RESPONDER]`. `diffDetails`; empty → no-op. `INCIDENT_DETAILS_CHANGED { changes }`. `incident.details-updated { fields }`.

**List (UC-6):** raw query (P3) with filters `status IN`, `severity IN`, `EXISTS (incident_services WHERE service_id IN ...)`, `LIMIT/OFFSET`, plus `COUNT(*)`. Then Prisma loads the page with services, `getCommanders(ids)` fills `commander`. Order is kept from the ID list.

**Detail (UC-7):** `parseIncidentRef` (invalid → `400`), load by id or seq (`404`), `getCommander`, `getSummariesByIds([declaredById])`, `getRole` → `viewerPermissions`.

**Stats (UC-8):** `groupBy severity WHERE status IN ACTIVE_STATUSES` + `count WHERE status = RESOLVED`. Missing severities filled with `0`.

**Catalog (UC-9):** `requireAdmin` on writes. Create / update catch `P2002` on `services_name_lower_key` → `409 SERVICE_NAME_TAKEN`. Archive / restore are idempotent updates. `GET /services` filters `ACTIVE | ARCHIVED | ALL`, `q` by `ILIKE` on name, ordered by `lower(name)`.

### 5.4 Routes

As spec §8. Route registration order matters: `GET /incidents/stats` is registered **before** `GET /incidents/:ref`. Mutation params are validated as UUIDs (`400` otherwise).

### 5.5 `incidentService` ports (contract C3)

| Function | Implementation |
|----------|----------------|
| `getIncidentOrThrow(id, { tx? })` | `findUnique`, map `seq` → `number`; `404` |
| `lockForUpdate(tx, id)` | `SELECT id FROM incidents WHERE id = $1 FOR UPDATE`, then load; `404` |
| `assertWritable(tx, id)` | `lockForUpdate` + `409 INCIDENT_CLOSED` |
| `canView(userId, id)` | `'OK'` if it exists, else `'NOT_FOUND'` (OQ-6) |
| `listForStatusView({ section, resolvedSince?, page, pageSize })` | `ACTIVE`: active statuses, `createdAt desc`. `RECENTLY_RESOLVED`: `status = RESOLVED AND resolved_at >= resolvedSince`, `resolvedAt desc`. Items carry `services: [{ id, name }]` |

### 5.6 Seed (UC-10, P10)

`prisma/seed.ts` gets an `incidents` step after the users step:
- Services (upsert by name): `Checkout API`, `Payments Gateway`, `Auth Service`, `Search`, `Notifications`, `Legacy Reports` (archived).
- Incidents, each found by exact title before creating (re-runs skip): one per status (`INVESTIGATING` SEV1, `IDENTIFIED` SEV2, `MONITORING` SEV3, `RESOLVED` SEV2, `CLOSED` SEV4) plus an extra active SEV1. Built by calling the service functions as the seeded Admin / demo Members, with an injected clock that steps back in time, so IC rows and timelines match real ones. The `CLOSED` one is SEV4 so the gate stub allows it.

## 6. Phase 4 — Incidents Frontend

### 6.1 Feature folders

```
apps/web/src/features/
├── incidents/
│   ├── api.ts                    # typed calls through lib/api.ts
│   ├── hooks/                    # useIncidents, useIncident, useIncidentStats, useDeclareIncident,
│   │                             # useChangeSeverity, useChangeStatus, useReplaceServices, useUpdateIncident
│   ├── DashboardPage.tsx         # route "/"
│   ├── IncidentListPage.tsx      # filters + sort in URL query
│   ├── DeclareIncidentPage.tsx
│   ├── detail/IncidentDetailPage.tsx, IncidentHeader.tsx, SeverityControl.tsx,
│   │          StatusControl.tsx, CloseConfirmDialog.tsx, SummaryPanel.tsx,
│   │          ServicesPanel.tsx, EditServicesDialog.tsx
│   ├── components/SeverityBadge.tsx, StatusBadge.tsx, Duration.tsx, ServicePicker.tsx
│   └── slots.ts                  # registerIncidentSlot, IncidentSlot, registerStatusChangeHook (P9)
├── services/ServicesAdminPage.tsx, ServiceFormDialog.tsx, useServices.ts
└── timeline/TimelineList.tsx, useTimeline.ts   # basic read-only list (timeline-postmortem early part)
```

### 6.2 Query keys and cache (contract C6)

| Hook | Key | Invalidated by |
|------|-----|----------------|
| `useIncidents(filters)` | `['incidents','list',filters]` | Declare, every mutation |
| `useIncident(ref)` | `['incidents','detail',ref]` | Every mutation on that incident (response is written into the cache) |
| `useTimeline(id, order)` | `['incidents','detail',id,'timeline', { order }]` | Every mutation on that incident |
| `useIncidentStats()` | `['dashboard']` | Declare, severity and status changes |

The detail key uses the `ref` from the URL; after a mutation the hook writes the returned `IncidentDetail` under both `ref` and `id`, so `realtime` can invalidate by `id` later.

### 6.3 UI behavior

- Declare page: React Hook Form + `declareIncidentSchema`; severity radio list with `SEVERITY_META` hints; searchable `ServicePicker` over `GET /services?status=ACTIVE`; submit disabled while pending; navigate to `/incidents/INC-xxxx` on success; empty-catalog message (Admins get a link to `/admin/services`). Target: declare in under 30 s (NFR-4).
- Detail header: controls shown only when `viewer.canChange*`; status menu lists `viewer.allowedNextStatuses`; Close opens `CloseConfirmDialog`; `INVALID_TRANSITION`, `POSTMORTEM_REQUIRED` (link to postmortem slot route), `INCIDENT_CLOSED` shown as toasts with refetch; "Closed, read-only" banner.
- Slots `people` (fallback: shows `commander` only), `actions`, `updates`, `postmortem` render nothing until registered; `timeline` defaults to `TimelineList`.
- Error code → message map in `features/incidents/errors.ts`.
- App shell nav: Dashboard, Incidents; Services for Admins only.
- Layout tested at 1280 px and 768 px (NFR-4).

## 7. Testing Approach

Detailed cases go in `testcases.md`.

| Level | What |
|-------|------|
| Unit | Every 3.3 function; all 25 status pairs of `checkStatusTransition` (NFR-5); shared schemas; `formatTimelineEntry` for all 17 types; gate stub |
| Integration (Supertest) | Every endpoint and every UC acceptance criterion; check order (C1); no-op rules; one timeline entry + one event per change; rollback on failure; concurrency (parallel declares, parallel status changes); `incidentService` ports; seed idempotence |
| Frontend | Hooks, declare form, list filters in URL, header controls by `viewer`, close dialog, services admin errors |
| End-to-end | Declare → move through statuses → close SEV3; SEV1 close refused; Admin archives a service and it disappears from the declare picker |

Event assertions use a bus spy; time uses the injected `clock`. Concurrency tests open two transactions with real Postgres.

## 8. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Raw SQL for list order (P3) | Correct pagination with active-first | One query outside Prisma's type checks; covered by integration tests |
| Hand-written SQL in migration (P1, P2, one-commander index) | DB enforces invariants | Must be kept when regenerating migrations; documented in the migration header |
| Row lock per write (P4) | Simple serialization, matches other modules | Writes on one incident queue; fine at demo scale (NFR-3) |
| Early parts of 2 other modules built here | No data migration later, one source of truth | This module's task list is longer; ownership marked by folder |
| Gate stub refuses SEV1/SEV2 close | Rule 4 always holds | Demo of a full SEV1 close waits for `timeline-postmortem` |
| Re-fetch after mutation until `realtime` | Correct, simple | Other viewers see changes only on refetch/focus until `realtime` ships |

## 9. Operations Notes (for `operations.md`, Phase 3)

- New logs: `incident.severity-changed`, `incident.status-changed` (`info`), catalog admin actions (`info`).
- Useful alerts later: rate of `5xx` on `/incidents/*`; lock wait time on `incidents` rows.
- Migration contains hand-written SQL (P1, P2): deployment must run `prisma migrate deploy`, never `db push`.

## 10. Requirement Coverage

| Requirement | Plan section |
|-------------|--------------|
| INC-1, INC-2, INC-3 | 3.2, 5.3 Declare |
| INC-4 | 5.2, 5.3 Change severity |
| INC-5, NFR-5 | 3.3, 5.3 Change status |
| INC-6 | 5.3 Replace services, Update title / summary |
| INC-7 | P3, 5.3 List, 6.3 |
| INC-8 | 5.3 Detail, 6.1, 6.3 |
| INC-9 | P2, 5.3 Catalog, 6.1 |
| INC-10 | 5.3 Stats, 6.1 |
| TL-1 (part) | 4.1, 5.3 |
| NFR-2 | 5.2 |
| NFR-4 | 6.3 |

## 11. Changes to Approved Files

Accepted by the product owner with the recommended defaults on 2026-12-03.

1. **`modules/auth` (additive, P6):** new internal function `userService.getSummariesByIds(ids)` in `users.service.ts`, returning active and inactive users. Built by task T-2.1 of this module. No endpoint, no change to auth behavior or tests. `modules/auth/spec.md` and `plan.md` are not edited; this entry is the record.
2. No other approved file changes. The `CommanderCheck` timing (auth plan §4.7) and the timeline `note?` field (timeline-postmortem spec §4.1) were already applied with the spec.

## 12. Next Step

Approved. Next: `modules/incidents/tasks.md`.
