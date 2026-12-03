# modules/people/spec.md — Coordinate People

Status: **APPROVED** (2026-12-03, product owner: every Open Question answered with its proposed default; §12 changes applied)
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §4.2, §6.3, §8 (approved), [`modules/auth/spec.md`](../auth/spec.md) (approved), cross-module contract C1–C7 (names, signatures, events)

---

## 1. Purpose

Tracks who works on each incident and in which incident role. Members join and leave. The Incident Commander (IC) adds people, assigns roles and hands off command. Every change goes to the timeline. Gives the other modules: the incident-role check (`requireIncidentRole`), the current IC of an incident, and the real `CommanderCheck` that `auth` needs.

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| PPL-1 | Any Member joins an open incident as Responder or Observer | Must |
| PPL-2 | IC adds users to the incident and assigns or changes their incident role | Must |
| PPL-3 | IC hands off the IC role to another participant; exactly one IC at all times | Must |
| PPL-4 | Participants leave the incident (IC must hand off first) | Must |
| PPL-5 | Every role change, join and leave is recorded on the timeline | Must |
| PPL-6 | Incident page lists participants grouped by role | Must |
| PPL-7 | Admin reassigns the IC of any non-Closed incident (added to `REQUIREMENTS.md` 2026-12-03, OQ-3) | Must |
| INC-2 (part) | Declarer becomes IC | Must (declare flow owned by `incidents`, see OQ-1) |
| INC-8 (part) | Detail page header shows IC; page shows people | Must |
| RT-1 (part) | Participant changes reach viewers live | Must (push owned by `realtime`) |
| §8 rule 1 | Exactly one IC per incident at all times | — |
| §8 rule 7 | Closed incidents are read-only | — |
| NFR-1, NFR-2, NFR-5 | Server-side incident-role checks; every change audited on the timeline; role rules unit-tested | — |

## 3. Clarification Log (module level)

Rows marked *proposed* followed an Open Question default (§11). The product owner accepted every default on 2026-12-03, so they now hold.

| # | Question | Decision | Source |
|---|----------|----------|--------|
| P1 | Which statuses allow people changes? | Every **open** incident (any status except `CLOSED`, contract C2), `RESOLVED` included | *proposed*, OQ-4 |
| P2 | How does the declarer become IC? | `incidents` calls `participantService.addInitialCommander(tx, incidentId, userId)` inside the declare transaction. That part of `people` is built early, during the `incidents` build | *proposed*, OQ-1 |
| P3 | Old IC's role after handoff? | `RESPONDER` by default. The request may pick `OBSERVER` or `COMMS_LEAD` instead | *proposed*, OQ-2 |
| P4 | Admin powers on incidents they are not IC of? | Admin may reassign the IC of any open incident. Nothing else beyond a Member. App role `ADMIN` never grants incident roles implicitly (C2) | *proposed*, OQ-3 |
| P5 | Assign Comms Lead when one exists? | Refused. IC changes the current Comms Lead first | *proposed*, OQ-5 |
| P6 | Can IC remove a participant? | Yes, any participant except themself | *proposed*, OQ-6 |
| P7 | Can a participant change their own role? | Only between `RESPONDER` and `OBSERVER`, and a Comms Lead may step down to either | *proposed*, OQ-7 |
| P8 | Handoff target? | Must already be a participant (PPL-3). Admin reassign may pick any active user and adds them | PPL-3, OQ-3 |
| P9 | What happens to a participant whose account is deactivated? | Their row stays and is shown as deactivated (AU-R16 keeps history). IC can remove them. They cannot be given a new role or made IC | AU-R16 |
| P10 | Who can see participants? | Every logged-in user, on every incident, Closed included. Observers exist to follow, not for access | C2 |
| P11 | Does leaving affect owned action items? | No. Action owners can be any user (ACT-1) | ACT-1 |
| P12 | Is a former participant kept as a row? | No. Leave and remove delete the row. The timeline is the history (NFR-2). Re-joining creates a new row | Spec author |

## 4. Domain Model

### 4.1 `Participant`

One row per current member of an incident. Built in two steps (C3, see §9.3).

| Field | Type | Rules | Built in |
|-------|------|-------|----------|
| `id` | UUID | PK | Early |
| `incidentId` | UUID | FK → `Incident`. Required | Early |
| `userId` | UUID | FK → `User`. Required | Early |
| `role` | `IncidentRole` | `COMMANDER`, `COMMS_LEAD`, `RESPONDER` or `OBSERVER` | Early |
| `createdAt` | timestamptz | When the user joined (shown as `joinedAt`) | Early |
| `addedById` | UUID | FK → `User`. Who created the row. Equals `userId` for self-join and for the declarer. The migration backfills existing rows with `userId` | People build |
| `roleSince` | timestamptz | When `role` was last set. Backfilled with `createdAt` | People build |
| `updatedAt` | timestamptz | UTC | People build |

