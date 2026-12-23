# Servio — Kế hoạch triển khai sửa chữa tại hiện trường

Ngày 23/12/2026 · Đề xuất triển khai trên develop · Chưa thay đổi runtime

## Mục tiêu và giới hạn

Quản lý tiếp nhận và phân công. Kỹ thuật viên (KTV) kiểm tra, ghi nhận nguyên nhân, đối chiếu chính sách, lập báo giá và lấy chữ ký tại chỗ. Kho cấp hàng. Quản lý xem lại kết quả. Một lệnh công việc (WO) xuyên suốt ca sửa chữa thông thường. Giữ luồng khảo sát riêng, bảo trì định kỳ và dữ liệu cũ.

Quy ước đề xuất cho mức phí cố định là **100.000 ₫ cho một lần sửa chữa có tính phí**, kể cả khi chỉ có tiền công. Bảo hành miễn phí, khách từ chối hoặc chỉ khảo sát thì không thu công. Mỗi phiên bản báo giá có đúng một dòng công số lượng 1. Phiên bản mới thay thế phiên bản cũ, không cộng dồn. Không xây danh mục công, màn hình cấu hình giá, hóa đơn hay thanh toán.

## 0. Chốt trạng thái, quyền và mẫu giao diện trước khi sửa schema

- Đọc [sơ đồ trạng thái](../architecture/state-machines.md), [luồng web cũ](2026-12-13-service-manager-request-ui-implementation.md), [ADR 0029](../decisions/0029-estimate-part-catalogue-pricing.md) và [ADR 0033](../decisions/0033-expired-estimate-recovery.md). Đối chiếu schema Prisma, SQL, ERD và API từng service. Viết ADR mới, bảng chuyển trạng thái, hợp đồng API/event và kế hoạch migration trước khi triển khai.
- Hiện work-orders.service.ts yêu cầu yêu cầu dịch vụ (SR) ở ACCEPTED cho sửa chữa. Báo giá hiện chuyển SR sang AWAITING_CUSTOMER_APPROVAL trước khi tạo WO. Đề xuất cho phép điều phối từ REVIEWING sau tiếp nhận đối với luồng mới. Sửa cả kiểm tra tạo WO và work-order-events.consumer.ts. Khi WO được tạo, SR ở PROCESSING. Việc phân công chưa đồng nghĩa với chấp nhận bảo hành.
- Giữ trạng thái vận hành WO hiện có. Tách bước nghiệp vụ tại hiện trường khỏi trạng thái di chuyển, tạm dừng và hoàn thành. Backend trả bước hiện tại, thao tác được phép và lý do bị chặn. Không suy diễn quyền từ nhãn UI. Các tên bước dưới đây là nhãn hiển thị.
- Với SR đang PROCESSING, việc ký, từ chối, hết hạn và thay phiên bản chỉ đổi tình trạng báo giá. Không đưa SR về REVIEWING hay ACCEPTED khi WO còn mở. Giữ cơ chế phục hồi cũ cho hồ sơ cũ. Phân biệt luồng bằng dữ liệu lưu trên hồ sơ, tránh đổi luồng giữa chừng khi cập nhật ứng dụng.

| Bước hiện trường | Điều kiện chuyển bước | Hành động chính |
|---|---|---|
| Kiểm tra | Đúng phân công, đã bắt đầu làm việc | Ghi chẩn đoán |
| Xác định bảo hành | Có nguyên nhân và bằng chứng theo chính sách | Xác nhận phương án |
| Chờ xác minh | Chưa đủ dữ kiện hoặc có tranh chấp | Gửi quản lý xem xét |
| Báo giá | Có tính phí | Cho khách xem và ký |
| Chờ linh kiện | Có nhu cầu cấp hợp lệ | Xem phiếu |
| Sẵn sàng sửa chữa | Được bảo hành hoặc có chữ ký còn hiệu lực, đã đủ vật tư | Bắt đầu sửa chữa |
| Nghiệm thu | Đã thực hiện và đủ checklist | Lập báo cáo và lấy chữ ký hoàn tất |

Dựng mẫu web và mobile với cùng một hồ sơ, gồm cả ca thiếu hàng và ca từ chối. Kiểm tra người dùng nhìn thấy ai cần làm gì tiếp theo trước khi nối API.

## 1. Quyền và điều phối trên web

