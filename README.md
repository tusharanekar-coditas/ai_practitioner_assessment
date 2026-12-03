# Incident Management

Web app to declare, run and close production incidents. Built module by module with the AI-DLC workflow in
[`CLAUDE.md`](./CLAUDE.md). Requirements: [`REQUIREMENTS.md`](./REQUIREMENTS.md). Architecture and conventions:
[`CONTEXT.md`](./CONTEXT.md).

Monorepo (npm workspaces): `apps/api` (Express + Prisma), `apps/web` (React + Vite), `packages/shared`
(Zod schemas, enums, types), `e2e` (Playwright).

Modules built so far: `auth` (login, sessions, user management). See [`modules/auth/`](./modules/auth).

## Run locally

Needs Docker with Compose.

```bash
cp .env.example .env
docker compose up
```

First start installs dependencies inside the containers, so allow a few minutes. When it is up:

| What       | URL                                 |
| ---------- | ----------------------------------- |
| Web app    | http://localhost:5173               |
| API health | http://localhost:3000/api/v1/health |
| Postgres   | `localhost:5432` (user `incident`)  |

`docker compose up` starts Postgres, the API (applies migrations, then runs with reload) and the web dev server.
Seeding is a separate command so restarts never re-seed. In a second terminal:

```bash
docker compose exec api npm run db:seed
```

(or `npm run db:seed` on the host, which uses `DATABASE_URL` from `.env` and the published Postgres port).

## Seeded accounts

`npm run db:seed` creates these accounts if they do not exist. Running it again changes nothing.

| Account         | Email                                   | Password                                   | Role   |
| --------------- | --------------------------------------- | ------------------------------------------ | ------ |
| First Admin     | `SEED_ADMIN_EMAIL` (`admin@example.test`) | `SEED_ADMIN_PASSWORD` (`change-me-admin`) | Admin  |
| Demo Member     | `alice@example.test`                    | `SEED_DEMO_PASSWORD` (`change-me-demo`)   | Member |
| Demo Member     | `bob@example.test`                      | `SEED_DEMO_PASSWORD` (`change-me-demo`)   | Member |
| Demo Member     | `carol@example.test`, `dave@example.test`, `erin@example.test` | `SEED_DEMO_PASSWORD` | Member |

The values in parentheses are the defaults of `.env.example`. Change them in `.env` before seeding anything
that is not a throwaway machine.

## Seeded services and incidents

The same `npm run db:seed` also adds a sample service catalog and six incidents (skipped by title if they already
exist, so running it again adds nothing). The incidents are created through the real declare and status-change code
as Alice or Bob, so each has an Incident Commander and a matching timeline.

| Services | Owning team |
|----------|-------------|
| Checkout API, Payments Gateway | Payments |
| Auth Service | Identity |
| Search | Discovery |
| Notifications | Engagement |
| Legacy Reports (archived, still shown on its old incident) | Data |

| Incident | Severity | Status | IC |
|----------|----------|--------|----|
| Checkout API returning 500 errors | SEV1 | Investigating | Alice |
| Payments database failover in progress | SEV1 | Investigating | Bob |
| Search results are out of date | SEV2 | Identified | Bob |
| Notification emails are delayed | SEV3 | Monitoring | Alice |
| Some users cannot log in | SEV2 | Resolved | Bob |
| Typo in the invoice PDF footer | SEV4 | Closed | Alice |

The dashboard then shows 2 active SEV1, 1 SEV2, 1 SEV3 and 1 resolved incident awaiting close. A SEV1 or SEV2 incident cannot
be closed until the `timeline-postmortem` module publishes a postmortem (until then the close gate refuses it). The
Admin manages the catalog at `/admin/services`.

The seed also adds people to the open sample incidents (a Comms Lead, Responders and an Observer, from Carol, Dave,
Erin and the other demo Member), through the same join and add code, so their timelines show who joined and when.
The closed incident keeps only its Incident Commander.

## Incident roles and hand-off

Every person on an incident has one role: **Incident Commander (IC)**, **Comms Lead**, **Responder** or **Observer**.
An incident has exactly one IC, always, and at most one Comms Lead. Everyone logged in can see everyone on every
incident; the **People** panel on the incident page lists them by role.

- **Join:** any Member joins an open incident (any status except Closed) as Responder or Observer.
- **Leave:** anyone except the IC. The IC must hand off first.
- **Change your own role:** Responder and Observer switch between the two; a Comms Lead can step down.
- **The IC** adds people (Comms Lead, Responder or Observer), changes their roles and removes them. Only one Comms
  Lead at a time: change the current one first.
