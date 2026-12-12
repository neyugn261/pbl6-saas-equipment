# Bàn giao POST-V3 — Platform Admin, website công khai và đăng nhập

Cập nhật 12/12/2026 (UTC+7). Nguồn yêu cầu: `SERVIO_POST_V3_UI_PUBLIC_ONBOARDING_HANDOFF.md`, bổ sung yêu cầu đồng bộ UI đăng nhập và làm lại showcase/hover homepage trong chat.

## 1. Trạng thái bàn giao

Đã triển khai code và kiểm tra các phần dưới đây trên nhánh `codex/platform-admin-v3`, nền `f07452b`. Chưa commit, push hoặc merge. Thay đổi V3 từ lượt trước vẫn được bảo toàn, cùng nằm trong working tree; không coi toàn bộ diff là phát sinh riêng ngày 12/12.

Checkout đang chạy: `C:\Users\Admin\.codex\worktrees\latest-develop\pbl6-saas-equipment`. Không chạy nhầm bản cũ ở `D:\Project\pbl6-saas-equipment`. Không sửa Flutter (`apps/mobile`). Báo cáo này bổ sung, không thay thế [bàn giao V3](platform-admin-handoff.md).

Code có thể demo local. Chưa chứng nhận hoàn tất toàn bộ nghiệm thu EXT/UI: SMTP/Mailpit và chuỗi approve → email → activation chưa chạy trọn vẹn bằng hạ tầng email thật; các race/rollback được kiểm thử PostgreSQL thật, transport Identity trong script onboarding được stub có chủ đích. Các giới hạn được ghi rõ ở mục 5–7.

## 2. Phần đã triển khai

| Hạng mục | Kết quả và minh chứng |
|---|---|
| UI-01 | Picker compact có popup tìm kiếm/phân trang, clear, phục hồi nhãn từ URL; bộ lọc lịch sử giữ được gói inactive. CSS Platform Admin được scope; loading/error/empty và focus state |
| UI-02 | Thanh quota theo tài nguyên, tỷ lệ thật, cap phần tô 100%, unknown khác 0. Nhóm tenant loại trừ nhau theo OVER > UNKNOWN > AT_LIMIT > NEAR > NORMAL; lọc trước phân trang; ảnh usage thật |
| UI-03 | Bảng TenantAdmin: tên/email, tenant batch lookup, trạng thái tài khoản tách khỏi gửi thư/hạn mời; KPI nhóm trạng thái, nút mời từ danh sách. Link tới tab tenant dùng lifecycle mời/gửi lại/hủy/khóa/cấp lại hiện có; backend giữ invariant cuối cùng |
| UI-04 | Nhãn hành động tiếng Việt, tenant/source/actor/target; dialog bảng trước/sau, format giá/ngày/status, tô trường đổi, sao chép actor ID; cursor toàn cục và thiếu nguồn giữ V3 |
| UI-05 | Bảng doanh nghiệp 6 cột, tên + mã cùng ô; gói/hạn từ kỳ hiệu lực, ngày tham gia và link chi tiết; toolbar gọn |
| UI-06 | Giữ đủ tab Tổng quan/Thông tin/Hợp đồng/Admin/Usage/Audit theo tenant; overview có liên kết private về request cấp quyền nếu có |
| UI-07 | Bảng gói, thêm/sửa version, giá/quota, cảnh báo ngừng cung cấp; catalogue không làm đổi snapshot đã ký; dùng cùng nguồn cho pricing public |
| UI-08 | Bộ lọc hợp đồng tenant/gói/trạng thái/ngày; giữ legal revision, kỳ hiệu lực/tương lai, PDF, gia hạn/chấm dứt và engine V3 |
| UI-09 | KPI/biểu đồ MRR và coverage, hàng chờ đăng ký, activation/invitation/expiry; attention projection nhẹ cho đăng ký và cache chuông theo phiên |
| UI-10 | List request có q/status/gói/ngày VN/page; original riêng verified, consent, tiến trình, hai xác nhận, hợp đồng/PDF/preview, reject có lý do, link tenant/contract, retry lời mời riêng. Browser đã gửi/lưu xác minh/từ chối và xem audit thật; browser approve/email còn thiếu nghiệm thu |
| PA-13 | Homepage public độc lập, CTA thật, nội dung đúng phạm vi, showcase bốn nghiệp vụ và nhãn minh họa; lấy cảm hứng bố cục sản phẩm từ Attio, không sao chép thương hiệu/nội dung |
| PA-14 | Pricing từ projection catalogue active; không hardcode giá, có loading/error/empty/cần tư vấn, prefill gói vào form |
| PA-15 | Public form/API/DB, DTO whitelist, consent/honeypot/text/length, rate limit, key/fingerprint chống gửi trùng; public chỉ nhận reference |
| PA-16 | Private list/review/reject/approve, RBAC, CAS/version, giữ applicant gốc và bản xác minh; kiểm tra xung đột catalogue |
| PA-17 | Transaction tenant + contract + period + outbox/audit + APPROVED; sau commit mới Identity. Checkpoint/lease/CAS, retry đối soát đúng tenant/email, không tạo lại hồ sơ. Phần code hoàn thành, nghiệm thu SMTP/activation còn một phần |

