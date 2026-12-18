ALTER TABLE subscription_upgrade_requests
  ADD COLUMN addendum_number varchar(100),
  ADD COLUMN addendum_signed_on date,
  ADD COLUMN applied_at timestamptz(3),
  ADD COLUMN scheduled_period_id uuid REFERENCES subscription_periods(id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE subscription_upgrade_requests
  ADD CONSTRAINT subscription_upgrade_addendum_fields_check
  CHECK ((addendum_number IS NULL AND addendum_signed_on IS NULL AND applied_at IS NULL AND scheduled_period_id IS NULL)
      OR (addendum_number IS NOT NULL AND addendum_signed_on IS NOT NULL AND applied_at IS NOT NULL)),
  ADD CONSTRAINT subscription_upgrade_scheduled_period_check
  CHECK (applied_at IS NULL OR effective_mode IS DISTINCT FROM 'NEXT_TERM' OR scheduled_period_id IS NOT NULL);
