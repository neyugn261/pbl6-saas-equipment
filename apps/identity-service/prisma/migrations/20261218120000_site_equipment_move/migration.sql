INSERT INTO permissions(code,name) VALUES ('equipment:move_site','Change installation room within assigned site');
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='CUSTOMER_SITE_MANAGER' AND p.code='equipment:move_site';
