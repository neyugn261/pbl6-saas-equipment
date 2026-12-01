ALTER TABLE customer_user_memberships
    ADD COLUMN customer_site_id UUID,
    ADD CONSTRAINT customer_user_memberships_customer_id_customer_site_id_fkey
        FOREIGN KEY (customer_id, customer_site_id)
        REFERENCES customer_sites (customer_id, id) ON DELETE RESTRICT ON UPDATE NO ACTION;

CREATE INDEX idx_customer_user_memberships_site
    ON customer_user_memberships (tenant_id, customer_site_id, status);
