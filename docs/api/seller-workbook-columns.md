# Workbook hậu mãi — từ điển cột

> Xem [quy tắc sau khi nhập](../user-guide/equipment-delivery-methods.md). Trạng thái bên bán khai trong Excel độc lập với trạng thái phiếu bàn giao lập riêng.

Owner: Huy, Asset/Web. Mẫu XLSX tải từ **Hồ sơ đăng ký thiết bị → Nhập lô CSV / XLSX**.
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
| siteCode | Bắt buộc, duy nhất trong doanh nghiệp bán thiết bị. Dùng cùng customerCode đã khai báo cho cơ sở. | KH-0001-CS-01 |
| siteName | Bắt buộc | Nhà máy Bình Dương |
| siteAddress | Bắt buộc | KCN Sóng Thần |
| contactCode | Bắt buộc khi khai báo liên hệ; duy nhất theo Customer | LH-0001 |
| contactName | Bắt buộc khi có contactCode | Nguyễn An |
| contactPosition | Tùy chọn | Quản lý thiết bị |
| contactPhone | Tùy chọn, Text | 0900000001 |
| contactEmail | Tùy chọn; email chỉ giúp chẩn đoán tài khoản, không cấp quyền ký | an@example.test |
| handoverContact | YES/NO. YES đánh dấu liên hệ chính của khách trong Organization. Mỗi khách có tối đa một mã liên hệ chính trong lô. | YES |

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
| manufacturerCode | Bắt buộc. Mã hãng trong doanh nghiệp | APPLE |
| manufacturerName | Bắt buộc khi tạo hãng mới | Apple |
| categoryCode | Bắt buộc; mã loại ổn định cho Inventory | PHONE |
| categoryName | Bắt buộc khi tạo loại mới. Loại có thể dùng cho nhiều hãng | Điện thoại |
| modelCode | Bắt buộc. Mã model trong hãng, gắn với loại khai báo trên dòng | IPH15 |
| modelName | Bắt buộc khi tạo model mới | iPhone 15 |
| displayName | Tên riêng của máy theo serial. Bỏ trống để giao diện hiển thị tên model trong danh mục. | Máy siêu âm khu A |
| assetCode | Bắt buộc, mã tài sản duy nhất trong tenant, Text | TS-0001 |
| serialNumber | Bắt buộc; duy nhất theo Model trong tenant, Text | 000000000001 |
| purchaseDate | Tùy chọn; ngày đã diễn ra, không thay mốc bảo hành | 2026-10-15 |
| actualHandoverDate | Chỉ điền ngày bàn giao đã diễn ra; bỏ trống cho dự kiến | 2026-11-01 |
| installationDate | Ngày lắp đặt thực tế, chỉ dùng với CUSTOMER_SITE | 2026-11-03 |
| commissionedDate | Ngày đưa vào sử dụng thực tế, chỉ dùng với CUSTOMER_SITE | 2026-11-04 |
| policyCode, policyVersion | Khóa tham chiếu điều khoản trong workbook, độc lập Model template | BH-12T, 2 |
| warrantySource | Dùng FILE hoặc để trống để lấy điều khoản bảo hành từ workbook. Mẫu lịch sử 50 thiết bị dùng FILE. | FILE |
| warrantyStatus | Với hồ sơ khai báo điều khoản bên bán, điền YES/NO/UNKNOWN. YES cần một dòng WARRANTY đúng khóa và đủ thời hạn. | YES |
| maintenanceStatus | YES/NO/UNKNOWN; YES cần dòng MAINTENANCE đúng khóa; UNKNOWN không chặn bảo hành | UNKNOWN |

Bước kiểm tra dùng `/bulk-handovers/catalog-preview` để xác định hãng, loại và model
cần tạo trong doanh nghiệp đang đăng nhập. Khi xác nhận nhập dòng hợp lệ, Asset
tạo danh mục còn thiếu cùng với thiết bị và hồ sơ nháp. Mã đã có được dùng lại
nếu thông tin khớp. Nếu cùng mã khác tên, khác phân loại hoặc đã ngừng dùng,
hệ thống báo lỗi theo dòng. Model cũ có tên hãng và loại khớp có thể được nối với
mã danh mục chuẩn trong file. Danh mục đang chờ xử lý trùng nhãn cần được đối chiếu.
Organization vẫn sở hữu thông tin khách, cơ sở, vị trí và liên hệ.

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
## CSV một dòng cho mỗi máy

