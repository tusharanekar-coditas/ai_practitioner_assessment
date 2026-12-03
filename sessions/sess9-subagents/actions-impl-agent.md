# Session 9 (subagent): actions module implementation

Agent: Claude Sonnet 5.5 subagent, launched by the main session to implement `modules/actions/tasks.md` (4th of 7 modules).
Date: 2026-12-03. Branch: `main` (no branches, no worktrees).

## 1. Task prompt (abridged)

Implement every task in `modules/actions/tasks.md` in order (Phase 1 shared contract and data model, Phase 2 backend,
Phase 3 frontend), with the tests of `testcases.md`, after reading `CLAUDE.md`, `CONTEXT.md` (sections 3, 5, 6, 7, 9, 10), the
approved `modules/actions/{spec,plan,tasks,testcases}.md` and the auth, incidents and people agent exports. Facts given
from the earlier builds: `createApp(deps, services)`, `services.requireAuth`, `AppError` helpers, `validate(...)` into
`req.validated`, `services.transactions.run((tx, events) => ...)`, `events.queue` after commit, `DomainEventMap`, the write
order (lock, role check, Closed check, change, `timelineService.record`, event queue), the early shared enums, the test
helpers and the web slot registry.

Rules: one Conventional Commit per task (`<type>(actions): <task title> [T-x.y]`, with the `Co-Authored-By` line),
`git pull --ff-only` then `git push origin main` after each, stage only the task's paths, tick the checkbox in the task's
commit (when a database-dependent done-when cannot be shown, tick only when code and tests are written, and say so), no
branches or worktrees, no secrets, leave `sessions/incidents-duplicate-session-14eda2a5.md` alone. No Postgres or Docker:
write the integration tests as `testcases.md` says, run everything that can run, never fake results, do not install or
launch a database. Stay in scope, record doc flaws and deviations. Write large test files in smaller chunks. Finish with
this export and a short report.

## 2. Environment found

| Check | Result |
|-------|--------|
| Node | v24.15.0 |
| Postgres (port 5432), `docker` | not available: every integration test needs the global setup (`prisma migrate reset`), so none could run |
| Shell | the Bash tool fails to parse long heredocs that contain apostrophes; I used the Write and Edit tools for files |

No database was available, so every integration, race, migration and seed test, and every end-to-end journey, was written
but never executed. I did not try to install or launch a database.

## 3. Chronological log

