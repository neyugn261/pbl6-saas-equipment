# ADR 0029 · Báo giá phụ tùng theo giá chuẩn của kho

Bổ sung phần còn thiếu của [ADR 0024](0024-minh-ux-bulk-pricing-public-qr.md). ADR 0024 đã có giá phụ tùng và phần nhận snapshot ở Inventory, nhưng Service Request chưa liên kết dòng báo giá với phụ tùng và chưa phát event.

## Quyết định

- **Dòng PART phải chọn từ danh mục Inventory.** Vật tư ngoài danh mục dùng loại `OTHER`. Dòng LABOR, TRAVEL và OTHER giữ nguyên cách nhập mô tả và đơn giá.
- **Giá dòng PART luôn là giá chuẩn (`standardPrice`) của kho, không sửa được.** Giai đoạn này chưa có ghi đè giá, nên không cần lý do sửa giá. Nếu sau này cho phép thì sẽ có quyết định riêng. Phụ tùng chưa có giá chuẩn hoặc đã ngừng (`INACTIVE`) thì không báo giá được.
- **Server tự định giá.** Khi tạo hoặc sửa bản nháp, Service Request gọi `GET /parts?ids=…` với token của người dùng (ADR 0004). Inventory kiểm tra lại `inventory:read` và bỏ giá vốn khỏi kết quả.
  - Mô tả dòng là `SKU · tên`.
  - Phụ tùng không cho số lẻ thì số lượng phải nguyên.
  - Một phụ tùng chỉ được một dòng; tối đa 50 dòng phụ tùng.
  - Báo giá có phụ tùng phải dùng VND.
  - Client có thể gửi `unitPrice` để đối chiếu. Giá đó khác giá chuẩn thì trả `409 ESTIMATE_PART_PRICE_CHANGED`, server không tự đổi số tiền.
- **Chụp lại tại thời điểm định giá.** `cost_estimate_items` lưu `part_id` (tham chiếu logic, không FK xuyên DB), `part_sku`, `part_unit` và `catalog_pricing_version`. Báo giá đã gửi hoặc đã duyệt không đổi theo danh mục.
- **Gửi khách:** server đọc lại danh mục trước khi khóa bản ghi.
  - Phụ tùng ngừng hoặc mất thì chặn.
  - Giá chuẩn khác giá trong nháp thì trả `409 ESTIMATE_PART_PRICE_CHANGED` kèm danh sách dòng; người lập mở bản nháp để nhận giá mới rồi lưu lại.
  - Dòng PART cũ chưa gắn danh mục phải chọn lại.
  - Chỉ so giá chuẩn. `pricingVersion` cũng tăng khi chỉ sửa giá vốn, nên không dùng nó để chặn.
- **Khách hàng** chỉ thấy mô tả, số lượng, đơn giá và thành tiền. `partId`, SKU, đơn vị và phiên bản giá chỉ trả cho nhân viên.
- **Event `CostEstimatePartsSnapshot.v1`** được ghi vào outbox trong cùng transaction với thao tác gây ra nó.
  - Khách duyệt: snapshot `APPROVED` gồm các dòng PART đã liên kết. Báo giá duyệt không có phụ tùng vẫn phát snapshot rỗng để Inventory biết đã duyệt.
  - Yêu cầu bị hủy (trực tiếp hoặc qua hủy Work Order), bị từ chối, hoặc mở lại để báo giá lại: snapshot `WITHDRAWN` rỗng.
  - `service_requests.estimate_parts_version` tăng theo từng yêu cầu và là `sourceVersion`. `estimate_parts_estimate_id` giữ báo giá đang có hiệu lực, để không phát `WITHDRAWN` khi chưa có gì.
- **Không giữ hàng.** Ô chọn phụ tùng hiện số khả dụng ở kho trong phạm vi người dùng chỉ để tham khảo; hết hàng vẫn báo giá được. Màn Work Order có nút điền sẵn phiếu xin cấp từ báo giá đã duyệt. Số gợi ý bằng số đã duyệt trừ phiếu đang chờ, giao dịch đang xử lý và số đã xuất; người dùng vẫn kiểm tra và tự gửi phiếu.

## Ảnh hưởng

- Service Request cần `INVENTORY_SERVICE_URL`. Biến này đã có trong `.env.example`, `compose.demo.yml` và CI.
- Inventory: `GET /parts` thêm bộ lọc `ids` (tối đa 50, phân tách bằng dấu phẩy) và `compatibleModelId`.
- Migration `20261206120000_estimate_part_pricing` chỉ thêm cột. Dữ liệu cũ giữ nguyên; dòng PART cũ không có `part_id` và không vào snapshot.
- Khi lưu hoặc gửi báo giá có phụ tùng: không gọi được Inventory thì trả 503 `UPSTREAM_UNAVAILABLE`; Inventory trả lỗi thì trả 502. Báo giá không có phụ tùng không gọi Inventory.

[API Service Request](../api/service-request.yaml) · [API Inventory](../api/inventory.yaml) · [Event catalog](../architecture/events.md)
