# modules/timeline-postmortem/spec.md — Timeline and Postmortem

Status: **APPROVED** (2026-12-03, product owner: proposed default accepted for every open question OQ-1 – OQ-8, §12 changes approved)
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.6, §7, §8 (approved), cross-module contract C1–C7 (names, signatures, events, query keys)

---

## 1. Purpose

Documents what happened during an incident. Keeps one append-only timeline per incident: auto entries recorded by every module, plus manual notes from participants. Lets the Incident Commander turn that timeline into a postmortem, link follow-up actions to it, and publish it. Gives `incidents` the close gate: SEV1/SEV2 incidents cannot close until their postmortem is Published.

This module **owns** `TimelineEntry`, `TimelineNoteRevision` and `Postmortem` (`CONTEXT.md` §5). It is built 6th, but part of it ships early with `incidents` (see §9.3).

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| TL-1 | Timeline auto-records declare, severity, status, role, join/leave, service change, action created/updated, stakeholder update | Must |
| TL-2 | Participants add manual notes, with optional "happened at" time | Must |
| TL-3 | Append-only. Notes editable only by author, edit is marked | Must |
| TL-4 | Entries show time, author, type. Filterable by type | Must |
| PM-1 | IC creates a postmortem once the incident is Resolved | Must |
| PM-2 | Template sections. Timeline section pre-filled from incident timeline, editable | Must |
| PM-3 | Follow-up actions from the postmortem are linked action items (type Follow-up) | Must |
| PM-4 | Postmortem status Draft → In Review → Published | Must |
| PM-5 | Close gate: SEV1/SEV2 need a Published postmortem before Close | Must |
| PM-6 | Published postmortem is read-only and viewable by all logged-in users | Must |
| PM-7 | Export postmortem as Markdown | Should |
| NFR-2 | Every state change records who and when. The timeline is the audit log | — |
| NFR-6 | Timestamps stored in UTC, shown in the user's local timezone | — |
| §8 rules 4–7 | Close gate, postmortem only once Resolved, append-only timeline, Closed is read-only | — |

## 3. Clarification Log (module level)

These decisions follow directly from approved files. The open points in §11 were answered by the product owner on 2026-12-03 (proposed default accepted for each).

| # | Question | Decision | Basis |
|---|----------|----------|-------|
| T1 | Can Observers add notes? | No. Notes come from IC, Comms Lead and Responders | REQUIREMENTS §4.2 (Observer is read-only) |
| T2 | Can notes be added or edited on a Closed incident? | No | §8 rule 7 |
| T3 | Does `record()` check incident status or roles? | No. Callers own their rules. Follow-up action status can still change after Close, and that change must still reach the timeline | §8 rule 7 exception |
| T4 | Who sees Draft / In Review postmortems? | Participants of the incident (any incident role). Published: any logged-in user | PM-6 names only Published as open to all. Contract C2 ("everyone can view every incident") lists list, detail, timeline, actions and stakeholder updates, not postmortems, so this narrower rule applies only to unpublished postmortems |
| T5 | Which severity does the close gate use? | The incident's severity at the moment of Close | PM-5, INC-4 (severity can change any time) |
| T6 | How many postmortems per incident? | At most one. Never deleted | PM-1 |
| T7 | Times inside stored text (Timeline section, Markdown export)? | Written in UTC with a `UTC` label, because stored text cannot follow each reader's timezone | NFR-6 (see §12 change 3) |

## 4. Domain Model

### 4.1 `TimelineEntryType` (enum, in `packages/shared`)

| Value | Recorded by | Trigger | `details` (JSON) |
|-------|-------------|---------|------------------|
| `INCIDENT_DECLARED` | incidents | INC-1 | `{ title, severity, status, summary, services: ServiceRef[], commander: UserRef }` (names the IC; `people` writes no separate join entry for the declarer) |
| `SEVERITY_CHANGED` | incidents | INC-4 | `{ from: Severity, to: Severity, note?: string }` (`note` ≤ 1000 chars, added 2026-12-03, incidents spec I9) |
| `STATUS_CHANGED` | incidents | INC-5 | `{ from: IncidentStatus, to: IncidentStatus, isRegression: boolean, note?: string }` (`note` as above) |
| `SERVICES_CHANGED` | incidents | INC-6 | `{ added: ServiceRef[], removed: ServiceRef[] }` |
| `INCIDENT_DETAILS_CHANGED` | incidents | INC-6, NFR-2 | `{ changes: { title?: { from, to }, summary?: { from, to } } }` |
| `PARTICIPANT_JOINED` | people | PPL-1 (user joins themself) | `{ user: UserRef, role: IncidentRole }` |
| `PARTICIPANT_ADDED` | people | PPL-2 (IC adds a user; IC is the actor) | `{ user: UserRef, role: IncidentRole }` |
| `PARTICIPANT_ROLE_CHANGED` | people | PPL-2 | `{ user: UserRef, from: IncidentRole, to: IncidentRole }` |
| `PARTICIPANT_LEFT` | people | PPL-4 (user leaves) | `{ user: UserRef, role: IncidentRole }` |
| `PARTICIPANT_REMOVED` | people | IC removes a user (IC is the actor) | `{ user: UserRef, role: IncidentRole }` |
| `COMMANDER_CHANGED` | people | PPL-3 (handoff; one entry only, no role-changed entries) | `{ from: UserRef, to: UserRef, formerCommanderRole: IncidentRole }` |
| `ACTION_CREATED` | actions | ACT-1, PM-3 | `{ actionItemId, title, type: ActionType, owner: UserRef, dueDate: string \| null, postmortemId: string \| null }` |
| `ACTION_UPDATED` | actions | ACT-4 | `{ actionItemId, title, changes: { status?: { from, to }, owner?: { from: UserRef, to: UserRef }, dueDate?: { from, to }, title?: { from, to }, description?: { changed: true } } }` (`description` added 2026-12-03, actions spec §11 item 7: text is never copied) |
| `STAKEHOLDER_UPDATE_POSTED` | communications | COM-1 | `{ stakeholderUpdateId, message, status: IncidentStatus, severity: Severity }` |
| `NOTE` | this module | TL-2 | `{}` (text lives in `body`) |
| `POSTMORTEM_CREATED` | this module | PM-1 | `{ postmortemId }` |
| `POSTMORTEM_STATUS_CHANGED` | this module | PM-4 | `{ postmortemId, from: PostmortemStatus, to: PostmortemStatus }` |

