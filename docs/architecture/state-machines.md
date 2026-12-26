# State machines — Service Request, Cost Estimate, Work Order

- Status: **Accepted** (team review 2026-10-20, [ADR 0006](../decisions/0006-m0-review-decisions.md)).
  Changes go through a PR to this file.
- Closes ADR 0001 open point #4; decisions DEC-05 / DEC-06. Review workflow,
  cancellation and technician status amended by
  [ADR 0008](../decisions/0008-m1-review-decisions.md) (D3, D4, D11).
- Expired estimate recovery amended by
  [ADR 0033](../decisions/0033-expired-estimate-recovery.md) (2026-12-13).
- Statuses are the CHECK values of `service_request_db` / `workorder_db`
  (ERD v3.1). No status is added or removed here.
- "Permission" = code of the shared catalog (`packages/auth/src/catalog.ts`).
  "Own customer" = the row's `customer_id` equals the caller's `customer_id`
  claim (ADR 0003).
- Every transition writes one `*_status_history` row and, where listed, one
  outbox event, in the same transaction.

## Customer issue reports

[ADR 0035](../decisions/0035-site-members-and-customer-receipt.md) distinguishes persisted status from displayStatus.

| Action | status | siteReview | displayStatus |
|---|---|---|---|
| Member submits via QR | PENDING | WAITING | SITE_PENDING |
| Site Manager declines | CLOSED_INTERNAL | REJECTED | SITE_REJECTED |
| Site Manager closes locally | CLOSED_INTERNAL | CLOSED | CLOSED_INTERNAL |
| Manager or Admin submits directly | PENDING | null | PENDING |
| Manager or Admin closes a pending direct report | CLOSED_INTERNAL | unchanged | CLOSED_INTERNAL |
| Manager or Admin forwards an eligible report | FORWARDED | null | FORWARDED while SR is NEW |

After forwarding, RESOLVED and CLOSED display COMPLETED. REJECTED and CANCELLED display REJECTED. All other SR states after NEW display PROCESSING.

## Service Request

For REPAIR and WARRANTY, [ADR 0034](../decisions/0034-onsite-service.md) takes precedence. WorkOrderCreated with onsite=true moves REVIEWING to PROCESSING. Charging decisions follow diagnosis on site. The ACCEPTED and pre-dispatch estimate path below covers the separate legacy process.

```mermaid
stateDiagram-v2
  [*] --> NEW: create
  NEW --> REVIEWING: review + initial warranty check
  REVIEWING --> AWAITING_INFO: request info
  AWAITING_INFO --> REVIEWING: info provided
  REVIEWING --> ACCEPTED: accept (IN_WARRANTY)
  REVIEWING --> AWAITING_CUSTOMER_APPROVAL: send estimate
  AWAITING_CUSTOMER_APPROVAL --> ACCEPTED: customer approves
  AWAITING_CUSTOMER_APPROVAL --> COST_REJECTED: customer rejects
  AWAITING_CUSTOMER_APPROVAL --> REVIEWING: revise / estimate expired
  COST_REJECTED --> AWAITING_CUSTOMER_APPROVAL: send new revision
  ACCEPTED --> PROCESSING: WorkOrderCreated
  PROCESSING --> RESOLVED: WorkOrderCompleted (resolved)
  PROCESSING --> ACCEPTED: WorkOrderCancelled (cancelServiceRequest=false) / unresolved
  PROCESSING --> CANCELLED: WorkOrderCancelled (cancelServiceRequest=true)
  RESOLVED --> CLOSED: customer confirms
  RESOLVED --> ACCEPTED: reopen
  NEW --> REJECTED: reject
  REVIEWING --> REJECTED: reject
  AWAITING_INFO --> REJECTED: reject
  NEW --> CANCELLED: cancel
  AWAITING_INFO --> CANCELLED: cancel
  REVIEWING --> CANCELLED: cancel
  AWAITING_CUSTOMER_APPROVAL --> CANCELLED: cancel
  COST_REJECTED --> CANCELLED: cancel
  ACCEPTED --> CANCELLED: staff cancel
  CLOSED --> [*]
  REJECTED --> [*]
  CANCELLED --> [*]
```

