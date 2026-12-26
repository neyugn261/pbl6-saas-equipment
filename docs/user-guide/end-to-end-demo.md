# Demo từ nhập thiết bị đến kết thúc sửa chữa

## Chuẩn bị

Dùng [tài khoản thử nghiệm](demo-data.md) và [hướng dẫn chạy dự án](../../README.md). Kiểm tra Gateway, các service, RabbitMQ và MinIO nếu gửi ảnh. Chọn hai cơ sở A và B của cùng khách hàng. Chuẩn bị tài khoản Customer Admin, quản lý từng cơ sở, một Customer User, Service Manager của chi nhánh phụ trách, kỹ thuật viên và nhân viên kho. Kiểm tra quyền thực tế trước khi demo.

## Trình tự

1. **Service Manager** nhập [danh mục và file 02](model-service-catalogue.md) với hai máy khác serial. Dòng DELIVERED có ngày giao, dòng PENDING để trống ngày giao. Kiểm tra kết quả từng dòng.
2. **Customer Admin** mở Thiết bị. Máy đã giao hợp lệ đang hoạt động. Đối chiếu máy chờ giao rồi xác nhận đã nhận. Tải lại, kiểm tra ngày bàn giao và bảo hành. Không có nút nhận lần hai.
3. **Customer Admin** kiểm tra quản lý cơ sở A, in tem đã cấp. **Customer Admin** mời nhân viên và chọn cơ sở A. **Customer User** kích hoạt tài khoản, đăng nhập, quét tem A, gửi mô tả và một ảnh. Ghi mã báo lỗi.
4. **Site Manager A** mở thông báo, kiểm tra máy, ghi chú rồi chuyển quản trị. **Customer Admin** mở báo lỗi, chọn chuyển nhà cung cấp, chọn sửa chữa và gửi. Ghi mã Service Request. Kiểm tra chỉ tạo một yêu cầu.
5. **Service Manager** tiếp nhận, kiểm tra bảo hành, tạo lệnh REPAIR từ REVIEWING và phân công kỹ thuật viên đúng chi nhánh. Theo dõi yêu cầu chuyển sang PROCESSING sau đồng bộ.
6. **Kỹ thuật viên** nhận lệnh, bắt đầu và ghi chẩn đoán, bằng chứng. Nếu phát sinh phí, đại diện tại chỗ xem và ký phương án trước khi cấp vật tư. **Kho** cấp theo phiếu khớp phương án và phiên bản nếu cần.
7. **Kỹ thuật viên** hoàn tất checklist, báo cáo và nghiệm thu. **Customer Admin** xem kết quả và tệp đã công bố, phản hồi theo thao tác được phép. **Customer User** theo dõi kết quả qua mã báo lỗi của mình.

## Kiểm tra từ chối

- Quét máy B khi chỉ có quyền A. Không được gửi báo lỗi cho B. Quản lý B không được xử lý báo lỗi A.
- Gửi lại khi báo lỗi còn mở, hoặc thu hồi quyền A rồi thử bằng đường dẫn cũ. Không phát sinh báo lỗi mới.
- Với một báo lỗi khác, chọn đóng nội bộ hoặc từ chối. Không phát sinh Service Request.
- Nếu mất kết nối, kiểm tra lại trạng thái trên máy chủ trước khi gửi lại. Xem [ca kiểm thử chi tiết](../testing/site-issues.md).
