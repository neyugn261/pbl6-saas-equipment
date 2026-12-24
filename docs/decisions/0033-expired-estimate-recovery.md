# ADR 0033 — Yêu cầu quay về xem xét khi báo giá hết hạn

Ngày: 13/12/2026. Accepted theo yêu cầu chủ dự án trong phiên sửa backend.
Bổ sung [state machine](../architecture/state-machines.md) và thay quyết định
tạm giữ SR ở `AWAITING_CUSTOMER_APPROVAL` sau khi estimate hết hạn.

## Quyết định

- `validUntil` vẫn là ngày theo `Asia/Ho_Chi_Minh`, có hiệu lực hết ngày đó.
  Chỉ bản `SENT` có hạn trước hôm nay mới hết hạn; `APPROVED` không bị đổi
  trạng thái khi quá ngày vốn dùng để khách phản hồi.
- Phát hiện hết hạn theo cơ chế lazy hiện có. Sau khi khóa request rồi estimate,
  chuyển estimate sang `EXPIRED`. Nếu đó là revision mới nhất, không có bản
  `DRAFT/SENT/APPROVED` khác và không có Work Order đang mở đã ghi nhận ở SR
  hoặc ledger, chuyển SR `AWAITING_CUSTOMER_APPROVAL` → `REVIEWING`.
- Hai thay đổi, một dòng lịch sử và event `ServiceRequestStatusChanged.v1`
  dùng cùng transaction. `changedBy = null` vì đây là hết hạn tự động; lý do
  là “Báo giá hết hạn, cần thống nhất lại chi phí.” Người mở trang không bị
  ghi nhận thành người chủ động mở lại hoặc người phản hồi báo giá.
- Giữ snapshot bảo hành, kết luận thẩm định, hạng mục và revision cũ. Không
  kéo dài hạn hay chuyển bản cũ trở lại `SENT`. SM tạo nháp `n+1` bằng API
  hiện có, kiểm tra nội dung/giá, chọn hạn phù hợp rồi gửi khách duyệt lại.
- Approve/reject/revise trên bản đã hết hạn đều trả `409 ESTIMATE_EXPIRED`
  sau khi transaction hết hạn được commit. Không ghi phản hồi khách hoặc
  tự tạo revision mới. Khách chỉ phê duyệt bản `SENT` còn hiệu lực.
- Detail và danh sách estimates thực hiện đối soát trước khi trả response.
  Detail đọc lại trạng thái request sau đối soát, kể cả khi thao tác đồng
  thời đã tạo revision khác trước lúc lấy được khóa.
- List/summary đối soát các request chờ báo giá trong phạm vi xác thực trước
  khi áp dụng bộ lọc và đếm. Nhờ đó yêu cầu hết hạn xuất hiện trong nhóm
  `REVIEWING` dù người dùng chưa mở chi tiết. Không phụ thuộc scheduler.
- Các hồ sơ cũ `EXPIRED` + SR còn chờ khách được sửa bằng cùng cơ chế trên
  khi đọc hoặc trước khi tạo nháp. Đối soát lặp không tạo lịch sử/event trùng.
- Không lùi SR đã tiếp tục xử lý, đã kết thúc, có revision thay thế hoặc WO
  đang mở. Không đổi quyền, tenant/customer/branch scope, schema, payload hay
  version event. Không trực tiếp truy cập DB Work Order.

## Ảnh hưởng

Thay đổi thuộc Service Request Service. Customer Portal và mobile không cần
đổi code: portal vẫn đọc trạng thái/estimate và chỉ duyệt `SENT` theo
`allowedActions`; mobile tiếp tục thực hiện Work Order như trước.

Nháp không hiển thị với khách; bản hết hạn vẫn nằm trong lịch sử. Gửi nháp mới
vẫn chuyển SR về chờ khách và phải nhận chấp thuận mới trước khi điều phối.
Không thay chính sách giá catalogue của [ADR 0029](0029-estimate-part-catalogue-pricing.md).

MVP chấp nhận đối soát lazy trong request đọc và ghi; không cam kết thay đổi
trạng thái đúng thời điểm nửa đêm khi không có truy cập. Danh sách đối soát
tuần tự các hồ sơ cần xử lý trong scope, phù hợp quy mô đồ án; nếu số lượng
lớn cần tách batch/scheduler, không âm thầm bỏ bớt hồ sơ trong phép đếm.

Không cần migration/backfill SQL hay reset dữ liệu demo. Hồ sơ cũ được phục
hồi qua API có scope thay vì sửa dữ liệu xuyên service.
