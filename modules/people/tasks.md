# modules/people/tasks.md — Coordinate People: Work Items

Status: **DRAFT** (2026-12-03, generated on product owner request with the recommended answers; awaiting review)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md). Requirements: [`spec.md`](./spec.md) (approved). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- One task = one commit: `<type>(people): <task title> [T-x.y]`.
- **Done when** lists what must be true. The matching test cases in `testcases.md` must pass before the task is done.
- Keep changes inside the task's files. If a task needs a change outside its scope, stop and raise it.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.
- **Phase E tasks run during the `incidents` build.** The `incidents` `tasks.md` lists them by ID (T-E.x) in its own order; they are defined here so ownership stays with `people` (contract C3).

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| E — Early Participant (during `incidents`) | T-E.1 – T-E.5 | Declarer becomes IC, other modules can check incident roles, auth refuses to deactivate an IC for real |
| 1 — People backend | T-1.1 – T-1.11 | All people endpoints, rules, timeline entries and events work and are tested, including races |
| 2 — People frontend | T-2.1 – T-2.7 | People panel with every control, end-to-end journeys |

---

## Phase E — Early Participant (plan §3)

### [ ] T-E.1 `IncidentRole` and minimal `Participant` model
- **Depends on:** `incidents` data model task (`Incident` exists), auth T-1.1
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*_participants_minimal/migration.sql`, `packages/shared/src/people/enums.ts`, `packages/shared/src/index.ts`
- **Do:** `IncidentRole` enum in role order; `Participant` model per plan §3.1 (`@@unique([incidentId, userId])`, `@@index([userId, role])`); raw SQL `participants_one_commander` partial unique index in the same migration; export `IncidentRole` from `@im/shared`.
- **Covers:** spec §4.1 (early columns), PE-R1, PE-R3, P5, P6
- **Done when:** migration applies to an empty DB and to a DB with incidents; both constraints refuse duplicates.

### [ ] T-E.2 Participant read functions
- **Depends on:** T-E.1
- **Files:** `apps/api/src/modules/people/{people.repository.ts,people.service.ts}`, `apps/api/test/helpers/people.ts`
- **Do:** `participantService.getRole`, `requireIncidentRole`, `getCommander`, `getCommanders`, `listOpenIncidentsCommandedBy(userId, { tx? })` per plan §3.3. Test helper `addParticipant(incident, user, role)` (direct insert for setup).
- **Covers:** UC-9, UC-10, PE-R17, INC-8 (people part)
- **Done when:** TC-E.2 cases pass, including no Admin bypass, no status check, one query for `getCommanders`.

### [ ] T-E.3 Auth hooks for PE-R18
- **Depends on:** T-E.2, auth T-1.10, auth T-1.11
- **Files:** `apps/api/src/modules/auth/{users.service.ts,users.repository.ts,ports/commander-check.ts}`
- **Do:** `userService.lockActiveUser(tx, id)` (version-bumping `UPDATE … WHERE is_active RETURNING`, `404 NOT_FOUND` / `409 USER_INACTIVE`); `CommanderCheck.listOpenIncidentsCommandedBy(userId, { tx? })`; deactivate passes its Serializable `tx` to the check (plan §3.5, auth plan §4.6 / §4.7). Add `USER_INACTIVE` to shared error codes if not already there.
- **Covers:** PE-R11, PE-R18, AU-R15, plan P3
- **Done when:** TC-E.3 cases pass, including the three race orders; all auth T-1.10 test cases still pass.

### [ ] T-E.4 `addInitialCommander`
- **Depends on:** T-E.3
- **Files:** `apps/api/src/modules/people/{people.repository.ts,people.service.ts}`
- **Do:** `addInitialCommander(tx, incidentId, userId)` per plan §3.4: `lockActiveUser`, insert `COMMANDER` row, no timeline entry, no event. `incidents` calls it from declare (their task).
- **Covers:** PE-R4, UC-11, INC-2 (IC part)
- **Done when:** TC-E.4 cases pass.

### [ ] T-E.5 Plug the real `CommanderCheck` into the app
- **Depends on:** T-E.4, `incidents` declare task
- **Files:** `apps/api/src/server.ts`, `apps/api/test/helpers/app.ts`
- **Do:** `server.ts` passes `participantService.listOpenIncidentsCommandedBy` to `createApp`; `createTestApp()` uses the real one by default, stub on request.
- **Covers:** UC-10, AU-R15, AUTH-8
- **Done when:** TC-E.5 cases pass: deactivating the IC of an open incident returns `409 USER_IS_COMMANDER` with the incident number.

---

## Phase 1 — People Backend (plan §4)

### [ ] T-1.1 Full `Participant` model
- **Depends on:** T-E.5 (`incidents` module done)
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*_people_full/migration.sql`, `apps/api/src/modules/people/people.repository.ts`
- **Do:** migration per plan §4.1 (nullable add → backfill → `NOT NULL`, FK, `participants_one_comms_lead`); Prisma model gains `addedById`, `roleSince`, `updatedAt`, `addedBy` relation; `addInitialCommander` sets `addedById`. Check the generated SQL for a stray `DROP INDEX participants_one_*`.
- **Covers:** spec §4.1, PE-R2, P5
- **Done when:** TC-1.1 cases pass, including backfill on existing rows and the index guard.

