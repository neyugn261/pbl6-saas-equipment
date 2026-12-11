-- ADR 0027: immutable model package versions.
CREATE TABLE maintenance_packages (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
 model_id UUID NOT NULL, code VARCHAR(100) NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
 status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','RETIRED')),
 body JSONB NOT NULL, created_by UUID NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,model_id,code,revision)
);
CREATE UNIQUE INDEX maintenance_packages_active_code ON maintenance_packages(tenant_id,model_id,code) WHERE status='ACTIVE';
CREATE INDEX maintenance_packages_model_status ON maintenance_packages(tenant_id,model_id,status);
