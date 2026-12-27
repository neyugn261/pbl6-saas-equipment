# Thông tin bổ sung của yêu cầu dịch vụ

Service Request Service quản lý cột `service_requests.info_request` (JSONB, có thể để trống) trong `service_request_db`. Hai migration `20261227000100_structured_info_request` và `20261227000200_pending_info_requests` bổ sung cột và chuyển câu hỏi đang chờ từ lịch sử sang một mục riêng. Các bình luận cũ được giữ nguyên.

- `revision` là UUID thay đổi khi thêm câu hỏi hoặc gửi phản hồi. Máy chủ kiểm tra phiên bản khi khách trả lời và khi quản lý xác nhận.
- `items` lưu danh sách theo thứ tự. Mỗi mục có `id`, `prompt`, `answer` và `photoIds`. Khách có thể chỉ gửi ảnh. Mục cũ thiếu `photoIds` được hiểu là chưa có ảnh.
- Ảnh tạm trong `issue_photos` thuộc người gửi, tenant, khách hàng và cơ sở, có hạn 24 giờ. Khi gửi phản hồi, cùng một giao dịch chuyển thông tin ảnh tạm sang `request_attachments` với quyền `CUSTOMER` và gắn ID vào đúng câu hỏi. Nội dung ảnh giữ nguyên trong MinIO. Tệp kết quả do Work Order Service công bố được quản lý riêng.
- `responded` cho biết khách đã trả lời kể từ lần hỏi gần nhất. Khi quản lý hỏi thêm, hệ thống giữ lại các câu hỏi và phản hồi trước đó.
- `completedAt` ghi thời điểm quản lý xác nhận đã đủ thông tin. Người xác nhận được ghi trong lịch sử chuyển trạng thái.
- Chỉ các thao tác trên yêu cầu đang chờ mới cập nhật câu trả lời. Việc cập nhật dùng khóa dòng và ghi sự kiện cùng giao dịch. Nội dung trả lời không nằm trong thông báo hay bình luận.
