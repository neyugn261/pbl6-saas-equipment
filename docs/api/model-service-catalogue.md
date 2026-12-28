# Model service catalogue API — ADR 0030

Gateway prefixes: Asset `/api/assets`, Maintenance `/api/maintenance`. JWT tenant scope is mandatory. Management routes accept TENANT_STAFF only. Permission checks run on the backend.

Both TENANT_ADMIN and SERVICE_MANAGER can create, revise and retire maintenance packages. Packages are shared by all branches of the tenant. Operational plans, tasks and history follow the branch and customer scopes documented in maintenance.yaml and maintenance-history.yaml.

| Owner | Method/path | Permission | Contract |
| --- | --- | --- | --- |
| Asset | GET `/equipment-catalog/manufacturers?q=` | equipment:read | Tenant manufacturer directory for the warranty/package browser |
| Asset | GET `/equipment-catalog/categories?q=&manufacturerId=` | equipment:read | Optional UUID manufacturer filter; categories linked through tenant-owned models only; omit the filter for all categories |
| Asset | GET `/service-catalogue?modelId=&page=1` | equipment:manage | Current model warranty policies, 50 models/page, including model name/code and policy body |
| Asset | GET `/service-catalogue/setup-queue?q=&page=1&pageSize=20` | equipment:manage | Active tenant models with current warranty but no active maintenance package. Includes taxonomy and `equipmentCount`, including zero-device models. A Maintenance coverage failure fails the read instead of declaring all models unconfigured. |
| Asset | POST `/service-catalogue/preview` | equipment:manage + warranty:manage | `{rows: CatalogueRow[]}`; validates model taxonomy, one row per model and immutable policy versions; no writes |
| Asset | POST `/service-catalogue/import` | equipment:manage + warranty:manage | Same input, transactionally imports model/policy only (no serial or equipment); `{imported, existing, models, summary, manufacturersCreated, categoriesCreated, results}` |
| Asset | POST `/service-catalogue/resolve` | equipment:manage | `{rows: [{sourceRow, manufacturerCode, categoryCode, modelCode, serialNumber, purchaseDate?, handoverDate?, maintenancePackageCode?, maintenancePackageRevision?}]}`; per-row authoritative snapshots or error |
| Maintenance | GET `/maintenance-packages/models/:modelId` | equipment:manage | Immutable package revisions for this tenant/model |
| Maintenance | GET `/maintenance-packages/coverage` | equipment:manage | Tenant-scoped distinct `{modelIds: string[]}` with an ACTIVE package. Asset consults this API for the setup queue; no cross-database queries. |
| Maintenance | POST `/maintenance-packages/models/:modelId` | equipment:manage + maintenance:manage | `{code, expectedRevision, body}`; new code uses revision 0, creates active revision 1; stale edit returns 409 |
| Maintenance | POST `/maintenance-packages/resolve` | equipment:manage | `{modelId, code, revision?}`; active revision only, 404 for foreign tenant/model or retired selection |
| Maintenance | POST `/maintenance-packages/:id/retire` | equipment:manage + maintenance:manage | Stops new selections; frozen existing rights unchanged |
| Maintenance | POST `/planning/imported-packages` | maintenance:manage, branch scoped | `{equipmentIds, branchId?}`; automatic retry-safe provisioning; reports READY/PENDING/WAITING_BRANCH |

CatalogueRow includes manufacturer/category/model codes and optional names, `policyCode`, `policyVersion`, `warranty`. Warranty fields are strings: `status` YES/NO, `startBasis` HANDOVER/PURCHASE, `durationMonths`, optional `scope`, `coveredCauses`, `exclusions`, `customerTerms`. Model import accepts 1–2,000 rows and does not start warranty.

Import `summary` reports `manufacturersCreated`, `categoriesCreated`, `modelsCreated`, `modelsExisting`, `warrantiesCreated`, `warrantiesUpdated`, `warrantiesUnchanged`. Directory additions are counted from actual transaction writes, once per created item. A model can be existing while its warranty is updated; model and warranty counts are separate. Warranty CREATED means the model had no current policy; UPDATED activates a new code/version in place of its current policy; UNCHANGED reuses the exact current version and content. `results` gives each source row (`row`, `modelId`, `modelCode`, `modelName`, `modelStatus`, `warrantyStatus`, `policyCode`, `policyVersion`) and `previousPolicy: {code, version}` for updates. Created directory entries include `{id, code, name}`. Compatibility fields retain their meaning: `imported` = new + updated warranties, `existing` = unchanged warranties, `models` = number of matched models. A conflicting body for the same code/version is a row error requiring a new version, with no partial import.

