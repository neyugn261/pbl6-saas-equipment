BEGIN;
-- Reopen unassigned cases awaiting a decision in the retired workflow.
-- Keep historical quotes for audit, but never treat portal approval as a signature.
UPDATE cost_estimates e SET status = 'SUPERSEDED', updated_at = now()
FROM service_requests r
WHERE r.tenant_id = e.tenant_id AND r.id = e.request_id
  AND NOT r.onsite AND r.type IN ('REPAIR','WARRANTY')
  AND r.status NOT IN ('RESOLVED','CLOSED','CANCELLED','REJECTED')
  AND e.status IN ('DRAFT','SENT');

INSERT INTO request_status_history (tenant_id, request_id, old_status, new_status, reason)
SELECT tenant_id, id, status, 'REVIEWING', 'Chuyển sang phân công và báo giá tại hiện trường'
FROM service_requests
WHERE NOT onsite AND type IN ('REPAIR','WARRANTY')
  AND status IN ('ACCEPTED','COST_REJECTED','AWAITING_CUSTOMER_APPROVAL')
  AND active_work_order_id IS NULL;

UPDATE service_requests SET onsite = true, updated_at = now(),
  status = CASE WHEN status IN ('ACCEPTED','COST_REJECTED','AWAITING_CUSTOMER_APPROVAL')
                AND active_work_order_id IS NULL THEN 'REVIEWING' ELSE status END
WHERE NOT onsite AND type IN ('REPAIR','WARRANTY')
  AND status NOT IN ('RESOLVED','CLOSED','CANCELLED','REJECTED');
COMMIT;
