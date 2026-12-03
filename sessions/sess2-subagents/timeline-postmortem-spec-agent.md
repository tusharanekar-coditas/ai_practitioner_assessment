# Session 2 — subagent: timeline-postmortem spec drafting

Exported from the Claude Code session transcript. Tool calls are summarized and long tool results are cut; private data (email, local paths, username) redacted.

## 📨 Prompt / message from main session

You are drafting ONE AI-DLC module spec for an incident management web app. Repo root: `~\Coditas\Claude Session\assessment` (Windows, Git Bash available). Five other agents are drafting the other module specs at the same time.

## Your module: `timeline-postmortem`

Write exactly one new file: `modules/timeline-postmortem/spec.md`. Do NOT edit any other file, and do NOT run any git commands (no add/commit/push). The main thread commits.

## Read first (all approved, they are the source of truth)
1. `CLAUDE.md`: workflow rules.
2. `REQUIREMENTS.md`: your requirements are §6.6 TL-1..TL-4 and PM-1..PM-7, plus business rules §8 (rule 4 close gate, rule 5 postmortem only once Resolved, rule 6 timeline append-only), NFR-2 (timeline is the audit log), NFR-6 (UTC).
3. `CONTEXT.md`: architecture, conventions, entity ownership (§5: you own `TimelineEntry` and `Postmortem`), error format (§6.4), enums (§6.2 `PostmortemStatus`), real-time conventions (§6.6), authorization (§6.5), and **§9 build order note**: this module is built 6th, but the `TimelineEntry` model and `timelineService.record(...)` interface are CREATED EARLY in the `incidents` module (built 2nd) so earlier modules can record events. This module then adds manual notes, editing, filtering and postmortems on top. Respect that split: define the full TimelineEntry model and entry-type list here as the owner, and state clearly which parts incidents ships early vs. what this module adds.
4. `modules/auth/spec.md`: the approved spec for module 1. **Copy its structure and style exactly**: header with Status DRAFT, Purpose, Requirements Covered, Clarification Log, Domain Model, Business Rules (prefix `TP-R<n>`), Use Cases with acceptance criteria (UC-n, exact HTTP and error codes), API Contract table, error codes added, UI, Interfaces (provided / required), Changes Needed in Approved Files, Out of Scope, Traceability, Next Step.

## Module-specific notes
- TL-1 auto entry types: declare, severity change, status change, role change, join/leave, service change, action created/updated, stakeholder update. Define an `TimelineEntryType` enum (UPPER_SNAKE), the `record()` signature, payload shape per type (JSON details), `occurredAt` vs `recordedAt`.
- TL-2 manual notes with optional "happened at" back-fill time (limits: not in the future? not before declare? Open Question with default).
- TL-3 append-only: no deletes; notes editable only by author, edit marked (keep edit history or just `editedAt`? Open Question with default). Can notes be added after Closed? (rule 7 says Closed is read-only.)
- TL-4 shows time, author, type; filter by type; ordering (by occurredAt then recordedAt).
- PM-1 IC creates postmortem once Resolved (one per incident). Who can edit drafts (IC only? all participants?) and who moves Draft → In Review → Published (PM-4)? Can it go back from In Review to Draft? (Open Questions with defaults.)
- PM-2 template sections; Timeline section pre-filled from the incident timeline at creation (snapshot text, editable) — define exactly.
- PM-3 follow-up actions: created via the `actions` module service (type FOLLOW_UP, linked to postmortem). Specify the interface you require.
- PM-5 close gate: provide the port the incidents module calls before Close (e.g. `PostmortemGate.canClose(incidentId, severity)` returning ok / `POSTMORTEM_REQUIRED`). What if severity changes after resolve? What if incident regresses from Resolved to Monitoring while a postmortem exists?
- PM-6 published = read-only, viewable by all logged-in users (also from a postmortem list page?).
- PM-7 Markdown export (Should).
- Incident-role checks via the `people` module interface. Emit domain events after commit for `realtime` (`timeline:created`, postmortem events).

## Open questions
You cannot ask the user. Add `## Open Questions (need product owner answer)` as a table: `# | Question | Options | Proposed default`. Only genuinely ambiguous, behavior-changing points (aim for 3–8). Write the spec assuming the defaults and mark dependent text `(see OQ-n)`.

## Changes to approved files
Do NOT edit REQUIREMENTS.md, CONTEXT.md or modules/auth/*; list needed changes in `## Changes Needed in Approved Files (need sign-off)`.

## Style
Plain, short, active sentences. Tables where they help. Exact field names, enums, HTTP codes, error codes. Base path `/api/v1`.

## Return to me (final message)
1. Path written and approximate size.
2. The Open Questions table, verbatim.
3. Interfaces you assume from OTHER modules and interfaces you provide (especially `timelineService.record` signature, entry types, and `PostmortemGate`), one line each.
4. Any "Changes Needed in Approved Files", verbatim.

## 🤖 Claude

I'll read the source files first.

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

**Tool: `Read`**

```
~\Coditas\Claude Session\assessment\modules\auth\spec.md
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

**Tool: `Glob`**

```
modules/**/*.md
```

<details><summary>Tool result</summary>

```
modules\auth\plan.md
modules\auth\spec.md
modules\auth\tasks.md
modules\auth\testcases.md
```
</details>

## 🤖 Claude

I have what I need. Writing the spec now.

**Tool: `Write`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

<details><summary>Tool result</summary>

```
File created successfully at: ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md (file state is current in your context — no need to Read it back)
```
</details>

**Tool: `Bash`**

```
wc -c -l "C:/Users/[user]/Coditas/Claude Session/assessment/modules/timeline-postmortem/spec.md"
```

<details><summary>Tool result</summary>

```
465 38146 C:/Users/[user]/Coditas/Claude Session/assessment/modules/timeline-postmortem/spec.md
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

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

## 🤖 Claude

Now the interfaces section, build split, security notes and changes list.

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Grep`**

```
notifyCreated|timeline\.created|timeline\.updated|declaredAt|ROLE_CHANGED\b|HANDED_OFF|createdById|ActionItemSummary|timeline:|postmortem:|Incident viewer|assumed
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
61:| `PARTICIPANT_ROLE_CHANGED` | people | PPL-2 | `{ user: UserRef, from: IncidentRole, to: IncidentRole }` |
124:| `createdById` | UUID | FK → `User` (the IC who created it) |
348:| People | `PARTICIPANT_JOINED`, `PARTICIPANT_LEFT`, `ROLE_CHANGED`, `COMMANDER_HANDED_OFF` |
```
</details>

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

**Tool: `Grep`**

```
Who sees Draft|TP-R19 \|
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
43:| T4 | Who sees Draft / In Review postmortems? | Participants of the incident (any incident role). Published: any logged-in user | PM-6 names only Published as open to all |
189:| TP-R19 | `DRAFT` and `IN_REVIEW` postmortems are visible only to incident participants (any role). `PUBLISHED` is visible to every logged-in user | PM-6, T4 |
469:| PM-6 | TP-R18, TP-R19 | UC-7, UC-14 |
```
</details>

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\timeline-postmortem\spec.md has been updated successfully.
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
