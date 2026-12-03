# modules/people/plan.md — Coordinate People: Architecture and Approach

Status: **DRAFT** (2026-12-03, generated on product owner request with the recommended answers; awaiting review)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (approved 2026-12-03). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved), contract C1–C6. Builds on [`modules/auth/plan.md`](../auth/plan.md) (approved).

---

## 1. Plan Decisions

The product owner asked for the recommended answer on every open point. Each row below is that answer.

| # | Question | Decision |
|---|----------|----------|
| P1 | Spec Open Questions OQ-1 – OQ-7 | Proposed defaults accepted. Spec marked approved, §12 changes applied (see §8) |
| P2 | `COMMANDER_CHANGED.details` differ: people spec said `{ fromUser, toUser, formerCommanderRole, byAdmin }`, the timeline-postmortem spec §4.1 (owner of every `details` schema, contract C4) says `{ from, to, formerCommanderRole }` | Use the owner's schema `{ from: UserRef, to: UserRef, formerCommanderRole }`. Drop `byAdmin`: an Admin reassign is visible as `actorId ≠ details.from.id`. People spec §4.4 and UC-7 updated. No change to the timeline spec |
| P3 | How is PE-R18 (no deactivated IC after a handoff/deactivate race) made race-safe? | Two parts. (a) Every flow that makes a user IC (handoff, Admin reassign, declare) first calls `userService.lockActiveUser(tx, userId)`: a no-op `UPDATE users … WHERE id = $1 AND is_active` that writes a new row version. (b) Auth's deactivate flow reads `CommanderCheck` **inside** its Serializable transaction (`{ tx }`). See §3.5. Auth spec §9.1 and plan §4.6/§4.7 updated |
| P4 | Handoff swaps two rows under two partial unique indexes. Update order? | Three statements: demote old IC to `RESPONDER` → promote target to `COMMANDER` (update or insert) → set old IC to `formerCommanderRole` if not `RESPONDER`. Neither index ever sees two holders (§4.6) |
| P5 | Prisma can't express partial unique indexes | Written as raw SQL inside the Prisma migration. Every later generated migration is checked for a stray `DROP INDEX participants_one_*`. A test asserts both indexes exist (TC-E.1-03, TC-1.1-03) |
| P6 | Sort by role order (spec §4.2) | `ORDER BY role, role_since, id`. The Postgres enum is declared in role order (`COMMANDER`, `COMMS_LEAD`, `RESPONDER`, `OBSERVER`), so it sorts that way. `ROLE_ORDER` in `packages/shared` holds the same order for the web app |
| P7 | Where do 403 and 409 checks live, given the check order (C1) puts `INCIDENT_CLOSED` between them? | Pure domain functions split in two: `authorize*` (403) and `check*` (409 rules). The service runs `authorize*` → `incidentService.assertWritable` → `check*` |
| P8 | IC sends `PATCH /participants/:ownId` (any role) | IC path, so `409 COMMANDER_MUST_HAND_OFF` (not `403`), even for `COMMS_LEAD`. The self path (UC-4) applies only to a non-IC caller |
| P9 | Handoff: which `404` comes first? | Unknown target user → `404 NOT_FOUND` before the role check. `404 PARTICIPANT_NOT_FOUND` (IC path only) is checked after the role check, because the path decides whether it applies |
| P10 | `PATCH` / `DELETE` `/participants/:userId` where `:userId` is the caller | Routed to the self flows (UC-4 own role, UC-5 leave). `/participants/me` is an alias for join (`POST`) and leave (`DELETE`) |
| P11 | DB safety net fires (`P2002` on `Participant`) | Transaction rolls back, service throws `409 CONCURRENT_UPDATE` (PE-R14) |
| P12 | Deactivated participant changes own role | Impossible: they can't log in (AU-R16). Not tested beyond the IC path |

## 2. Approach Overview

| Phase | When | Builds |
|-------|------|--------|
| **E — Early Participant** | During the `incidents` build (incidents tasks list it), code in `modules/people/` | Minimal `Participant` model + indexes, read functions, `addInitialCommander`, real `CommanderCheck` plugged into auth, PE-R18 auth hooks |
| **1 — People backend** | Module 3, after `incidents` | Full model (migration with backfill), domain rules, 7 endpoints, timeline entries, domain events |
| **2 — People frontend** | After phase 1 | People panel on the incident detail page, dialogs, hooks, end-to-end journeys |

Each phase ends with passing tests. Phase E stays small, so the `incidents` build is not held up.

