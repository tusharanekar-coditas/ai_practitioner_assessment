# modules/realtime/testcases.md — Live Updates: Test Cases

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 2 (Construction), step 4 of 4
Derived from: [`spec.md`](./spec.md) and [`tasks.md`](./tasks.md) (both approved). Written **before** any code, so tests check the requirements, not the implementation.

---

## Conventions

- **ID:** `TC-<task>-<nn>`, e.g. `TC-2.2-03` belongs to task T-2.2. A task is done only when all its cases pass.
- **Level:** `U` unit (Vitest) · `T` type-level (`vitest --typecheck`) · `D` DB-backed unit (Vitest + test DB) · `R` real-time integration (Vitest + real HTTP server + `socket.io-client` + test DB) · `P` performance script · `C` web component/hook (Vitest + React Testing Library) · `E` end-to-end (Playwright)
- **Covers:** requirement (`RT-n`, `NFR-n`), rule (`RT-Rn`), use case (`UC-n`), event (`En`) or decision (`Rn`, `Pn`) from `spec.md` / `plan.md`.
- Server time-based cases use the injected clock and `runSessionSweep()`. Client timers use Vitest fake timers. No real waiting except the explicit delivery windows below.
- "Receives `X` within 1 s" uses `waitForEvent(socket, 'X', 1000)`. "Receives nothing" uses `expectNoEvent(socket, name, 300)` after the triggering action has returned.
- "Ack `X`" means `{ ok: false, error: { code: 'X', message } }`. "Ack ok" means `{ ok: true }`.
- Default fixtures: `alice`, `bob` (active Members, password changed), `admin` (active Admin), `fresh` (Member with `mustChangePassword = true`), `inactive` (deactivated Member). Incidents `incX` and `incY` (open), `incClosed` (`CLOSED`). `U1` is a random UUID that matches no incident.
- `sockA` / `sockB`: a socket connected as `alice` / `bob` with `connectAs`, `Origin: WEB_ORIGIN`.

---

## Phase 1 — Contract and Socket Auth

### T-1.1 Shared realtime types and schemas

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.1-01 | U | `incidentRoom('abc')`, `INCIDENTS_ROOM` | `'incident:abc'`, `'incidents'` | Spec §4.1 |
| TC-1.1-02 | U | `incidentRoomRequestSchema` with a valid UUID | Accepted | Spec §7.1 |
| TC-1.1-03 | U | Same with `'42'`, `''`, missing `incidentId`, `incidentId: 5`, `null` payload | Each rejected | Spec §7.1, RT-R5 |
| TC-1.1-04 | U | Same with an extra key `{ incidentId, room: 'user:1' }` | Rejected (strict) | RT-R4 |
| TC-1.1-05 | U | `CLIENT_EVENTS` | Exactly `['incident:join', 'incident:leave']` | RT-R3 |
| TC-1.1-06 | T | `ServerToClientEvents` keys | Exactly the ten events of spec §7.2 | Spec §7.2 |

### T-1.2 Domain event catalog check

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.2-01 | U | `REALTIME_DOMAIN_EVENTS` | The 18 names of spec §5.1 (E16 counts three), no duplicates | Spec §5.1 |
| TC-1.2-02 | T | Each name is a key of `DomainEvents` | Type check passes | C5 |
| TC-1.2-03 | T | Each incident-scoped payload type has `incidentId: string`, `actorId: string`, `occurredAt: string` plus its spec §5.1 extra fields | Type check passes | C5, spec §5.1 |
| TC-1.2-04 | T | `user.deactivated` payload has `userId: string` | Type check passes | E17 |

### T-1.3 Pure domain event mapper

