# Quản trị doanh nghiệp sử dụng PBL6

## Platform Admin

Đăng nhập tại **/platform/login** bằng email và mật khẩu quản trị nền tảng. Không nhập mã doanh nghiệp và không có ô chọn loại tài khoản. Sau khi đăng nhập, trang tổng quan nằm ở **/admin/dashboard**. Đăng xuất hoặc hết phiên sẽ quay về đúng cửa đăng nhập quản trị.

Giao diện quản trị dùng cùng tông cam đất và nền trung tính với khu vực nghiệp vụ. Trang đăng nhập là một form gọn ở giữa, không có nội dung giới thiệu nền tảng. Trong hồ sơ đăng ký, hai xác nhận trước khi phê duyệt được trình bày theo hàng ngang: ô chọn và nội dung cùng dòng; vẫn phải xác nhận đủ trước khi phê duyệt.

Nhân viên và khách hàng của doanh nghiệp tiếp tục dùng **/login**, nhập email và mật khẩu. Hai khu vực giữ phiên độc lập: có thể mở đồng thời, đăng xuất bên này không đăng xuất bên kia. Khi mở liên kết của khu vực khác trong cùng tab, trang tải lại để khôi phục đúng phiên.

Trong hồ sơ từng doanh nghiệp:

- **Tổng quan / Mức sử dụng** chỉ hiển thị thuê bao và số đếm thiết bị, tài khoản nội bộ, chi nhánh. Platform Admin không có tab tra cứu khách hàng/nhân viên/serial xuyên tenant.
- **Thông tin** hiển thị hồ sơ doanh nghiệp, mã doanh nghiệp và ngày tham gia theo giờ Việt Nam. Đổi trạng thái cần lý do; không tự khóa tenant khi hết hợp đồng/vượt quota.
- Tài khoản đang mời hiển thị tình trạng gửi email và hạn kích hoạt. Lời mời hết hạn, đã bị vô hiệu hóa hoặc không có liên kết kích hoạt hợp lệ không được liệt kê trong danh sách thành viên doanh nghiệp và khách hàng. Tài khoản đã tham gia vẫn được liệt kê dù liên kết kích hoạt cũ đã hết hạn; ngày kích hoạt hiển thị nếu có. Tài khoản tạm khóa/vô hiệu hóa vẫn có thể tra cứu theo trạng thái.
- Liên kết khách hàng cập nhật sau khi Identity nhận sự kiện membership. Tài khoản Customer User chưa có liên kết được nhận diện theo người mời; nếu đã có liên kết thì dùng liên kết hiện tại.

Quy trình mời và quản lý TenantAdmin giữ trong tab **Quản trị viên** và trang tập trung `/admin/tenant-admins`. **Lịch sử quản trị** ghi từ khi triển khai V3, không bao gồm lịch sử cũ chưa từng được lưu.

1. Tại **Bàn làm việc nền tảng**, chọn **Thêm doanh nghiệp**. Điền mã doanh nghiệp, tên hiển thị, họ tên và email của quản trị viên đầu tiên. Bấm **Tạo và gửi lời mời** để tạo doanh nghiệp và xếp email kích hoạt vào hàng gửi.
2. Mở tab **Hợp đồng** trong hồ sơ doanh nghiệp. Nút **Tải hợp đồng mẫu** nằm cạnh **Thêm hợp đồng**. Khi thêm, nhập thông tin hai bên, ngày ký, thời hạn và phạm vi. Có thể đính kèm PDF tối đa 2 MiB. Bấm số hợp đồng để mở trang chi tiết, tải PDF, gia hạn hoặc chấm dứt và xem **Lịch sử phiên bản**.
3. Mở **Quản trị viên doanh nghiệp** và mời Tenant Admin bằng email của người được giao quản trị. Nếu danh mục tài khoản đang đồng bộ, làm mới trang và thao tác trên doanh nghiệp đã lưu. Theo dõi gửi email, hạn kích hoạt và gửi lại khi cần.
4. Với quản trị viên đang hoạt động có hộp thư thật, chọn **Cấp lại mật khẩu**. Servio gửi email chứa liên kết và mật khẩu tạm dùng một lần trong 30 phút. Người nhận mở liên kết, nhập mật khẩu tạm trong thư, nhập mật khẩu mới và nhập lại mật khẩu mới. Mật khẩu đổi sau khi lưu thành công. Luồng này dùng cấu hình SMTP và khóa mã hóa thư của Identity.
5. Bấm số đếm trên bàn làm việc để xem doanh nghiệp chờ quản trị viên kích hoạt, hợp đồng sắp hết hạn hoặc lời mời chưa kích hoạt. Bộ lọc sắp hết hạn tính 30 ngày theo giờ Việt Nam.

