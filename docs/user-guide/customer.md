# Cổng khách hàng

Một doanh nghiệp khách hàng có thể có nhiều chi nhánh. Giao diện gọi Customer Site là chi nhánh để đồng bộ cách gọi với phía Tenant. Chi nhánh phụ trách dịch vụ của nhà cung cấp vẫn là Branch trong dữ liệu hệ thống.

| Tài khoản | Phạm vi và thao tác |
|---|---|
| **Customer Admin** | Xem thiết bị toàn doanh nghiệp, xác nhận bàn giao, gán quản lý chi nhánh, xử lý báo lỗi và tạo yêu cầu dịch vụ. |
| **Customer Site Manager** | Quản lý vị trí máy và nhận máy tại chi nhánh được giao. Gửi và xử lý báo lỗi, tạo yêu cầu hỗ trợ, bổ sung thông tin và theo dõi bảo trì. |

Người phát hiện sự cố không cần tài khoản khách hàng. Họ quét mã QR công khai trên thiết bị và gửi biểu mẫu liên hệ. Customer Admin hoặc Customer Site Manager tiếp nhận, xác minh rồi mới tạo yêu cầu dịch vụ chính thức.

## Menu của Customer Admin

- **Quản lý doanh nghiệp** gồm Thông tin doanh nghiệp, Chi nhánh và Thiết bị. Gán quản lý được thực hiện trong **Chi nhánh → Chi tiết chi nhánh**. Tìm máy trên toàn doanh nghiệp trong **Thiết bị**, rồi mở hồ sơ máy để xem lịch sử.
- **Dịch vụ & bảo trì** mở trang danh sách Báo lỗi nội bộ. Từ đây có thể chuyển sang Yêu cầu hỗ trợ và Lịch bảo trì. Trên bàn làm việc, chọn **Truy cập nhanh → Báo lỗi nội bộ** để mở danh sách trong popup. Trong **Lịch bảo trì**, chọn **Kế hoạch bảo trì** hoặc **Lịch sử**. Mở một kế hoạch để xem bảng **Các kỳ bảo trì**. Chọn **Chi tiết** ở kỳ đã tạo công việc để xem nội dung thực hiện, kết quả nếu có và lịch sử của kỳ ngay trong cửa sổ. Khi đổi tab, bộ lọc thiết bị được giữ lại.
- **Tiện ích** gồm Thông báo và Hồ sơ cá nhân.

## Bàn làm việc

Chọn thẻ chi nhánh theo tên, mã và địa chỉ trên bàn Quản lý chi nhánh của Customer Admin. Chọn thẻ công việc để xem tối đa 5 hồ sơ mỗi trang, hoặc chọn **Xem tất cả** để chuyển đến trang danh sách theo bộ lọc của thẻ. Chọn một báo lỗi để mở chi tiết trong cửa sổ tại chỗ. Dùng dấu **×** hoặc phím **Esc** để đóng và tiếp tục tại màn hình trước đó. Từ danh sách thiết bị, dùng biểu tượng ghim để đổi vị trí hoặc tam giác cảnh báo để báo lỗi. Bấm **Làm mới** để cập nhật số liệu.

Customer Admin chuyển giữa hai bàn ở đầu trang. **Quản trị khách hàng** hiển thị công việc toàn doanh nghiệp và dự toán cần duyệt. Chọn **Quản lý chi nhánh** rồi chọn chi nhánh để làm việc như Site Manager. Khi Site Manager xác nhận nhận máy, Customer Admin nhận thông báo kèm liên kết tới thiết bị.

Hai bàn quản lý mặc định mở **Báo lỗi cần xử lý**. Bàn Quản lý chi nhánh hiển thị bốn thẻ theo chi nhánh. Bàn Quản trị khách hàng hiển thị thêm **Dự toán chờ duyệt** và tổng hợp toàn doanh nghiệp.

