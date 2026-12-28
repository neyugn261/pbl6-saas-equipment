# Bộ dữ liệu demo hai chi nhánh

> Nhân viên cần quyền ACTIVE tại cơ sở của máy để báo lỗi bằng QR. An Phúc có sẵn quản lý tại HCM và Đà Nẵng. Nếu đã tạo cơ sở Cần Thơ, seed để trống vị trí quản lý cho phần demo mời mới và giữ nguyên phân công đã có. Cơ sở chưa có quản lý gửi báo lỗi thẳng đến Customer Admin.

Để demo luồng **seed → file 1 thêm model → tạo gói → file 2 thêm thiết bị/khách hàng → Tenant Admin mời đại diện**, dùng [hướng dẫn demo catalogue](catalogue-demo-walkthrough.md). Hai file tải trên UI hiện dùng 4 model (3 mới, 1 trùng) và 6 thiết bị.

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

Minh Phát dùng mã doanh nghiệp `MP`. Đăng nhập bằng email của tài khoản. Mật khẩu lấy từ `SEED_DEMO_PASSWORD`, không ghi mật khẩu thật vào repository.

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
| customer.user@demo.local | Customer User | An Phúc AP-HCM |
| manager.hcm@demo.local | Customer Site Manager | An Phúc AP-HCM |
| manager.dn@demo.local | Customer Site Manager | An Phúc AP-DN |
| member.ap@demo.local | Customer User | An Phúc AP-DN |
| factory.admin@demo.local | Customer Admin | Cơ khí Hòa Long |
| factory.user@demo.local | Customer User | Cơ khí Hòa Long |
| binhminh.admin@demo.local | Customer Admin | Vận tải Bình Minh, đã kích hoạt trong seed mới |
| staff.activated@demo.local | Service Manager | HCM, đã kích hoạt từ lời mời mẫu |

`tenant.admin.thanhdat@demo.local` thuộc doanh nghiệp **Thiết bị Thành Đạt** (`TD-TECH`) và có trạng thái **Chờ kích hoạt**, nên chưa dùng để đăng nhập.

Đăng nhập `tenant.admin@demo.local`, rồi mở **Quản lý doanh nghiệp → Nhân sự → Lời mời nhân viên**.

| Email mẫu | Chi nhánh | Tình huống |
| --- | --- | --- |
| `staff.invited@demo.local` | Đà Nẵng | Đã gửi email, đang chờ kích hoạt. Có thể thu hồi để demo. |
| `staff.activated@demo.local` | Hồ Chí Minh | Đã kích hoạt, xem trong danh sách nhân viên. Đăng nhập bằng `SEED_DEMO_PASSWORD`. |
| `staff.expired@demo.local` | Hồ Chí Minh | Lời mời hết hiệu lực, tài khoản vẫn chờ kích hoạt. |

Trạng thái gửi email của các tài khoản này là dữ liệu mô phỏng. Seed không gửi thư thật. `demo:seed` bổ sung các lời mời mẫu trong lần chạy đầu của bộ seed mới và giữ kết quả thu hồi khi chạy lại. `demo:reset` phục hồi cả ba tình huống.

## Dữ liệu và kịch bản

