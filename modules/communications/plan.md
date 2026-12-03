# modules/communications/plan.md — Communicate Updates: Architecture and Approach

Status: **APPROVED** (2026-12-03, product owner: approved at implementation kickoff)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (spec Open Questions OQ-1 – OQ-7 resolved with their proposed defaults, 2026-12-03). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved), incl. cross-module contract C1 – C6.

---

## 1. Plan Decisions

Plan-level questions were answered with the recommended option (product owner instruction, 2026-12-03: "use the recommended answer").

| # | Question | Options | Decision (recommended) |
|---|----------|---------|------------------------|
| P1 | How to fetch the latest update for many incidents (status view)? | (a) Postgres `DISTINCT ON` via `prisma.$queryRaw`. (b) Prisma `findMany({ distinct })` (de-duplicates in memory). (c) One query per incident | **(a)**. One indexed query per page, no N+1, uses the `(incident_id, created_at DESC, id DESC)` index |
| P2 | Where is the status-view sort done? | (a) In `incidentService.listForStatusView` (DB `ORDER BY`). (b) In communications after fetch | **(a)**. Sorting must happen before pagination, so the DB does it. Needs one line added to the `incidents` spec (see §9) |
| P3 | How does the panel know whether to show "Post update"? | (a) `IncidentDetail.viewer.role` from the incident detail query. (b) New endpoint | **(a)**. Already exists (incidents spec §4.2); no extra request |
| P4 | How does the post-status-change prompt (COM-4) reach the incident page? | (a) React context provider wrapping the incident detail page + `useStakeholderUpdatePrompt()` hook. (b) Global event emitter | **(a)**. Scoped to one incident, testable, no globals |
| P5 | How do "N minutes ago" and the overdue flag update over time? | (a) `useNow(60_000)` hook + shared `isUpdateOverdue()`. (b) Refetch from server every 60 s | **(a)**. No extra traffic; same rule as the API (CO-R12) |
| P6 | Line endings and length counting for `message` | (a) Normalize `\r\n` → `\n`, trim, then count. (b) Count raw | **(a)**. Same length on every OS; what the user sees is what is counted |
| P7 | DB-level safety for invariants | (a) `CHECK` constraints for message length and `status_snapshot <> 'CLOSED'`, plus Zod. (b) Zod only | **(a)**. Defence in depth; the table is append-only and audit-relevant |
| P8 | Time source | Injected `clock` from `common/clock.ts` (auth T-0.4) | Same as auth. Tests fix time, no waiting |
| P9 | Pagination on the status view page | (a) "Load more" (`useInfiniteQuery`, pageSize 50). (b) Fetch max 100, no paging | **(a)**. Same pattern as the incident panel; respects CONTEXT §6.4 max 100 |

## 2. Approach Overview

Prerequisites (built earlier, see CONTEXT §9): `auth` (all), `incidents` (incl. early `people` read functions, early `timelineService.record`, `incidentService.listForStatusView`, `IncidentDetail.viewer`), `actions`. `realtime` is built after this module; until then, lists refresh on the poster's own mutation only.

| Phase | Builds | Why this order |
|-------|--------|----------------|
| **1 — Shared + backend** | Shared schemas, rules and templates; `StakeholderUpdate` model; repository; post, list and status-view endpoints; seed | Server is the authority (NFR-1); shared rules are used by both sides |
| **2 — Frontend** | Query hooks, freshness display, composer, panel, prompt, status view page, end-to-end journeys | Uses the finished API |

## 3. Phase 1 — Shared Package (`packages/shared/src/communications/`)

### 3.1 Schemas and types (`schemas.ts`, `types.ts`)

| Export | Definition |
|--------|------------|
| `messageSchema` | `z.string().transform(s => s.replace(/\r\n/g, '\n').trim()).pipe(z.string().min(1).max(2000))` (P6) |
| `postStakeholderUpdateSchema` | `z.object({ message: messageSchema })`. Unknown keys stripped (CO-R2) |
| `stakeholderUpdateListQuerySchema` | `paginationQuerySchema` (T-0.2) |
| `StatusViewSection` | `'ACTIVE' \| 'RECENTLY_RESOLVED'` |
| `statusViewQuerySchema` | `paginationQuerySchema.extend({ section: z.enum(['ACTIVE','RECENTLY_RESOLVED']).default('ACTIVE') })` |
| `StakeholderUpdateDto` | Spec §4.2 |
| `StatusViewItem` | Spec §4.2 |

