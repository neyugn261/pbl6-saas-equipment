ALTER TABLE equipments ADD COLUMN sold_branch_id uuid, ADD COLUMN service_branch_id uuid;
CREATE INDEX equipments_sold_branch ON equipments(tenant_id,sold_branch_id);
CREATE INDEX equipments_service_branch ON equipments(tenant_id,service_branch_id);
