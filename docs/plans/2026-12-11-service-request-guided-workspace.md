# Thiết kế luồng xử lý yêu cầu dịch vụ trên web

Ngày: 11/12/2026. Bản đề xuất để review trải nghiệm trước khi triển khai.
Căn cứ: code `develop@3896832`, quyền trong `packages/auth`, workflow Service
Request/Work Order hiện hành. Các trang vận hành và backend chưa được thay đổi.

**Cập nhật phạm vi ngày 13/12/2026:** triển khai chỉ luồng web của Service Manager,
giữ theme Workshop hiện có; Customer Portal và mobile Technician giữ nguyên.
Các góc nhìn khách/KTV dưới đây là tham chiếu điểm nối nghiệp vụ của bản mẫu.
Phạm vi và thứ tự triển khai hiện hành nằm trong
[kế hoạch Service Manager trên develop mới](2026-12-13-service-manager-request-ui-implementation.md).

Bản mẫu tương tác: [Mở bản thiết kế](../../outputs/service-request-flow-design/index.html).
Bản mẫu dùng dữ liệu minh họa trong bộ nhớ, có bộ chọn tình huống và góc nhìn;
không kết nối API, không ghi dữ liệu nghiệp vụ. Một số nút biểu diễn trải nghiệm
mục tiêu; các phụ thuộc backend được ghi ở cuối tài liệu.

## 1. Cấu trúc trải nghiệm

Service Manager mở một yêu cầu và tiếp tục công việc tại **Trang xử lý yêu cầu**,
không phải chọn giữa nhiều trang tiếp nhận, bảo hành và dự toán. Trang nhớ bước
theo dữ liệu đã lưu trên server. Người dùng được đưa tới bước còn cần xử lý,
không bị yêu cầu đi lại các bước đã hoàn tất.

Thanh tiến trình gồm **Tiếp nhận → Phương án → Điều phối → Thực hiện → Xác nhận**.
Đây là cách trình bày giao diện, không thêm trạng thái database.

Mỗi thời điểm có tối đa một nút chính cho công việc hiện tại. Khi đang chờ người
khác hoặc hồ sơ đã kết thúc, có thể không có nút ghi dữ liệu nào. Nút phụ là quay
lại, lưu nháp hoặc mở thông tin liên quan; hành động ngoại lệ nằm trong menu
“Thao tác khác” và chỉ xuất hiện nếu hợp lệ. Không hiện một dãy nút bị vô hiệu hóa.

### Bố cục trang

1. **Tiêu đề:** số yêu cầu, tên sự cố, trạng thái dễ hiểu, mức ưu tiên; nút cập
   nhật nhỏ ở góc. Link trở về danh sách giữ nguyên bộ lọc.
2. **Tiến trình năm chặng:** đánh dấu chặng hiện tại; chặng chưa tới không là nút
   bỏ qua điều kiện. Có khảo sát thì hiện một vòng việc nhỏ bên trong Phương án.
3. **Sự cố cần xử lý:** mô tả nguyên văn, thời điểm gửi, người liên hệ, vị trí phục
   vụ nếu đã ghi nhận. Không giấu mô tả trong tab. Trường còn thiếu hiện “Chưa ghi
   nhận”, không suy ra từ model hay tài khoản.
4. **Khối công việc hiện tại:** tiêu đề theo việc phải làm, một câu hướng dẫn,
   dữ liệu/form cần thiết và một nút chính.
5. **Hồ sơ máy bên cạnh:** tên/mã, model, serial, khách hàng, site/location, tình
   trạng bảo hành, thời điểm kiểm tra; điều khoản và lịch sử mở rộng khi cần.
   Màn hình hẹp đưa nhận diện máy và badge bảo hành lên trước khối công việc.
6. **Trao đổi và lịch sử:** thu gọn bên dưới. Tự mở trao đổi khi đang chờ bổ sung;
   tự mở thông báo mới liên quan, không tự mở toàn bộ nhật ký hay tab phụ tùng.

Không đưa danh mục kho, lịch sử điều chỉnh tồn, form bảo trì, toàn bộ hồ sơ bàn
giao hay KPI vào luồng tiếp nhận. Chúng là link tra cứu theo ngữ cảnh khi cần.

## 2. Danh sách yêu cầu và lúc mở hồ sơ

