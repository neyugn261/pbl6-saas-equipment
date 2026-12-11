# Bộ dữ liệu demo hai chi nhánh

Nguồn dữ liệu thống nhất: [`scripts/demo/catalog.cjs`](../../scripts/demo/catalog.cjs). Mỗi service seed database của chính nó; các tình huống dịch vụ được tạo qua API, scheduler và event thật. Không cần tạo thủ công tài khoản hoặc chạy từng seed theo thứ tự.

Kết quả thực chạy: [nghiệm thu seed ban đầu](../testing/demo-data.md) và [đổi tên/mã nghiệp vụ, giữ tiến trình local](../testing/seed-labels.md).

## Người mới pull dự án

```sh
pnpm install
cp .env.example .env
# Đặt JWT_ACCESS_SECRET ngẫu nhiên >=32 ký tự và SEED_DEMO_PASSWORD >=8 ký tự.
pnpm infra:up
pnpm demo:seed
pnpm dev:backend
# Terminal khác:
pnpm dev:web
```

Windows PowerShell dùng `Copy-Item .env.example .env` thay `cp`. Các lệnh pnpm còn lại giống nhau. Nếu volume PostgreSQL cũ thiếu DB, chạy script bootstrap theo README trước.

`demo:seed` tự build backend, áp migration, mở tạm cả tám service và Gateway bằng cổng trống trên localhost, chuẩn bị dữ liệu rồi đóng các process tạm. PostgreSQL, RabbitMQ management và MinIO phải đang chạy. RabbitMQ dùng vhost riêng được tạo tự động bằng tài khoản local trong `.env`; nó giữ message chưa xử lý để lần chạy sau tiếp tục, không trộn event của DB test với DB phát triển.

## Tài khoản

Tenant code là `MP`; Platform Admin bỏ trống tenant code. Mật khẩu lấy từ `SEED_DEMO_PASSWORD`, không ghi mật khẩu thật vào repository.

| Email | Vai trò | Phạm vi |
| --- | --- | --- |
| platform.admin@pbl6.local | Platform Admin | Nền tảng |
| tenant.admin@demo.local | Tenant Admin | Toàn doanh nghiệp |
| service.manager@demo.local | Service Manager | HCM |
| service.manager.dn@demo.local | Service Manager | Đà Nẵng |
| inventory@demo.local | Inventory Staff | HCM |
| inventory.dn@demo.local | Inventory Staff | Đà Nẵng |
| technician@demo.local | Technician | HCM 01, ca đang sửa |
| technician.hcm02@demo.local | Technician | HCM 02, còn trống lịch |
| technician.dn01@demo.local | Technician | Đà Nẵng 01, được giao bảo trì |
| technician.dn02@demo.local | Technician | Đà Nẵng 02, còn trống lịch |
| customer.admin@demo.local | Customer Admin | Bệnh viện An Phúc |
| customer.user@demo.local | Customer User | Bệnh viện An Phúc |
| factory.admin@demo.local | Customer Admin | Cơ khí Hòa Long |
| factory.user@demo.local | Customer User | Cơ khí Hòa Long |
| service.manager.unassigned@demo.local | Service Manager | Minh Phát, chờ gán chi nhánh |
| staff.activated@demo.local | Service Manager | HCM, đã kích hoạt từ lời mời mẫu |

`tenant.admin.thanhdat@demo.local` thuộc doanh nghiệp **Thiết bị Thành Đạt** (`TD-TECH`) và có trạng thái **Chờ kích hoạt**, nên chưa dùng để đăng nhập.

Đăng nhập `tenant.admin@demo.local` với mã `MP`, rồi mở **Quản trị doanh nghiệp → Người dùng → Lời mời nhân viên**.

| Email mẫu | Chi nhánh | Tình huống |
| --- | --- | --- |
| `staff.invited@demo.local` | Đà Nẵng | Đã gửi email, đang chờ kích hoạt. Có thể thu hồi để demo. |
| `staff.activated@demo.local` | Hồ Chí Minh | Đã gửi email, đã kích hoạt. Đăng nhập bằng `SEED_DEMO_PASSWORD`. |
| `staff.expired@demo.local` | Hồ Chí Minh | Lời mời hết hiệu lực, tài khoản vẫn chờ kích hoạt. |

