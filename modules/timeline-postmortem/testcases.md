# modules/timeline-postmortem/testcases.md — Timeline and Postmortem: Test Cases

Status: **APPROVED** (2026-12-03, product owner: recommended answers accepted; generated in one pass with plan and tasks at the product owner's request)
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) and [`tasks.md`](./tasks.md) (both approved). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-4.2-03` belongs to task T-4.2. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `I` API integration (Vitest + Supertest + test DB) · `D` DB constraint (Vitest + test DB, raw SQL) · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright) · `M` manual check
- **Covers:** requirement (`TL-n`, `PM-n`, `NFR-n`), rule (`TP-Rn`), use case (`UC-n`), decision (`Tn`, `OQ-n`, plan `Pn`) or contract item (`C1`–`C6`).
- Time-based cases use the injected clock, fixed at `t0 = 2026-12-03T10:00:00Z` unless stated. No real waiting.
- "Error `X`" means the response body is `{ "error": { "code": "X", ... } }` per `CONTEXT.md` §6.4.
- "Event spy" = a test listener on the domain event bus. "After commit" means the spy sees nothing before the transaction ends and nothing at all on rollback.
- Default fixtures (all active users):
  - Users: `ic` (Commander), `comms` (Comms Lead), `resp` (Responder), `obs` (Observer), `outsider` (Member, not a participant), `admin` (Admin, not a participant).
  - Incidents (declared at `t0 − 2 h`, participants as above): `incOpen` SEV2 `INVESTIGATING`; `incResolved` SEV2 `RESOLVED`; `incClosed` SEV3 `CLOSED`.
  - `pmDraft` = Draft postmortem on `incResolved` (created through the API); `pmFull` = `pmDraft` with all four required sections filled.

---

## Phase 1 — Shared Contracts

### T-1.1 Shared timeline additions

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | U | Every `TimelineEntryType` value | Has a non-empty label in `TIMELINE_TYPE_LABELS` and is in exactly one category of `TIMELINE_CATEGORIES` | TL-4, spec §8 |
| TC-1.1-02 | U | `TIMELINE_CATEGORIES` | 7 categories with the exact type lists of spec §8 | TL-4 |
| TC-1.1-03 | U | `timelineQuerySchema` with `types: "NOTE,STATUS_CHANGED"` | `types = ['NOTE','STATUS_CHANGED']` | UC-2, P16 |
| TC-1.1-04 | U | `types: " NOTE , NOTE "` | `['NOTE']` (trimmed, de-duplicated) | P16 |
| TC-1.1-05 | U | `types: "NOTE,BOGUS"` / `types: ""` | Rejected / rejected | UC-2 |
| TC-1.1-06 | U | `timelineQuerySchema` with `{}` | `order 'asc'`, `page 1`, `pageSize 20`, no `types` | UC-2, CONTEXT §6.4 |
| TC-1.1-07 | U | `noteBodySchema` with `"  hi  "` / `""` / `"   "` / 5000 chars / 5001 chars | `"hi"` / reject / reject / accept / reject | TP-R5 |
| TC-1.1-08 | U | `createNoteSchema` with `happenedAt: "2026-12-03T09:00:00Z"` / `"yesterday"` | Accept / reject | TL-2 |
| TC-1.1-09 | U | `updateNoteSchema` with `{}` / `{ happenedAt: null }` / `{ body: "x" }` | All accepted (empty patch is a no-op, UC-4) | UC-4 |

### T-1.2 Shared postmortem contracts

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `POSTMORTEM_SECTIONS` | Exactly the nine sections in PM-2 order: `summary, impact, rootCause, trigger, resolution, timeline, whatWentWell, whatWentWrong, lessonsLearned` | PM-2 |
| TC-1.2-02 | U | `REQUIRED_SECTIONS` | `summary, impact, rootCause, resolution` | TP-R17, OQ-5 |
| TC-1.2-03 | U | `updatePostmortemSchema` without `version` / with `version: 0` | Rejected / rejected | TP-R15 |
| TC-1.2-04 | U | `summary` 20,000 / 20,001 chars | Accept / reject | Spec §4.4 |
| TC-1.2-05 | U | `timeline` 100,000 / 100,001 chars | Accept / reject | Spec §4.4 |
| TC-1.2-06 | U | `updatePostmortemSchema` with unknown key `status` | Rejected (strict object; status changes use their own endpoint) | UC-8 |
| TC-1.2-07 | U | `changePostmortemStatusSchema` with `status: "ARCHIVED"` | Rejected | PM-4 |
| TC-1.2-08 | U | `postmortemListQuerySchema` with `severity=SEV1&severity=SEV2` / `severity=SEV9` | `['SEV1','SEV2']` / rejected | UC-14 |

---

## Phase 2 — Data Model

### T-2.1 Tables and DB guards

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | D | Run all migrations on an empty DB | Succeeds; tables `postmortems`, `timeline_note_revisions` exist; `prisma migrate diff` empty | T-2.1 |
| TC-2.1-02 | D | Insert two postmortems for one incident | Second insert fails (unique `incident_id`) | TP-R11 |
| TC-2.1-03 | D | `DELETE FROM postmortems WHERE ...` | Raises "postmortems rows cannot be deleted" | TP-R11 |
| TC-2.1-04 | D | `DELETE FROM timeline_note_revisions WHERE ...` | Raises | TP-R3 |
| TC-2.1-05 | D | `UPDATE timeline_entries SET details = '{}'` on a `STATUS_CHANGED` row | Raises "auto timeline entries are immutable" | TP-R3 |
| TC-2.1-06 | D | `UPDATE` a `NOTE` row's `body`, `occurred_at`, `edited_at` | Succeeds | TP-R3 |
| TC-2.1-07 | D | `UPDATE` a `NOTE` row's `actor_id` / `recorded_at` / `incident_id` | Raises each | TP-R3 |
| TC-2.1-08 | D | Insert `NOTE` with `body NULL`; insert `STATUS_CHANGED` with `body 'x'` | Both fail the `CHECK` | P7 |
| TC-2.1-09 | D | Set `action_items.postmortem_id` to a random UUID | Fails FK | P8 |
| TC-2.1-10 | D | Migration on a DB that already has incidents, timeline entries and actions with `postmortem_id NULL` | Succeeds, data unchanged | P8 |
| TC-2.1-11 | D | Test helper `truncate()` on all module tables | Works (row triggers don't block `TRUNCATE`) | Plan §4.2 |

---

## Phase 3 — Pure Domain

### T-3.1 Domain rules

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.1-01 | U | `happenedAtBounds(createdAt = t0 − 2 h, now = t0)` | `min = t0 − 2 h − 7 d`, `max = t0 + 1 min` | TP-R6, OQ-1 |
| TC-3.1-02 | U | `isWithinBounds` at exactly `min` / exactly `max` | `true` / `true` | TP-R6 |
| TC-3.1-03 | U | 1 ms before `min` / 1 ms after `max` | `false` / `false` | TP-R6 |
| TC-3.1-04 | U | `diffNoteEdit` with `{}` | `{ changed: false }` | UC-4 |
| TC-3.1-05 | U | `{ body: "  same text  " }` where current body is `"same text"` | `{ changed: false }` | UC-4 |
| TC-3.1-06 | U | `{ body: "new" }` | `changed`, new body, `occurredAt` unchanged | UC-4 |
| TC-3.1-07 | U | `{ happenedAt: null }` on a back-filled note | `changed`, `occurredAt = recordedAt` | UC-4 |
| TC-3.1-08 | U | `{ happenedAt: null }` on a note that is not back-filled | `{ changed: false }` | UC-4 |
| TC-3.1-09 | U | `{ happenedAt: X }` where `X` equals current `occurredAt` | `{ changed: false }` | UC-4 |
| TC-3.1-10 | U | `checkPostmortemTransition` for all 9 `(from, to)` pairs | `ok` only for `DRAFT→IN_REVIEW`, `IN_REVIEW→DRAFT`, `IN_REVIEW→PUBLISHED`; others `INVALID_TRANSITION` | PM-4, spec §4.5 |
| TC-3.1-11 | U | `DRAFT→PUBLISHED` | `details { from: DRAFT, to: PUBLISHED, allowed: [IN_REVIEW] }` | UC-10 |
| TC-3.1-12 | U | `PUBLISHED→DRAFT` | `allowed: []` | TP-R18 |
| TC-3.1-13 | U | `missingRequiredSections` with all four filled / `rootCause` = `"   "` / all empty | `[]` / `['rootCause']` / all four in `REQUIRED_SECTIONS` order | TP-R17 |
| TC-3.1-14 | U | `missingRequiredSections` with only `trigger` and `lessonsLearned` empty | `[]` (not required) | TP-R17 |
| TC-3.1-15 | U | `evaluateCloseGate` for all 4 severities × 4 states (`null`, `DRAFT`, `IN_REVIEW`, `PUBLISHED`) | Matches spec §4.7 table cell by cell (16 cases) | PM-5, TP-R22 |
| TC-3.1-16 | U | `canViewPostmortem` for `DRAFT`/`IN_REVIEW`/`PUBLISHED` × role `null`/`OBSERVER`/`COMMANDER` | Only `null` on non-Published is `false` | TP-R19 |
| TC-3.1-17 | U | `isPostmortemEditorRole` for each `IncidentRole` and `null` | `true` for `COMMANDER`, `COMMS_LEAD`, `RESPONDER` only | TP-R14, OQ-3 |
| TC-3.1-18 | U | `parsePostmortemQuery("INC-0042")` / `("inc-42")` / `("42")` / `("db outage")` | `{ seq: 42, ... }` ×3 / `{ title: "db outage" }` without `seq` | P17 |

### T-3.2 Timeline snapshot builder

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.2-01 | U | `formatUtc(2026-12-03T09:05:59.999Z)` | `2026-12-03 09:05` | TP-R26 |
| TC-3.2-02 | U | Snapshot of empty entry list at `t0` | Exactly `_Generated from the incident timeline on 2026-12-03 10:00 UTC. Edit freely._` + blank line, no bullets | Spec §4.6 |
| TC-3.2-03 | U | Entry `SEVERITY_CHANGED` by `Alice` at `09:00Z` | Bullet `- 2026-12-03 09:00 UTC · Severity changed · Alice: <formatTimelineEntry text>` | Spec §4.6 |
| TC-3.2-04 | U | Entry with `actor = null` | Author shown as `System` | Spec §4.6 |
| TC-3.2-05 | U | Note with body `"line1\nline2"` | Bullet text `line1`, next line `  line2` (two-space indent) | Spec §4.6 |
| TC-3.2-06 | U | Back-filled note | Bullet ends with ` (back-filled)`; bullet time is `occurredAt`, not `recordedAt` | Spec §4.6 |
| TC-3.2-07 | U | List includes `POSTMORTEM_CREATED` and `POSTMORTEM_STATUS_CHANGED` | Neither appears | Spec §4.6 step 1 |
| TC-3.2-08 | U | Entries given out of order | Output in TP-R9 order (`occurredAt`, `recordedAt`, `seq`), oldest first | TP-R9 |
| TC-3.2-09 | U | Entries totalling > 100,000 chars | Output ≤ 100,000 chars, keeps the oldest entries, last line `_… truncated, see the incident timeline._` | Spec §4.6 step 4 |
| TC-3.2-10 | U | Entries totalling exactly 100,000 chars | No truncation line | Spec §4.6 step 4 |

### T-3.3 Markdown export renderer

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.3-01 | U | Published postmortem of `INC-0042 "DB outage"` | First line `# INC-0042 — DB outage — Postmortem`; no status banner | UC-13 |
| TC-3.3-02 | U | Header block | Severity, incident status, postmortem status, IC name, declared / resolved / closed times as `YYYY-MM-DD HH:mm UTC`, published by and at | UC-13, TP-R26 |
| TC-3.3-03 | U | Incident not closed | Closed time shown as `—` | UC-13 |
| TC-3.3-04 | U | Draft / In Review postmortem | Contains `**DRAFT**` / `**IN REVIEW**` banner; no "published by" line | UC-13 |
| TC-3.3-05 | U | Sections | Nine `## <Section label>` headings in PM-2 order, each followed by its text (empty sections keep the heading) | UC-13, PM-2 |
| TC-3.3-06 | U | Two follow-ups, one with title `a|b` and no due date | Table columns title, owner, status, due date; `a\|b` escaped; due date `—` | UC-13 |
| TC-3.3-07 | U | No follow-ups | Follow-up section says `_None_` | UC-13 |

