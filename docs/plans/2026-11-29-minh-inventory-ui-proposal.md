# Đề xuất UI kho phụ tùng cho Minh

Ngày: 29/11/2026
Phạm vi: làm rõ yêu cầu nghiệp vụ và bố cục UI để review trước khi triển khai API/schema.

## Căn cứ hiện có trong code

- `apps/web/src/features/inventory/InventoryPages.tsx` đã có trang danh mục phụ tùng, tồn theo kho, giao dịch RECEIVE/ISSUE/RETURN/ADJUST, lịch sử thẻ kho, cách ly/kiểm tra và đối soát thao tác chưa rõ kết quả.
- `apps/web/src/features/design/StudioOperations.tsx` có hành trình mẫu “Phiếu giao nhận phụ tùng”: chọn thao tác, nhập số lượng, người giao/nhận, căn cứ, xem tác động đến tồn và xác nhận mẫu. Studio dùng dữ liệu minh họa, không ghi dữ liệu thật.
- `apps/inventory-service/prisma/schema.prisma` lưu `StockTransaction.createdAt` (thời điểm hệ thống ghi nhận) và `documentReference`. Chưa có ngày thực nhập tách biệt. `createdAt` không thể thay thế ngày hàng thực sự đến kho nếu nhập bù chứng từ cũ.
- Mẫu hiện tại là nền để mở rộng; không nên dựng một phân hệ kho hoàn toàn mới.

## Các quyết định nghiệp vụ đã ghi nhận

1. Tenant Admin tạo kho theo chi nhánh và phân công thủ kho. Mặc định một thủ kho phụ trách một kho đang hoạt động; một kho có thể có nhiều thủ kho. Tài khoản có thể tạo trước, nhưng cần được gán kho trước khi thao tác nghiệp vụ kho.
2. Không cần màn hình riêng “nhân viên chưa gán kho”. Đưa bộ lọc cần phân công vào trang nhân viên; cảnh báo khi kho đang hoạt động có hàng/việc cần xử lý mà không có thủ kho được quyền.
3. Đổi “lịch sử đổi kho” thành “lịch sử phân công thủ kho”, gồm người được phân công, kho trước/sau, người thực hiện, lúc nào và lý do. Chứng từ cũ giữ nguyên người đã ký.
4. Gọi SKU trên UI là “Mã phụ tùng”. Danh mục nhận diện một mặt hàng/biến thể; cùng mã được dùng ở các kho của cùng tenant. Hệ thống sinh mã nội bộ khi tạo mặt hàng mới và cảnh báo bản ghi có vẻ trùng.
5. Danh mục phụ tùng phục vụ tìm kiếm theo mã, mã hãng, tên, nhóm, thông số và thiết bị/model đã xác nhận tương thích. Thông tin chưa xác minh phải hiện rõ; không ngầm coi là tương thích hay không tương thích.
6. Vị trí chính cần có kệ và tầng; ô/ngăn có thể để tùy chọn. Nếu một phụ tùng nằm nhiều vị trí thì tồn phải tách theo vị trí và mọi nhập/xuất/trả/di chuyển/kiểm kê phải cập nhật đúng vị trí. Phạm vi nhiều vị trí cần được chốt trước khi mở rộng schema.
7. File nhập kho có thông tin phiếu và các dòng phụ tùng. **Ngày thực nhập** là ngày hàng thực tế nhận tại kho, lưu ở cấp phiếu và dùng chung cho các dòng trong phiếu; nếu một file chứa hàng nhận ở nhiều ngày thì tách phiếu. Thời điểm hệ thống ghi vẫn được lưu riêng, tự sinh. Mẫu XLSX đặt ngày thực nhập trong phần thông tin phiếu; CSV nhập ngày này qua phần thông tin phiếu trên màn hình để không phải lặp lại ở mỗi dòng.
8. Dòng nhập có mã phụ tùng, số lượng thực nhận, vị trí kệ/tầng (ô tùy chọn), và lô/serial/hạn dùng khi mặt hàng yêu cầu theo dõi. Mã đã có thì lấy danh mục hiện tại. Mã mới có thể tạo trong bước đối chiếu nếu người thao tác được cấp quyền; nếu không, chuyển dòng chờ người có quyền. Giữ nhập nhanh vài dòng trực tiếp cho phiếu nhỏ.
9. Khi thủ kho thiếu hàng, chính thủ kho gửi yêu cầu hỗ trợ đến thủ kho kho khác trong cùng tenant, kể cả khác chi nhánh. Thủ kho nguồn đồng ý số lượng thì lượng đó được giữ cho yêu cầu; xuất kho chuyển lượng giữ thành lượng đã xuất. Yêu cầu không tự trừ tồn.
10. Với giao trực tiếp từ kho nguồn cho kỹ thuật viên: hai thủ kho xác nhận trách nhiệm (thủ kho kho yêu cầu xác nhận nhu cầu/đồng ý giao thẳng; thủ kho kho nguồn xác nhận xuất), kỹ thuật viên xác nhận thực nhận và báo cáo số đã dùng/còn lại. Hai thủ kho đối soát kết quả. Kho nguồn giảm tồn; kho trung gian không ghi tăng rồi giảm giả.
11. Hàng hỏng hoặc chưa kiểm tra nằm ngoài lượng có thể cấp. Giao diện cần thể hiện ai kiểm tra, kết quả và hướng xử lý (đưa lại vào dùng hoặc loại bỏ); hàng hỏng không được cộng vào tồn khả dụng.
12. Chênh lệch là số hai bên xác nhận hoặc tồn hệ thống/thực tế không khớp. Không tự xóa chênh lệch bằng nút đóng chung; cần kết quả cụ thể, người xử lý, lý do và chứng từ.
13. Kiểm kê cần có mốc đếm và xử lý giao dịch phát sinh trong thời gian đếm để không ghi đè tồn mới. Chỉ báo quá hạn khi có hạn xử lý đã định nghĩa.

