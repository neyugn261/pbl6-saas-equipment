# ADR 0028 · Hồ sơ doanh nghiệp, hợp đồng và tài khoản đại diện

Organization sở hữu hồ sơ pháp lý và hợp đồng sử dụng nền tảng. Mã tenant vẫn dùng cho đăng nhập. Migration thêm trường có thể để trống để đọc được dữ liệu cũ. Identity sở hữu tài khoản, token kích hoạt, OTP và trạng thái gửi thư. Tenant Admin phụ trách đại diện của từng khách hàng trong tenant.

- Mỗi hợp đồng có số trong phạm vi tenant. Gia hạn và chấm dứt ghi bản mới có lý do, thời điểm và ID người thực hiện. API nhận ID phiên bản hiện hành và trả xung đột nếu bản đó đã thay đổi. Danh sách dùng trạng thái theo ngày Việt Nam và bộ lọc hết hạn trong 30 ngày.
- Hợp đồng phục vụ theo dõi và nhắc hạn. Trạng thái hoạt động của tenant tiếp tục được quản lý bằng thao tác riêng của Platform Admin. Organization lưu bản PDF tối đa 2 MiB theo phiên bản. Người có quyền đọc tenant tải PDF qua API xác thực. Bản tải về dùng tệp đính kèm và cấm cache.
- Khi tạo doanh nghiệp, outbox cập nhật danh mục Identity theo cơ chế hiện có. Trang doanh nghiệp quản lý lời mời trên tenant đã lưu, có thể gửi lại tài khoản đang chờ. Khôi phục mật khẩu dùng OTP hiện có và email chứa đường dẫn đến đúng yêu cầu khôi phục.
- Xác định hoặc mời Customer Admin qua Identity trước, sau đó gắn qua Organization. Lặp lại cùng email có thể tìm lại tài khoản đã tạo. Liên kết lại cùng khách là thao tác lặp an toàn. API đại diện từ chối tài khoản đã gắn với khách khác. Tín hiệu sẵn sàng đòi hỏi khách, membership và tài khoản đang hoạt động cùng quyền phản hồi bàn giao.
- Bàn làm việc Tenant Admin hiện đọc hồ sơ bàn giao có sẵn trong Asset, gom một việc theo khách và kiểm tra đại diện bằng Organization. Phần H6 sở hữu công việc cấp tài khoản từ file trước khi gửi phiếu, việc gửi sau kích hoạt và thời điểm bắt đầu hạn. H6 có thể mở `/app/organization/customers/:id/representative?contactId=...` để điền sẵn liên hệ của khách. N5 dẫn đến Kho phụ tùng. M1 cung cấp trạng thái gán kho và trang xử lý để nối số đếm theo cùng phạm vi.

[Hướng dẫn thao tác](../user-guide/vendor-administration.md) · [API Organization](../api/organization.yaml) · [API Identity](../api/identity.yaml)