| From | Action | Who | To | Rules and side effects |
|---|---|---|---|---|
| — | create | `service_request:create`; CUSTOMER_ADMIN for its own customer or CUSTOMER_SITE_MANAGER for assigned site equipment | NEW | Equipment validated through Asset (`tenant_id`, `customer_id`, not `RETIRED`). `request_no` = `SR-<year>-<0001>` from `document_sequences`. Event `ServiceRequestCreated`. |
| NEW | review | `service_request:review` | REVIEWING | Calls Asset warranty-status and atomically stores `review_started_at`, warranty snapshot, and checker. Creating the request does not write warranty checker fields. |
| REVIEWING | request info | `service_request:review` | AWAITING_INFO | Reason required, stored as a `CUSTOMER` comment. |
| AWAITING_INFO | info provided | requester side (own customer) by adding a `CUSTOMER` comment, or `service_request:review` | REVIEWING | — |
| REVIEWING | warranty check | `service_request:review` | (unchanged) | Calls Asset `warranty-status` again and refreshes the snapshot; `warranty_check_result`, `warranty_id`, `warranty_end_date`, `warranty_checked_by` and `warranty_checked_at` are updated together. |
| REVIEWING | accept | `service_request:review` | ACCEPTED | Requires a warranty snapshot made by staff. Only `IN_WARRANTY` can be accepted without an approved estimate. |
| REVIEWING | send estimate | `cost_estimate:manage` | AWAITING_CUSTOMER_APPROVAL | Snapshot required and not `IN_WARRANTY`; the DRAFT revision becomes SENT. A free repair out of warranty is an estimate with `total_amount = 0` and goes through the same approval. |
| AWAITING_CUSTOMER_APPROVAL | customer approves | `cost_estimate:respond`, own customer | ACCEPTED | Estimate SENT → APPROVED; `responded_by/at`. Refused when `valid_until` has passed (estimate → EXPIRED). |
| AWAITING_CUSTOMER_APPROVAL | customer rejects | `cost_estimate:respond`, own customer | COST_REJECTED | Estimate SENT → REJECTED; reason stored as a `CUSTOMER` comment. |
| AWAITING_CUSTOMER_APPROVAL | revise estimate | `cost_estimate:manage` | REVIEWING | SENT revision → SUPERSEDED; a new DRAFT revision `n+1` is created. |
| AWAITING_CUSTOMER_APPROVAL | latest estimate expires / legacy expired recovery | system, during a scoped API request | REVIEWING | Latest estimate is EXPIRED; no live replacement or recorded open WO. Preserve warranty/assessment and old revision; history and ServiceRequestStatusChanged with changedBy NULL share the expiration transaction (ADR 0033). |
| COST_REJECTED | send new revision | `cost_estimate:manage` | AWAITING_CUSTOMER_APPROVAL | New revision `n+1` (DRAFT → SENT); earlier revisions are kept as history. |
| ACCEPTED | WorkOrderCreated (event) | system (`changed_by` NULL) | PROCESSING | Only one non-terminal WO per request (`uq_active_workorder_per_request`). If the request is already CANCELLED, the event is consumed without changing the request. |
| PROCESSING | WorkOrderCompleted.v2 with `RESOLVED` or `PARTIALLY_RESOLVED` (event) | system | RESOLVED | Stores `resolution_result`, customer-safe `resolution_summary`, `resolved_work_order_no`, and completion time; `resolved_at` is set. |
| PROCESSING | WorkOrderCompleted with `UNRESOLVED` (event) | system | ACCEPTED | Stores the latest outcome summary and completion time; a new Work Order can be created. |
| PROCESSING | WorkOrderCancelled.v2 (`cancelServiceRequest=false`) | system | ACCEPTED | The Work Order was cancelled without cancelling the Service Request. |
| PROCESSING | WorkOrderCancelled.v2 (`cancelServiceRequest=true`) | system | CANCELLED | Records the cancellation reason. |
| RESOLVED | confirm | requester side (own customer, `service_request:create`) or `service_request:review` on behalf of the customer | CLOSED | `confirmed_by/at`, `closed_at`. Never closed automatically: a RESOLVED request waits for the confirmation. |
| RESOLVED | reopen | requester side (own customer) or `service_request:review` | ACCEPTED | Reason required. |
| NEW, REVIEWING, AWAITING_INFO | reject | `service_request:review` | REJECTED | Reason required, visible to the customer. |
| NEW, AWAITING_INFO, AWAITING_CUSTOMER_APPROVAL, COST_REJECTED | cancel | requester side (own customer) | CANCELLED | Reason optional. |
| NEW, REVIEWING, AWAITING_INFO, AWAITING_CUSTOMER_APPROVAL, COST_REJECTED, ACCEPTED | cancel | `service_request:review` | CANCELLED | No synchronous call to Work Order. From ACCEPTED, Work Order reacts to the event (D4, see Work Order cancel). PROCESSING answers 409: cancel the Work Order instead. |
| PROCESSING | cancel | `service_request:review` | no change | 409 `WORK_ORDER_CANCELLATION_REQUIRED`; cancel the active Work Order first. |