One case per catalog row. Input: a full domain payload with `incidentId = X`, `actorId = A`, `occurredAt = T`, plus an extra field `secret: 'free text'` that must never appear in the output.

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.3-01 | U | `incident.declared` | One emission `incident:created`, rooms `['incidents']`, envelope `{ incidentId: X, entity: 'incident', occurredAt: T, data: { id: X, number, severity, status, actorId: A } }` | E1, RT-2 |
| TC-1.3-02 | U | `incident.severity-changed` | One `incident:updated`, rooms `['incidents', 'incident:X']`, `data.changes = ['severity']`, `number`, `severity`, `status` set | E2 |
| TC-1.3-03 | U | `incident.status-changed` | Same with `changes = ['status']` | E3 |
| TC-1.3-04 | U | `incident.details-updated` with `fields: ['title', 'services']` | `incident:updated`, `changes = ['title', 'services']`, both rooms | E4 |
| TC-1.3-05 | U | `participant.joined` / `added` / `left` / `removed` with `role: RESPONDER` | `participant:changed` to `['incident:X']`, `change` = `JOINED` / `ADDED` / `LEFT` / `REMOVED`, `role: RESPONDER`, `previousRole: null` | E5, E6, E8, E9 |
| TC-1.3-06 | U | `participant.role-changed` `from: OBSERVER, to: RESPONDER` | `change: 'ROLE_CHANGED'`, `role: RESPONDER`, `previousRole: OBSERVER` | E7 |
| TC-1.3-07 | U | `participant.commander-changed` `fromUserId: U1, toUserId: U2, formerCommanderRole: RESPONDER` | Exactly two emissions: `participant:changed` to `['incident:X']` with `userId: U2, change: 'COMMANDER_CHANGED', role: COMMANDER, previousRole: null, formerCommanderId: U1, formerCommanderRole: RESPONDER`; and `incident:updated` to `['incidents', 'incident:X']` with `changes: ['commander']` and no `number`/`severity`/`status` keys | E10, RT-R16 |
| TC-1.3-08 | U | `action.created` / `action.updated` (`fields: ['status']`) | `action:created` / `action:updated` to `['incident:X']` with `actionId, ownerId, type, status` (+ `fields` on update) | E11, E12 |
| TC-1.3-09 | U | `stakeholder-update.created` | `stakeholder-update:created` to `['incident:X', 'incidents']`, `data { updateId, severity, status, actorId }` | E13 |
| TC-1.3-10 | U | `timeline.entry-created` / `timeline.entry-edited` | `timeline:created` / `timeline:updated` to `['incident:X']`, `data { entryId, type, actorId }` | E14, E15 |
| TC-1.3-11 | U | `postmortem.created`, `postmortem.updated`, `postmortem.status-changed` | Each: one `postmortem:updated` to `['incident:X']`, `data { postmortemId, status, version, actorId }` | E16 |
| TC-1.3-12 | U | Every case above | No output object contains the key `secret` or any key outside spec §5.2 | RT-R8 |
| TC-1.3-13 | U | `user.deactivated`, `user.created`, `foo.bar` | `[]` each | E17, spec §5.1 notes |
| TC-1.3-14 | U | `incident.status-changed` without `incidentId` | `[]` | Plan §3.3 |
| TC-1.3-15 | U | Same input twice | Equal output (pure, no clock) | RT-R7 |

### T-1.4 `authenticateSocket`

Cookies come from a real `loginAs(user)` unless stated.

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.4-01 | D | Cookie of `alice` | `{ ok: true, userId: alice.id, sid }` with the session's `sid` | RT-R1 |
| TC-1.4-02 | D | No `cookie` header; header without `im.sid` | `UNAUTHENTICATED` each | RT-R1 |
| TC-1.4-03 | D | `im.sid` with a changed signature; unsigned value; value signed with another secret | `UNAUTHENTICATED` each | RT-R1 |
| TC-1.4-04 | D | Valid cookie, session row deleted (logout) | `UNAUTHENTICATED` | RT-R1, UC-1 |
| TC-1.4-05 | D | Valid cookie, clock moved past `expiresAt` | `UNAUTHENTICATED` | A2, UC-1 |
| TC-1.4-06 | D | Valid cookie of a user deactivated directly in the DB (sessions kept) | `UNAUTHENTICATED` | AU-R1 |
| TC-1.4-07 | D | Cookie of `fresh` | `PASSWORD_CHANGE_REQUIRED` | AU-R6 |
| TC-1.4-08 | D | Successful call | Session row's `expiresAt` and `data` unchanged; no `Set-Cookie` produced | RT-R15 |

### T-1.5 `sessionChecker.findInvalid`

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-1.5-01 | D | `[]` | `[]`; no DB query (query spy count 0) | Plan §3.4 |
| TC-1.5-02 | D | One valid `{ sid, userId }` | `[]` | RT-R13 |
| TC-1.5-03 | D | Session deleted / expired (clock) / user inactive / user `mustChangePassword` | `[sid]` each | RT-R13 |
| TC-1.5-04 | D | Valid `sid` paired with another user's `userId` | `[sid]` | RT-R13 |
| TC-1.5-05 | D | Batch of 5: 3 valid, 2 invalid | Exactly the 2 invalid `sid`s; one DB query | RT-R13 |