### 3.2 Constants and pure functions (`overdue.ts`, `time.ts`)

```ts
export const UPDATE_OVERDUE_MINUTES = 30;
export const STATUS_VIEW_RESOLVED_WINDOW_HOURS = 24;
export const ACTIVE_STATUSES = ['INVESTIGATING', 'IDENTIFIED', 'MONITORING'] as const; // contract C2

export function minutesSince(iso: string, now: Date): number; // floor, never negative

export function isUpdateOverdue(input: {
  severity: Severity; status: IncidentStatus;
  lastUpdateAt: string | null; createdAt: string; now: Date;
}): boolean;
// true only if severity ∈ {SEV1, SEV2} AND status ∈ ACTIVE_STATUSES
// AND now − (lastUpdateAt ?? createdAt) > 30 min (strictly greater; exactly 30:00 is not overdue)
```

If `ACTIVE_STATUSES` already exists in shared (from `incidents`), re-use it instead of redefining.

### 3.3 Templates (`templates.ts`)

```ts
export type StakeholderTemplateKey = 'investigating' | 'identified' | 'mitigated' | 'monitoring' | 'resolved';
export const STAKEHOLDER_UPDATE_TEMPLATES: readonly { key; label; body }[];
export function templateForStatus(status: IncidentStatus): StakeholderTemplate | null; // CLOSED → null
export function fillTemplate(body: string, ctx: { number; title; services: { name }[]; severity; status }): string;
```

| `key` | `label` | `body` |
|-------|---------|--------|
| `investigating` | Investigating | `We are investigating an issue affecting {services}. Severity: {severity}. We will post the next update within 30 minutes.` |
| `identified` | Cause identified | `We have identified the cause of {number} ({title}) affecting {services} and are working on a fix. Next update within 30 minutes.` |
| `mitigated` | Mitigated | `A mitigation is in place for {number} ({title}). {services} should be recovering. We continue to watch closely.` |
| `monitoring` | Monitoring | `A fix has been applied for {number}. We are monitoring {services} to confirm full recovery. Current status: {status}.` |
| `resolved` | Resolved | `{number} ({title}) is resolved. {services} are operating normally. A postmortem will follow.` |

`fillTemplate` rules: `{services}` → names joined with `", "`, or `"affected services"` if empty. `{status}` → human label (`Investigating`, `Identified`, `Monitoring`, `Resolved`). `{severity}` → `SEV1` … `SEV4`. Every occurrence is replaced. Unknown placeholders stay as typed. Status → template: `INVESTIGATING → investigating`, `IDENTIFIED → identified`, `MONITORING → monitoring`, `RESOLVED → resolved`, `CLOSED → null`. `mitigated` is never suggested; only picked by hand.

## 4. Phase 1 — Backend

### 4.1 Data model (Prisma)

```prisma
model StakeholderUpdate {
  id               String         @id @default(uuid()) @db.Uuid
  incidentId       String         @map("incident_id") @db.Uuid
  message          String         @db.VarChar(2000)
  statusSnapshot   IncidentStatus @map("status_snapshot")
  severitySnapshot Severity       @map("severity_snapshot")
  authorId         String         @map("author_id") @db.Uuid
  createdAt        DateTime       @map("created_at") @db.Timestamptz   // set by the service from clock()
  incident         Incident       @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  author           User           @relation(fields: [authorId], references: [id], onDelete: Restrict)

  @@index([incidentId, createdAt(sort: Desc), id(sort: Desc)])
  @@map("stakeholder_updates")
}
```

- Back-relations `stakeholderUpdates StakeholderUpdate[]` are added to `Incident` and `User` (Prisma needs both sides; no column change on those tables).
- Migration adds by hand-edited SQL (P7):
  - `CHECK (char_length(message) BETWEEN 1 AND 2000)`
  - `CHECK (status_snapshot <> 'CLOSED')`
