# Hai file Excel: danh mục model và thiết bị bàn giao

> Sau khi nhập, đối chiếu [cách xử lý DELIVERED và PENDING](equipment-delivery-methods.md).

Bộ demo thao tác hiện tại tải trên UI gồm **4 model (3 mới, 1 trùng)** và **6 thiết bị (khách cũ và khách mới)**. Xem [hướng dẫn chạy demo từng bước](catalogue-demo-walkthrough.md).

Mở **Chính sách và gói dịch vụ** (`/app/service-catalogue`). Tenant Admin và Quản lý dịch vụ đều được nhập danh mục, tạo gói, tạo phiên bản mới và ngừng áp dụng gói. Danh mục gói của model dùng chung cho các chi nhánh trong cùng doanh nghiệp. Thay đổi gói chỉ ảnh hưởng đến lựa chọn mới. Thiết bị đã bàn giao giữ quyền lợi của phiên bản đã chốt.

Trang có ba mục **Tất cả hãng**, **Tất cả loại**, **Tất cả model**. Bấm một hãng để xem các loại thuộc hãng; bấm một loại để xem model, giữ hãng đang chọn nếu có. Bấm lại một mục “Tất cả” để mở toàn bộ danh sách của mục đó và bỏ các bộ lọc liên kết. Từ danh sách model, bấm tên hoặc nút xem để mở trang thông tin model, chính sách bảo hành và gói bảo trì; nút quay lại giữ bộ lọc trước đó.

Nút **Nhập model và bảo hành** mở popup nhập danh mục. Popup chỉ có nút tải file bảo hành model. Tiếp nhận thiết bị đã bàn giao thực hiện tại trang **Thiết bị**.

Trang **Hãng, loại & model thiết bị** cũ đã được bỏ khỏi menu. Danh mục hãng, loại, model và bảo hành/gói bảo trì được quản lý tập trung tại **Chính sách & gói dịch vụ**. Các URL `/app/equipment-models` và `/app/equipment-models/:id` cũ tự chuyển sang danh mục hoặc chi tiết model tương ứng, giữ các bộ lọc liên quan.

1. Nhập **file 01**, sheet `Model và bảo hành`: hãng → loại → model, mã/phiên bản bảo hành, mốc HANDOVER/PURCHASE, thời hạn và điều kiện. Mỗi model có một dòng. Không có serial, khách hàng hoặc định nghĩa gói bảo trì; bước này chưa tạo thiết bị và chưa tính ngày bảo hành.
2. Chọn model, bấm **Tạo gói bảo trì** để mở popup: nhập thời hạn, tần suất mỗi N tháng/năm và giá trọn gói cho một thiết bị. Số lần tự tính từ thời hạn và chu kỳ (12 tháng, mỗi 3 tháng là 4 lần); lần đầu sau một chu kỳ kể từ ngày bàn giao. Trong gói, tạo các kế hoạch công việc và checklist, chọn các lần áp dụng; mỗi lần phải thuộc đúng một kế hoạch. Có thể tham khảo luồng xem/lập lịch trên trang Bảo trì.
3. Tại **Thiết bị → Nhập Excel**, Tenant Admin chọn chi nhánh đại diện đang hoạt động trước khi chọn **file 02**. Mỗi file dùng cho một chi nhánh bán. Dữ liệu cần nhập gồm khách hàng/cơ sở, hãng/loại/model, serial mới, thông tin bàn giao và mã/phiên bản gói đã chọn. Để trống cả hai trường gói nếu không chọn bảo trì. Model phải có trong file 01 đã nhập; serial không cần nạp trước.
4. Hệ thống lấy bảo hành theo model, gói/checklist theo model + mã gói + phiên bản. Bản chốt theo thiết bị/lô bảo toàn giá và quyền lợi cũ khi danh mục thay đổi. Không tạo chính sách hay kế hoạch riêng bằng cách gõ lại trên từng thiết bị. Nhập thiết bị không tạo yêu cầu dịch vụ. Khách hàng gửi yêu cầu riêng khi cần hỗ trợ.
5. Lịch được sinh theo ngày giao thực tế và kế hoạch trong gói. Nếu thiếu chi nhánh phục vụ hoặc Maintenance tạm gián đoạn, tiếp tục lập lịch cho cả nhóm trong trang Bảo trì.

## Hai file demo

Tải trực tiếp tại hai popup:

