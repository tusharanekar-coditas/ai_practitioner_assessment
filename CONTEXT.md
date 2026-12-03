# CONTEXT.md — Incident Management Product

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 1 (Inception)
Source: [`REQUIREMENTS.md`](./REQUIREMENTS.md)

Shared architecture, tech stack and conventions. Every module `spec.md` must refer to this file and stay consistent with it. If a module needs to break a rule here, update this file first (with approval).

---

## 1. Decision Log

Continues the clarification log in `REQUIREMENTS.md` (Q1–Q8).

| # | Question | Decision |
|---|----------|----------|
| Q9 | Database? | PostgreSQL |
| Q10 | Backend framework? | Express + Zod validation |
| Q11 | Data access? | Prisma ORM + Prisma Migrate |
| Q12 | Real-time transport? | Socket.IO |
| Q13 | Frontend tooling / UI? | React + Vite, Tailwind CSS + shadcn/ui |
| Q14 | Repo layout? | Monorepo with npm workspaces: `apps/api`, `apps/web`, `packages/shared` |
| Q15 | Testing? | Vitest (unit + integration), Supertest (API), Playwright (end-to-end) |
| Q16 | Branching? | No worktrees or feature branches. Commit and push directly to `main` (changed by product owner 2026-12-03; see `CLAUDE.md` Git Workflow) |

## 2. Tech Stack

| Layer | Choice | Notes |
|-------|--------|-------|
| Language | TypeScript 5 (`strict: true`) | Used in every package |
| Runtime | Node.js 22 LTS | |
| Backend | Express 5 | REST JSON API |
| Validation | Zod | Schemas live in `packages/shared`, used by API and web |
| Database | PostgreSQL 16 | |
| ORM | Prisma | Schema in `apps/api/prisma/schema.prisma` |
| Auth | Server-side sessions (`express-session` + Postgres store), password hashing with `argon2` | httpOnly, SameSite=Lax cookie. Deactivating a user ends their sessions at once |
| Real-time | Socket.IO 4 | Same session cookie authenticates the socket |
| Frontend | React 19 + Vite | |
| Routing | React Router | |
| Server state | TanStack Query | Socket events update or invalidate the query cache |
| UI | Tailwind CSS + shadcn/ui | |
| Forms | React Hook Form + Zod resolver | |
| Tests | Vitest, Supertest, Playwright | |
| Lint / format | ESLint + Prettier | |
| Local run | Docker Compose (Postgres + API + web) | |

## 3. Architecture

```
 Browser (React SPA)
   |  REST /api/v1 (JSON, session cookie)       |  Socket.IO (session cookie)
   v                                            v
 +--------------------------------------------------------------+
 | apps/api  (Express + Socket.IO, one Node process)            |
 |                                                              |
 |  routes -> controllers -> services (domain) -> repositories  |
 |                              |                    |          |
 |                              v                    v          |
 |                        event bus ------> realtime gateway    |
 +--------------------------------------------------------------+
                                  |
                                  v
                            PostgreSQL
```

### 3.1 Layers (backend)

| Layer | Does | Must not |
|-------|------|----------|
| **routes** | Map URL + method to controller, attach auth middleware | Hold logic |
| **controllers** | Parse and validate input (Zod), call one service, shape the HTTP response | Touch Prisma |
| **services** | Business rules, authorization checks, transactions, timeline writes, emitting domain events | Know about HTTP or sockets |
| **domain** | Pure functions and types: lifecycle transitions, role rules, close gate | Do I/O. Kept pure so they are easy to unit test (NFR-5) |
| **repositories** | Prisma queries | Hold business rules |
| **realtime gateway** | Subscribe to domain events, push them to the right Socket.IO rooms | Change state |

### 3.2 Key flows

- **State change:** the service checks permissions, applies the domain rule, writes the change **and** its timeline entry in one DB transaction (NFR-2), then emits a domain event **after commit**.
- **Live push:** the gateway maps a domain event to a socket event and sends it to rooms `incident:<id>` and/or `incidents` (list and stakeholder views).
- **Reconnect (RT-3):** on reconnect the client rejoins its rooms and refetches current state over REST (TanStack Query invalidation). Sockets carry change notices; REST stays the source of truth.

## 4. Repository Layout

