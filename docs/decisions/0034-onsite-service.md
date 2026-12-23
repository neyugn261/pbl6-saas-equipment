# ADR 0034 — Điều phối trước chẩn đoán

Áp dụng từ 24/12/2026 cho mọi yêu cầu REPAIR và WARRANTY. Không có cờ bật tắt. Bảo trì và khảo sát độc lập vẫn giữ quy trình riêng.

| Người dùng | Từ | Lệnh và điều kiện | Kết quả |
|---|---|---|---|
| Quản lý | NEW | review, ghi thời hạn | REVIEWING, hiện lịch KTV cùng chi nhánh |
| Quản lý | REVIEWING | POST /work-orders, assign | WorkOrderCreated.v1 có onsite=true, SR PROCESSING, thông báo WorkOrderAssigned |
| KTV đang nhận | IN_PROGRESS | POST /work-orders/:id/onsite, chẩn đoán và bằng chứng | Chờ xem xét, báo giá hoặc bảo hành |
| Đại diện tại chỗ | Có phí | Xem tổng, ký hoặc từ chối | Khóa phiên bản hoặc dừng, chưa ký thì không cấp |
| Kho | Phương án hợp lệ | Nhận phiếu theo WO và phiên bản, xuất thực tế | Cập nhật số thiếu, trả dư theo nghiệp vụ kho |
| KTV | Đủ vật tư | Checklist, báo cáo, ký riêng | COMPLETED, đồng bộ SR qua WorkOrderCompleted |

Tách vòng đời SR khỏi bước trên WO. Lưu phiên bản báo giá hiện trường cùng WO để khóa phân công, giá, chữ ký và điều kiện nghiệm thu trong một transaction. CostEstimate cũ tiếp tục thuộc SR, không ghi song song. Chỉ công bố bản tóm tắt cho portal theo quyền khách hàng. Không đưa chữ ký hay số điện thoại vào event. Bất đồng phạm vi, giá thay đổi và thiếu hàng đều cần trạng thái chờ rõ ràng. Lưu phiên bản và người thao tác, kiểm tra lại trước ghi. Tạo phiếu theo khóa duy nhất, chỉ xác nhận sẵn sàng khi kho cấp đủ.

## Chuyển dữ liệu

Dừng ghi trong lúc nâng cấp. Áp dụng hai migration `20261224000100_onsite_cutover` trước khi khởi động lại các service. Không tự cấp quyền quản lý cho Dispatcher.

- Service Request chuyển yêu cầu sửa chữa và bảo hành đang mở sang hiện trường. Hồ sơ chưa phân công đã tiếp nhận hoặc đang đợi phản hồi giá quay về REVIEWING, có lịch sử. Báo giá nháp và đã gửi được đánh dấu SUPERSEDED. Chữ ký tại chỗ luôn cần cho ca có phí, kể cả khi đã có duyệt kiểu cũ.
- Work Order đang mở giữ phân công và vật tư. Trạng thái chẩn đoán ban đầu dùng PENDING cho thông tin bảo hành. Khi đọc chi tiết và trước khi ghi chẩn đoán, Work Order lấy bản chụp từ API nội bộ của Service Request bằng quyền người dùng, đối chiếu yêu cầu, thiết bị và khách hàng. Sau khi chẩn đoán thành công, bản chụp lưu cùng hồ sơ. Thiếu căn cứ thì dừng chẩn đoán.
- Giữ hồ sơ kết thúc để tra cứu. Khi mở lại yêu cầu RESOLVED cũ, quản lý phân công lại từ REVIEWING. Không dùng báo giá và chữ ký giả để lấp lịch sử.