### [ ] T-1.2 Shared people schemas and types
- **Depends on:** T-E.1
- **Files:** `packages/shared/src/people/{schemas.ts,types.ts,role-order.ts,errors.ts,events.ts}`, `packages/shared/src/index.ts`
- **Do:** everything in plan §4.3: request schemas (no `COMMANDER` in any request enum), `participantViewSchema`, `ParticipantView`, `HandoffResult`, `ROLE_ORDER`, error codes, six event payload types.
- **Covers:** spec §4.3, §7, §9.1
- **Done when:** TC-1.2 schema tests pass.

### [ ] T-1.3 Pure people domain rules
- **Depends on:** T-1.2
- **Files:** `apps/api/src/modules/people/people.domain.ts`
- **Do:** `findParticipant`, `commanderOf`, `checkJoin`, `authorizeManage`, `checkAdd`, `authorizeRoleChange`, `checkRoleChange`, `checkLeave`, `checkRemove`, `authorizeHandoff`, `planHandoff`, `diffRole` (plan §4.4, P7, P8, P9).
- **Covers:** PE-R1 – PE-R3, PE-R6 – PE-R12, PE-R15, NFR-5
- **Done when:** TC-1.3 unit tests pass with 100% branch coverage of this file.

### [ ] T-1.4 Write skeleton, events and timeline wiring
- **Depends on:** T-1.1, T-1.3
- **Files:** `apps/api/src/modules/people/{people.service.ts,people.events.ts}`, `apps/api/src/common/event-bus.ts` (event map entries only)
- **Do:** `runParticipantWrite` per plan §4.5 (lock → load state → body → commit → after-commit emit; `P2002` on `Participant` → `409 CONCURRENT_UPDATE`); add the six events to the typed bus map; confirm `timelineService.record` accepts the six people types with the timeline spec §4.1 `details` (raise with `timeline-postmortem` owner if not); `UserRef` snapshot helper.
- **Covers:** PE-R13, PE-R14, C4, C5
- **Done when:** TC-1.4 cases pass (rollback drops entry and event, event after commit only, `CONCURRENT_UPDATE` mapping).

### [ ] T-1.5 List participants and routes skeleton
- **Depends on:** T-1.4
- **Files:** `apps/api/src/modules/people/{people.routes.ts,people.controller.ts,people.service.ts,people.repository.ts}`, `apps/api/src/app.ts`
- **Do:** router mounted under `requireAuth` with all seven routes (unbuilt ones return `501` until their task); `GET /incidents/:incidentId/participants` with `ParticipantView` projection, order per P6, pagination (`CONTEXT.md` §6.4).
- **Covers:** PPL-6, UC-8, PE-R16
- **Done when:** TC-1.5 cases pass.