---

## Phase 2 — Gateway

### T-2.1 Gateway shell and handshake

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.1-01 | R | `connectAs(alice)` | `connect` fires; server-side socket is in rooms `incidents` and `user:<alice.id>` and nothing else besides its own ID | UC-1, RT-R4 |
| TC-2.1-02 | R | Connect with no cookie | `connect_error`, `err.message === 'UNAUTHENTICATED'`, `err.data.code === 'UNAUTHENTICATED'`; no `connect` | UC-1, RT-R1 |
| TC-2.1-03 | R | Connect with a forged cookie / cookie of a logged-out session / expired session (clock) | `connect_error` `UNAUTHENTICATED` each | UC-1 |
| TC-2.1-04 | R | Connect as `fresh` | `connect_error` `PASSWORD_CHANGE_REQUIRED` | UC-1, AU-R6 |
| TC-2.1-05 | R | `alice`'s cookie with `Origin: https://evil.example`, polling transport | Refused: HTTP 403 on the polling request or `connect_error` `FORBIDDEN`; no `connect` | UC-1, RT-R2 |
| TC-2.1-06 | R | Same with `transports: ['websocket']` | Upgrade refused; no `connect` | RT-R2 |
| TC-2.1-07 | R | `alice`'s cookie, no `Origin` header (Node client) | Connects | RT-R2 |
| TC-2.1-08 | R | Refused socket, then an `incident:declared` domain event | Refused client receives nothing | UC-1 |
| TC-2.1-09 | R | `alice` connected; read session row before and after 3 reconnects | `expiresAt` unchanged | RT-R15 |
| TC-2.1-10 | R | Client sends a 20 KB message | Server closes that connection; other sockets unaffected | Spec §7 |
| TC-2.1-11 | R | Logs captured during TC-2.1-01 – 05 | `realtime.connected` / `realtime.handshake-refused` lines present; no line contains the cookie value or `sid` | Spec §11 |
| TC-2.1-12 | R | `gateway.close()` | All sockets disconnected; HTTP server can close; no open handles | Plan §4.2 |

### T-2.2 Join, leave and ignored client events

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.2-01 | R | `sockA` joins `incX` | Ack ok; server socket in `incident:<incX>` | UC-3, RT-R5 |
| TC-2.2-02 | R | `sockA` joins `incX` twice | Ack ok both times; room set size 1 | UC-3 |
| TC-2.2-03 | R | `sockA` (not a participant of `incX`) joins `incX` | Ack ok (any logged-in user) | OQ-1, C2 |
| TC-2.2-04 | R | Join `incClosed` | Ack ok | UC-3 |
| TC-2.2-05 | R | Join `U1` | Ack `NOT_FOUND`; not in room | UC-3 |
| TC-2.2-06 | R | Join `{ incidentId: 'abc' }`, `{}`, `'incX'` string payload | Ack `VALIDATION_ERROR` each | UC-3, RT-R5 |
| TC-2.2-07 | R | Join 10 incidents, then an 11th | First 10 ack ok; 11th ack `TOO_MANY_ROOMS` | RT-R6 |
| TC-2.2-08 | R | 12 joins of different incidents sent in parallel | Exactly 10 ack ok, 2 ack `TOO_MANY_ROOMS`; room set size 10 | RT-R6, plan §4.4 |
| TC-2.2-09 | R | At 10 rooms, join one already joined | Ack ok | P6 |
| TC-2.2-10 | R | `alice`'s session deleted in DB, then `sockA` joins `incX` | Ack `UNAUTHENTICATED`, then `session:ended { reason: 'SESSION_ENDED' }`, then disconnect | UC-6, RT-R5 |
| TC-2.2-11 | R | Order: join `U1` with a bad UUID **and** deleted session | Ack `VALIDATION_ERROR` (validation first) | P6, C1 |
| TC-2.2-12 | R | `sockA` leaves `incX` after joining; then a domain event for `incX` detail (`timeline.entry-created`) | Ack ok; `sockA` receives nothing | UC-3 |
| TC-2.2-13 | R | Leave a room never joined | Ack ok | Spec §7.1 |
| TC-2.2-14 | R | Leave with bad payload | Ack `VALIDATION_ERROR` | Spec §7.1 |
| TC-2.2-15 | R | After leaving `incX`, `incident.status-changed` for `incX` | `sockA` still receives `incident:updated` (via `incidents`) | UC-3 |
| TC-2.2-16 | R | `sockA` emits `incident:updated`, `join`, `incidents:leave`, `incident:join` without ack | No state change; no ack; `sockA` stays connected; one `warn` line per event with `userId` and event name | UC-7, RT-R3, P7 |
| TC-2.2-17 | R | `sockA` emits `incidents:leave`, then `incident.declared` happens | `sockA` still receives `incident:created` (still in `incidents`) | UC-7, RT-R4 |
| TC-2.2-18 | R | `sockA` joins `{ incidentId: 'user:<bob.id>' }` | Ack `VALIDATION_ERROR`; `sockA` not in `user:<bob.id>` | UC-7, RT-R4 |
| TC-2.2-19 | R | Two sockets of `alice` (two tabs) join `incX` | Each acks ok; each is in the room | UC-3 |
| TC-2.2-20 | R | `incidentService.canView` stub throws | No ack within 1 s; `error` log line; socket stays connected | Plan §4.4 |