---

## Phase 4 — Timeline Backend

### T-4.1 Type filter and view fields

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.1-01 | I | `GET /incidents/:id/timeline` with no session | `401 UNAUTHENTICATED` | C1 |
| TC-4.1-02 | I | `outsider` and `admin` (non-participants) read `incOpen` timeline | `200` each | TP-R10, C2 |
| TC-4.1-03 | I | `?types=NOTE` on an incident with notes and auto entries | Only `NOTE` entries; `total` counts only them | UC-2, TL-4 |
| TC-4.1-04 | I | `?types=SEVERITY_CHANGED,STATUS_CHANGED` | Only those two types | UC-2 |
| TC-4.1-05 | I | `?types=BOGUS` | `400 VALIDATION_ERROR` | UC-2 |
| TC-4.1-06 | I | Unknown incident ID | `404 NOT_FOUND` | UC-2 |
| TC-4.1-07 | I | Back-filled note (`occurredAt` earlier than an older auto entry) | Listed before that auto entry (ordered by `occurredAt`) | TP-R9 |
| TC-4.1-08 | I | Two entries written in one transaction (same `recordedAt`, same `occurredAt`) | Ordered by `seq`; `?order=desc` reverses both | TP-R9 |
| TC-4.1-09 | I | View fields | Auto entry: `editedAt null`, `revisionCount 0`, `isBackfilled false`, `body null`. Back-filled note: `isBackfilled true` | Spec §7.2 |
| TC-4.1-10 | I | Pagination `pageSize=2&page=2` with 5 entries | Entries 3–4, `total 5` | CONTEXT §6.4 |

