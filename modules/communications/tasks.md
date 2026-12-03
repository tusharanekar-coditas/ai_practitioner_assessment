# modules/communications/tasks.md — Communicate Updates: Work Items

Status: **APPROVED** (2026-12-03, product owner: approved at implementation kickoff)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md). Requirements: [`spec.md`](./spec.md). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- One task = one commit: `<type>(communications): <task title> [T-x.y]`.
- **Done when** lists what must be true. The matching test cases in `testcases.md` must pass before the task is done.
- Keep changes inside the task's files. If a task needs a change outside its scope, stop and raise it.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.

## Prerequisites (other modules)

| Needed | From | Used by |
|--------|------|---------|
| `requireAuth`, `req.user`, `validate()`, `clock`, event bus after-commit queue, test helpers `createTestApp`, `createUser`, `loginAs` | `auth` (Phase 0 + 1) | All backend tasks |
| `Incident`, `Service` models, `IncidentStatus`, `Severity` enums, `incidentService.getIncidentOrThrow`, `assertWritable`, `listForStatusView` (with the ordering in plan §9 item 1), `IncidentDetail.viewer`, test helper `createIncident({ severity, status, services, declaredBy, createdAt, resolvedAt })` | `incidents` | T-1.3, T-1.6 – T-1.9, T-2.4 – T-2.6 |
| `participantService.requireIncidentRole`, `getRole`, test helper `addParticipant(incidentId, userId, role)` | `people` (early part) | T-1.6, T-2.4 |
| `timelineService.record`, `STAKEHOLDER_UPDATE_POSTED` in `TimelineEntryType` | `timeline-postmortem` (early part) | T-1.6 |
| Incident detail page with stakeholder-updates slot and status-change control | `incidents` (web) | T-2.7 |

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| 1 — Shared + backend | T-1.1 – T-1.9 | Post, list and status-view endpoints work and are tested; seed has demo updates |
| 2 — Frontend | T-2.1 – T-2.9 | Panel, composer, prompt, status view page, end-to-end journeys |

---

## Phase 1 — Shared + Backend (plan §3, §4)

### [ ] T-1.1 Shared communications schemas and types
- **Depends on:** prerequisites
- **Files:** `packages/shared/src/communications/{schemas.ts,types.ts,index.ts}`, `packages/shared/src/index.ts`
- **Do:** `messageSchema` (CRLF → LF, trim, 1 – 2000), `postStakeholderUpdateSchema` (strips unknown keys), `stakeholderUpdateListQuerySchema`, `StatusViewSection`, `statusViewQuerySchema` (default `ACTIVE`), `StakeholderUpdateDto`, `StatusViewItem`, `StakeholderUpdateCreatedEvent` type in the shared event map (plan §3.1, §4.7).
- **Covers:** COM-1, COM-3, CO-R2, CO-R5, OQ-2
- **Done when:** schema unit tests pass (length boundaries, whitespace-only, CRLF, unknown keys, bad `section`).

### [ ] T-1.2 Shared overdue rule, time helper and templates
- **Depends on:** T-1.1
- **Files:** `packages/shared/src/communications/{overdue.ts,time.ts,templates.ts}`
- **Do:** `UPDATE_OVERDUE_MINUTES`, `STATUS_VIEW_RESOLVED_WINDOW_HOURS`, `ACTIVE_STATUSES` (re-use if already exported), `minutesSince`, `isUpdateOverdue`; `STAKEHOLDER_UPDATE_TEMPLATES` with the bodies in plan §3.3, `templateForStatus`, `fillTemplate` (plan §3.2 – §3.3).
- **Covers:** COM-5, COM-6, CO-R11, CO-R12, CO-R14, OQ-5, OQ-6
- **Done when:** unit tests pass with 100% branch coverage of these files.

