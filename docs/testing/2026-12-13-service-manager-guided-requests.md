# Kiểm tra giao diện xử lý Service Request của Service Manager

> Bản nghiệm thu ngày 13/12 lưu luồng báo giá trước khi chuyển đổi. Khi kiểm thử sửa chữa hoặc bảo hành, dùng [ca tại hiện trường](2026-12-23-onsite.md) theo [ADR 0034](../decisions/0034-onsite-service.md).

Ngày 13/12/2026. Nhánh `feature/service-manager-guided-requests`, nền
`develop@88eb3f4`. Tham chiếu
[kế hoạch triển khai](../plans/2026-12-13-service-manager-request-ui-implementation.md).

## Phạm vi triển khai

- Chỉ tài khoản `TENANT_STAFF` có role `SERVICE_MANAGER` dùng trang xử lý mới
  tại `/app/service-requests/:id` và alias `/requests/:id`. Route portal và
  các vai trò khác giữ trang cũ.
- Năm chặng Tiếp nhận → Phương án → Điều phối → Thực hiện → Xác nhận lấy từ
  dữ liệu backend; chỉ mở hồ sơ không tự review hay accept.
- Tự đọc thiết bị và bảo hành; phân biệt còn hạn, ngoài hạn, chưa ghi nhận
  và nguồn bàn giao xác nhận không kèm bảo hành. Giữ snapshot tiếp nhận.
- Hiện một vùng việc chính: thẩm định, báo giá, điều phối hoặc theo dõi kết
  quả. Ngoại lệ nằm trong menu; trao đổi và lịch sử có thể thu gọn.
- Báo giá giữ draft, revision, giá phụ tùng, preview theo tổng backend, xác
  nhận gửi và lịch sử. Bản hết hạn/từ chối được dùng để soạn bản mới.
- Điều phối tại trang SR: tạo và phân công, hoặc tạo trước rồi phân công
  sau; tra cứu WO trước khi ghi, giữ dấu gửi chưa rõ kết quả qua reload.
- Thêm nhóm SR đã tiếp nhận trên dashboard; danh sách có đường vào xử lý và
  giữ bộ lọc khi quay lại. Phần phân công ở trang WO được đưa lên trên cho SM.
- CSS giới hạn trong `.sm-request-workspace`, dùng token Workshop hiện có.
  Không đổi theme chung, backend, schema, event contract hay mã Flutter.

## Kiểm tra tự động

| Kiểm tra | Kết quả |
| --- | --- |
| `pnpm --filter web test` | 296/296 pass, không skip. |
| `pnpm --filter web lint` | Pass. |
| `pnpm --filter web build` | Pass, bao gồm `tsc -b`. |
| Kiểm tra trình duyệt với dữ liệu SR/WO mô phỏng | 19 tình huống × 2 chiều rộng 1440/390 px; không tràn ngang, không lỗi JavaScript, không POST khi mở trang, tối đa một nút chính. |

Test mới kiểm tra bộ xác định bước, phân quyền chọn trang, dữ liệu thẩm định
không chọn sẵn, expected version, giờ Việt Nam, tra cứu trước khi tạo WO,
khóa thao tác sau timeout qua remount, DELETE 204 và trường hợp tạo lệnh thành
công nhưng phân công lỗi rồi phân công lại trên cùng lệnh. Test cũ của portal
và các vai trò khác tiếp tục chạy trong bộ kiểm tra web.

Build còn hai cảnh báo đã có ở baseline: `PlatformPages.tsx` vừa được import
tĩnh vừa được import động, và bundle chính lớn hơn 500 kB. Đây là cảnh báo
đóng gói; build vẫn thành công. Nhánh này không thay cấu hình bundle.

## Kiểm tra với backend local

Đã thực hiện luồng ngoài bảo hành trên dữ liệu nghiệm thu riêng: lập và gửi
báo giá 250.000 VND qua UI SM → Customer Admin duyệt trên portal hiện hành →
tạo lệnh và phân công qua UI SM → kỹ thuật viên nhận, bắt đầu, gửi báo cáo
qua API hiện hành → khách xác nhận trên portal → SR `CLOSED`, SM thấy kết thúc.
Không thay giao diện hoặc contract của khách/kỹ thuật viên để chạy luồng này.

Các tài khoản SM chỉ đọc được SR thuộc chi nhánh được cấp; 404 khi dùng
tài khoản sai chi nhánh là hành vi phân quyền. Kịch bản trình duyệt phải mở
tab “Bảo hành & dự toán” trước khi tìm nút duyệt trên portal cũ.

**Giới hạn:** chưa nghiệm thu trực tiếp trên ứng dụng Flutter; chưa hoàn tất
ma trận tích hợp thật cho tất cả ca thẩm định, từ chối chi phí, khảo sát, tạm
dừng, mở lại và mất mạng. Bộ 38 tình huống trình bày dùng dữ liệu mô phỏng,
không thay cho kiểm tra end-to-end của toàn bộ ma trận. Dữ liệu nghiệm thu
local mang nhãn `[UI acceptance]`; không reset bộ demo.

## Lỗi backend phát hiện và cách UI xử lý

`POST /work-orders/quick-dispatch` trả 500 tại
`apps/workorder-service/src/work-orders/work-orders.repository.ts`, lời gọi
`tx.workOrderStatusHistory.createMany()`: payload dùng `createdAt`, nhưng
model Prisma `WorkOrderStatusHistory` chỉ có `changedAt`. Log xác nhận
`PrismaClientValidationError: Unknown argument createdAt`; transaction bị
rollback nên không tạo được lệnh qua endpoint đó.

UI mới gọi `POST /work-orders`, rồi `POST /work-orders/:id/assign`. Nếu bước
phân công thất bại, lệnh đã tạo vẫn tồn tại và được dùng để phân công tiếp;
không tạo thêm lệnh. Khi phản hồi không rõ, khóa gửi và đối soát trước.

Backend quick-dispatch chưa được sửa trong nhánh này. Những màn cũ còn dùng
endpoint đó vẫn có thể gặp lỗi 500; cần sửa riêng tên trường lịch sử và chạy
test tạo/phân công cùng transaction. Không cần migration để sửa tên field
payload theo schema hiện có.
