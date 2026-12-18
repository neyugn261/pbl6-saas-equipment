ALTER TABLE subscription_upgrade_requests
 ADD COLUMN effective_mode varchar(20),
 ADD COLUMN effective_on date,
 ADD COLUMN agreed_monthly_price integer,
 ADD COLUMN agreed_discount_bps integer,
 ADD COLUMN prorated_adjustment bigint,
 ADD COLUMN approved_at timestamptz(3),
 ADD CONSTRAINT subscription_upgrade_effective_mode_check CHECK(effective_mode IS NULL OR effective_mode IN ('IMMEDIATE','NEXT_TERM')),
 ADD CONSTRAINT subscription_upgrade_price_check CHECK(agreed_monthly_price IS NULL OR agreed_monthly_price BETWEEN 0 AND 1000000000),
 ADD CONSTRAINT subscription_upgrade_discount_check CHECK(agreed_discount_bps IS NULL OR agreed_discount_bps BETWEEN 0 AND 10000),
 ADD CONSTRAINT subscription_upgrade_approved_terms_check CHECK(status <> 'APPROVED' OR (effective_mode IS NOT NULL AND effective_on IS NOT NULL AND agreed_monthly_price IS NOT NULL AND agreed_discount_bps IS NOT NULL AND approved_at IS NOT NULL));
ALTER TABLE subscription_upgrade_requests DROP CONSTRAINT subscription_upgrade_requests_status_check;
ALTER TABLE subscription_upgrade_requests ADD CONSTRAINT subscription_upgrade_requests_status_check CHECK(status IN ('PENDING','PROCESSING','APPROVED','COMPLETED','REJECTED','CANCELLED'));
DROP INDEX subscription_upgrade_requests_one_open;
CREATE UNIQUE INDEX subscription_upgrade_requests_one_open ON subscription_upgrade_requests(tenant_id) WHERE status IN ('PENDING','PROCESSING','APPROVED');