## UI đề xuất

### A. Trang chủ “Kho phụ tùng”

Giữ khung Workshop, màu sắc, thẻ và trạng thái tải/lỗi/chỉ đọc đang dùng. Bộ chọn kho đặt đầu trang, ghi rõ chi nhánh và phạm vi quyền của người đăng nhập. Không đưa giá vốn vào màn hình kho mặc định.

```text
Kho phụ tùng                                  [Kho: Đà Nẵng · CN Hải Châu ▾]
Tra cứu, nhận hàng và xử lý phiếu tại kho được phân công.

[Phiếu chờ xử lý 4] [Yêu cầu hỗ trợ 2] [Hàng chuyển đến 1] [Cần kiểm tra 3]

[Tồn kho] [Việc cần xử lý] [Nhập hàng] [Lịch sử]
```

Các con số là đường dẫn mở danh sách lọc đúng hồ sơ, không phải KPI trang trí. “Việc cần xử lý” nhóm theo hành động: chờ cấp, chờ nhận trả, hỗ trợ liên kho, hàng đến cần nhận và hàng chờ kiểm tra.

### B. Tồn kho và tìm phụ tùng

Thanh tìm kiếm nhận mã phụ tùng, mã hãng, tên hoặc thông số. Bộ lọc gọn: nhóm phụ tùng, thiết bị/model tương thích, còn hàng, vị trí. Chỉ dùng các trường tương thích đã có dữ liệu; trường chưa xác minh phải có trạng thái riêng.

| Mã phụ tùng | Tên / thông số | Tương thích | Khả dụng | Đang giữ | Cách ly | Vị trí |
|---|---|---|---:|---:|---:|---|
| PT-000123 | Bộ nguồn 24V–5A | Model X, Y · đã xác minh | 8 cái | 2 cái | 1 cái | A03 / Tầng 02 |

Mở một dòng để xem chi tiết phụ tùng, tồn theo kho/vị trí, lần nhập gần nhất (ngày thực nhập), giao dịch gần đây và các phiếu liên quan. Nút tác vụ nên là “Nhập hàng”, “Điều chỉnh/kiểm kê” hoặc “Xem phiếu”, theo quyền.

### C. Luồng nhập file

Thiết kế dạng 3 bước, theo mẫu giao diện wizard/preview hiện có trong registration:

1. **Thông tin phiếu:** kho nhận, số chứng từ nguồn, ngày thực nhập, nguồn hàng/ghi chú. Hiển thị thêm “Thời điểm ghi hệ thống” sau khi xác nhận, chỉ đọc.
2. **Chọn file và đối chiếu:** hỗ trợ XLSX/CSV; hiển thị tổng dòng, hợp lệ, cần sửa, mã phụ tùng mới, dòng trùng/nghi vấn. Có thể sửa dữ liệu tại preview; dòng lỗi không bị bỏ âm thầm.
3. **Xác nhận nhập:** tóm tắt số lượng theo mặt hàng và vị trí; nói rõ dòng nào sẽ tăng tồn, dòng nào còn chờ. Chỉ xác nhận mới ghi giao dịch; gửi lại cùng yêu cầu không cộng lần hai.

Các cột dòng: mã phụ tùng, số lượng thực nhận, kệ, tầng, ô/ngăn tùy chọn, mã lô/serial/hạn dùng tùy cấu hình mặt hàng, tình trạng nhận và ghi chú. Ngày thực nhập nằm ở vùng thông tin phiếu trong XLSX; với CSV điền ở màn hình. Nếu cần nhập nhiều ngày, tách thành nhiều phiếu.

