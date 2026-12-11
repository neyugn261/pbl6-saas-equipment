# ADR 0026 — Điều khoản bảo hành và bảo trì theo lô/model

Ngày: 2026-12-10. Trạng thái: triển khai theo yêu cầu nghiệp vụ của chủ dự án.
Điều chỉnh ADR 0018 cho dữ liệu nhập mới; giữ lịch sử và snapshot cũ.

## Nguồn dữ liệu và định danh

- Lô nghiệp vụ được nhận diện bằng `tenant + customer + batchCode`. Mã lô không phải UUID của lần upload (`bulk_handovers.id`). Nhập bổ sung dùng lại mã lô.
- Model là danh mục kỹ thuật. Cùng model ở hai lô có thể có thời hạn, phạm vi, điều kiện và số lần bảo trì khác nhau.
- Một lô có nhiều model. Cùng lô/model nhưng điều khoản khác nhau được tách nhóm; không chọn ngẫu nhiên điều khoản đầu tiên.
- Giữ nguồn chứng từ, mã/phiên bản điều khoản và snapshot trong `equipment_registrations.imported_commitment`. Trường `batchCode` bổ sung vào JSON hiện có, không cần migration hoặc sao chép lịch sử cũ thành lô giả.
- Snapshot bảo hành đã xác lập có mã lô và nguồn chứng từ. Hồ sơ nhập không có mã lô từ trước được hiển thị riêng là hồ sơ cũ; nhập workbook mới phải có mã lô.

## Bảo hành

Input chứa điều khoản WARRANTY theo mã/phiên bản; có thể giới hạn thêm theo mã lô, hãng, loại và model. CSV hỗ trợ điều khoản ngay trên từng dòng. Backend tính quyền lợi từ source snapshot, không tin ngày bảo hành do giao diện tự tính.

`startBasis`: `HANDOVER` (mặc định nếu không có ngày hiệu lực cố định), `PURCHASE`, hoặc `FIXED`. Chưa có ngày bàn giao thực tế thì giữ cam kết, chưa tự đặt ngày hiệu lực. Thời hạn theo tháng tuân theo quy tắc hiện hành `warrantyEnd`: ngày kết thúc tính bao gồm, bằng mốc kỷ niệm trừ một ngày. Ngày kết thúc được khai báo rõ trong input được giữ nguyên.

Trang model hiển thị điều khoản đã nhập, nhóm theo lô/khách hàng/điều khoản, cùng danh sách serial. Các phiên bản model cũ chỉ dùng để xem lịch sử. Các thao tác tạo, sửa, phát hành, tái kích hoạt và nghỉ dùng chính sách model qua HTTP trả `410 POLICY_IMPORT_REQUIRED`. Workbook mới không được chọn bảo hành mặc định của model.

## Bảo trì

Maintenance đọc cam kết qua API Asset hoặc snapshot event trong database do chính Maintenance sở hữu. Không đọc trực tiếp `asset_db`.

Hàng đợi nhóm theo khách hàng, lô, model, cơ sở và nội dung điều khoản. Mã nhóm do backend tính; mã nhóm sai hoặc thiết bị thuộc hồ sơ khác bị từ chối. Nhóm cùng lô/model có nhiều cơ sở được tách để xử lý theo phạm vi phục vụ.

- `countBasis = PER_EQUIPMENT`: số lần cho mỗi thiết bị. Không tự hiểu số lần cho cả lô thành quyền lợi trên từng serial; input khác cách tính này cần đối chiếu trước khi nhập.
- Có `fixedDates`: sử dụng đúng các ngày; số lần phải khớp.
- Có số lần, chu kỳ và mốc hiệu lực: ánh xạ lịch cho từng serial; kỳ đầu theo `firstDueDate` nếu nguồn có, hoặc sau một chu kỳ kể từ mốc hiệu lực.
- Chỉ có số lần: cho phép ghi nhận cam kết, yêu cầu bổ sung chu kỳ/ngày thực hiện cho cả nhóm. Không tự đặt chu kỳ sáu tháng.
- Số lần, ngày và chu kỳ có trong nguồn luôn được ưu tiên. Giá trị thay thế trong request không được ghi đè quyền lợi đã nhập.
- Giới hạn ngày kết thúc lấy từ cam kết, gồm `durationMonths` nếu không có `endDate`. Không mặc định ràng buộc với hạn bảo hành.
- Kế hoạch vẫn lưu trên từng thiết bị để giữ lịch sử và liên kết Work Order. Thao tác UI thực hiện cho cả nhóm; trang từng thiết bị dẫn về lập lịch theo lô.
- Gửi lại cùng cấu hình trả các kế hoạch đã có. Khóa theo thiết bị và transaction trong maintenance_db ngăn tạo kế hoạch đang chạy trùng nhau. Thứ tự khóa theo ID ổn định.

## Tương thích và kiểm tra

Các endpoint đọc và snapshot cũ được giữ. Luồng nhập mới yêu cầu cập nhật file mẫu với `batchCode`; không tự gán mã upload cho hồ sơ cũ. Bản ghi lô vẫn là dữ liệu sau bán hàng, không mở rộng sang đơn hàng, thanh toán hoặc ERP.

Contract bổ sung: [batch-service-commitments.yaml](../api/batch-service-commitments.yaml).
Hướng dẫn thao tác: [batch-service-commitments.md](../user-guide/batch-service-commitments.md).
