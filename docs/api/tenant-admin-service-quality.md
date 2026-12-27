# API bổ sung cho Tenant Admin

API qua Gateway giữ bearer token và áp dụng tenant/customer/branch scope tại backend. GET dữ liệu chi phí và phản hồi trả Cache-Control no-store. Đường dẫn Service Request dùng tiền tố /api/service-requests, Asset dùng /api/assets, Work Order dùng /api/workorders.

## Phản hồi và chi phí

| Phương thức | Đường dẫn trong Service Request | Dữ liệu / quyền |
| --- | --- | --- |
| GET | /service-requests/:id/feedback | Phản hồi hiện tại và canSubmit. Khách chỉ thấy đúng customer. Nhân viên theo branch scope. |
| POST | /service-requests/:id/feedback | rating nguyên 1–5, comment tùy chọn tối đa 2.000 ký tự. Chỉ Customer Admin, hồ sơ CLOSED. |
| GET | /service-requests/:id/internal-costs | current, history, currency VND. Chỉ Tenant Admin hoặc Service Manager đúng branch. |
| POST | /service-requests/:id/internal-costs | version nguyên từ 0, reason bắt buộc, items tối đa 30 dòng. Mỗi dòng có type LABOR/TRAVEL, description, quantity nguyên 1–10.000, unitCost chuỗi VND nguyên tối đa 11 chữ số. |
| GET | /service-requests/reports/business | Phân trang, q, from/to theo ngày tạo yêu cầu, branchId, customerId. Trả số liệu đối chiếu, phản hồi, giá trị Cost Estimate đã duyệt và chi phí đã ghi nhận. Chỉ staff có report:read và vai trò quản lý phù hợp. |
| GET | /service-requests/reports/customers | ids phân cách bằng dấu phẩy, tối đa 100. Số yêu cầu đang mở và ngày gửi gần nhất theo khách trong phạm vi tài khoản. |

Sai phiên bản chi phí trả 409 COST_VERSION_CONFLICT. Đã đánh giá khác nội dung trả 409 FEEDBACK_EXISTS. Customer đọc chi phí nội bộ trả 403. Hồ sơ của tenant/customer/branch khác trả 404. Dữ liệu sai định dạng trả 400.

## Thiết bị và trách nhiệm

| Phương thức | Đường dẫn trong Asset | Dữ liệu / quyền |
| --- | --- | --- |
| GET | /equipment/:id/responsibility | Chi nhánh bán, chỉ định riêng, chi nhánh hiệu lực, căn cứ phân bổ, updatedAt và canEdit. Staff có equipment:read. |
| PUT | /equipment/:id/responsibility | soldBranchId, serviceBranchId nullable, updatedAt, reason. Quyền branch:manage. Giữ nguyên chi nhánh bán đã ghi nhận, chống ghi đè phiên bản. |
| GET | /equipment/customer-counts | ids tối đa 100, trả equipmentCount và inWarranty theo khách. Staff có equipment:read. |

POST equipment và dữ liệu thiết bị mới trong đăng ký nhận thêm soldBranchId, serviceBranchId tùy chọn. Bulk nhận defaultSoldBranchId và defaultServiceBranchId hoặc giá trị theo dòng. CSV cơ bản hỗ trợ hai cột ID. Với file 02 trên web, Tenant Admin chọn chi nhánh đại diện đang hoạt động trước khi chọn tệp. Web gửi defaultSoldBranchId cho cả lô khi kiểm tra và xác nhận, bỏ qua mã chi nhánh trong mẫu cũ. Service Manager dùng chi nhánh của tài khoản. Asset kiểm tra chi nhánh thuộc tenant và đang hoạt động khi tạo thiết bị.

GET equipment nhận soldBranchId, serviceBranchId để lọc nơi bán/chỉ định riêng. Bộ lọc serviceBranchId chỉ tìm cấu hình riêng, không suy diễn toàn bộ cơ sở kế thừa. warrantyEndFrom/warrantyEndTo là khoảng ngày hết hạn của bảo hành ACTIVE đã bắt đầu. Backend kiểm tra khoảng ngày hợp lệ.

