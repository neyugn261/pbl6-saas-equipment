-- Match the composite tenant-scoped one-to-one relation used by Prisma.
ALTER TABLE service_feedback
  ADD CONSTRAINT service_feedback_tenant_request_key UNIQUE (tenant_id, request_id);
