INSERT INTO role_permissions(role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE (r.code = 'CUSTOMER_SITE_MANAGER' AND p.code IN (
  'issue_report:review', 'equipment_handover:respond', 'service_request:create',
  'service_request:read', 'maintenance:read'
)) OR (r.code = 'CUSTOMER_ADMIN' AND p.code IN (
  'issue_report:triage', 'equipment:move_site', 'equipment:read_site'
))
ON CONFLICT DO NOTHING;