## Báo cáo và tổ chức

GET /reports/work-orders/summary và /reports/work-orders/overview trong Work Order nhận from/to có múi giờ, to loại trừ, branchId tùy chọn. Tenant Admin chọn được chi nhánh trong tenant, Service Manager không được đọc chi nhánh khác. Overview trả trend theo tháng, outcomes sửa chữa và bảng khối lượng theo chi nhánh.

GET /branches/:id/sites trong Organization nhận q/page/pageSize. Danh sách branches bổ sung primaryStaffCount, servicedSiteCount. Danh sách customers bổ sung siteCount, contactCount. Các số liệu này thuộc database Organization.

GET /maintenance-summary nhận branchId tùy chọn cho Tenant Admin. GET /stocks nhận branchId và lowStock. Các bộ lọc mới phục vụ phạm vi dashboard, không thay đổi quyền xử lý nghiệp vụ.

GET /maintenance-tasks nhận branchId và overdue=true để lấy công việc PENDING/WORK_ORDER_CREATED có scheduledDate trước hôm nay theo giờ Việt Nam. Danh sách và số tổng dùng cùng điều kiện. Bộ lọc branchId trên danh sách plan/task xác thực phạm vi chi nhánh của nhân viên.

Tenant Admin được đọc giá vốn phụ tùng qua API kho để đối chiếu đề xuất. Inventory Staff giữ quyền xem giá vốn theo inventory:manage hiện có. Service Manager chỉ có inventory:read tiếp tục bị loại costPrice khỏi cả cấu trúc lồng nhau. Thay đổi này không cấp quyền mutation kho cho Tenant Admin.

## Điều chỉnh lịch và nội dung bảo trì từng máy

Tenant Admin được cấp thêm maintenance:manage trong catalog role hiện có. Service Manager giữ quyền quản lý bảo trì theo chi nhánh. Khách hàng không được sửa kế hoạch.

GET /maintenance-plans/:id/adjustment-context trả plan và generatedDates cho staff có maintenance:manage. Dùng dữ liệu này để khóa các ngày đã sinh task trong form.

PATCH /maintenance-plans/:id bổ sung expectedUpdatedAt (ISO datetime), reason (tối đa 1.000 ký tự), checklist (theo contract ChecklistItem) và fixedDates cho kế hoạch FIXED_DATES. Form mới gửi phiên bản và lý do; các caller cũ vẫn tương thích với các trường cũ. Sai phiên bản trả 409 PLAN_VERSION_CONFLICT. Không sửa gói, giá, thời hạn, số lần tối đa hay kiểu lịch. Chu kỳ gắn commitment/policy được giữ nguyên. Danh sách ngày cố định giữ các kỳ đã sinh và số lượng kỳ đã chốt; ngày thay thế phải nằm trong thời hạn. Các thay đổi ghi vào history, không cập nhật task/WO cũ.

Kết quả kiểm thử trước đây không xác nhận phần bổ sung này. Người dùng yêu cầu chỉ sửa code, không chạy thêm các kiểm tra.

## Báo cáo dịch vụ trên web

- `GET /reports/work-orders/summary` bổ sung `daily` (day, created, completed) theo giờ Việt Nam và `branches` (branchId, created, completed, open). Ngày không phát sinh được web điền 0. Completed đếm theo ngày hoàn tất, kể cả lệnh cũ. Open chỉ đếm lệnh tạo trong kỳ còn mở tại thời điểm tra cứu. Các mốc cách nhau 7 ngày bắt đầu từ ngày người dùng chọn.
- `GET /service-requests/reports/business` lọc theo ngày tạo yêu cầu, bao gồm ngày cuối theo giờ Việt Nam. Tham số tùy chọn `rating=rated|low|1|2|3|4|5` chọn mọi đánh giá, 1–2 sao hoặc số sao cụ thể. `cost=approved|recorded|missing` chọn hồ sơ có dự toán đã duyệt, đã ghi hoặc chưa ghi chi phí nội bộ.
- Summary bổ sung `approvedCount`, `distribution` theo thứ tự 1 đến 5 sao và `branchRatings` (branchId, average, count). Tất cả dùng cùng tập hồ sơ đã lọc trước phân trang. Hồ sơ không có đánh giá không tham gia tính trung bình.
- Mỗi dòng có `costItems` của lần ghi chi phí mới nhất và `estimateParts` thuộc dự toán đã duyệt. Web đọc riêng số lượng xác nhận dùng từ Inventory theo từng lệnh được phép xem. Không cộng giá dự toán vào chi phí thực tế.

