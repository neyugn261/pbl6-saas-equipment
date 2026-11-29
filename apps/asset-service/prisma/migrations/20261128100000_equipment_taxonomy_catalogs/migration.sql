-- Tenant-scoped canonical catalogs. Preserve the existing manufacturer and
-- category labels on equipment_models as a compatibility snapshot while
-- backfilling exact legacy values to stable codes. Similar but non-identical
-- names are never merged automatically; they are marked for review.
CREATE TABLE equipment_manufacturers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    review_required BOOLEAN NOT NULL DEFAULT false,
    legacy_name VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, code)
);
CREATE INDEX equipment_manufacturers_tenant_name ON equipment_manufacturers(tenant_id, name);

CREATE TABLE equipment_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    review_required BOOLEAN NOT NULL DEFAULT false,
    legacy_name VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, code)
);
CREATE INDEX equipment_categories_tenant_name ON equipment_categories(tenant_id, name);

ALTER TABLE equipment_models
    ADD COLUMN manufacturer_id UUID,
    ADD COLUMN category_id UUID;

INSERT INTO equipment_manufacturers
    (tenant_id, code, name, legacy_name, review_required)
SELECT tenant_id,
       CASE WHEN legacy_name IS NULL THEN 'LEGACY-UNKNOWN'
            ELSE 'LEGACY-' || upper(substr(md5(tenant_id::text || ':' || legacy_name), 1, 16)) END,
       CASE WHEN legacy_name IS NULL THEN 'Chưa xác định hãng' ELSE legacy_name END,
       legacy_name,
       legacy_name IS NULL
FROM (
    SELECT DISTINCT tenant_id, NULLIF(btrim(manufacturer), '') AS legacy_name
    FROM equipment_models
) old_manufacturers;

INSERT INTO equipment_categories
    (tenant_id, code, name, legacy_name, review_required)
SELECT tenant_id,
       CASE WHEN legacy_name IS NULL THEN 'LEGACY-UNCLASSIFIED'
            ELSE 'LEGACY-' || upper(substr(md5(tenant_id::text || ':' || legacy_name), 1, 16)) END,
       CASE WHEN legacy_name IS NULL THEN 'Chưa phân loại' ELSE legacy_name END,
       legacy_name,
       legacy_name IS NULL
FROM (
    SELECT DISTINCT tenant_id, NULLIF(btrim(category), '') AS legacy_name
    FROM equipment_models
) old_categories;

-- If legacy labels differ only by case or surrounding whitespace, retain
-- separate records and explicitly require a human to decide whether to merge.
UPDATE equipment_manufacturers target
SET review_required = true
WHERE target.legacy_name IS NOT NULL AND EXISTS (
    SELECT 1 FROM equipment_manufacturers candidate
    WHERE candidate.tenant_id = target.tenant_id
      AND candidate.legacy_name IS NOT NULL
      AND candidate.id <> target.id
      AND lower(btrim(candidate.legacy_name)) = lower(btrim(target.legacy_name))
);
UPDATE equipment_categories target
SET review_required = true
WHERE target.legacy_name IS NOT NULL AND EXISTS (
    SELECT 1 FROM equipment_categories candidate
    WHERE candidate.tenant_id = target.tenant_id
      AND candidate.legacy_name IS NOT NULL
      AND candidate.id <> target.id
      AND lower(btrim(candidate.legacy_name)) = lower(btrim(target.legacy_name))
);

UPDATE equipment_models model
SET manufacturer_id = manufacturer.id
FROM equipment_manufacturers manufacturer
WHERE manufacturer.tenant_id = model.tenant_id
  AND manufacturer.legacy_name IS NOT DISTINCT FROM NULLIF(btrim(model.manufacturer), '');

UPDATE equipment_models model
SET category_id = category.id
FROM equipment_categories category
WHERE category.tenant_id = model.tenant_id
  AND category.legacy_name IS NOT DISTINCT FROM NULLIF(btrim(model.category), '');

ALTER TABLE equipment_models
    ADD CONSTRAINT equipment_models_manufacturer_tenant_fk
        FOREIGN KEY (tenant_id, manufacturer_id)
        REFERENCES equipment_manufacturers(tenant_id, id)
        ON DELETE RESTRICT ON UPDATE NO ACTION,
    ADD CONSTRAINT equipment_models_category_tenant_fk
        FOREIGN KEY (tenant_id, category_id)
        REFERENCES equipment_categories(tenant_id, id)
        ON DELETE RESTRICT ON UPDATE NO ACTION;

CREATE INDEX equipment_models_tenant_manufacturer ON equipment_models(tenant_id, manufacturer_id);
CREATE INDEX equipment_models_tenant_category ON equipment_models(tenant_id, category_id);
