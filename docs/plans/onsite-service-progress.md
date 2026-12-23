# Servio — tiến độ tại hiện trường

Nhánh feature/onsite-service. Cập nhật ngày 24/12/2026. Quy trình hiện trường mặc định cho sửa chữa và bảo hành. Tổng thể PARTIAL do chưa xác minh đầy đủ trên thiết bị thật.

| Phase | Đã triển khai | Chưa xác minh hoặc còn thiếu |
|---|---|---|
| 0 PARTIAL | ADR 0034, state machine, OpenAPI, event, chuyển dữ liệu ca mở | Review kiến trúc chung và diễn tập rollout trên bản sao dữ liệu cũ |
| 1 PARTIAL | SR review → phân công, quản lý thay Dispatcher, dùng notification hiện có | Kiểm tra thông báo tới thiết bị thật và rà tài khoản cũ |
| 2 PARTIAL | Chẩn đoán, ảnh đã xác minh, kiểm tra nguyên nhân và điều khoản, hướng xử lý | Chưa thử chụp camera thực tế, điều khoản người bán phức tạp |
| 3 PARTIAL | Phí 100.000 ₫, giá Inventory, ký, từ chối và phiên bản | Phục hồi tự động sau khi app bị đóng giữa lúc tải chữ ký, chữ ký sau khi offline |
| 4 PARTIAL | Phiếu cùng key, cấm tạo thủ công trên WO mới, đồng bộ cấp đủ/thiếu và cấp lại, dùng luồng trả cũ | Chưa có worker gửi lại khi kho mất kết nối. Cần kiểm tra lại hủy WO giữa lúc tạo phiếu và thu hồi phần chưa cấp |
| 5 PARTIAL | Chặn hoàn tất sớm, ký nghiệm thu độc lập, đóng SR theo kết quả, timeline web, portal | Chưa xác minh một phiên xuyên suốt tất cả dịch vụ và mobile thật. Xác nhận thực dùng vẫn sau báo cáo theo ADR 0015 |

## Kiến trúc và API

- Bỏ cờ cấu hình. REPAIR/WARRANTY luôn phân công trước chẩn đoán. Chuyển các ca mở theo [ADR 0034](../decisions/0034-onsite-service.md).
- Migrations cùng tên 20261223000100_onsite_service trong service-request-service và workorder-service. Hai cột bổ sung lần lượt là service_requests.onsite boolean mặc định false và work_orders.onsite jsonb nullable. Prisma migrate deploy đã thành công trên DB sạch. Drift không chênh lệch ở SR, WO và Inventory.
- Khác đề xuất ban đầu về chủ sở hữu. Báo giá và bản ký tại hiện trường lưu theo phiên bản trên WO để khóa cùng phân công. Không tạo thêm bản ghi CostEstimate trong SR. Báo cáo đọc bảng CostEstimate cũ không tự bao gồm báo giá mới.
- GET /service-requests/{id}, GET /internal/service-requests/{id}, POST /work-orders, GET /work-orders/{id}, assign, complete, sign-off và POST /work-orders/{id}/part-requests thay đổi điều kiện hoặc dữ liệu. Thêm POST /work-orders/{id}/onsite và GET /onsite-requests/{requestId} ở Work Order. WorkOrderCreated.v1 thêm onsite tùy chọn. Phải cập nhật consumer trước khi bật cờ.
- Gửi phiếu qua REST khi đã commit, không gửi token qua RabbitMQ. Bước SUBMITTING được lưu để thử lại cùng key. Cập nhật số liệu qua sync. Chưa chạy lại tự động khi không có người mở ứng dụng. Báo giá cho phép tối đa 50 linh kiện, số lượng nguyên, đơn giá VND nguyên.

## Kết quả kiểm thử

