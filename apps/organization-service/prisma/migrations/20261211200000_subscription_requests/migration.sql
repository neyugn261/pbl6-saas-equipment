CREATE TABLE subscription_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reference varchar(30) NOT NULL UNIQUE,
 idempotency_key uuid NOT NULL UNIQUE, fingerprint varchar(64) NOT NULL,
 legal_name varchar(200) NOT NULL, tax_code varchar(30) NOT NULL, admin_email varchar(254) NOT NULL,
 contact_name varchar(150) NOT NULL, contact_email varchar(254) NOT NULL, approval_fingerprint varchar(64),
 original jsonb NOT NULL, verified jsonb, interested_plan_id uuid, interested_plan_name varchar(150),
 consent_version varchar(30) NOT NULL, consent_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','APPROVED','REJECTED')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), notes varchar(2000), reason varchar(1000), reviewed_by uuid,
 tenant_id uuid UNIQUE, contract_id uuid UNIQUE, invitation_state varchar(30) NOT NULL DEFAULT 'NOT_REQUESTED',
 invitation_user_id uuid, invitation_lease timestamptz(3),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz(3) NOT NULL,
 CHECK(status <> 'APPROVED' OR (tenant_id IS NOT NULL AND contract_id IS NOT NULL AND reviewed_by IS NOT NULL)),
 CHECK(status <> 'REJECTED' OR length(btrim(reason))>0)
);
CREATE INDEX subscription_requests_status_created_at_id_idx ON subscription_requests(status,created_at,id);
CREATE INDEX subscription_requests_tax_code_status_idx ON subscription_requests(tax_code,status);
CREATE INDEX subscription_requests_admin_email_status_idx ON subscription_requests(admin_email,status);
