# Demo Servio: seed → model và bảo hành → gói bảo trì → thiết bị và khách hàng

Kịch bản này dùng mã doanh nghiệp **MP**, gồm dữ liệu sẵn trong seed và hai file Excel nhập thêm. Không tự tạo tài khoản từ email trong Excel. Khách hàng có sẵn trong seed có tài khoản đã kích hoạt; khách hàng mới từ file 2 cần Tenant Admin mời đại diện.

## 1. Chuẩn bị và chạy

Chạy lệnh từ thư mục gốc `pbl6-saas-equipment`. Nếu backend đang chạy, dừng các terminal backend trước khi seed để tránh worker/scheduler của hai lần chạy cạnh tranh. Frontend có thể mở lại sau.

Lần đầu cài đặt:

```sh
pnpm install
```

Nếu chưa có `.env`, sao chép `.env.example`:

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

```sh
# Linux
cp .env.example .env
```

Không chép đè `.env` đang sử dụng. Cấu hình URL database, RabbitMQ, MinIO theo mẫu; đặt `JWT_ACCESS_SECRET` tối thiểu 32 ký tự và `SEED_DEMO_PASSWORD` tối thiểu 8 ký tự. Để demo kích hoạt tài khoản bằng link trên UI, đặt `IDENTITY_EXPOSE_ACTIVATION_TOKEN=true` trong môi trường development.

```sh
pnpm infra:up
pnpm demo:seed
```

`demo:seed` build backend, áp migration, mở tạm các service trên cổng trống, tạo và kiểm tra dữ liệu rồi đóng các service tạm. Chờ kết quả `status: READY`. Không mở backend lần thứ hai trong lúc seed đang chạy.

Sau đó mở hai terminal:

```sh
# Terminal 1
pnpm dev:backend
```

```sh
# Terminal 2
pnpm dev:web
```

Mở `http://localhost:5173`. Các lệnh pnpm giống nhau trên Windows và Linux. Nếu Vite chọn cổng khác, dùng URL được in trong terminal frontend.

`demo:seed` giữ dữ liệu và tiến trình đã có. Vì vậy, kết quả “tạo mới” dưới đây áp dụng khi chưa nhập hai file demo này trước đó. Không cần reset để khởi động lại ứng dụng. Chỉ dùng `pnpm demo:reset` khi dữ liệu trong tám database phát triển là dữ liệu demo có thể bỏ và bạn chủ động chấp nhận xóa để diễn lại từ đầu; phải dừng backend trước.

Nếu database còn dùng bộ seed cũ có thiết bị thiếu lô, seed mới sẽ dừng và yêu cầu tạo lại bộ demo, thay vì ghi đè lịch sử/quyền lợi đang có. Muốn chuyển sang bộ mẫu đầy đủ này, dừng backend rồi chủ động chạy `pnpm demo:reset` trên dữ liệu demo có thể bỏ. Không cần reset thêm ở những lần chạy lại sau khi đã chuyển đổi.

## 2. Tài khoản đăng nhập

Mật khẩu của tài khoản seed là giá trị `SEED_DEMO_PASSWORD` dùng khi tài khoản được tạo. Không đổi biến này rồi mặc định rằng mật khẩu của tài khoản đã tồn tại cũng thay đổi: seed giữ tài khoản có sẵn.

| Vai trò | Email | Mã doanh nghiệp / phạm vi |
| --- | --- | --- |
| Platform Admin | `platform.admin@pbl6.local` | Mở `/platform/login`; chỉ nhập email và mật khẩu |
| Tenant Admin | `tenant.admin@demo.local` | `MP`, toàn doanh nghiệp |
| Service Manager | `service.manager@demo.local` | `MP`, HCM; dùng cho kịch bản nhập file |
| Service Manager | `service.manager.dn@demo.local` | `MP`, Đà Nẵng |
| Nhân viên kho | `inventory@demo.local` | `MP`, HCM |
| Kỹ thuật viên | `technician@demo.local` | `MP`, HCM |
| Customer Admin An Phúc | `customer.admin@demo.local` | `MP`, khách hàng An Phúc |
| Customer User An Phúc | `customer.user@demo.local` | `MP`, phạm vi tài khoản khách hàng |
| Customer Admin Hòa Long | `factory.admin@demo.local` | `MP`, khách hàng Hòa Long |
| Customer User Hòa Long | `factory.user@demo.local` | `MP`, phạm vi tài khoản khách hàng |
| Customer Admin Bình Minh | `binhminh.admin@demo.local` | `MP`, khách hàng Bình Minh |

