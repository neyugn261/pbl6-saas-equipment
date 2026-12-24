ALTER TABLE recipient_snapshots ADD COLUMN customer_site_id UUID;
ALTER TABLE notifications ADD COLUMN customer_site_id UUID;
