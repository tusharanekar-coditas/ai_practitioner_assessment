# modules/incidents/tasks.md — Understand What's Broken: Work Items

Status: **APPROVED** (2026-12-03, product owner: recommended defaults accepted)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md) (approved). Requirements: [`spec.md`](./spec.md) (approved). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- **Prerequisite:** `modules/auth/tasks.md` is fully done (Phase 0 foundation, auth backend and frontend).
- Task IDs are scoped to this module. One task = one commit: `<type>(<scope>): <task title> [T-x.y]`. Scope is the module that owns the folder touched: `incidents`, or `timeline-postmortem` / `people` / `auth` for the early parts.
- **Done when** lists what must be true. The matching test cases are in `testcases.md` and must pass before the task is done.
- Keep changes inside the task's files. If a task needs a change outside its scope, stop and raise it.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| 1 — Shared contract and data model | T-1.1 – T-1.5 | Enums, schemas, pure rules and DB tables exist and are tested |
| 2 — Early parts of other modules | T-2.1 – T-2.4 | `record()`, gate stub, `participantService`, user lookup, real `CommanderCheck` |
| 3 — Incidents backend | T-3.1 – T-3.13 | Every endpoint in spec §8 works and is tested; seed data |
| 4 — Incidents frontend | T-4.1 – T-4.9 | Dashboard, list, declare, detail, services admin, end-to-end journeys |

---

## Phase 1 — Shared Contract and Data Model (plan §3)

### [x] T-1.1 Shared incident enums, schemas, types and error codes
- **Depends on:** auth T-0.2
- **Files:** `packages/shared/src/incidents/{enums.ts,schemas.ts,types.ts,errors.ts,index.ts}`, `packages/shared/src/index.ts`
- **Do:** `Severity`, `IncidentStatus`, `IncidentRole`, `ACTIVE_STATUSES`, `SEVERITY_META`; all schemas in plan §3.1 with the spec §5 limits (trim, line breaks kept, 1–20 distinct service UUIDs, at-least-one-field rules, repeated query params normalized to arrays, `incidentRefSchema`); `ServiceRef`, `ServiceDetail`, `IncidentSummary`, `IncidentDetail`, `IncidentViewer`, `IncidentStats`; the five error codes of spec §8.1.
- **Covers:** INC-1, INC-6, INC-7, INC-9, spec §5, §8
- **Done when:** schema unit tests pass (boundaries, duplicates, empty bodies, multi-value filters).
- **Commit:** `feat(incidents): add shared incident schemas and types [T-1.1]`

### [x] T-1.2 Shared incident helpers
- **Depends on:** T-1.1
- **Files:** `packages/shared/src/incidents/domain.ts`
- **Do:** `isActiveStatus`, `allowedNextStatuses`, `formatIncidentNumber`, `parseIncidentRef`, `incidentDuration` (plan §3.3).
- **Covers:** INC-3, INC-5, INC-7, OQ-2, OQ-4, I8
- **Done when:** unit tests pass for every status and number format edge (0-padding, ≥ 10000, case, leading zeros, junk input).
- **Commit:** `feat(incidents): add shared incident helpers [T-1.2]`

### [x] T-1.3 Shared timeline contract
- **Depends on:** T-1.1
- **Files:** `packages/shared/src/timeline/{enums.ts,details.ts,types.ts,format.ts,index.ts}`
- **Do:** `TimelineEntryType` with all 17 values (contract C4); `UserRef`, `ServiceRef` snapshots; per-type `details` Zod schemas as a discriminated union (timeline-postmortem spec §4.1, incl. `note?` ≤ 1000 on severity/status); `TimelineEntryView`; `formatTimelineEntry` for every type.
- **Covers:** TL-1 (part), timeline-postmortem spec §9.3
- **Done when:** unit tests pass: each type's schema accepts a valid `details` and rejects a wrong one; formatter gives the expected text for every type.
- **Commit:** `feat(timeline-postmortem): add shared timeline contract [T-1.3]`

### [x] T-1.4 Incident domain rules
- **Depends on:** T-1.2
- **Files:** `apps/api/src/modules/incidents/incidents.domain.ts`
- **Do:** `checkStatusTransition`, `statusTimestamps`, `diffServices`, `diffDetails`, `viewerPermissions` (plan §3.3).
- **Covers:** INC-5, NFR-5, IN-R6, IN-R8, IN-R9, IN-R11, IN-R13
- **Done when:** domain unit tests pass, all 25 status pairs covered, 100% branch coverage of this file.
- **Commit:** `feat(incidents): add incident domain rules [T-1.4]`