### Bổ sung theo review UI trong chat

- `/login`: nền sáng, màu cam đất, typography và nhận diện đồng bộ homepage; khối hành trình dịch vụ, form rõ ràng, giải thích mã doanh nghiệp, link trang chủ/pricing/đăng ký/quên mật khẩu. Giữ API đăng nhập, phạm vi platform/tenant, redirect theo role và QR next. Chặn submit lặp, khóa input khi chờ. Browser đăng nhập Platform Admin và Tenant Admin đều vào đúng workspace; nút hiện/ẩn mật khẩu hoạt động.
- Hover các link Giải pháp/Sản phẩm/Bảng giá/Đăng nhập: đổi cam đất, nền tint và gạch dưới; có focus-visible và active route/hash; reduced-motion tắt transition. Đã kiểm tra pointer thật ở Giải pháp: `:hover=true`, màu `rgb(167,75,38)`, nền `rgb(245,233,222)`.
- Bỏ bảng ba cột có nhãn “Ngữ cảnh”. Tab Thiết bị có model/serial/khách/nơi lắp/tình trạng và hồ sơ/lịch sử thay theo máy được chọn. Bảo hành tách hạn với đánh giá sự cố. Bảo trì có lịch chọn ngày/nhiệm vụ/bước tiếp theo. Công việc có bảng tiến độ và trách nhiệm, phân biệt WO kết thúc với SR chờ xác nhận. Tất cả dữ liệu showcase là ví dụ tĩnh, không lấy hồ sơ tenant ra public.

## 3. Các lỗi nghiệp vụ/kỹ thuật được sửa khi nghiệm thu

1. DTO nested verified/contract trước đó có thể thiếu mà không bị chặn: thêm IsDefined và test HTTP.
2. Advisory lock dùng queryRaw trả kiểu void gây lỗi với Prisma adapter PostgreSQL: dùng executeRaw, kiểm thử hai kết nối thật.
3. Tìm TenantAdmin theo q chưa áp dụng tại DB: bổ sung tên/email trước pagination; kiểm thử tài khoản nằm sau 100 hàng đầu.
4. Bộ lọc lời mời trước đó ghi đè account status: đổi thành giao hai điều kiện, không trả INVITED khi đang lọc ACTIVE.
5. Retry lời mời cũ có thể ghi đè checkpoint mới: update theo lease/state bằng CAS.
6. Envelope approval có PDF lớn hơn trần JSON mặc định Organization: giới hạn riêng 3 MB, vẫn kiểm PDF tối đa 2 MiB bằng logic hợp đồng cũ.
7. Gateway dev/docs trả 404 khi checkout nằm dưới `.codex`: cho phép dotfiles chỉ với đường dẫn trang cố định trong whitelist. Bộ Gateway e2e sau sửa đạt đủ 26 test.

## 4. Trang để demo

| Trang | Cách kiểm tra |
|---|---|
| `/`, `/#product` | Hover menu; chuyển 4 tab, chọn máy/ngày/thẻ công việc; không có dữ liệu private |
| `/pricing` | Giá/quota đúng catalogue; chọn gói dẫn tới register |
| `/register` | Chọn cần tư vấn hoặc gói, nhập thông tin minh họa, consent; nhận reference, chưa có tài khoản |
| `/login` | Đăng nhập doanh nghiệp có mã; Platform Admin tick Tài khoản nền tảng; thử keyboard/hiện mật khẩu |
| `/admin/registration-requests` | q/status/gói/ngày/page, summary; ba hồ sơ seed PENDING/PROCESSING/REJECTED |
| `/admin/registration-requests/:id` | Original/verified/consent, lưu xác minh, reject, nhập thỏa thuận rồi approve; kiểm tra trạng thái invitation riêng |
| `/admin/usage` | Tenant legacy không kỳ chính là unknown; tenant demo Standard có quota thật, không dùng giá catalogue mới thay snapshot |
| `/admin/tenant-admins` | KPI, tìm tên/email, picker tenant, status/invitation, mời và mở hồ sơ quản lý lifecycle |
| `/admin/audit-logs` | Tìm hành động vừa làm, dialog trước/sau, copy mã actor, đổi filter reset cursor |
| `/admin/tenants`, `/admin/tenants/:id` | Danh sách và các tab hồ sơ, kỳ hiệu lực/tương lai, không xem dữ liệu khách hàng cuối |
| `/admin/plans`, `/admin/contracts` | Catalogue và hợp đồng V3, gói inactive trong lịch sử, snapshot và PDF |
| `/dashboard`, `/admin/notifications` | MRR/coverage, hàng chờ, reminder sau review/reject và read-state theo tài khoản |