## 3. Phase E — Early Participant (during `incidents`)

### 3.1 Data model (minimal)

```prisma
enum IncidentRole {
  COMMANDER   // declaration order = display order (P6)
  COMMS_LEAD
  RESPONDER
  OBSERVER
}

model Participant {
  id         String       @id @default(uuid()) @db.Uuid
  incidentId String       @map("incident_id") @db.Uuid
  userId     String       @map("user_id") @db.Uuid
  role       IncidentRole
  createdAt  DateTime     @default(now()) @map("created_at") @db.Timestamptz
  incident   Incident     @relation(fields: [incidentId], references: [id], onDelete: Restrict)
  user       User         @relation("ParticipantUser", fields: [userId], references: [id], onDelete: Restrict)

  @@unique([incidentId, userId])
  @@index([userId, role])
  @@map("participants")
}
```

Raw SQL appended to the same migration (P5):

```sql
CREATE UNIQUE INDEX participants_one_commander ON participants (incident_id) WHERE role = 'COMMANDER';
```

`IncidentRole` is added to `packages/shared` (`CONTEXT.md` §6.2) in this phase. Users and incidents are never hard-deleted, so `Restrict` never fires in normal use.

### 3.2 Files

```
apps/api/src/modules/people/
├── people.repository.ts     # Prisma queries for Participant
├── people.service.ts        # participantService (read functions + addInitialCommander now)
└── __tests__/people.read.api.test.ts
```

### 3.3 Read functions (`participantService`)

| Function | Query | Notes |
|----------|-------|-------|
| `getRole(incidentId, userId, { tx? })` | `findUnique({ incidentId_userId })` → `role` or `null` | Any status. Never throws for "not a participant" |
| `requireIncidentRole(incidentId, userId, roles, { tx? })` | `getRole`; not in `roles` → `forbidden('FORBIDDEN', …, { requiredRoles: roles, actualRole })` | No incident lookup, no status, no Admin bypass (PE-R17) |
| `getCommander(incidentId)` | `findFirst({ incidentId, role: COMMANDER }, include user)` → `UserSummary` | Missing IC = broken invariant → throws `500` |
| `getCommanders(incidentIds)` | One `findMany({ incidentId: { in }, role: COMMANDER })` → `Map` | No N+1. Empty input → empty map, no query |
| `listOpenIncidentsCommandedBy(userId, { tx? })` | `findMany({ userId, role: COMMANDER, incident: { status: { not: CLOSED } } })` with incident `id`, `number` | `number` formatted `INC-0042` with the incidents formatter in `packages/shared`. Uses `tx` when given (P3) |

### 3.4 `addInitialCommander(tx, incidentId, userId)`

1. `userService.lockActiveUser(tx, userId)` (P3; the declarer is logged in, so it only fails if deactivated mid-request → `409 USER_INACTIVE`).
2. `tx.participant.create({ incidentId, userId, role: COMMANDER })`.
3. No timeline entry, no event (`INCIDENT_DECLARED` names the IC, UC-11).

A second call for the same incident fails on `participants_one_commander` → `P2002` → not mapped → `500` (programming error, UC-11).

### 3.5 PE-R18 hooks in `auth` (P3)

Added to `auth` code during this phase, because the real `CommanderCheck` is plugged in now.

| Change | Where |
|--------|-------|
| `userService.lockActiveUser(tx, userId)` → `UserSummary`. Runs `UPDATE users SET updated_at = now() WHERE id = $1 AND is_active RETURNING id, name, email`. 0 rows → re-read: missing → `404 NOT_FOUND`; inactive → `409 USER_INACTIVE` | `modules/auth/users.service.ts`, `users.repository.ts` |
| `CommanderCheck.listOpenIncidentsCommandedBy(userId, opts?: { tx? })` | `modules/auth/ports/commander-check.ts` |
| Deactivate passes its Serializable `tx` to the check, so the check and the `UPDATE` share one snapshot | `modules/auth/users.service.ts` |

Why it holds. Let H = a transaction that makes U the IC (handoff, reassign, declare); D = deactivation of U.

| Order of events | Result |
|-----------------|--------|
| H commits before D's snapshot | D's check sees U as IC → `409 USER_IS_COMMANDER` |
| H commits after D's snapshot, before D's `UPDATE users` | H wrote a new row version → D's `UPDATE` raises serialization failure → D retries once (auth plan §4.6) → case above |
| H holds the row (uncommitted) when D updates | D waits, then fails as above |
| D updated the row first (committed or not) | H's `UPDATE … AND is_active` waits, then matches 0 rows → `409 USER_INACTIVE` |

