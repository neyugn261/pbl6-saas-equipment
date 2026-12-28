# PBL6 Technician — Flutter Android

**Giai đoạn 5 — lịch, hồ sơ và tùy chọn:** giữ bộ lọc/trang/ngày qua refresh,
lỗi/retry, foreground và quay lại từ chi tiết. Lịch Ngày/Tuần/Tháng có lưới,
số việc theo ngày, agenda, lịch sử cá nhân và nhóm chưa xếp lịch. Hồ sơ đọc
Identity hiện hành; thêm sáng/tối/theo hệ thống có lưu trên máy, hướng dẫn,
phiên bản APK thực tế và xác nhận logout với chính sách nháp. Material picker
dùng tiếng Việt. Lịch vẫn theo ngày bắt đầu dự kiến, không phải overlap hay
lịch hẹn khách đã xác nhận.
[Nghiệm thu giai đoạn 5](../../docs/testing/mobile-stage-5.md).

**Giai đoạn 4 — camera và tải tệp bền vững:** lưu ảnh/PDF riêng trên máy trước
khi gửi, có preview và nút gửi chủ động. Android khôi phục ảnh nếu app bị đóng
khi camera mở; file và khóa prepare/finalize giữ qua restart, không tự gửi
lại mutation. Có dừng/tiếp tục/hủy, đối soát kết quả chưa rõ và kiểm tra lại
phân công/tác giả report. Tệp WO chưa gửi được xử lý trước complete, tệp report
đính kèm sau complete. Metadata mã hóa, bytes trong vùng riêng của app, loại
khỏi backup Android. Không thêm quét QR cho Technician.
[Nghiệm thu và bằng chứng giai đoạn 4](../../docs/testing/mobile-stage-4.md).

**Giai đoạn 3 — phụ tùng chỉ đọc:** tab Phụ tùng trong WO đã nối Inventory thật.
Hiển thị tên/mã/đơn vị và kho tại lúc cấp, số đã cấp, đã trả, đã xác nhận dùng,
chưa đối soát, lịch sử trả kho và đính chính xác nhận. Số lượng giữ dạng decimal
string; số chưa trả không bị coi là đã sử dụng. Dữ liệu lịch sử thiếu thông tin
được ghi rõ, không thay bằng tên hiện tại hoặc tự giả định số lượng bằng 0.
Có tìm theo mã/tên/kho, lọc chưa đối soát, loading/empty/error/retry và tải lại
khi về foreground. Chỉ dùng GET của WO trong scope; không có thao tác cấp/trả,
chỉnh tồn hoặc xác nhận sử dụng trong phần mobile chỉ đọc này.
[Nghiệm thu và bằng chứng giai đoạn 3](../../docs/testing/mobile-stage-3.md).

**Giai đoạn 2 — Notification:** nút chuông đã nối hộp thư thật qua Gateway,
badge lấy tổng chưa đọc từ server, có phân trang/bộ lọc và đánh dấu đã đọc.
Mở thông báo tự đánh dấu đã đọc; nút Xem công việc kiểm tra quyền bằng API WO
mới trước khi điều hướng. Hộp thư không biến ID của SR/Equipment/Stock thành WO.
Khi lỗi mạng/403, app báo chưa đọc được dữ liệu, không coi là hộp thư rỗng.

Số chưa đọc cập nhật khi mở app/hộp thư, kéo tải lại, đánh dấu đã đọc, trở về
foreground và mỗi 30 giây lúc app ở foreground. Polling dừng khi về nền hoặc
đăng xuất; thay đổi số chưa đọc làm mới danh sách đang mở. Đây là thông báo
in-app, chưa phải FCM/system push khi app đóng. Cần Notification Service đã
nhận Identity recipient snapshot/bootstrap; quyền `notification:read` tiếp
tục được backend kiểm tra. Cách dựng fixture và nghiệm thu:
[mobile giai đoạn 2](../../docs/testing/mobile-stage-2.md).

Mobile dành cho Technician. Đã có nền tảng/session P0: đăng nhập Identity thật,
lưu token mã hóa, khôi phục phiên, refresh tuần tự, kiểm tra profile và đăng
xuất. Giao diện 5 tab và các màn hình nghiệp vụ theo
[thiết kế mobile](../../docs/planning/mobile-technician-design.md).
App đăng nhập đã nối các API đọc thật qua Gateway: công việc cá nhân/lịch sử,
WO/report/logs, lịch, thiết bị/dossier/bảo hành/timeline, liên hệ và hồ sơ
Technician. Đã nối thao tác N5 thật: accept/reject/travel/start/hold/resume,
ghi chú, Service Report và complete. Có bảo vệ form, chống gửi lặp và đối soát
khi mất phản hồi. Xem [N5 và nghiệm thu Android N6](../../docs/testing/mobile-n5-n6.md).
Luồng 9/9 toàn nhóm còn bước web tạo/phân công WO chờ Hatsady; M3 còn TODO.