Mặt hàng mới được xử lý trong bảng đối chiếu: nếu có quyền tạo thì nhập tên, đơn vị, nhóm và thông tin phân biệt; mã nội bộ do hệ thống sinh. Nếu không có quyền, đánh dấu “Chờ bổ sung danh mục” và không xác nhận dòng đó.

### D. Phiếu cần xử lý và hỗ trợ liên kho

Mỗi hàng chờ cho biết mã phiếu, lệnh công việc, phụ tùng, số cần, kho đang xử lý, ai đang chờ ai và thời điểm cập nhật. Thủ kho A mở phiếu thiếu hàng, bấm “Xin kho khác hỗ trợ”, tìm kho trong tenant theo phụ tùng/khả dụng/chi nhánh và gửi lượng thiếu.

Kho B nhận một yêu cầu rõ ràng: lệnh liên quan, phụ tùng, lượng xin, lượng đồng ý, người nhận, kiểu giao (về kho A hoặc giao trực tiếp KTV), trạng thái và lịch sử xác nhận. Khi đồng ý, lượng được dành cho yêu cầu. Các trạng thái cần đọc được bằng ngôn ngữ nghiệp vụ: “Chờ kho phản hồi”, “Đã nhận hỗ trợ”, “Đang chuyển”, “KTV xác nhận đã nhận”, “Đã đối soát” hoặc “Có chênh lệch”.

Với giao thẳng KTV, phiếu có các xác nhận riêng của thủ kho yêu cầu, thủ kho nguồn và kỹ thuật viên. KTV báo cáo lượng đã nhận, đã dùng và còn lại; hai thủ kho xác nhận/đối soát. Chỉ Service Manager thấy trạng thái ảnh hưởng tiến độ lệnh, không tham gia thao tác xin/xuất giữa hai kho.

### E. Nhân viên và phân công kho

Trong quản trị kho hiển thị danh sách kho theo chi nhánh, thủ kho được phân công, số phiếu đang chờ và tình trạng hoạt động. Tenant Admin thêm/thay người phụ trách từ chi tiết kho. Hiển thị lịch sử phân công và cảnh báo khi bỏ người cuối cùng mà kho còn công việc mở.

Không cần một màn hình “chưa gán” độc lập: dùng bộ lọc trong quản trị nhân viên, đồng thời hiển thị kho chưa có người đủ quyền khi còn tồn hoặc việc cần xử lý.

## Những gì cần giữ gọn cho MVP

- Dùng lại các route `parts`, `warehouses`, `requests`, `transactions` hiện có; có thể gom điều hướng thành các tab theo nhiệm vụ nhưng không tạo thêm nhiều module menu.
- Mặc định một vị trí mỗi mặt hàng trong kho cho tới khi xác nhận nhu cầu nhiều vị trí; nếu bật nhiều vị trí thì phải triển khai đầy đủ luồng cập nhật tồn theo vị trí.
- Lô/serial/hạn dùng chỉ áp dụng cho loại phụ tùng cần truy vết.
- Nhận đủ là thao tác điều chuyển chính; nhận thiếu/bổ sung là nhánh ngoại lệ có theo dõi phần đang chuyển.
- Giữ chỗ áp dụng cho số lượng mà kho nguồn đã đồng ý hỗ trợ; không giữ khi mới gửi lời xin.
- Kiểm kê và cách ly phải có cách kết thúc/đối soát trước khi được xem là hoàn tất.

## Trước khi code thật

Ngày thực nhập cần thêm vào contract, DTO, transaction schema/migration và lịch sử giao dịch; xác định múi giờ/ngày nghiệp vụ. Chưa cập nhật OpenAPI hoặc schema trong tài liệu này. Cần chốt cùng owner Inventory liệu một phiếu nhập luôn có một ngày thực nhập (đề xuất: có) và cách tương thích với giao dịch RECEIVE cũ, vốn chỉ có `createdAt`.

## Triển khai trên origin/develop@825d12c

Các luồng đã nối ở Inventory/Web và ngoại lệ proof giao thẳng ở Work Order. Quyết định triển khai được mô tả tại ADR 0026; hướng dẫn hiện hành tại docs/user-guide/minh-warehouse-operations.md. MVP chọn một vị trí mỗi kho/mặt hàng, giữ chỗ khi đồng ý hỗ trợ, lô/serial/hạn dùng theo cấu hình mặt hàng mới. Ngày thực nhập dùng chung toàn phiếu và được lưu riêng khỏi timestamp hệ thống.

Các kiểm tra PostgreSQL dùng database test, client Identity/Organization/WO được ghi rõ là fixture. Không coi kết quả này là nghiệm thu toàn bộ chuỗi dịch vụ thật hoặc mobile Flutter. Studio có mẫu tương tác để review và không ghi dữ liệu thật.