- 2 chi nhánh, mỗi chi nhánh có đội dịch vụ và kho mẫu. Có thêm 3 tài khoản để demo trạng thái lời mời nhân viên.
- 3 khách hàng, 6 cơ sở, 30 vị trí, 5 người liên hệ và 8 liên kết tài khoản khách. Cây vị trí mẫu có cả **Tòa nhà → Tầng → Phòng** và **Khu vực → Phòng**. Ở An Phúc, cơ sở HCM có khu kỹ thuật trong tòa nhà, còn cơ sở Đà Nẵng có khu kỹ thuật riêng. Chạy lại seed sẽ bổ sung vị trí mẫu còn thiếu. Cấu trúc đầy đủ theo mẫu có sẵn sau reset.
- Danh mục 14 model thiết bị điện gia dụng (7 loại). Hai model dùng cho các ca dịch vụ nền là điều hòa Daikin và tủ lạnh Panasonic. Tổng cộng 12 thiết bị, tất cả có lô tiếp nhận, ngày bàn giao, lựa chọn bảo hành và bảo trì rõ ràng. Tenant Admin nhập sáu lô dịch vụ `MP-DV-...`, gồm ba lô bán tại TP.HCM và ba lô bán tại Đà Nẵng. Hai máy quản lý doanh nghiệp dùng `MP-QT-...`, bốn máy nhập lô dùng `MP-LO-01/02/03`. Giữ các ca còn bảo hành, hết hạn và không kèm bảo hành để trình diễn.
- Mỗi model có gói 3T/6T, 12 tháng, giá 1.200.000/600.000 VND. Hai gói `BT-...-DEMO` phục vụ lịch tự động: 12 tháng, 3 tháng/lần, một kế hoạch công việc áp dụng cho cả 4 lần. Lô MP-LO-01 có 2 điều hòa Daikin chọn 6T; MP-LO-02 có 1 điều hòa chọn 3T; MP-LO-03 có 1 tủ lạnh Panasonic có bảo hành, không chọn bảo trì. Cả ba lô này có bảo hành 24 tháng. Các lô dịch vụ `MP-DV-...` ghi mốc quyền lợi lịch sử riêng để giữ các ca còn hạn/hết hạn, không dùng mặc định hiện hành để sửa lịch sử. Tổng cộng 5 máy chọn gói và 7 máy không chọn gói.
- 3 kỹ năng, 4 hồ sơ Technician, 2 kho, 3 loại phụ tùng và 6 dòng tồn kho.
- 10 yêu cầu dịch vụ, 8 lệnh sửa chữa, 2 lệnh bảo trì, 2 báo cáo hoàn tất, 8 kế hoạch và 2 kỳ bảo trì. Hai ca tính phí dùng báo giá trực tiếp trên lệnh sửa chữa.
- 12 hồ sơ tiếp nhận hoàn tất có thông tin lô. Không tạo thêm hồ sơ bàn giao thủ công của luồng cũ; khách hàng có tài khoản sẵn xem thiết bị đã bàn giao theo bên bán. Chạy lại bộ seed mới không sinh thêm thiết bị, quyền lợi hoặc lịch bảo trì trùng.
- MinIO có 3 PDF và 3 ảnh PNG đóng dấu DEMO. Ảnh mô phỏng một lần ký báo giá và hai lần ký nghiệm thu độc lập, chỉ dùng trong seed.
- Lịch sử, assignment, nhật ký, giao dịch kho và thông báo phát sinh từ luồng xử lý, không giới hạn giả tạo ở 2–3 dòng.
- Hồ sơ doanh nghiệp Thành Đạt có đủ dữ liệu pháp lý. Bốn hợp đồng minh họa sắp hết hạn, chưa hiệu lực, hết hạn và chấm dứt. Hợp đồng `TD-001` có lịch sử gia hạn và một bản PDF để tải thử. [Kịch bản quản trị doanh nghiệp](vendor-administration.md)

| Yêu cầu | Chi nhánh | Trạng thái ban đầu |
| --- | --- | --- |
| Điều hòa không làm mát | HCM | Mới tiếp nhận, dành để trình diễn phân công |
| Tủ lạnh cấp nước yếu | HCM | Được bảo hành, đang sửa, đã cấp 2 lõi lọc |
| Điều hòa không lên nguồn | HCM | Được bảo hành, không cần linh kiện, đã nghiệm thu |
| Tủ lạnh phát tiếng ồn | Đà Nẵng | Yêu cầu mới, máy còn thời hạn bảo hành |
| Điều hòa khởi động chậm | Đà Nẵng | Chờ ký tại chỗ, 1 cầu chì 25.000 ₫ và công 100.000 ₫. Chưa tạo phiếu kho |
| Tủ lạnh mất nguồn | Đà Nẵng | Đã ký báo giá 150.000 ₫, cấp 2 cầu chì, trả 1, đã nghiệm thu |
| Điều hòa báo lỗi cảm biến nhiệt độ | HCM | Đã giao KT001, 19:00–20:30 |
| Cánh đảo gió không xoay | HCM | Đã giao KT002, 09:00–10:30 ngày kế tiếp |
| Cửa tủ lạnh đóng không kín | Đà Nẵng | Đã giao KT003, 14:00–15:30 ngày kế tiếp |
| Dàn lạnh đóng tuyết | Đà Nẵng | Đã giao KT004, 19:00–20:30 |