```
/
├── CLAUDE.md, REQUIREMENTS.md, CONTEXT.md, operations.md
├── modules/<name>/{spec,plan,tasks,testcases}.md   # AI-DLC docs
├── sessions/sessN.md                               # session exports
├── docker-compose.yml
├── package.json                                    # npm workspaces root
├── apps/
│   ├── api/
│   │   ├── prisma/{schema.prisma, migrations/, seed.ts}
│   │   └── src/
│   │       ├── app.ts, server.ts
│   │       ├── common/        # errors, auth middleware, logger, db client, event bus
│   │       ├── realtime/      # Socket.IO gateway
│   │       └── modules/<module>/
│   │           ├── <module>.routes.ts
│   │           ├── <module>.controller.ts
│   │           ├── <module>.service.ts
│   │           ├── <module>.repository.ts
│   │           ├── <module>.domain.ts
│   │           └── __tests__/
│   └── web/
│       └── src/
│           ├── app/           # router, providers, layout
│           ├── lib/           # api client, socket client, query client
│           ├── components/ui/ # shadcn/ui components
│           └── features/<module>/  # pages, components, hooks
├── packages/
│   └── shared/src/            # Zod schemas, enums, DTO types, socket event types
└── e2e/                       # Playwright tests
```

Backend module folders match the AI-DLC modules: `auth`, `incidents`, `people`, `communications`, `actions`, `timeline-postmortem`. `realtime` lives in `src/realtime/` on the backend and `lib/` on the frontend.

A module with more than one resource may split files by resource prefix, e.g. `auth.service.ts` and `users.service.ts` in `modules/auth`.

## 5. Core Entities (overview)

The detailed fields belong in each module's `spec.md`. This table fixes **which module owns each entity**, so modules don't overlap.

| Entity | Owner module | Purpose |
|--------|--------------|---------|
| `User` | auth | Account, app role (`ADMIN`/`MEMBER`), active flag |
| `Session` | auth | Server-side session store |
| `Service` | incidents | Service catalog entry |
| `Incident` | incidents | Title, readable number, severity, status, summary, timestamps |
| `IncidentService` | incidents | Incident ↔ affected service link |
| `Participant` | people | User ↔ incident with one incident role |
| `StakeholderUpdate` | communications | Message + status/severity snapshot |
| `ActionItem` | actions | Title, owner, type, status, due date, incident link, optional postmortem link |
| `TimelineEntry` | timeline-postmortem | Append-only event log (auto + manual) |
| `TimelineNoteRevision` | timeline-postmortem | Previous versions of edited timeline notes |
| `Postmortem` | timeline-postmortem | Template sections + status |

Other modules write timeline entries only through the `timeline-postmortem` service API (`timelineService.record(...)`), never through Prisma directly.

## 6. Conventions

### 6.1 Naming

| Thing | Convention | Example |
|-------|------------|---------|
| Files | kebab-case, dotted role suffix | `incidents.service.ts` |
| Types / classes / React components | PascalCase | `IncidentStatus`, `IncidentHeader` |
| Variables / functions | camelCase | `changeSeverity` |
| Enum values | UPPER_SNAKE | `SEV1`, `INVESTIGATING`, `COMMS_LEAD` |
| DB tables / columns | Prisma models PascalCase, mapped to snake_case | `@@map("timeline_entries")` |
| URLs | lower-case plural nouns, kebab-case | `/api/v1/incidents/:id/action-items` |

### 6.2 Shared enums (in `packages/shared`)

- `AppRole`: `ADMIN`, `MEMBER`
- `IncidentRole`: `COMMANDER`, `COMMS_LEAD`, `RESPONDER`, `OBSERVER`
- `Severity`: `SEV1`, `SEV2`, `SEV3`, `SEV4`
- `IncidentStatus`: `INVESTIGATING`, `IDENTIFIED`, `MONITORING`, `RESOLVED`, `CLOSED`
- `ActionStatus`: `OPEN`, `IN_PROGRESS`, `DONE`, `CANCELLED`
- `ActionType`: `MITIGATION`, `FOLLOW_UP`
- `PostmortemStatus`: `DRAFT`, `IN_REVIEW`, `PUBLISHED`

### 6.3 IDs and time

- Primary keys: UUID v4.
- Incidents also get a readable number from a DB sequence, shown as `INC-0042` (INC-3).
- All timestamps stored as `timestamptz` in UTC and sent as ISO 8601 strings with `Z`. The web app formats them in the browser's local timezone (NFR-6).
- Calendar dates without time (e.g. action `dueDate`) are stored as Postgres `date` and sent as `YYYY-MM-DD`, with no timezone. They are compared with the viewer's local date.

### 6.4 REST API

- Base path `/api/v1`. JSON bodies only.
- Every endpoint needs a valid session except `POST /api/v1/auth/login` (NFR-1, AUTH-3).
- Request bodies, params and queries are validated with the shared Zod schemas. Invalid input returns `400`.
- Lists support `?page=&pageSize=` (default 20, max 100) and return `{ items, total, page, pageSize }`.
- Error body, always:

  ```json
  { "error": { "code": "INCIDENT_CLOSED", "message": "Closed incidents are read-only", "details": {} } }
  ```