### T-2.3 Domain event fan-out

Setup: `sockList` (joined no incident), `sockX` (joined `incX`), `sockY` (joined `incY`), `sockActor` (the actor's own socket, joined `incX`). Domain events emitted directly on the bus.

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.3-01 | R | `incident.declared` | `sockList`, `sockX`, `sockY` each receive `incident:created` once within 1 s | RT-2, UC-2 |
| TC-2.3-02 | R | `incident.severity-changed` for `incX` | `sockX` receives `incident:updated` **once** (in both rooms); `sockList`, `sockY` receive it once (list level) | RT-1, RT-2, spec §7.2 |
| TC-2.3-03 | R | `timeline.entry-created` for `incX` | `sockX` receives `timeline:created`; `sockList` and `sockY` receive nothing | RT-1, UC-4 |
| TC-2.3-04 | R | `participant.added`, `action.created`, `postmortem.updated` for `incX` | Only `sockX` and `sockActor` receive them | RT-1, UC-4 |
| TC-2.3-05 | R | `stakeholder-update.created` for `incX` | `sockX` once; `sockList` once | E13, UC-2 |
| TC-2.3-06 | R | `participant.commander-changed` for `incX` | `sockX` receives `participant:changed` and `incident:updated`; `sockList` receives only `incident:updated` | E10 |
| TC-2.3-07 | R | Event caused by `alice` | `alice`'s own socket in `incX` receives it | RT-R9 |
| TC-2.3-08 | R | Received envelope | Has exactly `incidentId`, `entity`, `data`, `occurredAt`; `occurredAt` equals the domain event's | Spec §4.2 |
| TC-2.3-09 | R | Mapper forced to throw (spy) on one event | `eventBus.emit` returns normally; `realtime.fan-out-failed` logged; the next event still delivered | RT-R11 |
| TC-2.3-10 | R | Unknown domain event `user.created` | No socket receives anything; no error log | Spec §5.1 notes |
| TC-2.3-11 | R | Transaction that queues `incident.status-changed` then rolls back | No socket receives anything | RT-R7, R5 |
| TC-2.3-12 | R | `gateway.close()`, then emit `incident.declared` | No handler runs (bus listener count back to the pre-gateway value) | Plan §4.5 |

### T-2.4 Session end: deactivation and sweep

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.4-01 | R | `bob` has 2 sockets; `admin` calls `POST /users/:bob/deactivate` | Both receive `session:ended { reason: 'USER_DEACTIVATED' }` then disconnect, within 1 s of the `200` | RT-R12, UC-6, AU-R12 |
| TC-2.4-02 | R | Same | `sockA` (alice) stays connected and keeps receiving events | RT-R12 |
| TC-2.4-03 | R | After TC-2.4-01, `bob`'s client | Does not reconnect on its own (`socket.active === false`) | Spec §7.5 |
| TC-2.4-04 | R | `alice` has tabs T1, T2 (two sessions); T1 logs out over REST; `runSessionSweep()` | T1's socket (if still open) and only sockets of the deleted session get `session:ended { reason: 'SESSION_ENDED' }` and disconnect; T2 stays | RT-R13, UC-6 |
| TC-2.4-05 | R | `admin` resets `bob`'s password; `runSessionSweep()` | All of `bob`'s sockets get `SESSION_ENDED` and disconnect | RT-R13, UC-6 |
| TC-2.4-06 | R | `bob` changes password on device D1; socket on device D2; `runSessionSweep()` | D2 socket ended; D1 session (regenerated `sid`) is valid for a new socket | RT-R13, R9 |
| TC-2.4-07 | R | Clock moved past `alice`'s `expiresAt`; `runSessionSweep()` | `alice`'s socket ended with `SESSION_ENDED` | RT-R13, A2 |
| TC-2.4-08 | R | All sessions valid; `runSessionSweep()` | No socket disconnected; one `findInvalid` call | RT-R13 |
| TC-2.4-09 | R | 20 sockets across 5 users; `runSessionSweep()` | `findInvalid` called once with 20 distinct `sid` entries or fewer (deduplicated) | RT-R13 |
| TC-2.4-10 | R | `findInvalid` throws once | `realtime.sweep-failed` logged; no socket disconnected; next sweep works | Plan §4.6 |
| TC-2.4-11 | R | Two `runSessionSweep()` calls at the same time | `findInvalid` called once | Plan §4.6 |
| TC-2.4-12 | U | Gateway created with `sweepIntervalMs: 50` and a spy, fake timers advanced 160 ms | Sweep ran 3 times; after `close()`, no further runs | Plan §4.6 |
| TC-2.4-13 | R | Disconnected socket, then events for its rooms | Receives nothing | UC-6 |

### T-2.5 Catalog conformance through the REST API

Each case: `sockList` (only `incidents`) and `sockX` (joined the incident) connected as `bob`; the action is done over REST as `alice` with the needed role. Expected event is checked for name, rooms (which socket got it) and that `data` keys equal spec §5.2.

| ID | Lvl | REST action | Expected socket events | Covers |
|----|-----|-------------|------------------------|--------|
| TC-2.5-01 | R | Declare incident | `incident:created` on `sockList` | E1, RT-2 |
| TC-2.5-02 | R | Change severity | `incident:updated` (`severity`) on both; `timeline:created` on `sockX` only | E2, E14 |
| TC-2.5-03 | R | Change status | `incident:updated` (`status`) on both; `timeline:created` on `sockX` | E3, E14 |
| TC-2.5-04 | R | Edit title and services | `incident:updated` with `changes` containing `title`, `services` on both | E4 |
| TC-2.5-05 | R | Bob joins incident as participant | `participant:changed` `JOINED` on `sockX` | E5 |
| TC-2.5-06 | R | IC adds a participant | `participant:changed` `ADDED` | E6 |
| TC-2.5-07 | R | IC changes a participant's role | `participant:changed` `ROLE_CHANGED` with `previousRole` | E7 |
| TC-2.5-08 | R | Participant leaves; IC removes another | `LEFT`; `REMOVED` | E8, E9 |
| TC-2.5-09 | R | IC handoff | `participant:changed` `COMMANDER_CHANGED` and `incident:updated` (`commander`) on `sockX`; `incident:updated` on `sockList`; **no** `ROLE_CHANGED` | E10 |
| TC-2.5-10 | R | Create action item; update its status | `action:created`; `action:updated` with `fields` containing `status` | E11, E12 |
| TC-2.5-11 | R | Post stakeholder update | `stakeholder-update:created` on both | E13, COM-3 |
| TC-2.5-12 | R | Add manual timeline note; edit it | `timeline:created`; `timeline:updated` on `sockX` only | E14, E15, TL-3 |
| TC-2.5-13 | R | Create postmortem; edit it; change its status | `postmortem:updated` three times on `sockX` | E16, OQ-5 |
| TC-2.5-14 | R | Every case above | No `data` value equals the incident title, note text, stakeholder message or any other free text written in the action | RT-R8 |
| TC-2.5-15 | R | A REST action rejected with `409` (e.g. bad status transition) | No socket receives anything | RT-R7 |
| TC-2.5-16 | R | Every case above | Each socket gets each listed event exactly once | RT-R16 |

### T-2.6 Delivery time check

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-2.6-01 | P | 50 sockets (10 users × 5) in `incidents` + `incident:X`; 200 domain events (mix of E2, E3, E14) emitted 20 ms apart | Every socket gets every event; p95 emit-to-receipt < 1000 ms; p50, p95, max printed | NFR-3, RT-R17, UC-8 |
| TC-2.6-02 | P | Same run | No `error` log lines; server RSS growth reported | NFR-3 |

---

## Phase 3 — Web Client

Fake socket: an `EventEmitter` exposing `connect`, `disconnect`, `timeout().emitWithAck`, `active`, and helpers to simulate server events and acks. `queryClient.invalidateQueries` is spied.

### T-3.1 Socket client and connection state

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.1-01 | U | `getSocket()` twice | Same instance; created with `withCredentials: true`, `autoConnect: false`, `path: '/socket.io'`, `reconnectionDelay: 1000`, `reconnectionDelayMax: 5000` | Spec §9.1, UC-5 |
| TC-3.1-02 | U | Import module | Socket not connected until `connectSocket()` | UC-1 |
| TC-3.1-03 | U | `connectSocket()` → `connect` | State `connecting` → `connected` | Spec §4.4 |
| TC-3.1-04 | U | `disconnect` reason `transport close` | State `reconnecting` | UC-5 |
| TC-3.1-05 | U | `disconnect` reason `io server disconnect` after `session:ended` | State `ended` | Spec §7.5 |
| TC-3.1-06 | U | `connect_error` with `data.code` `UNAUTHENTICATED` / `PASSWORD_CHANGE_REQUIRED` | State `ended` | UC-5, UC-1 |
| TC-3.1-07 | U | `connect_error` without `data` (network) | State stays `connecting` / `reconnecting` | UC-5 |
| TC-3.1-08 | U | `disconnectSocket()` | `socket.disconnect()` called; state `ended` | RT-R14 |
| TC-3.1-09 | U | `restartSocket()` | `disconnect()` then `connect()` called in that order | R9 |

### T-3.2 Invalidation map and batcher

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.2-01 | U | `invalidationsFor('incident:created', …)` | `['incidents','list']`, `['stakeholder-status']`, `['dashboard']`, none exact | RT-2, OQ-5 |
| TC-3.2-02 | U | `incident:updated` for `X` | The three above plus `['incidents','detail',X]` with `exact: true` | RT-1, RT-2 |
| TC-3.2-03 | U | `participant:changed` for `X` | `['incidents','detail',X,'participants']` and `['incidents','detail',X]` exact | RT-1 |
| TC-3.2-04 | U | `action:created`, `action:updated` | `['incidents','detail',X,'actions']` | RT-1 |
| TC-3.2-05 | U | `stakeholder-update:created` | `['incidents','detail',X,'stakeholder-updates']`, `['stakeholder-status']` | RT-1, RT-2 |
| TC-3.2-06 | U | `timeline:created`, `timeline:updated` | `['incidents','detail',X,'timeline']` | RT-1 |
| TC-3.2-07 | U | `postmortem:updated` | `['incidents','detail',X,'postmortem']`, `['postmortems','list']` | OQ-5 |
| TC-3.2-08 | U | `RECONNECT_KEYS` | `['incidents']`, `['stakeholder-status']`, `['dashboard']`, `['actions','mine']`, `['postmortems','list']` | RT-3 |
| TC-3.2-09 | U | Every event above | Never returns `['auth','me']`, `['users',…]`, `['services',…]`, `['actions','mine',…]` | Spec §9.2 |
| TC-3.2-10 | U | Batcher: same key 5 times within 100 ms | One `invalidateQueries` call for that key after 100 ms | Spec §9.2 |
| TC-3.2-11 | U | Batcher: same key with `exact: true` and `exact: false` | Two separate calls | P9 |
| TC-3.2-12 | U | Batcher: key at t=0 and again at t=150 ms | Two calls | Spec §9.2 |

### T-3.3 Realtime client: events, rooms, reconnect, session end

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.3-01 | C | Server sends `incident:updated` for `X`, timers advanced 100 ms | `invalidateQueries` called with the TC-3.2-02 keys | RT-1, RT-2 |
| TC-3.3-02 | C | Active query `['incidents','detail',X,'timeline']` with observer and inactive `['incidents','list',{…}]`; `timeline:created` then `incident:created` | Timeline query refetches; list query only marked stale | Spec §9.2 |
| TC-3.3-03 | C | `join(X)` | Emits `incident:join { incidentId: X }` with ack; `X` tracked | UC-3 |
| TC-3.3-04 | C | `join(X)` twice, `leave(X)` once | One `incident:join`; no `incident:leave` yet | P8 |
| TC-3.3-05 | C | Then `leave(X)` again | One `incident:leave { incidentId: X }`; `X` untracked | P8, UC-3 |
| TC-3.3-06 | C | Ack `NOT_FOUND` for `join(U1)` | `U1` untracked; no throw | UC-3 |
| TC-3.3-07 | C | No ack within 5 s | `X` untracked; no throw | Plan §4.4 |
| TC-3.3-08 | C | Tracked `X`, `Y`; `disconnect` (`transport close`), then `connect` | `incident:join` re-sent for `X` and `Y`; `RECONNECT_KEYS` invalidated once | UC-5, RT-3 |
| TC-3.3-09 | C | First `connect` | No rejoin, no reconnect invalidation | UC-5 |
| TC-3.3-10 | C | `session:ended { reason: 'USER_DEACTIVATED' }` | State `ended`; `['auth','me']` invalidated; no `connect()` call afterwards | UC-6, spec §7.5 |
| TC-3.3-11 | C | `connect_error` `UNAUTHENTICATED` during reconnect | State `ended`; `['auth','me']` invalidated | UC-5 |
| TC-3.3-12 | C | Unknown server event `foo:bar` | Ignored; no invalidation | Spec §5.1 notes |

### T-3.4 Provider, hooks, logout and password-change wiring

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.4-01 | C | `RealtimeProvider` while `useMe` is loading | `connectSocket` not called | UC-1 |
| TC-3.4-02 | C | `me` loaded, `mustChangePassword: false` | `connectSocket` called once | UC-1 |
| TC-3.4-03 | C | `me` loaded, `mustChangePassword: true` | Not called | UC-1, AU-R6 |
| TC-3.4-04 | C | Provider unmounts | `disconnectSocket` called | RT-R14 |
| TC-3.4-05 | C | Component with `useIncidentRoom(X)` mounts, then unmounts | `join(X)` then `leave(X)` | UC-3 |
| TC-3.4-06 | C | `useIncidentRoom` id changes `X` → `Y` | `leave(X)`, `join(Y)` | UC-3 |
| TC-3.4-07 | C | `useConnectionStatus` while state changes | Re-renders with each state | Spec §9.1 |
| TC-3.4-08 | C | `useLogout` success | `disconnectSocket` called **before** navigation to `/login` | RT-R14, UC-6 |
| TC-3.4-09 | C | `useChangePassword` success / failure | `restartSocket` called once / not called | R9 |
| TC-3.4-10 | C | Incident edit form open with typed, unsaved title; detail query refetches with a new title | Input keeps the typed value; after Cancel, the new title shows | UC-4 |
| TC-3.4-11 | C | Incident detail page renders | `useIncidentRoom` called with the route's incident id | Spec §9.1 |

### T-3.5 Connection banner

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-3.5-01 | C | State `reconnecting` for 2.9 s | No banner | OQ-4 |
| TC-3.5-02 | C | State `reconnecting` for 3 s | Banner "Live updates paused, reconnecting…" in an `aria-live="polite"` region | UC-5, OQ-4 |
| TC-3.5-03 | C | Banner shown, state becomes `connected` | Banner hidden | UC-5 |
| TC-3.5-04 | C | `reconnecting` 2 s → `connected` → `reconnecting` 2 s | No banner (timer restarts) | OQ-4 |
| TC-3.5-05 | C | State `connecting`, `connected`, `ended` for 10 s each | No banner | OQ-4 |

---

## Phase 4 — End-to-End

### T-4.1 End-to-end journeys

Two browser contexts on the seeded Docker stack: Alice (context A) and Bob (context B), both logged in. Timings measured from A's REST response (`page.waitForResponse`) to B's DOM change.

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.1-01 | E | B on incident list; A declares an incident | New incident appears in B's list within 1 s, no reload | RT-2, UC-2, Q8 |
| TC-4.1-02 | E | B on incident X; A changes severity, then status | B's header and timeline show both changes within 1 s each | RT-1, UC-4, NFR-3 |
| TC-4.1-03 | E | B on X; A adds Bob as Responder, creates an action, posts a stakeholder update, adds a note | Each appears in B's matching section within 1 s | RT-1, UC-4 |
| TC-4.1-04 | E | B on stakeholder status view; A changes X's status | B's view shows the new status within 1 s | RT-2, UC-2 |
| TC-4.1-05 | E | B on incident Y; A changes X's severity | B's page unchanged; no detail refetch for Y | UC-4 |
| TC-4.1-06 | E | B on X; B goes offline (`context.setOffline(true)`) for 5 s; A changes status meanwhile; B back online | Banner shown while offline (after 3 s); hidden after reconnect; new status visible within 5 s of reconnect, no reload | RT-3, UC-5 |
| TC-4.1-07 | E | Admin deactivates Bob while B is on X | B lands on `/login` within 2 s, no action by B | RT-4, UC-6 |
| TC-4.1-08 | E | B logs out; A changes X | B's (now login) page gets no socket frames (Playwright `websocket` events) | RT-R14, UC-6 |
| TC-4.1-09 | E | Bob changes his own password from the account page, then returns to X; A changes severity | B still updates live within 1 s | R9, UC-6 |
| TC-4.1-10 | E | Unauthenticated page opens `io('/socket.io')` via `page.evaluate` | `connect_error` `UNAUTHENTICATED` | RT-4, UC-1 |

### T-4.2 Module wrap-up

| ID | Lvl | Scenario | Expected | Covers |
|----|-----|----------|----------|--------|
| TC-4.2-01 | — | `npm run lint`, `npm test` (with coverage gate), `npm run test:perf -w apps/api`, `npm run test:e2e` | All green; coverage ≥ 80% on `apps/api/src/realtime/**` and `socket-auth.ts` | NFR-5 |
| TC-4.2-02 | — | Clean clone → `docker compose up` + seed → two browsers | Live updates work as in TC-4.1-02 | NFR-7 |

---

## Traceability

| Requirement / rule | Test cases |
|--------------------|------------|
| RT-1 (live detail) | TC-1.3-02 – 11, TC-2.2-01 – 04, TC-2.3-02 – 07, TC-2.5-02 – 13, TC-3.2-02 – 07, TC-3.3-01, TC-4.1-02, -03, -05 |
| RT-2 (live list / status view) | TC-1.3-01 – 04, -09, TC-2.3-01, -02, -05, TC-2.5-01 – 04, -11, TC-3.2-01, TC-4.1-01, -04 |
| RT-3 (reconnect + re-sync) | TC-3.1-04, -07, TC-3.2-08, TC-3.3-08, -09, TC-3.5-01 – 04, TC-4.1-06 |
| RT-4 / NFR-1 (auth only) | TC-1.4-01 – 07, TC-2.1-02 – 08, TC-2.2-10, TC-2.4-01 – 07, TC-3.3-10, -11, TC-4.1-07, -10 |
| NFR-3 (< 1 s, 50 users) | TC-2.6-01, -02, TC-3.2-10, TC-4.1-01 – 04 |
| RT-R2 (origin) | TC-2.1-05 – 07 |
| RT-R3 / RT-R4 (read-only, fixed rooms) | TC-1.1-04, -05, TC-2.1-01, TC-2.2-16 – 18 |
| RT-R6 (10 rooms) | TC-2.2-07 – 09 |
| RT-R7 (after commit, no state change) | TC-1.3-15, TC-2.3-11, TC-2.5-15 |
| RT-R8 (no free text) | TC-1.3-12, TC-2.5-14 |
| RT-R9 (actor's sockets too) | TC-2.3-07 |
| RT-R11 (gateway failure isolated) | TC-2.3-09, TC-2.4-10 |
| RT-R12 (deactivation) | TC-2.4-01 – 03, TC-4.1-07 |
| RT-R13 (sweep) | TC-1.5-01 – 05, TC-2.4-04 – 12 |
| RT-R14 (logout disconnect) | TC-3.1-08, TC-3.4-04, -08, TC-4.1-08 |
| RT-R15 (no session roll) | TC-1.4-08, TC-2.1-09 |
| RT-R16 (once per room) | TC-1.3-07, TC-2.3-02, TC-2.5-16 |
| RT-R17 (p95) | TC-2.6-01 |
| R9 (socket restart on password change) | TC-2.4-06, TC-3.1-09, TC-3.4-09, TC-4.1-09 |
| OQ-4 (banner) | TC-3.5-01 – 05 |
| OQ-5 (dashboard, postmortem live) | TC-2.5-13, TC-3.2-01, -07 |

Every use case UC-1 – UC-8 has at least one `R` case and, where it has UI, at least one `C` or `E` case.

## Findings While Writing Tests

No change to approved files.

1. **Origin refusal has two shapes.** `allowRequest` refuses at the HTTP level (403), before Socket.IO middleware runs, so the client may see a transport error instead of `connect_error` `FORBIDDEN`. Spec UC-1 already allows either; TC-2.1-05 accepts both.
2. **`TOO_MANY_ROOMS` under parallel joins** depends on checking the limit after the `await` in the join handler (plan §4.4 step 6). TC-2.2-08 guards this.

## Next Step

Approved. Implementation starts at T-1.1, one task per commit, each task done when its test cases pass.