Chuông **Thông báo** hiển thị nhắc việc hợp đồng cần gia hạn/đã hết hạn, quota gần/đạt/vượt giới hạn và lời mời chưa kích hoạt. **Xem tất cả** mở danh sách có bộ lọc và nút **Đánh dấu đã đọc**. Nguồn nhắc việc được cache tối đa 60 giây, mutation làm mất hiệu lực cache. Trạng thái đọc được lưu theo tài khoản trên trình duyệt đang dùng; không đồng bộ trình duyệt và không phải audit.

### Thuê bao Servio (V3)

1. Mở **Quản lý kinh doanh → Gói thuê bao**. Tạo hoặc sửa giá niêm yết/tháng và quota. Ngừng cung cấp chỉ chặn chọn gói cho thỏa thuận mới/gia hạn, không sửa kỳ đã ký. Giá Basic/Standard/Premium trong demo chỉ để minh họa.
2. Mở hồ sơ doanh nghiệp → **Hợp đồng → Thêm hợp đồng**. Chọn gói đang cung cấp, đơn giá tháng thỏa thuận, số tháng, phần trăm chiết khấu, ngày bắt đầu kỳ. Ngày cuối kỳ tự tính theo tháng lịch. Server tính giá trị kỳ; đây không phải tiền đã thu. Có thể tải PDF như trước.
3. Ký gia hạn sớm tạo revision pháp lý mới, nhưng **Tổng quan** vẫn hiển thị kỳ đang hưởng. Kỳ mới quyết định quota/MRR từ 00:00 giờ VN ngày bắt đầu. Không dùng chuỗi gói legacy làm nguồn thương mại.
4. Hợp đồng cũ thiếu giá/quota hiển thị chưa xác định. Chỉ bấm **Xác nhận điều khoản legacy** sau khi đối chiếu thỏa thuận gốc, nhập đúng ngày pháp lý và căn cứ. Kỳ không khớp số tháng lịch bị từ chối thay vì sửa ngày cũ. Nếu có kỳ non-primary hợp lệ, dùng **Xác nhận kỳ chính** trong Tổng quan sau khi xác minh; hệ thống từ chối overlap.
5. **Mức sử dụng** cho tìm doanh nghiệp, lọc gói và mức quota trên toàn tập. Tài khoản nội bộ tách hoạt động/lời mời còn hiệu lực/tạm khóa. Nguồn không đọc được hiển thị chưa biết; vượt quota chỉ cảnh báo. Thanh progress tối đa 100% nhưng nhãn vẫn hiển thị phần vượt.
6. **Nhật ký quản trị** hợp nhất Organization và Identity. Có bộ lọc doanh nghiệp, actor, hành động, khoảng ngày và phân trang cursor Trước/Sau. Khi nguồn lỗi, thử lại cùng trang để tránh bỏ sót. Không có thao tác sửa/xóa lịch sử.

Chấm dứt hợp đồng có hiệu lực ngay và hủy kỳ tương lai cùng số hợp đồng, giữ PDF/snapshot/audit. Không tính hoàn tiền, không tự tác động hợp đồng độc lập khác. Chi tiết kỹ thuật và phạm vi đã kiểm chứng: [bàn giao V3](../reports/platform-admin-handoff.md).