- Lint monorepo, typecheck, build, git diff --check, kiểm tra cú pháp seed, Compose và parse YAML đạt. Vite có cảnh báo chunk lớn và import tĩnh/động. Chưa chạy seed lên môi trường demo của người dùng.
- Unit và test ứng dụng qua pnpm recursive. 715 Jest pass, 3 event skip ở lần mặc định. Chạy riêng event-contracts với RabbitMQ địa phương 37/37 đạt. Web 329/329. PostgreSQL riêng 107 SR + 246 WO + 90 Inventory đạt. Script smoke-onsite qua cả COVERED và CHARGE, kiểm tra 600.000 ₫, giá trước và sau ký, một phiếu, không trừ kho.
- Flutter analyze và build web đạt. 239 test đạt, 2 smoke cần Gateway/runtime bị skip. Đã chạy 12 bài widget mới với light/dark và 2 cỡ màn hình, ảnh Chrome của thành phần xem lại ở 5 kích thước. Ảnh không phải bằng chứng phiên end-to-end. Chưa build Android/iOS.
- Các lỗi ban đầu được xử lý bằng cập nhật fixture và giữ nguyên kiểm tra nghiệp vụ. Đã tái hiện lỗi web và KPI trên bản gốc. Sửa bộ dữ liệu test hàng nhập kho, vị trí kho, hồ sơ nâng cấp ở trạng thái đã phê duyệt. Lỗi một lần do build dọn dist trong lúc test đã được chạy lại tuần tự.
- [Ma trận 13 kịch bản và hướng dẫn chạy](../testing/2026-12-23-onsite.md) · [Ảnh kiểm tra](../testing/artifacts/onsite/) · [ADR 0034](../decisions/0034-onsite-service.md)

## Việc ưu tiên tiếp theo

1. Chạy demo tách biệt với Gateway, đăng nhập từng vai trò, MinIO và thiết bị thật. Thử gián đoạn lúc ký, quay lại sau khi app bị đóng và chuyển KTV.
2. Đối soát phiếu còn mở khi hủy lệnh, xử lý tự động khi kho khôi phục, xác minh thực dùng và hoàn trả trên một ca thật. Kiểm thử nhánh hỗ trợ kho khác.
3. Rà lại điều kiện gộp báo giá hiện trường vào báo cáo doanh nghiệp và cách xử lý kỳ hạn báo giá cũ. Xác minh toàn trang, keyboard, focus, phân quyền nhiều chi nhánh.

## File thay đổi trong phiên

- `.env.example`
- `apps/inventory-service/src/inventory/references.client.ts`
- `apps/inventory-service/src/part-requests/requests.service.ts`
- `apps/inventory-service/test/inventory-db.integration.ts`
- `apps/inventory-service/test/low-stock-broker.integration.ts`
- `apps/inventory-service/test/part-requests.integration.ts`
- `apps/mobile/lib/features/workspace/job_actions.dart`
- `apps/mobile/lib/features/workspace/job_parts.dart`
- `apps/mobile/lib/features/workspace/onsite_screen.dart`
- `apps/mobile/lib/features/workspace/report_form.dart`
- `apps/mobile/lib/features/workspace/workspace_repository.dart`
- `apps/mobile/test/onsite_test.dart`
- `apps/organization-service/src/tenants/upgrade.service.spec.ts`
- `apps/service-request-service/prisma/migrations/20261223000100_onsite_service/migration.sql`
- `apps/service-request-service/prisma/schema.prisma`
- `apps/service-request-service/src/events/work-order-events.consumer.ts`
- `apps/service-request-service/src/service-requests/follow-up.ts`
- `apps/service-request-service/src/service-requests/service-requests.service.spec.ts`
- `apps/service-request-service/src/service-requests/service-requests.service.ts`
- `apps/service-request-service/test/db/work-order-lifecycle.e2e-spec.ts`
- `apps/web/src/App.tsx`
- `apps/web/src/features/workspace/service-request/ManagerDispatchStep.tsx`
- `apps/web/src/features/workspace/service-request/OnsiteSummary.tsx`
- `apps/web/src/features/workspace/service-request/ServiceManagerRequestPage.tsx`
- `apps/web/src/features/workspace/service-request/onsite.css`
- `apps/web/src/features/workspace/service-request/request-workspace-state.ts`
- `apps/web/src/features/workspace/service-request/workspace-types.ts`
- `apps/web/src/types/domain.ts`
- `apps/web/test/live-administration.test.mjs`
- `apps/web/test/request-workspace-state.test.mjs`
- `apps/web/test/workshop.test.mjs`
- `apps/workorder-service/prisma/migrations/20261223000100_onsite_service/migration.sql`
- `apps/workorder-service/prisma/schema.prisma`
- `apps/workorder-service/scripts/smoke-onsite.cjs`
- `apps/workorder-service/src/attachments/attachments.repository.ts`
- `apps/workorder-service/src/references/references.client.ts`
- `apps/workorder-service/src/work-orders/onsite.controller.ts`
- `apps/workorder-service/src/work-orders/onsite.spec.ts`
- `apps/workorder-service/src/work-orders/onsite.ts`
- `apps/workorder-service/src/work-orders/work-orders.module.ts`
- `apps/workorder-service/src/work-orders/work-orders.repository.ts`
- `apps/workorder-service/src/work-orders/work-orders.service.ts`
- `apps/workorder-service/src/work-orders/workflow.service.ts`
- `apps/workorder-service/test/db/maintenance-replacement.e2e-spec.ts`
- `apps/workorder-service/test/db/technicians-kpi.e2e-spec.ts`
- `apps/workorder-service/test/db/week2.e2e-spec.ts`
- `compose.demo.yml`
- `docs/api/inventory-part-requests.yaml`
- `docs/api/service-request.yaml`
- `docs/api/workorder.yaml`
- `docs/architecture/events.md`
- `docs/architecture/state-machines.md`
- `docs/decisions/0034-onsite-service.md`
- `docs/plans/onsite-service-progress.md`
- `docs/testing/2026-12-23-onsite.md`
- `packages/auth/src/catalog.ts`
- `packages/event-contracts/src/catalog.ts`
- `packages/service-kit/src/http-client.ts`
- `scripts/demo/seed.cjs`
- `docs/testing/artifacts/onsite/` gồm 17 ảnh PNG.