Cost: `users.updated_at` moves when a user becomes IC. Accepted; nothing reads it as "profile edited".

### 3.6 Wiring

`server.ts` passes `{ listOpenIncidentsCommandedBy: participantService.listOpenIncidentsCommandedBy }` into `createApp(deps)` in place of `noIncidentsCommanderCheck` (auth plan §4.7). Tests keep the stub option.

## 4. Phase 1 — People Backend

### 4.1 Migration

One migration, `people_full`:

1. `ALTER TABLE participants ADD added_by_id uuid NULL, ADD role_since timestamptz NULL, ADD updated_at timestamptz NULL`.
2. Backfill: `UPDATE participants SET added_by_id = user_id, role_since = created_at, updated_at = created_at`.
3. `SET NOT NULL` on all three; FK `added_by_id → users(id) ON DELETE RESTRICT`.
4. `CREATE UNIQUE INDEX participants_one_comms_lead ON participants (incident_id) WHERE role = 'COMMS_LEAD';`

Prisma model gains `addedById`, `roleSince @default(now())`, `updatedAt @updatedAt`, relation `addedBy User @relation("ParticipantAddedBy", …)`. `addInitialCommander` now sets `addedById = userId`.

### 4.2 File layout

```
apps/api/src/modules/people/
├── people.routes.ts         # /incidents/:incidentId/participants*, /commander
├── people.controller.ts     # Zod parse, call service, shape response
├── people.service.ts        # participantService: reads (phase E) + writes
├── people.repository.ts     # Prisma queries (incl. view projection)
├── people.domain.ts         # pure rules (§4.4)
├── people.events.ts         # event payload types + typed bus map entries
└── __tests__/
    ├── people.domain.test.ts
    ├── people.read.api.test.ts
    ├── people.join-leave.api.test.ts
    ├── people.manage.api.test.ts
    ├── people.handoff.api.test.ts
    └── people.concurrency.api.test.ts
```

### 4.3 Shared package (`packages/shared/src/people/`)

| Export | Content |
|--------|---------|
| `IncidentRole`, `ROLE_ORDER` | Enum (phase E) and `['COMMANDER','COMMS_LEAD','RESPONDER','OBSERVER']` |
| `joinParticipantSchema` | `{ role: 'RESPONDER' \| 'OBSERVER' }` |
| `addParticipantSchema` | `{ userId: uuid, role: 'COMMS_LEAD' \| 'RESPONDER' \| 'OBSERVER' }` |
| `changeParticipantRoleSchema` | `{ role: 'COMMS_LEAD' \| 'RESPONDER' \| 'OBSERVER' }` |
| `handoffCommanderSchema` | `{ userId: uuid, formerCommanderRole: 'RESPONDER' \| 'OBSERVER' \| 'COMMS_LEAD' (default RESPONDER) }` |
| `participantParamsSchema` | `{ incidentId: uuid, userId?: uuid }` |
| `participantViewSchema`, `ParticipantView` | Spec §4.3 |
| `HandoffResult` | `{ commander: ParticipantView, formerCommander: ParticipantView }` |
| Error codes | `PARTICIPANT_NOT_FOUND`, `ALREADY_PARTICIPANT`, `COMMS_LEAD_TAKEN`, `COMMANDER_MUST_HAND_OFF`, `ALREADY_COMMANDER`, `USER_INACTIVE`, `CONCURRENT_UPDATE` |
| `ParticipantEvent` types | Six payloads, spec §9.1 |

`COMMANDER` is not in any request enum, so asking for it is a `400` from Zod (UC-1 – UC-4, UC-7).

### 4.4 Pure domain rules (`people.domain.ts`)

Input `ps: ParticipantState[]` = `{ userId, role, isActive }` for the incident, read inside the locked transaction. Each function returns `{ ok: true, … }` or `{ ok: false, code }`. No I/O (NFR-5).