- The value list matches contract C4 exactly.
- `UserRef` = `{ id, name }`. `ServiceRef` = `{ id, name }`. Names are **snapshots** at the time of the event, so old entries read correctly after a rename.
- Each type has a Zod schema for its `details` in `packages/shared` (a discriminated union on `type`).
- A module that needs a new type adds it here first (spec change with approval), then to the shared enum.

### 4.2 `TimelineEntry`

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `seq` | bigint | DB sequence. Final tie-breaker for ordering (entries in one transaction share the same `recordedAt`) |
| `incidentId` | UUID | FK → `Incident`. Indexed with `occurredAt` |
| `type` | `TimelineEntryType` | Required |
| `actorId` | UUID? | FK → `User`. Who caused the entry. `null` only for system entries (e.g. seed data), shown as "System" |
| `occurredAt` | timestamptz | When the event happened. Auto entries: equals `recordedAt` unless the caller passes its own row timestamp. Notes: the "happened at" time if given, else `recordedAt` |
| `recordedAt` | timestamptz | When the row was written. Server time. Never changes |
| `body` | text? | Note text. Required for `NOTE`, `null` for every other type |
| `details` | JSONB | Shape per §4.1. Validated on write |
| `editedAt` | timestamptz? | Last edit time of a note. `null` if never edited |

Derived in the API view: `isBackfilled` = `type === NOTE` and `occurredAt ≠ recordedAt`.

### 4.3 `TimelineNoteRevision` (see OQ-2)

One row per note edit. Holds the version that the edit **replaced**.

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `entryId` | UUID | FK → `TimelineEntry` (type `NOTE` only) |
| `body` | text | Previous text |
| `occurredAt` | timestamptz | Previous "happened at" value |
| `replacedAt` | timestamptz | When the edit happened |

### 4.4 `Postmortem`

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `incidentId` | UUID | FK → `Incident`. **Unique** (one per incident) |
| `status` | `PostmortemStatus` | `DRAFT` on create |
| `version` | int | Starts at 1. +1 on every content or status change. Used for optimistic locking |
| `summary` | text | Markdown, 0–20,000 chars |
| `impact` | text | Markdown, 0–20,000 chars |
| `rootCause` | text | Markdown, 0–20,000 chars |
| `trigger` | text | Markdown, 0–20,000 chars |
| `resolution` | text | Markdown, 0–20,000 chars |
| `timeline` | text | Markdown, 0–100,000 chars. Pre-filled on create (§4.6) |
| `whatWentWell` | text | Markdown, 0–20,000 chars |
| `whatWentWrong` | text | Markdown, 0–20,000 chars |
| `lessonsLearned` | text | Markdown, 0–20,000 chars |
| `timelineSnapshotAt` | timestamptz | When the `timeline` section was last generated |
| `createdById` | UUID | FK → `User` (the IC who created it) |
| `updatedById` | UUID | Last user to change content or status |
| `submittedAt` | timestamptz? | Last move to `IN_REVIEW` |
| `publishedAt`, `publishedById` | timestamptz?, UUID? | Set on publish |
| `createdAt`, `updatedAt` | timestamptz | UTC |

The **Follow-up actions** section (PM-2) is not a text field. It is the live list of `ActionItem`s with `postmortemId = this.id`, owned by `actions` (§9.2).

### 4.5 Postmortem status transitions (PM-4)

| From | To | Who | Extra checks |
|------|----|-----|--------------|
| `DRAFT` | `IN_REVIEW` | IC | Required sections filled (TP-R17, see OQ-5) |
| `IN_REVIEW` | `DRAFT` | IC | — (see OQ-4) |
| `IN_REVIEW` | `PUBLISHED` | IC | Required sections filled |

Any other move (including `DRAFT → PUBLISHED`, anything out of `PUBLISHED`, or to the same status) → `409 INVALID_TRANSITION`. The transition table is a pure function in `timeline-postmortem.domain.ts`.

### 4.6 Timeline section snapshot (PM-2)

Built on create and on "Regenerate" (UC-9):

1. Read all entries of the incident, except `POSTMORTEM_CREATED` and `POSTMORTEM_STATUS_CHANGED`, ordered as in TP-R9 (oldest first).
2. First line: `_Generated from the incident timeline on <YYYY-MM-DD HH:mm> UTC. Edit freely._` then a blank line.
3. One bullet per entry: `- <YYYY-MM-DD HH:mm> UTC · <Type label> · <Author name or System>: <text>`.
   - `<text>` comes from the shared formatter `formatTimelineEntry(entry)` in `packages/shared`, the same one the UI uses.
   - Notes: `<text>` is the note body. Extra lines of the body are indented two spaces under the bullet. Back-filled notes end with ` (back-filled)`.