### [x] T-1.5 Data model and migration
- **Depends on:** auth T-1.1, T-1.3
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*`, `apps/api/test/helpers/db.ts`
- **Do:** enums `Severity`, `IncidentStatus`, `IncidentRole`, `TimelineEntryType`; models `Service`, `Incident`, `IncidentService`, `Participant`, `TimelineEntry` exactly as plan §3.2; hand-written SQL for `incident_number_seq`, `services_name_lower_key`, `participants_one_commander` with a header comment saying it must be kept; add the new tables to the test `truncate` helper (restart the sequence in tests).
- **Covers:** spec §5, INC-3, IN-R17, I8
- **Done when:** `npm run db:migrate` applies cleanly to an empty DB; DB-level tests for sequence, unique name, one-commander index pass.
- **Commit:** `feat(incidents): add incidents data model and migration [T-1.5]`

---

## Phase 2 — Early Parts of Other Modules (plan §4)

### [x] T-2.1 User summaries by IDs (auth addition)
- **Depends on:** auth T-1.11
- **Files:** `apps/api/src/modules/auth/users.service.ts`, `apps/api/src/modules/auth/users.repository.ts`
- **Do:** `userService.getSummariesByIds(ids)` → `Map<id, UserSummary>`, active and inactive users, one query, empty input → empty map (plan P6, §11 item 1).
- **Covers:** spec §11.2
- **Done when:** integration tests pass (inactive included, unknown IDs absent, no query for empty input).
- **Commit:** `feat(auth): add user summaries lookup by ids [T-2.1]`

### [x] T-2.2 People early part
- **Depends on:** T-1.5, T-2.1
- **Files:** `apps/api/src/modules/people/{participants.service.ts,participants.repository.ts,index.ts}`
- **Do:** `addInitialCommander`, `getRole`, `requireIncidentRole`, `getCommander`, `getCommanders`, `listOpenIncidentsCommandedBy` (plan §4.2). `tx` first where taken.
- **Covers:** INC-2, OQ-1, OQ-7, people spec §9.3 (early)
- **Done when:** integration tests pass, including `403` details, no Admin bypass, one-commander index, batch without N+1 (query count spy).
- **Commit:** `feat(people): add early participant service [T-2.2]`

### [x] T-2.3 Timeline record service and close-gate stub
- **Depends on:** T-1.3, T-1.5, T-2.1
- **Files:** `apps/api/src/modules/timeline-postmortem/{timeline.service.ts,timeline.repository.ts,postmortem-gate.ts,index.ts}`
- **Do:** `timelineService.record(tx, input)` (refuse `NOTE`, validate `details`, default `occurredAt` from clock, insert, return `TimelineEntryView`, queue `timeline.entry-created` after commit); `timelineService.list(...)` with TP-R9 order; `postmortemGate.canClose` stub (plan §4.1).
- **Covers:** TL-1 (part), IN-R7, IN-R12, OQ-8
- **Done when:** integration tests pass: event only after commit, nothing on rollback, invalid `details` rejected, ordering ties broken by `seq`; gate stub unit tests pass.
- **Commit:** `feat(timeline-postmortem): add early timeline record service and close gate stub [T-2.3]`

### [x] T-2.4 Real `CommanderCheck`
- **Depends on:** T-2.2
- **Files:** `apps/api/src/app.ts`, `apps/api/src/server.ts`, `apps/api/test/helpers/app.ts`
- **Do:** pass `participantService.listOpenIncidentsCommandedBy` into `createApp` as the `CommanderCheck` (spec §13 item 3). `createTestApp` uses the real one by default, a stub when given.
- **Covers:** AU-R15
- **Done when:** deactivating a user who is IC of an open incident returns `409 USER_IS_COMMANDER` with its number; IC of only a `CLOSED` incident can be deactivated.
- **Commit:** `feat(people): wire real commander check into auth [T-2.4]`

---

## Phase 3 — Incidents Backend (plan §5)

### [x] T-3.1 Service catalog backend
- **Depends on:** T-1.5
- **Files:** `apps/api/src/modules/incidents/{services.routes.ts,services.controller.ts,services.service.ts,services.repository.ts}`, `apps/api/src/app.ts`, `apps/api/test/helpers/services.ts`
- **Do:** `GET /services`, `POST /services`, `PATCH /services/:id`, `POST /services/:id/archive`, `/restore` (plan §5.3 Catalog); `P2002` → `409 SERVICE_NAME_TAKEN`; `servicesService.findActiveByIds(tx, ids)`; admin action logs; test helper `createService({ name, isActive })`.
- **Covers:** INC-9, IN-R16, IN-R17, UC-9, OQ-5
- **Done when:** UC-9 tests pass.
- **Commit:** `feat(incidents): add service catalog endpoints [T-3.1]`

### [x] T-3.2 `incidentService` ports
- **Depends on:** T-1.5
- **Files:** `apps/api/src/modules/incidents/{incidents.service.ts,incidents.repository.ts,incidents.mapper.ts}`, `apps/api/test/helpers/incidents.ts`
- **Do:** `getIncidentOrThrow`, `lockForUpdate` (`FOR UPDATE`), `assertWritable`, `canView` (plan §5.5); test helper `insertIncident({ status, severity, commanderId, serviceIds })` writing rows directly.
- **Covers:** contract C3, IN-R11, IN-R14
- **Done when:** port tests pass, including a second transaction blocking on the lock until the first commits.
- **Commit:** `feat(incidents): add incident service ports [T-3.2]`

### [x] T-3.3 Declare an incident
- **Depends on:** T-2.2, T-2.3, T-3.1, T-3.2, T-1.4
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts,incidents.repository.ts}`, `apps/api/src/app.ts`, `apps/api/test/helpers/incidents.ts`
- **Do:** `POST /incidents` per plan §5.3 Declare; `INVALID_SERVICE` with bad IDs; `incident.declared` after commit; test helper `declareAs(user, overrides)`.
- **Covers:** INC-1, INC-2, INC-3, IN-R1, IN-R2, IN-R3, IN-R12, UC-1, NFR-2
- **Done when:** UC-1 tests pass, including parallel declares get distinct numbers and a forced failure leaves nothing behind.
- **Commit:** `feat(incidents): add declare incident endpoint [T-3.3]`

