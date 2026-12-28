# 0035 — Thành viên cơ sở, báo lỗi QR và xác nhận nhận thiết bị

## Phạm vi

Customer Site thuộc doanh nghiệp khách hàng, khác với Branch của nhà cung cấp.
Organization giữ một quan hệ doanh nghiệp cho mỗi tài khoản. Bảng customer_site_members cho phép
tài khoản đó tham gia nhiều cơ sở. Khi nâng cấp, chỉ các liên kết MEMBER đã gán cơ sở rõ ràng
và còn hiệu lực được chuyển sang ACTIVE. Tài khoản chỉ gắn với doanh nghiệp không tự có quyền tại mọi cơ sở.
Organization xác định thành viên và quản lý theo cơ sở. Identity cung cấp tên, email, vai trò và trạng thái của các tài khoản trong phạm vi đó.

## Cập nhật luồng QR hiện hành

Từ phiên bản hiện hành, người quét QR có thể là bất kỳ ai phát hiện sự cố và
không cần tài khoản trong hệ thống. `CUSTOMER_USER` không còn được cấp mới,
không còn tài khoản trong seed demo và không còn trang làm việc riêng trên web.
Customer Admin và Customer Site Manager là hai vai trò khách hàng xử lý báo lỗi
sau khi xác minh. Định nghĩa role và API thành viên cũ vẫn được giữ để đọc dữ
liệu lịch sử và bảo đảm tương thích migration, nhưng không được dùng cho luồng
mới.

QR công khai trả về biểu mẫu có chữ ký, hết hạn sau 15 phút. Mỗi biểu mẫu chỉ
được gửi một lần, giới hạn 30 lần đọc và 5 lần gửi mỗi phút theo cặp QR/IP.
Mô tả bắt buộc dài 10–4.000 ký tự. Báo lỗi đang mở có cùng mô tả đã chuẩn hóa
trên cùng thiết bị sẽ bị từ chối. Biểu mẫu tạo bản ghi chờ xác minh, không tạo
Service Request hoặc Work Order trực tiếp. CAPTCHA, OTP, nhận diện thiết bị,
Redis throttling và tải ảnh ẩn danh nằm ngoài phạm vi PBL6.

## Customer Portal trên điện thoại và máy tính

1. Mỗi cơ sở có tối đa một quản lý đang được phân công. Customer Admin xem nhân sự theo cơ sở trong toàn doanh nghiệp. Site Manager chỉ xem nhân sự tại cơ sở được giao. Customer Admin có thể mời tài khoản mới thay quản lý trong Nhân sự. Không hỗ trợ thu hồi riêng phân công tại cơ sở đang hoạt động. Khi thay người, cả hai tài khoản đều giữ vai trò CUSTOMER_SITE_MANAGER. Quyền tại cơ sở chỉ áp dụng cho người có phân công ACTIVE. Identity kiểm tra mã người cũ và phiên bản phân công trước khi mời. Organization kiểm tra lại cả hai khi thay phân công trong một giao dịch. Người cũ mất quyền ngay khi giao dịch thành công, không chờ kích hoạt tài khoản mới. Thử lại cùng provisionKey chỉ đọc trạng thái phân công.
   Việc mời nhân viên theo cơ sở chỉ còn áp dụng cho dữ liệu lịch sử. Không cấp mới CUSTOMER_USER và không dùng thành viên cơ sở để nhận báo lỗi.
2. Mỗi cơ sở có tối đa một Customer Site Manager đang được phân công. Customer Admin thay người quản lý trực tiếp trong Nhân sự; không có thao tác thu hồi riêng để tạo cơ sở không có người phụ trách.
   Quan hệ CUSTOMER_USER cũ chỉ được giữ để đọc dữ liệu lịch sử và migration.
3. Khi quét QR công khai, backend xác thực chữ ký biểu mẫu, thời hạn và giới hạn theo QR/IP. Người gửi không cần đăng nhập, không tải ảnh ẩn danh và không tạo Service Request trực tiếp.
   Hệ thống từ chối mô tả trùng với báo lỗi đang mở của cùng thiết bị.
4. Hai vai trò khách hàng được gửi báo lỗi sau khi xác minh. Báo lỗi QR mới ở trạng thái chờ xác minh. Customer Site Manager hoặc Customer Admin chọn REJECTED, CLOSED hoặc gửi yêu cầu trực tiếp bằng forward.
   Bỏ quyết định chuyển cấp. Chuẩn hóa ESCALATED thành null, bỏ site_note, giữ người xác minh để bảo toàn phạm vi đọc, kết quả cuối trong review_note và liên kết yêu cầu dịch vụ. Khi forward từ WAITING, lưu người xác minh và bỏ trạng thái chờ trong cùng giao dịch tạo yêu cầu. Hai lệnh đồng thời chỉ tạo một yêu cầu.
   Customer Admin xem toàn doanh nghiệp, còn Customer Site Manager chỉ xem cơ sở được giao.
   Site Manager và Customer Admin tạo yêu cầu trực tiếp, bổ sung thông tin và theo dõi bảo trì. Chỉ Customer Admin phản hồi dự toán. Customer Admin chọn cơ sở trên bàn Quản lý cơ sở và giữ nguyên danh tính. Backend kiểm tra phân công Site Manager và giới hạn yêu cầu theo cơ sở hiện tại của thiết bị qua Asset Service.
