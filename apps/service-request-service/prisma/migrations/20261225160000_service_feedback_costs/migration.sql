CREATE TABLE service_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  request_id uuid NOT NULL UNIQUE,
  customer_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment varchar(2000) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,request_id) REFERENCES service_requests(tenant_id,id)
);
CREATE INDEX service_feedback_scope ON service_feedback(tenant_id,created_at DESC);
CREATE TABLE service_cost_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  request_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0),
  actor_id uuid NOT NULL,
  reason varchar(1000) NOT NULL,
  items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
  total_amount numeric(18,0) NOT NULL CHECK(total_amount>=0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id,version),
  FOREIGN KEY(tenant_id,request_id) REFERENCES service_requests(tenant_id,id)
);
CREATE INDEX service_cost_revisions_scope ON service_cost_revisions(tenant_id,request_id,version DESC);