Trạng thái gửi email của các tài khoản này là dữ liệu mô phỏng. Seed không gửi thư thật. `demo:seed` bổ sung các lời mời mẫu trong lần chạy đầu của bộ seed mới và giữ kết quả thu hồi khi chạy lại. `demo:reset` phục hồi cả ba tình huống.

## Dữ liệu và kịch bản

- 2 chi nhánh, mỗi chi nhánh có đội dịch vụ và kho mẫu. Có thêm 3 tài khoản để demo trạng thái lời mời nhân viên.
- 3 khách hàng, 6 cơ sở, 30 vị trí, 5 người liên hệ và 4 liên kết tài khoản khách. Cây vị trí mẫu có cả **Tòa nhà → Tầng → Phòng** và **Khu vực → Phòng**. Ở An Phúc, cơ sở HCM có khu kỹ thuật trong tòa nhà, còn cơ sở Đà Nẵng có khu kỹ thuật riêng. Chạy lại seed sẽ bổ sung vị trí mẫu còn thiếu. Cấu trúc đầy đủ theo mẫu có sẵn sau reset.
- Danh mục 14 model thiết bị điện gia dụng (7 loại). Hai model dùng cho các ca dịch vụ nền là điều hòa Daikin và tủ lạnh Panasonic. Sáu thiết bị của các ca dịch vụ giữ nguyên. Hai máy phục vụ demo bàn giao/phân bổ và bốn máy theo lô nâng tổng số lên 12 thiết bị. Các ca lịch sử và tiến trình đã có được giữ nguyên khi chạy lại.
- Danh mục model và bảo hành được nhập trước qua API catalogue, không nạp serial. Serial chỉ ghi nhận khi bàn giao. Hai gói BT-DD-AC-DAI-01-6T và BT-DD-AC-DAI-01-3T được tạo theo model, giá lần lượt 600.000 và 1.200.000 VND/thiết bị; mỗi gói có kế hoạch cơ bản ở kỳ lẻ và chuyên sâu ở kỳ chẵn. Khi nhập lô, backend đối chiếu danh mục và lấy gói đã chọn. Lô MP-LO-01 gồm 2 máy US-100 bảo hành 12 tháng, bảo trì 2 lần; MP-LO-02 có 1 máy US-100 bảo hành 24 tháng, bảo trì 4 lần; MP-LO-03 có 1 máy bơm không kèm bảo hành/bảo trì. Các phiên bản chính sách cũ được giữ để tra cứu lịch sử.
- 3 kỹ năng, 4 hồ sơ Technician, 2 kho, 3 loại phụ tùng và 6 dòng tồn kho.
- 7 yêu cầu dịch vụ, 2 dự toán với 3 dòng chi phí mỗi dự toán, 5 lệnh công việc, 2 báo cáo hoàn tất, 8 kế hoạch và 2 kỳ bảo trì. Sáu kế hoạch công việc của gói có kỳ đầu trong tương lai; seed không tạo thêm Work Order ngay cho các kế hoạch này. Một yêu cầu tại Xưởng lắp ráp Hòa Long đang chờ phân bổ chi nhánh.
- 4 hồ sơ nhập theo lô và 2 hồ sơ đăng ký hoàn tất sử dụng lại thiết bị và kế hoạch đã có; không sinh thêm thiết bị hoặc lịch bảo trì trùng.
- 3 PDF thật trên MinIO: ghi chú kỹ thuật nội bộ của ca đang sửa, hai biên bản được công khai cho khách hàng trong báo cáo hoàn tất.
- Lịch sử, assignment, nhật ký, giao dịch kho và thông báo phát sinh từ luồng xử lý, không giới hạn giả tạo ở 2–3 dòng.
- Hồ sơ doanh nghiệp Thành Đạt có đủ dữ liệu pháp lý. Bốn hợp đồng minh họa sắp hết hạn, chưa hiệu lực, hết hạn và chấm dứt. Hợp đồng `TD-001` có lịch sử gia hạn và một bản PDF để tải thử. [Kịch bản quản trị doanh nghiệp](vendor-administration.md)

