# Quản lý dịch vụ chi nhánh — triển khai và demo

Thiết kế: [ADR 0022](../decisions/0022-branch-service-management.md). Kết quả thực chạy: [nghiệm thu](../testing/branch-service-management.md).

## Quản lý dịch vụ

Với vai trò Service Manager, vào **Dịch vụ kỹ thuật → Quản lý dịch vụ** (`/app/service-requests`). Chọn **Hàng chờ** để xem nhanh từng hồ sơ hoặc **Bảng** để đối chiếu lịch và kỹ thuật viên.

- Tìm theo tiêu đề, mã yêu cầu hoặc mã lệnh, kể cả lệnh cũ. Mỗi yêu cầu có một dòng. Lệnh đang hoạt động được ưu tiên hiển thị.
- Chọn **Xem hồ sơ** để tiếp nhận, kiểm tra bảo hành, phân công và theo dõi thực hiện. Nếu có nhiều lệnh, dùng mục **Lệnh công việc** trong hồ sơ để xem lại từng lần khảo sát hoặc sửa chữa.
- **Chờ xác nhận** gồm yêu cầu đã có kết quả đang chờ xác nhận. **Hoàn tất** gồm hồ sơ đã đóng, đã hủy hoặc bị từ chối và lệnh bảo trì đã kết thúc. Xem nhãn trạng thái để phân biệt kết quả.
- Lệnh bảo trì định kỳ xuất hiện trực tiếp trong danh sách khi phát sinh từ kỳ bảo trì. Dùng **Bảo trì định kỳ** để quản lý kế hoạch và kỳ bảo trì.

## Điều phối bảo trì trên bàn làm việc của Service Manager

Tại **Bảo trì định kỳ → Kế hoạch bảo trì**, lọc theo trạng thái kỳ và mở kế hoạch. Bảng **Các kỳ bảo trì** hiển thị ngày cố định, các kỳ đã tạo và ngày tiếp theo đã xác định. Chọn **Chi tiết** để xem công việc của kỳ trong cửa sổ, gồm lệnh liên quan, kỹ thuật viên, nội dung áp dụng, kết quả và lịch sử kỳ. Chỉ kỳ đã có công việc mới mở được chi tiết. Liên kết công việc cũ vẫn mở đúng kỳ trên kế hoạch.

1. Mở **Bàn làm việc → Đến hạn bảo trì**. Danh sách gồm lệnh bảo trì chưa hoàn tất của chi nhánh có lịch bắt đầu đến hết hôm nay theo giờ Việt Nam, kể cả lệnh quá hạn.
2. Lọc **Chờ phân công**, bấm vào dòng của thiết bị để mở **Phân công kỹ thuật viên**.
3. Chọn kỹ thuật viên cùng chi nhánh, kiểm tra lịch, nhập giờ bắt đầu và kết thúc dự kiến rồi bấm **Xác nhận phân công**.
4. Quay lại bàn làm việc. Lệnh đã giao chuyển sang **Chờ nhận việc**. Chọn **Tất cả lệnh chưa hoàn tất** để theo dõi các lệnh đang thực hiện.

**Xem tất cả** mở bảng **Quản lý dịch vụ** với cùng bộ lọc ngày đến hạn và trạng thái. Với lô thiết bị cần lập lịch lần đầu, chọn **Lô cần hoàn tất lịch**.

## Các giai đoạn đã triển khai

| Giai đoạn | Kết quả |
| --- | --- |
| 1. Vai trò và phạm vi | Service Manager đảm nhiệm tiếp nhận + điều phối. Organization cung cấp chi nhánh chính ACTIVE trực tiếp; thiếu chi nhánh trả 403, nguồn lỗi trả 503. Tenant Admin xem toàn tenant. |
| 2. Request → WO | Request lấy chi nhánh từ site của thiết bị; WO kế thừa Request. List/detail/mutation/estimate/attachment/report kiểm tra cùng phạm vi. Phân công kỹ thuật viên cùng chi nhánh. |
| 3. Kho và bảo trì | Tồn, ledger, nhập/xuất/trả/điều chỉnh, audit và recovery bị giới hạn theo chi nhánh kho; key cũ vẫn được kiểm tra quyền hiện tại. WO bảo trì dùng site routing qua outbox/inbox, giữ chi nhánh khi tạo WO thay thế. Notification inbox/count/read và thống kê WO có cùng phạm vi. |
| 4. Web | Hiển thị chi nhánh làm việc; admin gán chi nhánh chính, tạo/cập nhật hồ sơ kỹ thuật viên, cấu hình chi nhánh phục vụ site và phân bổ hàng chờ. Mời mới không đưa Dispatcher vào lựa chọn. |
| 5. Kiểm thử | Có regression unit/DB, integration qua Identity/Gateway thật, PostgreSQL/RabbitMQ riêng và browser desktop/mobile. Chi tiết và giới hạn trong báo cáo nghiệm thu. |

