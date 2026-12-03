# modules/communications/spec.md — Communicate Updates

Status: **APPROVED** (2026-12-03, product owner: approved at implementation kickoff)
Open Questions: OQ-1 – OQ-7 resolved with their proposed defaults (2026-12-03, product owner instruction "use the recommended answer"); see `plan.md` §8
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.4, §8, Q4 (approved), [`modules/auth/spec.md`](../auth/spec.md) (approved). Aligned with the cross-module contract (C1–C7: check order, terms, service names, timeline types, domain events, query keys)

---

## 1. Purpose

Lets the Incident Commander (IC) or Communications Lead post stakeholder updates on an incident, lists them on the incident page, and gives every logged-in user a read-only stakeholder status view of the incidents that matter right now. Updates are in-app only (Q4). Gives the other modules: the stakeholder updates panel for the incident page, the "post an update?" prompt after a status change, and the latest update per incident.

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| COM-1 | IC or Comms Lead posts a stakeholder update: message + status and severity snapshot | Must |
| COM-2 | Stakeholder updates listed newest-first on the incident page | Must |
| COM-3 | Stakeholder status view: read-only page for any logged-in user, active incidents with latest update, severity, status, affected services, no internal notes | Must |
| COM-4 | Status change prompts the IC to post an update (can skip) | Should |
| COM-5 | "Last update N minutes ago"; highlight SEV1/SEV2 incidents with no update in 30 minutes | Should |
| COM-6 | Stakeholder update templates | Should |
| TL-1 (part) | Stakeholder update is auto-recorded on the timeline | Must |
| RT-1 / RT-2 (part) | New updates appear live on the incident page and the status view | Must |
| NFR-1, NFR-2, NFR-6 | Server-side authorization, audit via timeline, UTC timestamps | — |

## 3. Clarification Log (module level)

The product owner was not available while drafting. These points follow directly from approved files. Points that need a product owner answer are in §14 (Open Questions); the spec assumes their proposed defaults.

| # | Question | Decision | Source |
|---|----------|----------|--------|
| C1 | Who may post? | Only the incident's `COMMANDER` or `COMMS_LEAD`. App role `ADMIN` gives no extra right here | REQUIREMENTS §8 rule 2, §4.1, contract C2 |
| C2 | Delivery channel? | In-app only: incident page and stakeholder status view. No email, Slack or other push | Q4, §9 |
| C3 | Who may read? | Any logged-in user, on the incident page and the status view. No public page. Every logged-in user can view every incident | COM-3, §9, contract C2 |
| C4 | Closed incidents? | No new updates. Existing updates stay readable | §8 rule 7 |
| C5 | Where do status and severity in the snapshot come from? | The server reads them from the incident at post time. The client never sends them | COM-1 |
| C6 | Audit? | Every update writes a timeline entry in the same transaction | TL-1, NFR-2, CONTEXT §3.2 |

## 4. Domain Model

### 4.1 `StakeholderUpdate`

| Field | Type | Rules |
|-------|------|-------|
| `id` | UUID | PK |
| `incidentId` | UUID | FK → `Incident`. Required |
| `message` | string | Required. Plain text, trimmed, 1–2000 chars. Line breaks kept (see OQ-2) |
| `statusSnapshot` | `IncidentStatus` | Incident status at post time (C5). Never `CLOSED` (CO-R3) |
| `severitySnapshot` | `Severity` | Incident severity at post time (C5) |
| `authorId` | UUID | FK → `User`. The poster. Kept if the user is later deactivated (AU-R16) |
| `createdAt` | timestamptz | UTC. Set by the server |

No `updatedAt`: records are immutable (CO-R4, see OQ-1). Table `stakeholder_updates`, index on `(incident_id, created_at DESC)`.

### 4.2 Public views

| View | Fields | Who sees it |
|------|--------|-------------|
| `StakeholderUpdateDto` | `id`, `incidentId`, `message`, `statusSnapshot`, `severitySnapshot`, `author: { id, name }`, `createdAt` | Any logged-in user |
| `StatusViewItem` | `incidentId`, `number` (`INC-0042`), `title`, `severity`, `status`, `services: [{ id, name }]`, `createdAt` (declare time), `resolvedAt?`, `latestUpdate: StakeholderUpdateDto \| null`, `lastUpdateAt: string \| null`, `updateOverdue: boolean` | Any logged-in user |

