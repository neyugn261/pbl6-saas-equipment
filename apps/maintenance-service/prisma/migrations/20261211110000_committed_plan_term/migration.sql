-- Package/batch bounds are independent of a warranty or an integer number of years.
ALTER TABLE maintenance_plans DROP CONSTRAINT maintenance_plan_term_check;
ALTER TABLE maintenance_plans ADD CONSTRAINT maintenance_plan_term_check CHECK (
  (term_mode = 'UNLIMITED' AND term_years IS NULL AND end_date IS NULL)
  OR (term_mode = 'YEARS' AND term_years BETWEEN 1 AND 100 AND term_years IS NOT NULL AND end_date IS NOT NULL)
  OR (term_mode = 'WARRANTY_END' AND term_years IS NULL AND end_date IS NOT NULL)
  OR (term_mode = 'COMMITMENT' AND term_years IS NULL AND end_date IS NOT NULL AND commitment_id IS NOT NULL)
);