| Yêu cầu | Chi nhánh | Trạng thái ban đầu |
| --- | --- | --- |
| Hình ảnh siêu âm bị nhiễu | HCM | SR NEW, dành để trình diễn trực tiếp |
| Áp suất bơm không ổn định | HCM | SR PROCESSING, WO IN_PROGRESS, cấp 2 bộ lọc |
| Máy siêu âm không lên nguồn | HCM | SR CLOSED, WO COMPLETED, khách đã xác nhận |
| Máy bơm phát tiếng ồn | Đà Nẵng | SR NEW, máy còn bảo hành |
| Máy siêu âm khởi động chậm | Đà Nẵng | SR AWAITING_CUSTOMER_APPROVAL, dự toán SENT |
| Máy bơm mất nguồn | Đà Nẵng | Ngoài bảo hành; dự toán APPROVED, WO hoàn tất, dùng 1 cầu chì và trả 1 cầu chì |

WO bảo trì HCM ở CREATED để demo phân công; WO bảo trì Đà Nẵng ở ASSIGNED để demo nhận việc. Mọi ca mới lưu timestamp thực tế của lần chuẩn bị dữ liệu; seed không giả mạo thời điểm người dùng đã thao tác. Ngày bảo hành/dự toán và lịch ban đầu tính theo ngày đầu tiên seed, giữ nguyên khi chạy lại.

Tồn sau seed sạch:

| Phụ tùng | HCM | Đà Nẵng | Ngưỡng tối thiểu |
| --- | ---: | ---: | ---: |
| LOC-01 — Lõi lọc thiết bị | 12 | 8 | 5 |
| CC-5A — Cầu chì 5A | 20 | 2 | 5 |
| CB-AS01 — Cảm biến áp suất | 0 | 6 | 3 |

Số tồn được tính từ nhập đầu kỳ và giao dịch cấp/trả, không ghi đè trực tiếp để khớp bảng. Notification bootstrap, sự kiện tồn thấp và thông báo ca dịch vụ chạy qua broker thật.

## Chạy lại và reset

`pnpm demo:seed` bổ sung dữ liệu thiếu và giữ hồ sơ đã thao tác, số tồn, ngày bảo hành, mật khẩu/role tài khoản hiện có, chi nhánh nhân viên và cấu hình site đã đổi. Tiến trình seed dang dở được ghi trong `.local/demo/`, gắn với bộ database đích, không chứa token/mật khẩu và bị Git ignore. Seed được khóa để hai process không tạo tình huống trùng đồng thời.

Muốn thay **toàn bộ dữ liệu local thuộc dự án** bằng trạng thái ban đầu, sao lưu những dữ liệu cần giữ và dừng backend đang chạy bằng `Ctrl+C`. Giữ Docker Desktop chạy, rồi chạy tại thư mục gốc:

```sh
pnpm infra:up
pnpm demo:reset
pnpm dev:backend
# Mở terminal khác nếu web đang tắt.
pnpm dev:web
```

Lệnh reset xóa dữ liệu ứng dụng trong đúng tám `<service>_db`, giữ migration/schema và nạp lại catalog quyền. Nó từ chối production/staging, host DB từ xa, tên DB lạ hoặc backend đang kết nối; không đụng DB dự án khác. Nó dọn message cũ của các queue dự án khi consumer đã dừng. Bucket MinIO không bị xóa toàn bộ; các tệp cũ không còn bản ghi tham chiếu sẽ không xuất hiện trong ứng dụng. Đăng xuất tài khoản cũ và đăng nhập lại sau reset.

## Kiểm tra

