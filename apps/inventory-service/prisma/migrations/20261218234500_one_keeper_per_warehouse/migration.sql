-- Do not pick a keeper automatically when existing assignments conflict.
CREATE UNIQUE INDEX "warehouse_assignments_one_keeper"
ON "warehouse_assignments" ("tenant_id", "warehouse_id");