### T-4.2 Add a note

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.2-01 | I | `resp` posts `{ body: "Rolled back deploy" }` on `incOpen` | `201`; `type NOTE`, `actor = resp`, `occurredAt = recordedAt = t0`, `isBackfilled false` | TL-2, UC-3 |
| TC-4.2-02 | I | `ic` and `comms` post a note | `201` each | TP-R4 |
| TC-4.2-03 | I | `obs` posts a note | `403 FORBIDDEN`, `details.actualRole = OBSERVER` | TP-R4, T1 |
| TC-4.2-04 | I | `outsider` / `admin` posts a note | `403 FORBIDDEN` each (no Admin bypass) | TP-R4, C2 |
| TC-4.2-05 | I | `resp` posts on `incClosed` | `409 INCIDENT_CLOSED` | TP-R8, T2 |
| TC-4.2-06 | I | Body `""`, `"   "`, 5001 chars | `400 VALIDATION_ERROR` each | TP-R5 |
| TC-4.2-07 | I | `happenedAt = t0 − 1 h` | `201`; `occurredAt = t0 − 1 h`, `recordedAt = t0`, `isBackfilled true` | TL-2 |
| TC-4.2-08 | I | `happenedAt = t0 + 2 min` | `400 INVALID_HAPPENED_AT`, `details { min, max = t0 + 1 min }` | TP-R6 |
| TC-4.2-09 | I | `happenedAt` = declare time − 7 d − 1 s / − 7 d exactly | `400 INVALID_HAPPENED_AT` / `201` | TP-R6, OQ-1 |
| TC-4.2-10 | I | **Check order:** `obs` posts an empty body on `incClosed` | `400 VALIDATION_ERROR` (shape first) | C1 |
| TC-4.2-11 | I | **Check order:** `obs` posts valid body on `incClosed` | `403 FORBIDDEN` (before `409`) | C1, P2 |
| TC-4.2-12 | I | **Check order:** `resp` on `incClosed` with `happenedAt` in the future | `409 INCIDENT_CLOSED` (before DB-dependent `400`) | C1 |
| TC-4.2-13 | I | Unknown incident | `404 NOT_FOUND` | C1 |
| TC-4.2-14 | I | Event spy | One `timeline.entry-created { incidentId, actorId, occurredAt, entryId, type: NOTE }` after commit; payload has no body text | TP-R25, C5 |
| TC-4.2-15 | I | Log capture | `info` line with `event`, `actorId`, `incidentId`, `entryId`; note body not in any log line | Spec §10 |

