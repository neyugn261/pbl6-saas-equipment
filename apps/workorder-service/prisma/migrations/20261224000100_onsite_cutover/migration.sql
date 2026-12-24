-- Hydrate the frozen warranty from Service Request via its scoped API.
UPDATE work_orders
SET onsite = '{"step":"DIAGNOSIS","version":0,"history":[],"warranty":"PENDING","policy":null}'::jsonb,
    updated_at = now()
WHERE onsite IS NULL AND type IN ('REPAIR','WARRANTY')
  AND service_request_id IS NOT NULL AND status NOT IN ('COMPLETED','CANCELLED');
