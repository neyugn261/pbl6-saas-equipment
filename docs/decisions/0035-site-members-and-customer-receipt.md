# 0035 — Thành viên cơ sở, báo lỗi QR và xác nhận nhận thiết bị

## Phạm vi

Customer Site thuộc doanh nghiệp khách hàng, khác với Branch của nhà cung cấp.
Organization giữ một quan hệ doanh nghiệp cho mỗi tài khoản. Bảng customer_site_members cho phép
tài khoản đó tham gia nhiều cơ sở. Khi nâng cấp, chỉ các liên kết MEMBER đã gán cơ sở rõ ràng
và còn hiệu lực được chuyển sang ACTIVE. Tài khoản chỉ gắn với doanh nghiệp không tự có quyền tại mọi cơ sở.
Organization xác định thành viên và quản lý theo cơ sở. Identity cung cấp tên, email, vai trò và trạng thái của các tài khoản trong phạm vi đó.

## Customer Portal trên điện thoại và máy tính

1. Mỗi cơ sở có tối đa một quản lý đang được phân công. Customer Admin xem nhân sự theo cơ sở trong toàn doanh nghiệp. Site Manager chỉ xem nhân sự tại cơ sở được giao.
   Cả hai được mời nhân viên. Organization kiểm tra cơ sở, Identity chỉ tạo CUSTOMER_USER và gửi lời mời kích hoạt. Organization liên kết nhân viên với doanh nghiệp và cơ sở. Quản lý không có quyền đổi vai trò hay khóa tài khoản toàn doanh nghiệp.
2. Site Manager hoặc Customer Admin có thể thêm tài khoản CUSTOMER_USER đã kích hoạt của cùng doanh nghiệp bằng email.
   Mỗi cặp tài khoản và cơ sở chỉ có một dòng. Cấp quyền tạo hoặc cập nhật thành ACTIVE, thu hồi chuyển thành REVOKED.
   QR chỉ nhận diện thiết bị. Người chưa có quyền liên hệ quản lý cơ sở hoặc Customer Admin. Dữ liệu PENDING và REJECTED cũ được giữ lại, không cấp quyền và không chặn ngừng cơ sở.
3. Khi quét, tải ảnh và gửi, backend xác thực phạm vi theo tài khoản và cơ sở hiện tại của thiết bị.
   Chỉ người có quyền ACTIVE mới gửi được. Nếu chưa phân công Site Manager, báo lỗi đi thẳng tới Customer Admin.
   Chặn báo lỗi đang mở của cùng người cho cùng máy. Tối đa 3 báo lỗi thành công mỗi phút mỗi tài khoản thành viên.
4. Báo lỗi SITE_PENDING thông báo cho Site Manager đúng cơ sở. Quản lý ghi chú và chọn REJECTED,
   CLOSED hoặc ESCALATED. Chỉ khi chuyển cấp thì Customer Admin mới được chuyển báo lỗi này thành Service Request.
   Tài khoản thành viên chỉ xem báo lỗi của mình trong cơ sở đang có quyền. Quản lý kế nhiệm xem việc còn mở.
   Báo lỗi do Site Manager tạo vẫn chuyển thẳng cho Customer Admin. Chỉ Customer Admin tạo Service Request phía khách hàng.
5. Trang QR công khai nếu nhà cung cấp đã bật vẫn có biểu mẫu liên hệ riêng. Biểu mẫu đó không tạo Issue Report hay Service Request.
   Ứng dụng Flutter phục vụ kỹ thuật viên. Camera điện thoại mở đường dẫn web trên tem.

## Nhu cầu hỗ trợ khi tạo Service Request

Từ 25/12/2026, Customer Admin chọn đúng một nhu cầu khi tạo trực tiếp, tạo từ thiết bị quét QR sau đăng nhập hoặc chuyển báo lỗi đủ điều kiện. Hai API tạo mới và chuyển báo lỗi kiểm tra cùng danh sách giá trị.

