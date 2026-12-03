# modules/timeline-postmortem/plan.md — Timeline and Postmortem: Architecture and Approach

Status: **APPROVED** (2026-12-03, product owner: recommended answer accepted for every plan decision; plan, tasks and test cases generated in one pass at the product owner's request)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (approved). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved, incl. §10 cross-module contract). Builds on the early timeline parts in [`modules/incidents/plan.md`](../incidents/plan.md) §4.4 and the auth Phase 0 foundation.

---

## 1. Plan Decisions

Each decision took the recommended option.

| # | Question | Decision | Why |
|---|----------|----------|-----|
| P1 | What exists already when this module starts? | The full `timeline_entries` table, all 17 `TimelineEntryType` values and `details` schemas, `timelineService.record`, `formatTimelineEntry`, the paginated `GET /incidents/:id/timeline`, the gate stub and a read-only `TimelinePanel` (incidents plan §4.4, §6.2). This plan only **adds** to them; no rewrite | Spec §9.3 build split |
| P2 | How do writes keep contract C1 order (`403` before `409`)? | Every write: `runInTransaction` → `incidentService.lockForUpdate(tx, id)` (`404`) → load target (`404`) → role / author check (`403`) → `status === CLOSED` → `409 INCIDENT_CLOSED` → other `409`s → `400 INVALID_HAPPENED_AT`. `assertWritable` is not used here | Same answer as incidents plan §5.3. Spec TP-R8 wording updated to match (§10) |
| P3 | Order of the postmortem `409`s? | `INCIDENT_CLOSED` → `POSTMORTEM_EDIT_CONFLICT` (stale `version`) → `POSTMORTEM_NOT_EDITABLE` / `INVALID_TRANSITION` → `POSTMORTEM_INCOMPLETE` | A stale client should reload before any other message makes sense. Deterministic order makes tests exact |
| P4 | Optimistic locking for postmortems? | Incident row lock (P2) serializes writers. Inside the lock the service compares `body.version` with the row; mismatch → `409 POSTMORTEM_EDIT_CONFLICT { currentVersion }`. The update also uses `WHERE id = ? AND version = ?` as a second guard | TP-R15. Lock + compare is simple and race-free |
| P5 | Postmortem content patch with no real change? | No write, no `version` bump, no event; `200` with the current view. A matching `version` is still required | Same no-op style as notes (UC-4) and incidents (IN-R13). Avoids false conflicts for other editors |
| P6 | Do follow-up actions bump the postmortem `version`? | No. Follow-ups are a live list owned by `actions`, not postmortem content | Spec §4.4. Adding a follow-up must not cause edit conflicts for people typing in sections |
| P7 | DB-level guards for append-only? | Migration adds: trigger `timeline_entries_guard_update` (auto entries immutable; for notes only `body`, `occurred_at`, `edited_at` may change); `CHECK` that `body` is set exactly when `type = 'NOTE'`; no-delete triggers on `timeline_note_revisions` and `postmortems` | TP-R3, TP-R11. Defence in depth, same style as incidents P7 |
| P8 | FK from `action_items.postmortem_id`? | This module's migration adds `FOREIGN KEY (postmortem_id) REFERENCES postmortems(id) ON DELETE RESTRICT` (the `actions` build, 4th, has no `postmortems` table to point at) | Actions spec §4 field rule "FK → Postmortem" |
| P9 | `happenedAt` limits? | Pure `happenedAtBounds(incidentCreatedAt, now)` → `{ min: createdAt − 7 d, max: now + 1 min }`. Checked in the service after all `409`s with the injected clock | TP-R6, OQ-1, contract C1 (DB-dependent `400` last) |
| P10 | Snapshot and export: where and how? | Pure functions in `timeline-postmortem.domain.ts`: `buildTimelineSnapshot(entries, now)` and `renderPostmortemMarkdown(input)`. Both use `formatUtc(date)` → `YYYY-MM-DD HH:mm` and the shared `formatTimelineEntry` and `TIMELINE_TYPE_LABELS` | Spec §4.6, UC-13. Pure means unit-testable (NFR-5) |
| P11 | Markdown rendering in the web app? | `react-markdown` + `remark-gfm`, **no** `rehype-raw`; `urlTransform` keeps only `http`, `https`, `mailto` links, others become `#`. Editor is a `textarea` with Write / Preview tabs | Spec §10 stored-XSS rule; §13 no WYSIWYG |
| P12 | "Happened at" picker? | Native `<input type="datetime-local">` in local time, converted to a UTC ISO string before sending; empty means none | NFR-6. No new date library |
| P13 | Close dialog warning and gate message? | Incidents' `CloseDialog` renders `<IncidentSlot name="close-dialog-hint" />`. This module registers `PostmortemCloseHint` there: SEV1/SEV2 without Published → "Publish the postmortem first" + link; SEV3/SEV4 with Draft / In Review → "the draft will freeze" warning | Spec §8 "Close dialog hint", incidents P10 slot registry. One-line change in incidents code (§9) |
| P14 | Postmortem on the incident page? | Register a `postmortem` slot on the detail page: status badge + "Open postmortem" link, or "Create postmortem" button for the IC on `RESOLVED` | Spec §8; keeps the detail page owned by incidents |
| P15 | `revisionCount` and `editedAt` in `TimelineEntryView`? | Timeline query adds `_count: { revisions }`. Auto entries always `0` / `null` | Spec §7.2 |
| P16 | `?types=` parsing? | Shared `timelineQuerySchema`: `types` is a comma-separated string, split, trimmed, each a `TimelineEntryType`, de-duplicated; unknown → `400 VALIDATION_ERROR` | Spec UC-2, §7 says comma-separated |
| P17 | Postmortems list `q`? | `^(INC-)?0*\d+$` (case-insensitive) → match on incident `seq` **or** title `ILIKE`; anything else → title `ILIKE %q%` only. Filter `severity` (multi, P9 helper of incidents) | UC-14 |
| P18 | Seed? | Extend seed: notes on sample incidents (one back-filled, one edited); a `RESOLVED` SEV1 sample gets a Draft postmortem; a new SEV2 sample is resolved, gets a Published postmortem with one follow-up, then is Closed. Runs only if `postmortems` is empty | Demo and end-to-end data; re-runs add nothing |

## 2. Approach Overview

Seven phases, built in order. Each ends with passing tests.

| Phase | Builds | Why this order |
|-------|--------|----------------|
| **1 — Shared contracts** | Postmortem enums, schemas, views, error codes, timeline query / note schemas, type categories and labels | API and web both import them |
| **2 — Data model** | `Postmortem`, `TimelineNoteRevision`, raw SQL guards, `action_items` FK | Every flow needs the tables |
| **3 — Pure domain** | Bounds, note diff, transitions, required sections, gate, view rule, snapshot, Markdown export | Pure rules first, unit-tested alone |
| **4 — Timeline backend** | Type filter, add note, edit note + revisions, revisions endpoint | Smaller; postmortem snapshot reads notes |
| **5 — Postmortem backend** | Create, read, edit, regenerate, status, follow-ups, real gate, export, list, seed | Server is the authority (NFR-1) |
| **6 — Frontend** | Timeline panel upgrade, note composer, postmortem slot + page, close hint, list page | Uses the finished API |
| **7 — End-to-end and wrap-up** | Playwright journeys, coverage, README | Proves the module end to end |

## 3. Phase 1 — Shared Contracts (`packages/shared`)

| File | Exports |
|------|---------|
| `src/timeline/categories.ts` | `TIMELINE_TYPE_LABELS: Record<TimelineEntryType, string>` (e.g. `SEVERITY_CHANGED` → `Severity changed`), `TIMELINE_CATEGORIES` (spec §8 table, category → types) |
| `src/timeline/schemas.ts` | `timelineQuerySchema` (`order`, `page`, `pageSize`, `types` per P16), `noteBodySchema` (trim, 1–5000), `createNoteSchema { body, happenedAt? }` (ISO datetime), `updateNoteSchema { body?, happenedAt?: string \| null }` |
| `src/timeline/types.ts` | Add `TimelineNoteRevisionView`. `TimelineEntryView` already has `editedAt`, `revisionCount`, `isBackfilled` |
| `src/postmortem/enums.ts` | `PostmortemStatus` (`CONTEXT.md` §6.2), `POSTMORTEM_SECTIONS` (PM-2 order: `summary`, `impact`, `rootCause`, `trigger`, `resolution`, `timeline`, `whatWentWell`, `whatWentWrong`, `lessonsLearned`), `SECTION_LABELS`, `REQUIRED_SECTIONS` (`summary`, `impact`, `rootCause`, `resolution`) |
| `src/postmortem/schemas.ts` | `sectionSchema` (≤ 20,000), `timelineSectionSchema` (≤ 100,000), `updatePostmortemSchema` (`version` int ≥ 1 + optional sections), `regenerateTimelineSchema { version }`, `changePostmortemStatusSchema { status, version }`, `createFollowUpSchema` (re-exports the `actions` create shape without `type`), `postmortemListQuerySchema` (`q`, `severity` multi, pagination) |
| `src/postmortem/types.ts` | `PostmortemView`, `PostmortemSections`, `PublishedPostmortemSummary` (spec §7.2, UC-14) |
| `src/errors.ts` | Add `INVALID_HAPPENED_AT`, `ENTRY_NOT_EDITABLE`, `INCIDENT_NOT_RESOLVED`, `POSTMORTEM_EXISTS`, `POSTMORTEM_NOT_EDITABLE`, `POSTMORTEM_INCOMPLETE`, `POSTMORTEM_EDIT_CONFLICT` |
| `src/events.ts` (domain event types) | `timeline.entry-edited`, `postmortem.created`, `postmortem.updated`, `postmortem.status-changed` payload types (contract C5, no free text) |

## 4. Phase 2 — Data Model

### 4.1 Prisma models

```prisma
enum PostmortemStatus { DRAFT IN_REVIEW PUBLISHED }

model TimelineNoteRevision {
  id         String        @id @default(uuid()) @db.Uuid
  entryId    String        @map("entry_id") @db.Uuid
  body       String
  occurredAt DateTime      @map("occurred_at") @db.Timestamptz
  replacedAt DateTime      @map("replaced_at") @db.Timestamptz
  entry      TimelineEntry @relation(fields: [entryId], references: [id], onDelete: Restrict)

  @@index([entryId, replacedAt])
  @@map("timeline_note_revisions")
}

model Postmortem {
  id                 String           @id @default(uuid()) @db.Uuid
  incidentId         String           @unique @map("incident_id") @db.Uuid
  status             PostmortemStatus @default(DRAFT)
  version            Int              @default(1)
  summary            String           @default("")
  impact             String           @default("")
  rootCause          String           @default("") @map("root_cause")
  trigger            String           @default("")
  resolution         String           @default("")
  timeline           String           @default("")
  whatWentWell       String           @default("") @map("what_went_well")
  whatWentWrong      String           @default("") @map("what_went_wrong")
  lessonsLearned     String           @default("") @map("lessons_learned")
  timelineSnapshotAt DateTime         @map("timeline_snapshot_at") @db.Timestamptz
  createdById        String           @map("created_by_id") @db.Uuid
  updatedById        String           @map("updated_by_id") @db.Uuid
  submittedAt        DateTime?        @map("submitted_at") @db.Timestamptz
  publishedAt        DateTime?        @map("published_at") @db.Timestamptz
  publishedById      String?          @map("published_by_id") @db.Uuid
  createdAt          DateTime         @default(now()) @map("created_at") @db.Timestamptz
  updatedAt          DateTime         @updatedAt @map("updated_at") @db.Timestamptz
  incident           Incident         @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  createdBy          User             @relation("PostmortemCreatedBy", fields: [createdById], references: [id], onDelete: Restrict)
  updatedBy          User             @relation("PostmortemUpdatedBy", fields: [updatedById], references: [id], onDelete: Restrict)
  publishedBy        User?            @relation("PostmortemPublishedBy", fields: [publishedById], references: [id], onDelete: Restrict)

  @@index([status, publishedAt])
  @@map("postmortems")
}
```

`TimelineEntry` gets the back-relation `revisions TimelineNoteRevision[]`; `Incident` gets `postmortem Postmortem?`; `User` gets the three back-relations. No column change on existing tables.

### 4.2 Raw SQL (own migration, after the generated one)

```sql
ALTER TABLE timeline_entries ADD CONSTRAINT timeline_entries_body_only_for_notes
  CHECK ((type = 'NOTE' AND body IS NOT NULL) OR (type <> 'NOTE' AND body IS NULL));      -- P7

CREATE FUNCTION timeline_entries_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.type <> 'NOTE' THEN RAISE EXCEPTION 'auto timeline entries are immutable'; END IF;
  IF NEW.id <> OLD.id OR NEW.seq <> OLD.seq OR NEW.incident_id <> OLD.incident_id
     OR NEW.type <> OLD.type OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
     OR NEW.recorded_at <> OLD.recorded_at OR NEW.details IS DISTINCT FROM OLD.details THEN
    RAISE EXCEPTION 'only body, occurred_at and edited_at of a note may change';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER timeline_entries_guard_update BEFORE UPDATE ON timeline_entries
  FOR EACH ROW EXECUTE FUNCTION timeline_entries_guard_update();                         -- P7

CREATE FUNCTION forbid_delete() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION '% rows cannot be deleted', TG_TABLE_NAME; END $$;
CREATE TRIGGER timeline_note_revisions_no_delete BEFORE DELETE ON timeline_note_revisions
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER postmortems_no_delete BEFORE DELETE ON postmortems
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();                                         -- P7

ALTER TABLE action_items ADD CONSTRAINT action_items_postmortem_id_fkey
  FOREIGN KEY (postmortem_id) REFERENCES postmortems(id) ON DELETE RESTRICT;             -- P8
```

`TRUNCATE` in tests still works (row triggers don't fire). `prisma migrate diff` must stay clean (incidents plan §9 risk applies).

## 5. Phase 3 — Pure Domain (`timeline-postmortem.domain.ts`)

No I/O. 100% branch coverage target.

| Function | Returns / rule |
|----------|----------------|
| `happenedAtBounds(incidentCreatedAt, now)` | `{ min: createdAt − 7 d, max: now + 1 min }` (TP-R6) |
| `isWithinBounds(at, bounds)` | `min ≤ at ≤ max` (both ends inclusive) |
| `diffNoteEdit(entry, patch)` | `{ changed: false }` or `{ changed: true, body, occurredAt }`. `happenedAt: null` → `occurredAt = recordedAt`; `undefined` → unchanged; body compared after trim (UC-4) |
| `POSTMORTEM_TRANSITIONS` + `checkPostmortemTransition(from, to)` | `ok` or `{ code: 'INVALID_TRANSITION', details: { from, to, allowed } }` per spec §4.5 |
| `missingRequiredSections(sections)` | Names of `REQUIRED_SECTIONS` that are empty after trim (TP-R17) |
| `evaluateCloseGate(severity, postmortemStatus \| null)` | Spec §4.7 table |
| `canViewPostmortem(status, role \| null)` | `PUBLISHED` → `true`; else `role !== null` (TP-R19) |
| `isPostmortemEditorRole(role)` | `COMMANDER`, `COMMS_LEAD`, `RESPONDER` (TP-R14) |
| `formatUtc(date)` | `YYYY-MM-DD HH:mm` in UTC |
| `buildTimelineSnapshot(entries, now)` | Spec §4.6: header line, bullets, note body continuation lines indented 2 spaces, ` (back-filled)` suffix, postmortem types skipped, truncation at 100,000 chars keeping the oldest entries plus the truncation line |
| `renderPostmortemMarkdown({ incident, postmortem, commander, followUps })` | Spec UC-13 layout; banner `**DRAFT**` / `**IN REVIEW**`; follow-ups table with `|` escaped in cells; `—` for missing values |
| `parsePostmortemQuery(q)` | `{ seq?: number, title: string }` (P17) |

## 6. Phase 4 — Timeline Backend

### 6.1 Files (added to the early folder)

```
apps/api/src/modules/timeline-postmortem/
├── timeline.repository.ts     # + type filter, insertNote, updateNote, insertRevision, listRevisions, _count
├── timeline.service.ts        # + addNote, editNote, listRevisions
├── timeline.controller.ts     # + handlers
├── timeline.routes.ts         # + routes below
├── timeline.views.ts          # row → TimelineEntryView (isBackfilled, revisionCount)
└── timeline-postmortem.domain.ts
```

### 6.2 Flows

| Endpoint | Steps |
|----------|-------|
| `GET /incidents/:incidentId/timeline` | Zod `timelineQuerySchema` → incident exists (`404`) → `WHERE type IN (...)` when `types` given → TP-R9 order (`asc` default; `desc` reverses all three keys) |
| `POST .../timeline/notes` (UC-3) | Zod → `lockForUpdate` (`404`) → `requireIncidentRole([COMMANDER, COMMS_LEAD, RESPONDER])` (`403`) → `CLOSED` → `409` → bounds check (`400 INVALID_HAPPENED_AT { min, max }`) → `insertNote` (`occurredAt = happenedAt ?? now`, `recordedAt = now`, `details = {}`) → `queueEvent(timeline.entry-created { entryId, type: NOTE })` → `201` |
| `PATCH .../timeline/notes/:entryId` (UC-4) | Zod → `lockForUpdate` → entry by id **and** incident (`404`) → `actorId === user.id` else `403` → `CLOSED` → `409` → `type !== NOTE` → `409 ENTRY_NOT_EDITABLE` → bounds (only if `happenedAt` is a string) → `diffNoteEdit`; no change → `200` current view → else `insertRevision(old body, old occurredAt, replacedAt = now)`, update `body`, `occurredAt`, `editedAt = now` → `queueEvent(timeline.entry-edited)` → `200` |
| `GET .../timeline/notes/:entryId/revisions` (UC-5) | Zod → incident (`404`) → entry by id and incident (`404`) → `type !== NOTE` → `409 ENTRY_NOT_EDITABLE` → revisions `replacedAt DESC` |

A non-author editing an auto entry gets `403` (author check comes before `ENTRY_NOT_EDITABLE`, C1). System entries (`actorId = null`) → `403` for everyone.

## 7. Phase 5 — Postmortem Backend

### 7.1 Files

```
apps/api/src/modules/timeline-postmortem/
├── postmortem.repository.ts   # by incident, create, update with version guard, published list
├── postmortem.service.ts      # create, get, update, regenerateTimeline, changeStatus, createFollowUp, export, listPublished
├── postmortem.views.ts        # row + incident + users + follow-ups → PostmortemView
├── postmortem.controller.ts
├── postmortem.routes.ts       # /incidents/:incidentId/postmortem/*, /postmortems
└── postmortem-gate.ts         # stub replaced by the real gate
```

### 7.2 Write flows

All in `runInTransaction`, order per P2 / P3. Each logs `info { event, actorId, incidentId, postmortemId }` after commit (no section text).

| Flow | Role check (`403`) | `409` checks after `INCIDENT_CLOSED` | Write | Timeline / event |
|------|--------------------|--------------------------------------|-------|------------------|
| Create (UC-6) | `COMMANDER` | status ≠ `RESOLVED` → `INCIDENT_NOT_RESOLVED`; row exists → `POSTMORTEM_EXISTS { postmortemId }` | Load entries, `buildTimelineSnapshot`, insert `DRAFT`, `version 1`, `createdById = updatedById = user` | `record(POSTMORTEM_CREATED { postmortemId })` / `postmortem.created` |
| Edit (UC-8) | Editor role (TP-R14) | version → `POSTMORTEM_EDIT_CONFLICT { currentVersion }`; status ≠ `DRAFT` → `POSTMORTEM_NOT_EDITABLE` | P5 no-op check; update changed sections, `version + 1`, `updatedById` | — / `postmortem.updated` |
| Regenerate (UC-9) | Editor role | as Edit | New snapshot, `timelineSnapshotAt = now`, `version + 1` (always, even if text is equal) | — / `postmortem.updated` |
| Status (UC-10) | `COMMANDER` | version; `checkPostmortemTransition`; to `IN_REVIEW`/`PUBLISHED` → `missingRequiredSections` → `POSTMORTEM_INCOMPLETE { missingSections }` | Set status, `version + 1`; `IN_REVIEW` → `submittedAt = now`; `PUBLISHED` → `publishedAt`, `publishedById` | `record(POSTMORTEM_STATUS_CHANGED { postmortemId, from, to })` / `postmortem.status-changed` |
| Follow-up (UC-11) | Editor role | status ≠ `DRAFT` → `POSTMORTEM_NOT_EDITABLE` | `actionService.createFollowUp(tx, { incidentId, postmortemId, ..., actorId })` (its own `400`s pass through unchanged) | `ACTION_CREATED` and `action.created` by `actions` / no postmortem event (P6) |

Postmortem missing on Edit / Regenerate / Status / Follow-up → `404 NOT_FOUND` (before `403`, C1).

Closed incident: the `CLOSED` check runs before every postmortem check, so a frozen postmortem in any status gets `409 INCIDENT_CLOSED` (TP-R20). Regression to `MONITORING` changes nothing here (TP-R21); only Create needs `RESOLVED`.

### 7.3 Read flows

| Endpoint | How |
|----------|-----|
| `GET .../postmortem` (UC-7) | Incident (`404`) → postmortem (`404`) → `canViewPostmortem(status, getRole(...))` else `404` → view with `actionService.listByPostmortem` and `userService.getSummariesByIds` |
| `GET .../postmortem/export.md` (UC-13) | Same access → `renderPostmortemMarkdown` with `participantService.getCommander` → `text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="INC-0042-postmortem.md"` |
| `GET /postmortems` (UC-14) | `status = PUBLISHED` only, join incident; `parsePostmortemQuery` (P17); `severity IN`; order `publishedAt DESC, id`; paginated |

### 7.4 Real close gate (UC-12)

`postmortemGate.canClose(tx, { incidentId, severity })` reads `postmortems.status` for the incident **inside the caller's transaction**. The incidents Close flow already holds the incident row lock, and every postmortem write takes the same lock first (P2), so the status can't change between the gate and the Close. Result = `evaluateCloseGate(severity, status ?? null)`; `ok: false` carries `details { severity, postmortemStatus }`. Same signature as the stub, so incidents code does not change.

### 7.5 Seed (P18)

Extends `prisma/seed.ts` through the services (so timeline entries and events match). Runs only if `postmortems` is empty.

## 8. Phase 6 — Frontend

### 8.1 Routes and slots

| Route / slot | Component | Who sees it |
|--------------|-----------|-------------|
| `/incidents/:ref/postmortem` | `PostmortemPage` | Participants; anyone if Published (`404` → "not found" view) |
| `/postmortems` | `PostmortemsListPage` | Logged in. Nav link "Postmortems" |
| Detail slot `timeline` | `TimelinePanel` (upgraded) | Logged in |
| Detail slot `postmortem` | `PostmortemSummaryCard` (P14) | Logged in (shows status only if visible) |
| Slot `close-dialog-hint` | `PostmortemCloseHint` (P13) | IC in the Close dialog |

### 8.2 Feature folder

```
apps/web/src/features/timeline-postmortem/
├── api.ts            # useTimeline(id, { types, order }), useAddNote, useEditNote, useNoteRevisions,
│                     # usePostmortem, useCreatePostmortem, useUpdatePostmortem, useRegenerateTimeline,
│                     # useChangePostmortemStatus, useCreateFollowUp, usePublishedPostmortems, exportUrl
├── components/       # TimelinePanel, TimelineFilters, TimelineEntryRow, NoteComposer, NoteEditForm,
│                     # RevisionHistoryDialog, HappenedAtInput, PostmortemStatusBadge, SectionEditor,
│                     # MarkdownView, PostmortemActions, FollowUpList, AddFollowUpDialog,
│                     # PostmortemSummaryCard, PostmortemCloseHint
├── PostmortemPage.tsx, PostmortemsListPage.tsx
├── register.ts       # registers slots and the nav link
└── errors.ts         # error code → message
```

### 8.3 Data and caching (contract C6)

- Timeline key `['incidents','detail',id,'timeline', { types, order }]`; invalidating the 4-part prefix refreshes every filter.
- Postmortem key `['incidents','detail',id,'postmortem']`; list key `['postmortems','list',filters]`.
- Mutations: note add / edit → invalidate the timeline prefix. Postmortem create / edit / regenerate / status → `setQueryData` with the returned view, invalidate timeline prefix and `['postmortems','list']`. Follow-up → invalidate postmortem and `['incidents','detail',id,'actions']`.
- Draft section edits are held in local form state (React Hook Form) until Save; a background refetch does not overwrite unsaved text. On `POSTMORTEM_EDIT_CONFLICT` the page shows "Someone else changed this postmortem" with a Reload button (keeps the user's text in a copy box).

### 8.4 UI behaviour

- Timeline: default newest first (spec §8), toggle to oldest first. Category chips map to `types` (spec §8 table). Local time via `Intl.DateTimeFormat`. "edited" marker opens `RevisionHistoryDialog`; "back-filled" marker shows recorded time in a tooltip. Note bodies render as plain text (`white-space: pre-wrap`).
- Note composer and edit controls: hidden for Observers, non-participants and `CLOSED`; edit shown only on own notes. Error messages for `INVALID_HAPPENED_AT` (shows min / max in local time), `INCIDENT_CLOSED`.
- Postmortem page: sections in PM-2 order; Write / Preview tabs (P11); buttons per role and §4.5 (Save, Regenerate timeline with confirm, Submit for review, Return to draft, Publish, Add follow-up, Export Markdown). Read-only render when not `DRAFT`, when Closed, or for non-editors. `POSTMORTEM_INCOMPLETE` lists missing sections and focuses the first.
- Layout works at 1280 px and 768 px (NFR-4).

## 9. Changes to Other Modules' Code (in this build)

Additions only, listed so scope is clear.

1. **`incidents`**: `CloseDialog` renders `<IncidentSlot name="close-dialog-hint" />` (P13). No behaviour change when nothing is registered.
2. **`actions`**: none in code; the FK constraint on `action_items.postmortem_id` is added by this module's migration (P8).
3. **`realtime`** (built next): its invalidation map should also invalidate `['incidents','detail',id,'postmortem']` on `action:created` / `action:updated` when the action has a `postmortemId`, so follow-up lists refresh for other viewers. To raise in the `realtime` plan.
4. **seed**: extended (P18).

## 10. Changes to Approved Files

Applied 2026-12-03 with the product owner's acceptance of the recommended answers.

1. **`spec.md` TP-R8 and §9.2**: "starts with `assertWritable`" replaced by "`lockForUpdate`, then the `CLOSED` check after the `403` checks" (P2). Same outcome, but keeps contract C1 order. 
2. **`CONTEXT.md` §5**: `TimelineNoteRevision` row (spec §12 item 1).
3. **`REQUIREMENTS.md` NFR-6**: UTC rule for times inside stored text (spec §12 item 3).

## 11. Testing Approach

Detailed cases go in `testcases.md`.

| Level | What |
|-------|------|
| Unit | Every function in §5 (bounds edges, transitions 3×3 table, gate 4×4 table, snapshot format and truncation, Markdown layout); shared schemas (`types` parsing, lengths) |
| Integration (Supertest + test DB) | Every endpoint and UC criterion; C1 check order with combined failures; no-ops; version conflicts with two agents; events after commit (bus spy) and none on rollback; DB guards (update trigger, check, no-delete, FK); gate through the incidents Close endpoint |
| Frontend (RTL) | Filters ↔ query, markers, composer visibility, edit flow, revision dialog, section editor + preview sanitization, conflict and incomplete messages, buttons per role/status, close hint, list page |
| End-to-end | SEV2: resolve → postmortem → follow-up → review → publish → close; SEV1 close blocked then allowed; Observer read-only; Member sees Published in `/postmortems`; note back-fill + edit history |

## 12. Logging

`info` on note add / edit and on each postmortem write: `{ event, actorId, incidentId, entryId | postmortemId }`. Never log note bodies or section text (spec §10).

## 13. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Incident row lock for postmortem writes | Serializes with Close and with each other; makes the gate race-free | Writes on one incident wait. Fine at demo scale |
| `version` bump on every change | Clear conflict detection | Two people editing different sections still conflict; they reload and re-save. Acceptable for v1 (no field-level merge) |
| Snapshot is static text | Matches spec §4.6; editors can regenerate | Regenerate overwrites manual edits to that section (UI confirm) |
| Update trigger on `timeline_entries` | Append-only enforced in DB | Any future data fix needs an explicit migration that disables the trigger |
| FK added after `actions` exists | Correct integrity | Migration fails if bad `postmortem_id` data exists; there is none, because only `createFollowUp` sets it |

## 14. Next Step

Approved. Next: `modules/timeline-postmortem/tasks.md`.
