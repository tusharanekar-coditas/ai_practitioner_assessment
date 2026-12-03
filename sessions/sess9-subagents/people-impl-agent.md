# Session 9 (subagent): people module implementation

Agent: Claude Sonnet 5.5 subagent, launched by the main session to implement `modules/people/tasks.md` (3rd of 7 modules).
Date: 2026-12-03. Branch: `main` (no branches, no worktrees).

## 1. Task prompt (abridged)

Implement every task in `modules/people/tasks.md` in order (Phase E, Phase 1 backend, Phase 2 frontend), with the tests of
`testcases.md`, after reading `CLAUDE.md`, `CONTEXT.md` (sections 3, 5, 6, 7, 9, 10), the approved
`modules/people/{spec,plan,tasks,testcases}.md` and the auth and incidents agent exports. Facts given from the incidents build:
the early `participantService` already exists (`participants.service.ts` / `participants.repository.ts`, factory
`createParticipantService`), the Participant table has only the early columns, write flows follow lock, role check, closed
check, change, `timelineService.record`, `events.queue`, and the web app has the `people` slot, status-change hook, query keys
and fixtures.

Rules: one Conventional Commit per task (`<type>(people): <task title> [T-x.y]`, with the `Co-Authored-By` line),
`git pull --ff-only` then `git push origin main` after each, stage only the task's paths, tick the checkbox in the task's commit
(if a database-dependent done-when cannot be shown, tick only when code and tests are written and say so), no branches or worktrees,
no secrets, leave `sessions/incidents-duplicate-session-14eda2a5.md` alone. No Postgres or Docker: write the integration tests as
`testcases.md` says, run everything that can run, never fake results, do not install or launch a database. Stay in scope, record
doc flaws and deviations, choose the smallest compatible option. Write large test files in smaller chunks. Finish with this
export and a short report.

## 2. Environment found

| Check | Result |
|-------|--------|
| Node | v24.15.0 |
| Postgres (port 5432), `docker` | not available (`npm test -w apps/api` fails in global setup: `P1001 Can't reach database server`) |
| Python | not installed (file edits done with the editor tools and small Node scripts) |

No database was available, so every integration, race and end-to-end test was written but never executed.
I did not try to install or launch a database.

## 3. Chronological log

| Task | Commit | What was done |
|------|--------|---------------|
| T-E.1 | `6a539bb` | Model and indexes already built (incidents T-1.5). Added TC-E.1-01..05 (`participants.model.int.test.ts`, shared `incident-role.test.ts`, which passes) |
| T-E.2 | `c6da4fb` | `getCommanders` now one query (participant joined to user, TC-E.2-10); `test/helpers/people.ts` (people fixtures, `captureEvents`, `timelineOf`, `rolesOf`); TC-E.2-01..13 |
| T-E.3 | `2a86143` | TC-E.3-01..04. Left `[~]` until the race cases existed; ticked in T-1.10 |
| T-E.4 | `d595edf` | TC-E.4-01..05 (including declare through the endpoint) |
| T-E.5 | `6b8d7aa` | Real `CommanderCheck` was already the default in `createServices`; TC-E.5-01..03 |
| T-1.1 | `5b69a95` | Prisma model gains `addedById`, `roleSince`, `updatedAt`, `addedBy`; migration `20261203140000_people_full` (nullable add, backfill, NOT NULL, FK, `participants_one_comms_lead`); helpers set `addedById`; TC-1.1-01..05 (the backfill test replays the migration SQL inside a rolled-back transaction) |
| T-1.2 | `9dbc008` | `packages/shared/src/people/*`: request schemas, `participantViewSchema`, `ParticipantView`, `HandoffResult`, `ROLE_ORDER`, `PeopleErrorCode`, event payload types; 9 tests pass |
| T-1.3 | `96e9ac3` | `people.domain.ts`, 12 pure functions; 25 tests pass, 100% statements/branches/functions/lines measured |
| T-1.4 | `2b60c1e` | Renamed `participants.*` to `people.*`; `createParticipantWriteRunner`, `queueParticipantEvent`, `userRef`; six `participant.*` events in `DomainEventMap`; TC-1.4-01..06 |
| T-1.5 | `14452a1` | `peopleService.list`, controller, routes (per-route `requireAuth`), `services.peopleService`; TC-1.5-01..08 |
| T-1.6 | `3224dda` | Join and leave; `people.errors.ts` (domain code to HTTP); TC-1.6-01..16 |
| T-1.7 | `0d11de8` | Add and remove; TC-1.7-01..16 |
| T-1.8 | `0e2959a` | Change role (IC and self paths, no-op rule); TC-1.8-01..14 |
| T-1.9 | `43042d5` | Hand-off and Admin reassign (P4 write order, `lockActiveUser`, one event); TC-1.9-01..20 |
| T-1.10 | `c929980` | `test/helpers/concurrency.ts` and `people.concurrency.api.test.ts` (TC-1.10-01..07, TC-E.3-05..07); ticked T-E.3 |
| T-1.11 | `5da1f09` | `prisma/seed/people.ts` through `peopleService`; Carol, Dave, Erin added as demo Members; TC-1.11-01/02 |
| T-2.1 | `cf736a5` | `peopleApi`, `useParticipants`, six mutations, `useUserSearch`, `groupParticipants`, error messages, `makeParticipant`; 6 web tests pass |
| T-2.2 | `58897a9` | `PeoplePanel`, `ParticipantRow`; `features/people/index.ts` registers the `people` slot, imported by `app/router.tsx`; 6 tests pass |
| T-2.3 | `47bd427` | `SelfControls`; 6 tests pass |
| T-2.4 | `8aca311` | `AddPersonDialog`, `UserPicker`, `RowMenu`, `ChangeRoleMenu`, `RemoveConfirm`; 10 tests pass |
| T-2.5 | `9b4aeef` | `HandoffDialog`, `ReassignCommanderDialog`, `FormerRoleSelect`; 8 tests pass |
| T-2.6 | `e249703` | `e2e/people.spec.ts` (TC-2.6-01..04); parses, never run |
| T-2.7 | `c54d9de` | README (incident roles, hand-off, seeded people); left `[~]` |

