# modules/realtime/plan.md — Live Updates: Architecture and Approach

Status: **APPROVED** (2026-12-03, product owner: recommended answers to the §1 plan questions accepted)
Phase: AI-DLC Phase 2 (Construction), step 2 of 4
Generated from: [`spec.md`](./spec.md) (approved). Follows [`CONTEXT.md`](../../CONTEXT.md) (approved) and the auth plan ([`../auth/plan.md`](../auth/plan.md), approved).

---

## 1. Plan Decisions

Questions raised while planning. The recommended option was taken for each.

| # | Question | Decision |
|---|----------|----------|
| P1 | How does the socket read the session? Reuse `express-session` through `io.engine.use(...)`, or read the cookie directly? | **Read the cookie directly** in `authenticateSocket`: parse `im.sid`, check the signature with `SESSION_SECRET`, load the `Session` row and the user. `express-session` with `rolling: true` would touch the session and re-send the cookie on every handshake, which breaks RT-R15 (socket traffic must not extend the session) |
| P2 | Where is the `Origin` check (RT-R2)? | **Twice.** Engine.IO `allowRequest` refuses every HTTP request (polling and WebSocket upgrade) whose `Origin` is present and not `WEB_ORIGIN` with HTTP 403. The `io.use` handshake middleware checks it again and refuses with `FORBIDDEN`, so the code is testable on the Socket.IO level too |
| P3 | How does the server find all sockets of one user (RT-R12)? | **Internal room `user:<userId>`**, joined by the server at connect. Clients cannot name it: the only client events are `incident:join` / `incident:leave`, and their schema only accepts a UUID. `io.in('user:<id>')` then sends `session:ended` and disconnects |
| P4 | How do tests trigger the 30 s sweep without waiting? | The gateway returns `runSessionSweep()` next to `{ io, close() }`. The timer calls it; tests call it directly. Interval and limits come from `RealtimeConfig` with defaults, no new env vars |
| P5 | One mapper for all domain events, or one handler per module? | **One pure `mapDomainEvent(name, payload)`** for E1–E16 (spec §10.1). E17 `user.deactivated` has its own handler because it disconnects instead of emitting |
| P6 | Order of checks in `incident:join`? | Same order as contract C1: `VALIDATION_ERROR` → `UNAUTHENTICATED` (session re-check) → already joined → `ok` → `NOT_FOUND` → `TOO_MANY_ROOMS` |
| P7 | Client event sent without an ack callback? | Ignored and logged at `warn` (same as an unknown event). All supported client events require an ack (spec §7.1) |
| P8 | Several components on the page want the same incident room? | The web client keeps a **reference count** per incident. `incident:join` goes out on the first user, `incident:leave` after the last one leaves |
| P9 | How is the 100 ms merge of invalidations done (spec §9.2)? | A small batcher in `lib/realtime.ts`: pending keys in a `Map` keyed by `JSON.stringify([queryKey, exact])`, flushed by one 100 ms timer |
| P10 | Spec R9: socket restart after own password change | `useChangePassword` `onSuccess` calls `restartSocket()` from `lib/socket.ts` (disconnect + connect). The realtime client treats it as a reconnect (rejoin + re-sync) |

## 2. Approach Overview

Four phases, built in order. Each phase ends with passing tests. The other six modules are already built (build order, `CONTEXT.md` §9), so every domain event in spec §5.1 exists when this module starts.

| Phase | Builds | Why in this order |
|-------|--------|-------------------|
| **1 — Contract and socket auth** | Shared types and schemas, domain event catalog check, pure mapper, `authenticateSocket`, `sessionChecker` | Pure and small; the gateway depends on all of them |
| **2 — Gateway (backend)** | Socket.IO server, handshake, rooms, fan-out, session end, catalog conformance, delivery time | Server is the authority (RT-4, NFR-1) |
| **3 — Web client** | Socket client, invalidation map, room tracking, reconnect, provider, hooks, banner | Uses the finished gateway |
| **4 — End-to-end and wrap-up** | Playwright journeys with two users, full check | Proves RT-1 – RT-4 and NFR-3 on the real stack |

