# Cổng khách hàng

Một doanh nghiệp khách hàng có thể có nhiều cơ sở. Cơ sở đặt máy của khách hàng là Customer Site. Chi nhánh phụ trách dịch vụ của nhà cung cấp là Branch.

| Tài khoản | Phạm vi và thao tác |
|---|---|
| **Customer Admin** | Xem thiết bị toàn doanh nghiệp, xác nhận bàn giao, cấp quản lý cơ sở, quản lý thành viên, xử lý báo lỗi và tạo yêu cầu dịch vụ. |
| **Customer Site Manager** | Quản lý nhân viên, vị trí máy và nhận máy tại cơ sở được giao. Gửi và xử lý báo lỗi, tạo yêu cầu hỗ trợ, bổ sung thông tin và theo dõi bảo trì. |
| **Customer User** | Xem máy tại các cơ sở đã được cấp quyền, quét QR để báo lỗi và theo dõi báo lỗi của mình tại cơ sở còn quyền. |

## Menu của Customer Admin

- **Quản lý doanh nghiệp** gồm Thông tin doanh nghiệp, Cơ sở, Nhân sự và Thiết bị. Tìm máy trên toàn doanh nghiệp trong **Thiết bị**, rồi mở hồ sơ máy để xem lịch sử. Để giới hạn theo cơ sở, mở **Cơ sở → Địa điểm & thiết bị** của cơ sở tương ứng.
- **Dịch vụ & bảo trì** mở trang danh sách Báo lỗi nội bộ. Từ đây có thể chuyển sang Yêu cầu hỗ trợ và Lịch bảo trì. Trên bàn làm việc, chọn **Truy cập nhanh → Báo lỗi nội bộ** để mở danh sách trong popup. Trong **Lịch bảo trì**, chọn **Kế hoạch bảo trì**, **Công việc bảo trì** hoặc **Lịch sử**. Khi đổi tab, bộ lọc thiết bị được giữ lại.
- **Tiện ích** gồm Thông báo và Hồ sơ cá nhân.

## Bàn làm việc

Chọn thẻ cơ sở theo tên, mã và địa chỉ trên bàn Quản lý cơ sở của Customer Admin. Chọn thẻ công việc để xem tối đa 5 hồ sơ mỗi trang, hoặc chọn **Xem tất cả** để chuyển đến trang danh sách theo bộ lọc của thẻ. Chọn một báo lỗi để mở chi tiết trong cửa sổ tại chỗ. Dùng dấu **×** hoặc phím **Esc** để đóng và tiếp tục tại màn hình trước đó. Từ danh sách thiết bị, dùng biểu tượng ghim để đổi vị trí hoặc tam giác cảnh báo để báo lỗi. Bấm **Làm mới** để cập nhật số liệu.

Customer Admin chuyển giữa hai bàn ở đầu trang. **Quản trị khách hàng** hiển thị công việc toàn doanh nghiệp và dự toán cần duyệt. Chọn **Quản lý cơ sở** rồi chọn cơ sở để làm việc như Site Manager. Khi Site Manager xác nhận nhận máy, Customer Admin nhận thông báo kèm liên kết tới thiết bị.

Hai bàn quản lý mặc định mở **Báo lỗi cần xử lý**. Bàn Quản lý cơ sở hiển thị bốn thẻ theo cơ sở. Bàn Quản trị khách hàng hiển thị thêm **Dự toán chờ duyệt** và tổng hợp toàn doanh nghiệp.

| Thẻ | Việc cần làm |
|---|---|
| Báo lỗi cần xử lý | Kiểm tra sự cố **Chờ xác minh** hoặc quyết định cách xử lý cho báo lỗi **Chờ xử lý nội bộ**. Chọn **Xem tất cả** để xem cả hai nhóm, rồi lọc riêng từng trạng thái nếu cần. |
| Cần bổ sung thông tin | Mở yêu cầu và trả lời nhà cung cấp. |
| Thiết bị chờ nhận | Đối chiếu số sê-ri và vị trí trước khi xác nhận nhận máy. |
| Yêu cầu đã gửi | Chọn **Tất cả trạng thái** hoặc lọc theo trạng thái như **Đang xử lý**. Số trên thẻ là tổng yêu cầu đã gửi. **Xem tất cả** giữ bộ lọc và phạm vi cơ sở. |
| Dự toán chờ duyệt | Customer Admin xem và phản hồi dự toán của nhà cung cấp. |

