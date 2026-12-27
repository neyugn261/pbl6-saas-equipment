# Versioned event catalog

## Customer issue reports

Service Request publishes CustomerIssueReported.v1 for SITE_PENDING or PENDING, including escalation. Other display changes use CustomerIssueUpdated.v1. Payload fields are reportId, reportCode, customerId, customerSiteId, reportedBy, revision, displayStatus and changedAt. See the [event catalog](../../packages/event-contracts/src/catalog.ts), [state mapping](state-machines.md) and [recipient matrix](../api/notification-recipient-matrix.md). Only forwarding creates a linked ServiceRequestCreated.v1.

## 19/11 UX proposal — approved-parts snapshot

`CostEstimatePartsSnapshot.v1` (producer Service Request, aggregate ServiceRequest).
Inventory's consumer and inbox are implemented. Service Request produces it since
[ADR 0029](../decisions/0029-estimate-part-catalogue-pricing.md): APPROVED on customer
approval (linked catalogue PART lines, standard prices), WITHDRAWN when the request is
cancelled, rejected or reopened for a new estimate. Payload: serviceRequestId, estimateId, estimateRevision,
per-Request sourceVersion, APPROVED/WITHDRAWN, VND and linked part lines containing
lineId/partId/description/decimal quantity/unitPrice. Withdrawal is an empty full
snapshot. It creates no inventory reservation or automatic demand. See
[ADR 0024](../decisions/0024-minh-ux-bulk-pricing-public-qr.md).

Asset also subscribes to existing `TenantStatusChanged.v1` on
`asset-service.public-qr-tenant`. Suspension and disabling close public QR links
and exclude them from the default rollout. A later activation keeps those links
closed until staff re-enable them. Delivery uses the existing inbox and transport guarantees.

Transport, envelope and guarantees: [ADR 0005](../decisions/0005-event-transport.md).
The executable contract is `Events` in
[`packages/event-contracts/src/catalog.ts`](../../packages/event-contracts/src/catalog.ts);
this page and that file must change in the same PR.

## Events

### ModelCatalogueImported.v1

Producer: Asset. Aggregate: `ModelCatalogueImport`. Payload: `{batchId: UUID, modelCount: integer 1..2000}`.
Asset enqueues one event in the same transaction as a catalogue import, only when it created new models. Warranty-only updates and unchanged reimports do not emit another reminder. No customer equipment is created by this import.

Notification consumes through its existing durable inbox/reconciliation and recipient projection. It delivers “Đã thêm lô model mới” to active SERVICE_MANAGER accounts of that tenant, once per event/recipient. Resource `MODEL_CATALOGUE` uses the batch UUID and links to `/dashboard?tab=model-setup`. The reminder is tenant-wide (catalogue configuration is not branch-specific), still constrained to the authenticated recipient. The destination reads the current missing-package queue; it does not claim an already-configured model remains pending.

Build `@pbl6/event-contracts` and restart Asset/Notification after updating the shared executable catalogue. The package-coverage API also requires the updated Maintenance service. No database migration is introduced by this event or the new resource type.

