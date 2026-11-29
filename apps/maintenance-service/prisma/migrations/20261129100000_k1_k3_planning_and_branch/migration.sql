-- CreateTable
CREATE TABLE "maintenance_commitments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "registration_id" UUID NOT NULL,
    "equipment_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "customer_site_id" UUID,
    "branch_id" UUID,
    "commitment_version" INTEGER NOT NULL DEFAULT 1,
    "maintenance_status" VARCHAR(20) NOT NULL,
    "planning_status" VARCHAR(30) NOT NULL DEFAULT 'WAITING_PLANNING',
    "handover_completed" BOOLEAN NOT NULL DEFAULT false,
    "handover_date" DATE,
    "schedule_locked" BOOLEAN NOT NULL DEFAULT false,
    "locked_by" UUID,
    "locked_at" TIMESTAMPTZ(6),
    "maintenance_count" INTEGER,
    "fixed_dates" JSONB,
    "source_snapshot" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_commitments_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "maintenance_plans"
  ADD COLUMN "branch_id" UUID,
  ADD COLUMN "schedule_mode" VARCHAR(20) NOT NULL DEFAULT 'RECURRING',
  ADD COLUMN "max_occurrences" INTEGER,
  ADD COLUMN "fixed_dates" JSONB,
  ADD COLUMN "commitment_id" UUID;

-- Update status CHECK constraint safely
DO $$ DECLARE r record;
BEGIN
  FOR r IN (
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'maintenance_plans'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
  ) LOOP
    EXECUTE 'ALTER TABLE maintenance_plans DROP CONSTRAINT ' || quote_ident(r.conname);
  END LOOP;
END $$;

ALTER TABLE "maintenance_plans"
  ADD CONSTRAINT "maintenance_plans_status_check" CHECK (status IN ('AWAITING_HANDOVER', 'ACTIVE', 'PAUSED', 'INACTIVE')),
  ADD CONSTRAINT "maintenance_plans_schedule_mode_check" CHECK (schedule_mode IN ('RECURRING', 'FIXED_DATES')),
  ADD CONSTRAINT "maintenance_plans_max_occurrences_check" CHECK (max_occurrences IS NULL OR max_occurrences > 0);

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_commitments_tenant_id_registration_id_key" ON "maintenance_commitments"("tenant_id", "registration_id");
CREATE UNIQUE INDEX "maintenance_commitments_tenant_id_id_key" ON "maintenance_commitments"("tenant_id", "id");
CREATE INDEX "idx_maintenance_commitments_equipment" ON "maintenance_commitments"("tenant_id", "equipment_id");
CREATE INDEX "idx_maintenance_commitments_branch_status" ON "maintenance_commitments"("tenant_id", "branch_id", "planning_status");
CREATE INDEX "idx_maintenance_plans_branch" ON "maintenance_plans"("tenant_id", "branch_id", "status");

-- Check constraints on maintenance_commitments
ALTER TABLE "maintenance_commitments"
  ADD CONSTRAINT "maintenance_commitments_status_check" CHECK (maintenance_status IN ('YES', 'NO', 'UNKNOWN')),
  ADD CONSTRAINT "maintenance_commitments_planning_check" CHECK (planning_status IN ('NO_PACKAGE', 'MISSING_COMMITMENT', 'WAITING_PLANNING', 'PREPARED', 'ACTIVE', 'INACTIVE'));

-- Foreign Key (same database)
ALTER TABLE "maintenance_plans"
  ADD CONSTRAINT "maintenance_plans_commitment_fkey" FOREIGN KEY ("tenant_id", "commitment_id") REFERENCES "maintenance_commitments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;
