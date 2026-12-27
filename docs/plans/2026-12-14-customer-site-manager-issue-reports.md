# Quản lý cơ sở và báo lỗi thiết bị nội bộ trên Customer Portal

> **Tài liệu lịch sử.** Dùng [kịch bản hiện hành](../user-guide/end-to-end-demo.md) và [ca kiểm thử phân quyền](../testing/site-issues.md) cho bản mới. Quyền Customer User, thao tác QR và điều phối đã thay đổi.

**Kế hoạch đề xuất ngày 14/12/2026** · Đối chiếu nhánh `feathuy` tại `e7b960d`. Phạm vi lần bàn giao này chỉ gồm kế hoạch. Các tên API, quyền mới, thay đổi dữ liệu và ca kiểm thử dưới đây đều là đề xuất cho đợt triển khai sau.

## 1. Kết quả cần đạt

Customer Admin cấp tài khoản cho một người phụ trách một Customer Site. Sau khi đặt mật khẩu qua liên kết trong email, người này xem thiết bị của cơ sở và báo sự cố cho doanh nghiệp mình. **Chỉ thao tác xác nhận chuyển tiếp của Customer Admin mới tạo Service Request (SR) từ báo lỗi.** Nhà cung cấp tiếp tục xử lý SR theo luồng hiện có. Customer User vẫn được tự gửi SR như trước.

| Thao tác | Customer Admin | Customer Site Manager | Customer User |
|---|---|---|---|
| Xem cơ sở và thiết bị | Toàn khách hàng của mình | Một cơ sở đang được giao | Giữ nguyên từng API hiện có |
| Quản lý tài khoản cơ sở và thay người phụ trách | Có, trong cùng khách hàng | Không | Không |
| Báo lỗi nội bộ | Xem, đóng hoặc chuyển tiếp toàn khách hàng | Tạo, xem của chính mình tại cơ sở hiện tại | Không |
| Tạo SR trực tiếp / phản hồi báo giá | Có / Có | Không / Không | Có / Không |
| Thông báo và mật khẩu | Cá nhân | Cá nhân, thông báo đúng cơ sở | Giữ nguyên |

Customer Site là cơ sở bên mua. Branch vẫn là chi nhánh bên cung cấp dùng để định tuyến xử lý. Không thêm service, vai trò tùy chỉnh, mobile, chat, phê duyệt nhiều cấp hay quy trình sửa chữa mới.

## 2. Những điểm cần giải quyết trước khi viết code

| Bằng chứng trong repository | Quyết định đề xuất |
|---|---|
| [ADR 0003](../decisions/0003-customer-scope.md) dùng bản sao membership ở Identity, cho phép trễ đến lần refresh. [ADR 0004](../decisions/0004-service-auth-and-authorization.md) mặc định chỉ kiểm tra chữ ký ở downstream. | Bổ sung ngoại lệ chỉ cho vai trò mới. Mọi lần truy cập nghiệp vụ phải xác nhận phân công hiện tại ở Organization và phiên còn hiệu lực ở Identity. Giữ nguyên hành vi các vai trò cũ. |
| [SQL v3.1](../erd/pbl6-schema-v3.1.sql) là thiết kế gốc. [Migration Organization](../../apps/organization-service/prisma/migrations/20261201100000_customer_site_memberships/migration.sql) đã thêm cột cơ sở và FK. [Schema hiện tại](../../apps/organization-service/prisma/schema.prisma) đã có UNIQUE(user_id). | Không thêm lại cột, không chuyển người dùng đã có cơ sở thành quản lý. Thêm loại thành viên và chỉ mục duy nhất có điều kiện. Bổ sung phụ lục SQL theo từng DB và liên kết từ bản tham chiếu, giữ nguyên migration đã áp dụng. |
| [MembershipsService](../../apps/organization-service/src/memberships/memberships.service.ts) và [Identity](../../apps/identity-service/src/users/customer-admin-scope.ts) có đường quản lý nhân viên riêng cho CUSTOMER_USER. | Tạo thao tác quản lý cơ sở chuyên biệt, kiểm tra cả tài khoản chờ. Giữ nguyên cấp quyền, danh sách nhân viên và quy tắc phân công của CUSTOMER_USER. |
| [Catalog](../../packages/auth/src/catalog.ts) cấp equipment:read cho nhiều API, bao gồm lịch sử và hồ sơ. [scopeWhere](../../packages/auth/src/scope.ts) mới lọc tenant/customer. | Tạo quyền đọc thiết bị theo cơ sở, chỉ mở các thao tác đã giới hạn cơ sở. Không gộp vai trò mới vào nhóm quyền đọc rộng. |
| [Tạo SR](../../apps/service-request-service/src/service-requests/service-requests.service.ts) đã tự mở transaction, sinh mã, lịch sử và hai event. [Consumer Work Order](../../apps/service-request-service/src/events/work-order-events.consumer.ts) cũng ghi trạng thái. | Tách hàm ghi SR nhận transaction từ bên gọi. Cả hai đường đổi trạng thái phải phát phản hồi khi có báo lỗi liên kết. |
| [ServiceRequestAttachmentsService](../../apps/service-request-service/src/attachments/service-request-attachments.service.ts) đọc kết quả Work Order. request_attachments cần request_id. | Ảnh báo lỗi cần tham chiếu riêng trước khi có SR. Áp dụng vòng đời MinIO theo [ADR 0013](../decisions/0013-workorder-attachment-lifecycle.md). |

