# ADR 0027 — Nhiều vị trí tồn và phiếu liên kho nhiều dòng

Ngày: 29/11/2026. Theo yêu cầu chủ dự án, thay thế hai giới hạn một vị trí/mặt hàng/kho và một mặt hàng/phiếu ở ADR 0026.

## Tồn theo vị trí

- Inventory sở hữu `stock_positions`. Một `stocks` vẫn là tổng tồn của kho + phụ tùng; mỗi vị trí phân biệt bằng kệ/tầng/ô và mã truy vết của `stock_batches` (rỗng với mặt hàng không theo dõi).
- Mỗi vị trí lưu hàng tốt và hàng cách ly riêng. Tổng hàng tốt/cách ly tại các vị trí phải khớp tổng tương ứng ở `stocks`; cùng transaction mới được ghi tồn, vị trí và thẻ kho. Cơ chế khóa Part → Warehouse → Stock hiện hành giữ nguyên. Hàng giữ theo tổng kho và lô; chuyển kệ trong cùng kho không giải phóng giữ hàng.
- Nhập cùng SKU/lô ở nhiều vị trí được phép, bao gồm nhiều dòng trong cùng file. Dòng trùng cả SKU, lô/serial/hạn dùng và vị trí phải gộp. Serial vẫn duy nhất và lượng bằng 1; không nới quy tắc truy vết.
- Chuyển vị trí một phần cần vị trí nguồn, tình trạng, số lượng, mốc lượng đã đọc, kệ/tầng/ô đích và lý do. Giữ nguyên trace, tình trạng, tổng tồn và ghi audit. Có idempotency theo actor/tenant/key/payload.
- Kiểm kê có thể thực hiện tại một vị trí/lô; backend tự lấy trace và hạn dùng hiện có. Kiểm tra lại mốc lượng dưới khóa, điều chỉnh cả vị trí, batch và tổng kho trong cùng transaction.
- Xuất không chỉ định vị trí chọn lần lượt kệ → tầng → ô → ID trong đúng trace. Thẻ kho lưu `positionChanges` với lượng thực lấy tại từng vị trí để thủ kho lấy hàng/đối chiếu. Xuất có tọa độ từ nghiệp vụ nội bộ chỉ dùng vị trí đó, thiếu hàng thì rollback.
- Trả hàng không có tọa độ vào mục **Chưa xác định vị trí**, thủ kho dùng chuyển vị trí để cất hàng. Kiểm tra giải phóng hàng cách ly giữ nguyên vị trí vật lý.
- Các cột kệ/tầng/ô cũ ở `stocks` chỉ là tóm tắt tương thích: hiện tọa độ khi chỉ có một vị trí có hàng, NULL khi nhiều vị trí. UI và bộ lọc mới đọc bảng vị trí. Lịch sử cũ chưa có `positionChanges` không tự dựng lại đường lấy hàng.

## Phiếu liên kho nhiều dòng

- `warehouse_support_documents` là đầu phiếu có một số phiếu. `warehouse_transfers` hiện hành trở thành các dòng liên kết bằng `document_id`; mỗi dòng giữ ID, version, trạng thái, lượng và lịch sử riêng.
- Một phiếu dùng chung nguồn/đích, cách giao, phiếu xin cấp nếu có, lý do, ngày cần và mức khẩn. Tối đa 100 dòng. Cùng phụ tùng ở các lô/serial khác nhau được tách dòng; cùng phụ tùng + trace phải gộp. Nếu gắn phiếu xin cấp, tổng lượng các lô của từng phụ tùng không vượt lượng yêu cầu.
- Tạo phiếu là một transaction và một idempotency key: dòng lỗi làm rollback toàn phiếu. Gửi lại cùng key trả kết quả đã ghi trước khi đánh giá lại trạng thái phiếu xin cấp.
- Duyệt, từ chối, xuất, nhận từng phần, ghi mất và hai bên đối soát thực hiện theo từng dòng. Dòng thiếu hàng không làm mất tiến độ của dòng đã nhận. Phiếu hoàn tất khi mọi dòng đã CLOSED/REJECTED/CANCELLED; không cộng lượng của các đơn vị khác nhau thành một tổng.
- API danh sách phân trang theo đầu phiếu. Lọc phụ tùng/trạng thái tìm phiếu có ít nhất một dòng phù hợp rồi trả tất cả dòng trong phạm vi quyền của người xem. Thống kê bàn kho đếm số đầu phiếu, không đếm số dòng.
- Giữ các endpoint dòng cũ và IDs để không thay proof WO, ledger, usage, retry hoặc chữ ký giao thẳng. Giao thẳng vẫn phải có KTV được phân công, báo cáo hoàn tất, trả phần dư và chữ ký của hai thủ kho theo từng dòng.

## Migration

`0013_multi_position_support_documents` chỉ bổ sung trong inventory_db. Backfill tồn hiện có theo kệ/tầng/ô và batch đã lưu; tọa độ chưa biết để rỗng. Không thay số lượng, ngày nhập, phân công hoặc chữ ký. Mỗi phiếu cũ thành đầu phiếu một dòng, giữ ID và số phiếu cũ. FK tenant-composite chỉ trong Inventory; không cần đổi schema dịch vụ khác.

Nếu dữ liệu cũ có tổng batch lớn hơn tổng tồn, ràng buộc số lượng chặn migration để đối chiếu; không tự giảm hoặc sửa số lượng.
