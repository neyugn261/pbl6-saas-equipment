# Đề xuất nâng cấp khi doanh nghiệp chạm hạn mức

Cập nhật: 15/12/2026. Luồng do Organization Service sở hữu; Identity và Asset chỉ cung cấp số lượng của chính tenant qua API.

## Người sử dụng

| Người sử dụng | Trang | Công việc |
|---|---|---|
| Tenant Admin | /app/subscription | Gói có hiệu lực, hạn mức, gói cao hơn, gửi/rút đề xuất, xem phản hồi |
| Tenant Admin | /dashboard | Thông báo khi đủ điều kiện hoặc có đề xuất đang chờ |
| Platform Admin | /admin/upgrade-requests | Dashboard có thẻ “Duyệt đề xuất nâng cấp”; lọc hàng chờ/trạng thái, xem nhu cầu và số liệu lúc gửi, tiếp nhận, duyệt điều khoản hoặc từ chối |
| Platform Admin | /admin/dashboard | Tối đa 5 đề xuất gần nhất và tổng số cần xử lý |
| Platform Admin | /admin/upgrade-requests → hồ sơ đề xuất | Duyệt giá và thời điểm hiệu lực, tải phụ lục PDF đã ký, rồi tạo phiên bản hợp đồng/kỳ gói ngay tại hồ sơ |

Chỉ Tenant Admin đại diện doanh nghiệp được gửi. Các vai trò dịch vụ/kho/kỹ thuật/khách hàng không có quyền này.

## Điều kiện

- Doanh nghiệp ACTIVE, chưa xóa, có kỳ thuê bao chính đang hiệu lực theo ngày Việt Nam.
- Gói của kỳ đó là BASIC hoặc STANDARD. Không dùng nhãn gói cũ của Tenant hay hợp đồng cho kỳ tương lai để suy ra gói hiện tại.
- Ít nhất một chỉ tiêu thực tế đạt hoặc vượt hạn mức: thiết bị, tài khoản nội bộ hoặc chi nhánh.
- Không có đề xuất PENDING/PROCESSING.
- Gói đích còn được cung cấp, thứ bậc cao hơn (Basic < Standard < Premium), không giảm hạn mức đã ký và đủ chứa số lượng đã đọc được. Phải tăng ít nhất một hạn mức.
- Không biến số liệu không đọc được thành 0 hay kết luận đã chạm hạn mức. Nếu chỉ tiêu khác đã xác định chạm hạn mức, vẫn gửi tư vấn được với snapshot ghi rõ phần dữ liệu thiếu.
- Premium và gói tùy biến không thuộc luồng. Basic có thể đề xuất Standard/Premium; Standard chỉ đề xuất Premium.

Cách đếm giữ nguyên: thiết bị thực chưa RETIRED, không tính catalogue/hồ sơ chưa hoàn tất; tài khoản nội bộ ACTIVE/SUSPENDED và lời mời kích hoạt còn hạn; chi nhánh chưa xóa (gồm INACTIVE). Không tính tài khoản khách hàng vào hạn mức tài khoản nội bộ.

## Trình tự