| Event (routing key) | Producer | Aggregate | Payload | Consumers |
|---|---|---|---|---|
| `TenantCreated.v1` | organization-service | Tenant | `tenantId, code, name, status` | identity-service.directory → `tenant_directory` |
| `TenantStatusChanged.v1` | organization-service | Tenant | `tenantId, code, status, previousStatus, changedAt` | identity-service.directory → `tenant_directory` |
| `CustomerMembershipChanged.v1` | organization-service | CustomerUserMembership | `membershipId, userId, customerId, status (ACTIVE\|INACTIVE), changedAt` | identity-service.directory → `user_customer_links` (ADR 0003) |
| `NotificationRecipientSnapshot.v1` | identity-service | User | `userId, userType, accountStatus, roles, customerMembership\|null, revision` (decimal string), `bootstrapRunId\|null`; tenantId in envelope | notification-service.recipient-directory (M3; producer/consumer implementation pending) |
| `NotificationRecipientBootstrapCompleted.v1` | identity-service | RecipientBootstrap | `bootstrapRunId, expectedUsers, startedAt, completedAt`; tenantId in envelope | notification-service.recipient-directory (M3; counts distinct snapshots for run before complete) |
| `ServiceRequestCreated.v1` | service-request-service | ServiceRequest | `serviceRequestId, requestNo, customerId, equipmentId, requesterId, type, priority` | notification (M3) |
| `ServiceRequestCommentAdded.v1` | service-request-service | `serviceRequestId, requestNo, commentId, customerId, customerSiteId, branchId, authorUserId, authorType`. Chỉ phát cho trao đổi hiển thị với khách hàng, không chứa nội dung. | notification |
| `ServiceRequestInfoUpdated.v1` | service-request-service | `serviceRequestId, requestNo, customerId, customerSiteId, branchId, authorUserId, authorType`. Phát khi quản lý hỏi thêm trong lúc chờ hoặc khách gửi phản hồi. Không chứa câu hỏi và câu trả lời. | notification |
| `ServiceRequestStatusChanged.v1` | service-request-service | ServiceRequest | `serviceRequestId, requestNo, customerId, equipmentId, fromStatus, toStatus, changedBy, reason` | notification (M3), asset history (M2), workorder (toStatus CANCELLED → cancels the live Work Order, ADR 0008 D4) |
| `EquipmentMoved.v1` | asset-service | Equipment | `equipmentId, customerId, customerSiteId\|null, locationId\|null, snapshotVersion, changedAt` | maintenance-service.equipment; complete snapshots ordered by version (ADR 0009 proposal) |

`tenantId` is in the envelope, not repeated in payloads (except tenant events,
where it is the aggregate).

Defined ahead of their milestone (so producers and consumers can be built in
parallel; the producer may still refine them through a PR before first use).
`WorkOrderCompleted` and `WorkOrderCancelled` start at v2 (ADR 0008 D4a, D6a):
their v1 was never published. Consumers retain v1 validation for compatibility
with pre-release or already queued messages; producers publish v2:

| Event (routing key) | Producer | Milestone | Payload | Consumers |
|---|---|---|---|---|
| `WorkOrderCreated.v1` | workorder-service | M2 | `workOrderId, workOrderNo, serviceRequestId\|null, maintenanceTaskId\|null, equipmentId, customerId, type, priority` | service-request (→ PROCESSING), maintenance (task ↔ WO) |
| `WorkOrderAssigned.v1` | workorder-service | M2 | `workOrderId, workOrderNo, technicianId, technicianUserId, assignedBy, scheduledStart\|null` | notification (M3) |
| `WorkOrderCompleted.v1` | — (compatibility only) | legacy compatibility | `workOrderId, workOrderNo, serviceRequestId\|null, maintenanceTaskId\|null, equipmentId, customerId, serviceReportId, result, completedAt` | service-request (→ RESOLVED / ACCEPTED), asset (`equipment_history`), maintenance |
| `WorkOrderCompleted.v2` | workorder-service | M2 | `WorkOrderCompleted.v1` fields + `customerSummary` | service-request (→ RESOLVED / ACCEPTED, stores the customer summary, ADR 0008 D6a), asset (`equipment_history`), maintenance |
| `WorkOrderCancelled.v1` | — (compatibility only) | legacy compatibility | `workOrderId, workOrderNo, serviceRequestId\|null, maintenanceTaskId\|null, equipmentId, reason\|null, cancelledAt` | service-request (→ ACCEPTED), maintenance (release task, ADR 0002) |
| `WorkOrderCancelled.v2` | workorder-service | M2 | `WorkOrderCancelled.v1` fields + `cancelServiceRequest` | service-request (→ CANCELLED when `cancelServiceRequest`, else → ACCEPTED; ADR 0008 D4a), maintenance |
| `MaintenanceTaskDue.v1` | maintenance-service | M2 | `maintenanceTaskId, maintenancePlanId, equipmentId, customerId, customerSiteId\|null, scheduledDate (YYYY-MM-DD), title` | workorder (create WO) |
| `MaintenanceWorkOrderReplacementRequested.v1` | maintenance-service | M2 | Due snapshot fields + `requestId, previousWorkOrderId, replacementWorkOrderId, requestedBy` | workorder (explicit manager request, fixed allocated replacement WO ID; ADR 0011) |
| `LowStockDetected.v1` | inventory-service | M3 producer implemented; Notification integration pending | `stockId, partId, partSku, warehouseId, quantity, minQuantity` (decimal strings) | notification (M3) |