| Function | Result / errors (in order) | Rules |
|----------|----------------------------|-------|
| `findParticipant(ps, userId)` | participant or `PARTICIPANT_NOT_FOUND` | — |
| `commanderOf(ps)` | IC participant; throws if not exactly one | PE-R1 |
| `checkJoin(ps, actorId)` | `ALREADY_PARTICIPANT` | PE-R3, PE-R6 |
| `authorizeManage(ps, actorId)` | `FORBIDDEN` unless actor is IC | PE-R7 |
| `checkAdd(ps, target: { id, isActive }, role)` | `USER_INACTIVE` → `ALREADY_PARTICIPANT` → `COMMS_LEAD_TAKEN` | PE-R2, PE-R3, PE-R11 |
| `authorizeRoleChange(ps, actorId, targetId, role)` | `'IC'` if actor is IC; `'SELF'` if actor = target and `role ≠ COMMS_LEAD`; else `FORBIDDEN` | PE-R7, PE-R12, P8 |
| `checkRoleChange(ps, target, role)` | `COMMANDER_MUST_HAND_OFF` (target is IC) → `NO_CHANGE` (same role, PE-R15) → `USER_INACTIVE` → `COMMS_LEAD_TAKEN` | PE-R2, PE-R8, PE-R11, PE-R15 |
| `checkLeave(ps, actorId)` | `COMMANDER_MUST_HAND_OFF` if actor is IC (caller ran `findParticipant` first) | PE-R8 |
| `checkRemove(ps, targetId)` | `COMMANDER_MUST_HAND_OFF` if target is IC | PE-R8 |
| `authorizeHandoff(ps, actor: { id, appRole })` | `'IC'` if actor is IC (Admins too); `'ADMIN'` if `appRole = ADMIN`; else `FORBIDDEN` | PE-R9, PE-R10 |
| `planHandoff(ps, path, target: { id, isActive }, formerRole)` | `PARTICIPANT_NOT_FOUND` (IC path, target not in `ps`) → `USER_INACTIVE` → `ALREADY_COMMANDER` → `COMMS_LEAD_TAKEN` (formerRole `COMMS_LEAD` and a holder other than the target exists). Success: `{ fromUserId, toUserId, targetPreviousRole: IncidentRole \| null, addTarget: boolean, formerRole }` | PE-R1, PE-R9, PE-R10, PE-R11 |
| `diffRole(from, to)` | `{ from, to }` for the timeline | PE-R13 |

### 4.5 Service write skeleton

Every write uses one helper so the check order (C1, spec §5) and PE-R13/PE-R14 can't drift:

```ts
runParticipantWrite(incidentId, actor, async (tx, ctx) => { … })
// 1. prisma.$transaction (Read Committed)
// 2. incident = incidentService.lockForUpdate(tx, incidentId)      → 404 NOT_FOUND
// 3. ctx.ps = repo.loadState(tx, incidentId)                       (fresh, under the lock)
// 4. flow body: load target user (404) → authorize* (403)
//      → incidentService.assertWritable(tx, incidentId)            → 409 INCIDENT_CLOSED
//      → check* (409) → write rows → timelineService.record(tx, …) → queue people event
// 5. commit → after-commit queue emits events (auth T-0.4 bus)
// 6. catch Prisma P2002 on Participant → 409 CONCURRENT_UPDATE (P11)
```

The event is queued on the same after-commit queue `timelineService.record` uses, so a rollback drops both.

### 4.6 Flows

| Use case | Body of `runParticipantWrite` |
|----------|-------------------------------|
| UC-1 Join | `assertWritable` → `checkJoin` → insert `{ role, addedById: actor }` → `PARTICIPANT_JOINED { user, role }` → `participant.joined`. `201`. No `403` step: any logged-in user may join |
| UC-2 Add | Load target with `userService.getActiveUserOrThrow`: unknown → `404 NOT_FOUND`; the inactive error is caught and kept as `isActive: false`, so `USER_INACTIVE` comes after `403` and `INCIDENT_CLOSED` (C1) → `authorizeManage` → `assertWritable` → `checkAdd` → insert → `PARTICIPANT_ADDED` → `participant.added`. `201` |
| UC-3/4 Change role | `:userId` participant? else `404 PARTICIPANT_NOT_FOUND` → `authorizeRoleChange` → `assertWritable` → `checkRoleChange`; `NO_CHANGE` → return current view, no entry, no event → update `role`, `roleSince = now` → `PARTICIPANT_ROLE_CHANGED { user, from, to }` → `participant.role-changed`. `200` |
| UC-5 Leave | `findParticipant(actor)` → `404 PARTICIPANT_NOT_FOUND` → `assertWritable` → `checkLeave` (`COMMANDER_MUST_HAND_OFF`) → delete → `PARTICIPANT_LEFT { user, role }` → `participant.left`. `204`. `actor = req.user.id` only |
| UC-6 Remove | target participant? else `404 PARTICIPANT_NOT_FOUND` → `authorizeManage` → `assertWritable` → `checkRemove` → delete → `PARTICIPANT_REMOVED` → `participant.removed`. `204`. Works for deactivated targets |
| UC-7 Handoff / reassign | Load target as in UC-2 (unknown → `404 NOT_FOUND`, inactive kept for later) → `authorizeHandoff` → `assertWritable` → `planHandoff` → `userService.lockActiveUser(tx, target)` (P3) → writes in P4 order: (1) old IC → `RESPONDER`; (2) target → `COMMANDER` (update, or insert with `addedById = actor` if `addTarget`); (3) old IC → `formerRole` if not `RESPONDER`. Both `roleSince = now`. Timeline: if `addTarget`, `PARTICIPANT_ADDED { user: target, role: COMMANDER }`; then `COMMANDER_CHANGED { from, to, formerCommanderRole }`. Event: only `participant.commander-changed`. `200 { commander, formerCommander }` |
| UC-8 List | `incidentService.getIncidentOrThrow` → `repo.listViews(incidentId, page, pageSize)` ordered per P6 → `{ items, total, page, pageSize }` |

