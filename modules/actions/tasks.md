# modules/actions/tasks.md — Track Actions: Work Items

Status: **DRAFT** (2026-12-03, generated on product owner request with the recommended answers; awaiting review)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md). Requirements: [`spec.md`](./spec.md) (approved). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- One task = one commit: `<type>(actions): <task title> [T-x.y]`.
- **Done when** lists what must be true. The matching test cases in `testcases.md` must pass before the task is done.
- Keep changes inside the task's files. If a task needs a change outside its scope, stop and raise it.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.
- Prerequisite: `auth`, `incidents` and `people` builds are done, so `runInTransaction` + `afterCommit`, `incidentService` ports, `participantService`, `timelineService.record`, the detail-page slot registry and the test helpers exist.

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| 1 — Shared contract and data model | T-1.1 – T-1.3 | Shared schemas, rules and types; `action_items` table |
| 2 — Actions backend | T-2.1 – T-2.9 | All endpoints, ports, timeline entries, events, races and seed work and are tested |
| 3 — Actions frontend | T-3.1 – T-3.6 | Actions panel, dialogs, My actions page, end-to-end journeys |

---

## Phase 1 — Shared Contract and Data Model (plan §3)

### [ ] T-1.1 Shared enums, transitions, overdue and calendar dates
- **Depends on:** incidents shared package tasks
- **Files:** `packages/shared/src/actions/{enums.ts,transitions.ts,overdue.ts,calendar-date.ts}`, `packages/shared/src/index.ts`
- **Do:** `ActionStatus` (if missing), `ActionType` (if missing), `ACTION_TRANSITIONS`, `canTransition`, `allowedNextActionStatuses`, `isOpenAction`, `isOverdue`, `calendarDateSchema`, `toDbDate`, `fromDbDate` (plan §3.1, A6).
- **Covers:** ACT-2, ACT-6, spec §4.2, §4.3, OQ-3, OQ-4, NFR-6
- **Done when:** TC-1.1 cases pass with 100% branch coverage of these files.

### [ ] T-1.2 Shared request schemas, view, error code, events, timeline schema
- **Depends on:** T-1.1
- **Files:** `packages/shared/src/actions/{schemas.ts,types.ts,errors.ts,events.ts}`, `packages/shared/src/timeline/details.ts` (one key), `packages/shared/src/index.ts`
- **Do:** `createActionItemSchema`, `createFollowUpInputSchema`, `updateActionItemSchema`, `changeActionStatusSchema`, `actionItemQuerySchema`, `myActionItemQuerySchema` (all `.strict()`, A14), `actionItemViewSchema` / `ActionItemView`, `INVALID_OWNER`, `ActionCreatedEvent` / `ActionUpdatedEvent` / `ActionField`; add `description?: { changed: true }` to the `ACTION_UPDATED` details schema if not there (A2).
- **Covers:** spec §4.4, §8, §9.1, AC-R4, A2
- **Done when:** TC-1.2 schema tests pass.

