# modules/realtime/spec.md — Live Updates

Status: **APPROVED** (2026-12-03, product owner: all §15 proposed defaults accepted, §12 changes signed off)
Phase: AI-DLC Phase 2 (Construction), step 1 of 4
Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.7 (approved), [`modules/auth/spec.md`](../auth/spec.md) (approved)

---

## 1. Purpose

Pushes incident changes to every logged-in viewer within a second, so nobody has to refresh. The gateway listens to in-process domain events from the other modules and sends short change notices over Socket.IO. The web app turns each notice into a TanStack Query cache invalidation and refetches over REST. REST stays the source of truth (`CONTEXT.md` §3.2).

This module owns no database tables and changes no state.

## 2. Requirements Covered

| ID | Requirement | Priority |
|----|-------------|----------|
| RT-1 | Incident detail page updates live: timeline, status, severity, participants, actions, stakeholder updates | Must |
| RT-2 | Incident list and stakeholder status view update live on declare, status change, severity change | Must |
| RT-3 | Client reconnects automatically and re-syncs current state | Must |
| RT-4 | Only authenticated users receive live events | Must |
| Q8 | Incident views update live for all viewers without refresh | — |
| NFR-1 | Server-side auth and input validation (applies to the socket too) | — |
| NFR-3 | Live events delivered < 1 s on local/demo setup with up to 50 concurrent users | — |

## 3. Clarification Log (module level)

Decisions derived from approved documents. Open points are in §15.

| # | Question | Decision |
|---|----------|----------|
| R1 | Transport? | Socket.IO 4, same Node process as the API, path `/socket.io`. No Redis adapter (`CONTEXT.md` §3: one process) |
| R2 | How is the socket authenticated? | Same session cookie as REST, checked at handshake by `authenticateSocket(handshake)` (auth spec §9.1) |
| R3 | Can clients write over the socket? | No. All writes go through REST. Clients may only send `incident:join` and `incident:leave` |
| R4 | What does an event carry? | A change notice: ids and enum "hints" only, no free text. The client refetches over REST (see OQ-2) |
| R5 | When are events sent? | Only after the DB transaction commits, because domain events are emitted after commit (`CONTEXT.md` §3.2) |
| R6 | Who may join `incident:<id>`? | Any logged-in user: every logged-in user can view every incident (cross-module contract C2). The existence check is delegated to `incidentService.canView` (see OQ-1) |
| R7 | Are missed events replayed? | No. On reconnect the client rejoins rooms and refetches (RT-3) |
| R8 | Domain event naming? | `<entity>.<past-tense-verb>`, matching auth's `user.deactivated`. Socket events use `<entity>:<verb>` (`CONTEXT.md` §6.6) |
| R9 | A user changes their own password: the kept session gets a new session ID (auth plan §4.6 `regenerate`), so the socket's stored `sid` no longer exists. How does that socket stay live? | The web app restarts its socket right after a successful password change, so the new handshake carries the new cookie. Rooms are rejoined and queries re-synced as on any reconnect (UC-5). Added 2026-12-03 at approval |

## 4. Domain Model

No entities. The model is the room set, the event envelope, the event catalog (§5) and the connection state.

### 4.1 Rooms

| Room | Who is in it | Joined how | Gets |
|------|--------------|------------|------|
| `incidents` | Every authenticated socket | Server joins it at connect. Clients cannot join or leave it | List-level events (RT-2) |
| `incident:<id>` | Sockets whose page shows incident `<id>` | Client sends `incident:join` (§7.1). Server checks access | Detail-level events (RT-1) |

Clients cannot join any other room. The server may keep internal lookups (e.g. sockets per user) for disconnects; those are not rooms clients can name.

### 4.2 Event envelope

Every server→client event has this shape (`CONTEXT.md` §6.6). Types live in `packages/shared/src/realtime.ts`.

```ts
interface RealtimeEvent<TEntity extends RealtimeEntity, TData> {
  incidentId: string;   // UUID of the incident the change belongs to
  entity: TEntity;      // 'incident' | 'participant' | 'action' | 'stakeholder-update' | 'timeline' | 'postmortem'
  data: TData;          // notice body, per event (§5.2)
  occurredAt: string;   // ISO 8601 UTC with Z, taken from the domain event
}
```