Database constraints (safety net under PE-R14):

| Constraint | Enforces | Built in |
|------------|----------|----------|
| Unique (`incidentId`, `userId`) | PE-R3 one role per user per incident | Early |
| Unique (`incidentId`) where `role = COMMANDER` | PE-R1 never two ICs | Early |
| Unique (`incidentId`) where `role = COMMS_LEAD` | PE-R2 never two Comms Leads | People build |

"At least one IC" cannot be a DB constraint. PE-R1, PE-R8 and PE-R9 enforce it in the service.

### 4.2 Role order

Used for grouping and sorting (PPL-6): `COMMANDER`, `COMMS_LEAD`, `RESPONDER`, `OBSERVER`. Within a role, oldest `roleSince` first.

### 4.3 Public view

| View | Fields | Who sees it |
|------|--------|-------------|
| `ParticipantView` | `userId`, `name`, `email`, `isActive`, `role`, `joinedAt` (= `createdAt`), `roleSince`, `addedBy` (`{ id, name }`) | Every logged-in user |

`isActive` comes from `User`. It lets the UI mark deactivated participants (P9).

### 4.4 Timeline entry types written by this module

Written only through `timelineService.record(tx, { incidentId, type, actorId, details })` (`CONTEXT.md` §5, contract C3). `actorId` is the user who made the request. `record()` itself queues `timeline.entry-created`; people does nothing extra for it. Users in `details` are `{ id, name }` snapshots taken at event time (C4).

| Type | When | `details` |
|------|------|-----------|
| `PARTICIPANT_JOINED` | Self-join (UC-1) | `{ user, role }` |
| `PARTICIPANT_ADDED` | IC adds a user (UC-2), or Admin reassign adds a non-participant (UC-7) | `{ user, role }` |
| `PARTICIPANT_ROLE_CHANGED` | Role changed by IC or self (UC-3, UC-4) | `{ user, from, to }` |
| `PARTICIPANT_LEFT` | Self-leave (UC-5) | `{ user, role }` |
| `PARTICIPANT_REMOVED` | IC removes a user (UC-6) | `{ user, role }` |
| `COMMANDER_CHANGED` | Handoff or Admin reassign (UC-7) | `{ from, to, formerCommanderRole }` (schema owned by timeline-postmortem spec §4.1). An Admin reassign shows as `actorId ≠ from.id` (changed 2026-12-03, plan P2) |

The declarer's IC row writes no people entry. The `incidents` `INCIDENT_DECLARED` entry names the IC (C3, OQ-1).

### 4.5 Pure domain functions

All rule checks live in `people.domain.ts` as pure functions over the current participant list, the incident status and the actor (`CONTEXT.md` §3.1, NFR-5). Names are fixed in `plan.md`.

## 5. Business Rules