### [ ] T-1.6 Join and leave
- **Depends on:** T-1.5
- **Files:** `apps/api/src/modules/people/{people.routes.ts,people.controller.ts,people.service.ts}`
- **Do:** `POST /participants/me`, `DELETE /participants/me`, and `DELETE /participants/:userId` when `userId = req.user.id` (P10). Flows UC-1, UC-5 per plan §4.6; info logs.
- **Covers:** PPL-1, PPL-4, PPL-5, UC-1, UC-5, PE-R5, PE-R6, PE-R8, PE-R13
- **Done when:** TC-1.6 cases pass, including check order and no entry/event on any failure.

### [ ] T-1.7 IC adds and removes participants
- **Depends on:** T-1.6
- **Files:** `apps/api/src/modules/people/{people.routes.ts,people.controller.ts,people.service.ts}`
- **Do:** `POST /participants`, `DELETE /participants/:userId` (other user). Flows UC-2, UC-6; inactive target kept for a late `409` (plan §4.6).
- **Covers:** PPL-2, PPL-5, UC-2, UC-6, PE-R2, PE-R7, PE-R11
- **Done when:** TC-1.7 cases pass.

### [ ] T-1.8 Change role (IC and self)
- **Depends on:** T-1.7
- **Files:** `apps/api/src/modules/people/{people.routes.ts,people.controller.ts,people.service.ts}`
- **Do:** `PATCH /participants/:userId`; IC path and self path (P8, P10); no-op on same role (PE-R15).
- **Covers:** PPL-2, PPL-5, UC-3, UC-4, PE-R7, PE-R8, PE-R12, PE-R15
- **Done when:** TC-1.8 cases pass.

### [ ] T-1.9 Hand off IC and Admin reassign
- **Depends on:** T-1.8
- **Files:** `apps/api/src/modules/people/{people.routes.ts,people.controller.ts,people.service.ts,people.repository.ts}`
- **Do:** `POST /incidents/:incidentId/commander`; IC and Admin paths; `lockActiveUser` on the target; three-step write order (P4); `PARTICIPANT_ADDED` + `COMMANDER_CHANGED` entries; one `participant.commander-changed` event; `HandoffResult` response.
- **Covers:** PPL-3, PPL-5, PPL-7, UC-7, PE-R1, PE-R9, PE-R10, PE-R18
- **Done when:** TC-1.9 cases pass.

### [ ] T-1.10 Concurrency suite and coverage gate
- **Depends on:** T-1.9
- **Files:** `apps/api/src/modules/people/__tests__/people.concurrency.api.test.ts`, `apps/api/test/helpers/concurrency.ts`
- **Do:** helper to run requests/transactions in parallel against the test DB with controllable pause points; race tests in plan §6.
- **Covers:** PE-R14, PE-R18, §8 rule 1
- **Done when:** TC-1.10 cases pass 20 runs in a row; backend coverage ≥ 80% on `src/modules/people/**`.

### [ ] T-1.11 Seed participants
- **Depends on:** T-1.9
- **Files:** `apps/api/prisma/seed.ts`
- **Do:** sample incidents get a Comms Lead, Responders and an Observer from the demo Members (IC already set by `incidents` seed), through `participantService` so timeline entries exist. Re-running changes nothing.
- **Covers:** NFR-7, demo data
- **Done when:** TC-1.11 cases pass.

---

## Phase 2 — People Frontend (plan §5)

### [ ] T-2.1 People API, hooks and pure helpers
- **Depends on:** T-1.9
- **Files:** `apps/web/src/features/people/{api.ts,hooks/useParticipants.ts,hooks/useParticipantMutations.ts,groupParticipants.ts,errorMessages.ts}`
- **Do:** calls via `lib/api.ts`; `useParticipants(id)` (`pageSize=100`, key `['incidents','detail',id,'participants']`); six mutations with invalidation per plan §5.3; `groupParticipants`; error code → message map.
- **Covers:** UC-8, spec §8 query keys (C6)
- **Done when:** TC-2.1 cases pass.

