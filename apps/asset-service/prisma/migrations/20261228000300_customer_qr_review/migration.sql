BEGIN;
ALTER TABLE public_qr_inquiries ADD COLUMN IF NOT EXISTS customer_id uuid, ADD COLUMN IF NOT EXISTS customer_site_id uuid,
 ADD COLUMN IF NOT EXISTS service_request_id uuid, ADD COLUMN IF NOT EXISTS forward_priority varchar(10);
UPDATE public_qr_inquiries i SET customer_id=COALESCE(i.customer_id,e.customer_id),customer_site_id=COALESCE(i.customer_site_id,e.customer_site_id)
 FROM equipments e WHERE i.tenant_id=e.tenant_id AND i.equipment_id=e.id;
ALTER TABLE public_qr_inquiries ALTER COLUMN customer_id SET NOT NULL, ALTER COLUMN customer_site_id SET NOT NULL,
 DROP CONSTRAINT public_qr_inquiries_status_check,
 ADD CONSTRAINT public_qr_inquiries_status_check CHECK(status IN ('NEW','ACKNOWLEDGED','REJECTED','CLOSED_INTERNAL','FORWARDING','FORWARDED'));
CREATE INDEX qr_customer_review ON public_qr_inquiries(tenant_id,customer_id,customer_site_id,status);
COMMIT;