Every status change publishes `ServiceRequestStatusChanged` (from, to,
changedBy, reason). Events about a request that is already terminal are
ignored (inbox still records them). Terminal: CLOSED, REJECTED, CANCELLED — no transition
leaves them.

Comment visibility: CUSTOMER accounts only read and write `CUSTOMER` comments;
`INTERNAL` needs `service_request:comment_internal` and is never returned to a
CUSTOMER account (also not in list counts).

## Cost Estimate (per revision, outside the on-site workflow)

```mermaid
stateDiagram-v2
  [*] --> DRAFT: create revision n
  DRAFT --> SENT: send
  SENT --> APPROVED: customer approves
  SENT --> REJECTED: customer rejects
  SENT --> EXPIRED: valid_until passed
  SENT --> SUPERSEDED: revise
  APPROVED --> [*]
  REJECTED --> [*]
  EXPIRED --> [*]
  SUPERSEDED --> [*]
```

- Only DRAFT revisions can be edited or deleted (items cascade).
  `total_amount` is recomputed in the same transaction as any item change.
- At most one live revision (DRAFT, SENT or APPROVED) per request — the partial
  unique index `uq_cost_estimates_live_per_request` enforces it.
- EXPIRED is set lazily after `valid_until` in Asia/Ho_Chi_Minh; the date
  itself is still valid. Scoped list/summary, request detail/estimate reads,
  draft creation and approve/reject/revise reconcile expiration. Request
  AWAITING_CUSTOMER_APPROVAL returns to REVIEWING when the expired revision
  is latest and there is no live replacement or recorded open Work Order.
  Both writes, system history and outbox commit together; stale actions then
  return 409 ESTIMATE_EXPIRED without a customer response. Legacy already-EXPIRED
  requests are recovered by the same path, idempotently (ADR 0033).
- A new revision is `revision_no + 1` of the latest one, created from REJECTED,
  EXPIRED or (through *revise*) SENT.

## Work Order

```mermaid
stateDiagram-v2
  [*] --> CREATED: create
  CREATED --> ASSIGNED: assign
  ASSIGNED --> ASSIGNED: reassign
  ASSIGNED --> ACCEPTED: technician accepts
  ASSIGNED --> CREATED: technician rejects
  ACCEPTED --> ASSIGNED: reassign
  ACCEPTED --> TRAVELLING: start travel
  ACCEPTED --> IN_PROGRESS: start work
  TRAVELLING --> IN_PROGRESS: start work
  IN_PROGRESS --> ON_HOLD: hold
  ON_HOLD --> IN_PROGRESS: resume
  IN_PROGRESS --> COMPLETED: complete
  CREATED --> CANCELLED: cancel
  ASSIGNED --> CANCELLED: cancel
  ACCEPTED --> CANCELLED: cancel
  TRAVELLING --> CANCELLED: cancel
  IN_PROGRESS --> CANCELLED: cancel
  ON_HOLD --> CANCELLED: cancel
  COMPLETED --> [*]
  CANCELLED --> [*]
```

