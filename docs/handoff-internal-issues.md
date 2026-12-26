# Bàn giao Báo lỗi nội bộ — 26/12/2026

Đã sửa code và chạy kiểm thử tự động. Chưa nạp dữ liệu vào PostgreSQL và chưa kiểm tra giao diện trên trình duyệt. Không cần thay đổi schema cho phần báo lỗi.

## Phần đã làm

- `scripts/demo/seed.cjs` gọi `scripts/demo/internal-issues.cjs` để tạo 8 báo lỗi cho An Phúc HCM và Đà Nẵng. Mã BL dùng bộ đếm của tenant. Seed bỏ qua ID đã tồn tại để giữ quyết định xử lý của người dùng. Ba báo lỗi liên kết yêu cầu hỗ trợ có sẵn.
- `apps/web/src/routes/SiteIssues.tsx` và `site-issues.css` hiển thị trực tiếp Từ ngày và Đến ngày, cùng hàng với các trường khác khi đủ rộng. Quản lý cơ sở không có bộ lọc cơ sở.
- `apps/web/src/routes/issue-states.ts` và `apps/web/src/features/workspace/CustomerDashboard.tsx` phân biệt người đang xử lý và trạng thái chờ khách xác nhận.
- `apps/service-request-service/src/service-requests/issues.controller.ts` và `docs/api/service-request.yaml` tách bộ lọc AWAITING_CONFIRMATION (RESOLVED) khỏi COMPLETED (CLOSED). Phản hồi RESOLVED vẫn dùng displayStatus COMPLETED kèm awaitingConfirmation=true. Đã đóng nội bộ bao gồm cả báo lỗi được chuyển lên rồi đóng, loại riêng các báo lỗi cơ sở từ chối.

## Dữ liệu dự kiến khi seed mới

| Thiết bị hoặc yêu cầu gốc | Trạng thái dự kiến |
| --- | --- |
| SA-LO-001 | 1 chờ quản lý xác minh, 1 cơ sở từ chối |
| SA-LO-002 | 1 chờ CusAdmin xử lý sau xác minh, 1 đã đóng nội bộ |
| SA-LO-003 | 1 do quản lý lập trực tiếp, chờ CusAdmin xử lý |
| DEMO-HCM-NEW | Đã chuyển nhà cung cấp |
| DEMO-DN-ESTIMATE | Nhà cung cấp đang xử lý |
| DEMO-HCM-CLOSED | Đã hoàn thành |

Hai bộ lọc Chờ khách xác nhận và Yêu cầu bị từ chối hoặc hủy chưa có mẫu riêng. Trạng thái của ba yêu cầu liên kết phụ thuộc dữ liệu thực tế. Nếu thiếu thiết bị hoặc quản lý đang hoạt động tại đúng cơ sở, seed thường bỏ qua mẫu tương ứng, chế độ strict báo lỗi.

## Kiểm tra và việc tiếp theo

- Đã qua 10 test demo (guards và internal-issues), 4 test web (issue-images và member-qr), 2 test backend (issues.controller.spec.ts). TypeScript web và service-request-service trả mã 0. Test seed dùng database giả lập.
- PostgreSQL cổng 5432 không phản hồi và Docker Desktop từ chối quyền truy cập trong phiên làm việc. Khi có môi trường demo, kiểm tra Docker và chạy `pnpm demo:seed` tại thư mục gốc. Tránh reset dữ liệu. Kiểm tra các migration đang chờ trước khi chạy vì nhánh còn thay đổi từ công việc gỡ phiếu bàn giao.
- Đăng nhập customer.admin@demo.local, vào Dịch vụ & bảo trì → Báo lỗi nội bộ. Kiểm tra 8 mẫu, 2 báo lỗi chờ CusAdmin, lọc theo từng cơ sở và ngày gửi theo giờ Việt Nam. Kiểm tra bố cục màn hình hẹp và nút Đặt lại.
- Đăng nhập manager.hcm@demo.local để thử xác minh. Chạy lại seed và kiểm tra quyết định đã lưu. Thử chuyển yêu cầu từ RESOLVED sang CLOSED để kiểm tra hai bộ lọc độc lập.
- Chưa commit. Thư mục làm việc có các thay đổi khác từ trước, cần xem diff khi chọn file để commit.