**Giai đoạn 0–1 (07/11/2026):** đã bổ sung fixture nghiệm thu với hai tenant,
checklist giữ nội dung khi chuyển tab/rời màn hình và bản nháp checklist/report
được lưu mã hóa trên Android. Nháp và thông tin đối soát khôi phục sau khi app
bị tắt; phân công cũ chỉ được xem lại. Mutation chưa rõ kết quả không tự gửi lại.
Phạm vi, ma trận kiểm thử và các phần còn lại:
[nghiệm thu mobile giai đoạn 0–1](../../docs/testing/mobile-stage-0-1.md).

Entry point chính cung cấp `SecureWorkspaceStore`, tách khóa theo Gateway
origin/tenant/user/WO, dùng cùng namespace và adapter flush với session. Nháp
tự lưu sau 250 ms và khi app về nền; lựa chọn lưu nháp trước khi rời chờ ghi
xong. Logout giữ nháp mã hóa để đúng tài khoản có thể tiếp tục sau khi đăng
nhập lại; tài khoản khác không được đọc qua workspace của mình. Xóa dữ liệu app
sẽ xóa nháp. Chỉ draft và thông tin đối soát được lưu; không có hàng đợi mutation
tự đồng bộ khi có mạng.

Tạo fixture từ repository root sau khi cấu hình các `*_TEST_DATABASE_URL` và
broker local theo [hướng dẫn](../../docs/testing/mobile-stage-0-1.md#chạy-lại-fixture-và-nghiệm-thu-android):

```bash
node apps/mobile/tool/stage01_fixture.cjs
# Hoặc giữ Gateway test chạy cho emulator:
node apps/mobile/tool/stage01_fixture.cjs --serve
```

Manifest chứa tài khoản test ngẫu nhiên chỉ nằm trong `/tmp`, quyền `0600`.
Không đưa manifest này vào Git. Tool Android yêu cầu emulator dùng riêng và
cờ `--reset-test-app` vì cần xóa dữ liệu app test để bắt đầu luồng nghiệm thu.

## Xem giao diện không cần backend

Từ `apps/mobile`, khi emulator đã chạy:

```bash
flutter pub get
flutter run -d emulator-5554 -t lib/main_preview.dart
# Hoặc build để cài:
flutter build apk --debug -t lib/main_preview.dart
```

Entry point preview không tạo SessionController, HTTP client hoặc đọc secure
storage. Dữ liệu và trạng thái WO là fixtures bất biến. Tìm kiếm/lọc, đổi tab,
ngày lịch, stepper và xem trước form chỉ hoạt động trong giao diện; các nút
nghiệp vụ thông báo rõ chưa gửi/thay đổi dữ liệu. Camera, file upload, thông
báo và phụ tùng M3 có giao diện minh họa, chưa nối plugin/API.

`lib/main.dart` dùng session P0 và workspace đọc/ghi nghiệp vụ thật, không dùng
fixtures của preview. Có loading/empty/error/retry, phân trang, kéo tải lại
và đọc lại khi trở về foreground. Thiếu profile/quyền, lỗi API hoặc dịch vụ
chưa cấu hình được thể hiện rõ. Khi phiên đổi, navigation stack riêng được
hủy để không giữ màn hình chi tiết và dữ liệu của phiên cũ.

Theme, danh mục màn hình và TODO bàn giao:
[mobile UI preview](../../docs/demo/mobile-ui-preview.md).

## Toolchain của dự án

- Flutter với Dart phù hợp `pubspec.yaml` (hiện `^3.13.3`).
- Java 21 cho Gradle hiện tại; Java/Kotlin bytecode của app vẫn target 17.
- Android SDK Platform 36, Build Tools 36.0.0 và Platform Tools.
- NDK 28.2.13676358 theo Flutter SDK hiện tại; CMake 3.22.1.
- Android Emulator và system image API 36 Google APIs x86_64 cho máy Linux x64.

Phiên bản compile/target SDK và NDK lấy từ Flutter, xem
`android/app/build.gradle.kts`; không hardcode đường dẫn máy cá nhân vào Git.
SDK/AVD, `android/local.properties`, Gradle cache và `build/` là dữ liệu local.

Hướng dẫn chính thức: [Flutter Android setup](https://docs.flutter.dev/platform-integration/android/setup),
[Android SDK tools](https://developer.android.com/tools/sdkmanager),
[emulator acceleration/KVM](https://developer.android.com/studio/run/emulator-acceleration).

## Môi trường local của Khương

SDK nằm tại `$HOME/Android/Sdk`. Flutter được cấu hình trỏ vào SDK này.
`$HOME/.config/android/env.sh` thiết lập ANDROID_HOME, JAVA_HOME và PATH cho
adb/emulator/command-line tools; được nạp từ shell startup của máy.

Mở terminal mới hoặc nạp vào terminal đang mở:

```bash
source "$HOME/.config/android/env.sh"
flutter doctor -v
emulator -accel-check
flutter emulators
```

AVD cho dự án: `PBL6_API_36`, API 36, x86_64, KVM và GPU host. Máy local
đã chỉnh 720×1600/density 280, 4 CPU/4 GB RAM để giảm tải, giữ kích thước dp. Chỉ chạy một
instance của cùng AVD. Để mở cửa sổ emulator:

```bash
flutter emulators --launch PBL6_API_36
flutter devices
```

Nếu đã có emulator đang chạy, dùng device ID từ `flutter devices` thay vì mở
thêm instance. Có thể tắt emulator bằng nút đóng cửa sổ hoặc
`adb -s <device-id> emu kill`.

## Chạy, kiểm tra và build

Từ thư mục `apps/mobile`:

```bash
flutter pub get
flutter analyze
flutter test
flutter run -d <device-id>
flutter build apk --debug
```

APK: `build/app/outputs/flutter-apk/app-debug.apk`.

Historical M3 baseline check on 01/11/2026: `dart analyze lib test` found no issues;
`flutter test --no-pub` passed 102 tests with two opt-in backend suites skipped;
`flutter build apk --debug --no-pub` produced an APK. Plain `flutter analyze`
stopped before analysis because Windows Developer Mode is required for plugin
symlinks on this machine. No Android device was connected for a live run, and
the K8 attachment backend is not implemented yet, so these checks do not count
as mobile file-upload acceptance. K8 đã có trên develop; nghiệm thu upload
hiện tại được ghi trong tài liệu giai đoạn 4 ở trên.
Để cài bản đã build lên thiết bị cụ thể:

```bash
adb -s <device-id> install -r build/app/outputs/flutter-apk/app-debug.apk
adb -s <device-id> shell am start -n com.pbl6.pbl6_technician/.MainActivity
```

Emulator dùng mặc định `http://10.0.2.2:3000` trong debug. Điện thoại thật dùng
địa chỉ LAN backend có thể truy cập; cấu hình bằng:

```bash
flutter run -d <device-id> --dart-define=API_BASE_URL=http://<backend-lan-ip>:3000
```

API_BASE_URL phải là origin Gateway (scheme/host/port, không có user/password,
path/query/fragment). Profile/release yêu cầu HTTPS. Địa chỉ đã lưu trên máy được ưu tiên hơn giá trị lúc build.
INTERNET được khai trong main manifest; HTTP local chỉ bật cho debug, không
tắt kiểm tra chứng chỉ TLS. Không lưu password/token trong source/dart-define.

### Kết nối máy chủ bằng QR

Chạy `flutter pub get` rồi `flutter build apk --release` trong `apps/mobile`. Có thể bỏ `--dart-define=API_BASE_URL` để APK mở thẳng cấu hình lần đầu. Sau đó, chạy `pnpm demo:public` tại thư mục gốc trên máy chủ.

1. Khi đã có địa chỉ, đăng xuất để về trang đăng nhập rồi nhấn biểu tượng bánh răng phía trên bên phải. Nếu máy chủ cũ không còn hoạt động, chọn **Xóa phiên trên máy** tại màn hình khôi phục phiên.
2. Chọn **Quét mã QR máy chủ** và cấp quyền camera. Dùng QR từ terminal hoặc ảnh `.local/quick-tunnel/server.png`. QR thiết bị có đường dẫn riêng nên sẽ bị từ chối. Cũng có thể nhập trực tiếp địa chỉ HTTPS, không thêm `/api` hoặc `/gateway`.
3. Nhấn **Kiểm tra kết nối**. Ứng dụng gọi `GET /health` không kèm thông tin đăng nhập. Kiểm tra địa chỉ với người vận hành trước khi chọn **Lưu và đăng nhập** rồi **Xác nhận**. Phản hồi health chỉ cho biết dịch vụ sẵn sàng.
4. Đăng nhập lại. Cấu hình được lưu trong kho bảo mật. Phiên cũ được xóa khi đổi địa chỉ. Bản nháp và tệp cục bộ vẫn tách theo máy chủ, tenant và tài khoản. Đồng bộ công việc trước khi dừng tunnel cũ.

Đổi URL chỉ cần lặp lại các bước trên, không cần cài APK mới.

### Kiểm tra khi không tải được ảnh hoặc chữ ký

Ứng dụng gọi Gateway để lấy URL tải lên, sau đó gửi PNG trực tiếp đến MinIO.
Đặt `MINIO_PUBLIC_ENDPOINT=http://<IP-LAN-của-máy-chạy-MinIO>:9000` trong
`.env` ở gốc dự án nếu dùng cả máy thật, emulator và web. Khi đổi mạng,
kiểm tra lại IP và khởi động lại Work Order Service. Nếu chỉ chạy Android
Emulator, có thể dùng `http://10.0.2.2:9000`. Giữ `MINIO_ENDPOINT` theo
địa chỉ nội bộ mà backend truy cập được. Không sửa host trong URL đã ký.

Trên thiết bị, kiểm tra `/health` tại Gateway và `/minio/health/live` tại
MinIO. Cả hai phải trả HTTP 200. Sau lỗi mạng, gửi lại ngay trong màn hình
ký. Khi đã thoát màn hình, kiểm tra nội dung và yêu cầu khách ký lại nếu
ô ký trống. Nếu có ảnh hoặc PDF đang chờ, hoàn tất hoặc hủy trong tab **Tệp**
trước khi gửi chữ ký. Không xóa dữ liệu ứng dụng để xử lý lỗi tải tệp.

## Đăng nhập và vòng đời session

Start backend theo root README. Seed Identity dev tạo tài khoản
`technician@demo.local`, mật khẩu từ SEED_DEMO_PASSWORD của môi
trường backend. Nhập trên form; app không chứa sẵn mật khẩu. Dùng tài khoản
TENANT_STAFF ACTIVE có role TECHNICIAN. Tài khoản khác bị từ chối trên app và
session vừa cấp được yêu cầu revoke; backend vẫn thực thi RBAC/tenant scope.

App có màn hình đăng nhập, workspace/tài khoản và khôi phục khi lỗi. Các route auth
qua `/api/identity/auth/*`. Khi mở lại/đưa app về foreground, kiểm tra profile
qua `/auth/me`; mất mạng khi đọc profile giữ phiên đã biết và hiển thị Thử lại.
Refresh xoay token nên các request đồng thời dùng chung một lần refresh; chỉ
GET/HEAD được retry một lần sau 401, mutation không tự gửi lại. Logout xóa phiên
local và gọi endpoint 204; nếu server chưa xác nhận thì app nói rõ điều đó.

Token pair lưu thành một record trong flutter_secure_storage, tách key theo
Gateway origin; không gửi credential của môi trường cũ sang Gateway khác.
Trước refresh, ghi marker pending; thành công mới lưu cặp token kế tiếp.
Nếu kết quả refresh không rõ hoặc app khởi động với marker pending, yêu cầu
đăng nhập lại thay vì thử token cũ và kích hoạt reuse detection của Identity.
Không dùng password để tự login lại.

Android adapter `pbl6/session_storage` chờ SharedPreferences.commit trên worker
queue sau các write/delete của secure storage. Plugin 11.2.0 dùng apply bất
đồng bộ; adapter bảo đảm marker/cặp token mới đã ghi disk trước bước tiếp theo.
Namespace `pbl6_session_v1` phải đồng bộ giữa Dart và MainActivity; dependency
được pin, cần kiểm tra lại adapter khi nâng plugin. Adapter không nhận token
hoặc tự triển khai mã hóa. Backup/transfer SharedPreferences bị loại trừ.

Bằng chứng và cách nghiệm thu: [kiểm thử session M2](../../docs/testing/mobile-session-m2.md).

Android toolchain có thể sẵn sàng dù `flutter doctor` còn báo thiếu công cụ
Chrome/Linux desktop; các target đó không nằm trong phạm vi Android M2.

## Checklist bảo trì

Chọn Đạt hoặc Không đạt cho từng mục. Ghi kết quả cho phép đo đạt, lý do cho mục không đạt hoặc không áp dụng. Có thể lưu tiến độ khi còn mục chưa thực hiện. Kết quả Đã thực hiện đã lưu từ phiên bản cũ vẫn hiển thị. Lệnh sửa chữa tiếp tục dùng Đã thực hiện.

Từ thư mục gốc, chạy `pnpm demo:apk` để tạo APK release dùng `DEMO_PUBLIC_URL` trong `.env` làm địa chỉ mặc định. Cấu hình đã lưu trên điện thoại vẫn được ưu tiên. Dùng bánh răng trên màn hình đăng nhập để đổi địa chỉ.