## 3. Trình tự thực hiện và điều kiện chuyển bước

| Giai đoạn | Công việc và thành phần phụ trách | Điều kiện hoàn thành |
|---|---|---|
| 1. Thiết kế | Ghi phần sửa đổi ADR 0003/0004, đối chiếu ADR 0005/0006, ERD, SQL, OpenAPI, event và ma trận quyền. Chốt các đề xuất ở mục 10. | Mô tả được cả luồng thành công, thu hồi, thử lại và dữ liệu cũ trước khi sửa runtime. |
| 2. Tài khoản và phân công | Shared auth, Identity, Organization, Gateway. Thêm catalog, migration riêng từng DB, cấp tài khoản, đổi mật khẩu, đồng bộ và thay người phụ trách. | Hai lệnh cấp đồng thời chỉ có một người được giao. Chưa đồng bộ hoặc đã thu hồi thì không đọc được dữ liệu. |
| 3. Thiết bị | Organization cung cấp thông tin cơ sở hiện tại. Asset giới hạn danh sách, tổng số, chi tiết, bảo hành và tham chiếu nội bộ. | Danh sách, số đếm và dữ liệu phụ cùng phạm vi. Người phụ trách A chỉ đọc được A. |
| 4. Báo lỗi | Service Request quản lý báo lỗi, ảnh, tra cứu, đóng, chuyển tiếp, trạng thái. Gateway định tuyến. | Trước xác nhận có 0 SR. Sau nhiều lần xác nhận thành công vẫn chỉ có 1 SR cùng bộ lịch sử và event ban đầu. |
| 5. Thông báo | Identity và Notification đồng bộ người nhận. Service Request phát sự kiện theo kết quả xử lý. | Đúng người nhận, không trùng khi phát lại, không gửi nội dung riêng cho nhà cung cấp. |
| 6. Web | Ghép trang cơ sở, đăng nhập, thiết bị, báo lỗi, form SR, điều hướng và thông báo. | Hoàn thành cả nhánh đóng và nhánh chuyển tiếp trên Web, gồm trạng thái chờ và phục hồi lỗi. |
| 7. Nghiệm thu | Chạy các bộ kiểm tra ở mục 9 trên môi trường riêng, demo qua Gateway và lưu bằng chứng. | Ghi kết quả thực tế từng ca, lỗi còn mở, kết quả hồi quy và quyết định phát hành. |

## 4. Phân công, tài khoản và quyền truy cập

### 4.1. Dữ liệu và ràng buộc

- **Organization** giữ nguồn phân công chính thức. Thêm membership_kind mặc định MEMBER cho toàn bộ hàng cũ, kể cả hàng có customer_site_id. SITE_MANAGER phải có site hợp lệ. Giữ UNIQUE(user_id) và FK hiện có. Bổ sung UNIQUE(tenant_id, customer_id, customer_site_id) chỉ với membership_kind = SITE_MANAGER và status = ACTIVE. Áp dụng bằng SQL trong migration mới. Dùng revision tăng theo từng membership để phân biệt các lần thay đổi cùng thời điểm.
- **Identity** thêm role cố định CUSTOMER_SITE_MANAGER thuộc CUSTOMER, cập nhật catalog, seed và migration quyền. Mở rộng user_customer_links với customer_site_id, loại và revision nguồn. Thêm must_change_password mặc định false và temporary_password_expires_at nullable vào users. Giữ riêng thông tin cấp tài khoản đang chờ gồm tenant, customer, user, site dự kiến, người cấp và khóa thao tác. Thông tin này giúp tìm lại tài khoản trước khi có event, không cấp quyền đọc nghiệp vụ.
- **Shared auth** cập nhật claims, principal, verifier, scope, guard và token fixture trong packages/testing. Đề xuất quyền site_manager:manage, issue_report:review cho Customer Admin. Quản lý cơ sở có customer_site:read_self, equipment:read_site, issue_report:create, issue_report:read_self và notification:read. Dùng chức năng đổi mật khẩu cá nhân hiện có sau lần đầu. Chỉ cấp role qua quy trình chuyên biệt của Customer Admin, từ chối ghép thêm role khác hoặc sửa bằng API quản lý role thông thường.

### 4.2. Cấp và thay quản lý

