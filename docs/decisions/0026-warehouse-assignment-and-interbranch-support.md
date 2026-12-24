# ADR 0026 — Phân công kho, ngày thực nhập và hỗ trợ liên chi nhánh

Ngày: 29/11/2026. Cơ sở: yêu cầu chủ dự án trong phiên làm việc; mở rộng mục M1–M6 của kế hoạch hậu mãi ngày 28/11.

## Quyết định

**Cập nhật ngày 18/12/2026.** Thay thế quy tắc nhiều nhân viên cùng kho dưới đây. Một chi nhánh có tối đa một kho. Mỗi kho có tối đa một thủ kho và mỗi thủ kho phụ trách tối đa một kho. Khi bàn giao, Inventory đối chiếu ID phân công hiện tại, thay thế phân công và ghi nhật ký trong cùng giao dịch. Giữ nguyên các chứng từ và người ký trước đó. Nếu có dữ liệu trùng, cần xác nhận kho và người phụ trách trước khi áp dụng các ràng buộc duy nhất.

**Cập nhật:** [ADR 0027](0027-multiple-stock-positions-and-support-lines.md) thay thế giới hạn một vị trí và một dòng/phiếu dưới đây theo yêu cầu mới của chủ dự án.

- Inventory sở hữu phân công kho. Một nhân viên có một phân công hiện tại trong tenant; một kho có nhiều nhân viên. Tenant Admin quản trị kho và phân công. Nhân viên phải có role Inventory Staff, trạng thái hoạt động và chi nhánh chính trùng kho; kiểm tra qua API Identity/Organization. Mỗi request đọc lại phân công và kiểm tra chi nhánh. Danh mục phụ tùng chung tenant có thể tra/bổ sung trước khi gán kho; đọc tồn và ký chứng từ cần kho được gán. Lịch sử phân công lưu actor, trước/sau và lý do; không đổi người ký chứng từ cũ.
- Giữ cấu trúc Workshop và các route warehouse/requests/transactions hiện có. UI quản trị nằm trong phần kho; phiếu hỗ trợ được thao tác giữa hai thủ kho. Service Manager đọc tiến độ phục vụ lệnh và không ký phiếu hỗ trợ. KTV xác nhận thực nhận và báo cáo sử dụng trên lệnh.
- `receivedOn` là ngày nghiệp vụ tại Việt Nam, kiểu PostgreSQL DATE, khác `createdAt` là timestamp ghi hệ thống. Một phiếu nhận có một ngày thực nhập; nhiều ngày tách nhiều phiếu. Ngày này nằm ở sheet thông tin phiếu trong XLSX, hoặc nhập ở màn thông tin phiếu với CSV. Ngày cũ không xác định giữ NULL.
- Mã phụ tùng nhận diện mặt hàng/biến thể trong tenant, dùng chung giữa các kho. Hệ thống có thể sinh mã khi người dùng bổ sung mặt hàng mới. Thêm nhóm, hãng phụ tùng, mã hãng, thông số và danh sách ID model đã xác nhận tương thích, xác minh qua Asset API. Chưa khai báo không phải chứng nhận tương thích.
- MVP có một vị trí kệ/tầng/ô cho mỗi kho + phụ tùng. Chuyển vị trí ghi lịch sử toàn bộ mặt hàng tại kho; nhập vào vị trí khác phải xử lý chuyển vị trí trước. Không mô tả đây là quản lý nhiều vị trí đồng thời.
- Theo dõi NONE/LOT/SERIAL và hạn dùng theo mặt hàng mới. Số lượng theo lô/serial ở `stock_batches`; trace đi theo nhập, cấp, trả, kiểm tra và điều chuyển. Serial có số lượng 1; không nhận trùng serial. Không cấp hàng hết hạn. Hàng cũ giữ chế độ theo dõi hiện hành; không tự tạo số lô/serial cho dữ liệu cũ.
- Hỗ trợ liên kho có số phiếu riêng và source/destination cùng tenant, khác kho. Khi gửi chưa đổi tồn. Nguồn đồng ý thì tăng `quantityHeld`, lượng có thể cấp là tồn tốt trừ lượng giữ và phần hết hạn chưa giữ. Hủy/khước từ trước xuất trả lượng giữ. Mọi writer đều chặn tiêu vào hàng đã giữ; lô theo dõi cũng giữ lượng riêng.
- Chuyển về kho yêu cầu: nguồn xuất thì giảm tồn nguồn, ghi thẻ kho liên kết phiếu chuyển; đích nhận bao nhiêu tăng bấy nhiêu. Có thể nhận thiếu rồi nhận bổ sung. Phần thiếu chưa xử lý còn đang chuyển; ghi nhận mất có căn cứ lưu riêng `quantityResolved` và lịch sử. Giao dịch này dùng phiếu chuyển riêng, không tạo usage WO giả.
- Giao thẳng KTV: thủ kho yêu cầu xác nhận nhu cầu ngay khi lập phiếu; nguồn xác nhận xuất; KTV xác nhận thực nhận và báo cáo đã dùng/còn lại; hai thủ kho đối soát. Kho yêu cầu không ghi tăng/giảm tồn giả. Dùng ISSUE/usage và cơ chế WO reservation hiện có để giữ lịch sử sử dụng, trả và khóa kết thúc WO trong thời gian ISSUE chưa rõ kết quả.
- Ngoại lệ khác chi nhánh ở WO chỉ đến từ proof Inventory xác thực theo token thủ kho nguồn. Proof bổ sung chi nhánh nguồn/đích và người nhận được xác nhận. WO kiểm tra tenant, branch nguồn khớp principal, branch đích khớp lệnh và assignment KTV còn ACCEPTED trước khi tạo hold mới. Không nhận quyền từ header/body tự khai. Request ISSUE chuẩn và fingerprint giữ nguyên các trường nghiệp vụ; trường trace được đưa vào allowlist của verifier.
- Báo cáo số dùng gắn Service Report đã hoàn tất; xác nhận sử dụng qua luồng hiện có. Trả về đúng kho nguồn. Phần giao thiếu được xác minh mất có thể ghi `quantityLost`; số còn đối soát = đã xuất − đã trả − đã dùng − mất đã xử lý. Không công bố hàng mất thành linh kiện đã lắp cho khách.
- Kiểm kê dùng số lượng tại mốc đối chiếu và kiểm tra lại dưới khóa trước khi ghi điều chỉnh. Có phát sinh khiến số lượng khác thì yêu cầu đối chiếu lại. Hàng cách ly chỉ được giải phóng/loại bỏ từ đúng giao dịch trả nguồn với kết quả và căn cứ.