```
 domain service ──(after commit)──> eventBus ──> realtime gateway
                                                   │ mapDomainEvent (pure)
                                                   ▼
                       io.to(['incidents','incident:<id>']).emit(event, envelope)
                                                   │ Socket.IO
                                                   ▼
 web lib/realtime.ts ──> invalidationsFor (pure) ──> 100 ms batcher ──> queryClient.invalidateQueries
                                                                          │ active queries only
                                                                          ▼
                                                                   REST refetch (source of truth)
```

## 3. Phase 1 — Contract and Socket Auth

### 3.1 Shared package (`packages/shared/src/realtime.ts`)

| Export | Content |
|--------|---------|
| `INCIDENTS_ROOM` | `'incidents'` |
| `incidentRoom(id)` | `` `incident:${id}` `` |
| `RealtimeEntity` | `'incident' \| 'participant' \| 'action' \| 'stakeholder-update' \| 'timeline' \| 'postmortem'` |
| `RealtimeEvent<E, D>` | Envelope, spec §4.2 |
| Data types | `IncidentCreatedData`, `IncidentUpdatedData`, `ParticipantChangedData`, `ActionCreatedData`, `ActionUpdatedData`, `StakeholderUpdateCreatedData`, `TimelineChangedData`, `PostmortemUpdatedData` (spec §5.2) |
| `IncidentChange` | `'severity' \| 'status' \| 'title' \| 'summary' \| 'services' \| 'commander'` |
| `ParticipantChange` | `'JOINED' \| 'ADDED' \| 'ROLE_CHANGED' \| 'LEFT' \| 'REMOVED' \| 'COMMANDER_CHANGED'` |
| `ServerToClientEvents`, `ClientToServerEvents` | Typed maps for `Server<…>` and `Socket<…>` (spec §7.1, §7.2) |
| `incidentRoomRequestSchema` | Zod `z.object({ incidentId: z.string().uuid() }).strict()`, used for join and leave |
| `RealtimeAck` | `{ ok: true } \| { ok: false, error: { code: RealtimeErrorCode, message: string } }` |
| `RealtimeErrorCode` | `'VALIDATION_ERROR' \| 'NOT_FOUND' \| 'TOO_MANY_ROOMS' \| 'UNAUTHENTICATED'` |
| `HandshakeErrorCode` | `'UNAUTHENTICATED' \| 'PASSWORD_CHANGE_REQUIRED' \| 'FORBIDDEN'` |
| `SessionEndedPayload` | `{ reason: 'USER_DEACTIVATED' \| 'SESSION_ENDED' }` |
| `CLIENT_EVENTS` | `['incident:join', 'incident:leave'] as const` |

### 3.2 Domain event catalog check

`apps/api/src/common/event-bus.ts` holds the typed `DomainEvents` map (auth Phase 0); each module added its own events. The realtime module does not add events. It adds `apps/api/src/realtime/catalog.ts`:

- `REALTIME_DOMAIN_EVENTS`: the 18 names of spec §5.1 (E16 has three names).
- A type-level test (`expectTypeOf`) that each name is a key of `DomainEvents` and its payload has at least the fields in spec §5.1 plus `incidentId`, `actorId`, `occurredAt` (E17: `userId`).
- If an event is missing or a field differs, the task stops and the owner module's spec is raised (Working Agreement). No silent fix inside `realtime`.

### 3.3 Pure mapper (`apps/api/src/realtime/map-domain-event.ts`)

```ts
export interface Emission {
  event: keyof ServerToClientEvents;  // never 'session:ended'
  rooms: string[];                    // e.g. ['incidents', 'incident:<id>']
  payload: RealtimeEvent<RealtimeEntity, unknown>;
}
export function mapDomainEvent(name: string, payload: unknown): Emission[];
```

- E1–E16 per spec §5.1 and §5.2. Envelope: `incidentId`, `entity`, `data`, `occurredAt` (copied from the domain event).
- Copies only the listed fields into `data`, so a free-text field added later to a domain event can never reach a socket (RT-R8).
- E10 returns two emissions: `participant:changed` to `incident:<id>` and `incident:updated` (`changes: ['commander']`, no `number`/`severity`/`status`) to `incidents` + `incident:<id>`.
- Unknown name, E17, or a payload without `incidentId` → `[]`. The caller logs the last case at `error`.
- No I/O, no clock, no DB (RT-R7).

