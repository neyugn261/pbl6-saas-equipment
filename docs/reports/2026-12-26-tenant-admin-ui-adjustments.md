# Checklist chỉnh UI và bảo trì theo phản hồi ngày 26/12/2026

## Phạm vi

Chỉ chỉnh mã nguồn và tài liệu. Theo yêu cầu mới nhất của người dùng, không chạy thêm test, lint, typecheck, build hoặc kiểm tra trực quan sau các thay đổi này. Các số liệu kiểm thử trong bản bàn giao trước thuộc phiên trước, không xác nhận cho lần chỉnh bổ sung này. Chưa commit/push/merge.

## Checklist đã sửa trong code

| Trạng thái | Yêu cầu | Thay đổi | Kết quả thiết kế sau sửa |
| --- | --- | --- | --- |
| Đã sửa | Bỏ hai section thiết bị trong hồ sơ chi nhánh | Loại `equipment` và `responsibility` khỏi danh sách section. Link cũ trở về Tổng quan. Không xóa dữ liệu thiết bị/chi nhánh. | Hồ sơ chi nhánh gọn hơn, không còn hai tab Thiết bị đã bán và Thiết bị chỉ định riêng. |
| Đã sửa | Gộp lệnh công việc vào yêu cầu dịch vụ | Section `requests` có hai chế độ Yêu cầu dịch vụ và Lệnh công việc. Link `#section=orders` chuyển sang `#section=requests&kind=orders`. | Một khu vực quản lý dịch vụ; giữ hai loại hồ sơ và bộ lọc riêng, không trộn hoặc đếm thành một loại. |
| Đã sửa | Lỗi hiển thị bảng thiết bị | Chuyển bảng sang kích thước theo nội dung và layout auto, giữ cuộn ngang trong vùng bảng. Header không bẻ từng ký tự. Cột chi nhánh, ngày bàn giao, bảo hành và trạng thái có độ rộng tối thiểu. | Tránh hai cột mới bị co khoảng 38px và kéo hàng rất cao. Chưa nghiệm thu trực quan lại sau sửa. |
| Đã sửa | Gộp lịch sử bảo trì | Thêm tab con Lịch sử bảo trì trong Bảo trì định kỳ, bỏ mục menu lịch sử riêng. URL cũ chuyển tiếp và giữ bộ lọc; lịch sử riêng của từng thiết bị vẫn truy cập được. | Người dùng tra cứu kế hoạch, công việc, thiết bị cần lập lịch và lịch sử tại cùng một khu vực. |
| Đã sửa | Làm rõ Chờ lập kế hoạch | Đổi tên thành Thiết bị cần lập lịch, mặc định trạng thái WAITING_PLANNING và có giải thích nghiệp vụ. | Phân biệt cam kết bảo trì đã nhập với lịch thực hiện cần chốt. Không hiểu nhầm là yêu cầu sửa chữa đang chờ tiếp nhận. |
| Đã sửa | Nút điều chỉnh bảo trì từng thiết bị | Thêm Điều chỉnh lịch & nội dung tại cột bảo trì của danh sách máy, phần bảo trì trong hồ sơ máy, danh sách kế hoạch và đầu hồ sơ kế hoạch. | Có đường vào trực tiếp, không cần tìm phần chỉnh sửa nằm sâu trong disclosure cũ. |
| Đã sửa | Giữ cam kết gốc khi điều chỉnh | Form cho sửa tên kế hoạch, nội dung, checklist và các kỳ chưa sinh. Giữ gói, số lần tối đa, thời hạn, kiểu lịch và chu kỳ đã cam kết/áp chính sách. | Không ghi đè dữ liệu gói từ file, không đổi giá hoặc quyền lợi. Đây là phương án người dùng đã chọn. |
| Đã sửa | An toàn khi đổi lịch | Form gửi expectedUpdatedAt và lý do. Backend khóa kế hoạch, so phiên bản, giữ các ngày đã sinh task, giữ số kỳ cố định và chặn lịch mới ngoài thời hạn. | Không sửa ngược công việc đã tạo. Với lịch ngày cố định, chỉnh danh sách ngày chưa sinh thay vì chỉ đổi nextDueDate rồi bị scheduler ghi đè. |
| Đã sửa | Lịch sử điều chỉnh | Lưu thay đổi description/checklist/fixedDates và lý do vào lịch sử bảo trì. Màn hình lịch sử hiển thị lý do. | Có thể xem đã đổi nội dung gì và vì sao, trong khi task/WO cũ giữ snapshot đã sinh. |
| Đã sửa | Quyền điều chỉnh | Tenant Admin được bổ sung quyền maintenance:manage hiện có. Form dùng cho Tenant Admin/Service Manager. PATCH kiểm tra branch scope trong transaction; context chỉ cấp cho staff có quyền quản lý bảo trì. | Chủ doanh nghiệp có thể điều chỉnh; Service Manager chỉ sửa trong chi nhánh được cấp. Không mở nút cho khách hàng. |
| Đã sửa | Bỏ KPI và so sánh KTV khỏi báo cáo | Bỏ mount TechnicianKpiPanel khỏi trang Báo cáo dịch vụ. Không xóa API báo cáo hoặc dữ liệu lịch sử. | Trang báo cáo không còn khối KPI/biểu đồ so sánh KTV và không gọi API KPI từ khối đã bỏ. |
| Đã sửa | Kỹ năng từng kỹ thuật viên | Thêm popup cập nhật kỹ năng trên danh sách và hồ sơ KTV. Chọn kỹ năng, mức 1–5 hoặc chưa xếp mức, tìm lĩnh vực, thêm mục danh mục bằng code/tên/mô tả. Dùng API skills và PUT technicians/:id/skills hiện có. | Quản lý được KTV chuyên mảng thiết bị nào; tiếp tục dùng bộ lọc kỹ năng hiện có để tìm người. Không tự phân công ca. |
| Đã sửa | Căn chỉnh form mới | CSS riêng cho popup, hàng chọn kỹ năng/mức, input, checkbox cùng dòng, nhóm checklist và hàng thao tác. | Tránh dùng checkbox như textbox toàn hàng; form có khoảng cách và bố cục thống nhất với Workshop. Chưa chạy nghiệm thu giao diện lại. |

