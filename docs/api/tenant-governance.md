# Tenant Admin · Giám sát và bàn giao

Các đường dẫn dưới đây là đường dẫn tại service. Gateway giữ các tiền tố hiện có. Organization chuyển tiếp access token theo ADR 0004. Mọi truy vấn dùng tenant của principal. Các API quản trị mới yêu cầu Tenant Admin. Không dùng dữ liệu giữa các database qua SQL.

## Maintenance

- GET /maintenance-plans hỗ trợ dueDays = 7, 15 hoặc 30. Khoảng ngày bắt đầu từ hôm nay theo giờ Việt Nam, gồm hôm nay và kết thúc trước ngày thứ N tiếp theo. Chỉ lọc lịch tiếp theo còn hiệu lực của kế hoạch ACTIVE. Không đại diện cho ngày hẹn kỹ thuật viên.
- completedVisits đếm task COMPLETED của từng kế hoạch. visitLimit lấy maxOccurrences hoặc số kỳ ghi trên cam kết nếu có. Không tự suy ra cam kết từ số tháng. Nhiều kế hoạch trên một máy được hiển thị riêng.
- GET /maintenance-tasks?failedChecks=true lọc task COMPLETED có checklist lưu trong completionSummary với ít nhất một kết quả FAILED.
- GET /maintenance-summary trả onTimeVisits và timedVisits. Ngày hoàn thành theo UTC+7 không sau ngày dự kiến. Mẫu số chỉ gồm kỳ hoàn thành có thời gian, không đo tỷ lệ hoàn thành tất cả nghĩa vụ đến hạn.

## Organization

- GET /branches/:id/impact tổng hợp số yêu cầu, lệnh mở, kế hoạch còn trách nhiệm, dòng tồn kho, đề xuất chờ duyệt, máy có chỉ định riêng chưa nghỉ sử dụng, địa điểm mặc định và phân công. Trả tối đa 50 mã máy kèm tổng. Nguồn GET /tenant-review/branch/:id của Inventory và cùng hậu tố tại /work-orders, /service-requests, /maintenance-plans, /equipment ở các service tương ứng.
- PATCH chuyển ACTIVE sang INACTIVE và DELETE xóa mềm đều kiểm tra lại các phụ thuộc tại server. Từ chối nếu có trách nhiệm hoặc dịch vụ phụ thuộc không trả được kết quả. Không có khóa phân tán, dữ liệu có thể thay đổi giữa lúc kiểm tra và ghi.
- POST /branches/:id/transfer/:target chuyển tất cả địa điểm chưa xóa đang dùng chi nhánh mặc định này sang chi nhánh ACTIVE khác cùng tenant. Ghi lịch sử, tăng routingVersion, đưa sự kiện vào outbox cùng transaction. Không thay đổi chi nhánh bán, chỉ định riêng, tồn kho, nhân viên hoặc hồ sơ dịch vụ đang xử lý.
- GET /branches/review/staff tổng hợp tài khoản nhân viên và các phân công tại chi nhánh đang hoạt động. GET /branches/review/staff/:id truy vấn Work Order và Inventory qua hậu tố /tenant-review/staff/:id. Lịch sắp tới là tập con của lệnh đang phụ trách. Các dòng WorkOrderPart lấy theo custodianUserId và trừ đã trả, mất, đã xác nhận dùng. Không cộng số lượng khác đơn vị.
- Khi đổi hoặc gỡ chi nhánh chính, lệnh mở và vật tư chưa đối soát chặn thao tác. Vẫn cho khóa khẩn cấp. Danh sách đã khóa là truy vấn động theo tài khoản, không sinh phiếu mới.
### Nhật ký hoạt động

GET /branches/review/events và /branches/review/events/:userId trả items, total, options, missing, asOf. Tham số from, to bắt buộc dạng YYYY-MM-DD, tính cả hai ngày theo giờ Việt Nam, tối đa 93 ngày. Lọc thêm bằng q, actorId, branchId, group (staff, branch, equipment, policy, stock, subscription), action. userId giới hạn đối tượng nhân viên. actorId lọc người thao tác. Các trang tiếp theo và Excel dùng lại asOf. Mỗi trang tối đa 100 dòng. asOf giới hạn thời điểm sự kiện, không khóa dữ liệu lịch sử.

Organization đọc các luồng theo từng trang trong khoảng ngày, tổng hợp theo thời gian giảm dần rồi ID, phân trang sau khi lọc. Các nguồn gồm Identity /roles/tenant-events, Inventory /tenant-review/{events,decisions,adjustments}, Asset /equipment/tenant-review/{events,models,names}, Maintenance /maintenance-plans/tenant-review/events và các hành động cho phép tại Organization. Không truyền nguyên snapshot hợp đồng hoặc giá vốn. Tên tham chiếu có thể là tên hiện tại. Chi nhánh chỉ lọc theo liên kết ghi nhận được. Nếu thiếu nguồn thì tổng là tạm tính và giao diện không xuất Excel.

## Identity

GET /roles bổ sung danh sách quyền của vai trò. POST /users/staff-invitations/:id/resend chỉ cho nhân viên đang chờ kích hoạt, loại trừ Tenant Admin. Cần cấu hình gửi thư kích hoạt. Giới hạn 60 giây, vô hiệu hóa liên kết cũ và xếp hàng gửi liên kết mới trong cùng giao dịch. API trả queued, không đảm bảo SMTP đã giao thư. Quy tắc bảo vệ quản trị viên cuối cùng giữ nguyên.