1. Customer Admin chọn cơ sở. Backend lấy tenant/customer từ phiên, xác minh cơ sở còn hoạt động và cùng khách hàng. Identity kiểm tra email theo quy ước hiện tại, lưu tài khoản INVITED, role, hash mã kích hoạt và email chờ gửi trong một transaction. Không ghi mật khẩu vào log, event, bản nháp hoặc phản hồi.
2. Gọi Organization bằng token của Admin và correlation ID. Organization xác thực tài khoản đích qua lookup nội bộ Identity, bao gồm chủ sở hữu tài khoản chờ, loại tài khoản và role. Tránh giữ transaction DB trong lúc gọi HTTP.
3. Trong transaction Organization, khóa hàng cơ sở, tuần tự hóa theo user như [repository hiện có](../../apps/organization-service/src/memberships/memberships.repository.ts), kiểm tra lại site/customer đang hoạt động, người hiện tại và revision. Khi thay người, chuyển người cũ sang INACTIVE và gán người mới cùng transaction, ghi outbox cho cả hai. Nếu thất bại thì người cũ vẫn giữ phân công. Dùng cùng thứ tự khóa khi liên quan nhiều user. Xung đột trả 409 và yêu cầu tải lại.
4. Nếu tạo tài khoản xong nhưng gán lỗi, hiển thị “Chờ phân công” cùng thao tác thử lại bằng userId đã lưu. Nếu mất phản hồi, đọc lại phân công trước khi thử. Cùng khóa và cùng dữ liệu trả lại kết quả cũ, không tạo tài khoản thứ hai, không đặt lại mật khẩu. Không tự nhận tài khoản trùng email của khách khác. Khi đã gán nhưng Identity chưa nhận event, hiển thị “Đang đồng bộ”.
5. Chỉ thay người phụ trách khi đã chọn quản lý kế nhiệm. Cả hai tài khoản giữ vai trò quản lý. Khóa tài khoản giữ phân công và vô hiệu hóa đăng nhập, phiên hiện có tại Identity. Khi ngừng hoạt động hoặc xóa mềm site, kết thúc phân công và ghi outbox cùng transaction. Kích hoạt lại site cần phân công mới. Giữ nguyên reported_by và lịch sử dù người báo không còn quyền.

### 4.3. Đăng nhập lần đầu và thu hồi tức thời

- [AuthService](../../apps/identity-service/src/auth/auth.service.ts) kiểm tra mật khẩu, tenant, tài khoản và hạn mật khẩu tạm trước khi tạo phiên. Nếu phải đổi mật khẩu, chỉ trả yêu cầu đổi cùng mã ngắn hạn dùng một lần, không cấp cặp access/refresh nghiệp vụ. Đề xuất tận dụng account_tokens với purpose riêng, lưu hash và giới hạn số lần thử. Khi hết hạn, Admin cấp lại.
- Đổi thành công phải cập nhật hash, xóa cờ và hạn, tiêu thụ mã cùng transaction. Kiểm tra lại trạng thái và phiên bản mật khẩu khi ghi. Cấp lại mật khẩu tạm vô hiệu hóa các mã cũ và phiên cũ. Đồng bộ quy tắc với OTP, activation, đổi mật khẩu thường và refresh để không bỏ qua bước bắt buộc. Sau khi đổi, đăng nhập lại hoặc cấp phiên khi đủ điều kiện, đưa người dùng về đúng cơ sở.
- JWT của quản lý mang customer_id, customer_site_id và revision phân công. /auth/me trả customerId, customerSiteId. Thiếu link ACTIVE hoặc sai loại, site hay revision thì dừng ở trạng thái chờ. Token cũ của vai trò khác vẫn dùng được khi thiếu claim mới.
- Mỗi service phục vụ quản lý kiểm tra token, quyền và xác nhận trực tiếp qua Organization. Có thể mở rộng GET /internal/my/customer-membership với nhánh riêng kiểm tra user, tenant, customer, site, trạng thái, revision và site chưa xóa. Organization xác minh phiên trực tiếp qua Identity bằng kiểm tra phiên độc lập, tránh gọi vòng lại Organization. Gọi từ Organization dùng hàm nội bộ tương ứng. Không lưu kết quả cho request tiếp theo. Khi không xác minh được do gián đoạn trả 503, không trả dữ liệu. Phiên sai trả 401, thiếu quyền trả 403, tài nguyên ngoài phạm vi trả 404.
- Sau khi transaction thu hồi hoàn tất, lần đọc kế tiếp bị từ chối ngay cả khi RabbitMQ đang trễ. Kiểm tra cả khi xem báo lỗi, tải ảnh và đọc/đếm/đánh dấu thông báo. Tách phạm vi này khỏi branchId. Không dùng query siteId để thay thế cơ sở đã xác minh.

## 5. API qua Gateway và phạm vi thiết bị

Dùng [proxy hiện có](../../apps/api-gateway/src/proxy/proxy.middleware.ts) cho Identity, Organization, Asset và Notification. Thêm ánh xạ `/api/service-requests/issue-reports` và các đường dẫn con tới `/issue-reports` trước proxy SR chung, theo mẫu estimates. Cập nhật Developer Portal, giữ chặn `/internal/*`. Các đường dẫn trong bảng có tiền tố `/api`. Nhóm báo lỗi dùng R = `/service-requests/issue-reports`.

