# Workbook hậu mãi — từ điển cột

Owner: Huy, Asset/Web. Workbook XLSX trống và ví dụ tải tại `/app/bulk-handovers`.
Workbook có đúng ba sheet dữ liệu bên dưới. Không đổi tên sheet hoặc header.
Mọi mã, serial, số thuế, số điện thoại là **Text**, giữ `000001`; XLSX mẫu dùng
inline string. Nếu Excel đã xóa số 0 trước khi lưu thì hệ thống không thể khôi phục.
Ngày dùng `YYYY-MM-DD`; ngày Excel được chuyển đổi, không suy diễn chuỗi ngày mơ hồ.
Giới hạn 5 MB/file, 2.000 dòng thiết bị. JSON HTTP được giới hạn 6 MB ở Gateway/Asset.

## Khách hàng và cơ sở

| Cột | Điều kiện / ý nghĩa | Ví dụ |
|---|---|---|
| customerCode | Bắt buộc; mã Customer trong tenant, không phải tenant code | KH-0001 |
| customerName | Bắt buộc; nhất quán cho cùng customerCode | Công ty An Phát |
| taxCode | Tùy chọn, Text | 0310000001 |
| customerAddress | Tùy chọn | Quận 1 |
| siteCode | Bắt buộc; khóa cùng customerCode | CS-0001 |
| siteName | Bắt buộc | Nhà máy Bình Dương |
| siteAddress | Bắt buộc | KCN Sóng Thần |
| contactCode | Bắt buộc khi có contactName; duy nhất theo Customer, không dùng chung ID giữa hai khách | LH-0001 |
| contactName | Tùy chọn; có liên hệ thì cung cấp mã ổn định | Nguyễn An |
| contactPosition | Tùy chọn | Quản lý thiết bị |
| contactPhone | Tùy chọn, Text | 0900000001 |
| contactEmail | Tùy chọn; email chỉ giúp chẩn đoán tài khoản, không cấp quyền ký | an@example.test |
| handoverContact | YES/NO; vai trò liên hệ chứng từ, không tự tạo Identity account | YES |

Organization sở hữu các mã trên. Web lookup trước, tạo phần thiếu bằng REST rồi
lookup lại sau lỗi/mất phản hồi. Không tự ghi hoặc đọc database Organization từ Asset.

## Thiết bị bàn giao

| Cột | Điều kiện / ý nghĩa | Ví dụ |
|---|---|---|
| documentNo | Tùy chọn; bắt buộc khi xác nhận biên bản ký sẵn | BB-0001 |
| documentDate | Ngày chứng từ; bắt buộc cho ký sẵn, không phải ngày bấm xác nhận | 2026-11-01 |
| deliveryMethod | Bắt buộc, STORE hoặc CUSTOMER_SITE | CUSTOMER_SITE |
| deliveryEvidence | Căn cứ gốc; bắt buộc cho nhánh biên bản đã ký | Biên bản có chữ ký lưu tại hồ sơ |
| customerCode, siteCode | Bắt buộc; trỏ đến sheet khách và cơ sở | KH-0001, CS-0001 |
| locationCode | Tùy chọn; khóa theo customerCode + siteCode | VT-0001 |
| locationName | Cần khi tạo location mới | Dây chuyền A |
| manufacturerCode | Bắt buộc; mã hãng đã đối chiếu trong tenant | APPLE |
| manufacturerName | Nhãn tham khảo; không tạo/join gần đúng | Apple |
| categoryCode | Bắt buộc; mã loại ổn định cho Inventory | PHONE |
| categoryName | Nhãn tham khảo; loại có thể dùng cho nhiều hãng | Điện thoại |
| modelCode | Bắt buộc; Model phải khớp hãng + loại trong tenant | IPH15 |
| modelName | Nhãn tham khảo; không thay Model code | iPhone 15 |
| assetCode | Bắt buộc, mã tài sản duy nhất trong tenant, Text | TS-0001 |
| serialNumber | Bắt buộc; duy nhất theo Model trong tenant, Text | 000000000001 |
| purchaseDate | Tùy chọn; ngày đã diễn ra, không thay mốc bảo hành | 2026-10-15 |
| actualHandoverDate | Chỉ điền ngày bàn giao đã diễn ra; bỏ trống cho dự kiến | 2026-11-01 |
| policyCode, policyVersion | Khóa tham chiếu điều khoản trong workbook, độc lập Model template | BH-12T, 2 |
| warrantyStatus | YES/NO/UNKNOWN; trống = UNKNOWN; YES cần một dòng WARRANTY đúng khóa và đủ thời hạn | YES |
| maintenanceStatus | YES/NO/UNKNOWN; YES cần dòng MAINTENANCE đúng khóa; UNKNOWN không chặn bảo hành | UNKNOWN |