Các tài khoản này được tạo ACTIVE trong seed mới. Seed còn có tài khoản bổ sung để demo chi nhánh và lời mời nhân viên; tài khoản INVITED không dùng để đăng nhập ngay. Nghiệp vụ phân công hiện do Service Manager đảm nhiệm, không cần tạo Dispatcher mới.

Email chính của ba khách hàng trong seed và email người liên hệ được đồng bộ với các tài khoản khách tương ứng. Khi chạy lại seed, chỉ những email còn đúng giá trị fixture cũ mới được nâng cấp; email do người trình bày tự sửa được giữ lại.

## 3. Dữ liệu phải có trước khi nhập Excel

- 14 model điện gia dụng thuộc 7 loại: tivi, tủ lạnh, điều hòa, quạt điện, máy lọc nước, máy lọc không khí, máy nước nóng. Mỗi model đã có hãng, loại và chính sách bảo hành.
- Mỗi model có gói bảo trì 3 tháng/lần và 6 tháng/lần, thời hạn 12 tháng, giá lần lượt 1.200.000 và 600.000 VND/thiết bị. Gói có kế hoạch và checklist. Đây là dữ liệu giả lập, không phải báo giá thực của hãng.
- 12 thiết bị đã gắn khách hàng/cơ sở, tất cả có mã lô và ngày bàn giao; không còn thiết bị mẫu thiếu lựa chọn bảo hành/bảo trì. Những model còn lại có thể có số thiết bị bằng 0.
- Sáu máy phục vụ ca dịch vụ dùng lô `MP-DV-...`, giữ các ca bảo hành còn hạn, hết hạn và không kèm bảo hành với mốc thời gian ghi rõ trong hồ sơ lô. Hai ca lịch tự động chọn gói `BT-...-DEMO`, 12 tháng/4 lần, một kế hoạch công việc áp dụng cho cả bốn lần; lần đầu đến hạn trong ngày seed. Đây là dữ liệu lịch sử giả lập, không lấy thời hạn mặc định hiện hành để sửa quyền lợi đã ghi nhận.
- Hai máy quản trị dùng lô `MP-QT-...`, đã bàn giao theo bên bán, có bảo hành và không chọn bảo trì. Bốn máy thuộc các lô `MP-LO-01/02/03` giữ lựa chọn gói riêng. Tổng cộng 5 máy chọn gói và 7 máy không chọn gói; không hiển thị “Chưa ghi nhận” thay cho lựa chọn này.
- Ba khách hàng An Phúc, Hòa Long, Bình Minh đã có tài khoản đại diện. Khách mới Minh Châu và email `customer.new@demo.local` **không nằm trong seed**.

Đăng nhập Service Manager, mở **Chính sách & gói dịch vụ → Tất cả model** để kiểm tra. Có thể mở An Phúc bằng Customer Admin và xem các thiết bị được gán đúng phạm vi.

## 4. File 1 — thêm model và bảo hành

1. Đăng nhập `service.manager@demo.local`, mã `MP`.
2. Mở **Chính sách & gói dịch vụ → Nhập model và bảo hành**.
3. Bấm **Tải file bảo hành model**. File mới tên `SERVIO-01-Model-moi-va-bao-hanh-demo.xlsx`.
4. Chọn file vừa tải, chờ kiểm tra rồi bấm **Nhập danh mục**.