Danh sách mặc định “Cần tôi xử lý”, có nhóm “Chờ khách”, “Đội đang thực hiện” và
“Đã kết thúc”. Mỗi dòng có số yêu cầu, sự cố, máy/khách, việc tiếp theo, bên đang
chịu trách nhiệm và thời gian cập nhật. Việc đã duyệt chi phí nhưng chưa có WO
phải xuất hiện trong nhóm cần điều phối, không biến mất khỏi bàn làm việc.

- Bấm dòng hoặc “Xử lý yêu cầu” mở `/app/service-requests/:id`.
- Khi mở, tự đọc SR, thiết bị và tình trạng bảo hành. Đây là tra cứu chỉ đọc.
- Với SR mới, nút chính là **Bắt đầu xử lý**. Bấm nút mới gọi `review`, chụp kết
  quả bảo hành và chuyển sang REVIEWING; sau đó mở đúng nội dung của Phương án.
- Không tự POST review khi mount trang, tải lại, xem thông báo hoặc mở link chia
  sẻ. Việc xem hồ sơ không được coi là đã nhận xử lý.
- Với SR đang xử lý, dùng kết quả đã chụp lúc xét duyệt để trình bày quyết định.
  Có thể đọc bảo hành hiện tại để báo khác biệt, nhưng không tự ghi đè snapshot.
- Nếu trạng thái/nhân viên/quyền thay đổi thì tải lại, xác định lại việc tiếp theo.
  Không để local step của trình duyệt trở thành nguồn trạng thái nghiệp vụ.

## 3. Cách biểu diễn bảo hành

Luôn tách **thời hạn của thiết bị** và **kết luận cho sự cố**. Màu xanh “Còn thời
hạn” không được tự mang nghĩa mọi lỗi đều được sửa miễn phí.

| Dữ liệu xác nhận | Nội dung chính | Nội dung giải thích |
| --- | --- | --- |
| IN_WARRANTY | Còn thời hạn bảo hành · đến DD/MM/YYYY | Cần đối chiếu nguyên nhân với điều khoản đã áp dụng nếu hồ sơ yêu cầu thẩm định. |
| OUT_OF_WARRANTY | Ngoài thời hạn bảo hành | Hiện ngày kết thúc hoặc ngày chưa bắt đầu nếu có căn cứ; không luôn gọi là “đã hết hạn”. |
| NO_WARRANTY, chưa có căn cứ khác | Chưa ghi nhận bảo hành | Không đồng nhất thiếu dữ liệu với khách đã mua máy không kèm bảo hành. Cho đối chiếu hồ sơ gốc. |
| Có nguồn xác nhận không kèm bảo hành | Không kèm bảo hành | Nêu căn cứ đã ghi nhận; đi theo phương án có báo giá. |
| Cam kết còn UNKNOWN/chờ đối chiếu | Chưa đủ căn cứ kết luận | Ưu tiên đối chiếu hồ sơ, bổ sung thông tin hoặc khảo sát; không tự nhận bảo hành hoặc thu phí. |
| API lỗi/thiếu quyền/chưa cấu hình | Chưa kiểm tra được bảo hành | Nút “Thử lại”; không thay bằng “Không có bảo hành”. |

Khi xem lại hồ sơ cũ, hiển thị “Kết quả khi tiếp nhận, kiểm tra lúc …”. Nếu khác
tra cứu hôm nay, chỉ báo “Hồ sơ bảo hành hiện tại đã thay đổi” và cho mở chi tiết.
Code hiện xét hạn theo thời điểm kiểm tra, không tự đổi sang ngày khách báo hỏng.

Điều khoản dùng **snapshot đã áp dụng cho đúng máy**, kể cả cam kết nhập từ bên
bán. Không dùng chính sách mặc định mới nhất của Model để phán xét máy đã bàn giao.

## 4. Chặng Phương án: từng trường hợp cụ thể

### A. Còn hạn, sự cố thuộc bảo hành

- Nếu hồ sơ yêu cầu thẩm định: hiện điều khoản liên quan, nguyên nhân, kết luận
  Được bảo hành/Không thuộc bảo hành và lý do/bằng chứng. Không chọn sẵn lỗi nhà
  sản xuất hay kết luận Được bảo hành. Nút **Lưu kết luận**.
- Chưa biết nguyên nhân: link **Chưa đủ căn cứ** mở lựa chọn “Khảo sát tại máy”
  hoặc “Yêu cầu bổ sung”. Đây là quyết định điều hướng, không gửi UNKNOWN giả
  vào API thẩm định vốn chỉ chấp nhận COVERED/NOT_COVERED.
