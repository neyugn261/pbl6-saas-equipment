# 0036 — Tổng quan Tenant Admin, chi nhánh và phản hồi dịch vụ

## Quyết định đã được duyệt

Tenant Admin theo dõi thời hạn và hạn mức thuê bao toàn doanh nghiệp, đề xuất nâng cấp với quản trị nền tảng, rà soát lời mời nhân viên chưa kích hoạt và duyệt đề xuất kho. Ngoại lệ phân bổ có trang quản trị riêng. Bàn nghiệp vụ và biểu đồ hoạt động nằm sau bước chọn chi nhánh. Bộ lọc thời gian chỉ áp dụng cho biểu đồ.

Các báo cáo, bảng đối chiếu, chi tiết chi nhánh và xuất dữ liệu nằm ở các trang chuyên môn. TA-05 không triển khai. Không xây dựng điều chuyển công việc liên chi nhánh hoặc thay đổi trách nhiệm của hồ sơ đang thực hiện.

## Trách nhiệm chi nhánh

Asset lưu sold_branch_id làm nguồn gốc bán/bàn giao. Dữ liệu cũ chưa xác định được nơi bán được giữ trống. Không suy ra nơi bán từ vị trí hiện tại của khách.

Asset lưu service_branch_id khi có chỉ định riêng. Khi tạo yêu cầu mới, thứ tự xác định là chỉ định thiết bị, chi nhánh phụ trách địa điểm, rồi chi nhánh bán. Chi nhánh phải thuộc tenant và đang hoạt động. Nếu đơn vị đã chỉ định không còn hoạt động, hồ sơ đi qua luồng ngoại lệ thay vì ngầm thay đổi trách nhiệm.

Tenant Admin cập nhật cấu hình cho yêu cầu tương lai, có kiểm tra phiên bản updatedAt và lưu lịch sử. Chi nhánh bán đã ghi nhận được giữ nguyên. Khi nhập file 02 trên web, Tenant Admin chọn chi nhánh đại diện trước khi chọn tệp. Web gửi ID chi nhánh bán cho cả lô thiết bị mới, Service Manager dùng chi nhánh chính của tài khoản. Backend xác thực quyền sở hữu và trạng thái của chi nhánh.

Work Order lưu riêng chi nhánh thực hiện. Event ServiceRequestBranchAssigned chỉ phân bổ lần đầu cho WO chưa có chi nhánh, còn CREATED và chưa có phân công. Inbox chống xử lý trùng. Các WO đã có trách nhiệm hoặc đã bắt đầu giữ nguyên.

## Phản hồi sau dịch vụ — TA-35

Customer Admin của đúng khách hàng được đánh giá yêu cầu CLOSED từ 1 đến 5 sao, kèm nhận xét tối đa 2.000 ký tự. Mỗi yêu cầu có một phản hồi, được giữ nguyên sau khi gửi. Gửi lặp cùng nội dung trả lại phản hồi cũ. Gửi nội dung khác trả xung đột.

Đánh giá không phải điều kiện để đóng hồ sơ. Nhân viên không gửi đánh giá thay khách và không sửa nội dung. Báo cáo luôn thể hiện điểm trung bình cùng số phản hồi. Chưa đánh giá không được tính thành điểm không hoặc hài lòng.

## Nhân công, di chuyển — TA-41

Giữ các dòng LABOR và TRAVEL trong Cost Estimate hiện có cho hồ sơ đủ điều kiện ngoài luồng tại hiện trường theo ADR 0034. Không thay thế hoặc bỏ qua chấp thuận phương án tại hiện trường.

Service Request lưu riêng các phiên bản chi phí nội bộ nhân công và di chuyển theo từng ca. Tenant Admin và Service Manager đúng phạm vi được xem/ghi. Customer không được đọc dữ liệu này.

MVP sử dụng VND nguyên, số lượng nguyên theo giờ công/lượt/chuyến. Mỗi dòng lưu loại, nội dung và đơn vị tính trong mô tả, số lượng và đơn giá tại thời điểm ghi. Chi phí tính chính xác bằng số nguyên. Mỗi lần sửa phải có lý do và phiên bản mong đợi, giữ toàn bộ lịch sử. Không tự tính chi phí bằng thời gian WO đang mở.

