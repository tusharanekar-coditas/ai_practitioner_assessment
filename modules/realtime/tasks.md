# modules/realtime/tasks.md — Live Updates: Work Items

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 2 (Construction), step 3 of 4
Generated from: [`plan.md`](./plan.md) (approved). Requirements: [`spec.md`](./spec.md) (approved). Conventions: [`CONTEXT.md`](../../CONTEXT.md).

---

## How to Use This File

- Tasks run **in order**. A task starts only when the tasks it depends on are done.
- One task = one commit: `<type>(realtime): <task title> [T-x.y]`.
- **Done when** lists what must be true. The matching test cases are in `testcases.md` and must pass before the task is done.
- Keep changes inside the task's files. Files outside `src/realtime/` and `lib/` are listed in plan §4.8; anything else needs a stop and a question.
- Precondition: the six earlier modules are built (`CONTEXT.md` §9), so their domain events and `incidentService.canView` exist.
- Status: `[ ]` to do, `[~]` in progress, `[x]` done.

## Summary

| Phase | Tasks | Result |
|-------|-------|--------|
| 1 — Contract and socket auth | T-1.1 – T-1.5 | Shared types, catalog check, pure mapper, `authenticateSocket`, `sessionChecker` |
| 2 — Gateway | T-2.1 – T-2.6 | Socket.IO server live in the API: auth, rooms, fan-out, session end, conformance, delivery time |
| 3 — Web client | T-3.1 – T-3.5 | Pages update live, reconnect and re-sync, banner |
| 4 — End-to-end and wrap-up | T-4.1 – T-4.2 | Two-user journeys pass; module checked end to end |

---

## Phase 1 — Contract and Socket Auth (plan §3)

### [ ] T-1.1 Shared realtime types and schemas
- **Depends on:** —
- **Files:** `packages/shared/src/realtime.ts`, `packages/shared/src/index.ts`
- **Do:** every export in plan §3.1: room helpers, envelope and data types, enums of changes, typed client/server event maps, `incidentRoomRequestSchema` (strict, UUID), ack, error code and `session:ended` types, `CLIENT_EVENTS`.
- **Covers:** spec §4.2, §5.2, §7
- **Done when:** `npm run build -w packages/shared` succeeds; schema unit tests pass.

### [ ] T-1.2 Domain event catalog check
- **Depends on:** T-1.1
- **Files:** `apps/api/src/realtime/catalog.ts`, `apps/api/src/realtime/__tests__/catalog.test-d.ts`
- **Do:** `REALTIME_DOMAIN_EVENTS` (18 names, spec §5.1); type test that each is a key of `DomainEvents` with at least the spec §5.1 fields plus `incidentId`, `actorId`, `occurredAt` (E17: `userId`). If one is missing, **stop** and raise it against the owner module's spec.
- **Covers:** spec §5.1, RT-R7, contract C5
- **Done when:** `vitest --typecheck` passes for the catalog test.

### [ ] T-1.3 Pure domain event mapper
- **Depends on:** T-1.2
- **Files:** `apps/api/src/realtime/map-domain-event.ts`
- **Do:** `mapDomainEvent(name, payload): Emission[]` per plan §3.3: E1–E16 mapping, field whitelist, E10 double emission, `[]` for unknown names, E17 and payloads without `incidentId`.
- **Covers:** RT-1, RT-2, RT-R7, RT-R8, RT-R16, spec §5
- **Done when:** mapper unit tests pass with 100% branch coverage of this file.

### [ ] T-1.4 `authenticateSocket`
- **Depends on:** T-1.1
- **Files:** `apps/api/src/modules/auth/socket-auth.ts`, `apps/api/package.json` (`cookie`, `cookie-signature`)
- **Do:** `createSocketAuthenticator({ prisma, config, clock })` per plan §3.4 steps 1–5. No writes to the session.
- **Covers:** RT-4, RT-R1, RT-R15, AU-R1, AU-R6
- **Done when:** socket-auth tests pass with real signed cookies from `loginAs`, including tampered, expired, inactive, must-change-password and "no session write" cases.

### [ ] T-1.5 `sessionChecker.findInvalid`
- **Depends on:** T-1.4
- **Files:** `apps/api/src/modules/auth/socket-auth.ts`
- **Do:** `createSessionChecker({ prisma, clock }).findInvalid(entries)`: one query, rules in plan §3.4, `[]` for empty input without a query.
- **Covers:** RT-R13, RT-R5
- **Done when:** checker tests pass for each invalid reason, a mixed batch, and the one-query rule.

---

## Phase 2 — Gateway (plan §4)

