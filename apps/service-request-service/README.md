# Service Request Service

REPAIR and WARRANTY follow [ADR 0034](../../docs/decisions/0034-onsite-service.md). The manager dispatches from REVIEWING. Diagnosis, consent and parts demand belong to the work order.

Review 12/11: current follow-up queues are available through the existing list API
with `followUp=UNRESOLVED|PARTIALLY_RESOLVED`. They retain tenant/branch scope and
do not depend on Notification. Detail adds read-only `nextAction`, `followUp` and
closure-audit `confirmation`; this is not a report-version consent contract.
See [implementation and verification handoff](REVIEW-2026-11-12.md).

DB regression may use `SERVICE_REQUEST_REVIEW_TEST_DATABASE_URL` pointing exactly
to `service_request_review_test_db`, to isolate this baseline from another branch's
local test migrations. The shared exact-name guard remains mandatory. Normal CI
continues to use `SERVICE_REQUEST_TEST_DATABASE_URL` / `service_request_test_db`.

Seed hệ thống chuẩn: từ root chạy `pnpm demo:seed`; để xóa dữ liệu local và nạp lại chạy `pnpm demo:reset` khi backend đã dừng. [Catalog, 14 tài khoản và kịch bản hai chi nhánh](../../docs/user-guide/demo-data.md). Các seed riêng bên dưới phục vụ chuẩn bị danh mục của từng service.

Service requests, warranty review, comments, cost estimates (state machine: `docs/architecture/state-machines.md`). Publishes `ServiceRequestCreated`, `ServiceRequestStatusChanged`.

- Owner: Member C ([CONTRIBUTING.md](../../CONTRIBUTING.md))
- Port: `SERVICE_REQUEST_SERVICE_PORT` (default 3007)
- Database: `service_request_db` via `SERVICE_REQUEST_DATABASE_URL` — see [prisma/README.md](prisma/README.md)
- API contract (draft): [service-request.yaml](../../docs/api/service-request.yaml); conventions: [docs/api/conventions.md](../../docs/api/conventions.md)

## Status

M1 Service Request endpoints are implemented. Asset calls go through the
`AssetClient` interface; `HttpAssetClient` forwards the caller's token and
correlation id through `ServiceHttpClient`, while `FakeAssetClient` supports
isolated tests.

- `GET /health` — public, `200 {status:'ok', database:'up'}` or 503.
- Every other route requires an access token (global guards of `@pbl6/auth`);
  request data is scoped by tenant/customer claims in the verified token.
- Implemented: create/list/detail/update requests, status history, comments
  with CUSTOMER/INTERNAL visibility, warranty checks, and M1 review, accept,
  reject, cancel, confirm and reopen transitions.
- Request creation validates the equipment but does not snapshot its warranty;
  only CUSTOMER_ADMIN creates requests for its own company. CUSTOMER_USER submits an authenticated QR issue to the site manager. See [ADR 0035](../../docs/decisions/0035-site-members-and-customer-receipt.md).
  `POST /service-requests/{id}/review` starts review and records the initial
  warranty snapshot in the same transaction as the status history and event.
- `POST /service-requests/{id}/warranty-check` refreshes the warranty snapshot
  while the request is in `REVIEWING`.
- `GET /internal/service-requests/{id}` returns a scoped Service Request
  reference including its title and requires a tenant-staff access token and
  `service_request:read`.
- Public result attachments are composed by Service Request after it
  authorizes the request. `GET /service-requests/{id}/result/attachments`
  returns only the customer-safe metadata projection; the corresponding
  `.../{attachmentId}/download` route requests a fresh, short-lived URL.
  Both calls forward the original token and correlation id to Work Order.
  A missing related Work Order maps to an empty list; source/storage outages
  remain 503 and are never represented as an empty page. Download responses
  use `Cache-Control: no-store`.
- Request number allocation, status history and `ServiceRequestCreated` /
  `ServiceRequestStatusChanged` outbox writes share database transactions.
  `OutboxRelay` publishes them to RabbitMQ when `RABBITMQ_URL` is configured.
- The idempotent `service-request-service.work-orders` consumer handles
  WorkOrderCreated, WorkOrderCompleted v1/v2 and WorkOrderCancelled v1/v2.
  It ignores WorkOrderCreated for an already-cancelled request and writes
  customer-safe completion summary fields from v2 events. It stores the active
  Work Order logical ID so delayed completion/cancellation events from a
  replaced Work Order cannot overwrite the current result.
  A Created event for a different Work Order while one is active now fails
  delivery for retry/DLQ instead of being acknowledged and discarded.
  Terminal requests (CLOSED/REJECTED/CANCELLED) are recorded in the inbox
  without further transitions. Created for an already active Work Order is a
  no-op. Completion/cancellation before Created fail the inbox transaction and
  use the existing bounded retry/DLQ policy; durable reordering and lifecycle
  deduplication after the active ID is cleared are still review blockers.
  The lifecycle ledger proposal and decision gates are recorded in
  [the M2 lifecycle handoff](../../docs/testing/m2-work-order-lifecycle-decision.md).
- For eligible independent requests outside the onsite flow, Cost Estimate APIs support DRAFT revision create/list/update/delete, send,
  revise, customer approve/reject and lazy expiration. Totals use PostgreSQL
  decimal values and generated item amounts; the request row is locked while
  allocating revisions and applying estimate transitions. Expiration for
  approve/reject/revise is checked after acquiring those locks and commits
  EXPIRED and the eligible request's return to REVIEWING before returning 409. CUSTOMER accounts
  cannot list or see DRAFT estimates.