## Quy tắc đơn giản của MVP

- Danh mục khách hàng, model và gói bảo trì dùng chung trong doanh nghiệp. Kế hoạch bảo trì, công việc theo kỳ và lịch sử thuộc phạm vi chi nhánh phụ trách kế hoạch. Customer Admin xem trong doanh nghiệp khách hàng, quản lý chi nhánh khách hàng xem trong địa điểm được giao.
- Phía nhà cung cấp, chỉ Tenant Admin được xem thiết bị toàn doanh nghiệp. Nhân viên có quyền xem hoặc quản lý thiết bị chỉ thao tác trong chi nhánh chính. Hệ thống ưu tiên chi nhánh chỉ định trên thiết bị, tiếp đến chi nhánh phụ trách địa điểm khách hàng, cuối cùng là chi nhánh bán. Máy chưa phân bổ chỉ hiện với Tenant Admin.
- Phạm vi trên áp dụng cho danh sách, số liệu, hồ sơ, biên nhận, bảo hành, lịch sử và quản lý QR. Mỗi thiết bị mới nhập thành công từ Excel được cấp một mã QR. Mở **Hồ sơ thiết bị → Mã QR thiết bị** để in tem hoặc cấu hình tra cứu công khai. Nhập lại giữ nguyên mã, kể cả khi đã tắt tra cứu hoặc thu hồi mã. Với thiết bị cũ chưa có mã, chọn **Cấp mã QR**.
- Một nhân viên vận hành dùng một **chi nhánh chính**. Các liên kết chi nhánh phụ cũ không cấp thêm phạm vi. Tài khoản nhiều vai trò vẫn chịu giới hạn này; Tenant Admin là ngoại lệ toàn tenant.
- Tenant Admin quản trị/xem tổng và phân bổ hồ sơ. Các quyền duyệt yêu cầu/xuất kho vẫn theo catalog, không tự cấp toàn bộ nghiệp vụ cho admin.
- SERVICE_MANAGER có sẵn toàn bộ quyền tiếp nhận và điều phối. DISPATCHER giữ cho tài khoản cũ, không nhận lời mời hay người giữ role mới; muốn chuyển người cũ sang SERVICE_MANAGER thì admin đổi role rõ ràng.
- Thay site routing ảnh hưởng ca mới; không sửa chi nhánh, thời hạn bảo hành hoặc lịch sử ca đã có. Chưa triển khai điều chuyển ca đang làm hoặc mượn kỹ thuật viên chéo chi nhánh.
- Danh sách kế hoạch bảo trì của Service Manager chỉ hiện kế hoạch thuộc chi nhánh được giao, cùng phạm vi với xem chi tiết và điều chỉnh. Công việc, yêu cầu lệnh thay thế, lịch sử và số liệu tổng hợp dùng cùng chi nhánh của kế hoạch. Quản lý dịch vụ chỉ thấy các dòng thuộc chi nhánh phụ trách trong hàng chờ lập lịch. Tenant Admin thấy cả các dòng chưa xác định chi nhánh. Kế hoạch tạo thủ công bởi Service Manager nhận chi nhánh của người tạo. Tenant Admin xem toàn doanh nghiệp. Khách hàng xem theo quyền doanh nghiệp và cơ sở. WO phát sinh mới được giao về chi nhánh. Khi chưa nhận routing, WO vào hàng chờ; bản routing đầu tiên có thể phân bổ WO maintenance còn CREATED/chưa có assignment. Consumer không gọi HTTP bằng token giả.

## Cập nhật môi trường

1. Áp migration: `pnpm db:migrate`. Các migration ADR 0022 chỉ thêm cột/bảng/index, không xóa dữ liệu hoặc sửa migration cũ.
2. Build/restart backend theo README. SR và Notification nay cần `ORGANIZATION_SERVICE_URL`, đã có trong `.env.example`; các service xác thực branch phải truy cập được Organization.
3. Với demo mới: chạy seed Identity → Organization theo README, sau đó seed các service còn lại. Seed Organization phát site routing; RabbitMQ và outbox worker phải chạy để WO bảo trì tự nhận chi nhánh.
4. Hồ sơ cũ có `branch_id=NULL` được giữ nguyên. Không gán theo người tạo/chi nhánh hiện tại của kỹ thuật viên. Tenant Admin dùng hàng chờ để phân bổ có lý do. Với WO cũ từ Request: phân bổ Request nguồn trước, sau đó WO cùng chi nhánh.
5. Site có từ trước ADR: mở chi tiết khách hàng, lưu chi nhánh phục vụ để phát routing. Việc cấu hình không chuyển các ca đã có chi nhánh. Khi ngừng chi nhánh, xử lý các ca mở trước; nhân viên có chi nhánh chính INACTIVE bị từ chối truy cập vận hành.