| API đề xuất | Dữ liệu và kết quả |
|---|---|
| POST `/identity/site-managers` | Admin gửi fullName, email, phone tùy chọn, customerSiteId và provisionKey. Tạo tài khoản INVITED và gửi email chứa liên kết đặt mật khẩu dùng một lần trong 24 giờ. Trả thông tin tài khoản và trạng thái phân công. |
| GET `/identity/site-managers` | Admin tìm tài khoản của doanh nghiệp mình, kể cả tài khoản đang chờ, bị khóa hoặc có thể gán. Hỗ trợ tra cứu theo nhóm ID. |
| POST `/identity/site-managers/:id/lock` và POST `/identity/site-managers/:id/reset-temporary-password` | Khóa hoặc cấp lại mật khẩu tạm. Đặt mật khẩu không tự mở khóa. |
| GET, PUT `/organization/sites/:id/manager` | Xem người phụ trách hoặc null, gán hoặc thay bằng userId. Khi ghi phải kiểm tra người cũ và phiên bản mong đợi. PUT cũng hỗ trợ thử lại. |
| POST `/auth/change-initial-password` | Mã dùng một lần và mật khẩu mới. Áp dụng chính sách mật khẩu hiện có và giới hạn tần suất cho cả alias Identity. |
| GET `/organization/sites/:id` | Quản lý chỉ đọc thông tin cơ sở được giao. |
| GET `/assets/equipment` và `/assets/equipment/:id` | Dùng lại API hiện có, giới hạn theo phân công. |
| POST R | Quản lý gửi equipmentId, title, description và ID ảnh tùy chọn. Trả 201 và mã BL. |
| GET R và GET R/summary | Lọc siteId, displayStatus, from, to, q, page, pageSize. Tổng số và số chờ theo quyền, độc lập với trang đang xem. |
| GET R/:id | Admin cùng khách hàng hoặc chính người báo tại cơ sở hiện tại. Trả nội dung, thời gian, trạng thái, phản hồi và ảnh được phép. |
| POST R/:id/close | Admin gửi reviewNote không rỗng. Chỉ xử lý báo lỗi còn chờ. |
| POST R/:id/forward | Admin xác nhận type, priority, title, description và phản hồi tùy chọn. Trả ID và mã SR đã liên kết. |
| POST R/attachments và GET R/:id/attachments/:fileId | Tải ảnh tạm và đọc ảnh theo quyền. Kiểm tra loại ảnh, giới hạn dung lượng, số lượng và chủ sở hữu. |

**Asset** lọc tenant + customer + site ngay trong truy vấn, trước đếm, phân trang hoặc tổng hợp. Dùng cùng điều kiện cho filter-options, model, tên hiển thị, vị trí, bảo hành, chi tiết và `/internal/equipment/:id`. Chỉ mở các thao tác cần thiết cho vai trò mới. Rà soát hồ sơ, QR có đăng nhập, lịch sử, bàn giao và xuất dữ liệu. Giữ nguyên QR công khai. Dùng kiểm tra một trong hai quyền rõ ràng ở API dùng chung vì `@RequirePermissions` hiện yêu cầu đủ mọi quyền được liệt kê.

[EquipmentReference](../../apps/service-request-service/src/asset/asset-client.ts) đã có customerSiteId. Lấy tên, mã, serial, model, vị trí, ngày lắp đặt, bảo hành và trạng thái từ Asset, Organization bằng token người dùng. Đề xuất lưu tên, mã, serial thiết bị, tên cơ sở và người báo tại thời điểm gửi từ nguồn có thẩm quyền để tìm kiếm và hiển thị lịch sử. Các giá trị này không quyết định quyền hay tuyến xử lý hiện tại.

## 6. Báo lỗi và chuyển tiếp trong Service Request Service

### 6.1. ERD và SQL dự kiến