## Ý nghĩa Thiết bị cần lập lịch

File nhập ghi nhận khách được hưởng bảo trì như thế nào, ví dụ gói, thời hạn, số lần hoặc chu kỳ. Lịch thực hiện cần xác định từng lần bảo trì, chi nhánh phụ trách và checklist cụ thể để hệ thống sinh công việc. Một thiết bị có cam kết nhưng chưa có lịch được đưa vào WAITING_PLANNING. Tạo/chốt lịch là việc chuẩn bị thực hiện cam kết, không phải bán gói mới hoặc tạo thêm quyền lợi cho khách.

## Phạm vi chỉnh bảo trì được người dùng chốt

Chỉ sửa lịch và nội dung trong cam kết hiện có. Không đổi gói hoặc quyền lợi nhập từ file.

- Với chu kỳ định kỳ, điều chỉnh ngày đến hạn tiếp theo. Chu kỳ gắn với cam kết hoặc chính sách áp dụng được khóa.
- Với lịch ngày cố định, giữ số lần và các ngày đã sinh công việc; chỉ đổi ngày của kỳ chưa sinh.
- Mô tả và checklist mới dùng cho task được sinh về sau. Không sửa snapshot của task hoặc WO cũ.
- Không mở lại kế hoạch INACTIVE qua form này.
- Lý do bắt buộc trong form mới, có kiểm tra phiên bản để tránh ghi đè từ tab cũ.

## Các trang liên quan

- `/app/organization/branches/:id#section=requests`
- `/app/equipment`
- `/app/equipment/:id#section=policy`
- `/app/maintenance`
- `/app/maintenance?tab=planning`
- `/app/maintenance?tab=history`
- `/app/maintenance/:id?kind=plan`
- `/app/reports`
- `/app/technicians`
- `/app/technicians/:id`

## Chưa làm hoặc cần thao tác sau