- Đã lưu COVERED: thay form bằng tóm tắt “Sự cố được bảo hành” và căn cứ. Nút
  **Tiếp nhận & xếp lịch** gọi accept, sau thành công mở form điều phối.
- Hồ sơ cũ không yêu cầu thẩm định: hiện kết quả theo quy tắc backend hiện hành,
  cho xem điều khoản nếu có và nút tiếp nhận. Không bắt điền form không cần thiết.
- Không hiện bảng báo giá trống, nút gửi dự toán hoặc trường tiền. Không dùng
  chữ “miễn phí toàn bộ” khi dữ liệu chỉ xác nhận phạm vi bảo hành sự cố này.

### B. Còn hạn nhưng lỗi không thuộc phạm vi bảo hành

Thẩm định lưu NOT_COVERED kèm nguyên nhân/lý do. Khối kế tiếp nêu rõ “Thiết bị
còn hạn, sự cố này không thuộc phạm vi bảo hành” và lý do ngắn. Nút **Lập báo giá**.
Nếu chưa xác định được công việc cần làm, chọn khảo sát thay vì ép nhập giá.
Không cho bấm tiếp nhận trực tiếp để vượt qua phê duyệt chi phí. Không VOID bảo
hành cả máy do một sự cố bị loại trừ.

### C. Ngoài thời hạn hoặc xác nhận không kèm bảo hành

Hiện trạng thái, ngày/căn cứ và giải thích “Cần thống nhất phạm vi và chi phí với
khách”. Nếu đủ chẩn đoán, nút **Lập báo giá**; nếu chưa đủ, mở khảo sát. Không
hiện form yêu cầu chứng minh còn hạn hay nút Tiếp nhận bảo hành.

Với hồ sơ policy-backed mà backend vẫn yêu cầu NOT_COVERED trước khi lập báo
giá, dùng phần ghi nhận ngắn với nguyên nhân thực tế và lý do. Nếu chưa biết
nguyên nhân, đi khảo sát; không tự bịa giá trị cause chỉ để qua validation. Muốn
bỏ hẳn điều kiện này ở trường hợp ngoài hạn cần thống nhất thay đổi backend.

### D. Thiếu dữ liệu hoặc chưa rõ nguyên nhân

Chỉ mở hai lựa chọn khi người quản lý chọn “Chưa đủ căn cứ”:

| Lựa chọn | Form cần nhập | Sau khi xác nhận |
| --- | --- | --- |
| Bổ sung từ khách | Câu hỏi tự nhập, mỗi mục một nội dung | AWAITING_INFO. Khách trả lời những mục đã biết. Quản lý quyết định hỏi thêm hay xác nhận đủ để trở về REVIEWING. |
| Khảo sát tại máy | Mục tiêu khảo sát, địa điểm, người được giao và lịch dự kiến | Tạo WO INSPECTION; trang yêu cầu hiện tiến độ khảo sát và người thực hiện. Chưa tạo lệnh sửa chữa. |

Khảo sát là vòng việc trong Phương án. Khi hoàn tất/hủy khảo sát, SR trở về
REVIEWING (trừ hủy luôn yêu cầu). Hiện tóm tắt và link báo cáo, nút **Xem kết quả
và chốt phương án**. Không hiện Xác nhận hoàn tất yêu cầu chỉ vì khảo sát đã xong.
Khảo sát chưa ra nguyên nhân thì hiện rõ thiếu gì và chọn bổ sung/khảo sát tiếp
có chủ đích. Không tự sinh khảo sát lặp.

Phạm vi INSPECTION hiện hành là khảo sát không thu phí theo hướng dẫn nghiệp vụ
đang có. Nếu muốn tính phí khảo sát cần quyết định riêng; không nhập nhằng với
phí sửa chữa hoặc bỏ qua đồng ý chi phí của khách.

## 5. Báo giá: chỉ xuất hiện khi cần

1. **Lập:** form phạm vi công việc, hạng mục, số lượng, đơn giá, hạn và ghi chú.
   PART chọn từ Inventory, dùng giá chuẩn, không sửa giá vốn/giá chuẩn tại đây.
   Phụ tùng và số khả dụng chỉ để tham khảo; duyệt báo giá chưa là giữ/xuất hàng.
2. **Xem lại:** hiển thị bản khách sẽ nhận. Nút chính **Gửi báo giá**, nút phụ
   **Quay lại chỉnh sửa**. Lưu nháp là hành động phụ, có thông báo đã lưu rõ ràng.
