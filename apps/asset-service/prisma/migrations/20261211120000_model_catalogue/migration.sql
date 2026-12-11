ALTER TABLE catalogue_warranties ADD COLUMN is_current boolean NOT NULL DEFAULT false;
WITH ranked AS (
 SELECT id, row_number() OVER (PARTITION BY tenant_id, model_id ORDER BY created_at DESC, id DESC) AS rn
 FROM catalogue_warranties
)
UPDATE catalogue_warranties SET is_current = true FROM ranked WHERE catalogue_warranties.id = ranked.id AND ranked.rn = 1;
CREATE UNIQUE INDEX catalogue_warranties_current_model ON catalogue_warranties(tenant_id, model_id) WHERE is_current;