| Task | Commit | What was done |
|------|--------|---------------|
| T-1.1 | `376bd16` | `packages/shared/src/actions/`: `ACTION_TRANSITIONS`, `canTransition`, `allowedNextActionStatuses`, `isOpenAction`, `isOverdue`, `calendarDateSchema`, `toDbDate`, `fromDbDate`; `index.ts` for the folder; 13 tests (TC-1.1-01..10, incl. `TZ` Los_Angeles and Kolkata) pass |
| T-1.2 | `765a047` | Strict create / follow-up / update / status / query schemas, `actionItemViewSchema` and `ActionItemView`, `ActionErrorCode.INVALID_OWNER`, `ActionEvents` payload types; 17 tests (TC-1.2-01..15) pass. The timeline `ACTION_UPDATED.description` key already existed, so `timeline/details.ts` is unchanged |
| T-1.3 | `8e572a1` | `ActionItem` model, enums in display order, back-relations on `User` and `Incident`; migration `20261203150000_actions` (output of `prisma migrate diff` plus three hand-written CHECK constraints, no FK on `postmortem_id`); `actions.model.int.test.ts` (TC-1.3-01..08) never run |
| T-2.1 | `2505b9c` | `actions.domain.ts` (7 pure functions); 21 unit tests; 100% statements, branches, functions and lines measured |
| T-2.2 | `febf964` | `actions.repository.ts` (`viewSelect`, A5 and A15 orders, `Promise.all` of rows and count), `actions.mapper.ts`, `actions.events.ts`, two entries in `DomainEventMap`, `test/helpers/actions.ts` (`createAction`, `createActionsWorld`, `sideEffectSnapshot`, `expectOneEntry`, `expectNoFreeText`); TC-2.2-06 (type-level) passes, TC-2.2-01..05 never run |
| T-2.3 | `ffb4fc3` | `createActionWriteRunner` (`inTransaction` and `run`), controller, router with six routes, wiring in `createServices` and `createApp`, `AppServices.actionService`; TC-2.3-01..06 never run |
| T-2.4 | `de53384` | `POST /incidents/:incidentId/action-items`; TC-2.4-01..16 never run |
| T-2.5 | `8a8c410` | `POST /action-items/:id/status`; TC-2.5-01..16 never run |
| T-2.6 | `77685b8` | `PATCH /action-items/:id`; TC-2.6-01..15 never run |
| T-2.7 | `f189f30` | The three reads; the `501` stub removed; TC-2.7-01..18 never run |
| T-2.8 | `876a041` | `createFollowUp(tx, input)`, `listByPostmortem`, `listByIncident`; TC-2.8-01..11 never run |
| T-2.9 | `bc5b6a5` | `actions.concurrency.api.test.ts` (TC-2.9-01..05), `prisma/seed/actions.ts` wired into `prisma/seed.ts`, `actions.seed.int.test.ts` (TC-2.9-06); never run |
| T-3.1 | `ad2a5ca` | `actionsApi`, three query hooks and three mutations with invalidation, `localToday`, `formatDueDate`, error messages, `incidentKeys.actions` / `postmortem`, `makeAction` fixture; 11 tests pass |
| T-3.2 | `4994aa3` | `ActionsPanel`, `ActionRow`, badges, labels, slot registration (`features/actions/index.ts` imported by `app/router.tsx`); 10 tests pass |
| T-3.3 | `c6381ca` | `ActionFormDialog`, `ActionStatusMenu`, Add / Edit controls in the panel; 16 tests pass |
| T-3.4 | `0b2143a` | `MyActionsPage`, `/my-actions` route, "My actions" nav link; 9 tests pass |
| T-3.5 | `4ef25ec` | `e2e/actions.spec.ts` (TC-3.5-01..06 as four tests); parses (24 tests in 5 files listed), never run |
| T-3.6 | `5a0d8db` | README section; all 18 tasks ticked |

Docs export commit follows this file.

## 4. Verification commands and real outcomes

Final run on `main` at `5a0d8db`:

| Command | Outcome |
|---------|---------|
| `npx eslint .` | clean |
| `npx prettier --check .` | all files formatted |
| `npm run typecheck` | clean in shared, api, web |
| `npm run build` | ok (shared `tsc`, api `tsc --noEmit`, web `vite build`: 305 modules, built in 5.36 s) |
| `npm test -w packages/shared` | 9 files, 91 tests passed |
| `npm run test:unit -w apps/api` | 11 files, 110 tests passed |
| `vitest --coverage` (unit project) on `actions.domain.ts` | 100% statements, branches, functions, lines |
| `npm test -w apps/web` | 24 files, 197 tests passed on the final run and on one earlier full run (22 files, 172 tests) |
| `npx playwright test --list` | 24 tests in 5 files (`actions.spec.ts` parses) |
| `prisma format`, `prisma generate`, `prisma migrate diff` | ok |
| `prisma validate` | passes with a dummy `DATABASE_URL`; without one it fails on the missing variable, as it already did at `HEAD` before my change |
| `SEED_ADMIN_EMAIL= tsx prisma/seed.ts` | prints the missing-variable message (the new seed import loads) |

One earlier full web run, started while I was running another heavy process, had 6 failing tests (the visible ones in the
incidents list page tests); the same suite passed completely when run again alone. The people agent saw the same kind of
load-related timeouts.

Not run (need Postgres, Docker or the full stack): about 125 integration, race, migration and seed cases in
`actions.model.int.test.ts`, `actions.repository.int.test.ts`, `actions.write-skeleton.api.test.ts`,
`actions.create.api.test.ts`, `actions.status.api.test.ts`, `actions.edit.api.test.ts`, `actions.read.api.test.ts`,
`actions.ports.api.test.ts`, `actions.concurrency.api.test.ts`, `actions.seed.int.test.ts`; also the earlier modules' seed
tests that now run my seed step; the 20-runs-in-a-row rule (TC-2.9, `RACE_RUNS` defaults to 20); the 80% backend coverage
gate on `src/modules/actions/**` (TC-2.9-07; unit tests alone do not reach it); the Playwright journeys; `docker compose
up`; the manual width check TC-3.2-08. TC-3.6-01 and TC-3.6-02 ("everything green", "every row marked passing") cannot be
claimed.