### 4.3 Connection state (per socket, server side)

| Field | Meaning |
|-------|---------|
| `userId` | From the session at handshake |
| `sid` | Session ID at handshake. Used by the session sweep (RT-R13) |
| `incidentRooms` | Set of `incident:<id>` rooms joined. Max 10 (RT-R6) |
| `connectedAt` | For logs |

### 4.4 Connection state (client side)

| State | Meaning | UI |
|-------|---------|----|
| `connecting` | First connect in progress | Nothing |
| `connected` | Live | Nothing |
| `reconnecting` | Lost, Socket.IO retrying | Banner after 3 s (see OQ-4) |
| `ended` | Server ended it for auth reasons. No retry | Sent to `/login` by the auth 401 flow |

## 5. Event Catalog (contract for other modules)

**This table is the contract.** Each owner module must emit the listed domain event on the event bus (`common/event-bus.ts`, auth Phase 0), **after commit**, once per change, with at least the listed fields. The gateway maps it to the socket event and rooms shown. Every incident-scoped domain event also carries `incidentId`, `actorId` (user who caused it) and `occurredAt` (ISO UTC).

### 5.1 Domain event → socket event → rooms

| # | Domain event (emitter) | Extra fields in domain event | Socket event | Rooms | Req |
|---|------------------------|------------------------------|--------------|-------|-----|
| E1 | `incident.declared` (incidents) | `number`, `severity`, `status` | `incident:created` | `incidents` | RT-2 |
| E2 | `incident.severity-changed` (incidents) | `number`, `from`, `to`, `status` | `incident:updated` (`changes: ['severity']`) | `incidents`, `incident:<id>` | RT-1, RT-2 |
| E3 | `incident.status-changed` (incidents) | `number`, `from`, `to`, `severity` | `incident:updated` (`changes: ['status']`) | `incidents`, `incident:<id>` | RT-1, RT-2 |
| E4 | `incident.details-updated` (incidents) | `number`, `fields: ('title' \| 'summary' \| 'services')[]`, `severity`, `status` | `incident:updated` (`changes` = `fields`) | `incidents`, `incident:<id>` | RT-1, INC-6 |
| E5 | `participant.joined` (people) | `userId`, `role` | `participant:changed` (`change: 'JOINED'`) | `incident:<id>` | RT-1 |
| E6 | `participant.added` (people) | `userId`, `role` | `participant:changed` (`change: 'ADDED'`) | `incident:<id>` | RT-1 |
| E7 | `participant.role-changed` (people) | `userId`, `from`, `to` | `participant:changed` (`change: 'ROLE_CHANGED'`) | `incident:<id>` | RT-1 |
| E8 | `participant.left` (people) | `userId`, `role` | `participant:changed` (`change: 'LEFT'`) | `incident:<id>` | RT-1 |
| E9 | `participant.removed` (people) | `userId`, `role` | `participant:changed` (`change: 'REMOVED'`) | `incident:<id>` | RT-1 |
| E10 | `participant.commander-changed` (people) | `fromUserId`, `toUserId`, `formerCommanderRole` | `participant:changed` (`change: 'COMMANDER_CHANGED'`) **and** `incident:updated` (`changes: ['commander']`) | `incident:<id>`; `incident:updated` also to `incidents` | RT-1 |
| E11 | `action.created` (actions) | `actionId`, `ownerId`, `type`, `status` | `action:created` | `incident:<id>` | RT-1 |
| E12 | `action.updated` (actions) | `actionId`, `ownerId`, `type`, `status`, `fields: string[]` | `action:updated` | `incident:<id>` | RT-1 |
| E13 | `stakeholder-update.created` (communications) | `updateId`, `severity`, `status` | `stakeholder-update:created` | `incident:<id>`, `incidents` | RT-1, COM-3 |
| E14 | `timeline.entry-created` (timeline-postmortem, queued by `timelineService.record()`; see note) | `entryId`, `type` | `timeline:created` | `incident:<id>` | RT-1 |
| E15 | `timeline.entry-edited` (timeline-postmortem) | `entryId`, `type` | `timeline:updated` | `incident:<id>` | RT-1, TL-3 |
| E16 | `postmortem.created` / `postmortem.updated` / `postmortem.status-changed` (timeline-postmortem) | `postmortemId`, `status`, `version` | `postmortem:updated` | `incident:<id>` | (see OQ-5) |
| E17 | `user.deactivated` (auth) | `userId` (no `incidentId`) | none: disconnect all of the user's sockets with `session:ended` | that user's sockets | RT-4, AU-R12 |

