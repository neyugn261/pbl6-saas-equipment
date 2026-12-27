# Đề xuất checklist bảo trì điện máy

**Bản chờ duyệt.** Chưa áp dụng vào dữ liệu. Đây là mẫu thiết kế nghiệp vụ do nhóm có thể tùy chỉnh theo model, không thay thế tài liệu kỹ thuật của hãng.

## Một lần đến, một checklist

Trong `scripts/demo/appliance-packages.cjs`, mỗi kỳ chỉ có một mục bắt buộc. Ví dụ, nếu đã vệ sinh lọc gió nhưng nước vẫn thoát chậm, một dấu tích không thể thể hiện đúng hai kết quả.

Giữ lịch luân phiên hiện có. Gói 3 tháng/lần trong 12 tháng có các kỳ cơ bản, chuyên sâu, cơ bản, chuyên sâu. Gói 6 tháng/lần có một kỳ mỗi loại. Mỗi kỳ chuyên sâu gồm cả bốn việc cơ bản và một việc chuyên sâu. Không tạo thêm lượt đến, không tự đổi giá hoặc mở rộng quyền lợi.

## Mẫu theo nhóm máy

Mỗi ô công việc là một mục đánh giá độc lập. Chỉ đưa mục chuyên sâu vào gói có phạm vi phù hợp. Xác định đúng máy bằng mã và serial trước khi bắt đầu.

| Nhóm | 1 | 2 | 3 | 4 | 5 · Chuyên sâu |
|---|---|---|---|---|---|
| Điều hòa | Kiểm tra và vệ sinh lọc gió theo model | Kiểm tra thoát nước ngưng | Quan sát độ bẩn dàn trao đổi nhiệt | Chạy thử, ghi nhận tiếng ồn bất thường | Ghi nhiệt độ gió vào và ra cùng chế độ chạy, đối chiếu tài liệu hãng |
| Tủ lạnh | Vệ sinh gioăng cửa | Kiểm tra cửa đóng kín | Kiểm tra cửa gió có bị che | Ghi nhận đóng tuyết hoặc đọng nước bất thường | Ghi nhiệt độ từng ngăn khi ổn định và so với mức cài đặt |
| Máy lọc không khí | Kiểm tra đường hút và thổi | Vệ sinh phần lọc được phép | Kiểm tra cảnh báo tuổi thọ lọc | Chạy thử các tốc độ quạt | Kiểm tra phản hồi cảm biến bụi nếu có |
| Máy lọc nước | Kiểm tra rò tại đầu nối | Vệ sinh bên ngoài vòi | Đối chiếu mã và hạn sử dụng lõi | Kiểm tra dòng nước đầu ra | Đo lưu lượng, ghi điều kiện đo và so với thông số model |
| Quạt điện | Kiểm tra dây nguồn | Kiểm tra độ chắc của lồng bảo vệ | Vệ sinh cánh theo hướng dẫn hãng | Chạy thử từng tốc độ | Kiểm tra độ rung theo từng mức tốc độ |
| TV | Kiểm tra chân đế hoặc giá treo | Quan sát dây nguồn | Vệ sinh bề mặt màn hình | Kiểm tra hình và tiếng bằng nguồn mẫu | Kiểm tra riêng từng cổng tín hiệu đang sử dụng |
| Máy nước nóng | Quan sát vết rò nước | Kiểm tra dấu hiệu hư hỏng ngoài vỏ | Kiểm tra tình trạng dây cấp điện bên ngoài | Kiểm tra chức năng bảo vệ theo quy trình hãng bởi người đủ chuyên môn | Đo nhiệt độ đầu ra trong điều kiện an toàn theo model |

Ưu tiên thử điều hòa và tủ lạnh. Các nhóm còn lại cần đối chiếu hướng dẫn của từng model trước khi phát hành. Không rửa mọi loại màng lọc, không suy ra nước an toàn từ lưu lượng. Khi có nguy cơ mất an toàn, dừng thao tác, ghi lý do và chuyển xử lý. Không chạy thử để đủ số mục.

## Kết quả cần lưu

- **Đạt / Không đạt / Không áp dụng** cho từng mục. Để trống là chưa thực hiện. Chỉ cho phép không áp dụng với mục tùy model và yêu cầu lý do.
- Khi không đạt, ghi hiện tượng và hướng xử lý. Mục đo cần giá trị, đơn vị và điều kiện đo. Chưa đủ điều kiện đo thì ghi nhận còn tồn, không đánh dấu đạt.
- Ví dụ bàn giao cho khách — “Đã kiểm tra 5 mục, 4 đạt. Nước ngưng thoát chậm sau vệ sinh. Đề nghị kiểm tra đường thoát.” Tách kết quả kiểm tra khỏi kết luận máy đã sửa xong.
- Không tự thay linh kiện hoặc tính thêm phí. Giữ nguyên hồ sơ đã phát sinh. Nếu triển khai, áp dụng mẫu mới cho kỳ chưa sinh sau khi kiểm tra phạm vi cam kết.

## Căn cứ tham khảo

- [MaintainX — Procedure Fields](https://help.getmaintainx.com/procedure-fields) phân biệt bước thực hiện, kiểm tra và hành động khắc phục. Ba lựa chọn kết quả ở trên là đề xuất riêng cho Servio.
- [Bộ Năng lượng Hoa Kỳ — Home Cooling](https://www.energy.gov/sites/prod/files/2016/11/f34/Energy%20Saver%20101%20Infographic%20Home%20Cooling_0.pdf) về lọc gió, dàn trao đổi nhiệt và đường thoát nước.
- [Whirlpool — Vệ sinh tủ lạnh](https://producthelp.whirlpool.com/Refrigeration/Full-Size_Refrigerators/Product_Info/Cleaning_and_Care/Cleaning_the_Interior_of_the_Refrigerator) về vệ sinh bề mặt và gioăng cửa.
- [Philips — Hướng dẫn dòng AC3033/3036/3039](https://images.philips.com/is/content/PhilipsCare/Knowledge_Management/XC_000021017_1_FAD_Global_2022815_0695I00000IjFeJQAV.pdf) về lọc và cảm biến bụi.
- [Samsung — Vệ sinh TV](https://www.samsung.com/us/support/answer/ANS10005221/) về cách bảo vệ bề mặt màn hình.