### T-4.3 Edit own note

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.3-01 | I | `resp` edits own note body at `t0 + 5 min` | `200`; new body; `editedAt = t0 + 5 min`; `revisionCount 1` | TL-3, UC-4 |
| TC-4.3-02 | I | Revision content after TC-4.3-01 | One revision with **old** body, old `occurredAt`, `replacedAt = t0 + 5 min` | TP-R7, OQ-2 |
| TC-4.3-03 | I | Edit `happenedAt` to `t0 − 30 min` | `occurredAt` updated, `isBackfilled true`, revision saved | UC-4 |
| TC-4.3-04 | I | `{ happenedAt: null }` on a back-filled note | `occurredAt = recordedAt`, `isBackfilled false` | UC-4 |
| TC-4.3-05 | I | `{}` / identical body | `200`, `editedAt` unchanged, no revision, no event | UC-4 |
| TC-4.3-06 | I | `comms` edits `resp`'s note | `403 FORBIDDEN` | TP-R7 |
| TC-4.3-07 | I | `ic` / `admin` edits `resp`'s note | `403` each (no override) | TP-R7, spec §13 |
| TC-4.3-08 | I | `resp` removed from the incident, then edits own note | `200` (author need not be a participant) | TP-R7 |
| TC-4.3-09 | I | `ic` patches the `INCIDENT_DECLARED` entry they authored | `409 ENTRY_NOT_EDITABLE` | UC-4 |
| TC-4.3-10 | I | `resp` patches an auto entry authored by `ic` | `403 FORBIDDEN` (author check before `409`) | C1, plan §6.2 |
| TC-4.3-11 | I | Author edits own note after incident is Closed | `409 INCIDENT_CLOSED` | TP-R8 |
| TC-4.3-12 | I | Entry ID belongs to another incident | `404 NOT_FOUND` | C1 |
| TC-4.3-13 | I | Body 5001 chars / `happenedAt` in the future | `400 VALIDATION_ERROR` / `400 INVALID_HAPPENED_AT` | UC-4 |
| TC-4.3-14 | I | Event spy | One `timeline.entry-edited` after commit, no body in payload | TP-R25 |
| TC-4.3-15 | I | Revision insert fails (forced) | Entry unchanged, no event (one transaction) | TP-R7 |
| TC-4.3-16 | I | No `DELETE` route: `DELETE /incidents/:id/timeline/notes/:entryId` | `404 NOT_FOUND` (route does not exist) | TP-R3 |

### T-4.4 Revisions endpoint

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.4-01 | I | Note edited three times; `outsider` reads revisions | `200`, three items, newest `replacedAt` first | UC-5, TP-R10 |
| TC-4.4-02 | I | Never-edited note | `200`, `[]` | UC-5 |
| TC-4.4-03 | I | Auto entry ID | `409 ENTRY_NOT_EDITABLE` | UC-5 |
| TC-4.4-04 | I | Unknown entry / entry of another incident | `404` each | UC-5 |
| TC-4.4-05 | I | Closed incident | `200` (reads allowed) | Rule 7 |

---

## Phase 5 — Postmortem Backend

### T-5.1 Create

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.1-01 | I | `ic` creates on `incResolved` | `201 PostmortemView`: `status DRAFT`, `version 1`, all sections `""` except `timeline`; `createdBy = updatedBy = ic` | PM-1, TP-R13, UC-6 |
| TC-5.1-02 | I | `timeline` section after create | Equals `buildTimelineSnapshot` of the incident's entries at `t0`; `timelineSnapshotAt = t0` | PM-2 |
| TC-5.1-03 | I | Timeline after create | Has one `POSTMORTEM_CREATED { postmortemId }` by `ic` | TP-R24 |
| TC-5.1-04 | I | Event spy | `postmortem.created { incidentId, actorId, occurredAt, postmortemId, status: DRAFT, version: 1 }` and `timeline.entry-created`, after commit, no section text | TP-R25 |
| TC-5.1-05 | I | `resp` / `comms` / `obs` / `admin` creates | `403 FORBIDDEN` each | TP-R12 |
| TC-5.1-06 | I | `ic` creates on `incOpen` (`INVESTIGATING`), and on `IDENTIFIED`, `MONITORING` | `409 INCIDENT_NOT_RESOLVED` each | TP-R12, rule 5 |
| TC-5.1-07 | I | `ic` creates on `incClosed` | `409 INCIDENT_CLOSED` | Spec §7.1 |
| TC-5.1-08 | I | Second create on `incResolved` | `409 POSTMORTEM_EXISTS`, `details.postmortemId` = first ID | TP-R11, T6 |
| TC-5.1-09 | I | Two concurrent creates by `ic` | One `201`, one `409 POSTMORTEM_EXISTS`; one row, one `POSTMORTEM_CREATED` | TP-R11, P2 |
| TC-5.1-10 | I | Unknown incident | `404 NOT_FOUND` | C1 |
| TC-5.1-11 | I | **Check order:** `resp` creates on `incClosed` | `403 FORBIDDEN` | C1, P2 |
| TC-5.1-12 | I | Create fails after insert (forced error in `record`) | No postmortem row, no event | TP-R1 |

### T-5.2 Read

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.2-01 | I | `obs` reads `pmDraft` | `200` (any participant role) | TP-R19, T4 |
| TC-5.2-02 | I | `outsider` / `admin` reads `pmDraft` and an In Review postmortem | `404 NOT_FOUND` each (draft not revealed) | TP-R19, UC-7 |
| TC-5.2-03 | I | `outsider` reads a Published postmortem | `200` | PM-6 |
| TC-5.2-04 | I | Incident without postmortem | `404 NOT_FOUND` | UC-7 |
| TC-5.2-05 | I | View shape | Matches spec §7.2 incl. `incident { number, title, severity, status }`, `followUpActions` list, ISO `Z` times | Spec §7.2, NFR-6 |
| TC-5.2-06 | I | Former participant removed after Draft created | `404` for them on Draft | TP-R19 |

