# Hướng dẫn nghiệm thu workbook hậu mãi theo vai trò

Owner: Huy (Asset/Web); tham chiếu ADR 0025, seller-workbook.yaml và
seller-workbook-columns.md. Các nhánh Legacy Model không đổi.

## Demo CSV 50 thiết bị

1. Bật hạ tầng và chạy backend/web. Ứng dụng cần RabbitMQ để thông báo qua chuông đến Tenant Admin. Nếu chưa có tài khoản mẫu, chạy `pnpm demo:seed` trước khi mở backend. [Cách chạy và tài khoản demo](../user-guide/demo-data.md)
2. Đăng nhập **Quản lý dịch vụ** (`service.manager@demo.local`), mã doanh nghiệp demo `MP`. Vai trò này có quyền ghi nhận cả bảo hành và quyết định bảo trì. Trong **Khách hàng & thiết bị → Thiết bị → Nhập lô CSV / XLSX**, chọn [CSV 50 thiết bị](../../outputs/servio-nhap-lo-50-thiet-bi-20261201/SERVIO-50-thiet-bi-mau.csv). Bấm **Kiểm tra danh sách** rồi **Xác nhận 50 dòng hợp lệ**. Nếu đã có hồ sơ, kiểm tra phân loại **Đã có** khi nhập lại cùng dữ liệu.
3. Mở **Khách hàng**, tìm `MAU-KH-01`. Tab **Tổng quan** hiển thị thông tin Công ty Thiết bị An Phát (mẫu) và đại diện theo CSV. Tab **Địa điểm & thiết bị** hiển thị cơ sở **Văn phòng Đà Nẵng**. Mở **Xem vị trí lắp đặt** để xem cây **Tòa nhà A → Tầng 1 → Khu kỹ thuật → Phòng thiết bị**. Lọc danh sách thiết bị trong hồ sơ khách hoặc mở **Thiết bị** và tìm `MAU-TS-0001` để xem máy riêng.
4. Trong **Kết quả nhập lô**, xem số lượng và mở danh sách thiết bị mới, dòng trùng và khách hàng mới. Dòng trùng ghi rõ thiết bị đã có trong hệ thống hay lặp trong tệp. Bấm **Về danh sách thiết bị** và chọn mã máy để xem trạng thái giao, chứng từ và cam kết dịch vụ. Mẫu có 50 máy thuộc 5 khách hàng, 5 cơ sở và 20 vị trí. 45 máy đã giao, 5 máy chờ giao.
5. Đăng nhập bằng **Quản trị doanh nghiệp**. Kiểm tra chuông thông báo **Khách hàng mới cần mời quản trị viên** hoặc mở **Bàn làm việc → Khách cần tài khoản**. Mỗi khách chưa có đại diện hiện một đầu việc, dù có nhiều máy trong file. Mở đầu việc để xem **Người đại diện từ file nhập**. Kiểm tra họ tên, email và điện thoại rồi bấm **Mời và gắn tài khoản**.
6. Muốn kiểm thử nhận thư thật, thay `customerAdminEmail` của một khách bằng hộp thư thử nghiệm do bạn kiểm soát trước khi nhập. Dùng cùng email trên cả 10 dòng của khách đó và kiểm tra SMTP đã cấu hình. Địa chỉ `@example.test` trong mẫu dành cho kiểm thử dữ liệu. Khi Tenant Admin bấm **Mời và gắn tài khoản**, hồ sơ hiện **Chờ kích hoạt**. Sau khi người nhận kích hoạt, kiểm tra lại khách có quản trị viên **Hoạt động** và được gỡ khỏi hàng chờ.

Nếu đã nhập file trước khi cập nhật tính năng này, hàng chờ đọc các hồ sơ đã lưu. Nhập lại cùng dữ liệu để phát sinh thông báo cho khách cần tài khoản. Nhập lại lần nữa giữ một thông báo cho mỗi khách và mỗi Tenant Admin.

## Nhân viên tiếp nhận / Service Manager

1. Mở **Thiết bị**, bấm **Nhập lô CSV / XLSX** rồi tải mẫu CSV hoặc XLSX. Khai báo
   đủ mã Hãng → Loại → Model → Thiết bị và tên của các mục danh mục cần tạo.