Notes:
- **E14 covers auto and manual entries.** `timelineService.record(tx, ...)` itself queues `timeline.entry-created` on the transaction's after-commit queue for every entry it writes, including auto entries written by other modules inside their own transactions. Callers do nothing extra; there is no separate notify call.
- One REST action usually produces two events (e.g. E3 + E14). Both are sent. The client coalesces refetches (§9.2).
- E10: an IC handoff is reported only as E10, not also as role-changed events (E7), so the list gets one `incident:updated`.
- The incident list item includes `commander: UserSummary`; the new value comes from the refetch, not from the event.
- Domain events not in this table are ignored by the gateway.

### 5.2 Socket event `data` shapes

No free text (titles, messages, notes) ever goes into `data` (RT-R8). `IncidentRole`, `Severity`, `IncidentStatus`, `ActionStatus`, `ActionType`, `PostmortemStatus` are the shared enums (`CONTEXT.md` §6.2). `TimelineEntryType` is the shared enum listed in cross-module contract C4.

| Socket event | `entity` | `data` |
|--------------|----------|--------|
| `incident:created` | `incident` | `{ id, number, severity, status, actorId }` |
| `incident:updated` | `incident` | `{ id, number?, changes: ('severity' \| 'status' \| 'title' \| 'summary' \| 'services' \| 'commander')[], severity?, status?, actorId }`. `number`, `severity`, `status` are present for E2–E4 and absent for E10 (the commander-changed domain event does not carry them, and the gateway does not read the DB) |
| `participant:changed` | `participant` | `{ userId, change: 'JOINED' \| 'ADDED' \| 'ROLE_CHANGED' \| 'LEFT' \| 'REMOVED' \| 'COMMANDER_CHANGED', role: IncidentRole \| null, previousRole: IncidentRole \| null, formerCommanderId?, formerCommanderRole?, actorId }` |
| `action:created` | `action` | `{ actionId, ownerId, type, status, actorId }` |
| `action:updated` | `action` | `{ actionId, ownerId, type, status, fields, actorId }` |
| `stakeholder-update:created` | `stakeholder-update` | `{ updateId, severity, status, actorId }` |
| `timeline:created` | `timeline` | `{ entryId, type, actorId }` |
| `timeline:updated` | `timeline` | `{ entryId, type, actorId }` |
| `postmortem:updated` | `postmortem` | `{ postmortemId, status, version, actorId }` |

`participant:changed` mapping per change:
- `JOINED`, `ADDED`, `LEFT`, `REMOVED` (E5, E6, E8, E9): `role` = the domain event's `role`, `previousRole = null`.
- `ROLE_CHANGED` (E7): `role = to`, `previousRole = from`.
- `COMMANDER_CHANGED` (E10): `userId = toUserId`, `role = COMMANDER`, `previousRole = null` (not in the domain event), `formerCommanderId = fromUserId`, `formerCommanderRole` from the domain event. Anything else comes from the refetch.

## 6. Business Rules

