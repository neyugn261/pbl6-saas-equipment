INSERT INTO roles(code,name,user_type) VALUES ('CUSTOMER_SITE_MANAGER','Customer Site Manager','CUSTOMER');
INSERT INTO permissions(code,name) VALUES
('site_manager:manage','Manage site managers'),
('issue_report:review','Review customer issues'),
('issue_report:create','Report a site issue'),
('issue_report:read_self','View own site issues'),
('equipment:read_site','View assigned equipment'),
('customer_site:read_self','View assigned site');
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE (r.code='CUSTOMER_ADMIN' AND p.code IN ('site_manager:manage','issue_report:review'))
   OR (r.code='CUSTOMER_SITE_MANAGER' AND p.code IN ('issue_report:create','issue_report:read_self','equipment:read_site','customer_site:read_self','notification:read'));
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN temporary_password_expires_at TIMESTAMPTZ,
 ADD COLUMN provision_customer_id UUID, ADD COLUMN provision_site_id UUID, ADD COLUMN provision_key UUID UNIQUE;
ALTER TABLE user_customer_links ADD COLUMN customer_site_id UUID,
 ADD COLUMN membership_kind VARCHAR(20) NOT NULL DEFAULT 'MEMBER', ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE account_tokens DROP CONSTRAINT account_tokens_purpose_check;
ALTER TABLE account_tokens ADD CONSTRAINT account_tokens_purpose_check CHECK (purpose IN ('ACCOUNT_ACTIVATION','PASSWORD_RESET','EMAIL_VERIFICATION','ADMIN_PASSWORD_REISSUE','INITIAL_PASSWORD'));
