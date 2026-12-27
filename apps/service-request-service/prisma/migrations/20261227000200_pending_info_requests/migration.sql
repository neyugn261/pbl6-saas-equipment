-- Keep legacy chat history intact and make open requests actionable in the new panel.
UPDATE service_requests AS r
SET info_request = jsonb_build_object(
  'revision', gen_random_uuid(),
  'completedAt', NULL,
  'items', jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(),
    'prompt', COALESCE((
      SELECT NULLIF(trim(h.reason), '') FROM request_status_history h
      WHERE h.tenant_id = r.tenant_id AND h.request_id = r.id AND h.new_status = 'AWAITING_INFO'
      ORDER BY h.changed_at DESC, h.id DESC LIMIT 1
    ), 'Thông tin bổ sung đã trao đổi với nhà cung cấp'),
    'answer', NULL
  ))
)
WHERE r.status = 'AWAITING_INFO' AND r.info_request IS NULL;
