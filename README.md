# 🛠️ PBL6 - SaaS Equipment Management

[Tài liệu hiện hành](docs/README.md) · [Demo theo vai trò](docs/user-guide/end-to-end-demo.md) · [Hướng dẫn khách hàng](docs/user-guide/customer.md)

Nền tảng SaaS quản lý bảo hành, bảo trì và điều phối kỹ thuật viên hiện trường cho các doanh nghiệp cung cấp thiết bị (multi-tenant). Đồ án chuyên ngành Công nghệ phần mềm (PBL6).

- Bối cảnh nghiệp vụ và quy tắc kiến trúc: [AGENTS.md](AGENTS.md)
- Thiết kế database gốc (xem thêm [mô hình thành viên và bàn giao](docs/erd/customer-site-members.md)): [ADR 0001](docs/decisions/0001-database-v3.1.md), [docs/erd/pbl6-schema-v3.1.sql](docs/erd/pbl6-schema-v3.1.sql)
- Quản trị doanh nghiệp và cấp tài khoản đại diện: [Hướng dẫn quản trị](docs/user-guide/vendor-administration.md)

## Mục lục

1. [Công nghệ và trạng thái](#1-công-nghệ-và-trạng-thái)
2. [Yêu cầu hệ thống](#2-yêu-cầu-hệ-thống)
3. [Cài công cụ](#3-cài-công-cụ) — [Ubuntu](#31-ubuntu-2204--2404) · [Windows](#32-windows-1011)
4. [Cài đặt dự án](#4-cài-đặt-dự-án)
5. [Chạy Identity Service](#5-chạy-identity-service)
6. [Chạy các thành phần khác](#6-chạy-các-thành-phần-khác)
7. [Kiểm tra (lint, test, build)](#7-kiểm-tra-lint-test-build)
8. [Xử lý sự cố](#8-xử-lý-sự-cố)
9. [Tài liệu liên quan](#9-tài-liệu-liên-quan)

## 1. Công nghệ và trạng thái

| Thành phần | Công nghệ |
|---|---|
| Backend | NestJS 12, TypeScript 6, Prisma 7, microservices |
| Web | React 19 + Vite |
| Mobile | Flutter |
| Hạ tầng | PostgreSQL 17, RabbitMQ, Redis, MinIO (Docker Compose) |

```text
apps/
  api-gateway/              :3000  scaffold
  identity-service/         :3001  ✅ auth (login/refresh/logout/me), claim customer_id, consumer tenant/membership events
  asset-service/            :3002  ✅ Equipment Model, Equipment, Warranty, QR và lịch sử; tenant/customer scope
  maintenance-service/      :3003  ✅ M2 Plan/Task API, scheduler, snapshot, WO inbox và lịch sử chi tiết
  workorder-service/        :3004  ✅ M2: Technician/Skill, WO, assignment/report/cancel; K6 Maintenance và consumer WO thay thế
  notification-service/     :3005  ✅ in-app inbox/count/read, recipient snapshot/bootstrap, event fan-out
  organization-service/     :3006  ✅ Tenant, Branch, Customer, Site, Location và membership
  service-request-service/  :3007  ✅ M1 API Service Request, RBAC tenant/customer, warranty snapshot và transactional outbox
  inventory-service/        :3008  ✅ M3 catalogue, stock/ledger, idempotency, LowStock, WO reservation issue/return, confirmed use/corrections
  web/                      :5173  React UI kết nối API qua Gateway
  mobile/                          Flutter Android Technician: WO/report/checklist, drafts, notifications, parts, uploads, calendar/profile/preferences
packages/                   thư viện dùng chung: service-kit, auth, event-contracts, testing (packages/README.md)
infrastructure/postgres/    init.sql (8 database của service), dev-databases.sql (shadow/test DB)
docs/                       SRS, ADR, ERD, API contract, kiến trúc (event, state machine)
```

Cả 8 service backend đều có Prisma migration cho database riêng (`0001_init` chép từ `docs/erd/pbl6-schema-v3.1.sql`; các migration tiếp theo thuộc từng service). Identity, Organization, Asset, Service Request và Work Order có API nghiệp vụ; các phần còn lại đang được triển khai theo ownership trong [CONTRIBUTING.md](CONTRIBUTING.md). Mỗi service đọc port riêng (`<SERVICE>_PORT` trong `.env`) và từ chối khởi động nếu biến môi trường sai.

Các service dùng chung `packages/` (build sẵn khi `pnpm install`): xác thực token và phân quyền theo catalog RBAC, phạm vi tenant/customer, định dạng lỗi `{code, message}`, log JSON có correlation id, `/health`, outbox/inbox và RabbitMQ. Quy trình làm việc nhóm: [CONTRIBUTING.md](CONTRIBUTING.md).

Seed/demo WO M2: [K7 — chuẩn bị dữ liệu và kịch bản](docs/demo/workorder-m2.md).
Contract attachment M3: [K8 — OpenAPI và bàn giao](docs/api/workorder-attachments.md).

Chi nhánh và vai trò dịch vụ: [ADR 0022](docs/decisions/0022-branch-service-management.md), [các giai đoạn và cách demo](docs/user-guide/branch-service-management.md). Service Manager đảm nhiệm tiếp nhận và điều phối trong chi nhánh; Tenant Admin xem và phân bổ toàn tenant.

## Bộ dữ liệu demo dùng chung

Người mới pull dự án: cấu hình `.env`, chạy `pnpm infra:up` rồi **`pnpm demo:seed`**. Lệnh tự build/migrate và chuẩn bị dữ liệu cho hai chi nhánh, luồng dịch vụ kỹ thuật và luồng quản trị doanh nghiệp. Sau đó chạy `pnpm dev:backend` và `pnpm dev:web`.

**Gói bảo trì demo MP** — Sau khi pull, máy đã có dữ liệu MP chỉ cần khởi động lại bằng `pnpm dev:backend`. Trong môi trường `NODE_ENV=development`, khi API sẵn sàng, lệnh tự cập nhật các mẫu cũ đã nhận diện và bổ sung gói thiếu trong danh mục đã seed. Máy mới cần chạy `pnpm demo:seed` theo hướng dẫn trên khi backend đang dừng. Không cần reset database. Bộ mẫu gồm 28 gói chu kỳ 3/6 tháng của 14 model thuộc 7 nhóm và 2 gói theo kịch bản bàn giao.

Nếu backend đang chạy, dùng `pnpm demo:sync:packages` tại thư mục gốc. Cần tài khoản Service Manager demo MP và `SEED_DEMO_PASSWORD` hợp lệ. Đặt `DEMO_SYNC_PACKAGES=false` để tắt đồng bộ. Các phiên bản đã ngừng, bản tùy chỉnh và cam kết đã chốt được giữ nguyên. Số phiên bản có thể khác nhau do lịch sử của mỗi máy. Thay đổi trực tiếp trên UI chỉ nằm trong database cục bộ. Để chia sẻ thay đổi tiếp theo qua Git, cập nhật dữ liệu mẫu trong `scripts/demo/appliance-packages.cjs`, `appliance-checklists.cjs`, `reception-fixtures.cjs` và thêm dấu nhận diện phiên bản cũ vào `legacy-package-fingerprints.json` trước khi phát hành mẫu mới.

**Bảng giá homepage:** `pnpm dev:backend` và `pnpm dev:organization` tự tạo các gói demo còn thiếu trong Organization DB trước khi mở service (chỉ môi trường development). Không cần seed hết luồng sửa chữa/kho để có bảng giá. Giá, hạn mức và trạng thái bật/tắt của gói đã có được giữ nguyên. Vẫn cần chạy Gateway + Organization + database; `pnpm dev:web` riêng không cung cấp dữ liệu gói. Xem [cách kiểm tra và khắc phục trên máy mới](docs/user-guide/demo-data.md#bảng-giá-homepage-trên-máy-thành-viên).

Để demo tạo tài khoản bằng địa chỉ email thật, dùng tài khoản quản trị demo hiện có và làm theo [hướng dẫn gửi thư kích hoạt qua Gmail](docs/user-guide/vendor-administration.md#gửi-thư-kích-hoạt-qua-gmail).

Muốn thay dữ liệu local bằng bộ demo sạch: dừng backend rồi chạy **`pnpm demo:reset`**. Chạy lại `demo:seed` thông thường giữ tiến trình và tồn kho. Xem [tài khoản, dữ liệu và hướng dẫn đầy đủ](docs/user-guide/demo-data.md). Đây là luồng chuẩn thay cho việc ghép từng seed cũ.

## 2. Yêu cầu hệ thống

| Công cụ | Phiên bản | Ghi chú |
|---|---|---|
| Git | bất kỳ | |
| Node.js | **24.9 trở lên** (khuyên dùng 24 LTS) | Jest cần tính năng `require(esm)` của Node 24 |
| pnpm | **11.26.0** | Đã khai báo trong `packageManager` của `package.json` |
| Docker | Docker Engine + Compose plugin (Ubuntu) / Docker Desktop (Windows) | Chạy PostgreSQL, RabbitMQ, Redis, MinIO |
| Flutter | Bản đi kèm Dart ≥3.13.3 | Chỉ cần nếu làm mobile; xem `apps/mobile/pubspec.yaml` |

Các cổng sẽ dùng: `5432` (PostgreSQL), `5672`/`15672` (RabbitMQ), `6379` (Redis), `9000`/`9001` (MinIO), `3000`–`3008` (services), `5173` (web). Nếu máy đã có PostgreSQL cài sẵn đang chiếm `5432`, xem [mục 8](#cổng-5432-đã-bị-chiếm).

## 3. Cài công cụ

### 3.1. Ubuntu (22.04 / 24.04)

```bash
# Git, curl
sudo apt update && sudo apt install -y git curl

# Node.js 24 qua nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc            # hoặc mở terminal mới (zsh: source ~/.zshrc)
nvm install 24
node -v                     # phải >= v24.9

# pnpm (đúng phiên bản dự án dùng)
corepack enable
corepack prepare pnpm@11.26.0 --activate
pnpm -v                     # 11.26.0

# Docker Engine + Compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# BẮT BUỘC: đăng xuất rồi đăng nhập lại (hoặc khởi động lại máy) để quyền docker có hiệu lực
docker compose version
```

### 3.2. Windows 10/11

Dùng **PowerShell**. Các lệnh `winget` có sẵn trên Windows 10 (bản mới) và Windows 11.

```powershell
# Git, Node.js 24 LTS, Docker Desktop
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Docker.DockerDesktop -e
```

Sau khi cài:

1. **Đóng và mở lại PowerShell** để nhận PATH mới, rồi kiểm tra `node -v` (phải ≥ v24.9).
2. Mở **Docker Desktop**, chọn backend **WSL 2** khi được hỏi, và chờ trạng thái *Engine running*. Docker Desktop phải đang chạy mỗi khi làm việc với dự án.
3. Cài pnpm:

```powershell
npm install -g pnpm@11.26.0
pnpm -v                     # 11.26.0
```

> Nếu PowerShell báo `running scripts is disabled on this system` khi gõ `pnpm`, chạy một lần:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

## 4. Cài đặt dự án

Các bước dưới đây giống nhau trên hai hệ điều hành; chỗ nào khác lệnh sẽ có hai tab **Ubuntu (bash)** và **Windows (PowerShell)**.

### 4.1. Clone và cài dependency

```bash
git clone https://github.com/neyugn261/pbl6-saas-equipment.git
cd pbl6-saas-equipment
git checkout develop
pnpm install
```

### 4.2. Tạo file `.env`

**Ubuntu (bash)**

```bash
cp .env.example .env
```

**Windows (PowerShell)**

```powershell
Copy-Item .env.example .env
```

Sinh một secret ngẫu nhiên (chạy được trên cả hai hệ điều hành):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Mở `.env` và sửa **hai** giá trị bắt buộc:

| Biến | Giá trị |
|---|---|
| `JWT_ACCESS_SECRET` | Chuỗi vừa sinh ở trên (≥ 32 ký tự). Service không khởi động nếu để `CHANGE_ME`. |
| `SEED_DEMO_PASSWORD` | Mật khẩu cho các tài khoản demo, **ít nhất 8 ký tự**. |

Các giá trị khác (database URL, port…) đã khớp với `docker-compose.yml`, không cần sửa khi chạy local.

### 4.3. Khởi động hạ tầng

```bash
pnpm infra:up
docker compose ps           # 4 container pbl6-* phải ở trạng thái Up
```

Kiểm tra PostgreSQL đã mở cổng ra máy (cột PORTS phải có `0.0.0.0:5432->5432/tcp`):

```bash
docker ps --filter name=pbl6-postgres
```

Nếu cột PORTS trống, xem [mục 8](#cổng-5432-đã-bị-chiếm).

### 4.4. Database

Lần đầu khởi động (volume còn trống), PostgreSQL tự chạy hai script:

- `init.sql` — 8 database của các service (`identity_db`, `organization_db`, …)
- `dev-databases.sql` — shadow database `<service>_shadow_db` (cho `migrate dev` / drift check) và `<service>_test_db` của Identity, Organization, Asset, Service Request, Maintenance, Work Order (cho e2e test)

Nếu bạn đã chạy `infra:up` **trước** khi có `dev-databases.sql` (volume cũ), tạo bổ sung bằng hai lệnh sau (chạy được trên cả bash và PowerShell, chạy lại nhiều lần không sao):

```bash
docker compose up -d
docker compose exec postgres psql -U pbl6 -d postgres -f /docker-entrypoint-initdb.d/02-dev-databases.sql
```

Áp migration cho **tất cả** service (tạo bảng trong 8 database):

```bash
pnpm db:migrate
pnpm db:check-drift       # tuỳ chọn: xác nhận schema.prisma khớp migration
```

> `.env` tạo trước ngày có các service mới sẽ thiếu biến `*_SHADOW_DATABASE_URL`; copy các dòng đó từ `.env.example` nếu muốn chạy `db:check-drift`.

## 5. Chạy Identity Service

```bash
pnpm identity:migrate       # chỉ identity_db (đã nằm trong `pnpm db:migrate` ở bước 4.4)
pnpm identity:seed:dev      # permission catalog + tenant MP + tài khoản demo
pnpm dev:identity           # chạy ở http://localhost:3001 (watch mode)
```

Kiểm tra service (mở terminal khác):

**Ubuntu (bash)**

```bash
curl http://localhost:3001/health

curl -X POST http://localhost:3001/auth/login \
  -H "content-type: application/json" \
  -d '{"tenantCode":"MP","email":"service.manager@demo.local","password":"<SEED_DEMO_PASSWORD>"}'
```

**Windows (PowerShell)**

```powershell
Invoke-RestMethod http://localhost:3001/health

$body = @{ tenantCode = "MP"; email = "service.manager@demo.local"; password = "<SEED_DEMO_PASSWORD>" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3001/auth/login -ContentType "application/json" -Body $body
```

> Trong PowerShell, `curl` là alias của `Invoke-WebRequest`; nếu muốn dùng cú pháp curl, gõ `curl.exe`.

Tài khoản demo (mật khẩu = `SEED_DEMO_PASSWORD`):

| Email | Tenant code | Vai trò / phạm vi |
|---|---|---|
| `platform.admin@pbl6.local` | *(bỏ trống)* | Platform Admin |
| `tenant.admin@demo.local` | `MP` | Tenant Admin, toàn tenant |
| `service.manager@demo.local` | `MP` | Service Manager HCM |
| `service.manager.dn@demo.local` | `MP` | Service Manager Đà Nẵng |
| `inventory@demo.local` | `MP` | Inventory Staff HCM |
| `inventory.dn@demo.local` | `MP` | Inventory Staff Đà Nẵng |
| `technician@demo.local`, `technician.hcm02@demo.local` | `MP` | Hai Technician HCM |
| `technician.dn01@demo.local`, `technician.dn02@demo.local` | `MP` | Hai Technician Đà Nẵng |
| `customer.admin@demo.local`, `customer.user@demo.local` | `MP` | Customer Admin/User Bệnh viện |
| `factory.admin@demo.local`, `factory.user@demo.local` | `MP` | Customer Admin/User Nhà máy |

API, cơ chế token và lỗi trả về: [apps/identity-service/README.md](apps/identity-service/README.md). Quy trình thay đổi schema: [apps/identity-service/prisma/README.md](apps/identity-service/prisma/README.md).

## 6. Chạy các thành phần khác

Chạy toàn bộ backend bằng `pnpm dev:backend`. Lệnh này build package dùng chung,
áp dụng migration bằng `prisma migrate deploy` cho các service rồi mới khởi động
watch mode. Các lệnh `pnpm dev:<service>` của tám service có database cũng migrate
database của service đó trước khi chạy. Nếu migration lỗi, lệnh dừng để sửa DB trước khi mở API. Không chạy reset
hoặc seed tự động. Các lệnh này dùng `*_DATABASE_URL` theo cấu hình `.env` hiện tại.

```bash
pnpm dev:web                # Web prototype: http://localhost:5173
pnpm dev:gateway            # :3000
pnpm dev:asset              # :3002
pnpm dev:maintenance        # :3003
pnpm dev:workorder          # :3004
pnpm dev:notification       # :3005
pnpm dev:organization       # :3006
pnpm dev:service-request    # :3007
pnpm dev:inventory          # :3008
```

Mobile (cần Flutter SDK):

```bash
cd apps/mobile
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000  # Android emulator
```

Xem [hướng dẫn mobile](apps/mobile/README.md) nếu dùng điện thoại thật hoặc build APK debug.

Dừng hạ tầng: `pnpm infra:down` (dữ liệu vẫn giữ trong Docker volume). Xem log: `pnpm infra:logs`.

### Chia sẻ demo từ máy Linux bằng Quick Tunnel

Dùng môi trường local đã có dữ liệu thử nghiệm, Docker Compose, Nginx với `/etc/nginx/mime.types`, `cloudflared`, Node và pnpm. Kiểm tra các biến cổng, kết nối database và MinIO theo `.env.example`. Dừng backend hoặc Nginx demo đang dùng cổng 3000–3008 và 8088 trước khi chạy.

**Chú ý** — Link Quick Tunnel công khai web và API cho người có URL. Chỉ sử dụng dữ liệu demo và mật khẩu riêng, giới hạn người nhận link. Các cổng hạ tầng vẫn theo cấu hình Docker Compose local. Không chuyển tiếp cổng database, Redis, RabbitMQ hoặc MinIO ra Internet.

```bash
pnpm demo:public
```

Lệnh khởi động Docker, kiểm tra migration trên 8 database và chạy Nginx riêng tại `127.0.0.1:8088`. Script lấy URL từ Cloudflare rồi truyền cho các dịch vụ để cấu hình CORS, QR thiết bị và liên kết tệp. File `.env` và dữ liệu seed được giữ nguyên. Nếu thiếu migration, kiểm tra database trước khi chạy `pnpm db:migrate`.

**Khi thấy SERVER ONLINE và 9/9 dịch vụ**, mở URL HTTPS hoặc dùng [ứng dụng kỹ thuật viên](apps/mobile/README.md#kết-nối-máy-chủ-bằng-qr) quét QR trong terminal. Nếu terminal quá hẹp, mở ảnh `.local/quick-tunnel/server.png` của phiên hiện tại. Nhấn Ctrl+C để dừng tunnel, Nginx riêng và các dịch vụ của phiên. Docker vẫn chạy. Khi URL thay đổi, quét QR máy chủ mới và tải lại nhãn QR thiết bị có địa chỉ cũ.

#### Chế độ chạy

| Lệnh | Khi nào dùng |
|---|---|
| `pnpm demo:public` | Chạy thông thường. Ưu tiên kết nối HTTP/2 đến Cloudflare để tránh lỗi QUIC trên mạng hạn chế UDP. |
| `pnpm demo:public --protocol=auto` | Để [cloudflared chọn giao thức](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/cloudflared-parameters/run-parameters/#protocol), thử QUIC và chuyển sang HTTP/2 nếu không kết nối được qua UDP. |
| `pnpm demo:public --force-build` | Build lại cả backend và web, kể cả khi đã có cache. |
| `pnpm demo:public --skip-build` | Dùng bản build có sẵn, kể cả khi nguồn đã đổi. Chỉ dùng khi chắc chắn bản build đúng. |
| `pnpm demo:public --local` | Chạy thử trên máy qua HTTP, không tạo tunnel hoặc QR public. Có thể kết hợp với một tùy chọn build. |

Lần đầu script build cả backend và web. Các lần sau, script so sánh nội dung mã nguồn, cấu hình build, phiên bản Node, lockfile và kết quả trong `dist` riêng cho từng phần. Ví dụ, thay đổi giao diện web chỉ kích hoạt build web. Đổi URL tunnel không buộc build lại. Dấu kiểm tra nằm trong `.local/quick-tunnel/{backend,web}.json` và chỉ được ghi sau khi build thành công.

#### Xem log

Terminal hiển thị tiến độ, URL, QR và cách dừng. Mỗi phiên có một file riêng trong `.local/quick-tunnel/logs/` gồm thời gian, tên tiến trình, đầu ra build, Nginx, Cloudflare và các dịch vụ. Nếu có lỗi, terminal in lý do ngắn và đường dẫn tới log. Mở terminal thứ hai ở thư mục gốc để theo dõi phiên mới nhất.

```bash
tail -f "$(ls -t .local/quick-tunnel/logs/*.log | head -1)"
```

Log nằm ngoài Git. Kiểm tra và che thông tin riêng tư trước khi chia sẻ. Chạy `node --test scripts/demo/public.test.cjs` để kiểm tra giao thức, proxy, xử lý log và cache build.

## 7. Kiểm tra (lint, test, build)

```bash
pnpm lint                   # oxlint (services, packages) + eslint (web); warning cũng là lỗi
pnpm typecheck
pnpm test                   # unit test, không cần database
pnpm test:e2e               # e2e; Identity dùng IDENTITY_TEST_DATABASE_URL trong .env
pnpm --filter service-request-service test:e2e:db  # Service Request E2E trên service_request_test_db
pnpm --filter workorder-service test:e2e:db       # Work Order E2E trên workorder_test_db
pnpm build
pnpm build:packages         # build packages/* (typecheck/test/dev:* ở root tự gọi; cần khi chạy lệnh trong một service sau khi sửa package)
```

Kiểm thử tích hợp luồng M1 qua Gateway (Identity → Asset → Service Request):
khởi động Identity, Organization, Asset, Service Request và Gateway, seed dữ liệu
demo theo README của từng service, đặt `$env:SEED_DEMO_PASSWORD` theo `.env`, rồi
chạy `pnpm smoke:m1`. Smoke test xác nhận request mới chưa có snapshot bảo hành;
snapshot được tạo khi Service Manager gọi `/review`.

Smoke M2 tuần 1: chạy thêm Work Order và RabbitMQ, đặt `SEED_DEMO_PASSWORD`
trong môi trường shell rồi chạy `pnpm smoke:m2:week1`. Script tạo profile
Technician qua API nếu chưa có và xác nhận SR ACCEPTED → WO CREATED → event
thật → SR PROCESSING; giữ SR/WO mới làm bằng chứng. Hướng dẫn và phạm vi API:
[Work Order README](apps/workorder-service/README.md). Kết quả local:
[docs/testing/m2-week1-test-cases.md](docs/testing/m2-week1-test-cases.md).

Test truyền tải sự kiện với RabbitMQ thật (cần `pnpm infra:up`):

```bash
RABBITMQ_TEST_URL=amqp://pbl6:pbl6_dev_password@localhost:5672 pnpm --filter @pbl6/event-contracts test
```

- Các DB suite có thể **xoá dữ liệu**. `requireTestDatabaseUrl` chỉ chấp nhận đúng tên `<service>_test_db` của service gọi test (ví dụ `IDENTITY_TEST_DATABASE_URL` → `identity_test_db`); không dùng DB nghiệp vụ hay DB test của service khác.
- Jest chạy với `--experimental-vm-modules` vì NestJS 12 chỉ phát hành dạng ESM; các script `test` đã có sẵn cờ này.
- CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) chạy các bước trên cho mọi push/PR (kèm RabbitMQ cho test truyền tải và bootstrap e2e của Maintenance/Work Order), cộng migration + drift check của cả 8 database và seed + DB suites M1 trên PostgreSQL 17. CI tạo riêng `maintenance_test_db` và `workorder_test_db`, áp migration lên hai DB này; khi owner thêm script `test:e2e:db` hoặc `test:db`, CI tự chạy suite đó và hiện thông báo rõ khi script chưa có.

Lệnh database ở root: `pnpm db:migrate` (mọi service), `pnpm db:check-drift` (mọi service). Mỗi service có cùng bộ lệnh `db:migrate`, `db:check-drift`, `db:migrate:dev`, `prisma:generate` (chạy trong `apps/<service>`); quy tắc migration: [apps/identity-service/prisma/README.md](apps/identity-service/prisma/README.md).

Các lệnh database riêng của Identity (chạy trong `apps/identity-service`):

| Lệnh | Tác dụng |
|---|---|
| `pnpm db:migrate` | Áp migration (`prisma migrate deploy`) |
| `pnpm db:check-drift` | So migration với `schema.prisma` (cần `IDENTITY_SHADOW_DATABASE_URL`) |
| `pnpm db:seed` | Chỉ seed permission catalog |
| `pnpm db:seed:dev` | Seed thêm tenant MP và tài khoản demo (không chạy khi `NODE_ENV=production`) |
| `pnpm prisma:generate` | Sinh lại Prisma client |

## 8. Xử lý sự cố

### Prisma báo `The column ... does not exist` sau khi đổi nhánh/pull code

Database đang dùng chưa nhận migration của code mới; `prisma generate` chỉ sinh
client, không cập nhật cấu trúc database. Ví dụ `policy_preview`, `checklist` hoặc
`resolution_checklist` được thêm bởi các migration chính sách Model. Chạy:

```bash
pnpm db:migrate
```

Sau khi migrate thành công, tải lại trang. `pnpm dev:backend` và các lệnh
`pnpm dev:<service>` của service có database đã thực hiện bước này tự động. Khi chạy trực tiếp
`pnpm --filter <service> start:dev` hoặc `start:prod`, phải tự chạy migration trước.
DB test (`*_TEST_DATABASE_URL`) và DB dev (`*_DATABASE_URL`) độc lập; test xanh
không có nghĩa database dev đã được migrate. Không dùng reset hoặc `prisma db push`
để xử lý lỗi thiếu cột.

### `permission denied while trying to connect to the docker API` (Ubuntu)

User chưa thuộc nhóm `docker`, hoặc đã thêm nhưng chưa đăng nhập lại.

```bash
sudo usermod -aG docker $USER
# rồi đăng xuất / đăng nhập lại. Kiểm tra:
groups | grep docker
```

### Cổng 5432 đã bị chiếm

Triệu chứng: `pnpm identity:migrate` báo `Can't reach database server` / `Connection refused`, hoặc cột PORTS của `pbl6-postgres` trống. Nguyên nhân thường là PostgreSQL cài sẵn trên máy đang chạy.

**Ubuntu (bash)**

```bash
sudo ss -ltnp | grep 5432                    # xem tiến trình nào giữ cổng
sudo systemctl stop postgresql
sudo systemctl disable postgresql            # không tự bật lại khi khởi động máy
docker compose up -d --force-recreate postgres
```

**Windows (PowerShell, chạy với quyền Administrator)**

```powershell
Get-NetTCPConnection -LocalPort 5432 -State Listen | Select-Object OwningProcess
Get-Service postgresql* | Stop-Service
Get-Service postgresql* | Set-Service -StartupType Manual
docker compose up -d --force-recreate postgres
```

`--force-recreate` chỉ tạo lại container; dữ liệu trong volume `postgres_data` vẫn được giữ.

### Docker Desktop chưa chạy (Windows)

Lỗi dạng `error during connect ... dockerDesktopLinuxEngine`. Mở Docker Desktop và chờ *Engine running* rồi chạy lại lệnh.

### `Cannot find module '.../generated/prisma/client.js'`

Prisma client chưa được sinh (thư mục `src/generated` không nằm trong git). Các script `build`, `test`, `start:dev`, `db:seed` tự sinh; nếu chạy lệnh khác trực tiếp:

```bash
pnpm --filter identity-service prisma:generate
```

### `Cannot find module '@pbl6/...'` hoặc `.../packages/<tên>/dist/...`

`packages/*` chưa được build (ví dụ `pnpm install` bị ngắt giữa chừng). Chạy:

```bash
pnpm build:packages
```

### `Invalid environment configuration`

Service kiểm tra `.env` khi khởi động và liệt kê biến bị sai. Hay gặp nhất: chưa đổi `JWT_ACCESS_SECRET` (phải ≥ 32 ký tự — **mọi service** đều cần, vì đều tự xác thực token), hoặc `SEED_DEMO_PASSWORD` ngắn hơn 8 ký tự khi chạy `identity:seed:dev`.

### Prisma báo migration đã bị sửa (Windows)

Thường do Git đổi xuống dòng sang CRLF. Repo đã có `.gitattributes` giữ LF; nếu clone từ trước khi có file này:

```bash
git rm --cached -r . -q
git reset --hard
```

(Lệnh trên bỏ mọi thay đổi chưa commit, hãy commit hoặc stash trước.)

### Đặt lại database Identity từ đầu

Chỉ dùng cho môi trường dev, **xoá toàn bộ dữ liệu** của `identity_db`:

```bash
docker compose exec postgres psql -U pbl6 -d postgres -c "DROP DATABASE identity_db" -c "CREATE DATABASE identity_db"
pnpm identity:migrate
pnpm identity:seed:dev
```

## 9. Tài liệu liên quan

- [Quyền cơ sở và xác nhận máy nhập Excel](docs/decisions/0035-site-members-and-customer-receipt.md)
- [Sửa chữa và bảo hành tại hiện trường](docs/decisions/0034-onsite-service.md)
- [AGENTS.md](AGENTS.md) — phạm vi nghiệp vụ, kiến trúc, quy tắc phát triển
- [CONTRIBUTING.md](CONTRIBUTING.md) — ownership, branch/PR, migration, Definition of Done
- [packages/README.md](packages/README.md) — cách dùng thư viện dùng chung
- [docs/api/conventions.md](docs/api/conventions.md) — quy ước REST API; contract: [organization](docs/api/organization.yaml), [asset](docs/api/asset.yaml), [service-request](docs/api/service-request.yaml), [maintenance](docs/api/maintenance.yaml); [fixtures](docs/api/fixtures.md)
- [docs/architecture/events.md](docs/architecture/events.md) — event catalog; [docs/architecture/state-machines.md](docs/architecture/state-machines.md) — trạng thái SR, Cost Estimate, Work Order
- [ADR 0003](docs/decisions/0003-customer-scope.md) customer scope · [ADR 0004](docs/decisions/0004-service-auth-and-authorization.md) xác thực, phân quyền, gọi giữa service · [ADR 0005](docs/decisions/0005-event-transport.md) outbox, RabbitMQ, inbox · [ADR 0006](docs/decisions/0006-m0-review-decisions.md) quyết định nhóm sau M0 · [ADR 0007](docs/decisions/0007-maintenance-snapshot.md) snapshot và lịch bảo trì · [ADR 0008](docs/decisions/0008-m1-review-decisions.md) quyết định nhóm sau review M1
- [docs/decisions/0001-database-v3.1.md](docs/decisions/0001-database-v3.1.md) — quyết định thiết kế database
- [docs/decisions/0002-workorder-maintenance-task-index.md](docs/decisions/0002-workorder-maintenance-task-index.md) — sửa index WO ↔ Maintenance Task (F07)
- [apps/identity-service/README.md](apps/identity-service/README.md) — API và cơ chế xác thực
- [docs/FRONTEND_IMPLEMENTATION.md](docs/FRONTEND_IMPLEMENTATION.md) — route và luồng demo của web

M2 tuần 2: `pnpm smoke:m2:week2` kiểm tra workflow/report/cancel qua Gateway
và RabbitMQ thật với cùng stack tuần 1. Khi chạy liên tiếp cả ba smoke,
Gateway cần `LOGIN_RATE_LIMIT=50` trong môi trường kiểm thử (CI đã cấu hình);
giá trị mặc định ứng dụng giữ nguyên. Xem [kế hoạch tuần 2](docs/planning/m2-khuong-week-2.md),
[bằng chứng](docs/testing/m2-week2-test-cases.md) và [H4 giao Huy](docs/testing/h4-stale-work-order-events.md).

K6: [tuần 3 của Khương](docs/planning/m2-khuong-week-3.md) và [bằng chứng Maintenance](docs/testing/m2-maintenance-test-cases.md). Consumer tạo WO bảo trì lần đầu đã có DB tests và fixture smoke broker/Gateway; scheduler/Task state thật và contract thay thế vẫn cần Minh phối hợp.

Gateway có developer portal local: [Services](http://localhost:3000/dev) và
[Swagger API Explorer](http://localhost:3000/docs), chỉ bật development/test.
Xem [hướng dẫn Gateway](apps/api-gateway/README.md#local-api-explorer-and-service-dashboard)
và [kiểm chứng portal](docs/testing/gateway-developer-portal.md). Nhãn scaffold
và health chưa có được hiển thị riêng; JWT cho API nghiệp vụ vẫn do backend kiểm tra.

## Nhận thiết bị và báo lỗi qua QR

- Máy Excel đã giao hợp lệ được ghi nhận theo ngày giao. Với máy chờ giao đủ điều kiện, Customer Admin hoặc Site Manager đúng cơ sở chọn **Xác nhận đã nhận thiết bị** trong danh sách. Ngày xác nhận là ngày bàn giao. [Hướng dẫn nhập và nhận máy](docs/user-guide/equipment-delivery-methods.md).
- Cả ba vai trò khách hàng có thể báo lỗi. Site Manager tại cơ sở được giao và Customer Admin được xử lý nội bộ, gửi thẳng cho nhà cung cấp hoặc tạo yêu cầu trực tiếp. Cả hai xem lịch bảo trì. Chỉ Customer Admin duyệt dự toán. Xem [hai bàn làm việc](docs/user-guide/customer.md#bàn-làm-việc).
- Với sửa chữa và bảo hành, Service Manager tiếp nhận, kiểm tra thời hạn rồi phân công kỹ thuật viên. Chẩn đoán và xác nhận chi phí diễn ra tại hiện trường.

Khi nâng cấp, chạy migration của Identity, Organization và Service Request trước khi khởi động bản mới. Build lại các package dùng chung. Xem [ADR 0035](docs/decisions/0035-site-members-and-customer-receipt.md) và [kiểm thử tích hợp](docs/testing/site-issues.md). Tài khoản demo Customer User cần được cấp quyền cơ sở trước khi báo lỗi.

## Chính sách dịch vụ theo Model

Model hỗ trợ các phiên bản bảo hành/bảo trì; bàn giao giữ snapshot và tạo nhiều
Plan theo các lịch. WO nhận checklist; Service Manager đánh giá phạm vi bảo hành
theo nguyên nhân của từng sự cố. Xem [hướng dẫn thao tác](docs/user-guide/model-service-policies.md),
[API contract](docs/api/model-service-policies.yaml),
[runbook](docs/planning/model-service-policies-rollout.md) và
[kết quả nghiệm thu local](docs/testing/model-service-policies-acceptance.md).
Luồng tích hợp thật chạy bằng `pnpm test:model-policies` với DB test riêng và RabbitMQ.

Mỗi lịch bảo trì của Model có thể áp dụng **trong X năm**, **vĩnh viễn**, hoặc
**hết cùng với bảo hành**. Preview bàn giao hiển thị ngày kết thúc; scheduler
ngừng sinh kỳ sau hạn và giữ công việc đã tạo. Plan cũ giữ lịch không giới hạn.
Xem [ADR 0020](docs/decisions/0020-maintenance-terms.md).


### Nhận máy tại cơ sở

Theo [ADR 0035](docs/decisions/0035-site-members-and-customer-receipt.md), khách hàng nhận máy trong danh sách thiết bị. Phiếu bàn giao riêng của ADR 0021 đã ngừng sử dụng. Khi Site Manager nhận máy, hệ thống thông báo cho Customer Admin. Triển khai migration Identity cấp quyền và cập nhật Notification trước khi bật phiên bản Asset mới. Chạy `pnpm test:site-issues` trên các database test riêng.
