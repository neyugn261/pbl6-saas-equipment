# Triển khai phần kho của Minh — 29/11/2026

## Git và nơi chạy

- Nhánh: `codex/minh-inventory-20261129`, checkout `.local/minh-inventory`.
- Khởi đầu từ `origin/develop@825d12c`; checkout gốc ở `da6e49f` có nhiều thay đổi/chỗ xóa chưa commit nên được giữ nguyên.
- Đã tích hợp `origin/develop@a0dc0f0` vào nhánh kho, không có xung đột nội dung. Commit chức năng: `0d58c21`; commit tích hợp: `64a1cec`.
- Chưa push hoặc merge lên remote. Phần việc mới có thể review độc lập khỏi thay đổi cũ trong checkout gốc.

## Đã triển khai

| Phần | API, dữ liệu và UI |
|---|---|
| Quản trị kho | Chỉ Tenant Admin tạo/cập nhật kho; chọn thủ kho theo chi nhánh chính, một phân công hiện tại/người, nhiều người/kho, lịch sử và cảnh báo kho cũ thiếu người. Kiểm tra tenant/role/chi nhánh qua Identity và Organization. |
| Danh mục | Sinh mã nội bộ, nhóm/hãng/mã hãng/thông số, nhiều model thiết bị tương thích; tìm/lọc và hiển thị chưa xác minh. |
| Lưu trữ | Kệ/tầng/ô trên cặp kho–phụ tùng; chuyển vị trí có lịch sử, kiểm kê dùng mốc số lượng và khóa trước ghi. |
| Nhập hàng | XLSX/CSV, mẫu hai sheet, ngày thực nhập riêng với thời điểm ghi, xem trước/sửa lượng và vị trí, tách dòng lỗi có xác nhận, ghi nguyên phiếu trong transaction, retry cùng khóa. |
| Liên kho | Hai kho cùng tenant, khác chi nhánh được; nguồn đồng ý mới giữ hàng; xuất/đang chuyển/nhận thiếu/bổ sung/mất có căn cứ; hai kho ký đối soát. |
| Giao thẳng | Nhu cầu từ kho yêu cầu, nguồn xuất cho KTV, KTV xác nhận thực nhận và báo số dùng theo Service Report hoàn tất; nhận trả về nguồn; hai thủ kho đối soát, không tạo tồn giả ở kho yêu cầu. |
| Quyền liên dịch vụ | WO chỉ cho ngoại lệ khác chi nhánh khi proof từ Inventory xác thực đúng nguồn, đích, tenant và KTV được giao; không cấp quyền từ body tự khai. |
| Phiếu cũ | Chỉ tự gán kho cho chi nhánh có đúng một kho; trường hợp còn mơ hồ có thao tác phân bổ của Tenant Admin và audit. |
| Cách ly/truy vết | Nhận trả tốt/hỏng/chờ kiểm tra; release/scrap có căn cứ; theo lô/serial/hạn dùng tùy mặt hàng mới, hàng hết hạn không được cấp. |
| Bàn kho | Nút nhập file, thống kê lấy API thật, lối mở phiếu đang mở/hỗ trợ/cách ly/tồn dưới ngưỡng; tab tồn kho, phiếu cần xử lý, liên kho, phân công và lịch sử. |

## Kiểm tra đã thực hiện

- Web: 195/195 kiểm tra đạt; typecheck, lint, build đạt. Build có cảnh báo chunk trên 500 KB.
- Inventory: 25/25 unit; 79/79 kiểm tra PostgreSQL, gồm 7 trường hợp nghiệp vụ kho mới và các luồng cũ.
- Work Order: 77/77 unit; 23/23 PostgreSQL reservation, có ngoại lệ giao thẳng khác chi nhánh và ca chặn sai nguồn/người nhận.
- Prisma: đối chiếu toàn bộ migration với schema cho kết quả không khác biệt.
- Luồng kiểm tra PostgreSQL dùng DB test riêng, các client tham chiếu được khai báo fixture. Không coi đây là nghiệm thu tất cả dịch vụ thật.
- Đã chạy đủ API local; kiểm tra qua Gateway với tài khoản demo thật: Tenant Admin thấy hai kho/hai phân công; thủ kho HCM chỉ thấy một kho/phân công của mình, đọc được ba dòng tồn. Phân công xác minh bằng API Identity/Organization thật.
- Đã đăng nhập thủ kho demo trong trình duyệt và mở chi tiết kho HCM, bộ lọc, số liệu bàn kho và popup nhập file có ngày thực nhập. Các trường lịch sử chưa có thông tin hiển thị chưa khai báo, không tự điền dữ liệu giả.
- Migration local đã áp dụng, dữ liệu cũ giữ nguyên; chỉ bổ sung phân công cho hai tài khoản demo chưa có phân công. Không cộng/reset tồn.

## Hoàn thiện UI ở lượt tiếp theo

