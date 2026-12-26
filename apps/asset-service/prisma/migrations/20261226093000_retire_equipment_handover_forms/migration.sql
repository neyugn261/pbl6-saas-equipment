-- Keep delivery evidence, commitments, warranty, service history and Excel replay keys.
BEGIN;
LOCK TABLE equipments, equipment_registrations, equipment_handovers, equipment_handover_audit IN ACCESS EXCLUSIVE MODE;
DROP TRIGGER equipment_handover_gate ON equipments;
DROP FUNCTION enforce_equipment_handover();
ALTER TABLE equipment_registrations
  DROP CONSTRAINT equipment_registrations_phase_check,
  DROP CONSTRAINT equipment_registrations_status_check;

-- An unanswered form is not evidence of delivery. Only eligible workbook drafts
-- with no delivery date can subsequently be received by a customer.
UPDATE equipment_registrations
SET status = 'DRAFT', submitted_by = NULL, submitted_at = NULL,
    maintenance_input_hash = NULL, seller_workflow = NULL,
    version = version + 1, updated_at = now()
WHERE status = 'PENDING_CUSTOMER_CONFIRMATION'
   OR (status = 'DRAFT' AND seller_workflow IS NOT NULL);

ALTER TABLE equipment_registrations DROP COLUMN handover_id;
ALTER TABLE equipments DROP COLUMN current_handover_id, DROP COLUMN handover_required;
DROP TABLE equipment_handover_audit;
DROP TABLE equipment_handovers;