File gồm:

| Model | Hãng / loại | Tình huống |
| --- | --- | --- |
| `DD-TV-SAM-02` | Samsung / Tivi | Hãng, loại đã có; model mới |
| `DD-FR-TOS-01` | Toshiba / Tủ lạnh | Hãng mới; loại đã có; model mới |
| `DD-WM-ELE-01` | Electrolux / Máy giặt | Hãng mới; loại mới; model mới |
| `DD-TV-SAM-01` | Samsung / Tivi | Model và bảo hành đã có trong seed |

Kết quả khi chưa nhập file này trước đó: **2 hãng mới, 1 loại mới, 3 model mới, 1 model trùng; 3 bảo hành mới, 1 bảo hành giữ nguyên**. File không có serial, khách hàng hoặc định nghĩa gói bảo trì.

Popup nhắc **Đã thêm lô 3 model mới**. Chuông thông báo của Service Manager có **Đã thêm lô model mới**. Bấm thông báo hoặc **Đến Bàn làm việc** sẽ mở mục **Model cần gói bảo trì**, có ba model mới với số thiết bị là 0.

Nhập lại file: 0 tạo mới, 4 model trùng, 4 bảo hành giữ nguyên; không tạo thêm lời nhắc lô mới. Muốn demo cập nhật bảo hành, đổi nội dung và tăng `policyVersion` từ 1 lên 2; hệ thống báo bảo hành cập nhật và phiên bản trước → sau. Không sửa nội dung mà giữ nguyên mã/phiên bản.

## 5. Tạo gói bảo trì cho ba model mới

**Cách nhanh trên Dev** — Sau khi nhập file 01, dùng tài khoản Service Manager mở **Bàn làm việc → Model cần gói bảo trì** hoặc **Chính sách và gói dịch vụ**. Bấm **Tạo gói bảo trì demo → Tạo các gói còn thiếu**. Nút xử lý ba gói trong bảng bên dưới, kể cả khi bạn đang lọc danh sách model.

Kiểm tra kết quả từng gói trước khi nhập file 02. Nếu thiếu model, nhập bổ sung rồi chạy lại. Nút giữ nguyên các mã gói đã có, kể cả gói đã ngừng áp dụng. Nếu phiên bản 1 không còn hiệu lực, cần đối chiếu lại file 02. Các gói tạo thành công được lưu ngay trong doanh nghiệp đang đăng nhập.

**Cách thủ công**

Từ Bàn làm việc, bấm **Cấu hình gói bảo trì**, rồi **Tạo gói bảo trì** trong chi tiết model. Nhập đúng mã gói để file 2 đối chiếu được:

| Model | Mã gói cần tạo | Thời hạn | Mỗi | Số lần tự tính | Giá trọn gói |
| --- | --- | --- | --- | --- | --- |
| `DD-TV-SAM-02` | `BT-DD-TV-SAM-02-3T` | 12 tháng | 3 tháng | 4 | 1.200.000 VND |
| `DD-FR-TOS-01` | `BT-DD-FR-TOS-01-6T` | 12 tháng | 6 tháng | 2 | 600.000 VND |
| `DD-WM-ELE-01` | `BT-DD-WM-ELE-01-6T` | 12 tháng | 6 tháng | 2 | 600.000 VND |

Đặt tên gói dễ hiểu. Dùng một kế hoạch “Bảo trì định kỳ”, chọn tất cả lần áp dụng, thêm các công việc: kiểm tra an toàn nguồn điện; vệ sinh và kiểm tra vận hành; ghi nhận kết quả. Lưu gói để có phiên bản 1. Sheet **Gói cần tạo trước** của file 2 có cùng bảng hướng dẫn; sheet này không tự tạo gói.

Gói `BT-DD-TV-SAM-01-3T` của model seed đã có sẵn. Không tạo lại. Sau khi tạo đủ ba gói, các model mới ra khỏi hàng chờ cần cấu hình; chúng vẫn có số thiết bị là 0 cho đến khi nhập file 2.

