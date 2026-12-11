# Hai file Excel: danh mục model và thiết bị bàn giao

Mở **Chính sách và gói dịch vụ** (`/app/service-catalogue`). Quyền nhập danh mục: quản trị doanh nghiệp hoặc quản lý dịch vụ; quyền tạo gói: quản lý dịch vụ.

1. Nhập **file 01**, sheet `Model và bảo hành`: hãng → loại → model, mã/phiên bản bảo hành, mốc HANDOVER/PURCHASE, thời hạn và điều kiện. Mỗi model có một dòng. Không có serial, khách hàng hoặc định nghĩa gói bảo trì; bước này chưa tạo thiết bị và chưa tính ngày bảo hành.
2. Chọn model, tự tạo gói bảo trì: thời hạn, chu kỳ, số lần và giá trọn gói cho một thiết bị. Trong gói, tạo các kế hoạch công việc và checklist; mỗi kỳ phải thuộc đúng một kế hoạch. Có thể tham khảo luồng xem/lập lịch trên trang Bảo trì.
3. Nhập **file 02** tại **Thiết bị → Nhập Excel**: khách hàng/cơ sở, hãng/loại/model, serial mới, thông tin bàn giao và mã/phiên bản gói đã chọn. Để trống cả hai trường gói nếu không chọn bảo trì. Model phải có trong file 01 đã nhập; serial không cần nạp trước.
4. Hệ thống lấy bảo hành theo model, gói/checklist theo model + mã gói + phiên bản. Bản chốt theo thiết bị/lô bảo toàn giá và quyền lợi cũ khi danh mục thay đổi. Không tạo chính sách hay kế hoạch riêng bằng cách gõ lại trên từng thiết bị.
5. Lịch được sinh theo ngày giao thực tế và kế hoạch trong gói. Nếu thiếu chi nhánh phục vụ hoặc Maintenance tạm gián đoạn, tiếp tục lập lịch cho cả nhóm trong trang Bảo trì.

## Hai file demo

Trong `outputs/servio-hai-file-dien-gia-dung-20261211/`:

- `SERVIO-01-Danh-muc-model-va-bao-hanh-demo.xlsx`: 14 model / 7 loại: tivi, tủ lạnh, điều hòa, quạt điện, máy lọc nước, máy lọc không khí, máy nước nóng.
- `SERVIO-02-Thiet-bi-ban-giao-va-goi-bao-tri-demo.xlsx`: 50 thiết bị đã bàn giao, 5 khách hàng, 40 thiết bị có gói và 10 không chọn bảo trì. Sheet Gói cần tạo trước hướng dẫn đúng mã và công việc; sheet này không tự nhập hoặc sửa gói.

Tên model, giá và cam kết là giả lập, không đại diện chính sách thực tế của hãng. Nếu chạy demo seed đầy đủ, các gói mẫu được tạo qua API quản lý để mô phỏng bước cấu hình thủ công; import Excel file 01 không tạo gói.

## Vị trí và phiên bản

`locationPath` chỉ chứa cấp có dữ liệu theo thứ tự BUILDING → FLOOR → AREA → ROOM. Có thể dùng tòa → phòng, tầng → phòng, chỉ khu vực/phòng/tòa/tầng; nếu chỉ biết cơ sở thì để trống toàn bộ các trường location. Không thêm nút rỗng.

Cùng mã/phiên bản bảo hành không được đổi nội dung. Nhập phiên bản mới để dùng cho bàn giao mới; dữ liệu đã bàn giao giữ bản chốt. Phiên bản bảo hành đã bị thay thế không được kích hoạt lại bằng file cũ. Gói đã ngừng không nhận lựa chọn mới nhưng lịch/quyền lợi đã chốt vẫn được giữ.

## Windows và Linux

Dùng Node và pnpm theo `package.json`, chạy lệnh từ root repository. Áp dụng migration Asset và Maintenance rồi khởi động lại service. Không reset dữ liệu đang sử dụng. `pnpm test:service-catalogue` chỉ dùng hai database `_test_db` trên PostgreSQL local; không reset database phát triển. Full demo seed cần cấu hình đủ tám service/database và gateway; kiểm thử hai service không thay thế kiểm thử toàn bộ hệ thống.
