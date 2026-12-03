-- Incidents module: services, incidents, incident_services, participants (people, early part),
-- timeline_entries (timeline-postmortem, early part).
--
-- WARNING: this file contains hand-written SQL that Prisma cannot model (incidents plan P1, P2, section 3.2).
-- It must be kept when migrations are regenerated or squashed. Deployments must run "prisma migrate deploy",
-- never "prisma db push":
--   1. sequence incident_number_seq (readable incident numbers, never reused)
--   2. unique index services_name_lower_key on lower(name) (case-insensitive service names)
--   3. partial unique index participants_one_commander (at most one COMMANDER per incident)

-- Hand-written: readable incident numbers (P1). Created before the incidents table, which uses it as a default.
CREATE SEQUENCE incident_number_seq START 1;

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('SEV1', 'SEV2', 'SEV3', 'SEV4');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "IncidentRole" AS ENUM ('COMMANDER', 'COMMS_LEAD', 'RESPONDER', 'OBSERVER');

-- CreateEnum
CREATE TYPE "TimelineEntryType" AS ENUM ('INCIDENT_DECLARED', 'SEVERITY_CHANGED', 'STATUS_CHANGED', 'SERVICES_CHANGED', 'INCIDENT_DETAILS_CHANGED', 'PARTICIPANT_JOINED', 'PARTICIPANT_ADDED', 'PARTICIPANT_ROLE_CHANGED', 'PARTICIPANT_LEFT', 'PARTICIPANT_REMOVED', 'COMMANDER_CHANGED', 'ACTION_CREATED', 'ACTION_UPDATED', 'STAKEHOLDER_UPDATE_POSTED', 'NOTE', 'POSTMORTEM_CREATED', 'POSTMORTEM_STATUS_CHANGED');

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "owning_team" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" UUID NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT nextval('incident_number_seq'),
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "severity" "Severity" NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'INVESTIGATING',
    "declared_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "resolved_at" TIMESTAMPTZ,
    "closed_at" TIMESTAMPTZ,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_services" (
    "incident_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_services_pkey" PRIMARY KEY ("incident_id","service_id")
);

-- CreateTable
CREATE TABLE "participants" (
    "id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "IncidentRole" NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timeline_entries" (
    "id" UUID NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "incident_id" UUID NOT NULL,
    "type" "TimelineEntryType" NOT NULL,
    "actor_id" UUID,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "body" TEXT,
    "details" JSONB NOT NULL,
    "edited_at" TIMESTAMPTZ,

    CONSTRAINT "timeline_entries_pkey" PRIMARY KEY ("id")
);

-- Hand-written: tie the sequence to the column, so TRUNCATE ... RESTART IDENTITY resets it in tests.
ALTER SEQUENCE incident_number_seq OWNED BY "incidents"."seq";

-- CreateIndex
CREATE UNIQUE INDEX "incidents_seq_key" ON "incidents"("seq");

-- CreateIndex
CREATE INDEX "incidents_status_created_at_idx" ON "incidents"("status", "created_at");

-- CreateIndex
CREATE INDEX "incidents_severity_idx" ON "incidents"("severity");

-- CreateIndex
CREATE INDEX "incident_services_service_id_idx" ON "incident_services"("service_id");

-- CreateIndex
CREATE INDEX "participants_user_id_role_idx" ON "participants"("user_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "participants_incident_id_user_id_key" ON "participants"("incident_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "timeline_entries_seq_key" ON "timeline_entries"("seq");

-- CreateIndex
CREATE INDEX "timeline_entries_incident_id_occurred_at_idx" ON "timeline_entries"("incident_id", "occurred_at");

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_declared_by_id_fkey" FOREIGN KEY ("declared_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_services" ADD CONSTRAINT "incident_services_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_services" ADD CONSTRAINT "incident_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participants" ADD CONSTRAINT "participants_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participants" ADD CONSTRAINT "participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_entries" ADD CONSTRAINT "timeline_entries_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_entries" ADD CONSTRAINT "timeline_entries_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written: service names are unique ignoring case, archived services included (IN-R17, P2).
CREATE UNIQUE INDEX services_name_lower_key ON services (lower(name));

-- Hand-written: at most one COMMANDER per incident (spec section 5.5).
CREATE UNIQUE INDEX participants_one_commander ON participants (incident_id) WHERE role = 'COMMANDER';
