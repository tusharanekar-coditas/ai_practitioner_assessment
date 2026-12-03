# REQUIREMENTS.md — Incident Management Product

Status: **APPROVED** (2026-12-03, product owner)
Phase: AI-DLC Phase 1 (Inception)
Source: [`PROBLEM_STATEMENT.md`](./PROBLEM_STATEMENT.md)

---

## 1. Problem

When a production system goes down, engineering teams need to:

1. Coordinate people
2. Understand what's broken
3. Communicate updates
4. Track actions
5. Document what happened

Today this happens across chat threads, spreadsheets and docs. Context gets lost, ownership is unclear, and postmortems are written from memory.

## 2. Goal

One web app where an incident is declared, run and closed. Every need above maps to a feature. All activity goes to a single timeline that becomes the basis of the postmortem.

## 3. Clarification Log

Decisions made with the product owner during Inception.

| # | Question | Decision |
|---|----------|----------|
| Q1 | Product form? | Web app: browser UI + backend API + database |
| Q2 | Tech stack? | TypeScript throughout: Node.js backend, React frontend (details in `CONTEXT.md`) |
| Q3 | Users and auth? | Email/password login. App roles (Admin, Member) + per-incident roles (Commander, Responder, etc.) |
| Q4 | Stakeholder notification channel? | In-app only for v1 (incident page + stakeholder status view). No email/Slack |
| Q5 | Severity scale? | SEV1–SEV4 |
| Q6 | Status lifecycle? | Investigating → Identified → Monitoring → Resolved → Closed |
| Q7 | Postmortem required when? | Mandatory for SEV1/SEV2 before Close. Optional for SEV3/SEV4 |
| Q8 | Real-time updates? | Yes. Incident views update live for all viewers without refresh |

## 4. Users and Roles

### 4.1 App roles (account level)

| Role | Can do |
|------|--------|
| **Admin** | Everything a Member can, plus manage users and the service catalog, and reassign the Incident Commander of any non-Closed incident (added 2026-12-03, people spec OQ-3) |
| **Member** | Log in, declare incidents, join incidents, act within the incident roles held |

### 4.2 Incident roles (per incident)

| Role | Count | Responsibility |
|------|-------|----------------|
| **Incident Commander (IC)** | Exactly 1 | Owns the incident. Changes severity/status, assigns roles, posts stakeholder updates, closes the incident |
| **Communications Lead** | 0..1 | Posts stakeholder updates (shares this permission with IC) |
| **Responder** | 0..n | Investigates, adds timeline notes, owns action items |
| **Observer** | 0..n | Read-only follower of the incident |

A user can hold only one role per incident. The declarer becomes IC by default.

### 4.3 Severity definitions

| Level | Meaning |
|-------|---------|
| **SEV1** | Critical: full outage or data loss, many customers affected |
| **SEV2** | Major: core feature degraded, significant customer impact |
| **SEV3** | Minor: partial degradation, workaround exists |
| **SEV4** | Low: cosmetic or internal-only impact |

## 5. Modules (Units of Work)

Each need from the problem statement maps to one module. Two supporting modules cover identity and shared data.

| Module | Need covered | Summary |
|--------|--------------|---------|
| `auth` | (supporting) | Login, sessions, app roles, user management |
| `incidents` | Understand what's broken | Declare incident, severity, status, affected services, symptoms |
| `people` | Coordinate people | Incident roles, join/leave, hand off IC, assign owners |
| `communications` | Communicate updates | Status updates, stakeholder updates, stakeholder status view |
| `actions` | Track actions | Action items with owner, status, due date |
| `timeline-postmortem` | Document what happened | Auto + manual timeline, postmortem doc, close gate |
| `realtime` | (supporting) | Live push of incident changes to connected viewers |

## 6. Functional Requirements

IDs use the module prefix. **Must** = v1 scope. **Should** = v1 if time allows.

### 6.1 `auth` — Identity and access

