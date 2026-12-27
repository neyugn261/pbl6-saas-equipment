# Hướng dẫn nghiệm thu workbook hậu mãi theo vai trò

Tham khảo [từ điển cột](../api/seller-workbook-columns.md) và [demo từng bước](../user-guide/catalogue-demo-walkthrough.md).

## Chuẩn bị và nhập dữ liệu

1. Chạy môi trường theo [hướng dẫn demo](../user-guide/demo-data.md). Cần RabbitMQ cho thông báo. Nếu kiểm tra thư mời, cấu hình SMTP và dùng hộp thư thử nghiệm do nhóm kiểm soát.
2. Service Manager tải file 01, nhập model và bảo hành, chuẩn bị gói bảo trì theo [hướng dẫn danh mục](../user-guide/model-service-catalogue.md).
3. Vào **Thiết bị → Nhập lô Excel** để tải file 02 gồm sáu thiết bị hoặc mẫu trống. Giữ mã và serial ở định dạng văn bản. Dùng cùng email đại diện trên các dòng của cùng khách hàng.
4. Kiểm tra từng dòng trước khi xác nhận. DELIVERED cần ngày giao thực tế. PENDING để trống ngày giao. Đối chiếu máy mới, dòng trùng và lỗi sau khi nhập. Nếu mất phản hồi, kiểm tra kết quả lô trước khi thử lại để tránh tạo trùng.
5. Đối chiếu ngày giao, bảo hành và cam kết bảo trì. Việc lưu cam kết và lập kế hoạch bảo trì là hai bước riêng.

## Tenant Admin / chuẩn bị tài khoản qua N4

Tại Bàn làm việc, hàng chờ **Khách cần tài khoản** gom một đầu việc theo khách và
hiển thị số hồ sơ đã tiếp nhận. Dòng hợp lệ tạo việc ngay sau khi nhập.
Notification gửi thông báo trong ứng dụng cho Tenant Admin khi khách chưa có
đại diện đã mời hoặc đã kích hoạt. Bấm thông báo để xem người đại diện đã ghi trong file. Identity sở hữu
mời và kích hoạt tài khoản. Organization sở hữu liên kết tài khoản với khách.
Các nhãn: thiếu người nhận, đã mời/chờ kích hoạt, tài khoản thiếu membership, sẵn sàng.
Lời mời và dữ liệu giao thiết bị là hai đầu việc độc lập. Nếu có lỗi khi gắn tài khoản, kiểm tra lại liên kết ở trang người đại diện của khách hàng.

## Khách hàng kiểm tra kết quả

Customer Admin hoặc Site Manager mở danh sách thiết bị và đối chiếu [quy tắc bàn giao](../user-guide/equipment-delivery-methods.md). Máy PENDING đủ điều kiện có nút **Xác nhận đã nhận thiết bị**. Ngày bấm xác nhận là ngày giao thực tế. Máy DELIVERED đã kích hoạt không cần xác nhận lại.

Customer User cần quyền thành viên tại cơ sở để [báo lỗi qua QR](../user-guide/customer.md). Customer Admin và Site Manager đúng cơ sở được nhận máy và chuyển báo lỗi thành yêu cầu dịch vụ.

## Phiếu gửi khách từ các hồ sơ bàn giao cũ

API phiếu của luồng cũ cho phép lọc theo khách hàng và số chứng từ. Phiếu gồm bên giao/nhận, Site,
ngày giao, mã/serial, bảo hành, bảo trì, lịch cố định, chứng từ và hướng dẫn portal.
Nội dung người dùng được escape. File xuất không làm thay đổi trạng thái ký. Phiếu
lịch sử giữ nhãn rejected/terminal tương ứng; không trình bày chúng là lần ký hiện tại.