5. Trang QR công khai nếu nhà cung cấp đã bật có biểu mẫu liên hệ riêng. Biểu mẫu tạo bản ghi `PublicQrInquiry` chờ xác minh, không tạo Issue Report hay Service Request.
   Ứng dụng Flutter phục vụ kỹ thuật viên. Camera điện thoại mở đường dẫn web trên tem.

## Nhu cầu hỗ trợ khi tạo Service Request

Customer Admin và Site Manager tạo trực tiếp hoặc chuyển báo lỗi thành Service Request `REPAIR`. Bảo trì được tạo và theo dõi qua Maintenance Plan và Maintenance Task định kỳ.

| Nhu cầu | Giá trị gửi | Cách xử lý |
|---|---|---|
| Báo sự cố / Sửa chữa | `REPAIR` | Mặc định trên portal. Áp dụng cả khi chưa biết nguyên nhân hoặc máy còn bảo hành. Quản lý tiếp nhận, kiểm tra thời hạn và điều phối lệnh sửa chữa theo [ADR 0034](0034-onsite-service.md). Kỹ thuật viên chẩn đoán trước khi xác định phạm vi bảo hành và chi phí. |

API trả HTTP 400 nếu gửi loại khác `REPAIR` khi tạo yêu cầu khách hàng. Bảo hành được đánh giá theo chính sách và chẩn đoán. Khảo sát độc lập vẫn là lựa chọn nghiệp vụ của nhà cung cấp khi đủ điều kiện. Giữ nguyên lịch sử sửa chữa, bảo hành và khảo sát. Không thay đổi loại Work Order bảo trì định kỳ.

Biểu mẫu bỏ qua bản nháp bảo trì cũ để tránh gửi nhầm thành yêu cầu sửa chữa. Khi nâng cấp, Service Request xóa hồ sơ bảo trì ngoài lịch và dữ liệu phụ thuộc trong cùng cơ sở dữ liệu. Báo lỗi gốc và ảnh được giữ lại để xác minh lại. Nếu có lệnh hoặc tệp liên quan, cần đối soát với dịch vụ sở hữu trước khi xóa. Work Order chỉ nhận lệnh bảo trì có nguồn là kỳ bảo trì.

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
| POST | /api/service-requests/issue-reports/attachments | multipart gồm file, kèm qrToken cho thành viên hoặc equipmentId cho Admin |
| POST | /api/service-requests/issue-reports | equipmentId, title, description, photoIds tùy chọn, qrToken bắt buộc cho thành viên |
| POST | /api/service-requests/issue-reports/:id/triage | decision là CLOSED hoặc REJECTED, kèm reviewNote |
| POST | /api/service-requests/issue-reports/:id/forward | Tạo yêu cầu từ SITE_PENDING hoặc PENDING, trả lại liên kết nếu gửi lặp |
| POST | /api/assets/equipment/:id/confirm-receipt | Không nhận ngày hoặc tài khoản từ client |

## Bàn giao

Từ 26/12/2026, bỏ luồng phiếu bàn giao riêng ở cả hai phía. Giữ ngày giao và lịch sử trên thiết bị. Dòng DELIVERED hợp lệ có ngày giao được xử lý theo luồng nhập Excel.
Dòng PENDING để trống ngày giao. Cờ pendingReceipt chỉ áp dụng cho hồ sơ Excel đủ điều kiện,
không suy luận từ OUT_OF_SERVICE đơn lẻ. Customer Admin hoặc Site Manager đúng cơ sở kiểm tra máy, serial và địa điểm rồi xác nhận. Khi Site Manager thực hiện, Asset ghi EquipmentReceiptConfirmed.v1 vào outbox cùng giao dịch để thông báo Customer Admin đang hoạt động của doanh nghiệp.
Server khóa thiết bị, kiểm tra tenant, customer và hồ sơ, lấy ngày Việt Nam khi xác nhận, lưu người và thời gian,
chuyển đăng ký sang COMPLETED, máy sang ACTIVE và ghi lịch sử CUSTOMER_RECEIPT_CONFIRMED trong cùng transaction.
Bảo hành theo HANDOVER dùng ngày xác nhận, PURCHASE và FIXED vẫn theo cam kết. Không tạo lại bảo hành nếu bấm lặp.

## Triển khai và kiểm thử

Chạy db:migrate cho identity-service, organization-service và service-request-service trước khi khởi động bản mới.
Build lại packages/auth và packages/event-contracts. Cập nhật Notification trước khi phát sự kiện có displayStatus
SITE_PENDING hoặc SITE_REJECTED. Dùng scripts/test-site-issues-isolated.ps1 với DB tạm và RabbitMQ để kiểm thử.