`StatusViewItem` holds only the fields above. It never holds the incident summary/symptoms, timeline entries, manual notes, participants or action items (COM-3, see OQ-4).

### 4.3 Templates (static)

A fixed list `STAKEHOLDER_UPDATE_TEMPLATES` in `packages/shared` (see OQ-5). Each template: `key`, `label`, `body`. Bodies may use placeholders `{number}`, `{title}`, `{services}`, `{severity}`, `{status}`; the web app fills them before the user edits. Templates are not stored with the update.

| `key` | `label` | Suggested for status |
|-------|---------|----------------------|
| `investigating` | Investigating | `INVESTIGATING` |
| `identified` | Cause identified | `IDENTIFIED` |
| `mitigated` | Mitigated | — |
| `monitoring` | Monitoring | `MONITORING` |
| `resolved` | Resolved | `RESOLVED` |

Exact body text is set in `plan.md`.

### 4.4 Shared constants and pure functions (`packages/shared`)

- `UPDATE_OVERDUE_MINUTES = 30`.
- `isUpdateOverdue({ severity, status, lastUpdateAt, createdAt, now })`: the CO-R11 rule. Used by the API and the web app, so both give the same answer.
- `STATUS_VIEW_RESOLVED_WINDOW_HOURS = 24` (see OQ-3).

## 5. Business Rules

| # | Rule | Source |
|---|------|--------|
| CO-R1 | Only a participant with incident role `COMMANDER` or `COMMS_LEAD` posts a stakeholder update. Checked in the service via `participantService.requireIncidentRole(incidentId, userId, [COMMANDER, COMMS_LEAD], { tx })`. App-role `ADMIN` does not pass this check | COM-1, §8 rule 2, CONTEXT §6.5, contract C2/C3 |
| CO-R2 | `statusSnapshot` and `severitySnapshot` come from the row returned by `incidentService.assertWritable(tx, incidentId)`, which locks the incident row (`SELECT … FOR UPDATE`) in the same transaction as the insert. A concurrent status or severity change is therefore serialized, and the snapshot matches the committed incident. Any status or severity in the request body is ignored (the Zod schema strips it) | COM-1, contract C3 |
| CO-R3 | Posting on a `CLOSED` incident is refused: `assertWritable` throws `409 INCIDENT_CLOSED`. Posting on `RESOLVED` is allowed (see OQ-7) | §8 rule 7, contract C3 |
| CO-R4 | Stakeholder updates are immutable. No edit, no delete. A correction is a new update (see OQ-1) | TL-3, §8 rule 6 |
| CO-R5 | `message` is plain text, 1–2000 chars after trimming. The web app renders it as text (no HTML, no Markdown), keeping line breaks (see OQ-2) | NFR-1 |
| CO-R6 | Each new update writes a timeline entry in the same transaction: `timelineService.record(tx, { incidentId, type: STAKEHOLDER_UPDATE_POSTED, actorId: authorId, details: { stakeholderUpdateId, message, status, severity }, occurredAt: createdAt })`. `record()` queues `timeline.entry-created` itself; this module does nothing extra for it | TL-1, NFR-2, contract C3/C4 |
| CO-R7 | After commit, the service emits domain event `stakeholder-update.created` once, with payload `{ incidentId, actorId, occurredAt, updateId, severity, status }`. The payload holds no message text. Socket mapping (event name, rooms) is defined in the `realtime` spec | RT-1, RT-2, CONTEXT §6.6, contract C5 |
| CO-R8 | Updates for one incident are listed newest-first by `createdAt` (ties broken by `id`) | COM-2 |
| CO-R9 | Status view sections (see OQ-3): **Active** = status `INVESTIGATING`, `IDENTIFIED` or `MONITORING` (contract C2 "active incident"). **Recently resolved** = status `RESOLVED` with `resolvedAt` within the last 24 h. `CLOSED` incidents never appear. An incident that regresses from `RESOLVED` to `MONITORING` moves back to Active | COM-3 |
| CO-R10 | An incident with no update yet shows `latestUpdate = null` and `lastUpdateAt = null`. The UI shows "No stakeholder update yet" | COM-3 |
| CO-R11 | `updateOverdue` is `true` only when: severity is `SEV1` or `SEV2`, **and** status is in the Active set, **and** `now − (lastUpdateAt ?? createdAt) > 30 min` (`createdAt` = declare time). Current severity counts, so raising an incident to SEV1 can flag it at once (see OQ-6) | COM-5 |
| CO-R12 | The API computes `updateOverdue` at read time. The web app re-checks it every 60 s with the same shared function, because no event fires when time passes | COM-5 |
| CO-R13 | The status-change prompt (COM-4) is UI-only. The server does not require an update after a status change and records nothing when the IC skips | COM-4 |
| CO-R14 | Templates are a static list in code. Choosing one only pre-fills the message box; the user may edit freely. The server does not check that a message matches a template | COM-6 |

