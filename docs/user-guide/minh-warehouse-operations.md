# Kho phụ tùng — phân công, nhập hàng và hỗ trợ liên kho

## Bố cục UI

Giữ khung Workshop đang dùng. Từ **Kho & tồn kho**, mở kho để xem các tab **Tồn kho**, **Phiếu cần xử lý**, **Hỗ trợ liên kho**, **Phân công** và lối mở **Lịch sử & đối soát**. Nút **Nhập từ file** nằm ở đầu kho. Tenant Admin có phần phân công trong danh sách và chi tiết kho; thủ kho chỉ thấy kho được phân công.

Mẫu tương tác: chạy `pnpm --filter web dev`, mở `/design/workshop`, chọn góc nhìn **Nhân viên kho**. Đây là dữ liệu minh họa. Các màn `/app/inventory/*` dùng API thật qua Gateway.

Mở thẳng mẫu kho bằng `/design/workshop?role=INVENTORY_STAFF&journey=stock`. Bàn kho đăng nhập có các số liệu thật cho phiếu xin/đề nghị trả còn mở, hàng đang chuyển về, hỗ trợ đang theo dõi, mặt hàng dưới ngưỡng và cách ly. Số phiếu còn mở không đồng nghĩa mọi phiếu đều còn thiếu hàng; xem từng lượng trong chi tiết.

### Checkout chạy bản mới ở local

Code nằm tại `D:\Project\pbl6-saas-equipment\.local\minh-inventory`, nhánh `codex/minh-inventory-20261129`. Checkout gốc đang có thay đổi chưa commit và chậm hơn remote; chạy web từ gốc vẫn ra bản cũ.

Mở hai terminal tại checkout mới:

```powershell
Set-Location D:\Project\pbl6-saas-equipment\.local\minh-inventory
pnpm dev:backend
```

```powershell
Set-Location D:\Project\pbl6-saas-equipment\.local\minh-inventory
pnpm --filter web dev --host 127.0.0.1 --port 5174 --strictPort
```

Hạ tầng PostgreSQL/RabbitMQ/Redis/MinIO phải đang chạy. Môi trường local đã áp dụng migration mới và gán hai thủ kho demo cho hai kho cùng chi nhánh; số lượng tồn không bị reset. Với dữ liệu tenant khác, Tenant Admin thực hiện phân công qua màn kho. Không đưa `.env` vào Git.

## Tenant Admin chuẩn bị kho

1. Mỗi chi nhánh có tối đa một kho, kể cả kho ngừng hoạt động. Mỗi kho có tối đa một thủ kho.
2. Tại danh sách kho, chọn **Phân công thủ kho** hoặc **Thay đổi thủ kho** trên dòng kho cần quản lý.
3. Chọn nhân viên kho đang hoạt động, cùng chi nhánh chính và chưa phụ trách kho khác. Nếu cần tạo tài khoản, chọn **Thêm nhân viên kho**. Form chọn sẵn vai trò và chi nhánh. Sau khi nhân viên kích hoạt tài khoản, quay lại danh sách kho để phân công.
4. Nhập lý do và xác nhận. Người cũ mất quyền phụ trách kho, người mới tiếp tục xử lý các phiếu đang mở. Chứng từ cũ giữ người đã ký. Nếu một quản trị viên khác đã thay đổi phân công, đóng popup và kiểm tra lại trước khi tiếp tục.

Tài khoản cũ chưa phân công nhận hướng dẫn liên hệ Tenant Admin. Phiếu xin cấp cũ có nhiều kho khả dĩ không được tự đoán; Tenant Admin mở phiếu và phân bổ đúng kho trước khi thủ kho tiếp tục xử lý.

## Danh mục và vị trí

Mã phụ tùng là mã nội bộ dùng chung giữa các kho trong tenant. Mặt hàng mới có thể để hệ thống sinh mã; trước khi tạo nên tìm bằng mã hãng/tên/thông số để dùng lại danh mục.