**Bàn giao tại Hòa Long.** Máy `MB-HL-04` tại `HL-QN` đã được Tenant Admin nhập cho chi nhánh Đà Nẵng. Seed mới chưa có yêu cầu hay lệnh cho máy này. Đăng nhập `factory.admin@demo.local` để gửi yêu cầu, sau đó dùng `service.manager.dn@demo.local` để tiếp nhận và kiểm tra bảo hành trước khi tạo lệnh. Chạy lại seed giữ nguyên hồ sơ và phân công đã có.

**Thuê bao Minh Phát.** Seed bổ sung kỳ Basic 12 tháng cho hợp đồng demo `PBL6-DEMO-MP` chưa có điều khoản thương mại. Hai chi nhánh vượt hạn mức một chi nhánh của Basic theo danh mục mẫu. Tenant Admin xem mức sử dụng, sao chép số liệu hoặc mở đề xuất nâng cấp từ bàn làm việc. Seed không tự gửi đề xuất. Các kỳ đã cấu hình và giá gói do quản trị nền tảng chỉnh sửa được giữ nguyên.

Bảng mô tả bộ seed sạch. Trên dữ liệu cũ, `pnpm demo:seed` giữ tiến độ, chuyển lệnh đang sửa về bước chẩn đoán tại chỗ và giữ nguyên lịch sử đã đóng. Phiếu mới chỉ yêu cầu phần còn thiếu sau khi trừ lượng kỹ thuật viên đang giữ.

WO bảo trì HCM ở CREATED để demo phân công; WO bảo trì Đà Nẵng ở ASSIGNED để demo nhận việc. Mọi ca mới lưu timestamp thực tế của lần chuẩn bị dữ liệu; seed không giả mạo thời điểm người dùng đã thao tác. Ngày bảo hành/dự toán và lịch ban đầu tính theo ngày đầu tiên seed, giữ nguyên khi chạy lại.

**Xem lịch kỹ thuật viên.** Quản lý dịch vụ HCM mở yêu cầu “Điều hòa không làm mát”, tiếp nhận nếu còn mới và chọn KT001. Bấm ngày có chấm màu để xem danh sách công việc theo giờ Việt Nam. Trong bộ mới, KT001 và KT004 có hai ca trong ngày tạo dữ liệu, từ 14:00 đến 15:30 và từ 19:00 đến 20:30. KT002 và KT003 có ca vào ngày kế tiếp. KT003 còn có ca bảo trì từ 08:00 đến 09:30 vào ngày của kỳ bảo trì.

Chạy lại `pnpm demo:seed` giữ nguyên các ca đã tạo. Với bộ cũ, phần lịch bổ sung giờ cho hai lệnh đang làm chưa có giờ và lệnh bảo trì Đà Nẵng còn mốc mặc định lúc nửa đêm. Nếu khung giờ dự kiến bị trùng, seed tìm ngày tiếp theo còn trống. Lệnh đã đóng, đã hủy hoặc chưa phân công không xuất hiện trên lịch đặt ca.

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

`pnpm test:demo-seed` chạy guard tests và kiểm thử tích hợp trên tám `*_test_db`. Bộ kiểm thử đăng nhập 19 tài khoản, kiểm tra quyền theo chi nhánh và khách hàng, hợp đồng, lời mời, chi nhánh bán và chi nhánh tiếp nhận, tồn kho và báo cáo. Các lần seed lại kiểm tra dữ liệu không bị nhân đôi và các thao tác đã thực hiện được giữ, kể cả thu hồi lời mời nhân viên. Không chạy song song với các bộ kiểm thử dùng TRUNCATE trên cùng DB.

Khi dùng thiết bị Android thật, đặt `MINIO_PUBLIC_ENDPOINT` thành địa chỉ LAN mà điện thoại truy cập được. Seed uploader tự tạo ticket cho origin nội bộ; backend thông thường vẫn ký URL theo `.env` và không sửa host của URL đã ký.

## Tên và mã nghiệp vụ

Doanh nghiệp Minh Phát có mã doanh nghiệp `MP`. Khách hàng dùng `BV-AP` (Bệnh viện An Phúc), `CK-HL` (Cơ khí Hòa Long); site `AP-HCM`, `AP-DN`, `HL-HCM`, `HL-DN`; thiết bị `SA-001`–`SA-003`, `MB-001`–`MB-003`; nhân viên `KT001`–`KT004`; kho `K-HCM`, `K-DN`; phụ tùng `LOC-01`, `CC-5A`, `CB-AS01`. Họ tên tài khoản là tên người, không ghép vai trò/chi nhánh. Email đăng nhập và mật khẩu hiện có giữ nguyên.