- Organization có Customer 1–N CustomerSite, CustomerSite 1–N CustomerUserMembership. Identity có User 1–0..1 UserCustomerLink. Quy tắc duy nhất có điều kiện ở mục 4.
- Service Request có CustomerIssueReport 1–0..1 ServiceRequest và 1–N tham chiếu ảnh. Bảng `customer_issue_reports` gồm id, report_code, tenant_id, customer_id, customer_site_id, equipment_id, reported_by, title, description, status, reviewed_by, review_note, service_request_id, created_at, updated_at. Đề xuất bổ sung reviewed_at, dữ liệu hiển thị lúc báo và số phiên bản phản hồi. Dùng UUID, thời gian có múi giờ, mã BL sinh qua document_sequences và duy nhất theo tenant. Giới hạn tiêu đề 200, mô tả 10.000 ký tự theo [DTO SR](../../apps/service-request-service/src/service-requests/dto.ts). Từ chối chuỗi chỉ có khoảng trắng.
- CHECK cho PENDING chưa có người duyệt hoặc SR, CLOSED_INTERNAL có người duyệt, thời điểm, lý do và không có SR, FORWARDED có người duyệt, thời điểm và một SR. FK nội bộ theo tenant và service_request_id, liên kết duy nhất và không được thay sau chuyển tiếp. Mọi ID ngoài DB chỉ là tham chiếu logic.
- Chỉ mục theo (tenant, customer, status, created_at, id) và (tenant, customer, site, reported_by, created_at, id). Tìm theo tên, mã hoặc serial. Lọc trạng thái hiển thị trước phân trang. Khoảng ngày theo giờ Việt Nam, từ đầu ngày bắt đầu đến trước đầu ngày kế sau ngày cuối. Sắp xếp created_at và id giảm dần.
- Lưu ảnh MinIO riêng tư. Bảng tham chiếu lưu chủ sở hữu, tenant/customer/site, report_id khi gắn, storage key, MIME, kích thước, trạng thái và hạn dọn ảnh tạm. Chỉ gắn ảnh hợp lệ của chính người báo trong transaction tạo báo lỗi. Dọn tệp bỏ dở sau hạn. Đọc qua API xác thực lại để thu hồi có hiệu lực ngay. Mặc định giữ ảnh nội bộ.

### 6.2. Giao dịch và xử lý đồng thời

1. **Gửi.** Xác nhận phân công và tham chiếu Asset cùng tenant, customer, site. Tự suy ra người báo và cơ sở. Ghi báo lỗi PENDING, gắn ảnh và ghi outbox báo Admin trong cùng transaction. Chưa phát sinh SR, Work Order hay sự kiện cho nhà cung cấp.
2. **Đóng.** Khóa hàng báo lỗi thuộc khách hàng của Admin và kiểm tra PENDING. Ghi lý do, người duyệt, thời điểm và outbox trả lời. Nếu xung đột với chuyển tiếp, thao tác không tương thích đến sau trả 409.
3. **Chuẩn bị chuyển.** Hủy form không đổi dữ liệu. Khi xác nhận, kiểm tra quyền duyệt và tạo SR. Nếu đã có liên kết, trả SR cũ trước khi gọi Asset. Lấy thiết bị từ báo lỗi gốc, xác minh lại Asset trước transaction và áp dụng quy tắc định tuyến hiện có. Đề xuất giữ báo lỗi chờ nếu thiết bị đã chuyển cơ sở hoặc bị loại khỏi sử dụng, giải thích cho Admin và cho phép đóng nội bộ.
4. **Xác nhận.** Trong một transaction, khóa hàng báo lỗi theo tenant/customer/id rồi đọc lại. Nếu đã chuyển, trả liên kết cũ. Nếu đã đóng, trả 409. Nếu còn chờ, gọi hàm dùng chung nhận tx để sinh mã, tạo SR với requesterId là Admin, lịch sử NEW và outbox ServiceRequestCreated, ServiceRequestStatusChanged. Gắn SR vào báo lỗi, ghi phản hồi và outbox cho người báo rồi commit. Bất kỳ lỗi ghi nào đều rollback toàn bộ. Không mở transaction tạo SR độc lập.
5. **Theo dõi.** Đọc SR liên kết ngay trong service_request_db, kiểm tra cùng tenant, khách hàng và thiết bị. Không sao chép trạng thái SR vào báo lỗi. Danh sách, bộ lọc, số đếm và chi tiết dùng chung quy tắc. Người báo chỉ nhận trạng thái và phản hồi được phép, không nhận hồ sơ SR, báo giá hay ghi chú kỹ thuật nội bộ.

| Trạng thái lưu | Trạng thái SR | Hiển thị |
|---|---|---|
| PENDING | Chưa có | Chờ xử lý |
| CLOSED_INTERNAL | Chưa có | Đã đóng nội bộ |
| FORWARDED | NEW | Đã chuyển nhà cung cấp |
| FORWARDED | REVIEWING, AWAITING_INFO, AWAITING_CUSTOMER_APPROVAL, ACCEPTED, PROCESSING, COST_REJECTED | Đang xử lý |
| FORWARDED | RESOLVED, CLOSED | Đã hoàn thành |
| FORWARDED | REJECTED, CANCELLED | Yêu cầu bị từ chối/hủy |

Theo [vòng đời SR](../architecture/state-machines.md), COST_REJECTED có thể dẫn đến báo giá mới. RESOLVED có thể mở lại, khi đó giao diện quay về “Đang xử lý”. Khi thiếu liên kết bắt buộc hoặc gặp trạng thái chưa biết, báo lỗi dữ liệu và ghi log theo correlation ID.

## 7. Event và thông báo

Cập nhật [catalog](../../packages/event-contracts/src/catalog.ts), [tài liệu event](../architecture/events.md) và [ma trận người nhận](../api/notification-recipient-matrix.md) theo [ADR 0005](../decisions/0005-event-transport.md). Dùng tenantId từ envelope. Các tên sau là đề xuất.