- No `updated_at`; no update or delete code path exists (CO-R4). `onDelete: Restrict` because incidents and users are never hard-deleted.

### 4.2 File layout

```
apps/api/src/modules/communications/
├── stakeholder-updates.routes.ts      # /incidents/:id/stakeholder-updates
├── stakeholder-updates.controller.ts
├── stakeholder-updates.service.ts     # post, listForIncident, getLatestForIncidents
├── stakeholder-updates.repository.ts  # Prisma + $queryRaw (P1)
├── status-view.routes.ts              # /stakeholder-status/incidents
├── status-view.controller.ts
├── status-view.service.ts             # list(section, paging, now)
├── communications.domain.ts           # pure mappers (4.3)
└── __tests__/
```

Two resources, so files carry resource prefixes (CONTEXT §4). Routers mount under `requireAuth` in `app.ts`.

### 4.3 Pure domain (`communications.domain.ts`)

| Function | Returns |
|----------|---------|
| `toStakeholderUpdateDto(row)` | `StakeholderUpdateDto`; `createdAt` as ISO UTC with `Z` |
| `resolvedSinceFor(section, now)` | `now − 24 h` for `RECENTLY_RESOLVED`, `undefined` for `ACTIVE` |
| `buildStatusViewItem(incident, latest \| null, now)` | `StatusViewItem`: copies only the allowed incident fields (spec §4.2, OQ-4), sets `latestUpdate`, `lastUpdateAt = latest?.createdAt ?? null`, `updateOverdue = isUpdateOverdue(...)` |

`buildStatusViewItem` builds the object field by field (no spread of the incident), so a new incident field can never leak to the status view.

### 4.4 Repository (`stakeholder-updates.repository.ts`)

| Function | Query |
|----------|-------|
| `create(tx, data)` | `tx.stakeholderUpdate.create({ data, include: { author: { select: { id, name } } } })` |
| `listForIncident(incidentId, { page, pageSize })` | `findMany` ordered `createdAt desc, id desc`, `skip/take`, author `{ id, name }`; plus `count` |
| `findLatestForIncidents(ids)` | `ids.length === 0` → `[]` without a query. Else `$queryRaw`: `SELECT DISTINCT ON (su.incident_id) su.*, u.name AS author_name FROM stakeholder_updates su JOIN users u ON u.id = su.author_id WHERE su.incident_id = ANY(${ids}::uuid[]) ORDER BY su.incident_id, su.created_at DESC, su.id DESC` |

Author name is read through the join, so a deactivated author still shows (AU-R16).

### 4.5 Flows

**Post (UC-1)**, check order per contract C1:

1. `requireAuth` → `401`.
2. Controller: `validate({ params: uuidParam, body: postStakeholderUpdateSchema })` → `400` (non-UUID `:id` is `400`, as incident mutations take UUID only).
3. Service, inside `prisma.$transaction(async tx => …)`:
   1. `incidentService.getIncidentOrThrow(id, { tx })` → `404`.
   2. `participantService.requireIncidentRole(id, user.id, ['COMMANDER','COMMS_LEAD'], { tx })` → `403 { requiredRoles, actualRole }`.
   3. `const inc = await incidentService.assertWritable(tx, id)` → row lock; `409 INCIDENT_CLOSED` if `CLOSED`.
   4. `now = clock()`; `repo.create(tx, { incidentId, message, statusSnapshot: inc.status, severitySnapshot: inc.severity, authorId, createdAt: now })`.
   5. `timelineService.record(tx, { incidentId, type: 'STAKEHOLDER_UPDATE_POSTED', actorId, details: { stakeholderUpdateId, message, status, severity }, occurredAt: now })`.
   6. Queue `stakeholder-update.created { incidentId, actorId, occurredAt, updateId, severity, status }` on the event bus after-commit queue (same mechanism `record()` uses).
4. After commit: queued events fire once. On rollback: none fire.
5. Log `info { event: 'stakeholder-update.posted', stakeholderUpdateId, incidentId, authorId }`. Never the message.
6. `201` + `StakeholderUpdateDto`.