| # | Rule | Source |
|---|------|--------|
| PE-R1 | Every incident has exactly one `COMMANDER` from the moment it is declared, in every status, Closed included | PPL-3, §8 rule 1 |
| PE-R2 | An incident has at most one `COMMS_LEAD` | §4.2 |
| PE-R3 | A user holds at most one role per incident (one `Participant` row) | §4.2 |
| PE-R4 | The declarer becomes `COMMANDER` in the same transaction that creates the incident, through `addInitialCommander` (see OQ-1) | INC-2 |
| PE-R5 | No people change on a `CLOSED` incident: join, add, role change, leave, remove and handoff all return `409 INCIDENT_CLOSED` (via `incidentService.assertWritable`). Every open status, `RESOLVED` included, allows all of them (see OQ-4) | §8 rule 7 |
| PE-R6 | Any logged-in user who is not yet a participant may join as `RESPONDER` or `OBSERVER` | PPL-1 |
| PE-R7 | Only the IC adds users, changes other participants' roles and removes participants (see OQ-6). Admins get no extra rights here except PE-R10 | PPL-2, C2 |
| PE-R8 | `COMMANDER` is never set through join, add or role change. It moves only by handoff (PE-R9) or Admin reassign (PE-R10). The IC cannot leave, be removed or have their role changed through those endpoints: `409 COMMANDER_MUST_HAND_OFF` | PPL-3, PPL-4 |
| PE-R9 | Handoff: the IC names another current participant. In one transaction the target becomes `COMMANDER` and the old IC gets `formerCommanderRole` (default `RESPONDER`; `OBSERVER` or `COMMS_LEAD` allowed). `COMMS_LEAD` is allowed only if the slot is free after the target leaves it (see OQ-2) | PPL-3 |
| PE-R10 | An Admin may reassign the IC of any open incident, even if not a participant. The target may be any active user. A non-participant target is added in the same transaction. The old IC gets `formerCommanderRole` as in PE-R9 (see OQ-3) | OQ-3 |
| PE-R11 | Only active users can be added, given a new role or made IC. Unknown user → `404 NOT_FOUND`. Inactive user → `409 USER_INACTIVE` (uses `userService.getActiveUserOrThrow`) | AU-R16 |
| PE-R12 | A participant other than the IC may change their own role between `RESPONDER` and `OBSERVER`. A Comms Lead may step down to `RESPONDER` or `OBSERVER`. Nobody can promote themself to `COMMS_LEAD` (see OQ-7) | OQ-7 |
| PE-R13 | Every successful join, add, role change, leave, remove and handoff writes its timeline entry (§4.4) in the **same DB transaction** as the change. After commit, the service emits exactly one people domain event per change (§9.1). A handoff emits only `participant.commander-changed` | PPL-5, NFR-2, `CONTEXT.md` §3.2, C5 |
| PE-R14 | People changes on one incident are serialized by the incident row lock (`incidentService.lockForUpdate`). Each request is checked against the latest committed state. No mix of concurrent requests can leave 0 or 2 ICs, or 2 Comms Leads. If a DB constraint (§4.1) still fires, the request fails with `409 CONCURRENT_UPDATE` and changes nothing | §8 rule 1, C3 |
| PE-R15 | Setting a participant's role to the role they already hold is a no-op: `200` with the current view, no timeline entry, no event | — |
| PE-R16 | Participants are visible to every logged-in user (P10). Writes need the role named in each use case | NFR-1, C2 |
| PE-R17 | `requireIncidentRole` throws only `403 FORBIDDEN`. It does not check that the incident exists or its status, and does not let app-role Admin through. Callers load the incident first (`404`) and check `INCIDENT_CLOSED` themselves, per the check order below | `CONTEXT.md` §6.5, C3 |
| PE-R18 | A handoff to a user and a concurrent deactivation of that user must not end with a deactivated IC. Deactivation refuses while the user is IC of an open incident (AU-R15). Handoff and reassign refuse inactive targets (PE-R11). `plan.md` makes both checks race-safe (see §12 item 4) | AU-R15, AU-R16 |

**Check order** for every write endpoint (contract C1): `401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` → `404` (incident via `lockForUpdate`, then target user or participant) → `403 FORBIDDEN` (role) → `409` (first `INCIDENT_CLOSED` via `assertWritable`, then the other rules). `assertWritable` runs after the role check, in the same transaction; the incident row is already locked.

## 6. Use Cases and Acceptance Criteria

All paths are under `/api/v1/incidents/:incidentId/...`. "Caller" is `req.user`. Every write follows the check order in §5.

### UC-1 Join an incident (PPL-1, PPL-5)
- **Given** an open incident and a caller who is not a participant, **when** they join with `role` `RESPONDER` or `OBSERVER`, **then** a Participant row is created (`addedById` = caller), a `PARTICIPANT_JOINED` entry is written, `participant.joined` is emitted, and the response is `201 ParticipantView`.
- `role` is `COMMANDER`, `COMMS_LEAD` or missing → `400 VALIDATION_ERROR`.
- Unknown incident → `404 NOT_FOUND`.
- Incident is Closed → `409 INCIDENT_CLOSED`.
- Caller is already a participant (any role) → `409 ALREADY_PARTICIPANT`.

### UC-2 IC adds a user (PPL-2, PPL-5)
- **Given** the caller is IC of an open incident, **when** they add an active user who is not a participant with `role` `COMMS_LEAD`, `RESPONDER` or `OBSERVER`, **then** the row is created (`addedById` = caller), `PARTICIPANT_ADDED` is written, `participant.added` is emitted, and the response is `201 ParticipantView`.
- `role` is `COMMANDER` → `400 VALIDATION_ERROR` (use UC-7).
- Unknown user → `404 NOT_FOUND`.
- Caller is not IC (Admins included, see OQ-3) → `403 FORBIDDEN`.
- Incident Closed → `409 INCIDENT_CLOSED`.
- Inactive user → `409 USER_INACTIVE`.
- User already a participant → `409 ALREADY_PARTICIPANT` (use UC-3 to change role).
- `role` is `COMMS_LEAD` and a Comms Lead exists → `409 COMMS_LEAD_TAKEN` (see OQ-5).