### [x] T-3.4 Incident detail
- **Depends on:** T-3.3
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts,incidents.mapper.ts}`
- **Do:** `GET /incidents/:ref` (UUID or `INC-n`), `viewer` from `getRole` + `viewerPermissions`, `declaredBy` and `commander` via batch lookups.
- **Covers:** INC-8, IN-R15, UC-7, OQ-6
- **Done when:** UC-7 detail tests pass.
- **Commit:** `feat(incidents): add incident detail endpoint [T-3.4]`

### [x] T-3.5 Incident list
- **Depends on:** T-3.4
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts,incidents.repository.ts}`
- **Do:** `GET /incidents` with the raw active-first query (plan P3), filters, sort, pagination, `getCommanders` batch.
- **Covers:** INC-7, UC-6, OQ-2
- **Done when:** UC-6 tests pass, including ordering across pages and archived-service filter.
- **Commit:** `feat(incidents): add incident list endpoint [T-3.5]`

### [x] T-3.6 Dashboard stats
- **Depends on:** T-3.3
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts,incidents.repository.ts}`
- **Do:** `GET /incidents/stats`, registered before `/:ref` (plan §5.4).
- **Covers:** INC-10, UC-8
- **Done when:** UC-8 tests pass.
- **Commit:** `feat(incidents): add dashboard stats endpoint [T-3.6]`

### [x] T-3.7 Timeline read endpoint
- **Depends on:** T-2.3, T-3.3
- **Files:** `apps/api/src/modules/timeline-postmortem/{timeline.routes.ts,timeline.controller.ts}`, `apps/api/src/app.ts`
- **Do:** `GET /incidents/:id/timeline?order=&page=&pageSize=` (plan §4.1).
- **Covers:** UC-7 (timeline), TL-4 (early)
- **Done when:** timeline endpoint tests pass.
- **Commit:** `feat(timeline-postmortem): add read-only timeline endpoint [T-3.7]`

### [x] T-3.8 Change severity
- **Depends on:** T-3.4
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts}`
- **Do:** `POST /incidents/:id/severity` with the plan §5.2 write flow; no-op on same value; `info` log.
- **Covers:** INC-4, IN-R4, IN-R5, IN-R11, IN-R12, IN-R13, IN-R14, IN-R18, UC-2, OQ-7
- **Done when:** UC-2 tests pass, including check order.
- **Commit:** `feat(incidents): add change severity endpoint [T-3.8]`

