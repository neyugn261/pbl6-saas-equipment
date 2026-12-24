# Kế hoạch đổi luồng xử lý Service Request của Service Manager

Ngày: 13/12/2026. Trạng thái: đã triển khai UI Service Manager trên nhánh
`feature/service-manager-guided-requests`, từ `develop@88eb3f4`. Kết quả
kiểm tra và giới hạn nghiệm thu được ghi trong
[báo cáo UI](../testing/2026-12-13-service-manager-guided-requests.md).

**Cập nhật cùng ngày:** backend phục hồi báo giá hết hạn đã được triển khai riêng
theo [ADR 0033](../decisions/0033-expired-estimate-recovery.md); xem
[báo cáo kiểm tra](../testing/2026-12-13-expired-estimate-recovery.md).
Nội dung hiện trạng hết hạn ở mục 6 bên dưới là baseline trước bản sửa.
Căn cứ: `develop@0ca652f3ca37743fddc2b9e1e630aa57e9203d1c`, đã fetch và
fast-forward từ `3896832`, bổ sung 13 commit; local và `origin/develop` đồng bộ
tại lần kiểm tra. Các file thiết kế local được giữ lại.

Thiết kế luồng tham chiếu: [đặc tả ngày 11/12](2026-12-11-service-request-guided-workspace.md)
và [bản mẫu tương tác](../../outputs/service-request-flow-design/index.html).
**Phạm vi trong tài liệu này được ưu tiên khi khác bản mẫu:** chỉ triển khai
góc nhìn Service Manager và dùng theme web hiện hành. Không đưa CSS, bộ chọn
vai trò, dữ liệu minh họa hoặc trang khách/KTV của bản mẫu vào ứng dụng thật.

## 1. Phạm vi đã chốt

| Thành phần | Phạm vi |
| --- | --- |
| Web Service Manager | Đổi cách tiếp nhận, chốt phương án, báo giá, điều phối và theo dõi SR. |
| Theme | Giữ Workshop: màu, font, nút, badge, card, bảng, menu và shell hiện có. Chỉ sắp xếp nội dung và thêm bố cục cần thiết trong trang SM. |
| Customer Portal | Giữ trang gửi yêu cầu, bình luận/bổ sung, duyệt/từ chối báo giá, xem kết quả, xác nhận/mở lại. |
| Mobile Technician | Giữ Flutter, màn nhận việc, khảo sát, checklist, phụ tùng và báo cáo. |
| Vai trò khác | Tenant Admin, Dispatcher, Technician web và Inventory Staff giữ trải nghiệm hiện có. |
| Backend, DB, event, quyền | Tái sử dụng contract và chuyển trạng thái hiện tại. Không thêm bước bắt buộc, trạng thái hoặc migration. |

Phần điều phối/theo dõi trong kế hoạch là góc nhìn của SM khi tiếp tục xử lý
một SR. Không thiết kế lại toàn bộ module Work Order, kho hoặc bảo trì.

## 2. Vì sao hai phía còn lại có thể giữ nguyên

Khách hàng và kỹ thuật viên vẫn tham gia cùng một quy trình qua dữ liệu và
trạng thái backend. Thay thứ tự trình bày ở web SM không đòi hỏi họ đổi màn hình
khi API, payload, quyền và điều kiện chuyển trạng thái được giữ tương thích.