**List (UC-2)**: `validate({ params: uuidParam, query: paginationQuerySchema })` → `incidentService.getIncidentOrThrow(id)` (`404`) → `repo.listForIncident` → `200 { items, total, page, pageSize }`. No role check (contract C2). Works on `CLOSED`.

**Status view (UC-3)**: `validate({ query: statusViewQuerySchema })` → `statusViewService.list(section, paging, clock())`:
1. `incidentService.listForStatusView({ section, resolvedSince: resolvedSinceFor(section, now), page, pageSize })`.
2. `stakeholderUpdateService.getLatestForIncidents(page.items.map(i => i.id))`.
3. `items = page.items.map(i => buildStatusViewItem(i, latest.get(i.id) ?? null, now))`.
4. `200 { items, total, page, pageSize }`. Order is as returned by `incidents` (P2): `ACTIVE` by severity (`SEV1` first) then `createdAt` desc; `RECENTLY_RESOLVED` by `resolvedAt` desc.

No transaction for reads; a value that changes between steps 1 and 2 is fixed by the next live refresh.

### 4.6 Seed

Extends `prisma/seed.ts` (idempotent, keyed by fixed UUIDs):
- On a seeded active SEV2 incident: two updates by its IC, 50 and 20 minutes before seed time.
- One seeded SEV1 incident declared 45 minutes before seed time with no update (shows the overdue highlight in demos and E2E).

### 4.7 Shared exports used by others

`StakeholderUpdateDto`, `StatusViewItem`, schemas, `STAKEHOLDER_UPDATE_TEMPLATES`, `templateForStatus`, `fillTemplate`, `UPDATE_OVERDUE_MINUTES`, `isUpdateOverdue`, `minutesSince`. Domain event type `StakeholderUpdateCreatedEvent` added to the shared event map (consumed by `realtime`).

## 5. Phase 2 — Frontend (`apps/web/src/features/communications/`)

### 5.1 Hooks

| Hook | Query key (contract C6) | Notes |
|------|-------------------------|-------|
| `useStakeholderUpdates(incidentId)` | `['incidents','detail',id,'stakeholder-updates']` | `useInfiniteQuery`, pageSize 20, "Load more" |
| `usePostStakeholderUpdate(incidentId)` | — | On success invalidate the key above and `['stakeholder-status']` |
| `useStatusView(section)` | `['stakeholder-status', section]` | `useInfiniteQuery`, pageSize 50 (P9) |
| `useNow(intervalMs = 60_000)` | — | Returns `Date`, ticks every interval; cleared on unmount (P5) |

### 5.2 Components

| Component | Behaviour |
|-----------|-----------|
| `FreshnessLabel({ lastUpdateAt, createdAt, severity, status })` | "Last update N minutes ago" / "No stakeholder update yet"; overdue badge "No update for N min" when `isUpdateOverdue(…, useNow())` (UC-6). Absolute local time in `title` (NFR-6) |
| `StakeholderUpdateItem` | Message as text with `white-space: pre-wrap` (never `dangerouslySetInnerHTML`), status + severity snapshot badges, author name, relative time |
| `StakeholderUpdatesPanel({ incidentId })` | Header with `FreshnessLabel` (latest = first item), list, "Load more", "Post update" button only when `viewer.role ∈ {COMMANDER, COMMS_LEAD}` and status ≠ `CLOSED` (P3) |
| `UpdateComposerDialog({ incident, initialTemplateKey? })` | Template picker, textarea with live counter `n / 2000` (counts after P6 normalization), React Hook Form + `postStakeholderUpdateSchema`. Picking a template when the box is not empty asks "Replace current text?" first (UC-7). Server errors `INCIDENT_CLOSED` / `FORBIDDEN` shown inline; dialog stays open |
| `StakeholderUpdatePromptProvider({ incidentId })` + `useStakeholderUpdatePrompt()` | `prompt(newStatus)`: if `newStatus === 'CLOSED'` do nothing; else open the composer pre-filled with `fillTemplate(templateForStatus(newStatus), incident with newStatus)`. Title "Post a stakeholder update?", buttons Post / Skip. Skip sends nothing (CO-R13). Reads the incident from the `['incidents','detail',id]` cache (P4) |
| `StatusViewPage` (`/status`) | Two sections, Active and Recently resolved, each a list of `StatusViewCard`; empty-state text per section. Read-only |
| `StatusViewCard` | Number, title, severity, status, services, latest message (clamped to 3 lines), `FreshnessLabel`, overdue highlight (border + badge); whole card links to `/incidents/:id` |

