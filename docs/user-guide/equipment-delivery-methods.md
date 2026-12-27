# Ghi nhận bàn giao thiết bị

## Thiết bị nhập Excel

| Dữ liệu khi nhập | Xử lý |
|---|---|
| DELIVERED, có ngày giao thực tế | Dòng đủ điều kiện hoàn tất hồ sơ và kích hoạt máy khi nhập. Không cần khách xác nhận lại. |
| PENDING, để trống ngày giao | Máy đủ điều kiện hiện **Chờ bàn giao**. Customer Admin vào **Thiết bị** hoặc Site Manager vào **Cơ sở của tôi → Địa điểm & thiết bị**, chọn **Xác nhận đã nhận thiết bị**, kiểm tra serial và địa điểm trước khi xác nhận. |

Ngày xác nhận theo giờ Việt Nam là ngày giao thực tế cho máy PENDING. Hệ thống lưu người xác nhận, hoàn tất hồ sơ và kích hoạt máy. Bảo hành HANDOVER tính từ ngày này. PURCHASE và FIXED giữ mốc đã khai. Dùng cờ pendingReceipt để nhận biết máy chờ nhận. Không suy ra từ OUT_OF_SERVICE hoặc từ hình thức giao.

Xem [hướng dẫn khách hàng](customer.md) và [quy tắc nhập](../api/seller-workbook-columns.md).

## Quyền nhận máy

Site Manager chỉ xác nhận máy tại cơ sở đang được giao. Khi xác nhận thành công, Customer Admin của doanh nghiệp nhận thông báo trong ứng dụng. Nếu hai người cùng xác nhận, hệ thống chỉ ghi nhận lần đầu thành công.

Theo [ADR 0035](../decisions/0035-site-members-and-customer-receipt.md), phiếu bàn giao lập riêng đã ngừng sử dụng. Xem ngày giao và lịch sử trên hồ sơ thiết bị.
