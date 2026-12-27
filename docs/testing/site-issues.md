# Kiểm thử nhận máy và báo lỗi theo cơ sở

Dùng [hướng dẫn Customer Portal](../user-guide/customer.md) và [ADR 0035](../decisions/0035-site-members-and-customer-receipt.md). Bảng bên dưới là kết quả mong đợi, chưa phải biên bản nghiệm thu.

## Chuẩn bị

Tạo hai cơ sở A và B cùng doanh nghiệp, mỗi nơi có máy và QR riêng. Chuẩn bị Customer Admin, Customer User chưa có quyền cơ sở, một tài khoản doanh nghiệp khác và một tenant khác. Kiểm tra cả giao diện lẫn API bằng phiên tương ứng.

## Kiểm tra thủ công

| Ca | Thao tác | Kết quả cần thấy |
|---|---|---|
| 01 | Nhập DELIVERED có ngày giao và PENDING trống ngày. Thử đảo điều kiện ngày. | Hai dòng hợp lệ lần lượt hoạt động và chờ bàn giao. Hai dòng sai bị báo lỗi. |
| 02 | Site Manager A xác nhận máy PENDING của A hai lần đồng thời. | Một lần kích hoạt, một lịch sử CUSTOMER_RECEIPT_CONFIRMED, một thông báo cho mỗi Admin đang hoạt động đúng doanh nghiệp. Ngày giao theo giờ Việt Nam. |
| 03 | Thử nhận bằng User, quản lý B, Admin khác doanh nghiệp hoặc tenant. | Không thay đổi thiết bị, đăng ký hay bảo hành. |
| 04 | Admin mời Site Manager A từ trang cơ sở. Người nhận kích hoạt qua email. | Chỉ quản lý được A. Không thể tự cấp quyền quản lý B. Không có nút thu hồi phân công riêng. DELETE trả 404. Khi thay quản lý, cả hai tài khoản giữ vai trò, chỉ người mới có phân công tại A. |
| 05 | User chưa có quyền mở QR A rồi đăng nhập. | Hướng dẫn liên hệ quản trị viên. Không tạo quyền, không hiển thị chi tiết máy. Không tải ảnh hoặc gửi báo lỗi được. |
| 06 | Admin cấp quyền tại A cho nhân viên đã kích hoạt. Thử cấp bằng email khác doanh nghiệp. | Chỉ thành viên đúng doanh nghiệp được cấp ACTIVE. QR B chưa cho xem máy. |
| 07 | Dùng QR A, thử thay equipmentId bằng máy B, gửi thiếu token, chọn ảnh sai loại hoặc quá 5 MiB. | Các lần sai bị từ chối. Lần hợp lệ cho phép tối đa ba ảnh JPEG/PNG. |
| 08 | Gửi hợp lệ, kiểm tra thông báo và danh sách. | SITE_PENDING đến quản lý A. Không báo cho quản lý B. Thành viên khác không đọc được nội dung hoặc ảnh. Chưa sinh SR. |
| 09 | Gửi trùng cùng máy khi còn mở. Thử gửi thành công trên ba máy rồi gửi máy thứ tư trong một phút. | Chặn trùng và giới hạn tần suất. |
| 10 | Quản lý A hoặc Admin xác minh báo lỗi tại A. | REJECTED hiện SITE_REJECTED, CLOSED đóng nội bộ, ESCALATED bị từ chối. |
| 11 | Admin và quản lý A cùng gửi báo lỗi SITE_PENDING cho nhà cung cấp. | Cùng mã SR, báo lỗi FORWARDED. |
| 12 | Thử tạo SR, xem bảo trì, trả lời yêu cầu và duyệt dự toán bằng ba vai trò. | User không có quyền. Site Manager chỉ làm tại cơ sở phụ trách. Chỉ Admin duyệt dự toán. |
| 13 | Cấp thêm B cho User rồi thu hồi A khi phiên còn mở. Thử xin lại A. | B còn quyền. A không cho đọc báo lỗi, ảnh hoặc gửi mới. Xin lại không tự mở quyền. |
| 14 | Gửi khi chưa có quản lý rồi phân công quản lý mới. | Báo lỗi đến Admin. Quản lý kế nhiệm xem việc còn mở đúng cơ sở. |
| 15 | Thử biểu mẫu liên hệ công khai nếu được bật. | Không tạo báo lỗi nội bộ hay SR. |

## Kiểm thử tự động

Chuẩn bị môi trường theo [README dự án](../../README.md), chạy migration theo ADR 0035 và cấu hình RabbitMQ cho kiểm thử. Từ gốc dự án chạy trong PowerShell.

~~~powershell
pnpm.cmd --filter web typecheck
pnpm.cmd --filter web test
& ./scripts/test-site-issues-isolated.ps1
~~~

### Đọc kết quả kiểm thử

[Script tích hợp](../../scripts/site-issues-flow.cjs) dùng Gateway và các service thật. Script PowerShell tạo PostgreSQL tạm, cần quyền chạy Docker và RabbitMQ thử nghiệm. Phần tải và đọc ảnh chỉ chạy khi có cấu hình MinIO. Kiểm tra log của từng phần trước khi ghi kết quả.

