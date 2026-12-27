# Demo Servio — nhập thiết bị và tạo hồ sơ khách hàng

Dùng doanh nghiệp MP. Customer Admin đại diện cho mọi cơ sở của khách hàng. Không tạo tài khoản hoặc tự phân công người quản lý cơ sở khi nhập Excel.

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
| Service Manager | `service.manager@demo.local` | `MP`, HCM, nhập file 01 và tạo gói |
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
- Ba khách hàng An Phúc, Hòa Long, Bình Minh đã có tài khoản đại diện.

Đăng nhập Service Manager, mở **Chính sách & gói dịch vụ → Tất cả model** để kiểm tra. Có thể mở An Phúc bằng Customer Admin và xem các thiết bị được gán đúng phạm vi.

## 4. File 1 — thêm model và bảo hành

1. Đăng nhập `service.manager@demo.local`.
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

Từ Bàn làm việc, chọn **Model cần gói bảo trì**, bấm vào dòng model rồi chọn **Tạo gói bảo trì** trong chi tiết model. Nhập đúng mã gói để file 2 đối chiếu được:

| Model | Mã gói cần tạo | Thời hạn | Mỗi | Số lần tự tính | Giá trọn gói |
| --- | --- | --- | --- | --- | --- |
| `DD-TV-SAM-02` | `BT-DD-TV-SAM-02-3T` | 12 tháng | 3 tháng | 4 | 1.200.000 VND |
| `DD-FR-TOS-01` | `BT-DD-FR-TOS-01-6T` | 12 tháng | 6 tháng | 2 | 600.000 VND |
| `DD-WM-ELE-01` | `BT-DD-WM-ELE-01-6T` | 12 tháng | 6 tháng | 2 | 600.000 VND |

Đặt tên gói dễ hiểu. Dùng một kế hoạch “Bảo trì định kỳ”, chọn tất cả lần áp dụng, thêm các công việc: kiểm tra an toàn nguồn điện; vệ sinh và kiểm tra vận hành; ghi nhận kết quả. Lưu gói để có phiên bản 1. Sheet **Gói cần tạo trước** của file 2 có cùng bảng hướng dẫn; sheet này không tự tạo gói.

Gói `BT-DD-TV-SAM-01-3T` của model seed đã có sẵn. Không tạo lại. Sau khi tạo đủ ba gói, các model mới ra khỏi hàng chờ cần cấu hình; chúng vẫn có số thiết bị là 0 cho đến khi nhập file 2.

## 6. File 02 — nhập thiết bị và tạo hồ sơ còn thiếu

Đăng nhập Tenant Admin (`tenant.admin@demo.local`), mở **Thiết bị → Nhập Excel** và tải file 02. Chọn **Chi nhánh đại diện → Đà Nẵng** trước khi chọn tệp. Cả sáu máy dùng chung chi nhánh bán. Nếu có nhiều chi nhánh bán, tách thành các tệp riêng. Cột `siteCode` là mã cơ sở khách hàng. Mở sheet **Khách hàng và cơ sở**. Mỗi khách hàng mới dùng một cặp customerAdminName và customerAdminEmail thống nhất cho mọi cơ sở. Kiểm tra trước khi xác nhận. Kết quả trên seed mới:

| Thiết bị | Khách hàng | Cơ sở | Kết quả |
|---|---|---|---|
| NK26-001, NK26-002 | An Phúc | AP-HCM, AP-DN | Dùng lại hai cơ sở |
| NK26-003 | An Phúc | AP-CT | Tạo cơ sở thuộc khách hiện có |
| NK26-004, NK26-006 | Minh Châu | MC-HCM | Tạo khách hàng và cơ sở |
| NK26-005 | Minh Châu | MC-DN | Dùng chung người đại diện Minh Châu |

NK26-002 chờ xác nhận bàn giao. Năm máy còn lại đã giao. Các cơ sở mới chưa có quản lý riêng. Nhập lại cùng dữ liệu không được tạo trùng.

Nhập file 02 chưa tạo yêu cầu dịch vụ. Đối chiếu chi nhánh bán và chi nhánh phụ trách của từng máy. Ví dụ, cơ sở AP-HCM đã có chi nhánh phụ trách tại TP.HCM. Với AP-DN, đăng nhập Customer Admin An Phúc để xác nhận đã nhận máy `NK26-002` rồi gửi yêu cầu. Quản lý dịch vụ Đà Nẵng tiếp nhận, kiểm tra bảo hành rồi mới tạo lệnh và phân công kỹ thuật viên.

