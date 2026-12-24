-- Equipment models belong to Asset. Old transfers have no model snapshot.
ALTER TABLE warehouse_transfers
  ADD COLUMN equipment_model_id UUID,
  ADD COLUMN equipment_model_code VARCHAR(100),
  ADD CONSTRAINT warehouse_transfer_model_pair CHECK (
    (equipment_model_id IS NULL) = (equipment_model_code IS NULL)
  );
