# Servio — tiến độ tại hiện trường

Nhánh feature/onsite-service từ 50d71dc. Giai đoạn hiện tại là rà soát sau phase 5. Tất cả 6 giai đoạn đã có thay đổi. **PARTIAL** theo điều kiện nghiệm thu nghiêm ngặt, chưa phát hành. Giữ nguyên file kế hoạch chưa commit có từ đầu.

| Phase | Đã triển khai | Chưa xác minh hoặc còn thiếu |
|---|---|---|
| 0 PARTIAL | ADR 0034, state machine, OpenAPI, event, cờ tương thích | Review kiến trúc chung và diễn tập rollout trên bản sao dữ liệu cũ |
| 1 PARTIAL | SR review → phân công, quản lý thay Dispatcher, dùng notification hiện có | Kiểm tra thông báo tới thiết bị thật và rà tài khoản cũ |
| 2 PARTIAL | Chẩn đoán, ảnh đã xác minh, kiểm tra nguyên nhân và điều khoản, hướng xử lý | Chưa thử chụp camera thực tế, điều khoản người bán phức tạp |
| 3 PARTIAL | Phí 100.000 ₫, giá Inventory, ký, từ chối và phiên bản | Phục hồi tự động sau khi app bị đóng giữa lúc tải chữ ký, chữ ký sau khi offline |
| 4 PARTIAL | Phiếu cùng key, cấm tạo thủ công trên WO mới, đồng bộ cấp đủ/thiếu và cấp lại, dùng luồng trả cũ | Chưa có worker gửi lại khi kho mất kết nối. Cần kiểm tra lại hủy WO giữa lúc tạo phiếu và thu hồi phần chưa cấp |
| 5 PARTIAL | Chặn hoàn tất sớm, ký nghiệm thu độc lập, đóng SR theo kết quả, timeline web, portal | Chưa xác minh một phiên xuyên suốt tất cả dịch vụ và mobile thật. Xác nhận thực dùng vẫn sau báo cáo theo ADR 0015 |

## Kiến trúc và API

- Cờ ONSITE_SERVICE_ENABLED mặc định false tại Service Request. Chỉ áp dụng lúc tạo REPAIR/WARRANTY mới. Dispatcher cũ giữ quyền hồ sơ cũ nhưng không cấp vai trò mới. Không tự thay đổi tài khoản hiện hữu.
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
3. Rà lại điều kiện gộp báo giá hiện trường vào báo cáo doanh nghiệp và cách xử lý kỳ hạn báo giá cũ. Xác minh toàn trang, keyboard, focus, phân quyền nhiều chi nhánh. Chỉ bật cờ sau khi nghiệm thu.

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
