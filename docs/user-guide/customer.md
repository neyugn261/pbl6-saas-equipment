# Cổng khách hàng

Một doanh nghiệp khách hàng có thể có nhiều cơ sở. Cơ sở đặt máy của khách hàng là Customer Site. Chi nhánh phụ trách dịch vụ của nhà cung cấp là Branch.

| Tài khoản | Phạm vi và thao tác |
|---|---|
| **Customer Admin** | Xem thiết bị toàn doanh nghiệp, xác nhận bàn giao, cấp quản lý cơ sở, quản lý thành viên, xử lý báo lỗi và tạo yêu cầu dịch vụ. |
| **Customer Site Manager** | Quản lý cơ sở được giao, duyệt thành viên, đổi phòng đặt máy trong cơ sở, xác minh báo lỗi và chuyển lên Customer Admin khi cần. |
| **Customer User** | Xem máy tại các cơ sở đã được duyệt, quét QR để báo lỗi và theo dõi báo lỗi của mình tại cơ sở còn quyền. |

## Đại diện khách hàng và phân công cơ sở

1. Service Manager kiểm tra rồi xác nhận file 02. Hệ thống tạo khách hàng, cơ sở, liên hệ và vị trí còn thiếu theo các dòng hợp lệ. Cơ sở mới chưa có người phụ trách riêng.
2. Với khách hàng mới, Tenant Admin dùng tên và email đại diện trong file để mời Customer Admin. Người nhận tự kích hoạt. Với khách đã có Customer Admin, cơ sở mới thuộc phạm vi của tài khoản đó.
3. Tenant Admin phân bổ chi nhánh dịch vụ cho cơ sở. Việc này độc lập với phân công quản lý bên khách hàng.
4. Customer Admin có thể tự quản lý hoặc vào **Quản lý cơ sở → Mời quản lý** để giao một cơ sở. Khi chưa có quản lý riêng, báo lỗi của thành viên chuyển trực tiếp đến Customer Admin.

Muốn ngừng cơ sở, hãy thu hồi quyền nhân viên và giải quyết yêu cầu tham gia đang chờ. Khi ngừng, phân công quản lý được thu hồi, lịch sử thiết bị được giữ lại.

## Nhận thiết bị

Customer Admin mở **Thiết bị** tại `/portal/equipment`. Với máy **Chờ bàn giao**, chọn **Xác nhận đã nhận thiết bị** sau khi nhận máy. Kiểm tra tên, mã, serial và địa điểm trong hộp thoại. Ngày bấm xác nhận theo giờ Việt Nam là ngày bàn giao thực tế. Nếu thông tin sai, hủy thao tác và liên hệ nhà cung cấp.

Máy đã giao và nhập thành công không cần xác nhận lại. Nếu nhà cung cấp gửi phiếu riêng, mở **Bàn giao thiết bị** để xem và phản hồi phiếu. [Phân biệt các trường hợp bàn giao](equipment-delivery-methods.md).

## Cấp quyền báo lỗi

1. Customer Admin mở **Quản lý cơ sở → Mời quản lý**, nhập họ tên, email và chọn cơ sở hoạt động chưa có quản lý. Người nhận tự đặt mật khẩu qua liên kết kích hoạt. Nếu lời mời đã tạo nhưng phân công chưa xong, chọn **Thử gán lại**. Để thay người quản lý, chọn **Xem / Thay đổi**. Thu hồi phân công trước khi mời người mới hoặc chọn một quản lý có sẵn.
2. Với nhân viên chưa có tài khoản, Customer Admin mời nhân viên và liên kết đúng doanh nghiệp. Chọn cơ sở khi tạo nhân viên để cấp quyền ngay. Nhân viên kích hoạt theo thư mời.
3. Với tài khoản Customer User đã hoạt động, quản lý mở **Thành viên cơ sở** (`/portal/members`). Customer Admin chọn cơ sở, Site Manager chỉ quản lý nơi được giao. Nhập email và chọn **Cấp quyền tại cơ sở**, hoặc duyệt yêu cầu tham gia từ QR.
4. Chọn **Thu hồi quyền** khi nhân viên chuyển đi. Một nhân viên có thể thuộc nhiều cơ sở. Mỗi cơ sở được duyệt riêng. Khi đã bị từ chối hoặc thu hồi, quét lại không tự cấp quyền.

## Quét QR và báo lỗi

1. Dùng camera điện thoại mở đường dẫn trên tem. Chọn đăng nhập để báo lỗi cho quản lý cơ sở. Nếu trang công khai có biểu mẫu liên hệ, biểu mẫu đó chỉ gửi thông tin cho nhà cung cấp.
2. Khi chưa có quyền, chọn **Yêu cầu tham gia cơ sở**. Đợi quản lý duyệt rồi mở lại tem. Khi chưa có quản lý cơ sở, Customer Admin duyệt yêu cầu.
3. Đối chiếu máy và serial. Nhập sự cố, mô tả, đính kèm tối đa 3 ảnh PNG hoặc JPEG, mỗi ảnh tối đa 5 MiB. Chọn nút gửi báo lỗi cho quản lý cơ sở hoặc quản trị khách hàng.
4. Theo dõi tại **Báo lỗi của tôi** (`/portal/issues`). Nếu đã có báo lỗi đang mở của bạn cho máy đó, theo dõi mã cũ. Giới hạn 3 lần gửi thành công trong 60 giây cho mỗi thành viên.

## Xử lý báo lỗi

Site Manager mở **Báo lỗi cơ sở**, kiểm tra nội dung, ghi chú và chọn kết quả.

| Kết quả | Bước tiếp theo |
|---|---|
| Từ chối báo lỗi | Nhân viên xem lý do. Không tạo yêu cầu dịch vụ. |
| Đã xử lý nội bộ | Kết thúc tại cơ sở. Không tạo yêu cầu dịch vụ. |
| Chuyển quản trị khách hàng | Customer Admin mở **Báo lỗi từ cơ sở** để đóng nội bộ hoặc chọn **Chuyển nhà cung cấp** và xác nhận gửi. |

Báo lỗi do Site Manager tự lập chuyển thẳng tới Customer Admin. Việc chuyển lên quản trị chưa tạo Service Request. Chỉ Customer Admin có quyền gửi yêu cầu chính thức, kể cả khi tạo trực tiếp từ thiết bị.

## Theo dõi yêu cầu chính thức

Customer Admin mở **Yêu cầu hỗ trợ** (`/portal/requests`), theo dõi trạng thái, bổ sung thông tin và kiểm tra kết quả đã công bố. Với sửa chữa hoặc bảo hành có phí, đại diện tại chỗ xem và ký hoặc từ chối phương án của kỹ thuật viên. Với yêu cầu khác, chỉ phản hồi báo giá trên portal khi có thao tác tương ứng. Tệp nội bộ và dữ liệu kho không hiển thị cho khách hàng.
