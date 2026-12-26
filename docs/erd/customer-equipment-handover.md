# Nhận thiết bị từ Excel

Asset Service lưu ngày giao thực tế ở `equipments.handover_date`. Cam kết của lô nằm trong `equipment_registrations.imported_commitment`. Bảng `bulk_handovers` giữ kết quả nhập để xử lý lần gửi lại.

Migration `20261226093000_retire_equipment_handover_forms` xóa bảng phiếu và nhật ký riêng của phiếu, không xóa thiết bị, bảo hành hoặc lịch sử thiết bị. Đăng ký đang chờ xác nhận phiếu trở về DRAFT. Chỉ bản ghi Excel PENDING đủ điều kiện mới cho phép Customer Admin xác nhận. Hồ sơ thiếu cam kết Excel cần nhà cung cấp rà soát, không được tự động kích hoạt.
