-- Additive: legacy contracts/PDFs remain unchanged; no inferred commercial terms.
CREATE TABLE subscription_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(50) NOT NULL UNIQUE,
 name varchar(150) NOT NULL, description varchar(2000), monthly_price integer NOT NULL,
 equipment_limit integer NOT NULL, user_limit integer NOT NULL, branch_limit integer NOT NULL,
 active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz(3) NOT NULL,
 CHECK(monthly_price BETWEEN 0 AND 1000000000), CHECK(equipment_limit > 0 AND user_limit > 0 AND branch_limit > 0)
);
CREATE TABLE subscription_periods (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 contract_number varchar(100) NOT NULL, source_revision_id uuid NOT NULL UNIQUE REFERENCES tenant_contracts(id),
 plan_id uuid NOT NULL REFERENCES subscription_plans(id), plan_code varchar(50) NOT NULL, plan_name varchar(150) NOT NULL,
 list_price integer NOT NULL, monthly_price integer NOT NULL, months integer NOT NULL, discount_bps integer NOT NULL,
 total bigint NOT NULL, mrr bigint NOT NULL, equipment_limit integer NOT NULL, user_limit integer NOT NULL,
 branch_limit integer NOT NULL, starts_on date NOT NULL, ends_exclusive date NOT NULL,
 is_primary boolean NOT NULL DEFAULT true, terminated_at timestamptz(3), cancelled boolean NOT NULL DEFAULT false,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(monthly_price BETWEEN 0 AND 1000000000 AND list_price BETWEEN 0 AND 1000000000),
 CHECK(months BETWEEN 1 AND 120 AND discount_bps BETWEEN 0 AND 10000),
 CHECK(total >= 0 AND mrr >= 0 AND equipment_limit > 0 AND user_limit > 0 AND branch_limit > 0), CHECK(starts_on < ends_exclusive)
);
CREATE INDEX subscription_periods_tenant_id_is_primary_starts_on_ends_excl_idx ON subscription_periods(tenant_id,is_primary,starts_on,ends_exclusive);
CREATE INDEX subscription_periods_tenant_id_contract_number_idx ON subscription_periods(tenant_id,contract_number);
CREATE TABLE platform_audits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL, tenant_id uuid,
 action varchar(80) NOT NULL, target_id uuid NOT NULL, target_type varchar(50) NOT NULL,
 before jsonb, after jsonb, reason varchar(1000), occurred_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX platform_audits_tenant_id_occurred_at_id_idx ON platform_audits(tenant_id,occurred_at,id);
CREATE INDEX platform_audits_occurred_at_id_idx ON platform_audits(occurred_at,id);
