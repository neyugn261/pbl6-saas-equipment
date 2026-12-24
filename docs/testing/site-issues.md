# Kiểm thử quản lý cơ sở và báo lỗi nội bộ

Nhánh feathuy · 14/12/2026 · Customer Portal. Mục tiêu chính là chứng minh chỉ khi Customer Admin xác nhận chuyển tiếp thì báo lỗi mới sinh đúng một Service Request (SR).

## Chạy tự động trong PowerShell

Dùng Node >=24.9, pnpm 11.26.0 và Docker Desktop. Nếu mới clone, chuẩn bị .env theo [README](../../README.md#4-cài-đặt-dự-án). Dùng RabbitMQ local qua RABBITMQ_TEST_URL hoặc RABBITMQ_URL. Chạy từng lệnh, dừng khi gặp lỗi.

~~~powershell
Set-Location E:pbl6-saas-equipment
pnpm.cmd install --frozen-lockfile
docker compose up -d
docker compose ps
pnpm.cmd --filter web typecheck
pnpm.cmd --filter web test
& ./scripts/test-site-issues-isolated.ps1
~~~

Có thể bỏ bước install nếu dependencies đã đúng lockfile. [Script PowerShell](../../scripts/test-site-issues-isolated.ps1) build backend, tạo PostgreSQL tạm ở cổng localhost tự chọn, tạo 8 DB test rồi chạy [luồng tích hợp](../../scripts/site-issues-flow.cjs) qua Gateway. Script dừng container tạm khi kết thúc. Không cần seed hoặc bật dev server. Dùng -SkipBuild chỉ khi vừa chạy pnpm.cmd demo:build thành công trên cùng code.

| Dòng PASS cần thấy | Nội dung đã kiểm tra |
|---|---|
| provision | Cấp tài khoản cho hai cơ sở, ban đầu SYNCING |
| initial password and scope | Đổi mật khẩu lần đầu, xem đúng thiết bị, khác cơ sở trả 404, tạo SR trực tiếp trả 403 |
| internal close and recipient | Báo lỗi chưa sinh SR, đúng người nhận thông báo, đóng thành CLOSED_INTERNAL |
| replay and replacement | Thu hồi, gửi lại yêu cầu cấp cũ, thay người và chặn phiên cũ |
| forwarding, immediate revocation, CUSTOMER_USER | Hai lần chuyển đồng thời trả cùng ID, chỉ một SR, Customer User vẫn tạo SR trực tiếp |

Ngày 14/12 đã thấy đủ 5 dòng trên DB tạm sau khi build, Web đạt 264/264 và typecheck đạt. Lệnh gốc pnpm.cmd test:site-issues dùng các *_TEST_DATABASE_URL trong .env và bị chặn tại migration 20261130110000_unique_account_email trên identity_test_db hiện có. Chưa xác nhận nguyên nhân gốc. Giữ nguyên DB cũ để điều tra. Không cần demo:reset.

## Chạy giao diện trên dữ liệu demo

Dùng cấu hình local, kiểm tra SEED_DEMO_PASSWORD trong .env. Sau khi bật Docker như trên, mở hai terminal tại thư mục dự án. Terminal 1 chạy các lệnh sau. Có thể bỏ demo:seed nếu đã có đủ [dữ liệu demo](../user-guide/demo-data.md). Seed ghi vào DB dev. dev:backend tự chạy migration.

~~~powershell
pnpm.cmd demo:seed
pnpm.cmd dev:backend
~~~

Terminal 2 chạy Web sau khi Gateway và các service đã sẵn sàng.

~~~powershell
pnpm.cmd dev:web
~~~

Nếu Portal báo 502 ở tổng quan hoặc thông báo, kiểm tra Gateway ở cổng 3000, Service Request ở 3007 và Notification ở 3005 qua `/health` hoặc trang `/dev` của Gateway. Với `.env` dùng cổng khác, kiểm tra theo các biến `*_SERVICE_URL`. Khởi động PostgreSQL đúng với `*_DATABASE_URL`, RabbitMQ và MinIO trước khi chạy lại `pnpm.cmd dev:backend`. Khi MinIO đã cấu hình, kịch bản tích hợp cũng kiểm tra tải ảnh lên, xem lại ảnh và giới hạn truy cập theo cơ sở.

Mở URL Local do Vite in ra. Dùng hai hồ sơ trình duyệt riêng cho Admin và quản lý. Tenant MP, Admin An Phúc customer.admin@demo.local, nhân viên customer.user@demo.local, Admin khách hàng khác factory.admin@demo.local. Các tài khoản seed dùng SEED_DEMO_PASSWORD. Tài khoản quản lý dùng mật khẩu tạm do Admin đặt.

## Kịch bản thủ công chưa chạy

Chọn hai cơ sở An Phúc có thiết bị, ví dụ A là HCM và B là Đà Nẵng. Ghi mã thiết bị từng nơi. Dùng cơ sở trống phân công hoặc tài khoản test đã được cấp. Dùng hậu tố giờ phút riêng cho tiêu đề để phân biệt với dữ liệu cũ.

| Mã | Thao tác | Kết quả mong đợi |
|---|---|---|
| 01 | Admin mở /portal/locations, chọn A, bấm + Cấp tài khoản, nhập tên, email mới và mật khẩu tạm, chọn Tạo tài khoản. Lặp lại cho B. | Sau đồng bộ mỗi cơ sở có đúng một người phụ trách. |
| 02 | Quản lý A đăng nhập lần đầu, đổi mật khẩu và đăng nhập lại. | Bắt buộc đổi trước khi vào /portal/site. Tổng số thiết bị khớp cơ sở A. |
| 03 | Mở /portal/site-equipment, đối chiếu mã A và B. Mở /portal/requests/new. | Chỉ thấy thiết bị A. Không mở được form tạo SR trực tiếp. |
| 04 | Chọn thiết bị A → Báo lỗi, nhập “A1 Màn hình chập chờn”, mô tả và một PNG nhỏ, bấm Gửi báo lỗi. | Có mã báo lỗi, trạng thái Chờ xử lý. Admin thấy ảnh trong /portal/issues và nhận thông báo. /portal/requests chưa có SR A1. |
| 05 | Quản lý B và Admin khách hàng khác mở danh sách báo lỗi. Admin An Phúc lọc theo cơ sở và serial A. | Hai tài khoản ngoài phạm vi không thấy A1. Admin An Phúc tìm được A1. |
| 06 | Admin mở A1, nhập “Đã kiểm tra lại dây nguồn” rồi Đóng báo lỗi. Quản lý A tải lại /portal/issues và /portal/notifications. | Đã đóng nội bộ, đúng phản hồi và thông báo. Kiểm tra lại không có SR A1. |
| 07 | Tạo A2 “Máy không khởi động”. Admin chọn Chuyển nhà cung cấp, kiểm tra thiết bị và nội dung rồi thoát trước khi gửi. | A2 vẫn Chờ xử lý, chưa có SR. |
| 08 | Mở lại A2, chuyển tiếp, chọn sửa chữa và xác nhận gửi. Tải lại chi tiết và danh sách SR. | Đã chuyển nhà cung cấp, có đúng một SR A2. Admin mở được SR liên kết. Không thể chuyển lần hai. |
| 09 | Dùng Service Manager đúng chi nhánh xử lý SR A2 theo luồng hiện có. Theo dõi A2 khi công việc bắt đầu và kết thúc. | Sau đồng bộ, quản lý thấy Đang xử lý rồi Đã hoàn thành. Ghi mã SR và trạng thái nếu có sai lệch. |
| 10 | Trên form báo lỗi mới thử 4 ảnh, một ảnh trên 5 MiB, sau đó thử 3 PNG/JPEG hợp lệ mỗi ảnh dưới 5 MiB. | Hai lần đầu bị chặn, không tạo báo lỗi. Lần cuối gửi được, Admin xem đủ 3 ảnh. |
| 11 | Admin dùng Xem / Thay đổi → Thu hồi với tài khoản test A. Giữ nguyên phiên A và tải lại danh sách thiết bị. | Phiên cũ không lấy được dữ liệu. Cơ sở A không còn người phụ trách. |
| 12 | Customer User mở /portal/requests/new, tạo SR cho thiết bị được phép. | Tạo được SR trực tiếp, không cần báo lỗi nội bộ. |

Ghi cho từng ca mã test, tài khoản theo vai trò, mã báo lỗi/SR, kết quả thực tế, đạt hoặc lỗi và ảnh chụp đã che thông tin nhạy cảm. Nếu thiếu thông báo, kiểm tra RabbitMQ và log Notification ở terminal backend. Nếu lỗi ảnh, kiểm tra MinIO và log Service Request. Dừng Web và backend bằng Ctrl+C ở từng terminal. Chỉ chạy docker compose stop khi không còn dùng hạ tầng chung.
