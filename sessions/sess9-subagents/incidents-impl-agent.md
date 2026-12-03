# Session 9 (subagent): incidents module implementation

Agent: Claude Sonnet 5.5 subagent, launched by the main session to implement `modules/incidents/tasks.md` (2nd of 7 modules).
Date: 2026-12-03. Branch: `main` (no branches, no worktrees).

## 1. Task prompt (abridged)

Implement every task in `modules/incidents/tasks.md` in order (backend and frontend), after reading `CLAUDE.md`, `CONTEXT.md`
and the approved `modules/incidents/{spec,plan,tasks,testcases}.md`, plus the parts of `timeline-postmortem` and `people`
that the incidents build creates early (`TimelineEntry`, `timelineService.record`, `postmortemGate` stub, minimal
`Participant`, `participantService` reads, `addInitialCommander`, the real `CommanderCheck`). Follow plan file names and
signatures; later modules build on contract C3. Interfaces from the auth build were given (`createApp(deps, services)`,
`transactions.run`, `AppError` helpers, `validate`, test helpers, web `mock-api`/`render`).

Rules: one Conventional Commit per task with the `Co-Authored-By` line, `git pull --ff-only` then `git push origin main`
after each, stage only the task's paths, tick the checkbox in the task's commit, no branches or worktrees, no secrets, leave
`sessions/incidents-duplicate-session-14eda2a5.md` alone, keep lint/typecheck/runnable tests green. No Postgres or Docker is
available: write the integration tests anyway, run what can run, never fake results. Finish with this export and a short report.

A coordinator message mid-run reported that I had stalled with the frontend files uncommitted; I resumed, verified and committed
them task by task, and wrote the remaining test files in smaller chunks.

## 2. Environment found

| Check | Result |
|-------|--------|
| Node | v24.15.0 |
| `psql`, `docker`, `pg_ctl` | not found |
| Port 5432 | closed |

No database was available, so every test that needs Postgres was written but never executed. I did not try to install or launch a database.

## 3. Chronological log

| Task | Commit | What was done |
|------|--------|---------------|
| T-1.1 | `0830cc3` | Shared enums, Zod schemas (limits, multi-value query params, ref schema), view types, error codes; 15 tests |
| T-1.2 | `6c156e9` | `isActiveStatus`, `allowedNextStatuses`, number format/parse, `incidentDuration`, plus a small `formatDuration`; 10 tests |
| T-1.3 | `905bb1b` | `TimelineEntryType` (17), per-type `details` schemas, `TimelineEntryView`, `formatTimelineEntry`; early `ActionType`/`ActionStatus`/`PostmortemStatus` enums; 13 tests |
| T-1.4 | `d4f90ed` | `incidents.domain.ts`; 18 tests, 100% line and branch coverage of the file (measured) |
| T-1.5 | `cb29d36` | Prisma models + hand-written migration (sequence, `lower(name)` unique index, one-commander partial index); DB tests written |
| T-2.1 | `7ab1059` | `userService.getSummariesByIds` (active and inactive users, one query) |
| T-2.2 | `3c80db4` | `participantService` (factory) reads + `addInitialCommander`; `insertIncident`/`addParticipant` test helpers |
| T-2.3 | `d0d628a` | `timelineService.record/list`, `postmortemGate` stub, `timeline.entry-created` event; `pendingEventsFor(tx)` in `common/db.ts` |
| T-2.4 | `632613b` | `createServices` builds participant/timeline/incident/catalog services; real `CommanderCheck` is the default |
| T-3.1 | `09791c9` | Catalog endpoints, `SERVICE_NAME_TAKEN`, `createService`/`createCatalog` helpers |
| T-3.2 | `7353542` | `incidentService` ports (`lockForUpdate` with `FOR UPDATE`, `assertWritable`, `canView`) |
| T-3.3 | `ab3effe` | Declare in one transaction; `declareAs` helper; four `incident.*` events |
| T-3.4 | `5595817` | Detail by UUID or number with `viewer` |
| T-3.5 | `d8793c7` | List: raw SQL page of ids (active first), batch IC lookup |
| T-3.6 | `d3b7f5e` | Stats, registered before `/:ref` |
| T-3.7 | `1cce55d` | Timeline read endpoint; shared `timelineQuerySchema` |
| T-3.8 | `dddfaf8` | Change severity (write flow: lock, role, closed check, no-op rule) |
| T-3.9 | `4a3aa60` | Change status with lifecycle rules, timestamps, close gate in the transaction |
| T-3.10 | `73ff6de` | Replace services |
| T-3.11 | `023afb2` | Edit title and summary |
| T-3.12 | `14bb7eb` | `listForStatusView`; `modules/incidents/index.ts` |
| T-3.13 | `acf5916` | Seed: 6 services, 6 incidents built through service functions with a stepped clock |
| T-4.1 | `c9a62c8` | API calls, hooks and keys, slot registry, status-change hook, badges, `Duration`, `ServicePicker`; 12 tests |
| T-4.2 | `5f56ee9` | Dashboard, nav (Dashboard, Incidents, Services, Users), `IncidentsTable`; home page removed; 4 tests, 3 auth tests updated |
| T-4.3 | `500ced7` | List page with filters/sort/page in the URL; 6 tests |
| T-4.4 | `ea5260e` | Declare page; 6 tests |
| T-4.5 | `4f759f7` | Detail header, severity/status controls, close dialog, errors; 10 tests |
| T-4.6 | `9da44fd` | Summary, services panel and dialog, `TimelineList`; 6 tests |
| T-4.7 | `1baef91` | Services admin page; 6 tests |
| T-4.8 | `8b09a02` | `e2e/incidents.spec.ts` (TC-4.8-01..07, 8 Playwright tests); lists correctly, not run |
| T-4.9 | `541f7c8` | README section; left `[~]` |

