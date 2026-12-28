# Servio · PBL6

Servio giúp doanh nghiệp bán thiết bị tiếp nhận báo lỗi, kiểm tra bảo hành, điều phối kỹ thuật viên, quản lý phụ tùng và bảo trì định kỳ. Web dùng React, ứng dụng kỹ thuật viên dùng Flutter. API Gateway kết nối 8 dịch vụ NestJS, mỗi dịch vụ sở hữu một database PostgreSQL riêng.

[Hướng dẫn theo vai trò](docs/user-guide/README.md) · [Kịch bản demo](docs/user-guide/end-to-end-demo.md) · [Kiến trúc và API](docs/README.md) · [Đóng góp](CONTRIBUTING.md)

## Cài đặt lần đầu

Cần Node.js ≥ 24.9, pnpm 11.26.0 và Docker Compose. Chạy tại thư mục gốc của repository.

```bash
pnpm install
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Trên PowerShell dùng `Copy-Item .env.example .env`. Chỉ tạo file khi chưa có `.env`. Gán chuỗi vừa sinh cho `JWT_ACCESS_SECRET` và đặt `SEED_DEMO_PASSWORD` riêng, tối thiểu 8 ký tự. Giữ bí mật các giá trị này.

### Chọn dữ liệu demo

Chạy `pnpm infra:up` để mở PostgreSQL, RabbitMQ, Redis và MinIO. Dừng backend trước khi nạp dữ liệu.

- **Demo chung** — Chạy `pnpm demo:seed`. Xem [tài khoản và kịch bản](docs/user-guide/demo-data.md).
- **Điện lạnh Bảo Khương** — Trên máy mới, chạy lần lượt các lệnh dưới đây. Xem [hướng dẫn BK](scripts/demo/bk/README.md) và [danh sách tài khoản](scripts/demo/bk/data.json).

```bash
pnpm build:packages
pnpm db:migrate
pnpm --filter identity-service db:seed
pnpm --filter organization-service db:seed:plans
pnpm demo:bk
pnpm demo:bk:verify --strict
```

**Máy đã có dữ liệu** — Sao lưu trước khi nâng cấp. Cả `pnpm dev:backend` và `pnpm demo:seed` đều chạy migration. Migration `20261228000100_periodic_maintenance_only` xóa yêu cầu bảo trì ngoài lịch và đưa báo lỗi liên quan về chờ xử lý. Đọc [SQL Service Request](apps/service-request-service/prisma/migrations/20261228000100_periodic_maintenance_only/migration.sql) và [SQL Work Order](apps/workorder-service/prisma/migrations/20261228000100_periodic_maintenance_only/migration.sql) trước khi áp dụng. `pnpm demo:reset` xóa dữ liệu ứng dụng của mọi tenant.

## Chạy khi phát triển

Mở hai terminal tại thư mục gốc, chạy `pnpm dev:backend` và `pnpm dev:web`. Truy cập [Web](http://localhost:5173), [Gateway](http://localhost:3000/health) hoặc [tài liệu API](http://localhost:3000/docs).

| Người dùng | Đường dẫn | Tài khoản BK mẫu |
| --- | --- | --- |
| Platform Admin | `/platform/login` | `platform.admin@servio.vn` |
| Tenant Admin | `/login` | `tenat.admin@bk.vn` |
| Quản lý dịch vụ | `/login` | `service.dn@bk.vn` |
| Khách hàng | `/login` | `admin@av.example` |
| Kỹ thuật viên | [Ứng dụng Flutter](apps/mobile/README.md) | `hai.dn@bk.vn` |

Dùng mật khẩu đã đặt khi seed. Nếu màn hình yêu cầu mã doanh nghiệp, nhập `BK`. Platform Admin đăng nhập riêng.

## Chạy demo trên Linux

Cần Nginx với `/etc/nginx/mime.types` và `cloudflared` cho chế độ public. Dừng backend cũ, giải phóng cổng 3000–3008 và 8088. Các lệnh dưới đây kiểm tra migration, tự build khi cần và chờ 9 dịch vụ sẵn sàng.

| Lệnh | Mục đích |
| --- | --- |
| `pnpm demo:public --local` | Chạy tại `http://127.0.0.1:8088` |
| `pnpm demo:public` | Tạo Quick Tunnel với URL tạm thời |
| `pnpm demo:domain` | Bật Named Tunnel bằng token trong `.env` |
| `pnpm demo:domain --external-tunnel` | Dùng connector đang chạy sẵn |
| `pnpm demo:apk` | Build APK release với địa chỉ mặc định từ `DEMO_PUBLIC_URL` |