| Điểm nối | Hành vi đang có cần giữ | SM mới thể hiện |
| --- | --- | --- |
| Khách gửi SR | Tạo `NEW` theo thiết bị và customer scope. | Mở trang xử lý, đọc máy/bảo hành, chờ SM bấm bắt đầu. |
| SM cần thông tin | `request-info` → `AWAITING_INFO`; bình luận CUSTOMER của khách đưa SR về `REVIEWING`. | Nêu rõ câu hỏi và chờ; khi đọc lại thì trở về bước chốt phương án. |
| Báo giá | Gửi → `AWAITING_CUSTOMER_APPROVAL`; Customer Admin duyệt → `ACCEPTED`, từ chối → `COST_REJECTED`. Customer User chỉ đọc. | Chờ đúng revision; duyệt xong chuyển sang điều phối. |
| Phân công | Tạo/assign WO theo API hiện có, cùng chi nhánh. | Một vùng điều phối, giữ nguyên WO mà mobile đang đọc. |
| KTV nhận/từ chối | Nhận → WO `ACCEPTED`; từ chối → WO `CREATED`. | Theo dõi hoặc phân công lại, giữ lý do. |
| Khảo sát | WO `INSPECTION`; hoàn tất hoặc hủy thông thường đưa SR về `REVIEWING`. | Hiện báo cáo khảo sát và tiếp tục chốt phương án. |
| KTV hoàn tất sửa chữa | `RESOLVED`/`PARTIALLY_RESOLVED` → SR `RESOLVED`; `UNRESOLVED` → SR `ACCEPTED`. | Chờ khách xác nhận hoặc lập phương án xử lý tiếp. |
| Khách xác nhận/mở lại | Confirm → `CLOSED`; reopen → `REVIEWING` nếu cần thẩm định, còn lại `ACCEPTED`. | Đọc trạng thái mới và mở đúng việc tiếp theo. |

Không yêu cầu khách/KTV thực hiện thêm xác nhận chỉ vì SM có thanh tiến trình
mới. SM không nhận việc, gửi báo cáo hay duyệt chi phí thay các vai trò đó.
Những phản hồi từ hai phía phải được kiểm tra trong nghiệm thu tích hợp.

## 3. Hiện trạng trên code mới

- `App.tsx::RequestDetailPage` đang dùng chung tại
  `/app/service-requests/:id`, `/portal/requests/:id` và alias `/requests/:id`.
  Không đổi trực tiếp toàn bộ component này rồi mặc định portal không bị ảnh hưởng.
- `OperationsPages.tsx::WorkspaceRequestsPage` là danh sách chung;
  `EstimatePanel.tsx` có cả phần quản lý và phần phản hồi của khách.
- `request-intake.ts` đã có gợi ý ba chặng. Trang vẫn hiện dãy thao tác và các
  panel nên chưa đáp ứng thiết kế một việc chính ở mỗi thời điểm.
- `QuickDispatch.tsx` đã có lưu dấu gửi chưa rõ kết quả và tra cứu WO để đối soát.
  Cần giữ cơ chế đó khi đưa form vào trang.
- `ServiceManagerWorkOrder.tsx` được cả SM, Tenant Admin và Dispatcher sử dụng.
  Mọi thay đổi bố cục tại đây phải giới hạn trong nhánh hiển thị của SM.
- Dashboard thật là `ServiceManagerDashboard.tsx`. Nó có nhóm tiếp nhận, WO
  chờ phân công, tạm dừng, kết quả; query tiếp nhận là
  `NEW,REVIEWING,COST_REJECTED`, chưa có nhóm SR `ACCEPTED`.
  `ServiceDecisionDesk.tsx` cũ có nhóm đó nhưng không phải dashboard SM mặc định.
- Asset đã có `GET /equipment/:id/warranty-status`; SR detail đã có
  `warrantyCheck`, `assessmentRequired`, `coverageAssessment`, `liveEstimate`,
  `nextAction`, `followUp`, `allowedActions`. Kiểu frontend hiện chưa mô tả đủ
  các trường này; bổ sung kiểu cục bộ cho workspace mới theo response thật.

## 4. Thứ tự triển khai

### Bước 1 — Tách điểm vào dành cho Service Manager

Tạo `features/workspace/service-request/ServiceManagerRequestPage.tsx`. Tại
route `/app/service-requests/:id`, dùng adapter chọn trang mới khi
`userType === TENANT_STAFF` và có role `SERVICE_MANAGER`. Các role khác dùng
`RequestDetailPage` cũ. `/portal/requests/:id` tiếp tục trỏ vào trang cũ.
Alias `/requests/:id` tiếp tục theo vai trò tài khoản, giữ bookmark hiện có.

Đặt CSS mới dưới `.sm-request-workspace`, dùng `--shop-*`, `ws-button`,
`ServiceHeader`, `ServiceCard`, badge và các thành phần hiện có. Không sửa
token màu chung, `index.css`, theme Workshop, shell/menu hoặc nạp `design.css`.