Dùng **Chọn thiết bị báo lỗi** hoặc **Tạo yêu cầu hỗ trợ** để báo sự cố mới. Trong **Truy cập nhanh**, chọn **Báo lỗi nội bộ** hoặc **Báo lỗi cơ sở** để xem tiến độ và lịch sử, **Lịch bảo trì** để xem kế hoạch và công việc định kỳ.

Customer User vẫn theo dõi báo lỗi của mình trên bàn làm việc và quét QR trên máy để gửi báo lỗi.

## Đại diện khách hàng và phân công cơ sở

Trong **Địa điểm & thiết bị**, Customer Admin và quản lý cơ sở có thể xem và chỉnh sửa vị trí thuộc phạm vi phụ trách. Vị trí mới được tạo khi nhập file thiết bị. Không thể thêm hoặc xóa trực tiếp trên cổng khách hàng. Chọn **Chỉnh sửa vị trí**, chọn loại và cấp trên phù hợp rồi lưu. Thứ tự là Tòa nhà → Tầng → Khu vực → Phòng, có thể bỏ cấp. Khi nhập lại, dùng mã, tên và đường dẫn đã cập nhật.

1. Service Manager kiểm tra rồi xác nhận file 02. Hệ thống tạo khách hàng, cơ sở, liên hệ và vị trí còn thiếu theo các dòng hợp lệ. Cơ sở mới chưa có người phụ trách riêng.
2. Với khách hàng mới, Tenant Admin dùng tên và email đại diện trong file để mời Customer Admin. Người nhận tự kích hoạt. Với khách đã có Customer Admin, cơ sở mới thuộc phạm vi của tài khoản đó.
3. Tenant Admin phân bổ chi nhánh dịch vụ cho cơ sở. Việc này độc lập với phân công quản lý bên khách hàng.
4. Customer Admin có thể tự quản lý hoặc vào **Quản lý doanh nghiệp → Cơ sở → Chi tiết cơ sở → Gán quản lý** để giao một cơ sở. Khi chưa có quản lý riêng, báo lỗi của thành viên chuyển trực tiếp đến Customer Admin.

Muốn ngừng cơ sở, hãy thu hồi quyền nhân viên. Khi ngừng, phân công quản lý được thu hồi, lịch sử thiết bị được giữ lại.

## Nhận thiết bị

Customer Admin mở **Thiết bị** tại `/portal/equipment`. Site Manager mở **Cơ sở của tôi → Địa điểm & thiết bị**. Lọc **Trạng thái nhận máy → Chờ nhận thiết bị** hoặc mở thẻ **Thiết bị chờ nhận** trên Bàn làm việc. Với máy **Chờ bàn giao**, chọn **Xác nhận đã nhận thiết bị** sau khi nhận máy. Kiểm tra tên, mã thiết bị, số sê-ri, lô tiếp nhận và địa điểm trong hộp thoại, rồi chọn **Xác nhận đã nhận**. Có thể lọc danh sách theo mã lô chính xác. Máy cũ không có mã lô trong hồ sơ hiển thị **Chưa ghi nhận lô**. Ngày bấm xác nhận theo giờ Việt Nam là ngày bàn giao thực tế. Nếu thông tin sai, hủy thao tác và liên hệ nhà cung cấp.

Máy đã giao và nhập thành công không cần xác nhận lại. Nếu nhà cung cấp gửi phiếu riêng, mở **Bàn giao thiết bị** để xem và phản hồi phiếu. [Phân biệt các trường hợp bàn giao](equipment-delivery-methods.md).

## Cấp quyền báo lỗi