| From | Action | Who | To | Rules and side effects |
|---|---|---|---|---|
| — | create | `work_order:manage` from REVIEWING for on-site work or ACCEPTED for the legacy flow; system from a Maintenance Task | CREATED | Exactly one of `service_request_id` / `maintenance_task_id`. `created_by` = the caller; NULL when the system creates it (D5). Event `WorkOrderCreated`. |
| CREATED | assign | `work_order:assign` | ASSIGNED | Technician `AVAILABLE` or `BUSY`, same tenant; assignment ASSIGNED. Event `WorkOrderAssigned`. |
| ASSIGNED, ACCEPTED | reassign | `work_order:assign` | ASSIGNED | Previous assignment → REMOVED (`unassigned_at`), new one ASSIGNED. |
| ASSIGNED | technician accepts | `work_order:execute`, the assigned technician only | ACCEPTED | Assignment → ACCEPTED. |
| ASSIGNED | technician rejects | `work_order:execute`, the assigned technician only | CREATED | Assignment → REJECTED with `rejection_reason`. |
| ACCEPTED | start travel | assigned technician | TRAVELLING | Optional step. |
| ACCEPTED, TRAVELLING | start work | assigned technician | IN_PROGRESS | `started_at` (first time only). |
| IN_PROGRESS | hold | assigned technician or `work_order:manage` | ON_HOLD | Reason required (`work_logs`). |
| ON_HOLD | resume | assigned technician or `work_order:manage` | IN_PROGRESS | — |
| IN_PROGRESS | complete | assigned technician (`service_report:submit`) | COMPLETED | Service report submitted in the same transaction; assignment → COMPLETED; `completed_at`. Event `WorkOrderCompleted` (with report `result`). |
| any non-terminal | cancel | `work_order:manage` | CANCELLED | Reason required; active assignment → REMOVED; `cancelled_at`. The caller chooses `cancelServiceRequest` (default false) for a WO of a Service Request. Event `WorkOrderCancelled`. A cancelled WO releases its Maintenance Task (ADR 0002). |
| CREATED, ASSIGNED, ACCEPTED | cancel on `ServiceRequestStatusChanged` → CANCELLED (event) | system (`changed_by` NULL) | CANCELLED | Idempotent (inbox), whichever of `WorkOrderCreated` / the cancel arrives first. Event `WorkOrderCancelled` with `cancelServiceRequest` true. A WO already TRAVELLING, IN_PROGRESS or ON_HOLD is not cancelled; the Service Manager is told (D4). |

Verification of the work (SRS "Verify / Close") is the Service Request step
RESOLVED → CLOSED by the customer, not a Work Order status (DEC-06): the Work
Order tracks the technical work, the Service Request tracks the request, and
`workorder_db` keeps the ERD v3.1 statuses (no VERIFIED or CLOSED).

Terminal: COMPLETED, CANCELLED. Every change writes
`work_order_status_history` and a `work_logs` row with `actor_user_id`, except
changes the system makes from an event (create from a Maintenance Task, cancel
after a cancelled request): they write the history row with `changed_by` NULL
and no `work_logs` row, since `work_logs.actor_user_id` is NOT NULL and no
placeholder user is used (ADR 0008 D5).

## Technician status (D11)

| Status | Set by | Rule |
|---|---|---|
| AVAILABLE ↔ BUSY | system | BUSY when the technician accepts an assignment. When an assignment becomes COMPLETED or REMOVED and the technician has no ACCEPTED assignment left, BUSY → AVAILABLE. Changed in the transaction that changes the assignment, with the technician row locked (`SELECT … FOR UPDATE`). |
| OFF_DUTY, INACTIVE | `technician:manage` | Never overwritten automatically; an assignment ending leaves them as they are. Only AVAILABLE or BUSY technicians can be assigned. |

An assignment counts as active while it is ACCEPTED (ASSIGNED is not yet
accepted). No working calendar, leave or dispatch optimisation in the MVP.


## ADR 0020 — Maintenance term expiry

Each Model schedule can run for a fixed number of years, indefinitely, or until
the frozen applied warranty end. The last day is inclusive. The scheduler
changes ACTIVE → INACTIVE after that date and records PLAN_TERM_ENDED once;
expired programmes do not create catch-up tasks after downtime. PAUSED plans
cannot resume past their fixed end. Schedule edits do not extend coverage.
Already generated Tasks and Work Orders keep their original state machines.
Legacy Plans and policy snapshots without a term retain unlimited scheduling.
See [ADR 0020](../decisions/0020-maintenance-terms.md).

## ADR 0018 — Model policies, setup and incident coverage

Policy revisions: DRAFT → PUBLISHED ⇄ RETIRED. Only drafts can change content in place.
Saving with activation or reactivating switches the default under a model/tenant lock.
The former default becomes superseded (`PUBLISHED` with `isDefault: false`).
Drafts that already pinned it can continue. New selections require the active revision.
Retirement blocks new applications.
Submitted setup, existing Plans, Tasks and WOs retain their snapshots.