### [ ] T-1.3 `ActionItem` model and migration
- **Depends on:** T-1.1
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*_actions/migration.sql`
- **Do:** enums in display order, `ActionItem` model per plan §3.2, back-relations on `User` and `Incident`, three indexes, three raw-SQL `CHECK` constraints in the same migration; no FK on `postmortem_id` (A4).
- **Covers:** spec §4.1, AC-R5, AC-R14, A4, A5
- **Done when:** TC-1.3 cases pass: migration applies on a DB with incidents and participants; constraints refuse bad rows.

---

## Phase 2 — Actions Backend (plan §4)

### [ ] T-2.1 Pure actions domain rules
- **Depends on:** T-1.2
- **Files:** `apps/api/src/modules/actions/actions.domain.ts`
- **Do:** `authorizeActionWrite`, `checkClosedForStatus`, `checkClosedForEdit`, `planStatusChange`, `diffActionDetails`, `actionPermissions`, `normalizeDescription` (plan §4.2).
- **Covers:** AC-R6 – AC-R9, AC-R11, AC-R14, A8, A13, NFR-5
- **Done when:** TC-2.1 unit tests pass with 100% branch coverage of this file.

### [ ] T-2.2 Repository, mapper and event map
- **Depends on:** T-1.3, T-2.1
- **Files:** `apps/api/src/modules/actions/{actions.repository.ts,actions.mapper.ts,actions.events.ts}`, `apps/api/src/common/event-bus.ts` (event map entries only), `apps/api/test/helpers/actions.ts`
- **Do:** `viewSelect` projection (A3), `findIncidentId`, `getForWrite(tx, id)`, `getView`, `insert`, `update`, `listByIncident` (A5 order), `listByOwner` (filters, A15 order), `listByPostmortem`; mapper (`seq` → `INC-0042`, `dueDate` → `YYYY-MM-DD`, permissions); `action.created` / `action.updated` in the typed bus; test helper `createAction(...)`.
- **Covers:** spec §4.4, UC-4 order, UC-6 order, A3, A5, A15
- **Done when:** TC-2.2 cases pass, including one query per page (no N+1).

### [ ] T-2.3 Write skeleton and routes skeleton
- **Depends on:** T-2.2
- **Files:** `apps/api/src/modules/actions/{actions.service.ts,actions.routes.ts,actions.controller.ts}`, `apps/api/src/app.ts`
- **Do:** `runActionWrite` per plan §4.3 (lock → fresh read → role → body → record → `afterCommit` → info log); router mounted under `requireAuth` with all six routes (unbuilt ones return `501` until their task); `validate()` with the shared schemas.
- **Covers:** AC-R10, AC-R12, AC-R19, AC-R20, A7, A12, A17
- **Done when:** TC-2.3 cases pass (`401` on every route, `400` before any DB call, rollback drops entry and event).

### [ ] T-2.4 Create action
- **Depends on:** T-2.3
- **Files:** `apps/api/src/modules/actions/{actions.service.ts,actions.controller.ts,actions.routes.ts}`
- **Do:** `POST /incidents/:incidentId/action-items` per plan §4.4 UC-1 (A9 order, A10 owner check); `ACTION_CREATED`; `action.created`; `201 ActionItemView`.
- **Covers:** ACT-1, ACT-3, UC-1, AC-R2 – AC-R5, AC-R9, AC-R10, AC-R12, AC-R15, OQ-1
- **Done when:** TC-2.4 cases pass, including check order with combined failures.

### [ ] T-2.5 Change status
- **Depends on:** T-2.4
- **Files:** `apps/api/src/modules/actions/{actions.service.ts,actions.controller.ts,actions.routes.ts}`
- **Do:** `POST /action-items/:id/status` per plan §4.4 UC-2: owner or IC, Closed rule by type, transition table, `endedAt`, no-op on same status (A8).
- **Covers:** ACT-2, ACT-4, UC-2, AC-R6, AC-R7, AC-R9 – AC-R12, AC-R14, AC-R18, OQ-3, OQ-5, OQ-6
- **Done when:** TC-2.5 cases pass.

### [ ] T-2.6 Edit details and reassign
- **Depends on:** T-2.5
- **Files:** `apps/api/src/modules/actions/{actions.service.ts,actions.controller.ts,actions.routes.ts}`
- **Do:** `PATCH /action-items/:id` per plan §4.4 UC-3: owner or IC, owner check only on a real owner change (A10), Closed → `409` for both types, diff with one entry listing every changed field, no-op on no change.
- **Covers:** ACT-4, UC-3, UC-9, AC-R3, AC-R8 – AC-R12, AC-R16, OQ-2, OQ-5, OQ-7
- **Done when:** TC-2.6 cases pass.

### [ ] T-2.7 Reads: list by incident, get one, My actions
- **Depends on:** T-2.3
- **Files:** `apps/api/src/modules/actions/{actions.service.ts,actions.controller.ts,actions.routes.ts}`
- **Do:** `GET /incidents/:incidentId/action-items`, `GET /action-items/:id`, `GET /me/action-items` per plan §4.4 UC-4 – UC-6 with filters, sort, pagination and permissions (A11, A14, A15).
- **Covers:** ACT-5, INC-8, UC-4 – UC-6, AC-R1, AC-R16, AC-R17, C2
- **Done when:** TC-2.7 cases pass.

### [ ] T-2.8 Ports: `createFollowUp`, `listByPostmortem`, `listByIncident`
- **Depends on:** T-2.4, T-2.7
- **Files:** `apps/api/src/modules/actions/actions.service.ts`, `apps/api/src/modules/actions/index.ts` (exports `actionService`)
- **Do:** ports per plan §4.6: `createFollowUp` runs inside the caller's `tx` and queues on the caller's after-commit queue; `listByPostmortem(postmortemId, { viewerId? })`; `listByIncident(incidentId, filters, { viewerId? })`.
- **Covers:** PM-3, UC-8, AC-R4, A11, A12, contract C3
- **Done when:** TC-2.8 cases pass, including caller rollback.

### [ ] T-2.9 Concurrency suite, seed and coverage gate
- **Depends on:** T-2.6, T-2.8
- **Files:** `apps/api/src/modules/actions/__tests__/actions.concurrency.api.test.ts`, `apps/api/prisma/seed.ts`
- **Do:** race tests in plan §6 with the shared concurrency helper (people T-1.10); seed per plan §4.9 through `actionService`, idempotent.
- **Covers:** AC-R19, §8 rule 7, NFR-5, NFR-7
- **Done when:** TC-2.9 cases pass 20 runs in a row; backend coverage ≥ 80% on `src/modules/actions/**`; seed re-run adds nothing.

---

## Phase 3 — Actions Frontend (plan §5)

### [ ] T-3.1 Actions API, hooks and helpers
- **Depends on:** T-2.8
- **Files:** `apps/web/src/features/actions/{api.ts,hooks/useIncidentActions.ts,hooks/useMyActions.ts,hooks/useActionMutations.ts,localToday.ts,errorMessages.ts}`
- **Do:** calls via `lib/api.ts`; query keys per contract C6; three mutations with invalidation per plan §5.3 (incl. postmortem key, A18); `localToday`; error code → message map.
- **Covers:** UC-4, UC-6, C6, A18
- **Done when:** TC-3.1 cases pass.

### [ ] T-3.2 Actions panel (read view)
- **Depends on:** T-3.1, incidents detail slot registry
- **Files:** `apps/web/src/features/actions/{ActionsPanel.tsx,ActionRow.tsx,register.ts}`
- **Do:** register slot `actions`; Mitigation and Follow-up groups in server order; status badge, owner with "inactive" badge, local due date, Overdue badge, "from postmortem" marker; read-only note on Closed; laptop and tablet widths.
- **Covers:** INC-8, ACT-3, ACT-6, UC-7, UC-9, NFR-4, NFR-6
- **Done when:** TC-3.2 cases pass.

### [ ] T-3.3 Create / edit dialog and status menu
- **Depends on:** T-3.2
- **Files:** `apps/web/src/features/actions/{ActionFormDialog.tsx,ActionStatusMenu.tsx,ActionsPanel.tsx,ActionRow.tsx}`
- **Do:** "Add action" for IC / Comms Lead / Responder while not Closed; dialog with title, type (create only), owner picker (`['users',q]`), description, due date with past-date warning; Edit when `permissions.canEdit`; status menu with `allowedNextActionStatuses` when `permissions.canChangeStatus`; server errors shown + refetch.
- **Covers:** ACT-1, ACT-2, ACT-4, UC-1 – UC-3, AC-R15
- **Done when:** TC-3.3 cases pass.

### [ ] T-3.4 My actions page
- **Depends on:** T-3.1
- **Files:** `apps/web/src/features/actions/{MyActionsPage.tsx,register.ts}`, app router / nav registration
- **Do:** route `/my-actions` and nav link; table with incident link, incident status, type, status, due date, Overdue; filters (status default Open + In progress, type, Overdue only → `dueBefore = localToday()`); sort; inline status change; read-only marker for Closed incidents except follow-up status.
- **Covers:** ACT-5, ACT-6, UC-6, UC-7
- **Done when:** TC-3.4 cases pass.

### [ ] T-3.5 End-to-end journeys
- **Depends on:** T-3.3, T-3.4, T-2.9
- **Files:** `e2e/actions.spec.ts`
- **Do:** journeys in plan §6.
- **Covers:** ACT-1 – ACT-6, TL-1 (actions part), §8 rule 7
- **Done when:** TC-3.5 Playwright cases pass against `docker compose up` + seed.

### [ ] T-3.6 Module wrap-up
- **Depends on:** T-3.5
- **Files:** `README.md`, `modules/actions/tasks.md`
- **Do:** full check: `npm run lint`, `npm test` (all workspaces, coverage gate), `npm run test:e2e`; README note on action status rules and My actions; tick all tasks.
- **Done when:** all checks green; every test case in `testcases.md` marked passing.

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| ACT-1 | T-1.2, T-2.4, T-3.3, T-3.5 |
| ACT-2 | T-1.1, T-2.5, T-3.3, T-3.5 |
| ACT-3 | T-1.3, T-2.4, T-3.2 |
| ACT-4 | T-2.5, T-2.6, T-3.3, T-3.5 |
| ACT-5 | T-2.7, T-3.4, T-3.5 |
| ACT-6 | T-1.1, T-3.2, T-3.4 |
| PM-3 | T-2.8 |
| TL-1 / NFR-2 | T-2.3 – T-2.6, T-2.8, T-3.5 |
| §8 rule 7 | T-2.4 – T-2.6, T-2.9, T-3.2, T-3.5 |
| AU-R16 | T-2.6, T-3.2 |
| NFR-1 | T-2.3 – T-2.7 |
| NFR-5 | T-1.1, T-2.1, T-2.9 |
| NFR-6 | T-1.1, T-3.2 |

## Next Step

**Gate:** human approval of this `tasks.md`. Then `modules/actions/testcases.md`.
