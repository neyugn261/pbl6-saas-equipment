# 0035 — Thành viên cơ sở, báo lỗi QR và xác nhận nhận thiết bị

## Phạm vi

Customer Site thuộc doanh nghiệp khách hàng, khác với Branch của nhà cung cấp.
Organization giữ một quan hệ doanh nghiệp cho mỗi tài khoản. Bảng customer_site_members cho phép
tài khoản đó tham gia nhiều cơ sở. Khi nâng cấp, chỉ các liên kết MEMBER đã gán cơ sở rõ ràng
và còn hiệu lực được chuyển sang ACTIVE. Tài khoản chỉ gắn với doanh nghiệp không tự có quyền tại mọi cơ sở.
Tài khoản cũ chưa có tên trong Organization hiển thị mã rút gọn cho đến khi quản lý cấp lại bằng email.

## Customer Portal trên điện thoại và máy tính

1. Customer Admin mời tài khoản nhân viên bằng luồng hiện có. Chọn cơ sở khi tạo nhân viên để cấp quyền ngay.
2. Site Manager hoặc Customer Admin có thể thêm tài khoản CUSTOMER_USER đã kích hoạt của cùng doanh nghiệp bằng email.
   Nhân viên cũng có thể đăng nhập sau khi quét QR và xin tham gia. Mỗi cặp tài khoản và cơ sở chỉ có một dòng.
   PENDING có thể được duyệt hoặc từ chối. ACTIVE có thể bị thu hồi. Yêu cầu lặp không mở lại quyền đã thu hồi.
3. Khi quét, tải ảnh và gửi, backend xác thực phạm vi theo tài khoản và cơ sở hiện tại của thiết bị.
   Chỉ người có quyền ACTIVE mới gửi được. Nếu chưa phân công Site Manager, giao diện hướng dẫn liên hệ quản trị.
   Chặn báo lỗi đang mở của cùng người cho cùng máy. Tối đa 3 báo lỗi thành công mỗi phút mỗi tài khoản thành viên.
4. Báo lỗi SITE_PENDING thông báo cho Site Manager đúng cơ sở. Quản lý ghi chú và chọn REJECTED,
   CLOSED hoặc ESCALATED. Chỉ khi chuyển cấp thì Customer Admin mới được chuyển báo lỗi này thành Service Request.
   Tài khoản thành viên chỉ xem báo lỗi của mình trong cơ sở đang có quyền. Quản lý kế nhiệm xem việc còn mở.
   Báo lỗi do Site Manager tạo vẫn chuyển thẳng cho Customer Admin. Chỉ Customer Admin tạo Service Request phía khách hàng.
5. Trang QR công khai nếu nhà cung cấp đã bật vẫn có biểu mẫu liên hệ riêng. Biểu mẫu đó không tạo Issue Report hay Service Request.
   Ứng dụng Flutter phục vụ kỹ thuật viên. Camera điện thoại mở đường dẫn web trên tem.

## Các API qua Gateway

| Phương thức | Đường dẫn | Dữ liệu |
|---|---|---|
| GET | /api/organization/site-members/company | Tên doanh nghiệp của thành viên hoặc quản lý |
| GET | /api/organization/site-members/self | Cơ sở và trạng thái của thành viên |
| POST | /api/organization/site-members/:site/join | Xin tham gia |
| POST | /api/organization/site-members/:site/add | email của tài khoản đang hoạt động |
| GET | /api/organization/site-members/:site | Danh sách cho quản lý |
| POST | /api/organization/site-members/:site/:id/decision | status = ACTIVE, REJECTED hoặc REVOKED |
| GET | /api/assets/qr/member/:token | Nếu chưa được duyệt, chỉ trả về mã cơ sở và trạng thái |
| GET | /api/assets/qr/member/equipment/list | Thiết bị của các cơ sở được cấp quyền |
| POST | /api/service-requests/issue-reports/attachments | multipart gồm file và qrToken cho thành viên |
| POST | /api/service-requests/issue-reports | equipmentId, title, description, photoIds tùy chọn, qrToken bắt buộc cho thành viên |
| POST | /api/service-requests/issue-reports/:id/triage | decision và reviewNote |
| POST | /api/assets/equipment/:id/confirm-receipt | Không nhận ngày hoặc tài khoản từ client |

## Bàn giao

Giữ nguyên luồng yêu cầu bàn giao riêng và lịch sử. Dòng DELIVERED hợp lệ có ngày giao được xử lý theo luồng nhập Excel.
Dòng PENDING để trống ngày giao. Cờ pendingReceipt chỉ áp dụng cho hồ sơ Excel đủ điều kiện,
không suy luận từ OUT_OF_SERVICE đơn lẻ. Customer Admin kiểm tra máy, serial và địa điểm rồi xác nhận.
Server khóa thiết bị, kiểm tra tenant, customer và hồ sơ, lấy ngày Việt Nam khi xác nhận, lưu người và thời gian,
chuyển đăng ký sang COMPLETED, máy sang ACTIVE và ghi lịch sử CUSTOMER_RECEIPT_CONFIRMED trong cùng transaction.
Bảo hành theo HANDOVER dùng ngày xác nhận, PURCHASE và FIXED vẫn theo cam kết. Không tạo lại bảo hành nếu bấm lặp.

## Triển khai và kiểm thử

Chạy db:migrate cho identity-service, organization-service và service-request-service trước khi khởi động bản mới.
Build lại packages/auth và packages/event-contracts. Cập nhật Notification trước khi phát sự kiện có displayStatus
SITE_PENDING hoặc SITE_REJECTED. Dùng scripts/test-site-issues-isolated.ps1 với DB tạm và RabbitMQ để kiểm thử.