| ID | Requirement | Priority |
|----|-------------|----------|
| AUTH-1 | User logs in with email and password; logs out | Must |
| AUTH-2 | Passwords stored hashed (never plain text) | Must |
| AUTH-3 | Unauthenticated users can only see the login page | Must |
| AUTH-4 | Admin creates users, sets app role, deactivates users | Must |
| AUTH-5 | Seed script creates first Admin account | Must |
| AUTH-6 | User changes own password | Must (raised from Should, 2026-12-03, auth spec A3) |
| AUTH-7 | Admin resets a user's password to a temporary one; the user must change it at next login | Must |
| AUTH-8 | Account safeguards: login rate limit (5 failures / 15 min), last active Admin cannot be deactivated or demoted, Admin cannot deactivate/demote/reset themself, user who is IC of a non-Closed incident cannot be deactivated, deactivated users can be reactivated (never hard-deleted) | Must |

### 6.2 `incidents` — Understand what's broken

| ID | Requirement | Priority |
|----|-------------|----------|
| INC-1 | Any Member declares an incident with: title, severity (SEV1–4), summary/symptoms, affected services (1..n) | Must |
| INC-2 | New incident starts in status **Investigating**; declarer becomes IC | Must |
| INC-3 | Incident gets a readable ID (e.g. `INC-0042`) and records created/resolved/closed timestamps | Must |
| INC-4 | IC changes severity at any time; change is recorded on the timeline | Must |
| INC-5 | IC moves status forward through Investigating → Identified → Monitoring → Resolved → Closed. Moving back one step from Monitoring/Resolved is allowed (regression). Closed is final | Must |
| INC-6 | Title, summary/symptoms and affected services can be edited by IC or Responders while not Closed (title added 2026-12-03, incidents spec OQ-3) | Must |
| INC-7 | Incident list page: filter by status, severity, service; sort by created date; active incidents shown first | Must |
| INC-8 | Incident detail page shows: header (ID, title, severity, status, IC, duration), affected services, people, timeline, actions, updates | Must |
| INC-9 | Admin manages a service catalog (name, description, owning team); incidents reference catalog services | Must |
| INC-10 | Dashboard counts: open incidents by severity | Should |

### 6.3 `people` — Coordinate people

| ID | Requirement | Priority |
|----|-------------|----------|
| PPL-1 | Any Member joins an open incident (any status except Closed) as Responder or Observer | Must |
| PPL-2 | IC adds users to the incident, assigns or changes their incident role, and removes participants (remove added 2026-12-03, people spec OQ-6) | Must |
| PPL-3 | IC hands off the IC role to another participant; exactly one IC at all times | Must |
| PPL-4 | Participants leave the incident (IC must hand off first) | Must |
| PPL-5 | Every role change, join and leave is recorded on the timeline | Must |
| PPL-6 | Incident page lists participants grouped by role | Must |
| PPL-7 | Admin reassigns the IC of any non-Closed incident; the change is recorded on the timeline (added 2026-12-03, people spec OQ-3) | Must |

### 6.4 `communications` — Communicate updates

| ID | Requirement | Priority |
|----|-------------|----------|
| COM-1 | IC or Comms Lead posts a **stakeholder update**: message + current status + severity snapshot | Must |
| COM-2 | Stakeholder updates are listed newest-first on the incident page | Must |
| COM-3 | **Stakeholder status view**: read-only page for any logged-in user listing active incidents with latest stakeholder update, severity, status, affected services (no internal notes) | Must |
| COM-4 | Status change prompts the IC to post a stakeholder update (optional, can skip) | Should |
| COM-5 | Shows "last update N minutes ago" and highlights SEV1/SEV2 incidents with no update in 30 minutes | Should |
| COM-6 | Stakeholder update templates (e.g. "Investigating", "Mitigated") | Should |

### 6.5 `actions` — Track actions

| ID | Requirement | Priority |
|----|-------------|----------|
| ACT-1 | Participants except Observers create action items: title, description, owner (any active user), optional due date | Must |
| ACT-2 | Action status: Open → In Progress → Done, or Cancelled. Allowed transitions are listed in `modules/actions/spec.md` §4.2 (includes step back and reopen) | Must |
| ACT-3 | Action type: **Mitigation** (during incident) or **Follow-up** (after, from postmortem) | Must |
| ACT-4 | Owner or IC updates action status and details (title, description, owner, due date); changes recorded on the timeline | Must |
| ACT-5 | "My actions" page: all actions owned by the logged-in user across incidents | Must |
| ACT-6 | Overdue actions (past due date, not Done/Cancelled) are flagged | Should |

### 6.6 `timeline-postmortem` — Document what happened

