BEGIN;

LOCK TABLE users IN SHARE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users GROUP BY lower(email) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Resolve duplicate account emails before enabling global email uniqueness';
  END IF;
END $$;

CREATE UNIQUE INDEX uq_users_email ON users (lower(email));
DROP INDEX uq_users_tenant_email;
DROP INDEX uq_users_platform_email;

COMMIT;
