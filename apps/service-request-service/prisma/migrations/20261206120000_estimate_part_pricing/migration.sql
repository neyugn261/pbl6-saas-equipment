-- Cost estimate PART lines priced from the Inventory catalogue (ADR 0029).
-- part_id is a logical reference to inventory_db.parts.id (no cross-database FK).
-- SKU, unit and pricing version are snapshots taken when the line was priced,
-- so a sent or approved estimate never changes when the catalogue changes.
ALTER TABLE cost_estimate_items
    ADD COLUMN part_id UUID,
    ADD COLUMN part_sku VARCHAR(100),
    ADD COLUMN part_unit VARCHAR(30),
    ADD COLUMN catalog_pricing_version INTEGER,
    ADD CONSTRAINT cost_estimate_items_part_link_check CHECK (
        (part_id IS NULL AND part_sku IS NULL AND part_unit IS NULL
            AND catalog_pricing_version IS NULL)
        OR (item_type = 'PART' AND part_id IS NOT NULL AND part_sku IS NOT NULL
            AND part_unit IS NOT NULL AND catalog_pricing_version >= 1)
    );

-- Per-request source version of CostEstimatePartsSnapshot.v1 and the estimate
-- whose approved parts were last published (NULL when nothing is active).
ALTER TABLE service_requests
    ADD COLUMN estimate_parts_version INTEGER NOT NULL DEFAULT 0
        CONSTRAINT service_requests_estimate_parts_version_check
        CHECK (estimate_parts_version >= 0),
    ADD COLUMN estimate_parts_estimate_id UUID;
