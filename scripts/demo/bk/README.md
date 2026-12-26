# Điện lạnh Bảo Khương

Bộ dữ liệu dành cho môi trường local đã có migration, vai trò chuẩn của Identity, gói STANDARD đang hoạt động, RabbitMQ và MinIO. Dùng cấu hình trong `.env`. Tài khoản nền tảng đăng nhập không cần mã doanh nghiệp. Các tài khoản còn lại dùng mã `BK`. Mật khẩu khởi tạo lấy từ `SEED_DEMO_PASSWORD`.

- `pnpm demo:bk` build backend và nạp tenant BK vào các database local. Lệnh này không reset hoặc tự chạy migration.
- `pnpm demo:bk:verify` chỉ đọc và đối chiếu tám database với số liệu ban đầu. Sau khi thao tác demo, số liệu có thể thay đổi.
- `pnpm demo:reset` xóa dữ liệu ứng dụng của mọi tenant. Không dùng lệnh đó để nạp BK.

`data.json` lưu các dòng theo thứ tự cột của bảng thiết kế v2. Mã Panasonic dùng dạng CU-CS để nhập danh mục. Mỗi máy đã nhận có QR riêng. Máy 0012 đã chuyển từ phòng họp sang phòng làm việc sau khi nhập. Bốn máy chờ nhận giữ trạng thái đăng ký DRAFT. QR không cấp quyền vào cơ sở.

Dữ liệu nền tổ chức, tài khoản, kỹ năng, kho, danh mục linh kiện và hồ sơ lịch sử được ghi theo từng database sở hữu. 12 hồ sơ đã đóng và 2 hồ sơ chờ xác nhận mô phỏng lịch sử trước quy trình tại hiện trường. Các luồng nhập thiết bị, lập lịch, tiếp nhận, xử lý tại chỗ, xuất kho và ký nghiệm thu dùng API của ứng dụng. Chữ ký, thông tin cá nhân và thông tin linh kiện chỉ dùng để minh họa.

Sau khi khởi tạo thành công, script lưu dấu hoàn thành trong `.local/demo/*.json.bk` cùng ngày tạo tenant. Lần chạy sau giữ tiến độ nếu dấu này còn khớp. Không xóa dấu để chạy lại trên dữ liệu đang sử dụng. Nếu quá trình dừng giữa chừng, đối chiếu các bước đã ghi trước khi thử lại vì các service không dùng chung transaction.
