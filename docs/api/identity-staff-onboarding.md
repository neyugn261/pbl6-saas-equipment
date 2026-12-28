# Tài khoản và lời mời nhân viên

Các đường dẫn dưới đây tính từ gốc của từng service. Web gọi qua API Gateway với phiên hiện tại.

## Tenant Admin

1. Kiểm tra trạng thái chi nhánh bằng GET /branches/{id} của Organization. Xem hạn mức qua GET /subscription và quyền qua GET /roles của Identity.
2. Gọi POST /users của Identity với userType TENANT_STAFF, roles và deferActivation bằng true. Lưu ID trả về. Hồ sơ INVITED chưa có token, chưa gửi email. Client cũ bỏ qua cờ này vẫn dùng luồng phát hành ngay.
3. Gọi POST /branches/{id}/users của Organization với userId và isPrimary bằng true. Khi lỗi, dùng lại ID để phân công.
4. Gọi POST /users/staff-invitations/{id}/complete của Identity. Identity kiểm tra GET /branches/review/primary/{id} bằng quyền của người gọi. Chỉ phát hành lần đầu khi có chi nhánh chính hoạt động trong tenant. Mỗi service có giao dịch riêng. Nếu mất phản hồi, đọc lại danh sách trước khi thử lại.
5. GET /branches/review/invitations của Organization trả về branches và items kèm branchId trong tenant. Web lọc trước khi chia trang. POST /users/staff-invitations/{id}/resend cần cấu hình email và cách lần phát hành gần nhất ít nhất 60 giây.

Thay đổi trạng thái nhân viên nhận thêm reason tối đa 500 ký tự. Web yêu cầu lý do khi khóa hoặc mở khóa. Nhật ký ghi nhận tạo hồ sơ, mời, gửi lại, thu hồi, đổi quyền và trạng thái. Khi thay đổi tập vai trò, Identity thu hồi các phiên hiện có.

## Tài khoản cá nhân

- PATCH /auth/me/phone của Identity nhận trường phone theo định dạng điện thoại Việt Nam bắt đầu bằng 0 hoặc +84, trả về phone.
- POST /auth/logout-all của Identity trả về 204. Các phiên không thể làm mới. Service chỉ xác thực JWT cục bộ có thể tiếp tục chấp nhận access token đến khi hết hạn.
- GET /branches/me/primary của Organization trả về branch gồm id và name hoặc null cho nhân viên có quyền đọc chi nhánh.
