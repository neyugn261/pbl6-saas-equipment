# Bàn giao Tenant Admin ngày 26/12/2026

## Kết quả

Tiếp tục phần việc local ngày trước, hoàn thiện tổng quan doanh nghiệp theo hướng gọn hơn và nối các trang quản trị với dữ liệu thật. Chưa commit, push hoặc merge. Không thay đổi apps/mobile.

Tổng quan giữ bốn chỉ số hiện tại, hai khu vực công việc và một biểu đồ. Chi tiết và xuất dữ liệu chuyển sang các trang chuyên môn. Hàng chờ quyết định luôn ghi rõ phạm vi toàn doanh nghiệp, còn số liệu vận hành và biểu đồ theo chi nhánh đã chọn. Bộ lọc dashboard lưu trên URL.

## Trang để demo

Đăng nhập bằng tài khoản Tenant Admin demo hiện có. Mật khẩu lấy từ cấu hình demo local, không ghi mật khẩu vào tài liệu.

| Trang | Đường dẫn | Nội dung cần thử |
| --- | --- | --- |
| Tổng quan | /app/dashboard | Đổi chi nhánh, đổi 3/6/12 tháng, bấm từng chỉ số, quay lại. Bảo trì đã sinh WO nhưng quá hạn vẫn xuất hiện trong phần cần chú ý. |
| Bảo trì quá hạn | /app/organization/attention?kind=maintenance | Chọn chi nhánh, đối chiếu số tổng với dashboard, mở WO hoặc lịch thiết bị, xuất CSV/Excel. |
| Tồn dưới định mức | /app/organization/attention?kind=stock | Xem phụ tùng, kho, khả dụng, tối thiểu, lượng thiếu. Lọc chi nhánh và xuất kết quả. |
| Ngoại lệ phân bổ | /app/organization/service-branches | Tìm hồ sơ, xem căn cứ đề xuất, chọn chi nhánh, nhập lý do. Không chuyển ca đã bắt đầu giữa chi nhánh. |
| Danh sách chi nhánh | /app/organization/branches | Số nhân viên chính, số cơ sở phụ trách, tìm kiếm và xuất dữ liệu. |
| Hồ sơ chi nhánh mẫu | /app/organization/branches/00000000-0000-4000-8000-000000000301 | Tab nhân viên, địa điểm, thiết bị đã bán, chỉ định riêng, yêu cầu, WO, bảo trì và kho. Mỗi tab đọc service sở hữu dữ liệu. |
| Khách hàng | /app/customers | Thông tin liên hệ, số cơ sở, máy, bảo hành và yêu cầu mở. CSV/Excel có số liệu tương ứng danh sách. |
| Nhân viên | /app/organization/users | Giữ tạo/mời/gán chi nhánh và quản lý hiện có. Bổ sung xuất dữ liệu theo lọc. |
| Thiết bị | /app/equipment | Cột chi nhánh bán, chỉ định tiếp nhận; lọc khoảng ngày hết hạn bảo hành; chọn cột và xuất dữ liệu. |
| Hồ sơ thiết bị mẫu | /app/equipment/00000000-0000-4000-8000-000000001105 | Cấu hình chi nhánh cho yêu cầu tương lai, lý do, lịch sử. Thử hai tab để kiểm tra chống ghi đè. Chi nhánh bán đã ghi nhận được giữ nguyên. |
| Nhập lô | /app/bulk-handovers | Workbook nhận soldBranchCode và serviceBranchCode. Không có mã thì không gọi API chi nhánh chỉ để đối chiếu file. Backend vẫn xác thực dữ liệu được gửi. |
| Yêu cầu dịch vụ mẫu | /app/service-requests/5e39e3ad-773a-4dd0-a49d-afc03a17616a | Phản hồi khách, chi phí nội bộ, phiên bản cũ, người ghi, lý do sửa và kiểm tra xung đột. |
| Kho | /app/inventory/warehouses | Mở kho, vào đề xuất, xem tồn và giá vốn tham khảo trước khi duyệt. Giữ quy trình nhập/xuất/reservation hiện có. |
| Báo cáo | /app/reports | Thời gian/chi nhánh, báo cáo WO, bảng chất lượng và đối chiếu chi phí, Excel/CSV toàn bộ kết quả lọc. |
| Gói dịch vụ | /app/subscription | Kiểm tra luồng gói và đề xuất nâng cấp đang có sau thay đổi điều hướng. Không viết lại hợp đồng đợt này. |

