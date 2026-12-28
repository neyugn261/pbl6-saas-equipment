# Điện lạnh Bảo Khương

Bộ dữ liệu dành cho môi trường local đã có migration, vai trò chuẩn của Identity, gói STANDARD đang hoạt động, RabbitMQ và MinIO. Dùng cấu hình trong `.env`. Tài khoản nền tảng đăng nhập không cần mã doanh nghiệp. Các tài khoản còn lại dùng mã `BK`. Mật khẩu khởi tạo lấy từ `SEED_DEMO_PASSWORD`.

- `pnpm demo:bk` build backend và nạp tenant BK vào các database local. Lệnh này không reset hoặc tự chạy migration.
- `pnpm demo:bk:verify` chỉ đọc và đối chiếu tám database với số liệu ban đầu. Sau khi thao tác demo, số liệu có thể thay đổi.
- `pnpm demo:reset` xóa dữ liệu ứng dụng của mọi tenant. Không dùng lệnh đó để nạp BK.
- `pnpm demo:bk:verify --strict` yêu cầu đúng trạng thái ban đầu. Chế độ mặc định chấp nhận yêu cầu từ REVIEWING sang PROCESSING khi có đúng một lệnh đang mở tương ứng, đồng thời kiểm tra tổng số lệnh. Các thay đổi khác khi thao tác demo có thể làm kiểm tra thất bại.

## Seed v4

Đọc mục nâng cấp bên dưới trước khi chạy migration vì yêu cầu bảo trì ngoài lịch sẽ bị xóa. Sao lưu các database và giữ dấu hoàn thành trong `.local/demo`. Chạy `pnpm db:migrate`, `pnpm demo:bk` rồi `pnpm demo:bk:verify`. Khi nâng từ v3, script giữ lịch đã đủ hai mốc giờ và bổ sung các tình huống qua API. Chỉ dùng `--strict` ngay sau khi nạp mới vì tác vụ định kỳ có thể sinh thêm lệnh bảo trì.

- Đối chiếu chi nhánh bán cho 40 máy. Hai máy BK-DN-0004 và BK-HCM-0023 có chi nhánh dịch vụ chỉ định.
- Lịch của bốn kỹ thuật viên dùng giờ Việt Nam. Mỗi ca mới dài 90 phút. Một số lệnh bảo trì còn chờ điều phối.
- Một lệnh bảo trì đang làm có kết quả đạt và không đạt. Kỹ thuật viên có thể mở để ghi nhận sau khi khắc phục.
- Tám hồ sơ lịch sử có đánh giá, chi phí nhân công và di chuyển. Hồ sơ nhiệt độ ngăn mát có ảnh minh họa từ `temperature.png` và còn một câu hỏi chờ khách trả lời.

## Seed v3 và quyền quản lý cơ sở

Trước khi nâng từ v2, sao lưu dữ liệu rồi chạy `pnpm --filter identity-service db:migrate` và `pnpm --filter service-request-service db:migrate`. Migration báo lỗi bỏ cột ghi chú chuyển cấp. Giữ nguyên dấu hoàn thành v2 và chạy `pnpm demo:bk` để bổ sung các tình huống sau qua API.

| Tài khoản | Thao tác | Kết quả |
| --- | --- | --- |
| Quản lý AV1 | Nhận BK-DN-0004 | Kích hoạt máy, tạo bảo hành và báo cho quản trị doanh nghiệp |
| Quản lý AV2 | Gửi BL-0009 cho nhà cung cấp | Chi nhánh Đà Nẵng tiếp nhận yêu cầu ưu tiên cao |
| Quản lý GL1 | Nhận BK-HCM-0023 rồi tạo yêu cầu sửa chữa trực tiếp | Chi nhánh TP.HCM tiếp nhận yêu cầu về dàn lạnh rung |

BL-0010 và BL-0011 chờ xử lý. BL-0012 và BL-0013 đã được đóng nội bộ. Trên bản nâng cấp, các báo lỗi cũ giữ người báo và lịch sử còn lại sau migration.

`data.json` lưu các dòng theo thứ tự cột của bảng thiết kế v3 và cấu hình kịch bản trong mục Quản lý cơ sở. Mã Panasonic dùng dạng CU-CS để nhập danh mục. Mỗi máy đã nhận có QR riêng. Máy 0012 đã chuyển từ phòng họp sang phòng làm việc sau khi nhập. BK-DN-0010 và BK-HCM-0035 vẫn chờ nhận ở trạng thái DRAFT. QR không cấp quyền vào cơ sở.

Dữ liệu nền tổ chức, tài khoản, kỹ năng, kho, danh mục linh kiện và hồ sơ lịch sử được ghi theo từng database sở hữu. 12 hồ sơ đã đóng và 2 hồ sơ chờ xác nhận mô phỏng lịch sử trước quy trình tại hiện trường. Các luồng nhập thiết bị, lập lịch, tiếp nhận, xử lý tại chỗ, xuất kho và ký nghiệm thu dùng API của ứng dụng. Chữ ký, thông tin cá nhân và thông tin linh kiện chỉ dùng để minh họa.

Sau khi khởi tạo thành công, script lưu dấu hoàn thành trong `.local/demo/*.json.bk` cùng ngày tạo tenant. Lần chạy sau giữ tiến độ nếu dấu v4 còn khớp. Không xóa dấu để chạy lại trên dữ liệu đang sử dụng. Nếu quá trình dừng giữa chừng, đối chiếu các bước đã ghi trước khi thử lại vì các service không dùng chung transaction.

## Nâng cấp từ dữ liệu trước PR 127

Nhập Excel mới cấp QR cho cả hai máy chờ nhận. Khi nạp mới có 40 QR, còn dữ liệu cũ có thể chỉ có 38. Việc bật tra cứu công khai cho QR cũ là thao tác riêng trong [Asset Service](../../../apps/asset-service/README.md).

Trên bộ BK cũ, kiểm tra BL-0015 trước khi chạy migration bảo trì định kỳ. Yêu cầu bảo trì ngoài lịch sẽ bị xóa và báo lỗi gốc trở lại PENDING. Kiểm tra mặc định chấp nhận đúng trường hợp này sau migration. Khi nạp mới, BL-0015 là sự cố tủ lạnh và được chuyển thành yêu cầu sửa chữa. Lệnh kiểm tra vẫn đối chiếu số lượng tồn kho ban đầu nên có thể báo lệch sau khi xuất kho.
