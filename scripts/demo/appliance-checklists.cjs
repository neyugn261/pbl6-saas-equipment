// First four checks are shared. The fifth is specific to the extended visit.
module.exports = {
  'CAT-MAY-LANH': [
    ['CLEAN', 'Vệ sinh lọc gió', 'Kiểm tra tình trạng lưới và vệ sinh theo hướng dẫn của model.'],
    ['INSPECT', 'Kiểm tra thoát nước ngưng', 'Ghi nhận nước thoát chậm, đọng hoặc rò tại mối nối.'],
    ['INSPECT', 'Quan sát dàn trao đổi nhiệt', 'Ghi vị trí bám bụi hoặc biến dạng nhìn thấy được.'],
    ['TEST', 'Chạy thử và kiểm tra tiếng ồn', 'Ghi chế độ chạy và tiếng ồn bất thường.'],
    ['MEASURE', 'Đo nhiệt độ gió vào và ra', 'Ghi hai giá trị (°C), chế độ chạy và đối chiếu tài liệu hãng.'],
  ],
  'CAT-TU-LANH': [
    ['CLEAN', 'Vệ sinh gioăng cửa', 'Làm sạch các nếp gioăng theo hướng dẫn hãng.'],
    ['INSPECT', 'Kiểm tra độ kín cửa', 'Ghi vị trí hở, lệch hoặc gioăng bị rách.'],
    ['INSPECT', 'Kiểm tra đường lưu thông khí', 'Xác định cửa gió bị che nếu có.', true],
    ['INSPECT', 'Kiểm tra đọng nước và đóng tuyết', 'Ghi ngăn và vị trí có dấu hiệu bất thường.'],
    ['MEASURE', 'Đo nhiệt độ từng ngăn', 'Ghi nhiệt độ ổn định (°C) và mức cài đặt từng ngăn.'],
  ],
  'CAT-TIVI': [
    ['SAFETY_CHECK', 'Kiểm tra chân đế hoặc giá treo', 'Quan sát độ chắc chắn trước khi thao tác.'],
    ['SAFETY_CHECK', 'Quan sát dây nguồn', 'Dừng sử dụng nếu thấy hở dây hoặc cháy xém.'],
    ['CLEAN', 'Vệ sinh màn hình', 'Dùng khăn phù hợp, không phun dung dịch trực tiếp.'],
    ['TEST', 'Kiểm tra hình ảnh và âm thanh', 'Dùng nguồn phát mẫu, ghi hiện tượng bất thường.'],
    ['TEST', 'Thử các cổng tín hiệu đang sử dụng', 'Ghi loại cổng và kết quả từng kết nối.', true],
  ],
  'CAT-QUAT': [
    ['SAFETY_CHECK', 'Kiểm tra dây và phích cắm', 'Dừng thao tác nếu có dấu hiệu mất an toàn.'],
    ['INSPECT', 'Kiểm tra lồng bảo vệ', 'Quan sát các điểm cố định và biến dạng.', true],
    ['CLEAN', 'Vệ sinh cánh quạt', 'Ngắt nguồn và vệ sinh theo tài liệu hãng.', true],
    ['TEST', 'Chạy thử các tốc độ', 'Chỉ chạy khi đã lắp đủ bộ phận bảo vệ.'],
    ['INSPECT', 'Đánh giá độ rung theo tốc độ', 'Ghi mức tốc độ xuất hiện rung và vị trí rung.'],
  ],
  'CAT-LOC-NUOC': [
    ['INSPECT', 'Kiểm tra rò nước', 'Quan sát đầu nối và vỏ cốc lọc.'],
    ['CLEAN', 'Vệ sinh bên ngoài vòi', 'Dùng vật liệu phù hợp với thiết bị cấp nước.'],
    ['INSPECT', 'Đối chiếu mã và hạn lõi lọc', 'Ghi mã lõi và mốc thay theo hãng, không tự thay.'],
    ['TEST', 'Kiểm tra dòng nước đầu ra', 'Ghi nhận dòng yếu hoặc gián đoạn.'],
    ['MEASURE', 'Đo lưu lượng đầu ra', 'Ghi lít/phút và điều kiện đo. Lưu lượng không xác nhận độ an toàn của nước.'],
  ],
  'CAT-LOC-KHONG-KHI': [
    ['INSPECT', 'Kiểm tra cửa hút và thổi', 'Ghi nhận vật cản hoặc bụi bám.'],
    ['CLEAN', 'Vệ sinh bộ phận lọc được phép', 'Chỉ vệ sinh theo tài liệu hãng, không rửa màng lọc khô.', true],
    ['INSPECT', 'Kiểm tra cảnh báo tuổi thọ lọc', 'Ghi trạng thái, không đặt lại khi chưa thay lõi.', true],
    ['TEST', 'Thử các tốc độ quạt', 'Ghi nhận luồng khí và âm thanh khi chuyển mức.'],
    ['TEST', 'Kiểm tra cảm biến bụi', 'Đối chiếu phản hồi cảm biến theo hướng dẫn hãng.', true],
  ],
  'CAT-NUOC-NONG': [
    ['INSPECT', 'Kiểm tra rò nước', 'Quan sát thân máy và đầu nối từ vị trí an toàn.'],
    ['INSPECT', 'Kiểm tra vỏ máy', 'Ghi nhận nứt, biến dạng hoặc ăn mòn.'],
    ['SAFETY_CHECK', 'Quan sát dây cấp điện', 'Dừng thao tác khi phát hiện dấu hiệu mất an toàn.'],
    ['SAFETY_CHECK', 'Kiểm tra chức năng bảo vệ', 'Chỉ kỹ thuật viên đủ chuyên môn thực hiện theo quy trình hãng.'],
    ['MEASURE', 'Đo nhiệt độ nước đầu ra', 'Chỉ đo khi an toàn. Ghi nhiệt độ (°C) và mức cài đặt.'],
  ],
};
