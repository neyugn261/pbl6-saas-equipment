# Tiếp nhận thiết bị theo lô

> Sau khi nhập, đối chiếu [cách xử lý DELIVERED và PENDING](equipment-delivery-methods.md).

Luồng hiện hành dùng hai file Excel. Xem [danh mục model và gói dịch vụ](model-service-catalogue.md) và [demo từng bước](catalogue-demo-walkthrough.md).

1. Nhập file 01 tại Chính sách & gói dịch vụ để thêm hãng, loại, model và bảo hành.
2. Tạo gói bảo trì, kế hoạch công việc và checklist cho từng model trên hệ thống.
3. Tại Thiết bị → Nhập lô Excel, nhập file 02 gồm khách hàng/cơ sở, mã lô, hãng/loại/model, serial, ngày bàn giao và mã/phiên bản gói đã chọn. Để trống mã và phiên bản nếu không chọn bảo trì.
4. Bảo hành và gói được lấy từ dữ liệu đã cấu hình; quyền lợi được chốt theo thiết bị/lô. File 02 không khai báo lại thời hạn, giá, chu kỳ hay công việc.
5. Kiểm tra bảng đối chiếu và chỉ xác nhận dòng hợp lệ. Tải Excel theo từng tổ hợp lỗi, sửa rồi nhập lại; các thiết bị đã nhập thành công được giữ nguyên.
6. Bảng kết quả cho biết thiết bị mới, dòng trùng, dòng lỗi và thông tin khách hàng/cơ sở/vị trí/liên hệ đã tạo. Lịch bảo trì lấy ngày giao thực tế và kế hoạch trong gói; hoàn tất theo nhóm nếu còn thiếu chi nhánh.

Mẫu CSV/Excel nhập điều khoản trực tiếp thuộc luồng cũ đã được loại bỏ khỏi giao diện.