Với tài khoản còn **Chờ kích hoạt**, chọn **Hủy lời mời** trong tab **Quản trị viên**. Sau khi xác nhận, tài khoản chờ biến mất khỏi danh sách và liên kết trong thư cũ hết hiệu lực. Bạn có thể mời lại cùng email bằng nút **Mời quản trị viên**.

### Vòng đời hợp đồng

Hợp đồng ghi nhận thỏa thuận sử dụng PBL6 giữa đơn vị vận hành nền tảng và doanh nghiệp bán thiết bị. Platform Admin nhập số hợp đồng, người đại diện, ngày ký, ngày hiệu lực, gói và phạm vi dịch vụ. Có thể ghi thêm giới hạn, mức hỗ trợ và đính kèm PDF đã chuẩn bị.

- **Chưa hiệu lực**, **Đang hiệu lực** và **Hết hạn** được tính theo ngày hiệu lực và ngày kết thúc ở giờ Việt Nam. Ngày kết thúc vẫn tính vào thời hạn. **Sắp hết hạn** là nhóm đang hiệu lực và có ngày kết thúc trong 30 ngày tới, tính cả hôm nay.
- **Gia hạn** giữ nguyên số hợp đồng, yêu cầu ngày kết thúc mới muộn hơn và có lý do. **Chấm dứt** ghi lý do và đưa hợp đồng vào trạng thái **Đã chấm dứt**. Cả hai thao tác tạo phiên bản mới. Danh sách hiện phiên bản mới nhất, còn các bản trước và PDF nằm trong **Lịch sử phiên bản**.
- Trạng thái hoạt động của doanh nghiệp được quản lý riêng trong tab **Thông tin**. Ngày hết hạn hợp đồng dùng để theo dõi và nhắc hạn trên bàn làm việc.

## Tenant Admin

Trong **Quản lý doanh nghiệp**, chọn **Thông tin doanh nghiệp** để xem hồ sơ quản trị viên, mã doanh nghiệp, mã số thuế, địa chỉ và thông tin liên hệ. **Xem danh sách** mở mục **Cơ sở**. Cơ sở ở đây là đơn vị nội bộ của nhà cung cấp (Branch). Địa điểm khách hàng do cơ sở phụ trách vẫn được quản lý riêng.

Trong **Cơ sở**, chọn tên cơ sở rồi mở **Nhân sự**. Tìm theo họ tên hoặc email, lọc theo trạng thái và vai trò. Nút **Quản lý** mở hồ sơ nhân viên ngay tại bảng. Để gỡ phân công, chọn **Trạng thái → Gỡ khỏi cơ sở** và xác nhận. Thao tác này giữ lại tài khoản và vai trò. Trong **Yêu cầu dịch vụ**, dùng bộ lọc **Loại hồ sơ** để chuyển giữa yêu cầu và lệnh công việc.

1. Tại **Bàn làm việc → Quản lý doanh nghiệp**, xem thời hạn gói, số thiết bị, tài khoản nội bộ và cơ sở so với hạn mức. **Sao chép số liệu** chuẩn bị nội dung để liên hệ quản trị nền tảng. Khi đủ điều kiện, chọn **Đề xuất nâng cấp**, chọn gói rồi xác nhận gửi. Dùng **Theo dõi đề xuất** để xem phản hồi.
   - Trong **Lời mời chưa kích hoạt**, lọc theo **Còn hiệu lực**, **Hết hiệu lực** hoặc **Gửi email lỗi**. Một liên kết còn hiệu lực vẫn có thể gặp lỗi gửi email. Bấm vào từng dòng để xem người nhận, thời hạn và tình trạng gửi. **Mời lại** vô hiệu hóa liên kết cũ và xếp hàng gửi liên kết mới. **Thu hồi** yêu cầu xác nhận trước khi xóa tài khoản chờ kích hoạt.
   - Mở **Đề xuất kho chờ duyệt** để xem từng kho và xử lý đề xuất bổ sung phụ tùng.
   - Chọn **Làm việc theo cơ sở**, chọn một cơ sở đang hoạt động rồi chuyển giữa **Quản lý dịch vụ**, **Kỹ thuật viên**, **Nhân viên kho** và **Hoạt động**. Tài khoản điều phối cũ có thêm bàn điều phối. Đổi cơ sở sẽ đặt lại bộ lọc nhân viên, kho và số trang.
   - Quyền thao tác vẫn theo vai trò được cấp. Danh mục model dùng chung toàn doanh nghiệp. Quản lý tài khoản đại diện từ trang chi tiết khách hàng.