## 6. Use Cases and Acceptance Criteria

Request checks run in this order (contract C1): `401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` (Zod) → `404 NOT_FOUND` (incident) → `403 FORBIDDEN` (role) → `409` (business rule).

### UC-1 Post a stakeholder update (COM-1)
- Service flow, in one transaction: `incidentService.getIncidentOrThrow(id, { tx })` (404) → `participantService.requireIncidentRole(id, userId, [COMMANDER, COMMS_LEAD], { tx })` (403) → `incidentService.assertWritable(tx, id)` (409, row lock, snapshot source) → insert → `timelineService.record(tx, …)`. Emit after commit.
- **Given** the caller is `COMMANDER` or `COMMS_LEAD` of incident X, and X is not `CLOSED`, **when** they post `{ message }`, **then** a `StakeholderUpdate` is created with the incident's current status and severity as snapshot, a `STAKEHOLDER_UPDATE_POSTED` timeline entry is written in the same transaction, and the response is `201 StakeholderUpdateDto`.
- After commit, `stakeholder-update.created` is emitted once (payload per CO-R7). If the transaction fails, nothing is saved and no event is emitted.
- Body fields other than `message` (e.g. `statusSnapshot`, `severity`) are ignored; the snapshot always matches the stored incident.
- Empty or whitespace-only message, or more than 2000 chars after trimming → `400 VALIDATION_ERROR`.
- Unknown incident ID → `404 NOT_FOUND`.
- Caller is `RESPONDER`, `OBSERVER`, not a participant, or an `ADMIN` without one of the two roles → `403 FORBIDDEN` with `details { requiredRoles, actualRole }`.
- Caller lacks the role **and** the incident is `CLOSED` → `403 FORBIDDEN` (role is checked before the business rule, C1).
- Incident is `CLOSED` → `409 INCIDENT_CLOSED`.
- Incident is `RESOLVED` → allowed; `statusSnapshot = RESOLVED` (see OQ-7).

### UC-2 List updates for an incident (COM-2)
- `GET /incidents/:id/stakeholder-updates` returns `{ items, total, page, pageSize }` of `StakeholderUpdateDto`, newest first (CO-R8). Default `pageSize` 20, max 100.
- Any logged-in user may read, whatever their incident role. Works on `CLOSED` incidents.
- Unknown incident → `404 NOT_FOUND`.
- An update by a since-deactivated user still shows that user's name.

### UC-3 Stakeholder status view (COM-3)
- `GET /stakeholder-status/incidents?section=ACTIVE` (default) returns Active incidents (CO-R9) as `StatusViewItem`, sorted by severity (`SEV1` first) then `createdAt` newest first.
- `?section=RECENTLY_RESOLVED` returns `RESOLVED` incidents resolved in the last 24 h, sorted by `resolvedAt` newest first.
- Data comes from `incidentService.listForStatusView({ section, resolvedSince: now − 24 h (RECENTLY_RESOLVED only), page, pageSize })`, joined with `stakeholderUpdateService.getLatestForIncidents(ids)`.
- Each item has the latest update or `null` (CO-R10), and `updateOverdue` (CO-R11).
- Items contain no summary, notes, timeline, participants or actions (§4.2).
- Any logged-in user may read. Invalid `section` → `400 VALIDATION_ERROR`.
- Paginated per CONTEXT §6.4.

### UC-4 Live updates (RT-1, RT-2)
- A new update appears in the incident page list and on the status view for all connected users within 1 s (NFR-3), without refresh.
- The status view also refreshes when an incident is declared or changes status or severity (events from `incidents`, see §9.2).
- Query keys (contract C6): incident list `['incidents','detail',id,'stakeholder-updates']`; status view `['stakeholder-status', section]`. `realtime` invalidates by these keys.
- On socket reconnect, the web app refetches both lists over REST (CONTEXT §3.2).