- **Hand off command:** the IC picks another participant, who becomes IC at once. The old IC chooses their role
  afterwards (Responder by default, or Observer, or Comms Lead if that slot is free).
- **Admins** have no incident role by default. An Admin who is not the IC can **Reassign Commander** to any active user
  when the IC is not available; that user is added to the incident if needed. This also lets an Admin deactivate an
  absent IC, because a user who is IC of an open incident cannot be deactivated.
- A Closed incident is read-only, including its people. Every change is written to the incident timeline.

## Actions and My actions

The **Actions** panel on the incident page lists the incident's action items in two groups, **Mitigation** (worked during
the incident) and **Follow-up** (after it, often from the postmortem). Everyone logged in can read them.

- **Create:** the IC, Comms Lead and Responders add an action (title, type, an active user as owner, optional description
  and due date) while the incident is not Closed. Observers and people not on the incident cannot, and an Admin gets no
  extra right. The owner does not have to be on the incident.
- **Status:** `Open`, `In progress`, `Done`, `Cancelled`. Only the owner or the IC changes it. Allowed moves: Open to In
  progress, Done or Cancelled; In progress to Open, Done or Cancelled; Done or Cancelled back to Open (reopen). Nothing
  else (reopen first). Setting the same status changes nothing.
- **Edit:** the owner or the IC edits title, description, due date and owner, in any status, while the incident is not
  Closed. Actions are never deleted: cancel them.
- **After Close:** only the status of a Follow-up can still change (including reopen). Mitigation actions stay as they were
  and are read-only. Closing is not blocked by open actions.
- **Overdue:** an open action whose due date is before today (in your own time zone) shows an "Overdue" badge.
- **My actions** (top bar): everything you own across incidents, default Open and In progress, with filters (status,
  type, "Overdue only") and sorting. You can change the status in place.
- Every create, edit and status change is written to the incident timeline. The seed adds a few sample actions
  (including one overdue) through the same code.

## Users and passwords

- **Create a user:** log in as an Admin, open **Users**, choose **New user**, set a temporary password and
  share it with the person. They must change it the first time they log in.
- **Reset a forgotten password:** Admin opens **Users**, chooses **Reset password** on the user's row and sets a
  new temporary password. The user is logged out everywhere and must change it at next login. (There is no email
  in v1.)
- **Change your own password:** user menu (top right), **Change password**.
- **Locked out after 5 wrong passwords:** the email is locked for 15 minutes. For local development you can
  clear it with `DELETE FROM login_throttles;` in the `incident` database.
- **The only Admin forgot the password** (local development): delete that user row
  (`DELETE FROM users WHERE email = 'admin@example.test';`) and run `npm run db:seed` again. The seed
  re-creates the Admin from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`.

## Without Docker

Needs Node.js 22 or newer and a local PostgreSQL 16 with databases `incident` and `incident_test`
(see `docker/postgres/init.sql`).

```bash
cp .env.example .env     # adjust DATABASE_URL if needed
npm install
npm run db:migrate
npm run db:seed
npm run dev              # API on :3000, web on :5173
```

## Scripts

| Command              | Does                                                                  |
| -------------------- | --------------------------------------------------------------------- |
| `npm run dev`        | API and web in watch mode                                             |
| `npm run build`      | Type-check and build every workspace                                  |
| `npm run typecheck`  | Type-check every workspace                                            |
| `npm run lint`       | ESLint                                                                |
| `npm test`           | All unit, component and integration tests (integration needs Postgres) |
| `npm run test:e2e`   | Playwright against a running, seeded stack                            |
| `npm run db:migrate` | Apply Prisma migrations                                               |
| `npm run db:seed`    | Seed data                                                             |

### Tests

- `packages/shared` and `apps/web`: `npm test -w packages/shared`, `npm test -w apps/web`. No database needed.
- `apps/api`: `npm run test:unit -w apps/api` needs no database. `npm test -w apps/api` also runs the
  integration tests (Supertest, session store, repositories, seed) against the `incident_test` database, which is
  reset at the start of each run (`TEST_DATABASE_URL` in `.env`, default
  `postgresql://incident:incident@localhost:5432/incident_test`). Start Postgres first
  (`docker compose up db`). `npm run test:coverage -w apps/api` enforces the 80% line gate on `src/modules/**`.
- End-to-end: start the stack and seed it (see above), then `npm run test:e2e`. The Playwright browser is
  installed once with `npx playwright install chromium`.
