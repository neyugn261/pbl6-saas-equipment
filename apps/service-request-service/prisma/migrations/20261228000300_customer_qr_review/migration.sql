BEGIN;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS qr_inquiry_id uuid;
DO $$
BEGIN
 IF to_regclass('service_requests_qr_source') IS NOT NULL THEN
   ALTER INDEX service_requests_qr_source RENAME TO service_requests_qr_inquiry_id_key;
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS service_requests_qr_inquiry_id_key ON service_requests(qr_inquiry_id);
COMMIT;
