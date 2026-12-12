# Platform Admin V3 — bàn giao triển khai local

Cập nhật nối tiếp 12/12/2026: xem [bàn giao UI/public onboarding](platform-admin-ui-public-onboarding-handoff.md) cho code, kiểm thử, ảnh browser và phần nghiệm thu còn thiếu. Báo cáo V3 này giữ lại phạm vi/mốc kiểm tra ban đầu.

Ngày 11/12/2026. Baseline thực tế `f07452bf3b309652515a6035dcdcd4b4288eef02` (PR #101), nhánh `codex/platform-admin-v3`.

Worktree: `C:/Users/Admin/.codex/worktrees/latest-develop/pbl6-saas-equipment`. Checkout cũ `D:/Project/pbl6-saas-equipment` không phải nơi chứa diff này; không ghi đè hay áp lại stash của checkout cũ. Không commit/push/merge. Mobile không thay đổi.

Đã triển khai code backend và Web cho các luồng chính P0/P1. Đã kiểm tra unit, typecheck, lint, build và các invariant quan trọng trên PostgreSQL. **Chưa gọi đây là nghiệm thu trọn V3**: chưa kiểm thử browser với toàn bộ stack mới, SMTP và toàn bộ matrix TC-01–TC-20. Đọc mục còn lại trước khi tích hợp.

## 1. Task PA-00–PA-12

| Task | Trạng thái / minh chứng |
|---|---|
| PA-00 | Hoàn thành khảo sát baseline, ownership, ADR 0004/0028, schema/API và consumer liên quan. Nhánh mới từ worktree sạch. |
| PA-01 | Đã triển khai: bỏ module endpoint directory chi tiết Platform, bỏ tab/đường vào, URL cũ redirect; defense service từ chối; role mutation chỉ nhắm TenantAdmin đã tồn tại. Negative HTTP test Platform/tenant/customer/forged header/token có kiểm tra nguồn count. Cần bổ sung matrix Gateway với full stack mới. |
| PA-02 | Đã triển khai menu ngang và các trang theo Workshop, không thư viện UI mới. Loading/error/empty, pending, dialog confirmation/dirty, CSS mới scoped platform. Chưa nghiệm thu trực quan desktop/tablet/mobile web/keyboard với browser. |
| PA-03 | Đã triển khai catalogue API, validation giá/quota, version, code immutable, ngừng/mở lại, audit; Web CRUD và tìm/lọc/phân trang, số tenant sử dụng. Seed minh họa idempotent được nối vào demo:seed; chưa chạy full demo:seed trên dữ liệu người dùng. |
| PA-04 | Đã triển khai kỳ thương mại tách revision pháp lý, snapshot, tiền/date chính xác, lock tenant, overlap, gia hạn sớm, termination, xác nhận legacy và chọn primary. PostgreSQL migration sạch + legacy/PDF, race tạo/tạo, renew/renew, terminate/renew, liền kề và rollback đã chạy. Chưa đủ toàn bộ tổ hợp concurrency/biên V3 và UAT PDF qua browser. |
| PA-05 | Đã triển khai count nguồn riêng, batch và cap, forwarding JWT, partial/unknown/coverage, filter quota trước page, MRR consistency và UI progress/breakdown. Unit kiểm tra vượt quota ngoài trang đầu, lỗi nguồn và cap. Cần UAT count/breakdown trên dữ liệu demo thực tế ở full stack. |
| PA-06 | Đã triển khai ngày tham gia, gói/hạn kỳ chính, tìm mã số thuế, filter thuê bao/gói, tab tổng quan/thông tin/hợp đồng/admin/usage/audit. Reason status bắt buộc ở server và UI, ghi audit. |
| PA-07 | Đã triển khai KPI và biểu đồ theo API aggregate, coverage và chú thích không phải tiền thu; giữ các hàng chờ hiện có. Nhắc hạn thương mại tách khỏi revision pháp lý mới nhất. Chưa nghiệm thu mọi deep link bằng browser. |
| PA-08 | Đã triển khai endpoint/admin list toàn nền tảng, tìm/filter tenant/status/invitation, link đến đúng tab xử lý; mời/resend/cancel/reissue giữ flow hiện có, thêm tạm khóa/mở khóa có xác nhận. Cần review thêm bảng tập trung để trình bày tên doanh nghiệp đầy đủ thay cho chỉ điều hướng tới hồ sơ. |
| PA-09 | Đã triển khai audit transaction Organization/Identity, whitelist, global tuple cursor, filter actor/action/tenant/time, UI Trước/Sau. PostgreSQL duyệt đủ 46 bản ghi trùng timestamp/ID giữa nguồn; nguồn lỗi không advance cursor. Chưa kiểm thử runtime từng mutation SMTP và mọi gateway path. |
| PA-10 | Đã triển khai nhắc hết hạn/quota và giữ invitation queue, ID ổn định theo điều kiện/kỳ. Cache 60 giây theo account/session, dedup/invalidate sau mutation/logout, bỏ response stale. Không bổ sung event kích hoạt khi chưa nghiệm thu consumer sẵn có. |
| PA-11 | Một phần: có regression, test DB riêng, migration/drift, tài liệu và seed hook; còn nghiệm thu browser/full demo/SMTP/toàn matrix. Không đánh dấu toàn bộ tiêu chí V3 đã đạt. |
| PA-12 | Không thuộc phạm vi được duyệt: không có thanh toán, hóa đơn hay công nợ. TenantAdmin self-subscription vẫn P2. |

## 2. Quyết định nghiệp vụ và kỹ thuật

- Organization sở hữu catalogue/kỳ/hợp đồng. Identity sở hữu tài khoản/audit tài khoản. Không truy vấn DB xuyên service, không FK xuyên DB; downstream xác thực lại bearer JWT theo ADR 0004.
- Quota không đếm Customer. User = ACTIVE + INVITED còn activation token hợp lệ + SUSPENDED của TENANT_STAFF, mỗi user một lần. Branch = chưa deleted, gồm inactive còn tồn tại. Equipment = chưa RETIRED, legacy không registration hoặc registration COMPLETED/PENDING_MAINTENANCE; không model/draft/staging.
- Batch tối đa 100 ID, hai call đồng thời, timeout 5 giây, cap 1000 tenant ứng viên; lỗi nguồn count null. Quota lọc trước page. Trên 80/100% chỉ nhắc, không chặn thao tác nghiệp vụ.
- Kỳ chính hiệu lực là nguồn quota/MRR, không `Tenant.plan` hoặc `current=true` của revision pháp lý. Giá 0 hợp lệ khác thiếu giá. Tenant tạm khóa vẫn được tính MRR nếu có kỳ chính hiệu lực. Tổng nhóm khớp tổng KPI.
- Snapshot thương mại immutable với sửa catalogue. Tiền tháng tối đa 1 tỷ, tối đa 120 tháng; BPS nguyên 0–10000; BigInt half-up, bigint DB và safe Number API. Server không nhận tổng do client gửi.
- Ngày lịch UTC+7, khoảng nửa mở, cộng tháng clamp. Ví dụ 31/01/2027 + 1 tháng: exclusive 28/02, ngày cuối hiển thị 27/02. Không dùng rollover hoặc 30 ngày/tháng.
- Protocol tenant row lock áp dụng create/renew/terminate/legacy/primary, sau đó revision/period; plan row lock khi ký. Đây là protocol writer ứng dụng, không phải DB exclusion cho mọi SQL writer.
- Termination ngay theo timestamp server, hủy kỳ tương lai cùng số hợp đồng và giữ lịch sử; ngày đang chạy còn chiếm chỗ đến ngày tiếp theo. Không tự khóa tenant, tính hoàn tiền hay prorate.
- Legacy không backfill. Xác nhận điều khoản có reason/audit, phải giữ ngày pháp lý và khớp convention tháng. Kỳ non-primary chỉ được chọn primary sau kiểm tra overlap.
- Audit Organization/Identity precision millisecond, tuple `(occurredAt,source,id)` và asOf/filter trong cursor. Mỗi nguồn pageSize+1; không advance cursor qua bản ghi chưa trả. Source lỗi không có nextCursor. UI không sửa/xóa audit. Queued email không có nghĩa đã giao email.
- Cache chuông theo account/session, TTL 60 giây, dedup Promise; mutation/logout invalidate. Read-state local chỉ đồng bộ trong trình duyệt theo user.

Thiết kế chi tiết: [ADR 0031](../decisions/0031-platform-subscriptions-and-audit.md). Contract: [Platform API](../api/platform-administration.md).

## 3. Kiểm chứng đã chạy

| Kiểm tra | Kết quả |
|---|---|
| Build packages dùng chung | PASS |
| Organization unit | 27/27 PASS |
| Identity unit/HTTP auth | 31/31 PASS |
| Web regression | 233/233 PASS ở lần chạy cuối |
| Organization / Identity / Asset typecheck | PASS ở lần chạy cuối sau sửa kiểu pagination trong test |
| Web typecheck/lint/build và lint ba service | PASS ở lần chạy cuối |
| Build Organization/Identity/Asset | PASS |
| Migration Organization/Identity trên DB test sạch, deploy lặp | PASS |
| Schema drift hai DB test | PASS: No difference detected cho Organization và Identity |
| PostgreSQL invariant | PASS primary overlap, liền kề, renew cạnh tranh, terminate/renew, giá exact, snapshot không đổi, rollback audit |
| Chuyển kỳ | PASS trước/sau đúng 00:00 VN và gia hạn sớm không đổi kỳ hiện tại |
| Audit multi-source | PASS 46 dòng cùng timestamp/ID cục bộ, traversal không trùng/thiếu; đổi filter phải reset; nguồn lỗi dừng cursor |
| Migration legacy | PASS thực thi SQL từ schema cũ có hợp đồng/PDF; giữ nội dung và không sinh commercial terms |
| Bổ sung legacy / chọn primary | PASS xác nhận có chủ ý, không ghi đè lần hai, chọn non-primary và từ chối promotion chồng lấn |
| git diff --check | PASS; 65 file sản phẩm/tài liệu/test thay đổi, không có diff mobile |
| Full browser / SMTP / full demo seed | NOT RUN. Không suy ra đạt từ build/unit/HTTP riêng lẻ. |

Docker ban đầu chưa chạy; đã khởi động Docker Desktop hiện có, không chỉnh hạ tầng. Chỉ dùng `servio_platform_v3_test` và `servio_platform_identity_test`; script migration legacy tự tạo và dọn đúng DB tạm riêng. Không reset DB demo/người dùng. Không chạy migration V3 lên DB phát triển của checkout cũ.

Các lỗi phát hiện/sửa trong kiểm chứng: policy test cũ cho Platform xem detail; fixture Web chưa nạp module mới; lọc tuple audit bị mất millisecond khi chuyển Date thành string; tên index dài lệch Prisma; kiểu DTO pagination trong test. Không bỏ test để che lỗi.

## 4. Chạy lại và demo

Trong worktree, chuẩn bị `.env` local theo `.env.example` (không commit secret). Cần IDENTITY_SERVICE_URL/ASSET_SERVICE_URL đúng và các DB URL riêng. Dừng stack watch của checkout cũ trước khi dùng các port mặc định.

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm --filter identity-service build
pnpm --filter organization-service typecheck
pnpm --filter identity-service typecheck
pnpm --filter asset-service typecheck
pnpm --filter web lint
pnpm --filter web test
pnpm --filter web build
```

Test PostgreSQL, Windows PowerShell:

```powershell
# Tạo DB test một lần, không xóa DB đang có.
docker exec pbl6-postgres createdb -U pbl6 servio_platform_v3_test
docker exec pbl6-postgres createdb -U pbl6 servio_platform_identity_test
$env:PLATFORM_ORGANIZATION_TEST_DATABASE_URL = 'postgresql://<user>:<password>@localhost:5432/servio_platform_v3_test'
node --env-file=.env scripts/test-platform-subscriptions.cjs
```

Linux/macOS dùng cùng script và biến môi trường:

```sh
PLATFORM_ORGANIZATION_TEST_DATABASE_URL='postgresql://<user>:<password>@localhost:5432/servio_platform_v3_test' node --env-file=.env scripts/test-platform-subscriptions.cjs
```

Script còn dùng IDENTITY_DATABASE_URL từ `.env`, đổi sang DB Identity test riêng; không dùng DB identity chính. Chỉ chạy với tài khoản DB local/test phù hợp. Không đưa URL có mật khẩu vào báo cáo/commit.

Sau review migration và chuẩn bị môi trường dev mới: `pnpm dev:backend`, `pnpm dev:web`; `pnpm demo:seed` có hook tạo catalogue và tenant minh họa `SERVIO-PA-DEMO`, hợp đồng Standard hiện tại/Premium tương lai. Seed giữ giá catalogue đã sửa và không tự nâng/hạ gói cũ. Hook có thể tiếp tục khi tạo kỳ đầu đã xong nhưng tạo kỳ gia hạn gián đoạn. Full seed chưa được nghiệm thu trong lượt này.

Tài khoản Platform Admin dùng fixture hiện hành `platform.admin@pbl6.local`, không tenant code; mật khẩu lấy từ cấu hình seed, không ghi vào tài liệu.

Trang cần demo: `/admin`, `/admin/tenants`, `/admin/plans`, `/admin/contracts`, `/admin/tenant-admins`, `/admin/usage`, `/admin/audit-logs`, `/admin/notifications`, hồ sơ tenant và chi tiết hợp đồng. Thử tạo gói → ký 12 tháng/10% → gia hạn sớm → xem kỳ hiệu lực → đổi giá catalogue → kiểm snapshot → audit → chấm dứt. Kiểm tra token Platform không mở được directory cũ; TenantAdmin vẫn quản trị nghiệp vụ trong tenant.

## 5. Phần cần nghiệm thu tiếp trước merge

1. Browser desktop/tablet/mobile web, focus/keyboard, dirty form khi dùng nút Back/đổi route (đã có cảnh báo đóng dialog, chưa chứng minh toàn bộ điều hướng SPA), loading/error/empty và ngữ cảnh user/tenant sau chuyển tài khoản.
2. Full stack Gateway + các source với dữ liệu count thật, token hết hạn/forged headers/ID khác tenant. Negative mới hiện kiểm service và package auth dùng chung; chưa thay thế Gateway UAT.
3. SMTP thật: invite/resend/cancel/password-reissue/status, rollback và audit queued. Không gửi email thật trong kiểm chứng hiện tại.
4. Bổ sung các tổ hợp chưa tự động hóa đầy đủ: tạo-vs-renew, overlap đúng một ngày, primary promotion/backfill cạnh tranh (flow tuần tự đã đạt); test kết thúc active period + nhiều future period + hợp đồng độc lập; toàn matrix TC-01–TC-20.
5. Full demo:seed hai lần; kiểm số liệu theo các role và producer/consumer đang chạy. Review UX bảng admin tập trung để hiển thị tên doanh nghiệp rõ hơn; hiện điều hướng đến đúng doanh nghiệp và có filter doanh nghiệp.
6. Review performance/cap theo dữ liệu thực, cảnh báo chunk Vite và coupling các import trang Platform với route quản trị hiện tại. Không thêm dependency UI.

Không tự phê duyệt CI/review thay nhóm. Gợi ý commit sau nghiệm thu: `feat(platform): add subscription periods, usage and administrative audit`. Khi mở PR, tách schema/contract theo CONTRIBUTING và xin owner/consumer/auth review.

## 6. File thay đổi

- [apps/asset-service/src/equipment/equipment.module.ts](../../apps/asset-service/src/equipment/equipment.module.ts)
- [apps/identity-service/prisma/schema.prisma](../../apps/identity-service/prisma/schema.prisma)
- [apps/identity-service/src/auth/password-recovery.service.ts](../../apps/identity-service/src/auth/password-recovery.service.ts)
- [apps/identity-service/src/users/dto/list-users.dto.ts](../../apps/identity-service/src/users/dto/list-users.dto.ts)
- [apps/identity-service/src/users/platform-admins.controller.ts](../../apps/identity-service/src/users/platform-admins.controller.ts)
- [apps/identity-service/src/users/platform-users.controller.spec.ts](../../apps/identity-service/src/users/platform-users.controller.spec.ts)
- [apps/identity-service/src/users/users.module.ts](../../apps/identity-service/src/users/users.module.ts)
- [apps/identity-service/src/users/users.repository.ts](../../apps/identity-service/src/users/users.repository.ts)
- [apps/identity-service/src/users/users.service.ts](../../apps/identity-service/src/users/users.service.ts)
- [apps/organization-service/prisma/schema.prisma](../../apps/organization-service/prisma/schema.prisma)
- [apps/organization-service/src/config/env.validation.spec.ts](../../apps/organization-service/src/config/env.validation.spec.ts)
- [apps/organization-service/src/config/env.validation.ts](../../apps/organization-service/src/config/env.validation.ts)
- [apps/organization-service/src/tenants/dto/contract.dto.ts](../../apps/organization-service/src/tenants/dto/contract.dto.ts)
- [apps/organization-service/src/tenants/dto/tenant.dto.ts](../../apps/organization-service/src/tenants/dto/tenant.dto.ts)
- [apps/organization-service/src/tenants/tenant-contracts.controller.ts](../../apps/organization-service/src/tenants/tenant-contracts.controller.ts)
- [apps/organization-service/src/tenants/tenant-contracts.service.ts](../../apps/organization-service/src/tenants/tenant-contracts.service.ts)
- [apps/organization-service/src/tenants/tenant-customers.controller.spec.ts](../../apps/organization-service/src/tenants/tenant-customers.controller.spec.ts)
- [apps/organization-service/src/tenants/tenant-customers.controller.ts](../../apps/organization-service/src/tenants/tenant-customers.controller.ts)
- [apps/organization-service/src/tenants/tenants.controller.ts](../../apps/organization-service/src/tenants/tenants.controller.ts)
- [apps/organization-service/src/tenants/tenants.module.ts](../../apps/organization-service/src/tenants/tenants.module.ts)
- [apps/organization-service/src/tenants/tenants.repository.ts](../../apps/organization-service/src/tenants/tenants.repository.ts)
- [apps/organization-service/src/tenants/tenants.service.ts](../../apps/organization-service/src/tenants/tenants.service.ts)
- [apps/web/src/App.tsx](../../apps/web/src/App.tsx)
- [apps/web/src/api/client.ts](../../apps/web/src/api/client.ts)
- [apps/web/src/auth/session.tsx](../../apps/web/src/auth/session.tsx)
- [apps/web/src/features/notifications/NotificationInbox.tsx](../../apps/web/src/features/notifications/NotificationInbox.tsx)
- [apps/web/src/features/notifications/platform-notifications.ts](../../apps/web/src/features/notifications/platform-notifications.ts)
- [apps/web/src/features/workspace/role-workspace.ts](../../apps/web/src/features/workspace/role-workspace.ts)
- [apps/web/src/routes/AdministrationDashboard.tsx](../../apps/web/src/routes/AdministrationDashboard.tsx)
- [apps/web/src/routes/LiveAdministration.tsx](../../apps/web/src/routes/LiveAdministration.tsx)
- [apps/web/src/routes/TenantContracts.tsx](../../apps/web/src/routes/TenantContracts.tsx)
- [apps/web/src/routes/TenantProvisioning.tsx](../../apps/web/src/routes/TenantProvisioning.tsx)
- [apps/web/src/routes/administration-ui.tsx](../../apps/web/src/routes/administration-ui.tsx)
- [apps/web/src/routes/tenant-contract-data.ts](../../apps/web/src/routes/tenant-contract-data.ts)
- [apps/web/test/helpers/web-tab.mjs](../../apps/web/test/helpers/web-tab.mjs)
- [apps/web/test/live-administration.test.mjs](../../apps/web/test/live-administration.test.mjs)
- [apps/web/test/m3-web.test.mjs](../../apps/web/test/m3-web.test.mjs)
- [apps/web/test/session.test.mjs](../../apps/web/test/session.test.mjs)
- [docs/erd/pbl6-schema-v3.1.sql](../../docs/erd/pbl6-schema-v3.1.sql)
- [docs/user-guide/vendor-administration.md](../../docs/user-guide/vendor-administration.md)
- [scripts/demo/seed.cjs](../../scripts/demo/seed.cjs)
- [apps/asset-service/src/equipment/platform-usage.controller.ts](../../apps/asset-service/src/equipment/platform-usage.controller.ts)
- [apps/identity-service/prisma/migrations/20261211150000_platform_audit/migration.sql](../../apps/identity-service/prisma/migrations/20261211150000_platform_audit/migration.sql)
- [apps/identity-service/src/users/platform-audit.controller.ts](../../apps/identity-service/src/users/platform-audit.controller.ts)
- [apps/identity-service/src/users/platform-usage.controller.spec.ts](../../apps/identity-service/src/users/platform-usage.controller.spec.ts)
- [apps/identity-service/src/users/platform-usage.controller.ts](../../apps/identity-service/src/users/platform-usage.controller.ts)
- [apps/organization-service/prisma/migrations/20261211150000_platform_subscriptions/migration.sql](../../apps/organization-service/prisma/migrations/20261211150000_platform_subscriptions/migration.sql)
- [apps/organization-service/src/tenants/dto/subscription.dto.ts](../../apps/organization-service/src/tenants/dto/subscription.dto.ts)
- [apps/organization-service/src/tenants/platform-usage.service.spec.ts](../../apps/organization-service/src/tenants/platform-usage.service.spec.ts)
- [apps/organization-service/src/tenants/platform-usage.service.ts](../../apps/organization-service/src/tenants/platform-usage.service.ts)
- [apps/organization-service/src/tenants/subscription-terms.spec.ts](../../apps/organization-service/src/tenants/subscription-terms.spec.ts)
- [apps/organization-service/src/tenants/subscription-terms.ts](../../apps/organization-service/src/tenants/subscription-terms.ts)
- [apps/organization-service/src/tenants/subscriptions.controller.ts](../../apps/organization-service/src/tenants/subscriptions.controller.ts)
- [apps/organization-service/src/tenants/subscriptions.service.ts](../../apps/organization-service/src/tenants/subscriptions.service.ts)
- [apps/web/src/api/platform-cache.ts](../../apps/web/src/api/platform-cache.ts)
- [apps/web/src/features/platform/CommercialFields.tsx](../../apps/web/src/features/platform/CommercialFields.tsx)
- [apps/web/src/features/platform/PlatformPages.tsx](../../apps/web/src/features/platform/PlatformPages.tsx)
- [apps/web/src/features/platform/platform-data.ts](../../apps/web/src/features/platform/platform-data.ts)
- [apps/web/src/features/platform/platform.css](../../apps/web/src/features/platform/platform.css)
- [apps/web/test/platform.test.mjs](../../apps/web/test/platform.test.mjs)
- [docs/api/platform-administration.md](../../docs/api/platform-administration.md)
- [docs/decisions/0031-platform-subscriptions-and-audit.md](../../docs/decisions/0031-platform-subscriptions-and-audit.md)
- [docs/reports/platform-admin-handoff.md](../../docs/reports/platform-admin-handoff.md)
- [scripts/demo/platform-subscriptions.cjs](../../scripts/demo/platform-subscriptions.cjs)
- [scripts/test-platform-subscriptions.cjs](../../scripts/test-platform-subscriptions.cjs)
