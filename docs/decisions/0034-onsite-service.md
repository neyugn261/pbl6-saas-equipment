# ADR 0034 — Điều phối trước chẩn đoán

Đề xuất trên develop@50d71dc. Phạm vi là yêu cầu REPAIR và WARRANTY mới khi bật ONSITE_SERVICE_ENABLED=true tại Service Request. Cờ trên từng hồ sơ được giữ khi tắt cấu hình. Không thay đổi bảo trì, khảo sát hay hồ sơ cũ.

| Người dùng | Từ | Lệnh và điều kiện | Kết quả |
|---|---|---|---|
| Quản lý | NEW | review, ghi thời hạn | REVIEWING, hiện lịch KTV cùng chi nhánh |
| Quản lý | REVIEWING | POST /work-orders, assign | WorkOrderCreated.v1 có onsite=true, SR PROCESSING, thông báo WorkOrderAssigned |
| KTV đang nhận | IN_PROGRESS | POST /work-orders/:id/onsite, chẩn đoán và bằng chứng | Chờ xem xét, báo giá hoặc bảo hành |
| Đại diện tại chỗ | Có phí | Xem tổng, ký hoặc từ chối | Khóa phiên bản hoặc dừng, chưa ký thì không cấp |
| Kho | Phương án hợp lệ | Nhận phiếu theo WO và phiên bản, xuất thực tế | Cập nhật số thiếu, trả dư theo nghiệp vụ kho |
| KTV | Đủ vật tư | Checklist, báo cáo, ký riêng | COMPLETED, đồng bộ SR qua WorkOrderCompleted |

Tách vòng đời SR khỏi bước trên WO. Đề xuất lưu phiên bản báo giá hiện trường cùng WO để khóa phân công, giá, chữ ký và điều kiện nghiệm thu trong một transaction. CostEstimate cũ tiếp tục thuộc SR, không ghi song song. Chỉ công bố bản tóm tắt cho portal theo quyền khách hàng. Không đưa chữ ký hay số điện thoại vào event. Bất đồng phạm vi, giá thay đổi và thiếu hàng đều cần trạng thái chờ rõ ràng. Lưu phiên bản và người thao tác, kiểm tra lại trước ghi. Tạo phiếu theo khóa duy nhất, chỉ xác nhận sẵn sàng khi kho cấp đủ.

Đưa consumer tương thích lên trước producer. Chạy migration bổ sung, giữ cờ tắt đến khi mobile và kho được kiểm thử. Không đổi quyền hàng loạt cho Dispatcher. Quản trị viên rà từng tài khoản theo chi nhánh và chuyển giao lệnh trước khi ngừng vai trò cũ.
