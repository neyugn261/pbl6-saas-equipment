# Dữ liệu khách hàng và cơ sở sau ERD v3.1

Phạm vi theo [ADR 0003](../decisions/0003-customer-scope.md) và [ADR 0035](../decisions/0035-site-members-and-customer-receipt.md). Mỗi service chỉ truy cập database của chính mình. ID liên service là tham chiếu logic được kiểm tra qua API hoặc sự kiện.

| Service | Dữ liệu và ràng buộc | Migration bổ sung |
|---|---|---|
| Identity | Vai trò CUSTOMER_ADMIN, CUSTOMER_SITE_MANAGER hoặc CUSTOMER_USER. Quản lý cơ sở dùng tài khoản riêng. | [Vai trò](../../apps/identity-service/prisma/migrations/20261225010000_customer_site_roles/migration.sql) |
| Organization | customer_user_memberships liên kết tài khoản với doanh nghiệp. Một membership có nhiều customer_site_members, mỗi cặp membershipId và customerSiteId là duy nhất. | [Thành viên](../../apps/organization-service/prisma/migrations/20261225010000_site_members/migration.sql) · [Chuyển dữ liệu](../../apps/organization-service/prisma/migrations/20261225010100_backfill_site_members/migration.sql) |
| Asset | Thiết bị thuộc customer và customer site. pendingReceipt là cờ trả về từ hồ sơ đủ điều kiện. Ngày nhận và người xác nhận được lưu khi kích hoạt. | [Schema](../../apps/asset-service/prisma/schema.prisma) |
| Service Request | customer_issue_reports lưu siteReview, siteReviewedBy và một ghi chú kết quả duy nhất (reviewNote). Báo lỗi có thể kết thúc nội bộ mà không có Service Request. | [Xử lý tại cơ sở](../../apps/service-request-service/prisma/migrations/20261226000100_retire_issue_escalation/migration.sql) |

Chỉ MEMBER đang hoạt động có cơ sở chỉ định rõ mới được chuyển thành thành viên ACTIVE khi nâng cấp. REVOKED là quyền đã thu hồi. PENDING và REJECTED chỉ còn trong dữ liệu cũ và không cấp quyền. QR không tạo hoặc khôi phục quyền. Đối chiếu [trạng thái báo lỗi](../architecture/state-machines.md) khi truy vấn hoặc hiển thị báo lỗi.
