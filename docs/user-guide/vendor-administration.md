# Quản trị doanh nghiệp sử dụng PBL6

## Platform Admin

Trong hồ sơ từng doanh nghiệp:

- **Thành viên trong doanh nghiệp** chỉ liệt kê tài khoản nội bộ, gồm quản trị viên và nhân viên đã tham gia hoặc đang có lời mời còn hiệu lực. Có tìm theo họ tên/email, lọc vai trò kết hợp trạng thái và phân trang. **Xóa bộ lọc** đặt lại tất cả điều kiện.
- **Khách hàng** liệt kê khách hàng thuộc doanh nghiệp. Bấm tên khách hàng để xem thông tin và danh sách thành viên của khách hàng đó, gồm quản trị viên, nhân viên và lời mời chờ kích hoạt.
- Tài khoản đang mời hiển thị tình trạng gửi email và hạn kích hoạt. Lời mời hết hạn, đã bị vô hiệu hóa hoặc không có liên kết kích hoạt hợp lệ không được liệt kê trong danh sách thành viên doanh nghiệp và khách hàng. Tài khoản đã tham gia vẫn được liệt kê dù liên kết kích hoạt cũ đã hết hạn; ngày kích hoạt hiển thị nếu có. Tài khoản tạm khóa/vô hiệu hóa vẫn có thể tra cứu theo trạng thái.
- Liên kết khách hàng cập nhật sau khi Identity nhận sự kiện membership. Tài khoản Customer User chưa có liên kết được nhận diện theo người mời; nếu đã có liên kết thì dùng liên kết hiện tại.

Các danh sách này chỉ phục vụ tra cứu của Platform Admin. Quy trình mời và quản lý quản trị viên doanh nghiệp giữ trong tab **Quản trị viên**.

1. Tại **Bàn làm việc nền tảng**, chọn **Thêm doanh nghiệp**. Điền mã đăng nhập, tên hiển thị, họ tên và email của quản trị viên đầu tiên. Bấm **Tạo và gửi lời mời** để tạo doanh nghiệp và xếp email kích hoạt vào hàng gửi.
2. Mở tab **Hợp đồng** trong hồ sơ doanh nghiệp. Nút **Tải hợp đồng mẫu** nằm cạnh **Thêm hợp đồng**. Khi thêm, nhập thông tin hai bên, ngày ký, thời hạn và phạm vi. Có thể đính kèm PDF tối đa 2 MiB. Bấm số hợp đồng để mở trang chi tiết, tải PDF, gia hạn hoặc chấm dứt và xem **Lịch sử phiên bản**.
3. Mở **Quản trị viên doanh nghiệp** và mời Tenant Admin bằng email của người được giao quản trị. Nếu danh mục tài khoản đang đồng bộ, làm mới trang và thao tác trên doanh nghiệp đã lưu. Theo dõi gửi email, hạn kích hoạt và gửi lại khi cần.
4. Với quản trị viên đang hoạt động có hộp thư thật, chọn **Cấp lại mật khẩu**. Servio gửi email chứa liên kết và mật khẩu tạm dùng một lần trong 30 phút. Người nhận mở liên kết, nhập mật khẩu tạm trong thư, nhập mật khẩu mới và nhập lại mật khẩu mới. Mật khẩu đổi sau khi lưu thành công. Luồng này dùng cấu hình SMTP và khóa mã hóa thư của Identity.
5. Bấm số đếm trên bàn làm việc để xem doanh nghiệp chờ quản trị viên kích hoạt, hợp đồng sắp hết hạn hoặc lời mời chưa kích hoạt. Bộ lọc sắp hết hạn tính 30 ngày theo giờ Việt Nam.

Chuông **Thông báo** hiển thị tối đa năm nhắc việc gần nhất về hợp đồng sắp hết hạn và lời mời quản trị viên chưa kích hoạt. **Xem tất cả** mở danh sách có bộ lọc và nút **Đánh dấu đã đọc**. Trạng thái đọc được lưu theo tài khoản trên trình duyệt đang dùng.

Với tài khoản còn **Chờ kích hoạt**, chọn **Hủy lời mời** trong tab **Quản trị viên**. Sau khi xác nhận, tài khoản chờ biến mất khỏi danh sách và liên kết trong thư cũ hết hiệu lực. Bạn có thể mời lại cùng email bằng nút **Mời quản trị viên**.

### Vòng đời hợp đồng

Hợp đồng ghi nhận thỏa thuận sử dụng PBL6 giữa đơn vị vận hành nền tảng và doanh nghiệp bán thiết bị. Platform Admin nhập số hợp đồng, người đại diện, ngày ký, ngày hiệu lực, gói và phạm vi dịch vụ. Có thể ghi thêm giới hạn, mức hỗ trợ và đính kèm PDF đã chuẩn bị.

