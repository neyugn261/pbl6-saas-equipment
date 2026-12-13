# Sửa và kiểm tra phục hồi báo giá hết hạn

Ngày: 13/12/2026. Nhánh: `fix/expired-cost-estimates`, baseline `develop@0ca652f`.
Quyết định nghiệp vụ: [ADR 0033](../decisions/0033-expired-estimate-recovery.md).
Phạm vi: backend Service Request và tài liệu; không sửa web/mobile.

## Hành vi sau sửa

`SENT` có `validUntil` trước hôm nay theo giờ Việt Nam → `EXPIRED`. Nếu là
revision mới nhất và SR đang chờ khách, chưa có bản thay thế đang hiệu lực
hoặc WO đang mở đã ghi nhận, SR trở về `REVIEWING`. Cả hai ghi dữ liệu dùng
cùng transaction với lịch sử và `ServiceRequestStatusChanged.v1`. Lịch sử
ghi tác nhân hệ thống (`changedBy: null`) và lý do báo giá hết hạn.

Kết luận/snapshot bảo hành và báo giá cũ được giữ nguyên. SM tạo revision
`n+1`, kiểm tra nội dung/giá/hạn rồi gửi lại theo API cũ. Khách phải chấp
thuận bản mới; không kéo dài bản cũ hoặc bỏ qua đồng ý chi phí.

- Detail trả trạng thái/actions sau đối soát; list/summary đối soát trước
  bộ lọc và phép đếm để SR xuất hiện trong hàng chờ xem xét.
- Hồ sơ đã `EXPIRED` nhưng còn chờ khách từ phiên bản cũ được phục hồi khi
  đọc hoặc tạo nháp. Không cần migration hoặc backfill SQL.
- Approve/reject/revise bản hết hạn trả `409 ESTIMATE_EXPIRED` sau commit;
  không ghi phản hồi khách hoặc tạo revision. Lặp lại không ghi event/lịch sử
  trùng và không lùi request đã có bản thay thế/đang làm/đã kết thúc.
- Giữ khóa request trước estimate, scope tenant/customer/branch và ràng buộc
  một live revision. WO chỉ được đối chiếu từ SR/ledger do service sở hữu.

## Những file chính

- `apps/service-request-service/src/service-requests/service-requests.service.ts`:
  dùng chung logic hết hạn/phục hồi, cập nhật các đường đọc/tạo/response.
- `service-requests.service.spec.ts`: chỉnh mock query danh sách và kiểm tra
  ranh giới ngày theo Việt Nam.
- `apps/service-request-service/test/db/requests.e2e-spec.ts`: regression HTTP
  qua NestJS với Prisma/PostgreSQL thật.
- README service, OpenAPI, state machine và ADR được cập nhật.

## Kết quả đã chạy

| Lệnh | Kết quả |
| --- | --- |
| `pnpm --filter service-request-service test --runInBand` | 11 suites, 114 tests pass. |
| `pnpm --filter service-request-service test:e2e` | 2 suites, 28 tests pass. |
| `pnpm --filter service-request-service test:e2e:db` | 3 suites, 106 tests pass; PostgreSQL `service_request_test_db`, có kiểm tra tên DB trước truncate. |
| `pnpm --filter notification-service test --runInBand` | 9 suites, 78 tests pass. |
| `pnpm --filter service-request-service lint` | Pass. |
| `pnpm --filter service-request-service typecheck` | Pass. |
| `pnpm --filter service-request-service build` | Pass. |
| Parse OpenAPI YAML bằng Python và `git diff --check` | Pass. |

Bộ DB test chạy migrate deploy trên DB test; cả 10 migration đã có, không
có migration mới hoặc pending. Không chạy migration/seed/reset trên DB demo.

Regression mới kiểm tra:

1. Hết hạn ở lúc khách duyệt: estimate/request/history/outbox commit trước
   409, SM tạo revision 2 và khách duyệt thành công; bản cũ bị chặn.
2. Hồ sơ legacy EXPIRED phục hồi từ detail, estimates, list, summary và tạo
   nháp; đọc lặp chỉ có một history/event.
3. Query `status=REVIEWING` và summary đồng thời nhìn thấy hồ sơ vừa phục hồi.
4. Giữ snapshot và kết luận bảo hành; nháp mới không hiển thị cho khách.
5. Không lùi request có replacement DRAFT/SENT/APPROVED, trạng thái đã tiếp
   tục/đóng/hủy, `activeWorkOrderId` hoặc receipt WO đang mở/chờ đồng bộ.
6. Đọc hồ sơ, khách duyệt/từ chối bản cũ và hai SM tạo nháp cùng lúc: chỉ một
   live draft, không trùng revision/lịch sử, không ghi phản hồi khách quá hạn.
7. Revision bị supersede trong lúc chờ khóa không bị chuyển lại EXPIRED;
   detail trả request/actions mới. Báo giá APPROVED không bị hết hạn lại.
8. Lỗi trước commit rollback estimate/request/history/outbox cùng nhau.
9. Có hiệu lực hết ngày Việt Nam; đổi ngày sau khi lấy khóa thì bị chặn.
10. Khác tenant/customer/branch không được đọc/ghi hoặc kích hoạt phục hồi
    hồ sơ ngoài scope. Customer đúng scope có thể kích hoạt hết hạn nhưng
    không được quyền tạo báo giá.

## Giới hạn và chạy thử trên giao diện cũ

Các test DB chạy API Service Request với fake Asset/Inventory/branch lookup;
không phải toàn stack Gateway/RabbitMQ hay nghiệm thu trình duyệt/Android.
Notification chỉ chạy unit regression trong đợt này. Source UI khách hàng,
mobile, theme và hợp đồng payload/version event không đổi.

Để kiểm tra thủ công khi chạy lại service:

1. Mở hồ sơ có báo giá đã quá `validUntil` theo ngày Việt Nam, hoặc tải
   hàng chờ yêu cầu. SR đủ điều kiện xuất hiện lại ở `REVIEWING`.
2. SM mở lập dự toán, tạo bản mới, chọn hạn hợp lệ và gửi khách. Backend
   hiện dùng create-draft; chức năng tự điền từ bản cũ sẽ làm ở UI SM mới.
3. Portal cũ thấy lịch sử EXPIRED và bản SENT mới; Customer Admin duyệt
   bản mới thì SR sang ACCEPTED. Link/action cũ không duyệt được bản hết hạn.

Không có scheduler mới: request chỉ được đối soát khi có truy cập API liên
quan, không cam kết tự đổi trạng thái ở nửa đêm lúc không có người truy cập.
Đối soát list/summary chạy tuần tự trong scope, phù hợp MVP; quy mô lớn cần
batch/scheduler riêng. Không khẳng định đã restart hoặc triển khai server.