- Chưa chạy thêm bất kỳ test/lint/typecheck/build hay nghiệm thu trực quan nào sau khi người dùng yêu cầu chỉ sửa code. Không kết luận lần sửa này đã pass hoặc sẵn sàng merge.
- Chưa build lại thư viện auth và khởi động lại backend để nạp quyền maintenance:manage mới cho Tenant Admin. Lệnh dev:backend của repo có bước build packages khi khởi động. Phiên đăng nhập đang mở có thể cần đăng nhập lại.
- Chưa tự động ánh xạ kỹ năng sang model/nhóm thiết bị, tự chọn KTV hoặc bổ sung quy tắc chặn phân công lệch kỹ năng. Lượt này chỉ quản lý hồ sơ kỹ năng và tái sử dụng bộ lọc sẵn có.
- Không làm đổi gói, thay số lần/quyền lợi, sửa giá hoặc phụ lục thương mại; người dùng đã chọn giữ cam kết hiện có.
- Không sửa ứng dụng mobile, không thay đổi cơ chế reservation kho và không bổ sung hệ thống thanh toán.

## Tệp chính

Frontend dùng `TenantBranchDetail`, `EquipmentDirectory`/`EquipmentGridRow`, `OperationsPages`, `MaintenancePlanningPanel`, `M2Pages`, `WorkOrderReports`, `role-workspace` và hai component mới `MaintenanceAdjustmentButton`, `TechnicianSkillsButton`.

Backend bổ sung vào DTO/controller/service/repository của Maintenance Plan, audit history và catalog quyền có sẵn. Không thêm bảng hoặc migration mới trong lần chỉnh bổ sung này.

## Bổ sung — hai trang lịch sử dạng bảng

Trạng thái: đã sửa mã nguồn, chưa chạy test/lint/build/typecheck hoặc nghiệm thu giao diện theo yêu cầu của người dùng.

| Đã sửa | Kết quả thiết kế |
| --- | --- |
| `/app/maintenance?tab=history` | Thay timeline bằng bảng lịch sử bảo trì. Có thời gian, nhận dạng thiết bị, hoạt động, khách hàng/cơ sở cho nhân viên, người thực hiện, nội dung/lý do và nút xem chi tiết. Giữ phân trang và các điều kiện lọc lịch sử hiện có. |
| `/app/equipment-history` và trang lịch sử riêng của máy dùng cùng component | Thay timeline bằng bảng. Bộ lọc mặc định đóng, chỉ mở khi bấm Lọc nâng cao. Có số điều kiện đã áp dụng, Xóa bộ lọc và Hủy thay đổi. Áp dụng bộ lọc xong sẽ đóng form, giữ điều kiện khi phân trang. |
| Popup xem sự kiện | Hiển thị nội dung đầy đủ, thông tin trước/sau, snapshot và liên kết hồ sơ nguồn. Không bỏ chi tiết chỉ để thu gọn bảng. |
| Căn chỉnh bảng | Header cố định trong vùng cuộn, độ rộng cột tối thiểu, nội dung dài giới hạn trong dòng và xem đầy đủ tại popup, cuộn ngang trong bảng khi khung hẹp. |
| Bộ lọc nâng cao thiết bị | Phân biệt bộ chọn người thực hiện, loại tham chiếu và ID hồ sơ nguồn. Không dùng danh sách loại sự kiện cho các trường tham chiếu. Từ/đến thời điểm được chuyển theo giờ Việt Nam; chặn khoảng đảo ngược trong form. |
| Bộ lọc lịch sử bảo trì | Chỉ hiện Xóa bộ lọc khi thực sự có điều kiện lịch sử; tham số tab/planningState không được tính như bộ lọc lịch sử. Chuyển tab Lịch sử sẽ bỏ tham số planningState và tìm lô của tab lập lịch. |

Mã hiển thị dùng chung nằm tại `apps/web/src/features/workspace/HistoryTable.tsx` và `history-table.css`. Không đổi API, schema, cơ chế quyền hoặc ứng dụng mobile trong lần bổ sung bảng này. Các liên kết/tên tra cứu tiếp tục tuân theo quyền API hiện có. Dùng thông tin nhận dạng đã lưu trong sự kiện khi có; trường hợp không có snapshot thì tra cứu thiết bị hiện tại. Popup vẫn giữ thông tin snapshot gốc để đối chiếu.

Chưa làm: nghiệm thu trực quan trên dữ liệu thật, chạy các bước kiểm tra hoặc commit/push. Không tuyên bố các bảng đã đạt nghiệm thu.