## Chuyển sang quy trình mặc định ngày 24/12/2026

- Đã bỏ biến bật tắt, chặn các thao tác duyệt giá cũ cho ca tại chỗ và xử lý mở lại ca lịch sử. Cập nhật hợp đồng API, hướng dẫn demo và các fixture thiết bị.
- Đã chạy hai migration `20261224000100_onsite_cutover` trên PostgreSQL phát triển sau khi diễn tập trong transaction rollback. Chuyển 5 yêu cầu mở và 2 lệnh đang làm, giữ 2 hồ sơ đóng. Đã chạy lại seed không reset và đọc chi tiết bằng API kỹ thuật viên ở hai chi nhánh. Ca HCM lấy đúng thời hạn, ca Đà Nẵng chờ ký 125.000 ₫.
- Seed sạch qua Gateway có 7 yêu cầu, 6 lệnh gồm 2 bảo trì, 2 phiếu kho, 2 nghiệm thu. Các tệp ký mẫu có dấu DEMO. Kho đối chiếu vật tư đã cấp kể cả khi chưa từng có phiếu tự động.
- Thay đổi chính trong Service Request, Work Order, seed Asset, `scripts/demo/{seed,onsite-cutover,catalog,test}.cjs`, ảnh ký mẫu, cấu hình, OpenAPI và ADR 0034.
- Lint, build và typecheck hai service đạt. Jest Service Request 114/114, Work Order 90/90, PostgreSQL Service Request 110/110. `pnpm test:demo-seed` đạt 17 kiểm thử và kịch bản ba lượt seed. Sau chỉnh sửa cuối ở khâu đối chiếu kho, smoke WO–Inventory đạt cả hai nhánh và seed sạch với `--test --reset --strict` đạt. Hai hợp đồng YAML đọc được.
- Đợt này kiểm tra qua API và DB, chưa chạy lại UI web hoặc thiết bị thật. Giữ PARTIAL cho các tiêu chí UX chưa xác minh. Không triển khai production.

## Khôi phục tải chữ ký trên Android

- Sửa địa chỉ công khai MinIO trên máy phát triển, khởi động lại Work Order Service. Cách cấu hình khi đổi mạng nằm trong apps/mobile/README.md.
- Dùng chung AttachmentClient.uploadSignature cho báo giá và nghiệm thu. Giữ khóa gửi lại theo tệp, kiểm tra phân công và người gửi, tách hai loại chữ ký, giữ nguyên ảnh/PDF đang chờ. Không đánh đồng xung đột tệp cục bộ với thay đổi phiên đăng nhập.
- Đã cài APK debug trên emulator-5554 bằng install -r. Kiểm tra trực quan tab Tệp có chữ ký nghiệm thu đang chờ, nút báo cáo khả dụng. Gateway và MinIO trả HTTP 200. Hai lượt PUT PNG qua Android dùng URL do API cấp trả 200, hủy trước khi ghi nhận để tránh thay đổi nghiệp vụ.
- flutter analyze sạch, 245 test qua và 2 test tích hợp tùy chọn chưa chạy. Widget nghiệm thu kiểm tra ID tệp gửi cùng báo cáo. Chưa ký hay hoàn thành công việc của người dùng, chưa xác minh trên điện thoại thật.