2. Chọn người liên hệ hoặc nhập đúng email và họ tên của người có quyền nhận bàn giao. Chọn **Mời và gắn tài khoản**. Nếu đã mời nhưng thao tác gắn bị gián đoạn, dùng **Gắn lại tài khoản** hoặc gửi lại cùng email để tìm lại tài khoản đã có.
3. Tải lại trang tài khoản đại diện để lấy trạng thái mới nhất sau khi khách kích hoạt. Khách có thể phản hồi khi Customer Admin và liên kết với doanh nghiệp khách đều hoạt động. Với lời mời sai địa chỉ, ngừng liên kết/tài khoản sai trong quản trị người dùng rồi mời đúng người.
4. **Quản lý doanh nghiệp → Cơ sở → Ngoại lệ phân bổ** mở riêng yêu cầu và lệnh chưa có cơ sở. Xem thiết bị, căn cứ đề xuất rồi chọn cơ sở và ghi lý do. Đây là xử lý ngoại lệ, không phải bước bắt buộc cho mọi yêu cầu. Gán cơ sở nhân viên tại **Nhân sự → Quản lý → Cơ sở chính**.
5. Tại **Quản lý doanh nghiệp → Nhân sự**, chọn **Thêm nhân viên**. Nhập họ tên, email, chọn vai trò rồi tìm và chọn cơ sở chính. Nếu tài khoản đã tạo nhưng gán cơ sở gặp lỗi, thử lại bước gán hoặc mở **Quản lý → Cơ sở chính** của nhân viên trong danh sách. Với kỹ thuật viên, dùng cùng mục này để tạo hồ sơ kỹ thuật viên trước khi phân công công việc.
6. Mở **Lời mời nhân viên** trên trang **Nhân sự** để xem riêng trạng thái gửi email và kích hoạt tài khoản. Chọn **Thu hồi lời mời** để xóa tài khoản còn chờ và vô hiệu hóa liên kết kích hoạt của thư đã gửi.
7. Với nhân viên đang hoạt động trong doanh nghiệp, mở **Quản lý → Mật khẩu → Cấp lại mật khẩu**. Servio gửi liên kết và mật khẩu tạm dùng một lần đến email của nhân viên. Trong 30 phút, nhân viên mở liên kết và nhập mật khẩu tạm, mật khẩu mới và xác nhận mật khẩu mới.

Mỗi địa chỉ email đăng nhập được dùng cho một tài khoản Servio trên toàn hệ thống. Địa chỉ được so sánh không phân biệt chữ hoa và chữ thường. Tại màn hình đăng nhập, chọn **Quên mật khẩu** và nhập email để nhận mã xác nhận qua thư. Mở liên kết trong thư hoặc nhập mã xác nhận ngay trên trang để đặt mật khẩu mới.

### Trạng thái tài khoản

- **Chờ kích hoạt** xuất hiện từ lúc Identity tạo tài khoản. Người nhận cần mở liên kết còn hạn và đặt mật khẩu để chuyển sang **Hoạt động**. Liên kết hết hạn khiến lượt kích hoạt bị từ chối, tài khoản vẫn ở trạng thái **Chờ kích hoạt**.
- **Tạm khóa** là trạng thái Tenant Admin có thể đặt trong mục **Quản lý → Trạng thái** của tài khoản. Hệ thống chặn đăng nhập và thu hồi phiên đăng nhập. Chọn **Mở khóa** để cho phép người dùng đăng nhập lại.
- **Đã vô hiệu hóa** xuất hiện khi hồ sơ tài khoản có trạng thái `DISABLED`. Tài khoản bị chặn đăng nhập. Các thao tác trạng thái trong danh sách người dùng chỉ xử lý chuyển đổi giữa **Hoạt động** và **Tạm khóa**.