## Migration và tương thích

Migration mới `0012_warehouse_operations` chỉ bổ sung bảng/cột/ràng buộc. Không sửa các migration đã merge. Các foreign key chỉ trong inventory_db; ID của Identity/Organization/Asset/WO là logical references và được kiểm tra qua API/contract.

Phiếu xin cấp cũ chỉ được tự gán khi chi nhánh có đúng một kho hoạt động. Các trường hợp nhiều kho còn NULL để người quản trị phân bổ có căn cứ; không đoán kho. Tài khoản cũ chưa được gán kho sẽ nhận thông báo cần Tenant Admin phân công. Danh mục, giao dịch, người ký và thời điểm cũ được giữ.

Khi rollout phải deploy cả verifier WO và Inventory cùng phiên bản trước khi bật giao thẳng khác chi nhánh. Không coi Studio là bằng chứng API thật. Quy trình PR/review schema, auth và contract vẫn theo CONTRIBUTING.

## Kiểm tra

Ca PostgreSQL mới bao phủ phân công live, scoped warehouse, ngày thực nhập, rollback toàn phiếu, idempotency, giữ tồn, nhận thiếu/bổ sung, kiểm kê có phát sinh, serial/hết hạn và giao thẳng KTV có báo cáo/đối soát. Ca WO PostgreSQL kiểm tra ngoại lệ proof khác chi nhánh và chặn nguồn/người nhận sai. Đây là kiểm tra với client tham chiếu được khai báo rõ, chưa thay thế demo đủ Identity → Gateway → Organization → Asset → WO → Inventory trên dữ liệu người dùng thật.
