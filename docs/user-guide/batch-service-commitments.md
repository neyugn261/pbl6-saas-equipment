# Nhập và quản lý bảo hành, bảo trì theo lô

1. Mở chức năng nhập thiết bị bàn giao và tải lại mẫu XLSX/CSV mới.
2. Điền `batchCode` cho từng dòng thiết bị. Các lần nhập bổ sung của cùng lô dùng lại mã này. Mã lô được phân biệt trong phạm vi doanh nghiệp và khách hàng.
3. Điền mã hãng, loại, model, serial, khách hàng/cơ sở và chứng từ như trước.
4. Chọn `warrantySource=FILE`; điền rõ `warrantyStatus` và `maintenanceStatus` là `YES`, `NO` hoặc `UNKNOWN`.
5. Trong XLSX, khai báo điều khoản ở sheet **Điều khoản dịch vụ** theo `policyCode`, `policyVersion`, `serviceType`. Nếu cùng mã/phiên bản có điều khoản khác nhau theo lô/model, điền thêm `batchCode`, `manufacturerCode`, `categoryCode`, `modelCode` trên dòng điều khoản. Tránh đồng thời khai báo một dòng chung và một dòng riêng cùng khớp thiết bị. CSV đặt điều khoản trực tiếp trên dòng thiết bị.
6. Bảo hành: điền thời hạn theo tháng hoặc ngày kết thúc, phạm vi, điều kiện và loại trừ. `warrantyStartBasis` trong CSV (hoặc `startBasis` trong sheet điều khoản) chọn `HANDOVER`, `PURCHASE`, `FIXED`. Với FIXED cần ngày hiệu lực.
7. Bảo trì: điền `maintenanceCount` cho **mỗi thiết bị**, `countBasis=PER_EQUIPMENT`, chu kỳ hoặc danh sách ngày cố định. Có thể bổ sung `firstDueDate`, ngày hiệu lực, ngày hết hạn và phạm vi thực hiện.
8. Kiểm tra danh sách và mục **Điều khoản sẽ áp dụng theo lô/model** trước khi xác nhận. Dữ liệu còn thiếu được báo theo dòng; serial đã thuộc lô khác không bị chuyển sang lô mới bằng cách nhập lại.
9. Trong chi tiết model, mở **Bảo hành/Bảo trì** để xem từng nhóm lô và danh sách thiết bị áp dụng. Điều khoản được tạo từ input, không nhập lại ở form tạo chính sách model.
10. Mở **Bảo trì → Lập kế hoạch**. Chọn **Lập lịch cả nhóm**, kiểm tra chi nhánh, công việc và lịch xem trước, rồi xác nhận. Backend dùng số lần và lịch từ cam kết, tính mốc riêng nếu từng serial có ngày bàn giao khác nhau.

Ví dụ: Model X ở lô LO-01 bảo hành 12 tháng, bảo trì 2 lần/thiết bị; cùng Model X ở LO-02 bảo hành 24 tháng, bảo trì 4 lần/thiết bị. Hai nhóm được giữ độc lập. Nếu LO-01 có 20 máy thì cam kết tương ứng 40 lượt bảo trì thiết bị, có thể tổ chức thành hai đợt.

Nếu chỉ biết số lần mà chưa có chu kỳ thì nhập cam kết trước, bổ sung chu kỳ cho cả nhóm khi lập lịch. Không tự hiểu “2 lần” là sáu tháng/lần. Nếu số lần trong hợp đồng tính cho cả lô, cần đối chiếu và chuẩn hóa trước; hiện tại hệ thống nhận số lần theo từng thiết bị.