### UC-5 Prompt after status change (COM-4)
- **Given** the IC changes status on the incident page and the change succeeds, **when** the new status is not `CLOSED`, **then** a dialog asks "Post a stakeholder update?" with the message box pre-filled from the template suggested for the new status (§4.3).
- "Post" calls UC-1. "Skip" closes the dialog; nothing is sent to the server (CO-R13).
- The prompt shows only in the browser of the IC who made the change. Regressions (e.g. `MONITORING` → `IDENTIFIED`) also prompt, using that status's template.
- No prompt after a change to `CLOSED`, or after a failed status change.

### UC-6 Freshness and overdue highlight (COM-5)
- The incident page panel and each status view item show "Last update N minutes ago" (from `lastUpdateAt`, client-computed, refreshed every 60 s), or "No stakeholder update yet".
- Items with `updateOverdue = true` are highlighted and show "No update for N min" (N from `lastUpdateAt`, or the incident's `createdAt` if none).
- A SEV1 incident declared 31 min ago with no update → overdue. Same incident with an update 10 min ago → not overdue. A SEV3 incident with no update for 2 h → not overdue. A SEV1 incident in `RESOLVED` → not overdue.
- Posting an update clears the highlight live for all viewers (via UC-4).

### UC-7 Use a template (COM-6)
- The composer offers the templates in §4.3. Choosing one fills the message box with placeholders replaced (e.g. `{services}` → comma-separated service names). The user can edit before posting.
- Choosing a template replaces the current box content only after the user confirms, if the box is not empty.

## 7. API Contract

Base path `/api/v1`. Errors follow `CONTEXT.md` §6.4.

| Method | Path | Who | Body / query | Success |
|--------|------|-----|--------------|---------|
| POST | `/incidents/:id/stakeholder-updates` | `COMMANDER` or `COMMS_LEAD` of the incident | `{ message }` | `201 StakeholderUpdateDto` |
| GET | `/incidents/:id/stakeholder-updates` | Logged in | `?page=&pageSize=` | `200 { items, total, page, pageSize }` |
| GET | `/stakeholder-status/incidents` | Logged in | `?section=ACTIVE\|RECENTLY_RESOLVED&page=&pageSize=` | `200 { items: StatusViewItem[], total, page, pageSize }` |

No `PATCH` or `DELETE` routes exist for stakeholder updates (CO-R4). Templates need no endpoint; they ship in `packages/shared`.

### 7.1 Error codes added by this module

None. This module uses:

| HTTP | Code | When |
|------|------|------|
| 400 | `VALIDATION_ERROR` | Bad message, bad `section`, bad paging |
| 403 | `FORBIDDEN` | CO-R1 |
| 404 | `NOT_FOUND` | Unknown incident |
| 409 | `INCIDENT_CLOSED` | CO-R3. Code owned by the `incidents` module (contract C3), thrown by `incidentService.assertWritable` |

`401 UNAUTHENTICATED` and `403 PASSWORD_CHANGE_REQUIRED` come from `requireAuth` (auth spec).

## 8. UI

| Page / part | Route | Who | Content |
|-------------|-------|-----|---------|
| Stakeholder updates panel | Section of incident detail page `/incidents/:id` (INC-8) | Logged in | Header: "Last update N minutes ago" + overdue badge (COM-5). List newest-first: message (plain text, line breaks kept), status and severity snapshot badges, author name, relative time with absolute local time on hover (NFR-6). "Load more" for paging. "Post update" button only for IC / Comms Lead (from the current user's role, `participantService.getRole`) and only when not `CLOSED`. Query key `['incidents','detail',id,'stakeholder-updates']` |
| Update composer | Dialog from the panel | IC, Comms Lead | Template picker (COM-6), message box with 2000-char counter, Post / Cancel. Shows server errors (`INCIDENT_CLOSED`, `FORBIDDEN`) inline |
| Post-update prompt | Dialog after status change | IC who changed status | UC-5. Composer pre-filled from the new status's template. Post / Skip |
| Stakeholder status view | `/status` | Logged in | Two sections: Active and Recently resolved (OQ-3). Each card: number, title, severity, status, affected services, latest update message and "N minutes ago" or "No stakeholder update yet", overdue highlight. Card links to the incident page. Read-only; no post button. Live updates. Query key `['stakeholder-status', section]`. Works at laptop and tablet widths (NFR-4) |
| App shell | — | Logged in | "Status" nav link for all users |

The UI hides the post button for others, but the server is the authority (CONTEXT §6.5).

## 9. Interfaces

### 9.1 Provided to other modules

| Interface | Purpose |
|-----------|---------|
| `stakeholderUpdateService.post(incidentId, actor, { message })` | UC-1. Used by the controller |
| `stakeholderUpdateService.listForIncident(incidentId, paging)` | UC-2 |
| `stakeholderUpdateService.getLatestForIncidents(incidentIds)` | Map of incident ID → latest `StakeholderUpdateDto` or none. Used by the status view; available to `incidents` for list/detail header if needed |
| `statusViewService.list(section, paging, now)` | UC-3 |
| Domain event `stakeholder-update.created` (payload `{ incidentId, actorId, occurredAt, updateId, severity, status }`, no message text) | Emitted after commit (CO-R7, contract C5). `realtime` owns the socket mapping |
| Shared: `StakeholderUpdateDto`, `StatusViewItem`, `postStakeholderUpdateSchema`, `statusViewQuerySchema`, `STAKEHOLDER_UPDATE_TEMPLATES`, `UPDATE_OVERDUE_MINUTES`, `isUpdateOverdue()` | Used by API and web |
| Web: `<StakeholderUpdatesPanel incidentId>` | Placed on the incident detail page by `incidents` (INC-8) |
| Web: `useStakeholderUpdatePrompt()` | The `incidents` status-change control calls `prompt(newStatus)` after a successful change (UC-5) |

### 9.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `requireAuth` middleware, `req.user` | `auth` | Every endpoint |
| `participantService.requireIncidentRole(incidentId, userId, roles[], { tx? })` | `people` (early read part, built during `incidents`) | CO-R1. Throws `403 FORBIDDEN` with `details { requiredRoles, actualRole }`. No status check, no Admin bypass |
| `participantService.getRole(incidentId, userId, { tx? })` → `IncidentRole \| null` | `people` | So the panel knows whether to show "Post update" |
| `incidentService.getIncidentOrThrow(incidentId, { tx? })` → `{ id, number, title, severity, status, createdAt, resolvedAt, closedAt }` | `incidents` | UC-1, UC-2. Throws `404 NOT_FOUND` |
| `incidentService.assertWritable(tx, incidentId)` → same shape | `incidents` | CO-R2, CO-R3. Row lock + `409 INCIDENT_CLOSED` if `CLOSED`; snapshot source |
| `incidentService.listForStatusView({ section: 'ACTIVE' \| 'RECENTLY_RESOLVED', resolvedSince?, page, pageSize })` → incidents with `services: [{ id, name }]` | `incidents` | UC-3. Communications does not query `Incident` tables directly (CONTEXT §5) |
| `timelineService.record(tx, { incidentId, type: STAKEHOLDER_UPDATE_POSTED, actorId, details, occurredAt? })` | `timeline-postmortem` (early part, built during `incidents`) | CO-R6. `STAKEHOLDER_UPDATE_POSTED` is in `TimelineEntryType` (contract C4). `record()` queues `timeline.entry-created` itself |
| Event bus after-commit queue | `common` (auth Phase 0) | CO-R7 |
| Live refresh of the status view on `incident.declared`, `incident.status-changed`, `incident.severity-changed`, `incident.details-updated` | `incidents` (events) + `realtime` (socket mapping, invalidates `['stakeholder-status', section]`) | UC-4, RT-2 |
| Status-change control on the incident page calls `useStakeholderUpdatePrompt()` | `incidents` (web) | UC-5 |
| Author name | `auth` (`User`) | Read through the Prisma relation `StakeholderUpdate.author` (read-only `{ id, name }`), like timeline authors |

## 10. Security Notes

- Authorization runs in the service, not only in the UI (NFR-1).
- Messages are rendered as text only, never as HTML, to block stored XSS.
- Do not log message bodies at info level; log `stakeholderUpdateId`, `incidentId`, `authorId` (CONTEXT §6.7).
- The status view is behind login. No public, unauthenticated version (§9).

## 11. Changes Needed in Approved Files (need sign-off)

No change is required for this spec to work. After the Open Questions are answered, these wording updates would keep `REQUIREMENTS.md` in line with the decisions:

1. **`REQUIREMENTS.md` §6.4 COM-3**: define "active incidents" as status Investigating, Identified or Monitoring, plus a separate "Recently resolved" list (Resolved within the last 24 h). Only if OQ-3 keeps the default.
2. **`REQUIREMENTS.md` §6.4 COM-5**: add "If an incident has no update, the 30 minutes count from declare time. Only incidents in Investigating, Identified or Monitoring are highlighted." Only if OQ-6 keeps the default.

3. Check order, the "active incident" term, service names (`incidentService`, `participantService`, `timelineService`), `STAKEHOLDER_UPDATE_POSTED`, the `stakeholder-update.created` event and its payload, and the query keys: Covered by the central CONTEXT.md update (contract C1–C6).

## 12. Out of Scope (this module)

- Email, SMS, Slack, Teams or any external notification of updates (Q4, §9).
- Public, unauthenticated status page (§9).
- Editing or deleting updates (CO-R4, see OQ-1).
- Admin-managed templates (see OQ-5).
- Markdown, rich text, attachments in updates (see OQ-2, §9).
- Subscriptions or per-user notification settings.
- Prompting for an update after a severity change (not in COM-4).

## 13. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| COM-1 | CO-R1, CO-R2, CO-R3, CO-R4, CO-R5 | UC-1 |
| COM-2 | CO-R8 | UC-2 |
| COM-3 | CO-R9, CO-R10 | UC-3 |
| COM-4 | CO-R13 | UC-5 |
| COM-5 | CO-R11, CO-R12 | UC-6 |
| COM-6 | CO-R14 | UC-7 |
| TL-1 (stakeholder update) / NFR-2 | CO-R6 | UC-1 |
| RT-1 / RT-2 (stakeholder parts) | CO-R7 | UC-4 |
| NFR-1 | CO-R1, CO-R5 | UC-1 – UC-3 |

## 14. Open Questions (need product owner answer)

| # | Question | Options | Proposed default |
|---|----------|---------|------------------|
| OQ-1 | Can a stakeholder update be edited or deleted after posting? | (a) Immutable; correct by posting a new update. (b) Author may edit within 10 min, marked "edited", old text kept in timeline. (c) IC may delete | (a) Immutable. Matches the append-only timeline (TL-3, §8 rule 6) and keeps what stakeholders saw auditable |
| OQ-2 | Message format and length? | (a) Plain text, 1–2000 chars, line breaks kept. (b) Markdown, up to 5000 chars | (a) Plain text, 1–2000 chars. Simple, safe to render, enough for a status note |
| OQ-3 | Which incidents appear on the status view? | (a) All non-Closed (including Resolved, however old). (b) Only Investigating / Identified / Monitoring. (c) (b) plus a separate "Recently resolved" section for incidents Resolved in the last 24 h | (c). Stakeholders see that an incident ended, but Resolved incidents waiting days for a postmortem don't clutter the view |
| OQ-4 | Should the status view show the incident summary/symptoms? | (a) No: title, severity, status, services and latest update only. (b) Yes | (a) No. The summary is the responders' working text and may hold internal detail; COM-3 lists only the fields in (a) |
| OQ-5 | Templates: where do they live? | (a) Static list in `packages/shared`. (b) Admin-managed in the database with a CRUD page | (a) Static list. COM-6 is a Should; keeps v1 small. Can move to (b) later without changing stored updates |
| OQ-6 | When does the 30-minute overdue clock run? | (a) From the latest update, or from declare time if none; only while Investigating / Identified / Monitoring; uses current severity. (b) Only flag incidents that already had at least one update. (c) Also flag Resolved incidents | (a). A SEV1 with no update at all is the case that most needs a flag |
| OQ-7 | Can updates be posted while the incident is Resolved? | (a) Yes, until Closed. (b) No, only before Resolved | (a) Yes. Only Closed is read-only (§8 rule 7), and a "fully resolved, root cause found" note after Resolve is common |

## 15. Next Step

**Gate:** human approval of this `spec.md`, answers to §14 (or acceptance of the defaults), and sign-off on §11. Then `modules/communications/plan.md`.
