CREATE TABLE platform_audits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL, tenant_id uuid,
 action varchar(80) NOT NULL, target_id uuid NOT NULL, target_type varchar(50) NOT NULL,
 before jsonb, after jsonb, reason varchar(1000), occurred_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX platform_audits_tenant_id_occurred_at_id_idx ON platform_audits(tenant_id,occurred_at,id);
CREATE INDEX platform_audits_occurred_at_id_idx ON platform_audits(occurred_at,id);
