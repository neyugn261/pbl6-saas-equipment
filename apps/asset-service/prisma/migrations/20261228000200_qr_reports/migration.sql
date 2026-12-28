ALTER TABLE public_qr_inquiries ADD COLUMN issue_type varchar(80), ADD COLUMN browser_hash char(64);
CREATE TABLE public_qr_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 inquiry_id uuid NOT NULL REFERENCES public_qr_inquiries(id) ON DELETE CASCADE,
 token_hash char(64) UNIQUE NOT NULL, request_hash char(64) NOT NULL,
 browser_hash char(64), description varchar(4000) NOT NULL,
 contact_name varchar(100), contact_phone varchar(30),
 created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX qr_report_history ON public_qr_reports(inquiry_id,created_at);
CREATE INDEX qr_browser_time ON public_qr_reports(browser_hash,created_at);
CREATE INDEX qr_equipment_issue ON public_qr_inquiries(tenant_id,equipment_id,issue_type,status);