4. If the result is over 100,000 chars, keep the oldest entries that fit and end with `_… truncated, see the incident timeline._`.
5. Set `timelineSnapshotAt` to now.

The snapshot is plain text. It does not update by itself when the timeline changes.

### 4.7 Close gate (PM-5)

Pure function `evaluateCloseGate(severity, postmortemStatus | null)`:

| Severity | Postmortem | Result |
|----------|------------|--------|
| `SEV1`, `SEV2` | `PUBLISHED` | `{ ok: true }` |
| `SEV1`, `SEV2` | none, `DRAFT`, `IN_REVIEW` | `{ ok: false, code: "POSTMORTEM_REQUIRED" }` |
| `SEV3`, `SEV4` | none or `PUBLISHED` | `{ ok: true }` |
| `SEV3`, `SEV4` | `DRAFT`, `IN_REVIEW` | `{ ok: true, warning: "POSTMORTEM_UNPUBLISHED" }` (the draft freezes on Close, see OQ-6) |

## 5. Business Rules

| # | Rule | Source |
|---|------|--------|
| TP-R1 | Every TL-1 event is written with `timelineService.record(...)` in the **same DB transaction** as the state change it describes | TL-1, NFR-2 |
| TP-R2 | `record()` accepts every type except `NOTE`. It validates `details` against the type's schema. It does not check incident status or roles (T3) | TL-1 |
| TP-R3 | No API, service or repository method deletes a timeline entry. Auto entries never change after insert. For notes, only `body`, `occurredAt` and `editedAt` may change | TL-3, rule 6 |
| TP-R4 | Notes can be added by participants with role `COMMANDER`, `COMMS_LEAD` or `RESPONDER`. Observers and non-participants get `403` | TL-2, T1 |
| TP-R5 | Note `body` is 1–5,000 chars after trimming | TL-2 |
| TP-R6 | Optional `happenedAt` must not be more than 1 minute in the future and must not be earlier than 7 days before the incident was declared (incident `createdAt`) (see OQ-1) | TL-2 |
| TP-R7 | Only the note's author can edit it. An edit sets `editedAt` and saves the replaced version as a `TimelineNoteRevision` (see OQ-2). The author need not still be a participant | TL-3 |
| TP-R8 | Notes cannot be added or edited while the incident is `CLOSED`. Every write in this module (notes and postmortem) starts with `incidentService.lockForUpdate(tx, incidentId)` and, after the `403` checks (contract C1), throws `409 INCIDENT_CLOSED` if the incident is `CLOSED` (changed 2026-12-03 in plan P2: `assertWritable` would return `409` before `403`) | Rule 7, T2 |
| TP-R9 | Timeline order: `occurredAt`, then `recordedAt`, then `seq`. API default is oldest first | TL-4 |
| TP-R10 | Every logged-in user can read every incident's timeline (contract C2) | TL-4 |
| TP-R11 | At most one postmortem per incident. It is never deleted | PM-1, T6 |
| TP-R12 | Only the IC creates the postmortem, and only while the incident status is `RESOLVED` | PM-1, rule 5 |
| TP-R13 | On create, all text sections are empty except `timeline`, which gets the snapshot (§4.6) | PM-2 |
| TP-R14 | Postmortem content can be edited by participants with role `COMMANDER`, `COMMS_LEAD` or `RESPONDER` (see OQ-3), only while status is `DRAFT` (see OQ-4) | PM-2, PM-4 |
| TP-R15 | Every content or status change sends the `version` it was based on. A stale `version` → `409 POSTMORTEM_EDIT_CONFLICT`. No silent overwrite | PM-2 |
| TP-R16 | Only the IC changes postmortem status, per §4.5 (see OQ-4) | PM-4 |
| TP-R17 | Moving to `IN_REVIEW` or `PUBLISHED` needs non-empty `summary`, `impact`, `rootCause` and `resolution` (see OQ-5) | PM-4 |
| TP-R18 | `PUBLISHED` is final and read-only: no edits, no status change, no new follow-up actions from the postmortem page | PM-6 |
| TP-R19 | `DRAFT` and `IN_REVIEW` postmortems are visible only to incident participants (any role). `PUBLISHED` is visible to every logged-in user | PM-6, T4 |
| TP-R20 | Once the incident is `CLOSED`, its postmortem is frozen in whatever status it has: no edits, no status changes, no new follow-up actions (see OQ-6) | Rule 7 |
| TP-R21 | If the incident regresses from `RESOLVED` to `MONITORING`, the postmortem stays as it is and keeps its status. Edit rules still apply. A Published postmortem still satisfies the gate (see OQ-7) | INC-5 |
| TP-R22 | Close gate per §4.7, using the severity at the moment of Close. `incidents` calls the gate inside its Close transaction | PM-5, rule 4, T5 |
| TP-R23 | Follow-up actions are created through `actions` with type `FOLLOW_UP` and `postmortemId` set. Allowed for postmortem editors while the postmortem is `DRAFT` and the incident is not `CLOSED` | PM-3 |
| TP-R24 | Creating a postmortem records `POSTMORTEM_CREATED`. Each status change records `POSTMORTEM_STATUS_CHANGED`. Content edits update `updatedById` / `updatedAt` only (no timeline entry, to avoid noise) | NFR-2 |
| TP-R25 | Domain events are emitted only **after commit** (`CONTEXT.md` §3.2), once per change. `record()` queues `timeline.entry-created` on the transaction's after-commit queue itself, so callers do nothing extra. Payloads carry no free text (contract C5) | CONTEXT, C5 |
| TP-R26 | All stored times are UTC. The UI shows them in local time. Times written inside text (snapshot, export) are UTC and labeled (T7) | NFR-6 |

