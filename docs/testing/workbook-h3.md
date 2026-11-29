# H3 — nhập workbook, đối chiếu và tiếp tục phần lỗi

Ngày kiểm chứng: 28/11/2026. Worktree hiện tại, branch `huyfix`.

## Phạm vi và ownership

- Web đọc workbook ba sheet, giữ số dòng vật lý XLSX (kể cả khi có dòng trống),
  chuẩn hóa ngày Excel và giữ mã/serial dạng văn bản.
- Organization sở hữu Customer, Customer Site, Contact và Location. Web chỉ dùng
  lookup business code và REST tạo bản ghi còn thiếu; lookup Contact trả customerCode.
  POST lookup trả HTTP 200 đúng contract. Quyền/tenant/customer scope kiểm tra tại
  Organization; unique constraint của từng loại bản ghi phân xử POST đồng thời.
- Asset sở hữu Equipment, EquipmentRegistration, lịch sử và kết quả batch.
  Backend kiểm tra từng quan hệ tenant/customer/site/location qua Organization client.
  Không dùng database Organization để thực hiện luồng nhập Asset.
- Maintenance sở hữu Plan/Task và việc tạo lịch từ cam kết giới hạn số lần/ngày cố định.
  H3 chỉ lưu snapshot cam kết; không tự kích hoạt bảo hành, tạo thêm quyền lợi hay
  suy diễn khách đã chấp thuận. Model policy/submit/customer confirmation giữ workflow cũ.

## Hành vi

`POST /bulk-handovers/preview` không ghi dữ liệu. Mỗi dòng được phân loại NEW,
EXISTING, DUPLICATE, CONFLICT hoặc MISSING_INFORMATION. Lỗi gồm sheet, row, column,
message, suggestion; lỗi DTO có thêm issues cho từng trường. Web giữ chẩn đoán
của dòng chưa nhập trong kết quả và command phục hồi. Các dòng cùng định danh máy
nhưng khác chủ/nội dung trong workbook bị chặn tất cả, không lấy chủ theo dòng đầu.

Web gửi `allowPartial: true`: xác nhận phần hợp lệ, lưu lại phần lỗi để sửa rồi nạp
lại. Mỗi dòng được cô lập bằng savepoint trong transaction Asset; batch outcome và
các dòng thành công commit cùng nhau. Client cũ không truyền allowPartial vẫn dùng
hành vi nguyên tử. Chỉ cấu trúc file/envelope sai mới chặn trước kiểm tra từng dòng.

Các batch chồng nhau được serialize theo tenant. Backend đối chiếu tất cả Equipment
khớp mã tài sản HOẶC model + serial. Đúng identity/chủ/site/location thì nối
Registration cũ hoặc tạo Registration còn thiếu trên Equipment đó. Khác chủ hoặc
identity, hay snapshot cam kết không khớp thì báo CONFLICT; không tự chuyển chủ hoặc
sửa điều khoản đã nhập. Chỉnh hồ sơ dùng API draft edit có reason/audit hiện hành.

Retry sau timeout dùng nguyên Idempotency-Key/payload để nhận lại snapshot đã commit.
Sửa dữ liệu sau PARTIAL dùng key mới; nạp lại toàn workbook cũng được vì Asset đối
chiếu identity và không tạo lại Registration/quyền lợi cũ. Khi Organization POST
thành công nhưng mất phản hồi, Web lookup lại theo mã trước khi tiếp tục. Nếu Asset
chưa ghi, gửi lại command hoặc nạp workbook sẽ dùng các bản ghi Organization đã có
và tạo phần Asset còn thiếu. Không có distributed transaction giữa hai service.

## Kiểm chứng và lệnh chạy

```powershell
node scripts/check-workbook-h3.cjs
node scripts/test-workbook-h3.cjs
pnpm.cmd --filter asset-service test --runInBand
pnpm.cmd --filter asset-service typecheck
pnpm.cmd --filter asset-service lint
pnpm.cmd --filter asset-service build
pnpm.cmd --filter organization-service test --runInBand
pnpm.cmd --filter organization-service test:e2e:db
pnpm.cmd --filter organization-service typecheck
pnpm.cmd --filter organization-service lint
pnpm.cmd --filter organization-service build
pnpm.cmd --filter web test
pnpm.cmd --filter web lint
pnpm.cmd --filter web build
```

Migration runner bắt buộc URL có tên chính xác asset_test_db,
organization_test_db, maintenance_test_db; thiếu Maintenance test URL thì suy ra
cùng server/credentials của Asset test với tên maintenance_test_db. Runner không
in credentials, không reset dev DB. Chỉ tạo thêm DB test còn thiếu và shadow riêng
asset_h3_shadow_test_db, organization_h3_shadow_test_db,
maintenance_h3_shadow_test_db; không dùng shadow dev. Mỗi service chạy migrate deploy
hai lần, so migration với Prisma schema trên shadow test, rồi so DB test thật với
schema. Cả ba service đều PASS hai lần migrate và hai phép drift.

Phát hiện và sửa sai lệch mapping catalog đang có: updated_at, tên index và FK
trong schema Asset được chỉnh khớp migration SQL. Không sửa migration cũ. Sửa
runtime DI import của EquipmentCatalogService để AppModule thực sự khởi động.

Kết quả ở mốc H3 ban đầu (kết quả bổ sung hiện tại xem seller-workbook-h1-h7.md):

- Asset unit: 11 suites, 82/82 tests PASS.
- Asset H3/Minh UX HTTP + PostgreSQL: 14/14 tests PASS.
- Organization unit: 5 suites, 18/18 tests PASS.
- Organization DB integration: 5 suites, 49/49 tests PASS.
- Web toàn bộ: 187/187 tests PASS; H3 + workbook writer riêng 8/8 PASS (6 ca H3, 2 ca writer).
- Lint và typecheck Asset/Organization PASS; Web lint PASS.
- Build Asset/Organization PASS. Web production build PASS; còn warning chunk >500 kB.

Các ca mới bao phủ nhập phần hợp lệ, lỗi từng trường, sửa rồi nạp lại, mất phản hồi
sau Contact commit, mất phản hồi sau Asset commit, Organization xong nhưng Asset
chưa commit, giữ nguyên key khi retry, trùng/xung đột identity, chặn cả hai chủ trong
workbook, hai khách dùng cùng contactCode, batch chồng nhau, Equipment chưa có
Registration và giữ duy nhất Warranty đang tồn tại. Bộ test cũ vẫn kiểm tra rollback
atomic của client legacy, key/payload conflict và scope tenant/customer.

Asset integration dùng HTTP và PostgreSQL thật với Organization client fixture có
scope rõ ràng. Organization integration chạy riêng trên PostgreSQL thật. Web test
chạy handler/effect thật với API doubles. Ở mốc H3 ban đầu chưa có browser E2E và tải
2.000 dòng. Hai bước này đã được chạy ở đợt H1–H7 ngày 28/11/2026: browser production
PASS, API preview 7.420 ms/import 69.276 ms cho fixture XLSX 2.000 dòng. Xem
[seller-workbook-h1-h7.md](seller-workbook-h1-h7.md) để phân biệt bằng chứng browser,
phép đo API và các giới hạn ownership còn lại.