3. **Chờ phản hồi:** quản lý thấy phiên bản, tổng, hạn, người cần phản hồi. Không
   hiện editor, nút tiếp nhận hay tạo WO sửa chữa. Sửa báo giá ở menu sẽ tạo
   revision mới theo API; không ghi đè nội dung khách đã xem.
4. **Khách duyệt:** Customer Admin thấy phạm vi/hạng mục/tổng/hạn và hai quyết
   định rõ “Chấp thuận báo giá” / “Từ chối” (có lý do). Customer User chỉ đọc
   và thấy thông báo cần người đại diện phản hồi, không có nút duyệt giả.
5. **Đã duyệt:** SR ACCEPTED, quản lý thấy tóm tắt chi phí đã thống nhất, nút
   **Xếp lịch & phân công**. Không yêu cầu bấm tiếp nhận thêm lần nữa.
6. **Từ chối:** hiện lý do; nút **Lập báo giá mới**. Dừng yêu cầu ở Thao tác khác.
   Không cho sửa bản bị từ chối như thể khách chưa từng xem.
7. **Hết hạn:** mục tiêu là “Cần gửi báo giá mới”, giữ lịch sử và mở revision mới.
   Cập nhật 13/12 theo [ADR 0033](../decisions/0033-expired-estimate-recovery.md):
   backend phục hồi SR đủ điều kiện về REVIEWING khi bản mới nhất hết hạn,
   SM lập nháp n+1 qua API có sẵn. Giữ bản cũ EXPIRED, khách phải duyệt lại.
   UI SM có thể điền sẵn nội dung bản cũ và cho kiểm tra giá/hạn mới.

Ngoài bảo hành nhưng hỗ trợ miễn phí vẫn dùng báo giá 0 và khách chấp thuận
theo quy trình hiện hành. Không thêm nút “Bỏ qua báo giá”.

## 6. Điều phối: một biểu mẫu

Nút **Xếp lịch & phân công** mở một vùng nội dung trong chặng Điều phối:

- Phạm vi đã chốt, máy, địa chỉ phục vụ và loại công việc; thông tin có sẵn tự
  điền. Cho người quản lý kiểm tra, không nhập lại mã khách/model/serial.
- Chọn kỹ thuật viên cùng chi nhánh, xem lịch công việc liên quan và kỹ năng.
  AVAILABLE/BUSY không là bằng chứng không trùng lịch; không hứa tự tối ưu lịch.
- Khoảng bắt đầu/kết thúc có múi giờ Việt Nam, ghi chú điều phối tùy chọn.
- Nút chính **Tạo lệnh & phân công**. Bấm xong giữ trang yêu cầu, hiện mã WO,
  người được giao và trạng thái chờ nhận; có link mở chi tiết lệnh.
- Phải chọn kỹ thuật viên trước khi **Tạo lệnh & phân công**, kể cả khi khảo sát.
  Lịch tháng đánh dấu ngày có việc, thu gọn theo tuần và xem ca theo ngày (UTC+7).
  Chọn giờ bắt đầu và thời lượng hoặc chỉnh giờ kết thúc. Khi tạo mới, dùng
  `POST /work-orders/quick-dispatch` để tạo và giao trong một giao dịch.
  Phân công và đổi lịch phải có đủ hai mốc giờ và không trùng với ca khác
  đang giao cho cùng kỹ thuật viên. Cho phép hai ca nối tiếp nhau.
- Nếu đã có WO chưa kết thúc, thay form bằng WO đó. Không tiếp tục hiện nút tạo
  lệnh dù SR còn ACCEPTED do event đang đồng bộ. Query lỗi thì chưa đủ căn cứ
  kết luận không có WO.
- Tạo lệnh/nhận phản hồi không rõ: giữ ngữ cảnh, nút **Kiểm tra lệnh đã tạo**,
  không gửi lại POST mới hoặc tạo lệnh ở tab khác để “thử”.
- Chưa có chi nhánh: Tenant Admin phân bổ theo API hiện có. Service Manager
  không tự chọn chi nhánh để mở quyền, chỉ thấy hướng xử lý phù hợp quyền.

WO đã tồn tại cũng dùng phần điều phối này. Trang WO chuyên sâu đặt phân công
ngay đầu khi CREATED, không để sau phần phụ tùng/báo cáo/checklist. SR hiển thị
tóm tắt; WO xử lý chi tiết có link trở lại yêu cầu.

Bảo trì sinh WO từ Maintenance Task đi thẳng tới Điều phối; không tạo SR giả
hoặc ép đi lại luồng bảo hành/báo giá sự cố.