Package body: `{name,durationMonths,frequencyUnit,frequencyValue,occurrenceCount,price,currency,plans}`. Price is an integer VND string, total per package/device; currency is VND. Each plan: `{id,name,occurrences:number[],checklist:ChecklistItem[]}`. Visit numbers are 1-based and must cover every visit exactly once. A nonempty checklist is required.

Bulk handover keeps the existing endpoint and idempotency key. Before new equipment is persisted, Asset looks up the current model policy (new serials are allowed), replaces client warranty/package terms with saved authoritative values and creates/claims the delivered serial association in its own transaction. Snapshots store catalogueWarrantyId (legacy snapshots may retain catalogueDeviceId), policy code/version and package ID/code/revision/body/price. A follow-up Maintenance API call is outside the Asset transaction. Failure leaves the committed reception available for group retry; no cross-database atomicity is implied.

Planning preview now includes `planName` and the frozen `checklist` for every generated work plan. A package can return multiple preview rows/plans per equipment; their date sets do not overlap. Existing scheduler/Work Order contracts continue to consume each plan's dates and checklist.

Package-backed plans expose `termMode=COMMITMENT` with a bounded end date, distinct from legacy UNLIMITED/YEARS/WARRANTY_END. Their retry signature is stored in `planning_input_hash`, independently of legacy registration receipts in `setup_input_hash`.

Each model has one current warranty version (`is_current`, partial unique tenant/model index). Import activates a new immutable version and retires the former selection; reimporting a replaced version is rejected. Existing serial snapshots are never rewritten. Excel file 01 imports model policies only; file 02 references these models and manually authored maintenance packages.

The model list already exposes `equipmentCount` from Asset's actual model→equipment relation; catalogue-only models have 0 and serial reception updates the count without a separate counter. It is a registered-device count, not a count of only equipment with lifecycle status ACTIVE.

A successful import additionally returns `newModelBatchId` (UUID when new models were created, otherwise null). One transactional `ModelCatalogueImported.v1` outbox event carries that batch UUID and the new-model count. Notification sends the reminder to active tenant SERVICE_MANAGER recipients through the existing inbox; resource `MODEL_CATALOGUE` opens `/dashboard?tab=model-setup`. Reimporting existing models or changing only warranty does not emit another new-model reminder. See `docs/architecture/events.md` for the additive event contract and deployment order.

## Row diagnostics and rejected equipment workbooks

`POST /service-catalogue/resolve` validates device fields per row and returns `{rows:[{row,valid,column?,message?,issues?:[{column,message}],modelId?,serviceCommitment?}]}`. Invalid rows have no accepted `serviceCommitment`. A wrong manufacturer display name and an unavailable package can be reported together only when the three model identifiers still unambiguously identify an active model. This diagnostic lookup never authorizes an invalid row. Unavailable upstream services/authentication are request failures, not spreadsheet validation failures.

Bulk preview and create validate the authoritative package mapping again. With `allowPartial`, only successful row outcomes may create equipment, registrations, warranties and schedules; without it, invalid input is rejected. Package errors identify `maintenancePackageCode,maintenancePackageRevision`. The web client retains source workbook rows for error exports, also across uncertain-command recovery in the same session, and partitions rejected rows by the exact set of error categories. Each XLSX preserves original cells and related organization declarations, with a separate `Chi tiết lỗi` sheet. Existing successful records are excluded. No server-side file retention or cross-service transaction was added.


## Reception re-import and location changes

With the same asset code, model+serial, customer and frozen receipt terms, file 02 may change `customerSiteId` and `locationId`. Bulk preview/create classify a location change as `UPDATED`; an unchanged record remains `EXISTING`. Omitting the detailed location (and the input default) clears it to null. A different owner, asset identity, receipt lot/date or selected package remains a conflict. Source scope, target Organization references, retired equipment and pending customer confirmation are checked server-side.

The equipment patch, `MOVED` history, version increment and `EquipmentMoved` outbox event participate in the same Asset row transaction/savepoint and bulk idempotency result. Existing warranty and imported terms are retained; Maintenance provisioning reuses existing plan identities and dates. This is not an ownership transfer or a new sale. Customer profile location trees hide zero-total branches only with successfully loaded counts, retaining ancestors of occupied nodes; the Organization location catalogue is not deleted.


`GET /equipment-catalog/summary` requires tenant staff with `equipment:read` and returns `{manufacturers,categories,models}` as exact tenant-wide counts in one consistent Asset database snapshot. Totals include all statuses, match the unfiltered catalogue, and are independent of pagination, search and selected manufacturer/category. They are refreshed after model import; unavailable totals are shown as unknown, never zero. The customer dossier equipment summary uses the existing customer-scoped filtered equipment list summary, including selected site/location.