| Event | Nguồn và payload chính | Xử lý |
|---|---|---|
| CustomerMembershipChanged.v2 | Organization giữ trường v1 và thêm customerSiteId, membershipKind, revision | Identity xử lý một lần, bỏ qua revision cũ. SITE_MANAGER đòi hỏi site. v1 chỉ phục vụ thành viên cũ và không được ghi đè dữ liệu v2. |
| NotificationRecipientSnapshot.v2 | Identity bổ sung site và loại membership vào customerMembership, giữ revision riêng theo người dùng và bootstrapRunId | Notification cập nhật bản sao khi revision tăng. Bao gồm thay đổi tài khoản, quyền và thu hồi phân công. |
| CustomerIssueReported.v1 | Service Request gửi reportId, reportCode, customerId, customerSiteId, reportedBy, createdAt | Chỉ Customer Admin đang hoạt động, có quyền duyệt và membership ACTIVE đúng tenant/customer. |
| CustomerIssueUpdated.v1 | Service Request gửi cùng định danh, displayStatus, revision, changedAt | Chỉ đúng reportedBy còn đủ quyền tại cơ sở. Phát khi đóng, chuyển tiếp hoặc đổi nhóm trạng thái hiển thị. Không phát hai lần cho cùng bước chuyển sang NEW. |

- Ghi event kết quả trong transaction thay đổi SR, bao gồm đường nhận Work Order. Không dùng sự kiện hoàn thành Work Order đơn lẻ để kết luận sửa xong. Kiểm tra trường hợp khảo sát, sửa một phần, mở lại và hủy.
- Đề xuất thêm customer_site_id nullable vào recipient_snapshots và notifications của notification_db. Mở rộng bộ phân tích snapshot, bootstrap, bộ lọc đọc và kiểu tài nguyên ISSUE_REPORT. Thông báo chỉ có mã BL, trạng thái, liên kết tới báo lỗi. Đọc phản hồi chi tiết sau khi xác thực. Không đưa mô tả, ảnh, lý do nội bộ, mật khẩu hoặc URL tải vào event thông báo.
- Consumer dùng inbox, chống trùng theo event/người nhận/kênh và revision báo lỗi. Thiếu bản sao người nhận thì chờ và thử lại theo cơ chế hiện có. Khi đã xác nhận người báo mất quyền, không gửi thay cho người mới. Xử lý sự kiện sai thứ tự, thông báo cũ không được làm lùi trạng thái. Kiểm tra lại phạm vi khi xem danh sách, đếm chưa đọc, đánh dấu đã đọc và mở liên kết.
- SR thông thường tiếp tục gửi cho requester là Admin và nhân viên nhà cung cấp theo tuyến hiện hành. Không đưa quản lý cơ sở vào nhóm nhận SR hoặc Work Order.

## 8. Web Customer Portal

| Màn hình | Hành vi và vị trí dự kiến |
|---|---|
| Cơ sở của Admin | Mở rộng PortalLocationsPage, PortalBranch và PortalBranchDetailPage trong [LiveAdministration.tsx](../../apps/web/src/routes/LiveAdministration.tsx). Dùng lại /portal/locations và branch-directory. Thêm người quản lý, trạng thái, Xem, Thay đổi, Thu hồi, Khóa, Cấp lại mật khẩu và Cấp tài khoản. Tách thao tác của quản lý khỏi danh sách nhân viên cũ. Tải thông tin theo nhóm, tránh gọi Identity cho từng hàng. |
| Form cấp | Họ tên, email, điện thoại tùy chọn, cơ sở và nút Gửi lời mời. Từ chi tiết tự chọn cơ sở. Chỉ hiện nơi hoạt động chưa có quản lý. Khi thay, hiển thị người cũ và cố định site, xác nhận trước khi đổi. Nếu 409 thì làm mới, giữ dữ liệu không nhạy cảm. Có danh sách chờ và nút thử lại. |
| Báo lỗi từ cơ sở | Menu Admin có số PENDING toàn doanh nghiệp. Hiển thị mã, cơ sở, thiết bị, người báo, thời gian và nhãn trạng thái có chữ. Lọc cơ sở, trạng thái, khoảng ngày và tìm thiết bị. Chi tiết có ảnh, lý do đóng bắt buộc, chuyển tiếp và liên kết SR chỉ dành cho Admin. Đọc thông báo không làm giảm số chờ. |
| Chuyển nhà cung cấp | Dùng [NewServiceRequest.tsx](../../apps/web/src/routes/NewServiceRequest.tsx) tại /portal/requests/new với issueReportId. Đọc lại báo lỗi, khóa thiết bị, điền tiêu đề và mô tả, cho sửa nội dung gửi. Tách bản nháp theo tài khoản và báo lỗi. Chỉ gọi forward khi xác nhận, không gọi thêm API tạo SR trực tiếp. Khi mất phản hồi, tải lại báo lỗi trước khi thử tiếp. |
| Đăng nhập và điều hướng | Cập nhật LoginExperience, quản lý phiên, [App.tsx](../../apps/web/src/App.tsx), [access.ts](../../apps/web/src/auth/access.ts), types và role-workspace. Bước đổi mật khẩu chạy trước tải dữ liệu Portal. Tách route của quản lý khỏi nhóm customerRoles hiện tại. Xóa dữ liệu đệm khi đổi phiên hoặc mất quyền, không lưu mật khẩu tạm vào bản nháp. |
| Tổng quan và thiết bị | Menu đúng 5 mục gồm Tổng quan, Thiết bị, Báo lỗi của tôi, Thông báo, Tài khoản. Hiển thị tên cơ sở, tổng thiết bị, số báo lỗi của mình đang chờ và đang xử lý. Tái sử dụng [EquipmentDirectory](../../apps/web/src/features/equipment/EquipmentDirectory.tsx) và phần chi tiết phù hợp. Có nút Báo lỗi ở danh sách và chi tiết. |
| Báo lỗi của tôi | Form hiện tên, mã, cơ sở, vị trí và bảo hành ở chế độ chỉ đọc. Nhập tiêu đề, mô tả và ảnh tùy chọn. Sau khi gửi, xem mã, thời điểm, trạng thái và phản hồi của chính mình tại site hiện tại. Không có liên kết mở SR hoặc báo giá. |