Model setup uses DRAFT → PENDING_MAINTENANCE → COMPLETED (or DRAFT → COMPLETED
for explicit maintenance NONE). Each rule maps to one Plan. Asset commits its
Warranty and frozen source locally, then ensures a durable all-or-nothing group in
Maintenance. Timeout returns HTTP 202 with the same registration identity; resume
reconciles the receipt. No network operation runs under Asset write locks. Legacy
single-Plan commands and hashes remain supported alongside this codec.

Policy-backed Service Requests retain temporal warranty status and add incident
assessment. REVIEWING/COST_REJECTED permits an evidence-based assessment only when
no live DRAFT/SENT/APPROVED estimate exists. COVERED requires an in-term covered
cause; NOT_COVERED permits the existing estimate flow, including in-term exclusions.
Unknown/unassessed incidents cannot silently accept free service. Reopening a
policy-backed rejected request returns to REVIEWING, clears assessment and
supersedes previous live estimates; legacy reopen behavior is unchanged.
An exclusion does not change the equipment Warranty status.

WO checklist results belong to the current accepted assignment. Each save checks
expectedVersion and records actor/assignment/history. A terminal WO cannot change
results. Required items must be DONE or allowed NOT_APPLICABLE with reason before
the report/status/outbox transaction can commit. Replacement never inherits results.


## Excel receipt under ADR 0035

Eligible DELIVERED imports complete with the supplied actual date. Eligible PENDING imports remain drafts until Customer Admin or the assigned Site Manager confirms receipt. A site receipt notifies the customer admins. The server uses the current Vietnam date, records CUSTOMER_RECEIPT_CONFIRMED and commits COMPLETED registration and ACTIVE equipment together. See [delivery methods](../user-guide/equipment-delivery-methods.md).

## ADR 0021 — Separate registration delivery methods

STORE: DRAFT → PENDING_MAINTENANCE → COMPLETED (or directly COMPLETED for NONE).
CUSTOMER_SITE: DRAFT → PENDING_CUSTOMER_CONFIRMATION → COMPLETED; reject/cancel/expire
returns DRAFT with a new preview required. Each resubmission creates a new immutable
handover occurrence. Acceptance completes Asset atomically; maintenanceProvisioning
moves PENDING → READY when the idempotent group receipt arrives. No automatic acceptance
on expiry. deliveryMethod null preserves the legacy states. See [ADR 0021](../decisions/0021-registration-delivery-methods.md).

## ADR 0034 — luồng mặc định cho sửa chữa và bảo hành

Theo [ADR 0035](../decisions/0035-site-members-and-customer-receipt.md), Customer Admin và Site Manager chỉ tạo REPAIR hoặc MAINTENANCE. MAINTENANCE theo yêu cầu giữ luồng độc lập. Các hồ sơ WARRANTY và INSPECTION đã tạo giữ nguyên loại.

SR REPAIR và hồ sơ WARRANTY đi từ NEW → REVIEWING → PROCESSING qua WorkOrderCreated. Kết quả RESOLVED đã nghiệm thu đóng SR. Kết quả khác hoặc hủy riêng WO đưa SR về REVIEWING. Hủy cả yêu cầu đưa về CANCELLED.

WO vẫn ở IN_PROGRESS trong các bước sau.

| Bước | Thao tác | Kết quả |
|---|---|---|
| DIAGNOSIS | diagnose | REVIEW, QUOTE hoặc READY/SUBMITTING nếu bảo hành |
| REVIEW | review của quản lý | DIAGNOSIS, có hướng xử lý |
| QUOTE | sign / reject | READY hoặc SUBMITTING / REJECTED |
| SUBMITTING | sync | WAITING hoặc READY |
| WAITING | sync | WAITING, READY hoặc REORDER nếu phiếu kết thúc còn thiếu |
| REORDER | reorder | Tạo phiếu phần thiếu, trừ hàng còn giữ |
| READY | start-repair | REPAIR |
| QUOTE, REJECTED, READY, REPAIR | revise | DIAGNOSIS, lưu phiên bản cũ |
| REPAIR | complete | Yêu cầu báo cáo, checklist và chữ ký riêng |
| REJECTED | complete | Chỉ cho phép UNRESOLVED |

Trạng thái ON_HOLD không cho ghi bước tại chỗ. Khi lỗi kết nối kho sau commit, đọc phiên bản hiện hành và dùng sync. Xem [ADR](../decisions/0034-onsite-service.md).
