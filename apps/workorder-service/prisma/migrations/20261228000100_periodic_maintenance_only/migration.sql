ALTER TABLE work_orders ADD CONSTRAINT work_orders_maintenance_requires_task
  CHECK (type <> 'MAINTENANCE' OR maintenance_task_id IS NOT NULL);