| # | Rule | Source |
|---|------|--------|
| RT-R1 | Every socket must pass `authenticateSocket` at handshake: valid unexpired session, active user, `mustChangePassword = false`. Otherwise the connection is refused (§7.3) | RT-4, AU-R1, AU-R6 |
| RT-R2 | If the handshake has an `Origin` header, it must equal `WEB_ORIGIN`. Otherwise refused. Same rule as auth's origin check (auth plan P3) | NFR-1, auth spec §10 |
| RT-R3 | The socket is read-only. The server accepts only `incident:join` and `incident:leave`. Any other client event is ignored and logged at `warn`. No state changes over the socket | R3 |
| RT-R4 | The server puts every authenticated socket in room `incidents` at connect. Clients cannot join or leave `incidents` or name any room other than `incident:<id>` | CONTEXT §6.6 |
| RT-R5 | `incident:join` succeeds only if the payload is valid, the session is still valid, and the incident view check returns OK (see OQ-1) | RT-4, NFR-1 |
| RT-R6 | A socket may be in at most 10 `incident:<id>` rooms. Joining an 11th returns `TOO_MANY_ROOMS` | Abuse guard |
| RT-R7 | Socket events are created only from domain events, which are emitted after commit. The gateway never changes state and does not read the DB to build payloads | CONTEXT §3.1, §3.2 |
| RT-R8 | `data` carries ids and enum hints only, never free text. Full data comes from REST (see OQ-2) | CONTEXT §3.2 |
| RT-R9 | Each event goes to every socket in its rooms, including the actor's own sockets | Simplicity |
| RT-R10 | Delivery is best-effort, at most once, no replay, no ordering guarantee across rooms. Clients recover by refetching | RT-3 |
| RT-R11 | A failure in the gateway (mapping or emit) is logged at `error` and never fails or slows the request that caused the domain event | CONTEXT §3.1 |
| RT-R12 | On `user.deactivated`, all of that user's sockets get `session:ended { reason: 'USER_DEACTIVATED' }` and are disconnected at once | AU-R12 |
| RT-R13 | Every 30 s the server re-checks the session of every connected socket (one batch query). A socket whose session is gone or expired, or whose user is inactive or must change password, gets `session:ended { reason: 'SESSION_ENDED' }` and is disconnected (see OQ-3) | RT-4 |
| RT-R14 | On logout, the web app disconnects its own socket before redirecting to `/login` | RT-4 |
| RT-R15 | Socket traffic does not extend the session. Only REST requests roll the 12 h expiry (auth A2) | A2 |
| RT-R16 | Each mapped domain event produces exactly one emit per target room (E10 produces two events by design) | — |
| RT-R17 | p95 delay from domain event emit to client receipt is < 1 s with 50 connected users on the local stack | NFR-3 |

## 7. Socket Contract

Path `/socket.io`. Transports: WebSocket, with HTTP long-polling fallback (Socket.IO default). CORS origin `WEB_ORIGIN`, `credentials: true`. Max incoming message size 10 KB.

### 7.1 Client → server

All client events use an acknowledgement callback.

| Event | Payload | Ack on success | Ack on failure |
|-------|---------|----------------|----------------|
| `incident:join` | `{ incidentId: UUID }` | `{ ok: true }` | `{ ok: false, error: { code, message } }`, codes in §7.4 |
| `incident:leave` | `{ incidentId: UUID }` | `{ ok: true }` (also when not joined: idempotent) | `{ ok: false, error: { code: 'VALIDATION_ERROR', message } }` |

Joining a room already joined returns `{ ok: true }` (idempotent). Payloads are validated with shared Zod schemas.

### 7.2 Server → client

| Event | Payload | Rooms |
|-------|---------|-------|
| `incident:created` | `RealtimeEvent<'incident', …>` (§5.2) | `incidents` |
| `incident:updated` | `RealtimeEvent<'incident', …>` | `incidents`, `incident:<id>` |
| `participant:changed` | `RealtimeEvent<'participant', …>` | `incident:<id>` |
| `action:created` | `RealtimeEvent<'action', …>` | `incident:<id>` |
| `action:updated` | `RealtimeEvent<'action', …>` | `incident:<id>` |
| `stakeholder-update:created` | `RealtimeEvent<'stakeholder-update', …>` | `incident:<id>`, `incidents` |
| `timeline:created` | `RealtimeEvent<'timeline', …>` | `incident:<id>` |
| `timeline:updated` | `RealtimeEvent<'timeline', …>` | `incident:<id>` |
| `postmortem:updated` | `RealtimeEvent<'postmortem', …>` | `incident:<id>` |
| `session:ended` | `{ reason: 'USER_DEACTIVATED' \| 'SESSION_ENDED' }` | The affected socket only, sent right before the server disconnects it |

A socket in both `incidents` and `incident:<id>` receives an event sent to both rooms **once** (Socket.IO de-duplicates when emitting to several rooms in one call).