Từ **Khách hàng & thiết bị → Thiết bị → Nhập lô CSV / XLSX**, chọn **Tải mẫu CSV**.
CSV gộp thông tin theo từng máy và dùng chung quy trình đối chiếu với XLSX ba sheet.
Lặp mã và thông tin khách, cơ sở, liên hệ theo từng máy thuộc cùng địa điểm.
Nếu cần khai báo nhiều liên hệ cho một cơ sở, dùng XLSX để khai báo riêng từng liên hệ.
Lưu CSV UTF-8, phân cách bằng dấu phẩy. Định dạng cột mã, điện thoại và serial là
Text trước khi nhập chúng vào Excel để giữ số 0 đầu.

| Nhóm | Cột CSV |
|---|---|
| Khách và cơ sở | `customerCode`, `customerName`, `siteCode`, `siteName`, `siteAddress` bắt buộc. Có thể bổ sung `taxCode`, `customerAddress`. Mỗi mã cơ sở chỉ thuộc một khách trong doanh nghiệp. |
| Quản trị viên khách hàng | `customerAdminName`, `customerAdminEmail` tùy chọn theo `customerCode`. Khi khai báo phải đủ cả hai cột và thống nhất giữa các cơ sở. Servio lưu trong hồ sơ tiếp nhận để Tenant Admin đối chiếu và mời tài khoản đại diện. Việc nhập thông tin chưa cấp quyền hoặc gửi email. |
| Liên hệ và vị trí | `contactCode`, `contactName`, `contactPosition`, `contactPhone`, `contactEmail`, `handoverContact`, `locationCode`, `locationName`. Điền mã liên hệ khi khai báo người liên hệ. Điền tên vị trí khi có mã vị trí. |
| Cây vị trí lắp đặt | `locationPath` tùy chọn. Mỗi cấp có dạng `TYPE\|CODE\|NAME`, phân cách các cấp bằng `>` từ cha đến con. Ví dụ `AREA\|KT\|Khu kỹ thuật>ROOM\|P01\|Phòng 01`. Loại hợp lệ gồm `BUILDING`, `FLOOR`, `ROOM`, `AREA`. Mã cấp cuối phải trùng `locationCode`, tên phải khớp `locationName` nếu có. |
| Thiết bị | `manufacturerCode`, `categoryCode`, `modelCode`, `assetCode`, `serialNumber` bắt buộc. Điền `manufacturerName`, `categoryName`, `modelName` khi cần tạo danh mục tương ứng. `displayName` là tên của máy. |
| Chứng từ và ngày | `deliveryMethod` bắt buộc. `purchaseDate`, `actualHandoverDate`, `documentNo`, `documentDate`, `deliveryEvidence` theo hồ sơ thực tế. Dùng `installationDate`, `commissionedDate` khi bàn giao tại cơ sở. Biên bản ký sẵn cần đủ số, ngày và căn cứ để nhân viên đối chiếu khi hoàn tất. |
| Trạng thái bên bán ghi nhận | Dùng `DELIVERED` hoặc `PENDING`. Với `PENDING`, để trống ngày giao thực tế. Với `DELIVERED`, cần ngày giao thực tế để hoàn tất khi nhập lô. Các mẫu cũ chưa có cột này vẫn đọc được. |
| Tham chiếu điều khoản | Dùng `warrantySource=FILE` hoặc để trống để đọc điều khoản ở các cột `warranty*`. Điền `warrantyStatus` là `YES`, `NO` hoặc `UNKNOWN`. `maintenanceStatus` mặc định `UNKNOWN`. Với dịch vụ khai báo `YES`, điền `policyCode` và `policyVersion` của điều khoản tương ứng. |
| Bảo hành đã ghi trên chứng từ | `warrantyProvider`, `warrantyDurationMonths`, `warrantyEffectiveDate`, `warrantyEndDate`, `warrantyScope`, `warrantyCoveredCauses`, `warrantyExclusions`, `warrantyCustomerTerms`, `warrantyAppendix`. Với `YES`, điền thời hạn hoặc ngày kết thúc hợp lệ. Nếu bỏ trống `warrantyEffectiveDate`, hệ thống dùng `actualHandoverDate`. Cùng mã và phiên bản vẫn có thể có ngày bảo hành khác nhau theo từng máy. |
| Bảo trì đã cam kết | `maintenanceProvider`, `maintenanceDurationMonths`, `maintenanceEffectiveDate`, `maintenanceEndDate`, `maintenanceScope`, `maintenanceCoveredCauses`, `maintenanceExclusions`, `maintenanceCustomerTerms`, `maintenanceCount`, `maintenanceFrequencyValue`, `maintenanceFrequencyUnit`, `maintenanceFixedDates`, `maintenanceAppendix`. |