Kết quả: mở cùng một SR bằng SM thấy khung mới; portal và các role khác vẫn
thấy khung cũ. Chưa thay hành vi ghi dữ liệu.

### Bước 2 — Xây khung trang và bộ xác định việc tiếp theo

Tách `use-service-request-workspace.ts`, `request-workspace-state.ts` và kiểu
dữ liệu cục bộ. Bộ xác định việc tiếp theo nhận dữ liệu thật của SR, bảo hành,
báo giá, WO, trạng thái tải/lỗi và quyền; không dùng số bước lưu trong browser
làm nguồn nghiệp vụ.

Bố cục theo thứ tự: tiêu đề/trạng thái → năm chặng → mô tả sự cố → khối công
việc hiện tại; hồ sơ máy bên cạnh, trao đổi/lịch sử phía dưới có thể thu gọn.
Mỗi thời điểm tối đa một nút chính; refresh ở tiêu đề, ngoại lệ ở menu. Chặng
hiển thị là **Tiếp nhận → Phương án → Điều phối → Thực hiện → Xác nhận**, không
thêm status DB. Chặng đang chờ có thể không có nút ghi dữ liệu.

Khi mở SR, tự GET thông tin thiết bị và `warranty-status`. Chỉ bấm **Bắt đầu
xử lý** mới POST `review`. Hồ sơ đang xử lý dùng snapshot lúc tiếp nhận làm
căn cứ; tra cứu hôm nay không tự ghi đè kết luận/snapshot. Hiện ngày kiểm tra,
mã máy, model, serial, khách hàng, địa điểm từ dữ liệu thật.

Ưu tiên: lỗi/quyền hoặc kết quả ghi chưa rõ → hồ sơ kết thúc → WO đang mở
(phân biệt khảo sát/sửa chữa) → kết quả chờ phản hồi → báo giá → thẩm định
hoặc điều phối. Theo dõi WO cả khi SR còn `ACCEPTED` do event chưa đồng bộ.
Lỗi đọc WO không có nghĩa là chưa tồn tại WO; không mở nút tạo mới trong ca này.

Kết quả: tải lại/deep link luôn mở đúng công việc; chỉ xem hồ sơ không tự nhận
xử lý. Test bộ xác định bước bằng các tổ hợp dữ liệu và quyền thực tế.

### Bước 3 — Tiếp nhận và quyết định theo bảo hành

Tạo panel thẩm định dành riêng cho SM, tái sử dụng nội dung/contract của
`WarrantyAssessmentPanel`; không chọn sẵn nguyên nhân hoặc kết luận.

| Trường hợp | Nội dung và việc chính | Phần ẩn |
| --- | --- | --- |
| `NEW` | Mô tả, máy, tra cứu bảo hành; **Bắt đầu xử lý**. | Form báo giá, form phân công, kết luận tự chọn sẵn. |
| Còn hạn, cần thẩm định | Điều khoản đã áp dụng, nguyên nhân, kết luận và lý do; **Lưu kết luận**. | Báo giá trống và phân công. |
| Còn hạn, đã `COVERED` hoặc hồ sơ cũ đủ điều kiện accept | Tóm tắt căn cứ; **Tiếp nhận & xếp lịch** gọi accept rồi chuyển khối điều phối. | Editor thẩm định và báo giá. |
| Còn hạn, đã `NOT_COVERED` | Nêu rõ sự cố bị loại trừ và lý do; **Lập báo giá** khi API cho phép. | Tiếp nhận trực tiếp vượt bước duyệt chi phí. |
| Ngoài hạn/đã xác nhận không kèm bảo hành | Ngày/căn cứ, hướng sửa chữa có báo giá. | Hướng dẫn bảo hành còn hạn. |
| `NO_WARRANTY`, hồ sơ chưa đủ rõ | “Chưa ghi nhận bảo hành”; đối chiếu hồ sơ/bổ sung. Chỉ dùng “Không kèm bảo hành” khi nguồn dữ liệu xác nhận. | Kết luận thu phí hoặc miễn phí do tự suy đoán. |
| Chưa rõ nguyên nhân | Chọn **Chưa đủ căn cứ** rồi mở bổ sung hoặc khảo sát, có form tương ứng. | Các form không liên quan. |
| `AWAITING_INFO` | Câu hỏi đã gửi, trao đổi và bên đang cần phản hồi. | Lặp lại form thẩm định, báo giá và phân công. |
| Khảo sát đang chạy/đã hoàn tất | Tiến độ WO `INSPECTION`; xong thì xem báo cáo để chốt phương án. | Xác nhận hoàn tất SR chỉ vì khảo sát xong. |
| Tra cứu lỗi | “Chưa kiểm tra được bảo hành”, **Thử lại**. | Badge không có bảo hành giả. |

