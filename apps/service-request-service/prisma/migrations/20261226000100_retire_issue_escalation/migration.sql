BEGIN;
LOCK TABLE customer_issue_reports IN ACCESS EXCLUSIVE MODE;

-- Keep the final decision and reviewer. Escalation notes are obsolete.
UPDATE customer_issue_reports
SET review_note = site_note
WHERE site_review IN ('REJECTED', 'CLOSED')
  AND review_note IS NULL AND site_note IS NOT NULL;

-- Do not discard an unexpected non-escalation note.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM customer_issue_reports
    WHERE site_review IS DISTINCT FROM 'ESCALATED' AND site_note IS NOT NULL
      AND site_note IS DISTINCT FROM review_note
  ) THEN
    RAISE EXCEPTION 'Unexpected distinct site note on a non-escalated issue';
  END IF;
END $$;

UPDATE customer_issue_reports
SET site_review = NULL, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
WHERE site_review = 'ESCALATED';

ALTER TABLE customer_issue_reports
  DROP CONSTRAINT customer_issue_reports_site_review_check,
  DROP COLUMN site_note,
  ADD CONSTRAINT customer_issue_reports_site_review_check
    CHECK (site_review IN ('WAITING', 'REJECTED', 'CLOSED'));
COMMIT;