### T-5.3 Edit and regenerate

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.3-01 | I | `resp` patches `{ version: 1, summary: "S" }` on `pmDraft` | `200`, `summary "S"`, `version 2`, `updatedBy resp`, other sections unchanged | PM-2, UC-8 |
| TC-5.3-02 | I | `comms` and `ic` edit | `200` each | TP-R14, OQ-3 |
| TC-5.3-03 | I | `obs` / `outsider` edits | `403` / `403` | TP-R14 |
| TC-5.3-04 | I | Stale `version` (two agents both send `version: 1`) | First `200`; second `409 POSTMORTEM_EDIT_CONFLICT`, `details.currentVersion = 2`; first edit kept | TP-R15 |
| TC-5.3-05 | I | Same values as stored, correct `version` | `200`, `version` unchanged, no event | P5 |
| TC-5.3-06 | I | Same values, stale `version` | `409 POSTMORTEM_EDIT_CONFLICT` | P5 |
| TC-5.3-07 | I | Edit while `IN_REVIEW` / `PUBLISHED` | `409 POSTMORTEM_NOT_EDITABLE` each | OQ-4, TP-R18 |
| TC-5.3-08 | I | Edit Draft after incident Closed (SEV3 path) | `409 INCIDENT_CLOSED` | TP-R20, OQ-6 |
| TC-5.3-09 | I | Incident regressed to `MONITORING`; edit Draft | `200` | TP-R21, OQ-7 |
| TC-5.3-10 | I | `summary` 20,001 chars | `400 VALIDATION_ERROR` | Spec §4.4 |
| TC-5.3-11 | I | **Check order:** stale `version` while `IN_REVIEW` | `409 POSTMORTEM_EDIT_CONFLICT` (before `NOT_EDITABLE`) | P3 |
| TC-5.3-12 | I | **Check order:** `obs` edits on Closed incident | `403 FORBIDDEN` | C1 |
| TC-5.3-13 | I | Event spy on edit | One `postmortem.updated` with new `version`, no section text; no timeline entry written | TP-R24, TP-R25 |
| TC-5.3-14 | I | Regenerate after a new note was added | `timeline` section includes the note; `timelineSnapshotAt` updated; `version + 1` | UC-9 |
| TC-5.3-15 | I | Regenerate with no timeline change | `version + 1` anyway; `postmortem.updated` emitted | Plan §7.2 |
| TC-5.3-16 | I | Regenerate: stale `version` / `IN_REVIEW` / `obs` | `409 POSTMORTEM_EDIT_CONFLICT` / `409 POSTMORTEM_NOT_EDITABLE` / `403` | UC-9 |
| TC-5.3-17 | I | No `DELETE /incidents/:id/postmortem` route | `404 NOT_FOUND` | TP-R11 |

### T-5.4 Status changes

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.4-01 | I | `ic` moves `pmFull` `DRAFT → IN_REVIEW` | `200`, `status IN_REVIEW`, `version + 1`, `submittedAt = t0` | PM-4, UC-10 |
| TC-5.4-02 | I | `IN_REVIEW → DRAFT` | `200`, `status DRAFT`; `submittedAt` kept | OQ-4 |
| TC-5.4-03 | I | `IN_REVIEW → PUBLISHED` | `200`, `publishedAt = t0`, `publishedBy = ic` | PM-4 |
| TC-5.4-04 | I | Timeline after each move | One `POSTMORTEM_STATUS_CHANGED { postmortemId, from, to }` per move, by `ic` | TP-R24 |
| TC-5.4-05 | I | Event spy | One `postmortem.status-changed { status, version }` per move after commit | TP-R25 |
| TC-5.4-06 | I | `DRAFT → PUBLISHED` | `409 INVALID_TRANSITION`, `details { from: DRAFT, to: PUBLISHED, allowed: [IN_REVIEW] }` | Spec §4.5 |
| TC-5.4-07 | I | Any move out of `PUBLISHED`; `DRAFT → DRAFT` | `409 INVALID_TRANSITION` each | TP-R18 |
| TC-5.4-08 | I | `DRAFT → IN_REVIEW` with `rootCause` and `resolution` empty | `409 POSTMORTEM_INCOMPLETE`, `details.missingSections = ['rootCause','resolution']` | TP-R17, OQ-5 |
| TC-5.4-09 | I | `IN_REVIEW → PUBLISHED` where a required section is blank-only (set before submit via DB) | `409 POSTMORTEM_INCOMPLETE` | TP-R17 |
| TC-5.4-10 | I | `IN_REVIEW → DRAFT` with empty sections | `200` (no section check going back) | Spec §4.5 |
| TC-5.4-11 | I | `resp` / `comms` changes status | `403 FORBIDDEN` each | TP-R16, OQ-4 |
| TC-5.4-12 | I | Stale `version` | `409 POSTMORTEM_EDIT_CONFLICT` | TP-R15 |
| TC-5.4-13 | I | Incident Closed with postmortem In Review (SEV3) → submit move | `409 INCIDENT_CLOSED` | TP-R20, OQ-6 |
| TC-5.4-14 | I | **Check order:** invalid move + stale `version` | `409 POSTMORTEM_EDIT_CONFLICT` | P3 |
| TC-5.4-15 | I | **Check order:** `DRAFT → PUBLISHED` with empty sections | `409 INVALID_TRANSITION` (before `INCOMPLETE`) | P3 |
| TC-5.4-16 | I | Published postmortem: `PATCH` content | `409 POSTMORTEM_NOT_EDITABLE` | PM-6, TP-R18 |

