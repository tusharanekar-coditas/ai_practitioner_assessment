# Incident Management

Web app to declare, run and close production incidents. Built module by module with the AI-DLC workflow in
[`CLAUDE.md`](./CLAUDE.md). Requirements: [`REQUIREMENTS.md`](./REQUIREMENTS.md). Architecture and conventions:
[`CONTEXT.md`](./CONTEXT.md).

Monorepo (npm workspaces): `apps/api` (Express + Prisma), `apps/web` (React + Vite), `packages/shared`
(Zod schemas, enums, types), `e2e` (Playwright).

## Run locally

Needs Docker with Compose.

```bash
cp .env.example .env
docker compose up
```

First start installs dependencies inside the containers, so allow a few minutes. When it is up:

| What            | URL                                  |
| --------------- | ------------------------------------ |
| Web app         | http://localhost:5173                |
| API health      | http://localhost:3000/api/v1/health  |
| Postgres        | `localhost:5432` (user `incident`)   |

`docker compose up` starts Postgres, the API (applies migrations, then runs with reload) and the web dev server.
Seeding is a separate command so restarts never re-seed: `npm run db:seed` (see "Seed data" once the `auth` module
is built).

## Without Docker

Needs Node.js 22 or newer and a local PostgreSQL 16 with databases `incident` and `incident_test`
(see `docker/postgres/init.sql`).

```bash
cp .env.example .env     # adjust DATABASE_URL if needed
npm install
npm run db:migrate
npm run dev              # API on :3000, web on :5173
```

## Scripts

| Command             | Does                                                                 |
| ------------------- | -------------------------------------------------------------------- |
| `npm run dev`       | API and web in watch mode                                            |
| `npm run build`     | Type-check and build every workspace                                 |
| `npm run typecheck` | Type-check every workspace                                           |
| `npm run lint`      | ESLint                                                               |
| `npm test`          | Unit and integration tests (integration tests need Postgres running) |
| `npm run test:e2e`  | Playwright against a running stack                                   |
| `npm run db:migrate`| Apply Prisma migrations                                              |
| `npm run db:seed`   | Seed data                                                            |