| Thẻ | Việc cần làm |
|---|---|
| Báo lỗi cần xử lý | Kiểm tra sự cố **Chờ xác minh** hoặc quyết định cách xử lý cho báo lỗi **Chờ xử lý nội bộ**. Chọn **Xem tất cả** để xem cả hai nhóm, rồi lọc riêng từng trạng thái nếu cần. |
| Cần bổ sung thông tin | Mở yêu cầu và trả lời nhà cung cấp. |
| Thiết bị chờ nhận | Đối chiếu số sê-ri và vị trí trước khi xác nhận nhận máy. |
| Yêu cầu đã gửi | Chọn **Tất cả trạng thái** hoặc lọc theo trạng thái như **Đang xử lý**. Số trên thẻ là tổng yêu cầu đã gửi. **Xem tất cả** giữ bộ lọc và phạm vi chi nhánh. |
| Dự toán chờ duyệt | Customer Admin xem và phản hồi dự toán của nhà cung cấp. |

Customer Admin và Quản lý chi nhánh chọn **Tạo yêu cầu hỗ trợ**, sau đó chọn thiết bị ngay trong biểu mẫu. Trong **Truy cập nhanh**, chọn **Báo lỗi nội bộ** hoặc **Báo lỗi chi nhánh** để xem tiến độ và lịch sử, **Lịch bảo trì** để xem kế hoạch và công việc định kỳ.

## Đại diện khách hàng và phân công chi nhánh

Trong **Địa điểm & thiết bị**, Customer Admin và quản lý chi nhánh có thể xem và chỉnh sửa vị trí thuộc phạm vi phụ trách. Vị trí mới được tạo khi nhập file thiết bị. Không thể thêm hoặc xóa trực tiếp trên cổng khách hàng. Chọn **Chỉnh sửa vị trí**, chọn loại và cấp trên phù hợp rồi lưu. Thứ tự là Tòa nhà → Tầng → Khu vực → Phòng, có thể bỏ cấp. Khi nhập lại, dùng mã, tên và đường dẫn đã cập nhật.

1. Service Manager kiểm tra rồi xác nhận file 02. Hệ thống tạo khách hàng, chi nhánh, liên hệ và vị trí còn thiếu theo các dòng hợp lệ. Chi nhánh mới chưa có người phụ trách riêng.
2. Với khách hàng mới, Tenant Admin dùng tên và email đại diện trong file để mời Customer Admin. Người nhận tự kích hoạt. Với khách đã có Customer Admin, chi nhánh mới thuộc phạm vi của tài khoản đó.
3. Tenant Admin phân bổ chi nhánh dịch vụ cho từng chi nhánh khách hàng. Việc này độc lập với phân công quản lý bên khách hàng.
4. Customer Admin có thể tự quản lý hoặc vào **Quản lý doanh nghiệp → Chi nhánh → Chi tiết chi nhánh → Gán quản lý** để giao một chi nhánh. Khi chưa có quản lý riêng, báo lỗi của thành viên chuyển trực tiếp đến Customer Admin.

Muốn ngừng chi nhánh, hãy thu hồi quyền nhân viên. Khi ngừng, phân công quản lý được thu hồi, lịch sử thiết bị được giữ lại.

## Nhận thiết bị

Customer Admin mở **Thiết bị** tại `/portal/equipment`. Site Manager mở **Chi nhánh của tôi → Địa điểm & thiết bị**. Lọc **Trạng thái nhận máy → Chờ nhận thiết bị** hoặc mở thẻ **Thiết bị chờ nhận** trên Bàn làm việc. Với máy **Chờ bàn giao**, chọn **Xác nhận đã nhận thiết bị** sau khi nhận máy. Kiểm tra tên, mã thiết bị, số sê-ri, lô tiếp nhận và địa điểm trong hộp thoại, rồi chọn **Xác nhận đã nhận**. Có thể lọc danh sách theo mã lô chính xác. Máy cũ không có mã lô trong hồ sơ hiển thị **Chưa ghi nhận lô**. Ngày bấm xác nhận theo giờ Việt Nam là ngày bàn giao thực tế. Nếu thông tin sai, hủy thao tác và liên hệ nhà cung cấp.

Máy đã giao và nhập thành công không cần xác nhận lại. Nếu nhà cung cấp gửi phiếu riêng, mở **Bàn giao thiết bị** để xem và phản hồi phiếu. [Phân biệt các trường hợp bàn giao](equipment-delivery-methods.md).

## Cấp quyền báo lỗi