`MaintenanceTaskDue` carries a customer snapshot because event consumers do
not call other services synchronously (ADR 0004); Maintenance keeps that
snapshot on the plan. Its payload has no `createdBy`: the scheduler creates
the task, and Work Order records `created_by = NULL` for the resulting
system-created order (ADR 0007 D12e and ADR 0008 D5).

## Adding or changing an event

1. Add the definition to `catalog.ts` (type, version, aggregate, producer,
   field checks) and a row above; add a test for a valid and an invalid payload.
2. Incompatible change (field removed, renamed, meaning changed) = new version
   (`v2`) next to `v1`. The producer publishes both until every consumer
   moved, then `v1` is removed in a later PR.
3. The PR needs a review from the producer's owner and from every consumer's
   owner.

## Consumers

| Queue | Service | Handles |
|---|---|---|
| `identity-service.directory` | identity-service | TenantCreated v1, TenantStatusChanged v1, CustomerMembershipChanged v1 |
| `service-request-service.work-orders` | service-request-service | WorkOrderCreated v1, WorkOrderCompleted v1/v2, WorkOrderCancelled v1/v2 |
| `workorder-service.service-requests` | workorder-service | ServiceRequestStatusChanged v1; chỉ xử lý toStatus CANCELLED, inbox handler `workorder-service.service-request-cancellations` |
| `workorder-service.maintenance-tasks` | workorder-service | MaintenanceTaskDue v1 + MaintenanceWorkOrderReplacementRequested v1; inbox handlers `workorder-service.maintenance-task-due` and `workorder-service.maintenance-work-order-replacement` (issue #31, ADR 0011) |
| `maintenance-service.equipment` | maintenance-service | EquipmentMoved v1; inbox handler `maintenance-service.equipment-snapshots` |
| `maintenance-service.workorder` | maintenance-service | WorkOrderCreated v1, WorkOrderCompleted v2, WorkOrderCancelled v2; inbox handler `maintenance-service.workorder` |
| `asset-service.history` | asset-service | ServiceRequestStatusChanged v1, WorkOrderCompleted v2; safe allowlisted history fields |

Each queue has `<queue>.retry` and `<queue>.dlq`.

## Operations

- **Outbox row `FAILED`** (`SELECT * FROM outbox_events WHERE status='FAILED'`):
  fix the cause, then `UPDATE outbox_events SET status='PENDING',
  attempt_count=0, available_at=now() WHERE id=...`.
- **Message in `<queue>.dlq`**: inspect it in the RabbitMQ console
  (http://localhost:15672, Queues → `<queue>.dlq` → Get messages). After the
  fix, move it back with the console's *Move messages* (shovel plugin) or
  republish it to `pbl6.events` with its routing key. Handlers are idempotent,
  so a replay is safe.

### Maintenance Task delivery

Work Order's first-order consumer is tracked in [PR #26](https://github.com/neyugn261/pbl6-saas-equipment/pull/26).
It consumes the existing v1 snapshot contract, writes inbox/WO/history/Created v1
outbox atomically and retains the input correlation ID. `createdBy` and history
actor are null; it makes no synchronous upstream call and invents no user.
A normalized task UUID lock serializes distinct event IDs for the same task.

A replay of MaintenanceTaskDue does not request a replacement: once any WO
exists for that task, including CANCELLED or COMPLETED, this consumer creates
no further WO. Khương confirmed manager-initiated replacements; the operation
uses the separate catalog contract with request identity and lifecycle ordering.
Do not infer replacement intent from a new due-event ID or edit Due v1 to
introduce it. ADR 0009 contains the separate replacement proposal and the
Maintenance-side implementation. Work Order consumes the separate replacement
event using the supplied WO ID; durable request/predecessor references and
deployment ordering are recorded in [ADR 0011](../decisions/0011-workorder-maintenance-replacement.md).
No replacement is implied by a Due replay. Deploy the replacement binding before
enabling UI requests; replay previously unbound outbox deliveries with original IDs.


## ADR 0018 — Policy checklist events

`MaintenanceTaskDue` v2 and `MaintenanceWorkOrderReplacementRequested` v2
have the original references plus `policyVersionId` and validated `checklist`.
See `Events.MaintenanceTaskDueV2` / `MaintenanceWorkOrderReplacementRequestedV2`
in the executable catalog. Producers publish one version per source: policy Plans
use v2; legacy Plans use v1. Work Order subscribes to both versions before rollout.
Task content, including replacement title, is frozen; replacement starts empty results.
Duplicate delivery retains one WO; conflicting source instructions are rejected.

`WorkOrderCompleted` v2 accepts optional `customerChecklist` containing only
itemId, title and result status. Existing v2 payloads remain valid. Item notes and
N/A reasons are excluded. Maintenance stores the approved completion projection;
Service Request can expose it in its public resolution. No event implies an
Inventory ISSUE. Existing inventory-hold/report/outbox transaction remains in force.

## Equipment handover addition — proposed for owner/consumer review

`EquipmentHandoverChanged.v1`, producer `asset-service`, aggregate
`EquipmentHandover`: handoverId, equipmentId, customerId, createdBy (UUIDs),
handoverNo (<=50), assetCode (<=100), version (positive integer), status
PENDING_CUSTOMER_CONFIRMATION/ACTIVATED/REJECTED/CANCELLED/EXPIRED.
No internal notes, rejection text, JWT or signed file URL is transmitted.
Submit/decision/expiry append to the Asset outbox in the owning transaction.
Notification uses its existing durable pending/inbox and unique fan-out keys;
active CUSTOMER_ADMIN members receive submission/activation, active managers
and tenant admins receive results. Missing eligible customer projection remains
pending for reconciliation. A known newer occurrence-version suppresses a late
older notification. These events cannot mutate Asset state.
See [ADR 0019](../decisions/0019-customer-equipment-handover.md).


## ADR 0021 — Registration confirmation and maintenance receipt

- `EquipmentRegistrationConfirmed.v1`: producer Asset, aggregate EquipmentRegistration,
  registrationId, equipmentId, customerId, customerSiteId, snapshotVersion, submittedBy,
  confirmedBy, confirmedAt and the immutable `model-setup.v1` snapshot (schema, hash,
  selected warranty/maintenance revisions and applied dates). Emitted only after customer
  acceptance and only for APPLY maintenance. No JWT. Maintenance consumes into its inbox,
  validates tenant/source/hash and atomically creates one group receipt and Plans.
- `RegistrationMaintenanceReady.v1`: producer Maintenance, same aggregate, registrationId,
  equipmentId, inputHash and itemId/planId mappings. Asset validates the exact approved
  snapshot and records Plan IDs without changing customer completion timestamps.

Both use transactional outbox/inbox and current retry/DLQ. Bind both consumers before
rolling out the new wizard; replay unbound events from the outbox with original IDs.
STORE and legacy registrations retain synchronous setup. See [ADR 0021](../decisions/0021-registration-delivery-methods.md).

## ADR 0022 — Branch routing additions

- `CustomerSiteRoutingChanged.v1`: Organization/CustomerSite -> `workorder-service.site-routing`. Payload `siteId, branchId: UUID|null, revision: integer >=0`. Source/tenant/aggregate validated, transactional outbox/inbox, monotonic per-site revision; a conflicting same revision is rejected. Branch inactivity/site deletion/customer deletion emits an unavailable route. Initial seed also publishes routing. This affects new maintenance WO; only a previously unallocated CREATED maintenance WO with no assignment may acquire its initial route.
- `ServiceRequestBranchAssigned.v1`: SR/ServiceRequest -> Notification. Same identity fields as Created with a required branchId. Admin allocation is recorded atomically with audit/outbox; notification does not fabricate a new Request.
- Optional `branchId: UUID|null` is added compatibly to ServiceRequestCreated/StatusChanged, WorkOrderCreated/Assigned/Completed/Cancelled and LowStockDetected, including existing v2 variants. Notification preserves it in durable pending payloads and rows, then applies live staff branch scope to inbox/count/read. Legacy missing routing is visible to Tenant Admin, never treated as an unrestricted staff case. Customer recipient scope stays unchanged.
- Staff membership is read synchronously from Organization with the caller token; no branch JWT claim or background token impersonation is introduced.

## ADR 0025 — Seller workbook serial entitlements

| Event (routing key) | Producer | Aggregate | Payload | Consumers |
|---|---|---|---|---|
| `SellerEquipmentHandoverCompleted.v1` | asset-service | EquipmentRegistration | `registrationId, equipmentId, assetCode, customerId, customerSiteId, effectiveDate, commitmentVersion, handoverStatus=COMPLETED, snapshot` (`seller-intake.v1`) | Maintenance owner integration pending; no production consumer is claimed |
| `CustomerRepresentativeRequested.v1` | asset-service | Customer | `customerId, assetCode` from an accepted workbook row | notification-service.business-events |

Asset enqueues this additive event in the same transaction as seller receipt
completion and Warranty activation. The immutable snapshot contains original serial,
parties/site, evidence, effective dates and finite maintenance count/fixed dates.
Tenant ID stays in the envelope. It does not reuse the Model-policy event or imply
that a Maintenance Plan exists. Consumer owner must validate source/tenant/aggregate
and use the transactional inbox plus registration/version identity before creating
bounded Plans/Tasks. Private seller evidence must stay on the authorized broker and
must not be exposed as a public event payload.

See [ownership and handoff](seller-workbook-handoff.md) for the producer evidence,
scoped entitlement REST projection, consumer/ack dependencies and owner reviews.
The real RabbitMQ acceptance subscriber is a test fixture, not a durable Maintenance
consumer. Nguyên reviews the shared catalog; Khương owns the planner/ack integration.

## RestockChanged.v1

Inventory Service ghi outbox cùng giao dịch chuyển trạng thái RestockRequest. Aggregate ID là ID phiếu. Payload gồm warehouseId, code, action và recipientId. SUBMITTED và DISCREPANCY gửi đến Tenant Admin của doanh nghiệp. WAITING, RETURNED và REJECTED gửi tới nhân viên kho tạo phiếu. Notification Service kiểm tra người nhận và xử lý lặp theo event ID. Liên kết RESTOCK mở danh sách đề xuất trong kho, quyền đọc vẫn kiểm tra tại Inventory Service. Xem [hướng dẫn đề xuất bổ sung](../user-guide/restock.md).

## ADR 0034 — điều phối tại hiện trường

WorkOrderCreated.v1 bổ sung trường tùy chọn `onsite: true`. Cập nhật các consumer dùng bộ kiểm tra payload chặt trước khi bật producer. SR chỉ áp dụng từ REVIEWING khi cả yêu cầu và sự kiện cùng đánh dấu onsite. Dùng lại WorkOrderAssigned.v1 để thông báo phân công, WorkOrderCompleted.v2 và WorkOrderCancelled cho kết quả. Yêu cầu sửa chữa và bảo hành dùng báo giá trên WO. Phiếu tại hiện trường được tạo bằng REST với khóa UUID ổn định và xác thực phân công, không có consumer thứ hai cùng tạo phiếu.

## EquipmentReceiptConfirmed.v1

Asset Service ghi sự kiện khi Site Manager nhận máy Excel PENDING thành công. Aggregate là Equipment. Payload gồm equipmentId, customerId, customerSiteId, assetCode và confirmedBy. Notification Service dùng eventId để chống lặp, chỉ gửi thông báo trong ứng dụng tới Customer Admin ACTIVE có liên kết ACTIVE đúng tenant và doanh nghiệp. Khi chưa có dữ liệu người nhận, consumer thử lại.
