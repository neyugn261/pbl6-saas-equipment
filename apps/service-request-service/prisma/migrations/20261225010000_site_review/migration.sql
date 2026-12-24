ALTER TABLE customer_issue_reports
 ADD COLUMN site_review TEXT CHECK(site_review IN ('WAITING','ESCALATED','REJECTED','CLOSED')),
 ADD COLUMN site_reviewed_by UUID, ADD COLUMN site_note TEXT;
CREATE INDEX issue_rate ON customer_issue_reports(tenant_id,reported_by,created_at);