### 5.3 Wiring into other modules' web code

- Router: add `/status` under `RequireAuth → RequirePasswordChanged`.
- App shell nav: "Status" link for every logged-in user.
- Incident detail page (`features/incidents`): wrap content in `StakeholderUpdatePromptProvider`, render `StakeholderUpdatesPanel` in the slot reserved by incidents spec §8, and call `prompt(newStatus)` in the status-change mutation's `onSuccess` (not on error).

These are small edits to files owned by `incidents` and `auth`; they are listed as their own task (T-2.7) so the scope is visible.

## 6. Testing Approach

Detailed cases go in `testcases.md`.

| Level | What |
|-------|------|
| Unit | Shared schemas (boundaries 0/1/2000/2001 chars, CRLF), `isUpdateOverdue` (all branches, 30:00 boundary), `minutesSince`, `templateForStatus`, `fillTemplate`; domain mappers (no field leak) |
| Integration (Supertest + test DB) | Every UC-1 – UC-3 criterion, check order (C1), transaction rollback (no row, no timeline entry, no event), event emitted once after commit with no message text, DB `CHECK` constraints, `DISTINCT ON` latest query, deactivated author name |
| Frontend (RTL) | Panel button visibility by role/status, composer counter and validation, template replace confirm, prompt Post/Skip/CLOSED, `FreshnessLabel` with fake timers, status view sections and highlight, message rendered as text |
| End-to-end | IC posts update → appears on another user's status view; Responder sees no post button; seeded overdue SEV1 highlighted; status change → prompt → post |

## 7. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Raw SQL for latest update (P1) | Fast, one query | Raw SQL is not type-checked by Prisma; covered by integration tests and a typed row mapper |
| Row lock in `assertWritable` | Snapshot always matches committed incident (CO-R2) | Posting waits for a concurrent status change; milliseconds at this scale |
| Client-side overdue re-check (P5) | No polling traffic | Browser clock skew can shift "N minutes ago" by the skew; server value is refreshed on every fetch |
| Live updates depend on `realtime` (built later) | Module ships without sockets | Until `realtime` exists, other viewers see new updates only on refetch/navigation |
| Templates in code | Simple, no CRUD | Changing text needs a deploy (accepted in OQ-5) |

## 8. Spec Open Questions — Answers Applied

Product owner instruction (2026-12-03): use the proposed defaults.

| # | Answer |
|---|--------|
| OQ-1 | (a) Immutable; correct by posting a new update |
| OQ-2 | (a) Plain text, 1 – 2000 chars, line breaks kept |
| OQ-3 | (c) Active + "Recently resolved" (Resolved in last 24 h) |
| OQ-4 | (a) No summary/symptoms on the status view |
| OQ-5 | (a) Static templates in `packages/shared` |
| OQ-6 | (a) Clock from latest update or declare time; active statuses only; current severity |
| OQ-7 | (a) Posting allowed while Resolved, until Closed |

## 9. Changes Needed in Other Files (need sign-off)

1. **`modules/incidents/spec.md` §9.1 and `modules/incidents/plan.md` (`listForStatusView` row)**: add "`ACTIVE` is ordered by severity (`SEV1` first), then `createdAt` newest first." The incidents plan (draft) currently says `ACTIVE`: `createdAt desc` only, which conflicts with communications spec UC-3. Needed by P2. No other module affected.
2. **`REQUIREMENTS.md` §6.4 COM-3 and COM-5**: the wording updates in communications spec §11 items 1 and 2 now apply, because OQ-3 and OQ-6 kept their defaults.
3. **Prisma schema (code, not docs)**: back-relation fields on `Incident` and `User` (§4.1). No column or behaviour change.

## 10. Next Step

**Gate:** human approval of this `plan.md` and the §9 changes. Then `modules/communications/tasks.md`.
