# Session 2 — subagent: communications spec drafting

Exported from the Claude Code session transcript. Tool calls are summarized and long tool results are cut; private data (email, local paths, username) redacted.

## 📨 Prompt / message from main session

You are drafting ONE AI-DLC module spec for an incident management web app. Repo root: `~\Coditas\Claude Session\assessment` (Windows, Git Bash available). Five other agents are drafting the other module specs at the same time.

## Your module: `communications`

Write exactly one new file: `modules/communications/spec.md`. Do NOT edit any other file, and do NOT run any git commands (no add/commit/push). The main thread commits.

## Read first (all approved, they are the source of truth)
1. `CLAUDE.md`: workflow rules.
2. `REQUIREMENTS.md`: your requirements are §6.4 COM-1..COM-6, plus Q4 (in-app only, no email/Slack), business rules §8 (rule 2: only IC or Comms Lead posts stakeholder updates), NFRs §7, out of scope §9.
3. `CONTEXT.md`: architecture, conventions, entity ownership (§5), error format (§6.4), enums (§6.2), real-time conventions (§6.6), authorization (§6.5), build order (§9).
4. `modules/auth/spec.md`: the approved spec for module 1. **Copy its structure and style exactly**: header with Status DRAFT, Purpose, Requirements Covered, Clarification Log, Domain Model, Business Rules (prefix `CO-R<n>`), Use Cases with acceptance criteria (UC-n, exact HTTP and error codes), API Contract table, error codes added, UI, Interfaces (provided / required), Changes Needed in Approved Files, Out of Scope, Traceability, Next Step.

## Module-specific notes
- Owns entity `StakeholderUpdate`: message + snapshot of current status and severity at post time (COM-1), author, timestamp. Can updates be edited or deleted? (Open Question with default; consider timeline append-only rule TL-3.)
- COM-2 newest-first list on incident page.
- COM-3 **Stakeholder status view**: read-only page for any logged-in user: active incidents with latest stakeholder update, severity, status, affected services, NO internal notes. Define "active" (non-Closed? include Resolved?) and what shows for an incident with no update yet. Decide whether recently resolved incidents appear (Open Question with default).
- COM-4 (Should): status change prompts IC to post an update (UI-only behavior? specify).
- COM-5 (Should): "last update N minutes ago"; highlight SEV1/SEV2 incidents with no update in 30 minutes (from declare time if never updated?). Server-computed vs client-computed flag.
- COM-6 (Should): templates ("Investigating", "Mitigated"…): static list in code vs Admin-managed (Open Question with default; keep v1 small).
- Message length limits, plain text vs Markdown (Open Question with default).
- Posting on Closed incidents not allowed (rule 7). Resolved?
- Every stakeholder update recorded on the timeline via `timelineService.record(...)` (created in the incidents module per CONTEXT §9).
- Incident-role checks via the `people` module interface (e.g. `participantService.requireIncidentRole`). Incident data (status, severity, services) via an `incidents` module read interface.
- Emit domain events after commit for `realtime` (`stakeholder-update:created` per CONTEXT §6.6); the status view updates live (RT-2).

## Open questions
You cannot ask the user. Add `## Open Questions (need product owner answer)` as a table: `# | Question | Options | Proposed default`. Only genuinely ambiguous, behavior-changing points (aim for 3–8). Write the spec assuming the defaults and mark dependent text `(see OQ-n)`.

## Changes to approved files
Do NOT edit REQUIREMENTS.md, CONTEXT.md or modules/auth/*; list needed changes in `## Changes Needed in Approved Files (need sign-off)`.

## Style
Plain, short, active sentences. Tables where they help. Exact field names, enums, HTTP codes, error codes. Base path `/api/v1`.

## Return to me (final message)
1. Path written and approximate size.
2. The Open Questions table, verbatim.
3. Interfaces you assume from OTHER modules and interfaces you provide, one line each.
4. Any "Changes Needed in Approved Files", verbatim.

**Tool: `Bash`**

```
cd "C:/Users/[user]/Coditas/Claude Session/assessment" && ls -R modules && wc -c REQUIREMENTS.md CONTEXT.md modules/auth/spec.md
```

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
15044 modules/auth/spec.md
41878 total
```
</details>

**Tool: `Write`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

<details><summary>Tool result</summary>

```
File created successfully at: ~\Coditas\Claude Session\assessment\modules\communications\spec.md (file state is current in your context — no need to Read it back)
```
</details>

**Tool: `Bash`**

```
wc -c "C:/Users/[user]/Coditas/Claude Session/assessment/modules/communications/spec.md"
```

<details><summary>Tool result</summary>

```
22010 C:/Users/[user]/Coditas/Claude Session/assessment/modules/communications/spec.md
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

**Tool: `Bash`**

```
cat "C:/Users/[user]/.claude/jobs/ac145c81/tmp/contract.md"
```

<details><summary>Tool result</summary>

```
# Cross-module contract (reconciliation of the 6 draft specs)

Every module spec must match this. Where your spec differs, change your spec. Keep your Open Questions and defaults; only align names, signatures, payloads and ownership. Do not edit approved files (REQUIREMENTS.md, CONTEXT.md, modules/auth/*). No git commands.

## C1. Check order on every endpoint
`401 UNAUTHENTICATED` → `400 VALIDATION_ERROR` → `404 NOT_FOUND` (incident / entity) → `403 FORBIDDEN` (role) → `409` business rules.

## C2. Terms
- **Active incident** = status `INVESTIGATING`, `IDENTIFIED` or `MONITORING`.
- **Open incident** = any status except `CLOSED`.
- **Who can view incidents**: every logged-in user can view every incident (list, detail, timeline, actions, stakeholder updates). Observers exist to follow, not …
```
</details>

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

## 🤖 Claude

Now the business rules.

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

## 🤖 Claude

Now interfaces, UI and §11.

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

**Tool: `Edit`**

```
~\Coditas\Claude Session\assessment\modules\communications\spec.md
```

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

<details><summary>Tool result</summary>

```
The file ~\Coditas\Claude Session\assessment\modules\communications\spec.md has been updated successfully.
```
</details>

**Tool: `Grep`**

```
declaredAt|stakeholderUpdate\.created|STAKEHOLDER_UPDATE\b|data:|stakeholder-update:created|emitAfterCommit|incident:<id>|DRAFT
```

<details><summary>Tool result</summary>

```
3:Status: **DRAFT** (awaiting product owner review)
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