Nếu đã có bộ seed cũ thiếu hồ sơ lô, cần dừng backend và chủ động chạy `pnpm demo:reset` trên dữ liệu demo có thể bỏ để chuyển sang bộ mẫu đầy đủ. Seed dừng khi gặp profile cũ, không tự ghi đè lịch sử/quyền lợi đang có. Sau khi chuyển đổi, chạy `pnpm demo:seed` bình thường sẽ giữ ID, tiến trình yêu cầu/WO, số tồn và nội dung đã tự sửa; không cần reset mỗi lần khởi động.


## Địa chỉ thiết bị và cấp vị trí còn thiếu

Địa chỉ đường/phố là `Customer Site.address`. Vị trí bên trong cơ sở lấy theo `locationId` và các `parentId` thực tế; không lấy địa chỉ công ty khách hàng để thay cho địa chỉ cơ sở.

| Thiết bị theo lô | Cấp hiển thị |
| --- | --- |
| SA-LO-001 | Tòa nhà A → Tầng 1 → Phòng 101 |
| SA-LO-002 | Tòa nhà A → Tầng 1; không thêm phòng |
| SA-LO-003 | Khu kỹ thuật; không thêm tòa nhà hoặc tầng |
| MB-LO-001 | Chỉ địa chỉ cơ sở; không có vị trí bên trong |

Dropdown vị trí, danh sách thiết bị, hồ sơ thiết bị và vị trí Work Order nối các tên có dữ liệu theo quan hệ cha–con. Tên cấp rỗng được bỏ qua. Thông báo không tải được dữ liệu vẫn được giữ để phân biệt lỗi truy vấn với một cấp thực sự không có dữ liệu. Địa chỉ Work Order luôn theo site/location đã lưu trên lệnh, kể cả khi thiết bị đã chuyển sang nơi khác.


Bộ seed mới dùng [danh mục và gói dịch vụ theo model](model-service-catalogue.md). Số đếm 8 kế hoạch mô tả bộ mới tạo đầy đủ; hai kế hoạch demo lịch tự động có giới hạn 4 lần, sáu kế hoạch còn lại đến từ việc mapping gói của các lô. Không tự chuyển cam kết lịch sử của người dùng sang gói mới.

Các mẫu nhập luồng cũ đã được loại bỏ. Bộ demo thao tác mới tải trực tiếp từ UI: file 01 có 3 model mới và 1 model trùng; file 02 có 6 thiết bị của khách hàng cũ và mới. Xem [hướng dẫn demo catalogue](catalogue-demo-walkthrough.md) để biết các mã gói cần tạo và kết quả kỳ vọng.

### Demo hỗ trợ liên kho

Sau khi chạy `pnpm demo:seed`, dùng hai phiên trình duyệt riêng với email từng tài khoản và mật khẩu `SEED_DEMO_PASSWORD`. Đăng nhập `inventory@demo.local` tại Kho HCM, chọn phụ tùng còn tồn ở Đà Nẵng (ví dụ `LOC-01` trong dữ liệu ban đầu) và gửi phiếu hỗ trợ đến Kho Đà Nẵng. Đăng nhập `inventory.dn@demo.local` tại Kho Đà Nẵng để xử lý phiếu, sau đó về phiên Kho HCM để xác nhận nhận hàng.

## Bảng giá homepage trên máy thành viên

Git đồng bộ code; dữ liệu PostgreSQL và `.env` vẫn riêng trên từng máy.

Sau khi cập nhật code và cài dependency, kiểm tra `.env` theo `.env.example` (không ghi đè `.env` đang dùng). Bật Docker Desktop, rồi chạy ở thư mục repository:

```powershell
pnpm infra:up
pnpm dev:backend
```

Ở terminal khác:

```powershell
pnpm dev:web
```