| HTTP | When |
|------|------|
| 400 | Validation failed (`VALIDATION_ERROR`) |
| 401 | Not logged in (`UNAUTHENTICATED`) |
| 403 | Logged in but role not allowed (`FORBIDDEN`) |
| 404 | Not found (`NOT_FOUND`) |
| 409 | Business rule broken, e.g. bad status transition, close gate (`INVALID_TRANSITION`, `POSTMORTEM_REQUIRED`) |
| 429 | Too many attempts, e.g. login lock (`TOO_MANY_ATTEMPTS`), with `Retry-After` header |

### 6.5 Authorization

- Checked in the **service layer**, never only in the UI (NFR-1).
- Two checks: app role (`requireAdmin`) and incident role (`requireIncidentRole(incidentId, [COMMANDER, ...])`).
- The UI hides actions the user can't take, but the server is the authority.

### 6.6 Real-time events

- Room `incidents`: every logged-in socket joins. Gets list-level events.
- Room `incident:<id>`: joined when the user opens an incident page.
- Event names are `<entity>:<verb>`, e.g. `incident:updated`, `timeline:created`, `participant:changed`, `action:updated`, `stakeholder-update:created`.
- Payload: `{ incidentId, entity, data, occurredAt }`. Event types are defined in `packages/shared`.
- Exact event list is set in the `realtime` module spec.

### 6.7 Logging and errors

- Structured JSON logs with `pino`. Each request gets a request ID, which is added to its log lines.
- Never log passwords, session IDs or cookies.
- A central error handler maps domain errors to the HTTP table above. Unknown errors return `500` with a generic message.

### 6.8 Frontend

- One folder per feature under `src/features/<module>`.
- All server calls go through `lib/api.ts` and TanStack Query hooks. No `fetch` inside components.
- Socket events update the query cache. Components don't subscribe to sockets directly.
- Layout must work at laptop and tablet widths (NFR-4).

### 6.9 Code quality

