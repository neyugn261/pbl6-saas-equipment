# Web user guides

- [Equipment delivery methods](./equipment-delivery-methods.md) — Excel receipt and separate handover requests.
- [Staff](./staff.md) — Tenant Admin and Service Manager workflows.
- [Inventory Staff](./inventory-staff.md) — catalog, stock, and Work Order parts.
- [Technician](./technician.md) — assigned work, service report, and evidence.
- [Customer](./customer.md) — site membership, QR reporting, triage and administrator actions.
- [End-to-end demo](./end-to-end-demo.md) — Excel import through service completion.

The pages use live service APIs. If a service is unavailable, the Web app reports
the error; it does not switch to sample records. Routes and actions are still
subject to backend tenant scope, role permissions, and each record's
`allowedActions`.

## Historical workshop UI status — 08/11/2026

The operational pages above use live APIs. The separate DEV-only route
`/design/workshop` reviews 12 proposed journeys with sample data and makes no API
writes; its role selector does not change the authenticated account. New studio
fields are not evidence that corresponding backend APIs exist.

See the [current implementation](../FRONTEND_IMPLEMENTATION.md) and
[Workshop handoff, API gaps and next tasks](../reports/2026-11-08-workshop-ui-handoff.md).

- [Quản lý dịch vụ theo chi nhánh: giai đoạn, cấu hình và demo](branch-service-management.md).

- [Bộ seed dùng chung hai chi nhánh, tài khoản và reset local](demo-data.md).