### [x] T-3.9 Change status
- **Depends on:** T-3.8
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts}`
- **Do:** `POST /incidents/:id/status`; `checkStatusTransition`, `statusTimestamps`, close gate inside the transaction with the locked severity; `info` log.
- **Covers:** INC-5, IN-R6, IN-R7, IN-R8, IN-R14, UC-3, OQ-4, OQ-8, rule 4
- **Done when:** UC-3 tests pass, including the full lifecycle, regression timestamps, gate refusal and the concurrent-change race.
- **Commit:** `feat(incidents): add change status endpoint with close gate [T-3.9]`

### [x] T-3.10 Replace affected services
- **Depends on:** T-3.8
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts,incidents.repository.ts}`
- **Do:** `PUT /incidents/:id/services` per plan §5.3; added must be active, kept archived allowed.
- **Covers:** INC-6, IN-R9, IN-R10, IN-R13, UC-4
- **Done when:** UC-4 tests pass.
- **Commit:** `feat(incidents): add replace services endpoint [T-3.10]`

### [x] T-3.11 Edit title and summary
- **Depends on:** T-3.8
- **Files:** `apps/api/src/modules/incidents/{incidents.routes.ts,incidents.controller.ts,incidents.service.ts}`
- **Do:** `PATCH /incidents/:id` per plan §5.3; `INCIDENT_DETAILS_CHANGED` with only changed fields.
- **Covers:** INC-6, IN-R9, IN-R13, UC-5, OQ-3
- **Done when:** UC-5 tests pass.
- **Commit:** `feat(incidents): add edit title and summary endpoint [T-3.11]`

### [x] T-3.12 Status-view port
- **Depends on:** T-3.9
- **Files:** `apps/api/src/modules/incidents/{incidents.service.ts,incidents.repository.ts}`
- **Do:** `incidentService.listForStatusView({ section, resolvedSince?, page, pageSize })` (plan §5.5).
- **Covers:** contract C3, COM-3 (provided interface)
- **Done when:** port tests pass for both sections.
- **Commit:** `feat(incidents): add status view port [T-3.12]`

### [x] T-3.13 Seed data
- **Depends on:** T-3.9, T-3.10, auth T-1.12
- **Files:** `apps/api/prisma/seed.ts`, `apps/api/prisma/seed/incidents.ts`
- **Do:** plan §5.6: 6 services (1 archived), 6 incidents across all statuses, built through the service functions with a stepped clock, skip existing by title.
- **Covers:** UC-10, CONTEXT §8
- **Done when:** seed twice leaves 6 services and 6 incidents, each with exactly one `COMMANDER` and a timeline matching its status history; backend coverage ≥ 80% on `src/modules/**`.
- **Commit:** `feat(incidents): add incidents seed data [T-3.13]`

---

## Phase 4 — Incidents Frontend (plan §6)

### [x] T-4.1 Incident hooks, slot registry and shared components
- **Depends on:** T-3.11, auth T-2.1
- **Files:** `apps/web/src/features/incidents/{api.ts,hooks/*,slots.ts,errors.ts}`, `apps/web/src/features/incidents/components/{SeverityBadge.tsx,StatusBadge.tsx,Duration.tsx,ServicePicker.tsx}`, `apps/web/src/features/services/useServices.ts`, `apps/web/src/features/timeline/useTimeline.ts`
- **Do:** typed API calls; all hooks with the plan §6.2 keys and invalidations; `registerIncidentSlot` / `IncidentSlot` / `registerStatusChangeHook`; error-code → message map; badges; live `Duration`; searchable `ServicePicker`.
- **Covers:** contract C6, spec §9.1, P8, P9
- **Done when:** hook and component tests pass.
- **Commit:** `feat(incidents): add incident hooks, slots and shared components [T-4.1]`

### [x] T-4.2 Dashboard and navigation
- **Depends on:** T-4.1
- **Files:** `apps/web/src/features/incidents/DashboardPage.tsx`, `apps/web/src/app/{router.tsx,layout.tsx}`
- **Do:** count tiles SEV1–SEV4 + "Resolved, awaiting close"; active incidents list; "Declare incident" button; nav links Dashboard, Incidents, Services (Admins only); `/` now renders the dashboard.
- **Covers:** INC-10, spec §9
- **Done when:** component tests pass.
- **Commit:** `feat(incidents): add dashboard page and navigation [T-4.2]`

### [ ] T-4.3 Incident list page
- **Depends on:** T-4.1
- **Files:** `apps/web/src/features/incidents/IncidentListPage.tsx`, `apps/web/src/app/router.tsx`
- **Do:** table (number, title, severity, status, services, IC, created local time, duration); filters + sort in URL query; pagination.
- **Covers:** INC-7, NFR-6
- **Done when:** component tests pass.
- **Commit:** `feat(incidents): add incident list page [T-4.3]`