1. Customer Admin mở **Quản lý doanh nghiệp → Chi nhánh**, chọn chi tiết chi nhánh rồi chọn **Gán quản lý**. Nếu đã có quản lý, kiểm tra tên và email người cũ rồi xác nhận thay. Khi gán thành công, người cũ mất quyền tại chi nhánh ngay, dù người mới chưa kích hoạt qua email. Không thể gỡ riêng quản lý khỏi chi nhánh đang hoạt động. Khi thay người, tài khoản cũ vẫn giữ vai trò Quản lý chi nhánh và có thể được gán lại sau. Nếu tạo lời mời thất bại, phân công cũ được giữ nguyên.
2. Customer Admin và Site Manager xem thông tin quản lý ngay trong chi tiết chi nhánh. Không còn tab Nhân sự riêng, mọi thao tác gán quản lý thực hiện tại từng chi nhánh.
3. Người phát hiện sự cố không được mời vào hệ thống chỉ để báo lỗi. Hướng dẫn họ quét mã QR trên thiết bị. Không còn thao tác thêm thành viên báo lỗi theo chi nhánh.

## Quét QR và báo lỗi

1. Dùng camera điện thoại mở đường dẫn trên tem. Không cần đăng nhập.
2. Đối chiếu tên model và tình trạng bảo hành được hiển thị. Nhập họ tên, số điện thoại, mô tả tối thiểu 10 ký tự và đồng ý cung cấp thông tin liên hệ.
3. Biểu mẫu có hiệu lực 15 phút và chỉ nhận một lần gửi cho mỗi mã biểu mẫu. Hệ thống giới hạn 30 lần đọc và 5 lần gửi mỗi phút cho cùng QR và địa chỉ mạng. Một mô tả trùng với báo lỗi đang mở của cùng thiết bị cũng bị từ chối.
4. Biểu mẫu QR chỉ tạo báo lỗi chờ xác minh. Customer Admin hoặc Customer Site Manager mở **Báo lỗi QR chờ xác minh**, kiểm tra thông tin rồi từ chối, đóng nội bộ hoặc tạo yêu cầu dịch vụ. Ảnh hiện trường và tệp được bổ sung sau khi xác minh trong luồng nghiệp vụ có tài khoản.

## Xử lý báo lỗi

Site Manager mở **Báo lỗi chi nhánh** hoặc Customer Admin mở **Báo lỗi nội bộ**. Kiểm tra thông tin rồi chọn cách xử lý.

| Kết quả | Bước tiếp theo |
|---|---|
| Từ chối báo lỗi | Nhân viên xem lý do. Không tạo yêu cầu dịch vụ. |
| Đã xử lý nội bộ | Kết thúc tại chi nhánh. Không tạo yêu cầu dịch vụ. |
| Chuyển nhà cung cấp | Chọn nhu cầu sửa chữa hoặc bảo trì, kiểm tra nội dung và xác nhận gửi. Hệ thống liên kết yêu cầu với báo lỗi. |

Customer Admin và Customer Site Manager có thể xử lý báo lỗi. Hai vai trò này được gửi thẳng cho nhà cung cấp khi cần, không có bước chuyển cấp.

## Chọn thiết bị khi tạo yêu cầu hỗ trợ

Customer Admin hoặc Site Manager bấm **Tạo yêu cầu** trong danh sách hoặc **Tạo yêu cầu hỗ trợ** trên Bàn làm việc để mở biểu mẫu ngay trên trang. Đóng bằng nút **×** hoặc phím **Esc** để giữ nguyên trang và bộ lọc. Sau khi gửi thành công, chọn **Xem yêu cầu** trong thông báo để mở hồ sơ.

Tìm nhanh bằng mã tài sản, serial, tên hoặc mã model rồi nhấn Enter. Mở **Bộ lọc** để chọn chi nhánh, vị trí lắp đặt, tình trạng bảo hành, hãng, loại thiết bị và model. Chọn chi nhánh trước khi chọn vị trí. Khi thu gọn, các tiêu chí đang áp dụng hiện dưới ô tìm kiếm. Bấm **×** trên từng tiêu chí để bỏ, hoặc **Xóa bộ lọc** để tìm lại từ đầu.

Đối chiếu mã tài sản, serial và vị trí rồi bấm vào dòng thiết bị. Danh sách thu gọn để bạn nhập tiêu đề và mô tả. Nếu chọn nhầm, bấm **Đổi thiết bị** để quay lại kết quả với bộ lọc cũ. Nội dung đã soạn vẫn được giữ lại. Khi chuyển một báo lỗi lên nhà cung cấp, hệ thống giữ nguyên thiết bị của báo lỗi.

