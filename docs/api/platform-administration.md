# Platform Admin V3 — API bổ sung

Bổ sung sau V3: [public website và onboarding](public-subscription-onboarding.md), [ADR 0032](../decisions/0032-public-subscription-onboarding.md). Quy tắc tiền/kỳ/snapshot V3 dưới đây tiếp tục là nguồn chuẩn.

Organization prefix qua Gateway `/api/organization`; Identity `/api/identity`; Asset `/api/assets`. JWT bearer và `PLATFORM_STAFF` bắt buộc. GET yêu cầu `tenant:read`, mutation `tenant:manage`. Aggregate nguồn và audit Identity xác thực lại token; chỉ trả projection tối thiểu. Không thêm permission catalog.

## Organization

| Method / route | Input / kết quả |
|---|---|
| GET `/platform/plans` | q, active=true/false, page/pageSize (tối đa 100); danh mục + số tenant đang dùng |
| POST `/platform/plans` | code, name, description?, monthlyPrice, equipmentLimit, userLimit, branchLimit, active |
| PATCH `/platform/plans/:id` | cùng dữ liệu + version bắt buộc khớp; code immutable; tăng version; không hard delete |
| GET `/platform/tenants/:id/subscription` | state, current, next, candidates non-primary; snapshot lịch hiện tại độc lập revision pháp lý |
| POST `/platform/tenants/:id/periods/:periodId/primary` | reason; khóa tenant, kiểm tra overlap, audit |
| POST `/platform/tenants/:id/contracts/:revisionId/confirm-terms` | RenewContractDto dạng JSON, reason và planId; giữ nguyên ngày pháp lý, chỉ bổ sung khi chưa có kỳ thương mại |
| GET `/platform/usage` | q, tenantId, status, planId, quota, page/pageSize; count, breakdown, quota, failures, summary, coverage, asOf/readAt |
| GET `/platform/attention` | cùng projection usage toàn tập tối đa 1000 tenant, cho cache chuông; lỗi cap không truncate |
| GET `/platform/audit-logs` | tenantId?, actorId?, action?, from?/to? ISO UTC, cursor?, pageSize (1–100); items, hasMore, nextCursor, incomplete, asOf |

API `/tenants` thêm lọc planId/contractState=ACTIVE/NONE/EXPIRING và projection effectivePlan/subscriptionEndsExclusive; q tìm thêm mã số thuế. Ngày tham gia vẫn `createdAt`.

API hợp đồng cũ giữ route/PDF/history và thêm `planId`, `monthlyPrice?`, `months?` (mặc định 12), `discountBps?` (mặc định 0), `primary?` (mặc định true). Khi planId được chọn, plan phải đúng code catalogue; endsOn phải đúng convention tháng. Tổng/MRR server tính. Form multipart giữ tối đa PDF 2 MiB. Không cho bỏ commercial terms khi gia hạn hợp đồng đã có kỳ. List/history có commercial snapshot; list có effectivePeriod. EXPIRING dùng kỳ chính đang hiệu lực, loại kỳ đã có nối tiếp liền kề; legacy dùng nhắc hạn pháp lý có sẵn.

Lỗi quan trọng: `PLAN_UNAVAILABLE`, `PLAN_CODE_MISMATCH`, `PLAN_VERSION_CHANGED`, `PRIMARY_PERIOD_OVERLAP`, `CONTRACT_VERSION_CHANGED`, `PERIOD_END_MISMATCH`, `INVALID_RENEWAL_START`, `COMMERCIAL_TERMS_EXIST`, `LEGACY_DATES_MISMATCH`, `USAGE_SCOPE_TOO_LARGE`, `CONTRACT_SCOPE_TOO_LARGE`, `INVALID_CURSOR`. Khi xung đột, tải lại trước khi gửi lại. Giá 0 hợp lệ khác null/unknown.

## Nguồn Identity / Asset

GET `/platform/usage-counts?tenantIds=<CSV UUID>&asOf=<ISO>`: 1–100 UUID khác nhau, asOf hợp lệ, chỉ Platform Admin. Identity trả `{tenantId,total,active,validInvited,suspended}`; Asset trả `{tenantId,total}`. Mỗi nguồn kèm readAt/asOf. Không chứa serial, hồ sơ user hay customer. Lỗi nguồn được orchestrator biểu diễn unknown.

Identity GET `/platform/provisioning/admins`: q, status, tenantId, page/pageSize; chỉ role TenantAdmin, tái sử dụng endpoint theo tenant cho thao tác. GET `/platform/audit-logs` là nguồn đọc audit; dùng cùng filter/cursor tuple toàn cục. Endpoint `/platform/tenants/:tenantId/users` và Organization `/tenants/:tenantId/customers` bị gỡ khỏi module (không chuyển sang quyền đọc chi tiết khác).

## Migration

- Organization `20261211150000_platform_subscriptions`: catalogue, period, audit; additive, không backfill giá/quota/primary.
- Identity `20261211150000_platform_audit`: audit append-only ở tầng API.
- Chi tiết ownership/lock/rounding: [ADR 0031](../decisions/0031-platform-subscriptions-and-audit.md).

### Hợp đồng trong danh sách doanh nghiệp (13/12/2026)

GET /tenants bổ sung contractSummary với total là số hợp đồng pháp lý ở revision current, và recent là tối đa 2 hợp đồng theo signedOn giảm dần, number tăng dần, revision giảm dần. Mỗi mục chỉ có id, number, revision, startsOn, endsOn và status pháp lý (UPCOMING/ACTIVE/EXPIRED/TERMINATED); ngày hết hạn pháp lý có tính cả ngày cuối theo giờ Việt Nam, độc lập với hạn kỳ thương mại. Dữ liệu lấy trong truy vấn danh sách cùng DB Organization, không gọi API riêng cho từng dòng và không trả PDF hay nội dung hợp đồng đầy đủ. Danh sách không có hợp đồng trả total=0/recent=[]; field vắng mặt phải được UI coi là chưa đọc được. Menu hợp đồng riêng đã gộp vào cột của Doanh nghiệp sử dụng; các route hợp đồng hiện hành vẫn giữ để tương thích liên kết và bộ lọc cũ.

Quyền quản trị chỉ được giữ hoặc gỡ trên tài khoản đang có vai trò Tenant Admin. Sau khi gỡ, gọi lại cùng API để cấp lại sẽ nhận 404. Không thể gỡ quản trị viên hoạt động cuối cùng (409).