| ID | Requirement | Priority |
|----|-------------|----------|
| TL-1 | Timeline auto-records: declare, severity change, status change, title/summary edit, role change, join/leave, service change, action created/updated, stakeholder update | Must |
| TL-2 | Participants add manual timeline notes (free text, with optional "happened at" time for back-filling) | Must |
| TL-3 | Timeline is append-only: entries cannot be deleted; notes can be edited only by their author, edit is marked | Must |
| TL-4 | Timeline entries show time, author, type; filterable by type | Must |
| PM-1 | IC creates a postmortem once the incident is **Resolved** | Must |
| PM-2 | Postmortem template sections: Summary, Impact, Root cause, Trigger, Resolution, Timeline (pre-filled from incident timeline, editable), What went well, What went wrong, Lessons learned, Follow-up actions | Must |
| PM-3 | Follow-up actions created from the postmortem are linked action items (type Follow-up) | Must |
| PM-4 | Postmortem status: Draft → In Review → Published | Must |
| PM-5 | **Close gate**: SEV1/SEV2 incident cannot be Closed until its postmortem is Published. SEV3/SEV4 can close without one | Must |
| PM-6 | Published postmortem is read-only and viewable by all logged-in users | Must |
| PM-7 | Export postmortem as Markdown | Should |

### 6.7 `realtime` — Live updates

| ID | Requirement | Priority |
|----|-------------|----------|
| RT-1 | Incident detail page receives live updates for timeline, status, severity, participants, actions and stakeholder updates without refresh | Must |
| RT-2 | Incident list and stakeholder status view update live when incidents are declared or change status/severity | Must |
| RT-3 | Client reconnects automatically after connection loss and re-syncs current state | Must |
| RT-4 | Only authenticated users receive live events | Must |

## 7. Non-Functional Requirements

| ID | Requirement |
|----|-------------|
| NFR-1 | **Security**: all API endpoints require auth except login; authorization enforced server-side per app role and incident role; input validated on server |
| NFR-2 | **Audit**: every state change records who and when (timeline is the audit log) |
| NFR-3 | **Performance**: page loads < 2s and live events delivered < 1s on local/demo setup with up to 50 concurrent users |
| NFR-4 | **Usability**: incident can be declared in under 30 seconds; responsive layout works on laptop and tablet widths |
| NFR-5 | **Testability**: automated tests for business rules (lifecycle, role rules, close gate); target ≥ 80% coverage on backend domain logic |
| NFR-6 | **Time**: all timestamps stored in UTC, displayed in the user's local timezone. Times written inside stored text (postmortem Timeline section, Markdown export) are in UTC and labeled `UTC` (added 2026-12-03, timeline-postmortem spec T7) |
| NFR-7 | **Runability**: app starts locally with one documented command (e.g. Docker Compose) and includes seed data |

## 8. Business Rules (summary)

1. Exactly one Incident Commander per incident at all times.
2. Only IC changes severity and status; only IC or Comms Lead posts stakeholder updates.
3. Status moves forward one step at a time; one step back allowed from Monitoring/Resolved; Closed is terminal.
4. SEV1/SEV2 need a Published postmortem before Close.
5. Postmortem can only be created once status is Resolved.
6. Timeline is append-only.
7. Closed incidents are read-only (except follow-up action status).

## 9. Out of Scope (v1)

- Email, SMS, Slack, Teams or other external notifications
- On-call schedules, paging and escalation policies (PagerDuty-style)
- Monitoring/alerting integrations that auto-create incidents
- SSO / OAuth login
- Public (unauthenticated) status page
- Multi-tenant / multi-organization support
- File attachments and screenshots
- Mobile native apps

## 10. Assumptions

- Single organization, internal tool; users are engineers and stakeholders of one company.
- Demo/assessment scale (tens of users, hundreds of incidents).
- English-only UI.

## 11. Open Questions

None blocking. Raise any during review.

## 12. Next Steps (AI-DLC)

1. **Gate**: human review and approval of this `REQUIREMENTS.md`.
2. Write `CONTEXT.md` (architecture, conventions, tech stack details) and get approval.
3. Per module, in order `auth` → `incidents` → `people` → `actions` → `communications` → `timeline-postmortem` → `realtime`: `spec.md` → `plan.md` → `tasks.md` → `testcases.md` → code, with approval at each gate.