- **Chưa hiệu lực**, **Đang hiệu lực** và **Hết hạn** được tính theo ngày hiệu lực và ngày kết thúc ở giờ Việt Nam. Ngày kết thúc vẫn tính vào thời hạn. **Sắp hết hạn** là nhóm đang hiệu lực và có ngày kết thúc trong 30 ngày tới, tính cả hôm nay.
- **Gia hạn** giữ nguyên số hợp đồng, yêu cầu ngày kết thúc mới muộn hơn và có lý do. **Chấm dứt** ghi lý do và đưa hợp đồng vào trạng thái **Đã chấm dứt**. Cả hai thao tác tạo phiên bản mới. Danh sách hiện phiên bản mới nhất, còn các bản trước và PDF nằm trong **Lịch sử phiên bản**.
- Trạng thái hoạt động của doanh nghiệp được quản lý riêng trong tab **Thông tin**. Ngày hết hạn hợp đồng dùng để theo dõi và nhắc hạn trên bàn làm việc.

## Tenant Admin

1. Tại **Bàn làm việc quản trị doanh nghiệp**, mở **Khách cần tài khoản**. Có thể mở cùng chức năng từ trang chi tiết khách hàng.
2. Chọn người liên hệ hoặc nhập đúng email và họ tên của người có quyền nhận bàn giao. Chọn **Mời và gắn tài khoản**. Nếu đã mời nhưng thao tác gắn bị gián đoạn, dùng **Gắn lại tài khoản** hoặc gửi lại cùng email để tìm lại tài khoản đã có.
3. Tải lại trang tài khoản đại diện để lấy trạng thái mới nhất sau khi khách kích hoạt. Khách có thể phản hồi khi Customer Admin và liên kết với doanh nghiệp khách đều hoạt động. Với lời mời sai địa chỉ, ngừng liên kết/tài khoản sai trong quản trị người dùng rồi mời đúng người.
4. Hai hàng chờ phân bổ mở riêng danh sách yêu cầu và lệnh chưa có chi nhánh. Danh sách nhân viên chưa có chi nhánh cho gán chi nhánh ngay khi mở nhân viên. Từ bàn làm việc có thể vào quản lý kho.
5. Tại **Quản trị doanh nghiệp → Người dùng**, chọn **Thêm nhân viên**. Nhập họ tên, email, chọn vai trò rồi tìm và chọn chi nhánh chính. Nếu tài khoản đã tạo nhưng gán chi nhánh gặp lỗi, thử lại bước gán hoặc mở **Quản lý → Chi nhánh chính** của nhân viên trong danh sách. Với kỹ thuật viên, dùng cùng mục này để tạo hồ sơ kỹ thuật viên trước khi phân công công việc.
6. Mở **Lời mời nhân viên** trên trang **Người dùng** để xem riêng trạng thái gửi email và kích hoạt tài khoản. Chọn **Thu hồi lời mời** để xóa tài khoản còn chờ và vô hiệu hóa liên kết kích hoạt của thư đã gửi.
7. Với nhân viên đang hoạt động trong doanh nghiệp, mở **Quản lý → Mật khẩu → Cấp lại mật khẩu**. Servio gửi liên kết và mật khẩu tạm dùng một lần đến email của nhân viên. Trong 30 phút, nhân viên mở liên kết và nhập mật khẩu tạm, mật khẩu mới và xác nhận mật khẩu mới.

Mỗi địa chỉ email đăng nhập được dùng cho một tài khoản Servio trên toàn hệ thống. Địa chỉ được so sánh không phân biệt chữ hoa và chữ thường. Tại màn hình đăng nhập, chọn **Quên mật khẩu** và nhập email để nhận mã xác nhận qua thư. Mở liên kết trong thư hoặc nhập mã xác nhận ngay trên trang để đặt mật khẩu mới.

### Trạng thái tài khoản

- **Chờ kích hoạt** xuất hiện từ lúc Identity tạo tài khoản. Người nhận cần mở liên kết còn hạn và đặt mật khẩu để chuyển sang **Hoạt động**. Liên kết hết hạn khiến lượt kích hoạt bị từ chối, tài khoản vẫn ở trạng thái **Chờ kích hoạt**.
- **Tạm khóa** là trạng thái Tenant Admin có thể đặt trong mục **Quản lý → Trạng thái** của tài khoản. Hệ thống chặn đăng nhập và thu hồi phiên đăng nhập. Chọn **Mở khóa** để cho phép người dùng đăng nhập lại.
- **Đã vô hiệu hóa** xuất hiện khi hồ sơ tài khoản có trạng thái `DISABLED`. Tài khoản bị chặn đăng nhập. Các thao tác trạng thái trong danh sách người dùng chỉ xử lý chuyển đổi giữa **Hoạt động** và **Tạm khóa**.

## Kịch bản có sẵn sau khi chạy seed

