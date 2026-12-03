# Session 2 — subagent: people spec drafting

Exported from the Claude Code session transcript. Tool calls are summarized and long tool results are cut; private data (email, local paths, username) redacted.

## 📨 Prompt / message from main session

You are drafting ONE AI-DLC module spec for an incident management web app. Repo root: `~\Coditas\Claude Session\assessment` (Windows, Git Bash available). Five other agents are drafting the other module specs at the same time.

## Your module: `people`

Write exactly one new file: `modules/people/spec.md`. Do NOT edit any other file, and do NOT run any git commands (no add/commit/push). The main thread commits.

## Read first (all approved, they are the source of truth)
1. `CLAUDE.md`: workflow rules.
2. `REQUIREMENTS.md`: your requirements are §6.3 PPL-1..PPL-6, incident roles §4.2, business rules §8, NFRs §7.
3. `CONTEXT.md`: architecture, conventions, entity ownership (§5), error format (§6.4), enums (§6.2 incl. `IncidentRole`), real-time conventions (§6.6), authorization (§6.5), build order notes (§9).
4. `modules/auth/spec.md`: the approved spec for module 1. **Copy its structure and style exactly**: header with Status DRAFT, Purpose, Requirements Covered, Clarification Log, Domain Model, Business Rules (prefix `PE-R<n>`), Use Cases with acceptance criteria (UC-n, with exact HTTP codes and error codes), API Contract table, error codes added, UI, Interfaces (provided / required), Changes Needed in Approved Files, Out of Scope, Traceability, Next Step. Note auth §9: auth needs a real `CommanderCheck.listOpenIncidentsCommandedBy(userId)` from this module (AU-R15), and provides `userService.getActiveUserOrThrow` (deactivated users can't be added, AU-R16).

## Module-specific notes
- Owns entity `Participant` (user ↔ incident with exactly one `IncidentRole`: COMMANDER, COMMS_LEAD, RESPONDER, OBSERVER).
- Rules: exactly one Commander at all times; at most one Comms Lead; one role per user per incident; declarer becomes IC (INC-2, the declare flow lives in `incidents`, built BEFORE people: specify how the IC Participant gets created at declare time and raise it as an Open Question with your proposed default).
- PPL-1 any Member joins an open incident as Responder or Observer. PPL-2 IC adds users and assigns/changes roles. PPL-3 IC handoff (old IC gets which role afterwards? Open Question with default). PPL-4 leave (IC must hand off first). PPL-5 every join/leave/role change recorded on the timeline via `timelineService.record(...)` (created in the incidents module per CONTEXT §9). PPL-6 participants grouped by role on the incident page.
- What can an Admin (app role) do on incidents they're not IC of? e.g. reassign IC if IC is absent. Open Question with default.
- Closed incidents are read-only (business rule 7): no joins/role changes after Closed. Decide about Resolved.
- Provide an authorization helper for other modules: e.g. `participantService.requireIncidentRole(incidentId, userId, roles[])` / `getRole(...)`, per CONTEXT §6.5. Define its exact contract and error codes (403 FORBIDDEN vs 404).
- Emit domain events after commit for `realtime` (`participant:changed` style per CONTEXT §6.6).
- Concurrency: two simultaneous handoffs / role changes must not leave 0 or 2 ICs.

## Open questions
You cannot ask the user. Add a section `## Open Questions (need product owner answer)` as a table: `# | Question | Options | Proposed default`. Only genuinely ambiguous, behavior-changing points (aim for 3–8). Write the spec assuming the proposed defaults and mark dependent text `(see OQ-n)`.

## Changes to approved files
Do NOT edit REQUIREMENTS.md, CONTEXT.md or modules/auth/*; list needed changes in `## Changes Needed in Approved Files (need sign-off)`.

## Style
Plain, short, active sentences. Tables where they help. Exact field names, enums, HTTP codes, error codes. Base path `/api/v1`.

## Return to me (final message)
1. Path written and approximate size.
2. The Open Questions table, verbatim.
3. Interfaces you assume from OTHER modules (incidents, auth, timeline-postmortem, realtime, …) and interfaces you provide, one line each.
4. Any "Changes Needed in Approved Files", verbatim.

**Tool: `Bash`**

```
cd "~/Coditas/Claude Session/assessment" && ls -R modules && wc -c REQUIREMENTS.md CONTEXT.md modules/auth/*
```

<details><summary>Tool result</summary>

```
modules:
auth

modules/auth:
plan.md
spec.md
tasks.md
testcases.md
 12718 REQUIREMENTS.md
 14116 CONTEXT.md
 18552 modules/auth/plan.md
 15044 modules/auth/spec.md
 15220 modules/auth/tasks.md
 26858 modules/auth/testcases.md
102508 total
```
</details>

**Tool: `Read`**

```
~\Coditas\Claude Session\assessment\REQUIREMENTS.md
```

<details><summary>Tool result</summary>

```
1	# REQUIREMENTS.md — Incident Management Product
2	
3	Status: **APPROVED** (2026-12-03, product owner)
4	Phase: AI-DLC Phase 1 (Inception)
5	Source: [`PROBLEM_STATEMENT.md`](./PROBLEM_STATEMENT.md)
6	
7	---
8	
9	## 1. Problem
10	
11	When a production system goes down, engineering teams need to:
12	
13	1. Coordinate people
14	2. Understand what's broken
15	3. Communicate updates
16	4. Track actions
17	5. Document what happened
18	
19	Today this happens across chat threads, spreadsheets and docs. Context gets lost, ownership is unclear, and postmortems are written from memory.
20	
21	## 2. Goal
22	
23	One web app where an incident is declared, run and closed. Every need above maps to a feature. All activity goes to a single timeline that becomes the basis of the postmortem.
24	
25	## 3. Cla …
```
</details>

**Tool: `Read`**

```
~\Coditas\Claude Session\assessment\CONTEXT.md
```

<details><summary>Tool result</summary>

```
1	# CONTEXT.md — Incident Management Product
2	
3	Status: **APPROVED** (2026-12-03, product owner)
4	Phase: AI-DLC Phase 1 (Inception)
5	Source: [`REQUIREMENTS.md`](./REQUIREMENTS.md)
6	
7	Shared architecture, tech stack and conventions. Every module `spec.md` must refer to this file and stay consistent with it. If a module needs to break a rule here, update this file first (with approval).
8	
9	---
10	
11	## 1. Decision Log
12	
13	Continues the clarification log in `REQUIREMENTS.md` (Q1–Q8).
14	
15	| # | Question | Decision |
16	|---|----------|----------|
17	| Q9 | Database? | PostgreSQL |
18	| Q10 | Backend framework? | Express + Zod validation |
19	| Q11 | Data access? | Prisma ORM + Prisma Migrate |
20	| Q12 | Real-time transport? | Socket.IO |
21	| Q13 | Frontend tooling / UI? | Reac …
```
</details>

**Tool: `Read`**

```
~\Coditas\Claude Session\assessment\modules\auth\spec.md
```

<details><summary>Tool result</summary>

```
1	# modules/auth/spec.md — Identity and Access
2	
3	Status: **APPROVED** (2026-12-03, product owner)
4	Phase: AI-DLC Phase 2 (Construction), step 1 of 4
5	Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §6.1 (approved)
6	
7	---
8	
9	## 1. Purpose
10	
11	Lets people log in and out, keeps everything else behind login, and lets Admins manage user accounts. Gives the other modules: the current user, app-role checks, and a lookup of active users.
12	
13	## 2. Requirements Covered
14	
15	| ID | Requirement | Priority |
16	|----|-------------|----------|
17	| AUTH-1 | Log in with email + password; log out | Must |
18	| AUTH-2 | Passwords stored hashed | Must |
19	| AUTH-3 | Unauthenticated users see only the login page | Must |
20	| AUTH-4 | Admi …
```
</details>

**Tool: `Bash`**

```
cd "~/Coditas/Claude Session/assessment" && grep -n -i -E "commandercheck|event ?bus|eventBus|user.deactivated|getActiveUserOrThrow|AppError|DomainError|people|USER_NOT_FOUND|USER_INACTIVE" modules/auth/plan.md modules/auth/tasks.md | head -60
```

<details><summary>Tool result</summary>

```
modules/auth/plan.md:50:| `common/errors.ts` | `AppError(status, code, message, details?)` plus helpers (`badRequest`, `unauthenticated`, `forbidden`, `notFound`, `conflict`, `tooManyRequests`) |
modules/auth/plan.md:51:| `common/error-handler.ts` | Turns `AppError` and `ZodError` into the `CONTEXT.md` §6.4 error body. Anything else → `500 INTERNAL_ERROR`, logged with stack |
modules/auth/plan.md:54:| `common/event-bus.ts` | Typed in-process `EventEmitter`. Events are emitted only after a transaction commits. Needed now for `user.deactivated` (see §8) |
modules/auth/plan.md:142:├── users.service.ts          # admin ops, directory, getActiveUserOrThrow
modules/auth/plan.md:216:- **Deactivate:** `checkDeactivate` (uses `CommanderCheck` result) → update `isActive=false, deactivatedAt=now` → ` …
```
</details>

**Tool: `Bash`**

```
cd "~/Coditas/Claude Session/assessment" && sed -n 200,250p modules/auth/plan.md && grep -n -i "serializable\|retry\|transaction" modules/auth/plan.md | head -20
```

<details><summary>Tool result</summary>

```
**Login (UC-1)**
1. Validate body. `email = normalizeEmail(email)`.
2. Load throttle row. If locked → `429 TOO_MANY_ATTEMPTS` with `Retry-After`.
3. Load user by email. If found → `argon2.verify`. If not found → `dummyVerify()` (same cost).
4. If it fails, or the user is inactive → save `nextThrottleState(…, 'failure')`, then `401 INVALID_CREDENTIALS`.
5. On success: delete the throttle row, `req.session.regenerate()` (AU-R5), set `session.userId`, update `lastLoginAt`, return `UserDetail`.

**Change password (UC-5)**
1. Verify `currentPassword` → else `400 INVALID_CURRENT_PASSWORD`.
2. If `newPassword` verifies against the current hash → `400 VALIDATION_ERROR` (same as current).
3. In one transaction: update hash, set `mustChangePassword = false`, `destroyOthers(userId, req.sessionID)`.
4 …
```
</details>

**Tool: `Write`**

```
~\Coditas\Claude Session\assessment\modules\people\spec.md
```

<details><summary>Tool result</summary>

```
File created successfully at: ~\Coditas\Claude Session\assessment\modules\people\spec.md (file state is current in your context — no need to Read it back)
```
</details>

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\people\spec.md
```

**Tool: `Bash`**

```
wc -c "~/Coditas/Claude Session/assessment/modules/people/spec.md"
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\people\spec.md has been updated successfully. (file state is current in your context — no need to Read it back)
```
</details>

<details><summary>Tool result</summary>

```
30123 ~/Coditas/Claude Session/assessment/modules/people/spec.md
```
</details>

**Tool: `SubagentHandback`**

```

```

<details><summary>Tool result</summary>

```
{"success":true,"message":"Report delivered to your caller."}
```
</details>

**Tool: `Read`**

```
~\.claude\jobs\ac145c81\tmp\contract.md
```

<details><summary>Tool result</summary>

```
1	# Cross-module contract (reconciliation of the 6 draft specs)
2	
3	Every module spec must match this. Where your spec differs, change your spec. Keep your Open Questions and defaults; only align names, signatures, payloads and ownership. Do not edit approved files (REQUIREMENTS.md, CONTEXT.md, modules/auth/*). No git commands.
4	
5	## C1. Check order on every endpoint
6	`401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` → `404 NOT_FOUND` (incident / entity) → `403 FORBIDDEN` (role) → `409` business rules.
7	
8	## C2. Terms
9	- **Active incident** = status `INVESTIGATING`, `IDENTIFIED` or `MONITORING`.
10	- **Open incident** = any status except `CLOSED`.
11	- **Who can view incidents**: every logged-in user can view every incident (list, detail, timeline, actions, stakeholder updates). Observ …
```
</details>

**Tool: `Read`**

```
~\Coditas\Claude Session\assessment\modules\people\spec.md
```

<details><summary>Tool result</summary>

```
1	# modules/people/spec.md — Coordinate People
2	
3	Status: **DRAFT** (2026-12-03, awaiting product owner approval)
4	Phase: AI-DLC Phase 2 (Construction), step 1 of 4
5	Refers to: [`CONTEXT.md`](../../CONTEXT.md) (approved), [`REQUIREMENTS.md`](../../REQUIREMENTS.md) §4.2, §6.3, §8 (approved), [`modules/auth/spec.md`](../auth/spec.md) (approved)
6	
7	---
8	
9	## 1. Purpose
10	
11	Tracks who works on each incident and in which incident role. Members join and leave, the Incident Commander (IC) adds people, assigns roles and hands off command. Every change goes to the timeline. Gives the other modules: the incident-role check (`requireIncidentRole`), the current IC of an incident, and the real `CommanderCheck` that `auth` needs.
12	
13	## 2. Requirements Covered
14	
15	| ID | Requirement | P …
```
</details>

**Tool: `Write`**

```
~\Coditas\Claude Session\assessment\modules\people\spec.md
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\people\spec.md has been updated successfully. (file state is current in your context — no need to Read it back)
```
</details>

**Tool: `SubagentHandback`**

```

```

<details><summary>Tool result</summary>

```
{"success":true,"message":"Report delivered to your caller."}
```
</details>