## 6. Use Cases and Acceptance Criteria

Check order for every endpoint (contract C1): `401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` (shape) → `404 NOT_FOUND` (incident / entry / postmortem) → `403 FORBIDDEN` (role) → `409` (business rules). The one data rule that needs the DB, `400 INVALID_HAPPENED_AT`, is checked last, after the `409` rules.

### UC-1 Record an auto entry (TL-1)
- **Given** a module changes incident state, **when** it calls `record(tx, input)` inside its transaction, **then** one `TimelineEntry` is inserted with `recordedAt = now`, `occurredAt = input.occurredAt ?? now`, and `record()` queues `timeline.entry-created` on the transaction's after-commit queue. The caller does nothing extra.
- If the change rolls back, the entry and its event roll back too (no event is emitted).
- `type = NOTE`, or `details` that fail the type's schema → programmer error (`500`, logged). Never a user-facing code.
- Works on `CLOSED` incidents (e.g. follow-up action status change, rule 7).

### UC-2 View the timeline (TL-4)
- `GET /incidents/:incidentId/timeline` returns entries in TP-R9 order, paginated, as `TimelineEntryView` (§7.2).
- `?types=NOTE,STATUS_CHANGED` returns only those types. An unknown type → `400 VALIDATION_ERROR`.
- `?order=desc` reverses the order.
- Unknown incident → `404 NOT_FOUND`.

### UC-3 Add a note (TL-2)
- **Given** a participant with role IC, Comms Lead or Responder on a non-Closed incident, **when** they post `{ body, happenedAt? }`, **then** a `NOTE` entry is created with `actorId` = them and `occurredAt = happenedAt ?? recordedAt`. Response `201 TimelineEntryView`. `timeline.entry-created` is emitted after commit.
- Observer or non-participant → `403 FORBIDDEN`.
- Incident `CLOSED` → `409 INCIDENT_CLOSED`.
- `body` empty or over 5,000 chars after trim → `400 VALIDATION_ERROR`.
- `happenedAt` outside TP-R6 → `400 INVALID_HAPPENED_AT` with `details: { min, max }`.

### UC-4 Edit own note (TL-3)
- **Given** the author of a `NOTE` on a non-Closed incident, **when** they patch `{ body?, happenedAt? }`, **then** the old `body` and `occurredAt` are saved as a revision, the entry is updated, `editedAt = now`. Response `200 TimelineEntryView`. `timeline.entry-edited` is emitted after commit.
- `happenedAt: null` clears the back-fill (`occurredAt = recordedAt`).
- Patch with no fields, or identical values → `200` with no change and no revision.
- Not the author → `403 FORBIDDEN`.
- Entry is not a `NOTE` → `409 ENTRY_NOT_EDITABLE`.
- Incident `CLOSED` → `409 INCIDENT_CLOSED`.
- Same validation as UC-3.

### UC-5 View note history (TL-3, see OQ-2)
- `GET .../notes/:entryId/revisions` returns the revisions newest first. Same read access as the timeline.
- Entry not a `NOTE` → `409 ENTRY_NOT_EDITABLE`. Unknown entry → `404`.

### UC-6 Create the postmortem (PM-1, PM-2)
- **Given** the IC of a `RESOLVED` incident with no postmortem, **when** they create it, **then** a `DRAFT` postmortem is created with `version = 1`, the `timeline` section filled per §4.6, and a `POSTMORTEM_CREATED` entry recorded in the same transaction. Response `201 PostmortemView`. `postmortem.created` is emitted.
- Not the IC → `403 FORBIDDEN`.
- Incident `CLOSED` → `409 INCIDENT_CLOSED`. Any other non-`RESOLVED` status → `409 INCIDENT_NOT_RESOLVED`.
- A postmortem already exists → `409 POSTMORTEM_EXISTS` with `details: { postmortemId }`.

### UC-7 View the postmortem (PM-6)
- `GET /incidents/:incidentId/postmortem` returns `200 PostmortemView` including the follow-up actions list.
- No postmortem → `404 NOT_FOUND`.
- `DRAFT` / `IN_REVIEW` and caller is not a participant → `404 NOT_FOUND` (does not reveal that a draft exists).
- `PUBLISHED` → any logged-in user.

### UC-8 Edit the postmortem (PM-2)
- **Given** an editor (TP-R14) and a `DRAFT` postmortem on a non-Closed incident, **when** they patch any subset of the nine text sections with the current `version`, **then** the fields are saved, `version` +1, `updatedById` / `updatedAt` set. Response `200 PostmortemView`. `postmortem.updated` is emitted.
- Not an editor → `403 FORBIDDEN`.
- Status `IN_REVIEW` or `PUBLISHED` → `409 POSTMORTEM_NOT_EDITABLE`.
- Incident `CLOSED` → `409 INCIDENT_CLOSED`.
- Stale `version` → `409 POSTMORTEM_EDIT_CONFLICT` with `details: { currentVersion }`.
- Section over its length limit → `400 VALIDATION_ERROR`.