| Đăng nhập | Mở | Tình huống |
|---|---|---|
| `platform.admin@pbl6.local`, để trống mã doanh nghiệp | **Bàn làm việc nền tảng → Doanh nghiệp chờ kích hoạt** | **Thiết bị Thành Đạt** (`TD-TECH`) có hồ sơ đầy đủ và đại diện đang chờ kích hoạt. Mở tab **Quản trị viên** để xem hoặc gửi lại lời mời. |
| Cùng tài khoản Platform Admin | **Hợp đồng sắp hết hạn** | `TD-001` còn 21 ngày ở lần seed đầu, có bản gia hạn và PDF đính kèm. `TD-002`, `TD-003` và `TD-004` nằm trong các bộ lọc chưa hiệu lực, hết hạn và chấm dứt. Minh Phát có thêm hợp đồng `PBL6-DEMO-MP`. |
| `tenant.admin@demo.local`, mã `MP` | **Khách cần tài khoản** | **Vận tải Bình Minh** có máy `MB-BM-01` đang chờ bàn giao và chưa có Customer Admin. Chọn người liên hệ **Phan Ngọc Thảo** để thử mời và gắn tài khoản. |
| Cùng tài khoản Tenant Admin | **Nhân viên chưa gán chi nhánh** hoặc **Yêu cầu cần phân bổ** | Gán chi nhánh cho **Trần Ngọc Hân** hoặc phân bổ yêu cầu kiểm tra độ rung ở **Xưởng lắp ráp Hòa Long**. |
| Cùng tài khoản Tenant Admin | **Người dùng → Lời mời nhân viên** | Xem lời mời đã gửi, đã kích hoạt hoặc hết hiệu lực. Thu hồi lời mời của **Nguyễn Gia Linh** để thử luồng. |

Mật khẩu lấy từ `SEED_DEMO_PASSWORD`. Seed không gửi thư mời hoặc OTP. Để nhận thư khi thao tác trên giao diện, môi trường demo cần cấu hình SMTP và địa chỉ email mà bạn truy cập được. Các hạn hợp đồng, hạn mời và hạn bàn giao được ghi ở lần tạo đầu tiên. Chạy seed lại giữ các mốc này và các thay đổi đã thực hiện.

## Gửi thư kích hoạt qua Gmail

Bạn có thể dùng một Gmail để gửi và nhận thư demo. Ví dụ, từ hộp thư `tenban@gmail.com`, thử mời `tenban+quantri@gmail.com`, `tenban+nhanvien@gmail.com` và `tenban+khachhang@gmail.com`. Cả ba đều về cùng hộp thư. Khi đăng nhập Servio, dùng nguyên địa chỉ đã được mời, bao gồm phần sau dấu `+`. [Cách Gmail xử lý địa chỉ có dấu `+`](https://support.google.com/a/users/answer/9282734#email-variations)

1. Bật Xác minh 2 bước trên Gmail gửi và tạo một **mật khẩu ứng dụng** cho Servio. [Tạo mật khẩu ứng dụng](https://myaccount.google.com/apppasswords)
2. Với bản chạy local, điền cấu hình bên dưới vào `.env` ở thư mục gốc. Dùng cùng địa chỉ Gmail gửi ở `SMTP_USER` và `SMTP_FROM`. Điền mật khẩu ứng dụng vào `SMTP_PASSWORD` liền 16 ký tự, bỏ khoảng trắng phân nhóm. Lưu thông tin này trong `.env` trên máy.

   ```dotenv
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_SECURE=true
   SMTP_USER=tenban@gmail.com
   SMTP_PASSWORD=
   SMTP_FROM="Servio <tenban@gmail.com>"
   IDENTITY_ACTIVATION_URL_BASE="http://localhost:5173/activate#token="
   IDENTITY_ACTIVATION_ENCRYPTION_KEY=
   ```

   Nếu chưa có `IDENTITY_ACTIVATION_ENCRYPTION_KEY`, tạo khóa bằng `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` rồi điền kết quả. Giữ dấu ngoặc kép quanh URL để phần `#token=` được giữ khi đọc `.env`. Nếu người nhận mở thư trên máy khác, thay `http://localhost:5173` bằng địa chỉ web mà họ truy cập được.
3. Khởi động lại backend đang chạy bằng `pnpm dev:backend`. Đăng nhập bằng quản trị viên demo, tạo lời mời bằng email thật và mở thư trên Gmail. Bấm liên kết, đặt mật khẩu Servio rồi dùng mật khẩu vừa đặt để đăng nhập. Tài khoản demo tiếp tục dùng mật khẩu seed.

Nếu chạy `compose.demo.yml`, điền các biến `SMTP_*` vào `.env.demo` và chạy `docker compose --env-file .env.demo -f compose.demo.yml up -d --no-deps identity-service`. Liên kết kích hoạt lấy địa chỉ web từ `DEMO_PUBLIC_URL`. Khi chưa cấu hình Gmail, Docker demo dùng Mailpit. [Hướng dẫn chạy Docker demo](../deployment/m3-demo.md)

[Thiết kế triển khai](../decisions/0028-vendor-administration.md)