### 7.3 Handshake refusal

The client gets `connect_error` with `err.message` = the code and `err.data = { code }`.

| Code | When |
|------|------|
| `UNAUTHENTICATED` | No cookie, bad signature, no session, expired session, or inactive user |
| `PASSWORD_CHANGE_REQUIRED` | Session user has `mustChangePassword = true` (AU-R6) |
| `FORBIDDEN` | `Origin` present and not `WEB_ORIGIN` (RT-R2) |

### 7.4 Error codes used in acks

| Code | When |
|------|------|
| `VALIDATION_ERROR` | Payload fails the Zod schema (e.g. `incidentId` not a UUID) |
| `NOT_FOUND` | Incident does not exist |
| `TOO_MANY_ROOMS` | RT-R6 |
| `UNAUTHENTICATED` | Session no longer valid at join time. The server then sends `session:ended` and disconnects |

### 7.5 Disconnect reasons (server-initiated)

| `session:ended.reason` | Trigger | Client action |
|------------------------|---------|---------------|
| `USER_DEACTIVATED` | `user.deactivated` (RT-R12) | Do not reconnect. Invalidate `['auth', 'me']`; the `401` sends the user to `/login` |
| `SESSION_ENDED` | Sweep (RT-R13) or failed re-check at join | Same as above |

After a server-initiated disconnect Socket.IO does not auto-reconnect; the client keeps it that way.

## 8. Use Cases and Acceptance Criteria

### UC-1 Connect (RT-4)
- **Given** a logged-in user (valid session, active, password changed), **when** the web app opens the socket, **then** the handshake succeeds and the socket is in room `incidents`.
- No cookie, a forged cookie, a destroyed session, or an expired session → `connect_error` `UNAUTHENTICATED`. The socket gets no events.
- Session user with `mustChangePassword = true` → `connect_error` `PASSWORD_CHANGE_REQUIRED`.
- `Origin: https://evil.example` → `connect_error` `FORBIDDEN` (or HTTP 403 on the polling request).
- The web app opens the socket only after `GET /auth/me` succeeds and the user does not need a password change.

### UC-2 List and stakeholder status live updates (RT-2)
- **Given** user B has the incident list open, **when** user A declares an incident, **then** B gets `incident:created` and B's list refetches and shows the new incident without refresh.
- Same for a severity or status change (`incident:updated`) and for edits to title/services that the list shows.
- **Given** B has the stakeholder status view open, **when** A changes status/severity or posts a stakeholder update, **then** the view refetches and shows the new values.
- Dashboard counts (INC-10, if built) refetch on `incident:created` / `incident:updated` (see OQ-5).

### UC-3 Join and leave an incident room (RT-1)
- **Given** a logged-in user opens `/incidents/<id>`, **then** the app sends `incident:join { incidentId }` and gets `{ ok: true }`.
- Joining is allowed for any logged-in user, also for Closed incidents (read-only views still update) (see OQ-1).
- Unknown incident → `NOT_FOUND`. Bad UUID → `VALIDATION_ERROR`. 11th room → `TOO_MANY_ROOMS`.
- Leaving the page sends `incident:leave`. After `{ ok: true }` the socket gets no more events for that incident (except list-level ones via `incidents`).
- Two tabs on the same incident each join with their own socket.

### UC-4 Live detail page (RT-1)
- **Given** B is on incident X's page, **when** A changes severity, status, title/summary/services, participants, IC, actions, posts a stakeholder update, adds or edits a timeline note, **then** B receives the matching event from §5.1 within 1 s and the affected section refetches.
- Each REST change that writes a timeline entry also yields `timeline:created`, so the timeline updates too.
- B on incident Y's page gets none of X's detail events.
- A's own other tabs also update (RT-R9).
- A form B is editing (unsaved) is not overwritten by a refetch. The refetched data shows once B saves or cancels.