UC-5 note: `checkLeave` needs no `403`; the self route never takes a foreign user ID (spec §10).

### 4.7 Timeline entries and events

| Change | Timeline type (`details`) | Domain event (payload + `incidentId`, `actorId`, `occurredAt`) |
|--------|---------------------------|----------------------------------------------------------------|
| Join | `PARTICIPANT_JOINED { user, role }` | `participant.joined { userId, role }` |
| Add | `PARTICIPANT_ADDED { user, role }` | `participant.added { userId, role }` |
| Role change | `PARTICIPANT_ROLE_CHANGED { user, from, to }` | `participant.role-changed { userId, from, to }` |
| Leave | `PARTICIPANT_LEFT { user, role }` | `participant.left { userId, role }` |
| Remove | `PARTICIPANT_REMOVED { user, role }` | `participant.removed { userId, role }` |
| Handoff / reassign | (`PARTICIPANT_ADDED` if added) + `COMMANDER_CHANGED { from, to, formerCommanderRole }` | `participant.commander-changed { fromUserId, toUserId, formerCommanderRole }` only |

`user`, `from`, `to` are `{ id, name }` snapshots read in the transaction (C4). `occurredAt` of the event = commit-time clock value used for the entry. `actorId` = `req.user.id`.

### 4.8 Routes and controller

Mounted under `requireAuth`. Validation via `validate({ params, body, query })` with §4.3 schemas (`400` before any DB call, C1).

| Route | Controller → service |
|-------|----------------------|
| `GET /incidents/:incidentId/participants` | `list(incidentId, paginationQuery)` |
| `POST /incidents/:incidentId/participants/me` | `join(req.user, incidentId, body.role)` |
| `DELETE /incidents/:incidentId/participants/me` | `leave(req.user, incidentId)` |
| `POST /incidents/:incidentId/participants` | `add(req.user, incidentId, body)` |
| `PATCH /incidents/:incidentId/participants/:userId` | `changeRole(req.user, incidentId, userId, body.role)` (self when `userId = req.user.id`, P10) |
| `DELETE /incidents/:incidentId/participants/:userId` | `userId = req.user.id` → `leave`, else `remove` |
| `POST /incidents/:incidentId/commander` | `handoff(req.user, incidentId, body)` |

`me` routes are registered before `:userId`. `:userId` must be a UUID, so `me` never matches it.

### 4.9 Logging

Each successful write logs `{ event: 'participant.<verb>', actorId, incidentId, targetUserId }` at `info` (spec §10). `CONCURRENT_UPDATE` logs at `warn`.

## 5. Phase 2 — People Frontend

### 5.1 Feature folder

```
apps/web/src/features/people/
├── api.ts                      # calls through lib/api.ts
├── hooks/useParticipants.ts    # ['incidents','detail',id,'participants'], pageSize=100
├── hooks/useParticipantMutations.ts  # join, leave, add, changeRole, remove, handoff
├── PeoplePanel.tsx             # grouped list + controls (fills incidents' `people` slot)
├── ParticipantRow.tsx          # name, deactivated badge, since (local tz), row menu
├── AddPersonDialog.tsx         # user picker ['users',q], role select (no Commander)
├── HandoffDialog.tsx           # IC: pick participant, own role after (default Responder)
├── ReassignCommanderDialog.tsx # Admin not IC: any active user + former IC role
├── groupParticipants.ts        # pure: group by ROLE_ORDER, "None" groups
├── errorMessages.ts            # §7.2 codes → plain text
└── __tests__/
```

