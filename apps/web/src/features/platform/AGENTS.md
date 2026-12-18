# Quy ước giao diện Servio cho Platform Admin

- Đối chiếu trang cùng loại đang chạy, ưu tiên trang Thiết bị và Yêu cầu dịch vụ. Dùng biến `--shop-*` và các thành phần có sẵn như PageTitle, TableToolbar, ServiceCard, ServiceSections, StatusBadge và DirectoryPagination.
- Canh lề chung cho tiêu đề, tab, bộ lọc và bảng. Giữ tiêu đề, trạng thái và hành động chính cùng hàng khi đủ chỗ. Gập bộ lọc ít dùng vào mục nâng cao.
- Bảng sát mép khung, có đệm ô, cuộn ngang riêng. Giữ đủ chỗ cho cột Thao tác ngay cả khi chỉ có một dòng. Nút biểu tượng cần tên dễ đọc cho trình đọc màn hình và chú thích khi rê chuột.
- Tab đang chọn có gạch chân màu nhấn. Dùng nhãn tiếng Việt và phân biệt nút chính, phụ, nguy hiểm.
- Dùng AdminDialog cho form ngắn. Giữ tiêu đề và nút đóng dễ thấy, cuộn được tới lỗi, danh sách chọn và nút cuối. Đặt ví dụ dưới ô nhập, căn Hủy và Lưu theo mẫu chung.
- Hiện tiến trình tại nơi thao tác. Khi có nhập lô, chuyển sang kết quả với số lượng và từng nhóm mở được để xem dòng đã tạo, trùng hoặc lỗi.
- Giới hạn CSS theo trang hoặc thành phần. Giữ nguyên nghiệp vụ, quyền, điều hướng. Kiểm tra màn hình rộng và hẹp, bảng trống, một dòng, tên dài, popup dài và lỗi.