### UC-5 Reconnect and re-sync (RT-3)
- **Given** B's connection drops (network loss, API restart), **then** Socket.IO retries automatically with backoff (1 s start, 5 s max, jitter).
- After 3 s without a connection, the app shows a "Live updates paused, reconnecting…" banner (see OQ-4). It hides on reconnect.
- On reconnect the server re-runs the handshake check (RT-R1) and re-adds the socket to `incidents`. The client re-sends `incident:join` for each incident room it had.
- After rejoining, the client invalidates all incident-related queries (§9.2). Active ones refetch, so changes made while offline appear. No event replay.
- If the session ended while offline, the reconnect fails with `UNAUTHENTICATED`; the client stops retrying and the auth flow sends the user to `/login`.

### UC-6 Session ends during a live connection (RT-4)
- **Logout:** the app disconnects its socket, then goes to `/login` (RT-R14). Other tabs of the same browser are disconnected by the next sweep (≤ 30 s), and their next REST call returns `401`.
- **Deactivation:** all of the user's sockets get `session:ended { reason: 'USER_DEACTIVATED' }` and are disconnected within 1 s of the deactivate response (RT-R12).
- **Admin password reset, password change on another device, 12 h expiry:** sockets of the ended sessions are disconnected by the next sweep, within 30 s (RT-R13, see OQ-3). The tab where the user changed their own password stays live: it restarts its socket with the regenerated session and rejoins its rooms (R9).
- **Join after the session ended** (before the sweep): ack `UNAUTHENTICATED`, then `session:ended`, then disconnect.
- A disconnected socket receives no further events.

### UC-7 Socket cannot be used for writes or other rooms (RT-R3, RT-R4)
- A client emitting any event other than `incident:join` / `incident:leave` (e.g. `incident:updated`, `join`, `incidents:leave`) changes nothing, gets no other client's data, and stays connected. A `warn` log line records user ID and event name.
- A client cannot leave `incidents` or join `user:<id>` or any other room.

### UC-8 Delivery time (NFR-3)
- With 50 authenticated sockets in `incidents` and `incident:<id>`, the p95 time from `eventBus.emit` to receipt by each client is < 1 s; max is reported.
- End to end: B's page shows A's severity change within 1 s of A's REST response on the local stack.

## 9. Frontend Behavior

### 9.1 Structure (`CONTEXT.md` §6.8)

Components never touch the socket. Everything lives in `apps/web/src/lib/`:

| Piece | Does |
|-------|------|
| `lib/socket.ts` | Creates the one Socket.IO client per tab (`withCredentials: true`, `autoConnect: false`). Connects after auth, disconnects on logout |
| `lib/realtime.ts` | Listens to every server event and maps it to query invalidations (§9.2). Tracks joined incident rooms and rejoins them on reconnect. Exposes connection state |
| `RealtimeProvider` | Mounted inside the authenticated app shell. Starts the socket when the user is logged in and needs no password change |
| `useIncidentRoom(incidentId)` | Called by the incident detail page. Joins on mount, leaves on unmount. Declares interest only; it does not handle events |
| `useConnectionStatus()` | Returns `connecting` / `connected` / `reconnecting` / `ended` for the banner |

### 9.2 Event → query invalidation

Uses the query keys of cross-module contract C6: `['auth','me']`, `['incidents','list',filters]`, `['incidents','detail',id]`, `['incidents','detail',id,'participants'|'actions'|'stakeholder-updates'|'timeline'|'postmortem']`, `['stakeholder-status', section]`, `['dashboard']`, `['actions','mine',filters]`, `['postmortems','list',filters]`, `['users',query]`. Invalidation uses prefix matching, so `['incidents','list']` covers every filter set and `['stakeholder-status']` covers every section.

| Socket event | Invalidates |
|--------------|-------------|
| `incident:created` | `['incidents', 'list']`, `['stakeholder-status']`, `['dashboard']` |
| `incident:updated` | `['incidents', 'list']`, `['stakeholder-status']`, `['dashboard']`, `['incidents', 'detail', id]` (exact key: header only) |
| `participant:changed` | `['incidents', 'detail', id, 'participants']`, `['incidents', 'detail', id]` (exact key: header shows IC) |
| `action:created`, `action:updated` | `['incidents', 'detail', id, 'actions']` |
| `stakeholder-update:created` | `['incidents', 'detail', id, 'stakeholder-updates']`, `['stakeholder-status']` |
| `timeline:created`, `timeline:updated` | `['incidents', 'detail', id, 'timeline']` |
| `postmortem:updated` | `['incidents', 'detail', id, 'postmortem']`, `['postmortems', 'list']` |
| Reconnect | `['incidents']`, `['stakeholder-status']`, `['dashboard']`, `['actions', 'mine']`, `['postmortems', 'list']` |