- Gom nhịp bố cục kho, phân biệt số liệu cần chú ý, làm nổi bật nhập từ file, thêm làm mới và xóa bộ lọc; tab đang xem được lưu trong URL.
- Đưa hàng chờ xin cấp/nhận trả vào ngay tab kho; thu gọn trạng thái không có hàng cần kiểm tra.
- Luồng nhập có ba bước riêng và bảng phiếu xác nhận chỉ đọc. Có lối chọn XLSX chứa sẵn thông tin phiếu; giữ dữ liệu khi quay lại bước trước. Lô/serial/hạn dùng chỉ hiện theo mặt hàng.
- Form liên kho dùng bộ tìm phụ tùng, thông báo kho còn hàng, giảm trường không liên quan; phiếu có tiến trình, bên đang chờ và lịch sử xác nhận. Chữ ký đã ghi không tiếp tục hiện nút ký lại.
- Danh mục tương thích dùng tìm và tích chọn model; chi tiết phụ tùng tách rõ có thể cấp/đang giữ/cách ly/vị trí/ngày nhập.
- Bộ lọc API liên kho nhận partId và partRequestId trước phân trang, tránh trang rỗng do lọc danh sách phía trình duyệt.
- Đã kiểm tra typecheck, lint và build; xem trực tiếp UI với dữ liệu local, thao tác xem trước chưa ghi tồn. Không chạy lại toàn bộ bộ kiểm thử tự động trong lượt chỉnh UI này. Các số kiểm thử ở mục trước thuộc lượt triển khai nghiệp vụ.

## Giới hạn MVP và cách dùng

- Đã bỏ giới hạn một vị trí/mặt hàng/kho: tồn tốt và cách ly theo từng kệ/tầng/ô/lô, chuyển một phần và kiểm kê theo vị trí. Xuất không chọn vị trí lấy theo thứ tự kệ/tầng/ô và ghi phân bổ vào thẻ kho; trả không có tọa độ vào mục chưa xác định để thủ kho cất hàng.
- Đã bỏ giới hạn một mặt hàng/phiếu: đầu phiếu nhiều dòng, cùng kho nguồn/đích/cách giao/lý do. Mỗi dòng duyệt/xuất/nhận/đối soát riêng, phiếu hoàn tất khi mọi dòng đã xử lý. Tối đa 100 dòng; xin từ nhiều kho nguồn dùng phiếu riêng.
- Dữ liệu tương thích bổ sung trong chi tiết phụ tùng; file nhập hiện không tự suy diễn model từ tên thiết bị.
- Một ngày thực nhập/phiếu, tối đa 100 dòng; không tự bịa ngày/lô/serial cho dữ liệu lịch sử.
- Xem trước file sửa lượng/kệ/tầng; lỗi danh mục sửa trong file rồi tải lại. Tách dòng lỗi phải chọn rõ và được lưu ghi chú.
- Chênh lệch hỗ trợ được xử lý bằng nhận bổ sung hoặc ghi số mất đã xác minh; chưa có quy trình hoàn hàng đang chuyển/hóa đơn vận chuyển.
- Chưa chạy nghiệm thu toàn chuỗi trên mọi tenant hoặc cập nhật Flutter; phần này triển khai web và các API sở hữu nghiệp vụ kho.
- `/design/workshop` là mẫu tương tác; `/app/inventory/*` sau đăng nhập dùng API thật.

Xem hướng dẫn chạy và thao tác tại [hướng dẫn kho](../user-guide/minh-warehouse-operations.md), quyết định tại [ADR 0026](../decisions/0026-warehouse-assignment-and-interbranch-support.md), contract tại [Warehouse API](../api/warehouse-operations.yaml).

## Bổ sung nhiều vị trí và nhiều dòng theo yêu cầu tiếp theo

- [ADR 0027](../decisions/0027-multiple-stock-positions-and-support-lines.md), migration `0013_multi_position_support_documents`, schema và contract mới đã bổ sung trong Inventory. Không thay proof hoặc schema WO.
- API vị trí, chuyển một phần, kiểm kê theo vị trí; mọi chuyển động tồn cập nhật phân bổ và lưu `positionChanges` cùng transaction. Giải phóng cách ly giữ vị trí. Lọc kệ đọc tất cả vị trí có hàng.
- API tạo/danh sách đầu phiếu nhiều dòng, rollback nguyên phiếu, replay theo actor/key/payload; bộ lọc/phân trang và số liệu bàn kho theo đầu phiếu. Giữ endpoint dòng và ID cũ để tiếp tục xử lý các phiếu đã có.
- Web có bảng vị trí, form chuyển/kiểm kê, nhật ký chuyển vị trí, nhập file cùng SKU ở nhiều kệ và phân bổ vị trí trên thẻ kho. Form liên kho có thêm/xóa dòng, tồn nguồn theo từng phụ tùng, thông tin lô theo cấu hình và danh sách gom theo số phiếu.
- Migration đã áp dụng vào `inventory_db` local, giữ số lượng và phiếu cũ. Web build, web lint, Inventory typecheck/lint và biên dịch đã chạy đạt trong lượt này; đối chiếu toàn bộ migration với Prisma schema không có khác biệt. Không thêm hoặc chạy bộ kiểm thử tự động trong lượt thay đổi này; các số kiểm thử ở phần trước thuộc phiên bản trước mở rộng.
