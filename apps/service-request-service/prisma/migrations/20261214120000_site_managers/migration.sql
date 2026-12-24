CREATE TABLE customer_issue_reports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL, customer_id UUID NOT NULL,
 customer_site_id UUID NOT NULL, equipment_id UUID NOT NULL, reported_by UUID NOT NULL,
 report_code TEXT NOT NULL, equipment_name TEXT NOT NULL, site_name TEXT NOT NULL, reporter_name TEXT NOT NULL,
 title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING', revision INTEGER NOT NULL DEFAULT 1,
 reviewed_by UUID, reviewed_at TIMESTAMPTZ, review_note TEXT, service_request_id UUID,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,report_code), UNIQUE(tenant_id,service_request_id),
 FOREIGN KEY(tenant_id,service_request_id) REFERENCES service_requests(tenant_id,id) ON DELETE RESTRICT,
 CHECK ((status='PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL AND service_request_id IS NULL) OR
 (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND ((status='CLOSED_INTERNAL' AND length(trim(coalesce(review_note,'')))>0 AND service_request_id IS NULL) OR
 (status='FORWARDED' AND service_request_id IS NOT NULL)))));
CREATE INDEX issue_inbox ON customer_issue_reports(tenant_id,customer_id,status,created_at,id);
CREATE INDEX issue_mine ON customer_issue_reports(tenant_id,customer_id,customer_site_id,reported_by,created_at,id);
CREATE TABLE issue_photos(id UUID PRIMARY KEY, tenant_id UUID NOT NULL,customer_id UUID NOT NULL, customer_site_id UUID NOT NULL,reported_by UUID NOT NULL,
 report_id UUID REFERENCES customer_issue_reports(id) ON DELETE RESTRICT,mime TEXT NOT NULL,size INTEGER NOT NULL,expires_at TIMESTAMPTZ NOT NULL);
