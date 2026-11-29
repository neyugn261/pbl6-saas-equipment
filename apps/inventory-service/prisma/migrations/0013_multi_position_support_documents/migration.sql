-- Additive migration. Preserve transfer IDs, stock totals, legacy coordinates
-- and unknown receipt dates. All references stay in inventory_db.
CREATE UNIQUE INDEX stocks_tenant_id_id_key ON stocks(tenant_id,id);
CREATE TABLE stock_positions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id UUID NOT NULL,
 stock_id UUID NOT NULL,
 shelf VARCHAR(50) NOT NULL DEFAULT '',
 level VARCHAR(50) NOT NULL DEFAULT '',
 bin VARCHAR(50) NOT NULL DEFAULT '',
 trace_code VARCHAR(100) NOT NULL DEFAULT '',
 quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
 quarantine NUMERIC(12,2) NOT NULL DEFAULT 0,
 updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 CONSTRAINT stock_positions_balances CHECK(quantity>=0 AND quarantine>=0),
 CONSTRAINT stock_positions_tenant_id_stock_id_fkey FOREIGN KEY(tenant_id,stock_id)
  REFERENCES stocks(tenant_id,id) ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX stock_positions_stock_id_shelf_level_bin_trace_code_key
 ON stock_positions(stock_id,shelf,level,bin,trace_code);
CREATE INDEX stock_positions_tenant_id_stock_id_idx ON stock_positions(tenant_id,stock_id);

INSERT INTO stock_positions(tenant_id,stock_id,shelf,level,bin,trace_code,quantity,quarantine)
 SELECT s.tenant_id,s.id,COALESCE(s.shelf,''),COALESCE(s.level,''),COALESCE(s.bin,''),
 b.trace_code,b.quantity,b.quarantine FROM stocks s JOIN stock_batches b
 ON b.tenant_id=s.tenant_id AND b.warehouse_id=s.warehouse_id AND b.part_id=s.part_id;
-- Untracked and historic stock without batch metadata stays explicitly untracked.
INSERT INTO stock_positions(tenant_id,stock_id,shelf,level,bin,quantity,quarantine)
 SELECT s.tenant_id,s.id,COALESCE(s.shelf,''),COALESCE(s.level,''),COALESCE(s.bin,''),
 s.quantity-COALESCE(b.q,0),s.quantity_quarantined-COALESCE(b.c,0)
 FROM stocks s LEFT JOIN (SELECT stock_id,sum(quantity) q,sum(quarantine) c
 FROM stock_positions GROUP BY stock_id) b ON b.stock_id=s.id
 WHERE s.quantity<>COALESCE(b.q,0) OR s.quantity_quarantined<>COALESCE(b.c,0);
ALTER TABLE stock_transactions ADD COLUMN position_changes JSONB;

CREATE TABLE warehouse_support_documents (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id UUID NOT NULL,
 document_no VARCHAR(40) NOT NULL,
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX warehouse_support_documents_tenant_id_id_key ON warehouse_support_documents(tenant_id,id);
CREATE UNIQUE INDEX warehouse_support_documents_tenant_id_document_no_key ON warehouse_support_documents(tenant_id,document_no);
ALTER TABLE warehouse_transfers ADD COLUMN document_id UUID;
INSERT INTO warehouse_support_documents(id,tenant_id,document_no,created_at)
 SELECT id,tenant_id,transfer_no,created_at FROM warehouse_transfers;
UPDATE warehouse_transfers SET document_id=id;
ALTER TABLE warehouse_transfers ADD CONSTRAINT warehouse_transfers_tenant_id_document_id_fkey
 FOREIGN KEY(tenant_id,document_id) REFERENCES warehouse_support_documents(tenant_id,id)
 ON DELETE NO ACTION ON UPDATE NO ACTION;
CREATE INDEX warehouse_transfers_tenant_id_document_id_idx ON warehouse_transfers(tenant_id,document_id);
