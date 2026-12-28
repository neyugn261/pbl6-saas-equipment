# Bàn giao nghiệp vụ Tenant Admin

Tenant Admin quản trị doanh nghiệp cung cấp thiết bị. Công việc được chia theo hai phạm vi. Ở cấp doanh nghiệp, quản trị viên theo dõi thuê bao, quản lý nhân sự và xử lý các việc cần phê duyệt. Khi xem hoặc xử lý công việc của một chi nhánh, quản trị viên chọn chi nhánh trước, sau đó chọn nghiệp vụ.

**Chi nhánh** là đơn vị nội bộ của nhà cung cấp. **Cơ sở khách hàng** là nơi khách hàng sử dụng thiết bị. Một chi nhánh có thể phụ trách nhiều cơ sở khách hàng.

## 1. Công việc cấp doanh nghiệp

| Công việc | Khi nào cần xử lý | Kết quả cần đạt |
| --- | --- | --- |
| Theo dõi thuê bao | Sắp đến hạn hoặc dự kiến vượt giới hạn gói | Có số liệu để trao đổi với bên vận hành nền tảng về gia hạn hoặc nâng gói |
| Quản lý chi nhánh | Mở chi nhánh hoặc thay đổi phạm vi phụ trách | Xác định đúng đơn vị hoạt động và đội ngũ phụ trách |
| Quản lý nhân viên | Tiếp nhận nhân viên hoặc thay đổi nơi làm việc | Nhân viên có vai trò và chi nhánh chính phù hợp |
| Theo dõi lời mời | Nhân viên chưa kích hoạt tài khoản | Xác định lời mời cần chờ, mời lại hoặc thu hồi |
| Duyệt đề xuất bổ sung phụ tùng | Kho gửi đề xuất chờ duyệt | Xem đúng kho, phụ tùng và số lượng trước khi quyết định |

### Trao đổi với Platform Admin

Đối chiếu tên gói, kỳ sử dụng, ngày hết hạn và số lượng **thiết bị, tài khoản nội bộ, chi nhánh** với giới hạn tương ứng. Khi cần thay đổi gói, cung cấp mã doanh nghiệp, mức đang dùng, nhu cầu tăng thêm và thời điểm cần áp dụng. Nếu thiếu số liệu, ghi nhận là chưa xác định. Tenant Admin không tự thay đổi hạn mức hợp đồng.

Ví dụ, doanh nghiệp đang dùng 4/5 chi nhánh và dự kiến mở thêm 2. Khi liên hệ Platform Admin, nêu rõ doanh nghiệp cần tổng cộng 6 chi nhánh, vượt hạn mức hiện tại 1 chi nhánh.

## 2. Nhân viên và lời mời

1. Khi tạo nhân viên, chọn vai trò và chi nhánh chính đang hoạt động ngay trong lần tạo.
2. Nếu tài khoản đã được tạo nhưng việc gán chi nhánh gặp lỗi, hoàn tất phân công cho tài khoản đó để tránh tạo trùng.
3. Theo dõi các lời mời chưa kích hoạt. Chọn từng lời mời để kiểm tra người nhận và quyết định cách xử lý.

| Trạng thái | Cách xử lý |
| --- | --- |
| Còn hiệu lực | Chờ nhân viên kích hoạt. Nếu người nhận mất liên kết, có thể mời lại. |
| Hết hiệu lực | Mời lại nếu nhân viên vẫn cần truy cập. |
| Gửi email lỗi | Kiểm tra địa chỉ trước khi gửi lại. Nếu mời sai người, thu hồi và mời đúng người. |

**Mời lại** gửi liên kết mới và vô hiệu hóa liên kết cũ. **Thu hồi** hủy lời mời sau khi xác nhận. Khi nhân viên đã kích hoạt, các thay đổi về quyền hoặc phân công được xử lý trong hồ sơ nhân viên.

## 3. Nhập thiết bị và xác định chi nhánh phụ trách

1. Hoàn tất nhập danh mục từ file 01 và chuẩn bị gói bảo trì trước khi nhập thiết bị.
2. Tenant Admin chọn **chi nhánh đại diện đang hoạt động** trước khi chọn file 02. Mỗi file áp dụng cho một chi nhánh bán. Nếu có nhiều chi nhánh bán, tách thành các lần nhập riêng.
3. Chọn file, kiểm tra dữ liệu và xác nhận nhập. Người nhập không cần điền mã chi nhánh thủ công vào từng dòng Excel.
4. Kiểm tra thiết bị, khách hàng, cơ sở sử dụng và chi nhánh phụ trách sau khi nhập. Khi khách hàng gửi yêu cầu dịch vụ, kiểm tra yêu cầu được chuyển về đúng chi nhánh.

**Gói bảo trì theo model** nằm trong **Chính sách hậu mãi**. Tenant Admin và Quản lý dịch vụ đều có thể tạo gói, tạo phiên bản mới và ngừng áp dụng gói trên toàn doanh nghiệp. Thiết bị đã bàn giao giữ phiên bản đã chốt.