### 5.2 Viewer state

`me` from `['auth','me']`; own role = row in the participants list with `userId = me.id` (UC-8). Derived flags: `isIC`, `isParticipant`, `isAdmin`, `isClosed` (from `['incidents','detail',id]`). They only hide buttons; the server decides.

### 5.3 Cache updates

After a mutation succeeds: invalidate `['incidents','detail',id,'participants']`. Handoff/reassign also invalidates `['incidents','detail',id]` (header IC) and `['incidents','list']` (prefix). Live updates for other viewers come later from `realtime` with the same keys.

### 5.4 UI rules (spec §8)

- Group order Commander, Comms Lead, Responders (count), Observers (count); empty → "None".
- Closed incident → read-only panel, no buttons.
- IC sees Leave disabled with "Hand off command first".
- Comms Lead option disabled in Add/Change role when someone else holds it.
- Error codes → messages, e.g. `COMMS_LEAD_TAKEN` → "This incident already has a Comms Lead. Change their role first."; `CONCURRENT_UPDATE` → "Someone else changed people on this incident. Refreshed — try again." (and refetch).
- Laptop and tablet widths (NFR-4).

## 6. Testing Approach

Detailed cases go in `testcases.md`.

| Level | What |
|-------|------|
| Unit | Every `people.domain.ts` function and branch; shared schemas; `groupParticipants` |
| Integration (Supertest) | Every endpoint and UC acceptance criterion; check order (C1) with combined failures; timeline entry + event per change, none on failure or no-op; Closed read-only; migration + indexes |
| Concurrency | Parallel transactions on a real Postgres: two handoffs, handoff + reassign, two Comms Lead assignments, join + Close, handoff + deactivate (PE-R18) |
| Frontend | Panel grouping, control visibility per viewer, dialogs' success and error paths, cache invalidation |
| End-to-end | Declare → second user joins → IC adds third as Comms Lead → handoff → old IC leaves → timeline shows all entries |

Helpers: `createIncident({ commander, status })` (from incidents tests), `addParticipant(incident, user, role)` (repo insert for setup), `captureEvents()` (bus spy), `timelineOf(incidentId)`.

## 7. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Lock the incident row for every people write | Simple, correct serialization (PE-R14) | People changes and incident edits on one incident queue behind each other. Fine at demo scale |
| Raw SQL partial indexes | Real DB guarantee for one IC / one Comms Lead | Prisma migrate may propose dropping them; reviewed per migration and tested |
| Version-bump `UPDATE` on `users` (P3) | Race-safe PE-R18 without a new lock table | Touches an auth-owned row through an auth function; `updated_at` moves on handoff |
| Three-step handoff update | Never violates the indexes | Three statements instead of two |
| Delete rows on leave/remove (spec P12) | Simple model | No "former participants" list; timeline is the history |
| Web reads own role from the list | No extra endpoint | Relies on `pageSize=100` (≤ 50 users, NFR-3) |

## 8. Changes Made to Approved Files

Applied 2026-12-03 with the recommended answers (P1–P3). Item 1 is commit `0dd6865`. Items 2–4 landed in commit `01f7fd9` (labelled `docs(realtime): add realtime module test cases`): a parallel session committed the shared index while these hunks were staged. Content is as listed; the history was not rewritten (no force-push).

1. **`modules/people/spec.md`**: status approved; §11 answered with the proposed defaults; §4.4 `COMMANDER_CHANGED.details` = `{ from, to, formerCommanderRole }` and UC-7 no longer mentions `byAdmin` (P2); §12 marked applied.
2. **`REQUIREMENTS.md`** (people spec §12 items 1–2): Admin row adds IC reassign; PPL-1 "open = any status except Closed"; PPL-2 adds "removes participants"; new **PPL-7** Admin reassigns the IC.
3. **`modules/auth/spec.md` §9.1**: new row `userService.lockActiveUser(tx, id)` (P3).
4. **`modules/auth/plan.md` §4.6, §4.7**: deactivate reads `CommanderCheck` inside its Serializable transaction; `listOpenIncidentsCommandedBy(userId, { tx? })` (P3, people spec §12 item 4).

## 9. Next Step

**Gate:** human approval of this `plan.md` and the §8 changes. Then `modules/people/tasks.md`.