- `['users', query]` and `['auth', 'me']` are never invalidated by incident events. `['auth', 'me']` is invalidated only on `session:ended` and refused reconnects (§7.5).
- `['actions', 'mine', filters]` is not live in v1 (no per-user room); it is refreshed on reconnect, mount and window focus (see OQ-5).
- Only queries with active observers refetch (TanStack Query default). Others are marked stale.
- Invalidations for the same key within 100 ms are merged into one refetch. This keeps the UI within NFR-3.
- No toasts or sounds on events in v1 (see OQ-6).

## 10. Interfaces

### 10.1 Provided to other modules

| Interface | Purpose |
|-----------|---------|
| `createRealtimeGateway({ httpServer, eventBus, authenticateSocket, sessionChecker, incidentService, config, clock, logger })` | Attaches Socket.IO to the HTTP server in `server.ts`. Returns `{ io, close() }`. Tests create it with stubs |
| `mapDomainEvent(name, payload)` | Pure function: domain event → list of `{ event, rooms, payload }`. Unit-tested on its own |
| `packages/shared/src/realtime.ts` | `RealtimeEvent`, `RealtimeEntity`, `ServerToClientEvents`, `ClientToServerEvents`, `incidentRoom(id)`, join/leave Zod schemas, ack and `session:ended` types |
| Web `lib/socket.ts`, `lib/realtime.ts`, `RealtimeProvider`, `useIncidentRoom`, `useConnectionStatus` | §9.1 |

### 10.2 Required from other modules

| Interface | From | Notes |
|-----------|------|-------|
| `eventBus.on(name, handler)` | auth (Phase 0 Foundation) | Typed in-process bus; events emitted after commit (auth plan §3.3) |
| Domain events E1–E17 | incidents, people, actions, communications, timeline-postmortem, auth | Contract in §5.1 |
| `authenticateSocket(handshake)` → `{ userId, sid }` or error code `UNAUTHENTICATED` / `PASSWORD_CHANGE_REQUIRED` | auth | Promised in auth spec §9.1. Not yet in auth tasks (see §12, change 3) |
| `sessionChecker.findInvalid(entries: { sid, userId }[])` → `sid[]` | auth | Batch check for the sweep (RT-R13): session missing or expired, user inactive, or `mustChangePassword`. New (see §12, change 3) |
| `incidentService.canView(userId, incidentId)` → `'OK' \| 'NOT_FOUND'` | incidents | Every logged-in user can view every incident (contract C2), so this is an existence check (see OQ-1) |
| Query key convention (contract C6) | all frontend features | §9.2 |

## 11. Security and Operations Notes

- Never log cookies, session IDs or event `data`. Log connect, disconnect (with reason), join refusals and ignored client events with `userId` and socket ID (`CONTEXT.md` §6.7).
- Only `WEB_ORIGIN` is accepted (RT-R2). CORS alone does not protect WebSocket upgrades, so the origin is checked explicitly in the handshake.
- Event `data` holds no free text, so a socket that stays open up to 30 s after its session ends (RT-R13) can only see ids, severity and status changes.
- Health / metrics for Phase 3: count of connected sockets, gateway errors. Recorded in `operations.md` later.

## 12. Changes Needed in Approved Files

Signed off 2026-12-03. Items 1 and 2 are to be applied to `CONTEXT.md` together with the cross-module contract update. Item 3 is built in this module (plan §4.1, tasks T-1.4, T-1.5).

1. **`CONTEXT.md` §6.8 (Frontend) query key convention**: Covered by the central CONTEXT.md update (contract C6).
2. **`CONTEXT.md` §6.6 (Real-time events)**:
   - Domain event naming and catalog: Covered by the central CONTEXT.md update (contract C5).
   - Add: *"Clients join `incident:<id>` by sending `incident:join` (ack'd) and leave with `incident:leave`. The socket is read-only otherwise. The server sends `session:ended` before an auth disconnect."*
   - Replace *"Exact event list is set in the `realtime` module spec"* with a link to `modules/realtime/spec.md` §5.
