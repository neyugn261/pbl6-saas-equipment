# Nghiệm thu phần Huy — workbook hậu mãi H1–H7

Ngày: 28/11/2026 (Asia/Saigon). Repository `E:/pbl6-saas-equipment`, branch `huyfix`,
worktree hiện tại. Tiếp tục trên các thay đổi H1–H3 có sẵn, giữ nguyên thay đổi chưa
commit; không reset/checkout/stash/commit và không reset database phát triển.

## Kết luận và ranh giới nghiệm thu

H3 đã có code và bằng chứng kiểm chứng cho partial import, lỗi theo dòng, sửa/nạp lại,
replay mất phản hồi, phục hồi sau Organization thành công/Asset thất bại, identity
conflict và scope backend. Phần Asset/Web của H4–H7 đã triển khai và được kiểm thử
bằng HTTP/PostgreSQL, luồng tài khoản N4 thật, browser production và tải 2.000 dòng.

**Chưa tuyên bố toàn bộ chuỗi H1–H7 và tự động lập lịch Maintenance hoàn tất.**
Asset đã xuất immutable completion event và scoped API, nhưng consumer tạo lịch hữu
hạn, persistent inbox/ack của consumer phải được Khương chốt/triển khai trong service
sở hữu. Không có thao tác ghi DB Maintenance từ Asset. N4 đã tích hợp API mời/kích hoạt,
directory và membership hiện hành; gửi bàn giao sau kích hoạt là thao tác explicit
của Tenant Admin, chưa có automatic activation-event dispatch. Hai giới hạn này không
được che bằng mock thành công hoặc service credential giả.

## Ma trận yêu cầu

| Hạng mục | Hành vi đã kiểm chứng | Bằng chứng / ranh giới |
|---|---|---|
| H1 | Catalog Hãng/Loại theo tenant, Model giữ mã và liên kết, loại dùng nhiều hãng, nhãn legacy mơ hồ cần đối chiếu | Unit catalog/repository, migration/drift, live taxonomy codes; Inventory chỉ tham chiếu stable categoryCode |
| H2 | Tải XLSX trống/mẫu ba sheet, dictionary, Text code/serial, backend code-to-ID qua owner REST | Browser tải/nạp XLSX thật; ZIP/XML xác nhận ba sheet; resolver ghi đè ID do client truyền |
| H3 | NEW/EXISTING/DUPLICATE/CONFLICT/MISSING_INFORMATION; sheet/dòng/cột/hướng sửa; nhập phần hợp lệ; replay/reimport/overlap | Unit + H3 HTTP/PostgreSQL + Web handler tests + live pipeline/browser; không tạo lại Organization/Asset/quyền lợi |
| H4 | YES/NO/UNKNOWN độc lập từng serial, private terms không cần Model template, reason/actor/version/audit, ngày hiệu lực, finite count/fixedDates | Seller integration, SR assessment unit/live, freeze/hash; finite maintenance là WAITING_PLANNING, chưa có Plan do consumer sở hữu |
| H5 | EXPECTED/WAITING_RECIPIENT/WAITING_HANDOVER/COMPLETED; STORE, onsite, signed evidence, live role/membership/version; từ chối/gửi lại giữ occurrence | 10 seller tests và live roles/version/reject/resend/late acceptance; signed evidence ghi verifier thay vì giả customer ký |
| H6 | Một account task/customer, missing/invited/missing membership/ready; N4 API thật; active Customer Admin + ACTIVE đúng khách; retry | accounts.json: mời thành công, mời trùng lỗi, kích hoạt trước/sau, hai hồ sơ/một task, dispatch retry một handover; Web membership link explicit, không tự chuyển tài khoản biết đang thuộc khách khác |
| H7 | Phiếu riêng customer/document, export read-only, snapshot gốc, Admin accept/reject, Customer User báo sự cố, isolation | results.json + browser.json + Web handover tests; Site cũ lấy siteName snapshot, không rơi về tên hiện tại; HTML escape nội dung |

## Các kiểm tra thực sự đã chạy

Các con số dưới đây là kết quả quan sát; không cộng test chạy lại vào tổng test duy nhất.