ALTER TABLE equipment_registrations
  ADD CONSTRAINT equipment_registrations_status_check
    CHECK (status IN ('DRAFT','PENDING_MAINTENANCE','COMPLETED')),
  ADD CONSTRAINT equipment_registrations_phase_check CHECK (
    (seller_workflow IS NULL AND (
(delivery_method IS DISTINCT FROM 'CUSTOMER_SITE' AND (
 (policy_preview IS NULL AND ((CASE status
   WHEN 'DRAFT' THEN submitted_by IS NULL AND submitted_at IS NULL AND completed_by IS NULL AND completed_at IS NULL AND warranty_id IS NULL AND maintenance_plan_id IS NULL AND maintenance_input_hash IS NULL
   WHEN 'PENDING_MAINTENANCE' THEN submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND completed_by IS NULL AND completed_at IS NULL AND maintenance_plan_id IS NULL AND maintenance_decision IN ('CREATE','KEEP') AND maintenance_input_hash IS NOT NULL AND maintenance_input_hash ~ '^[0-9a-f]{64}$' AND ((warranty_decision IN ('CREATE','KEEP') AND warranty_id IS NOT NULL) OR (warranty_decision = 'NONE' AND warranty_id IS NULL))
   WHEN 'COMPLETED' THEN submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND completed_by IS NOT NULL AND completed_at IS NOT NULL AND ((warranty_decision IN ('CREATE','KEEP') AND warranty_id IS NOT NULL) OR (warranty_decision = 'NONE' AND warranty_id IS NULL)) AND ((maintenance_decision IN ('CREATE','KEEP') AND maintenance_plan_id IS NOT NULL AND maintenance_input_hash IS NOT NULL AND maintenance_input_hash ~ '^[0-9a-f]{64}$') OR (maintenance_decision = 'NONE' AND maintenance_plan_id IS NULL AND maintenance_input_hash IS NULL))
   ELSE false END) IS TRUE)) OR (policy_preview IS NOT NULL AND (jsonb_typeof(policy_preview)='object' AND policy_preview->>'schema'='model-setup.v1' AND (CASE status
 WHEN 'DRAFT' THEN submitted_by IS NULL AND submitted_at IS NULL AND completed_by IS NULL AND completed_at IS NULL AND warranty_id IS NULL AND maintenance_plan_id IS NULL AND maintenance_input_hash IS NULL AND cardinality(maintenance_plan_ids)=0
 WHEN 'PENDING_MAINTENANCE' THEN submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND maintenance_input_hash ~ '^[0-9a-f]{64}$' AND ((policy_preview #>> '{warranty,body,mode}' = 'APPLY' AND warranty_id IS NOT NULL) OR (policy_preview #>> '{warranty,body,mode}' = 'NONE' AND warranty_id IS NULL)) AND completed_by IS NULL AND completed_at IS NULL AND maintenance_plan_id IS NULL AND cardinality(maintenance_plan_ids)=0 AND policy_preview #>> '{maintenance,body,mode}'='APPLY'
 WHEN 'COMPLETED' THEN submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND maintenance_input_hash ~ '^[0-9a-f]{64}$' AND ((policy_preview #>> '{warranty,body,mode}' = 'APPLY' AND warranty_id IS NOT NULL) OR (policy_preview #>> '{warranty,body,mode}' = 'NONE' AND warranty_id IS NULL)) AND completed_by IS NOT NULL AND completed_at IS NOT NULL AND
 ((policy_preview #>> '{maintenance,body,mode}'='NONE' AND maintenance_plan_id IS NULL AND cardinality(maintenance_plan_ids)=0)
 OR (policy_preview #>> '{maintenance,body,mode}'='APPLY' AND cardinality(maintenance_plan_ids)>0 AND cardinality(maintenance_plan_ids)=jsonb_array_length(policy_preview #> '{maintenance,body,rules}') AND
 ((cardinality(maintenance_plan_ids)=1 AND maintenance_plan_id=maintenance_plan_ids[1]) OR (cardinality(maintenance_plan_ids)>1 AND maintenance_plan_id IS NULL))))
 ELSE false END) IS TRUE))
)) OR
 (delivery_method='CUSTOMER_SITE' AND (CASE status
 WHEN 'DRAFT' THEN submitted_by IS NULL AND submitted_at IS NULL AND completed_by IS NULL AND completed_at IS NULL AND warranty_id IS NULL AND maintenance_plan_id IS NULL AND maintenance_input_hash IS NULL AND cardinality(maintenance_plan_ids)=0 AND maintenance_provisioning IS NULL
 WHEN 'COMPLETED' THEN policy_preview->>'schema'='model-setup.v1' AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL AND completed_by IS NOT NULL AND completed_at IS NOT NULL AND maintenance_input_hash=policy_preview->>'hash' AND
 ((policy_preview #>> '{warranty,body,mode}'='APPLY' AND warranty_id IS NOT NULL) OR (policy_preview #>> '{warranty,body,mode}'='NONE' AND warranty_id IS NULL)) AND
 ((policy_preview #>> '{maintenance,body,mode}'='NONE' AND maintenance_provisioning IS NULL AND maintenance_plan_id IS NULL AND cardinality(maintenance_plan_ids)=0) OR
 (policy_preview #>> '{maintenance,body,mode}'='APPLY' AND
 ((maintenance_provisioning='PENDING' AND maintenance_plan_id IS NULL AND cardinality(maintenance_plan_ids)=0) OR
 (maintenance_provisioning='READY' AND cardinality(maintenance_plan_ids)=jsonb_array_length(policy_preview #> '{maintenance,body,rules}') AND cardinality(maintenance_plan_ids)>0 AND
 ((cardinality(maintenance_plan_ids)=1 AND maintenance_plan_id=maintenance_plan_ids[1]) OR (cardinality(maintenance_plan_ids)>1 AND maintenance_plan_id IS NULL))))))
 ELSE false END) IS TRUE)
 
    ))
    OR (status = 'COMPLETED' AND delivery_method IN ('STORE','CUSTOMER_SITE')
      AND submitted_by IS NOT NULL AND submitted_at IS NOT NULL
      AND completed_by IS NOT NULL AND completed_at IS NOT NULL AND policy_preview IS NULL
      AND ((warranty_decision IN ('CREATE','KEEP') AND warranty_id IS NOT NULL)
        OR (warranty_decision IN ('NONE','UNCONFIRMED') AND warranty_id IS NULL))
      AND (
        (seller_workflow->>'schema' = 'seller-intake.v1') IS TRUE
        OR (seller_workflow IS NULL AND imported_commitment->>'source' = 'SELLER_WORKBOOK'
          AND imported_commitment->>'sellerHandoverStatus' = 'DELIVERED'
          AND maintenance_decision IN ('NONE','UNCONFIRMED')
          AND maintenance_plan_id IS NULL AND cardinality(maintenance_plan_ids) = 0
          AND maintenance_input_hash IS NULL AND maintenance_provisioning IS NULL) IS TRUE
      )) IS TRUE
  );

CREATE FUNCTION enforce_registration_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('ACTIVE','IN_SERVICE') AND EXISTS (
    SELECT 1 FROM equipment_registrations r
    WHERE r.tenant_id = NEW.tenant_id AND r.equipment_id = NEW.id
      AND r.delivery_method IS NOT NULL AND r.status <> 'COMPLETED'
  ) THEN
    RAISE EXCEPTION 'Complete the equipment registration before activation' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER equipment_registration_receipt BEFORE UPDATE OF status ON equipments
FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status)
EXECUTE FUNCTION enforce_registration_receipt();
COMMIT;
