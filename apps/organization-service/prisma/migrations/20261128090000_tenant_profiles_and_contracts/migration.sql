ALTER TABLE tenants
  ADD COLUMN legal_name varchar(200),
  ADD COLUMN tax_code varchar(30),
  ADD COLUMN address varchar(500),
  ADD COLUMN email varchar(255),
  ADD COLUMN phone varchar(30),
  ADD COLUMN contact_name varchar(150);

CREATE TABLE tenant_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  number varchar(100) NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  is_current boolean NOT NULL DEFAULT true,
  platform_representative varchar(150) NOT NULL,
  vendor_representative varchar(150) NOT NULL,
  signed_on date NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  plan varchar(50) NOT NULL,
  scope varchar(2000) NOT NULL,
  limits varchar(1000),
  support varchar(1000),
  reason varchar(1000),
  terminated boolean NOT NULL DEFAULT false,
  recorded_by uuid NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT uq_tenant_contract_revision UNIQUE (tenant_id, number, revision),
  CHECK (revision = 1 OR length(btrim(reason)) > 0 AND reason IS NOT NULL)
);

CREATE UNIQUE INDEX uq_tenant_contract_current
  ON tenant_contracts (tenant_id, number) WHERE is_current;
CREATE INDEX idx_tenant_contract_expiry ON tenant_contracts (is_current, ends_on);

CREATE TABLE tenant_contract_attachments (
  contract_id uuid PRIMARY KEY REFERENCES tenant_contracts(id) ON DELETE RESTRICT,
  name varchar(200) NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152)
);