| Nhu cầu | Giá trị gửi | Cách xử lý |
|---|---|---|
| Báo sự cố / Sửa chữa | `REPAIR` | Mặc định trên portal. Áp dụng cả khi chưa biết nguyên nhân hoặc máy còn bảo hành. Quản lý tiếp nhận, kiểm tra thời hạn và điều phối lệnh sửa chữa theo [ADR 0034](0034-onsite-service.md). Kỹ thuật viên chẩn đoán trước khi xác định phạm vi bảo hành và chi phí. |
| Bảo trì theo yêu cầu | `MAINTENANCE` | Vệ sinh, kiểm tra hoặc bảo dưỡng ngoài lịch. Xử lý theo quy trình độc lập. Tạo yêu cầu không tự tạo hay thay đổi Maintenance Plan hoặc Maintenance Task. |

API trả HTTP 400 nếu gửi `WARRANTY`, `INSPECTION` hoặc loại khác ngoài hai giá trị trên. Bảo hành được đánh giá theo chính sách và chẩn đoán. Khảo sát độc lập vẫn là lựa chọn nghiệp vụ của nhà cung cấp khi đủ điều kiện. Giữ nguyên phân loại và lịch sử hồ sơ đã tạo, kể cả các ca bảo hành và khảo sát cũ. Không thay đổi loại Work Order.

Bản nháp cũ có loại không còn được phép sẽ hiển thị **Báo sự cố / Sửa chữa** kèm nhắc kiểm tra lại. Khách hàng có thể đổi nhu cầu trước khi gửi.

## Các API qua Gateway

| Phương thức | Đường dẫn | Dữ liệu |
|---|---|---|
| GET | /api/organization/site-members/company | Tên doanh nghiệp của thành viên hoặc quản lý |
| GET | /api/organization/site-members/self | Cơ sở và trạng thái của thành viên |
| POST | /api/organization/site-members/:site/add | email của tài khoản đang hoạt động |
| GET | /api/organization/site-members/:site | Danh sách cho quản lý |
| POST | /api/organization/site-members/:site/:id/decision | Thu hồi quyền, status = REVOKED |
| GET | /api/assets/qr/member/:token | Nếu chưa được cấp quyền, chỉ trả về mã cơ sở và trạng thái |
| GET | /api/assets/qr/member/equipment/list | Thiết bị của các cơ sở được cấp quyền |
| POST | /api/service-requests/issue-reports/attachments | multipart gồm file và qrToken cho thành viên |
| POST | /api/service-requests/issue-reports | equipmentId, title, description, photoIds tùy chọn, qrToken bắt buộc cho thành viên |
| POST | /api/service-requests/issue-reports/:id/triage | decision và reviewNote |
| POST | /api/assets/equipment/:id/confirm-receipt | Không nhận ngày hoặc tài khoản từ client |

## Bàn giao

Từ 26/12/2026, bỏ luồng phiếu bàn giao riêng ở cả hai phía. Giữ ngày giao và lịch sử trên thiết bị. Dòng DELIVERED hợp lệ có ngày giao được xử lý theo luồng nhập Excel.
Dòng PENDING để trống ngày giao. Cờ pendingReceipt chỉ áp dụng cho hồ sơ Excel đủ điều kiện,
không suy luận từ OUT_OF_SERVICE đơn lẻ. Customer Admin kiểm tra máy, serial và địa điểm rồi xác nhận.
Server khóa thiết bị, kiểm tra tenant, customer và hồ sơ, lấy ngày Việt Nam khi xác nhận, lưu người và thời gian,
chuyển đăng ký sang COMPLETED, máy sang ACTIVE và ghi lịch sử CUSTOMER_RECEIPT_CONFIRMED trong cùng transaction.
Bảo hành theo HANDOVER dùng ngày xác nhận, PURCHASE và FIXED vẫn theo cam kết. Không tạo lại bảo hành nếu bấm lặp.

## Triển khai và kiểm thử

Chạy db:migrate cho identity-service, organization-service và service-request-service trước khi khởi động bản mới.
Build lại packages/auth và packages/event-contracts. Cập nhật Notification trước khi phát sự kiện có displayStatus
SITE_PENDING hoặc SITE_REJECTED. Dùng scripts/test-site-issues-isolated.ps1 với DB tạm và RabbitMQ để kiểm thử.
