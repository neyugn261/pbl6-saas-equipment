# Bàn giao CSV đăng ký thiết bị Servio

Cập nhật ngày 01/12/2026. Nhánh đã rà soát `feature/nguyen-web-task-completion`.

**Cập nhật mẫu `DMX-*`.** Hai file mẫu gồm 50 máy ở 25 phòng của 5 công ty. Mỗi khách có họ tên và email đại diện. Khi xác nhận, Servio tạo hãng, loại và model còn thiếu từ mã và tên trong tệp. Mẫu dùng `warrantySource=FILE` để lưu bảo hành theo điều khoản bên bán từ tệp, tính từ ngày bàn giao thực tế. Xem [Từ điển cột](../api/seller-workbook-columns.md). Nội dung các mục bên dưới ghi nhận kết quả rà soát của những lần bàn giao trước.

Ngày 02/12/2026, mẫu CSV đã tăng lên 62 cột và triển khai đọc trạng thái bàn giao bên bán, thông tin quản trị viên và cây vị trí. Đã tách cột hình thức khỏi trạng thái bàn giao và thêm đối chiếu ngày khi nhập lại. Phần tự chọn phiên bản bảo hành theo model tại ngày mua vẫn chờ triển khai. Xem quy tắc hiện tại tại [Từ điển cột](../api/seller-workbook-columns.md).

## 1. Nghiệp vụ đã chốt

Bên bán quyết định và ghi nhận hình thức bàn giao. Servio nhận file hậu mãi, đối chiếu dữ liệu rồi phân loại từng hồ sơ theo hình thức thực tế. Cùng một file có thể chứa thiết bị giao tại nơi bán và thiết bị giao tại cơ sở khách hàng.

| Giá trị `deliveryMethod` | Ý nghĩa | Cách đọc thông tin địa điểm |
|---|---|---|
| `STORE` | Bên bán bàn giao tại cửa hàng hoặc nơi bán | `siteCode` vẫn là cơ sở sử dụng thiết bị của khách. Khi nhập theo hợp đồng dữ liệu hiện tại, để trống ngày lắp đặt và ngày đưa vào sử dụng. |
| `CUSTOMER_SITE` | Bên bán bàn giao tại cơ sở khách hàng | `siteCode` là cơ sở của khách. Ghi vị trí lắp đặt, ngày lắp và ngày đưa vào sử dụng nếu đã có dữ liệu thực tế. |

**Hình thức bàn giao và trạng thái bàn giao là hai dữ liệu khác nhau.** `deliveryMethod` chỉ cho biết nơi bàn giao. Bằng chứng bàn giao và ngày thực tế xác định hồ sơ có thể ghi nhận là đã bàn giao hay cần đối chiếu thêm. Thiếu ngày thực tế thì giữ hồ sơ chờ bổ sung. Dòng thiếu hoặc sai `deliveryMethod` cần báo lỗi theo dòng để bên bán sửa.

## 2. Kiểm tra hành vi của source hiện tại

| Giai đoạn | Hệ thống hiện làm gì | So với nghiệp vụ đã chốt |
|---|---|---|
| Tải file và kiểm tra | Popup tại **Hồ sơ đăng ký thiết bị → Nhập lô CSV / XLSX** đọc `deliveryMethod` trên từng dòng, chuẩn hóa chữ hoa rồi kiểm tra hai giá trị hợp lệ. Nhân viên không phải chọn lại hình thức. | Đúng ở bước tiếp nhận. |
| Xác nhận nhập | Tạo hồ sơ `DRAFT` cho từng dòng hợp lệ và lưu hình thức từ chính dòng đó. Trong cùng lô, mỗi dòng tự mang hình thức của mình. | Đúng về dữ liệu gốc. `DRAFT` chỉ là trạng thái hồ sơ hậu mãi trong Servio. |
| Danh sách hồ sơ | Cột **Bàn giao** ưu tiên hiển thị trạng thái của yêu cầu bàn giao. Khi chưa có yêu cầu, dòng `STORE` hiện **Tại cửa hàng**, còn dòng `CUSTOMER_SITE` hiện **—**. Bộ lọc hiện có lọc theo trạng thái bàn giao. | Chưa phân loại rõ hai hình thức đã lưu. |
| Đối chiếu hồ sơ nhập có ngày giao thực tế | Nhân viên mở hồ sơ, điền bên giao và lý do đối chiếu. `STORE` có thể hoàn tất sau bước này. `CUSTOMER_SITE` có thể hoàn tất khi nhân viên xác minh biên bản ký sẵn và đủ số, ngày, căn cứ chứng từ. Nếu chưa xác minh biên bản, hệ thống gửi khách xác nhận hoặc chờ người nhận đủ quyền. | Chỉ khớp một phần. Hồ sơ đã bàn giao ở ngoài Servio có thể bị đưa vào luồng xin khách xác nhận lại. |
| Hồ sơ chưa có ngày giao thực tế | Có thể nhập nháp. Khi gửi đối chiếu, hệ thống yêu cầu ngày thực tế hoặc ngày dự kiến. Nếu chỉ có ngày dự kiến, hồ sơ vào `EXPECTED`. | Dùng được cho trường hợp bên bán chưa cung cấp ngày giao thực tế. |