Với hồ sơ ngoài hạn nhưng `assessmentRequired` vẫn đúng, backend có thể yêu
cầu kết luận `NOT_COVERED` trước báo giá. Giữ phần ghi nhận ngắn với nguyên
nhân thực tế; chưa rõ thì khảo sát. Không tự bịa nguyên nhân để qua validation.

“Yêu cầu bổ sung”, “Khảo sát”, “Kiểm tra lại bảo hành” chỉ hiện khi hợp lệ.
Từ chối và hủy ở cuối menu, nhập lý do theo API hiện có. Không hủy trực tiếp
SR đang `PROCESSING`; xử lý qua lệnh theo workflow hiện tại.

### Bước 4 — Báo giá theo ngữ cảnh, giữ portal hiện có

Tạo `ManagerEstimateStep.tsx`, dùng API/hỗ trợ tính dòng, chọn phụ tùng, draft
và `EstimateReview` hiện có. Không thay phần render/handler phê duyệt dành
cho khách của `EstimatePanel`. Nếu tách logic dùng chung, giữ default và
contract cũ, kiểm thử portal trước/sau.

Luồng SM: **Nhập báo giá → Xem lại → Gửi báo giá → Chờ khách → Điều phối**.
Một nút chính theo bước; lưu nháp/quay lại là phụ. Chỉ mount editor khi đang
soạn, đọc khi chờ duyệt. Giữ số lượng, đơn giá, hạng mục, phạm vi, hạn, revision
và dấu gửi chưa rõ kết quả khi tiếp tục nháp. Tổng dùng response backend.

Khách từ chối: hiện lý do và mở lập bản mới theo API. Khách duyệt: SR
`ACCEPTED`, SM chuyển điều phối, không bắt accept lần nữa. Sửa bản đang gửi
dùng revise để giữ lịch sử. Giữ quyền Customer Admin phê duyệt và giá catalogue
phụ tùng theo quy tắc hiện có.

Báo giá hết hạn: theo backend ADR 0033 ở mục 6, SR đủ điều kiện trở về xem xét
và SM lập nháp mới. Có thể điền sẵn nội dung bản cũ, nhưng phải kiểm tra giá,
hạn và gửi lại cho khách duyệt; không mở lại bản EXPIRED để khách phê duyệt.

### Bước 5 — Gộp tạo lệnh và phân công trong một vùng điều phối

Tạo `ManagerDispatchStep.tsx`; tái sử dụng cơ chế gửi/đối soát của
`QuickDispatch`, API `/work-orders` và assign.

**Điều chỉnh khi triển khai:** `/work-orders/quick-dispatch` hiện trả 500 vì
ghi `createdAt` vào lịch sử chỉ có trường `changedAt`. UI gọi tạo lệnh rồi
phân công bằng hai API hiện có; nếu phân công thất bại thì giữ lệnh đã tạo,
tiếp tục phân công trên lệnh đó. Không sửa backend trong nhánh giao diện này.

- Đủ phương án, chưa có WO: một form với loại công việc, địa chỉ, người được
  giao, khoảng lịch, ghi chú. Máy/khách lấy từ SR, không nhập lại ID.
- Mặc định **Tạo lệnh & phân công**. “Phân công sau” là lựa chọn trong form,
  tạo WO `CREATED`; sau đó cùng vùng này hiện **Phân công kỹ thuật viên**.