3. **`modules/auth` (spec §9.1, tasks.md)**: `authenticateSocket(handshake)` is promised in auth spec §9.1 but has no task or test case in the approved auth `tasks.md` / `testcases.md`. Proposed: build it during `realtime` as `apps/api/src/modules/auth/socket-auth.ts` (owned by auth, reusing `PrismaSessionStore` and the cookie secret), together with a new `sessionChecker.findInvalid(...)` for RT-R13. Add a note to auth spec §9.1: *"`authenticateSocket` and `sessionChecker` are implemented in the `realtime` build."* No change to auth's approved behavior.

## 13. Out of Scope (this module)

- Horizontal scaling: Redis adapter, sticky sessions, more than one API process (`CONTEXT.md` §3).
- Event replay, sequence numbers, guaranteed delivery.
- Writes over the socket; collaborative (multi-cursor) editing of postmortems or notes.
- Live presence ("who is viewing"), typing indicators.
- Live updates for the service catalog, users admin page and "My actions" (see OQ-5).
- Toasts, browser notifications, sounds (see OQ-6). External notifications (`REQUIREMENTS.md` §9).

## 14. Traceability

| Requirement | Rules | Use cases |
|-------------|-------|-----------|
| RT-1 | RT-R5 – RT-R10, RT-R16 | UC-3, UC-4 |
| RT-2 | RT-R4, RT-R7 – RT-R10 | UC-2 |
| RT-3 | RT-R10 | UC-5 |
| RT-4 / NFR-1 | RT-R1 – RT-R5, RT-R12 – RT-R15 | UC-1, UC-6, UC-7 |
| NFR-3 | RT-R11, RT-R17 | UC-8 |
| AU-R12 (auth) | RT-R12 | UC-6 |

## 15. Open Questions (answered)

Answered 2026-12-03: the product owner accepted every proposed default below.

| # | Question | Options | Decision (approved default) |
|---|----------|---------|------------------|
| OQ-1 | Who may open an incident's detail page and so join `incident:<id>`? `REQUIREMENTS.md` lets any Member join any open incident (PPL-1) and shows the stakeholder view to everyone, but never limits detail access | (a) Any logged-in user, any incident; (b) participants only, others see the stakeholder view; (c) any user, but Observers/non-participants get fewer events | **(a)**, as in cross-module contract C2. The check goes through `incidentService.canView`, so a later change touches one place (it would then add a `FORBIDDEN` join ack) |
| OQ-2 | What does a socket event carry? | (a) Notice with ids + enum hints, client refetches over REST; (b) full entity DTO, client patches the cache with no refetch | **(a)**. REST stays the only place that checks access and shapes data; no free text leaks over the socket. Cost: one small refetch per event per viewer, fine at 50 users |
| OQ-3 | How fast must a socket close when a session ends for reasons other than deactivation (logout in another tab, admin reset, password change elsewhere, expiry)? | (a) Periodic sweep every 30 s; (b) immediate, via a new auth domain event (e.g. `user.sessions-ended`) that would change approved auth files; (c) re-check on every event sent (heavy) | **(a)** plus immediate disconnect on deactivation and on own-tab logout. Exposure ≤ 30 s of id/enum notices only |
| OQ-4 | Show connection status in the UI? | (a) Nothing; (b) banner only when disconnected ≥ 3 s; (c) always-visible "Live" dot plus banner | **(b)** |
| OQ-5 | Which views beyond RT-1/RT-2 should be live? | Dashboard counts (INC-10), postmortem status/content on the incident page, "My actions" page (ACT-5) | **Dashboard and postmortem: yes** (no extra cost, they use rooms that already exist). **My actions: no** (needs a per-user room); it refetches on focus |
| OQ-6 | Should live events show toasts (e.g. "INC-0042 declared, SEV1")? | (a) No, views update silently; (b) toast for new SEV1/SEV2 declarations only; (c) toast for every change on the open incident | **(a)** for v1 |

## 16. Next Step

Approved. Next: `modules/realtime/plan.md`.