- Rà packages/auth, Identity, seed, tài khoản đang tồn tại, bộ lọc chi nhánh, thông báo và menu còn DISPATCHER. Service Manager đã có work_order:assign. Ngừng cấp vai trò cũ, lập danh sách tài khoản cần chuyển giao theo tenant và chi nhánh, không tự nâng quyền hàng loạt. Chỉ bỏ mã tương thích khi dữ liệu đã chuyển xong.
- Tại apps/web/src/features/workspace/service-request, điều chỉnh request-workspace-state.ts, ServiceManagerRequestPage và ManagerDispatchStep. Hiện thiết bị, địa điểm, sự cố, thời hạn và chính sách trước danh sách KTV. Ghi rõ “Còn hạn · Chưa xác định phạm vi”. Cho lọc theo chi nhánh, kỹ năng, lịch trống. Sau phân công hiển thị người nhận và liên kết WO.
- Thao tác “Tiếp nhận và phân công” có thể gồm nhiều API. Nếu đã tạo WO nhưng phân công lỗi, mở lại đúng WO để thử phân công. Chặn tạo trùng khi nhấn hai lần. ManagerAssessmentStep và ManagerEstimateStep chuyển sang xem kết quả cho ca mới.
- Nghiệm thu khi quản lý phân công được trước báo giá, KTV thấy đúng công việc trên mobile, người ngoài phạm vi không truy cập được và tải lại trang không mất tiến độ.

## 2. Chẩn đoán và ca bảo hành trên mobile

- Work Order lưu chẩn đoán, bằng chứng, người thực hiện, phân công, phương án và lịch sử. Service Request tái sử dụng quy tắc đánh giá theo chính sách Asset. Gắn kết quả với phiên bản chẩn đoán. Kiểm tra phân công hiện hành qua API nội bộ trước thao tác ghi, kể cả khi KTV vừa bị thay thế. Giữ nguyên phạm vi tenant, khách hàng và chi nhánh.
- Trong apps/mobile/lib/features/workspace, nối work_order_workflow.dart, job_actions.dart và workspace_repository.dart với màn kiểm tra. Hiện mô tả khách báo, chính sách có thể mở rộng, chọn nguyên nhân, ảnh và phương án. Lưu nháp khi rời màn hình. Khi chưa rõ, cho gửi xem xét và hiển thị lý do đang chờ.
- Chạy trọn ca được bảo hành không cần linh kiện đến báo cáo và ký nghiệm thu hiện có. Kiểm tra thêm ca còn hạn nhưng nguyên nhân bị loại trừ. Không tự kết luận chỉ từ ngày hết hạn.

## 3. Báo giá cố định và ký tại chỗ

- Service Request định giá tại backend trong luồng tạo, sửa và trình ký. Dùng một hằng số nghiệp vụ cho 100000 VND. Client chỉ gửi lựa chọn phụ tùng và số lượng. Chặn dòng công tự nhập, phí khác, sửa giá hoặc giảm giá. Giữ liên kết partId, đơn vị, giá chuẩn và phiên bản giá theo ADR 0029. Không tính lại báo giá lịch sử.
- Mobile dùng tìm kiếm theo tên hoặc mã, ưu tiên linh kiện tương thích. Hiện giá, tồn khả dụng và tổng tiền khi đổi số lượng. Tách tiền công khỏi tổng linh kiện. Ví dụ 2 × 150.000 ₫ + 200.000 ₫ + 100.000 ₫ = 600.000 ₫. Nếu giá đổi trước ký, hiển thị chênh lệch và yêu cầu xem lại trước khi ký.
- Màn “Đưa khách xem” chỉ hiển thị thông tin dành cho khách. Có phương án, chi tiết tiền, tổng, người đại diện, chức vụ, điện thoại, xác nhận thẩm quyền và đồng thuận chưa tích sẵn. Dùng lại signature_pad.dart, có xóa và ký lại. Phân biệt “Từ chối” với “Chưa có người ký”. Trường hợp thứ hai giữ WO chờ, không phát phiếu.
- Service Request lưu liên kết chữ ký với đúng WO, phiên bản báo giá, nội dung đồng thuận, người ký, KTV ghi nhận và giờ máy chủ. Xác minh quyền và mục đích tệp qua API của service sở hữu. Không dùng chữ ký nghiệm thu cho báo giá. Không giả lập tài khoản khách. Ghi nhận đồng thuận, khóa giá và ghi outbox cùng transaction. Mất phản hồi thì tra cứu kết quả trước khi gửi lại.
- Từ chối thì ghi lý do, cho sửa phương án hoặc kết thúc với kết quả không sửa theo quy tắc đã chốt trong ADR. Không ghi nhận đã sửa thành công. Mọi thay đổi làm tăng chi phí cần phiên bản mới và ký lại. Không cho duyệt song song từ portal với ca mới.
- Nghiệm thu khi ca chỉ có công ký được 100.000 ₫, không cần quản lý duyệt, không cần khách đăng nhập. Thử chữ ký trống, sai phiên bản, hết hạn, mất mạng và gửi lặp.

## 4. Phiếu linh kiện tự động và giao diện kho