## 4. Verification commands and real outcomes

Final run on `main` at `541f7c8`:

| Command | Outcome |
|---------|---------|
| `npm run lint` | clean |
| `npm run typecheck` | clean in shared, api, web |
| `npm run build` | ok (web `vite build` built) |
| `npx prettier --check .` | all files formatted |
| `npm test -w packages/shared` | 5 files, 52 tests passed |
| `npm run test:unit -w apps/api` | 7 files, 60 tests passed |
| `npm test -w apps/web` | 15 files, 115 tests passed |
| `npm test -w apps/api` (all projects) | fails in global setup: `P1001 Can't reach database server at localhost:5432` |
| `vitest --coverage` on `incidents.domain.ts` (unit project) | 100% statements, branches, functions, lines |
| `npx playwright test --list` | 16 tests in 3 files listed (incidents.spec.ts parses) |
| `prisma validate`, `prisma generate`, `prisma migrate diff` | ok; the migration SQL was composed from the diff and never applied |
| `SEED_ADMIN_EMAIL= tsx prisma/seed.ts` | prints the missing-variable message (the new seed imports load) |

Not run (need Postgres or Docker): about 176 integration test cases in 21 new or extended `*.api.test.ts` / `*.int.test.ts`
files (data model, people, timeline record/list/endpoint, catalog, ports and the two lock-blocking cases, declare, detail,
list, stats, severity, status including both concurrency cases, services edit, details edit, status-view, seed), the 80%
backend coverage gate (TC-3.13-04), the Playwright journeys TC-4.8-01..07, and `docker compose up` (TC-4.9-02).

## 5. Deviations and choices

1. **Tick policy.** Tasks whose done-when needs a database are ticked because code and tests exist, and each commit message says
   the tests were not run. T-4.9 is `[~]`.
2. **`record(tx, input)` queue.** `common/db.ts` keeps a WeakMap from each `tx` started by `TransactionRunner.run` to its
   after-commit queue (`pendingEventsFor`). `record` throws if the `tx` did not come from the runner, so it must run inside
   `services.transactions.run`.
3. **File name.** People early part is `participants.service.ts` / `participants.repository.ts` (as `tasks.md` says); the people
   plan says `people.service.ts`. It is a factory (`createParticipantService`) exported from `modules/people/index.ts`.
4. **`ServiceSnapshot`.** The timeline `{ id, name }` snapshot type is named `ServiceSnapshot`, because `ServiceRef` is already the
   incident view type (`{ id, name, isActive }`).
5. **Early enums.** `ActionType`/`ActionStatus` (`packages/shared/src/actions/enums.ts`) and `PostmortemStatus`
   (`postmortem/enums.ts`) were created now because the timeline `details` schemas need them. The actions and postmortem builds
   should extend those files, not redefine the enums.
6. **Wiring.** `commanderCheck` default in `createServices` is the real one (lazy reference breaks the userService/participantService
   cycle), so `server.ts` needed no change. `AppServices` now has `incidentService`, `servicesService`, `participantService`,
   `timelineService`, `postmortemGate`; `AppDeps` accepts `postmortemGate` for tests.
7. **Timeline controller** takes two services (incident existence, then list) to avoid an incident/timeline dependency cycle.
8. **Ports return `Date`s** (`IncidentCore`, `StatusViewIncident`), not ISO strings.
9. **Status view ordering.** `listForStatusView(ACTIVE)` is newest first as in the approved incidents plan. The communications plan
   (P2, §9 item 1) wants severity first; that needs a change when `communications` is built.
10. **Extras.** `formatDuration` (shared), `STATUS_LABELS`/`ROLE_LABELS`, `IncidentsTable` (built in T-4.2, reused in T-4.3), test
    helper `insertIncident` created in T-2.2 (needed earlier than T-3.2), `truncateAll`/`ALL_TABLES` in the DB test helper.
11. **Web.** Home page replaced by the dashboard; auth tests that looked for the old heading now look for "Dashboard". Severity and
    status changes use a select plus a button (not a menu that fires on selection) so the optional note can be typed first.
12. **Seed.** `Legacy Reports` is created active, linked to the closed SEV4 incident, then archived in the same run.
13. **Test environment.** Prisma model delegate spies (`vi.spyOn(prisma.user, 'findMany')`) assume Prisma returns a cached delegate
    object; unverified without a database.

## 6. Open issues

- Run everything once against a real Postgres (`docker compose up db`, then `npm test`, `npm run test:coverage -w apps/api`,
  seed, `npm run test:e2e`) and fix what fails. Riskiest: the raw SQL (list ordering with enum casts, services `ILIKE ... ESCAPE`,
  `FOR UPDATE`), the migration SQL, the `P2002` codes for the raw unique indexes, the lock-blocking and concurrency tests.
- Confirm the 80% line coverage gate on `src/modules/**` (unit tests alone do not reach it).
- `docker compose up` was never executed.
- Communications ordering note (item 9).