- Đã có WO: dùng WO đó; không hiện nút tạo thêm dù SR chưa kịp đổi trạng thái.
- Khảo sát dùng `type: INSPECTION`; sửa chữa chỉ tạo khi SR đủ điều kiện.
- KTV cùng chi nhánh; dùng quy tắc giờ Việt Nam hiện có. Không coi AVAILABLE
  là chứng minh không trùng lịch. Thiếu chi nhánh thì hướng dẫn theo quyền.
- Nhận phản hồi không rõ: giữ dấu đang chờ theo tenant/user/SR, khóa gửi mới,
  **Kiểm tra lệnh đã tạo**; không thử lại POST mù hoặc bỏ dấu khi đổi bước.
- Sau thành công giữ trang SR, hiện WO/người/lịch/trạng thái và link mở lệnh.

Nếu mở trang WO để phân công, đặt `ManagerOrderActions` lên trước các phần
phụ tùng/báo cáo **chỉ trong nhánh SM**. Gỡ bản trùng ở vị trí cũ trong nhánh
đó. Tenant Admin/Dispatcher và Technician web giữ thứ tự cũ.

### Bước 6 — Theo dõi, kết quả và đường quay lại hàng chờ

SM thấy người phụ trách, lịch, tiến độ và trở ngại theo WO; không hiện nút
thực hiện việc của KTV. Phân công lại/đổi lịch/hủy chỉ theo `allowedActions`
hiện hành. KTV từ chối thì cho phân công lại; tạm dừng thì nêu lý do và link
đến xử lý liên quan. Không luôn mở form phụ tùng trên trang SR.

`RESOLVED`: hiển thị kết quả, chờ khách xác nhận bằng portal cũ. Kết quả một
phần phải nêu phần còn lại. `UNRESOLVED`: giữ báo cáo và mở hướng xử lý tiếp.
Khách reopen thì lấy trạng thái server mới để chọn chặng. Đã đóng/từ chối/hủy
hiện thông tin kết thúc, không hiện form nghiệp vụ. Xác nhận thay khách chỉ là
thao tác phụ đã có, cần ghi nhận căn cứ; không tự đóng hồ sơ.

Danh sách dành cho SM có các nhóm việc theo ngữ cảnh, link **Xử lý yêu cầu**
đi vào trang mới và giữ bộ lọc khi quay lại. Giữ render danh sách portal cũ;
tách `ServiceManagerRequestsPage` nếu cần tránh sửa component dùng chung.

Trong tab dịch vụ của `ServiceManagerDashboard`, bổ sung nhóm SR `ACCEPTED`
“Đã tiếp nhận — kiểm tra điều phối”. Tổng từ server mang nghĩa số SR đã tiếp
nhận, không khẳng định tất cả chưa có WO. Khi mở từng SR phải kiểm tra WO đang
mở. Không cộng SR và WO thành số ca duy nhất vì có thể chồng nhau lúc event
đang đồng bộ. Giữ các nhóm model/bảo trì ngoài thay đổi này.

### Bước 7 — Nghiệm thu luồng SM và tương thích hai phía

Kiểm thử unit cho bộ xác định bước; kiểm thử component cho điều kiện hiện/ẩn,
không tự POST khi mount và payload đúng API. Dùng harness/test có sẵn trong
`apps/web/test`, không thêm thư viện chỉ để thay bố cục.

Nghiệm thu tích hợp tối thiểu:

1. Còn hạn được bảo hành: khách gửi → SM thẩm định/accept/phân công → mobile
   nhận/thực hiện/báo cáo → portal xác nhận → SM thấy hồ sơ đóng.
2. Ngoài hạn/còn hạn bị loại trừ: SM gửi dự toán → portal hiện đúng revision,
   quyền Customer Admin và số tiền → duyệt → SM điều phối → hoàn tất như cũ.
3. Khách từ chối chi phí; SM lập bản mới và gửi lại, portal giữ lịch sử.
4. Yêu cầu bổ sung → khách bình luận qua portal cũ → SM tiếp tục xem xét.
5. Khảo sát qua mobile cũ → SM xem báo cáo rồi chốt phương án, không đóng SR.
6. KTV từ chối/tạm dừng; WO có sẵn; hủy WO để phân công lại; kết quả một phần,
   chưa xử lý được; khách mở lại.
