-- People module: full Participant model (people plan section 4.1).
--   1. add added_by_id, role_since, updated_at as nullable columns
--   2. backfill the rows the incidents build created (added_by_id = user_id, role_since = updated_at = created_at)
--   3. make them NOT NULL, add the foreign key (and keep role_since's default, like the Prisma model)
--   4. partial unique index participants_one_comms_lead (at most one COMMS_LEAD per incident)
-- Prisma cannot model partial indexes: participants_one_commander (incidents migration) and
-- participants_one_comms_lead are hand-written. Every later generated migration must be checked for a stray
-- DROP INDEX participants_one_* (people plan P5).

-- AlterTable
ALTER TABLE "participants" ADD COLUMN "added_by_id" UUID,
ADD COLUMN "role_since" TIMESTAMPTZ,
ADD COLUMN "updated_at" TIMESTAMPTZ;

-- Backfill
UPDATE "participants"
SET "added_by_id" = "user_id", "role_since" = "created_at", "updated_at" = "created_at";

-- AlterTable
ALTER TABLE "participants" ALTER COLUMN "added_by_id" SET NOT NULL,
ALTER COLUMN "role_since" SET NOT NULL,
ALTER COLUMN "role_since" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "updated_at" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "participants" ADD CONSTRAINT "participants_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: at most one COMMS_LEAD per incident (spec section 4.1, PE-R2).
CREATE UNIQUE INDEX participants_one_comms_lead ON participants (incident_id) WHERE role = 'COMMS_LEAD';