**Bảo trì định kỳ** dùng để theo dõi kế hoạch và công việc của từng thiết bị. Tenant Admin xem toàn doanh nghiệp, Quản lý dịch vụ xem chi nhánh được giao. Tab **Lịch sử tổng hợp** tra cứu nhiều thiết bị. **Lịch sử kế hoạch** gồm các kỳ của kế hoạch đang mở. Trong bảng **Các kỳ bảo trì**, chọn **Chi tiết** để xem nội dung thực hiện, lệnh, kết quả và **Lịch sử kỳ**. Dùng bộ lọc **Trạng thái kỳ** trên danh sách kế hoạch để tìm các kế hoạch có kỳ cần xử lý.

Hệ thống tự cấp QR cho mỗi thiết bị mới nhập thành công từ file 02, kể cả máy đang chờ bàn giao. Người quét có thể xem model và tình trạng bảo hành. Khi đã có chi nhánh tiếp nhận, người quét có thể gửi báo lỗi. Mở **Hồ sơ thiết bị → Mã QR thiết bị** để in tem hoặc tắt tra cứu công khai. Nhập lại cùng thiết bị giữ nguyên mã và quyền tra cứu.

Nhập thiết bị ghi nhận dữ liệu bàn giao. Yêu cầu dịch vụ phát sinh khi khách hàng gửi yêu cầu trực tiếp hoặc chuyển báo lỗi cho nhà cung cấp. Với ca sửa chữa hoặc bảo hành, quản lý dịch vụ xem xét yêu cầu trước khi tạo lệnh và phân công kỹ thuật viên.

**Ba nhóm đã bỏ khỏi bàn làm việc** gồm yêu cầu chưa có chi nhánh, lệnh chưa có chi nhánh và nhân viên chưa gán chi nhánh. Nếu gặp hồ sơ cũ thiếu thông tin, kiểm tra lại phân công nhân viên hoặc quan hệ giữa thiết bị, cơ sở khách hàng và chi nhánh phụ trách. Việc bỏ các nhóm theo dõi không đồng nghĩa với xóa hồ sơ.

## 4. Làm việc theo chi nhánh

Chọn một chi nhánh đang hoạt động rồi chọn nghiệp vụ cần theo dõi. Phạm vi dữ liệu và quyền thao tác vẫn theo tài khoản được cấp.

| Nghiệp vụ | Trách nhiệm |
| --- | --- |
| Quản lý dịch vụ | Tiếp nhận yêu cầu, kiểm tra bảo hành, tạo lệnh và phân công kỹ thuật viên |
| Kỹ thuật viên | Theo dõi công việc được giao, chẩn đoán, thực hiện, báo cáo và nghiệm thu |
| Nhân viên kho | Theo dõi tồn, cấp phụ tùng theo phương án được phép và lập đề xuất bổ sung |
| Hoạt động chi nhánh | Xem thống kê công việc theo kỳ và đối chiếu với báo cáo dịch vụ |

Điều phối viên chỉ áp dụng cho tài khoản cũ đã có quyền. Không cấp mới vai trò này và không giao điều phối viên phân công ca tại hiện trường.

### Sáu nhóm thông tin trong hồ sơ chi nhánh

| Nhóm | Nội dung cần đối chiếu |
| --- | --- |
| Tổng quan | Mã, tên, trạng thái, địa chỉ, thông tin liên hệ, ngày tạo và đội ngũ phụ trách chính |
| Nhân sự | Nhân viên, vai trò, phân công chính hoặc bổ sung |
| Địa điểm phụ trách | Cơ sở khách hàng, doanh nghiệp sở hữu và địa chỉ phục vụ |
| Yêu cầu dịch vụ | Yêu cầu và lệnh công việc liên quan, thiết bị, khách hàng, mức ưu tiên và tiến độ |
| Bảo trì | Kế hoạch, thiết bị, chu kỳ hoặc ngày cố định và kỳ tiếp theo |
| Kho phụ tùng | Kho thuộc chi nhánh, số mã phụ tùng, mặt hàng dưới định mức và đề xuất chờ duyệt |

## 5. Tình huống đối chiếu khi bàn giao

- **Nhân viên mới** — Tạo kỹ thuật viên thuộc chi nhánh Đà Nẵng. Kiểm tra phân công chính, theo dõi lời mời và xác nhận nhân viên không còn trong danh sách chờ sau khi kích hoạt.
- **Thiết bị mới** — Chọn chi nhánh Đà Nẵng rồi nhập file 02. Xác nhận chưa phát sinh yêu cầu chỉ vì nhập file. Sau khi khách hàng gửi yêu cầu, đối chiếu chi nhánh tiếp nhận và lệnh được tạo từ yêu cầu đó.
- **Đổi chi nhánh** — Chuyển sang chi nhánh khác và đối chiếu nhân sự, địa điểm, yêu cầu, kế hoạch bảo trì và kho với phạm vi vừa chọn.
- **Bổ sung phụ tùng** — Đối chiếu đề xuất do kho lập với danh sách chờ duyệt cấp doanh nghiệp. Sau khi xử lý, kiểm tra đề xuất đã rời danh sách chờ.
- **Nhu cầu nâng gói** — So sánh mức sử dụng hiện tại với nhu cầu dự kiến và xác định hạn mức cần đề nghị Platform Admin điều chỉnh.