## 7. Thực hiện: mỗi vai trò thấy đúng việc

| Tình trạng WO | Service Manager | Technician trên web |
| --- | --- | --- |
| CREATED | Phân công kỹ thuật viên | Không xuất hiện trong công việc chưa được giao |
| ASSIGNED | Chờ kỹ thuật viên nhận; đổi người/lịch trong menu hợp lệ | Nút chính Nhận việc, Từ chối là lựa chọn phụ có lý do |
| KTV từ chối | Hiện lý do và nút Phân công người khác | Phân công cũ nằm trong lịch sử |
| ACCEPTED | Theo dõi lịch/người; chỉ đổi người khi API cho phép | Bắt đầu công việc; Bắt đầu di chuyển là lựa chọn nếu cần |
| TRAVELLING | Theo dõi tiến độ | Bắt đầu công việc |
| IN_PROGRESS | Theo dõi; xem trở ngại/phụ tùng khi có | Checklist cần làm ở đầu; nút Hoàn tất công việc, Tạm dừng là thao tác phụ |
| ON_HOLD | Lý do, bên cần tháo gỡ, thông tin liên quan | Tiếp tục công việc theo quyền hiện hành |
| COMPLETED | Xem kết quả, không có nút hoàn tất lại | Báo cáo đã nộp và việc đối soát phụ tùng nếu phát sinh |

Không buộc mọi ca đều mở form phụ tùng, chụp ảnh hay ký khách hàng. Chỉ mở mục
phụ tùng khi có nhu cầu/dữ liệu. KTV/SM lập phiếu theo quyền; kho nhận/cấp/trả
trong workspace kho. Luồng tiếp nhận không yêu cầu quản lý thực hiện thay kho.

Hoàn tất mở form báo cáo: kết quả, nội dung đã làm, tóm tắt cho khách, tình trạng
máy theo dữ liệu hỗ trợ; chưa giải quyết phải có lý do, một phần phải nói rõ
phần còn lại. Checklist bắt buộc được kiểm tra trước submit. Xác nhận/chữ ký
hiện trường không tự thay bước khách xác nhận đóng SR.

Nếu có inventory operation HELD, chỉ dẫn đối soát với kho và chặn hoàn tất
theo backend. Không yêu cầu xác nhận đã dùng phụ tùng trước khi có Service Report;
API hiện xác nhận sử dụng sau báo cáo. Không tạo vòng điều kiện không thể hoàn tất.

Hủy WO đang thực hiện mở form riêng, mặc định giữ SR để điều phối lại. Hủy cả
yêu cầu là lựa chọn có giải thích rõ. Không hiện nút hủy SR trực tiếp khi
PROCESSING. Phân công lại chỉ khi allowedActions có assign (trước TRAVELLING).

## 8. Kết quả và xác nhận

| Kết quả | Trang xử lý yêu cầu | Nút chính |
| --- | --- | --- |
| RESOLVED | Chờ khách xác nhận, tóm tắt kết quả và tài liệu CUSTOMER | Khách: Xác nhận đã xử lý xong |
| PARTIALLY_RESOLVED | Chỉ xử lý một phần; hiện phần còn lại trước câu xác nhận | Khách: Xem và phản hồi kết quả; có xác nhận phạm vi đã làm hoặc yêu cầu xử lý tiếp |
| UNRESOLVED | Cần phương án tiếp theo, giữ lý do và lịch sử WO cũ | Quản lý: Xem xét xử lý tiếp; sau đó điều phối khi đủ điều kiện |
| Khách mở lại | Ghi rõ lý do khách phản hồi; đánh giá hoặc điều phối theo SR server trả về | Theo allowedActions, không mặc định luôn quay về cùng một bước |
| CLOSED | Thời điểm và người xác nhận, tóm tắt kết quả | Không có nút nghiệp vụ ghi dữ liệu |
| REJECTED/CANCELLED | Lý do/người/thời điểm kết thúc | Không có nút nghiệp vụ ghi dữ liệu |

Quản lý ở RESOLVED ưu tiên theo dõi phản hồi. “Ghi nhận xác nhận thay khách” là
thao tác phụ theo quyền hiện có, chỉ dùng khi có xác nhận thực tế bên ngoài;
không hướng dẫn đóng thay chỉ vì khách chưa trả lời. Không tự động đóng.
Chưa có báo giá không được diễn giải thành tổng chi phí bằng 0.

## 9. Quy tắc hiển thị và tình huống lỗi