## Chuẩn bị bằng giao diện

Tenant Admin:

1. **Chi nhánh**: tạo A và B.
2. **Người dùng → Chi nhánh chính**: gán Service Manager, Inventory Staff, Technician vào A/B.
3. Trong cùng khối quản trị nhân viên, tạo hồ sơ kỹ thuật viên với mã nhân viên, hoặc cập nhật chi nhánh hồ sơ theo chi nhánh chính mới. Đây là hai bước trên hai service, lỗi bước sau không tạo lại tài khoản/membership đã lưu.
4. **Khách hàng → Chi tiết → Địa điểm**: lưu chi nhánh tiếp nhận yêu cầu mới.
5. Mở **Ngoại lệ phân bổ** (`/app/organization/service-branches`) để xem yêu cầu và lệnh chưa phân bổ hoặc lọc theo chi nhánh. Khi phân bổ, nhập lý do. Hệ thống kiểm tra `expectedBranchId` để tránh ghi đè quyết định khác.

Khi Service Manager tạo cơ sở, hệ thống mặc định chọn chi nhánh chính của người tạo nếu có. Nhân viên không tự đổi chi nhánh của cơ sở sang chi nhánh khác.

Khi nhập lô thiết bị bằng file 02, Tenant Admin chọn **Chi nhánh đại diện** đang hoạt động trước khi bấm **Chọn tệp**. Chi nhánh này là chi nhánh bán cho tất cả thiết bị mới trong lô. Nếu có nhiều chi nhánh bán, tách thành từng tệp. Đổi chi nhánh thì chọn lại tệp và kiểm tra lại. Service Manager dùng chi nhánh chính của tài khoản. Mẫu Excel không cần mã chi nhánh và các cột mã chi nhánh ở mẫu cũ sẽ được bỏ qua.

Khi khách gửi yêu cầu, hệ thống ưu tiên chi nhánh phụ trách riêng của thiết bị, tiếp đến là chi nhánh của cơ sở, cuối cùng là chi nhánh bán. Khi cả ba đều trống, Tenant Admin xử lý tại **Quản trị doanh nghiệp → Ngoại lệ phân bổ**. Xem [quy tắc phân bổ](../decisions/0036-tenant-admin-service-overview.md).

## Kịch bản demo gọn

1. Customer Admin chọn máy tại site A, gửi yêu cầu.
2. Một tài khoản Service Manager A xem xét bảo hành, lập/gửi dự toán nếu cần, tiếp nhận, tạo WO, xếp lịch và phân công Technician A. Không cần đổi sang Dispatcher.
3. Inventory Staff A cấp/trả phụ tùng từ kho A nếu ca có phụ tùng.
4. Technician A tiếp nhận, thực hiện và nộp báo cáo.
5. Customer Admin xác nhận kết quả. Tenant Admin mở tổng quan hoặc lọc A/B để trình bày quản lý tổng.
6. Đăng nhập Service Manager B và thử URL ca A: backend trả 404. Đổi lại admin để xem cùng hồ sơ và lịch sử.

## Tái chạy kiểm thử

`pnpm test:branch-scope` cần đủ tám `<SERVICE>_TEST_DATABASE_URL` riêng có tên chứa `test`, RabbitMQ test (hoặc broker local với exchange/queue riêng), và dependencies đã cài. Fixture tạo tenant/ID ngẫu nhiên trên DB test, không reset DB phát triển. Các DB suite có TRUNCATE phải chạy tách khỏi script này.

Browser tùy chọn:

```sh
BRANCH_BROWSER=true \
PLAYWRIGHT_MODULE=/path/to/playwright \
PLAYWRIGHT_EXECUTABLE_PATH=/path/to/chromium \
pnpm test:branch-scope
```

Browser dùng backend/Identity thật, không fixture HTTP. Playwright nằm ngoài dependency ứng dụng. Ảnh/kết quả mặc định ở `/tmp/pbl6-branch-browser/results`.

## Hồ sơ và ảnh hiện trường

Trong lệnh công việc, mở **Hồ sơ liên quan** để xem kỳ bảo trì, yêu cầu gốc hoặc lịch sử thiết bị trong cửa sổ. Kỹ thuật viên đã nhận lệnh chọn phạm vi khi gửi ảnh. Quản lý dịch vụ xem, tải xuống và dùng **Chia sẻ với khách hàng** hoặc **Chuyển về nội bộ** trên từng tệp. Quản lý không gửi ảnh thay kỹ thuật viên ở mục hiện trường. Quyền đính kèm tài liệu báo cáo sau khi hoàn tất được giữ riêng.