### UC-9 Regenerate the Timeline section (PM-2)
- Same who / when / errors as UC-8. Body `{ version }`.
- Replaces the whole `timeline` section with a fresh snapshot (§4.6), `version` +1. The UI asks for confirmation first, because manual edits to that section are lost.

### UC-10 Change postmortem status (PM-4)
- **Given** the IC and a non-Closed incident, **when** they post `{ status, version }` for a move allowed by §4.5, **then** status changes, `version` +1, `submittedAt` or `publishedAt` / `publishedById` set as fitting, and `POSTMORTEM_STATUS_CHANGED` recorded in the same transaction. Response `200 PostmortemView`. `postmortem.status-changed` is emitted.
- Not the IC → `403 FORBIDDEN`.
- Move not in §4.5 → `409 INVALID_TRANSITION` with `details: { from, to, allowed }` (`allowed` = statuses reachable from `from`).
- Required sections empty → `409 POSTMORTEM_INCOMPLETE` with `details: { missingSections: ["rootCause", ...] }`.
- Incident `CLOSED` → `409 INCIDENT_CLOSED`. Stale `version` → `409 POSTMORTEM_EDIT_CONFLICT`.

### UC-11 Create a follow-up action (PM-3)
- **Given** an editor, a `DRAFT` postmortem and a non-Closed incident, **when** they post `{ title, description?, ownerId, dueDate? }`, **then** this module calls `actionService.createFollowUp(...)` and returns `201` with the action. `actions` records `ACTION_CREATED` (with `postmortemId`) and emits its own event.
- Not an editor → `403`. Postmortem not `DRAFT` → `409 POSTMORTEM_NOT_EDITABLE`. Incident `CLOSED` → `409 INCIDENT_CLOSED`.
- Owner and field validation errors come from `actions` unchanged (e.g. inactive owner).
- Follow-up status updates later go through `actions` endpoints, also after Close (rule 7).

### UC-12 Close gate (PM-5)
- `incidents` calls `postmortemGate.canClose(tx, { incidentId, severity })` in its Close transaction, with the current severity.
- Result per §4.7. On `ok: false` the Close endpoint returns `409 POSTMORTEM_REQUIRED` with `details: { severity, postmortemStatus }` (`postmortemStatus` is `null` when none exists).
- Severity raised from SEV3 to SEV2 after Resolve → the gate now requires a Published postmortem. Lowered from SEV2 to SEV3 → it does not.
- On `warning: "POSTMORTEM_UNPUBLISHED"` the Close succeeds. The UI warns before Close that the draft will freeze (OQ-6).

### UC-13 Export as Markdown (PM-7, Should)
- `GET /incidents/:incidentId/postmortem/export.md` returns `200` with `Content-Type: text/markdown; charset=utf-8` and `Content-Disposition: attachment; filename="INC-0042-postmortem.md"`.
- Same read access as UC-7.
- Content: `# INC-0042 — <incident title> — Postmortem`; a header block (severity, incident status, postmortem status, IC name, declared / resolved / closed times in UTC, published by and at if published); a `**DRAFT**` or `**IN REVIEW**` banner when not published; each section as `## <Section name>` in PM-2 order; Follow-up actions as a table (title, owner, status, due date).

### UC-14 Published postmortems list (PM-6, see OQ-8)
- `GET /postmortems?q=&severity=&page=&pageSize=` returns Published postmortems only, newest `publishedAt` first, for any logged-in user.
- `q` matches incident number (`INC-0042` or `42`) or incident title, case-insensitive.
- Items: `{ incidentId, incidentNumber, incidentTitle, severity, publishedAt, publishedBy: UserRef }`.

## 7. API Contract

Base path `/api/v1`. Errors follow `CONTEXT.md` §6.4. Lists return `{ items, total, page, pageSize }`.

| Method | Path | Who | Body / query | Success | Ships in |
|--------|------|-----|--------------|---------|----------|
| GET | `/incidents/:incidentId/timeline` | Logged in (TP-R10) | `?order=asc\|desc&page=&pageSize=` | `200` page of `TimelineEntryView` | incidents |
| GET | (same) | (same) | adds `?types=` (comma-separated `TimelineEntryType`) | (same) | this module |
| POST | `/incidents/:incidentId/timeline/notes` | IC, Comms Lead, Responder | `{ body, happenedAt? }` | `201 TimelineEntryView` | this module |
| PATCH | `/incidents/:incidentId/timeline/notes/:entryId` | Note author | `{ body?, happenedAt?: string \| null }` | `200 TimelineEntryView` | this module |
| GET | `/incidents/:incidentId/timeline/notes/:entryId/revisions` | Logged in | — | `200 TimelineNoteRevisionView[]` | this module |
| POST | `/incidents/:incidentId/postmortem` | IC | — | `201 PostmortemView` | this module |
| GET | `/incidents/:incidentId/postmortem` | Participants; anyone if Published | — | `200 PostmortemView` | this module |
| PATCH | `/incidents/:incidentId/postmortem` | Editors (TP-R14) | `{ version, summary?, impact?, rootCause?, trigger?, resolution?, timeline?, whatWentWell?, whatWentWrong?, lessonsLearned? }` | `200 PostmortemView` | this module |
| POST | `/incidents/:incidentId/postmortem/regenerate-timeline` | Editors | `{ version }` | `200 PostmortemView` | this module |
| POST | `/incidents/:incidentId/postmortem/status` | IC | `{ status: PostmortemStatus, version }` | `200 PostmortemView` | this module |
| POST | `/incidents/:incidentId/postmortem/follow-up-actions` | Editors | `{ title, description?, ownerId, dueDate? }` | `201 ActionItemView` (shape from `actions`) | this module |
| GET | `/incidents/:incidentId/postmortem/export.md` | As GET postmortem | — | `200 text/markdown` | this module |
| GET | `/postmortems` | Logged in | `?q=&severity=&page=&pageSize=` | `200` page of published summaries | this module |