Backend `/seller-intake/resolve-codes` ánh xạ mã Organization qua REST và Model bằng
catalog Asset. Model/hãng/loại đang chờ đối chiếu không được nối tự động. ID do client
nhét trong `data` bị thay bằng kết quả backend; nhập chính thức vẫn kiểm tra scope.

## Điều khoản dịch vụ

| Cột | Điều kiện / ý nghĩa | Ví dụ |
|---|---|---|
| policyCode, policyVersion | Khóa theo workbook, bắt buộc khi Equipment tham chiếu | BH-12T, 2 |
| serviceType | WARRANTY, MAINTENANCE hoặc NONE; không trùng cùng khóa + serviceType | WARRANTY |
| provider | Bên cung cấp dịch vụ | Bên bán |
| durationMonths | Số tháng nguyên dương cho WARRANTY nếu thiếu endDate; cộng tháng theo lịch, chặn ngày vượt tháng | 12 |
| effectiveDate | Ngày hiệu lực; thiếu thì dùng actualHandoverDate cho bảo hành | 2026-11-01 |
| endDate | Ngày kết thúc; có thể thay durationMonths | 2027-11-01 |
| scope | Nội dung/phạm vi quyền lợi của chính serial | Lỗi linh kiện |
| coveredCauses | Chứng từ nguyên nhân được bảo hành; free text cần người xét duyệt SR ghi lý do | Lỗi nhà sản xuất |
| exclusions | Điều khoản loại trừ | Va đập |
| customerTerms | Điều khoản riêng gửi khách | Tiếp nhận theo chứng từ BB-0001 |
| maintenanceCount | Số lần cam kết 1–2.000; nếu kèm fixedDates phải bằng số ngày duy nhất | 2 |
| frequencyValue, frequencyUnit | Thông tin chu kỳ theo chứng từ; không tự tạo lịch vô hạn | 12, MONTH |
| fixedDates | Ngày YYYY-MM-DD tách bằng `;`, `,` hoặc xuống dòng, không trùng, nằm trong kỳ cam kết | 2026-12-01;2027-01-01 |
| appendix | Dẫn chiếu phụ lục gốc | PL-01 |

Cam kết số lần/ngày cố định được lưu trong snapshot và bàn giao qua event/API cho
Maintenance; `WAITING_PLANNING` chưa có nghĩa đã tạo Plan hoặc Task.

## Chẩn đoán và nhập lại

NEW = mới; EXISTING = nối đúng hồ sơ đã có; DUPLICATE = lặp cùng định danh trong
workbook; CONFLICT = identity/chủ sở hữu/nội dung mâu thuẫn; MISSING_INFORMATION =
thiếu/sai tham chiếu hoặc trường bắt buộc. Mỗi lỗi có sheet, dòng vật lý, cột, thông
báo và cách sửa. Xác nhận phần hợp lệ; giữ file lỗi, sửa rồi nạp lại với key mới.
Mất phản hồi phải dùng nút gửi lại đúng lô đã lưu với cùng Idempotency-Key/payload;
không sửa lô đang chưa rõ kết quả. Hồ sơ đã có quyền lợi không bị áp dụng lại.