| Kiểm tra | Kết quả |
|---|---|
| Asset unit | 11 suites, 83/83 PASS |
| Asset HTTP/PostgreSQL toàn bộ | Lượt đầu 67/68 PASS; một fixture dossier cũ PATCH Model name không còn phù hợp DTO status-only. Đã sửa test kỳ vọng name PATCH 400/status INACTIVE 200; chạy lại riêng dossier 11/11 PASS. Sáu suite còn lại 57/57 PASS từ lượt toàn bộ; không mô tả đây là một lượt full 68/68 mới |
| Seller HTTP/PostgreSQL (thuộc Asset DB suite) | 10/10 PASS: độc lập dịch vụ, signed, expected, account readiness, reject/resend, export/isolation, finite dates |
| H3/Minh UX HTTP/PostgreSQL | 14/14 PASS ở lượt H3; bộ đầy đủ về sau tiếp tục bao phủ phần này |
| Organization unit / DB integration | 18/18 và 49/49 PASS |
| Service Request unit | 108/108 PASS, có seller evidence assessment |
| Gateway unit | 8/8 PASS |
| Shared event-contracts | 33 PASS, 3 RabbitMQ integration tests SKIP vì suite gated theo env; không gọi skip là pass |
| Web full suite | 191/191 PASS trước đợt tinh chỉnh UI cuối |
| Web mục tiêu sau bổ sung membership/Site snapshot | seller-intake 7/7 + handovers 8/8 = 15/15 PASS; có overlap với full suite, không cộng thành tổng test mới |
| Lint | Asset/Organization/SR/Gateway/event-contracts PASS; Web full trước đó PASS, các file UI đổi cuối chạy eslint PASS |
| Typecheck | Web/Asset/Organization/SR/Gateway/event-contracts PASS; Web build cuối chạy lại tsc -b PASS |
| Build | Asset/Organization/SR/Gateway PASS; Web production build cuối PASS, index 583.17 kB (gzip 162.41 kB), warning >500 kB còn tồn tại |
| Migration + drift | Asset/Organization/Maintenance: migrate deploy hai lần, migration/schema diff và actual test DB/schema diff đều PASS |
| Live acceptance | Identity/Organization/Asset/Maintenance/SR/Workorder/Inventory/Notification + Gateway thật, PostgreSQL test; results.json PASS |
| H6 tài khoản thật | --accounts-only PASS; Identity expose activation token chỉ trong NODE_ENV=test, không cấu hình SMTP thật |
| Browser E2E | Chromium profile riêng, Web production preview + service thật; đăng nhập staff, tải/nạp workbook hai khách + serial lỗi, xác nhận hai dòng hợp lệ, export riêng khách, gửi hồ sơ và Customer Admin accept qua UI: PASS |
| Tải 2.000 dòng | Fixture XLSX thật 1,675,767 bytes/3 sheet/2.000 thiết bị; API preview 7,420 ms, import 69,276 ms; cùng key replay và count=2000: PASS |
| Git | `git diff --check` cuối PASS; giữ branch huyfix và toàn bộ dirty worktree |
| OpenAPI | Parse YAML + kiểm tra response keys + resolve 336 local/external references qua 4 tài liệu: PASS; không thay cho kiểm duyệt nghiệp vụ của owner |

Browser artifacts được chụp trước tinh chỉnh cuối của summary quyền lợi/Site snapshot
và nút membership; các handler/render thay đổi sau đó được kiểm tra 15 test mục tiêu,
eslint và Web production build. Không trình bày ảnh cũ là ảnh của giao diện sau tinh chỉnh.
Không chạy lại toàn bộ browser/load/migration đã đạt khi chỉ sửa tài liệu/hiển thị.

Benchmark đo HTTP preview/import trực tiếp với dữ liệu của workbook fixture, **không**
đo thời gian browser parse/upload 2.000 dòng. Có một lần load dưới tải CPU gặp transaction
60 giây hết hạn; đã tăng timeout transaction bulk lên 180 giây và chạy riêng load cuối
đạt số liệu ở trên. Trần 2.000 dòng, savepoint từng dòng và immutable batch commit vẫn
giữ nguyên. Chưa có số liệu p95 hay thử tải đồng thời nhiều tenant; không khẳng định SLA.

Một test dossier từng thất bại đã được sửa theo API đang có, không mở rộng PATCH Model.
Một lần build bắt lỗi TS2322 ở điều kiện render trường ngày dạng unknown đã được sửa
bằng type guard; build cuối exit 0. Hai sự cố này không bị ghi thành lượt PASS ban đầu.

## Môi trường database và broker an toàn

- Runner buộc test URL/tên DB, không log credential. Các thao tác fixture/test ghi ở
  owning test database; đó không phải đường truy cập runtime giữa microservice.