Trong chi tiết phụ tùng, bổ sung nhóm, hãng sản xuất phụ tùng, mã hãng, thông số và những model thiết bị đã xác minh tương thích. Chưa có dữ liệu không đồng nghĩa sử dụng được cho mọi thiết bị. Màn tồn có bộ lọc theo nhóm, model, kệ và mức tồn.

Một phụ tùng có thể nằm ở nhiều kệ/tầng/ô trong cùng kho. Bảng tồn hiển thị từng vị trí với số lượng; mở chi tiết phụ tùng tại kho để xem hàng tốt, cách ly và lô/serial theo vị trí. Trong **Vị trí lưu trữ → Chuyển một phần / kiểm kê tại vị trí**, chọn vị trí nguồn, tình trạng, lượng chuyển và vị trí đích. Chuyển kệ giữ nguyên tổng tồn và lô/serial, có lý do và lịch sử.

## Nhập hàng

1. Mở đúng kho, chọn **Nhập từ file** hoặc **Nhập phụ tùng, linh kiện** cho phiếu nhỏ.
2. Nhập số chứng từ/ghi chú và **ngày thực nhập**. Đây là ngày hàng thực sự nhận tại kho. Một phiếu có một ngày; nhiều ngày tách phiếu. Thời điểm hệ thống ghi được tự lưu riêng.
3. Tải mẫu XLSX: sheet **Thông tin phiếu** có `field/value` cho `receivedOn`, `documentReference`, `note`; sheet **Phụ tùng** chứa các dòng. CSV chỉ có bảng dòng, phần thông tin phiếu điền trên màn hình.
4. Với mã có sẵn điền mã, số lượng, kệ/tầng. Mã mới cần tên và đơn vị; có thể bổ sung nhóm, hãng, mã hãng, thông số. Mã/serial là văn bản để giữ số 0 đầu.
5. Theo dõi lô/serial/hạn dùng chỉ khi mặt hàng cần. `trackingMode` là NONE/LOT/SERIAL; `trackExpiry` là true/false. Lô hoặc serial đi vào `lotNumber`/`serialNumber`, hạn dùng vào `expiresOn` (YYYY-MM-DD). Serial có số lượng 1.
6. Xem lỗi và sửa lượng/kệ/tầng trong bảng đối chiếu. Sửa dữ liệu danh mục hoặc dòng lỗi trong file rồi tải lại. Nếu chọn tách dòng lỗi, màn hình thông báo rõ những dòng đó chưa được nhập; căn cứ được lưu trong ghi chú.
7. Xem lại phiếu rồi **Xác nhận ghi tồn**. Chỉ các dòng có trong phiếu đã xác nhận được ghi trong một transaction. Nếu mất phản hồi, dùng **Xác nhận lại giao dịch**, không lập phiếu mới.

## Xin phụ tùng từ kho khác

Thủ kho xử lý phiếu ban đầu thấy thiếu hàng thì mở **Xin kho khác hỗ trợ**. Chọn phụ tùng đầu tiên để tìm kho nguồn, sau đó dùng **Thêm phụ tùng** để lập nhiều dòng dưới cùng một số phiếu. Mỗi dòng có số lượng và thông tin lô/serial/hạn dùng riêng. Kho nguồn, kho nhận, cách giao, thời điểm cần và lý do dùng chung. Hai chi nhánh cùng Đà Nẵng hoặc Đà Nẵng–Sài Gòn đều dùng cùng luồng. Tối đa 100 dòng; mọi dòng phải hợp lệ mới ghi phiếu. Mỗi phiếu chỉ có một kho nguồn; xin từ kho khác cần phiếu khác.

Duyệt, xuất, nhận và đối soát theo từng dòng; một dòng có thể nhận bổ sung trong khi các dòng khác đã hoàn tất. Đầu phiếu hiển thị số dòng đã xử lý; chỉ hoàn tất khi mọi dòng đã đối soát, hủy hoặc từ chối. Cùng phụ tùng ở các lô khác nhau có thể tách dòng.

Thủ kho nguồn chọn lượng đồng ý. Lượng này được giữ, không thể xuất cho yêu cầu khác. Gửi lời xin chưa giữ hàng. Khi hủy hoặc từ chối trước xuất phải ghi lý do để giải phóng cam kết.