`dev:backend` và `dev:organization` chạy migration rồi khởi tạo danh mục demo **trước** khi service nhận request. Các gói Basic/Standard/Premium dùng chung nguồn `scripts/demo/subscription-plans.json`. Chỉ thêm mã gói chưa có, không đổi giá/hạn mức và không bật lại gói đã tắt. Bước này không tạo khách hàng, tài khoản, hợp đồng hoặc gửi email; không phụ thuộc việc seed Work Order/Inventory thành công. Seed toàn hệ thống cũng tạo danh mục ngay sau migration. Không dùng các lệnh dev này với `NODE_ENV` khác `development` (có thể để trống khi chạy local).

Nếu backend đang chạy và chỉ cần bổ sung gói thiếu, có thể chạy riêng:

```powershell
pnpm --filter organization-service db:seed:plans
```

Cần migration Organization đã áp dụng và `ORGANIZATION_DATABASE_URL` đúng. Lệnh sẽ báo lỗi nếu không kết nối được DB; không thay bằng bảng giá giả trong frontend.

Nếu chưa thấy bảng giá, mở `http://localhost:5173/gateway/api/organization/public/plans?page=1&pageSize=100` (đường mặc định khi chưa đổi `VITE_GATEWAY_API_URL`):

| Kết quả | Cách xử lý |
|---|---|
| HTTP 200, `items` có gói | Nhấn **Thử lại** tại bảng giá; kiểm tra tab đang dùng đúng server/frontend. |
| HTTP 200, `items: []` | Kiểm tra đúng DB và trạng thái gói tại **Gói thuê bao**. Gói đã tắt không được seed tự bật lại. |
| HTTP 502/503 hoặc không kết nối | Kiểm tra Gateway, Organization, Docker và proxy/URL trong `.env`; chờ backend khởi động xong rồi bấm **Thử lại**. |
| HTTP 500 | Xem log Organization; kiểm tra kết nối PostgreSQL và migration. |
| HTTP 200 nhưng trả HTML | Kiểm tra `VITE_GATEWAY_API_URL`/reverse proxy; API phải trả JSON, không phải trang index của Vite. |

Homepage, trang bảng giá, đăng ký và đăng nhập dùng bộ màu sáng riêng dù hệ điều hành bật chế độ tối; không cần đổi theme Windows. Khi backend lỗi, UI giữ thông báo và nút thử lại thay vì báo danh mục trống. Khi backend hoạt động trở lại, có thể tải lại danh mục mà không cần đăng nhập.

Kiểm tra hồi quy màu: mở `http://localhost:5173/test/fixtures/public-theme.html` khi chạy Vite. Khối “Tối kế thừa” cố tình đặt bộ biến màu tối của CSS cũ ở phần tử cha; các tiêu đề Servio vẫn phải tối và nút chính vẫn phải có chữ trắng.

Cửa đăng nhập: Platform Admin dùng `/platform/login`; các vai trò doanh nghiệp/khách hàng dùng `/login` với email và mật khẩu. Không còn ô chọn tài khoản nền tảng.

### Báo lỗi QR theo nhóm

Sau khi nạp dữ liệu mẫu, chạy `pnpm --filter asset-service db:migrate` và `node --env-file=.env scripts/demo/qr-reports.cjs` tại thư mục gốc. Script chỉ dùng database local, in liên kết theo QR thực tế và không nhân đôi lượt khi chạy lại. SA-001 có 4 lượt, SA-002 có 12 lượt, MB-001 có cảnh báo an toàn. Cảnh báo hơn 10 lượt trong một giờ tự hết khi dữ liệu đã cũ.

Dùng hai trình duyệt khác nhau để gửi cùng loại sự cố. Mở /portal/public-qr-inquiries bằng Customer Admin hoặc Customer Site Manager đúng cơ sở. Chọn đóng nội bộ, từ chối hoặc xác nhận chuyển nhà cung cấp. Chỉ phần mô tả đã xác nhận được gửi kèm yêu cầu sửa chữa. Mỗi lượt bổ sung có thông tin liên hệ riêng. Khi nhân viên xác minh hoặc từ chối, lần báo sau tạo nhóm mới. Lượt báo không phải số người duy nhất. Redis giới hạn 30 lần đọc và 5 lần gửi mỗi phút theo IP và mã QR. Khi Redis không khả dụng, bộ đếm tạm chạy riêng trên từng tiến trình. Chỉ mở Asset qua Gateway để tránh tin cậy header từ client trực tiếp.