### UC-3 IC changes a participant's role (PPL-2, PPL-5)
- **Given** the caller is IC and the target is a participant other than the IC, **when** the IC sets `role` to `COMMS_LEAD`, `RESPONDER` or `OBSERVER`, **then** `role` and `roleSince` update, `PARTICIPANT_ROLE_CHANGED` is written, `participant.role-changed` is emitted, and the response is `200 ParticipantView`.
- Same role as now → `200`, no entry, no event (PE-R15).
- `role` is `COMMANDER` → `400 VALIDATION_ERROR` (use UC-7).
- Target not a participant → `404 PARTICIPANT_NOT_FOUND`.
- Caller not IC (and not the target, see UC-4) → `403 FORBIDDEN`.
- Target is the IC (the caller themself) → `409 COMMANDER_MUST_HAND_OFF`.
- Target is deactivated → `409 USER_INACTIVE`.
- `COMMS_LEAD` taken by someone else → `409 COMMS_LEAD_TAKEN`.

### UC-4 Participant changes own role (PPL-2, see OQ-7)
- **Given** a non-IC participant, **when** they change their own role to `RESPONDER` or `OBSERVER`, **then** it behaves like UC-3 (`200`, entry, `participant.role-changed`). A Comms Lead stepping down is the same case.
- Asking for `COMMANDER` → `400 VALIDATION_ERROR`.
- Caller is not a participant → `404 PARTICIPANT_NOT_FOUND`.
- Asking for `COMMS_LEAD` → `403 FORBIDDEN`.
- Caller is the IC → `409 COMMANDER_MUST_HAND_OFF`.

### UC-5 Leave an incident (PPL-4, PPL-5)
- **Given** a non-IC participant of an open incident, **when** they leave, **then** their row is deleted, `PARTICIPANT_LEFT` is written with the role they held, `participant.left` is emitted, and the response is `204`.
- Caller is not a participant → `404 PARTICIPANT_NOT_FOUND`.
- Incident Closed → `409 INCIDENT_CLOSED`.
- Caller is IC → `409 COMMANDER_MUST_HAND_OFF`.

### UC-6 IC removes a participant (see OQ-6)
- **Given** the caller is IC, **when** they remove another participant (active or deactivated), **then** the row is deleted, `PARTICIPANT_REMOVED` is written, `participant.removed` is emitted, and the response is `204`.
- Target not a participant → `404 PARTICIPANT_NOT_FOUND`.
- Caller not IC → `403 FORBIDDEN`.
- Incident Closed → `409 INCIDENT_CLOSED`.
- Target is the IC → `409 COMMANDER_MUST_HAND_OFF`.

### UC-7 Hand off IC (PPL-3, PPL-5) and Admin reassign (see OQ-2, OQ-3)
- **Given** the caller is IC, **when** they hand off to another current participant (`userId`), **then** in one transaction the target's role becomes `COMMANDER`, the old IC's role becomes `formerCommanderRole` (default `RESPONDER`), both `roleSince` update, `COMMANDER_CHANGED` is written, `participant.commander-changed` is emitted (and no other people event), and the response is `200 { commander: ParticipantView, formerCommander: ParticipantView }`.
- **Given** the caller is an Admin and **not** the IC, **when** they reassign to any active user, **then** the same happens, with the Admin as `actorId`. If the target is not a participant, they are added in the same transaction and a `PARTICIPANT_ADDED` entry (`role: COMMANDER`) is written before `COMMANDER_CHANGED`. Still only `participant.commander-changed` is emitted.
- An Admin who is the IC follows the IC path.
- If the target was the Comms Lead, the Comms Lead slot becomes free, so `formerCommanderRole: COMMS_LEAD` is allowed. If another user holds `COMMS_LEAD`, that value → `409 COMMS_LEAD_TAKEN`.
- `formerCommanderRole` is `COMMANDER` → `400 VALIDATION_ERROR`.
- Unknown target user → `404 NOT_FOUND`. IC path, target not a participant → `404 PARTICIPANT_NOT_FOUND`.
- Caller is neither IC nor Admin → `403 FORBIDDEN`.
- Incident Closed → `409 INCIDENT_CLOSED`.
- Inactive target → `409 USER_INACTIVE`.
- Target is already IC → `409 ALREADY_COMMANDER`.
- Two handoffs at the same time from the same IC: the first wins; the second is re-checked after it and fails with `403 FORBIDDEN` because the caller is no longer IC. An IC handoff and an Admin reassign at the same time both succeed in commit order; the incident ends with exactly one IC and two `COMMANDER_CHANGED` entries (PE-R14).