### Phân tích và đối chiếu báo cáo

- `GET /reports/work-orders/summary` bổ sung `types` theo loại lệnh tạo trong kỳ, `outcomes` theo kết quả báo cáo kỹ thuật của lệnh sửa chữa và bảo hành kết thúc trong kỳ, `hours` là số giờ trung bình từ tạo đến hoàn tất (gồm thời gian chờ, bỏ thời điểm âm). Loại lệnh có thể khác loại yêu cầu, ví dụ bảo hành tại hiện trường dùng lệnh sửa chữa. So sánh với kỳ liền trước cùng số ngày. Chỉ số lệnh mở phản ánh trạng thái hiện tại của từng nhóm.
- `GET /reports/work-orders/records` dùng cùng quyền, chi nhánh, from/to như summary. Thêm page từ 1, 20 dòng/trang, equipmentId tùy chọn. Metric nhận created, completed, open, waiting, working, paused, cancelled, finished, mã loại lệnh hoặc mã kết quả. Finished là lệnh tạo trong kỳ hiện đã hoàn tất. Completed tính theo ngày hoàn tất.
- `GET /service-requests/reports/business` nhận categoryId (loại máy hiện tại theo Asset), equipmentId, serviceType (mã loại yêu cầu hoặc incidents), sort (created, number, approved, internal, rating, feedback) và direction (asc, desc). Phân trang và xuất file dùng chung thứ tự.
- Summary thêm eligibleCount, ratedCount và lowCount trước khi lọc sao. Tỷ lệ phản hồi trên yêu cầu đã đóng trong tập yêu cầu tạo trong kỳ. Repeated liệt kê tối đa 5 thiết bị có ít nhất 2 yêu cầu sửa chữa/bảo hành, bỏ yêu cầu đã hủy hoặc bị từ chối. Đây là tần suất yêu cầu, chưa xác định cùng nguyên nhân sự cố.
- Bộ lọc lưu theo phiên tab, doanh nghiệp, tài khoản và vai trò. Mốc cập nhật là giờ trình duyệt nhận số liệu. Xuất Excel chỉ định dạng số tiền tối đa 15 chữ số, giữ chuỗi với giá trị dài hơn để tránh mất chính xác.

### Hoạt động dịch vụ trên Dashboard Tenant Admin

- `GET /reports/work-orders/summary` trả thêm `branches[].byStatus` cho lệnh tạo trong kỳ. Các nhóm loại trừ nhau gồm finished (COMPLETED), working (ACCEPTED, TRAVELLING, IN_PROGRESS), waiting (CREATED, ASSIGNED), paused (ON_HOLD), cancelled (CANCELLED). Tổng năm nhóm bằng created. Nếu chi nhánh chỉ hoàn tất lệnh cũ, byStatus là null.
- Phần chi nhánh chỉ hiển thị nhóm có lệnh tạo mới, tối đa 5 dòng mỗi trang, dùng số lệnh của nhóm lớn nhất làm thang đo chung. Lệnh chưa phân bổ có dòng riêng. Khi xem nhóm này, `GET /reports/work-orders/records?unallocated=true` chỉ trả lệnh có branch_id rỗng trong phạm vi đã cấp.
- Chế độ thời gian dùng daily, gộp theo tháng khi chọn 3, 6 hoặc 12 tháng. Cột theo ngày tạo, đường theo ngày hoàn tất. Các kỳ gồm tháng hiện tại đến hôm nay theo giờ Việt Nam.