## Kịch bản có sẵn sau khi chạy seed

| Đăng nhập | Mở | Tình huống |
|---|---|---|
| `platform.admin@pbl6.local`, tại `/platform/login` | **Bàn làm việc nền tảng → Doanh nghiệp chờ kích hoạt** | **Thiết bị Thành Đạt** (`TD-TECH`) có hồ sơ đầy đủ và đại diện đang chờ kích hoạt. Mở tab **Quản trị viên** để xem hoặc gửi lại lời mời. |
| Cùng tài khoản Platform Admin | **Hợp đồng sắp hết hạn** | `TD-001` còn 21 ngày ở lần seed đầu, có bản gia hạn và PDF đính kèm. `TD-002`, `TD-003` và `TD-004` nằm trong các bộ lọc chưa hiệu lực, hết hạn và chấm dứt. Minh Phát có thêm hợp đồng `PBL6-DEMO-MP`. |
| `tenant.admin@demo.local` | **Thiết bị → MB-BM-01** | Máy đã bàn giao cho **Vận tải Bình Minh**. Người đại diện **Phan Ngọc Thảo** đã kích hoạt tài khoản. |
| Cùng tài khoản Tenant Admin | **Thiết bị → MB-HL-04** | Xưởng Hòa Long thuộc chi nhánh Đà Nẵng. Sau khi nhập máy, chưa có yêu cầu hay lệnh. Dùng `factory.admin@demo.local` để gửi yêu cầu rồi kiểm tra bằng `service.manager.dn@demo.local`. |
| Cùng tài khoản Tenant Admin | **Quản lý doanh nghiệp → Gói thuê bao → Đề xuất nâng cấp** | Đối chiếu 2 cơ sở với hạn mức 1 của Basic. Chọn Standard để mở biểu mẫu liên hệ quản trị nền tảng. |
| Cùng tài khoản Tenant Admin | **Nhân sự → Lời mời nhân viên** | Kiểm tra lời mời còn hiệu lực và hết hiệu lực. Tài khoản đã kích hoạt có trong danh sách nhân viên. Thu hồi lời mời của **Nguyễn Gia Linh** để thử luồng. |

Mật khẩu lấy từ `SEED_DEMO_PASSWORD`. Seed không gửi thư mời hoặc OTP. Để nhận thư khi thao tác trên giao diện, môi trường demo cần cấu hình SMTP và địa chỉ email mà bạn truy cập được. Các hạn hợp đồng, hạn mời và hạn bàn giao được ghi ở lần tạo đầu tiên. Chạy seed lại giữ các mốc này và các thay đổi đã thực hiện.

## Gửi thư kích hoạt qua Gmail