1. Customer Admin chọn **Nhân sự → Gán quản lý**, chọn cơ sở và nhập họ tên, email tài khoản mới. Nếu đã có quản lý, kiểm tra tên và email người cũ rồi xác nhận thay. Cũng có thể chọn **Quản lý → Mời và thay quản lý** trên dòng người cũ hoặc **Xem phân công → Mời và thay quản lý** trong chi tiết cơ sở. Tab **Nhân viên** dành cho thao tác **Mời nhân viên**. Khi gán thành công, người cũ mất quyền và rời danh sách cơ sở ngay, dù người mới chưa kích hoạt qua email. Không thể gỡ riêng quản lý khỏi cơ sở đang hoạt động. Khi thay người, tài khoản cũ vẫn giữ vai trò Quản lý cơ sở và có thể được gán lại sau. Khóa tài khoản chỉ chặn đăng nhập và kết thúc phiên, phân công hiện tại vẫn được giữ. Nếu tạo lời mời thất bại, phân công cũ được giữ nguyên. Nếu đã tạo lời mời nhưng chưa gán được, chọn **Thử gán lại**.
2. Customer Admin mở **Quản lý doanh nghiệp → Nhân sự** để xem toàn doanh nghiệp hoặc lọc theo cơ sở. Site Manager mở **Nhân sự** để xem riêng cơ sở được giao. Quản lý đứng đầu danh sách của từng cơ sở.
3. Chọn **Mời nhân viên**. Customer Admin chọn cơ sở, còn Site Manager chỉ mời tại cơ sở của mình. Với tài khoản mới, nhập họ tên và email. Nhân viên kích hoạt bằng liên kết trong thư mời. Với nhân viên đã có tài khoản hoạt động trong doanh nghiệp, chọn **Đã có tài khoản trong doanh nghiệp** và nhập email để thêm trực tiếp.
4. Chọn **Quản lý → Gỡ khỏi cơ sở** khi nhân viên chuyển đi. Một nhân viên có thể thuộc nhiều cơ sở. Quyền được cấp riêng cho từng cơ sở. Sau khi thu hồi, quét lại QR không tự cấp quyền.

## Quét QR và báo lỗi

1. Dùng camera điện thoại mở đường dẫn trên tem. Chọn đăng nhập để báo lỗi cho quản lý cơ sở. Nếu trang công khai có biểu mẫu liên hệ, biểu mẫu đó chỉ gửi thông tin cho nhà cung cấp.
2. Khi chưa có quyền, liên hệ Customer Admin để được mời hoặc cấp quyền tại cơ sở. Kích hoạt tài khoản qua email nếu được mời, sau đó đăng nhập và quét lại tem.
3. Đối chiếu máy và serial. Nhập sự cố, mô tả, đính kèm tối đa 3 ảnh PNG hoặc JPEG, mỗi ảnh tối đa 5 MiB. Chọn nút gửi báo lỗi cho quản lý cơ sở hoặc quản trị khách hàng.
4. Theo dõi tại **Báo lỗi của tôi** (`/portal/issues`). Nếu đã có báo lỗi đang mở của bạn cho máy đó, theo dõi mã cũ. Giới hạn 3 lần gửi thành công trong 60 giây cho mỗi thành viên.

## Xử lý báo lỗi

Site Manager mở **Báo lỗi cơ sở** hoặc Customer Admin mở **Báo lỗi nội bộ**. Kiểm tra thông tin rồi chọn cách xử lý.

| Kết quả | Bước tiếp theo |
|---|---|
| Từ chối báo lỗi | Nhân viên xem lý do. Không tạo yêu cầu dịch vụ. |
| Đã xử lý nội bộ | Kết thúc tại cơ sở. Không tạo yêu cầu dịch vụ. |
| Chuyển nhà cung cấp | Chọn nhu cầu sửa chữa hoặc bảo trì, kiểm tra nội dung và xác nhận gửi. Hệ thống liên kết yêu cầu với báo lỗi. |

Cả ba vai trò có thể báo lỗi. Site Manager và Customer Admin được gửi thẳng cho nhà cung cấp khi cần, không phải chuyển cấp. Customer User theo dõi báo lỗi của mình.

## Chọn thiết bị khi tạo yêu cầu hỗ trợ

Customer Admin hoặc Site Manager bấm **Tạo yêu cầu** trong danh sách hoặc **Tạo yêu cầu hỗ trợ** trên Bàn làm việc để mở biểu mẫu ngay trên trang. Đóng bằng nút **×** hoặc phím **Esc** để giữ nguyên trang và bộ lọc. Sau khi gửi thành công, chọn **Xem yêu cầu** trong thông báo để mở hồ sơ.

Tìm nhanh bằng mã tài sản, serial, tên hoặc mã model rồi nhấn Enter. Mở **Bộ lọc** để chọn cơ sở, vị trí lắp đặt, tình trạng bảo hành, hãng, loại thiết bị và model. Chọn cơ sở trước khi chọn vị trí. Khi thu gọn, các tiêu chí đang áp dụng hiện dưới ô tìm kiếm. Bấm **×** trên từng tiêu chí để bỏ, hoặc **Xóa bộ lọc** để tìm lại từ đầu.