### T-5.5 Follow-up actions

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.5-01 | I | `resp` posts `{ title, ownerId: comms, dueDate }` on `pmDraft` | `201 ActionItemView` with `type FOLLOW_UP`, `postmortemId = pmDraft.id` | PM-3, UC-11 |
| TC-5.5-02 | I | Timeline after TC-5.5-01 | `ACTION_CREATED` with `postmortemId` set | PM-3, TL-1 |
| TC-5.5-03 | I | `GET .../postmortem` after TC-5.5-01 | `followUpActions` contains the action; postmortem `version` unchanged | PM-2, P6 |
| TC-5.5-04 | I | `obs` / `outsider` posts | `403` each | TP-R23 |
| TC-5.5-05 | I | Postmortem `IN_REVIEW` / `PUBLISHED` | `409 POSTMORTEM_NOT_EDITABLE` each | TP-R18, TP-R23 |
| TC-5.5-06 | I | Incident Closed | `409 INCIDENT_CLOSED` | TP-R20 |
| TC-5.5-07 | I | Owner is an inactive user | The `actions` error code and status unchanged; no action row | UC-11 |
| TC-5.5-08 | I | No postmortem yet | `404 NOT_FOUND` | C1 |
| TC-5.5-09 | I | Follow-up status update via `actions` after the incident is Closed | `200`; `ACTION_UPDATED` on the timeline (record works on Closed) | UC-1, T3, rule 7 |

### T-5.6 Real close gate

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.6-01 | I | `ic` closes SEV2 `incResolved` with no postmortem | `409 POSTMORTEM_REQUIRED`, `details { severity: SEV2, postmortemStatus: null }` | PM-5, UC-12 |
| TC-5.6-02 | I | Same with Draft / In Review postmortem | `409 POSTMORTEM_REQUIRED` with `postmortemStatus DRAFT` / `IN_REVIEW` | PM-5 |
| TC-5.6-03 | I | Same with Published postmortem | `200`, incident `CLOSED` | PM-5 |
| TC-5.6-04 | I | SEV1 with Published postmortem | `200` | PM-5 |
| TC-5.6-05 | I | SEV3 with no postmortem / with Published | `200` / `200` | Spec §4.7 |
| TC-5.6-06 | I | SEV4 with Draft | `200`; Draft is now frozen (next edit → `409 INCIDENT_CLOSED`) | OQ-6, TP-R20 |
| TC-5.6-07 | I | SEV3 incident, Draft postmortem, severity raised to SEV2, then Close | `409 POSTMORTEM_REQUIRED` | T5, UC-12 |
| TC-5.6-08 | I | SEV2 incident, Draft postmortem, severity lowered to SEV3, then Close | `200` | T5, UC-12 |
| TC-5.6-09 | I | Published postmortem, incident regressed to `MONITORING`, then resolved again, then Close | `200` (Published still counts) | TP-R21, OQ-7 |
| TC-5.6-10 | I | Concurrent: `ic` publishes while another `ic` agent closes (SEV2, In Review) | Either publish then close succeed, or close gets `409 POSTMORTEM_REQUIRED` and publish succeeds; never Closed with an unpublished SEV2 postmortem | P2, plan §7.4 |
| TC-5.6-11 | U | `canClose` returns the gate result for `{ ok: true, warning }` on SEV3 Draft | `{ ok: true, warning: 'POSTMORTEM_UNPUBLISHED' }` | Spec §4.7 |

### T-5.7 Markdown export

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.7-01 | I | `outsider` exports a Published postmortem of `INC-0042` | `200`, `Content-Type: text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="INC-0042-postmortem.md"` | PM-7, UC-13 |
| TC-5.7-02 | I | Body | Equals `renderPostmortemMarkdown` output for the same data | UC-13 |
| TC-5.7-03 | I | `outsider` exports a Draft | `404 NOT_FOUND` | TP-R19 |
| TC-5.7-04 | I | `obs` exports a Draft | `200`, body has `**DRAFT**` banner | UC-13 |

### T-5.8 Published list

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.8-01 | I | Three postmortems: Draft, In Review, Published; `outsider` lists | Only the Published one | PM-6, UC-14 |
| TC-5.8-02 | I | Two Published at `t1 < t2` | Order: `t2` first | UC-14 |
| TC-5.8-03 | I | `q=INC-0042` / `q=42` / `q=inc-0042` | The postmortem of incident 42 | P17 |
| TC-5.8-04 | I | `q=outage` (case-insensitive title match) | Postmortems whose incident title contains "Outage" | UC-14 |
| TC-5.8-05 | I | `severity=SEV1` | Only SEV1 incidents' postmortems | UC-14 |
| TC-5.8-06 | I | Item shape | `{ incidentId, incidentNumber, incidentTitle, severity, publishedAt, publishedBy: { id, name } }`; no section text | UC-14, spec §10 |
| TC-5.8-07 | I | No session | `401` | C1 |

### T-5.9 Seed

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-5.9-01 | I | Run seed on empty DB | One Draft postmortem (SEV1 `RESOLVED` sample); one Published postmortem with one follow-up on a `CLOSED` SEV2 sample; at least one back-filled and one edited note | P18 |
| TC-5.9-02 | I | Run seed twice | No new postmortems, notes or incidents | P18 |
| TC-5.9-03 | I | Seeded timelines | Every seeded state change has its timeline entry (data went through services) | NFR-2 |

---

## Phase 6 — Frontend