Các trang kho, bảo trì, thuê bao, WO và hồ sơ cũ được kiểm tra hồi quy hoặc nối dữ liệu. Không có nghĩa tất cả đã được thiết kế lại toàn bộ trong đợt này.

## Dữ liệu demo

Giữ backend chạy, tại thư mục gốc dùng lệnh sau nếu cần bổ sung phản hồi và chi phí mẫu.

```powershell
node --env-file=.env scripts/demo/tenant-admin-quality.cjs
```

Script chỉ gọi API localhost, đăng nhập bằng SEED_DEMO_PASSWORD và tài khoản trong catalogue demo. Chọn yêu cầu đã CLOSED của khách demo, chỉ thêm khi chưa có phản hồi/chi phí. Không reset database, không sửa phản hồi cũ hoặc duyệt báo giá giả.

Trong lần chạy ngày 26/12, script dùng SR-2026-0006, ID 5e39e3ad-773a-4dd0-a49d-afc03a17616a, Customer Admin factory.admin@demo.local. Chi phí mẫu của ca là 320.000 đồng gồm hai giờ công và một chuyến di chuyển. Nếu dữ liệu đã có, script giữ nguyên số thực tế.

Khách xem hồ sơ tương ứng tại /portal/requests/:id. Chỉ Customer Admin của đúng khách được đánh giá yêu cầu CLOSED. Khách không có API đọc chi phí nội bộ. Chủ doanh nghiệp đọc được giá vốn phụ tùng để duyệt đề xuất kho; Service Manager không có quyền kho vẫn bị ẩn giá vốn. Quyền xem này không cấp thêm quyền nhập/xuất.

## Dữ liệu và nghiệp vụ đã bổ sung

- Asset lưu chi nhánh bán và chỉ định tiếp nhận riêng, có audit và kiểm tra phiên bản. Máy cũ chưa biết nơi bán được giữ trống. Thứ tự tiếp nhận yêu cầu mới là chỉ định máy, chi nhánh địa điểm, rồi chi nhánh bán. Đơn vị được chỉ định đã dừng hoạt động đưa hồ sơ về ngoại lệ, không ngầm đổi trách nhiệm.
- WO tiếp nhận sự kiện phân bổ lần đầu cho lệnh chưa có chi nhánh, CREATED và chưa phân công. Dùng inbox chống trùng, khóa và kiểm tra lại điều kiện trước khi ghi. Có kiểm thử trường hợp lệnh đã thay đổi trong lúc chờ khóa.
- Service Request sở hữu phản hồi và lịch sử chi phí nội bộ. Phản hồi chỉ một lần, chi phí lưu thêm phiên bản. Tiền nội bộ dùng số nguyên VND, không tính bằng thời gian mở WO.
- Organization cung cấp số cơ sở/liên hệ/nhân viên từ database của mình. Số máy và số yêu cầu được lấy qua API của Asset/Service Request, không truy vấn chéo database.
- Các danh sách được bổ sung export tải toàn bộ kết quả theo bộ lọc, không chỉ trang đang mở. Phát hiện tổng số hoặc ID trùng thay đổi trong lúc tải để yêu cầu xuất lại. Đây chưa phải snapshot transaction xuyên nhiều service.

## Kết quả kiểm tra

