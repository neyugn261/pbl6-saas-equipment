# Đề xuất bổ sung phụ tùng

## Lập và gửi phiếu

1. Nhân viên kho mở **Bàn làm việc → Tồn dưới ngưỡng** hoặc bảng **Tồn kho** của kho được phân công. Chọn nhiều dòng rồi bấm **Đề xuất bổ sung**.
2. Chọn **Lập phiếu** hoặc mở phiếu nháp và chọn **Sửa phiếu**. Dòng đã có trong nháp được giữ nguyên. Lượng đề xuất mặc định là lượng thiếu, có thể chỉnh trước khi gửi.
3. Tìm phụ tùng trong danh mục hoặc chọn **Phụ tùng mới**. Nhập tên, đơn vị và các đặc tính cần quản lý. Chọn nhóm có sẵn hoặc gõ tên nhóm mới. Nhấn **Lưu dòng** rồi **Lưu nháp**. Mỗi phiếu có từ 1 đến 100 dòng thuộc một kho.
4. Mở phiếu và bấm **Gửi duyệt**. Có thể thu hồi trước khi quản trị viên xử lý. Phiếu trả lại cho phép sửa và gửi lại.

## Xét duyệt

Tenant Admin mở phiếu chờ duyệt trên Bàn làm việc hoặc **Quản lý kho → chọn kho → Đề xuất bổ sung**. Có thể xuất Excel, yêu cầu sửa hoặc từ chối có lý do. Nếu duyệt, giữ hoặc giảm số lượng từng dòng. Nhập 0 để từ chối một dòng và giải thích mỗi lần giảm. Chỉ dòng mới được duyệt mới tạo mã phụ tùng và lưu tên nhóm vào danh mục. Tồn kho vẫn giữ nguyên.

**Danh sách cần mua** chỉ gồm dòng được duyệt. Việc đặt mua diễn ra bên ngoài hệ thống.

## Nhập hàng và hoàn tất

1. Nhân viên kho mở phiếu **Chờ phụ tùng** rồi chọn **Tải Excel nhập kho**. Mẫu gợi ý số còn thiếu. Chỉnh ngày, số chứng từ, số lượng thực tế, giá và thông tin lô, serial hoặc hạn dùng theo thực tế. Với từng serial dùng một dòng số lượng 1. Tách dòng nếu cùng SKU được đặt ở các vị trí khác nhau.
2. Chọn **Nhập kho theo phiếu** hoặc mở nhập Excel ở tab **Tồn kho**, chọn phiếu tương ứng. Nếu không chọn phiếu thì giao dịch độc lập không được tính vào đối chiếu. Mẫu mang mã phiếu yêu cầu chọn đúng phiếu.
3. Bấm kiểm tra. Mỗi dòng phải có đủ kệ, tầng và ô. Mỗi vị trí chỉ chứa một mã phụ tùng. Có thể nhập thêm cùng mã vào vị trí cũ hoặc chọn vị trí mới. Nút **Tự động gợi ý vị trí** chỉ điền phần còn thiếu khi có đúng một vị trí phù hợp với mã và thông tin đã nhập. Sửa các dòng báo trùng trước khi xác nhận. Kiểm tra file không làm thay đổi tồn kho.
4. Mỗi phiếu chỉ được nhập kho một lần. Sau khi ghi nhận thành công, phiếu hiển thị **Đã nhập kho** và chờ thủ kho đối chiếu. Nếu hàng về thêm sau đó, nhập riêng bằng **Nhập kho độc lập**.
5. Chọn **Hoàn tất phiếu** sau khi đối chiếu. Nếu còn thiếu hoặc dư, ghi lý do để kết thúc và thông báo cho Tenant Admin. Hoàn tất không cộng tồn lần nữa.

Cảnh báo chỉ hết khi tồn khả dụng đạt ngưỡng. Nếu hàng đã được nhập độc lập, không nhập lại cùng lô để đóng phiếu.