| Nội dung | Chỉ mở khi |
| --- | --- |
| Form thẩm định | Đúng chặng, cần kết luận, có quyền; kết luận đã lưu chuyển sang tóm tắt |
| Form báo giá | Hợp lệ tạo/sửa draft; chờ duyệt chỉ là bản đọc |
| Phân công | Chưa có WO hoặc WO cho phép assign |
| Phụ tùng | Đã có WO, có nhu cầu/dữ liệu và có quyền |
| Báo cáo hoàn tất | KTV được giao, trạng thái cho phép complete |
| Tài liệu khách xem | CUSTOMER visibility, thuộc đúng scope, đã được công bố |
| Menu ngoại lệ | Đúng role và allowedActions; từ chối/hủy ở nhóm cuối, không nằm cạnh nút chính |

Thứ tự ưu tiên xác định khối công việc: lỗi dữ liệu/quyền → hồ sơ kết thúc → WO
đang mở → kết quả chờ phản hồi → báo giá chờ/từ chối/hết hạn → tiếp nhận/thẩm
định → điều phối. Không chọn chặng chỉ dựa vào status SR vì event có độ trễ và
INSPECTION cũng có SR PROCESSING.

API trả lỗi không biến thành danh sách trống, không bảo hành, giá 0 hay không có
lệnh. Không rõ kết quả ghi thì khóa gửi lại và kiểm tra hồ sơ/lịch sử. Nếu bước
trước đã lưu nhưng bước sau lỗi, hiện đúng phần đã lưu và tiếp tục từ đó; các
thao tác nhiều service không được trình bày như một transaction nguyên tử.

## 10. Phạm vi triển khai cần phân biệt

**Có thể tái sử dụng API hiện hành:** tra cứu máy/bảo hành; review; assessment;
accept; estimate draft/send/respond/revise; request-info/comment; WO create và
quick-dispatch (DTO hỗ trợ INSPECTION); workflow/checklist/report; kết quả và confirm/reopen.

**Cần hoàn thiện frontend:** route tiếp tục theo trạng thái; resolver khối công
việc theo quyền + WO + báo giá; một form điều phối; đọc chính sách/entitlements
đúng nguồn; trường lỗi/chưa rõ kết quả; ẩn form không liên quan; nội dung khác
nhau cho Manager, Customer Admin/User, Technician. Không hardcode cấp quyền từ
role UI để thay allowedActions/backend.

**Backend hết hạn đã sửa riêng ngày 13/12:** xem ADR 0033 và
[báo cáo kiểm tra](../testing/2026-12-13-expired-estimate-recovery.md).
Tiếp tục đối chiếu trạng thái/nguồn dữ liệu khi API chưa trả đủ ngữ cảnh.
Nếu chọn đổi quy tắc thẩm định bắt buộc cho ngoài hạn hoặc ngày dùng để xét
hạn, cần quyết định và cập nhật contract/test, không triển khai ngầm trong web.

Ưu tiên nghiệm thu: còn hạn được bảo hành; còn hạn bị loại trừ; ngoài hạn;
chưa có bảo hành/chưa rõ dữ liệu; cần khảo sát; thiếu thông tin; báo giá bị từ
chối/hết hạn; KTV từ chối/tạm dừng; kết quả một phần/không xử lý được; customer
mở lại; hai người cùng thao tác và mất phản hồi sau ghi. Mỗi ca phải kiểm tra
cả điều hướng, nội dung vắng mặt và quyền server, không chỉ giao diện nhìn đúng.

## 11. Kiểm tra bản mẫu

Đã kiểm tra trên Chrome headless: 28 tình huống × 3 góc nhìn ở chiều rộng 1440
và 390 px. Các màn đều render, không tràn ngang trang và có tối đa một nút chính
ngoài menu. Không ghi nhận lỗi JavaScript trong lần kiểm tra.

Đã thao tác chuỗi bảo hành đến khách đóng yêu cầu; báo giá đến khách duyệt;
khách bổ sung thông tin; khảo sát quay lại thẩm định; sửa báo giá giữ nội dung,
số lượng và ngày; điều chỉnh lịch; khách mở lại kết quả một phần. Đây là kiểm
tra chuyển màn trên bản mẫu, chưa là nghiệm thu API/RBAC của hệ thống thật.

Các ảnh xem nhanh: [Lúc mở yêu cầu](../../outputs/service-request-flow-design/preview-request.png),
[Thẩm định](../../outputs/service-request-flow-design/preview-coverage.png),
[Điều phối](../../outputs/service-request-flow-design/preview-dispatch.png).
