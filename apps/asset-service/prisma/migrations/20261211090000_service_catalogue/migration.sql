-- ADR 0027: model warranty catalogue and eligible serial registry.
CREATE TABLE catalogue_warranties (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
 model_id UUID NOT NULL, code VARCHAR(100) NOT NULL, revision VARCHAR(50) NOT NULL,
 body JSONB NOT NULL, created_by UUID NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,model_id,code,revision),
 FOREIGN KEY(tenant_id,model_id) REFERENCES equipment_models(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE catalogue_devices (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
 model_id UUID NOT NULL, serial_number VARCHAR(150) NOT NULL,
 warranty_id UUID NOT NULL, equipment_id UUID,
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,model_id,serial_number), UNIQUE(tenant_id,equipment_id),
 FOREIGN KEY(tenant_id,model_id) REFERENCES equipment_models(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,warranty_id) REFERENCES catalogue_warranties(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,equipment_id) REFERENCES equipments(tenant_id,id) ON DELETE RESTRICT,
 CHECK(length(trim(serial_number)) > 0)
);
CREATE UNIQUE INDEX catalogue_devices_identity ON catalogue_devices(tenant_id,model_id,lower(trim(serial_number)));
CREATE INDEX catalogue_devices_model_created ON catalogue_devices(tenant_id,model_id,created_at);
