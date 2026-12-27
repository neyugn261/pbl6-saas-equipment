BEGIN;
LOCK TABLE service_requests IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE retired_requests ON COMMIT DROP AS
SELECT tenant_id, id FROM service_requests WHERE type = 'MAINTENANCE';

-- Linked orders and stored objects need cleanup by their owners before deleting references.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM retired_requests r
    JOIN service_requests s USING (tenant_id, id)
    WHERE s.active_work_order_id IS NOT NULL OR s.resolved_work_order_no IS NOT NULL
       OR EXISTS (SELECT 1 FROM work_order_lifecycles l WHERE l.request_id = r.id)
       OR EXISTS (SELECT 1 FROM work_order_lifecycle_conflicts c WHERE c.request_id = r.id)
       OR EXISTS (SELECT 1 FROM request_attachments a WHERE a.request_id = r.id)
  ) THEN
    RAISE EXCEPTION 'Retired maintenance requests still have work orders or files. Reconcile these references before removal.';
  END IF;
END $$;

-- Keep the original customer report and photos, removing only the retired forwarding decision.
UPDATE customer_issue_reports i
SET status = 'PENDING', service_request_id = NULL, reviewed_by = NULL, reviewed_at = NULL,
    review_note = NULL, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
FROM retired_requests r WHERE i.tenant_id = r.tenant_id AND i.service_request_id = r.id;

DELETE FROM outbox_events e USING retired_requests r
WHERE e.tenant_id = r.tenant_id AND (e.aggregate_id = r.id OR e.payload #>> '{data,serviceRequestId}' = r.id::text
  OR e.aggregate_id IN (SELECT id FROM cost_estimates WHERE request_id = r.id));
DELETE FROM service_feedback f USING retired_requests r WHERE f.request_id = r.id;
DELETE FROM service_cost_revisions c USING retired_requests r WHERE c.request_id = r.id;
DELETE FROM warranty_assessment_history h USING retired_requests r WHERE h.request_id = r.id;
DELETE FROM cost_estimates e USING retired_requests r WHERE e.request_id = r.id;
DELETE FROM request_comments c USING retired_requests r WHERE c.request_id = r.id;
DELETE FROM request_status_history h USING retired_requests r WHERE h.request_id = r.id;
DELETE FROM service_requests s USING retired_requests r WHERE s.id = r.id;

ALTER TABLE service_requests DROP CONSTRAINT service_requests_type_check,
  ADD CONSTRAINT service_requests_type_check CHECK (type IN ('WARRANTY', 'REPAIR', 'INSPECTION'));
COMMIT;
