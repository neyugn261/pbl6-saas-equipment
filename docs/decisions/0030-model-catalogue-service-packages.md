# ADR 0030 — Danh mục model và gói dịch vụ theo model

Ngày: 11/12/2026. Trạng thái: triển khai theo nghiệp vụ đã chốt.

Luồng mới thay thế việc nhập điều khoản tùy ý theo lô trong ADR 0026. Hồ sơ lịch sử và snapshot đã áp dụng được giữ nguyên.

## Quyết định

Hai file phục vụ hai thời điểm: file 01 nhập `Model và bảo hành`, dừng ở hãng → loại → model, không có serial; file 02 nhập `Khách hàng và cơ sở`, `Thiết bị bàn giao` cùng mã/phiên bản gói đã chọn. Chính sách bảo hành do hãng/bên bán cung cấp; gói bảo trì và kế hoạch công việc được tạo trên hệ thống theo model. Nhập danh mục chưa xác lập ngày bảo hành và không tạo thiết bị.

Doanh nghiệp tạo gói bảo trì theo model. Gói có thời gian, chu kỳ, số lần cho mỗi thiết bị, giá trọn gói VND và kế hoạch công việc. Mỗi kỳ thuộc đúng một kế hoạch có checklist. Kỳ đầu sau một chu kỳ từ ngày bàn giao; kỳ cuối có thể trùng ngày kết thúc gói. Giá chỉ là dữ liệu cam kết, không phát sinh hóa đơn/thanh toán.

Excel tiếp nhận ghi mã và phiên bản gói bên bán đã chọn. Backend đối chiếu model đã cấu hình (serial mới được nhận khi bàn giao), xác minh gói qua Maintenance API, lưu bản chốt bảo hành/gói/giá/checklist. Phiên bản mới không sửa quyền lợi đã chốt.

## Ownership và nhất quán

- Asset sở hữu `catalogue_warranties`, `catalogue_devices`, Equipment và snapshot khi tiếp nhận. Ghi Equipment và nhận serial trong cùng transaction. Unique index ngăn nhận trùng serial không phân biệt hoa thường trong cùng model/tenant.
- Maintenance sở hữu `maintenance_packages`, phiên bản gói, Plan và Task. Model là logical reference xác minh qua Asset API. Không truy vấn hoặc tạo foreign key xuyên database.
- Nhập danh mục chỉ thêm mới hoặc nhận diện dòng đã có. Nội dung của cùng model/mã/phiên bản bảo hành là bất biến; không ghi đè phiên bản đã gắn với serial.
- Gói mới có optimistic concurrency bằng `expectedRevision`, khóa đồng thời theo tenant/model/mã gói và ngừng áp dụng phiên bản trước. Không sửa body phiên bản đã lưu.
- Sau khi Asset commit, hệ thống thử lập lịch gói bằng API Maintenance. Hai database có transaction riêng. Khi thiếu ngày bàn giao/chi nhánh hoặc dịch vụ chưa sẵn sàng, bản chốt vẫn được giữ; người dùng tiếp tục từ hàng đợi bảo trì theo nhóm.
- Mỗi kế hoạch công việc sinh một Maintenance Plan với các ngày cố định đúng kỳ được phân bổ; scheduler và Work Order dùng checklist đã chốt. Khóa Equipment và chữ ký lịch giúp retry không tạo trùng Plan.
- Nhập lại thiết bị dùng gói đã chốt, kể cả khi phiên bản đó đã ngừng áp dụng. Chọn phiên bản đã ngừng cho thiết bị mới bị từ chối.

## Migration và tương thích

Asset: `20261211090000_service_catalogue`. Maintenance: `20261211090000_maintenance_packages`, `20261211100000_planning_signature`, `20261211110000_committed_plan_term`. Chữ ký lập lịch dùng cột riêng; thời hạn COMMITMENT giữ được ngày hết gói mà không đổi ý nghĩa UNLIMITED của dữ liệu cũ. Chỉ bổ sung bảng/index, không reset hoặc viết lại hồ sơ cũ.

Script dùng Node.js, `path.resolve` và đường dẫn tương đối theo repository, dùng chung trên Windows/Linux. Đường dẫn cục bộ của máy lập trình không được lưu trong nghiệp vụ hoặc dữ liệu import.

## Kiểm chứng

Unit test kiểm tra tenant/model/serial, serial đã nhận, quyền lợi từ dữ liệu lưu, bản chốt giá, kỳ thiếu/trùng, checklist, ngày cuối tháng và thiếu ngày bàn giao. Web test kiểm tra hai file riêng, giữ số 0 đầu, chặn model chưa có trước khi tạo Organization và gửi đúng snapshot gói.

`test/service-catalogue.integration.ts` dùng Asset/Maintenance HTTP cùng hai database test riêng; Organization là contract fixture. Test chỉ dọn dữ liệu của tenant ngẫu nhiên do chính test tạo. Chạy từ root bằng `pnpm test:service-catalogue`.

Script test chỉ cho phép HTTP/PostgreSQL loopback, chặn fetch/HTTPS/socket ra ngoài để tránh gửi telemetry.

Cập nhật 11/12/2026: `catalogue_devices` lưu liên kết serial sau bàn giao; không còn là tập serial bắt buộc nạp trước. `catalogue_warranties.is_current` xác định một phiên bản hiện hành cho mỗi tenant/model. Phiên bản mới không thay đổi bản chốt của thiết bị cũ.
