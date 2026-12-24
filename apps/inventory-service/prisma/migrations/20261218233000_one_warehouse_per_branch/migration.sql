-- Preserve all existing warehouses. Resolve any duplicates before applying this migration.
CREATE UNIQUE INDEX "warehouses_tenant_branch_key" ON "warehouses" ("tenant_id", "branch_id");
