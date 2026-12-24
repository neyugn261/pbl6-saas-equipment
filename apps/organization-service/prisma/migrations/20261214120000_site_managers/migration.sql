ALTER TABLE customer_user_memberships ADD COLUMN membership_kind VARCHAR(20) NOT NULL DEFAULT 'MEMBER',
 ADD COLUMN revision INTEGER NOT NULL DEFAULT 1,
 ADD CONSTRAINT membership_kind_check CHECK (membership_kind='MEMBER' OR (membership_kind='SITE_MANAGER' AND customer_site_id IS NOT NULL));
CREATE UNIQUE INDEX uq_active_site_manager ON customer_user_memberships(tenant_id,customer_id,customer_site_id)
 WHERE membership_kind='SITE_MANAGER' AND status='ACTIVE';