`pnpm test:demo-seed` chạy guard tests và kiểm thử tích hợp trên tám `*_test_db`. Bộ kiểm thử đăng nhập 16 tài khoản, kiểm tra quyền theo chi nhánh và khách hàng, hợp đồng, lời mời, hàng chờ quản trị, tồn kho và báo cáo. Các lần seed lại kiểm tra dữ liệu không bị nhân đôi và các thao tác đã thực hiện được giữ, kể cả thu hồi lời mời nhân viên. Không chạy song song với các bộ kiểm thử dùng TRUNCATE trên cùng DB.

Khi dùng thiết bị Android thật, đặt `MINIO_PUBLIC_ENDPOINT` thành địa chỉ LAN mà điện thoại truy cập được. Seed uploader tự tạo ticket cho origin nội bộ; backend thông thường vẫn ký URL theo `.env` và không sửa host của URL đã ký.

## Tên và mã nghiệp vụ

Doanh nghiệp Minh Phát có mã đăng nhập `MP`. Khách hàng dùng `BV-AP` (Bệnh viện An Phúc), `CK-HL` (Cơ khí Hòa Long); site `AP-HCM`, `AP-DN`, `HL-HCM`, `HL-DN`; thiết bị `SA-001`–`SA-003`, `MB-001`–`MB-003`; nhân viên `KT001`–`KT004`; kho `K-HCM`, `K-DN`; phụ tùng `LOC-01`, `CC-5A`, `CB-AS01`. Họ tên tài khoản là tên người, không ghép vai trò/chi nhánh. Email đăng nhập và mật khẩu hiện có giữ nguyên.

Nếu đã có bộ seed cũ, chạy `pnpm demo:seed` để đổi các nhãn mặc định cũ tại chỗ. Không cần reset DB: ID, trạng thái yêu cầu/WO, số tồn, ngày bảo hành và nội dung đã tự sửa được giữ. Chính sách đã publish và snapshot lịch sử không bị sửa; seed mới không tạo hoặc phát hành chính sách model; điều khoản theo lô được nhập riêng. Khóa tình huống nội bộ giữ ổn định để không tạo trùng hồ sơ hoặc xuất phụ tùng lần nữa.


## Địa chỉ thiết bị và cấp vị trí còn thiếu

Địa chỉ đường/phố là `Customer Site.address`. Vị trí bên trong cơ sở lấy theo `locationId` và các `parentId` thực tế; không lấy địa chỉ công ty khách hàng để thay cho địa chỉ cơ sở.

| Thiết bị theo lô | Cấp hiển thị |
| --- | --- |
| SA-LO-001 | Tòa nhà A → Tầng 1 → Phòng 101 |
| SA-LO-002 | Tòa nhà A → Tầng 1; không thêm phòng |
| SA-LO-003 | Khu kỹ thuật; không thêm tòa nhà hoặc tầng |
| MB-LO-001 | Chỉ địa chỉ cơ sở; không có vị trí bên trong |

Dropdown vị trí, danh sách thiết bị, hồ sơ thiết bị và vị trí Work Order nối các tên có dữ liệu theo quan hệ cha–con. Tên cấp rỗng được bỏ qua. Thông báo không tải được dữ liệu vẫn được giữ để phân biệt lỗi truy vấn với một cấp thực sự không có dữ liệu. Địa chỉ Work Order luôn theo site/location đã lưu trên lệnh, kể cả khi thiết bị đã chuyển sang nơi khác.


Bộ seed mới dùng [danh mục và gói dịch vụ theo model](model-service-catalogue.md). Chạy lại seed thông thường giữ lịch sử và các lô đã hoàn tất của bộ cũ; các số đếm 8 kế hoạch mô tả bộ mới tạo đầy đủ. Không tự chuyển các cam kết lịch sử sang gói mới.

Mẫu mới dùng hai file riêng tại `outputs/servio-hai-file-dien-gia-dung-20261211/`. Demo seed bổ sung 14 model và các gói bảo trì 3T/6T qua API cấu hình; file 01 Excel chỉ nhập bảo hành. File 02 chứa 50 máy gia dụng đã bàn giao, tham chiếu gói theo model, không chép lại điều khoản. Xem `model-service-catalogue.md` để thực hiện đúng thứ tự.
