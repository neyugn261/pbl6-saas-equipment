# Cổng khách hàng

Một doanh nghiệp khách hàng có thể có nhiều cơ sở. Cơ sở đặt máy của khách hàng là Customer Site. Chi nhánh phụ trách dịch vụ của nhà cung cấp là Branch.

| Tài khoản | Phạm vi và thao tác |
|---|---|
| **Customer Admin** | Xem thiết bị toàn doanh nghiệp, xác nhận bàn giao, cấp quản lý cơ sở, quản lý thành viên, xử lý báo lỗi và tạo yêu cầu dịch vụ. |
| **Customer Site Manager** | Quản lý cơ sở được giao, duyệt thành viên, đổi phòng đặt máy trong cơ sở, xác minh báo lỗi và chuyển lên Customer Admin khi cần. |
| **Customer User** | Xem máy tại các cơ sở đã được duyệt, quét QR để báo lỗi và theo dõi báo lỗi của mình tại cơ sở còn quyền. |

## Bàn làm việc

Chọn một thẻ để xem danh sách tương ứng, rồi mở hồ sơ để xử lý. Mỗi trang hiển thị tối đa 5 hồ sơ. Bấm **Làm mới** để cập nhật số liệu.

- **Customer Admin** mặc định xem **Yêu cầu đã gửi** của doanh nghiệp, mới nhất trước. Sau khi gửi yêu cầu sửa chữa hoặc bảo trì trên Bàn làm việc, danh sách trở về trang đầu. Mỗi yêu cầu hiển thị tên máy, mã thiết bị và vị trí lắp đặt hiện tại theo hồ sơ. Chọn một dòng để xem tiến độ và trao đổi. Các thẻ còn lại hiển thị báo lỗi đã chuyển đến doanh nghiệp, yêu cầu cần trả lời bên dịch vụ, dự toán chờ duyệt và phiếu bàn giao chờ xác nhận. Với máy nhập Excel, mở **Thiết bị và nhận máy** để xác nhận trực tiếp trong danh sách.
- **Customer Site Manager** mở **Chờ xác minh** để xem báo lỗi mới tại cơ sở. Chọn **Chọn thiết bị báo lỗi** để tự báo sự cố cho quản trị viên.
- **Customer User** theo dõi báo lỗi của mình tại **Bàn làm việc** và mở **Xem thiết bị** để xem máy theo cơ sở. Quét QR trên máy bằng camera điện thoại để gửi báo lỗi.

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

## Chọn thiết bị khi tạo yêu cầu hỗ trợ

Customer Admin bấm **Tạo yêu cầu** trong danh sách hoặc **Tạo yêu cầu hỗ trợ** trên Bàn làm việc để mở biểu mẫu ngay trên trang. Đóng bằng nút **×** hoặc phím **Esc** để giữ nguyên trang và bộ lọc. Sau khi gửi thành công, chọn **Xem yêu cầu** trong thông báo để mở hồ sơ.

Tìm nhanh bằng mã tài sản, serial, tên hoặc mã model rồi nhấn Enter. Mở **Bộ lọc** để chọn cơ sở, vị trí lắp đặt, tình trạng bảo hành, hãng, loại thiết bị và model. Chọn cơ sở trước khi chọn vị trí. Khi thu gọn, các tiêu chí đang áp dụng hiện dưới ô tìm kiếm. Bấm **×** trên từng tiêu chí để bỏ, hoặc **Xóa bộ lọc** để tìm lại từ đầu.

Đối chiếu mã tài sản, serial và vị trí rồi bấm vào dòng thiết bị. Danh sách thu gọn để bạn nhập tiêu đề và mô tả. Nếu chọn nhầm, bấm **Đổi thiết bị** để quay lại kết quả với bộ lọc cũ. Nội dung đã soạn vẫn được giữ lại. Khi chuyển một báo lỗi lên nhà cung cấp, hệ thống giữ nguyên thiết bị của báo lỗi.

Ở bước **Nội dung yêu cầu**, chọn một trong hai **Nhu cầu hỗ trợ**. Quy tắc này cũng áp dụng khi chuyển báo lỗi lên nhà cung cấp.

- **Báo sự cố / Sửa chữa** (mặc định) khi máy hỏng, chạy bất thường hoặc chưa rõ nguyên nhân. Ví dụ, điều hòa không làm lạnh. Dù máy còn bảo hành, vẫn chọn mục này. Nhà cung cấp sẽ kiểm tra chính sách bảo hành và nguyên nhân hỏng trước khi xác định chi phí.
- **Bảo trì theo yêu cầu** khi cần vệ sinh, kiểm tra hoặc bảo dưỡng ngoài lịch, ví dụ vệ sinh điều hòa trước mùa hè. Kiểm tra **Lịch bảo trì** để tránh yêu cầu trùng. Gửi yêu cầu không làm thay đổi lịch định kỳ.

Nếu mở bản nháp cũ từng chọn bảo hành hoặc kiểm tra, hãy rà lại lựa chọn mặc định trước khi gửi. Bạn vẫn xem được các yêu cầu cũ theo loại ban đầu.

Trong ô **Mô tả**, nêu triệu chứng và ảnh hưởng đến việc sử dụng máy. Nếu cần, ghi thêm mã lỗi, thời điểm xảy ra hoặc người liên hệ. Các thông tin bổ sung trong bản nháp cũ xuất hiện ngay trong ô này để bạn kiểm tra và chỉnh sửa trước khi gửi.

## Theo dõi yêu cầu chính thức

Khi có mục **Cần trả lời bên dịch vụ**, mở yêu cầu và đọc câu hỏi trong **Trao đổi**. Trả lời bằng bình luận để bên dịch vụ tiếp tục xem xét. Ví dụ, cho biết máy mất nguồn từ lúc nào hoặc bộ phận nào cần vệ sinh. Bạn không cần nhập lại hồ sơ khách hàng hay thông tin thiết bị đã có.

Customer Admin mở **Yêu cầu hỗ trợ** (`/portal/requests`), theo dõi trạng thái, bổ sung thông tin và kiểm tra kết quả đã công bố. Với sửa chữa hoặc bảo hành có phí, đại diện tại chỗ xem và ký hoặc từ chối phương án của kỹ thuật viên. Với yêu cầu khác, chỉ phản hồi báo giá trên portal khi có thao tác tương ứng. Tệp nội bộ và dữ liệu kho không hiển thị cho khách hàng.