## Bàn giao kế toán giới hạn — TA-43

Bảng đối chiếu liên kết yêu cầu, phiên bản Cost Estimate được APPROVED, giá trị khách đã duyệt, phản hồi và chi phí nội bộ đã ghi. Xuất CSV/Excel theo bộ lọc và tải phiếu tổng hợp để bàn giao kế toán.

Nguồn giá trị được duyệt của bảng này là Cost Estimate tại Service Request. Đây chưa phải bảng tổng hợp tất cả phương án có phí tại Work Order theo ADR 0034. Giao diện phải ghi rõ nguồn và không gọi tổng này là doanh thu.

Phiếu tổng hợp không phải hóa đơn thuế hoặc biên nhận tiền. Không triển khai sổ kế toán, VAT, công nợ hoặc cổng thanh toán.

## Quyền sở hữu dữ liệu

Organization sở hữu chi nhánh, nhân viên gán chính, khách hàng, cơ sở và liên hệ. Asset sở hữu tham chiếu trách nhiệm trên thiết bị. Service Request sở hữu phản hồi và chi phí nội bộ theo yêu cầu. Work Order sở hữu phân công, kết quả kỹ thuật và số liệu công việc. Mỗi service chỉ đọc database của mình, trao đổi qua API/event.

Các migration thực thi được đặt riêng trong Asset và Service Request. Các tham chiếu chi nhánh, khách hàng, thiết bị và tài khoản xuyên service là logical reference, không có khóa ngoại xuyên database.

## Quan hệ dữ liệu bổ sung

Trong service_request_db, service_feedback tham chiếu Service Request bằng cặp tenant_id/request_id, mỗi yêu cầu tối đa một phản hồi. service_cost_revisions có nhiều phiên bản cho một yêu cầu, duy nhất theo request_id/version. Khóa ngoại và ràng buộc tiền/điểm được thực thi trong migration. Prisma có khóa duy nhất tenant/request tương ứng quan hệ phản hồi một-một.

```mermaid
erDiagram
    SERVICE_REQUESTS ||--o| SERVICE_FEEDBACK : feedback
    SERVICE_REQUESTS ||--o{ SERVICE_COST_REVISIONS : revisions
```

Asset bổ sung sold_branch_id và service_branch_id nullable cùng index. Chúng là tham chiếu logic tới Organization, không phải khóa ngoại xuyên DB. Schema SQL gốc vẫn được giữ làm mốc lịch sử, migration mới và Prisma thể hiện phần bổ sung này.

Tenant Admin được đọc giá vốn phụ tùng để đối chiếu đề xuất kho. Quyền thao tác nhập/xuất không được mở rộng. Nhân viên chỉ có quyền đọc kho vẫn bị ẩn costPrice trong cả dữ liệu lồng nhau. Giá trong phần đối chiếu là tham khảo hiện tại, không được trình bày là giá mua đã xác nhận.

## Phản hồi UI tiếp theo trong ngày 26/12

Hồ sơ chi nhánh bỏ hai section thiết bị và gộp lệnh công việc dưới section yêu cầu dịch vụ. Lịch sử bảo trì nằm trong trang bảo trì định kỳ. KPI và so sánh kỹ thuật viên được bỏ khỏi giao diện báo cáo, giữ dữ liệu/API cũ.

Người dùng chọn chỉ điều chỉnh lịch và nội dung thực hiện trong cam kết hiện có. Tenant Admin được bổ sung quyền maintenance:manage đã có trong catalog. Form mới dùng kiểm tra phiên bản, lý do và lịch sử thay đổi; không sửa snapshot gói, giá, thời hạn hoặc số quyền lợi đã cam kết. Kỳ đã sinh task giữ nguyên. Chu kỳ thuộc commitment/policy được khóa; lịch cố định giữ số kỳ và ngày đã sinh việc. Kỹ năng KTV được quản lý bằng API hiện có, chưa bổ sung suy luận kỹ năng từ model hoặc tự phân công.

Người dùng yêu cầu chỉ sửa code, không chạy thêm các bước kiểm thử/build/nghiệm thu trong lần bổ sung này. Xem [checklist mới](../reports/2026-12-26-tenant-admin-ui-adjustments.md).