1. Tenant Admin xem hạn mức và các gói cao hơn.
2. Chọn gói, nhập tên/email liên hệ và nhu cầu. Giá, hạn mức, gói nguồn không sửa trong form.
3. Gửi thành công có popup; lưu gói nguồn/đích, phiên bản danh mục, thời điểm và số lượng lúc gửi.
4. Platform Admin mở thẻ “Duyệt đề xuất nâng cấp” ngay trên Tổng quan nền tảng hoặc vào /admin/upgrade-requests, rồi mở “Xem đề xuất”. Hồ sơ cho xem doanh nghiệp, nhu cầu, hạn mức và gói đích trước khi quyết định.
5. Từ hồ sơ, Platform Admin chọn **Tiếp nhận đề xuất** để chuyển sang bước trao đổi; ngay sau đó mới hiện form xét duyệt điều khoản. Nếu từ chối, chọn **Từ chối đề xuất** và nhập lý do riêng; không cần đi qua form duyệt giá.
6. Khi đã thống nhất, Platform Admin duyệt một trong hai phương án: áp dụng ngay trong kỳ hiện tại hoặc từ kỳ tiếp theo. Màn hình ghi giá tháng và chiết khấu đã thỏa thuận; phản hồi được lưu để doanh nghiệp đối chiếu.
7. Với phương án ngay, hệ thống ước tính phần chênh lệch giá sau chiết khấu theo số ngày còn lại của kỳ và lưu giá trị đối soát. Đây là số liệu thỏa thuận, không phải hóa đơn hay giao dịch thu tiền. Với kỳ tiếp theo, ngày áp dụng mặc định là ngày bắt đầu kỳ kế tiếp.
8. Sau khi duyệt, Platform Admin tiếp tục ngay trong hồ sơ đề xuất: nhập số/ngày ký phụ lục và tải PDF đã ký. Khi lưu, một giao dịch tạo phiên bản hợp đồng, đính kèm PDF, tạo kỳ thuê bao, cập nhật lịch kỳ và ghi audit cùng lúc. Nếu giao dịch lỗi, không phần nào được áp dụng. Với áp dụng ngay, kỳ hiện tại được thay từ ngày duyệt và phần chênh lệch còn lại được lưu làm số đối soát. Với kỳ tiếp theo, gói mới được lên lịch, gói hiện tại tiếp tục hiệu lực đến hết kỳ; hồ sơ chỉ được xác nhận hoàn tất sau ngày hiệu lực. Việc duyệt đề xuất tự nó không đổi hạn mức.
9. Không thống nhất thì từ chối kèm lý do. Doanh nghiệp gửi lại được nếu còn đủ điều kiện.

| Trạng thái | Thao tác tiếp theo |
|---|---|
| PENDING — Chờ tiếp nhận | Platform Admin xem hồ sơ, sau đó tiếp nhận để mở bước xét duyệt hoặc từ chối kèm lý do; Tenant Admin có thể rút |
| PROCESSING — Đang trao đổi | Platform Admin duyệt điều khoản hoặc từ chối |
| APPROVED — Đã duyệt, chờ phụ lục | Platform Admin tải phụ lục đã ký ngay trong hồ sơ đề xuất; sau khi áp dụng kỳ kế tiếp, xác nhận hoàn tất khi kỳ mới có hiệu lực |
| COMPLETED / REJECTED / CANCELLED | Trạng thái cuối, giữ lịch sử, không mở lại |

Gửi, tiếp nhận và duyệt đề xuất không tự đổi gói, không phát sinh hóa đơn/thanh toán và không tự gửi email. Chỉ thao tác ghi nhận phụ lục đã ký mới tạo kỳ gói theo điều khoản được duyệt. Giá chênh lệch giữa kỳ được tính theo ngày còn lại và lưu để đối soát; hệ thống chưa thu tiền. Trao đổi diễn ra ngoài hệ thống; phản hồi/trạng thái được lưu ở hai màn hình. Hạn mức chỉ cảnh báo, không khóa nghiệp vụ khi vượt.

## Nhất quán và quyền

- Tenant ID phía doanh nghiệp lấy từ token, không nhận từ client để chọn dữ liệu.
- API đếm self riêng cho Tenant Admin; API đếm toàn nền tảng vẫn chỉ Platform Admin.
- Khóa hàng Tenant chung với ghi hợp đồng; kiểm tra lại kỳ hiệu lực, phiên bản gói đích và yêu cầu mở trước khi ghi.
- Partial unique index đảm bảo tối đa một đề xuất mở/tenant. Cùng idempotency key/payload trả cùng đề xuất; payload khác bị từ chối.
- Cập nhật trạng thái kiểm tra version, chống hai tab ghi đè.
- Ghi đề xuất/audit trong cùng transaction. Không truy vấn chéo database.
- Số lượng là snapshot quan sát qua các service độc lập; đề xuất tư vấn không phải transaction giữ chỗ hay nâng hạn mức ngay.