Mọi màn hình cần trạng thái tải, chưa có dữ liệu, lỗi, thử lại và thông báo khi phân công thay đổi. Dùng nhãn tiếng Việt, hỗ trợ bàn phím, màn hình hẹp và không chỉ dùng màu để phân biệt trạng thái. Trang hiện tại đếm “Thiết bị đã lắp đặt” qua installationDateMissing=NO. Nếu hiển thị “Số thiết bị” thì dùng tổng toàn cơ sở, ghi nhãn riêng cho số đã lắp.

## 9. Kế hoạch kiểm thử và demo sau triển khai

**Chưa chạy bất kỳ ca nào.** Chuẩn bị hai tenant, hai khách hàng trong cùng một tenant, hai cơ sở A/B của khách thứ nhất, thiết bị riêng từng nơi, hai Admin cùng khách, quản lý A/B và người thay A, một Customer User cũ có site và một tài khoản nhà cung cấp. Dùng DB test riêng, RabbitMQ và MinIO cho test. Không đặt lại dữ liệu demo hiện có.

| Mã | Tình huống | Bằng chứng cần đạt |
|---|---|---|
| 01 | Admin cấp tài khoản từ danh sách và chi tiết | Đúng site, duy nhất một role. Cơ sở ngừng hoạt động, đã có người hoặc ngoài khách hàng đều không được cấp mới. |
| 02 | Hai lệnh gán cùng site, một user được gán đồng thời hai site | PostgreSQL giữ đúng một phân công hoạt động cho mỗi phía. Bên thất bại có thông báo xung đột và có thể xử lý tài khoản chờ. |
| 03 | Lỗi sau tạo tài khoản, mất phản hồi sau gán, event trễ hoặc đảo thứ tự | Thử lại không nhân đôi user, không cấp quyền khi chưa đồng bộ, event cũ không phục hồi quyền đã mất. |
| 04 | Đăng nhập lần đầu, hết hạn, cấp lại, đổi thành công, khóa | Không có phiên nghiệp vụ trước đổi. Mã dùng một lần và phiên cũ hết hiệu lực đúng lúc. Đổi xong vào đúng site. |
| 05 | Quản lý A xem thiết bị, bộ lọc, tổng số, chi tiết và tạo báo lỗi | Chỉ có A. Tham chiếu thiết bị B, khác khách hoặc khác tenant đều bị từ chối. Không tạo SR trực tiếp, không phản hồi báo giá. |
| 06 | Hai quản lý kế tiếp cùng site xem báo lỗi và ảnh | Mỗi người chỉ đọc báo lỗi của mình khi còn được giao. Người mới không đọc được ảnh hay thông báo cũ. Admin vẫn thấy lịch sử và đúng tên người báo. |
| 07 | Gửi báo lỗi, Admin mở form rồi hủy | Một báo lỗi, đúng Admin nhận được thông báo, số chờ tăng. Không có SR, event tạo SR hoặc thông báo cho nhà cung cấp. |
| 08 | Đóng không lý do, sau đó đóng hợp lệ | Lần đầu bị từ chối. Lần sau lưu lý do, giảm số chờ, người báo nhận phản hồi và không tạo SR. |
| 09 | Gửi forward lặp, hai Admin cùng gửi, đóng và chuyển đồng thời | Chỉ có một kết quả hợp lệ. Nếu chuyển, chỉ một SR, một lịch sử NEW và một bộ outbox khởi tạo. Gửi lại trả liên kết cũ. |
| 10 | Lỗi ghi liên kết hoặc outbox, thiết bị đổi cơ sở trước khi duyệt | Không có SR mồ côi, báo lỗi vẫn chờ. Có thể tải lại và xử lý tiếp. |
| 11 | SR qua tất cả trạng thái ở mục 6, gồm từ chối báo giá, mở lại, hủy | Chi tiết, danh sách, lọc, số đếm cùng kết quả. Phát lại event không nhân đôi thông báo. |
| 12 | Thay quản lý, khóa tài khoản hoặc ngừng hoạt động cơ sở khi sự kiện chưa đồng bộ | Phiên cũ mất quyền ngay ở Asset, Organization, báo lỗi, ảnh và thông báo. Dịch vụ xác minh gián đoạn thì không trả dữ liệu. |
| 13 | Hồi quy CUSTOMER_USER, Customer Admin và nhân viên nhà cung cấp | Giữ nguyên danh sách cơ sở hiện tại, tạo và theo dõi SR trực tiếp, phản hồi báo giá đúng vai trò, tuyến Branch, bảo hành và Work Order. |
| 14 | Web qua Gateway, ảnh hợp lệ, ảnh lỗi, mất kết nối và mở lại | Điều hướng đúng vai trò, không gửi trùng, tệp tạm được dọn, người dùng có thể phục hồi thao tác. |

