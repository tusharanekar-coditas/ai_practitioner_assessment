# modules/timeline-postmortem/tasks.md — Timeline and Postmortem: Work Items

Status: **APPROVED** (2026-12-03, product owner: recommended answers accepted; generated in one pass with plan and test cases at the product owner's request)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md) (approved). Requirements: [`spec.md`](./spec.md) (approved). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- Prerequisite: the `incidents`, `people`, `actions` and `communications` builds are done, so the early timeline parts (plan P1), `participantService`, `actionService.createFollowUp` / `listByPostmortem` and the detail-page slot registry exist.
- One task = one commit: `<type>(timeline-postmortem): <task title> [T-x.y]`.
- **Done when** lists what must be true. The matching test cases are in `testcases.md` (`TC-x.y-nn`) and must pass before the task is done.
- Keep changes inside the task's files. If a task needs a change outside its scope, stop and raise it.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| 1 — Shared contracts | T-1.1 – T-1.2 | Schemas, views, labels, error codes, event types |
| 2 — Data model | T-2.1 | Tables, guards, FK |
| 3 — Pure domain | T-3.1 – T-3.3 | All rules unit-tested |
| 4 — Timeline backend | T-4.1 – T-4.4 | Type filter, notes, edit, revisions |
| 5 — Postmortem backend | T-5.1 – T-5.9 | Every postmortem endpoint, real gate, export, list, seed |
| 6 — Frontend | T-6.1 – T-6.8 | Timeline panel, notes, postmortem page, close hint, list page |
| 7 — End-to-end and wrap-up | T-7.1 – T-7.2 | Journeys pass, coverage met |

---

## Phase 1 — Shared Contracts (plan §3)

### [ ] T-1.1 Shared timeline additions
- **Depends on:** —
- **Files:** `packages/shared/src/timeline/{categories.ts,schemas.ts,types.ts}`, `packages/shared/src/errors.ts`, `packages/shared/src/events.ts`
- **Do:** `TIMELINE_TYPE_LABELS`, `TIMELINE_CATEGORIES` (spec §8); `timelineQuerySchema` with comma-separated `types` (P16), `noteBodySchema` (trim, 1–5000), `createNoteSchema`, `updateNoteSchema` (`happenedAt` nullable); `TimelineNoteRevisionView`; error codes `INVALID_HAPPENED_AT`, `ENTRY_NOT_EDITABLE`; event type `timeline.entry-edited`.
- **Covers:** TL-2, TL-3, TL-4, TP-R5
- **Done when:** TC-1.1-* pass; every `TimelineEntryType` has a label and belongs to exactly one category.

### [ ] T-1.2 Shared postmortem contracts
- **Depends on:** T-1.1
- **Files:** `packages/shared/src/postmortem/{enums.ts,schemas.ts,types.ts}`, `packages/shared/src/errors.ts`, `packages/shared/src/events.ts`, `packages/shared/src/index.ts`
- **Do:** `PostmortemStatus`, `POSTMORTEM_SECTIONS` (PM-2 order), `SECTION_LABELS`, `REQUIRED_SECTIONS`; `updatePostmortemSchema`, `regenerateTimelineSchema`, `changePostmortemStatusSchema`, `createFollowUpSchema`, `postmortemListQuerySchema`; `PostmortemView`, `PublishedPostmortemSummary`; error codes `INCIDENT_NOT_RESOLVED`, `POSTMORTEM_EXISTS`, `POSTMORTEM_NOT_EDITABLE`, `POSTMORTEM_INCOMPLETE`, `POSTMORTEM_EDIT_CONFLICT`; events `postmortem.created|updated|status-changed`.
- **Covers:** PM-2, PM-4, TP-R15, TP-R17
- **Done when:** TC-1.2-* pass.

---

## Phase 2 — Data Model (plan §4)

### [ ] T-2.1 Postmortem and revision tables with DB guards
- **Depends on:** T-1.2
- **Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*` (one generated, one raw SQL), `apps/api/test/helpers/db.ts` (truncate list)
- **Do:** `PostmortemStatus` enum, `Postmortem`, `TimelineNoteRevision`, back-relations (plan §4.1); raw SQL: body-only-for-notes `CHECK`, `timeline_entries_guard_update` trigger, no-delete triggers on `timeline_note_revisions` and `postmortems`, FK `action_items.postmortem_id → postmortems.id` (plan §4.2).
- **Covers:** TP-R3, TP-R11, P7, P8
- **Done when:** migrations apply to an empty DB and to a DB with incidents/actions data; `prisma migrate diff` reports no drift; TC-2.1-* pass.

---

## Phase 3 — Pure Domain (plan §5)

### [ ] T-3.1 Domain rules
- **Depends on:** T-1.2
- **Files:** `apps/api/src/modules/timeline-postmortem/timeline-postmortem.domain.ts`
- **Do:** `happenedAtBounds`, `isWithinBounds`, `diffNoteEdit`, `POSTMORTEM_TRANSITIONS`, `checkPostmortemTransition`, `missingRequiredSections`, `evaluateCloseGate`, `canViewPostmortem`, `isPostmortemEditorRole`, `parsePostmortemQuery`.
- **Covers:** TP-R6, TP-R7, TP-R14, TP-R16, TP-R17, TP-R19, TP-R22, PM-4, PM-5
- **Done when:** TC-3.1-* pass; 100% branch coverage on these functions.

### [ ] T-3.2 Timeline snapshot builder
- **Depends on:** T-3.1
- **Files:** `timeline-postmortem.domain.ts` (`formatUtc`, `buildTimelineSnapshot`)
- **Do:** spec §4.6 exactly: header line, bullet format with shared `formatTimelineEntry` and labels, multi-line notes, back-fill suffix, skip postmortem types, 100,000-char truncation keeping oldest entries.
- **Covers:** PM-2, TP-R13, TP-R26, T7
- **Done when:** TC-3.2-* pass.

### [ ] T-3.3 Markdown export renderer
- **Depends on:** T-3.2
- **Files:** `timeline-postmortem.domain.ts` (`renderPostmortemMarkdown`)
- **Do:** spec UC-13 layout: title line, header block (UTC times), status banner when not published, sections in PM-2 order, follow-ups table with escaped `|`.
- **Covers:** PM-7, TP-R26
- **Done when:** TC-3.3-* pass.

---

## Phase 4 — Timeline Backend (plan §6)

### [ ] T-4.1 Timeline type filter and view fields
- **Depends on:** T-2.1, T-1.1
- **Files:** `timeline.repository.ts`, `timeline.service.ts`, `timeline.controller.ts`, `timeline.views.ts`, `__tests__/timeline.api.test.ts`
- **Do:** `?types=` filter (P16); `desc` reverses all three order keys; `revisionCount` from `_count`, `isBackfilled`, `editedAt` in `TimelineEntryView`.
- **Covers:** TL-4, TP-R9, TP-R10, UC-2
- **Done when:** TC-4.1-* pass and the incidents timeline tests still pass.

### [ ] T-4.2 Add a note
- **Depends on:** T-4.1, T-3.1
- **Files:** `timeline.repository.ts` (`insertNote`), `timeline.service.ts` (`addNote`), `timeline.controller.ts`, `timeline.routes.ts`
- **Do:** `POST /incidents/:incidentId/timeline/notes` per plan §6.2 (P2 order, bounds via injected clock, `timeline.entry-created` after commit, `info` log without body).
- **Covers:** TL-2, TP-R4, TP-R5, TP-R6, TP-R8, TP-R25, UC-3
- **Done when:** TC-4.2-* pass.

### [ ] T-4.3 Edit own note with revisions
- **Depends on:** T-4.2
- **Files:** `timeline.repository.ts` (`updateNote`, `insertRevision`), `timeline.service.ts` (`editNote`), `timeline.controller.ts`, `timeline.routes.ts`
- **Do:** `PATCH /incidents/:incidentId/timeline/notes/:entryId` per plan §6.2: author check, `ENTRY_NOT_EDITABLE`, no-op, revision row, `editedAt`, `happenedAt: null` clears back-fill, `timeline.entry-edited` after commit.
- **Covers:** TL-3, TP-R3, TP-R7, TP-R8, UC-4
- **Done when:** TC-4.3-* pass.

### [ ] T-4.4 Note revisions endpoint
- **Depends on:** T-4.3
- **Files:** `timeline.repository.ts` (`listRevisions`), `timeline.service.ts`, `timeline.controller.ts`, `timeline.routes.ts`
- **Do:** `GET .../timeline/notes/:entryId/revisions`, newest first, any logged-in user.
- **Covers:** TL-3, OQ-2, UC-5
- **Done when:** TC-4.4-* pass.

---

## Phase 5 — Postmortem Backend (plan §7)

### [ ] T-5.1 Postmortem repository, view and create
- **Depends on:** T-3.2, T-4.1
- **Files:** `postmortem.repository.ts`, `postmortem.views.ts`, `postmortem.service.ts` (`create`), `postmortem.controller.ts`, `postmortem.routes.ts`, `apps/api/src/app.ts` (mount), `__tests__/postmortem.api.test.ts`
- **Do:** `POST /incidents/:incidentId/postmortem` per plan §7.2 (IC only, `RESOLVED` only, one per incident, snapshot, `POSTMORTEM_CREATED` in the same transaction, `postmortem.created` after commit). `PostmortemView` builder incl. follow-ups via `actionService.listByPostmortem`.
- **Covers:** PM-1, PM-2, TP-R11, TP-R12, TP-R13, TP-R24, UC-6
- **Done when:** TC-5.1-* pass.

### [ ] T-5.2 Read the postmortem
- **Depends on:** T-5.1
- **Files:** `postmortem.service.ts` (`get`), `postmortem.controller.ts`, `postmortem.routes.ts`
- **Do:** `GET /incidents/:incidentId/postmortem` with draft hiding (`404` for non-participants).
- **Covers:** PM-6, TP-R19, UC-7
- **Done when:** TC-5.2-* pass.

### [ ] T-5.3 Edit sections and regenerate timeline
- **Depends on:** T-5.2
- **Files:** `postmortem.repository.ts` (version-guarded update), `postmortem.service.ts` (`update`, `regenerateTimeline`), controller, routes
- **Do:** `PATCH .../postmortem` and `POST .../postmortem/regenerate-timeline` per plan §7.2 (P3 order, P4 version guard, P5 no-op, `postmortem.updated`).
- **Covers:** PM-2, TP-R14, TP-R15, TP-R18, TP-R20, TP-R21, UC-8, UC-9
- **Done when:** TC-5.3-* pass.

### [ ] T-5.4 Change postmortem status
- **Depends on:** T-5.3
- **Files:** `postmortem.service.ts` (`changeStatus`), controller, routes
- **Do:** `POST .../postmortem/status` per plan §7.2: IC only, transitions, required sections, timestamps, `POSTMORTEM_STATUS_CHANGED` entry, `postmortem.status-changed`.
- **Covers:** PM-4, TP-R16, TP-R17, TP-R18, TP-R24, UC-10
- **Done when:** TC-5.4-* pass.

### [ ] T-5.5 Follow-up actions from the postmortem
- **Depends on:** T-5.4
- **Files:** `postmortem.service.ts` (`createFollowUp`), controller, routes
- **Do:** `POST .../postmortem/follow-up-actions` → `actionService.createFollowUp(tx, ...)` inside the same transaction; `actions` errors pass through; no postmortem `version` bump (P6).
- **Covers:** PM-3, TP-R23, UC-11
- **Done when:** TC-5.5-* pass.

### [ ] T-5.6 Real close gate
- **Depends on:** T-5.4
- **Files:** `postmortem-gate.ts`, `__tests__/postmortem-gate.api.test.ts`
- **Do:** replace the stub with plan §7.4 (read status in caller's `tx`, `evaluateCloseGate`). Signature unchanged.
- **Covers:** PM-5, TP-R20, TP-R21, TP-R22, UC-12, rule 4
- **Done when:** TC-5.6-* pass, tested through the incidents Close endpoint; incidents gate-stub tests updated to the real behaviour.

### [ ] T-5.7 Markdown export endpoint
- **Depends on:** T-5.2, T-3.3
- **Files:** `postmortem.service.ts` (`exportMarkdown`), controller, routes
- **Do:** `GET .../postmortem/export.md` with headers from spec UC-13; same access as T-5.2.
- **Covers:** PM-7, UC-13
- **Done when:** TC-5.7-* pass.

### [ ] T-5.8 Published postmortems list
- **Depends on:** T-5.4
- **Files:** `postmortem.repository.ts` (`listPublished`), `postmortem.service.ts`, controller, routes (`/postmortems`)
- **Do:** `GET /postmortems` per plan §7.3 (P17 search, severity filter, newest `publishedAt` first).
- **Covers:** PM-6, OQ-8, UC-14
- **Done when:** TC-5.8-* pass.

### [ ] T-5.9 Seed postmortem demo data
- **Depends on:** T-5.5, T-5.6
- **Files:** `apps/api/prisma/seed.ts`
- **Do:** plan P18: notes (one back-filled, one edited), Draft postmortem on the `RESOLVED` SEV1 sample, new SEV2 sample resolved → Published postmortem with one follow-up → Closed. Only when `postmortems` is empty.
- **Covers:** NFR-7, P18
- **Done when:** TC-5.9-* pass.

---

## Phase 6 — Frontend (plan §8)

### [ ] T-6.1 Data hooks
- **Depends on:** T-5.8
- **Files:** `apps/web/src/features/timeline-postmortem/{api.ts,errors.ts}`
- **Do:** all hooks in plan §8.2 with the keys and invalidation rules of plan §8.3; error code → message map.
- **Covers:** contract C6
- **Done when:** TC-6.1-* pass.

### [ ] T-6.2 Timeline panel: filters, order, markers
- **Depends on:** T-6.1
- **Files:** `components/{TimelinePanel.tsx,TimelineFilters.tsx,TimelineEntryRow.tsx}`
- **Do:** category chips → `types`; newest-first default with toggle; local time; "System" author; "edited" and "back-filled" markers; plain-text note bodies.
- **Covers:** TL-4, NFR-6, UC-2
- **Done when:** TC-6.2-* pass.

### [ ] T-6.3 Note composer, edit and history
- **Depends on:** T-6.2
- **Files:** `components/{NoteComposer.tsx,NoteEditForm.tsx,HappenedAtInput.tsx,RevisionHistoryDialog.tsx}`
- **Do:** composer for IC / Comms Lead / Responder on non-Closed incidents; `datetime-local` → UTC (P12); inline edit on own notes incl. clearing back-fill; revision dialog; error messages.
- **Covers:** TL-2, TL-3, UC-3, UC-4, UC-5
- **Done when:** TC-6.3-* pass.

### [ ] T-6.4 Postmortem slot and page (view and create)
- **Depends on:** T-6.1
- **Files:** `components/{PostmortemSummaryCard.tsx,PostmortemStatusBadge.tsx,MarkdownView.tsx}`, `PostmortemPage.tsx`, `register.ts`, `apps/web/src/app/router.tsx`
- **Do:** `postmortem` slot (P14); route `/incidents/:ref/postmortem`; read-only render with safe Markdown (P11); "Create postmortem" for the IC on `RESOLVED`; not-found view.
- **Covers:** PM-1, PM-6, UC-6, UC-7
- **Done when:** TC-6.4-* pass.

### [ ] T-6.5 Section editing, save, conflict, regenerate
- **Depends on:** T-6.4
- **Files:** `components/SectionEditor.tsx`, `PostmortemPage.tsx`
- **Do:** Write / Preview per section; Save with `version`; conflict message with Reload and copy of local text; Regenerate with confirm; read-only for non-editors, non-`DRAFT` and Closed.
- **Covers:** PM-2, TP-R14, TP-R15, UC-8, UC-9
- **Done when:** TC-6.5-* pass.

### [ ] T-6.6 Status buttons, follow-ups, export
- **Depends on:** T-6.5
- **Files:** `components/{PostmortemActions.tsx,FollowUpList.tsx,AddFollowUpDialog.tsx}`
- **Do:** Submit / Return to draft / Publish per §4.5 (IC only); `POSTMORTEM_INCOMPLETE` lists missing sections; follow-up list and add dialog (owner picker from `['users',query]`); Export Markdown link.
- **Covers:** PM-3, PM-4, PM-7, UC-10, UC-11, UC-13
- **Done when:** TC-6.6-* pass.

### [ ] T-6.7 Close dialog hint
- **Depends on:** T-6.4
- **Files:** `components/PostmortemCloseHint.tsx`, `register.ts`, `apps/web/src/features/incidents/components/CloseDialog.tsx` (one slot line, plan §9 item 1)
- **Do:** P13 messages for SEV1/SEV2 and SEV3/SEV4; `POSTMORTEM_REQUIRED` from Close shows the link.
- **Covers:** PM-5, OQ-6, UC-12
- **Done when:** TC-6.7-* pass.

### [ ] T-6.8 Postmortems list page
- **Depends on:** T-6.1
- **Files:** `PostmortemsListPage.tsx`, `register.ts` (nav link), `apps/web/src/app/router.tsx`
- **Do:** table, search, severity filter, pagination; filters in the URL.
- **Covers:** PM-6, OQ-8, UC-14
- **Done when:** TC-6.8-* pass.

---

## Phase 7 — End-to-End and Wrap-Up

### [ ] T-7.1 End-to-end journeys
- **Depends on:** T-6.3, T-6.6, T-6.7, T-6.8, T-5.9
- **Files:** `e2e/timeline-postmortem.spec.ts`
- **Do:** the journeys in plan §11 against `docker compose up` + seed.
- **Covers:** TL-1 – TL-4, PM-1 – PM-7
- **Done when:** TC-7.1-* pass.

### [ ] T-7.2 Module wrap-up
- **Depends on:** T-7.1
- **Files:** `README.md`, `modules/timeline-postmortem/tasks.md`
- **Do:** `npm run lint`, `npm test` (coverage gate), `npm run test:e2e`, `prisma migrate diff` clean; README section on postmortems and the close gate; tick all tasks.
- **Done when:** TC-7.2-* pass; every test case in `testcases.md` passes.

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| TL-1 | T-1.1, T-2.1 (guards), T-7.1 (auto entries were built with incidents) |
| TL-2 | T-1.1, T-3.1, T-4.2, T-6.3 |
| TL-3 / rule 6 | T-2.1, T-3.1, T-4.3, T-4.4, T-6.3 |
| TL-4 | T-1.1, T-4.1, T-6.2 |
| PM-1 / rule 5 | T-5.1, T-6.4 |
| PM-2 | T-1.2, T-3.2, T-5.1, T-5.3, T-6.5 |
| PM-3 | T-5.5, T-6.6 |
| PM-4 | T-3.1, T-5.4, T-6.6 |
| PM-5 / rule 4 | T-3.1, T-5.6, T-6.7 |
| PM-6 | T-5.2, T-5.8, T-6.4, T-6.8 |
| PM-7 | T-3.3, T-5.7, T-6.6 |
| Rule 7 | T-4.2, T-4.3, T-5.3 – T-5.5 |
| NFR-2 | T-4.3, T-5.1, T-5.4 |
| NFR-5 | T-3.1 – T-3.3, T-7.2 |
| NFR-6 | T-3.2, T-3.3, T-6.2, T-6.3 |

## Next Step

Approved. Next: `modules/timeline-postmortem/testcases.md`.