| Kiểm tra | Kết quả |
| --- | --- |
| Web test | 359/359 đạt. Cập nhật stub component mới; kiểm tra bộ lọc ngày theo nhãn; kiểm tra dashboard chỉ hiện vai trò thực có. |
| Backend tập trung | 30 ca đạt, gồm phản hồi/chi phí 11, trách nhiệm thiết bị 5, bảo trì 4, báo cáo/phân bổ WO 6, hiển thị giá vốn 4. |
| HTTP thiết bị | 11/11 ca đạt, test dùng fake upstream phân giải chi nhánh thay vì gọi dịch vụ thật. |
| API local | 24 điều kiện đạt, gồm khác khách, không được xem giá vốn nội bộ, phản hồi không hợp lệ/ghi đè, phiên bản cũ, phạm vi chi nhánh và số bảo trì tổng/danh sách. |
| UI local | 15 đường dẫn ở 1440px và 390px, thêm 8 tab chi nhánh mỗi khung. Không phát hiện lỗi tải API, error boundary hoặc tràn ngang toàn trang ở các lượt kiểm tra. Đã xem ảnh dashboard, báo cáo, form cấu hình/chi phí và trang cảnh báo. |
| Web build/typecheck | Đạt. Vite còn cảnh báo bundle lớn và import động không tách được một module có sẵn. |
| Backend typecheck | Asset, Organization, Service Request, Maintenance, Inventory và Work Order đạt. Cập nhật test double Work Order còn thiếu hai phương thức context tùy chọn. |
| Backend lint | Sáu service liên quan đạt. |
| Web lint | Các component kiểm tra riêng đạt. Lint toàn web còn lỗi có sẵn tại src/features/inventory/ReceiptPositions.tsx dòng 13, react-refresh/only-export-components. Không sửa file đó trong đợt này. |
| Schema/migration | Asset và Service Request không có sai lệch giữa schema và chuỗi migration. Migration bổ sung đã áp dụng local, không reset DB. |
| Git diff check | Đạt. Chưa commit/merge. |

## Giới hạn và bước tiếp theo

1. Bạn demo các trang trên và chốt mức độ gọn của dashboard, nhãn chỉ số, cột danh sách, form chi phí và quyền nhìn dữ liệu.
2. TA-43 hiện lấy giá khách đã duyệt từ Cost Estimate tại Service Request. Chưa hợp nhất tất cả phương án có phí ký tại WO theo ADR 0034. Không dùng tổng này để tuyên bố doanh thu, lợi nhuận hoặc tiền đã thu. Nếu cần báo cáo đầy đủ cho ca tại hiện trường, phải bổ sung contract đọc/snapshot phương án được ký giữa WO và báo cáo.
3. Chưa chạy nghiệm thu đầu cuối RabbitMQ bằng nhiều tiến trình thật cho sự kiện phân bổ, hoặc kiểm thử tải lớn. Unit test đã kiểm tra điều kiện ghi, producer, inbox trùng và hồ sơ thay đổi trong lúc chờ khóa.
4. Chưa kiểm thử toàn bộ dịch vụ, mọi role, mọi trình duyệt hoặc mọi tình huống mất mạng. Không xem kết quả mở trang là nghiệm thu toàn bộ nghiệp vụ sửa chữa/bàn giao hiện có.
5. Nhóm xử lý lỗi lint có sẵn của ReceiptPositions trước khi yêu cầu toàn repo lint xanh. Tối ưu bundle là việc riêng, không làm thay đổi luồng nghiệp vụ.
6. Khi được yêu cầu commit/merge, kiểm tra lại remote và xung đột. Lượt này giữ các thay đổi ở local.

Thiết kế và API tương ứng ở [ADR 0036](../decisions/0036-tenant-admin-service-overview.md), [API bổ sung](../api/tenant-admin-service-quality.md) và [theo dõi phạm vi đã chốt](../plans/tenant-admin-approved-work.md).

## Điều chỉnh bổ sung ngày 26/12 — chưa chạy kiểm thử

Theo phản hồi tiếp theo, hồ sơ chi nhánh bỏ hai section thiết bị và gộp WO vào section yêu cầu; lịch sử bảo trì được gộp vào trang bảo trì định kỳ; sửa độ rộng bảng máy; bỏ KPI/so sánh KTV khỏi báo cáo; thêm form kỹ năng và điều chỉnh lịch/nội dung bảo trì từng máy. Phạm vi bảo trì giữ nguyên cam kết gốc. Xem [checklist và phần chưa làm](2026-12-26-tenant-admin-ui-adjustments.md).

Người dùng yêu cầu chỉ sửa code, không chạy thêm test/build. Các kết quả kiểm tra ghi phía trên thuộc phiên trước, không dùng để kết luận cho phần bổ sung này.
