-- A completed import records the seller's declaration without a portal handover.
DO $$ DECLARE previous_phase text; BEGIN
 SELECT pg_get_expr(conbin, conrelid) INTO STRICT previous_phase
 FROM pg_constraint
 WHERE conrelid = 'equipment_registrations'::regclass
   AND conname = 'equipment_registrations_phase_check';

 ALTER TABLE equipment_registrations DROP CONSTRAINT equipment_registrations_phase_check;
 EXECUTE 'ALTER TABLE equipment_registrations ADD CONSTRAINT equipment_registrations_phase_check CHECK ((' || previous_phase || ') OR (
   status = ''COMPLETED'' AND delivery_method IN (''STORE'', ''CUSTOMER_SITE'')
   AND imported_commitment->>''source'' = ''SELLER_WORKBOOK''
   AND imported_commitment->>''sellerHandoverStatus'' = ''DELIVERED''
   AND seller_workflow IS NULL AND handover_id IS NULL AND policy_preview IS NULL
   AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL
   AND completed_by IS NOT NULL AND completed_at IS NOT NULL
   AND ((warranty_decision = ''CREATE'' AND warranty_id IS NOT NULL)
     OR (warranty_decision IN (''NONE'', ''UNCONFIRMED'') AND warranty_id IS NULL))
   AND maintenance_decision IN (''NONE'', ''UNCONFIRMED'')
   AND maintenance_plan_id IS NULL AND cardinality(maintenance_plan_ids) = 0
   AND maintenance_input_hash IS NULL AND maintenance_provisioning IS NULL
 ) IS TRUE)';
END $$;

CREATE OR REPLACE FUNCTION enforce_equipment_handover() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.handover_required AND NOT NEW.handover_required AND NOT (
    OLD.current_handover_id IS NULL AND NEW.current_handover_id IS NULL
    AND OLD.status = 'OUT_OF_SERVICE'
    AND (
      (NEW.status = 'OUT_OF_SERVICE' AND EXISTS (
        SELECT 1 FROM equipment_registrations r
        WHERE r.tenant_id = NEW.tenant_id AND r.equipment_id = NEW.id
          AND r.status = 'DRAFT' AND r.handover_id IS NULL
          AND r.delivery_method = 'STORE' AND r.created_with_equipment
      ))
      OR (NEW.status = 'ACTIVE' AND NEW.handover_date IS NOT NULL
        AND NEW.handover_date = OLD.handover_date
        AND NEW.customer_id = OLD.customer_id AND NEW.customer_site_id = OLD.customer_site_id
        AND EXISTS (
          SELECT 1 FROM equipment_registrations r
          WHERE r.tenant_id = NEW.tenant_id AND r.equipment_id = NEW.id
            AND r.status = 'COMPLETED' AND r.delivery_method = 'CUSTOMER_SITE'
            AND r.handover_id IS NULL AND r.seller_workflow IS NULL AND r.policy_preview IS NULL
            AND r.imported_commitment->>'source' = 'SELLER_WORKBOOK'
            AND r.imported_commitment->>'sellerHandoverStatus' = 'DELIVERED'
        )
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM equipment_handovers h
      WHERE h.tenant_id = NEW.tenant_id AND h.equipment_id = NEW.id
    )
  ) IS TRUE THEN
    RAISE EXCEPTION 'handover gate cannot be removed' USING ERRCODE='23514';
  END IF;
  IF NEW.handover_required AND (
    (TG_OP = 'INSERT' AND NEW.status = 'ACTIVE') OR
    (TG_OP = 'UPDATE' AND NEW.status = 'ACTIVE' AND
      (OLD.status <> 'ACTIVE' OR NEW.customer_id <> OLD.customer_id))
  ) AND NOT EXISTS (
    SELECT 1 FROM equipment_handovers h WHERE h.id = NEW.current_handover_id
    AND h.tenant_id = NEW.tenant_id AND h.equipment_id = NEW.id
    AND h.customer_id = NEW.customer_id AND h.accepted_at IS NOT NULL
    AND h.status IN ('ACCEPTED','ACTIVATED') AND h.superseded_by_id IS NULL
  ) THEN
    RAISE EXCEPTION 'current customer acceptance required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