7. Chưa ghi nhận bảo hành, thiếu quyền/chi nhánh, dependency lỗi, hết hạn báo
   giá, hai SM cùng thao tác, bấm lặp, mất phản hồi sau ghi, reload/đổi tài khoản.

So sánh portal trước/sau bằng cùng dữ liệu: tạo yêu cầu, duyệt/từ chối dự toán,
trao đổi, kết quả, đóng/mở lại. Chạy hành trình thật trên bản mobile hiện có;
không cần sửa Flutter để tham gia nghiệm thu. Chụp UI SM 1440/390 px và portal
để xác nhận theme cùng các màn cũ. Test bản mẫu không thay kiểm tra API thật.

Chạy `pnpm --filter web test`, `lint`, `typecheck`, `build`; cập nhật test phù
hợp thay bố cục nhưng giữ các assertion quyền, payload và chống gửi trùng.
Kiểm tra diff so với baseline không có backend, schema, event contract, mobile,
theme toàn cục hoặc thay hành vi portal. Ghi kết quả thực chạy và phần chưa
nghiệm thu trong báo cáo, không coi test mô phỏng là E2E.

## 5. Tiêu chí hoàn thành

- SM vào SR thấy ngay sự cố, máy, bảo hành và việc cần làm; tối đa một nút chính.
- Không đồng thời hiện thẩm định, báo giá trống và phân công khi không phù hợp.
- Tự tra cứu bảo hành khi mở; review/accept chỉ xảy ra do thao tác rõ ràng.
- Các biểu mẫu giữ quyền, validation, snapshot, draft và cách xử lý kết quả
  chưa rõ; không tạo trùng lệnh hoặc bỏ qua duyệt chi phí.
- Khách hàng và kỹ thuật viên hoàn tất luồng bằng giao diện cũ; SM đọc được
  phản hồi và tiếp tục đúng bước. Giữ theme Workshop và các role khác.
- SR đã duyệt chi phí/đã tiếp nhận còn đường vào điều phối từ bàn làm việc.
- Báo giá hết hạn tiếp tục qua nháp n+1 theo ADR 0033, giữ lịch sử bản cũ và
  yêu cầu khách chấp thuận lại.

## 6. Hạng mục backend nằm ngoài đợt đổi UI

**Đã xử lý riêng trước UI theo ADR 0033.** `expireEstimateIfDue` và
`expireLockedEstimate` chuyển bản mới nhất hết hạn thành EXPIRED và đưa SR
đủ điều kiện từ chờ khách về `REVIEWING` trong cùng transaction với lịch sử
và event. Giữ snapshot bảo hành và bản cũ, chỉ dùng create-estimate để lập
nháp n+1; không cần endpoint renew mới hoặc migration.

List/summary đối soát trước khi lọc/đếm; detail, danh sách estimates và tạo
nháp cũng phục hồi các hồ sơ EXPIRED cũ còn chờ khách. Không lùi hồ sơ có
revision thay thế, WO đang mở hoặc đã tiếp tục/kết thúc. Khách luôn phải
duyệt lại bản mới. Kiểm tra backend được ghi trong báo cáo liên kết đầu tài
liệu; phần điền sẵn từ bản cũ và nghiệm thu UI SM thuộc đợt frontend.

Tương tự, bỏ thẩm định bắt buộc cho máy ngoài hạn hoặc tự tiếp nhận khi mở
trang đều đổi nghiệp vụ; không triển khai ngầm trong kế hoạch frontend này.

## 7. Kiểm tra baseline sau cập nhật develop

Đã chạy trên `0ca652f` ngày 13/12/2026:

| Lệnh | Kết quả |
| --- | --- |
| `pnpm --filter web test` | 282/282 pass, không skip. |
| `pnpm --filter web lint` | Pass. |
| `pnpm --filter web typecheck` | Pass. |
| `pnpm --filter web build` | Pass; còn cảnh báo PlatformPages vừa import tĩnh vừa import động và chunk lớn hơn 500 kB. |

Đây là kiểm tra code vừa cập nhật. Chưa triển khai UI mới, chưa migrate hoặc
seed lại DB, chưa chạy E2E với backend/portal/mobile thật trong nhiệm vụ lập
kế hoạch này.