### UC-8 List participants (PPL-6)
- `GET .../participants` returns `ParticipantView` items sorted by role order then `roleSince` (§4.2). Paginated per `CONTEXT.md` §6.4. The web app asks for `pageSize=100`.
- Works for every logged-in user and every status, Closed included.
- Unknown incident → `404 NOT_FOUND`.
- The web app finds the caller's own role in this list (matched to `['auth','me']`). There is no separate "my role" endpoint.

### UC-9 Incident-role check for other modules (`CONTEXT.md` §6.5, C3)
- `requireIncidentRole(incidentId, userId, [RESPONDER, COMMANDER], { tx })` returns the role when the user holds one of the listed roles.
- Not a participant, or role not listed → throws `403 FORBIDDEN` with `details: { requiredRoles, actualRole }` (`actualRole` may be `null`).
- It does not check that the incident exists or its status. Callers load the incident first (`incidentService.getIncidentOrThrow` or `lockForUpdate`) so `404` comes before `403` (C1).
- It does not look at app role. An Admin with no matching incident role gets `403`.
- `getRole(incidentId, userId, { tx })` returns `IncidentRole | null`, works for Closed incidents, and never throws for "not a participant".

### UC-10 Open incidents commanded by a user (for `auth`, AU-R15)
- `listOpenIncidentsCommandedBy(userId)` returns `[{ id, number }]` (`number` is the string `INC-0042`) for every open incident where the user is `COMMANDER`. Empty list if none.
- Plugged into `auth`'s `createApp` in place of `noIncidentsCommanderCheck` during the early build (§9.3). From then on, `auth` UC-8 returns `409 USER_IS_COMMANDER` for real.

### UC-11 Initial commander at declare (INC-2, see OQ-1)
- `addInitialCommander(tx, incidentId, userId)` inserts a `COMMANDER` row (`addedById` = `userId` once that column exists) inside the caller's declare transaction. It writes no timeline entry and emits no event; `incidents` records `INCIDENT_DECLARED` and emits `incident.declared`.
- Called once per incident. A second call for the same incident fails on the one-COMMANDER index; it is a programming error (`500`), not a user-facing case.

## 7. API Contract

Base path `/api/v1`. Errors follow `CONTEXT.md` §6.4. All endpoints require a session (`requireAuth`). Check order per §5 (C1).

| Method | Path | Who | Body / query | Success |
|--------|------|-----|--------------|---------|
| GET | `/incidents/:incidentId/participants` | Logged in | `?page=&pageSize=` | `200 { items: ParticipantView[], total, page, pageSize }` |
| POST | `/incidents/:incidentId/participants/me` | Logged in, not a participant | `{ role: RESPONDER \| OBSERVER }` | `201 ParticipantView` |
| DELETE | `/incidents/:incidentId/participants/me` | Participant, not IC | — | `204` |
| POST | `/incidents/:incidentId/participants` | IC | `{ userId, role: COMMS_LEAD \| RESPONDER \| OBSERVER }` | `201 ParticipantView` |
| PATCH | `/incidents/:incidentId/participants/:userId` | IC (others), or self (PE-R12) | `{ role: COMMS_LEAD \| RESPONDER \| OBSERVER }` | `200 ParticipantView` |
| DELETE | `/incidents/:incidentId/participants/:userId` | IC | — | `204` |
| POST | `/incidents/:incidentId/commander` | IC, or Admin (OQ-3) | `{ userId, formerCommanderRole?: RESPONDER \| OBSERVER \| COMMS_LEAD }` | `200 { commander, formerCommander }` |

`:incidentId` and `:userId` must be UUIDs, else `400 VALIDATION_ERROR`. `PATCH` and `DELETE` on `:userId` equal to the caller's ID follow the self rules (UC-4, UC-5).

### 7.1 Permission summary

| Action | Non-participant | Observer / Responder / Comms Lead (self) | IC | Admin, not IC |
|--------|-----------------|------------------------------------------|----|---------------|
| View participants | Yes | Yes | Yes | Yes |
| Join | Yes (Responder/Observer) | — (already in) | — | Yes, like any Member |
| Change own role | — | Responder ↔ Observer; Comms Lead steps down | No (hand off) | — |
| Leave | — | Yes | No (hand off) | — |
| Add user / change others' role / remove | No | No | Yes | No |
| Hand off / reassign IC | No | No | Yes (to a participant) | Yes (to any active user) |