There is **no** `DELETE` route for timeline entries or postmortems (TP-R3, TP-R11).

### 7.1 Error codes added by this module

| HTTP | Code | When |
|------|------|------|
| 400 | `INVALID_HAPPENED_AT` | `happenedAt` outside TP-R6. `details: { min, max }` |
| 409 | `ENTRY_NOT_EDITABLE` | Edit or revisions of a non-`NOTE` entry |
| 409 | `INCIDENT_NOT_RESOLVED` | Create postmortem while status is not `RESOLVED` (and not `CLOSED`) |
| 409 | `POSTMORTEM_EXISTS` | Second postmortem for an incident |
| 409 | `POSTMORTEM_NOT_EDITABLE` | Content edit or follow-up create while status is not `DRAFT` |
| 409 | `POSTMORTEM_INCOMPLETE` | Required sections empty on move to `IN_REVIEW` / `PUBLISHED` |
| 409 | `POSTMORTEM_EDIT_CONFLICT` | Stale `version`. `details: { currentVersion }` |

Reused codes owned by `incidents` (contract C3): `409 INCIDENT_CLOSED` (thrown by `assertWritable`), `409 INVALID_TRANSITION` (`details { from, to, allowed }`), `409 POSTMORTEM_REQUIRED` (raised by `incidents` on Close when the gate refuses). `401`, `403 FORBIDDEN`, `404 NOT_FOUND`, `400 VALIDATION_ERROR` as in `CONTEXT.md`.

### 7.2 Response shapes

- `TimelineEntryView`: `{ id, incidentId, type, actor: UserRef | null, occurredAt, recordedAt, isBackfilled, body: string | null, details, editedAt: string | null, revisionCount }`.
- `TimelineNoteRevisionView`: `{ id, body, occurredAt, replacedAt }`.
- `PostmortemView`: `{ id, incidentId, incident: { number, title, severity, status }, status, version, sections: { summary, impact, rootCause, trigger, resolution, timeline, whatWentWell, whatWentWrong, lessonsLearned }, timelineSnapshotAt, followUpActions: ActionItemView[], createdBy: UserRef, updatedBy: UserRef, createdAt, updatedAt, submittedAt, publishedAt, publishedBy: UserRef | null }`.

All times are ISO 8601 UTC strings with `Z`.

## 8. UI

| Page / part | Route | Who | Content |
|-------------|-------|-----|---------|
| Timeline panel (on incident detail) | `/incidents/:id` | Logged in | List of entries: local time, author (or "System"), type badge, text from `formatTimelineEntry`. "edited" marker opens the revision history. "back-filled" marker shows the recorded time on hover. Type filter by category (below). Newest-first / oldest-first toggle (default newest first). Updates live when `realtime` invalidates the timeline query |
| Note composer | (in panel) | IC, Comms Lead, Responder; hidden when `CLOSED` | Text area, optional "happened at" date-time picker in local time (sent as UTC). Inline edit on own notes |
| Postmortem page | `/incidents/:id/postmortem` | Participants; anyone if Published | "Create postmortem" button (IC, `RESOLVED`, none yet). Status badge. One Markdown editor + preview per section, in PM-2 order. Buttons: Save, Regenerate timeline (with confirm), Submit for review, Return to draft, Publish (IC only, shown per §4.5). Follow-up actions list with "Add follow-up" dialog. Export Markdown. Read-only render when not `DRAFT`, when Closed, or for non-editors. Conflict message with "reload" on `POSTMORTEM_EDIT_CONFLICT`. Lists missing sections on `POSTMORTEM_INCOMPLETE` |
| Close dialog hint | (in `incidents` UI) | IC | On `POSTMORTEM_REQUIRED`: message and link to the postmortem page. For SEV3/SEV4 with a draft: warning that the draft will freeze |
| Postmortems list | `/postmortems` | Logged in | Table of Published postmortems: incident number, title, severity, published date and by. Search and severity filter. Nav link "Postmortems" (see OQ-8) |

Filter categories (map to `?types=`):

| Category | Types |
|----------|-------|
| Notes | `NOTE` |
| Status and severity | `INCIDENT_DECLARED`, `SEVERITY_CHANGED`, `STATUS_CHANGED` |
| Incident details | `SERVICES_CHANGED`, `INCIDENT_DETAILS_CHANGED` |
| People | `PARTICIPANT_JOINED`, `PARTICIPANT_ADDED`, `PARTICIPANT_ROLE_CHANGED`, `PARTICIPANT_LEFT`, `PARTICIPANT_REMOVED`, `COMMANDER_CHANGED` |
| Actions | `ACTION_CREATED`, `ACTION_UPDATED` |
| Stakeholder updates | `STAKEHOLDER_UPDATE_POSTED` |
| Postmortem | `POSTMORTEM_CREATED`, `POSTMORTEM_STATUS_CHANGED` |

The type filter is applied by the API (`?types=`), so a live refetch respects it.

TanStack Query keys (contract C6):

| Data | Key |
|------|-----|
| Timeline of an incident | `['incidents','detail',id,'timeline']` (filters and order appended as a trailing object) |
| Postmortem of an incident | `['incidents','detail',id,'postmortem']` |
| Published postmortems list | `['postmortems','list',filters]` |