Chạy từ đúng checkout: `pnpm infra:up`, `pnpm dev:backend`, terminal khác `pnpm dev:web`. Script backend hiện tự build package và deploy migration trước watch. Không chạy hai bộ watch cùng ghi Prisma/dist.

## 5. Kiểm tra đã thực sự chạy

| Kiểm tra | Kết quả |
|---|---|
| Web tests | 238/238 đạt, gồm 5 test mới public transport/form/retry/consent/catalogue; không phải test pixel UI |
| Web lint/typecheck/build | Đạt; build vẫn có cảnh báo bundle lớn và dynamic import đồng thời static import của PlatformPages |
| Organization unit/HTTP | 32/32 đạt; nested validation, public whitelist, auth negative, quota nhóm loại trừ nhau |
| Identity unit/HTTP | 33/33 đạt; public/tenant/customer bị chặn email-check và summary |
| Gateway e2e | 26/26 đạt, gồm public rate limit/body cap và dev/docs từ worktree |
| Identity/Organization/Gateway lint/typecheck | Đạt |
| `scripts/test-public-onboarding.cjs` | PostgreSQL thật: submit race/key, conflict payload, không tenant sớm; approve race, atomic rollback/audit/outbox, inactive/stale catalogue, trùng MST, terminal/version, retry mất response/CAS. Identity transport ở nhóm này được stub |
| Identity PostgreSQL trong script trên | 105 tài khoản fixture: q email không phân biệt hoa thường trước page, tenant isolation, status ∩ invitation, summary, global email check |
| `scripts/test-platform-subscriptions.cjs` | Đạt hồi quy V3: tiền chính xác, immutable snapshot, overlap/renew/terminate race, legacy migration/PDF và 46 audit cùng timestamp/ID qua hai nguồn |
| Browser 11–12/12 | Public submit → private list → lưu xác minh → reject → audit dialog; login thật hai phạm vi; usage, admin/tenant/audit lists; showcase chọn máy/ngày, keyboard tab/Home, hover pointer thật |
| Git diff / Mobile | diff --check đạt; không thay đổi `apps/mobile` |

DB kiểm thử riêng: `servio_platform_v3_test`, `servio_platform_identity_test`, chỉ local. Script từ chối tên không có hậu tố `_test` và production. Không reset database demo để chạy các test này.

Chạy lại script bằng hai biến môi trường `PLATFORM_ORGANIZATION_TEST_DATABASE_URL`, `PLATFORM_IDENTITY_TEST_DATABASE_URL`, sau khi generate client đúng phiên bản: `node scripts/test-public-onboarding.cjs`. Không in connection string hoặc token vào báo cáo/log.

## 6. Đối chiếu EXT và phần chưa nghiệm thu

PASS dưới đây chỉ theo loại minh chứng đã ghi, không ngụ ý đã chạy SMTP hay toàn bộ browser matrix.

| EXT | Trạng thái | Minh chứng / phần còn thiếu |
|---|---|---|
| 01 | PASS | Homepage anonymous và public transport không gắn auth |
| 02 | PARTIAL | Đã xem desktop 1440, web hẹp 390/320; reduced-motion có CSS, chưa nghiệm thu đầy đủ tablet/1920/OS setting |
| 03 | PARTIAL | Login hai scope và session tests đạt; activation/reset end-to-end chưa chạy lượt này |
| 04 | PASS backend | Snapshot V3/active catalogue/version đã kiểm DB; cần demo live đổi catalogue ở tab khác nếu nghiệm thu chéo |
| 05 | PASS chức năng | Loading/error/empty và cần tư vấn; test public network/validation retry, gói stale/inactive ở DB |
| 06–09 | PASS | DTO/HTML/length/consent, rate/extra authority, idempotency và RBAC HTTP/DB |
| 10 | PARTIAL | Org lọc/page ở DB, Identity 105 rows; biên ngày VN nhiều trang chưa có test chuyên biệt |
| 11–16 | PASS backend | Reject reason/version/terminal, catalogue, tiền chuẩn V3, race, duplicate tax/email check, rollback; chưa browser toàn bộ các ca |
| 17 | PARTIAL | Mất response/retry/lease đã kiểm DB + stub; SMTP lỗi và Mailpit chưa chạy |
| 18 | NOT RUN | Chuỗi approve → nhận thư thật → activate → login tenant mới và token một lần cần nghiệm thu tích hợp |
| 19 | PASS | Public submit/reject không cấp user/tenant; không có public status/activation bằng request ID |
| 20 | PARTIAL | Browser reject/audit/queue và cache unit đạt; cần nghiệm thu chuỗi sau approve với Identity/email thật |
| 21 | PASS hồi quy | Giữ tạo thủ công qua business service/API V3 và seed demo hợp đồng |
| 22 | PARTIAL | Migration additive/legacy và script DB đạt; chưa chạy lại toàn bộ seed 8 service + toàn bộ regression hệ thống |

