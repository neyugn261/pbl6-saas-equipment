# API public/onboarding Servio — POST-V3

Organization routes đi qua Gateway `/api/organization`; Identity qua `/api/identity`. UI dùng cấu hình `bases`, không hardcode địa chỉ service.

## Công khai

| Method | Route Organization | Input / kết quả |
|---|---|---|
| GET | `/public/plans?page=1&pageSize=20` | Chỉ gói active: id, code, name, description, monthlyPrice, equipmentLimit, userLimit, branchLimit; Page |
| POST | `/public/subscription-requests` | Header `Idempotency-Key: <UUID>`; DTO applicant + consent=true; trả 201 `{accepted:true,reference:"DK-…"}` |

Applicant bắt buộc: `legalName`, `taxCode`, `address`, `contactName`, `email`, `phone`, `adminName`, `adminEmail`. Tùy chọn: `displayName`, `industry`, `companyEmail`, `companyPhone`, `contactPosition`, `interestedPlanId`, `estimatedEquipment`, `estimatedUsers`, `estimatedBranches`, `plannedStart`, `needs`; `website` là honeypot và phải rỗng. Không upload hợp đồng ở public form. Email liên hệ/admin được trim, chuyển thường. Không nhận mật khẩu, role, actor, trạng thái, tenant, giá hay quota do người gửi gán.

Lỗi validation theo error envelope dùng chung; 422 khi gói không còn cung cấp hoặc nội dung không phải văn bản thuần; 409 khi cùng key khác payload; 429 quá 5 POST/10 phút/IP ingress; 413 vượt 32 KiB JSON form. Không có public GET danh sách, chi tiết hoặc tra cứu theo reference. Không công khai việc MST/email đã tồn tại.

### Quy tắc form công khai (13/12/2026)

- Chọn gói: ba thông số `estimatedEquipment`, `estimatedUsers`, `estimatedBranches` cố định theo giới hạn trong catalogue. API điền thông số còn thiếu từ gói đang active; nếu thông số gửi lên khác catalogue thì trả `422 PLAN_CHANGED` để người dùng tải lại và chọn lại. Khi không chọn gói, ba số dự kiến vẫn tùy chọn và có thể nhập. Không nhận giá do trình duyệt gán. Idempotency replay đã nhận vẫn trả cùng mã dù catalogue thay đổi sau đó.
- Public POST kiểm tra MST Việt Nam 10 hoặc 13 chữ số (chấp nhận `10 số-3 số`). Điện thoại trong nước: 10–11 chữ số bắt đầu bằng 0; quốc tế: dấu `+` và 8–15 chữ số, không bắt đầu bằng 0. Có thể nhập dấu cách, ngoặc, gạch ngang; API chuẩn hóa các dấu phân cách. Đây là kiểm tra định dạng, không xác thực chủ thuê bao hay MST thực sự tồn tại. DTO xác minh nội bộ giữ tương thích dữ liệu cũ.
- Web chọn Tỉnh/Thành phố và Phường/Xã/Đặc khu theo danh mục hai cấp; đổi tỉnh xóa lựa chọn cấp xã. Chi tiết số nhà/đường/thôn/ấp tối đa 300 ký tự. Web ghép thành `address` (tối đa 500 ký tự) để gửi qua contract hiện có; không bổ sung mã địa giới hay bảng DB trong đợt này. API hiện lưu địa chỉ dạng văn bản, không xác thực mã địa giới độc lập.
- Danh mục 34 tỉnh và 3.321 đơn vị cấp xã là snapshot cộng đồng có giấy phép MIT, đóng gói cùng web. Nguồn/commit/ngày tải nằm ở `apps/web/public/data/vietnam-divisions-SOURCE.txt`; giấy phép kèm cùng thư mục. Cập nhật danh mục có kiểm tra riêng, không tự tải nguồn bên ngoài khi khách nhập form.
- Web kiểm tra email, số điện thoại, MST, độ dài văn bản, địa chỉ, số nguyên dự kiến, ngày triển khai hợp lệ từ hôm nay (giờ Việt Nam) và đồng ý xử lý dữ liệu. Lỗi hiển thị theo trường. Tạo lại lượt gửi chỉ sau lỗi xác định; lỗi mạng vẫn khóa nội dung và thử lại cùng payload/key.

## Platform Admin

Tất cả route sau yêu cầu PLATFORM_STAFF + permission hiện hành; service kiểm tra Platform Admin. `tenant:read` cho GET và `tenant:manage` cho mutation.

| Method | Route Organization | Nội dung |
|---|---|---|
| GET | `/platform/subscription-requests` | q, status, planId, from/to ISO, page/pageSize; Page + summary trạng thái toàn nền tảng |
| GET | `/platform/subscription-requests/attention` | page/pageSize; chỉ PENDING/PROCESSING, projection id/reference/legalName/status/createdAt, cũ trước |
| GET | `/platform/subscription-requests/:id` | Private applicant gốc, bản xác minh, consent, version, checkpoint, liên kết; không trả key/fingerprint/lease |
| PATCH | `/platform/subscription-requests/:id` | `{version,verified:<Applicant>,notes?}`; tiếp nhận/lưu xác minh |
| POST | `/platform/subscription-requests/:id/reject` | `{version,reason}`; lý do 1–1000 ký tự |
| POST | `/platform/subscription-requests/:id/approve` | Review DTO + tenantCode + informationVerified=true + agreementConfirmed=true + planVersion + contract; PDF tùy chọn |
| POST | `/platform/subscription-requests/:id/invitation` | Đối soát/thử lại bước lời mời sau APPROVED, không tạo lại tenant/hợp đồng |
| GET | `/platform/filter-options/:kind/:id` | kind=plans/tenants; projection id/name/code để phục hồi nhãn bộ lọc |
| GET | `/platform/tenant-labels?ids=<UUID CSV>` | 1–100 UUID; batch lookup tối thiểu, không N+1 |

Contract tái sử dụng DTO V3: number, platformRepresentative, vendorRepresentative, signedOn, startsOn, endsOn, plan/planId, scope, months, monthlyPrice?, discountBps?, primary=true, limits?/support?. Tiền VND và tổng kỳ được server tính theo [API V3](platform-administration.md). `planVersion` là catalogue hiện tại, khác `version` của request. PDF: `attachmentName` + `attachmentBase64`, tối đa 2 MiB và phải qua kiểm tra PDF hiện có. Không tạo chữ ký pháp lý trong hệ thống.

Approve replay cùng payload có tính idempotent kể cả đã APPROVED; muốn sửa hợp đồng sau duyệt phải dùng chức năng hợp đồng V3. Review/reject stale hoặc terminal trả 409. Lỗi email/checkpoint không được trả như đã gửi thư thành công.

Identity bổ sung POST `/platform/provisioning/email-check` với `{email}`: chỉ trả `{available:boolean}`, riêng Platform Admin có `tenant:manage`. GET `/platform/provisioning/summary?q=&tenantId=`: tổng TenantAdmin theo ACTIVE/INVITED/SUSPENDED/DISABLED; phạm vi từ khóa/doanh nghiệp, chưa áp dụng status/invitation để tránh trộn các nhóm. GET `/platform/provisioning/admins` tìm theo tên/email ở DB trước phân trang, kết hợp status và invitation theo giao hai điều kiện.

Migration/ownership/lock: [ADR 0032](../decisions/0032-public-subscription-onboarding.md). Kiểm thử và demo: [báo cáo bàn giao](../reports/platform-admin-ui-public-onboarding-handoff.md).