- **Chuyển về kho yêu cầu:** nguồn xác nhận xuất → hàng đang chuyển → đích xác nhận thực nhận và kệ/tầng. Xuất 10, nhận 8 thì còn 2 đang chuyển; có thể nhận nốt. Hai kho xác nhận đối soát để đóng phiếu.
- **Giao trực tiếp KTV:** tạo từ phiếu xin cấp của lệnh. Thủ kho yêu cầu xác nhận nhu cầu và người nhận; kho nguồn xác nhận xuất; KTV xác nhận thực nhận trên lệnh. Khi đã hoàn tất báo cáo kỹ thuật, KTV báo số đã dùng/còn lại. Kho nguồn nhận trả hàng chưa dùng. Hai thủ kho xác nhận đối soát; kho yêu cầu không tăng/giảm tồn giả.

Service Manager đọc tiến độ trên lệnh, không đứng giữa thao tác xin/xuất hàng. KTV chỉ nhận/báo cáo phiếu của mình. Mỗi thủ kho chỉ ký tại kho được phân công.

Phụ tùng giao thẳng được báo cáo và nhận trả tại chính phiếu hỗ trợ để số lượng của phiếu, usage WO và chữ ký hai kho luôn đi cùng nhau. Không dùng màn trả/xác nhận sử dụng thông thường để bỏ qua đối soát này. KTV báo lượng dùng bằng 0 cũng cần báo cáo kỹ thuật hoàn tất. Hai thủ kho chỉ ký sau khi phần chưa dùng đã nhận trả đủ.

Nếu giao thiếu, tiếp tục nhận bổ sung hoặc ghi số thiếu đã xác minh mất với căn cứ. Mất đã xử lý được tách khỏi số lượng dùng cho khách. Không đóng phiếu để làm mất dấu chênh lệch.

## Hàng hỏng, kiểm tra và kiểm kê

Đề nghị trả chưa tăng tồn. Thủ kho ghi thực nhận và tình trạng. Hàng hỏng/chưa kiểm tra vào cách ly và nằm ngoài lượng có thể cấp. Trong **Phiếu cần xử lý**, phần hàng chờ kiểm tra cho phép giải phóng sau khi có kết quả tốt hoặc loại bỏ có căn cứ, người kiểm tra và số lượng.

Kiểm kê chọn vị trí/lô, nhập số đếm hàng tốt và lý do. Hệ thống đối chiếu với mốc số lượng tại vị trí đã xem dưới khóa. Có giao dịch làm thay đổi số lượng thì cần đối chiếu/đếm lại. Kiểm kê không tự ghi đè số lượng mới.

Xuất hàng không chỉ định vị trí dùng thứ tự kệ → tầng → ô; xem **Giao dịch & đối soát → Lịch sử thẻ kho → Vị trí nhập / lấy hàng** để biết số đã lấy ở từng vị trí. Trả hàng chưa có tọa độ vào **Chưa xác định vị trí**, cần chuyển về kệ thực tế. Hàng cách ly sau kiểm tra đạt vẫn ở vị trí cũ.

File nhập cho phép lặp SKU/lô ở các vị trí khác nhau; cùng SKU/lô/vị trí thì gộp lượng vào một dòng. Các phiếu cũ vẫn hiện như phiếu một dòng. Xem [ADR 0027](../decisions/0027-multiple-stock-positions-and-support-lines.md).

## Áp dụng và dữ liệu cũ

Chạy migration Inventory bằng script dự án, không dùng `db push`. Deploy phiên bản WO verifier cùng Inventory trước khi mở giao thẳng khác chi nhánh. Không sửa các migration cũ và không reset dữ liệu.

Ngày thực nhập lịch sử chưa biết vẫn để trống. Không lấy ngày ghi hệ thống thay ngày thực nhập. Phân công kho cũ do Tenant Admin xác nhận; lô/serial cũ không được tự suy diễn. Xem [ADR 0026](../decisions/0026-warehouse-assignment-and-interbranch-support.md) và [API](../api/warehouse-operations.yaml).