All writes are blocked on Closed incidents (PE-R5).

### 7.2 Error codes added by this module

| HTTP | Code | When |
|------|------|------|
| 404 | `PARTICIPANT_NOT_FOUND` | Target or caller is not a participant (UC-3 – UC-7) |
| 409 | `ALREADY_PARTICIPANT` | UC-1, UC-2 |
| 409 | `COMMS_LEAD_TAKEN` | PE-R2 |
| 409 | `COMMANDER_MUST_HAND_OFF` | PE-R8 |
| 409 | `ALREADY_COMMANDER` | UC-7 target is already IC |
| 409 | `USER_INACTIVE` | PE-R11 |
| 409 | `CONCURRENT_UPDATE` | PE-R14 safety net. Safe to retry |

Used but owned elsewhere: `409 INCIDENT_CLOSED` (`incidents`, C3). `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `400 VALIDATION_ERROR` as in `CONTEXT.md`.

## 8. UI

| Element | Where | Who | Content |
|---------|-------|-----|---------|
| People panel | Incident detail page (INC-8) | Logged in | Groups in role order: Commander, Comms Lead, Responders (count), Observers (count). Each row: name, "deactivated" badge if `isActive` is false, "since" time in local timezone. Empty groups show "None" |
| Join button | People panel | Non-participant, open incident | Choice of Responder or Observer |
| My role controls | People panel | Participant, open incident | Switch Responder ↔ Observer, Comms Lead "step down", Leave. For the IC, Leave is disabled with the hint "Hand off command first" |
| Add person dialog | People panel | IC, open incident | User picker (`GET /users?q=`), role select without Commander. Comms Lead option disabled when taken |
| Row menu | Each participant row | IC, open incident | Change role, Remove, Make Commander |
| Hand off dialog | Row menu / panel | IC | Pick target participant, pick own role afterwards (Responder default, Observer, Comms Lead) |
| Reassign Commander dialog | People panel | Admin who is not IC, open incident | User picker (any active user), former IC role select |
| Header IC | Incident header | Logged in | Current IC name, from the incident detail's `commander` field (served by `incidents` via `getCommander`) |

- Closed incidents show the panel read-only, with no buttons.
- Error codes from §7.2 become plain messages, e.g. `COMMS_LEAD_TAKEN` → "This incident already has a Comms Lead. Change their role first."
- TanStack Query keys (C6): participants `['incidents','detail',id,'participants']`; user picker `['users',query]`; current user `['auth','me']`. After its own change the panel invalidates the participants key, plus `['incidents','detail',id]` and `['incidents','list',…]` when the IC changed. Live updates for other viewers come from `realtime` (RT-1), which invalidates by the same keys.

## 9. Interfaces

### 9.1 Provided to other modules

Service object `participantService` in `apps/api/src/modules/people/` (C3).

| Interface | Purpose |
|-----------|---------|
| `participantService.getRole(incidentId, userId, { tx? })` | `IncidentRole \| null`. Works for Closed incidents. Never throws for "not a participant" |
| `participantService.requireIncidentRole(incidentId, userId, roles[], { tx? })` | Returns the role, else `403 FORBIDDEN` with `details { requiredRoles, actualRole }`. No incident-existence or status check. No Admin bypass (UC-9, PE-R17). Used by `incidents`, `actions`, `communications`, `timeline-postmortem` |
| `participantService.getCommander(incidentId)` | `UserSummary` of the IC. For the incident header (INC-8) |
| `participantService.getCommanders(incidentIds[])` | `Map<incidentId, UserSummary>`. For the incident list item's `commander` field, without N+1 queries |
| `participantService.listOpenIncidentsCommandedBy(userId)` | `[{ id, number }]`. Real `CommanderCheck` for `auth` (UC-10, AU-R15) |
| `participantService.addInitialCommander(tx, incidentId, userId)` | Called by `incidents` inside the declare transaction (UC-11) |
| Domain events (after commit, one per change, C5) | Every payload has `incidentId`, `actorId`, `occurredAt` (ISO UTC), plus: `participant.joined { userId, role }`, `participant.added { userId, role }`, `participant.role-changed { userId, from, to }`, `participant.left { userId, role }`, `participant.removed { userId, role }`, `participant.commander-changed { fromUserId, toUserId, formerCommanderRole }`. A handoff or reassign emits only `participant.commander-changed`. No free text in payloads. Socket mapping is defined only in the `realtime` spec |
| Shared exports in `packages/shared` | `participantViewSchema`, `joinParticipantSchema`, `addParticipantSchema`, `changeParticipantRoleSchema`, `handoffCommanderSchema`, `ROLE_ORDER` |

### 9.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `requireAuth`, `req.user` | `auth` | Session and current user (`{ id, name, email, appRole }`) |
| `userService.getActiveUserOrThrow(id)` | `auth` | PE-R11. People maps unknown → `404 NOT_FOUND`, inactive → `409 USER_INACTIVE` |
| `GET /users?q=` | `auth` | User picker in the add and reassign dialogs |
| `CommanderCheck` port in `createApp(deps)` | `auth` | People passes in `listOpenIncidentsCommandedBy` (early build) |
| Domain event bus with after-commit queue | `auth` Phase 0 | People's six events are added to the typed event map |
| `incidentService.getIncidentOrThrow(incidentId, { tx? })` | `incidents` | `404` for the list endpoint (UC-8) |
| `incidentService.lockForUpdate(tx, incidentId)` | `incidents` | Locks the incident row so people changes on one incident serialize (PE-R14). `404` if missing. `incidents` takes the same lock in its status, severity and edit flows, so a Close and a people change can't interleave |
| `incidentService.assertWritable(tx, incidentId)` | `incidents` | `409 INCIDENT_CLOSED` check (PE-R5) |
| `409 INCIDENT_CLOSED` error code | `incidents` | Reused (PE-R5) |
| `timelineService.record(tx, { incidentId, type, actorId, details, occurredAt? })` | `timeline-postmortem` (built early, during `incidents`) | Inside people's transaction. Accepts the six people types (C4). Queues `timeline.entry-created` itself |
| Socket push for people events | `realtime` | Built last. Until then each client refetches after its own changes |

### 9.3 Build split (contract C3)

| Step | When | What |
|------|------|------|
| Early | During the `incidents` build, code inside `modules/people/` | Minimal `Participant` model (`id`, `incidentId`, `userId`, `role`, `createdAt`), unique (`incidentId`, `userId`), partial unique one `COMMANDER` per incident. Read functions `getRole`, `requireIncidentRole`, `getCommander`, `getCommanders`, `listOpenIncidentsCommandedBy`. `addInitialCommander`. Real `CommanderCheck` plugged into `auth` (closes the AU-R15 gap) |
| People build | Module 3, after `incidents` | Columns `addedById`, `roleSince`, `updatedAt` (with backfill). Partial unique one `COMMS_LEAD` per incident. Join, leave, add, remove, role change, handoff, Admin reassign. Endpoints (§7), timeline entries (§4.4), domain events (§9.1), UI (§8) |

`plan.md` for `people` covers both steps. The early step is listed in the `incidents` tasks.

## 10. Concurrency and Security Notes

- Each write runs in one transaction: `lockForUpdate` → load target user / participant → role check → `assertWritable` → pure domain check → write rows → `timelineService.record` → commit → emit event. The lock makes concurrent requests on one incident run one after another, each against fresh state (PE-R14).
- The partial unique indexes (§4.1) catch any path that skips the lock. A violation returns `409 CONCURRENT_UPDATE` and rolls back.
- A handoff swaps two rows. The plan must order the updates (demote old IC first, then promote target) so the "one IC" index never sees two ICs mid-transaction.
- Authorization is in the service layer (NFR-1). The UI only hides buttons.
- Self endpoints use `req.user.id`, never a user ID from the body, so a user can't join or leave on someone else's behalf.
- Log each write as `{ event: 'participant.<verb>', actorId, incidentId, targetUserId }` at `info` (`CONTEXT.md` §6.7).

## 11. Open Questions (answered 2026-12-03)

The product owner accepted the proposed default for every question: **OQ-1 = (a), OQ-2 = (d), OQ-3 = (b), OQ-4 = (a), OQ-5 = (a), OQ-6 = (a), OQ-7 = (a)**.

| # | Question | Options | Decision |
|---|----------|---------|----------|
| OQ-1 | How is the declarer's `COMMANDER` Participant created, given `incidents` is built before `people`? | (a) The minimal `Participant` model, the read functions and `participantService.addInitialCommander(tx, incidentId, userId)` are built early, during the `incidents` build, inside `modules/people/`; `incidents` calls it in its declare transaction. (b) `Incident` stores a `commanderId` column and `people` keeps it in sync. (c) `people` listens to `incident.declared` and inserts the row after commit | (a), per contract C3. One source of truth, the incident is never without an IC even for a moment, and the real `auth` `CommanderCheck` is plugged in at the same time. No separate join entry; the `INCIDENT_DECLARED` entry names the IC |
| OQ-2 | What role does the old IC get after a handoff? | (a) Always `RESPONDER`. (b) Always `OBSERVER`. (c) They leave the incident. (d) IC chooses, with a default | (d), default `RESPONDER`; `OBSERVER` or `COMMS_LEAD` (if free) allowed |
| OQ-3 | What can an Admin do on an incident where they are not IC? | (a) Nothing beyond a Member. (b) Reassign the IC to any active user (covers an absent IC, and unblocks deactivating that IC per AU-R15). (c) Full IC powers on every incident | (b) |
| OQ-4 | Are people changes allowed on `RESOLVED` incidents? | (a) Yes, all changes until `CLOSED`. (b) Only leave and handoff; no joins or role changes | (a). Postmortem work happens while Resolved and may need new helpers or a new IC |
| OQ-5 | IC assigns `COMMS_LEAD` while someone already holds it | (a) Refuse with `409 COMMS_LEAD_TAKEN`. (b) Swap: the current Comms Lead becomes `RESPONDER` automatically | (a). Explicit, and no surprise role loss |
| OQ-6 | Can the IC remove other participants? PPL-2 only names add and change | (a) Yes, anyone except themself. (b) No; only self-leave | (a). Needed to undo a wrong add and to tidy deactivated users |
| OQ-7 | Can a participant change their own role? | (a) Yes, `RESPONDER` ↔ `OBSERVER`, and Comms Lead may step down. (b) No; only the IC changes roles | (a). A user could already leave and rejoin with the other role |

## 12. Changes to Approved Files

Approved by the product owner on 2026-12-03 and applied (see `plan.md` §8).

1. **`REQUIREMENTS.md` §4.1** (if OQ-3 = b): Admin row adds "reassign the Incident Commander of any non-Closed incident".
2. **`REQUIREMENTS.md` §6.3**:
   - PPL-1: clarify "open" = any status except Closed (OQ-4).
   - PPL-2: add "and removes participants" (OQ-6).
   - Add **PPL-7** (Must, if OQ-3 = b): Admin reassigns the IC of any non-Closed incident; the change is recorded on the timeline.
3. **`CONTEXT.md` §6.5 (owner and signature of `requireIncidentRole`) and §9 (early `Participant` build split)**: Covered by the central CONTEXT.md update (contract C3).
4. **`modules/auth/plan.md` §4.6** (possible): deactivation and an IC handoff to the same user can race (PE-R18). `people/plan.md` will propose a shared lock order (e.g. both flows lock the target `User` row first). Resolved in `plan.md` P3 / §3.5: `userService.lockActiveUser` plus `CommanderCheck` read inside the deactivate transaction; auth spec §9.1 and plan §4.6/§4.7 updated.

## 13. Out of Scope (this module)

- Notifying users when they are added (no email/Slack in v1, `REQUIREMENTS.md` §9). Added users see the incident in the list.
- Invitations that the user must accept. Adds take effect at once.
- Teams, groups, on-call rotations, paging.
- A "former participants" list. The timeline holds that history.
- Moving action ownership when someone leaves (`actions` owns action items).
- What each incident role may do in other modules (e.g. who adds timeline notes). Those modules call `requireIncidentRole` with their own role lists.
- Socket event names and rooms (`realtime` spec).

## 14. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| PPL-1 | PE-R3, PE-R5, PE-R6 | UC-1 |
| PPL-2 | PE-R2, PE-R7, PE-R11, PE-R12, PE-R15 | UC-2, UC-3, UC-4, UC-6 |
| PPL-3 / §8 rule 1 | PE-R1, PE-R8, PE-R9, PE-R10, PE-R14, PE-R18 | UC-7 |
| PPL-4 | PE-R8 | UC-5 |
| PPL-5 / NFR-2 | PE-R13 | UC-1 – UC-7 |
| PPL-6 | PE-R16 | UC-8, UI §8 |
| PPL-7 | PE-R10, PE-R18 | UC-7 (Admin path) |
| INC-2 (IC part) | PE-R4 | UC-11, OQ-1 |
| INC-8 (people part) | PE-R16 | UC-8, `getCommander` |
| AUTH-8 / AU-R15 | PE-R18 | UC-10 |
| §8 rule 7 | PE-R5 | UC-1 – UC-7 |
| NFR-1 | PE-R7, PE-R17 | UC-9 |

## 15. Next Step

Approved. Next: `modules/people/plan.md`.

Note added at approval: `COMMANDER_CHANGED.details` now uses the timeline-postmortem schema `{ from, to, formerCommanderRole }` (no `byAdmin`).