## 5. Deviations and choices

1. **Tick policy.** T-1.3 and T-2.2 to T-2.9 are ticked on code plus tests written, with the database tests not run; each
   commit message says so. T-3.5 is ticked on code only (the specs parse). T-3.6 is ticked because the README and the
   runnable checks are done, but its done-when ("every test case marked passing") is not met.
2. **`ActionItemView` has no top-level `incidentId`.** Spec section 4.4 says the foreign keys become refs, so the view has
   `incident { id, number, title, status }`, `owner` and `createdBy`. `postmortemId` stays as a plain field.
3. **`createFollowUpInputSchema` is the create body without `type`** (`title`, `description?`, `ownerId`, `dueDate?`, strict).
   `createFollowUp` strips `incidentId`, `postmortemId`, `actorId` from its input and parses the rest with it, so a stray
   `type` is a `ZodError` (a 400 through the error handler), as TC-2.8-06 wants. The timeline-postmortem plan names this
   schema `createFollowUpSchema` for its HTTP body; it can re-export it under that name.
4. **`diffActionDetails` returns `ownerChange { fromId, toId }`**, not `changes.owner`, because the owner refs need names that
   only the service can load. The service adds `owner { from, to }` to `changes`.
5. **TC-2.3-03..06 are tested on the write runner** (`actionService.write.run` with a synthetic body), because T-2.3 comes
   before the create endpoint. TC-2.3-03 is repeated with a failing `timelineService.record`.
6. **`createFollowUp` does not write the info log**, because its transaction is not committed when it returns (plan 4.3 logs
   after commit). Its event still goes on the caller's after-commit queue.
7. **Actor type.** The write runner takes `Pick<AuthUser, 'id'>`, so `createFollowUp` can pass `{ id: actorId }`.
8. **Seed.** Created through `actionService` as the incident's IC (found by exact title, so a re-run adds nothing). The
   monitoring incident ("Notification emails are delayed") gets two mitigations (in progress, done) and one open action
   due two days ago owned by Bob; the resolved one ("Some users cannot log in") gets one follow-up due in 14 days.
9. **Web.** `route` and the "My actions" nav link are in `app/router.tsx` and `app/layout.tsx`, not in `register.ts`; the
   owner picker reuses `features/people/UserPicker` and `useParticipants`; the viewer's role comes from the participants
   list. The status menu is a native select ("Change status…", "Reopen" for Done and Cancelled rows). The mutations also
   invalidate the incident timeline key (not in plan 5.3), so the timeline panel refreshes.
10. **`ALL_TABLES`** in `test/helpers/db.ts` gains `action_items`, and `captureEvents` in `test/helpers/people.ts` listens to
    the two action events.
11. **Doc notes, no change made.** The testcases fixture list has `cl` as COMMS_LEAD of `inc`; `createActionsWorld` adds that
    participant. TC-1.3-01 says "migration applies on a DB with incidents and participants": the test drops the table and
    replays the migration SQL in a rolled-back transaction, as the people migration test does.

## 6. Open issues

- Run everything once against a real Postgres (`docker compose up db`, `npm test`, `npm run test:coverage -w apps/api`, seed,
  `npm run test:e2e`) and fix what fails. Riskiest: the migration SQL and the three CHECK constraints, `orderBy` with
  `nulls: 'last'` on `dueDate`, `status asc` giving enum order, the counting Prisma client in TC-2.2-03, the race tests
  (`inParallel` plus the incident row lock) and the e2e selectors (`getByLabel('Status', { exact: true })`, the region
  names).
- Realtime build: subscribe to `action.created` and `action.updated` (payloads in `common/event-bus.ts`) and invalidate
  `['incidents','detail',id,'actions']`, the timeline key, and `['actions','mine']` is not live by design (spec section 12).
- Timeline-postmortem build: add the FK on `action_items.postmortem_id` (plan A4), call
  `actionService.createFollowUp(tx, ...)` from the postmortem transaction, and use `listByPostmortem` for the follow-up
  section.
