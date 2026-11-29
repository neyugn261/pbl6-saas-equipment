-- Preserve seller-provided, per-serial service terms independently from
-- the currently published model defaults and applied Warranty/Plan records.
ALTER TABLE equipment_registrations
    ADD COLUMN imported_commitment JSONB;