### [ ] T-2.1 Gateway shell and handshake
- **Depends on:** T-1.4, T-1.5
- **Files:** `apps/api/src/realtime/{gateway.ts,config.ts,handshake.ts}`, `apps/api/src/server.ts`, `apps/api/package.json` (`socket.io`; dev `socket.io-client`), `apps/api/test/helpers/realtime.ts`
- **Do:** `createRealtimeGateway(deps)` returning `{ io, close, runSessionSweep }` (sweep body comes in T-2.4); server options from plan §4.2; `allowRequest` origin check; `io.use` handshake middleware (origin, `authenticateSocket`, `socket.data`); join `incidents` and `user:<id>` on connect; connect/disconnect/refusal logs; wire into `server.ts` with SIGTERM `close()`. Test helpers `startTestServer`, `connectAs`, `waitForEvent`, `expectNoEvent`.
- **Covers:** RT-4, RT-R1, RT-R2, RT-R4, RT-R15, UC-1
- **Done when:** UC-1 handshake tests pass (accepted, each refusal code, foreign origin, session not extended, socket in `incidents`).

### [ ] T-2.2 Join, leave and ignored client events
- **Depends on:** T-2.1
- **Files:** `apps/api/src/realtime/room-handlers.ts`, `apps/api/src/realtime/gateway.ts`
- **Do:** `incident:join` with the plan §4.4 check order; `incident:leave` (idempotent); no-ack and unknown events logged at `warn` and ignored; unexpected errors logged, no ack.
- **Covers:** RT-1, RT-R3, RT-R4, RT-R5, RT-R6, UC-3, UC-7
- **Done when:** UC-3 and UC-7 tests pass, including `VALIDATION_ERROR`, `NOT_FOUND`, `TOO_MANY_ROOMS` (also with parallel joins), `UNAUTHENTICATED` + `session:ended`, Closed incident joinable, idempotent join/leave.

### [ ] T-2.3 Domain event fan-out
- **Depends on:** T-1.3, T-2.2
- **Files:** `apps/api/src/realtime/fan-out.ts`, `apps/api/src/realtime/gateway.ts`
- **Do:** subscribe to the catalog (except `user.deactivated`); `io.to(rooms).emit` per emission; try/catch with `realtime.fan-out-failed`; `close()` unsubscribes.
- **Covers:** RT-1, RT-2, RT-R9, RT-R10, RT-R11, RT-R16, UC-2, UC-4
- **Done when:** fan-out tests pass: right rooms get each event once, other rooms get none, actor's own sockets get it, a throwing mapper does not affect the emitter, no events after `close()`.

### [ ] T-2.4 Session end: deactivation and sweep
- **Depends on:** T-2.3
- **Files:** `apps/api/src/realtime/session-end.ts`, `apps/api/src/realtime/gateway.ts`
- **Do:** `user.deactivated` → `disconnectUser(userId, 'USER_DEACTIVATED')`; `runSessionSweep()` per plan §4.6 (single batch, no overlap, errors logged); `unref`'d interval cleared in `close()`.
- **Covers:** RT-4, RT-R12, RT-R13, AU-R12, UC-6
- **Done when:** UC-6 tests pass: deactivation ends all of the user's sockets within 1 s with the right reason; sweep ends sockets for logout elsewhere, admin reset, other-device password change and expiry; valid sockets untouched; one query per sweep.

### [ ] T-2.5 Catalog conformance through the REST API
- **Depends on:** T-2.4
- **Files:** `apps/api/src/realtime/__tests__/conformance.realtime.test.ts`
- **Do:** for each row E1–E16 of spec §5.1, perform the REST action as a logged-in user and assert the socket event, its rooms (via one socket in `incidents` only and one in `incident:<id>` only) and its `data` keys. Assert the paired `timeline:created` where the action writes a timeline entry. A failing row is raised against the emitting module, not patched here.
- **Covers:** RT-1, RT-2, RT-R5, RT-R8, UC-2, UC-4, spec §5
- **Done when:** every row passes; no `data` contains a key outside spec §5.2.

### [ ] T-2.6 Delivery time check
- **Depends on:** T-2.3
- **Files:** `apps/api/src/realtime/__tests__/latency.perf.test.ts`, `apps/api/package.json` (`test:perf` script)
- **Do:** 50 authenticated sockets in `incidents` and one `incident:<id>`; emit 200 domain events on the bus; record receipt times; print p50/p95/max.
- **Covers:** NFR-3, RT-R17, UC-8
- **Done when:** `npm run test:perf -w apps/api` passes with p95 < 1000 ms on the local stack; the numbers are pasted into the task commit message.

---

## Phase 3 — Web Client (plan §5)

### [ ] T-3.1 Socket client and connection state
- **Depends on:** T-1.1
- **Files:** `apps/web/src/lib/socket.ts`, `apps/web/src/lib/realtime.ts` (state store only), `apps/web/package.json` (`socket.io-client`), `apps/web/vite.config.ts` (`ws: true`)
- **Do:** one typed client per tab with plan §5.2 options; `connectSocket`, `disconnectSocket`, `restartSocket`; state store and transitions from plan §5.3 table.
- **Covers:** RT-3, spec §4.4
- **Done when:** state-transition tests pass with a fake socket; the dev proxy upgrades `/socket.io` to WebSocket.

