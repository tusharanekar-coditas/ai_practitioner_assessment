-- Actions module: ActionItem model (actions plan section 3.2).
-- The table part is the output of `prisma migrate diff` against the previous schema. The three CHECK constraints at the
-- end are hand-written (Prisma cannot model them). postmortem_id has no foreign key on purpose: `postmortems` does not
-- exist yet and the timeline-postmortem migration adds it (plan A4).


-- CreateEnum
CREATE TYPE "ActionStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ActionType" AS ENUM ('MITIGATION', 'FOLLOW_UP');

-- CreateTable
CREATE TABLE "action_items" (
    "id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "postmortem_id" UUID,
    "type" "ActionType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(5000),
    "owner_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "status" "ActionStatus" NOT NULL DEFAULT 'OPEN',
    "due_date" DATE,
    "ended_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "action_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "action_items_incident_id_idx" ON "action_items"("incident_id");

-- CreateIndex
CREATE INDEX "action_items_owner_id_status_idx" ON "action_items"("owner_id", "status");

-- CreateIndex
CREATE INDEX "action_items_postmortem_id_idx" ON "action_items"("postmortem_id");

-- AddForeignKey
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written data guards the API already enforces (plan section 3.2).
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_title_not_blank" CHECK (length(btrim("title")) > 0);

ALTER TABLE "action_items" ADD CONSTRAINT "action_items_ended_at_matches_status"
  CHECK (("status" IN ('DONE', 'CANCELLED')) = ("ended_at" IS NOT NULL));

ALTER TABLE "action_items" ADD CONSTRAINT "action_items_follow_up_type"
  CHECK ("postmortem_id" IS NULL OR "type" = 'FOLLOW_UP');