## Chạy và API

Migrations mới trong `apps/organization-service/prisma/migrations/`: tạo đề xuất, lưu điều khoản duyệt, và ghi nhận phụ lục/kỳ gói. Bản cuối bổ sung số/ngày ký, thời điểm áp dụng, liên kết kỳ đã lên lịch và các ràng buộc đảm bảo phụ lục cùng kỳ thuê bao được ghi nhất quán. Không sửa migration cũ. Khi Platform Admin áp dụng phụ lục, hợp đồng được tạo revision mới và PDF ký được lưu cùng revision đó.

Chạy `pnpm --filter organization-service db:migrate` rồi khởi động backend (hoặc `pnpm dev:backend` đã có migrate). Backend đang watch trước khi thêm file mới có thể trả 404 tạm thời; tải lại sau khi biên dịch xong.

| Service | Endpoint | Quyền |
|---|---|---|
| Organization | GET /subscription | Tenant Admin: gói, hạn mức, điều kiện, gói đích |
| Organization | GET/POST /subscription/upgrade-requests | Tenant Admin: lịch sử phân trang / gửi đề xuất |
| Organization | POST /subscription/upgrade-requests/:id/cancel | Tenant Admin: rút PENDING với version |
| Organization | GET /platform/upgrade-requests | Platform Admin: phân trang, status, tenantId |
| Organization | POST /platform/upgrade-requests/:id/review | Platform Admin: version, status, response, effectiveMode/effectiveOn và giá đã thống nhất |
| Organization | POST /platform/upgrade-requests/:id/apply | Platform Admin: version, số/ngày ký phụ lục và PDF đã ký (multipart) |
| Identity / Asset | GET /subscription/usage-counts | Tenant Admin: số lượng tenant từ token |

GET lịch sử: page/pageSize, status. status=OPEN tương ứng PENDING/PROCESSING/APPROVED.
POST gửi: idempotencyKey, sourcePeriodId, targetPlanId, targetPlanVersion, reason (10–1000), contactName (2–150), contactEmail (email tối đa 254).
POST xử lý: version, status PROCESSING/APPROVED/REJECTED/COMPLETED, response 10–1000. APPROVED bắt buộc effectiveMode (IMMEDIATE/NEXT_TERM), effectiveOn, agreedMonthlyPrice, agreedDiscountBps. COMPLETED chỉ hợp lệ sau APPROVED và chỉ khi kỳ mới đã hiệu lực.
Lỗi thay đổi phiên bản/đã có đề xuất: 409; hoàn tất quá sớm: 422; thiếu quyền: 403; truy cập đề xuất tenant khác: 404.

## Kiểm tra

- 21 test mới: điều kiện, nguồn gói, chống trùng, idempotency, version, phân quyền, hoàn tất, lịch sử.
- 4 test HTTP mới Identity/Asset: từ chối vai trò không phù hợp, không tin tenant ID giả trong query/header.
- 1 kịch bản HTTP với PostgreSQL organization_test_db thật: gửi đồng thời chỉ một đề xuất; retry cùng key; validation email; tenant isolation; tiếp nhận/từ chối/rút; chặn hoàn tất trước ngày hiệu lực; hoàn tất khi gói mới áp dụng. Chỉ tạo/xóa fixture do test tạo trong DB test.
- Migration local, build web và kiểm tra kiểu Organization/Identity/Asset đạt.
- Trình duyệt thật: Platform Admin xem hàng chờ/lọc trạng thái; Tenant Admin đọc số lượng thật. Không tràn ngang ở 1280 và 390px.
- Không chạy bộ contract cũ; không lấy/kiểm tra contract từ Git.

Demo MP hiện có nhãn BASIC cũ nhưng chưa có kỳ thương mại hiệu lực: UI báo rõ và không hiện nút gửi. Không tạo hợp đồng giả để mở nút. Luồng đủ điều kiện được xác minh bằng kịch bản API/database test ở trên.