### 3.4 Socket auth (owned by `auth`, built here — spec §12 item 3)

New file `apps/api/src/modules/auth/socket-auth.ts`. Uses `PrismaSessionStore`'s table and `users.repository`; does not change any approved auth behavior.

```ts
export function createSocketAuthenticator(deps: { prisma, config, clock }):
  (handshake: { headers: IncomingHttpHeaders }) =>
    Promise<{ ok: true; userId: string; sid: string } | { ok: false; code: 'UNAUTHENTICATED' | 'PASSWORD_CHANGE_REQUIRED' }>;

export function createSessionChecker(deps: { prisma, clock }): {
  findInvalid(entries: { sid: string; userId: string }[]): Promise<string[]>;
};
```

`authenticateSocket` steps:
1. `cookie.parse(headers.cookie ?? '')['im.sid']`. Missing → `UNAUTHENTICATED`.
2. Must start with `s:`; `cookieSignature.unsign(value.slice(2), SESSION_SECRET)`. `false` → `UNAUTHENTICATED`.
3. Load `Session` by `sid` where `expiresAt > clock()`. None or `userId` null → `UNAUTHENTICATED`.
4. Load user. Missing or `isActive = false` → `UNAUTHENTICATED`. `mustChangePassword` → `PASSWORD_CHANGE_REQUIRED`.
5. Return `{ ok: true, userId, sid }`. **No write**: no `touch`, no cookie (RT-R15).

`sessionChecker.findInvalid`: one query, `session.findMany({ where: { sid: { in } }, include: { user: { select: { isActive, mustChangePassword } } } })`. A `sid` is valid only if its row exists, `expiresAt > clock()`, `userId` equals the entry's `userId`, the user is active and `mustChangePassword = false`. Returns the other `sid`s. Empty input → `[]` without a query.

## 4. Phase 2 — Gateway

### 4.1 File layout

```
apps/api/src/realtime/
├── gateway.ts              # createRealtimeGateway(deps)
├── config.ts               # RealtimeConfig + defaults
├── catalog.ts              # REALTIME_DOMAIN_EVENTS (3.2)
├── map-domain-event.ts     # pure mapper (3.3)
├── handshake.ts            # allowRequest origin check + io.use auth middleware
├── room-handlers.ts        # incident:join / incident:leave / onAny guard
├── fan-out.ts              # eventBus subscriptions -> io emits
├── session-end.ts          # disconnectUser + runSessionSweep
└── __tests__/
    ├── map-domain-event.test.ts
    ├── catalog.test-d.ts
    ├── handshake.realtime.test.ts
    ├── rooms.realtime.test.ts
    ├── fan-out.realtime.test.ts
    ├── session-end.realtime.test.ts
    ├── conformance.realtime.test.ts
    └── latency.perf.test.ts
apps/api/src/modules/auth/socket-auth.ts   # 3.4
apps/api/test/helpers/realtime.ts          # startTestServer, connectAs, waitForEvent, expectNoEvent
```

### 4.2 `createRealtimeGateway`

```ts
createRealtimeGateway({
  httpServer, eventBus, authenticateSocket, sessionChecker, incidentService,
  config,   // { webOrigin, sweepIntervalMs = 30_000, maxIncidentRooms = 10, maxMessageBytes = 10_240 }
  clock, logger,
}): { io: Server; close(): Promise<void>; runSessionSweep(): Promise<void> }
```

Socket.IO server options:

| Option | Value | Why |
|--------|-------|-----|
| `path` | `/socket.io` | Spec §7 |
| `cors` | `{ origin: webOrigin, credentials: true }` | Spec §7 |
| `allowRequest` | Origin check (P2) | RT-R2, CSWSH protection |
| `maxHttpBufferSize` | `10_240` | Spec §7: 10 KB |
| `serveClient` | `false` | Web app bundles `socket.io-client` |
| `connectionStateRecovery` | off (default) | RT-R10: no replay |
| `pingInterval` / `pingTimeout` | defaults (25 s / 20 s) | Dead connections detected without extra code |

`server.ts` creates the gateway after `createApp`, passing the real `authenticateSocket`, `sessionChecker`, `incidentService` and the shared `eventBus`. SIGTERM calls `gateway.close()` before closing the HTTP server.