### [ ] T-3.2 Invalidation map and batcher
- **Depends on:** T-1.1
- **Files:** `apps/web/src/lib/{realtime-invalidation.ts,invalidation-batcher.ts}`
- **Do:** pure `invalidationsFor(event, payload)` and `RECONNECT_KEYS` exactly as spec §9.2; 100 ms batcher keyed by `[queryKey, exact]`.
- **Covers:** RT-1, RT-2, RT-3, spec §9.2, NFR-3
- **Done when:** unit tests pass for every row of spec §9.2, the "never invalidated" keys, and batch merging with fake timers.

### [ ] T-3.3 Realtime client: events, rooms, reconnect, session end
- **Depends on:** T-3.1, T-3.2
- **Files:** `apps/web/src/lib/realtime.ts`
- **Do:** `createRealtimeClient({ socket, queryClient })`: server events → invalidations; ref-counted `join`/`leave` with 5 s ack timeout; rejoin + `RECONNECT_KEYS` on reconnect; `session:ended` and auth `connect_error` → `ended` + `['auth','me']` invalidation, no retry.
- **Covers:** RT-1, RT-3, RT-4, UC-3, UC-5, UC-6
- **Done when:** client tests pass with a fake socket and a real `QueryClient`.

### [ ] T-3.4 Provider, hooks, logout and password-change wiring
- **Depends on:** T-3.3
- **Files:** `apps/web/src/app/realtime/{RealtimeProvider.tsx,useIncidentRoom.ts,useConnectionStatus.ts}`, `apps/web/src/app/layout.tsx`, `apps/web/src/features/auth/hooks/{useLogout.ts,useChangePassword.ts}`, incident detail page in `apps/web/src/features/incidents/`
- **Do:** provider connects only when `me` is loaded and needs no password change; `useIncidentRoom` join on mount / leave on unmount; `useConnectionStatus`; logout disconnects before redirect (RT-R14); password change restarts the socket (spec R9); detail page calls `useIncidentRoom(id)`; check the incident edit form keeps unsaved input on refetch.
- **Covers:** RT-1, RT-4, RT-R14, UC-1, UC-3, UC-4, UC-6, spec R9
- **Done when:** provider, hook and wiring component tests pass.

### [ ] T-3.5 Connection banner
- **Depends on:** T-3.4
- **Files:** `apps/web/src/app/realtime/ConnectionBanner.tsx`, `apps/web/src/app/layout.tsx`
- **Do:** banner after 3 s in `reconnecting`, hidden on `connected`, nothing for other states; `aria-live="polite"`; works at laptop and tablet widths.
- **Covers:** RT-3, UC-5, OQ-4, NFR-4
- **Done when:** banner tests pass with fake timers.

---

## Phase 4 — End-to-End and Wrap-Up

### [ ] T-4.1 End-to-end journeys
- **Depends on:** T-3.5, T-2.5
- **Files:** `e2e/realtime.spec.ts`, `e2e/helpers/two-users.ts`
- **Do:** two browser contexts (Alice, Bob) on the seeded stack: live list on declare; live detail on severity, status, participant, action, stakeholder update and note; no events for another incident; reconnect after offline; deactivation sends Bob to `/login`; logout stops updates; unauthenticated socket refused.
- **Covers:** RT-1, RT-2, RT-3, RT-4, NFR-3, UC-1 – UC-6
- **Done when:** Playwright suite passes against `docker compose up` + seed.

### [ ] T-4.2 Module wrap-up
- **Depends on:** T-4.1, T-2.6
- **Files:** `README.md`, `modules/realtime/tasks.md`
- **Do:** `npm run lint`, `npm test` (all workspaces, coverage gate), `npm run test:perf -w apps/api`, `npm run test:e2e`, clean `docker compose up`; README "Live updates" section (how it works, how to see the banner); list inputs for `operations.md` (connected-socket count, gateway error logs, sweep failures); tick all tasks.
- **Done when:** all checks green; every test case in `testcases.md` marked passing.

---

## Traceability

| Requirement | Tasks |
|-------------|-------|
| RT-1 | T-1.3, T-2.2, T-2.3, T-2.5, T-3.2, T-3.3, T-3.4, T-4.1 |
| RT-2 | T-1.3, T-2.3, T-2.5, T-3.2, T-4.1 |
| RT-3 | T-3.1, T-3.2, T-3.3, T-3.5, T-4.1 |
| RT-4 / NFR-1 | T-1.4, T-1.5, T-2.1, T-2.2, T-2.4, T-3.3, T-3.4, T-4.1 |
| NFR-3 | T-2.6, T-3.2, T-4.1 |
| NFR-4 | T-3.5 |
| AU-R12 (auth) | T-2.4 |
| Spec R9 | T-3.4 |

## Next Step

Approved. Next: `modules/realtime/testcases.md`.