2. Giữ mã và số sê-ri dưới dạng Text. Chọn file, bấm **Kiểm tra danh sách**,
   xem danh mục sẽ bổ sung và chẩn đoán theo dòng. Khi xác nhận, hệ thống tạo danh
   mục cần thiết cho các dòng hợp lệ và lưu thiết bị theo dữ liệu bên bán.
3. Nếu mất phản hồi, dùng **Gửi lại đúng lô đã lưu**. Nếu Organization đã ghi nhưng
   Asset chưa ghi thì lookup nối dữ liệu đã tồn tại trước khi tiếp tục. Không tự
   tạo Customer/Equipment khác để né xung đột chủ sở hữu.
4. Với `DELIVERED` và ngày giao hợp lệ, xác nhận lô một lần để ghi nhận giao theo file và lưu bảo hành đã khai. Hệ thống giữ cách giao tại nơi bán hoặc tại cơ sở. Tệp cũ thiếu cột trạng thái được ghi nhận đã giao khi có ngày giao thực tế.
5. Với `PENDING`, để trống ngày giao thực tế. Máy xuất hiện trên bảng Thiết bị với trạng thái **Chờ bên bán giao**. Cam kết bảo trì được lưu để bộ phận bảo trì lập kế hoạch riêng. Quản trị doanh nghiệp xử lý lời mời tài khoản theo từng khách.
6. Với dữ liệu mẫu đã nhập từ trước, nhập lại đúng tệp để cập nhật các hồ sơ nhập còn nguyên bản và đã có ngày giao. Thiết bị đã thay đổi dữ liệu hoặc đã qua quy trình bàn giao riêng cần kiểm tra thông tin hiện có.

## Tenant Admin / chuẩn bị tài khoản qua N4

Tại Bàn làm việc, hàng chờ **Khách cần tài khoản** gom một đầu việc theo khách và
hiển thị số hồ sơ đã tiếp nhận. Dòng CSV hợp lệ tạo việc ngay sau khi nhập.
Notification gửi thông báo trong ứng dụng cho Tenant Admin khi khách chưa có
đại diện đã mời hoặc đã kích hoạt. Bấm thông báo để xem người đại diện đã ghi trong file. Identity sở hữu
mời và kích hoạt tài khoản. Organization sở hữu liên kết tài khoản với khách.
Các nhãn: thiếu người nhận, đã mời/chờ kích hoạt, tài khoản thiếu membership, sẵn sàng.
Lời mời và dữ liệu giao thiết bị là hai đầu việc độc lập. Nếu có lỗi khi gắn tài khoản, kiểm tra lại liên kết ở trang người đại diện của khách hàng.

## Customer Admin / Customer User

Customer Admin vào **Bàn giao**, đọc đúng snapshot đã gửi và số phiên bản, chấp nhận
hoặc từ chối có lý do. Sửa điều khoản sau từ chối cần người bán ghi lý do; gửi lại
lưu một occurrence mới và giữ snapshot cũ. Xác nhận muộn trong hạn phản hồi vẫn giữ
ngày hiệu lực đã cam kết. Hồ sơ hết hạn/hủy/thay thế không thể ký như hồ sơ hiện tại.

Customer User không được ký. Vào **Thiết bị → Báo sự cố**, chỉ thấy máy/yêu cầu thuộc
customer của mình. Service Manager kiểm tra và đánh giá bảo hành theo snapshot của
chính serial. Điều khoản bên bán dạng văn bản yêu cầu người đánh giá ghi căn cứ;
không đoán mã nguyên nhân của Model hoặc tự thay bằng mặc định Model mới.

## Phiếu gửi khách từ các hồ sơ bàn giao cũ

API phiếu của luồng cũ cho phép lọc theo khách hàng và số chứng từ. Phiếu gồm bên giao/nhận, Site,
ngày giao, mã/serial, bảo hành, bảo trì, lịch cố định, chứng từ và hướng dẫn portal.
Nội dung người dùng được escape. File xuất không làm thay đổi trạng thái ký. Phiếu
lịch sử giữ nhãn rejected/terminal tương ứng; không trình bày chúng là lần ký hiện tại.

## Phối hợp owner

Nguyên review N4/Identity/Organization membership, Gateway và shared event catalog.
Khương review SR seller assessment và consumer nhận cam kết hữu hạn; dùng inbox
idempotent và acknowledgement contract trước khi tuyên bố tự động lập lịch. Minh
chỉ nhận stable categoryCode; không thay Inventory trong phạm vi này.
