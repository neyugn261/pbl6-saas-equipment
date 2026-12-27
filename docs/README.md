# Tài liệu PBL6

[Checklist chỉnh UI theo phản hồi ngày 26/12](reports/2026-12-26-tenant-admin-ui-adjustments.md) ghi rõ thay đổi mới, kết quả thiết kế và các bước chưa chạy theo yêu cầu chỉ sửa code.

[Tenant Admin cập nhật ngày 26/12/2026](reports/2026-12-26-tenant-admin-handoff.md) gồm trang demo, phạm vi thay đổi, kết quả kiểm tra và những giới hạn còn lại.

[Bàn giao ngày 25/12/2026](HANDOFF-2026-12-25.md) ghi rõ phạm vi đã rà và các bước kiểm tra còn lại.

## Bắt đầu theo công việc

| Việc cần làm | Tài liệu đang dùng |
|---|---|
| Cài môi trường, chạy dịch vụ | [README dự án](../README.md) · [Tài khoản demo](user-guide/demo-data.md) |
| Chuẩn bị danh mục và nhập Excel | [Hai tệp Excel](user-guide/model-service-catalogue.md) · [Ghi nhận bàn giao](user-guide/equipment-delivery-methods.md) |
| Xác nhận nhận máy, cấp quyền cơ sở, quét QR | [Customer Portal](user-guide/customer.md) |
| Trình bày luồng từ nhập máy đến đóng yêu cầu | [Kịch bản demo](user-guide/end-to-end-demo.md) |
| Điều phối và xử lý tại chỗ | [Nhân viên](user-guide/staff.md) · [Kỹ thuật viên](user-guide/technician.md) · [Kho](user-guide/inventory-staff.md) |
| Kiểm thử | [Cơ sở, QR và bàn giao](testing/site-issues.md) · [Tại hiện trường](testing/2026-12-23-onsite.md) |
| Tích hợp | [OpenAPI](api/conventions.md) · [Trạng thái](architecture/state-machines.md) · [Sự kiện](architecture/events.md) · [Người nhận](api/notification-recipient-matrix.md) |

## Các thay đổi cần lưu ý

- [ADR 0035](decisions/0035-site-members-and-customer-receipt.md) quy định ba vai trò khách hàng, quyền theo cơ sở, báo lỗi nội bộ và xác nhận máy nhập Excel. Customer User không tạo Service Request trực tiếp.
- [ADR 0034](decisions/0034-onsite-service.md) áp dụng cho sửa chữa và bảo hành. Service Manager điều phối trước khi kỹ thuật viên chẩn đoán. Báo giá có phí được xác nhận tại hiện trường.
- [ADR 0022](decisions/0022-branch-service-management.md) phân biệt chi nhánh nhà cung cấp với cơ sở khách hàng. Dispatcher chỉ còn phục vụ tương thích.

## Tài liệu lịch sử

Các kế hoạch trong `plans/`, `planning/`, báo cáo trong `reports/`, ảnh nghiệm thu và kịch bản M1–M3 mô tả từng đợt phát triển. Giữ chúng để đối chiếu kết quả cũ. Khi demo dùng kịch bản ở bảng trên.

Bản SRS v1.0, slide giới thiệu và SQL ERD v3.1 là các mốc thiết kế ban đầu. Đối chiếu [mô hình dữ liệu bổ sung](erd/customer-site-members.md) và migration từng service trước khi thay đổi schema. Không dùng SQL cũ để thay thế migration.
