-- AlterTable
ALTER TABLE "parts" ADD COLUMN     "compatible_models" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "group_name" VARCHAR(100),
ADD COLUMN     "manufacturer" VARCHAR(150),
ADD COLUMN     "manufacturer_code" VARCHAR(100),
ADD COLUMN     "specifications" TEXT,
ADD COLUMN     "track_expiry" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tracking_mode" VARCHAR(20) NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "stocks" ADD COLUMN     "bin" VARCHAR(50),
ADD COLUMN     "last_received_on" DATE,
ADD COLUMN     "level" VARCHAR(50),
ADD COLUMN     "quantity_held" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "shelf" VARCHAR(50);

-- AlterTable
ALTER TABLE "stock_transactions" ADD COLUMN     "bin" VARCHAR(50),
ADD COLUMN     "expires_on" DATE,
ADD COLUMN     "level" VARCHAR(50),
ADD COLUMN     "lot_number" VARCHAR(100),
ADD COLUMN     "received_on" DATE,
ADD COLUMN     "serial_number" VARCHAR(100),
ADD COLUMN     "shelf" VARCHAR(50),
ADD COLUMN     "transfer_id" UUID;

-- AlterTable
ALTER TABLE "work_order_parts" ADD COLUMN     "quantity_lost" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "part_requests" ADD COLUMN     "warehouse_id" UUID;

-- CreateTable
CREATE TABLE "warehouse_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "user_name" VARCHAR(200) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "warehouse_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "transfer_no" VARCHAR(40) NOT NULL,
    "source_warehouse_id" UUID NOT NULL,
    "destination_warehouse_id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "part_request_id" UUID,
    "work_order_id" UUID,
    "work_order_no" VARCHAR(100),
    "technician_user_id" UUID,
    "lot_number" VARCHAR(100),
    "serial_number" VARCHAR(100),
    "expires_on" DATE,
    "delivery_mode" VARCHAR(20) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
    "quantity_requested" DECIMAL(12,2) NOT NULL,
    "quantity_approved" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "quantity_shipped" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "quantity_received" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "quantity_used" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "quantity_returned" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "quantity_resolved" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "needed_on" DATE,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "requested_by" UUID NOT NULL,
    "source_confirmed_by" UUID,
    "destination_confirmed_by" UUID,
    "technician_report" TEXT,
    "service_report_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "warehouse_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_batches" (
    "quantity_held" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "trace_code" VARCHAR(100) NOT NULL,
    "expires_on" DATE,
    "quantity" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "quarantine" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "stock_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_assignments_tenant_id_user_id_key" ON "warehouse_assignments"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "warehouse_transfers_tenant_id_source_warehouse_id_status_idx" ON "warehouse_transfers"("tenant_id", "source_warehouse_id", "status");

-- CreateIndex
CREATE INDEX "warehouse_transfers_tenant_id_destination_warehouse_id_stat_idx" ON "warehouse_transfers"("tenant_id", "destination_warehouse_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_transfers_tenant_id_transfer_no_key" ON "warehouse_transfers"("tenant_id", "transfer_no");

-- CreateIndex
CREATE INDEX "stock_batches_tenant_id_part_id_expires_on_idx" ON "stock_batches"("tenant_id", "part_id", "expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "stock_batches_warehouse_id_part_id_trace_code_key" ON "stock_batches"("warehouse_id", "part_id", "trace_code");

-- AddForeignKey
ALTER TABLE "warehouse_assignments" ADD CONSTRAINT "warehouse_assignments_tenant_id_warehouse_id_fkey" FOREIGN KEY ("tenant_id", "warehouse_id") REFERENCES "warehouses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve legacy records: unknown receipt dates remain NULL, never invent an actual arrival date.
-- Assign legacy requests automatically only when the branch has exactly one active warehouse.
UPDATE part_requests p SET warehouse_id=w.id FROM warehouses w
WHERE w.tenant_id=p.tenant_id AND w.branch_id=p.branch_id AND w.status='ACTIVE'
AND (SELECT count(*) FROM warehouses x WHERE x.tenant_id=p.tenant_id AND x.branch_id=p.branch_id AND x.status='ACTIVE')=1;
ALTER TABLE stocks ADD CONSTRAINT stocks_held_valid CHECK(quantity_held>=0 AND quantity_held<=quantity);
ALTER TABLE stock_batches ADD CONSTRAINT stock_batches_balances_valid CHECK(quantity>=0 AND quarantine>=0 AND quantity_held>=0 AND quantity_held<=quantity);
ALTER TABLE parts ADD CONSTRAINT parts_tracking_valid CHECK(tracking_mode IN ('NONE','LOT','SERIAL'));
ALTER TABLE warehouse_transfers ADD CONSTRAINT transfers_warehouses_different CHECK(source_warehouse_id<>destination_warehouse_id),
 ADD CONSTRAINT transfers_quantities_valid CHECK(quantity_requested>0 AND quantity_approved>=0 AND quantity_approved<=quantity_requested AND quantity_shipped>=0 AND quantity_shipped<=quantity_approved AND quantity_received>=0 AND quantity_resolved>=0 AND quantity_received+quantity_resolved<=quantity_shipped AND quantity_used>=0 AND quantity_returned>=0 AND quantity_used+quantity_returned<=quantity_received),
 ADD CONSTRAINT transfers_status_valid CHECK(status IN ('REQUESTED','APPROVED','IN_TRANSIT','RECEIVED','REPORTED','CLOSED','CANCELLED','REJECTED')),
 ADD CONSTRAINT transfers_delivery_valid CHECK(delivery_mode IN ('WAREHOUSE','TECHNICIAN')),
 ADD CONSTRAINT transfer_source_fk FOREIGN KEY(tenant_id,source_warehouse_id) REFERENCES warehouses(tenant_id,id),
 ADD CONSTRAINT transfer_destination_fk FOREIGN KEY(tenant_id,destination_warehouse_id) REFERENCES warehouses(tenant_id,id),
 ADD CONSTRAINT transfer_part_fk FOREIGN KEY(tenant_id,part_id) REFERENCES parts(tenant_id,id),
 ADD CONSTRAINT transfer_request_fk FOREIGN KEY(tenant_id,part_request_id) REFERENCES part_requests(tenant_id,id);
ALTER TABLE stock_batches ADD CONSTRAINT batch_part_fk FOREIGN KEY(tenant_id,part_id) REFERENCES parts(tenant_id,id),
 ADD CONSTRAINT batch_warehouse_fk FOREIGN KEY(tenant_id,warehouse_id) REFERENCES warehouses(tenant_id,id);
ALTER TABLE part_requests ADD CONSTRAINT request_warehouse_fk FOREIGN KEY(tenant_id,warehouse_id) REFERENCES warehouses(tenant_id,id);
ALTER TABLE work_order_parts DROP CONSTRAINT usage_reconciliation;
ALTER TABLE work_order_parts ADD CONSTRAINT usage_reconciliation CHECK(quantity_confirmed_used>=0 AND quantity_lost>=0 AND quantity_returned+quantity_confirmed_used+quantity_lost<=quantity_used);