- A SENT estimate expires after its `validUntil` calendar date in
  `Asia/Ho_Chi_Minh`. The latest expired revision returns an eligible request
  from `AWAITING_CUSTOMER_APPROVAL` to `REVIEWING` atomically with system
  history/outbox, preserving warranty and incident assessment. Staff can create
  revision n+1 with the existing endpoint and send it for fresh customer approval.
  Scoped list/summary reconcile before filtering/counting; detail/estimate reads
  and draft creation recover legacy EXPIRED requests too. No scheduler or SQL
  backfill is required. A live replacement or recorded open WO prevents recovery;
  terminal or already-progressed requests are never reopened. See
  [ADR 0033](../../docs/decisions/0033-expired-estimate-recovery.md).
- Staff may cancel an `ACCEPTED` request. A `PROCESSING` request returns 409
  `WORK_ORDER_CANCELLATION_REQUIRED`; cancel its Work Order first. Out-of-
  warranty acceptance rules here apply only outside the onsite workflow.
- Errors follow `{code, message, details?}`; logs are JSON lines with the
  correlation id.

Set `ASSET_SERVICE_URL`, `WORKORDER_SERVICE_URL` and `INVENTORY_SERVICE_URL` to
the respective service base URLs. All are validated at startup and are already
listed in the root `.env.example`. Inventory prices estimate PART lines from the
catalogue standard price (ADR 0029).
For local runs without RabbitMQ, leave `RABBITMQ_URL` empty; events are retained
in the outbox until the relay is enabled, and Work Order events are not consumed.
Production requires the broker URL.

## Commands

```bash
# Run from the monorepo root
pnpm dev:service-request
pnpm --filter service-request-service test
pnpm --filter service-request-service test:e2e
pnpm --filter service-request-service test:e2e:db
pnpm --filter service-request-service lint
pnpm --filter service-request-service typecheck
pnpm --filter service-request-service build
pnpm --filter service-request-service db:migrate
pnpm --filter service-request-service db:check-drift
```

The migration `0004_active_work_order_tracking` adds the local Work Order
reference used by the consumer. Because this changes the ERD-level data model,
the migration requires the shared-schema/ADR reviewer to approve the matching
ERD update before merge or deployment.
The 2026-10-26 read-only audit found 0004 already applied in the configured
development database as well as the test database; its approval remains
unverified. No development migration or rollback was run during the audit.

Gateway paths start at /api/service-requests. Use /{id} for requests, /estimates/{id} for estimate actions and /issue-reports for internal customer reports.

`pnpm start:dev` is a service-local command, not a root workspace script. To
use it directly, first change directory to `apps/service-request-service`.
The database-backed E2E suite migrates and truncates `SERVICE_REQUEST_TEST_DATABASE_URL`;
it refuses to run unless the database name contains `test`.

# M2-H4 Work Order lifecycle (migration pending review)

Migration `0005_work_order_lifecycle` adds a private, SR-owned ledger keyed by
`(tenant_id, work_order_id)` and a conflict evidence table. The ledger retains
Created and terminal receipts separately from the phase applied to the Service
Request. A terminal receipt arriving first remains pending until Created is
received. A second Created received while another Work Order is active remains
pending and is reconciled in the same transaction that ends the active order.
Semantic duplicates do not repeat history or outbox writes. Contradictory
receipts are quarantined for Work Order owner review. No TTL or cleanup runs.

The consumer locks the Service Request row before reading its ledger, then
commits inbox, ledger, SR, history and outbox together. Existing
`PROCESSING` rows with `active_work_order_id=NULL` require owner-led legacy
reconciliation; this migration does not infer IDs or backfill them. Review the
migration and shared ERD amendment before applying it outside the test DB.
The customer API does not expose lifecycle or conflict records.

Test DB verification: confirm `SERVICE_REQUEST_TEST_DATABASE_URL` names a
database containing `test` before running `pnpm --filter service-request-service
test:e2e:db`; its setup applies migrations only to that URL. The separate P0
diagnostic uses `--testRegex=work-order-ordering.repro.ts`.

## Kiểm thử M3 Huy

Bằng chứng kiểm thử, các lỗi C4 đã sửa và giới hạn DB/integration của lượt
01/11/2026: [M3-HUY-TEST-EVIDENCE.md](M3-HUY-TEST-EVIDENCE.md).

Lượt tiếp tục: [M3-HUY-CONTINUATION.md](M3-HUY-CONTINUATION.md) — C4 DB E2E,
timeout HTTP thật, expiry validation và regression PostgreSQL/P0/drift.


## Model service policies (ADR 0018)

Additive implementation and legacy compatibility: [ADR 0018](../../docs/decisions/0018-model-service-policies.md).
Public/internal endpoints and schemas: [OpenAPI supplement](../../docs/api/model-service-policies.yaml).
[User guide](../../docs/user-guide/model-service-policies.md) ·
[rollout / rollback](../../docs/planning/model-service-policies-rollout.md).
Run the real multi-service suite from the root with `pnpm test:model-policies`,
using dedicated `*_TEST_DATABASE_URL` databases and RabbitMQ.

## Branch service management (ADR 0022)

See [design](../../docs/decisions/0022-branch-service-management.md) and [runbook](../../docs/user-guide/branch-service-management.md). SERVICE_MANAGER handles both reception and dispatch; existing Dispatcher accounts remain compatible. Apply additive migrations before starting this version. Organization supplies the active primary branch live; tenant-wide customer/equipment master data and maintenance plans remain shared.