- Dùng lại dữ liệu CostEstimatePartsSnapshot và estimate-parts.service.ts. Chốt một nguồn phát yêu cầu cấp cho mỗi phương án. Đề xuất Work Order phát sự kiện nhu cầu sau khi nhận đồng thuận hoặc xác nhận bảo hành. Mang theo tenant, chi nhánh, WO, phiên bản phương án, nguồn báo giá nếu có, mã phụ tùng và số lượng. Phiên bản hóa hợp đồng mới trong packages/event-contracts. Không kích hoạt tạo phiếu từ cả hai sự kiện.
- Inventory dùng inbox và ràng buộc duy nhất theo nguồn nghiệp vụ. Tính phần còn thiếu sau khi trừ lượng đã cấp và đang xử lý. Tạo PartRequest qua nghiệp vụ kho hiện hành. Không có linh kiện thì bỏ qua. Nếu chưa xác định được kho, cho chọn kho hợp lệ trước khi gửi, giữ sẵn các dòng.
- Khi thay phương án hoặc hủy WO, thu hồi phần chưa cấp, đối soát phần đã xuất qua quy trình trả kho. Không tự đảo giao dịch đã thực hiện. Chặn sự kiện cũ đến muộn. Tách trạng thái đã ký, đang tạo phiếu, chờ cấp và đã nhận đủ.
- Kho thấy nguồn phiếu, WO, KTV, số cần cấp và khả dụng. Kho xác nhận xuất thực tế. Thiếu hàng thì hiển thị số còn thiếu và thao tác hỗ trợ hiện có. Mobile có liên kết đến phiếu, không yêu cầu nhập lại.
- Nghiệm thu cả ca tính phí và bảo hành, cấp một phần, thiếu hàng, sự kiện lặp hoặc đảo thứ tự và thay phiên bản sau khi đã cấp.

## 5. Nghiệm thu, giám sát và phát hành

- Kiểm tra điều kiện sửa chữa và hoàn tất ở backend, giữ checklist, đối soát vật tư và chữ ký nghiệm thu riêng. Đưa kết quả về SR, lịch sử thiết bị và thông báo. Quản lý xem lại chẩn đoán, báo giá, phiếu và báo cáo theo dòng thời gian. Dùng quy tắc đóng SR đã thống nhất, tránh yêu cầu khách xác nhận lại trên portal sau ký nghiệm thu tại chỗ.
- Portal hiển thị tiến độ, báo giá đã ký và kết quả đúng phạm vi khách hàng. Ẩn ghi chú nội bộ, giá vốn và hành động duyệt cũ cho ca mới.
- Triển khai migration bổ sung trước, sau đó consumer, producer, web và mobile. Chạy thử trên tenant demo với dữ liệu cũ và mới. Chỉ bật tạo ca mới sau khi mobile hỗ trợ. Khi cần quay lui, ngừng tạo ca mới và bảo toàn xử lý các ca đang mở.

## Tiêu chí trải nghiệm áp dụng cho từng giai đoạn

- **Web Servio** dùng biến --shop-*, nền giấy sáng, màu nhấn cam đất, PageTitle, ServiceCard, StatusBadge, TableToolbar và điều hướng hiện có. Danh sách phải trả lời được hồ sơ nào cần chú ý, ai đang xử lý và bước tiếp theo. Chi tiết ưu tiên hành động hiện tại, lịch sử thu gọn.
- **Mobile** giữ theme Flutter sáng và tối. Một hành động chính dễ chạm ở cuối màn hình, không che trường nhập khi bật bàn phím. Vùng chạm tối thiểu 48 dp. Tóm tắt tiến độ ngay đầu trang, chỉ hiện bước áp dụng. Tránh hiển thị mã trạng thái kỹ thuật và dùng màu làm tín hiệu duy nhất.
- **Phản hồi** có trạng thái đang tải, trống, lỗi, thử lại và thành công. Nêu rõ dữ liệu nào đã lưu. Không báo đã ký hay đã cấp khi server chưa xác nhận. Không bắt nhập lại dữ liệu đã có.
- **Kiểm tra trực quan** chụp web ở 1440, 1024 và 390 px, mobile ở 360 và 430 dp. Dùng tên dài, chữ phóng lớn, nhiều linh kiện, danh sách rỗng, một dòng, mạng chậm và bàn phím mở. Đảm bảo tổng tiền và nút ký không bị che, bảng cuộn trong khung.

## Kiểm thử và bàn giao

Mỗi PR cập nhật tài liệu, test quyền và chuyển trạng thái tại service sở hữu, test giao diện tương ứng và ảnh trước/sau. Chạy lint, typecheck, test và build theo package. Trong apps/mobile chạy flutter analyze --no-pub và flutter test --no-pub khi đã có dependencies. Trước tích hợp chạy pnpm db:check-drift, pnpm lint, pnpm typecheck, pnpm test và pnpm build cùng kiểm thử DB/RabbitMQ trên môi trường test.

Demo xuyên suốt ba kết quả bắt buộc là bảo hành có phụ tùng, sửa tính phí 600.000 ₫ có chữ ký và khách từ chối không sinh phiếu. Đối chiếu cùng mã WO trên web quản lý, mobile, kho và portal. Chạy hồi quy khảo sát riêng, bảo trì, báo giá cũ, chuyển phân công và cách ly tenant/chi nhánh.