### [ ] T-1.3 Stakeholder update data model
- **Depends on:** T-1.1
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*`
- **Do:** `StakeholderUpdate` model exactly as plan §4.1; back-relations on `Incident` and `User`; migration with `CHECK` constraints for message length and `status_snapshot <> 'CLOSED'`; index `(incident_id, created_at DESC, id DESC)`.
- **Covers:** spec §4.1, CO-R3, CO-R4, CO-R5, P7
- **Done when:** migration applies to an empty DB and to a DB with incidents data; constraint tests pass.

### [ ] T-1.4 Stakeholder updates repository
- **Depends on:** T-1.3
- **Files:** `apps/api/src/modules/communications/stakeholder-updates.repository.ts`, `apps/api/test/helpers/stakeholder-updates.ts`
- **Do:** `create(tx, data)`, `listForIncident(incidentId, paging)`, `findLatestForIncidents(ids)` with `DISTINCT ON` raw query and typed row mapper (plan §4.4). Test helper `createStakeholderUpdate({ incidentId, authorId, message?, createdAt? })` inserting directly.
- **Covers:** COM-2, CO-R8, P1
- **Done when:** repository integration tests pass (ordering with ties, paging, latest per incident, empty IDs makes no query, deactivated author name).

### [ ] T-1.5 Pure communications domain
- **Depends on:** T-1.2
- **Files:** `apps/api/src/modules/communications/communications.domain.ts`
- **Do:** `toStakeholderUpdateDto`, `resolvedSinceFor`, `buildStatusViewItem` (field-by-field copy, no spread) (plan §4.3).
- **Covers:** COM-3, CO-R9, CO-R10, CO-R11, OQ-4
- **Done when:** unit tests pass with 100% branch coverage of this file, incl. a test that extra incident fields (`summary`, `participants`) never appear.

### [ ] T-1.6 Post a stakeholder update
- **Depends on:** T-1.4, T-1.5
- **Files:** `apps/api/src/modules/communications/stakeholder-updates.{routes,controller,service}.ts`, `apps/api/src/app.ts`
- **Do:** `POST /api/v1/incidents/:id/stakeholder-updates` per plan §4.5: validation → `getIncidentOrThrow` → `requireIncidentRole([COMMANDER, COMMS_LEAD])` → `assertWritable` (lock + snapshot) → insert with `createdAt = clock()` → `timelineService.record(STAKEHOLDER_UPDATE_POSTED)` → queue `stakeholder-update.created`; structured info log without message; mount router under `requireAuth`.
- **Covers:** COM-1, TL-1 (part), NFR-1, NFR-2, NFR-6, CO-R1 – CO-R7, UC-1
- **Done when:** every UC-1 test passes, incl. check order (C1), `ADMIN` without role = 403, `CLOSED` = 409, `RESOLVED` allowed, body snapshot fields ignored, rollback leaves no row / no timeline entry / no event, event emitted once with no message text, no `PATCH`/`DELETE` route.

### [ ] T-1.7 List updates for an incident
- **Depends on:** T-1.6
- **Files:** `apps/api/src/modules/communications/stakeholder-updates.{routes,controller,service}.ts`
- **Do:** `GET /api/v1/incidents/:id/stakeholder-updates` per plan §4.5; `stakeholderUpdateService.listForIncident`, `getLatestForIncidents` (returns `Map<incidentId, StakeholderUpdateDto>`).
- **Covers:** COM-2, CO-R8, UC-2
- **Done when:** UC-2 tests pass (newest first, paging shape and limits, any role incl. non-participant, `CLOSED` readable, unknown incident 404, deactivated author shown).

### [ ] T-1.8 Stakeholder status view endpoint
- **Depends on:** T-1.7
- **Files:** `apps/api/src/modules/communications/status-view.{routes,controller,service}.ts`, `apps/api/src/app.ts`
- **Do:** `GET /api/v1/stakeholder-status/incidents` per plan §4.5: `incidentService.listForStatusView` + `getLatestForIncidents` + `buildStatusViewItem`, using the injected clock.
- **Covers:** COM-3, COM-5, CO-R9 – CO-R12, UC-3, UC-6 (server part)
- **Done when:** UC-3 tests pass (sections, 24 h window, `CLOSED` never shown, regression to `MONITORING` moves back to Active, sort order, `latestUpdate` / `null`, `updateOverdue` cases, no internal fields, bad `section` 400, paging).

### [ ] T-1.9 Seed demo updates
- **Depends on:** T-1.6
- **Files:** `apps/api/prisma/seed.ts`
- **Do:** plan §4.6: two updates on a seeded SEV2 incident; one SEV1 incident declared 45 min before seed time with no update; fixed UUIDs, idempotent.
- **Covers:** NFR-7 (demo data), UC-6 demo
- **Done when:** running seed twice gives the same rows; backend coverage ≥ 80% lines on `src/modules/communications/**` (NFR-5).

---

## Phase 2 — Frontend (plan §5)

### [ ] T-2.1 Query hooks and `useNow`
- **Depends on:** T-1.8
- **Files:** `apps/web/src/features/communications/hooks/{useStakeholderUpdates.ts,usePostStakeholderUpdate.ts,useStatusView.ts}`, `apps/web/src/lib/useNow.ts`
- **Do:** hooks and query keys per plan §5.1 (contract C6); post success invalidates the updates key and `['stakeholder-status']`; `useNow` ticks every 60 s and cleans up.
- **Covers:** UC-2, UC-3, UC-4 (own-change refresh), CO-R12
- **Done when:** hook tests with mocked API pass (keys, paging params, invalidation, timer cleanup).

### [ ] T-2.2 Freshness label and overdue badge
- **Depends on:** T-2.1
- **Files:** `apps/web/src/features/communications/components/FreshnessLabel.tsx`
- **Do:** plan §5.2: "Last update N minutes ago" / "No stakeholder update yet" / "No update for N min" badge, local-time tooltip, re-evaluated with `useNow`.
- **Covers:** COM-5, CO-R10, CO-R12, UC-6, NFR-6
- **Done when:** component tests with fake timers pass (badge appears when the 30-min line is crossed without refetch).

### [ ] T-2.3 Update composer and template picker
- **Depends on:** T-2.1
- **Files:** `apps/web/src/features/communications/components/{UpdateComposerDialog.tsx,TemplatePicker.tsx}`
- **Do:** plan §5.2: React Hook Form + shared schema, counter `n / 2000`, template fill via `fillTemplate`, replace-confirm when box not empty, inline server errors, dialog stays open on error.
- **Covers:** COM-1, COM-6, CO-R5, CO-R14, UC-1 (UI), UC-7
- **Done when:** component tests pass for post success, empty / too long message, template fill, replace confirm (accept / cancel), `INCIDENT_CLOSED` and `FORBIDDEN` messages.

### [ ] T-2.4 Stakeholder updates panel
- **Depends on:** T-2.2, T-2.3
- **Files:** `apps/web/src/features/communications/components/{StakeholderUpdatesPanel.tsx,StakeholderUpdateItem.tsx}`
- **Do:** plan §5.2: header with freshness, newest-first list, "Load more", "Post update" only for `viewer.role` `COMMANDER` / `COMMS_LEAD` on non-`CLOSED` incidents, message rendered as plain text with line breaks.
- **Covers:** COM-2, COM-5, CO-R1 (UI hint), CO-R5, UC-2, UC-6, §10 (XSS)
- **Done when:** component tests pass for each role, `CLOSED`, empty list, load more, and an HTML-looking message rendered literally.

### [ ] T-2.5 Post-update prompt
- **Depends on:** T-2.3
- **Files:** `apps/web/src/features/communications/prompt/{StakeholderUpdatePromptProvider.tsx,useStakeholderUpdatePrompt.ts}`
- **Do:** plan §5.2: `prompt(newStatus)` opens the composer pre-filled from `templateForStatus(newStatus)` with "Post a stakeholder update?" title; Skip sends nothing; `CLOSED` → no dialog.
- **Covers:** COM-4, CO-R13, UC-5
- **Done when:** component tests pass for each non-closed status (incl. a regression), `CLOSED`, Skip (no request), Post (one request).

### [ ] T-2.6 Stakeholder status view page
- **Depends on:** T-2.2
- **Files:** `apps/web/src/features/communications/status-view/{StatusViewPage.tsx,StatusViewCard.tsx}`
- **Do:** plan §5.2: Active and Recently resolved sections, cards with allowed fields only, overdue highlight, empty states, card links to incident, load more; laptop and tablet widths.
- **Covers:** COM-3, COM-5, CO-R9, CO-R10, UC-3, UC-6, NFR-4
- **Done when:** component tests pass (both sections, empty states, highlight, link target, no post button).

### [ ] T-2.7 Wire into incident page, router and nav
- **Depends on:** T-2.4, T-2.5, T-2.6
- **Files:** `apps/web/src/features/incidents/IncidentDetailPage.tsx` (or the file that owns the slot), the incidents status-change control, `apps/web/src/app/router.tsx`, `apps/web/src/app/layout.tsx`
- **Do:** plan §5.3: wrap the incident page in `StakeholderUpdatePromptProvider`, render the panel in its slot, call `prompt(newStatus)` only in the status mutation's `onSuccess`; add `/status` route behind the auth guards; "Status" nav link for all users.
- **Covers:** COM-3 (route), COM-4, UC-5
- **Done when:** existing incidents and auth web tests still pass; new tests: prompt not shown after a failed status change; "Status" link visible to a Member.

### [ ] T-2.8 End-to-end journeys
- **Depends on:** T-2.6, T-2.7, T-1.9
- **Files:** `e2e/communications.spec.ts`
- **Do:** journeys from plan §6: IC posts update → second user sees it on `/status` after refresh (live once `realtime` exists); Responder sees no "Post update"; seeded overdue SEV1 highlighted on `/status`; IC changes status → prompt → Post → update listed; prompt Skip → nothing posted.
- **Covers:** COM-1 – COM-5
- **Done when:** Playwright suite passes against `docker compose up` + seed.

### [ ] T-2.9 Module wrap-up
- **Depends on:** T-2.8
- **Files:** `README.md`, `modules/communications/tasks.md`
- **Do:** full check: `npm run lint`, `npm test` (coverage gate), `npm run test:e2e`; README note on the `/status` page; tick all tasks.
- **Done when:** all checks green; every test case in `testcases.md` marked passing.

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| COM-1 | T-1.1, T-1.6, T-2.3, T-2.8 |
| COM-2 | T-1.4, T-1.7, T-2.4 |
| COM-3 | T-1.5, T-1.8, T-2.6, T-2.7 |
| COM-4 | T-2.5, T-2.7, T-2.8 |
| COM-5 | T-1.2, T-1.8, T-2.2, T-2.6 |
| COM-6 | T-1.2, T-2.3 |
| TL-1 (stakeholder) / NFR-2 | T-1.6 |
| RT-1 / RT-2 (stakeholder parts) | T-1.6 (event), T-2.1 (query keys); socket push in `realtime` |
| NFR-1 | T-1.6, T-2.4 |
| NFR-4 | T-2.6 |
| NFR-5 | T-1.2, T-1.5, T-1.9 |
| NFR-6 | T-1.6, T-2.2 |

## Next Step

**Gate:** human approval of this `tasks.md`. Then `modules/communications/testcases.md`.