Không có đủ bộ ảnh “trước” của bốn màn quản trị để đối chiếu pixel; đã quan sát baseline nhưng không ghi giả bộ ảnh còn thiếu. Có ảnh trước/sau login và ảnh sau của các màn chính. Chưa tuyên bố hoàn tất toàn bộ UI-T01–UI-T25.

## 7. Bàn giao nghiệm thu tiếp theo

1. Người phụ trách Identity/Notification/QA: cấu hình Mailpit/test SMTP; kiểm tra mail worker SENT khác QUEUED, activate đúng tenant/role, replay token bị từ chối; đóng EXT-17/18/20. Không bật expose activation token trên môi trường thật để thay thế email.
2. QA/UI: tablet/1920/320 đầy đủ, reduced-motion thật, keyboard toàn bộ dialog/picker, hai tab cùng sửa/duyệt; review typography của showcase sau khi thêm dữ liệu.
3. Integration: biên ngày VN, live catalogue đổi/inactive khi form đang mở, approval PDF qua Gateway, email bị dùng giữa preflight và invite, Rabbit projection đến trễ. Không chiếm tài khoản tenant khác; xử lý checkpoint lỗi công khai cho Admin.
4. Chạy lại seed toàn hệ thống trên tám DB test dành riêng; kiểm regression các role và Flutter bởi người phụ trách Mobile. Flutter không thuộc diff này.
5. Trước production: rate limit dùng shared store/multi-instance, ingress/body policy, retention/consent/liên hệ thực tế, bundle splitting. Các phần này không được coi là đã có chỉ từ bản demo.

## 8. Tài liệu, source và ảnh

- [ADR 0032](../decisions/0032-public-subscription-onboarding.md), [API public/onboarding](../api/public-subscription-onboarding.md), [API V3](../api/platform-administration.md).
- Backend: [onboarding service](../../apps/organization-service/src/onboarding/onboarding.service.ts), [DTO](../../apps/organization-service/src/onboarding/onboarding.dto.ts), [controller](../../apps/organization-service/src/onboarding/onboarding.controller.ts), [migration](../../apps/organization-service/prisma/migrations/20261211200000_subscription_requests/migration.sql).
- UI: [public website](../../apps/web/src/features/public/PublicWebsite.tsx), [showcase](../../apps/web/src/features/public/ProductShowcase.tsx), [login](../../apps/web/src/features/public/LoginExperience.tsx), [registration requests](../../apps/web/src/features/platform/PlatformRegistrationRequests.tsx), [Platform pages](../../apps/web/src/features/platform/PlatformPages.tsx), [audit](../../apps/web/src/features/platform/PlatformAudit.tsx), [invite](../../apps/web/src/features/platform/PlatformInvite.tsx).
- Fixtures/tests: [seed requests](../../scripts/demo/public-onboarding.cjs), [PostgreSQL checks](../../scripts/test-public-onboarding.cjs), [public form tests](../../apps/web/test/public-onboarding.test.mjs), [Organization HTTP](../../apps/organization-service/src/onboarding/onboarding.controller.spec.ts), [Identity HTTP](../../apps/identity-service/src/users/platform-onboarding.controller.spec.ts).
- [Danh sách toàn bộ file đang thay đổi](evidence/platform-post-v3/working-tree-files.txt) gồm cả V3 đã có trước; không tự quy toàn bộ cho đợt bổ sung.
- Ảnh chụp thật trong [thư mục minh chứng](evidence/platform-post-v3/): `post-v3-usage-1440.jpg`, `post-v3-admins-1440.jpg`, `post-v3-audit-1440.jpg`, `post-v3-audit-dialog.jpg`, `post-v3-tenants-1440.jpg`, `post-v3-requests-1440.jpg`, `post-v3-request-detail-1440.jpg`, `post-v3-submit-success.jpg`, `post-v3-login-before.jpg`, `post-v3-login-1440.jpg`, `post-v3-login-320.jpg`, `post-v3-showcase-*-1440.jpg`, `post-v3-home-hover.jpg`, `post-v3-home-390.jpg`. Ảnh 11/12 có thể chưa chứa các chi tiết UI bổ sung ngày 12/12; không thay ảnh cũ bằng dữ liệu dựng.