- Drift runner dùng `asset_test_db`, `organization_test_db`, `maintenance_test_db` và
  `asset_h3_shadow_test_db`, `organization_h3_shadow_test_db`, `maintenance_h3_shadow_test_db`.
  Không dùng shadow dev, không migrate reset, không sửa migration đã áp dụng.
- Live runner dùng các DB `*_test_db` riêng cho tám service và tenant UUID ngẫu nhiên.
  Service consumer mặc định không nối vào queue dev. Test outbox tạo private exchange/
  subscription riêng, kiểm payload qua RabbitMQ thật rồi dọn subscription của test.
- RabbitMQ nhận 5 completion event duy nhất; test subscriber chỉ là contract fixture
  dedupe theo eventId trong tiến trình. Nó **không** chứng minh persistent inbox của
  Maintenance, không tạo Plan/Task và không thay thế nghiệm thu consumer production.

## Migration và API/event

Migration kế thừa trong worktree:

- `20261128100000_equipment_taxonomy_catalogs`: catalog/backfill legacy an toàn.
- `20261128110000_imported_service_commitment`: nguồn cam kết theo máy.

Migration thêm trong đợt này:

- `20261128130000_seller_intake`: nullable JSONB `seller_workflow`, partial index;
  giữ nguyên biểu thức phase check legacy cho dòng không opt-in, thêm invariant riêng
  `seller-intake.v1`. Không thêm FK xuyên DB hoặc sửa Equipment/Model policy cũ.

API additive (Asset/Gateway `/api/assets`):

- POST `/seller-intake/resolve-codes`.
- GET `/seller-intake`, GET `/seller-intake/customers/:id/readiness`.
- POST `/seller-intake/:id/submit`, `/dispatch`, `/reopen`.
- GET `/equipment/:id/service-entitlements`, GET `/seller-receipts`.
- Create/Patch registration nhận `serviceCommitment`; mọi imported draft correction
  yêu cầu `serviceCommitmentReason` + expectedVersion, frozen/sent không được sửa.

Event additive: `SellerEquipmentHandoverCompleted.v1`, aggregate EquipmentRegistration,
producer Asset. Outbox cùng transaction completion/Warranty, frozen snapshot có serial,
customer/site, effectiveDate, commitmentVersion và trạng thái COMPLETED. Không sửa
ý nghĩa event Model hiện hữu; planner consumer/ack chưa có trong thay đổi này.

## File thay đổi chính và ownership

Không dùng danh sách này để xóa/revert các file có sẵn trong dirty worktree.

- Asset: `prisma/schema.prisma`, ba migration trên; catalog/model repository;
  `registrations/bulk.*`, `registration.dto.ts`, `registration.service.ts`,
  `seller-intake.{controller,dto,service}.ts`, `seller-terms.ts`; Handover/ModelSetup
  integration; unit và `test/seller-intake.integration.ts`, `test/minh-ux.integration.ts`,
  fixture dossier. Huy sở hữu luồng Equipment/Warranty/snapshot/outbox.
- Organization: `lookups/batch-lookup.service.ts`, controller, tests. Chỉ chỉnh contract
  lookup theo tenant/customer để Web nối dữ liệu; không thay cơ chế N4 membership.
- Web: `features/equipment/spreadsheet.ts`, `routes/MinhAssetUx.tsx`,
  `SellerIntakePanel.tsx`, `EquipmentRegistration.tsx`, `EquipmentHandovers.tsx`,
  `registration-shared.tsx`; workbook/H3/seller/handovers tests và import stubs liên quan.
- Gateway: `src/gateway.setup.ts`; Asset `src/main.ts`: native JSON body parser giới hạn
  6 MB cho workbook lớn; không thêm dependency express trực tiếp.
- SR: `service-requests.service.ts` và spec: đọc seller warranty snapshot, đánh giá có
  lý do khi evidence là văn bản; không suy diễn nguyên nhân Model. Khương review.
- Shared: `packages/event-contracts/src/catalog.ts`, `seller-intake.spec.ts` và
  `docs/architecture/events.md`; Nguyên và consumer owner review.
- Contract/docs: `docs/api/{asset,organization,minh-ux,equipment-registration,seller-workbook}.yaml`,
  `seller-workbook-columns.md`, ADR 0025, `architecture/seller-workbook-handoff.md`,
  hướng dẫn theo vai trò, báo cáo này và cập nhật báo cáo H3 kế thừa. ADR 0024 giữ các
  thay đổi sẵn có, không đổi ownership Inventory.