- **Nhập model và bảo hành → Tải file bảo hành model**: 3 model mới và 1 model đã có trong seed.
- **Thiết bị → Nhập lô Excel → Tải Excel demo · 6 thiết bị**: thiết bị cho khách hàng cũ và mới, gồm 5 máy chọn gói và 1 máy không chọn.
- **Tải mẫu Excel trống** dùng cùng cấu trúc file 02, để nhập dữ liệu của doanh nghiệp.

Mẫu CSV 50 máy và mẫu điền điều khoản trực tiếp đã được loại bỏ. File 02 chỉ nhận `.xlsx`; bảo hành và gói được đối chiếu từ danh mục đã cấu hình. Số 6 là số dòng ví dụ, không phải giới hạn nhập (tối đa 2.000 dòng/file).

Tên model, giá và cam kết là giả lập, không đại diện chính sách thực tế của hãng. Nếu chạy demo seed đầy đủ, các gói mẫu được tạo qua API quản lý để mô phỏng bước cấu hình thủ công; import Excel file 01 không tạo gói.

Seed demo đầy đủ cũng nhập sẵn 14 model và chính sách bảo hành nền qua API. File 01 tải trên UI dành riêng cho demo thêm 3 model mới và đối chiếu 1 model đã có; không trùng toàn bộ dữ liệu seed.

Sau khi nhập, popup rộng hiển thị bảng tổng hợp số **hãng tạo mới, loại tạo mới, model tạo mới, model trùng (đã có), bảo hành tạo mới, bảo hành cập nhật và bảo hành giữ nguyên**. Bảng chi tiết bên dưới hiển thị mỗi model một dòng: dòng Excel, tên/mã model, kết quả model, mã bảo hành, phiên bản trước → sau và kết quả bảo hành. Có thể mở danh sách hãng/loại tạo mới để xem mã và tên. Model trùng vẫn có thể được cập nhật bảo hành nên hai nhóm số liệu được thống kê riêng. Nếu không có thay đổi, popup nói rõ không tạo trùng dữ liệu. Bảng rộng cuộn ngang trong vùng bảng trên màn hình nhỏ.

## Vị trí và phiên bản

`locationPath` chỉ chứa cấp có dữ liệu theo thứ tự BUILDING → FLOOR → AREA → ROOM. Có thể dùng tòa → phòng, tầng → phòng, chỉ khu vực/phòng/tòa/tầng; nếu chỉ biết cơ sở thì để trống toàn bộ các trường location. Không thêm nút rỗng.

Cùng mã/phiên bản bảo hành không được đổi nội dung. Nhập phiên bản mới để dùng cho bàn giao mới; dữ liệu đã bàn giao giữ bản chốt. Phiên bản bảo hành đã bị thay thế không được kích hoạt lại bằng file cũ. Gói đã ngừng không nhận lựa chọn mới nhưng lịch/quyền lợi đã chốt vẫn được giữ.

Ví dụ: model đã có `BH-01`, phiên bản `1`, bảo hành 24 tháng. Muốn đổi thành 36 tháng, giữ model và mã `BH-01`, đổi `policyVersion` thành `2` trong file. Kết quả là 1 model trùng, 1 bảo hành cập nhật (phiên bản 1 → 2). Nếu vẫn để phiên bản 1, phần kiểm tra báo dòng lỗi và yêu cầu tăng phiên bản; file chưa được nhập.

## Bàn làm việc theo luồng hiện tại

- Bảng **Tất cả model** có cột **Số thiết bị**, lấy số hồ sơ thiết bị đã ghi nhận và gắn với model trong tenant. Nhập file 01 chưa tạo thiết bị nên có thể hiển thị 0; nhập file 02 thành công sẽ tăng số này. Nhập lại serial đã có không tạo thêm thiết bị để tăng số đếm.
- Sau khi nhập có model mới, popup nhắc **Đã thêm lô model mới**, kèm nút **Đến Bàn làm việc**. Quản lý dịch vụ cũng nhận thông báo chung qua cơ chế sự kiện hiện có; bấm thông báo mở mục **Model cần gói bảo trì**.
- Bàn làm việc quản lý dịch vụ gồm **Model cần gói bảo trì**, **Dịch vụ cần xử lý**, **Kiểm tra điều phối** và **Lô cần hoàn tất lịch**. Chọn thẻ để xem danh sách. Bấm vào bất kỳ vị trí nào trên dòng model, yêu cầu, lệnh hoặc lô để mở trang xử lý tương ứng.
- Danh sách model cần gói chỉ gồm model hoạt động, đã có bảo hành danh mục và chưa có gói bảo trì hoạt động, kể cả model có 0 thiết bị. Tạo gói từ model rồi quay lại Bàn làm việc: model ra khỏi hàng chờ. Nếu ngừng toàn bộ gói của model, model sẽ xuất hiện lại. Tenant Admin có thể xem hàng chờ theo liên kết và quản lý gói ngay tại chi tiết model.
- Lô cần hoàn tất lịch lấy những nhóm lô/model đã chọn gói nhưng còn chờ lập lịch. Không yêu cầu tạo bảo trì riêng trên từng thiết bị. Model cần cấu hình gói và thiết bị đã chọn gói cần hoàn tất lịch là hai công việc khác nhau.