### T-6.1 Data hooks

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.1-01 | C | `useTimeline(id, { types: ['NOTE'], order: 'desc' })` | Calls `GET .../timeline?types=NOTE&order=desc`; key `['incidents','detail',id,'timeline',{ types, order }]` | C6 |
| TC-6.1-02 | C | `useAddNote` success | Invalidates `['incidents','detail',id,'timeline']` prefix (all filter variants refetch) | Plan §8.3 |
| TC-6.1-03 | C | `useUpdatePostmortem` success | Sets `['incidents','detail',id,'postmortem']` to the response; invalidates timeline prefix and `['postmortems','list']` | Plan §8.3 |
| TC-6.1-04 | C | `useCreateFollowUp` success | Invalidates postmortem key and `['incidents','detail',id,'actions']` | Plan §8.3 |
| TC-6.1-05 | U | `errors.ts` | A message for each module error code in spec §7.1 plus `INCIDENT_CLOSED`, `POSTMORTEM_REQUIRED` | Spec §8 |

### T-6.2 Timeline panel

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.2-01 | C | Render entries | Each row shows local time, author (or "System"), type badge, `formatTimelineEntry` text | TL-4 |
| TC-6.2-02 | C | Default order | Newest first; toggle switches to oldest first and refetches with `order=asc` | Spec §8 |
| TC-6.2-03 | C | Select "Notes" and "People" chips | Request `types` = `NOTE` + the six people types | TL-4, spec §8 |
| TC-6.2-04 | C | Edited note | "edited" marker; click opens revision history | TL-3 |
| TC-6.2-05 | C | Back-filled note | "back-filled" marker; tooltip shows recorded time | TL-2 |
| TC-6.2-06 | C | Note body `<img src=x onerror=alert(1)>` | Rendered as literal text, no element created | Spec §10 |
| TC-6.2-07 | C | Times in timezone `America/New_York` (test sets TZ) | `2026-12-03T15:00:00Z` shown as 10:00 local | NFR-6 |

### T-6.3 Note composer, edit, history

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.3-01 | C | Viewer is Responder / Observer / non-participant / Closed incident | Composer shown / hidden / hidden / hidden | TP-R4, T1, T2 |
| TC-6.3-02 | C | Submit empty body | Inline validation error; no request | TP-R5 |
| TC-6.3-03 | C | Pick local `2026-12-03 09:30` in TZ `Asia/Kolkata` | Sends `happenedAt: "2026-12-03T04:00:00.000Z"` | P12, NFR-6 |
| TC-6.3-04 | C | Server returns `INVALID_HAPPENED_AT { min, max }` | Message shows allowed range in local time | UC-3 |
| TC-6.3-05 | C | Edit button | Shown only on the viewer's own notes on non-Closed incidents | TP-R7 |
| TC-6.3-06 | C | Edit: clear "happened at" | Sends `happenedAt: null` | UC-4 |
| TC-6.3-07 | C | Revision dialog | Lists old versions newest first with replaced time | UC-5 |

### T-6.4 Postmortem slot and page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.4-01 | C | Summary card: IC, incident `RESOLVED`, no postmortem | "Create postmortem" button; click → `POST` → navigates to postmortem page | PM-1 |
| TC-6.4-02 | C | Summary card: Responder, `RESOLVED`, none / IC, `MONITORING`, none | No create button in either | TP-R12 |
| TC-6.4-03 | C | Summary card with Draft postmortem | Status badge + "Open postmortem" link | Spec §8 |
| TC-6.4-04 | C | Page for non-participant on a Draft (`404`) | "Postmortem not found" view | TP-R19 |
| TC-6.4-05 | C | Published page | Sections in PM-2 order, rendered Markdown, read-only | PM-6 |
| TC-6.4-06 | C | Markdown `<script>alert(1)</script>` and `[x](javascript:alert(1))` | No script element; link `href` is `#` | P11, spec §10 |

### T-6.5 Section editing

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.5-01 | C | Editor on Draft | Each section has Write / Preview tabs and Save sends only changed sections plus `version` | PM-2, TP-R15 |
| TC-6.5-02 | C | Observer, In Review, Published or Closed | Read-only render, no Save | TP-R14, TP-R18, TP-R20 |
| TC-6.5-03 | C | Save returns `POSTMORTEM_EDIT_CONFLICT` | Conflict message with Reload; local text kept in a copy box | TP-R15 |
| TC-6.5-04 | C | Background refetch while a section has unsaved text | Unsaved text not overwritten | Plan §8.3 |
| TC-6.5-05 | C | Regenerate timeline | Confirmation dialog first; cancel sends nothing | UC-9 |

### T-6.6 Status, follow-ups, export

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.6-01 | C | IC on Draft / In Review / Published | "Submit for review" / "Return to draft" + "Publish" / none | Spec §4.5 |
| TC-6.6-02 | C | Responder on Draft | No status buttons | TP-R16 |
| TC-6.6-03 | C | Submit returns `POSTMORTEM_INCOMPLETE { missingSections: ['impact'] }` | Message lists "Impact"; Impact editor focused | TP-R17 |
| TC-6.6-04 | C | Add follow-up dialog submit | Sends `{ title, ownerId, dueDate? }`; list shows the new action after refetch | PM-3 |
| TC-6.6-05 | C | Postmortem not Draft | "Add follow-up" hidden | TP-R23 |
| TC-6.6-06 | C | Export link | `href` = `/api/v1/incidents/:id/postmortem/export.md` | PM-7 |

### T-6.7 Close dialog hint

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.7-01 | C | SEV2, postmortem Draft | Hint "Publish the postmortem first" with link to postmortem page | PM-5 |
| TC-6.7-02 | C | SEV3, postmortem In Review | Warning that the postmortem will freeze on Close | OQ-6 |
| TC-6.7-03 | C | SEV3 no postmortem; SEV2 Published | No hint | Spec §4.7 |
| TC-6.7-04 | C | Close returns `POSTMORTEM_REQUIRED` | Error message with link to postmortem page | UC-12 |