- Runners/fixtures: `scripts/check-workbook-h3.cjs`, `test-workbook-h3.cjs`,
  `test-huy-intake.cjs`, `test-huy-intake-browser.cjs`, thư mục artifacts phía dưới.

## Lệnh tái lập theo nhu cầu

Không cần chạy lại các stage đã đạt khi không đổi phần liên quan. Runner acceptance
cần bản build các service/shared packages mới nhất và test URLs trong env.

```powershell
node scripts/check-workbook-h3.cjs
node scripts/test-workbook-h3.cjs
node scripts/test-workbook-h3.cjs seller-intake.integration
node scripts/test-workbook-h3.cjs dossier-db.integration
pnpm.cmd --filter asset-service test --runInBand
pnpm.cmd --filter asset-service test:db
pnpm.cmd --filter organization-service test --runInBand
pnpm.cmd --filter organization-service test:e2e:db
pnpm.cmd --filter service-request-service test --runInBand
pnpm.cmd --filter api-gateway test --runInBand
pnpm.cmd --filter @pbl6/event-contracts test --runInBand
pnpm.cmd --filter web test
pnpm.cmd --filter web exec node --test test/seller-intake.test.mjs test/handovers.test.mjs
pnpm.cmd --filter asset-service --filter organization-service --filter service-request-service --filter api-gateway --filter @pbl6/event-contracts --filter web lint
pnpm.cmd --filter asset-service --filter organization-service --filter service-request-service --filter api-gateway --filter @pbl6/event-contracts --filter web typecheck
pnpm.cmd --filter asset-service --filter organization-service --filter service-request-service --filter api-gateway --filter web build
node scripts/test-huy-intake.cjs --accounts-only
node scripts/test-huy-intake.cjs --load-only
$env:HUY_BROWSER_EXECUTABLE='C:/Program Files/Google/Chrome/Application/chrome.exe'
node scripts/test-huy-intake.cjs
# Acceptance + browser, bỏ benchmark đã chạy:
node scripts/test-huy-intake.cjs --skip-load
git diff --check
```

Mặc định runner chạy acceptance, benchmark rồi production preview/profile Chromium
riêng. `--skip-load` bỏ benchmark; `--accounts-only` và `--load-only` chỉ chạy stage
cần thiết. Các script không gửi
invitation ra SMTP thật; activation token test không đưa vào artifact. Browser cần
quyền mở tiến trình ngoài sandbox nếu môi trường chặn Chromium/CDP.

## Bằng chứng lưu trong repository

`docs/testing/artifacts/huy-intake/`:

- `results.json`: live acceptance, scope, SR và RabbitMQ producer.
- `accounts.json`: invitation/activation/membership/retry N4 thật.
- `browser.json`, `staff-seller-intake.png`, `workbook-partial.png`,
  `customer-seller-snapshot.png`: browser và ảnh đã kiểm tra trực quan.
- `mau-nhap-ban-giao.xlsx` và `load-workbook-2000.xlsx` là bằng chứng kiểm thử phiên bản cũ có sheet Điều khoản dịch vụ. Khi chạy demo hiện tại, tải lại [file 01 và 02 trên ứng dụng](../user-guide/catalogue-demo-walkthrough.md).
- `load.json`, `load-run.json`: số liệu benchmark cuối, boundary đo ghi rõ.
- `phieu-ban-giao-*-tat-ca.html`: file thật xuất riêng customer của test, không phải
  thông tin khách hàng thật. Không chứa token/password/DB credential.

## Bàn giao owner còn lại

1. Khương: thống nhất consumer/ack cho finite commitments; triển khai bằng owning DB,
   persistent inbox, identity registration/version và test duplicate delivery không
   sinh Plan/Task trùng. Dùng WAITING_PLANNING như trạng thái chưa có planner, không
   đổi thành READY trước acknowledgement. Review seller warranty assessment ở SR.
2. Nguyên: review N4 invitation/directory/membership integration, gateway payload bound,
   shared event; nếu muốn tự gửi sau activation cần thống nhất event + service auth,
   không dùng token giả danh hoặc gửi lại occurrence đã hủy/thay thế.
3. Minh: xác nhận stable categoryCode để Inventory tham chiếu; không có thay đổi
   Inventory trong worktree do phần này tạo ra.

Các bước owner ở trên chưa được tự đánh dấu đã triển khai hoặc đã nghiệm thu.