## 7. Kiểm tra người đại diện

1. Tenant Admin mời đại diện Minh Châu bằng customer.new@demo.local và phân bổ chi nhánh dịch vụ cho cơ sở mới. Excel không tạo mật khẩu.
2. Customer Admin An Phúc (customer.admin@demo.local) thấy thêm AP-CT. Mở **Quản lý cơ sở** và kiểm tra trạng thái **Chưa phân công**. Người đại diện Minh Châu sau khi kích hoạt thấy cả MC-HCM và MC-DN.
3. Nhân viên customer.user@demo.local thuộc AP-HCM, member.ap@demo.local thuộc AP-DN. Khi chưa có quản lý, báo lỗi đi thẳng tới Customer Admin. Để thử luồng có quản lý, chọn **Mời quản lý** và chọn cơ sở trước khi gửi lời mời.
4. Chạy lại seed không xóa các phân công cũ. Dùng cơ sở mới để kiểm tra trạng thái chưa phân công.

## 8. Khi kết quả khác kỳ vọng

- File 1 báo toàn model trùng: đã nhập file mới trước đó, hoặc đang dùng file cũ chứa 14 model seed. Tải lại file trên UI cập nhật.
- Chưa có thông báo: kiểm tra đăng nhập đúng tenant `MP` và vai trò; chờ worker xử lý, bấm làm mới chuông thông báo. Asset, Identity, Organization, Notification và RabbitMQ phải chạy; gói sự kiện cần được build lại sau khi cập nhật code.
- File 2 báo không tìm thấy gói: kiểm tra đúng model, mã `BT-...`, phiên bản 1 và trạng thái gói hoạt động.
- Email đã thuộc khách hàng khác: sửa email hoặc đối chiếu khách hàng; không gắn cưỡng bức tài khoản để bỏ qua lỗi.
- Khách mới chưa đăng nhập được: kiểm tra đã kích hoạt và dùng mật khẩu khách tự đặt, không mặc định dùng mật khẩu seed.
- Seed chạy lại giữ dữ liệu cũ: đây là hành vi chủ ý. Muốn diễn trạng thái “chưa nhập lần nào”, dùng dữ liệu demo riêng hoặc chủ động reset bộ demo có thể bỏ; không reset dữ liệu đang dùng.

Tham khảo dữ liệu nền và tài khoản phụ trong [demo-data.md](demo-data.md).

## Trả lại thiết bị lỗi khi nhập file 02

Sau **Kiểm tra danh sách**, phần **Tải danh sách thiết bị cần sửa** hiển thị bảng nhóm lỗi, số thiết bị và nút tải Excel. Mỗi tổ hợp lỗi có một file: lỗi gói bảo trì được tách khỏi lỗi hãng và gói bảo trì. Mỗi dòng thiết bị xuất hiện đúng một lần trong nhóm lỗi của nó. Dòng hợp lệ vẫn có thể được xác nhận; dòng lỗi không được tạo thiết bị/bảo hành/lịch bảo trì.

File trả lại giữ nguyên giá trị và các cột của dòng thiết bị trong file gốc, gồm cả mã gói sai, serial có số 0 đầu và cột bổ sung. File kèm sheet **Chi tiết lỗi** ghi dòng/cột trong file gốc, nguyên nhân và gợi ý. Sửa dữ liệu tại các sheet nhập, rồi chọn lại chính file này để kiểm tra và nhập bổ sung. Không nhập lại các thiết bị đã thành công.

Ví dụ: A lỗi mã gói; B và C cùng lỗi hãng + mã gói → hai file `Danh sách thiết bị lỗi gói bảo trì.xlsx` và `Danh sách thiết bị lỗi hãng và gói bảo trì.xlsx`. Nếu hãng/model sai đến mức chưa xác định được model, hệ thống chỉ báo các lỗi đã xác định được, không suy đoán thêm lỗi gói.

Thiết bị trùng hoàn toàn đã có hồ sơ được giữ nguyên, không xuất như lỗi. Các dòng lặp trong cùng file không tạo thêm thiết bị; dòng bị từ chối có thể tải để đối chiếu. Để trống mã gói có nghĩa là không chọn bảo trì. Lỗi kết nối dịch vụ không được gán thành lỗi dữ liệu; cần kiểm tra lại khi dịch vụ hoạt động.
