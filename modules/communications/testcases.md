# modules/communications/testcases.md — Communicate Updates: Test Cases

Status: **APPROVED** (2026-12-03, product owner: approved at implementation kickoff)
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) and [`tasks.md`](./tasks.md). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-1.6-03` belongs to task T-1.6. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `I` API integration (Vitest + Supertest + test DB) · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright) · `M` manual check
- **Covers:** requirement (`COM-n`, `TL-n`, `RT-n`, `NFR-n`), rule (`CO-Rn`), use case (`UC-n`), open-question answer (`OQ-n`) or contract item (`C1`–`C6`) from `spec.md` / `CONTEXT.md`.
- Time-based cases use the injected clock, fixed at **`t0 = 2026-12-03T12:00:00Z`** unless stated. No real waiting.
- "Error `X`" means the response body is `{ "error": { "code": "X", ... } }` per `CONTEXT.md` §6.4.
- Default fixtures:
  - Users: `ic` (Member, `COMMANDER` of X), `comms` (Member, `COMMS_LEAD` of X), `responder` (`RESPONDER` of X), `observer` (`OBSERVER` of X), `outsider` (Member, not a participant), `admin` (Admin, not a participant).
  - Incident **X**: `INC-0001`, SEV2, `INVESTIGATING`, services `[API, Billing]`, declared at `t0 − 10 min`.
- "Snapshot" = `statusSnapshot` + `severitySnapshot` of the stored update.

---

## Phase 1 — Shared + Backend

### T-1.1 Shared schemas

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | U | `postStakeholderUpdateSchema` with `message` of 1 / 2000 chars | Accepted | CO-R5, OQ-2 |
| TC-1.1-02 | U | `message` `""` / `"   \n  "` / 2001 chars | Rejected each | CO-R5 |
| TC-1.1-03 | U | `message` `"  hello  "` | Parsed as `"hello"` | CO-R5 |
| TC-1.1-04 | U | `message` `"a\r\nb"` | Parsed as `"a\nb"` (length 3) | P6 |
| TC-1.1-05 | U | 1999 chars + `"\r\n"` + 1 char (2002 raw, 2001 after normalization) / 1998 chars + `"\r\n"` + 1 char (2000 after) | Rejected / accepted | P6, CO-R5 |
| TC-1.1-06 | U | `message` with line breaks inside | Line breaks kept | CO-R5 |
| TC-1.1-07 | U | Body `{ message: "x", statusSnapshot: "RESOLVED", severity: "SEV1" }` | Output is `{ message: "x" }` only | CO-R2 |
| TC-1.1-08 | U | Body `{ message: 42 }` / `{}` | Rejected | UC-1 |
| TC-1.1-09 | U | `statusViewQuerySchema` with `{}` | `{ section: "ACTIVE", page: 1, pageSize: 20 }` | UC-3 |
| TC-1.1-10 | U | `section: "RECENTLY_RESOLVED"` / `"CLOSED"` / `"active"` | Accepted / rejected / rejected | UC-3 |
| TC-1.1-11 | U | `pageSize: 101` on both list schemas | Rejected | CONTEXT §6.4 |

### T-1.2 Overdue rule, time helper, templates

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `isUpdateOverdue` SEV1, `INVESTIGATING`, no update, declared `t0 − 31 min` | `true` | CO-R11, UC-6, OQ-6 |
| TC-1.2-02 | U | Same, last update `t0 − 10 min` | `false` | CO-R11, UC-6 |
| TC-1.2-03 | U | SEV2, `IDENTIFIED`, last update `t0 − 45 min` | `true` | CO-R11 |
| TC-1.2-04 | U | SEV3 and SEV4, no update for 2 h | `false` each | CO-R11, UC-6 |
| TC-1.2-05 | U | SEV1, `RESOLVED`, no update for 2 h; SEV1, `CLOSED` | `false` each | CO-R11, UC-6 |
| TC-1.2-06 | U | SEV1, `MONITORING`, last update exactly `t0 − 30:00` / `t0 − 30:01` | `false` / `true` (strictly greater) | CO-R11 |
| TC-1.2-07 | U | SEV1, `INVESTIGATING`, declared `t0 − 2 h`, last update `t0 − 5 min` | `false` (`lastUpdateAt` used when present, not declare time) | CO-R11 |
| TC-1.2-08 | U | Severity raised: SEV3 incident declared `t0 − 2 h` with no update, now evaluated as SEV1 | `true` (current severity counts) | CO-R11, OQ-6 |
| TC-1.2-09 | U | `minutesSince("t0 − 90 s", t0)` / `minutesSince("t0 + 30 s", t0)` | `1` / `0` (floor, never negative) | UC-6 |
| TC-1.2-10 | U | `UPDATE_OVERDUE_MINUTES`, `STATUS_VIEW_RESOLVED_WINDOW_HOURS` | `30`, `24` | Spec §4.4 |
| TC-1.2-11 | U | `STAKEHOLDER_UPDATE_TEMPLATES` keys | Exactly `investigating`, `identified`, `mitigated`, `monitoring`, `resolved`; each has non-empty `label` and `body` | COM-6, Spec §4.3 |
| TC-1.2-12 | U | `templateForStatus` for each `IncidentStatus` | `INVESTIGATING→investigating`, `IDENTIFIED→identified`, `MONITORING→monitoring`, `RESOLVED→resolved`, `CLOSED→null`; `mitigated` never returned | Spec §4.3 |
| TC-1.2-13 | U | `fillTemplate("{number} {title} {services} {severity} {status}", X)` | `"INC-0001 <title> API, Billing SEV2 Investigating"` | UC-7 |
| TC-1.2-14 | U | `fillTemplate` with no services | `{services}` → `"affected services"` | UC-7 |
| TC-1.2-15 | U | Body with `{services}` twice; body with `{unknown}` | Both replaced; `{unknown}` kept as typed | UC-7 |
| TC-1.2-16 | U | Every template filled for X | Result has no `{`…`}` placeholders left and is ≤ 2000 chars | COM-6, CO-R5 |

### T-1.3 Data model

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.3-01 | I | Run migrations on an empty DB | Succeeds; table `stakeholder_updates` with columns per spec §4.1, no `updated_at`; index on `(incident_id, created_at DESC, id DESC)` | Spec §4.1 |
| TC-1.3-02 | I | Raw insert with `status_snapshot = 'CLOSED'` | Fails on check constraint | CO-R3, P7 |
| TC-1.3-03 | I | Raw insert with empty message / 2001-char message | Fails on constraint | CO-R5, P7 |
| TC-1.3-04 | I | Raw insert with unknown `incident_id` / `author_id` | Fails on foreign key | Spec §4.1 |

### T-1.4 Repository

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.4-01 | I | 3 updates on X at `t0−30`, `t0−20`, `t0−10` min; `listForIncident(X)` | Order `t0−10`, `t0−20`, `t0−30`; `total 3` | CO-R8 |
| TC-1.4-02 | I | Two updates with the same `createdAt` | Ordered by `id` descending; stable across calls | CO-R8 |
| TC-1.4-03 | I | 25 updates, page 2 size 20 | 5 items, `total 25` | CONTEXT §6.4 |
| TC-1.4-04 | I | Incidents X (2 updates), Y (1 update), Z (none); `findLatestForIncidents([X,Y,Z])` | X → its newest, Y → its only one, Z absent | P1 |
| TC-1.4-05 | I | `findLatestForIncidents([])` | `[]`; no SQL query issued (spy on Prisma) | P1 |
| TC-1.4-06 | I | Author later deactivated | List and latest still return author `{ id, name }` | Spec §4.1, AU-R16 |
| TC-1.4-07 | I | Rows from another incident | Never returned for X | UC-2 |

### T-1.5 Pure domain

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.5-01 | U | `toStakeholderUpdateDto(row)` | Fields exactly per spec §4.2; `createdAt` ISO string ending in `Z` | NFR-6 |
| TC-1.5-02 | U | `resolvedSinceFor('RECENTLY_RESOLVED', t0)` / `('ACTIVE', t0)` | `t0 − 24 h` / `undefined` | CO-R9, OQ-3 |
| TC-1.5-03 | U | `buildStatusViewItem(X, null, t0)` | `latestUpdate null`, `lastUpdateAt null`, `updateOverdue false` (SEV2 declared 10 min ago) | CO-R10 |
| TC-1.5-04 | U | `buildStatusViewItem(X, update at t0−5, t0)` | `latestUpdate` = DTO, `lastUpdateAt` = its `createdAt` | COM-3 |
| TC-1.5-05 | U | Incident input carries extra fields `summary`, `participants`, `notes`, `declaredBy` | Output keys are exactly the `StatusViewItem` keys; none of the extra fields present | COM-3, OQ-4 |
| TC-1.5-06 | U | SEV1 incident declared `t0 − 40 min`, no update | `updateOverdue true` | CO-R11 |

### T-1.6 Post a stakeholder update — `POST /incidents/:id/stakeholder-updates`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.6-01 | I | `ic` posts `{ message: "Investigating API errors" }` on X | `201`; body is `StakeholderUpdateDto` with `statusSnapshot INVESTIGATING`, `severitySnapshot SEV2`, `author { id: ic, name }`, `createdAt = t0` | COM-1, UC-1 |
| TC-1.6-02 | I | `comms` posts on X | `201` | CO-R1 |
| TC-1.6-03 | I | After TC-1.6-01 | One `stakeholder_updates` row; one timeline entry `STAKEHOLDER_UPDATE_POSTED` with `actorId ic`, `occurredAt t0`, `details { stakeholderUpdateId, message, status: INVESTIGATING, severity: SEV2 }` | CO-R6, TL-1, NFR-2 |
| TC-1.6-04 | I | After TC-1.6-01 | Event `stakeholder-update.created` emitted exactly once, payload `{ incidentId: X, actorId: ic, occurredAt: t0, updateId, severity: SEV2, status: INVESTIGATING }`; payload has no `message` key | CO-R7, C5 |
| TC-1.6-05 | I | Body also has `statusSnapshot: "RESOLVED", severitySnapshot: "SEV4"` | `201`; snapshot is `INVESTIGATING` / `SEV2` (incident's values) | CO-R2 |
| TC-1.6-06 | I | X changed to SEV1 / `IDENTIFIED` before posting | Snapshot `SEV1` / `IDENTIFIED` | CO-R2, COM-1 |
| TC-1.6-07 | I | `responder`, `observer`, `outsider` each post on X | `403 FORBIDDEN`, `details { requiredRoles: [COMMANDER, COMMS_LEAD], actualRole }` (`RESPONDER` / `OBSERVER` / `null`); no row | CO-R1 |
| TC-1.6-08 | I | `admin` (not a participant) posts on X | `403 FORBIDDEN` | CO-R1, C2 |
| TC-1.6-09 | I | X is `CLOSED`; `ic` posts | `409 INCIDENT_CLOSED`; no row; no timeline entry; no event | CO-R3 |
| TC-1.6-10 | I | X is `RESOLVED`; `ic` posts | `201`; `statusSnapshot RESOLVED` | CO-R3, OQ-7 |
| TC-1.6-11 | I | X is `CLOSED`; `responder` posts | `403 FORBIDDEN` (role before business rule) | C1 |
| TC-1.6-12 | I | Unknown UUID; `ic` posts | `404 NOT_FOUND` | UC-1 |
| TC-1.6-13 | I | Non-UUID `:id` (`INC-0001`, `abc`) | `400 VALIDATION_ERROR` | C1 |
| TC-1.6-14 | I | Unknown UUID with empty message | `400 VALIDATION_ERROR` (validation before 404) | C1 |
| TC-1.6-15 | I | `outsider` posts empty message on X | `400 VALIDATION_ERROR` (validation before 403) | C1 |
| TC-1.6-16 | I | Message `""`, whitespace only, 2001 chars | `400 VALIDATION_ERROR` each; no row | CO-R5 |
| TC-1.6-17 | I | Message `"<script>alert(1)</script>\nline 2"` | `201`; stored and returned byte-for-byte (after trim), not escaped or stripped by the API | CO-R5, §10 |
| TC-1.6-18 | I | No session | `401 UNAUTHENTICATED` | NFR-1 |
| TC-1.6-19 | I | `timelineService.record` forced to throw | `500`; no `stakeholder_updates` row; no event emitted | NFR-2, UC-1 |
| TC-1.6-20 | I | Status change on X and a post by `comms` started concurrently | Both succeed; the update's snapshot equals X's status at the moment the post committed (before or after the change, never a mix); timeline order matches | CO-R2 |
| TC-1.6-21 | I | `PATCH` / `DELETE /incidents/X/stakeholder-updates/:uid` | `404 NOT_FOUND` (no such route) | CO-R4, OQ-1 |
| TC-1.6-22 | I | Capture logs during TC-1.6-01 | One info line with `stakeholderUpdateId`, `incidentId`, `authorId`; message text appears in no log line | §10, CONTEXT §6.7 |
| TC-1.6-23 | I | Request with foreign `Origin` header | `403 FORBIDDEN` (auth origin check) | Auth plan P3 |

### T-1.7 List updates — `GET /incidents/:id/stakeholder-updates`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.7-01 | I | X has 3 updates; `outsider` lists | `200`; `{ items, total: 3, page: 1, pageSize: 20 }`; newest first | COM-2, CO-R8, C2 |
| TC-1.7-02 | I | `observer`, `admin` list | `200` each | C2 |
| TC-1.7-03 | I | X is `CLOSED` | `200`, updates returned | UC-2, Spec C4 |
| TC-1.7-04 | I | X has no updates | `200`, `items []`, `total 0` | UC-2 |
| TC-1.7-05 | I | `?page=2&pageSize=2` with 3 updates | 1 item (the oldest) | CONTEXT §6.4 |
| TC-1.7-06 | I | `?pageSize=101` / `?page=0` | `400 VALIDATION_ERROR` | CONTEXT §6.4 |
| TC-1.7-07 | I | Unknown UUID / non-UUID id | `404 NOT_FOUND` / `400 VALIDATION_ERROR` | UC-2, C1 |
| TC-1.7-08 | I | Author deactivated after posting | Item still shows `author.name` | UC-2 |
| TC-1.7-09 | I | No session | `401` | NFR-1 |
| TC-1.7-10 | I | `getLatestForIncidents([X, Y])` (service) | `Map` with X → newest DTO, Y missing when no update | Spec §9.1 |

### T-1.8 Status view — `GET /stakeholder-status/incidents`

Fixture set for this task (clock `t0`):

| Incident | Severity | Status | Declared | Resolved | Updates |
|----------|----------|--------|----------|----------|---------|
| A | SEV1 | `INVESTIGATING` | `t0 − 40 min` | — | none |
| B | SEV2 | `IDENTIFIED` | `t0 − 3 h` | — | one at `t0 − 10 min` |
| C | SEV3 | `MONITORING` | `t0 − 2 h` | — | none |
| D | SEV1 | `MONITORING` | `t0 − 1 h` | — | one at `t0 − 45 min` |
| R1 | SEV2 | `RESOLVED` | `t0 − 5 h` | `t0 − 2 h` | one at `t0 − 2 h` |
| R2 | SEV1 | `RESOLVED` | `t0 − 3 d` | `t0 − 25 h` | none |
| K | SEV1 | `CLOSED` | `t0 − 2 d` | `t0 − 30 h` | one |

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.8-01 | I | `outsider` calls with no query | `200`; section `ACTIVE`: A, D, B, C in that order (SEV1 by `createdAt` desc → A then D; then SEV2 B; then SEV3 C) | COM-3, CO-R9, UC-3, C2 |
| TC-1.8-02 | I | `?section=RECENTLY_RESOLVED` | Only R1 (R2 resolved > 24 h ago); K never | CO-R9, OQ-3 |
| TC-1.8-03 | I | RESOLVED incident with `resolvedAt` exactly `t0 − 24 h` / `t0 − 24 h − 1 s` | Included / excluded | CO-R9 |
| TC-1.8-04 | I | Two RESOLVED incidents in window | Sorted by `resolvedAt` newest first | UC-3 |
| TC-1.8-05 | I | K (`CLOSED`) in either section | Never present | CO-R9 |
| TC-1.8-06 | I | Item A | `latestUpdate null`, `lastUpdateAt null`, `updateOverdue true` | CO-R10, CO-R11 |
| TC-1.8-07 | I | Item B | `latestUpdate` = its update DTO, `updateOverdue false` | CO-R11 |
| TC-1.8-08 | I | Item C (SEV3, no update for 2 h) | `updateOverdue false` | CO-R11 |
| TC-1.8-09 | I | Item D (SEV1, update 45 min ago) | `updateOverdue true` | CO-R11 |
| TC-1.8-10 | I | Item R1 (`RESOLVED`) | `updateOverdue false`; `resolvedAt` set | CO-R11 |
| TC-1.8-11 | I | Any item | Keys exactly `incidentId, number, title, severity, status, services, createdAt, resolvedAt, latestUpdate, lastUpdateAt, updateOverdue`; no `summary`, notes, timeline, participants, actions | COM-3, OQ-4 |
| TC-1.8-12 | I | `services` on A with two services | `[{ id, name }, { id, name }]` | COM-3 |
| TC-1.8-13 | I | R1 regressed to `MONITORING` | Appears in `ACTIVE`, not in `RECENTLY_RESOLVED` | CO-R9 |
| TC-1.8-14 | I | Clock moved to `t0 + 25 min`; B's update now 35 min old | B `updateOverdue true` (computed at read time) | CO-R12 |
| TC-1.8-15 | I | `?section=CLOSED` / `?section=foo` | `400 VALIDATION_ERROR` | UC-3 |
| TC-1.8-16 | I | `?pageSize=2` on `ACTIVE` | 2 items (A, D), `total 4` | CONTEXT §6.4 |
| TC-1.8-17 | I | No session | `401` | NFR-1, §10 |
| TC-1.8-18 | I | 30 active incidents with updates; spy on Prisma | Latest updates fetched with one query for the page (no per-incident query) | P1 |

### T-1.9 Seed

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.9-01 | I | Run seed twice | Same stakeholder update rows (count and IDs) | Plan §4.6 |
| TC-1.9-02 | I | After seed, call status view at seed time | Seeded SEV1 with no update has `updateOverdue true`; seeded SEV2 shows latest update | UC-6 demo |
| TC-1.9-03 | M | `npm test -w apps/api -- --coverage` | ≥ 80% lines on `src/modules/communications/**` | NFR-5 |

---

## Phase 2 — Frontend

### T-2.1 Hooks and `useNow`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | C | `useStakeholderUpdates(X)` | Query key `['incidents','detail',X,'stakeholder-updates']`; requests `page=1&pageSize=20`; `fetchNextPage` requests `page=2` | C6, UC-2 |
| TC-2.1-02 | C | `useStatusView('ACTIVE')` | Query key `['stakeholder-status','ACTIVE']`; requests `section=ACTIVE&page=1&pageSize=50` | C6, UC-3 |
| TC-2.1-03 | C | `usePostStakeholderUpdate(X)` success | Invalidates `['incidents','detail',X,'stakeholder-updates']` and `['stakeholder-status']` (all sections) | UC-4 |
| TC-2.1-04 | C | Post fails with `409` | No invalidation; error exposed as `ApiError` with code | UC-1 |
| TC-2.1-05 | C | `useNow()` with fake timers, advance 60 s | Re-renders with new `Date`; timer cleared on unmount | CO-R12 |

### T-2.2 Freshness label

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.2-01 | C | `lastUpdateAt = now − 7 min` | Text "Last update 7 minutes ago"; tooltip shows local absolute time | UC-6, NFR-6 |
| TC-2.2-02 | C | `lastUpdateAt null` | "No stakeholder update yet" | CO-R10 |
| TC-2.2-03 | C | SEV1 active, last update 29 min ago; advance fake clock 2 min | Badge "No update for 31 min" appears without refetch | CO-R12, UC-6 |
| TC-2.2-04 | C | SEV1, no update, declared 35 min ago | Badge "No update for 35 min" (counted from declare time) | UC-6, OQ-6 |
| TC-2.2-05 | C | SEV3 no update 2 h; SEV1 `RESOLVED` | No badge | CO-R11 |
| TC-2.2-06 | C | "1 minute ago" vs "N minutes ago" | Singular / plural correct | UC-6 |

### T-2.3 Composer and templates

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.3-01 | C | Type "All good" and Post | One `POST` with body `{ message: "All good" }` only; dialog closes | UC-1 |
| TC-2.3-02 | C | Empty / whitespace-only text, Post | Inline error; no request | CO-R5 |
| TC-2.3-03 | C | Type 2001 chars | Counter shows `2001 / 2000` in error style; Post disabled or shows error; no request | CO-R5 |
| TC-2.3-04 | C | Empty box, pick "Investigating" | Box filled with `fillTemplate` result for the incident | UC-7, COM-6 |
| TC-2.3-05 | C | Box has text, pick a template, confirm "Replace" | Box replaced | UC-7 |
| TC-2.3-06 | C | Box has text, pick a template, cancel | Box unchanged | UC-7 |
| TC-2.3-07 | C | Edit filled template then Post | Posted text is the edited text | CO-R14 |
| TC-2.3-08 | C | Server returns `409 INCIDENT_CLOSED` / `403 FORBIDDEN` | Inline message "This incident is closed" / "You are not allowed to post updates"; dialog stays open, text kept | Spec §8 |
| TC-2.3-09 | C | Picker lists all five templates by label | Investigating, Cause identified, Mitigated, Monitoring, Resolved | Spec §4.3 |

### T-2.4 Stakeholder updates panel

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.4-01 | C | `viewer.role` `COMMANDER` / `COMMS_LEAD`, X open | "Post update" button visible | CO-R1, Spec §8 |
| TC-2.4-02 | C | `viewer.role` `RESPONDER` / `OBSERVER` / `null` (incl. Admin) | No "Post update" button | CO-R1 |
| TC-2.4-03 | C | `COMMANDER` on a `CLOSED` incident | No button; list still shown | CO-R3 |
| TC-2.4-04 | C | Three updates returned | Rendered newest first with message, status and severity badges, author name, relative time | COM-2 |
| TC-2.4-05 | C | No updates | Empty state "No stakeholder update yet" | CO-R10 |
| TC-2.4-06 | C | `total 25`, first page shown, click "Load more" | 25 items; button gone | UC-2 |
| TC-2.4-07 | C | Message `"<b>bold</b>\nline 2"` | Rendered literally as text with `<b>` visible and a line break; no `<b>` element in DOM | CO-R5, §10 |
| TC-2.4-08 | C | Header freshness uses the newest item | "Last update N minutes ago" from first item | UC-6 |

### T-2.5 Post-update prompt

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.5-01 | C | `prompt('IDENTIFIED')` | Dialog "Post a stakeholder update?" with box pre-filled from the `identified` template | COM-4, UC-5 |
| TC-2.5-02 | C | `prompt` for `INVESTIGATING`, `MONITORING`, `RESOLVED` | Pre-filled from matching template each | UC-5 |
| TC-2.5-03 | C | Regression `prompt('IDENTIFIED')` after `MONITORING` | Dialog shown, `identified` template | UC-5 |
| TC-2.5-04 | C | `prompt('CLOSED')` | No dialog | UC-5 |
| TC-2.5-05 | C | Click Skip | Dialog closes; zero network requests | CO-R13 |
| TC-2.5-06 | C | Click Post | Exactly one `POST` request; dialog closes on success | UC-5 |
| TC-2.5-07 | C | Template fill uses the new status, not the cached old one | `{status}` in body shows the new status label | UC-5 |

### T-2.6 Status view page

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.6-01 | C | API returns items for both sections | Two headed sections "Active" and "Recently resolved", items in API order | COM-3, OQ-3 |
| TC-2.6-02 | C | Card content | Number, title, severity, status, service names, latest message, freshness text | COM-3 |
| TC-2.6-03 | C | Item `updateOverdue true` | Card highlighted and shows overdue badge | COM-5 |
| TC-2.6-04 | C | Active section empty / Recently resolved empty | "No active incidents" / "Nothing resolved in the last 24 hours" | UC-3 |
| TC-2.6-05 | C | Click a card | Navigates to `/incidents/:id` | Spec §8 |
| TC-2.6-06 | C | Any user | No post button or other write control on the page | COM-3 |
| TC-2.6-07 | C | Long message | Clamped to 3 lines | Spec §8 |
| TC-2.6-08 | M | View `/status` at 1366 px and 768 px wide | Readable, no horizontal scroll | NFR-4 |

### T-2.7 Wiring

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.7-01 | C | Member opens app shell | "Status" nav link visible, goes to `/status` | Spec §8 |
| TC-2.7-02 | C | Logged-out visit to `/status` | Redirect to `/login?next=/status` | NFR-1 |
| TC-2.7-03 | C | IC changes status successfully on incident page | Prompt dialog opens | COM-4 |
| TC-2.7-04 | C | Status change fails (`409 INVALID_TRANSITION`) | No prompt | UC-5 |
| TC-2.7-05 | C | Incident page renders | `StakeholderUpdatesPanel` shown in its slot | Spec §9.1 |
| TC-2.7-06 | M | Run existing `incidents` and `auth` web test suites | All pass | Scope check |

### T-2.8 End-to-end

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.8-01 | E | IC posts an update on a seeded incident; second browser context (Member) opens `/status` | Update message and "Last update 0 minutes ago" visible on that incident's card | COM-1, COM-3 |
| TC-2.8-02 | E | Responder opens the same incident | Updates list visible; no "Post update" button | CO-R1 |
| TC-2.8-03 | E | Member opens `/status` after seed | Seeded SEV1 with no update is highlighted as overdue | COM-5 |
| TC-2.8-04 | E | IC changes status to `IDENTIFIED` → prompt → Post | New update first in the panel with `IDENTIFIED` badge; timeline shows a stakeholder update entry | COM-4, TL-1 |
| TC-2.8-05 | E | IC changes status → prompt → Skip | Panel unchanged | CO-R13 |
| TC-2.8-06 | E | After `realtime` is built: second context on `/status` while IC posts | Card updates within 1 s without reload | RT-2, NFR-3 (re-run in `realtime` wrap-up) |

### T-2.9 Wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.9-01 | M | `npm run lint`, `npm test`, `npm run test:e2e` | All green; coverage gate met | NFR-5 |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| COM-1 | TC-1.1-01..08, TC-1.6-01..06, TC-2.3-01, TC-2.8-01 |
| COM-2 | TC-1.4-01..03, TC-1.7-01..05, TC-2.4-04, TC-2.4-06 |
| COM-3 | TC-1.5-05, TC-1.8-01..13, TC-2.6-01..06, TC-2.8-01 |
| COM-4 | TC-2.5-01..07, TC-2.7-03..04, TC-2.8-04..05 |
| COM-5 | TC-1.2-01..09, TC-1.8-06..10, TC-1.8-14, TC-2.2-01..06, TC-2.6-03, TC-2.8-03 |
| COM-6 | TC-1.2-11..16, TC-2.3-04..07, TC-2.3-09 |
| TL-1 / NFR-2 | TC-1.6-03, TC-1.6-19, TC-2.8-04 |
| RT-1 / RT-2 (event + keys) | TC-1.6-04, TC-2.1-01..03, TC-2.8-06 |
| NFR-1 | TC-1.6-07..08, TC-1.6-18, TC-1.7-09, TC-1.8-17, TC-2.7-02 |
| NFR-4 | TC-2.6-08 |
| NFR-5 | TC-1.9-03, TC-2.9-01 |
| NFR-6 | TC-1.5-01, TC-2.2-01 |
| C1 check order | TC-1.6-11, TC-1.6-13..15, TC-1.7-07 |
| CO-R2 snapshot | TC-1.1-07, TC-1.6-05..06, TC-1.6-20 |
| CO-R4 immutable | TC-1.3-01, TC-1.6-21 |
| §10 security | TC-1.6-17, TC-1.6-22, TC-2.4-07 |

## Next Step

**Gate:** human approval of this `testcases.md`. Then implementation, task by task, starting at T-1.1.
