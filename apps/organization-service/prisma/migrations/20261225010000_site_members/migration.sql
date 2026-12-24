CREATE TABLE customer_site_members (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 membership_id UUID NOT NULL REFERENCES customer_user_memberships(id) ON DELETE CASCADE ON UPDATE CASCADE,
 customer_id UUID NOT NULL, customer_site_id UUID NOT NULL, full_name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','REJECTED','REVOKED')),
 reviewed_by UUID, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,customer_site_id) REFERENCES customer_sites(customer_id,id) ON DELETE CASCADE,
 UNIQUE(membership_id,customer_site_id)
);
CREATE INDEX customer_site_members_customer_site_id_status_idx ON customer_site_members(customer_site_id,status);
