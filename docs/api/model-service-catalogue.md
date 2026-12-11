# Model service catalogue API — ADR 0030

Gateway prefixes: Asset `/api/assets`, Maintenance `/api/maintenance`. JWT tenant scope is mandatory. Management routes accept TENANT_STAFF only. Permission checks run on the backend.

| Owner | Method/path | Permission | Contract |
| --- | --- | --- | --- |
| Asset | GET `/service-catalogue?modelId=&page=1` | equipment:manage | Current model warranty policies, 50 models/page, including model name/code and policy body |
| Asset | POST `/service-catalogue/preview` | equipment:manage + warranty:manage | `{rows: CatalogueRow[]}`; validates model taxonomy, one row per model and immutable policy versions; no writes |
| Asset | POST `/service-catalogue/import` | equipment:manage + warranty:manage | Same input, transactionally imports model/policy only (no serial or equipment); `{imported, existing, models}` |
| Asset | POST `/service-catalogue/resolve` | equipment:manage | `{rows: [{sourceRow, manufacturerCode, categoryCode, modelCode, serialNumber, purchaseDate?, handoverDate?, maintenancePackageCode?, maintenancePackageRevision?}]}`; per-row authoritative snapshots or error |
| Maintenance | GET `/maintenance-packages/models/:modelId` | equipment:manage | Immutable package revisions for this tenant/model |
| Maintenance | POST `/maintenance-packages/models/:modelId` | equipment:manage + maintenance:manage | `{code, expectedRevision, body}`; new code uses revision 0, creates active revision 1; stale edit returns 409 |
| Maintenance | POST `/maintenance-packages/resolve` | equipment:manage | `{modelId, code, revision?}`; active revision only, 404 for foreign tenant/model or retired selection |
| Maintenance | POST `/maintenance-packages/:id/retire` | equipment:manage + maintenance:manage | Stops new selections; frozen existing rights unchanged |
| Maintenance | POST `/planning/imported-packages` | maintenance:manage, branch scoped | `{equipmentIds, branchId?}`; automatic retry-safe provisioning; reports READY/PENDING/WAITING_BRANCH |

CatalogueRow includes manufacturer/category/model codes and optional names, `policyCode`, `policyVersion`, `warranty`. Warranty fields are strings: `status` YES/NO, `startBasis` HANDOVER/PURCHASE, `durationMonths`, optional `scope`, `coveredCauses`, `exclusions`, `customerTerms`. Model import accepts 1–2,000 rows and does not start warranty.

Package body: `{name,durationMonths,frequencyUnit,frequencyValue,occurrenceCount,price,currency,plans}`. Price is an integer VND string, total per package/device; currency is VND. Each plan: `{id,name,occurrences:number[],checklist:ChecklistItem[]}`. Visit numbers are 1-based and must cover every visit exactly once. A nonempty checklist is required.

Bulk handover keeps the existing endpoint and idempotency key. Before new equipment is persisted, Asset looks up the current model policy (new serials are allowed), replaces client warranty/package terms with saved authoritative values and creates/claims the delivered serial association in its own transaction. Snapshots store catalogueWarrantyId (legacy snapshots may retain catalogueDeviceId), policy code/version and package ID/code/revision/body/price. A follow-up Maintenance API call is outside the Asset transaction. Failure leaves the committed reception available for group retry; no cross-database atomicity is implied.

Planning preview now includes `planName` and the frozen `checklist` for every generated work plan. A package can return multiple preview rows/plans per equipment; their date sets do not overlap. Existing scheduler/Work Order contracts continue to consume each plan's dates and checklist.

Package-backed plans expose `termMode=COMMITMENT` with a bounded end date, distinct from legacy UNLIMITED/YEARS/WARRANTY_END. Their retry signature is stored in `planning_input_hash`, independently of legacy registration receipts in `setup_input_hash`.

Each model has one current warranty version (`is_current`, partial unique tenant/model index). Import activates a new immutable version and retires the former selection; reimporting a replaced version is rejected. Existing serial snapshots are never rewritten. Excel file 01 imports model policies only; file 02 references these models and manually authored maintenance packages.