- TypeScript `strict`. No `any` without a comment saying why.
- ESLint + Prettier run on commit and in CI.
- Commits follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`), scoped by module when relevant: `feat(incidents): add severity change`.

## 7. Testing Strategy

| Level | Tool | Covers | Where |
|-------|------|--------|-------|
| Unit | Vitest | Pure domain rules: lifecycle, role rules, close gate, overdue logic | `apps/api/src/modules/*/__tests__/*.domain.test.ts` |
| Integration / API | Vitest + Supertest + test Postgres | Endpoints, authorization, transactions, timeline writes | `apps/api/src/modules/*/__tests__/*.api.test.ts` |
| Real-time | Vitest + `socket.io-client` | Events reach the right rooms; unauthenticated sockets are refused | `apps/api/src/realtime/__tests__/` |
| Frontend | Vitest + React Testing Library | Key components and hooks | `apps/web/src/**/__tests__/` |
| End-to-end | Playwright | Main user journeys: declare, run, close an incident | `e2e/` |

- Target: ≥ 80% line coverage on backend domain and service code (NFR-5).
- Test cases in each module's `testcases.md` reference requirement IDs (e.g. `INC-5`) so each requirement is traceable to a test.
- Integration tests use a separate database, reset before each test file.

## 8. Local Development

- `docker compose up` starts Postgres, API (port 3000) and web (port 5173) (NFR-7).
- `npm run db:migrate` and `npm run db:seed` create the schema plus seed data: one Admin, sample Members, a service catalog, sample incidents.
- Config comes from environment variables, with a committed `.env.example`. Secrets are never committed.

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Postgres connection string |
| `SESSION_SECRET` | Signs the session cookie |
| `PORT` | API port |
| `WEB_ORIGIN` | Allowed CORS / Socket.IO origin |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | First Admin account (AUTH-5) |
| `SEED_DEMO_PASSWORD` | Password of seeded demo Members |
| `NODE_ENV` | `development`, `test` or `production` (e.g. turns on `Secure` cookies) |

## 9. Module Build Order

Same order as `REQUIREMENTS.md` §12. Each module goes `spec.md` → `plan.md` → `tasks.md` → `testcases.md` → code, with approval at each gate.

1. `auth`
2. `incidents`
3. `people`
4. `actions`
5. `communications`
6. `timeline-postmortem`
7. `realtime`

Note: `timeline-postmortem` is built 6th, but the earlier modules record timeline events. So the `TimelineEntry` model and the `timelineService.record(...)` interface are created during the `incidents` build (code inside `modules/timeline-postmortem/`), and `timeline-postmortem` adds manual notes, filtering and postmortems on top of them. The same holds for `people`: the minimal `Participant` model and `participantService` read functions are created during the `incidents` build inside `modules/people/` (see §10 C3). Likewise, the domain event bus is set up in Phase 0 (Foundation) of the `auth` module, since `auth` emits `user.deactivated`. Later modules add their own events and `realtime` only needs to subscribe.

## 10. Cross-Module Contract

Added 2026-12-03 (approved with the `incidents` spec). Every module spec follows it. Details live in the owning module's spec.

### C1. Check order on every endpoint

`401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` → `404 NOT_FOUND` → `403 FORBIDDEN` → `409` business rules. A `400` that needs the DB (e.g. `INVALID_SERVICE`) comes after `403`.

### C2. Terms

- **Active incident**: status `INVESTIGATING`, `IDENTIFIED` or `MONITORING`.
- **Open incident**: any status except `CLOSED`.
- Every logged-in user can view every incident (list, detail, timeline, actions, stakeholder updates).
- App role `ADMIN` never grants an incident role implicitly.

### C3. Service owners

| Owner | Service object | Functions other modules use |
|-------|----------------|-----------------------------|
| incidents | `incidentService` | `getIncidentOrThrow(id, { tx? })`, `lockForUpdate(tx, id)`, `assertWritable(tx, id)` (lock + `409 INCIDENT_CLOSED`), `canView(userId, id)`, `listForStatusView(...)`. Owns `INCIDENT_CLOSED`, `INVALID_TRANSITION` (`details { from, to, allowed }`, reused by other state machines), `POSTMORTEM_REQUIRED`, `INVALID_SERVICE`, `SERVICE_NAME_TAKEN` |
| people | `participantService` | `getRole`, `requireIncidentRole(incidentId, userId, roles[], { tx? })` (`403`, no status check, no Admin bypass), `getCommander`, `getCommanders`, `listOpenIncidentsCommandedBy` (real auth `CommanderCheck`), `addInitialCommander(tx, incidentId, userId)`. Early part built during `incidents` |
| timeline-postmortem | `timelineService`, `postmortemGate` | `record(tx, { incidentId, type, actorId, details, occurredAt? })` (queues `timeline.entry-created` itself), `formatTimelineEntry`, `canClose(tx, { incidentId, severity })`. Early part built during `incidents` (gate is a stub until then) |
| actions | `actionService` | `createFollowUp(tx, {...})`, `listByPostmortem`, `listByIncident` |
| communications | `stakeholderUpdateService`, `statusViewService` | As in its spec |

`tx` is always the first argument when a function takes one.

### C4. `TimelineEntryType` (complete, in `packages/shared`)

| Owner | Values |
|-------|--------|
| incidents | `INCIDENT_DECLARED`, `SEVERITY_CHANGED`, `STATUS_CHANGED`, `SERVICES_CHANGED`, `INCIDENT_DETAILS_CHANGED` |
| people | `PARTICIPANT_JOINED`, `PARTICIPANT_ADDED`, `PARTICIPANT_ROLE_CHANGED`, `PARTICIPANT_LEFT`, `PARTICIPANT_REMOVED`, `COMMANDER_CHANGED` |
| actions | `ACTION_CREATED`, `ACTION_UPDATED` |
| communications | `STAKEHOLDER_UPDATE_POSTED` |
| timeline-postmortem | `NOTE`, `POSTMORTEM_CREATED`, `POSTMORTEM_STATUS_CHANGED` |

People and services in `details` are `{ id, name }` snapshots. `details` schemas are defined in the timeline-postmortem spec §4.1.

### C5. Domain events

Names `<entity>.<kebab-past-tense-verb>`, emitted on the in-process bus after commit, once per change. Incident-scoped payloads carry `incidentId`, `actorId`, `occurredAt` and no free text. The full catalog and the socket mapping (§6.6 names) are in the `realtime` spec.

### C6. TanStack Query keys

`['auth','me']`, `['incidents','list',filters]`, `['incidents','detail',id]`, `['incidents','detail',id,'participants'|'actions'|'stakeholder-updates'|'timeline'|'postmortem']`, `['stakeholder-status',section]`, `['dashboard']`, `['actions','mine',filters]`, `['postmortems','list',filters]`, `['users',query]`, `['services',query]`. Feature hooks use these keys; `realtime` invalidates by them.

## 11. Next Steps

1. **Gate**: human review and approval of this `CONTEXT.md`.
2. Start `modules/auth/spec.md`.