Bộ [demo hiện hành](../user-guide/catalogue-demo-walkthrough.md) tải trên giao diện có sáu thiết bị. Phần sau chỉ dùng để đối chiếu dữ liệu cũ.

### Mẫu lịch sử 50 máy

Hai mẫu cũ dùng chung 50 máy giả lập, 10 máy cho mỗi công ty và 2 máy cho mỗi phòng. Mỗi máy có hãng, loại, model và sê-ri riêng theo định danh thiết bị vật lý. Mỗi công ty có họ tên và email đại diện mẫu. XLSX khai báo hai trường đại diện trong sheet **Khách hàng và cơ sở**, còn `locationPath` nằm trong sheet **Thiết bị bàn giao**.

Mẫu dùng bốn model thuộc ba nhóm Tivi, Máy lạnh và Tủ lạnh. Khi xác nhận nhập, Servio tự tạo hãng, loại và model chưa có nếu tệp khai báo đủ mã và tên. Quyền lợi bảo hành được lưu theo từng máy từ điều khoản 12 hoặc 24 tháng trong tệp. Mẫu dùng ngày giao thực tế làm mốc tính. Mã `DMX-*` tách lô mẫu này khỏi các lô `MAU-*` đã nhập. Khi nhập lại cùng lô `DMX-*`, ngày mua hay ngày giao khác hồ sơ đã lưu sẽ được báo xung đột theo dòng.

### Tùy chọn dùng chính sách model đã công bố

Tệp đã chủ động khai báo `warrantySource=MODEL` dùng phiên bản mặc định đã công bố của model ở lúc đối chiếu. Điền `purchaseDate` và để trống `warrantyStatus` cùng điều khoản bảo hành riêng. Tùy chọn này cần model đã được cấu hình. Các mẫu mới lấy bảo hành từ tệp theo `FILE`.

Định dạng đích theo handoff v2 dùng các nhóm khách, cơ sở, liên hệ, thiết bị,
chứng từ và ngày ở trên. Điền `purchaseDate` để backend chọn mapping và phiên bản
tại ngày mua sau khi nhóm chốt mốc áp dụng. Giữ `actualHandoverDate` riêng cho chính
sách bắt đầu ngày giao. Với mốc nghiệm thu, lấy ngày thực tế từ luồng xác nhận.
Giữ điều khoản bảo trì riêng nếu có. Bộ chính sách mẫu thu thập từ website thuộc
Master Data. Mỗi điều khoản tham khảo cần ghi rõ nguồn và được duyệt trước khi
dùng làm chính sách của doanh nghiệp demo.

| Sheet Master Data theo v2 | Cột cần chuẩn bị |
|---|---|
| Chính sách bảo hành | `policyCode`, `policyName`, `manufacturerCode`, `categoryCode`, `policyVersion`, `effectiveFrom`, `effectiveTo`, `provider`, `durationMonths`, `startDateBasis`, `scope`, `coveredCauses`, `exclusions`, `customerTerms`, `sourceReference`. Có thể lưu URL và ngày thu thập trong dữ liệu nguồn mẫu. |
| Model và mapping | `manufacturerCode`, `manufacturerName`, `categoryCode`, `categoryName`, `modelCode`, `modelName`, `policyCode`, `mappingEffectiveFrom`. |

Backend hiện tại hỗ trợ điều khoản ghi trong file. Để nhập CSV bán mới chỉ bằng
mã model, cần bổ sung API chọn phiên bản theo ngày nghiệp vụ, kiểm tra mapping
và chốt snapshot giống kết quả đã duyệt ở bước đối chiếu.
CSV hiện tại dùng `documentNo` làm mã chứng từ. Nếu muốn lưu hệ thống nguồn,
mã đơn hàng và mã hóa đơn thành ba trường riêng, cần mở rộng hợp đồng nhập và
trường lưu của Asset.
