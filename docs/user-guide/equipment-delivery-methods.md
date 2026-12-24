# Ghi nhận bàn giao thiết bị

## Thiết bị nhập Excel

| Dữ liệu khi nhập | Xử lý |
|---|---|
| DELIVERED, có ngày giao thực tế | Dòng đủ điều kiện hoàn tất hồ sơ và kích hoạt máy khi nhập. Không cần khách xác nhận lại. |
| PENDING, để trống ngày giao | Máy đủ điều kiện hiện **Chờ bàn giao**. Customer Admin vào **Thiết bị**, chọn **Xác nhận đã nhận thiết bị**, kiểm tra serial và địa điểm trước khi xác nhận. |

Ngày xác nhận theo giờ Việt Nam là ngày giao thực tế cho máy PENDING. Hệ thống lưu người xác nhận, hoàn tất hồ sơ và kích hoạt máy. Bảo hành HANDOVER tính từ ngày này. PURCHASE và FIXED giữ mốc đã khai. Dùng cờ pendingReceipt để nhận biết máy chờ nhận. Không suy ra từ OUT_OF_SERVICE hoặc từ hình thức giao.

Xem [hướng dẫn khách hàng](customer.md) và [quy tắc nhập](../api/seller-workbook-columns.md).

## Hồ sơ bàn giao lập riêng

1. Chọn khách hàng và địa điểm khách đặt thiết bị.
2. Chọn thiết bị/Model, nhập serial, ngày bàn giao thực tế và **hình thức bàn giao**.
3. Xem và áp dụng chính sách Model. Bảo hành, bảo trì tính từ ngày bàn giao, kể cả khi khách xác nhận muộn hơn.
4. Kiểm tra thông tin rồi hoàn tất hoặc gửi khách xác nhận.

**Tại cửa hàng:** nhân viên hoàn tất trực tiếp. Không có bước khách xác nhận, không nhập ngày lắp đặt/vận hành. Địa điểm đặt thiết bị vẫn là địa điểm của khách.

**Tại cơ sở khách hàng:** có bước 5 chờ xác nhận. Nhập tình trạng bàn giao, ghi chú và hạn xác nhận (tối đa 90 ngày). Ngày lắp đặt/vận hành nhập khi đã diễn ra; để trống nếu chưa có. Sau khi gửi, nội dung được khóa và chưa áp dụng bảo hành hoặc tạo lịch bảo trì.

Customer Admin mở **Bàn giao thiết bị** trên cổng khách hàng, kiểm tra thiết bị, các ngày và điều khoản trong yêu cầu, rồi xác nhận hoặc từ chối kèm lý do. Khi đồng ý, hồ sơ hoàn tất và thiết bị kích hoạt. Hệ thống tiếp tục tạo lịch bảo trì từ nội dung đã xác nhận; nếu đang chờ đồng bộ, màn hình hiển thị trạng thái riêng.

Nếu bị từ chối, hết hạn hoặc nhân viên hủy: mở lại hồ sơ, xem lịch sử yêu cầu, sửa thông tin/ngày, kiểm tra chính sách rồi gửi phiên bản mới. Yêu cầu cũ được giữ để đối chiếu. Quá hạn không tự hoàn tất. Chọn hình thức cẩn thận trước khi lưu lần đầu vì hình thức được cố định cho hồ sơ đó.

Với hồ sơ cũ chưa có hình thức bàn giao, hệ thống giữ nguyên cách ghi nhận trước đây. Không tạo thêm xác nhận cho dữ liệu lịch sử.