## 6. File 2 — thiết bị, khách hàng và gói đã chọn

1. Vẫn dùng Service Manager HCM.
2. Mở **Thiết bị → Nhập Excel**, bấm **Tải XLSX demo · 6 thiết bị**. File tên `SERVIO-02-Thiet-bi-khach-hang-va-goi-demo.xlsx`.
3. Kiểm tra hai sheet **Khách hàng và cơ sở**, **Thiết bị bàn giao**. Không đổi mã model hoặc mã/phiên bản gói nếu chưa đổi cấu hình hệ thống tương ứng.
4. Chọn file và chờ đối chiếu. Nếu thiếu model/gói, sửa cấu hình trước; không cố nhập tiếp.
5. Xác nhận 6 dòng hợp lệ.

Kết quả kỳ vọng:

| Nội dung | Kết quả |
| --- | --- |
| Thiết bị mới | 6 serial khác nhau, giữ số 0 đầu |
| Khách hàng đã có | An Phúc (`BV-AP`), dùng lại cơ sở `AP-HCM` và tài khoản đại diện đã kích hoạt |
| Khách hàng mới | Minh Châu (`DEMO-KH-NEW-01`), cơ sở `MC-HCM`, đại diện Nguyễn Minh Châu, email `customer.new@demo.local` |
| Bảo hành | Lấy chính sách của đúng model; không nhập lại điều khoản trên từng máy |
| Bảo trì | 5 máy chọn gói, 1 máy không chọn; lấy đúng gói và phiên bản của model |
| Địa chỉ chi tiết | Có cơ sở đơn thuần, chỉ phòng, tòa → phòng, chỉ khu vực, tầng → phòng; không tạo cấp trống |

Trong **Tất cả model**, số thiết bị tăng tương ứng: `DD-TV-SAM-01` +1, `DD-TV-SAM-02` +2, `DD-FR-TOS-01` +2, `DD-WM-ELE-01` +1. Hai máy Samsung mới cùng lô/model sử dụng cùng gói nhưng giữ serial riêng. Nhập lại cùng file/serial không làm số thiết bị tăng thêm.

Nếu cơ sở mới chưa được phân bổ chi nhánh, thiết bị và quyền lợi vẫn được ghi nhận nhưng lịch có thể chờ chi nhánh. Tenant Admin phân bổ HCM cho cơ sở Minh Châu; Service Manager mở **Bàn làm việc → Lô cần hoàn tất lịch** để hoàn tất cho cả nhóm. Không nhập lại thiết bị hoặc lập từng kế hoạch riêng trên mỗi máy.

## 7. Tenant Admin tạo tài khoản khách hàng mới

1. Đăng xuất Service Manager; đăng nhập `tenant.admin@demo.local`, mã `MP`.
2. Chờ thông báo **Khách hàng mới cần mời quản trị viên**. Bấm thông báo để mở phần tài khoản đại diện của Minh Châu.
3. Kiểm tra tên **Nguyễn Minh Châu** và email **customer.new@demo.local** lấy từ file 2. Không dùng email đại diện của An Phúc cho Minh Châu.
4. Bấm gửi lời mời/tạo tài khoản đại diện. Trạng thái lúc này là **Chờ kích hoạt**.
5. Trong development, dùng **Mở link kích hoạt (dev/test)** nếu đã bật xuất token; người dùng tự đặt mật khẩu và hoàn tất kích hoạt.
6. Đăng nhập `customer.new@demo.local`, mã `MP`, bằng mật khẩu vừa đặt. Kiểm tra chỉ thấy ba thiết bị của Minh Châu, không thấy thiết bị An Phúc.

`@demo.local` là địa chỉ giả lập, không phải hộp thư Internet để nhận email thật. Nếu cần demo gửi thư thực tế, cấu hình SMTP và dùng địa chỉ bạn kiểm soát. Thông báo gửi đến Tenant Admin là thông báo trong Servio; nó khác thư kích hoạt gửi cho khách hàng.