**Thứ tự chạy dự kiến** sau khi triển khai và cấu hình môi trường test riêng

1. Đối chiếu schema, migration mới từng service và drift trên DB cô lập. Kiểm tra cả DB mới và DB có dữ liệu MEMBER cũ, đối chiếu partial index và CHECK bằng PostgreSQL.
2. Chạy `pnpm build:packages`, `pnpm lint`, `pnpm typecheck`, `pnpm test` và `pnpm build`. Bật broker test cho event-contracts. Ghi rõ các ca bị bỏ qua.
3. Chạy `pnpm test:e2e`, `pnpm --filter asset-service test:db` và `test:e2e:db` theo từng filter organization-service, service-request-service, notification-service. Identity và Gateway dùng test:e2e hiện có. Bổ sung ca tích hợp mới với PostgreSQL, RabbitMQ, MinIO và HTTP qua Gateway, kiểm tra cấu hình test trước khi chạy.
4. Demo trên hai phiên trình duyệt tách biệt. Admin cấp A, A đổi mật khẩu và báo hai lỗi. Admin đóng lỗi thứ nhất, kiểm tra phản hồi phía A. Mở rồi hủy form lỗi thứ hai, kiểm tra hàng đợi nhà cung cấp vẫn trống đối với lỗi đó. Xác nhận chuyển, kiểm tra duy nhất một SR, xử lý theo quy trình hiện tại, xem kết quả ở A. Thay A, kiểm tra mất quyền và lịch sử. Cuối cùng xác nhận Customer User cũ vẫn trực tiếp tạo SR.
5. Lưu báo cáo tại docs/testing với phiên bản code, lệnh, kết quả từng ca, ID nghiệp vụ, bằng chứng chuyển trạng thái và ảnh giao diện đã che dữ liệu riêng. Không ghi mã xác thực hoặc mật khẩu.

## 10. Phát hành và các đề xuất cần chốt

- Trước khi triển khai, cập nhật ADR, ERD, phụ lục SQL, migration dự kiến, tài liệu events, notification-recipient-matrix và OpenAPI identity, organization, asset, service-request, notification. Bổ sung sơ đồ tuần tự cho cấp/thử lại, thu hồi và đóng/chuyển. Ghi rõ quy tắc chuyển đổi tương thích v1/v2.
- Triển khai mở rộng DB trước, tiếp theo là thư viện và consumer hỗ trợ phiên bản mới, rồi producer, đồng bộ lại bản sao người nhận, API, Gateway và Web. Giữ v1 trong giai đoạn chuyển đổi cho thành viên cũ, không phát bản v1 làm mất thông tin site của quản lý. Chỉ bật cấp tài khoản sau khi các service liên quan đều hiểu role và kiểm tra phân công.
- Khi cần lùi phiên bản, ngừng cấp mới và thao tác báo lỗi, vô hiệu hóa phiên quản lý nếu phiên bản cũ chưa hiểu phạm vi site. Giữ consumer tương thích để xử lý hàng chờ. Bảo toàn lịch sử, ảnh và SR đã tạo, không xóa bảng hay sửa migration đã chạy.
- **Mặc định đề xuất cho MVP** gồm mật khẩu tạm có hạn 24 giờ cấu hình được, khóa tài khoản giữ phân công đến khi thay hoặc thu hồi, ảnh chỉ lưu nội bộ, thiết bị chuyển site phải được Admin xem lại trước khi xử lý tiếp. Đề xuất tối đa 3 ảnh JPEG/PNG, mỗi ảnh 5 MiB, kiểm tra tương thích với giới hạn Gateway và MinIO trước khi chốt. Các giá trị này chưa phải quy định hiện hành.
- **Điều kiện phát hành** gồm đạt toàn bộ ca bắt buộc, không còn lỗi về phạm vi dữ liệu, không có SR trùng hoặc thông báo sai người, xác nhận tương thích dữ liệu cũ và hoàn tất demo cả hai nhánh.
