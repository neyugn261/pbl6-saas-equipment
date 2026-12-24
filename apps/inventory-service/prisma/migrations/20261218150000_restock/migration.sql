-- AlterTable
ALTER TABLE "inventory_operations" ADD COLUMN     "restock_id" UUID;

-- CreateTable
CREATE TABLE "restock_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT NOT NULL,
    "needed_on" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restock_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restock_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "part_id" UUID,
    "snapshot" JSONB NOT NULL,
    "requested" DECIMAL(12,2) NOT NULL,
    "approved" DECIMAL(12,2),
    "note" TEXT,

    CONSTRAINT "restock_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restock_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" VARCHAR(24) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restock_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "restock_requests_tenant_id_warehouse_id_status_idx" ON "restock_requests"("tenant_id", "warehouse_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "restock_requests_tenant_id_id_key" ON "restock_requests"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "restock_requests_tenant_id_code_key" ON "restock_requests"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "restock_lines_tenant_id_request_id_idx" ON "restock_lines"("tenant_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "restock_lines_request_id_part_id_key" ON "restock_lines"("request_id", "part_id");

-- CreateIndex
CREATE INDEX "restock_history_tenant_id_request_id_idx" ON "restock_history"("tenant_id", "request_id");

-- CreateIndex
CREATE INDEX "inventory_operations_tenant_id_restock_id_idx" ON "inventory_operations"("tenant_id", "restock_id");

-- AddForeignKey
ALTER TABLE "inventory_operations" ADD CONSTRAINT "inventory_operations_tenant_id_restock_id_fkey" FOREIGN KEY ("tenant_id", "restock_id") REFERENCES "restock_requests"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "restock_requests" ADD CONSTRAINT "restock_requests_tenant_id_warehouse_id_fkey" FOREIGN KEY ("tenant_id", "warehouse_id") REFERENCES "warehouses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "restock_lines" ADD CONSTRAINT "restock_lines_tenant_id_request_id_fkey" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "restock_requests"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "restock_lines" ADD CONSTRAINT "restock_lines_tenant_id_part_id_fkey" FOREIGN KEY ("tenant_id", "part_id") REFERENCES "parts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "restock_history" ADD CONSTRAINT "restock_history_tenant_id_request_id_fkey" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "restock_requests"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;


ALTER TABLE restock_requests ADD CONSTRAINT restock_status CHECK (status IN ('DRAFT','SUBMITTED','RETURNED','WAITING','REJECTED','CANCELLED','COMPLETED'));
ALTER TABLE restock_lines ADD CONSTRAINT restock_amounts CHECK (requested > 0 AND approved BETWEEN 0 AND requested);