Ở bước **Báo sự cố / Sửa chữa**, nhập tiêu đề và chọn mức ảnh hưởng khi máy hỏng, chạy bất thường hoặc chưa rõ nguyên nhân. Dù máy còn bảo hành, vẫn gửi theo luồng này. Nhà cung cấp sẽ kiểm tra chính sách bảo hành và nguyên nhân hỏng trước khi xác định chi phí. Bảo trì được thực hiện theo **Kế hoạch bảo trì** và các **Kỳ bảo trì**, không tạo yêu cầu hỗ trợ riêng.

Trong ô **Mô tả**, nêu triệu chứng và ảnh hưởng đến việc sử dụng máy. Nếu cần, ghi thêm mã lỗi, thời điểm xảy ra hoặc người liên hệ. Các thông tin bổ sung trong bản nháp cũ xuất hiện ngay trong ô này để bạn kiểm tra và chỉnh sửa trước khi gửi.

## Theo dõi yêu cầu chính thức

Chỉ phía khách hàng có thể hủy yêu cầu dịch vụ. Khi hồ sơ có nút **Hủy yêu cầu**, khách hàng có thể hủy ở trạng thái Mới, Chờ bổ sung, Chờ khách hàng duyệt hoặc Từ chối báo giá. Nhà cung cấp có thể từ chối tiếp nhận và phải nêu lý do. Khi nhà cung cấp hủy lệnh công việc, yêu cầu dịch vụ vẫn được giữ để điều phối lại.

Khi có mục **Cần bổ sung thông tin**, mở yêu cầu và chọn **Trả lời ngay**. Trong phần **Thông tin bổ sung**, trả lời những câu bạn biết rồi chọn **Gửi thông tin bổ sung**. Ví dụ, bạn có thể gửi mã lỗi trước và để trống thời điểm xảy ra lỗi. Bạn có thể cập nhật thêm trong lúc nhà cung cấp xem xét.

Chọn **Thêm ảnh** ngay dưới câu hỏi để gửi ảnh, kèm chữ nếu cần. Mỗi mục nhận tối đa 3 ảnh JPG hoặc PNG, mỗi ảnh tối đa 5 MiB. Bấm vào ảnh để xem lớn hoặc bấm dấu × để bỏ ảnh trước khi gửi. Ảnh đã gửi được giữ lại khi bạn cập nhật câu trả lời.

**Tệp kết quả dịch vụ** chỉ xuất hiện khi nhà cung cấp đã công bố tệp để tải xuống.

Nhà cung cấp sẽ xác nhận khi đã đủ thông tin để tiếp tục xử lý. Tin nhắn trong **Trao đổi** không thay đổi trạng thái hồ sơ.

Khi nhà cung cấp gửi phản hồi trong **Trao đổi**, Customer Admin và quản lý chi nhánh đặt máy nhận thông báo trên biểu tượng chuông. Chọn thông báo để mở yêu cầu. Nhập nội dung rồi chọn **Gửi phản hồi** để báo cho phía nhà cung cấp. Ghi chú nội bộ của nhà cung cấp không xuất hiện trong trao đổi hay thông báo của khách hàng.

Customer Admin hoặc Site Manager mở **Yêu cầu hỗ trợ** (`/portal/requests`), theo dõi trạng thái, bổ sung thông tin và kiểm tra kết quả đã công bố. Với sửa chữa hoặc bảo hành có phí, đại diện tại chỗ xem và ký hoặc từ chối phương án của kỹ thuật viên. Chỉ Customer Admin phản hồi dự toán trên portal. Tệp nội bộ và dữ liệu kho không hiển thị cho khách hàng.

## Xem ảnh hiện trường

Mở yêu cầu dịch vụ để xem **Tệp kết quả dịch vụ**. Với bảo trì định kỳ, vào **Lịch bảo trì → Kế hoạch bảo trì → Các kỳ bảo trì → Chi tiết**. Mục **Ảnh và tệp được chia sẻ** chỉ xuất hiện khi có tệp dành cho khách hàng. Chọn **Xem ảnh** để mở ảnh tại chỗ hoặc **Tải xuống** để lưu tệp.