An Phúc đã có Customer Admin nên không cần tạo lại tài khoản chỉ vì nhập thêm thiết bị. Hệ thống không tự đăng ký hoặc kích hoạt tài khoản khách hàng từ email trong Excel.

## 8. Khi kết quả khác kỳ vọng

- File 1 báo toàn model trùng: đã nhập file mới trước đó, hoặc đang dùng file cũ chứa 14 model seed. Tải lại file trên UI cập nhật.
- Chưa có thông báo: kiểm tra đăng nhập đúng tenant `MP` và vai trò; chờ worker xử lý, bấm làm mới chuông thông báo. Asset, Identity, Organization, Notification và RabbitMQ phải chạy; gói sự kiện cần được build lại sau khi cập nhật code.
- File 2 báo không tìm thấy gói: kiểm tra đúng model, mã `BT-...`, phiên bản 1 và trạng thái gói hoạt động.
- Email đã thuộc khách hàng khác: sửa email hoặc đối chiếu khách hàng; không gắn cưỡng bức tài khoản để bỏ qua lỗi.
- Khách mới chưa đăng nhập được: kiểm tra đã kích hoạt và dùng mật khẩu khách tự đặt, không mặc định dùng mật khẩu seed.
- Seed chạy lại giữ dữ liệu cũ: đây là hành vi chủ ý. Muốn diễn trạng thái “chưa nhập lần nào”, dùng dữ liệu demo riêng hoặc chủ động reset bộ demo có thể bỏ; không reset dữ liệu đang dùng.

Tham khảo dữ liệu nền và tài khoản phụ trong [demo-data.md](demo-data.md). Bộ mẫu của kịch bản nằm ở `scripts/demo/catalogue-walkthrough.json`; các model mới và khách Minh Châu được giữ riêng, không nạp sẵn bởi seed.

## Trả lại thiết bị lỗi khi nhập file 02

Sau **Kiểm tra danh sách**, phần **Tải danh sách thiết bị cần sửa** hiển thị bảng nhóm lỗi, số thiết bị và nút tải Excel. Mỗi tổ hợp lỗi có một file: lỗi gói bảo trì được tách khỏi lỗi hãng và gói bảo trì. Mỗi dòng thiết bị xuất hiện đúng một lần trong nhóm lỗi của nó. Dòng hợp lệ vẫn có thể được xác nhận; dòng lỗi không được tạo thiết bị/bảo hành/lịch bảo trì.

File trả lại giữ nguyên giá trị và các cột của dòng thiết bị trong file gốc, gồm cả mã gói sai, serial có số 0 đầu và cột bổ sung. File kèm các khai báo khách hàng/cơ sở liên quan, điều khoản tham chiếu và sheet **Chi tiết lỗi** ghi dòng/cột trong file gốc, nguyên nhân và gợi ý. Sửa dữ liệu tại các sheet nhập, rồi chọn lại chính file này để kiểm tra và nhập bổ sung. Không nhập lại các thiết bị đã thành công.

Ví dụ: A lỗi mã gói; B và C cùng lỗi hãng + mã gói → hai file `Danh sách thiết bị lỗi gói bảo trì.xlsx` và `Danh sách thiết bị lỗi hãng và gói bảo trì.xlsx`. Nếu hãng/model sai đến mức chưa xác định được model, hệ thống chỉ báo các lỗi đã xác định được, không suy đoán thêm lỗi gói.

Thiết bị trùng hoàn toàn đã có hồ sơ được giữ nguyên, không xuất như lỗi. Các dòng lặp trong cùng file không tạo thêm thiết bị; dòng bị từ chối có thể tải để đối chiếu. Để trống mã gói có nghĩa là không chọn bảo trì. Lỗi kết nối dịch vụ không được gán thành lỗi dữ liệu; cần kiểm tra lại khi dịch vụ hoạt động.
