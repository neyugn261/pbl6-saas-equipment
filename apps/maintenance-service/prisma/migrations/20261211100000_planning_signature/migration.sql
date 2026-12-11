-- Planning signatures are independent of legacy registration setup receipts.
ALTER TABLE maintenance_plans ADD COLUMN planning_input_hash CHAR(64);
ALTER TABLE maintenance_plans ADD CONSTRAINT maintenance_plans_planning_hash_check
  CHECK (planning_input_hash IS NULL OR planning_input_hash ~ '^[0-9a-f]{64}$');
