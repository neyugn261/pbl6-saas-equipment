INSERT INTO permissions(code,name) VALUES
('site_member:manage','Review site memberships'),
('site_member:self','Request site access and read assigned equipment'),
('issue_report:triage','Triage member reports')
ON CONFLICT (code) DO NOTHING;
DELETE FROM role_permissions rp USING roles r, permissions p
WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='CUSTOMER_USER'
 AND p.code IN ('customer:read','equipment:read','service_request:create','service_request:read');
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE (r.code='CUSTOMER_USER' AND p.code IN ('site_member:self','issue_report:create','issue_report:read_self'))
 OR (r.code='CUSTOMER_ADMIN' AND p.code IN ('site_member:manage','issue_report:create','issue_report:read_self'))
 OR (r.code='CUSTOMER_SITE_MANAGER' AND p.code IN ('site_member:manage','issue_report:triage'))
ON CONFLICT DO NOTHING;