### [ ] T-4.4 Declare incident page
- **Depends on:** T-4.1
- **Files:** `apps/web/src/features/incidents/DeclareIncidentPage.tsx`, `apps/web/src/app/router.tsx`
- **Do:** one-screen form per plan §6.3; navigate to the new incident; empty-catalog message.
- **Covers:** INC-1, NFR-4
- **Done when:** component tests pass.
- **Commit:** `feat(incidents): add declare incident page [T-4.4]`

### [ ] T-4.5 Detail page: header and lifecycle controls
- **Depends on:** T-4.1
- **Files:** `apps/web/src/features/incidents/detail/{IncidentDetailPage.tsx,IncidentHeader.tsx,SeverityControl.tsx,StatusControl.tsx,CloseConfirmDialog.tsx}`, `apps/web/src/app/router.tsx`
- **Do:** route `/incidents/:number`; header per spec §9.1; controls by `viewer`; close confirm; error toasts + refetch; read-only banner; slot layout (people fallback shows IC).
- **Covers:** INC-4, INC-5, INC-8, spec §9.1
- **Done when:** component tests pass.
- **Commit:** `feat(incidents): add incident detail header and lifecycle controls [T-4.5]`

### [ ] T-4.6 Detail page: summary, services and timeline
- **Depends on:** T-4.5, T-3.7
- **Files:** `apps/web/src/features/incidents/detail/{SummaryPanel.tsx,ServicesPanel.tsx,EditServicesDialog.tsx}`, `apps/web/src/features/timeline/TimelineList.tsx`
- **Do:** inline title/summary edit when `canEdit`; services panel with archived tag and edit dialog; read-only timeline list (local time, actor or "System", `formatTimelineEntry`) as default `timeline` slot.
- **Covers:** INC-6, INC-8, TL-4 (early)
- **Done when:** component tests pass.
- **Commit:** `feat(incidents): add detail summary, services and timeline panels [T-4.6]`

### [ ] T-4.7 Services admin page
- **Depends on:** T-4.1
- **Files:** `apps/web/src/features/services/{ServicesAdminPage.tsx,ServiceFormDialog.tsx}`, `apps/web/src/app/router.tsx`
- **Do:** route `/admin/services` behind `RequireAdmin`; table, search, state filter; create/edit dialog; archive/restore; `SERVICE_NAME_TAKEN` message on the name field.
- **Covers:** INC-9, UC-9
- **Done when:** component tests pass.
- **Commit:** `feat(incidents): add services admin page [T-4.7]`

### [ ] T-4.8 End-to-end journeys
- **Depends on:** T-4.2 – T-4.7, T-3.13
- **Files:** `e2e/incidents.spec.ts`
- **Do:** journeys from plan §7 and testcases T-4.8.
- **Covers:** INC-1 – INC-10, NFR-4
- **Done when:** Playwright suite passes against `docker compose up` + seed.
- **Commit:** `test(incidents): add incidents end-to-end journeys [T-4.8]`

### [ ] T-4.9 Module wrap-up
- **Depends on:** T-4.8
- **Files:** `README.md`, `modules/incidents/tasks.md`
- **Do:** `npm run lint`, `npm test` (coverage gate), `npm run test:e2e`, clean `docker compose up` + seed; README section on seeded incidents and services; tick all tasks.
- **Done when:** all checks green; every test case in `testcases.md` passing.
- **Commit:** `chore(incidents): wrap up incidents module [T-4.9]`

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| INC-1 | T-1.1, T-3.3, T-4.4, T-4.8 |
| INC-2 | T-2.2, T-3.3 |
| INC-3 | T-1.2, T-1.5, T-3.3, T-3.9 |
| INC-4 | T-3.8, T-4.5 |
| INC-5 / NFR-5 | T-1.2, T-1.4, T-3.9, T-4.5 |
| INC-6 | T-3.10, T-3.11, T-4.6 |
| INC-7 | T-3.5, T-4.3 |
| INC-8 | T-3.4, T-4.5, T-4.6 |
| INC-9 | T-3.1, T-4.7 |
| INC-10 | T-3.6, T-4.2 |
| TL-1 (part) / NFR-2 | T-1.3, T-2.3, T-3.3, T-3.8 – T-3.11 |
| Rule 4 / PM-5 | T-2.3, T-3.9 |
| Rule 7 | T-1.4, T-3.2, T-3.8 – T-3.11 |
| AU-R15 | T-2.2, T-2.4 |
| NFR-4 | T-4.4, T-4.8 |

## Next Step

Approved. Next: `modules/incidents/testcases.md`.