Docs export commit follows this file.

## 4. Verification commands and real outcomes

Final run on `main` at `c54d9de`:

| Command | Outcome |
|---------|---------|
| `npm run lint` | clean |
| `npm run typecheck` | clean in shared, api, web |
| `npm run build` | ok (web `vite build`; chunk-size warning only) |
| `npx prettier --check .` | all files formatted |
| `npm test -w packages/shared` | 7 files, 61 tests passed |
| `npm run test:unit -w apps/api` | 9 files, 87 tests passed |
| `vitest --coverage` (unit project) on `people.domain.ts` | 100% statements, branches, functions, lines |
| `npm test -w apps/web` | 20 files, 151 tests passed on 3 clean runs; 2 of 5 earlier full runs had 1 or 2 timeouts in different tests (auth hooks, users page, hand-off), each passing when re-run, while other heavy processes were running |
| `npm test -w apps/api` (all projects) | fails in global setup: `P1001 Can't reach database server at localhost:5432` |
| `npx playwright test -c e2e/playwright.config.ts --list` | 20 tests in 4 files listed (`people.spec.ts` parses) |
| `prisma validate`, `prisma format`, `prisma generate`, `prisma migrate diff` | ok; the migration SQL was derived from the diff and never applied |
| `SEED_ADMIN_EMAIL= tsx prisma/seed.ts` | prints the missing-variable message (the new seed imports load) |

Not run (need Postgres or Docker): all integration, race and migration tests of the people module (about 110 cases in
`people.*.api.test.ts`, `participants.*.test.ts`, `people.seed.int.test.ts`, `people.concurrency.api.test.ts`), the updated auth and
incidents seed tests, the 20-runs-in-a-row rule (TC-1.10-08), the 80% backend coverage gate (TC-1.10-09), the four Playwright
journeys, `docker compose up`.

## 5. Deviations and choices

1. **File names.** Renamed `participants.service.ts` / `participants.repository.ts` to `people.service.ts` / `people.repository.ts`
   (people `tasks.md` names them so). Public surface and `createParticipantService` unchanged.
2. **`peopleService` is separate from `participantService`.** The plan puts the writes into `participantService`, but
   `incidentService` is built with `participantService`, and the writes need `incidentService` (`lockForUpdate`, `assertWritable`): a
   construction cycle. The reads stay in `participantService` (contract C3); the endpoint flows are `services.peopleService`
   (`createPeopleService`), built after `incidentService`.
3. **Test ids.** Phase E behaviour was built in the incidents build under its own test ids (TC-2.2-xx, TC-2.4-xx). I added the
   missing TC-E.x cases in new `participants.*.test.ts` files and left the old ones.
4. **T-E.3 race cases** need pause points, so TC-E.3-05..07 live in `people.concurrency.api.test.ts` (T-1.10). T-E.3 was `[~]` until then.
5. **TC-1.10-02 contradicts itself.** The spec says an IC hand-off and an Admin reassign at the same time both succeed. If the Admin commits
   first the IC is no longer IC, and the hand-off is re-checked and gets 403 (also what UC-7 says for two hand-offs). The test accepts both
   commit orders and checks one IC and one entry per success. The spec sentence should say "in commit order, the second may be refused".
6. **`getCommanders`** now makes one query (it made two). `lockActiveUser` returns `void` (the plan said `UserSummary`); I loaded names
   through `getSummariesByIds` where needed.
7. **`IncidentRole`** stays in `packages/shared/src/incidents/enums.ts` (built there by incidents), not `people/enums.ts`.
8. **Extra demo Members.** Two demo Members cannot fill Comms Lead, Responder and Observer, so the seed adds Carol, Dave and Erin. This
   changed the auth seed test (5 Members instead of 2), the incidents seed test (counts only its own entry types) and the README table.
9. **Row menu** is a small custom menu (not Radix) so it is simple to test; it offers Change role, Make Commander, Remove.
10. **Timeline refresh.** Join, leave, add, change role and remove invalidate only the participants key (TC-2.1-03 says "only"), so the
    timeline panel on the same page refreshes with realtime later or on reload; hand-off invalidates the whole `detail` prefix.
11. **TC-2.6-04** expects a link on the incident number; auth renders plain text, so the test checks the number in the message.
12. **Prisma `updatedAt`** is plain `@updatedAt` (no database default); every writer goes through Prisma.
13. **TC-1.1-04** runs `prisma migrate diff --from-url <test db>`; whether Prisma proposes dropping the two partial indexes is unverified.

## 6. Open issues

- Run everything once against a real Postgres (`docker compose up db`, `npm test`, `npm run test:coverage -w apps/api`, seed,
  `npm run test:e2e`). Riskiest: the migration SQL, the `P2002` mapping for the raw partial indexes, the ordering of `ORDER BY role` on
  the enum, the Serializable race tests (E.3-05/06, 1.10-06), `holdTransaction` timing (`settle` is a fixed 300 ms), the
  `prisma migrate diff` test, and the seed ordering of timeline entries.
- Realtime build: subscribe to the six `participant.*` events (names and payloads in `common/event-bus.ts`) and invalidate
  `['incidents','detail',id,'participants']` plus the detail and list keys on `participant.commander-changed`.
- Web full-suite timeouts under load (see section 4) may need a larger default test timeout.
