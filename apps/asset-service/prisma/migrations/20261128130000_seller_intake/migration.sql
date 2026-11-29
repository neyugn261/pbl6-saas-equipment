-- Opt-in seller intake. Existing registrations retain their original phase invariant.
ALTER TABLE equipment_registrations ADD COLUMN seller_workflow jsonb;
DO $$ DECLARE legacy text; BEGIN
 SELECT pg_get_expr(conbin, conrelid) INTO STRICT legacy FROM pg_constraint
 WHERE conrelid='equipment_registrations'::regclass AND conname='equipment_registrations_phase_check';
 ALTER TABLE equipment_registrations DROP CONSTRAINT equipment_registrations_phase_check;
 EXECUTE 'ALTER TABLE equipment_registrations ADD CONSTRAINT equipment_registrations_phase_check CHECK ((seller_workflow IS NULL AND (' || legacy || ')) OR
 (seller_workflow IS NOT NULL AND (seller_workflow->>''schema''=''seller-intake.v1'' AND policy_preview IS NULL AND
 CASE status
 WHEN ''DRAFT'' THEN submitted_by IS NULL AND submitted_at IS NULL AND completed_at IS NULL AND completed_by IS NULL AND warranty_id IS NULL
 WHEN ''PENDING_CUSTOMER_CONFIRMATION'' THEN delivery_method IN (''CUSTOMER_SITE'',''STORE'') AND handover_id IS NOT NULL AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND completed_at IS NULL AND completed_by IS NULL AND warranty_id IS NULL
 WHEN ''COMPLETED'' THEN handover_id IS NOT NULL AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND completed_at IS NOT NULL AND completed_by IS NOT NULL AND
 ((warranty_decision IN (''CREATE'',''KEEP'') AND warranty_id IS NOT NULL) OR (warranty_decision IN (''NONE'',''UNCONFIRMED'') AND warranty_id IS NULL))
 ELSE false END) IS TRUE))';
END $$;
CREATE INDEX equipment_registrations_seller_waiting ON equipment_registrations(tenant_id, status)
 WHERE seller_workflow IS NOT NULL;