### 4.3 Handshake (`handshake.ts`)

`io.use(async (socket, next) => …)`:
1. `Origin` present and not `webOrigin` → `next(err('FORBIDDEN'))`.
2. `authenticateSocket(socket.handshake)`. Failure → `next(err(code))`.
3. `socket.data = { userId, sid, incidentRooms: new Set(), connectedAt: clock() }`.

`err(code)` is `Object.assign(new Error(code), { data: { code } })`, so the client sees `err.message === code` and `err.data.code` (spec §7.3). Refusals are logged at `info` with code and remote address, never the cookie.

`io.on('connection')`: join `incidents` and `user:<userId>`, log `realtime.connected` (`userId`, socket ID). `disconnect` logs `realtime.disconnected` with the reason.

### 4.4 Room handlers (`room-handlers.ts`)

`incident:join (payload, ack)` — order from P6:
1. `typeof ack !== 'function'` → `warn`, return.
2. `incidentRoomRequestSchema.safeParse` fails → ack `VALIDATION_ERROR`.
3. `sessionChecker.findInvalid([{ sid, userId }])` non-empty → ack `UNAUTHENTICATED`, emit `session:ended { reason: 'SESSION_ENDED' }`, `socket.disconnect(true)`.
4. Already in `incidentRooms` → ack `{ ok: true }`.
5. `incidentService.canView(userId, id)` is `'NOT_FOUND'` → ack `NOT_FOUND`.
6. `incidentRooms.size >= maxIncidentRooms` → ack `TOO_MANY_ROOMS` (checked after the `await`, so two parallel joins can't pass the limit).
7. `socket.join(incidentRoom(id))`, add to set, ack `{ ok: true }`.

`incident:leave (payload, ack)`: no ack → `warn`; invalid → `VALIDATION_ERROR`; otherwise `socket.leave`, remove from set, ack `{ ok: true }` (idempotent).

`socket.onAny((event) => …)`: an event not in `CLIENT_EVENTS` → `warn` `realtime.client-event-ignored` with `userId`, socket ID and event name (RT-R3). Nothing else happens; the socket stays connected.

An unexpected error inside a handler (e.g. DB down in `canView`) is caught and logged at `error`, and **no ack is sent**. The web client's 5 s ack timeout drops the room from its tracked set; the next mount or reconnect tries again. This keeps the ack codes exactly as spec §7.4 instead of inventing a new one.

### 4.5 Fan-out (`fan-out.ts`)

For each name in `REALTIME_DOMAIN_EVENTS` except `user.deactivated`:

```ts
eventBus.on(name, (payload) => {
  try {
    for (const e of mapDomainEvent(name, payload)) io.to(e.rooms).emit(e.event, e.payload);
  } catch (err) {
    logger.error({ err, event: name }, 'realtime.fan-out-failed');   // RT-R11
  }
});
```

- `io.to([...rooms])` sends one copy per socket even if the socket is in several rooms (spec §7.2).
- The handler is synchronous and does no I/O, so it adds microseconds to the request that emitted the event. A throw never reaches the emitting service (RT-R11).
- `close()` removes every handler it added.

### 4.6 Session end (`session-end.ts`)

- `eventBus.on('user.deactivated', ({ userId }) => disconnectUser(userId, 'USER_DEACTIVATED'))`.
- `disconnectUser(userId, reason)`: `io.to('user:' + userId).emit('session:ended', { reason })`, then `io.in('user:' + userId).disconnectSockets(true)`. Both go through the same socket buffer, so `session:ended` arrives before the disconnect.
- `runSessionSweep()`: skip if a sweep is running; `io.fetchSockets()`; distinct `{ sid, userId }`; one `findInvalid`; each socket whose `sid` is returned gets `session:ended { reason: 'SESSION_ENDED' }` and `disconnect(true)`. Errors logged at `error`; next tick tries again.
- Timer: `setInterval(runSessionSweep, sweepIntervalMs).unref()`, cleared in `close()`.

### 4.7 Logging (spec §11, `CONTEXT.md` §6.7)

| Event | Level | Fields |
|-------|-------|--------|
| `realtime.connected` / `realtime.disconnected` | `info` | `userId`, `socketId`, `reason` |
| `realtime.handshake-refused` | `info` | `code`, `ip` |
| `realtime.join-refused` | `info` | `userId`, `socketId`, `code` |
| `realtime.client-event-ignored` | `warn` | `userId`, `socketId`, `event` |
| `realtime.session-ended` | `info` | `userId`, `socketId`, `reason` |
| `realtime.fan-out-failed`, `realtime.sweep-failed` | `error` | `event`, `err` |

Never logged: cookies, `sid`, event `data`.

### 4.8 Touch points outside `src/realtime/`

Each is a small, listed change; the task that makes it names the file.

| File | Change | Why |
|------|--------|-----|
| `apps/api/src/server.ts` | Create gateway, close on SIGTERM | §4.2 |
| `apps/api/src/modules/auth/socket-auth.ts` (new) | §3.4 | Spec §12 item 3 |
| `apps/api/package.json` | `socket.io`, `cookie`, `cookie-signature`; dev `socket.io-client` | |
| `apps/web/package.json` | `socket.io-client` | |
| `apps/web/vite.config.ts` | `/socket.io` proxy gets `ws: true` | WebSocket through the dev proxy |
| `apps/web/src/features/auth/hooks/useLogout.ts` | `disconnectSocket()` before redirect | RT-R14 |
| `apps/web/src/features/auth/hooks/useChangePassword.ts` | `restartSocket()` on success | Spec R9 |
| `apps/web/src/app/layout.tsx` | Mount `RealtimeProvider` and `ConnectionBanner` in the authenticated shell | Spec §9.1 |
| `apps/web/src/features/incidents/` detail page | One `useIncidentRoom(id)` call | Spec §9.1 |

## 5. Phase 3 — Web Client

### 5.1 File layout

```
apps/web/src/lib/
├── socket.ts                 # one client per tab: getSocket, connectSocket, disconnectSocket, restartSocket
├── realtime.ts               # createRealtimeClient: handlers, room ref-counts, reconnect, state store
├── realtime-invalidation.ts  # pure invalidationsFor(event, payload) + reconnect key list
├── invalidation-batcher.ts   # 100 ms merge (P9)
└── __tests__/
apps/web/src/app/realtime/
├── RealtimeProvider.tsx
├── useIncidentRoom.ts
├── useConnectionStatus.ts
└── ConnectionBanner.tsx
```

### 5.2 `lib/socket.ts`

`io({ path: '/socket.io', withCredentials: true, autoConnect: false, reconnectionDelay: 1000, reconnectionDelayMax: 5000, randomizationFactor: 0.5 })`, typed with the shared event maps. Same origin as the page (Vite proxy), so no URL. `restartSocket()` = `disconnect()` then `connect()`.

### 5.3 `lib/realtime.ts`

State machine (spec §4.4), held in a tiny store read with `useSyncExternalStore`:

| From | Trigger | To |
|------|---------|----|
| — | `connectSocket()` | `connecting` |
| `connecting` / `reconnecting` | `connect` | `connected` |
| `connected` | `disconnect` with reason other than `io server disconnect` / `io client disconnect` | `reconnecting` |
| any | `session:ended`, or `connect_error` with `data.code` in `UNAUTHENTICATED`, `PASSWORD_CHANGE_REQUIRED` | `ended` |
| any | `disconnectSocket()` (logout) | `ended` |

- **Server events:** each of the nine notice events → `invalidationsFor(event, payload)` → batcher.
- **Rooms:** `join(id)` / `leave(id)` with reference counts (P8). Emits with a 5 s ack timeout (`socket.timeout(5000).emitWithAck`). `NOT_FOUND`, `VALIDATION_ERROR`, `TOO_MANY_ROOMS` remove the id from the tracked set and are logged to the console; the page itself shows its own REST 404.
- **Reconnect:** on every `connect` after the first, re-send `incident:join` for each tracked id, then queue the reconnect key list (spec §9.2 last row).
- **`ended`:** `invalidateQueries({ queryKey: ['auth','me'] })`. The REST `401` or `403 PASSWORD_CHANGE_REQUIRED` then routes the user (auth plan §5.1). No reconnect attempt; Socket.IO does not retry after a server middleware error or `io server disconnect`.

### 5.4 `realtime-invalidation.ts`

Pure function returning `{ queryKey, exact }[]`, exactly spec §9.2. `exact: true` only for the header key `['incidents','detail',id]`. Never returns `['auth','me']`, `['users',…]`, `['services',…]` or `['actions','mine',…]`. `RECONNECT_KEYS` is the reconnect row.

### 5.5 React pieces

- `RealtimeProvider`: inside `RequireAuth` → `RequirePasswordChanged`. Uses `useMe()`; when `me` is loaded and `mustChangePassword` is false, calls `connectSocket()`; on unmount, `disconnectSocket()`. Creates the realtime client once with the app's `queryClient`.
- `useIncidentRoom(id)`: `useEffect` → `join(id)`, cleanup `leave(id)`.
- `useConnectionStatus()`: state from the store.
- `ConnectionBanner`: shows "Live updates paused, reconnecting…" when state has been `reconnecting` for 3 s; hides on `connected`. Polite `aria-live` region. Nothing shown for `connecting`, `connected`, `ended` (OQ-4).
- Unsaved forms (UC-4): feature forms set React Hook Form `defaultValues` once when opened and do not pass the `values` prop, so a refetch never resets a form being edited. Checked by one component test in this module against the incident edit form.

## 6. Testing Approach

Detailed cases go in `testcases.md`.

| Level | Tool | What |
|-------|------|------|
| Unit | Vitest | `mapDomainEvent` for E1–E17 and bad input; catalog type test; shared schemas; `invalidationsFor`; batcher (fake timers); connection-state transitions |
| Socket auth | Vitest + test DB | `authenticateSocket` and `findInvalid` against real `sessions` / `users` rows, injected clock |
| Real-time integration | Vitest + `socket.io-client` + test DB | Real HTTP server on port 0, real auth. Helpers: `startTestServer()` (app + gateway + Supertest agent on the same server), `connectAs(user, { origin? })` (logs in, passes the cookie in `extraHeaders`), `waitForEvent(socket, name, ms = 1000)`, `expectNoEvent(socket, name, ms = 300)` |
| Conformance | Same | Each REST action of spec §5.1 performed through the API produces the listed socket event, rooms and `data` (proves owner modules emit the contract) |
| Delivery time | Vitest, separate script `npm run test:perf -w apps/api` | 50 sockets, 200 domain events, p95 and max from `eventBus.emit` to receipt; fails if p95 ≥ 1000 ms |
| Frontend | Vitest + RTL | Hooks and banner with a fake socket (`EventEmitter` with `emitWithAck`) and a real `QueryClient` |
| End-to-end | Playwright, two browser contexts | RT-1, RT-2, RT-3, RT-4 journeys on the Docker stack |

Time-based server cases (session expiry, sweep) use the injected clock and `runSessionSweep()`. Client timers (3 s banner, 100 ms batch) use Vitest fake timers.

## 7. Risks and Trade-offs

| Topic | Choice | Trade-off |
|-------|--------|-----------|
| Notices + REST refetch (OQ-2) | No data leaks over the socket; one access check | One refetch per event per active viewer. ~50 small GETs per change at full demo load |
| 30 s sweep (OQ-3) | No change to approved auth files | Up to 30 s of id/enum notices after logout in another tab, admin reset or expiry |
| Own cookie parsing (P1) | Socket never rolls the session | ~40 lines that mirror `express-session`'s cookie format; covered by tests with real signed cookies from `loginAs` |
| Internal `user:<id>` room (P3) | One-line disconnect of all a user's sockets | A room name clients could guess; harmless because there is no client API to join rooms by name |
| No ack on unexpected handler error | Ack codes stay exactly spec §7.4 | Client waits up to 5 s before giving up on that join |
| One Node process | No Redis adapter (`CONTEXT.md` §3) | Horizontal scaling needs an adapter later (spec §13) |

## 8. Changes to Approved Files

None beyond the spec §12 items already signed off:
1. `CONTEXT.md` §6.6 / §6.8 / contract C5–C6 wording (spec §12 items 1–2): to be applied with the cross-module contract update of `CONTEXT.md`.
2. `modules/auth/spec.md` §9.1 note *"`authenticateSocket` and `sessionChecker` are implemented in the `realtime` build"* (spec §12 item 3): to be applied with the same update.

## 9. Next Step

Approved. Next: `modules/realtime/tasks.md`.