## 9. Interfaces

### 9.1 Provided to other modules

| Interface | Purpose |
|-----------|---------|
| `TimelineEntryType` enum + per-type `details` Zod schemas (`packages/shared`) | Shared contract for all auto entries (§4.1) |
| `timelineService.record(tx, { incidentId, type, actorId, details, occurredAt? }): Promise<TimelineEntryView>` | Write one auto entry inside the caller's transaction. `tx` is always the first argument. `type` is any `TimelineEntryType` except `NOTE`. `details` is typed by `type` (discriminated union). `actorId: string \| null`. Insert only, no status or role checks. Queues `timeline.entry-created` on the transaction's after-commit queue itself; callers do nothing extra |
| `formatTimelineEntry(entry): string` (`packages/shared`) | One-line text for an entry. Used by UI, snapshot and export |
| `postmortemGate.canClose(tx, { incidentId, severity }): Promise<{ ok: true, warning?: "POSTMORTEM_UNPUBLISHED" } \| { ok: false, code: "POSTMORTEM_REQUIRED", details: { severity, postmortemStatus } }>` | Called by `incidents` inside its Close transaction with the current severity (PM-5) |
| Domain event `timeline.entry-created` `{ incidentId, actorId, occurredAt, entryId, type }` | Emitted after commit for **every** entry, auto and note |
| Domain event `timeline.entry-edited` `{ incidentId, actorId, occurredAt, entryId, type }` | Note edited |
| Domain events `postmortem.created`, `postmortem.updated`, `postmortem.status-changed` `{ incidentId, actorId, occurredAt, postmortemId, status, version }` | Postmortem created, content changed, status changed |

Event payloads carry no free text (no note body, no section text), so non-participants learn nothing about drafts; clients refetch over REST. Socket event names and rooms are defined only in the `realtime` spec (contract C5).

### 9.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `requireAuth` middleware, `req.user` | auth | All endpoints |
| `incidentService.getIncidentOrThrow(incidentId, { tx? })` → `{ id, number, title, severity, status, createdAt, resolvedAt, closedAt }` | incidents | `404 NOT_FOUND` if missing. `number` is the string `"INC-0042"`. Used for status checks, TP-R6 limits (`createdAt`), export header |
| `incidentService.lockForUpdate(tx, incidentId)` | incidents | Locks the incident row, returns it (`404` if missing). First step of every write here; the `CLOSED` check follows the role check (TP-R8, TP-R20, plan P2) |
| Close endpoint calls `postmortemGate.canClose(tx, { incidentId, severity })` and maps `ok: false` to `409 POSTMORTEM_REQUIRED` | incidents | UC-12 |
| `participantService.getRole(incidentId, userId, { tx? }): Promise<IncidentRole \| null>` | people | TP-R14, TP-R19. Works for Closed incidents. Never throws for "not a participant" |
| `participantService.requireIncidentRole(incidentId, userId, roles[], { tx? })` | people | TP-R4, TP-R14, TP-R16. `403 FORBIDDEN` with `details { requiredRoles, actualRole }`. No status check, no Admin bypass |
| `participantService.getCommander(incidentId): Promise<UserSummary>` | people | Export header |
| `actionService.createFollowUp(tx, { incidentId, postmortemId, title, description?, ownerId, dueDate?, actorId }): Promise<ActionItemView>` | actions | PM-3. Sets `type = FOLLOW_UP`, validates owner, records `ACTION_CREATED` with `postmortemId`. `ActionItem` has nullable `postmortemId` |
| `actionService.listByPostmortem(postmortemId): Promise<ActionItemView[]>` | actions | Follow-up actions section, export |
| Event bus with per-transaction after-commit queue, transaction helper, error classes | common (auth Phase 0) | TP-R25 |

### 9.3 Build split with `incidents` (`CONTEXT.md` §9)

The code lives in `apps/api/src/modules/timeline-postmortem/` from day one, so ownership stays clear. `incidents` tasks create it early.

| Part | Ships with `incidents` (2nd) | Added by this module (6th) |
|------|------------------------------|----------------------------|
| `TimelineEntry` table | Full table and all columns from §4.2 (incl. `body`, `editedAt`, `seq`) | — |
| `TimelineEntryType` enum + details schemas | **All** values from §4.1, so no enum migration later | — |
| `timelineService.record` (incl. queuing `timeline.entry-created`) | Yes | — |
| `formatTimelineEntry` | Yes (all types) | — |
| `GET /incidents/:id/timeline` | Paginated, `order`, no type filter | `?types=` filter |
| Timeline panel UI | Read-only list | Filters, note composer, edit, revision history, markers |
| Notes (create, edit, revisions) | — | Yes, plus `TimelineNoteRevision` table |
| `Postmortem` table, endpoints, UI, list page, export | — | Yes |
| `postmortemGate.canClose` | **Stub**: `SEV1`/`SEV2` → `{ ok: false, code: "POSTMORTEM_REQUIRED", details: { severity, postmortemStatus: null } }`; `SEV3`/`SEV4` → `{ ok: true }`. Correct because no postmortem can exist yet | Real gate per §4.7 replaces the stub |

`people`, `actions` and `communications` (built 3rd–5th) record their entries with the early `record()`.

## 10. Security Notes

