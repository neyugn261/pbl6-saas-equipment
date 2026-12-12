# ADR 0032 — Đăng ký công khai và cấp quyền thuê Servio

Ngày: 12/12/2026. Trạng thái: triển khai trên nhánh `codex/platform-admin-v3`, chưa commit/merge.

## Bối cảnh và phạm vi

Tiếp nối [ADR 0031](0031-platform-subscriptions-and-audit.md). Homepage, bảng giá và form nhu cầu được công khai; gửi form không tạo tài khoản, tenant, hợp đồng hay nghĩa vụ thanh toán. Quản trị đã đăng nhập giữ Workshop; public/login dùng CSS được scope riêng. Flutter không thay đổi.

## Quyết định

- Organization sở hữu `subscription_requests`, snapshot applicant gốc, dữ liệu xác minh, trạng thái/version và liên kết tenant/hợp đồng. Identity tiếp tục sở hữu user, invitation và delivery. Không có truy vấn DB chéo service trong mã ứng dụng.
- Chỉ `GET /public/plans` và `POST /public/subscription-requests` được đánh dấu Public. Giá công khai dùng projection whitelist của catalogue active; không kèm version, số tenant sử dụng, hợp đồng, usage hoặc audit.
- Public DTO không nhận tenant/actor/role/password/status/giá/quota/hợp đồng. Nội dung được giới hạn theo từng trường, kiểm tra consent, honeypot và văn bản thuần. Gateway giới hạn 5 POST/10 phút/IP, không tin `X-Forwarded-For` từ caller; JSON đã parse của form không quá 32 KiB. Bộ parser Gateway vẫn có trần 6 MB dùng chung cho workbook; envelope phê duyệt Organization tối đa 3 MB để mang PDF tối đa 2 MiB qua JSON base64.
- Một lượt gửi dùng UUID `Idempotency-Key`, chuẩn hóa chữ thường. Khóa advisory trong transaction theo key; unique key và fingerprint canonical bảo đảm gửi lại cùng nội dung trả cùng reference. Khác nội dung trả 409. Response chỉ có `{accepted, reference}`; không có public detail/status lookup.
- `PENDING → PROCESSING → APPROVED`, `PENDING/PROCESSING → REJECTED`; APPROVED/REJECTED là cuối. Review và reject dùng row lock + version. Snapshot gốc giữ nguyên; bản xác minh lưu riêng. Reject cần lý do.
- Approve cần hai xác nhận: đã xác minh và đã thống nhất/ký bên ngoài. Catalogue phải active, đúng version; gói quan tâm không tự trở thành gói ký. Actor, thời điểm audit và hai điều kiện xác nhận được lưu server-side.
- Preflight email qua API Identity nằm ngoài transaction Organization. Trong transaction: khóa request, serialize MST chuẩn hóa và email, kiểm tra tenant/MST/email đã cấp, dùng chung `TenantsRepository.createWithin` và `TenantContractsService.createWithin`, tạo tenant + outbox + hợp đồng + snapshot kỳ chính + audit + liên kết APPROVED nguyên tử. Lỗi hợp đồng rollback tất cả. Không gọi HTTP khi giữ transaction.
- Mã tenant vẫn có unique DB hiện hành. Không thêm global unique MST làm hỏng dữ liệu legacy. Hai approval cùng request chỉ một tạo dữ liệu; replay cùng fingerprint trả hồ sơ đã cấp, điều khoản khác trả conflict.
- Sau commit mới gọi Identity. Checkpoint `NOT_REQUESTED/IN_PROGRESS/QUEUED/ERROR` độc lập khỏi trạng thái APPROVED. Lease 30 giây và CAS theo lease bảo đảm lượt xử lý cũ không ghi đè kết quả mới. Retry đối chiếu đúng email trong đúng tenant trước khi mời; tìm kiếm phải thực hiện trước phân trang. Không cấp role xuyên tenant.
- `QUEUED` nghĩa đã đối soát/tạo tài khoản qua Identity, không chứng minh SMTP gửi thành công. Tab Quản trị viên là nguồn trạng thái gửi thư, hiệu lực lời mời và kích hoạt. Refresh/GET không tự resend; lỗi sau commit không tạo lại tenant/hợp đồng.
- Audit onboarding chỉ lưu trạng thái, lý do cần thiết, target/actor và các xác nhận; không chép nguyên applicant, token, password hay PDF. Dashboard/chuông dùng projection attention nhẹ; cache/dedup/invalidation theo phiên V3.
- Trạng thái quota tổng hợp của tenant: `OVER > UNKNOWN > AT_LIMIT > NEAR > NORMAL`. Nhóm thống kê loại trừ nhau, tính trước phân trang; một tài nguyên thiếu không được coi là 0. Màu và nhãn tài nguyên vẫn riêng biệt.

## Giới hạn và vận hành

Rate limit trong bộ nhớ phù hợp demo một instance; nhiều instance cần shared store và cấu hình ingress đã kiểm chứng. SMTP thật, chấp thuận pháp lý, retention/xóa PII và vận hành production cần nghiệm thu riêng. Có thể xảy ra email được người khác dùng giữa preflight và invite: giữ APPROVED với lỗi bước lời mời, để Platform Admin đối soát; không chiếm tài khoản hoặc giả rollback xuyên DB.

Migration additive: `20261211200000_subscription_requests`. Không backfill applicant cũ hoặc suy diễn dữ liệu hợp đồng. Không đưa PII form vào URL/localStorage/sessionStorage. Khi kết quả gửi chưa rõ, tab giữ payload/key trong bộ nhớ để retry cùng intent; tải lại trang không phải cơ chế khôi phục dữ liệu chưa lưu.

Minh chứng và giới hạn nghiệm thu: [bàn giao POST-V3](../reports/platform-admin-ui-public-onboarding-handoff.md).