### Chạy bản cập nhật

Build lại gói sự kiện chung trước, sau đó khởi động lại Asset, Maintenance và Notification (giữ RabbitMQ và tiến trình outbox đang chạy). Không cần migration hoặc reset database cho phần cập nhật này.

```sh
pnpm --filter @pbl6/event-contracts build
```

## Windows và Linux

Dùng Node và pnpm theo `package.json`, chạy lệnh từ root repository. Áp dụng migration Asset và Maintenance rồi khởi động lại service. Không reset dữ liệu đang sử dụng. `pnpm test:service-catalogue` chỉ dùng hai database `_test_db` trên PostgreSQL local; không reset database phát triển. Full demo seed cần cấu hình đủ tám service/database và gateway; kiểm thử hai service không thay thế kiểm thử toàn bộ hệ thống.

Hai popup dùng cùng khung chọn file, lề, kích thước, hàng nút Hủy/Đóng và nút chính. Popup nhập thiết bị có bảng thống kê kết quả, các nhóm thiết bị mới/trùng/lỗi và bảng khách hàng, cơ sở, vị trí, liên hệ đã tạo; bảng cuộn ngang trong popup trên màn hình nhỏ. Hướng dẫn điền nằm trong Excel, không hiển thị mục Quy tắc điền file trong popup.

Trong hồ sơ khách hàng → Địa điểm & thiết bị, bấm tên cơ sở hoặc vị trí để áp dụng ngay bộ lọc tương ứng cho bảng thiết bị bên dưới, trở về trang 1 và cuộn đến bảng. Vị trí đang lọc có dấu nhấn; nút mũi tên của nhánh vẫn mở/thu gọn độc lập.


Địa điểm & thiết bị không còn nút chỉnh sửa địa điểm. Cây chỉ hiện vị trí có thiết bị và các cấp cha của chúng; nhánh có tổng 0 thiết bị được ẩn khi đã tải được số lượng. Khi không tải được số lượng, hệ thống báo lỗi thay vì coi vị trí là trống. Danh mục và lịch sử vị trí cũ vẫn được giữ.

Để cập nhật nơi đặt máy, nhập lại file 02 với đúng mã tài sản, model, serial, khách hàng, lô, ngày bàn giao và gói đã chốt; thay cơ sở/vị trí trong file. Để trống toàn bộ đường dẫn vị trí nếu chỉ quản lý tại cơ sở. Kết quả nhập thống kê riêng **Thiết bị cập nhật vị trí**; không tạo thêm thiết bị, bảo hành hoặc lịch bảo trì. Việc chuyển vị trí được ghi lịch sử. File không dùng để chuyển chủ sở hữu, đổi gói hoặc sửa điều khoản của lần bàn giao cũ. Hồ sơ đang chờ xác nhận và thiết bị đã ngừng sử dụng không được chuyển vị trí qua file.


Trang **Chính sách & gói dịch vụ** hiển thị tổng số hãng, loại và model trong toàn bộ danh mục doanh nghiệp phía trên các tab. Các số này không thay đổi theo trang bảng hoặc bộ lọc; nhập thêm danh mục thành công sẽ cập nhật số đếm. Nếu chưa tải được dữ liệu thì hiển thị dấu gạch, không thay bằng 0.

Phần **Địa điểm & thiết bị** của khách hàng có cùng dải thống kê như trang Thiết bị. Số máy và trạng thái chỉ tính trong khách hàng đang xem, cùng cơ sở, vị trí và bộ lọc đã áp dụng; chọn một vị trí trên cây sẽ cập nhật cả thống kê và bảng.
