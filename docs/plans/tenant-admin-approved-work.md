# Theo dõi hoàn thiện Tenant Admin

Cập nhật ngày 26/12/2026. Tiếp tục các thay đổi local từ ngày trước. Chưa commit hoặc push.

## Phạm vi đã chốt

- TA-05 không thực hiện. Không xây dựng điều chuyển ca giữa các chi nhánh.
- TA-18, TA-25, TA-30, TA-34, TA-36–40 và TA-42 tiếp tục để sau.
- TA-35 triển khai phản hồi sau dịch vụ của Customer Admin.
- TA-41 triển khai ghi nhận thủ công chi phí nhân công, di chuyển nội bộ theo ca.
- TA-43 chỉ đối chiếu giá trị dự toán đã duyệt và xuất dữ liệu bàn giao. Không triển khai hóa đơn, thanh toán hoặc kế toán.
- Bố cục dashboard mới được thu gọn theo quyết định sau cùng của người dùng. Bốn chỉ số hiện tại, hai khu vực công việc, một biểu đồ. Các bảng chi tiết nằm ở trang chuyên môn.
- Không sửa ứng dụng mobile.

## Các nhóm việc đã triển khai hoặc nối với luồng có sẵn

| Nhóm | Kết quả trong code local |
| --- | --- |
| TA-01–04, trách nhiệm và phân bổ | Phân biệt chi nhánh bán và chi nhánh tiếp nhận riêng trên thiết bị. Kế thừa theo địa điểm khi không chỉ định. Chặn chi nhánh không hợp lệ, lưu lý do và chống ghi đè. Ngoại lệ có đề xuất chi nhánh theo thiết bị. WO chỉ nhận phân bổ lần đầu khi chưa có chi nhánh, còn CREATED và chưa phân công. |
| Tổng quan, các mục TA-07–10 | Bốn chỉ số có phạm vi chi nhánh. Dịch vụ cần chú ý ưu tiên hồ sơ cũ trong từng nhóm. Hàng chờ quyết định toàn doanh nghiệp được ghi rõ phạm vi. Biểu đồ WO tạo/hoàn tất theo tháng, không nhầm số phát sinh với số đang tồn. |
| Danh sách và hồ sơ, nhóm TA-11–17 | Chi nhánh có số nhân viên chính, số địa điểm và hồ sơ gồm nhiều tab. Khách hàng có liên hệ, số thiết bị, bảo hành và yêu cầu mở. Danh sách thiết bị bổ sung chi nhánh, khoảng hết hạn bảo hành, chọn cột và xuất dữ liệu. Giữ các hồ sơ và biểu mẫu quản trị đang hoạt động. |
| Giám sát dịch vụ, nhóm TA-19–24 | Nối yêu cầu, WO tạm dừng và bảo trì quá hạn vào tổng quan. Giữ luồng bảo hành, báo cáo kỹ thuật và xác nhận kết quả hiện có. Không thêm quyền cho Tenant Admin để nhận hoặc thực hiện việc thay kỹ thuật viên. |
| Kho, báo cáo, gói thuê, nhóm TA-26–29 | Kho dưới định mức có trang đối chiếu riêng. Phiếu đề xuất kho có phần xem tồn, định mức và giá vốn tham khảo cho chủ doanh nghiệp. Báo cáo WO có bộ lọc thời gian/chi nhánh, CSV. Giữ trang gói dịch vụ và luồng đề xuất nâng cấp hiện có. |
| Điều hướng và dữ liệu, nhóm TA-31–33 | Bỏ các tab bàn làm việc của vai trò chưa được cấp. Hàng chờ đổi nhãn thành Ngoại lệ phân bổ. Xuất CSV/Excel toàn bộ kết quả lọc ở các danh sách được bổ sung. Phân biệt lỗi tải, dữ liệu trống và số không. |
| TA-35 | Customer Admin đánh giá 1–5 cho yêu cầu CLOSED của đúng khách hàng. Không ép đánh giá để đóng ca, không cho nhân viên gửi thay hoặc ghi đè phản hồi. Báo cáo có điểm trung bình và số phản hồi. |
| TA-41 | Chi phí nội bộ có phiên bản, người ghi, lý do, đơn giá và số lượng. Chống ghi đè từ tab cũ. Khách không đọc được giá vốn nội bộ. |
| TA-43 giới hạn | Bảng đối chiếu yêu cầu, dự toán được duyệt, chi phí nội bộ và phản hồi. Xuất Excel/CSV, phiếu tổng hợp có liên kết hồ sơ nguồn. |

Các nhóm trên mô tả phạm vi thực tế, không có nghĩa mỗi màn hình hoặc API cũ đều được viết lại. Chi tiết nghiệm thu và những giới hạn còn lại nằm trong [bàn giao](../reports/2026-12-26-tenant-admin-handoff.md).

## Kiểm tra và bàn giao

- [x] 359/359 kiểm thử web.
- [x] 30 kiểm thử backend tập trung vào thay đổi mới và 11 ca HTTP thiết bị.
- [x] Web build, typecheck sáu service liên quan.
- [x] Lint sáu service backend và lint các component web mới/thay đổi được kiểm tra riêng.
- [x] Migration/schema Asset và Service Request không có sai lệch.
- [x] Kiểm tra 24 điều kiện API trên local, gồm phân quyền và đối chiếu số liệu.
- [x] Mở 15 trang ở khung 1440px và 390px, thêm 8 tab chi nhánh mỗi khung. Các lượt kiểm tra không phát hiện tràn ngang toàn trang hoặc thông báo lỗi API.
- [x] Chuẩn bị lệnh bổ sung phản hồi/chi phí mẫu, giữ dữ liệu đã có.
- [ ] Lint toàn web còn một lỗi có sẵn ở ReceiptPositions.tsx về export hàm cùng component. File này không thuộc thay đổi đợt này.
- [ ] Người dùng tự demo và xác nhận trải nghiệm thực tế trước khi commit/merge.
- [ ] Chưa nghiệm thu tải lớn hoặc toàn bộ luồng RabbitMQ giữa nhiều tiến trình thật.
