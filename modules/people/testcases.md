# modules/people/testcases.md — Coordinate People: Test Cases

Status: **DRAFT** (2026-12-03, generated on product owner request with the recommended answers; awaiting review)
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) (approved) and [`tasks.md`](./tasks.md). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-1.9-03` belongs to task T-1.9. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `I` API integration (Vitest + Supertest + test DB) · `R` race / concurrency (Vitest + test DB, parallel transactions) · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright) · `M` manual check
- **Covers:** requirement (`PPL-n`, `INC-n`, `NFR-n`), rule (`PE-Rn`), use case (`UC-n`) or plan decision (`Pn`).
- "Error `X`" means the response body is `{ "error": { "code": "X", ... } }` per `CONTEXT.md` §6.4.
- "No side effects" means: no `Participant` row changed, no timeline entry written, no domain event emitted.
- Every successful write case also checks: exactly one timeline entry of the named type (plus `PARTICIPANT_ADDED` where stated), `actorId` = caller, users in `details` are `{ id, name }`; exactly one domain event of the named type, emitted after commit, payload has `incidentId`, `actorId`, `occurredAt` and no free text.

**Fixtures** (fresh per test file):

| Name | What |
|------|------|
| `ic` | Active Member, `COMMANDER` of `inc` |
| `cl` | Active Member, `COMMS_LEAD` of `inc` (only in cases that say so) |
| `resp`, `resp2` | Active Members, `RESPONDER` of `inc` |
| `obs` | Active Member, `OBSERVER` of `inc` |
| `gone` | Deactivated Member, `RESPONDER` of `inc` |
| `outsider` | Active Member, not a participant |
| `inactive` | Deactivated Member, not a participant |
| `admin` | Active Admin, not a participant |
| `inc` | Incident in `INVESTIGATING` |
| `resolvedInc` | Incident in `RESOLVED`, same people as `inc` |
| `closedInc` | Incident in `CLOSED`, same people as `inc` |

---

## Phase E — Early Participant

### T-E.1 Model and indexes

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-E.1-01 | I | Run migrations on an empty DB | Table `participants` exists; enum `IncidentRole` values in order `COMMANDER, COMMS_LEAD, RESPONDER, OBSERVER` | Spec §4.1, P6 |
| TC-E.1-02 | I | Insert two rows with the same (`incidentId`, `userId`), different roles | Second insert fails on unique constraint | PE-R3 |
| TC-E.1-03 | I | Index `participants_one_commander` in `pg_indexes`; insert a second `COMMANDER` for the same incident | Index exists; insert fails | PE-R1, P5 |
| TC-E.1-04 | I | One user `COMMANDER` of two different incidents | Both inserts succeed | PE-R1 |
| TC-E.1-05 | U | `IncidentRole` exported from `@im/shared` | Has the four values | CONTEXT §6.2 |

### T-E.2 Read functions

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-E.2-01 | I | `getRole(inc, resp)` / `getRole(inc, outsider)` | `RESPONDER` / `null` | UC-9 |
| TC-E.2-02 | I | `getRole(closedInc, ic)`; `getRole(<random uuid>, ic)` | `COMMANDER`; `null` (no throw) | UC-9 |
| TC-E.2-03 | I | `requireIncidentRole(inc, resp, [RESPONDER, COMMANDER])` | Returns `RESPONDER` | UC-9 |
| TC-E.2-04 | I | `requireIncidentRole(inc, outsider, [RESPONDER, COMMANDER])` | Throws `403 FORBIDDEN`, `details { requiredRoles: [RESPONDER, COMMANDER], actualRole: null }` | UC-9, PE-R17 |
| TC-E.2-05 | I | `requireIncidentRole(inc, obs, [RESPONDER, COMMANDER])` | `403`, `actualRole: OBSERVER` | UC-9 |
| TC-E.2-06 | I | `requireIncidentRole(inc, admin, [COMMANDER])` | `403` (no Admin bypass) | PE-R17, C2 |
| TC-E.2-07 | I | `requireIncidentRole(closedInc, ic, [COMMANDER])` | Returns `COMMANDER` (no status check) | PE-R17 |
| TC-E.2-08 | I | Inside a transaction, insert a row for `outsider`, then `getRole(inc, outsider, { tx })` / without `tx` | `RESPONDER` / `null` | Plan §3.3 |
| TC-E.2-09 | I | `getCommander(inc)` | `UserSummary` of `ic` | INC-8 |
| TC-E.2-10 | I | `getCommanders([inc, resolvedInc, closedInc])` with a query counter | Map with 3 entries, each `ic`'s summary; exactly 1 query | INC-8, plan §3.3 |
| TC-E.2-11 | I | `getCommanders([])` | Empty map, 0 queries | Plan §3.3 |
| TC-E.2-12 | I | `listOpenIncidentsCommandedBy(ic)` with `inc`, `resolvedInc`, `closedInc` | Two items `{ id, number }` (`inc`, `resolvedInc`), `number` like `INC-0001`; `closedInc` not listed | UC-10, C2 |
| TC-E.2-13 | I | `listOpenIncidentsCommandedBy(resp)` | `[]` | UC-10 |

### T-E.3 Auth hooks for PE-R18

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-E.3-01 | I | `lockActiveUser(tx, outsider)` | Returns `outsider`'s summary; `users.updated_at` of `outsider` changed after commit | P3 |
| TC-E.3-02 | I | `lockActiveUser` for an unknown id / for `inactive` | `404 NOT_FOUND` / `409 USER_INACTIVE` | PE-R11 |
| TC-E.3-03 | I | `CommanderCheck.listOpenIncidentsCommandedBy(outsider, { tx })` after inserting a `COMMANDER` row for `outsider` in that `tx` | Lists the incident | P3 |
| TC-E.3-04 | R | H: `lockActiveUser(resp)` + make `resp` IC, commit. Then Admin deactivates `resp` | `409 USER_IS_COMMANDER`; `resp` still active | PE-R18, AU-R15 |
| TC-E.3-05 | R | D (deactivate `resp`) takes its snapshot and passes the commander check, pauses; H makes `resp` IC and commits; D resumes | D's `UPDATE` hits a serialization failure, retries once, returns `409 USER_IS_COMMANDER`; `resp` active and IC | PE-R18, P3 |
| TC-E.3-06 | R | H holds the `resp` row (after `lockActiveUser`, uncommitted); D deactivates; H commits | D waits, then `409 USER_IS_COMMANDER` | PE-R18 |
| TC-E.3-07 | R | D deactivates `resp` (uncommitted); H calls `lockActiveUser(resp)`; D commits | H gets `409 USER_INACTIVE`; `resp` inactive, not IC | PE-R18 |
| TC-E.3-08 | I | Full auth T-1.10 suite after the change | All pass | AU-R15 regression |

### T-E.4 `addInitialCommander`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-E.4-01 | I | New incident; `addInitialCommander(tx, inc2, outsider)`, commit | One row, role `COMMANDER`; no people timeline entry; no people event | UC-11, PE-R4 |
| TC-E.4-02 | I | Same call, then the transaction rolls back | No row | PE-R4 |
| TC-E.4-03 | I | Second call for the same incident | Throws (unmapped → `500` if reached through HTTP); still one row | UC-11 |
| TC-E.4-04 | I | Call for `inactive` | `409 USER_INACTIVE`; no row | PE-R18 |
| TC-E.4-05 | I | Declare through `POST /incidents` (incidents flow) | Declarer is `COMMANDER`; `getCommander` returns them; `INCIDENT_DECLARED.details.commander` names them | INC-2 |

### T-E.5 Real `CommanderCheck` wired

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-E.5-01 | I | Admin deactivates `ic` (IC of `inc` and `resolvedInc`) | `409 USER_IS_COMMANDER`, `details` lists both incident numbers; `ic` active | AU-R15, AUTH-8 |
| TC-E.5-02 | I | Admin deactivates a user who is IC only of `closedInc` | `200`, user inactive | AU-R15, C2 |
| TC-E.5-03 | I | `createTestApp({ commanderCheck: stub })` | Stub is used (auth tests keep working) | Plan §3.6 |

---

## Phase 1 — People Backend

### T-1.1 Full model

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | I | DB with phase E rows, run `people_full` migration | `added_by_id = user_id`, `role_since = created_at`, `updated_at = created_at` on every old row; the three columns are `NOT NULL` | Spec §4.1 |
| TC-1.1-02 | I | Insert a second `COMMS_LEAD` for the same incident | Fails on `participants_one_comms_lead` | PE-R2 |
| TC-1.1-03 | I | After all migrations, query `pg_indexes` | Both `participants_one_commander` and `participants_one_comms_lead` exist | P5 |
| TC-1.1-04 | I | `prisma migrate diff` from the migrations folder to `schema.prisma` | No `DROP INDEX participants_one_*` in the output | P5 |
| TC-1.1-05 | I | `addInitialCommander` after the migration | Row has `addedById = userId`, `roleSince` set | UC-11 |

### T-1.2 Shared schemas

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `joinParticipantSchema` with `RESPONDER`, `OBSERVER` / `COMMANDER`, `COMMS_LEAD`, missing, `"responder"` | Accept / reject each | UC-1 |
| TC-1.2-02 | U | `addParticipantSchema` with `COMMS_LEAD` / `COMMANDER` / `userId: "abc"` | Accept / reject / reject | UC-2 |
| TC-1.2-03 | U | `changeParticipantRoleSchema` with `COMMANDER` | Rejected | UC-3, UC-4 |
| TC-1.2-04 | U | `handoffCommanderSchema` with `{ userId }` / `formerCommanderRole: COMMANDER` / no `userId` | `formerCommanderRole` defaults to `RESPONDER` / reject / reject | UC-7 |
| TC-1.2-05 | U | `ROLE_ORDER` | `['COMMANDER','COMMS_LEAD','RESPONDER','OBSERVER']` | Spec §4.2 |
| TC-1.2-06 | U | `participantViewSchema` parses a full view; missing `isActive` | Accept / reject | Spec §4.3 |

### T-1.3 Domain rules

`ps` below is the `inc` fixture state unless a case says otherwise.

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.3-01 | U | `checkJoin(ps, outsider)` / `(ps, obs)` / `(ps, ic)` | ok / `ALREADY_PARTICIPANT` / `ALREADY_PARTICIPANT` | PE-R3, PE-R6 |
| TC-1.3-02 | U | `authorizeManage` for `ic` / `cl`, `resp`, `obs`, `outsider` | ok / `FORBIDDEN` each | PE-R7 |
| TC-1.3-03 | U | `checkAdd(ps, outsider active, RESPONDER)` / `(ps, inactive, RESPONDER)` / `(ps, resp, OBSERVER)` | ok / `USER_INACTIVE` / `ALREADY_PARTICIPANT` | PE-R3, PE-R11 |
| TC-1.3-04 | U | `checkAdd(ps with cl, outsider, COMMS_LEAD)` / `(ps without cl, outsider, COMMS_LEAD)` | `COMMS_LEAD_TAKEN` / ok | PE-R2 |
| TC-1.3-05 | U | `checkAdd(ps, gone, RESPONDER)` (inactive **and** participant) | `USER_INACTIVE` (order) | Plan §4.4 |
| TC-1.3-06 | U | `authorizeRoleChange`: `ic`→`resp`; `ic`→`ic`; `ic`→`ic` with `COMMS_LEAD` | `'IC'` each | P8 |
| TC-1.3-07 | U | `authorizeRoleChange`: `resp`→`resp` `OBSERVER`; `cl`→`cl` `RESPONDER`; `obs`→`obs` `RESPONDER` | `'SELF'` each | PE-R12 |
| TC-1.3-08 | U | `authorizeRoleChange`: `resp`→`resp` `COMMS_LEAD`; `resp`→`obs`; `outsider`→`resp` | `FORBIDDEN` each | PE-R7, PE-R12 |
| TC-1.3-09 | U | `checkRoleChange(ps, ic, RESPONDER)` | `COMMANDER_MUST_HAND_OFF` | PE-R8 |
| TC-1.3-10 | U | `checkRoleChange(ps, resp, RESPONDER)`; `(ps, gone, RESPONDER)` | `NO_CHANGE` each | PE-R15 |
| TC-1.3-11 | U | `checkRoleChange(ps, gone, OBSERVER)` | `USER_INACTIVE` | PE-R11 |
| TC-1.3-12 | U | `checkRoleChange(ps with cl, resp, COMMS_LEAD)` / `(ps with cl, cl, COMMS_LEAD)` / `(ps without cl, resp, COMMS_LEAD)` | `COMMS_LEAD_TAKEN` / `NO_CHANGE` / ok | PE-R2, PE-R15 |
| TC-1.3-13 | U | `checkLeave(ps, ic)` / `(ps, resp)` | `COMMANDER_MUST_HAND_OFF` / ok | PE-R8 |
| TC-1.3-14 | U | `checkRemove(ps, ic)` / `(ps, gone)` / `(ps, cl)` | `COMMANDER_MUST_HAND_OFF` / ok / ok | PE-R8 |
| TC-1.3-15 | U | `authorizeHandoff`: `ic` Member; `ic` who is Admin; `admin` non-participant; Admin who is `RESPONDER`; `resp` Member; `outsider` Member | `'IC'`; `'IC'`; `'ADMIN'`; `'ADMIN'`; `FORBIDDEN`; `FORBIDDEN` | PE-R9, PE-R10 |
| TC-1.3-16 | U | `planHandoff(ps, 'IC', outsider, RESPONDER)` | `PARTICIPANT_NOT_FOUND` | UC-7, P9 |
| TC-1.3-17 | U | `planHandoff(ps, 'IC', gone, RESPONDER)` / `(ps, 'IC', ic, RESPONDER)` | `USER_INACTIVE` / `ALREADY_COMMANDER` | PE-R11, UC-7 |
| TC-1.3-18 | U | `planHandoff(ps with cl, 'IC', resp, COMMS_LEAD)` | `COMMS_LEAD_TAKEN` | PE-R9 |
| TC-1.3-19 | U | `planHandoff(ps with cl, 'IC', cl, COMMS_LEAD)` | ok, `targetPreviousRole: COMMS_LEAD`, `formerRole: COMMS_LEAD`, `addTarget: false` | PE-R9 |
| TC-1.3-20 | U | `planHandoff(ps, 'ADMIN', outsider, RESPONDER)` / `(ps, 'ADMIN', inactive, RESPONDER)` / `(ps, 'ADMIN', ic, RESPONDER)` | ok `addTarget: true`, `targetPreviousRole: null`, `fromUserId: ic` / `USER_INACTIVE` / `ALREADY_COMMANDER` | PE-R10 |
| TC-1.3-21 | U | `commanderOf` with 0 or 2 commanders | Throws | PE-R1 |
| TC-1.3-22 | U | Coverage report for `people.domain.ts` | 100% branches | NFR-5 |

### T-1.4 Write skeleton, events, timeline

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.4-01 | I | Test flow writes a row, records a timeline entry, queues an event, then throws | Nothing persisted, no event | PE-R13, NFR-2 |
| TC-1.4-02 | I | Test flow succeeds; event spy records whether the transaction had committed when the event fired | Event fired once, after commit | PE-R13, C5 |
| TC-1.4-03 | I | Test flow inserts a second `COMMANDER` row (bypassing domain checks) | `409 CONCURRENT_UPDATE`, nothing persisted, `warn` log | PE-R14, P11 |
| TC-1.4-04 | I | `runParticipantWrite` for an unknown incident id | `404 NOT_FOUND`, flow body never runs | C1 |
| TC-1.4-05 | I | `timelineService.record` with each of the six people types and the timeline spec §4.1 `details` | Each accepted and stored | C4 |
| TC-1.4-06 | U | Typed bus: emit `participant.joined` with a missing `role` | Type error at compile time (`tsc` test fixture) | C5 |

### T-1.5 List participants (UC-8)

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.5-01 | I | `GET /incidents/inc/participants` with no session | `401 UNAUTHENTICATED` | NFR-1 |
| TC-1.5-02 | I | `incidentId` = `"abc"` | `400 VALIDATION_ERROR` | C1 |
| TC-1.5-03 | I | Unknown incident id | `404 NOT_FOUND` | UC-8 |
| TC-1.5-04 | I | `inc` with `cl`, `resp` (older `roleSince`), `resp2`, `obs`, `gone`; caller `outsider` | `200`, order `ic`, `cl`, then Responders `resp`, `resp2`, `gone` sorted by `roleSince` (oldest first), then `obs`; each item has `userId, name, email, isActive, role, joinedAt, roleSince, addedBy { id, name }` | PPL-6, spec §4.2, §4.3 |
| TC-1.5-05 | I | `gone` in the list | `isActive: false` | P9 |
| TC-1.5-06 | I | `GET` on `closedInc` as `outsider` | `200` with the list | PE-R16, C2 |
| TC-1.5-07 | I | `pageSize=2` / `pageSize=101` | 2 items, `total` = all, `page 1` / `400 VALIDATION_ERROR` | CONTEXT §6.4 |
| TC-1.5-08 | I | Unbuilt write routes before their tasks | `501` (removed when each task lands) | Plan |

### T-1.6 Join and leave (UC-1, UC-5)

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.6-01 | I | `outsider` `POST /participants/me` `{ role: RESPONDER }` | `201 ParticipantView`, `addedBy = outsider`; `PARTICIPANT_JOINED { user: outsider, role: RESPONDER }`; `participant.joined { userId, role }` | PPL-1, PPL-5, UC-1 |
| TC-1.6-02 | I | `outsider` joins `resolvedInc` as `OBSERVER` | `201` | PE-R5 (OQ-4) |
| TC-1.6-03 | I | Body `{ role: COMMANDER }` / `{ role: COMMS_LEAD }` / `{}` | `400 VALIDATION_ERROR` each; no side effects | UC-1 |
| TC-1.6-04 | I | Join unknown incident | `404 NOT_FOUND` | UC-1 |
| TC-1.6-05 | I | `outsider` joins `closedInc` | `409 INCIDENT_CLOSED`; no side effects | PE-R5 |
| TC-1.6-06 | I | `obs` joins `inc` again | `409 ALREADY_PARTICIPANT` | PE-R3 |
| TC-1.6-07 | I | `obs` joins `closedInc` (participant **and** closed) | `409 INCIDENT_CLOSED` (order) | C1 |
| TC-1.6-08 | I | `outsider` joins with body `{ role: RESPONDER, userId: <resp2 id> }` | Row created for `outsider` only (extra key ignored) | Spec §10 |
| TC-1.6-09 | I | `resp` `DELETE /participants/me` | `204`; row gone; `PARTICIPANT_LEFT { user: resp, role: RESPONDER }`; `participant.left` | PPL-4, PPL-5, UC-5 |
| TC-1.6-10 | I | `cl` leaves | `PARTICIPANT_LEFT.details.role = COMMS_LEAD` | UC-5 |
| TC-1.6-11 | I | `outsider` leaves `inc` | `404 PARTICIPANT_NOT_FOUND` | UC-5 |
| TC-1.6-12 | I | `ic` leaves | `409 COMMANDER_MUST_HAND_OFF`; no side effects | PE-R8 |
| TC-1.6-13 | I | `resp` leaves `closedInc` / `outsider` leaves `closedInc` | `409 INCIDENT_CLOSED` / `404 PARTICIPANT_NOT_FOUND` (order) | PE-R5, C1 |
| TC-1.6-14 | I | `resp` `DELETE /participants/<resp id>` | Same as TC-1.6-09 | P10 |
| TC-1.6-15 | I | `resp` leaves then joins as `OBSERVER` | `201`; new row id; `joinedAt` and `roleSince` are new | Spec P12 |
| TC-1.6-16 | I | Successful join and leave | `info` log `{ event: 'participant.joined' \| 'participant.left', actorId, incidentId, targetUserId }` | Spec §10 |

### T-1.7 Add and remove (UC-2, UC-6)

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.7-01 | I | `ic` `POST /participants` `{ userId: outsider, role: RESPONDER }` | `201`, `addedBy = ic`; `PARTICIPANT_ADDED { user: outsider, role }`; `participant.added` | PPL-2, PPL-5, UC-2 |
| TC-1.7-02 | I | `ic` adds `outsider` as `COMMS_LEAD` (none held) | `201`, role `COMMS_LEAD` | UC-2 |
| TC-1.7-03 | I | Role `COMMANDER` | `400 VALIDATION_ERROR` | UC-2 |
| TC-1.7-04 | I | Unknown `userId` | `404 NOT_FOUND` | UC-2 |
| TC-1.7-05 | I | Caller `resp` / `cl` / `admin` (not IC) | `403 FORBIDDEN` each; no side effects | PE-R7, OQ-3 |
| TC-1.7-06 | I | `ic` adds to `closedInc` | `409 INCIDENT_CLOSED` | PE-R5 |
| TC-1.7-07 | I | `ic` adds `inactive` | `409 USER_INACTIVE` | PE-R11 |
| TC-1.7-08 | I | `ic` adds `obs` | `409 ALREADY_PARTICIPANT` | PE-R3 |
| TC-1.7-09 | I | `cl` exists; `ic` adds `outsider` as `COMMS_LEAD` | `409 COMMS_LEAD_TAKEN` | PE-R2, OQ-5 |
| TC-1.7-10 | I | Order: `resp` adds `inactive` / `ic` adds `inactive` to `closedInc` / `resp` adds unknown user | `403` / `409 INCIDENT_CLOSED` / `404 NOT_FOUND` | C1, plan §4.6 |
| TC-1.7-11 | I | `ic` `DELETE /participants/<resp id>` | `204`; row gone; `PARTICIPANT_REMOVED { user: resp, role: RESPONDER }`; `participant.removed` | UC-6 |
| TC-1.7-12 | I | `ic` removes `gone` (deactivated) | `204` | P9 |
| TC-1.7-13 | I | `ic` removes `outsider` | `404 PARTICIPANT_NOT_FOUND` | UC-6 |
| TC-1.7-14 | I | `resp` removes `obs`; `admin` removes `obs` | `403` each | PE-R7 |
| TC-1.7-15 | I | `ic` removes `resp` on `closedInc` | `409 INCIDENT_CLOSED` | PE-R5 |
| TC-1.7-16 | I | `ic` `DELETE /participants/<ic id>` | Self path → `409 COMMANDER_MUST_HAND_OFF` | PE-R8, P10 |

### T-1.8 Change role (UC-3, UC-4)

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.8-01 | I | `ic` `PATCH /participants/<resp id>` `{ role: COMMS_LEAD }` (none held) | `200`, role `COMMS_LEAD`, `roleSince` updated; `PARTICIPANT_ROLE_CHANGED { user: resp, from: RESPONDER, to: COMMS_LEAD }`; `participant.role-changed { userId, from, to }` | PPL-2, PPL-5, UC-3 |
| TC-1.8-02 | I | `ic` sets `obs` to `OBSERVER` | `200`, `roleSince` unchanged; no side effects | PE-R15 |
| TC-1.8-03 | I | `{ role: COMMANDER }` | `400 VALIDATION_ERROR` | UC-3 |
| TC-1.8-04 | I | Target `outsider` | `404 PARTICIPANT_NOT_FOUND` | UC-3 |
| TC-1.8-05 | I | `obs` changes `resp`; `admin` changes `resp` | `403` each | PE-R7 |
| TC-1.8-06 | I | `ic` `PATCH /participants/<ic id>` with `RESPONDER` / with `COMMS_LEAD` | `409 COMMANDER_MUST_HAND_OFF` each | PE-R8, P8 |
| TC-1.8-07 | I | `ic` sets `gone` to `OBSERVER` | `409 USER_INACTIVE` | PE-R11 |
| TC-1.8-08 | I | `cl` exists; `ic` sets `resp` to `COMMS_LEAD` | `409 COMMS_LEAD_TAKEN` | PE-R2 |
| TC-1.8-09 | I | `ic` changes `resp` on `closedInc` | `409 INCIDENT_CLOSED` | PE-R5 |
| TC-1.8-10 | I | `resp` sets self to `OBSERVER`; `obs` sets self to `RESPONDER` | `200` each; entry `actorId` = self | PE-R12, UC-4 |
| TC-1.8-11 | I | `cl` sets self to `RESPONDER`; then `ic` sets `resp2` to `COMMS_LEAD` | `200`; `200` (slot freed) | PE-R12 |
| TC-1.8-12 | I | `resp` sets self to `COMMS_LEAD` | `403 FORBIDDEN` | PE-R12 |
| TC-1.8-13 | I | `outsider` `PATCH /participants/<outsider id>` | `404 PARTICIPANT_NOT_FOUND` | UC-4 |
| TC-1.8-14 | I | Order: `obs` patches `outsider` (non-participant) | `404` before `403` | C1 |

### T-1.9 Handoff and Admin reassign (UC-7)

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.9-01 | I | `ic` `POST /commander` `{ userId: resp }` | `200 { commander: resp as COMMANDER, formerCommander: ic as RESPONDER }`; both `roleSince` updated; exactly one `COMMANDER` row; `COMMANDER_CHANGED { from: ic, to: resp, formerCommanderRole: RESPONDER }`, `actorId = ic`; only event `participant.commander-changed { fromUserId, toUserId, formerCommanderRole }`; no `PARTICIPANT_ROLE_CHANGED` entries or events | PPL-3, PPL-5, PE-R9, PE-R13 |
| TC-1.9-02 | I | Same with `formerCommanderRole: OBSERVER` | `ic` becomes `OBSERVER` | OQ-2 |
| TC-1.9-03 | I | `cl` exists; `ic` hands off to `cl` with `formerCommanderRole: COMMS_LEAD` | `200`; `cl` is IC, `ic` is Comms Lead; one of each | PE-R9 |
| TC-1.9-04 | I | `cl` exists; `ic` hands off to `resp` with `formerCommanderRole: COMMS_LEAD` | `409 COMMS_LEAD_TAKEN`; no side effects | PE-R9 |
| TC-1.9-05 | I | `formerCommanderRole: COMMANDER` | `400 VALIDATION_ERROR` | UC-7 |
| TC-1.9-06 | I | `ic` hands off to `outsider` / to unknown id | `404 PARTICIPANT_NOT_FOUND` / `404 NOT_FOUND` | UC-7, P9 |
| TC-1.9-07 | I | Caller `resp`; caller `outsider` | `403` each | PE-R9 |
| TC-1.9-08 | I | `ic` hands off on `closedInc` | `409 INCIDENT_CLOSED` | PE-R5 |
| TC-1.9-09 | I | `ic` hands off to `gone` | `409 USER_INACTIVE` | PE-R11 |
| TC-1.9-10 | I | `ic` hands off to self | `409 ALREADY_COMMANDER` | UC-7 |
| TC-1.9-11 | I | `admin` reassigns `inc` to `resp` | `200`; `COMMANDER_CHANGED` with `actorId = admin` ≠ `from.id = ic`; no `PARTICIPANT_ADDED` | PPL-7, PE-R10, P2 |
| TC-1.9-12 | I | `admin` reassigns `inc` to `outsider` | `200`; `outsider` row with `addedBy = admin`; entries in order `PARTICIPANT_ADDED { user: outsider, role: COMMANDER }`, `COMMANDER_CHANGED`; one event only (`participant.commander-changed`) | PE-R10, UC-7 |
| TC-1.9-13 | I | `admin` reassigns `inc` to self (not a participant) | `200`; `admin` is IC | PE-R10 |
| TC-1.9-14 | I | `admin` reassigns to `ic` / to `inactive` / on `closedInc` | `409 ALREADY_COMMANDER` / `409 USER_INACTIVE` / `409 INCIDENT_CLOSED` | PE-R10, PE-R11, PE-R5 |
| TC-1.9-15 | I | An Admin who is IC hands off to `outsider` | `404 PARTICIPANT_NOT_FOUND` (IC path) | UC-7 |
| TC-1.9-16 | I | `ic` hands off on `resolvedInc` | `200` | OQ-4 |
| TC-1.9-17 | I | After TC-1.9-01: `GET /incidents/inc` and `GET /incidents` | `commander` = `resp` in both | INC-8 |
| TC-1.9-18 | I | After TC-1.9-01: old `ic` leaves | `204` | PPL-4 |
| TC-1.9-19 | I | After TC-1.9-01: `users.updated_at` of `resp` | Changed | P3 |
| TC-1.9-20 | I | After TC-1.9-01: `GET /incidents/inc/timeline` | `COMMANDER_CHANGED` entry present with `{ from, to, formerCommanderRole }` and no `byAdmin` | TL-1, P2 |

### T-1.10 Concurrency

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.10-01 | R | `ic` sends two handoffs at once (to `resp`, to `obs`) | One `200`, one `403 FORBIDDEN`; one `COMMANDER`; one `COMMANDER_CHANGED` | PE-R14, UC-7 |
| TC-1.10-02 | R | `ic` hands off to `resp` while `admin` reassigns to `obs` | Both `200` in commit order; one `COMMANDER`; two `COMMANDER_CHANGED` entries | PE-R14, UC-7 |
| TC-1.10-03 | R | `ic` adds `outsider` as `COMMS_LEAD` and sets `resp` to `COMMS_LEAD` at once (none held) | One success, one `409 COMMS_LEAD_TAKEN`; one `COMMS_LEAD` | PE-R2, PE-R14 |
| TC-1.10-04 | R | `outsider` sends two joins at once | One `201`, one `409 ALREADY_PARTICIPANT` | PE-R3 |
| TC-1.10-05 | R | `outsider` joins while `ic` closes `inc` | Either join `201` then Close succeeds, or Close first and join `409 INCIDENT_CLOSED`; never a join committed after Close | PE-R5 |
| TC-1.10-06 | R | Handoff to `resp` races deactivation of `resp`, both orders (reuses TC-E.3-04 – 07 through the HTTP endpoints) | Never an inactive `COMMANDER`; loser gets `409 USER_IS_COMMANDER` or `409 USER_INACTIVE` | PE-R18 |
| TC-1.10-07 | R | 50 random people requests on `inc` from 6 users in parallel | After all: exactly one `COMMANDER`, ≤ 1 `COMMS_LEAD`; timeline people entries = successful writes (+1 per Admin add); events = successful writes | PE-R1, PE-R2, PE-R13 |
| TC-1.10-08 | R | Each race test 20 runs in a row | All pass | Task T-1.10 |
| TC-1.10-09 | M | Coverage report | ≥ 80% lines on `src/modules/people/**` | NFR-5 |

### T-1.11 Seed

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.11-01 | I | Run seed on an empty DB | Each sample open incident has 1 IC, ≤ 1 Comms Lead, ≥ 1 Responder; matching people timeline entries exist | NFR-7 |
| TC-1.11-02 | I | Run seed twice | Same participant rows and entries as after one run | NFR-7 |

---

## Phase 2 — People Frontend

### T-2.1 API, hooks, helpers

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | C | `groupParticipants` with mixed roles | Groups in `ROLE_ORDER`; Responders and Observers carry counts; empty groups marked "None" | PPL-6 |
| TC-2.1-02 | C | `useParticipants('inc')` | Calls `GET …/participants?pageSize=100`; key `['incidents','detail','inc','participants']` | C6, UC-8 |
| TC-2.1-03 | C | Join / leave / add / change role / remove succeed | Each invalidates `['incidents','detail',id,'participants']` only | Plan §5.3 |
| TC-2.1-04 | C | Handoff succeeds | Invalidates participants key, `['incidents','detail',id]` and `['incidents','list']` prefix | Plan §5.3 |
| TC-2.1-05 | C | `errorMessages` for every code in spec §7.2 and `INCIDENT_CLOSED` | Each has a plain message; `COMMS_LEAD_TAKEN` → "This incident already has a Comms Lead. Change their role first." | Spec §8 |
| TC-2.1-06 | C | Mutation fails with `CONCURRENT_UPDATE` | Message shown and participants refetched | P11 |

### T-2.2 Panel

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.2-01 | C | Render with IC, Comms Lead, 2 Responders, no Observers | Headings Commander, Comms Lead, Responders (2), Observers (0) "None" | PPL-6 |
| TC-2.2-02 | C | Participant with `isActive: false` | "deactivated" badge | P9 |
| TC-2.2-03 | C | `roleSince` `2026-12-03T10:00:00Z`, browser TZ `Asia/Kolkata` | "since" shows 15:30 local | NFR-6 |
| TC-2.2-04 | C | Incident `CLOSED`, viewer is IC | No buttons or menus anywhere in the panel | PE-R5 |
| TC-2.2-05 | C | Width 768 px | Panel readable without horizontal scroll | NFR-4 |

### T-2.3 Self controls

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.3-01 | C | Viewer not a participant, open incident | "Join" with Responder and Observer choices; no Leave | PPL-1 |
| TC-2.3-02 | C | Join as Observer succeeds | Mutation called with `OBSERVER`; list refetched | UC-1 |
| TC-2.3-03 | C | Join fails `ALREADY_PARTICIPANT` | Matching message | UC-1 |
| TC-2.3-04 | C | Viewer Responder | "Switch to Observer" and "Leave" | UC-4, UC-5 |
| TC-2.3-05 | C | Viewer Comms Lead | "Step down" (to Responder or Observer) and "Leave" | PE-R12 |
| TC-2.3-06 | C | Viewer IC | Leave disabled with hint "Hand off command first"; no switch control | PE-R8 |

### T-2.4 IC controls

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.4-01 | C | Viewer IC / Responder / Admin not IC | "Add person" and row menus shown / hidden / hidden | PE-R7 |
| TC-2.4-02 | C | Add dialog | Role options Comms Lead, Responder, Observer (no Commander); Comms Lead disabled when held | UC-2, OQ-5 |
| TC-2.4-03 | C | Add dialog user picker types "ali" | Queries `['users','ali']` | C6 |
| TC-2.4-04 | C | Add fails `USER_INACTIVE` / `ALREADY_PARTICIPANT` | Matching messages, dialog stays open | UC-2 |
| TC-2.4-05 | C | Row menu on the IC's own row | No Change role / Remove items | PE-R8 |
| TC-2.4-06 | C | Remove with confirm | Mutation called; row disappears after refetch | UC-6 |

### T-2.5 Handoff and reassign

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.5-01 | C | IC opens Hand off | Picker lists participants except the IC; own role defaults to Responder; options Responder, Observer, Comms Lead | UC-7, OQ-2 |
| TC-2.5-02 | C | Comms Lead held by someone else / target is the Comms Lead | Comms Lead option disabled / enabled | PE-R9 |
| TC-2.5-03 | C | Admin not IC | "Reassign Commander" shown; picker searches all active users; Hand off hidden | PPL-7, PE-R10 |
| TC-2.5-04 | C | Admin who is IC | Hand off shown, Reassign hidden | UC-7 |
| TC-2.5-05 | C | Member not IC | Neither shown | PE-R9 |
| TC-2.5-06 | C | Handoff succeeds | Detail and list keys invalidated (header IC updates) | INC-8 |

### T-2.6 End-to-end

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.6-01 | E | Alice declares → Bob joins as Responder → Alice adds Carol as Comms Lead → Alice hands off to Bob (stays Responder) → Alice leaves | Panel and header show Bob as IC, Carol Comms Lead; timeline lists joined, added, commander changed, left in order | PPL-1 – PPL-5, TL-1 |
| TC-2.6-02 | E | Admin (not participant) reassigns IC of Bob's incident to Admin | Admin shown as IC; timeline shows added + commander changed | PPL-7 |
| TC-2.6-03 | E | Closed incident page | People panel read-only | §8 rule 7 |
| TC-2.6-04 | E | Bob is IC; Admin tries to deactivate Bob on the users page | "User is Incident Commander" message with incident number link | AU-R15 |

### T-2.7 Wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.7-01 | M | `npm run lint`, `npm test`, `npm run test:e2e` on a clean stack | All green, coverage gate met | NFR-5 |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| PPL-1 | TC-1.6-01 – 08, TC-2.3-01 – 03, TC-2.6-01 |
| PPL-2 | TC-1.7-*, TC-1.8-*, TC-2.4-*, TC-2.6-01 |
| PPL-3 / PE-R1 / §8 rule 1 | TC-E.1-03, TC-1.3-15 – 21, TC-1.9-01 – 10, TC-1.10-01, 02, 07, TC-2.5-01 |
| PPL-4 / PE-R8 | TC-1.6-09 – 15, TC-1.9-18, TC-2.3-06 |
| PPL-5 / PE-R13 / NFR-2 | TC-1.4-01 – 05, every success case in T-1.6 – T-1.9, TC-1.10-07 |
| PPL-6 / PE-R16 | TC-1.5-*, TC-2.1-01, TC-2.2-01 |
| PPL-7 / PE-R10 | TC-1.9-11 – 15, TC-2.5-03, TC-2.6-02 |
| PE-R2 | TC-1.1-02, TC-1.3-04, 12, TC-1.7-09, TC-1.8-08, TC-1.10-03 |
| PE-R5 / §8 rule 7 | TC-1.6-05, 13, TC-1.7-06, 15, TC-1.8-09, TC-1.9-08, TC-1.10-05, TC-2.2-04 |
| PE-R11 | TC-E.3-02, TC-1.7-07, TC-1.8-07, TC-1.9-09, 14 |
| PE-R12 | TC-1.8-10 – 12 |
| PE-R14 | TC-1.4-03, TC-1.10-* |
| PE-R15 | TC-1.8-02 |
| PE-R17 / NFR-1 | TC-E.2-04 – 07 |
| PE-R18 / AU-R15 | TC-E.3-04 – 07, TC-E.4-04, TC-E.5-01, TC-1.10-06, TC-2.6-04 |
| INC-2 / PE-R4 | TC-E.4-* |
| INC-8 | TC-E.2-09 – 11, TC-1.9-17, TC-2.5-06 |
| C1 check order | TC-1.6-07, 13, TC-1.7-10, TC-1.8-14, TC-1.4-04 |
| NFR-5 | TC-1.3-22, TC-1.10-09 |

## Next Step

**Gate:** human approval of this `testcases.md`. Then implementation, starting with T-E.1 inside the `incidents` build.