Nguồn kiểm tra trong repo

- Nhập CSV và tạo yêu cầu theo dòng. [MinhAssetUx.tsx](../../apps/web/src/routes/MinhAssetUx.tsx)
- Lưu thiết bị và hồ sơ nháp. [bulk.service.ts](../../apps/asset-service/src/registrations/bulk.service.ts)
- Danh sách hồ sơ, cột và bộ lọc bàn giao. [EquipmentRegistration.tsx](../../apps/web/src/routes/EquipmentRegistration.tsx)
- Màn hình đối chiếu và xử lý hồ sơ từ file. [SellerIntakePanel.tsx](../../apps/web/src/routes/SellerIntakePanel.tsx) · [seller-intake.service.ts](../../apps/asset-service/src/registrations/seller-intake.service.ts)

## 3. Việc cần làm tiếp

### Tiếp nhận và phân loại bàn giao

1. Hiện riêng **Hình thức bàn giao** và **Trạng thái bàn giao** trong bảng Hồ sơ đăng ký thiết bị. Cho lọc **Tại nơi bán** và **Tại cơ sở khách hàng**, kể cả hồ sơ chưa có yêu cầu bàn giao. Dùng đúng `deliveryMethod` đã lưu từ file.
2. Hiển thị hình thức đã nhận trong chi tiết hồ sơ. Nếu cần sửa do bên bán gửi sai, đi qua thao tác đối chiếu có lý do và lịch sử. Kiểm soát cả API sửa bản nháp vì API hiện có thể nhận thay đổi `deliveryMethod`.
3. Phân biệt hồ sơ **bên bán đã giao, có căn cứ đối chiếu** với hồ sơ **thiếu thông tin hoặc chưa giao**. Với hồ sơ có đủ căn cứ, Servio ghi nhận kết quả đã xảy ra và người đối chiếu. Giữ dữ liệu chứng từ gốc. Nếu thiếu căn cứ thì giữ chờ đối chiếu, tránh để `CUSTOMER_SITE` tự trở thành lý do gửi yêu cầu khách xác nhận lại.
4. Chốt nguồn bằng chứng dùng để phân loại trước khi sửa API. Hiện file có `actualHandoverDate`, `documentNo`, `documentDate`, `deliveryEvidence`. Trạng thái đã xác minh biên bản `signedDocument` do nhân viên chọn ở bước đối chiếu. Nếu cần bên bán khai báo rõ trạng thái bàn giao hoặc chứng từ đã ký ngay trong file thì phải bổ sung cả cột, bộ đọc và kiểm tra phía server.

Luồng gửi khách xác nhận của hồ sơ tạo tay nằm trong [ADR 0021](../decisions/0021-registration-delivery-methods.md). Luồng nhập chứng từ bên bán nằm trong [ADR 0025](../decisions/0025-seller-workbook-intake.md). Khi triển khai thay đổi, cập nhật đúng contract của luồng nhập và kiểm tra lại hồ sơ tạo tay đang hoạt động.

### Các điểm còn thiếu từ lần rà soát CSV