### T-6.8 Postmortems list page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-6.8-01 | C | Render with two items | Table: number, title, severity badge, published date (local), published by; row links to postmortem page | UC-14 |
| TC-6.8-02 | C | Type search / pick severity | URL query updates; request uses `q` / `severity` | UC-14 |
| TC-6.8-03 | C | Nav | "Postmortems" link visible for every logged-in user | OQ-8 |
| TC-6.8-04 | C | Empty result | "No published postmortems" message | UC-14 |

---

## Phase 7 — End-to-End and Wrap-Up

### T-7.1 Journeys

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-7.1-01 | E | IC declares SEV2, Responder adds a back-filled note, IC resolves, creates postmortem, Responder fills sections and adds a follow-up, IC submits and publishes, IC closes | Every step succeeds; timeline shows note, postmortem created and two status changes; incident `CLOSED` | TL-1, TL-2, PM-1 – PM-5 |
| TC-7.1-02 | E | SEV1 resolved without postmortem; IC tries Close | Blocked with link; after publishing, Close succeeds | PM-5 |
| TC-7.1-03 | E | Observer opens a Draft postmortem page | Read-only, no buttons | TP-R14 |
| TC-7.1-04 | E | Non-participant Member opens `/postmortems` | Sees the Published one; opening a Draft link shows "not found" | PM-6, TP-R19 |
| TC-7.1-05 | E | Responder edits own note, opens history | Old text visible in history, "edited" marker shown | TL-3 |
| TC-7.1-06 | E | Export Markdown from a Published postmortem | File `INC-xxxx-postmortem.md` downloaded with the title line | PM-7 |
| TC-7.1-07 | M | Postmortem page at 768 px width | Usable without horizontal scroll | NFR-4 |

### T-7.2 Wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-7.2-01 | M | `npm run lint`, `npm test`, `npm run test:e2e` | All green; coverage ≥ 80% lines on `src/modules/**` | NFR-5 |
| TC-7.2-02 | M | `prisma migrate diff` against the migrations | No drift (raw SQL guards still present) | Plan §13 |
| TC-7.2-03 | M | Clean `docker compose up` + `npm run db:seed` | Seeded postmortems visible at `/postmortems` | NFR-7 |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| TL-1 (auto entries) | TC-5.1-03, TC-5.4-04, TC-5.5-02, TC-5.5-09, TC-7.1-01 |
| TL-2 / TP-R4 – R6 | TC-1.1-07, -08, TC-3.1-01 – 03, TC-4.2-01 – 13, TC-6.3-01 – 04 |
| TL-3 / TP-R3, R7 | TC-2.1-04 – 08, TC-3.1-04 – 09, TC-4.3-*, TC-4.4-*, TC-6.3-05 – 07, TC-7.1-05 |
| TL-4 / TP-R9, R10 | TC-1.1-01 – 06, TC-4.1-*, TC-6.2-01 – 05 |
| PM-1 / TP-R11, R12 | TC-2.1-02, -03, TC-5.1-*, TC-6.4-01, -02 |
| PM-2 / TP-R13 – R15 | TC-1.2-01, TC-3.2-*, TC-5.3-*, TC-6.5-* |
| PM-3 / TP-R23 | TC-5.5-*, TC-6.6-04, -05 |
| PM-4 / TP-R16, R17 | TC-3.1-10 – 14, TC-5.4-*, TC-6.6-01 – 03 |
| PM-5 / TP-R22 | TC-3.1-15, TC-5.6-*, TC-6.7-*, TC-7.1-02 |
| PM-6 / TP-R18, R19 | TC-3.1-16, TC-5.2-*, TC-5.8-*, TC-6.4-04, -05, TC-6.8-*, TC-7.1-04 |
| PM-7 | TC-3.3-*, TC-5.7-*, TC-6.6-06, TC-7.1-06 |
| Rule 7 / TP-R8, R20 | TC-4.2-05, TC-4.3-11, TC-5.3-08, TC-5.4-13, TC-5.5-06, TC-5.6-06 |
| TP-R21 (regression) | TC-5.3-09, TC-5.6-09 |
| TP-R25 (events) | TC-4.2-14, TC-4.3-14, TC-5.1-04, TC-5.3-13, TC-5.4-05 |
| C1 check order | TC-4.2-10 – 13, TC-4.3-10, TC-5.1-11, TC-5.3-11, -12, TC-5.4-14, -15 |
| NFR-2 | TC-4.3-02, TC-5.1-03, TC-5.4-04, TC-5.9-03 |
| NFR-5 | TC-7.2-01 |
| NFR-6 / TP-R26 | TC-3.2-01, TC-3.3-02, TC-6.2-07, TC-6.3-03 |
| Spec §10 security | TC-4.2-15, TC-5.8-06, TC-6.2-06, TC-6.4-06 |

Every use case UC-1 – UC-14 has at least one `I` case (UC-1 is covered by the incidents build and re-checked by TC-5.5-09) and, where it has UI, at least one `C` or `E` case.

## Findings While Writing Tests

These don't change any approved behaviour. They make the spec testable.

1. **Check order inside `409`s** is fixed by plan P3 (stale `version` first), so TC-5.3-11 and TC-5.4-14 / -15 have one exact expected code.
2. **Close-gate race** (TC-5.6-10) relies on postmortem writes taking the incident row lock (plan P2, §7.4). If that lock is ever dropped, this test catches it.

## Next Step

Approved. Implementation starts at T-1.1, one task per commit, each task done when its test cases pass.
