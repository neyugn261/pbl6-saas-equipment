# Seller workbook — ownership and handoff (ADR 0025)

> For the current Excel delivery flow see [ADR 0035](../decisions/0035-site-members-and-customer-receipt.md) and [receipt tests](../testing/site-issues.md). The workflow below describes the earlier seller handover process.

Asset owns `equipment_registrations.imported_commitment`, the additive nullable
`seller_workflow` JSONB column, per-serial Warranty, EquipmentHandover occurrence,
EquipmentHistory and transactional outbox. Existing registration phase constraints
are preserved verbatim for rows without seller_workflow. The 20261128130000 migration
adds one column and one partial index; it does not rewrite previous migrations,
Equipment links, Model policy revisions or Maintenance data.

`imported_commitment` is editable only while DRAFT and unfrozen, with an explicit
serviceCommitmentReason, expectedVersion and actor audit. Frozen content includes
parties, customer/site/location, asset code, serial, original document, effective date,
YES/NO/UNKNOWN services, chosen warranty, finite maintenance count/fixed dates, verifier
and content hash. Sent occurrences remain immutable after rejection and resend.
Changing Model defaults cannot update old equipment snapshots. Accepted/completed
receipts are not rewritten through the draft correction endpoint.

## Producer contract

`SellerEquipmentHandoverCompleted.v1`, producer `asset-service`, aggregate registration,
transactional outbox. Payload: registrationId, equipmentId, assetCode, customerId,
customerSiteId, effectiveDate (YYYY-MM-DD), commitmentVersion (the frozen registration
version), handoverStatus=COMPLETED, snapshot.schema=seller-intake.v1. The snapshot
contains serial, original terms, fixedDates/count and source evidence. It is inserted
in the same Asset transaction as completion and warranty activation. Consumers must
validate producer/tenant/aggregate/equipment and use the existing transactional inbox
with original eventId; duplicate delivery must not produce another Plan/Task.

Khương owns the bounded scheduling consumer and acknowledgement contract. This change
publishes the contract and exposes GET /equipment/:id/service-entitlements; it does not
invent a Plan/Task API or write Maintenance tables. WAITING_PLANNING indicates a
confirmed maintenance commitment with no acknowledged planner contract, not a promise
that a Plan exists. The live acceptance test uses a real RabbitMQ subscriber fixture
to verify the producer and immutable payload; it is explicitly not a production
Maintenance consumer. Owner acceptance and consumer idempotence tests remain required
before claiming automated finite scheduling is operational.

## Account integration

One account task is derived per tenant/customer from unsent WAITING_RECIPIENT records.
No duplicate durable tasks can be created by retrying activation/events. Existing N4
Identity invitation/activation and Organization membership APIs remain their owners.
The existing customer detail and invitation routes are linked from Web. Tenant Admin
can select an active Customer Admin and explicitly link through the existing
Organization membership API from the intake task. A directory account known to be
bound to another customer is refused by this UI; backend authorization remains with
Identity/Organization. Link failures remain retryable and do not claim dispatch.
The Asset readiness check uses live active Customer Admin + active correct-customer membership;
contact email is only a diagnostic, never authorization. No active recipient means no
handover and no expiry countdown. Staff lacking user:read receive ADMIN_REVIEW_REQUIRED.
After provisioning before or after intake, Tenant Admin explicitly rechecks/dispatches.
Version and equipment locks prevent repeat dispatch. Automatic activation-event
dispatch would require an agreed service authorization contract with Nguyên; none is
fabricated here. Existing customer accept/reject still revalidates live identity and
membership, viewed version, tenant and customer.

Shared reviews: Nguyên (N4 links/directory semantics, Gateway size bound and shared
event catalog), Khương (bounded schedule consumer/ack and SR seller assessment),
Minh (stable category codes only). No Inventory changes are made.