| Hạng mục | Hiện trạng | Việc bàn giao |
|---|---|---|
| Bảo hành theo model | CSV bắt buộc có `warrantyStatus`. Với `YES`, lấy mã, phiên bản và điều khoản từ file. | Theo quyết định đã chốt với handoff v2, thiết bị bán mới lấy chính sách đã cấu hình cho model. Dùng ngày mua để chọn phiên bản hiệu lực, lấy mốc bắt đầu bảo hành theo điều khoản và chốt quyền lợi theo sê-ri. Đối chiếu lại nếu chính sách thay đổi sau khi xem trước. Giữ cách đọc cam kết cũ cho các hồ sơ lịch sử, gồm các dòng `NO` và `UNKNOWN`. Dữ liệu chính sách tham khảo từ website dùng để chuẩn bị bộ mẫu. |
| Danh mục thiết bị | Đã tra mã hãng, loại và model. Lúc nhập có thể tạo phần còn thiếu nếu đủ tên và dữ liệu nhất quán. | Giữ yêu cầu tự tạo danh mục từ file. Khi chuyển sang bảo hành theo model, model mới chưa có chính sách cần được đưa về diện chờ cấu hình và đối chiếu trước khi chốt bảo hành. |
| Quản trị viên khách hàng | File tạo người liên hệ. Email liên hệ chưa xác định tài khoản có quyền đại diện khách. | Bổ sung họ tên và email quản trị viên theo `customerCode`. Một người quản trị toàn bộ chi nhánh của cùng khách. Tenant Admin mời và gắn tài khoản qua luồng hiện có. `CUSTOMER_USER` do quản trị viên khách mời theo từng chi nhánh. |
| Cây vị trí lắp đặt | Chỉ có `locationCode`, `locationName`. Vị trí được tạo là `AREA` ở cấp gốc. | Khai báo loại và cha của từng vị trí để lưu được `BUILDING`, `FLOOR`, `ROOM`, `AREA` theo cây linh hoạt. Đối chiếu mã cha trong đúng cơ sở. |
| Nhập lại | Thiết bị có thể bị báo `EXISTING` khi ngày mua hoặc ngày giao trong file đã sửa. | Báo chênh lệch theo dòng. Dùng quy trình chỉnh hồ sơ có ghi nhận thay đổi để sửa dữ liệu đã lưu. Gửi lại đúng dữ liệu ban đầu vẫn phải an toàn và không tạo bản ghi trùng. |

Bảo trì trong file là cam kết nếu có. Sau tiếp nhận, quản lý dịch vụ lập và chốt kế hoạch trong Maintenance theo luồng riêng. [Từ điển cột](../api/seller-workbook-columns.md) · [API tiếp nhận](../api/seller-workbook.yaml)

## 4. Dữ liệu mẫu và nghiệm thu

- [CSV 50 thiết bị mẫu](../../outputs/servio-nhap-lo-50-thiet-bi-20261201/SERVIO-50-thiet-bi-mau.csv) có 62 cột từ lần cập nhật ngày 02/12. File gồm 5 khách hàng, 10 máy mỗi khách, 25 dòng `STORE` và 25 dòng `CUSTOMER_SITE`. Có 5 hồ sơ chờ giao và 5 máy không kèm bảo hành lẫn bảo trì.
- Lần kiểm tra trước đã đối chiếu đúng toàn bộ nội dung file với mẫu web dùng danh mục mặc định. Đã chạy đạt 20 bài kiểm thử web về workbook và 13 bài tích hợp Asset trên PostgreSQL thử nghiệm. Các kết quả đó xác nhận hành vi hiện tại. Lần bàn giao này rà lại các nhánh xử lý trong source và chỉ thêm tài liệu.
- Nghiệm thu phần bàn giao bằng một lô có cả hai hình thức. Kiểm tra giá trị lưu đúng theo từng dòng, hiển thị và lọc được ngay lúc còn nháp. Thử thêm dòng có chứng từ ký sẵn, dòng thiếu căn cứ và dòng chưa có ngày giao. Kiểm tra mỗi hồ sơ đi đúng trạng thái sau đối chiếu và hồ sơ ghi nhận từ chứng từ đã xác minh không tạo yêu cầu khách ký lại.
- Nghiệm thu phần bảo hành bằng hai lô trước và sau ngày đổi mapping. So sánh chính sách đã chốt trên từng sê-ri, thử nhập lại cùng file và xác nhận máy cũ giữ quyền lợi ban đầu. Các thay đổi nghiệp vụ trên vẫn chờ triển khai.
