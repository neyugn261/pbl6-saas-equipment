# Hướng dẫn nghiệm thu workbook hậu mãi theo vai trò

Owner: Huy (Asset/Web); tham chiếu ADR 0025, seller-workbook.yaml và
seller-workbook-columns.md. Các nhánh Legacy Model không đổi.

## Nhân viên tiếp nhận / Service Manager

1. Mở **Hồ sơ đăng ký thiết bị**, bấm **Nhập lô CSV / XLSX** rồi tải mẫu CSV hoặc XLSX. Khai báo
   đủ mã Hãng → Loại → Model → Thiết bị và tên của các mục danh mục cần tạo.
2. Giữ mã và số sê-ri dưới dạng Text. Chọn file, bấm **Kiểm tra danh sách**,
   xem danh mục sẽ bổ sung và chẩn đoán theo dòng. Khi xác nhận, hệ thống tạo danh
   mục cần thiết cho các dòng hợp lệ và lưu hồ sơ thiết bị nháp.
3. Nếu mất phản hồi, dùng **Gửi lại đúng lô đã lưu**. Nếu Organization đã ghi nhưng
   Asset chưa ghi thì lookup nối dữ liệu đã tồn tại trước khi tiếp tục. Không tự
   tạo Customer/Equipment khác để né xung đột chủ sở hữu.
4. Mở từng hồ sơ nhập. Bảng **Tiếp nhận theo chứng từ bên bán** trình bày cam kết
   riêng theo serial; không cần tạo Model template. Sửa bản DRAFT bằng mục đối chiếu,
   ghi lý do; JSON dùng đúng cấu trúc được nêu trong API contract. Kiểm tra ngày thực
   tế, quyết định bảo hành và điều khoản gốc trước khi đóng băng.
5. Chưa giao thực tế: nhập ngày dự kiến, trạng thái **Dự kiến giao**, không kích hoạt.
   Khi đã giao, mở lại có lý do, ghi ngày thực tế rồi xác nhận căn cứ mới.
6. STORE hoàn tất khi nhân viên xác minh bàn giao thực tế. CUSTOMER_SITE mặc định
   chờ Customer Admin; chỉ chọn **biên bản ký sẵn** khi có số/ngày/căn cứ gốc và lý do
   đối chiếu. Hệ thống ghi danh tính người xác minh, không giả danh khách đã bấm ký.
7. Không rõ bảo trì vẫn có thể hoàn tất bảo hành đã xác minh. Không rõ bảo hành nằm
   trong hàng chờ đối chiếu. Không có dịch vụ vẫn nhận thiết bị. Cam kết bảo trì hữu
   hạn/ngày cố định chờ Khương lập lịch qua contract, không có Plan tự sinh ở Asset.

## Tenant Admin / chuẩn bị tài khoản qua N4

Tại trang nhập, hàng chờ **Khách cần người nhận** gom một đầu việc theo Customer và
hiển thị số hồ sơ. Mở Customer và liên kết **Mở luồng N4 mời người dùng**. N4 sở hữu
mời/kích hoạt; Organization sở hữu membership. Asset không viết thay các cơ chế đó.
Các nhãn: thiếu người nhận, đã mời/chờ kích hoạt, tài khoản thiếu membership, sẵn sàng.
Sau khi tài khoản hoạt động và membership ACTIVE đúng khách, mở hồ sơ và bấm
**Kiểm tra người nhận và gửi bàn giao**. Kích hoạt trước hoặc sau khi nộp đều được;
không có deadline khi còn chờ tài khoản. Retry/stale version không sinh thêm bàn giao.
Service Manager thiếu user:read phải chuyển Tenant Admin kiểm tra, không vượt quyền.

Sau khi mời/kích hoạt, Tenant Admin có thể chọn **Customer Admin đã kích hoạt** ngay
trong đầu việc, đối chiếu khách và tích xác nhận rồi bấm **Gắn người nhận qua
Organization**. Thao tác gọi API membership hiện có; từ chối tài khoản được directory
báo đang thuộc khách khác, không tự chuyển khách. Lỗi/mất phản hồi giữ đầu việc để
kiểm tra lại; chưa coi một lời mời thành công là đã đủ quyền ký. Nếu Service Manager
không có quyền quản lý tài khoản, chuyển Tenant Admin. Không có automatic
activation-event dispatch trong thay đổi này; gửi bàn giao là thao tác xác nhận riêng.

## Customer Admin / Customer User

Customer Admin vào **Bàn giao**, đọc đúng snapshot đã gửi và số phiên bản, chấp nhận
hoặc từ chối có lý do. Sửa điều khoản sau từ chối cần người bán ghi lý do; gửi lại
lưu một occurrence mới và giữ snapshot cũ. Xác nhận muộn trong hạn phản hồi vẫn giữ
ngày hiệu lực đã cam kết. Hồ sơ hết hạn/hủy/thay thế không thể ký như hồ sơ hiện tại.

Customer User không được ký. Vào **Thiết bị → Báo sự cố**, chỉ thấy máy/yêu cầu thuộc
customer của mình. Service Manager kiểm tra và đánh giá bảo hành theo snapshot của
chính serial. Điều khoản bên bán dạng văn bản yêu cầu người đánh giá ghi căn cứ;
không đoán mã nguyên nhân của Model hoặc tự thay bằng mặc định Model mới.

## Phiếu gửi khách

Ở trang nhập chọn một Customer, có thể lọc thêm số chứng từ, **Xuất phiếu HTML** rồi
in/lưu PDF qua trình duyệt. Mỗi lần chỉ xuất một khách, gồm bên giao/nhận, Site,
ngày giao, mã/serial, bảo hành, bảo trì, lịch cố định, chứng từ và hướng dẫn portal.
Nội dung người dùng được escape. File xuất không làm thay đổi trạng thái ký. Phiếu
lịch sử giữ nhãn rejected/terminal tương ứng; không trình bày chúng là lần ký hiện tại.

## Phối hợp owner

Nguyên review N4/Identity/Organization membership, Gateway và shared event catalog.
Khương review SR seller assessment và consumer nhận cam kết hữu hạn; dùng inbox
idempotent và acknowledgement contract trước khi tuyên bố tự động lập lịch. Minh
chỉ nhận stable categoryCode; không thay Inventory trong phạm vi này.