Đối chiếu mã tài sản, serial và vị trí rồi bấm vào dòng thiết bị. Danh sách thu gọn để bạn nhập tiêu đề và mô tả. Nếu chọn nhầm, bấm **Đổi thiết bị** để quay lại kết quả với bộ lọc cũ. Nội dung đã soạn vẫn được giữ lại. Khi chuyển một báo lỗi lên nhà cung cấp, hệ thống giữ nguyên thiết bị của báo lỗi.

Ở bước **Nội dung yêu cầu**, chọn một trong hai **Nhu cầu hỗ trợ**. Quy tắc này cũng áp dụng khi chuyển báo lỗi lên nhà cung cấp.

- **Báo sự cố / Sửa chữa** (mặc định) khi máy hỏng, chạy bất thường hoặc chưa rõ nguyên nhân. Ví dụ, điều hòa không làm lạnh. Dù máy còn bảo hành, vẫn chọn mục này. Nhà cung cấp sẽ kiểm tra chính sách bảo hành và nguyên nhân hỏng trước khi xác định chi phí.
- **Bảo trì theo yêu cầu** khi cần vệ sinh, kiểm tra hoặc bảo dưỡng ngoài lịch, ví dụ vệ sinh điều hòa trước mùa hè. Kiểm tra **Lịch bảo trì** để tránh yêu cầu trùng. Gửi yêu cầu không làm thay đổi lịch định kỳ.

Nếu mở bản nháp cũ từng chọn bảo hành hoặc kiểm tra, hãy rà lại lựa chọn mặc định trước khi gửi. Bạn vẫn xem được các yêu cầu cũ theo loại ban đầu.

Trong ô **Mô tả**, nêu triệu chứng và ảnh hưởng đến việc sử dụng máy. Nếu cần, ghi thêm mã lỗi, thời điểm xảy ra hoặc người liên hệ. Các thông tin bổ sung trong bản nháp cũ xuất hiện ngay trong ô này để bạn kiểm tra và chỉnh sửa trước khi gửi.

## Theo dõi yêu cầu chính thức

Chỉ phía khách hàng có thể hủy yêu cầu dịch vụ. Khi hồ sơ có nút **Hủy yêu cầu**, khách hàng có thể hủy ở trạng thái Mới, Chờ bổ sung, Chờ khách hàng duyệt hoặc Từ chối báo giá. Nhà cung cấp có thể từ chối tiếp nhận và phải nêu lý do. Khi nhà cung cấp hủy lệnh công việc, yêu cầu dịch vụ vẫn được giữ để điều phối lại.

Khi có mục **Cần bổ sung thông tin**, mở yêu cầu và chọn **Trả lời ngay**. Trong phần **Thông tin bổ sung**, trả lời những câu bạn biết rồi chọn **Gửi thông tin bổ sung**. Ví dụ, bạn có thể gửi mã lỗi trước và để trống thời điểm xảy ra lỗi. Bạn có thể cập nhật thêm trong lúc nhà cung cấp xem xét.

Chọn **Thêm ảnh** ngay dưới câu hỏi để gửi ảnh, kèm chữ nếu cần. Mỗi mục nhận tối đa 3 ảnh JPG hoặc PNG, mỗi ảnh tối đa 5 MiB. Bấm vào ảnh để xem lớn hoặc bấm dấu × để bỏ ảnh trước khi gửi. Ảnh đã gửi được giữ lại khi bạn cập nhật câu trả lời.

**Tệp kết quả dịch vụ** chỉ xuất hiện khi nhà cung cấp đã công bố tệp để tải xuống.

Nhà cung cấp sẽ xác nhận khi đã đủ thông tin để tiếp tục xử lý. Tin nhắn trong **Trao đổi** không thay đổi trạng thái hồ sơ.

Khi nhà cung cấp gửi phản hồi trong **Trao đổi**, Customer Admin và quản lý cơ sở đặt máy nhận thông báo trên biểu tượng chuông. Chọn thông báo để mở yêu cầu. Nhập nội dung rồi chọn **Gửi phản hồi** để báo cho phía nhà cung cấp. Ghi chú nội bộ của nhà cung cấp không xuất hiện trong trao đổi hay thông báo của khách hàng.

Customer Admin hoặc Site Manager mở **Yêu cầu hỗ trợ** (`/portal/requests`), theo dõi trạng thái, bổ sung thông tin và kiểm tra kết quả đã công bố. Với sửa chữa hoặc bảo hành có phí, đại diện tại chỗ xem và ký hoặc từ chối phương án của kỹ thuật viên. Chỉ Customer Admin phản hồi dự toán trên portal. Tệp nội bộ và dữ liệu kho không hiển thị cho khách hàng.