Với `pnpm demo:domain` và `pnpm demo:public`, dùng [hai biến Gmail demo](../../README.md#gửi-email-bằng-gmail). Các bước cấu hình SMTP thủ công bên dưới dành cho `pnpm dev:backend`. Tránh bật đồng thời hai cách.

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

## Đăng ký thuê Servio qua website công khai

Trang chủ `/` giới thiệu sản phẩm, `/pricing` lấy gói đang cung cấp từ catalogue. Doanh nghiệp gửi `/register` để ghi nhận nhu cầu, chưa tạo tài khoản hoặc hợp đồng. Dùng thông tin minh họa khi demo; không nhập mật khẩu vào form đăng ký.

Platform Admin mở **Quản lý kinh doanh → Yêu cầu đăng ký**, tra cứu, đối chiếu thông tin gốc và lưu bản xác minh. Chỉ phê duyệt khi đã xác minh và hai bên đã thống nhất/ký bên ngoài; ghi đúng điều khoản, chọn gói hiện hành và kiểm tra tổng tiền. Hệ thống tạo doanh nghiệp/hợp đồng/kỳ thuê bao cùng lúc, sau đó mới cấp lời mời quản trị viên.

Nếu bước lời mời lỗi, dùng **Thử lại / đối soát lời mời** hoặc mở tab Quản trị viên của doanh nghiệp để xử lý. Không tạo lại doanh nghiệp/hợp đồng. Đã xếp hàng hoặc đã đối soát tài khoản không đồng nghĩa email đã gửi hoặc người nhận đã kích hoạt.

Trang `/login` dành cho nhân viên/khách hàng, dùng email và mật khẩu. Platform Admin có trang `/platform/login` riêng với giao diện quản trị và chỉ nhập email/mật khẩu. Không còn ô **Tài khoản nền tảng**. Kiểm tra loại tài khoản, role và phạm vi dữ liệu vẫn được thực hiện ở backend.

Từ trang quản trị, **Quên mật khẩu?** mở `/platform/forgot-password`, giữ nhận diện giao diện và đường về `/platform/login`. Các liên kết kích hoạt/khôi phục đã gửi trước đây vẫn dùng được; màn hình khôi phục chung có thêm đường đăng nhập nền tảng sau khi hoàn tất. Lần đầu dùng bản mới, Platform Admin cần đăng nhập lại ở địa chỉ riêng; không tự chuyển phiên cũ vốn lưu chung với doanh nghiệp.

[API và giới hạn](../api/public-subscription-onboarding.md) · [Báo cáo kiểm thử và phần cần nghiệm thu](../reports/platform-admin-ui-public-onboarding-handoff.md)

### Nhập nhu cầu sử dụng trên website

Khi chọn một gói, giá và ba giới hạn thiết bị/tài khoản/chi nhánh được hiển thị theo catalogue và không sửa trực tiếp. Đổi gói để đổi giới hạn; chọn cần tư vấn nếu chưa xác định quy mô và muốn nhập số dự kiến. Nhập MST 10 hoặc 13 chữ số; email hợp lệ; điện thoại trong nước 10–11 số bắt đầu bằng 0 hoặc mã quốc tế + và 8–15 số. Chọn Tỉnh/Thành phố, sau đó Phường/Xã/Đặc khu và nhập riêng số nhà/đường/thôn/ấp; kiểm tra phần địa chỉ đầy đủ trước khi gửi. Các lỗi hiện ngay dưới trường nhập. Luồng này chưa tạo tài khoản hay phát sinh thanh toán.

### Tiếp nhận và từ chối yêu cầu đăng ký

Sau khi tiếp nhận/lưu xác minh thành công, popup hiển thị mã hồ sơ và trạng thái Đang xác minh. Nút tiếp nhận ban đầu được ẩn, kể cả sau khi tải lại; bản đã lưu và ghi chú xuất hiện trong Thông tin đã xác minh. Dùng Chỉnh sửa bản xác minh nếu cần sửa, sau đó Lưu thay đổi xác minh hoặc Hủy chỉnh sửa. Khi đang sửa, cần lưu hoặc hủy trước khi phê duyệt. Từ chối yêu cầu vẫn cần lý do; chỉ sau khi API lưu thành công mới hiện popup và ẩn các thao tác xử lý. Lỗi API không hiển thị thành công và vẫn giữ dữ liệu để kiểm tra/thử lại.

### Quản lý hợp đồng từ doanh nghiệp sử dụng

Trong Doanh nghiệp sử dụng, cột Hợp đồng cho biết tổng số và tối đa hai hợp đồng gần nhất, kèm trạng thái pháp lý và thời hạn. Bấm số hợp đồng để mở chi tiết. Bấm Toàn bộ hợp đồng & lịch sử để xem các hợp đồng còn lại, thêm mới hoặc gia hạn tại hồ sơ đúng doanh nghiệp. Doanh nghiệp chưa có hợp đồng có đường Thêm hợp đồng ngay trong cột. Không còn mục Hợp đồng riêng trên menu chính của Platform Admin.

## Đề xuất nâng cấp khi chạm hạn mức

Tenant Admin dùng `/app/subscription`; Platform Admin tiếp nhận tại `/admin/upgrade-requests`. Chỉ Basic/Standard có kỳ hiệu lực và đã chạm hạn mức mới gửi được. Xem [quy trình và lưu ý demo](subscription-upgrades.md).
