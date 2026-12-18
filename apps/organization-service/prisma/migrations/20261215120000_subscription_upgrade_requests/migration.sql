
CREATE TABLE subscription_upgrade_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 source_period_id uuid NOT NULL REFERENCES subscription_periods(id),
 target_plan_id uuid NOT NULL REFERENCES subscription_plans(id),
 requested_by uuid NOT NULL,
 idempotency_key uuid NOT NULL UNIQUE,
 reason varchar(1000) NOT NULL,
 contact_name varchar(150) NOT NULL,
 contact_email varchar(254) NOT NULL,
 snapshot jsonb NOT NULL,
 status varchar(20) NOT NULL DEFAULT 'PENDING',
 version integer NOT NULL DEFAULT 1,
 response varchar(1000), reviewed_by uuid, completed_period_id uuid REFERENCES subscription_periods(id),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at timestamptz(3) NOT NULL,
 CHECK(status IN ('PENDING','PROCESSING','COMPLETED','REJECTED','CANCELLED')),
 CHECK(version > 0),
 CHECK(status <> 'COMPLETED' OR completed_period_id IS NOT NULL)
);
CREATE UNIQUE INDEX subscription_upgrade_requests_one_open ON subscription_upgrade_requests(tenant_id)
 WHERE status IN ('PENDING','PROCESSING');
CREATE INDEX subscription_upgrade_requests_status_created_at_id_idx ON subscription_upgrade_requests(status,created_at,id);
CREATE INDEX subscription_upgrade_requests_tenant_id_created_at_id_idx ON subscription_upgrade_requests(tenant_id,created_at,id);