- All role checks run in the service layer (`CONTEXT.md` §6.5). The UI only hides controls.
- Markdown (notes are plain text; postmortem sections are Markdown) is rendered without raw HTML and with safe links only, to prevent stored XSS.
- Draft postmortem content never goes out in domain event payloads or list endpoints. Non-participants get `404` for drafts (UC-7).
- No section text or note body is written to logs.

## 11. Open Questions (answered 2026-12-03)

The spec is written with the proposed defaults, and the product owner accepted every one of them. Text that depends on them says `(see OQ-n)`.

| # | Question | Options | Decision (proposed default, accepted) |
|---|----------|---------|---------------------------------------|
| OQ-1 | Limits on a note's "happened at" back-fill time? | (a) Any past time. (b) Not in the future, not before the incident was declared. (c) Not in the future (1 min tolerance), not earlier than 7 days before declare | (c). Triggers often happen before the incident is declared; the 7-day floor catches typos like a wrong year |
| OQ-2 | How is a note edit marked? | (a) `editedAt` only, old text lost. (b) `editedAt` plus full revision history visible to all incident viewers | (b). The timeline is the audit log (NFR-2), so edits should not destroy information |
| OQ-3 | Who can edit a Draft postmortem? | (a) IC only. (b) IC, Comms Lead, Responders. (c) Any participant incl. Observers | (b). Same people who can add notes. Creating it stays IC-only (PM-1) |
| OQ-4 | Review flow: who moves status, can In Review go back to Draft, can content change while In Review? | (a) IC moves all steps; In Review → Draft allowed; content locked in In Review. (b) Same, but content editable in In Review. (c) Any editor can submit; only IC publishes | (a). Reviewers read a stable document; changes mean "return to draft" |
| OQ-5 | Must some sections be filled before review/publish? | (a) No checks. (b) Summary, Impact, Root cause, Resolution must be non-empty. (c) All text sections non-empty | (b). Stops empty postmortems from satisfying the close gate |
| OQ-6 | What happens to a SEV3/SEV4 postmortem that is still Draft / In Review when the incident is Closed? | (a) Frozen as-is (rule 7). (b) Can still be edited, reviewed and published after Close (needs a rule 7 exception). (c) Close blocked until it is published | (a). Keeps rule 7 unchanged; the UI warns before Close |
| OQ-7 | Incident regresses Resolved → Monitoring while a postmortem exists. What happens? | (a) Postmortem unchanged in every status; a Published one still satisfies the gate. (b) Draft/In Review stays; a Published one reverts to Draft. (c) Postmortem is blocked until Resolved again | (a). Published is read-only (PM-6). Editors can regenerate the Timeline section of a Draft later |
| OQ-8 | Is there a list page of postmortems? | (a) No, only via each incident. (b) `/postmortems` page listing Published postmortems for all logged-in users | (b). Makes PM-6 ("viewable by all") practical |

## 12. Changes to Approved Files

Approved by the product owner on 2026-12-03 and applied.

1. **`CONTEXT.md` §5 (Core Entities)**: add a row `TimelineNoteRevision | timeline-postmortem | Previous versions of edited timeline notes` (OQ-2 = b).
2. **`CONTEXT.md` §9 (build order note, early timeline split, §9.3)**: Covered by the central CONTEXT.md update (contract C3).
3. **`REQUIREMENTS.md` NFR-6**: add "Times written inside stored text (postmortem Timeline section, Markdown export) are in UTC and labeled `UTC`." (T7)

`REQUIREMENTS.md` §8 rule 7 needs **no** change under the OQ-6 default. If OQ-6 = (b), rule 7 must become "Closed incidents are read-only (except follow-up action status and completing an existing postmortem)".

## 13. Out of Scope (this module)

- Deleting timeline entries or postmortems (TP-R3, TP-R11).
- Editing auto entries, or editing other users' notes (including by Admins).
- Comments, approvals or named reviewers on postmortems.
- Re-opening or correcting a Published postmortem.
- Rich-text (WYSIWYG) editor; sections are Markdown text.
- Attachments and screenshots (`REQUIREMENTS.md` §9).
- Export formats other than Markdown (PDF, Confluence, etc.).
- Postmortem templates other than the PM-2 sections.
- Timeline search by text.

## 14. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| TL-1 | TP-R1, TP-R2, TP-R25 | UC-1 |
| TL-2 | TP-R4, TP-R5, TP-R6, TP-R8 | UC-3 |
| TL-3 / rule 6 | TP-R3, TP-R7, TP-R8 | UC-4, UC-5 |
| TL-4 | TP-R9, TP-R10 | UC-2 |
| PM-1 / rule 5 | TP-R11, TP-R12, TP-R24 | UC-6 |
| PM-2 | TP-R13, TP-R14, TP-R15 | UC-6, UC-8, UC-9 |
| PM-3 | TP-R23 | UC-11 |
| PM-4 | TP-R16, TP-R17, TP-R24 | UC-10 |
| PM-5 / rule 4 | TP-R21, TP-R22 | UC-12 |
| PM-6 | TP-R18, TP-R19 | UC-7, UC-14 |
| PM-7 | TP-R19, TP-R26 | UC-13 |
| Rule 7 | TP-R2, TP-R8, TP-R20 | UC-1, UC-3, UC-4, UC-8, UC-10, UC-11 |
| NFR-2 | TP-R1, TP-R7, TP-R24 | UC-1, UC-4, UC-6, UC-10 |
| NFR-6 | TP-R26 | UC-2, UC-6, UC-13 |

## 15. Next Step

Approved. Next: `modules/timeline-postmortem/plan.md`.