**Chỉ công khai dữ liệu demo.** Nếu connector bên ngoài đang trỏ vào cổng 8088, cả chế độ `--local` cũng có thể truy cập được từ Internet. Dừng connector trước khi thử riêng. Không mở cổng database, Redis, RabbitMQ hoặc MinIO ra Internet.

### Tên miền cố định

Trong Cloudflare Tunnel, tạo Published application cho hostname của bạn, để trống Path và đặt Service URL là `http://127.0.0.1:8088`. Chạy connector trên cùng máy với Nginx. Ví dụ cấu hình `.env` cho Servio

```dotenv
DEMO_PUBLIC_URL=https://servio.khuongdev.dpdns.org
CLOUDFLARE_TUNNEL_TOKEN=
```

Điền token nếu dùng `pnpm demo:domain`. Chờ `SERVER ONLINE` sau khi kiểm tra HTTPS. Script dùng cùng địa chỉ cho web, CORS, QR thiết bị và URL ký sẵn của MinIO. Ctrl+C dừng các tiến trình do script tạo. Docker và connector chạy riêng vẫn hoạt động.

- **Mobile** — Quét QR máy chủ trên terminal hoặc mở `.local/quick-tunnel/server.png`. Địa chỉ đã lưu được ưu tiên hơn cấu hình APK. Dùng bánh răng ở màn hình đăng nhập để đổi máy chủ.
- **Tem thiết bị** — Khi đổi tên miền, tải lại và in lại tem có URL cũ. Giữ nguyên token, tránh cấp lại QR chỉ để đổi địa chỉ.
- **Build và log** — Dùng `--force-build` để build lại hoặc `--skip-build` nếu đã có bản build phù hợp. Mặc định dùng HTTP/2, có thể chọn `--protocol=auto`. Log từng phiên nằm tại `.local/quick-tunnel/logs/`.

### Gửi email bằng Gmail

Khi chạy `pnpm demo:domain` hoặc `pnpm demo:public`, điền hai biến sau trong `.env`. Tạo [mật khẩu ứng dụng Google](https://myaccount.google.com/apppasswords) riêng cho Servio. Để trống cả hai nếu chưa dùng mail.

```dotenv
DEMO_GMAIL_USER=
DEMO_GMAIL_APP_PASSWORD=
```

- `pnpm mail:test` kiểm tra kết nối và xác thực. Thêm `--send` để gửi một thư về chính hộp thư gửi.
- Khởi động lại phiên demo sau khi đổi cấu hình. Khi SMTP hoạt động, các lời mời và yêu cầu đặt lại mật khẩu gửi thư thật cho người nhận. Liên kết mới dùng URL của phiên hiện tại.
- Giữ file khóa `.local/mail/activation.key` qua các lần chạy. Nếu đã đặt `IDENTITY_ACTIVATION_ENCRYPTION_KEY`, script ưu tiên khóa đó.
- Chỉ chọn một cách cấu hình Gmail demo hoặc [SMTP thủ công cho dev:backend](docs/user-guide/vendor-administration.md#gửi-thư-kích-hoạt-qua-gmail).

## Kiểm tra và xử lý sự cố

| Tình huống | Cách kiểm tra |
| --- | --- |
| Kiểm tra mã nguồn | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` |
| Kiểm tra script demo | `node --test scripts/demo/public.test.cjs` |
| Kiểm tra Flutter | Chạy `flutter analyze` và `flutter test` trong `apps/mobile` |
| Thiếu Prisma Client hoặc package nội bộ | Chạy `pnpm demo:build` |
| Thiếu bảng hoặc cột | Kiểm tra migration sau khi pull, sao lưu rồi chạy `pnpm db:migrate` |
| Tên miền trả 502 | Kiểm tra `http://127.0.0.1:8088/health` và giao thức HTTP trong route |
| Cloudflare báo 1033 | Kiểm tra connector của tunnel có đang chạy |

Xem thêm [phân quyền chi nhánh](docs/user-guide/branch-service-management.md), [QR và khách hàng](docs/user-guide/customer.md), [chính sách theo model](docs/user-guide/model-service-policies.md), [kho](docs/user-guide/inventory-staff.md) và [luồng hiện trường](docs/decisions/0034-onsite-service.md).