| Ca | Điều script kiểm tra | Phần cần đối chiếu thêm |
|---|---|---|
| 02–03 | Hai lệnh nhận cùng máy trả về một 200 và một 409 `RECEIPT_UNAVAILABLE`. Kiểm tra một lịch sử, một bảo hành HANDOVER, người nhận, ngày Việt Nam và quyền khác doanh nghiệp hoặc tenant. | Kiểm tra file đầu vào, PURCHASE, FIXED và hiển thị sau khi tải lại. |
| 05, 08, 13 | Kiểm tra User không thể tự cấp quyền, Admin cấp quyền theo email, lọc SITE_PENDING, thu hồi B trong phiên đang mở, giữ A, kiểm tra QR và danh sách rồi cấp lại B. Tên A và B đảo so với ca thủ công. | Kiểm tra camera, ảnh sau thu hồi và người không được nhận thông báo. |
| 11–12 | Admin và Site Manager gửi đồng thời từ SITE_PENDING, chỉ một SR được tạo. Kiểm tra thành viên và quản lý khác cơ sở bị chặn. | Kiểm tra trạng thái sau khi tải lại. |

Chạy riêng các bước dùng camera, hộp thư, thông báo và [demo đầu cuối](../user-guide/end-to-end-demo.md). Ghi từng ca chưa chạy hoặc bị chặn, kể cả khi các bài kiểm thử web đã đạt.

### Kết quả rà ngày 25/12/2026

Đối chiếu trên nhánh `feature/nguyen-model-service-demo` tại `a5f50a9` kèm thay đổi cục bộ. Chưa nghiệm thu đầu cuối. Docker từ chối kết nối trước khi tạo PostgreSQL tạm. Chưa chạy migration, RabbitMQ, MinIO và demo hai cơ sở trong lượt này.

Đã biên dịch auth và event-contracts. TypeScript đạt ở web, Identity, Organization, Asset, Service Request và Notification. Web đạt 344 bài. Jest đạt 119 bài trong các bộ đã chọn, gồm auth 47, event-contracts 34, Asset 9, Notification 4, Work Order 7 và Service Request 18. Có 3 bài event-contracts bị bỏ qua.

Đã đối chiếu 34 thao tác với metadata của controller và kiểm tra 30 phản hồi mẫu theo schema của bốn OpenAPI. Các mẫu gọi trực tiếp controller hoặc service với dữ liệu giả lập, chưa qua Gateway hay DB thật.

| Ca | Kết quả trong lượt rà | Còn phải kiểm tra |
|---|---|---|
| 01 | Chưa nhập Excel. | Nhập đủ bốn tổ hợp trạng thái và ngày. |
| 02 | Mô phỏng đạt ba mốc bảo hành, ghi lịch sử và chặn lần nhận lại. | Chạy hai lệnh đồng thời trên PostgreSQL và kiểm tra ngày ở giao diện. |
| 03 | Mô phỏng từ chối tenant khác khi xác nhận. | Kiểm tra quyền qua Gateway và đối chiếu dữ liệu sau từng lần bị từ chối. |
| 04 | Đã kiểm tra cấu trúc phản hồi danh sách quản lý và phân công. | Gửi lời mời, kích hoạt và kiểm tra phạm vi quản lý. |
| 05 | Mô phỏng QR trả về đúng hai trường với NONE và PENDING. | Quét bằng camera khi chưa có quyền, kiểm tra hướng dẫn liên hệ quản trị viên. |
| 06 | Mô phỏng QR có quyền ACTIVE hiển thị đúng thiết bị. | Cấp bằng email và kiểm tra cơ sở còn lại. |
| 07 | Đã đối chiếu quy tắc DTO và tải ảnh. | Kiểm tra các lần tải và gửi qua Gateway với MinIO. |
| 08 | Mô phỏng đạt lọc SITE_PENDING và khoảng ngày Việt Nam. | Kiểm tra RabbitMQ, người nhận và quyền xem ảnh. |
| 09 | Đã đối chiếu giới hạn và mã 409 trong controller. | Xác minh báo trùng và giới hạn một phút trên DB. |
| 10 | Kiểm tra SITE_REJECTED và CLOSED_INTERNAL. | Đối chiếu dữ liệu và sự kiện. |
| 11 | Cho gửi trực tiếp từ SITE_PENDING. | Hai lệnh đồng thời chỉ tạo một SR. |
| 12 | Đã đối chiếu quyền tạo SR với catalog. | Gọi API bằng đủ ba vai trò. |
| 13 | Mô phỏng QR ẩn thông tin và danh sách bỏ máy tại cơ sở REVOKED. | Thu hồi khi phiên còn mở, kiểm tra cơ sở còn lại và truy cập ảnh. |
| 14 | Đã đối chiếu điều kiện có quản lý và phạm vi báo lỗi đang mở. | Thay quản lý thật, kiểm tra thông báo và việc tồn. |
| 15 | Chưa chạy biểu mẫu liên hệ công khai. | Gửi thử nếu bật và kiểm tra không phát sinh báo lỗi hoặc SR. |