### [ ] T-2.2 People panel (read-only)
- **Depends on:** T-2.1, `incidents` detail page slot
- **Files:** `apps/web/src/features/people/{PeoplePanel.tsx,ParticipantRow.tsx}`, incidents detail page slot wiring
- **Do:** groups in role order with counts and "None"; deactivated badge; "since" in local time; read-only for Closed; laptop and tablet widths.
- **Covers:** PPL-6, INC-8, NFR-4, NFR-6
- **Done when:** TC-2.2 cases pass.

### [ ] T-2.3 Self controls: join, own role, leave
- **Depends on:** T-2.2
- **Files:** `apps/web/src/features/people/{PeoplePanel.tsx,SelfControls.tsx}`
- **Do:** Join (Responder/Observer) for non-participants; Responder ↔ Observer switch; Comms Lead step down; Leave (disabled for IC with "Hand off command first").
- **Covers:** PPL-1, PPL-4, UC-1, UC-4, UC-5
- **Done when:** TC-2.3 cases pass.

### [ ] T-2.4 IC controls: add, change role, remove
- **Depends on:** T-2.3
- **Files:** `apps/web/src/features/people/{AddPersonDialog.tsx,ParticipantRow.tsx,ChangeRoleMenu.tsx,RemoveConfirm.tsx}`
- **Do:** Add person dialog (user picker `['users',q]`, roles without Commander, Comms Lead disabled when taken); row menu Change role / Remove / Make Commander (opens T-2.5 dialog).
- **Covers:** PPL-2, UC-2, UC-3, UC-6
- **Done when:** TC-2.4 cases pass.

### [ ] T-2.5 Handoff and reassign dialogs
- **Depends on:** T-2.4
- **Files:** `apps/web/src/features/people/{HandoffDialog.tsx,ReassignCommanderDialog.tsx}`
- **Do:** IC handoff (participant picker, own role after: Responder default / Observer / Comms Lead when free); Admin-not-IC reassign (any active user, former IC role); invalidate participants, detail and list keys.
- **Covers:** PPL-3, PPL-7, UC-7
- **Done when:** TC-2.5 cases pass.

### [ ] T-2.6 End-to-end journeys
- **Depends on:** T-2.5, T-1.11
- **Files:** `e2e/people.spec.ts`
- **Do:** journeys in plan §6 plus Admin reassign and Closed read-only.
- **Covers:** PPL-1 – PPL-7, TL-1 (people part)
- **Done when:** TC-2.6 Playwright cases pass against `docker compose up` + seed.

### [ ] T-2.7 Module wrap-up
- **Depends on:** T-2.6
- **Files:** `README.md`, `modules/people/tasks.md`
- **Do:** full check: `npm run lint`, `npm test` (all workspaces, coverage gate), `npm run test:e2e`; README note on incident roles and handoff; tick all tasks.
- **Done when:** all checks green; every test case in `testcases.md` marked passing.

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| PPL-1 | T-1.6, T-2.3, T-2.6 |
| PPL-2 | T-1.7, T-1.8, T-2.4, T-2.6 |
| PPL-3 / §8 rule 1 | T-E.1, T-1.9, T-1.10, T-2.5, T-2.6 |
| PPL-4 | T-1.6, T-2.3 |
| PPL-5 / NFR-2 | T-1.4, T-1.6 – T-1.9, T-2.6 |
| PPL-6 | T-1.5, T-2.2 |
| PPL-7 | T-1.9, T-2.5, T-2.6 |
| INC-2 (IC part) | T-E.4 |
| INC-8 (people part) | T-E.2, T-2.2 |
| AUTH-8 / AU-R15 / PE-R18 | T-E.3, T-E.5, T-1.10 |
| §8 rule 7 | T-1.6 – T-1.9, T-2.2 |
| NFR-1 | T-E.2, T-1.6 – T-1.9 |
| NFR-5 | T-1.3, T-1.10 |

## Next Step

**Gate:** human approval of this `tasks.md`. Then `modules/people/testcases.md`.
